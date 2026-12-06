[CmdletBinding()]
param(
    [string[]]$Packs = @("full-studio"),
    [switch]$Status
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

$pythonExe = Get-NativePythonPath -RepoRoot $repoRoot
if (-not (Test-Path -LiteralPath $pythonExe)) {
    Write-Host "[INFO] Preparing Draft to Take native runtime before installing model packs"
    & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "bootstrap-runtime.ps1") -SkipModelDownload
    if ($LASTEXITCODE -ne 0) {
        throw "Native runtime bootstrap failed"
    }
}

$manifestPath = Join-Path $repoRoot "installer\windows-native\model-packs.json"
$installerScript = Join-Path $PSScriptRoot "install_model_packs.py"

if (-not (Test-Path -LiteralPath $manifestPath)) {
    throw "Model pack manifest was not found at $manifestPath"
}
if (-not (Test-Path -LiteralPath $installerScript)) {
    throw "Model pack installer was not found at $installerScript"
}

if (-not $Packs -or @($Packs).Count -eq 0) {
    $Packs = @("full-studio")
}

$pythonArgs = @(
    "--manifest", $manifestPath,
    "--repo-root", $repoRoot,
    "--packs"
) + $Packs

if ($Status) {
    $pythonArgs += "--status"
}

& $pythonExe $installerScript @pythonArgs
if ($LASTEXITCODE -ne 0) {
    throw "Draft to Take model pack install failed"
}

if (-not $Status) {
    Register-NativeModelPacks -RepoRoot $repoRoot -RequestedPacks $Packs
}
