import { useState, useCallback, useEffect } from "react";
import {
  Users, Search, Link2, Unlink, UserCheck, AlertTriangle,
  ChevronRight, X as XIcon, RefreshCw, Crown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface Member {
  id: string;
  employeeNo: string;
  name: string;
  phone?: string;
  packageName?: string;
  endDate?: string;
  computedStatus?: string;
  groupId?: string | null;
  primaryPayerId?: string | null;
  photoUrl?: string | null;
}

// ── Member photo avatar ───────────────────────────────────────────────────────
function MemberAvatar({
  member, size = "md", ring = "primary",
}: {
  member: Pick<Member, "name" | "photoUrl">;
  size?: "sm" | "md" | "lg";
  ring?: "primary" | "amber";
}) {
  const sizeClass = size === "sm" ? "w-7 h-7 text-[10px]" : size === "lg" ? "w-12 h-12 text-base" : "w-8 h-8 text-sm";
  const borderClass = ring === "amber"
    ? "border-amber-400/40 bg-amber-400/10 text-amber-400"
    : "border-primary/40 bg-primary/20 text-primary";
  if (member.photoUrl) {
    return (
      <img
        src={member.photoUrl}
        alt={member.name}
        className={`${sizeClass} rounded-full object-cover border flex-shrink-0 ${ring === "amber" ? "border-amber-400/40" : "border-primary/40"}`}
      />
    );
  }
  return (
    <div className={`${sizeClass} rounded-full border flex items-center justify-center font-display font-bold flex-shrink-0 ${borderClass}`}>
      {member.name.slice(0, 2).toUpperCase()}
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function authHeaders(): HeadersInit {
  const token = localStorage.getItem("deffizzy_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function searchMembers(q: string): Promise<Member[]> {
  if (!q.trim()) return [];
  const res = await fetch(`/api/members?search=${encodeURIComponent(q)}&limit=20`, {
    headers: authHeaders(),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return data.members ?? [];
}

function statusColor(status?: string): string {
  if (status === "active") return "text-primary";
  if (status === "expired") return "text-destructive";
  return "text-muted-foreground";
}

// ── Member Search Box ─────────────────────────────────────────────────────────

function MemberSearchBox({
  label, placeholder, selected, onSelect, onClear, exclude = [],
}: {
  label: string;
  placeholder: string;
  selected: Member | null;
  onSelect: (m: Member) => void;
  onClear: () => void;
  exclude?: string[];
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Member[]>([]);
  const [loading, setLoading] = useState(false);

  const handleSearch = useCallback(async (q: string) => {
    setQuery(q);
    if (q.trim().length < 2) { setResults([]); return; }
    setLoading(true);
    try {
      const res = await searchMembers(q);
      setResults(res.filter((m) => !exclude.includes(m.id)));
    } finally {
      setLoading(false);
    }
  }, [exclude.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  if (selected) {
    return (
      <div className="border border-primary/30 bg-primary/5 rounded-sm p-3 flex items-center gap-3">
        <MemberAvatar member={selected} />
        <div className="flex-1 min-w-0">
          <div className="font-mono text-sm font-bold text-foreground truncate">{selected.name}</div>
          <div className="text-[10px] font-mono text-muted-foreground">{selected.employeeNo} · {selected.packageName || "—"}</div>
        </div>
        <button onClick={onClear} className="text-muted-foreground hover:text-foreground flex-shrink-0">
          <XIcon className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{label}</label>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/50 pointer-events-none" />
        <Input
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          placeholder={placeholder}
          className="pl-9 bg-background border-border font-mono text-sm focus-visible:border-primary"
        />
        {loading && <RefreshCw className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin text-muted-foreground/50" />}
      </div>
      {results.length > 0 && (
        <div className="border border-border bg-card rounded-sm divide-y divide-border/50 max-h-48 overflow-y-auto">
          {results.map((m) => (
            <button key={m.id} onClick={() => { onSelect(m); setQuery(""); setResults([]); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/30 transition-colors">
              <MemberAvatar member={m} size="sm" />
              <div className="flex-1 min-w-0">
                <div className="font-mono text-xs font-bold text-foreground truncate">{m.name}</div>
                <div className="text-[10px] font-mono text-muted-foreground">{m.employeeNo}</div>
              </div>
              <div className={`text-[10px] font-mono ${statusColor(m.computedStatus)}`}>{m.computedStatus || "—"}</div>
              <ChevronRight className="h-3 w-3 text-muted-foreground/40 flex-shrink-0" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Group Roster — shows all members sharing a groupId ────────────────────────

function GroupRoster({ groupId, onRefresh }: { groupId: string; onRefresh: () => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unlinking, setUnlinking] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/members/group/${encodeURIComponent(groupId)}`, { headers: authHeaders() });
      if (!res.ok) throw new Error("Failed to load group roster");
      const data = await res.json();
      setMembers(data.members ?? []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useState(() => { void load(); });

  const handleUnlink = async (subMemberId: string) => {
    setUnlinking(subMemberId);
    try {
      const res = await fetch("/api/members/group-link", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ primaryMemberId: groupId, subMemberIds: [subMemberId], action: "unlink" }),
      });
      if (!res.ok) throw new Error("Unlink failed");
      await load();
      onRefresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUnlinking(null);
    }
  };

  const primaryPayer = members.find((m) => m.id === groupId);
  const subMembers = members.filter((m) => m.id !== groupId);

  return (
    <div className="border border-border rounded-sm overflow-hidden">
      <div className="bg-muted/30 px-4 py-2 flex items-center justify-between">
        <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Group Roster</div>
        <button onClick={load} className="text-muted-foreground hover:text-primary">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>
      {error && (
        <div className="px-4 py-3 text-xs font-mono text-destructive flex items-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5" /> {error}
        </div>
      )}
      {members.length === 0 && !loading && !error && (
        <div className="px-4 py-4 text-xs font-mono text-muted-foreground text-center">No members in this group yet.</div>
      )}
      {primaryPayer && (
        <div className="px-4 py-2.5 flex items-center gap-3 border-b border-border/50 bg-primary/3">
          <MemberAvatar member={primaryPayer} size="sm" />
          <div className="flex-1 min-w-0">
            <span className="font-mono text-xs font-bold text-primary">{primaryPayer.name}</span>
            <span className="font-mono text-[10px] text-muted-foreground ml-2">{primaryPayer.employeeNo}</span>
          </div>
          <span className="text-[10px] font-mono text-primary/70 border border-primary/20 px-1.5 py-0.5 rounded-sm">Primary Payer</span>
        </div>
      )}
      {subMembers.map((m) => (
        <div key={m.id} className="px-4 py-2.5 flex items-center gap-3 border-b border-border/30 last:border-0">
          <MemberAvatar member={m} size="sm" ring="amber" />
          <div className="flex-1 min-w-0">
            <span className="font-mono text-xs text-foreground">{m.name}</span>
            <span className="font-mono text-[10px] text-muted-foreground ml-2">{m.employeeNo}</span>
          </div>
          <span className={`text-[10px] font-mono ${statusColor(m.computedStatus)}`}>{m.computedStatus || "—"}</span>
          <button
            onClick={() => handleUnlink(m.id)}
            disabled={unlinking === m.id}
            className="flex items-center gap-1 text-[10px] font-mono text-muted-foreground hover:text-destructive transition-colors disabled:opacity-40"
            title="Remove from group"
          >
            {unlinking === m.id ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Unlink className="h-3 w-3" />}
          </button>
        </div>
      ))}
    </div>
  );
}

// ── All Groups List — shows every linked family ───────────────────────────────

interface GroupEntry {
  groupId: string;
  primary: Member | null;
  subMembers: Member[];
}

function AllGroupsList({ refreshKey }: { refreshKey: number }) {
  const [groups, setGroups] = useState<GroupEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [unlinking, setUnlinking] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/members/groups", { headers: authHeaders() });
      if (!res.ok) throw new Error("Failed to load groups");
      const data = await res.json();
      setGroups(data.groups ?? []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const handleUnlink = async (primaryId: string, subMemberId: string) => {
    setUnlinking(subMemberId);
    try {
      const res = await fetch("/api/members/group-link", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ primaryMemberId: primaryId, subMemberIds: [subMemberId], action: "unlink" }),
      });
      if (!res.ok) throw new Error("Unlink failed");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUnlinking(null);
    }
  };

  const toggle = (gid: string) =>
    setExpanded((prev) => { const n = new Set(prev); n.has(gid) ? n.delete(gid) : n.add(gid); return n; });

  const filtered = groups.filter((g) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      g.primary?.name.toLowerCase().includes(q) ||
      g.primary?.employeeNo.toLowerCase().includes(q) ||
      g.subMembers.some((m) => m.name.toLowerCase().includes(q) || m.employeeNo.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-4">
      {/* Header row */}
      <div className="flex items-center justify-between">
        <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <Crown className="h-3 w-3 text-amber-400" /> All Linked Families ({groups.length})
        </div>
        <button onClick={load} className="text-muted-foreground hover:text-primary transition-colors">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Search */}
      {groups.length > 3 && (
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/50 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or member number…"
            className="pl-9 bg-background border-border font-mono text-sm focus-visible:border-primary"
          />
        </div>
      )}

      {error && (
        <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-destructive">
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" /> {error}
        </div>
      )}

      {loading && groups.length === 0 && (
        <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground p-4">
          <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Loading groups…
        </div>
      )}

      {!loading && filtered.length === 0 && !error && (
        <div className="border border-dashed border-border rounded-sm p-6 text-center text-xs font-mono text-muted-foreground">
          {search ? "No groups match your search." : "No linked families yet. Use the linker above to create one."}
        </div>
      )}

      <div className="space-y-2">
        {filtered.map((g) => {
          const isOpen = expanded.has(g.groupId);
          const primary = g.primary;
          return (
            <div key={g.groupId} className="border border-border rounded-sm overflow-hidden">
              {/* Group header — always visible */}
              <button
                onClick={() => toggle(g.groupId)}
                className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/20 transition-colors text-left"
              >
                {primary ? <MemberAvatar member={primary} size="sm" /> : <div className="w-7 h-7 rounded-full bg-muted border border-border flex-shrink-0" />}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-bold text-foreground truncate">{primary?.name ?? "Unknown"}</span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-primary/30 bg-primary/10 text-primary/80">Primary Payer</span>
                  </div>
                  <div className="text-[10px] font-mono text-muted-foreground">
                    {primary?.employeeNo} · {primary?.packageName || "—"} · {g.subMembers.length} joiner{g.subMembers.length !== 1 ? "s" : ""}
                  </div>
                </div>
                <div className={`text-[10px] font-mono ${statusColor(primary?.computedStatus)}`}>{primary?.computedStatus || "—"}</div>
                <ChevronRight className={`h-3.5 w-3.5 text-muted-foreground/50 flex-shrink-0 transition-transform ${isOpen ? "rotate-90" : ""}`} />
              </button>

              {/* Sub-members — shown when expanded */}
              {isOpen && (
                <div className="border-t border-border/50 divide-y divide-border/30">
                  {g.subMembers.length === 0 ? (
                    <div className="px-4 py-3 text-xs font-mono text-muted-foreground">No joiners linked yet.</div>
                  ) : (
                    g.subMembers.map((m) => (
                      <div key={m.id} className="flex items-center gap-3 px-4 py-2.5 bg-amber-400/3 hover:bg-amber-400/6 transition-colors">
                        <MemberAvatar member={m} size="sm" ring="amber" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-xs font-bold text-foreground truncate">{m.name}</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-sm border border-amber-400/30 bg-amber-400/10 text-amber-400/80">Joiner</span>
                          </div>
                          <div className="text-[10px] font-mono text-muted-foreground">{m.employeeNo} · {m.packageName || "—"}</div>
                        </div>
                        <span className={`text-[10px] font-mono ${statusColor(m.computedStatus)}`}>{m.computedStatus || "—"}</span>
                        <button
                          onClick={() => handleUnlink(g.groupId, m.id)}
                          disabled={unlinking === m.id}
                          title="Remove from group"
                          className="flex items-center gap-1 text-[10px] font-mono text-muted-foreground hover:text-destructive transition-colors disabled:opacity-40 flex-shrink-0"
                        >
                          {unlinking === m.id ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Unlink className="h-3 w-3" />}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Main Group Linker Tab ─────────────────────────────────────────────────────

export default function GroupLinkerTab() {
  const [primaryPayer, setPrimaryPayer] = useState<Member | null>(null);
  const [subMembers, setSubMembers] = useState<Member[]>([]);
  const [linking, setLinking] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rosterKey, setRosterKey] = useState(0);

  const handleAddSub = (m: Member) => {
    if (!subMembers.find((s) => s.id === m.id)) {
      setSubMembers((prev) => [...prev, m]);
    }
    setSuccess(null);
    setError(null);
  };

  const handleRemoveSub = (id: string) => {
    setSubMembers((prev) => prev.filter((m) => m.id !== id));
  };

  const handleLink = async () => {
    if (!primaryPayer || !subMembers.length) return;
    setLinking(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/members/group-link", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          primaryMemberId: primaryPayer.id,
          subMemberIds: subMembers.map((m) => m.id),
          action: "link",
        }),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "Link failed"); }
      const data = await res.json();
      setSuccess(`${data.linked} member${data.linked !== 1 ? "s" : ""} successfully linked to ${primaryPayer.name}.`);
      setSubMembers([]);
      setRosterKey((k) => k + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLinking(false);
    }
  };

  const excludeIds = [
    ...(primaryPayer ? [primaryPayer.id] : []),
    ...subMembers.map((m) => m.id),
  ];

  return (
    <div className="space-y-8 max-w-2xl">
      {/* Header */}
      <div className="space-y-1">
        <h2 className="font-display font-bold text-xl text-foreground flex items-center gap-2">
          <Users className="h-5 w-5 text-amber-400" /> Group Linker
        </h2>
        <p className="text-sm font-mono text-muted-foreground">
          Manually link members under a shared Group / Family package. Select a Primary Payer, add the sub-members, then click Link.
        </p>
      </div>

      {/* How it works */}
      <div className="border border-amber-400/20 bg-amber-400/5 rounded-sm p-4 space-y-2">
        <div className="text-[10px] font-mono uppercase tracking-widest text-amber-400">How It Works</div>
        <ol className="space-y-1.5">
          {[
            "Search for the Primary Payer — the member who pays for the whole group.",
            "Add each sub-member who belongs to their group.",
            "Click Link Group to save the association in the database.",
            "Use the Group Roster below to review or unlink individual members.",
          ].map((step, i) => (
            <li key={i} className="flex items-start gap-2 text-xs font-mono text-muted-foreground">
              <span className="flex-shrink-0 w-4 h-4 rounded-full border border-amber-400/40 bg-amber-400/10 text-amber-400 text-[9px] flex items-center justify-center font-bold">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </div>

      {/* Primary Payer */}
      <div className="space-y-3">
        <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
          <UserCheck className="h-3 w-3 text-primary" /> Step 1 — Primary Payer
        </div>
        <MemberSearchBox
          label="Search by name, phone, or member number"
          placeholder="e.g. Kwame or MBR0012"
          selected={primaryPayer}
          onSelect={(m) => { setPrimaryPayer(m); setSuccess(null); setError(null); }}
          onClear={() => { setPrimaryPayer(null); setSubMembers([]); setSuccess(null); setError(null); }}
          exclude={excludeIds.filter((id) => id !== primaryPayer?.id)}
        />
      </div>

      {/* Sub-members */}
      {primaryPayer && (
        <div className="space-y-3">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Users className="h-3 w-3 text-amber-400" /> Step 2 — Add Sub-Members
          </div>

          {/* Already queued sub-members */}
          {subMembers.length > 0 && (
            <div className="border border-border rounded-sm divide-y divide-border/50">
              {subMembers.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-3 py-2.5">
                  <MemberAvatar member={m} size="sm" ring="amber" />
                  <div className="flex-1 min-w-0">
                    <div className="font-mono text-xs font-bold text-foreground truncate">{m.name}</div>
                    <div className="text-[10px] font-mono text-muted-foreground">{m.employeeNo}</div>
                  </div>
                  <button onClick={() => handleRemoveSub(m.id)} className="text-muted-foreground hover:text-destructive flex-shrink-0">
                    <XIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <MemberSearchBox
            label={subMembers.length ? "Add another sub-member" : "Search for sub-member"}
            placeholder="e.g. Ama or MBR0013"
            selected={null}
            onSelect={handleAddSub}
            onClear={() => {}}
            exclude={excludeIds}
          />
        </div>
      )}

      {/* Feedback */}
      {error && (
        <div className="border border-destructive/30 bg-destructive/10 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-destructive">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" /> {error}
        </div>
      )}
      {success && (
        <div className="border border-primary/30 bg-primary/10 rounded-sm p-3 flex items-center gap-2 text-xs font-mono text-primary">
          <Link2 className="h-4 w-4 flex-shrink-0" /> {success}
        </div>
      )}

      {/* Link button */}
      {primaryPayer && subMembers.length > 0 && (
        <Button
          onClick={handleLink}
          disabled={linking}
          className="w-full rounded-none bg-amber-400 text-black hover:bg-amber-400/90 font-mono text-xs disabled:opacity-50"
        >
          {linking
            ? <><RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Linking…</>
            : <><Link2 className="h-3.5 w-3.5 mr-1.5" /> Link {subMembers.length} Member{subMembers.length !== 1 ? "s" : ""} to {primaryPayer.name}</>
          }
        </Button>
      )}

      {/* Roster for selected primary payer */}
      {primaryPayer && (
        <div className="space-y-3">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Users className="h-3 w-3" /> Current Group Roster for {primaryPayer.name}
          </div>
          <GroupRoster key={rosterKey} groupId={primaryPayer.id} onRefresh={() => setRosterKey((k) => k + 1)} />
        </div>
      )}

      {/* All linked families — always visible */}
      <div className="border-t border-border/50 pt-8">
        <AllGroupsList refreshKey={rosterKey} />
      </div>
    </div>
  );
}
