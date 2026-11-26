@echo off
rem 启动 API（本地 Worker + D1 + KV + 开发模式）
rem 打开后保持这个窗口不要关
cd /d "%~dp0"
node scripts\dev.mjs --ip 127.0.0.1 --port 8787
pause
