const PATHS = {
  users: "M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM3 19.500a6 6 0 0112 0M16 4.500a3.500 3.500 0 010 6.500M18 14.200a6 6 0 013 5.300",
  mail: "M5 5.500h14a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2v-9a2 2 0 012-2zM3.500 7.500l8.500 6 8.500-6",
  globe: "M12 20a8 8 0 100-16 8 8 0 000 16zM4 12h16M12 4c2.200 2.300 3.300 5 3.300 8s-1.100 5.700-3.300 8c-2.200-2.300-3.300-5-3.300-8s1.100-5.700 3.300-8z",
  plus: "M12 5v14M5 12h14",
  link: "M9.5 14.5l5-5M8 11l-2.3 2.3a3.5 3.5 0 005 5L13 16M16 13l2.3-2.3a3.5 3.5 0 00-5-5L11 8",
  key: "M14.5 9.5a4 4 0 10-3.4 3.95L13 15.4h2v2h2v2h3v-3l-5.6-5.6c.07-.4.1-.9.1-1.3zM9.6 9.4h.01",
  out: "M14 4h3a3 3 0 013 3v10a3 3 0 01-3 3h-3M10 8l-4 4 4 4M6 12h10",
  folder: "M4 7.500a2 2 0 012-2h3.600l2 2.300H18a2 2 0 012 2v6.700a2 2 0 01-2 2H6a2 2 0 01-2-2z",
  cloud: "M7 18.5a4 4 0 01-.6-7.95 5.8 5.8 0 0111.2 1.2A3.4 3.4 0 0117 18.5z",
  drive: "M8.5 4h7l5 9-3.5 6H7l-3.5-6zM8.5 4l5 9H20M15.5 4L7 19",
  server: "M6 4h12a2 2 0 012 2v3a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2zM6 13h12a2 2 0 012 2v3a2 2 0 01-2 2H6a2 2 0 01-2-2v-3a2 2 0 012-2zM8 7.5h.01M8 16.5h.01",
  route: "M6 18.5a2 2 0 100-4 2 2 0 000 4zM18 9.5a2 2 0 100-4 2 2 0 000 4zM8 16.500h3.500a2.500 2.500 0 002.500-2.500v-4A2.500 2.500 0 0116 7.500",
  gauge: "M4 17a8.500 8.500 0 1116 0M12 15l3.500-5",
  sliders: "M5 8h8M17 8h2M5 16h2M11 16h8M15 6v4M9 14v4",
  check: "M6.500 12.500l3.500 3.500 7.500-8",
  right: "M10 7l5 5-5 5",
  spark: "M12 4l1.800 5.200L19 11l-5.200 1.800L12 18l-1.800-5.200L5 11l5.200-1.800zM19 16v4M17 18h4",
  pause: "M9 6v12M15 6v12", play: "M8 5.500v13l10-6.500z",
};
export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[name]} /></svg>;
}
export function Logo() {
  // The outline of Nextcloud's three circles, with the triangle of Google Drive in the large one. Same drawing as app/icon.svg.
  return <span className="logo"><svg width="34" height="34" viewBox="0 0 32 32" fill="none" stroke="#fff" aria-hidden><circle cx="16" cy="16" r="7" strokeWidth="2.400" /><circle cx="5.700" cy="16" r="2.500" strokeWidth="2" /><circle cx="26.300" cy="16" r="2.500" strokeWidth="2" /><path d="M16 12.900l2.900 5h-5.800z" fill="#fff" strokeWidth="1.200" strokeLinejoin="round" /></svg></span>;
}
