"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  TICO_FACES,
  TICO_VERTS,
  type IcoFace,
} from "@/lib/truncated-ico-mesh";

export type MatchBallStatus = "idle" | "running" | "done" | "error";

type PreparedFace = {
  nx: number;
  ny: number;
  nz: number;
  d: number;
  ux: number;
  uy: number;
  uz: number;
  vx: number;
  vy: number;
  vz: number;
  poly: Float64Array;
  isPent: boolean;
};

function cross(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): [number, number, number] {
  return [
    ay * bz - az * by,
    az * bx - ax * bz,
    ax * by - ay * bx,
  ];
}

function norm(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z);
  if (l < 1e-12) return [0, 0, 1];
  return [x / l, y / l, z / l];
}

function prepareMesh(
  verts: readonly [number, number, number][],
  faces: readonly IcoFace[],
): PreparedFace[] {
  return faces.map((face) => {
    const idx = face.i;
    const pts = idx.map((i) => verts[i]!);
    const p0 = pts[0]!;
    const p1 = pts[1]!;
    const p2 = pts[2]!;
    let nx = p1[0] - p0[0];
    let ny = p1[1] - p0[1];
    let nz = p1[2] - p0[2];
    const qx = p2[0] - p0[0];
    const qy = p2[1] - p0[1];
    const qz = p2[2] - p0[2];
    [nx, ny, nz] = cross(nx, ny, nz, qx, qy, qz);
    [nx, ny, nz] = norm(nx, ny, nz);
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of pts) {
      cx += p[0];
      cy += p[1];
      cz += p[2];
    }
    cx /= pts.length;
    cy /= pts.length;
    cz /= pts.length;
    if (nx * cx + ny * cy + nz * cz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const d = nx * p0[0] + ny * p0[1] + nz * p0[2];
    const ref =
      Math.abs(nz) < 0.9
        ? ([0, 0, 1] as const)
        : ([1, 0, 0] as const);
    let [ux, uy, uz] = cross(nx, ny, nz, ref[0], ref[1], ref[2]);
    [ux, uy, uz] = norm(ux, uy, uz);
    let [vx, vy, vz] = cross(nx, ny, nz, ux, uy, uz);
    [vx, vy, vz] = norm(vx, vy, vz);
    const poly = new Float64Array(pts.length * 2);
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k]!;
      poly[k * 2] = p[0] * ux + p[1] * uy + p[2] * uz;
      poly[k * 2 + 1] = p[0] * vx + p[1] * vy + p[2] * vz;
    }
    return {
      nx,
      ny,
      nz,
      d,
      ux,
      uy,
      uz,
      vx,
      vy,
      vz,
      poly,
      isPent: face.p,
    };
  });
}

function pointInPoly(px: number, py: number, poly: Float64Array): boolean {
  const n = poly.length / 2;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2]!;
    const yi = poly[i * 2 + 1]!;
    const xj = poly[j * 2]!;
    const yj = poly[j * 2 + 1]!;
    if (yi === yj) continue;
    if ((yi > py) !== (yj > py)) {
      const xint = xj + ((xi - xj) * (py - yj)) / (yi - yj);
      if (px < xint) inside = !inside;
    }
  }
  return inside;
}

/** Inverse of Ry(ay) Rx(ax): ray in world → mesh-local (ball rotates by Ry*Rx). */
function invRotXY(
  x: number,
  y: number,
  z: number,
  ax: number,
  ay: number,
): [number, number, number] {
  let px = x;
  let py = y;
  let pz = z;
  let c = Math.cos(-ay);
  let s = Math.sin(-ay);
  [px, py, pz] = [c * px + s * pz, py, -s * px + c * pz];
  c = Math.cos(-ax);
  s = Math.sin(-ax);
  [px, py, pz] = [px, c * py + s * pz, -s * py + c * pz];
  return [px, py, pz];
}

/** Forward Ry(ay) Rx(ax) for face normals (mesh → world). */
function fwdRotXY(
  x: number,
  y: number,
  z: number,
  ax: number,
  ay: number,
): [number, number, number] {
  let px = x;
  let py = y;
  let pz = z;
  let c = Math.cos(ax);
  let s = Math.sin(ax);
  [px, py, pz] = [px, c * py - s * pz, s * py + c * pz];
  c = Math.cos(ay);
  s = Math.sin(ay);
  [px, py, pz] = [c * px + s * pz, py, -s * px + c * pz];
  return [px, py, pz];
}

const Z_CAM = 2.92;
/** Orthographic footprint so the unit disk stays inside the polyhedron silhouette at all spins. */
const WORLD_XY = 0.88;
const L_WORLD = norm(0.38, 0.52, 1);
const LX = L_WORLD[0];
const LY = L_WORLD[1];
const LZ = L_WORLD[2];

const COL_HEX_HI = [0.97, 0.98, 1.0];
const COL_HEX_LO = [0.86, 0.9, 0.96];
const COL_PENT = [0.06, 0.09, 0.14];

function tracePixel(
  sx: number,
  sy: number,
  sz: number,
  prepared: PreparedFace[],
  ax: number,
  ay: number,
): { rgb: [number, number, number]; isPent: boolean; faceIndex: number } | null {
  const dx = 0;
  const dy = 0;
  const dz = -1;
  const [sxl, syl, szl] = invRotXY(sx, sy, sz, ax, ay);
  const [dxl, dyl, dzl] = invRotXY(dx, dy, dz, ax, ay);

  let bestT = Infinity;
  let hit: PreparedFace | null = null;
  let hitFi = -1;

  for (let fi = 0; fi < prepared.length; fi++) {
    const f = prepared[fi]!;
    const denom = f.nx * dxl + f.ny * dyl + f.nz * dzl;
    if (Math.abs(denom) < 1e-8) continue;
    const num = f.d - (f.nx * sxl + f.ny * syl + f.nz * szl);
    const t = num / denom;
    if (t <= 1e-6 || t >= bestT) continue;
    const hx = sxl + dxl * t;
    const hy = syl + dyl * t;
    const hz = szl + dzl * t;
    const pu = hx * f.ux + hy * f.uy + hz * f.uz;
    const pv = hx * f.vx + hy * f.vy + hz * f.vz;
    if (pointInPoly(pu, pv, f.poly)) {
      bestT = t;
      hit = f;
      hitFi = fi;
    }
  }

  if (!hit || hitFi < 0) return null;

  let [wnx, wny, wnz] = fwdRotXY(hit.nx, hit.ny, hit.nz, ax, ay);
  [wnx, wny, wnz] = norm(wnx, wny, wnz);
  let lambert = wnx * LX + wny * LY + wnz * LZ;
  lambert = Math.max(0, lambert);
  const ambient = hit.isPent ? 0.32 : 0.38;
  const diff = hit.isPent ? 0.68 : 0.62;
  const spec = Math.pow(
    Math.max(0, wnz * 0.55 + wnx * 0.25 + wny * 0.2),
    10,
  );
  const k = ambient + diff * lambert + (hit.isPent ? 0.04 : 0.12) * spec;

  if (hit.isPent) {
    return {
      rgb: [
        COL_PENT[0]! * k,
        COL_PENT[1]! * k,
        COL_PENT[2]! * k,
      ],
      isPent: true,
      faceIndex: hitFi,
    };
  }
  const lo = COL_HEX_LO;
  const hi = COL_HEX_HI;
  return {
    rgb: [
      (lo[0]! + (hi[0]! - lo[0]!) * lambert) * k,
      (lo[1]! + (hi[1]! - lo[1]!) * lambert) * k,
      (lo[2]! + (hi[2]! - lo[2]!) * lambert) * k,
    ],
    isPent: false,
    faceIndex: hitFi,
  };
}

function renderFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  prepared: PreparedFace[],
  ax: number,
  ay: number,
  status: MatchBallStatus,
): void {
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const r = Math.min(w, h) * 0.498;
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const faceBuf = new Int16Array(w * h);
  faceBuf.fill(-1);

  for (let iy = 0; iy < h; iy++) {
    for (let ix = 0; ix < w; ix++) {
      const dxp = (ix + 0.5 - cx) / r;
      const dyp = -(iy + 0.5 - cy) / r;
      const i = (iy * w + ix) * 4;
      const rsq = dxp * dxp + dyp * dyp;
      if (rsq > 1) {
        data[i + 3] = 0;
        continue;
      }
      const rim = 1 - Math.sqrt(rsq);
      const edgeA = rim < 0.055 ? Math.max(0, Math.min(1, rim / 0.055)) : 1;
      const sx = dxp * WORLD_XY;
      const sy = dyp * WORLD_XY;
      const hit = tracePixel(sx, sy, Z_CAM, prepared, ax, ay);
      if (!hit) {
        data[i] = 18;
        data[i + 1] = 32;
        data[i + 2] = 28;
        data[i + 3] = Math.floor(255 * edgeA);
        faceBuf[iy * w + ix] = -1;
        continue;
      }

      data[i] = Math.min(255, Math.floor(hit.rgb[0]! * 255));
      data[i + 1] = Math.min(255, Math.floor(hit.rgb[1]! * 255));
      data[i + 2] = Math.min(255, Math.floor(hit.rgb[2]! * 255));
      data[i + 3] = Math.floor(255 * edgeA);
      faceBuf[iy * w + ix] = hit.faceIndex;
    }
  }

  // Edge darkening between panels (seam cue)
  const edgeMul = status === "error" ? 0.42 : 0.5;
  for (let iy = 1; iy < h - 1; iy++) {
    for (let ix = 1; ix < w - 1; ix++) {
      const idx = iy * w + ix;
      const base = idx * 4;
      if (data[base + 3]! === 0) continue;
      const f = faceBuf[idx]!;
      if (f < 0) continue;
      if (
        faceBuf[idx - 1] !== f ||
        faceBuf[idx - w] !== f ||
        faceBuf[idx + 1] !== f ||
        faceBuf[idx + w] !== f
      ) {
        const i = base;
        data[i] = Math.floor(data[i]! * edgeMul);
        data[i + 1] = Math.floor(data[i + 1]! * edgeMul);
        data[i + 2] = Math.floor(data[i + 2]! * edgeMul);
      }
    }
  }

  if (status === "error") {
    for (let iy = 0; iy < h; iy++) {
      for (let ix = 0; ix < w; ix++) {
        const i = (iy * w + ix) * 4;
        if (data[i + 3] === 0) continue;
        data[i] = Math.min(255, Math.floor(data[i]! * 0.85 + 40));
        data[i + 1] = Math.floor(data[i + 1]! * 0.75);
        data[i + 2] = Math.floor(data[i + 2]! * 0.72);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
}

const INTERNAL_PX = 260;

function statusSpin(status: MatchBallStatus, tMs: number): { ax: number; ay: number } {
  const t = tMs / 1000;
  switch (status) {
    case "running":
      return {
        ax: 0.22 + Math.sin(t * 2.1) * 0.12,
        ay: t * 2.85 + Math.sin(t * 1.4) * 0.2,
      };
    case "done":
      return {
        ax: 0.35 + Math.sin(t * 0.9) * 0.18,
        ay: t * 0.55 + Math.cos(t * 0.7) * 0.25,
      };
    case "error":
      return {
        ax: Math.sin(t * 11) * 0.09 + Math.sin(t * 4.2) * 0.05,
        ay: Math.cos(t * 9) * 0.11 + t * 0.35,
      };
    default:
      return {
        ax: 0.18 + Math.sin(t * 0.55) * 0.08,
        ay: t * 0.42 + Math.sin(t * 0.35) * 0.15,
      };
  }
}

export function MatchBallCanvas({
  status,
  className = "",
}: {
  status: MatchBallStatus;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const prepared = useMemo(
    () => prepareMesh(TICO_VERTS, TICO_FACES),
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = mq.matches;
    const onMq = () => {
      reduced = mq.matches;
    };
    mq.addEventListener("change", onMq);

    const start = performance.now();
    let raf = 0;

    const frame = (now: number) => {
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const cssW = wrap.clientWidth || INTERNAL_PX;
      const px = Math.max(120, Math.min(520, Math.floor(cssW * dpr)));
      if (canvas.width !== px || canvas.height !== px) {
        canvas.width = px;
        canvas.height = px;
      }

      const t = now - start;
      let ax: number;
      let ay: number;
      if (reduced) {
        ax = 0.25;
        ay = 0.6;
      } else {
        const s = statusSpin(status, t);
        ax = s.ax;
        ay = s.ay;
      }
      renderFrame(ctx, px, px, prepared, ax, ay, status);

      if (!reduced) {
        raf = requestAnimationFrame(frame);
      }
    };

    raf = requestAnimationFrame(frame);

    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    });
    ro.observe(wrap);

    return () => {
      cancelAnimationFrame(raf);
      mq.removeEventListener("change", onMq);
      ro.disconnect();
    };
  }, [status, prepared]);

  return (
    <div
      ref={wrapRef}
      className={`fpl-match-ball-canvas-wrap ${className}`.trim()}
    >
      <canvas
        ref={canvasRef}
        className="fpl-match-ball-canvas"
        width={INTERNAL_PX}
        height={INTERNAL_PX}
        aria-hidden
      />
    </div>
  );
}
