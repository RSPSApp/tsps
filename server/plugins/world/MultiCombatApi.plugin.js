let worldDefinition, zones;
const legacyBounds = new WeakMap();

// Older overlays only accept inclusive bounds. Convert once, at the wire boundary.
function rectangles(zone) {
  if (legacyBounds.has(zone)) return legacyBounds.get(zone);
  const boundary = worldDefinition.polygonBoundary(zone);
  const boxes = [], last = new Map();
  for (let y = boundary.getY(); y <= boundary.getY2(); y++) {
    for (const [left, right] of boundary.runs(y)) {
      const key = left * 16384 + right;
      const previous = last.get(key);
      if (previous?.maxY === y - 1) previous.maxY = y;
      else {
        const box = { minX: left, maxX: right, minY: y, maxY: y, z: zone.z };
        boxes.push(box);
        last.set(key, box);
      }
    }
  }
  legacyBounds.set(zone, boxes);
  return boxes;
}

/** Public gameplay bounds only; the complete world/editor resource remains development-only. */
function multiCombatBounds(query, segments) {
  if (segments.length) return undefined;
  // World definitions load at startup. Keep one snapshot until the plugin reloads.
  zones ??= worldDefinition.getWorldDefinition().zones;
  const native = query.get("polygons") === "1";
  return zones.filter((zone) => zone.tags.includes("multi-combat")).flatMap((zone) => {
    const { minX, maxX, minY, maxY, z = 0, polygon } = zone;
    if (polygon) return native ? [{ polygon, z }] : rectangles(zone);
    return minX === undefined
      ? [0, 1, 2, 3].map((plane) => ({ minX: 0, maxX: 0x3fff, minY: 0, maxY: 0x3fff, z: plane }))
      : [{ minX, maxX, minY, maxY, z }];
  });
}

module.exports = {
  name: "MultiCombatApi",
  description: "Serves the bounds of multi-combat zones to the client over the content API, without exposing the full development world data.",
  register(api) {
    worldDefinition = api.core.WorldDefinition;
    zones = undefined;
    api.registerContentEndpoint("multi-combat", multiCombatBounds);
  },
};
