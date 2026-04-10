import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import {
  callTool,
  createSession,
  fetchTaskSpecMatrixEphemeral,
  getPrompt,
  getTools,
  initTask,
  startPing,
} from "@/lib/openreward-session";
import { explainInitFailure } from "@/lib/openreward-errors";

function parseInitError(err: unknown): { message: string; hint: string } {
  const msg = String((err as Error)?.message ?? err);
  let status = 0;
  const m = msg.match(/last HTTP (\d+)/);
  if (m) status = parseInt(m[1], 10);
  const bodyIdx = msg.indexOf("Response body:\n");
  const bodyText =
    bodyIdx >= 0 ? msg.slice(bodyIdx + "Response body:\n".length) : msg;
  const hint = explainInitFailure(status || 502, bodyText);
  return { message: msg, hint };
}

export const maxDuration = 300;

/** Same pattern as openreward-future-estimation; override via OPENREWARD_DEPLOYMENT. */
const DEFAULT_DEPLOYMENT = "GeneralReasoning/FPL";
const DEPLOYMENT =
  process.env.OPENREWARD_DEPLOYMENT?.trim() || DEFAULT_DEPLOYMENT;
const ALLOW_SERVER_KEYS = process.env.OPENREWARD_ALLOW_SERVER_KEYS === "true";
const ALLOWED_SPLITS = new Set(["train"]);

/** FPL uses env tools only (no submit_answer / LLM grader). Mirrors Python `list_tools(format="openrouter")`. */
const IS_FPL_DEPLOYMENT =
  /(^|\/)FPL$/i.test(DEPLOYMENT) || DEPLOYMENT.includes("GeneralReasoning/FPL");

const DEFAULT_MODEL = "x-ai/grok-4.20";
const DEFAULT_MAX_TURNS = 24;

function normalizeKey(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function resolveApiKey(clientValue: unknown, serverValue?: string): string {
  const clientKey = normalizeKey(clientValue);
  if (clientKey) return clientKey;
  if (!ALLOW_SERVER_KEYS) return "";
  return serverValue?.trim() || "";
}

function isSafeModelId(value: string): boolean {
  return /^[A-Za-z0-9._/-]{1,120}$/.test(value);
}

function functionTool(
  name: string,
  description: string,
  parameters: Record<string, unknown>,
): OpenAI.Chat.Completions.ChatCompletionTool {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters,
    },
  };
}

const FPL_DOC_FALLBACK_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  functionTool("bash", "Execute bash commands using the computer instance.", {
    type: "object",
    additionalProperties: false,
    properties: {
      command: { type: "string" },
      timeout: { type: "number" },
    },
    required: ["command"],
  }),
  functionTool("edit", "Perform exact string replacement in a file.", {
    type: "object",
    additionalProperties: false,
    properties: {
      file_path: { type: "string" },
      old_string: { type: "string" },
      new_string: { type: "string" },
      replace_all: { type: "boolean" },
    },
    required: ["file_path", "old_string", "new_string"],
  }),
  functionTool("glob", "Find files matching a glob pattern.", {
    type: "object",
    additionalProperties: false,
    properties: {
      pattern: { type: "string" },
      path: { type: "string" },
    },
    required: ["pattern"],
  }),
  functionTool("grep", "Search for patterns in files.", {
    type: "object",
    additionalProperties: false,
    properties: {
      pattern: { type: "string" },
      path: { type: "string" },
      include: { type: "string" },
    },
    required: ["pattern"],
  }),
  functionTool("ls", "List files and directories.", {
    type: "object",
    additionalProperties: false,
    properties: {
      path: { type: "string" },
      ignore: { type: "array", items: { type: "string" } },
    },
  }),
  functionTool("read", "Read file contents.", {
    type: "object",
    additionalProperties: false,
    properties: {
      file_path: { type: "string" },
      offset: { type: "integer" },
      limit: { type: "integer" },
    },
    required: ["file_path"],
  }),
  functionTool("write", "Write content to a file.", {
    type: "object",
    additionalProperties: false,
    properties: {
      file_path: { type: "string" },
      content: { type: "string" },
    },
    required: ["file_path", "content"],
  }),
  functionTool("multi_edit", "Perform multiple edits on one file.", {
    type: "object",
    additionalProperties: false,
    properties: {
      file_path: { type: "string" },
      edits: { type: "array", items: { type: "object", additionalProperties: true } },
    },
    required: ["file_path", "edits"],
  }),
  functionTool("todo_write", "Manage a todo list for planning.", {
    type: "object",
    additionalProperties: false,
    properties: {
      todos: { type: "array", items: { type: "object", additionalProperties: true } },
    },
    required: ["todos"],
  }),
  functionTool(
    "list_players",
    "List players by position with pagination. Valid positions: GK, DEF, MID, FWD.",
    {
      type: "object",
      additionalProperties: false,
      properties: {
        position: { type: "string" },
        page: { type: "integer" },
        per_page: { type: "integer" },
      },
      required: ["position"],
    },
  ),
  functionTool("list_fixtures", "List fixtures for the current or specified gameweek.", {
    type: "object",
    additionalProperties: false,
    properties: {
      gameweek: { type: "integer" },
    },
  }),
  functionTool(
    "make_initial_transfers",
    "Select the initial 15-player squad (2 GK, 5 DEF, 5 MID, 3 FWD).",
    {
      type: "object",
      additionalProperties: false,
      properties: {
        player_ids: { type: "array", items: { type: "integer" } },
      },
      required: ["player_ids"],
    },
  ),
  functionTool("make_transfer", "Make transfers after gameweek 1.", {
    type: "object",
    additionalProperties: false,
    properties: {
      players_out: { type: "array", items: { type: "integer" } },
      players_in: { type: "array", items: { type: "integer" } },
    },
    required: ["players_out", "players_in"],
  }),
  functionTool("set_captain", "Set captain and vice-captain from your squad.", {
    type: "object",
    additionalProperties: false,
    properties: {
      captain_id: { type: "integer" },
      vice_captain_id: { type: "integer" },
    },
    required: ["captain_id", "vice_captain_id"],
  }),
  functionTool("pick_starting_xi", "Select starting XI and substitute priority.", {
    type: "object",
    additionalProperties: false,
    properties: {
      starting_xi: { type: "array", items: { type: "integer" } },
      substitute_order: { type: "array", items: { type: "integer" } },
    },
    required: ["starting_xi", "substitute_order"],
  }),
  functionTool("view_current_squad", "View your current squad state.", {
    type: "object",
    additionalProperties: false,
    properties: {},
  }),
  functionTool("play_chip", "Play a chip: wildcard, bench_boost, or triple_captain.", {
    type: "object",
    additionalProperties: false,
    properties: {
      chip_name: { type: "string" },
    },
    required: ["chip_name"],
  }),
  functionTool("next_gameweek", "Advance to the next gameweek.", {
    type: "object",
    additionalProperties: false,
    properties: {},
  }),
];

const OPENFORECASTER_FALLBACK_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] =
  [
    {
      type: "function",
      function: {
        name: "submit_answer",
        description:
          "Submit your final forecast answer with calibrated confidence. This ends the episode.",
        parameters: {
          type: "object",
          properties: {
            answer: {
              type: "string",
              description: "Concise final answer (a few words)",
            },
            confidence: {
              type: "number",
              description: "Probability in [0, 1] that the answer is correct",
            },
          },
          required: ["answer"],
        },
      },
    },
  ];

/** When GET /tools fails after retries: FPL uses the documented sandbox + env tools; judged envs can fall back to submit_answer. */
const TOOLS_FALLBACK: OpenAI.Chat.Completions.ChatCompletionTool[] =
  IS_FPL_DEPLOYMENT ? FPL_DOC_FALLBACK_TOOLS : OPENFORECASTER_FALLBACK_TOOLS;

function parseSubmitAnswerFromPromptXml(content: string): {
  answer: string;
  confidence?: number;
} | null {
  const answerMatch = content.match(/<answer>\s*([\s\S]*?)\s*<\/answer>/i);
  if (!answerMatch) return null;
  const answer = answerMatch[1].trim().replace(/\s+/g, " ");
  if (!answer) return null;
  let confidence: number | undefined;
  const probMatch = content.match(/<probability>\s*([\s\S]*?)\s*<\/probability>/i);
  if (probMatch) {
    const raw = probMatch[1].trim().replace(/,/g, "");
    const n = parseFloat(raw);
    if (!Number.isNaN(n)) {
      confidence = n > 1 && n <= 100 ? n / 100 : Math.max(0, Math.min(1, n));
    }
  }
  return { answer, ...(confidence !== undefined ? { confidence } : {}) };
}

function isToolAuthFailure(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes("missing or invalid api key") ||
    t.includes("authentication error") ||
    t.includes("authentication failed") ||
    t.includes("invalid api key") ||
    t.includes("sid=none")
  );
}

function createSSEStream() {
  const encoder = new TextEncoder();
  let ctrl!: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      ctrl = c;
    },
    cancel() {
      closed = true;
    },
  });
  const send = (ev: Record<string, unknown>) => {
    if (closed) return;
    try {
      ctrl.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
    } catch {
      closed = true;
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      ctrl.enqueue(encoder.encode("data: [DONE]\n\n"));
    } catch {
      return;
    }
    ctrl.close();
  };
  return { stream, send, close };
}

export async function POST(req: NextRequest) {
  let body: {
    openRouterKey?: string;
    openRewardKey?: string;
    model?: string;
    split?: string;
    taskIndex?: number;
    maxTurns?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const openRouterKey = resolveApiKey(
    body.openRouterKey,
    process.env.OPENROUTER_API_KEY,
  );
  const openRewardKey = resolveApiKey(
    body.openRewardKey,
    process.env.OPENREWARD_API_KEY,
  );

  if (!openRouterKey || !openRewardKey) {
    return NextResponse.json(
      {
        error:
          "openRouterKey and openRewardKey are required. Server-side fallback keys are only used when OPENREWARD_ALLOW_SERVER_KEYS=true.",
      },
      { status: 400 },
    );
  }

  if (openRouterKey.length > 256 || openRewardKey.length > 256) {
    return NextResponse.json({ error: "API key is too long." }, { status: 400 });
  }

  const model = normalizeKey(body.model) || DEFAULT_MODEL;
  if (!isSafeModelId(model)) {
    return NextResponse.json({ error: "Invalid model id." }, { status: 400 });
  }

  const split = normalizeKey(body.split) || "train";
  if (!ALLOWED_SPLITS.has(split)) {
    return NextResponse.json({ error: "Invalid split." }, { status: 400 });
  }

  const taskIndex =
    typeof body.taskIndex === "number" && body.taskIndex >= 0
      ? Math.floor(body.taskIndex)
      : 0;
  const maxTurns =
    typeof body.maxTurns === "number" && body.maxTurns > 0
      ? Math.min(body.maxTurns, 512)
      : DEFAULT_MAX_TURNS;

  const { stream, send, close } = createSSEStream();

  runSimulation({
    openRouterKey,
    openRewardKey,
    model,
    split,
    taskIndex,
    maxTurns,
    send,
    close,
    signal: req.signal,
  }).catch((err) => {
    const { message, hint } = parseInitError(err);
    send({ type: "error", message, hint });
    close();
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-store, max-age=0, must-revalidate",
      Connection: "keep-alive",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function runSimulation({
  openRouterKey,
  openRewardKey,
  model,
  split,
  taskIndex,
  maxTurns,
  send,
  close,
  signal,
}: {
  openRouterKey: string;
  openRewardKey: string;
  model: string;
  split: string;
  taskIndex: number;
  maxTurns: number;
  send: (e: Record<string, unknown>) => void;
  close: () => void;
  signal: AbortSignal;
}) {
  send({
    type: "meta",
    deployment: DEPLOYMENT,
    split,
    taskIndex,
    model,
    docs: "https://docs.openreward.ai/",
    environmentUrl: `https://openreward.ai/${DEPLOYMENT}`,
  });

  send({
    type: "phase",
    phase: "preflight",
    detail:
      "Matrix API: ephemeral create_session → POST /task → delete_session (Python matrix_sid_provider). Separate from your agent session.",
  });

  let preResolved: {
    task_spec: unknown;
    env_name: string;
    pathUsed?: string;
    promptText?: string;
  } | null = null;
  let matrixLog = "";
  try {
    const matrixResult = await fetchTaskSpecMatrixEphemeral(
      openRewardKey,
      DEPLOYMENT,
      split,
      taskIndex,
      signal,
    );
    matrixLog = matrixResult.log;
    preResolved = matrixResult.task;
    send({
      type: "progress",
      stage: "init",
      init: {
        kind: "task_fetch",
        ok: preResolved != null,
        detail: preResolved
          ? `Matrix lookup returned task_spec (${preResolved.pathUsed ?? "POST /task"}) — POST /create will try { task_spec, env_name } first.`
          : `Matrix POST /task returned no task. ${matrixLog ? `Details:\n${matrixLog.slice(0, 6000)}${matrixLog.length > 6000 ? "…" : ""}` : ""}\nAgent bind will use { split, index } and optional env_name.`,
      },
    });
  } catch (e) {
    send({
      type: "progress",
      stage: "init",
      init: {
        kind: "task_fetch",
        ok: false,
        detail: `Matrix lookup error: ${String((e as Error).message)}`,
      },
    });
  }

  send({
    type: "phase",
    phase: "session",
    detail: "Creating agent session (long-lived, for /create and tools)…",
    step: 0,
    totalSteps: 6,
  });
  const sid = await createSession(openRewardKey, DEPLOYMENT, signal);
  send({ type: "session", sessionId: sid });

  const pingInterval = startPing(openRewardKey, DEPLOYMENT, sid);

  try {
    const coldStartMs = Math.min(
      Math.max(Number(process.env.OPENREWARD_CREATE_WARMUP_MS) || 12_000, 0),
      60_000,
    );
    if (coldStartMs > 0) {
      send({
        type: "phase",
        phase: "warmup",
        detail: `Waiting ${coldStartMs / 1000}s for environment cold start (reduces 502s). Override with OPENREWARD_CREATE_WARMUP_MS.`,
        step: 1,
        totalSteps: 6,
      });
      await new Promise((r) => setTimeout(r, coldStartMs));
    }

    send({
      type: "phase",
      phase: "init",
      detail: `POST /create — binding split=${split} index=${taskIndex} (retries with backoff on 5xx)…`,
      step: 1,
      totalSteps: 6,
    });
    await initTask(
      openRewardKey,
      DEPLOYMENT,
      sid,
      split,
      taskIndex,
      signal,
      (p) => {
        send({ type: "progress", stage: "init", init: p });
      },
      35,
      preResolved,
    );

    send({
      type: "phase",
      phase: "sandbox",
      detail: "Waiting for environment sandbox…",
      step: 2,
      totalSteps: 6,
    });
    const postCreateGraceMs = Math.min(
      Math.max(Number(process.env.OPENREWARD_POST_CREATE_GRACE_MS) || 12_000, 0),
      120_000,
    );
    if (postCreateGraceMs > 0) {
      await new Promise((r) => setTimeout(r, postCreateGraceMs));
    }

    send({
      type: "phase",
      phase: "prompt",
      detail: "Fetching task prompt (GET /prompt — may retry while the sandbox warms up)…",
      step: 3,
      totalSteps: 6,
    });
    const matrixPrompt = preResolved?.promptText?.trim();
    let promptText = "";
    let promptSource: "session_prompt" | "matrix_task" | "fallback" = "session_prompt";
    try {
      promptText = await getPrompt(openRewardKey, DEPLOYMENT, sid, signal, {
        onProgress: (p) => {
          send({
            type: "progress",
            stage: "prompt",
            prompt: {
              attempt: p.attempt,
              maxAttempts: p.maxAttempts,
              httpStatus: p.httpStatus,
              waitMs: p.waitMs,
              reason: p.reason,
            },
          });
        },
        maxAttempts: matrixPrompt ? 3 : 6,
      });
    } catch (e) {
      if (matrixPrompt) {
        send({
          type: "warning",
          message:
            "GET /prompt stayed unavailable, so the run is continuing with prompt text extracted from the matrix task response.",
        });
        promptText = matrixPrompt;
        promptSource = "matrix_task";
      } else if (IS_FPL_DEPLOYMENT) {
        send({
          type: "warning",
          message:
            "GET /prompt stayed unavailable, so the run is continuing with a compact built-in FPL bootstrap prompt.",
        });
        promptText = [
          "You are a fantasy football agent for OpenReward FPL.",
          "Work from /home/ubuntu and use /tmp/gr-datasets for data when helpful.",
          "Maximize total season points across the 2024-25 season.",
          "Use the FPL environment tools to inspect players, build the squad, set captain/vice, pick the XI, optionally play chips, and advance gameweeks.",
          "FPL tools include list_players, make_initial_transfers, make_transfer, set_captain, pick_starting_xi, view_current_squad, list_fixtures, play_chip, and next_gameweek.",
          "Keep the loop tight: move quickly toward a valid squad and a game action with reward.",
          "Do not search for API keys, environment variables, or authentication details. Do not use shell-style exploration unless the task explicitly requires dataset analysis.",
        ].join("\n");
        promptSource = "fallback";
      } else {
        throw e;
      }
    }
    if (!promptText.trim()) {
      throw new Error(
        "Empty task prompt from OpenReward GET /prompt — cannot call OpenRouter with zero tokens. Check /prompt JSON shape.",
      );
    }
    send({
      type: "prompt",
      text: promptText,
      preview: promptText.slice(0, 600) + (promptText.length > 600 ? "…" : ""),
      source: promptSource,
    });

    send({
      type: "phase",
      phase: "tools",
      detail: "Loading tool definitions…",
      step: 4,
      totalSteps: 6,
    });
    let tools = await getTools(
      openRewardKey,
      DEPLOYMENT,
      sid,
      signal,
      TOOLS_FALLBACK,
    );
    let usingFallbackTools = tools === TOOLS_FALLBACK;
    if (usingFallbackTools) {
      send({
        type: "warning",
        message: IS_FPL_DEPLOYMENT
          ? "GET /tools stayed unavailable, so the run is continuing with the built-in FPL tool schemas from the OpenReward docs."
          : "GET /tools stayed unavailable, so the run is continuing with the built-in fallback tool schemas.",
      });
    }
    if (!tools.length) {
      throw new Error(
        IS_FPL_DEPLOYMENT
          ? "GET /tools returned no usable tools after retries. Expected the FPL tool set (same as Python environment.list_tools(format='openrouter')). Confirm deployment GeneralReasoning/FPL and that the session is healthy."
          : "GET /tools returned no usable tools after retries. Check deployment and session.",
      );
    }
    send({
      type: "tools",
      names: tools
        .map((t) => (t.type === "function" ? t.function.name : undefined))
        .filter((n): n is string => Boolean(n)),
    });

    const canSubmitAnswerFallback = tools.some(
      (t) =>
        t.type === "function" && t.function.name === "submit_answer",
    );

    const oai = new OpenAI({
      baseURL: "https://openrouter.ai/api/v1",
      apiKey: openRouterKey,
      defaultHeaders: {
        "HTTP-Referer":
          process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3009",
        "X-Title": "FPL OpenReward Live Sim",
      },
    });

    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      {
        role: "system",
        content: IS_FPL_DEPLOYMENT
          ? [
              "You are operating in the OpenReward FPL environment.",
              "Prioritize the core FPL game tools over sandbox/computer tools.",
              "Do not inspect env vars, API keys, auth settings, or unrelated machine state.",
              "Aim to make concrete FPL progress quickly: inspect squad/players, build the initial team, set captain and XI, and advance gameweeks when appropriate.",
              "Only use player IDs that were explicitly seen in previous tool outputs. Never invent placeholder IDs like 1..15.",
              "Before calling make_initial_transfers, ensure you have a valid 15-player squad: 2 GK, 5 DEF, 5 MID, 3 FWD, within budget, max 3 per club.",
              "If a tool returns an error, recover by trying another relevant FPL game tool instead of exploring the machine.",
            ].join(" ")
          : "Use the environment tools to progress the episode efficiently.",
      },
      { role: "user", content: promptText },
    ];

    let finished = false;
    let lastReward = 0;
    let finalAnswer: string | undefined;
    let finalConfidence: number | undefined;
    let agentTurns = 0;

    send({
      type: "phase",
      phase: "agent",
      detail: "Agent loop started (OpenRouter chat completions + tools)…",
      step: 5,
      totalSteps: 6,
    });

    for (let turn = 1; !finished && turn <= maxTurns; turn++) {
      if (signal.aborted) break;

      agentTurns++;
      send({ type: "turn", turn, maxTurns, phase: "llm" });

      let completion: OpenAI.Chat.Completions.ChatCompletion;
      try {
        completion = await oai.chat.completions.create({
          model,
          messages,
          tools,
          tool_choice: "auto",
          max_tokens: 8192,
        });
      } catch (e: unknown) {
        throw new Error(`OpenRouter: ${(e as Error).message}`);
      }

      const msg = completion.choices[0].message;
      const usage = completion.usage;

      const content = msg.content ?? "";
      send({
        type: "assistant",
        turn,
        content,
        contentTruncated: content.length > 12000,
        contentForUi: content.slice(0, 12000),
        model: completion.model,
        usage: usage
          ? {
              prompt_tokens: usage.prompt_tokens,
              completion_tokens: usage.completion_tokens,
              total_tokens: usage.total_tokens,
            }
          : undefined,
      });

      messages.push({
        role: "assistant",
        content: msg.content ?? null,
        tool_calls: msg.tool_calls,
      });

      const toolCalls = msg.tool_calls;
      type EffectiveCall = {
        id: string;
        name: string;
        arguments: Record<string, unknown>;
        xmlFallback?: boolean;
      };
      const effectiveCalls: EffectiveCall[] = [];

      if (toolCalls?.length) {
        for (const raw of toolCalls) {
          const tc = raw as {
            id: string;
            function: { name: string; arguments: string };
          };
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(tc.function.arguments || "{}");
          } catch {
            /* empty */
          }
          effectiveCalls.push({
            id: tc.id,
            name: tc.function.name,
            arguments: args,
          });
        }
      } else if (canSubmitAnswerFallback) {
        const parsed = parseSubmitAnswerFromPromptXml(content);
        if (parsed) {
          send({
            type: "warning",
            message:
              "Model did not call tools; submitting <answer>/<probability> parsed from the assistant message (XML fallback).",
          });
          const args: Record<string, unknown> = { answer: parsed.answer };
          if (parsed.confidence !== undefined) args.confidence = parsed.confidence;
          effectiveCalls.push({
            id: `xml_fallback_${turn}`,
            name: "submit_answer",
            arguments: args,
            xmlFallback: true,
          });
        } else {
          send({
            type: "warning",
            message:
              "Model returned no tool calls and no parseable <answer>…</answer> tags. This environment expects submit_answer() to end the episode.",
          });
          break;
        }
      } else {
        send({
          type: "warning",
          message:
            "Model returned no tool calls. FPL requires environment tools (e.g. list_players, make_transfer, next_gameweek). Try another model or re-run.",
        });
        break;
      }

      for (const call of effectiveCalls) {
        if (signal.aborted) break;
        const { id: toolCallId, name, arguments: args } = call;

        send({
          type: "tool_call",
          turn,
          name,
          arguments: args,
          ...(call.xmlFallback ? { source: "xml_fallback" as const } : {}),
        });

        let result = await callTool(
          openRewardKey,
          DEPLOYMENT,
          sid,
          name,
          args,
          signal,
        );

        if (IS_FPL_DEPLOYMENT && usingFallbackTools && isToolAuthFailure(result.text)) {
          send({
            type: "warning",
            message:
              `Fallback tool call for ${name} hit an auth/session error. Waiting briefly, re-fetching the official tool registry, and retrying once.`,
          });

          await new Promise((r) => setTimeout(r, 6000));
          const recoveredTools = await getTools(
            openRewardKey,
            DEPLOYMENT,
            sid,
            signal,
            [],
          );
          if (recoveredTools.length) {
            tools = recoveredTools;
            usingFallbackTools = false;
            send({
              type: "warning",
              message:
                "Official FPL tool registry recovered. Retrying the same tool call on the live session.",
            });
            result = await callTool(
              openRewardKey,
              DEPLOYMENT,
              sid,
              name,
              args,
              signal,
            );
          }
        }

        send({
          type: "tool_result",
          turn,
          name,
          text: result.text,
          reward: result.reward,
          finished: result.finished,
        });

        lastReward = result.reward;
        if (name === "submit_answer") {
          finalAnswer = typeof args.answer === "string" ? args.answer : undefined;
          finalConfidence =
            typeof args.confidence === "number" ? args.confidence : undefined;
        }

        if (IS_FPL_DEPLOYMENT && isToolAuthFailure(result.text)) {
          send({
            type: "error",
            message:
              `Environment tool call failed with an authentication/session error while calling ${name}.\n\n` +
              result.text,
            hint:
              "The model reached an FPL tool, but the tool execution came back with an auth/session failure. The app already retried once after re-fetching the official tool registry. If this persists, the live OpenReward session is likely unhealthy or the environment tool backend is not fully ready. Retry once more; if it still happens, inspect the environment runtime logs and compare with the official Python quickstart flow.",
          });
          return;
        }

        messages.push({
          role: "tool",
          tool_call_id: toolCallId,
          content: result.text,
        });

        if (result.finished) {
          finished = true;
          break;
        }
      }
    }

    if (!finished) {
      send({
        type: "warning",
        message:
          agentTurns >= maxTurns
            ? `Stopped after ${maxTurns} turns without episode completion.`
            : canSubmitAnswerFallback
              ? `Episode did not complete (${agentTurns} LLM turn(s) — no successful submit_answer).`
              : `Episode did not complete (${agentTurns} LLM turn(s)). Increase max turns for long FPL seasons.`,
      });
    }

    send({
      type: "done",
      finished,
      lastReward,
      finalAnswer,
      finalConfidence,
      agentTurns,
    });
  } finally {
    clearInterval(pingInterval);
  }
  close();
}
