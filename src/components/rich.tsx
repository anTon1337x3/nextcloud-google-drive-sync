import { Fragment, type ReactNode } from "react";

type Tags = Record<string, (inner: string) => ReactNode>;
const BASIC: Tags = { b: (x) => <b>{x}</b>, code: (x) => <code>{x}</code> };
/** Turns the few tags inside a translated text into elements, so translations can place links and emphasis freely. */
export function Rich({ text, tags }: { text: string; tags?: Tags }) {
  const all = { ...BASIC, ...tags };
  return <>{text.split(/(<(\w+)>.*?<\/\2>)/g).flatMap((part, i) => {
    if (i % 3 === 2) return []; // The captured tag name
    const m = i % 3 === 1 ? /^<(\w+)>(.*)<\/\1>$/.exec(part) : null, tag = m && Object.hasOwn(all, m[1]!) ? all[m[1]!] : undefined;
    return [<Fragment key={i}>{tag ? tag(m![2]!) : part}</Fragment>];
  })}</>;
}
