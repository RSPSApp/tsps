// Run after `yarn build`: node --test tests/deadman-closed-minigames-off.test.cjs
// Closed minigames' entrances (the ordinary world: DeadmanMode off, even for a character whose profile says deadman).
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

const LMS = "Last Man Standing is not available on this world.";
const MINIGAME = "This minigame is unavailable on this world.";
const PORTAL = "This portal is unavailable on this world.";
const ALL = [LMS, MINIGAME, PORTAL, "That isn't available on this world."];
function click(p, { objectId = 1, name, option = "Enter" }) {
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  const event = { player: p, objectId, clickType: 1, option, handled: false, location: { x: 3200, y: 3200, z: 0 },
    definition: { getName: () => name, getInteractions: () => [option] }, object: { getId: () => objectId, getLocation: () => ({ x: 3200, y: 3200, z: 0 }) } };
  PM.emitObjectInteraction(event);
  return { handled: event.handled, sent };
}
function talk(p, name, npcId = 1) {
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  const event = { player: p, npc: { getDefinition: () => ({ getName: () => name }) }, definition: { getName: () => name }, npcId, npcIndex: 1, clickType: 1, location: { x: 3200, y: 3200, z: 0 }, handled: false };
  PM.emitNpcInteraction(event);
  return { handled: event.handled, sent };
}
test("no minigame is closed in the ordinary world, whatever the profile", (t) => {
  const p = character(t);
  assert.deepEqual(click(p, { name: "Challenge portal" }).sent.filter((m) => ALL.includes(m)), []);
  assert.deepEqual(click(p, { name: "Barrier", objectId: core.CacheDefinitions.getLocId("soul_wars_main_waiting_area_barrier") }).sent.filter((m) => ALL.includes(m)), []);
  assert.deepEqual(click(p, { name: "Barrier", objectId: core.CacheDefinitions.getLocId("br_casual_entrance") }).sent.filter((m) => ALL.includes(m)), []);
  assert.deepEqual(talk(p, "Saradominist recruiter", 8644).sent.filter((m) => ALL.includes(m)), []);
  assert.deepEqual(talk(p, "Dominic Onion").sent.filter((m) => ALL.includes(m)), []);
  assert.deepEqual(talk(p, "Honest Jimmy").sent.filter((m) => ALL.includes(m)), []);
});

test("Fight Pits' door, the Volcanic Mine entrance and Pete are not refused in the ordinary world", (t) => {
  const p = character(t);
  assert.deepEqual(click(p, { name: "Hot vent door", objectId: core.ObjectIdentifiers.HOT_VENT_DOOR_3 }).sent.filter((m) => ALL.includes(m)), []);
  assert.deepEqual(click(p, { name: "Hole", objectId: 31031 }).sent.filter((m) => ALL.includes(m)), []);
  assert.deepEqual(talk(p, "Petrified Pete", 7776).sent.filter((m) => ALL.includes(m)), []);
});
