"use strict";

// A room that is turned as its raid is built: the frame shows it to a script as it lies on the map, so that what is known of the room fits
// it whichever way it was turned, and turns what the script clicks back.

/** How the instance around the player turns the map: tiles from here to there and back, or null where it copies nothing. */
function frameOf({ read }, { x, y, z } = read.getPlayer()) {
  const on = read.getTemplateTile(x, y, z, { turned: true });
  if (!on) return null;
  // A quarter turn clockwise: a step north on the map is a step east here.
  const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][on.rotation];
  const toMap = (at) => {
    const [dx, dy] = [at.x - x, at.y - y];
    return { x: on.x + cos * dx - sin * dy, y: on.y + sin * dx + cos * dy };
  };
  const toHere = (at) => {
    const [dx, dy] = [at.x - on.x, at.y - on.y];
    return { x: x + cos * dx + sin * dy, y: y - sin * dx + cos * dy };
  };
  return { rotation: on.rotation, z: on.z, toMap, toHere };
}

/** A body or an object by its south-west tile, which is another of its corners once turned. */
function placed(entity, toMap) {
  if (!entity || !Number.isFinite(entity.x)) return entity;
  const size = entity.size ?? 1;
  const [one, other] = [toMap(entity), toMap({ x: entity.x + size - 1, y: entity.y + size - 1 })];
  return { ...entity, x: Math.min(one.x, other.x), y: Math.min(one.y, other.y) };
}

/** `target` with some of its methods replaced; whatever else is asked of it is its own. The SDK's groups are frozen, so what stands in for one is empty. */
const over = (target, methods) => new Proxy({}, {
  has: (_, name) => name in methods || name in target,
  get(_, name) {
    if (Object.hasOwn(methods, name)) return methods[name];
    const value = target[name];
    return typeof value === "function" ? value.bind(target) : value;
  },
});

/** The script's context as if the room were not turned. An object keeps the corner it is clicked by. */
function turned(ctx, frame) {
  const { read, write, queries } = ctx.sdk.client;
  const { toMap, toHere } = frame;
  const each = (name) => (...args) => read[name](...args).map((entity) => placed(entity, toMap));
  const flown = (entry) => ({ ...entry, from: entry.from && { ...entry.from, ...toMap(entry.from) }, to: entry.to && { ...entry.to, ...toMap(entry.to) } });
  const client = over(ctx.sdk.client, {
    read: over(read, {
      getPlayer: () => placed(read.getPlayer(), toMap),
      getNearbyNpcs: each("getNearbyNpcs"),
      getNearbyPlayers: each("getNearbyPlayers"),
      getNearbyLocs: each("getNearbyLocs"),
      getGroundItems: each("getGroundItems"),
      getGraphics: each("getGraphics"),
      getProjectiles: (...args) => read.getProjectiles(...args).map(flown),
    }),
    queries: over(queries, {
      tileBlocked: (who, at) => queries.tileBlocked(who, { ...at, ...toHere(at) }),
      projectileClear: (who, from, to) => queries.projectileClear(who, { ...from, ...toHere(from) }, { ...to, ...toHere(to) }),
    }),
    write: over(write, {
      walk: (x, y, ...rest) => { const at = toHere({ x, y }); return write.walk(at.x, at.y, ...rest); },
      interactLoc: (x, y, ...rest) => { const at = toHere({ x, y }); return write.interactLoc(at.x, at.y, ...rest); },
      pickup: (x, y, ...rest) => { const at = toHere({ x, y }); return write.pickup(at.x, at.y, ...rest); },
      useItemOnLoc: (slot, x, y, ...rest) => { const at = toHere({ x, y }); return write.useItemOnLoc(slot, at.x, at.y, ...rest); },
    }),
  });
  return { ...ctx, sdk: over(ctx.sdk, { client }) };
}

module.exports = { frameOf, placed, turned };
