// Run after `yarn build`: node --test tests/deadman-closed-features.test.cjs
// Closed features: loot keys, scrying pool, Ferox pool (DeadmanMode:enabled, a real Deadman character).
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
  player.setUsername(`charmclosed${next}`);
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

const MESSAGE = "That isn't available on this world.";
function click(p, name, option, x = 3130, y = 3635) {
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  const event = { player: p, objectId: 1, clickType: 1, option, handled: false, location: { x, y, z: 0 },
    definition: { getName: () => name, getInteractions: () => [option] }, object: { getId: () => 1, getLocation: () => ({ x: 3200, y: 3200, z: 0 }) } };
  PM.emitObjectInteraction(event);
  return { handled: event.handled, sent };
}
const keys = (p) => { const r = { player: p, disabled: false }; PM.emitCustomEvent("loot-keys:disabled", r); return !r.disabled; };
test("the Scrying pool and the Ferox pool refuse a Deadman character, and loot keys are off", (t) => {
  const p = character(t);
  assert.deepEqual(click(p, "Scrying pool", "scry"), { handled: true, sent: [MESSAGE] });
  assert.deepEqual(click(p, "Pool of Refreshment", "Drink"), { handled: true, sent: [MESSAGE] });
  assert.equal(click(p, "Door", "Open").handled, false);
  assert.equal(click(p, "Scrying pool", "remove").sent.includes(MESSAGE), false);
  assert.equal(click(p, "Pool of Refreshment", "Drink", 3417, 4061).sent.includes(MESSAGE), false);
  assert.equal(keys(p), false);
  const main = character(t, [], "main");
  assert.equal(click(main, "Scrying pool", "scry").handled, false);
  assert.equal(keys(main), true);
});

test("the loot keys plugin's own check follows the seam", (t) => {
  const LootKeys = require("../plugins/items/LootKeys.plugin");
  const dmm = character(t); const main = character(t, [], "main");
  const { LootKeys: Keys } = LootKeys._test;
  for (const p of [dmm, main]) p.setAttribute(Keys.ENABLED_ATTRIBUTE, true);
  assert.equal(Keys.hasEnabledLootKeys(dmm), false);
  assert.equal(Keys.hasEnabledLootKeys(main), true);
});

test("Skully sells a Deadman character no loot keys", (t) => {
  const p = character(t);
  p.getInventory().add(new core.Item(995, 1_500_000), false);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  const npc = core.NPC.create(core.NpcIdentifiers.SKULLY, p.getLocation().clone());
  const clickType = npc.getDefinition().getActions().indexOf("Talk-to") + 1;
  assert.equal(PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), definition: npc.getDefinition(), clickType, handled: false }), true);
  assert.deepEqual(sent, [MESSAGE]);
  assert.equal(p.getInventory().getAmount(995), 1_500_000);
});
