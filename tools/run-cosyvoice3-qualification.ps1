[CmdletBinding()]
param(
    [string]$TargetGpuPattern = 'RTX 5070 Ti',
    [int]$MinimumFreeDiskGb = 35,
    [int]$MaximumBaselineVramMb = 1536,
    [int]$RequiredVramHeadroomMb = 384,
    [switch]$SkipBuild,
    [switch]$PreflightOnly,
    [switch]$AllowNonTargetGpu,
    [switch]$AllowDirtyWorktree
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$composeFiles = @(
    '-f', (Join-Path $repoRoot 'docker\docker-compose.yml'),
    '-f', (Join-Path $repoRoot 'docker\docker-compose.gpu.yml'),
    '--profile', 'cosy-dialogue'
)

function Invoke-DockerCompose {
    param([Parameter(Mandatory)][string[]]$Arguments)

    & docker compose @composeFiles @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose failed with exit code $LASTEXITCODE"
    }
}

function Get-PrimaryGpuSnapshot {
    $raw = & nvidia-smi `
        --query-gpu=index,name,driver_version,memory.total,memory.used,utilization.gpu `
        --format=csv,noheader,nounits
    if ($LASTEXITCODE -ne 0 -or -not $raw) {
        throw 'nvidia-smi did not return an NVIDIA GPU.'
    }

    $parts = @($raw | Select-Object -First 1) -split ',\s*'
    if ($parts.Count -lt 6) {
        throw "Could not parse nvidia-smi output: $raw"
    }

    return [ordered]@{
        index = [int]$parts[0]
        name = $parts[1]
        driver_version = $parts[2]
        memory_total_mb = [int]$parts[3]
        memory_used_mb = [int]$parts[4]
        utilization_percent = [int]$parts[5]
        captured_at = (Get-Date).ToUniversalTime().ToString('o')
    }
}

function Wait-JsonEndpoint {
    param(
        [Parameter(Mandatory)][string]$Uri,
        [int]$TimeoutSeconds = 180
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        try {
            return Invoke-RestMethod -Uri $Uri -Method Get -TimeoutSec 5
        } catch {
            Start-Sleep -Seconds 2
        }
    } while ((Get-Date) -lt $deadline)

    throw "Timed out waiting for $Uri"
}

function Get-SourceIdentity {
    $git = Get-Command git -ErrorAction SilentlyContinue
    if (-not $git -or -not (Test-Path (Join-Path $repoRoot '.git'))) {
        throw 'Dialogue qualification requires a versioned private source checkout so the tested code is identifiable.'
    }

    $commit = (& git -C $repoRoot rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or -not $commit) {
        throw 'Could not identify the private source commit.'
    }
    $changes = @(& git -C $repoRoot status --short)
    if ($changes.Count -gt 0 -and -not $AllowDirtyWorktree) {
        throw 'The private source worktree is dirty. Create the private checkpoint first, or use -AllowDirtyWorktree only for a non-release rehearsal.'
    }

    return [ordered]@{
        commit = $commit
        dirty = $changes.Count -gt 0
        changed_paths = @($changes)
    }
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Docker Desktop is not installed or docker.exe is not on PATH.'
}
if (-not (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) {
    throw 'nvidia-smi is not available. Install a current NVIDIA driver first.'
}

$source = Get-SourceIdentity
$gpuBefore = Get-PrimaryGpuSnapshot
$isTargetGpu = $gpuBefore.name -match $TargetGpuPattern
if (-not $isTargetGpu -and -not $AllowNonTargetGpu) {
    throw "This qualification run targets $TargetGpuPattern. Found $($gpuBefore.name) with $($gpuBefore.memory_total_mb) MB. Use -AllowNonTargetGpu only when intentionally recording separate compatibility evidence."
}
if ($gpuBefore.memory_used_mb -gt $MaximumBaselineVramMb) {
    throw "Baseline GPU use is $($gpuBefore.memory_used_mb) MB. Close games and GPU-heavy applications, then retry below $MaximumBaselineVramMb MB."
}

$driveName = [System.IO.Path]::GetPathRoot($repoRoot).TrimEnd('\').TrimEnd(':')
$drive = Get-PSDrive -Name $driveName
$freeDiskGb = [math]::Round($drive.Free / 1GB, 2)
if ($freeDiskGb -lt $MinimumFreeDiskGb) {
    throw "Only $freeDiskGb GB is free on $($drive.Name):. Free at least $MinimumFreeDiskGb GB before downloading/building the optional engine."
}

$preflight = [ordered]@{
    schema_version = 1
    gate = 'cosyvoice3-dialogue-qualification'
    started_at = (Get-Date).ToUniversalTime().ToString('o')
    repo_root = $repoRoot
    source = $source
    target_gpu_pattern = $TargetGpuPattern
    target_gpu_match = $isTargetGpu
    gpu_before = $gpuBefore
    free_disk_gb = $freeDiskGb
    thresholds = [ordered]@{
        minimum_free_disk_gb = $MinimumFreeDiskGb
        maximum_baseline_vram_mb = $MaximumBaselineVramMb
        required_vram_headroom_mb = $RequiredVramHeadroomMb
    }
}

Write-Host "[OK] Source commit: $($source.commit)"
Write-Host "[OK] GPU: $($gpuBefore.name) | $($gpuBefore.memory_total_mb) MB | baseline $($gpuBefore.memory_used_mb) MB"
Write-Host "[OK] Free disk: $freeDiskGb GB"

if ($PreflightOnly) {
    $preflight | ConvertTo-Json -Depth 8
    exit 0
}

$upArguments = @('up', '-d')
if (-not $SkipBuild) {
    $upArguments += '--build'
}
$upArguments += @('backend', 'frontend', 'cosy-dialogue')

Write-Host '[INFO] Starting the isolated CosyVoice3 validation stack'
Invoke-DockerCompose -Arguments $upArguments
$null = Wait-JsonEndpoint -Uri 'http://127.0.0.1:8001/health' -TimeoutSeconds 240
$null = Wait-JsonEndpoint -Uri 'http://127.0.0.1:8065/health' -TimeoutSeconds 240

$speakerResponse = Invoke-RestMethod -Uri 'http://127.0.0.1:8001/api/speakers/' -Method Get -TimeoutSec 120
$speakerCount = @($speakerResponse.speakers).Count
if ($speakerCount -lt 3) {
    throw "The full gate needs at least 3 prepared voices. Found $speakerCount."
}

$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$runName = "cosyvoice3-qualification-$stamp"
$containerRunDir = "/app/shared/data/benchmarks/$runName"
$hostRunDir = Join-Path $repoRoot "shared\data\benchmarks\$runName"
$benchmarkExitCode = $null
$unloadResult = $null

try {
    Write-Host "[INFO] Running the full CosyVoice3 matrix as $runName"
    & docker compose @composeFiles exec -T backend `
        python3 backend/scripts/dialogue_engine_benchmark.py `
        --profile full `
        --engine cosyvoice3 `
        --output-dir $containerRunDir `
        --fail-fast
    $benchmarkExitCode = $LASTEXITCODE
} finally {
    try {
        $unloadResult = Invoke-RestMethod -Uri 'http://127.0.0.1:8065/unload' -Method Post -TimeoutSec 120
    } catch {
        $unloadResult = [ordered]@{ success = $false; error = $_.Exception.Message }
    }
    Start-Sleep -Seconds 3
}

if (-not (Test-Path $hostRunDir)) {
    throw "The benchmark did not create its evidence directory. Exit code: $benchmarkExitCode"
}

$resultsPath = Join-Path $hostRunDir 'results.json'
if (-not (Test-Path $resultsPath)) {
    throw "The benchmark did not write results.json. Exit code: $benchmarkExitCode"
}

$results = Get-Content $resultsPath -Raw | ConvertFrom-Json
$summary = @($results.summary | Where-Object { $_.engine_id -eq 'cosyvoice3' }) | Select-Object -First 1
if (-not $summary) {
    throw 'The benchmark results do not contain a CosyVoice3 summary.'
}

$gpuAfter = Get-PrimaryGpuSnapshot
$peakVramMb = [double]$summary.max_peak_vram_mb
$vramHeadroomMb = [math]::Round($gpuBefore.memory_total_mb - $peakVramMb, 2)
$allGenerationsPassed = (
    $benchmarkExitCode -eq 0 -and
    [int]$summary.attempted -gt 0 -and
    [int]$summary.successful -eq [int]$summary.attempted -and
    [int]$summary.failed -eq 0
)
$headroomPassed = $peakVramMb -gt 0 -and $vramHeadroomMb -ge $RequiredVramHeadroomMb
$unloadPassed = $unloadResult.success -ne $false
$automaticPass = $allGenerationsPassed -and $headroomPassed -and $unloadPassed

$gateEvidence = [ordered]@{
    schema_version = 1
    gate = 'cosyvoice3-dialogue-qualification'
    automatic_status = if ($automaticPass) { 'passed_awaiting_listening_review' } else { 'failed' }
    preflight = $preflight
    benchmark_exit_code = $benchmarkExitCode
    benchmark_summary = $summary
    checks = [ordered]@{
        all_generations_passed = $allGenerationsPassed
        vram_headroom_passed = $headroomPassed
        unload_passed = $unloadPassed
    }
    measured = [ordered]@{
        peak_vram_mb = $peakVramMb
        vram_headroom_mb = $vramHeadroomMb
        gpu_after_unload = $gpuAfter
    }
    unload_result = $unloadResult
    finished_at = (Get-Date).ToUniversalTime().ToString('o')
    manual_gate_remaining = 'Complete listening_review.html and keep the exported review JSON beside this file.'
}
$gateEvidence | ConvertTo-Json -Depth 12 | Set-Content (Join-Path $hostRunDir 'gate-host-evidence.json') -Encoding utf8

if (-not $automaticPass) {
    throw "CosyVoice3 failed automatic dialogue qualification. Inspect $hostRunDir\gate-host-evidence.json"
}

Write-Host "[PASS] Automatic dialogue qualification passed with $vramHeadroomMb MB measured headroom."
Write-Host "[NEXT] Complete the blind listening review: $hostRunDir\listening_review.html"
Write-Host '[NEXT] Export the review, then finalize it with:'
Write-Host "       powershell -NoProfile -ExecutionPolicy Bypass -File tools\finalize-cosyvoice3-qualification.ps1 -RunDirectory `"$hostRunDir`" -ReviewPath `"<downloaded listening-review-completed.json>`" -Decision pass"
Write-Host '[NOTE] Installer inclusion remains blocked until gate-final-decision.json records installer_inclusion_authorized=true.'
