import { redirectUri } from "@/lib/google";
import { Copy } from "./client";
import { getTr } from "@/lib/lang";
import { Rich } from "./rich";

const CONSOLE = "https://console.cloud.google.com";
const Step = ({ text, to }: { text: string; to: string }) => <p><Rich text={text} tags={{ a: (x) => <a href={CONSOLE + to} target="_blank" rel="noreferrer">{x}</a> }} /></p>;

/** How to get a client ID and secret. Worded neutrally: administrators and customers both read it. */
export async function GoogleGuide() {
  const tr = await getTr();
  return (
    <ol className="guide">
      <li><b>{tr("Create a project")}</b><Step to="/projectcreate" text={tr("Create a new project in the <a>Google Cloud Console</a>, for example “Nextcloud”. Please do not use an existing project, because the consent always covers the whole project.")} /></li>
      <li><b>{tr("Enable the Google Drive API")}</b><Step to="/apis/library/drive.googleapis.com" text={tr("Open the <a>Google Drive API</a>, select the new project at the top and click “Enable”.")} /></li>
      <li><b>{tr("Register the app")}</b><Step to="/auth/overview" text={tr("Start the setup in the <a>Google Auth Platform</a>. Enter an app name and a support email, and choose “External” as the audience.")} /></li>
      <li><b>{tr("Publish the app")}</b><Step to="/auth/audience" text={tr("Click “Publish app” under <a>Audience</a>. This does not need a review by Google. If it is not possible, add your own Google account as a test user there. The consent then expires every 7 days, though.")} /></li>
      <li><b>{tr("Create a client")}</b><Step to="/auth/clients" text={tr("Create a client of type “Web application” under <a>Clients</a>. Enter exactly this address under “Authorized redirect URIs” and leave the JavaScript origins empty:")} />
        <dl className="copies"><Copy label={tr("Redirect URI")} value={redirectUri()} /></dl></li>
      <li><b>{tr("Copy client ID and secret")}</b><p>{tr("Google shows the secret only this once. Enter both values here right away and save. It can take a few minutes until Google accepts the new client.")}</p></li>
    </ol>);
}
