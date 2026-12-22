// Run after `yarn build`: node --test tests/deadman-clues.test.cjs
// Accumulation and Stockpiling: clue scrolls (DeadmanMode:enabled, a real Deadman character).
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
  player.setUsername(`charmclues${next}`);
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

const emit = (name, request) => { PM.emitCustomEvent(name, request); return request; };

test("Accumulation triples clue drops from kills, implings, nests and bottles; Stockpiling lifts the scroll box cap", (t) => {
  const acc = character(t, [ACCUMULATION]);
  const tert = emit("npc-drops:tertiary-chance", { player: acc, npc: null, npcId: 1, rules: [] });
  assert.equal(tert.rules.length, 1);
  assert.equal(tert.rules[0].multiplier, 3);
  assert.ok(tert.rules[0].pattern.test("Clue scroll (hard)") && !tert.rules[0].pattern.test("Coins"));
  assert.equal(emit("hunter:impling-clue-chance", { player: acc, impling: "MAGPIE", tier: "hard", oneIn: 50 }).oneIn, 17);
  assert.equal(emit("hunter:impling-clue-chance", { player: acc, impling: "X", tier: "easy", oneIn: 2 }).oneIn, 1);
  assert.equal(emit("treasure-trails:vessel-chance", { player: acc, multiplier: 1 }).multiplier, 3);
  const stock = character(t, [STOCKPILING]);
  const boxes = emit("treasure-trails:scroll-boxes", { player: stock, unlocked: false, capacity: null });
  assert.deepEqual([boxes.unlocked, boxes.capacity], [true, Infinity]);
  // The other charm does the other's job only.
  assert.equal(emit("npc-drops:tertiary-chance", { player: stock, npc: null, npcId: 1, rules: [] }).rules.length, 0);
  assert.equal(emit("treasure-trails:scroll-boxes", { player: acc, unlocked: false, capacity: null }).capacity, null);
});

test("no charm, or not a Deadman character, changes nothing", (t) => {
  for (const p of [character(t), character(t, [ACCUMULATION, STOCKPILING], "main")]) {
    assert.equal(emit("npc-drops:tertiary-chance", { player: p, npc: null, npcId: 1, rules: [] }).rules.length, 0);
    assert.equal(emit("hunter:impling-clue-chance", { player: p, oneIn: 50 }).oneIn, 50);
    assert.equal(emit("treasure-trails:vessel-chance", { player: p, multiplier: 1 }).multiplier, 1);
    assert.deepEqual(Object.values(emit("treasure-trails:scroll-boxes", { player: p, unlocked: false, capacity: null })).slice(1), [false, null]);
  }
});

test("sources that pick the clue's form themselves give a box with Stockpiling, quest or not", (t) => {
  const C = require("../plugins/skills/hunter/Context.Hunter");
  const I = core.ItemIdentifiers;
  assert.equal(C.clueItem(character(t, [STOCKPILING]), I.CLUE_SCROLL_HARD_), I.SCROLL_BOX_HARD_);
  assert.equal(C.clueItem(character(t), I.CLUE_SCROLL_HARD_), I.CLUE_SCROLL_HARD_);
});
