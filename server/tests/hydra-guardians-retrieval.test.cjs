// Run after `yarn build`: node --test tests/hydra-guardians-retrieval.test.cjs
// The item retrieval services of the Alchemical Hydra (Orrvor quo Maten) and the Grotesque Guardians (the Magical
// Chest), and every other one on the shared service: docs/alchemical-hydra.md, docs/gravestones.md. Real engine: every plugin loaded, the real death task, and
// clicks sent as a client sends them; only the network is stubbed.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const Gravestones = require("../plugins/world/gravestones/Common.Gravestones");
const Lair = require("../plugins/bosses/alchemicalhydra/Lair.AlchemicalHydra");
const Roof = require("../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians");

const COINS = 995, WHIP = 4151, SHARK = 385, SHIELD = 1187, HELM = 1163, BONES = 526, DEATH_RUNE = 560;
const FIRE_CAPE = 6570, DEFENDER = 12954;
const LUMBRIDGE = [3222, 3218, 0];
const ORRVOR = [1348, 10243, 0];
const DEAD = "Oh dear, you are dead!";
const NO_COINS = "You don't have enough coins with you or in your bank to pay the fee.";
const LOST = { [WHIP]: 1, [SHIELD]: 1, [SHARK]: 5, [COINS]: 5000 };

const HYDRA = {
  name: "Alchemical Hydra", fee: 100000, states: { unpaid: 13, paid: 14 }, start: [1354, 10259, 0],
  enter: (player) => Lair.enterLair(player), inside: (player) => Boolean(Lair.lairOf(player)),
  unit: require("../plugins/bosses/alchemicalhydra/Retrieval.AlchemicalHydra"),
  claimAt: [1348, 10242, 0], claim: (f) => clickOrrvor(f, "Collect"),
  retrieved: "Orrvor quo Maten has retrieved some of your items. You can collect them from him in the Karuulm Slayer Dungeon.",
  lost: ["You have died again, so Orrvor quo Maten has lost the items he was holding for you."],
};
const GUARDIANS = {
  name: "Grotesque Guardians", fee: 50000, states: { unpaid: 3, paid: 4 }, start: [3426, 3541, 2],
  enter: (player) => Roof.goUp(player), inside: (player) => Boolean(Roof.roofOf(player)),
  unit: require("../plugins/bosses/grotesqueguardians/Retrieval.GrotesqueGuardians"),
  claimAt: [3422, 3543, 2], claim: (f) => clickLoc(f, ["gargboss_gravestone_retrieval"], "Search"),
  retrieved: "A magical chest has retrieved some of your items. You can collect them from it in the Slayer Tower.",
  lost: [],
};

const plugin = (file) => require(`../plugins/${file}`);
/** The keeper stands beside the player, wherever that is. */
const collectFrom = (id) => (f) => clickNpc(f, id, [LUMBRIDGE[0] + 1, LUMBRIDGE[1], 0], "Collect");
const dream = (phosani) => ({
  start: [3808, 9755, 1], fee: 60000, unit: plugin("bosses/nightmare/Retrieval.Nightmare"), claimAt: LUMBRIDGE,
  enter: (player) => {
    const entered = new (plugin("bosses/nightmare/Dream.Nightmare").Dream)(phosani);
    plugin("bosses/nightmare/Fight.Nightmare").open(entered);
    entered.addPlayer(player);
    entered.area.enter(player);
    player.moveTo(entered.tile(plugin("bosses/nightmare/Common.Nightmare").data.arena.arrival));
  },
  inside: (player) => Boolean(plugin("bosses/nightmare/Dream.Nightmare").dreamOf(player)),
});
const OLDER = [{
  name: "Vorkath", fee: 100000, states: { unpaid: 5, paid: 6 }, start: [2272, 4065, 0], lost: [],
  enter: (player) => {
    const area = new (plugin("bosses/vorkath/Area.Vorkath")._test.getAreaClass())(player.getUsername());
    player.setAttribute("vorkath:instance-area", area);
    area.enter(player);
  },
  inside: (player) => Boolean(player.getPrivateArea()), unit: plugin("bosses/vorkath/Retrieval.Vorkath"),
  claimAt: LUMBRIDGE, claim: collectFrom(10405),
  retrieved: "Torfinn has retrieved some of your items. You can collect them from him in Rellekka.",
  save: { key: "vorkath:retrieval", lot: { items: [{ id: WHIP, amount: 1, meta: { charges: 9 } }, { id: SHARK, amount: 2 }, { id: DEATH_RUNE, amount: 500 }] } },
}, {
  ...dream(false), name: "The Nightmare", states: { unpaid: 25, paid: 26 }, claim: collectFrom(9414),
  retrieved: "Shura has retrieved some of your items. You can collect them from her in the Sisterhood Sanctuary.",
  lost: ["Your items left with Shura have been lost."],
  save: { key: "nightmare:held-items", lot: { holder: "shura", items: [[WHIP, 1, { charges: 9 }], [SHARK, 1, null], [SHARK, 1, null], [DEATH_RUNE, 500, null]], announce: false } },
}, {
  ...dream(true), name: "Phosani's Nightmare", states: { unpaid: 27, paid: 28 }, claim: collectFrom(9472),
  retrieved: "Sister Senga has retrieved some of your items. You can collect them from her in the Sisterhood Sanctuary.",
  lost: ["Your items left with Sister Senga have been lost."],
  save: { key: "nightmare:held-items", lot: { holder: "senga", items: [[WHIP, 1, { charges: 9 }], [SHARK, 1, null], [SHARK, 1, null], [DEATH_RUNE, 500, null]], announce: false } },
}, {
  name: "the Mimic", fee: 90000, states: { unpaid: 17, paid: 18 }, start: [1646, 3578, 1], lost: [],
  enter: (player) => {
    player.getInventory().resetItems();
    player.getInventory().add(new core.Item(core.ItemIdentifiers.MIMIC, 1), false);
    plugin("bosses/mimic/Lair.Mimic").enterArena(player);
  },
  inside: (player) => Boolean(plugin("bosses/mimic/Lair.Mimic").sessionOf(player.getArea())), unit: plugin("bosses/mimic/Retrieval.Mimic"),
  claimAt: [1645, 3571, 1], claim: (f) => clickLoc(f, ["trail_mimic_enabler"], "Search"),
  // Its transcript gives no line; nothing is recorded.
  retrieved: null,
  save: { key: "mimic:retrieval", lot: { items: [{ id: WHIP, amount: 1, meta: { charges: 9 } }, { id: SHARK, amount: 2 }, { id: DEATH_RUNE, amount: 500 }] } },
}, {
  name: "Zulrah", fee: 100000, states: { unpaid: 33, paid: 0 }, start: [2213, 3056, 0], lost: [], freeForUltimate: true,
  enter: (player) => {
    player.setAttribute("zulrah:kills", 50);
    plugin("bosses/zulrah/Fight.Zulrah").start(player, {});
  },
  inside: (player) => Boolean(plugin("bosses/zulrah/Fight.Zulrah").fightOf(player)), unit: plugin("bosses/zulrah/Retrieval.Zulrah"),
  claimAt: LUMBRIDGE, claim: collectFrom(2033),
  retrieved: "Priestess Zul-Gwenwynig has retrieved some of your items. You can collect them from her at the pier in Zul-Andra.",
  save: { key: "zulrah:retrieval", lot: { items: [[WHIP, 1, { charges: 9 }], [SHARK, 1], [SHARK, 1], [DEATH_RUNE, 500]] }, attributes: { "zulrah:kills": 50 } },
}, {
  name: "the Hallowed Sepulchre", fee: 25000, states: { unpaid: 29, paid: 30 }, start: [2400, 5984, 0], lost: [],
  enter: (player) => {
    plugin("minigames/hallowedsepulchre/Run.HallowedSepulchre").start(player);
    for (let i = 0; i < 40 && !player.getPrivateArea(); i++) tick();
  },
  inside: (player) => plugin("minigames/hallowedsepulchre/Retrieval.HallowedSepulchre").inside(player),
  unit: plugin("minigames/hallowedsepulchre/Retrieval.HallowedSepulchre"),
  claimAt: LUMBRIDGE, claim: collectFrom(9640), retrieved: null,
  save: { key: "hallowed-sepulchre:retrieval", lot: { items: [{ id: WHIP, amount: 1, meta: { charges: 9 } }, { id: SHARK, amount: 2 }, { id: DEATH_RUNE, amount: 500 }] } },
}];
/** Raids store what their own wipe loses, not the engine's death: tests/theatre-of-blood.test.cjs and retrieval-service-gaps have those. */
const RAIDS = [{
  name: "Theatre of Blood", fee: 100000, states: { unpaid: 11, paid: 12 }, start: LUMBRIDGE, lost: [],
  wipe: (player) => plugin("minigames/tob/Retrieval.TheatreOfBlood").storeAfterWipe(player), unit: plugin("minigames/tob/Retrieval.TheatreOfBlood"),
  claimAt: [3659, 3223, 0], claim: (f) => clickLoc(f, [32656], "Claim"),
  save: { key: "tob:retrieval", lot: { items: [{ id: WHIP, amount: 1, meta: { charges: 9 } }, { id: SHARK, amount: 1 }, { id: SHARK, amount: 1 }, { id: DEATH_RUNE, amount: 500 }] } },
}, {
  name: "Tombs of Amascut", fee: 100000, states: { unpaid: 39, paid: 38 }, start: LUMBRIDGE, lost: [],
  wipe: (player) => {
    const { storeLost, held } = plugin("minigames/toa/Retrieval.TombsOfAmascut");
    // Its fee is by value (the test below); the shared cases need one that splits.
    if (storeLost(player) > 0) held(player).fee = 100000;
  },
  unit: plugin("minigames/toa/Retrieval.TombsOfAmascut"),
  claimAt: [3366, 9117, 0], claim: (f) => clickLoc(f, ["toa_lobby_gravestone_chest"], "Claim"),
  save: { key: "toa:retrieval", lot: { items: [{ id: WHIP, amount: 1, meta: { charges: 9 } }, { id: SHARK, amount: 1 }, { id: SHARK, amount: 1 }, { id: DEATH_RUNE, amount: 500 }], fee: 7500 }, fee: 7500 },
}];

/** Veliaf's fight is in tests/sins-finale.test.cjs. */
const VELIAF = {
  name: "Sins of the Father", fee: 50000, states: { unpaid: 31, paid: 32 }, claimAt: LUMBRIDGE, claim: collectFrom(9521),
  unit: { held: (player) => player.getAttribute("sins-of-the-father:veliaf-items") ?? null },
  save: { key: "sins-of-the-father:veliaf-items", lot: { items: [{ id: WHIP, amount: 1, meta: { charges: 9 } }, { id: SHARK, amount: 2 }, { id: DEATH_RUNE, amount: 500 }] } },
};

let core;
let nextIndex = 1700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const [queue, add] of [[core.World.getAddNPCQueue(), true], [core.World.getRemoveNPCQueue(), false]]) {
      while (queue.length > 0) {
        const npc = queue.shift();
        if (!npc || npc.isRegistered() === add) continue;
        core.World.getNpcs()[add ? "add" : "remove"](npc);
        npc.setRegistered(add);
      }
    }
  }
}

function fixture(t, mode = "none") {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setIndex(nextIndex++);
  player.setUsername(`retrieve${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.SLAYER]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  player.resetAttributes();
  player.setHitpoints(99);
  player.setAttribute("ironman:mode", mode);
  const connection = new ClientConnection(transport);
  connection.player = player;
  const f = { player, connection, lines: [] };
  t.mock.method(player, "sendMessage", (line) => f.lines.push(line));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  moveTo(f, LUMBRIDGE);
  return f;
}

function moveTo({ player }, [x, y, z]) {
  core.RegionManager.loadMapFiles(x, y, true);
  player.setLocation(new core.Location(x, y, z));
  player.needsPlacement = false; // the client has been placed
}

/** Goes in (or, without a boss, stays in Lumbridge) and dies with what `load` gives. Returns what lies on the floor. */
function die(f, boss, load, { skulled = true } = {}) {
  const { player } = f;
  moveTo(f, boss ? boss.start : LUMBRIDGE);
  boss?.enter?.(player);
  if (boss?.inside) assert.ok(boss.inside(player), "inside");
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  load(player);
  player.setSkullTimer(skulled ? 100 : 0);
  player.setHitpoints(99);
  const floor = new Set(core.World.getItems());
  f.lines.length = 0;
  if (boss?.wipe) boss.wipe(player);
  else {
    player.appendDeath();
    tick(9);
    AreaManager.process(player);
    tick(3);
  }
  if (boss?.inside) assert.equal(boss.inside(player), false, "out again");
  player.setHitpoints(99);
  return [...core.World.getItems()].filter((item) => !floor.has(item) && !item.isPendingRemoval() && item.getItem().getId() !== BONES);
}

function count(entries) {
  const total = {};
  for (const [id, amount] of entries) total[id] = (total[id] ?? 0) + amount;
  return total;
}
const carried = (player) => count([...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()].map((item) => [item.getId(), item.getAmount()]));
const pile = (items) => count(items.map((item) => [item.getItem().getId(), item.getItem().getAmount()]));
const stored = (boss, player) => count((boss.unit.held(player)?.items ?? []).filter(Boolean).map(({ id, amount }) => [id, amount]));
const grave = (player) => player.getAttribute("gravestones:grave") ?? null;
const give = (items) => (player) => { for (const [id, amount] of Object.entries(items)) player.getInventory().adds(Number(id), amount); };

async function packet(f, value) {
  await f.connection.dispatch([value]);
  f.connection.processTurnPackets();
}

/** The walk to what was clicked, and the action on arriving. */
function walk({ player }) {
  for (let i = 0; i < 8; i++) {
    tick();
    const queue = player.getMovementQueue();
    queue.beginCycle();
    queue.processEntityPursuit();
    if (queue.hasPendingWork()) queue.process();
    core.TaskManager.processWalkTo(player.getIndex());
  }
}

function clickLoc(f, names, option) {
  const { player } = f;
  const at = player.getLocation();
  for (const id of names.map((name) => (typeof name === "number" ? name : core.CacheDefinitions.getLocId(name)))) {
    for (let x = at.getX() - 4; x <= at.getX() + 4; x++) for (let y = at.getY() - 4; y <= at.getY() + 4; y++) {
      const object = core.MapObjects.get(id, new core.Location(x, y, at.getZ()), null);
      if (!object) continue;
      const op = ObjectDefinition.forPlayer(id, player).getInteractions().indexOf(option) + 1;
      assert.ok(op > 0, `${names} has ${option}`);
      new ObjectActionPacketListener().executeAction(player, id, x, y, op);
      walk(f);
      return;
    }
  }
  assert.fail(`no ${names} by ${at}`);
}

const clickOrrvor = (f, option) => clickNpc(f, core.CacheDefinitions.getNpcId("kahlith_alchemical_hunter"), ORRVOR, option);

async function clickNpc(f, id, at, option) {
  const find = () => [...core.World.getNpcs()].find((npc) => npc?.getId?.() === id);
  if (!find()) {
    core.World.getAddNPCQueue().push(core.NPC.create(id, new core.Location(...at)));
    tick();
  }
  const op = find().getDefinition().getActions().indexOf(option) + 1;
  assert.ok(op > 0, `${id} has ${option}`);
  await packet(f, { type: "npc_option", index: find().getIndex(), clickType: op });
  walk(f);
}

async function claim(f, boss) {
  moveTo(f, boss.claimAt);
  await boss.claim(f);
}

const widget = (name) => core.CacheDefinitions.getComponentId(`gravestone_retrieval:${name}`);
const isOpen = (f) => f.player.getPacketSender().isSubInterfaceOpen(widget("items") >>> 16);
const state = (f) => f.player.getPacketSender().getVarp(core.CacheDefinitions.getVarpId("if1"));
const click = (f, name, extra = {}) => packet(f, {
  type: "widget_action", widgetId: widget(name), groupId: widget(name) >>> 16, childId: widget(name) & 0xffff, buttonNum: 1, ...extra,
});
const pick = (f, option) => packet(f, { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option });
/** What the chat shows: the text its entry holds. */
function chat(f) {
  const seen = new Set();
  return JSON.stringify(f.player.getDialogueManager().getCurrent() ?? "", (key, value) => {
    if (["player", "npc"].includes(key) || (value && typeof value === "object" && seen.has(value))) return undefined;
    if (value && typeof value === "object") seen.add(value);
    return value;
  });
}
async function next(f) {
  const current = f.player.getDialogueManager().getCurrent();
  assert.ok(current, "a chat is open");
  await packet(f, { type: "dialogue_continue", widgetId: ((current.groupId ?? current.constructor.GROUP_ID) << 16) | 5, childIndex: 0 });
}

function gravesOff(t) {
  const config = Gravestones.api().getPluginConfig;
  t.mock.method(Gravestones.api(), "getPluginConfig", (key, fallback) => (key === "Gravestones:enabled" ? false : config(key, fallback)));
}
const coffer = (f) => {
  const request = { player: f.player };
  PM.emitCustomEvent("gravestones:state", request);
  return request.coffer;
};
const coins = (amount) => `${amount.toLocaleString("en-GB")} x Coins`;
const dontAsk = (f) => f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId("gravestone_disable_warning"));
/** The padlock button, and yes to its question. */
async function pay(f) {
  await click(f, "button");
  await pick(f, 1);
}
const banked = (player) => {
  const tab = core.Bank.getTabForItem(player, COINS);
  return tab < 0 ? 0 : player.getBank(tab).getAmount(COINS);
};
/** Coins in Death's Coffer, carried, among the items held and banked: the order they pay in. */
const purse = (f, boss) => [coffer(f), carried(f.player)[COINS] ?? 0, stored(boss, f.player)[COINS] ?? 0, banked(f.player)];
/** Dies with a whip, has these coins in the four places, and opens the service. */
async function holding(f, boss, [inCoffer, inInventory, held, inBank]) {
  die(f, boss, give({ [WHIP]: 1, ...(held && { [COINS]: held }) }));
  if (inCoffer) PM.emitCustomEvent("gravestones:coffer-adjust", { player: f.player, amount: inCoffer, ok: false });
  if (inInventory) f.player.getInventory().adds(COINS, inInventory);
  if (inBank) f.player.getBank(0).add(new core.Item(COINS, inBank));
  await claim(f, boss);
}

for (const boss of [HYDRA, GUARDIANS, ...OLDER, ...RAIDS]) {
  const testDeath = boss.wipe ? () => {} : test;

  for (const [who, mode, off] of [["a normal player", "none"], ["an Ultimate Ironman", "ultimate"], ["a Hardcore Ironman", "hardcore"], ["a player with graves off", "none", true]]) {
    if (mode === "ultimate" && boss.freeForUltimate) continue; // retrieval-service-gaps
    testDeath(`${boss.name}: ${who}'s death stores everything once; the fee, then one more click, returns it`, async (t) => {
      if (off) gravesOff(t);
      const f = fixture(t, mode);
      const floor = die(f, boss, give(LOST));
      assert.deepEqual(stored(boss, f.player), LOST);
      assert.deepEqual([pile(floor), grave(f.player), carried(f.player)], [{}, null, {}], "and nowhere else");
      const dead = f.lines.indexOf(DEAD);
      assert.ok(dead >= 0 && (!boss.retrieved || f.lines.indexOf(boss.retrieved) > dead), f.lines.join("\n"));

      await claim(f, boss);
      assert.ok(isOpen(f));
      assert.equal(state(f), boss.states.unpaid);
      f.player.getInventory().adds(COINS, boss.fee + 7);
      await pay(f);
      assert.equal(state(f), boss.states.paid);
      assert.deepEqual(carried(f.player), { [COINS]: 7 }, "only the fee is taken");
      assert.deepEqual(stored(boss, f.player), LOST);
      await click(f, "button");
      const all = { ...LOST, [COINS]: LOST[COINS] + 7 };
      assert.equal(state(f), -1);
      assert.deepEqual(carried(f.player), all);
      assert.equal(boss.unit.held(f.player), null);
      await click(f, "button");
      assert.deepEqual(carried(f.player), all, "once");
      assert.equal(f.lines.at(-1), "There's nothing to take.");
    });
  }

  testDeath(`${boss.name}: a full inventory and worn gear: three kept, the rest stored, collected in turns`, async (t) => {
    const f = fixture(t);
    const load = (player) => {
      for (let slot = 0; slot < 28; slot++) player.getInventory().setItem(slot, new core.Item(slot < 20 ? SHARK : WHIP, 1));
      for (const [slot, id] of [[1, FIRE_CAPE], [3, WHIP], [5, DEFENDER], [0, HELM]]) player.getEquipment().setItem(slot, new core.Item(id, 1));
    };
    load(f.player);
    const all = carried(f.player);
    assert.deepEqual(pile(die(f, boss, load, { skulled: false })), {});
    assert.equal(Object.values(carried(f.player)).reduce((a, b) => a + b, 0), 3, "three kept");
    const total = () => count([...Object.entries(carried(f.player)), ...Object.entries(stored(boss, f.player))]);
    assert.deepEqual(total(), all, "each once");
    assert.ok(stored(boss, f.player)[FIRE_CAPE], "untradeables too");

    f.player.getBank(0).add(new core.Item(COINS, boss.fee));
    await claim(f, boss);
    await pay(f);
    for (let i = 0; i < 3; i++) {
      if (i > 0) await click(f, "button");
      assert.deepEqual(total(), all, `click ${i + 1}`);
    }
    assert.equal(f.player.getInventory().getFreeSlots(), 0);
    assert.equal(f.lines.at(-1), "Your inventory is too full.");
    assert.equal(state(f), boss.states.paid, "the rest stays, paid for");

    f.player.getInventory().resetItems();
    await claim(f, boss);
    const left = stored(boss, f.player);
    const { id } = boss.unit.held(f.player).items[0];
    for (let i = 0; i < 2; i++) {
      await click(f, "items", { buttonNum: 2, slot: 0, itemId: id });
      assert.deepEqual(carried(f.player), { [id]: left[id] }, "one stack by itself; its slot is then empty");
    }
    await click(f, "button");
    assert.deepEqual(carried(f.player), left);
    assert.equal(boss.unit.held(f.player), null);
    assert.equal(f.player.getBank(0).getAmount(COINS), 0, "paid once, from the bank");
  });

  test(`${boss.name}: the Coffer pays first, then carried coins, then stored coins if they cover the rest, else the bank`, async (t) => {
    const { fee } = boss;
    const all = `Death charges you ${coins(fee)}.`;
    const nothingLeft = `${all} You have nothing left in Death's Coffer.`;
    const bank = (amount) => `Payment has been taken from your bank: ${coins(amount)}`;
    // Coins in the Coffer, carried, stored and banked, before and after. The recording each case follows, if any.
    for (const [has, left, lines] of [
      [[0, 0, 0, fee], [0, 0, 0, 0], [bank(fee)]],
      [[0, 0, fee - 1, fee], [0, 0, fee - 1, 0], [bank(fee)]], // 227/910506 t5031, 01764 t11948
      [[0, 0, fee, fee], [0, 0, 0, fee], [all]], // 227/910284 t8957
      [[0, 640, fee - 640, fee], [0, 0, 0, fee], [all]], // 236/911325 t4766, 237/01148 t7222
      [[0, 640, fee - 641, fee], [0, 0, fee - 641, 640], [bank(fee - 640), all]],
      [[0, fee, fee, fee], [0, 0, fee, fee], [all]], // 227/910598 t10862
      [[0, fee - 1, 0, 1], [0, 0, 0, 0], [bank(1), all]], // 227/910600 t883
      [[fee - 1, 0, 1, fee], [0, 0, 0, fee], [nothingLeft]], // 237/01148 t5368
      [[1000, 2000, 3000, fee], [0, 0, 3000, 3000], [bank(fee - 3000), nothingLeft]],
      [[fee, 7, 8, 9], [0, 7, 8, 9], [nothingLeft]],
      [[fee + 9, 7, 8, 9], [9, 7, 8, 9], [`${all} You have ${coins(9)} left in Death's Coffer.`]], // 243/980001 t723
    ]) {
      const f = fixture(t);
      await holding(f, boss, has);
      f.lines.length = 0;
      await click(f, "button");
      if (has[0] < fee) {
        assert.deepEqual(purse(f, boss), has, "nothing taken before the answer");
        await pick(f, 1);
      }
      assert.deepEqual([purse(f, boss), f.lines, state(f)], [left, lines, boss.states.paid], `${has}`);
      assert.equal(stored(boss, f.player)[WHIP], 1);
      assert.ok(isOpen(f));
    }
  });

  test(`${boss.name}: one coin short, nothing is asked, taken or given`, async (t) => {
    const { fee } = boss;
    for (const has of [
      [fee - 1, 0, 0, 0], [0, fee - 1, 0, 0], [0, 0, fee - 1, 0], [0, 0, 0, fee - 1], [1000, 2000, fee - 3001, 0],
      [1000, 2000, 3000, fee - 3001], // ours: stored and banked coins don't add up
    ]) {
      const f = fixture(t);
      await holding(f, boss, has);
      await click(f, "button");
      assert.equal(f.lines.at(-1), NO_COINS);
      assert.doesNotMatch(chat(f), /Yes, pay/);
      assert.deepEqual([purse(f, boss), state(f)], [has, boss.states.unpaid]);
    }

    // Gone between the question and the answer.
    const f = fixture(t);
    await holding(f, boss, [0, fee, 0, 0]);
    await click(f, "button");
    f.player.getInventory().deleteNumber(COINS, 1);
    await pick(f, 1);
    assert.equal(f.lines.at(-1), NO_COINS);
    assert.deepEqual([purse(f, boss), state(f)], [[0, fee - 1, 0, 0], boss.states.unpaid]);
  });

  test(`${boss.name}: a part nobody takes the payment for leaves everything where it was, and nothing is free`, async (t) => {
    const { fee } = boss;
    const emit = PM.emitCustomEvent.bind(PM);
    let answers = 0;
    t.mock.method(PM, "emitCustomEvent", (name, event) => (name === "gravestones:pay-fee" && answers-- <= 0 ? undefined : emit(name, event)));
    // None answered, as with the Gravestones plugin switched off, then the first one, then the first two.
    for (const [answered, has] of [[0, [0, 0, 0, fee]], [0, [0, fee, 0, 0]], [1, [1000, 0, 0, fee]], [2, [1000, 2000, 3000, fee]]]) {
      const f = fixture(t);
      await holding(f, boss, has);
      await click(f, "button");
      answers = answered;
      await pick(f, 1);
      assert.equal(f.lines.at(-1), NO_COINS);
      assert.deepEqual([purse(f, boss), state(f), boss.unit.held(f.player).paid], [has, boss.states.unpaid, false], `${has}`);
    }
  });

  test(`${boss.name}: clicking an item before paying takes nothing, not even the fee`, async (t) => {
    const f = fixture(t);
    const has = [boss.fee, boss.fee, 5, boss.fee];
    await holding(f, boss, has);
    for (const [slot, entry] of boss.unit.held(f.player).items.entries()) {
      f.lines.length = 0;
      await click(f, "items", { buttonNum: 2, slot, itemId: entry.id });
      assert.deepEqual(f.lines, ["You must first pay to unlock the items. Click the <col=ff0000>padlock</col> button."]);
    }
    assert.deepEqual([purse(f, boss), state(f)], [has, boss.states.unpaid]);
    assert.equal(stored(boss, f.player)[WHIP], 1);
  });

  test(`${boss.name}: paying asks first until told not to, which a reload keeps and All Settings undoes`, async (t) => {
    const fee = coins(boss.fee);
    const f = fixture(t);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    await holding(f, boss, [0, 0, 0, 9 * boss.fee]);
    await click(f, "button");
    assert.equal(isOpen(f), false);
    for (const text of [`Pay ${fee}?`, `Yes, pay ${fee}.`, `Yes, pay ${fee} and don't ask me again..`, "No, don't pay."]) assert.ok(chat(f).includes(JSON.stringify(text)), text);
    await pick(f, 3);
    assert.deepEqual([purse(f, boss)[3], state(f), isOpen(f)], [9 * boss.fee, boss.states.unpaid, true], "no");
    await pay(f);
    assert.deepEqual([purse(f, boss)[3], dontAsk(f)], [8 * boss.fee, 0], "yes, and asks the next time");

    await holding(f, boss, [0, 0, 0, 0]);
    await click(f, "button");
    await pick(f, 2);
    assert.deepEqual([purse(f, boss)[3], state(f), dontAsk(f)], [7 * boss.fee, boss.states.paid, 1]);

    const save = PlayerSave.fromPlayer(f.player);
    save.attributes = JSON.parse(JSON.stringify(save.attributes));
    const back = fixture(t);
    save.applyToPlayer(back.player);
    PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
    assert.equal(dontAsk(back), 1);
    await holding(back, boss, [0, 0, 0, boss.fee]);
    const before = purse(back, boss)[3];
    await click(back, "button");
    assert.deepEqual([purse(back, boss)[3], state(back)], [before - boss.fee, boss.states.paid], "at once");

    PM.emitCustomEvent("settings:set", { player: back.player, settingId: 192, value: 0 });
    await holding(back, boss, [0, 0, 0, boss.fee]);
    await click(back, "button");
    assert.equal(state(back), boss.states.unpaid);
    assert.ok(chat(back).includes(`Pay ${fee}?`), "asked again");
  });

  test(`${boss.name}: a raid's unsafe death, which isn't the engine's, loses what is held, paid for or not`, async (t) => {
    for (const paid of [false, true]) {
      const f = fixture(t);
      await holding(f, boss, [0, 0, 0, boss.fee]);
      if (paid) await pay(f);
      assert.equal(boss.unit.held(f.player).paid, paid);
      f.lines.length = 0;
      PM.emitCustomEvent("item-retrieval:unsafe-death", { player: f.player });
      assert.equal(boss.unit.held(f.player), null);
      assert.deepEqual(f.lines, boss.lost);
      PM.emitCustomEvent("item-retrieval:unsafe-death", { player: f.player });
      assert.deepEqual(f.lines, boss.lost, "nothing held, nothing said");
    }
  });

  testDeath(`${boss.name}: another unsafe death loses what was held, paid for or not`, async (t) => {
    const f = fixture(t);
    die(f, boss, give({ [WHIP]: 1 }));
    f.player.getInventory().adds(COINS, boss.fee);
    await claim(f, boss);
    await pay(f);
    assert.equal(boss.unit.held(f.player).paid, true);
    assert.deepEqual(pile(die(f, boss, give({ [SHIELD]: 1 }))), {});
    assert.deepEqual(stored(boss, f.player), { [SHIELD]: 1 }, "replaced");
    assert.equal(boss.unit.held(f.player).paid, false, "and to be paid for");
    assert.deepEqual(f.lines.filter((line) => /died again|have been lost/.test(line)), boss.lost);

    die(f, null, give({ [HELM]: 1 }));
    assert.equal(boss.unit.held(f.player), null);
    assert.deepEqual(grave(f.player).items.map(({ id }) => id), [HELM], "a death elsewhere still makes a grave");
    assert.ok(!f.lines.includes(boss.retrieved));
  });

  testDeath(`${boss.name}: a death that loses nothing, a PvP death and a safe death store nothing`, (t) => {
    const kept = fixture(t);
    die(kept, boss, give({ [WHIP]: 1 }), { skulled: false });
    assert.equal(boss.unit.held(kept.player), null);
    assert.ok(!kept.lines.includes(boss.retrieved));
    assert.deepEqual(carried(kept.player), { [WHIP]: 1 });

    const [victim, killer] = [fixture(t), fixture(t)];
    moveTo(victim, boss.start);
    boss.enter(victim.player);
    victim.player.setSkullTimer(100);
    give({ [WHIP]: 1 })(victim.player);
    const floor = new Set(core.World.getItems());
    PlayerDeathTask.dropItems(victim.player, killer.player, victim.player.getLocation());
    assert.equal(boss.unit.held(victim.player), null);
    const dropped = [...core.World.getItems()].filter((item) => !floor.has(item));
    assert.deepEqual(pile(dropped), { [WHIP]: 1 }, "for the killer");
    assert.equal(dropped[0].getOwner(), killer.player.getUsername());

    const f = fixture(t);
    die(f, boss, give({ [WHIP]: 1 }));
    t.mock.method(PM, "emitShouldDropItemsOnDeath", () => false);
    die(f, boss, give({ [SHIELD]: 1 }));
    assert.deepEqual(stored(boss, f.player), { [WHIP]: 1 }, "still held");
    assert.deepEqual(carried(f.player), { [SHIELD]: 1 });
  });

  test(`${boss.name}: what is held, its charges, and that it is paid for, survive a save; logging in says so`, async (t) => {
    const f = fixture(t);
    die(f, boss, (player) => {
      give({ [SHARK]: 3, [DEATH_RUNE]: 500 })(player);
      const item = new core.Item(WHIP, 1);
      item.setMetaValue("charges", 100);
      player.getInventory().addItem(item);
    });
    f.player.getInventory().adds(COINS, boss.fee);
    await claim(f, boss);
    await pay(f);
    const save = PlayerSave.fromPlayer(f.player);
    save.attributes = JSON.parse(JSON.stringify(save.attributes));
    const back = fixture(t);
    save.applyToPlayer(back.player);
    back.player.getInventory().resetItems();
    assert.deepEqual(boss.unit.held(back.player), boss.unit.held(f.player));
    assert.equal(boss.unit.held(back.player).paid, true);
    PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
    assert.equal(back.lines.filter((line) => /items stored in an item retrieval service/.test(line)).length, 1);
    await claim(back, boss);
    await click(back, "button");
    assert.deepEqual(carried(back.player), { [SHARK]: 3, [DEATH_RUNE]: 500, [WHIP]: 1 });
    assert.equal(back.player.getInventory().getValidItems().find((item) => item.getId() === WHIP).getMetaValue("charges"), 100);
  });

  test(`${boss.name}: Discard-All asks twice, and only then destroys them`, async (t) => {
    const f = fixture(t);
    die(f, boss, give(LOST));
    for (const answers of [[2], [1, 1], [1, 2]]) {
      await claim(f, boss);
      await click(f, "discard");
      assert.equal(isOpen(f), false);
      assert.deepEqual(stored(boss, f.player), LOST, `before ${answers}`);
      for (const answer of answers) await pick(f, answer);
    }
    assert.equal(boss.unit.held(f.player), null);
    assert.ok(isOpen(f), "shown empty");
    assert.equal(state(f), -1);
    assert.deepEqual(carried(f.player), {});
  });

  test(`${boss.name}: other plugins see what is held, and a Group Ironman's leaving wipes it`, (t) => {
    const f = fixture(t);
    die(f, boss, give({ [WHIP]: 1, [SHIELD]: 1 }));
    const request = { player: f.player, items: [] };
    PM.emitCustomEvent("item-retrieval:items", request);
    assert.deepEqual(count(request.items.map(({ itemId, amount }) => [itemId, amount])), { [WHIP]: 1, [SHIELD]: 1 });
    PM.emitCustomEvent("group-ironman:wipe-tradeables", { player: f.player, lost: (id) => id === WHIP });
    assert.deepEqual(stored(boss, f.player), { [SHIELD]: 1 });
    PM.emitCustomEvent("group-ironman:wipe-tradeables", { player: f.player, lost: () => true });
    assert.equal(boss.unit.held(f.player), null);
  });
}

// What a player held before these services shared their code: { items, paid }, as each saved it.
for (const boss of [...OLDER, ...RAIDS, VELIAF]) {
  for (const paid of [false, true]) {
    test(`${boss.name}: a lot saved ${paid ? "paid for" : "unpaid"} by the older code is still there, and paid out once`, async (t) => {
      const { key, lot, attributes = {}, fee = boss.fee } = boss.save;
      const saved = PlayerSave.fromPlayer(fixture(t).player);
      saved.attributes = JSON.parse(JSON.stringify({ ...saved.attributes, ...attributes, [key]: { ...lot, paid } }));
      const f = fixture(t);
      saved.applyToPlayer(f.player);
      const items = { [WHIP]: 1, [SHARK]: 2, [DEATH_RUNE]: 500 };
      const again = fixture(t);
      const resaved = PlayerSave.fromPlayer(f.player);
      resaved.attributes = JSON.parse(JSON.stringify(resaved.attributes));
      resaved.applyToPlayer(again.player);
      for (const each of [f, again]) assert.deepEqual([stored(boss, each.player), boss.unit.held(each.player).paid], [items, paid]);

      f.player.getBank(0).add(new core.Item(COINS, fee));
      await claim(f, boss);
      assert.equal(state(f), boss.states[paid ? "paid" : "unpaid"]);
      if (!paid) await pay(f);
      assert.deepEqual([banked(f.player), state(f)], [paid ? fee : 0, boss.states.paid]);
      await click(f, "button");
      assert.deepEqual(carried(f.player), items);
      assert.equal(f.player.getInventory().getValidItems().find((item) => item.getId() === WHIP).getMetaValue("charges"), 9);
      assert.equal(boss.unit.held(f.player), null);
      await click(f, "button");
      assert.deepEqual(carried(f.player), items, "once");
    });
  }
}

test("Tombs of Amascut: the fee is a grave's for what is held; a lot worth nothing is unlocked for free", async (t) => {
  const boss = RAIDS[1];
  const feeOf = (id) => {
    const request = { player: null, items: [{ id, amount: 1 }], fee: 0 };
    PM.emitCustomEvent("gravestones:fee", request);
    return request.fee;
  };
  assert.ok(feeOf(WHIP) > 0);
  for (const [items, fee] of [[{ [WHIP]: 1, [SHARK]: 1 }, feeOf(WHIP)], [{ [SHARK]: 1 }, 0]]) {
    const f = fixture(t);
    give(items)(f.player);
    f.player.setSkullTimer(100);
    boss.unit.storeLost(f.player);
    f.player.getInventory().adds(COINS, 5000);
    await claim(f, boss);
    await click(f, "button");
    if (fee > 0) await pick(f, 1);
    assert.deepEqual([carried(f.player)[COINS], state(f)], [5000 - fee, boss.states.paid]);
  }
  const f = fixture(t);
  give({ [WHIP]: 1, [SHARK]: 1 })(f.player);
  f.player.setSkullTimer(100);
  boss.unit.storeLost(f.player);
  PM.emitCustomEvent("group-ironman:wipe-tradeables", { player: f.player, lost: (id) => id === WHIP });
  assert.deepEqual([stored(boss, f.player), boss.unit.held(f.player).fee], [{ [SHARK]: 1 }, 0], "a wipe takes its share of the fee too");
});

test("Zul-Gwenwynig: free before 50 kills, a lot saved unpaid too, and nobody is asked", async (t) => {
  const [ZULRAH] = OLDER.filter(({ name }) => name === "Zulrah");
  const f = fixture(t);
  f.player.setAttribute("zulrah:kills", 49);
  f.player.setAttribute("zulrah:retrieval", { items: [[WHIP, 1]], paid: false });
  await claim(f, ZULRAH);
  assert.equal(state(f), ZULRAH.states.paid);
  await click(f, "button");
  assert.deepEqual(carried(f.player), { [WHIP]: 1 });
});

test("the count and value go on the interface's info line, not over Discard-All (rev 234 on; 235/03431)", async (t) => {
  for (const boss of [HYDRA, ...OLDER, ...RAIDS]) {
    const f = fixture(t);
    die(f, boss, give({ [WHIP]: 1 }));
    const strings = [];
    const sender = f.player.getPacketSender();
    t.mock.method(sender, "sendString", (text, id) => { strings.push([id, text]); return sender; });
    await claim(f, boss);
    const lines = strings.filter(([id]) => id >>> 16 === 602);
    assert.deepEqual(lines.map(([id]) => id), [(602 << 16) | 14], boss.name);
    assert.match(lines[0][1], /^Stack count: <col=ffffff>1<.col><br>Guide value: /);
  }
});

/** Clicks that arrive in the same tick. */
async function together(f, ...packets) {
  for (const value of packets) await f.connection.dispatch([value]);
  f.connection.processTurnPackets();
  tick();
}

test("whatever comes between the question and its answer, the fee is paid once, for the lot asked about, or not at all", async (t) => {
  const [boss] = OLDER;
  const { fee } = boss;
  const padlock = { type: "widget_action", widgetId: widget("button"), groupId: widget("button") >>> 16, childId: widget("button") & 0xffff, buttonNum: 1 };
  const answer = (childIndex) => ({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex });
  const asked = async (has = [0, 0, 0, 3 * fee]) => {
    const f = fixture(t);
    await holding(f, boss, has);
    await together(f, padlock, padlock);
    assert.ok(chat(f).includes("Yes, pay"), "asked, once");
    return f;
  };
  const result = (f) => [banked(f.player) / fee, boss.unit.held(f.player)?.paid ?? null, carried(f.player)];

  const twice = await asked();
  await together(twice, answer(1), answer(1));
  assert.deepEqual(result(twice), [2, true, {}], "yes twice");

  const burst = await asked();
  await together(burst, answer(1), answer(1), padlock, padlock);
  assert.deepEqual(result(burst), [2, null, { [WHIP]: 1 }], "yes twice, then taken twice");

  const no = await asked();
  await together(no, answer(3), answer(1));
  assert.deepEqual(result(no), [3, false, {}], "no, then yes");

  const elsewhere = await asked();
  elsewhere.player.setAttribute(GUARDIANS.unit.attribute, { items: [{ id: SHIELD, amount: 1 }], paid: false });
  await claim(elsewhere, GUARDIANS);
  await together(elsewhere, answer(1));
  assert.deepEqual([...result(elsewhere), GUARDIANS.unit.held(elsewhere.player).paid], [3, false, {}, false], "another keeper opened: neither is paid");

  const lost = await asked();
  PM.emitCustomEvent("item-retrieval:unsafe-death", { player: lost.player });
  await together(lost, answer(1));
  assert.deepEqual(result(lost), [3, null, {}], "the items are gone");

  const again = await asked();
  boss.unit.store(again.player, [new core.Item(SHIELD, 1)]);
  await together(again, answer(1));
  assert.deepEqual(result(again), [3, false, {}], "a new lot since: it is asked about anew");

  // The only coins are offered in a trade, opened over the question.
  const trader = await asked([0, fee, 0, 0]);
  const other = fixture(t);
  moveTo(trader, LUMBRIDGE);
  trader.player.getTrading().requestTrade(other.player);
  other.player.getTrading().requestTrade(trader.player);
  tick(2);
  trader.player.getTrading().handleItem(COINS, fee, trader.player.getInventory().getSlotForItemId(COINS), trader.player.getInventory(), trader.player.getTrading().getContainer());
  assert.equal(trader.player.getInventory().getAmount(COINS), 0, "offered");
  await together(trader, answer(1));
  assert.deepEqual([trader.player.getTrading().getContainer().getAmount(COINS), other.player.getInventory().getAmount(COINS)], [0, 0]);
  assert.deepEqual([carried(trader.player)[COINS] ?? 0, boss.unit.held(trader.player).paid], [0, true], "the trade is declined, then the coins pay");
});

test("the open service answers the clicks, not the other", async (t) => {
  const f = fixture(t);
  die(f, HYDRA, give({ [WHIP]: 1 }));
  f.player.setAttribute(GUARDIANS.unit.attribute, { items: [{ id: SHIELD, amount: 1 }], paid: true });
  await claim(f, GUARDIANS);
  await click(f, "button");
  assert.deepEqual(carried(f.player), { [SHIELD]: 1 });
  assert.deepEqual(stored(HYDRA, f.player), { [WHIP]: 1 });
});

test("Orrvor quo Maten's talk says whether he holds anything, and opens the service", async (t) => {
  const f = fixture(t);
  await claim(f, HYDRA);
  assert.match(chat(f), /I don't have anything for you human/);
  assert.equal(isOpen(f), false);

  for (const holding of [false, true]) {
    if (holding) die(f, HYDRA, give({ [WHIP]: 1 }));
    moveTo(f, HYDRA.claimAt);
    await clickOrrvor(f, "Talk-to");
    await next(f);
    await pick(f, 2);
    await next(f);
    assert.match(chat(f), holding ? /I do\. I suppose you want them back/ : /I do not\. If I did have any/);
    await next(f);
    assert.equal(isOpen(f), holding);
  }
});

test("the Alchemical door: Orrvor quo Maten warns a player whose items he holds, who may still go in", async (t) => {
  const { names } = require("../plugins/bosses/alchemicalhydra/Common.AlchemicalHydra").data;
  const door = (f) => {
    moveTo(f, HYDRA.start);
    clickLoc(f, names.locs.door, "Open");
  };
  const first = fixture(t);
  door(first);
  assert.ok(HYDRA.inside(first.player), "nothing held, no warning");

  const f = fixture(t);
  die(f, HYDRA, give({ [WHIP]: 1 }));
  for (const [option, inside] of [[2, false], [1, true]]) {
    door(f);
    assert.equal(HYDRA.inside(f.player), false);
    assert.match(chat(f), /I have some items of yours here human/);
    await next(f);
    await pick(f, option);
    assert.equal(HYDRA.inside(f.player), inside);
  }
  assert.deepEqual(stored(HYDRA, f.player), { [WHIP]: 1 }, "still held");
});

test("the Slayer Tower roof stays shut until the chest is emptied; an empty chest says so", async (t) => {
  const f = fixture(t);
  await claim(f, GUARDIANS);
  assert.match(chat(f), /The chest is empty, there's nothing to collect/);

  f.player.setAttribute(require("../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians").UNLOCKED_ATTRIBUTE, true);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => (name === "slayer:on-task" ? void (event.onTask = true) : emit(name, event)));
  die(f, GUARDIANS, give({ [WHIP]: 1 }));
  const goUp = () => {
    moveTo(f, GUARDIANS.start);
    clickLoc(f, ["slayer_roof_entrance"], "Go-through");
  };
  goUp();
  assert.match(chat(f), /A magical force prevents you from accessing the roof/);
  tick(8);
  assert.equal(GUARDIANS.inside(f.player), false);

  f.player.getInventory().adds(COINS, GUARDIANS.fee);
  await claim(f, GUARDIANS);
  await pay(f);
  await click(f, "button");
  goUp();
  tick(8);
  assert.ok(GUARDIANS.inside(f.player));
});

test("Alchemical Hydra: whether a death is Orrvor quo Maten's is decided as it starts, not when the items drop", (t) => {
  // Out of the lair during the death (anything that moves a dying player): still his.
  const f = fixture(t);
  const { player } = f;
  moveTo(f, HYDRA.start);
  HYDRA.enter(player);
  give(LOST)(player);
  player.setSkullTimer(100);
  player.appendDeath();
  tick(2);
  Lair.leaveLair(player);
  moveTo(f, LUMBRIDGE);
  tick(12);
  assert.deepEqual([stored(HYDRA, player), grave(player)], [LOST, null]);

  // A death that began outside isn't his, though the items drop in the lair.
  const g = fixture(t);
  give(LOST)(g.player);
  g.player.setSkullTimer(100);
  g.player.appendDeath();
  tick(2);
  moveTo(g, HYDRA.start);
  HYDRA.enter(g.player);
  tick(12);
  assert.equal(HYDRA.unit.held(g.player), null);
  assert.ok(grave(g.player), "a grave instead");
});
