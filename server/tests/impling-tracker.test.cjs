// Run after `yarn build`: node --test tests/impling-tracker.test.cjs
// Issue 4463: the butterfly nets' "Check totals" (worn "Check Totals") opens the Impling Tracker as live does
// (rsprox 20261111T231757-5ab63b4: script 2524, interface 180, then 1327 with the surface and Puro-Puro lists and
// the tabs' components). Catches are counted from hunter:impling-caught. Every plugin is loaded and the click
// goes through the real inventory dispatch.
require("./helpers/with-hub-plugins.cjs")("interface/LootTracker");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Tracker = require("../plugins/skills/hunter/ImplingTracker.Hunter");

let core;
let next = 5500;
const TRACKER = 180;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("imptrack" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(2591, 4320, 0));
  p.needsPlacement = false;
  const sent = { interfaces: [], scripts: [] };
  const sender = p.getPacketSender();
  const sendInterface = sender.sendInterface.bind(sender);
  const sendClientScript = sender.sendClientScript.bind(sender);
  t.mock.method(sender, "sendInterface", (id, ...rest) => { sent.interfaces.push(id); return sendInterface(id, ...rest); });
  t.mock.method(sender, "sendClientScript", (id, ...args) => { sent.scripts.push([id, ...args]); return sendClientScript(id, ...args); });
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, sent };
}

const npc = (name) => core.CacheDefinitions.getNpcId(name);
const caught = (p, gameval, puro) => PM.emitCustomEvent("hunter:impling-caught", { player: p, npc: null, npcId: npc(gameval), puro, handled: false });

async function checkTotals(f, itemId) {
  f.p.getInventory().setItem(0, new core.Item(itemId, 1));
  await f.c.dispatch([{ type: "inventory_action", slot: 0, itemId, widgetId: 3214, option: "Check totals" }]);
  f.c.processTurnPackets();
}

/** Live's zero lists, verbatim from the capture. */
const LIVE_SURFACE_ZERO = "Baby:<br><col=ffffff>0|Young:<br><col=ffffff>0|Gourmet:<br><col=ffffff>0|Earth:<br><col=ffffff>0|Essence:<br><col=ffffff>0|Eclectic:<br><col=ffffff>0|Nature:<br><col=ffffff>0|Magpie:<br><col=ffffff>0|Ninja:<br><col=ffffff>0|Crystal:<br><col=ffffff>0|Dragon:<br><col=ffffff>0|Lucky:<br><col=ffffff>0";
const LIVE_PURO_AFTER = "Baby:<br><col=ffffff>0|Young:<br><col=ffffff>1|Gourmet:<br><col=ffffff>0|Earth:<br><col=ffffff>0|Essence:<br><col=ffffff>1|Eclectic:<br><col=ffffff>0|Nature:<br><col=ffffff>0|Magpie:<br><col=ffffff>0|Ninja:<br><col=ffffff>0|<col=a46c19>Crystal:<br><col=a49f99>-|Dragon:<br><col=ffffff>0|Lucky:<br><col=ffffff>0";
const LIVE_COMPONENTS = [11796484, 11796486, 11796485, 11796483, 11796488, 11796490, 11796489, 11796487];

test("the tracker has one entry per enum 1316 model", () => {
  assert.equal(Tracker.IMPLINGS.length, core.CacheDefinitions.getEnumValues(1316).size);
});

test("a fresh player's tracker is live's zero lists, opened as the main modal", async (t) => {
  const f = actor(t);
  await checkTotals(f, core.ItemIdentifiers.MAGIC_INSECT_NET);
  assert.deepEqual(f.sent.interfaces, [TRACKER]);
  assert.deepEqual(f.sent.scripts.find(([id]) => id === 1327),
    [1327, LIVE_SURFACE_ZERO, LIVE_PURO_AFTER.replace("Young:<br><col=ffffff>1", "Young:<br><col=ffffff>0").replace("Essence:<br><col=ffffff>1", "Essence:<br><col=ffffff>0"), ...LIVE_COMPONENTS]);
});

test("Puro-Puro catches of a young and an essence impling give live's Puro-Puro list", async (t) => {
  const f = actor(t);
  caught(f.p, "ii_impling_type_5_maze", true);
  caught(f.p, "ii_impling_type_2_maze", true);
  caught(f.p, "ii_impling_type_12_johnny", false);
  caught(f.p, "ii_impling_type_1", false);
  caught(f.p, "ii_impling_type_1", false);
  await checkTotals(f, core.ItemIdentifiers.INSECT_NET);
  const script = f.sent.scripts.find(([id]) => id === 1327);
  assert.equal(script[2], LIVE_PURO_AFTER);
  assert.equal(script[1], LIVE_SURFACE_ZERO.replace("Baby:<br><col=ffffff>0", "Baby:<br><col=ffffff>2").replace("Crystal:<br><col=ffffff>0", "Crystal:<br><col=ffffff>1"));
});


test('native Loot dispatch reports rewards only after the whole deferred jar exchange fits', async t => {
  const f = actor(t), I = core.ItemIdentifiers, inv = f.p.getInventory();
  const events = [];
  const api = PM.createApi('ImplingRewardReceiptRegression');
  api.onCustomEvent('hunter:lucky-loot', e => { if (e.player === f.p) e.rewards = [[I.RUNE_CROSSBOW, 1], [I.DRAGON_DAGGER, 1]]; });
  api.onCustomEvent('hunter:jar-kept', e => { if (e.player === f.p) e.kept = true; });
  api.onCustomEvent('hunter:impling-reward', e => {
    if (e.player !== f.p) return;
    events.push({ ...e, delivered: inv.getAmount(e.itemId), jars: inv.getAmount(I.LUCKY_IMPLING_JAR) });
  });
  inv.adds(I.LUCKY_IMPLING_JAR, 1);
  inv.adds(I.LOGS, 27);
  const open = async () => {
    await f.c.dispatch([{ type: 'inventory_action', slot: 0, itemId: I.LUCKY_IMPLING_JAR, widgetId: 3214, option: 'Loot' }]);
    f.c.processTurnPackets();
  };
  await open();
  assert.equal(inv.getAmount(I.RUNE_CROSSBOW), 0);
  assert.equal(inv.getAmount(I.LUCKY_IMPLING_JAR), 1);
  assert.equal(events.length, 0);
  inv.deleteNumber(I.LOGS, 2);
  await open();
  assert.equal(inv.getAmount(I.RUNE_CROSSBOW), 1);
  assert.equal(inv.getAmount(I.DRAGON_DAGGER), 1);
  assert.equal(inv.getAmount(I.IMPLING_JAR), 1);
  assert.equal(events.filter(e => e.itemId === I.RUNE_CROSSBOW).length, 1);
  assert.ok(events.every(e => e.delivered > 0 && e.jars === 0), 'receipt callbacks see the committed exchange');
  await open();
  assert.equal(events.filter(e => e.itemId === I.RUNE_CROSSBOW).length, 1);
});

test('unjarred lucky catches notify only after a successful catch, preserving the same receipt event', t => {
  const f = actor(t), I = core.ItemIdentifiers;
  f.p.setLocation(new core.Location(3500, 3480, 0));
  f.p.setHitpoints(99);
  f.p.getSkillManager().setMaxLevel(core.Skill.HUNTER, 99);
  f.p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, 99);
  const events = [];
  const api = PM.createApi('UnjarredReceiptRegression');
  api.onCustomEvent('hunter:lucky-loot', e => { if (e.player === f.p) e.rewards = [[I.RUNE_CROSSBOW, 1]]; });
  api.onCustomEvent('hunter:impling-reward', e => { if (e.player === f.p) events.push(e); });
  const npc = core.NPC.create(core.NpcIdentifiers.LUCKY_IMPLING, f.p.getLocation().clone());
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  t.after(() => { npc.setRegistered(false); });
  const catchNpc = () => require('../plugins/skills/hunter/Catching.Hunter').catchNpc({ player: f.p, npc, npcId: npc.getId() });
  t.mock.method(Math, 'random', () => 0.999999);
  catchNpc();
  assert.equal(f.p.getInventory().getAmount(I.RUNE_CROSSBOW), 0);
  assert.equal(events.length, 0, 'a rolled reward on a miss is not a receipt');
  t.mock.method(Math, 'random', () => 0);
  catchNpc();
  assert.equal(f.p.getInventory().getAmount(I.RUNE_CROSSBOW), 1);
  assert.equal(events.filter(e => e.itemId === I.RUNE_CROSSBOW).length, 1);
  assert.deepEqual(f.sent.scripts.filter(([id]) => id === 7192), [[7192, npc.getId(), 1, I.RUNE_CROSSBOW, 1]]);
});

function hunter(t, net) {
  const f = actor(t), { p } = f;
  p.setAttribute("bot-skip-persistence", true);
  p.setHitpoints(99);
  p.getSkillManager().setMaxLevel(core.Skill.HUNTER, 99).setCurrentLevels(core.Skill.HUNTER, 99);
  if (net) p.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(net));
  const target = core.NPC.create(1649, p.getLocation().clone());
  target.setRegistered(true);
  target.setNeedsPlacement(false);
  t.after(() => target.setRegistered(false));
  const catchIt = () => PM.emitNpcInteraction({ player: p, npc: target, npcId: 1649, action: "Catch", clickType: 1, handled: false });
  return { ...f, catchIt, inv: p.getInventory(), target };
}

test("Puro-Puro: a jar is mandatory and the same plain slot becomes one tracked catch", t => {
  const I = core.ItemIdentifiers;
  t.mock.method(Math, "random", () => 0);
  for (const net of [null, I.INSECT_NET, I.MAGIC_INSECT_NET]) {
    const { inv, catchIt, sent } = hunter(t, net);
    catchIt();
    assert.equal(inv.getAmount(I.ESSENCE_IMPLING_JAR), 0);
    const preset = new core.Item(I.IMPLING_JAR);
    preset.setMetaValue(core.Item.PRESET_META, true);
    inv.setItem(1, preset);
    catchIt();
    assert.equal(inv.getAmount(I.ESSENCE_IMPLING_JAR), 0);
    inv.setItem(12, new core.Item(I.IMPLING_JAR));
    catchIt();
    catchIt();
    assert.equal(inv.getItems()[1], preset);
    assert.equal(preset.getId(), I.IMPLING_JAR);
    assert.equal(inv.getItems()[12].getId(), 11246);
    assert.deepEqual(sent.scripts.filter(([id]) => id === 7197 || id === 7198),
      [[7197, 51, 1, 3, -1], [7198, 51, 1, 11246, 1]]);
  }
});

test("Loot spends the clicked ordinary jar and leaves the identical preset alone", async t => {
  const { p, c } = actor(t), inv = p.getInventory(), itemId = core.ItemIdentifiers.ESSENCE_IMPLING_JAR;
  const preset = new core.Item(itemId);
  preset.setMetaValue(core.Item.PRESET_META, true);
  inv.setItem(0, preset);
  inv.setItem(4, new core.Item(itemId));
  for (const slot of [0, 4]) {
    await c.dispatch([{ type: "inventory_action", slot, itemId, widgetId: 3214, option: "Loot" }]);
    c.processTurnPackets();
    assert.equal(inv.getItems()[0], preset);
    assert.equal(inv.getAmount(itemId), slot === 0 ? 2 : 1);
  }
});

test("requestLogout before removal protects catches, loot, charges and crafting inputs", t => {
  const { p, inv, catchIt, sent } = hunter(t, core.ItemIdentifiers.INSECT_NET);
  const I = core.ItemIdentifiers;
  const ids = [I.IMPLING_JAR, I.ESSENCE_IMPLING_JAR, I.JAR_GENERATOR, I.ANCHOVY_PASTE, I.SIEVE, I.VIAL, I.IMP_REPELLENT];
  ids.forEach((id, slot) => inv.setItem(slot, new core.Item(id, slot === 3 ? 8 : 1)));
  const items = inv.getItems();
  const generator = items[2];
  p.setRegistered(false);
  p.getSession().setPlayer(p);
  assert.ok(core.World.getPlayers().add(p));
  p.requestLogout();
  assert.ok(p.isLeavingWorld());
  assert.ok(p.isRegistered());
  try {
    const random = t.mock.method(Math, "random", () => 0);
    catchIt();
    random.mock.restore();
    for (const [slot, option] of [[1, "Loot"], [2, "Impling-jar"], [2, "Butterfly-jar"]]) {
      PM.emitItemAction({ player: p, item: items[slot], slot, itemId: ids[slot], option, clickType: slot === 1 || option === "Impling-jar" ? 1 : 3,
        interfaceId: core.Inventory.INTERFACE_ID, handled: false });
    }
    PM.emitItemOnItem({ player: p, usedItem: items[3], usedItemId: ids[3], usedItemSlot: 3,
      usedWithItem: items[4], usedWithItemId: ids[4], usedWithItemSlot: 4, handled: false });
    const object = new core.GameObject(core.ObjectIdentifiers.LAMP_OIL_STILL, new core.Location(2937, 3210), 10, 0, null);
    PM.emitItemOnObject({ player: p, object, objectId: object.getId(), item: items[6], itemId: ids[6], itemSlot: 6, handled: false });
    assert.deepEqual(items.slice(0, ids.length).map(item => item.getId()), ids);
    assert.equal(generator.getMetaValue("impetuous-impulses:jar-generator-charges"), undefined);
    assert.equal(inv.getAmount(I.ANCHOVY_PASTE), 8);
    assert.ok(!sent.scripts.some(([id]) => id === 7197));
  } finally {
    core.World.process();
  }
  assert.equal(p.isRegistered(), false);
});

test("a refused shutdown preserves the current gate and all roaming implings", async t => {
  const gate = require("../plugins/minigames/impetuousimpulses/Gate.ImpetuousImpulses");
  const roaming = require("../plugins/minigames/impetuousimpulses/Roaming.ImpetuousImpulses");
  gate.move(0);
  const current = gate.current(), population = [...roaming.live.keys()];
  assert.ok(current);
  assert.equal(population.length, 24);
  await require("./impetuous-impulses-shutdown.cjs")(t);
  assert.deepEqual([gate.current() === current, roaming.live.size], [true, 24]);
  assert.ok(population.every(npc => roaming.live.has(npc)));
});
