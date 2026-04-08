import { ApiCodePanel } from "@/components/api-code-panel";
import { PitchHero } from "@/components/pitch-hero";
import { BIBTEX, FPL_ENV_NAME, FPL_TOOLS } from "@/lib/fpl-code-samples";
import { BibtexCopy } from "@/components/bibtex-copy";

const SIDEBAR = [
  { href: "#overview", label: "Overview" },
  { href: "#api", label: "API" },
  { href: "#tasks", label: "Tasks" },
  { href: "#readme", label: "README" },
  { href: "#reward", label: "Reward" },
  { href: "#data", label: "Data" },
  { href: "#tools", label: "Tools" },
  { href: "#compute", label: "Compute" },
  { href: "#horizon", label: "Time horizon" },
  { href: "#difficulty", label: "Difficulty" },
  { href: "#safety", label: "Safety" },
  { href: "#citation", label: "Citations" },
  { href: "#leaderboard", label: "Leaderboard" },
] as const;

export default function Page() {
  return (
    <div className="relative z-10 min-h-screen text-[var(--text)]">
      <div className="pitch-backdrop" aria-hidden />
      <div className="pitch-grid" aria-hidden />

      <header className="fpl-nav sticky top-0 z-40">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
          <a href="#" className="flex items-center gap-2 font-semibold tracking-tight text-emerald-100">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-950/80 ring-1 ring-emerald-500/30">
              <span className="text-sm" aria-hidden>
                OR
              </span>
            </span>
            <span>OpenReward</span>
          </a>
          <nav className="flex flex-wrap items-center gap-4 md:gap-6" aria-label="Primary">
            <a className="fpl-nav-link" href="https://openreward.ai" target="_blank" rel="noreferrer">
              Search
            </a>
            <a className="fpl-nav-link" href="https://openreward.ai" target="_blank" rel="noreferrer">
              Environments
            </a>
            <a className="fpl-nav-link" href="https://openreward.ai" target="_blank" rel="noreferrer">
              Trends
            </a>
            <a
              className="fpl-nav-link"
              href="https://docs.openreward.ai/"
              target="_blank"
              rel="noreferrer"
            >
              Docs
            </a>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8 md:px-6 md:py-10">
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-dim)]">
          <a className="hover:text-emerald-300" href="https://openreward.ai" target="_blank" rel="noreferrer">
            GeneralReasoning
          </a>
          <span aria-hidden>/</span>
          <span className="font-medium text-emerald-200/90">FPL</span>
          <span className="fpl-pill fpl-pill--accent ml-1">Sports Analytics</span>
        </div>

        <nav
          className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-b border-white/10 pb-3 text-[13px]"
          aria-label="Environment sections"
        >
          <a className="text-emerald-200/90 hover:text-emerald-100" href="#overview">
            Overview
          </a>
          <a className="text-[var(--text-muted)] hover:text-emerald-200" href="#horizon">
            Trajectories
          </a>
          <a className="text-[var(--text-muted)] hover:text-emerald-200" href="#tools">
            Tools
          </a>
          <a
            className="text-[var(--text-muted)] hover:text-emerald-200"
            href="https://docs.openreward.ai/"
            target="_blank"
            rel="noreferrer"
          >
            Pricing
          </a>
        </nav>

        <div className="mt-6 grid gap-8 lg:grid-cols-[200px_1fr] lg:gap-10">
          <aside className="hidden lg:block">
            <nav className="sticky top-24 space-y-0.5" aria-label="On this page">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--text-dim)]">
                On this page
              </p>
              {SIDEBAR.map((item) => (
                <a key={item.href} className="fpl-sidebar-link" href={item.href}>
                  {item.label}
                </a>
              ))}
            </nav>
          </aside>

          <main className="min-w-0 space-y-10 fpl-entrance">
            <section id="overview" className="space-y-5 scroll-mt-24">
              <div className="grid gap-5 md:grid-cols-[1.1fr_minmax(0,0.9fr)] md:items-start">
                <div>
                  <h1 className="text-3xl font-bold tracking-tight text-transparent bg-gradient-to-br from-emerald-100 via-lime-200 to-amber-200 bg-clip-text md:text-4xl">
                    FPL
                  </h1>
                  <p className="mt-2 text-sm font-medium text-emerald-200/80">OpenReward Environment</p>
                  <p className="mt-4 text-[15px] leading-relaxed text-[var(--text-muted)]">
                    FPL is an ORS environment that simulates the Fantasy Premier League game. Agents manage a
                    fantasy football team across a full 38-gameweek Premier League season (2024-25), developing and
                    executing ML-based strategies for squad selection, transfers, captaincy, and formation decisions.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <span className="fpl-pill">GeneralReasoning</span>
                    <span className="fpl-pill">FPL</span>
                    <span className="fpl-pill">38 gameweeks</span>
                  </div>
                </div>
                <PitchHero />
              </div>

              <div className="fpl-card p-5 md:p-6">
                <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-amber-200/90">Capabilities</h2>
                <ul className="mt-3 space-y-2 text-sm text-[var(--text-muted)]">
                  <li>Developing machine learning models for player performance prediction</li>
                  <li>Squad selection and management within a £100M budget</li>
                  <li>Transfer strategy and timing optimization</li>
                  <li>Captain selection and starting XI formation decisions</li>
                  <li>Strategic chip usage (Wildcard, Bench Boost, Triple Captain)</li>
                  <li>Long-horizon multi-turn execution (38 gameweeks)</li>
                </ul>
              </div>
            </section>

            <section id="api" className="scroll-mt-24 space-y-3">
              <h2 className="text-lg font-bold text-emerald-100">API &amp; quickstart</h2>
              <p className="text-sm text-[var(--text-muted)]">
                Train an agent loop against <span className="mono text-emerald-200/90">{FPL_ENV_NAME}</span> with the
                OpenReward Python SDK and OpenAI Responses API. Use the tabs to switch views, then copy.
              </p>
              <ApiCodePanel />
            </section>

            <section id="tasks" className="scroll-mt-24 space-y-4">
              <h2 className="text-lg font-bold text-emerald-100">Tasks</h2>
              <div className="fpl-card overflow-hidden">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Split</th>
                      <th>Type</th>
                      <th>Tasks</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="mono text-emerald-200/85">train</td>
                      <td>train</td>
                      <td>1</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section id="readme" className="scroll-mt-24 space-y-4">
              <h2 className="text-lg font-bold text-emerald-100">README</h2>
              <div className="fpl-card p-5 md:p-6 fpl-prose">
                <h3>FPL — season task</h3>
                <p>
                  There is one training task in this environment: <strong className="text-emerald-100/95">2024-25 Season</strong> — the agent manages a fantasy team for the full 2024-25 Premier League season (38 gameweeks).
                </p>
                <p>Each gameweek, the agent must:</p>
                <ul>
                  <li>
                    Select a 15-player squad (2 GK, 5 DEF, 5 MID, 3 FWD) within a £100M budget, with a maximum of 3
                    players per club.
                  </li>
                  <li>Choose a captain (2× points) and vice-captain (fallback if captain does not play).</li>
                  <li>
                    Pick a starting XI with a valid formation (1 GK, 3–5 DEF, 2–5 MID, 1–3 FWD) and set 4 substitutes
                    in priority order.
                  </li>
                  <li>
                    Optionally make transfers (1 free per gameweek, accumulating up to 5; additional transfers cost 4
                    points each).
                  </li>
                  <li>Optionally play a chip (one per season: Wildcard, Bench Boost, or Triple Captain).</li>
                  <li>Advance to the next gameweek to receive results.</li>
                </ul>
              </div>
            </section>

            <section id="reward" className="scroll-mt-24 space-y-4">
              <h2 className="text-lg font-bold text-emerald-100">Reward structure</h2>
              <div className="fpl-card p-5 md:p-6 fpl-prose">
                <p>
                  This is a dense, verifiable reward environment. The primary reward is returned after each gameweek via
                  the <span className="mono text-cyan-200/90">next_gameweek</span> tool. Smaller rewards are also given for
                  completing squad selection (<span className="mono text-cyan-200/90">make_initial_transfers</span> returns
                  reward 1.0) and transfer penalties are reflected immediately (
                  <span className="mono text-cyan-200/90">make_transfer</span> returns the negative penalty as reward).
                </p>
                <div className="formula-block mt-4">
                  GW Points = Σ<sub>Final XI</sub> score<sub>i</sub> + Bench Boost − Transfer Penalty
                </div>
                <p className="mt-4">
                  Each player&apos;s score is their base gameweek points, except the captain whose score is multiplied by 2
                  (or 3 with the Triple Captain chip).
                </p>
                <ul>
                  <li>
                    <strong className="text-emerald-100/90">Bench Boost:</strong> If active, bench players&apos; scores are
                    added to the total.
                  </li>
                  <li>
                    <strong className="text-emerald-100/90">Transfer penalty:</strong> 4 points deducted per transfer beyond
                    free transfers (waived with Wildcard chip).
                  </li>
                  <li>
                    <strong className="text-emerald-100/90">Automatic substitutions:</strong> If a starting player does not
                    play (0 minutes), the highest-priority eligible substitute replaces them.
                  </li>
                  <li>
                    <strong className="text-emerald-100/90">Captain / vice-captain:</strong> If the captain does not play,
                    the vice-captain automatically receives the captain multiplier instead.
                  </li>
                </ul>
                <p>We do not use LLM graders for this task.</p>
              </div>
            </section>

            <section id="data" className="scroll-mt-24 space-y-4">
              <h2 className="text-lg font-bold text-emerald-100">Data</h2>
              <div className="fpl-card p-5 md:p-6 fpl-prose">
                <p>Agents are given access to historical player data for the 2024-25 season, including:</p>
                <ul>
                  <li>Player statistics (names, positions, clubs, values, total points)</li>
                  <li>Fixture schedules with kickoff times</li>
                  <li>Team information</li>
                  <li>Individual player gameweek data (points, minutes played, goals, assists, etc.)</li>
                </ul>
                <p>
                  After each gameweek, the latest data is downloaded to the sandbox for the agent to use in developing
                  strategies. Agents also have access to pre-staged data files mounted at{" "}
                  <span className="mono text-cyan-200/90">/tmp/gr-datasets</span>.
                </p>
              </div>
            </section>

            <section id="tools" className="scroll-mt-24 space-y-4">
              <h2 className="text-lg font-bold text-emerald-100">Tools</h2>
              <p className="text-sm text-[var(--text-muted)]">
                Agents are given access to CLI tools for creating, viewing, and searching a filesystem. They also receive
                environment-specific tools:
              </p>
              <div className="flex flex-wrap gap-2">
                {FPL_TOOLS.map((name) => (
                  <span key={name} className="tool-chip">
                    {name}
                  </span>
                ))}
              </div>
            </section>

            <section id="compute" className="scroll-mt-24 space-y-4">
              <h2 className="text-lg font-bold text-emerald-100">Compute requirements</h2>
              <div className="fpl-card p-5 md:p-6 fpl-prose">
                <p>
                  Agents in FPL are given a sandbox with <strong className="text-emerald-100/90">2 CPUs</strong> and{" "}
                  <strong className="text-emerald-100/90">2GB RAM</strong>, network access enabled, and a{" "}
                  <strong className="text-emerald-100/90">Python 3.12</strong> data science image.
                </p>
              </div>
            </section>

            <section id="horizon" className="scroll-mt-24 space-y-4">
              <h2 className="text-lg font-bold text-emerald-100">Time horizon</h2>
              <div className="fpl-card p-5 md:p-6 fpl-prose">
                <p>
                  FPL is an open-ended, long-horizon environment where agents play through an entire 38-gameweek Premier
                  League season. Each gameweek requires multiple tool calls for squad management (transfers, captaincy,
                  formation) before advancing.
                </p>
              </div>
            </section>

            <section id="difficulty" className="scroll-mt-24 space-y-4">
              <h2 className="text-lg font-bold text-emerald-100">Environment difficulty</h2>
              <div className="fpl-card p-5 md:p-6">
                <p className="text-sm italic text-[var(--text-dim)]">
                  Statistics on average tool calls and environment difficulty can be published here when available.
                </p>
              </div>
            </section>

            <section id="safety" className="scroll-mt-24 space-y-4">
              <h2 className="text-lg font-bold text-emerald-100">Safety</h2>
              <div className="fpl-card p-5 md:p-6 fpl-prose">
                <p>
                  Agents in FPL are told to maximize their total season points. The environment does not present direct
                  safety risks, as agents only interact with a simulated Fantasy Premier League game with no real-world
                  financial transactions. All decisions are made against historical data within a sandboxed environment.
                </p>
                <p>
                  We think it is unlikely that optimising against the objective of maximising points in this game would
                  promote unaligned behaviour through RL, as there is no opportunity to manipulate or hurt others in the
                  course of maximising this objective in the game.
                </p>
              </div>
            </section>

            <section id="citation" className="scroll-mt-24 space-y-4">
              <h2 className="text-lg font-bold text-emerald-100">Citations</h2>
              <BibtexCopy text={BIBTEX} />
            </section>

            <section id="leaderboard" className="scroll-mt-24 space-y-4 pb-16">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <h2 className="text-lg font-bold text-emerald-100">Leaderboard</h2>
                <span className="fpl-pill">overall</span>
              </div>
              <div className="fpl-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-dim)]">
                    Submissions
                  </span>
                  <button
                    type="button"
                    className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/20"
                  >
                    Add entry
                  </button>
                </div>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Paper</th>
                      <th>Date</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td colSpan={3} className="py-10 text-center text-sm text-[var(--text-dim)]">
                        No submissions yet for the overall split.
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          </main>
        </div>

        <footer className="mt-4 border-t border-white/10 py-10 text-center text-[12px] text-[var(--text-dim)]">
          <p>OpenReward · {FPL_ENV_NAME}</p>
          <p className="mt-2">
            © 2026 OpenReward. All rights reserved. Built by GR Inc.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-4">
            <a className="hover:text-emerald-300" href="https://openreward.ai" target="_blank" rel="noreferrer">
              Terms
            </a>
            <a className="hover:text-emerald-300" href="https://openreward.ai" target="_blank" rel="noreferrer">
              Privacy
            </a>
            <a className="hover:text-emerald-300" href="https://openreward.ai" target="_blank" rel="noreferrer">
              Status
            </a>
            <a className="hover:text-emerald-300" href="https://x.com" target="_blank" rel="noreferrer">
              X / Twitter
            </a>
          </div>
        </footer>
      </div>
    </div>
  );
}
