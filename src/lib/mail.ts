import nodemailer from "nodemailer";
import { INVITE_DAYS, type Customer } from "./customers.ts";
import { decrypt } from "./crypto.ts";
import { getSetting } from "./db.ts";
import { AppError, defaultLang, say, translator, type Translator } from "./i18n.ts";

export const mailReady = () => Boolean(getSetting("smtp_host") && getSetting("smtp_from"));
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function send(to: string, subject: string, text: string, html: string) {
  if (!mailReady()) throw new AppError("Email is not set up yet.");
  const host = getSetting("smtp_host"), port = Number(getSetting("smtp_port") || 587), user = getSetting("smtp_user"), pass = getSetting("smtp_password");
  const domain = /@([a-z0-9.-]+)/i.exec(getSetting("smtp_from"))?.[1];
  // Google's SMTP relay checks the name we greet with, so use the sender's domain
  const transport = nodemailer.createTransport({ host, port, name: domain, secure: port === 465,
    // Never sends a password or an invitation unencrypted, except to a server on this machine
    requireTLS: port !== 465 && !["localhost", "127.0.0.1"].includes(host),
    auth: user ? { user, pass: pass ? decrypt(pass) : "" } : undefined, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
  try { await transport.sendMail({ from: getSetting("smtp_from"), to: { name: "", address: to }, subject, text, html }); }
  catch (e) {
    const code = (e as { code?: string }).code;
    throw code === "EAUTH" ? new AppError("The mail server rejects the user or password.")
      : code === "EENVELOPE" ? new AppError("The mail server rejects the sender or recipient.")
      : new AppError("The mail server did not accept the message ({code}).", { code: code ?? say("unknown error") });
  } finally { transport.close(); }
}

function layout(tr: Translator, title: string, paragraphs: string[], button?: { label: string; url: string }) {
  const p = (t: string) => `<p style="margin:0 0 16px;color:#454a5e;font-size:16px;line-height:1.55">${t}</p>`;
  return `<!doctype html><html lang="${tr.lang}"><head><meta charset="utf-8"></head><body style="margin:0;background:#eef0f7;font-family:Inter,Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:18px"><tr><td style="padding:22px 32px;background:#10131f;border-radius:18px 18px 0 0;color:#fff;font-weight:600;font-size:16px">Nextcloud Google Drive Sync</td></tr>
<tr><td style="padding:32px"><h1 style="margin:0 0 16px;font-size:22px;color:#0a0b14">${title}</h1>${paragraphs.map(p).join("")}
${button ? `<p style="margin:24px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#2f66ff;color:#fff;text-decoration:none;font-weight:600;padding:13px 24px;border-radius:99px">${button.label}</a></p><p style="margin:0;color:#6b7085;font-size:13px;line-height:1.5;word-break:break-all">${tr("If the button does not work: {url}", { url: esc(button.url) })}</p>` : ""}
</td></tr></table></td></tr></table></body></html>`;
}

/** Written in the language of the installation, the recipient has not chosen one yet. */
export function sendInvite(c: Customer, url: string) {
  const tr = translator(defaultLang()), first = !c.password_hash;
  const why = first ? tr("Access has been set up for your Nextcloud. It lets you connect your Google account yourself, and your files will be stored there from now on.")
    : tr("Use this link to choose a new password for your access.");
  const label = first ? tr("Set up access") : tr("Choose a new password"), hello = tr("Hello {name},", { name: c.name });
  const until = tr("The link is valid for {days} days and only once. If this means nothing to you, please ignore this message.", { days: INVITE_DAYS });
  return send(c.email, first ? tr("Your access to Nextcloud Google Drive Sync") : tr("New password for Nextcloud Google Drive Sync"),
    `${hello}\n\n${why}\n\n${label}: ${url}\n\n${until}\n`, layout(tr, label, [esc(hello), why, until], { label, url }));
}
export function sendTest(to: string) {
  const tr = translator(defaultLang());
  return send(to, tr("Test from Nextcloud Google Drive Sync"), tr("Sending email works."), layout(tr, tr("Sending email works"), [tr("From now on the app can invite customers.")]));
}
