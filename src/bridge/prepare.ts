import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { mountedFolders, setReady, setRootFolder, type Connection } from "../lib/connections.ts";
import { manifestPath } from "../lib/transfers.ts";
import { at, rclone, remoteOf } from "./remote.ts";
import { AppError } from "../lib/i18n.ts";

const PARKED = ".cloud-bridge-move";

/** Files of older connections move once, but only while Nextcloud does not use them. */
export const mustMove = (c: Connection) => Boolean(c.root_folder && !mountedFolders(c).length);
export const needsWork = (c: Connection) => c.root_folder ? mustMove(c) : c.folders.some((f) => !f.ready);

/** Gives every chosen folder its place at Google. Can be repeated after a crash at any point. */
export async function prepare(c: Connection) {
  const target = remoteOf(c);
  if (!target) throw new AppError("The Google client is missing.");
  const run = async (args: string[], minutes = 2) => {
    const r = await rclone(args, target.env, AbortSignal.timeout(minutes * 60_000));
    if (r.code) console.log(`[${c.name}] prepare: ${(r.err.split("\n").find((x) => /ERROR|CRITICAL|Fatal/i.test(x)) ?? r.err.split("\n")[0] ?? "").replace(/https?:\/\/\S+/g, "<url>").slice(0, 300)}`);
    if (r.code) throw new AppError("The folders could not be created at Google. The bridge will try again shortly.");
    return r.out.split("\n").filter(Boolean);
  };
  const top = () => run(["lsf", target.remote, "--max-depth", "1"]);
  const move = (from: string, to: string, dir: boolean) => run([...(dir ? ["move", "--create-empty-src-dirs", "--delete-empty-src-dirs"] : ["moveto"]), at(target, from), at(target, to)], 60);

  if (mustMove(c)) {
    const folder = c.root_folder!.replace(/^!/, "").slice(1);
    // Parked first, because the folder may contain one with its own name
    if (!c.root_folder!.startsWith("!")) {
      for (const e of await top()) if (e !== `${PARKED}/`) { const name = e.replace(/\/$/, ""); await move(name, `${PARKED}/${name}`, e.endsWith("/")); }
      setRootFolder(c.id, `!/${folder}`);
    }
    if ((await top()).includes(`${PARKED}/`)) await move(PARKED, folder, true);
    const file = manifestPath(c.id);
    if (existsSync(file)) {
      const lines = readFileSync(file, "utf8").split("\n").flatMap((line) => { try { return [JSON.parse(line) as [string, string | null]]; } catch { return []; } });
      if (!lines.some(([p]) => p.startsWith("/"))) {
        writeFileSync(`${file}.new`, `${[[`/${folder}`, "checked"], ...lines.map(([p, tag]) => [`${folder}/${p}`, tag])].map((l) => JSON.stringify(l)).join("\n")}\n`, { mode: 0o600 });
        renameSync(`${file}.new`, file);
      }
    }
    setRootFolder(c.id, null);
  }
  // One after the other: Google allows two folders of the same name
  for (const f of c.folders) if (!f.ready) {
    if (f.path !== "/") await run(["mkdir", at(target, f.path.slice(1))]);
    setReady(c.id, f.path);
  }
}
