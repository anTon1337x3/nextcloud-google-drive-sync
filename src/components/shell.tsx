import Link from "next/link";
import type { ReactNode } from "react";
import { logout } from "@/app/actions";
import { bridgeAlive, listConnections } from "@/lib/connections";
import { listCustomers } from "@/lib/customers";
import { Icon, Logo } from "./icons";
import { NavLink } from "./nav";
import { describe } from "./track";
import { getTr } from "@/lib/lang";
import { LanguageSwitch } from "./language";

export async function Shell({ children }: { children: ReactNode }) {
  const tr = await getTr(), all = listConnections(), alive = bridgeAlive();
  return (
    <div className="frame">
      <aside>
        <Link href="/" className="brand"><Logo />Nextcloud Google Drive Sync</Link>
        <Link href="/connections/new" className="button primary wide"><Icon name="plus" />{tr("Connect a Nextcloud")}</Link>
        <nav aria-label={tr("Main menu")}>
          <NavLink href="/"><Icon name="link" /><span>{tr("Connections")}</span><em>{all.length}</em></NavLink>
          <NavLink href="/customers"><Icon name="users" /><span>{tr("Customers")}</span><em>{listCustomers().length}</em></NavLink>
          <NavLink href="/settings/mail"><Icon name="mail" /><span>{tr("Email")}</span></NavLink>
        </nav>
        {all.length > 0 && <nav aria-label={tr("Go to a connection")} className="customers"><h2>{tr("Go to")}</h2>
          {all.map((c) => { const d = describe(c); return <NavLink key={c.id} href={`/connections/${c.id}`}><i className={`dot ${d.tone}`} /><span>{c.name}</span><span className="sr">{tr.show(d.label)}</span></NavLink>; })}</nav>}
        <div className="foot">
          <p><i className={`dot ${alive ? "ok" : "bad"}`} />{alive ? tr("Bridge running") : tr("Bridge stopped")}</p>
          <LanguageSwitch />
          <form action={logout}><button className="nav"><Icon name="out" /><span>{tr("Sign out")}</span></button></form>
        </div>
      </aside>
      <main>{children}</main>
    </div>);
}
