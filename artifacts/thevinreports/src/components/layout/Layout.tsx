import { type ReactNode, useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import {
  MessageSquare, Users, Phone, Wallet, FileText, Settings,
  Shield, ArrowLeftRight, BarChart2, LogOut, Sun, Moon, Menu, X, Contact2, Car
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isTenantAdmin, roleLabel } from "@/lib/roles";

const navItems = [
  { href: "/dashboard", icon: BarChart2, label: "Dashboard", roles: ["super_admin", "admin", "agent"] },
  { href: "/leads", icon: Car, label: "Leads", roles: ["super_admin", "admin", "agent"] },
  { href: "/conversations", icon: MessageSquare, label: "Conversations", roles: ["super_admin", "admin", "agent"] },
  { href: "/contacts", icon: Contact2, label: "Contacts", roles: ["super_admin", "admin", "agent"] },
  { href: "/transfers", icon: ArrowLeftRight, label: "Transfers", roles: ["super_admin", "admin", "agent"] },
  { href: "/wallets", icon: Wallet, label: "Wallets", roles: ["super_admin", "admin", "agent"] },
  { href: "/users", icon: Users, label: "Users", roles: ["super_admin", "admin"] },
  { href: "/phones", icon: Phone, label: "Phone Numbers", roles: ["super_admin", "admin"] },
  { href: "/blocked", icon: Shield, label: "Blocked", roles: ["super_admin"] },
  { href: "/logs", icon: FileText, label: "Activity Logs", roles: ["super_admin", "admin"] },
  { href: "/settings", icon: Settings, label: "Settings", roles: ["super_admin", "admin", "agent"] },
];

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [location] = useLocation();
  const [collapsed, setCollapsed] = useState(false);

  const visibleNav = navItems.filter(item =>
    user ? item.roles.includes(user.role) : false
  );

  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      {/* Sidebar */}
      <aside className={cn(
        "flex flex-col border-r border-border bg-sidebar transition-all duration-200",
        collapsed ? "w-14" : "w-56"
      )}>
        {/* Logo */}
        <div className="flex items-center gap-2 px-3 py-4 border-b border-border">
          <div className="flex-shrink-0 w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
            <MessageSquare className="w-4 h-4 text-primary-foreground" />
          </div>
          {!collapsed && (
            <span className="font-bold text-sm text-sidebar-foreground truncate">Vinpaper</span>
          )}
          <Button
            variant="ghost" size="icon"
            className="ml-auto h-7 w-7 text-sidebar-foreground"
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <Menu className="w-4 h-4" /> : <X className="w-4 h-4" />}
          </Button>
        </div>

        {/* Nav */}
        <nav className="flex-1 py-2 overflow-y-auto">
          {visibleNav.map(item => {
            const isActive = location === item.href || location.startsWith(item.href + "/");
            return (
              <Link key={item.href} href={item.href}>
                <a className={cn(
                  "flex items-center gap-3 px-3 py-2 mx-1 my-0.5 rounded-md text-sm transition-colors",
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}>
                  <item.icon className="w-4 h-4 flex-shrink-0" />
                  {!collapsed && (
                    <span>
                      {item.href === "/users" && isTenantAdmin(user?.role) ? "Agents" : item.label}
                    </span>
                  )}
                </a>
              </Link>
            );
          })}
        </nav>

        {/* User section */}
        <div className="border-t border-border p-2">
          {!collapsed && user && (
            <div className="px-2 py-1 mb-1">
              <p className="text-xs font-medium text-sidebar-foreground truncate">
                {user.name || user.username}
              </p>
              <p className="text-xs text-muted-foreground">{roleLabel(user.role)}</p>
            </div>
          )}
          <div className="flex items-center gap-1">
            <Button
              variant="ghost" size="icon"
              className="h-8 w-8 text-sidebar-foreground"
              onClick={toggleTheme}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </Button>
            <Button
              variant="ghost" size="icon"
              className="h-8 w-8 text-sidebar-foreground"
              onClick={logout}
              title="Logout"
            >
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-hidden">
        {children}
      </main>
    </div>
  );
}
