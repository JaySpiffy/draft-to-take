param(
    [switch]$SkipBackend,
    [switch]$SkipFrontend,
    [switch]$SkipDockerBuild,
    [switch]$FullFrontendRegression
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $repoRoot

function Invoke-CheckStep {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Name,
        [Parameter(Mandatory = $true)]
        [scriptblock]$Command
    )

    Write-Host ""
    Write-Host "== $Name ==" -ForegroundColor Cyan
    $global:LASTEXITCODE = 0
    & $Command
    if ($global:LASTEXITCODE -ne 0) {
        throw "$Name failed with exit code $global:LASTEXITCODE."
    }
}

Invoke-CheckStep "Private asset audit" {
    powershell -ExecutionPolicy Bypass -File tools\audit_private_assets.ps1
}

Invoke-CheckStep "Patch whitespace" {
    git diff --check
    git diff --cached --check
}

if (-not $SkipFrontend) {
    Invoke-CheckStep "Frontend test dependencies" {
        $playwrightCore = Join-Path $repoRoot "tests\frontend\node_modules\playwright-core"
        if (-not (Test-Path -LiteralPath $playwrightCore)) {
            Push-Location tests\frontend
            try {
                npm ci
            }
            finally {
                Pop-Location
            }
        }
        else {
            Write-Host "tests\frontend\node_modules already present; skipping npm ci."
        }
    }

    Invoke-CheckStep "Frontend syntax" {
        Push-Location tests\frontend
        try {
            npm run syntax
        }
        finally {
            Pop-Location
        }
    }

    Invoke-CheckStep "Frontend utility and UI contracts" {
        Push-Location tests\frontend
        try {
            npm run unit
        }
        finally {
            Pop-Location
        }
    }

    if ($FullFrontendRegression) {
        Invoke-CheckStep "Full frontend regression" {
            Push-Location tests\frontend
            try {
                npm test
            }
            finally {
                Pop-Location
            }
        }
    }
}

if (-not $SkipBackend) {
    $composeFiles = @(
        "-f", "docker/docker-compose.yml",
        "-f", "docker/docker-compose.gpu.yml"
    )

    if (-not $SkipDockerBuild) {
        Invoke-CheckStep "Build backend Docker image" {
            docker compose @composeFiles build backend
        }
    }

    Invoke-CheckStep "Backend tests in Docker" {
        docker compose @composeFiles run --rm --no-deps `
            -v "${repoRoot}:/app" `
            -e INDTEXTS_AUTO_DOWNLOAD_MODELS=false `
            -e INDTEXTS_USE_GPU=false `
            -e INDTEXTS_DEVICE=cpu `
            -e INDTEXTS_USE_DEEPSPEED=false `
            backend python3 -m pytest -q
    }
}

Write-Host ""
Write-Host "Local checks completed." -ForegroundColor Green
