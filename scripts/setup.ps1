$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$projectDir = Split-Path -Parent $PSScriptRoot
$toolDir = Join-Path $projectDir '.tools'
$downloads = Join-Path $toolDir 'downloads'
New-Item -ItemType Directory -Force -Path $downloads | Out-Null
if (-not [Environment]::Is64BitOperatingSystem) { throw 'NSH requires 64-bit Windows.' }

function Get-VerifiedDownload([string]$Url, [string]$Path, [string]$Hash) {
    if (-not (Test-Path -LiteralPath $Path)) {
        Write-Host "Downloading $Url"
        & curl.exe --fail --location --retry 3 --connect-timeout 30 --max-time 600 --silent --show-error --output "$Path.partial" $Url
        if ($LASTEXITCODE -ne 0) { throw "Download failed: $Url" }
        if ((Get-FileHash -LiteralPath "$Path.partial" -Algorithm SHA256).Hash -ne $Hash) { throw "SHA256 mismatch: $Path.partial" }
        Move-Item -LiteralPath "$Path.partial" -Destination $Path -Force
    }
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Hash) { throw "SHA256 mismatch: $Path" }
}

# Official Node.js 24 LTS archive, including npm/npx; no global installation.
$nodeVersion = '24.22.3'
$nodeArchive = Join-Path $downloads "node-v$nodeVersion-win-x64.zip"
Get-VerifiedDownload "https://nodejs.org/dist/v$nodeVersion/node-v$nodeVersion-win-x64.zip" $nodeArchive 'e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f'
$nodeDir = Join-Path $toolDir "node-v$nodeVersion-win-x64"
if (-not (Test-Path -LiteralPath "$nodeDir/npm.cmd")) {
    Expand-Archive -LiteralPath $nodeArchive -DestinationPath $toolDir -Force
}
. (Join-Path $PSScriptRoot 'dev-env.ps1')
& node --version
if ($LASTEXITCODE -ne 0) { throw 'Node.js execution failed.' }
& npm.cmd --version
if ($LASTEXITCODE -ne 0) { throw 'npm execution failed.' }

# Latest stable release verified on 2026-11-16; keep installs reproducible.
$version = '0.5.1'
$binary = Join-Path $toolDir 'nsh/bin/nsh.exe'
$installedVersion = if (Test-Path -LiteralPath $binary) { & $binary --version } else { '' }
if ($installedVersion -notmatch ('^nsh ' + [regex]::Escape($version) + '(?: |$)')) {
    $archive = Join-Path $downloads "nsh-v$version-windows-x86_64.zip"
    Get-VerifiedDownload "https://github.com/longbridge/nsh/releases/download/v$version/nsh-windows-x86_64.zip" $archive '9dc4b74037033c8ff50b1047b4702b36e6fd66beb9f5d61411d3497f4751df90'
    $stage = Join-Path $toolDir "nsh-stage-v$version"
    Expand-Archive -LiteralPath $archive -DestinationPath $stage -Force
    $stagedBinary = Join-Path $stage 'nsh/bin/nsh.exe'
    if ((& $stagedBinary --version) -notmatch ('^nsh ' + [regex]::Escape($version) + '(?: |$)')) { throw 'Staged NSH version check failed.' }
    $destination = [IO.Path]::GetFullPath((Join-Path $toolDir 'nsh'))
    $backup = [IO.Path]::GetFullPath((Join-Path $toolDir ("nsh-backup-" + [guid]::NewGuid().ToString('N'))))
    $toolRoot = [IO.Path]::GetFullPath($toolDir) + [IO.Path]::DirectorySeparatorChar
    foreach ($path in @($destination, $backup, [IO.Path]::GetFullPath((Join-Path $stage 'nsh')))) {
        if (-not $path.StartsWith($toolRoot, [StringComparison]::OrdinalIgnoreCase)) { throw 'NSH install path is outside .tools.' }
    }
    if (Test-Path -LiteralPath $destination) { Move-Item -LiteralPath $destination -Destination $backup }
    Move-Item -LiteralPath (Join-Path $stage 'nsh') -Destination $destination
}
& $binary --version
if ($LASTEXITCODE -ne 0) { throw 'NSH execution failed.' }
& $binary component add web
if ($LASTEXITCODE -ne 0) { throw 'NSH web component installation failed.' }

# The playground endpoint is mutable: download to a versioned cache and verify.
$compilerArchive = Join-Path $downloads 'nsh-playground-2026-11-16.wasm'
Get-VerifiedDownload 'https://nsh.dev/play/nsh-playground.wasm' $compilerArchive 'b55ba8b235ba3734de1e50eb51b200d107988bc2ed9f9b5480797afbde11f922'
Copy-Item -LiteralPath $compilerArchive -Destination (Join-Path $toolDir 'nsh-playground.wasm') -Force
& $binary check $projectDir
if ($LASTEXITCODE -ne 0) { throw 'NSH type check failed.' }
Write-Host 'Ready. In each new PowerShell terminal: . .\scripts\dev-env.ps1'
Write-Host 'Then run npm.cmd run check or npm.cmd run dev:web.'
