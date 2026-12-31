import type { P2 } from "./mesh";

/** Whether a spot lies in a ring of points. */
export function inside(ring: P2[], x: number, y: number): boolean {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[i], ring[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
}

/** The nearest spot on a line, and how far away it is. */
export function nearestOn(line: P2[], x: number, y: number): { far: number; to: P2 } {
  let best = { far: Infinity, to: [0, 0] as P2 };
  for (let i = 1; i < line.length; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const to: P2 = [ax + dx * t, ay + dy * t];
    const far = Math.hypot(x - to[0], y - to[1]);
    if (far < best.far) best = { far, to };
  }
  return best;
}

/** The area within a ring, or less than nothing when it runs the other way round. */
export function areaOf(ring: P2[]): number {
  return ring.reduce((sum, [ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    return sum + (ax * by - bx * ay) / 2;
  }, 0);
}

/** Twice the area over the length of all edges: about how wide a long and narrow shape is. The rings after the first are holes. */
export function widthOf(rings: P2[][]): number {
  let [area, edge] = [0, 0];
  rings.forEach((ring, k) => {
    area += Math.abs(areaOf(ring)) * (k ? -2 : 2);
    ring.forEach(([x, y], i) => (edge += Math.hypot(ring[(i + 1) % ring.length][0] - x, ring[(i + 1) % ring.length][1] - y)));
  });
  return area / (edge || 1);
}
