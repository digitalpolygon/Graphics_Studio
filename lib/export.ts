import type { Browser, BrowserContext, Page } from "playwright";
import { runAudit, type AuditIssue } from "./audit";
import { keys } from "./config";
import { mimeOf, storage } from "./storage";
import { hosted } from "./host";

// One headless Chromium shared across requests (kept on globalThis so dev hot-reloads don't leak browsers).
const g = globalThis as unknown as { __browser?: Promise<Browser> };

// Playwright is loaded on first use, so a problem loading it shows up as a readable error from the route.
async function launch(): Promise<Browser> {
  const { chromium } = await import("playwright");
  if (!hosted) return chromium.launch();
  // hosting platforms (Vercel, Pantheon) have no browser installed: use the serverless build of Chromium
  const { default: serverless } = await import("@sparticuz/chromium");
  return chromium.launch({ args: serverless.args, executablePath: await serverless.executablePath(), headless: true });
}

function browser(): Promise<Browser> {
  if (!g.__browser) {
    g.__browser = launch().then(
      (b) => {
        b.on("disconnected", () => (g.__browser = undefined));
        return b;
      },
      (e) => {
        g.__browser = undefined;
        throw e;
      },
    );
  }
  return g.__browser;
}

/** The shared browser, relaunched if it has died (serverless Chromium runs as a single process and can crash). */
async function liveBrowser(): Promise<Browser> {
  const b = await browser();
  if (b.isConnected()) return b;
  g.__browser = undefined;
  return browser();
}


/** Drops the shared browser so the next call launches a fresh one. */
async function discard() {
  const b = g.__browser;
  g.__browser = undefined;
  await b?.then((x) => x.close()).catch(() => {});
}

// When hosted each render gets its own browser, closed afterwards: serverless Chromium runs as one process and a reused
// one can stop responding after its first page (the next request then hangs until the function times out).
const ownBrowser = hosted;
const RENDER_TIMEOUT = 45_000;

function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((_, reject) => (timer = setTimeout(() => reject(new Error(`Rendering took longer than ${ms / 1000} s`)), ms)))]).finally(() => clearTimeout(timer));
}

/** Runs `fn` on a fresh page; if it fails or hangs (on Vercel usually the browser), starts a new browser and tries once more. */
async function withPage<T>(opts: { viewport: { width: number; height: number }; deviceScaleFactor: number }, fn: (page: Page) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let own: Browser | undefined;
    let ctx: BrowserContext | undefined;
    try {
      return await within(
        (async () => {
          if (ownBrowser) own = await launch();
          ctx = await context(opts, own);
          const page = await ctx.newPage();
          page.setDefaultTimeout(RENDER_TIMEOUT);
          return fn(page);
        })(),
        RENDER_TIMEOUT,
      );
    } catch (e) {
      if (attempt > 1) throw e;
      console.warn("render failed, retrying with a new browser:", (e as Error).message.split("\n")[0]);
      if (!ownBrowser) await discard();
    } finally {
      await (ctx as BrowserContext | undefined)?.close().catch(() => {});
      await (own as Browser | undefined)?.close().catch(() => {});
    }
  }
}

/**
 * A browser context whose /assets/… and /reference/… requests (images, fonts) are answered from storage directly:
 * no HTTP round trip to the app, and it works when the deployment is behind Vercel's login.
 */
export async function context(opts: { viewport: { width: number; height: number }; deviceScaleFactor: number }, on?: Browser): Promise<BrowserContext> {
  const ctx = await (on ?? (await liveBrowser())).newContext(opts);
  await ctx.route(
    (url) => url.pathname.startsWith("/assets/") || url.pathname.startsWith("/reference/"),
    async (route) => {
      const [, root, ...rest] = new URL(route.request().url()).pathname.split("/");
      const key = [root === "reference" ? keys.references : keys.assets, ...rest.map(decodeURIComponent)].join("/");
      const body = await storage.read(key).catch(() => null);
      if (!body) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({ status: 200, contentType: mimeOf(key), body, headers: { "access-control-allow-origin": "*" } });
    },
  );
  return ctx;
}

export type ImageFormat = "png" | "jpg";

async function loaded(page: import("playwright").Page, html: string) {
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images).map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)))),
    );
    (window as unknown as { __fit?: () => void }).__fit?.();
  });
}

/** Screenshot + accessibility audit of one rendered document. */
export async function snapshotWithAudit(html: string, width: number, height: number): Promise<{ png: Buffer; issues: AuditIssue[] }> {
  return withPage({ viewport: { width, height }, deviceScaleFactor: 1 }, async (page) => {
    await loaded(page, html);
    // runAudit is self-contained; Playwright serialises its source into the page.
    const issues = await page.evaluate(runAudit as unknown as () => AuditIssue[]);
    const png = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width, height } });
    return { png, issues };
  });
}

/** A PDF of a document made of `width`×`height` canvases, one per page (lib/render.ts: renderPages). */
export async function pdf(html: string, width: number, height: number): Promise<Buffer> {
  return withPage({ viewport: { width, height }, deviceScaleFactor: 1 }, async (page) => {
    await loaded(page, html);
    return page.pdf({ width: `${width}px`, height: `${height}px`, printBackground: true, preferCSSPageSize: true });
  });
}

/**
 * Loads a document of `.canvas` pages once, runs `probe` in the page (self-contained, like runAudit) and returns its
 * result, then takes a JPEG of every canvas for each stylesheet in `passes`, applied one at a time.
 */
export async function probePages<T>(html: string, width: number, height: number, probe: () => T, passes: string[], scale = 1): Promise<{ data: T; shots: Buffer[][] }> {
  return withPage({ viewport: { width, height }, deviceScaleFactor: scale }, async (page) => {
    await loaded(page, html);
    const data = (await page.evaluate(probe)) as T;
    await page.addStyleTag({ content: "html,body{overflow:visible!important;height:auto!important}" });
    const shots: Buffer[][] = [];
    for (const css of passes) {
      const tag = await page.addStyleTag({ content: css });
      const canvases = page.locator(".canvas");
      const list: Buffer[] = [];
      for (let i = 0, n = await canvases.count(); i < n; i++) list.push(await canvases.nth(i).screenshot({ type: "jpeg", quality: 90 }));
      shots.push(list);
      await tag.evaluate((el) => (el as Element).remove());
    }
    return { data, shots };
  });
}

/** Screenshot a rendered template document. Renders the exact HTML the preview iframe shows. */
export async function screenshot(
  html: string,
  width: number,
  height: number,
  opts: { format: ImageFormat; scale: number; quality?: number; transparent?: boolean },
): Promise<Buffer> {
  return withPage({ viewport: { width, height }, deviceScaleFactor: opts.scale }, async (page) => {
    await loaded(page, html);
    return page.screenshot({
      type: opts.format === "jpg" ? "jpeg" : "png",
      quality: opts.format === "jpg" ? (opts.quality ?? 92) : undefined,
      clip: { x: 0, y: 0, width, height },
      // print files for fabric: only the ink, no background (PNG only)
      omitBackground: opts.transparent && opts.format === "png",
    });
  });
}
