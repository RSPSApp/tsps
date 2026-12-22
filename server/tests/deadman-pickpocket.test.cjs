// Run after `yarn build`: node --test tests/deadman-pickpocket.test.cjs
// Nimbleness: automatic pickpocketing (DeadmanMode:enabled, a real Deadman character).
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
  player.setUsername(`charmpickpo${next}`);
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

const done = (p, succeeded, kind = "pickpocket") => { const d = { player: p, kind, npc: null, succeeded, again: false }; PM.emitCustomEvent("thieving:done", d); return d.again; };

test("a held Nimbleness charm keeps a successful pickpocket going; a stun, no charm or another kind of theft does not", (t) => {
  assert.equal(done(character(t, [NIMBLENESS]), true), true);
  assert.equal(done(character(t, [NIMBLENESS]), false), false, "stunned");
  assert.equal(done(character(t), true), false, "no charm");
  assert.equal(done(character(t, [ACCUMULATION]), true), false, "another charm");
  assert.equal(done(character(t, [NIMBLENESS], "main"), true), false, "not a Deadman character");
  assert.equal(done(character(t, [NIMBLENESS]), true, "stall"), false, "a stall");
});
