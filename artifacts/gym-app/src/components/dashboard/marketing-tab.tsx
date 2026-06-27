import { Megaphone, Send, Users, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";

const campaigns = [
  { name: "Renewal Reminder", target: "Expiring members", status: "Draft", sent: 0 },
  { name: "New Year Promo", target: "All members", status: "Scheduled", sent: 0 },
  { name: "Referral Drive", target: "Active members", status: "Active", sent: 0 },
];

export default function MarketingTab() {
  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-display font-bold text-foreground tracking-wide">Marketing</h2>
        <p className="text-muted-foreground mt-1 font-mono text-sm">Campaigns, announcements, and member outreach</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { label: "Active Campaigns", value: "1", color: "text-primary" },
          { label: "Messages Sent", value: "0", color: "text-secondary" },
          { label: "Open Rate", value: "—", color: "text-amber-400" },
        ].map((s) => (
          <div key={s.label} className="border border-border bg-card rounded-sm p-5">
            <div className={`text-3xl font-display font-bold ${s.color}`}>{s.value}</div>
            <div className="text-xs text-muted-foreground tracking-widest uppercase mt-1 font-mono">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="border border-border bg-card rounded-sm p-6 space-y-4">
          <h3 className="font-display font-bold text-primary tracking-wider uppercase text-sm flex items-center gap-2">
            <Megaphone className="h-4 w-4" /> Campaigns
          </h3>
          <div className="space-y-3">
            {campaigns.map((c) => (
              <div key={c.name} className="flex items-center justify-between p-3 border border-border rounded-sm bg-background/50">
                <div>
                  <div className="text-sm font-mono text-foreground font-bold">{c.name}</div>
                  <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5"><Users className="h-3 w-3" /> {c.target}</div>
                </div>
                <span className={`text-xs font-mono px-2 py-0.5 rounded-sm border ${c.status === "Active" ? "bg-primary/10 text-primary border-primary/30" : c.status === "Scheduled" ? "bg-amber-400/10 text-amber-400 border-amber-400/30" : "bg-muted text-muted-foreground border-border"}`}>
                  {c.status}
                </span>
              </div>
            ))}
          </div>
          <Button className="w-full bg-primary text-black hover:bg-primary/90 font-display tracking-wider uppercase rounded-none text-xs" data-testid="button-new-campaign">
            <Megaphone className="h-4 w-4 mr-2" /> New Campaign
          </Button>
        </div>

        <div className="border border-border bg-card rounded-sm p-6 space-y-4">
          <h3 className="font-display font-bold text-primary tracking-wider uppercase text-sm flex items-center gap-2">
            <Mail className="h-4 w-4" /> Quick Blast
          </h3>
          <div className="space-y-3">
            <div>
              <label className="text-xs font-mono text-muted-foreground tracking-wider uppercase block mb-1">Subject</label>
              <Input placeholder="Message subject..." className="bg-background border-border font-mono text-sm" data-testid="input-subject" />
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground tracking-wider uppercase block mb-1">Target</label>
              <select className="w-full bg-background border border-border rounded-sm px-3 py-2 text-sm font-mono text-foreground">
                <option>All Members</option>
                <option>Active Members</option>
                <option>Expired Members</option>
                <option>Expiring This Month</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground tracking-wider uppercase block mb-1">Message</label>
              <Textarea placeholder="Write your message..." className="bg-background border-border font-mono text-sm" rows={4} data-testid="input-message" />
            </div>
            <Button className="w-full bg-secondary text-background hover:bg-secondary/90 font-display tracking-wider uppercase rounded-none text-xs" data-testid="button-send-blast">
              <Send className="h-4 w-4 mr-2" /> Send Blast
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
