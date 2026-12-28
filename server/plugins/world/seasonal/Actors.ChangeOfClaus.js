"use strict";

// The event's NPCs. Each is one world spawn whose cache multinpc shows or hides it from the player's own varbits,
// so nothing here is per player.
const { actors, moo } = require("./data/christmas-2026-scene.json");
const Scene = require("./Scene.ChangeOfClaus");
const TASK_KEY = "christmas-2026:moo";
const spawned = new Map();

function live(api, npc) { return npc?.isRegistered?.() && api.core.World.getNpcs().get(npc.getIndex()) === npc; }
function open(api) {
  if (spawned.size) return { handled: true };
  try {
    for (const row of actors) {
      const id = Scene.archivedId(api, "npc", row.symbol);
      if (id === null) throw new Error("Missing Christmas 2026 actor " + row.symbol);
      const npc = api.spawnNpc({ id, x: row.x, y: row.y, z: 0, wanderRadius: row.wander,
        face: api.core.Direction[row.face].getId(), unique: "christmas-2026:" + row.role });
      if (!npc || !live(api, npc)) throw new Error("No world capacity for Christmas 2026 actor " + row.symbol);
      npc.__skipDefaultRespawn = true;
      spawned.set(row.role, npc);
    }
    startMooing(api);
    return { handled: true };
  } catch (error) {
    close(api);
    return { handled: false, error: error.message };
  }
}
/** Angela repeats her toy cat's noise. Only players she shows her toy to see this NPC. */
function startMooing(api) {
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class AngelaMoo extends Task {
    constructor() { super(moo.ticks, TASK_KEY, false); }
    execute() {
      const npc = spawned.get("angelaMoo");
      if (!live(api, npc)) return this.stop();
      npc.forceChat(moo.text);
    }
  })());
}
function close(api) {
  api.core.TaskManager.cancelTasks(TASK_KEY);
  for (const npc of spawned.values()) if (live(api, npc)) api.removeNpc(npc);
  spawned.clear();
}
/** The role of an event NPC, or null for any other. */
function role(npc) {
  for (const [name, actor] of spawned) if (actor === npc) return name;
  return null;
}
function get(name) { return spawned.get(name) ?? null; }

module.exports = { open, close, role, get };
