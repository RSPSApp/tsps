// Run after `yarn build`: node --test tests/never-kept-pvp-death.test.cjs
// Wiki (Items Kept on Death, "Items that are never kept"): the rune pouch (on a PvP death), the clue box, the Chronicle,
// League trophies, the degraded amulet of the damned and items with no ground state are lost on an unsafe death, even
// as the most valuable item or with Protect Item: no kept slot, no drop for a killer, no grave, not given back. Real engine: every plugin loaded, real Players and the
// real PlayerDeathTask.dropItems.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");

let core, I, Pouch, NeverKept;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  Pouch = require("../plugins/items/runepouch/Common.RunePouch");
  NeverKept = require("../plugins/items/NeverKeptOnDeath.plugin");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 9900;
function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("nk" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

const WILDERNESS = () => new core.Location(3100, 3600, 0);
const LUMBRIDGE = () => new core.Location(3222, 3218, 0);

/** The victim dies at `at` to `killer` (null: PvM), skulled unless `kept`. What hit the floor, went to the grave hooks and was kept. */
function die(t, victim, killer, at, { kept = false } = {}) {
  victim.setLocation(at);
  killer?.setLocation(at);
  if (!kept) core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const floor = [];
  const register = core.ItemOnGroundManager.registerLocation;
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, location, ...rest) => {
    floor.push([item.getId(), item.getAmount()]);
    return register.call(core.ItemOnGroundManager, owner, item, location, ...rest);
  });
  const lost = [];
  const emitDrops = PM.emitPlayerDeathDrops;
  t.mock.method(PM, "emitPlayerDeathDrops", (event) => {
    lost.push(...[...event.items, ...event.untradeables].map((item) => item.getId()));
    return emitDrops.call(PM, event);
  });
  const keptIds = PlayerDeathTask.dropItems(victim, killer, at).map((item) => item.getId());
  return { floor, lost, kept: keptIds };
}

const NEVER_KEPT = () => [I.LUNAR_HELM, I.LUNAR_STAFF, I.TWISTED_DRAGON_TROPHY, I.CHRONICLE, I.RING_OF_CHAROS, I.STEEL_GAUNTLETS, I.FLAMTAER_BAG,
  I.CLUE_BOX, I.AMULET_OF_THE_DAMNED];

test("every never-kept name is an item in the cache, and only the degraded amulet of the damned matches", () => {
  const found = new Set();
  for (let id = 0; id < 40000; id++) {
    const item = new core.Item(id, 1);
    const name = item.getDefinition()?.getName?.();
    if (name && NeverKept._test.NAMES.has(name.toLowerCase())) found.add(name.toLowerCase());
  }
  assert.deepEqual([...NeverKept._test.NAMES].filter((name) => !found.has(name)), []);
  assert.equal(NeverKept._test.isNeverKept(new core.Item(I.AMULET_OF_THE_DAMNED, 1)), true);
  assert.equal(NeverKept._test.isNeverKept(new core.Item(I.AMULET_OF_THE_DAMNED_FULL_, 1)), false, "the full amulet is kept as usual");
});

/** Gone from the death: not kept, not on the floor, not to the grave hooks. */
function assertDestroyed({ floor, lost, kept }, ids) {
  for (const id of ids) {
    assert.ok(!kept.includes(id), `${id} is not given back: ${JSON.stringify(kept)}`);
    assert.ok(!floor.some(([dropped]) => dropped === id), `${id} is not dropped`);
    assert.ok(!lost.includes(id), `${id} does not reach the grave hooks`);
  }
}

test("a PvP death destroys the never-kept untradeables: not dropped for the killer, not given back", (t) => {
  const victim = actor(t);
  const killer = actor(t);
  NEVER_KEPT().forEach((id, slot) => victim.getInventory().setItem(slot, new core.Item(id, 1)));
  assertDestroyed(die(t, victim, killer, WILDERNESS()), NEVER_KEPT());
  assert.equal(victim.getInventory().getValidItems().length, 0);
});

test("a PvP death destroys the rune pouch, and its runes drop for the killer", (t) => {
  const victim = actor(t);
  const killer = actor(t);
  victim.getInventory().setItem(0, new core.Item(I.RUNE_POUCH, 1));
  Pouch.setSlots(victim, [{ id: I.DEATH_RUNE, amount: 500 }, null, null]);
  const { floor, kept } = die(t, victim, killer, WILDERNESS());
  assert.ok(!kept.includes(I.RUNE_POUCH), `the pouch is not given back: ${JSON.stringify(kept)}`);
  assert.ok(!floor.some(([id]) => id === I.RUNE_POUCH), "the pouch is not dropped");
  assert.ok(floor.some(([id, amount]) => id === I.DEATH_RUNE && amount === 500), `its runes drop: ${JSON.stringify(floor)}`);
});

test("unskulled, a rune pouch is kept but a never-kept item takes no kept slot", (t) => {
  const victim = actor(t);
  const killer = actor(t);
  victim.getInventory().setItem(0, new core.Item(I.RUNE_POUCH, 1));
  victim.getInventory().setItem(1, new core.Item(I.LUNAR_HELM, 1));
  victim.getInventory().setItem(2, new core.Item(I.CLUE_BOX, 1));
  const result = die(t, victim, killer, WILDERNESS(), { kept: true });
  assert.ok(result.kept.includes(I.RUNE_POUCH), `the pouch is kept: ${JSON.stringify(result.kept)}`);
  assertDestroyed(result, [I.LUNAR_HELM, I.CLUE_BOX]);
});

test("a PvM death destroys them too; a rune pouch still goes to the grave", (t) => {
  for (const kept of [false, true]) {
    const victim = actor(t);
    victim.getInventory().setItem(0, new core.Item(I.RUNE_POUCH, 1));
    NEVER_KEPT().forEach((id, slot) => victim.getInventory().setItem(slot + 1, new core.Item(id, 1)));
    const result = die(t, victim, null, LUMBRIDGE(), { kept });
    assertDestroyed(result, NEVER_KEPT());
    assert.ok(result.lost.includes(I.RUNE_POUCH) || result.kept.includes(I.RUNE_POUCH), `the pouch is not destroyed: ${JSON.stringify(result)}`);
  }
});

test("a developer, who keeps everything, keeps them in a PvP and a PvM death", (t) => {
  for (const [killer, at] of [[actor(t), WILDERNESS()], [null, LUMBRIDGE()]]) {
    const victim = actor(t);
    victim.setRights(core.PlayerRights.DEVELOPER);
    NEVER_KEPT().forEach((id, slot) => victim.getInventory().setItem(slot, new core.Item(id, 1)));
    const { floor, kept } = die(t, victim, killer, at);
    assert.deepEqual(kept.sort(), NEVER_KEPT().sort());
    assert.deepEqual(floor, []);
  }
});

test("dark essence fragments vanish on death (Wiki): PvP, PvM, skulled or not, and the screen says deleted", (t) => {
  const Fragments = require("../plugins/skills/runecrafting/DarkEssence.Runecrafting");
  const fragments = () => {
    const item = new core.Item(I.DARK_ESSENCE_FRAGMENTS, 1);
    item.setMetaValue(Fragments.FRAGMENTS_META, 108);
    return item;
  };
  for (const [killer, at] of [[actor(t), WILDERNESS()], [null, LUMBRIDGE()]]) {
    for (const kept of [false, true]) {
      const victim = actor(t);
      victim.getInventory().setItem(0, fragments());
      const result = die(t, victim, killer, at, { kept });
      assertDestroyed(result, [I.DARK_ESSENCE_FRAGMENTS]);
      assert.equal(victim.getInventory().getAmount(I.DARK_ESSENCE_FRAGMENTS), 0);
    }
  }
  const query = { item: fragments(), neverKept: false };
  PM.emitCustomEvent("items:never-kept-on-death", query);
  assert.equal(query.neverKept, true, "the Items Kept on Death screen shows them deleted");
});

test("other unkept untradeables go to the victim's grave on a PvP death", (t) => {
  const victim = actor(t);
  const killer = actor(t);
  victim.getInventory().setItem(0, new core.Item(I.GHOSTSPEAK_AMULET, 1));
  const { kept } = die(t, victim, killer, WILDERNESS());
  assert.ok(!kept.includes(I.GHOSTSPEAK_AMULET), `kept: ${JSON.stringify(kept)}`);
  assert.deepEqual(victim.getAttribute("gravestones:grave").items.map((item) => item.id), [I.GHOSTSPEAK_AMULET]);
});

test("a noted clue box is a tradeable stack: it drops for the killer like any other", (t) => {
  const NOTED_CLUE_BOX = 12790;
  assert.equal(new core.Item(NOTED_CLUE_BOX, 1).getDefinition().isNoted(), true);
  assert.equal(NeverKept._test.isNeverKept(new core.Item(NOTED_CLUE_BOX, 100)), false);
  const victim = actor(t);
  const killer = actor(t);
  victim.getInventory().setItem(0, new core.Item(NOTED_CLUE_BOX, 100));
  victim.getInventory().setItem(1, new core.Item(I.BRONZE_DAGGER, 1));
  const { floor } = die(t, victim, killer, WILDERNESS());
  assert.ok(floor.some(([id, amount]) => id === NOTED_CLUE_BOX && amount === 100), `the noted boxes drop: ${JSON.stringify(floor)}`);
  assert.ok(floor.some(([id]) => id === I.BRONZE_DAGGER), "and the dagger");
});

test("the Items Kept on Death screen marks never-kept items deleted, not to the grave", (t) => {
  // The real interface plugin, on the real custom events (NeverKeptOnDeath and the gravestones answer them).
  const buttons = new Map();
  const api = {
    core, getPrayerHandler: () => ({ isActivated: () => false, PROTECT_ITEM: 0 }),
    onInterfaceActionButton: (uid, handler) => buttons.set(uid, handler),
    emitCustomEvent: (name, query) => PM.emitCustomEvent(name, query),
  };
  require("../plugins/interface/ItemsKeptOnDeath.plugin").register(api);
  const player = actor(t);
  player.setLocation(LUMBRIDGE());
  core.CombatFactory.skull(player, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const ids = [I.LUNAR_HELM, I.CHRONICLE, I.AMULET_OF_THE_DAMNED, I.CLUE_BOX, I.GHOSTSPEAK_AMULET, I.ABYSSAL_WHIP];
  ids.forEach((id, slot) => player.getInventory().setItem(slot, new core.Item(id, 1)));
  let sent;
  t.mock.method(player.getPacketSender(), "sendInterfaceScript", function (_id, _args, _varps, _varbits, inventories) { sent = inventories; return this; });
  buttons.get((387 << 16) | 5)({ player });
  const marker = Object.fromEntries(sent[584].slots.map((slot) => [slot.itemId, sent[468].slots[slot.slot].itemId]));
  for (const id of [I.LUNAR_HELM, I.CHRONICLE, I.AMULET_OF_THE_DAMNED, I.CLUE_BOX]) assert.equal(marker[id], 368, `${id} is deleted`);
  for (const id of [I.GHOSTSPEAK_AMULET, I.ABYSSAL_WHIP]) assert.equal(marker[id], 367, `${id} goes to the grave`);
});

// Ancient artefacts ("always dropped on death", Wiki), Larran's keys and zombie pirate keys ("always"; a killer gets them, any
// other death puts them in the gravestone): never kept, but lost as other items are, not destroyed.
const [EMBLEM, NOTED_EMBLEM, RELIC, LARRANS_KEY, PIRATE_KEY] = [21807, 21808, 22305, 23490, 29449];
const LOST = [EMBLEM, 21810, 21813, 22299, 22302, RELIC, LARRANS_KEY, PIRATE_KEY];

test("every name that is lost but not destroyed is an item in the cache", () => {
  for (const id of [...LOST, NOTED_EMBLEM]) {
    const item = new core.Item(id, 1);
    assert.equal(NeverKept._test.isLostNotDestroyed(item), true, `${id}`);
    assert.equal(NeverKept._test.isNeverKept(item), false, `${id} is not destroyed`);
  }
});

test("a player's kill takes an ancient artefact or key even as the only item, with Protect Item on, and it drops for the killer", (t) => {
  for (const id of [...LOST, NOTED_EMBLEM]) {
    const victim = actor(t);
    const killer = actor(t);
    victim.setPrayerActive(core.PrayerHandler.PROTECT_ITEM, true);
    victim.getInventory().setItem(0, new core.Item(id, 2));
    const { floor, kept } = die(t, victim, killer, WILDERNESS(), { kept: true });
    assert.deepEqual(kept, [], `${id} is not kept`);
    assert.deepEqual(floor.slice(-1), [[id, 2]], `${id} drops`);
    const pile = core.World.getItems().filter((item) => item.getItem().getId() === id && item.getOwner() === killer.getUsername());
    assert.equal(pile.length, 1, `${id} is the killer's`);
  }
});

test("an artefact takes no kept slot: the three items under it are kept", (t) => {
  const victim = actor(t);
  const killer = actor(t);
  const others = [I.ABYSSAL_WHIP, I.RUNE_PLATEBODY, I.BRONZE_DAGGER];
  [RELIC, ...others].forEach((id, slot) => victim.getInventory().setItem(slot, new core.Item(id, 1)));
  const { floor, kept } = die(t, victim, killer, WILDERNESS(), { kept: true });
  assert.deepEqual(kept.sort(), [...others].sort());
  assert.deepEqual(floor, [[RELIC, 1]]);
});

test("a death to a monster puts them in the gravestone, and in the Revenant Caves on the floor", (t) => {
  const victim = actor(t);
  LOST.forEach((id, slot) => victim.getInventory().setItem(slot, new core.Item(id, 1)));
  const { floor, kept } = die(t, victim, null, LUMBRIDGE(), { kept: true });
  assert.deepEqual(kept, []);
  assert.deepEqual(floor, []);
  assert.deepEqual(victim.getAttribute("gravestones:grave").items.map((item) => item.id).sort(), [...LOST].sort());

  const caver = actor(t);
  caver.getInventory().setItem(0, new core.Item(EMBLEM, 1));
  const caves = new core.Location(3210, 10100, 0);
  caver.setLocation(caves);
  PM.emitCustomEvent("player:death-began", { player: caver, killer: null });
  const lost = die(t, caver, null, caves, { kept: true });
  assert.deepEqual(lost.kept, []);
  assert.deepEqual(lost.floor.slice(-1), [[EMBLEM, 1]]);
});

// "Revenant ether is always dropped on death in the Wilderness" (Wiki).
test("loose revenant ether is never kept in the Wilderness, and elsewhere it is kept as any item is", (t) => {
  const carrying = () => {
    const player = actor(t);
    player.setPrayerActive(core.PrayerHandler.PROTECT_ITEM, true);
    player.getInventory().setItem(0, new core.Item(I.REVENANT_ETHER, 500));
    player.getInventory().setItem(1, new core.Item(I.BRONZE_DAGGER, 1));
    return player;
  };
  for (const [name, killer] of [["a player's kill", actor(t)], ["a monster's", null]]) {
    const victim = carrying();
    const { floor, lost, kept } = die(t, victim, killer, WILDERNESS(), { kept: true });
    assert.deepEqual(kept, [I.BRONZE_DAGGER], name);
    assert.ok(killer ? floor.some(([id, amount]) => id === I.REVENANT_ETHER && amount === 500) : lost.includes(I.REVENANT_ETHER), `${name}: not destroyed`);
  }
  assert.ok(die(t, carrying(), null, new core.Location(3210, 10100, 0), { kept: true }).kept.every((id) => id !== I.REVENANT_ETHER), "the Revenant Caves");
  assert.deepEqual(die(t, carrying(), null, LUMBRIDGE(), { kept: true }).kept.sort(), [I.REVENANT_ETHER, I.BRONZE_DAGGER].sort(), "Lumbridge");
});

test("the Items Kept on Death screen follows its Wilderness level toggle for ether, and a real death is not changed by it", (t) => {
  const buttons = new Map();
  require("../plugins/interface/ItemsKeptOnDeath.plugin").register({
    core, getPrayerHandler: () => ({ isActivated: () => false, PROTECT_ITEM: 0 }),
    onInterfaceActionButton: (uid, handler) => buttons.set(uid, handler),
    emitCustomEvent: (name, query) => PM.emitCustomEvent(name, query),
  });
  const LEVEL_TOGGLE = 3;
  const player = actor(t);
  player.setLocation(LUMBRIDGE());
  player.getInventory().setItem(0, new core.Item(I.REVENANT_ETHER, 500));
  player.getInventory().setItem(1, new core.Item(I.BRONZE_DAGGER, 1));
  let args, sent;
  t.mock.method(player.getPacketSender(), "sendInterfaceScript", function (_id, values, _varps, _varbits, inventories) { args = values; sent = inventories; return this; });
  const kept = () => args.slice(6, 6 + args[5]).sort();
  const toggle = () => buttons.get((4 << 16) | 12)({ player, action: LEVEL_TOGGLE });
  buttons.get((387 << 16) | 5)({ player });
  assert.deepEqual(kept(), [I.REVENANT_ETHER, I.BRONZE_DAGGER].sort(), "Lumbridge");
  toggle();
  assert.equal(args[2], 21, "above level 20");
  assert.deepEqual(kept(), [I.BRONZE_DAGGER], "above level 20 Wilderness");
  const ether = sent[584].slots.find((slot) => slot.itemId === I.REVENANT_ETHER);
  assert.equal(ether.quantity, 500);
  assert.notEqual(sent[468].slots[ether.slot].itemId, 368, "lost, not deleted");
  toggle();
  assert.deepEqual(kept(), [I.REVENANT_ETHER, I.BRONZE_DAGGER].sort(), "off again");
  // In the Wilderness it is lost whatever the toggle says.
  player.setLocation(WILDERNESS());
  buttons.get((387 << 16) | 5)({ player });
  assert.equal(args[2], 0);
  assert.deepEqual(kept(), [I.BRONZE_DAGGER], "standing in the Wilderness");
  // With the toggle on, a real death in Lumbridge still keeps the ether.
  toggle();
  assert.deepEqual(die(t, player, null, LUMBRIDGE(), { kept: true }).kept.sort(), [I.REVENANT_ETHER, I.BRONZE_DAGGER].sort());
});

test("the Items Kept on Death screen lists them as lost, never among the kept items", (t) => {
  const buttons = new Map();
  require("../plugins/interface/ItemsKeptOnDeath.plugin").register({
    core, getPrayerHandler: () => ({ isActivated: () => false, PROTECT_ITEM: 0 }),
    onInterfaceActionButton: (uid, handler) => buttons.set(uid, handler),
    emitCustomEvent: (name, query) => PM.emitCustomEvent(name, query),
  });
  const ids = [RELIC, LARRANS_KEY, I.BRONZE_DAGGER];
  for (const [at, marker] of [[LUMBRIDGE(), 367], [new core.Location(3210, 10100, 0), null]]) {
    const player = actor(t);
    player.setLocation(at);
    ids.forEach((id, slot) => player.getInventory().setItem(slot, new core.Item(id, 1)));
    let args, sent;
    t.mock.method(player.getPacketSender(), "sendInterfaceScript", function (_id, values, _varps, _varbits, inventories) { args = values; sent = inventories; return this; });
    buttons.get((387 << 16) | 5)({ player });
    assert.deepEqual(args.slice(5, 7), [1, I.BRONZE_DAGGER], "only the dagger is kept");
    const states = Object.fromEntries(sent[584].slots.map((slot) => [slot.itemId, sent[468].slots[slot.slot].itemId]));
    for (const id of [RELIC, LARRANS_KEY]) assert.equal(states[id], marker ?? states[RELIC], `${id}`);
    assert.notEqual(states[RELIC], 368, "not deleted");
  }
});
