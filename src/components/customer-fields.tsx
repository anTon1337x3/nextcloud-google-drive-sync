import type { Connection } from "@/lib/connections";
import type { Customer } from "@/lib/customers";

/** Offers free connections and the customer's own, never those of someone else. */
export function CustomerFields({ customer, connections, preselect }: { customer?: Customer; connections: Connection[]; preselect?: string }) {
  const offered = connections.filter((c) => !c.customer_id || c.customer_id === customer?.id);
  return (<>{customer && <input type="hidden" name="customer" value={customer.id} />}
    <label className="field">Name<input name="name" defaultValue={customer?.name} placeholder="Vera Beispiel" required /></label>
    <label className="field">E-Mail-Adresse<input name="email" type="email" defaultValue={customer?.email} autoComplete="off" required /></label>
    <fieldset><legend>Verbindungen dieses Kunden</legend>{offered.length ? offered.map((c) => (
      <label key={c.id} className="check"><input type="checkbox" name="connections" value={c.id} defaultChecked={c.id === preselect || (customer && c.customer_id === customer.id)} />
        <span><b>{c.name}</b><br />{new URL(c.nextcloud_url).host}, {c.nextcloud_user}</span></label>)) : <p>Keine freie Verbindung. Du kannst sie später zuordnen.</p>}</fieldset></>);
}
