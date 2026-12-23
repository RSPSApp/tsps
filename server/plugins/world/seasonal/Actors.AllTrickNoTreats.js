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

/** A child shouts and runs from the player. */
function runAway(api, player, npc, index, shout) {
  const actor = copy(api, player, npc, "hw26_trickortreater_child_" + (index + 1) + "_running", fleeing.ticks);
  if (!actor) return;
  actor.forceChat(shout);
  actor.getMovementQueue().setScriptedRun(true);
  flee(api, actor, player.getLocation());
}
const WAYS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
/** Routes `actor` away from `from`: straight, or the nearest way to it that leads as far when walls are there. */
function flee({ core }, actor, from) {
  const at = actor.getLocation(), dx = at.getX() - from.getX(), dy = at.getY() - from.getY();
  const route = ([x, y]) => {
    core.PathFinder.calculateWalkRoute(actor, at.getX() + x * fleeing.tiles, at.getY() + y * fleeing.tiles);
    return actor.getMovementQueue().getDestination()?.getDistance(from) ?? 0;
  };
  let best = null, reach = 0;
  for (const way of [...WAYS].sort((a, b) => (b[0] * dx + b[1] * dy) / Math.hypot(...b) - (a[0] * dx + a[1] * dy) / Math.hypot(...a))) {
    const distance = route(way);
    if (distance >= fleeing.tiles) return;
    if (distance > reach) { best = way; reach = distance; }
  }
  if (best) route(best);
}
/** An adult eats the onion, and is sick; `after` runs once they have gone. */
function beSick(api, player, npc, index, after) {
  const { Animation, Graphic, CacheDefinitions, CountdownTask, TaskManager } = api.core, total = sick.eatTicks + sick.ticks;
  player.getPacketSender().sendSound(sounds.eat, 1, 0);
  const actor = copy(api, player, npc, "hw26_trickortreater_adult_" + (index + 1) + "_vomit", total);
  if (!actor) return after();
  actor.setPositionToFace(player.getLocation());
  TaskManager.submit(new CountdownTask(actor, sick.eatTicks, () => {
    actor.performAnimation(new Animation(CacheDefinitions.getSeqId(sick.seq)));
    actor.performGraphic(new Graphic(CacheDefinitions.getSpotanimId(sick.spotanim)));
  }));
  TaskManager.submit(new CountdownTask(player, total, after));
}

module.exports = { open, close, part, clear, runAway, beSick };
