import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useAttendanceNotifications } from "@/hooks/use-attendance-notifications";
import { TabsContent } from "@/components/ui/tabs";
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
import { Button } from "@/components/ui/button";
import {
  LogOut,
  LayoutDashboard,
  UserPlus,
  QrCode,
  Package,
  Banknote,
  Wallet,
  TrendingUp,
  LockOpen,
  UserCheck,
  Users,
  Megaphone,
  ClipboardList,
  ShieldCheck,
  Terminal,
  CreditCard,
  ChevronRight,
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
    ],
  },
];

export default function Dashboard() {
  const [, setLocation] = useLocation();
  const [activeTab, setActiveTab] = useState("dashboard");
  const expiring = useExpiringMembers(7);
  const { liveCount, resetCount } = useAttendanceNotifications();
  const expiringCount = expiring.length;

  useEffect(() => {
    if (!localStorage.getItem("ishield_auth")) {
      setLocation("/");
    }
  }, [setLocation]);

  const handleLogout = () => {
    localStorage.removeItem("ishield_auth");
    setLocation("/");
  };

  const activeItem = NAV_SECTIONS.flatMap((s) => s.items).find((i) => i.value === activeTab);

  return (
    <div className="flex h-screen w-full bg-background overflow-hidden font-sans text-foreground">
      {/* Sidebar */}
      <div className="w-60 border-r border-border bg-card flex flex-col z-10 flex-shrink-0">
        {/* Logo */}
        <div className="p-4 border-b border-border flex items-center justify-center">
          <img
            src="https://lh3.googleusercontent.com/aida-public/AB6AXuALpe2Yq1UMebnposH780LpGwnfT3G7yB_VuBm1qE27MWkBOmPa4xOTc3qeCxedmkuVnedl22LLHIFB3K0Rxh_hyhsOT2OAjFexp4zWic4JE5Apl77CFvIZYVX_pbfhH_ZyXwGmktCxk8UL_FssFgXP2qN_aN6ColdAIIqB44EfFH5TwlzF5BGrxE6IdiVJqtqPlr4nKCUTOL2FkMa2tsJH4goUuc9PzDjh42fPoldP8MOFLotgJD83W0icMNJ5"
            alt="iSHIELD"
            className="h-10 drop-shadow-[0_0_8px_rgba(0,255,255,0.5)]"
            onError={(e) => {
              const el = e.currentTarget as HTMLImageElement;
              el.style.display = "none";
              const fallback = el.nextElementSibling as HTMLElement | null;
              if (fallback) fallback.style.display = "flex";
            }}
          />
          <div className="hidden items-center gap-2">
            <div className="w-6 h-6 bg-primary rounded-sm flex items-center justify-center">
              <ShieldCheck className="h-4 w-4 text-black" />
            </div>
            <span className="font-display font-bold text-primary tracking-widest text-sm">iSHIELD</span>
          </div>
        </div>

        {/* Nav */}
        <div className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
          {NAV_SECTIONS.map((section) => (
            <div key={section.group}>
              <div className="text-[10px] font-mono text-muted-foreground/40 tracking-[0.15em] uppercase px-2 mb-1">
                {section.group}
              </div>
              <div className="space-y-0.5">
                {section.items.map(({ value, label, Icon }) => {
                  const isActive = activeTab === value;
                  return (
                    <button
                      key={value}
                      onClick={() => { setActiveTab(value); if (value === "attendance") resetCount(); }}
                      data-testid={`nav-${value}`}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-sm text-sm transition-all group ${
                        isActive
                          ? "bg-primary/10 text-primary border-l-2 border-primary shadow-[inset_0_0_12px_rgba(0,255,255,0.05)]"
                          : "text-muted-foreground hover:text-foreground hover:bg-white/5 border-l-2 border-transparent"
                      }`}
                    >
                      <Icon className={`h-4 w-4 flex-shrink-0 ${isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"}`} />
                      <span className={`flex-1 text-left font-mono text-xs tracking-wide truncate ${isActive ? "font-bold" : ""}`}>
                        {label}
                      </span>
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
                      {isActive && expiringCount === 0 && liveCount === 0 && <ChevronRight className="h-3 w-3 text-primary/60 flex-shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-border space-y-2">
          <div className="flex items-center gap-2 px-2">
            <div className="w-6 h-6 rounded-full bg-primary/20 border border-primary/40 flex items-center justify-center flex-shrink-0">
              <ShieldCheck className="h-3 w-3 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-mono text-foreground font-bold truncate">Administrator</div>
              <div className="text-[10px] font-mono text-muted-foreground/60">Super Admin</div>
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
          <div className="ml-auto flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span className="text-[10px] font-mono text-primary/60 tracking-widest">LIVE</span>
          </div>
        </div>

        <ExpiryAlertBanner onNavigateToMembers={() => setActiveTab("members")} />

        <div className="p-8 relative z-10">
          {activeTab === "dashboard" && <OverviewTab />}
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
        </div>
      </div>
    </div>
  );
}
