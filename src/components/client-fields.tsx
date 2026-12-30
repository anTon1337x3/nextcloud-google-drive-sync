import { getTr } from "@/lib/lang";

export async function ClientFields({ id, clientId }: { id: string; clientId: string }) {
  const tr = await getTr();
  return (<><input type="hidden" name="id" value={id} />
    <label className="field">{tr("Client ID")}<input name="client_id" defaultValue={clientId} autoComplete="off" required /></label>
    <label className="field">{tr("Client secret")}<input name="client_secret" type="password" autoComplete="off" placeholder={clientId ? tr("Saved, enter again to change") : ""} required /></label></>);
}
