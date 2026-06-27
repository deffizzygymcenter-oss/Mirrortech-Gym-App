import { ClipboardList, Clock, CheckCircle, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

const requests = [
  { id: "CR-001", member: "—", type: "Package Upgrade", from: "Monthly Basic", to: "Monthly Premium", status: "Pending", date: new Date().toISOString().slice(0, 10) },
  { id: "CR-002", member: "—", type: "Freeze Request", from: "Active", to: "Frozen (30 days)", status: "Approved", date: new Date().toISOString().slice(0, 10) },
];

const statusConfig: Record<string, { color: string; icon: typeof Clock }> = {
  Pending: { color: "text-amber-400 border-amber-400/30 bg-amber-400/10", icon: Clock },
  Approved: { color: "text-primary border-primary/30 bg-primary/10", icon: CheckCircle },
  Rejected: { color: "text-destructive border-destructive/30 bg-destructive/10", icon: XCircle },
};

export default function ChangeRequestsTab() {
  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Change Requests</h2>
        <p className="text-muted-foreground mt-1 font-mono text-sm">Member-initiated changes pending review</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { label: "Pending Review", value: "1", color: "text-amber-400" },
          { label: "Approved Today", value: "1", color: "text-primary" },
          { label: "Rejected Today", value: "0", color: "text-destructive" },
        ].map((s) => (
          <div key={s.label} className="border border-border bg-card rounded-sm p-5">
            <div className={`text-3xl font-display font-bold ${s.color}`}>{s.value}</div>
            <div className="text-xs text-muted-foreground tracking-widest uppercase mt-1 font-mono">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="border border-border bg-card rounded-sm">
        <div className="p-5 border-b border-border flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-primary" />
          <span className="font-display font-bold text-primary tracking-wider uppercase text-sm">Request Queue</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border">
                {["ID", "Member", "Type", "Change", "Status", "Date", "Actions"].map((h) => (
                  <th key={h} className="text-left p-4 text-xs font-mono text-muted-foreground tracking-wider uppercase">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => {
                const cfg = statusConfig[r.status] || statusConfig["Pending"];
                const Icon = cfg.icon;
                return (
                  <tr key={r.id} className="border-b border-border/50 hover:bg-primary/5 transition-colors">
                    <td className="p-4 font-mono text-xs text-primary">{r.id}</td>
                    <td className="p-4 text-sm text-foreground">{r.member}</td>
                    <td className="p-4 text-sm text-muted-foreground">{r.type}</td>
                    <td className="p-4 text-xs text-muted-foreground font-mono">{r.from} → {r.to}</td>
                    <td className="p-4">
                      <span className={`text-xs font-mono px-2 py-0.5 rounded-sm border flex items-center gap-1 w-fit ${cfg.color}`}>
                        <Icon className="h-3 w-3" />{r.status}
                      </span>
                    </td>
                    <td className="p-4 text-xs font-mono text-muted-foreground">{r.date}</td>
                    <td className="p-4">
                      {r.status === "Pending" && (
                        <div className="flex gap-2">
                          <Button size="sm" className="h-7 text-xs rounded-none bg-primary text-black hover:bg-primary/90" data-testid={`button-approve-${r.id}`}>Approve</Button>
                          <Button size="sm" variant="outline" className="h-7 text-xs rounded-none border-destructive text-destructive hover:bg-destructive/10" data-testid={`button-reject-${r.id}`}>Reject</Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
