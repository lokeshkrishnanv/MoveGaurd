<#
.SYNOPSIS
  MoveGuard on Google Cloud Run: project setup, image builds, deployment and uptime checks.
  PowerShell version of infra/cloudrun/deploy.sh (Windows PowerShell 5.1 and PowerShell 7).

.DESCRIPTION
  A documented reference script. It is not run by the repository's tests. Read docs/DEPLOYMENT.md
  first, review every value, and run the steps one at a time:

    $env:PROJECT_ID = 'my-project'; $env:REGION = 'europe-west1'
    ./infra/cloudrun/deploy.ps1 setup     # APIs, Artifact Registry, service accounts, IAM, secrets
    ./infra/cloudrun/deploy.ps1 build     # build and push the landing, app and api images
    ./infra/cloudrun/deploy.ps1 deploy    # deploy api, then app and landing
    ./infra/cloudrun/deploy.ps1 monitor   # uptime checks (alert policies: docs/DEPLOYMENT.md)
    ./infra/cloudrun/deploy.ps1 all       # build + deploy

  Configuration comes from the same environment variables as deploy.sh: PROJECT_ID (required),
  REGION, REPOSITORY, TAG, LANDING_URL, APP_URL, API_URL, FIREBASE_API_KEY, FIREBASE_APP_ID,
  FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, SUPPORT_EMAIL, ALLOWED_ORIGINS, API_ENV_FILE,
  API_BUILD_CONTEXT, API_MIN_INSTANCES, API_MAX_INSTANCES, WEB_MAX_INSTANCES, and GEMINI_API_KEY /
  ELEVENLABS_API_KEY (read only by "setup" to add secret versions; never printed).
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [ValidateSet('setup', 'build', 'deploy', 'monitor', 'all')]
  [string]$Step
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-Setting {
  param([string]$Name, [string]$Default = '')
  $value = [Environment]::GetEnvironmentVariable($Name)
  if ([string]::IsNullOrWhiteSpace($value)) { return $Default }
  return $value.Trim()
}

function Write-Step {
  param([string]$Message)
  Write-Host "==> $Message"
}

# Runs gcloud. Windows PowerShell 5.1 turns native stderr into terminating errors under
# $ErrorActionPreference = 'Stop', so the preference is relaxed around the call and the exit code is
# checked explicitly instead.
function Invoke-Gcloud {
  param([Parameter(Mandatory = $true)][string[]]$Arguments, [switch]$AllowFailure, [switch]$Quiet)
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    if ($Quiet) { $output = & gcloud @Arguments 2>$null } else { $output = & gcloud @Arguments }
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($code -ne 0 -and -not $AllowFailure) {
    throw "gcloud $($Arguments[0]) $($Arguments[1]) failed with exit code $code"
  }
  return $output
}

function Test-Gcloud {
  param([Parameter(Mandatory = $true)][string[]]$Arguments)
  $null = Invoke-Gcloud -Arguments $Arguments -AllowFailure -Quiet
  return ($LASTEXITCODE -eq 0)
}

if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) {
  throw 'gcloud CLI not found (https://cloud.google.com/sdk/docs/install)'
}

$ProjectId = Get-Setting 'PROJECT_ID'
if (-not $ProjectId) { throw 'Set $env:PROJECT_ID first.' }
$Region = Get-Setting 'REGION' 'europe-west1'
$Repository = Get-Setting 'REPOSITORY' 'moveguard'
$Registry = "${Region}-docker.pkg.dev/${ProjectId}/${Repository}"
$ApiBuildContext = (Get-Setting 'API_BUILD_CONTEXT' 'services/api').TrimEnd('/')
$FirebaseProjectId = Get-Setting 'FIREBASE_PROJECT_ID' $ProjectId
$FirebaseAuthDomain = Get-Setting 'FIREBASE_AUTH_DOMAIN' "${FirebaseProjectId}.firebaseapp.com"
$SaApi = "moveguard-api@${ProjectId}.iam.gserviceaccount.com"
$SaWeb = "moveguard-web@${ProjectId}.iam.gserviceaccount.com"
$Secrets = @('GEMINI_API_KEY', 'ELEVENLABS_API_KEY')

$Tag = Get-Setting 'TAG'
if (-not $Tag -and (Get-Command git -ErrorAction SilentlyContinue)) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $Tag = (& git rev-parse --short HEAD 2>$null | Select-Object -First 1) } finally { $ErrorActionPreference = $previous }
  if ($LASTEXITCODE -ne 0) { $Tag = '' }
}
if (-not $Tag) { $Tag = (Get-Date).ToUniversalTime().ToString('yyyyMMddHHmmss') }

$script:LandingUrl = ''
$script:AppUrl = ''
$script:ApiUrl = ''
$script:AllowedOrigins = ''

function Resolve-Urls {
  $number = "$(Invoke-Gcloud -Arguments @('projects', 'describe', $ProjectId, '--format=value(projectNumber)') | Select-Object -First 1)".Trim()
  if (-not $number) { throw 'Could not read the project number.' }
  # Deterministic Cloud Run URLs: https://SERVICE-PROJECT_NUMBER.REGION.run.app
  $script:LandingUrl = (Get-Setting 'LANDING_URL' "https://moveguard-landing-${number}.${Region}.run.app").TrimEnd('/')
  $script:AppUrl = (Get-Setting 'APP_URL' "https://moveguard-app-${number}.${Region}.run.app").TrimEnd('/')
  $script:ApiUrl = (Get-Setting 'API_URL' "https://moveguard-api-${number}.${Region}.run.app").TrimEnd('/')
  $script:AllowedOrigins = Get-Setting 'ALLOWED_ORIGINS' $script:AppUrl
  Write-Step "landing=$($script:LandingUrl) app=$($script:AppUrl) api=$($script:ApiUrl)"
}

function Initialize-ServiceAccount {
  param([string]$Name, [string]$DisplayName)
  if (-not (Test-Gcloud -Arguments @('iam', 'service-accounts', 'describe', "${Name}@${ProjectId}.iam.gserviceaccount.com", '--project', $ProjectId))) {
    $null = Invoke-Gcloud -Arguments @('iam', 'service-accounts', 'create', $Name, '--display-name', $DisplayName, '--project', $ProjectId)
  }
}

function Initialize-Secret {
  param([string]$Name)
  if (-not (Test-Gcloud -Arguments @('secrets', 'describe', $Name, '--project', $ProjectId))) {
    $null = Invoke-Gcloud -Arguments @('secrets', 'create', $Name, '--replication-policy', 'automatic', '--project', $ProjectId)
  }
  $value = [Environment]::GetEnvironmentVariable($Name)
  if (-not [string]::IsNullOrEmpty($value)) {
    # Piping a string to a native command appends a newline, so write the exact bytes to a temp
    # file instead and delete it immediately afterwards.
    $file = [System.IO.Path]::GetTempFileName()
    try {
      [System.IO.File]::WriteAllText($file, $value)
      $null = Invoke-Gcloud -Arguments @('secrets', 'versions', 'add', $Name, "--data-file=$file", '--project', $ProjectId) -Quiet
    } finally {
      Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
    }
    Write-Step "  ${Name}: added a new version"
  } else {
    Write-Step "  ${Name}: no value in the environment (feature stays off until a version is added)"
  }
  # Only the API runtime identity can read the secret.
  $null = Invoke-Gcloud -Arguments @('secrets', 'add-iam-policy-binding', $Name, '--project', $ProjectId,
    '--member', "serviceAccount:$SaApi", '--role', 'roles/secretmanager.secretAccessor') -Quiet
}

# Newest ENABLED version number of a secret, or '' when it has none.
function Get-SecretVersion {
  param([string]$Name)
  $line = Invoke-Gcloud -Arguments @('secrets', 'versions', 'list', $Name, '--project', $ProjectId,
    '--filter=state=ENABLED', '--sort-by=~createTime', '--limit=1', '--format=value(name)') -AllowFailure -Quiet |
    Select-Object -First 1
  if ($LASTEXITCODE -ne 0 -or -not $line) { return '' }
  return ("$line".Trim() -split '/')[-1]
}

function ConvertTo-YamlScalar {
  param([string]$Value)
  return "'" + $Value.Replace("'", "''") + "'"
}

function Submit-Build {
  param([string]$Name, [string]$Dockerfile, [string]$Context)
  $pairs = @("_IMAGE=${Registry}/${Name}:${Tag}", "_DOCKERFILE=$Dockerfile", "_CONTEXT=$Context")
  if ($Name -ne 'api') {
    $pairs += @(
      "_MOVEGUARD_LANDING_URL=$($script:LandingUrl)",
      "_MOVEGUARD_APP_URL=$($script:AppUrl)",
      "_VITE_SUPPORT_EMAIL=$(Get-Setting 'SUPPORT_EMAIL')"
    )
  }
  if ($Name -eq 'app') {
    $pairs += @(
      "_VITE_API_BASE_URL=$($script:ApiUrl)",
      "_VITE_FIREBASE_API_KEY=$(Get-Setting 'FIREBASE_API_KEY')",
      "_VITE_FIREBASE_AUTH_DOMAIN=$FirebaseAuthDomain",
      "_VITE_FIREBASE_PROJECT_ID=$FirebaseProjectId",
      "_VITE_FIREBASE_APP_ID=$(Get-Setting 'FIREBASE_APP_ID')",
      '_VITE_ENABLE_LOCAL_DEVICE_MODE=false'
    )
  }
  # Substitutions are comma-separated, so no value may contain a comma.
  foreach ($pair in $pairs) {
    $key, $value = $pair -split '=', 2
    if ($value -match ',') { throw "$key must not contain a comma" }
  }
  Write-Step "Building ${Registry}/${Name}:${Tag} ($Dockerfile, context $Context)"
  Invoke-Gcloud -Arguments @('builds', 'submit', '.', '--project', $ProjectId,
    '--config', 'infra/cloudrun/cloudbuild.yaml',
    '--ignore-file', 'infra/cloudrun/source.gcloudignore',
    '--substitutions', ($pairs -join ','))
}

function Invoke-Setup {
  Write-Step 'Enabling APIs'
  Invoke-Gcloud -Arguments @('services', 'enable', 'run.googleapis.com', 'artifactregistry.googleapis.com',
    'cloudbuild.googleapis.com', 'secretmanager.googleapis.com', 'firestore.googleapis.com',
    'identitytoolkit.googleapis.com', 'monitoring.googleapis.com', 'logging.googleapis.com', '--project', $ProjectId)

  Write-Step "Artifact Registry repository $Repository ($Region)"
  if (-not (Test-Gcloud -Arguments @('artifacts', 'repositories', 'describe', $Repository, '--location', $Region, '--project', $ProjectId))) {
    Invoke-Gcloud -Arguments @('artifacts', 'repositories', 'create', $Repository, '--repository-format', 'docker',
      '--location', $Region, '--description', 'MoveGuard container images', '--project', $ProjectId)
  }

  Write-Step 'Runtime service accounts (never the default compute account, which has broad roles)'
  Initialize-ServiceAccount -Name 'moveguard-api' -DisplayName 'MoveGuard API runtime'
  Initialize-ServiceAccount -Name 'moveguard-web' -DisplayName 'MoveGuard static sites runtime (no roles)'

  Write-Step 'Least-privilege roles for the API identity'
  # Firestore read/write: the API is the only writer (clients are denied by firestore.rules).
  $null = Invoke-Gcloud -Arguments @('projects', 'add-iam-policy-binding', $ProjectId, '--member', "serviceAccount:$SaApi",
    '--role', 'roles/datastore.user', '--condition', 'None') -Quiet
  # Firebase Authentication admin: verify ID tokens with revocation checks, read custom claims,
  # revoke sessions and delete accounts (DELETE /v1/me).
  $null = Invoke-Gcloud -Arguments @('projects', 'add-iam-policy-binding', $ProjectId, '--member', "serviceAccount:$SaApi",
    '--role', 'roles/firebaseauth.admin', '--condition', 'None') -Quiet

  Write-Step 'Secret Manager secrets'
  foreach ($secret in $Secrets) { Initialize-Secret -Name $secret }
  Write-Step 'Setup done. Deploy Firestore rules and indexes with the Firebase CLI (docs/DEPLOYMENT.md).'
}

function Invoke-Build {
  Resolve-Urls
  if (-not (Get-Setting 'FIREBASE_API_KEY') -or -not (Get-Setting 'FIREBASE_APP_ID')) {
    Write-Warning 'FIREBASE_API_KEY / FIREBASE_APP_ID are not set. The app will show its setup screen.'
  }
  Submit-Build -Name 'landing' -Dockerfile 'infra/landing.Dockerfile' -Context '.'
  Submit-Build -Name 'app' -Dockerfile 'infra/app.Dockerfile' -Context '.'
  # Use API_BUILD_CONTEXT=. if services/api/Dockerfile expects the repository root as its context.
  Submit-Build -Name 'api' -Dockerfile 'services/api/Dockerfile' -Context $ApiBuildContext
}

function Invoke-Deploy {
  Resolve-Urls

  $lines = @(
    "ENVIRONMENT: $(ConvertTo-YamlScalar 'production')",
    "FIREBASE_PROJECT_ID: $(ConvertTo-YamlScalar $FirebaseProjectId)",
    "ALLOWED_ORIGINS: $(ConvertTo-YamlScalar $script:AllowedOrigins)"
  )
  $extra = Get-Setting 'API_ENV_FILE'
  if ($extra) {
    if (-not (Test-Path -LiteralPath $extra)) { throw "API_ENV_FILE not found: $extra" }
    $lines += @(Get-Content -LiteralPath $extra | Where-Object { $_ -notmatch '^\s*(#|$)' })
  }
  $envFile = [System.IO.Path]::GetTempFileName()
  try {
    [System.IO.File]::WriteAllLines($envFile, [string[]]$lines)

    # Pin secret versions so every instance of a revision sees the same value; rotate by adding a
    # version and redeploying. Secrets without an enabled version are left out (feature disabled).
    $pinned = @()
    foreach ($secret in $Secrets) {
      $version = Get-SecretVersion -Name $secret
      if ($version) { $pinned += "${secret}=${secret}:${version}" }
    }
    if ($pinned.Count -gt 0) { $secretArgs = @('--set-secrets', ($pinned -join ',')) } else { $secretArgs = @('--clear-secrets') }

    Write-Step 'Deploying moveguard-api'
    # --allow-unauthenticated: browsers call the API directly with Firebase ID tokens, which the API
    # verifies on every request. Cloud Run IAM authentication cannot be used from a browser.
    Invoke-Gcloud -Arguments (@('run', 'deploy', 'moveguard-api', '--project', $ProjectId, '--region', $Region,
        '--image', "${Registry}/api:${Tag}",
        '--service-account', $SaApi,
        '--port', '8080', '--cpu', '1', '--memory', '1Gi', '--concurrency', '20', '--timeout', '60', '--cpu-boost',
        '--min-instances', (Get-Setting 'API_MIN_INSTANCES' '0'), '--max-instances', (Get-Setting 'API_MAX_INSTANCES' '10'),
        '--ingress', 'all', '--allow-unauthenticated',
        '--env-vars-file', $envFile) + $secretArgs)
  } finally {
    Remove-Item -LiteralPath $envFile -Force -ErrorAction SilentlyContinue
  }

  foreach ($svc in @('app', 'landing')) {
    Write-Step "Deploying moveguard-$svc"
    Invoke-Gcloud -Arguments @('run', 'deploy', "moveguard-$svc", '--project', $ProjectId, '--region', $Region,
      '--image', "${Registry}/${svc}:${Tag}",
      '--service-account', $SaWeb,
      '--port', '8080', '--cpu', '1', '--memory', '256Mi', '--concurrency', '200', '--timeout', '30',
      '--min-instances', '0', '--max-instances', (Get-Setting 'WEB_MAX_INSTANCES' '5'),
      '--ingress', 'all', '--allow-unauthenticated')
  }
  Write-Step "Deployed. Check $($script:ApiUrl)/v1/health and the Content-Security-Policy header of $($script:AppUrl)/"
}

function Invoke-Monitor {
  Resolve-Urls
  # Run once: each call creates new checks. Verify the flags with
  # `gcloud monitoring uptime create --help` for your gcloud version.
  $checks = @(
    @{ Name = 'api'; Url = $script:ApiUrl; Path = '/v1/health' },
    @{ Name = 'app'; Url = $script:AppUrl; Path = '/' },
    @{ Name = 'landing'; Url = $script:LandingUrl; Path = '/' }
  )
  foreach ($check in $checks) {
    $hostName = ([Uri]$check.Url).Host
    Write-Step "Uptime check moveguard-$($check.Name) -> https://$hostName$($check.Path)"
    Invoke-Gcloud -Arguments @('monitoring', 'uptime', 'create', "moveguard-$($check.Name)", '--project', $ProjectId,
      '--resource-type', 'uptime-url', '--resource-labels', "host=$hostName,project_id=$ProjectId",
      '--protocol', 'https', '--path', $check.Path, '--period', '5', '--timeout', '10')
  }
  Write-Step 'Now create alert policies and notification channels as described in docs/DEPLOYMENT.md.'
}

# Run from the repository root so build contexts and config paths resolve.
Push-Location (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
try {
  switch ($Step) {
    'setup' { Invoke-Setup }
    'build' { Invoke-Build }
    'deploy' { Invoke-Deploy }
    'monitor' { Invoke-Monitor }
    'all' { Invoke-Build; Invoke-Deploy }
  }
} finally {
  Pop-Location
}
