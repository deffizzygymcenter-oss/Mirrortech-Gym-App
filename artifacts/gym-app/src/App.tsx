import { Switch, Route, Router as WouterRouter } from "wouter";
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

const queryClient = new QueryClient();
const localSyncMode = import.meta.env.VITE_LOCAL_SYNC_MODE === "true";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Login} />
      <Route path="/dashboard" component={localSyncMode ? LocalSyncPage : Dashboard} />
      <Route path="/local-sync" component={LocalSyncPage} />
      <Route path="/join" component={JoinPage} />
      <Route path="/renew" component={RenewPage} />
      <Route path="/control" component={StaffControl} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
          <Toaster />
          <SonnerToaster position="bottom-right" theme="dark" richColors closeButton />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
