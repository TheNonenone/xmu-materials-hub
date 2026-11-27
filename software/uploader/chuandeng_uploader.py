#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
传灯 GitHub Release 上传助手（独立桌面小工具）

目标用户：不会操作 GitHub Release 的厦大学生。
功能：
  1. 保存 fine-grained PAT，验证并显示 @login
  2. 一键创建 / 检查公开仓库
  3. 选择文件后自动准备，流式上传到 Release，显示进度
  4. 复制资产下载链接，打开传灯提交页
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
import socket
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from datetime import datetime
from pathlib import Path
import tkinter as tk
import tkinter.font as tkfont
from tkinter import filedialog, messagebox, ttk


# ---------------------------------------------------------------------------
# 常量
# ---------------------------------------------------------------------------

APP_NAME = "ChuandengUploader"
APP_TITLE = "传灯 · GitHub 上传助手"
DEFAULT_REPO = "xmu-materials"
MAX_ASSET_BYTES = 2 * 1024 ** 3  # GitHub Release 单个资产上限 2 GiB
SUBMIT_URL = "https://chuandeng.xyz/submit"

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
README_PATH = Path(__file__).resolve().parent.parent / "README.md"

STATUS_COLORS = {
    "ok": ("#e6f4ea", "#137333"),
    "bad": ("#fce8e6", "#b42318"),
    "wait": ("#fef7e0", "#8a5a00"),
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
                 rate_limit_remaining: str = "", rate_limit_reset: str = ""):
        self.status = int(status)
        self.message = message or ""
        self.errors = errors or ""
        self.rate_limit_remaining = rate_limit_remaining or ""
        self.rate_limit_reset = rate_limit_reset or ""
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
        if headers_obj is not None:
            remaining = str(headers_obj.get("X-RateLimit-Remaining") or "")
            reset = str(headers_obj.get("X-RateLimit-Reset") or "")
        raise GitHubAPIError(exc.code, message, errors, remaining, reset) from None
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
            "Fine-grained tokens 重新生成或检查令牌，然后回到步骤 1 点"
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


def upload_release_asset(token: str, owner: str, repo: str, release_id: int,
                         asset_name: str, file_path: Path, file_size: int,
                         progress_cb=None, fallback_tag: str = "") -> dict:
    """用 http.client 流式上传，避免把 2GiB 文件读进内存。"""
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
            raise GitHubAPIError(status, message, errors)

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
            font.configure(family=family, size=9)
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
        style.theme_use("vista")
    except tk.TclError:
        try:
            style.theme_use("clam")
        except tk.TclError:
            pass

    line_space = 16
    try:
        line_space = tkfont.nametofont("TkDefaultFont").metrics("linespace")
    except tk.TclError:
        pass

    style.configure("TLabelframe.Label", font=(family, 9, "bold"))
    style.configure("Title.TLabel", font=(family, 15, "bold"))
    style.configure("Hint.TLabel", foreground="#5f6368")
    style.configure("Success.TLabel", foreground="#1a7f37")
    style.configure("SuccessStrong.TLabel", foreground="#137333",
                    font=(family, 10, "bold"))
    style.configure("Danger.TLabel", foreground="#b42318")
    style.configure("Link.TLabel", foreground="#0969da")
    style.configure("FileName.TLabel", font=(family, 10, "bold"))
    style.configure("Help.TButton", font=(family, 10, "bold"),
                    padding=(12, 4))
    style.configure("BigFile.TButton", font=(family, 12, "bold"),
                    padding=(24, 8))
    style.configure("BigCopy.TButton", font=(family, 11, "bold"),
                    padding=(16, 6))
    style.configure("Upload.TButton", font=(family, 10, "bold"),
                    padding=(14, 5))
    style.configure("Treeview.Heading", font=(family, 9, "bold"))
    style.configure("Treeview", font=(family, 9), rowheight=max(22, line_space + 6))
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
        self._last_url = ""
        self._repo_url = ""
        self._repo_full_checked = ""
        self._advanced_window = None
        self._history_window = None
        self._copy_reset_id = None

        self._tag_auto = True
        self._title_auto = True

        self.config = {}
        self.history = []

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
        self.file_var = tk.StringVar(value="还没有选择文件")
        self.size_var = tk.StringVar(value="")
        self.progress_var = tk.DoubleVar(value=0.0)
        self.progress_text_var = tk.StringVar(value="—")
        self.result_var = tk.StringVar(value="")
        self.result_title_var = tk.StringVar(
            value="上传成功后，下载链接会出现在这里")
        self.status_var = tk.StringVar(value="就绪")

    # ---- 构建界面 ----------------------------------------------------------

    def _build_ui(self) -> None:
        main = ttk.Frame(self.root, padding=(self._px(12), self._px(8),
                                             self._px(12), self._px(6)))
        main.grid(row=0, column=0, sticky="nsew")
        self.root.columnconfigure(0, weight=1)
        self.root.rowconfigure(0, weight=1)
        main.columnconfigure(0, weight=1)
        main.rowconfigure(5, weight=1)

        self._build_header(main)
        self._build_connection_strip(main)
        self._build_token_frame(main)
        self._build_repo_frame(main)
        self._build_upload_frame(main)
        self._build_history_frame(main)
        self._build_status_bar(main)

    def _build_header(self, parent) -> None:
        header = ttk.Frame(parent)
        header.grid(row=0, column=0, sticky="ew", pady=(0, self._px(5)))
        header.columnconfigure(0, weight=1)
        ttk.Label(header, text=APP_TITLE, style="Title.TLabel").grid(
            row=0, column=0, sticky="w")
        ttk.Label(
            header,
            text="选文件、传到 GitHub、复制链接",
            style="Hint.TLabel",
        ).grid(row=0, column=1, sticky="e", padx=(self._px(10), self._px(10)))

        self.help_button = ttk.Button(
            header, text="使用说明", width=10, style="Help.TButton",
            command=self._open_readme)
        self.help_button.grid(row=0, column=2, sticky="e")

    def _build_connection_strip(self, parent) -> None:
        strip = ttk.Frame(parent)
        strip.grid(row=1, column=0, sticky="ew", pady=(0, self._px(6)))
        strip.columnconfigure(1, weight=1)

        self.account_status_label = tk.Label(
            strip, text="● GitHub 未连接", anchor="w",
            font=(self.font_family, 10, "bold"),
            padx=self._px(10), pady=self._px(2))
        self.account_status_label.grid(row=0, column=0, sticky="w")

        self.repo_status_label = tk.Label(
            strip, text="● 仓库未准备", anchor="w",
            font=(self.font_family, 10, "bold"),
            padx=self._px(10), pady=self._px(2))
        self.repo_status_label.grid(row=0, column=1, sticky="ew",
                                    padx=(self._px(8), 0))
        self.repo_status_label.bind("<Button-1>", self._open_repo_link)
        self._set_account_badge("● GitHub 未连接", "bad")
        self._set_repo_badge("● 仓库未准备", "bad")

    def _build_token_frame(self, parent) -> None:
        frame = ttk.LabelFrame(parent, text=" 1. 连接 GitHub ",
                               padding=(self._px(10), self._px(4)))
        frame.grid(row=2, column=0, sticky="ew", pady=(0, self._px(6)))
        frame.columnconfigure(0, weight=1)

        row = ttk.Frame(frame)
        row.grid(row=0, column=0, sticky="ew")
        row.columnconfigure(1, weight=1)

        ttk.Label(row, text="GitHub 令牌").grid(
            row=0, column=0, sticky="w", padx=(0, self._px(6)))
        self.token_entry = ttk.Entry(row, textvariable=self.token_var,
                                     show="•", width=34)
        self.token_entry.grid(row=0, column=1, sticky="ew")

        self.show_token_check = ttk.Checkbutton(
            row, text="显示", variable=self.show_token_var,
            command=self._toggle_token_visibility)
        self.show_token_check.grid(
            row=0, column=2, padx=(self._px(8), self._px(6)), sticky="w")

        self.verify_button = ttk.Button(row, text="连接 GitHub", width=12,
                                        command=self._verify_token)
        self.verify_button.grid(row=0, column=3)

        hint = ttk.Label(
            frame,
            text=("在 GitHub 生成一个只用来上传的令牌；它只保存在这台电脑。"
                  "遇到问题可点右上角「使用说明」。"),
            style="Hint.TLabel",
            wraplength=self._px(520),
            justify="left",
        )
        hint.grid(row=1, column=0, sticky="w", pady=(self._px(4), 0))

    def _build_repo_frame(self, parent) -> None:
        frame = ttk.LabelFrame(parent, text=" 2. 准备仓库 ",
                               padding=(self._px(10), self._px(4)))
        frame.grid(row=3, column=0, sticky="ew", pady=(0, self._px(6)))
        frame.columnconfigure(3, weight=1)

        ttk.Label(frame, text="仓库名").grid(row=0, column=0, sticky="w",
                                          padx=(0, self._px(6)))
        self.repo_entry = ttk.Entry(frame, textvariable=self.repo_var, width=26)
        self.repo_entry.grid(row=0, column=1, sticky="w")

        self.repo_button = ttk.Button(frame, text="创建/检查仓库", width=14,
                                      command=self._check_or_create_repo)
        self.repo_button.grid(row=0, column=2, padx=(self._px(8), self._px(10)))

        ttk.Label(frame, text="公开仓库，没有会自动新建",
                  style="Hint.TLabel").grid(row=0, column=3, sticky="w")

    def _build_upload_frame(self, parent) -> None:
        frame = ttk.LabelFrame(parent, text=" 3. 选择文件并上传 ",
                               padding=(self._px(10), self._px(4)))
        frame.grid(row=4, column=0, sticky="ew", pady=(0, self._px(6)))
        frame.columnconfigure(1, weight=1)

        self.select_button = ttk.Button(
            frame, text="选择文件…（可多选）", style="BigFile.TButton",
            command=self._choose_files)
        self.select_button.grid(row=0, column=0, sticky="w",
                                pady=(self._px(2), self._px(4)))

        self.file_label = ttk.Label(frame, textvariable=self.file_var,
                                    style="Hint.TLabel", anchor="w", width=22)
        self.file_label.grid(row=0, column=1, sticky="ew",
                             padx=(self._px(12), self._px(8)),
                             pady=(self._px(2), self._px(4)))
        self.size_label = ttk.Label(frame, textvariable=self.size_var,
                                    anchor="e", width=11)
        self.size_label.grid(row=0, column=2, sticky="e",
                             pady=(self._px(2), self._px(4)))

        list_frame = ttk.Frame(frame)
        list_frame.grid(row=1, column=0, columnspan=3, sticky="ew",
                        pady=(0, self._px(4)))
        list_frame.columnconfigure(0, weight=1)
        self.file_listbox = tk.Listbox(
            list_frame, height=3, activestyle="none", exportselection=False,
            font=(self.font_family, 9), borderwidth=1, relief="solid",
            highlightthickness=0)
        self.file_listbox.grid(row=0, column=0, sticky="ew")
        list_scroll = ttk.Scrollbar(list_frame, orient="vertical",
                                    command=self.file_listbox.yview)
        self.file_listbox.configure(yscrollcommand=list_scroll.set)
        list_scroll.grid(row=0, column=1, sticky="ns")

        self.clear_button = ttk.Button(
            frame, text="清空列表", width=9, command=self._clear_files,
            state="disabled")
        self.clear_button.grid(row=2, column=0, sticky="w",
                               pady=(self._px(2), self._px(2)))
        self.progress_text_label = ttk.Label(
            frame, textvariable=self.progress_text_var, style="Hint.TLabel",
            anchor="w")
        self.progress_text_label.grid(row=2, column=1, sticky="w",
                                      padx=(self._px(12), self._px(8)),
                                      pady=(self._px(2), self._px(2)))
        self.upload_button = ttk.Button(frame, text="上传到 GitHub",
                                        style="Upload.TButton",
                                        command=self._start_upload,
                                        state="disabled")
        self.upload_button.grid(row=2, column=2, sticky="e",
                                pady=(self._px(2), self._px(2)))

        self.advanced_button = ttk.Button(
            frame, text="高级设置（一般不用改）", command=self._open_advanced)
        self.advanced_button.grid(row=3, column=0, sticky="w",
                                  pady=(self._px(8), 0))
        self.submit_button = ttk.Button(frame, text="去传灯提交页", width=14,
                                        command=self._open_submit_page)
        self.submit_button.grid(row=3, column=2, sticky="e",
                                pady=(self._px(8), 0))

        self.result_title_label = ttk.Label(
            frame, textvariable=self.result_title_var, style="Hint.TLabel")
        self.result_title_label.grid(row=4, column=0, columnspan=3,
                                     sticky="w", pady=(self._px(10), self._px(2)))

        self.result_entry = ttk.Entry(frame, textvariable=self.result_var,
                                      state="readonly",
                                      font=(self.font_family, 10))
        self.result_entry.grid(row=5, column=0, columnspan=2, sticky="ew",
                               pady=(0, self._px(2)))
        self.copy_button = ttk.Button(frame, text="复制下载链接",
                                      style="BigCopy.TButton", width=14,
                                      command=self._copy_result_url,
                                      state="disabled")
        self.copy_button.grid(row=5, column=2, sticky="e",
                              padx=(self._px(8), 0), pady=(0, self._px(2)))

    def _build_history_frame(self, parent) -> None:
        frame = ttk.LabelFrame(parent, text=" 上传记录 ",
                               padding=(self._px(10), self._px(4)))
        frame.grid(row=5, column=0, sticky="nsew", pady=(0, self._px(6)))
        frame.columnconfigure(0, weight=1)
        frame.rowconfigure(2, weight=1)

        ttk.Label(frame, text="双击复制单条；「标记」记录是否已提交到传灯",
                  style="Hint.TLabel").grid(
            row=0, column=0, sticky="w", pady=(0, self._px(3)))

        toolbar = ttk.Frame(frame)
        toolbar.grid(row=1, column=0, sticky="e", pady=(0, self._px(4)))

        self.batch_history_button = ttk.Button(
            toolbar, text="批量复制", width=10,
            command=self._open_history_window)
        self.batch_history_button.grid(row=0, column=0,
                                       padx=(0, self._px(4)))
        self.copy_history_button = ttk.Button(
            toolbar, text="复制链接", width=9,
            command=self._copy_selected_history, state="disabled")
        self.copy_history_button.grid(row=0, column=1, padx=(0, self._px(4)))
        self.open_history_button = ttk.Button(
            toolbar, text="打开链接", width=9,
            command=self._open_selected_history, state="disabled")
        self.open_history_button.grid(row=0, column=2, padx=(0, self._px(4)))
        self.toggle_history_button = ttk.Button(
            toolbar, text="标记", width=10,
            command=self._toggle_selected_history_submitted, state="disabled")
        self.toggle_history_button.grid(row=0, column=3, padx=(0, self._px(4)))
        self.delete_history_button = ttk.Button(
            toolbar, text="删除记录", width=9,
            command=self._delete_selected_history, state="disabled")
        self.delete_history_button.grid(row=0, column=4, padx=(0, self._px(4)))
        self.refresh_history_button = ttk.Button(
            toolbar, text="刷新", width=6,
            command=self._reload_history_from_disk)
        self.refresh_history_button.grid(row=0, column=5)

        tree_frame = ttk.Frame(frame)
        tree_frame.grid(row=2, column=0, sticky="nsew")
        tree_frame.columnconfigure(0, weight=1)
        tree_frame.rowconfigure(0, weight=1)

        columns = ("submitted", "time", "file", "url")
        self.history_tree = ttk.Treeview(
            tree_frame, columns=columns, show="headings", height=4,
            selectmode="browse")
        headings = {
            "submitted": ("标记", self._px(64)),
            "time": ("上传时间", self._px(96)),
            "file": ("文件", self._px(145)),
            "url": ("下载链接", self._px(240)),
        }
        for key, (text, width) in headings.items():
            self.history_tree.heading(key, text=text)
            self.history_tree.column(key, width=width, minwidth=self._px(56),
                                     stretch=True, anchor="w")
        self.history_tree.column("submitted", stretch=False)
        self.history_tree.column("time", stretch=False)

        y_scroll = ttk.Scrollbar(tree_frame, orient="vertical",
                                 command=self.history_tree.yview)
        self.history_tree.configure(yscrollcommand=y_scroll.set)
        self.history_tree.grid(row=0, column=0, sticky="nsew")
        y_scroll.grid(row=0, column=1, sticky="ns")

    def _build_status_bar(self, parent) -> None:
        self.status_label = ttk.Label(parent, textvariable=self.status_var,
                                      anchor="w", relief="groove",
                                      padding=(self._px(6), self._px(3)))
        self.status_label.grid(row=6, column=0, sticky="ew")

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

        token = str(self.config.get("token") or "").strip()
        login = str(self.config.get("login") or "").strip()
        repo = str(self.config.get("repo_name") or "").strip() or DEFAULT_REPO

        self._set_var(self.token_var, token)
        self._set_var(self.repo_var, repo)
        if token:
            self._active_token = token
            self._active_login = login
            if login:
                self._set_account_badge(f"● 已连接 @{login}", "ok")
            else:
                self._set_account_badge("● GitHub 未连接", "bad")
        else:
            self._set_account_badge("● GitHub 未连接", "bad")
        self._set_repo_badge("● 仓库未准备", "bad")

        history, history_error = load_json_file(HISTORY_PATH)
        if isinstance(history, list):
            self.history = [item for item in history if isinstance(item, dict)]
        elif history is not None:
            warnings.append("历史记录格式不对")
        if history_error:
            warnings.append(f"历史记录读取失败：{history_error}")
            log_error(f"读取历史失败 {HISTORY_PATH}: {history_error}")
        self._refresh_history_tree()

        if token and login:
            status = f"上次已经连接 @{login}。可以直接选文件，或先点「创建/检查仓库」。"
        elif token:
            status = "令牌已保存，但还没有验证。请点「连接 GitHub」。"
        else:
            status = "先从第 1 步开始：把你的 GitHub 令牌粘贴进来，点「连接 GitHub」。"
        if self.history:
            status += f" 上次共有 {len(self.history)} 条上传记录。"
        if warnings:
            status += " " + "；".join(warnings)
        self._set_status(status)

    def _bind_events(self) -> None:
        self.token_var.trace_add("write", self._on_token_text_changed)
        self.repo_var.trace_add("write", self._on_repo_text_changed)
        self.tag_var.trace_add("write", self._on_tag_text_changed)
        self.title_var.trace_add("write", self._on_title_text_changed)

        self.token_entry.bind("<Return>", lambda _event: self._verify_token())
        self.repo_entry.bind("<Return>",
                             lambda _event: self._check_or_create_repo())
        self.history_tree.bind("<Double-1>", self._on_history_double_click)
        self.history_tree.bind("<<TreeviewSelect>>", self._on_history_select)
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
            self._set_account_badge(
                f"● 已连接 @{self._active_login}", "ok")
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

    def _set_repo_badge(self, text: str, kind: str) -> None:
        if not hasattr(self, "repo_status_label"):
            return
        self._set_badge(self.repo_status_label, text, kind)
        self.repo_status_label.configure(
            cursor="hand2" if kind == "ok" else "arrow")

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
        self.token_entry.configure(show="" if self.show_token_var.get() else "•")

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
        if not token:
            messagebox.showwarning(
                "先粘贴 GitHub 令牌",
                "请把你的 GitHub 令牌粘贴到输入框里，再点「连接 GitHub」。\n\n"
                "不知道怎么生成？点右上角「使用说明」。",
                parent=self.root)
            self.token_entry.focus_set()
            return
        if any(ch.isspace() for ch in token):
            messagebox.showerror(
                "令牌格式不对",
                "令牌中间不能有空格或换行，请重新复制一次。",
                parent=self.root,
            )
            return

        self._token_busy = True
        self.verify_button.configure(state="disabled", text="连接中…")
        self._set_account_badge("● 正在连接 GitHub…", "wait")
        self._set_status("正在连接 GitHub，请稍等…")

        def work():
            return github_api("GET", "/user", token)

        def on_success(user):
            self._token_busy = False
            self.verify_button.configure(state="normal", text="连接 GitHub")
            if not isinstance(user, dict):
                self._set_account_badge("● 连接失败，请重试", "bad")
                messagebox.showerror("连接失败", "GitHub 没有返回账号信息。",
                                     parent=self.root)
                return
            login = str(user.get("login") or "").strip()
            if not login:
                self._set_account_badge("● 连接失败，请重试", "bad")
                messagebox.showerror("连接失败", "GitHub 没有返回用户名。",
                                     parent=self.root)
                return
            changed = (token != self._active_token
                       or login != self._active_login)
            self._active_token = token
            self._active_login = login
            if changed:
                self._invalidate_repo_status()
            self._set_account_badge(f"● 已连接 @{login}", "ok")
            self._persist_config()
            self._set_status(
                f"连接成功：@{login}。接下来可以检查仓库，或者直接选文件。")
            if token.startswith("ghp_"):
                messagebox.showwarning(
                    "建议换一个更安全的令牌",
                    "现在用的是旧式经典令牌（ghp_ 开头），权限通常比实际需要大。\n\n"
                    "有时间的话，建议换成 fine-grained Token，只给需要上传的仓库权限。",
                    parent=self.root,
                )

        def on_error():
            self._token_busy = False
            self.verify_button.configure(state="normal", text="连接 GitHub")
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
            save_json_file(CONFIG_PATH, data)
        except OSError as exc:
            log_error(f"保存配置失败 {CONFIG_PATH}: {exc}")
            self._set_status(f"配置保存失败：{exc}")
            messagebox.showwarning(
                "无法保存配置",
                f"无法写入：\n{CONFIG_PATH}\n\n{exc}\n\n"
                "本次操作仍可继续，但下次启动可能不会记住这些信息。",
                parent=self.root,
            )
            return False
        self.config = data
        return True

    def _require_auth(self):
        token = self.token_var.get().strip()
        if not token:
            messagebox.showwarning(
                "先连接 GitHub",
                "请先在步骤 1 粘贴 GitHub 令牌，并点「连接 GitHub」。",
                parent=self.root,
            )
            self.token_entry.focus_set()
            return None
        if any(ch.isspace() for ch in token):
            messagebox.showerror(
                "令牌格式不对",
                "令牌中间不能有空格或换行，请重新复制一次。",
                parent=self.root,
            )
            return None
        if not self._active_token or token != self._active_token or not self._active_login:
            messagebox.showwarning(
                "还没连上 GitHub",
                "请先点步骤 1 的「连接 GitHub」，等上方出现绿色的"
                "「已连接 @你的用户名」再继续。",
                parent=self.root,
            )
            self.token_entry.focus_set()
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
            messagebox.showerror("仓库名不正确", error, parent=self.root)
            self.repo_entry.focus_set()
            return

        self._repo_busy = True
        self.repo_button.configure(state="disabled", text="检查中…")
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
            self.repo_button.configure(state="normal", text="创建/检查仓库")
            if not isinstance(data, dict):
                messagebox.showerror("操作失败", "GitHub 没有返回仓库信息。",
                                     parent=self.root)
                return
            canonical = str(data.get("name") or repo)
            html_url = str(data.get("html_url") or
                           f"https://github.com/{owner}/{canonical}")
            self._repo_url = html_url
            self._repo_full_checked = f"{owner}/{canonical}"
            self._set_var(self.repo_var, canonical)
            self._persist_config()
            if created:
                self._set_status(
                    f"仓库准备好了：{html_url}。接下来选文件就能上传。")
            else:
                self._set_status(
                    f"仓库已经存在，可以用了：{html_url}。")
            if bool(data.get("private")):
                self._set_repo_badge("● 仓库是私有的，别人打不开", "bad")
                messagebox.showwarning(
                    "这是私有仓库",
                    "当前仓库是私有的。上传后的下载链接需要登录 GitHub "
                    "才能访问，别人打开会 404。\n\n"
                    "传灯要求资料可公开访问，请改用公开仓库，或到 GitHub 仓库 "
                    "Settings → General → Danger Zone 把可见性改成 Public。",
                    parent=self.root,
                )
            else:
                display_url = shorten_middle(
                    html_url.replace("https://", ""), 58)
                self._set_repo_badge(
                    f"● 仓库已就绪 {display_url}", "ok")
                self.repo_status_label.configure(cursor="hand2")

        def on_error():
            self._repo_busy = False
            self.repo_button.configure(state="normal", text="创建/检查仓库")
            self._repo_full_checked = ""
            self._repo_url = ""
            self._set_repo_badge("● 仓库未准备，请重试", "bad")
            self._set_status("仓库检查失败，请看看提示，处理后再试一次。")

        self._spawn(work, on_success, "repo", on_error)

    def _open_repo_link(self, _event=None) -> None:
        if not self._repo_url:
            self._set_status("先点「创建/检查仓库」，成功以后这里就能点开。")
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
        added = 0
        skipped: list[str] = []
        for raw in selected:
            if len(self.selected_files) >= 50:
                skipped.append("一次最多 50 个文件")
                break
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
        if added == 0:
            return

        self._reset_result_area()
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
                name = item["path"].name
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
                f"{item['path'].name} 在准备过程中被修改，已从列表移除。\n"
                "请重新选择这个文件。",
                parent=self.root,
            )
            return
        item["sha"] = digest
        item["ready"] = True
        self._refresh_file_list()

    def _on_file_hash_error(self, generation: int, item: dict,
                            message: str) -> None:
        if generation != self._hash_gen or self._closing:
            return
        if item in self.selected_files:
            self.selected_files.remove(item)
            self._refresh_file_list()
        messagebox.showerror("文件准备失败",
                             f"{item['path'].name}\n\n{message}",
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
            self._set_status("还没有选择文件。")
            return
        if all(item.get("ready") for item in self.selected_files):
            self._set_progress(0, "就绪")
            self._set_status(
                f"{len(self.selected_files)} 个文件准备好了，可以点「上传到 GitHub」。")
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
        self._reset_result_area()
        self._refresh_file_list()
        self._update_upload_button()
        self._set_progress(0, "—")
        self._set_status("已清空文件列表。")

    def _refresh_file_list(self) -> None:
        if not hasattr(self, "file_listbox"):
            return
        self.file_listbox.delete(0, tk.END)
        total = 0
        for item in self.selected_files:
            total += int(item.get("size") or 0)
            if item.get("ready"):
                state = "就绪"
            elif self._prepare_running:
                state = "准备中"
            else:
                state = "待准备"
            self.file_listbox.insert(
                tk.END,
                f"{shorten_middle(item['path'].name, 64)}    "
                f"{human_size(item['size'])}    {state}",
            )
        count = len(self.selected_files)
        self.file_var.set(f"已选择 {count} 个文件" if count else "还没有选择文件")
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
            self.repo_entry.focus_set()
            return

        tag = self.tag_var.get().strip()
        error = validate_tag(tag)
        if error:
            messagebox.showerror(
                "自动起的名字有点问题",
                f"{error}\n\n可以打开「高级设置」自己改一个名字。",
                parent=self.root)
            self._open_advanced()
            return

        title = self.title_var.get().strip() or tag

        if not self.selected_files:
            messagebox.showwarning("还没有选择文件",
                                   "请先点「选择文件…（可多选）」。",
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

        self._reset_result_area()
        self._upload_running = True
        self.select_button.configure(state="disabled")
        self.clear_button.configure(state="disabled")
        self.advanced_button.configure(state="disabled")
        self.upload_button.configure(state="disabled", text="正在上传…")
        self._set_progress(0, "0%")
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
            for index, item in enumerate(items):
                path = item["path"]
                asset_name = asset_names[str(path)]
                file_name = path.name
                file_size = int(item["size"])
                sha256 = str(item.get("sha") or "")
                self._post(
                    self._set_status,
                    f"正在上传 {index + 1}/{len(items)}：{file_name}",
                )
                try:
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
                    )
                    url = str(asset.get("browser_download_url") or "")
                    if not url:
                        url = (
                            f"https://github.com/{owner}/{repo}/releases/download/"
                            f"{urllib.parse.quote(tag, safe='')}/"
                            f"{urllib.parse.quote(str(asset.get('name') or asset_name), safe='')}"
                        )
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
                    })
                except Exception as exc:
                    log_error(
                        f"批量上传失败 {file_name}: {exc!r}\n"
                        + traceback.format_exc())
                    failures.append({
                        "file_name": file_name,
                        "message": self._describe_upload_error(exc),
                    })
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
            self.advanced_button.configure(state="normal")
            self.upload_button.configure(text="上传到 GitHub")
            results = payload.get("results") or []
            failures = payload.get("failures") or []

            for result in reversed(results):
                record = {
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
                    "submitted_to_site": False,
                }
                self._add_history_record(record)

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
                    display_url = shorten_middle(
                        self._repo_url.replace("https://", ""), 58)
                    self._set_repo_badge(
                        f"● 仓库已就绪 {display_url}", "ok")
                self._set_var(self.repo_var, first.get("repo") or repo)
                if self._active_login:
                    self.config["repo_name"] = self.repo_var.get().strip()
                try:
                    save_json_file(CONFIG_PATH, self.config)
                except OSError as exc:
                    log_error(f"保存仓库名失败 {CONFIG_PATH}: {exc}")

            if results and not failures:
                self._last_url = str(results[0].get("url") or "")
                self.copy_button.configure(
                    state="normal" if len(results) == 1 else "disabled",
                    text="复制下载链接")
                if len(results) == 1:
                    self.result_var.set(self._last_url)
                    self.result_title_var.set(
                        "上传成功！复制这个链接，再去传灯提交页粘贴")
                    self.result_title_label.configure(style="SuccessStrong.TLabel")
                else:
                    self.result_var.set("")
                    self.result_title_var.set(
                        f"{len(results)} 个文件上传成功；下载链接已写入下方上传记录")
                    self.result_title_label.configure(style="SuccessStrong.TLabel")
                self._set_progress(100, "完成")
                self._set_status(
                    f"{len(results)} 个文件上传成功；可在上传记录里逐条复制链接。")
                if len(results) == 1:
                    messagebox.showinfo(
                        "上传成功！",
                        "文件已经传到你的 GitHub。\n\n"
                        "现在点右边的大按钮「复制下载链接」，"
                        "再去传灯提交页粘贴就好。",
                        parent=self.root,
                    )
                else:
                    messagebox.showinfo(
                        "批量上传成功！",
                        f"{len(results)} 个文件都已经上传。\n\n"
                        "下载链接已写入下方「上传记录」，"
                        "选中一条点「复制链接」即可。",
                        parent=self.root,
                    )
            elif results and failures:
                self.result_var.set("")
                self.copy_button.configure(state="disabled")
                self.result_title_var.set(
                    f"成功 {len(results)} 个，失败 {len(failures)} 个；成功链接已写入上传记录")
                self.result_title_label.configure(style="Hint.TLabel")
                self._set_progress(0, "部分完成")
                self._set_status(
                    f"成功 {len(results)} 个，失败 {len(failures)} 个；失败的可以再试。")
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
                self.result_var.set("")
                self.copy_button.configure(state="disabled")
                self.result_title_var.set("这次没有文件传成功，可以再试一次")
                self.result_title_label.configure(style="Hint.TLabel")
                self._set_progress(0, "没传完")
                self._set_status("这次没有文件传成功，检查网络后再试。")
                detail = "\n".join(
                    f"· {f['file_name']}：{f['message']}" for f in failures[:6])
                messagebox.showerror(
                    "上传失败",
                    f"所有文件都没有传成功。\n\n{detail}",
                    parent=self.root,
                )
            self._refresh_file_list()
            self._update_upload_button()

        def on_error():
            self._upload_running = False
            self.select_button.configure(state="normal")
            self.clear_button.configure(
                state="normal" if self.selected_files else "disabled")
            self.advanced_button.configure(state="normal")
            self.upload_button.configure(text="上传到 GitHub")
            self.progress_text_var.set("没传完")
            self.result_title_var.set("这次没传成功，可以再试一次")
            self.result_title_label.configure(style="Hint.TLabel")
            self._refresh_file_list()
            self._update_upload_button()
            self._set_status("上传没有完成。检查网络后，再点一次「上传到 GitHub」。")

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

    # ---- 历史记录 ----------------------------------------------------------

    def _record_values(self, record: dict):
        submitted = bool(record.get("submitted_to_site", False))
        return (
            "已标记" if submitted else "未标记",
            format_history_time(record.get("time")),
            one_line(record.get("file_name"), 120),
            one_line(record.get("url"), 500),
        )

    def _refresh_history_tree(self) -> None:
        if not hasattr(self, "history_tree"):
            return
        children = self.history_tree.get_children()
        if children:
            self.history_tree.delete(*children)
        for index, record in enumerate(self.history):
            if not isinstance(record, dict):
                continue
            try:
                self.history_tree.insert("", "end", iid=str(index),
                                         values=self._record_values(record))
            except tk.TclError:
                continue
        self._update_history_buttons()

    def _add_history_record(self, record: dict) -> None:
        self.history.insert(0, record)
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
        elif data is None:
            self.history = []
        else:
            messagebox.showerror("刷新失败", "历史记录文件格式不正确。",
                                 parent=self.root)
            return
        self._refresh_history_tree()
        self._set_status(f"历史记录已刷新，共 {len(self.history)} 条。")

    def _selected_history_index(self):
        selection = self.history_tree.selection()
        if not selection:
            return None
        try:
            index = int(selection[0])
        except (TypeError, ValueError):
            return None
        if 0 <= index < len(self.history) and isinstance(self.history[index], dict):
            return index
        return None

    def _selected_history_record(self):
        index = self._selected_history_index()
        if index is None:
            return None
        return self.history[index]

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

    def _toggle_selected_history_submitted(self) -> None:
        index = self._selected_history_index()
        if index is None:
            messagebox.showinfo("请先选择记录",
                                "请在下方表格中选中一条上传记录。",
                                parent=self.root)
            return
        record = self.history[index]
        was_submitted = bool(record.get("submitted_to_site", False))
        record["submitted_to_site"] = not was_submitted
        if not self._save_history_or_warn():
            record["submitted_to_site"] = was_submitted
            return
        self._refresh_history_tree()
        try:
            self.history_tree.selection_set(str(index))
            self.history_tree.focus(str(index))
        except tk.TclError:
            pass
        self._update_history_buttons()
        self._set_status(
            "已标记这条记录。" if record["submitted_to_site"] else "已取消标记。")

    def _delete_selected_history(self) -> None:
        index = self._selected_history_index()
        if index is None:
            messagebox.showinfo("请先选择记录",
                                "请在下方表格中选中一条上传记录。",
                                parent=self.root)
            return
        record = self.history[index]
        name = one_line(record.get("file_name"), 120) or "这条记录"
        if not messagebox.askyesno(
            "删除上传记录",
            f"只删除本机的这条上传记录，不会删除 GitHub 上的文件。\n\n"
            f"{name}\n\n确定删除吗？",
            parent=self.root,
        ):
            return
        removed = self.history.pop(index)
        if not self._save_history_or_warn():
            self.history.insert(index, removed)
            return
        self._refresh_history_tree()
        self._update_history_buttons()
        self._set_status(f"已删除记录：{name}")

    def _on_history_select(self, _event=None) -> None:
        self._update_history_buttons()

    def _update_history_buttons(self) -> None:
        record = self._selected_history_record()
        state = "normal" if record is not None else "disabled"
        self.copy_history_button.configure(state=state)
        self.open_history_button.configure(state=state)
        self.toggle_history_button.configure(state=state)
        self.delete_history_button.configure(state=state)
        has_history = any(isinstance(item, dict) for item in self.history)
        self.batch_history_button.configure(
            state="normal" if has_history else "disabled")
        if record is not None:
            submitted = bool(record.get("submitted_to_site", False))
            self.toggle_history_button.configure(
                text="取消标记" if submitted else "标记")
        else:
            self.toggle_history_button.configure(text="标记")

    def _copy_selected_history(self) -> None:
        record = self._selected_history_record()
        if record is None:
            messagebox.showinfo("请先选择记录",
                                "请在下方表格中选中一条上传记录。",
                                parent=self.root)
            return
        url = str(record.get("url") or "").strip()
        if not url:
            messagebox.showerror("没有链接", "这条记录里没有下载链接。",
                                 parent=self.root)
            return
        self._copy_text(url, "已复制这条记录的下载链接，可以去粘贴了。")

    def _open_selected_history(self) -> None:
        record = self._selected_history_record()
        if record is None:
            messagebox.showinfo("请先选择记录",
                                "请在下方表格中选中一条上传记录。",
                                parent=self.root)
            return
        url = str(record.get("url") or "").strip()
        if url:
            self._open_url(url)

    def _on_history_double_click(self, event) -> None:
        row_id = self.history_tree.identify_row(event.y)
        if not row_id:
            return
        try:
            index = int(row_id)
        except (TypeError, ValueError):
            return
        if 0 <= index < len(self.history):
            record = self.history[index]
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
                "还没有上传记录",
                "上传成功后的下载链接会记录在这里。",
                parent=self.root,
            )
            return

        window = tk.Toplevel(self.root)
        self._history_window = window
        window.title("上传记录 · 批量复制链接")
        window.transient(self.root)
        window.resizable(True, True)
        window.columnconfigure(0, weight=1)
        window.rowconfigure(0, weight=1)

        body = ttk.Frame(window, padding=(self._px(14), self._px(12)))
        body.grid(row=0, column=0, sticky="nsew")
        body.columnconfigure(0, weight=1)
        body.rowconfigure(2, weight=1)

        ttk.Label(
            body,
            text=("选中一条或多条（Ctrl / Shift 多选），复制的链接一行一个，"
                  "可以直接粘到传灯上传页。"),
            style="Hint.TLabel", justify="left",
            wraplength=self._px(720),
        ).grid(row=0, column=0, sticky="w")

        hint_var = tk.StringVar(value=f"共 {len(records)} 条记录")
        ttk.Label(body, textvariable=hint_var, style="Hint.TLabel").grid(
            row=1, column=0, sticky="w", pady=(self._px(4), self._px(6)))

        tree_frame = ttk.Frame(body)
        tree_frame.grid(row=2, column=0, sticky="nsew")
        tree_frame.columnconfigure(0, weight=1)
        tree_frame.rowconfigure(0, weight=1)

        columns = ("mark", "time", "file", "url")
        tree = ttk.Treeview(tree_frame, columns=columns, show="headings",
                            selectmode="extended", height=14)
        headings = {
            "mark": ("标记", self._px(70)),
            "time": ("上传时间", self._px(140)),
            "file": ("文件", self._px(220)),
            "url": ("下载链接", self._px(420)),
        }
        for key, (text, width) in headings.items():
            tree.heading(key, text=text)
            tree.column(key, width=width, minwidth=self._px(56),
                        stretch=True, anchor="w")
        tree.column("mark", stretch=False)
        tree.column("time", stretch=False)
        for index, record in enumerate(records):
            try:
                tree.insert("", "end", iid=str(index),
                            values=self._record_values(record))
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
                    f"共 {len(records)} 条记录。")

        def copy_all():
            copy_urls(range(len(records)), "这些记录里都没有下载链接。")

        def copy_selected():
            indexes = []
            for iid in tree.selection():
                try:
                    indexes.append(int(iid))
                except (TypeError, ValueError):
                    continue
            copy_urls(indexes, "先在列表里选中要复制的记录。")

        def copy_unmarked():
            indexes = [i for i, record in enumerate(records)
                       if not bool(record.get("submitted_to_site", False))]
            copy_urls(indexes, "没有未标记的记录，全部都已经标记过了。")

        def update_hint(_event=None):
            count = len(tree.selection())
            if count:
                hint_var.set(f"共 {len(records)} 条记录，已选 {count} 条")
            else:
                hint_var.set(f"共 {len(records)} 条记录")

        tree.bind("<<TreeviewSelect>>", update_hint)

        def close() -> None:
            try:
                window.grab_release()
            except tk.TclError:
                pass
            window.destroy()
            self._history_window = None

        ttk.Button(buttons, text="复制全部链接", width=13,
                   command=copy_all).grid(row=0, column=0,
                                          padx=(0, self._px(6)))
        ttk.Button(buttons, text="复制选中链接", width=13,
                   command=copy_selected).grid(row=0, column=1,
                                               padx=(0, self._px(6)))
        ttk.Button(buttons, text="复制未标记链接", width=14,
                   command=copy_unmarked).grid(row=0, column=2,
                                               padx=(0, self._px(10)))
        ttk.Button(buttons, text="关闭", width=8,
                   command=close).grid(row=0, column=3)

        window.protocol("WM_DELETE_WINDOW", close)
        window.bind("<Escape>", lambda _event: close())
        window.update_idletasks()
        width = max(self._px(780), window.winfo_reqwidth())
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

    def _reset_result_area(self) -> None:
        self.result_var.set("")
        self.result_title_var.set("上传成功后，下载链接会出现在这里")
        if hasattr(self, "result_title_label"):
            self.result_title_label.configure(style="Hint.TLabel")
        if hasattr(self, "copy_button"):
            self.copy_button.configure(
                state="disabled", text="复制下载链接")
        if self._copy_reset_id is not None:
            try:
                self.root.after_cancel(self._copy_reset_id)
            except tk.TclError:
                pass
            self._copy_reset_id = None

    def _copy_result_url(self) -> None:
        url = self.result_var.get().strip()
        if not url:
            messagebox.showinfo("还没有链接", "请先上传文件。",
                                parent=self.root)
            return
        if not self._copy_text(url, "下载链接已复制，去传灯提交页粘贴吧。"):
            return
        self.copy_button.configure(text="已复制！")
        if self._copy_reset_id is not None:
            try:
                self.root.after_cancel(self._copy_reset_id)
            except tk.TclError:
                pass
        self._copy_reset_id = self.root.after(2600, self._restore_copy_button)

    def _restore_copy_button(self) -> None:
        self._copy_reset_id = None
        if self._closing:
            return
        try:
            self.copy_button.configure(text="复制下载链接")
        except tk.TclError:
            pass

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

    def _open_submit_page(self) -> None:
        self._open_url(SUBMIT_URL)

    def _open_advanced(self) -> None:
        if self._upload_running:
            messagebox.showinfo("正在上传", "等这次上传结束再改设置吧。",
                                parent=self.root)
            return
        if (self._advanced_window is not None
                and self._advanced_window.winfo_exists()):
            self._advanced_window.lift()
            self._advanced_window.focus_force()
            return

        window = tk.Toplevel(self.root)
        self._advanced_window = window
        window.title("高级设置（一般不用改）")
        window.transient(self.root)
        window.resizable(False, False)

        body = ttk.Frame(window, padding=(self._px(16), self._px(12)))
        body.grid(row=0, column=0, sticky="nsew")
        body.columnconfigure(1, weight=1)
        window.columnconfigure(0, weight=1)

        ttk.Label(
            body,
            text=("文件名由软件自动生成，不能手改；这里只调版本名和 GitHub 标题。\n"
                  "不打开也没关系，默认值就能上传。"),
            style="Hint.TLabel",
            justify="left",
        ).grid(row=0, column=0, columnspan=2, sticky="w",
               pady=(0, self._px(10)))

        tag_var = tk.StringVar(value=self.tag_var.get())
        title_var = tk.StringVar(value=self.title_var.get())
        example = datetime.now().strftime("%Y%m%d-%H%M%S")

        ttk.Label(body, text="版本名").grid(
            row=1, column=0, sticky="w", padx=(0, self._px(10)),
            pady=self._px(3))
        ttk.Entry(body, textvariable=tag_var, width=38).grid(
            row=1, column=1, sticky="ew", pady=self._px(3))

        ttk.Label(body, text="GitHub 标题").grid(
            row=2, column=0, sticky="w", padx=(0, self._px(10)),
            pady=self._px(3))
        ttk.Entry(body, textvariable=title_var, width=38).grid(
            row=2, column=1, sticky="ew", pady=self._px(3))

        ttk.Label(body, text="文件名规则").grid(
            row=3, column=0, sticky="nw", padx=(0, self._px(10)),
            pady=self._px(3))
        ttk.Label(
            body,
            text=(f"单个文件：当前时间，例如 {example}.pdf\n"
                  f"批量文件：时间末尾加序号，例如 {example}-1.pdf、{example}-2.pdf\n"
                  "中文文件名会被 GitHub 屏蔽，所以不再使用原文件名。"),
            style="Hint.TLabel",
            wraplength=self._px(400),
            justify="left",
        ).grid(row=3, column=1, sticky="w", pady=self._px(3))

        buttons = ttk.Frame(body)
        buttons.grid(row=4, column=0, columnspan=2, sticky="e",
                     pady=(self._px(14), 0))
        ttk.Button(buttons, text="取消", width=8,
                   command=lambda: close()).grid(row=0, column=0,
                                                 padx=(0, self._px(8)))
        ttk.Button(buttons, text="保存", width=8,
                   command=lambda: save()).grid(row=0, column=1)

        def close() -> None:
            try:
                window.grab_release()
            except tk.TclError:
                pass
            window.destroy()
            self._advanced_window = None

        def save() -> None:
            tag = tag_var.get().strip()
            title = title_var.get().strip() or tag
            error = validate_tag(tag)
            if error:
                messagebox.showerror("版本名有问题", error, parent=window)
                return
            self._set_var(self.tag_var, tag)
            self._tag_auto = False
            self._set_var(self.title_var, title)
            self._title_auto = False
            close()
            self._set_status("高级设置已保存；文件名会在上传时自动生成。")

        window.protocol("WM_DELETE_WINDOW", close)
        window.bind("<Escape>", lambda _event: close())
        window.update_idletasks()
        width = max(self._px(540), window.winfo_reqwidth())
        height = window.winfo_reqheight()
        x = self.root.winfo_rootx() + max(
            0, (self.root.winfo_width() - width) // 2)
        y = self.root.winfo_rooty() + max(
            0, (self.root.winfo_height() - height) // 2)
        window.geometry(f"{width}x{height}+{x}+{y}")
        window.grab_set()
        window.focus_force()

    def _open_url(self, url: str) -> None:
        try:
            opened = webbrowser.open(url)
        except Exception as exc:
            opened = False
            log_error(f"打开浏览器失败 {url}: {exc}")
        if not opened:
            messagebox.showwarning(
                "无法自动打开浏览器",
                f"请手动在浏览器里打开：\n{url}",
                parent=self.root,
            )
        else:
            self._set_status(f"已在浏览器中打开：{url}")

    # ---- 窗口 --------------------------------------------------------------

    def _finalize_window(self) -> None:
        self.root.update_idletasks()
        screen_w = self.root.winfo_screenwidth()
        screen_h = self.root.winfo_screenheight()

        width = max(self._px(WINDOW_WIDTH), self.root.winfo_reqwidth())
        height = max(self._px(WINDOW_HEIGHT), self.root.winfo_reqheight())
        max_width = max(self._px(600), screen_w - self._px(40))
        max_height = max(self._px(480), screen_h - self._px(80))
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
        if self._hash_cancel is not None:
            self._hash_cancel.set()
        if self._copy_reset_id is not None:
            try:
                self.root.after_cancel(self._copy_reset_id)
            except tk.TclError:
                pass
            self._copy_reset_id = None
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

def main() -> None:
    enable_dpi_awareness()
    scale = get_ui_scale()
    root = tk.Tk()
    ChuandengUploaderApp(root, scale)
    root.mainloop()


if __name__ == "__main__":
    main()
