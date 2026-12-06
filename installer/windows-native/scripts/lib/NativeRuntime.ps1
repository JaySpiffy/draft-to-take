Set-StrictMode -Version Latest

function Get-DraftToTakeRepoRoot {
    return (Resolve-Path (Join-Path $PSScriptRoot "..\..\..\..")).Path
}

function Get-NativeRuntimeRoot {
    param([string]$RepoRoot)

    if ($env:DRAFT_TO_TAKE_NATIVE_RUNTIME_DIR) {
        return $env:DRAFT_TO_TAKE_NATIVE_RUNTIME_DIR
    }

    return (Join-Path $RepoRoot ".runtime\windows-native")
}

function Get-NativeVenvPath {
    param([string]$RepoRoot)

    if ($env:DRAFT_TO_TAKE_NATIVE_VENV) {
        return $env:DRAFT_TO_TAKE_NATIVE_VENV
    }

    return (Join-Path (Get-NativeRuntimeRoot -RepoRoot $RepoRoot) ".venv")
}

function Get-NativePythonPath {
    param([string]$RepoRoot)

    return (Join-Path (Get-NativeVenvPath -RepoRoot $RepoRoot) "Scripts\python.exe")
}

function Test-NativeVenvIntegrity {
    param(
        [string]$RepoRoot,
        [switch]$ShowDetails
    )

    $venvPath = Get-NativeVenvPath -RepoRoot $RepoRoot
    $pythonPath = Get-NativePythonPath -RepoRoot $RepoRoot
    $configPath = Join-Path $venvPath "pyvenv.cfg"

    if (-not (Test-Path -LiteralPath $venvPath)) {
        if ($ShowDetails) {
            Write-Warning "Native virtual environment was not found at $venvPath"
        }
        return $false
    }

    if (-not (Test-Path -LiteralPath $configPath)) {
        if ($ShowDetails) {
            Write-Warning "Native virtual environment is missing pyvenv.cfg at $configPath"
        }
        return $false
    }

    if (-not (Test-Path -LiteralPath $pythonPath)) {
        if ($ShowDetails) {
            Write-Warning "Native Python executable was not found at $pythonPath"
        }
        return $false
    }

    $probeScript = "import json, sys; print(json.dumps({'major': sys.version_info.major, 'minor': sys.version_info.minor, 'executable': sys.executable, 'prefix': sys.prefix, 'base_prefix': sys.base_prefix}))"

    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $pythonPath
    $startInfo.Arguments = "-c `"$probeScript`""
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $startInfo
    [void]$process.Start()
    $stdout = $process.StandardOutput.ReadToEnd()
    $stderr = $process.StandardError.ReadToEnd()
    $process.WaitForExit()

    if ($process.ExitCode -ne 0) {
        if ($ShowDetails) {
            $details = @(@($stderr, $stdout) | Where-Object { $_ } | ForEach-Object { $_.Trim() })
            if ($details.Count -gt 0) {
                Write-Warning ($details -join [Environment]::NewLine)
            } else {
                Write-Warning "Native Python probe failed for $pythonPath"
            }
        }
        return $false
    }

    try {
        $version = $stdout | ConvertFrom-Json
    } catch {
        if ($ShowDetails) {
            Write-Warning "Native Python probe returned invalid JSON: $stdout"
        }
        return $false
    }

    if ($version.major -ne 3 -or $version.minor -ne 10) {
        if ($ShowDetails) {
            Write-Warning "Draft to Take native runtime requires Python 3.10, but the existing venv uses Python $($version.major).$($version.minor) at $($version.executable)."
        }
        return $false
    }

    return $true
}

function Remove-NativeVenv {
    param(
        [string]$RepoRoot,
        [string]$Reason = "Native virtual environment is corrupted"
    )

    $venvPath = Get-NativeVenvPath -RepoRoot $RepoRoot
    if (-not (Test-Path -LiteralPath $venvPath)) {
        return
    }

    $runtimeRoot = Get-NativeRuntimeRoot -RepoRoot $RepoRoot
    $resolvedVenv = (Resolve-Path -LiteralPath $venvPath -ErrorAction Stop).Path
    $resolvedRuntimeRoot = (Resolve-Path -LiteralPath $runtimeRoot -ErrorAction Stop).Path

    if (-not $resolvedVenv.StartsWith($resolvedRuntimeRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to remove native venv outside runtime root: $resolvedVenv"
    }

    Write-Warning "$Reason. Removing only the local runtime venv at $resolvedVenv and rebuilding it."
    Remove-Item -LiteralPath $resolvedVenv -Recurse -Force -ErrorAction Stop
}

function Test-NativeRuntimeImports {
    param(
        [string]$PythonExe,
        [string[]]$RequiredModules = @("torch", "torchaudio", "fastapi", "uvicorn", "huggingface_hub", "numpy"),
        [switch]$ShowDetails
    )

    if (-not $PythonExe -or -not (Test-Path -LiteralPath $PythonExe)) {
        if ($ShowDetails) {
            Write-Warning "Native Python executable was not found at $PythonExe"
        }
        return $false
    }

    $moduleJson = ConvertTo-Json -InputObject @($RequiredModules) -Compress
    $moduleJsonBase64 = [System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($moduleJson))
    $checkScript = @"
import base64
import importlib.util
import json
import sys

required = json.loads(base64.b64decode("$moduleJsonBase64").decode("utf-8"))
missing = [name for name in required if importlib.util.find_spec(name) is None]
if missing:
    print("Missing Python modules: " + ", ".join(missing), file=sys.stderr)
    raise SystemExit(1)
print("Native Python imports ready: " + ", ".join(required))
"@

    $checkPath = $null
    try {
        try {
            $tempRoot = Get-NativeStateDir
        } catch {
            $tempRoot = [System.IO.Path]::GetTempPath()
        }

        $checkPath = Join-Path $tempRoot ("native-runtime-import-check-{0}.py" -f ([System.Guid]::NewGuid().ToString("N")))
        Set-Content -LiteralPath $checkPath -Value $checkScript -Encoding UTF8

        $startInfo = New-Object System.Diagnostics.ProcessStartInfo
        $startInfo.FileName = $PythonExe
        $startInfo.Arguments = "`"$checkPath`""
        $startInfo.RedirectStandardOutput = $true
        $startInfo.RedirectStandardError = $true
        $startInfo.UseShellExecute = $false
        $startInfo.CreateNoWindow = $true

        $process = New-Object System.Diagnostics.Process
        $process.StartInfo = $startInfo
        [void]$process.Start()
        $stdout = $process.StandardOutput.ReadToEnd()
        $stderr = $process.StandardError.ReadToEnd()
        $process.WaitForExit()

        if ($process.ExitCode -ne 0) {
            if ($ShowDetails) {
                $details = @(@($stderr, $stdout) | Where-Object { $_ } | ForEach-Object { $_.Trim() })
                if ($details.Count -gt 0) {
                    Write-Warning ($details -join [Environment]::NewLine)
                }
            }
            return $false
        }

        return $true
    } finally {
        if ($checkPath -and (Test-Path -LiteralPath $checkPath)) {
            Remove-Item -LiteralPath $checkPath -Force -ErrorAction SilentlyContinue
        }
    }
}

function Get-NativeOmniVoiceVenvPath {
    param([string]$RepoRoot)

    if ($env:DRAFT_TO_TAKE_OMNIVOICE_VENV) {
        return $env:DRAFT_TO_TAKE_OMNIVOICE_VENV
    }

    return (Join-Path (Get-NativeRuntimeRoot -RepoRoot $RepoRoot) "omnivoice-venv")
}

function Get-NativeOmniVoicePythonPath {
    param([string]$RepoRoot)

    return (Join-Path (Get-NativeOmniVoiceVenvPath -RepoRoot $RepoRoot) "Scripts\python.exe")
}

function Get-NativeMossSfxVenvPath {
    param([string]$RepoRoot)

    return (Join-Path (Get-NativeRuntimeRoot -RepoRoot $RepoRoot) "moss-sfx-venv")
}

function Get-NativeMossSfxPythonPath {
    param([string]$RepoRoot)

    return (Join-Path (Get-NativeMossSfxVenvPath -RepoRoot $RepoRoot) "Scripts\python.exe")
}

function Get-NativeAceMusicVenvPath {
    param([string]$RepoRoot)

    return (Join-Path (Get-NativeRuntimeRoot -RepoRoot $RepoRoot) "ace-music-venv")
}

function Get-NativeAceMusicPythonPath {
    param([string]$RepoRoot)

    return (Join-Path (Get-NativeAceMusicVenvPath -RepoRoot $RepoRoot) "Scripts\python.exe")
}

function Get-NativeUpstreamSourcePath {
    param(
        [string]$RepoRoot,
        [string]$Name
    )

    return (Join-Path (Get-NativeRuntimeRoot -RepoRoot $RepoRoot) "upstream\$Name")
}

function Get-NativeScriptLlmRuntimeDir {
    param([string]$RepoRoot)

    if ($env:DRAFT_TO_TAKE_SCRIPT_LLM_RUNTIME_DIR) {
        return $env:DRAFT_TO_TAKE_SCRIPT_LLM_RUNTIME_DIR
    }

    return (Join-Path (Get-NativeRuntimeRoot -RepoRoot $RepoRoot) "script-llm")
}

function Get-NativeScriptLlmServerPath {
    param([string]$RepoRoot)

    if ($env:SCRIPT_LLM_SERVER_BIN) {
        return $env:SCRIPT_LLM_SERVER_BIN
    }

    return (Join-Path (Get-NativeScriptLlmRuntimeDir -RepoRoot $RepoRoot) "llama-server.exe")
}

function Add-NativeToolPath {
    param([string]$Path)

    if ((Test-Path -LiteralPath $Path) -and ($env:PATH -notlike "*$Path*")) {
        $env:PATH = "$Path;$env:PATH"
    }
}

function Import-NativeEnvFile {
    param([string]$RepoRoot)

    $envPath = Join-Path $RepoRoot ".env.native"
    Import-KeyValueEnvFile -Path $envPath
}

function Import-KeyValueEnvFile {
    param([string]$Path)

    if (-not (Test-Path -LiteralPath $Path)) {
        return
    }

    Get-Content -LiteralPath $Path | ForEach-Object {
        $line = $_.Trim()
        if (-not $line -or $line.StartsWith("#")) {
            return
        }

        $parts = $line.Split("=", 2)
        if ($parts.Count -ne 2) {
            return
        }

        [Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), "Process")
    }
}

function Import-NativeRuntimeEnvFile {
    $envPath = Get-NativeRuntimeEnvPath
    Import-KeyValueEnvFile -Path $envPath
}

function Set-DefaultEnv {
    param(
        [string]$Name,
        [string]$Value
    )

    if (-not [Environment]::GetEnvironmentVariable($Name, "Process")) {
        [Environment]::SetEnvironmentVariable($Name, $Value, "Process")
    }
}

function Get-NativePipArgs {
    if (-not $env:PIP_CACHE_DIR) {
        Set-DefaultEnv "PIP_CACHE_DIR" (Join-Path (Get-NativeStateDir) "pip-cache")
        New-Item -ItemType Directory -Force -Path $env:PIP_CACHE_DIR | Out-Null
    }

    return @("--cache-dir", $env:PIP_CACHE_DIR, "--disable-pip-version-check", "--no-input")
}

function Test-EnvTruthy {
    param([string]$Value)

    if (-not $Value) {
        return $false
    }

    return @("1", "true", "yes", "on") -contains $Value.Trim().ToLowerInvariant()
}

function Invoke-NativeModelDownload {
    param(
        [string]$RepoRoot,
        [string]$PythonExe
    )

    if (-not (Test-EnvTruthy -Value $env:INDTEXTS_AUTO_DOWNLOAD_MODELS)) {
        Write-Host "[INFO] Model auto-download disabled. Expecting checkpoints in $env:INDTEXTS_MODEL_PATH"
        return
    }

    $downloadScript = Join-Path $RepoRoot "docker\download_models.py"
    if (-not (Test-Path -LiteralPath $downloadScript)) {
        throw "Model download script not found at $downloadScript"
    }

    Write-Host "[INFO] Ensuring IndexTTS2 checkpoints are present in $env:INDTEXTS_MODEL_PATH"
    & $PythonExe $downloadScript --model-dir $env:INDTEXTS_MODEL_PATH --repo-id $env:INDTEXTS_MODEL_REPO
    if ($LASTEXITCODE -ne 0) {
        throw "IndexTTS2 checkpoint download failed"
    }
}

function Initialize-NativeEnvironment {
    param([string]$RepoRoot)

    Import-NativeEnvFile -RepoRoot $RepoRoot

    Add-NativeToolPath -Path (Join-Path $RepoRoot "runtime\tools\uv")
    Add-NativeToolPath -Path (Join-Path $RepoRoot "runtime\tools\ffmpeg")

    $sharedRoot = $env:DRAFT_TO_TAKE_SHARED_DIR
    if (-not $sharedRoot) {
        $sharedRoot = Join-Path $env:USERPROFILE "DraftToTake\shared"
        $env:DRAFT_TO_TAKE_SHARED_DIR = $sharedRoot
    }

    $audioRoot = Join-Path $sharedRoot "audio"
    $modelsRoot = Join-Path $sharedRoot "models"
    $dataRoot = Join-Path $sharedRoot "data"
    $checkpointRoot = Join-Path $modelsRoot "checkpoints"

    Set-DefaultEnv "INDTEXTS_HOST" "127.0.0.1"
    Set-DefaultEnv "INDTEXTS_PORT" "3000"
    Set-DefaultEnv "INDTEXTS_USE_GPU" "true"
    Set-DefaultEnv "INDTEXTS_DEVICE" "auto"
    Set-DefaultEnv "INDTEXTS_USE_FP16" "auto"
    Set-DefaultEnv "INDTEXTS_USE_DEEPSPEED" "false"
    Set-DefaultEnv "DRAFT_TO_TAKE_RUNTIME_MODE" "native"
    Set-DefaultEnv "DRAFT_TO_TAKE_DISTRIBUTION_TIER" "free-beta"
    Set-DefaultEnv "INDTEXTS_VOICE_DESIGNER_PROVIDER" "omnivoice"
    Set-DefaultEnv "INDTEXTS_AUTO_DOWNLOAD_MODELS" "true"
    Set-DefaultEnv "INDTEXTS_MODEL_REPO" "IndexTeam/IndexTTS-2"
    Set-DefaultEnv "INDTEXTS_MODEL_PATH" $checkpointRoot
    Set-DefaultEnv "INDTEXTS_SFX_SERVICE_URL" "http://127.0.0.1:8020"
    Set-DefaultEnv "INDTEXTS_MUSIC_SERVICE_URL" "http://127.0.0.1:8040"
    Set-DefaultEnv "INDTEXTS_SFX_SERVICE_TIMEOUT" "900"
    Set-DefaultEnv "PYTHONUTF8" "1"
    Set-DefaultEnv "PYTHONIOENCODING" "utf-8"
    Set-DefaultEnv "PIP_DISABLE_PIP_VERSION_CHECK" "1"
    Set-DefaultEnv "PIP_NO_INPUT" "1"
    Set-DefaultEnv "PIP_CACHE_DIR" (Join-Path (Get-NativeStateDir) "pip-cache")
    Set-DefaultEnv "UV_CACHE_DIR" (Join-Path (Get-NativeStateDir) "uv-cache")
    Set-DefaultEnv "UV_PYTHON_INSTALL_DIR" (Join-Path (Get-NativeRuntimeRoot -RepoRoot $RepoRoot) "python")

    Set-DefaultEnv "INDTEXTS_UPLOAD_DIR" (Join-Path $audioRoot "uploads")
    Set-DefaultEnv "INDTEXTS_OUTPUT_DIR" (Join-Path $audioRoot "outputs")
    Set-DefaultEnv "INDTEXTS_TEMP_DIR" (Join-Path $audioRoot "temp")
    Set-DefaultEnv "INDTEXTS_SPEAKERS_DIR" (Join-Path $audioRoot "speakers")
    Set-DefaultEnv "INDTEXTS_SOURCE_CLIPS_DIR" (Join-Path $audioRoot "source_clips")
    Set-DefaultEnv "INDTEXTS_SFX_ASSETS_DIR" (Join-Path $audioRoot "sfx")
    Set-DefaultEnv "INDTEXTS_AMBIENCE_ASSETS_DIR" (Join-Path $audioRoot "ambience")
    Set-DefaultEnv "INDTEXTS_MUSIC_ASSETS_DIR" (Join-Path $audioRoot "music")
    Set-DefaultEnv "INDTEXTS_AUDIO_TOOLS_DIR" (Join-Path $audioRoot "audio_tools")
    Set-DefaultEnv "INDTEXTS_TEMP_CONVERSATION_DIR" (Join-Path $audioRoot "temp_conversation_segments")
    Set-DefaultEnv "INDTEXTS_PROJECT_SAVES_DIR" (Join-Path $dataRoot "project_saves")
    Set-DefaultEnv "INDTEXTS_TIMELINE_PROJECTS_DIR" (Join-Path $dataRoot "timeline_projects")
    Set-DefaultEnv "INDTEXTS_APP_SETTINGS_FILE" (Join-Path $dataRoot "app_settings.json")
    Set-DefaultEnv "INDTEXTS_APP_SETTINGS_KEY_FILE" (Join-Path $dataRoot "app_settings.key")
    # SpeechBrain writes symlink-backed snapshots that are not portable between
    # Linux containers and native Windows. Keep the native cache isolated.
    Set-DefaultEnv "INDTEXTS_PRETRAINED_MODELS_DIR" (Join-Path $modelsRoot "pretrained-native")
    $nativeHfCache = Join-Path $modelsRoot "hf-cache-native"
    Set-DefaultEnv "INDTEXTS_HF_CACHE_DIR" $nativeHfCache
    Set-DefaultEnv "HF_HOME" $nativeHfCache
    Set-DefaultEnv "HF_HUB_CACHE" $nativeHfCache

    Set-DefaultEnv "INDTEXTS_SCRIPT_LLM_SERVICE_URL" "http://127.0.0.1:8030"
    Set-DefaultEnv "INDTEXTS_OMNIVOICE_SERVICE_URL" "http://127.0.0.1:8010"
    Set-DefaultEnv "INDTEXTS_SFX_SERVICE_URL" "http://127.0.0.1:8020"
    Set-DefaultEnv "SCRIPT_LLM_HOST" "127.0.0.1"
    Set-DefaultEnv "SCRIPT_LLM_PORT" "8030"
    Set-DefaultEnv "SCRIPT_LLM_INNER_PORT" "8031"
    Set-DefaultEnv "SCRIPT_LLM_MODEL_ROOT" (Join-Path $modelsRoot "llm")
    Set-DefaultEnv "SCRIPT_LLM_DEFAULT_MODEL" "Qwen3-8B-Q4_K_M.gguf"
    Set-DefaultEnv "SCRIPT_LLM_AUTO_LOAD" "true"
    Set-DefaultEnv "SCRIPT_LLM_AUTO_DOWNLOAD" "true"
    Set-DefaultEnv "SCRIPT_LLM_MODEL_REPO_ID" "Qwen/Qwen3-8B-GGUF"
    Set-DefaultEnv "SCRIPT_LLM_MODEL_REVISION" "7c41481f57cb95916b40956ab2f0b139b296d974"
    Set-DefaultEnv "SCRIPT_LLM_MODEL_FILENAME" "Qwen3-8B-Q4_K_M.gguf"
    Set-DefaultEnv "SCRIPT_LLM_CTX_SIZE" "10000"
    Set-DefaultEnv "SCRIPT_LLM_GPU_LAYERS" "-1"
    Set-DefaultEnv "SCRIPT_LLM_PARALLEL" "1"
    Set-DefaultEnv "SCRIPT_LLM_LOAD_TIMEOUT_SECONDS" "300"
    Set-DefaultEnv "SCRIPT_LLM_REQUEST_TIMEOUT_SECONDS" "180"
    Set-DefaultEnv "SCRIPT_LLM_DISABLE_THINKING" "true"
    Set-DefaultEnv "SCRIPT_LLM_SERVER_BIN" (Get-NativeScriptLlmServerPath -RepoRoot $RepoRoot)

    $env:PYTHONPATH = "$RepoRoot;$($env:PYTHONPATH)"

    Initialize-NativeFolders
}

function Initialize-NativeFolders {
    $folders = @(
        $env:DRAFT_TO_TAKE_SHARED_DIR,
        (Join-Path $env:DRAFT_TO_TAKE_SHARED_DIR "models"),
        $env:INDTEXTS_MODEL_PATH,
        (Join-Path $env:DRAFT_TO_TAKE_SHARED_DIR "models\llm"),
        $env:SCRIPT_LLM_MODEL_ROOT,
        $env:INDTEXTS_HF_CACHE_DIR,
        $env:INDTEXTS_PRETRAINED_MODELS_DIR,
        (Join-Path $env:DRAFT_TO_TAKE_SHARED_DIR "audio"),
        $env:INDTEXTS_UPLOAD_DIR,
        $env:INDTEXTS_OUTPUT_DIR,
        $env:INDTEXTS_TEMP_DIR,
        $env:INDTEXTS_SPEAKERS_DIR,
        $env:INDTEXTS_SOURCE_CLIPS_DIR,
        $env:INDTEXTS_SFX_ASSETS_DIR,
        $env:INDTEXTS_AMBIENCE_ASSETS_DIR,
        $env:INDTEXTS_MUSIC_ASSETS_DIR,
        $env:INDTEXTS_AUDIO_TOOLS_DIR,
        $env:INDTEXTS_TEMP_CONVERSATION_DIR,
        (Join-Path $env:DRAFT_TO_TAKE_SHARED_DIR "data"),
        $env:INDTEXTS_PROJECT_SAVES_DIR,
        $env:INDTEXTS_TIMELINE_PROJECTS_DIR,
        $env:PIP_CACHE_DIR,
        $env:UV_CACHE_DIR,
        $env:UV_PYTHON_INSTALL_DIR,
        (Get-NativeScriptLlmRuntimeDir -RepoRoot $RepoRoot)
    )

    foreach ($folder in $folders) {
        if ($folder) {
            New-Item -ItemType Directory -Force -Path $folder | Out-Null
        }
    }
}

function Get-NativeStateDir {
    $stateDir = Join-Path $env:USERPROFILE "DraftToTake\native"
    New-Item -ItemType Directory -Force -Path $stateDir | Out-Null
    return $stateDir
}

function Get-NativePidPath {
    return (Join-Path (Get-NativeStateDir) "backend.pid")
}

function Get-NativeLogPath {
    return (Join-Path (Get-NativeStateDir) "backend.log")
}

function Get-NativeErrorLogPath {
    return (Join-Path (Get-NativeStateDir) "backend.err.log")
}

function Get-NativeRuntimeEnvPath {
    return (Join-Path (Get-NativeStateDir) "runtime.env")
}

function Get-NativeRuntimeEnvValue {
    param([string]$Name)

    $envPath = Get-NativeRuntimeEnvPath
    if (-not (Test-Path -LiteralPath $envPath)) {
        return $null
    }

    foreach ($line in Get-Content -LiteralPath $envPath) {
        $trimmed = $line.Trim()
        if (-not $trimmed -or $trimmed.StartsWith("#")) {
            continue
        }

        $parts = $trimmed.Split("=", 2)
        if ($parts.Count -eq 2 -and $parts[0].Trim() -eq $Name) {
            return $parts[1].Trim()
        }
    }

    return $null
}

function Initialize-NativeLogFile {
    param([string]$Path)

    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Path) | Out-Null
    if (-not (Test-Path -LiteralPath $Path)) {
        return $Path
    }

    try {
        Remove-Item -LiteralPath $Path -Force -ErrorAction Stop
        return $Path
    } catch {
        $directory = Split-Path -Parent $Path
        $baseName = [System.IO.Path]::GetFileNameWithoutExtension($Path)
        $extension = [System.IO.Path]::GetExtension($Path)
        $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
        $fallbackPath = Join-Path $directory ("{0}-{1}{2}" -f $baseName, $stamp, $extension)
        Write-Warning "Could not clear log file $Path because it is in use. Writing this run to $fallbackPath instead."
        return $fallbackPath
    }
}

function Get-NativeModelPackStatePath {
    return (Join-Path (Get-NativeStateDir) "model-packs.json")
}

function Get-NativeModelPackIds {
    param(
        [string]$RepoRoot,
        [string[]]$Packs
    )

    $manifestPath = Join-Path $RepoRoot "installer\windows-native\model-packs.json"
    if (-not (Test-Path -LiteralPath $manifestPath)) {
        return @($Packs)
    }

    $manifest = Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json
    $groups = @{}
    if ($manifest.groups) {
        $manifest.groups.PSObject.Properties | ForEach-Object {
            $groups[$_.Name] = @($_.Value)
        }
    }

    $expanded = New-Object System.Collections.Generic.List[string]
    foreach ($pack in @($Packs)) {
        $key = [string]$pack
        if (-not $key) {
            continue
        }
        if ($groups.ContainsKey($key)) {
            foreach ($groupPack in @($groups[$key])) {
                if (-not $expanded.Contains([string]$groupPack)) {
                    $expanded.Add([string]$groupPack)
                }
            }
        } elseif (-not $expanded.Contains($key)) {
            $expanded.Add($key)
        }
    }

    return @($expanded)
}

function Register-NativeModelPacks {
    param(
        [string]$RepoRoot,
        [string[]]$RequestedPacks
    )

    $statePath = Get-NativeModelPackStatePath
    $existingRequested = @()
    $existingInstalled = @()
    if (Test-Path -LiteralPath $statePath) {
        try {
            $existing = Get-Content -Raw -LiteralPath $statePath | ConvertFrom-Json
            $existingRequested = @($existing.requested)
            $existingInstalled = @($existing.installed)
        } catch {
            $existingRequested = @()
            $existingInstalled = @()
        }
    }

    $installedPacks = Get-NativeModelPackIds -RepoRoot $RepoRoot -Packs $RequestedPacks
    $state = [PSCustomObject]@{
        updated_at = (Get-Date).ToUniversalTime().ToString("o")
        requested = @($existingRequested + $RequestedPacks | Where-Object { $_ } | Select-Object -Unique)
        installed = @($existingInstalled + $installedPacks | Where-Object { $_ } | Select-Object -Unique)
    }

    $state | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $statePath -Encoding ASCII
}

function Test-NativeModelPackEnabled {
    param([string]$PackId)

    $statePath = Get-NativeModelPackStatePath
    if (-not (Test-Path -LiteralPath $statePath)) {
        return $false
    }

    try {
        $state = Get-Content -Raw -LiteralPath $statePath | ConvertFrom-Json
        return @($state.installed) -contains $PackId
    } catch {
        return $false
    }
}

function Get-NativeSidecarPidPath {
    param([string]$Name)

    return (Join-Path (Get-NativeStateDir) "$Name.pid")
}

function Get-NativeSidecarLogPath {
    param([string]$Name)

    return (Join-Path (Get-NativeStateDir) "$Name.log")
}

function Get-NativeSidecarErrorLogPath {
    param([string]$Name)

    return (Join-Path (Get-NativeStateDir) "$Name.err.log")
}

function Write-NativeRuntimeEnv {
    @(
        "INDTEXTS_HOST=$env:INDTEXTS_HOST",
        "INDTEXTS_PORT=$env:INDTEXTS_PORT",
        "DRAFT_TO_TAKE_SHARED_DIR=$env:DRAFT_TO_TAKE_SHARED_DIR"
    ) | Set-Content -LiteralPath (Get-NativeRuntimeEnvPath) -Encoding ASCII
}

function Test-PortListening {
    param(
        [string]$HostName,
        [int]$Port
    )

    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect($HostName, $Port, $null, $null)
        $success = $iar.AsyncWaitHandle.WaitOne(300, $false)
        if ($success) {
            $client.EndConnect($iar)
            $client.Close()
            return $true
        }
        $client.Close()
    } catch {
        return $false
    }

    return $false
}

function Find-AvailableNativePort {
    param(
        [string]$HostName,
        [int]$StartPort = 3000,
        [int]$EndPort = 3010
    )

    foreach ($candidatePort in $StartPort..$EndPort) {
        if (-not (Test-PortListening -HostName $HostName -Port $candidatePort)) {
            return $candidatePort
        }
    }

    return 0
}

function Get-NativeLogTail {
    param(
        [string]$Path,
        [int]$Lines = 40
    )

    if (-not $Path -or -not (Test-Path -LiteralPath $Path)) {
        return @()
    }

    try {
        return @(Get-Content -LiteralPath $Path -Tail $Lines -ErrorAction Stop)
    } catch {
        return @("Could not read $Path`: $($_.Exception.Message)")
    }
}

function Wait-NativeHealth {
    param(
        [string]$BaseUrl,
        [int]$TimeoutSeconds = 120,
        [int]$ProcessId = 0,
        [string]$StdoutPath = "",
        [string]$StderrPath = ""
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if ($ProcessId -gt 0 -and -not (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) {
            $details = New-Object System.Collections.Generic.List[string]
            $details.Add("Draft to Take native process exited before becoming healthy at $BaseUrl.")
            $stderrTail = @(Get-NativeLogTail -Path $StderrPath)
            if ($stderrTail.Count -gt 0) {
                $details.Add("")
                $details.Add("stderr tail:")
                foreach ($line in $stderrTail) {
                    $details.Add($line)
                }
            }
            $stdoutTail = @(Get-NativeLogTail -Path $StdoutPath)
            if ($stdoutTail.Count -gt 0) {
                $details.Add("")
                $details.Add("stdout tail:")
                foreach ($line in $stdoutTail) {
                    $details.Add($line)
                }
            }
            throw ($details -join [Environment]::NewLine)
        }

        try {
            $health = Invoke-RestMethod -Uri "$BaseUrl/health" -TimeoutSec 5
            if ($health.status -eq "healthy") {
                return $health
            }
        } catch {
            Start-Sleep -Seconds 2
        }
    }

    $details = New-Object System.Collections.Generic.List[string]
    $details.Add("Timed out waiting for Draft to Take at $BaseUrl after $TimeoutSeconds seconds.")
    $details.Add("The backend may still be loading, blocked by antivirus, or failing during Python import.")
    $stderrTail = @(Get-NativeLogTail -Path $StderrPath)
    if ($stderrTail.Count -gt 0) {
        $details.Add("")
        $details.Add("stderr tail:")
        foreach ($line in $stderrTail) {
            $details.Add($line)
        }
    }
    $stdoutTail = @(Get-NativeLogTail -Path $StdoutPath)
    if ($stdoutTail.Count -gt 0) {
        $details.Add("")
        $details.Add("stdout tail:")
        foreach ($line in $stdoutTail) {
            $details.Add($line)
        }
    }
    throw ($details -join [Environment]::NewLine)
}
