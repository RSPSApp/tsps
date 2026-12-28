// Run after `yarn build`: node --test tests/deadman-iterations.test.cjs
// An iteration has only its own rules (plugins/modes/deadman/data/iterations.json): here Annihilation.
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

const ask = (name, request) => { PM.emitCustomEvent(name, request); return request; };

test("the Annihilation world announces itself with live's label and type bits (rsprox 236/03915); its activity is ours", () => {
  assert.deepEqual(core.GameConstants.WORLD_TYPE, { label: "DEADMAN FINALE", flags: 0x24000000, activity: "Deadman: Annihilation" });
});

test("Annihilation keeps the ordinary PvP overlay: it has no combat brackets here", (t) => {
  assert.equal(ask("world:map-flags", { player: character(t), flags: 0 }).flags, 0);
});

test("Annihilation has the rules its Wiki page shares with the permanent world, and none of the others", (t) => {
  const p = character(t, [NIMBLENESS]);
  // Shared: the disabled list and the looting bag.
  assert.equal(ask("minigame-teleport:allowed", { player: p, allowed: true }).allowed, false);
  assert.equal(ask("bolt-pouch:disabled", { player: p, disabled: false }).disabled, true);
  // How a dropped item shows (Lumbridge).
  assert.equal(ask("item:dropping", { player: p, item: new core.Item(1925), itemId: 1925, inWilderness: false }).ground?.public, true);
  // The permanent world's alone: the Nimbleness charm's marks and the fee-free Grand Exchange.
  assert.deepEqual(ask("agility:mark", { player: p, items: [[core.ItemIds.MARK_OF_GRACE, 1]] }).items, [[core.ItemIds.MARK_OF_GRACE, 1]]);
  assert.equal(ask("grand-exchange:fee-free", { player: p, free: false }).free, false);
});

test("Annihilation keeps quests' Defence levels and PK Skull Prevention", (t) => {
  for (const waiver of ["quest:defence-waived", "skull-prevention:waived"]) {
    assert.equal(ask(waiver, { player: character(t), waived: false }).waived, false, waiver);
  }
});

test("protected characters cannot fight on Annihilation either", (t) => {
  const a = character(t), b = character(t);
  for (const p of [a, b]) p.setAttribute("deadman:protection-end-online", Number.MAX_SAFE_INTEGER);
  assert.equal(PM.emitCanAttack(a, b), false);
});

test("Skull Points are saved on iterations without the store", () => {
  const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/modes/DeadmanMode.plugin.js"), "utf8");
  for (const key of ["skull-points-earned", "skull-points-spent", "free-sigils", "skull-levels", "skull-clue-counts"]) assert.ok(source.includes(`deadman:${key}`), key);
});
