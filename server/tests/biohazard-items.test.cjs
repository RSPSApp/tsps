// Run after `yarn build`: node --test tests/biohazard-items.test.cjs
//
// What Biohazard's people hand out and take back, as public rsprox.com recordings on normal worlds and the Wiki's item
// pages have it (named at each test). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PLAYER_AT = [2591, 3338, 0], NPC_AT = [2592, 3338, 0];
let I, N;

before(async () => {
  h.key = "biohazard";
  await h.setup([[2591, 3338], [2562, 3301]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N } = h.core);
});
after(() => h.teardown());

function actor(t, stage, items = [], at = PLAYER_AT) {
  return h.actor(t, { at, stage, done: ["plague_city"], items });
}
const meet = (f, npc) => h.spawn(f, npc, NPC_AT);
const slots = (f) => f.player.getInventory().getItems().map((item) => (item?.getId?.() > 0 ? item.getId() : 0));
const carried = (f, id) => f.player.getInventory().getAmount(id);

// 3dbbd0ed20244e8bbb768da411822849 t1011
test("Elena's vials and sample land in live's order, the first in the distillator's slot", async (t) => {
  const f = actor(t, 7, [I.LOBSTER, I.DISTILLATOR, I.LOBSTER]);
  const elena = meet(f, N.ELENA_2);
  await h.converse(f, () => h.talk(f, elena));
  assert.deepEqual(slots(f).slice(0, 6), [I.LOBSTER, I.LIQUID_HONEY, I.LOBSTER, I.ETHENEA, I.SULPHURIC_BROLINE, I.PLAGUE_SAMPLE]);
  assert.equal(h.stage(f), 10);
});

/** Two copies carried and two banked, on top of what the actor holds. */
function hoard(f, ids) {
  for (const id of ids) {
    while (carried(f, id) < 2) f.player.getInventory().add(new h.core.Item(id, 1), false);
    f.player.getBank(0).adds(id, 2);
  }
}
const left = (f, ids) => ids.map((id) => [carried(f, id), f.player.getBank(0).getAmount(id)]);
const wear = (f, slot, id) => f.player.getEquipment().setItem(slot, new h.core.Item(id, 1));

test("Elena takes every distillator, carried and banked (Wiki, Distillator)", async (t) => {
  const f = actor(t, 7);
  hoard(f, [I.DISTILLATOR]);
  const elena = meet(f, N.ELENA_2);
  await h.converse(f, () => h.talk(f, elena));
  assert.deepEqual([h.stage(f), ...left(f, [I.DISTILLATOR])], [10, [0, 0]]);
});

test("a vial given to the courier who will bring it takes the bank's copies, and no other gift does (Wiki, the vials)", async (t) => {
  const NAMES = { [I.ETHENEA]: "ethenea", [I.LIQUID_HONEY]: "liquid honey", [I.SULPHURIC_BROLINE]: "sulphuric broline" };
  for (const [npc, vial, banked] of [
    [N.DA_VINCI, I.ETHENEA, 0], [N.CHANCY, I.LIQUID_HONEY, 0], [N.HOPS, I.SULPHURIC_BROLINE, 0], [N.CHANCY, I.ETHENEA, 2],
  ]) {
    const f = actor(t, 12);
    hoard(f, [vial]);
    const courier = meet(f, npc);
    await h.converse(f, () => h.talk(f, courier), [`You give him the vial of ${NAMES[vial]}...`]);
    assert.deepEqual(left(f, [vial]), [[1, banked]], NAMES[vial]);
  }
});

test("Guidor's test takes every copy: the vials carried, the sample and the paper from the bank too (Wiki)", async (t) => {
  const f = actor(t, 12);
  const vials = [I.ETHENEA, I.LIQUID_HONEY, I.SULPHURIC_BROLINE], papers = [I.PLAGUE_SAMPLE, I.TOUCH_PAPER];
  hoard(f, [...vials, ...papers]);
  wear(f, h.core.Equipment.BODY_SLOT, I.PRIEST_GOWN);
  wear(f, h.core.Equipment.LEG_SLOT, I.PRIEST_GOWN_3);
  const guidor = meet(f, N.GUIDOR);
  await h.converse(f, () => h.talk(f, guidor), ["I've come to ask your assistance in stopping a plague."]);
  assert.equal(h.stage(f), 14);
  assert.deepEqual(left(f, vials), [[0, 2], [0, 2], [0, 2]]);
  assert.deepEqual(left(f, papers), [[0, 0], [0, 0]]);
});

test("King Lathas's reward takes every cage key, carried and banked (Wiki, Key (Biohazard))", async (t) => {
  const f = actor(t, 15);
  hoard(f, [I.KEY_2]);
  const king = meet(f, N.KING_LATHAS);
  await h.converse(f, () => h.talk(f, king));
  assert.deepEqual([h.stage(f), ...left(f, [I.KEY_2])], [16, [0, 0]]);
});

test("throwing the feed takes every copy, and the cupboard gives no more, even to a full backpack (Wiki, Bird feed)", async (t) => {
  const f = actor(t, 2, [], [2563, 3301, 0]);
  hoard(f, [I.BIRD_FEED]);
  await h.clickObject(f, 37328, [2562, 3301]);
  assert.match(h.shown(f)?.text ?? "nothing", /^You throw a handful of seeds onto the watchtower\./);
  assert.deepEqual([h.stage(f), ...left(f, [I.BIRD_FEED])], [3, [0, 0]]);
  for (const filled of [0, 28]) {
    const g = actor(t, 3, Array(filled).fill(I.LOBSTER), [2611, 3325, 0]);
    h.core.ObjectManager.register(new h.core.GameObject(2057, new h.core.Location(2611, 3326, 0), 10, 1, null), true);
    await h.clickObject(g, 2057, [2611, 3326], 1);
    const said = [];
    while (h.shown(g)) { said.push(h.shown(g).text); await h.continueLine(g); }
    assert.deepEqual(said, ["The cupboard is full of bird feed.", "I don't need any more bird feed."]);
    assert.equal(carried(g, I.BIRD_FEED), 0);
  }
});

test("the feed's own Throw works beside the watchtower, and is refused anywhere else (Wiki)", async (t) => {
  const cast = (f) => h.dispatch(f, { type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(I.BIRD_FEED), itemId: I.BIRD_FEED, option: "Throw" });
  for (const [at, says, stage, feed] of [
    [[2563, 3301, 0], /^You throw a handful of seeds onto the watchtower\./, 3, 0],
    [PLAYER_AT, /^I probably shouldn't waste it by throwing it here\.$/, 2, 1],
  ]) {
    const f = actor(t, 2, [I.BIRD_FEED], at);
    await cast(f);
    assert.match(h.shown(f)?.text ?? "nothing", says);
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
    assert.deepEqual([h.stage(f), carried(f, I.BIRD_FEED)], [stage, feed]);
  }
});

test("Chancy's cut lands at the player's feet when the backpack is full (Wiki)", async (t) => {
  for (const full of [false, true]) {
    const f = h.actor(t, { at: PLAYER_AT, stage: 12, done: ["plague_city"], items: full ? Array(28).fill(I.LOBSTER) : [], attributes: { "biohazard:given-vials": `chancy:${I.ETHENEA}` } });
    const chancy = meet(f, N.CHANCY_2);
    await h.converse(f, () => h.talk(f, chancy), ["You have no idea what you have just done!"]);
    const ground = h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), I.COINS, new h.core.Location(...PLAYER_AT), null);
    assert.deepEqual([carried(f, I.COINS), ground?.getItem().getAmount() ?? 0], full ? [0, 10] : [10, 0]);
  }
});
