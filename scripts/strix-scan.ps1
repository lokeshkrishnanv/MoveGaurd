<#
.SYNOPSIS
  Runs the Strix AI penetration-testing agents against MoveGuard: a clean copy of the repository plus,
  unless -SkipLive is given, the two deployed sites.

.DESCRIPTION
  Requirements
    - Docker Desktop, running.
    - Strix:  pipx install strix-agent
    - An LLM provider for Strix, in LiteLLM "provider/model" format, for example:
        $env:STRIX_LLM   = "anthropic/claude-sonnet-5-5"
        $env:LLM_API_KEY = "<key for that provider>"
      (Vertex AI, Bedrock and local Ollama models authenticate differently; see https://docs.strix.ai.)

  Strix mounts a local target folder into its sandbox with write access, so this script never points it at
  your working tree. It clones the committed HEAD into a temporary folder, scans that copy, and deletes it
  afterwards. Commit first if you want uncommitted changes to be scanned.

  Scope and rules of engagement are passed to Strix from docs/security/strix-instructions.md. Only test
  systems you own: the deployments below are MoveGuard's own Vercel projects.

  Results are written to strix_runs/ in the repository root (git-ignored).

.PARAMETER Mode
  Strix --scan-mode: quick, standard or deep. Default: quick.

.PARAMETER MaxBudget
  Strix --max-budget: maximum LLM spend in US dollars. Default: 10.

.PARAMETER SkipLive
  Scan the source code only, without the deployed URLs.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/strix-scan.ps1 -Mode standard -MaxBudget 20
#>
param(
  [ValidateSet('quick', 'standard', 'deep')]
  [string]$Mode = 'quick',
  [ValidateRange(0.01, 10000)]
  [double]$MaxBudget = 10,
  [switch]$SkipLive
)

$ErrorActionPreference = 'Stop'

$LandingUrl = 'https://moveguard-rho.vercel.app'
$AppUrl = 'https://moveguard-app.vercel.app'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$instructions = Join-Path $repo 'docs\security\strix-instructions.md'

function Fail([string]$message) {
  Write-Host "strix-scan: $message" -ForegroundColor Red
  exit 1
}

# Prerequisites
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Fail 'Docker is not installed (https://docs.docker.com/desktop/).' }
# Windows PowerShell 5.1 turns redirected stderr of a native command into errors, which 'Stop' would make fatal.
$ErrorActionPreference = 'Continue'
& docker info *> $null
$dockerRunning = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = 'Stop'
if (-not $dockerRunning) { Fail 'Docker is installed but not running. Start Docker Desktop and try again.' }
if (-not (Get-Command strix -ErrorAction SilentlyContinue)) { Fail 'Strix is not installed. Run: pipx install strix-agent' }
if (-not $env:STRIX_LLM) { Fail 'Set $env:STRIX_LLM to a model in LiteLLM format, for example "anthropic/claude-sonnet-5-5".' }
$keyless = $env:STRIX_LLM -match '^(vertex_ai|bedrock|ollama)/'
if (-not $keyless -and -not $env:LLM_API_KEY) { Fail 'Set $env:LLM_API_KEY to the API key for your STRIX_LLM provider.' }
if (-not (Test-Path $instructions)) { Fail "Missing $instructions" }

# Strix sends usage telemetry unless it is turned off; keep it off unless the caller chose otherwise.
if (-not $env:STRIX_TELEMETRY) { $env:STRIX_TELEMETRY = '0' }

$dirty = & git -C $repo status --porcelain
if ($dirty) { Write-Host 'strix-scan: uncommitted changes are NOT included; only the committed HEAD is scanned.' -ForegroundColor Yellow }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$copy = Join-Path ([IO.Path]::GetTempPath()) "moveguard-strix-$stamp"
& git clone --quiet --no-hardlinks $repo $copy
if ($LASTEXITCODE -ne 0) { Fail 'Could not clone the repository into a temporary folder.' }

$strixArgs = @('-n', '--target', $copy)
if (-not $SkipLive) { $strixArgs += @('--target', $LandingUrl, '--target', $AppUrl) }
$strixArgs += @('--instruction-file', $instructions, '--scan-mode', $Mode, '--max-budget', "$MaxBudget")

Write-Host "strix-scan: scanning $copy$(if (-not $SkipLive) { ", $LandingUrl and $AppUrl" }) (mode $Mode, budget `$$MaxBudget)"
Push-Location $repo
try {
  & strix @strixArgs
  $code = $LASTEXITCODE
} finally {
  Pop-Location
  Remove-Item -Recurse -Force $copy -ErrorAction SilentlyContinue
}

switch ($code) {
  0 { Write-Host 'strix-scan: finished, no vulnerabilities reported. Results: strix_runs/' -ForegroundColor Green }
  2 { Write-Host 'strix-scan: vulnerabilities reported. Read the latest folder in strix_runs/.' -ForegroundColor Yellow }
  default { Write-Host "strix-scan: Strix exited with code $code." -ForegroundColor Red }
}
exit $code
