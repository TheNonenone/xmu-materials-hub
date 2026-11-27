@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

echo Chuandeng Uploader - debug mode
echo.

where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] python.exe was not found in PATH.
    echo Install Python 3 and enable "Add python.exe to PATH".
    pause
    exit /b 1
)

python "%~dp0chuandeng_uploader.py"
set "EXITCODE=%ERRORLEVEL%"
echo.
echo Program exited with code %EXITCODE%.
pause
exit /b %EXITCODE%
