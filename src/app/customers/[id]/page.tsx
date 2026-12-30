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
import { when } from "@/lib/format";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const c = getCustomer((await params).id);
  if (!c) notFound();
  const s = customerState(c), id = <input type="hidden" name="customer" value={c.id} />;
  return (<Shell><nav className="crumbs" aria-label="Brotkrumen"><Link href="/customers">Kunden</Link><Icon name="right" size={16} /><span>{c.name}</span></nav>
    <header className="head"><Avatar name={c.name} large /><div><h1>{c.name} <Badge tone={s.tone}>{s.label}</Badge></h1>
      <p>{c.last_login ? `Zuletzt angemeldet am ${when(c.last_login)}` : "Noch nie angemeldet"}</p></div></header>
    <div className="columns">
      <section className="card"><h2><Icon name="users" />Daten und Verbindungen</h2><ActionForm action={saveCustomer} submit="Speichern"><CustomerFields customer={c} connections={listConnections()} /></ActionForm></section>
      <div className="stack">
        {!c.blocked && <section className="card"><h2><Icon name="mail" />{c.password_hash ? "Neues Passwort" : "Einladung"}</h2>
          <p>{c.password_hash ? "Hat der Kunde sein Passwort vergessen, schick ihm einen neuen Link. Das alte gilt, bis er ein neues vergibt." : "Der Kunde hat noch kein Passwort vergeben. Eine neue Einladung macht die alte ungültig."}</p>
          <ActionForm action={mailInvite} submit={c.password_hash ? "Link per E-Mail senden" : "Einladung erneut senden"} pending="Wird gesendet …" tone="quiet">{id}</ActionForm>
          <ActionForm action={linkInvite} submit="Link zum Weitergeben erstellen" tone="quiet">{id}</ActionForm></section>}
        <section className="card"><h2>Zugang</h2><p>{c.blocked ? "Der Kunde kann sich nicht anmelden. Seine Nextcloud läuft weiter." : "Sperren meldet den Kunden sofort ab. Seine Nextcloud läuft weiter."}</p>
          <ActionForm key={c.blocked} action={toggleCustomer} submit={c.blocked ? "Entsperren" : "Zugang sperren"} tone="quiet">{id}</ActionForm>
          <details><summary>Kunden löschen</summary><p>Löscht nur den Zugang. Verbindungen und Dateien bleiben bestehen.</p><ActionForm action={removeCustomer} submit="Kunden löschen" tone="danger">{id}</ActionForm></details></section>
      </div>
    </div></Shell>);
}
