[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$RunDirectory,
    [string]$ReviewPath = "",
    [ValidateSet("pass", "fail")][string]$Decision = "pass",
    [string]$Reviewer = $env:USERNAME,
    [string]$Notes = ""
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$benchmarkRoot = (Resolve-Path (Join-Path $repoRoot "shared\data\benchmarks")).Path
$runDir = (Resolve-Path $RunDirectory).Path

try {
    $runRelative = [System.IO.Path]::GetRelativePath($benchmarkRoot, $runDir)
} catch {
    throw "Could not resolve the benchmark run relative to $benchmarkRoot"
}
if ($runRelative -eq ".." -or $runRelative.StartsWith("..\") -or [System.IO.Path]::IsPathRooted($runRelative)) {
    throw "The run directory must be inside $benchmarkRoot"
}
if (-not $Reviewer.Trim()) {
    throw "A reviewer name is required."
}
if ($Decision -eq "fail" -and -not $Notes.Trim()) {
    throw "A failed gate decision needs a short reason in -Notes."
}

if (-not $ReviewPath) {
    $ReviewPath = Join-Path $runDir "listening-review-completed.json"
}
$resolvedReview = (Resolve-Path $ReviewPath).Path
$canonicalReview = Join-Path $runDir "listening-review-completed.json"
if (-not [string]::Equals($resolvedReview, $canonicalReview, [System.StringComparison]::OrdinalIgnoreCase)) {
    Copy-Item -LiteralPath $resolvedReview -Destination $canonicalReview -Force
    Write-Host "[INFO] Copied the completed listening review into the private gate evidence folder."
}

$containerRunDir = "/app/shared/data/benchmarks/" + ($runRelative -replace "\\", "/")
$arguments = @(
    "compose",
    "-f", (Join-Path $repoRoot "docker\docker-compose.yml"),
    "-f", (Join-Path $repoRoot "docker\docker-compose.gpu.yml"),
    "--profile", "cosy-dialogue",
    "exec", "-T", "backend",
    "python3", "backend/scripts/finalize_dialogue_engine_gate.py",
    "--run-dir", $containerRunDir,
    "--review", "$containerRunDir/listening-review-completed.json",
    "--engine", "cosyvoice3",
    "--reviewer", $Reviewer,
    "--decision", $Decision
)
if ($Notes) {
    $arguments += @("--notes", $Notes)
}

& docker @arguments
if ($LASTEXITCODE -ne 0) {
    throw "The listening review did not authorize CosyVoice3 installer inclusion."
}

$decisionPath = Join-Path $runDir "gate-final-decision.json"
if (-not (Test-Path -LiteralPath $decisionPath)) {
    throw "The final gate decision was not written to $decisionPath"
}

Write-Host "[PASS] CosyVoice3 dialogue qualification finalized: $decisionPath"
Write-Host "[NEXT] Keep this private evidence with the tested source commit before changing the installer."
