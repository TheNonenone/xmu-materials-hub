@echo off
rem 构建并部署到 https://chuandeng.xyz
rem 会先问你一次，避免误触
cd /d "%~dp0"
set /p ans=确认构建并部署到线上？(y/N) 
if /i not "%ans%"=="y" goto :eof
call node_modules\.bin\vite.cmd build --config web\vite.config.ts
if errorlevel 1 goto :eof
call node_modules\.bin\wrangler.cmd deploy
pause
