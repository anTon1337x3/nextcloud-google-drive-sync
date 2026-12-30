export function ClientFields({ id, clientId }: { id: string; clientId: string }) {
  return (<><input type="hidden" name="id" value={id} />
    <label className="field">Client-ID<input name="client_id" defaultValue={clientId} autoComplete="off" required /></label>
    <label className="field">Client-Secret<input name="client_secret" type="password" autoComplete="off" placeholder={clientId ? "Gespeichert, zum Ändern neu eintragen" : ""} required /></label></>);
}
