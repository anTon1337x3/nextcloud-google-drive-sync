import Link from "next/link";
import { LiveRefresh } from "@/components/client";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { accountName, Avatar, Badge, Bar, describe, quotaOf, scopeName } from "@/components/track";
import { requireAdmin } from "@/lib/auth";
import { bridgeAlive, listConnections } from "@/lib/connections";
import { bytes } from "@/lib/format";

export default async function Home() {
  await requireAdmin();
  const all = await Promise.all(listConnections().map(async (c) => ({ c, d: describe(c), quota: await quotaOf(c) })));
  const attention = all.filter((x) => x.d.tone === "bad" || x.d.tone === "todo").length;
  const sum = (f: (x: (typeof all)[number]) => number) => all.reduce((n, x) => n + f(x), 0);
  return (
    <Shell><LiveRefresh />
      <header className="head"><h1>Verbindungen</h1></header>
      {!bridgeAlive() && <p className="note bad" role="alert">Der Brückenprozess läuft nicht. Solange kommen die Nextclouds nicht an ihre Dateien. Starten: <code>npm run bridge</code></p>}
      {all.length ? <>
        <dl className="strip">
          <div><dt>Verbunden</dt><dd>{all.length} {all.length === 1 ? "Nextcloud" : "Nextclouds"}</dd></div>
          <div><dt>Zu erledigen</dt><dd>{attention ? <Badge tone="busy">{attention} offen</Badge> : "Nichts offen"}</dd></div>
          <div><dt>Unterwegs zu Google</dt><dd>{sum((x) => x.d.s?.pending ?? 0)} Dateien</dd></div>
          <div><dt>Zwischenspeicher</dt><dd>{bytes(sum((x) => x.d.s?.cache_bytes ?? 0))}</dd></div>
        </dl>
        <section className="card flush"><h2><Icon name="link" />Alle Verbindungen</h2><ul className="rows">{all.map(({ c, d, quota }) => (
          <li key={c.id} className={d.tone === "bad" ? "alert" : ""}><Link href={`/connections/${c.id}`}>
            <Avatar name={c.name} /><span className="who"><b>{c.name}</b><small>{new URL(c.nextcloud_url).host}, {c.nextcloud_user}, {scopeName(c)}</small></span>
            <span className="drive"><small>{accountName(c)}</small>{quota?.limit ? <span className="meter"><Bar value={quota.used / quota.limit * 100} label={`${bytes(quota.used)} von ${bytes(quota.limit)} belegt`} /><small>{bytes(quota.limit - quota.used)} frei</small></span> : null}</span>
            <Badge tone={d.tone}>{d.label}</Badge><Icon name="right" /></Link></li>))}</ul></section>
      </> : <section className="card glow hero"><h2>Noch keine Nextcloud verbunden</h2><p>Du brauchst ihre Adresse, den Benutzernamen des Kunden und ein Google-Konto.</p><p><Link className="button primary" href="/connections/new">Nextcloud verbinden</Link></p></section>}
    </Shell>);
}
