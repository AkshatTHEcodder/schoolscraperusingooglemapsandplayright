#!/usr/bin/env node

const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

// ─── CLI ───────────────────────────────────────────────
const args = process.argv.slice(2);
const getArg = (flag, def) => {
  const i = args.indexOf(flag);
  return i !== -1 ? args[i + 1] : def;
};

const QUERY = getArg("--query", "schools near me");
const MAX = parseInt(getArg("--max", "20"), 10);
const OUTPUT = getArg("--output", "schools.json");
const HEADLESS = !args.includes("--headed");

// ─── Logger ────────────────────────────────────────────
const log = {
  info: (m) => console.log(`\x1b[36m[INFO]\x1b[0m ${m}`),
  warn: (m) => console.log(`\x1b[33m[WARN]\x1b[0m ${m}`),
  ok: (m) => console.log(`\x1b[32m[OK]\x1b[0m ${m}`),
};

// ─── Helpers ───────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function autoScroll(page, selector) {
  await page.evaluate(async (sel) => {
    const el = document.querySelector(sel);
    if (!el) return;

    await new Promise((resolve) => {
      let last = 0;
      const timer = setInterval(() => {
        el.scrollBy(0, 600);
        if (el.scrollTop === last) {
          clearInterval(timer);
          resolve();
        }
        last = el.scrollTop;
      }, 400);
    });
  }, selector);
}

// ─── MAIN SCRAPER ──────────────────────────────────────
async function scrape() {
  const browser = await chromium.launch({
    headless: HEADLESS,
    slowMo: 120,
    args: ["--disable-blink-features=AutomationControlled"],
  });

  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
    viewport: { width: 1366, height: 768 },
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
  });

  const page = await context.newPage();
  const results = [];

  try {
    // ── OPEN MAPS ──
    log.info("Opening Google Maps...");
    await page.goto("https://www.google.com/maps", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });

    // ── HUMAN FALLBACK (VERY IMPORTANT) ──
    log.warn("If CAPTCHA or consent appears, solve it manually...");
    await page.waitForTimeout(8000);

    // ── HANDLE CONSENT (iframe + normal) ──
    try {
      const frame = page.frameLocator('iframe[src*="consent"]');
      const btn = frame.locator(
        'button:has-text("Accept all"), button:has-text("I agree")'
      );

      if (await btn.first().isVisible({ timeout: 5000 })) {
        await btn.first().click();
        await page.waitForTimeout(3000);
      }
    } catch {}

    try {
      const btn2 = page.locator(
        'button:has-text("Accept all"), button:has-text("I agree")'
      );
      if (await btn2.first().isVisible({ timeout: 3000 })) {
        await btn2.first().click();
        await page.waitForTimeout(2000);
      }
    } catch {}

    // ── WAIT FOR SEARCH BOX ──
    await page.waitForSelector("#searchboxinput", { timeout: 30000 });

    // ── SEARCH ──
    log.info(`Searching: ${QUERY}`);
    await page.fill("#searchboxinput", QUERY);
    await page.keyboard.press("Enter");

    await page.waitForTimeout(5000);

    // ── RESULTS PANEL ──
    const panel = 'div[role="feed"]';
    await page.waitForSelector(panel, { timeout: 20000 }).catch(() => {});

    // ── SCROLL ──
    log.info("Scrolling...");
    for (let i = 0; i < 12; i++) {
      await autoScroll(page, panel);
      await sleep(1200);
    }

    // ── LINKS ──
    const links = await page.locator('a[href*="/maps/place/"]').all();
    const urls = [
      ...new Set(await Promise.all(links.map((l) => l.getAttribute("href")))),
    ].slice(0, MAX);

    log.ok(`Found ${urls.length} places`);

    // ── VISIT EACH ──
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      log.info(`(${i + 1}) Opening...`);

      let success = false;

      for (let retry = 0; retry < 2; retry++) {
        try {
          await page.goto(url, {
            waitUntil: "domcontentloaded",
            timeout: 45000,
          });

          await page.waitForTimeout(2500);
          success = true;
          break;
        } catch {
          log.warn("Retrying...");
          await sleep(2000);
        }
      }

      if (!success) continue;

      const data = await page.evaluate(() => {
        const get = (s) =>
          document.querySelector(s)?.textContent?.trim() || null;

        const name = get("h1");
        const rating = get('[aria-label*="star"]');
        const address = get('[data-item-id="address"]');
        const phone = get('[data-item-id*="phone"]');

        return { name, rating, address, phone, url: location.href };
      });

      if (data.name) {
        results.push(data);
        log.ok(data.name);
      }

      await sleep(1200);
    }
  } finally {
    await browser.close();
  }

  return results;
}

// ─── RUN ───────────────────────────────────────────────
(async () => {
  log.info(`Query: ${QUERY}`);
  log.info(`Max: ${MAX}`);

  const data = await scrape();

  if (!data.length) {
    console.log("❌ No data scraped (likely blocked)");
    process.exit(1);
  }

  fs.writeFileSync(OUTPUT, JSON.stringify(data, null, 2));
  log.ok(`Saved → ${OUTPUT}`);
})();