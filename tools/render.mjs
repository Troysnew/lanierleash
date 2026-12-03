// Render any server-built page locally, without the database (places and events come from data/*.csv).
//   node tools/render.mjs /dog-friendly/cumming/            -> prints the HTML
//   node tools/render.mjs /sitemap.xml --status             -> prints just the status code
// Follows the rewrites in vercel.json, so the URL is the same one visitors use.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;

export async function render(url) {
  const u = new URL(url, "https://lanierleash.com");
  const rewrites = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8")).rewrites || [];
  let dest = null;
  for (const r of rewrites) {
    const names = [];
    const rx = new RegExp("^" + r.source.replace(/\./g, "\\.").replace(/:(\w+)(\(([^)]*)\))?/g, (_, n, __, pat) => { names.push(n); return "(" + (pat || "[^/]+") + ")"; }) + "$");
    const m = rx.exec(u.pathname);
    if (!m) continue;
    dest = r.destination; names.forEach((n, i) => { dest = dest.split(":" + n).join(m[i + 1]); });
    break;
  }
  if (!dest) {
    const f = path.join(ROOT, u.pathname, u.pathname.endsWith("/") ? "index.html" : "");
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return { status: 200, headers: {}, body: fs.readFileSync(f, "utf8") };
    if (!u.pathname.startsWith("/api/")) return { status: 404, headers: {}, body: "" };
    dest = u.pathname;
  }
  const d = new URL(dest, "https://lanierleash.com");
  for (const [k, v] of u.searchParams) if (!d.searchParams.has(k)) d.searchParams.set(k, v);
  const mod = await import(pathToFileURL(path.join(ROOT, d.pathname.replace(/\/$/, "") + ".js")).href);
  const req = { method: "GET", url: d.pathname + d.search, query: Object.fromEntries(d.searchParams), headers: { "x-forwarded-for": "127.0.0.1" } };
  const res = { statusCode: 200, headers: {}, body: "", setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, getHeader(k) { return this.headers[k.toLowerCase()]; }, end(b) { this.body = b == null ? "" : String(b); this.done = true; }, writeHead(s, h) { this.statusCode = s; Object.assign(this.headers, h || {}); } };
  await mod.default(req, res);
  return { status: res.statusCode, headers: res.headers, body: res.body };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(ROOT, "tools/render.mjs")) {
  const r = await render(process.argv[2] || "/");
  if (process.argv.includes("--status")) console.log(r.status); else process.stdout.write(r.body);
}
