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
import { accountName, Avatar, Badge, Bar, describe, Flow, quotaOf, scopeName, Uploads } from "@/components/track";
import { requireAdmin } from "@/lib/auth";
import { configLines, type CheckedLine } from "@/lib/config-lines";
import { bridgeAddress, fullyMounted, getConnection, googleClient, mountedFolders, pendingFolders, storageReady, type Folder } from "@/lib/connections";
import { customerState, getCustomer } from "@/lib/customers";
import { bytes, when } from "@/lib/format";
import { blocksMount, getTransfer } from "@/lib/transfers";

function AdminFields({ id, hint = "Ein App-Passwort reicht nicht." }: { id: string; hint?: string }) {
  return (<><input type="hidden" name="id" value={id} />
    <label className="field">Nextcloud-Administrator<input name="admin" autoComplete="off" required /></label>
    <label className="field">Passwort<input type="password" name="password" autoComplete="off" required /><small>Wird einmal benutzt und nicht gespeichert. {hint}</small></label></>);
}

const Lines = ({ lines }: { lines: (CheckedLine & { current?: string })[] }) => <dl className="copies">{lines.map((l) => l.state === "set"
  ? <div key={l.label} className="copy"><dt>{l.label}</dt><dd>{l.code}</dd><span className="set"><Icon name="check" size={16} />Gesetzt</span></div>
  : <Copy key={l.label} label={l.label} value={l.code} current={l.current} />)}</dl>;

const TABS = { overview: "Übersicht", google: "Google Drive", nextcloud: "Nextcloud", settings: "Einstellungen" } as const;
type Tab = keyof typeof TABS;

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  await requireAdmin();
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
    { name: "Nextcloud geprüft", done: true }, { name: local ? "Testordner angelegt" : "Google verbunden", done: ready },
    { name: "Brücke läuft", done: ready && running }, ...(t ? [{ name: "Dateien übertragen", done: !moving }] : []), { name: "Eingebunden", done: fullyMounted(c) }];
  const next = steps.findIndex((s) => !s.done);

  return (<Shell><LiveRefresh every={d.tone === "busy" ? 2000 : 4000} />
    <nav className="crumbs" aria-label="Brotkrumen"><Link href="/">Verbindungen</Link><Icon name="right" size={16} /><span>{c.name}</span></nav>
    <header className="head"><Avatar name={c.name} large /><div><h1>{c.name} <Badge tone={d.tone}>{d.label}</Badge></h1><p>{c.nextcloud_user} auf {new URL(c.nextcloud_url).host}, {scopeName(c)}</p></div>
      <div className="tools"><ActionForm key={c.enabled} action={toggle} submit={c.enabled ? "Pausieren" : "Fortsetzen"} tone="quiet">{id}</ActionForm>
        <a className="button primary" href={c.nextcloud_url} target="_blank" rel="noreferrer"><Icon name="cloud" />Nextcloud öffnen</a></div></header>

    <dl className="strip">
      <div><dt>Unterwegs zu Google</dt><dd>{pending ? <Badge tone="busy">{pending} Dateien</Badge> : "Nichts"}</dd></div>
      <div><dt>Speicher bei Google</dt><dd>{quota?.limit ? <><span>{Math.round(quota.used / quota.limit * 100)} %</span><Bar value={quota.used / quota.limit * 100} label="Belegter Speicher bei Google" /></> : quota ? bytes(quota.used) : local ? "Testordner" : "Unbekannt"}</dd></div>
      <div><dt>Zwischenspeicher</dt><dd><span>{bytes(cached)}</span><Bar value={cached / (c.cache_gb * 1e9) * 100} label={`${bytes(cached)} von ${c.cache_gb} GB`} /></dd></div>
      <div><dt>Eingebunden</dt><dd>{fullyMounted(c) ? "Ja" : <Badge tone="todo">{mounted.length ? `${mounted.length} von ${c.folders.length} Ordnern` : "Noch nicht"}</Badge>}</dd></div>
    </dl>
    {raw && <p className="note bad" role="alert">{decodeURIComponent(raw)}</p>}

    <nav className="tabs" aria-label="Bereiche">{(Object.keys(TABS) as Tab[]).filter((t) => !(local && t === "google")).map((t) =>
      <Link key={t} href={href(t)} aria-current={t === tab ? "page" : undefined} scroll={false}>{TABS[t]}</Link>)}</nav>

    {tab === "overview" && <div className="columns wide-left">
      <div className="stack">
        <section className="card"><h2><Icon name="route" />Weg der Dateien<small>{d.detail}</small></h2><Flow c={c} /><Uploads c={c} /></section>
        <section className="card"><h2><Icon name="check" />Einrichtung<small>{steps.filter((s) => s.done).length} von {steps.length} erledigt</small></h2>
          <ol className="stepper">{steps.map((s, i) => <li key={s.name} className={s.done ? "done" : i === next ? "now" : ""}><span className="mark">{s.done && <Icon name="check" size={16} />}</span><b>{s.name}</b><small>{s.done ? "Erledigt" : i === next ? "Als Nächstes" : "Danach"}</small></li>)}</ol></section>
      </div>
      <div className="stack">
        {d.tone === "bad" ? <section className="card"><h2>Die Brücke hat ein Problem</h2><p>{d.detail}</p></section>
        : next === 1 ? <section className="card glow"><h2>Google Drive verbinden</h2><p>Der Kunde meldet sich mit seinem Google-Konto an. Danach startet die Brücke von selbst.</p><p><Link className="button primary" href={href("google")}>Weiter zu Google Drive</Link></p></section>
        : t && moving && next === 3 ? <section className="card glow"><h2>Vorhandene Dateien übertragen</h2><p>{t.state === "waiting" ? "Es fehlt noch die Anmeldung des Kunden bei seiner Nextcloud." : t.state === "error" ? t.message : t.state === "ready" ? "Alles ist kopiert und verglichen. Du kannst jetzt umschalten." : `${percent(t)} % sind bei Google angekommen.`}</p><p><Link className="button primary" href={href("nextcloud")}>Übertragung ansehen</Link></p></section>
        : t?.state === "switched" ? <section className="card glow"><h2>Originale noch vorhanden</h2><p>Die alten Dateien liegen im Papierkorb der Nextcloud. Prüfe, ob alles da ist, und lösche sie dann.</p><p><Link className="button primary" href={href("nextcloud")}>Weiter zu Nextcloud</Link></p></section>
        : next >= 0 && steps[next]!.name === "Eingebunden" ? <section className="card glow"><h2>In Nextcloud einbinden</h2><p>Die Brücke ist bereit. Ab dem Einbinden landen neue Dateien bei Google.</p><p><Link className="button primary" href={href("nextcloud")}>Weiter zu Nextcloud</Link></p></section>
        : config.set === config.total ? <section className="card"><h2><Icon name="check" />Alles eingerichtet</h2><p>Die Nextcloud ist eingebunden und alle Zeilen in der config.php sind gesetzt.</p></section>
        : <section className="card glow"><h2>Webspace klein halten</h2><p>Papierkorb, alte Versionen und Vorschaubilder bleiben auf dem Webspace. Ein paar Zeilen in der Nextcloud halten sie klein.</p><p><Link className="button primary" href={href("nextcloud")}>Zeilen ansehen</Link></p></section>}
        <section className="card"><h2><Icon name="users" />Kundenzugang</h2>
          {owner ? <><p><Link href={`/customers/${owner.id}`}>{owner.name}</Link> sieht diese Verbindung und kann Google selbst verbinden.</p><p><Badge tone={customerState(owner).tone}>{customerState(owner).label}</Badge></p></>
            : <><p>Lade den Kunden ein, dann verbindet er Google selbst.</p><p><Link className="button quiet" href={`/customers/new?connection=${c.id}`}>Kunden einladen</Link></p></>}</section>
        <section className="card"><h2><Icon name="drive" />Speicherort</h2><dl className="facts">
          <div><dt>Konto</dt><dd>{accountName(c)}</dd></div>
          {!local && c.folder_id && <div><dt>Ordner</dt><dd>Nextcloud {c.name}</dd></div>}
          {quota && <div><dt>Belegt</dt><dd>{bytes(quota.used)}{quota.limit ? ` von ${bytes(quota.limit)}` : ""}</dd></div>}</dl></section>
      </div>
    </div>}

    {tab === "google" && !local && <div className="columns">
      <section className="card"><h2><Icon name="drive" />Konto</h2>
        {c.refresh_token ? <p>Die Dateien liegen im Ordner „Nextcloud {c.name}“ von {c.google_account}. Den Ordner dort nicht löschen.</p>
          : <p>Melde dich mit dem Google-Konto des Kunden an. Die App sieht nur Dateien, die sie selbst anlegt.</p>}
        {client ? <p><a className={`button ${ready ? "quiet" : "primary"}`} href={`/api/google/start?id=${c.id}`}>{ready ? "Google neu verbinden" : "Mit Google verbinden"}</a></p>
          : <p className="note warn">Zuerst Client-ID und Client-Secret eintragen, danach mit Google verbinden.</p>}</section>
      <section className={`card ${client ? "" : "glow"}`}><h2><Icon name="key" />Google-Zugang{client && <small>Hinterlegt</small>}</h2><p>Gilt nur für diese Verbindung. Der Kunde kann ihn auch selbst in seinem Bereich eintragen.</p>
        <ActionForm action={saveClient} submit="Speichern" tone={client ? "quiet" : "primary"}><ClientFields id={c.id} clientId={c.client_id ?? ""} /></ActionForm>
        <details open={!client}><summary>So entstehen Client-ID und Secret</summary><GoogleGuide /></details></section></div>}

    {tab === "nextcloud" && <div className="columns">
      <div className="stack"><AdminTransfer c={c} t={t} admin={<AdminFields id={c.id} />} />
      {(!moving || mounted.length > 0) && <section className="card"><h2><Icon name="cloud" />Einbindung</h2>
        <dl className="facts">{c.folders.map((f) => <div key={f.path}><dt>{f.path === "/" ? "Alle Dateien" : f.path.slice(1)}</dt><dd>{f.mount_id ? <Badge tone="ok">Eingebunden</Badge> : <Badge tone="todo">Noch nicht</Badge>}</dd></div>)}</dl>
        {open.length > 0 && !moving && (ready ? <><p>Die App richtet den externen Speicher für {c.nextcloud_user} in Nextcloud ein. Dafür braucht es einmal einen Administrator.</p>
          <TimeoutHint c={c} />
          <ActionForm key="on" action={mountAction} submit={mounted.length ? "Übrige Ordner einbinden" : "Einbinden"} pending="Wird eingebunden …" confirmLabel="Trotzdem einbinden."><AdminFields id={c.id} /></ActionForm>
          <details><summary>Von Hand einbinden</summary><p>Nötig, wenn der Administrator einen zweiten Faktor benutzt. In Nextcloud unter Verwaltung, Externer Speicher für jeden Ordner einen Eintrag vom Typ WebDAV anlegen, verfügbar nur für {c.nextcloud_user}.</p>
            {open.map((f) => <dl key={f.path} className="copies"><Copy label="Ordnername" value={f.path} /><Copy label="URL" value={byHand(f).url} /></dl>)}
            <dl className="copies"><Copy label="Benutzername" value={b.user} /><Copy label="Passwort" value={b.password} secret /></dl></details></>
          : <p>Erst Google verbinden, dann lässt sich die Brücke in Nextcloud einbinden.</p>)}
        {mounted.length > 0 && <><p>Neue Dateien in eingebundenen Ordnern gehen direkt an die Brücke.</p>
          <details><summary>Einbindung entfernen</summary><p>Die Dateien bleiben bei Google, der Kunde sieht sie in Nextcloud aber nicht mehr.</p>
            <ActionForm key="off" action={unmountAction} submit="Einbindung entfernen" tone="danger"><AdminFields id={c.id} /></ActionForm></details></>}</section>}</div>
      <section className="card"><h2><Icon name="sliders" />Zeilen für config.php{config.checkedAt && <small>{config.set} von {config.total} gesetzt</small>}</h2><p>Diese Zeilen kommen in <code>config/config.php</code> und gelten für alle Benutzer dieser Nextcloud.</p>
        <h3>Große Dateien erlauben</h3><p>Ohne diese Zeile bricht Nextcloud ab, wenn eine Datei nach 30 Sekunden nicht ganz geladen ist.</p>
        <Lines lines={config.files} />
        <h3>Platz auf dem Webspace sparen</h3><p>Räumt Papierkorb und Versionen nach spätestens 7 Tagen auf und hält Vorschaubilder klein.</p>
        <Lines lines={config.space} />
        <details><summary>{config.checkedAt ? "Erneut prüfen" : "Prüfen, was schon gesetzt ist"}</summary>
          {config.checkedAt && <p>Zuletzt geprüft am {when(config.checkedAt)}.</p>}
          <p>Die App lässt Nextcloud dafür kurz einen Systembericht beim Administrator anlegen und löscht ihn gleich wieder. Das kann eine Minute dauern.</p>
          <ActionForm action={checkConfigAction} submit="Prüfen" pending="Wird geprüft …" tone="quiet"><AdminFields id={c.id} hint="Mit zweitem Faktor bitte ein App-Passwort benutzen." /></ActionForm></details></section></div>}

    {tab === "settings" && <div className="columns tall-right">
      <section className="card"><h2><Icon name="sliders" />Verbindung</h2><ActionForm action={saveConnection} submit="Speichern">{id}
        <label className="field">Name<input name="name" defaultValue={c.name} required /></label>
        <label className="field">Zwischenspeicher in GB<input name="cache" type="number" min={1} max={500} defaultValue={c.cache_gb} required /><small>Platz auf dem Brückenserver. Er sollte größer sein als die größte Datei des Kunden.</small></label></ActionForm></section>
      <section className="card"><h2><Icon name="folder" />Ordner in Nextcloud<small>{scopeName(c)}</small></h2>
        {t?.state === "switching" ? <p>Gerade wird umgeschaltet. Sobald das fertig ist, lassen sich die Ordner ändern.</p>
          : <><p>{t && moving ? "Eine laufende Übertragung beginnt nach dem Ändern mit der neuen Auswahl von vorn." : "Was in diesen Ordnern liegt, wird bei Google gespeichert. Du kannst die Auswahl jederzeit ändern."}</p>
            <FolderPicker id={c.id} current={c.folders.map((f) => ({ path: f.path, mounted: Boolean(f.mount_id) }))}><AdminFields id={c.id} /></FolderPicker></>}</section>
      <section className="card"><h2>Verbindung löschen</h2><p>Löscht nur die Verbindung. Die Dateien bei Google bleiben liegen.</p>
        <ActionForm action={remove} submit="Verbindung löschen" tone="danger">{id}</ActionForm></section></div>}
  </Shell>);
}
