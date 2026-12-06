param(
    [switch]$Strict,
    [switch]$IgnoreDirty,
    [switch]$Deep
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $repoRoot

$checks = [System.Collections.Generic.List[object]]::new()

function Add-HealthCheck {
    param(
        [string]$Name,
        [ValidateSet("OK", "WARN", "FAIL", "INFO")]
        [string]$Status,
        [string]$Detail
    )
    $checks.Add([pscustomobject]@{ Check = $Name; Status = $Status; Detail = $Detail })
}

function Get-DirectoryStats {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
        return [pscustomobject]@{ Files = 0; Bytes = 0L }
    }
    $files = @(Get-ChildItem -LiteralPath $Path -Recurse -File -ErrorAction SilentlyContinue)
    $bytes = [long](($files | Measure-Object -Property Length -Sum).Sum)
    return [pscustomobject]@{ Files = $files.Count; Bytes = $bytes }
}

function Format-ByteSize {
    param([long]$Bytes)
    if ($Bytes -ge 1TB) { return "{0:N2} TB" -f ($Bytes / 1TB) }
    if ($Bytes -ge 1GB) { return "{0:N2} GB" -f ($Bytes / 1GB) }
    if ($Bytes -ge 1MB) { return "{0:N1} MB" -f ($Bytes / 1MB) }
    if ($Bytes -ge 1KB) { return "{0:N1} KB" -f ($Bytes / 1KB) }
    return "$Bytes B"
}

function Get-BrokenMarkdownLinks {
    $broken = [System.Collections.Generic.List[string]]::new()
    $markdownPaths = @(& rg --files -g '*.md' -g '!shared/**' -g '!release/**' -g '!.runtime/**')
    $pattern = '\[[^\]]+\]\((?<target>[^)]+)\)'
    foreach ($markdownPath in $markdownPaths) {
        $file = Get-Item -LiteralPath (Join-Path $repoRoot $markdownPath)
        $content = Get-Content -LiteralPath $file.FullName -Raw
        foreach ($match in [regex]::Matches($content, $pattern)) {
            $target = $match.Groups['target'].Value.Trim()
            if (-not $target -or $target.StartsWith('#')) { continue }
            if ($target -match '^(https?://|mailto:|app://)') { continue }
            $target = $target.Trim('<', '>').Split('#')[0]
            if (-not $target) { continue }
            $decoded = [System.Uri]::UnescapeDataString($target)
            $candidate = Join-Path $file.DirectoryName $decoded
            if (-not (Test-Path -LiteralPath $candidate)) {
                $relativeFile = $file.FullName.Substring($repoRoot.Length).TrimStart('\', '/')
                $broken.Add("${relativeFile}: $target")
            }
        }
    }
    return $broken
}

$branch = (& git branch --show-current).Trim()
$remote = (& git remote get-url origin 2>$null).Trim()
Add-HealthCheck "Private source remote" ($(if ($remote -match 'draft-to-take-source') { "OK" } else { "FAIL" })) $remote
Add-HealthCheck "Git branch" ($(if ($branch -eq 'main') { "OK" } else { "WARN" })) $branch

$dirty = @(& git status --porcelain)
$dirtyStatus = if ($dirty.Count -eq 0) { "OK" } elseif ($Strict -and -not $IgnoreDirty) { "FAIL" } else { "WARN" }
Add-HealthCheck "Working tree" $dirtyStatus "$($dirty.Count) changed path(s)"

$requiredPaths = @(
    "backend/main.py",
    "frontend/index.html",
    "docker/docker-compose.yml",
    "installer/windows-native/model-packs.json",
    "compliance/model-registry.json",
    "docs/product/AI_HANDOVER_CURRENT.md",
    "docs/PROJECT_MAP.md"
)
$missing = @($requiredPaths | Where-Object { -not (Test-Path -LiteralPath (Join-Path $repoRoot $_)) })
Add-HealthCheck "Required project paths" ($(if ($missing.Count -eq 0) { "OK" } else { "FAIL" })) ($(if ($missing.Count) { $missing -join ', ' } else { "all present" }))

$backupFiles = @(& rg --files -g '*.backup' -g '*.bak' -g '*~' -g '!shared/**' -g '!release/**' -g '!.runtime/**')
Add-HealthCheck "Source backup files" ($(if ($backupFiles.Count -eq 0) { "OK" } else { "WARN" })) ($(if ($backupFiles.Count) { ($backupFiles -join ', ') } else { "none" }))

$brokenLinks = @(Get-BrokenMarkdownLinks)
Add-HealthCheck "Markdown links" ($(if ($brokenLinks.Count -eq 0) { "OK" } else { "FAIL" })) ($(if ($brokenLinks.Count) { "$($brokenLinks.Count) broken; first: $($brokenLinks[0])" } else { "all local links resolve" }))

$largeModules = @(Get-ChildItem frontend\src\modules -File -Filter *.js | ForEach-Object {
    $lineCount = (Get-Content -LiteralPath $_.FullName).Count
    if ($lineCount -ge 1500) { "{0} ({1})" -f $_.Name, $lineCount }
})
Add-HealthCheck "Large frontend modules" ($(if ($largeModules.Count -eq 0) { "OK" } else { "WARN" })) ($(if ($largeModules.Count) { $largeModules -join ', ' } else { "none above 1,500 lines" }))

$localRoots = [ordered]@{
    "repo shared" = Join-Path $repoRoot "shared"
    "repo runtime" = Join-Path $repoRoot ".runtime"
    "repo release" = Join-Path $repoRoot "release"
    "user shared" = Join-Path $env:USERPROFILE "DraftToTake\shared"
}
foreach ($entry in $localRoots.GetEnumerator()) {
    $stats = Get-DirectoryStats $entry.Value
    Add-HealthCheck "Storage: $($entry.Key)" "INFO" "$(Format-ByteSize $stats.Bytes), $($stats.Files) files"
}

$repoSharedStats = Get-DirectoryStats $localRoots['repo shared']
$userSharedStats = Get-DirectoryStats $localRoots['user shared']
if ($repoSharedStats.Files -gt 0 -and $userSharedStats.Files -gt 0) {
    Add-HealthCheck "Shared-data roots" "WARN" "both repo shared/ and %USERPROFILE%\DraftToTake\shared contain data; migrate deliberately"
} else {
    Add-HealthCheck "Shared-data roots" "OK" "one active data root"
}

if ($Deep) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File tools\audit_private_assets.ps1
    if ($LASTEXITCODE -ne 0) {
        Add-HealthCheck "Private asset audit" "FAIL" "audit failed"
    } else {
        Add-HealthCheck "Private asset audit" "OK" "passed"
    }

    node tests\frontend\check_syntax.mjs
    if ($LASTEXITCODE -ne 0) {
        Add-HealthCheck "Frontend syntax" "FAIL" "syntax check failed"
    } else {
        Add-HealthCheck "Frontend syntax" "OK" "passed"
    }
}

Write-Host ""
Write-Host "Draft to Take project health" -ForegroundColor Cyan
$checks | Format-Table -AutoSize -Wrap

$failures = @($checks | Where-Object Status -eq "FAIL")
if ($Strict -and $failures.Count -gt 0) {
    Write-Error "Project health failed: $($failures.Count) required check(s) failed."
    exit 1
}

Write-Host "Project health completed with $($failures.Count) failure(s)." -ForegroundColor $(if ($failures.Count) { "Yellow" } else { "Green" })
