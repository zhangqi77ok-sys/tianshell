# TianShell Installer Build Script
# ---------------------------------------------
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
Set-Location $ProjectRoot

Write-Host "=========================================" -ForegroundColor Cyan
Write-Host " Building TianShell Release & Installer " -ForegroundColor Cyan
Write-Host "=========================================" -ForegroundColor Cyan

# 1. 同步构建前端并编译 Release 二进制文件
if ((Test-Path (Join-Path $ProjectRoot "node_modules")) -and (Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host "[0/3] Rebuilding frontend UI assets via npm run build..." -ForegroundColor Yellow
    npm run build
    if ($LASTEXITCODE -ne 0) {
        throw "Frontend build failed with exit code $LASTEXITCODE"
    }
}

Write-Host "[1/3] Compiling release binaries via cargo..." -ForegroundColor Yellow
cargo build --release --locked
if ($LASTEXITCODE -ne 0) {
    throw "Cargo release build failed with exit code $LASTEXITCODE"
}

$AppExe = Join-Path $ProjectRoot "target\release\tianshell.exe"
$McpExe = Join-Path $ProjectRoot "target\release\tianshell-mcp.exe"
$LoaderDll = Join-Path $ProjectRoot "target\release\WebView2Loader.dll"

if (-not (Test-Path $AppExe)) {
    throw "Build failed: tianshell.exe not found at $AppExe"
}
if (-not (Test-Path $McpExe)) {
    throw "Build failed: tianshell-mcp.exe not found at $McpExe"
}

# 确保 WebView2Loader.dll 存在于 release 目录
if (-not (Test-Path $LoaderDll)) {
    $DllCandidates = @(Get-ChildItem -Path (Join-Path $ProjectRoot "target\release\build") -Filter "WebView2Loader.dll" -Recurse -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -like "*webview2-com-sys*\x64\*" -or $_.FullName -like "*webview2-com-sys*\out\x64\*" })
    if ($DllCandidates.Count -gt 0) {
        Copy-Item $DllCandidates[0].FullName $LoaderDll -Force
    } else {
        $DebugDll = Join-Path $ProjectRoot "target\debug\WebView2Loader.dll"
        if (Test-Path $DebugDll) {
            Copy-Item $DebugDll $LoaderDll -Force
        }
    }
}

if (-not (Test-Path $LoaderDll)) {
    throw "Build failed: WebView2Loader.dll not found."
}

Write-Host "  -> tianshell.exe size: $((Get-Item $AppExe).Length / 1MB | ForEach-Object { '{0:N2} MB' -f $_ })" -ForegroundColor Green
Write-Host "  -> tianshell-mcp.exe size: $((Get-Item $McpExe).Length / 1MB | ForEach-Object { '{0:N2} MB' -f $_ })" -ForegroundColor Green
Write-Host "  -> WebView2Loader.dll size: $((Get-Item $LoaderDll).Length / 1KB | ForEach-Object { '{0:N2} KB' -f $_ })" -ForegroundColor Green

# 2. 定位 makensis
Write-Host "[2/3] Locating NSIS compiler (makensis.exe)..." -ForegroundColor Yellow
$NsisCandidates = @(
    "makensis",
    $(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "NSIS\makensis.exe" }),
    "C:\Program Files (x86)\NSIS\makensis.exe",
    "C:\Program Files\NSIS\makensis.exe"
) | Where-Object { $_ }

$Makensis = $null
foreach ($c in $NsisCandidates) {
    if (Get-Command $c -ErrorAction SilentlyContinue) {
        $Makensis = $c
        break
    }
    if (Test-Path $c) {
        $Makensis = $c
        break
    }
}

if (-not $Makensis) {
    throw "makensis.exe not found. Please install NSIS or add to PATH."
}
Write-Host "  -> Found makensis at: $Makensis" -ForegroundColor Green

# 3. 执行 NSIS 打包
$CargoToml = Get-Content (Join-Path $ProjectRoot "Cargo.toml") -Raw
if ($CargoToml -match 'version\s*=\s*"([^"]+)"') {
    $Version = $matches[1]
} else {
    $Version = "0.0.2"
}

Write-Host "[3/3] Compiling installer (v$Version)..." -ForegroundColor Yellow
$NsiPath = Join-Path $ProjectRoot "installer\tianshell.nsi"
& $Makensis /INPUTCHARSET UTF8 "/DPRODUCT_VERSION=$Version" $NsiPath
if ($LASTEXITCODE -ne 0) {
    throw "NSIS packaging failed with exit code $LASTEXITCODE"
}

$InstallerPath = Join-Path $ProjectRoot "target\TianShell-Setup-$Version.exe"
if (-not (Test-Path $InstallerPath)) {
    throw "Installer generation failed: $InstallerPath not found"
}

$Sha256 = (Get-FileHash -Path $InstallerPath -Algorithm SHA256).Hash.ToLowerInvariant()
$Sha256Path = "$InstallerPath.sha256"
Set-Content -Path $Sha256Path -Value "$Sha256  $(Split-Path -Leaf $InstallerPath)" -Encoding ASCII

$InstallerSize = (Get-Item $InstallerPath).Length
Write-Host "=========================================" -ForegroundColor Green
Write-Host " SUCCESS! Installer generated: " -ForegroundColor Green
Write-Host " File: $InstallerPath" -ForegroundColor White
Write-Host " Size: $('{0:N2} MB' -f ($InstallerSize / 1MB)) ($InstallerSize bytes)" -ForegroundColor White
Write-Host " SHA256: $Sha256 ($Sha256Path)" -ForegroundColor White
Write-Host "=========================================" -ForegroundColor Green
