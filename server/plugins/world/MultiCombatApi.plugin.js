let worldDefinition, zones;

/** Public gameplay bounds only; the complete world/editor resource remains development-only. */
function multiCombatBounds(_query, segments) {
  if (segments.length) return undefined;
  // World definitions load at startup. Keep one snapshot until the plugin reloads.
  zones ??= worldDefinition.getWorldDefinition().zones;
  return zones.filter((zone) => zone.tags.includes("multi-combat")).flatMap((zone) => {
    const { minX, maxX, minY, maxY, z = 0, polygon } = zone;
    if (polygon) return [{ polygon, z }];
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
