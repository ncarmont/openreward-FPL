"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PitchIntro } from "@/components/pitch-intro";
import { MagicEightBall } from "@/components/magic-eight-ball";
import {
  estimateOpenRouterCostUsd,
  formatUsd,
  getModelPricing,
} from "@/lib/openrouter-pricing";
import {
  describeAssistantMove,
  describeEnvReplyMove,
  describeFplToolMove,
} from "@/lib/fpl-move-copy";
import {
  extractQuestionTitle,
  inferOracleVerdict,
  type OracleVerdict,
} from "@/lib/oracle-copy";

const STORAGE = {
  model: "ofe_model",
} as const;

const DEFAULT_MODEL = "x-ai/grok-4.20";

const MODELS = [
  {
    id: "x-ai/grok-4.20",
    label: "Grok 4.20",
    tag: "default",
  },
  {
    id: "mistralai/mistral-small-2603",
    label: "Mistral Small 4",
    tag: "",
  },
  {
    id: "qwen/qwen3.5-27b",
    label: "Qwen 3.5 27B",
    tag: "",
  },
  {
    id: "google/gemini-3-flash-preview",
    label: "Gemini 3 Flash Preview",
    tag: "",
  },
  { id: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash", tag: "" },
  { id: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro", tag: "" },
  { id: "openai/gpt-4o", label: "GPT-4o", tag: "" },
  { id: "anthropic/claude-3.5-sonnet", label: "Claude 3.5 Sonnet", tag: "" },
  { id: "deepseek/deepseek-chat-v3-0324", label: "DeepSeek V3", tag: "" },
];

/** FPL: train split has the full-season task (same UI pattern as openreward-future-estimation). */
const SPLITS = [
  { id: "train", label: "train", hint: "1 task · 2024-25 season" },
];

const PIPELINE_STEPS = [
  { id: "session", label: "Session", broadcast: "Dressing room" },
  { id: "init", label: "Bind task", broadcast: "Squad sheet" },
  { id: "sandbox", label: "Sandbox", broadcast: "Warm-up" },
  { id: "prompt", label: "Prompt", broadcast: "Team talk" },
  { id: "tools", label: "Tools", broadcast: "Set pieces" },
  { id: "agent", label: "Agent", broadcast: "On the ball" },
] as const;

/** Short default loop: enough for init + a few GWs; raise for full-season runs. */
const DEFAULT_MAX_TURNS_QUICK = 24;

function shortArgSummary(args: Record<string, unknown>, maxLen = 72): string {
  const entries = Object.entries(args).slice(0, 4);
  if (entries.length === 0) return "—";
  const parts = entries.map(([k, v]) => {
    if (typeof v === "string") {
      const t = v.length > 28 ? `${v.slice(0, 28)}…` : v;
      return `${k}=${t}`;
    }
    if (typeof v === "number" || typeof v === "boolean") return `${k}=${v}`;
    if (Array.isArray(v)) return `${k}=[${v.length}]`;
    return `${k}={…}`;
  });
  const out = parts.join(" · ");
  return out.length > maxLen ? `${out.slice(0, maxLen)}…` : out;
}

type Status = "idle" | "running" | "done" | "error";

type Usage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
};

type TimelineAssistant = {
  kind: "assistant";
  id: string;
  turn: number;
  content: string;
  model?: string;
  usage?: Usage;
};

type TimelineToolCall = {
  kind: "tool_call";
  id: string;
  turn: number;
  name: string;
  arguments: Record<string, unknown>;
};

type TimelineToolResult = {
  kind: "tool_result";
  id: string;
  turn: number;
  name: string;
  text: string;
  reward: number;
  finished: boolean;
  verdict?: OracleVerdict;
};

type TimelinePrompt = {
  kind: "prompt";
  id: string;
  text: string;
  source: "session_prompt" | "matrix_task" | "fallback";
};

type TimelinePhase = {
  kind: "phase";
  id: string;
  phase: string;
  detail: string;
};

type TimelineWarning = { kind: "warning"; id: string; message: string };

type TimelineInitProgress = {
  kind: "init_progress";
  id: string;
  payload: Record<string, unknown>;
};

type TimelineItem =
  | TimelineAssistant
  | TimelineToolCall
  | TimelineToolResult
  | TimelinePrompt
  | TimelinePhase
  | TimelineWarning
  | TimelineInitProgress;

function deriveRunBoard(timeline: TimelineItem[]) {
  const envSteps: Array<{
    turn: number;
    name: string;
    reward: number;
    finished: boolean;
  }> = [];
  let lastToolCall: TimelineToolCall | null = null;
  let lastPrompt: TimelinePrompt | null = null;
  for (const item of timeline) {
    if (item.kind === "tool_call") {
      lastToolCall = item;
    } else if (item.kind === "prompt") {
      lastPrompt = item;
    } else if (item.kind === "tool_result") {
      envSteps.push({
        turn: item.turn,
        name: item.name,
        reward: item.reward,
        finished: item.finished,
      });
    }
  }
  const sumR = envSteps.reduce((a, s) => a + s.reward, 0);
  const lastR = envSteps.length ? envSteps[envSteps.length - 1].reward : 0;
  const lastFinished = envSteps.length
    ? envSteps[envSteps.length - 1].finished
    : false;
  const lastArgsHint = lastToolCall
    ? shortArgSummary(lastToolCall.arguments)
    : "";
  return {
    envSteps,
    sumR,
    lastR,
    lastFinished,
    lastToolCall,
    lastArgsHint,
    lastPrompt,
  };
}

type Meta = {
  deployment: string;
  split: string;
  taskIndex: number;
  model: string;
  docs?: string;
  environmentUrl?: string;
};

type DonePayload = {
  finished: boolean;
  lastReward: number;
  finalAnswer?: string;
  finalConfidence?: number;
  agentTurns: number;
};

let idSeq = 0;
function nextId() {
  return `t-${++idSeq}-${Date.now().toString(36)}`;
}

export default function Page() {
  const [mounted, setMounted] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  const [orKey, setOrKey] = useState("");
  const [rewKey, setRewKey] = useState("");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [split, setSplit] = useState("train");
  const [taskIndex, setTaskIndex] = useState(0);
  const [maxTurns, setMaxTurns] = useState(DEFAULT_MAX_TURNS_QUICK);
  const [status, setStatus] = useState<Status>("idle");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [promptText, setPromptText] = useState("");
  const [toolNames, setToolNames] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [currentTurn, setCurrentTurn] = useState(0);
  const [phase, setPhase] = useState<string | null>(null);
  const [done, setDone] = useState<DonePayload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fatalHint, setFatalHint] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState(0);
  const [initAttempt, setInitAttempt] = useState<{
    current: number;
    max: number;
  } | null>(null);
  const [tokensAcc, setTokensAcc] = useState({ in: 0, out: 0 });
  const [promptFetch, setPromptFetch] = useState<{
    attempt: number;
    maxAttempts: number;
    httpStatus?: number;
    waitMs: number;
    reason: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
    try {
      const m = localStorage.getItem(STORAGE.model);
      if (m && MODELS.some((x) => x.id === m)) setModel(m);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    if (!mounted) return;
    try {
      localStorage.setItem(STORAGE.model, model);
    } catch {
      /* ignore */
    }
  }, [model, mounted]);

  useEffect(() => {
    const el = timelineRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [timeline]);

  const pushTimeline = useCallback((item: TimelineItem) => {
    setTimeline((p) => [...p, item]);
  }, []);

  const runBoard = useMemo(() => deriveRunBoard(timeline), [timeline]);

  const resetRun = useCallback(() => {
    setTimeline([]);
    setDone(null);
    setErr(null);
    setFatalHint(null);
    setMeta(null);
    setPromptText("");
    setToolNames([]);
    setCurrentTurn(0);
    setPhase(null);
    setActiveStep(0);
    setInitAttempt(null);
    setTokensAcc({ in: 0, out: 0 });
    setPromptFetch(null);
  }, []);

  async function run() {
    if (!orKey.trim() || !rewKey.trim()) {
      setErr("Enter OpenRouter and OpenReward API keys.");
      return;
    }
    resetRun();
    setStatus("running");
    abortRef.current = new AbortController();

    let streamStopped = false;

    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          openRouterKey: orKey.trim(),
          openRewardKey: rewKey.trim(),
          model,
          split,
          taskIndex,
          maxTurns,
        }),
        signal: abortRef.current.signal,
      });

      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? res.statusText);
      }

      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";

      outer: while (true) {
        const { done: streamDone, value } = await reader.read();
        if (streamDone) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const raw = line.slice(6).trim();
          if (raw === "[DONE]") continue;

          let ev: Record<string, unknown>;
          try {
            ev = JSON.parse(raw) as Record<string, unknown>;
          } catch {
            continue;
          }

          const t = ev.type as string;
          if (t === "meta") {
            setMeta({
              deployment: String(ev.deployment),
              split: String(ev.split),
              taskIndex: Number(ev.taskIndex),
              model: String(ev.model),
              docs: ev.docs ? String(ev.docs) : undefined,
              environmentUrl: ev.environmentUrl
                ? String(ev.environmentUrl)
                : undefined,
            });
          } else if (t === "phase") {
            const ph = String(ev.phase);
            const detail = String(ev.detail ?? "");
            const step = typeof ev.step === "number" ? ev.step : undefined;
            if (step != null) setActiveStep(step);
            setPhase(`${ph}: ${detail}`);
            pushTimeline({
              kind: "phase",
              id: nextId(),
              phase: ph,
              detail,
            });
          } else if (t === "progress" && ev.stage === "init") {
            const init = ev.init as Record<string, unknown> | undefined;
            if (init?.kind === "attempt_result") {
              const cur = Number(init.attempt);
              const max = Number(init.maxAttempts);
              if (!Number.isNaN(cur) && !Number.isNaN(max)) {
                setInitAttempt({ current: cur, max });
              }
            } else if (init?.kind === "success") {
              setInitAttempt(null);
            }
            pushTimeline({
              kind: "init_progress",
              id: nextId(),
              payload: init ?? {},
            });
          } else if (t === "progress" && ev.stage === "prompt") {
            const pr = ev.prompt as Record<string, unknown> | undefined;
            if (pr) {
              setPromptFetch({
                attempt: Number(pr.attempt) || 1,
                maxAttempts: Number(pr.maxAttempts) || 1,
                httpStatus:
                  pr.httpStatus != null ? Number(pr.httpStatus) : undefined,
                waitMs: Number(pr.waitMs) || 0,
                reason: String(pr.reason ?? ""),
              });
              const a = Number(pr.attempt) || 1;
              const m = Number(pr.maxAttempts) || 1;
              const st = pr.httpStatus != null ? `HTTP ${Number(pr.httpStatus)}` : "connecting";
              setPhase(
                `prompt: GET /prompt · ${a}/${m} (${st})`,
              );
            }
          } else if (t === "session") {
            pushTimeline({
              kind: "phase",
              id: nextId(),
              phase: "session",
              detail: `Session ${String(ev.sessionId).slice(0, 12)}…`,
            });
          } else if (t === "prompt") {
            setPromptFetch(null);
            const promptText = String(ev.text ?? "");
            setPromptText(promptText);
            pushTimeline({
              kind: "prompt",
              id: nextId(),
              text: promptText,
              source:
                ev.source === "matrix_task"
                  ? "matrix_task"
                  : ev.source === "fallback"
                    ? "fallback"
                    : "session_prompt",
            });
          } else if (t === "tools") {
            setToolNames((ev.names as string[]) ?? []);
          } else if (t === "turn") {
            setCurrentTurn(Number(ev.turn));
            setActiveStep(5);
          } else if (t === "assistant") {
            const u = ev.usage as Usage | undefined;
            if (u?.prompt_tokens != null || u?.completion_tokens != null) {
              setTokensAcc((prev) => ({
                in: prev.in + (u.prompt_tokens ?? 0),
                out: prev.out + (u.completion_tokens ?? 0),
              }));
            }
            pushTimeline({
              kind: "assistant",
              id: nextId(),
              turn: Number(ev.turn),
              content: String(ev.contentForUi ?? ev.content ?? ""),
              model: ev.model ? String(ev.model) : undefined,
              usage: u,
            });
          } else if (t === "tool_call") {
            pushTimeline({
              kind: "tool_call",
              id: nextId(),
              turn: Number(ev.turn),
              name: String(ev.name),
              arguments: (ev.arguments as Record<string, unknown>) ?? {},
            });
          } else if (t === "tool_result") {
            const trName = String(ev.name);
            const trText = String(ev.text);
            const trFinished = Boolean(ev.finished);
            const verdict = inferOracleVerdict(
              trText,
              trName,
              trFinished,
            );
            pushTimeline({
              kind: "tool_result",
              id: nextId(),
              turn: Number(ev.turn),
              name: trName,
              text: trText,
              reward: Number(ev.reward),
              finished: trFinished,
              ...(verdict ? { verdict } : {}),
            });
          } else if (t === "warning") {
            pushTimeline({
              kind: "warning",
              id: nextId(),
              message: String(ev.message),
            });
          } else if (t === "done") {
            setDone({
              finished: Boolean(ev.finished),
              lastReward: Number(ev.lastReward),
              finalAnswer:
                ev.finalAnswer != null ? String(ev.finalAnswer) : undefined,
              finalConfidence:
                ev.finalConfidence != null
                  ? Number(ev.finalConfidence)
                  : undefined,
              agentTurns: Number(ev.agentTurns),
            });
          } else if (t === "error") {
            const msg = String(ev.message ?? "Unknown error");
            setErr(msg);
            setFatalHint(ev.hint ? String(ev.hint) : null);
            setPromptFetch(null);
            setStatus("error");
            streamStopped = true;
            break outer;
          }
        }
      }

      if (!streamStopped) setStatus("done");
    } catch (e: unknown) {
      if (streamStopped) return;
      if ((e as Error).name === "AbortError") {
        setStatus("idle");
        pushTimeline({
          kind: "warning",
          id: nextId(),
          message: "Run cancelled.",
        });
      } else {
        setErr(String((e as Error).message ?? e));
        setFatalHint(null);
        setStatus("error");
      }
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  async function copyError() {
    if (!err) return;
    try {
      await navigator.clipboard.writeText(err);
    } catch {
      /* ignore */
    }
  }

  const initBarPct =
    initAttempt && initAttempt.max > 0
      ? Math.min(100, (initAttempt.current / initAttempt.max) * 100)
      : 0;

  const questionTitle = useMemo(
    () => extractQuestionTitle(promptText),
    [promptText],
  );

  const pricing = useMemo(() => getModelPricing(model), [model]);
  const estimatedUsd = useMemo(
    () => estimateOpenRouterCostUsd(model, tokensAcc.in, tokensAcc.out),
    [model, tokensAcc.in, tokensAcc.out],
  );
  const hasTerminalAnswer =
    done?.finalAnswer != null || done?.finalConfidence != null;

  const ballStatus =
    status === "running"
      ? "running"
      : status === "done"
        ? "done"
        : status === "error"
          ? "error"
          : "idle";

  const ballHint =
    status === "running"
      ? (phase?.includes(":")
          ? phase.split(":").slice(1).join(":").trim()
          : phase) || "Match in progress…"
      : status === "done"
        ? "Full time — scroll for your result and reward."
        : status === "error"
          ? "Whistle — something broke. Check the error panel."
          : "Add keys, pick a task, then kick off your run.";

  return (
    <div className="relative z-10 min-h-screen text-[var(--text)]">
      <div className="forecast-grid" aria-hidden />
      <div
        className={`oracle-app-shell relative z-10 mx-auto max-w-[1680px] px-4 py-6 md:px-8 md:py-8 xl:px-10 ${
          introDone && mounted ? "oracle-app-shell--visible oracle-entrance-fade" : "oracle-app-shell--boot"
        }`}
      >
        <header
          className={`mb-4 text-center md:mb-5 ${mounted && introDone ? "oracle-entrance" : ""}`}
        >
          <p className="mono text-[10px] tracking-[0.28em] text-emerald-300/90">
            FPL · OpenReward session · GeneralReasoning/FPL
          </p>
          <h1 className="mx-auto mt-2 max-w-3xl bg-gradient-to-br from-amber-100 via-lime-200 to-emerald-200 bg-clip-text text-lg font-bold leading-snug tracking-tight text-transparent sm:text-xl">
            Live tactical trace
          </h1>
          <p className="mx-auto mt-2 max-w-2xl text-center text-[11px] leading-relaxed text-emerald-200/65">
            OpenRouter models, streamed tool calls, and OpenReward session traces — same wiring as{" "}
            <span className="text-emerald-300/85">openreward-future-estimation</span>.
          </p>
        </header>

        <div
          className={`m8-stage-theater ${mounted && introDone ? "oracle-stagger" : ""}`}
        >
          <div
            className={`m8-stage-grid ${mounted && introDone ? "oracle-stagger" : ""}`}
          >
            <aside
              className={`m8-stage__col--inputs flex h-full min-h-0 flex-col ${mounted && introDone ? "oracle-stagger" : ""}`}
            >
              <div className="oracle-card flex h-full flex-col p-4 md:p-5">
                <h2 className="text-sm font-semibold text-emerald-200/95">
                  Configure run
                </h2>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-dim)]">
                  <span className="text-[var(--text-muted)]">
                    OpenRouter API key from{" "}
                    <a
                      className="text-amber-400/95 underline-offset-2 hover:underline"
                      href="https://openrouter.ai/keys"
                      target="_blank"
                      rel="noreferrer"
                    >
                      openrouter.ai/keys
                    </a>{" "}
                    (typically <span className="mono">sk-or-v1-…</span>). OpenReward API key from{" "}
                    <a
                      className="text-amber-400/95 underline-offset-2 hover:underline"
                      href="https://openreward.ai/keys"
                      target="_blank"
                      rel="noreferrer"
                    >
                      openreward.ai/keys
                    </a>
                    . Then choose model, split, and task — same wiring as openreward-future-estimation.
                  </span>
                </p>

                <h3 className="mt-4 text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-400/80">
                  Keys
                </h3>
                <label className="mt-2 block text-xs text-[var(--text-muted)]">
                  OpenRouter API key
                </label>
                <input
                  className="input mt-1 mono text-xs"
                  type="password"
                  autoComplete="off"
                  placeholder="sk-or-…"
                  value={orKey}
                  onChange={(e) => setOrKey(e.target.value)}
                />
                <label className="mt-3 block text-xs text-[var(--text-muted)]">
                  OpenReward API key
                </label>
                <input
                  className="input mt-1 mono text-xs"
                  type="password"
                  autoComplete="off"
                  placeholder="From openreward.ai/keys"
                  value={rewKey}
                  onChange={(e) => setRewKey(e.target.value)}
                />
                <p className="mt-2 text-[10px] leading-snug text-[var(--text-muted)]">
                  Keys stay in memory for this tab and are not saved in browser storage.
                  Server-side fallback keys are disabled by default unless the deployment
                  explicitly opts in.
                </p>

                <div className="my-4 border-t border-white/[0.08]" />

                <h3 className="text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-400/80">
                  Simulation
                </h3>
                <label className="mt-2 block text-xs text-[var(--text-muted)]">
                  Model (OpenRouter id)
                </label>
                <select
                  className="input mt-1"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                >
                  {MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                      {m.tag ? ` · ${m.tag}` : ""} — {m.id}
                    </option>
                  ))}
                </select>

                <label className="mt-3 block text-xs text-[var(--text-muted)]">
                  Split
                </label>
                <select
                  className="input mt-1"
                  value={split}
                  onChange={(e) => setSplit(e.target.value)}
                >
                  {SPLITS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.hint})
                    </option>
                  ))}
                </select>

                <label className="mt-3 block text-xs text-[var(--text-muted)]">
                  Task index
                </label>
                <input
                  className="input mt-1 mono"
                  type="number"
                  min={0}
                  value={taskIndex}
                  onChange={(e) =>
                    setTaskIndex(Math.max(0, parseInt(e.target.value, 10) || 0))
                  }
                />

                <label className="mt-3 block text-xs text-[var(--text-muted)]">
                  Max LLM turns
                </label>
                <input
                  className="input mt-1 mono"
                  type="number"
                  min={1}
                  max={512}
                  value={maxTurns}
                  onChange={(e) =>
                    setMaxTurns(
                      Math.min(
                        512,
                        Math.max(1, parseInt(e.target.value, 10) || DEFAULT_MAX_TURNS_QUICK),
                      ),
                    )
                  }
                />
                <p className="mt-1.5 text-[10px] leading-snug text-[var(--text-muted)]">
                  Default {DEFAULT_MAX_TURNS_QUICK} for a tight loop (enough for a few tool
                  rounds). Use 128–512 for long horizons (e.g. full season).
                </p>

                <button
                  type="button"
                  className="btn-primary mt-5 shadow-[0_0_24px_rgba(34,197,94,0.28)]"
                  disabled={status === "running"}
                  onClick={run}
                >
                  {status === "running" ? "Match in play…" : "Kick off run"}
                </button>
                {status === "running" && (
                  <button
                    type="button"
                    className="btn-ghost mt-2 w-full"
                    onClick={stop}
                  >
                    Stop
                  </button>
                )}
              </div>
            </aside>

          <div
            className={`m8-stage__col--orb flex flex-col items-center justify-center ${mounted && introDone ? "oracle-entrance" : ""}`}
            style={{ animationDelay: mounted && introDone ? "0.04s" : undefined }}
          >
            <div className="orchestra-orb-column relative z-10 flex flex-col items-center">
              <MagicEightBall
                variant="stage"
                status={ballStatus}
                hint={ballHint}
                ready={mounted && introDone}
              />
            </div>
          </div>

          <aside
            className={`m8-stage__col--trace flex h-full min-h-0 min-w-0 flex-col ${mounted && introDone ? "oracle-entrance" : ""}`}
            aria-label="Live trace stream"
            style={{
              animationDelay: mounted && introDone ? "0.1s" : undefined,
            }}
          >
            <div
              className={`fpl-trace-realm flex h-full min-h-[min(260px,38vh)] min-w-0 flex-1 flex-col xl:max-h-[min(88vh,900px)] ${
                status === "running" ? "fpl-trace-realm--live" : ""
              }`}
            >
              <div className="fpl-trace-realm__glow" aria-hidden />
              <div className="fpl-trace-realm__vignette" aria-hidden />
              <div className="fpl-trace-realm__ring" aria-hidden />
              <div className="fpl-trace-inner flex min-h-0 flex-1 flex-col p-4 md:p-5">
                {promptFetch && status === "running" && (
                  <div
                    className="mb-3 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2.5 text-[11px] leading-snug text-amber-50/95"
                    role="status"
                    aria-live="polite"
                  >
                    <p className="font-semibold text-amber-100">
                      Pitch-side · fetching task prompt (GET /prompt)
                    </p>
                    <p className="mt-1 text-amber-100/85">
                      Attempt{" "}
                      <span className="mono font-semibold">
                        {promptFetch.attempt}/{promptFetch.maxAttempts}
                      </span>
                      {promptFetch.httpStatus != null && (
                        <>
                          {" "}
                          · last{" "}
                          <span className="mono">HTTP {promptFetch.httpStatus}</span>
                        </>
                      )}
                      {promptFetch.reason === "empty_prompt" && (
                        <span> · empty body (sandbox still wiring prompt)</span>
                      )}
                      {promptFetch.waitMs > 0 && (
                        <span>
                          {" "}
                          · next try in ~{Math.round(promptFetch.waitMs / 100) / 10}s
                        </span>
                      )}
                    </p>
                  </div>
                )}
                {(runBoard.lastPrompt || promptFetch) && (
                  <div className="mb-3 overflow-hidden rounded-2xl border border-sky-400/25 bg-[linear-gradient(180deg,rgba(14,116,144,0.22),rgba(2,6,23,0.7))] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2.5">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-300/95">
                          Live briefing
                        </p>
                        <p className="mt-0.5 text-[11px] text-sky-100/75">
                          The exact prompt driving the current run.
                        </p>
                      </div>
                      {runBoard.lastPrompt ? (
                        <span className="rounded-full border border-sky-300/20 bg-sky-400/10 px-2.5 py-0.5 text-[10px] font-semibold text-sky-100">
                          {runBoard.lastPrompt.source === "matrix_task"
                            ? "Matrix task prompt"
                            : runBoard.lastPrompt.source === "fallback"
                              ? "Built-in fallback prompt"
                              : "Session prompt"}
                        </span>
                      ) : (
                        <span className="rounded-full border border-amber-300/20 bg-amber-400/10 px-2.5 py-0.5 text-[10px] font-semibold text-amber-100">
                          Fetching prompt…
                        </span>
                      )}
                    </div>
                    <div className="px-3 py-3">
                      <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-black/30 p-3 text-[11px] leading-relaxed text-sky-50/92">
                        {runBoard.lastPrompt?.text || "Waiting for prompt text. If /prompt stays unavailable, the app will fall back automatically."}
                      </pre>
                    </div>
                  </div>
                )}
                {(status === "running" || status === "done" || status === "error") && (
                  <div className="mb-3 rounded-xl border border-emerald-400/30 bg-emerald-950/40 px-3 py-3 text-[11px] leading-snug shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-300/90">
                        Live scoreboard
                      </span>
                      {status === "done" && done && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            done.finished
                              ? "bg-emerald-500/25 text-emerald-100"
                              : "bg-amber-500/20 text-amber-100"
                          }`}
                        >
                          {done.finished ? "Completed · env finished" : "Ended · no terminal step"}
                        </span>
                      )}
                      {status === "running" && runBoard.lastFinished && (
                        <span className="rounded-full bg-emerald-500/25 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-100">
                          Env signalled finished
                        </span>
                      )}
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                          Last step r
                        </p>
                        <p className="mono mt-0.5 text-lg font-bold tabular-nums text-amber-300">
                          {(status === "done" && done
                            ? done.lastReward
                            : runBoard.lastR
                          ).toFixed(4)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                          Session ∑ r
                        </p>
                        <p className="mono mt-0.5 text-lg font-bold tabular-nums text-emerald-200/95">
                          {runBoard.sumR.toFixed(4)}
                        </p>
                        <p className="mt-0.5 text-[9px] text-[var(--text-muted)]">
                          Sum of env step rewards (dense FPL signal).
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                          Turn budget
                        </p>
                        <p className="mono mt-0.5 text-base font-semibold text-[var(--text)]">
                          {currentTurn > 0 ? `${currentTurn} / ${maxTurns}` : `0 / ${maxTurns}`}
                        </p>
                        <p className="mt-0.5 text-[9px] text-[var(--text-muted)]">
                          LLM rounds (not gameweeks).
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 rounded-lg bg-black/30 px-2.5 py-2">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-emerald-400/80">
                        Latest model action
                      </p>
                      {runBoard.lastToolCall ? (
                        <>
                          <p className="mono mt-1 font-semibold text-emerald-50/95">
                            {runBoard.lastToolCall.name}
                          </p>
                          <p className="mt-0.5 break-words text-[10px] text-emerald-200/70">
                            {runBoard.lastArgsHint}
                          </p>
                        </>
                      ) : (
                        <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                          {status === "running"
                            ? "Waiting for first tool call…"
                            : "No tool calls in this trace."}
                        </p>
                      )}
                    </div>
                    {runBoard.envSteps.length > 0 && (
                      <div className="mt-2">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                          Recent env replies (newest right)
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {runBoard.envSteps.slice(-8).map((s, i) => (
                            <span
                              key={`${s.turn}-${s.name}-${i}`}
                              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-black/35 px-2 py-1 text-[10px] text-emerald-100/90"
                              title={s.finished ? "finished=true" : "continues"}
                            >
                              <span className="text-[var(--text-muted)]">T{s.turn}</span>
                              <span className="mono font-medium">{s.name}</span>
                              <span className="mono text-amber-200/95">
                                {s.reward >= 0 ? "+" : ""}
                                {s.reward.toFixed(2)}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="border-b border-emerald-500/15 pb-3">
                  <h3 className="fpl-trace-heading text-base font-bold tracking-tight md:text-lg">
                    Live trace — tactical moves
                  </h3>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-emerald-200/50">
                    <span className="text-emerald-400/95">Good</span> ·{" "}
                    <span className="text-rose-400/95">Bad</span> ·{" "}
                    <span className="text-amber-300/90">Retry</span> — each card names the
                    play; open <span className="text-emerald-200/80">details</span> for full
                    JSON / text. Newest at bottom.
                  </p>
                </div>

                <div
                  ref={timelineRef}
                  className="oracle-output-scroll mono mt-3 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1 text-[12px]"
                >
                  {timeline.length === 0 && (
                    <p className="rounded-xl border border-dashed border-emerald-500/20 bg-emerald-950/20 px-4 py-10 text-center text-[12px] text-emerald-300/45">
                      Kick off a run — SSE lines from the agent stream here in real time.
                    </p>
                  )}
                  {timeline.map((item) => (
                    <TraceCard key={item.id} item={item} />
                  ))}
                </div>
              </div>
            </div>
          </aside>
          </div>

          {err && status === "error" && (
          <div
            className="m8-stage-theater__error p-4 md:p-4"
            role="alert"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-red-300">
                  Error (full message)
                </p>
                <p className="mt-1 text-[11px] text-red-200/80">
                  Copy the block below when reporting issues.
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-100 hover:bg-red-500/20"
                onClick={copyError}
              >
                Copy error
              </button>
            </div>
            <pre className="timeline-scroll mono mt-3 max-h-[min(50vh,420px)] overflow-auto rounded-lg border border-red-500/20 bg-black/40 p-3 text-[11px] leading-relaxed text-red-100/95 whitespace-pre-wrap">
              {err}
            </pre>
            {fatalHint && (
              <p className="mt-3 border-t border-red-500/20 pt-3 text-sm whitespace-pre-wrap text-amber-100/95">
                <span className="font-semibold text-amber-300">How to fix: </span>
                {fatalHint}
              </p>
            )}
          </div>
          )}
        </div>

        <section
          className={`mx-auto mt-8 max-w-3xl space-y-2 pb-16 ${mounted && introDone ? "oracle-entrance" : ""}`}
        >
          <details className="oracle-card p-0">
            <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-emerald-200/95">
              About, links &amp; disclaimer
            </summary>
            <div className="space-y-3 border-t border-white/10 px-5 pb-5 pt-4 text-sm leading-relaxed text-[var(--text-muted)]">
              <p>
                Your LLM peers into{" "}
                <span className="text-cyan-300/95">the FPL environment</span> on{" "}
                <a
                  className="text-amber-400 underline-offset-2 hover:underline"
                  href="https://sessions.openreward.ai"
                  target="_blank"
                  rel="noreferrer"
                >
                  OpenReward sessions
                </a>
                , powered by{" "}
                <a
                  className="text-amber-400 underline-offset-2 hover:underline"
                  href="https://openrouter.ai/"
                  target="_blank"
                  rel="noreferrer"
                >
                  OpenRouter
                </a>
                . Default model:{" "}
                <span className="text-[var(--text)]">Grok 4.20</span>.
              </p>
              <p className="border-l-2 border-emerald-500/35 pl-3 text-[12px] text-[var(--text-dim)]">
                <span className="font-semibold text-emerald-300/90">Note:</span>{" "}
                Hobby project for exploring OpenReward FPL runs.
              </p>
              <div className="flex flex-wrap gap-2 text-xs">
                <a
                  className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[var(--text-muted)] transition hover:border-emerald-400/40 hover:text-emerald-100"
                  href="https://docs.openreward.ai/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Docs
                </a>
                <a
                  className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[var(--text-muted)] transition hover:border-emerald-400/40 hover:text-emerald-100"
                  href="https://openreward.ai/keys"
                  target="_blank"
                  rel="noreferrer"
                >
                  OpenReward keys
                </a>
                <a
                  className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[var(--text-muted)] transition hover:border-emerald-400/40 hover:text-emerald-100"
                  href="https://openrouter.ai/keys"
                  target="_blank"
                  rel="noreferrer"
                >
                  OpenRouter keys
                </a>
              </div>
            </div>
          </details>

          <details className="oracle-card p-0">
            <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-emerald-200/95">
              Pipeline, question &amp; results
            </summary>
            <div className="space-y-4 border-t border-white/10 px-5 pb-5 pt-4">
              {questionTitle && (
                <div className="oracle-card relative overflow-hidden p-5 md:p-6">
                  <div
                    className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-emerald-500/15 blur-3xl"
                    aria-hidden
                  />
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-300/90">
                    The question
                  </p>
                  <p className="mt-2 text-lg font-semibold leading-snug text-[var(--text)] md:text-xl">
                    {questionTitle}
                  </p>
                  <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                    Task {meta ? `${meta.split} #${meta.taskIndex}` : "—"} ·
                    FPL reports environment rewards and `finished` flags rather than a judge verdict.
                  </p>
                </div>
              )}

              <div className="oracle-card p-4 md:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-200/85">
                    Pipeline (broadcast)
                  </h3>
                  {status === "running" && (
                    <span className="mono text-[10px] text-[var(--text-muted)]">
                      step {activeStep + 1}/{PIPELINE_STEPS.length}
                    </span>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {PIPELINE_STEPS.map((s, i) => {
                    const doneStep = i < activeStep;
                    const active = i === activeStep;
                    const failed = status === "error" && i === activeStep;
                    return (
                      <div
                        key={s.id}
                        className={`flex min-w-[140px] flex-col gap-0.5 rounded-xl border px-3 py-2 text-[11px] transition ${
                          failed
                            ? "border-red-500/50 bg-red-500/10 text-red-200"
                            : doneStep
                              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                              : active
                                ? "ring-1 ring-emerald-400/45 border-emerald-400/50 bg-emerald-500/15 text-emerald-100"
                                : "border-white/10 bg-white/[0.02] text-[var(--text-dim)]"
                        }`}
                      >
                        <span className="font-semibold text-[var(--text)]">
                          {s.broadcast}
                        </span>
                        <span className="mono text-[10px] opacity-70">{s.label}</span>
                      </div>
                    );
                  })}
                </div>
                {initAttempt && status === "running" && (
                  <div className="mt-4">
                    <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                      <span>Binding task (POST /create — retries on 5xx)</span>
                      <span className="mono">
                        attempt {initAttempt.current}/{initAttempt.max}
                      </span>
                    </div>
                    <div className="reward-meter mt-2">
                      <i style={{ width: `${initBarPct}%` }} />
                    </div>
                  </div>
                )}
              </div>

              <div className="oracle-card relative overflow-hidden p-4 md:p-5">
                {status === "running" && (
                  <div
                    className="shimmer-bar absolute inset-x-0 top-0 h-0.5"
                    aria-hidden
                  />
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`inline-flex h-3 w-3 rounded-full ${
                      status === "running"
                        ? "animate-pulse-ring bg-emerald-400"
                        : status === "done"
                          ? "bg-cyan-400"
                          : status === "error"
                            ? "bg-red-400"
                            : "bg-[var(--text-dim)]"
                    }`}
                  />
                  <span className="text-sm font-medium capitalize text-emerald-100/95">
                    {status === "idle"
                      ? "Ready"
                      : status === "running"
                        ? "Live"
                        : status}
                  </span>
                  {status === "running" && currentTurn > 0 && (
                    <span className="mono text-xs text-[var(--text-muted)]">
                      turn {currentTurn}/{maxTurns}
                    </span>
                  )}
                  {phase && (
                    <span className="mono text-xs text-amber-200/80">
                      {phase}
                    </span>
                  )}
                  {(tokensAcc.in > 0 || tokensAcc.out > 0) && (
                    <span className="mono ml-auto text-[11px] text-[var(--text-muted)]">
                      in {tokensAcc.in.toLocaleString()} tok · out{" "}
                      {tokensAcc.out.toLocaleString()} tok · ~{formatUsd(estimatedUsd)}
                    </span>
                  )}
                </div>

                {done && (
                  <div
                    className={`mt-4 grid gap-4 border-t border-white/10 pt-4 ${
                      hasTerminalAnswer ? "md:grid-cols-2" : ""
                    }`}
                  >
                    <div>
                      <p className="text-xs font-medium text-[var(--text-muted)]">
                        Last environment reward
                      </p>
                      <p className="mt-1 text-2xl font-bold text-amber-300">
                        {done.lastReward.toFixed(4)}
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                        Episode finished: {done.finished ? "yes" : "no"} · LLM
                        turns: {done.agentTurns}
                      </p>
                      <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                        FPL rewards are raw environment scores, typically gameweek points or
                        penalties, so they are not normalized to a 0-100% meter.
                      </p>
                    </div>
                    {hasTerminalAnswer && (
                      <div>
                        <p className="text-xs font-medium text-[var(--text-muted)]">
                          Terminal answer
                        </p>
                        <p className="mt-1 text-lg font-semibold text-[var(--text)]">
                          {done.finalAnswer ?? "—"}
                        </p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">
                          Confidence:{" "}
                          {done.finalConfidence != null
                            ? `${(done.finalConfidence * 100).toFixed(1)}%`
                            : "—"}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {toolNames.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {toolNames.map((n) => (
                    <span
                      key={n}
                      className="mono rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] text-emerald-200"
                    >
                      {n}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </details>

          <details className="oracle-card p-0">
            <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-emerald-200/95">
              Full task prompt
            </summary>
            <div className="border-t border-white/10 px-5 pb-5 pt-4">
              <pre className="mono max-h-[min(50vh,360px)] overflow-y-auto whitespace-pre-wrap rounded-xl border border-emerald-500/15 bg-black/35 p-3 text-[11px] leading-relaxed text-emerald-100/75 backdrop-blur-sm">
                {promptText || "…"}
              </pre>
            </div>
          </details>

          <details className="oracle-card p-0">
            <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-emerald-200/95">
              Cost estimate &amp; session
            </summary>
            <div className="border-t border-white/10 px-5 pb-5 pt-4">
              <div className="oracle-card p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300/90">
                  OpenRouter cost (estimate)
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                  Based on public list rates for the selected model. OpenReward session
                  time is separate. Your invoice may differ by provider.
                </p>
                <div className="mt-3 space-y-2 rounded-xl border border-white/10 bg-black/25 p-3 text-[11px]">
                  <div className="flex justify-between gap-2 text-[var(--text-muted)]">
                    <span>Model</span>
                    <span className="mono max-w-[180px] truncate text-right text-emerald-200/90">
                      {model}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-[var(--text-muted)]">
                    <span>List price</span>
                    <span className="mono text-emerald-200/90">
                      ${pricing.inputPerM.toFixed(3)}/M in · $
                      {pricing.outputPerM.toFixed(3)}/M out
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-white/10 pt-2">
                    <span className="text-[var(--text-muted)]">Tokens (in / out)</span>
                    <span className="mono text-[var(--text)]">
                      {tokensAcc.in.toLocaleString()} ·{" "}
                      {tokensAcc.out.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 font-semibold">
                    <span className="text-emerald-200/95">Est. spend</span>
                    <span className="mono text-lg text-amber-300">
                      {formatUsd(estimatedUsd)}
                    </span>
                  </div>
                </div>
              </div>

              {meta && (
                <div className="oracle-card mono mt-4 p-4 text-[11px] leading-relaxed text-[var(--text-muted)]">
                  <div>
                    <span className="text-[var(--cyan)]">env</span>{" "}
                    {meta.deployment}
                  </div>
                  <div>
                    <span className="text-[var(--cyan)]">split</span> {meta.split}{" "}
                    · <span className="text-[var(--cyan)]">idx</span>{" "}
                    {meta.taskIndex}
                  </div>
                  <div>
                    <span className="text-[var(--cyan)]">model</span> {meta.model}
                  </div>
                  {meta.environmentUrl && (
                    <a
                      href={meta.environmentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-block text-amber-400/90 hover:underline"
                    >
                      Open environment card →
                    </a>
                  )}
                </div>
              )}
            </div>
          </details>

          <details className="oracle-card p-4">
            <summary className="cursor-pointer text-sm font-semibold text-emerald-200/90">
              502 / upstream errors — what they mean
            </summary>
            <div className="mt-3 space-y-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
              <p>
                A <strong className="text-[var(--text)]">502</strong> with{" "}
                <code className="mono rounded bg-black/30 px-1 py-0.5">
                  upstream request failed
                </code>{" "}
                comes from OpenReward’s session layer: your API key was accepted,
                but the connection to the{" "}
                <strong className="text-[var(--text)]">
                  FPL environment backend
                </strong>{" "}
                failed (overload, cold start, OOM while loading HuggingFace data, or transient outage). It is{" "}
                <strong className="text-[var(--text)]">not</strong> caused by
                your OpenRouter key. This app waits ~12s after session creation before binding the task (see{" "}
                <code className="mono">OPENREWARD_CREATE_WARMUP_MS</code>
                ).
              </p>
              <p>
                The Python SDK uses a <strong className="text-[var(--text)]">separate ephemeral session</strong> for{" "}
                <code className="mono">POST /task</code> (see{" "}
                <code className="mono">matrix_sid_provider</code> in the SDK), then deletes it.{" "}
                <code className="mono">POST /task</code> must{" "}
                <strong className="text-[var(--text)]">not</strong> be called on the same session ID as{" "}
                <code className="mono">POST /create</code>. This app now does that, then creates your agent session and binds the task.
              </p>
              <p>
                Refreshing your <strong className="text-[var(--text)]">OpenRouter</strong> key does not change OpenReward 502s — billing and OpenReward keys are unrelated to OpenRouter.
              </p>
              <p className="text-emerald-200/80">
                Try: wait a few minutes → Run again → change task index or split
                → confirm your OpenReward key at{" "}
                <a
                  className="underline"
                  href="https://openreward.ai/keys"
                  target="_blank"
                  rel="noreferrer"
                >
                  openreward.ai/keys
                </a>
                .
              </p>
            </div>
          </details>
        </section>
      </div>

      {!introDone && (
        <PitchIntro
          ready={mounted}
          onComplete={() => setIntroDone(true)}
        />
      )}
    </div>
  );
}

type TraceTone =
  | "success"
  | "fail"
  | "warn"
  | "neutral"
  | "info"
  | "violet"
  | "cyan";

function traceShellClass(tone: TraceTone): string {
  const base = "trace-card fpl-trace-line";
  const map: Record<TraceTone, string> = {
    success: `${base} trace-card--success`,
    fail: `${base} trace-card--fail`,
    warn: `${base} trace-card--warn`,
    neutral: `${base} trace-card--neutral`,
    info: `${base} trace-card--info`,
    violet: `${base} trace-card--violet`,
    cyan: `${base} trace-card--cyan`,
  };
  return map[tone];
}

function getTraceTone(item: TimelineItem): TraceTone {
  switch (item.kind) {
    case "tool_result": {
      if (item.verdict === "approved") return "success";
      if (item.verdict === "rejected") return "fail";
      if (item.verdict === "uncertain") return "warn";
      return "neutral";
    }
    case "init_progress": {
      const p = item.payload;
      const k = p.kind as string | undefined;
      if (k === "success") return "success";
      if (k === "before_retry") return "warn";
      if (k === "attempt_result") {
        return p.willRetry ? "warn" : "fail";
      }
      if (k === "task_fetch") {
        const d = String((p as { detail?: unknown }).detail ?? "").toLowerCase();
        if (
          d.includes("error") ||
          d.includes("fail") ||
          d.includes("lookup error")
        ) {
          return "fail";
        }
        return "info";
      }
      return "neutral";
    }
    case "warning":
      return "warn";
    case "prompt":
      return "info";
    case "phase":
      return "neutral";
    case "assistant":
      return "violet";
    case "tool_call":
      return "cyan";
    default:
      return "neutral";
  }
}

function TraceOutcomeBadge({ tone }: { tone: TraceTone }) {
  const labels: Record<TraceTone, string> = {
    success: "Good",
    fail: "Bad",
    warn: "Retry",
    neutral: "Neutral",
    info: "Info",
    violet: "Brief",
    cyan: "Play",
  };
  return (
    <span
      className={`trace-outcome trace-outcome--${tone}`}
      title="How to read this line"
    >
      {labels[tone]}
    </span>
  );
}

function traceCardShell(item: TimelineItem, body: React.ReactNode) {
  const tone = getTraceTone(item);
  return (
    <div className={traceShellClass(tone)}>
      <div className="mb-2 flex justify-end border-b border-white/[0.06] pb-2">
        <TraceOutcomeBadge tone={tone} />
      </div>
      {body}
    </div>
  );
}

function TraceCard({ item }: { item: TimelineItem }) {
  if (item.kind === "init_progress") {
    const p = item.payload;
    const k = p.kind as string | undefined;
    if (k === "task_fetch") {
      return traceCardShell(
        item,
        <>
          <span className="text-[10px] uppercase tracking-wider text-sky-200/95">
            POST /task
          </span>
          <p className="mt-1 text-[11px] text-sky-50/95">{String(p.detail ?? "")}</p>
        </>,
      );
    }
    if (k === "create_try") {
      const mode = p.mode as string | undefined;
      return traceCardShell(
        item,
        <>
          <span className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
            POST /create
          </span>
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            {mode === "task_spec"
              ? "Payload: { task_spec, env_name } (matches Python SDK when using a Task object)"
              : mode === "split_index_env"
                ? "Payload: { split, index, env_name } (explicit env — AsyncSession when variant / multi-class)"
                : "Payload: { split, index } (matches Python SDK when using split + index only)"}
          </p>
        </>,
      );
    }
    if (k === "before_retry") {
      return traceCardShell(
        item,
        <>
          <span className="text-[10px] uppercase tracking-wider text-amber-200/95">
            Backoff
          </span>
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            Waiting {(p.nextWaitMs as number) / 1000}s before retry (previous HTTP{" "}
            {p.previousStatus as number}).
          </p>
          <pre className="mt-2 max-h-32 overflow-auto rounded border border-white/10 bg-black/30 p-2 text-[10px] text-amber-100/85">
            {String(p.previousBody ?? "").slice(0, 2000)}
            {(String(p.previousBody ?? "").length > 2000 ? "…" : "")}
          </pre>
        </>,
      );
    }
    if (k === "attempt_result") {
      const willRetry = Boolean(p.willRetry);
      return traceCardShell(
        item,
        <>
          <div className="flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            <span>
              POST /create · attempt {String(p.attempt)}/{String(p.maxAttempts)}
              {p.mode ? (
                <span className="ml-2 normal-case text-[var(--text-dim)]">
                  ({String(p.mode)})
                </span>
              ) : null}
            </span>
            <span className="rounded bg-black/40 px-2 py-0.5 mono normal-case text-[var(--text)]">
              HTTP {String(p.httpStatus)}
            </span>
            <span
              className={`normal-case ${willRetry ? "text-amber-200" : "text-rose-200"}`}
            >
              {willRetry ? "will retry" : "stop / fail"}
            </span>
          </div>
          <pre className="mt-2 max-h-40 max-w-full overflow-auto whitespace-pre-wrap rounded border border-white/10 bg-black/30 p-2 text-[10px] text-[var(--text-muted)]">
            {String(p.bodyText ?? "").slice(0, 4000)}
            {(String(p.bodyText ?? "").length > 4000 ? "…" : "")}
          </pre>
        </>,
      );
    }
    if (k === "success") {
      return traceCardShell(
        item,
        <>
          <span className="text-[10px] uppercase tracking-wider text-emerald-200/95">
            Task bound
          </span>
          <p className="mt-1 text-[11px] text-emerald-50/95">
            POST /create succeeded (attempt {String(p.attempt)}, mode{" "}
            {String(p.mode)}).
          </p>
        </>,
      );
    }
    return traceCardShell(
      item,
      <pre className="whitespace-pre-wrap text-[10px] text-[var(--text-dim)]">
        {JSON.stringify(p, null, 2)}
      </pre>,
    );
  }
  if (item.kind === "phase") {
    return traceCardShell(
      item,
      <>
        <span className="text-[10px] uppercase tracking-wider text-amber-400/90">
          {item.phase}
        </span>
        <p className="text-[11px] text-[var(--text-muted)]">{item.detail}</p>
      </>,
    );
  }
  if (item.kind === "prompt") {
    const sourceLabel =
      item.source === "matrix_task"
        ? "Matrix task prompt"
        : item.source === "fallback"
          ? "Built-in fallback prompt"
          : "Session prompt";
    return traceCardShell(
      item,
      <>
        <span className="text-[10px] uppercase tracking-wider text-sky-200/95">
          Model prompt
        </span>
        <p className="mt-1 text-[11px] text-sky-100/80">{sourceLabel}</p>
        <details className="group mt-2 rounded-lg border border-white/[0.08] bg-black/25 open:border-sky-500/25">
          <summary className="cursor-pointer list-none px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-sky-300/90 marker:content-none [&::-webkit-details-marker]:hidden">
            Full prompt sent to the model
          </summary>
          <pre className="max-h-[min(52vh,480px)] overflow-auto whitespace-pre-wrap border-t border-white/[0.06] px-3 py-2 text-[11px] leading-relaxed text-[var(--text)]/92">
            {item.text}
          </pre>
        </details>
      </>,
    );
  }
  if (item.kind === "warning") {
    return traceCardShell(
      item,
      <p className="text-[11px] text-amber-50/95">{item.message}</p>,
    );
  }
  if (item.kind === "assistant") {
    const move = describeAssistantMove(item.turn, item.content);
    return traceCardShell(
      item,
      <>
        <div className="flex flex-wrap items-baseline gap-2 text-[10px] uppercase tracking-wider text-emerald-200/95">
          <span>Manager brief · turn {item.turn}</span>
          {item.model && (
            <span className="normal-case text-[var(--text-dim)]">{item.model}</span>
          )}
          {item.usage && (
            <span className="normal-case text-[var(--text-dim)]">
              +{item.usage.completion_tokens ?? 0} out tok
            </span>
          )}
        </div>
        <p className="mt-2 text-[13px] font-semibold leading-snug text-amber-100/95">
          {move.headline}
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-emerald-200/75">
          {move.tagline}
        </p>
        <details className="group mt-2 rounded-lg border border-white/[0.08] bg-black/25 open:border-emerald-500/25">
          <summary className="cursor-pointer list-none px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-emerald-300/90 marker:content-none [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-2">
              Full model message
              <span className="rounded bg-white/5 px-1.5 py-0.5 text-[9px] font-normal normal-case text-[var(--text-muted)] group-open:hidden">
                expand
              </span>
            </span>
          </summary>
          <pre className="max-h-[min(52vh,480px)] overflow-auto whitespace-pre-wrap border-t border-white/[0.06] px-3 py-2 text-[12px] leading-relaxed text-[var(--text)]/95">
            {item.content || "(no text — tool calls only)"}
          </pre>
        </details>
      </>,
    );
  }
  if (item.kind === "tool_call") {
    const move = describeFplToolMove(item.name, item.arguments);
    return traceCardShell(
      item,
      <>
        <div className="flex flex-wrap items-baseline gap-2 text-[10px] uppercase tracking-wider text-cyan-200/95">
          <span>Tactical play · turn {item.turn}</span>
          <span className="mono normal-case text-cyan-100/80">{item.name}</span>
        </div>
        <p className="mt-2 text-[13px] font-semibold leading-snug text-cyan-50/95">
          {move.headline}
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-cyan-100/60">
          {move.tagline}
        </p>
        {move.bullets.length > 0 && (
          <ul className="mt-2 list-inside list-disc space-y-0.5 text-[11px] text-[var(--text-muted)]">
            {move.bullets.map((b, i) => (
              <li key={i} className="break-words pl-0.5">
                {b}
              </li>
            ))}
          </ul>
        )}
        <details className="group mt-2 rounded-lg border border-white/[0.08] bg-black/25 open:border-cyan-500/25">
          <summary className="cursor-pointer list-none px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-cyan-300/90 marker:content-none [&::-webkit-details-marker]:hidden">
            Raw tool JSON
          </summary>
          <pre className="max-h-[min(40vh,360px)] overflow-auto border-t border-white/[0.06] px-3 py-2 text-[11px] text-[var(--text-muted)]">
            {JSON.stringify(item.arguments, null, 2)}
          </pre>
        </details>
      </>,
    );
  }
  if (item.kind === "tool_result") {
    const v = item.verdict;
    const move = describeEnvReplyMove(item.name, item.finished);
    return traceCardShell(
      item,
      <>
        <p className="text-[13px] font-semibold leading-snug text-emerald-100/95">
          {move.headline}
        </p>
        <p className="mt-1 text-[11px] text-emerald-200/65">{move.tagline}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Env · {item.name}
          </span>
          {v === "approved" && (
            <span className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold oracle-chip-approved">
              Goal — approved
            </span>
          )}
          {v === "rejected" && (
            <span className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold oracle-chip-rejected">
              Blocked — rejected
            </span>
          )}
          {v === "uncertain" && (
            <span className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold oracle-chip-uncertain">
              VAR — unclear
            </span>
          )}
          <span className="rounded bg-black/30 px-2 py-0.5 text-amber-300/95">
            r={item.reward.toFixed(4)}
          </span>
          {item.finished && (
            <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-100">
              Full time
            </span>
          )}
        </div>
        <details className="group mt-2 rounded-lg border border-white/[0.08] bg-black/25 open:border-emerald-500/20">
          <summary className="cursor-pointer list-none px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-emerald-300/85 marker:content-none [&::-webkit-details-marker]:hidden">
            Full environment response
          </summary>
          <pre className="max-h-[min(52vh,480px)] overflow-auto whitespace-pre-wrap border-t border-white/[0.06] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
            {item.text}
          </pre>
        </details>
      </>,
    );
  }
  return null;
}
