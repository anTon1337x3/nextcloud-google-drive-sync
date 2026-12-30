export function bytes(n: number, locale: string) {
  const units = ["Byte", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1000 && i < units.length - 1) { n /= 1000; i++; }
  return `${n.toLocaleString(locale, { maximumFractionDigits: n < 10 && i > 1 ? 1 : 0 })} ${units[i]}`;
}

/** In the time zone of the server, set with TZ. */
export const when = (ms: number, locale: string) => new Date(ms).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
