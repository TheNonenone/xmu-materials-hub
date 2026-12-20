$ErrorActionPreference = 'Stop'

$appDir = Split-Path -Parent $PSCommandPath
$scriptPath = Join-Path $appDir 'aria2-downloader.ps1'
if (-not (Test-Path -LiteralPath $scriptPath)) {
    Write-Host "找不到 aria2-downloader.ps1，请把本文件放回工具目录。" -ForegroundColor Red
    exit 1
}

$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop 'aria2 下载器.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$shortcut.Arguments = '-NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File "' + $scriptPath + '"'
$shortcut.WorkingDirectory = $appDir
$shortcut.IconLocation = (Join-Path $appDir 'bin\aria2c.exe') + ',0'
$shortcut.WindowStyle = 7
$shortcut.Description = 'aria2 下载器'
$shortcut.Save()

Write-Host ''
Write-Host ("快捷方式已创建到桌面：" + $shortcutPath)
Write-Host '以后双击桌面上的「aria2 下载器」即可打开。'
