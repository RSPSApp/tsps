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

const LMS = "Last Man Standing is not available on this world.";
const MINIGAME = "This minigame is unavailable on this world.";
const PORTAL = "This portal is unavailable on this world.";
const PETE_KAYER = "You can only talk to Pete Kayer on a non-Deadman world.";
const ALL = [LMS, MINIGAME, PORTAL, PETE_KAYER, "That isn't available on this world."];
/** Whether the dialogue chain `node` holds the text somewhere in its fields. */
function holds(node, text, seen = new Set()) {
  if (typeof node === "string") return node === text;
  if (!node || typeof node !== "object" || seen.has(node)) return false;
  seen.add(node);
  const values = node instanceof Map ? [...node.values()] : Object.values(node);
  return values.some((v) => holds(v, text, seen));
}
function click(p, { objectId = 1, name, option = "Enter" }) {
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  p.getDialogueManager = () => ({ startDialogues: (b) => sent.push(ALL.find((l) => holds(b, l))) });
  const event = { player: p, objectId, clickType: 1, option, handled: false, location: { x: 3200, y: 3200, z: 0 },
    definition: { getName: () => name, getInteractions: () => [option] }, object: { getId: () => objectId, getLocation: () => ({ x: 3200, y: 3200, z: 0 }) } };
  PM.emitObjectInteraction(event);
  return { handled: event.handled, sent };
}
function talk(p, name, npcId = 1) {
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  p.getDialogueManager = () => ({ startDialogues: (b) => sent.push(ALL.find((l) => holds(b, l))) });
  const event = { player: p, npc: { getDefinition: () => ({ getName: () => name }) }, definition: { getName: () => name }, npcId, npcIndex: 1, clickType: 1, location: { x: 3200, y: 3200, z: 0 }, handled: false };
  PM.emitNpcInteraction(event);
  return { handled: event.handled, sent };
}
test("the closed minigames' entrances refuse a Deadman character with the recorded lines", (t) => {
  const p = character(t);
  const O = core.ObjectIdentifiers;
  const locs = core.CacheDefinitions;
  for (const [e, line] of [
    [{ name: "Challenge portal" }, PORTAL],
    [{ name: "Portal", objectId: O.SARADOMIN_PORTAL }, PORTAL],
    [{ name: "Portal", objectId: O.GUTHIX_PORTAL }, PORTAL],
    [{ name: "Barrier", objectId: locs.getLocId("soul_wars_main_waiting_area_barrier") }, MINIGAME],
    [{ name: "Barrier", objectId: locs.getLocId("br_casual_entrance") }, LMS],
    [{ name: "Barrier", objectId: locs.getLocId("br_competitive_entrance") }, LMS],
    [{ name: "Barrier", objectId: locs.getLocId("br_highstake_entrance") }, LMS],
  ]) {
    const r = click(p, e);
    assert.deepEqual([r.handled, r.sent], [true, [line]], JSON.stringify(e));
  }
  for (const [name, line] of [["Dominic Onion", MINIGAME], ["Lisa", LMS], ["Pete Kayer", PETE_KAYER], ["San Fan", MINIGAME], ["Fancy Dan", MINIGAME], ["Honest Jimmy", MINIGAME], ["Saradominist recruiter", MINIGAME], ["Zamorakian recruiter", MINIGAME]]) {
    const r = talk(p, name);
    assert.deepEqual([r.handled, r.sent], [true, [line]], name);
  }
});

test("Pete Kayer says why before his message box", (t) => {
  const { PETE_KAYER_SAYS } = require("../plugins/modes/deadman/Closed.DeadmanMode")._test;
  const p = character(t);
  const chains = [];
  p.getDialogueManager = () => ({ startDialogues: (chain) => chains.push(chain) });
  const definition = { getName: () => "Pete Kayer" };
  PM.emitNpcInteraction({ player: p, npc: { getDefinition: () => definition }, definition, npcId: 16576, npcIndex: 1, clickType: 1, location: { x: 3200, y: 3200, z: 0 }, handled: false });
  assert.deepEqual([chains.length, holds(chains[0], PETE_KAYER_SAYS), holds(chains[0], PETE_KAYER)], [1, true, true]);
});

test("the Yanille house portal is closed to a Deadman character only", (t) => {
  const e = { name: "Portal", objectId: 15482 };
  const r = click(character(t), e);
  assert.deepEqual([r.handled, r.sent], [true, [PORTAL]]);
  assert.ok(!click(character(t, [], "main"), e).sent.includes(PORTAL));
});

test("the Soul Wars portal stays open for its tutorial", (t) => {
  assert.equal(click(character(t), { name: "Soul Wars Portal" }).handled, false);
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
    assert.deepEqual([r.handled, r.sent], [true, [MINIGAME]], JSON.stringify(e));
  }
  const pete = talk(p, "Petrified Pete", 7776);
  assert.deepEqual([pete.handled, pete.sent], [true, [MINIGAME]]);
  assert.equal(click(p, { name: "Hole", objectId: 31032 }).handled, false);
  const main = character(t, [], "main");
  assert.deepEqual(click(main, { name: "Hot vent door", objectId: core.ObjectIdentifiers.HOT_VENT_DOOR_3 }).sent.filter((m) => ALL.includes(m)), [], "the pits plugin may handle it itself");
  assert.deepEqual(talk(main, "Petrified Pete", 7776).sent.filter((m) => ALL.includes(m)), []);
});
