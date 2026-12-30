import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";

export const metadata: Metadata = { title: "Nextcloud Google Drive Sync", description: "Nextcloud mit Google Drive als Speicher", robots: { index: false } };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="de"><body>{children}</body></html>;
}
