###########################################################################
# patch-gym-pc-qr-packages.ps1
# Run from C:\ishield on the gym PC.
# Patches the renewal dialog package picker to show Individual and
# Group & Family sections separately, then rebuilds the frontend.
###########################################################################

$file = "artifacts\gym-app\src\components\dashboard\qr-studio-tab.tsx"

if (-not (Test-Path $file)) {
  Write-Host "ERROR: Cannot find $file. Run from C:\ishield." -ForegroundColor Red
  exit 1
}

$content = Get-Content $file -Raw

# ── Find the old flat package picker and replace it ────────────────────
$oldBlock = @'
        <div className="space-y-2">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Package className="h-3 w-3" /> Package *
          </label>
          <div className="grid grid-cols-2 gap-2">
            {PACKAGES.map((p) => (
              <button key={p.name} onClick={() => handlePackage(p)}
                className={`p-3 rounded-sm border text-left transition-all ${packageName === p.name ? "bg-primary/5 border-primary/60" : "border-border hover:border-border/80"}`}>
                <div className={`font-mono text-xs font-bold ${packageName === p.name ? "text-primary" : "text-foreground"}`}>{p.name}</div>
                <div className={`font-display font-bold text-lg mt-1 ${packageName === p.name ? "text-primary" : "text-foreground"}`}>GH&#8373;{p.price.toLocaleString()}</div>
              </button>
            ))}
          </div>
        </div>
'@

$newBlock = @'
        <div className="space-y-3">
          <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Package className="h-3 w-3" /> Package *
          </label>

          {/* Individual plans */}
          {PACKAGES.filter((p) => p.packageType !== "group").length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[9px] font-mono uppercase tracking-widest text-muted-foreground/60 flex items-center gap-1">
                <Package className="h-2.5 w-2.5" /> Individual
              </div>
              <div className="grid grid-cols-2 gap-2">
                {PACKAGES.filter((p) => p.packageType !== "group").map((p) => (
                  <button key={p.name} onClick={() => handlePackage(p)}
                    className={`p-3 rounded-sm border text-left transition-all ${packageName === p.name ? "bg-primary/5 border-primary/60" : "border-border hover:border-border/80"}`}>
                    <div className={`font-mono text-xs font-bold ${packageName === p.name ? "text-primary" : "text-foreground"}`}>{p.name}</div>
                    <div className={`font-display font-bold text-lg mt-1 ${packageName === p.name ? "text-primary" : "text-foreground"}`}>GH&#8373;{p.price.toLocaleString()}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Group & Family plans */}
          {PACKAGES.filter((p) => p.packageType === "group").length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[9px] font-mono uppercase tracking-widest text-amber-400/70 flex items-center gap-1">
                <Package className="h-2.5 w-2.5" /> Group &amp; Family
              </div>
              <div className="grid grid-cols-2 gap-2">
                {PACKAGES.filter((p) => p.packageType === "group").map((p) => (
                  <button key={p.name} onClick={() => handlePackage(p)}
                    className={`p-3 rounded-sm border text-left transition-all ${packageName === p.name ? "bg-amber-400/5 border-amber-400/50" : "border-amber-400/20 hover:border-amber-400/40"}`}>
                    <div className={`font-mono text-xs font-bold ${packageName === p.name ? "text-amber-400" : "text-foreground"}`}>{p.name}</div>
                    <div className={`font-display font-bold text-lg mt-1 ${packageName === p.name ? "text-amber-400" : "text-foreground"}`}>GH&#8373;{p.price.toLocaleString()}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
'@

# Try the exact replacement first
if ($content.Contains($oldBlock)) {
  $patched = $content.Replace($oldBlock, $newBlock)
  Set-Content $file $patched -NoNewline
  Write-Host "Patch applied successfully." -ForegroundColor Green
} else {
  # Fallback: simpler pattern match (handles GH₵ encoding differences)
  $simpleOld = '{PACKAGES.map((p) => ('
  $simpleNew = '{PACKAGES.filter((p) => p.packageType !== "group").map((p) => ('

  if ($content.Contains($simpleOld)) {
    # Find the renewal dialog map block (after "Package *" label, inside RenewalDialog)
    # We replace only the second occurrence which is the renewal dialog
    $idx = $content.LastIndexOf($simpleOld)
    if ($idx -ge 0) {
      $patched = $content.Substring(0, $idx) + $content.Substring($idx).Replace($simpleOld, $simpleNew, 1)
      Set-Content $file $patched -NoNewline
      Write-Host "Fallback patch applied (individual only — group section needs full patch)." -ForegroundColor Yellow
    }
  } else {
    Write-Host "Could not find the target block. File may already be patched or structure differs." -ForegroundColor Yellow
    Write-Host "Check if PACKAGES.map exists in the renewal dialog section." -ForegroundColor Yellow
  }
}

# ── Rebuild the frontend ───────────────────────────────────────────────
Write-Host "`nRebuilding frontend..." -ForegroundColor Cyan
Set-Location "artifacts\gym-app"
& pnpm run build
Set-Location "..\..\"

Write-Host "`nDone! Hard-refresh the browser (Ctrl+Shift+R) to see the changes." -ForegroundColor Green
