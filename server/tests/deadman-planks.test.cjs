// Run after `yarn build`: node --test tests/deadman-planks.test.cjs
// Accumulation: planks instead of logs (DeadmanMode:enabled, a real Deadman character).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const NIMBLENESS = 30676;
const STOCKPILING = 30679;
const ACCUMULATION = 30682;
const realRandom = Math.random;
let core;
let next = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

/** A real character of `profile` with no PvP protection left, holding `charms`. */
function character(t, charms = [], profile = "deadman") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`charmplanks${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3200, 0));
  player.setProfile(profile);
  player.setAttribute("deadman:protection-end-online", 0);
  for (const id of charms) player.getInventory().add(new core.Item(id), false);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

const OAK_LOG = 1521, OAK_PLANK = 8778, COINS = 995;
const gather = (p, amount = 1, xp = 37.5) => { const r = { player: p, itemId: OAK_LOG, amount, stored: 0, skill: core.Skill.WOODCUTTING, xp }; PM.emitCustomEvent("storage:gather", r); return r; };
const toggle = (p) => PM.emitItemAction({ player: p, item: p.getInventory().getItems().find((i) => i?.getId() === ACCUMULATION), itemId: ACCUMULATION, slot: 0, clickType: 2, option: "Toggle", interfaceId: core.Inventory.INTERFACE_ID, handled: false });
const held = (p, id) => p.getInventory().getAmount(id);

test("the Accumulation Toggle gives 3 oak planks for 375 coins instead of logs, outside the guarded zones", (t) => {
  const p = character(t, [ACCUMULATION]);
  p.getInventory().add(new core.Item(COINS, 1000), false);
  assert.equal(gather(p).consumed, undefined, "off by default: the x3 logs are the Gathering unit's");
  assert.equal(held(p, OAK_LOG), 2);
  assert.equal(toggle(p), true);
  assert.equal(p.getAttribute("deadman:planks"), true);
  const r = gather(p, 1, 37.5);
  assert.deepEqual([r.stored, r.consumed, held(p, OAK_PLANK), held(p, COINS), held(p, OAK_LOG)], [1, true, 3, 625, 2]);
  assert.equal(toggle(p), true);
  assert.equal(p.getAttribute("deadman:planks"), false, "toggled back");
  assert.equal(gather(p).consumed, undefined);
});

test("in a guarded zone, without the coins, for a non-log or without the charm the logs stay", (t) => {
  const p = character(t, [ACCUMULATION]);
  toggle(p);
  p.getInventory().add(new core.Item(COINS, 1000), false);
  p.setLocation(new core.Location(3213, 3428, 0)); // Varrock
  assert.equal(gather(p).consumed, undefined);
  assert.equal(held(p, OAK_PLANK), 0);
  p.setLocation(new core.Location(3200, 3700, 0));
  const poor = character(t, [ACCUMULATION]);
  toggle(poor);
  poor.getInventory().add(new core.Item(COINS, 374), false);
  assert.equal(gather(poor).consumed, undefined, "374 coins is short of 375");
  const r = { player: p, itemId: 995, amount: 1, stored: 0, skill: core.Skill.WOODCUTTING, xp: 0 };
  PM.emitCustomEvent("storage:gather", r);
  assert.equal(r.consumed, undefined, "not a log");
  const bare = character(t, []);
  bare.setAttribute("deadman:planks", true);
  bare.getInventory().add(new core.Item(COINS, 1000), false);
  assert.equal(gather(bare).consumed, undefined);
});

test("Stockpiling notes the planks", (t) => {
  const p = character(t, [ACCUMULATION, STOCKPILING]);
  toggle(p);
  p.getInventory().add(new core.Item(COINS, 1000), false);
  gather(p);
  assert.equal(held(p, core.ItemDefinition.forId(OAK_PLANK).getNoteId()), 3);
});

test("a full inventory with the noted stack held has room for planks, and the toggle is saved", (t) => {
  const p = character(t, [ACCUMULATION, STOCKPILING]);
  p.setLocation(new core.Location(3200, 3700, 0));
  const ask = () => { const r = { player: p, itemId: 1521, skill: core.Skill.WOODCUTTING, room: false }; PM.emitCustomEvent("storage:room", r); return r.room; };
  p.getInventory().add(new core.Item(core.ItemDefinition.forId(8778).getNoteId(), 5), false);
  p.getInventory().add(new core.Item(995, 1000), false);
  assert.equal(ask(), false, "toggle off");
  p.setAttribute("deadman:planks", true);
  assert.equal(ask(), true);
  assert.ok(require("../dist/game/entity/impl/player/persistence/PlayerSave").PlayerSave.persistentAttributeKeys.has("deadman:planks"));
});
