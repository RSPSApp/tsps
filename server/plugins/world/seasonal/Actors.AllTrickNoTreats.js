"use strict";

// Rimmington's trick-or-treaters. Each is one world spawn whose cache multinpc hides it from a player who has dealt
// with it; the one that player then sees running home or being sick is a copy only they see.
const { actors, wander, dog, flee: fleeing, sick, sounds } = require("./data/halloween-2026-scene.json");
const Scene = require("./Scene.AllTrickNoTreats");
const spawned = new Map(), leaving = new Map();

function live(api, npc) { return npc?.isRegistered?.() && api.core.World.getNpcs().get(npc.getIndex()) === npc; }
function open(api) {
  if (spawned.size) return { handled: true };
  try {
    for (const row of actors) spawn(api, Scene.archivedId(api, "npc", row.symbol), row, wander);
    spawn(api, api.core.CacheDefinitions.getNpcId(dog.symbol), { ...dog, role: "dog" }, 0);
    return { handled: true };
  } catch (error) {
    close(api);
    return { handled: false, error: error.message };
  }
}
function spawn(api, id, row, wanderRadius) {
  if (id === null) throw new Error("Missing Halloween 2026 actor " + row.symbol);
  const npc = api.spawnNpc({ id, x: row.x, y: row.y, z: 0, wanderRadius, unique: "halloween-2026:" + row.symbol });
  if (!npc || !live(api, npc)) throw new Error("No world capacity for Halloween 2026 actor " + row.symbol);
  npc.__skipDefaultRespawn = true;
  spawned.set(npc, { role: row.role, index: row.index });
}
function close(api) {
  for (const player of [...leaving.keys()]) clear(api, { player });
  for (const npc of spawned.keys()) if (live(api, npc)) api.removeNpc(npc);
  spawned.clear();
}
/** { role: "child" | "adult" | "dog", index } of an event NPC, or null for any other. */
function part(npc) { return spawned.get(npc) ?? null; }

/** A copy of the trick-or-treater where it stands, seen by this player alone, gone after `ticks`. */
function copy(api, player, npc, symbol, ticks) {
  const { CountdownTask, TaskManager } = api.core, at = npc.getLocation();
  const actor = api.spawnNpc({ id: Scene.archivedId(api, "npc", symbol), x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
  if (!actor) return null;
  const copies = leaving.get(player) ?? new Set();
  leaving.set(player, copies.add(actor));
  actor.setScriptedMovement(true);
  TaskManager.submit(new CountdownTask(actor, ticks, () => gone(api, player, actor)));
  return actor;
}
function gone(api, player, actor) {
  api.core.TaskManager.cancelTasks(actor);
  if (live(api, actor)) api.removeNpc(actor);
  const copies = leaving.get(player);
  copies?.delete(actor);
  if (copies?.size === 0) leaving.delete(player);
}
function clear(api, { player }) { for (const actor of [...leaving.get(player) ?? []]) gone(api, player, actor); }

/** A child shouts and is pushed away from the player, running, and fades out. */
function runAway(api, player, npc, index, shout) {
  const { Animation, CacheDefinitions } = api.core;
  const actor = copy(api, player, npc, "hw26_trickortreater_child_" + (index + 1) + "_running", fleeing.ticks);
  if (!actor) return;
  const [startCycles, endCycles] = fleeing.fadeCycles;
  actor.forceChat(shout);
  actor.performAnimation(new Animation(CacheDefinitions.getSeqId(fleeing.seq)));
  actor.exactMove(awayFrom(api, actor, player.getLocation()), { endCycles: fleeing.moveCycles });
  actor.fade(255, { from: 0, startCycles, endCycles });
}
const WAYS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
/** The tile a child is pushed to: straight away from the player, or the nearest way to that with room for it. */
function awayFrom({ core }, actor, from) {
  const at = actor.getLocation(), dx = at.getX() - from.getX(), dy = at.getY() - from.getY();
  const reach = ([x, y]) => {
    let tiles = 0;
    while (tiles < fleeing.tiles && core.RegionManager.canMovestart(at.transform(x * tiles, y * tiles), at.transform(x * (tiles + 1), y * (tiles + 1)), 1, 1, null)) tiles++;
    return tiles;
  };
  const ways = [...WAYS].sort((a, b) => (b[0] * dx + b[1] * dy) / Math.hypot(...b) - (a[0] * dx + a[1] * dy) / Math.hypot(...a));
  const clear = ways.map(way => ({ way, tiles: reach(way) })), best = Math.max(...clear.map(row => row.tiles));
  const { way: [x, y], tiles } = clear.find(row => row.tiles >= fleeing.tiles - 1) ?? clear.find(row => row.tiles === best);
  return at.transform(x * tiles, y * tiles);
}
/** An adult eats the onion, is sick and fades out. */
function beSick(api, player, npc, index) {
  const { Animation, Graphic, CacheDefinitions, CountdownTask, TaskManager } = api.core;
  player.getPacketSender().sendSound(sounds.eat, 1, 0);
  const actor = copy(api, player, npc, "hw26_trickortreater_adult_" + (index + 1) + "_vomit", sick.ticks);
  if (!actor) return;
  actor.setPositionToFace(player.getLocation());
  actor.performAnimation(new Animation(CacheDefinitions.getSeqId(sick.eatSeq)));
  TaskManager.submit(new CountdownTask(actor, sick.eatTicks, () => {
    const [startCycles, endCycles] = sick.fadeCycles;
    actor.performAnimation(new Animation(CacheDefinitions.getSeqId(sick.seq)));
    actor.performGraphic(Graphic.delayed(CacheDefinitions.getSpotanimId(sick.spotanim), sick.spotanimDelay));
    actor.fade(255, { from: 0, startCycles, endCycles });
  }));
}

module.exports = { open, close, part, clear, runAway, beSick };
