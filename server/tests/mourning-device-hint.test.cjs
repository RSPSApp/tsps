// Run after `yarn build`: node --test tests/mourning-device-hint.test.cjs
//
// Mourning's End Part I: loading the fixed device says the transcript's line ("Loading the device": "...select the
// Aim and Fire mode from your Combat Options"). Our old extra line, that the loaded device could be used directly on
// a sheep, went when Aim and Fire was scripted (docs/quests/mournings-end-part-i/README.md said it would): the Wiki's
// quest guide fires the device from Aim and Fire, so using it on a sheep dyes nothing, and firing it at the sheep's
// square through the scope (cache mourning_gun, 143) re-dyes the flock, which then shows dyed.
//
// Native fixture: real inventory_use_on packets through ClientConnection.dispatch, on a world sheep (multi-NPC
// 6179), Wield as the decoded frame the client sends, and the combat tab and scope clicks as widget_action packets.
// The quest stage is set directly. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
// The bots rewrite their tracked object index on load, and nothing here needs them.
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const HOME = [2609, 3344];
const WORLD_RED_SHEEP = 6179;
const RED_VARBIT = 801;
const AMMO_VARBIT = 804;
const DYED_RED = 5305;
const STAGE_FIXED_DEVICE = 7;
const STAGE_SHEEP = 8;
// ClientPacketId.INVENTORY_USE: a const enum, so it has no object at runtime. The decoder checks it.
const INVENTORY_USE_OPCODE = 240;
const LOADED = /firing chamber.*Aim and Fire/;
const HINT = /use the loaded device directly on a sheep/;

let core;
let I;
let next = 8500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, stage) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("deviceqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.RANGED, 99, false).setCurrentLevels(core.Skill.RANGED, 99, false);
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => {
    messages.push(message);
    return p.getPacketSender();
  });
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  QuestRuntime.getRegisteredQuests().find((quest) => quest.key === "mournings_end_part_i").setStage(p, stage);
  p.getInventory().adds(I.FIXED_DEVICE, 1);
  p.getInventory().adds(I.RED_TOAD, 1);
  return { p, c, inv: p.getInventory(), messages };
}

async function send(f, packet, npc) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  for (let i = 0; i < 6; i++) {
    core.TaskManager.process();
    if (npc?.isRegistered()) npc.process();
    // Player sync clears this each tick; a moveTo leaves the player busy until it does.
    f.p.needsPlacement = false;
    f.p.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.p.getIndex());
  }
}

function loadToad(f) {
  const slot = f.inv.getSlotForItemId(I.RED_TOAD);
  const deviceSlot = f.inv.getSlotForItemId(I.FIXED_DEVICE);
  return send(f, {
    type: "inventory_use_on", slot, itemId: I.RED_TOAD,
    target: { kind: "inventory", slot: deviceSlot, itemId: I.FIXED_DEVICE },
  });
}

/** The frame ClientBinaryEncoder.encodeInventoryUse builds for a Wield click, through the real decoder. */
async function wield(f) {
  const slot = f.inv.getSlotForItemId(I.FIXED_DEVICE);
  const held = f.inv.getItems()[slot];
  const option = core.CacheDefinitions.getItem(held.getId()).inventoryActions.find((name) => /^(Wield|Wear)$/.test(name ?? ""));
  const body = Buffer.alloc(8 + option.length + 1);
  body.writeUInt16BE(slot, 0);
  body.writeUInt16BE(held.getId(), 2);
  body.writeInt32BE(held.getAmount(), 4);
  body.write(option, 8, "latin1");
  await f.c.dispatch(decodeClientPackets(Buffer.concat([Buffer.from([INVENTORY_USE_OPCODE, body.length]), body])));
  f.c.processTurnPackets();
}

async function press(f, name) {
  const widgetId = core.CacheDefinitions.getComponentId(name);
  await f.c.dispatch([{
    type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff,
    buttonNum: 1, opId: 1, slot: -1, itemId: -1,
  }]);
  f.c.processTurnPackets();
}

test("loading the device says the transcript's line only; the device used on a sheep dyes nothing, fired at it through Aim and Fire it re-dyes it", async (t) => {
  const f = actor(t, STAGE_FIXED_DEVICE);
  const npc = core.NPC.create(WORLD_RED_SHEEP, new core.Location(HOME[0] + 1, HOME[1], 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  // No world sync runs here: the player's view (getLocalNpcs) is the sheep, as sync would list it.
  t.mock.method(f.p, "getLocalNpcs", () => [npc]);

  await loadToad(f);
  t.diagnostic(`messages ${f.messages}`);
  assert.equal(f.inv.getAmount(I.RED_TOAD), 0, "control: the toad is loaded");
  assert.ok(f.messages.some((message) => LOADED.test(message)), "control: the transcript's line stays");
  assert.ok(!f.messages.some((message) => HINT.test(message)), "our old direct-use hint is gone with Aim and Fire scripted");

  await send(f, {
    type: "inventory_use_on", slot: f.inv.getSlotForItemId(I.FIXED_DEVICE), itemId: I.FIXED_DEVICE,
    target: { kind: "npc", id: npc.getIndex() },
  }, npc);
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 0, "the device used on the sheep dyes nothing");
  assert.equal(f.p.getPacketSender().getVarbit(AMMO_VARBIT), 1, "and keeps its toad");

  // Back home, the sheep held on its tile: the shot is judged on the square it lands on.
  f.p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  npc.setLocation(new core.Location(HOME[0] + 1, HOME[1], 0));
  await wield(f);
  await press(f, "combat_interface:0");
  await press(f, "mourning_gun:right");
  await press(f, "mourning_gun:fire");
  for (let i = 0; i < 6; i++) core.TaskManager.process();
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 1, "fired at its square, the device re-dyes it");
  assert.equal(npc.getContentId(f.p), DYED_RED, "and it shows dyed");
});

test("no line when the toad doesn't load", async (t) => {
  const f = actor(t, STAGE_SHEEP);
  await loadToad(f);
  assert.equal(f.inv.getAmount(I.RED_TOAD), 1, "control: the toad stays out");
  assert.ok(!f.messages.some((message) => LOADED.test(message) || HINT.test(message)), "neither the loading line nor the old hint");
});
