"use client";

import { useCallback, useState } from "react";

export function BibtexCopy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const onCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }, [text]);

  return (
    <div className="fpl-code-panel">
      <div className="fpl-code-panel__head">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200/80">
          BibTeX
        </span>
        <button type="button" className="btn-copy" onClick={onCopy}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="mono max-h-64 overflow-auto p-4 text-[11px] leading-relaxed text-amber-100/90 md:text-xs">
        <code>{text}</code>
      </pre>
    </div>
  );
}
