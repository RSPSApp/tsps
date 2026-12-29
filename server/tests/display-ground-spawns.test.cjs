// Ground spawns that only show an item: a Take gives something else, or nothing, and the pile stays for everyone.
// Real plugins, cache, map and committed spawns; every click is a client message.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { GroundItemSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader");

h.key = "olafs_quest";
before(async () => {
  await h.setup([[2703, 10155], [3804, 3010], [3811, 2953], [3616, 3197], [3168, 2413], [3133, 2413], [3184, 3726], [2650, 3218], [3271, 3413]], { definitions: true });
  new GroundItemSpawnDefinitionLoader().load();
});
after(h.teardown);

const pile = (id, [x, y, z]) => ItemOnGroundManager.getGroundItem(null, id, new h.core.Location(x, y, z), null);
const has = (f, id) => f.player.getInventory().getAmount(id);
const texts = (f) => f.messages.map((message) => message.text);

async function run(f, message) {
  await f.connection.dispatch([message]);
  for (let i = 0; i < 6; i++) { h.tick(f); ItemOnGroundManager.process(); }
}
/** A player standing on the tile, past the login ticks and messages. */
function visitor(t, at) {
  const f = h.actor(t, { at });
  h.ticks(f, 3);
  f.messages.length = 0;
  return f;
}
const take = (f, itemId, [x, y]) => run(f, { type: "ground_item_action", itemId, x, y, option: "Take" });
async function grab(f, groundItemId, [x, y]) {
  const { Skill, Item, ItemIdentifiers, CacheDefinitions } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99);
  f.player.getSkillManager().setCurrentLevel(Skill.MAGIC, 99, false);
  for (const rune of [ItemIdentifiers.LAW_RUNE, ItemIdentifiers.AIR_RUNE]) f.player.getInventory().add(new Item(rune, 5), false);
  const spell = CacheDefinitions.getSpellByName("Telekinetic Grab");
  await run(f, { type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId, groundItemId, x, y });
  assert.equal(has(f, ItemIdentifiers.LAW_RUNE), 5, "no runes used");
}

test("Brine Rat Cavern rope: each take gives ordinary rope, the pile stays and can't be grabbed by magic", async (t) => {
  const PILE = 11046, ROPE = 954, at = [2703, 10155, 0];
  assert.equal(pile(ROPE, at), null, "no ordinary rope under it");
  const f = visitor(t, at);
  for (let i = 1; i <= 2; i++) {
    await take(f, PILE, at);
    assert.deepEqual([has(f, ROPE), has(f, PILE)], [i, 0]);
  }
  assert.deepEqual(texts(f), ["You pick up some rope.", "You pick up some rope."]);
  f.messages.length = 0;
  await grab(f, PILE, at);
  assert.deepEqual(texts(f), ["Oh dear, it looks like the salt air is interfering with the spell."]);
  assert.deepEqual([has(f, ROPE), has(f, PILE)], [2, 0]);
  assert.ok(pile(PILE, at), "still there");
});

test("Trouble Brewing's guides: a take gives the real guide, the display copy stays and can't be grabbed by magic", async (t) => {
  const DISPLAY = 8990, GUIDE = 8989;
  for (const at of [[3804, 3010, 0], [3811, 2953, 0]]) {
    assert.equal(pile(GUIDE, at), null, "no real guide beside it");
    const f = visitor(t, at);
    f.animations.length = f.calls.length = 0;
    await take(f, DISPLAY, at);
    assert.deepEqual([has(f, GUIDE), has(f, DISPLAY)], [1, 0]);
    assert.deepEqual(f.animations.map(({ id }) => id), [827]);
    assert.deepEqual(f.calls.filter(({ name }) => name === "sendSoundEffect").map(({ args }) => [args[0], args[2]]), [[2582, 30]]);
    await grab(f, DISPLAY, at);
    assert.deepEqual([has(f, GUIDE), has(f, DISPLAY)], [1, 0]);
    while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new h.core.Item(385, 1), false);
    f.messages.length = 0;
    await take(f, DISPLAY, at);
    assert.equal(has(f, GUIDE), 1, "no room for another");
    assert.equal(f.messages.length, 1);
    assert.ok(pile(DISPLAY, at), "still there");
  }
});

test("Meiyerditch's buckets: neither a take nor Telekinetic Grab gets one", async (t) => {
  for (const [id, ordinary, at] of [[9659, 1929, [3616, 3197, 0]], [9660, 1925, [3624, 3211, 0]]]) {
    assert.equal(pile(ordinary, at), null, "no ordinary bucket there");
    const f = visitor(t, at);
    f.animations.length = 0;
    await take(f, id, at);
    assert.deepEqual(texts(f), ["You really do not want to go anywhere near that! It stinks!"]);
    assert.deepEqual(f.animations, []);
    f.messages.length = 0;
    await grab(f, id, at);
    assert.deepEqual(texts(f), ["I really don't want to waste runes grabbing this item"]);
    assert.deepEqual([has(f, id), has(f, ordinary)], [0, 0]);
    assert.ok(pile(id, at), "still there");
  }
});

test("Varrock tea stall's display cup: taking it gets the Tea Seller's refusal and the cup stays (rsprox 3220)", async (t) => {
  const CUP = 1978, at = [3271, 3413, 0];
  assert.ok(pile(CUP, at), "the display cup is there");
  const f = visitor(t, at);
  await take(f, CUP, at);
  assert.equal(has(f, CUP), 0, "no cup taken");
  const shown = h.shown(f);
  assert.ok(shown, "the Tea Seller answers");
  assert.equal(shown.npcId, 8687);
  assert.match(shown.text, /Hey! Put that back! Those are for display only!/);
  assert.equal(f.player.getDialogueManager().getCurrent().expression, 614, "the angry head (chatang1), as at 3220 tick 1006");
  assert.ok(pile(CUP, at), "still there");
  await h.continueLine(f);
  // A cup of tea dropped elsewhere is an ordinary take.
  const droppedAt = [3270, 3413, 0];
  ItemOnGroundManager.registerLocation(f.player, new h.core.Item(CUP, 1), new h.core.Location(...droppedAt), null);
  for (let i = 0; i < 6; i++) { h.tick(f); ItemOnGroundManager.process(); }
  await take(f, CUP, droppedAt);
  assert.equal(has(f, CUP), 1, "the dropped cup can be taken");
  // Telekinetic Grab is not refused here: it behaves as on main (law spent, cup taken).
  const { Skill, Item, ItemIdentifiers, CacheDefinitions } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99);
  f.player.getSkillManager().setCurrentLevel(Skill.MAGIC, 99, false);
  for (const rune of [ItemIdentifiers.LAW_RUNE, ItemIdentifiers.AIR_RUNE]) f.player.getInventory().add(new Item(rune, 5), false);
  const spell = CacheDefinitions.getSpellByName("Telekinetic Grab");
  await run(f, { type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId, groundItemId: CUP, x: at[0], y: at[1] });
  assert.equal(has(f, ItemIdentifiers.LAW_RUNE), 4, "one law rune spent");
  assert.equal(has(f, CUP), 2, "the display cup is grabbed");
  assert.equal(pile(CUP, at), null, "the display cup is gone");
});

test("Trouble Brewing's guides: two takes in one tick give one guide, and the next take after the pickup animation gives another", async (t) => {
  const DISPLAY = 8990, GUIDE = 8989, at = [3804, 3010, 0];
  const f = visitor(t, at);
  const message = { type: "ground_item_action", itemId: DISPLAY, x: at[0], y: at[1], option: "Take" };
  f.animations.length = 0;
  await f.connection.dispatch([message, message]);
  for (let i = 0; i < 6; i++) { h.tick(f); ItemOnGroundManager.process(); }
  assert.equal(has(f, GUIDE), 1);
  await take(f, DISPLAY, at);
  assert.equal(has(f, GUIDE), 2, "free to take again once it has finished");
  assert.deepEqual(f.animations.map(({ id }) => id), [827, 827]);
});

test("the Summer Shore's keepsakes: neither a take nor Telekinetic Grab gets one", async (t) => {
  for (const [id, at] of [[31251, [3172, 2428, 0]], [31252, [3167, 2423, 0]], [31253, [3168, 2399, 0]], [31254, [3133, 2413, 1]]]) {
    assert.ok(pile(id, at), `${id} lies there`);
    const f = visitor(t, at);
    f.animations.length = 0;
    await take(f, id, at);
    assert.deepEqual(texts(f), ["You shouldn't go taking things without permission."], `${id}`);
    assert.deepEqual(f.animations, []);
    f.messages.length = 0;
    await grab(f, id, at);
    assert.deepEqual(texts(f), ["You can't cast this spell on that object."], `${id}`);
    assert.equal(has(f, id), 0);
    assert.ok(pile(id, at), "still there");
  }
});
