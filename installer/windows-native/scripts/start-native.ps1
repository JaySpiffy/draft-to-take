[CmdletBinding()]
param(
    [switch]$NoBrowser,
    [switch]$Foreground,
    [int]$Port = 0,
    [string]$HostName = ""
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

if ($Port -gt 0) {
    $env:INDTEXTS_PORT = [string]$Port
}

if ($HostName) {
    $env:INDTEXTS_HOST = $HostName
}

$explicitPort = $Port -gt 0

$pythonExe = Get-NativePythonPath -RepoRoot $repoRoot
if (-not (Test-Path -LiteralPath $pythonExe)) {
    throw "Native Python runtime not found at $pythonExe. Run installer\windows-native\scripts\bootstrap-runtime.ps1 first."
}

if (-not (Test-NativeRuntimeImports -PythonExe $pythonExe -ShowDetails)) {
    Write-Warning "Draft to Take native runtime is missing one or more required Python packages. Repairing it now."
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "bootstrap-runtime.ps1") -SkipModelDownload
    if ($LASTEXITCODE -ne 0) {
        throw "Native runtime bootstrap failed"
    }

    if (-not (Test-NativeRuntimeImports -PythonExe $pythonExe -ShowDetails)) {
        throw "Native runtime repair finished, but required Python packages are still missing. Run DraftToTake-Diagnostics.bat for details."
    }
}

if (Test-NativeModelPackEnabled -PackId "omnivoice") {
    Write-Host "[INFO] Full Studio Voice Designer is enabled; starting OmniVoice"
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "start-omnivoice-native.ps1")
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "OmniVoice Voice Designer failed to start. Draft to Take will continue with imported prepared voices. Run DraftToTake-Diagnostics.bat for details."
    }
}

if (Test-NativeModelPackEnabled -PackId "script-llm-qwen") {
    Write-Host "[INFO] Full Studio script analysis is enabled; starting Script LLM"
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "start-script-llm-native.ps1")
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "Script LLM native sidecar failed to start. Draft to Take will continue, but Qwen emotion detection and script-assistant features will be unavailable. Run DraftToTake-Diagnostics.bat for details."
    }
}

if ((Test-NativeModelPackEnabled -PackId "moss-sfx") -or (Test-NativeModelPackEnabled -PackId "ace-music")) {
    Write-Host "[INFO] Full Studio sound design is enabled; starting MOSS and ACE-Step"
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "start-moss-sfx-native.ps1")
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "MOSS-SoundEffect native worker failed to start. Imported SFX and ambience remain available."
    }
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "start-ace-music-native.ps1")
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "ACE-Step native music worker failed to start. Imported music remains available."
    }
}

$pidPath = Get-NativePidPath
$logPath = Get-NativeLogPath
$errPath = Get-NativeErrorLogPath

if (Test-Path -LiteralPath $pidPath) {
    $trackedPidText = (Get-Content -LiteralPath $pidPath -Raw).Trim()
    $trackedPid = 0
    if ($trackedPidText -and [int]::TryParse($trackedPidText, [ref]$trackedPid)) {
        $trackedProcess = Get-Process -Id $trackedPid -ErrorAction SilentlyContinue
        if ($trackedProcess) {
            $trackedHost = Get-NativeRuntimeEnvValue -Name "INDTEXTS_HOST"
            $trackedPort = Get-NativeRuntimeEnvValue -Name "INDTEXTS_PORT"
            if (-not $trackedHost) {
                $trackedHost = $env:INDTEXTS_HOST
            }
            if (-not $trackedPort) {
                $trackedPort = $env:INDTEXTS_PORT
            }

            $trackedUrl = "http://${trackedHost}:${trackedPort}"
            try {
                $trackedHealth = Invoke-RestMethod -Uri "$trackedUrl/health" -TimeoutSec 5
                if ($trackedHealth.status -eq "healthy") {
                    Write-Host "[INFO] Draft to Take native runtime is already running at $trackedUrl"
                    if (-not $NoBrowser) {
                        Start-Process $trackedUrl
                    }
                    return
                }

                Write-Warning "Tracked native backend process $trackedPidText answered at $trackedUrl but is not healthy. Stopping it before restart."
                Stop-Process -Id $trackedPid -Force -ErrorAction SilentlyContinue
                Remove-Item -LiteralPath $pidPath -Force -ErrorAction SilentlyContinue
            } catch {
                Write-Warning "Tracked native backend process $trackedPidText did not answer health checks. Stopping it before restart."
                Stop-Process -Id $trackedPid -Force -ErrorAction SilentlyContinue
                Remove-Item -LiteralPath $pidPath -Force -ErrorAction SilentlyContinue
            }
        } else {
            Remove-Item -LiteralPath $pidPath -Force -ErrorAction SilentlyContinue
        }
    } else {
        Remove-Item -LiteralPath $pidPath -Force -ErrorAction SilentlyContinue
    }
}

if (-not $explicitPort -and (Test-PortListening -HostName $env:INDTEXTS_HOST -Port ([int]$env:INDTEXTS_PORT))) {
    $fallbackPort = Find-AvailableNativePort -HostName $env:INDTEXTS_HOST -StartPort ([int]$env:INDTEXTS_PORT) -EndPort (([int]$env:INDTEXTS_PORT) + 10)
    if ($fallbackPort -gt 0) {
        Write-Warning "Port $env:INDTEXTS_PORT is already in use on $env:INDTEXTS_HOST. Using $fallbackPort instead."
        $env:INDTEXTS_PORT = [string]$fallbackPort
    }
}

$baseUrl = "http://$($env:INDTEXTS_HOST):$($env:INDTEXTS_PORT)"

try {
    $existingHealth = Invoke-RestMethod -Uri "$baseUrl/health" -TimeoutSec 2
    if ($existingHealth.status -eq "healthy") {
        $knownNativeProcess = $false
        if (Test-Path -LiteralPath $pidPath) {
            $pidText = (Get-Content -LiteralPath $pidPath -Raw).Trim()
            if ($pidText) {
                $knownNativeProcess = [bool](Get-Process -Id ([int]$pidText) -ErrorAction SilentlyContinue)
            }
        }

        if ($knownNativeProcess) {
            Write-Host "[INFO] Draft to Take native runtime is already running at $baseUrl"
            Write-NativeRuntimeEnv
            if (-not $NoBrowser) {
                Start-Process $baseUrl
            }
            return
        }

        throw "A Draft to Take-compatible service is already answering at $baseUrl, but it is not tracked as the native runtime. Stop the other stack or pass -Port."
    }
} catch {
    if ($_.Exception.Message -like "*not tracked as the native runtime*") {
        throw
    }
}

if (Test-PortListening -HostName $env:INDTEXTS_HOST -Port ([int]$env:INDTEXTS_PORT)) {
    throw "Port $env:INDTEXTS_PORT is already in use on $env:INDTEXTS_HOST. Pass -Port or stop the other process."
}

Invoke-NativeModelDownload -RepoRoot $repoRoot -PythonExe $pythonExe

$args = @(
    "-m", "uvicorn",
    "backend.main:app",
    "--host", $env:INDTEXTS_HOST,
    "--port", $env:INDTEXTS_PORT
)

Write-Host "[INFO] Starting Draft to Take native runtime"
Write-Host "[INFO] URL: $baseUrl"
Write-Host "[INFO] Shared data: $env:DRAFT_TO_TAKE_SHARED_DIR"
Write-Host "[INFO] DeepSpeed: $env:INDTEXTS_USE_DEEPSPEED"

Write-NativeRuntimeEnv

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

try {
    $health = Wait-NativeHealth -BaseUrl $baseUrl -TimeoutSeconds 300 -ProcessId $process.Id -StdoutPath $logPath -StderrPath $errPath
    Write-Host "[OK] Draft to Take is healthy at $baseUrl"
    Write-Host "[OK] Model loaded: $($health.model_loaded)"
    Write-Host "[OK] Requested device: $($health.requested_device)"
    if (-not $NoBrowser) {
        Start-Process $baseUrl
    }
} catch {
    Write-Warning ($_.Exception.Message)
    Write-Host "[INFO] Backend log: $logPath"
    Write-Host "[INFO] Error log: $errPath"
    throw
}
