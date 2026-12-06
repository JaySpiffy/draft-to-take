[CmdletBinding()]
param(
    [string]$Python = "",
    [switch]$NoUvPythonInstall,
    [switch]$SkipTorch,
    [switch]$SkipProjectInstall,
    [switch]$SkipModelDownload
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

function Invoke-UvPythonFind {
    param([string]$UvExe)

    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $UvExe
    $startInfo.Arguments = "python find 3.10"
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

    return [PSCustomObject]@{
        ExitCode = $process.ExitCode
        Stdout = $stdout.Trim()
        Stderr = $stderr.Trim()
    }
}

function Resolve-Python {
    param(
        [string]$RequestedPython,
        [switch]$NoUvInstall
    )

    if ($RequestedPython) {
        return (Assert-PythonVersion -PythonExe $RequestedPython)
    }

    $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
    if ($pyLauncher) {
        try {
            $candidate = (& py -3.10 -c "import sys; print(sys.executable)") 2>$null
            if ($LASTEXITCODE -eq 0 -and $candidate) {
                return (Assert-PythonVersion -PythonExe $candidate.Trim())
            }
        } catch {
        }
    }

    $pythonCommand = Get-Command python -ErrorAction SilentlyContinue
    if ($pythonCommand) {
        try {
            return (Assert-PythonVersion -PythonExe $pythonCommand.Source)
        } catch {
            Write-Warning $_.Exception.Message
        }
    }

    $uvCommand = Get-Command uv -ErrorAction SilentlyContinue
    if ($uvCommand -and -not $NoUvInstall) {
        $uvExe = $uvCommand.Source
        $findResult = Invoke-UvPythonFind -UvExe $uvExe
        if ($findResult.ExitCode -eq 0 -and $findResult.Stdout) {
            return (Assert-PythonVersion -PythonExe $findResult.Stdout)
        }

        Write-Host "[INFO] Installing managed Python 3.10 with uv"
        & $uvExe python install 3.10
        if ($LASTEXITCODE -ne 0) {
            throw "uv could not install Python 3.10"
        }

        $findResult = Invoke-UvPythonFind -UvExe $uvExe
        if ($findResult.ExitCode -eq 0 -and $findResult.Stdout) {
            return (Assert-PythonVersion -PythonExe $findResult.Stdout)
        }

        throw "uv installed Python 3.10, but could not find it afterwards. $($findResult.Stderr)"
    }

    throw "Python 3.10 was not found. Install Python 3.10, install uv, or pass -Python C:\Path\To\python.exe"
}

function Assert-PythonVersion {
    param([string]$PythonExe)

    $versionJson = & $PythonExe -c "import json, sys; print(json.dumps({'major': sys.version_info.major, 'minor': sys.version_info.minor, 'executable': sys.executable}))"
    if ($LASTEXITCODE -ne 0) {
        throw "Could not run Python executable: $PythonExe"
    }

    $version = $versionJson | ConvertFrom-Json
    if ($version.major -ne 3 -or $version.minor -ne 10) {
        throw "Draft to Take native runtime currently requires Python 3.10. Found Python $($version.major).$($version.minor) at $($version.executable)."
    }

    return $version.executable
}

function Assert-LastNativeCommandSucceeded {
    param([string]$Action)

    if ($LASTEXITCODE -ne 0) {
        throw "$Action failed with exit code $LASTEXITCODE"
    }
}

$pythonExe = Resolve-Python -RequestedPython $Python -NoUvInstall:$NoUvPythonInstall
$venvPath = Get-NativeVenvPath -RepoRoot $repoRoot
$venvPython = Join-Path $venvPath "Scripts\python.exe"

Write-Host "[INFO] Repo: $repoRoot"
Write-Host "[INFO] Shared data: $env:DRAFT_TO_TAKE_SHARED_DIR"
Write-Host "[INFO] Native venv: $venvPath"
Write-Host "[INFO] Python package cache: $env:PIP_CACHE_DIR"

if ((Test-Path -LiteralPath $venvPath) -and -not (Test-NativeVenvIntegrity -RepoRoot $repoRoot -ShowDetails)) {
    Remove-NativeVenv -RepoRoot $repoRoot -Reason "Draft to Take native runtime venv is incomplete or invalid"
}

if (-not (Test-Path -LiteralPath $venvPython)) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $venvPath) | Out-Null
    Write-Host "[INFO] Creating virtual environment with $pythonExe"
    & $pythonExe -m venv $venvPath
    Assert-LastNativeCommandSucceeded "Creating native virtual environment"
}

if (-not (Test-NativeVenvIntegrity -RepoRoot $repoRoot -ShowDetails)) {
    throw "Native virtual environment was created but failed integrity checks"
}

$pipArgs = Get-NativePipArgs

Write-Host "[INFO] Installing Python packaging tools"
& $venvPython -m pip install @pipArgs --upgrade pip setuptools
Assert-LastNativeCommandSucceeded "Installing Python packaging tools"
& $venvPython -m pip install @pipArgs "wheel==0.45.1" "packaging>=23.0,<24.0"
Assert-LastNativeCommandSucceeded "Installing Python packaging helpers"

if (-not $SkipTorch) {
    Write-Host "[INFO] Installing CUDA PyTorch wheels"
    & $venvPython -m pip install @pipArgs `
        --index-url https://download.pytorch.org/whl/cu128 `
        --extra-index-url https://pypi.org/simple `
        torch==2.8.0+cu128 torchaudio==2.8.0+cu128
    Assert-LastNativeCommandSucceeded "Installing CUDA PyTorch wheels"
}

if (-not $SkipProjectInstall) {
    Write-Host "[INFO] Installing Draft to Take without DeepSpeed"
    $projectSpec = "$repoRoot[webui,test]"
    & $venvPython -m pip install @pipArgs --editable $projectSpec
    Assert-LastNativeCommandSucceeded "Installing Draft to Take Python package"
}

Write-Host "[INFO] Verifying Python imports"
if (-not (Test-NativeRuntimeImports -PythonExe $venvPython -ShowDetails)) {
    throw "Native runtime Python imports are missing after bootstrap"
}
& $venvPython -c "import torch, numpy, huggingface_hub; print('torch', torch.__version__); print('cuda_available', torch.cuda.is_available()); print('numpy', numpy.__version__); print('huggingface_hub', huggingface_hub.__version__)"

$ffmpegCommand = Get-Command ffmpeg -ErrorAction SilentlyContinue
if (-not $ffmpegCommand) {
    Write-Warning "ffmpeg was not found on PATH. Install ffmpeg before running export-heavy smoke tests. The future installer should bundle ffmpeg.exe."
} else {
    Write-Host "[INFO] ffmpeg found: $($ffmpegCommand.Source)"
}

if (-not (Test-Path -LiteralPath (Join-Path $repoRoot ".env.native"))) {
    Copy-Item -LiteralPath (Join-Path $repoRoot "installer\windows-native\native.env.example") -Destination (Join-Path $repoRoot ".env.native")
    Write-Host "[INFO] Created .env.native from native.env.example"
}

if (-not $SkipModelDownload) {
    Invoke-NativeModelDownload -RepoRoot $repoRoot -PythonExe $venvPython
}

Write-Host "[OK] Native runtime bootstrap complete"
