import { useMemo, useState } from "react";
import { useListMembers, getListMembersQueryKey } from "@workspace/api-client-react";
import { AlertTriangle, X, ChevronDown, ChevronUp, Clock } from "lucide-react";

interface ExpiringMember {
  id: string;
  name: string;
  employeeNo: string;
  packageName?: string;
  endDate: string;
  daysLeft: number;
}

function urgencyColor(days: number) {
  if (days <= 2) return { text: "text-destructive", bg: "bg-destructive/10", border: "border-destructive/40", pill: "bg-destructive/20 text-destructive border-destructive/40" };
  if (days <= 4) return { text: "text-amber-400", bg: "bg-amber-400/10", border: "border-amber-400/40", pill: "bg-amber-400/20 text-amber-400 border-amber-400/40" };
  return { text: "text-yellow-400", bg: "bg-yellow-400/10", border: "border-yellow-400/30", pill: "bg-yellow-400/20 text-yellow-400 border-yellow-400/30" };
}

export function useExpiringMembers(withinDays = 7) {
  const { data } = useListMembers({
    // Expiry summaries are reviewed after closing; refresh a few times per day
    // rather than downloading the full roster every minute.
    query: {
      queryKey: getListMembersQueryKey(),
      staleTime: 4 * 60 * 60 * 1000,
      refetchInterval: 4 * 60 * 60 * 1000,
    },
  });
  const members = (data as { members?: { id: string; name: string; employeeNo: string; packageName?: string; endDate?: string; computedStatus?: string }[] } | undefined)?.members ?? [];

  return useMemo<ExpiringMember[]>(() => {
    const now = Date.now();
    const cutoff = now + withinDays * 86400000;
    return members
      .filter((m) => {
        if (!m.endDate) return false;
        const end = new Date(m.endDate).getTime();
        return end >= now && end <= cutoff;
      })
      .map((m) => ({
        id: m.id,
        name: m.name,
        employeeNo: m.employeeNo,
        packageName: m.packageName,
        endDate: m.endDate!,
        daysLeft: Math.ceil((new Date(m.endDate!).getTime() - now) / 86400000),
      }))
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [members, withinDays]);
}

interface ExpiryAlertBannerProps {
  onNavigateToMembers?: () => void;
}

export default function ExpiryAlertBanner({ onNavigateToMembers }: ExpiryAlertBannerProps) {
  const expiring = useExpiringMembers(7);
  const [dismissed, setDismissed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  if (expiring.length === 0 || dismissed) return null;

  const critical = expiring.filter((m) => m.daysLeft <= 2).length;
  const warning  = expiring.filter((m) => m.daysLeft > 2 && m.daysLeft <= 4).length;
  const shown    = expanded ? expiring : expiring.slice(0, 3);

  const bannerColor = critical > 0
    ? { border: "border-destructive/40", bg: "bg-destructive/5", icon: "text-destructive", pulse: "bg-destructive" }
    : warning > 0
    ? { border: "border-amber-400/40", bg: "bg-amber-400/5", icon: "text-amber-400", pulse: "bg-amber-400" }
    : { border: "border-yellow-400/30", bg: "bg-yellow-400/5", icon: "text-yellow-400", pulse: "bg-yellow-400" };

  return (
    <div className={`border-b ${bannerColor.border} ${bannerColor.bg} backdrop-blur-sm`}>
      {/* Header row */}
      <div className="px-8 py-3 flex items-center gap-3">
        <div className="relative flex-shrink-0">
          <AlertTriangle className={`h-4 w-4 ${bannerColor.icon}`} />
          <span className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ${bannerColor.pulse} animate-ping opacity-75`} />
        </div>

        <div className="flex-1 min-w-0">
          <span className={`font-mono text-xs font-bold ${bannerColor.icon} tracking-wider`}>
            EXPIRY ALERT
          </span>
          <span className="font-mono text-xs text-muted-foreground ml-2">
            {expiring.length} member{expiring.length !== 1 ? "s" : ""} expiring within 7 days
            {critical > 0 && (
              <span className="text-destructive font-bold ml-1">— {critical} critical (≤2 days)</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {onNavigateToMembers && (
            <button
              onClick={onNavigateToMembers}
              className={`text-[10px] font-mono px-2.5 py-1 rounded-sm border transition-all ${bannerColor.border} ${bannerColor.icon} hover:opacity-80`}
            >
              VIEW MEMBERS
            </button>
          )}
          <button
            onClick={() => setExpanded((e) => !e)}
            className="text-muted-foreground hover:text-foreground p-1 rounded-sm transition-colors"
            aria-label="Toggle details"
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => setDismissed(true)}
            className="text-muted-foreground hover:text-foreground p-1 rounded-sm transition-colors"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Member chips row */}
      <div className="px-8 pb-3 flex flex-wrap gap-2">
        {shown.map((m) => {
          const c = urgencyColor(m.daysLeft);
          return (
            <div
              key={m.id}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-sm border text-xs font-mono ${c.bg} ${c.border}`}
            >
              <Clock className={`h-3 w-3 ${c.text} flex-shrink-0`} />
              <span className="text-foreground font-medium">{m.name}</span>
              <span className="text-muted-foreground/60 text-[10px]">{m.packageName || "Member"}</span>
              <span className={`ml-1 px-1.5 py-0.5 rounded-sm border text-[10px] font-bold ${c.pill}`}>
                {m.daysLeft === 0 ? "TODAY" : m.daysLeft === 1 ? "1 day" : `${m.daysLeft}d`}
              </span>
            </div>
          );
        })}
        {!expanded && expiring.length > 3 && (
          <button
            onClick={() => setExpanded(true)}
            className="px-2.5 py-1 rounded-sm border border-border text-[10px] font-mono text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-colors"
          >
            +{expiring.length - 3} more
          </button>
        )}
      </div>
    </div>
  );
}
