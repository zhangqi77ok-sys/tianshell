# 在隔离目录中按用户实际安装路径检查便携包，避免写入真实开始菜单。
param([string]$Zip = "$PSScriptRoot\..\dist\windows\TianShell-windows.zip")
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot "..\target\install-test-$([guid]::NewGuid())"
$stage = Join-Path $root 'extracted'
Expand-Archive -LiteralPath $Zip -DestinationPath $stage
$start = [Diagnostics.ProcessStartInfo]::new((Get-Process -Id $PID).Path)
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.Arguments = "-NoProfile -File `"$stage\install.ps1`""
$start.EnvironmentVariables['APPDATA'] = $root
$start.EnvironmentVariables['LOCALAPPDATA'] = $root
$child = [Diagnostics.Process]::Start($start)
$child.WaitForExit()
if ($child.ExitCode -ne 0) { throw '隔离安装失败，请检查便携包中的安装脚本。' }
foreach ($file in 'tianshell.exe', 'tianshell-mcp.exe', 'WebView2Loader.dll') {
    $installed = Join-Path $root "TianShell\$file"
    if (!(Test-Path $installed) -or (Get-FileHash $installed).Hash -ne (Get-FileHash "$stage\$file").Hash) {
        throw "便携安装缺少或损坏了 $file，请检查安装脚本的文件清单。"
    }
}
Write-Host '便携包隔离安装及文件校验通过。'
