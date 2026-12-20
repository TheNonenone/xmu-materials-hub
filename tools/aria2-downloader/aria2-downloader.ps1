#requires -Version 5.1
<#
    aria2 下载器 —— 双击「启动下载.bat」打开窗口，粘贴链接和保存位置，点「开始下载」。

    这个脚本只做三件事：
      1. 提供一个简单的 Windows 界面；
      2. 把界面上的内容翻译成 aria2c 的命令行参数；
      3. 启动 aria2c，把它的输出显示在窗口里，并显示进度。

    真正的下载全部由 aria2c 完成，脚本本身不联网、不上传任何东西。

    用 -SelfTest 参数运行可以跑一遍内置自检（不会打开窗口）。
#>

param(
    [switch]$SelfTest
)

$ErrorActionPreference = 'Stop'

if ($PSCommandPath) {
    $script:AppDir = Split-Path -Parent $PSCommandPath
} else {
    $script:AppDir = (Get-Location).Path
}

$script:ConfigPath = Join-Path $script:AppDir 'config.json'
$script:BinDir = Join-Path $script:AppDir 'bin'
$script:LogRoot = Join-Path $env:TEMP 'aria2-downloader'
$script:Config = $null
$script:Ui = @{}

# ================================================================ 配置

function Get-DefaultConfig {
    $downloads = Join-Path $env:USERPROFILE 'Downloads'
    if (-not (Test-Path -LiteralPath $downloads)) { $downloads = $env:USERPROFILE }
    return [pscustomobject]@{
        saveDir            = $downloads
        aria2cPath         = ''
        connections        = 8
        browserUA          = $true
        openFolderWhenDone = $false
        extraArgs          = ''
    }
}

function Read-Config {
    $config = Get-DefaultConfig
    if (-not (Test-Path -LiteralPath $script:ConfigPath)) { return $config }
    try {
        $json = [System.IO.File]::ReadAllText($script:ConfigPath, [System.Text.Encoding]::UTF8)
        $saved = $json | ConvertFrom-Json
        foreach ($name in @('saveDir', 'aria2cPath', 'connections', 'browserUA', 'openFolderWhenDone', 'extraArgs')) {
            if ($saved.PSObject.Properties.Name -contains $name) {
                $value = $saved.$name
                if ($null -ne $value) { $config.$name = $value }
            }
        }
    } catch {
        # 配置坏了就用默认值，不影响启动。
    }
    return $config
}

function Save-Config {
    param($Config)
    if (-not $Config) { return }
    try {
        $json = $Config | ConvertTo-Json -Depth 4
        [System.IO.File]::WriteAllText($script:ConfigPath, $json, (New-Object System.Text.UTF8Encoding($false)))
    } catch {
    }
}

function Resolve-Aria2Path {
    $candidates = New-Object System.Collections.Generic.List[string]
    if ($script:Config -and $script:Config.aria2cPath) {
        [void]$candidates.Add([string]$script:Config.aria2cPath)
    }
    [void]$candidates.Add((Join-Path $script:BinDir 'aria2c.exe'))

    $command = Get-Command 'aria2c.exe' -ErrorAction SilentlyContinue
    if ($command) { [void]$candidates.Add([string]$command.Source) }

    if ($env:LOCALAPPDATA) { [void]$candidates.Add((Join-Path $env:LOCALAPPDATA 'aria2\aria2c.exe')) }
    if ($env:ProgramFiles) { [void]$candidates.Add((Join-Path $env:ProgramFiles 'aria2\aria2c.exe')) }
    $programFilesX86 = ${env:ProgramFiles(x86)}
    if ($programFilesX86) { [void]$candidates.Add((Join-Path $programFilesX86 'aria2\aria2c.exe')) }
    [void]$candidates.Add('C:\aria2\aria2c.exe')

    foreach ($candidate in $candidates) {
        if (-not $candidate) { continue }
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            return (Resolve-Path -LiteralPath $candidate).Path
        }
    }
    return ''
}

function Test-Aria2Executable {
    param([string]$Path)
    if ([string]::IsNullOrWhiteSpace($Path)) { return $false }
    $clean = $Path.Trim().Trim('"')
    if ([string]::IsNullOrWhiteSpace($clean)) { return $false }
    return (Test-Path -LiteralPath $clean -PathType Leaf)
}

# ================================================================ 文本处理

function Find-Links {
    param([string]$Text)
    $valid = New-Object System.Collections.Generic.List[string]
    $invalid = New-Object System.Collections.Generic.List[string]
    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    if (-not $Text) { return @{ Valid = $valid; Invalid = $invalid } }

    foreach ($line in ($Text -split "`r?`n")) {
        foreach ($token in ($line -split '\s+')) {
            $link = $token.Trim()
            if (-not $link) { continue }
            if ($link.StartsWith('#')) { break }
            $link = $link.Trim('"').Trim("'").Trim('<').Trim('>').Trim()
            if (-not $link) { continue }
            if ($link -match '^(?i)(https?|ftp|sftp)://' -or $link -match '^(?i)magnet:\?') {
                if ($seen.Add($link)) { [void]$valid.Add($link) }
            } else {
                [void]$invalid.Add($link)
            }
        }
    }
    return @{ Valid = $valid; Invalid = $invalid }
}

function Normalize-SaveDirectory {
    param([string]$Text)
    $path = $Text.Trim().Trim('"')
    if ([string]::IsNullOrWhiteSpace($path)) { return '' }
    $path = [System.Environment]::ExpandEnvironmentVariables($path)
    if (-not [System.IO.Path]::IsPathRooted($path)) {
        $path = Join-Path $env:USERPROFILE $path
    }
    try { $path = [System.IO.Path]::GetFullPath($path) } catch { }
    $path = $path.TrimEnd('\')
    if ($path -match '^[A-Za-z]:$') { $path += '\' }
    return $path
}

function Test-OutName {
    param([string]$Name)
    if ([string]::IsNullOrWhiteSpace($Name)) { return $false }
    if ($Name -match '[\\/:*?"<>|]') { return $false }
    if ($Name -match '[\x00-\x1f]') { return $false }
    if ($Name -match '[. ]$') { return $false }
    if ($Name -eq '.' -or $Name -eq '..') { return $false }
    return $true
}

function Quote-CommandArgument {
    param([string]$Value)
    if ([string]::IsNullOrEmpty($Value)) { return '""' }
    if ($Value -notmatch '[\s"]') { return $Value }
    $escaped = $Value -replace '(\\*)"', '$1$1\"'
    $escaped = $escaped -replace '(\\+)$', '$1$1'
    return '"' + $escaped + '"'
}

function Split-Arguments {
    param([string]$Text)
    $list = New-Object System.Collections.ArrayList
    if ([string]::IsNullOrWhiteSpace($Text)) { return @() }

    $builder = New-Object System.Text.StringBuilder
    $inQuotes = $false
    $hasToken = $false

    foreach ($character in $Text.ToCharArray()) {
        if ($character -eq '"') {
            $inQuotes = -not $inQuotes
            $hasToken = $true
            continue
        }
        if (-not $inQuotes -and ($character -eq ' ' -or $character -eq "`t")) {
            if ($hasToken) {
                [void]$list.Add($builder.ToString())
                [void]$builder.Clear()
                $hasToken = $false
            }
            continue
        }
        [void]$builder.Append($character)
        $hasToken = $true
    }
    if ($hasToken) { [void]$list.Add($builder.ToString()) }
    return $list.ToArray()
}

# ================================================================ 拼 aria2 参数

function New-Aria2ArgumentLine {
    param(
        [string[]]$Links,
        [string]$SaveDir,
        [string]$OutName,
        [int]$Connections,
        [bool]$UseBrowserUA,
        [string]$ExtraArgs
    )

    $argList = New-Object System.Collections.Generic.List[string]
    [void]$argList.Add("--dir=$SaveDir")
    [void]$argList.Add('--continue=true')
    [void]$argList.Add("--max-connection-per-server=$Connections")
    [void]$argList.Add("--split=$Connections")
    [void]$argList.Add('--min-split-size=1M')
    [void]$argList.Add('--file-allocation=none')
    [void]$argList.Add('--disk-cache=0')
    [void]$argList.Add('--auto-file-renaming=true')
    [void]$argList.Add('--console-log-level=notice')
    [void]$argList.Add('--summary-interval=0')
    [void]$argList.Add('--enable-color=false')
    [void]$argList.Add('--retry-wait=3')
    [void]$argList.Add('--max-tries=5')
    [void]$argList.Add('--connect-timeout=20')

    if ($UseBrowserUA) {
        [void]$argList.Add('--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36')
    }
    if ($OutName -and $Links.Count -eq 1) {
        [void]$argList.Add("--out=$OutName")
    }
    if ($ExtraArgs) {
        foreach ($extra in @(Split-Arguments $ExtraArgs)) {
            if ($extra) { [void]$argList.Add($extra) }
        }
    }
    foreach ($link in $Links) { [void]$argList.Add($link) }

    $quoted = New-Object System.Collections.Generic.List[string]
    foreach ($item in $argList) { [void]$quoted.Add((Quote-CommandArgument $item)) }
    return ($quoted -join ' ')
}

function Start-Aria2Process {
    param(
        [string]$Exe,
        [string]$ArgumentLine,
        [string]$SaveDir,
        [string]$LogDir
    )
    if (-not (Test-Path -LiteralPath $LogDir)) {
        New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
    }
    $stdout = Join-Path $LogDir 'stdout.log'
    $stderr = Join-Path $LogDir 'stderr.log'
    foreach ($file in @($stdout, $stderr)) {
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue }
    }

    $process = Start-Process -FilePath $Exe -ArgumentList $ArgumentLine -WorkingDirectory $SaveDir -RedirectStandardOutput $stdout -RedirectStandardError $stderr -WindowStyle Hidden -PassThru
    if (-not $process) { throw '无法创建 aria2c 进程。' }
    return @{ Process = $process; OutPath = $stdout; ErrPath = $stderr }
}

# ================================================================ 读 aria2 日志

function New-LogReaderState {
    param([string]$OutPath, [string]$ErrPath)
    return @{
        outPath  = $OutPath
        errPath  = $ErrPath
        outPos   = [long]0
        errPos   = [long]0
        outBytes = [byte[]]@()
        errBytes = [byte[]]@()
    }
}

function Read-NewLogText {
    param(
        [hashtable]$State,
        [switch]$Flush
    )
    if (-not $State) { return '' }
    $builder = New-Object System.Text.StringBuilder

    foreach ($prefix in @('out', 'err')) {
        $path = [string]$State[$prefix + 'Path']
        if (-not $path) { continue }
        if (-not (Test-Path -LiteralPath $path)) { continue }

        $positionKey = $prefix + 'Pos'
        $bytesKey = $prefix + 'Bytes'
        $stream = $null
        try {
            $stream = [System.IO.File]::Open($path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
            $length = $stream.Length
            if ($length -lt [long]$State[$positionKey]) {
                $State[$positionKey] = [long]0
                $State[$bytesKey] = [byte[]]@()
            }
            [void]$stream.Seek([long]$State[$positionKey], [System.IO.SeekOrigin]::Begin)

            $budget = 1048576
            $buffer = New-Object byte[] 65536
            while ($budget -gt 0) {
                $count = $stream.Read($buffer, 0, $buffer.Length)
                if ($count -le 0) { break }
                $budget -= $count
                $State[$positionKey] = [long]$State[$positionKey] + $count

                $oldBytes = [byte[]]$State[$bytesKey]
                if ($oldBytes.Length -eq 0) {
                    $State[$bytesKey] = [byte[]]$buffer[0..($count - 1)]
                } else {
                    $merged = New-Object byte[] ($oldBytes.Length + $count)
                    [System.Array]::Copy($oldBytes, $merged, $oldBytes.Length)
                    [System.Array]::Copy($buffer, 0, $merged, $oldBytes.Length, $count)
                    $State[$bytesKey] = $merged
                }
            }
        } catch {
        } finally {
            if ($stream) { $stream.Dispose() }
        }
    }

    foreach ($prefix in @('out', 'err')) {
        $bytesKey = $prefix + 'Bytes'
        $bytes = [byte[]]$State[$bytesKey]
        if (-not $bytes -or $bytes.Length -eq 0) { continue }

        if ($Flush) {
            $cut = $bytes.Length - 1
        } else {
            $lastLf = [System.Array]::LastIndexOf($bytes, [byte]10)
            $lastCr = [System.Array]::LastIndexOf($bytes, [byte]13)
            $cut = [Math]::Max($lastLf, $lastCr)
        }
        if ($cut -lt 0) { continue }

        [void]$builder.Append([System.Text.Encoding]::Default.GetString($bytes, 0, $cut + 1))
        $remaining = $bytes.Length - $cut - 1
        $rest = New-Object byte[] $remaining
        if ($remaining -gt 0) {
            [System.Array]::Copy($bytes, $cut + 1, $rest, 0, $remaining)
        }
        $State[$bytesKey] = $rest
    }
    return $builder.ToString()
}

function Remove-Ansi {
    param([string]$Text)
    if (-not $Text) { return '' }
    $escape = [string][char]27
    $pattern = $escape + '\[[0-9;?]*[A-Za-z]'
    return ($Text -replace $pattern, '')
}

function ConvertFrom-Aria2Readout {
    param([string]$Body)
    $result = @{ Percent = -1; Speed = ''; Eta = '' }
    if (-not $Body) { return $result }

    $match = [regex]::Match($Body, '\((?<pct>\d{1,3})%\)')
    if ($match.Success) {
        $percent = [int]$match.Groups['pct'].Value
        if ($percent -ge 0 -and $percent -le 100) { $result.Percent = $percent }
    }
    $match = [regex]::Match($Body, 'DL:(?<speed>[0-9.]+[KMGTP]?i?B)')
    if ($match.Success) { $result.Speed = $match.Groups['speed'].Value }
    $match = [regex]::Match($Body, 'ETA:(?<eta>[0-9hms]+)')
    if ($match.Success) { $result.Eta = $match.Groups['eta'].Value }
    return $result
}

function Get-ExitDescription {
    param([int]$Code)
    switch ($Code) {
        0 { return '下载完成' }
        1 { return '发生错误' }
        2 { return '超时' }
        3 { return '资源不存在（404）' }
        4 { return '未找到可用文件' }
        5 { return '下载速度过慢' }
        6 { return '网络问题' }
        7 { return '有文件没有下载完' }
        8 { return '服务器不支持断点续传' }
        9 { return '磁盘空间不足' }
        10 { return '分片长度不匹配' }
        11 { return '重复下载' }
        12 { return '重复任务' }
        13 { return '文件已存在' }
        14 { return '文件重命名失败' }
        15 { return '无法打开已有文件' }
        16 { return '无法创建新文件' }
        17 { return '文件系统错误' }
        18 { return '无法创建目录' }
        19 { return '域名解析失败' }
        20 { return 'Metalink 解析失败' }
        21 { return 'FTP 命令失败' }
        22 { return 'HTTP 响应头异常' }
        23 { return '重定向次数过多' }
        24 { return 'HTTP 认证失败' }
        25 { return 'Bencode 解析失败' }
        26 { return '种子文件损坏' }
        27 { return '磁力链接无效' }
        28 { return '参数错误' }
        29 { return '服务器不支持分段请求' }
        30 { return 'JSON-RPC 错误' }
        31 { return '保留错误' }
        32 { return '校验和失败' }
        default { return "未知错误（退出码 $Code）" }
    }
}

# ================================================================ 界面辅助

function New-UiFont {
    param(
        [single]$Size,
        [string]$Family = 'Microsoft YaHei UI',
        $Style = 'Regular'
    )
    $fontStyle = [System.Drawing.FontStyle]::Regular
    try { $fontStyle = [System.Drawing.FontStyle]$Style } catch { }
    foreach ($name in @($Family, 'Microsoft YaHei', 'Segoe UI', 'Tahoma')) {
        try {
            return (New-Object System.Drawing.Font -ArgumentList $name, $Size, $fontStyle)
        } catch {
        }
    }
    return (New-Object System.Drawing.Font -ArgumentList 'Arial', $Size, $fontStyle)
}

function Enable-DpiAwareness {
    try {
        Add-Type -Namespace Aria2Downloader -Name NativeMethods -MemberDefinition @'
[DllImport("user32.dll")]
public static extern bool SetProcessDPIAware();
'@ -ErrorAction Stop
    } catch {
    }
    try { [void][Aria2Downloader.NativeMethods]::SetProcessDPIAware() } catch { }
}

function Set-Bounds {
    param($Control, [int]$X, [int]$Y, [int]$Width, [int]$Height)
    $Control.Location = New-Object System.Drawing.Point -ArgumentList $X, $Y
    $Control.Size = New-Object System.Drawing.Size -ArgumentList $Width, $Height
}

function Show-UiMessage {
    param([string]$Message, [string]$Icon = 'Information')
    $iconValue = [System.Windows.Forms.MessageBoxIcon]::Information
    try { $iconValue = [System.Windows.Forms.MessageBoxIcon]$Icon } catch { }
    $owner = $null
    if ($script:Ui -and $script:Ui.Form) { $owner = $script:Ui.Form }
    if ($owner) {
        [void][System.Windows.Forms.MessageBox]::Show($owner, $Message, 'aria2 下载器', [System.Windows.Forms.MessageBoxButtons]::OK, $iconValue)
    } else {
        [void][System.Windows.Forms.MessageBox]::Show($Message, 'aria2 下载器', [System.Windows.Forms.MessageBoxButtons]::OK, $iconValue)
    }
}

function Append-LogLine {
    param([string]$Line)
    $ui = $script:Ui
    if (-not $ui -or -not $ui.LogBox) {
        Write-Host $Line
        return
    }
    if ($ui.LogBox.TextLength -gt 400000) {
        $ui.LogBox.Text = $ui.LogBox.Text.Substring(200000)
    }
    $ui.LogBox.AppendText($Line + "`r`n")
    $ui.LogBox.SelectionStart = $ui.LogBox.TextLength
    $ui.LogBox.ScrollToCaret()
}

function Add-Log {
    param([string]$Message)
    Append-LogLine ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $Message)
}

function Update-ProgressUi {
    param([string]$Body)
    $ui = $script:Ui
    if (-not $ui -or -not $ui.Progress) { return }
    $info = ConvertFrom-Aria2Readout $Body
    if ($info.Percent -ge 0) {
        if ($info.Percent -ne $ui.LastPercent) {
            $ui.Progress.Value = $info.Percent
            $ui.LastPercent = $info.Percent
        }
        $parts = @()
        $parts += ("{0}%" -f $info.Percent)
        if ($info.Speed) { $parts += ("速度 {0}/s" -f $info.Speed) }
        if ($info.Eta) { $parts += ("剩余 {0}" -f $info.Eta) }
        $ui.StatusLabel.Text = ($parts -join '  ·  ')
    } else {
        $ui.StatusLabel.Text = '正在连接…'
    }
}

function Handle-LogSegment {
    param([string]$Segment)
    if (-not $Segment) { return }
    $line = Remove-Ansi $Segment.Trim()
    if (-not $line) { return }

    $readout = [regex]::Match($line, '^\[#(?<gid>[0-9a-fA-F]+)\s+(?<body>[^\]]*)\]$')
    if ($readout.Success) {
        Update-ProgressUi $readout.Groups['body'].Value
        return
    }
    if ($line.Length -gt 400) { $line = $line.Substring(0, 400) + ' …' }
    Append-LogLine $line
}

function Process-LogText {
    param([string]$Text)
    if (-not $Text) { return }
    foreach ($segment in [regex]::Split($Text, "[\r\n]+")) {
        Handle-LogSegment $segment
    }
}

# ================================================================ 下载流程

function Update-DownloadState {
    $ui = $script:Ui
    if (-not $ui -or -not $ui.Running) { return }
    if (-not $ui.LogReader) { return }

    Process-LogText (Read-NewLogText -State $ui.LogReader)

    $process = $ui.Process
    if (-not $process) { return }
    try {
        $process.Refresh()
        if ($process.HasExited) {
            Process-LogText (Read-NewLogText -State $ui.LogReader -Flush)
            Complete-Download ([int]$process.ExitCode)
        }
    } catch {
        Add-Log ("读取下载状态失败：" + $_.Exception.Message)
    }
}

function Complete-Download {
    param([int]$Code)
    $ui = $script:Ui
    if (-not $ui.Running) { return }

    $ui.Running = $false
    $ui.Process = $null
    $ui.StartBtn.Enabled = $true
    $ui.StopBtn.Enabled = $false
    $wasStopped = [bool]$ui.StopRequested
    $ui.StopRequested = $false

    if ($wasStopped) {
        Add-Log '已停止下载（已下载的部分会保留，下次用相同链接可以续传）'
        $ui.StatusLabel.Text = '已停止'
    } elseif ($Code -eq 0) {
        Add-Log '全部下载完成'
        $ui.Progress.Value = 100
        $ui.StatusLabel.Text = '全部完成'
    } else {
        $description = Get-ExitDescription $Code
        Add-Log ("下载结束，退出码 {0}：{1}" -f $Code, $description)
        $ui.StatusLabel.Text = ("已结束：" + $description)
    }

    $saveDir = [string]$ui.DownloadDir
    if (-not $saveDir) { $saveDir = Normalize-SaveDirectory $ui.SaveBox.Text }
    if ($ui.OpenFolderCheck.Checked -and $saveDir -and (Test-Path -LiteralPath $saveDir)) {
        try { Start-Process -FilePath 'explorer.exe' -ArgumentList ('"{0}"' -f $saveDir) } catch { }
    }

    if ($wasStopped) { return }
    if ($Code -eq 0) {
        [void][System.Windows.Forms.MessageBox]::Show($ui.Form, '下载完成。', 'aria2 下载器', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Information)
    } else {
        $message = "下载结束，但出现了问题：`r`n`r`n{0}（退出码 {1}）`r`n`r`n详细信息请查看窗口里的日志。" -f (Get-ExitDescription $Code), $Code
        [void][System.Windows.Forms.MessageBox]::Show($ui.Form, $message, 'aria2 下载器', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Warning)
    }
}

function Stop-Download {
    $ui = $script:Ui
    if (-not $ui.Running -or -not $ui.Process) { return }
    $answer = [System.Windows.Forms.MessageBox]::Show($ui.Form, "要停止当前下载吗？`r`n`r`n已下载的部分会保留，下次用相同链接可以继续。", '停止下载', [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question)
    if ($answer -ne [System.Windows.Forms.DialogResult]::Yes) { return }

    $ui.StopRequested = $true
    $ui.StatusLabel.Text = '正在停止…'
    Add-Log '用户请求停止下载'
    try {
        Stop-Process -Id $ui.Process.Id -Force -ErrorAction Stop
    } catch {
        Add-Log ("停止失败：" + $_.Exception.Message)
    }
}

function Start-Download {
    $ui = $script:Ui
    if ($ui.Running) { return }

    $exe = $ui.AriaBox.Text.Trim().Trim('"')
    if (-not (Test-Aria2Executable $exe)) {
        $answer = [System.Windows.Forms.MessageBox]::Show($ui.Form, "没有找到 aria2c.exe。`r`n`r`n要现在从 GitHub 下载官方 Windows 版吗？", '缺少 aria2c', [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question)
        if ($answer -ne [System.Windows.Forms.DialogResult]::Yes) { return }
        $exe = Install-Aria2c
        if (-not $exe) { return }
        $ui.AriaBox.Text = $exe
    }

    $linkInfo = Find-Links $ui.LinksBox.Text
    $links = @($linkInfo.Valid)
    $invalid = @($linkInfo.Invalid)
    if ($links.Count -eq 0) {
        Show-UiMessage '请先粘贴至少一个下载链接（每行一个）。' 'Warning'
        $ui.LinksBox.Focus()
        return
    }
    if ($invalid.Count -gt 0) {
        $sample = ($invalid | Select-Object -First 6) -join "`r`n"
        if ($invalid.Count -gt 6) { $sample += "`r`n……" }
        Show-UiMessage ("下面这些内容不是有效的链接，请删除或改正后再开始：`r`n`r`n" + $sample) 'Warning'
        return
    }

    $saveDir = Normalize-SaveDirectory $ui.SaveBox.Text
    if (-not $saveDir) {
        Show-UiMessage '请填写保存位置。' 'Warning'
        $ui.SaveBox.Focus()
        return
    }
    if (Test-Path -LiteralPath $saveDir -PathType Leaf) {
        Show-UiMessage '「保存到」填的是一个文件，请改成一个文件夹。' 'Warning'
        $ui.SaveBox.Focus()
        return
    }
    if (-not (Test-Path -LiteralPath $saveDir)) {
        $answer = [System.Windows.Forms.MessageBox]::Show($ui.Form, "保存目录不存在：`r`n$saveDir`r`n`r`n要创建它吗？", '创建目录', [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question)
        if ($answer -ne [System.Windows.Forms.DialogResult]::Yes) { return }
        try {
            New-Item -ItemType Directory -Path $saveDir -Force -ErrorAction Stop | Out-Null
        } catch {
            Show-UiMessage ("创建目录失败：`r`n" + $_.Exception.Message) 'Error'
            return
        }
    }
    $ui.SaveBox.Text = $saveDir

    $outName = $ui.NameBox.Text.Trim()
    if ($outName) {
        if ($links.Count -gt 1) {
            Show-UiMessage '一次下载多个链接时不能指定统一文件名，已忽略「文件名」。' 'Information'
            $outName = ''
        } elseif (-not (Test-OutName $outName)) {
            Show-UiMessage '文件名里不能包含 \ / : * ? " < > | 这些字符。' 'Warning'
            $ui.NameBox.Focus()
            return
        }
    }

    $connections = 8
    try { $connections = [int]$ui.ConnBox.Value } catch { }
    if ($connections -lt 1) { $connections = 1 }
    if ($connections -gt 16) { $connections = 16 }

    $argumentLine = New-Aria2ArgumentLine -Links $links -SaveDir $saveDir -OutName $outName -Connections $connections -UseBrowserUA $ui.UaCheck.Checked -ExtraArgs $ui.ExtraBox.Text
    $logDir = Join-Path $script:LogRoot ((Get-Date -Format 'yyyyMMdd-HHmmss') + '_' + [guid]::NewGuid().ToString('N').Substring(0, 6))

    Add-Log ("开始下载 {0} 个链接" -f $links.Count)
    Add-Log ("保存到：{0}" -f $saveDir)

    try {
        $session = Start-Aria2Process -Exe $exe -ArgumentLine $argumentLine -SaveDir $saveDir -LogDir $logDir
    } catch {
        Add-Log ("启动 aria2c 失败：" + $_.Exception.Message)
        Show-UiMessage ("启动 aria2c 失败：`r`n" + $_.Exception.Message) 'Error'
        return
    }

    $ui.Process = $session.Process
    $ui.LogReader = New-LogReaderState $session.OutPath $session.ErrPath
    $ui.DownloadDir = $saveDir
    $ui.Running = $true
    $ui.StopRequested = $false
    $ui.LastPercent = -1
    $ui.Progress.Value = 0
    $ui.StatusLabel.Text = '正在连接…'
    $ui.StartBtn.Enabled = $false
    $ui.StopBtn.Enabled = $true
    Save-UiConfig
}

function Install-Aria2c {
    $ui = $script:Ui
    $oldCursor = $null
    $oldProgress = $ProgressPreference
    if ($ui.Form) {
        $oldCursor = $ui.Form.Cursor
        $ui.Form.Cursor = [System.Windows.Forms.Cursors]::WaitCursor
    }
    $ProgressPreference = 'SilentlyContinue'
    try {
        if ($ui.StatusLabel) { $ui.StatusLabel.Text = '正在下载 aria2c…' }
        if ($ui.Form) { [System.Windows.Forms.Application]::DoEvents() }
        Add-Log '正在从 GitHub 下载 aria2c…'

        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/aria2/aria2/releases/latest' -Headers @{ 'User-Agent' = 'aria2-downloader-gui' } -TimeoutSec 30
        $asset = $release.assets | Where-Object { $_.name -match 'win-64bit.*\.zip$' } | Select-Object -First 1
        if (-not $asset) { throw '官方发布里没有找到 Windows 64 位压缩包。' }

        $zipPath = Join-Path $env:TEMP ('aria2-' + $asset.name)
        Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zipPath -UseBasicParsing -TimeoutSec 300

        $extractDir = Join-Path $env:TEMP ('aria2-extract-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
        if (Test-Path -LiteralPath $extractDir) { Remove-Item -LiteralPath $extractDir -Recurse -Force }
        Expand-Archive -LiteralPath $zipPath -DestinationPath $extractDir -Force

        $found = Get-ChildItem -LiteralPath $extractDir -Recurse -Filter 'aria2c.exe' | Select-Object -First 1
        if (-not $found) { throw '下载的压缩包里没有 aria2c.exe。' }

        if (-not (Test-Path -LiteralPath $script:BinDir)) {
            New-Item -ItemType Directory -Path $script:BinDir -Force | Out-Null
        }
        $target = Join-Path $script:BinDir 'aria2c.exe'
        Copy-Item -LiteralPath $found.FullName -Destination $target -Force
        Add-Log ("aria2c 已就绪：" + $target)
        if ($ui.StatusLabel) { $ui.StatusLabel.Text = 'aria2c 已就绪' }
        return $target
    } catch {
        Add-Log ("自动下载 aria2c 失败：" + $_.Exception.Message)
        Show-UiMessage ("自动下载 aria2c 失败：`r`n" + $_.Exception.Message + "`r`n`r`n也可以手动下载后，把 aria2c.exe 放到：`r`n" + $script:BinDir) 'Error'
        if ($ui.StatusLabel) { $ui.StatusLabel.Text = '就绪' }
        return ''
    } finally {
        $ProgressPreference = $oldProgress
        if ($ui.Form -and $oldCursor) { $ui.Form.Cursor = $oldCursor }
    }
}

function Save-UiConfig {
    $ui = $script:Ui
    if (-not $ui -or -not $ui.SaveBox) { return }
    if (-not $script:Config) { $script:Config = Get-DefaultConfig }
    try {
        $saveDir = Normalize-SaveDirectory $ui.SaveBox.Text
        if ($saveDir) { $script:Config.saveDir = $saveDir }
        $script:Config.aria2cPath = $ui.AriaBox.Text.Trim()
        $script:Config.connections = [int]$ui.ConnBox.Value
        $script:Config.browserUA = [bool]$ui.UaCheck.Checked
        $script:Config.openFolderWhenDone = [bool]$ui.OpenFolderCheck.Checked
        $script:Config.extraArgs = [string]$ui.ExtraBox.Text
        Save-Config $script:Config
    } catch {
    }
}

# ================================================================ 主窗口

function Remove-OldLogs {
    try {
        if (-not (Test-Path -LiteralPath $script:LogRoot)) { return }
        $cutoff = (Get-Date).AddDays(-7)
        Get-ChildItem -LiteralPath $script:LogRoot -Directory -ErrorAction SilentlyContinue |
            Where-Object { $_.LastWriteTime -lt $cutoff } |
            Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    } catch {
    }
}

function Start-Gui {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    try { [System.Windows.Forms.Application]::EnableVisualStyles() } catch { }
    Enable-DpiAwareness

    $script:Ui = @{}
    $script:Config = Read-Config
    $defaultConfig = Get-DefaultConfig
    Remove-OldLogs

    $form = New-Object System.Windows.Forms.Form
    $form.Text = 'aria2 下载器'
    $form.StartPosition = 'CenterScreen'
    $form.ClientSize = New-Object System.Drawing.Size -ArgumentList 780, 640
    $form.MinimumSize = New-Object System.Drawing.Size -ArgumentList 720, 560
    $form.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::Dpi
    $form.AutoScaleDimensions = New-Object System.Drawing.SizeF -ArgumentList 96, 96
    $form.Font = New-UiFont 9
    $form.BackColor = [System.Drawing.Color]::FromArgb(247, 248, 250)
    $form.MaximizeBox = $true

    # ---- 下载链接 -------------------------------------------------
    $lblLinks = New-Object System.Windows.Forms.Label
    $lblLinks.Text = '下载链接（每行一个，支持 http / https / ftp / magnet）'
    $lblLinks.AutoSize = $true
    $lblLinks.Location = New-Object System.Drawing.Point -ArgumentList 14, 14

    $btnPaste = New-Object System.Windows.Forms.Button
    $btnPaste.Name = 'pasteButton'
    $btnPaste.Text = '从剪贴板粘贴'
    $btnPaste.TabStop = $false
    Set-Bounds $btnPaste 648 8 118 28
    $btnPaste.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Right'

    $txtLinks = New-Object System.Windows.Forms.TextBox
    $txtLinks.Name = 'linksBox'
    $txtLinks.Multiline = $true
    $txtLinks.AcceptsReturn = $true
    $txtLinks.WordWrap = $false
    $txtLinks.ScrollBars = [System.Windows.Forms.ScrollBars]::Vertical
    $txtLinks.Font = New-UiFont 9.5 'Consolas'
    Set-Bounds $txtLinks 14 38 752 96
    $txtLinks.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Left, Right'

    # ---- 保存位置 -------------------------------------------------
    $lblSave = New-Object System.Windows.Forms.Label
    $lblSave.Text = '保存到'
    $lblSave.AutoSize = $true
    $lblSave.Location = New-Object System.Drawing.Point -ArgumentList 14, 147

    $txtSave = New-Object System.Windows.Forms.TextBox
    $txtSave.Name = 'saveBox'
    Set-Bounds $txtSave 82 143 566 28
    $txtSave.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Left, Right'

    $btnSaveBrowse = New-Object System.Windows.Forms.Button
    $btnSaveBrowse.Name = 'saveBrowseButton'
    $btnSaveBrowse.Text = '浏览…'
    Set-Bounds $btnSaveBrowse 656 143 110 28
    $btnSaveBrowse.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Right'

    # ---- aria2c 路径 ----------------------------------------------
    $lblAria = New-Object System.Windows.Forms.Label
    $lblAria.Text = 'aria2c'
    $lblAria.AutoSize = $true
    $lblAria.Location = New-Object System.Drawing.Point -ArgumentList 14, 183

    $txtAria = New-Object System.Windows.Forms.TextBox
    $txtAria.Name = 'ariaBox'
    Set-Bounds $txtAria 82 179 566 28
    $txtAria.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Left, Right'

    $btnAriaBrowse = New-Object System.Windows.Forms.Button
    $btnAriaBrowse.Name = 'ariaBrowseButton'
    $btnAriaBrowse.Text = '浏览…'
    Set-Bounds $btnAriaBrowse 656 179 110 28
    $btnAriaBrowse.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Right'

    # ---- 选项 -----------------------------------------------------
    $lblConn = New-Object System.Windows.Forms.Label
    $lblConn.Text = '连接数'
    $lblConn.AutoSize = $true
    $lblConn.Location = New-Object System.Drawing.Point -ArgumentList 14, 219

    $numConn = New-Object System.Windows.Forms.NumericUpDown
    $numConn.Name = 'connBox'
    $numConn.Minimum = 1
    $numConn.Maximum = 16
    $numConn.Value = 8
    Set-Bounds $numConn 66 215 62 28

    $chkUA = New-Object System.Windows.Forms.CheckBox
    $chkUA.Name = 'uaCheck'
    $chkUA.Text = '模拟浏览器 UA'
    $chkUA.AutoSize = $true
    $chkUA.Location = New-Object System.Drawing.Point -ArgumentList 148, 218
    $chkUA.Checked = $true

    $chkOpen = New-Object System.Windows.Forms.CheckBox
    $chkOpen.Name = 'openCheck'
    $chkOpen.Text = '下载完成后打开文件夹'
    $chkOpen.AutoSize = $true
    $chkOpen.Location = New-Object System.Drawing.Point -ArgumentList 352, 218

    # ---- 文件名 / 额外参数 -----------------------------------------
    $lblName = New-Object System.Windows.Forms.Label
    $lblName.Text = '文件名'
    $lblName.AutoSize = $true
    $lblName.Location = New-Object System.Drawing.Point -ArgumentList 14, 255

    $txtName = New-Object System.Windows.Forms.TextBox
    $txtName.Name = 'nameBox'
    Set-Bounds $txtName 82 251 480 28
    $txtName.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Left, Right'

    $lblNameHint = New-Object System.Windows.Forms.Label
    $lblNameHint.Text = '可选 · 单个链接时给文件改名'
    $lblNameHint.AutoSize = $false
    $lblNameHint.AutoEllipsis = $true
    $lblNameHint.TextAlign = [System.Drawing.ContentAlignment]::MiddleLeft
    $lblNameHint.Font = New-UiFont 8
    $lblNameHint.ForeColor = [System.Drawing.Color]::FromArgb(120, 120, 120)
    Set-Bounds $lblNameHint 572 251 194 28
    $lblNameHint.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Right'

    $lblExtra = New-Object System.Windows.Forms.Label
    $lblExtra.Text = '额外参数'
    $lblExtra.AutoSize = $true
    $lblExtra.Location = New-Object System.Drawing.Point -ArgumentList 14, 291

    $txtExtra = New-Object System.Windows.Forms.TextBox
    $txtExtra.Name = 'extraBox'
    Set-Bounds $txtExtra 82 287 480 28
    $txtExtra.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Left, Right'

    $lblExtraHint = New-Object System.Windows.Forms.Label
    $lblExtraHint.Text = '可选 · 如代理、Cookie、限速'
    $lblExtraHint.AutoSize = $false
    $lblExtraHint.AutoEllipsis = $true
    $lblExtraHint.TextAlign = [System.Drawing.ContentAlignment]::MiddleLeft
    $lblExtraHint.Font = New-UiFont 8
    $lblExtraHint.ForeColor = [System.Drawing.Color]::FromArgb(120, 120, 120)
    Set-Bounds $lblExtraHint 572 287 194 28
    $lblExtraHint.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Right'

    # ---- 按钮 -----------------------------------------------------
    $btnStart = New-Object System.Windows.Forms.Button
    $btnStart.Name = 'startButton'
    $btnStart.Text = '开始下载'
    $btnStart.Font = New-UiFont 9.5 'Microsoft YaHei UI' 'Bold'
    Set-Bounds $btnStart 14 327 120 38

    $btnStop = New-Object System.Windows.Forms.Button
    $btnStop.Name = 'stopButton'
    $btnStop.Text = '停止'
    $btnStop.Enabled = $false
    Set-Bounds $btnStop 142 327 92 38

    $btnOpen = New-Object System.Windows.Forms.Button
    $btnOpen.Name = 'openButton'
    $btnOpen.Text = '打开目录'
    Set-Bounds $btnOpen 242 327 104 38

    $btnClear = New-Object System.Windows.Forms.Button
    $btnClear.Name = 'clearButton'
    $btnClear.Text = '清空日志'
    Set-Bounds $btnClear 354 327 100 38

    # ---- 进度 / 状态 ----------------------------------------------
    $bar = New-Object System.Windows.Forms.ProgressBar
    $bar.Name = 'progressBar'
    $bar.Minimum = 0
    $bar.Maximum = 100
    $bar.Value = 0
    $bar.Style = [System.Windows.Forms.ProgressBarStyle]::Continuous
    Set-Bounds $bar 14 377 752 10
    $bar.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Left, Right'

    $lblStatus = New-Object System.Windows.Forms.Label
    $lblStatus.Name = 'statusLabel'
    $lblStatus.Text = '就绪'
    $lblStatus.AutoEllipsis = $true
    $lblStatus.ForeColor = [System.Drawing.Color]::DimGray
    Set-Bounds $lblStatus 14 391 752 20
    $lblStatus.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Left, Right'

    # ---- 日志 -----------------------------------------------------
    $lblLog = New-Object System.Windows.Forms.Label
    $lblLog.Text = '日志'
    $lblLog.AutoSize = $true
    $lblLog.Location = New-Object System.Drawing.Point -ArgumentList 14, 417

    $txtLog = New-Object System.Windows.Forms.TextBox
    $txtLog.Name = 'logBox'
    $txtLog.Multiline = $true
    $txtLog.ReadOnly = $true
    $txtLog.ScrollBars = [System.Windows.Forms.ScrollBars]::Vertical
    $txtLog.WordWrap = $true
    $txtLog.BackColor = [System.Drawing.Color]::FromArgb(252, 252, 253)
    $txtLog.Font = New-UiFont 9 'Microsoft YaHei UI'
    Set-Bounds $txtLog 14 437 752 189
    $txtLog.Anchor = [System.Windows.Forms.AnchorStyles]'Top, Bottom, Left, Right'

    $form.Controls.AddRange([System.Windows.Forms.Control[]]@(
        $lblLinks, $btnPaste, $txtLinks,
        $lblSave, $txtSave, $btnSaveBrowse,
        $lblAria, $txtAria, $btnAriaBrowse,
        $lblConn, $numConn, $chkUA, $chkOpen,
        $lblName, $txtName, $lblNameHint,
        $lblExtra, $txtExtra, $lblExtraHint,
        $btnStart, $btnStop, $btnOpen, $btnClear,
        $bar, $lblStatus,
        $lblLog, $txtLog
    ))

    # ---- Tab 顺序 ------------------------------------------------
    $txtLinks.TabIndex = 0
    $txtSave.TabIndex = 1
    $btnSaveBrowse.TabIndex = 2
    $txtAria.TabIndex = 3
    $btnAriaBrowse.TabIndex = 4
    $numConn.TabIndex = 5
    $chkUA.TabIndex = 6
    $chkOpen.TabIndex = 7
    $txtName.TabIndex = 8
    $txtExtra.TabIndex = 9
    $btnStart.TabIndex = 10
    $btnStop.TabIndex = 11
    $btnOpen.TabIndex = 12
    $btnClear.TabIndex = 13
    $txtLog.TabIndex = 14

    # ---- 提示文字 ------------------------------------------------
    $toolTip = New-Object System.Windows.Forms.ToolTip
    $toolTip.SetToolTip($btnPaste, '把剪贴板里的链接粘贴到上面的输入框')
    $toolTip.SetToolTip($numConn, '同时从一台服务器下载的连接数，1–16')
    $toolTip.SetToolTip($txtName, '可选。不填就使用链接里的文件名；一次下载多个链接时此框会被忽略。')
    $toolTip.SetToolTip($txtExtra, '可选。例如：--all-proxy=http://127.0.0.1:7890 或 --header="Referer: https://example.com"')

    $script:Ui = @{
        Form              = $form
        LinksBox          = $txtLinks
        PasteButton       = $btnPaste
        SaveBox           = $txtSave
        SaveBrowseButton  = $btnSaveBrowse
        AriaBox           = $txtAria
        AriaBrowseButton  = $btnAriaBrowse
        ConnBox           = $numConn
        UaCheck           = $chkUA
        OpenFolderCheck   = $chkOpen
        NameBox           = $txtName
        ExtraBox          = $txtExtra
        StartBtn          = $btnStart
        StopBtn           = $btnStop
        OpenBtn           = $btnOpen
        ClearBtn          = $btnClear
        Progress          = $bar
        StatusLabel       = $lblStatus
        LogBox            = $txtLog
        Timer             = $null
        Process           = $null
        LogReader         = $null
        DownloadDir       = ''
        Running           = $false
        StopRequested     = $false
        LastPercent       = -1
    }

    # ---- 初始值 --------------------------------------------------
    $saveDir = [string]$script:Config.saveDir
    if ([string]::IsNullOrWhiteSpace($saveDir)) { $saveDir = [string]$defaultConfig.saveDir }
    $txtSave.Text = $saveDir

    $connectionValue = 8
    try { $connectionValue = [int]$script:Config.connections } catch { }
    if ($connectionValue -lt 1 -or $connectionValue -gt 16) { $connectionValue = 8 }
    $numConn.Value = [decimal]$connectionValue

    $chkUA.Checked = [bool]$script:Config.browserUA
    $chkOpen.Checked = [bool]$script:Config.openFolderWhenDone
    $txtExtra.Text = [string]$script:Config.extraArgs

    $exe = Resolve-Aria2Path
    $txtAria.Text = $exe
    if ($exe) {
        $lblStatus.Text = '就绪：粘贴链接后点「开始下载」'
    } else {
        $lblStatus.Text = '未找到 aria2c，点「开始下载」时会提示自动下载'
    }

    # ---- 事件 ----------------------------------------------------
    $btnPaste.Add_Click({
        $text = ''
        try { $text = [System.Windows.Forms.Clipboard]::GetText() } catch { }
        if ([string]::IsNullOrWhiteSpace($text)) {
            Show-UiMessage '剪贴板里没有可粘贴的文本。' 'Information'
            return
        }
        $ui = $script:Ui
        if ($ui.LinksBox.TextLength -gt 0 -and -not $ui.LinksBox.Text.EndsWith("`n")) {
            $ui.LinksBox.AppendText("`r`n")
        }
        $ui.LinksBox.AppendText($text.Trim() + "`r`n")
        $ui.LinksBox.SelectionStart = $ui.LinksBox.TextLength
        $ui.LinksBox.ScrollToCaret()
    })

    $btnSaveBrowse.Add_Click({
        $ui = $script:Ui
        $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
        $dialog.Description = '选择下载文件保存到哪里'
        $dialog.ShowNewFolderButton = $true
        $current = Normalize-SaveDirectory $ui.SaveBox.Text
        if ($current -and (Test-Path -LiteralPath $current)) { $dialog.SelectedPath = $current }
        try {
            if ($dialog.ShowDialog($ui.Form) -eq [System.Windows.Forms.DialogResult]::OK) {
                $ui.SaveBox.Text = $dialog.SelectedPath
            }
        } finally {
            $dialog.Dispose()
        }
    })

    $btnAriaBrowse.Add_Click({
        $ui = $script:Ui
        $dialog = New-Object System.Windows.Forms.OpenFileDialog
        $dialog.Title = '选择 aria2c.exe'
        $dialog.Filter = 'aria2c.exe|aria2c.exe|所有可执行文件|*.exe'
        $dialog.CheckFileExists = $true
        $current = $ui.AriaBox.Text.Trim()
        if ($current -and (Test-Path -LiteralPath $current)) {
            $dialog.InitialDirectory = Split-Path -Parent $current
            $dialog.FileName = Split-Path -Leaf $current
        }
        try {
            if ($dialog.ShowDialog($ui.Form) -eq [System.Windows.Forms.DialogResult]::OK) {
                $ui.AriaBox.Text = $dialog.FileName
            }
        } finally {
            $dialog.Dispose()
        }
    })

    $btnStart.Add_Click({
        try {
            Start-Download
        } catch {
            Add-Log ("发生错误：" + $_.Exception.Message)
            Show-UiMessage ("发生错误：`r`n" + $_.Exception.Message) 'Error'
        }
    })

    $btnStop.Add_Click({
        try {
            Stop-Download
        } catch {
            Add-Log ("停止失败：" + $_.Exception.Message)
        }
    })

    $btnOpen.Add_Click({
        $ui = $script:Ui
        $dir = Normalize-SaveDirectory $ui.SaveBox.Text
        if ($dir -and (Test-Path -LiteralPath $dir)) {
            try { Start-Process -FilePath 'explorer.exe' -ArgumentList ('"{0}"' -f $dir) } catch { }
        } else {
            Show-UiMessage '保存目录还不存在，下载时才会创建。' 'Information'
        }
    })

    $btnClear.Add_Click({
        $script:Ui.LogBox.Clear()
    })

    $timer = New-Object System.Windows.Forms.Timer
    $timer.Interval = 350
    $timer.Add_Tick({
        try { Update-DownloadState } catch { }
    })
    $script:Ui.Timer = $timer
    $timer.Start()

    $form.Add_Shown({
        $ui = $script:Ui
        $ui.Form.MinimumSize = $ui.Form.Size
        $ui.LinksBox.Focus()
    })

    $form.Add_FormClosing({
        param($sender, $eventArgs)
        $ui = $script:Ui
        if ($ui.Running -and $ui.Process) {
            try {
                $answer = [System.Windows.Forms.MessageBox]::Show($ui.Form, "还在下载，确定要退出吗？`r`n`r`n已下载的部分会保留。", '退出', [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question)
                if ($answer -ne [System.Windows.Forms.DialogResult]::Yes) {
                    $eventArgs.Cancel = $true
                    return
                }
            } catch {
            }
            try { Stop-Process -Id $ui.Process.Id -Force -ErrorAction SilentlyContinue } catch { }
        }
        if ($ui.Timer) { $ui.Timer.Stop() }
        Save-UiConfig
    })

    Add-Log '就绪：粘贴链接 → 选择保存位置 → 点「开始下载」'
    if ($exe) {
        Add-Log ("aria2c：" + $exe)
    } else {
        Add-Log '未找到 aria2c.exe；点「开始下载」时会提示自动下载官方版本。'
    }

    try {
        [void]$form.ShowDialog()
    } finally {
        if ($timer) {
            $timer.Stop()
            $timer.Dispose()
        }
        $form.Dispose()
    }
}

# ================================================================ 自检

function Invoke-SelfTest {
    $script:TestFailures = New-Object System.Collections.Generic.List[string]
    $script:TestPasses = 0

    function Assert-That {
        param([string]$Name, [bool]$Condition, [string]$Detail = '')
        if ($Condition) {
            $script:TestPasses++
            Write-Host ("[PASS] " + $Name) -ForegroundColor Green
        } else {
            $script:TestFailures.Add($Name)
            Write-Host ("[FAIL] " + $Name + $(if ($Detail) { "  -> " + $Detail } else { '' })) -ForegroundColor Red
        }
    }

    $script:Config = Read-Config

    $quoted = Quote-CommandArgument 'C:\a b\c.txt'
    Assert-That '参数引用：含空格' ($quoted -eq '"C:\a b\c.txt"') $quoted

    $quoted = Quote-CommandArgument '--dir=C:\tmp'
    Assert-That '参数引用：无空格原样' ($quoted -eq '--dir=C:\tmp') $quoted

    $quoted = Quote-CommandArgument 'C:\dir\'
    Assert-That '参数引用：结尾反斜杠' ($quoted -eq 'C:\dir\') $quoted

    $quoted = Quote-CommandArgument 'a"b'
    Assert-That '参数引用：内嵌引号' ($quoted -eq '"a\"b"') $quoted

    $parts = @(Split-Arguments '--header="Referer: https://x" --dir="C:\a b" 1')
    Assert-That '拆分参数：数量' ($parts.Count -eq 3) ($parts -join '|')
    Assert-That '拆分参数：去引号' ($parts[0] -eq '--header=Referer: https://x') $parts[0]

    $linksText = "https://example.com/a.zip`nhttps://example.com/a.zip`nmagnet:?xt=urn:btih:abcdef`nbadlink`n# 注释"
    $found = Find-Links $linksText
    Assert-That '链接解析：去重后 2 个' (@($found.Valid).Count -eq 2) (@($found.Valid) -join ',')
    Assert-That '链接解析：无效 1 个' (@($found.Invalid).Count -eq 1) (@($found.Invalid) -join ',')

    $line = New-Aria2ArgumentLine -Links @('https://example.com/1.zip') -SaveDir 'C:\下载 目录' -OutName 'x.zip' -Connections 8 -UseBrowserUA $false -ExtraArgs '--all-proxy=http://127.0.0.1:7890'
    Assert-That 'aria2 参数：目录带引号' ($line -like '*"--dir=C:\下载 目录"*') $line
    Assert-That 'aria2 参数：文件名' ($line -like '*--out=x.zip*') $line
    Assert-That 'aria2 参数：额外参数' ($line -like '*--all-proxy=http://127.0.0.1:7890*') $line
    Assert-That 'aria2 参数：链接在最后' ($line.TrimEnd().EndsWith('https://example.com/1.zip')) $line
    Assert-That 'aria2 参数：无缓存' ($line -like '*--disk-cache=0*') $line

    $readout = ConvertFrom-Aria2Readout '16KiB/2.3MiB(11%) CN:1 DL:51KiB ETA:40s'
    Assert-That '进度解析：百分比' ($readout.Percent -eq 11) ([string]$readout.Percent)
    Assert-That '进度解析：速度' ($readout.Speed -eq '51KiB') $readout.Speed
    Assert-That '进度解析：剩余时间' ($readout.Eta -eq '40s') $readout.Eta
    $readout = ConvertFrom-Aria2Readout '0B/0B CN:1 DL:0B'
    Assert-That '进度解析：尚未开始' ($readout.Percent -eq -1) ([string]$readout.Percent)

    $normalized = Normalize-SaveDirectory '  %TEMP%\下载测试\  '
    $expectedDir = [System.IO.Path]::GetFullPath((Join-Path $env:TEMP '下载测试'))
    Assert-That '保存目录：展开环境变量' ($normalized -eq $expectedDir) $normalized
    Assert-That '保存目录：空值' ((Normalize-SaveDirectory '   ') -eq '')

    Assert-That '文件名：拒绝斜杠' (-not (Test-OutName 'a/b.zip'))
    Assert-That '文件名：拒绝结尾点或空格' (-not (Test-OutName 'a.zip. '))
    Assert-That '文件名：接受中文和空格' (Test-OutName '笔记 1.zip')

    Assert-That '退出码：0 是完成' ((Get-ExitDescription 0) -eq '下载完成')
    Assert-That '退出码：3 是 404' ((Get-ExitDescription 3) -match '不存在')

    $exe = Resolve-Aria2Path
    Assert-That '能找到 aria2c.exe' ([bool]$exe -and (Test-Path -LiteralPath $exe)) $exe

    $testDir = Join-Path $env:TEMP ('aria2-gui-selftest-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    try {
        New-Item -ItemType Directory -Path $testDir -Force | Out-Null
        $outLog = Join-Path $testDir 'a.log'
        $errLog = Join-Path $testDir 'b.log'
        [System.IO.File]::WriteAllText($outLog, "line1`r`nline2`r`n", [System.Text.Encoding]::Default)
        $state = New-LogReaderState $outLog $errLog

        $first = Read-NewLogText -State $state
        Assert-That '日志读取：读全' ($first -match 'line1' -and $first -match 'line2') $first

        $second = Read-NewLogText -State $state
        Assert-That '日志读取：不重复' ($second -eq '') ("'" + $second + "'")

        [System.IO.File]::AppendAllText($outLog, 'part', [System.Text.Encoding]::Default)
        $third = Read-NewLogText -State $state
        Assert-That '日志读取：半行先缓存' ($third -eq '') ("'" + $third + "'")

        [System.IO.File]::AppendAllText($outLog, "ial`r`n", [System.Text.Encoding]::Default)
        $fourth = Read-NewLogText -State $state
        Assert-That '日志读取：补全半行' ($fourth -match 'partial') ("'" + $fourth + "'")
    } finally {
        if (Test-Path -LiteralPath $testDir) { Remove-Item -LiteralPath $testDir -Recurse -Force -ErrorAction SilentlyContinue }
    }

    Write-Host ''
    Write-Host ("通过 {0} 项，失败 {1} 项。" -f $script:TestPasses, $script:TestFailures.Count)
    if ($script:TestFailures.Count -gt 0) {
        foreach ($failure in $script:TestFailures) { Write-Host ("  失败：" + $failure) -ForegroundColor Red }
        exit 1
    }
}

# ================================================================ 入口

if ($SelfTest) {
    Invoke-SelfTest
    return
}

try {
    Start-Gui
} catch {
    $details = "时间：" + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + "`r`n" + ($_ | Out-String) + "`r`n" + $_.ScriptStackTrace
    $logFile = Join-Path $script:AppDir 'error.log'
    try {
        [System.IO.File]::WriteAllText($logFile, $details, (New-Object System.Text.UTF8Encoding($true)))
    } catch {
    }
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [void][System.Windows.Forms.MessageBox]::Show("aria2 下载器启动失败：`r`n`r`n" + $_.Exception.Message + "`r`n`r`n详细信息已写入：`r`n" + $logFile, 'aria2 下载器', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error)
    } catch {
    }
}
