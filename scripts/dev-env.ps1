# Apply only to the current terminal; never change persistent system settings.
$projectDir = Split-Path -Parent $PSScriptRoot
$nodeDir = Join-Path $projectDir '.tools/node-v24.22.3-win-x64'
if (-not (Test-Path -LiteralPath "$nodeDir/node.exe")) {
    throw 'Project Node.js is missing. Run powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup.ps1 first.'
}
$toolPaths = @($nodeDir, (Join-Path $projectDir '.tools/nsh/bin'))
$env:Path = (($toolPaths + @($env:Path -split ';' | Where-Object { $_ -and $_ -notin $toolPaths })) -join ';')
$env:npm_config_cache = Join-Path $projectDir '.tools/npm-cache'
