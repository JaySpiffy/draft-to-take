[CmdletBinding()]
param(
    [switch]$Foreground
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

$pythonExe = Get-NativePythonPath -RepoRoot $repoRoot
if (-not (Test-Path -LiteralPath $pythonExe)) {
    Write-Host "[INFO] Preparing Draft to Take native runtime before Script LLM"
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "bootstrap-runtime.ps1") -SkipModelDownload
    if ($LASTEXITCODE -ne 0) {
        throw "Native runtime bootstrap failed"
    }
}

$serverPath = Get-NativeScriptLlmServerPath -RepoRoot $repoRoot
if (-not (Test-Path -LiteralPath $serverPath)) {
    Write-Host "[INFO] Preparing native Script LLM runtime"
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "install-script-llm-runtime.ps1")
    if ($LASTEXITCODE -ne 0) {
        throw "Native Script LLM runtime install failed"
    }

    $serverPath = Join-Path (Get-NativeScriptLlmRuntimeDir -RepoRoot $repoRoot) "llama-server.exe"
    $env:SCRIPT_LLM_SERVER_BIN = $serverPath
}

if (-not (Test-Path -LiteralPath $serverPath)) {
    throw "Native Script LLM runtime was prepared, but llama-server.exe was not found at $serverPath"
}

$serviceUrl = $env:INDTEXTS_SCRIPT_LLM_SERVICE_URL
if (-not $serviceUrl) {
    $serviceUrl = "http://127.0.0.1:8030"
    $env:INDTEXTS_SCRIPT_LLM_SERVICE_URL = $serviceUrl
}

$uri = [System.Uri]$serviceUrl
$hostName = $uri.Host
$port = $uri.Port
$pidPath = Get-NativeSidecarPidPath -Name "script-llm"
$logPath = Get-NativeSidecarLogPath -Name "script-llm"
$errPath = Get-NativeSidecarErrorLogPath -Name "script-llm"

try {
    $health = Invoke-RestMethod -Uri "$serviceUrl/health" -TimeoutSec 5
    if ($health.status -eq "ok") {
        Write-Host "[INFO] Script LLM native sidecar is already running at $serviceUrl"
        return
    }
} catch {
}

if (Test-PortListening -HostName $hostName -Port $port) {
    throw "Port $port is already in use on $hostName, but Script LLM did not answer at $serviceUrl."
}

$env:SCRIPT_LLM_HOST = $hostName
$env:SCRIPT_LLM_PORT = [string]$port
$env:SCRIPT_LLM_INNER_PORT = $(if ($env:SCRIPT_LLM_INNER_PORT) { $env:SCRIPT_LLM_INNER_PORT } else { "8031" })
$env:SCRIPT_LLM_MODEL_ROOT = $(if ($env:SCRIPT_LLM_MODEL_ROOT) { $env:SCRIPT_LLM_MODEL_ROOT } else { Join-Path $env:DRAFT_TO_TAKE_SHARED_DIR "models\llm" })
$env:SCRIPT_LLM_DEFAULT_MODEL = $(if ($env:SCRIPT_LLM_DEFAULT_MODEL) { $env:SCRIPT_LLM_DEFAULT_MODEL } else { "Qwen3-8B-Q4_K_M.gguf" })
$env:SCRIPT_LLM_AUTO_LOAD = $(if ($env:SCRIPT_LLM_AUTO_LOAD) { $env:SCRIPT_LLM_AUTO_LOAD } else { "true" })
$env:SCRIPT_LLM_AUTO_DOWNLOAD = $(if ($env:SCRIPT_LLM_AUTO_DOWNLOAD) { $env:SCRIPT_LLM_AUTO_DOWNLOAD } else { "true" })
$env:SCRIPT_LLM_MODEL_REPO_ID = $(if ($env:SCRIPT_LLM_MODEL_REPO_ID) { $env:SCRIPT_LLM_MODEL_REPO_ID } else { "Qwen/Qwen3-8B-GGUF" })
$env:SCRIPT_LLM_MODEL_REVISION = $(if ($env:SCRIPT_LLM_MODEL_REVISION) { $env:SCRIPT_LLM_MODEL_REVISION } else { "7c41481f57cb95916b40956ab2f0b139b296d974" })
$env:SCRIPT_LLM_MODEL_FILENAME = $(if ($env:SCRIPT_LLM_MODEL_FILENAME) { $env:SCRIPT_LLM_MODEL_FILENAME } else { "Qwen3-8B-Q4_K_M.gguf" })
$env:SCRIPT_LLM_CTX_SIZE = $(if ($env:SCRIPT_LLM_CTX_SIZE) { $env:SCRIPT_LLM_CTX_SIZE } else { "10000" })
$env:SCRIPT_LLM_GPU_LAYERS = $(if ($env:SCRIPT_LLM_GPU_LAYERS) { $env:SCRIPT_LLM_GPU_LAYERS } else { "-1" })
$env:SCRIPT_LLM_PARALLEL = $(if ($env:SCRIPT_LLM_PARALLEL) { $env:SCRIPT_LLM_PARALLEL } else { "1" })
$env:SCRIPT_LLM_LOAD_TIMEOUT_SECONDS = $(if ($env:SCRIPT_LLM_LOAD_TIMEOUT_SECONDS) { $env:SCRIPT_LLM_LOAD_TIMEOUT_SECONDS } else { "300" })
$env:SCRIPT_LLM_REQUEST_TIMEOUT_SECONDS = $(if ($env:SCRIPT_LLM_REQUEST_TIMEOUT_SECONDS) { $env:SCRIPT_LLM_REQUEST_TIMEOUT_SECONDS } else { "180" })
$env:SCRIPT_LLM_DISABLE_THINKING = $(if ($env:SCRIPT_LLM_DISABLE_THINKING) { $env:SCRIPT_LLM_DISABLE_THINKING } else { "true" })
$env:SCRIPT_LLM_SERVER_BIN = $serverPath
$env:PYTHONUNBUFFERED = "1"
$env:PYTHONPATH = "$repoRoot;$($env:PYTHONPATH)"

$serviceScript = Join-Path $repoRoot "docker\script_llm_service.py"
if (-not (Test-Path -LiteralPath $serviceScript)) {
    throw "Script LLM service script was not found at $serviceScript"
}

$args = @($serviceScript)
Write-Host "[INFO] Starting Script LLM native sidecar at $serviceUrl"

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
    if (-not (Get-Process -Id $process.Id -ErrorAction SilentlyContinue)) {
        Write-Host "[INFO] Script LLM log: $logPath"
        Write-Host "[INFO] Script LLM error log: $errPath"
        throw "Script LLM process exited before becoming ready."
    }

    try {
        $health = Invoke-RestMethod -Uri "$serviceUrl/health" -TimeoutSec 5
        if ($health.status -eq "ok") {
            Write-Host "[OK] Script LLM sidecar is ready at $serviceUrl"
            return
        }
    } catch {
        Start-Sleep -Seconds 2
    }
}

Write-Host "[INFO] Script LLM log: $logPath"
Write-Host "[INFO] Script LLM error log: $errPath"
throw "Timed out waiting for Script LLM at $serviceUrl"
