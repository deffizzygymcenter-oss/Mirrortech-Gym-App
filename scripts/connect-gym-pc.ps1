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
$TunnelDomain = "hardwired-esquire-yapping.ngrok-free.dev"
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
Write-Host "Local sync API: http://127.0.0.1:8080"
Write-Host "Tunnel: $TunnelDomain -> $DeviceHost`:80"

Write-Host "`nBuilding the local sync API..."
pnpm run build:api

Write-Host "`nBuilding the frontend for local sync..."
$env:VITE_LOCAL_SYNC_MODE = "true"
$env:BASE_PATH = "/"
pnpm --filter @workspace/gym-app run build
Remove-Item Env:VITE_LOCAL_SYNC_MODE -ErrorAction SilentlyContinue
Remove-Item Env:BASE_PATH -ErrorAction SilentlyContinue

Write-Host "`nReplacing the local API, frontend, and tunnel processes..."
pm2 delete ishield-api 2>$null
pm2 delete ishield-web 2>$null
pm2 delete ishield-tunnel 2>$null
pm2 start ecosystem.config.cjs --only ishield-api,ishield-web,ishield-tunnel
pm2 save

Write-Host "`nPM2 process details:"
pm2 show ishield-api
pm2 show ishield-web
pm2 show ishield-tunnel

Write-Host "`nChecking local sync API..."
$localHealth = Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:8080/api/healthz" -TimeoutSec 30
if ($localHealth.StatusCode -ne 200) { throw "Local API health check failed with HTTP $($localHealth.StatusCode)" }

Write-Host "`nChecking local frontend..."
$web = Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:3000/" -TimeoutSec 15
if ($web.StatusCode -ne 200) { throw "Frontend check failed with HTTP $($web.StatusCode)" }

Write-Host "Checking local database health..."
$dbHealth = Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:8080/api/healthz/db" -TimeoutSec 30
if ($dbHealth.StatusCode -ne 200) { throw "Local API database health check failed with HTTP $($dbHealth.StatusCode)" }

Write-Host "Checking ngrok tunnel (warning only; local sync does not depend on it)..."
try {
  $tunnel = Invoke-WebRequest -UseBasicParsing "https://$TunnelDomain/ISAPI/System/status" -TimeoutSec 30
  Write-Host "Ngrok/device response: HTTP $($tunnel.StatusCode)"
} catch {
  Write-Warning "Ngrok/device check failed. Local front-desk sync is still available on the LAN."
}

Write-Host "`nLocal sync setup checks passed. ishield-api, ishield-web, and ishield-tunnel are configured." -ForegroundColor Green