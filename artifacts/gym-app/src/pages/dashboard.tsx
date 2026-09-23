import { useEffect, useState, Component, type ReactNode, type ErrorInfo } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/auth-context";
import { useAttendanceNotifications } from "@/hooks/use-attendance-notifications";
import ExpiryAlertBanner, { useExpiringMembers } from "@/components/dashboard/expiry-alert-banner";
import DuplicateSubscriptionAlertBanner from "@/components/dashboard/duplicate-subscription-alert-banner";
import { DeffizzyLogo } from "@/components/deffizzy-logo";
import OverviewTab from "@/components/dashboard/overview-tab";
import MembersTab from "@/components/dashboard/members-tab";
import AttendanceTab from "@/components/dashboard/attendance-tab";
import AccessControlTab from "@/components/dashboard/access-control-tab";
import FaceTab from "@/components/dashboard/face-tab";
import FingerprintTab from "@/components/dashboard/fingerprint-tab";
import OnboardingTab from "@/components/dashboard/onboarding-tab";
import QrStudioTab from "@/components/dashboard/qr-studio-tab";
import PackagesTab from "@/components/dashboard/packages-tab";
import FinancialsTab from "@/components/dashboard/financials-tab";
import CashAuditTab from "@/components/dashboard/cash-audit-tab";
import ForecastingTab from "@/components/dashboard/forecasting-tab";
import MarketingTab from "@/components/dashboard/marketing-tab";
import GroupLinkerTab from "@/components/dashboard/group-linker-tab";
import PaystackPosTab from "@/components/dashboard/paystack-pos-tab";

/* ── Tab error boundary — prevents a crash in one tab from blanking the whole page ── */
interface TabErrorBoundaryState { hasError: boolean; error: string }
class TabErrorBoundary extends Component<{ children: ReactNode; tabName: string }, TabErrorBoundaryState> {
  constructor(props: { children: ReactNode; tabName: string }) {
    super(props);
    this.state = { hasError: false, error: "" };
  }
  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return { hasError: true, error: error?.message ?? String(error) };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[TabErrorBoundary] ${this.props.tabName} crashed:`, error, info.componentStack);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-64 gap-4 p-8">
          <div className="border border-destructive/40 bg-destructive/10 rounded-sm p-6 max-w-lg w-full space-y-3">
            <div className="font-mono text-xs uppercase tracking-wider text-destructive">Tab render error — {this.props.tabName}</div>
            <div className="font-mono text-xs text-muted-foreground break-all">{this.state.error}</div>
            <button
              onClick={() => this.setState({ hasError: false, error: "" })}
              className="font-mono text-xs border border-border px-3 py-1.5 rounded-sm hover:border-primary/40 hover:text-primary transition-colors"
            >
              Retry
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
import ChangeRequestsTab from "@/components/dashboard/change-requests-tab";
import TeamTab from "@/components/dashboard/team-tab";
import LogsTab from "@/components/dashboard/logs-tab";
import UsersTab from "@/components/dashboard/users-tab";
import ExpensesTab from "@/components/dashboard/expenses-tab";
import LocalSyncPage from "@/pages/local-sync";
import { ROLE_LABELS, ROLE_COLORS, ROLE_BADGE_COLORS, isFrontDeskRole, isLocalSyncRole, type RoleName } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import {
  LogOut, LayoutDashboard, UserPlus, QrCode, Package, Banknote, Wallet,
  TrendingUp, LockOpen, UserCheck, Users, Megaphone, ClipboardList,
  ShieldCheck, Terminal, Camera, ChevronRight, KeyRound, Loader2,
  Lock, Menu, X, PanelLeftClose, PanelLeftOpen, Receipt, Link2, CreditCard,
  Fingerprint,
} from "lucide-react";

const NAV_SECTIONS = [
  {
    group: "OPERATIONS",
    items: [
      { value: "dashboard", label: "Dashboard", Icon: LayoutDashboard },
      { value: "onboarding", label: "Onboarding", Icon: UserPlus },
      { value: "qr-studio", label: "QR Studio", Icon: QrCode },
      { value: "packages", label: "Package Studio", Icon: Package },
      { value: "group-linker", label: "Group Linker", Icon: Link2 },
    ],
  },
  {
    group: "FINANCE",
    items: [
      { value: "financials", label: "Financials & Ledger", Icon: Banknote },
      { value: "cash-audit", label: "Cash Audit", Icon: Wallet },
      { value: "forecasting", label: "Revenue Forecasting", Icon: TrendingUp },
      { value: "expenses", label: "Expenses", Icon: Receipt },
      { value: "paystack-pos", label: "Quick Sale", Icon: CreditCard },
    ],
  },
  {
    group: "ACCESS & MEMBERS",
    items: [
      { value: "access", label: "Access Control", Icon: LockOpen },
      { value: "attendance", label: "Attendance", Icon: UserCheck },
      { value: "members", label: "Member Management", Icon: Users },
      { value: "cards", label: "Face ID", Icon: Camera },
      { value: "fingerprints", label: "Fingerprint", Icon: Fingerprint },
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
  const [qrStudioVisited, setQrStudioVisited] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const expiring = useExpiringMembers(7);
  const { liveCount, resetCount } = useAttendanceNotifications();
  const expiringCount = expiring.length;

  useEffect(() => {
    if (!loading && !user) setLocation("/");
  }, [loading, user, setLocation]);

  useEffect(() => {
    if (user && !canView(activeTab as Parameters<typeof canView>[0])) {
      const first = NAV_SECTIONS.flatMap((s) => s.items).find((i) =>
        canView(i.value as Parameters<typeof canView>[0])
      );
      if (first) setActiveTab(first.value);
    }
  }, [user, activeTab, canView]);

  useEffect(() => {
    if (activeTab === "qr-studio") setQrStudioVisited(true);
  }, [activeTab]);

  const handleLogout = () => {
    logout();
    setLocation("/");
  };

  const navigate = (value: string) => {
    setActiveTab(value);
    if (value === "attendance") resetCount();
    setSidebarOpen(false);
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const roleLabel = ROLE_LABELS[user.role as RoleName] ?? user.role;
  const roleBadge = ROLE_BADGE_COLORS[user.role as RoleName] ?? "bg-primary/10 text-primary border-primary/20";
  const localSyncUser = isLocalSyncRole(user.role);
  const frontDeskUser = isFrontDeskRole(user.role);
  const tabLabel = (value: string, label: string) =>
    value === "access" && localSyncUser ? "Local member sync" : label;

  const visibleSections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items
      .filter((item) => canView(item.value as Parameters<typeof canView>[0]))
      .map((item) => ({ ...item, label: tabLabel(item.value, item.label) })),
  })).filter((s) => s.items.length > 0);

  const activeItem = visibleSections.flatMap((s) => s.items).find((i) => i.value === activeTab);
  const activeReadOnly = activeTab !== "users" && !(activeTab === "access" && localSyncUser) && !canEdit(activeTab as Parameters<typeof canEdit>[0]);

  return (
    <div className="flex h-screen w-full bg-background overflow-hidden font-sans text-foreground">

      {/* Mobile overlay backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* ── SIDEBAR ── */}
      <aside
        className={[
          "fixed md:relative inset-y-0 left-0 z-50 md:z-10",
          "flex flex-col h-full flex-shrink-0",
          "bg-black border-r border-border",
          "transition-[width,transform] duration-300 ease-in-out",
          sidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
          sidebarCollapsed ? "md:w-14" : "w-60",
        ].join(" ")}
      >
        {/* Logo + collapse toggle */}
        <div
          className={`border-b border-border flex items-center flex-shrink-0 ${sidebarCollapsed ? "justify-center p-3" : "px-4 py-3 gap-2"}`}
          style={{ borderBottomColor: "rgba(245,158,11,0.15)" }}
        >
          <DeffizzyLogo size="sm" className="flex-shrink-0" />
          {!sidebarCollapsed && (
            <span
              className="text-xs font-mono font-black text-primary tracking-widest truncate"
              style={{ textShadow: "0 0 12px rgba(245,158,11,0.5)" }}
            >
              DEFFIZZY
            </span>
          )}
          {/* Collapse toggle — desktop only */}
          <button
            className="hidden md:flex ml-auto items-center justify-center h-6 w-6 rounded-sm text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors flex-shrink-0"
            onClick={() => setSidebarCollapsed((c) => !c)}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed
              ? <PanelLeftOpen className="h-3.5 w-3.5" />
              : <PanelLeftClose className="h-3.5 w-3.5" />}
          </button>
          {/* Mobile close button */}
          <button
            className="md:hidden ml-auto flex items-center justify-center h-6 w-6 rounded-sm text-muted-foreground hover:text-foreground hover:bg-white/10 transition-colors"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Nav — scrollable middle */}
        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4 min-h-0">
          {visibleSections.map((section) => (
            <div key={section.group}>
              {!sidebarCollapsed && (
                <div className="text-[9px] font-mono font-bold text-muted-foreground/35 tracking-[0.20em] uppercase px-2 mb-1.5">
                  {section.group}
                </div>
              )}
              <div className="space-y-0.5">
                {section.items.map(({ value, label, Icon }) => {
                  const isActive = activeTab === value;
                  const readOnly = value !== "users" && !canEdit(value as Parameters<typeof canEdit>[0]);
                  return (
                    <button
                      key={value}
                      onClick={() => navigate(value)}
                      data-testid={`nav-${value}`}
                      title={sidebarCollapsed ? label : undefined}
                      className={[
                        "w-full flex items-center text-sm transition-all group",
                        sidebarCollapsed ? "justify-center px-0 py-2.5 rounded-sm" : "gap-2.5 px-2.5 py-2 rounded-sm",
                        isActive
                          ? "bg-primary text-black font-bold"
                          : "text-muted-foreground hover:text-foreground hover:bg-white/5",
                      ].join(" ")}
                      style={isActive ? { boxShadow: "0 0 12px rgba(245,158,11,0.35)" } : undefined}
                    >
                      <Icon className={`h-4 w-4 flex-shrink-0 ${isActive ? "text-black" : "text-muted-foreground group-hover:text-foreground"}`} />
                      {!sidebarCollapsed && (
                        <>
                          <span className={`flex-1 text-left font-mono text-xs tracking-wide truncate ${isActive ? "font-black text-black" : ""}`}>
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
                            <ChevronRight className="h-3 w-3 text-black/50 flex-shrink-0" />
                          )}
                        </>
                      )}
                      {/* Collapsed: badge dots */}
                      {sidebarCollapsed && value === "members" && expiringCount > 0 && (
                        <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* ── User footer ── */}
        <div className="flex-shrink-0 p-3 border-t border-border space-y-2" style={{ borderTopColor: "rgba(245,158,11,0.12)" }}>
          {sidebarCollapsed ? (
            <div className="flex flex-col items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-primary/20 border border-primary/40 flex items-center justify-center">
                <span className="text-primary font-mono font-bold text-[10px] uppercase">
                  {user.name.charAt(0)}
                </span>
              </div>
              <button
                onClick={handleLogout}
                title="Sign out"
                className="flex items-center justify-center w-7 h-7 rounded-sm text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <>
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
            </>
          )}
        </div>
      </aside>

      {/* ── MAIN CONTENT ── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Sticky top bar — thick yellow bottom border */}
        <header
          className="sticky top-0 z-20 flex-shrink-0 bg-black/90 backdrop-blur-sm px-4 md:px-6 py-3 flex items-center gap-3"
          style={{ borderBottom: "2px solid rgba(245,158,11,0.40)" }}
        >
          {/* Hamburger — mobile only */}
          <button
            className="md:hidden flex items-center justify-center h-8 w-8 rounded-sm text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors flex-shrink-0"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          {activeItem && <activeItem.Icon className="h-4 w-4 text-primary flex-shrink-0" />}
          <span className="font-mono text-xs text-muted-foreground tracking-widest uppercase truncate">
            {activeItem?.label || "Dashboard"}
          </span>
          {activeReadOnly && (
            <span className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider text-amber-400 bg-amber-400/10 border border-amber-400/20 px-2 py-0.5 rounded-sm flex-shrink-0">
              <Lock className="h-2.5 w-2.5" /> View Only
            </span>
          )}
          <div className="ml-auto flex items-center gap-2 flex-shrink-0">
            {/* Pulsing LIVE dot — yellow */}
            <div
              className="w-2 h-2 rounded-full bg-primary animate-pulse"
              style={{ boxShadow: "0 0 6px rgba(245,158,11,0.8)" }}
            />
            <span className="text-[10px] font-mono text-primary/70 tracking-widest hidden sm:inline">LIVE</span>
          </div>
        </header>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto bg-black relative">
          {/* Subtle amber radial glow at top-right */}
          <div
            className="absolute top-0 right-0 w-[600px] h-[400px] pointer-events-none"
            style={{ background: "radial-gradient(ellipse at top right, rgba(245,158,11,0.04) 0%, transparent 70%)" }}
          />

          <DuplicateSubscriptionAlertBanner />
          <ExpiryAlertBanner onNavigateToMembers={() => setActiveTab("members")} />

          <div className="p-4 md:p-6 lg:p-8 relative z-10">
            {activeTab === "dashboard" && <OverviewTab onNavigate={setActiveTab} />}
            {activeTab === "onboarding" && <OnboardingTab />}
            {(qrStudioVisited || activeTab === "qr-studio") && (
              <div className={activeTab === "qr-studio" ? undefined : "hidden"}>
                <QrStudioTab isActive={activeTab === "qr-studio"} />
              </div>
            )}
            {activeTab === "packages" && <PackagesTab />}
            {activeTab === "financials" && <FinancialsTab />}
            {activeTab === "cash-audit" && <CashAuditTab />}
            {activeTab === "forecasting" && <ForecastingTab />}
            {activeTab === "access" && (localSyncUser ? <LocalSyncPage /> : <AccessControlTab />)}
            {activeTab === "attendance" && <AttendanceTab />}
            {activeTab === "members" && <MembersTab readOnly={frontDeskUser} phoneOnlyEdit={frontDeskUser} />}
            {activeTab === "cards" && <FaceTab />}
            {activeTab === "fingerprints" && <FingerprintTab />}
            {activeTab === "marketing" && <TabErrorBoundary tabName="Marketing"><MarketingTab /></TabErrorBoundary>}
            {activeTab === "change-requests" && <ChangeRequestsTab />}
            {activeTab === "team" && <TeamTab />}
            {activeTab === "logs" && <LogsTab />}
            {activeTab === "users" && <UsersTab />}
            {activeTab === "expenses" && <ExpensesTab />}
            {activeTab === "group-linker" && <GroupLinkerTab />}
            {activeTab === "paystack-pos" && <PaystackPosTab />}
          </div>
        </div>
      </div>
    </div>
  );
}
