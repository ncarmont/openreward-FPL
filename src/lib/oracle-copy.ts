export type OracleVerdict = "approved" | "rejected" | "uncertain";

/** Parse terminal answer tool text for a human verdict when a judged env returns one. */
export function inferOracleVerdict(
  text: string,
  toolName: string,
  finished: boolean,
): OracleVerdict | undefined {
  if (toolName !== "submit_answer" || !finished) return undefined;
  const t = text.toLowerCase();
  if (/\bincorrect\b/.test(t)) return "rejected";
  if (/\bcorrect\b/.test(t) && !/\bincorrect\b/.test(t)) return "approved";
  return "uncertain";
}

/** Pull a short, readable headline from a prompt blob when one is present. */
export function extractQuestionTitle(promptText: string): string | null {
  if (!promptText.trim()) return null;
  const m = promptText.match(/Question Title:\s*([^\n]+)/i);
  if (m?.[1]) return m[1].trim();
  const first = promptText.split("\n").find((l) => l.trim().length > 0);
  return first ? first.trim().slice(0, 160) : null;
}
