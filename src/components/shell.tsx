import Link from "next/link";
import type { ReactNode } from "react";
import { logout } from "@/app/actions";
import { bridgeAlive, listConnections } from "@/lib/connections";
import { listCustomers } from "@/lib/customers";
import { Icon, Logo } from "./icons";
import { NavLink } from "./nav";
import { describe } from "./track";

export function Shell({ children }: { children: ReactNode }) {
  const all = listConnections(), alive = bridgeAlive();
  return (
    <div className="frame">
      <aside>
        <Link href="/" className="brand"><Logo />Nextcloud Google Drive Sync</Link>
        <Link href="/connections/new" className="button primary wide"><Icon name="plus" />Nextcloud verbinden</Link>
        <nav aria-label="Hauptmenü">
          <NavLink href="/"><Icon name="link" /><span>Verbindungen</span><em>{all.length}</em></NavLink>
          <NavLink href="/customers"><Icon name="users" /><span>Kunden</span><em>{listCustomers().length}</em></NavLink>
          <NavLink href="/settings/mail"><Icon name="mail" /><span>E-Mail-Versand</span></NavLink>
        </nav>
        {all.length > 0 && <nav aria-label="Direkt zur Verbindung" className="customers"><h2>Direkt zu</h2>
          {all.map((c) => { const d = describe(c); return <NavLink key={c.id} href={`/connections/${c.id}`}><i className={`dot ${d.tone}`} /><span>{c.name}</span><span className="sr">{d.label}</span></NavLink>; })}</nav>}
        <div className="foot">
          <p><i className={`dot ${alive ? "ok" : "bad"}`} />{alive ? "Brücke läuft" : "Brücke steht"}</p>
          <form action={logout}><button className="nav"><Icon name="out" /><span>Abmelden</span></button></form>
        </div>
      </aside>
      <main>{children}</main>
    </div>);
}
