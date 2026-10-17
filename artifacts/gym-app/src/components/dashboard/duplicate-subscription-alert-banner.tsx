import { useState } from "react";
import { AlertOctagon, X, ChevronDown, ChevronUp, ExternalLink, Loader2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

interface StaffAlert {
  id: string;
  type: string;
  memberId: string;
  memberName: string;
  memberEmail: string;
  existingCode: string;
  duplicateCode: string;
  dismissed: boolean;
  createdAt: string;
}

function authHeader(): Record<string, string> {
  const t = localStorage.getItem("deffizzy_token");
  return t ? { Authorization: `Bearer ${t}` } : {};
}

async function fetchAlerts(): Promise<StaffAlert[]> {
  const r = await fetch("/api/staff-alerts", { headers: authHeader() });
  if (!r.ok) throw new Error("Failed to fetch staff alerts");
  const data = await r.json();
  return data.alerts as StaffAlert[];
}

async function dismissAlert(id: string): Promise<void> {
  const r = await fetch(`/api/staff-alerts/${id}/dismiss`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader() },
  });
  if (!r.ok) throw new Error("Failed to dismiss alert");
}

export default function DuplicateSubscriptionAlertBanner() {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [dismissingId, setDismissingId] = useState<string | null>(null);

  const { data: alerts = [] } = useQuery<StaffAlert[]>({
    queryKey: ["staff-alerts"],
    queryFn: fetchAlerts,
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    retry: false,
  });

  const { mutate: dismiss } = useMutation({
    mutationFn: (id: string) => {
      setDismissingId(id);
      return dismissAlert(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["staff-alerts"] });
      setDismissingId(null);
    },
    onError: () => setDismissingId(null),
  });

  if (alerts.length === 0) return null;

  const shown = expanded ? alerts : alerts.slice(0, 2);

  return (
    <div className="border-b border-destructive/40 bg-destructive/5 backdrop-blur-sm">
      {/* Header row */}
      <div className="px-8 py-3 flex items-center gap-3">
        <div className="relative flex-shrink-0">
          <AlertOctagon className="h-4 w-4 text-destructive" />
          <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-destructive animate-ping opacity-75" />
        </div>

        <div className="flex-1 min-w-0">
          <span className="font-mono text-xs font-bold text-destructive tracking-wider">
            DUPLICATE SUBSCRIPTION DETECTED
          </span>
          <span className="font-mono text-xs text-muted-foreground ml-2">
            {alerts.length} member{alerts.length !== 1 ? "s" : ""} ha{alerts.length !== 1 ? "ve" : "s"} two active Paystack subscriptions — action required
          </span>
        </div>

        <button
          onClick={() => setExpanded((e) => !e)}
          className="flex-shrink-0 text-muted-foreground hover:text-foreground p-1 rounded-sm transition-colors"
          aria-label="Toggle details"
        >
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Alert rows */}
      <div className="px-8 pb-3 flex flex-col gap-2">
        {shown.map((alert) => (
          <div
            key={alert.id}
            className="flex flex-wrap items-start gap-3 px-3 py-2.5 rounded-sm border border-destructive/30 bg-destructive/10 text-xs font-mono"
          >
            {/* Member + code info */}
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-foreground font-bold">{alert.memberName}</span>
                {alert.memberEmail && (
                  <span className="text-muted-foreground text-[10px]">{alert.memberEmail}</span>
                )}
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px]">
                <div className="flex items-center gap-1">
                  <span className="text-muted-foreground">KEEP (existing):</span>
                  <code className="text-amber-400 bg-amber-400/10 px-1 py-0.5 rounded-sm border border-amber-400/20">
                    {alert.existingCode}
                  </code>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-muted-foreground">CANCEL (duplicate):</span>
                  <code className="text-destructive bg-destructive/10 px-1 py-0.5 rounded-sm border border-destructive/20">
                    {alert.duplicateCode}
                  </code>
                </div>
              </div>

              <div className="text-[10px] text-muted-foreground/70">
                Detected {new Date(alert.createdAt).toLocaleString()} — cancel the duplicate in the{" "}
                <a
                  href="https://dashboard.paystack.com/#/subscriptions"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2 inline-flex items-center gap-0.5 hover:text-primary/80"
                >
                  Paystack dashboard <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            </div>

            {/* Dismiss button */}
            <button
              onClick={() => dismiss(alert.id)}
              disabled={dismissingId === alert.id}
              className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-sm border border-border text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-colors disabled:opacity-50"
              aria-label="Dismiss alert"
            >
              {dismissingId === alert.id ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <X className="h-3 w-3" />
              )}
              <span className="text-[10px]">DISMISS</span>
            </button>
          </div>
        ))}

        {!expanded && alerts.length > 2 && (
          <button
            onClick={() => setExpanded(true)}
            className="px-2.5 py-1 rounded-sm border border-border text-[10px] font-mono text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-colors self-start"
          >
            +{alerts.length - 2} more
          </button>
        )}
      </div>
    </div>
  );
}
