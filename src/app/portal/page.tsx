import { cookies } from "next/headers";
import { logout, saveOwnClient } from "@/app/actions";
import { ActionForm, LiveRefresh } from "@/components/client";
import { ClientFields } from "@/components/client-fields";
import { GoogleGuide } from "@/components/google-guide";
import { Icon, Logo } from "@/components/icons";
import { CustomerTransfer } from "@/components/transfer";
import { Badge, Bar, describe, Flow, quotaOf } from "@/components/track";
import { requireCustomer } from "@/lib/auth";
import { connectionsOf, googleClient, storageReady } from "@/lib/connections";
import { getTr } from "@/lib/lang";
import { LanguageSwitch } from "@/components/language";
import { getTransfer } from "@/lib/transfers";

export default async function Portal() {
  const customer = await requireCustomer(), tr = await getTr();
  const all = await Promise.all(connectionsOf(customer.id).map(async (c) => ({ c, d: describe(c), quota: await quotaOf(c) })));
  const raw = (await cookies()).get("google_error")?.value;
  return (<div className="portal"><LiveRefresh />
    <header><span className="brand"><Logo />Nextcloud Google Drive Sync</span><div className="tools"><LanguageSwitch /><form action={logout}><button className="button quiet"><Icon name="out" size={18} />{tr("Sign out")}</button></form></div></header>
    <main><header className="head"><div><h1>{tr("Hello, {name}", { name: customer.name })}</h1><p>{tr("Here you can see where the files of your Nextcloud are stored.")}</p></div></header>
      {raw && <p className="note bad" role="alert">{tr.stored(decodeURIComponent(raw))}</p>}
      {all.length === 0 && <section className="card"><h2>{tr("No Nextcloud assigned yet")}</h2><p>{tr("Your Nextcloud appears here as soon as it is set up.")}</p></section>}
      {all.map(({ c, d, quota }) => { const t = getTransfer(c.id), ready = storageReady(c), client = c.storage === "gdrive" ? googleClient(c) : null;
        const own = <><GoogleGuide /><ActionForm action={saveOwnClient} submit={tr("Save")} tone={client ? "quiet" : "primary"}><ClientFields id={c.id} clientId={c.client_id ?? ""} /></ActionForm></>;
        const expired = d.tone === "bad" && /Google/.test(tr.show(d.detail)); return (
        <article key={c.id} className="stack"><section className="card"><h2><Icon name="cloud" />{c.name} <Badge tone={d.tone}>{tr.show(d.label)}</Badge></h2><Flow c={c} />
          {d.tone === "bad" && <p className="note bad">{tr.show(d.detail)}</p>}</section>
          {!ready ? <section className="card glow"><h2>{tr("Connect your Google account")}</h2><p>{tr("Your Nextcloud then stores new files in your Google Drive. The app only sees files it created there itself, none of your others.")}</p>
              {client ? <p><a className="button primary" href={`/api/google/start?id=${c.id}`}>{tr("Connect Google")}</a></p> : <p>{tr("This needs a client ID and a client secret from Google once. The instructions are below.")}</p>}</section>
          : <section className="card"><h2><Icon name="drive" />{tr("Storage")}</h2>{c.storage === "local" ? <p>{tr("This connection uses a test folder instead of Google Drive.")}</p> : <><dl className="facts"><div><dt>{tr("Google account")}</dt><dd>{c.google_account}</dd></div><div><dt>{tr("Folder")}</dt><dd>Nextcloud {c.name}</dd></div>
              {quota && <div><dt>{tr("Used")}</dt><dd>{quota.limit ? tr("{used} of {total}", { used: { bytes: quota.used }, total: { bytes: quota.limit } }) : tr.bytes(quota.used)}</dd></div>}</dl>
              {quota?.limit ? <Bar value={quota.used / quota.limit * 100} label={tr("Used storage at Google")} /> : null}
              <p>{tr("Please do not delete the folder in Google Drive. It holds the files of your Nextcloud.")}</p>
              {client && <p><a className={`button ${expired ? "primary" : "quiet"}`} href={`/api/google/start?id=${c.id}`}>{tr("Reconnect Google")}</a></p>}</>}</section>}
          {t && <CustomerTransfer c={c} t={t} />}
          {c.storage === "gdrive" && <section className="card">{client || ready ? <details className="plain"><summary>{tr("Change client ID and secret")}</summary>{own}</details> : <><h2><Icon name="key" />{tr("Create client ID and secret")}</h2>{own}</>}</section>}
          {ready && <p><a className="button primary" href={c.nextcloud_url} target="_blank" rel="noreferrer"><Icon name="cloud" />{tr("Open Nextcloud")}</a></p>}
        </article>); })}
    </main></div>);
}
