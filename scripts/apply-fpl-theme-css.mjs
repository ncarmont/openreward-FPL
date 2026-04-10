#!/usr/bin/env node
/**
 * Rewrites globals.css from the oracle/violet palette to FPL stadium / pitch theme.
 * Run from repo root: node scripts/apply-fpl-theme-css.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const cssPath = join(__dirname, "../src/app/globals.css");

let s = readFileSync(cssPath, "utf8");

const pairs = [
  ["rgba(139, 92, 246,", "rgba(22, 163, 74,"],
  ["rgba(167, 139, 250,", "rgba(52, 211, 153,"],
  ["rgba(192, 132, 252,", "rgba(250, 204, 21,"],
  ["rgba(76, 29, 149,", "rgba(6, 78, 59,"],
  ["rgba(88, 28, 135,", "rgba(21, 128, 61,"],
  ["rgba(5, 2, 15,", "rgba(2, 12, 8,"],
  ["#050208", "#030806"],
  ["#12121a", "#0f2918"],
  ["#4a4a58", "#1e3a2e"],
];

for (const [a, b] of pairs) {
  s = s.split(a).join(b);
}

/* Root + body: pitch under floodlights */
s = s.replace(
  /:root \{[^}]+\}/s,
  `:root {
  --bg: #030806;
  --bg2: #05140c;
  --glass: rgba(255, 255, 255, 0.04);
  --glass-border: rgba(255, 255, 255, 0.09);
  --accent: #eab308;
  --accent-dim: #ca8a04;
  --accent-glow: rgba(234, 179, 8, 0.28);
  --cyan: #4ade80;
  --pitch-line: rgba(255, 255, 255, 0.14);
  --text: #f0fdf4;
  --text-muted: #94a89a;
  --text-dim: #4b5f52;
}`,
);

s = s.replace(
  /body \{[^}]+\}/s,
  `body {
  background:
    radial-gradient(ellipse 100% 55% at 50% -18%, rgba(34, 197, 94, 0.18), transparent 52%),
    radial-gradient(ellipse 80% 45% at 100% 15%, rgba(234, 179, 8, 0.08), transparent 48%),
    radial-gradient(ellipse 70% 50% at 0% 85%, rgba(6, 95, 70, 0.12), transparent 45%),
    linear-gradient(180deg, #04120a 0%, #030806 45%, #020604 100%);
  color: var(--text);
  font-family: var(--font-geist-sans), system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
  min-height: 100vh;
}`,
);

/* Pitch stripes instead of abstract grid */
s = s.replace(
  /\.forecast-grid \{[^}]+\}/s,
  `.forecast-grid {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  background-image: repeating-linear-gradient(
      0deg,
      transparent,
      transparent 44px,
      rgba(255, 255, 255, 0.035) 44px,
      rgba(255, 255, 255, 0.035) 46px
    ),
    linear-gradient(rgba(255, 255, 255, 0.018) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.018) 1px, transparent 1px);
  background-size: 100% 100%, 56px 56px, 56px 56px;
  mask-image: radial-gradient(ellipse 72% 58% at 50% 38%, black, transparent);
}`,
);

writeFileSync(cssPath, s);
console.log("Updated", cssPath);
