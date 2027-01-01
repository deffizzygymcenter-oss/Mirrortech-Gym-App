import { Clock, MessageSquare } from "lucide-react";

const SAMPLE_MESSAGE = [
  "Part 1/1",
  "Deffizzy Gym & Fitness Center daily report",
  "Date: 1 Jan 2027",
  "New memberships: 2 people | GHS 300.00",
  "Renewals: 2 people | GHS 180.00",
  "Total received: GHS 480.00",
  "",
  "New members:",
  "- Ama Mensah | 024 XXX XXXX",
  "- Kojo Asante | 024 XXX XXXX",
  "",
  "Renewed members:",
  "- Esi Owusu | 024 XXX XXXX",
  "- Kofi Boateng | 024 XXX XXXX",
].join("\n");

export default function AdminDailySummaryPreview() {
  return (
    <div className="border border-border bg-card rounded-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-primary" />
          <span className="font-mono text-xs uppercase tracking-wider">Daily Admin Summary SMS</span>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-wider text-primary">
          Preview only
        </span>
      </div>

      <div className="p-4 space-y-4">
        <div className="flex items-start gap-3 rounded-sm border border-primary/20 bg-primary/5 px-3 py-2.5">
          <Clock className="h-4 w-4 mt-0.5 text-primary shrink-0" />
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Default send time
            </div>
            <div className="font-mono text-sm text-foreground">
              Daily at 10:00 PM · Africa/Accra
            </div>
            <div className="mt-1 font-mono text-[10px] text-muted-foreground">
              Render environment settings can override this default.
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-primary">
            <MessageSquare className="h-3 w-3" />
            Example SMS
            <span className="ml-auto text-muted-foreground/60 normal-case tracking-normal">
              fictional sample values
            </span>
          </div>
          <pre className="font-mono text-xs text-foreground whitespace-pre-wrap break-words leading-relaxed bg-background/60 rounded-sm px-3 py-3 border border-border">
            {SAMPLE_MESSAGE}
          </pre>
          <p className="font-mono text-[10px] leading-relaxed text-muted-foreground">
            Real totals and member contacts are calculated from that day’s records. The admin
            recipient is configured privately in Render. This preview does not send an SMS.
          </p>
        </div>
      </div>
    </div>
  );
}
