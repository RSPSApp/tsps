// From server/: node --test tests/great-brain-robbery-door.test.cjs (after yarn build).
// The keg from the ship, the monastery door it stands against, its fuse and the blast: client messages, the real plugins,
// map and player. The quest stage is supplied; not a playthrough or a client check.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { GroundItemSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader");

const LISTED = 15, BLOWN = 16, BOSS = 18;
const DECK_KEG = 10885, KEG = 10898, FUSE = 10884, TINDERBOX = 590;
const DOOR = [22119, 3805], FUSE_NEAR = [22491, 3804], FUSE_FAR = [22492, 3803];
const AT_DOOR = [3804, 2844, 0], ON_DECK = [3801, 2870, 1];
const FIRST_THE_KEG = "I should put the keg where I want to detonate it before I attach the fuse.";
const leaves = (what) => `For the sake of safety, you have to leave the ${what} behind when you teleport.`;

before(async () => {
  h.key = "great_brain_robbery";
  await h.setup([[3805, 2844], [3801, 2870], [3785, 9225], [3681, 2963]], { definitions: true });
  new GroundItemSpawnDefinitionLoader().load();
});
after(h.teardown);

function visitor(t, { at = AT_DOOR, stage = LISTED, items = [], attributes } = {}) {
  const f = h.actor(t, { at, stage, items, attributes, done: [] });
  h.ticks(f, 3);
  f.messages.length = 0;
  return f;
}
const has = (f, ...ids) => ids.map((id) => f.player.getInventory().getAmount(id));
const said = (f) => f.messages.map((message) => message.text);
/** The door and both halves of the fuse, as last sent. */
const shows = (f) => [3393, 3394, 3395].map((id) => f.player.getPacketSender().getVarbit(id));
async function finishTalk(f) {
  for (let i = 0; i < 10 && h.shown(f); i++) await h.continueLine(f);
}
async function use(f, itemId, [id, x]) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await h.dispatch(f, { type: "inventory_use_on", slot, itemId, target: { kind: "loc", id, x, y: 2844 } });
  h.ticks(f, 4);
}
async function takeKeg(f, optionIndex) {
  f.player.moveTo(new h.core.Location(...ON_DECK));
  f.player.setNeedsPlacement(false);
  await h.dispatch(f, { type: "ground_item_action", itemId: DECK_KEG, x: ON_DECK[0], y: ON_DECK[1], option: "Take", optionIndex });
  for (let i = 0; i < 4; i++) { h.tick(f); ItemOnGroundManager.process(); }
  await finishTalk(f);
}

test("the deck's keg gives the one to carry, once", async (t) => {
  const f = visitor(t);
  await takeKeg(f);
  assert.deepEqual(has(f, KEG, DECK_KEG), [1, 0]);
  await takeKeg(f);
  assert.deepEqual(has(f, KEG, DECK_KEG), [1, 0]);
  assert.equal(said(f).at(-1), "You already have a barrel of gunpowder. You do not need another.");
});

for (const [name, keg] of [["the keg from the ship", KEG], ["a deck keg the quest gave before", DECK_KEG]]) {
  test(`${name} goes on the door, then the fuse, and a tinderbox blows it open`, async (t) => {
    const f = visitor(t, { items: [keg, FUSE, TINDERBOX] });
    assert.deepEqual(shows(f), [0, 0, 0]);
    await use(f, FUSE, DOOR);
    assert.equal(said(f).at(-1), FIRST_THE_KEG);
    await finishTalk(f);
    await use(f, keg, DOOR);
    assert.deepEqual([shows(f), has(f, keg, FUSE)], [[2, 0, 0], [0, 1]]);
    await use(f, FUSE, DOOR);
    assert.deepEqual([shows(f), has(f, FUSE)], [[3, 1, 1], [0]]);

    await use(f, TINDERBOX, FUSE_FAR);
    await finishTalk(f);
    h.ticks(f, 8);
    assert.ok(said(f).includes("You light the fuse..."));
    assert.equal(said(f).at(-1), "The temple door explodes, leaving a sizeable hole.");
    assert.equal(h.stage(f), BLOWN);
    assert.deepEqual([shows(f), has(f, TINDERBOX)], [[5, 0, 0], [1]]);
  });
}

test("the fuse does not go on a keg in the pack, at the door or elsewhere", async (t) => {
  for (const at of [AT_DOOR, [3795, 2850, 0]]) {
    const f = visitor(t, { at, items: [KEG, FUSE, TINDERBOX] });
    await h.dispatch(f, { type: "inventory_use_on", slot: 1, itemId: FUSE, target: { kind: "inventory", slot: 0, id: KEG, itemId: KEG } });
    h.ticks(f, 2);
    assert.equal(said(f).at(-1), FIRST_THE_KEG);
    await finishTalk(f);
    h.ticks(f, 8);
    assert.deepEqual([h.stage(f), has(f, KEG, FUSE)], [LISTED, [1, 1]]);
  }
});

test("the door stays as the player left it, and a fuse that was burning can be lit again", async (t) => {
  const first = visitor(t, { items: [TINDERBOX], attributes: { "quest.great_brain_robbery.door": 3 } });
  h.PM.emitPlayerLogin({ player: first.player, username: first.player.getUsername() });
  assert.deepEqual(shows(first), [3, 1, 1]);
  await use(first, TINDERBOX, FUSE_NEAR);
  await finishTalk(first);
  assert.equal(first.player.getAttribute("quest.great_brain_robbery.door"), 3, "kept until the blast");

  const other = visitor(t);
  assert.deepEqual(shows(other), [0, 0, 0], "another player has their own door");
});

test("the gunpowder and the fuse stay behind on a teleport off the island, and both can be fetched again", async (t) => {
  const cellar = [3785, 9225, 0], port = [3681, 2963, 0];
  for (const [items, line] of [[[KEG, FUSE], "gunpowder"], [[KEG], "gunpowder"], [[FUSE], "fuse"]]) {
    const f = visitor(t, { items: [...items, TINDERBOX] });
    f.player.moveTo(new h.core.Location(...cellar));
    f.player.moveTo(new h.core.Location(...ON_DECK));
    assert.equal(has(f, KEG, FUSE).reduce((a, b) => a + b), items.length, "the cellar and the ship are the island");
    f.player.moveTo(new h.core.Location(...port));
    assert.deepEqual(has(f, KEG, FUSE, TINDERBOX), [0, 0, 1]);
    assert.deepEqual(said(f).filter((text) => text.startsWith("For the sake")), [leaves(line)]);
    await takeKeg(f);
    assert.deepEqual(has(f, KEG), [1]);
  }
  const placed = visitor(t, { items: [KEG] });
  await use(placed, KEG, DOOR);
  placed.player.moveTo(new h.core.Location(...port));
  placed.player.moveTo(new h.core.Location(...AT_DOOR));
  assert.deepEqual(shows(placed), [2, 0, 0], "a keg at the door stays there");
});

test("a teleport spell off the island leaves both behind, with the line", async (t) => {
  const { CacheDefinitions, Skill, ItemIdentifiers: I } = h.core;
  const f = visitor(t, { items: [KEG, FUSE, I.LAW_RUNE, I.FIRE_RUNE, I.AIR_RUNE, I.AIR_RUNE, I.AIR_RUNE] });
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99, false).setCurrentLevel(Skill.MAGIC, 99, false);
  const { widgetId } = CacheDefinitions.getSpellByName("Varrock Teleport");
  await h.dispatch(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 });
  assert.deepEqual(has(f, KEG, FUSE), [1, 1], "still casting");
  h.ticks(f, 8);
  assert.ok(f.player.getLocation().getX() < 3300, "arrived");
  assert.deepEqual(has(f, KEG, FUSE), [0, 0]);
  assert.deepEqual(said(f).filter((text) => text.startsWith("For the sake")), [leaves("gunpowder")]);
});

test("a death on the island takes both without the teleport's line, which a later teleport still gets", async (t) => {
  const f = visitor(t, { items: [KEG, FUSE] });
  // Nothing is lost to the floor or a grave here, so the respawn is what finds them in the pack.
  t.mock.method(h.PM, "emitShouldDropItemsOnDeath", () => false);
  t.mock.method(h.core.GameConstants.PLAYER_PERSISTENCE, "requestSave", () => {});
  f.player.setHitpoints(0);
  h.ticks(f, 8);
  assert.equal(said(f).filter((text) => text === "Oh dear, you are dead!").length, 1);
  assert.ok(f.player.getHitpoints() > 0 && f.player.getLocation().getX() < 3771, "respawned");
  assert.deepEqual(has(f, KEG, FUSE), [0, 0]);
  assert.deepEqual(said(f).filter((text) => text.startsWith("For the sake")), []);
  await takeKeg(f);
  assert.deepEqual(has(f, KEG), [1]);
  f.player.moveTo(new h.core.Location(3681, 2963, 0));
  assert.deepEqual(said(f).filter((text) => text.startsWith("For the sake")), [leaves("gunpowder")]);
});

test("outside this step the keg's own Take is refused and the leftover one takes the deck's keg", async (t) => {
  for (const stage of [LISTED - 1, 20]) {
    const f = visitor(t, { stage });
    for (const operation of [undefined, 1]) {
      f.messages.length = 0;
      await takeKeg(f, operation);
      assert.deepEqual([said(f), has(f, KEG, DECK_KEG)], [["You do not need one of those at the moment."], [0, 0]]);
    }
    await takeKeg(f, 3);
    assert.deepEqual(has(f, KEG, DECK_KEG), [0, 1]);
    new GroundItemSpawnDefinitionLoader().load(); // the taken keg back at once, for the next
  }
});

test("the fight with the Barrelchest takes the keg and the fuse", (t) => {
  const f = visitor(t, { at: [3810, 2844, 0], stage: BOSS, items: [KEG, FUSE, TINDERBOX] });
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: h.core.NpcIdentifiers.MI_GOR, stepId: "ib-nyK", handled: false });
  assert.deepEqual(has(f, KEG, FUSE, TINDERBOX), [0, 0, 1]);
});
