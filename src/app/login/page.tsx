import Link from "next/link";
import { redirect } from "next/navigation";
import { customerLogin, login } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Logo } from "@/components/icons";
import { currentUser } from "@/lib/auth";

export default async function Login({ searchParams }: { searchParams: Promise<{ als?: string }> }) {
  const user = await currentUser();
  if (user) redirect(user.role === "admin" ? "/" : "/portal");
  const admin = (await searchParams).als === "admin";
  return <main className="login"><section className="card glow"><h1><Logo />Nextcloud Google Drive Sync</h1>
    {admin ? <ActionForm key="admin" action={login} submit="Anmelden"><label className="field">Administrator-Passwort<input type="password" name="password" autoComplete="current-password" required autoFocus /></label></ActionForm>
      : <ActionForm key="customer" action={customerLogin} submit="Anmelden"><label className="field">E-Mail-Adresse<input type="email" name="email" autoComplete="username" required autoFocus /></label>
        <label className="field">Passwort<input type="password" name="password" autoComplete="current-password" required /></label></ActionForm>}
    <p><Link href={admin ? "/login" : "/login?als=admin"}>{admin ? "Als Kunde anmelden" : "Als Administrator anmelden"}</Link></p></section></main>;
}
