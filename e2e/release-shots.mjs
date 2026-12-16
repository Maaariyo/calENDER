// Phone screenshots for the README and release notes (demo mode), plus one "hero" image of four phones.
// Run after `npm run build`: node e2e/release-shots.mjs   ->  docs/screens/*.png
import { createRequire } from "node:module";
import { mkdir, readFile } from "node:fs/promises";
import { serve } from "./serve.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const OUT = "docs/screens";
const { server, url } = await serve("out");
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: "dark" });
const page = await ctx.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`));

async function open(path) {
  await page.goto(url + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
}
async function shot(name) {
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
async function pickGroup(name) {
  await page.getByRole("button", { name: new RegExp(name) }).first().click();
  await page.waitForTimeout(400);
}

// Home with all groups.
await open("/");
await shot("home");

// Calendar month, one group selected so the month is readable.
await open("/calendar/?view=month");
await pickGroup("Flat 4B");
await shot("calendar");

// Week view for one group: busy lanes and "free together".
await open("/calendar/?view=week");
await pickGroup("Us");
await page.evaluate(() => document.querySelector("[data-hour='17'], [data-time-grid]")?.scrollIntoView({ block: "center" }));
await shot("week");

// An event opened in the sheet.
await open("/calendar/?view=agenda");
await pickGroup("Flat 4B");
await page.getByText("House dinner").first().click();
await page.waitForTimeout(500);
await shot("event");
await page.keyboard.press("Escape");

// A group's page.
await open("/groups/");
const href = await page.locator('a[href*="/group/?id="]').first().getAttribute("href");
await open(href);
await shot("group");

// Together: goals, then Find a time for Us.
await open("/together/?tab=goals");
await pickGroup("All groups");
await shot("together");
await open("/together/?tab=find");
await pickGroup("Us");
await page.waitForTimeout(600);
const results = page.getByText(/Best time/i).first();
if (await results.count()) await results.scrollIntoViewIfNeeded();
await shot("find");

// Lists: open the Chores list.
await open("/lists/");
await pickGroup("Flat 4B");
await page.getByText("Chores").first().click();
await page.waitForTimeout(500);
await shot("lists");

await open("/settings/");
await shot("settings");

// Hero: four phones side by side on black, with captions.
const phones = [
  ["home", "Your day across every group"],
  ["week", "See who's busy, and when you're all free"],
  ["find", "Find a time for up to 6 people"],
  ["group", "Groups of 2–6, invite by link"],
];
const imgs = await Promise.all(phones.map(async ([n]) => `data:image/png;base64,${(await readFile(`${OUT}/${n}.png`)).toString("base64")}`));
const hero = await browser.newPage({ viewport: { width: 1800, height: 1060 }, deviceScaleFactor: 1 });
await hero.setContent(`<!doctype html><html><body style="margin:0;background:#000;font-family:system-ui,sans-serif;color:#f4f4f5">
  <div style="padding:44px 60px 0;display:flex;align-items:baseline;gap:18px">
    <div style="font-size:44px;font-weight:800;letter-spacing:-0.5px">Groupy</div>
    <div style="font-size:22px;color:#a1a1aa">One calendar for your people · couples, flatmates, families and friend groups of up to 6</div>
  </div>
  <div style="display:flex;gap:40px;justify-content:center;padding:36px 40px 0">
    ${phones
      .map(
        ([, cap], i) => `<figure style="margin:0;width:380px;text-align:center">
      <div style="border:2px solid #232329;border-radius:44px;padding:10px;background:#0a0a0c">
        <img src="${imgs[i]}" style="width:100%;border-radius:34px;display:block" />
      </div>
      <figcaption style="margin-top:16px;font-size:20px;font-weight:700">${cap}</figcaption>
    </figure>`,
      )
      .join("")}
  </div></body></html>`);
await hero.waitForTimeout(300);
await hero.screenshot({ path: `${OUT}/hero.png`, fullPage: true });

await browser.close();
server.close();
console.log(problems.length ? `PROBLEMS:\n${[...new Set(problems)].join("\n")}` : `Saved ${phones.length} + 9 screenshots to ${OUT}/ with no errors.`);
