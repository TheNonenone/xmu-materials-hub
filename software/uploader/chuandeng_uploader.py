#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
传灯 GitHub Release 上传助手（独立桌面小工具）

目标用户：不会操作 GitHub Release 的厦大学生。
功能：
  1. 保存 fine-grained PAT，验证并显示 @login
  2. 一键创建 / 检查公开仓库
  3. 选择文件后自动准备，流式上传到 Release，显示进度
  4. 复制资产下载链接；一键打开传灯上传页并填好链接和标题
  5. 本地历史记录

只使用 Python 标准库，不联网安装任何依赖。
配置与历史保存在 %APPDATA%\\ChuandengUploader\\ 下，Token 为明文保存（仅本机使用）。
"""

from __future__ import annotations

import base64
import ctypes
import hashlib
import http.client
import json
import os
import queue
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import traceback
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zlib
from datetime import datetime
from pathlib import Path
import tkinter as tk
import tkinter.font as tkfont
from tkinter import filedialog, messagebox, ttk

import ai_assist
import app_temp
import archive_expand
import local_ocr
import preview_image


# ---------------------------------------------------------------------------
# 常量
# ---------------------------------------------------------------------------

APP_NAME = "ChuandengUploader"
APP_TITLE = "传灯·GitHub&AI资料上传助手"
# 上传参数：是否把 ZIP 内的 PDF 拆成独立资料。默认整包上传；该选项已移入「设置 → 上传参数」。
SPLIT_ZIP_CONFIG_KEY = "split_zip_pdf"
# 同一次点击「上传到GitHub」产生的记录共用同一个批次号，历史上传记录按它分类。
UPLOAD_BATCH_KEY = "upload_batch_id"
DEFAULT_REPO = "xmu-new-materials"
# 旧版默认仓库名。只用于把历史默认配置平滑迁移到新默认；用户自己改过的其它仓库名保持不动。
LEGACY_DEFAULT_REPO = "xmu-materials"
MAX_ASSET_BYTES = 2 * 1024 ** 3  # GitHub Release 单个资产上限 2 GiB
MAX_BATCH_FILES = 500  # 一次最多可选多少个文件
RATE_LIMIT_MAX_WAIT = 120.0  # 限流时最多自动等待多少秒，超过就交给用户处理
RATE_LIMIT_MAX_ATTEMPTS = 5  # 单个文件最多尝试几次（含首次）
# 当前为演示测试阶段，上传助手统一把链接/标题/AI 草稿预填到独立的演示站。
# 正式发布到生产站时，应改为 https://chuandeng.xyz/submit 并重新构建发布包。
SUBMIT_URL = "https://chuangdeng.xyz/submit"

API_ROOT = "https://api.github.com"
UPLOAD_HOST = "uploads.github.com"
USER_AGENT = "chuandeng-uploader"
ACCEPT = "application/vnd.github+json"
API_VERSION = "2022-11-28"

WINDOW_WIDTH = 960
WINDOW_HEIGHT = 720
HASH_CHUNK = 1024 * 1024
UPLOAD_CHUNK = 256 * 1024


def _appdata_base() -> Path:
    value = os.environ.get("APPDATA")
    if value:
        return Path(value)
    if os.name == "nt":
        return Path.home() / "AppData" / "Roaming"
    return Path.home() / ".config"


APP_DIR = _appdata_base() / APP_NAME
CONFIG_PATH = APP_DIR / "config.json"
HISTORY_PATH = APP_DIR / "history.json"
LOG_PATH = APP_DIR / "uploader.log"
AI_KEY_PATH = APP_DIR / "ai_key.bin"
AI_CACHE_PATH = APP_DIR / "ai_cache.json"
README_PATH = Path(__file__).resolve().parent.parent / "README.md"

# 简约护眼配色：晨雾绿灰底 + 暖白卡片 + 低饱和墨绿强调色，避免大面积刺眼纯白/纯黑。
PALETTE = {
    "bg": "#EAF0EA",
    "surface": "#F7FAF5",
    "surface_alt": "#EEF3EC",
    "surface_soft": "#E2ECE3",
    "surface_hover": "#E4EEE5",
    "border": "#D3DFD4",
    "border_strong": "#B7C9BA",
    "text": "#24352D",
    "muted": "#5D7167",
    "subtle": "#82958A",
    "accent": "#3C7A61",
    "accent_hover": "#326852",
    "accent_text": "#F7FBF8",
    "accent_soft": "#DDEBE0",
    "accent_soft_hover": "#CFE3D3",
    "selection": "#D1E6D8",
    "success": "#2C6E55",
    "success_soft": "#DDF0E4",
    "danger": "#9B5048",
    "danger_soft": "#F6E6E2",
    "warning": "#805F26",
    "wait_soft": "#F6EFD8",
    "disabled_bg": "#DCE6DE",
    "disabled_fg": "#8A9B90",
}

STATUS_COLORS = {
    "ok": (PALETTE["success_soft"], PALETTE["success"]),
    "bad": (PALETTE["danger_soft"], PALETTE["danger"]),
    "wait": (PALETTE["wait_soft"], PALETTE["warning"]),
}


# ---------------------------------------------------------------------------
# 基础工具
# ---------------------------------------------------------------------------

def enable_dpi_awareness() -> None:
    """在创建 Tk 之前声明 DPI 感知，避免高分屏字体发虚。"""
    if os.name != "nt":
        return
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
        return
    except Exception:
        pass
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass


def get_ui_scale() -> float:
    """返回系统缩放比例（1.0 = 96 DPI）。失败时按 100% 处理。"""
    if os.name != "nt":
        return 1.0
    factor = 0.0
    try:
        factor = ctypes.windll.shcore.GetScaleFactorForDevice(0) / 100.0
    except Exception:
        try:
            dc = ctypes.windll.user32.GetDC(0)
            try:
                dpi = ctypes.windll.gdi32.GetDeviceCaps(dc, 88)
            finally:
                ctypes.windll.user32.ReleaseDC(0, dc)
            factor = dpi / 96.0
        except Exception:
            factor = 1.0
    if factor < 1.0 or factor > 3.0:
        return 1.0
    return factor


def log_error(message: str) -> None:
    """写调试日志。pythonw 下没有 stderr，所以不能直接 print。"""
    stamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    text = f"[{stamp}] {message.rstrip()}\n"
    try:
        if sys.stderr is not None:
            sys.stderr.write(text)
            sys.stderr.flush()
    except Exception:
        pass
    try:
        APP_DIR.mkdir(parents=True, exist_ok=True)
        if LOG_PATH.exists() and LOG_PATH.stat().st_size > 1_000_000:
            try:
                os.replace(LOG_PATH, LOG_PATH.with_name("uploader.log.1"))
            except OSError:
                pass
        with LOG_PATH.open("a", encoding="utf-8") as fh:
            fh.write(text)
    except OSError:
        pass


def load_json_file(path: Path):
    """返回 (数据, 错误信息)。文件不存在不是错误。"""
    try:
        with path.open("r", encoding="utf-8") as fh:
            return json.load(fh), None
    except FileNotFoundError:
        return None, None
    except (OSError, ValueError) as exc:
        return None, str(exc)


def save_json_file(path: Path, data) -> None:
    """原子写入 JSON，避免写一半断电造成文件损坏。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    try:
        with tmp.open("w", encoding="utf-8", newline="\n") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    except OSError:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def human_size(num: int) -> str:
    if not isinstance(num, (int, float)) or num < 0:
        return "—"
    value = float(num)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if unit == "B":
            if value < 1024:
                return f"{int(value)} B"
        elif value < 1024 or unit == "TB":
            return f"{value:.2f} {unit}"
        value /= 1024.0
    return f"{value:.2f} TB"


def shorten_path(path: Path, max_chars: int = 82) -> str:
    text = str(path)
    if len(text) <= max_chars:
        return text
    keep_tail = max_chars - 18
    return text[:14] + "…" + text[-keep_tail:]


def shorten_middle(text, max_chars: int) -> str:
    value = str(text)
    if len(value) <= max_chars:
        return value
    head = max(8, (max_chars - 1) // 2)
    tail = max(4, max_chars - 1 - head)
    return value[:head] + "…" + value[-tail:]


def one_line(value, limit: int = 500) -> str:
    if value is None:
        return ""
    text = str(value).replace("\r", " ").replace("\n", " ").strip()
    if len(text) > limit:
        return text[: limit - 1] + "…"
    return text


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def format_history_time(value) -> str:
    if not value:
        return ""
    text = str(value)
    try:
        return datetime.fromisoformat(text).strftime("%Y-%m-%d %H:%M:%S")
    except ValueError:
        return text


def slugify_stem(stem: str) -> str:
    """把文件名主干变成小写 ASCII 连字符形式，用作 tag 前缀。"""
    text = re.sub(r"[^a-z0-9]+", "-", str(stem).lower())
    text = re.sub(r"-{2,}", "-", text).strip("-")
    if not text:
        return "notes"
    return text[:48].strip("-") or "notes"


def normalize_asset_name(filename: str) -> str:
    """小写、空白/中文转连字符，保留扩展名；保证输出为 ASCII。"""
    p = Path(str(filename))
    suffix = p.suffix
    stem = p.stem

    def clean(text: str) -> str:
        text = str(text).lower()
        text = re.sub(r"[^a-z0-9._-]+", "-", text)
        text = re.sub(r"-{2,}", "-", text)
        text = re.sub(r"\.{2,}", ".", text)
        return text.strip("-._")

    base = clean(stem) or "file"
    ext = clean(suffix[1:]) if suffix.startswith(".") else ""
    ext_part = "." + ext if ext else ""
    limit = 200 - len(ext_part)
    base = base[:limit].rstrip("-._") or "file"
    return base + ext_part


ASSET_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$")


def validate_asset_name(name: str):
    if not name:
        return "文件名不能为空。"
    if len(name) > 200:
        return "文件名过长（最多 200 个字符）。"
    if any(ch in name for ch in ("/", "\\")):
        return "文件名不能包含斜杠。"
    if any(ord(ch) < 32 for ch in name):
        return "文件名不能包含控制字符。"
    if ".." in name:
        return "文件名不能包含连续的“..”。"
    if name.endswith(".") or name.endswith(" "):
        return "文件名不能以点或空格结尾。"
    return None


def validate_tag(tag: str):
    if not tag:
        return "Tag 不能为空。"
    if not tag.isascii():
        return "Tag 只能使用 ASCII 字符，不能有中文或全角符号。"
    if len(tag) > 100:
        return "Tag 过长（最多 100 个字符）。"
    if re.search(r"[\x00-\x20\x7f]", tag):
        return "Tag 不能包含空格或控制字符。"
    if tag.startswith(("/", ".")):
        return "Tag 不能以“/”或“.”开头。"
    if tag.endswith(("/", ".")) or tag.endswith(".lock"):
        return "Tag 不能以“/”“.”或“.lock”结尾。"
    if ".." in tag or "@{" in tag or "//" in tag:
        return "Tag 不能包含“..”“@{”或连续的“/”。"
    for ch in "~^:?*[\\":
        if ch in tag:
            return f"Tag 不能包含字符 {ch}。"
    return None


REPO_NAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,100}$")


def validate_repo_name(name: str):
    if not name:
        return "仓库名不能为空。"
    if not name.isascii():
        return "仓库名只能使用 ASCII 字符。"
    if len(name) > 100:
        return "仓库名过长（最多 100 个字符）。"
    if not REPO_NAME_RE.match(name):
        return "仓库名只能包含字母、数字、点、下划线和连字符，不能有空格。"
    if name.startswith(".") or name.endswith("."):
        return "仓库名不能以点开头或结尾。"
    return None


def resolve_saved_repo_name(saved: object) -> str:
    """读取配置里的仓库名：空值或旧默认值迁移为新默认，其它自定义值原样保留。"""
    value = str(saved or "").strip()
    if not value or value.lower() == LEGACY_DEFAULT_REPO:
        return DEFAULT_REPO
    return value


def upload_item_name(item: dict) -> str:
    """上传项展示/标题用的文件名：压缩包拆出的 PDF 用包内原名，其余用本地文件名。"""
    return str(item.get("display_name") or Path(str(item.get("path") or "")).name)


def generate_tag(filename: str, history, repo_full: str = "") -> str:
    slug = slugify_stem(Path(filename).stem)
    max_version = 0
    pattern = re.compile(r"^" + re.escape(slug) + r"-v(\d+)$")
    for record in history or []:
        if not isinstance(record, dict):
            continue
        rec_repo = str(record.get("repo") or "")
        if repo_full and rec_repo and rec_repo != repo_full:
            continue
        match = pattern.match(str(record.get("tag") or ""))
        if match:
            try:
                max_version = max(max_version, int(match.group(1)))
            except ValueError:
                pass
    return f"{slug}-v{max_version + 1}"


# ---------------------------------------------------------------------------
# GitHub API
# ---------------------------------------------------------------------------

class GitHubAPIError(Exception):
    def __init__(self, status: int, message: str = "", errors: str = "",
                 rate_limit_remaining: str = "", rate_limit_reset: str = "",
                 retry_after: str = ""):
        self.status = int(status)
        self.message = message or ""
        self.errors = errors or ""
        self.rate_limit_remaining = rate_limit_remaining or ""
        self.rate_limit_reset = rate_limit_reset or ""
        self.retry_after = retry_after or ""
        self.context_override = ""
        super().__init__(self.message or f"HTTP {self.status}")


class NetworkError(Exception):
    pass


def _decode_json(raw: bytes):
    if not raw:
        return {}
    try:
        return json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None


def _extract_errors(data) -> str:
    if not isinstance(data, dict):
        return ""
    raw = data.get("errors")
    if not isinstance(raw, list):
        return ""
    parts = []
    for item in raw:
        if isinstance(item, dict):
            piece = item.get("message") or item.get("code") or ""
            field = item.get("field") or item.get("resource") or ""
            if field and piece:
                parts.append(f"{field}: {piece}")
            elif piece:
                parts.append(str(piece))
            else:
                parts.append(str(item))
        else:
            parts.append(str(item))
    return "；".join(part for part in parts if part)


def github_api(method: str, path: str, token: str, payload=None, timeout: int = 30):
    """调用 api.github.com，成功返回解析后的 JSON。"""
    url = path if path.startswith("https://") else API_ROOT + path
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": ACCEPT,
        "X-GitHub-Api-Version": API_VERSION,
    }
    token = (token or "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"

    data = None
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"

    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read()
            status = response.status
    except urllib.error.HTTPError as exc:
        try:
            raw = exc.read()
        except Exception:
            raw = b""
        parsed = _decode_json(raw)
        message = ""
        errors = ""
        if isinstance(parsed, dict):
            message = str(parsed.get("message") or "")
            errors = _extract_errors(parsed)
        elif exc.reason:
            message = str(exc.reason)
        headers_obj = exc.headers
        remaining = ""
        reset = ""
        retry_after = ""
        if headers_obj is not None:
            remaining = str(headers_obj.get("X-RateLimit-Remaining") or "")
            reset = str(headers_obj.get("X-RateLimit-Reset") or "")
            retry_after = str(headers_obj.get("Retry-After") or "")
        raise GitHubAPIError(exc.code, message, errors, remaining, reset,
                             retry_after) from None
    except (urllib.error.URLError, TimeoutError, socket.timeout, OSError,
            http.client.HTTPException) as exc:
        raise NetworkError(_network_detail(exc)) from None

    if not raw:
        return {}
    parsed = _decode_json(raw)
    if parsed is None:
        raise NetworkError(f"GitHub 返回了无法解析的数据（HTTP {status}）。")
    return parsed


def _network_detail(exc: Exception) -> str:
    text = ""
    if isinstance(exc, urllib.error.URLError):
        reason = exc.reason
        text = str(reason) if reason is not None else str(exc)
    else:
        text = str(exc)
    return text or exc.__class__.__name__


def friendly_api_error(exc: GitHubAPIError, context: str) -> str:
    detail_parts = []
    if exc.message:
        detail_parts.append(exc.message)
    if exc.errors:
        detail_parts.append(exc.errors)
    detail = ""
    if detail_parts:
        detail = "\n\nGitHub 返回：" + "；".join(detail_parts)

    if exc.status == 401:
        return (
            "GitHub 返回 401：Token 无效或已过期。\n\n"
            "请到 GitHub → Settings → Developer settings → Personal access tokens → "
            "Fine-grained tokens 重新生成或检查令牌，然后在设置「GitHub 与仓库」里重新点"
            "「连接 GitHub」。"
            + detail
        )

    if exc.status in (403, 429):
        limited = (exc.rate_limit_remaining == "0"
                   or "rate limit" in exc.message.lower()
                   or exc.status == 429)
        if limited:
            reset = ""
            if exc.rate_limit_reset:
                try:
                    reset = datetime.fromtimestamp(
                        int(exc.rate_limit_reset)).strftime("%H:%M")
                except (ValueError, OSError):
                    reset = ""
            when = f"（预计 {reset} 恢复）" if reset else ""
            return (
                f"GitHub 接口触发限流{when}。\n\n"
                "请稍等一段时间后重试。不要连续快速点击按钮。"
                + detail
            )
        if context == "repo":
            hint = (
                "权限不足。一键建仓库需要 fine-grained PAT 具备公开仓库创建权限"
                "（Administration 或新版 Repository creation 的读写权限），"
                "并把 Repository access 设为 All repositories。\n\n"
                "如果仓库已经手动建好，请确认 Token 的 Repository access 包含它，"
                "且 Contents 为 Read and write。"
            )
        elif context == "token":
            hint = "权限不足，无法读取 GitHub 账号信息。请检查 Token 是否已被撤销。"
        else:
            hint = (
                "权限不足。请确认这个 fine-grained PAT 对目标仓库有 "
                "Contents: Read and write 权限，并且 Repository access 包含该仓库。"
            )
        return f"GitHub 返回 403：{hint}{detail}"

    if exc.status == 404:
        if context == "release":
            return (
                "GitHub 返回 404：仓库不存在，或当前 Token 看不到这个仓库。\n\n"
                "请先完成步骤 2 的「创建/检查仓库」，并确认 Token 的 "
                "Repository access 包含了该仓库。"
                + detail
            )
        if context == "upload":
            return (
                "GitHub 返回 404：Release 或仓库不存在（可能已被删除）。\n\n"
                "请确认步骤 2 的仓库名，然后点「重新上传」；软件会重新检查/创建 Release。"
                + detail
            )
        return (
            "GitHub 返回 404：资源不存在。请检查仓库名、Tag 和 Token 权限。"
            + detail
        )

    if exc.status == 422:
        if context == "repo":
            return (
                "GitHub 返回 422：仓库创建被拒绝。\n\n"
                "最常见的原因：同名仓库已经存在，但当前 Token 没有它的访问权。\n"
                "· 想用已有仓库：把 Token 的 Repository access 设为选中该仓库，"
                "或选 All repositories；\n"
                "· 想新建仓库：换一个仓库名；\n"
                "· 也可能是仓库名不符合 GitHub 规则，或账号没有创建公开仓库的权限。"
                + detail
            )
        if context == "release":
            return (
                "GitHub 返回 422：无法创建 Release。\n\n"
                "常见原因：该 Tag 已存在（可能是草稿 Release，或 Tag 指向了已有提交），"
                "或 Tag 名称不符合规则。\n"
                "请换一个 Tag（例如把 -v1 改成 -v2），或到 GitHub 网页检查。"
                + detail
            )
        if context == "upload":
            return (
                "GitHub 返回 422：文件上传被拒绝。\n\n"
                "最常见的原因：同一个 Release 下已经有同名资产。\n"
                "· 换一个资产名或 Tag 后重试；\n"
                "· 如果上次上传中断留下了半成品资产，请到 GitHub 的 Release 页面删除它。"
                + detail
            )
        return "GitHub 返回 422：请求被拒绝（格式或内容不符合要求）。" + detail

    if exc.status >= 500:
        return (
            f"GitHub 服务器返回 {exc.status}。这是 GitHub 侧的临时故障，"
            "请稍后点同一个按钮重试。"
            + detail
        )

    return (
        f"GitHub 返回 HTTP {exc.status}："
        + (exc.message or "请求失败。")
        + detail
    )


def friendly_network_error(exc: NetworkError) -> str:
    detail = str(exc).strip()
    lower = detail.lower()
    if "timed out" in lower or "timeout" in lower:
        reason = "连接 GitHub 超时。可能是网络不稳定，或校园网/代理阻止了连接。"
    elif "certificate" in lower or "ssl" in lower:
        reason = (
            "HTTPS 证书校验失败。请检查系统时间是否正确，或是否有安全软件"
            "拦截了 HTTPS。"
        )
    elif ("getaddrinfo" in lower or "name or service" in lower
          or "nodename" in lower or "11001" in lower):
        reason = "无法解析 GitHub 域名。请检查网络连接或 DNS。"
    elif "reset" in lower or "aborted" in lower or "broken pipe" in lower:
        reason = "连接被中断（网络断开或代理断开）。"
    elif "proxy" in lower or "tunnel" in lower:
        reason = "代理连接失败。请检查代理/VPN 设置。"
    else:
        reason = "无法连接 GitHub。"

    return (
        f"{reason}\n\n"
        "这一步不会丢失你已经填写的内容。检查网络后，点同一个按钮即可重试。\n\n"
        f"技术信息：{detail}"
    )


def _rate_limit_wait(exc: GitHubAPIError) -> float | None:
    """是限流错误就返回建议等待的秒数，否则返回 None。"""
    message = (exc.message or "").lower()
    limited = (
        exc.status == 429
        or exc.rate_limit_remaining == "0"
        or "rate limit" in message
        or "abuse" in message
    )
    if not limited:
        return None
    wait = 0.0
    if exc.retry_after:
        try:
            wait = float(exc.retry_after)
        except ValueError:
            wait = 0.0
    if wait <= 0 and exc.rate_limit_reset:
        try:
            wait = float(exc.rate_limit_reset) - time.time() + 1.0
        except ValueError:
            wait = 0.0
    if wait <= 0:
        wait = 60.0
    return wait


def _sleep_between(seconds: float) -> None:
    """分段 sleep：窗口关闭时 daemon 线程不用等满整段时间。"""
    end = time.monotonic() + max(0.0, seconds)
    while True:
        remaining = end - time.monotonic()
        if remaining <= 0:
            return
        time.sleep(min(remaining, 0.5))


def upload_release_asset(token: str, owner: str, repo: str, release_id: int,
                         asset_name: str, file_path: Path, file_size: int,
                         progress_cb=None, fallback_tag: str = "",
                         retry_cb=None,
                         max_attempts: int = RATE_LIMIT_MAX_ATTEMPTS) -> dict:
    """流式上传单个资产；命中 GitHub 限流时自动等待后重试。"""
    attempt = 0
    while True:
        attempt += 1
        try:
            return _upload_asset_once(
                token=token,
                owner=owner,
                repo=repo,
                release_id=release_id,
                asset_name=asset_name,
                file_path=file_path,
                file_size=file_size,
                progress_cb=progress_cb,
                fallback_tag=fallback_tag,
            )
        except GitHubAPIError as exc:
            wait = _rate_limit_wait(exc)
            if (wait is None or attempt >= max_attempts
                    or wait > RATE_LIMIT_MAX_WAIT):
                raise
            if retry_cb is not None:
                try:
                    retry_cb(attempt, wait, exc)
                except Exception:
                    log_error("限流重试提示异常：\n" + traceback.format_exc())
            _sleep_between(wait)


def _upload_asset_once(token: str, owner: str, repo: str, release_id: int,
                       asset_name: str, file_path: Path, file_size: int,
                       progress_cb=None, fallback_tag: str = "") -> dict:
    """发一遍上传请求，避免把 2GiB 文件读进内存。"""
    path = (
        f"/repos/{urllib.parse.quote(owner, safe='')}/"
        f"{urllib.parse.quote(repo, safe='')}/releases/{int(release_id)}/assets"
        f"?name={urllib.parse.quote(asset_name, safe='')}"
    )
    connection = http.client.HTTPSConnection(UPLOAD_HOST, timeout=60)
    try:
        connection.putrequest("POST", path)
        connection.putheader("Authorization", f"Bearer {token}")
        connection.putheader("User-Agent", USER_AGENT)
        connection.putheader("Accept", ACCEPT)
        connection.putheader("X-GitHub-Api-Version", API_VERSION)
        connection.putheader("Content-Type", "application/octet-stream")
        connection.putheader("Content-Length", str(int(file_size)))
        connection.endheaders()

        sent = 0
        last_report = 0.0
        with file_path.open("rb") as fh:
            while True:
                chunk = fh.read(UPLOAD_CHUNK)
                if not chunk:
                    break
                connection.send(chunk)
                sent += len(chunk)
                now = time.monotonic()
                if progress_cb is not None and (now - last_report >= 0.12
                                                or sent >= file_size):
                    last_report = now
                    progress_cb(sent, file_size)
        if sent != file_size:
            raise NetworkError(
                f"文件大小在读取时发生了变化（计划 {file_size} 字节，实际 {sent} 字节）。"
            )

        response = connection.getresponse()
        raw = response.read()
        status = response.status
        if status not in (200, 201):
            parsed = _decode_json(raw)
            if isinstance(parsed, dict):
                message = str(parsed.get("message") or "")
                errors = _extract_errors(parsed)
            else:
                message = response.reason or ""
                errors = ""
            headers = getattr(response, "headers", None) or {}
            remaining = str(headers.get("X-RateLimit-Remaining") or "")
            reset = str(headers.get("X-RateLimit-Reset") or "")
            retry_after = str(headers.get("Retry-After") or "")
            raise GitHubAPIError(status, message, errors, remaining, reset,
                                 retry_after)

        parsed = _decode_json(raw)
        if not isinstance(parsed, dict):
            raise NetworkError("上传请求已返回，但 GitHub 的响应无法解析。")
        if not parsed.get("browser_download_url"):
            parsed["browser_download_url"] = (
                f"https://github.com/{owner}/{repo}/releases/download/"
                f"{urllib.parse.quote(fallback_tag, safe='')}/"
                f"{urllib.parse.quote(str(parsed.get('name') or asset_name), safe='')}"
            )
        return parsed
    except GitHubAPIError:
        raise
    except (socket.timeout, TimeoutError) as exc:
        raise NetworkError(f"上传连接超时：{exc}") from None
    except (http.client.HTTPException, OSError) as exc:
        raise NetworkError(f"上传连接中断：{exc}") from None
    finally:
        try:
            connection.close()
        except Exception:
            pass


def create_initial_readme(token: str, owner: str, repo: str) -> dict:
    """给空仓库创建首个 commit。空仓库无法创建 tag/Release。"""
    content = (
        "# 传灯资料仓库\n\n"
        "本仓库由传灯上传助手初始化，用于托管学习资料的 GitHub Release 资产。\n\n"
        "资料文件存放在本仓库的 Release 附件中，仓库本身不需要放其他内容。\n"
    )
    payload = {
        "message": "初始化仓库（传灯上传助手）",
        "content": base64.b64encode(content.encode("utf-8")).decode("ascii"),
    }
    path = (f"/repos/{urllib.parse.quote(owner, safe='')}/"
            f"{urllib.parse.quote(repo, safe='')}/contents/README.md")
    return github_api("PUT", path, token, payload)


def is_empty_repository_error(exc: GitHubAPIError) -> bool:
    text = f"{exc.message} {exc.errors}".lower()
    return "empty" in text or "空" in text


def compute_sha256(path: Path, cancel_event: threading.Event, progress_cb=None):
    """流式计算 SHA-256；被取消时返回 None。"""
    total = path.stat().st_size
    digest = hashlib.sha256()
    read = 0
    last_report = 0.0
    with path.open("rb") as fh:
        while True:
            if cancel_event is not None and cancel_event.is_set():
                return None
            chunk = fh.read(HASH_CHUNK)
            if not chunk:
                break
            digest.update(chunk)
            read += len(chunk)
            if progress_cb is not None:
                now = time.monotonic()
                if now - last_report >= 0.15 or read >= total:
                    last_report = now
                    progress_cb(read, total)
    return read, digest.hexdigest()


# ---------------------------------------------------------------------------
# 上传页预填
# ---------------------------------------------------------------------------

PREFILL_HASH = "#fill="
PREFILL_MAX_URL = 32000  # Windows 命令行上限 32767，留点余量

# 仓库自带的说明/许可证不是学习资料，填上传页时自动跳过
_NON_MATERIAL_NAMES = {
    "license", "license.md", "license.txt",
    "readme", "readme.md", "readme.markdown", "readme.txt",
}

_EXT_RE = re.compile(
    r"\.(pdf|docx|doc|md|zip|rar|7z|pptx|ppt|xlsx|xls|txt|epub)$",
    re.IGNORECASE,
)
_EXT_LABELS = {
    "doc": "Word",
    "docx": "Word",
    "md": "Markdown",
    "pdf": "PDF",
    "zip": "压缩包",
    "rar": "压缩包",
    "7z": "压缩包",
    "pptx": "PPT",
    "ppt": "PPT",
    "xlsx": "Excel",
    "xls": "Excel",
    "txt": "TXT",
    "epub": "EPUB",
}

# AI 填写后的格式分类（写入本机历史，供预填过滤与「AI重填」使用）。
AI_FILL_STATUS_KEY = "ai_fill_status"
AI_FILL_VALID = "valid"
AI_FILL_INVALID_FORMAT = "invalid_format"
AI_FILL_FAILED = "failed"
AI_FILL_LABELS = {
    AI_FILL_VALID: "格式正确",
    AI_FILL_INVALID_FORMAT: "格式不正确",
    AI_FILL_FAILED: "未生成",
}
AI_FILL_FORMAT_ERROR_CODE = "AI_OUTPUT_INVALID"
_AI_FILL_ORDER = {AI_FILL_VALID: 0, AI_FILL_INVALID_FORMAT: 1, AI_FILL_FAILED: 2}
AI_SETTINGS_TITLE = "AI辅助助手api_key配置"


def ai_fill_status(record) -> str:
    """一条上传记录的 AI 填写状态。

    - valid：AI 返回的草稿通过结构/白名单校验，可参与预填；
    - invalid_format：AI 有返回但格式不正确，不参与预填，可由「AI重填」再次发送；
    - failed：其他未生成原因（网络、额度、无文字等），不等同于格式错误；
    - ""：尚未使用过 AI。

    旧版本记录没有状态字段：有可通过白名单校验的草稿按格式正确兼容，损坏的草稿按格式不正确处理。
    """
    if not isinstance(record, dict):
        return ""
    explicit = str(record.get(AI_FILL_STATUS_KEY) or "")
    if explicit == AI_FILL_INVALID_FORMAT:
        return explicit
    raw_assist = record.get("ai_assist")
    if raw_assist is not None:
        return AI_FILL_VALID if ai_assist.sanitize_assist_for_prefill(raw_assist) else AI_FILL_INVALID_FORMAT
    if explicit == AI_FILL_FAILED:
        return AI_FILL_FAILED
    return ""


def ai_fill_label(record) -> str:
    """表格/汇总里展示的 AI 填写状态。"""
    return AI_FILL_LABELS.get(ai_fill_status(record), "—")


def is_refill_pending(record) -> bool:
    """是否属于「AI重填」板块：格式不正确或其它原因未生成，都可再次重试。"""
    return ai_fill_status(record) in (AI_FILL_INVALID_FORMAT, AI_FILL_FAILED)


def count_ai_fill_statuses(records) -> dict[str, int]:
    """统计有下载链接记录的 AI 填写状态，供分类汇总与按钮可用性判断。"""
    counts = {AI_FILL_VALID: 0, AI_FILL_INVALID_FORMAT: 0, AI_FILL_FAILED: 0, "none": 0}
    for record in records or []:
        if not isinstance(record, dict) or not str(record.get("url") or "").strip():
            continue
        counts[ai_fill_status(record) or "none"] += 1
    return counts


def ordered_history_indices(records) -> list[int]:
    """展示顺序：格式正确 → 格式不正确 → 其他（未生成/未使用），各组内保持原顺序。"""
    return sorted(
        range(len(records)),
        key=lambda index: (_AI_FILL_ORDER.get(ai_fill_status(records[index]), len(_AI_FILL_ORDER)), index),
    )


def history_batch_key(record, index: int = 0) -> str:
    """给一条历史上传记录生成所属上传批次的键。

    新记录共用同一个 ``upload_batch_id``；旧记录没有该字段，则用同一个 Release 地址
    （缺失时退到 repo + tag）与上传时间（秒）共同判断是否属于同一次上传。
    信息不足以判断时一条记录自成一类，绝不把两次不同上传硬并在一起。
    """
    if not isinstance(record, dict):
        return f"single:{index}"
    for field in (UPLOAD_BATCH_KEY, "upload_batch", "batch_id"):
        value = str(record.get(field) or "").strip()
        if value:
            return f"batch:{value}"
    release = str(record.get("release_url") or "").strip()
    repo = str(record.get("repo") or "").strip()
    tag = str(record.get("tag") or "").strip()
    identity = release or (f"{repo}#{tag}" if (repo or tag) else "")
    when = format_history_time(record.get("time"))
    if identity or when:
        return f"legacy:{identity}|{when}"
    return f"single:{index}"


def group_history_records(records) -> list[dict]:
    """按「是否属于同一次上传」给历史记录分组，保持各组首次出现顺序与组内原顺序。

    返回 ``[{"key": 批次键, "indexes": [原下标...], "records": [记录...]}]``。
    """
    groups: list[dict] = []
    by_key: dict[str, dict] = {}
    full = list(records or [])
    for index, record in enumerate(full):
        if not isinstance(record, dict):
            continue
        key = history_batch_key(record, index)
        group = by_key.get(key)
        if group is None:
            group = {"key": key, "indexes": [], "records": []}
            by_key[key] = group
            groups.append(group)
        group["indexes"].append(index)
        group["records"].append(record)
    return groups


def local_record_file(record) -> Path | None:
    """记录对应的本机文件；缺失或已不是普通文件时返回 None。"""
    if not isinstance(record, dict):
        return None
    raw = str(record.get("file_path") or "").strip()
    if not raw:
        return None
    path = Path(raw)
    try:
        return path if path.is_file() else None
    except OSError:
        return None


def title_from_file_name(file_name: str) -> str:
    """把原文件名变成上传页里用的标题。

    去掉扩展名、学号/姓名前缀、``(Z-Library)`` 标记、下载序号前缀
    （``9_``）和重复下载后缀（``(1)``/``(2)``），最多 120 字。
    """
    name = str(file_name or "").strip()
    match = _EXT_RE.search(name)
    title = name[:match.start()] if match else name
    title = re.sub(r"\s*[（(]\s*z-?\s*library[^）)]*[）)]", "", title,
                   flags=re.IGNORECASE)
    student = re.match(
        r"^\d{10,}[_\s]+[\u4e00-\u9fa5·]{2,4}[_\s]+(.+)$", title)
    if student:
        title = student.group(1)
    else:
        title = re.sub(r"^\d{10,}[_\s]+", "", title)
    title = re.sub(r"^\d{1,3}_", "", title)
    while re.search(r"[（(]\d+[）)]\s*$", title):
        title = re.sub(r"[（(]\d+[）)]\s*$", "", title)
    title = title.strip(" _-")
    return (title or "未命名资料")[:120]


def _unique_titles(rows: list[dict]) -> None:
    """同一批里标题重复时做区分：扩展名不同标格式，否则加序号。"""
    groups: dict[str, list[dict]] = {}
    for row in rows:
        groups.setdefault(row["title"], []).append(row)
    for title, items in groups.items():
        if len(items) < 2:
            continue
        labels = [_EXT_LABELS.get(item.get("ext", ""), "") for item in items]
        if all(labels) and len(set(labels)) == len(labels):
            for item, label in zip(items, labels):
                item["title"] = f"{title}（{label}）"[:120]
        else:
            for number, item in enumerate(items, 1):
                if number > 1:
                    item["title"] = f"{title}（{number}）"[:120]


def records_to_prefill_rows(records) -> list[dict]:
    """把上传记录整理成上传页要的行；去重并处理同名标题。

    没有 AI 草稿时仍是原来的 {url, title}；有草稿时额外带受白名单校验的 assist。
    只有 AI 返回格式正确的文件才会进入预填；格式不正确的整条跳过（连链接/标题也不填），
    待用户点「AI重填」成功后才恢复为可预填。未使用 AI 或非格式类失败仍按原方式只填链接和标题。
    """
    rows: list[dict] = []
    seen: set[str] = set()
    for record in records:
        if not isinstance(record, dict):
            continue
        url = str(record.get("url") or "").strip()
        if not url or url in seen:
            continue
        name = str(record.get("file_name") or "").strip()
        if name.lower() in _NON_MATERIAL_NAMES:
            continue
        if ai_fill_status(record) == AI_FILL_INVALID_FORMAT:
            # 返回格式不正确的文件先不进入上传页；避免把不完整/错位的草稿带过去。
            continue
        seen.add(url)
        row = {
            "url": url,
            "title": title_from_file_name(name) if name else "未命名资料",
            "ext": (Path(name).suffix.lstrip(".").lower() if name else ""),
        }
        assist = ai_assist.sanitize_assist_for_prefill(record.get("ai_assist"))
        if assist:
            row["assist"] = assist
        preview_url = safe_github_preview_url(record.get("preview_url"))
        if preview_url:
            row["preview_url"] = preview_url
        rows.append(row)
    _unique_titles(rows)
    result = []
    for row in rows:
        item = {"url": row["url"], "title": row["title"]}
        if "assist" in row:
            item["assist"] = row["assist"]
        if "preview_url" in row:
            item["preview_url"] = row["preview_url"]
        result.append(item)
    return result


def safe_github_preview_url(value) -> str:
    """只允许助手自己上传到 GitHub Release 的 HTTPS 预览图地址进入预填。"""
    text = str(value or "").strip()
    if not text or len(text) > 500:
        return ""
    try:
        parsed = urllib.parse.urlparse(text)
    except ValueError:
        return ""
    if parsed.scheme != "https" or parsed.hostname != "github.com" or parsed.username or parsed.password:
        return ""
    if "/releases/download/" not in parsed.path or ".." in parsed.path:
        return ""
    return text


def build_prefill_url(rows, base: str = SUBMIT_URL) -> str:
    """把链接、标题和可选 AI 草稿打包进 URL hash；明文和压缩取更短的那个。

    没有任何草稿时保持 v1 形状；有草稿才升级 v2，草稿里绝不包含 key/原文。
    """
    has_assist = any(isinstance(row.get("assist"), dict) for row in rows)
    has_preview = any(bool(safe_github_preview_url(row.get("preview_url"))) for row in rows)
    has_extra = has_assist or has_preview
    packed_rows = []
    for row in rows:
        pair = [str(row["url"]), str(row["title"])[:120]]
        if has_extra:
            extra = {}
            assist = ai_assist.sanitize_assist_for_prefill(row.get("assist"))
            if assist:
                extra["assist"] = assist
            preview_url = safe_github_preview_url(row.get("preview_url"))
            if preview_url:
                extra["preview_url"] = preview_url
            if extra:
                pair.append(extra)
        packed_rows.append(pair)
    payload = {"v": 2 if has_extra else 1, "rows": packed_rows}
    raw = json.dumps(payload, ensure_ascii=False,
                     separators=(",", ":")).encode("utf-8")
    plain = "j:" + base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    compressor = zlib.compressobj(9, zlib.DEFLATED, -15)
    deflated = compressor.compress(raw) + compressor.flush()
    packed = "z:" + base64.urlsafe_b64encode(deflated).decode("ascii").rstrip("=")
    return base + PREFILL_HASH + (packed if len(packed) < len(plain) else plain)


def build_prefill_url_with_fallback(rows, base: str = SUBMIT_URL):
    """返回 (url, extras_dropped)。附加草稿/预览导致地址过长时退回只填链接标题的 v1。"""
    rows = list(rows)
    url = build_prefill_url(rows, base)
    has_extra = any(
        isinstance(row.get("assist"), dict) or bool(safe_github_preview_url(row.get("preview_url")))
        for row in rows
    )
    if has_extra and len(url) > PREFILL_MAX_URL:
        plain_rows = [{"url": row["url"], "title": row["title"]} for row in rows]
        return build_prefill_url(plain_rows, base), True
    return url, False


def find_browser_executable() -> str | None:
    """找一个可以用来打开长链接的浏览器（Edge/Chrome/Firefox）。"""
    candidates: list[str] = []
    try:
        import winreg
    except ImportError:
        winreg = None
    if winreg is not None:
        for name in ("msedge.exe", "chrome.exe", "firefox.exe", "brave.exe"):
            try:
                with winreg.OpenKey(
                        winreg.HKEY_LOCAL_MACHINE,
                        rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{name}") as key:
                    value, _ = winreg.QueryValueEx(key, "")
                    if value:
                        candidates.append(str(value))
            except OSError:
                continue
    candidates.extend([
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ])
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    return None


def open_url_in_browser(url: str) -> bool:
    """用系统命令行打开链接，长 URL 不会被截断。"""
    if len(url) > PREFILL_MAX_URL:
        return False
    executable = find_browser_executable()
    if not executable:
        return False
    try:
        flags = getattr(subprocess, "DETACHED_PROCESS", 0)
        subprocess.Popen([executable, url], close_fds=True,
                         creationflags=flags)
        return True
    except OSError as exc:
        log_error(f"打开浏览器失败 {url[:120]}: {exc}")
        return False


# ---------------------------------------------------------------------------
# 界面
# ---------------------------------------------------------------------------

def configure_fonts_and_styles(root: tk.Tk):
    families = set()
    try:
        families = set(tkfont.families(root))
    except tk.TclError:
        pass

    family = None
    for candidate in ("Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI",
                      "Noto Sans CJK SC", "PingFang SC"):
        if candidate in families:
            family = candidate
            break
    if family is None:
        try:
            family = tkfont.nametofont("TkDefaultFont").actual("family")
        except tk.TclError:
            family = "TkDefaultFont"

    for name in ("TkDefaultFont", "TkTextFont", "TkMenuFont", "TkHeadingFont",
                 "TkCaptionFont", "TkSmallCaptionFont", "TkIconFont",
                 "TkTooltipFont"):
        try:
            font = tkfont.nametofont(name)
            font.configure(family=family, size=10)
        except (tk.TclError, ValueError):
            pass

    mono = None
    for candidate in ("Consolas", "Cascadia Mono", "Courier New"):
        if candidate in families:
            mono = candidate
            break
    if mono is None:
        try:
            mono = tkfont.nametofont("TkFixedFont").actual("family")
        except tk.TclError:
            mono = "Courier New"

    style = ttk.Style(root)
    try:
        # clam 主题允许完整控制颜色、边框与选中态，适合统一的低饱和护眼配色。
        style.theme_use("clam")
    except tk.TclError:
        try:
            style.theme_use("default")
        except tk.TclError:
            pass

    line_space = 16
    try:
        line_space = tkfont.nametofont("TkDefaultFont").metrics("linespace")
    except tk.TclError:
        pass

    p = PALETTE
    root.configure(bg=p["bg"])
    style.configure(
        ".", background=p["bg"], foreground=p["text"], font=(family, 10),
        bordercolor=p["border"], lightcolor=p["surface"], darkcolor=p["surface"],
        troughcolor=p["surface_alt"], focuscolor=p["bg"],
    )
    style.configure("TFrame", background=p["bg"])
    style.configure("Surface.TFrame", background=p["surface"])
    style.configure("TLabel", background=p["bg"], foreground=p["text"])
    style.configure("Surface.TLabel", background=p["surface"], foreground=p["text"])
    style.configure("Title.TLabel", font=(family, 15, "bold"), background=p["bg"], foreground=p["text"])
    style.configure("Brand.TLabel", font=(family, 21, "bold"), background=p["bg"], foreground=p["text"])
    style.configure("Subtitle.TLabel", font=(family, 10), background=p["bg"], foreground=p["muted"])
    style.configure("Section.TLabel", font=(family, 11, "bold"), background=p["surface"], foreground=p["text"])
    style.configure("DialogTitle.TLabel", font=(family, 17, "bold"), background=p["surface"], foreground=p["text"])
    style.configure("Hint.TLabel", foreground=p["muted"], background=p["bg"])
    style.configure("HintSurface.TLabel", foreground=p["muted"], background=p["surface"])
    style.configure("Success.TLabel", foreground=p["success"], background=p["surface"])
    style.configure("SuccessStrong.TLabel", foreground=p["success"], background=p["surface"],
                    font=(family, 10, "bold"))
    style.configure("Danger.TLabel", foreground=p["danger"], background=p["surface"])
    style.configure("Link.TLabel", foreground=p["accent"], background=p["surface"])
    style.configure("FileName.TLabel", font=(family, 10, "bold"), background=p["surface"], foreground=p["text"])
    style.configure("TLabelframe.Label", font=(family, 10, "bold"), background=p["bg"], foreground=p["text"])

    # 输入框：暖灰绿底、无明显外框，聚焦时用墨绿描边提示。
    style.configure(
        "TEntry", fieldbackground=p["surface_alt"], foreground=p["text"],
        insertcolor=p["text"], bordercolor=p["border"], lightcolor=p["surface_alt"],
        darkcolor=p["surface_alt"], padding=(10, 7), relief="flat",
    )
    style.map(
        "TEntry", fieldbackground=[("readonly", p["surface_alt"]), ("disabled", p["surface_alt"])],
        foreground=[("readonly", p["text"]), ("disabled", p["muted"])],
        bordercolor=[("focus", p["accent"])], lightcolor=[("focus", p["accent"])],
        darkcolor=[("focus", p["accent"])],
    )
    style.configure("Result.TEntry", fieldbackground=p["surface_alt"], padding=(10, 8))

    # 复选与单选保持同一低饱和绿色。
    for name, background in (("TCheckbutton", p["bg"]), ("Surface.TCheckbutton", p["surface"])):
        style.configure(
            name, background=background, foreground=p["text"], focuscolor=background,
            indicatorbackground=p["surface_alt"], indicatorforeground=p["accent"],
            padding=(0, 4), font=(family, 10),
        )
        style.map(
            name, background=[("active", background)], foreground=[("disabled", p["subtle"])],
        )

    # 按钮：主操作墨绿实心；次操作为浅底描边；安静操作只改底色与字色。
    def button_style(name, bg, fg, border, padding, bold=False, disabled_bg=None, disabled_fg=None, hover=None, pressed=None):
        style.configure(
            name, background=bg, foreground=fg, bordercolor=border, lightcolor=bg, darkcolor=bg,
            borderwidth=0 if border == bg else 1, relief="flat", padding=padding,
            focuscolor=bg, font=(family, 10, "bold" if bold else "normal"),
        )
        style.map(
            name,
            background=[("disabled", disabled_bg or p["disabled_bg"]), ("pressed", pressed or hover or bg), ("active", hover or bg)],
            foreground=[("disabled", disabled_fg or p["disabled_fg"]), ("pressed", fg), ("active", fg)],
            bordercolor=[("disabled", disabled_bg or p["disabled_bg"]), ("active", hover or border)],
            lightcolor=[("disabled", disabled_bg or p["disabled_bg"]), ("pressed", pressed or hover or bg), ("active", hover or bg)],
            darkcolor=[("disabled", disabled_bg or p["disabled_bg"]), ("pressed", pressed or hover or bg), ("active", hover or bg)],
        )

    button_style("Primary.TButton", p["accent"], p["accent_text"], p["accent"], (20, 9), True,
                 hover=p["accent_hover"], pressed=p["accent_hover"])
    button_style("AccentSoft.TButton", p["accent_soft"], p["accent"], p["accent_soft"], (16, 9), True,
                 hover=p["accent_soft_hover"], pressed=p["accent_soft_hover"])
    button_style("Secondary.TButton", p["surface"], p["text"], p["border_strong"], (13, 7),
                 hover=p["accent_soft"], pressed=p["accent_soft_hover"])
    button_style("Soft.TButton", p["surface_alt"], p["text"], p["border_strong"], (13, 7),
                 hover=p["accent_soft"], pressed=p["accent_soft_hover"])
    button_style("Toolbar.TButton", p["surface_alt"], p["muted"], p["border"], (10, 5),
                 hover=p["accent_soft"], pressed=p["accent_soft_hover"])
    button_style("Ghost.TButton", p["bg"], p["muted"], p["bg"], (11, 8),
                 hover=p["accent_soft"], pressed=p["accent_soft_hover"])
    button_style("Settings.TButton", p["surface"], p["text"], p["border_strong"], (14, 8), True,
                 hover=p["accent_soft"], pressed=p["accent_soft_hover"])
    button_style("Upload.TButton", p["accent"], p["accent_text"], p["accent"], (18, 8), True,
                 hover=p["accent_hover"], pressed=p["accent_hover"])
    button_style("BigFile.TButton", p["accent"], p["accent_text"], p["accent"], (20, 9), True,
                 hover=p["accent_hover"], pressed=p["accent_hover"])
    button_style("BigCopy.TButton", p["accent_soft"], p["accent"], p["accent_soft"], (16, 9), True,
                 hover=p["accent_soft_hover"], pressed=p["accent_soft_hover"])

    # 进度条、细分隔线、笔记本标签页。
    style.configure(
        "Soft.Horizontal.TProgressbar", troughcolor=p["surface_soft"], background=p["accent"],
        bordercolor=p["surface_soft"], lightcolor=p["accent"], darkcolor=p["accent"],
        thickness=7, borderwidth=0,
    )
    style.configure("TSeparator", background=p["border"])
    style.configure("TNotebook", background=p["bg"], borderwidth=0, tabmargins=(0, 0, 0, 0))
    style.configure(
        "TNotebook.Tab", background=p["bg"], foreground=p["muted"], padding=(18, 10),
        font=(family, 10, "bold"), borderwidth=0, lightcolor=p["bg"], darkcolor=p["bg"],
        bordercolor=p["bg"],
    )
    style.map(
        "TNotebook.Tab",
        background=[("selected", p["surface"]), ("active", p["accent_soft"])],
        foreground=[("selected", p["accent"]), ("active", p["text"])],
        lightcolor=[("selected", p["surface"])], darkcolor=[("selected", p["surface"])],
        bordercolor=[("selected", p["border"]), ("active", p["accent_soft"])],
    )

    # 表格与滚动条：无重边框，选中行为浅绿，不大面积纯白。
    style.configure(
        "Treeview", background=p["surface"], fieldbackground=p["surface"], foreground=p["text"],
        bordercolor=p["border"], lightcolor=p["surface"], darkcolor=p["surface"],
        font=(family, 10), rowheight=max(30, line_space + 10), borderwidth=0, relief="flat",
    )
    style.map(
        "Treeview", background=[("selected", p["selection"])], foreground=[("selected", p["text"])],
        bordercolor=[("focus", p["border"])],
    )
    style.configure(
        "Treeview.Heading", background=p["surface_alt"], foreground=p["muted"],
        font=(family, 10, "bold"), relief="flat", padding=(8, 7), borderwidth=0,
        lightcolor=p["surface_alt"], darkcolor=p["surface_alt"], bordercolor=p["border"],
    )
    style.map("Treeview.Heading", background=[("active", p["accent_soft"])], foreground=[("active", p["text"])])
    for orient in ("Vertical", "Horizontal"):
        name = f"{orient}.TScrollbar"
        style.configure(
            name, troughcolor=p["surface"], background=p["border_strong"], bordercolor=p["surface"],
            lightcolor=p["border_strong"], darkcolor=p["border_strong"], arrowcolor=p["muted"],
            gripcount=0, relief="flat", borderwidth=0, arrowsize=12,
        )
        style.map(name, background=[("active", p["accent"]), ("pressed", p["accent_hover"])],
                  arrowcolor=[("active", p["accent_text"])])
    return family, mono, line_space


class ChuandengUploaderApp:
    def __init__(self, root: tk.Tk, scale: float = 1.0):
        self.root = root
        self.scale = scale if scale and scale > 0 else 1.0
        self.root.withdraw()
        self.root.title(APP_TITLE)

        self.ui_queue: "queue.Queue[tuple]" = queue.Queue()
        self._closing = False
        self._poll_id = None
        self._programmatic = False

        self._active_token = ""
        self._active_login = ""
        self._token_busy = False
        self._repo_busy = False
        self._upload_running = False
        self._hash_ready = False
        self._hash_gen = 0
        self._hash_cancel = None
        self._prepare_running = False
        self.selected_files = []
        # 从 ZIP 拆出的 PDF 临时副本所在目录；上传成功后仍需保留给本次 AI 草稿读取，退出时清理。
        self._archive_temp_dirs: list[Path] = []
        self._repo_url = ""
        self._repo_full_checked = ""
        self._history_window = None

        self._tag_auto = True
        self._title_auto = True

        self.config = {}
        self.history = []
        self.current_records = []
        # 「AI重填」板块：AI 未成功生成（格式不正确/其它原因未生成）、等待重填的记录。
        self.refill_records = []
        self._settings_window = None
        self._settings_notebook = None
        self._settings_account_var = None
        self._settings_repo_var = None
        self._settings_key_var = None
        self._settings_base_var = None
        self._settings_model_var = None
        self._settings_key_state_var = None
        self._settings_tag_var = None
        self._settings_title_var = None
        self._settings_split_var = None
        self._history_ai_button = None
        self._history_tree = None
        self.token_entry = None
        self.show_token_check = None
        self.verify_button = None
        self.repo_entry = None
        self.repo_button = None
        self._ai_running = False
        self.ai_settings = ai_assist.AISettings()
        self.ai_key = ""
        self.ai_key_store = ai_assist.WindowsDpapiKeyStore(AI_KEY_PATH)
        # 本机草稿缓存：只保存经白名单校验的字段，不保存 Key、原文或原始回答。
        self.ai_cache = ai_assist.AIResultCache(AI_CACHE_PATH)

        self.font_family, self.mono_family, self._line_space = configure_fonts_and_styles(root)

        self._create_variables()
        self._build_ui()
        self._load_local_state()
        self._bind_events()
        self._update_upload_button()
        self._update_history_buttons()
        self._finalize_window()

        self.root.report_callback_exception = self._on_tk_exception
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)
        self.root.deiconify()

    # ---- 尺寸 / 变量 ------------------------------------------------------

    def _px(self, value: int) -> int:
        return max(1, int(round(value * self.scale)))

    def _create_variables(self) -> None:
        self.token_var = tk.StringVar(value="")
        self.show_token_var = tk.BooleanVar(value=False)
        self.repo_var = tk.StringVar(value=DEFAULT_REPO)
        self.tag_var = tk.StringVar(value="v1.0")
        self.title_var = tk.StringVar(value="传灯文件上传")
        self.file_var = tk.StringVar(value="未选择文件")
        self.size_var = tk.StringVar(value="")
        self.progress_var = tk.DoubleVar(value=0.0)
        self.progress_text_var = tk.StringVar(value="—")
        # 新增的文件数量进度条：已上传成功的文件数 / 本次要上传的文件总数。
        self.batch_progress_var = tk.DoubleVar(value=0.0)
        self.upload_count_var = tk.StringVar(value="已上传 0/0 个文件")
        self.status_var = tk.StringVar(value="就绪")
        # 本次上传的 AI 填写分类汇总（格式正确 / 格式不正确）。
        self.ai_summary_var = tk.StringVar(value="")
        # AI重填板块的待重填数量。
        self.refill_summary_var = tk.StringVar(value="")
        # 默认整包上传（由 AI 读取本地包内摘要写元数据）；勾选后才把 ZIP 内 PDF 拆成独立资料。
        self.split_archive_var = tk.BooleanVar(value=False)

    # ---- 构建界面 ----------------------------------------------------------

    def _build_ui(self) -> None:
        main = ttk.Frame(self.root, padding=(self._px(24), self._px(15),
                                             self._px(24), self._px(10)))
        main.grid(row=0, column=0, sticky="nsew")
        self.root.columnconfigure(0, weight=1)
        self.root.rowconfigure(0, weight=1)
        main.columnconfigure(0, weight=1)
        # 「本次上传内容」在上、「AI重填」在下；两个列表都能随窗口高度伸展。
        main.rowconfigure(3, weight=3)
        main.rowconfigure(4, weight=1)

        self._build_header(main)
        self._build_status_strip(main)
        self._build_upload_frame(main)
        self._build_history_frame(main)
        self._build_refill_frame(main)
        self._build_status_bar(main)

    def _new_card(self, parent, row: int, *, weight: bool = False):
        """浅色护眼卡片：暖白底、1px 柔绿灰描边，替代厚重的系统分组框。"""
        p = PALETTE
        card = tk.Frame(parent, bg=p["surface"], highlightbackground=p["border"],
                        highlightcolor=p["border"], highlightthickness=1, bd=0,
                        relief="flat")
        card.grid(row=row, column=0, sticky="nsew" if weight else "ew",
                  pady=(0, self._px(6)))
        card.columnconfigure(0, weight=1)
        if weight:
            card.rowconfigure(0, weight=1)
        return card

    def _build_header(self, parent) -> None:
        header = ttk.Frame(parent)
        header.grid(row=0, column=0, sticky="ew", pady=(0, self._px(10)))
        header.columnconfigure(0, weight=1)

        brand = ttk.Frame(header)
        brand.grid(row=0, column=0, sticky="w")
        # 左上角改为图形化图标（程序内绘制的小灯焰徽标，不是文字），图标与标题只占一行。
        self.brand_icon = self._make_brand_icon(self._px(34))
        self.brand_logo = tk.Label(
            brand, image=self.brand_icon, text="", bg=PALETTE["bg"],
            bd=0, padx=0, pady=0)
        self.brand_logo.grid(row=0, column=0, padx=(0, self._px(10)), sticky="w")
        self.brand_title_label = ttk.Label(brand, text=APP_TITLE, style="Brand.TLabel")
        self.brand_title_label.grid(row=0, column=1, sticky="w")

        # 右上角：帮助是安静按钮；设置是唯一入口，集中全部配置（GitHub、仓库、AI、上传参数）。
        self.help_button = ttk.Button(
            header, text="使用说明", style="Ghost.TButton", command=self._open_readme)
        self.help_button.grid(row=0, column=1, sticky="e", padx=(0, self._px(8)))
        self.settings_button = ttk.Button(
            header, text="⚙  设置", style="Settings.TButton",
            command=self._open_settings)
        self.settings_button.grid(row=0, column=2, sticky="e")

    def _make_brand_icon(self, size: int) -> tk.PhotoImage:
        """画圆形的灯焰徽标：墨绿渐变圆底 + 暖金外焰 + 乳白内焰。

        用 4×4 超采样与背景色混合获得平滑边缘，纯 Tk 绘制，不依赖额外图像库。
        """
        size = max(16, min(64, int(size)))
        icon = tk.PhotoImage(width=size, height=size)

        def rgb(value: str) -> tuple[int, int, int]:
            return (int(value[1:3], 16), int(value[3:5], 16), int(value[5:7], 16))

        def mix(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
            t = max(0.0, min(1.0, t))
            return (round(a[0] + (b[0] - a[0]) * t),
                    round(a[1] + (b[1] - a[1]) * t),
                    round(a[2] + (b[2] - a[2]) * t))

        bg = rgb(PALETTE["bg"])
        # 圆底由左上浅墨绿过渡到右下深墨绿；火焰自上而下由浅金到暖金，内焰乳白。
        badge_a, badge_b = (86, 152, 126), (47, 102, 80)
        outer_a, outer_b = (252, 226, 168), (242, 184, 94)
        inner_a, inner_b = (255, 250, 236), (255, 241, 207)

        def cubic(p0, p1, p2, p3, steps: int = 12):
            points = []
            for i in range(steps + 1):
                t = i / steps
                u = 1.0 - t
                points.append((
                    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
                    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
                ))
            return points

        def flame_polygon(top_y: float, bottom_y: float, half: float, bulge_y: float):
            """上尖下圆的水滴形火焰轮廓（从左下绕到右上闭合）。"""
            right = cubic((0.5, top_y),
                          (0.5 + half * 0.42, top_y + (bulge_y - top_y) * 0.34),
                          (0.5 + half * 1.02, top_y + (bulge_y - top_y) * 0.70),
                          (0.5 + half, bulge_y))
            right += cubic((0.5 + half, bulge_y),
                           (0.5 + half, bulge_y + (bottom_y - bulge_y) * 0.56),
                           (0.5 + half * 0.56, bottom_y),
                           (0.5, bottom_y))[1:]
            left = [(1.0 - x, y) for x, y in reversed(right[1:-1])]
            return right + left

        def inside(poly, x: float, y: float) -> bool:
            odd = False
            prev = len(poly) - 1
            for i in range(len(poly)):
                xi, yi = poly[i]
                xj, yj = poly[prev]
                if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                    odd = not odd
                prev = i
            return odd

        outer_poly = flame_polygon(0.155, 0.845, 0.245, 0.600)
        inner_poly = flame_polygon(0.465, 0.795, 0.140, 0.670)
        subsamples = 4
        total = subsamples * subsamples
        radius = 0.485

        for py in range(size):
            for px in range(size):
                r = g = b = 0
                for sy in range(subsamples):
                    y = (py + (sy + 0.5) / subsamples) / size
                    for sx in range(subsamples):
                        x = (px + (sx + 0.5) / subsamples) / size
                        dx, dy = x - 0.5, y - 0.5
                        if dx * dx + dy * dy > radius * radius:
                            color = bg
                        else:
                            color = mix(badge_a, badge_b, (x + y - 0.15) / 0.85)
                            if inside(outer_poly, x, y):
                                color = mix(outer_a, outer_b, (y - 0.155) / 0.69)
                                if inside(inner_poly, x, y):
                                    color = mix(inner_a, inner_b, (y - 0.465) / 0.33)
                        r += color[0]
                        g += color[1]
                        b += color[2]
                icon.put("#%02X%02X%02X" % (r // total, g // total, b // total), (px, py))
        return icon

    def _build_status_strip(self, parent) -> None:
        p = PALETTE
        strip = tk.Frame(parent, bg=p["surface"], highlightbackground=p["border"],
                         highlightcolor=p["border"], highlightthickness=1, bd=0)
        strip.grid(row=1, column=0, sticky="ew", pady=(0, self._px(10)))
        strip.columnconfigure(3, weight=1)

        tk.Label(strip, text="连接状态", bg=p["surface"], fg=p["muted"],
                 font=(self.font_family, 9), padx=self._px(14),
                 pady=self._px(9)).grid(row=0, column=0, sticky="w")
        self.account_status_label = tk.Label(
            strip, text="● GitHub 未连接", anchor="w",
            font=(self.font_family, 10, "bold"),
            padx=self._px(12), pady=self._px(5), bd=0)
        self.account_status_label.grid(row=0, column=1, sticky="w",
                                       padx=(0, self._px(8)), pady=self._px(5))

        self.repo_status_label = tk.Label(
            strip, text="● 仓库未准备", anchor="w",
            font=(self.font_family, 10, "bold"),
            padx=self._px(12), pady=self._px(5), bd=0)
        self.repo_status_label.grid(row=0, column=2, sticky="w", pady=self._px(5))
        self.repo_status_label.bind("<Button-1>", self._open_repo_link)
        self._set_account_badge("● GitHub 未连接", "bad")
        self._set_repo_badge("● 仓库未准备", "bad")

    def _build_upload_frame(self, parent) -> None:
        p = PALETTE
        card = self._new_card(parent, row=2)
        self.upload_card = card
        inner = ttk.Frame(card, style="Surface.TFrame",
                          padding=(self._px(18), self._px(8), self._px(18), self._px(8)))
        inner.grid(row=0, column=0, sticky="nsew")
        inner.columnconfigure(0, weight=1)

        # 标题、选择/清空、文件信息与上传主操作合并到一行，给文件列表和进度留出高度。
        head_row = ttk.Frame(inner, style="Surface.TFrame")
        head_row.grid(row=0, column=0, sticky="ew")
        head_row.columnconfigure(3, weight=1)
        ttk.Label(head_row, text="上传资料", style="Section.TLabel").grid(
            row=0, column=0, sticky="w", padx=(0, self._px(12)))
        self.select_button = ttk.Button(
            head_row, text="＋ 选择文件…", style="BigFile.TButton",
            command=self._choose_files)
        self.select_button.grid(row=0, column=1, sticky="w")
        self.clear_button = ttk.Button(
            head_row, text="清空列表", style="Soft.TButton",
            command=self._clear_files, state="disabled")
        self.clear_button.grid(row=0, column=2, sticky="w", padx=(self._px(8), self._px(12)))
        self.file_label = ttk.Label(
            head_row, textvariable=self.file_var, style="Surface.TLabel",
            anchor="w", width=15)
        self.file_label.grid(row=0, column=3, sticky="w", padx=(0, self._px(6)))
        self.size_label = ttk.Label(
            head_row, textvariable=self.size_var, style="HintSurface.TLabel",
            anchor="e", width=9)
        self.size_label.grid(row=0, column=4, sticky="e", padx=(0, self._px(10)))
        # 「上传到GitHub」从「本次上传内容」移回上传资料板块。
        self.upload_button = ttk.Button(
            head_row, text="上传到GitHub", style="Upload.TButton",
            command=self._start_upload, state="disabled")
        self.upload_button.grid(row=0, column=5, sticky="e")

        list_frame = ttk.Frame(inner, style="Surface.TFrame")
        list_frame.grid(row=1, column=0, sticky="ew", pady=(self._px(6), 0))
        list_frame.columnconfigure(0, weight=1)
        list_shell = tk.Frame(list_frame, bg=p["surface_alt"], highlightbackground=p["border"],
                              highlightcolor=p["accent"], highlightthickness=1, bd=0)
        list_shell.grid(row=0, column=0, sticky="ew")
        list_shell.columnconfigure(0, weight=1)
        self.file_listbox = tk.Listbox(
            list_shell, height=2, activestyle="none", exportselection=False,
            font=(self.font_family, 10), bg=p["surface_alt"], fg=p["text"],
            selectbackground=p["selection"], selectforeground=p["text"],
            highlightthickness=0, borderwidth=0, relief="flat",
            disabledforeground=p["subtle"])
        self.file_listbox.grid(row=0, column=0, sticky="ew",
                               padx=self._px(8), pady=self._px(5))
        list_scroll = ttk.Scrollbar(list_frame, orient="vertical",
                                    command=self.file_listbox.yview)
        self.file_listbox.configure(yscrollcommand=list_scroll.set)
        list_scroll.grid(row=0, column=1, sticky="ns")

        # 两条进度条同起点、同长度，较短且上下对齐；文字放到右侧，不再占一整行。
        progress = ttk.Frame(inner, style="Surface.TFrame")
        progress.grid(row=2, column=0, sticky="ew", pady=(self._px(6), 0))
        progress.columnconfigure(1, weight=1)
        bar_length = self._px(300)
        self.progress_bar = ttk.Progressbar(
            progress, variable=self.progress_var, maximum=100.0, length=bar_length,
            mode="determinate", style="Soft.Horizontal.TProgressbar")
        self.progress_bar.grid(row=0, column=0, sticky="w")
        self.progress_text_label = ttk.Label(
            progress, textvariable=self.progress_text_var, style="HintSurface.TLabel", anchor="w")
        self.progress_text_label.grid(row=0, column=1, sticky="w", padx=(self._px(8), 0))
        # 文件数量进度条：显示已上传成功文件数 / 总文件数，不再额外显示「文件进度」文字。
        self.batch_progress_bar = ttk.Progressbar(
            progress, variable=self.batch_progress_var, maximum=100.0, length=bar_length,
            mode="determinate", style="Soft.Horizontal.TProgressbar")
        self.batch_progress_bar.grid(row=1, column=0, sticky="w", pady=(self._px(4), 0))
        self.upload_count_label = ttk.Label(
            progress, textvariable=self.upload_count_var, style="HintSurface.TLabel", anchor="w")
        self.upload_count_label.grid(row=1, column=1, sticky="w",
                                     padx=(self._px(8), 0), pady=(self._px(4), 0))

    def _build_refill_frame(self, parent) -> None:
        """「AI重填」板块（位于本次上传内容下方）：存放 AI 未成功生成、可再次重试的资料。"""
        p = PALETTE
        card = self._new_card(parent, row=4, weight=True)
        self.refill_card = card
        inner = ttk.Frame(card, style="Surface.TFrame",
                          padding=(self._px(18), self._px(8), self._px(18), self._px(8)))
        inner.grid(row=0, column=0, sticky="nsew")
        inner.columnconfigure(0, weight=1)
        inner.rowconfigure(1, weight=1)

        head = ttk.Frame(inner, style="Surface.TFrame")
        head.grid(row=0, column=0, sticky="ew", pady=(0, self._px(4)))
        head.columnconfigure(2, weight=1)
        ttk.Label(head, text="AI重填", style="Section.TLabel").grid(row=0, column=0, sticky="w")
        ttk.Label(head, text="Ctrl / Shift 多选；不选则重填全部", style="HintSurface.TLabel").grid(
            row=0, column=1, sticky="w", padx=(self._px(10), 0))
        ttk.Label(
            head, textvariable=self.refill_summary_var, style="HintSurface.TLabel", anchor="e",
        ).grid(row=0, column=3, sticky="e", padx=(self._px(10), 0))

        # 列表在左、操作按钮在右，按钮不再占用列表下方的行。
        content = ttk.Frame(inner, style="Surface.TFrame")
        content.grid(row=1, column=0, sticky="nsew")
        content.columnconfigure(0, weight=1)
        content.rowconfigure(0, weight=1)
        tree_frame = ttk.Frame(content, style="Surface.TFrame")
        tree_frame.grid(row=0, column=0, sticky="nsew")
        tree_frame.columnconfigure(0, weight=1)
        tree_frame.rowconfigure(0, weight=1)
        columns = ("time", "file", "ai", "url")
        self.refill_tree = ttk.Treeview(
            tree_frame, columns=columns, show="headings", height=3,
            selectmode="extended")
        headings = {
            "time": ("上传时间", self._px(140)),
            "file": ("文件", self._px(200)),
            "ai": ("AI填写", self._px(92)),
            "url": ("下载链接", self._px(200)),
        }
        for key, (text, width) in headings.items():
            self.refill_tree.heading(key, text=text)
            self.refill_tree.column(key, width=width, minwidth=self._px(56),
                                    stretch=True, anchor="w")
        self.refill_tree.column("time", stretch=False)
        self.refill_tree.tag_configure("ai_bad", foreground=p["danger"])
        y_scroll = ttk.Scrollbar(tree_frame, orient="vertical", command=self.refill_tree.yview)
        self.refill_tree.configure(yscrollcommand=y_scroll.set)
        self.refill_tree.grid(row=0, column=0, sticky="nsew")
        y_scroll.grid(row=0, column=1, sticky="ns")

        actions = ttk.Frame(content, style="Surface.TFrame")
        actions.grid(row=0, column=1, sticky="n", padx=(self._px(10), 0))
        actions.columnconfigure(0, weight=1)
        self.ai_refill_button = ttk.Button(
            actions, text="AI重填", style="Soft.TButton", width=16,
            command=self._refill_ai_suggestions, state="disabled")
        self.ai_refill_button.grid(row=0, column=0, sticky="ew")

    def _build_history_frame(self, parent) -> None:
        p = PALETTE
        card = self._new_card(parent, row=3, weight=True)
        inner = ttk.Frame(card, style="Surface.TFrame",
                          padding=(self._px(18), self._px(8), self._px(18), self._px(8)))
        inner.grid(row=0, column=0, sticky="nsew")
        inner.columnconfigure(0, weight=1)
        inner.rowconfigure(1, weight=1)
        self.history_card = card

        history_head = ttk.Frame(inner, style="Surface.TFrame")
        history_head.grid(row=0, column=0, sticky="ew", pady=(0, self._px(6)))
        history_head.columnconfigure(1, weight=1)
        ttk.Label(history_head, text="本次上传内容", style="Section.TLabel").grid(
            row=0, column=0, sticky="w")
        ttk.Label(
            history_head, textvariable=self.ai_summary_var,
            style="HintSurface.TLabel", anchor="e", justify="right",
        ).grid(row=0, column=2, sticky="e", padx=(self._px(10), 0))

        # 列表在左、操作按钮在右；释放整行工具栏高度给列表显示更多记录。
        content = ttk.Frame(inner, style="Surface.TFrame")
        content.grid(row=1, column=0, sticky="nsew")
        content.columnconfigure(0, weight=1)
        content.rowconfigure(0, weight=1)
        tree_frame = ttk.Frame(content, style="Surface.TFrame")
        tree_frame.grid(row=0, column=0, sticky="nsew")
        tree_frame.columnconfigure(0, weight=1)
        tree_frame.rowconfigure(0, weight=1)

        columns = ("time", "file", "ai", "url")
        self.history_tree = ttk.Treeview(
            tree_frame, columns=columns, show="headings", height=4,
            selectmode="browse")
        headings = {
            "time": ("上传时间", self._px(140)),
            "file": ("文件", self._px(210)),
            "ai": ("AI填写", self._px(84)),
            "url": ("下载链接", self._px(200)),
        }
        for key, (text, width) in headings.items():
            self.history_tree.heading(key, text=text)
            self.history_tree.column(key, width=width, minwidth=self._px(60),
                                     stretch=True, anchor="w")
        self.history_tree.column("time", stretch=False)
        self.history_tree.tag_configure("ai_bad", foreground=p["danger"])
        self.history_tree.tag_configure("ai_wait", foreground=p["warning"])

        y_scroll = ttk.Scrollbar(tree_frame, orient="vertical",
                                 command=self.history_tree.yview)
        self.history_tree.configure(yscrollcommand=y_scroll.set)
        self.history_tree.grid(row=0, column=0, sticky="nsew")
        y_scroll.grid(row=0, column=1, sticky="ns")

        actions = ttk.Frame(content, style="Surface.TFrame")
        actions.grid(row=0, column=1, sticky="n", padx=(self._px(10), 0))
        actions.columnconfigure(0, weight=1)
        self.ai_generate_button = ttk.Button(
            actions, text="AI填写资料", style="Soft.TButton", width=16,
            command=self._generate_ai_suggestions, state="disabled")
        self.ai_generate_button.grid(row=0, column=0, sticky="ew", pady=(0, self._px(6)))
        self.submit_button = ttk.Button(
            actions, text="打开上传页并预填", style="AccentSoft.TButton", width=16,
            command=self._open_submit_page)
        self.submit_button.grid(row=1, column=0, sticky="ew", pady=(0, self._px(6)))
        self.batch_history_button = ttk.Button(
            actions, text="历史上传记录", style="Toolbar.TButton", width=16,
            command=self._open_history_window)
        self.batch_history_button.grid(row=2, column=0, sticky="ew")

    def _build_status_bar(self, parent) -> None:
        p = PALETTE
        self.status_label = tk.Label(
            parent, textvariable=self.status_var, anchor="w", bg=p["surface_soft"],
            fg=p["text"], font=(self.font_family, 9), padx=self._px(14),
            pady=self._px(7), bd=0, wraplength=self._px(880), justify="left")
        self.status_label.grid(row=5, column=0, sticky="ew")

    # ---- 本地状态 / 事件绑定 ---------------------------------------------

    def _load_local_state(self) -> None:
        warnings = []
        config, config_error = load_json_file(CONFIG_PATH)
        if isinstance(config, dict):
            self.config = config
        elif config is not None:
            warnings.append("配置文件格式不对")
        if config_error:
            warnings.append(f"配置文件读取失败：{config_error}")
            log_error(f"读取配置失败 {CONFIG_PATH}: {config_error}")

        try:
            self.split_archive_var.set(bool(self.config.get(SPLIT_ZIP_CONFIG_KEY, False)))
        except (AttributeError, tk.TclError):
            self.split_archive_var.set(False)

        token = str(self.config.get("token") or "").strip()
        login = str(self.config.get("login") or "").strip()
        raw_repo = str(self.config.get("repo_name") or "").strip()
        repo = resolve_saved_repo_name(raw_repo)
        if raw_repo and raw_repo.lower() == LEGACY_DEFAULT_REPO:
            # 首次用新版打开旧配置时，把旧默认名落盘迁移；历史记录里的旧仓库链接保持原样。
            self.config["repo_name"] = repo
            try:
                save_json_file(CONFIG_PATH, self.config)
            except OSError as exc:
                log_error(f"迁移默认仓库名失败 {CONFIG_PATH}: {exc}")
        self.ai_settings = ai_assist.settings_from_config(self.config)
        try:
            self.ai_key = self.ai_key_store.load()
        except ai_assist.KeyStoreError:
            self.ai_key = ""
            warnings.append("AI Key 读取失败，请到设置中重填")

        self._set_var(self.token_var, token)
        self._set_var(self.repo_var, repo)
        if token:
            self._active_token = token
            self._active_login = login
            if login:
                self._set_account_badge("● GitHub 已连接", "ok")
            else:
                self._set_account_badge("● GitHub 未连接", "bad")
        else:
            self._set_account_badge("● GitHub 未连接", "bad")
        self._set_repo_badge("● 仓库未准备", "bad")

        history, history_error = load_json_file(HISTORY_PATH)
        if isinstance(history, list):
            self.history = [item for item in history if isinstance(item, dict)]
            # 旧版本有「标记」字段，新版本删掉；顺手清掉
            for item in self.history:
                item.pop("submitted_to_site", None)
        elif history is not None:
            warnings.append("历史记录格式不对")
        if history_error:
            warnings.append(f"历史记录读取失败：{history_error}")
            log_error(f"读取历史失败 {HISTORY_PATH}: {history_error}")
        self._refresh_history_tree()

        if token and login:
            status = "GitHub 已连接。"
        elif token:
            status = "请在设置中连接 GitHub。"
        else:
            status = "请在右上角「设置」中连接 GitHub。"
        if self.history:
            status += f"  本机有 {len(self.history)} 条历史记录。"
        if warnings:
            status += " " + "；".join(warnings)
        self._set_status(status)

    def _bind_events(self) -> None:
        self.token_var.trace_add("write", self._on_token_text_changed)
        self.repo_var.trace_add("write", self._on_repo_text_changed)
        self.tag_var.trace_add("write", self._on_tag_text_changed)
        self.title_var.trace_add("write", self._on_title_text_changed)

        self.history_tree.bind("<Double-1>", self._on_history_double_click)
        self.root.bind("<Control-Return>",
                       lambda _event: self._start_upload())

    def _set_var(self, variable: tk.Variable, value) -> None:
        previous = self._programmatic
        self._programmatic = True
        try:
            variable.set(value)
        finally:
            self._programmatic = previous

    def _on_token_text_changed(self, *_args) -> None:
        if self._programmatic:
            return
        value = self.token_var.get().strip()
        if not value:
            self._set_account_badge("● GitHub 未连接", "bad")
            self._invalidate_repo_status()
        elif self._active_token and value == self._active_token and self._active_login:
            self._set_account_badge("● GitHub 已连接", "ok")
        elif self._active_token and value == self._active_token:
            self._set_account_badge("● GitHub 未连接", "bad")
            self._invalidate_repo_status()
        else:
            self._set_account_badge("● 令牌已修改，请重新连接", "bad")
            self._invalidate_repo_status()

    def _on_repo_text_changed(self, *_args) -> None:
        if self._programmatic:
            return
        current = ""
        if self._active_login:
            current = f"{self._active_login}/{self.repo_var.get().strip()}"
        if not current or current != self._repo_full_checked:
            self._invalidate_repo_status()

    def _on_tag_text_changed(self, *_args) -> None:
        if self._programmatic:
            return
        self._tag_auto = False
        if self._title_auto:
            self._set_var(self.title_var, self.tag_var.get())

    def _on_title_text_changed(self, *_args) -> None:
        if self._programmatic:
            return
        self._title_auto = False

    # ---- 界面小工具 --------------------------------------------------------

    def _set_status(self, text: str) -> None:
        self.status_var.set(one_line(text, 500))

    def _set_badge(self, label, text: str, kind: str) -> None:
        background, foreground = STATUS_COLORS.get(kind, STATUS_COLORS["bad"])
        label.configure(text=text, bg=background, fg=foreground)

    def _set_account_badge(self, text: str, kind: str) -> None:
        if hasattr(self, "account_status_label"):
            self._set_badge(self.account_status_label, text, kind)
        if getattr(self, "_settings_account_var", None) is not None:
            try:
                self._settings_account_var.set(text)
            except tk.TclError:
                pass

    def _set_repo_badge(self, text: str, kind: str) -> None:
        if not hasattr(self, "repo_status_label"):
            return
        self._set_badge(self.repo_status_label, text, kind)
        self.repo_status_label.configure(
            cursor="hand2" if kind == "ok" else "arrow")
        if getattr(self, "_settings_repo_var", None) is not None:
            try:
                self._settings_repo_var.set(text)
            except tk.TclError:
                pass

    def _invalidate_repo_status(self) -> None:
        self._repo_full_checked = ""
        self._repo_url = ""
        self._set_repo_badge("● 仓库未准备", "bad")

    def _open_readme(self) -> None:
        frozen = bool(getattr(sys, "frozen", False))
        exe_dir = Path(sys.executable).resolve().parent if frozen else Path(__file__).resolve().parent
        meipass = Path(getattr(sys, "_MEIPASS", "")) if getattr(sys, "_MEIPASS", None) else None
        candidates = [
            exe_dir / "使用说明.md",
            exe_dir / "README.md",
            meipass / "README.md" if meipass else None,
            README_PATH,
            Path(__file__).resolve().parent.parent / "README.md",
            Path(__file__).resolve().parent / "README.md",
        ]
        readme = next((path for path in candidates if path and path.is_file()), None)
        if readme is None:
            messagebox.showwarning(
                "找不到使用说明",
                "没有找到使用说明文件。\n\n"
                "请确认「使用说明.md」和软件放在同一个文件夹。",
                parent=self.root,
            )
            return
        try:
            if hasattr(os, "startfile"):
                os.startfile(str(readme))
            else:
                webbrowser.open(readme.as_uri())
        except OSError as exc:
            log_error(f"打开使用说明失败 {readme}: {exc}")
            messagebox.showerror(
                "打不开使用说明",
                f"文件在这里：\n{readme}\n\n{exc}",
                parent=self.root,
            )
            return
        self._set_status("已打开使用说明。")

    def _set_progress(self, percent: float, text: str = None) -> None:
        try:
            value = max(0.0, min(100.0, float(percent)))
        except (TypeError, ValueError):
            value = 0.0
        self.progress_var.set(value)
        if text is not None:
            self.progress_text_var.set(text)

    def _toggle_token_visibility(self) -> None:
        if self.token_entry is not None:
            try:
                self.token_entry.configure(show="" if self.show_token_var.get() else "•")
            except tk.TclError:
                pass

    def _configure_if_exists(self, widget_name: str, **options) -> None:
        """设置弹窗关闭后后台回调仍可能收尾；只更新仍存在的控件。"""
        widget = getattr(self, widget_name, None)
        if widget is None:
            return
        try:
            if widget.winfo_exists():
                widget.configure(**options)
        except tk.TclError:
            pass

    def _focus_if_exists(self, widget_name: str) -> None:
        widget = getattr(self, widget_name, None)
        if widget is None:
            return
        try:
            if widget.winfo_exists():
                widget.focus_set()
        except tk.TclError:
            pass

    def _dialog_parent(self):
        """设置窗口打开时以它为消息框父窗口，避免弹窗被模态设置页遮住。"""
        window = getattr(self, "_settings_window", None)
        if window is not None:
            try:
                if window.winfo_exists():
                    return window
            except tk.TclError:
                pass
        return self.root

    def _post(self, callback, *args, **kwargs) -> None:
        if self._closing:
            return
        self.ui_queue.put((callback, args, kwargs))

    def _poll_queue(self) -> None:
        self._poll_id = None
        if self._closing:
            return
        for _ in range(300):
            try:
                callback, args, kwargs = self.ui_queue.get_nowait()
            except queue.Empty:
                break
            try:
                callback(*args, **kwargs)
            except Exception:
                log_error("界面回调异常：\n" + traceback.format_exc())
        if not self._closing:
            self._poll_id = self.root.after(80, self._poll_queue)

    def _on_tk_exception(self, exc, value, tb) -> None:
        log_error("Tk 回调异常：\n" + "".join(
            traceback.format_exception(exc, value, tb)))
        try:
            messagebox.showerror(
                "程序错误",
                f"发生未处理的错误：\n{value}\n\n详情已写入：\n{LOG_PATH}",
                parent=self.root,
            )
        except Exception:
            pass

    def _spawn(self, work, on_success, context: str, on_error=None) -> None:
        def runner():
            try:
                result = work()
            except GitHubAPIError as exc:
                log_error(
                    f"{context} GitHub API 错误 {exc.status}: {exc.message} {exc.errors}")
                error_context = exc.context_override or context
                text = friendly_api_error(exc, error_context)
                self._post(self._handle_task_error, "GitHub 返回错误", text, on_error)
            except NetworkError as exc:
                log_error(f"{context} 网络错误: {exc}")
                text = friendly_network_error(exc)
                self._post(self._handle_task_error, "网络错误", text, on_error)
            except Exception as exc:
                log_error(f"{context} 未预期错误: {exc!r}\n{traceback.format_exc()}")
                text = (
                    f"发生未预期的错误：\n{exc}\n\n"
                    f"详情已写入日志：\n{LOG_PATH}"
                )
                self._post(self._handle_task_error, "程序错误", text, on_error)
            else:
                self._post(on_success, result)

        threading.Thread(target=runner, daemon=True,
                         name=f"chuandeng-{context}").start()

    def _handle_task_error(self, title: str, text: str, on_error=None) -> None:
        if self._closing:
            return
        if on_error is not None:
            try:
                on_error()
            except Exception:
                log_error("错误恢复回调异常：\n" + traceback.format_exc())
        self._set_status(text)
        messagebox.showerror(title, text, parent=self.root)

    # ---- Token -------------------------------------------------------------

    def _verify_token(self) -> None:
        if self._token_busy:
            return
        token = self.token_var.get().strip()
        parent = self._dialog_parent()
        if not token:
            messagebox.showwarning(
                "先粘贴 GitHub 令牌",
                "请把你的 GitHub 令牌粘贴到输入框里，再点「连接 GitHub」。\n\n"
                "不知道怎么生成？点右上角「使用说明」。",
                parent=parent)
            self._focus_if_exists("token_entry")
            return
        if any(ch.isspace() for ch in token):
            messagebox.showerror(
                "令牌格式不对",
                "令牌中间不能有空格或换行，请重新复制一次。",
                parent=parent,
            )
            return

        self._token_busy = True
        self._configure_if_exists("verify_button", state="disabled", text="连接中…")
        self._set_account_badge("● 正在连接 GitHub…", "wait")
        self._set_status("正在连接 GitHub，请稍等…")

        def work():
            return github_api("GET", "/user", token)

        def on_success(user):
            self._token_busy = False
            self._configure_if_exists("verify_button", state="normal", text="连接 GitHub")
            if not isinstance(user, dict):
                self._set_account_badge("● 连接失败，请重试", "bad")
                messagebox.showerror("连接失败", "GitHub 没有返回账号信息。",
                                     parent=self._dialog_parent())
                return
            login = str(user.get("login") or "").strip()
            if not login:
                self._set_account_badge("● 连接失败，请重试", "bad")
                messagebox.showerror("连接失败", "GitHub 没有返回用户名。",
                                     parent=self._dialog_parent())
                return
            changed = (token != self._active_token
                       or login != self._active_login)
            self._active_token = token
            self._active_login = login
            if changed:
                self._invalidate_repo_status()
            self._set_account_badge("● GitHub 已连接", "ok")
            self._persist_config()
            self._set_status("GitHub 已连接。")
            if token.startswith("ghp_"):
                messagebox.showwarning(
                    "建议换一个更安全的令牌",
                    "现在用的是旧式经典令牌（ghp_ 开头），权限通常比实际需要大。\n\n"
                    "有时间的话，建议换成 fine-grained Token，只给需要上传的仓库权限。",
                    parent=self._dialog_parent(),
                )

        def on_error():
            self._token_busy = False
            self._configure_if_exists("verify_button", state="normal", text="连接 GitHub")
            self._set_account_badge("● 连接失败，请重试", "bad")
            self._set_status("连接失败，请检查令牌后重试。")

        self._spawn(work, on_success, "token", on_error)

    def _persist_config(self) -> bool:
        data = dict(self.config)
        token = self.token_var.get().strip()
        if token:
            data["token"] = token
        if self._active_login:
            data["login"] = self._active_login
        data["repo_name"] = self.repo_var.get().strip() or DEFAULT_REPO
        try:
            data[SPLIT_ZIP_CONFIG_KEY] = bool(self.split_archive_var.get())
        except (AttributeError, tk.TclError):
            pass
        try:
            save_json_file(CONFIG_PATH, data)
        except OSError as exc:
            log_error(f"保存配置失败 {CONFIG_PATH}: {exc}")
            self._set_status(f"配置保存失败：{exc}")
            messagebox.showwarning(
                "无法保存配置",
                f"无法写入：\n{CONFIG_PATH}\n\n{exc}\n\n"
                "本次操作仍可继续，但下次启动可能不会记住这些信息。",
                parent=self._dialog_parent(),
            )
            return False
        self.config = data
        return True

    def _require_auth(self):
        token = self.token_var.get().strip()
        parent = self._dialog_parent()
        if not token:
            messagebox.showwarning(
                "先连接 GitHub",
                "请先点右上角「设置」，在「GitHub 与仓库」粘贴 GitHub 令牌，并点「连接 GitHub」。",
                parent=parent,
            )
            self._focus_if_exists("token_entry")
            return None
        if any(ch.isspace() for ch in token):
            messagebox.showerror(
                "令牌格式不对",
                "令牌中间不能有空格或换行，请重新复制一次。",
                parent=parent,
            )
            return None
        if not self._active_token or token != self._active_token or not self._active_login:
            messagebox.showwarning(
                "还没连上 GitHub",
                "请先点右上角「设置」，在「GitHub 与仓库」点「连接 GitHub」，等状态显示已连接后再继续。",
                parent=parent,
            )
            self._focus_if_exists("token_entry")
            return None
        return token, self._active_login

    # ---- 仓库 --------------------------------------------------------------

    def _check_or_create_repo(self) -> None:
        if self._repo_busy:
            return
        auth = self._require_auth()
        if auth is None:
            return
        token, login = auth

        repo = self.repo_var.get().strip()
        error = validate_repo_name(repo)
        if error:
            messagebox.showerror("仓库名不正确", error, parent=self._dialog_parent())
            self._focus_if_exists("repo_entry")
            return

        self._repo_busy = True
        self._configure_if_exists("repo_button", state="disabled", text="检查中…")
        self._set_repo_badge("● 正在检查仓库…", "wait")
        self._set_status(f"正在检查仓库 {login}/{repo}…")

        owner = login

        def work():
            path = (f"/repos/{urllib.parse.quote(owner, safe='')}/"
                    f"{urllib.parse.quote(repo, safe='')}")
            try:
                data = github_api("GET", path, token)
                return data, False
            except GitHubAPIError as exc:
                if exc.status != 404:
                    raise
            payload = {
                "name": repo,
                "private": False,
                "description": "传灯资料托管仓库",
                # 空仓库没有 commit，GitHub 不允许创建 tag / Release，
                # 所以建仓库时顺手生成一个 README 作为初始 commit。
                "auto_init": True,
            }
            data = github_api("POST", "/user/repos", token, payload)
            return data, True

        def on_success(result):
            try:
                data, created = result
            except (TypeError, ValueError):
                data, created = {}, False
            self._repo_busy = False
            self._configure_if_exists("repo_button", state="normal", text="创建/检查仓库")
            if not isinstance(data, dict):
                messagebox.showerror("操作失败", "GitHub 没有返回仓库信息。",
                                     parent=self._dialog_parent())
                return
            canonical = str(data.get("name") or repo)
            html_url = str(data.get("html_url") or
                           f"https://github.com/{owner}/{canonical}")
            self._repo_url = html_url
            self._repo_full_checked = f"{owner}/{canonical}"
            self._set_var(self.repo_var, canonical)
            self._persist_config()
            if created:
                self._set_status(f"仓库 {canonical} 已准备。")
            else:
                self._set_status(f"仓库 {canonical} 已准备。")
            if bool(data.get("private")):
                self._set_repo_badge("● 仓库不公开", "bad")
                messagebox.showwarning(
                    "这是私有仓库",
                    "当前仓库是私有的。上传后的下载链接需要登录 GitHub "
                    "才能访问，别人打开会 404。\n\n"
                    "传灯要求资料可公开访问，请改用公开仓库，或到 GitHub 仓库 "
                    "Settings → General → Danger Zone 把可见性改成 Public。",
                    parent=self._dialog_parent(),
                )
            else:
                self._set_repo_badge(f"● {canonical} 已准备", "ok")
                self.repo_status_label.configure(cursor="hand2")

        def on_error():
            self._repo_busy = False
            self._configure_if_exists("repo_button", state="normal", text="创建/检查仓库")
            self._repo_full_checked = ""
            self._repo_url = ""
            self._set_repo_badge("● 仓库未准备", "bad")
            self._set_status("仓库检查失败。")

        self._spawn(work, on_success, "repo", on_error)

    def _open_repo_link(self, _event=None) -> None:
        if not self._repo_url:
            self._set_status("请先在设置中检查仓库。")
            return
        self._open_url(self._repo_url)

    # ---- 文件 / SHA-256 ----------------------------------------------------

    def _choose_files(self) -> None:
        if self._upload_running:
            messagebox.showinfo("上传中", "请等当前上传结束后再选择新文件。",
                                parent=self.root)
            return
        if self._prepare_running:
            messagebox.showinfo("正在准备文件",
                                "上一批文件还在准备，等几秒再选。",
                                parent=self.root)
            return
        selected = filedialog.askopenfilenames(
            parent=self.root,
            title="选择要上传的文件（可按住 Ctrl 多选）",
            filetypes=[
                ("所有文件", "*.*"),
                ("PDF", "*.pdf"),
                ("Word 文档", "*.docx *.doc"),
                ("演示文稿", "*.pptx *.ppt"),
                ("压缩包", "*.zip *.7z *.rar"),
                ("图片", "*.jpg *.jpeg *.png"),
            ],
        )
        if not selected:
            return

        existing = {str(item["path"]) for item in self.selected_files}
        # 已被拆分的纯 PDF 压缩包不再重复加入：其归档原件路径记录在拆出项的 archive_source 上。
        existing.update(
            str(item.get("archive_source"))
            for item in self.selected_files
            if item.get("archive_source")
        )
        added = 0
        skipped: list[str] = []
        archive_notes: list[str] = []
        want_split = False
        try:
            want_split = bool(self.split_archive_var.get())
        except (AttributeError, tk.TclError):
            want_split = False
        for raw in selected:
            path = Path(raw)
            key = str(path)
            if key in existing:
                continue
            try:
                stat = path.stat()
            except OSError as exc:
                skipped.append(f"{path.name}：无法读取（{exc}）")
                continue
            if not path.is_file():
                skipped.append(f"{path.name}：不是文件")
                continue
            if stat.st_size > MAX_ASSET_BYTES:
                skipped.append(f"{path.name}：超过 2 GiB")
                continue
            if stat.st_size == 0:
                skipped.append(f"{path.name}：0 字节")
                continue

            # 默认整包上传（AI 在本地读取包内摘要写整包元数据）。
            # 只有用户显式勾选“拆成独立资料”时才拆分 ZIP 内的 PDF。
            if path.suffix.lower() == ".zip" and want_split:
                expansion = archive_expand.expand_pdf_archive(path, temp_parent=app_temp.app_temp_root())
                if expansion.members:
                    needed = len(expansion.members) + (1 if expansion.keep_original else 0)
                    if len(self.selected_files) + needed > MAX_BATCH_FILES:
                        if expansion.temp_dir is not None:
                            shutil.rmtree(expansion.temp_dir, ignore_errors=True)
                        skipped.append(
                            f"{path.name}：拆分后需要 {needed} 个位置，超过一次最多 {MAX_BATCH_FILES} 个文件")
                        continue
                    if expansion.temp_dir is not None:
                        self._archive_temp_dirs.append(expansion.temp_dir)
                    existing.add(key)
                    if expansion.keep_original:
                        self.selected_files.append({
                            "path": path,
                            "size": stat.st_size,
                            "mtime": stat.st_mtime_ns,
                            "sha": "",
                            "ready": False,
                            "archive_role": "原包",
                        })
                        added += 1
                    for member in expansion.members:
                        try:
                            member_stat = member.path.stat()
                        except OSError:
                            skipped.append(f"{path.name} 内的 {member.display_name}：临时副本读取失败")
                            continue
                        self.selected_files.append({
                            "path": member.path,
                            "size": int(member.size),
                            "mtime": member_stat.st_mtime_ns,
                            "sha": "",
                            "ready": False,
                            "display_name": member.display_name,
                            "archive_source": str(path),
                            "archive_member": member.original_name,
                        })
                        existing.add(str(member.path))
                        added += 1
                    if expansion.note:
                        archive_notes.append(f"{path.name}：{expansion.note}")
                    continue
                if expansion.note:
                    archive_notes.append(f"{path.name}：{expansion.note}")

            if len(self.selected_files) >= MAX_BATCH_FILES:
                skipped.append(f"一次最多 {MAX_BATCH_FILES} 个文件")
                break
            self.selected_files.append({
                "path": path,
                "size": stat.st_size,
                "mtime": stat.st_mtime_ns,
                "sha": "",
                "ready": False,
            })
            existing.add(key)
            added += 1

        if skipped:
            messagebox.showwarning(
                "部分文件没有加入",
                "下面这些文件被跳过了：\n\n" + "\n".join(skipped[:8]) +
                ("\n…" if len(skipped) > 8 else ""),
                parent=self.root,
            )
        if archive_notes:
            messagebox.showinfo(
                "压缩包处理结果",
                "\n".join(archive_notes[:8]) + ("\n…" if len(archive_notes) > 8 else ""),
                parent=self.root,
            )
        if added == 0:
            return

        self._set_progress(0, "准备中")
        self._set_status(f"已加入 {added} 个文件，正在准备…")
        if not self.tag_var.get().strip():
            self._set_var(self.tag_var, "v1.0")
        if not self.title_var.get().strip():
            self._set_var(self.title_var, "传灯文件上传")
        self._refresh_file_list()
        self._start_prepare()

    def _start_prepare(self) -> None:
        if self._prepare_running:
            return
        pending = [item for item in self.selected_files if not item.get("ready")]
        if not pending:
            self._refresh_file_list()
            self._update_upload_button()
            return
        if self._hash_cancel is not None:
            self._hash_cancel.set()
        self._hash_gen += 1
        generation = self._hash_gen
        cancel_event = threading.Event()
        self._hash_cancel = cancel_event
        self._prepare_running = True
        self.select_button.configure(state="disabled")
        self._refresh_file_list()
        self._update_upload_button()

        def worker():
            items = list(self.selected_files)
            total_files = len(items)
            for index, item in enumerate(items):
                if generation != self._hash_gen or cancel_event.is_set():
                    return
                if item not in self.selected_files or item.get("ready"):
                    continue
                name = upload_item_name(item)
                self._post(self._set_status,
                           f"正在准备 {index + 1}/{total_files}：{name}")

                def progress(read, total):
                    self._post(self._on_hash_progress, generation, read, total)

                try:
                    result = compute_sha256(item["path"], cancel_event, progress)
                    if result is None:
                        return
                    read, digest = result
                    self._post(self._on_file_hashed, generation, item, read, digest)
                except OSError as exc:
                    self._post(self._on_file_hash_error, generation, item,
                               f"读取文件失败：{exc}")
                except Exception as exc:
                    log_error("准备文件异常：\n" + traceback.format_exc())
                    self._post(self._on_file_hash_error, generation, item,
                               f"准备文件失败：{exc}")
            self._post(self._on_prepare_finished, generation)

        threading.Thread(target=worker, daemon=True,
                         name="chuandeng-prepare").start()

    def _on_hash_progress(self, generation: int, read: int, total: int) -> None:
        if generation != self._hash_gen or self._closing:
            return
        percent = (read / total * 100.0) if total else 100.0
        self._set_progress(percent, f"准备 {int(percent)}%")

    def _on_file_hashed(self, generation: int, item: dict, read: int,
                        digest: str) -> None:
        if generation != self._hash_gen or self._closing:
            return
        if item not in self.selected_files:
            return
        if read != item["size"]:
            self.selected_files.remove(item)
            self._refresh_file_list()
            messagebox.showerror(
                "文件被修改过",
                f"{upload_item_name(item)} 在准备过程中被修改，已从列表移除。\n"
                "请重新选择这个文件。",
                parent=self.root,
            )
            return
        item["sha"] = digest
        item["ready"] = True
        self._update_file_row(item)
        self._update_upload_button()

    def _on_file_hash_error(self, generation: int, item: dict,
                            message: str) -> None:
        if generation != self._hash_gen or self._closing:
            return
        if item in self.selected_files:
            self.selected_files.remove(item)
            self._refresh_file_list()
        messagebox.showerror("文件准备失败",
                             f"{upload_item_name(item)}\n\n{message}",
                             parent=self.root)

    def _on_prepare_finished(self, generation: int) -> None:
        if generation != self._hash_gen or self._closing:
            return
        self._prepare_running = False
        self.select_button.configure(state="normal")
        self._refresh_file_list()
        self._update_upload_button()
        if not self.selected_files:
            self._set_progress(0, "—")
            self._set_status("未选择文件。")
            return
        if all(item.get("ready") for item in self.selected_files):
            self._set_progress(0, "就绪")
            self._set_status(f"{len(self.selected_files)} 个文件已就绪，可点「上传到GitHub」。")
        else:
            self._set_progress(0, "—")
            self._set_status("还有文件没有准备好，请重新选择。")

    def _clear_files(self) -> None:
        if self._upload_running:
            return
        if self._hash_cancel is not None:
            self._hash_cancel.set()
        self._hash_gen += 1
        self._prepare_running = False
        self.selected_files = []
        if not self._ai_running:
            self._cleanup_archive_temps()
        self._refresh_file_list()
        self._update_upload_button()
        self._set_progress(0, "—")
        self._set_status("已清空文件列表。")

    def _file_row_text(self, item: dict) -> str:
        if item.get("ready"):
            state = "就绪"
        elif self._prepare_running:
            state = "准备中"
        else:
            state = "待准备"
        name = upload_item_name(item)
        if item.get("archive_source"):
            name = "〔压缩包内〕" + name
        return (f"{shorten_middle(name, 64)}    "
                f"{human_size(item['size'])}    {state}")

    def _cleanup_archive_temps(self) -> None:
        """删除本次会话为 ZIP 拆分创建的临时目录；只处理自己登记的目录。"""
        dirs = list(self._archive_temp_dirs)
        self._archive_temp_dirs.clear()
        for directory in dirs:
            try:
                shutil.rmtree(directory, ignore_errors=True)
            except OSError:
                pass

    def _update_file_row(self, item: dict) -> None:
        """只刷新单个文件那一行：500 个文件逐个算哈希时不做整表重建。"""
        if not hasattr(self, "file_listbox"):
            return
        try:
            index = self.selected_files.index(item)
        except ValueError:
            return
        self.file_listbox.delete(index)
        self.file_listbox.insert(index, self._file_row_text(item))

    def _refresh_file_list(self) -> None:
        if not hasattr(self, "file_listbox"):
            return
        self.file_listbox.delete(0, tk.END)
        total = 0
        for item in self.selected_files:
            total += int(item.get("size") or 0)
            self.file_listbox.insert(tk.END, self._file_row_text(item))
        count = len(self.selected_files)
        self.file_var.set(f"已选择 {count} 个文件" if count else "未选择文件")
        self.size_var.set(human_size(total) if total else "")
        if hasattr(self, "clear_button"):
            self.clear_button.configure(
                state="normal" if count and not self._upload_running else "disabled")
        self._update_upload_button()

    def _update_upload_button(self) -> None:
        enabled = (
            bool(self.selected_files)
            and all(item.get("ready") for item in self.selected_files)
            and not self._prepare_running
            and not self._upload_running
            and not self._closing
        )
        self.upload_button.configure(state="normal" if enabled else "disabled")

    # ---- 上传 --------------------------------------------------------------

    def _start_upload(self) -> None:
        if self._upload_running:
            return
        auth = self._require_auth()
        if auth is None:
            return
        token, login = auth

        repo = self.repo_var.get().strip()
        error = validate_repo_name(repo)
        if error:
            messagebox.showerror("仓库名不正确", error, parent=self.root)
            self._set_status("仓库名不正确：请点右上角「设置 → GitHub 与仓库」修改后再试。")
            return

        tag = self.tag_var.get().strip()
        error = validate_tag(tag)
        if error:
            messagebox.showerror(
                "自动起的名字有点问题",
                f"{error}\n\n可以打开右上角「设置 → 上传参数」改一个版本名。",
                parent=self.root)
            self._open_settings("upload")
            return

        title = self.title_var.get().strip() or tag

        if not self.selected_files:
            messagebox.showwarning("还没有选择文件",
                                   "请先点「选择文件…」。",
                                   parent=self.root)
            return
        items = list(self.selected_files)
        if not all(item.get("ready") for item in items):
            messagebox.showwarning(
                "文件还没准备好",
                "请等所有文件状态变成「就绪」再上传。",
                parent=self.root,
            )
            return

        owner = login
        repo_full = f"{owner}/{repo}"
        single = len(items) == 1
        # GitHub 会屏蔽中文资产名：统一用 ASCII 时间戳命名，精确到秒。
        # 批量时追加 -1、-2…；保留原扩展名，下载后仍能直接打开。
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        asset_names: dict[str, str] = {}
        for index, item in enumerate(items):
            path = item["path"]
            try:
                stat = path.stat()
            except OSError as exc:
                messagebox.showerror("无法读取文件", f"{path}\n\n{exc}",
                                     parent=self.root)
                return
            if not path.is_file():
                messagebox.showerror("文件不存在",
                                     f"请重新选择文件：\n{path}", parent=self.root)
                return
            if stat.st_size != item["size"] or stat.st_mtime_ns != item["mtime"]:
                self.selected_files.remove(item)
                self._refresh_file_list()
                messagebox.showerror(
                    "文件被修改过了",
                    f"{path.name} 在准备之后被改过，已从列表移除。\n"
                    "请重新选择这个文件。",
                    parent=self.root,
                )
                return
            if stat.st_size > MAX_ASSET_BYTES:
                messagebox.showerror("文件太大", f"{path.name} 超过 2 GiB。",
                                     parent=self.root)
                return
            suffix = path.suffix if re.fullmatch(r"\.[A-Za-z0-9]{1,10}", path.suffix) else ""
            name = f"{stamp}{suffix}" if single else f"{stamp}-{index + 1}{suffix}"
            asset_error = validate_asset_name(name)
            if asset_error:
                messagebox.showerror(
                    "自动生成的文件名有问题",
                    f"{name}\n{asset_error}",
                    parent=self.root)
                return
            asset_names[str(path)] = name

        self.current_records = []
        self.refill_records = []
        self._refresh_history_tree()
        self._upload_running = True
        self._update_ai_buttons()
        self.select_button.configure(state="disabled")
        self.clear_button.configure(state="disabled")
        self.upload_button.configure(state="disabled", text="正在上传…")
        self._set_progress(0, "0%")
        self._set_upload_count(0, len(items))
        self._set_status(f"正在准备上传 {len(items)} 个文件…")

        def work():
            path_api = (
                f"/repos/{urllib.parse.quote(owner, safe='')}/"
                f"{urllib.parse.quote(repo, safe='')}/releases/tags/"
                f"{urllib.parse.quote(tag, safe='')}"
            )
            release = None
            try:
                release = github_api("GET", path_api, token)
            except GitHubAPIError as exc:
                if exc.status != 404:
                    raise
            if release is None or (isinstance(release, dict) and not release.get("id")):
                self._post(self._set_status, "第一次上传，正在创建存放位置…")
                release_path = (
                    f"/repos/{urllib.parse.quote(owner, safe='')}/"
                    f"{urllib.parse.quote(repo, safe='')}/releases"
                )
                release_payload = {
                    "tag_name": tag,
                    "name": title,
                    "draft": False,
                    "prerelease": False,
                }
                try:
                    release = github_api("POST", release_path, token,
                                         release_payload)
                except GitHubAPIError as exc:
                    if exc.status == 422 and is_empty_repository_error(exc):
                        # 空仓库没有 commit，GitHub 无法创建 tag。
                        self._post(self._set_status,
                                   "仓库里还没有任何文件，正在自动创建 README…")
                        create_initial_readme(token, owner, repo)
                        try:
                            release = github_api("POST", release_path, token,
                                                 release_payload)
                        except GitHubAPIError as retry_exc:
                            retry_exc.context_override = "release"
                            raise retry_exc
                    else:
                        exc.context_override = "release"
                        raise
            if not isinstance(release, dict) or not release.get("id"):
                raise NetworkError("创建 Release 后没有取得 Release id。")

            results = []
            failures = []
            preview_root = Path(tempfile.mkdtemp(prefix="chuandeng-preview-", dir=str(app_temp.app_temp_root())))
            for index, item in enumerate(items):
                path = item["path"]
                asset_name = asset_names[str(path)]
                file_name = upload_item_name(item)
                file_size = int(item["size"])
                sha256 = str(item.get("sha") or "")
                self._post(
                    self._set_status,
                    f"正在上传 {index + 1}/{len(items)}：{file_name}",
                )
                try:
                    self._post(
                        self._set_status,
                        f"正在准备第一页预览 {index + 1}/{len(items)}：{file_name}",
                    )
                    preview = preview_image.generate_first_page_preview(path, preview_root / str(index))
                    asset = upload_release_asset(
                        token=token,
                        owner=owner,
                        repo=repo,
                        release_id=int(release["id"]),
                        asset_name=asset_name,
                        file_path=path,
                        file_size=file_size,
                        fallback_tag=tag,
                        progress_cb=lambda sent, total, idx=index, name=file_name: self._post(
                            self._on_batch_upload_progress, sent, total, idx,
                            len(items), name),
                        retry_cb=lambda attempt, wait, exc, idx=index, name=file_name: self._post(
                            self._on_upload_retry, attempt, wait, idx,
                            len(items), name),
                    )
                    url = str(asset.get("browser_download_url") or "")
                    if not url:
                        url = (
                            f"https://github.com/{owner}/{repo}/releases/download/"
                            f"{urllib.parse.quote(tag, safe='')}/"
                            f"{urllib.parse.quote(str(asset.get('name') or asset_name), safe='')}"
                        )
                    preview_url = ""
                    preview_error = "" if preview.ok else (preview.message or "无法自动生成第一页预览图，可手动上传")
                    if preview.ok and preview.path is not None and preview.bytes > 0:
                        self._post(
                            self._set_status,
                            f"正在上传预览图 {index + 1}/{len(items)}：{file_name}",
                        )
                        preview_asset_name = ("preview-" + Path(asset_name).stem)[:190] + preview_image.PREVIEW_EXT
                        try:
                            preview_asset = upload_release_asset(
                                token=token,
                                owner=owner,
                                repo=repo,
                                release_id=int(release["id"]),
                                asset_name=preview_asset_name,
                                file_path=preview.path,
                                file_size=int(preview.bytes),
                                fallback_tag=tag,
                            )
                            preview_url = str(preview_asset.get("browser_download_url") or "")
                            if not preview_url:
                                preview_url = (
                                    f"https://github.com/{owner}/{repo}/releases/download/"
                                    f"{urllib.parse.quote(tag, safe='')}/{preview_asset_name}"
                                )
                        except Exception as preview_exc:
                            log_error(f"预览图上传失败 {file_name}: {type(preview_exc).__name__}")
                            preview_error = "第一页预览图上传失败，可在上传页手动补一张"
                    results.append({
                        "release": release,
                        "asset": asset,
                        "url": url,
                        "owner": owner,
                        "repo": repo,
                        "repo_full": repo_full,
                        "tag": tag,
                        "title": title,
                        "asset_name": str(asset.get("name") or asset_name),
                        "requested_asset_name": asset_name,
                        "file_name": file_name,
                        "file_path": str(path),
                        "size": file_size,
                        "sha256": sha256,
                        "preview_url": preview_url or None,
                        "preview_error": preview_error,
                    })
                    self._post(self._on_upload_count_progress, len(results), len(items))
                except Exception as exc:
                    log_error(
                        f"批量上传失败 {file_name}: {exc!r}\n"
                        + traceback.format_exc())
                    failures.append({
                        "file_name": file_name,
                        "message": self._describe_upload_error(exc),
                    })
            shutil.rmtree(preview_root, ignore_errors=True)
            return {
                "release": release,
                "results": results,
                "failures": failures,
                "owner": owner,
                "repo": repo,
                "repo_full": repo_full,
                "tag": tag,
                "title": title,
            }

        def on_success(payload):
            self._upload_running = False
            self.select_button.configure(state="normal")
            self.upload_button.configure(text="上传到GitHub")
            results = payload.get("results") or []
            failures = payload.get("failures") or []
            self._set_upload_count(len(results), len(items))
            preview_ok = sum(1 for result in results if result.get("preview_url"))
            preview_failed = [result for result in results if not result.get("preview_url")]
            preview_note = ""
            if results:
                if preview_failed:
                    first_reason = next((str(r.get("preview_error") or "").strip() for r in preview_failed if r.get("preview_error")), "")
                    preview_note = f"\n预览图：{preview_ok}/{len(results)}。"
                    if first_reason:
                        preview_note += f"\n{first_reason}"
                else:
                    preview_note = f"\n预览图：{preview_ok}/{len(results)}。"

            new_records = []
            # 同一次点击上传生成的所有成功记录共用一个批次号，历史窗口据此分组。
            batch_id = f"{stamp}-{time.time_ns()}"
            for result in results:
                new_records.append({
                    UPLOAD_BATCH_KEY: batch_id,
                    "time": now_iso(),
                    "file_name": result.get("file_name"),
                    "file_path": result.get("file_path"),
                    "tag": result.get("tag"),
                    "title": result.get("title"),
                    "asset_name": result.get("asset_name"),
                    "url": result.get("url"),
                    "sha256": result.get("sha256"),
                    "size": result.get("size"),
                    "repo": result.get("repo_full"),
                    "release_url": str((result.get("release") or {}).get("html_url") or ""),
                    "preview_url": result.get("preview_url"),
                    "preview_error": result.get("preview_error") or "",
                })
            self._add_history_records(new_records)

            success_paths = {str(result.get("file_path")) for result in results}
            self.selected_files = [
                item for item in self.selected_files
                if str(item["path"]) not in success_paths
            ]
            self._refresh_file_list()
            self._update_upload_button()

            if results:
                first = results[0]
                if not self._repo_full_checked:
                    self._repo_full_checked = (
                        f"{first.get('owner') or owner}/"
                        f"{first.get('repo') or repo}")
                    self._repo_url = f"https://github.com/{self._repo_full_checked}"
                    self._set_repo_badge(f"● {first.get('repo') or repo} 已准备", "ok")
                self._set_var(self.repo_var, first.get("repo") or repo)
                if self._active_login:
                    self.config["repo_name"] = self.repo_var.get().strip()
                try:
                    save_json_file(CONFIG_PATH, self.config)
                except OSError as exc:
                    log_error(f"保存仓库名失败 {CONFIG_PATH}: {exc}")

            if results and not failures:
                self._set_progress(100, "完成")
                self._set_status(
                    f"已上传 {len(results)} 个文件 · 预览图 {preview_ok}/{len(results)}")
                messagebox.showinfo(
                    "上传成功",
                    f"已上传 {len(results)} 个文件。" + preview_note,
                    parent=self.root,
                )
            elif results and failures:
                self._set_progress(0, "部分完成")
                self._set_status(
                    f"成功 {len(results)} 个，失败 {len(failures)} 个。")
                detail = "\n".join(
                    f"· {f['file_name']}：{f['message']}" for f in failures[:6])
                messagebox.showwarning(
                    "部分文件没传成功",
                    f"成功 {len(results)} 个，失败 {len(failures)} 个。\n\n"
                    f"{detail}"
                    + ("\n…" if len(failures) > 6 else "")
                    + "\n\n失败的文件还留在列表里，网络恢复后可以再点上传。",
                    parent=self.root,
                )
            else:
                self._set_progress(0, "没传完")
                self._set_status("上传失败，请检查网络后重试。")
                detail = "\n".join(
                    f"· {f['file_name']}：{f['message']}" for f in failures[:6])
                messagebox.showerror(
                    "上传失败",
                    f"所有文件都没有传成功。\n\n{detail}",
                    parent=self.root,
                )
            self._refresh_file_list()
            self._update_upload_button()
            self._update_ai_buttons()

        def on_error():
            self._upload_running = False
            self.select_button.configure(state="normal")
            self.clear_button.configure(
                state="normal" if self.selected_files else "disabled")
            self.upload_button.configure(text="上传到GitHub")
            self.progress_text_var.set("没传完")
            self._refresh_file_list()
            self._update_upload_button()
            self._update_ai_buttons()
            self._set_status("上传失败，请检查网络后重试。")

        self._spawn(work, on_success, "upload", on_error)

    def _describe_upload_error(self, exc: Exception) -> str:
        if isinstance(exc, GitHubAPIError):
            return friendly_api_error(exc, "asset")
        if isinstance(exc, NetworkError):
            return friendly_network_error(exc)
        return str(exc)

    def _on_batch_upload_progress(self, sent: int, total: int, index: int,
                                  count: int, name: str) -> None:
        if self._closing:
            return
        percent = (sent / total * 100.0) if total else 0.0
        self._set_progress(percent, f"{index + 1}/{count} · {int(percent)}%")
        self._set_status(
            f"正在上传 {index + 1}/{count}：{name} · {int(percent)}% "
            f"({human_size(sent)} / {human_size(total)})"
        )

    def _on_upload_retry(self, attempt: int, wait: float, index: int,
                         count: int, name: str) -> None:
        if self._closing:
            return
        self._set_progress(0, f"{index + 1}/{count} · 等待重试")
        self._set_status(
            f"GitHub 限流，等 {int(round(wait))} 秒后自动重试"
            f"（第 {attempt + 1} 次 · {index + 1}/{count}）：{name}")

    def _set_upload_count(self, done: int, total: int) -> None:
        """更新「已上传文件数 / 要上传文件数」进度条与文字。"""
        total = max(0, int(total))
        done = min(max(0, int(done)), total)
        self.batch_progress_var.set((done / total * 100.0) if total else 0.0)
        self.upload_count_var.set(f"已上传 {done}/{total} 个文件")

    def _on_upload_count_progress(self, done: int, total: int) -> None:
        if self._closing:
            return
        self._set_upload_count(done, total)

    # ---- 历史记录 ----------------------------------------------------------

    def _record_values(self, record: dict):
        return (
            format_history_time(record.get("time")),
            one_line(record.get("file_name"), 120),
            ai_fill_label(record),
            one_line(record.get("url"), 500),
        )

    def _update_ai_summary(self, records=None) -> None:
        """刷新 AI 填写分类汇总：同时统计本次上传内容与 AI重填板块的待重填资料。"""
        if not hasattr(self, "ai_summary_var"):
            return
        pool = (
            list(self.current_records) + list(self.refill_records)
            if records is None else list(records)
        )
        counts = count_ai_fill_statuses(pool)
        pending = sum(1 for record in self.refill_records if is_refill_pending(record))
        self.refill_summary_var.set(f"待重填 {pending} 份" if pending else "")
        total = counts[AI_FILL_VALID] + pending
        if not total:
            self.ai_summary_var.set("")
            return
        self.ai_summary_var.set(
            f"AI 填写：正确 {counts[AI_FILL_VALID]} 份 · 待重填 {pending} 份")

    def _refresh_history_tree(self) -> None:
        if not hasattr(self, "history_tree"):
            return
        children = self.history_tree.get_children()
        if children:
            self.history_tree.delete(*children)
        # 「本次上传内容」只展示当前归属这里的记录（未成功生成的已移入「AI重填」板块）。
        # 组内仍按格式正确 → 未生成/未使用等稳定顺序展示；iid 保持记录在 current_records 中的原始下标。
        for index in ordered_history_indices(self.current_records):
            record = self.current_records[index]
            if not isinstance(record, dict):
                continue
            status = ai_fill_status(record)
            tags = ()
            if status == AI_FILL_FAILED:
                tags = ("ai_wait",)
            try:
                self.history_tree.insert("", "end", iid=str(index),
                                         values=self._record_values(record), tags=tags)
            except tk.TclError:
                continue
        self._refresh_refill_tree()
        self._update_ai_summary()
        self._update_history_buttons()
        self._update_ai_buttons()

    def _refresh_refill_tree(self) -> None:
        """刷新「AI重填」板块：显示格式不正确或其它原因未生成、可再重试的资料。"""
        if not hasattr(self, "refill_tree"):
            return
        children = self.refill_tree.get_children()
        if children:
            self.refill_tree.delete(*children)
        for index, record in enumerate(self.refill_records):
            if not isinstance(record, dict) or not is_refill_pending(record):
                continue
            tag = "ai_bad" if ai_fill_status(record) == AI_FILL_INVALID_FORMAT else "ai_wait"
            try:
                self.refill_tree.insert("", "end", iid=str(index),
                                        values=self._record_values(record), tags=(tag,))
            except tk.TclError:
                continue

    def _add_history_record(self, record: dict) -> None:
        self._add_history_records([record])

    def _add_history_records(self, records: list[dict]) -> None:
        """批量写入：只刷新一次表格、只落盘一次（500 个文件时不至于卡住）。"""
        if not records:
            return
        prepared = []
        for record in records:
            record.pop("submitted_to_site", None)
            prepared.append(record)
        self.history[0:0] = prepared
        self.current_records[0:0] = prepared
        self._refresh_history_tree()
        try:
            save_json_file(HISTORY_PATH, self.history)
        except OSError as exc:
            log_error(f"保存历史失败 {HISTORY_PATH}: {exc}")
            messagebox.showwarning(
                "历史记录没有保存",
                f"文件已经上传成功，但历史记录无法写入：\n{HISTORY_PATH}\n\n"
                f"{exc}\n\n本次链接仍显示在界面上，请先复制保存。",
                parent=self.root,
            )

    def _reload_history_from_disk(self) -> None:
        data, error = load_json_file(HISTORY_PATH)
        if error:
            log_error(f"刷新历史失败 {HISTORY_PATH}: {error}")
            messagebox.showerror("刷新失败", f"读取历史记录失败：\n{error}",
                                 parent=self.root)
            return
        if isinstance(data, list):
            self.history = [item for item in data if isinstance(item, dict)]
            for item in self.history:
                item.pop("submitted_to_site", None)
        elif data is None:
            self.history = []
        else:
            messagebox.showerror("刷新失败", "历史记录文件格式不正确。",
                                 parent=self.root)
            return
        self._refresh_history_tree()
        self._set_status(f"历史记录已刷新，共 {len(self.history)} 条。")

    def _save_history_or_warn(self) -> bool:
        try:
            save_json_file(HISTORY_PATH, self.history)
            return True
        except OSError as exc:
            log_error(f"保存历史失败 {HISTORY_PATH}: {exc}")
            messagebox.showerror(
                "保存失败",
                f"历史记录无法写入：\n{HISTORY_PATH}\n\n{exc}",
                parent=self.root,
            )
            return False

    def _update_history_buttons(self) -> None:
        """主窗口只保留「历史上传记录」入口；复制/打开/删除按钮已移除。"""
        if not hasattr(self, "batch_history_button"):
            return
        has_history = any(isinstance(item, dict) for item in self.history)
        self.batch_history_button.configure(
            state="normal" if has_history else "disabled")

    def _update_ai_buttons(self) -> None:
        if not hasattr(self, "ai_generate_button"):
            return
        # task_11：AI 辅助默认启用（没有启用开关）；只需已保存 Key 且当前没有进行中的任务。
        ready = bool(self.ai_key and not self._ai_running and not self._upload_running)
        usable = False
        refillable = False
        if ready:
            for record in self.current_records:
                if not isinstance(record, dict) or not str(record.get("url") or "").strip():
                    continue
                if local_record_file(record):
                    usable = True
                    break
            for record in self.refill_records:
                if (isinstance(record, dict)
                        and is_refill_pending(record)
                        and local_record_file(record)):
                    refillable = True
                    break
        self.ai_generate_button.configure(state="normal" if usable else "disabled")
        if hasattr(self, "ai_refill_button"):
            self.ai_refill_button.configure(state="normal" if refillable else "disabled")

    def _on_history_double_click(self, event) -> None:
        row_id = self.history_tree.identify_row(event.y)
        if not row_id:
            return
        try:
            index = int(row_id)
        except (TypeError, ValueError):
            return
        if 0 <= index < len(self.current_records):
            record = self.current_records[index]
            url = str(record.get("url") or "").strip() if isinstance(record, dict) else ""
            if url:
                self._copy_text(url, "已复制下载链接，可以去粘贴了。")

    def _open_history_window(self) -> None:
        if (self._history_window is not None
                and self._history_window.winfo_exists()):
            self._history_window.lift()
            self._history_window.focus_force()
            return
        records = [item for item in self.history if isinstance(item, dict)]
        if not records:
            messagebox.showinfo(
                "还没有历史上传记录",
                "上传成功后的链接会保存在这里，方便以后查看。",
                parent=self.root,
            )
            return

        window = tk.Toplevel(self.root)
        self._history_window = window
        window.title("历史上传记录")
        window.transient(self.root)
        window.resizable(True, True)
        window.configure(bg=PALETTE["bg"])
        window.columnconfigure(0, weight=1)
        window.rowconfigure(0, weight=1)

        body = ttk.Frame(window, padding=(self._px(14), self._px(12)))
        body.grid(row=0, column=0, sticky="nsew")
        body.columnconfigure(0, weight=1)
        body.rowconfigure(2, weight=1)

        ttk.Label(
            body,
            text="按上传批次分组；选中文件或整个批次后可复制链接、预填或点「AI填写资料」重新填写。",
            style="Hint.TLabel", justify="left",
            wraplength=self._px(900),
        ).grid(row=0, column=0, sticky="w")

        history_groups = group_history_records(records)
        group_indexes: dict[str, list[int]] = {}
        hint_var = tk.StringVar(value=f"共 {len(records)} 条历史记录 · {len(history_groups)} 次上传")
        ttk.Label(body, textvariable=hint_var, style="Hint.TLabel").grid(
            row=1, column=0, sticky="w", pady=(self._px(4), self._px(6)))

        tree_frame = ttk.Frame(body)
        tree_frame.grid(row=2, column=0, sticky="nsew")
        tree_frame.columnconfigure(0, weight=1)
        tree_frame.rowconfigure(0, weight=1)

        columns = ("time", "file", "ai", "url")
        # 树形表格：顶层节点是一次上传（批次），子节点是该次上传的文件记录。
        tree = ttk.Treeview(tree_frame, columns=columns, show="tree headings",
                            selectmode="extended", height=14)
        self._history_tree = tree
        tree.heading("#0", text="上传批次")
        tree.column("#0", width=self._px(340), minwidth=self._px(160),
                    stretch=True, anchor="w")
        headings = {
            "time": ("上传时间", self._px(140)),
            "file": ("文件", self._px(220)),
            "ai": ("AI填写", self._px(92)),
            "url": ("下载链接", self._px(390)),
        }
        for key, (text, width) in headings.items():
            tree.heading(key, text=text)
            tree.column(key, width=width, minwidth=self._px(56),
                        stretch=True, anchor="w")
        tree.column("time", stretch=False)
        tree.tag_configure("group", background=PALETTE["surface_soft"], foreground=PALETTE["text"])
        tree.tag_configure("ai_bad", foreground=PALETTE["danger"])
        tree.tag_configure("ai_wait", foreground=PALETTE["warning"])
        for group_number, group in enumerate(history_groups, 1):
            indexes = list(group["indexes"])
            parent_iid = f"group:{group_number - 1}"
            group_indexes[parent_iid] = indexes
            first_record = records[indexes[0]]
            when = format_history_time(first_record.get("time")) or "时间未知"
            try:
                tree.insert(
                    "", "end", iid=parent_iid, text=f"第{group_number}次上传 · {when} · {len(indexes)} 份",
                    values=("", "", "", ""), open=True, tags=("group",))
            except tk.TclError:
                continue
            for index in indexes:
                record = records[index]
                status = ai_fill_status(record)
                tags = ("ai_bad",) if status == AI_FILL_INVALID_FORMAT else (("ai_wait",) if status == AI_FILL_FAILED else ())
                try:
                    tree.insert(parent_iid, "end", iid=str(index), text="",
                                values=self._record_values(record), tags=tags)
                except tk.TclError:
                    continue

        y_scroll = ttk.Scrollbar(tree_frame, orient="vertical",
                                 command=tree.yview)
        x_scroll = ttk.Scrollbar(tree_frame, orient="horizontal",
                                 command=tree.xview)
        tree.configure(yscrollcommand=y_scroll.set,
                       xscrollcommand=x_scroll.set)
        tree.grid(row=0, column=0, sticky="nsew")
        y_scroll.grid(row=0, column=1, sticky="ns")
        x_scroll.grid(row=1, column=0, sticky="ew")

        buttons = ttk.Frame(body)
        buttons.grid(row=3, column=0, sticky="e", pady=(self._px(10), 0))

        def urls_of(indexes):
            urls = []
            for index in indexes:
                if 0 <= index < len(records):
                    url = str(records[index].get("url") or "").strip()
                    if url:
                        urls.append(url)
            return urls

        def copy_urls(indexes, empty_message):
            urls = urls_of(indexes)
            if not urls:
                messagebox.showinfo("没有可复制的链接", empty_message,
                                    parent=window)
                return
            if self._copy_text("\n".join(urls),
                               f"已复制 {len(urls)} 条链接（一行一个）。"):
                hint_var.set(
                    f"已复制 {len(urls)} 条链接，粘贴出来一行一个；"
                    f"共 {len(records)} 条记录 · {len(history_groups)} 次上传。")

        def copy_all():
            copy_urls(range(len(records)), "这些记录里都没有下载链接。")

        def copy_selected():
            indexes = selected_indexes()
            copy_urls(indexes, "先在列表里选中要复制的记录。")

        def selected_indexes() -> list[int]:
            indexes: set[int] = set()
            for iid in tree.selection():
                if iid in group_indexes:
                    indexes.update(group_indexes[iid])
                    continue
                try:
                    index = int(iid)
                except (TypeError, ValueError):
                    continue
                if 0 <= index < len(records):
                    indexes.add(index)
            return sorted(indexes)

        def fill_selected():
            indexes = selected_indexes()
            if indexes:
                chosen = [records[i] for i in indexes if 0 <= i < len(records)]
            else:
                if not messagebox.askyesno(
                        "没有选中记录",
                        f"没有选中记录，要把全部 {len(records)} 条都填进上传页吗？",
                        parent=window):
                    return
                chosen = records
            self._open_submit_with_records(chosen, parent=window)

        def fill_ai_selected():
            """历史上传记录的「AI填写资料」：只重填选中且本地文件仍在的记录。"""
            indexes = selected_indexes()
            if not indexes:
                messagebox.showinfo(
                    "请先选择文件",
                    "请先在列表中选中要 AI 填写的历史记录（可按 Ctrl / Shift 多选，或选中整个上传批次）。",
                    parent=window,
                )
                return
            chosen = [records[index] for index in indexes if 0 <= index < len(records)]
            self._fill_ai_from_history(chosen, parent=window, close_callback=close)

        def update_hint(_event=None):
            count = len(selected_indexes())
            if count:
                hint_var.set(f"共 {len(records)} 条历史记录 · {len(history_groups)} 次上传，已选 {count} 条")
            else:
                hint_var.set(f"共 {len(records)} 条历史记录 · {len(history_groups)} 次上传")

        tree.bind("<<TreeviewSelect>>", update_hint)

        def close() -> None:
            try:
                window.grab_release()
            except tk.TclError:
                pass
            self._history_ai_button = None
            self._history_tree = None
            window.destroy()
            self._history_window = None

        action_row = ttk.Frame(buttons)
        action_row.grid(row=0, column=0, columnspan=3, sticky="w", pady=(0, self._px(8)))
        ttk.Button(action_row, text="打开上传页并预填",
                   command=fill_selected).grid(row=0, column=0, sticky="w", padx=(0, self._px(8)))
        self._history_ai_button = ttk.Button(
            action_row, text="AI填写资料", command=fill_ai_selected)
        self._history_ai_button.grid(row=0, column=1, sticky="w")
        ttk.Button(buttons, text="复制全部", width=13,
                   command=copy_all).grid(row=1, column=0,
                                          padx=(0, self._px(6)))
        ttk.Button(buttons, text="复制选中", width=13,
                   command=copy_selected).grid(row=1, column=1,
                                               padx=(0, self._px(10)))
        ttk.Button(buttons, text="关闭", width=8,
                   command=close).grid(row=1, column=2)

        window.protocol("WM_DELETE_WINDOW", close)
        window.bind("<Escape>", lambda _event: close())
        window.update_idletasks()
        width = max(self._px(900), window.winfo_reqwidth())
        height = max(self._px(520), window.winfo_reqheight())
        screen_w = window.winfo_screenwidth()
        screen_h = window.winfo_screenheight()
        width = min(width, screen_w - self._px(40))
        height = min(height, screen_h - self._px(80))
        x = self.root.winfo_rootx() + max(
            0, (self.root.winfo_width() - width) // 2)
        y = self.root.winfo_rooty() + max(
            0, (self.root.winfo_height() - height) // 2)
        window.geometry(f"{width}x{height}+{x}+{y}")
        window.minsize(self._px(560), self._px(420))
        window.grab_set()
        window.focus_force()

    # ---- 链接 / 剪贴板 -----------------------------------------------------

    def _copy_text(self, text: str, message: str) -> bool:
        try:
            self.root.clipboard_clear()
            self.root.clipboard_append(text)
            self.root.update_idletasks()
        except tk.TclError as exc:
            messagebox.showerror("复制失败", f"无法写入剪贴板：\n{exc}",
                                 parent=self.root)
            return False
            self._set_status(message)
        return True

    # ---- AI 元数据助手（可选，本地片段直连用户自己的 API）------------------

    def _open_settings(self, initial_tab: str = "github") -> None:
        """右上角「⚙ 设置」：集中管理 GitHub 令牌/仓库、AI 助手与上传参数。"""
        if self._ai_running:
            messagebox.showinfo("AI 正在分析", "等这次 AI 辅助填写结束再打开设置吧。",
                                parent=self.root)
            return
        if (self._settings_window is not None
                and self._settings_window.winfo_exists()):
            if self._settings_notebook is not None:
                target = {"github": 0, "ai": 1, "upload": 2}.get(initial_tab, 0)
                try:
                    self._settings_notebook.select(target)
                except tk.TclError:
                    pass
            self._settings_window.lift()
            self._settings_window.focus_force()
            return

        p = PALETTE
        window = tk.Toplevel(self.root)
        self._settings_window = window
        window.title("设置 · 传灯上传助手")
        window.transient(self.root)
        window.resizable(False, False)
        window.configure(bg=p["bg"])

        # 窗口标题栏已经说明是「设置」，不再在内容区顶部放一块大标题卡片占高度。
        outer = ttk.Frame(window, padding=(self._px(22), self._px(12),
                                            self._px(22), self._px(14)))
        outer.grid(row=0, column=0, sticky="nsew")
        outer.columnconfigure(0, weight=1)
        window.columnconfigure(0, weight=1)

        self._settings_account_var = tk.StringVar(value=self.account_status_label.cget("text"))
        self._settings_repo_var = tk.StringVar(value=self.repo_status_label.cget("text"))

        notebook = ttk.Notebook(outer)
        notebook.grid(row=0, column=0, sticky="nsew")
        self._settings_notebook = notebook

        # ---------------- GitHub 与仓库 ----------------
        gh_tab = ttk.Frame(notebook, style="Surface.TFrame",
                           padding=(self._px(22), self._px(18), self._px(22), self._px(18)))
        gh_tab.columnconfigure(1, weight=1)
        notebook.add(gh_tab, text="GitHub 与仓库")

        ttk.Label(gh_tab, text="连接 GitHub", style="Section.TLabel").grid(
            row=0, column=0, columnspan=4, sticky="w")

        ttk.Label(gh_tab, text="GitHub 令牌", style="Surface.TLabel").grid(
            row=2, column=0, sticky="w", padx=(0, self._px(12)), pady=(self._px(10), 0))
        self.token_entry = ttk.Entry(
            gh_tab, textvariable=self.token_var, show="•", width=34)
        self.token_entry.grid(row=2, column=1, sticky="ew", pady=(self._px(10), 0))
        self.show_token_check = ttk.Checkbutton(
            gh_tab, text="显示", variable=self.show_token_var,
            command=self._toggle_token_visibility, style="Surface.TCheckbutton")
        self.show_token_check.grid(row=2, column=2, padx=(self._px(10), self._px(10)), sticky="w", pady=(self._px(10), 0))
        self.verify_button = ttk.Button(
            gh_tab, text="连接 GitHub", style="Primary.TButton", command=self._verify_token)
        self.verify_button.grid(row=2, column=3, sticky="e", pady=(self._px(10), 0))

        gh_status_row = ttk.Frame(gh_tab, style="Surface.TFrame")
        gh_status_row.grid(row=3, column=0, columnspan=4, sticky="ew",
                           padx=(0, self._px(4)), pady=(self._px(9), 0))
        gh_status_row.columnconfigure(0, weight=1)
        ttk.Label(gh_status_row, textvariable=self._settings_account_var,
                  style="Surface.TLabel").grid(row=0, column=0, sticky="w")
        ttk.Button(gh_status_row, text="清除本机令牌", style="Toolbar.TButton",
                   command=self._clear_github_token).grid(row=0, column=1, sticky="e")

        ttk.Label(
            gh_tab,
            text="令牌获取见「使用说明」。",
            style="HintSurface.TLabel", wraplength=self._px(650), justify="left",
        ).grid(row=4, column=0, columnspan=4, sticky="w", pady=(self._px(6), 0))

        ttk.Separator(gh_tab, orient="horizontal").grid(
            row=5, column=0, columnspan=4, sticky="ew", pady=(self._px(16), self._px(14)))

        ttk.Label(gh_tab, text="托管仓库", style="Section.TLabel").grid(
            row=6, column=0, columnspan=4, sticky="w")

        ttk.Label(gh_tab, text="仓库名", style="Surface.TLabel").grid(
            row=8, column=0, sticky="w", padx=(0, self._px(12)), pady=(self._px(10), 0))
        self.repo_entry = ttk.Entry(gh_tab, textvariable=self.repo_var, width=32)
        self.repo_entry.grid(row=8, column=1, sticky="ew", pady=(self._px(10), 0))
        self.repo_button = ttk.Button(
            gh_tab, text="创建 / 检查仓库", style="AccentSoft.TButton",
            command=self._check_or_create_repo)
        self.repo_button.grid(row=8, column=2, columnspan=2, padx=(self._px(10), 0), sticky="e", pady=(self._px(10), 0))

        repo_status_row = ttk.Frame(gh_tab, style="Surface.TFrame")
        repo_status_row.grid(row=9, column=0, columnspan=4, sticky="ew",
                             padx=(0, self._px(4)), pady=(self._px(9), 0))
        ttk.Label(repo_status_row, textvariable=self._settings_repo_var,
                  style="Surface.TLabel").grid(row=0, column=0, sticky="w")
        ttk.Label(
            gh_tab,
            text="公开仓库，不存在时自动创建。",
            style="HintSurface.TLabel",
        ).grid(row=10, column=0, columnspan=4, sticky="w", pady=(self._px(6), 0))

        self.token_entry.bind("<Return>", lambda _event: self._verify_token())
        self.repo_entry.bind("<Return>", lambda _event: self._check_or_create_repo())

        # ---------------- AI 助手 ----------------
        ai_tab = ttk.Frame(notebook, style="Surface.TFrame",
                           padding=(self._px(22), self._px(16), self._px(22), self._px(16)))
        ai_tab.columnconfigure(1, weight=1)
        notebook.add(ai_tab, text="AI 助手")

        base_var = tk.StringVar(value=self.ai_settings.base_url)
        model_var = tk.StringVar(value=self.ai_settings.model)
        key_var = tk.StringVar(value="")
        key_state_var = tk.StringVar(
            value=("已保存，留空不变。" if self.ai_key else "未保存。"))
        self._settings_key_var = key_var
        self._settings_base_var = base_var
        self._settings_model_var = model_var
        self._settings_key_state_var = key_state_var

        # task_11：删去「启用 AI 辅助」开关（默认启用），页面描述改为 AI 辅助助手 API Key 配置。
        self._settings_ai_title = ttk.Label(ai_tab, text=AI_SETTINGS_TITLE, style="Section.TLabel")
        self._settings_ai_title.grid(row=0, column=0, columnspan=3, sticky="w")
        ttk.Label(
            ai_tab,
            text="仅发送少量摘录；生成的草稿需你确认。",
            style="HintSurface.TLabel",
        ).grid(row=1, column=0, columnspan=3, sticky="w", pady=(self._px(4), self._px(2)))

        ttk.Label(ai_tab, text="API 地址", style="Surface.TLabel").grid(
            row=3, column=0, sticky="w", padx=(0, self._px(12)), pady=self._px(4))
        ttk.Entry(ai_tab, textvariable=base_var, width=46).grid(
            row=3, column=1, columnspan=2, sticky="ew", pady=self._px(4))

        ttk.Label(ai_tab, text="模型名", style="Surface.TLabel").grid(
            row=4, column=0, sticky="w", padx=(0, self._px(12)), pady=self._px(4))
        ttk.Entry(ai_tab, textvariable=model_var, width=46).grid(
            row=4, column=1, columnspan=2, sticky="ew", pady=self._px(4))

        preset_row = ttk.Frame(ai_tab, style="Surface.TFrame")
        preset_row.grid(row=5, column=1, columnspan=2, sticky="w", pady=(self._px(6), self._px(2)))
        for preset_index, preset in enumerate(ai_assist.AI_PROVIDER_PRESETS):
            ttk.Button(
                preset_row, text=preset["label"], style="AccentSoft.TButton",
                command=lambda item=preset: (base_var.set(item["base_url"]), model_var.set(item["model"])),
            ).grid(row=0, column=preset_index, padx=(0, self._px(6)))
        ttk.Label(ai_tab, text="API Key", style="Surface.TLabel").grid(
            row=7, column=0, sticky="w", padx=(0, self._px(12)), pady=self._px(4))
        key_entry = ttk.Entry(ai_tab, textvariable=key_var, width=46, show="•")
        key_entry.grid(row=7, column=1, columnspan=2, sticky="ew", pady=self._px(4))
        ttk.Label(ai_tab, textvariable=key_state_var, style="HintSurface.TLabel").grid(
            row=8, column=1, columnspan=2, sticky="w", pady=(0, self._px(4)))

        ttk.Label(ai_tab, text="Key 仅本机加密保存。",
                  style="HintSurface.TLabel").grid(
            row=9, column=0, columnspan=3, sticky="w", pady=(self._px(4), self._px(6)))

        def clear_key() -> None:
            try:
                self.ai_key_store.clear()
            except ai_assist.KeyStoreError as exc:
                messagebox.showerror("清除失败", str(exc), parent=window)
                return
            self.ai_key = ""
            key_var.set("")
            # AI 辅助保持默认启用；只清除密钥，保存非秘密配置。
            self.ai_settings = ai_assist.AISettings(
                enabled=True, base_url=base_var.get().strip() or ai_assist.DEFAULT_BASE_URL,
                model=model_var.get().strip() or ai_assist.DEFAULT_MODEL)
            try:
                data = dict(self.config)
                data["ai"] = self.ai_settings.to_config()
                save_json_file(CONFIG_PATH, data)
                self.config = data
            except (OSError, ValueError):
                pass
            key_state_var.set("已清除；填入新 Key 后即可继续使用。")
            self._update_ai_buttons()
            self._set_status("已清除 AI Key。")

        ttk.Button(ai_tab, text="清除 Key", style="Toolbar.TButton",
                   command=clear_key).grid(row=11, column=1, sticky="w", pady=(self._px(4), 0))

        # ---------------- 上传参数 ----------------
        upload_tab = ttk.Frame(notebook, style="Surface.TFrame",
                               padding=(self._px(22), self._px(18), self._px(22), self._px(18)))
        upload_tab.columnconfigure(1, weight=1)
        notebook.add(upload_tab, text="上传参数")

        ttk.Label(upload_tab, text="Release 与标题", style="Section.TLabel").grid(
            row=0, column=0, columnspan=2, sticky="w")

        tag_var = tk.StringVar(value=self.tag_var.get())
        title_var = tk.StringVar(value=self.title_var.get())
        self._settings_tag_var = tag_var
        self._settings_title_var = title_var
        example = datetime.now().strftime("%Y%m%d-%H%M%S")

        ttk.Label(upload_tab, text="版本名", style="Surface.TLabel").grid(
            row=2, column=0, sticky="w", padx=(0, self._px(12)), pady=self._px(4))
        ttk.Entry(upload_tab, textvariable=tag_var, width=38).grid(
            row=2, column=1, sticky="ew", pady=self._px(4))
        ttk.Label(upload_tab, text="GitHub 标题", style="Surface.TLabel").grid(
            row=3, column=0, sticky="w", padx=(0, self._px(12)), pady=self._px(4))
        ttk.Entry(upload_tab, textvariable=title_var, width=38).grid(
            row=3, column=1, sticky="ew", pady=self._px(4))

        ttk.Label(upload_tab, text="文件名", style="Surface.TLabel").grid(
            row=4, column=0, sticky="nw", padx=(0, self._px(12)), pady=(self._px(10), 0))
        ttk.Label(
            upload_tab,
            text=f"自动生成，例如 {example}.pdf；批量加 -1、-2。",
            style="HintSurface.TLabel",
        ).grid(row=4, column=1, sticky="w", pady=(self._px(10), 0))

        # task_11：拆分 ZIP 内 PDF 的选项从主窗口移到这里，并随配置持久化。
        split_var = tk.BooleanVar(value=bool(self.split_archive_var.get()))
        self._settings_split_var = split_var
        ttk.Checkbutton(
            upload_tab, text="拆分 ZIP 内的 PDF（默认整包上传）",
            variable=split_var, style="Surface.TCheckbutton",
        ).grid(row=6, column=0, columnspan=2, sticky="w", pady=(self._px(14), 0))
        ttk.Label(
            upload_tab,
            text="不勾选整包上传；勾选后把包内 PDF 拆成独立资料。",
            style="HintSurface.TLabel", wraplength=self._px(640), justify="left",
        ).grid(row=7, column=0, columnspan=2, sticky="w", pady=(self._px(4), 0))

        # 底部操作区
        footer = ttk.Frame(outer)
        footer.grid(row=2, column=0, sticky="ew", pady=(self._px(14), 0))
        footer.columnconfigure(0, weight=1)
        ttk.Button(footer, text="取消", style="Secondary.TButton", command=lambda: close()).grid(
            row=0, column=1, padx=(0, self._px(8)))
        ttk.Button(footer, text="保存设置", style="Primary.TButton", command=lambda: save_all()).grid(
            row=0, column=2)

        def close() -> None:
            if self._token_busy or self._repo_busy:
                messagebox.showinfo(
                    "正在处理 GitHub 请求",
                    "请等 GitHub 连接或仓库检查完成后再关闭设置。",
                    parent=window,
                )
                return
            try:
                window.grab_release()
            except tk.TclError:
                pass
            self._settings_window = None
            self._settings_notebook = None
            self._settings_account_var = None
            self._settings_repo_var = None
            self._settings_key_var = None
            self._settings_split_var = None
            self._settings_base_var = None
            self._settings_model_var = None
            self._settings_key_state_var = None
            self._settings_tag_var = None
            self._settings_title_var = None
            self.token_entry = None
            self.show_token_check = None
            self.verify_button = None
            self.repo_entry = None
            self.repo_button = None
            try:
                window.destroy()
            except tk.TclError:
                pass

        def save_all() -> None:
            if self._token_busy or self._repo_busy:
                messagebox.showinfo("正在处理 GitHub 请求", "请稍等完成后再保存设置。", parent=window)
                return
            tag = tag_var.get().strip()
            title = title_var.get().strip() or tag
            tag_error = validate_tag(tag)
            if tag_error:
                notebook.select(2)
                messagebox.showerror("版本名有问题", tag_error, parent=window)
                return
            repo_name = self.repo_var.get().strip() or DEFAULT_REPO
            repo_error = validate_repo_name(repo_name)
            if repo_error:
                notebook.select(0)
                messagebox.showerror("仓库名不正确", repo_error, parent=window)
                return
            typed_token = self.token_var.get().strip()
            if typed_token != self._active_token and typed_token:
                notebook.select(0)
                messagebox.showwarning(
                    "GitHub 令牌尚未验证",
                    "请先点「连接 GitHub」，验证成功后再保存设置。",
                    parent=window,
                )
                return
            try:
                settings = ai_assist.AISettings(
                    enabled=True,
                    base_url=base_var.get().strip(),
                    model=model_var.get().strip(),
                ).normalized()
                new_key = key_var.get().strip()
                if new_key:
                    checked = ai_assist.validate_api_key(new_key)
                    self.ai_key_store.save(checked)
                    self.ai_key = checked
                    key_var.set("")
                data = dict(self.config)
                data["ai"] = settings.to_config()
                data["repo_name"] = repo_name
                data[SPLIT_ZIP_CONFIG_KEY] = bool(split_var.get())
                if self._active_token and typed_token == self._active_token:
                    data["token"] = self._active_token
                    if self._active_login:
                        data["login"] = self._active_login
                save_json_file(CONFIG_PATH, data)
                self.config = data
                self.ai_settings = settings
                self._set_var(self.tag_var, tag)
                self._tag_auto = False
                self._set_var(self.title_var, title)
                self._title_auto = False
                self.split_archive_var.set(bool(split_var.get()))
            except (ValueError, ai_assist.KeyStoreError, OSError) as exc:
                messagebox.showerror(
                    "设置没有保存",
                    f"{exc}\n\n当前修改未生效；原有手工上传不受影响。",
                    parent=window,
                )
                return
            close()
            self._update_ai_buttons()
            self._set_status("设置已保存，AI 辅助默认启用。" if self.ai_key else "设置已保存；填写 API Key 后即可使用 AI 辅助。")

        window.protocol("WM_DELETE_WINDOW", close)
        window.bind("<Escape>", lambda _event: close())
        window.bind("<Control-s>", lambda _event: (save_all(), "break")[1])
        notebook.select({"github": 0, "ai": 1, "upload": 2}.get(initial_tab, 0))
        window.update_idletasks()
        width = max(self._px(760), window.winfo_reqwidth())
        height = window.winfo_reqheight()
        screen_w = window.winfo_screenwidth()
        screen_h = window.winfo_screenheight()
        width = min(width, screen_w - self._px(40))
        height = min(height, screen_h - self._px(80))
        x = self.root.winfo_rootx() + max(0, (self.root.winfo_width() - width) // 2)
        y = self.root.winfo_rooty() + max(0, (self.root.winfo_height() - height) // 2)
        window.geometry(f"{width}x{height}+{x}+{y}")
        window.grab_set()
        window.focus_force()

    def _open_ai_settings(self) -> None:
        """兼容旧入口：直接打开设置的 AI 助手页。"""
        self._open_settings("ai")

    def _open_advanced(self) -> None:
        """兼容旧入口：直接打开设置的上传参数页。"""
        self._open_settings("upload")

    def _clear_github_token(self) -> None:
        """清除本机保存的 GitHub 令牌并断开当前会话（需在设置里明确点击）。"""
        if self._token_busy or self._repo_busy:
            return
        parent = self._dialog_parent()
        if not messagebox.askyesno(
                "清除本机 GitHub 令牌？",
                "清除后需重新连接；不影响历史记录和已上传文件。",
                parent=parent):
            return
        self._active_token = ""
        self._active_login = ""
        self._set_var(self.token_var, "")
        self._set_account_badge("● GitHub 未连接", "bad")
        self._invalidate_repo_status()
        data = dict(self.config)
        data.pop("token", None)
        data.pop("login", None)
        try:
            save_json_file(CONFIG_PATH, data)
            self.config = data
            self._set_status("已清除 GitHub 令牌。")
        except OSError as exc:
            log_error(f"清除 GitHub 令牌配置失败 {CONFIG_PATH}: {exc}")
            messagebox.showerror("清除失败", "本机配置文件写入失败，请稍后重试。", parent=parent)
    def _ready_ai_settings(self, parent=None):
        """AI 辅助默认启用；只检查是否已保存 API Key。"""
        if not self.ai_key:
            messagebox.showinfo(
                "未配置 AI",
                f"请到右上角「设置 → AI 助手」的「{AI_SETTINGS_TITLE}」填写 API Key；AI 辅助默认启用。",
                parent=parent or self.root,
            )
            return None
        return self.ai_settings.normalized()

    def _local_ai_records(self) -> list[dict]:
        """本次上传内容中本地文件仍在的记录（「AI填写资料」的候选集合）。"""
        return [
            record for record in self.current_records
            if isinstance(record, dict) and str(record.get("url") or "").strip()
            and local_record_file(record) is not None
        ]

    @staticmethod
    def _contains_record(records, record) -> bool:
        return any(item is record for item in records)

    @staticmethod
    def _remove_record(records, record) -> bool:
        for index, item in enumerate(records):
            if item is record:
                records.pop(index)
                return True
        return False

    def _move_to_refill(self, record: dict) -> None:
        """把格式不正确或其它原因未生成的记录移入「AI重填」板块（同一对象只保留一次）。"""
        self._remove_record(self.current_records, record)
        if not self._contains_record(self.refill_records, record):
            self.refill_records.append(record)

    def _move_to_current(self, record: dict) -> None:
        """把重填成功的记录追加到「本次上传内容」末尾（已在其中则保持原位置）。"""
        self._remove_record(self.refill_records, record)
        if not self._contains_record(self.current_records, record):
            self.current_records.append(record)

    def _selected_refill_records(self) -> list[dict]:
        """「AI重填」板块当前选中的记录（按板块内顺序）。"""
        if not hasattr(self, "refill_tree"):
            return []
        indexes: list[int] = []
        for iid in self.refill_tree.selection():
            try:
                index = int(iid)
            except (TypeError, ValueError):
                continue
            if 0 <= index < len(self.refill_records):
                indexes.append(index)
        return [self.refill_records[index] for index in sorted(set(indexes))]

    def _fill_ai_from_history(self, records, parent=None, close_callback=None) -> None:
        """历史上传记录窗口的「AI填写资料」：重填选中的本机文件，成功的内容追加到本次上传内容。"""
        parent = parent or self.root
        if self._ai_running:
            messagebox.showinfo("AI 正在分析", "等这次 AI 填充结束再试。", parent=parent)
            return
        settings = self._ready_ai_settings(parent=parent)
        if settings is None:
            return
        chosen: list[dict] = []
        for record in records or []:
            if isinstance(record, dict) and not self._contains_record(chosen, record):
                chosen.append(record)
        targets = [
            record for record in chosen
            if str(record.get("url") or "").strip() and local_record_file(record) is not None
        ]
        if not targets:
            messagebox.showinfo(
                "没有可分析的资料",
                "选中的历史记录里没有仍在本地可读取的文件，无法进行 AI 填写。",
                parent=parent,
            )
            return
        skipped = len(chosen) - len(targets)
        prompt = (
            f"将用 AI 重新填写选中的 {len(targets)} 份历史资料并发送到 {settings.model}，会消耗 API 额度。"
            + (f"另有 {skipped} 份本地文件不在，将跳过。" if skipped else "")
            + "重填后格式正确的内容会追加到「本次上传内容」板块。是否继续？"
        )
        if not messagebox.askyesno("AI填写资料", prompt, parent=parent):
            return
        if close_callback is not None:
            close_callback()
        self._start_ai_fill(settings, targets, refilling=True, origin="history")

    def _generate_ai_suggestions(self) -> None:
        """对本次上传成功的本地资料逐份生成草稿；仅由用户点击并确认后联网。"""
        if self._ai_running:
            return
        settings = self._ready_ai_settings()
        if settings is None:
            return
        records = self._local_ai_records()
        if not records:
            messagebox.showinfo(
                "没有可分析的资料",
                "仅支持本次上传且本地文件仍在的资料。",
                parent=self.root,
            )
            return
        if not messagebox.askyesno(
            "使用 AI 草稿",
            f"将分析 {len(records)} 份资料并发送到 {settings.model}，消耗你的 API 额度。是否继续？",
            parent=self.root,
        ):
            return
        self._start_ai_fill(settings, records, refilling=False)

    def _refill_ai_suggestions(self) -> None:
        """「AI重填」板块：重发选中的（未选则为全部可重填的）未成功资料，成功后追加到本次上传内容。"""
        if self._ai_running:
            return
        settings = self._ready_ai_settings()
        if settings is None:
            return
        eligible = [
            record for record in self.refill_records
            if isinstance(record, dict)
            and is_refill_pending(record)
            and local_record_file(record) is not None
        ]
        if not eligible:
            messagebox.showinfo(
                "没有需要重填的资料",
                "「AI重填」板块中没有格式不正确或未生成、且本地文件仍在的资料。",
                parent=self.root,
            )
            return
        selected = self._selected_refill_records()
        if selected:
            targets = [record for record in selected if self._contains_record(eligible, record)]
            if not targets:
                messagebox.showinfo(
                    "选中的资料无法重填",
                    "选中的资料本地文件已不存在或已不在待重填状态，请重新选择。",
                    parent=self.root,
                )
                return
        else:
            targets = eligible
        if not messagebox.askyesno(
            "AI重填",
            f"将把 {len(targets)} 份未成功生成的资料重新发送到 {settings.model} 填写（绕过草稿缓存），"
            "会再次消耗你的 API 额度。成功后会追加到「本次上传内容」板块。是否继续？",
            parent=self.root,
        ):
            return
        self._start_ai_fill(settings, targets, refilling=True, origin="refill")

    def _start_ai_fill(self, settings, records: list[dict], *, refilling: bool, origin: str = "current") -> None:
        """后台逐份请求 AI；origin=refill/history 时绕过本机草稿缓存，确保真实重发。

        origin 同时决定结果归属：「current」初次填写、「refill」AI重填板块、「history」历史上传记录重填。
        """
        bypass_cache = refilling or origin in ("refill", "history")
        progress_prefix = "AI重填" if origin == "refill" else ("AI填写" if origin == "history" else "AI")
        self._ai_running = True
        self._update_ai_buttons()
        self._set_progress(0, f"{progress_prefix} 准备中")
        self._set_status(
            "AI 正在重新填写历史资料…" if origin == "history"
            else ("AI 正在重新填写未成功的资料…" if origin == "refill" else "AI 正在生成草稿…")
        )
        api_key = self.ai_key
        total = len(records)

        def work():
            results = []
            for index, record in enumerate(records):
                path = Path(str(record.get("file_path") or ""))
                try:
                    result = ai_assist.analyze_file(
                        path, settings, api_key, cache=self.ai_cache, bypass_cache=bypass_cache)
                except ai_assist.KeyStoreError as exc:
                    result = ai_assist.AnalysisResult(ok=False, error_code="BAD_KEY", error_message=str(exc))
                except Exception as exc:
                    # 不记录异常文本，避免任何路径/请求细节或秘密进入日志。
                    log_error(f"AI 辅助填写异常：{path.name} / {type(exc).__name__}")
                    result = ai_assist.AnalysisResult(ok=False, error_code="INTERNAL_AI", error_message="AI 辅助暂时不可用，请手填或重试")
                results.append((record, result))
                if result.ok:
                    outcome = AI_FILL_VALID
                elif result.error_code == AI_FILL_FORMAT_ERROR_CODE:
                    outcome = AI_FILL_INVALID_FORMAT
                else:
                    outcome = AI_FILL_FAILED
                self._post(
                    self._on_ai_progress, index + 1, total,
                    str(record.get("file_name") or path.name), outcome, origin,
                )
            return results

        self._spawn(
            work,
            lambda results: self._on_ai_done(results, refilling=refilling, origin=origin),
            "ai",
            lambda: self._on_ai_error(),
        )

    def _on_ai_progress(self, index: int, total: int, name: str, outcome: str, origin: str = "current") -> None:
        if self._closing:
            return
        percent = index / total * 100.0 if total else 100.0
        prefix = "AI重填" if origin == "refill" else ("AI填写" if origin == "history" else "AI")
        short_label = {
            AI_FILL_VALID: "格式正确",
            AI_FILL_INVALID_FORMAT: "格式不正确",
            AI_FILL_FAILED: "未生成",
        }.get(outcome, "需手填")
        self._set_progress(percent, f"{prefix} {index}/{total} · {short_label}")
        self._set_status(f"{prefix} {index}/{total}：{one_line(name, 60)} · {short_label}")

    def _on_ai_error(self) -> None:
        self._ai_running = False
        if self._closing:
            return
        self._update_ai_buttons()
        self._set_progress(0, "AI 未完成")

    def _on_ai_done(self, results, *, refilling: bool = False, origin: str = "current") -> None:
        self._ai_running = False
        if self._closing:
            return
        ok_count = 0
        invalid_count = 0
        failed_count = 0
        uncertain_count = 0
        cached_count = 0
        prompt_tokens = 0
        completion_tokens = 0
        cache_hit_tokens = 0
        failures: dict[str, int] = {}
        for record, result in results:
            if result.ok:
                payload = result.to_assist_payload()
                if ai_assist.sanitize_assist_for_prefill(payload) is None:
                    # 极端情况下连交付前的白名单复核都未通过，也归入格式不正确，等待重填。
                    record.pop("ai_assist", None)
                    record[AI_FILL_STATUS_KEY] = AI_FILL_INVALID_FORMAT
                    self._move_to_refill(record)
                    invalid_count += 1
                    prompt_tokens += result.usage.prompt_tokens
                    completion_tokens += result.usage.completion_tokens
                    cache_hit_tokens += result.usage.cache_hit_tokens
                    continue
                record["ai_assist"] = payload
                record[AI_FILL_STATUS_KEY] = AI_FILL_VALID
                # 初次填写：留在本次上传内容；AI重填/历史上传重填：从 AI重填板块移出并追加到本次上传内容。
                self._move_to_current(record)
                ok_count += 1
                if result.unresolved():
                    uncertain_count += 1
                if result.cached:
                    cached_count += 1
                prompt_tokens += result.usage.prompt_tokens
                completion_tokens += result.usage.completion_tokens
                cache_hit_tokens += result.usage.cache_hit_tokens
            else:
                record.pop("ai_assist", None)
                if result.error_code == AI_FILL_FORMAT_ERROR_CODE:
                    record[AI_FILL_STATUS_KEY] = AI_FILL_INVALID_FORMAT
                    invalid_count += 1
                else:
                    # 「AI重填」时遇到网络/额度等临时失败，仍保留原来的“格式不正确”身份。
                    if record.get(AI_FILL_STATUS_KEY) != AI_FILL_INVALID_FORMAT:
                        record[AI_FILL_STATUS_KEY] = AI_FILL_FAILED
                    failed_count += 1
                    msg = result.error_message or "这份资料未能自动识别，请手填"
                    failures[msg] = failures.get(msg, 0) + 1
                # 未生成的记录也放入「AI重填」板块，主列表只保留格式正确的资料。
                self._move_to_refill(record)
        # 即使没有成功草稿，也要把“格式不正确”的失败状态写入历史，预填过滤与 AI重填才能跨会话生效。
        saved = self._save_history_or_warn() if results else True
        self._refresh_history_tree()
        self._update_ai_buttons()
        if ok_count and invalid_count:
            progress_text = "部分完成"
        elif ok_count:
            progress_text = "重填完成" if refilling else "AI 草稿已生成"
        elif invalid_count:
            progress_text = "格式不正确"
        else:
            progress_text = "需手填"
        self._set_progress(100 if ok_count and not invalid_count and not failed_count else 0, progress_text)
        lines = []
        if ok_count:
            lines.append(
                f"已生成 {ok_count} 份格式正确的草稿"
                + (f"，{uncertain_count} 份有不确定项需要确认。" if uncertain_count else "。")
            )
            if cached_count:
                lines.append(f"其中 {cached_count} 份来自本机缓存。")
        if invalid_count:
            lines.append(f"AI 返回格式不正确：{invalid_count} 份（不会带入上传页），已放入「AI重填」板块。")
            lines.append("可在「AI重填」板块选择这些资料再次重填。")
        if ok_count:
            if origin in ("refill", "history"):
                lines.append(f"重填成功的 {ok_count} 份资料已追加放入「本次上传内容」板块。")
            lines.append("点「打开上传页并预填」只会填入格式正确的文件（及未使用 AI 的资料），核对后再提交。"
                         if invalid_count or failed_count else "点「打开上传页并预填」带出草稿，核对后再提交。")
        if prompt_tokens or completion_tokens:
            usage_text = f"用量：{prompt_tokens} 输入 / {completion_tokens} 输出 tokens。"
            if cache_hit_tokens:
                usage_text += f"服务端缓存命中 {cache_hit_tokens} tokens。"
            lines.append(usage_text)
        if failures:
            lines.append(f"其他原因未生成：{failed_count} 份（已放入「AI重填」板块，可重试或手填）：")
            lines.extend(f"· {msg}（{count} 份）" for msg, count in list(failures.items())[:6])
        remaining_refill = sum(1 for record in self.refill_records if is_refill_pending(record))
        if failures and remaining_refill and not invalid_count:
            lines.append(f"仍有 {remaining_refill} 份未成功生成的资料未重填成功，可稍后再次点「AI重填」。")
        if not saved:
            lines.append("AI 填写结果未能保存到本机历史。")
        if ok_count:
            if origin == "history":
                title = "AI填写完成"
            else:
                title = "AI重填完成" if refilling else "AI 草稿已生成"
        elif invalid_count:
            title = "AI 返回格式不正确"
        else:
            title = "AI 未生成草稿"
        messagebox.showinfo(title, "\n".join(lines), parent=self.root)
        if ok_count and (invalid_count or failed_count):
            self._set_status(
                f"AI 完成：格式正确 {ok_count} 份，未成功 {invalid_count + failed_count} 份已放入「AI重填」板块。")
        elif ok_count:
            prefix = (
                "AI填写完成：" if origin == "history"
                else ("AI重填完成：" if refilling or origin == "refill" else "AI 草稿已生成：")
            )
            appended = "已追加到「本次上传内容」。" if origin in ("refill", "history") else ""
            more = "仍有未成功生成的资料可再次重填。" if remaining_refill else ""
            self._set_status(prefix + f"{ok_count} 份格式正确，请核对。" + appended + more)
        elif invalid_count:
            self._set_status(f"AI 返回格式不正确：{invalid_count} 份已放入「AI重填」板块，暂不预填。")
        elif remaining_refill:
            self._set_status(f"AI重填未成功：{remaining_refill} 份未成功生成的资料仍在「AI重填」板块，可再次重填。")
        else:
            self._set_status("AI 未生成草稿。")

    def _open_submit_page(self) -> None:
        """打开上传页，并把本次上传与 AI重填中可手填的链接和标题一起填进去。"""
        records = [
            record for record in list(self.current_records) + list(self.refill_records)
            if isinstance(record, dict) and str(record.get("url") or "").strip()
        ]
        if not records:
            self._open_url(SUBMIT_URL)
            self._set_status("请先上传资料。")
            return
        self._open_submit_with_records(records)

    def _open_submit_with_records(self, records, parent=None) -> None:
        """把给定记录填进上传页；AI 返回格式不正确的文件整条跳过，其余照常预填。"""
        parent = parent or self.root
        skipped_invalid = count_ai_fill_statuses(records)[AI_FILL_INVALID_FORMAT]
        rows = records_to_prefill_rows(records)
        if not rows:
            if skipped_invalid:
                messagebox.showinfo(
                    "格式不正确的文件暂不预填",
                    f"选中的 {skipped_invalid} 份资料 AI 返回格式不正确，本次不会填入上传页。\n\n"
                    "请先在主窗口「AI重填」板块选择后重填，返回格式正确后再预填。",
                    parent=parent,
                )
                self._set_status("AI 返回格式不正确的文件不会预填，请先在「AI重填」板块重填。")
            else:
                messagebox.showinfo(
                    "没有可填的链接",
                    "这些记录里没有下载链接，没法填到上传页。",
                    parent=parent,
                )
            return
        url, assist_dropped = build_prefill_url_with_fallback(rows)
        if len(url) > PREFILL_MAX_URL:
            messagebox.showwarning(
                "一次填的太多",
                f"这次要填 {len(rows)} 条，链接太长，浏览器打不开。\n\n"
                "请少选一些记录（例如一次 100 条以内），分批填。",
                parent=parent,
            )
            return
        if skipped_invalid:
            messagebox.showinfo(
                "已跳过格式不正确的文件",
                f"选中的资料里有 {skipped_invalid} 份 AI 返回格式不正确，本次不会填入上传页；"
                f"其余 {len(rows)} 条照常填入。\n\n"
                    "格式不正确的资料请先在主窗口「AI重填」板块重填，成功后再预填。",
                parent=parent,
            )
        if assist_dropped:
            messagebox.showwarning(
                "附加内容太长，本次只填链接和标题",
                "这次带 AI 草稿或预览图的预填链接超过了 Windows/浏览器的长度限制。\n\n"
                "软件已退回原来的方式：链接和标题照常填入，但本次 AI 草稿/自动预览图没有带过去，请在上传页手工填写资料信息或上传预览图。\n\n"
                "也可以少选几条记录再分批点「跳转到上传页」。",
                parent=parent,
            )
        opened = open_url_in_browser(url)
        if not opened:
            opened = self._open_url(url, quiet=True)
        if not opened:
            return
        skipped_note = f"；另有 {skipped_invalid} 份 AI 格式不正确未预填" if skipped_invalid else ""
        if assist_dropped:
            self._set_status(
                f"已打开上传页，正在填入 {len(rows)} 条链接和标题；附加草稿/预览太长未带过去，请手工补充{skipped_note}。")
        elif any("assist" in row or "preview_url" in row for row in rows):
            extras = []
            if any("assist" in row for row in rows):
                extras.append("AI 草稿")
            if any("preview_url" in row for row in rows):
                extras.append("自动预览图")
            self._set_status(
                f"已打开上传页，正在填入 {len(rows)} 条链接、标题和{'、'.join(extras)}；"
                f"请在上传页逐项核对、确认后再提交{skipped_note}。")
        else:
            self._set_status(
                f"已打开上传页，正在填入 {len(rows)} 条链接和标题；"
                f"类型、课程等资料信息还要自己填{skipped_note}。")

    def _open_url(self, url: str, quiet: bool = False) -> bool:
        try:
            opened = webbrowser.open(url)
        except Exception as exc:
            opened = False
            log_error(f"打开浏览器失败 {url[:200]}: {exc}")
        if not opened:
            if not quiet:
                messagebox.showwarning(
                    "无法自动打开浏览器",
                    f"请手动在浏览器里打开：\n{url}",
                    parent=self.root,
                )
        elif not quiet:
            self._set_status(f"已在浏览器中打开：{url}")
        return bool(opened)

    # ---- 窗口 --------------------------------------------------------------

    def _finalize_window(self) -> None:
        self.root.update_idletasks()
        screen_w = self.root.winfo_screenwidth()
        screen_h = self.root.winfo_screenheight()

        width = max(self._px(WINDOW_WIDTH), self.root.winfo_reqwidth())
        height = max(self._px(WINDOW_HEIGHT), self.root.winfo_reqheight())
        max_width = max(self._px(600), screen_w - self._px(40))
        # 主窗口新增了「AI重填」板块；在 1366×768 / 1536×864 等常见屏幕上留出 56px 系统边距即可放下。
        max_height = max(self._px(480), screen_h - self._px(56))
        width = min(width, max_width)
        height = min(height, max_height)

        # 允许 Windows 把窗口拖到屏幕一侧分屏；最小宽度不能超过半屏，
        # 否则系统会把“半屏”放大到 3/5 屏并且看起来无法缩放。
        min_width = min(self._px(560), max(self._px(480), screen_w // 2))
        min_height = min(self._px(520), max(self._px(400), screen_h - self._px(80)))
        self.root.resizable(True, True)
        self.root.minsize(min_width, min_height)
        x = max(0, (screen_w - width) // 2)
        y = max(0, (screen_h - height) // 2 - self._px(20))
        self.root.geometry(f"{width}x{height}+{x}+{y}")
        self._poll_id = self.root.after(80, self._poll_queue)

    def _on_close(self) -> None:
        if self._upload_running:
            if not messagebox.askyesno(
                "文件正在上传",
                "现在退出会中断上传，GitHub 上可能留下未完成的资产。\n\n"
                "确定要退出吗？",
                parent=self.root,
            ):
                return
        self._closing = True
        self._cleanup_archive_temps()
        if self._hash_cancel is not None:
            self._hash_cancel.set()
        if self._poll_id is not None:
            try:
                self.root.after_cancel(self._poll_id)
            except tk.TclError:
                pass
            self._poll_id = None
        try:
            self.root.destroy()
        except tk.TclError:
            pass


# ---------------------------------------------------------------------------
# 入口
# ---------------------------------------------------------------------------

def _run_ocr_self_test(argv: list[str]) -> bool:
    """打包后的离线自检：`--ocr-self-test <图片> <结果json>`，只写本地诊断结果。"""
    try:
        index = argv.index("--ocr-self-test")
        image_path = Path(argv[index + 1])
        output_path = Path(argv[index + 2])
    except (ValueError, IndexError):
        return False
    try:
        ok, label = local_ocr.availability()
        result = local_ocr.recognize_image_bytes(image_path.read_bytes()) if ok else local_ocr.OcrResult(ok=False, error="OCR_UNAVAILABLE")
        payload = {"ok": bool(result.ok), "engine": label, "error": result.error, "text": result.text, "line_count": len(result.lines)}
    except Exception as exc:
        # 自检不输出路径/堆栈等潜在敏感信息，只报告异常类型。
        payload = {"ok": False, "error": type(exc).__name__, "text": "", "line_count": 0}
    try:
        output_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    except OSError:
        pass
    return True


def main() -> None:
    if _run_ocr_self_test(sys.argv[1:]):
        return
    enable_dpi_awareness()
    scale = get_ui_scale()
    root = tk.Tk()
    ChuandengUploaderApp(root, scale)
    root.mainloop()


if __name__ == "__main__":
    main()
