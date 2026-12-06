[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$scriptRoot = Split-Path -Parent $PSCommandPath

& powershell -ExecutionPolicy Bypass -File (Join-Path $scriptRoot "install-model-packs.ps1") -Packs full-studio
if ($LASTEXITCODE -ne 0) {
    throw "Full Studio model pack install failed"
}

& powershell -ExecutionPolicy Bypass -File (Join-Path $scriptRoot "bootstrap-omnivoice-runtime.ps1")
if ($LASTEXITCODE -ne 0) {
    throw "Full Studio Voice Designer runtime install failed"
}

& powershell -ExecutionPolicy Bypass -File (Join-Path $scriptRoot "install-script-llm-runtime.ps1")
if ($LASTEXITCODE -ne 0) {
    throw "Full Studio Script LLM runtime install failed"
}

& powershell -ExecutionPolicy Bypass -File (Join-Path $scriptRoot "bootstrap-sound-runtimes.ps1")
if ($LASTEXITCODE -ne 0) {
    throw "Full Studio sound-generation runtime install failed"
}

Write-Host "[OK] Full Studio dialogue, Voice Designer, script analysis, SFX, ambience, and music runtimes are ready"
