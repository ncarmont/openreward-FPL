# openreward-FPL

`openreward-football` is a Next.js app for running live OpenReward FPL simulations with streamed traces from the model, environment tools, and reward loop.

## Local development

```bash
npm install
npm run dev
```

Open the app at `http://localhost:3009`.

## Security notes

- `.env` files are gitignored and must never be committed.
- Browser-entered API keys are kept in memory for the current tab and are not persisted in `localStorage`.
- Server-side fallback keys are disabled by default. To allow the server to use `OPENROUTER_API_KEY` and `OPENREWARD_API_KEY`, set:

```bash
OPENREWARD_ALLOW_SERVER_KEYS=true
```

- If you enable server-side fallback keys on a public deployment, add your own authentication and rate-limiting before exposing the app publicly.

## Environment variables

```bash
OPENREWARD_DEPLOYMENT=GeneralReasoning/FPL
NEXT_PUBLIC_APP_URL=http://localhost:3009
OPENROUTER_API_KEY=
OPENREWARD_API_KEY=
OPENREWARD_ALLOW_SERVER_KEYS=false
```

## Verify OpenReward connectivity

```bash
OPENREWARD_API_KEY=or_... npm run verify:openreward
```
