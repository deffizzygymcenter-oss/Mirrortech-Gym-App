import { useState } from "react";
import { useListMembers, getListMembersQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Search, Fingerprint, RefreshCw, Users, AlertTriangle,
  CheckCircle2, XCircle,
} from "lucide-react";
import CredentialEnrollmentDialog from "@/components/dashboard/credential-enrollment-dialog";

interface Member {
  id: string;
  employeeNo: string;
  name: string;
  phone?: string;
  packageName?: string;
  computedStatus?: string;
  hasFingerprintEnrolled?: boolean | null;
  lastSyncedAt?: string | null;
}

type Filter = "all" | "enrolled" | "missing";

export default function FingerprintTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useListMembers({ query: { queryKey: getListMembersQueryKey(), staleTime: 5 * 60_000 } });
  const members: Member[] = (data as { members?: Member[] } | undefined)?.members ?? [];

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);

  const enrolledCount = members.filter((member) => member.hasFingerprintEnrolled === true).length;
  const missingCount = members.length - enrolledCount;
  const query = search.trim().toLowerCase();
  const filtered = members.filter((member) => {
    const matchesSearch =
      !query ||
      member.name.toLowerCase().includes(query) ||
      member.employeeNo.toLowerCase().includes(query);
    const matchesFilter =
      filter === "all" ||
      (filter === "enrolled" && member.hasFingerprintEnrolled === true) ||
      (filter === "missing" && member.hasFingerprintEnrolled !== true);
    return matchesSearch && matchesFilter;
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: getListMembersQueryKey() });
  };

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
          <p>Place the same finger on the USB scanner three times. Registration completes with an on-screen confirmation.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { label: "Total Members", value: members.length, Icon: Users, accent: "text-foreground" },
          { label: "Fingerprint Enrolled", value: enrolledCount, Icon: CheckCircle2, accent: "text-primary" },
          { label: "Not Enrolled", value: missingCount, Icon: XCircle, accent: "text-destructive" },
        ].map(({ label, value, Icon, accent }) => (
          <div key={label} className="border border-border bg-card rounded-sm p-4 space-y-1" data-testid={`stat-fingerprint-${label.toLowerCase().replaceAll(" ", "-")}`}>
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <Icon className={`h-3.5 w-3.5 ${accent}`} />
              <span className="font-mono text-[10px] uppercase tracking-wider">{label}</span>
            </div>
            <div className={`text-2xl font-display font-bold ${accent}`}>{value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search by name or ID..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9 bg-background border-border font-mono text-sm"
            data-testid="input-search-fingerprints"
          />
        </div>
        <div className="flex gap-1 border border-border rounded-sm p-0.5 bg-background">
          {(["all", "enrolled", "missing"] as const).map((value) => {
            const count = value === "all" ? members.length : value === "enrolled" ? enrolledCount : missingCount;
            return (
              <button
                key={value}
                onClick={() => setFilter(value)}
                className={`px-3 py-1.5 rounded-sm font-mono text-[10px] uppercase tracking-wider transition-all ${filter === value ? "bg-primary/10 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"}`}
                data-testid={`button-filter-fingerprints-${value}`}
              >
                {value === "all" ? "All" : value === "enrolled" ? "Enrolled" : "Not Enrolled"} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-40 rounded-sm" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-dashed border-border rounded-sm p-12 flex flex-col items-center gap-3 text-center">
          <Fingerprint className="h-10 w-10 text-muted-foreground/20" />
          <div className="font-mono text-sm text-muted-foreground" data-testid="text-no-fingerprint-members">
            No members match this filter
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((member) => {
            const enrolled = member.hasFingerprintEnrolled === true;
            return (
              <div
                key={member.id}
                className="border border-border bg-card rounded-sm p-4 space-y-3 hover:border-primary/40 transition-colors"
                data-testid={`card-fingerprint-member-${member.id}`}
              >
                <div className="flex items-start gap-3">
                  <div className={`w-12 h-12 rounded-sm flex items-center justify-center flex-shrink-0 font-display font-bold text-sm ${enrolled ? "bg-primary/10 border border-primary/30 text-primary" : "bg-muted/30 border border-border text-muted-foreground"}`}>
                    {(member.name || "?").slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-display font-bold text-foreground text-sm truncate" data-testid={`text-fingerprint-member-name-${member.id}`}>
                      {member.name}
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground" data-testid={`text-fingerprint-member-id-${member.id}`}>
                      {member.employeeNo}
                    </div>
                    {member.packageName && <div className="font-mono text-[10px] text-muted-foreground/60 truncate mt-0.5">{member.packageName}</div>}
                  </div>
                  <Badge className={`flex-shrink-0 text-[9px] font-mono tracking-wider rounded-sm border px-1.5 ${member.computedStatus === "active" ? "bg-primary/10 text-primary border-primary/30" : "bg-destructive/10 text-destructive border-destructive/30"}`}>
                    {(member.computedStatus ?? "").toUpperCase()}
                  </Badge>
                </div>

                <div
                  className={`flex items-center gap-2 rounded-sm p-2.5 border ${enrolled ? "bg-primary/5 border-primary/20" : "bg-muted/20 border-border"}`}
                  data-testid={`status-fingerprint-member-${member.id}`}
                >
                  {enrolled ? <CheckCircle2 className="h-4 w-4 text-primary flex-shrink-0" /> : <XCircle className="h-4 w-4 text-muted-foreground flex-shrink-0" />}
                  <span className={`font-mono text-xs font-bold ${enrolled ? "text-primary" : "text-muted-foreground"}`}>
                    {enrolled ? "Fingerprint Enrolled" : "Not Enrolled"}
                  </span>
                  {enrolled && member.lastSyncedAt && (
                    <span className="ml-auto font-mono text-[9px] text-muted-foreground/50">
                      {new Date(member.lastSyncedAt).toLocaleDateString("en-GH", { month: "short", day: "numeric" })}
                    </span>
                  )}
                </div>

                <Button
                  size="sm"
                  onClick={() => setSelectedMember(member)}
                  className="w-full h-8 rounded-sm font-mono text-[10px] bg-primary/10 border border-primary/30 text-primary hover:bg-primary/20 hover:border-primary/50 gap-1.5"
                  variant="ghost"
                  data-testid={`button-enroll-fingerprint-${member.id}`}
                >
                  <Fingerprint className="h-3.5 w-3.5" />
                  {enrolled ? "Replace Fingerprint" : "Enroll Fingerprint"}
                </Button>
              </div>
            );
          })}
        </div>
      )}

      <CredentialEnrollmentDialog
        member={selectedMember}
        open={!!selectedMember}
        onClose={() => {
          setSelectedMember(null);
          refresh();
        }}
        fingerprintOnly
      />
    </div>
  );
}