import "server-only";
import Browserbase from "@browserbasehq/sdk";
import { chromium, type Browser, type Page } from "playwright-core";
import { ApiError } from "@/lib/api";
import { getServerEnv } from "@/lib/env/server";
import type { BrowserView } from "@/types/api";

/**
 * One live Browserbase session per user. Playwright stays connected over CDP
 * while the session is in use, and the live-view URL lets the user watch (or
 * take over) the same browser from the chat.
 *
 * Sessions live in this server process. A restart simply starts a fresh
 * session; the previous one ends on Browserbase when its timeout elapses.
 */

interface LiveSession {
  userId: string;
  sessionId: string;
  browser: Browser;
  page: Page;
  liveUrl: string;
  idleTimer: ReturnType<typeof setTimeout> | null;
  /** Serialises actions so concurrent tool calls never fight over the page. */
  queue: Promise<unknown>;
}

const PAGE_CHUNK = 6000;
const MAX_LINKS = 30;
const NAV_TIMEOUT_MS = 30000;

// Survive dev-server module reloads.
const globalStore = globalThis as unknown as {
  __jarvisBrowsers?: Map<string, LiveSession>;
  __jarvisBrowserStarts?: Map<string, Promise<LiveSession>>;
};
const sessions = (globalStore.__jarvisBrowsers ??= new Map());
const starting = (globalStore.__jarvisBrowserStarts ??= new Map());

let client: Browserbase | undefined;

function config() {
  const env = getServerEnv();
  if (!env.BROWSERBASE_API_KEY || !env.BROWSERBASE_PROJECT_ID) {
    throw new ApiError(
      503,
      "browser_not_configured",
      "Web browsing is not configured. Set BROWSERBASE_API_KEY and BROWSERBASE_PROJECT_ID.",
    );
  }
  client ??= new Browserbase({ apiKey: env.BROWSERBASE_API_KEY });
  return { client, env, projectId: env.BROWSERBASE_PROJECT_ID };
}

/** Hides Browserbase's own toolbar in the embedded live view. */
function withParam(url: string, key: string, value: string) {
  const parsed = new URL(url);
  parsed.searchParams.set(key, value);
  return parsed.toString();
}

function browserbaseError(error: unknown, action: string): never {
  if (error instanceof ApiError) throw error;
  const status = (error as { status?: number }).status;
  console.error(`[browserbase] ${action}`, error);
  throw new ApiError(
    502,
    "browser_unavailable",
    status === 401
      ? "Browserbase rejected the API key. Check BROWSERBASE_API_KEY."
      : status === 429
        ? "Browserbase concurrency or usage limit reached. Try again shortly."
        : `The cloud browser could not ${action}.`,
  );
}

// ---------------------------------------------------------------------------
// Web search (Browserbase Search API)
// ---------------------------------------------------------------------------

interface SearchResult {
  title: string;
  url: string;
  publishedDate?: string;
  author?: string;
}

export async function webSearch(query: string, numResults: number): Promise<SearchResult[]> {
  const { client } = config();
  try {
    const response = await client.search.web({ query, numResults });
    return response.results.map((r) => ({
      title: r.title,
      url: r.url,
      ...(r.publishedDate ? { publishedDate: r.publishedDate } : {}),
      ...(r.author ? { author: r.author } : {}),
    }));
  } catch (error) {
    browserbaseError(error, "run the search");
  }
}

// ---------------------------------------------------------------------------
// Live browser sessions
// ---------------------------------------------------------------------------

async function startSession(userId: string): Promise<LiveSession> {
  const { client, env, projectId } = config();
  let sessionId: string | undefined;
  try {
    const created = await client.sessions.create({
      projectId,
      api_timeout: env.BROWSERBASE_SESSION_TIMEOUT,
      browserSettings: {
        viewport: { width: 1280, height: 800 },
        blockAds: true,
        solveCaptchas: true,
      },
      userMetadata: { app: "jarvis", user: userId },
    });
    sessionId = created.id;
    const browser = await chromium.connectOverCDP(created.connectUrl);
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = context.pages()[0] ?? (await context.newPage());
    const live = await client.sessions.debug(created.id);

    const session: LiveSession = {
      userId,
      sessionId: created.id,
      browser,
      page,
      liveUrl: withParam(live.debuggerFullscreenUrl, "navbar", "false"),
      idleTimer: null,
      queue: Promise.resolve(),
    };
    browser.on("disconnected", () => {
      if (sessions.get(userId) === session) sessions.delete(userId);
    });
    sessions.set(userId, session);
    return session;
  } catch (error) {
    if (sessionId) void release(sessionId);
    browserbaseError(error, "start");
  }
}

async function getSession(userId: string): Promise<LiveSession> {
  const existing = sessions.get(userId);
  if (existing && existing.browser.isConnected() && !existing.page.isClosed()) return existing;
  if (existing) sessions.delete(userId);

  let pending = starting.get(userId);
  if (!pending) {
    pending = startSession(userId).finally(() => starting.delete(userId));
    starting.set(userId, pending);
  }
  return pending;
}

function touch(session: LiveSession) {
  const { env } = config();
  if (session.idleTimer) clearTimeout(session.idleTimer);
  session.idleTimer = setTimeout(() => {
    void closeBrowser(session.userId);
  }, env.BROWSERBASE_IDLE_TIMEOUT * 1000);
}

/** Runs `action` against the user's page, one action at a time. */
async function withPage<T>(userId: string, action: (page: Page) => Promise<T>): Promise<T> {
  const session = await getSession(userId);
  touch(session);
  const run = session.queue.then(() => action(session.page));
  session.queue = run.catch(() => undefined);
  return run;
}

async function release(sessionId: string) {
  try {
    const { client, projectId } = config();
    await client.sessions.update(sessionId, { projectId, status: "REQUEST_RELEASE" });
  } catch (error) {
    console.error("[browserbase] release", error);
  }
}

export async function closeBrowser(userId: string) {
  const session = sessions.get(userId);
  if (!session) return;
  sessions.delete(userId);
  if (session.idleTimer) clearTimeout(session.idleTimer);
  await session.browser.close().catch(() => undefined);
  await release(session.sessionId);
}

export function getBrowserView(userId: string): BrowserView | null {
  const session = sessions.get(userId);
  if (!session || !session.browser.isConnected() || session.page.isClosed()) return null;
  return {
    sessionId: session.sessionId,
    liveUrl: session.liveUrl,
    pageUrl: session.page.url() === "about:blank" ? null : session.page.url(),
    title: null,
  };
}

async function viewFor(userId: string, page: Page): Promise<BrowserView> {
  const session = sessions.get(userId)!;
  return {
    sessionId: session.sessionId,
    liveUrl: session.liveUrl,
    pageUrl: page.url(),
    title: (await page.title().catch(() => "")) || null,
  };
}

// ---------------------------------------------------------------------------
// Page actions used by the assistant's tools
// ---------------------------------------------------------------------------

interface PageSnapshot {
  url: string;
  title: string;
  /** Readable text for the requested part of the page. */
  text: string;
  part: number;
  totalParts: number;
  links: { text: string; url: string }[];
}

async function settle(page: Page) {
  await page.waitForLoadState("load", { timeout: 8000 }).catch(() => undefined);
  await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => undefined);
}

async function snapshot(page: Page, part: number): Promise<PageSnapshot> {
  const data = await page.evaluate((maxLinks) => {
    const candidates = Array.from(document.querySelectorAll("main, article, [role=main]"));
    const best = candidates
      .map((el) => (el as HTMLElement).innerText ?? "")
      .sort((a, b) => b.length - a.length)[0];
    const body = document.body?.innerText ?? "";
    const text = best && best.length > 800 ? best : body;
    const seen = new Set<string>();
    const links: { text: string; url: string }[] = [];
    for (const anchor of Array.from(document.querySelectorAll("a[href]"))) {
      const a = anchor as HTMLAnchorElement;
      const label = (a.innerText || a.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
      if (!label || label.length < 2 || !/^https?:/.test(a.href) || seen.has(a.href)) continue;
      seen.add(a.href);
      links.push({ text: label.slice(0, 120), url: a.href });
      if (links.length >= maxLinks) break;
    }
    return { title: document.title, text, links };
  }, MAX_LINKS);

  const clean = data.text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const totalParts = Math.max(1, Math.ceil(clean.length / PAGE_CHUNK));
  const index = Math.min(Math.max(1, part), totalParts);
  return {
    url: page.url(),
    title: data.title,
    text: clean.slice((index - 1) * PAGE_CHUNK, index * PAGE_CHUNK),
    part: index,
    totalParts,
    links: index === 1 ? data.links : [],
  };
}

function assertWebUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new ApiError(422, "invalid_url", `"${raw}" is not a valid web address.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError(422, "invalid_url", "Only http and https pages can be opened.");
  }
  return url.toString();
}

export async function openPage(userId: string, rawUrl: string) {
  const url = assertWebUrl(rawUrl);
  return withPage(userId, async (page) => {
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS });
    } catch (error) {
      throw new ApiError(502, "navigation_failed", `Could not load ${url}: ${(error as Error).message.split("\n")[0]}`);
    }
    await settle(page);
    return { page: await snapshot(page, 1), view: await viewFor(userId, page) };
  });
}

export async function readPage(userId: string, part: number) {
  return withPage(userId, async (page) => {
    if (page.url() === "about:blank") {
      throw new ApiError(409, "no_page", "No page is open. Open a URL first.");
    }
    return { page: await snapshot(page, part), view: await viewFor(userId, page) };
  });
}

export async function clickOnPage(userId: string, target: string) {
  return withPage(userId, async (page) => {
    if (page.url() === "about:blank") {
      throw new ApiError(409, "no_page", "No page is open. Open a URL first.");
    }
    const locators = [
      page.getByRole("link", { name: target }),
      page.getByRole("button", { name: target }),
      page.getByText(target, { exact: false }),
    ];
    let clicked = false;
    for (const locator of locators) {
      const first = locator.first();
      if ((await first.count()) === 0) continue;
      try {
        await first.click({ timeout: 8000 });
        clicked = true;
        break;
      } catch {
        // Try the next way of finding the element.
      }
    }
    if (!clicked) {
      throw new ApiError(404, "element_not_found", `Nothing clickable matching "${target}" was found on the page.`);
    }
    await settle(page);
    return { page: await snapshot(page, 1), view: await viewFor(userId, page) };
  });
}

export async function goBack(userId: string) {
  return withPage(userId, async (page) => {
    await page.goBack({ waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS }).catch(() => null);
    await settle(page);
    return { page: await snapshot(page, 1), view: await viewFor(userId, page) };
  });
}
