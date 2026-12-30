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
import { bytes } from "@/lib/format";
import { getTransfer } from "@/lib/transfers";

export default async function Portal() {
  const customer = await requireCustomer();
  const all = await Promise.all(connectionsOf(customer.id).map(async (c) => ({ c, d: describe(c), quota: await quotaOf(c) })));
  const raw = (await cookies()).get("google_error")?.value;
  return (<div className="portal"><LiveRefresh />
    <header><span className="brand"><Logo />Nextcloud Google Drive Sync</span><form action={logout}><button className="button quiet"><Icon name="out" size={18} />Abmelden</button></form></header>
    <main><header className="head"><div><h1>Guten Tag, {customer.name}</h1><p>Hier sehen Sie, wo die Dateien Ihrer Nextcloud gespeichert werden.</p></div></header>
      {raw && <p className="note bad" role="alert">{decodeURIComponent(raw)}</p>}
      {all.length === 0 && <section className="card"><h2>Noch keine Nextcloud zugeordnet</h2><p>Sobald Ihre Nextcloud eingerichtet ist, erscheint sie hier.</p></section>}
      {all.map(({ c, d, quota }) => { const t = getTransfer(c.id), ready = storageReady(c), client = c.storage === "gdrive" ? googleClient(c) : null;
        const own = <><GoogleGuide /><ActionForm action={saveOwnClient} submit="Speichern" tone={client ? "quiet" : "primary"}><ClientFields id={c.id} clientId={c.client_id ?? ""} /></ActionForm></>;
        const expired = d.tone === "bad" && /Google/.test(d.detail); return (
        <article key={c.id} className="stack"><section className="card"><h2><Icon name="cloud" />{c.name} <Badge tone={d.tone}>{d.label}</Badge></h2><Flow c={c} />
          {d.tone === "bad" && <p className="note bad">{d.detail}</p>}</section>
          {!ready ? <section className="card glow"><h2>Verbinden Sie Ihr Google-Konto</h2><p>Ihre Nextcloud speichert neue Dateien danach in Ihrem Google Drive. Die App sieht dort nur Dateien, die sie selbst angelegt hat, nicht Ihre übrigen.</p>
              {client ? <p><a className="button primary" href={`/api/google/start?id=${c.id}`}>Mit Google verbinden</a></p> : <p>Dafür brauchen Sie einmalig eine Client-ID und ein Client-Secret von Google. Die Anleitung steht darunter.</p>}</section>
          : <section className="card"><h2><Icon name="drive" />Speicher</h2>{c.storage === "local" ? <p>Diese Verbindung benutzt einen Testordner statt Google Drive.</p> : <><dl className="facts"><div><dt>Google-Konto</dt><dd>{c.google_account}</dd></div><div><dt>Ordner</dt><dd>Nextcloud {c.name}</dd></div>
              {quota && <div><dt>Belegt</dt><dd>{bytes(quota.used)}{quota.limit ? ` von ${bytes(quota.limit)}` : ""}</dd></div>}</dl>
              {quota?.limit ? <Bar value={quota.used / quota.limit * 100} label="Belegter Speicher bei Google" /> : null}
              <p>Bitte löschen Sie den Ordner in Google Drive nicht. Darin liegen die Dateien Ihrer Nextcloud.</p>
              {client && <p><a className={`button ${expired ? "primary" : "quiet"}`} href={`/api/google/start?id=${c.id}`}>Google neu verbinden</a></p>}</>}</section>}
          {t && <CustomerTransfer c={c} t={t} />}
          {c.storage === "gdrive" && <section className="card">{client || ready ? <details className="plain"><summary>Client-ID und Secret ändern</summary>{own}</details> : <><h2><Icon name="key" />Client-ID und Secret erstellen</h2>{own}</>}</section>}
          {ready && <p><a className="button primary" href={c.nextcloud_url} target="_blank" rel="noreferrer"><Icon name="cloud" />Nextcloud öffnen</a></p>}
        </article>); })}
    </main></div>);
}
