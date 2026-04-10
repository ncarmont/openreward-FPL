"use client";

import { FootballStageHero } from "@/components/football-stage-hero";
import { useCallback, useEffect, useState, type CSSProperties } from "react";

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

type Phase = "idle" | "kick" | "exit";

const PITCH_LINES = 14;

/**
 * Full-screen stadium intro: floodlights, pitch lines, turf motes — no starfield / 8-ball.
 */
export function PitchIntro({
  onComplete,
  ready,
}: {
  onComplete: () => void;
  ready: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [phase, setPhase] = useState<Phase>("idle");

  const runExit = useCallback(() => {
    if (phase !== "idle") return;
    if (reducedMotion) {
      setPhase("exit");
      window.setTimeout(onComplete, 280);
      return;
    }
    setPhase("kick");
    window.setTimeout(() => {
      setPhase("exit");
      window.setTimeout(onComplete, 900);
    }, 720);
  }, [onComplete, phase, reducedMotion]);

  return (
    <div
      className={`pitch-intro ${phase === "exit" ? "pitch-intro--exit" : ""} ${phase === "kick" ? "pitch-intro--kick" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pitch-intro-kicker"
      aria-describedby="pitch-intro-headline"
    >
      <div className="pitch-intro__grass" aria-hidden />
      <div className="pitch-intro__markings" aria-hidden>
        {Array.from({ length: PITCH_LINES }).map((_, i) => (
          <span key={i} className="pitch-intro__line" style={{ "--li": i } as CSSProperties} />
        ))}
      </div>
      <div className="pitch-intro__beam pitch-intro__beam--left" aria-hidden />
      <div className="pitch-intro__beam pitch-intro__beam--right" aria-hidden />
      <div className="pitch-intro__motes" aria-hidden>
        {Array.from({ length: 42 }).map((_, i) => (
          <span
            key={i}
            className="pitch-intro__mote"
            style={
              {
                left: `${((i * 53) % 88) + 6}%`,
                top: `${((i * 71) % 78) + 8}%`,
                animationDelay: `${(i % 20) * 0.12}s`,
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div className="pitch-intro__vignette" aria-hidden />

      <div className={`pitch-intro__stage ${ready ? "pitch-intro__stage--in" : "opacity-0"}`}>
        <div className="pitch-intro__hero">
          <FootballStageHero status="idle" size="intro" ready={ready} />
        </div>

        <p
          id="pitch-intro-kicker"
          className="pitch-intro__kicker mono mt-8 text-center text-[10px] tracking-[0.42em] text-emerald-300/95"
        >
          FPL · OpenReward session · GeneralReasoning/FPL
        </p>

        <h2
          id="pitch-intro-headline"
          className="pitch-intro__headline mt-4 max-w-xl px-4 text-center text-xl font-extrabold tracking-tight text-transparent sm:text-2xl md:text-3xl"
        >
          FPL tactical trace
        </h2>
        <p className="pitch-intro__sub mx-auto mt-3 max-w-md px-4 text-center text-sm leading-relaxed text-emerald-200/85">
          Live agent runs on the pitch — OpenRouter models, OpenReward tools, streamed
          gameweek traces. Stadium-grade session stack, no gimmicks.
        </p>
        <p className="mx-auto mt-4 max-w-md px-4 text-center text-[11px] leading-relaxed text-emerald-500/65">
          Keys:{" "}
          <a
            className="text-amber-400/95 underline-offset-2 hover:underline"
            href="https://openrouter.ai/keys"
            target="_blank"
            rel="noreferrer"
          >
            openrouter.ai/keys
          </a>{" "}
          ·{" "}
          <a
            className="text-amber-400/95 underline-offset-2 hover:underline"
            href="https://openreward.ai/keys"
            target="_blank"
            rel="noreferrer"
          >
            openreward.ai/keys
          </a>
        </p>

        <button
          type="button"
          className="pitch-intro__cta"
          onClick={runExit}
          disabled={!ready || phase !== "idle"}
        >
          <span className="pitch-intro__cta-shine" aria-hidden />
          <span className="relative z-10">
            {phase === "kick"
              ? "Kick in progress…"
              : phase === "exit"
                ? "Walking out…"
                : "Enter the pitch"}
          </span>
        </button>
      </div>
    </div>
  );
}
