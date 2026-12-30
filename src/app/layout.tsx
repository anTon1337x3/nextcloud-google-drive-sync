import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { LanguageProvider } from "@/components/language";
import { getLang, getTr } from "@/lib/lang";

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Nextcloud Google Drive Sync", description: (await getTr())("Nextcloud with Google Drive as storage"), robots: { index: false } };
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return <html lang={lang}><body><LanguageProvider lang={lang}>{children}</LanguageProvider></body></html>;
}
