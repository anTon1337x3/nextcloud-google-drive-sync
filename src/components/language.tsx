"use client";
import { createContext, useContext, useMemo, useTransition, type ReactNode } from "react";
import { setLanguage } from "@/app/actions";
import { LANGS, translator, type Lang } from "@/lib/i18n";
import { Icon } from "./icons";

const Current = createContext<Lang>("en");
export const LanguageProvider = ({ lang, children }: { lang: Lang; children: ReactNode }) => <Current value={lang}>{children}</Current>;
/** For client components. Server components use getTr(). */
export function useTr() {
  const lang = useContext(Current);
  return useMemo(() => translator(lang), [lang]);
}

export function LanguageSwitch() {
  const tr = useTr(), [busy, start] = useTransition();
  return (<label className="language"><Icon name="globe" size={18} /><span className="sr">{tr("Language")}</span>
    <select value={tr.lang} disabled={busy} onChange={(e) => { const lang = e.target.value; start(() => setLanguage(lang)); }}>
      {Object.entries(LANGS).map(([k, name]) => <option key={k} value={k} lang={k}>{name}</option>)}</select></label>);
}
