# Build a Windows zip that runs without cargo flags.
# Uses the runner's default MSVC toolchain. Do not add a repo .cargo/config.toml.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# 打包必须从当前源码构建，缺少依赖时由 npm 返回错误。
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed. Run npm ci before packaging.' }

cargo build --release --locked --bin tianshell --bin tianshell-mcp
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$loaderDll = Join-Path $root "target\release\WebView2Loader.dll"
if (-not (Test-Path $loaderDll)) {
    $dllMatch = Get-ChildItem -Path (Join-Path $root "target\release\build") -Filter "WebView2Loader.dll" -Recurse -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -like "*webview2-com-sys*\x64\*" -or $_.FullName -like "*webview2-com-sys*\out\x64\*" } |
        Select-Object -First 1
    if ($dllMatch) {
        $loaderDll = $dllMatch.FullName
    }
}
if (-not (Test-Path $loaderDll)) {
    throw "Packaging failed: WebView2Loader.dll not found under target\release."
}

$stage = Join-Path $root "dist\windows\TianShell"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force -Path $stage | Out-Null

Copy-Item (Join-Path $root "target\release\tianshell.exe") $stage
Copy-Item (Join-Path $root "target\release\tianshell-mcp.exe") $stage
Copy-Item $loaderDll (Join-Path $stage "WebView2Loader.dll")
Copy-Item (Join-Path $root "scripts\windows\install.ps1") $stage
Copy-Item (Join-Path $root "scripts\windows\README.txt") $stage

$zipDir = Join-Path $root "dist\windows"
$zip = Join-Path $zipDir "TianShell-windows.zip"
if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zip
$hash = (Get-FileHash $zip).Hash.ToLowerInvariant()
Set-Content "$zip.sha256" "$hash  TianShell-windows.zip" -Encoding ASCII
Write-Host "Wrote $zip"
