export function bytes(n: number) {
  const units = ["Byte", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1000 && i < units.length - 1) { n /= 1000; i++; }
  return `${n.toLocaleString("de-DE", { maximumFractionDigits: n < 10 && i > 1 ? 1 : 0 })} ${units[i]}`;
}

export const when = (ms: number) => new Date(ms).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });
