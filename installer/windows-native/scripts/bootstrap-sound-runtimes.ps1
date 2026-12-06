[CmdletBinding()]
param(
    [switch]$SkipTorch
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

$uvExe = Join-Path $repoRoot "runtime\tools\uv\uv.exe"
if (-not (Test-Path -LiteralPath $uvExe)) {
    throw "Bundled uv runtime was not found at $uvExe"
}

function Install-PinnedSourceArchive {
    param(
        [string]$Name,
        [string]$Revision,
        [string]$ArchiveUrl
    )

    $destination = Get-NativeUpstreamSourcePath -RepoRoot $repoRoot -Name $Name
    $revisionFile = Join-Path $destination ".draft-to-take-revision"
    if ((Test-Path -LiteralPath $revisionFile) -and ((Get-Content -LiteralPath $revisionFile -Raw).Trim() -eq $Revision)) {
        Write-Host "[INFO] Reusing pinned $Name source at $destination"
        return $destination
    }

    $runtimeRoot = Get-NativeRuntimeRoot -RepoRoot $repoRoot
    $downloadRoot = Join-Path $runtimeRoot "downloads"
    $extractRoot = Join-Path $downloadRoot "$Name-$Revision"
    $archivePath = Join-Path $downloadRoot "$Name-$Revision.zip"
    New-Item -ItemType Directory -Force -Path $downloadRoot | Out-Null
    Remove-Item -LiteralPath $extractRoot -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $archivePath -Force -ErrorAction SilentlyContinue

    Write-Host "[INFO] Downloading pinned $Name runtime source"
    Invoke-WebRequest -Uri $ArchiveUrl -OutFile $archivePath -UseBasicParsing
    Expand-Archive -LiteralPath $archivePath -DestinationPath $extractRoot -Force
    $expandedSource = Get-ChildItem -LiteralPath $extractRoot -Directory | Select-Object -First 1
    if (-not $expandedSource) {
        throw "The $Name source archive did not contain a project directory"
    }

    Remove-Item -LiteralPath $destination -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
    Move-Item -LiteralPath $expandedSource.FullName -Destination $destination
    $Revision | Set-Content -LiteralPath $revisionFile -Encoding ASCII
    Remove-Item -LiteralPath $extractRoot -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $archivePath -Force -ErrorAction SilentlyContinue
    return $destination
}

function Initialize-IsolatedVenv {
    param(
        [string]$Version,
        [string]$VenvPath,
        [string]$PythonPath
    )

    if ((Test-Path -LiteralPath $VenvPath) -and -not (Test-Path -LiteralPath (Join-Path $VenvPath "pyvenv.cfg"))) {
        Remove-Item -LiteralPath $VenvPath -Recurse -Force
    }
    if (-not (Test-Path -LiteralPath $PythonPath)) {
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $VenvPath) | Out-Null
        & $uvExe python install $Version
        if ($LASTEXITCODE -ne 0) {
            throw "Could not install managed Python $Version"
        }
        & $uvExe venv --python $Version $VenvPath
        if ($LASTEXITCODE -ne 0) {
            throw "Could not create the Python $Version sound runtime"
        }
    }
}

$mossRevision = "ad99ec5f26debf1d6c1a4dc8461b2bcb787ec9af"
$aceRevision = "6d467e4b5081ccb0abf1ec1bf4fdf9051a2d34b0"
$mossSource = Install-PinnedSourceArchive `
    -Name "MOSS-TTS" `
    -Revision $mossRevision `
    -ArchiveUrl "https://codeload.github.com/OpenMOSS/MOSS-TTS/zip/$mossRevision"
$aceSource = Install-PinnedSourceArchive `
    -Name "ACE-Step-1.5" `
    -Revision $aceRevision `
    -ArchiveUrl "https://codeload.github.com/ace-step/ACE-Step-1.5/zip/$aceRevision"

$mossVenv = Get-NativeMossSfxVenvPath -RepoRoot $repoRoot
$mossPython = Get-NativeMossSfxPythonPath -RepoRoot $repoRoot
$aceVenv = Get-NativeAceMusicVenvPath -RepoRoot $repoRoot
$acePython = Get-NativeAceMusicPythonPath -RepoRoot $repoRoot
Initialize-IsolatedVenv -Version "3.12" -VenvPath $mossVenv -PythonPath $mossPython
Initialize-IsolatedVenv -Version "3.11" -VenvPath $aceVenv -PythonPath $acePython

if (-not $SkipTorch) {
    Write-Host "[INFO] Installing MOSS CUDA PyTorch runtime"
    & $uvExe pip install --python $mossPython `
        --index-url https://download.pytorch.org/whl/cu128 `
        --extra-index-url https://pypi.org/simple `
        torch==2.9.0+cu128 torchaudio==2.9.0+cu128 torchvision==0.24.0+cu128
    if ($LASTEXITCODE -ne 0) {
        throw "Could not install the MOSS CUDA PyTorch runtime"
    }

    Write-Host "[INFO] Installing ACE-Step CUDA PyTorch runtime"
    & $uvExe pip install --python $acePython `
        --index-url https://download.pytorch.org/whl/cu128 `
        --extra-index-url https://pypi.org/simple `
        torch==2.7.1+cu128 torchaudio==2.7.1+cu128 torchvision==0.22.1+cu128
    if ($LASTEXITCODE -ne 0) {
        throw "Could not install the ACE-Step CUDA PyTorch runtime"
    }
}

Write-Host "[INFO] Installing the pinned MOSS-SoundEffect runtime"
& $uvExe pip install --python $mossPython (Join-Path $mossSource "moss_soundeffect_v2") "fastapi>=0.115,<1" "uvicorn[standard]>=0.32,<1"
if ($LASTEXITCODE -ne 0) {
    throw "Could not install the MOSS-SoundEffect runtime"
}

Write-Host "[INFO] Installing the pinned ACE-Step runtime"
Push-Location $aceSource
try {
    & $uvExe pip install --python $acePython --extra-index-url https://download.pytorch.org/whl/cu128 -e .
    if ($LASTEXITCODE -ne 0) {
        throw "Could not install the ACE-Step runtime"
    }
} finally {
    Pop-Location
}

Write-Host "[INFO] Verifying sound worker imports"
& $mossPython -c "import torch, fastapi, moss_soundeffect_v2; print('MOSS torch', torch.__version__); print('cuda_available', torch.cuda.is_available())"
if ($LASTEXITCODE -ne 0) {
    throw "MOSS-SoundEffect runtime import verification failed"
}
& $acePython -c "import torch, fastapi, acestep; print('ACE torch', torch.__version__); print('cuda_available', torch.cuda.is_available())"
if ($LASTEXITCODE -ne 0) {
    throw "ACE-Step runtime import verification failed"
}

Register-NativeModelPacks -RepoRoot $repoRoot -RequestedPacks @("sound-design")
Write-Host "[OK] MOSS-SoundEffect and ACE-Step native runtimes are ready"
