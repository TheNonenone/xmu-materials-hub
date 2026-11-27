# 传灯 GitHub 上传助手

一个给**不太懂 GitHub 的同学**用的 Windows 桌面小工具。

它只做三件事：

1. 连接你的 GitHub 账号
2. 准备一个放资料的仓库
3. 选文件、上传、复制下载链接

资料文件**直接从你的电脑传到你的 GitHub**，不经过传灯服务器。传灯只保存课程、类型、链接这些索引信息。

## 文件说明

```
software/
├─ README.md                         # 本文件
└─ uploader/
   ├─ chuandeng_uploader.py          # 主程序（Python 3 + 仅标准库）
   ├─ 启动上传助手.cmd               # 双击启动，不显示黑色控制台
   └─ 启动上传助手-调试.cmd          # 出问题时用，保留控制台看报错
```

## 运行要求

- Windows 11
- 已安装 Python 3，并且 `python` / `pythonw` 在 PATH 里
- 不需要 `pip install` 任何东西；只使用 Python 标准库和 tkinter

首次使用直接双击 **`启动上传助手.cmd`**。双击没反应时，改用 **`启动上传助手-调试.cmd`** 看错误。

> 软件右上角有一个 **「使用说明」** 按钮，任何时候点它都会打开本文件。

---

## 界面怎么看

软件上方有两个彩色状态条，先看它们：

| 状态 | 意思 |
|---|---|
| 绿色 `● 已连接 @用户名` | GitHub 账号已经连上了 |
| 红色 `● GitHub 未连接` | 还没连接，或者令牌有问题 |
| 绿色 `● 仓库已就绪 github.com/...` | 仓库已经准备好了，可以上传 |
| 红色 `● 仓库未准备` | 还没检查仓库，或者仓库是私有的 |

下面只有三个步骤，按顺序做就行。

---

## 三步使用

### 第 1 步：连接 GitHub

1. 按下面「如何创建令牌」生成一个 GitHub 令牌。
2. 把令牌粘贴到「GitHub 令牌」输入框。
3. 点 **「连接 GitHub」**。
4. 上方变成绿色 `● 已连接 @你的用户名`，就成功了。

令牌会保存在：

```
%APPDATA%\ChuandengUploader\config.json
```

**这是明文保存，只在这台电脑上用。** 不要把 `config.json` 发给别人，也不要截图发群。怀疑泄露就去 GitHub 撤销令牌。

输入框默认显示圆点；需要核对时勾选「显示」。

### 第 2 步：准备仓库

1. 仓库名默认是 `xmu-materials`，一般不用改。
2. 点 **「创建/检查仓库」**。
   - 没有这个仓库：软件自动创建一个**公开仓库**。
   - 已经有：直接检查通过。
3. 上方变成绿色 `● 仓库已就绪 github.com/你的用户名/仓库名`，就成功了。点这个绿色条可以打开仓库网页。

> GitHub 的空仓库不能发 Release，所以软件会自动生成一个 README 作为初始文件。这是正常的，不用管它。
>
> 如果提示「仓库是私有的」，别人打不开你的下载链接。请到 GitHub 仓库的 Settings → General 把可见性改成 Public。

### 第 3 步：选择文件并上传

1. 点左边最大的按钮 **「选择文件…」**。
2. 选一个不超过 **2 GiB** 的文件。选好后会显示文件名和大小。
3. 等一小会儿，状态变成「文件准备好了」。
4. 点 **「上传到 GitHub」**。软件会在底部状态栏显示上传进度，不再占用主界面的大进度条。
5. 上传成功后：
   - 下方会出现醒目的绿色提示和一大行下载链接；
   - 点大按钮 **「复制下载链接」**，按钮会变成「已复制！」；
   - 点 **「去传灯提交页」**，把链接粘贴到 <https://chuandeng.xyz/submit>。

> 大文件上传时请不要关窗口。网络断了也不会卡死，再点一次「上传到 GitHub」即可重试。

### 想自己起名字？点「高级设置」

正常情况下**完全不用打开**。默认值就是：

- **版本名（Tag）**：`v1.0`
- **GitHub 标题**：`传灯文件上传`
- **文件名**：你选择文件时的原文件名，例如 `2016-2017学年第一学期微积分I-1期末试卷解答.pdf`，中文和空格都会保留。

只有想自己改名时，才点 **「高级设置（一般不用改）」**：

- **版本名**：只能英文、数字、点、横线；默认 `v1.0`。
- **GitHub 标题**：显示在 Release 上的标题；默认「传灯文件上传」。
- **文件名**：默认原文件名；如果 GitHub 提示文件名不合法，再改成英文或去掉特殊符号。

---

## 如何创建令牌

打开：<https://github.com/settings/personal-access-tokens/new>

1. **Token name**：随便填，例如 `chuandeng-uploader`。
2. **Expiration**：建议 90 天，到期重新生成。
3. **Resource owner**：选你自己的账号。
4. **Repository access**：
   - 想让软件**自动建仓库**：选 **All repositories**。
   - 已经手动建好仓库、想更安全：选 **Only select repositories**，勾选那个仓库。
5. **Permissions**（展开 Repository permissions）：
   - **Contents：Read and write**（上传文件必须）
   - **Metadata：Read-only**（GitHub 通常自动勾上）
   - 想让软件自动建仓库，还需要公开仓库创建权限：
     - 旧版界面叫 **Administration：Read and write**；
     - 新版界面可能叫 **Repository creation：Read and write**（有的话优先选这个更小的）。
6. 点 **Generate token**，复制 `github_pat_...`，回到软件第 1 步粘贴。

> 如果不想给建仓库权限：先在 GitHub 网页手动建好一个公开仓库，再把 Token 的仓库访问范围加上它，只勾 Contents 也可以。
>
> 经典令牌（`ghp_` 开头）也能用，但权限通常更大，不建议。

---

## 上传记录

下方「上传记录」显示：

- 传灯提交（已提交 / 未提交；新记录默认「未提交」，可手动改）
- 上传时间
- 文件名
- 下载链接

**双击某条记录可以复制链接**，也可以选中后点「复制链接」。选中后还可以：

- 点「标记已提交 / 标记未提交」手动改状态（表示是否已经提交到传灯网站）；
- 点「删除记录」从本机历史里移除（**只删记录，不会删除 GitHub 上的文件**）；
- 点「打开链接」在浏览器打开文件，点「刷新」重新读取历史文件。

历史文件在：

```
%APPDATA%\ChuandengUploader\history.json
```

里面还保存了完整的 SHA-256、Tag、资产名等信息，供以后核对，但**主界面不再显示 SHA-256**，一般同学不需要管它。历史文件是兼容旧版本的，以前的上传记录不会丢。

---

## 常见错误

| 现象 / 错误 | 原因 | 怎么处理 |
|---|---|---|
| 401 令牌无效或已过期 | 令牌复制不完整、过期或被撤销 | 重新生成令牌，回到第 1 步点「连接 GitHub」 |
| 403 权限不足 | 令牌没有该仓库的上传权限，或没给建仓库权限 | 检查 Repository access 和 Contents；自动建仓库还需要 Administration / Repository creation |
| 403 触发限流 | 短时间请求太多 | 等一会儿再试，不要连续快速点 |
| 404 仓库不存在 | 仓库名写错，或令牌看不到这个仓库 | 先完成第 2 步；检查令牌的仓库范围 |
| 422 仓库创建被拒绝 | 同名仓库存在但令牌看不到；仓库名不合规 | 把令牌的仓库范围加上它，或换一个仓库名 |
| 422 版本名已存在 / Release 创建失败 | 这个版本名已经有 Release，或名字不合法 | 点「高级设置」，把版本名改成 `-v2` 之类再试 |
| 422 文件名已存在 | 同一个 Release 下已经有同名文件 | 点「高级设置」改文件名或版本名；上次中断留下的半成品要到 GitHub 网页删掉 |
| 仓库已就绪但下载链接 404 | 仓库其实是私有的，或文件被删了 | 把仓库改成 Public，或重新上传 |
| 网络超时 / 连接中断 | 校园网、代理或 DNS 问题 | 检查网络后点「上传到 GitHub」重试；填写的内容不会丢 |
| 双击 .cmd 没反应 | Python 没装好，或 `pythonw` 不在 PATH | 用「启动上传助手-调试.cmd」看报错；确认 `python --version` 可用 |
| 提示找不到 tkinter | 安装 Python 时没装 Tcl/Tk | 重新运行 Python 安装程序，勾选 tcl/tk |

---

## 本地数据与安全

| 文件 | 内容 |
|---|---|
| `%APPDATA%\ChuandengUploader\config.json` | 令牌（明文）、GitHub 用户名、仓库名 |
| `%APPDATA%\ChuandengUploader\history.json` | 上传历史（含完整 SHA-256 等内部信息） |
| `%APPDATA%\ChuandengUploader\uploader.log` | 错误日志，不含令牌 |

- 令牌只用于调用 GitHub API；界面默认用圆点掩码。
- 所有 GitHub 请求都带 `User-Agent: chuandeng-uploader` 和 `Accept: application/vnd.github+json`。
- 软件不会读取你没选择的其他文件，也不会把文件发到 GitHub 以外的地方。
- SHA-256 仍会在后台上传前计算并保存到 `history.json`，用于内容核对；主界面不显示。

## 已知限制

- **令牌明文保存**在 `config.json`，没有用系统密钥库加密。请保管好自己的电脑和账号。
- 只适合**公开仓库**。私有仓库可能上传成功，但别人打不开链接。
- 单个文件上限 **2 GiB**；一次上传一个文件。
- 不支持取消上传、删除 Release/文件、修改已有文件；这些操作请去 GitHub 网页做。
- 上传直连 `uploads.github.com`。如果校园网必须走 HTTP 代理，上传可能失败；可尝试系统代理/VPN，或改用 GitHub 网页手动上传。
- 版本名只接受英文/数字等 ASCII 字符；文件名默认保留原文件名（中文、空格都可以），只有 GitHub 报错时才需要改成英文。
- 删除上传记录只删除本机 `history.json` 里的条目，不会删除 GitHub Release 里的文件；要删文件请去 GitHub 网页操作。
- 网络超时不会自动重试，需要手动点按钮；这样不会在后台悄悄重复上传。

---

## 给维护者

- 主程序是单文件，入口 `main()`，没有第三方依赖。
- 窗口默认 960×660 逻辑像素（125% 缩放下约 1200×825 物理像素），内容超出时可滚动/自适应；最小 860×580。
- 调试启动保留控制台；`uploader.log` 里也会有异常堆栈。
- 自检命令：

```powershell
python -m py_compile software\uploader\chuandeng_uploader.py
python -c "import ast, pathlib; ast.parse(pathlib.Path(r'software\uploader\chuandeng_uploader.py').read_text(encoding='utf-8')); print('ast ok')"
```

- 不要修改 `web/`、`src/`、`shared/`、`migrations/`、`scripts/` 等目录；这个工具是完全独立的小程序。

## 参考

- [GitHub Docs：管理个人访问令牌](https://docs.github.com/zh/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
- [GitHub Docs：fine-grained PAT 所需权限](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens)
- [GitHub Docs：Releases REST API](https://docs.github.com/en/rest/releases/releases)
- [GitHub Changelog：repository_creation 权限（2026-10）](https://github.blog/changelog/2026-10-13-github-app-improvements-for-least-privilege-and-management/)
