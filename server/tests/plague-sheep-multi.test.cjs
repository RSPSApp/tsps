// Run after `yarn build`: node --test tests/plague-sheep-multi.test.cjs
//
// #2622: the sheep standing in the world are the cache's multi-NPCs 6179-6182, showing as 3986-3989 (with
// Prod) on varbits 801, 803, 800 and 802, and as 5305-5308 once Mourning's End Part I has re-dyed them.
//
// Native fixture: real npc_option and item_on_npc through ClientConnection.dispatch, with World's order: tasks,
// NPCs, then the player. Quest stages and equipment are set directly, and the toad is loaded through
// UseItemPacketListener.itemOnItem, the function the item-on-item packet calls. The device is fired the Wiki's way
// (Aim and Fire in the Combat Options, then the scope's arrows and FIRE!) as widget_action packets. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
// The bots rewrite their tracked object index on load, and nothing here needs them.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.BROWSER_HOST = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const HOME = [2609, 3344];
const STAGE_DISPOSING = 2;
const WORLD_SHEEP = [6179, 6180, 6181, 6182];
const MOURNING_STAGE_FIXED_DEVICE = 7;
const MOURNING_SHEEP = "quest.mournings_end_part_i.sheep";
const RED_VARBIT = 801;
const DYED_RED = 5305;

let core;
let I;
let next = 8300;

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

const quest = (key) => QuestRuntime.getRegisteredQuests().find((entry) => entry.key === key);

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("sheepqa" + p.getIndex());
  p.setAttribute("bot-skip-persistence", true);
  p.setRegistered(true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => {
    messages.push(message);
    return p.getPacketSender();
  });
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.World.unregisterPlayerPosition(p);
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { t, p, c, inv: p.getInventory(), messages };
}

function herder(t) {
  const f = actor(t);
  quest("sheep_herder").setStage(f.p, STAGE_DISPOSING);
  const equipment = f.p.getEquipment();
  equipment.setItem(core.Equipment.BODY_SLOT, new core.Item(I.PLAGUE_JACKET, 1));
  equipment.setItem(core.Equipment.LEG_SLOT, new core.Item(I.PLAGUE_TROUSERS, 1));
  equipment.setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.CATTLEPROD, 1));
  return f;
}

/** A sheep beside the player, as the world has it. */
function place(f, id) {
  const npc = core.NPC.create(id, new core.Location(HOME[0] + 1, HOME[1], 0));
  core.World.getNpcs().add(npc);
  f.t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

function tick(f, npc, cycles = 6) {
  for (let i = 0; i < cycles; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    if (npc?.isRegistered()) npc.process();
    // Player sync clears this each tick; a moveTo leaves the player busy until it does.
    f.p.needsPlacement = false;
    f.p.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.p.getIndex());
  }
}

async function send(f, packet, npc) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  tick(f, npc);
}

function useOn(f, itemId, npc) {
  const slot = f.inv.getSlotForItemId(itemId);
  return send(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 3214 }, npc);
}

const loadToad = (f, toad) => UseItemPacketListener.itemOnItem(f.p, f.inv.getSlotForItemId(toad), f.inv.getSlotForItemId(I.FIXED_DEVICE));

/** Wields the loaded device and fires it one tile east, at the sheep `place` put there, through the scope. */
async function fireEast(f, npc) {
  // No world sync runs here: the player's view (getLocalNpcs) is the sheep, as sync would list it.
  f.t.mock.method(f.p, "getLocalNpcs", () => [npc]);
  f.inv.deleteNumber(I.FIXED_DEVICE, 1);
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.FIXED_DEVICE, 1));
  for (const name of ["combat_interface:0", "mourning_gun:right", "mourning_gun:fire"]) {
    const widgetId = core.CacheDefinitions.getComponentId(name);
    await f.c.dispatch([{
      type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff,
      buttonNum: 1, opId: 1, slot: -1, itemId: -1,
    }]);
    f.c.processTurnPackets();
  }
  for (let i = 0; i < 6; i++) core.TaskManager.process();
}

test("Mourning's End: the fixed device re-dyes a world sheep, which then shows dyed", async (t) => {
  const f = actor(t);
  quest("mournings_end_part_i").setStage(f.p, MOURNING_STAGE_FIXED_DEVICE);
  f.inv.adds(I.FIXED_DEVICE, 1);
  f.inv.adds(I.GREEN_TOAD, 1);
  f.inv.adds(I.RED_TOAD, 1);
  const npc = place(f, 6179);
  assert.equal(npc.getContentId(f.p), 3986, "control: it shows undyed");

  loadToad(f, I.GREEN_TOAD);
  assert.equal(f.inv.getAmount(I.GREEN_TOAD), 0, "control: the toad is loaded");
  await fireEast(f, npc);
  assert.equal(f.p.getPacketSender().getVarbit(RED_VARBIT), 0, "control: a green toad doesn't dye it");

  const fresh = actor(t);
  quest("mournings_end_part_i").setStage(fresh.p, MOURNING_STAGE_FIXED_DEVICE);
  fresh.inv.adds(I.FIXED_DEVICE, 1);
  fresh.inv.adds(I.RED_TOAD, 1);
  loadToad(fresh, I.RED_TOAD);
  assert.equal(fresh.inv.getAmount(I.RED_TOAD), 0, "control: the toad is loaded");
  await useOn(fresh, I.FIXED_DEVICE, npc);
  assert.equal(fresh.p.getPacketSender().getVarbit(RED_VARBIT), 0, "the device used on the sheep dyes nothing");
  // The use walked the player beside the sheep; fire from the tile west of it.
  fresh.p.setLocation(new core.Location(npc.getLocation().getX() - 1, npc.getLocation().getY(), 0));
  await fireEast(fresh, npc);
  t.diagnostic(`messages ${fresh.messages}; bits ${fresh.p.getAttribute(MOURNING_SHEEP)}`);
  assert.equal(fresh.p.getPacketSender().getVarbit(RED_VARBIT), 1, "the varbit");
  assert.equal(npc.getContentId(fresh.p), DYED_RED, "it now shows dyed");
  assert.ok(!npc.getCurrentDefinition(fresh.p).getActions()[0], "with no Prod");
});

// Keep the production spawn tiles: moving every colour to HOME hid #6219.
const worldSheepSpawns = require('../data/definitions/npc-spawns.json')
  .filter((spawn) => WORLD_SHEEP.includes(spawn.id));
for (const spawn of worldSheepSpawns) {
  test(`Sheep Herder: prod world sheep ${spawn.id} at its spawn ${spawn.x},${spawn.y}`, async (t) => {
    const f = herder(t);
    core.RegionManager.loadMapFiles(spawn.x, spawn.y);
    const npc = productionSheep(t, spawn);
    // Suppress random wandering only; retain production home/radius/retreat AI.
    t.mock.method(Math, 'random', () => 0.99);
    const at = npc.getLocation().clone();
    const step = [[0, -1], [1, 0], [-1, 0], [0, 1]].find(([dx, dy]) =>
      npc.getMovementQueue().canWalkTo(at.transform(dx, dy))
      && core.RegionManager.canMovestart(at, at.transform(-dx, -dy), 1, 1, null));
    assert.ok(step, 'control: open terrain for the sheep and adjacent actor');
    f.p.setLocation(at.transform(-step[0], -step[1]));
    await f.c.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 1 }]);
    f.c.processTurnPackets();
    // Consume the interaction's prod in the following NPC phase, as World does.
    for (let i = 0; i < 6 && npc.getLocation().equals(at); i++) tick(f, npc, 1);
    t.diagnostic(`step ${step}; messages ${f.messages}; facing ${f.p.getFacingDirection()?.getX()},${f.p.getFacingDirection()?.getY()}; mobility ${npc.getMovementQueue().getMobility().canMove()}`);
    assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()],
      [spawn.x + step[0], spawn.y + step[1]], 'one ordinary collision-checked prod step');
  });
}

function productionSheep(t, spawn) {
  const { NpcSpawnDefinitionLoader: Loader } = require('../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader');
  const loader = new Loader();
  const sources = loader.loadSources('npc_spawns');
  assert.equal(sources.failures, 0);
  const row = sources.sources.flatMap(source => source.definitions.map(raw => ({ raw, source: source.name })))
    .find(({ raw }) => raw.id === spawn.id && raw.x === spawn.x && raw.y === spawn.y);
  assert.ok(row, 'production provider contains this spawn');
  const definition = loader.toDefinition(row.raw, row.source);
  core.RegionManager.loadMapFiles(spawn.x, spawn.y);
  assert.ok(Loader.spawn(definition));
  const npc = core.World.getNpcs().search(entry => entry.getId() === spawn.id
    && entry.getSpawnPosition().equals(definition.getPosition()));
  assert.ok(npc);
  assert.equal(npc.getMovementCoordinator().getRadius(), definition.getRadius());
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}
