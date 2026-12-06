[CmdletBinding()]
param([switch]$Foreground)

$arguments = @("-Worker", "ace-music")
if ($Foreground) {
    $arguments += "-Foreground"
}
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "start-sound-worker-native.ps1") @arguments
exit $LASTEXITCODE
