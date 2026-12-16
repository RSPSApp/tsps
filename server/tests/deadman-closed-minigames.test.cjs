// Run after `yarn build`: node --test tests/deadman-closed-minigames.test.cjs
// Closed minigames' entrances (DeadmanMode:enabled, a real Deadman character).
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
test("the closed minigames' entrances refuse a Deadman character", (t) => {
  const p = character(t);
  const O = core.ObjectIdentifiers;
  for (const e of [{ name: "Challenge portal" }, { name: "Soul Wars Portal" }, { name: "Portal", objectId: O.SARADOMIN_PORTAL }, { name: "Portal", objectId: O.GUTHIX_PORTAL }]) {
    const r = click(p, e);
    assert.deepEqual([r.handled, r.sent], [true, [MESSAGE]], JSON.stringify(e));
  }
  for (const name of ["Dominic Onion", "Lisa", "San Fan", "Fancy Dan", "Honest Jimmy"]) {
    const r = talk(p, name);
    assert.deepEqual([r.handled, r.sent], [true, [MESSAGE]], name);
  }
});

test("other doors, other people and main characters are left alone", (t) => {
  const p = character(t);
  assert.equal(click(p, { name: "Door" }).handled, false);
  assert.equal(talk(p, "Man").handled, false);
  const main = character(t, [], "main");
  assert.equal(click(main, { name: "Soul Wars Portal" }).handled, false);
  assert.equal(talk(main, "Dominic Onion").handled, false);
});

test("Fight Pits' door, the Volcanic Mine entrance and Petrified Pete refuse a Deadman character only", (t) => {
  const p = character(t);
  for (const e of [{ name: "Hot vent door", objectId: core.ObjectIdentifiers.HOT_VENT_DOOR_3 }, { name: "Hole", objectId: 31031 }]) {
    const r = click(p, e);
    assert.deepEqual([r.handled, r.sent], [true, [MESSAGE]], JSON.stringify(e));
  }
  const pete = talk(p, "Petrified Pete", 7776);
  assert.deepEqual([pete.handled, pete.sent], [true, [MESSAGE]]);
  assert.equal(click(p, { name: "Hole", objectId: 31032 }).handled, false);
  const main = character(t, [], "main");
  assert.deepEqual(click(main, { name: "Hot vent door", objectId: core.ObjectIdentifiers.HOT_VENT_DOOR_3 }).sent.filter((m) => m === MESSAGE), [], "the pits plugin may handle it itself");
  assert.deepEqual(talk(main, "Petrified Pete", 7776).sent.filter((m) => m === MESSAGE), []);
});
