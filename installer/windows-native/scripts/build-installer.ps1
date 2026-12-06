[CmdletBinding()]
param(
    [switch]$NoCompile,
    [switch]$SkipToolCopy,
    [switch]$KeepStaging
)

$ErrorActionPreference = "Stop"

$scriptRoot = Split-Path -Parent $PSCommandPath
$repoRoot = (Resolve-Path (Join-Path $scriptRoot "..\..\..")).Path
$releaseRoot = Join-Path $repoRoot "release\windows-native"
$stagingRoot = Join-Path $releaseRoot "staging"
$appRoot = Join-Path $stagingRoot "app"
$issPath = Join-Path $repoRoot "installer\windows-native\DraftToTakeNative.iss"

function Assert-ChildPath {
    param(
        [string]$Parent,
        [string]$Child
    )

    $parentFull = [System.IO.Path]::GetFullPath($Parent).TrimEnd('\')
    $childFull = [System.IO.Path]::GetFullPath($Child).TrimEnd('\')
    if (-not $childFull.StartsWith($parentFull, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to operate outside $parentFull`: $childFull"
    }
}

function Copy-RepoPath {
    param(
        [string]$RelativePath,
        [string]$DestinationRelativePath = $RelativePath
    )

    $source = Join-Path $repoRoot $RelativePath
    $destination = Join-Path $appRoot $DestinationRelativePath
    if (-not (Test-Path -LiteralPath $source)) {
        throw "Missing required source path: $RelativePath"
    }

    if (Test-Path -LiteralPath $destination) {
        Assert-ChildPath -Parent $appRoot -Child $destination
        Remove-Item -LiteralPath $destination -Recurse -Force
    }

    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
    Copy-Item -LiteralPath $source -Destination $destination -Recurse -Force
}

function Remove-StagedJunk {
    $junkNames = @("__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".git")
    Get-ChildItem -LiteralPath $appRoot -Directory -Force -Recurse |
        Where-Object { $junkNames -contains $_.Name } |
        ForEach-Object {
            Assert-ChildPath -Parent $appRoot -Child $_.FullName
            Remove-Item -LiteralPath $_.FullName -Recurse -Force
        }
}

function Copy-ToolIfAvailable {
    param(
        [string]$CommandName,
        [string]$DestinationRelativePath
    )

    $source = Resolve-ToolPath -CommandName $CommandName
    if (-not $source) {
        Write-Warning "$CommandName was not found. The installed app can still use a system copy if available."
        return
    }

    $destination = Join-Path $appRoot $DestinationRelativePath
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
    Copy-Item -LiteralPath $source -Destination $destination -Force
    Write-Host "[INFO] Staged $CommandName from $source"
}

function Resolve-ToolPath {
    param([string]$CommandName)

    $command = Get-Command $CommandName -ErrorAction SilentlyContinue
    if ($command -and $command.Source -and (Test-Path -LiteralPath $command.Source)) {
        return $command.Source
    }

    if ($CommandName -eq "uv") {
        $uvCandidates = @(
            (Join-Path $env:USERPROFILE ".local\bin\uv.exe"),
            (Join-Path $env:LOCALAPPDATA "Programs\uv\uv.exe")
        )
        foreach ($candidate in $uvCandidates) {
            if ($candidate -and (Test-Path -LiteralPath $candidate)) {
                return $candidate
            }
        }
    }

    if ($CommandName -eq "ffmpeg") {
        $wingetRoot = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages"
        if (Test-Path -LiteralPath $wingetRoot) {
            $ffmpeg = Get-ChildItem -LiteralPath $wingetRoot -Recurse -Filter ffmpeg.exe -ErrorAction SilentlyContinue |
                Select-Object -First 1
            if ($ffmpeg) {
                return $ffmpeg.FullName
            }
        }
    }

    return $null
}

New-Item -ItemType Directory -Force -Path $releaseRoot | Out-Null
Assert-ChildPath -Parent $releaseRoot -Child $stagingRoot

if ((Test-Path -LiteralPath $stagingRoot) -and -not $KeepStaging) {
    Remove-Item -LiteralPath $stagingRoot -Recurse -Force
}

New-Item -ItemType Directory -Force -Path $appRoot | Out-Null

$repoDirectories = @(
    "backend",
    "frontend",
    "indextts",
    "compliance",
    "installer\windows-native"
)

foreach ($relative in $repoDirectories) {
    Copy-RepoPath -RelativePath $relative
}

$repoFiles = @(
    "pyproject.toml",
    "README.md",
    "LICENSE",
    "NOTICE",
    "LICENSE_SCOPE.md",
    "THIRD_PARTY_NOTICES.md"
)

foreach ($relative in $repoFiles) {
    Copy-RepoPath -RelativePath $relative
}

$dockerRuntimeFiles = @(
    "docker\download_models.py",
    "docker\script_llm_service.py",
    "docker\omnivoice_service.py",
    "docker\sound_service_common.py",
    "docker\moss_sfx_service.py",
    "docker\ace_music_service.py"
)

foreach ($relative in $dockerRuntimeFiles) {
    Copy-RepoPath -RelativePath $relative
}

Copy-Item -LiteralPath (Join-Path $repoRoot "installer\windows-native\launchers\DraftToTake.bat") -Destination (Join-Path $appRoot "DraftToTake.bat") -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "installer\windows-native\launchers\DraftToTake-Install-Full-Studio.bat") -Destination (Join-Path $appRoot "DraftToTake-Install-Full-Studio.bat") -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "installer\windows-native\launchers\DraftToTake-Stop.bat") -Destination (Join-Path $appRoot "DraftToTake-Stop.bat") -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "installer\windows-native\launchers\DraftToTake-Diagnostics.bat") -Destination (Join-Path $appRoot "DraftToTake-Diagnostics.bat") -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "installer\windows-native\launchers\DraftToTake-Open-Data.bat") -Destination (Join-Path $appRoot "DraftToTake-Open-Data.bat") -Force

if (-not $SkipToolCopy) {
    Copy-ToolIfAvailable -CommandName "uv" -DestinationRelativePath "runtime\tools\uv\uv.exe"
    Copy-ToolIfAvailable -CommandName "ffmpeg" -DestinationRelativePath "runtime\tools\ffmpeg\ffmpeg.exe"
}

Remove-StagedJunk

Write-Host "[OK] Staged native installer payload at $appRoot"

& powershell -ExecutionPolicy Bypass -File (Join-Path $scriptRoot "smoke-installer.ps1") -CheckStaging

if ($NoCompile) {
    Write-Host "[OK] Skipped Inno Setup compile"
    return
}

$iscc = Get-Command ISCC.exe -ErrorAction SilentlyContinue
if (-not $iscc) {
    $candidates = @(
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
    )
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) {
            $iscc = Get-Item -LiteralPath $candidate
            break
        }
    }
}

if (-not $iscc) {
    Write-Warning "Inno Setup 6 compiler was not found. Install Inno Setup 6 or rerun with -NoCompile for staging-only validation."
    return
}

$isccPath = if ($iscc.Source) { $iscc.Source } else { $iscc.FullName }
& $isccPath $issPath
if ($LASTEXITCODE -ne 0) {
    throw "Inno Setup compilation failed"
}

Write-Host "[OK] Native installer build complete: $releaseRoot"
