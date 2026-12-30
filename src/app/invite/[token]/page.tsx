import type { Metadata } from "next";
import Link from "next/link";
import { accept } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Logo } from "@/components/icons";
import { findInvite, MIN_PASSWORD } from "@/lib/customers";
import { getTr } from "@/lib/lang";
import { LanguageSwitch } from "@/components/language";

export const metadata: Metadata = { referrer: "no-referrer" };

// Opening the page does not use the link up: mail scanners open links too
export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, c = findInvite(token), tr = await getTr();
  return <main className="login"><section className="card glow"><h1><Logo />Nextcloud Google Drive Sync</h1>
    {c ? <><p>{tr("Hello {name}, choose a password for your access. After that, sign in with {email}.", { name: c.name, email: c.email })}</p>
      <ActionForm action={accept} submit={tr("Save password")}><input type="hidden" name="token" value={token} /><input type="hidden" name="email" autoComplete="username" value={c.email} />
        <label className="field">{tr("Password")}<input type="password" name="password" autoComplete="new-password" minLength={MIN_PASSWORD} required autoFocus /><small>{tr("At least {min} characters.", { min: MIN_PASSWORD })}</small></label>
        <label className="field">{tr("Repeat password")}<input type="password" name="repeat" autoComplete="new-password" required /></label></ActionForm></>
      : <><h2>{tr("This link is no longer valid")}</h2><p>{tr("It has expired or was already used. Please ask for a new one.")}</p><p><Link className="button primary" href="/login">{tr("Go to sign-in")}</Link></p></>}
  </section><LanguageSwitch /></main>;
}
