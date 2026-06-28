import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/auth-context";
import { useAttendanceNotifications } from "@/hooks/use-attendance-notifications";
import ExpiryAlertBanner, { useExpiringMembers } from "@/components/dashboard/expiry-alert-banner";
import OverviewTab from "@/components/dashboard/overview-tab";
import MembersTab from "@/components/dashboard/members-tab";
import AttendanceTab from "@/components/dashboard/attendance-tab";
import AccessControlTab from "@/components/dashboard/access-control-tab";
import CardsTab from "@/components/dashboard/cards-tab";
import OnboardingTab from "@/components/dashboard/onboarding-tab";
import QrStudioTab from "@/components/dashboard/qr-studio-tab";
import PackagesTab from "@/components/dashboard/packages-tab";
import FinancialsTab from "@/components/dashboard/financials-tab";
import CashAuditTab from "@/components/dashboard/cash-audit-tab";
import ForecastingTab from "@/components/dashboard/forecasting-tab";
import MarketingTab from "@/components/dashboard/marketing-tab";
import ChangeRequestsTab from "@/components/dashboard/change-requests-tab";
import TeamTab from "@/components/dashboard/team-tab";
import LogsTab from "@/components/dashboard/logs-tab";
import UsersTab from "@/components/dashboard/users-tab";
import { ROLE_LABELS, ROLE_COLORS, ROLE_BADGE_COLORS, type RoleName } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import {
  LogOut, LayoutDashboard, UserPlus, QrCode, Package, Banknote, Wallet,
  TrendingUp, LockOpen, UserCheck, Users, Megaphone, ClipboardList,
  ShieldCheck, Terminal, CreditCard, ChevronRight, KeyRound, Loader2,
  Lock,
} from "lucide-react";

const NAV_SECTIONS = [
  {
    group: "OPERATIONS",
    items: [
      { value: "dashboard", label: "Dashboard", Icon: LayoutDashboard },
      { value: "onboarding", label: "Onboarding", Icon: UserPlus },
      { value: "qr-studio", label: "QR Studio", Icon: QrCode },
      { value: "packages", label: "Package Studio", Icon: Package },
    ],
  },
  {
    group: "FINANCE",
    items: [
      { value: "financials", label: "Financials & Ledger", Icon: Banknote },
      { value: "cash-audit", label: "Cash Audit", Icon: Wallet },
      { value: "forecasting", label: "Revenue Forecasting", Icon: TrendingUp },
    ],
  },
  {
    group: "ACCESS & MEMBERS",
    items: [
      { value: "access", label: "Access Control", Icon: LockOpen },
      { value: "attendance", label: "Attendance", Icon: UserCheck },
      { value: "members", label: "Member Management", Icon: Users },
      { value: "cards", label: "Cards", Icon: CreditCard },
    ],
  },
  {
    group: "ADMINISTRATION",
    items: [
      { value: "marketing", label: "Marketing", Icon: Megaphone },
      { value: "change-requests", label: "Change Requests", Icon: ClipboardList },
      { value: "team", label: "Team / RBAC", Icon: ShieldCheck },
      { value: "logs", label: "System Logs", Icon: Terminal },
      { value: "users", label: "User Management", Icon: KeyRound },
    ],
  },
];

export default function Dashboard() {
  const { user, loading, logout, canView, canEdit } = useAuth();
  const [, setLocation] = useLocation();
  const [activeTab, setActiveTab] = useState("dashboard");
  const expiring = useExpiringMembers(7);
  const { liveCount, resetCount } = useAttendanceNotifications();
  const expiringCount = expiring.length;

  useEffect(() => {
    if (!loading && !user) setLocation("/");
  }, [loading, user, setLocation]);

  /* Ensure activeTab is always one the user can see */
  useEffect(() => {
    if (user && !canView(activeTab as Parameters<typeof canView>[0])) {
      const first = NAV_SECTIONS.flatMap((s) => s.items).find((i) =>
        canView(i.value as Parameters<typeof canView>[0])
      );
      if (first) setActiveTab(first.value);
    }
  }, [user, activeTab, canView]);

  const handleLogout = () => {
    logout();
    setLocation("/");
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const visibleSections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => canView(item.value as Parameters<typeof canView>[0])),
  })).filter((s) => s.items.length > 0);

  const activeItem = NAV_SECTIONS.flatMap((s) => s.items).find((i) => i.value === activeTab);
  const activeReadOnly = activeTab !== "users" && !canEdit(activeTab as Parameters<typeof canEdit>[0]);

  const roleLabel = ROLE_LABELS[user.role as RoleName] ?? user.role;
  const roleColor = ROLE_COLORS[user.role as RoleName] ?? "text-primary";
  const roleBadge = ROLE_BADGE_COLORS[user.role as RoleName] ?? "bg-primary/10 text-primary border-primary/20";

  return (
    <div className="flex h-screen w-full bg-background overflow-hidden font-sans text-foreground">
      {/* Sidebar */}
      <div className="w-60 border-r border-border bg-card flex flex-col z-10 flex-shrink-0">
        {/* Logo */}
        <div className="p-4 border-b border-border flex items-center justify-center">
          <img
            src="/ishield-logo.jpeg"
            alt="iSHIELD"
            className="h-12 w-12 object-contain drop-shadow-[0_0_8px_rgba(0,255,255,0.5)] rounded-sm"
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
          />
        </div>

        {/* Nav */}
        <div className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
          {visibleSections.map((section) => (
            <div key={section.group}>
              <div className="text-[10px] font-mono text-muted-foreground/40 tracking-[0.15em] uppercase px-2 mb-1">
                {section.group}
              </div>
              <div className="space-y-0.5">
                {section.items.map(({ value, label, Icon }) => {
                  const isActive = activeTab === value;
                  const readOnly = value !== "users" && !canEdit(value as Parameters<typeof canEdit>[0]);
                  return (
                    <button
                      key={value}
                      onClick={() => { setActiveTab(value); if (value === "attendance") resetCount(); }}
                      data-testid={`nav-${value}`}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-sm text-sm transition-all group ${
                        isActive
                          ? "bg-primary/10 text-primary border-l-2 border-primary"
                          : "text-muted-foreground hover:text-foreground hover:bg-white/5 border-l-2 border-transparent"
                      }`}
                    >
                      <Icon className={`h-4 w-4 flex-shrink-0 ${isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"}`} />
                      <span className={`flex-1 text-left font-mono text-xs tracking-wide truncate ${isActive ? "font-bold" : ""}`}>
                        {label}
                      </span>
                      {readOnly && !isActive && (
                        <Lock className="h-3 w-3 text-muted-foreground/40 flex-shrink-0" aria-label="View only" />
                      )}
                      {value === "members" && expiringCount > 0 && (
                        <span className="flex-shrink-0 min-w-[18px] h-[18px] px-1 rounded-sm bg-amber-400/20 border border-amber-400/40 text-amber-400 text-[10px] font-mono font-bold flex items-center justify-center">
                          {expiringCount}
                        </span>
                      )}
                      {value === "attendance" && liveCount > 0 && !isActive && (
                        <span className="flex-shrink-0 min-w-[18px] h-[18px] px-1 rounded-sm bg-primary/20 border border-primary/50 text-primary text-[10px] font-mono font-bold flex items-center justify-center animate-pulse">
                          {liveCount > 99 ? "99+" : liveCount}
                        </span>
                      )}
                      {isActive && !readOnly && expiringCount === 0 && liveCount === 0 && (
                        <ChevronRight className="h-3 w-3 text-primary/60 flex-shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* User footer */}
        <div className="p-3 border-t border-border space-y-2">
          <div className="flex items-center gap-2 px-2">
            <div className="w-7 h-7 rounded-full bg-primary/20 border border-primary/40 flex items-center justify-center flex-shrink-0">
              <span className="text-primary font-mono font-bold text-[10px] uppercase">
                {user.name.charAt(0)}
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-mono text-foreground font-bold truncate">{user.name}</div>
              <span className={`font-mono text-[9px] px-1.5 py-0.5 rounded-sm border ${roleBadge}`}>
                {roleLabel}
              </span>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="w-full justify-start text-muted-foreground hover:text-destructive hover:border-destructive hover:bg-destructive/10 font-mono text-[10px] tracking-wider rounded-none border-border"
            onClick={handleLogout}
            data-testid="button-logout"
          >
            <LogOut className="mr-2 h-3 w-3" />
            TERMINATE SESSION
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto bg-background/50 relative">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-primary/5 via-background to-background pointer-events-none" />

        {/* Top bar */}
        <div className="sticky top-0 z-20 border-b border-border bg-card/80 backdrop-blur-sm px-8 py-3 flex items-center gap-3">
          {activeItem && <activeItem.Icon className="h-4 w-4 text-primary" />}
          <span className="font-mono text-xs text-muted-foreground tracking-widest uppercase">
            {activeItem?.label || "Dashboard"}
          </span>
          {activeReadOnly && (
            <span className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider text-amber-400 bg-amber-400/10 border border-amber-400/20 px-2 py-0.5 rounded-sm">
              <Lock className="h-2.5 w-2.5" /> View Only
            </span>
          )}
          <div className="ml-auto flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span className="text-[10px] font-mono text-primary/60 tracking-widest">LIVE</span>
          </div>
        </div>

        <ExpiryAlertBanner onNavigateToMembers={() => setActiveTab("members")} />

        <div className="p-8 relative z-10">
          {activeTab === "dashboard" && <OverviewTab onNavigate={setActiveTab} />}
          {activeTab === "onboarding" && <OnboardingTab />}
          {activeTab === "qr-studio" && <QrStudioTab />}
          {activeTab === "packages" && <PackagesTab />}
          {activeTab === "financials" && <FinancialsTab />}
          {activeTab === "cash-audit" && <CashAuditTab />}
          {activeTab === "forecasting" && <ForecastingTab />}
          {activeTab === "access" && <AccessControlTab />}
          {activeTab === "attendance" && <AttendanceTab />}
          {activeTab === "members" && <MembersTab />}
          {activeTab === "cards" && <CardsTab />}
          {activeTab === "marketing" && <MarketingTab />}
          {activeTab === "change-requests" && <ChangeRequestsTab />}
          {activeTab === "team" && <TeamTab />}
          {activeTab === "logs" && <LogsTab />}
          {activeTab === "users" && <UsersTab />}
        </div>
      </div>
    </div>
  );
}
