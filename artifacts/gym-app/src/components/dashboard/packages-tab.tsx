import { Package, Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const packages = [
  { name: "Monthly Basic", price: 2500, duration: 30, features: ["Gym access", "Locker"], active: true, members: 0 },
  { name: "Monthly Premium", price: 4500, duration: 30, features: ["Gym access", "Locker", "Classes", "Sauna"], active: true, members: 0 },
  { name: "Quarterly", price: 10000, duration: 90, features: ["All Premium", "Personal trainer (4 sessions)"], active: true, members: 0 },
  { name: "Annual", price: 35000, duration: 365, features: ["All Quarterly", "Unlimited PT", "Nutrition plan"], active: false, members: 0 },
];

export default function PackagesTab() {
  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Package Studio</h2>
          <p className="text-muted-foreground mt-1 font-mono text-sm">Define and manage membership tiers</p>
        </div>
        <Button className="bg-primary text-black hover:bg-primary/90 font-display tracking-wider uppercase rounded-none text-xs" data-testid="button-new-package">
          <Plus className="h-4 w-4 mr-2" /> New Package
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {packages.map((pkg) => (
          <div key={pkg.name} className={`border rounded-sm p-5 space-y-3 ${pkg.active ? "border-border bg-card" : "border-border/40 bg-card/50 opacity-60"}`}>
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-primary" />
                <span className="font-display font-bold text-foreground">{pkg.name}</span>
              </div>
              <Badge variant={pkg.active ? "default" : "secondary"} className={`rounded-none text-xs font-mono ${pkg.active ? "bg-primary/20 text-primary border border-primary/40" : ""}`}>
                {pkg.active ? "ACTIVE" : "INACTIVE"}
              </Badge>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-display font-bold text-secondary">GH₵{pkg.price.toLocaleString()}</span>
              <span className="text-xs text-muted-foreground font-mono">/ {pkg.duration}d</span>
            </div>
            <ul className="space-y-1">
              {pkg.features.map((f) => (
                <li key={f} className="text-xs font-mono text-muted-foreground flex items-center gap-1.5">
                  <div className="w-1 h-1 rounded-full bg-primary/60" />
                  {f}
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between pt-2 border-t border-border">
              <span className="text-xs font-mono text-muted-foreground">{pkg.members} enrolled</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="h-7 w-7 p-0 rounded-none border-border" data-testid={`button-edit-${pkg.name}`}>
                  <Pencil className="h-3 w-3" />
                </Button>
                <Button size="sm" variant="outline" className="h-7 w-7 p-0 rounded-none border-border hover:border-destructive hover:text-destructive" data-testid={`button-delete-${pkg.name}`}>
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
