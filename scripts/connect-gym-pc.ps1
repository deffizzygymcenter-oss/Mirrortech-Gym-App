<#
.SYNOPSIS
  Connects the Windows gym PC to the verified live iSHIELD system.

.DESCRIPTION
  Run this script from an elevated PowerShell on C:\ishield after the
  repository has been pulled to the intended commit. It deliberately does not
  accept, print, or create database/API credentials. The gym PC runs a
  loopback-only local sync API that reads the shared production database and
  sends only member/card/face data to the terminal over the gym LAN.

  The ngrok auth token must already be registered locally with the approved
  C:\ishield\ngrok.exe binary. This script only starts the tunnel.
#>

$ErrorActionPreference = "Stop"
$Repo = "C:\ishield"
$TunnelDomain = "audible-overprice-passover.ngrok-free.dev"
$DeviceHost = "192.168.0.118"
$Ngrok = Join-Path $Repo "ngrok.exe"

function Assert-Command($Name) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Required command '$Name' was not found. Install it or reopen the terminal."
  }
}

Set-Location $Repo
Assert-Command "git"
Assert-Command "pnpm"
Assert-Command "pm2"

if (-not (Test-Path $Ngrok)) {
  throw "Approved ngrok binary not found at $Ngrok"
}

Write-Host "Repository: $Repo"
$LocalCommit = (git rev-parse HEAD).Trim()
Write-Host "Gym PC commit: $LocalCommit"
Write-Host "Local sync API: http://127.0.0.1:18081"
Write-Host "USB fingerprint bridge: http://127.0.0.1:18082"
Write-Host "Tunnel: $TunnelDomain -> $DeviceHost`:80"

Write-Host "`nInstalling locked workspace dependencies..."
pnpm install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed with exit code $LASTEXITCODE" }

Write-Host "`nBuilding the local sync API..."
pnpm run build:api
if ($LASTEXITCODE -ne 0) { throw "Local sync API build failed with exit code $LASTEXITCODE" }

Write-Host "`nBuilding the frontend for local sync..."
$env:VITE_LOCAL_SYNC_MODE = "true"
$previousViteApiUrl = [Environment]::GetEnvironmentVariable("VITE_API_URL", "Process")
$env:VITE_API_URL = ""
$env:BASE_PATH = "/"
try {
  pnpm --filter @workspace/gym-app run build
  if ($LASTEXITCODE -ne 0) { throw "Frontend build failed with exit code $LASTEXITCODE" }
} finally {
  Remove-Item Env:VITE_LOCAL_SYNC_MODE -ErrorAction SilentlyContinue
  if ($null -eq $previousViteApiUrl) {
    Remove-Item Env:VITE_API_URL -ErrorAction SilentlyContinue
  } else {
    $env:VITE_API_URL = $previousViteApiUrl
  }
  Remove-Item Env:BASE_PATH -ErrorAction SilentlyContinue
}

Write-Host "`nReplacing the local API, frontend, and tunnel processes..."
function Remove-Pm2Process($Name) {
  try {
    pm2 delete $Name 2>$null | Out-Null
  } catch {
    Write-Host "PM2 process '$Name' was not running; continuing."
  }
}

function Wait-ForHttp($Url, $Label, $TimeoutSec = 60) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  $lastError = $null
  while ((Get-Date) -lt $deadline) {
    try {
      $response = Invoke-WebRequest -UseBasicParsing $Url -TimeoutSec 5
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500) {
        return $response
      }
      $lastError = "HTTP $($response.StatusCode)"
    } catch {
      $lastError = $_.Exception.Message
    }
    Start-Sleep -Seconds 2
  }
  throw "$Label did not become available at $Url within $TimeoutSec seconds. Last error: $lastError"
}

Remove-Pm2Process "ishield-api"
Remove-Pm2Process "ishield-web"
Remove-Pm2Process "ishield-fingerprint"
Remove-Pm2Process "ishield-tunnel"
pm2 start ecosystem.config.cjs --only ishield-api,ishield-web,ishield-fingerprint,ishield-tunnel
if ($LASTEXITCODE -ne 0) { throw "PM2 startup failed with exit code $LASTEXITCODE" }
pm2 save

Write-Host "`nPM2 process details:"
pm2 show ishield-api
pm2 show ishield-web
pm2 show ishield-fingerprint
pm2 show ishield-tunnel

Write-Host "`nChecking local sync API..."
$localHealth = Wait-ForHttp "http://127.0.0.1:18081/api/healthz" "Local sync API"
if ($localHealth.StatusCode -ne 200) { throw "Local API health check failed with HTTP $($localHealth.StatusCode)" }
$localHealthPayload = $localHealth.Content | ConvertFrom-Json
if ($localHealthPayload.status -ne "ok") {
  throw "Local API health check returned an unexpected response: $($localHealth.Content)"
}

Write-Host "`nChecking local frontend..."
$web = Wait-ForHttp "http://127.0.0.1:3000/" "Local frontend"
if ($web.StatusCode -ne 200) { throw "Frontend check failed with HTTP $($web.StatusCode)" }
$webHealth = Wait-ForHttp "http://127.0.0.1:3000/api/healthz" "Frontend API proxy"
if ($webHealth.StatusCode -ne 200) { throw "Frontend API proxy health check failed with HTTP $($webHealth.StatusCode)" }
$webHealthPayload = $webHealth.Content | ConvertFrom-Json
if ($webHealthPayload.status -ne "ok") {
  throw "Frontend API proxy returned an unexpected response: $($webHealth.Content)"
}

Write-Host "Checking local database health..."
$dbHealth = Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:18081/api/healthz/db" -TimeoutSec 30
if ($dbHealth.StatusCode -ne 200) { throw "Local API database health check failed with HTTP $($dbHealth.StatusCode)" }
$dbHealthPayload = $dbHealth.Content | ConvertFrom-Json
if ($dbHealthPayload.db -ne "ok") {
  throw "Local API database health check returned an unexpected response: $($dbHealth.Content)"
}

Write-Host "`nChecking USB fingerprint bridge..."
try {
  $bridgeHealth = Wait-ForHttp "http://127.0.0.1:18082/healthz" "USB fingerprint bridge" 20
  $bridgeHealthPayload = $bridgeHealth.Content | ConvertFrom-Json
  if ($bridgeHealth.StatusCode -ne 200 -or $bridgeHealthPayload.ok -ne $true -or $bridgeHealthPayload.scanner -ne "ready") {
    $bridgeError = $bridgeHealthPayload.error
    if (-not $bridgeError) { $bridgeError = "HTTP $($bridgeHealth.StatusCode)" }
    Write-Warning "USB fingerprint bridge responded but the scanner is not ready: $bridgeError"
  } else {
    Write-Host "USB fingerprint scanner is ready."
  }
} catch {
  Write-Warning "USB fingerprint bridge is not responding at 127.0.0.1:18082. Fingerprint enrollment will not work until the bridge starts. $($_.Exception.Message)"
}

Write-Host "Checking ngrok tunnel (warning only; local sync does not depend on it)..."
try {
  $tunnel = Invoke-WebRequest -UseBasicParsing "https://$TunnelDomain/ISAPI/System/status" -TimeoutSec 30
  Write-Host "Ngrok/device response: HTTP $($tunnel.StatusCode)"
} catch {
  Write-Warning "Ngrok/device check failed. Local front-desk sync is still available on the LAN."
}

Write-Host "`nLocal sync setup checks passed. ishield-api, ishield-web, ishield-fingerprint, and ishield-tunnel are configured." -ForegroundColor Green