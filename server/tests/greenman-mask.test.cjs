// Run after `yarn build`: node --test tests/greenman-mask.test.cjs
// Greenman mask styles by real clicks (Wiki: Greenman mask, Transcript:Greenman mask; the cache's greenman_mask rows).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");

const TILE = [3222, 3230];
let core, I, C;
before(async () => { ({ core } = await World.start([TILE])); I = core.ItemIdentifiers; C = core.CacheDefinitions; });
after(() => World.stop());

const STYLES = [["NORMAL", "LEAVES", "normal tree leaves"], ["OAK", "OAK_LEAVES", "oak leaves"], ["WILLOW", "WILLOW_LEAVES", "willow leaves"],
  ["MAPLE", "MAPLE_LEAVES", "maple leaves"], ["YEW", "YEW_LEAVES", "yew leaves"], ["MAGIC", "MAGIC_LEAVES", "magic leaves"]];
const maskOf = (style) => I[`GREENMAN_MASK_${style}_`];
const has = (it, id) => it.getInventory().getAmount(id);

function holding(t, ...items) {
  const it = World.player(t, TILE);
  for (const [id, amount = 1] of items) it.getInventory().adds(id, amount);
  const sender = it.getPacketSender(), send = sender.sendString;
  it.boxes = [];
  sender.sendString = (...args) => { it.boxes.push(args[0]); return send.apply(sender, args); };
  return it;
}
/** Uses one item on another, as the client sends it. */
async function use(it, id, otherId) {
  const slot = (item) => it.getInventory().getSlotForItemId(item);
  await World.send(it, { type: "inventory_use_on", slot: slot(id), itemId: id, target: { kind: "inventory", slot: slot(otherId), itemId: otherId } });
  World.tick(1);
}
const said = (it, text) => it.boxes.includes(text);
function proceed(it) { it.getDialogueManager().advance(); World.tick(1); }
/** The player's save file, as text, read back into a new player who then logs in. */
function relog(t, it) {
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(it), codec.replacer.bind(codec));
  const back = World.player(t, TILE);
  codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(back);
  PluginManager.emitPlayerLogin({ player: back, username: back.getUsername() });
  return back;
}
const answer = (it, option) => assert.equal(it.getDialogueManager().handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, option), true, "the question is open");

test("300 leaves unlock each style, change the mask and give 20 Fletching experience", async (t) => {
  for (const [style, leaves, name] of STYLES) {
    const it = holding(t, [I.GREENMAN_MASK], [I[leaves], 301]);
    const xp = it.getSkillManager().getExperience(core.Skill.FLETCHING);
    await use(it, I[leaves], I.GREENMAN_MASK);
    assert.ok(said(it, "You <col=7f0000>cannot get your leaves back</col> once they are used on the mask."), name);
    proceed(it);
    assert.equal(has(it, I[leaves]), 301, "nothing is taken before the answer");
    answer(it, 1);
    assert.deepEqual([has(it, maskOf(style)), has(it, I.GREENMAN_MASK), has(it, I[leaves])], [1, 0, 1], name);
    assert.ok(said(it, "Your greenman mask takes another form."));
    assert.equal(it.getSkillManager().getExperience(core.Skill.FLETCHING) - xp, 20, name);
  }
});

test("299 leaves, No, and a style already unlocked take nothing", async (t) => {
  for (const [, leaves, name] of STYLES) {
    const it = holding(t, [I.GREENMAN_MASK], [I[leaves], 299]);
    await use(it, I.GREENMAN_MASK, I[leaves]);
    assert.ok(said(it, `You need <col=7f0000>300</col> ${name} in order to unlock this version of the mask.`), name);
    assert.deepEqual([has(it, I.GREENMAN_MASK), has(it, I[leaves])], [1, 299]);
  }
  const it = holding(t, [I.GREENMAN_MASK], [I.OAK_LEAVES, 900]);
  await use(it, I.OAK_LEAVES, I.GREENMAN_MASK);
  proceed(it);
  answer(it, 2);
  assert.deepEqual([has(it, I.GREENMAN_MASK), has(it, I.OAK_LEAVES)], [1, 900]);
  await use(it, I.OAK_LEAVES, I.GREENMAN_MASK);
  proceed(it);
  answer(it, 1);
  await use(it, I.OAK_LEAVES, maskOf("OAK"));
  assert.ok(said(it, "You have already unlocked the mask variant with those leaves."));
  assert.equal(has(it, I.OAK_LEAVES), 600);
});

test("leaves dropped while the question is open unlock nothing", async (t) => {
  const it = holding(t, [I.GREENMAN_MASK], [I.YEW_LEAVES, 300]);
  await use(it, I.YEW_LEAVES, I.GREENMAN_MASK);
  proceed(it);
  it.getInventory().deleteNumber(I.YEW_LEAVES, 1);
  answer(it, 1);
  assert.deepEqual([has(it, I.GREENMAN_MASK), has(it, I.YEW_LEAVES)], [1, 299]);
});

test("the chooser offers the base and unlocked styles on any mask, and refuses the rest", async (t) => {
  const it = holding(t, [I.GREENMAN_MASK], [I.WILLOW_LEAVES, 300]);
  await use(it, I.WILLOW_LEAVES, I.GREENMAN_MASK);
  proceed(it);
  answer(it, 1);
  proceed(it);
  const entries = C.getComponentId("item_transmog:entries_clickzones");
  const pick = async (from, row, expected) => {
    await World.clickItem(it, from, "Change-style");
    World.tick(1);
    assert.equal(it.getInterfaceId(), C.getInterfaceId("item_transmog"), "the chooser opens");
    await World.click(it, entries >> 16, entries & 0xffff, row);
    World.tick(1);
    assert.equal(has(it, expected), 1, `row ${row}`);
  };
  await pick(maskOf("WILLOW"), 0, I.GREENMAN_MASK);
  await pick(I.GREENMAN_MASK, 2, I.GREENMAN_MASK);
  await pick(I.GREENMAN_MASK, 3, maskOf("WILLOW"));
  assert.equal(it.getPacketSender().getVarp(C.getVarpId("greenman_mask")), 1 << 2, "the client is told, so it draws the row unlocked");
});

test("an unlocked style is still unlocked after logging out and in, and the client is told", async (t) => {
  const it = holding(t, [I.GREENMAN_MASK], [I.MAGIC_LEAVES, 600]);
  await use(it, I.MAGIC_LEAVES, I.GREENMAN_MASK);
  proceed(it);
  answer(it, 1);
  const back = relog(t, it);
  assert.deepEqual([has(back, maskOf("MAGIC")), has(back, I.MAGIC_LEAVES)], [1, 300]);
  assert.equal(back.getPacketSender().getVarp(C.getVarpId("greenman_mask")), 1 << 5);
  const sender = back.getPacketSender(), send = sender.sendString;
  const boxes = [];
  sender.sendString = (...args) => { boxes.push(args[0]); return send.apply(sender, args); };
  await use(back, I.MAGIC_LEAVES, maskOf("MAGIC"));
  assert.ok(boxes.includes("You have already unlocked the mask variant with those leaves."));
});

test("every style counts for the league's Equip a Greenman mask, as in the cache's action_equip_a_greenman_mask", () => {
  const { items } = require("../plugins/modes/data/league-task-triggers.json")["6"]["equip-a-greenman-mask"];
  const masks = [I.GREENMAN_MASK, ...STYLES.map(([style]) => maskOf(style))];
  assert.deepEqual(items, masks.map((id) => core.ItemDefinition.forId(id).getName()));
});
