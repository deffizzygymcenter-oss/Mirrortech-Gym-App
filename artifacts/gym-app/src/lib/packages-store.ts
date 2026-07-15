import { useEffect, useState } from "react";

export interface PackageDef {
  id?: string;
  name: string;
  price: number;
  months: number;
  duration?: number;
  features?: string[];
  active?: boolean;
}

export const PACKAGES: PackageDef[] = [];

let loaded = false;
let loadPromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

export async function loadPackages(force = false): Promise<void> {
  if (loaded && !force) return;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const token = localStorage.getItem("deffizzy_token");
      const res = await fetch("/api/packages", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("Failed to load packages");
      const data = await res.json();
      const rows = Array.isArray(data.packages) ? data.packages : [];
      const active = rows.filter((p: { active?: boolean }) => p.active !== false);
      PACKAGES.length = 0;
      PACKAGES.push(
        ...active.map((p: { id: string; name: string; price: number; months: number; duration?: number; features?: string[]; active?: boolean }) => ({
          id: p.id,
          name: p.name,
          price: Number(p.price) || 0,
          // Allow months = 0 for day-based packages (e.g. 1-day pass)
          months: Number(p.months) ?? 0,
          duration: Number(p.duration) || 1,
          features: p.features ?? [],
          active: p.active,
        })),
      );
      loaded = true;
      notify();
    } finally {
      loadPromise = null;
    }
  })();
  return loadPromise;
}

/** Calculate end date from a start date + package definition.
 *
 *  Priority:
 *  1. duration < 30 → always use exact days (catches old records where months
 *     was incorrectly forced to 1 for sub-monthly packages like "1 Day Pass").
 *  2. months > 0   → calendar months (so "Monthly" stays same day next month).
 *  3. fallback     → exact days from duration.
 */
export function addDuration(date: string, pkg: PackageDef): string {
  if (!date) return "";
  const d = new Date(date);
  const days = pkg.duration ?? 1;
  if (days < 30) {
    // Sub-monthly package — use exact days regardless of the months field
    d.setDate(d.getDate() + days);
  } else if (pkg.months > 0) {
    d.setMonth(d.getMonth() + pkg.months);
  } else {
    d.setDate(d.getDate() + days);
  }
  return d.toISOString().slice(0, 10);
}

/** Human-readable duration label for a package, e.g. "1 month", "7 days". */
export function durationLabel(pkg: PackageDef): string {
  const days = pkg.duration ?? 1;
  if (days < 30) return days === 1 ? "1 day" : `${days} days`;
  if (pkg.months > 0) return pkg.months === 1 ? "month" : `${pkg.months} months`;
  return `${days} days`;
}

const COLOR_PALETTE = ["border-border", "border-secondary/50", "border-primary/50", "border-amber-400/50"];

export function packageColor(index: number): string {
  return COLOR_PALETTE[index % COLOR_PALETTE.length];
}

export function packageDesc(pkg: PackageDef): string {
  if (pkg.features?.length) return pkg.features.join(" · ");
  return `Full gym access · ${durationLabel(pkg)}`;
}

export function usePackages(): PackageDef[] {
  const [, forceRender] = useState(0);

  useEffect(() => {
    const listener = () => forceRender((n) => n + 1);
    listeners.add(listener);
    void loadPackages();
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return PACKAGES;
}
