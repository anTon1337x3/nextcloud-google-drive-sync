import Link from "next/link";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { Avatar, Badge } from "@/components/track";
import { requireAdmin } from "@/lib/auth";
import { listConnections } from "@/lib/connections";
import { customerState, listCustomers } from "@/lib/customers";
import { mailReady } from "@/lib/mail";

export default async function Customers() {
  await requireAdmin();
  const all = listCustomers(), connections = listConnections();
  return (<Shell>
    <header className="head"><div><h1>Kunden</h1><p>Kunden sehen nur ihre eigenen Verbindungen und verbinden Google selbst.</p></div>
      <div className="tools"><Link className="button primary" href="/customers/new"><Icon name="plus" />Kunden einladen</Link></div></header>
    {!mailReady() && <p className="note warn">Der E-Mail-Versand ist noch nicht eingerichtet. Bis dahin bekommst du Einladungen als Link zum Weitergeben. <Link href="/settings/mail">E-Mail-Versand einrichten</Link></p>}
    {all.length ? <section className="card flush"><h2><Icon name="users" />Alle Kunden</h2><ul className="rows people">{all.map((c) => {
      const own = connections.filter((x) => x.customer_id === c.id), s = customerState(c);
      return <li key={c.id}><Link href={`/customers/${c.id}`}><Avatar name={c.name} /><span className="who"><b>{c.name}</b><small>{c.email}</small></span>
        <span className="drive"><small>{own.length ? own.map((x) => x.name).join(", ") : "Keine Verbindung"}</small></span><Badge tone={s.tone}>{s.label}</Badge><Icon name="right" /></Link></li>; })}</ul></section>
      : <section className="card glow hero"><h2>Noch keine Kunden</h2><p>Lade einen Kunden mit seiner E-Mail-Adresse ein. Er vergibt sein Passwort selbst.</p></section>}
  </Shell>);
}
