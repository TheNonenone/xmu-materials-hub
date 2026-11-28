# 传灯 · 监控与告警

这份文档记录线上可用的监控手段，以及各自需要在哪里开。

## 1. Worker 日志（已开启）

`wrangler.jsonc` 已启用 `observability`。部署后可在：

> Cloudflare Dashboard → Workers & Pages → chuandeng → Logs

查看实时日志。未捕获异常现在会输出一行 JSON，字段固定，便于检索：

```json
{"level":"error","path":"/api/...","method":"POST","ray":"...","message":"...","stack":"..."}
```

## 2. 健康检查脚本

```powershell
cd "D:\资料共享网站"
$pnpm = "C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs"
node $pnpm monitor:health
```

成功输出 `[uptime] OK ...` 并退出码 0；失败退出码 1。

### 定时执行（任选一种）

- **Windows 任务计划程序**：创建任务 → 触发器「每 10 分钟」→ 操作「启动程序」：
  - 程序：`node`（或用完整路径 `C:\...\node.exe`）
  - 参数：`"C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs" monitor:health`
  - 起始于：`D:\资料共享网站`
- **任意 Linux/容器 cron**：
  ```cron
  */10 * * * * cd /path/to/chuandeng && node scripts/uptime-check.mjs >> /var/log/chuandeng-uptime.log 2>&1
  ```

## 3. Cloudflare Web Analytics（需要后台点一下）

Cloudflare 的 Web Analytics 会为每个站点生成一个专属 beacon token，**代码里无法凭空生成**，需要：

1. Cloudflare Dashboard → **Web Analytics** → **Add a site**；
2. 选择 `chuandeng.xyz`；
3. 如果使用「自动注入」，保存即可（Cloudflare 会在 HTML 响应里插入 beacon，不需要改代码）；
4. 如果使用「手动安装」，把生成的 `<script ... data-cf-beacon='{"token":"..."}'>` 贴到 `web/index.html` 的 `</body>` 前，再重新部署。

> 当前代码没有塞占位 token：错误的 token 不会上报数据，反而会制造误导。

## 4. 错误告警

Cloudflare Dashboard → **Notifications** → 添加通知，选择 Workers 相关的错误/流量告警，收件邮箱填你自己的。

也可以把第 2 节的脚本接到任意监控服务（UptimeRobot、Healthchecks.io 等），失败时自动发邮件。
