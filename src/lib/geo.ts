/** Small polygon helpers (lat/lng pairs), shared by the map and the server checks. */
export type LL = [number, number];

/** Is the point inside the polygon (ray casting)? */
export function inPoly([y, x]: LL, poly: LL[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i], [yj, xj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function cross(a: LL, b: LL, c: LL, d: LL): boolean {
  const o = (p: LL, q: LL, r: LL) => Math.sign((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** Is the whole shape inside the boundary (every corner inside and no side crossing the boundary line)? */
export function polyInside(shape: LL[], boundary: LL[]): boolean {
  if (!shape.every((p) => inPoly(p, boundary))) return false;
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i], b = shape[(i + 1) % shape.length];
    for (let j = 0; j < boundary.length; j++) if (cross(a, b, boundary[j], boundary[(j + 1) % boundary.length])) return false;
  }
  return true;
}

export const MIN_CORNERS = 4;
