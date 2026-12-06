[CmdletBinding()]
param(
    [switch]$NoBrowser,
    [switch]$Foreground,
    [switch]$RefreshRuntime,
    [switch]$SkipModelDownload,
    [int]$Port = 0,
    [string]$HostName = ""
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

$pythonExe = Get-NativePythonPath -RepoRoot $repoRoot
$runtimeNeedsRepair = $false

if (Test-Path -LiteralPath $pythonExe) {
    if (-not (Test-NativeVenvIntegrity -RepoRoot $repoRoot -ShowDetails)) {
        Write-Warning "Draft to Take native runtime is incomplete or corrupted. Repairing it now."
        $runtimeNeedsRepair = $true
    } elseif (-not (Test-NativeRuntimeImports -PythonExe $pythonExe -ShowDetails)) {
        Write-Warning "Draft to Take native runtime is missing one or more required Python packages. Repairing it now."
        $runtimeNeedsRepair = $true
    }
} else {
    $runtimeNeedsRepair = $true
}

if ($RefreshRuntime -or $runtimeNeedsRepair) {
    Write-Host "[INFO] Preparing Draft to Take native runtime"
    $bootstrapArgs = @("-ExecutionPolicy", "Bypass", "-File", (Join-Path $PSScriptRoot "bootstrap-runtime.ps1"))
    if ($SkipModelDownload -or $runtimeNeedsRepair) {
        $bootstrapArgs += "-SkipModelDownload"
    }
    & powershell @bootstrapArgs
    if ($LASTEXITCODE -ne 0) {
        throw "Native runtime bootstrap failed"
    }

    if (-not (Test-NativeRuntimeImports -PythonExe $pythonExe -ShowDetails)) {
        throw "Native runtime repair finished, but required Python packages are still missing. Run DraftToTake-Diagnostics.bat for details."
    }
}

$startArgs = @("-ExecutionPolicy", "Bypass", "-File", (Join-Path $PSScriptRoot "start-native.ps1"))
if ($NoBrowser) {
    $startArgs += "-NoBrowser"
}
if ($Foreground) {
    $startArgs += "-Foreground"
}
if ($Port -gt 0) {
    $startArgs += @("-Port", [string]$Port)
}
if ($HostName) {
    $startArgs += @("-HostName", $HostName)
}

& powershell @startArgs
if ($LASTEXITCODE -ne 0) {
    throw "Draft to Take native runtime failed to start"
}
