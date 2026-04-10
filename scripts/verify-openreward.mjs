#!/usr/bin/env node
/**
 * End-to-end probe of sessions.openreward.ai (same as openreward-future-estimation).
 * Requires: OPENREWARD_API_KEY in the environment.
 *
 * Usage:
 *   OPENREWARD_API_KEY=or_... node scripts/verify-openreward.mjs
 *
 * Optional:
 *   OPENREWARD_SESSION_URL=https://sessions.openreward.ai
 *   OPENREWARD_DEPLOYMENT=GeneralReasoning/FPL
 */

const SESSIONS =
  process.env.OPENREWARD_SESSION_URL?.replace(/\/$/, "") ||
  "https://sessions.openreward.ai";
const DEPLOYMENT =
  process.env.OPENREWARD_DEPLOYMENT || "GeneralReasoning/FPL";
const UA = "openreward-sdk/verify-script";

function headers(sid) {
  const h = {
    "X-API-Key": process.env.OPENREWARD_API_KEY,
    "X-Deployment": DEPLOYMENT,
    "User-Agent": UA,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (sid) h["X-Session-ID"] = sid;
  return h;
}

async function readSseSid(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let sid = null;
  while (!sid) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    let ev = "";
    for (const line of lines) {
      if (line.startsWith("event:")) ev = line.slice(6).trim();
      else if (line.startsWith("data:") && (ev === "task_id" || ev === "session_id")) {
        sid = line.slice(5).trim();
        break;
      }
    }
  }
  reader.cancel().catch(() => {});
  return sid;
}

async function main() {
  if (!process.env.OPENREWARD_API_KEY?.trim()) {
    console.error("Set OPENREWARD_API_KEY (from https://openreward.ai/keys)");
    process.exit(1);
  }

  console.log("SESSIONS_BASE=", SESSIONS);
  console.log("DEPLOYMENT=", DEPLOYMENT);

  const cs = await fetch(`${SESSIONS}/create_session`, {
    method: "POST",
    headers: {
      "X-API-Key": process.env.OPENREWARD_API_KEY,
      "X-Deployment": DEPLOYMENT,
      "User-Agent": UA,
      Accept: "text/event-stream",
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  if (!cs.ok) {
    console.error("create_session failed", cs.status, await cs.text());
    process.exit(2);
  }
  const sid = await readSseSid(cs);
  if (!sid) {
    console.error("No SID from SSE");
    process.exit(3);
  }
  console.log("OK create_session sid=", sid);

  const slugPath = `/${DEPLOYMENT.split("/").pop().toLowerCase()}/task`;
  const tr = await fetch(`${SESSIONS}${slugPath}`, {
    method: "POST",
    headers: headers(sid),
    body: JSON.stringify({ split: "train", index: 0 }),
  });
  const tb = await tr.text();
  console.log("POST", slugPath, "→", tr.status, tb.slice(0, 500));

  const cr = await fetch(`${SESSIONS}/create`, {
    method: "POST",
    headers: headers(sid),
    body: JSON.stringify({ split: "train", index: 0 }),
  });
  const cb = await cr.text();
  console.log("POST /create →", cr.status, cb.slice(0, 500));

  const pr = await fetch(`${SESSIONS}/prompt`, { headers: headers(sid) });
  const pb = await pr.text();
  console.log("GET /prompt →", pr.status, pb.slice(0, 400));

  if (!cr.ok && cr.status >= 500) {
    console.error(
      "\n502/5xx on /create means OpenReward could not reach the environment process.",
      "Check Deployments → Runtime Logs on openreward.ai, or retry after several minutes.",
    );
    process.exit(4);
  }

  console.log("\nProbe finished.");
}

main().catch((e) => {
  console.error(e);
  process.exit(99);
});
