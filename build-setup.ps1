# Builds the installer dist\Max-Proxy-Setup.exe and dist\latest.json (read by the admin page > Max Proxy >
# "Phat hanh nhanh tu GitHub"; the app downloads the setup from it and runs it silently to update itself).
# Needs Node.js 25.5+ and Inno Setup 6 (ISCC.exe). Normally run by GitHub Actions (.github/workflows/build.yml).
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$dist = Join-Path $root 'dist'

& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'build-exe.ps1')
if ($LASTEXITCODE -ne 0) { throw "build-exe.ps1 failed" }

$ver = [regex]::Match((Get-Content (Join-Path $root 'server.js') -Raw), 'const VERSION = "([0-9.]+)"').Groups[1].Value
$iscc = @((Get-Command iscc -ErrorAction SilentlyContinue).Source,
  "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
  "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup 6 (ISCC.exe) not found" }
& $iscc "/DAppVersion=$ver" (Join-Path $root 'installer\installer.iss')
if ($LASTEXITCODE -ne 0) { throw "ISCC failed ($LASTEXITCODE)" }

$setup = Join-Path $dist 'Max-Proxy-Setup.exe'
$latest = [ordered]@{
  'win-x64' = [ordered]@{
    version = $ver
    url = "https://github.com/alltoolsmax/Max-Proxy/releases/download/v$ver/Max-Proxy-Setup.exe"
    sha256 = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
    size = (Get-Item $setup).Length
  }
} | ConvertTo-Json
[System.IO.File]::WriteAllText((Join-Path $dist 'latest.json'), $latest, (New-Object System.Text.UTF8Encoding $false))
"Built: $setup v$ver ($([math]::Round((Get-Item $setup).Length / 1MB)) MB) + dist\latest.json"
