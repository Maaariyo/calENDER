// Checks that vercel.json (Vercel) and public/_headers (Cloudflare Pages, Netlify) send exactly the
// same response headers, and that the Content-Security-Policy still allows what Groupy needs.
// Run: node scripts/check-headers.mjs   (CI runs it on every push and pull request)
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Vercel "source" patterns used here, written the _headers way: "/(.*)" -> "/*". */
function vercelSourceToPath(source) {
  const path = source.replace(/\(\.\*\)$/, "*");
  if (/[()[\]{}+?$^|\\]/.test(path)) throw new Error(`vercel.json: can't compare the pattern ${source}; use a plain path or one ending in (.*).`);
  return path;
}

function fromVercel(json) {
  const lines = [];
  for (const rule of json.headers ?? []) {
    const path = vercelSourceToPath(rule.source);
    for (const h of rule.headers) lines.push(`${path} ${h.key}: ${h.value}`);
  }
  return lines;
}

function fromHeadersFile(text) {
  const lines = [];
  let path = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      path = raw.trim();
      continue;
    }
    if (!path) throw new Error(`public/_headers: header before any path: ${raw.trim()}`);
    const i = raw.indexOf(":");
    if (i < 0) throw new Error(`public/_headers: not "Name: value": ${raw.trim()}`);
    lines.push(`${path} ${raw.slice(0, i).trim()}: ${raw.slice(i + 1).trim()}`);
  }
  return lines;
}

/** The parts of the policy the app depends on (Supabase over https and wss) or that protect it. */
function checkCsp(lines) {
  const problems = [];
  const csp = lines.find((l) => l.startsWith("/* Content-Security-Policy: "));
  if (!csp) return ["no Content-Security-Policy for /*"];
  const directives = new Map(
    csp
      .slice("/* Content-Security-Policy: ".length)
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .filter((d) => d[0])
      .map(([name, ...values]) => [name, values]),
  );
  const need = {
    "connect-src": ["'self'", "https://*.supabase.co", "wss://*.supabase.co"],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "worker-src": ["'self'"],
  };
  for (const [name, values] of Object.entries(need)) {
    for (const v of values) if (!directives.get(name)?.includes(v)) problems.push(`CSP ${name} should include ${v}`);
  }
  return problems;
}

const vercel = fromVercel(JSON.parse(await readFile(join(ROOT, "vercel.json"), "utf8")));
const headersFile = fromHeadersFile(await readFile(join(ROOT, "public/_headers"), "utf8"));

const onlyVercel = vercel.filter((l) => !headersFile.includes(l));
const onlyHeaders = headersFile.filter((l) => !vercel.includes(l));
const problems = [
  ...onlyVercel.map((l) => `only in vercel.json:     ${l}`),
  ...onlyHeaders.map((l) => `only in public/_headers: ${l}`),
  ...checkCsp(vercel),
];

if (problems.length) {
  console.error(`Header check failed:\n${problems.join("\n")}`);
  process.exit(1);
}
console.log(`vercel.json and public/_headers match (${vercel.length} headers).`);
