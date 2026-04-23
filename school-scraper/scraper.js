#!/usr/bin/env node

/**
 * 🏫 Google Maps School Scraper
 * Uses Playwright to search Google Maps for schools and extract data.
 *
 * Usage:
 *   node scraper.js --query "schools in Mumbai" --max 20
 *   node scraper.js --query "private schools Delhi" --max 10 --output schools.json
 */

const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

// ─── CLI Args ────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const getArg = (flag, def) => {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : def;
};

const QUERY   = getArg("--query",  "schools near me");
const MAX     = parseInt(getArg("--max",   "20"), 10);
const OUTPUT  = getArg("--output", "schools_results.json");
const HEADLESS = !args.includes("--headed");

// ─── Logger ──────────────────────────────────────────────────────────────────
const log = {
  info:    (msg) => console.log(`\x1b[36m[INFO]\x1b[0m  ${msg}`),
  success: (msg) => console.log(`\x1b[32m[OK]\x1b[0m    ${msg}`),
  warn:    (msg) => console.log(`\x1b[33m[WARN]\x1b[0m  ${msg}`),
  error:   (msg) => console.log(`\x1b[31m[ERR]\x1b[0m   ${msg}`),
  step:    (n, total, msg) => console.log(`\x1b[35m[${n}/${total}]\x1b[0m ${msg}`),
};

// ─── Helpers ─────────────────────────────────────────────────────────────────
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function autoScroll(page, container) {
  await page.evaluate(async (sel) => {
    const el = document.querySelector(sel);
    if (!el) return;
    await new Promise((resolve) => {
      let lastH = 0;
      const timer = setInterval(() => {
        el.scrollBy(0, 600);
        if (el.scrollTop === lastH) { clearInterval(timer); resolve(); }
        lastH = el.scrollTop;
      }, 400);
    });
  }, container);
}

// ─── Core Scraper ─────────────────────────────────────────────────────────────
async function scrapeSchools(query, maxResults) {
  log.info(`Launching browser (headless: ${HEADLESS})`);
  const browser = await chromium.launch({ headless: HEADLESS });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    locale: "en-US",
    timezoneId: "Asia/Kolkata",
  });

  const page = await context.newPage();
  const schools = [];

  try {
    // ── 1. Navigate to Google Maps ──────────────────────────────────────────
    log.info("Opening Google Maps…");
    await page.goto("https://www.google.com/maps", { waitUntil: "networkidle" });
    await sleep(1500);

    // Accept cookies if prompted
    try {
      const accept = page.locator('button:has-text("Accept all"), button:has-text("Reject all")').first();
      if (await accept.isVisible({ timeout: 3000 })) {
        await accept.click();
        await sleep(1000);
      }
    } catch (_) {}

    // ── 2. Type search query ────────────────────────────────────────────────
    log.info(`Searching for: "${query}"`);
    const searchBox = page.locator('#searchboxinput');
    await searchBox.waitFor({ timeout: 10000 });
    await searchBox.fill(query);
    await page.keyboard.press("Enter");
    await sleep(3000);

    // ── 3. Wait for results panel ───────────────────────────────────────────
    const resultsPanel = 'div[role="feed"]';
    try {
      await page.waitForSelector(resultsPanel, { timeout: 10000 });
    } catch {
      log.warn("Results feed not found — trying alternate selector");
    }

    // ── 4. Scroll to load more results ──────────────────────────────────────
    log.info("Scrolling to load results…");
    let prevCount = 0;
    for (let i = 0; i < 15; i++) {
      await autoScroll(page, resultsPanel);
      await sleep(1200);
      const count = await page.locator('a[href*="/maps/place/"]').count();
      log.info(`  Loaded ${count} place links so far…`);
      if (count >= maxResults) break;
      if (count === prevCount) break; // no new items
      prevCount = count;
    }

    // ── 5. Collect place links ──────────────────────────────────────────────
    const placeLinks = await page.locator('a[href*="/maps/place/"]').all();
    const unique = [...new Set(await Promise.all(placeLinks.map((l) => l.getAttribute("href"))))];
    const targets = unique.slice(0, maxResults);
    log.success(`Found ${targets.length} place URLs to visit`);

    // ── 6. Visit each school page ───────────────────────────────────────────
    for (let i = 0; i < targets.length; i++) {
      const url = targets[i];
      log.step(i + 1, targets.length, `Scraping: ${url.substring(0, 70)}…`);

      try {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
        await sleep(2000);

        const data = await page.evaluate(() => {
          const txt = (sel) => document.querySelector(sel)?.textContent?.trim() || null;
          const attr = (sel, a) => document.querySelector(sel)?.getAttribute(a) || null;

          // Name
          const name =
            txt('h1[class*="fontHeadlineLarge"]') ||
            txt('h1[class*="DUwDvf"]') ||
            txt('h1') ||
            null;

          // Rating
          const rating = txt('span[aria-label*="stars"], span[aria-label*="star"]') ||
            txt('div[class*="fontDisplayLarge"]') || null;

          // Review count
          const reviews = txt('span[aria-label*="review"]') ||
            txt('button[jsaction*="review"]') || null;

          // Address
          const address =
            txt('button[data-item-id="address"] div[class*="fontBodyMedium"]') ||
            txt('[data-tooltip="Copy address"] + *') ||
            txt('div[class*="rogA2c"] div[class*="fontBodyMedium"]') ||
            null;

          // Phone
          const phone =
            txt('button[data-tooltip="Copy phone number"] div[class*="fontBodyMedium"]') ||
            txt('span[aria-label*="phone"]') ||
            null;

          // Website
          const website =
            attr('a[data-tooltip="Open website"]', "href") ||
            attr('a[aria-label*="website"]', "href") ||
            null;

          // Category / Type
          const category =
            txt('button[jsaction*="category"]') ||
            txt('span[class*="DkEaL"]') ||
            null;

          // Hours
          const hoursEl = document.querySelector(
            'div[aria-label*="Sunday"], div[aria-label*="Monday"], table[class*="WgFkxc"]'
          );
          const hours = hoursEl?.textContent?.replace(/\s+/g, " ").trim() || null;

          // Coordinates from URL
          const match = window.location.href.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
          const lat = match ? parseFloat(match[1]) : null;
          const lng = match ? parseFloat(match[2]) : null;

          // Google Maps URL (clean)
          const mapsUrl = window.location.href;

          return { name, rating, reviews, address, phone, website, category, hours, lat, lng, mapsUrl };
        });

        if (data.name) {
          schools.push({ ...data, scrapedAt: new Date().toISOString() });
          log.success(`  ✓ ${data.name}`);
        } else {
          log.warn(`  ✗ Could not extract name`);
        }
      } catch (err) {
        log.error(`  Failed: ${err.message}`);
      }

      await sleep(800 + Math.random() * 600); // polite delay
    }
  } finally {
    await browser.close();
  }

  return schools;
}

// ─── Output Formatter ─────────────────────────────────────────────────────────
function printTable(schools) {
  const cols = ["#", "Name", "Rating", "Address", "Phone"];
  const widths = [3, 35, 7, 40, 15];

  const hr = widths.map((w) => "─".repeat(w + 2)).join("┼");
  const row = (cells) =>
    cells.map((c, i) => ` ${String(c ?? "—").substring(0, widths[i]).padEnd(widths[i])} `).join("│");

  console.log("\n\x1b[1m" + "┌" + widths.map((w) => "─".repeat(w + 2)).join("┬") + "┐\x1b[0m");
  console.log("│" + row(cols) + "│");
  console.log("├" + hr + "┤");

  schools.forEach((s, i) => {
    console.log("│" + row([i + 1, s.name, s.rating, s.address, s.phone]) + "│");
  });

  console.log("└" + widths.map((w) => "─".repeat(w + 2)).join("┴") + "┘");
}

// ─── Main ─────────────────────────────────────────────────────────────────────
(async () => {
  console.log("\n\x1b[1m\x1b[36m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\x1b[0m");
  console.log("\x1b[1m\x1b[36m     🏫  Google Maps School Scraper\x1b[0m");
  console.log("\x1b[1m\x1b[36m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\x1b[0m\n");

  log.info(`Query   : "${QUERY}"`);
  log.info(`Max     : ${MAX} results`);
  log.info(`Output  : ${OUTPUT}`);
  log.info(`Headless: ${HEADLESS}\n`);

  const start = Date.now();

  try {
    const schools = await scrapeSchools(QUERY, MAX);

    if (schools.length === 0) {
      log.warn("No schools scraped. Try --headed to debug visually.");
      process.exit(1);
    }

    // Save JSON
    const outputPath = path.resolve(OUTPUT);
    fs.writeFileSync(outputPath, JSON.stringify(schools, null, 2));
    log.success(`Saved ${schools.length} schools → ${outputPath}`);

    // Save CSV
    const csvPath = outputPath.replace(/\.json$/, ".csv");
    const csvHeader = "Name,Rating,Reviews,Address,Phone,Website,Category,Latitude,Longitude,MapsURL,ScrapedAt";
    const csvRows = schools.map((s) =>
      [s.name, s.rating, s.reviews, s.address, s.phone, s.website, s.category, s.lat, s.lng, s.mapsUrl, s.scrapedAt]
        .map((v) => `"${(v ?? "").toString().replace(/"/g, '""')}"`)
        .join(",")
    );
    fs.writeFileSync(csvPath, [csvHeader, ...csvRows].join("\n"));
    log.success(`Saved CSV → ${csvPath}`);

    // Print table
    printTable(schools);

    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    console.log(`\n\x1b[32m✓ Done in ${elapsed}s — ${schools.length} schools scraped.\x1b[0m\n`);
  } catch (err) {
    log.error(err.message);
    console.error(err);
    process.exit(1);
  }
})();
