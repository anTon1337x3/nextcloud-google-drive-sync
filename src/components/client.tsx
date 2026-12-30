"use client";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useState, type ReactNode } from "react";
import type { Result } from "@/app/actions";

type Action = (prev: Result, f: FormData) => Promise<Result>;

/** Keeps what was typed after an error, which React's own form reset would clear. */
export function ActionForm({ action, submit, pending, children, tone = "primary", confirmLabel }: {
  action: Action; submit: string; pending?: string; children?: ReactNode; tone?: "primary" | "quiet" | "danger"; confirmLabel?: string;
}) {
  const [result, run, busy] = useActionState(action, null);
  return (
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => run(f)); }}>
      {children}
      {result?.confirm && (
        <label className="note warn check"><input type="checkbox" name="confirmed" value="yes" required /><span>{result.confirm} <b>{confirmLabel}</b></span></label>
      )}
      <div className="actions">
        <button className={`button ${tone}`} disabled={busy}>{busy ? (pending ?? "Einen Moment …") : submit}</button>
        <span role="status" className={result?.error ? "bad" : "good"}>{busy ? "" : (result?.error ?? result?.done)}</span>
      </div>
      {result?.link && !busy && <dl className="copies"><Copy label="Einladungslink" value={result.link} /></dl>}
    </form>
  );
}

export function LiveRefresh({ every = 4000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) router.refresh(); }, every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}

export function Copy({ label, value, secret, current }: { label: string; value: string; secret?: boolean; current?: string }) {
  const [state, setState] = useState("Kopieren");
  return (
    <div className="copy"><dt>{label}{current !== undefined && <span className="warn">, steht jetzt auf „{current}“</span>}</dt><dd>{secret ? "••••••••••••" : value}</dd>
      <button type="button" className="link" aria-label={`${label} kopieren`} onClick={async () => {
        try { await navigator.clipboard.writeText(value); setState("Kopiert"); } catch { setState("Nicht möglich"); }
        setTimeout(() => setState("Kopieren"), 1600);
      }}>{state}</button></div>
  );
}
