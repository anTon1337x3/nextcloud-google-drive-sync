import Link from "next/link";
import { notFound } from "next/navigation";
import { linkInvite, mailInvite, removeCustomer, saveCustomer, toggleCustomer } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { CustomerFields } from "@/components/customer-fields";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { Avatar, Badge } from "@/components/track";
import { requireAdmin } from "@/lib/auth";
import { listConnections } from "@/lib/connections";
import { customerState, getCustomer } from "@/lib/customers";
import { getTr } from "@/lib/lang";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const tr = await getTr();
  const c = getCustomer((await params).id);
  if (!c) notFound();
  const s = customerState(c), id = <input type="hidden" name="customer" value={c.id} />;
  return (<Shell><nav className="crumbs" aria-label={tr("Breadcrumbs")}><Link href="/customers">{tr("Customers")}</Link><Icon name="right" size={16} /><span>{c.name}</span></nav>
    <header className="head"><Avatar name={c.name} large /><div><h1>{c.name} <Badge tone={s.tone}>{tr.show(s.label)}</Badge></h1>
      <p>{c.last_login ? tr("Last signed in on {date}", { date: tr.when(c.last_login) }) : tr("Never signed in")}</p></div></header>
    <div className="columns">
      <section className="card"><h2><Icon name="users" />{tr("Details and connections")}</h2><ActionForm action={saveCustomer} submit={tr("Save")}><CustomerFields customer={c} connections={listConnections()} /></ActionForm></section>
      <div className="stack">
        {!c.blocked && <section className="card"><h2><Icon name="mail" />{c.password_hash ? tr("New password") : tr("Invitation")}</h2>
          <p>{c.password_hash ? tr("If the customer forgot the password, send a new link. The old password works until they choose a new one.") : tr("The customer has not chosen a password yet. A new invitation replaces the old one.")}</p>
          <ActionForm action={mailInvite} submit={c.password_hash ? tr("Send link by email") : tr("Send invitation again")} pending={tr("Sending …")} tone="quiet">{id}</ActionForm>
          <ActionForm action={linkInvite} submit={tr("Create a link to pass on")} tone="quiet">{id}</ActionForm></section>}
        <section className="card"><h2>{tr("Access")}</h2><p>{c.blocked ? tr("The customer cannot sign in. Their Nextcloud keeps running.") : tr("Blocking signs the customer out immediately. Their Nextcloud keeps running.")}</p>
          <ActionForm key={c.blocked} action={toggleCustomer} submit={c.blocked ? tr("Unblock") : tr("Block access")} tone="quiet">{id}</ActionForm>
          <details><summary>{tr("Delete customer")}</summary><p>{tr("Only deletes the access. Connections and files stay.")}</p><ActionForm action={removeCustomer} submit={tr("Delete customer")} tone="danger">{id}</ActionForm></details></section>
      </div>
    </div></Shell>);
}
