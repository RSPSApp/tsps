// Run after `yarn build`: node --test tests/tai-bwo-mask-talks.test.cjs
// The Tai Bwo Wannai villagers take a player in a broodoo tribal mask for the beast
// (Wiki transcripts, weaker evidence); real dispatch via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [3222, 3218, 0];
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

const FRIGHT = /Get away from me you beast|evil broodoo beast|It's a monster|Ahhhhhhhh!/;
const VILLAGERS = ["tbwcu_sharimika", "tbwcu_mamma_bufetta", "tbwcu_layleen", "tbwcu_karaday", "tbwcu_safta_doc",
  "tbwcu_fanellaman", "tbwcu_jagbakoba", "tbwcu_murcaily", "tbwcu_rionasta", "Timfraku"];

async function talkTo(t, name, head) {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0 });
  const id = name === "Timfraku" ? 4698 : h.core.CacheDefinitions.getNpcId(name);
  const npc = h.spawn(f, id, TILE);
  if (head !== null) f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(head, 1));
  return h.converse(f, () => h.talk(f, npc));
}

for (const name of VILLAGERS) {
  test(`${name} is frightened by a tribal mask`, async (t) => {
    const lines = await talkTo(t, name, 6337);
    assert.ok(lines.some((line) => FRIGHT.test(line)), JSON.stringify(lines));
  });
}

// Rionasta's and Timfraku's alternatives jump "above" to Dialogue 1's closing remark.
// (Safta Doc's and Sharimika's jump branches resolve to other shipped lines instead.)
test("every alternative ends on the player's mask remark", async (t) => {
  for (const name of ["tbwcu_rionasta", "Timfraku"]) {
    for (let index = 0; index < 4; index++) {
      t.mock.method(Math, "random", () => (index + 0.5) / 4);
      const lines = await talkTo(t, name, 6337);
      t.mock.restoreAll();
      assert.ok(lines.some((line) => FRIGHT.test(line)) && lines.some((line) => line.includes("big scary mask")),
        `${name} alternative ${index}: ${JSON.stringify(lines)}`);
    }
  }
});

test("every mask colour frightens them", async (t) => {
  for (const mask of [6335, 6339]) {
    const lines = await talkTo(t, "tbwcu_rionasta", mask);
    assert.ok(lines.some((line) => FRIGHT.test(line)), JSON.stringify(lines));
  }
});

test("control: no mask, or another hat, frightens nobody", async (t) => {
  for (const head of [null, 1155]) {
    for (const name of ["tbwcu_rionasta", "Timfraku"]) {
      const lines = await talkTo(t, name, head);
      assert.ok(lines.length > 0 && !lines.some((line) => FRIGHT.test(line)), JSON.stringify(lines));
    }
  }
});
