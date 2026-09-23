import { useState } from "react";
import { useListMembers, getListMembersQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Search, Fingerprint, RefreshCw, Users, AlertTriangle } from "lucide-react";
import CredentialEnrollmentDialog from "@/components/dashboard/credential-enrollment-dialog";

interface Member {
  id: string;
  employeeNo: string;
  name: string;
  phone?: string;
  packageName?: string;
  endDate?: string;
  computedStatus?: string;
  credentialType?: string;
  startDate?: string;
}

export default function FingerprintTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const members: Member[] = (data as { members?: Member[] } | undefined)?.members ?? [];

  const [search, setSearch] = useState("");
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);

  const filtered = members.filter((m) => {
    const q = search.toLowerCase();
    return m.name.toLowerCase().includes(q) || m.employeeNo.toLowerCase().includes(q);
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: getListMembersQueryKey() });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-white flex items-center gap-2">
            <Fingerprint className="h-6 w-6 text-primary" /> FINGERPRINT MANAGEMENT
          </h2>
          <p className="text-muted-foreground font-mono text-sm mt-0.5">
            Enrol and manage fingerprint credentials via USB scanner
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={refresh}
          className="font-mono text-xs border-border hover:border-primary/50 gap-1.5"
          data-testid="button-refresh-fingerprints"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      <div
        className="border border-amber-400/30 bg-amber-400/5 rounded-sm p-4 flex items-start gap-3"
        data-testid="status-fingerprint-guidance"
      >
        <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
        <div className="font-mono text-xs text-muted-foreground space-y-1">
          <p>Use fingerprint access for members who have difficulty signing in with Face ID.</p>
          <p>The USB scanner bridge must be running on this staff PC. Each enrollment requires three scans of the same finger.</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search by name or ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-background border-border font-mono text-sm"
            data-testid="input-search-fingerprints"
          />
        </div>
        <div className="flex items-center px-4 py-2 bg-card border border-border rounded-sm">
          <Users className="h-4 w-4 text-muted-foreground mr-2" />
          <span className="font-mono text-xs font-bold text-foreground" data-testid="text-total-members">{members.length} Members</span>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-sm" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-dashed border-border rounded-sm p-12 flex flex-col items-center gap-3 text-center">
          <Fingerprint className="h-10 w-10 text-muted-foreground/20" />
          <div className="font-mono text-sm text-muted-foreground" data-testid="text-no-members">No members match this filter</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((m) => (
            <div
              key={m.id}
              className="border border-border bg-card rounded-sm p-4 space-y-4 hover:border-primary/40 transition-colors"
              data-testid={`card-member-${m.id}`}
            >
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded-sm bg-primary/10 border border-primary/30 flex items-center justify-center flex-shrink-0 font-display font-bold text-primary text-sm">
                  {(m.name || "?").slice(0, 2).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-display font-bold text-foreground text-sm truncate" data-testid={`text-member-name-${m.id}`}>{m.name}</div>
                  <div className="font-mono text-[10px] text-muted-foreground" data-testid={`text-member-id-${m.id}`}>{m.employeeNo}</div>
                  {m.packageName && (
                    <div className="font-mono text-[10px] text-muted-foreground/60 truncate mt-0.5">{m.packageName}</div>
                  )}
                </div>
                <Badge
                  className={`flex-shrink-0 text-[9px] font-mono tracking-wider rounded-sm border px-1.5 ${m.computedStatus === "active" ? "bg-primary/10 text-primary border-primary/30" : "bg-destructive/10 text-destructive border-destructive/30"}`}
                >
                  {(m.computedStatus ?? "").toUpperCase()}
                </Badge>
              </div>
              
              <Button
                size="sm"
                onClick={() => setSelectedMember(m)}
                className="w-full h-8 rounded-sm font-mono text-[10px] bg-primary/10 border border-primary/30 text-primary hover:bg-primary/20 hover:border-primary/50 gap-1.5"
                variant="ghost"
                data-testid={`button-enroll-fingerprint-${m.id}`}
              >
                <Fingerprint className="h-3.5 w-3.5" />
                Enroll / Replace Fingerprint
              </Button>
            </div>
          ))}
        </div>
      )}

      <CredentialEnrollmentDialog
        member={selectedMember}
        open={!!selectedMember}
        onClose={() => setSelectedMember(null)}
        fingerprintOnly={true}
      />
    </div>
  );
}
