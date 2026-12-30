import Link from "next/link";
import { LiveRefresh } from "@/components/client";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { accountName, Avatar, Badge, Bar, describe, fileCount, quotaOf, scopeName } from "@/components/track";
import { requireAdmin } from "@/lib/auth";
import { bridgeAlive, listConnections } from "@/lib/connections";
import { getTr } from "@/lib/lang";
import { Rich } from "@/components/rich";

export default async function Home() {
  await requireAdmin();
  const tr = await getTr();
  const all = await Promise.all(listConnections().map(async (c) => ({ c, d: describe(c), quota: await quotaOf(c) })));
  const attention = all.filter((x) => x.d.tone === "bad" || x.d.tone === "todo").length;
  const sum = (f: (x: (typeof all)[number]) => number) => all.reduce((n, x) => n + f(x), 0);
  return (
    <Shell><LiveRefresh />
      <header className="head"><h1>{tr("Connections")}</h1></header>
      {!bridgeAlive() && <p className="note bad" role="alert"><Rich text={tr("The bridge process is not running. Until it does, the Nextclouds cannot reach their files. Start it with <code>npm run bridge</code>")} /></p>}
      {all.length ? <>
        <dl className="strip">
          <div><dt>{tr("Connected")}</dt><dd>{all.length === 1 ? "1 Nextcloud" : tr("{count} Nextclouds", { count: all.length })}</dd></div>
          <div><dt>{tr("To do")}</dt><dd>{attention ? <Badge tone="busy">{tr("{count} open", { count: attention })}</Badge> : tr("Nothing open")}</dd></div>
          <div><dt>{tr("On the way to Google")}</dt><dd>{tr.show(fileCount(sum((x) => x.d.s?.pending ?? 0)))}</dd></div>
          <div><dt>{tr("Cache")}</dt><dd>{tr.bytes(sum((x) => x.d.s?.cache_bytes ?? 0))}</dd></div>
        </dl>
        <section className="card flush"><h2><Icon name="link" />{tr("All connections")}</h2><ul className="rows">{all.map(({ c, d, quota }) => (
          <li key={c.id} className={d.tone === "bad" ? "alert" : ""}><Link href={`/connections/${c.id}`}>
            <Avatar name={c.name} /><span className="who"><b>{c.name}</b><small>{new URL(c.nextcloud_url).host}, {c.nextcloud_user}, {tr.show(scopeName(c))}</small></span>
            <span className="drive"><small>{tr.show(accountName(c))}</small>{quota?.limit ? <span className="meter"><Bar value={quota.used / quota.limit * 100} label={tr("{used} of {total} used", { used: { bytes: quota.used }, total: { bytes: quota.limit } })} /><small>{tr("{size} free", { size: { bytes: quota.limit - quota.used } })}</small></span> : null}</span>
            <Badge tone={d.tone}>{tr.show(d.label)}</Badge><Icon name="right" /></Link></li>))}</ul></section>
      </> : <section className="card glow hero"><h2>{tr("No Nextcloud connected yet")}</h2><p>{tr("You need its address, the user name of the customer and a Google account.")}</p><p><Link className="button primary" href="/connections/new">{tr("Connect a Nextcloud")}</Link></p></section>}
    </Shell>);
}
