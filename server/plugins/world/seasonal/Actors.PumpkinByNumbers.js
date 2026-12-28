"use strict";

// Marika, the crows in her field and the dressed-up stray dog. A crow is one world spawn whose cache multinpc hides it
// from a player whose scarecrow the crows have settled on.
const { marika, crows, dog, examines } = require("./data/halloween-2024-scene.json");
const Scene = require("./Scene.PumpkinByNumbers");
const LEAD_TICKS = 40;
/** How far from Marika a player still counts as on her field, whose far corner is 20 tiles away. Ours. */
const FIELD = 32;
/** npc -> "marika" | "crow" | "dog" */
const spawned = new Map();

function live(api, npc) { return npc?.isRegistered?.() && api.core.World.getNpcs().get(npc.getIndex()) === npc; }
function open(api) {
  if (spawned.size) return { handled: true };
  try {
    spawn(api, "marika", marika, marika);
    spawn(api, "dog", dog, dog);
    for (const [x, y] of crows.homes) spawn(api, "crow", crows, { x, y }, crows.wander);
    return { handled: true };
  } catch (error) {
    close(api);
    return { handled: false, error: error.message };
  }
}
function spawn(api, role, { symbol, faces, face }, { x, y }, wanderRadius = 0) {
  const id = api.core.CacheDefinitions.getNpcId(symbol);
  if (id === null) throw new Error("Missing Halloween 2024 actor " + symbol);
  const npc = api.spawnNpc({ id, x, y, z: 0, wanderRadius, face: face && api.core.Direction[face].getId(), unique: ["halloween-2024", symbol, x, y].join(":") });
  if (!npc || !live(api, npc)) throw new Error("No world capacity for Halloween 2024 actor " + symbol);
  npc.__skipDefaultRespawn = true;
  if (faces) npc.setPositionToFace(new api.core.Location(...faces, 0));
  spawned.set(npc, role);
}
function close(api) {
  for (const npc of spawned.keys()) if (live(api, npc)) api.removeNpc(npc);
  spawned.clear();
}
function part(npc) { return spawned.get(npc) ?? null; }
function theMarika() { return [...spawned].find(([, role]) => role === "marika")?.[0] ?? null; }

/** Turns Marika back to her field, as she stands when nobody talks to her. */
function rest(api) { theMarika()?.setPositionToFace(new api.core.Location(...marika.faces, 0)); }
function within(player, tiles) {
  const npc = theMarika();
  return Boolean(npc?.isRegistered()) && !player.getPrivateArea() && player.getLocation().isWithinDistance(npc.getLocation(), tiles);
}
function beside(player) { return within(player, 1); }
function onField(player) { return within(player, FIELD); }

/**
 * Walks the player to a tile beside Marika, then runs `then`. Someone who ended up anywhere else, or who has a window open,
 * gets `strayed` instead. Her line comes on the tick of the last step, as live's does, so this runs after the tick's walking.
 */
function lead(api, player, [x, y], then, strayed) {
  const { Location, PathFinder, Task, TaskManager, TaskType } = api.core, to = new Location(x, y, 0);
  PathFinder.calculateWalkRoute(player, x, y);
  let waited = 0;
  TaskManager.submit(new (class LeadToMarika extends Task {
    constructor() {
      super(1, player, false);
      this.type = TaskType.WALK_TO;
    }
    execute() {
      const walking = !player.getLocation().equals(to) && player.getMovementQueue().hasPendingWork();
      if (player.isRegistered() && walking && ++waited < LEAD_TICKS) return;
      this.stop();
      if (player.isRegistered() && !player.busy() && beside(player)) then(); else strayed?.();
    }
  })());
}

/** world:npc-examine: these NPCs have no text in the examine tables. */
function examine(api, request) {
  if (request.handled || !Scene.active()) return;
  const symbol = Object.keys(examines).find(name => api.core.CacheDefinitions.getNpcId(name) === request.npcId);
  if (!symbol) return;
  request.handled = true;
  request.player.getPacketSender().sendTypedMessage(api.core.ChatType.NPC_EXAMINE, examines[symbol]);
}

module.exports = { open, close, part, marika: theMarika, rest, beside, onField, lead, examine };
