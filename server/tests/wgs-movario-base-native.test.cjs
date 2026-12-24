// Run after `yarn build`: node --test tests/wgs-movario-base-native.test.cjs
//
// Movario's base in While Guthix Sleeps with real clicks: the rune door (rsprox 226/01698) and the weights on the statue.
// Real Player, session, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const A = (name) => `while-guthix-sleeps:${name}`;
const MIND_RUNE = 558, RUNE_PLATEBODY = 1127, WEIGHT_1KG = 29527, WEIGHT_5KG = 29529;
const DOOR = [54089, [4210, 4974]], STATUE = [53934, [4182, 4956]];

before(async () => {
  h.key = "while_guthix_sleeps";
  await h.setup([[2519, 3248], [4180, 4954], [4210, 4981]], { definitions: true });
});
after(() => h.teardown());

function inBase(t, tile, attributes, items = []) {
  const f = h.actor(t, { stage: 100, at: [2519, 3248, 0], done: [], attributes, items });
  h.PM.emitCustomEvent("wgs:enter-movario", { player: f.player });
  h.tick(f);
  f.player.moveTo(new h.core.Location(...tile));
  h.ticks(f, 3);
  return f;
}
const position = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const varbits = (f, ...ids) => ids.map((id) => f.player.getPacketSender().getVarbit(id));
const carried = (f, id) => f.player.getInventory().getAmount(id);
async function useOn(f, itemId, [id, [x, y]]) {
  await h.dispatch(f, { type: "item_on_object", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), objectId: id, x, y });
  h.ticks(f, 3);
}

test("the rune goes into the door, and the next click opens it, then and later", async (t) => {
  const f = inBase(t, [4210, 4975, 0], { [A("door-rune")]: 5 }, [MIND_RUNE, RUNE_PLATEBODY]);
  await useOn(f, MIND_RUNE, DOOR);
  assert.match(h.shown(f)?.text, /^You slide the mind rune into a slot/);
  assert.equal(carried(f, MIND_RUNE), 0);
  assert.deepEqual([position(f), varbits(f, 9653, 10856)], [[4210, 4975, 0], [12, 4]]);
  await h.continueLine(f);
  for (let i = 0; i < 2; i++) {
    await h.clickObject(f, ...DOOR);
    assert.deepEqual([position(f), varbits(f, 9653)], [[4181, 4964, 0], [13]]);
    f.player.moveTo(new h.core.Location(4210, 4975, 0));
    h.ticks(f, 3);
  }
});

test("Inspect on the statue puts a weight on it and takes one of an older save's sum off", async (t) => {
  const f = inBase(t, [4182, 4955, 1], { [A("pressure-gauge")]: 12, [A("statue-weights")]: 5 }, [WEIGHT_1KG]);
  await h.converse(f, () => h.clickObject(f, ...STATUE), ["Add a weight to the statue.", "1kg weight."]);
  assert.deepEqual([carried(f, WEIGHT_1KG), varbits(f, 10936, 10935, 10937)], [0, [12, 2, 6]]);
  await h.converse(f, () => h.clickObject(f, ...STATUE), ["Remove a weight from the statue.", "5kg weight."]);
  assert.deepEqual([carried(f, WEIGHT_5KG), varbits(f, 10936, 10935, 10937)], [1, [12, 1, 1]]);
});