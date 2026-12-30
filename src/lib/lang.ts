import { cookies } from "next/headers";
import { defaultLang, isLang, translator, type Lang } from "./i18n.ts";

export const LANG = "lang";
export async function getLang(): Promise<Lang> {
  const chosen = (await cookies()).get(LANG)?.value;
  return isLang(chosen) ? chosen : defaultLang();
}
export const getTr = async () => translator(await getLang());
