import { LEAD_STATUS } from "./util";

/** White symbol drawn inside each knock dot (24×24 box). */
const SYMBOL: Record<string, string> = {
  // red: X
  not_interested: `<path d="M8 8 L16 16 M16 8 L8 16" stroke="#fff" stroke-width="2.6" stroke-linecap="round" fill="none"/>`,
  // orange: U-turn arrow (flip 180)
  come_back: `<path d="M9 17 V11 a3 3 0 0 1 6 0 V15" stroke="#fff" stroke-width="2.2" stroke-linecap="round" fill="none"/><path d="M12.3 13 L15 15.8 L17.7 13" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
  // light blue: head and shoulders
  client: `<circle cx="12" cy="9.3" r="2.9" stroke="#fff" stroke-width="1.9" fill="none"/><path d="M6.8 17.6 a5.2 4.6 0 0 1 10.4 0" stroke="#fff" stroke-width="1.9" stroke-linecap="round" fill="none"/>`,
  // green: check mark
  interested: `<path d="M9.2 9.4 a2.9 2.9 0 1 1 4.3 2.5 c-1 .6 -1.5 1.1 -1.5 2.2 v.5" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="12" cy="17.6" r="1.4" fill="#fff"/>`,
  // gray: house with a line through it
  not_home: `<path d="M7.5 12 L12 8 L16.5 12 V16.5 H7.5 Z" stroke="#fff" stroke-width="1.8" stroke-linejoin="round" fill="none"/><path d="M6.5 17.5 L17.5 6.5" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`,
  // black: Do Not Enter bar
  no_knock: `<rect x="6" y="10" width="12" height="4" rx="1" fill="#fff"/>`,
};

/** SVG for a knock dot of the given status, `size` pixels across. */
export function dotSvg(status: string, size = 22): string {
  const color = LEAD_STATUS[status]?.color || "#666";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" style="display:block"><circle cx="12" cy="12" r="10.8" fill="${color}" stroke="#fff" stroke-width="2"/>${SYMBOL[status] ?? ""}</svg>`;
}
