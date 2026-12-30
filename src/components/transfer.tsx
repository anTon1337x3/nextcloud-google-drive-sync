import { configLines } from "@/lib/config-lines";
import { cancelTransferAction, enableTransferAction, purgeAction, repeatSharesAction, retryTransferAction, switchAction } from "@/app/actions";
import { folderName, mountedFolders, pendingFolders, storageReady, type Connection } from "@/lib/connections";
import { bytes } from "@/lib/format";
import { planOf, switchable, unmountedAgain, type Transfer } from "@/lib/transfers";
import { ActionForm, Copy } from "./client";
import { Icon } from "./icons";
import { Badge, Bar } from "./track";

const num = (n: number) => n.toLocaleString("de-DE");
export const percent = (t: Transfer) => t.bytes ? Math.floor(t.done_bytes / t.bytes * 100) : t.files ? Math.floor(t.done_files / t.files * 100) : 0;

function Progress({ t }: { t: Transfer }) {
  if (!t.files) return <p>Die Dateien werden gerade gezählt.</p>;
  return (<><p className="progress"><Bar value={percent(t)} label={`${percent(t)} Prozent übertragen`} /><b>{percent(t)} %</b></p>
    <dl className="facts"><div><dt>Dateien</dt><dd>{num(t.done_files)} von {num(t.files)}</dd></div><div><dt>Menge</dt><dd>{bytes(t.done_bytes)} von {bytes(t.bytes)}</dd></div></dl></>);
}
const Login = ({ c }: { c: Connection }) => <p><a className="button primary" href={`/api/nextcloud/start?id=${c.id}`} target="_blank" rel="noreferrer">Bei Nextcloud anmelden</a></p>;

/** Above this size, loading a file may well take longer than Nextcloud waits by default. */
const BIG_FILE = 200e6;
/** Not needed once a check has found the line in config.php. */
export function TimeoutHint({ c, largest = 0 }: { c: Connection; largest?: number }) {
  const line = configLines(c).files[0]!;
  if (line.state === "set") return null;
  return (<div className="note warn hint"><p><b>{largest >= BIG_FILE ? `Die größte Datei hat ${bytes(largest)}. Trage vorher diese Zeile ein:` : "Schon eingetragen? Diese Zeile gehört vorher in die Nextcloud:"}</b></p>
    <dl className="copies"><Copy label="config/config.php" value={line.code} /></dl>
    <p>Nextcloud bricht Downloads aus externem Speicher sonst nach 30 Sekunden ab, und große Dateien enden mit „Interner Serverfehler“. Einmal pro Nextcloud genügt.</p></div>);
}

const target = (s: { type: number; with: string }) => s.type === 3 ? "Link" : s.type === 1 ? `Gruppe ${s.with}` : s.with;

/** Before the switch: what happens to the shares. */
function SharesAhead({ t }: { t: Transfer }) {
  const plan = planOf(t);
  if (!plan || !t.shares) return <li>Es gibt keine Freigaben auf diese Dateien.</li>;
  const locked = plan.items.filter((s) => s.password).length;
  return (<>{plan.items.length > 0 && <li>{num(plan.items.length)} Freigaben werden danach neu angelegt. Links behalten ihre Adresse, wenn die Nextcloud das kann.</li>}
    {locked > 0 && <li><b>{num(locked)} Links bekommen ein neues Passwort</b>, weil Nextcloud das alte nicht verrät. Du siehst es nach dem Umschalten.</li>}
    {plan.skipped.length > 0 && <li><b>{num(plan.skipped.length)} Freigaben gehen verloren:</b> {plan.skipped.map((s) => `${s.path} (${s.kind})`).join(", ")}</li>}</>);
}
/** After the switch: what the administrator has to pass on. */
function SharesDone({ c, t, admin }: { c: Connection; t: Transfer; admin: React.ReactNode }) {
  const plan = planOf(t);
  if (!plan || !t.shares) return null;
  const ok = plan.items.filter((s) => s.done), open = plan.items.filter((s) => !s.done), tell = ok.filter((s) => s.newPassword || s.moved);
  return (<><h3>Freigaben</h3><p>{num(ok.length)} von {num(plan.items.length)} neu angelegt.</p>
    {tell.length > 0 && <><p>Bitte weitergeben, hier hat sich etwas geändert:</p>{tell.map((s) => <dl key={s.id} className="copies"><Copy label={`${s.path}${s.moved ? ", neue Adresse" : ""}`} value={s.url ?? ""} />{s.newPassword && <Copy label="Neues Passwort" value={s.newPassword} secret />}</dl>)}</>}
    {plan.skipped.length > 0 && <p className="note warn">Nicht übernommen: {plan.skipped.map((s) => `${s.path} (${s.kind})`).join(", ")}</p>}
    {open.length > 0 && <><p className="note bad">Nicht angelegt: {open.map((s) => `${s.path} für ${target(s)}${s.why ? ` (${s.why})` : ""}`).join(", ")}</p>
      {t.state === "switched" && mountedFolders(c).length > 0 && <details><summary>Fehlende Freigaben noch einmal anlegen</summary><ActionForm action={repeatSharesAction} submit="Noch einmal anlegen" pending="Wird angelegt …" tone="quiet">{admin}</ActionForm></details>}</>}</>);
}

/** What the customer sees. Switching over and deleting stay with the administrator. */
export function CustomerTransfer({ c, t }: { c: Connection; t: Transfer }) {
  if (t.state === "done") return null;
  return (<section className={`card ${t.state === "waiting" ? "glow" : ""}`}><h2><Icon name="route" />Vorhandene Dateien übertragen</h2>
    {t.state === "waiting" ? <><p>Ihre bisherigen Dateien ziehen nach Google Drive um. Dafür melden Sie sich einmal bei Ihrer Nextcloud an und erlauben den Zugriff. Ihr Passwort sieht die App dabei nicht. Nextcloud zeigt vorher eine Sicherheitswarnung, das ist bei jeder neuen Verbindung so.</p>
        {t.message && <p className="note warn">{t.message}</p>}<Login c={c} /></>
    : t.state === "running" ? <>{storageReady(c) ? <><p>Sie können normal weiterarbeiten. In Nextcloud wird noch nichts verändert.</p><Progress t={t} /></> : <p>Die Übertragung beginnt, sobald Google verbunden ist.</p>}{t.message && <p className="note warn">{t.message}</p>}</>
    : t.state === "error" ? <p className="note bad">{t.message}</p>
    : ["ready", "switching"].includes(t.state) ? <p>Alle Dateien sind übertragen und verglichen. Als Nächstes stellt Ihr Administrator um.</p>
    : <p>Ihre Dateien kommen jetzt aus Google Drive. Vorschaubilder erscheinen beim ersten Öffnen eines Ordners nach und nach.</p>}</section>);
}

export function AdminTransfer({ c, t, admin }: { c: Connection; t?: Transfer; admin: React.ReactNode }) {
  const id = <input type="hidden" name="id" value={c.id} />, title = <h2><Icon name="route" />Vorhandene Dateien übertragen</h2>;
  const open = pendingFolders(c), some = c.folders.length > open.length;
  const enable = open.length > 0 && <ActionForm action={enableTransferAction} submit="Übertragung einschalten" tone="quiet">{id}</ActionForm>;
  if (!t) return !open.length ? null : (<section className="card">{title}
    {some && <p>Betrifft nur, was noch nicht eingebunden ist: {open.map((f) => folderName(f.path)).join(", ")}.</p>}
    <p>Hat der Benutzer schon Dateien in Nextcloud? Die Brücke kopiert sie zuerst {c.storage === "local" ? "in den Testordner" : "nach Google Drive"} und vergleicht jede einzeln. Erst danach wird umgestellt.</p>
    {enable}</section>);
  const lost = t.state === "switched" ? unmountedAgain(c, t) : [];
  const cancel = <details><summary>Übertragung ausschalten</summary><p>In Nextcloud wurde noch nichts verändert. Schon kopierte Dateien bleiben am Ziel liegen.</p><ActionForm action={cancelTransferAction} submit="Übertragung ausschalten" tone="danger">{id}</ActionForm></details>;
  return (<section className={`card ${t.state === "ready" ? "glow" : ""}`}>{title}
    {t.state === "waiting" && <><p>Dafür braucht es einmal eine Anmeldung bei Nextcloud. Übertragen werden die Dateien des Kontos, das sich anmeldet. Der Kunde kann das in seinem Bereich tun, oder du öffnest die Anmeldung hier.</p>{t.message && <p className="note warn">{t.message}</p>}<Login c={c} />{cancel}</>}
    {t.state === "running" && <>{!storageReady(c) ? <p>Die Übertragung beginnt, sobald Google verbunden ist.</p> : !c.enabled ? <p>Die Verbindung ist pausiert.</p> : <><p>Der Kunde kann normal weiterarbeiten. In Nextcloud wird noch nichts verändert.</p><Progress t={t} /></>}{t.message && <p className="note warn">{t.message}</p>}{cancel}</>}
    {t.state === "error" && <><p className="note bad">{t.message}</p><ActionForm action={retryTransferAction} submit="Erneut versuchen">{id}</ActionForm>{cancel}</>}
    {(t.state === "ready" || t.state === "switching") && (switchable(t) ? <>
      <p>{num(t.files)} Dateien mit {bytes(t.bytes)} sind kopiert und Byte für Byte verglichen. Beim Umschalten wandern die Originale in den Papierkorb der Nextcloud, dann wird die Brücke eingebunden.</p>
      <ul className="plain-list"><li>Der Kunde sollte solange nichts hochladen und seine Nextcloud-Programme auf dem Computer pausieren.</li>
        <li>Favoriten, Kommentare und alte Versionen gehen verloren.</li><SharesAhead t={t} /></ul>
      <TimeoutHint c={c} largest={t.largest} />
      <ActionForm action={switchAction} submit="Jetzt umschalten" pending="Wird umgeschaltet …" confirmLabel="Trotzdem umschalten.">{admin}</ActionForm>{t.state === "ready" && cancel}</> : <p><Badge tone="busy">Wird gerade umgeschaltet</Badge></p>)}
    {t.state === "switched" && <><p>Umgeschaltet. Die Originale liegen noch im Papierkorb der Nextcloud und belegen dort weiter Platz. Sieh dir in Nextcloud in Ruhe an, ob alles da ist.</p>
      {open.length > 0 && <p>Weitere Ordner lassen sich übertragen, sobald diese Übertragung abgeschlossen ist.</p>}
      <SharesDone c={c} t={t} admin={admin} />
      {t.message && <p className="note warn">{t.message}</p>}
      {!lost.length ? <ActionForm action={purgeAction} submit="Originale endgültig löschen" tone="danger" confirmLabel="Endgültig löschen.">{id}</ActionForm> : <p className="note warn">Nicht mehr eingebunden: {lost.join(", ")}. Die Originale lassen sich im Papierkorb der Nextcloud wiederherstellen, ihre Freigaben müssen dann neu angelegt werden.</p>}</>}
    {t.state === "purging" && <><p><Badge tone="busy">Die Originale werden gelöscht</Badge></p>{t.message && <p className="note warn">{t.message}</p>}</>}
    {t.state === "done" && <><p>Fertig. {num(t.files)} Dateien mit {bytes(t.bytes)} liegen jetzt hinter der Brücke, der Platz in Nextcloud ist wieder frei.</p><SharesDone c={c} t={t} admin={null} />
      <ActionForm action={cancelTransferAction} submit="Hinweis ausblenden" tone="quiet">{id}</ActionForm>
      {enable && <><h3>Weitere Ordner übertragen</h3><p>Noch nicht eingebunden: {open.map((f) => folderName(f.path)).join(", ")}. Die Angaben zur letzten Übertragung verschwinden dabei.</p>{enable}</>}</>}
  </section>);
}
