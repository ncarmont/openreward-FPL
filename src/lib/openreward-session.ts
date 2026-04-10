import type OpenAI from "openai";

/** OpenReward hosted session API (`OPENREWARD_SESSION_URL` overrides Python’s default). */
export function getSessionsBase(): string {
  const u = process.env.OPENREWARD_SESSION_URL?.trim();
  if (u) return u.replace(/\/$/, "");
  return "https://sessions.openreward.ai";
}

/** @deprecated use getSessionsBase() */
export const SESSIONS_BASE = "https://sessions.openreward.ai";

export const DEFAULT_SDK_UA = "openreward-sdk/0.1.87";

export function orHeaders(
  apiKey: string,
  deployment: string,
  sid?: string,
): Record<string, string> {
  const h: Record<string, string> = {
    "X-API-Key": apiKey,
    "X-Deployment": deployment,
    "User-Agent": DEFAULT_SDK_UA,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (sid) h["X-Session-ID"] = sid;
  return h;
}

/** `OpenForecaster` from `aashay96/OpenForecaster` — matches Python `AsyncEnvironment` / `Task.environment_name`. */
export function deploymentShortName(deployment: string): string {
  const i = deployment.indexOf("/");
  return i >= 0 ? deployment.slice(i + 1) : deployment;
}

/** ORS `Environment.name().lower()` registry key (e.g. OpenForecaster → openforecaster). */
export function orsEnvSlug(deployment: string): string {
  return deploymentShortName(deployment).toLowerCase();
}

function sessionsUrl(path: string): string {
  return `${getSessionsBase()}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Per-request ceiling (hang protection). Fast 502s return immediately; keep below route maxDuration. */
const CREATE_FETCH_TIMEOUT_MS = 75_000;
const MATRIX_FETCH_TIMEOUT_MS = 45_000;

function mergeAbort(parent: AbortSignal, ms: number): AbortSignal {
  if (typeof AbortSignal !== "undefined" && "any" in AbortSignal) {
    return AbortSignal.any([parent, AbortSignal.timeout(ms)]);
  }
  return parent;
}

/**
 * Tear down an ephemeral matrix session (Python SDK: POST /delete_session after matrix calls).
 */
export async function deleteSession(
  apiKey: string,
  deployment: string,
  sid: string,
  signal: AbortSignal,
): Promise<void> {
  try {
    await fetch(sessionsUrl("/delete_session"), {
      method: "POST",
      headers: orHeaders(apiKey, deployment, sid),
      signal,
    });
  } catch {
    /* ignore */
  }
}

/**
 * Resolve task JSON exactly like Python `AsyncEnvironment.get_task`:
 * ephemeral `create_session` → `POST /task` → `delete_session` (`matrix_sid_provider`).
 * You must NOT call `POST /task` on the long-lived agent session used for `/create`.
 */
export type MatrixTaskFetchResult = {
  task: {
    task_spec: unknown;
    env_name: string;
    pathUsed?: string;
    promptText?: string;
  } | null;
  /** Human-readable trace for UI when matrix returns no task. */
  log: string;
};

const MATRIX_RETRYABLE = new Set([429, 500, 502, 503, 504]);

function textFromBlocks(
  blocks: Array<{ type?: string; text?: string }> | undefined,
): string | undefined {
  if (!blocks?.length) return undefined;
  const preferred = blocks.find(
    (b) => b?.type === "text" && typeof b.text === "string" && b.text.trim(),
  )?.text;
  if (preferred?.trim()) return preferred.trim();
  const joined = blocks
    .map((b) => (typeof b?.text === "string" ? b.text.trim() : ""))
    .filter(Boolean)
    .join("\n\n");
  return joined.trim() || undefined;
}

function extractPromptCandidate(task: unknown, data?: Record<string, unknown>): string | undefined {
  const root = data ?? {};
  const direct = [
    root.prompt,
    root.messages,
    root.blocks,
    task,
    (task as { prompt?: unknown } | null)?.prompt,
    (task as { messages?: unknown } | null)?.messages,
    (task as { blocks?: unknown } | null)?.blocks,
  ];

  for (const candidate of direct) {
    if (Array.isArray(candidate)) {
      const text = textFromBlocks(
        candidate as Array<{ type?: string; text?: string }>,
      );
      if (text) return text;
    }
  }

  const stringFields = [
    root.prompt_text,
    root.instructions,
    root.description,
    (task as { prompt_text?: unknown } | null)?.prompt_text,
    (task as { instructions?: unknown } | null)?.instructions,
    (task as { description?: unknown } | null)?.description,
  ];

  for (const field of stringFields) {
    if (typeof field === "string" && field.trim()) return field.trim();
  }

  return undefined;
}

/**
 * Resolve a single task via the matrix session (Python: `AsyncEnvironment.get_task`).
 * Tries `POST /{ors_slug}/task` first (ORS registry uses `cls.name().lower()`), then `POST /task`,
 * then other casings. Retries transient 5xx per path (OpenForecaster cold-starts can spike).
 */
export async function fetchTaskSpecMatrixEphemeral(
  apiKey: string,
  deployment: string,
  split: string,
  index: number,
  signal: AbortSignal,
): Promise<MatrixTaskFetchResult> {
  const lines: string[] = [];
  let ephemeralSid: string | null = null;
  try {
    ephemeralSid = await createSession(apiKey, deployment, signal);
    const short = deploymentShortName(deployment);
    const slug = orsEnvSlug(deployment);
    const pathCandidates = [
      `/${slug}/task`,
      "/task",
      `/${short}/task`,
      `/${short.toLowerCase()}/task`,
    ];
    const seen = new Set<string>();

    for (const path of pathCandidates) {
      if (seen.has(path)) continue;
      seen.add(path);

      const maxPathAttempts = 4;
      for (let pa = 0; pa < maxPathAttempts; pa++) {
        if (signal.aborted) {
          return { task: null, log: lines.join("\n") || "Aborted" };
        }
        if (pa > 0) {
          const wait = 2000 * pa;
          lines.push(`Backoff ${wait}ms before retry ${path} (matrix)…`);
          await new Promise((r) => setTimeout(r, wait));
        }

        const res = await fetch(sessionsUrl(path), {
          method: "POST",
          headers: orHeaders(apiKey, deployment, ephemeralSid),
          body: JSON.stringify({ split, index }),
          signal: mergeAbort(signal, MATRIX_FETCH_TIMEOUT_MS),
        });
        const raw = await res.text();
        if (!res.ok) {
          lines.push(
            `${path}: HTTP ${res.status} ${raw.slice(0, 280)}${raw.length > 280 ? "…" : ""}`,
          );
          if (MATRIX_RETRYABLE.has(res.status) && pa < maxPathAttempts - 1) {
            continue;
          }
          break;
        }
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          lines.push(`${path}: non-JSON body (${raw.slice(0, 120)}…)`);
          break;
        }
        let task: unknown =
          data.task ?? data.task_spec ?? null;
        if (task == null && Array.isArray(data.tasks) && data.tasks.length > index) {
          task = data.tasks[index];
        }
        if (task == null) {
          lines.push(`${path}: 200 but no task key (has keys: ${Object.keys(data).join(", ")})`);
          break;
        }

        const envName =
          typeof data.env_name === "string" && data.env_name
            ? data.env_name
            : deploymentShortName(deployment);
        const promptText = extractPromptCandidate(task, data);
        return {
          task: { task_spec: task, env_name: envName, pathUsed: path, promptText },
          log: lines.join("\n"),
        };
      }
    }
    return { task: null, log: lines.join("\n") || "No matrix path returned a task." };
  } finally {
    if (ephemeralSid) {
      await deleteSession(apiKey, deployment, ephemeralSid, signal);
    }
  }
}

export async function createSession(
  apiKey: string,
  deployment: string,
  signal: AbortSignal,
): Promise<string> {
  const res = await fetch(sessionsUrl("/create_session"), {
    method: "POST",
    headers: {
      "X-API-Key": apiKey,
      "X-Deployment": deployment,
      "User-Agent": DEFAULT_SDK_UA,
      Accept: "text/event-stream",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({}),
    signal,
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Session creation failed (${res.status}): ${body.slice(0, 400)}`);
  }

  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let sid: string | null = null;

  while (!sid) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    let currentEvent = "";
    for (const line of lines) {
      if (line.startsWith("event:")) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        const ev = currentEvent;
        if (ev === "task_id" || ev === "session_id") {
          sid = line.slice(5).trim();
          break;
        }
      }
    }
  }

  reader.cancel().catch(() => {});
  if (!sid) throw new Error("No session ID returned from OpenReward");
  return sid;
}

export function startPing(
  apiKey: string,
  deployment: string,
  sid: string,
): ReturnType<typeof setInterval> {
  return setInterval(async () => {
    try {
      await fetch(sessionsUrl("/ping"), {
        method: "POST",
        headers: orHeaders(apiKey, deployment, sid),
      });
    } catch {
      /* ignore */
    }
  }, 10_000);
}

/** HTTP statuses we treat as transient (OpenReward / upstream warming up). */
const INIT_RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);

export type InitTaskProgress =
  | {
      kind: "task_fetch";
      ok: boolean;
      detail?: string;
    }
  | {
      kind: "create_try";
      mode:
        | "task_spec"
        | "split_index"
        | "split_index_env";
    }
  | {
      kind: "before_retry";
      attempt: number;
      maxAttempts: number;
      nextWaitMs: number;
      previousStatus: number;
      previousBody: string;
    }
  | {
      kind: "attempt_result";
      attempt: number;
      maxAttempts: number;
      httpStatus: number;
      bodyText: string;
      willRetry: boolean;
      mode?: "task_spec" | "split_index" | "split_index_env";
    }
  | {
      kind: "success";
      attempt: number;
      maxAttempts: number;
      mode:
        | "task_spec"
        | "split_index"
        | "split_index_env";
    };

/**
 * Binds split/index to the **agent** session via POST /create (`AsyncSession._post_create`).
 * Pass `preResolved` from `fetchTaskSpecMatrixEphemeral` so `/create` can try
 * `{ task_spec, env_name }` first, then `{ split, index, env_name? }` (explicit env helps
 * some multi-class deployments), then `{ split, index }` only.
 */
export async function initTask(
  apiKey: string,
  deployment: string,
  sid: string,
  split: string,
  index: number,
  signal: AbortSignal,
  onProgress?: (p: InitTaskProgress) => void,
  maxAttempts = 20,
  preResolved: { task_spec: unknown; env_name: string } | null = null,
): Promise<void> {
  const resolved = preResolved;

  const shortName = deploymentShortName(deployment);
  const shortLower = shortName.toLowerCase();

  const buildBodies = (): Array<{
    body: Record<string, unknown>;
    mode: "task_spec" | "split_index" | "split_index_env";
  }> => {
    const out: Array<{
      body: Record<string, unknown>;
      mode: "task_spec" | "split_index" | "split_index_env";
    }> = [];
    if (resolved) {
      out.push({
        body: {
          task_spec: resolved.task_spec,
          env_name: resolved.env_name,
        },
        mode: "task_spec",
      });
    }
    // AsyncSession._post_create: split+index only when variant is None; with a variant,
    // it also sends env_name. Hosted deployments with multiple ORS classes may need an
    // explicit env_name — try before plain { split, index } (matches CreateSession schema).
    // Plain { split, index } matches Python AsyncSession when variant is None — try before
    // env_name so we don’t send redundant fields the proxy might mishandle.
    out.push({ body: { split, index }, mode: "split_index" });
    const envNames =
      shortName === shortLower ? [shortName] : [shortName, shortLower];
    for (const env_name of envNames) {
      out.push({
        body: { split, index, env_name },
        mode: "split_index_env",
      });
    }
    return out;
  };

  let lastStatus = 0;
  let lastBody = "";

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      const nextWaitMs = Math.min(2500 * attempt, 25_000);
      onProgress?.({
        kind: "before_retry",
        attempt,
        maxAttempts,
        nextWaitMs,
        previousStatus: lastStatus,
        previousBody: lastBody,
      });
      await new Promise((r) => setTimeout(r, nextWaitMs));
    }

    const bodies = buildBodies();
    let lastInnerRetryable = false;

    for (const { body, mode } of bodies) {
      onProgress?.({ kind: "create_try", mode });

      const res = await fetch(sessionsUrl("/create"), {
        method: "POST",
        headers: orHeaders(apiKey, deployment, sid),
        body: JSON.stringify(body),
        signal: mergeAbort(signal, CREATE_FETCH_TIMEOUT_MS),
      });

      if (res.ok) {
        await res.json().catch(() => {});
        onProgress?.({
          kind: "success",
          attempt: attempt + 1,
          maxAttempts,
          mode,
        });
        return;
      }

      lastStatus = res.status;
      lastBody = await res.text();
      lastInnerRetryable = INIT_RETRY_STATUSES.has(lastStatus);

      const willRetry = lastInnerRetryable && attempt < maxAttempts - 1;

      onProgress?.({
        kind: "attempt_result",
        attempt: attempt + 1,
        maxAttempts,
        httpStatus: lastStatus,
        bodyText: lastBody,
        willRetry,
        mode,
      });
    }

    if (!lastInnerRetryable) break;
  }

  const bodyFull =
    lastBody.length > 12_000 ? `${lastBody.slice(0, 12_000)}…` : lastBody;
  throw new Error(
    `Task init failed (last HTTP ${lastStatus}).\n\nResponse body:\n${bodyFull}`,
  );
}

export type PromptFetchProgress = {
  attempt: number;
  maxAttempts: number;
  /** HTTP status from last GET /prompt, if any */
  httpStatus?: number;
  /** Milliseconds before the next attempt (0 on first try) */
  waitMs: number;
  /** Why we're waiting */
  reason: "backoff" | "empty_prompt" | "first_try";
};

const PROMPT_MAX_ATTEMPTS = 40;

function parsePromptPayload(data: unknown): string {
  const blocks = Array.isArray(data)
    ? data
    : ((data as { prompt?: unknown })?.prompt as
        | Array<{ type: string; text?: string }>
        | undefined) ?? [];
  const preferred = blocks.find(
    (b) => b.type === "text" && typeof b.text === "string" && b.text.trim(),
  )?.text;
  if (preferred?.trim()) return preferred.trim();
  const anyJoined = blocks
    .map((b) => (typeof b.text === "string" ? b.text.trim() : ""))
    .filter(Boolean)
    .join("\n\n");
  return anyJoined.trim();
}

function promptBackoffMs(attempt: number): number {
  const base = Math.min(22_000, 1800 * Math.pow(1.36, attempt));
  const jitter = Math.floor(Math.random() * 900);
  return Math.round(base + jitter);
}

export async function getPrompt(
  apiKey: string,
  deployment: string,
  sid: string,
  signal: AbortSignal,
  options?: {
    onProgress?: (p: PromptFetchProgress) => void;
    maxAttempts?: number;
  },
): Promise<string> {
  const onProgress = options?.onProgress;
  const maxAttempts = Math.max(1, options?.maxAttempts ?? PROMPT_MAX_ATTEMPTS);
  let lastStatus = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal.aborted) throw new Error("Prompt fetch aborted.");

    if (attempt > 0) {
      const waitMs = promptBackoffMs(attempt - 1);
      onProgress?.({
        attempt: attempt + 1,
        maxAttempts: maxAttempts,
        httpStatus: lastStatus || undefined,
        waitMs,
        reason: "backoff",
      });
      await new Promise((r) => setTimeout(r, waitMs));
    } else {
      onProgress?.({
        attempt: 1,
        maxAttempts: maxAttempts,
        waitMs: 0,
        reason: "first_try",
      });
    }

    const res = await fetch(sessionsUrl("/prompt"), {
      method: "GET",
      headers: orHeaders(apiKey, deployment, sid),
      signal,
    });

    lastStatus = res.status;

    if (res.ok) {
      let data: unknown;
      try {
        data = await res.json();
      } catch {
        onProgress?.({
          attempt: attempt + 1,
          maxAttempts: maxAttempts,
          httpStatus: 200,
          waitMs: promptBackoffMs(attempt),
          reason: "empty_prompt",
        });
        continue;
      }
      const text = parsePromptPayload(data);
      if (text) return text;
      onProgress?.({
        attempt: attempt + 1,
        maxAttempts: maxAttempts,
        httpStatus: 200,
        waitMs: promptBackoffMs(attempt),
        reason: "empty_prompt",
      });
      continue;
    }

    if (
      res.status === 500 ||
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504
    ) {
      onProgress?.({
        attempt: attempt + 1,
        maxAttempts: maxAttempts,
        httpStatus: res.status,
        waitMs: promptBackoffMs(attempt),
        reason: "backoff",
      });
      continue;
    }

    const errBody = await res.text().catch(() => "");
    throw new Error(
      `Prompt fetch failed (${res.status})${errBody ? `\n\n${errBody.slice(0, 4000)}` : ""}`,
    );
  }

  throw new Error(
    `Prompt unavailable after ${maxAttempts} attempts (last HTTP ${lastStatus || "—"}). The environment may still be cold — wait a few minutes, raise OPENREWARD_CREATE_WARMUP_MS or OPENREWARD_POST_CREATE_GRACE_MS, then retry.`,
  );
}

function toolsHaveCallableNames(
  tools: OpenAI.Chat.Completions.ChatCompletionTool[] | undefined,
): boolean {
  return Boolean(
    tools?.some(
      (t) =>
        t.type === "function" &&
        typeof t.function?.name === "string" &&
        t.function.name.length > 0,
    ),
  );
}

export async function getTools(
  apiKey: string,
  deployment: string,
  sid: string,
  signal: AbortSignal,
  fallback: OpenAI.Chat.Completions.ChatCompletionTool[],
): Promise<OpenAI.Chat.Completions.ChatCompletionTool[]> {
  const base = getSessionsBase();
  const urls = [`${base}/tools`, `${base}/tools?format=openrouter`];
  for (let attempt = 0; attempt < 10; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 3000));
    for (const url of urls) {
      const res = await fetch(url, {
        method: "GET",
        headers: orHeaders(apiKey, deployment, sid),
        signal,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          tools?: OpenAI.Chat.Completions.ChatCompletionTool[];
        };
        if (data.tools?.length && toolsHaveCallableNames(data.tools)) {
          return data.tools;
        }
      } else if (
        res.status !== 500 &&
        res.status !== 502 &&
        res.status !== 503
      ) {
        break;
      }
    }
  }
  return fallback;
}

export type CallToolResult = { text: string; reward: number; finished: boolean };

export async function callTool(
  apiKey: string,
  deployment: string,
  sid: string,
  toolName: string,
  toolInput: Record<string, unknown>,
  signal: AbortSignal,
): Promise<CallToolResult> {
  const res = await fetch(sessionsUrl("/call"), {
    method: "POST",
    headers: {
      ...orHeaders(apiKey, deployment, sid),
      Accept: "text/event-stream",
    },
    body: JSON.stringify({ name: toolName, input: toolInput }),
    signal,
  });

  if (!res.ok) {
    const body = await res.text();
    return {
      text: `Tool error (${res.status}): ${body.slice(0, 240)}`,
      reward: 0,
      finished: false,
    };
  }

  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const chunks: string[] = [];
  let streamDone = false;

  while (!streamDone) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    let currentEvent = "";
    for (const line of lines) {
      if (line.startsWith("event:")) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        const data = line.slice(5).trim();
        if (currentEvent === "chunk" || currentEvent === "end") {
          chunks.push(data);
          if (currentEvent === "end") {
            streamDone = true;
            break;
          }
        }
      }
    }
  }

  reader.cancel().catch(() => {});
  const raw = chunks.join("");
  try {
    const parsed = JSON.parse(raw) as {
      ok: boolean;
      output?: {
        blocks?: Array<{ type: string; text?: string }>;
        reward?: number;
        finished?: boolean;
      };
    };
    if (parsed.ok && parsed.output) {
      const text =
        parsed.output.blocks?.find((b) => b.type === "text")?.text ?? "";
      return {
        text,
        reward: parsed.output.reward ?? 0,
        finished: parsed.output.finished ?? false,
      };
    }
    return { text: raw.slice(0, 400), reward: 0, finished: false };
  } catch {
    return { text: raw.slice(0, 400), reward: 0, finished: false };
  }
}
