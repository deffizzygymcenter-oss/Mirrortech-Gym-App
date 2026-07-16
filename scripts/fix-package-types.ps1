########################################################################
# fix-package-types.ps1
# Run on the gym PC (C:\ishield).
# 1. Moves Group/Family packages from Individual → Group & Family.
# 2. Removes duplicate entries (keeps the first occurrence by name).
# 3. Deletes the old seeded Group & Family packages that were replaced.
########################################################################

$API = "http://localhost:8080"

Write-Host "`n=== Fetching all packages ===" -ForegroundColor Cyan
$resp = Invoke-RestMethod -Uri "$API/api/packages" -Method GET
$pkgs = $resp.packages

if (-not $pkgs) {
    Write-Host "ERROR: No packages returned. Is the API running?" -ForegroundColor Red
    exit 1
}

Write-Host "Found $($pkgs.Count) packages:"
foreach ($p in $pkgs) {
    Write-Host "  [$($p.packageType.PadRight(10))]  $($p.name.PadRight(35))  GH₵$($p.price)  id=$($p.id)"
}

# ── Names that should live in Group & Family ─────────────────────────
$groupNames = @(
    "Group Package(10-20 Persons)",
    "Group Package (10-20 Persons)",
    "Group Package(20 Persons & Above)",
    "Group Package (20 Persons & Above)",
    "Family of Two",
    "Family of Four"
)

# ── Step 1: deduplicate — keep first occurrence of each name ─────────
Write-Host "`n=== Deduplicating ===" -ForegroundColor Cyan
$seen = @{}
foreach ($p in $pkgs) {
    $key = $p.name.Trim().ToLower()
    if ($seen.ContainsKey($key)) {
        Write-Host "  DELETING duplicate: $($p.name)  id=$($p.id)" -ForegroundColor Yellow
        Invoke-RestMethod -Uri "$API/api/packages/$($p.id)" -Method DELETE | Out-Null
    } else {
        $seen[$key] = $p
    }
}

# Refresh after dedup
$pkgs = (Invoke-RestMethod -Uri "$API/api/packages" -Method GET).packages

# ── Step 2: move group-named packages to packageType = "group" ───────
Write-Host "`n=== Moving Group & Family packages ===" -ForegroundColor Cyan
foreach ($p in $pkgs) {
    $isGroupName = $false
    foreach ($gn in $groupNames) {
        if ($p.name.Trim() -eq $gn) { $isGroupName = $true; break }
    }

    if ($isGroupName -and $p.packageType -ne "group") {
        Write-Host "  UPDATING to group: $($p.name)  id=$($p.id)" -ForegroundColor Green
        $body = @{
            name        = $p.name
            price       = $p.price
            duration    = $p.duration
            months      = $p.months
            features    = $p.features
            active      = $p.active
            packageType = "group"
            minMembers  = if ($p.minMembers -and $p.minMembers -ge 2) { $p.minMembers } else { 2 }
            maxMembers  = $p.maxMembers
        } | ConvertTo-Json
        Invoke-RestMethod -Uri "$API/api/packages/$($p.id)" -Method PUT `
            -ContentType "application/json" -Body $body | Out-Null
        Write-Host "    -> Done" -ForegroundColor Green
    } elseif ($isGroupName) {
        Write-Host "  Already group: $($p.name)" -ForegroundColor Gray
    }
}

# ── Step 3: delete old seeded group packages (wrong prices) ──────────
# These are packages that ARE already typed as "group" but whose name
# does NOT match any of the real group names — i.e. the old seeded ones.
Write-Host "`n=== Deleting old seeded Group packages ===" -ForegroundColor Cyan

# Refresh again after the updates
$pkgs = (Invoke-RestMethod -Uri "$API/api/packages" -Method GET).packages

foreach ($p in $pkgs) {
    if ($p.packageType -ne "group") { continue }

    $isRealGroup = $false
    foreach ($gn in $groupNames) {
        if ($p.name.Trim() -eq $gn) { $isRealGroup = $true; break }
    }

    if (-not $isRealGroup) {
        Write-Host "  DELETING old seeded group pkg: $($p.name)  GH₵$($p.price)  id=$($p.id)" -ForegroundColor Red
        Invoke-RestMethod -Uri "$API/api/packages/$($p.id)" -Method DELETE | Out-Null
        Write-Host "    -> Deleted" -ForegroundColor Red
    }
}

# ── Final state ───────────────────────────────────────────────────────
Write-Host "`n=== Final package list ===" -ForegroundColor Cyan
$final = (Invoke-RestMethod -Uri "$API/api/packages" -Method GET).packages
foreach ($p in $final) {
    $colour = if ($p.packageType -eq "group") { "Yellow" } else { "White" }
    Write-Host "  [$($p.packageType.PadRight(10))]  $($p.name.PadRight(35))  GH₵$($p.price)" -ForegroundColor $colour
}

Write-Host "`nDone! Refresh Package Studio in the browser to see the changes.`n" -ForegroundColor Green
