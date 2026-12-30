import Link from "next/link";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { Avatar, Badge } from "@/components/track";
import { requireAdmin } from "@/lib/auth";
import { listConnections } from "@/lib/connections";
import { customerState, listCustomers } from "@/lib/customers";
import { mailReady } from "@/lib/mail";
import { getTr } from "@/lib/lang";

export default async function Customers() {
  await requireAdmin();
  const tr = await getTr();
  const all = listCustomers(), connections = listConnections();
  return (<Shell>
    <header className="head"><div><h1>{tr("Customers")}</h1><p>{tr("Customers only see their own connections and connect Google themselves.")}</p></div>
      <div className="tools"><Link className="button primary" href="/customers/new"><Icon name="plus" />{tr("Invite customer")}</Link></div></header>
    {!mailReady() && <p className="note warn">{tr("Email is not set up yet. Until then you get invitations as a link to pass on.")} <Link href="/settings/mail">{tr("Set up email")}</Link></p>}
    {all.length ? <section className="card flush"><h2><Icon name="users" />{tr("All customers")}</h2><ul className="rows people">{all.map((c) => {
      const own = connections.filter((x) => x.customer_id === c.id), s = customerState(c);
      return <li key={c.id}><Link href={`/customers/${c.id}`}><Avatar name={c.name} /><span className="who"><b>{c.name}</b><small>{c.email}</small></span>
        <span className="drive"><small>{own.length ? own.map((x) => x.name).join(", ") : tr("No connection")}</small></span><Badge tone={s.tone}>{tr.show(s.label)}</Badge><Icon name="right" /></Link></li>; })}</ul></section>
      : <section className="card glow hero"><h2>{tr("No customers yet")}</h2><p>{tr("Invite a customer by email address. They choose their own password.")}</p></section>}
  </Shell>);
}
