// Run after `yarn build`: node --test tests/ogre-boat-still.test.cjs
// Recipe for Disaster (Skrach): the ogre boats stay at their docks, as in rsprox 243/970140 (6261 over ticks 1208-1234, 6260
// over ticks 1406-1453). The boat is 5x5 and lies in the water, so it can be boarded from the shore only at its own spot.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const SPAWNS = require("../data/definitions/npc-spawns.json");

h.key = "recipe_for_disaster";
before(() => h.setup([[2753, 3081], [2655, 2964]], { definitions: true }));
after(() => h.teardown());

for (const [name, id, shore, tile] of [["Karamja", 6261, [2760, 3081, 0], [2753, 3081]], ["Feldip", 6260, [2650, 2970, 0], [2655, 2964]]]) {
  test(`the ${name} boat stays put and is boarded from the shore`, async (t) => {
    const rows = SPAWNS.filter((row) => row.id === id);
    assert.deepEqual(rows.map((row) => [row.x, row.y, row.wanderRadius]), [[...tile, 0]]);
    const f = h.actor(t, { stage: 5, at: shore, attributes: { "recipe-for-disaster:skrach-progress": 100, "recipe-for-disaster:skrach-state": 0 } });
    h.ticks(f, 3);
    const boat = h.spawn(f, id, [rows[0].x, rows[0].y, 0]);
    h.ticks(f, 1);
    await h.talk(f, boat);
    assert.ok(h.shown(f), JSON.stringify(f.messages));
    assert.equal(f.messages.some(({ text }) => /can't reach/.test(text)), false);
  });
}