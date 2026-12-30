import { saveMail, testMail } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { Badge } from "@/components/track";
import { requireAdmin } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { mailReady } from "@/lib/mail";

export default async function Mail() {
  await requireAdmin();
  const ready = mailReady();
  return (<Shell><header className="head"><div><h1>E-Mail-Versand {ready ? <Badge tone="ok">Eingerichtet</Badge> : <Badge tone="busy">Fehlt noch</Badge>}</h1><p>Über dieses Postfach verschickt die App Einladungen.</p></div></header>
    <div className="columns"><section className="card"><h2><Icon name="mail" />Postausgangsserver</h2><ActionForm action={saveMail} submit="Speichern">
      <label className="field">Server<input name="host" defaultValue={getSetting("smtp_host")} placeholder="mail.example.com" required /></label>
      <label className="field">Port<input name="port" type="number" min={1} max={65535} defaultValue={getSetting("smtp_port") || 587} required /><small>587 mit STARTTLS oder 465 mit TLS. Unverschlüsselt wird nicht gesendet.</small></label>
      <label className="field">Absender<input name="from" defaultValue={getSetting("smtp_from")} placeholder="Nextcloud Google Drive Sync <bridge@example.com>" required /></label>
      <label className="field">Benutzer<input name="user" defaultValue={getSetting("smtp_user")} autoComplete="off" /><small>Leer lassen, wenn das Relay diesen Server an seiner IP erkennt.</small></label>
      <label className="field">Passwort<input name="password" type="password" autoComplete="new-password" placeholder={getSetting("smtp_password") ? "Gespeichert, zum Ändern neu eintragen" : ""} /></label></ActionForm></section>
      <section className="card"><h2>Versand testen</h2>{ready ? <ActionForm action={testMail} submit="Testnachricht senden" pending="Wird gesendet …" tone="quiet"><label className="field">Empfänger<input name="to" type="email" required /></label></ActionForm> : <p>Erst den Server speichern, dann kannst du eine Testnachricht senden.</p>}</section></div></Shell>);
}
