"use strict";

// The NPC map's plugin-spawned NPCs are read once a tick for every grouping, and at once when one came or went.
const test = require("node:test");
const assert = require("node:assert/strict");
const { MobileList } = require("../dist/game/entity/impl/MobileList");
const { npcClustersFor, nearestClusters } = require("../plugins/player-sdk/data/NpcClusters.PlayerSdk");

const point = (x, y, z = 0) => ({ getX: () => x, getY: () => y, getZ: () => z });
function world() {
  const npcs = new MobileList(50);
  const state = { tick: 1, reads: 0 };
  const definition = (id) => ({ getId: () => id, getName: () => "npc " + id });
  const npc = (id, x, y) => {
    let index = -1, registered = false;
    return {
      at: point(x, y), getSpawnPosition() { state.reads++; return this.at; }, getLocation() { return this.at; }, getDefinition: () => definition(id),
      getIndex: () => index, setIndex: (value) => { index = value; }, isRegistered: () => registered, setRegistered: (value) => { registered = value; }, onAdd() {}, onRemove() {},
    };
  };
  const core = { World: { getNpcs: () => npcs, getProcessCycle: () => state.tick }, NpcDefinition: { forId: definition }, WorldDefinition: { isMembersArea: () => false }, NpcSpawnDefinition: { all: () => [] } };
  return { npcs, state, npc, it: { core } };
}
const count = (w, kind, key) => nearestClusters(npcClustersFor(w.it, kind, (d) => (kind === "ids" ? String(d.getId()) : d.getName())), [key], { x: 3200, y: 3200, z: 0 }).reduce((sum, c) => sum + c.count, 0);

test("many questions in one tick read the NPCs once, whatever the grouping", () => {
  const w = world();
  for (let i = 0; i < 20; i++) w.npcs.add(w.npc(7, 3200 + i, 3200));
  for (let i = 0; i < 50; i++) { assert.equal(count(w, "ids", "7"), 20); assert.equal(count(w, "names", "npc 7"), 20); }
  assert.equal(w.state.reads, 20);
});

test("an NPC that came or went counts in the same tick", () => {
  const w = world();
  const first = w.npc(7, 3200, 3200), second = w.npc(7, 3202, 3200);
  w.npcs.add(first);
  assert.equal(count(w, "ids", "7"), 1);
  w.npcs.add(second);
  assert.equal(count(w, "ids", "7"), 2);
  w.npcs.remove(first);
  assert.equal(count(w, "ids", "7"), 1);
  // One leaves and another comes: as many as before, elsewhere.
  w.npcs.removes(second);
  w.npcs.add(w.npc(8, 3300, 3300));
  assert.equal(count(w, "ids", "7"), 0);
  assert.equal(count(w, "ids", "8"), 1);
});

test("an NPC given another home is where it now lives from the next tick", () => {
  const w = world();
  const moved = w.npc(7, 3200, 3200);
  w.npcs.add(moved);
  const at = () => nearestClusters(npcClustersFor(w.it, "ids", (d) => String(d.getId())), ["7"], { x: 3200, y: 3200, z: 0 })[0].x;
  assert.equal(at(), 3200);
  moved.at = point(3260, 3200);
  w.state.tick++;
  assert.equal(at(), 3260);
});
