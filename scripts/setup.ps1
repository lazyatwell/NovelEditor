$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Get-TaskSHA256([string]$FilePath) {
    $stream = [IO.File]::OpenRead($FilePath)
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '') }
    finally { $stream.Dispose(); $algorithm.Dispose() }
}
$projectDir = Split-Path -Parent $PSScriptRoot
$toolDir = Join-Path $projectDir '.tools'
$binary = Join-Path $toolDir 'nsh/bin/nsh.exe'
$version = 'v0.4.0'
if (-not [Environment]::Is64BitOperatingSystem) { throw 'NSH 需要 64 位 Windows。' }
New-Item -ItemType Directory -Force -Path $toolDir | Out-Null
if (-not (Test-Path -LiteralPath $binary)) {
    $archive = Join-Path $toolDir 'nsh-windows-x86_64.zip'
    $url = "https://github.com/longbridge/nsh/releases/download/$version/nsh-windows-x86_64.zip"
    Write-Host "下载 NSH $version（约 402 MiB）……"
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive
    $checksum = (Invoke-WebRequest -UseBasicParsing -Uri "$url.sha256").Content
    if ($checksum -is [byte[]]) { $checksum = [Text.Encoding]::ASCII.GetString($checksum) }
    $expected = ($checksum.Trim() -split '\s+')[0]
    if ((Get-TaskSHA256 $archive) -ne $expected) {
        throw 'NSH SHA256 校验失败，请重新运行安装。'
    }
    Expand-Archive -LiteralPath $archive -DestinationPath $toolDir -Force
}
$compiler = Join-Path $toolDir 'nsh-playground.wasm'
$compilerHash = '1D97DC61F91B2742DE74FED66CA2A69DF2598E0282FE89DD942B939AC32C3412'
if (-not (Test-Path -LiteralPath $compiler)) {
    Write-Host '下载 NSH 官方 Web playground 编译器……'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://nsh.dev/play/nsh-playground.wasm' -OutFile $compiler
}
if ((Get-TaskSHA256 $compiler) -ne $compilerHash) {
    throw 'Web 编译器版本校验失败：官方端点可能已更新。请检查兼容性并更新项目中的 SHA256 锁定值。'
}
try {
    & $binary --version
    if ($LASTEXITCODE -ne 0) { throw 'NSH CLI 返回失败状态。' }
    Write-Host '原生开发环境已就绪：npm run dev'
} catch {
    Write-Warning "NSH CLI 当前不能执行：$_"
    Write-Warning 'Web 开发环境可独立使用。未修改 Windows 应用控制策略。'
}
Write-Host 'Web 开发环境已就绪：npm run dev:web'
