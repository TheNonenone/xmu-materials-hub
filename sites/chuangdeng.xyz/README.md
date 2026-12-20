# chuangdeng.xyz · 一个 g 的纪念馆

给 `chuangdeng.xyz` 用的单页静态站：告诉打错字的人，正确的传灯在 **chuandeng.xyz**。

整个站就是这几个文件，无依赖、无构建、无外链字体：

| 文件 | 作用 |
|---|---|
| `index.html` | 页面本体（样式、脚本全内联） |
| `favicon.svg` | 火焰图标 |
| `og.png` | 分享卡片图（1200×630） |
| `_headers` | Cloudflare Pages 的安全响应头 |
| `README.md` | 本文件 |

---

## 已经部署好了

- Cloudflare Pages 项目：`chuangdeng-typo`
- 线上地址：<https://chuangdeng-typo.pages.dev>
- 自定义域名：**还没绑**（见下一节）

### 改完内容后重新部署

```powershell
cd D:\资料共享网站
.\node_modules\.bin\wrangler.cmd pages deploy "sites\chuangdeng.xyz" --project-name chuangdeng-typo --branch main --commit-dirty=true
```

也可以在本目录执行：

```powershell
pnpm dlx wrangler pages deploy . --project-name chuangdeng-typo
```

### 换一种部署方式（可选）

- **控制台拖拽**：Workers & Pages → 创建 → Pages → 上传资产 → 把本目录拖进去。
- **接 Git 自动部署**：仓库推到 GitHub 后，Pages 里「连接到 Git」，构建命令留空、输出目录填 `sites/chuangdeng.xyz`。

---

## 绑定 `chuangdeng.xyz`

1. 控制台 → **Workers & Pages** → `chuangdeng-typo` → **自定义域** → 添加 `chuangdeng.xyz`（建议把 `www.chuangdeng.xyz` 也加上）。
2. 如果根域 `@` 上已有旧的 A / AAAA / CNAME 记录，**先删掉**，否则会提示记录冲突；没有冲突时 Cloudflare 会自动写入 CNAME。
3. 等状态变成 **Active**（一般 1 分钟内），打开 `https://chuangdeng.xyz` 验证。
4. 建议顺手开：SSL/TLS → 边缘证书；规则 → 始终使用 HTTPS。

### 顺带一提：也可以让它直接跳转

如果你更想「访问 chuangdeng.xyz 直接 301 到 chuandeng.xyz」，而不是看这个玩笑页，
在 **规则 → 重定向规则** 里建一条：

- 匹配：`https://chuangdeng.xyz/*`
- 跳转：`https://chuandeng.xyz/$1`，状态码 301

页面会一直留着，随时切回来。
