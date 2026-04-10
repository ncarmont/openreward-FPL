# Agent instructions — openreward-football

## Port

- **Always use port 3009** for the Next.js dev server (`npm run dev` / `npm run start`).
- Verify UI at `http://localhost:3009`.

## Parity with `openreward-future-estimation`

- Same **page layout**, **session** helpers, and **SSE simulate** pattern as the reference folder.
- **Visual theme** is **stadium / pitch / match ball** (greens, gold, pitch stripes, football orb) — not the violet “oracle” palette.
- Differences: default **`GeneralReasoning/FPL`** deployment, **`train`** split, default **max LLM turns** **24** (tight feedback loop; cap 512 for long runs), FPL copy and OpenRouter **`HTTP-Referer`** default to localhost:3009.
- **localStorage** keys match the reference app (`ofe_openrouter_key`, `ofe_openreward_key`, `ofe_model`) so keys can be reused when switching between projects on the same machine.

## Environment variables

| Variable | Purpose |
|----------|---------|
| `OPENREWARD_DEPLOYMENT` | Defaults to `GeneralReasoning/FPL` |
| `OPENROUTER_API_KEY` / `OPENREWARD_API_KEY` | Optional server-side keys |
| `NEXT_PUBLIC_APP_URL` | OpenRouter Referer (default mentions :3009) |
| `OPENREWARD_CREATE_WARMUP_MS` | Same as reference (default 12000) |
| `OPENREWARD_SESSION_URL` | Override sessions base URL |

## Do not commit secrets

- No `.env` or API keys in the repo.
