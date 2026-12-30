import { de } from "./de.ts";
import { bytes, when } from "./format.ts";

/** Texts are written in English where they are used. de.ts holds the German ones, a missing entry is a type error. */
export type Key = keyof typeof de;
export type Lang = "en" | "de";
export const LANGS: Record<Lang, string> = { en: "English", de: "Deutsch" };
export const isLang = (v: unknown): v is Lang => typeof v === "string" && Object.hasOwn(LANGS, v);
/** For everyone who has not chosen a language, and for emails. */
export const defaultLang = (): Lang => isLang(process.env.APP_LANGUAGE) ? process.env.APP_LANGUAGE : "en";

/** A text that is only translated when it is shown. Whoever creates it does not know who will read it. */
export type Message = { key: Key; vars?: Vars };
export type Vars = { [name: string]: Value };
export type Value = Say | number | { bytes: number } | { list: Value[]; quoted?: boolean };
/** Several parts become sentences one after the other. Plain strings come from elsewhere and stay as they are. */
export type Say = string | Message | Say[];
export const say = (key: Key, vars?: Vars): Message => vars ? { key, vars } : { key };

/** For the database. Texts stored by older versions are plain strings and come out unchanged. */
export const pack = (s: Say) => typeof s !== "string" ? JSON.stringify(s) : /^[[{]/.test(s) ? JSON.stringify([s]) : s;
export function unpack(s: string): Say {
  if (!/^[[{]/.test(s)) return s;
  try { return JSON.parse(s) as Say; } catch { return s; }
}

function translate(lang: Lang, key: Key, vars?: Vars): string {
  const text: string = lang === "de" ? de[key] ?? key : key;
  return vars ? text.replace(/\{(\w+)\}/g, (all, name: string) => Object.hasOwn(vars, name) ? value(lang, vars[name]!) : all) : text;
}
function value(lang: Lang, v: Value): string {
  if (typeof v === "number") return v.toLocaleString(LOCALES[lang]);
  if (typeof v === "string" || Array.isArray(v) || "key" in v) return show(lang, v);
  if ("bytes" in v) return bytes(v.bytes, LOCALES[lang]);
  return v.list.map((x) => v.quoted ? QUOTES[lang](value(lang, x)) : value(lang, x)).join(", ");
}
function show(lang: Lang, s: Say): string {
  if (typeof s === "string") return s;
  return Array.isArray(s) ? s.map((x) => show(lang, x)).filter(Boolean).join(" ") : translate(lang, s.key, s.vars);
}
const LOCALES: Record<Lang, string> = { en: "en-GB", de: "de-DE" };
const QUOTES: Record<Lang, (s: string) => string> = { en: (s) => `“${s}”`, de: (s) => `„${s}“` };

export type Translator = ((key: Key, vars?: Vars) => string) & {
  lang: Lang; show: (s: Say) => string; /** For texts from the database. */ stored: (s: string) => string; value: (v: Value) => string; bytes: (n: number) => string; when: (ms: number) => string };
export const translator = (lang: Lang): Translator => Object.assign((key: Key, vars?: Vars) => translate(lang, key, vars), {
  lang, show: (s: Say) => show(lang, s), stored: (s: string) => show(lang, unpack(s)), value: (v: Value) => value(lang, v), bytes: (n: number) => bytes(n, LOCALES[lang]), when: (ms: number) => when(ms, LOCALES[lang]) });

/** An error meant for the user. Its English text goes to the log. */
export class AppError extends Error {
  readonly say: Say;
  constructor(what: Key | Message | Say[], vars?: Vars) {
    const s: Say = typeof what === "string" ? say(what, vars) : what;
    super(show("en", s));
    this.say = s;
  }
}
export const sayOf = (e: unknown): Say => e instanceof AppError ? e.say : e instanceof Error ? e.message : say("Unknown error.");
/** The other side did not answer, as opposed to an answer we do not like. */
export const unreachable = (e: unknown) => !(e instanceof AppError) && e instanceof Error && /fetch failed|timeout|aborted/i.test(e.message);
