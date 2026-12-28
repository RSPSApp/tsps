// Run after `yarn build`: node --test tests/dragon-slayer-ii-map-pieces-full-pack.test.cjs
// Dragon Slayer II: searching for the Fossil Island map pieces with a full pack. The pieces that do not fit stay behind, and
// the search does not call them collected.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "dragon_slayer_ii";
const BRIAR = 29914, AT = [3764, 3861];
const COLLECTED = /already collected all the map pieces/;
before(() => h.setup([[3764, 3861]], { definitions: true }));
after(() => h.teardown());

test("a full pack leaves the rest of the hook briar's pieces to be found", async (t) => {
  const f = h.actor(t, { stage: 5, at: [3764, 3860, 0], items: Array(26).fill(1511) });
  const search = async () => {
    const from = f.messages.length;
    await h.clickObject(f, BRIAR, AT);
    h.ticks(f, 3);
    return f.messages.slice(from).map(({ text }) => text);
  };
  assert.ok((await search()).some((text) => /find 2 map pieces/.test(text)));
  const full = await search();
  assert.ok(full.some((text) => /empty inventory space/.test(text)), JSON.stringify(full));
  assert.equal(full.some((text) => COLLECTED.test(text)), false, JSON.stringify(full));

  f.player.getInventory().deleteNumber(1511, 5);
  assert.ok((await search()).some((text) => /find 5 map pieces/.test(text)));
  assert.ok((await search()).some((text) => COLLECTED.test(text)));
});