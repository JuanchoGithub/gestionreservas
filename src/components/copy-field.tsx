"use client";

import { useState } from "react";

export function CopyField({ value, hint }: { value: string; hint?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setFailed(false);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div>
      <div className="flex gap-2">
        <input
          readOnly
          value={value}
          aria-label="Feed URL"
          onFocus={(event) => event.currentTarget.select()}
          className="input font-mono text-[12px]"
        />
        <button type="button" onClick={copy} className="btn-secondary shrink-0">
          {copied ? "Copied" : failed ? "Select" : "Copy"}
        </button>
      </div>
      {hint ? <p className="mt-1.5 text-xs text-stone-500">{hint}</p> : null}
    </div>
  );
}
