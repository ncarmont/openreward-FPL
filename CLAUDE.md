# openreward-football — Claude / agent notes

Mirrors **`openreward-future-estimation`** (Magic LLM 8 Ball): same OpenReward session flow, same UI/CSS, same `POST /api/simulate` + SSE trace stream. Deployment defaults to **`GeneralReasoning/FPL`** (`OPENREWARD_DEPLOYMENT` overrides).

## Dev server port (required)

- Run with `npm run dev` — **port 3009** (see `package.json`).
- **Do not** use port **3000** for this app. Use **http://localhost:3009** for manual testing.
- For OpenRouter `HTTP-Referer`, set `NEXT_PUBLIC_APP_URL=http://localhost:3009` in `.env.local` if needed (same pattern as future-estimation’s 3008).

## Keys (same as reference app)

- **OpenRouter**: API key from [openrouter.ai/keys](https://openrouter.ai/keys) — commonly `sk-or-v1-…`.
- **OpenReward**: API key from [openreward.ai/keys](https://openreward.ai/keys).
- Optional server env: `OPENROUTER_API_KEY`, `OPENREWARD_API_KEY` so the UI can omit keys.

## Verify OpenReward connectivity

```bash
OPENREWARD_API_KEY=or_... npm run verify:openreward
```

Uses `OPENREWARD_DEPLOYMENT` (default `GeneralReasoning/FPL`).
