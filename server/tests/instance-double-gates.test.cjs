// Run from server/ after `yarn build`: node --test tests/instance-double-gates.test.cjs
//
// A double wooden gate in an instance's copied map: both halves swing together, open the way in that instance only, and shut again.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const FROM = { x: 3216, y: 3280 }, CHUNKS = 5;
const EAST = [3237, 3296]; // outside the gate of the chicken coop north of Lumbridge
const CLOSED = ["1558@3236,3296", "1560@3236,3295"];

/** A player at the coop's gate in a copy of it; `at` turns a map tile into the copy's. */
async function inCopy(t) {
  const s = await scenario(t, { at: [...EAST, 0] });
  const { TemplatedInstanceArea } = require("../dist/game/model/areas/impl/TemplatedInstanceArea");
  const { AreaManager } = require("../dist/game/model/areas/AreaManager");
  const area = new TemplatedInstanceArea(CHUNKS, CHUNKS);
  for (let x = 0; x < CHUNKS; x++) for (let y = 0; y < CHUNKS; y++) for (let z = 0; z < 4; z++) {
    area.setChunk(z, x, y, { sourceChunkX: (FROM.x >> 3) + x, sourceChunkY: (FROM.y >> 3) + y, sourcePlane: z, rotation: 0 });
  }
  t.after(() => {
    s.player.setLocation(new s.core.Location(...EAST, 0));
    s.player.setArea(AreaManager.get(s.player.getLocation()));
    area.destroy();
  });
  const at = ([x, y]) => [area.getBaseX() + x - FROM.x, area.getBaseY() + y - FROM.y];
  s.player.moveTo(new s.core.Location(...at(EAST), 0));
  s.player.setArea(area);
  await s.ticks(3);
  /** The gate panels the client sees, on the map's tiles. */
  const gates = () => s.sdk.client.read.getNearbyLocs({ radius: 4 }).filter(({ name }) => name === "Gate")
    .map(({ id, x, y }) => `${id}@${x - area.getBaseX() + FROM.x},${y - area.getBaseY() + FROM.y}`).sort();
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const passable = (y, inArea = area) => {
    const [x, ty] = inArea ? at([3237, y]) : [3237, y];
    return RegionManager.canMove(x, ty, x - 1, ty, 0, 1, 1, inArea);
  };
  const click = async (id, tile, option) => { s.sdk.client.write.interactLoc(...at(tile), id, option); await s.ticks(4); };
  return { s, gates, passable, click };
}

for (const [half, id, tile] of [["one", 1558, [3236, 3296]], ["the other", 1560, [3236, 3295]]]) {
  test(`a double gate in an instance opens as one from ${half} half, and shuts again`, async (t) => {
    const { s, gates, passable, click } = await inCopy(t);
    assert.deepEqual(gates(), CLOSED);
    assert.deepEqual([passable(3295), passable(3296)], [false, false]);

    await click(id, tile, "Open");
    const open = gates();
    assert.deepEqual(open.map((gate) => gate.split("@")[0]), ["1559", "1567"], "both halves are swung open");
    assert.deepEqual([passable(3295), passable(3296)], [true, true]);
    assert.deepEqual([passable(3295, null), passable(3296, null)], [false, false], "the map's own gate stays shut");

    const [openId, openTile] = open[0].split("@");
    await click(Number(openId), openTile.split(",").map(Number), "Close");
    assert.deepEqual(gates(), CLOSED);
    assert.deepEqual([passable(3295), passable(3296)], [false, false]);

    // Opened a second time and left alone, it shuts by itself.
    await click(id, tile, "Open");
    assert.deepEqual(gates(), open);
    await s.ticks(505);
    assert.deepEqual(gates(), CLOSED);
    assert.deepEqual([passable(3295), passable(3296)], [false, false]);
  });
}
