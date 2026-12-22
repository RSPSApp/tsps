// Run after `yarn build`: node --test tests/deadman-chest.test.cjs
//
// The permanent-Deadman chest (Wiki: Deadman's chest (scenery)): the hourly spawn and its broadcast, who may open it
// and how long it takes, and the reward. Real players and the real object-interaction path, DeadmanMode:enabled.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Chest = require("../plugins/modes/deadman/Chest.DeadmanMode");

const AGS = 11802; // Armadyl godsword: well over 250,000 in alchemy value
const EMBLEM_5 = 12751;
const CLOSED = 60248;
const OPEN = 60250;
const realRandom = Math.random;
let core, next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; Chest._test.remove(); });

function character(t, { profile = "deadman", risk = true, protectedStill = false, at } = {}) {
  const messages = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`dmmchest${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  const tile = at ?? Chest._test.state().entry.tile;
  player.setLocation(new core.Location(tile[0], tile[1], tile[2]));
  player.setProfile(profile);
  if (!protectedStill && profile === "deadman") player.setAttribute("deadman:protection-end-online", 0);
  if (risk) player.getInventory().setItem(0, new core.Item(AGS, 1));
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  player.messages = messages;
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

// The timing tests use a single-combat place (60 seconds); the first pin is multicombat (30 seconds).
const SINGLE = () => Chest._test.locations.findIndex((place) => !place.multi);
const spawn = (index = 0) => Chest._test.spawn(Chest._test.locations[index]);
const interact = (player, objectId = CLOSED) => PM.emitObjectInteraction({
  player, objectId, clickType: 1, handled: false, location: { x: 3052, y: 3671, z: 0 },
  object: { getId: () => objectId, getLocation: () => new core.Location(3052, 3671, 0), getDefinition: () => ({ getName: () => "Deadman's chest", getInteractions: () => ["Loot"] }) },
});
const ticks = (count) => { for (let i = 0; i < count; i++) Chest._test.tickChest(); };

test("a chest appears at a pinned place and the world is told", (t) => {
  const watcher = character(t, { at: [3222, 3218, 0] });
  t.mock.method(core.World, "getPlayers", () => [watcher]);
  spawn(0);
  assert.deepEqual(watcher.messages, ["<col=a53fff>A Deadman's Chest has spawned at east of the Wilderness Bandit Camp (multi)!</col>"]);
  assert.deepEqual(Chest._test.state().entry.tile, [3052, 3671, 0]);
  assert.ok(Chest._test.locations.length >= 30 && Chest._test.locations.every((place) => place.tile.length === 3));
});

test("once an hour: the countdown spawns a chest", (t) => {
  const watcher = character(t, { at: [3222, 3218, 0] });
  t.mock.method(core.World, "getPlayers", () => [watcher]);
  Chest._test.setCountdown(2);
  Chest._test.tick();
  assert.equal(Chest._test.state(), null);
  Chest._test.tick();
  assert.ok(Chest._test.state());
  assert.match(watcher.messages.at(-1), /^<col=a53fff>A Deadman's Chest has spawned at .+!<\/col>$/);
});

test("no protection, an instance or too little risk keeps a character from opening it", (t) => {
  t.mock.method(core.World, "getPlayers", () => []);
  spawn(0);
  const refused = (player) => { player.messages.length = 0; assert.equal(interact(player), true); return [Chest._test.state().openers.has(player), player.messages.length]; };
  assert.deepEqual(refused(character(t, { protectedStill: true })), [false, 1]);
  assert.deepEqual(refused(character(t, { risk: false })), [false, 1]);
  const instanced = character(t);
  instanced.getPrivateArea = () => ({});
  assert.deepEqual(refused(instanced), [false, 1]);
  assert.equal(interact(character(t, { profile: "main" })), false, "another profile is not the mode's");
  assert.deepEqual(refused(character(t)), [true, 0]);
});

test("60 seconds of keeping still open it: the first to finish gets a tier 5 emblem", (t) => {
  t.mock.method(core.World, "getPlayers", () => []);
  Math.random = () => 0.5;
  spawn(SINGLE());
  const a = character(t);
  const b = character(t);
  interact(a);
  ticks(1);
  interact(b);
  ticks(98);
  assert.equal(a.getInventory().getAmount(EMBLEM_5), 0, "99 ticks in");
  ticks(1);
  assert.equal(a.getInventory().getAmount(EMBLEM_5), 1);
  assert.equal(b.getInventory().getAmount(EMBLEM_5), 0, "only the first");
  assert.equal(Chest._test.state().object.getId(), OPEN, "the chest stands open");
  ticks(10);
  assert.equal(Chest._test.state(), null, "then it is gone");
});

test("a rare roll gives an Ancient Warriors' armour piece instead", (t) => {
  t.mock.method(core.World, "getPlayers", () => []);
  spawn(SINGLE());
  const p = character(t);
  interact(p);
  Math.random = () => 0.05;
  ticks(100);
  assert.equal(p.getInventory().getAmount(EMBLEM_5), 0);
  const names = p.getInventory().getValidItems().map((item) => item.getDefinition().getName()).filter((name) => name !== "Armadyl godsword");
  assert.match(names.join(), /^(Statius's|Vesta's|Zuriel's|Morrigan's)/);
});

test("combat or an inventory action restarts the count", (t) => {
  t.mock.method(core.World, "getPlayers", () => []);
  Math.random = () => 0.5;
  spawn(SINGLE());
  const p = character(t);
  interact(p);
  ticks(60);
  p.getInventory().setItem(1, new core.Item(385, 1)); // a shark taken out of the bank
  ticks(1); // the change is seen and the count starts again
  ticks(99);
  assert.equal(p.getInventory().getAmount(EMBLEM_5), 0, "the count began again");
  ticks(1);
  assert.equal(p.getInventory().getAmount(EMBLEM_5), 1);
  Chest._test.remove();

  spawn(SINGLE());
  const q = character(t);
  interact(q);
  ticks(50);
  const target = new core.NPC(core.NpcIdentifiers.HILL_GIANT, new core.Location(...Chest._test.state().entry.tile));
  q.getCombat().setTarget(target);
  ticks(1);
  q.getCombat().setTarget(null);
  ticks(99);
  assert.equal(q.getInventory().getAmount(EMBLEM_5), 0, "a fight restarted it");
  ticks(1);
  assert.equal(q.getInventory().getAmount(EMBLEM_5), 1);

});

test("multicombat halves the count (30 seconds), single combat does not", (t) => {
  t.mock.method(core.World, "getPlayers", () => []);
  const areas = PM.createApi("DeadmanChestTest").getAreaManager();
  for (const [index, place] of Chest._test.locations.entries()) {
    if (index > 1 && place.multi === false && index > 3) break;
    spawn(index);
    const p = character(t);
    interact(p);
    assert.equal(Chest._test.state().openers.get(p).left, areas.inMulti(p) ? 50 : 100, place.name);
  }
  assert.equal(Chest._test.locations[0].multi, true);
  spawn(0);
  const p = character(t);
  interact(p);
  Math.random = () => 0.5;
  ticks(50);
  assert.equal(p.getInventory().getAmount(EMBLEM_5), 1, "30 seconds in multicombat");
});

test("walking away or losing the risk drops out of the count", (t) => {
  t.mock.method(core.World, "getPlayers", () => []);
  spawn(0);
  const p = character(t);
  interact(p);
  p.setLocation(new core.Location(3000, 3000, 0));
  ticks(1);
  assert.equal(Chest._test.state().openers.has(p), false);
});

test("flag off: the chest unit registers nothing", () => {
  const calls = [];
  const api = new Proxy({ getPluginConfig: (_key, fallback) => fallback }, {
    get: (target, name) => name in target ? target[name] : (...args) => { calls.push(String(name)); },
  });
  require("../plugins/modes/deadman/Chest.DeadmanMode")(api);
  assert.deepEqual(calls, []);
});
