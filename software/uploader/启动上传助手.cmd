@echo off
setlocal
chcp 65001 >nul

where pythonw >nul 2>nul
if errorlevel 1 (
    echo [ERROR] pythonw.exe was not found in PATH.
    echo Install Python 3 and enable "Add python.exe to PATH".
    pause
    exit /b 1
)

start "" pythonw "%~dp0chuandeng_uploader.py"
endlocal
