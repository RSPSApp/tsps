// Run after `yarn build`: node --test tests/deadman-clues-off.test.cjs
// Accumulation and Stockpiling: clue scrolls (the ordinary world: DeadmanMode off, even for a character whose profile says deadman).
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
let next = 9500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = {};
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
  player.setUsername(`charmclues${next}`);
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

const emit = (name, request) => { PM.emitCustomEvent(name, request); return request; };

test("Accumulation and Stockpiling leave clue drop rates and the scroll box cap alone", (t) => {
  const p = character(t, [ACCUMULATION, STOCKPILING]);
  assert.equal(emit("npc-drops:tertiary-chance", { player: p, npc: null, npcId: 1, rules: [] }).rules.length, 0);
  assert.equal(emit("hunter:impling-clue-chance", { player: p, oneIn: 50 }).oneIn, 50);
  assert.equal(emit("treasure-trails:vessel-chance", { player: p, multiplier: 1 }).multiplier, 1);
  const boxes = emit("treasure-trails:scroll-boxes", { player: p, unlocked: false, capacity: null });
  assert.deepEqual([boxes.unlocked, boxes.capacity], [false, null]);
});
