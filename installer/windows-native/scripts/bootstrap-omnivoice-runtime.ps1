[CmdletBinding()]
param(
    [switch]$SkipTorch
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

$basePython = Get-NativePythonPath -RepoRoot $repoRoot
if (-not (Test-Path -LiteralPath $basePython)) {
    Write-Host "[INFO] Preparing base Draft to Take runtime before OmniVoice"
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "bootstrap-runtime.ps1") -SkipModelDownload
    if ($LASTEXITCODE -ne 0) {
        throw "Native runtime bootstrap failed"
    }
}

$venvPath = Get-NativeOmniVoiceVenvPath -RepoRoot $repoRoot
$pythonExe = Get-NativeOmniVoicePythonPath -RepoRoot $repoRoot

Write-Host "[INFO] OmniVoice native venv: $venvPath"
Write-Host "[INFO] Python package cache: $env:PIP_CACHE_DIR"

if (-not (Test-Path -LiteralPath $pythonExe)) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $venvPath) | Out-Null
    Write-Host "[INFO] Creating isolated OmniVoice runtime"
    & $basePython -m venv $venvPath
    if ($LASTEXITCODE -ne 0) {
        throw "Could not create OmniVoice runtime"
    }
}

$pipArgs = Get-NativePipArgs

Write-Host "[INFO] Installing OmniVoice packaging tools"
& $pythonExe -m pip install @pipArgs --upgrade pip setuptools wheel
if ($LASTEXITCODE -ne 0) {
    throw "Could not update OmniVoice packaging tools"
}

if (-not $SkipTorch) {
    Write-Host "[INFO] Installing CUDA PyTorch wheels for OmniVoice"
    & $pythonExe -m pip install @pipArgs `
        --index-url https://download.pytorch.org/whl/cu128 `
        --extra-index-url https://pypi.org/simple `
        torch==2.8.0+cu128 torchaudio==2.8.0+cu128
    if ($LASTEXITCODE -ne 0) {
        throw "Could not install OmniVoice PyTorch wheels"
    }
}

Write-Host "[INFO] Installing OmniVoice service dependencies"
& $pythonExe -m pip install @pipArgs omnivoice fastapi uvicorn pydantic "huggingface_hub>=0.36.0"
if ($LASTEXITCODE -ne 0) {
    throw "Could not install OmniVoice service dependencies"
}

Write-Host "[INFO] Verifying OmniVoice runtime imports"
& $pythonExe -c "import torch, torchaudio, fastapi, uvicorn, omnivoice; print('torch', torch.__version__); print('cuda_available', torch.cuda.is_available()); print('omnivoice ok')"
if ($LASTEXITCODE -ne 0) {
    throw "OmniVoice runtime import verification failed"
}

Register-NativeModelPacks -RepoRoot $repoRoot -RequestedPacks @("voice-forge")
Write-Host "[OK] OmniVoice native runtime is ready"
