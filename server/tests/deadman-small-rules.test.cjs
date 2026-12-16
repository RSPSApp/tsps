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

test("no food off the floor within 15 ticks of being hit, and no wild yews, magics or flax in guarded zones", (t) => {
  const p = character(t);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  const pick = (ticks, groundItemId) => {
    p.getCombat().ticksSinceAttacked = () => ticks;
    const event = { player: p, groundItem: { getItem: () => ({ getId: () => 0 }) }, groundItemId, clickType: 3, location: { x: 3200, y: 3200, z: 0 }, handled: false };
    PM.emitGroundItemPickup(event);
    return sent.splice(0).includes("You can't pick that up so soon after combat.");
  };
  assert.equal(pick(14, core.ItemIds.SHARK), true);
  assert.equal(pick(15, core.ItemIds.SHARK), false);
  assert.equal(pick(1, core.ItemIds.COINS), false);
  const id = (name) => { for (let i = 1000; i < 20000; i++) if (core.ObjectDefinition.forId(i)?.getName?.() === name) return i; };
  const click = (objectId) => {
    const event = { player: p, objectId, clickType: 1, handled: false, location: { x: 3200, y: 3200, z: 0 }, definition: core.ObjectDefinition.forId(objectId), object: { getId: () => objectId, getLocation: () => ({ x: 3200, y: 3200, z: 0 }) } };
    PM.emitObjectInteraction(event);
    return sent.splice(0).includes("That isn't available on this world.");
  };
  p.setLocation(new core.Location(3220, 3220, 0));
  for (const name of ["Yew tree", "Magic tree", "Flax"]) assert.equal(click(id(name)), true, name);
  for (const patch of [8388, 8389, 8390, 8391]) assert.equal(click(patch), false, `tree patch ${patch}`);
  p.setLocation(new core.Location(3100, 3500, 0));
  assert.equal(click(id("Yew tree")), false);
});
