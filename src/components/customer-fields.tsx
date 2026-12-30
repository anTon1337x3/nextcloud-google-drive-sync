import type { Connection } from "@/lib/connections";
import type { Customer } from "@/lib/customers";
import { getTr } from "@/lib/lang";

/** Offers free connections and the customer's own, never those of someone else. */
export async function CustomerFields({ customer, connections, preselect }: { customer?: Customer; connections: Connection[]; preselect?: string }) {
  const tr = await getTr(), offered = connections.filter((c) => !c.customer_id || c.customer_id === customer?.id);
  return (<>{customer && <input type="hidden" name="customer" value={customer.id} />}
    <label className="field">Name<input name="name" defaultValue={customer?.name} placeholder={tr("Jane Example")} required /></label>
    <label className="field">{tr("Email address")}<input name="email" type="email" defaultValue={customer?.email} autoComplete="off" required /></label>
    <fieldset><legend>{tr("Connections of this customer")}</legend>{offered.length ? offered.map((c) => (
      <label key={c.id} className="check"><input type="checkbox" name="connections" value={c.id} defaultChecked={c.id === preselect || (customer && c.customer_id === customer.id)} />
        <span><b>{c.name}</b><br />{new URL(c.nextcloud_url).host}, {c.nextcloud_user}</span></label>)) : <p>{tr("No free connection. You can assign one later.")}</p>}</fieldset></>);
}
