param(
    [string]$Source,
    [string]$Destination,
    [switch]$Execute
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

if (-not $Source) {
    $Source = Join-Path $repoRoot "shared"
}
if (-not $Destination) {
    $Destination = Join-Path $env:USERPROFILE "DraftToTake\shared"
}

function Get-NormalizedPath {
    param([string]$Path)
    return [System.IO.Path]::GetFullPath($Path).TrimEnd('\', '/')
}

function Get-DirectoryStats {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
        return [pscustomobject]@{ Files = 0; Bytes = 0L }
    }
    $files = @(Get-ChildItem -LiteralPath $Path -Recurse -File -ErrorAction SilentlyContinue)
    return [pscustomobject]@{
        Files = $files.Count
        Bytes = [long](($files | Measure-Object -Property Length -Sum).Sum)
    }
}

function Format-ByteSize {
    param([long]$Bytes)
    if ($Bytes -ge 1TB) { return "{0:N2} TB" -f ($Bytes / 1TB) }
    if ($Bytes -ge 1GB) { return "{0:N2} GB" -f ($Bytes / 1GB) }
    if ($Bytes -ge 1MB) { return "{0:N1} MB" -f ($Bytes / 1MB) }
    return "$Bytes B"
}

$sourcePath = Get-NormalizedPath $Source
$destinationPath = Get-NormalizedPath $Destination
if ($sourcePath.Equals($destinationPath, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Source and destination are the same path: $sourcePath"
}
if (-not (Test-Path -LiteralPath $sourcePath -PathType Container)) {
    throw "Shared-data source does not exist: $sourcePath"
}

$sourceStats = Get-DirectoryStats $sourcePath
$destinationStats = Get-DirectoryStats $destinationPath

Write-Host ""
Write-Host "Draft to Take shared-data migration" -ForegroundColor Cyan
Write-Host "Source:      $sourcePath ($(Format-ByteSize $sourceStats.Bytes), $($sourceStats.Files) files)"
Write-Host "Destination: $destinationPath ($(Format-ByteSize $destinationStats.Bytes), $($destinationStats.Files) files)"

if (-not $Execute) {
    Write-Host ""
    if ($destinationStats.Files -gt 0) {
        Write-Warning "The destination already contains data. This tool will not merge or overwrite it."
    }
    Write-Host "Plan only. Use -Execute only with an empty destination." -ForegroundColor Yellow
    Write-Host "The source is retained after copying; delete it manually only after verifying the new root."
    exit 0
}

if ($destinationStats.Files -gt 0) {
    throw "Destination is not empty. Refusing an automatic merge: $destinationPath"
}

if (Get-Command docker -ErrorAction SilentlyContinue) {
    $running = @(& docker compose -f (Join-Path $repoRoot "docker\docker-compose.yml") ps -q 2>$null)
    if ($running.Count -gt 0) {
        throw "Draft to Take containers are running. Stop them before migrating shared data."
    }
}

New-Item -ItemType Directory -Path $destinationPath -Force | Out-Null
foreach ($directory in @("models", "audio", "data")) {
    $sourceDirectory = Join-Path $sourcePath $directory
    if (-not (Test-Path -LiteralPath $sourceDirectory -PathType Container)) { continue }
    $destinationDirectory = Join-Path $destinationPath $directory
    New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null
    Write-Host "[COPY] $directory"
    & robocopy $sourceDirectory $destinationDirectory /E /COPY:DAT /DCOPY:DAT /R:2 /W:2 /NFL /NDL /NP
    if ($LASTEXITCODE -ge 8) {
        throw "Robocopy failed for $directory with exit code $LASTEXITCODE"
    }
}

$copiedStats = Get-DirectoryStats $destinationPath
if ($copiedStats.Files -ne $sourceStats.Files -or $copiedStats.Bytes -ne $sourceStats.Bytes) {
    throw "Copy verification failed. Source and destination totals differ; both roots were retained."
}

Write-Host ""
Write-Host "Copy verified. Set DRAFT_TO_TAKE_SHARED_ROOT=$destinationPath before starting Docker." -ForegroundColor Green
Write-Host "The source was not deleted. Verify the app before removing any old data manually."
