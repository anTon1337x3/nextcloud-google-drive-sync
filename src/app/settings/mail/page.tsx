import { saveMail, testMail } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { Badge } from "@/components/track";
import { requireAdmin } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { mailReady } from "@/lib/mail";
import { getTr } from "@/lib/lang";

export default async function Mail() {
  await requireAdmin();
  const ready = mailReady(), tr = await getTr();
  return (<Shell><header className="head"><div><h1>{tr("Email")} {ready ? <Badge tone="ok">{tr("Set up")}</Badge> : <Badge tone="busy">{tr("Missing")}</Badge>}</h1><p>{tr("The app sends invitations through this mailbox.")}</p></div></header>
    <div className="columns"><section className="card"><h2><Icon name="mail" />{tr("Outgoing mail server")}</h2><ActionForm action={saveMail} submit={tr("Save")}>
      <label className="field">Server<input name="host" defaultValue={getSetting("smtp_host")} placeholder="mail.example.com" required /></label>
      <label className="field">Port<input name="port" type="number" min={1} max={65535} defaultValue={getSetting("smtp_port") || 587} required /><small>{tr("587 with STARTTLS or 465 with TLS. Nothing is sent unencrypted.")}</small></label>
      <label className="field">{tr("Sender")}<input name="from" defaultValue={getSetting("smtp_from")} placeholder="Nextcloud Google Drive Sync <bridge@example.com>" required /></label>
      <label className="field">{tr("User")}<input name="user" defaultValue={getSetting("smtp_user")} autoComplete="off" /><small>{tr("Leave empty if the relay recognises this server by its IP.")}</small></label>
      <label className="field">{tr("Password")}<input name="password" type="password" autoComplete="new-password" placeholder={getSetting("smtp_password") ? tr("Saved, enter again to change") : ""} /></label></ActionForm></section>
      <section className="card"><h2>{tr("Test sending")}</h2>{ready ? <ActionForm action={testMail} submit={tr("Send test message")} pending={tr("Sending …")} tone="quiet"><label className="field">{tr("Recipient")}<input name="to" type="email" required /></label></ActionForm> : <p>{tr("Save the server first, then you can send a test message.")}</p>}</section></div></Shell>);
}
