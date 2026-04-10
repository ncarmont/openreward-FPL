"use client";

import {
  FootballStageHero,
  type FootballStageStatus,
} from "@/components/football-stage-hero";

export type MagicEightSphereStatus = FootballStageStatus;

export function MagicEightBall({
  status,
  hint,
  ready = false,
  variant = "hero",
}: {
  status: FootballStageStatus;
  hint?: string;
  ready?: boolean;
  variant?: "hero" | "stage";
}) {
  const size = variant === "stage" ? "stage" : "hero";

  return (
    <div className="flex flex-col items-center gap-3">
      <FootballStageHero status={status} size={size} ready={ready} />

      {hint ? (
        <p
          className={`fpl-hint text-center text-[11px] leading-snug text-emerald-200/90 ${
            variant === "stage"
              ? "max-w-[min(92vw,440px)]"
              : "max-w-[260px]"
          } ${ready ? "fpl-hint--in" : "opacity-0"}`}
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}
