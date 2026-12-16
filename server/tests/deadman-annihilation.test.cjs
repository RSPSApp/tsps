// Run after `yarn build`: node --test tests/deadman-annihilation.test.cjs
// Annihilation's own values: 1 hour of protection and its safezone polygons.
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
  PM.pluginConfigCache = { "DeadmanMode:enabled": true, "DeadmanMode:iteration": "annihilation" };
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
  player.setUsername(`iterations-${next}`);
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

const at = (x, y) => ({ getX: () => x, getY: () => y, getZ: () => 0 });

test("Annihilation protects for 1 hour and guards its own zones, Tempoross, Wintertodt and the Warriors' Guild", (t) => {
  const Zones = require("../plugins/modes/deadman/Zones.DeadmanMode");
  for (const [x, y] of [[3031, 2830], [1630, 3995], [2857, 3545], [3220, 3220]]) assert.ok(Zones.inGuarded(at(x, y)), `${x},${y}`);
  assert.equal(Zones.inGuarded(at(3100, 3500)), false);
  const p = character(t);
  p.setAttribute("deadman:protection-end-online", undefined);
  const query = { player: p, remainingMilliseconds: null };
  PM.emitCustomEvent("deadman:protection", query);
  assert.ok(query.remainingMilliseconds > 59 * 60 * 1000 && query.remainingMilliseconds <= 60 * 60 * 1000, String(query.remainingMilliseconds));
});

test("Annihilation also closes Pest Control, Temple Trekking, library turn-ins and pickpocketing in safezones", (t) => {
  const p = character(t);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  const npc = (name, npcId, ops = ["Talk-to"]) => {
    const event = { player: p, npc: { getDefinition: () => ({ getName: () => name }) }, definition: { getName: () => name, getInteractions: () => ops }, npcId, npcIndex: 1, clickType: 1, location: { x: 3200, y: 3200, z: 0 }, handled: false };
    PM.emitNpcInteraction(event);
    return sent.splice(0);
  };
  const refusal = ["That isn't available on this world."];
  const follower = require("../plugins/minigames/data/temple-trekking.json").followers[0].id;
  assert.deepEqual(npc("Follower", follower), refusal);
  assert.deepEqual(npc("Villia", 1), refusal);
  const boat = { player: p, objectId: core.ObjectIdentifiers.GANGPLANK_27, clickType: 1, handled: false, location: { x: 3200, y: 3200, z: 0 }, definition: { getName: () => "Gangplank", getInteractions: () => ["Cross"] }, object: { getId: () => core.ObjectIdentifiers.GANGPLANK_27, getLocation: () => ({ x: 3200, y: 3200, z: 0 }) } };
  PM.emitObjectInteraction(boat);
  assert.deepEqual(sent.splice(0), refusal);
  p.setLocation(new core.Location(3220, 3220, 0));
  assert.deepEqual(npc("Man", 1, ["Pickpocket"]), ["You can't pickpocket whilst in a guarded area, it's guarded!"]);
  p.setLocation(new core.Location(3100, 3500, 0));
  assert.ok(!npc("Man", 1, ["Pickpocket"]).some((m) => m.includes("guarded")));
});
