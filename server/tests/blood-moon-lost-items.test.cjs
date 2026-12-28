// Run after `yarn build`: node --test tests/blood-moon-lost-items.test.cjs
//
// The Blood Moon Rises: a quest item that is destroyed can be had again while it is still needed, and only then. The
// destroy texts say so (Wiki): "You might be able to find another within Castle Drakan.", and for the Squire's journal
// "Ivan in the Paterdomus Mausoleum should be able to give it back." Real quest plugin, player, cache and map.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const KITCHEN_KILLS = ["kitchen-sanguidae", "kitchen-sanguidae-west", "kitchen-sanguidae-north", "kitchen-sanguidae-south"];
const KITCHEN = [2312, 7414, 0], LARDER = [2358, 7401, 0];

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2312, 7414], [2358, 7400], [2486, 7421], [2603, 7847], [3222, 3218], [2570, 7380]], { definitions: true });
});
after(() => h.teardown());

const story = (f) => f.player.getAttribute(`${Q}castle-story`);
const count = (f, id) => f.player.getInventory().getAmount(id);
const destroy = (f, id) => f.player.getInventory().deleteNumber(id, count(f, id));
const castle = (t, tile, newMoon = {}, more = {}, attributes = {}) => {
  const f = h.actor(t, { at: tile, stage: 40, attributes: { [`${Q}castle-native-stage`]: 76, [`${Q}castle-floor`]: 1,
    [`${Q}castle-story`]: { defeated: [...KITCHEN_KILLS, "first-venator", "crescent-venator"], syringeBarrelClaimed: true, newMoon, ...more }, ...attributes } });
  h.ticks(f, 1);
  return f;
};
/** The click on an object as the quest gets it, once the player stands beside it. */
function click(f, [x, y], option) {
  const object = h.core.MapObjects.getObjectsAt(new h.core.Location(x, y, 0), null).find((o) => o.getType() === 10);
  const event = { player: f.player, object, objectId: object.getId(), definition: h.core.ObjectDefinition.forPlayer(object.getId(), f.player),
    location: { x, y, z: 0 }, option, clickType: 1, handled: false };
  h.PM.emitObjectInteraction(event);
  return event;
}
const answer = async (f, text) => { if (h.shown(f)?.who === "menu") await h.choose(f, text); };

test("the kitchen's items come back while they are needed, and not once they are used", async (t) => {
  const I = h.core.ItemIdentifiers;
  // The sink's menu is the recorded "The sink is full of blood." Remove the plug./Leave it. (rsprox 4288 line 71026).
  for (const [name, item, tile, option, claimed, used, yes = "Yes."] of [
    ["stomach", I.VENATOR_STOMACH, [2315, 7408], "search", { stomachClaimed: true }, { kitchenChestUnlocked: true }],
    ["sink plug", I.SINK_PLUG, [2308, 7411], "inspect", { sinkPlugClaimed: true }, { larderSinkPlugged: true }, "Remove the plug."],
    ["pipe", I.BROKEN_PIPE, [2356, 7400], "inspect", { larderSinkPlugged: true, larderSinkCollapsed: true, pipeClaimed: true }, { corpseOpened: true }],
    ["plunger", I.SYRINGE_PLUNGER, [2358, 7397], "search", { larderSinkCollapsed: true, plungerClaimed: true }, { kitchenChestUnlocked: true }],
    ["tongs", I.TONGS, [2311, 7417], "search", { corpseOpened: true, tongsClaimed: true }, { kitchenChestUnlocked: true }],
    ["left crest half", I.LEFT_CREST_HALF, [2308, 7415], "search", { kitchenChestUnlocked: true, leftCrestClaimed: true }, { fullCrestInFireplace: true }],
    ["right crest half", I.RIGHT_CREST_HALF, [2570, 7380], "search", { weaponPuzzle: [true, true, true, true], rightCrestClaimed: true }, { fullCrestInFireplace: true }],
  ]) {
    const f = castle(t, tile[0] < 2340 ? KITCHEN : LARDER, claimed);
    for (let round = 0; round < 2; round++) {
      assert.equal(click(f, tile, option).handled, true, name);
      await answer(f, yes);
      assert.equal(count(f, item), 1, `${name}: found again`);
      click(f, tile, option);
      await answer(f, yes);
      assert.equal(count(f, item), 1, `${name}: not a second one`);
      destroy(f, item);
    }
    const done = castle(t, KITCHEN, { ...claimed, ...used });
    click(done, tile, option);
    await answer(done, "Yes.");
    assert.equal(count(done, item), 0, `${name}: not once it is used`);
  }
});

test("a save from when the corpse was cut open before its tongs were taken gets the tongs from the corpse", async (t) => {
  const I = h.core.ItemIdentifiers;
  const full = castle(t, KITCHEN, { corpseOpened: true });
  while (full.player.getInventory().getFreeSlots() > 0) full.player.getInventory().adds(I.BRONZE_DAGGER, 1);
  click(full, [2311, 7417], "search");
  assert.equal(count(full, I.TONGS), 0);
  assert.equal(story(full).newMoon.tongsClaimed, undefined, "claimed only when given");
  const f = castle(t, KITCHEN, { corpseOpened: true });
  assert.equal(click(f, [2311, 7417], "search").handled, true);
  assert.equal(count(f, I.TONGS), 1);
  assert.equal(story(f).newMoon.tongsClaimed, true);
});

test("the syringe barrel lies in the kitchen again until there is a syringe", (t) => {
  const { ItemIdentifiers: I, Location } = h.core;
  const lies = (f) => Boolean(h.PM.getCoreApi().ItemOnGroundManager.getGroundItem(f.player.getUsername(), I.SYRINGE_BARREL, new Location(2315, 7418, 0), f.player.getPrivateArea() ?? null));
  const login = (f) => { h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); h.ticks(f, 1); };
  const lost = castle(t, KITCHEN);
  login(lost);
  assert.equal(lies(lost), true);
  for (const id of [I.SYRINGE_BARREL, I.EMPTY_SYRINGE, I.FULL_SYRINGE]) {
    const f = h.actor(t, { at: KITCHEN, stage: 40, items: [id], attributes: { [`${Q}castle-native-stage`]: 76,
      [`${Q}castle-story`]: { defeated: KITCHEN_KILLS, syringeBarrelClaimed: true, newMoon: {} } } });
    login(f);
    assert.equal(lies(f), false, String(id));
  }
});

test("the third emblem is back in its receptacle when it is lost, not when it is placed or banked", (t) => {
  const { ItemIdentifiers: I, Item } = h.core;
  const at = [2486, 7420, 0], rooms = { [`${Q}castle-room`]: 37, [`${Q}castle-floor`]: 2, [`${Q}castle-native-stage`]: 72 };
  const take = (f) => click(f, [2486, 7421], "remove-emblem");
  const lost = castle(t, at, {}, { thirdEmblemClaimed: true }, rooms);
  take(lost);
  assert.equal(count(lost, I.DRAKAN_EMBLEM_3), 1);
  const placed = castle(t, at, {}, { thirdEmblemClaimed: true, ranisHallwayEmblemPlaced: true, ranisHallwayEmblemId: I.DRAKAN_EMBLEM_3 }, rooms);
  take(placed);
  assert.equal(count(placed, I.DRAKAN_EMBLEM_3), 0);
  const banked = castle(t, at, {}, { thirdEmblemClaimed: true }, rooms);
  banked.player.getBank(0).add(new Item(I.DRAKAN_EMBLEM_3, 1), false);
  take(banked);
  assert.equal(count(banked, I.DRAKAN_EMBLEM_3), 0);
  assert.equal(story(banked).thirdEmblemClaimed, true);
});

test("the crank wheel lies in its house until the bank's crank has taken it", (t) => {
  const { ItemIdentifiers: I, Location } = h.core;
  const lies = (hunt, items = []) => {
    const f = h.actor(t, { at: [2603, 7850, 0], stage: 50, items, attributes: { [`${Q}blood-hunt`]: { nativeStage: 86, ...hunt } } });
    h.ticks(f, 3);
    h.PM.emitPlayerProcess({ player: f.player });
    return Boolean(h.PM.getCoreApi().ItemOnGroundManager.getGroundItem(f.player.getUsername(), I.CRANK_WHEEL, new Location(2603, 7847, 0), f.player.getPrivateArea() ?? null));
  };
  assert.equal(lies({}), true);
  assert.equal(lies({ crankStarted: true, crankTurns: 1 }), true, "lost after the first turn");
  assert.equal(lies({ crankStarted: true, crankTurns: 1 }, [I.CRANK_WHEEL]), false, "still carried");
  assert.equal(lies({ crankStarted: true, crankTurns: 10, bankCrank: true }), false, "used up");
});

test("Ivan gives the Squire's journal back", async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: [3222, 3218, 0], stage: 30, attributes: { [`${Q}slepe-story`]: { manorComplete: true, journalGiven: true } } });
  const ivan = h.spawn(f, h.core.NpcIdentifiers.IVAN_STROM_13, [3223, 3218, 0]);
  const talk = () => h.converse(f, () => { h.PM.emitNpcInteraction({ player: f.player, npc: ivan, npcId: ivan.getId(), definition: ivan.getDefinition?.() ?? ivan.getCurrentDefinition(f.player), option: "Talk-to", clickType: 1, handled: false }); h.ticks(f, 1); });
  const again = await talk();
  assert.match(again[0] ?? "", /I found this old journal/);
  assert.equal(count(f, I.SQUIRES_JOURNAL), 1);
  assert.match((await talk()).join(), /Have a read of that old journal/);
  assert.equal(count(f, I.SQUIRES_JOURNAL), 1, "one is enough");
});
