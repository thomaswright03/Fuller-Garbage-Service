import "server-only";
import { pointInPolygon, type LatLng } from "./util";
import file from "@/data/phoenix-pickup-days.json";

/** City of Phoenix trash pickup day areas (Public Works GIS, maps.phoenix.gov GarbagePickUp layer). */
const AREAS = (file.areas as unknown as { day: string; rings: LatLng[][] }[]);

/** The city's trash day at this spot, or null if it's outside the city's data (e.g. in Scottsdale). */
export function cityTrashDay(lat: number, lng: number): string | null {
  for (const a of AREAS) {
    const inside = a.rings.reduce((n, r) => n + (pointInPolygon([lat, lng], r) ? 1 : 0), 0) % 2 === 1;
    if (inside) return a.day;
  }
  return null;
}
