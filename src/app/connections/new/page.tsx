import Link from "next/link";
import { Icon } from "@/components/icons";
import { NewConnection } from "@/components/new-connection";
import { Shell } from "@/components/shell";
import { requireAdmin } from "@/lib/auth";

export default async function New({ searchParams }: { searchParams: Promise<{ login?: string }> }) {
  await requireAdmin();
  return (<Shell>
    <nav className="crumbs" aria-label="Brotkrumen"><Link href="/">Verbindungen</Link><Icon name="right" size={16} /><span>Neu</span></nav>
    <header className="head"><h1>Nextcloud verbinden</h1></header>
    {(await searchParams).login === "failed" ? <section className="card narrow"><p className="note bad">Die Anmeldeseite der Nextcloud ließ sich nicht öffnen. Schließe diesen Tab und klicke im anderen noch einmal auf „Bei Nextcloud anmelden“.</p></section>
      : <section className="card narrow"><NewConnection allowLocal={process.env.ALLOW_LOCAL_STORAGE === "1"} /></section>}</Shell>);
}
