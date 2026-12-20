# 资料共享网站-result_1_6：经授权的演示库（chuangdeng.xyz）备份与重置

> 日期：2026-12-20（Asia/Shanghai）｜ 授权：用户明确回复「允许重置演示库」｜ 状态：**完成，已验证**

## 1. 范围与结论

- 仅重置演示站 `https://chuangdeng.xyz` 的独立 D1 `chuwang-demo-db`（配置 `wrangler.demo.jsonc`），并只用该配置重新部署演示 Worker `chuangdeng-demo` 使新库绑定生效。
- 正式站 `chuandeng.xyz`、正式 D1 `chuandeng`（`5108bbb9-de0c-4879-b368-9c1c288aa226`）、KV、R2 均未删除、未写入、未部署；`wrangler.jsonc` 未改。重置后账号内仍可见原正式库，演示配置只改了一行 `database_id`。
- 改动文件：`wrangler.demo.jsonc`（D1 `database_id` 旧→新）、`docs/HANDOFF_2026-12-20_AFTER_TASK4.md` 与 `docs/AI_ASSIST_DESIGN.md`（追加本次运维补记）、本结果文件。未改业务代码、前端构建产物或上传助手发布包。

## 2. 重置前现场（只读核对）

- Wrangler 4.168.0，已登录具备 D1/Workers 权限的账号；工作区起始 clean，HEAD `930b191`。
- 演示 D1（旧）：`chuwang-demo-db` / `2aa02945-1ebf-42b7-911f-04c7a336a9ef`。
- 旧库已应用全部 16 个迁移；重置前行数：`users=10`、`courses=7`、`submissions=8`、其中 `pending=2`、`quiz_questions=2`、`teacher_whitelist=1`、`audit_log=13`。其中包含 task_3 真实验证留下的 2 条 pending、随机密码测试账号及额外测试数据。
- 重置前演示 `/api/health` HTTP 200，`ok:true`、`environment=demo`、D1/KV 均 `ok`；旧演示 Worker 版本 `920482b8-28b8-47a4-b2bc-1fb23f8b059b`。

## 3. 备份（删除前完成，仓库外）

- 备份路径（归档，不在 git 仓库内）：`D:\资料共享网站归档\db-backups\chuwang-demo-db-before-reset-20261220-233319.sql`。
- 备份文件：**38,277 字节**；SHA-256 `7FA13468097BC740E853DEF1BF944CD4A04914811F33BCD6167A3FCAB188E207`。
- 校验：用 Python `sqlite3` 将整份备份恢复到内存库成功：24 张表（含 `d1_migrations`）、`PRAGMA integrity_check=ok`、`foreign_key_check` 0 行；逐表行数与导出前线上只读查询一致（见 §2）。
- 备份含旧演示库数据（测试账号哈希、提交等），仅作本机归档，不提交、不分享、不回显内容；Wrangler 导出过程中输出的临时下载链接未记录到任何文档/结果。

## 4. 重置执行

1. **删除旧演示 D1**：`node node_modules/wrangler/bin/wrangler.js d1 delete chuwang-demo-db -c wrangler.demo.jsonc -y` → `Deleted 'chuwang-demo-db' successfully.` 删除后 `d1 list` 只剩正式库 `chuandeng`。
2. **新建空演示 D1**：`node node_modules/wrangler/bin/wrangler.js d1 create chuwang-demo-db -c wrangler.demo.jsonc --location apac` → 新库 **`882e5cdd-e2ec-4ccf-a557-110d93bc0426`**，region APAC，创建时间 `2026-12-20T15:33:46.603Z`。
3. **更新配置**：`wrangler.demo.jsonc` 的 `d1_databases[0]`：`binding: DB`、`database_name: chuwang-demo-db` 不变，`database_id` 由 `2aa02945-1ebf-42b7-911f-04c7a336a9ef` 改为 `882e5cdd-e2ec-4ccf-a557-110d93bc0426`。路由、KV、R2、vars 均未动。
4. **应用全部迁移**：`node node_modules/wrangler/bin/wrangler.js d1 migrations apply chuwang-demo-db --remote -c wrangler.demo.jsonc --force` → `0001_init.sql`～`0016_multi_college.sql` 共 **16 个全部成功**；随后 `d1 migrations list ... --remote` 显示 `✅ No migrations to apply!`。
5. **导入演示种子**：
   - `node scripts/seed.mjs --local --file fixtures/dev-seed.json --dry-run` → 仅生成 `.tmp/seed.sql`（14,621 字节，4 用户 / 4 课程 / 6 条目 / 1 授权 / 2 题目），dry-run 不写任何库。
   - `node node_modules/wrangler/bin/wrangler.js d1 execute chuwang-demo-db --remote -c wrangler.demo.jsonc --file .tmp/seed.sql --yes` → `Processed 24 queries`、`Executed 24 queries`、`Rows written 144`、`changes 23`，导入成功。
   - 未直接运行 `scripts/seed.mjs --remote`（该脚本写死默认正式库，本次未修改脚本）。
6. **回填多学院字段**：种子 SQL 只写 `college`，对新库执行 `UPDATE submissions SET colleges = json_array(college) WHERE college IS NOT NULL AND trim(college) != '' AND (colleges IS NULL OR trim(colleges) = '');` → `changes: 6`，6 条种子资料 `colleges` 均为单元素 JSON 数组。
7. **重部署演示 Worker**：`node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc` → 仅 `chuangdeng-demo`，绑定显示 `env.DB (chuwang-demo-db)`、`env.KV`/`env.DOWNLOADS` 原值、`env.ENVIRONMENT="demo"`；新 Worker 版本 **`01c259df-ebf3-4c09-a8c4-b8c9c2cfa4a8`**。静态资产无变化（未上传更新），未重建前端或上传助手包。

## 5. 重置后验证（PASS）

- **Wrangler 远端只读查询**：新演示 D1（`882e5cdd-e2ec-4ccf-a557-110d93bc0426`）结果：
  - `migrations=16`（`d1_migrations`），`tables=25`（含 D1 元数据/迁移表）；
  - `users=8`（迁移 `0008` 预置 4 个内部测试账号 + 种子 4 个）、`courses=5`（`0005` 的 `general` + 种子 4 门）；
  - `submissions=6`，`published=6`，`non_published=0`；`colleges_ok=6`；
  - `quiz_questions=2`、`teacher_whitelist=1`、`audit_log=6`；
  - 旧 task_3 残留检查：`t-task3-*` 用户 0、有 `batch_id` 的提交 0、额外测试链接提交 0。
- **D1 导出→本地恢复复核**（读操作）：重置后另导出 `D:\资料共享网站归档\db-backups\chuwang-demo-db-after-reset-20261220-233522.sql`（30,714 字节，SHA-256 `80929E517017AE0834879FF6AA9BC1C2B6E147ACB3B614C16C03A85AB75FBA0F`），用 Python `sqlite3` 内存恢复：`integrity_check=ok`、`foreign_key_check` 0 行，行数与上列线上查询完全一致。
- **说明**：`PRAGMA integrity_check`/`foreign_key_check` 直接通过 D1 远端 `/query` API 执行被 Cloudflare 拒绝（`SQLITE_AUTH code 7500`，D1 不允许该 PRAGMA），因此完整性结论以“导出备份→本地 SQLite 恢复校验”为证据，不把远端 PRAGMA 记为通过。
- **线上只读复核（部署后）**：
  - `GET https://chuangdeng.xyz/api/health` → HTTP 200，`ok:true`、`checks.environment=demo`、`d1:ok`、`kv:ok`。
  - `GET /api/public/summary` → HTTP 200，`total:6`；课程分布 `cs101:2`、`math101:2`、`phys101:1`、`stat201:1`（新库仅 4 门课程）。
  - `GET /api/stats` → HTTP 200，`published:6`、`courses:4`。
  - `GET /api/announcement` → HTTP 200 `announcement:null`；`GET /api/courses` 未登录 401；`GET /api/materials` 未登录 401。
  - `/api/uploader` 仍返回演示默认地址 `/downloads/chuandeng-uploader.zip?v=20261220-clean-ui`；首页仍引用 `assets/index-BSYeW1Jz.js`（未重建/改动前端）。

## 6. 变更文件与后续边界

- `wrangler.demo.jsonc`：仅 `database_id` 一行改动，工作区 diff 已核对。
- `docs/HANDOFF_2026-12-20_AFTER_TASK4.md`、`docs/AI_ASSIST_DESIGN.md`：顶部/文末追加「演示库重置」运维补记，注明新 D1、新 Worker 版本、清理结果，并标明旧版本号、旧库残留记载为重置前历史。
- 本结果文件：`R_and_Q/results/资料共享网站-result_1_6.md`（按要求命名）。
- `.tmp/seed.sql` 为可重建的 gitignored 临时文件，留在工作区未提交；旧库备份与重置后快照仅在本机归档目录 `D:\资料共享网站归档\db-backups\`，不入库、不分享。
- 本次未重跑 TypeScript/Vitest/Python 单元测试或浏览器完整流程（无业务代码/构建改动，属数据库运维）；新库未包含任何真实上传/审核数据或旧 task_3 测试残留，后续如需真实链路测试会产生新的演示数据，属预期。
