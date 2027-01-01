// Run after `yarn build`: node --test tests/blast-furnace.test.cjs
const assert = require("node:assert/strict");
const { test, before, beforeEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { ItemIds, NpcIds } = require("../dist/util/IdEnums");

const spawned = [];
const BlastFurnace = require("../plugins/minigames/BlastFurnace.plugin");
const Machinery = require("../plugins/minigames/blastfurnace/Machinery.BlastFurnace");
const { Location } = require("../dist/game/model/Location");
const { Player } = require("../dist/game/entity/impl/player/Player");
let giantDwarfStarted = false;
let dwarfOperated = true;
let playerIndex = 0;
let nativeRun = false, mockApi;
const prompts = [];
const { init, tick, stateOf, putOre, takeBars, take, fillBucket, foremanCondition, foremanPaid, coolWithWater, stairs, checkDispenser, depositCoins } = BlastFurnace._test;
before(async () => {
 await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(process.cwd());
 PluginManager.getCoreApi().RegionManager.init();
 mockApi = {
  core: {
    ...PluginManager.getCoreApi(),
    WorldDefinition: { hasGlobalWorldTag: () => dwarfOperated },
    MultiChatboxPrompt: {
      showPrompt(_, player, title, choices, beforeSelect) {
        prompts.push({ player, title, choices: choices.map((choice, i) =>
          i % 2 ? () => beforeSelect((i - 1) / 2) && choice() : choice) });
        return true;
      },
    },
  },
  spawnNpc: ({ id }) => {
    const npc = {
      id, removed: false, inViewMoves: [], plainMoves: 0,
      moveTo() { npc.plainMoves++; },
      teleportInView(location) { npc.inViewMoves.push([location.getX(), location.getY()]); },
      // Each animation with the number of in-view steps taken before it.
      animations: [],
      performAnimation(animation) { npc.animations.push([animation.getId(), npc.inViewMoves.length]); },
      setScriptedMovement() {},
    };
    spawned.push(npc);
    return npc;
  },
  removeNpc: (npc) => { npc.removed = true; },
  emitCustomEvent(name, request) {
    if (name === "quest:is-started") request.started = giantDwarfStarted;
    // The Skillcapes plugin's answer (Common.SkillCapes.js): the Smithing cape's perk, which the max cape has too.
    if (name === "skillcape:has-perk" && request.skill === "SMITHING") {
      const cape = request.player.getEquipment().getItems()[Equipment.CAPE_SLOT]?.getId?.();
      request.result = [ItemIds.SMITHING_CAPE, ItemIds.SMITHING_CAPE_T_, ItemIds.MAX_CAPE].includes(cape);
    }
  },
  getTaskManager: () => ({ submit: (task) => task.setRunning(true) }),
 };
 init(mockApi);
});

const DISPENSER = 936;
/** Ticks from loading the belt to the load reaching the pot: three steps, the fall, then landing. */
const BELT_TICKS = 5;

function player({ smithing = 99, items = {}, hands = -1, cape = -1 } = {}) {
  const attributes = new Map();
  const inventory = new Map(Object.entries(items).map(([id, amount]) => [Number(id), amount]));
  const equipment = new Array(14).fill(null);
  if (hands !== -1) equipment[Equipment.HANDS_SLOT] = { getId: () => hands };
  if (cape !== -1) equipment[Equipment.CAPE_SLOT] = { getId: () => cape };
  const p = {
    messages: [], spam: [], xp: 0, varbits: new Map(), dialogues: 0, statement: null, sounds: [], menu: null, inventory, locAnims: [],
    index: ++playerIndex, location: new Location(1940, 4960, 0), runEnergy: 10000, moving: false,
    getIndex: () => p.index,
    getLocation: () => p.location,
    isRegistered: () => true,
    isPlayer: () => true,
    getHitpoints: () => 99,
    getNpcTransformationId: () => -1,
    getMovementQueue: () => ({ size: () => p.moving ? 1 : 0 }),
    getForceMovement: () => null,
    getUpdateFlag: () => ({ flagged: () => false }),
    getTeleportSerial: () => 0,
    getInterfaceOpens: () => 0,
    getRunEnergy: Player.prototype.getRunEnergy,
    getRunEnergyUnits: Player.prototype.getRunEnergyUnits,
    setRunEnergy: Player.prototype.setRunEnergy,
    setRunEnergyUnits: Player.prototype.setRunEnergyUnits,
    setPositionToFace() {},
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({
      getAmount: (id) => inventory.get(id) ?? 0,
      contains: (id) => (inventory.get(id) ?? 0) > 0,
      getFreeSlots: () => 28 - [...inventory.values()].reduce((sum, n) => sum + n, 0),
      getAddableAmount: (item) => Math.min(item.getAmount(), Math.max(0, 28 - [...inventory.values()].reduce((sum, n) => sum + n, 0))),
      deleteNumber: (id, n) => inventory.set(id, inventory.get(id) - n),
      addItem: (item) => inventory.set(item.getId(), (inventory.get(item.getId()) ?? 0) + item.getAmount()),
      add: (item) => inventory.set(item.getId(), (inventory.get(item.getId()) ?? 0) + item.getAmount()),
      refreshItems() {},
      // Slots, one unit each (as getFreeSlots counts them), in map order: the bucket swaps replace by slot.
      getItems: () => [...inventory].flatMap(([id, n]) => Array.from({ length: Math.max(0, n) }, () => new (PluginManager.getCoreApi().Item)(id, 1))),
      getSlotForItemId(id) { return this.getItems().findIndex((item) => item.getId() === id); },
      setItem(slot, item) {
        const old = this.getItems()[slot];
        if (old) inventory.set(old.getId(), inventory.get(old.getId()) - 1);
        inventory.set(item.getId(), (inventory.get(item.getId()) ?? 0) + item.getAmount());
        return this;
      },
    }),
    getEquipment: () => ({ getItems: () => equipment }),
    getSkillManager: () => ({ getCurrentLevel: () => smithing, getMaxLevel: () => smithing, addExperiences: (_, xp) => { p.xp += xp; } }),
    getPacketSender() {
      const sender = new Proxy({}, { get: (_, name) => {
        if (name === "withChatboxOwner") return (owner, present) => { p.owner = owner; return present(); };
        if (name === "getChatboxOwner") return () => p.owner;
        if (name === "getInterruptibleInterfaceOpens") return () => 0;
        if (name === "getSubInterfaceAt") return () => undefined;
        if (name === "hasInputPrompt") return () => false;
        if (name === "getVarbit") return (id) => p.varbits.get(id) ?? 0;
        return (...args) => {
          if (name === "sendVarbit") p.varbits.set(args[0], args[1]);
          if (name === "sendCreationMenu") p.menu = args[0];
          if (name === "sendSound") p.sounds.push(args[0]);
          if (name === "sendObjectAnimation") p.locAnims.push(args);
          if (name === "sendTypedMessage") p.spam.push(args[1]);
          return sender;
        };
      } });
      return sender;
    },
    getDialogueManager: () => ({ startDialogues: (chain) => { p.dialogues++; p.statement = chain.getDialogues().get(0)?.getText(); p.statementItem = chain.getDialogues().get(0)?.getItemId?.(); } }),
    sendMessage: (message) => p.messages.push(message),
    performAnimation() {},
  };
  return p;
}

function loadedOre(p, id) {
  return (stateOf(p).ores[id] ?? 0) + stateOf(p).conveyor.filter((load) => load.item === id)
    .reduce((sum, load) => sum + load.count, 0);
}

function ticks(count) {
  for (let i = 0; i < count; i++) tick();
}

beforeEach(() => {
  if (nativeRun) return;
  dwarfOperated = true;
  Machinery._test.reset();
  ticks(10); // let anything a previous test left on the belt or pouring finish
  spawned.length = 0;
});

function manualTicks(count) {
  for (let i = 0; i < count; i++) {
    for (const operation of [...Machinery._test.snapshot().operators.values()]) operation.task.execute();
    tick();
  }
}

const station = (player) => ({ player, object: { getLocation: () => player.getLocation() } });

test("coal bags must be emptied before belt loading; excess inventory coal remains carried", () => {
  const p = player({ items: { [ItemIds.COAL]: 10, [ItemIds.MITHRIL_ORE]: 1 } });
  stateOf(p).coffer = 1000;
  stateOf(p).ores[ItemIds.COAL] = 240;
  p.setAttribute("storage-items:coal-bag", [[ItemIds.COAL, 27]]);
  putOre(p);
  assert.equal(loadedOre(p, ItemIds.COAL), 250);
  assert.deepEqual(p.getAttribute("storage-items:coal-bag"), [[ItemIds.COAL, 27]], "Put-ore-on does not auto-empty a bag");
  assert.equal(p.inventory.get(ItemIds.COAL), 0);
  assert.equal(loadedOre(p, ItemIds.MITHRIL_ORE), 1);
  const Storage = require("../plugins/items/storage/Common.StorageItems");
  Storage.init({ core: PluginManager.getCoreApi() });
  Storage.emptyToInventory(p, { key: "coal-bag" });
  putOre(p);
  assert.equal(loadedOre(p, ItemIds.COAL), 254);
  assert.equal(p.inventory.get(ItemIds.COAL), 23, "unloaded coal remains when the furnace is full");
});

test("manual worlds require pedals and heat, not a coffer deposit", (t) => {
  dwarfOperated = false;
  t.mock.method(Math, "random", () => 1);
  const loader = player({ items: { [ItemIds.IRON_ORE]: 3, [ItemIds.SPADE]: 1 } });
  BlastFurnace._test.enterRoom({ player: loader });
  putOre(loader);
  ticks(4); // with the pedalling below, under the 50 ticks a fuel load lasts
  assert.equal(stateOf(loader).bars[ItemIds.IRON_BAR], undefined, "stationary conveyor");
  Machinery._test.pedal(station(loader));
  manualTicks(BELT_TICKS);
  assert.equal(stateOf(loader).bars[ItemIds.IRON_BAR], undefined, "cold furnace");
  assert.equal(loader.getRunEnergy(), 98);
  Machinery.leave(loader);
  Machinery._test.collectCoke({ player: loader });
  Machinery._test.refuel({ player: loader });
  assert.equal(loader.inventory.get(ItemIds.SPADE), 1, "refueling returns the spade");
  const pumper = player();
  Machinery._test.pump(station(pumper));
  manualTicks(40);
  assert.equal(stateOf(loader).bars[ItemIds.IRON_BAR], 3);
  assert.equal(pumper.xp, 40 * 2 + 1.5, "Strength plus contribution XP");
  assert.equal(stateOf(loader).coffer, 0);
  BlastFurnace._test.leaveRoom({ player: loader });
});

test("lead and cupronickel use their shared recipes and nickel cannot fill the pot", () => {
  const lead = player({ items: { [ItemIds.LEAD_ORE]: 4 } });
  stateOf(lead).coffer = 1000;
  putOre(lead);
  ticks(BELT_TICKS + 1);
  assert.equal(stateOf(lead).bars[ItemIds.LEAD_BAR], 2);
  assert.equal(lead.xp, 31);
  const nickel = player({ items: { [ItemIds.NICKEL_ORE]: 28 } });
  stateOf(nickel).coffer = 1000;
  putOre(nickel);
  ticks(BELT_TICKS);
  assert.equal(stateOf(nickel).ores[ItemIds.NICKEL_ORE], 14);
  nickel.inventory.set(ItemIds.COPPER_ORE, 28);
  putOre(nickel);
  ticks(BELT_TICKS + 1);
  assert.equal(stateOf(nickel).bars[ItemIds.CUPRONICKEL_BAR], 7);
  assert.equal(nickel.xp, 7 * 42);
  assert.equal(stateOf(nickel).ores[ItemIds.NICKEL_ORE], 7);
  assert.equal(nickel.inventory.get(ItemIds.COPPER_ORE), 14, "the shared primary-ore limit still applies");
  const mixed = player({ items: { [ItemIds.NICKEL_ORE]: 28 } });
  stateOf(mixed).coffer = 1000;
  stateOf(mixed).ores[ItemIds.IRON_ORE] = 20;
  putOre(mixed);
  assert.equal(loadedOre(mixed, ItemIds.NICKEL_ORE), 8);
});

test("emptying requires confirmation, destroys only owned ore and clears its conveyor NPCs", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 5 } }), other = player({ items: { [ItemIds.GOLD_ORE]: 2 } });
  stateOf(p).coffer = stateOf(other).coffer = 1000;
  putOre(p); putOre(other);
  BlastFurnace._test.checkPot({ player: p });
  prompts.at(-1).choices[3]();
  assert.equal(loadedOre(p, ItemIds.IRON_ORE), 5, "selecting Empty alone destroys nothing");
  prompts.at(-1).choices[1]();
  ticks(BELT_TICKS + 1);
  assert.deepEqual(stateOf(p).ores, {});
  assert.equal(stateOf(p).bars[ItemIds.IRON_BAR], undefined);
  assert.equal(stateOf(other).bars[ItemIds.GOLD_BAR], 2);
});

test("the dispenser holds at most 28 bars per metal", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 28 } });
  stateOf(p).coffer = 1000;
  stateOf(p).bars[ItemIds.GOLD_BAR] = 27;
  putOre(p);
  ticks(BELT_TICKS + 1);
  assert.equal(stateOf(p).bars[ItemIds.IRON_BAR], 28);
  assert.equal(stateOf(p).ores[ItemIds.IRON_ORE], 0);
  p.inventory.set(ItemIds.IRON_ORE, 1);
  putOre(p);
  ticks(BELT_TICKS);
  assert.equal(stateOf(p).bars[ItemIds.IRON_BAR], 28);
  assert.equal(p.inventory.get(ItemIds.IRON_ORE), 1, "ore stays carried when a metal's dispenser is full");
});

test("manual machine actions stop for movement, exhaustion and logout", () => {
  dwarfOperated = false;
  const p = player();
  Machinery._test.pedal(station(p));
  p.moving = true;
  manualTicks(1);
  assert.equal(Machinery._test.snapshot().operators.size, 0);
  p.moving = false;
  p.setRunEnergy(0);
  Machinery._test.pedal(station(p));
  manualTicks(1);
  assert.equal(Machinery._test.snapshot().operators.size, 0);
  Machinery._test.pump(station(p));
  BlastFurnace._test.logout({ player: p });
  assert.equal(Machinery._test.snapshot().operators.size, 0);
});

test("pedalling charges a whole energy point per two ticks, including across restarts", () => {
  dwarfOperated = false;
  const p = player();
  Machinery._test.pedal(station(p));
  manualTicks(1);
  assert.equal(p.getRunEnergy(), 100);
  Machinery.leave(p);
  Machinery._test.pedal(station(p));
  manualTicks(1);
  assert.equal(p.getRunEnergy(), 99);
  manualTicks(18);
  assert.equal(p.getRunEnergy(), 90);
  assert.equal(p.xp, 20);
});

test("Dumpy repeats the captured nine-tick coke and animation sequence", (t) => {
  const core = PluginManager.getCoreApi();
  const events = [];
  let cycle = 0;
  const stoker = {
    getId: () => core.NpcIdentifiers.DUMPY,
    getLocation: () => new Location(1955, 4967, 0),
    isRegistered: () => true,
    setNpcTransformationId: (id) => events.push([cycle, "form", id]),
    performAnimation: (animation) => events.push([cycle, "animation", animation.getId(), animation.getDelay()]),
  };
  t.mock.method(core.World, "getNpcs", () => [stoker]);
  Machinery._test.startup();
  for (cycle = 0; cycle < 18; cycle++) tick();
  const oneCycle = [
    [0, "form", core.NpcIdentifiers.DUMPY],
    [0, "animation", core.CacheDefinitions.getSeqId("human_shovel_coke_up"), 15],
    [1, "form", core.NpcIdentifiers.DUMPY_2],
    [2, "animation", core.CacheDefinitions.getSeqId("human_shovel_coke_down"), 15],
    [4, "form", core.NpcIdentifiers.DUMPY],
    [4, "animation", core.CacheDefinitions.getSeqId("human_shovel_coke_fin"), 0],
  ];
  assert.deepEqual(events, [...oneCycle, ...oneCycle.map(([at, ...rest]) => [at + 9, ...rest])]);
});

test("collecting old bars or reentering cannot smelt ore still on a stopped conveyor", (t) => {
  dwarfOperated = false;
  t.mock.method(Math, "random", () => 1);
  const p = player({ items: { [ItemIds.GOLD_ORE]: 3 } });
  const pumper = player({ items: { [ItemIds.SPADE]: 1 } });
  Machinery._test.collectCoke({ player: pumper });
  Machinery._test.refuel({ player: pumper });
  Machinery._test.pump(station(pumper));
  manualTicks(40);
  stateOf(p).bars[ItemIds.IRON_BAR] = 1;
  p.varbits.set(DISPENSER, 3);
  putOre(p);
  take(p, ItemIds.IRON_BAR, 1);
  assert.equal(stateOf(p).bars[ItemIds.GOLD_BAR], undefined);
  BlastFurnace._test.enterRoom({ player: p });
  assert.equal(stateOf(p).bars[ItemIds.GOLD_BAR], undefined);
  assert.equal(loadedOre(p, ItemIds.GOLD_ORE), 3);
  Machinery._test.pedal(station(p));
  manualTicks(BELT_TICKS);
  assert.equal(stateOf(p).bars[ItemIds.GOLD_BAR], 3);
  BlastFurnace._test.leaveRoom({ player: p });
});

test("manual actions cannot be used outside the furnace", () => {
  dwarfOperated = false;
  const p = player({ items: { [ItemIds.SPADE]: 1 } });
  p.location = new Location(3222, 3218, 0);
  Machinery._test.collectCoke({ player: p });
  Machinery._test.pedal(station(p));
  assert.equal(p.inventory.get(ItemIds.SPADE), 1);
  assert.equal(Machinery._test.snapshot().operators.size, 0);
});

test("manual contribution is 1.5 XP per pour, has a ten-tick cooldown and expires", () => {
  dwarfOperated = false;
  const p = player();
  Machinery.contribute(p);
  Machinery.contribution();
  Machinery.contribution();
  assert.equal(p.xp, 1.5);
  manualTicks(10);
  Machinery.contribution();
  assert.equal(p.xp, 3);
  manualTicks(101);
  Machinery.contribution();
  assert.equal(p.xp, 3);
});

test("pouring bars and a stale hot-bar menu cannot bypass cooling", () => {
  const p = player();
  stateOf(p).bars[ItemIds.IRON_BAR] = 5;
  p.varbits.set(DISPENSER, 1);
  takeBars({ player: p });
  take(p, ItemIds.IRON_BAR, 5);
  assert.equal(p.menu, null);
  assert.equal(p.inventory.get(ItemIds.IRON_BAR), undefined);
  p.varbits.set(DISPENSER, 2);
  take(p, ItemIds.IRON_BAR, 5);
  assert.equal(stateOf(p).bars[ItemIds.IRON_BAR], 5);
});

// Captured (rsprox, recs 96, 1757, 3278): the sink line is spam; taking bars names the count in a
// message box (Wiki changelog: "A message displaying the numbers of bars withdrawn"). The belt line
// is the rev 241/242 wording (17 normal-world recordings, e.g. 1001645 tick 126).
test("the belt, sink and dispenser give the recorded feedback", () => {
  const p = player({ items: { [ItemIds.MITHRIL_ORE]: 3, [ItemIds.BUCKET]: 1 } });
  stateOf(p).coffer = 1000;
  putOre(p);
  assert.equal(p.spam.at(-1), "Your ore goes onto the conveyor belt.");
  fillBucket({ player: p });
  assert.equal(p.spam.at(-1), "You fill the bucket from the sink.");
  assert.deepEqual(p.sounds, [2739, 2609]);
  assert.equal(p.inventory.get(ItemIds.BUCKET_OF_WATER), 1);
  stateOf(p).bars[ItemIds.MITHRIL_BAR] = 23;
  p.varbits.set(DISPENSER, 3);
  take(p, ItemIds.MITHRIL_BAR, 23);
  assert.equal(p.statement, "You take 23 mithril bars from the dispenser.");
  assert.equal(p.messages.length, 0);
});

// rsprox 1001645 tick 170 (also 1001653, 1001957, 1001962): one bar is "one", not "1".
test("taking a single bar names it as one", () => {
  const p = player();
  stateOf(p).bars[ItemIds.IRON_BAR] = 1;
  p.varbits.set(DISPENSER, 3);
  take(p, ItemIds.IRON_BAR, 1);
  assert.equal(p.statement, "You take one iron bar from the dispenser.");
});

// rsprox rev 241/242 (e.g. 1001943 ticks 75-77): for an ice-gloves wearer varbit 936 goes 1, 2, 3
// in the tick the pour ends.
test("cold gloves see the bars cooled as soon as they finish pouring", () => {
  for (const hands of [ItemIds.ICE_GLOVES, ItemIds.SMITHS_GLOVES_I_]) {
    const p = player({ items: { [ItemIds.IRON_ORE]: 3 }, hands });
    stateOf(p).coffer = 1000;
    putOre(p);
    ticks(BELT_TICKS);
    assert.equal(p.xp, 0);
    ticks(1);
    assert.equal(p.varbits.get(DISPENSER), 1);
    ticks(1);
    assert.equal(p.varbits.get(DISPENSER), 1, "without a waiting Take the full pour runs");
    ticks(1);
    assert.equal(p.varbits.get(DISPENSER), 3, "cooled for the wearer");
  }
});

// rsprox 1001645 ticks 164-168, 1001943 ticks 72-77: Take clicked while the ore is still on the belt
// opens the menu the tick the bars can be taken.
test("an early Take waits for the player's bars and opens the menu when they are ready", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 3 }, hands: ItemIds.ICE_GLOVES });
  stateOf(p).coffer = 1000;
  putOre(p);
  takeBars({ player: p });
  assert.equal(p.statement, null, "no empty-dispenser box while the ore is coming");
  assert.equal(p.menu, null);
  ticks(BELT_TICKS);
  assert.equal(p.menu, null, "ore just landed");
  ticks(1);
  assert.equal(p.varbits.get(DISPENSER), 3);
  assert.deepEqual(p.menu.getItems(), [ItemIds.IRON_BAR]);
  ticks(5);
  assert.equal(p.statement, null, "opened once");
});

// The empty dispenser's op1 is labelled "Check" (loc 9093); rsprox rev 241/242 answers it as Take.
test("op1 on the empty dispenser waits for coming bars, or says it has none", () => {
  const empty = player();
  checkDispenser({ player: empty, clickType: 1 });
  assert.equal(empty.statement, "The dispenser doesn't contain any bars.");
  const p = player({ items: { [ItemIds.IRON_ORE]: 3 }, hands: ItemIds.ICE_GLOVES });
  stateOf(p).coffer = 1000;
  putOre(p);
  checkDispenser({ player: p, clickType: 1 });
  assert.equal(p.statement, null);
  ticks(BELT_TICKS + 2);
  assert.deepEqual(p.menu.getItems(), [ItemIds.IRON_BAR]);
});

// Review r1: only a load that will pour bars holds the click; otherwise main's empty-dispenser box.
test("an early Take on a load that pours nothing still says the dispenser is empty", () => {
  const coal = player({ items: { [ItemIds.COAL]: 3 }, hands: ItemIds.ICE_GLOVES });
  stateOf(coal).coffer = 1000;
  putOre(coal);
  takeBars({ player: coal });
  assert.equal(coal.statement, "The dispenser doesn't contain any bars.", "coal alone");
  const unpaid = player({ items: { [ItemIds.IRON_ORE]: 3 }, hands: ItemIds.ICE_GLOVES });
  stateOf(unpaid).coffer = 1000;
  putOre(unpaid);
  stateOf(unpaid).coffer = 0;
  takeBars({ player: unpaid });
  assert.equal(unpaid.statement, "The dispenser doesn't contain any bars.", "empty coffer stalls the belt");
  dwarfOperated = false;
  const stopped = player({ items: { [ItemIds.IRON_ORE]: 3 }, hands: ItemIds.ICE_GLOVES });
  stateOf(stopped).conveyor.push({ item: ItemIds.IRON_ORE, count: 3, tiles: 0 });
  takeBars({ player: stopped });
  assert.equal(stopped.statement, "The dispenser doesn't contain any bars.", "nobody pedalling");
});

test("an early Take leaves an interface opened meanwhile alone", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 3 }, hands: ItemIds.ICE_GLOVES });
  p.getInterfaceId = () => 12;
  stateOf(p).coffer = 1000;
  putOre(p);
  takeBars({ player: p });
  ticks(BELT_TICKS + 2);
  assert.equal(p.varbits.get(DISPENSER), 3);
  assert.equal(p.menu, null);
});

test("walking off cancels an early Take", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 3 }, hands: ItemIds.ICE_GLOVES });
  stateOf(p).coffer = 1000;
  putOre(p);
  takeBars({ player: p });
  p.location = new Location(1945, 4960, 0);
  ticks(BELT_TICKS + 2);
  assert.equal(p.varbits.get(DISPENSER), 1, "a cancelled Take cannot shorten the pour");
  ticks(1);
  assert.equal(p.varbits.get(DISPENSER), 3);
  assert.equal(p.menu, null);
});

// Review r2: emptying the pot drops the wait, so the next load's pour doesn't open the menu unasked.
test("emptying the pot cancels an early Take", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 6 }, hands: ItemIds.ICE_GLOVES });
  stateOf(p).coffer = 1000;
  p.inventory.set(ItemIds.IRON_ORE, 3);
  putOre(p);
  takeBars({ player: p });
  BlastFurnace._test.checkPot({ player: p });
  prompts.at(-1).choices[3]();
  prompts.at(-1).choices[1]();
  assert.deepEqual(stateOf(p).conveyor, [], "the first load is destroyed");
  p.inventory.set(ItemIds.IRON_ORE, 3);
  putOre(p);
  ticks(BELT_TICKS + 2);
  assert.equal(p.varbits.get(DISPENSER), 1, "a cancelled Take cannot shorten the pour");
  ticks(1);
  assert.equal(p.varbits.get(DISPENSER), 3, "the second load poured");
  assert.equal(p.menu, null, "no menu without a new click");
});

// Self-review r1: a load stalled by an empty coffer drops the wait; refilling later opens nothing.
test("a stalled belt cancels an early Take", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 3 }, hands: ItemIds.ICE_GLOVES });
  stateOf(p).coffer = 1000;
  putOre(p);
  takeBars({ player: p });
  stateOf(p).coffer = 0;
  ticks(20);
  stateOf(p).coffer = 1000;
  ticks(8);
  assert.equal(p.varbits.get(DISPENSER), 3, "the load poured after the refill");
  assert.equal(p.menu, null, "no menu without a new click");
});

test("a stalled later load does not cancel Take during a pour", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 3 }, hands: ItemIds.ICE_GLOVES });
  stateOf(p).coffer = 1000;
  putOre(p);
  ticks(BELT_TICKS + 1);
  assert.equal(p.varbits.get(DISPENSER), 1, "the first load is pouring");
  p.inventory.set(ItemIds.IRON_ORE, 3);
  putOre(p);
  stateOf(p).coffer = 0;
  takeBars({ player: p });
  ticks(8);
  assert.equal(p.varbits.get(DISPENSER), 3);
  assert.deepEqual(p.menu.getItems(), [ItemIds.IRON_BAR]);
});

test("water cools other hot bars within five tiles", () => {
  const p = player({ items: { [ItemIds.BUCKET_OF_WATER]: 1 } }), nearby = player(), distant = player();
  distant.location = new Location(1955, 4975, 0);
  for (const actor of [p, nearby, distant]) {
    stateOf(actor).bars[ItemIds.IRON_BAR] = 1;
    BlastFurnace._test.enterRoom({ player: actor });
    actor.varbits.set(DISPENSER, 2);
  }
  coolWithWater({ player: p, objectId: 9092, itemId: ItemIds.BUCKET_OF_WATER });
  assert.equal(nearby.varbits.get(DISPENSER), 3);
  assert.equal(distant.varbits.get(DISPENSER), 2);
  for (const actor of [p, nearby, distant]) BlastFurnace._test.leaveRoom({ player: actor });
});

test("helpers with no hot bars can cool another player's bars, using one bucket", () => {
  for (const helperState of [0, 3]) {
    const helper = player({ items: { [ItemIds.BUCKET_OF_WATER]: 1 } }), owner = player();
    BlastFurnace._test.enterRoom({ player: owner });
    stateOf(owner).bars[ItemIds.IRON_BAR] = 1;
    owner.varbits.set(DISPENSER, 2);
    helper.varbits.set(DISPENSER, helperState);
    coolWithWater({ player: helper, objectId: 9092, itemId: ItemIds.BUCKET_OF_WATER });
    assert.equal(owner.varbits.get(DISPENSER), 3);
    assert.equal(helper.inventory.get(ItemIds.BUCKET_OF_WATER), 0);
    assert.equal(helper.inventory.get(ItemIds.BUCKET), 1);
    BlastFurnace._test.leaveRoom({ player: owner });
  }
  const nobody = player({ items: { [ItemIds.BUCKET_OF_WATER]: 1 } });
  coolWithWater({ player: nobody, objectId: 9092, itemId: ItemIds.BUCKET_OF_WATER });
  assert.equal(nobody.inventory.get(ItemIds.BUCKET_OF_WATER), 1);
});

test("entering animates the three belt pieces and all five gears, as captured", () => {
  Machinery._test.startup();
  const p = player();
  BlastFurnace._test.enterRoom({ player: p });
  const sent = p.locAnims.map(([object, animation]) =>
    `${object.getLocation().getX()},${object.getLocation().getY()}:${animation.getId()}`);
  // rsprox 105653 tick 516: 2435 on the belt, 2436 on the drive belts, cogs and gear box.
  assert.deepEqual(sent.sort(), [
    "1943,4965:2435", "1943,4966:2435", "1943,4967:2435",
    "1944,4965:2436", "1944,4967:2436", "1945,4965:2436", "1945,4966:2436", "1945,4967:2436",
  ]);
  BlastFurnace._test.leaveRoom({ player: p });
});

test("overheating breaks parts without damage; hammer repairs award XP only once", (t) => {
  dwarfOperated = false;
  t.mock.method(Math, "random", () => 1);
  Machinery._test.startup();
  const stoker = player({ items: { [ItemIds.SPADE]: 1, [ItemIds.HAMMER]: 1 } });
  for (let i = 0; i < 3; i++) {
    Machinery._test.collectCoke({ player: stoker });
    Machinery._test.refuel({ player: stoker });
  }
  Machinery._test.pump(station(stoker));
  manualTicks(100);
  const state = Machinery._test.snapshot();
  assert.equal(state.heat, 0);
  assert.equal(state.operators.size, 0);
  assert.equal(state.parts.length, 4);
  assert.ok(state.parts.every((part) => part.broken));
  const xp = stoker.xp;
  const event = { player: stoker, object: state.parts[0].object };
  Machinery._test.repair(event);
  Machinery._test.repair(event);
  assert.equal(stoker.xp, xp + 50);
  assert.equal(state.parts[0].broken, false);
});

test("an Imcando hammer in either hand's version repairs a part (Wiki, Imcando hammer)", (t) => {
  dwarfOperated = false;
  t.mock.method(Math, "random", () => 1);
  Machinery._test.startup();
  for (const hammer of [ItemIds.IMCANDO_HAMMER, ItemIds.IMCANDO_HAMMER_OFF_HAND_]) {
    const [part] = Machinery._test.snapshot().parts;
    part.broken = true;
    Machinery._test.repair({ player: player(), object: part.object });
    assert.equal(part.broken, true, "without a hammer it stays broken");
    Machinery._test.repair({ player: player({ items: { [hammer]: 1 } }), object: part.object });
    assert.equal(part.broken, false, `${hammer}`);
  }
});

test("ore needs coins in the coffer and, under 60 Smithing, the foreman's permit", () => {
  const p = player({ smithing: 50, items: { [ItemIds.IRON_ORE]: 5 } });
  putOre(p);
  assert.equal(p.inventory.get(ItemIds.IRON_ORE), 5, "empty coffer");
  stateOf(p).coffer = 1000;
  putOre(p);
  assert.equal(p.inventory.get(ItemIds.IRON_ORE), 5, "no permit");
  stateOf(p).permitUntil = Date.now() + 60_000;
  putOre(p);
  assert.equal(p.inventory.get(ItemIds.IRON_ORE), 0);
  assert.equal(loadedOre(p, ItemIds.IRON_ORE), 5);
});

test("iron with coal smelts into steel with half the coal; the rest is iron", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 10, [ItemIds.COAL]: 6 } });
  stateOf(p).coffer = 1000;
  putOre(p);
  assert.equal(spawned.length, 2, "one ore npc per type");
  ticks(BELT_TICKS - 1);
  assert.equal(stateOf(p).bars[ItemIds.STEEL_BAR], undefined, "still on the belt");
  ticks(1);
  assert.equal(stateOf(p).ores[ItemIds.IRON_ORE], 10);
  assert.equal(p.varbits.get(943) ?? 0, 0);
  assert.equal(p.xp, 0);
  ticks(1);
  assert.deepEqual([stateOf(p).bars[ItemIds.STEEL_BAR], stateOf(p).bars[ItemIds.IRON_BAR]], [6, 4]);
  assert.equal(stateOf(p).ores[ItemIds.COAL], 0);
  assert.ok(Math.abs(p.xp - (6 * 17.5 + 4 * 12.5)) < 1e-9);
  assert.equal(p.varbits.get(943), 6, "steel bar varbit");
  assert.equal(p.varbits.get(DISPENSER), 1, "pouring");
});

// Issue 6665: clients drop an NPC from view for the tick of a plain moveTo, so an ore moved that way
// every tick was never drawn after it spawned. Live floats it along with an in-view teleport (as the
// Motherlode Mine pay-dirt does, #6420).
test("ore rides the belt one tile a tick with in-view teleports, never a plain moveTo", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 4 } });
  stateOf(p).coffer = 1000;
  putOre(p);
  assert.equal(spawned.length, 1, "one ore npc");
  ticks(3);
  assert.deepEqual(spawned[0].inViewMoves, [[1942, 4965], [1942, 4964], [1942, 4963]]);
  assert.equal(spawned[0].plainMoves, 0, "a plain moveTo hides the ore for the tick");
});

// Issue 7629: the fall sent with the last step played while the client was still walking the ore,
// a tile short of the pot. rsprox 105653: the ore stops on 1942,4963, falls (2434) the next tick
// standing still, and is gone the tick after.
test("ore falls into the pot the tick after its last step, then lands", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 4 } });
  stateOf(p).coffer = 1000;
  putOre(p);
  const [ore] = spawned;
  ticks(3);
  assert.deepEqual(ore.animations, [], "no fall with the last step");
  ticks(1);
  assert.deepEqual(ore.animations, [[2434, 3]], "the fall plays standing on the last tile");
  assert.equal(ore.inViewMoves.length, 3, "no step with the fall");
  assert.equal(ore.removed, false, "still in view while it falls");
  assert.equal(stateOf(p).ores[ItemIds.IRON_ORE] ?? 0, 0, "not in the pot yet");
  ticks(1);
  assert.equal(ore.removed, true);
});

test("mithril waits in the pot for its coal, and primary ore is capped at 28", () => {
  const p = player({ items: { [ItemIds.MITHRIL_ORE]: 30 } });
  stateOf(p).coffer = 1000;
  stateOf(p).ores[ItemIds.MITHRIL_ORE] = 10;
  putOre(p);
  assert.equal(loadedOre(p, ItemIds.MITHRIL_ORE), 28);
  assert.equal(p.inventory.get(ItemIds.MITHRIL_ORE), 12);
  ticks(BELT_TICKS);
  assert.equal(stateOf(p).bars[ItemIds.MITHRIL_BAR], undefined);
  p.inventory.set(ItemIds.COAL, 20);
  putOre(p);
  ticks(BELT_TICKS + 1);
  assert.equal(stateOf(p).bars[ItemIds.MITHRIL_BAR], 10, "two coal a bar");
});

test("goldsmith gauntlets add 33.7 XP a gold bar", () => {
  const p = player({ hands: ItemIds.GOLDSMITH_GAUNTLETS, items: { [ItemIds.GOLD_ORE]: 2 } });
  stateOf(p).coffer = 1000;
  putOre(p);
  ticks(BELT_TICKS + 1);
  assert.ok(Math.abs(p.xp - 2 * 56.2) < 1e-9);
});

test("a max cape gives the goldsmith gauntlets' gold XP too (Wiki: Smithing cape)", () => {
  for (const cape of [ItemIds.MAX_CAPE, ItemIds.SMITHING_CAPE]) {
    const p = player({ cape, items: { [ItemIds.GOLD_ORE]: 2 } });
    stateOf(p).coffer = 1000;
    putOre(p);
    ticks(BELT_TICKS + 1);
    assert.ok(Math.abs(p.xp - 2 * 56.2) < 1e-9, `cape ${cape}: ${p.xp}`);
  }
});

test("molten bars need ice gloves or water; cooled bars are taken into free slots", () => {
  const p = player({ items: { [ItemIds.IRON_ORE]: 3 } });
  stateOf(p).coffer = 1000;
  putOre(p);
  ticks(BELT_TICKS + 2);
  assert.equal(p.varbits.get(DISPENSER), 1);
  ticks(1);
  assert.equal(p.varbits.get(DISPENSER), 2, "hot");
  takeBars({ player: p });
  assert.equal(p.menu, null, "no gloves");
  const event = { player: p, objectId: 9092, itemId: ItemIds.BUCKET_OF_WATER, itemSlot: 0, handled: false };
  p.inventory.set(ItemIds.BUCKET_OF_WATER, 1);
  coolWithWater(event);
  assert.equal(event.handled, true);
  assert.equal(p.varbits.get(DISPENSER), 3, "cooled");
  assert.equal(p.inventory.get(ItemIds.BUCKET), 1);
  takeBars({ player: p });
  assert.deepEqual(p.menu.getItems(), [ItemIds.IRON_BAR]);
  take(p, ItemIds.IRON_BAR, 28);
  assert.equal(p.inventory.get(ItemIds.IRON_BAR), 3);
  assert.equal(p.varbits.get(DISPENSER), 0, "empty");
});

test("bars cool by themselves after 16 ticks", () => {
  const p = player({ items: { [ItemIds.SILVER_ORE]: 1 } });
  stateOf(p).coffer = 1000;
  putOre(p);
  ticks(BELT_TICKS + 18);
  assert.equal(p.varbits.get(DISPENSER), 2);
  ticks(1);
  assert.equal(p.varbits.get(DISPENSER), 3);
});

test("the foreman's conditions and fee", () => {
  const p = player({ smithing: 40, items: { [ItemIds.COINS]: 3000 } });
  const ask = (text, stepId) => foremanCondition({ player: p, npcId: NpcIds.BLAST_FURNACE_FOREMAN, text, stepId });
  assert.equal(ask("If the player has less than 60 Smithing:"), true);
  assert.equal(ask("If the player has 2,500 or more coins on them:"), true);
  assert.equal(ask("If the player is wearing the Ring of Charos(a):"), false);
  assert.equal(ask("If the player has discovered how to smith chromium ingots:"), false);
  assert.equal(ask("Something else:"), null);
  const line = { player: p, npcId: NpcIds.BLAST_FURNACE_FOREMAN, text: "Okay, you can use the furnace for ten minutes. Remember, you only need half as much coal as with a regular furnace." };
  foremanPaid(line);
  assert.equal(p.inventory.get(ItemIds.COINS), 3000);
  line.before();
  assert.equal(p.inventory.get(ItemIds.COINS), 500);
  assert.ok(stateOf(p).permitUntil > Date.now());
});

test("the Furnace stairs gate entry but always allow the exit", () => {
  const locations = [];
  const messages = [];
  const p = { moveTo: (location) => locations.push([location.getX(), location.getY()]), sendMessage: (message) => messages.push(message) };
  giantDwarfStarted = false;
  stairs({ player: p, objectId: 9084 });
  assert.deepEqual(locations, [], "unstarted players cannot enter the Furnace");
  assert.match(messages[0], /start The Giant Dwarf/);

  stairs({ player: p, objectId: 9138 });
  assert.deepEqual(locations, [[2931, 10196]], "players can leave the Furnace without the quest");
  giantDwarfStarted = true;
  stairs({ player: p, objectId: 9084 });
  assert.deepEqual(locations.at(-1), [1939, 4958], "starting The Giant Dwarf permits entry");
  giantDwarfStarted = false;
});

// rsprox 1757: 28 runite bars, 16 runite ore and 20 coal; the next coal load is refused.
test("a full dispenser refuses all belt loading until bars are collected", () => {
  const p = player({ items: { [ItemIds.COAL]: 5, [ItemIds.RUNITE_ORE]: 5 } });
  stateOf(p).coffer = 1000;
  stateOf(p).bars[ItemIds.RUNITE_BAR] = 28;
  stateOf(p).ores[ItemIds.RUNITE_ORE] = 16;
  stateOf(p).ores[ItemIds.COAL] = 20;
  putOre(p);
  assert.equal(p.inventory.get(ItemIds.COAL), 5);
  assert.equal(p.inventory.get(ItemIds.RUNITE_ORE), 5);
  assert.equal(stateOf(p).ores[ItemIds.COAL], 20);
  assert.equal(spawned.length, 0);
  assert.equal(p.statement, "You should collect your bars before making any more.");
  p.varbits.set(DISPENSER, 3);
  take(p, ItemIds.RUNITE_BAR, 28);
  putOre(p);
  assert.equal(p.inventory.get(ItemIds.COAL), 0, "taking bars releases the belt");
});

test("coal-only conveyor loads are lost on logout, but coal already in the pot stays", () => {
  const p = player({ items: { [ItemIds.COAL]: 5 } });
  stateOf(p).coffer = 1000;
  stateOf(p).ores[ItemIds.COAL] = 20;
  putOre(p);
  BlastFurnace._test.logout({ player: p });
  BlastFurnace._test.enterRoom({ player: p });
  ticks(BELT_TICKS);
  assert.equal(stateOf(p).ores[ItemIds.COAL], 20);
  BlastFurnace._test.leaveRoom({ player: p });
});

test("mixed conveyor loads survive logout without becoming pot contents on reentry", () => {
  dwarfOperated = false;
  const p = player({ items: { [ItemIds.COAL]: 5, [ItemIds.MITHRIL_ORE]: 2 } });
  putOre(p);
  BlastFurnace._test.logout({ player: p });
  BlastFurnace._test.enterRoom({ player: p });
  assert.equal(stateOf(p).ores[ItemIds.COAL] ?? 0, 0);
  assert.equal(stateOf(p).ores[ItemIds.MITHRIL_ORE] ?? 0, 0);
  assert.equal(stateOf(p).bars[ItemIds.MITHRIL_BAR], undefined);
  dwarfOperated = true;
  stateOf(p).coffer = 1000;
  ticks(BELT_TICKS + 1);
  assert.equal(stateOf(p).bars[ItemIds.MITHRIL_BAR], 2);
  assert.equal(stateOf(p).ores[ItemIds.COAL], 1);
  BlastFurnace._test.leaveRoom({ player: p });
});

test("an empty belt uses the recorded message box", () => {
  const p = player();
  stateOf(p).coffer = 1000;
  putOre(p);
  assert.equal(p.statement, "You don't have anything suitable for putting into the blast furnace.");
});

test("an empty dispenser uses the recorded message box", () => {
  const p = player();
  takeBars({ player: p });
  assert.equal(p.statement, "The dispenser doesn't contain any bars.");
});

test("the dispenser quantity menu uses the recorded take mode and available amount", () => {
  const p = player();
  stateOf(p).bars[ItemIds.RUNITE_BAR] = 5;
  p.varbits.set(DISPENSER, 3);
  takeBars({ player: p });
  assert.equal(p.menu.getTitle(), "How many would you like to take?");
  assert.equal(p.menu.getOptions().mode, 17);
  assert.equal(p.menu.getOptions().maxAmount, 5);
  stateOf(p).bars[ItemIds.IRON_BAR] = 20;
  takeBars({ player: p });
  // rsprox 1001645 tick 168: with two metals waiting the title asks which.
  assert.equal(p.menu.getTitle(), "What would you like to take?");
  assert.equal(p.menu.getOptions().maxAmount, 20, "a smaller stack cannot cap the other metal");
});

test("water cooling gives the recorded feedback once, only when bars are cooled", () => {
  const p = player({ items: { [ItemIds.BUCKET_OF_WATER]: 1 } });
  p.varbits.set(DISPENSER, 2);
  coolWithWater({ player: p, objectId: 9092, itemId: ItemIds.BUCKET_OF_WATER });
  assert.equal(p.spam.at(-1), "You throw the water over the bars.");
  assert.deepEqual(p.sounds, [1051]);
  coolWithWater({ player: p, objectId: 9092, itemId: ItemIds.BUCKET_OF_WATER });
  assert.deepEqual(p.sounds, [1051]);
});

test("conveyor capacity includes pending ore, while pot varbits wait for delivery", () => {
  const p = player({ items: { [ItemIds.MITHRIL_ORE]: 28 } });
  stateOf(p).coffer = 1000;
  putOre(p);
  assert.equal(p.varbits.get(952), 0);
  p.inventory.set(ItemIds.MITHRIL_ORE, 1);
  putOre(p);
  assert.equal(p.inventory.get(ItemIds.MITHRIL_ORE), 1);
  assert.equal(p.statement, "You should make sure all your ore smelts before adding any more.");
  ticks(BELT_TICKS);
  assert.equal(p.varbits.get(952), 28);
});

test("saved mixed conveyor loads resume once, keeping their progress", () => {
  const p = player({ items: { [ItemIds.COAL]: 5, [ItemIds.MITHRIL_ORE]: 2 } });
  stateOf(p).coffer = 1000;
  putOre(p);
  ticks(2);
  BlastFurnace._test.logout({ player: p });
  const saved = JSON.parse(JSON.stringify(stateOf(p)));
  const restored = player();
  restored.setAttribute("blast-furnace", saved);
  BlastFurnace._test.enterRoom({ player: restored });
  BlastFurnace._test.enterRoom({ player: restored });
  ticks(2);
  assert.equal(stateOf(restored).bars[ItemIds.MITHRIL_BAR], undefined);
  ticks(2);
  assert.equal(stateOf(restored).bars[ItemIds.MITHRIL_BAR], 2);
  assert.equal(stateOf(restored).ores[ItemIds.COAL], 1);
  ticks(BELT_TICKS);
  assert.equal(stateOf(restored).bars[ItemIds.MITHRIL_BAR], 2);
  BlastFurnace._test.leaveRoom({ player: restored });
});

test("noted ore used on the belt is refused without loading raw ore carried alongside it", () => {
  const p = player({ items: { [ItemIds.MITHRIL_ORE]: 2 } });
  const core = PluginManager.getCoreApi();
  const noted = core.ItemDefinition.forId(ItemIds.MITHRIL_ORE).getNoteId();
  assert.equal(core.ItemDefinition.forId(noted).isNoted(), true);
  stateOf(p).coffer = 1000;
  BlastFurnace._test.useOreOnBelt({ player: p, itemId: noted });
  assert.equal(p.statement, "There would be no point in smelting that.");
  assert.equal(p.inventory.get(ItemIds.MITHRIL_ORE), 2);
  assert.deepEqual(stateOf(p).conveyor, []);
});


test("logging out elsewhere does not create furnace state", () => {
  const p = player();
  BlastFurnace._test.logout({ player: p });
  assert.equal(p.getAttribute("blast-furnace"), undefined);
});

// Registered belt callback, real player/inventory, NPCs and furnace task; no decoded packet or walking is simulated.
test("native Blast Furnace catalyst applies to coal bars at production", async t => {
  const core = PluginManager.getCoreApi();
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { SkillManager } = require("../dist/game/content/skill/SkillManager");
  const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
  const { World, TaskManager, ItemIdentifiers: I } = core;
  const originalSubmit = TaskManager.submit, ownedTasks = [], spawnedNpcs = [];
  let started = false, liveApi;
  nativeRun = true;
  t.after(() => {
    try {
      if (started) PluginManager.emitServerShutdown({});
      for (const task of ownedTasks) task.stop();
      TaskManager.process();
      for (const npc of spawnedNpcs) if (npc?.isRegistered()) liveApi.removeNpc(npc);
      World.refreshActiveRegions();
    } finally {
      TaskManager.submit = originalSubmit;
      init(mockApi);
      nativeRun = false;
    }
  });
  TaskManager.submit = function(task) { ownedTasks.push(task); return originalSubmit.call(this, task); };
  new NpcDefinitionLoader().load();
  core.ObjectDefinition.init();
  assert.equal(core.CacheDefinitions.getObjId("smithing_catalyst"), I.SMITHING_CATALYST);
  assert.equal(I.SMITHING_CATALYST, 27017);
  assert.equal(core.ItemDefinition.forId(I.SMITHING_CATALYST).isStackable(), false);
  assert.equal(core.WorldDefinition.hasGlobalWorldTag("blast-furnace"), true);
  const api = liveApi = PluginManager.createApi("native-blast-furnace-catalyst");
  const spawnNpc = api.spawnNpc;
  api.spawnNpc = options => { const npc = spawnNpc(options); spawnedNpcs.push(npc); return npc; };
  BlastFurnace.register(api);
  started = true;
  PluginManager.emitServerStartup({});
  assert.equal(ownedTasks.length, 1, "startup registers the furnace task");
  const belt = [...core.MapObjects.mapObjects.values()].flat().find(object =>
    object.getDefinition()?.getName() === "Conveyor belt" &&
    object.getDefinition().getInteractions()?.includes("Put-ore-on") &&
    object.getLocation().isWithinDistance(new core.Location(1942, 4966, 0), 20));
  assert.ok(belt, "loaded scene contains the cache-defined belt and action");
  const clickType = belt.getDefinition().getInteractions().indexOf("Put-ore-on") + 1;
  const rate = core.GameConstants.EXPERIENCE_MULTIPLIER;
  assert.equal(rate, 1, "normal-world XP multiplier");
  let serial = 0;
  function actor(test, contents) {
    const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onClose() {}, onError() {} };
    const session = new PlayerSession(channel), p = new Player(session);
    session.setPlayer(p);
    p.setUsername(`native-bf-catalyst-${serial++}`);
    p.setLocation(new core.Location(1942, 4965, 0));
    test.mock.method(p, "onAdd", () => {});
    test.mock.method(p, "onRemove", () => {});
    test.after(() => {
      BlastFurnace._test.logout({ player: p });
      if (p.isRegistered()) World.getPlayers().remove(p);
      TaskManager.cancelTasks(p);
      TaskManager.cancelTasks(p.getIndex());
    });
    assert.equal(World.getPlayers().add(p), true);
    assert.equal(World.getPlayers().get(p.getIndex()), p);
    p.getSkillManager().setMaxLevels(core.Skill.SMITHING, 99, false).setCurrentLevel(core.Skill.SMITHING, 99, false)
      .setExperience(core.Skill.SMITHING, SkillManager.getExperienceForLevel(99));
    assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.SMITHING), 99);
    for (const [id, amount] of contents) p.getInventory().adds(id, amount);
    for (const [id, amount] of contents) assert.equal(p.getInventory().getAmount(id), amount);
    stateOf(p).coffer = 1000;
    return p;
  }
  const xp = p => p.getSkillManager().getSkills().getExperiences()[core.Skill.SMITHING.getIndex()];
  const gain = value => Math.floor(value * rate * 10 + 1e-6) / 10;
  const load = p => PluginManager.emitObjectInteraction({ player:p, object:belt, objectId:belt.getId(), clickType, location:belt.getLocation(), handled:false });
  const advance = n => { for (let i = 0; i < n; i++) TaskManager.process(); };
  function start(p) {
    const old = spawnedNpcs.length, inventory = p.getInventory();
    const iron = inventory.getAmount(I.IRON_ORE), mithril = inventory.getAmount(I.MITHRIL_ORE);
    const coal = inventory.getAmount(I.COAL), catalyst = inventory.getAmount(I.SMITHING_CATALYST);
    assert.equal(load(p), true, "registered belt action handled");
    assert.equal(core.MultiChatboxPrompt.handleInterfaceActionClick({ player: p, groupId: 219, slot: 1 }), true);
    assert.equal(inventory.getAmount(I.IRON_ORE), 0, "iron ore was loaded");
    assert.equal(inventory.getAmount(I.MITHRIL_ORE), 0, "mithril ore was loaded");
    assert.equal(inventory.getAmount(I.COAL), 0, "coal was loaded");
    assert.equal(inventory.getAmount(I.SMITHING_CATALYST), catalyst, "loading leaves catalyst carried");
    assert.equal(stateOf(p).conveyor.reduce((n, load) => n + load.count, 0), iron + mithril + coal);
    assert.ok(stateOf(p).conveyor.length > 0, "real ore loads enter the conveyor");
    assert.ok(spawnedNpcs.length > old, "real ore-load NPCs spawned");
    for (const npc of spawnedNpcs.slice(old)) assert.equal(World.getNpcs().get(npc.getIndex()), npc);
    return spawnedNpcs.slice(old);
  }
  const confirmedTicks = BELT_TICKS - 1; // the first tile is covered on confirmation
  function finish(npcs) {
    advance(confirmedTicks);
    advance(1); // production follows landing
    for (const npc of npcs) assert.equal(npc.isRegistered(), false, "delivered ore NPC removed");
  }
  await t.test("normal steel without catalyst retains the existing ore, coal and XP rules", test => {
    const p = actor(test, [[I.IRON_ORE, 2], [I.COAL, 2]]), before = xp(p);
    const npcs = start(p); finish(npcs);
    assert.equal(stateOf(p).bars[I.STEEL_BAR], 2);
    assert.equal(stateOf(p).ores[I.IRON_ORE], 0);
    assert.equal(stateOf(p).ores[I.COAL], 0);
    assert.equal(xp(p) - before, gain(35));
  });
  await t.test("a catalyst does not apply to a non-coal iron bar", test => {
    const p = actor(test, [[I.IRON_ORE, 1], [I.SMITHING_CATALYST, 1]]), before = xp(p);
    const npcs = start(p); finish(npcs);
    assert.equal(stateOf(p).bars[I.IRON_BAR], 1);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 1);
    assert.equal(xp(p) - before, gain(12.5));
  });
  await t.test("one carried catalyst is consumed only when a steel bar is made", test => {
    const p = actor(test, [[I.IRON_ORE, 1], [I.COAL, 1], [I.SMITHING_CATALYST, 1]]), before = xp(p);
    const npcs = start(p);
    advance(confirmedTicks - 1);
    assert.equal(stateOf(p).bars[I.STEEL_BAR] ?? 0, 0);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 1, "belt travel does not consume catalyst");
    advance(2);
    assert.equal(stateOf(p).bars[I.STEEL_BAR], 1);
    assert.equal(stateOf(p).ores[I.IRON_ORE], 0);
    assert.equal(stateOf(p).ores[I.COAL], 0, "the usual single coal is used");
    assert.equal(xp(p) - before, gain(35));
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 0);
    for (const npc of npcs) assert.equal(npc.isRegistered(), false);
  });
  // Direct inventory changes while the server task waits characterize this TSPS commit point,
  // not the precise retail reservation lifecycle or a decoded inventory interaction.
  await t.test("a catalyst added during belt travel is available when the bar is made", test => {
    const p = actor(test, [[I.IRON_ORE, 1], [I.COAL, 1]]), before = xp(p);
    const npcs = start(p);
    advance(confirmedTicks - 1);
    assert.equal(stateOf(p).bars[I.STEEL_BAR] ?? 0, 0);
    p.getInventory().adds(I.SMITHING_CATALYST, 1);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 1);
    advance(2);
    assert.equal(stateOf(p).bars[I.STEEL_BAR], 1);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 0);
    assert.equal(xp(p) - before, gain(35));
    for (const npc of npcs) assert.equal(npc.isRegistered(), false);
  });
  await t.test("a catalyst removed during belt travel cannot boost the later bar", test => {
    const p = actor(test, [[I.IRON_ORE, 1], [I.COAL, 1], [I.SMITHING_CATALYST, 1]]), before = xp(p);
    const npcs = start(p);
    advance(confirmedTicks - 1);
    assert.equal(stateOf(p).bars[I.STEEL_BAR] ?? 0, 0);
    p.getInventory().deleteNumber(I.SMITHING_CATALYST, 1);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 0);
    advance(2);
    assert.equal(stateOf(p).bars[I.STEEL_BAR], 1);
    assert.equal(xp(p) - before, gain(17.5));
    for (const npc of npcs) assert.equal(npc.isRegistered(), false);
  });
  await t.test("partial catalyst stock boosts only the produced bars it covers", test => {
    const p = actor(test, [[I.IRON_ORE, 3], [I.COAL, 3], [I.SMITHING_CATALYST, 2]]), before = xp(p);
    assert.equal(p.getInventory().getItems().filter(item => item?.getId() === I.SMITHING_CATALYST).length, 2);
    const npcs = start(p); finish(npcs);
    assert.equal(stateOf(p).bars[I.STEEL_BAR], 3);
    assert.equal(stateOf(p).ores[I.IRON_ORE], 0);
    assert.equal(stateOf(p).ores[I.COAL], 0);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 0);
    assert.equal(xp(p) - before, gain(17.5 * 5));
  });
  await t.test("dispenser room limits both smelting and catalyst use", test => {
    const p = actor(test, [[I.MITHRIL_ORE, 2], [I.COAL, 4], [I.SMITHING_CATALYST, 2]]), before = xp(p);
    stateOf(p).bars[I.MITHRIL_BAR] = 27;
    const npcs = start(p); finish(npcs);
    assert.equal(stateOf(p).bars[I.MITHRIL_BAR], 28);
    assert.equal(stateOf(p).ores[I.MITHRIL_ORE], 1);
    assert.equal(stateOf(p).ores[I.COAL], 2);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 1);
    assert.equal(xp(p) - before, gain(60));
  });
  await t.test("stored ore cannot consume catalyst without ingredients or dispenser room", test => {
    const p = actor(test, [[I.SMITHING_CATALYST, 2], [I.SPADE, 1]]), before = xp(p);
    const state = stateOf(p);
    state.ores[I.MITHRIL_ORE] = 1;
    state.ores[I.COAL] = 1;
    BlastFurnace._test.smelt(p);
    assert.equal(state.ores[I.MITHRIL_ORE], 1);
    assert.equal(state.ores[I.COAL], 1);
    assert.equal(state.bars[I.MITHRIL_BAR] ?? 0, 0);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 2);
    state.ores[I.COAL] = 2;
    state.bars[I.MITHRIL_BAR] = 28;
    BlastFurnace._test.smelt(p);
    assert.equal(state.ores[I.MITHRIL_ORE], 1);
    assert.equal(state.ores[I.COAL], 2);
    assert.equal(state.bars[I.MITHRIL_BAR], 28);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 2);
    assert.equal(p.getInventory().getAmount(I.SPADE), 1);
    assert.equal(xp(p), before);
  });
  await t.test("a full dispenser refuses loading and preserves ore and catalyst", test => {
    const p = actor(test, [[I.MITHRIL_ORE, 1], [I.COAL, 2], [I.SMITHING_CATALYST, 1]]), before = xp(p);
    stateOf(p).bars[I.MITHRIL_BAR] = 28;
    assert.equal(load(p), true);
    assert.equal(stateOf(p).conveyor.length, 0);
    assert.equal(p.getInventory().getAmount(I.MITHRIL_ORE), 1);
    assert.equal(p.getInventory().getAmount(I.COAL), 2);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 1);
    assert.equal(xp(p), before);
  });
  await t.test("paused belt retains catalyst until production resumes", test => {
    const p = actor(test, [[I.IRON_ORE, 1], [I.COAL, 1], [I.SMITHING_CATALYST, 1]]), before = xp(p);
    const npcs = start(p);
    stateOf(p).coffer = 0;
    advance(confirmedTicks);
    assert.equal(stateOf(p).bars[I.STEEL_BAR] ?? 0, 0);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 1);
    assert.equal(xp(p), before);
    stateOf(p).coffer = 1000;
    finish(npcs);
    assert.equal(stateOf(p).bars[I.STEEL_BAR], 1);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 0);
    assert.equal(xp(p) - before, gain(35));
  });
  await t.test("one catalyst in a mixed coal batch is used once", test => {
    const p = actor(test, [[I.IRON_ORE, 1], [I.MITHRIL_ORE, 1], [I.COAL, 3], [I.SMITHING_CATALYST, 1]]), before = xp(p);
    const npcs = start(p); finish(npcs);
    assert.equal(stateOf(p).bars[I.STEEL_BAR], 1);
    assert.equal(stateOf(p).bars[I.MITHRIL_BAR], 1);
    assert.equal(stateOf(p).ores[I.COAL], 0);
    assert.equal(p.getInventory().getAmount(I.SMITHING_CATALYST), 0);
    assert.ok([gain(65), gain(77.5)].includes(xp(p) - before), "one bonus for one eligible bar; allocation order is a TSPS choice");
  });
});

// Coffer deposit, rsprox.com a9829b21d13e470c8fb74998389a0c03 t792 (41,000 deposited): synth 2115 and
// an item box (coins_100) with the new total.
test("a coffer deposit sounds 2115 and shows the new total; no coins means neither", () => {
  const p = player({ items: { [ItemIds.COINS]: 41000 } });
  stateOf(p).coffer = 1000;
  depositCoins(p, 41000);
  assert.equal(stateOf(p).coffer, 42000);
  assert.deepEqual(p.sounds, [2115]);
  assert.equal(p.statement, "The coffer now contains 42,000 coins.");
  assert.equal(p.statementItem, 1001);
  depositCoins(p, 10);
  assert.deepEqual(p.sounds, [2115]);
  assert.equal(p.dialogues, 1);
});

// RSProx 105653, 3278 and 1757 agree on every dwarf's tile, facing and wander box. The Wiki tiles had
// Stumpy and Pumpy one tile north-east of their pedals and pump, working thin air.
test("Blast Furnace dwarves spawn on their captured tiles and face their machines", () => {
  const spawns = require("../data/definitions/npc-spawns.json");
  const at = (name) => spawns.filter((s) => s.name === name && s.x >= 1930 && s.x <= 1960 && s.y >= 4950 && s.y <= 4975)
    .map(({ x, y, direction, wanderRadius }) => ({ x, y, direction, wanderRadius }));
  const WEST = 3, SOUTH = 1;
  assert.deepEqual(at("Stumpy"), [{ x: 1947, y: 4966, direction: WEST, wanderRadius: 0 }]);
  assert.deepEqual(at("Pumpy"), [{ x: 1950, y: 4961, direction: WEST, wanderRadius: 0 }]);
  assert.deepEqual(at("Dumpy"), [{ x: 1950, y: 4963, direction: WEST, wanderRadius: 0 }]);
  assert.deepEqual(at("Ordan"), [{ x: 1936, y: 4966, direction: SOUTH, wanderRadius: 0 }]);
  assert.deepEqual(at("Numpty"), [{ x: 1945, y: 4960, direction: undefined, wanderRadius: 2 }]);
  assert.deepEqual(at("Thumpy"), [{ x: 1944, y: 4968, direction: SOUTH, wanderRadius: 0 }]);
  assert.deepEqual(at("Jorzik"), [{ x: 1939, y: 4968, direction: undefined, wanderRadius: 2 }]);
  assert.deepEqual(at("Blast Furnace Foreman"), [{ x: 1944, y: 4958, direction: undefined, wanderRadius: 2 }]);
});

test("furnace rejects malformed balances, permits, stock and pending loads on restore", () => {
  const p = player();
  const coal = { item: ItemIds.COAL, count: 3, tiles: 1 };
  p.setAttribute("blast-furnace", {
    coffer: "4000", permitUntil: "9999999999999", bars: { [ItemIds.IRON_BAR]: -1 },
    ores: { [ItemIds.COAL]: 10, [ItemIds.IRON_ORE]: "20" },
    conveyor: [null, { ...coal, count: -1 }, { ...coal, item: ItemIds.COINS }, { ...coal, tiles: 8 }, coal],
  });
  assert.deepEqual(stateOf(p), { coffer: 0, permitUntil: 0, bars: {}, ores: { [ItemIds.COAL]: 10 }, conveyor: [coal] });
  p.setAttribute("blast-furnace", { conveyor: "bad" });
  BlastFurnace._test.logout({ player: p });
  assert.deepEqual(stateOf(p).conveyor, []);
});

for (const [name, item, limit] of [
  ["primary", ItemIds.IRON_ORE, 28], ["nickel", ItemIds.NICKEL_ORE, 14],
  ["coal", ItemIds.COAL, 254], ["tin", ItemIds.TIN_ORE, 254],
]) {
  test("restored " + name + " respects its limit across the pot and successive belt loads", () => {
    const p = player();
    for (const count of [limit, limit + 1]) {
      p.setAttribute("blast-furnace", { ores: { [item]: count }, coffer: 900 });
      assert.deepEqual(stateOf(p).ores, count === limit ? { [item]: count } : {});
      assert.equal(stateOf(p).coffer, 900);
    }

    const stock = name === "primary" ? ItemIds.COPPER_ORE : item;
    const sibling = item === ItemIds.COAL ? ItemIds.TIN_ORE : ItemIds.COAL;
    const ores = { [stock]: limit - 10 };
    const first = { item, count: 6, tiles: 4 };
    const last = { item, count: 4, tiles: 1 };
    const other = { item: sibling, count: 254, tiles: 0 };
    p.setAttribute("blast-furnace", { ores, conveyor: [first, { ...last, count: 5 }, last, { ...last, count: 1 }, other] });
    assert.deepEqual(stateOf(p).ores, ores);
    assert.deepEqual(stateOf(p).conveyor, [first, last, other]);
  });
}

for (const invalid of ["one millisecond too long", "maximum safe integer"]) {
  test("restore rejects a permit that is " + invalid + " but keeps a large coffer", t => {
    const now = 1_800_000_000_000;
    t.mock.method(Date, "now", () => now);
    const limit = now + 600_000;
    for (const deadline of [limit, invalid === "maximum safe integer" ? Number.MAX_SAFE_INTEGER : limit + 1]) {
      const p = player({ smithing: 45, items: { [ItemIds.COAL]: 1 } });
      p.setAttribute("blast-furnace", { permitUntil: deadline, coffer: 2 ** 32 });
      putOre(p);
      assert.equal(stateOf(p).permitUntil, deadline === limit ? deadline : 0);
      assert.equal(stateOf(p).coffer, 2 ** 32);
      assert.equal(p.inventory.get(ItemIds.COAL), deadline === limit ? 0 : 1);
    }
  });
}

test("a partially elapsed permit stops working at the exact deadline", t => {
  const deadline = 1_800_000_000_000;
  let now = deadline - 300_000;
  t.mock.method(Date, "now", () => now);
  const p = player({ smithing: 45, items: { [ItemIds.COAL]: 3 } });
  p.setAttribute("blast-furnace", { permitUntil: deadline, coffer: 900 });
  assert.equal(stateOf(p).permitUntil, deadline);
  for (const offset of [-1, 0, 1]) {
    now = deadline + offset;
    putOre(p, ItemIds.COAL);
    assert.equal(p.inventory.get(ItemIds.COAL), offset < 0 ? 0 : 1);
    p.inventory.set(ItemIds.COAL, 1);
  }
});
