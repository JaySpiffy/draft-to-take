[CmdletBinding()]
param(
    [switch]$Foreground
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot
$omniVoiceCache = Join-Path $env:DRAFT_TO_TAKE_SHARED_DIR "models\omnivoice-native"
New-Item -ItemType Directory -Path $omniVoiceCache -Force | Out-Null
$env:HF_HOME = $omniVoiceCache
$env:HF_HUB_CACHE = $omniVoiceCache

$pythonExe = Get-NativeOmniVoicePythonPath -RepoRoot $repoRoot
if (-not (Test-Path -LiteralPath $pythonExe)) {
    Write-Host "[INFO] Preparing OmniVoice native runtime"
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "bootstrap-omnivoice-runtime.ps1")
    if ($LASTEXITCODE -ne 0) {
        throw "OmniVoice native runtime bootstrap failed"
    }
}

$serviceUrl = $env:INDTEXTS_OMNIVOICE_SERVICE_URL
if (-not $serviceUrl) {
    $serviceUrl = "http://127.0.0.1:8010"
    $env:INDTEXTS_OMNIVOICE_SERVICE_URL = $serviceUrl
}

$uri = [System.Uri]$serviceUrl
$hostName = $uri.Host
$port = $uri.Port
$pidPath = Get-NativeSidecarPidPath -Name "omnivoice"
$logPath = Get-NativeSidecarLogPath -Name "omnivoice"
$errPath = Get-NativeSidecarErrorLogPath -Name "omnivoice"

try {
    $status = Invoke-RestMethod -Uri "$serviceUrl/status" -TimeoutSec 5
    if ($null -ne $status.available) {
        Write-Host "[INFO] OmniVoice native sidecar is already running at $serviceUrl"
        return
    }
} catch {
}

if (Test-PortListening -HostName $hostName -Port $port) {
    throw "Port $port is already in use on $hostName, but OmniVoice did not answer at $serviceUrl."
}

$env:OMNIVOICE_HOST = $hostName
$env:OMNIVOICE_PORT = [string]$port
$env:OMNIVOICE_DEVICE = $(if ($env:OMNIVOICE_DEVICE) { $env:OMNIVOICE_DEVICE } else { "auto" })
$env:OMNIVOICE_MODEL_ID = $(if ($env:OMNIVOICE_MODEL_ID) { $env:OMNIVOICE_MODEL_ID } else { "k2-fsa/OmniVoice" })
$env:OMNIVOICE_MODEL_REVISION = $(if ($env:OMNIVOICE_MODEL_REVISION) { $env:OMNIVOICE_MODEL_REVISION } else { "c5fdb5ccb189668d56333f77ba2629f4cd7535f4" })
$env:OMNIVOICE_SPEAKERS_DIR = $env:INDTEXTS_SPEAKERS_DIR
$env:OMNIVOICE_AUTO_DOWNLOAD = $(if ($env:OMNIVOICE_AUTO_DOWNLOAD) { $env:OMNIVOICE_AUTO_DOWNLOAD } else { "true" })
$env:OMNIVOICE_DOWNLOAD_ON_START = $(if ($env:OMNIVOICE_DOWNLOAD_ON_START) { $env:OMNIVOICE_DOWNLOAD_ON_START } else { "false" })
$env:PYTHONUNBUFFERED = "1"
$env:PYTHONPATH = "$repoRoot;$($env:PYTHONPATH)"

$serviceScript = Join-Path $repoRoot "docker\omnivoice_service.py"
if (-not (Test-Path -LiteralPath $serviceScript)) {
    throw "OmniVoice service script was not found at $serviceScript"
}

$args = @($serviceScript)
Write-Host "[INFO] Starting OmniVoice native sidecar at $serviceUrl"

if ($Foreground) {
    Push-Location $repoRoot
    try {
        & $pythonExe @args
    } finally {
        Pop-Location
    }
    return
}

$logPath = Initialize-NativeLogFile -Path $logPath
$errPath = Initialize-NativeLogFile -Path $errPath

$process = Start-Process `
    -FilePath $pythonExe `
    -ArgumentList $args `
    -WorkingDirectory $repoRoot `
    -PassThru `
    -WindowStyle Hidden `
    -RedirectStandardOutput $logPath `
    -RedirectStandardError $errPath

$process.Id | Set-Content -LiteralPath $pidPath -Encoding ASCII

$deadline = (Get-Date).AddSeconds(120)
while ((Get-Date) -lt $deadline) {
    try {
        $status = Invoke-RestMethod -Uri "$serviceUrl/status" -TimeoutSec 5
        if ($null -ne $status.available) {
            Write-Host "[OK] OmniVoice sidecar is ready at $serviceUrl"
            return
        }
    } catch {
        Start-Sleep -Seconds 2
    }
}

Write-Host "[INFO] OmniVoice log: $logPath"
Write-Host "[INFO] OmniVoice error log: $errPath"
throw "Timed out waiting for OmniVoice at $serviceUrl"
