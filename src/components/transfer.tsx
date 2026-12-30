import { configLines } from "@/lib/config-lines";
import { cancelTransferAction, enableTransferAction, purgeAction, repeatSharesAction, retryTransferAction, switchAction } from "@/app/actions";
import { folderName, mountedFolders, pendingFolders, storageReady, type Connection } from "@/lib/connections";
import { say, type Value } from "@/lib/i18n";
import { getTr } from "@/lib/lang";
import { planOf, switchable, unmountedAgain, type Transfer } from "@/lib/transfers";
import { ActionForm, Copy } from "./client";
import { Icon } from "./icons";
import { Badge, Bar } from "./track";
import type { SharePlan } from "@/lib/shares";
import { Rich } from "./rich";

export const percent = (t: Transfer) => t.bytes ? Math.floor(t.done_bytes / t.bytes * 100) : t.files ? Math.floor(t.done_files / t.files * 100) : 0;

async function Progress({ t }: { t: Transfer }) {
  const tr = await getTr();
  if (!t.files) return <p>{tr("The files are being counted.")}</p>;
  return (<><p className="progress"><Bar value={percent(t)} label={tr("{percent} percent transferred", { percent: percent(t) })} /><b>{tr("{percent}%", { percent: percent(t) })}</b></p>
    <dl className="facts"><div><dt>{tr("Files")}</dt><dd>{tr("{used} of {total}", { used: t.done_files, total: t.files })}</dd></div><div><dt>{tr("Size")}</dt><dd>{tr("{used} of {total}", { used: { bytes: t.done_bytes }, total: { bytes: t.bytes } })}</dd></div></dl></>);
}
const Login = async ({ c }: { c: Connection }) => <p><a className="button primary" href={`/api/nextcloud/start?id=${c.id}`} target="_blank" rel="noreferrer">{(await getTr())("Log in to Nextcloud")}</a></p>;

/** Above this size, loading a file may well take longer than Nextcloud waits by default. */
const BIG_FILE = 200e6;
/** Not needed once a check has found the line in config.php. */
export async function TimeoutHint({ c, largest = 0 }: { c: Connection; largest?: number }) {
  const tr = await getTr(), line = configLines(c).files[0]!;
  if (line.state === "set") return null;
  return (<div className="note warn hint"><p><b>{largest >= BIG_FILE ? tr("The largest file has {size}. Enter this line first:", { size: { bytes: largest } }) : tr("Already entered? This line has to be in the Nextcloud first:")}</b></p>
    <dl className="copies"><Copy label="config/config.php" value={line.code} /></dl>
    <p>{tr("Otherwise Nextcloud stops downloads from external storage after 30 seconds, and large files end with “Internal Server Error”. Once per Nextcloud is enough.")}</p></div>);
}

const target = (s: { type: number; with: string }): Value => s.type === 3 ? say("link") : s.type === 1 ? say("group {name}", { name: s.with }) : s.with;

/** Shares that cannot be created again. */
const skipped = (plan: SharePlan) => ({ list: plan.skipped.map((s) => say("{path} ({reason})", { path: s.path, reason: s.kind })) });

/** Before the switch: what happens to the shares. */
async function SharesAhead({ t }: { t: Transfer }) {
  const tr = await getTr(), plan = planOf(t);
  if (!plan || !t.shares) return <li>{tr("There are no shares for these files.")}</li>;
  const locked = plan.items.filter((s) => s.password).length;
  return (<>{plan.items.length > 0 && <li>{tr("{count} shares are created again afterwards. Links keep their address if the Nextcloud supports it.", { count: plan.items.length })}</li>}
    {locked > 0 && <li><Rich text={tr("<b>{count} links get a new password</b>, because Nextcloud does not reveal the old one. You will see it after the switch.", { count: locked })} /></li>}
    {plan.skipped.length > 0 && <li><b>{tr("{count} shares are lost:", { count: plan.skipped.length })}</b> {tr.value(skipped(plan))}</li>}</>);
}
/** After the switch: what the administrator has to pass on. */
async function SharesDone({ c, t, admin }: { c: Connection; t: Transfer; admin: React.ReactNode }) {
  const tr = await getTr(), plan = planOf(t);
  if (!plan || !t.shares) return null;
  const ok = plan.items.filter((s) => s.done), open = plan.items.filter((s) => !s.done), tell = ok.filter((s) => s.newPassword || s.moved);
  return (<><h3>{tr("Shares")}</h3><p>{tr("{count} of {total} created again.", { count: ok.length, total: plan.items.length })}</p>
    {tell.length > 0 && <><p>{tr("Please pass on, something has changed here:")}</p>{tell.map((s) => <dl key={s.id} className="copies"><Copy label={s.moved ? tr("{path}, new address", { path: s.path }) : s.path} value={s.url ?? ""} />{s.newPassword && <Copy label={tr("New password")} value={s.newPassword} secret />}</dl>)}</>}
    {plan.skipped.length > 0 && <p className="note warn">{tr("Not carried over: {shares}", { shares: skipped(plan) })}</p>}
    {open.length > 0 && <><p className="note bad">{tr("Not created: {shares}", { shares: { list: open.map((s) => s.why ? say("{path} for {target} ({reason})", { path: s.path, target: target(s), reason: s.why }) : say("{path} for {target}", { path: s.path, target: target(s) })) } })}</p>
      {t.state === "switched" && mountedFolders(c).length > 0 && <details><summary>{tr("Create missing shares again")}</summary><ActionForm action={repeatSharesAction} submit={tr("Create again")} pending={tr("Creating …")} tone="quiet">{admin}</ActionForm></details>}</>}</>);
}

/** What the customer sees. Switching over and deleting stay with the administrator. */
export async function CustomerTransfer({ c, t }: { c: Connection; t: Transfer }) {
  const tr = await getTr();
  if (t.state === "done") return null;
  return (<section className={`card ${t.state === "waiting" ? "glow" : ""}`}><h2><Icon name="route" />{tr("Transfer existing files")}</h2>
    {t.state === "waiting" ? <><p>{tr("Your existing files are moving to Google Drive. For this, log in to your Nextcloud once and grant access. The app does not see your password. Nextcloud shows a security warning first, as it does for every new connection.")}</p>
        {t.message && <p className="note warn">{tr.stored(t.message)}</p>}<Login c={c} /></>
    : t.state === "running" ? <>{storageReady(c) ? <><p>{tr("You can keep working as usual. Nothing is changed in Nextcloud yet.")}</p><Progress t={t} /></> : <p>{tr("The transfer starts as soon as Google is connected.")}</p>}{t.message && <p className="note warn">{tr.stored(t.message)}</p>}</>
    : t.state === "error" ? <p className="note bad">{tr.stored(t.message)}</p>
    : ["ready", "switching"].includes(t.state) ? <p>{tr("All files are transferred and compared. Next, your administrator makes the switch.")}</p>
    : <p>{tr("Your files now come from Google Drive. Previews appear one by one when a folder is opened for the first time.")}</p>}</section>);
}

export async function AdminTransfer({ c, t, admin }: { c: Connection; t?: Transfer; admin: React.ReactNode }) {
  const tr = await getTr(), id = <input type="hidden" name="id" value={c.id} />, title = <h2><Icon name="route" />{tr("Transfer existing files")}</h2>;
  const open = pendingFolders(c), names = { list: open.map((f) => folderName(f.path)) }, some = c.folders.length > open.length;
  const enable = open.length > 0 && <ActionForm action={enableTransferAction} submit={tr("Turn on transfer")} tone="quiet">{id}</ActionForm>;
  if (!t) return !open.length ? null : (<section className="card">{title}
    {some && <p>{tr("Only concerns what is not mounted yet: {folders}.", { folders: names })}</p>}
    <p>{c.storage === "local" ? tr("Does the user already have files in Nextcloud? The bridge first copies them to the test folder and compares each one. Only then is the switch made.") : tr("Does the user already have files in Nextcloud? The bridge first copies them to Google Drive and compares each one. Only then is the switch made.")}</p>
    {enable}</section>);
  const lost = t.state === "switched" ? unmountedAgain(c, t) : [];
  const cancel = <details><summary>{tr("Turn off transfer")}</summary><p>{tr("Nothing has been changed in Nextcloud yet. Files already copied stay at the target.")}</p><ActionForm action={cancelTransferAction} submit={tr("Turn off transfer")} tone="danger">{id}</ActionForm></details>;
  return (<section className={`card ${t.state === "ready" ? "glow" : ""}`}>{title}
    {t.state === "waiting" && <><p>{tr("This needs a login to Nextcloud once. The files of the account that logs in are transferred. The customer can do this in their area, or you open the login here.")}</p>{t.message && <p className="note warn">{tr.stored(t.message)}</p>}<Login c={c} />{cancel}</>}
    {t.state === "running" && <>{!storageReady(c) ? <p>{tr("The transfer starts as soon as Google is connected.")}</p> : !c.enabled ? <p>{tr("The connection is paused.")}</p> : <><p>{tr("The customer can keep working as usual. Nothing is changed in Nextcloud yet.")}</p><Progress t={t} /></>}{t.message && <p className="note warn">{tr.stored(t.message)}</p>}{cancel}</>}
    {t.state === "error" && <><p className="note bad">{tr.stored(t.message)}</p><ActionForm action={retryTransferAction} submit={tr("Try again")}>{id}</ActionForm>{cancel}</>}
    {(t.state === "ready" || t.state === "switching") && (switchable(t) ? <>
      <p>{tr("{count} files with {size} are copied and compared byte by byte. During the switch, the originals move to the trash of the Nextcloud, then the bridge is mounted.", { count: t.files, size: { bytes: t.bytes } })}</p>
      <ul className="plain-list"><li>{tr("Until this is done, the customer should not upload anything and should pause the Nextcloud apps on their computer.")}</li>
        <li>{tr("Favorites, comments and old versions are lost.")}</li><SharesAhead t={t} /></ul>
      <TimeoutHint c={c} largest={t.largest} />
      <ActionForm action={switchAction} submit={tr("Switch over now")} pending={tr("Switching over …")} confirmLabel={tr("Switch over anyway.")}>{admin}</ActionForm>{t.state === "ready" && cancel}</> : <p><Badge tone="busy">{tr("Switching over right now")}</Badge></p>)}
    {t.state === "switched" && <><p>{tr("Switched over. The originals are still in the trash of the Nextcloud and keep using space there. Take your time to check in Nextcloud that everything is there.")}</p>
      {open.length > 0 && <p>{tr("More folders can be transferred once this transfer is finished.")}</p>}
      <SharesDone c={c} t={t} admin={admin} />
      {t.message && <p className="note warn">{tr.stored(t.message)}</p>}
      {!lost.length ? <ActionForm action={purgeAction} submit={tr("Delete originals for good")} tone="danger" confirmLabel={tr("Delete for good.")}>{id}</ActionForm> : <p className="note warn">{tr("No longer mounted: {folders}. The originals can be restored from the trash of the Nextcloud, their shares then have to be created again.", { folders: { list: lost } })}</p>}</>}
    {t.state === "purging" && <><p><Badge tone="busy">{tr("The originals are being deleted")}</Badge></p>{t.message && <p className="note warn">{tr.stored(t.message)}</p>}</>}
    {t.state === "done" && <><p>{tr("Done. {count} files with {size} are now behind the bridge, the space in Nextcloud is free again.", { count: t.files, size: { bytes: t.bytes } })}</p><SharesDone c={c} t={t} admin={null} />
      <ActionForm action={cancelTransferAction} submit={tr("Hide this note")} tone="quiet">{id}</ActionForm>
      {enable && <><h3>{tr("Transfer more folders")}</h3><p>{tr("Not mounted yet: {folders}. The details of the last transfer disappear.", { folders: names })}</p>{enable}</>}</>}
  </section>);
}
