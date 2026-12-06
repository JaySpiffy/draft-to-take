[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

foreach ($sidecarName in @("script-llm", "omnivoice", "moss-sfx", "ace-music")) {
    $sidecarPidPath = Get-NativeSidecarPidPath -Name $sidecarName
    if (-not (Test-Path -LiteralPath $sidecarPidPath)) {
        continue
    }

    $sidecarPidText = (Get-Content -LiteralPath $sidecarPidPath -Raw).Trim()
    if (-not $sidecarPidText) {
        Remove-Item -LiteralPath $sidecarPidPath -Force
        continue
    }

    $sidecarPid = 0
    if (-not [int]::TryParse($sidecarPidText, [ref]$sidecarPid)) {
        Remove-Item -LiteralPath $sidecarPidPath -Force
        Write-Host "[INFO] Invalid $sidecarName sidecar pid file removed."
        continue
    }

    $sidecarProcess = Get-Process -Id $sidecarPid -ErrorAction SilentlyContinue
    if ($sidecarProcess) {
        Write-Host "[INFO] Stopping Draft to Take $sidecarName sidecar process $sidecarPidText"
        Stop-Process -Id $sidecarPid -Force
    }
    Remove-Item -LiteralPath $sidecarPidPath -Force
}

$pidPath = Get-NativePidPath
if (-not (Test-Path -LiteralPath $pidPath)) {
    Write-Host "[INFO] No native backend pid file found."
    return
}

$pidText = (Get-Content -LiteralPath $pidPath -Raw).Trim()
if (-not $pidText) {
    Remove-Item -LiteralPath $pidPath -Force
    Write-Host "[INFO] Empty pid file removed."
    return
}

$pid = 0
if (-not [int]::TryParse($pidText, [ref]$pid)) {
    Remove-Item -LiteralPath $pidPath -Force
    Write-Host "[INFO] Invalid native backend pid file removed."
    return
}

$process = Get-Process -Id $pid -ErrorAction SilentlyContinue
if (-not $process) {
    Remove-Item -LiteralPath $pidPath -Force
    Write-Host "[INFO] Native backend process was not running."
    return
}

Write-Host "[INFO] Stopping Draft to Take native backend process $pidText"
Stop-Process -Id $pid -Force
Remove-Item -LiteralPath $pidPath -Force
Write-Host "[OK] Stopped. Shared files were not deleted."
