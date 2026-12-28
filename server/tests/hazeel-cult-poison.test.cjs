// Run after `yarn build`: node --test tests/hazeel-cult-poison.test.cjs
//
// Hazeel's side from Clivet's poison to his amulet, as rsprox.com d4cf049a51874054b417a1a712bddfcc (revision 243, a normal
// world) shows it: the gifts and the pour are item boxes, and Scruffy goes with the soup. Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeSound, encodeVarbit, encodeVarp } = require("../dist/net/protocol/ClientProtocol");
const { h, CARNILLEAN, HAZEEL, CAVE, HIDEOUT, setup, enter, own, sentAt, play } = require("./hazeel-cult-harness.cjs");

const ITEM_BOX = 193, QUEST_VARP = 223;
const SCRUFFY = 14779, GIVEN_POISON = 14782;
const RANGE = { objectId: 2859, x: 2538, y: 9699 };
const BY_THE_RANGE = [2538, 9698, 0];
const DECIDED = "Alright, I've made my decision.";
const DOG = 11979, DOG_TILE = [2562, 3278, 0];

before(setup);
after(h.teardown);

const amount = (f, item) => f.player.getInventory().getAmount(h.core.ItemIdentifiers[item]);
const poison = (f) => {
  const itemId = h.core.ItemIdentifiers.POISON;
  return { type: "item_on_object", ...RANGE, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: h.core.Inventory.INTERFACE_ID };
};
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();

test("Clivet's poison and his amulet come in item boxes", async (t) => {
  const f = enter(t, { stage: 3, at: CAVE });
  await h.talk(f, own(f, h.core.NpcIdentifiers.CLIVET));
  await play(f, [DECIDED, "I'll help you.", "Alright, how do I do it?"], (line) => line.text === "Clivet gives you some poison.");
  assert.deepEqual([chatbox(f), amount(f, "POISON")], [ITEM_BOX, 1]);
  assert.deepEqual(sentAt(f, encodeVarbit(GIVEN_POISON, 1)), [f.tick]);

  const g = enter(t, { side: HAZEEL, stage: 5, at: CAVE });
  await h.talk(g, own(g, h.core.NpcIdentifiers.CLIVET));
  await play(g, [], (line) => line.text === "Clivet gives you an amulet.");
  assert.deepEqual([chatbox(g), amount(g, "HAZEELS_MARK")], [ITEM_BOX, 1]);
});

test("pouring the poison: the stage, the sounds and the box on one tick, and Scruffy is gone", async (t) => {
  const f = enter(t, { side: HAZEEL, stage: 4, items: ["POISON"], at: BY_THE_RANGE });
  h.ticks(f, 2);
  await f.connection.dispatch([poison(f), poison(f)]);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "You pour the poison into the pot and it dissolves into the soup.");
  assert.deepEqual([chatbox(f), amount(f, "POISON"), h.stage(f)], [ITEM_BOX, 0, 5]);
  assert.deepEqual(sentAt(f, encodeVarp(QUEST_VARP, 5)), [f.tick]);
  assert.deepEqual(sentAt(f, encodeSound(3120, { loops: 3, delay: 0 })), [f.tick]);
  assert.deepEqual(sentAt(f, encodeSound(2401, { delay: 0 })), [f.tick]);
  assert.deepEqual(sentAt(f, encodeVarbit(SCRUFFY, 1)), [f.tick]);
});

test("walking away before the pour keeps the poison", async (t) => {
  const f = enter(t, { side: HAZEEL, stage: 4, items: ["POISON"], at: [2541, 9697, 0] });
  await f.connection.dispatch([poison(f)]);
  h.ticks(f, 1);
  f.player.moveTo(new h.core.Location(...CAVE));
  h.ticks(f, 6);
  assert.deepEqual([amount(f, "POISON"), h.stage(f), h.shown(f)], [1, 4, null]);
});

for (const [name, side, stage, text] of [
  ["a second poison", HAZEEL, 5, "You've already done enough poisoning."],
  ["the Carnilleans' helper", CARNILLEAN, 4, "You decide not to put poison in the food."],
]) {
  test(`${name} stays in the pack`, async (t) => {
    const f = enter(t, { side, stage, items: ["POISON"], at: BY_THE_RANGE });
    await f.connection.dispatch([poison(f)]);
    h.ticks(f, 4);
    assert.deepEqual([amount(f, "POISON"), h.stage(f), f.messages.at(-1)?.text], [1, stage, text]);
  });
}

test("Claus minds anything else used on his range, raw food included, and keeps nothing", async (t) => {
  const { core } = h;
  for (const item of ["RAW_SHRIMPS", "BUCKET", "TINDERBOX"]) {
    const f = enter(t, { side: HAZEEL, stage: 4, items: [item], at: BY_THE_RANGE });
    const itemId = core.ItemIdentifiers[item];
    await f.connection.dispatch([{ ...poison(f), itemId, slot: f.player.getInventory().getSlotForItemId(itemId) }]);
    h.ticks(f, 3);
    assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["Claus the Chef", "Oi - I don't want people messing around with my range!"], item);
    await h.continueLine(f);
    assert.deepEqual([h.shown(f), amount(f, item), h.stage(f)], [null, 1, 4], item);
  }
});

test("Inspect on the range names the soup, before the quest and after", async (t) => {
  for (const stage of [0, 5]) {
    const f = enter(t, { side: HAZEEL, stage, at: BY_THE_RANGE });
    await f.connection.dispatch([{ type: "object_option", id: RANGE.objectId, x: RANGE.x, y: RANGE.y, clickType: 1 }]);
    h.ticks(f, 3);
    assert.equal(h.shown(f)?.text, "A pot of soup is bubbling away on the range.");
  }
});

for (const [answer, poisonLeft, stage] of [["Yes.", 0, 5], ["No.", 1, 4]]) {
  test(`Inspect with the poison offers to pour it: ${answer}`, async (t) => {
    const f = enter(t, { side: HAZEEL, stage: 4, items: ["POISON"], at: BY_THE_RANGE });
    await f.connection.dispatch([{ type: "object_option", id: RANGE.objectId, x: RANGE.x, y: RANGE.y, clickType: 1 }]);
    h.ticks(f, 3);
    assert.equal(h.shown(f)?.text, "A pot of soup is bubbling away on the range.");
    await h.continueLine(f);
    await h.choose(f, answer);
    h.ticks(f, 3);
    assert.deepEqual([amount(f, "POISON"), h.stage(f)], [poisonLeft, stage]);
    assert.equal(h.shown(f)?.text ?? null, poisonLeft ? null : "You pour the poison into the pot and it dissolves into the soup.");
  });
}

test("Scruffy stands by the mansion until the poisoning, and has a grave once Alomone has sent the player on", (t) => {
  const spawn = require("../data/definitions/npc-spawns.json").find(({ id }) => id === DOG);
  assert.deepEqual([spawn.x, spawn.y, spawn.level, spawn.direction, spawn.wanderRadius], [...DOG_TILE, 6, 0]);
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const seen = (stage, side) => {
    const f = enter(t, { side, stage, at: HIDEOUT });
    h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player }); // as a login sends them
    const value = f.player.getPacketSender().getVarbit(SCRUFFY);
    const vars = { getVarp: () => 0, getVarbit: () => value };
    return [CacheDefinitions.resolveNpc(DOG, vars)?.id, CacheDefinitions.getObject(46904).transforms[value]];
  };
  const FLOWER = 46719, GRAVE = 46718, SCRUFFY_NPC = 12099;
  assert.deepEqual(seen(4, HAZEEL), [SCRUFFY_NPC, FLOWER]);
  assert.deepEqual(seen(5, HAZEEL), [undefined, FLOWER]);
  assert.deepEqual(seen(6, HAZEEL), [undefined, GRAVE]);
  assert.deepEqual(seen(9, HAZEEL), [undefined, GRAVE]);
  assert.deepEqual(seen(9, CARNILLEAN), [SCRUFFY_NPC, FLOWER]);
});
