// Run after `yarn build`: node --test tests/kings-ransom-finale.test.cjs
// King's Ransom: the keep's stairs and doors, Cromperty, the fortress and the ending (recording local 1003265, t2593-3830).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { h, converse, actor, tile, varbit, varbits, has, says, npcsOf, assertRestored, until } = require("./kings-ransom-harness.cjs");

const SCROLL = 4428, GRAIL = 19, GRANITE = 6979, RING_OF_STONE = 6583, HELM = 1139, CHAIN = 1101, LAMP = 11679;
const BLACK = { helm: 1165, body: 1125, legs: 1077 }, HERALDIC_HELM = 7332;
const STATUE = [25943, [1867, 4233]];

before(() => h.setup([[1696, 4262], [2763, 3401], [1867, 4233], [3016, 3516], [2763, 3513]]));
after(() => h.teardown());

const wear = (f, { helm, body, legs }) => {
  const { Equipment, Item } = h.core;
  for (const [slot, id] of [[Equipment.HEAD_SLOT, helm], [Equipment.BODY_SLOT, body], [Equipment.LEG_SLOT, legs]]) if (id) f.player.getEquipment().setItem(slot, new Item(id, 1));
};

for (const [from, loc, at, to] of [
  [[1695, 4258, 0], 25786, [1695, 4259], [1695, 4262, 1]], [[1696, 4258, 0], 25786, [1695, 4259], [1696, 4262, 1]],
  [[1695, 4252, 1], 25786, [1695, 4253], [1695, 4256, 2]], [[1695, 4256, 2], 25787, [1695, 4254], [1695, 4252, 1]],
  [[1696, 4262, 1], 25787, [1695, 4260], [1696, 4258, 0]],
]) {
  test(`keep stairs ${loc} from ${from} to ${to}`, async (t) => {
    const f = actor(t, 65, from);
    await h.clickObject(f, loc, at);
    h.ticks(f, 3);
    assert.deepEqual(tile(f), to);
  });
}

test("the keep's ladder, its outer door, and Morgan on the way back in", async (t) => {
  const f = actor(t, 65, [1695, 4262, 0]);
  await h.clickObject(f, 25662, [1696, 4262]);
  assert.equal(h.shown(f)?.text, "Why would you want to go back to jail?");
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(1690, 4257, 0));
  h.ticks(f, 2);
  await h.clickObject(f, 71, [1689, 4257]);
  h.ticks(f, 3);
  assert.deepEqual(tile(f), [2763, 3401, 0]);
  await h.clickObject(f, 72, [2763, 3401]);
  await until(f, () => tile(f)[0] === 1905);
});

test("Mordred answers once, then fights", async (t) => {
  const f = actor(t, 65, [1696, 4257, 2]);
  const mordred = h.spawn(f, 3527, [1696, 4258, 2]);
  const said = await converse(f, () => h.talk(f, mordred));
  assert.deepEqual(said, ["Sir Mordred: You DARE to invade MY stronghold?!?! Have at thee knave!!!"]);
  assert.equal(mordred.getCombat().getTarget() === f.player, true);
});

test("Cromperty: the scroll on its line, the stage on the last, and another when it is lost", async (t) => {
  const f = actor(t, 70, [2684, 3323, 0]);
  const wizard = h.spawn(f, 8480, [2684, 3324, 0]);
  await converse(f, () => h.talk(f, wizard));
  assert.deepEqual([has(f, SCROLL), varbit(f, 3893), h.stage(f)], [1, 1, 75]);
  const again = await converse(f, () => h.talk(f, wizard));
  assert.ok(!again.at(-1).includes("lost the scroll"), again.at(-1));
  await h.choose(f, "Never mind.");
  await converse(f, () => {});
  f.player.getInventory().deleteNumber(SCROLL, 1);
  await converse(f, () => h.talk(f, wizard), ["I seem to have lost the scroll you gave me; could I have another?"]);
  assert.equal(has(f, SCROLL), 1);
});

test("Cromperty: a scroll the player already has is noticed, and none is handed over", async (t) => {
  const f = actor(t, 70, [2684, 3323, 0], { items: [SCROLL] });
  const said = await converse(f, () => h.talk(f, h.spawn(f, 8480, [2684, 3324, 0])));
  assert.ok(said.some((l) => l.endsWith("Oh, it looks like you still have the scroll I gave you.")));
  assert.ok(!said.some((l) => l.endsWith("There you go.")));
  assert.deepEqual([has(f, SCROLL), h.stage(f)], [1, 75]);
});

test("the fortress wall opens for a Black Knight and nobody else", async (t) => {
  const push = (f) => h.clickObject(f, 2341, [3016, 3517]);
  const plain = actor(t, 75, [3016, 3516, 0]);
  await push(plain);
  assert.equal(h.shown(plain)?.text, "Hey, what are you doing? You can't go in there.");
  const heraldic = actor(t, 75, [3016, 3516, 0]);
  wear(heraldic, { ...BLACK, helm: HERALDIC_HELM });
  await push(heraldic);
  assert.equal(h.shown(heraldic)?.text, "Hey, what are you doing? You can't go in there.");
  const robed = actor(t, 75, [3016, 3516, 0]);
  wear(robed, { helm: 1017, body: 426, legs: 428 });
  await push(robed);
  assert.equal(h.shown(robed)?.text, "Hey, what are you doing? You can't go in there.", "robes pass on permanent Deadman alone");
  const knight = h.spawn(plain, 4331, [3014, 3516, 0]);
  await h.continueLine(plain);
  await push(plain);
  assert.equal(knight.getCombat().getTarget() === plain.player, true);
  assert.deepEqual(tile(plain), [3016, 3516, 0]);
  const inside = actor(t, 75, [3016, 3518, 0]);
  await push(inside);
  assert.ok(says(inside, "You push against the wall. You find a secret passage."), "nobody is kept in");
  // Plain, trimmed, gold-trimmed, elite, and a plateskirt (Wiki, items required).
  for (const [helm, body, legs] of [[1165, 1125, 1077], [2587, 2583, 2585], [2595, 2591, 2593], [29560, 29562, 29564], [1165, 1125, 1089]]) {
    const dressed = actor(t, 75, [3016, 3516, 0]);
    wear(dressed, { helm, body, legs });
    await push(dressed);
    assert.ok(says(dressed, "You push against the wall. You find a secret passage."), `helm ${helm}, legs ${legs}`);
  }
});

test("freeing the King: the price, the scene and the stage", async (t) => {
  const f = actor(t, 75, [1867, 4234, 0], { items: [SCROLL, GRAIL] });
  await h.clickObject(f, ...STATUE);
  assert.equal(h.shown(f)?.text, "I don't have everything necessary to cast the spell.");
  await h.continueLine(f);
  f.player.getInventory().adds(GRANITE, 1);
  await h.clickObject(f, ...STATUE);
  await until(f, () => npcsOf(f, 5871).length === 1, 20);
  assert.deepEqual([SCROLL, GRAIL, GRANITE].map((id) => has(f, id)), [0, 0, 0]);
  assert.ok(f.calls.some((c) => c.name === "sendJingle" && c.args[0] === 271));
  h.ticks(f, 30);
  assert.deepEqual([tile(f), h.stage(f), npcsOf(f, 5871).length], [[1867, 4234, 0], 80, 0]);
  assertRestored(f);
});

test("a ring of stone stands in for the granite", async (t) => {
  const f = actor(t, 75, [1867, 4234, 0], { items: [SCROLL, GRAIL, GRANITE, RING_OF_STONE] });
  await h.clickObject(f, ...STATUE);
  h.ticks(f, 34);
  assert.deepEqual([has(f, GRANITE), has(f, RING_OF_STONE), h.stage(f)], [1, 1, 80]);
});

test("a logout in the King's scene is saved in the cellar with him freed", async (t) => {
  const f = actor(t, 75, [1867, 4234, 0], { items: [SCROLL, GRAIL, GRANITE] });
  await h.clickObject(f, ...STATUE);
  await until(f, () => h.stage(f) === 80, 20);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(tile(f), [1867, 4234, 0]);
});

test("the disguise, the ladder and the reward, once", async (t) => {
  const f = actor(t, 80, [1867, 4234, 0], { items: [HELM, SCROLL] });
  const king = h.spawn(f, 4339, [1867, 4235, 0]);
  await converse(f, () => h.talk(f, king));
  assert.deepEqual([has(f, HELM), varbit(f, 3888)], [1, 80]);
  f.player.getInventory().adds(CHAIN, 1);
  await converse(f, () => h.talk(f, king));
  assert.deepEqual([has(f, HELM), has(f, CHAIN), varbit(f, 3888), h.stage(f)], [0, 0, 85, 80]);
  f.player.moveTo(new h.core.Location(3016, 3518, 0));
  h.ticks(f, 2);
  await h.clickObject(f, 25843, [3016, 3519]);
  assert.equal(h.shown(f)?.text, "I should go meet King Arthur at Camelot. He should have escaped by now.");
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(2763, 3513, 0));
  h.ticks(f, 2);
  const arthur = h.spawn(f, 3531, [2764, 3513, 0]);
  await converse(f, () => h.talk(f, arthur));
  assert.deepEqual([h.stage(f), varbit(f, 3888), has(f, LAMP), has(f, SCROLL), varbit(f, 3889)], [85, 90, 1, 0, 2]);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  await converse(f, () => h.talk(f, arthur));
  assert.equal(has(f, LAMP), 1);
});

test("a relog keeps the evidence, the window, the pockets and the disguise", (t) => {
  const f = actor(t, 80, [1867, 4234, 0], { attributes: { "quest.kings_ransom.window": 1, "quest.kings_ransom.handouts": 8, "quest.kings_ransom.scroll-given": 1, "quest.kings_ransom.disguise-given": true } });
  f.calls.length = 0;
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([3890, 3889, 3918, 3893].map((id) => varbit(f, id)), [1, 1, 1, 1]);
});

test("Merlin, once the Waves are won: the respawn there and back, and his story (recording local 1003266, t4416-4460)", async (t) => {
  const f = actor(t, 90, [2764, 3504, 1], { attributes: { "knight-waves:wave": 8 } });
  h.PM.emitCustomEvent("respawn-point:grant", { player: f.player, key: "camelot", set: false });
  const merlin = h.spawn(f, 4059, [2764, 3505, 1]);
  const talk = (...picks) => converse(f, () => h.talk(f, merlin), picks);
  const POINT = "I hear you are ready for a new respawn point.";
  let said = await talk(POINT, "Actually, no thanks. I like my respawn point.");
  assert.ok(said.at(-1).includes("Well then, leave me to my business."), JSON.stringify(said));
  assert.notEqual(varbit(f, 3910), 1);
  said = await talk(POINT, "Yes, I'm sure.");
  assert.ok(said.some((l) => l.includes("change my respawn point back to Camelot?")) && said.at(-1).includes("You have chosen...sensibly."), JSON.stringify(said));
  assert.equal(varbit(f, 3910), 1);
  said = await talk(POINT, "Yes, I'm sure.");
  assert.ok(said.some((l) => l.includes("change my respawn point back to Lumbridge?")) && said.at(-1).includes("Your presence will be missed here."), JSON.stringify(said));
  assert.equal(varbit(f, 3910), 0);
});
