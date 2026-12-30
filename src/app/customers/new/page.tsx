import Link from "next/link";
import { addCustomer } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { CustomerFields } from "@/components/customer-fields";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { requireAdmin } from "@/lib/auth";
import { listConnections } from "@/lib/connections";

export default async function NewCustomer({ searchParams }: { searchParams: Promise<{ connection?: string }> }) {
  await requireAdmin();
  return (<Shell><nav className="crumbs" aria-label="Brotkrumen"><Link href="/customers">Kunden</Link><Icon name="right" size={16} /><span>Neu</span></nav>
    <header className="head"><h1>Kunden einladen</h1></header>
    <section className="card narrow"><ActionForm action={addCustomer} submit="Anlegen und einladen" pending="Wird eingeladen …">
      <CustomerFields connections={listConnections()} preselect={(await searchParams).connection} /></ActionForm></section></Shell>);
}
