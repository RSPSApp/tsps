// From server/ after `yarn build`: node --test tests/spirits-elid-capture.test.cjs
//
// Spirits of the Elid as public recordings on normal worlds play it (rsprox.com, revision 243, December 2026;
// docs/quests/spirits-of-the-elid/README.md): 3bcd4d934dca449cb8999543ee016750, 090b26996c5d49af911eafc5632da7ea and
// 3b14d17c959d451686c0a768c7e28eab. Real packets, every plugin, the cache map and the server's boot order.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const ANCESTRAL_KEY = 6792, BALLAD = 6793, ROBE_TOP = 6786, ROBE_BOTTOM = 6787;
const INVISWALL = 38848;
const BITS = "quest.spirits_of_the_elid.bits";
const ALL_BITS = 0b1111111;

before(async () => {
  h.key = "spirits_of_the_elid";
  // These ticks land stars; none may reach the world's own save.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[3354, 9558], [3347, 9533], [3371, 9311], [3424, 2930], [3371, 3129], [3374, 2905]], { definitions: true });
});
after(h.teardown);

const tileOf = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const locAt = ([x, y], type = 0) => h.core.MapObjects.getType(new h.core.Location(x, y, 0), type, null)?.getId() ?? null;
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const said = (f) => f.messages.map((m) => m.text).filter((text) => !/music track/.test(text));

function actor(t, options) {
  const f = h.actor(t, { done: [], items: [], ...options });
  // The first tick unlocks the area's music; what follows is the test's own.
  h.tick(f);
  f.sounds = [];
  const sender = f.player.getPacketSender();
  const send = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { f.sounds.push({ tick: f.tick, id }); return send(id, ...rest); };
  const effect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { f.sounds.push({ tick: f.tick, id }); return effect(id, ...rest); };
  return f;
}

function wear(f, top = ROBE_TOP, bottom = ROBE_BOTTOM) {
  const { Equipment, Item } = h.core;
  if (top) f.player.getEquipment().setItem(Equipment.BODY_SLOT, new Item(top, 1));
  if (bottom) f.player.getEquipment().setItem(Equipment.LEG_SLOT, new Item(bottom, 1));
}

const click = (f, id, [x, y], clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);

/** Clicks a door and follows it: where the player ends, and what stood on the watched tiles while it was open. */
async function walkThrough(f, id, door, watched) {
  await click(f, id, door);
  let open = null, openTicks = 0;
  for (let i = 0; i < 8; i++) {
    h.tick(f);
    if (locAt(door) === INVISWALL) {
      openTicks++;
      open ??= watched.map((tile) => locAt(tile));
    }
  }
  return { at: tileOf(f), open, openTicks };
}

// [name, loc, its tile, from, to, the leaves' tiles, what stands there while open, sound]
// 3bcd4d93 t1012-1014, t1280-1282, t1086-1088/1104-1106, t1161-1163/1180-1182, t1249-1251/1265-1267, t1669-1671/1762-1764
const DOORS = [
  ["ancestral", 10427, [3353, 9544], [3353, 9543], [3353, 9545], [[3353, 9545], [3354, 9544], [3354, 9545]], [10428, INVISWALL, 10430], 62],
  ["ancestral (mirror)", 10429, [3354, 9544], [3354, 9543], [3354, 9545], [[3353, 9545], [3354, 9545]], [10428, 10430], 62],
  ["lake", 10423, [3354, 9558], [3354, 9557], [3354, 9559], [[3354, 9559], [3355, 9558], [3355, 9559]], [10424, INVISWALL, 10426], 62],
  ["lake (mirror)", 10425, [3355, 9558], [3355, 9557], [3355, 9559], [[3354, 9559], [3355, 9559]], [10424, 10426], 62],
  ["white golem's", 10420, [3365, 9542], [3365, 9543], [3365, 9542], [[3365, 9543]], [10422], 62],
  ["grey golem's", 10421, [3374, 9547], [3373, 9547], [3374, 9547], [[3373, 9547]], [10422], 62],
  ["black golem's", 10419, [3372, 9556], [3371, 9556], [3372, 9556], [[3371, 9556]], [10422], 62],
  ["genie's", 10431, [3371, 9312], [3371, 9311], [3371, 9313], [[3371, 9313]], [10432], 56],
];

for (const [name, id, door, from, to, watched, leaves, sound] of DOORS) {
  test(`the ${name} door is walked through, both ways, and is shut again two ticks later`, async (t) => {
    const f = actor(t, { stage: 27, at: [...from, 0], items: [ANCESTRAL_KEY, BALLAD], attributes: { [BITS]: ALL_BITS } });
    wear(f);
    const back = String(to) === String(door) ? from : door; // out of a door that closes the far edge of its own tile
    for (const [start, end] of [[from, to], [to, back]]) {
      assert.deepEqual(tileOf(f), start);
      const passed = await walkThrough(f, id, door, watched);
      assert.deepEqual(passed, { at: end, open: leaves, openTicks: 2 });
      assert.equal(locAt(door), id, "shut");
    }
    assert.deepEqual(f.sounds.map((entry) => entry.id), [sound, sound]);
  });
}

test("the ancestral door, clicked or with the key used on it: the message, stage 27 and the step on one tick", async (t) => {
  for (const use of [false, true]) {
    const f = actor(t, { stage: 25, at: [3353, 9543, 0], items: [ANCESTRAL_KEY, BALLAD] });
    wear(f);
    if (use) await f.connection.dispatch([{ type: "inventory_use_on", slot: 0, itemId: ANCESTRAL_KEY, target: { kind: "loc", id: 10427, x: 3353, y: 9544 } }]);
    else await click(f, 10427, [3353, 9544]);
    for (let i = 0; i < 6 && h.stage(f) === 25; i++) h.tick(f);
    assert.equal(h.stage(f), 27);
    assert.deepEqual(said(f), ["You use your ancestral key to unlock the doors."]);
    assert.equal(locAt([3353, 9544]), INVISWALL);
    h.ticks(f, 3);
    assert.deepEqual(tileOf(f), [3353, 9545]);
  }
});

test("the ancestral door stays shut without the key, the robes or the ballad", async (t) => {
  const cases = [
    [[BALLAD], [ROBE_TOP, ROBE_BOTTOM], /^The door appears to be locked\.$/],
    [[ANCESTRAL_KEY, BALLAD], [ROBE_TOP, null], /seems to fit the lock perfectly/],
    [[ANCESTRAL_KEY, BALLAD], [null, ROBE_BOTTOM], /seems to fit the lock perfectly/],
    [[ANCESTRAL_KEY], [ROBE_TOP, ROBE_BOTTOM], /seems to fit the lock perfectly/],
  ];
  for (const [items, robes, refusal] of cases) {
    const f = actor(t, { stage: 25, at: [3353, 9543, 0], items });
    wear(f, ...robes);
    await click(f, 10427, [3353, 9544]);
    h.ticks(f, 6);
    assert.ok(tileOf(f)[1] <= 9544, String(tileOf(f)));
    assert.equal(h.stage(f), 25);
    // The locked door is a game message, the lock's line a box (rsprox.net 3023 t308, t13).
    const boxed = f.said.filter((line) => line.who === "StatementDialogue").map((line) => line.text);
    assert.ok(said(f).some((text) => refusal.test(text)), JSON.stringify(said(f))); // a box's words go to the chat too
    assert.equal(boxed.some((text) => refusal.test(text)), items.includes(ANCESTRAL_KEY), JSON.stringify(f.said));
  }
});

test("the lake doors stay locked until the last channel is clear, then set stage 30", async (t) => {
  const f = actor(t, { stage: 27, at: [3354, 9557, 0], attributes: { [BITS]: ALL_BITS & ~(1 << 6) } });
  await click(f, 10423, [3354, 9558]);
  h.ticks(f, 6);
  assert.deepEqual([h.stage(f), said(f)], [27, ["The door is locked."]]);
  assert.ok(tileOf(f)[1] <= 9558);
  f.player.setAttribute(BITS, ALL_BITS);
  await click(f, 10423, [3354, 9558]);
  h.ticks(f, 6);
  assert.deepEqual([h.stage(f), tileOf(f)], [30, [3354, 9559]]);
});

test("the Water Ravine Dungeon can be walked from the rope to the spirits, one door at a time", async (t) => {
  const f = actor(t, { stage: 25, at: [3349, 9536, 0], items: [ANCESTRAL_KEY, BALLAD], attributes: { [BITS]: ALL_BITS } });
  wear(f);
  for (const [id, door, beyond] of [[10427, [3353, 9544], [3353, 9545]], [10419, [3372, 9556], [3372, 9556]],
    [10419, [3372, 9556], [3371, 9556]], [10423, [3354, 9558], [3354, 9559]]]) {
    await click(f, id, door);
    for (let i = 0; i < 40 && String(tileOf(f)) !== String(beyond); i++) h.tick(f);
    assert.deepEqual(tileOf(f), beyond, `through ${id}`);
    h.ticks(f, 3);
  }
});
