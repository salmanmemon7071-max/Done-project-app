import { useState } from "react";
import { useGetTelnyxSettings, useSaveTelnyxSettings, useChangePassword, getGetTelnyxSettingsQueryKey, useGetBillingMode, useSaveBillingMode, getGetBillingModeQueryKey } from "@workspace/api-client-react";
import { useAuth } from "@/contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useTheme } from "@/contexts/ThemeContext";
import { Key, Eye, EyeOff, Moon, Sun, Download, DollarSign } from "lucide-react";

export default function SettingsPage() {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: telnyxSettings } = useGetTelnyxSettings({
    query: { enabled: user?.role === "admin", queryKey: getGetTelnyxSettingsQueryKey() },
  });
  const saveTelnyx = useSaveTelnyxSettings();
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);

  const { data: billing } = useGetBillingMode({
    query: { enabled: user?.role === "admin", queryKey: getGetBillingModeQueryKey() },
  });
  const saveBilling = useSaveBillingMode();
  const profitOn = billing?.mode !== "cost";

  function handleToggleBilling(checked: boolean) {
    const mode = checked ? "profit" : "cost";
    saveBilling.mutate(
      { data: { mode } },
      {
        onSuccess: () => {
          toast({ title: "Saved", description: checked ? "Profit rate on — aapka rate katega" : "Profit off — sirf Telnyx ka asli cost katega" });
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
      { onSuccess: () => { setApiKey(""); toast({ title: "Success", description: "Telnyx API key saved" }); queryClient.invalidateQueries(); } },
    );
  }

  function handleChangePassword() {
    if (!currentPassword || !newPassword) { toast({ title: "Error", description: "All fields required", variant: "destructive" }); return; }
    if (newPassword !== confirmPassword) { toast({ title: "Error", description: "Passwords don't match", variant: "destructive" }); return; }
    changePassword.mutate(
      { data: { currentPassword, newPassword } },
      {
        onSuccess: () => { setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); toast({ title: "Password changed" }); },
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

        {user?.role === "admin" && (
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
                <Key className="w-4 h-4" /> Save API Key
              </Button>
            </CardContent>
          </Card>
        )}

        {user?.role === "admin" && (
          <Card className="bg-card border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Billing Mode</CardTitle>
              <CardDescription className="text-xs">Control what agents are charged for each SMS/MMS</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between p-3 rounded-lg bg-background border border-border">
                <div className="flex items-start gap-2.5">
                  <DollarSign className="w-4 h-4 mt-0.5 text-muted-foreground" />
                  <div>
                    <p className="text-sm font-medium">Profit rate {profitOn ? "ON" : "OFF"}</p>
                    <p className="text-xs text-muted-foreground">
                      {profitOn
                        ? "Agents se aapka rate katega (profit ke saath)"
                        : "Agents se sirf Telnyx ka asli cost katega (bina profit)"}
                    </p>
                  </div>
                </div>
                <Switch checked={profitOn} onCheckedChange={handleToggleBilling} disabled={saveBilling.isPending} />
              </div>
              {billing && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-3 rounded-lg bg-background border border-border space-y-1">
                    <p className="font-medium flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${profitOn ? "bg-green-500" : "bg-muted-foreground/40"}`} />
                      ON — Aapka rate
                    </p>
                    <p className="text-muted-foreground">SMS: ${billing.smsRate}/part</p>
                    <p className="text-muted-foreground">MMS: ${billing.mmsRate}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-background border border-border space-y-1">
                    <p className="font-medium flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${!profitOn ? "bg-green-500" : "bg-muted-foreground/40"}`} />
                      OFF — Telnyx cost
                    </p>
                    <p className="text-muted-foreground">SMS: ${billing.smsCost}/part</p>
                    <p className="text-muted-foreground">MMS: ${billing.mmsCost}</p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {user?.role === "admin" && (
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
