"use client";

import { useState } from "react";
import { Check, Share2 } from "lucide-react";

export default function CopyShareLinkButton() {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-600/20 px-4 py-2.5 text-sm font-semibold text-indigo-200 transition-colors hover:bg-indigo-600/30"
    >
      {copied ? (
        <>
          <Check className="h-4 w-4 text-emerald-400" />
          Copied!
        </>
      ) : (
        <>
          <Share2 className="h-4 w-4" />
          Copy Shareable Link
        </>
      )}
    </button>
  );
}
