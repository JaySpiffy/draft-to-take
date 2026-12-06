[CmdletBinding()]
param()

$ErrorActionPreference = "Continue"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot
Import-NativeRuntimeEnvFile

$pythonExe = Get-NativePythonPath -RepoRoot $repoRoot
$baseUrl = "http://$($env:INDTEXTS_HOST):$($env:INDTEXTS_PORT)"

function Get-DiagnosticsCommandSource {
    param([string]$Name)

    $command = Get-Command $Name -ErrorAction SilentlyContinue
    if ($command -and $command.Source) {
        return $command.Source
    }

    return "(not found)"
}

Write-Host "Draft to Take native diagnostics"
Write-Host "Repo: $repoRoot"
Write-Host "Shared data: $env:DRAFT_TO_TAKE_SHARED_DIR"
Write-Host "Native venv: $(Get-NativeVenvPath -RepoRoot $repoRoot)"
Write-Host "OmniVoice venv: $(Get-NativeOmniVoiceVenvPath -RepoRoot $repoRoot)"
Write-Host "MOSS SFX venv: $(Get-NativeMossSfxVenvPath -RepoRoot $repoRoot)"
Write-Host "ACE music venv: $(Get-NativeAceMusicVenvPath -RepoRoot $repoRoot)"
Write-Host "Script LLM runtime: $(Get-NativeScriptLlmRuntimeDir -RepoRoot $repoRoot)"
Write-Host "Script LLM server: $(Get-NativeScriptLlmServerPath -RepoRoot $repoRoot)"
Write-Host "Model path: $env:INDTEXTS_MODEL_PATH"
Write-Host "Runtime URL: $baseUrl"
Write-Host "Script LLM URL: $env:INDTEXTS_SCRIPT_LLM_SERVICE_URL"
Write-Host "OmniVoice URL: $env:INDTEXTS_OMNIVOICE_SERVICE_URL"
Write-Host "MOSS SFX URL: $env:INDTEXTS_SFX_SERVICE_URL"
Write-Host "ACE music URL: $env:INDTEXTS_MUSIC_SERVICE_URL"
Write-Host ""

Write-Host "Native process"
$pidPath = Get-NativePidPath
if (Test-Path -LiteralPath $pidPath) {
    $pidText = (Get-Content -LiteralPath $pidPath -Raw).Trim()
    Write-Host "pid file: $pidPath"
    Write-Host "pid: $pidText"
    if ($pidText) {
        $pidValue = 0
        if ([int]::TryParse($pidText, [ref]$pidValue)) {
            $process = Get-Process -Id $pidValue -ErrorAction SilentlyContinue
            if ($process) {
                $process | Select-Object Id, ProcessName, StartTime, CPU, Path | Format-List
            } else {
                Write-Host "process: not running"
            }
        } else {
            Write-Host "process: invalid pid file"
        }
    }
} else {
    Write-Host "pid file not found: $pidPath"
}
Write-Host ""

Write-Host "Port listeners"
foreach ($port in @($env:INDTEXTS_PORT, "3000", "3001", "8010", "8020", "8030", "8040")) {
    if (-not $port) {
        continue
    }
    Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue |
        Select-Object LocalAddress, LocalPort, OwningProcess |
        Format-Table -AutoSize
}
Write-Host ""

Write-Host "Tools"
Write-Host "uv: $(Get-DiagnosticsCommandSource -Name "uv")"
Write-Host "ffmpeg: $(Get-DiagnosticsCommandSource -Name "ffmpeg")"
Write-Host "python: $pythonExe"
Write-Host ""

if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
    Write-Host "NVIDIA"
    & nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader
    Write-Host ""
} else {
    Write-Host "NVIDIA: nvidia-smi not found"
    Write-Host ""
}

if (Test-Path -LiteralPath $pythonExe) {
    Write-Host "Python runtime"
    if (Test-NativeRuntimeImports -PythonExe $pythonExe -ShowDetails) {
        Write-Host "required imports: ready"
        & $pythonExe -c "import sys, torch, numpy; print(sys.version); print('torch', torch.__version__); print('cuda_available', torch.cuda.is_available()); print('numpy', numpy.__version__)"
    } else {
        Write-Host "required imports: missing or broken"
        & $pythonExe -c "import sys; print(sys.version)"
    }
    & $pythonExe -m pip check
    Write-Host ""
} else {
    Write-Host "Python runtime not bootstrapped yet"
    Write-Host ""
}

$omniPython = Get-NativeOmniVoicePythonPath -RepoRoot $repoRoot
if (Test-Path -LiteralPath $omniPython) {
    Write-Host "OmniVoice runtime"
    & $omniPython -c "import torch; print('torch', torch.__version__); print('cuda_available', torch.cuda.is_available())"
    & $omniPython -m pip check
    Write-Host ""
} else {
    Write-Host "OmniVoice runtime not bootstrapped yet"
    Write-Host ""
}

try {
    Write-Host "Health"
    Invoke-RestMethod -Uri "$baseUrl/health" -TimeoutSec 5 | ConvertTo-Json -Depth 8
} catch {
    Write-Host "Health unavailable: $($_.Exception.Message)"
}

Write-Host ""
try {
    Write-Host "Script LLM health"
    Invoke-RestMethod -Uri "$env:INDTEXTS_SCRIPT_LLM_SERVICE_URL/health" -TimeoutSec 5 | ConvertTo-Json -Depth 8
} catch {
    Write-Host "Script LLM health unavailable: $($_.Exception.Message)"
}

Write-Host ""
try {
    Write-Host "OmniVoice status"
    Invoke-RestMethod -Uri "$env:INDTEXTS_OMNIVOICE_SERVICE_URL/status" -TimeoutSec 5 | ConvertTo-Json -Depth 8
} catch {
    Write-Host "OmniVoice status unavailable: $($_.Exception.Message)"
}

Write-Host ""
try {
    Write-Host "MOSS-SoundEffect status"
    Invoke-RestMethod -Uri "$env:INDTEXTS_SFX_SERVICE_URL/status" -TimeoutSec 5 | ConvertTo-Json -Depth 8
} catch {
    Write-Host "MOSS-SoundEffect status unavailable: $($_.Exception.Message)"
}

Write-Host ""
try {
    Write-Host "ACE-Step music status"
    Invoke-RestMethod -Uri "$env:INDTEXTS_MUSIC_SERVICE_URL/status" -TimeoutSec 5 | ConvertTo-Json -Depth 8
} catch {
    Write-Host "ACE-Step status unavailable: $($_.Exception.Message)"
}

Write-Host ""
Write-Host "Logs"
Write-Host "stdout: $(Get-NativeLogPath)"
Write-Host "stderr: $(Get-NativeErrorLogPath)"
Write-Host "script-llm stdout: $(Get-NativeSidecarLogPath -Name "script-llm")"
Write-Host "script-llm stderr: $(Get-NativeSidecarErrorLogPath -Name "script-llm")"
Write-Host "omnivoice stdout: $(Get-NativeSidecarLogPath -Name "omnivoice")"
Write-Host "omnivoice stderr: $(Get-NativeSidecarErrorLogPath -Name "omnivoice")"
Write-Host "moss-sfx stdout: $(Get-NativeSidecarLogPath -Name "moss-sfx")"
Write-Host "moss-sfx stderr: $(Get-NativeSidecarErrorLogPath -Name "moss-sfx")"
Write-Host "ace-music stdout: $(Get-NativeSidecarLogPath -Name "ace-music")"
Write-Host "ace-music stderr: $(Get-NativeSidecarErrorLogPath -Name "ace-music")"

Write-Host ""
Write-Host "Backend stderr tail"
Get-NativeLogTail -Path (Get-NativeErrorLogPath) -Lines 120 | ForEach-Object { Write-Host $_ }

Write-Host ""
Write-Host "Backend stdout tail"
Get-NativeLogTail -Path (Get-NativeLogPath) -Lines 120 | ForEach-Object { Write-Host $_ }

Write-Host ""
Write-Host "Script LLM stderr tail"
Get-NativeLogTail -Path (Get-NativeSidecarErrorLogPath -Name "script-llm") -Lines 80 | ForEach-Object { Write-Host $_ }

Write-Host ""
Write-Host "Script LLM stdout tail"
Get-NativeLogTail -Path (Get-NativeSidecarLogPath -Name "script-llm") -Lines 80 | ForEach-Object { Write-Host $_ }

Write-Host ""
Write-Host "OmniVoice stderr tail"
Get-NativeLogTail -Path (Get-NativeSidecarErrorLogPath -Name "omnivoice") -Lines 80 | ForEach-Object { Write-Host $_ }

Write-Host ""
Write-Host "OmniVoice stdout tail"
Get-NativeLogTail -Path (Get-NativeSidecarLogPath -Name "omnivoice") -Lines 80 | ForEach-Object { Write-Host $_ }

Write-Host ""
Write-Host "MOSS-SoundEffect stderr tail"
Get-NativeLogTail -Path (Get-NativeSidecarErrorLogPath -Name "moss-sfx") -Lines 80 | ForEach-Object { Write-Host $_ }

Write-Host ""
Write-Host "ACE-Step stderr tail"
Get-NativeLogTail -Path (Get-NativeSidecarErrorLogPath -Name "ace-music") -Lines 80 | ForEach-Object { Write-Host $_ }
