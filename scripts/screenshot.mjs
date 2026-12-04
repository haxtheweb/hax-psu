// Build-time screenshot pipeline for hax.psu.edu example thumbnails.
//
// Replaces the legacy hosted service:
//   https://screenshoturl.open-apis.hax.cloud/api/screenshotUrl?...
// by capturing each example's `captureUrl` locally with Playwright and
// writing JPEGs into assets/screenshots/ (which rollup-plugin-copy ships
// into dist/ and built/).
//
// Capture happens at a desktop viewport (--width/--height, default 1500x900)
// so responsive sites lay out their desktop design, then sharp resizes /
// compresses each frame to the render size (--out-width/--out-height,
// default 400x250) — the dimensions simple-img actually displays. A longer
// settle delay (default 4000ms) gives slower, older-HAX sites time to hydrate.
//
// Usage:
//   node scripts/screenshot.mjs              # cached (7-day TTL)
//   node scripts/screenshot.mjs --force      # re-capture everything
//   node scripts/screenshot.mjs --ttl 0      # same as --force
//   node scripts/screenshot.mjs --settle 6000   # slower sites
//   node scripts/screenshot.mjs --out-width 400 --out-height 250 --out-quality 80
//   node scripts/screenshot.mjs --retry-after 86400   # seconds before retrying a dead site
//
// This step must never hold up the build: screenshots are committed, so an
// unreachable site keeps its last screenshot and the run moves on. A host that
// doesn't resolve is skipped before the browser touches it, every capture has
// a hard time cap, failures are remembered in the manifest (retried after
// --retry-after, default 1 day), and the script always exits 0.
//
// One-time Ubuntu prerequisite for OS libraries (browser binary auto-installs):
//   npx playwright install-deps chromium

import { promises as fs } from 'fs';
import dns from 'dns';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { examples } from '../src/examples.mjs';
import { screenshotRelPath } from '../src/slug.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const assetsDir = path.join(repoRoot, 'assets');
const cacheDir = path.join(repoRoot, '.screenshot-cache');
const manifestPath = path.join(cacheDir, 'manifest.json');

const DAY = 24 * 60 * 60 * 1000;
// how long a DNS lookup may take before the host counts as unreachable
const DNS_TIMEOUT = 5000;
// navigation cap; a site that hasn't loaded by then is captured as-is
const NAV_TIMEOUT = 30000;
// net errors worth one retry; ERR_NAME_NOT_RESOLVED is not one of them
const TRANSIENT_NET = /ERR_CONNECTION_RESET|ERR_TIMED_OUT|ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED/i;

// Reject if `promise` hasn't settled within `ms`, so nothing can hang the build.
function withTimeout(promise, ms, label) {
  let timer;
  const cap = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, cap]).finally(() => clearTimeout(timer));
}

// Resolve the capture host before launching a navigation, so a dead domain
// costs at most DNS_TIMEOUT instead of a browser-level wait plus retries.
async function checkHost(url) {
  const host = new URL(url).hostname;
  try {
    await withTimeout(dns.promises.lookup(host), DNS_TIMEOUT, `DNS lookup for ${host}`);
    return null;
  } catch (e) {
    return `host ${host} not reachable (${(e && e.code) || (e && e.message) || e})`;
  }
}

function parseArgs(argv) {
  const opts = {
    force: false,
    ttl: 7 * DAY,
    // capture viewport (desktop layout)
    width: 1500,
    height: 900,
    // SPA hydration wait cap — older-HAX sites render slower; per-item
    // `settle` in examples.mjs overrides this for known-slow sites.
    settle: 10000,
    // output (render) size + compression
    outWidth: 400,
    outHeight: 250,
    outQuality: 80,
    // after a failed capture, wait this long before trying that site again
    retryAfter: DAY,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') opts.force = true;
    else if (a === '--ttl') opts.ttl = parseInt(argv[++i], 10) * 1000;
    else if (a === '--width') opts.width = parseInt(argv[++i], 10);
    else if (a === '--height') opts.height = parseInt(argv[++i], 10);
    else if (a === '--settle') opts.settle = parseInt(argv[++i], 10);
    else if (a === '--out-width') opts.outWidth = parseInt(argv[++i], 10);
    else if (a === '--out-height') opts.outHeight = parseInt(argv[++i], 10);
    else if (a === '--out-quality') opts.outQuality = parseInt(argv[++i], 10);
    else if (a === '--retry-after') opts.retryAfter = parseInt(argv[++i], 10) * 1000;
  }
  return opts;
}

// Bundle capture+output params into a cache key so changing the render size
// or quality auto-invalidates stale entries without needing --force.
function signature(opts) {
  return `${opts.width}x${opts.height}->${opts.outWidth}x${opts.outHeight}q${opts.outQuality}`;
}

async function readManifest() {
  try {
    const raw = await fs.readFile(manifestPath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/Executable doesn't exist|playwright install|chromium-headless-shell/i.test(msg)) {
      console.log('  Chromium not found, installing browser binary...');
      const cli = path.join(repoRoot, 'node_modules', 'playwright', 'cli.js');
      execSync(`node "${cli}" install chromium`, { stdio: 'inherit', cwd: repoRoot });
      return await chromium.launch();
    }
    throw e;
  }
}

async function captureOne(page, item, opts) {
  const rel = screenshotRelPath(item);
  const abs = path.join(assetsDir, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  console.log(`  capturing ${item.captureUrl}`);
  // 'load' (not 'networkidle') — many sites keep long-lived sockets open
  // and never reach networkidle. Some sites reset the first headless request
  // but succeed on a follow-up, so retry transient net errors once (never
  // DNS failures — a name that doesn't resolve won't on a retry either).
  // On timeout we proceed and capture current state.
  for (let attempt = 1; ; attempt++) {
    try {
      await page.goto(item.captureUrl, { waitUntil: 'load', timeout: NAV_TIMEOUT });
      break;
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/Timeout|timeout/i.test(msg)) {
        console.log(`  (load timed out, capturing current state)`);
        break;
      }
      if (attempt < 2 && TRANSIENT_NET.test(msg)) {
        console.log(`  (nav failed, retrying) ${msg.split('\n')[0]}`);
        await page.waitForTimeout(1500);
        continue;
      }
      throw e;
    }
  }
  const settle = item.settle != null ? item.settle : opts.settle;
  // Wait until the page has rendered real text content (SPA hydrated from
  // site.json), capped at `settle` ms. Falls through on timeout so a stuck /
  // slow site is still captured after the wait instead of erroring out —
  // this avoids grabbing a blank loading frame on older, slower HAX sites.
  try {
    await page.waitForFunction(
      () => document.body && document.body.innerText.trim().length > 100,
      { timeout: settle },
    );
  } catch {}
  // brief paint settle after content appears / cap elapses
  await page.waitForTimeout(500);
  // Capture lossless at the desktop viewport, then resize/compress to the
  // render size so we ship small files instead of 1500x900 client-scaled.
  const png = await page.screenshot({ type: 'png', fullPage: false });
  await sharp(png)
    .resize(opts.outWidth, opts.outHeight, { fit: 'fill' })
    .jpeg({ quality: opts.outQuality })
    .toFile(abs);
  return {
    capturedAt: Date.now(),
    captureUrl: item.captureUrl,
    file: rel,
    signature: signature(opts),
  };
}

async function main() {
  const opts = parseArgs(process.argv);
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.mkdir(assetsDir, { recursive: true });
  const manifest = await readManifest();
  const now = Date.now();

  const todo = [];
  const skip = [];
  for (const item of examples) {
    const rel = screenshotRelPath(item);
    const abs = path.join(assetsDir, rel);
    const entry = manifest[item.captureUrl];
    const fresh =
      !opts.force &&
      entry &&
      entry.captureUrl === item.captureUrl &&
      entry.signature === signature(opts) &&
      now - entry.capturedAt < opts.ttl;
    const recentlyFailed =
      !opts.force && entry && entry.lastFailure && now - entry.lastFailure < opts.retryAfter;
    if (fresh && (await fileExists(abs))) {
      skip.push(item.title);
    } else if (recentlyFailed) {
      console.log(
        `  skip  ${item.title}: failed ${new Date(entry.lastFailure).toISOString()} (${entry.lastError}); keeping existing screenshot`,
      );
    } else {
      todo.push(item);
    }
  }

  if (skip.length) {
    console.log(`Skipping ${skip.length} fresh screenshot(s): ${skip.join(', ')}`);
  }
  if (!todo.length) {
    console.log('All screenshots up to date.');
    return;
  }

  // Record a failure without dropping the last good capture's data, so the
  // existing screenshot stays and the site isn't retried every build.
  const markFailed = (item, reason) => {
    console.error(`  FAIL  ${item.title}: ${reason.split('\n')[0]} — keeping existing screenshot`);
    manifest[item.captureUrl] = Object.assign({}, manifest[item.captureUrl], {
      lastFailure: Date.now(),
      lastError: reason.split('\n')[0],
    });
  };

  // Drop unreachable hosts up front (lookups run in parallel, each capped).
  const reachable = [];
  const hostErrors = await Promise.all(todo.map((item) => checkHost(item.captureUrl)));
  todo.forEach((item, i) => {
    if (hostErrors[i]) markFailed(item, hostErrors[i]);
    else reachable.push(item);
  });
  if (!reachable.length) {
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
    console.log('No reachable sites to capture. Manifest updated.');
    return;
  }

  console.log(`Capturing ${reachable.length} screenshot(s) at ${opts.width}x${opts.height}...`);
  try {
    await captureAll(reachable, opts, manifest, markFailed);
  } finally {
    // save even if the browser couldn't launch, so failures are remembered
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
    console.log('Done. Manifest updated.');
  }
}

async function captureAll(reachable, opts, manifest, markFailed) {
  const browser = await launchBrowser();
  try {
    // ignoreHTTPSErrors handles self-signed / expired cert sites (e.g. tsv-dbfp);
    // a fresh page per item stops one failed navigation from contaminating the next.
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: opts.width, height: opts.height },
      // realistic UA — some sites block the default HeadlessChrome UA
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    });
    for (const item of reachable) {
      const page = await context.newPage();
      const settle = item.settle != null ? item.settle : opts.settle;
      // hard cap per site: navigation (+ one retry) + settle + paint/encode
      const cap = NAV_TIMEOUT * 2 + settle + 15000;
      try {
        const res = await withTimeout(captureOne(page, item, opts), cap, 'capture');
        manifest[item.captureUrl] = res;
        console.log(`  done  ${screenshotRelPath(item)}`);
      } catch (e) {
        markFailed(item, String((e && e.message) || e));
      } finally {
        await withTimeout(page.close(), 5000, 'page close').catch(() => {});
      }
    }
  } finally {
    await withTimeout(browser.close(), 10000, 'browser close').catch(() => {});
  }
}

// Screenshots are committed, so a problem here is a warning, never a build
// failure; exit explicitly so a lingering lookup or browser can't hold the
// process open.
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('Screenshot step failed; continuing with existing screenshots.');
    console.error(e);
    process.exit(0);
  });
