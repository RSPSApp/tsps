// Run after `yarn build`: node --test tests/deadman-small-rules.test.cjs
// Small Deadman rules: 5-minute skull, looting bag, minigame teleports (DeadmanMode:enabled, a real Deadman character).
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
  player.setUsername(`charmsmall-${next}`);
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

const ask = (name, request) => { PM.emitCustomEvent(name, request); return request; };
const where = (p, x, y) => p.setLocation(new core.Location(x, y, 0));

test("the PvP skull lasts 5 minutes for a Deadman character, 30 for anyone else", (t) => {
  assert.equal(core.CombatFactory.pvpSkullSeconds(character(t)), 5 * 60);
  assert.equal(core.CombatFactory.pvpSkullSeconds(character(t, [], "main")), 30 * 60);
});

test("the looting bag takes items anywhere outside the guarded zones and nowhere inside them", (t) => {
  const p = character(t);
  where(p, 3200, 3300); // Lumbridge Swamp, no Wilderness
  assert.equal(ask("looting-bag:usable", { player: p, usable: false, message: "x" }).usable, true);
  where(p, 3213, 3428); // Varrock
  const inside = ask("looting-bag:usable", { player: p, usable: true, message: "x" });
  assert.equal(inside.usable, false);
  assert.match(inside.message, /guarded area/);
  const main = character(t, [], "main");
  where(main, 3213, 3428);
  assert.deepEqual(ask("looting-bag:usable", { player: main, usable: true, message: "x" }), { player: main, usable: true, message: "x" });
});

test("the minigame teleports are closed to Deadman characters", (t) => {
  assert.equal(ask("minigame-teleport:allowed", { player: character(t), allowed: true }).allowed, false);
  assert.equal(ask("minigame-teleport:allowed", { player: character(t, [], "main"), allowed: true }).allowed, true);
});

test("the bolt pouch is closed to a Deadman character only", (t) => {
  assert.equal(ask("bolt-pouch:disabled", { player: character(t), disabled: false }).disabled, true);
  const p = character(t);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  require("../plugins/items/BoltPouch.plugin")._test.open({ player: p });
  assert.deepEqual(sent, ["That isn't available on this world."]);
  assert.equal(ask("bolt-pouch:disabled", { player: character(t, [], "main"), disabled: false }).disabled, false);
});

test("monks and nurses don't heal a Deadman character, and nobody trades within 20 ticks of being hit", (t) => {
  const p = character(t);
  const other = character(t);
  const main = character(t, [], "main");
  assert.equal(ask("npc-healing:allowed", { player: p, allowed: true }).allowed, false);
  assert.equal(ask("npc-healing:allowed", { player: main, allowed: true }).allowed, true);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  p.setHitpoints(1);
  require("../plugins/minigames/duelarena/Hospital.DuelArena").healOption({ player: p, definition: { getName: () => "Jaraah" } });
  assert.deepEqual([p.getHitpoints(), sent], [1, ["That isn't available on this world."]]);
  assert.notEqual(PM.emitCanTrade(p, other), false);
  other.getCombat().ticksSinceAttacked = () => 19;
  assert.equal(PM.emitCanTrade(p, other), false);
  other.getCombat().ticksSinceAttacked = () => 20;
  assert.notEqual(PM.emitCanTrade(p, other), false);
});
