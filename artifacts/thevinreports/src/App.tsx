import { Switch, Route, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import Layout from "@/components/layout/Layout";
import NotFound from "@/pages/not-found";
import LoginPage from "@/pages/login";
import DashboardPage from "@/pages/dashboard";
import ConversationsPage from "@/pages/conversations";
import ContactsPage from "@/pages/contacts";
import PhonesPage from "@/pages/phones";
import UsersPage from "@/pages/users";
import WalletsPage from "@/pages/wallets";
import LogsPage from "@/pages/logs";
import SettingsPage from "@/pages/settings";
import BlockedPage from "@/pages/blocked";
import TransfersPage from "@/pages/transfers";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30000 } },
});

function ProtectedRoute({ component: Component, adminOnly }: { component: React.ComponentType; adminOnly?: boolean }) {
  const { user, isLoading } = useAuth();
  if (isLoading) return (
    <div className="flex h-screen items-center justify-center bg-background">
      <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (!user) return <Redirect to="/login" />;
  if (adminOnly && user.role !== "admin") return (
    <Layout>
      <div className="flex items-center justify-center h-full text-muted-foreground">
        <p>Access denied. Admin privileges required.</p>
      </div>
    </Layout>
  );
  return <Layout><Component /></Layout>;
}

function PublicRoute({ component: Component }: { component: React.ComponentType }) {
  const { user, isLoading } = useAuth();
  if (isLoading) return (
    <div className="flex h-screen items-center justify-center bg-background">
      <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (user) return <Redirect to="/conversations" />;
  return <Component />;
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={() => <PublicRoute component={LoginPage} />} />
      <Route path="/dashboard" component={() => <ProtectedRoute component={DashboardPage} />} />
      <Route path="/conversations" component={() => <ProtectedRoute component={ConversationsPage} />} />
      <Route path="/contacts" component={() => <ProtectedRoute component={ContactsPage} />} />
      <Route path="/phones" component={() => <ProtectedRoute component={PhonesPage} adminOnly />} />
      <Route path="/users" component={() => <ProtectedRoute component={UsersPage} adminOnly />} />
      <Route path="/wallets" component={() => <ProtectedRoute component={WalletsPage} />} />
      <Route path="/logs" component={() => <ProtectedRoute component={LogsPage} adminOnly />} />
      <Route path="/settings" component={() => <ProtectedRoute component={SettingsPage} />} />
      <Route path="/blocked" component={() => <ProtectedRoute component={BlockedPage} adminOnly />} />
      <Route path="/transfers" component={() => <ProtectedRoute component={TransfersPage} />} />
      <Route path="/" component={() => <Redirect to="/conversations" />} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <TooltipProvider>
            <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
              <Router />
            </WouterRouter>
            <Toaster />
          </TooltipProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
