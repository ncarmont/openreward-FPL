/**
 * Human-readable guidance for common OpenReward session errors.
 * Official client behavior: openreward Python SDK `AsyncSession._post_create`.
 */

export function explainInitFailure(httpStatus: number, bodyText: string): string {
  const lower = bodyText.toLowerCase();
  const lines: string[] = [];

  if (httpStatus === 401) {
    lines.push(
      "Authentication failed. Create a key at https://openreward.ai/keys and paste it exactly (no extra spaces).",
    );
    return lines.join("\n");
  }

  if (httpStatus === 404 || lower.includes("deployment not found")) {
    lines.push(
      'Deployment not found. The name is case-sensitive and must match the card on openreward.ai (e.g. `GeneralReasoning/FPL`).',
    );
    return lines.join("\n");
  }

  if (
    httpStatus === 502 ||
    httpStatus === 503 ||
    httpStatus === 504 ||
    lower.includes("upstream")
  ) {
    lines.push(
      "What this means: OpenReward’s session service accepted your API key, but the request to the environment upstream failed or timed out. This is not your OpenRouter key, and it is not caused by having credits (billing shows Environment spend is separate from this gateway error).",
    );
    lines.push("");
    lines.push("What to try:");
    lines.push(
      "1) Wait 2–5 minutes and click Run again — sandboxes and routing can return transient 502s during load or cold start.",
    );
    lines.push(
      "2) Change task index (e.g. 1, 2, 3) or switch split (validation / test).",
    );
    lines.push(
      "3) Confirm you are using a current API key from https://openreward.ai/keys with access to public environments.",
    );
    lines.push(
      "4) Compare with the official Python flow: https://docs.openreward.ai/quickstart — if that also fails, the issue is upstream.",
    );
    lines.push(
      "5) On the environment’s OpenReward page, open Deployments → Runtime Logs (see https://docs.openreward.ai/environments/debugging-environments) for crashes, OOM, or failed startup.",
    );
    lines.push(
      "6) FPL may still be cold-starting its sandbox or data/runtime. This app waits OPENREWARD_CREATE_WARMUP_MS (default 12s) after create_session before POST /create; increase if needed if cold starts remain flaky.",
    );
    return lines.join("\n");
  }

  if (httpStatus === 429) {
    lines.push(
      "Rate limited. Wait a minute and reduce how often you start new sessions.",
    );
    return lines.join("\n");
  }

  lines.push(
    `HTTP ${httpStatus}. See the response body below; it may contain a machine-readable "detail" from OpenReward.`,
  );
  return lines.join("\n");
}
