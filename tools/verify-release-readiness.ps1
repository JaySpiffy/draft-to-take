param(
    [switch]$AllowDirty,
    [switch]$SkipBackend,
    [switch]$SkipInstaller,
    [switch]$FullFrontendRegression,
    [switch]$CommercialPackage
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $repoRoot

function Invoke-Gate {
    param([string]$Name, [scriptblock]$Command)
    Write-Host ""
    Write-Host "== $Name ==" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "Release gate failed: $Name"
    }
}

$healthArgs = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "tools\project-health.ps1", "-Strict", "-Deep")
if ($AllowDirty) { $healthArgs += "-IgnoreDirty" }
Invoke-Gate "Project health" { & powershell @healthArgs }

$checkArgs = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "tools\run_local_checks.ps1", "-SkipDockerBuild")
if ($SkipBackend) { $checkArgs += "-SkipBackend" }
if ($FullFrontendRegression) { $checkArgs += "-FullFrontendRegression" }
Invoke-Gate "Application tests" { & powershell @checkArgs }

$policyArgs = @("tools\check_commercial_release.py")
if (Test-Path -LiteralPath "release\windows-native\staging\app") {
    $policyArgs += @("--staging", "release\windows-native\staging\app")
}
if ($CommercialPackage) { $policyArgs += "--commercial-package" }
Invoke-Gate "Model and packaging policy" { python @policyArgs }

if (-not $SkipInstaller) {
    Invoke-Gate "Native installer staging" {
        powershell -NoProfile -ExecutionPolicy Bypass -File installer\windows-native\scripts\smoke-installer.ps1 -CheckStaging -CheckCompiler
    }
}

$publicRepo = "C:\dev\IndexTTS-Workflow-Studio"
if (Test-Path -LiteralPath (Join-Path $publicRepo ".git")) {
    $publicRemote = (& git -C $publicRepo remote get-url origin).Trim()
    if ($publicRemote -notmatch 'JaySpiffy/draft-to-take(?:\.git)?$') {
        throw "Public launcher remote is not JaySpiffy/draft-to-take: $publicRemote"
    }
    Write-Host "[OK] Public launcher boundary: $publicRemote"
}

Write-Host ""
Write-Host "All requested release-readiness gates passed. Nothing was published." -ForegroundColor Green
