"use client";
import { useCallback, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { browseAction, saveFolder } from "@/app/actions";
import type { Folders } from "@/lib/folders";
import { ActionForm } from "./client";
import { Icon } from "./icons";

const last = (path: string) => path.split("/").pop();
const inside = (path: string, folder: string) => path.startsWith(`${folder}/`);

type Choice = { all: boolean; setAll: (all: boolean) => void; chosen: string[]; setChosen: Dispatch<SetStateAction<string[]>> };
type Look = (path: string) => Promise<Folders | { error: string }>;

/** All files or a choice of folders. `look` has to stay the same between renders. */
export function FolderFields({ all, setAll, chosen, setChosen, look, loginHref, everything, legend, allHint }: Choice & {
  look: Look; loginHref: string; /** "/" is mounted and hides the folders. */ everything?: boolean; legend?: string; allHint?: string }) {
  const [typed, setTyped] = useState("");
  const [view, setView] = useState<Folders | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [waiting, setWaiting] = useState(false);
  const latest = useRef(0);
  const open = useCallback(async (path: string) => {
    const mine = ++latest.current;
    setBusy(true);
    const r = await look(path).catch(() => ({ error: "Die App antwortet gerade nicht." }));
    if (mine !== latest.current) return;
    setBusy(false);
    if ("error" in r) { setError(r.error); setWaiting(false); return; }
    setError(""); setView(r);
    if (r.state === "folders" || r.message) setWaiting(false);
  }, [look]);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => { void open(""); }, 2500), end = setTimeout(() => setWaiting(false), 20 * 60_000);
    return () => { clearInterval(t); clearTimeout(end); };
  }, [waiting, open]);

  const add = (path: string) => setChosen((c) => c.includes(path) || c.some((f) => inside(path, f)) ? c : [...c.filter((f) => !inside(f, path)), path]);
  const drop = (path: string) => setChosen((c) => c.filter((f) => f !== path));
  const addTyped = () => { const path = typed.split("/").map((p) => p.trim()).filter(Boolean).join("/"); if (path) add(path); setTyped(""); };

  return (<>
    <fieldset><legend className={legend ? undefined : "sr"}>{legend ?? "Umfang"}</legend>
      <label className="check"><input type="radio" name="scope" value="all" checked={all} onChange={() => setAll(true)} /><span><b>Alle Dateien des Benutzers</b>{allHint && <><br />{allHint}</>}</span></label>
      <label className="check"><input type="radio" name="scope" value="folder" checked={!all} onChange={() => setAll(false)} /><span><b>Ein oder mehrere Ordner</b><br />Alles daneben bleibt auf dem Webspace.</span></label></fieldset>
    {!all && <>
      {chosen.length ? <ul className="chips" aria-label="Ausgewählte Ordner">{chosen.map((f) => <li key={f}><input type="hidden" name="folder" value={f} /><Icon name="folder" size={16} /><span>{f}</span>
        <button type="button" aria-label={`${f} abwählen`} onClick={() => drop(f)}>×</button></li>)}</ul> : <p>Noch kein Ordner ausgewählt.</p>}
      {!view && <div><button type="button" className="button quiet" disabled={busy} onClick={() => { void open(""); }}><Icon name="cloud" />{busy ? "Einen Moment …" : "Vorhandene Ordner anzeigen"}</button></div>}
      {view?.state === "login" && <div className="lookup"><p>{waiting ? "Warte auf die Anmeldung im anderen Tab. Die Ordner erscheinen dann hier. Meldet Nextcloud „Zugriff verboten“, klicke hier noch einmal." : "Melde dich einmal bei Nextcloud an und erlaube den Zugriff. Die Verbindung gilt dann für das Konto, mit dem du dich anmeldest. Das Passwort sieht die App dabei nicht."}</p>
        {view.message && !waiting && <p className="note warn">{view.message}</p>}
        <p><a className="button quiet" href={loginHref} target="_blank" rel="noreferrer" onClick={() => { setView({ state: "login", message: "" }); setTimeout(() => setWaiting(true), 3000); }}>Bei Nextcloud anmelden</a></p></div>}
      {view?.state === "folders" && <div className="folders" aria-busy={busy}>
        <div className="where"><span>{view.path ? `/${view.path}` : `Alle Ordner von ${view.user}`}</span>{view.path && <button type="button" className="link" onClick={() => { void open(view.path.split("/").slice(0, -1).join("/")); }}>Eine Ebene höher</button>}</div>
        {view.folders.length ? <ul>{view.folders.map((f) => { const covered = chosen.some((c) => inside(f, c)); return (
            <li key={f}><label><input type="checkbox" checked={covered || chosen.includes(f)} disabled={covered} onChange={(e) => { if (e.target.checked) add(f); else drop(f); }} /><span>{last(f)}</span></label>
              <button type="button" aria-label={`Unterordner von ${last(f)} anzeigen`} onClick={() => { void open(f); }}><Icon name="right" size={16} /></button></li>); })}</ul>
          : <p>{view.missing ? "Diesen Ordner gibt es nicht mehr." : view.path ? "Keine Unterordner." : everything ? "Solange alles eingebunden ist, zeigt Nextcloud die Ordner auf dem Webspace nicht. Trage den Namen unten ein." : "Hier gibt es noch keine Ordner."}</p>}</div>}
      {error && <p className="note bad" role="alert">{error}</p>}
      <div className="field"><label htmlFor="new-folder">Anderen Ordner hinzufügen</label><div className="add"><input id="new-folder" value={typed} autoComplete="off" placeholder="Name, auch für einen neuen Ordner" onChange={(e) => setTyped(e.target.value)} onBlur={addTyped} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTyped(); } }} />
        <button type="button" className="button quiet" disabled={!typed.trim()} onClick={addTyped}>Hinzufügen</button></div></div></>}
  </>);
}

/** `children` are the administrator's fields, only needed when a mounted folder leaves. */
export function FolderPicker({ id, current, children }: { id: string; current: { path: string; mounted: boolean }[]; children: ReactNode }) {
  const [all, setAll] = useState(current.some((f) => f.path === "/"));
  const [chosen, setChosen] = useState(current.filter((f) => f.path !== "/").map((f) => f.path.slice(1)));
  const look = useCallback((path: string) => browseAction(id, path), [id]);
  const kept = all ? ["/"] : chosen.map((f) => `/${f}`), leaving = current.some((f) => f.mounted && !kept.includes(f.path));

  return (<ActionForm action={saveFolder} submit="Auswahl speichern" pending="Wird geändert …" confirmLabel="Trotzdem ändern."><input type="hidden" name="id" value={id} />
    <FolderFields {...{ all, setAll, chosen, setChosen, look }} loginHref={`/api/nextcloud/start?id=${id}&for=folders`} everything={current.some((f) => f.path === "/" && f.mounted)} />
    {leaving && <><p className="note warn">Ein eingebundener Ordner fällt weg. Dafür braucht es einmal den Administrator der Nextcloud.</p>{children}</>}
  </ActionForm>);
}
