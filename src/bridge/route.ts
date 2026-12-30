export type Route = { id: string; path: string; /** Set for a single folder: its address and how many path segments it stands for. */ alias?: { base: string; depth: number } };

/** Turns /dav/folder/<id>/<name in base64url>/… into the path rclone serves. /dav/<id>/… passes as it is. */
export function route(url: string): Route | null {
  const plain = /^\/dav\/([0-9a-f]{16})(?:\/|$)/.exec(url);
  if (plain) return { id: plain[1]!, path: url };
  const m = /^(\/dav\/folder\/([0-9a-f]{16})\/([A-Za-z0-9_-]+))(\/.*)?$/.exec(url);
  if (!m) return null;
  const parts = Buffer.from(m[3]!, "base64url").toString("utf8").split("/").filter(Boolean);
  if (!parts.length || parts.some((p) => p === "." || p === "..")) return null;
  return { id: m[2]!, path: `/dav/${m[2]}/${parts.map(encodeURIComponent).join("/")}${m[4] ?? ""}`, alias: { base: m[1]!, depth: parts.length } };
}

/** Listings name every file by its path, so they need the address the client knows. */
export const aliasListing = (xml: string, { base, depth }: NonNullable<Route["alias"]>) =>
  xml.replace(/(<(?:\w+:)?href>)\/dav\/[0-9a-f]{16}((?:\/[^<]*)?)(?=<)/g, (_, tag: string, rest: string) => {
    const parts = rest.split("/").slice(1 + depth);
    return `${tag}${base}${parts.length ? `/${parts.join("/")}` : ""}`;
  });
