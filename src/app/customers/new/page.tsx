import Link from "next/link";
import { addCustomer } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { CustomerFields } from "@/components/customer-fields";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { requireAdmin } from "@/lib/auth";
import { listConnections } from "@/lib/connections";
import { getTr } from "@/lib/lang";

export default async function NewCustomer({ searchParams }: { searchParams: Promise<{ connection?: string }> }) {
  await requireAdmin();
  const tr = await getTr();
  return (<Shell><nav className="crumbs" aria-label={tr("Breadcrumbs")}><Link href="/customers">{tr("Customers")}</Link><Icon name="right" size={16} /><span>{tr("New")}</span></nav>
    <header className="head"><h1>{tr("Invite customer")}</h1></header>
    <section className="card narrow"><ActionForm action={addCustomer} submit={tr("Create and invite")} pending={tr("Inviting …")}>
      <CustomerFields connections={listConnections()} preselect={(await searchParams).connection} /></ActionForm></section></Shell>);
}
