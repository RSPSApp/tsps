// Run after `yarn build`: node --test tests/ghommals-hilts.test.cjs
// Ghommal's hilts and Ghommal's avernic defenders (plugins/items/GhommalsHilts.plugin.js, #7976): the Trollheim and
// Mor Ul Rek teleports with the tiers' daily limits and the shared count, the cast as captured (rsprox 3284, 819),
// Destinations, the tier check on wielding and combining, and combining and dismantling. Real engine: every plugin
// loaded, a real Player, the items' own handlers through PluginManager and the real task loop.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { Appearance } = require("../dist/game/model/Appearance");
const Hilts = require("../plugins/items/GhommalsHilts.plugin");

const { TIERS, DESTINATIONS, DAILY_ATTRIBUTE } = Hilts._test;
const START = [3222, 3218, 0];
/** The captured Trollheim landings and Shortest Path's: the square they make. */
const TROLLHEIM = { minX: 2898, maxX: 2899, minY: 3709, maxY: 3710 };
const MOR_UL_REK = [2554, 5130, 0];

let core;
let I;
let next = 9700;
/** Combat Achievement tiers for these tests' players: `{ reached, claimed }`, tiers 1-6. Others get the real answer. */
const tiers = new Map();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
  // Registered after the plugins, so it has the last word for the players it knows.
  PM.createApi("GhommalsHiltsTestTiers").onCustomEvent("combat-achievements:tier", (request) => {
    const state = tiers.get(request.player);
    if (!state) return;
    const tier = TIERS.indexOf(request.tier) + 1;
    request.unlocked = state.reached >= tier;
    request.currentThresholdMet = state.reached >= tier;
    request.claimed = (state.claimed ?? state.reached) >= tier;
  });
});
after(() => PM.emitServerShutdown({}));

/** A player at START; `reached` tiers (1-6) by points and `claimed` rewards up to a tier, or the real plugin's. */
function actor(t, { reached, claimed, male = true, at = START } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("ghommal" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  p.needsPlacement = false;
  if (!male) p.getAppearance().look[Appearance.GENDER] = 1;
  if (reached !== undefined) tiers.set(p, { reached, claimed });
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (m) => { messages.push(m); return p.getPacketSender(); });
  const f = { p, messages, tick: 0, animations: [], graphics: [], sounds: [] };
  const animate = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => { f.animations.push([f.tick, animation?.getId()]); return animate(animation); });
  const show = p.performGraphic.bind(p);
  t.mock.method(p, "performGraphic", (graphic) => { if (graphic) f.graphics.push([f.tick, graphic.id, graphic.height, graphic.delay]); return show(graphic); });
  t.after(() => {
    tiers.delete(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    p.setRegistered(false);
  });
  return f;
}

/** Game ticks: the task loop, then what the world's player update does to a moved player (placed). */
function settle(f, ticks = 8) {
  for (let i = 0; i < ticks; i++) {
    f.tick++;
    core.TaskManager.process();
    f.p.needsPlacement = false;
  }
}

function give(f, itemId, amount = 1) {
  f.p.getInventory().add(new core.Item(itemId, amount), false);
  return f.p.getInventory().getSlotForItemId(itemId);
}

function wear(f, itemId) {
  f.p.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(itemId));
}

/** The item's inventory option, through the item action hooks. */
function use(f, itemId, option) {
  const slot = f.p.getInventory().getSlotForItemId(itemId);
  assert.ok(slot >= 0, `carries ${itemId}`);
  const clickType = (core.CacheDefinitions.getItem(itemId).inventoryActions ?? []).indexOf(option) + 1;
  assert.ok(clickType > 0, `the cache's ${option} option on ${itemId}`);
  PM.emitItemAction({ player: f.p, itemId, slot, item: f.p.getInventory().getItems()[slot], option, clickType, handled: false });
}

/** The worn item's option (cache params 451+), as the equipment tab sends it. */
function useWorn(f, itemId, option) {
  const definition = core.CacheDefinitions.getItem(itemId);
  const index = [0, 1, 2, 3, 4, 5, 6, 7].find((n) => definition.params?.get?.(451 + n) === option);
  assert.notEqual(index, undefined, `the cache's worn ${option} on ${itemId}`);
  const slot = core.Equipment.SHIELD_SLOT;
  PM.emitItemAction({ player: f.p, interfaceId: core.Equipment.INVENTORY_INTERFACE_ID, itemId, slot,
    item: f.p.getEquipment().getItems()[slot], clickType: 2 + index, handled: false });
}

function useOn(f, usedId, withId) {
  const inventory = f.p.getInventory();
  const usedItemSlot = inventory.getSlotForItemId(usedId);
  const usedWithItemSlot = inventory.getSlotForItemId(withId);
  PM.emitItemOnItem({ player: f.p, usedItem: inventory.getItems()[usedItemSlot], usedItemId: usedId, usedItemSlot,
    usedWithItem: inventory.getItems()[usedWithItemSlot], usedWithItemId: withId, usedWithItemSlot, handled: false });
}

const at = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()];
const inTrollheim = (f) => {
  const [x, y, z] = at(f);
  return z === 0 && x >= TROLLHEIM.minX && x <= TROLLHEIM.maxX && y >= TROLLHEIM.minY && y <= TROLLHEIM.maxY;
};
const varbit = (f, name) => f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(name));
const home = (f) => {
  f.p.moveTo(new core.Location(...START));
  f.p.needsPlacement = false;
};
const ids = (f) => f.p.getInventory().getItems().filter((item) => item && item.getId() > 0).map((item) => item.getId()).sort((a, b) => a - b);
const seq = (name) => core.CacheDefinitions.getSeqId(name);
const spotanim = (name) => core.CacheDefinitions.getSpotanimId(name);

test("the cache gives each hilt and defender the options this handles, and every cast it can play exists", () => {
  const options = (id) => {
    const definition = core.CacheDefinitions.getItem(id);
    const worn = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => definition.params?.get?.(451 + n)).filter((name) => typeof name === "string");
    return { inventory: (definition.inventoryActions ?? []).filter(Boolean), worn };
  };
  const hilts = [I.GHOMMALS_HILT_1, I.GHOMMALS_HILT_2, I.GHOMMALS_HILT_3, I.GHOMMALS_HILT_4, I.GHOMMALS_HILT_5, I.GHOMMALS_HILT_6];
  hilts.forEach((id, index) => {
    const expected = index < 3 ? ["Trollheim"] : ["Trollheim", "Mor Ul Rek"];
    assert.deepEqual(options(id), { inventory: ["Wield", ...expected, "Drop"], worn: expected }, `hilt ${index + 1}`);
  });
  for (const id of [I.GHOMMALS_AVERNIC_DEFENDER_5, I.GHOMMALS_AVERNIC_DEFENDER_5_L_, I.GHOMMALS_AVERNIC_DEFENDER_6, I.GHOMMALS_AVERNIC_DEFENDER_6_L_]) {
    assert.deepEqual(options(id), { inventory: ["Wield", "Destinations", "Dismantle", "Drop"], worn: ["Trollheim", "Mor Ul Rek"] }, String(id));
  }
  for (const item of Hilts._test.ITEMS.values()) {
    for (const destination of Object.values(DESTINATIONS)) {
      for (const male of [true, false]) {
        const names = Hilts._test.castNames(item, destination, male);
        for (const name of [names.seq, names.reappearSeq]) assert.ok(Number.isInteger(seq(name)), name);
        for (const name of [names.spotanim, names.reappearSpotanim]) assert.ok(Number.isInteger(spotanim(name)), name);
      }
    }
  }
});

test("the cast: the tier's seq, spotanim and area sound on the click, landing 4 ticks later with the reappear ones, the reset a tick after", (t) => {
  const f = actor(t, { reached: 6 });
  const sounds = [];
  t.mock.method(core.Sounds, "playAreaSound", (options) => sounds.push(options));
  give(f, I.GHOMMALS_AVERNIC_DEFENDER_6);
  use(f, I.GHOMMALS_AVERNIC_DEFENDER_6, "Destinations");
  const menu = MultiChatboxPrompt.getPending(f.p);
  assert.deepEqual(menu, { title: "Where would you like to go?", options: ["Trollheim.", "Mor Ul Rek."] });
  MultiChatboxPrompt.handleInterfaceActionClick({ player: f.p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: 1 });
  // rsprox 3284: seq 9840 and spotanim 2273 (height 0) with area sound 200 (delay 65, radius 10) on the click's tick.
  assert.deepEqual(f.animations, [[0, 9840]]);
  assert.deepEqual(f.graphics, [[0, 2273, 0, 0]]);
  assert.deepEqual(sounds.map(({ soundId, delay, radius, x, y }) => [soundId, delay, radius, x, y]), [[200, 65, 10, START[0], START[1]]]);
  settle(f, 3);
  assert.deepEqual(at(f), START, "still casting");
  settle(f, 1);
  assert.ok(inTrollheim(f), String(at(f)));
  // Landing: seq 9842 and spotanim 2275, then the reset (65535) the tick after.
  assert.deepEqual(f.animations, [[0, 9840], [4, 9842]]);
  assert.deepEqual(f.graphics, [[0, 2273, 0, 0], [4, 2275, 0, 0]]);
  settle(f, 1);
  assert.deepEqual(f.animations, [[0, 9840], [4, 9842], [5, 65535]]);
  assert.deepEqual(f.messages, [], "no message for an unlimited teleport");
  assert.equal(varbit(f, "ca_teleport_count_trollheim"), 1, "counted all the same (rsprox 3284: 0 -> 1)");
});

test("the cast follows the item's tier and the character's body, and Mor Ul Rek's spotanims are the red ones", (t) => {
  const f = actor(t, { reached: 6, male: false });
  f.p.setAttribute("mor-ul-rek:access", true);
  give(f, I.GHOMMALS_HILT_4);
  use(f, I.GHOMMALS_HILT_4, "Mor Ul Rek");
  settle(f, 6);
  assert.deepEqual(at(f), MOR_UL_REK);
  assert.deepEqual(f.animations.map(([, id]) => id), [seq("combat_achievements_teleport_woman_tier_4"),
    seq("combat_achievements_teleport_reappear_player_tier_4"), 65535]);
  assert.deepEqual(f.graphics.map(([, id]) => id), [spotanim("combat_achievements_teleport_spotanim_tier_4_red"),
    spotanim("combat_achievements_teleport_reappear_spotanim_tier_4_red")]);
});

test("hilt 1: three Trollheim teleports a day, each told; the fourth is refused", (t) => {
  const f = actor(t, { reached: 1 });
  give(f, I.GHOMMALS_HILT_1);
  for (let use_ = 1; use_ <= 3; use_++) {
    home(f);
    use(f, I.GHOMMALS_HILT_1, "Trollheim");
    settle(f);
    assert.ok(inTrollheim(f), `use ${use_}: ${at(f)}`);
    assert.equal(f.messages.at(-1), `You have used ${use_} of your 3 Trollheim teleports for today.`);
    assert.equal(varbit(f, "ca_teleport_count_trollheim"), use_);
  }
  home(f);
  use(f, I.GHOMMALS_HILT_1, "Trollheim");
  settle(f);
  assert.deepEqual(at(f), START);
  assert.equal(f.messages.at(-1), "You have already used all 3 of your Trollheim teleports for today.");
});

test("the hilts share one count per destination: hilt 2 has two of its five left after hilt 1's three", (t) => {
  const f = actor(t, { reached: 2 });
  give(f, I.GHOMMALS_HILT_1);
  give(f, I.GHOMMALS_HILT_2);
  for (let i = 0; i < 3; i++) {
    home(f);
    use(f, I.GHOMMALS_HILT_1, "Trollheim");
    settle(f);
  }
  for (let i = 0; i < 2; i++) {
    home(f);
    use(f, I.GHOMMALS_HILT_2, "Trollheim");
    settle(f);
    assert.ok(inTrollheim(f));
  }
  assert.equal(f.messages.at(-1), "You have used 5 of your 5 Trollheim teleports for today.");
  home(f);
  use(f, I.GHOMMALS_HILT_2, "Trollheim");
  assert.equal(f.messages.at(-1), "You have already used all 5 of your Trollheim teleports for today.");
  // Mor Ul Rek's count is its own.
  assert.equal(varbit(f, "ca_teleport_count_morulrek"), 0);
});

test("unlimited hilts keep counting, the varbit stopping at what its three bits hold", (t) => {
  const f = actor(t, { reached: 6 });
  wear(f, I.GHOMMALS_HILT_6);
  for (let i = 0; i < 9; i++) {
    home(f);
    useWorn(f, I.GHOMMALS_HILT_6, "Trollheim");
    settle(f);
    assert.ok(inTrollheim(f), `use ${i + 1}`);
  }
  assert.equal(Hilts._test.usesToday(f.p, "trollheim"), 9);
  assert.equal(varbit(f, "ca_teleport_count_trollheim"), 7);
  assert.deepEqual(f.messages, []);
});

test("the day turns at 00:00 UTC: yesterday's uses don't count, and a login sends today's", (t) => {
  const f = actor(t, { reached: 1 });
  give(f, I.GHOMMALS_HILT_1);
  const yesterday = Date.now() - 24 * 60 * 60 * 1000;
  f.p.setAttribute(DAILY_ATTRIBUTE, { at: yesterday, counts: { trollheim: 3 } });
  use(f, I.GHOMMALS_HILT_1, "Trollheim");
  settle(f);
  assert.ok(inTrollheim(f));
  assert.equal(f.messages.at(-1), "You have used 1 of your 3 Trollheim teleports for today.");
  f.p.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("ca_teleport_count_trollheim"), 0);
  Hilts._test.syncOnLogin({ player: f.p });
  assert.equal(varbit(f, "ca_teleport_count_trollheim"), 1);
});

test("the agent's advance_time moves the day's uses back: a day's skip restores the allowance and clears the counter", (t) => {
  const f = actor(t, { reached: 1 });
  give(f, I.GHOMMALS_HILT_1);
  for (let i = 0; i < 3; i++) {
    home(f);
    use(f, I.GHOMMALS_HILT_1, "Trollheim");
    settle(f);
  }
  const event = { player: f.p, ms: 60 * 1000, handledBy: [] };
  PM.emitCustomEvent("agent:advance-time", event);
  assert.deepEqual(event.handledBy.filter((name) => name === "GhommalsHilts"), ["GhommalsHilts"]);
  home(f);
  use(f, I.GHOMMALS_HILT_1, "Trollheim");
  assert.equal(f.messages.at(-1), "You have already used all 3 of your Trollheim teleports for today.", "a minute is not a day");
  PM.emitCustomEvent("agent:advance-time", { player: f.p, ms: 24 * 60 * 60 * 1000, handledBy: [] });
  assert.equal(varbit(f, "ca_teleport_count_trollheim"), 0);
  use(f, I.GHOMMALS_HILT_1, "Trollheim");
  settle(f);
  assert.ok(inTrollheim(f));
  assert.equal(f.messages.at(-1), "You have used 1 of your 3 Trollheim teleports for today.");
});

test("Mor Ul Rek: three a day on hilt 4, five on hilt 5, unlimited on hilt 6, landing in the inner city", (t) => {
  for (const [hilt, limit] of [[I.GHOMMALS_HILT_4, 3], [I.GHOMMALS_HILT_5, 5], [I.GHOMMALS_HILT_6, null]]) {
    const f = actor(t, { reached: 6 });
    f.p.setAttribute("mor-ul-rek:access", true);
    give(f, hilt);
    const uses = limit ?? 8;
    for (let i = 1; i <= uses; i++) {
      home(f);
      use(f, hilt, "Mor Ul Rek");
      settle(f);
      assert.deepEqual(at(f), MOR_UL_REK, `${hilt} use ${i}`);
      if (limit !== null) assert.equal(f.messages.at(-1), `You have used ${i} of your ${limit} Mor Ul Rek teleports for today.`);
    }
    if (limit === null) {
      assert.deepEqual(f.messages, []);
      continue;
    }
    home(f);
    use(f, hilt, "Mor Ul Rek");
    assert.equal(f.messages.at(-1), `You have already used all ${limit} of your Mor Ul Rek teleports for today.`);
    assert.equal(varbit(f, "ca_teleport_count_morulrek"), limit);
  }
});

test("Mor Ul Rek is refused, with the hilt's own line, until the inner city may be entered (MorUiRek.plugin.js)", (t) => {
  const f = actor(t, { reached: 6 });
  give(f, I.GHOMMALS_HILT_6);
  use(f, I.GHOMMALS_HILT_6, "Mor Ul Rek");
  settle(f);
  assert.deepEqual(at(f), START);
  assert.deepEqual(f.messages, ["You need to have shown a fire cape to Tzhaar-Ket to use this teleport."]);
  assert.equal(varbit(f, "ca_teleport_count_morulrek"), 0, "a refusal counts nothing");
  give(f, I.FIRE_CAPE);
  use(f, I.GHOMMALS_HILT_6, "Mor Ul Rek");
  settle(f);
  assert.deepEqual(at(f), MOR_UL_REK, "a fire cape carried lets the player in, as at the doors");
});

test("a hilt above the tier the points reach teleports with that tier's allowance, and not where it has none (Wiki)", (t) => {
  // Hilt 3 at Medium points: five a day, as the Wiki's example.
  const medium = actor(t, { reached: 2, claimed: 3 });
  give(medium, I.GHOMMALS_HILT_3);
  for (let i = 0; i < 5; i++) {
    home(medium);
    use(medium, I.GHOMMALS_HILT_3, "Trollheim");
    settle(medium);
  }
  assert.equal(medium.messages.at(-1), "You have used 5 of your 5 Trollheim teleports for today.");
  home(medium);
  use(medium, I.GHOMMALS_HILT_3, "Trollheim");
  assert.equal(medium.messages.at(-1), "You have already used all 5 of your Trollheim teleports for today.");
  // Hilt 6 at Hard points: Trollheim unlimited, Mor Ul Rek not until Elite.
  const hard = actor(t, { reached: 3, claimed: 6 });
  hard.p.setAttribute("mor-ul-rek:access", true);
  give(hard, I.GHOMMALS_HILT_6);
  use(hard, I.GHOMMALS_HILT_6, "Mor Ul Rek");
  settle(hard);
  assert.deepEqual(at(hard), START);
  assert.equal(hard.messages.at(-1), "You need to have completed the Elite tier of Combat Achievement rewards to use this item.");
  use(hard, I.GHOMMALS_HILT_6, "Trollheim");
  settle(hard);
  assert.ok(inTrollheim(hard));
  // No tier at all: nothing.
  const none = actor(t, { reached: 0, claimed: 1 });
  give(none, I.GHOMMALS_HILT_1);
  use(none, I.GHOMMALS_HILT_1, "Trollheim");
  settle(none);
  assert.deepEqual(at(none), START);
  assert.equal(none.messages.at(-1), "You need to have completed the Easy tier of Combat Achievement rewards to use this item.");
});

test("worn: Trollheim and Mor Ul Rek from the equipment tab, the hilt's and the defender's", (t) => {
  for (const id of [I.GHOMMALS_HILT_5, I.GHOMMALS_AVERNIC_DEFENDER_5_L_]) {
    const f = actor(t, { reached: 6 });
    f.p.setAttribute("mor-ul-rek:access", true);
    wear(f, id);
    useWorn(f, id, "Trollheim");
    settle(f);
    assert.ok(inTrollheim(f), `${id}: ${at(f)}`);
    useWorn(f, id, "Mor Ul Rek");
    settle(f);
    assert.deepEqual(at(f), MOR_UL_REK, String(id));
    assert.equal(f.messages.at(-1), "You have used 1 of your 5 Mor Ul Rek teleports for today.");
  }
});

test("Destinations takes the chosen destination, and nothing once the defender has gone", (t) => {
  const f = actor(t, { reached: 6 });
  f.p.setAttribute("mor-ul-rek:access", true);
  give(f, I.GHOMMALS_AVERNIC_DEFENDER_6_L_);
  use(f, I.GHOMMALS_AVERNIC_DEFENDER_6_L_, "Destinations");
  MultiChatboxPrompt.handleInterfaceActionClick({ player: f.p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: 2 });
  settle(f);
  assert.deepEqual(at(f), MOR_UL_REK);
  home(f);
  use(f, I.GHOMMALS_AVERNIC_DEFENDER_6_L_, "Destinations");
  f.p.getInventory().delete(I.GHOMMALS_AVERNIC_DEFENDER_6_L_, 1);
  MultiChatboxPrompt.handleInterfaceActionClick({ player: f.p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: 1 });
  settle(f);
  assert.deepEqual(at(f), START);
});

test("a teleport refused by the usual checks (deep Wilderness) uses none of the day's teleports", (t) => {
  const f = actor(t, { reached: 1, at: [3100, 3920, 0] });
  f.p.setWildernessLevel(30);
  give(f, I.GHOMMALS_HILT_1);
  use(f, I.GHOMMALS_HILT_1, "Trollheim");
  settle(f);
  assert.deepEqual(at(f), [3100, 3920, 0]);
  assert.match(f.messages.at(-1), /below level 20 of Wilderness/);
  assert.equal(Hilts._test.usesToday(f.p, "trollheim"), 0);
});

test("wielding: each hilt and defender needs its tier's rewards claimed and its points still met", (t) => {
  const cases = [
    [I.GHOMMALS_HILT_1, 1], [I.GHOMMALS_HILT_4, 4], [I.GHOMMALS_HILT_5, 5], [I.GHOMMALS_HILT_6, 6],
    [I.GHOMMALS_AVERNIC_DEFENDER_5, 5], [I.GHOMMALS_AVERNIC_DEFENDER_6_L_, 6],
  ];
  for (const [id, tier] of cases) {
    for (const [state, wields] of [[{ reached: tier - 1, claimed: tier - 1 }, false], [{ reached: tier - 1, claimed: tier }, false],
      [{ reached: tier, claimed: tier - 1 }, false], [{ reached: tier, claimed: tier }, true]]) {
      const f = actor(t, state);
      const slot = give(f, id);
      core.EquipPacketListener.equip(f.p, id, slot, core.Inventory.INTERFACE_ID);
      const worn = f.p.getEquipment().getItems()[core.Equipment.SHIELD_SLOT]?.getId() === id;
      assert.equal(worn, wields, `${id} with ${JSON.stringify(state)}`);
      if (!wields) {
        assert.equal(f.messages.at(-1), `You need to have completed the ${TIERS[tier - 1]} tier of Combat Achievement rewards to use this item.`);
      }
    }
  }
});

test("a fresh account can't wield hilt 5 (the real Combat Achievements answer)", (t) => {
  const f = actor(t);
  const slot = give(f, I.GHOMMALS_HILT_5);
  core.EquipPacketListener.equip(f.p, I.GHOMMALS_HILT_5, slot, core.Inventory.INTERFACE_ID);
  assert.notEqual(f.p.getEquipment().getItems()[core.Equipment.SHIELD_SLOT]?.getId(), I.GHOMMALS_HILT_5);
  assert.deepEqual(f.messages, ["You need to have completed the Master tier of Combat Achievement rewards to use this item."]);
});

test("every task done and the Grandmaster rewards claimed: hilt 6 wields and teleports (the real Combat Achievements path)", (t) => {
  const f = actor(t);
  PM.emitCustomEvent("combat-achievements:complete-all", { player: f.p });
  const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
  const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
  for (const tier of Data.tiers()) Progress.setClaimed(f.p, tier);
  assert.equal(Hilts._test.currentTier(f.p), 6);
  const slot = give(f, I.GHOMMALS_HILT_6);
  core.EquipPacketListener.equip(f.p, I.GHOMMALS_HILT_6, slot, core.Inventory.INTERFACE_ID);
  assert.equal(f.p.getEquipment().getItems()[core.Equipment.SHIELD_SLOT]?.getId(), I.GHOMMALS_HILT_6);
  useWorn(f, I.GHOMMALS_HILT_6, "Trollheim");
  settle(f);
  assert.ok(inTrollheim(f));
});

/** A login's end, once the saved player and every login hook are in. */
const login = (f) => PM.emitCustomEvent("player:bootstrap-complete", { player: f.p, username: f.p.getUsername() });
const worn = (f) => f.p.getEquipment().getItems()[core.Equipment.SHIELD_SLOT]?.getId();
const floorItems = (f, id) => core.ItemOnGroundManager.ownedBy(f.p.getUsername()).filter((pile) => pile.getItem().getId() === id);

test("a login after new tasks: the worn hilt or defender whose tier the points no longer reach comes off", (t) => {
  for (const [id, tier] of [[I.GHOMMALS_HILT_1, 1], [I.GHOMMALS_HILT_6, 6], [I.GHOMMALS_AVERNIC_DEFENDER_5, 5], [I.GHOMMALS_AVERNIC_DEFENDER_6_L_, 6]]) {
    const f = actor(t, { reached: tier - 1, claimed: tier });
    wear(f, id);
    login(f);
    assert.ok(!(worn(f) > 0), `item ${id}`);
    assert.deepEqual(ids(f), [id], "it is in the inventory");
    assert.deepEqual(f.messages, [], "and no line is known for this");
  }
});

test("with a full inventory it drops to the floor for its owner, with the Wiki's line", (t) => {
  const f = actor(t, { reached: 5, claimed: 6 });
  wear(f, I.GHOMMALS_AVERNIC_DEFENDER_6);
  give(f, I.SHARK, 28);
  login(f);
  // As the Fight Caves do on the same event, for a win that was saved before its reward.
  f.p.moveTo(new core.Location(2438, 5168, 0));
  settle(f, 1);
  assert.ok(!(worn(f) > 0));
  assert.equal(f.p.getInventory().getAmount(I.GHOMMALS_AVERNIC_DEFENDER_6), 0);
  assert.deepEqual(f.messages, ["As you were no longer eligible to hold your hilt, it was dropped to the floor."]);
  const piles = floorItems(f, I.GHOMMALS_AVERNIC_DEFENDER_6);
  t.after(() => piles.forEach((pile) => core.ItemOnGroundManager.deregister(pile)));
  assert.equal(piles.length, 1);
  assert.equal(piles[0].getOwner(), f.p.getUsername());
  assert.ok(piles[0].getPosition().equals(f.p.getLocation()), "it lies where the player ended up");
  login(f);
  settle(f, 1);
  assert.equal(floorItems(f, I.GHOMMALS_AVERNIC_DEFENDER_6).length, 1, "a second login drops nothing more");
});

test("with room made by the rest of the login it goes into the inventory after all", (t) => {
  const f = actor(t, { reached: 5, claimed: 6 });
  wear(f, I.GHOMMALS_HILT_6);
  give(f, I.SHARK, 28);
  login(f);
  assert.equal(worn(f), I.GHOMMALS_HILT_6, "not before the login is over");
  f.p.getInventory().deleteNumber(I.SHARK, 1);
  settle(f, 1);
  assert.ok(!(worn(f) > 0));
  assert.equal(f.p.getInventory().getAmount(I.GHOMMALS_HILT_6), 1);
  assert.deepEqual(floorItems(f, I.GHOMMALS_HILT_6), []);
  assert.deepEqual(f.messages, []);
});

test("with the Combat Achievements plugin off, no login takes a hilt", (t) => {
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", (name, event) => (name === "combat-achievements:tier" ? undefined : emit.call(PM, name, event)));
  for (const full of [false, true]) {
    const f = actor(t);
    wear(f, I.GHOMMALS_HILT_3);
    if (full) give(f, I.SHARK, 28);
    login(f);
    settle(f, 2);
    assert.equal(worn(f), I.GHOMMALS_HILT_3);
    assert.deepEqual(f.messages, []);
  }
});

test("a login leaves a hilt whose tier is still held, and any other shield", (t) => {
  for (const id of [I.GHOMMALS_HILT_4, I.AVERNIC_DEFENDER]) {
    const f = actor(t, { reached: 4, claimed: 4 });
    wear(f, id);
    login(f);
    assert.equal(worn(f), id);
    assert.deepEqual(ids(f), []);
  }
});

test("hilt 5 or 6 on an Avernic defender (or the locked one) makes the matching defender, with the tier held", (t) => {
  const cases = [
    [I.GHOMMALS_HILT_5, I.AVERNIC_DEFENDER, I.GHOMMALS_AVERNIC_DEFENDER_5, 5],
    [I.GHOMMALS_HILT_5, I.AVERNIC_DEFENDER_L_, I.GHOMMALS_AVERNIC_DEFENDER_5_L_, 5],
    [I.GHOMMALS_HILT_6, I.AVERNIC_DEFENDER, I.GHOMMALS_AVERNIC_DEFENDER_6, 6],
    [I.GHOMMALS_HILT_6, I.AVERNIC_DEFENDER_L_, I.GHOMMALS_AVERNIC_DEFENDER_6_L_, 6],
  ];
  for (const [hilt, defender, made, tier] of cases) {
    for (const [first, second] of [[hilt, defender], [defender, hilt]]) {
      const f = actor(t, { reached: tier });
      give(f, hilt);
      give(f, defender);
      useOn(f, first, second);
      assert.deepEqual(ids(f), [made]);
      const box = f.p.getDialogueManager().getCurrent();
      const name = (id) => core.CacheDefinitions.getItem(id).name;
      // The transcript's line, without a full stop.
      assert.equal(box?.text, `You combine ${name(hilt)} with your ${name(defender)}, creating ${name(made)}`);
      assert.equal(box?.itemId, made);
    }
  }
});

test("combining needs the hilt's tier: Master for hilt 5, Grandmaster for hilt 6, and nothing changes without it", (t) => {
  for (const [hilt, tier] of [[I.GHOMMALS_HILT_5, "Master"], [I.GHOMMALS_HILT_6, "Grandmaster"]]) {
    const f = actor(t, { reached: TIERS.indexOf(tier), claimed: TIERS.indexOf(tier) + 1 });
    give(f, hilt);
    give(f, I.AVERNIC_DEFENDER);
    useOn(f, hilt, I.AVERNIC_DEFENDER);
    assert.deepEqual(ids(f), [hilt, I.AVERNIC_DEFENDER].sort((a, b) => a - b));
    assert.deepEqual(f.messages, [`You need to have completed the ${tier} tier of Combat Achievements to combine a ${core.CacheDefinitions.getItem(hilt).name}.`]);
  }
  // Hilts 1-4 don't join a defender.
  const f = actor(t, { reached: 6 });
  give(f, I.GHOMMALS_HILT_4);
  give(f, I.AVERNIC_DEFENDER);
  useOn(f, I.GHOMMALS_HILT_4, I.AVERNIC_DEFENDER);
  assert.deepEqual(ids(f), [I.AVERNIC_DEFENDER, I.GHOMMALS_HILT_4].sort((a, b) => a - b));
});

test("Dismantle gives the defender and the hilt back (the transcript's box), and needs room for both", (t) => {
  const cases = [
    [I.GHOMMALS_AVERNIC_DEFENDER_5, I.AVERNIC_DEFENDER, I.GHOMMALS_HILT_5],
    [I.GHOMMALS_AVERNIC_DEFENDER_6_L_, I.AVERNIC_DEFENDER_L_, I.GHOMMALS_HILT_6],
  ];
  for (const [made, defender, hilt] of cases) {
    const f = actor(t, { reached: 0 });
    give(f, made);
    use(f, made, "Dismantle");
    assert.deepEqual(ids(f), [defender, hilt].sort((a, b) => a - b));
    const box = f.p.getDialogueManager().getCurrent();
    const name = (id) => core.CacheDefinitions.getItem(id).name;
    assert.equal(box?.text, `You dismantle your ${name(made)} and are left with an ${name(defender)} and ${name(hilt)}.`);
    assert.deepEqual([box?.firstItemId, box?.secondItemId], [defender, hilt]);
  }
  const full = actor(t, { reached: 6 });
  give(full, I.GHOMMALS_AVERNIC_DEFENDER_6);
  give(full, I.COINS, 1);
  while (full.p.getInventory().getFreeSlots() > 0) give(full, I.BONES);
  use(full, I.GHOMMALS_AVERNIC_DEFENDER_6, "Dismantle");
  assert.ok(full.p.getInventory().contains(I.GHOMMALS_AVERNIC_DEFENDER_6));
  assert.equal(full.messages.at(-1), "You don't have enough inventory space.");
});

test("preset copies neither combine nor dismantle", (t) => {
  const f = actor(t, { reached: 6 });
  give(f, I.GHOMMALS_HILT_6);
  give(f, I.AVERNIC_DEFENDER);
  const defender = f.p.getInventory().getItems()[f.p.getInventory().getSlotForItemId(I.AVERNIC_DEFENDER)];
  defender.setMetaValue(core.Item.PRESET_META, true);
  useOn(f, I.GHOMMALS_HILT_6, I.AVERNIC_DEFENDER);
  assert.deepEqual(ids(f), [I.AVERNIC_DEFENDER, I.GHOMMALS_HILT_6].sort((a, b) => a - b));
  assert.equal(f.messages.at(-1), "Preset items cannot be used for this.");
  const g = actor(t, { reached: 6 });
  give(g, I.GHOMMALS_AVERNIC_DEFENDER_6);
  g.p.getInventory().getItems()[g.p.getInventory().getSlotForItemId(I.GHOMMALS_AVERNIC_DEFENDER_6)].setMetaValue(core.Item.PRESET_META, true);
  use(g, I.GHOMMALS_AVERNIC_DEFENDER_6, "Dismantle");
  assert.deepEqual(ids(g), [I.GHOMMALS_AVERNIC_DEFENDER_6]);
  assert.equal(g.messages.at(-1), "Preset items cannot be used for this.");
});
