/**
 * Finds interface text that is still in English when the app runs in another language.
 * Opens each page with the language cookie set and lists visible text with Latin words, skipping user content
 * (anything inside <bdi>, [dir=auto], [data-user-content], form fields and code).
 *
 * Usage (web on :3100 and API running):
 *   node scripts/i18n-audit.mjs --locale ar [--base http://localhost:3100] [--out report.json]
 * Signs in with the local demo accounts (development only).
 */
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : def; };
const LOCALE = arg("locale", "ar");
const BASE = arg("base", "http://localhost:3100");
const OUT = arg("out", null);
const PASSWORD = "VybeDemo2026!"; // local demo accounts only

const PUBLIC = ["/", "/feed", "/discover", "/competitions", "/winners", "/champions", "/creators", "/communities", "/trends", "/local", "/live", "/support", "/login", "/register", "/b/brew-lab-coffee", "/b/brew-lab-coffee?tab=about"];
const PERSONAL = ["/me", "/me/settings", "/me/rewards", "/me/bookings", "/me/loyalty", "/me/earnings", "/notifications", "/inbox", "/create"];
const BUSINESS = ["", "/profile", "/verification", "/passport", "/growth", "/team", "/activity", "/content", "/stories", "/products", "/analytics", "/competitions", "/fulfillment", "/ads", "/conversions", "/loyalty", "/creators", "/affiliates", "/broadcasts", "/communities", "/inbox", "/customers", "/bookings", "/support", "/live", "/billing"];

// Words that are fine untranslated: brand names and codes.
const ALLOW = /^(VYBE|BUSINESS|Studio|VYBE Studio|MyMemory|LibreTranslate|iOS|Android|QR|URL|ID|CSV|PDF|OK|AED|USD|GBP|EUR|PKR|INR|BRL|ILS|SAR|DHL|UPS|FedEx|TikTok|Instagram|YouTube|WhatsApp|Google|Apple|Stripe|@[\w.]+|#\w+|[\w.+-]+@[\w.-]+|https?:\/\/\S+|[\w-]+\.(com|example|co|io|app)\S*)$/i;

async function signIn(context, email) {
  const res = await context.request.post(`${BASE}/api/v1/auth/login`, { data: { email, password: PASSWORD }, headers: { origin: BASE } });
  if (!res.ok()) throw new Error(`login ${email}: ${res.status()}`);
}

async function collect(page) {
  return page.evaluate((allowSrc) => {
    const allow = new RegExp(allowSrc, "i");
    const skip = (el) => el.closest("bdi, [dir=auto], [data-user-content], input, textarea, select, code, pre, script, style, noscript, svg, [aria-hidden=true], nextjs-portal");
    const out = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      const text = (n.textContent ?? "").replace(/\s+/g, " ").trim();
      if (!text || !n.parentElement || skip(n.parentElement)) continue;
      const style = getComputedStyle(n.parentElement);
      if (style.display === "none" || style.visibility === "hidden") continue;
      // Latin words of 2+ letters that aren't allowed names.
      const words = text.match(/[A-Za-z][A-Za-z'’]+/g) ?? [];
      if (!words.length || allow.test(text) || words.every((w) => allow.test(w))) continue;
      out.add(text.slice(0, 160));
    }
    for (const el of document.querySelectorAll("[placeholder], [aria-label], [title]")) {
      if (skip(el.parentElement ?? el) && !["INPUT", "TEXTAREA"].includes(el.tagName)) continue;
      for (const attr of ["placeholder", "aria-label", "title"]) {
        const v = el.getAttribute(attr)?.trim();
        if (v && /[A-Za-z]{2,}/.test(v) && !allow.test(v)) out.add(`[${attr}] ${v.slice(0, 140)}`);
      }
    }
    return [...out];
  }, ALLOW.source);
}

async function auditAs(browser, email, paths) {
  const context = await browser.newContext({ locale: "en-US" });
  await context.addCookies([{ name: "vybe_locale", value: LOCALE, url: BASE }]);
  if (email) await signIn(context, email);
  const page = await context.newPage();
  const report = {};
  for (const p of paths) {
    try {
      await page.goto(BASE + p, { waitUntil: "networkidle", timeout: 45_000 });
      const found = await collect(page);
      if (found.length) report[p] = found;
    } catch (e) {
      report[p] = [`!! failed to load: ${e.message.split("\n")[0]}`];
    }
  }
  await context.close();
  return report;
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const report = { locale: LOCALE, pages: {} };
Object.assign(report.pages, await auditAs(browser, null, PUBLIC));
Object.assign(report.pages, await auditAs(browser, "compete@example.com", PERSONAL));
// Studio pages for Brew Lab Coffee (owner)
const ctx = await browser.newContext();
await signIn(ctx, "marco@brewlab.example");
const me = await (await ctx.request.get(`${BASE}/api/v1/me`)).json();
await ctx.close();
const biz = me.user.memberships[0].business.id;
Object.assign(report.pages, await auditAs(browser, "marco@brewlab.example", BUSINESS.map((p) => `/studio/${biz}${p}`)));
await browser.close();

const all = new Map();
for (const [p, list] of Object.entries(report.pages)) for (const t of list) all.set(t, [...(all.get(t) ?? []), p]);
const unique = [...all.keys()].sort();
console.log(`${LOCALE}: ${unique.length} distinct English strings on ${Object.keys(report.pages).length} pages`);
for (const t of unique.slice(0, Number(arg("show", "60")))) console.log(`  ${t}   (${all.get(t).length} page${all.get(t).length > 1 ? "s" : ""})`);
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ ...report, unique: Object.fromEntries([...all.entries()]) }, null, 1));
