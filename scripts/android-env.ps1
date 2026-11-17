$projectDir = Split-Path -Parent $PSScriptRoot
$androidToolDir = Join-Path $projectDir '.tools/android'
$env:JAVA_HOME = Join-Path $androidToolDir 'jdk/jdk-21.0.13.0.2+1'
$env:ANDROID_HOME = Join-Path $androidToolDir 'sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:ANDROID_USER_HOME = Join-Path $androidToolDir 'user'
$toolPaths = @("$env:JAVA_HOME\bin", "$env:ANDROID_HOME\platform-tools", "$env:ANDROID_HOME\cmdline-tools\latest\bin")
$env:Path = (($toolPaths + @($env:Path -split ';' | Where-Object { $_ -and $_ -notin $toolPaths })) -join ';')

if (-not (Test-Path -LiteralPath "$env:JAVA_HOME/bin/java.exe")) {
    throw 'Project JDK is missing. Run npm run setup:android first.'
}
