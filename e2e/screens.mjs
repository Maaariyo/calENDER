// Screenshots every screen in demo mode (phone + desktop) and reports console errors, page errors and
// failed requests. Run after `npm run build`: node e2e/screens.mjs [outDir]
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { serve } from "./serve.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const OUT = process.argv[2] ?? "e2e/.shots";
const PAGES = [
  ["home", "/"],
  ["calendar-month", "/calendar/?view=month"],
  ["calendar-week", "/calendar/?view=week"],
  ["calendar-day", "/calendar/?view=day"],
  ["calendar-agenda", "/calendar/?view=agenda"],
  ["lists", "/lists/"],
  ["together-goals", "/together/?tab=goals"],
  ["together-milestones", "/together/?tab=milestones"],
  ["together-find", "/together/?tab=find"],
  ["groups", "/groups/"],
  ["groups-join", "/groups/?join=demo-book-club"],
  ["settings", "/settings/"],
];

const { server, url } = await serve("out");
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const problems = [];
for (const [device, viewport] of [["phone", { width: 390, height: 844 }], ["desktop", { width: 1280, height: 860 }]]) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: "dark" });
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && problems.push(`[${device}] console: ${m.text()}`));
  page.on("pageerror", (e) => problems.push(`[${device}] pageerror: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`[${device}] requestfailed: ${r.url()} ${r.failure()?.errorText}`));
  for (const [name, path] of PAGES) {
    await page.goto(url + path, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${device}-${name}.png`, fullPage: device === "phone" });
  }
  // The group page needs a real id from the demo data.
  await page.goto(url + "/groups/", { waitUntil: "networkidle" });
  const href = await page.locator('a[href*="/group/?id="]').first().getAttribute("href").catch(() => null);
  if (href) {
    await page.goto(url + href, { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${device}-group.png`, fullPage: device === "phone" });
  } else problems.push(`[${device}] no group link found on /groups/`);
  await ctx.close();
}
await browser.close();
server.close();
console.log(problems.length ? `PROBLEMS (${problems.length}):\n` + [...new Set(problems)].join("\n") : "No console errors, page errors or failed requests.");
