"use client";
import { useCallback, useRef, useState } from "react";
import { browseDraftAction, create } from "@/app/actions";
import { ActionForm } from "./client";
import { FolderFields } from "./folder-picker";

export function NewConnection({ allowLocal }: { allowLocal: boolean }) {
  const [url, setUrl] = useState(""), [user, setUser] = useState(""), [all, setAll] = useState(true), [chosen, setChosen] = useState<string[]>([]);
  // The draft remembers the login to Nextcloud until the connection exists
  const [draft, setDraft] = useState(""), [account, setAccount] = useState(""), [round, setRound] = useState(0);
  const now = useRef({ url, draft, round });
  now.current = { url, draft, round };
  const look = useCallback(async (path: string) => {
    const { url, draft, round } = now.current;
    if (!url.trim()) return { error: "Trage zuerst oben die Adresse der Nextcloud ein." };
    const r = await browseDraftAction(draft, url, path);
    if ("error" in r || round !== now.current.round) return r;
    setDraft(r.draft);
    if (r.state === "folders") { setUser(r.user); setAccount(r.user); }
    return r;
  }, []);
  /** Folders of one account mean nothing for another one. */
  const startOver = () => {
    setRound((n) => n + 1); setDraft("");
    if (account) { setAccount(""); setChosen([]); }
  };

  return (<ActionForm action={create} submit="Weiter" pending="Nextcloud wird geprüft …"><input type="hidden" name="draft" value={draft} />
    <label className="field">Name<input name="name" placeholder="Musterfirma" required /></label>
    <label className="field">Adresse der Nextcloud<input name="url" value={url} onChange={(e) => { setUrl(e.target.value); startOver(); }} placeholder="https://cloud.example.com" required /></label>
    <label className="field">Nextcloud-Benutzer<input name="user" value={user} onChange={(e) => { setUser(e.target.value); if (account) startOver(); }} autoComplete="off" required />
      <small>{account ? "Übernommen aus der Anmeldung bei Nextcloud." : "Der Benutzername des Kunden, nicht der Administrator. Meldet sich unten oder später ein anderes Konto an, gilt die Verbindung für dieses."}</small></label>
    <FolderFields key={round} {...{ all, setAll, chosen, setChosen, look }} loginHref={`/api/nextcloud/start?draft=${draft}`}
      legend="Was soll bei Google liegen?" allHint="Für ihn ändert sich nichts, er lädt hoch wie bisher." />
    <label className="check"><input type="checkbox" name="transfer" value="yes" /><span><b>Vorhandene Dateien übertragen</b><br />Nur nötig, wenn schon Dateien in dieser Nextcloud liegen. Die Brücke kopiert sie nach Google, bevor umgestellt wird.</span></label>
    {allowLocal && <label className="check"><input type="checkbox" name="storage" value="local" /><span>Lokalen Testordner statt Google Drive benutzen</span></label>}
  </ActionForm>);
}
