[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("moss-sfx", "ace-music")]
    [string]$Worker,
    [switch]$Foreground
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

if ($Worker -eq "moss-sfx") {
    $pythonExe = Get-NativeMossSfxPythonPath -RepoRoot $repoRoot
    $serviceScript = Join-Path $repoRoot "docker\moss_sfx_service.py"
    $serviceUrl = $(if ($env:INDTEXTS_SFX_SERVICE_URL) { $env:INDTEXTS_SFX_SERVICE_URL } else { "http://127.0.0.1:8020" })
    $env:INDTEXTS_SFX_SERVICE_URL = $serviceUrl
    $env:MOSS_SFX_DEVICE = $(if ($env:MOSS_SFX_DEVICE) { $env:MOSS_SFX_DEVICE } else { "cuda" })
    $env:MOSS_SFX_MODEL_ID = $(if ($env:MOSS_SFX_MODEL_ID) { $env:MOSS_SFX_MODEL_ID } else { "OpenMOSS-Team/MOSS-SoundEffect-v2.0" })
    $env:MOSS_SFX_MODEL_REVISION = $(if ($env:MOSS_SFX_MODEL_REVISION) { $env:MOSS_SFX_MODEL_REVISION } else { "e35df4d82fbe87fcd5d14e5d100e349c0c3c076d" })
    $env:MOSS_SFX_MODEL_CACHE = Join-Path $env:DRAFT_TO_TAKE_SHARED_DIR "models\moss-sfx-native"
    $sidecarName = "moss-sfx"
} else {
    $pythonExe = Get-NativeAceMusicPythonPath -RepoRoot $repoRoot
    $serviceScript = Join-Path $repoRoot "docker\ace_music_service.py"
    $serviceUrl = $(if ($env:INDTEXTS_MUSIC_SERVICE_URL) { $env:INDTEXTS_MUSIC_SERVICE_URL } else { "http://127.0.0.1:8040" })
    $env:INDTEXTS_MUSIC_SERVICE_URL = $serviceUrl
    $env:ACE_MUSIC_DEVICE = $(if ($env:ACE_MUSIC_DEVICE) { $env:ACE_MUSIC_DEVICE } else { "cuda" })
    $env:ACE_MUSIC_MODEL_ID = $(if ($env:ACE_MUSIC_MODEL_ID) { $env:ACE_MUSIC_MODEL_ID } else { "ACE-Step/Ace-Step1.5" })
    $env:ACE_MUSIC_MODEL_REVISION = $(if ($env:ACE_MUSIC_MODEL_REVISION) { $env:ACE_MUSIC_MODEL_REVISION } else { "19671f406d603126926c1b7e2adc169acbcade22" })
    $env:ACE_MUSIC_MODEL_NAME = $(if ($env:ACE_MUSIC_MODEL_NAME) { $env:ACE_MUSIC_MODEL_NAME } else { "acestep-v15-turbo" })
    $env:ACE_MUSIC_PROJECT_ROOT = Get-NativeUpstreamSourcePath -RepoRoot $repoRoot -Name "ACE-Step-1.5"
    $env:ACESTEP_CHECKPOINTS_DIR = Join-Path $env:DRAFT_TO_TAKE_SHARED_DIR "models\ace-step"
    $sidecarName = "ace-music"
}

if (-not (Test-Path -LiteralPath $pythonExe)) {
    Write-Host "[INFO] Preparing isolated sound-generation runtimes"
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "bootstrap-sound-runtimes.ps1")
    if ($LASTEXITCODE -ne 0) {
        throw "Sound-generation runtime bootstrap failed"
    }
}
if (-not (Test-Path -LiteralPath $serviceScript)) {
    throw "Sound worker script was not found at $serviceScript"
}

$uri = [System.Uri]$serviceUrl
$hostName = $uri.Host
$port = $uri.Port
$pidPath = Get-NativeSidecarPidPath -Name $sidecarName
$logPath = Get-NativeSidecarLogPath -Name $sidecarName
$errPath = Get-NativeSidecarErrorLogPath -Name $sidecarName

try {
    $status = Invoke-RestMethod -Uri "$serviceUrl/status" -TimeoutSec 5
    if ($null -ne $status.available) {
        Write-Host "[INFO] $sidecarName worker is already running at $serviceUrl"
        return
    }
} catch {
}

if (Test-PortListening -HostName $hostName -Port $port) {
    throw "Port $port is already in use on $hostName, but $sidecarName did not answer at $serviceUrl."
}

if ($Worker -eq "moss-sfx") {
    $env:MOSS_SFX_HOST = $hostName
    $env:MOSS_SFX_PORT = [string]$port
} else {
    $env:ACE_MUSIC_HOST = $hostName
    $env:ACE_MUSIC_PORT = [string]$port
}
$env:PYTHONUNBUFFERED = "1"
$env:PYTHONPATH = "$repoRoot\docker;$repoRoot;$($env:PYTHONPATH)"

if ($Foreground) {
    Push-Location $repoRoot
    try {
        & $pythonExe $serviceScript
    } finally {
        Pop-Location
    }
    return
}

$logPath = Initialize-NativeLogFile -Path $logPath
$errPath = Initialize-NativeLogFile -Path $errPath
$process = Start-Process `
    -FilePath $pythonExe `
    -ArgumentList @($serviceScript) `
    -WorkingDirectory $repoRoot `
    -PassThru `
    -WindowStyle Hidden `
    -RedirectStandardOutput $logPath `
    -RedirectStandardError $errPath
$process.Id | Set-Content -LiteralPath $pidPath -Encoding ASCII

$deadline = (Get-Date).AddSeconds(180)
while ((Get-Date) -lt $deadline) {
    try {
        $status = Invoke-RestMethod -Uri "$serviceUrl/status" -TimeoutSec 5
        if ($null -ne $status.available) {
            Write-Host "[OK] $sidecarName worker is ready at $serviceUrl"
            return
        }
    } catch {
        Start-Sleep -Seconds 2
    }
}

Write-Host "[INFO] $sidecarName log: $logPath"
Write-Host "[INFO] $sidecarName error log: $errPath"
throw "Timed out waiting for $sidecarName at $serviceUrl"
