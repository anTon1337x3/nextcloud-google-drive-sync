"use client";
import { useCallback, useRef, useState } from "react";
import { browseDraftAction, create } from "@/app/actions";
import { ActionForm } from "./client";
import { FolderFields } from "./folder-picker";
import { say } from "@/lib/i18n";
import { useTr } from "./language";

export function NewConnection({ allowLocal }: { allowLocal: boolean }) {
  const tr = useTr(), [url, setUrl] = useState(""), [user, setUser] = useState(""), [all, setAll] = useState(true), [chosen, setChosen] = useState<string[]>([]);
  // The draft remembers the login to Nextcloud until the connection exists
  const [draft, setDraft] = useState(""), [account, setAccount] = useState(""), [round, setRound] = useState(0);
  const now = useRef({ url, draft, round });
  now.current = { url, draft, round };
  const look = useCallback(async (path: string) => {
    const { url, draft, round } = now.current;
    if (!url.trim()) return { error: say("Enter the address of the Nextcloud above first.") };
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

  return (<ActionForm action={create} submit={tr("Continue")} pending={tr("Checking Nextcloud …")}><input type="hidden" name="draft" value={draft} />
    <label className="field">Name<input name="name" placeholder={tr("Example Inc.")} required /></label>
    <label className="field">{tr("Address of the Nextcloud")}<input name="url" value={url} onChange={(e) => { setUrl(e.target.value); startOver(); }} placeholder="https://cloud.example.com" required /></label>
    <label className="field">{tr("Nextcloud user")}<input name="user" value={user} onChange={(e) => { setUser(e.target.value); if (account) startOver(); }} autoComplete="off" required />
      <small>{account ? tr("Taken from the login to Nextcloud.") : tr("The user name of the customer, not the administrator. If another account logs in below or later, the connection is for that one.")}</small></label>
    <FolderFields key={round} {...{ all, setAll, chosen, setChosen, look }} loginHref={`/api/nextcloud/start?draft=${draft}`}
      legend={tr("What should be stored at Google?")} allHint={tr("Nothing changes for the user, uploads work as before.")} />
    <label className="check"><input type="checkbox" name="transfer" value="yes" /><span><b>{tr("Transfer existing files")}</b><br />{tr("Only needed if there are already files in this Nextcloud. The bridge copies them to Google before the switch.")}</span></label>
    {allowLocal && <label className="check"><input type="checkbox" name="storage" value="local" /><span>{tr("Use a local test folder instead of Google Drive")}</span></label>}
  </ActionForm>);
}
