import { bridgeAlive, fullyMounted, getActivity, getStatus, mountedFolders, storageReady, type Connection } from "@/lib/connections";
import { driveQuota } from "@/lib/google";
import { say, unpack, type Say } from "@/lib/i18n";
import { getTr } from "@/lib/lang";
import { getTransfer } from "@/lib/transfers";
import { Icon } from "./icons";

export type Tone = "ok" | "busy" | "bad" | "todo" | "off";
export function describe(c: Connection): { tone: Tone; label: Say; detail: Say; s: ReturnType<typeof getStatus> } {
  const s = getStatus(c.id);
  if (!c.enabled) return { tone: "off", label: say("Paused"), detail: say("Files cannot be reached in Nextcloud"), s };
  if (!storageReady(c)) return { tone: "todo", label: say("Google missing"), detail: say("No account connected yet"), s };
  if (!bridgeAlive()) return { tone: "bad", label: say("Bridge stopped"), detail: say("The bridge process is not running"), s };
  if (s?.state === "error") return { tone: "bad", label: say("Error"), detail: unpack(s.message), s };
  if (s?.state !== "running") return { tone: "todo", label: say("Starting"), detail: say("Ready in a moment"), s };
  const a = getActivity(c.id);
  if (s.pending) return { tone: "busy", label: say("{count} on the way", { count: s.pending }), detail: a?.uploading ? say("Being uploaded to Google") : say("Still on the bridge, not at Google"), s };
  if (a?.receiving) return { tone: "busy", label: say("Receiving files"), detail: say("Nextcloud is sending files to the bridge"), s };
  if (getTransfer(c.id)?.state === "running") return { tone: "busy", label: say("Copying existing files"), detail: say("Existing files are being copied to Google"), s };
  if (!fullyMounted(c) && mountedFolders(c).length) return { tone: "todo", label: say("Partly mounted"), detail: say("Some of the folders are not mounted yet"), s };
  if (!fullyMounted(c)) return { tone: "todo", label: say("Not mounted"), detail: say("Not mounted in Nextcloud yet"), s };
  return { tone: "ok", label: say("All uploaded"), detail: say("No file is waiting on the bridge"), s };
}

export const Badge = ({ tone, children }: { tone: Tone; children: React.ReactNode }) => <span className={`badge ${tone}`}><i className={`dot ${tone}`} />{children}</span>;
export function Bar({ value, label }: { value: number; label: string }) {
  const p = Math.max(0, Math.min(100, value));
  return <span className={`bar ${p >= 90 ? "full" : ""}`} role="img" aria-label={label}><i style={{ width: `${p}%` }} /></span>;
}
export const Avatar = ({ name, large }: { name: string; large?: boolean }) =>
  <span className={`avatar ${large ? "large" : ""}`} aria-hidden>{name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}</span>;

export const accountName = (c: Connection): Say => c.storage === "local" ? say("Local test folder") : (c.google_account ?? say("Not connected yet"));
export const fileCount = (n: number) => n === 1 ? say("1 file") : say("{count} files", { count: n });
export const scopeName = (c: Connection): Say => c.folders.length > 1 ? say("{count} folders", { count: c.folders.length }) : c.folders[0]?.path === "/" ? say("all files") : say("folder {folder}", { folder: c.folders[0]?.path.slice(1) ?? "" });
export const quotaOf = (c: Connection) => c.storage === "gdrive" && c.refresh_token ? driveQuota(c).catch(() => null) : Promise.resolve(null);

/** The path of a file. The middle shows what Google does not have yet. */
export async function Flow({ c }: { c: Connection }) {
  const tr = await getTr(), d = describe(c), pending = d.s?.pending ?? 0, a = d.tone === "busy" ? getActivity(c.id) : null;
  // Copying existing files uses both parts of the way, even before the folder is mounted
  const copying = d.tone === "busy" && getTransfer(c.id)?.state === "running";
  const beam = (open: boolean, live: boolean) => `beam ${live ? "live" : open ? "open" : ""}`;
  return (
    <div className={`flow ${d.tone}`}>
      <div className="stop"><span className="node"><Icon name="cloud" size={26} /></span><b>Nextcloud</b><small>{new URL(c.nextcloud_url).host}</small></div>
      <i className={beam(!fullyMounted(c), copying || Boolean(a?.receiving))} aria-hidden />
      <div className="stop"><span className="node"><Icon name="server" size={26} /></span><b>{tr("Bridge")}</b><small>{a?.receiving ? a.receiving === 1 ? tr("Receiving 1 file") : tr("Receiving {count} files", { count: a.receiving }) : pending ? tr("{count} not at Google yet", { count: pending }) : tr("{size} in the cache", { size: { bytes: d.s?.cache_bytes ?? 0 } })}</small></div>
      <i className={beam(!storageReady(c), copying || Boolean(a?.uploading))} aria-hidden />
      <div className="stop"><span className="node"><Icon name="drive" size={26} /></span><b>{c.storage === "local" ? tr("Test folder") : "Google Drive"}</b><small>{tr.show(accountName(c))}</small></div>
    </div>);
}

/** The files on their way to Google, shown only while there are any. */
export async function Uploads({ c }: { c: Connection }) {
  const tr = await getTr(), a = describe(c).s?.state === "running" ? getActivity(c.id) : null;
  if (!a?.files.length) return null;
  const more = (describe(c).s?.pending ?? 0) - a.files.length, seconds = a.speed > 0 ? a.left / a.speed : 0;
  return (<div className="uploads">
    <ul>{a.files.map((f) => { const p = f.size ? Math.floor(f.sent / f.size * 100) : 0; return (
      <li key={f.name}><span title={f.name}>{f.name.split("/").pop()}</span>
        {f.uploading ? <><Bar value={p} label={tr("{percent} percent transferred", { percent: p })} /><small>{tr("{percent}% of {size}", { percent: p, size: { bytes: f.size } })}</small></> : <small>{tr("Waiting, {size}", { size: { bytes: f.size } })}</small>}</li>); })}</ul>
    <p>{[more > 0 && tr("{count} more", { count: more }), tr("{size} left", { size: { bytes: a.left } }), a.speed > 0 && tr("{size} per second", { size: { bytes: a.speed } }),
      seconds > 0 && (seconds < 60 ? tr("less than 1 minute") : seconds < 5400 ? tr("about {count} minutes", { count: Math.ceil(seconds / 60) }) : tr("about {count} hours", { count: Math.round(seconds / 3600) }))].filter(Boolean).join(" · ")}</p>
  </div>);
}
