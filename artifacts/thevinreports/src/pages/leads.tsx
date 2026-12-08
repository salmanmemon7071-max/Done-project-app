import { useState } from "react";
import {
  useListLeads, useGetLeadStats, useClaimLead, useCreateConversation,
  useGetLeadScraperSettings, useSaveLeadScraperSettings, useRunLeadScraper,
  useDeleteLead, getListLeadsQueryKey, getGetLeadStatsQueryKey,
  getListContactsQueryKey, getListConversationsQueryKey,
  getGetLeadScraperSettingsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { isSuperAdmin } from "@/lib/roles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import {
  Car, Search, MapPin, Phone, ExternalLink, MessageSquare, Settings2,
  RefreshCw, Trash2, UserCheck, Loader2,
} from "lucide-react";

type LeadView = "available" | "claimed" | "all";

interface LeadItem {
  id: number;
  source: string;
  sourceUrl: string;
  phone: string;
  carName: string;
  price?: number | null;
  priceFormatted?: string | null;
  location?: string | null;
  imageUrl?: string | null;
  sellerType?: string | null;
  status: "available" | "claimed";
  claimedByAgentId?: number | null;
  claimedByAgent?: { id: number; username: string; name?: string | null } | null;
  claimedAt?: string | null;
  contactId?: number | null;
  createdAt: string;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong";
}

function timeAgo(value: string) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function LeadsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const superAdmin = isSuperAdmin(user?.role);
  const agent = user?.role === "agent";

  const [view, setView] = useState<LeadView>("available");
  const [search, setSearch] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [settingsUrl, setSettingsUrl] = useState("");
  const [settingsPages, setSettingsPages] = useState(3);
  const [settingsEnabled, setSettingsEnabled] = useState(true);

  const { data, isLoading } = useListLeads({ view, search: search || undefined });
  const { data: stats } = useGetLeadStats();
  const {
    data: scraperSettings,
    isLoading: scraperSettingsLoading,
  } = useGetLeadScraperSettings({
    query: {
      enabled: superAdmin,
      queryKey: getGetLeadScraperSettingsQueryKey(),
    },
  });

  const claimLead = useClaimLead();
  const deleteLead = useDeleteLead();
  const createConversation = useCreateConversation();
  const saveSettings = useSaveLeadScraperSettings();
  const runScraper = useRunLeadScraper();

  const leads = (data as LeadItem[] | undefined) ?? [];

  function refreshLeads() {
    queryClient.invalidateQueries({ queryKey: getListLeadsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetLeadStatsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetLeadScraperSettingsQueryKey() });
  }

  function openSettings() {
    setSettingsUrl(scraperSettings?.url ?? "");
    setSettingsPages(scraperSettings?.pages ?? 3);
    setSettingsEnabled(scraperSettings?.enabled ?? true);
    setShowSettings(true);
  }

  function handleClaim(lead: LeadItem) {
    claimLead.mutate(
      { id: lead.id },
      {
        onSuccess: (result) => {
          refreshLeads();
          queryClient.invalidateQueries({ queryKey: getListContactsQueryKey() });
          toast({
            title: result.alreadyClaimed ? "Lead already in your list" : "Lead claimed",
            description: `${lead.carName} — ${lead.phone} is now in your contacts.`,
          });
          setView("claimed");
        },
        onError: (error) => toast({
          title: "Could not claim lead",
          description: errorMessage(error),
          variant: "destructive",
        }),
      },
    );
  }

  function handleMessage(phone: string) {
    createConversation.mutate(
      { data: { contactPhone: phone } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
          setLocation("/conversations");
        },
        onError: (error) => toast({
          title: "Could not open conversation",
          description: errorMessage(error),
          variant: "destructive",
        }),
      },
    );
  }

  function handleSaveSettings() {
    saveSettings.mutate(
      { data: { url: settingsUrl, pages: settingsPages, enabled: settingsEnabled } },
      {
        onSuccess: () => {
          setShowSettings(false);
          refreshLeads();
          toast({ title: "Scraper settings saved" });
        },
        onError: (error) => toast({
          title: "Could not save settings",
          description: errorMessage(error),
          variant: "destructive",
        }),
      },
    );
  }

  function handleRunScraper() {
    runScraper.mutate(undefined, {
      onSuccess: (result) => {
        refreshLeads();
        if (result.status === "failed") {
          toast({
            title: "Scraper failed",
            description: result.error || "AutoTrader could not be read",
            variant: "destructive",
          });
          return;
        }
        toast({
          title: "Scrape complete",
          description: `${result.inserted} new leads, ${result.duplicates} duplicates, ${result.skippedNoPhone} without a public phone.`,
        });
      },
      onError: (error) => toast({
        title: "Scraper failed",
        description: errorMessage(error),
        variant: "destructive",
      }),
    });
  }

  function handleDelete(id: number) {
    if (!confirm("Delete this lead?")) return;
    deleteLead.mutate(
      { id },
      {
        onSuccess: () => {
          refreshLeads();
          toast({ title: "Lead deleted" });
        },
        onError: (error) => toast({
          title: "Could not delete lead",
          description: errorMessage(error),
          variant: "destructive",
        }),
      },
    );
  }

  const claimedLabel = superAdmin ? "All Claimed" : agent ? "My Leads" : "Team Leads";
  const lastRun = scraperSettings?.lastRun;

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2"><Car className="w-5 h-5" /> AutoTrader Leads</h1>
          <p className="text-xs text-muted-foreground">
            {stats?.available ?? 0} available · {stats?.claimed ?? 0} claimed
            {agent ? " by you" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Car, phone, location..."
              className="pl-8 h-8 w-56 text-sm"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          {superAdmin && (
            <>
              <Button size="sm" variant="outline" className="gap-1.5" onClick={openSettings}>
                <Settings2 className="w-4 h-4" /> Scraper
              </Button>
              <Button size="sm" className="gap-1.5" onClick={handleRunScraper} disabled={runScraper.isPending}>
                {runScraper.isPending
                  ? <Loader2 className="w-4 h-4 animate-spin" />
                  : <RefreshCw className="w-4 h-4" />}
                {runScraper.isPending ? "Scraping..." : "Run Now"}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="px-6 pt-3 flex items-center gap-2 border-b border-border">
        {(["available", "claimed"] as const).map(item => (
          <button
            key={item}
            onClick={() => setView(item)}
            className={`px-3 py-2 text-sm border-b-2 -mb-px transition-colors ${
              view === item
                ? "border-primary text-primary font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {item === "available" ? "Available Leads" : claimedLabel}
            <span className="ml-1.5 text-xs opacity-70">
              {item === "available" ? stats?.available ?? 0 : stats?.claimed ?? 0}
            </span>
          </button>
        ))}
        {superAdmin && lastRun && (
          <span className="ml-auto pb-2 text-xs text-muted-foreground">
            Last scrape: {lastRun.status === "success"
              ? `${lastRun.inserted} new, ${lastRun.duplicates} duplicates`
              : lastRun.status === "running" ? "running..." : "failed"}
            {" · "}{timeAgo(lastRun.startedAt)}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
            {Array(6).fill(0).map((_, i) => <Skeleton key={i} className="h-40 rounded-xl" />)}
          </div>
        ) : leads.length === 0 ? (
          <div className="text-center py-20 text-muted-foreground">
            <Car className="w-10 h-10 mx-auto mb-3 opacity-40" />
            <p className="text-sm">
              {view === "available"
                ? "No available leads right now. Super Admin can run the scraper."
                : "No claimed leads yet."}
            </p>
            {view === "available" && !agent && superAdmin && (
              <Button size="sm" className="mt-4 gap-1.5" onClick={handleRunScraper} disabled={runScraper.isPending}>
                <RefreshCw className="w-4 h-4" /> Run Scraper
              </Button>
            )}
          </div>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
            {leads.map(lead => {
              const mine = lead.claimedByAgentId === user?.id;
              return (
                <div key={lead.id} className="rounded-xl border border-border bg-card overflow-hidden flex flex-col">
                  <div className="flex gap-3 p-3">
                    <div className="w-24 h-20 rounded-lg bg-muted flex-shrink-0 overflow-hidden flex items-center justify-center">
                      {lead.imageUrl ? (
                        <img src={lead.imageUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
                      ) : (
                        <Car className="w-7 h-7 text-muted-foreground" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold leading-snug line-clamp-2">{lead.carName}</p>
                        <a href={lead.sourceUrl} target="_blank" rel="noreferrer" title="View on AutoTrader">
                          <ExternalLink className="w-3.5 h-3.5 text-muted-foreground hover:text-primary flex-shrink-0" />
                        </a>
                      </div>
                      <p className="text-sm font-bold text-primary mt-1">
                        {lead.priceFormatted || (lead.price != null ? `$${lead.price.toLocaleString()}` : "Price not listed")}
                      </p>
                      {lead.location && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                          <MapPin className="w-3 h-3" /> {lead.location}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="px-3 pb-3 mt-auto space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-muted-foreground" /> {lead.phone}
                      </span>
                      <span className="text-xs text-muted-foreground">{timeAgo(lead.createdAt)}</span>
                    </div>

                    {lead.status === "claimed" && lead.claimedByAgent && !mine && (
                      <Badge variant="secondary" className="text-xs gap-1">
                        <UserCheck className="w-3 h-3" />
                        @{lead.claimedByAgent.name || lead.claimedByAgent.username}
                      </Badge>
                    )}

                    <div className="flex items-center gap-2">
                      {lead.status === "available" && agent && (
                        <Button
                          size="sm"
                          className="flex-1 gap-1.5"
                          onClick={() => handleClaim(lead)}
                          disabled={claimLead.isPending}
                        >
                          <UserCheck className="w-4 h-4" /> Claim Lead
                        </Button>
                      )}
                      {lead.status === "available" && !agent && (
                        <Badge variant="outline" className="text-xs">Available to agents</Badge>
                      )}
                      {lead.status === "claimed" && mine && (
                        <Button size="sm" className="flex-1 gap-1.5" onClick={() => handleMessage(lead.phone)}>
                          <MessageSquare className="w-4 h-4" /> Message
                        </Button>
                      )}
                      {superAdmin && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          onClick={() => handleDelete(lead.id)}
                          title="Delete lead"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={showSettings} onOpenChange={setShowSettings}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>AutoTrader Scraper Settings</DialogTitle>
          </DialogHeader>
          {scraperSettingsLoading ? (
            <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>
          ) : (
            <div className="space-y-4 py-2">
              <div>
                <Label>AutoTrader.ca filtered search URL</Label>
                <textarea
                  className="mt-1 w-full min-h-28 rounded-md border border-input bg-background px-3 py-2 text-xs font-mono focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={settingsUrl}
                  onChange={e => setSettingsUrl(e.target.value)}
                  placeholder="https://www.autotrader.ca/cars?..."
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Apply your filters on AutoTrader.ca, then paste the full URL here. Newest listings are checked first.
                </p>
              </div>
              <div>
                <Label>Pages per run</Label>
                <Input
                  type="number"
                  min={1}
                  max={10}
                  className="mt-1 w-32"
                  value={settingsPages}
                  onChange={e => setSettingsPages(Number(e.target.value))}
                />
                <p className="text-xs text-muted-foreground mt-1">
                  20 listings per page. 3 pages = up to 60 listings per run.
                </p>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium">Automatic daily scrape</p>
                  <p className="text-xs text-muted-foreground">Runs every day at 3:30 AM UTC.</p>
                </div>
                <Switch checked={settingsEnabled} onCheckedChange={setSettingsEnabled} />
              </div>
              {lastRun && (
                <div className="rounded-lg bg-muted/50 p-3 text-xs space-y-1">
                  <p className="font-medium">Last run: {lastRun.status}</p>
                  <p className="text-muted-foreground">
                    {lastRun.listingsFound} listings · {lastRun.withPhone} with phone · {lastRun.inserted} new · {lastRun.duplicates} duplicates · {lastRun.skippedNoPhone} skipped
                  </p>
                  {lastRun.error && <p className="text-destructive">{lastRun.error}</p>}
                </div>
              )}
              <div className="rounded-lg border border-border p-3 text-xs text-muted-foreground">
                Only listings with a publicly visible phone are imported. Duplicate listings and phone numbers are skipped, so each lead can be claimed by only one agent.
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowSettings(false)}>Cancel</Button>
            <Button onClick={handleSaveSettings} disabled={saveSettings.isPending}>
              {saveSettings.isPending ? "Saving..." : "Save Settings"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}