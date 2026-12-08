import { and, desc, eq, lt } from "drizzle-orm";
import {
  db, leadsTable, leadScrapeRunsTable, settingsTable,
} from "@workspace/db";
import { logger } from "./logger.js";

export const LEAD_SCRAPER_URL_KEY = "lead_scraper_autotrader_url";
export const LEAD_SCRAPER_PAGES_KEY = "lead_scraper_pages";
export const LEAD_SCRAPER_ENABLED_KEY = "lead_scraper_enabled";
export const LEAD_SCRAPER_LAST_RUN_KEY = "lead_scraper_last_run_at";

export const DEFAULT_AUTOTRADER_URL =
  "https://www.autotrader.ca/cars?offer=N%2CU&custtype=P&cy=CA&damaged_listing=exclude&desc=1&lat=47.57066345214844&lon=-52.696712493896484&sort=age&ustate=N%2CU&atype=C&search_id=1m0n90ppapi&search_type=C&size=20&source=homepage_search-mask";

const AUTOTRADER_HOST = "autotrader.ca";
const MAX_PAGES = 10;
const DEFAULT_PAGES = 3;
const PAGE_TIMEOUT_MS = 12_000;
const RUN_STALE_MS = 10 * 60 * 1000;

export interface LeadScraperConfig {
  url: string;
  pages: number;
  enabled: boolean;
}

export interface ScrapeResult {
  runId: number;
  status: "success" | "failed";
  pages: number;
  listingsFound: number;
  withPhone: number;
  inserted: number;
  duplicates: number;
  skippedNoPhone: number;
  error?: string;
}

interface AutoTraderPhone {
  phoneType?: string;
  formattedNumber?: string;
  callTo?: string;
}

interface AutoTraderListing {
  id?: string;
  title?: string;
  url?: string;
  images?: string[];
  price?: { priceRaw?: number; priceFormatted?: string };
  location?: { city?: string; provinceCode?: string };
  seller?: { type?: string; phones?: AutoTraderPhone[] };
  vehicle?: {
    modelYear?: number;
    make?: string;
    model?: string;
    modelVersionInput?: string;
  };
}

function settingString(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed || fallback;
}

export function normalizeScraperPages(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_PAGES;
  return Math.min(MAX_PAGES, Math.max(1, Math.round(n)));
}

export function validateAutoTraderUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("Enter a valid AutoTrader.ca search URL");
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || (host !== AUTOTRADER_HOST && host !== `www.${AUTOTRADER_HOST}`)) {
    throw new Error("Only https://www.autotrader.ca search URLs are supported");
  }
  return url.toString();
}

export async function getLeadScraperConfig(): Promise<LeadScraperConfig> {
  const rows = await db.select().from(settingsTable);
  const map = new Map(rows.map(r => [r.key, r.value]));
  return {
    url: validateAutoTraderUrl(settingString(map.get(LEAD_SCRAPER_URL_KEY), DEFAULT_AUTOTRADER_URL)),
    pages: normalizeScraperPages(map.get(LEAD_SCRAPER_PAGES_KEY)),
    enabled: map.get(LEAD_SCRAPER_ENABLED_KEY) !== "false",
  };
}

async function saveSetting(key: string, value: string): Promise<void> {
  const [existing] = await db.select({ id: settingsTable.id }).from(settingsTable)
    .where(eq(settingsTable.key, key)).limit(1);
  if (existing) {
    await db.update(settingsTable).set({ value, updatedAt: new Date() })
      .where(eq(settingsTable.key, key));
  } else {
    await db.insert(settingsTable).values({ key, value });
  }
}

export async function saveLeadScraperConfig(
  input: Partial<LeadScraperConfig>,
): Promise<LeadScraperConfig> {
  const current = await getLeadScraperConfig();
  const next: LeadScraperConfig = {
    url: input.url === undefined ? current.url : validateAutoTraderUrl(input.url),
    pages: input.pages === undefined ? current.pages : normalizeScraperPages(input.pages),
    enabled: input.enabled === undefined ? current.enabled : !!input.enabled,
  };
  await saveSetting(LEAD_SCRAPER_URL_KEY, next.url);
  await saveSetting(LEAD_SCRAPER_PAGES_KEY, String(next.pages));
  await saveSetting(LEAD_SCRAPER_ENABLED_KEY, String(next.enabled));
  return next;
}

/** Accepts the callTo/formatted values exposed by AutoTrader and returns E.164. */
export function normalizeNorthAmericanPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  // North American area/exchange codes cannot start with 0 or 1.
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return null;
  return `+1${digits}`;
}

export function phoneFromListing(listing: AutoTraderListing): string | null {
  for (const phone of listing.seller?.phones ?? []) {
    const normalized = normalizeNorthAmericanPhone(phone.callTo || phone.formattedNumber);
    if (normalized) return normalized;
  }
  return null;
}

function carNameFromListing(listing: AutoTraderListing): string {
  const title = listing.title?.trim();
  if (title) return title;
  const v = listing.vehicle;
  return [v?.modelYear, v?.make, v?.model, v?.modelVersionInput]
    .filter(Boolean).join(" ").trim() || "AutoTrader vehicle";
}

function listingUrl(listing: AutoTraderListing): string {
  const raw = listing.url?.trim();
  if (!raw) return "https://www.autotrader.ca/";
  try {
    return new URL(raw, "https://www.autotrader.ca").toString();
  } catch {
    return "https://www.autotrader.ca/";
  }
}

export function parseListings(html: string): AutoTraderListing[] {
  const match = html.match(
    /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match?.[1]) {
    throw new Error("AutoTrader page structure changed: listing data was not found");
  }
  let data: unknown;
  try {
    data = JSON.parse(match[1]);
  } catch {
    throw new Error("AutoTrader returned unreadable listing data");
  }
  const listings = (
    data as { props?: { pageProps?: { listings?: unknown } } }
  )?.props?.pageProps?.listings;
  if (!Array.isArray(listings)) {
    throw new Error("AutoTrader page did not contain a listings array");
  }
  return listings as AutoTraderListing[];
}

async function fetchListingsPage(sourceUrl: string, page: number): Promise<AutoTraderListing[]> {
  const url = new URL(sourceUrl);
  url.searchParams.set("page", String(page));
  if (!url.searchParams.get("size")) url.searchParams.set("size", "20");

  const response = await fetch(url, {
    headers: {
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "accept-language": "en-CA,en;q=0.9",
      "cache-control": "no-cache",
    },
    signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`AutoTrader returned HTTP ${response.status} for page ${page}`);
  }
  return parseListings(await response.text());
}

async function updateRunProgress(
  runId: number,
  values: Partial<typeof leadScrapeRunsTable.$inferInsert>,
): Promise<void> {
  await db.update(leadScrapeRunsTable).set(values)
    .where(eq(leadScrapeRunsTable.id, runId));
}

async function markRunFinished(
  runId: number,
  values: Partial<typeof leadScrapeRunsTable.$inferInsert>,
): Promise<void> {
  await db.update(leadScrapeRunsTable).set({
    ...values,
    finishedAt: new Date(),
  }).where(eq(leadScrapeRunsTable.id, runId));
}

export async function getLatestLeadScrapeRun() {
  const [run] = await db.select().from(leadScrapeRunsTable)
    .orderBy(desc(leadScrapeRunsTable.startedAt)).limit(1);
  return run ?? null;
}

export async function scrapeAutoTraderLeads(options?: {
  triggeredBy?: "manual" | "cron";
  url?: string;
  pages?: number;
}): Promise<ScrapeResult> {
  const config = await getLeadScraperConfig();
  const sourceUrl = options?.url === undefined ? config.url : validateAutoTraderUrl(options.url);
  const pages = options?.pages === undefined ? config.pages : normalizeScraperPages(options.pages);

  // Clean up a process that died before marking its run finished.
  await db.update(leadScrapeRunsTable).set({
    status: "failed",
    error: "Scraper stopped before completing",
    finishedAt: new Date(),
  }).where(and(
    eq(leadScrapeRunsTable.status, "running"),
    lt(leadScrapeRunsTable.startedAt, new Date(Date.now() - RUN_STALE_MS)),
  ));

  let run: typeof leadScrapeRunsTable.$inferSelect;
  try {
    [run] = await db.insert(leadScrapeRunsTable).values({
      status: "running",
      triggeredBy: options?.triggeredBy ?? "manual",
      pages,
    }).returning();
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new Error("A lead scrape is already running. Please wait a moment.");
    }
    throw err;
  }

  const result: ScrapeResult = {
    runId: run.id,
    status: "success",
    pages,
    listingsFound: 0,
    withPhone: 0,
    inserted: 0,
    duplicates: 0,
    skippedNoPhone: 0,
  };

  try {
    const seenExternalIds = new Set<string>();
    const seenPhones = new Set<string>();

    for (let page = 1; page <= pages; page++) {
      const listings = await fetchListingsPage(sourceUrl, page);
      result.listingsFound += listings.length;

      const candidates: Array<typeof leadsTable.$inferInsert> = [];
      for (const listing of listings) {
        const externalId = listing.id?.trim();
        if (!externalId) continue;

        const phone = phoneFromListing(listing);
        if (!phone) {
          result.skippedNoPhone++;
          continue;
        }
        result.withPhone++;

        // A seller may list several vehicles under one number. Keep the first
        // (newest, because the search is sorted by age) as the single lead.
        if (seenExternalIds.has(externalId) || seenPhones.has(phone)) {
          result.duplicates++;
          continue;
        }
        seenExternalIds.add(externalId);
        seenPhones.add(phone);

        const rawPrice = listing.price?.priceRaw;
        candidates.push({
          source: "autotrader",
          externalId,
          sourceUrl: listingUrl(listing),
          phone,
          carName: carNameFromListing(listing),
          price: typeof rawPrice === "number" && Number.isFinite(rawPrice)
            ? Math.max(0, Math.round(rawPrice))
            : null,
          priceFormatted: listing.price?.priceFormatted?.trim() || null,
          location: [
            listing.location?.city?.trim(),
            listing.location?.provinceCode?.trim(),
          ].filter(Boolean).join(", ") || null,
          imageUrl: listing.images?.find(Boolean) ?? null,
          sellerType: listing.seller?.type?.trim() || null,
        });
      }

      if (candidates.length > 0) {
        const inserted = await db.insert(leadsTable).values(candidates)
          .onConflictDoNothing()
          .returning({ id: leadsTable.id });
        result.inserted += inserted.length;
        result.duplicates += candidates.length - inserted.length;
      }

      await updateRunProgress(run.id, {
        status: "running",
        listingsFound: result.listingsFound,
        withPhone: result.withPhone,
        inserted: result.inserted,
        duplicates: result.duplicates,
        skippedNoPhone: result.skippedNoPhone,
      });
    }

    await markRunFinished(run.id, {
      status: "success",
      listingsFound: result.listingsFound,
      withPhone: result.withPhone,
      inserted: result.inserted,
      duplicates: result.duplicates,
      skippedNoPhone: result.skippedNoPhone,
      error: null,
    });
    await saveSetting(LEAD_SCRAPER_LAST_RUN_KEY, new Date().toISOString());
    logger.info({ ...result }, "AutoTrader lead scrape completed");
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lead scrape failed";
    result.status = "failed";
    result.error = message;
    await markRunFinished(run.id, {
      status: "failed",
      listingsFound: result.listingsFound,
      withPhone: result.withPhone,
      inserted: result.inserted,
      duplicates: result.duplicates,
      skippedNoPhone: result.skippedNoPhone,
      error: message,
    });
    logger.error({ err, runId: run.id }, "AutoTrader lead scrape failed");
    return result;
  }
}