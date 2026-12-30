import { bridgeAlive, fullyMounted, getActivity, getStatus, mountedFolders, storageReady, type Connection } from "@/lib/connections";
import { driveQuota } from "@/lib/google";
import { bytes } from "@/lib/format";
import { getTransfer } from "@/lib/transfers";
import { Icon } from "./icons";

export type Tone = "ok" | "busy" | "bad" | "todo" | "off";
export function describe(c: Connection): { tone: Tone; label: string; detail: string; s: ReturnType<typeof getStatus> } {
  const s = getStatus(c.id);
  if (!c.enabled) return { tone: "off", label: "Pausiert", detail: "Dateien sind in Nextcloud nicht erreichbar", s };
  if (!storageReady(c)) return { tone: "todo", label: "Google fehlt", detail: "Noch kein Konto verbunden", s };
  if (!bridgeAlive()) return { tone: "bad", label: "Brücke steht", detail: "Der Brückenprozess läuft nicht", s };
  if (s?.state === "error") return { tone: "bad", label: "Fehler", detail: s.message, s };
  if (s?.state !== "running") return { tone: "todo", label: "Startet", detail: "Gleich bereit", s };
  const a = getActivity(c.id);
  if (s.pending) return { tone: "busy", label: `${s.pending} unterwegs`, detail: a?.uploading ? "Wird gerade zu Google übertragen" : "Liegen noch auf der Brücke, nicht bei Google", s };
  if (a?.receiving) return { tone: "busy", label: "Empfängt Dateien", detail: "Nextcloud schickt gerade Dateien an die Brücke", s };
  if (getTransfer(c.id)?.state === "running") return { tone: "busy", label: "Überträgt Bestand", detail: "Vorhandene Dateien werden zu Google kopiert", s };
  if (!fullyMounted(c) && mountedFolders(c).length) return { tone: "todo", label: "Teilweise eingebunden", detail: "Ein Teil der Ordner ist noch nicht eingebunden", s };
  if (!fullyMounted(c)) return { tone: "todo", label: "Nicht eingebunden", detail: "In Nextcloud noch nicht eingebunden", s };
  return { tone: "ok", label: "Alles übertragen", detail: "Keine Datei wartet auf der Brücke", s };
}

export const Badge = ({ tone, children }: { tone: Tone; children: React.ReactNode }) => <span className={`badge ${tone}`}><i className={`dot ${tone}`} />{children}</span>;
export function Bar({ value, label }: { value: number; label: string }) {
  const p = Math.max(0, Math.min(100, value));
  return <span className={`bar ${p >= 90 ? "full" : ""}`} role="img" aria-label={label}><i style={{ width: `${p}%` }} /></span>;
}
export const Avatar = ({ name, large }: { name: string; large?: boolean }) =>
  <span className={`avatar ${large ? "large" : ""}`} aria-hidden>{name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}</span>;

export const accountName = (c: Connection) => c.storage === "local" ? "Lokaler Testordner" : (c.google_account ?? "Noch nicht verbunden");
export const scopeName = (c: Connection) => c.folders.length > 1 ? `${c.folders.length} Ordner` : c.folders[0]?.path === "/" ? "alle Dateien" : `Ordner ${c.folders[0]?.path.slice(1)}`;
export const quotaOf = (c: Connection) => c.storage === "gdrive" && c.refresh_token ? driveQuota(c).catch(() => null) : Promise.resolve(null);

/** The path of a file. The middle shows what Google does not have yet. */
export function Flow({ c }: { c: Connection }) {
  const d = describe(c), pending = d.s?.pending ?? 0, a = d.tone === "busy" ? getActivity(c.id) : null;
  // Copying existing files uses both parts of the way, even before the folder is mounted
  const copying = d.tone === "busy" && getTransfer(c.id)?.state === "running";
  const beam = (open: boolean, live: boolean) => `beam ${live ? "live" : open ? "open" : ""}`;
  return (
    <div className={`flow ${d.tone}`}>
      <div className="stop"><span className="node"><Icon name="cloud" size={26} /></span><b>Nextcloud</b><small>{new URL(c.nextcloud_url).host}</small></div>
      <i className={beam(!fullyMounted(c), copying || Boolean(a?.receiving))} aria-hidden />
      <div className="stop"><span className="node"><Icon name="server" size={26} /></span><b>Brücke</b><small>{a?.receiving ? `Empfängt ${a.receiving === 1 ? "1 Datei" : `${a.receiving} Dateien`}` : pending ? `${pending} noch nicht bei Google` : `${bytes(d.s?.cache_bytes ?? 0)} im Zwischenspeicher`}</small></div>
      <i className={beam(!storageReady(c), copying || Boolean(a?.uploading))} aria-hidden />
      <div className="stop"><span className="node"><Icon name="drive" size={26} /></span><b>{c.storage === "local" ? "Testordner" : "Google Drive"}</b><small>{accountName(c)}</small></div>
    </div>);
}

/** The files on their way to Google, shown only while there are any. */
export function Uploads({ c }: { c: Connection }) {
  const a = describe(c).s?.state === "running" ? getActivity(c.id) : null;
  if (!a?.files.length) return null;
  const more = (describe(c).s?.pending ?? 0) - a.files.length, seconds = a.speed > 0 ? a.left / a.speed : 0;
  return (<div className="uploads">
    <ul>{a.files.map((f) => { const p = f.size ? Math.floor(f.sent / f.size * 100) : 0; return (
      <li key={f.name}><span title={f.name}>{f.name.split("/").pop()}</span>
        {f.uploading ? <><Bar value={p} label={`${p} Prozent übertragen`} /><small>{p} % von {bytes(f.size)}</small></> : <small>Wartet, {bytes(f.size)}</small>}</li>); })}</ul>
    <p>{[more > 0 && `${more} weitere`, `Noch ${bytes(a.left)}`, a.speed > 0 && `${bytes(a.speed)} pro Sekunde`,
      seconds > 0 && (seconds < 60 ? "weniger als 1 Minute" : seconds < 5400 ? `etwa ${Math.ceil(seconds / 60)} Minuten` : `etwa ${Math.round(seconds / 3600)} Stunden`)].filter(Boolean).join(" · ")}</p>
  </div>);
}
