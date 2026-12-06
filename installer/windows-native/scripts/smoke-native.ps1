[CmdletBinding()]
param(
    [switch]$CheckRuntime,
    [switch]$CheckRunning
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

$requiredFiles = @(
    "pyproject.toml",
    "backend\main.py",
    "frontend\index.html",
    "frontend\src\modules\core.js",
    "installer\windows-native\README.md",
    "installer\windows-native\native.env.example",
    "installer\windows-native\scripts\bootstrap-runtime.ps1",
    "installer\windows-native\scripts\launch-native.ps1",
    "installer\windows-native\scripts\start-native.ps1",
    "installer\windows-native\scripts\stop-native.ps1",
    "installer\windows-native\scripts\diagnostics-native.ps1",
    "installer\windows-native\scripts\install-script-llm-runtime.ps1",
    "installer\windows-native\scripts\start-script-llm-native.ps1"
)

foreach ($relative in $requiredFiles) {
    $path = Join-Path $repoRoot $relative
    if (-not (Test-Path -LiteralPath $path)) {
        throw "Missing required native runtime file: $relative"
    }
}

$startScript = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\start-native.ps1")
if ($startScript -match "docker\s") {
    throw "start-native.ps1 should not shell out to Docker"
}
if ($startScript -notmatch "Test-NativeRuntimeImports") {
    throw "start-native.ps1 should verify native Python imports and repair stale runtime environments"
}
if ($startScript -match "Write-Error") {
    throw "start-native.ps1 should not use Write-Error in startup catch blocks because it can hide log paths under ErrorActionPreference=Stop"
}
if ($startScript -notmatch "start-script-llm-native\.ps1") {
    throw "start-native.ps1 should start the native Script LLM sidecar when the Qwen pack is enabled"
}

$launchScript = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\launch-native.ps1")
if ($launchScript -match "docker\s") {
    throw "launch-native.ps1 should not shell out to Docker"
}
if ($launchScript -notmatch "Test-NativeRuntimeImports") {
    throw "launch-native.ps1 should verify native Python imports and repair stale runtime environments"
}

$diagnosticsScript = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\diagnostics-native.ps1")
if ($diagnosticsScript -notmatch "Get-DiagnosticsCommandSource") {
    throw "diagnostics-native.ps1 should safely report missing tools without throwing"
}
if ($diagnosticsScript -notmatch "script-llm") {
    throw "diagnostics-native.ps1 should report native Script LLM sidecar state and logs"
}

$runtimeScript = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\lib\NativeRuntime.ps1")
if ($runtimeScript -notmatch "PIP_CACHE_DIR" -or $runtimeScript -notmatch "UV_CACHE_DIR" -or $runtimeScript -notmatch "Get-NativePipArgs") {
    throw "NativeRuntime.ps1 should route pip and uv caches through the app-owned native state directory"
}
if ($runtimeScript -notmatch 'INDTEXTS_PRETRAINED_MODELS_DIR" \(Join-Path \$modelsRoot "pretrained-native"\)') {
    throw "NativeRuntime.ps1 should isolate native SpeechBrain models from Docker-created Linux caches"
}
if ($runtimeScript -notmatch '\$nativeHfCache = Join-Path \$modelsRoot "hf-cache-native"') {
    throw "NativeRuntime.ps1 should isolate native Hugging Face metadata from Docker-created Linux caches"
}
$audioProcessingScript = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "backend\api\core\audio_processing.py")
if ($audioProcessingScript -notmatch "COPY_SKIP_CACHE" -or $audioProcessingScript -notmatch "_speechbrain_local_strategy") {
    throw "Native SpeechBrain downloads should copy files instead of requiring Windows symlink privileges"
}
if ($runtimeScript -notmatch "Test-NativeVenvIntegrity" -or $runtimeScript -notmatch "Remove-NativeVenv") {
    throw "NativeRuntime.ps1 should detect and remove incomplete native venvs such as installs missing pyvenv.cfg"
}

$bootstrapScript = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\bootstrap-runtime.ps1")
if ($bootstrapScript -notmatch "Get-NativePipArgs") {
    throw "bootstrap-runtime.ps1 should pass app-owned pip cache args to pip installs"
}
if ($bootstrapScript -notmatch "Test-NativeVenvIntegrity" -or $bootstrapScript -notmatch "Assert-LastNativeCommandSucceeded") {
    throw "bootstrap-runtime.ps1 should validate the native venv and fail fast when external install commands fail"
}

$omniBootstrapScript = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\bootstrap-omnivoice-runtime.ps1")
if ($omniBootstrapScript -notmatch "Get-NativePipArgs") {
    throw "bootstrap-omnivoice-runtime.ps1 should pass app-owned pip cache args to pip installs"
}

if ($env:INDTEXTS_USE_DEEPSPEED -ne "false") {
    throw "Native MVP should default INDTEXTS_USE_DEEPSPEED=false"
}

if ($CheckRuntime) {
    $pythonExe = Get-NativePythonPath -RepoRoot $repoRoot
    if (-not (Test-Path -LiteralPath $pythonExe)) {
        throw "Native Python runtime not found at $pythonExe"
    }

    if (-not (Test-NativeRuntimeImports -PythonExe $pythonExe -RequiredModules @("torch", "torchaudio", "fastapi", "uvicorn", "huggingface_hub", "numpy", "backend.main") -ShowDetails)) {
        throw "Native Python runtime is missing required imports"
    }
    & $pythonExe -c "import torch, numpy, huggingface_hub, backend.main; print('torch', torch.__version__); print('cuda_available', torch.cuda.is_available()); print('numpy', numpy.__version__); print('huggingface_hub', huggingface_hub.__version__)"
}

if ($CheckRunning) {
    Import-NativeRuntimeEnvFile
    $baseUrl = "http://$($env:INDTEXTS_HOST):$($env:INDTEXTS_PORT)"
    $health = Invoke-RestMethod -Uri "$baseUrl/health" -TimeoutSec 5
    if ($health.status -ne "healthy") {
        throw "Unexpected health status: $($health.status)"
    }
    Write-Host "[OK] Running health check passed at $baseUrl"
}

Write-Host "[OK] Native runtime smoke passed"
