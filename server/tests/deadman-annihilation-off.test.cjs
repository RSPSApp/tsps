// Run after `yarn build`: node --test tests/deadman-annihilation-off.test.cjs
// An iteration has only its own rules (plugins/modes/deadman/data/iterations.json): here Annihilation.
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
  PM.pluginConfigCache = { "DeadmanMode:iteration": "annihilation" };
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
  player.setUsername(`iterationsoff-${next}`);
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

test("with Deadman off the Annihilation choice protects nobody and guards nothing", (t) => {
  const query = { player: character(t), remainingMilliseconds: null };
  PM.emitCustomEvent("deadman:protection", query);
  assert.equal(query.remainingMilliseconds, null);
});

test("pickpocketing in town is untouched with Deadman off", (t) => {
  const p = character(t);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  p.setLocation(new core.Location(3220, 3220, 0));
  PM.emitNpcInteraction({ player: p, npc: { getDefinition: () => ({ getName: () => "Man" }) }, definition: { getName: () => "Man", getInteractions: () => ["Pickpocket"] }, npcId: 1, npcIndex: 1, clickType: 1, location: { x: 3220, y: 3220, z: 0 }, handled: false });
  assert.ok(!sent.some((m) => m.includes("guarded")));
});
