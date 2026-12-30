import type { ReactNode } from "react";
import { redirectUri } from "@/lib/google";
import { Copy } from "./client";

const CONSOLE = "https://console.cloud.google.com";
const Ext = ({ to, children }: { to: string; children: ReactNode }) => <a href={CONSOLE + to} target="_blank" rel="noreferrer">{children}</a>;

/** How to get a client ID and secret. Worded neutrally: administrators and customers both read it. */
export function GoogleGuide() {
  return (
    <ol className="guide">
      <li><b>Projekt anlegen</b><p>In der <Ext to="/projectcreate">Google Cloud Console</Ext> ein neues Projekt anlegen, zum Beispiel „Nextcloud“. Bitte kein vorhandenes Projekt nehmen, denn die Freigabe gilt immer für das ganze Projekt.</p></li>
      <li><b>Google Drive API aktivieren</b><p>Die <Ext to="/apis/library/drive.googleapis.com">Google Drive API</Ext> öffnen, oben das neue Projekt auswählen und auf „Aktivieren“ klicken.</p></li>
      <li><b>App registrieren</b><p>In der <Ext to="/auth/overview">Google Auth Platform</Ext> die Einrichtung starten. App-Name und eine Support-E-Mail eintragen, als Zielgruppe „Extern“ wählen.</p></li>
      <li><b>App veröffentlichen</b><p>Unter <Ext to="/auth/audience">Zielgruppe</Ext> auf „App veröffentlichen“ klicken. Eine Prüfung durch Google ist dafür nicht nötig. Falls es nicht geht: dort das eigene Google-Konto als Testnutzer eintragen. Dann läuft die Freigabe aber alle 7 Tage ab.</p></li>
      <li><b>Client erstellen</b><p>Unter <Ext to="/auth/clients">Clients</Ext> einen Client vom Typ „Webanwendung“ erstellen. Bei „Autorisierte Weiterleitungs-URIs“ genau diese Adresse eintragen, die JavaScript-Quellen leer lassen:</p>
        <dl className="copies"><Copy label="Weiterleitungs-URI" value={redirectUri()} /></dl></li>
      <li><b>Client-ID und Secret kopieren</b><p>Google zeigt das Secret nur dieses eine Mal. Beide Werte direkt hier eintragen und speichern. Es kann ein paar Minuten dauern, bis Google den neuen Client annimmt.</p></li>
    </ol>);
}
