/**
 * Compares the map with the houses of the 3D data around the player.
 *
 * This runs in the browser. Start `npm run dev` with just {} in the file in question, go to a place,
 * and once you stand there, call in the console:
 *   JSON.stringify(await (await import("/scripts/measure-widths.js")).measure())
 *   JSON.stringify(await (await import("/scripts/measure-widths.js")).missing())
 * Both give what they find by map tile. For missing.json, "just {}" is { "gone": {}, "own": {} }.
 */
async function look(reach) {
  const { scene, city, landmarks, solid, walker } = window.xplore;
  const map = await import("/src/map-data.ts");
  const { latOf, lonOf, metresPerUnit, xOf, yOf } = map;
  const Cartographic = scene.camera.positionCartographic.constructor;

  // Lamps, fences and trees do not count.
  const houses = Object.assign(Object.create(city), { active: new Map([...city.active].filter(([, { info }]) => info.kind === "base" || info.kind === "bldg")) });
  const walls = new solid.constructor((at, metres) => [...houses.around(at, metres), ...landmarks.around(at, metres)], () => city.changes);
  walls.enter(Cartographic.toCartesian(Cartographic.fromDegrees(walker.lon, walker.lat, walker.height)));

  const [px, py] = [xOf(walker.lon), yOf(walker.lat)];
  const metre = 1 / metresPerUnit(py);
  /** East, north and up of a spot on the ground. Everything around it is known afterwards. */
  const stand = ([x, y]) => {
    const spot = Cartographic.fromDegrees(lonOf(x), latOf(y));
    spot.height = scene.globe.getHeight(spot) ?? walker.height;
    const at = Cartographic.toCartesian(spot);
    walls.update(at, true);
    return walls.local(at);
  };
  const tiles = [];
  for (let tx = Math.floor(px - reach * metre); tx <= Math.floor(px + reach * metre); tx++) for (let ty = Math.floor(py - reach * metre); ty <= Math.floor(py + reach * metre); ty++) tiles.push([tx, ty]);
  return { map, metre, near: ([x, y]) => Math.hypot(x - px, y - py) < reach * metre, stand, walls, tiles };
}

/**
 * How much space the houses leave to the roads, for public/data/widths.json. The map gives most roads
 * their real width, but some models of houses cover the pavement, for example where that has a roof
 * over it. Only what differs from what the map says is listed.
 */
export async function measure(reach = 150) {
  const { map, metre, near, stand, walls, tiles } = await look(reach);
  const { nameOf, readMap, roomFor } = map;
  const free = (at, [ux, uy], most) => walls.look(...stand(at), Math.atan2(ux, -uy), most);

  const found = {};
  for (const [tx, ty] of tiles) {
    const [raw, fitted] = await Promise.all([readMap(tx, ty, false), readMap(tx, ty)]);
    raw.roads.forEach((road, i) => {
      if (road.kind !== "road") return;
      // Points close to each other, so that it can be left out what is too far away.
      const points = road.points.flatMap((p, k) => {
        if (!k) return [p];
        const [x, y] = road.points[k - 1];
        const n = Math.ceil(Math.hypot(p[0] - x, p[1] - y) / (5 * metre)) || 1;
        return Array.from({ length: n }, (_, j) => [x + ((p[0] - x) * (j + 1)) / n, y + ((p[1] - y) * (j + 1)) / n]);
      });
      const known = points.filter(near);
      if (known.length < 2 || known.length < points.length * 0.6) return;
      const width = roomFor({ ...road, points: known }, free);
      if (Math.abs(width - fitted.roads[i].width) > 0.3) (found[`${tx}/${ty}`] ??= {})[nameOf(road, tx, ty)] = Math.round(width * 100) / 100;
    });
  }
  return found;
}

/** Whether a house stands close enough to a street, and is large enough, for a lot without it to look odd. */
export function fronts(ring, roads, metre) {
  const area = Math.abs(ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0)) / 2 / metre ** 2;
  if (area < 45) return false;
  return roads.some(({ kind, points, width }) => (kind === "road" || kind === "path") && points.some(([bx, by], i) => {
    if (!i) return false;
    const [ax, ay] = points[i - 1];
    const [dx, dy] = [bx - ax, by - ay];
    return ring.some(([x, y]) => {
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x - ax - dx * t, y - ay - dy * t) / metre - width / 2 < 8;
    });
  }));
}

/**
 * Houses that only the map has, for public/data/missing.json. Signs and awnings would float where they
 * are, so we either leave them out or build them ourselves, see src/houses.ts.
 */
export async function missing(reach = 150) {
  const { map, metre, near, stand, walls, tiles } = await look(reach);
  const found = { gone: {}, own: {} };
  for (const [tx, ty] of tiles) {
    const { buildings, roads } = await map.readMap(tx, ty, false);
    for (const { ring } of buildings) {
      const [xs, ys] = [0, 1].map((k) => ring.map((p) => p[k]));
      const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (!near([(west + east) / 2, (north + south) / 2])) continue;
      const step = Math.max(metre, Math.min(east - west, south - north) / 5);
      let [covered, all] = [0, 0];
      for (let x = west + step / 2; x < east; x += step)
        for (let y = north + step / 2; y < south; y += step) {
          const inside = ring.reduce((odd, [ax, ay], i) => {
            const [bx, by] = ring[(i + 1) % ring.length];
            return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
          }, false);
          if (!inside) continue;
          const [u, v, z] = stand([x, y]);
          all++;
          if ((walls.floor(u, v) ?? -Infinity) > z + 1.8) covered++;
        }
      if (all < 3 || covered > all * 0.35) continue;
      const own = window.xplore.street.style.shops > 0 && fronts(ring, roads, metre);
      (found[own ? "own" : "gone"][`${tx}/${ty}`] ??= []).push(map.spotOf(ring[0], tx, ty));
    }
  }
  return found;
}
