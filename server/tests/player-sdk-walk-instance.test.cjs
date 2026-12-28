// Run from server/: node --test tests/player-sdk-walk-instance.test.cjs
//
// An instance that is one straight copy of the map: a walk goes on past the edge of the client's scene over the map it copies, through that
// map's doors. In a patchwork nothing is known past the scene, and the walk says so.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const FROM = { x: 2880, y: 3136 }, CHUNKS = 24;
const PORT = [3018, 3240], HOUSE = [2965, 3206]; // Port Sarim, and a house in Rimmington behind its door 54 tiles west

/** A player in Port Sarim, in a copy of it and Rimmington; `turned` lays one chunk the other way. `at` turns a map tile into the copy's. */
async function inCopy(t, turned = false) {
  const s = await scenario(t, { at: [...PORT, 0] });
  const { TemplatedInstanceArea } = require("../dist/game/model/areas/impl/TemplatedInstanceArea");
  const { AreaManager } = require("../dist/game/model/areas/AreaManager");
  const area = new TemplatedInstanceArea(CHUNKS, CHUNKS);
  for (let x = 0; x < CHUNKS; x++) {
    for (let y = 0; y < CHUNKS; y++) {
      // Every floor: a bridge is on the one above.
      for (let z = 0; z < 4; z++) area.setChunk(z, x, y, { sourceChunkX: (FROM.x >> 3) + x, sourceChunkY: (FROM.y >> 3) + y, sourcePlane: z, rotation: 0 });
    }
  }
  // In the scene, east of the port: the client only knows of the chunks it was sent.
  if (turned) area.setChunk(0, 21, 17, { sourceChunkX: (FROM.x >> 3) + 21, sourceChunkY: (FROM.y >> 3) + 17, sourcePlane: 0, rotation: 1 });
  t.after(() => {
    s.player.setLocation(new s.core.Location(...PORT, 0));
    s.player.setArea(AreaManager.get(s.player.getLocation()));
    area.destroy();
  });
  const at = ([x, y]) => [area.getBaseX() + x - FROM.x, area.getBaseY() + y - FROM.y];
  s.player.moveTo(new s.core.Location(...at(PORT), 0));
  s.player.setArea(area);
  await s.ticks(3);
  return { s, at };
}

test("walkTo goes on past the scene of a straight copy, through a door there", async (t) => {
  const { s, at } = await inCopy(t);
  const goal = at(HOUSE);
  const path = s.sdk.client.queries.findPath(...goal);
  assert.equal(path.result, "planned");
  assert.ok(path.waypoints.some(({ doors }) => doors?.some(({ name }) => name === "Door")), "findPath names the door on the way");
  const { result } = await s.run((sdk) => sdk.client.actions.walkTo(...goal, 0, { z: 0, timeoutTicks: 300 }), { maxTicks: 400 });
  assert.equal(result.success, true, JSON.stringify(result).slice(0, 400));
  assert.ok(result.legs.some(({ transport, failed }) => transport === "Open Door" && !failed), "through the door");
});

test("in a patchwork the walk ends at the scene's edge, as nothing is known past it", async (t) => {
  const { s, at } = await inCopy(t, true);
  const { result } = await s.run((sdk) => sdk.client.actions.walkTo(...at(HOUSE), 1, { z: 0, timeoutTicks: 100 }), { maxTicks: 200 });
  assert.equal(result.success, false);
});
