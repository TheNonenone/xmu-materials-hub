# 传灯 · GitHub Release 上传助手

一个给不熟悉 GitHub Release 的同学用的 Windows 小工具。它把「建仓库 → 建 Release → 上传文件 → 复制下载链接」压成三步，文件直接从你的电脑传到**你自己的 GitHub**，不经过传灯服务器。

## 文件

```
software/
├── README.md                    # 本文件
└── uploader/
    ├── chuandeng_uploader.py    # 主程序（Python 3 + 仅标准库）
    ├── 启动上传助手.cmd           # 双击启动（无黑框）
    └── 启动上传助手-调试.cmd      # 出问题时用，保留控制台看报错
```

## 运行要求

- Windows 10/11
- 已安装 Python 3，并且 `python` / `pythonw` 在 PATH 里（命令行输入 `python --version` 能看到版本）
- 不需要 `pip install` 任何东西

双击 `uploader/启动上传助手.cmd` 即可。

## 绑定 GitHub

1.进入**github**界面完成登录，点击**右上角头像**，点击setting

2.**左侧菜单栏最下面**(注意不要缩放网页，不然可能加载不出来左侧的菜单栏)，点击**Developer Settings**

<img src="C:\Users\Administrator\AppData\Roaming\Typora\typora-user-images\image-20261127175338809.png" alt="image-20261127175338809" style="zoom:33%;" />

3.**Personal access tokens** ---> **Fine-grained tokens** --->**Generate new token**

<img src="C:\Users\Administrator\AppData\Roaming\Typora\typora-user-images\image-20261127175607703.png" alt="image-20261127175607703" style="zoom:50%;" />

4.随便填个Token name  ， **Expiration**是token有效期，建议选90days

5.选**All repositories**  点击**Add** **permissions** ,找到 **Administration**和**Contents** ，将他们的Access都改为 **Read and write**      

<img src="C:\Users\Administrator\AppData\Roaming\Typora\typora-user-images\image-20261127180043489.png" alt="image-20261127180043489" style="zoom:50%;" />

6.然后点 **Generate token**

7.点击复制按钮，把出现的token粘贴到软件的顶部  **重要！！！  token不要发送给别人**

<img src="C:\Users\Administrator\AppData\Roaming\Typora\typora-user-images\image-20261127180248947.png" alt="image-20261127180248947" style="zoom: 67%;" />

Token 保存在本机：

```
%APPDATA%\ChuandengUploader\config.json
```

**明文保存，只在本机使用。** 不要把 `config.json` 发给别人，也不要截图发群；怀疑泄露就去 GitHub 吊销该 token。

### 2. 创建 / 检查仓库

1. 仓库名默认 `xmu-materials`，可改。
2. 点「创建 / 检查仓库」：
   - 不存在 → 自动建一个**公开**仓库，并自动生成 README 作为初始 commit
   - 已存在 → 直接显示地址

> GitHub 的空仓库不能创建 Release，所以软件会自动补一个 README；已有空仓库在上传时也会自动补。

### 3. 选择文件并上传

1. 点「选择文件…」，选一个 ≤2GiB 的文件。
2. 软件会流式计算 SHA-256（大文件要等一会儿），并显示大小。
3. 检查自动填好的字段：
   - **Tag**：默认按文件名生成，如 `math101-2024f-notes-v1`；同名再传会自动变 `-v2`
   - **Release 标题**：默认同 Tag，可改
   - **资产名**：自动转成「小写 ASCII + 连字符」，保留扩展名（`数学分析 Notes.pdf` → `notes.pdf`）；可手动改，但必须是 ASCII
4. 点「开始上传」，等进度到 100%。
5. 成功后点「复制链接」，到 <https://chuandeng.xyz/submit> 粘贴。

历史记录会保留每次上传的时间、文件名、tag、资产名、大小、SHA-256 和链接；双击某条即可复制链接，选中后表格上方会显示完整 SHA-256。

## 常见错误

| 现象 | 处理 |
|---|---|
| 401 / Bad credentials | token 复制不全或已过期，重新生成 |
| 403 | token 没有该仓库的 Contents 写权限 |
| 404 仓库不存在 | 先点「创建 / 检查仓库」 |
| 422 Repository is empty | 软件会自动补 README 后重试；仍失败就手动在网页上初始化仓库 |
| 私有仓库提示 | 把仓库改成 Public，否则别人打开链接会 404 |
| 上传中断 | 网络问题，重新上传（同名资产会被替换） |
| 走代理的校园网无法上传 | 软件直连 `uploads.github.com`，不读系统代理；请换网络 |

## 已知限制

- Token 明文保存在本机文件，未接入 Windows 凭据管理器（为了保持「仅标准库」）。
- 只支持创建公开仓库；不支持删除/修改 Release 或资产（需要去 GitHub 网页操作）。
- 单文件上限 2GiB；不支持取消上传，半成品资产可在 GitHub 网页删除。
- Tag、资产名只接受 ASCII；中文名会被自动转换。
- 没有用真实 PAT 做过生产环境上传测试（流程已用 mock 验证），首次使用请留意报错信息。
