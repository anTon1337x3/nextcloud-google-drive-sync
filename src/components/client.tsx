"use client";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useState, type ReactNode } from "react";
import type { Result } from "@/app/actions";
import type { Key } from "@/lib/i18n";
import { useTr } from "./language";

type Action = (prev: Result, f: FormData) => Promise<Result>;

/** Keeps what was typed after an error, which React's own form reset would clear. */
export function ActionForm({ action, submit, pending, children, tone = "primary", confirmLabel }: {
  action: Action; submit: string; pending?: string; children?: ReactNode; tone?: "primary" | "quiet" | "danger"; confirmLabel?: string;
}) {
  const tr = useTr(), [result, run, busy] = useActionState(action, null);
  return (
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => run(f)); }}>
      {children}
      {result?.confirm && (
        <label className="note warn check"><input type="checkbox" name="confirmed" value="yes" required /><span>{tr.show(result.confirm)} <b>{confirmLabel}</b></span></label>
      )}
      <div className="actions">
        <button className={`button ${tone}`} disabled={busy}>{busy ? (pending ?? tr("One moment …")) : submit}</button>
        <span role="status" className={result?.error ? "bad" : "good"}>{busy ? "" : tr.show(result?.error ?? result?.done ?? "")}</span>
      </div>
      {result?.link && !busy && <dl className="copies"><Copy label={tr("Invitation link")} value={result.link} /></dl>}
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
  const tr = useTr(), [state, setState] = useState<Key>("Copy");
  return (
    <div className="copy"><dt>{label}{current !== undefined && <span className="warn">{tr(", currently “{value}”", { value: current })}</span>}</dt><dd>{secret ? "••••••••••••" : value}</dd>
      <button type="button" className="link" aria-label={tr("Copy {label}", { label })} onClick={async () => {
        try { await navigator.clipboard.writeText(value); setState("Copied"); } catch { setState("Not possible"); }
        setTimeout(() => setState("Copy"), 1600);
      }}>{tr(state)}</button></div>
  );
}
