"use client";

import { type CSSProperties } from "react";
import { MatchBallCanvas } from "@/components/match-ball-canvas";

export type FootballStageStatus = "idle" | "running" | "done" | "error";
export type FootballStageSize = "intro" | "hero" | "stage";

const TURF_N = 28;

export function FootballStageHero({
  status,
  size = "stage",
  ready = false,
}: {
  status: FootballStageStatus;
  size?: FootballStageSize;
  ready?: boolean;
}) {
  const sceneLive = ready ? "fpl-hero-scene--live" : "";
  const statusMod = `fpl-hero-scene--${status}`;

  return (
    <div className={`fpl-hero-wrap ${size === "intro" ? "fpl-hero-wrap--intro" : ""}`}>
      <div
        className={`fpl-hero-scene fpl-hero-scene--${size} ${sceneLive} ${statusMod}`}
      >
        <div className="fpl-hero-flood fpl-hero-flood--a" aria-hidden />
        <div className="fpl-hero-flood fpl-hero-flood--b" aria-hidden />
        <div className="fpl-hero-turf-spray" aria-hidden>
          {Array.from({ length: TURF_N }).map((_, i) => (
            <span
              key={i}
              className="fpl-hero-turf-bit"
              style={
                {
                  left: `${((i * 47) % 86) + 7}%`,
                  animationDelay: `${(i % 12) * 0.09}s`,
                } as CSSProperties
              }
            />
          ))}
        </div>
        <div className="fpl-hero-ring fpl-hero-ring--1" aria-hidden />
        <div className="fpl-hero-ring fpl-hero-ring--2" aria-hidden />
        <div className="fpl-hero-ring fpl-hero-ring--3" aria-hidden />

        <div className="fpl-hero-ball-col">
          <div className="fpl-hero-shadow" aria-hidden />
          <div className="fpl-hero-ball">
            <MatchBallCanvas status={status} className="fpl-hero-ball__canvas" />
          </div>
        </div>
      </div>
    </div>
  );
}
