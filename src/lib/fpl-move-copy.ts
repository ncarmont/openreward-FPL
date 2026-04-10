/**
 * Maps tool names + args to football-flavoured "tactical move" copy for the live trace.
 * Tool IDs align with OpenReward docs for GeneralReasoning/FPL (sandbox + FPL tools).
 */

export type FplMoveDescription = {
  headline: string;
  tagline: string;
  bullets: string[];
};

function str(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

function truncate(s: string, n: number): string {
  const t = s.trim();
  if (t.length <= n) return t;
  return `${t.slice(0, n - 1)}…`;
}

function argsToBullets(args: Record<string, unknown>): string[] {
  const out: string[] = [];
  const keys = Object.keys(args);
  if (keys.length === 0) return ["(no arguments)"];

  for (const k of keys.slice(0, 12)) {
    const v = args[k];
    if (v === undefined) continue;
    const line =
      typeof v === "object" && v !== null
        ? `${k}: ${truncate(JSON.stringify(v), 220)}`
        : `${k}: ${truncate(str(v), 280)}`;
    out.push(line);
  }
  return out;
}

/** Official FPL + sandbox tools from OpenReward docs (exact `function.name` values). */
const FPL_DOC_TOOLS: Record<
  string,
  { headline: string; tagline: string }
> = {
  bash: {
    headline: "Shell — bash",
    tagline:
      "Runs a command in the task sandbox (2 CPU / 2GB, Python 3.12 image); work from /home/ubuntu.",
  },
  edit: {
    headline: "Patch file — edit",
    tagline: "Exact string replace in a sandbox file (computer tool).",
  },
  multi_edit: {
    headline: "Batch patch — multi_edit",
    tagline: "Multiple structured edits in one file.",
  },
  glob: {
    headline: "Find files — glob",
    tagline: "Glob search paths in the sandbox filesystem.",
  },
  grep: {
    headline: "Search — grep",
    tagline: "Pattern search in sandbox files (computer tool).",
  },
  list_fixtures: {
    headline: "Fixture board — list_fixtures",
    tagline:
      "Lists gameweek fixtures with team names, IDs, kickoff times (optional gameweek).",
  },
  list_players: {
    headline: "Scout list — list_players",
    tagline:
      "Paginated players by position. Positions must be GK, DEF, MID, or FWD — not GKP.",
  },
  ls: {
    headline: "Directory listing — ls",
    tagline: "Lists files/dirs in the sandbox (default .).",
  },
  make_initial_transfers: {
    headline: "Initial XV — make_initial_transfers",
    tagline:
      "Pick 15 players: 2 GK, 5 DEF, 5 MID, 3 FWD; £100.0m budget; max 3 per club.",
  },
  make_transfer: {
    headline: "Transfer window — make_transfer",
    tagline:
      "After GW1: paired players_out / players_in; extra moves cost −4 pts each (free transfers roll).",
  },
  next_gameweek: {
    headline: "Advance GW — next_gameweek",
    tagline:
      "Moves to next gameweek; primary season reward comes back here (dense, no LLM grader).",
  },
  pick_starting_xi: {
    headline: "Line-up — pick_starting_xi",
    tagline:
      "11 starters + substitute_order (4 subs, priority for auto-subs); valid FPL formation.",
  },
  play_chip: {
    headline: "Chip — play_chip",
    tagline:
      "wildcard, bench_boost, or triple_captain — each once per season unless rules say otherwise.",
  },
  read: {
    headline: "Read file — read",
    tagline: "Reads a path in the sandbox (offset/limit optional).",
  },
  set_captain: {
    headline: "Armband — set_captain",
    tagline:
      "Captain (2×) and vice-captain from your 15; VC gets 2× if captain doesn’t play.",
  },
  todo_write: {
    headline: "Plan — todo_write",
    tagline: "Task list for long-horizon planning (agent-side organisation).",
  },
  view_current_squad: {
    headline: "Team sheet — view_current_squad",
    tagline: "Shows squad, starting XI order, captain/vice, formation state.",
  },
  write: {
    headline: "Write file — write",
    tagline: "Writes content to a path under the sandbox (e.g. ML code in /home/ubuntu).",
  },
};

const SUBMIT_SYNONYMS = new Set([
  "submit_answer",
  "submitanswer",
  "submit_forecast",
  "submitforecast",
]);

export function describeFplToolMove(
  name: string,
  args: Record<string, unknown>,
): FplMoveDescription {
  const lower = name.toLowerCase();
  const bullets = argsToBullets(args);

  const doc = FPL_DOC_TOOLS[lower];
  if (doc) {
    return { headline: doc.headline, tagline: doc.tagline, bullets };
  }

  if (SUBMIT_SYNONYMS.has(lower) || lower.includes("submit")) {
    const answer = str(args.answer ?? args.prediction ?? args.text ?? "");
    const conf = args.confidence ?? args.probability;
    const headline =
      answer.trim().length > 0
        ? `Final call — ${truncate(answer, 72)}`
        : "Final call — submit_answer";
    const tagline =
      typeof conf === "number"
        ? `Confidence ${(conf > 1 ? conf / 100 : conf).toFixed(3)} · terminal answer tool`
        : "Used on non-FPL deployments; FPL ends via environment tools such as next_gameweek.";
    return { headline, tagline, bullets };
  }

  if (
    lower.includes("search") ||
    lower.includes("lookup") ||
    (lower.includes("query") && !lower.startsWith("list_"))
  ) {
    return {
      headline: `Scouting run — ${name}`,
      tagline: "Search / retrieval style tool.",
      bullets,
    };
  }

  if (
    lower.includes("python") ||
    lower.includes("exec") ||
    lower === "run_terminal_cmd"
  ) {
    return {
      headline: `Training drill — ${name}`,
      tagline: "Code or command execution in the sandbox.",
      bullets,
    };
  }

  if (
    lower === "read" ||
    lower.startsWith("read_") ||
    (lower.includes("file") && !lower.startsWith("list_"))
  ) {
    return {
      headline: `File read — ${name}`,
      tagline: "Reading paths or file content in the env.",
      bullets,
    };
  }

  return {
    headline: `Tactical play — ${name}`,
    tagline:
      "Model-chosen tool. Expand for full JSON — should match GET /tools for this deployment.",
    bullets,
  };
}

export function describeAssistantMove(turn: number, content: string): {
  headline: string;
  tagline: string;
} {
  const first = content
    .split(/\n+/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  return {
    headline: `Manager brief · turn ${turn}`,
    tagline: first
      ? truncate(first, 140)
      : "(No prose — the model went straight to tools.)",
  };
}

export function describeEnvReplyMove(
  toolName: string,
  finished: boolean,
): { headline: string; tagline: string } {
  const t = toolName.toLowerCase();

  if (t === "next_gameweek") {
    return {
      headline: "GW result — next_gameweek",
      tagline: finished
        ? "Episode may end here depending on task; reward reflects GW points formula in docs."
        : "Gameweek advanced; check reward and whether the season task continues.",
    };
  }
  if (t === "make_transfer") {
    return {
      headline: "Transfer outcome — make_transfer",
      tagline:
        "Immediate hit for extra transfers; bank and squad update (see env text).",
    };
  }
  if (t === "make_initial_transfers") {
    return {
      headline: "Squad locked — make_initial_transfers",
      tagline: "Initial 15 selected; reward often 1.0 on success per environment rules.",
    };
  }
  if (t === "play_chip") {
    return {
      headline: "Chip status — play_chip",
      tagline: "Wildcard / Bench Boost / Triple Captain consumed for the season when played.",
    };
  }

  return {
    headline: `Pitch report · ${toolName}`,
    tagline: finished
      ? "Environment marked finished=true — episode complete or terminal step."
      : "Partial reward possible; episode continues until finished or max turns.",
  };
}
