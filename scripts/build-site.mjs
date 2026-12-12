import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const outputRoot = resolve(projectRoot, "dist");
const serverRoot = resolve(outputRoot, "server");

const files = {
  "/": { path: "index.html", type: "text/html; charset=utf-8", cache: "no-cache" },
  "/index.html": { path: "index.html", type: "text/html; charset=utf-8", cache: "no-cache" },
  "/config.js": { path: "config.js", type: "text/javascript; charset=utf-8", cache: "public, max-age=300" },
  "/data/live-data.json": { path: "data/live-data.json", type: "application/json; charset=utf-8", cache: "public, max-age=300" },
  "/data/analysis-snapshot.json": { path: "data/analysis-snapshot.json", type: "application/json; charset=utf-8", cache: "public, max-age=300" }
};

const assets = {};
for (const [route, file] of Object.entries(files)) {
  assets[route] = {
    body: await readFile(resolve(projectRoot, file.path), "utf8"),
    type: file.type,
    cache: file.cache
  };
}

const worker = `const assets = ${JSON.stringify(assets)};

const securityHeaders = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://*.supabase.co; img-src 'self' data:; font-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY"
};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const asset = assets[url.pathname];
    if (!asset) return new Response("Not found", { status: 404, headers: securityHeaders });
    const headers = { ...securityHeaders, "Content-Type": asset.type, "Cache-Control": asset.cache };
    if (request.method === "HEAD") return new Response(null, { status: 200, headers });
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { ...securityHeaders, Allow: "GET, HEAD" } });
    return new Response(asset.body, { status: 200, headers });
  }
};
`;

await rm(outputRoot, { recursive: true, force: true });
await mkdir(serverRoot, { recursive: true });
await writeFile(resolve(serverRoot, "index.js"), worker);
console.log(`Built JoTrAn.AI with ${Object.keys(assets).length} hosted routes.`);
