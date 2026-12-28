// Run after `yarn build`: node --test tests/echo-cerberus-drops.test.cjs
// ECHO_CERBERUS_DROP_SIM=<kills> prints a long simulation's per-item rates per relic tier.
//
// The Echo Cerberus' loot through the real kill path: every plugin loaded, a real Demonic Pacts
// character let in through the encounter's own start at the north winch, the kill the engine's NPC
// death event (NpcDrops, the league hooks and the encounter's completion all answer it). Seeded, so
// the counts are the same every run.
// Wiki: Cerberus (Echo) - "rolls the same drops as regular Cerberus, in addition to a roll for her
// unique echo item": the Fang of the hound, 1/25, always by the 50th kill. Cerberus - Infernal ashes
// always, the unique table 1/130 (each crystal and the smouldering stone 1/520). Demonic Pacts League -
// Boosted drops (2x from relic tier 1, 5x from tier 4) for Cerberus' crystals and smouldering stone.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const Echo = require("../plugins/bosses/cerberus/Echo.Cerberus");

// This league gives the eternal crystal as the boots it makes (league-combo-drops.json).
const UNIQUES = ["Primordial crystal", "Pegasian crystal", "Eternal boots", "Smouldering stone"];
const realRandom = Math.random;
let core;
let captured = null;
let echoDrops = [];
let placed = [];
let next = 9700;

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

/** The world outside the simulations is seeded too: its tasks run during them and draw from the same numbers. */
const worldRandom = seeded(7);

before(async () => {
  Math.random = worldRandom;
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
  const api = PM.createApi("EchoCerberusDropsTest");
  // The loot as it would land, after every plugin's say; not placed, so nothing piles up.
  api.onCustomEvent("npc-drops:generated", (event) => {
    if (!captured) return;
    captured.push(...event.drops.map((drop) => ({ ...drop })));
    event.handled = true;
  });
  api.onCustomEvent("npc-drops:roll", (event) => { if (event.echo) echoDrops.push(...event.drops); });
  api.onCustomEvent("npc-drops:place", (event) => { placed.push(event); event.handled = true; });
});
after(() => { Math.random = realRandom; PM.emitServerShutdown({}); });

const name = (id) => core.ItemDefinition.forId(id)?.getName?.() ?? String(id);

/** A Demonic Pacts character with 91 Slayer and `tier` relic tiers chosen, by the north winch. */
function character(t, tier) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`echocerb${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setProfile("league");
  player.setAttribute("league:type", 6);
  // Cerberus's Lair is an Asgarnia square since #8134, so the Varlamore-only default would lock the arena.
  player.setAttribute("league:areas", [require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks").areaAt(6, 1309, 1269)]);
  player.getSkillManager().setMaxLevels(core.Skill.SLAYER, 91, false);
  if (tier > 0) player.setAttribute("league:relics", Object.fromEntries(Array.from({ length: tier }, (_, index) => [index, 1])));
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

/** One Echo: the encounter's own start and the winch's passage, then her death. Answers the item names. */
function encounter(player) {
  player.setLocation(new core.Location(1309, 1269, 0));
  player.getInventory().resetItems?.();
  player.getInventory().add(new core.Item(core.ItemIdentifiers.ASGARNIA_ECHO_ORB, 1));
  PM.emitCustomEvent("echo-boss:start", { player, boss: "cerberus", handled: false });
  for (let i = 0; i < 3 && !Echo._test.sessions.has(player); i++) core.TaskManager.process();
  const session = Echo._test.sessions.get(player);
  assert.ok(session, "the orb's encounter starts");
  // The box again, a click that closes it, and she appears the tick after.
  core.TaskManager.process();
  player.getDialogueManager().reset();
  require("../dist/game/model/areas/AreaManager").AreaManager.process(player);
  core.TaskManager.process();
  const npc = session.arena.cerberus;
  assert.ok(npc, "she appears");
  captured = [];
  echoDrops = [];
  placed = [];
  PM.emitNpcDeath({ killer: player, damagers: [player], lastDamager: player, npc, npcId: npc.getId(), location: { x: 1302, y: 1312, z: 0 }, remains: null });
  const loot = captured.map((drop) => name(drop.itemId ?? drop.id));
  captured = null;
  Echo._test.release(session);
  return { loot, unique: echoDrops.map((drop) => name(drop.itemId)), placed };
}

function simulate(t, tier, kills, seed) {
  Math.random = seeded(seed);
  const player = character(t, tier);
  const seen = new Map();
  const piles = new Map();
  let fangs = 0;
  let firstFang = null;
  try {
    for (let kill = 1; kill <= kills; kill++) {
      const { loot, unique } = encounter(player);
      const distinct = new Set(loot);
      for (const item of distinct) seen.set(item, (seen.get(item) ?? 0) + 1);
      piles.set(distinct.size, (piles.get(distinct.size) ?? 0) + 1);
      if (unique.some((item) => /^Fang of the hound/.test(item))) { fangs += 1; firstFang ??= kill; }
    }
  } finally {
    Math.random = worldRandom;
  }
  return { kills, seen, piles, fangs, firstFang };
}

test("every Echo kill drops Infernal ashes and one roll of Cerberus' table, as all five recorded piles", (t) => {
  const sim = simulate(t, 0, 300, 1);
  assert.equal(sim.seen.get("Infernal ashes"), 300);
  // Recorded: four piles of two, one of three (an ensouled hellhound head, 1/15).
  const two = sim.piles.get(2) ?? 0;
  assert.ok(two / 300 > 0.8, `two-item piles ${two} of 300`);
  // One alone when the rare drop table gives nothing (Wiki: 1/238.83).
  for (const [size] of sim.piles) assert.ok(size >= 1 && size <= 4, `pile of ${size}`);
  for (const item of ["Rune pickaxe", "Rune axe", "Blood rune", "Dragon bones", "Battlestaff", "Ensouled hellhound head"]) {
    assert.ok(sim.seen.get(item) > 0, `${item}, recorded, comes from the table`);
  }
});

test("her uniques follow the Wiki's 1/130, 2x at relic tier 1 and 5x at tier 4 (Boosted drops)", (t) => {
  for (const [tier, multiplier] of [[0, 1], [1, 2], [4, 5]]) {
    const sim = simulate(t, tier, 3000, 10 + tier);
    const got = UNIQUES.reduce((sum, item) => sum + (sim.seen.get(item) ?? 0), 0);
    const expected = sim.kills * Math.min(1, (4 * multiplier) / 520);
    assert.ok(Math.abs(got - expected) <= 4 * Math.sqrt(expected) + 2, `tier ${tier}: ${got} in ${sim.kills}, expected ${expected.toFixed(1)}`);
  }
});

test("the Fang of the hound comes at 1/25 a kill, by the 50th at the latest, on her middle tile with the rest", (t) => {
  const sim = simulate(t, 0, 1500, 99);
  const expected = 1500 / 25;
  assert.ok(Math.abs(sim.fangs - expected) <= 4 * Math.sqrt(expected), `${sim.fangs} in 1500`);
  Math.random = () => 0.999;
  try {
    const player = character(t, 0);
    let first = null;
    let where = null;
    for (let kill = 1; kill <= 50 && first === null; kill++) {
      const { unique, placed: drops } = encounter(player);
      if (unique.some((item) => /^Fang of the hound/.test(item))) {
        first = kill;
        where = drops.find((event) => event.drops.some((drop) => /^Fang of the hound/.test(name(drop.itemId))));
      }
    }
    assert.equal(first, 50);
    assert.deepEqual([where.location.getX(), where.location.getY()], [1304, 1314], "her middle tile, as the recorded dogsword");
  } finally {
    Math.random = worldRandom;
  }
});

if (process.env.ECHO_CERBERUS_DROP_SIM) {
  test("long simulation (ECHO_CERBERUS_DROP_SIM)", (t) => {
    const kills = Number(process.env.ECHO_CERBERUS_DROP_SIM);
    for (const tier of [0, 1, 4]) {
      const sim = simulate(t, tier, kills, 1000 + tier);
      const rows = [...sim.seen.entries()].sort((a, b) => b[1] - a[1]).map(([item, n]) => `${item}=${(n / kills).toFixed(5)}`);
      console.log(`SIM tier ${tier} kills ${kills} fangs ${sim.fangs} piles ${JSON.stringify([...sim.piles.entries()].sort())}`);
      console.log(`SIM tier ${tier} ${rows.join(" | ")}`);
    }
  });
}
