// Run after `yarn build`: node --test tests/echo-kalphite-queen-drops.test.cjs
// ECHO_KQ_DROP_SIM=<kills> prints a long simulation's per-item rates per relic tier.
//
// The Echo Kalphite Queen's loot through the real kill path: every plugin loaded, a real Demonic Pacts
// character entering through the encounter's own start, the Queen molted into her airborne form and
// re-dressed as the encounter does, the kill the engine's NPC death event (NpcDrops, the league hooks
// and the encounter's completion all answer it). Seeded, so the counts are the same every run.
// Wiki: Kalphite Queen (Echo) - the regular Kalphite Queen's drops plus a roll for the drygore
// blowpipe (1/20, guaranteed on the 40th kill); Kalphite Queen - one item from the consumables table
// and one from the main table every kill; Demonic Pacts League - Boosted drops (2x from relic tier 1,
// 5x from tier 4) for the Queen's dragon chainbody, dragon 2h sword, dragon pickaxe and Kq head.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const Echo = require("../plugins/bosses/kalphitequeen/Echo.KalphiteQueen");
const Encounter = require("../plugins/bosses/kalphitequeen/Encounter.KalphiteQueen");

/** The consumables table (Wiki: always one of them, 1/9 each). */
const CONSUMABLES = ["Monkfish", "Shark", "Dark crab", "Saradomin brew(4)", "Prayer potion(4)", "Super restore(4)", "Super combat potion(2)", "Ranging potion(3)", "Superantipoison(2)"];
/** The boosted tertiaries and their Wiki rates. */
const BOOSTED = { "Dragon chainbody": 128, "Dragon 2h sword": 256, "Dragon pickaxe": 400 };
const realRandom = Math.random;
let core;
let captured = null;
let echoDrops = [];
let placed = [];
const completions = [];
let next = 9900;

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
  const api = PM.createApi("EchoQueenDropsTest");
  // The loot as it would land, after every plugin's say; not placed, so nothing piles up.
  api.onCustomEvent("npc-drops:generated", (event) => {
    if (!captured) return;
    captured.push(...event.drops.map((drop) => ({ ...drop })));
    event.handled = true;
  });
  api.onCustomEvent("npc-drops:roll", (event) => { if (event.echo) echoDrops.push(...event.drops); });
  // Where the Echo's unique is put (the encounter's completion, not the death's drop table).
  api.onCustomEvent("echo-boss:completed", (event) => { for (const listener of completions) listener(event); });
  api.onCustomEvent("npc-drops:place", (event) => { placed.push(event); event.handled = true; });
});
after(() => { Math.random = realRandom; PM.emitServerShutdown({}); });

const name = (id) => core.ItemDefinition.forId(id)?.getName?.() ?? String(id);

/** A Demonic Pacts character with `tier` relic tiers chosen, beside the Queen's tunnel. */
function character(t, tier) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`echoqueen${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3508, 9497, 2));
  player.setProfile("league");
  player.setAttribute("league:type", 6);
  if (tier > 0) player.setAttribute("league:relics", Object.fromEntries(Array.from({ length: tier }, (_, index) => [index, 1])));
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

/** One Echo: the encounter's own start, the molt's re-dressing, the airborne Queen's death. Answers the item names. */
function encounter(player) {
  player.getInventory().resetItems?.();
  player.getInventory().add(new core.Item(core.ItemIdentifiers.DESERT_ECHO_ORB, 1));
  PM.emitCustomEvent("echo-boss:start", { player, boss: "kalphite-queen", handled: false });
  const session = Echo._test.sessions.get(player);
  assert.ok(session, "the orb's encounter starts");
  const npc = session.npc;
  npc.setNpcTransformationId(core.NpcIdentifiers.KALPHITE_QUEEN_3);
  assert.ok(Encounter.configureEcho(npc, "air"), "her airborne form is dressed");
  captured = [];
  echoDrops = [];
  PM.emitNpcDeath({ killer: player, damagers: [player], lastDamager: player, npc, npcId: npc.getId(), location: { x: 3476, y: 9498, z: 0 }, remains: null });
  const loot = captured.map((drop) => name(drop.itemId ?? drop.id));
  captured = null;
  Echo._test.end(session);
  return { loot, unique: echoDrops.map((drop) => name(drop.itemId)) };
}

function simulate(t, tier, kills, seed) {
  Math.random = seeded(seed);
  const player = character(t, tier);
  const seen = new Map();
  const piles = new Map();
  let blowpipes = 0;
  let firstBlowpipe = null;
  try {
    for (let kill = 1; kill <= kills; kill++) {
      const { loot, unique } = encounter(player);
      const distinct = new Set(loot);
      for (const item of distinct) seen.set(item, (seen.get(item) ?? 0) + 1);
      piles.set(distinct.size, (piles.get(distinct.size) ?? 0) + 1);
      if (unique.some((item) => /^Drygore blowpipe/.test(item))) { blowpipes += 1; firstBlowpipe ??= kill; }
    }
  } finally {
    Math.random = realRandom;
  }
  return { kills, seen, piles, blowpipes, firstBlowpipe, rate: (item) => (seen.get(item) ?? 0) / kills };
}

test("every Echo kill drops one consumable and one roll of the Queen's main table", (t) => {
  const sim = simulate(t, 0, 400, 1);
  let consumables = 0;
  for (const item of CONSUMABLES) consumables += sim.seen.get(item) ?? 0;
  // One consumable a kill: a potion and a different fish never come together.
  assert.equal(consumables, 400, "a consumable every kill");
  for (const item of CONSUMABLES) {
    const expected = 400 / 9;
    assert.ok(Math.abs((sim.seen.get(item) ?? 0) - expected) <= 4 * Math.sqrt(expected * (8 / 9)), `${item}: ${sim.seen.get(item)}`);
  }
  // Two stacks, now and then a third with a tertiary (recorded: 36 of 40 two, 4 three).
  const two = sim.piles.get(2) ?? 0;
  assert.ok(two / 400 > 0.8, `two-stack piles ${two} of 400`);
  for (const [size] of sim.piles) assert.ok(size >= 2 && size <= 4, `pile of ${size}`);
});

test("the boosted tertiaries follow the Wiki's rates, 2x at relic tier 1 and 5x at tier 4", (t) => {
  for (const [tier, multiplier] of [[0, 1], [1, 2], [4, 5]]) {
    const sim = simulate(t, tier, 4000, 10 + tier);
    let got = 0;
    let p = 0;
    for (const [item, outOf] of Object.entries(BOOSTED)) {
      got += sim.seen.get(item) ?? 0;
      p += Math.min(1, multiplier / outOf);
    }
    const expected = p * sim.kills;
    assert.ok(Math.abs(got - expected) <= 4 * Math.sqrt(expected) + 2, `tier ${tier}: ${got} in ${sim.kills}, expected ${expected.toFixed(1)}`);
  }
});

test("the drygore blowpipe comes at 1/20 a kill, and on the 40th kill at the latest (Wiki; recorded on the 40th)", (t) => {
  const sim = simulate(t, 0, 2000, 99);
  const expected = 2000 / 20;
  assert.ok(Math.abs(sim.blowpipes - expected) <= 4 * Math.sqrt(expected), `${sim.blowpipes} in 2000`);
  Math.random = () => 0.999;
  try {
    const player = character(t, 0);
    let first = null;
    let where = null;
    for (let kill = 1; kill <= 40 && first === null; kill++) {
      placed = [];
      const session = { npc: null };
      const done = (event) => { session.npc = event.npcs?.[0]; session.sw = session.npc?.getLocation(); };
      completions.push(done);
      const { unique } = encounter(player);
      completions.pop();
      if (unique.some((item) => /^Drygore blowpipe/.test(item))) {
        first = kill;
        where = { placed: placed.find((event) => event.drops.some((drop) => /^Drygore blowpipe/.test(name(drop.itemId)))), sw: session.sw };
      }
    }
    assert.equal(first, 40);
    // Recorded: the blowpipe lands with the rest of her loot, on her middle tile.
    const at = where.placed.location;
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], [where.sw.getX() + 2, where.sw.getY() + 2, where.sw.getZ()]);
  } finally {
    Math.random = realRandom;
  }
});

if (process.env.ECHO_KQ_DROP_SIM) {
  test("long simulation (ECHO_KQ_DROP_SIM)", (t) => {
    const kills = Number(process.env.ECHO_KQ_DROP_SIM);
    for (const tier of [0, 1, 4]) {
      const sim = simulate(t, tier, kills, 1000 + tier);
      const rows = [...sim.seen.entries()].sort((a, b) => b[1] - a[1]).map(([item, n]) => `${item}=${(n / kills).toFixed(5)}`);
      console.log(`SIM tier ${tier} kills ${kills} blowpipes ${sim.blowpipes} piles ${JSON.stringify([...sim.piles.entries()].sort())}`);
      console.log(`SIM tier ${tier} ${rows.join(" | ")}`);
    }
  });
}

test("her loot lands on her middle tile, as recorded for both the Echo and the normal Queen", (t) => {
  const player = character(t, 0);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.DESERT_ECHO_ORB, 1));
  PM.emitCustomEvent("echo-boss:start", { player, boss: "kalphite-queen", handled: false });
  const session = Echo._test.sessions.get(player);
  try {
    const npc = session.npc;
    const at = npc.getLocation();
    const where = { player, npc, npcId: npc.getId(), location: at, public: false };
    PM.emitCustomEvent("npc-drops:location", where);
    assert.deepEqual([where.location.getX(), where.location.getY(), where.location.getZ()], [at.getX() + 2, at.getY() + 2, at.getZ()]);
  } finally {
    Echo._test.end(session);
  }
});

test("the Echo's chamber has its six larvae and two guardians where the world spawns them, whether or not the public ones are alive", (t) => {
  const { NpcSpawnDefinition } = core;
  // The world's spawn rows, without spawning the public NPCs: no public chamber NPC is alive.
  const loader = new core.NpcSpawnDefinitionLoader();
  loader.applyToWorld = () => 0;
  loader.load();
  const larva = core.CacheDefinitions.getNpcId("kalphite_larva"), guardian = core.CacheDefinitions.getNpcId("kalphite_lord_chamber");
  const inChamber = (at) => at.getZ() === 0 && at.getX() >= 3456 && at.getX() <= 3519 && at.getY() >= 9472 && at.getY() <= 9535;
  const spawns = NpcSpawnDefinition.all().filter((spawn) => [larva, guardian].includes(spawn.getId()) && inChamber(spawn.getPosition()));
  assert.deepEqual([spawns.filter((s) => s.getId() === larva).length, spawns.filter((s) => s.getId() === guardian).length], [6, 2]);
  const player = character(t, 0);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.DESERT_ECHO_ORB, 1));
  PM.emitCustomEvent("echo-boss:start", { player, boss: "kalphite-queen", handled: false });
  const session = Echo._test.sessions.get(player);
  try {
    const room = [...session.area.entities].filter((entity) => entity !== session.npc && entity.isNpc?.());
    const tiles = (id) => room.filter((npc) => npc.getId() === id).map((npc) => `${npc.getLocation().getX()},${npc.getLocation().getY()}`).sort();
    const spawned = (id) => spawns.filter((spawn) => spawn.getId() === id).map((spawn) => `${spawn.getPosition().getX()},${spawn.getPosition().getY()}`).sort();
    assert.deepEqual(tiles(larva), spawned(larva));
    assert.deepEqual(tiles(guardian), spawned(guardian));
    assert.ok(room.every((npc) => npc.getPrivateArea?.() === session.area), "each one in the Echo's own chamber");
  } finally {
    Echo._test.end(session);
  }
});
