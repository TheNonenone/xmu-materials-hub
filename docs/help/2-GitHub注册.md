# 传灯 · GitHub 注册与 Token

> 上传资料需要把文件放在你自己的 GitHub 仓库里。只需要做一次。

## 1. 注册 GitHub

打开 <https://github.com/signup>：

![GitHub 注册示意](images/github-signup.svg)

1. 填 **用户名**（只允许字母、数字、短横线；记下来，之后要用）。
2. 填邮箱、密码，完成人机验证。
3. 去邮箱点验证链接。
4. 注册完成后，你的主页是 `github.com/你的用户名`。

> GitHub 在国内偶尔较慢，打不开时换个网络或稍后再试。

## 2. 创建 Token（上传助手用）

1. 登录 GitHub → 右上头像 → **Settings**。
2. 左侧最下 **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**。
3. 名字随便填（如 `chuandeng-uploader`），有效期建议 90 天。
4. **Repository access** 选 *All repositories* 或只选你的资料仓库。
5. **Permissions → Repository permissions → Contents** 选 **Read and write**。
6. 生成后复制 `github_pat_...`（只显示一次）。

把 token 粘进「上传助手」即可，不用告诉任何人。

## 3. 手动上传（不用助手时）

1. 新建仓库 `xmu-materials`（公开）。
2. 仓库页 → **Releases** → **Draft a new release**。
3. 填 tag（如 `math101-2026f-notes-v1`）和标题。
4. 把文件拖进附件区 → **Publish release**。
5. 右键附件 → 复制链接，粘贴到传灯的「上传」页。

> 资产名建议用英文小写和短横线；中文或空格会让链接变得难用。
