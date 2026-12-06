[CmdletBinding()]
param(
    [switch]$CheckStaging,
    [switch]$CheckCompiler
)

$ErrorActionPreference = "Stop"

$scriptRoot = Split-Path -Parent $PSCommandPath
$repoRoot = (Resolve-Path (Join-Path $scriptRoot "..\..\..")).Path
$releaseRoot = Join-Path $repoRoot "release\windows-native"
$appRoot = Join-Path $releaseRoot "staging\app"
$issPath = Join-Path $repoRoot "installer\windows-native\DraftToTakeNative.iss"

function Get-InnoCompilerPath {
    $iscc = Get-Command ISCC.exe -ErrorAction SilentlyContinue
    if ($iscc) {
        return $iscc.Source
    }

    $candidates = @(
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
    )

    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) {
            return $candidate
        }
    }

    return $null
}

$requiredRepoFiles = @(
    "installer\windows-native\DraftToTakeNative.iss",
    "installer\windows-native\scripts\build-installer.ps1",
    "installer\windows-native\scripts\launch-native.ps1",
    "installer\windows-native\scripts\diagnostics-native.ps1",
    "installer\windows-native\scripts\install-model-packs.ps1",
    "installer\windows-native\scripts\install-full-studio.ps1",
    "installer\windows-native\scripts\install-script-llm-runtime.ps1",
    "installer\windows-native\scripts\start-script-llm-native.ps1",
    "installer\windows-native\scripts\bootstrap-omnivoice-runtime.ps1",
    "installer\windows-native\scripts\start-omnivoice-native.ps1",
    "installer\windows-native\scripts\bootstrap-sound-runtimes.ps1",
    "installer\windows-native\scripts\start-sound-worker-native.ps1",
    "installer\windows-native\scripts\start-moss-sfx-native.ps1",
    "installer\windows-native\scripts\start-ace-music-native.ps1",
    "installer\windows-native\scripts\install_model_packs.py",
    "installer\windows-native\model-packs.json",
    "installer\windows-native\update-channel.json",
    "installer\windows-native\launchers\DraftToTake.bat",
    "installer\windows-native\launchers\DraftToTake-Install-Full-Studio.bat",
    "installer\windows-native\launchers\DraftToTake-Stop.bat",
    "installer\windows-native\launchers\DraftToTake-Diagnostics.bat",
    "installer\windows-native\launchers\DraftToTake-Open-Data.bat",
    "docker\download_models.py",
    "docker\script_llm_service.py",
    "docker\omnivoice_service.py",
    "docker\sound_service_common.py",
    "docker\moss_sfx_service.py",
    "docker\ace_music_service.py"
)

foreach ($relative in $requiredRepoFiles) {
    $path = Join-Path $repoRoot $relative
    if (-not (Test-Path -LiteralPath $path)) {
        throw "Missing installer file: $relative"
    }
}

$iss = Get-Content -Raw -LiteralPath $issPath
if ($iss -notmatch 'MyAppVersion "3\.0\.0"') {
    throw "Native installer version does not match the current 3.0.0 release channel"
}
$updateChannel = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\update-channel.json") | ConvertFrom-Json
if ($updateChannel.current_version -ne "3.0.0") {
    throw "Native update channel version does not match the installer"
}
if ($iss -notmatch "PrivilegesRequired=lowest") {
    throw "Native installer should default to per-user install privileges"
}
if ($iss -match "shared\\models\\checkpoints\\.*\.(pth|safetensors|bin)") {
    throw "Installer script must not bundle model weights"
}
if ($iss -notmatch "DraftToTake\\shared") {
    throw "Installer script should tell users that shared data is preserved"
}
if ($iss -notmatch '\[Types\]' -or $iss -notmatch 'Full Studio \(recommended\)' -or $iss -notmatch 'Core dialogue only') {
    throw "Installer script should offer Full Studio and Core install types"
}
if ($iss -match 'Name:\s*"setupruntime";[^\r\n]*Flags:\s*[^\r\n]*checkedonce') {
    throw "Runtime setup should be offered on updates too; do not mark setupruntime checkedonce"
}
if ($iss -notmatch 'Name:\s*"cleannativeruntime"' -or $iss -notmatch '\[InstallDelete\][\s\S]*\{app\}\\\.runtime[^\r\n]*Tasks:\s*cleannativeruntime') {
    throw "Installer should offer an explicit clean local runtime reinstall option that deletes only {app}\.runtime"
}
if ($iss -notmatch '\[Components\]' -or $iss -notmatch 'models\\script' -or $iss -notmatch 'models\\voiceforge') {
    throw "Installer script should expose the expected beta model-pack components"
}
if ($iss -notmatch 'models\\sound') {
    throw "Installer should expose the commercial-safe MOSS/ACE sound-design pack"
}
if ($iss -notmatch 'models\\transcription') {
    throw "Installer should expose the Whisper Turbo + ECAPA local transcription pack"
}
if ($iss -notmatch 'CreateInputDirPage' -or $iss -notmatch 'DRAFT_TO_TAKE_SHARED_DIR') {
    throw "Installer should allow selecting a custom drive/folder for shared data and models"
}
if ($iss -notmatch 'bootstrap-omnivoice-runtime\.ps1') {
    throw "Free-beta Full Studio should prepare the OmniVoice Voice Designer runtime"
}
if ($iss -notmatch 'install-script-llm-runtime\.ps1') {
    throw "Installer script should prepare the native Script LLM runtime when Qwen is selected"
}
if ($iss -notmatch 'CreateOutputProgressPage' -or $iss -notmatch 'RunNativeSetupStep' -or $iss -notmatch 'SW_HIDE') {
    throw "Installer should show a staged preparation page while keeping PowerShell hidden"
}
$runSectionMatch = [regex]::Match($iss, '(?s)\[Run\]\s*(.*?)(?:\r?\n\[)')
if (-not $runSectionMatch.Success) {
    throw "Installer script is missing its Run section"
}
if ($runSectionMatch.Groups[1].Value -match 'bootstrap-runtime\.ps1') {
    throw "Installer runtime preparation should be owned by the fail-fast Inno coordinator, not detached Run entries"
}

$modelManifest = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\model-packs.json") | ConvertFrom-Json
$fullStudioGroup = @($modelManifest.groups.'full-studio')
foreach ($packId in @("core-indextts2", "script-llm-qwen", "omnivoice", "moss-sfx", "ace-music", "whisper-large-v3-turbo", "speechbrain-speaker-ecapa")) {
    if ($fullStudioGroup -notcontains $packId) {
        throw "Full Studio model group is missing $packId"
    }
}
$whisperPack = @($modelManifest.packs | Where-Object { $_.id -eq "whisper-large-v3-turbo" })[0]
if ($whisperPack.repo_id -ne "mobiuslabsgmbh/faster-whisper-large-v3-turbo") {
    throw "Full Studio transcription must use the pinned Whisper Large v3 Turbo runtime conversion"
}
if (@($whisperPack.required_files).Count -lt 4) {
    throw "Whisper Turbo model pack must define integrity markers so partial downloads are never reported as ready"
}
foreach ($packId in @("moss-sfx", "ace-music")) {
    if (@($modelManifest.groups.'sound-design') -notcontains $packId) {
        throw "Sound-design model group is missing $packId"
    }
}
$mossPack = @($modelManifest.packs | Where-Object { $_.id -eq "moss-sfx" })[0]
if ($mossPack.cache_relative_to_shared -ne "models/moss-sfx-native") {
    throw "MOSS native model pack must use the Windows-compatible cache at shared/models/moss-sfx-native"
}
if (@($mossPack.required_files).Count -lt 4) {
    throw "MOSS model pack must define integrity markers so partial downloads are never reported as ready"
}
$acePack = @($modelManifest.packs | Where-Object { $_.id -eq "ace-music" })[0]
if ($acePack.target_relative_to_shared -ne "models/ace-step") {
    throw "ACE-Step model pack must reuse the native worker model folder at shared/models/ace-step"
}
if (@($acePack.required_files).Count -lt 6) {
    throw "ACE-Step model pack must define integrity markers so partial downloads are never reported as ready"
}
$modelPackInstaller = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\install_model_packs.py")
if ($modelPackInstaller -notmatch '"partial"' -or $modelPackInstaller -notmatch 'inspect_required_files') {
    throw "Native model-pack status must distinguish partial downloads from installed packs"
}
$soundWorkerLauncher = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\start-sound-worker-native.ps1")
if ($soundWorkerLauncher -notmatch 'models\\moss-sfx-native') {
    throw "The native MOSS worker must use the Windows-compatible model cache"
}
$nativeRuntimeLibrary = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\lib\NativeRuntime.ps1")
if ($nativeRuntimeLibrary -notmatch 'DRAFT_TO_TAKE_RUNTIME_MODE" "native') {
    throw "The native runtime must identify itself so the in-app Model Manager cannot run inside Docker"
}
if ($nativeRuntimeLibrary -notmatch 'UV_PYTHON_INSTALL_DIR') {
    throw "Managed uv Python toolchains must live inside {app}\.runtime so uninstall leaves no AppData\Roaming\uv orphans"
}
$llmInstaller = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\install-script-llm-runtime.ps1")
if ($llmInstaller -notmatch 'Remove-Item -LiteralPath \$downloadRoot') {
    throw "Script LLM installer must clean up temporary zip downloads after extracting llama-server.exe"
}
if ($iss -notmatch 'DraftToTake\\native' -or $iss -notmatch 'DraftToTake\\Updates' -or $iss -notmatch 'CleanupNativeCachesAndPromptUserData') {
    throw "Uninstaller must remove native pip/uv/update caches and offer AI model cleanup"
}

$launcher = Get-Content -Raw -LiteralPath (Join-Path $repoRoot "installer\windows-native\scripts\launch-native.ps1")
if ($launcher -match "docker\s") {
    throw "launch-native.ps1 should not shell out to Docker"
}
if ($launcher -notmatch "Test-NativeRuntimeImports") {
    throw "launch-native.ps1 should verify native Python imports and repair stale runtime environments"
}

if ($CheckStaging) {
    $requiredStagedFiles = @(
        "DraftToTake.bat",
        "DraftToTake-Install-Full-Studio.bat",
        "DraftToTake-Stop.bat",
        "DraftToTake-Diagnostics.bat",
        "DraftToTake-Open-Data.bat",
        "pyproject.toml",
        "backend\main.py",
        "frontend\index.html",
        "indextts\__init__.py",
        "docker\download_models.py",
        "docker\script_llm_service.py",
        "docker\omnivoice_service.py",
        "docker\sound_service_common.py",
        "docker\moss_sfx_service.py",
        "docker\ace_music_service.py",
        "runtime\tools\uv\uv.exe",
        "runtime\tools\ffmpeg\ffmpeg.exe",
        "installer\windows-native\model-packs.json",
        "installer\windows-native\scripts\launch-native.ps1",
        "installer\windows-native\scripts\start-native.ps1",
        "installer\windows-native\scripts\bootstrap-runtime.ps1",
        "installer\windows-native\scripts\install-model-packs.ps1",
        "installer\windows-native\scripts\install-full-studio.ps1",
        "installer\windows-native\scripts\install-script-llm-runtime.ps1",
        "installer\windows-native\scripts\start-script-llm-native.ps1",
        "installer\windows-native\scripts\bootstrap-omnivoice-runtime.ps1",
        "installer\windows-native\scripts\start-omnivoice-native.ps1",
        "installer\windows-native\scripts\bootstrap-sound-runtimes.ps1",
        "installer\windows-native\scripts\start-sound-worker-native.ps1",
        "installer\windows-native\scripts\start-moss-sfx-native.ps1",
        "installer\windows-native\scripts\start-ace-music-native.ps1",
        "installer\windows-native\scripts\install_model_packs.py"
    )

    foreach ($relative in $requiredStagedFiles) {
        $path = Join-Path $appRoot $relative
        if (-not (Test-Path -LiteralPath $path)) {
            throw "Missing staged installer payload file: $relative"
        }
    }

    $forbiddenStagedPaths = @(
        ".git",
        ".runtime\windows-native\.venv",
        "installer\windows-native\windows-native",
        "shared\models\checkpoints\gpt.pth",
        "shared\models\checkpoints\s2mel.pth"
    )

    foreach ($relative in $forbiddenStagedPaths) {
        $path = Join-Path $appRoot $relative
        if (Test-Path -LiteralPath $path) {
            throw "Forbidden staged installer payload path: $relative"
        }
    }
}

if ($CheckCompiler) {
    $isccPath = Get-InnoCompilerPath
    if (-not $isccPath) {
        throw "Inno Setup compiler ISCC.exe was not found"
    }
}

Write-Host "[OK] Native installer smoke passed"
