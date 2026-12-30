import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { checkConfigAction, mountAction, remove, saveClient, saveConnection, toggle, unmountAction } from "@/app/actions";
import { ActionForm, Copy, LiveRefresh } from "@/components/client";
import { ClientFields } from "@/components/client-fields";
import { FolderPicker } from "@/components/folder-picker";
import { GoogleGuide } from "@/components/google-guide";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { AdminTransfer, TimeoutHint, percent } from "@/components/transfer";
import { accountName, Avatar, Badge, Bar, describe, fileCount, Flow, quotaOf, scopeName, Uploads } from "@/components/track";
import { requireAdmin } from "@/lib/auth";
import { configLines, type CheckedLine } from "@/lib/config-lines";
import { bridgeAddress, fullyMounted, getConnection, googleClient, mountedFolders, pendingFolders, storageReady, type Folder } from "@/lib/connections";
import { customerState, getCustomer } from "@/lib/customers";
import { say, type Say } from "@/lib/i18n";
import { getTr } from "@/lib/lang";
import { Rich } from "@/components/rich";
import { blocksMount, getTransfer } from "@/lib/transfers";

async function AdminFields({ id, hint = say("An app password is not enough.") }: { id: string; hint?: Say }) {
  const tr = await getTr();
  return (<><input type="hidden" name="id" value={id} />
    <label className="field">{tr("Nextcloud administrator")}<input name="admin" autoComplete="off" required /></label>
    <label className="field">{tr("Password")}<input type="password" name="password" autoComplete="off" required /><small>{tr("Used once and not stored.")} {tr.show(hint)}</small></label></>);
}

async function Lines({ lines }: { lines: (CheckedLine & { current?: string })[] }) {
  const tr = await getTr();
  return <dl className="copies">{lines.map((l) => l.state === "set"
  ? <div key={l.label} className="copy"><dt>{tr(l.label)}</dt><dd>{l.code}</dd><span className="set"><Icon name="check" size={16} />{tr("Set")}</span></div>
  : <Copy key={l.label} label={tr(l.label)} value={l.code} current={l.current} />)}</dl>;
}

const TABS = { overview: say("Overview"), google: "Google Drive", nextcloud: "Nextcloud", settings: say("Settings") };
type Tab = keyof typeof TABS;

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  await requireAdmin();
  const tr = await getTr();
  const c = getConnection((await params).id);
  if (!c) notFound();
  const wanted = (await searchParams).tab ?? "overview", tab: Tab = Object.hasOwn(TABS, wanted) ? (wanted as Tab) : "overview";
  const local = c.storage === "local", ready = storageReady(c), client = local ? null : googleClient(c), b = bridgeAddress(c), d = describe(c);
  const quota = await quotaOf(c), pending = d.s?.pending ?? 0, cached = d.s?.cache_bytes ?? 0;
  const raw = (await cookies()).get("google_error")?.value, id = <input type="hidden" name="id" value={c.id} />;
  const href = (t: Tab) => `/connections/${c.id}${t === "overview" ? "" : `?tab=${t}`}`;
  const owner = c.customer_id ? getCustomer(c.customer_id) : undefined;
  const running = d.tone !== "off" && d.s?.state === "running";
  const mounted = mountedFolders(c), open = pendingFolders(c), byHand = (f: Folder) => bridgeAddress(c, f.path);
  const t = getTransfer(c.id), moving = blocksMount(t);
  const config = configLines(c);
  const steps = [
    { name: tr("Nextcloud checked"), done: true }, { name: local ? tr("Test folder created") : tr("Google connected"), done: ready },
    { name: tr("Bridge running"), done: ready && running }, ...(t ? [{ name: tr("Files transferred"), done: !moving }] : []), { name: tr("Mounted"), done: fullyMounted(c) }];
  const next = steps.findIndex((s) => !s.done);

  return (<Shell><LiveRefresh every={d.tone === "busy" ? 2000 : 4000} />
    <nav className="crumbs" aria-label={tr("Breadcrumbs")}><Link href="/">{tr("Connections")}</Link><Icon name="right" size={16} /><span>{c.name}</span></nav>
    <header className="head"><Avatar name={c.name} large /><div><h1>{c.name} <Badge tone={d.tone}>{tr.show(d.label)}</Badge></h1><p>{tr("{user} on {host}, {scope}", { user: c.nextcloud_user, host: new URL(c.nextcloud_url).host, scope: scopeName(c) })}</p></div>
      <div className="tools"><ActionForm key={c.enabled} action={toggle} submit={c.enabled ? tr("Pause") : tr("Resume")} tone="quiet">{id}</ActionForm>
        <a className="button primary" href={c.nextcloud_url} target="_blank" rel="noreferrer"><Icon name="cloud" />{tr("Open Nextcloud")}</a></div></header>

    <dl className="strip">
      <div><dt>{tr("On the way to Google")}</dt><dd>{pending ? <Badge tone="busy">{tr.show(fileCount(pending))}</Badge> : tr("Nothing")}</dd></div>
      <div><dt>{tr("Storage at Google")}</dt><dd>{quota?.limit ? <><span>{tr("{percent}%", { percent: Math.round(quota.used / quota.limit * 100) })}</span><Bar value={quota.used / quota.limit * 100} label={tr("Used storage at Google")} /></> : quota ? tr.bytes(quota.used) : local ? tr("Test folder") : tr("Unknown")}</dd></div>
      <div><dt>{tr("Cache")}</dt><dd><span>{tr.bytes(cached)}</span><Bar value={cached / (c.cache_gb * 1e9) * 100} label={tr("{used} of {total}", { used: { bytes: cached }, total: `${c.cache_gb} GB` })} /></dd></div>
      <div><dt>{tr("Mounted")}</dt><dd>{fullyMounted(c) ? tr("Yes") : <Badge tone="todo">{mounted.length ? tr("{count} of {total} folders", { count: mounted.length, total: c.folders.length }) : tr("Not yet")}</Badge>}</dd></div>
    </dl>
    {raw && <p className="note bad" role="alert">{tr.stored(decodeURIComponent(raw))}</p>}

    <nav className="tabs" aria-label={tr("Sections")}>{(Object.keys(TABS) as Tab[]).filter((t) => !(local && t === "google")).map((t) =>
      <Link key={t} href={href(t)} aria-current={t === tab ? "page" : undefined} scroll={false}>{tr.show(TABS[t])}</Link>)}</nav>

    {tab === "overview" && <div className="columns wide-left">
      <div className="stack">
        <section className="card"><h2><Icon name="route" />{tr("Path of the files")}<small>{tr.show(d.detail)}</small></h2><Flow c={c} /><Uploads c={c} /></section>
        <section className="card"><h2><Icon name="check" />{tr("Setup")}<small>{tr("{count} of {total} done", { count: steps.filter((s) => s.done).length, total: steps.length })}</small></h2>
          <ol className="stepper">{steps.map((s, i) => <li key={s.name} className={s.done ? "done" : i === next ? "now" : ""}><span className="mark">{s.done && <Icon name="check" size={16} />}</span><b>{s.name}</b><small>{s.done ? tr("Done") : i === next ? tr("Next") : tr("Later")}</small></li>)}</ol></section>
      </div>
      <div className="stack">
        {d.tone === "bad" ? <section className="card"><h2>{tr("The bridge has a problem")}</h2><p>{tr.show(d.detail)}</p></section>
        : next === 1 ? <section className="card glow"><h2>{tr("Connect Google Drive")}</h2><p>{tr("The customer signs in with their Google account. The bridge then starts by itself.")}</p><p><Link className="button primary" href={href("google")}>{tr("Go to Google Drive")}</Link></p></section>
        : t && moving && next === 3 ? <section className="card glow"><h2>{tr("Transfer existing files")}</h2><p>{t.state === "waiting" ? tr("The customer still has to log in to their Nextcloud.") : t.state === "error" ? tr.stored(t.message) : t.state === "ready" ? tr("Everything is copied and compared. You can switch over now.") : tr("{percent}% have reached Google.", { percent: percent(t) })}</p><p><Link className="button primary" href={href("nextcloud")}>{tr("View transfer")}</Link></p></section>
        : t?.state === "switched" ? <section className="card glow"><h2>{tr("Originals still there")}</h2><p>{tr("The old files are in the trash of the Nextcloud. Check that everything is there, then delete them.")}</p><p><Link className="button primary" href={href("nextcloud")}>{tr("Go to Nextcloud")}</Link></p></section>
        : next === steps.length - 1 ? <section className="card glow"><h2>{tr("Mount in Nextcloud")}</h2><p>{tr("The bridge is ready. Once it is mounted, new files go to Google.")}</p><p><Link className="button primary" href={href("nextcloud")}>{tr("Go to Nextcloud")}</Link></p></section>
        : config.set === config.total ? <section className="card"><h2><Icon name="check" />{tr("Everything is set up")}</h2><p>{tr("The Nextcloud is mounted and all lines in config.php are set.")}</p></section>
        : <section className="card glow"><h2>{tr("Keep the web hosting small")}</h2><p>{tr("Trash, old versions and previews stay on the web hosting. A few lines in the Nextcloud keep them small.")}</p><p><Link className="button primary" href={href("nextcloud")}>{tr("View lines")}</Link></p></section>}
        <section className="card"><h2><Icon name="users" />{tr("Customer access")}</h2>
          {owner ? <><p><Rich text={tr("<a>{name}</a> sees this connection and can connect Google themselves.", { name: owner.name })} tags={{ a: (x) => <Link href={`/customers/${owner.id}`}>{x}</Link> }} /></p><p><Badge tone={customerState(owner).tone}>{tr.show(customerState(owner).label)}</Badge></p></>
            : <><p>{tr("Invite the customer, then they connect Google themselves.")}</p><p><Link className="button quiet" href={`/customers/new?connection=${c.id}`}>{tr("Invite customer")}</Link></p></>}</section>
        <section className="card"><h2><Icon name="drive" />{tr("Location")}</h2><dl className="facts">
          <div><dt>{tr("Account")}</dt><dd>{tr.show(accountName(c))}</dd></div>
          {!local && c.folder_id && <div><dt>{tr("Folder")}</dt><dd>Nextcloud {c.name}</dd></div>}
          {quota && <div><dt>{tr("Used")}</dt><dd>{quota.limit ? tr("{used} of {total}", { used: { bytes: quota.used }, total: { bytes: quota.limit } }) : tr.bytes(quota.used)}</dd></div>}</dl></section>
      </div>
    </div>}

    {tab === "google" && !local && <div className="columns">
      <section className="card"><h2><Icon name="drive" />{tr("Account")}</h2>
        {c.refresh_token ? <p>{tr("The files are in the folder “{folder}” of {account}. Do not delete the folder there.", { folder: `Nextcloud ${c.name}`, account: c.google_account ?? "" })}</p>
          : <p>{tr("Sign in with the Google account of the customer. The app only sees files it creates itself.")}</p>}
        {client ? <p><a className={`button ${ready ? "quiet" : "primary"}`} href={`/api/google/start?id=${c.id}`}>{ready ? tr("Reconnect Google") : tr("Connect Google")}</a></p>
          : <p className="note warn">{tr("Enter client ID and client secret first, then connect Google.")}</p>}</section>
      <section className={`card ${client ? "" : "glow"}`}><h2><Icon name="key" />{tr("Google access")}{client && <small>{tr("Saved")}</small>}</h2><p>{tr("Only for this connection. The customer can also enter it in their own area.")}</p>
        <ActionForm action={saveClient} submit={tr("Save")} tone={client ? "quiet" : "primary"}><ClientFields id={c.id} clientId={c.client_id ?? ""} /></ActionForm>
        <details open={!client}><summary>{tr("How to get client ID and secret")}</summary><GoogleGuide /></details></section></div>}

    {tab === "nextcloud" && <div className="columns">
      <div className="stack"><AdminTransfer c={c} t={t} admin={<AdminFields id={c.id} />} />
      {(!moving || mounted.length > 0) && <section className="card"><h2><Icon name="cloud" />{tr("Mount")}</h2>
        <dl className="facts">{c.folders.map((f) => <div key={f.path}><dt>{f.path === "/" ? tr("All files") : f.path.slice(1)}</dt><dd>{f.mount_id ? <Badge tone="ok">{tr("Mounted")}</Badge> : <Badge tone="todo">{tr("Not yet")}</Badge>}</dd></div>)}</dl>
        {open.length > 0 && !moving && (ready ? <><p>{tr("The app sets up the external storage for {user} in Nextcloud. This needs an administrator once.", { user: c.nextcloud_user })}</p>
          <TimeoutHint c={c} />
          <ActionForm key="on" action={mountAction} submit={mounted.length ? tr("Mount remaining folders") : tr("Mount now")} pending={tr("Mounting …")} confirmLabel={tr("Mount anyway.")}><AdminFields id={c.id} /></ActionForm>
          <details><summary>{tr("Mount by hand")}</summary><p>{tr("Needed if the administrator uses two-factor authentication. In Nextcloud, go to Administration settings, External storage and add an entry of type WebDAV for each folder, available only for {user}.", { user: c.nextcloud_user })}</p>
            {open.map((f) => <dl key={f.path} className="copies"><Copy label={tr("Folder name")} value={f.path} /><Copy label="URL" value={byHand(f).url} /></dl>)}
            <dl className="copies"><Copy label={tr("User name")} value={b.user} /><Copy label={tr("Password")} value={b.password} secret /></dl></details></>
          : <p>{tr("Connect Google first, then the bridge can be mounted in Nextcloud.")}</p>)}
        {mounted.length > 0 && <><p>{tr("New files in mounted folders go straight to the bridge.")}</p>
          <details><summary>{tr("Remove mount")}</summary><p>{tr("The files stay at Google, but the customer no longer sees them in Nextcloud.")}</p>
            <ActionForm key="off" action={unmountAction} submit={tr("Remove mount")} tone="danger"><AdminFields id={c.id} /></ActionForm></details></>}</section>}</div>
      <section className="card"><h2><Icon name="sliders" />{tr("Lines for config.php")}{config.checkedAt && <small>{tr("{count} of {total} set", { count: config.set, total: config.total })}</small>}</h2><p><Rich text={tr("These lines go into <code>config/config.php</code> and apply to all users of this Nextcloud.")} /></p>
        <h3>{tr("Allow large files")}</h3><p>{tr("Without this line Nextcloud gives up when a file is not fully loaded after 30 seconds.")}</p>
        <Lines lines={config.files} />
        <h3>{tr("Save space on the web hosting")}</h3><p>{tr("Cleans up trash and versions after 7 days at most and keeps previews small.")}</p>
        <Lines lines={config.space} />
        <details><summary>{config.checkedAt ? tr("Check again") : tr("Check what is already set")}</summary>
          {config.checkedAt && <p>{tr("Last checked on {date}.", { date: tr.when(config.checkedAt) })}</p>}
          <p>{tr("For this, the app has Nextcloud create a system report in the files of the administrator and deletes it right away. This can take a minute.")}</p>
          <ActionForm action={checkConfigAction} submit={tr("Check")} pending={tr("Checking …")} tone="quiet"><AdminFields id={c.id} hint={say("With two-factor authentication, please use an app password.")} /></ActionForm></details></section></div>}

    {tab === "settings" && <div className="columns tall-right">
      <section className="card"><h2><Icon name="sliders" />{tr("Connection")}</h2><ActionForm action={saveConnection} submit={tr("Save")}>{id}
        <label className="field">Name<input name="name" defaultValue={c.name} required /></label>
        <label className="field">{tr("Cache in GB")}<input name="cache" type="number" min={1} max={500} defaultValue={c.cache_gb} required /><small>{tr("Space on the bridge server. It should be larger than the largest file of the customer.")}</small></label></ActionForm></section>
      <section className="card"><h2><Icon name="folder" />{tr("Folders in Nextcloud")}<small>{tr.show(scopeName(c))}</small></h2>
        {t?.state === "switching" ? <p>{tr("The switch is in progress. The folders can be changed as soon as it is done.")}</p>
          : <><p>{t && moving ? tr("A running transfer starts over with the new choice after a change.") : tr("What is in these folders is stored at Google. You can change the choice at any time.")}</p>
            <FolderPicker id={c.id} current={c.folders.map((f) => ({ path: f.path, mounted: Boolean(f.mount_id) }))}><AdminFields id={c.id} /></FolderPicker></>}</section>
      <section className="card"><h2>{tr("Delete connection")}</h2><p>{tr("Only deletes the connection. The files at Google stay.")}</p>
        <ActionForm action={remove} submit={tr("Delete connection")} tone="danger">{id}</ActionForm></section></div>}
  </Shell>);
}
