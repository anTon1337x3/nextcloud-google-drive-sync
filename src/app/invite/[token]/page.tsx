import type { Metadata } from "next";
import Link from "next/link";
import { accept } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Logo } from "@/components/icons";
import { findInvite, MIN_PASSWORD } from "@/lib/customers";

export const metadata: Metadata = { referrer: "no-referrer" };

// Opening the page does not use the link up: mail scanners open links too
export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, c = findInvite(token);
  return <main className="login"><section className="card glow"><h1><Logo />Nextcloud Google Drive Sync</h1>
    {c ? <><p>Guten Tag {c.name}, vergeben Sie ein Passwort für Ihren Zugang. Danach melden Sie sich mit {c.email} an.</p>
      <ActionForm action={accept} submit="Passwort speichern"><input type="hidden" name="token" value={token} /><input type="hidden" name="email" autoComplete="username" value={c.email} />
        <label className="field">Passwort<input type="password" name="password" autoComplete="new-password" minLength={MIN_PASSWORD} required autoFocus /><small>Mindestens {MIN_PASSWORD} Zeichen.</small></label>
        <label className="field">Passwort wiederholen<input type="password" name="repeat" autoComplete="new-password" required /></label></ActionForm></>
      : <><h2>Dieser Link gilt nicht mehr</h2><p>Er ist abgelaufen oder wurde schon benutzt. Bitte lassen Sie sich einen neuen schicken.</p><p><Link className="button primary" href="/login">Zur Anmeldung</Link></p></>}
  </section></main>;
}
