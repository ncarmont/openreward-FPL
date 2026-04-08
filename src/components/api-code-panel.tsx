"use client";

import { useCallback, useMemo, useState } from "react";
import {
  API_ENDPOINT_NOTE,
  OPENAI_LOOP_FOCUS,
  PYTHON_TRAIN_FULL,
  SAMPLE_MINIMAL,
  TRAIN_SNIPPET,
} from "@/lib/fpl-code-samples";

const TABS = [
  { id: "api", label: "API Endpoint" },
  { id: "sample", label: "Sample" },
  { id: "train", label: "Train" },
  { id: "python", label: "Python" },
  { id: "openai", label: "OpenAI" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function ApiCodePanel() {
  const [tab, setTab] = useState<TabId>("python");
  const [copied, setCopied] = useState(false);

  const body = useMemo(() => {
    switch (tab) {
      case "api":
        return API_ENDPOINT_NOTE;
      case "sample":
        return SAMPLE_MINIMAL;
      case "train":
        return TRAIN_SNIPPET;
      case "python":
        return PYTHON_TRAIN_FULL;
      case "openai":
        return OPENAI_LOOP_FOCUS;
      default:
        return "";
    }
  }, [tab]);

  const copyLabel = copied ? "Copied" : "Copy";

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }, [body]);

  const isCode = tab !== "api";

  return (
    <div className="fpl-code-panel">
      <div className="fpl-code-panel__head">
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5 overflow-x-auto pb-0.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`fpl-tab ${tab === t.id ? "fpl-tab--active" : ""}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn-copy shrink-0"
          onClick={handleCopy}
          disabled={!body}
        >
          {copyLabel}
        </button>
      </div>
      {isCode ? (
        <pre className="mono max-h-[min(52vh,480px)] overflow-auto p-4 text-[11px] leading-relaxed text-emerald-50/95 md:text-xs">
          <code>{body}</code>
        </pre>
      ) : (
        <p className="fpl-prose p-4 text-[13px] leading-relaxed text-[var(--text-muted)] whitespace-pre-wrap">
          {body}
        </p>
      )}
    </div>
  );
}
