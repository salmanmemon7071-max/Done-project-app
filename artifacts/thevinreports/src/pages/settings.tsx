import { useState } from "react";
import { useGetTelnyxSettings, useSaveTelnyxSettings, useChangePassword, getGetTelnyxSettingsQueryKey, useGetBillingMode, useSaveBillingMode, getGetBillingModeQueryKey } from "@workspace/api-client-react";
import { useAuth } from "@/contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useTheme } from "@/contexts/ThemeContext";
import { safeStorage } from "@/lib/safeStorage";
import { Key, Eye, EyeOff, Moon, Sun, Download, Check } from "lucide-react";
import { isManager, isSuperAdmin } from "@/lib/roles";

export default function SettingsPage() {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: telnyxSettings } = useGetTelnyxSettings({
    query: { enabled: isSuperAdmin(user?.role), queryKey: getGetTelnyxSettingsQueryKey() },
  });
  const saveTelnyx = useSaveTelnyxSettings();
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);

  const { data: billing } = useGetBillingMode({
    query: { enabled: isSuperAdmin(user?.role), queryKey: getGetBillingModeQueryKey() },
  });
  const saveBilling = useSaveBillingMode();
  const currentMode = billing?.mode ?? "high";

  function handleSetMode(mode: "high" | "low" | "cost") {
    saveBilling.mutate(
      { data: { mode } },
      {
        onSuccess: () => {
          toast({ title: "Saved" });
          queryClient.invalidateQueries({ queryKey: getGetBillingModeQueryKey() });
        },
        onError: () => toast({ title: "Error", description: "Billing mode save nahi hua", variant: "destructive" }),
      },
    );
  }

  const changePassword = useChangePassword();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  function handleSaveTelnyx() {
    if (!apiKey.trim()) { toast({ title: "Error", description: "API key required", variant: "destructive" }); return; }
    saveTelnyx.mutate(
      { data: { apiKey: apiKey.trim() } },
      {
        onSuccess: (settings) => {
          setApiKey("");
          // Update the visible status immediately; the refetch below keeps it
          // in sync with the server even if the browser reuses a cached GET.
          queryClient.setQueryData(
            getGetTelnyxSettingsQueryKey(),
            (current: { hasApiKey: boolean; webhookUrl?: string | null } | undefined) => ({
              hasApiKey: true,
              webhookUrl: settings?.webhookUrl ?? current?.webhookUrl ?? null,
            }),
          );
          toast({ title: "Success", description: "Telnyx API key saved" });
          queryClient.invalidateQueries({ queryKey: getGetTelnyxSettingsQueryKey() });
        },
        onError: (error) => {
          const message = (error as { data?: { error?: string } })?.data?.error
            || (error instanceof Error ? error.message : "API key save nahi hui");
          toast({ title: "Save failed", description: message, variant: "destructive" });
        },
      },
    );
  }

  function handleChangePassword() {
    if (!currentPassword || !newPassword) { toast({ title: "Error", description: "All fields required", variant: "destructive" }); return; }
    if (newPassword !== confirmPassword) { toast({ title: "Error", description: "Passwords don't match", variant: "destructive" }); return; }
    changePassword.mutate(
      { data: { currentPassword, newPassword } },
      {
        onSuccess: (res) => {
          setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
          if (res?.token) safeStorage.setItem("auth_token", res.token);
          toast({ title: "Password changed" });
        },
        onError: () => toast({ title: "Error", description: "Current password incorrect", variant: "destructive" }),
      },
    );
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-2xl mx-auto space-y-6">
        <div>
          <h1 className="text-lg font-bold">Settings</h1>
          <p className="text-xs text-muted-foreground">Manage your account and application settings</p>
        </div>

        <Card className="bg-card border-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Appearance</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Theme</p>
                <p className="text-xs text-muted-foreground">Current: {theme === "dark" ? "Dark" : "Light"} mode</p>
              </div>
              <Button variant="outline" size="sm" onClick={toggleTheme} className="gap-2">
                {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                Switch to {theme === "dark" ? "Light" : "Dark"}
              </Button>
            </div>
          </CardContent>
        </Card>

        {isSuperAdmin(user?.role) && (
          <Card className="bg-card border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Telnyx Integration</CardTitle>
              <CardDescription className="text-xs">Connect your Telnyx account for SMS sending</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between p-3 rounded-lg bg-background border border-border">
                <span className="text-sm">API Key Status</span>
                <Badge variant={telnyxSettings?.hasApiKey ? "default" : "secondary"}>
                  {telnyxSettings?.hasApiKey ? "Configured" : "Not Set"}
                </Badge>
              </div>
              {telnyxSettings?.webhookUrl && (
                <div className="space-y-1">
                  <Label className="text-xs">Webhook URL (set this in Telnyx dashboard)</Label>
                  <p className="text-xs font-mono bg-background border border-border rounded-md px-3 py-2 text-muted-foreground break-all">
                    {telnyxSettings.webhookUrl}
                  </p>
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Telnyx API Key</Label>
                <div className="relative">
                  <Input
                    type={showApiKey ? "text" : "password"}
                    placeholder="KEY01..."
                    value={apiKey}
                    onChange={e => setApiKey(e.target.value)}
                    className="pr-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-0 top-0 h-full w-10"
                    onClick={() => setShowApiKey(!showApiKey)}
                  >
                    {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </Button>
                </div>
              </div>
              <Button onClick={handleSaveTelnyx} disabled={saveTelnyx.isPending} className="gap-2">
                <Key className="w-4 h-4" /> {saveTelnyx.isPending ? "Saving..." : "Save API Key"}
              </Button>
            </CardContent>
          </Card>
        )}

        {isSuperAdmin(user?.role) && (
          <Card className="bg-card border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Billing Rates</CardTitle>
              <CardDescription className="text-xs">Only Super Admin can change billing rates/mode.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {([
                { mode: "high" as const, label: "Diller On" },
                { mode: "low" as const, label: "Diller Auto" },
                { mode: "cost" as const, label: "Diller List" },
              ]).map(({ mode, label }) => {
                const active = currentMode === mode;
                return (
                  <Button
                    key={mode}
                    variant={active ? "default" : "outline"}
                    className="w-full justify-between"
                    disabled={saveBilling.isPending}
                    onClick={() => handleSetMode(mode)}
                  >
                    <span>{label}</span>
                    {active && <Check className="w-4 h-4" />}
                  </Button>
                );
              })}
            </CardContent>
          </Card>
        )}

        {isManager(user?.role) && (
          <Card className="bg-card border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Data Export</CardTitle>
              <CardDescription className="text-xs">Download data as CSV files</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex gap-2 flex-wrap">
                {[
                  { label: "Contacts", path: "/api/export/contacts" },
                  { label: "Messages", path: "/api/export/messages" },
                  { label: "Wallet Transactions", path: "/api/export/wallet-transactions" },
                ].map(({ label, path }) => (
                  <a
                    key={path}
                    href={path}
                    download
                    className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border border-border bg-background hover:bg-accent transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {label}
                  </a>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        <Card className="bg-card border-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Change Password</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div><Label>Current Password</Label><Input type="password" placeholder="••••••••" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} className="mt-1" /></div>
            <div><Label>New Password</Label><Input type="password" placeholder="••••••••" value={newPassword} onChange={e => setNewPassword(e.target.value)} className="mt-1" /></div>
            <div><Label>Confirm New Password</Label><Input type="password" placeholder="••••••••" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} className="mt-1" /></div>
            <Button onClick={handleChangePassword} disabled={changePassword.isPending}>Update Password</Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
