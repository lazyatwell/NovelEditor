param([switch]$AcceptAndroidSdkLicense)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$projectDir = Split-Path -Parent $PSScriptRoot
$androidToolDir = Join-Path $projectDir '.tools/android'
$downloads = Join-Path $androidToolDir 'downloads'
New-Item -ItemType Directory -Force -Path $downloads | Out-Null

function Get-ArchiveSHA256([string]$FilePath) {
    $stream = [IO.File]::OpenRead($FilePath)
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $stream.Dispose(); $algorithm.Dispose() }
}
function Get-VerifiedArchive([string]$Url, [string]$FilePath, [string]$Hash, [long]$Size = 0) {
    if (-not (Test-Path -LiteralPath $FilePath)) {
        Write-Host "Downloading $Url"
        $partialPath = "$FilePath.partial"
        if ($Size -gt 0) {
            # Bounded range requests avoid stalled large responses from this CDN.
            $offset = if (Test-Path -LiteralPath $partialPath) { (Get-Item -LiteralPath $partialPath).Length } else { 0L }
            if ($offset -gt $Size -or ($offset -ne $Size -and $offset % 8MB -ne 0)) { throw "Invalid partial file length: $partialPath" }
            $outputStream = [IO.File]::Open($partialPath, [IO.FileMode]::Append)
            try {
                while ($offset -lt $Size) {
                    $jobs = @()
                    for ($i = 0; $i -lt 4 -and ($offset + $i * 8MB) -lt $Size; $i++) {
                        $start = $offset + $i * 8MB
                        $end = [Math]::Min($start + 8MB - 1, $Size - 1)
                        $chunkPath = "$FilePath.chunk-$i"
                        $curlArguments = '--fail --location --retry 3 --connect-timeout 30 --max-time 90 --silent --show-error --range {0}-{1} --output "{2}" "{3}"' -f $start, $end, $chunkPath, $Url
                        $process = Start-Process -FilePath 'curl.exe' -ArgumentList $curlArguments -WindowStyle Hidden -PassThru -RedirectStandardError "$chunkPath.log"
                        $null = $process.Handle
                        $jobs += @{ Process = $process; Path = $chunkPath; Length = $end - $start + 1 }
                    }
                    foreach ($job in $jobs) { $job.Process.WaitForExit() }
                    foreach ($job in $jobs) {
                        if ($job.Process.ExitCode -ne 0 -or (Get-Item -LiteralPath $job.Path).Length -ne $job.Length) { throw "Range download failed; inspect $($job.Path).log" }
                    }
                    foreach ($job in $jobs) {
                        $chunkStream = [IO.File]::OpenRead($job.Path)
                        try { $chunkStream.CopyTo($outputStream) } finally { $chunkStream.Dispose() }
                        $offset += $job.Length
                    }
                    $outputStream.Flush()
                    Write-Host ("Downloaded {0}/{1} MiB" -f [Math]::Round($offset / 1MB), [Math]::Round($Size / 1MB))
                }
            } finally { $outputStream.Dispose() }
        } else {
            & curl.exe --fail --location --retry 3 --connect-timeout 30 --max-time 600 --silent --show-error --output $partialPath $Url
            if ($LASTEXITCODE -ne 0) { throw "Download failed: $Url" }
        }
        if ((Get-ArchiveSHA256 $partialPath) -ne $Hash) { throw "SHA256 mismatch: $partialPath" }
        Move-Item -LiteralPath $partialPath -Destination $FilePath -Force
    }
    if ((Get-ArchiveSHA256 $FilePath) -ne $Hash) {
        throw "SHA256 mismatch: $FilePath. Inspect the file and official checksum before retrying."
    }
    Write-Host "SHA256 verified: $([IO.Path]::GetFileName($FilePath))"
}

# Official Microsoft OpenJDK download and its published SHA256, pinned on 2026-11-09.
$jdkArchive = Join-Path $downloads 'microsoft-jdk-21.0.13.0.2-windows-x64.zip'
Get-VerifiedArchive 'https://download.visualstudio.microsoft.com/download/pr/c334da97-1c11-44ba-93ac-b056c6ca5ec4/3d94837dbd8905c1e3c3cddf8f7d3531/microsoft-jdk-21.0.13.0.2-windows-x64.zip' $jdkArchive 'c5706a9cf482ef1a0622a86eea5b13d557b07f04554572af061e2d02b58c0f99' 201450315
$jdkDestination = Join-Path $androidToolDir 'jdk'
if (-not (Test-Path -LiteralPath "$jdkDestination/jdk-21.0.13.0.2+1/bin/java.exe")) {
    Expand-Archive -LiteralPath $jdkArchive -DestinationPath $jdkDestination -Force
}
. (Join-Path $PSScriptRoot 'android-env.ps1')
New-Item -ItemType Directory -Force -Path $env:ANDROID_USER_HOME | Out-Null
& "$env:JAVA_HOME/bin/java.exe" -version
if ($LASTEXITCODE -ne 0) { throw 'JDK execution failed.' }

if (-not $AcceptAndroidSdkLicense) {
    throw 'JDK is ready. Review https://developer.android.com/studio#terms then rerun with -AcceptAndroidSdkLicense if you accept the Android SDK license.'
}

# Official Android command-line tools and SHA256 from developer.android.com/studio.
$sdkArchive = Join-Path $downloads 'commandlinetools-win-15859902_latest.zip'
Get-VerifiedArchive 'https://dl.google.com/android/repository/commandlinetools-win-15859902_latest.zip' $sdkArchive '90ae805d20434428bffcb699c290860f19bb5f66a67e6b330067e3de801fb04a'
$commandTools = Join-Path $env:ANDROID_HOME 'cmdline-tools/latest'
if (-not (Test-Path -LiteralPath "$commandTools/bin/sdkmanager.bat")) {
    $sdkStage = Join-Path $androidToolDir 'command-line-tools-15859902'
    Expand-Archive -LiteralPath $sdkArchive -DestinationPath $sdkStage -Force
    New-Item -ItemType Directory -Force -Path $commandTools | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $sdkStage 'cmdline-tools') | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $commandTools -Recurse -Force
    }
}

$sdkManager = Join-Path $commandTools 'bin/sdkmanager.bat'
& $sdkManager --version
if ($LASTEXITCODE -ne 0) { throw 'SDK Manager execution failed.' }
# Keep the SDK Manager attached to the terminal for its own license prompt.
Write-Host 'If SDK Manager prompts for the accepted Android SDK license, enter y.'
& $sdkManager "--sdk_root=$env:ANDROID_HOME" 'platform-tools' 'platforms;android-35' 'build-tools;35.0.1'
if ($LASTEXITCODE -ne 0) { throw 'Android SDK installation failed.' }
foreach ($required in @('platforms/android-35/android.jar', 'build-tools/35.0.1/aapt2.exe', 'build-tools/35.0.1/zipalign.exe', 'build-tools/35.0.1/apksigner.bat', 'platform-tools/adb.exe')) {
    if (-not (Test-Path -LiteralPath (Join-Path $env:ANDROID_HOME $required))) { throw "Missing SDK component: $required" }
}
$nshBinary = Join-Path $projectDir '.tools/nsh/bin/nsh.exe'
if (-not (Test-Path -LiteralPath $nshBinary)) { throw 'NSH is missing. Run scripts/setup.ps1 first, then rerun this script.' }
& $nshBinary component add android
if ($LASTEXITCODE -ne 0) { throw 'NSH Android component installation failed.' }
foreach ($required in @('release/classes.dex', 'release/lib/arm64-v8a/libnsh.so')) {
    if (-not (Test-Path -LiteralPath (Join-Path $projectDir ".tools/nsh/runtime/android/$required"))) { throw "Missing NSH Android runtime: $required" }
}
Write-Host 'Android SDK and NSH Android runtime ready. In a new PowerShell terminal: . .\scripts\android-env.ps1'
