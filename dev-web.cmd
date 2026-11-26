@echo off
rem 启动前端热更新（Vite，http://127.0.0.1:5173）
rem 改 web/src 里的文件，浏览器会自动刷新；/api 请求会转发到 8787
cd /d "%~dp0"
node_modules\.bin\vite.cmd --config web\vite.config.ts
pause
