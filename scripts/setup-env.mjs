import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
if (existsSync(".env")) { console.log(".env already exists, nothing changed."); process.exit(0); }
const text = readFileSync(".env.example", "utf8")
  .replace("APP_PASSWORD=", `APP_PASSWORD=${randomBytes(12).toString("hex")}`)
  .replace("APP_SECRET=", `APP_SECRET=${randomBytes(32).toString("hex")}`);
writeFileSync(".env", text, { mode: 0o600 });
console.log("Created .env. The login password is APP_PASSWORD in that file.");
