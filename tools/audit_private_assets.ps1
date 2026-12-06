param(
    [string]$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
)

$audioExtensions = @(".wav", ".mp3", ".flac", ".ogg", ".m4a")
$blockedTrackedExtensions = @(
    ".wav",
    ".mp3",
    ".flac",
    ".ogg",
    ".m4a",
    ".pth",
    ".pt",
    ".ckpt",
    ".safetensors",
    ".bin",
    ".onnx",
    ".gguf"
)

$allowedTrackedPrivatePaths = @(
    "shared/README.md",
    "shared/audio/README.md",
    "shared/audio/outputs/.gitkeep",
    "shared/audio/outputs/README.md",
    "shared/audio/source_clips/.gitkeep",
    "shared/audio/source_clips/README.md",
    "shared/audio/speakers/.gitkeep",
    "shared/audio/speakers/README.md",
    "shared/audio/speakers_backups/.gitkeep",
    "shared/audio/speakers_backups/README.md",
    "shared/audio/sfx/.gitkeep",
    "shared/audio/sfx/README.md",
    "shared/audio/ambience/.gitkeep",
    "shared/audio/ambience/README.md",
    "shared/audio/music/.gitkeep",
    "shared/audio/music/README.md",
    "shared/audio/audio_tools/.gitkeep",
    "shared/audio/audio_tools/README.md",
    "shared/audio/conversation_outputs/.gitkeep",
    "shared/audio/conversation_outputs/README.md",
    "shared/data/README.md"
)

$allowedTrackedBinaryPaths = @(
    # Verified upstream Amphion/MaskGCT MIT runtime statistics artifact.
    "backend/indextts/utils/maskgct/models/tts/maskgct/ckpt/wav2vec2bert_stats.pt",
    # Public README short audio demos.
    "media/audio-examples/emotion-anger-disgust.mp3",
    "media/audio-examples/emotion-fear.mp3",
    "media/audio-examples/script-canvas-mini-mix.mp3"
)

$privateRoots = @(
    "shared/audio/speakers",
    "shared/audio/source_clips",
    "shared/audio/speakers_backups",
    "shared/audio/outputs",
    "shared/audio/temp",
    "shared/audio/temp_conversation_segments",
    "shared/audio/uploads",
    "shared/audio/sfx",
    "shared/audio/ambience",
    "shared/audio/music",
    "shared/audio/audio_tools",
    "shared/audio/conversation_outputs",
    "shared/data",
    "shared/models"
) | ForEach-Object { [System.IO.Path]::GetFullPath((Join-Path $Root $_)) }

$excludedRoots = @(
    ".runtime",
    ".venv",
    ".playwright-cli",
    ".pytest_cache",
    ".vscode",
    "__pycache__",
    "output",
    "outputs",
    "release",
    "docs/media",
    "media/audio-examples",
    "docs/research/11labs_pagies"
) | ForEach-Object { [System.IO.Path]::GetFullPath((Join-Path $Root $_)) }

Write-Host "Private asset audit root: $Root"
Write-Host ""
Write-Host "Local-only audio folders:"
foreach ($folder in $privateRoots) {
    if (Test-Path $folder) {
        $count = (Get-ChildItem -Path $folder -Recurse -File -ErrorAction SilentlyContinue | Measure-Object).Count
        Write-Host " - $folder ($count files)"
    } else {
        Write-Host " - $folder (missing)"
    }
}

$allAudio = Get-ChildItem -Path $Root -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object { $audioExtensions -contains $_.Extension.ToLowerInvariant() }

$unexpected = @()
foreach ($file in $allAudio) {
    $fullPath = [System.IO.Path]::GetFullPath($file.FullName)

    $isExcluded = $false
    foreach ($excludedRoot in $excludedRoots) {
        if ($fullPath.StartsWith($excludedRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
            $isExcluded = $true
            break
        }
    }
    if ($isExcluded) {
        continue
    }

    $isPrivate = $false
    foreach ($privateRoot in $privateRoots) {
        if ($fullPath.StartsWith($privateRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
            $isPrivate = $true
            break
        }
    }

    if (-not $isPrivate) {
        $unexpected += $fullPath
    }
}

Write-Host ""
Write-Host "Checking tracked private/model assets..."

$trackedViolations = @()
$gitFiles = @()
try {
    $gitFiles = git -C $Root ls-files
} catch {
    Write-Host "Unable to inspect tracked files with git. Failing closed for release safety." -ForegroundColor Yellow
    exit 1
}

foreach ($relativePath in $gitFiles) {
    $normalizedPath = $relativePath.Replace("\", "/")
    $extension = [System.IO.Path]::GetExtension($normalizedPath).ToLowerInvariant()
    $isSharedPrivatePath = (
        $normalizedPath.StartsWith("shared/audio/") -or
        $normalizedPath.StartsWith("shared/data/") -or
        $normalizedPath.StartsWith("shared/models/")
    )

    if ($isSharedPrivatePath -and -not ($allowedTrackedPrivatePaths -contains $normalizedPath)) {
        $trackedViolations += "Tracked local-only path: $normalizedPath"
    }

    if (($blockedTrackedExtensions -contains $extension) -and -not ($allowedTrackedBinaryPaths -contains $normalizedPath)) {
        $trackedViolations += "Tracked audio/model-like file: $normalizedPath"
    }
}

if ($trackedViolations.Count -gt 0) {
    Write-Host "Tracked private/model asset violations found:" -ForegroundColor Yellow
    $trackedViolations | ForEach-Object { Write-Host " - $_" }
    exit 1
}

Write-Host "No tracked private/model asset violations were found."
Write-Host ""

if ($unexpected.Count -eq 0) {
    Write-Host "No unexpected audio files were found outside the local-only audio folders."
    exit 0
}

Write-Host "Unexpected audio files found outside the local-only folders:" -ForegroundColor Yellow
$unexpected | ForEach-Object { Write-Host " - $_" }
exit 1
