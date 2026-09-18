import { Switch, Route, Redirect, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/auth-context";
import NotFound from "@/pages/not-found";
import Login from "@/pages/login";
import Dashboard from "@/pages/dashboard";
import JoinPage from "@/pages/join";
import RenewPage from "@/pages/renew";
import StaffControl from "@/pages/staff-control";
import LocalSyncPage from "@/pages/local-sync";
import TransactionsPage from "@/pages/transactions";
import ThemeToggle from "@/components/theme-toggle";
import { ThemeProvider } from "@/contexts/theme-context";
import { useAuth } from "@/contexts/auth-context";
import { isLocalSyncRole } from "@/lib/permissions";
import { Loader2 } from "lucide-react";
import { useTheme } from "@/contexts/theme-context";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Dashboard summaries and member lists do not need a network request
      // every time a tab remounts or the browser regains focus. Mutations and
      // explicit refetches still invalidate this window immediately.
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});
function RouteLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );
}

function DashboardRoute() {
  const { user, loading } = useAuth();
  if (loading) return <RouteLoading />;
  if (!user) return <Redirect to="/" />;
  return <Dashboard />;
}

function LocalSyncRoute() {
  const { user, loading } = useAuth();
  if (loading) return <RouteLoading />;
  if (!user) return <Redirect to="/" />;
  if (!isLocalSyncRole(user.role)) return <Redirect to="/dashboard" />;
  return <LocalSyncPage />;
}

function TransactionsRoute() {
  const { user, loading } = useAuth();
  if (loading) return <RouteLoading />;
  if (!user) return <Redirect to="/" />;
  return <TransactionsPage />;
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Login} />
      <Route path="/dashboard" component={DashboardRoute} />
      <Route path="/local-sync" component={LocalSyncRoute} />
      <Route path="/transactions" component={TransactionsRoute} />
      <Route path="/join" component={JoinPage} />
      <Route path="/renew" component={RenewPage} />
      <Route path="/control" component={StaffControl} />
      <Route component={NotFound} />
    </Switch>
  );
}

function AppContent() {
  const { theme } = useTheme();

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
          <Toaster />
          <SonnerToaster position="bottom-right" theme={theme} richColors closeButton />
          <div className="fixed right-4 top-4 z-[100]">
            <ThemeToggle />
          </div>
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}

export default App;
