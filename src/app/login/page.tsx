import Link from "next/link";
import { redirect } from "next/navigation";
import { customerLogin, login } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Logo } from "@/components/icons";
import { currentUser } from "@/lib/auth";
import { getTr } from "@/lib/lang";
import { LanguageSwitch } from "@/components/language";

export default async function Login({ searchParams }: { searchParams: Promise<{ as?: string; als?: string }> }) {
  const user = await currentUser();
  if (user) redirect(user.role === "admin" ? "/" : "/portal");
  const q = await searchParams, admin = (q.as ?? q.als) === "admin", tr = await getTr(); // "als" is the older spelling
  return <main className="login"><section className="card glow"><h1><Logo />Nextcloud Google Drive Sync</h1>
    {admin ? <ActionForm key="admin" action={login} submit={tr("Sign in")}><label className="field">{tr("Administrator password")}<input type="password" name="password" autoComplete="current-password" required autoFocus /></label></ActionForm>
      : <ActionForm key="customer" action={customerLogin} submit={tr("Sign in")}><label className="field">{tr("Email address")}<input type="email" name="email" autoComplete="username" required autoFocus /></label>
        <label className="field">{tr("Password")}<input type="password" name="password" autoComplete="current-password" required /></label></ActionForm>}
    <p><Link href={admin ? "/login" : "/login?as=admin"}>{admin ? tr("Sign in as a customer") : tr("Sign in as administrator")}</Link></p></section><LanguageSwitch /></main>;
}
