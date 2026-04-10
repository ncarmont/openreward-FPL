#!/usr/bin/env node
/**
 * HTTP smoke test (no API keys). Run against a running dev or start server.
 * Usage: BASE_URL=http://127.0.0.1:3009 node scripts/smoke-http.mjs
 */
const BASE = process.env.BASE_URL?.replace(/\/$/, "") || "http://127.0.0.1:3009";

async function main() {
  const r1 = await fetch(`${BASE}/`);
  if (!r1.ok) throw new Error(`GET / expected 200, got ${r1.status}`);
  const html = await r1.text();
  if (!html.includes("__next") && !html.includes("next")) {
    throw new Error("GET / body does not look like Next.js HTML");
  }

  const r2 = await fetch(`${BASE}/api/simulate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (r2.status !== 400) {
    throw new Error(`POST /api/simulate without keys expected 400, got ${r2.status}`);
  }
  const j = await r2.json();
  if (!String(j.error || "").includes("openRouterKey")) {
    throw new Error(`Unexpected error body: ${JSON.stringify(j)}`);
  }

  console.log("smoke-http: OK", BASE);
}

main().catch((e) => {
  console.error("smoke-http: FAIL", e.message);
  process.exit(1);
});
