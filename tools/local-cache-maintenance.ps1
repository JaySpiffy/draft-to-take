param(
    [switch]$Execute,
    [switch]$CleanPythonCaches,
    [switch]$CleanBrowserCaches,
    [switch]$CleanTestArtifacts,
    [switch]$CleanReleaseStaging
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $repoRoot

function Get-DirectoryBytes {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) { return 0L }
    return [long]((Get-ChildItem -LiteralPath $Path -Recurse -File -ErrorAction SilentlyContinue |
        Measure-Object -Property Length -Sum).Sum)
}

function Format-ByteSize {
    param([long]$Bytes)
    if ($Bytes -ge 1GB) { return "{0:N2} GB" -f ($Bytes / 1GB) }
    if ($Bytes -ge 1MB) { return "{0:N1} MB" -f ($Bytes / 1MB) }
    if ($Bytes -ge 1KB) { return "{0:N1} KB" -f ($Bytes / 1KB) }
    return "$Bytes B"
}

function Assert-RepoCleanupTarget {
    param([string]$Path)
    $resolved = (Resolve-Path -LiteralPath $Path).Path
    if (-not $resolved.StartsWith($repoRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing cleanup outside repository: $resolved"
    }
    foreach ($protected in @("shared", ".runtime", "release")) {
        $protectedPath = Join-Path $repoRoot $protected
        if ($resolved.Equals($protectedPath, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "Refusing broad cleanup of protected directory: $resolved"
        }
    }
    return $resolved
}

$categories = [System.Collections.Generic.List[object]]::new()

$pythonTargets = @(
    (Join-Path $repoRoot ".pytest_cache")
) + @(Get-ChildItem backend,docker,tests,tools -Recurse -Directory -Filter __pycache__ -ErrorAction SilentlyContinue | ForEach-Object FullName)
$pythonTargets = @($pythonTargets | Where-Object { Test-Path -LiteralPath $_ } | Sort-Object -Unique)
$pythonBytes = [long](($pythonTargets | ForEach-Object { Get-DirectoryBytes $_ } | Measure-Object -Sum).Sum)
$categories.Add([pscustomobject]@{ Category = "Python/test caches"; Size = Format-ByteSize $pythonBytes; Targets = $pythonTargets.Count })

$browserTargets = @(
    (Join-Path $repoRoot ".playwright-cli"),
    (Join-Path $repoRoot ".playwright-mcp")
) | Where-Object { Test-Path -LiteralPath $_ }
$browserBytes = [long](($browserTargets | ForEach-Object { Get-DirectoryBytes $_ } | Measure-Object -Sum).Sum)
$categories.Add([pscustomobject]@{ Category = "Browser automation caches"; Size = Format-ByteSize $browserBytes; Targets = $browserTargets.Count })

$testArtifactTargets = @(
    (Join-Path $repoRoot "tests\frontend\artifacts"),
    (Join-Path $repoRoot "output\playwright"),
    (Join-Path $repoRoot "output\product-audit-2026-07-12"),
    (Join-Path $repoRoot "output\product-polish")
) | Where-Object { Test-Path -LiteralPath $_ }
$testArtifactBytes = [long](($testArtifactTargets | ForEach-Object { Get-DirectoryBytes $_ } | Measure-Object -Sum).Sum)
$categories.Add([pscustomobject]@{ Category = "Generated UI/test artifacts"; Size = Format-ByteSize $testArtifactBytes; Targets = $testArtifactTargets.Count })

$releaseStaging = Join-Path $repoRoot "release\windows-native\staging"
$releaseBytes = Get-DirectoryBytes $releaseStaging
$categories.Add([pscustomobject]@{ Category = "Native installer staging"; Size = Format-ByteSize $releaseBytes; Targets = $(if (Test-Path $releaseStaging) { 1 } else { 0 }) })

$sharedBytes = Get-DirectoryBytes (Join-Path $repoRoot "shared")
$runtimeBytes = Get-DirectoryBytes (Join-Path $repoRoot ".runtime")
$categories.Add([pscustomobject]@{ Category = "Protected shared user/model data"; Size = Format-ByteSize $sharedBytes; Targets = 0 })
$categories.Add([pscustomobject]@{ Category = "Protected development runtimes"; Size = Format-ByteSize $runtimeBytes; Targets = 0 })

Write-Host ""
Write-Host "Draft to Take local storage report" -ForegroundColor Cyan
$categories | Format-Table -AutoSize

if (Get-Command docker -ErrorAction SilentlyContinue) {
    Write-Host ""
    Write-Host "Docker storage (report only; never pruned by this script)" -ForegroundColor Cyan
    docker system df
}

if (-not $Execute) {
    Write-Host ""
    Write-Host "Report only. Add -Execute with one or more explicit cleanup switches." -ForegroundColor Yellow
    Write-Host "This command never deletes shared/, model caches, voices, projects, generated audio, or .runtime/."
    exit 0
}

if (-not ($CleanPythonCaches -or $CleanBrowserCaches -or $CleanTestArtifacts -or $CleanReleaseStaging)) {
    throw "-Execute requires an explicit cleanup switch."
}

$cleanupTargets = [System.Collections.Generic.List[string]]::new()
if ($CleanPythonCaches) { $pythonTargets | ForEach-Object { $cleanupTargets.Add($_) } }
if ($CleanBrowserCaches) { $browserTargets | ForEach-Object { $cleanupTargets.Add($_) } }
if ($CleanTestArtifacts) { $testArtifactTargets | ForEach-Object { $cleanupTargets.Add($_) } }
if ($CleanReleaseStaging -and (Test-Path -LiteralPath $releaseStaging)) { $cleanupTargets.Add($releaseStaging) }

$removedBytes = 0L
foreach ($target in @($cleanupTargets | Sort-Object -Unique)) {
    $safeTarget = Assert-RepoCleanupTarget $target
    $removedBytes += Get-DirectoryBytes $safeTarget
    Write-Host "[CLEAN] $safeTarget"
    Remove-Item -LiteralPath $safeTarget -Recurse -Force
}

Write-Host "Removed $(Format-ByteSize $removedBytes) from explicit repository-local caches." -ForegroundColor Green
