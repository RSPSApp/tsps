// Run after `yarn build`: node --test tests/echo-dagannoth-kings-drops.test.cjs
// The Echo Dagannoth Kings' loot through the real kill path: every plugin loaded, a real Demonic
// Pacts character, each king dressed by EchoBosses through its own claim and configure events, each
// kill the engine's NPC death event (NpcDrops and every league hook answer it), the Echo unique
// through the encounter's completion. Seeded, so the counts are the same every run. Wiki: Dagannoth
// Kings (Echo) - each king rolls its regular drops, plus one roll for the echo unique (1/25,
// guaranteed by the 50th kill); Demonic Pacts League - Boosted drops (2x from relic tier 1, 5x from 4).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const KINGS = [["prime", "dagcave_magic_boss"], ["supreme", "dagcave_ranged_boss"], ["rex", "dagcave_melee_boss"]];
const BOOSTED = ["Berserker ring", "Archers ring", "Seers ring", "Warrior ring", "Dragon axe", "Seercull", "Mud battlestaff", "Farseer helm", "Archer helm", "Ring of life"];
const realRandom = Math.random;
let core;
let captured = null;
let echoDrops = [];
let next = 9800;

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
  const api = PM.createApi("EchoKingsDropsTest");
  // The loot as it would land, after every plugin's say; not placed, so nothing piles up.
  api.onCustomEvent("npc-drops:generated", (event) => {
    if (!captured) return;
    captured.push(...event.drops.map((drop) => ({ ...drop })));
    event.handled = true;
  });
  api.onCustomEvent("npc-drops:roll", (event) => { if (event.echo) echoDrops.push(...event.drops); });
});
after(() => { Math.random = realRandom; PM.emitServerShutdown({}); });

const name = (id) => core.CacheDefinitions.getObj?.(id)?.name ?? core.CacheDefinitions.getItem?.(id)?.name;

/** A Demonic Pacts character with `tier` relic tiers chosen. */
function character(t, tier) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`echokings${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(2900, 4449, 0));
  player.setProfile("league");
  player.setAttribute("league:type", 6);
  if (tier > 0) player.setAttribute("league:relics", Object.fromEntries(Array.from({ length: tier }, (_, index) => [index, 1])));
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

/** One Echo encounter: claimed, the three kings dressed, each killed, then completed. Each king's loot. */
function encounter(player) {
  player.getInventory().resetItems?.();
  player.getInventory().add(new core.Item(core.ItemIdentifiers.FREMENNIK_ECHO_ORB, 1));
  const claim = { player, boss: "dagannoth-kings", token: null };
  PM.emitCustomEvent("echo-boss:claim", claim);
  assert.ok(claim.token, "the orb's encounter is claimed");
  const kings = KINGS.map(([role, gameval]) => {
    const npc = new core.NPC(core.CacheDefinitions.getNpcId(gameval), new core.Location(2911, 4451, 0));
    const configure = { player, boss: "dagannoth-kings", role, npc, token: claim.token, configured: false };
    PM.emitCustomEvent("echo-boss:configure", configure);
    assert.ok(configure.configured);
    return [role, npc];
  });
  const loot = {};
  for (const [role, npc] of kings) {
    captured = [];
    PM.emitNpcDeath({ killer: player, damagers: [player], lastDamager: player, npc, npcId: npc.getId(), location: { x: 2911, y: 4451, z: 0 }, remains: null });
    loot[role] = captured.map((drop) => name(drop.itemId));
    captured = null;
  }
  echoDrops = [];
  PM.emitCustomEvent("echo-boss:completed", { player, boss: "dagannoth-kings", token: claim.token, npcs: kings.map(([, npc]) => npc), location: new core.Location(2911, 4451, 0) });
  PM.emitCustomEvent("echo-boss:release", { player, token: claim.token });
  loot.unique = echoDrops.map((drop) => name(drop.itemId));
  return loot;
}

function run(t, tier, kills, seed) {
  Math.random = seeded(seed);
  const player = character(t, tier);
  const results = [];
  try {
    for (let i = 0; i < kills; i++) results.push(encounter(player));
  } finally {
    Math.random = realRandom;
  }
  return results;
}

const boostedRate = (results) => {
  let piles = 0, boosted = 0;
  for (const kill of results) for (const [role] of KINGS) { piles++; if (kill[role].some((item) => BOOSTED.includes(item))) boosted++; }
  return boosted / piles;
};

test("every king the player damaged leaves one pile: bones and hide always, then its table's roll", (t) => {
  for (const kill of run(t, 4, 40, 1)) {
    for (const [role] of KINGS) {
      assert.deepEqual(kill[role].slice(0, 2), ["Dagannoth bones", "Dagannoth hide"], `${role}'s always drops lead its pile`);
    }
  }
});

test("the boosted rares: about 5x as common at relic tier 4 as with no relic, and 2x at tier 1", (t) => {
  const none = boostedRate(run(t, 0, 300, 2));
  const two = boostedRate(run(t, 1, 300, 3));
  const five = boostedRate(run(t, 4, 300, 4));
  // Unboosted the ten items are about 1 in 25 a king (Wiki rates, 1/128 each or rarer); recorded
  // Leagues V Echo kills (5x) give 1 in 4-5 a pile.
  // About 1 in 33 a king unboosted (the tables' ten rows), 2 and 5 times that boosted.
  assert.ok(none > 0.01 && none < 0.06, `no relic: ${none}`);
  assert.ok(two > 0.035 && two < 0.1, `tier 1 (2x): ${two}`);
  assert.ok(five > 0.1 && five < 0.22, `tier 4 (5x): ${five}`);
  assert.ok(none < two && two < five);
});

test("a league clue relic gives the hard clue as a scroll box; without a relic it is the clue scroll", (t) => {
  const items = (results) => results.flatMap((kill) => KINGS.flatMap(([role]) => kill[role]));
  const plain = items(run(t, 0, 200, 5));
  const boxed = items(run(t, 1, 200, 6));
  assert.ok(plain.includes("Clue scroll (hard)") && !plain.includes("Scroll box (hard)"));
  assert.ok(boxed.includes("Scroll box (hard)") && !boxed.includes("Clue scroll (hard)"));
});

test("the Echo unique: V's helm, rolled once a completed encounter, never from a king's own table", (t) => {
  const results = run(t, 4, 50, 7);
  const helms = results.filter((kill) => kill.unique.includes("V's helm")).length;
  assert.ok(helms >= 1, "guaranteed by the 50th kill");
  assert.ok(helms <= 8, `about 1 in 25 (1 in 12.5 before the first): ${helms} in 50`);
  for (const kill of results) for (const [role] of KINGS) assert.equal(kill[role].includes("V's helm"), false);
});
