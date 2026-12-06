[CmdletBinding()]
param(
    [ValidateSet("cuda-12.4", "cuda-13.3", "cpu", "vulkan")]
    [string]$Runtime = "",
    [string]$ReleaseTag = "",
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

. (Join-Path $PSScriptRoot "lib\NativeRuntime.ps1")

$repoRoot = Get-DraftToTakeRepoRoot
Initialize-NativeEnvironment -RepoRoot $repoRoot

if (-not $Runtime) {
    $Runtime = if ($env:SCRIPT_LLM_LLAMA_CPP_RUNTIME) { $env:SCRIPT_LLM_LLAMA_CPP_RUNTIME } else { "cuda-12.4" }
}
if (-not $ReleaseTag) {
    $ReleaseTag = if ($env:SCRIPT_LLM_LLAMA_CPP_RELEASE_TAG) { $env:SCRIPT_LLM_LLAMA_CPP_RELEASE_TAG } else { "b9707" }
}

$runtimeDir = Get-NativeScriptLlmRuntimeDir -RepoRoot $repoRoot
$serverPath = Join-Path $runtimeDir "llama-server.exe"

if ((Test-Path -LiteralPath $serverPath) -and -not $Force) {
    Write-Host "[OK] Native script LLM runtime already exists at $serverPath"
    Register-NativeModelPacks -RepoRoot $repoRoot -RequestedPacks @("script")
    return
}

New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null

$downloadRoot = Join-Path (Get-NativeStateDir) "script-llm-downloads"
$extractRoot = Join-Path $downloadRoot "extract"
New-Item -ItemType Directory -Force -Path $downloadRoot | Out-Null
if (Test-Path -LiteralPath $extractRoot) {
    Remove-Item -LiteralPath $extractRoot -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $extractRoot | Out-Null

function Get-LlamaReleaseAsset {
    param(
        [object]$Release,
        [string]$Pattern,
        [string]$Description
    )

    $asset = @($Release.assets | Where-Object { $_.name -match $Pattern } | Select-Object -First 1)
    if (-not $asset) {
        $available = ($Release.assets | Select-Object -ExpandProperty name) -join ", "
        throw "Could not find llama.cpp $Description asset matching $Pattern in release $($Release.tag_name). Available assets: $available"
    }
    return $asset
}

function Install-LlamaZipAsset {
    param([object]$Asset)

    $zipPath = Join-Path $downloadRoot $Asset.name
    Write-Host "[INFO] Downloading $($Asset.name)"
    Invoke-WebRequest -Uri $Asset.browser_download_url -OutFile $zipPath -Headers @{ "User-Agent" = "DraftToTakeNativeInstaller" }

    $assetExtractRoot = Join-Path $extractRoot ([System.IO.Path]::GetFileNameWithoutExtension($Asset.name))
    if (Test-Path -LiteralPath $assetExtractRoot) {
        Remove-Item -LiteralPath $assetExtractRoot -Recurse -Force
    }
    New-Item -ItemType Directory -Force -Path $assetExtractRoot | Out-Null
    Expand-Archive -LiteralPath $zipPath -DestinationPath $assetExtractRoot -Force

    Get-ChildItem -LiteralPath $assetExtractRoot -Recurse -File |
        ForEach-Object {
            Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $runtimeDir $_.Name) -Force
        }
}

$releaseUrl = "https://api.github.com/repos/ggml-org/llama.cpp/releases/tags/$ReleaseTag"
Write-Host "[INFO] Resolving llama.cpp release $ReleaseTag"
$release = Invoke-RestMethod -Uri $releaseUrl -Headers @{ "User-Agent" = "DraftToTakeNativeInstaller" }

switch ($Runtime) {
    "cuda-12.4" {
        $assets = @(
            (Get-LlamaReleaseAsset -Release $release -Pattern "llama-.*-bin-win-cuda-12\.4-x64\.zip$" -Description "CUDA 12.4 binaries"),
            (Get-LlamaReleaseAsset -Release $release -Pattern "cudart-llama-bin-win-cuda-12\.4-x64\.zip$" -Description "CUDA 12.4 runtime DLLs")
        )
    }
    "cuda-13.3" {
        $assets = @(
            (Get-LlamaReleaseAsset -Release $release -Pattern "llama-.*-bin-win-cuda-13\.3-x64\.zip$" -Description "CUDA 13.3 binaries"),
            (Get-LlamaReleaseAsset -Release $release -Pattern "cudart-llama-bin-win-cuda-13\.3-x64\.zip$" -Description "CUDA 13.3 runtime DLLs")
        )
    }
    "vulkan" {
        $assets = @(
            (Get-LlamaReleaseAsset -Release $release -Pattern "llama-.*-bin-win-vulkan-x64\.zip$" -Description "Vulkan binaries")
        )
    }
    default {
        $assets = @(
            (Get-LlamaReleaseAsset -Release $release -Pattern "llama-.*-bin-win-cpu-x64\.zip$" -Description "CPU binaries")
        )
    }
}

try {
    foreach ($asset in $assets) {
        Install-LlamaZipAsset -Asset $asset
    }
} finally {
    if (Test-Path -LiteralPath $downloadRoot) {
        Remove-Item -LiteralPath $downloadRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}

if (-not (Test-Path -LiteralPath $serverPath)) {
    $foundServer = Get-ChildItem -LiteralPath $runtimeDir -Filter "llama-server.exe" -File -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($foundServer) {
        $serverPath = $foundServer.FullName
    }
}

if (-not (Test-Path -LiteralPath $serverPath)) {
    throw "llama-server.exe was not found after installing llama.cpp runtime into $runtimeDir"
}

try {
    & $serverPath --version | Select-Object -First 3 | ForEach-Object { Write-Host $_ }
} catch {
    Write-Warning "llama-server.exe was installed but version probing failed: $($_.Exception.Message)"
}

Register-NativeModelPacks -RepoRoot $repoRoot -RequestedPacks @("script")
Write-Host "[OK] Native script LLM runtime is ready at $serverPath"
