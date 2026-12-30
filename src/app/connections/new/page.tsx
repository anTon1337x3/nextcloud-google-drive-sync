import Link from "next/link";
import { Icon } from "@/components/icons";
import { NewConnection } from "@/components/new-connection";
import { Shell } from "@/components/shell";
import { requireAdmin } from "@/lib/auth";
import { getTr } from "@/lib/lang";

export default async function New({ searchParams }: { searchParams: Promise<{ login?: string }> }) {
  await requireAdmin();
  const tr = await getTr();
  return (<Shell>
    <nav className="crumbs" aria-label={tr("Breadcrumbs")}><Link href="/">{tr("Connections")}</Link><Icon name="right" size={16} /><span>{tr("New")}</span></nav>
    <header className="head"><h1>{tr("Connect a Nextcloud")}</h1></header>
    {(await searchParams).login === "failed" ? <section className="card narrow"><p className="note bad">{tr("The login page of the Nextcloud could not be opened. Close this tab and click “Log in to Nextcloud” in the other one again.")}</p></section>
      : <section className="card narrow"><NewConnection allowLocal={process.env.ALLOW_LOCAL_STORAGE === "1"} /></section>}</Shell>);
}
