// From server/: node --test tests/echo-grotesque-guardians-drops.test.cjs (after yarn build).
// ECHO_GG_DROP_SIM=<kills> prints a long simulation's per-item rates instead of the default seeded run.
//
// The Leagues VI Echo Grotesque Guardians' loot through its real reward path (Roof.completeEcho:
// the Guardians' table through NpcDrops' roller, then EchoBosses' Echo equipment roll), for a Leagues
// VI character with no relic, a tier-1 relic (boosted drops 2x) and a tier-4 relic (5x), against the
// Wiki (Grotesque Guardians#Drops; Demonic Pacts League/Boosted drops; Grotesque Guardians (Echo):
// the Lithic sceptre at 1/25, guaranteed by the 50th kill).
const assert = require("node:assert/strict");
const path = require("path");
const { test, before, after } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameConstants } = require("../dist/game/GameConstants");
const { Location } = require("../dist/game/model/Location");
const NpcDrops = require("../plugins/npcs/NpcDrops.plugin");

let core, Common, Kills, Roof, Sessions, Loot;
const hooks = {};
const custom = {};
const placed = [];
const realRandom = Math.random;

/** A seeded generator (mulberry32), so the default run is the same every time. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  GameConstants.setWorldProfile("league");
  const lists = {};
  const on = (name) => (handler) => {
    (lists[name] ??= []).push(handler);
    hooks[name] = (event) => { for (const attached of lists[name]) attached(event); };
  };
  const emit = (name, payload) => { for (const handler of custom[name] ?? []) handler(payload); };
  const api = new Proxy({
    core: { ...core, TaskManager: { submit() {} } },
    persistAttribute() {},
    getPluginConfig: (key, fallback) => (key === "league:type" ? 6 : fallback),
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    registerCommand() {},
    registerRunEnergyDrainModifier() {},
    onInterfaceActionButton() {},
    onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)),
    emitCustomEvent: emit,
    log() {},
  }, { get: (target, key) => (key in target ? target[key] : on(String(key))) });
  require("../plugins/modes/Base.LeagueMode").register(api);
  require("../plugins/modes/Points.LeagueMode").register(api);
  require("../plugins/modes/Relics.LeagueMode").register(api);
  NpcDrops.register({
    core, getPluginConfig: (key, fallback) => fallback, getItemOnGroundManager: () => new Proxy({}, { get: () => () => {} }),
    onCustomEvent: api.onCustomEvent, emitCustomEvent: emit, onNpcDeath() {}, registerCommand() {}, log() {},
  });
  NpcDrops._test.loadDrops();
  Common = require("../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians");
  Common.init(api);
  Kills = require("../plugins/bosses/grotesqueguardians/Kills.GrotesqueGuardians");
  Kills.attach(api);
  Roof = require("../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians");
  require("../plugins/modes/echobosses/Actors.EchoBosses").attach(api);
  Sessions = require("../plugins/modes/echobosses/Sessions.EchoBosses");
  Sessions.attach(api);
  Loot = require("../plugins/modes/echobosses/Loot.EchoBosses");
  Loot.attach(api);
  require("../plugins/modes/echobosses/Progress.EchoBosses").attach(api);
  api.onCustomEvent("npc-drops:place", (event) => placed.push(...event.drops.map((drop) => ({ ...drop }))));
});

after(() => { Math.random = realRandom; });

/** A Leagues VI character with relics chosen up to `tier`, carrying the Morytania echo orb. */
function character(name, tier) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile("league");
  player.setLocation(new Location(1697, 4567, 0));
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  player.isRegistered = () => true;
  player.setAttribute("league:type", 6);
  const picks = {};
  for (let index = 0; index < tier; index++) picks[index] = 1;
  player.setAttribute("league:relics", picks);
  hooks.onPlayerLogin?.({ player, username: name, isNewAccount: false, profile: "league" });
  player.getInventory().add(new core.Item(core.ItemIdentifiers.MORYTANIA_ECHO_ORB, 1));
  return player;
}

/** One Echo kill through the encounter's own completion; answers the items placed, as [name, amount]. */
function echoKill(player) {
  const claim = { player, boss: "grotesque-guardians", token: null };
  Sessions.claim(claim);
  assert.ok(claim.token, "the encounter is claimed");
  const dusk = core.NPC.create(Common.echoIds.npcs.dusk, new Location(1694, 4572, 0));
  const configure = { player, boss: "grotesque-guardians", role: "dusk", npc: dusk, token: claim.token, configured: false };
  Sessions.configure(configure);
  assert.ok(configure.configured);
  const fight = { downCycle: 0, stop() {} };
  const roof = { player, echo: { token: claim.token }, dusk, fight, guardians: () => [dusk], clearGuardians() {} };
  placed.length = 0;
  Roof.Roof.prototype.completeEcho.call(roof, fight);
  return placed.map((drop) => [name(drop.itemId ?? drop.id), drop.amount ?? 1]);
}

const names = new Map();
function name(id) {
  if (!names.has(id)) names.set(id, core.CacheDefinitions.getObjNames().get(id) ?? String(id));
  return names.get(id);
}

/** Per-kill rate of each item (a kill counts once whatever its stack). */
function simulate(kills, tier, seed) {
  Math.random = seeded(seed);
  const player = character(`echo-sim-${tier}-${seed}`, tier);
  const seen = new Map();
  const piles = new Map();
  try {
    for (let i = 0; i < kills; i++) {
      const items = echoKill(player);
      const distinct = new Set(items.map(([item]) => item.replace(/^cert_/, "")));
      for (const item of distinct) seen.set(item, (seen.get(item) ?? 0) + 1);
      piles.set(distinct.size, (piles.get(distinct.size) ?? 0) + 1);
    }
  } finally {
    Math.random = realRandom;
  }
  return { kills, rate: (item) => (seen.get(item) ?? 0) / kills, seen, piles };
}

/** The granite uniques by the table's names; a Leagues VI character's black tourmaline core comes as guardian boots (combo drops). */
const UNIQUES = { "Granite gloves": "granite_gloves", "Granite ring": "granite_ring", "Granite hammer": "granite_hammer", "Black tourmaline core": "guardian_boots" };
/** The Wiki's per-kill chance of a unique: two rolls on the table, each at its listed rate times the boost. */
function wikiPerKill(tableName, multiplier) {
  const entry = Common.data.drops.entries.find((row) => row.name === tableName);
  const perRoll = Math.min(1, (entry.weight * multiplier) / entry.out_of);
  return 1 - (1 - perRoll) ** Common.data.drops.rolls;
}

test("every Echo kill drops granite dust and two rolls of the Guardians' table on Dusk's middle tile", () => {
  const sim = simulate(400, 0, 1);
  assert.equal(sim.rate("granite_dust"), 1, "granite dust on every kill (Wiki: Always)");
  // Two rolls of one or more stacks each (four mushroom potatoes are one), and now and then a tertiary or the Echo's unique.
  for (const [size] of sim.piles) assert.ok(size >= 2 && size <= 7, `pile of ${size}`);
  const common = Math.max(...sim.piles.values());
  assert.equal(sim.piles.get(3), common, 'most piles are the dust and two rolled stacks (recorded: 201 of 251)');
});

test("the granite uniques follow the Wiki's rates, boosted 2x at relic tier 1 and 5x at tier 4 (Leagues VI boosted drops)", () => {
  for (const [tier, multiplier] of [[0, 1], [1, 2], [4, 5]]) {
    const sim = simulate(3000, tier, 7 + tier);
    for (const [tableName, item] of Object.entries(UNIQUES)) {
      const p = wikiPerKill(tableName, multiplier);
      const expected = p * sim.kills;
      const sd = Math.sqrt(sim.kills * p * (1 - p));
      const got = sim.seen.get(item) ?? 0;
      assert.ok(Math.abs(got - expected) <= 4 * sd + 2, `tier ${tier} ${item}: ${got} in ${sim.kills}, expected ${expected.toFixed(1)}`);
    }
    // All four together tell the tiers apart: 1x, 2x and 5x sit many deviations from each other.
    const p = Object.keys(UNIQUES).reduce((sum, tableName) => sum + wikiPerKill(tableName, multiplier), 0);
    const got = Object.values(UNIQUES).reduce((sum, item) => sum + (sim.seen.get(item) ?? 0), 0);
    const expected = p * sim.kills;
    assert.ok(Math.abs(got - expected) <= 3 * Math.sqrt(expected), `tier ${tier}: ${got} uniques in ${sim.kills}, expected ${expected.toFixed(1)}`);
  }
});

test("the Lithic sceptre comes at 1/25 a kill, and by the 50th kill at the latest (Wiki)", () => {
  const sim = simulate(2500, 0, 99);
  const sceptre = name(require("../data/definitions/npc-encounter-variants.json").bosses["grotesque-guardians"].unique_table.entries[0].item_id);
  assert.equal(sceptre, "lithic_sceptre_uncharged", "live drops it uncharged (237/01150 t6852; osrsreboxed-db#220)");
  const got = sim.seen.get(sceptre) ?? 0;
  const expected = 2500 / 25;
  assert.ok(Math.abs(got - expected) <= 4 * Math.sqrt(expected), `${got} in 2500`);
  // A character who rolls nothing is given it on the 50th.
  Math.random = () => 0.999;
  try {
    const player = character("echo-sim-guarantee", 0);
    let first = null;
    for (let kill = 1; kill <= 50 && first === null; kill++) if (echoKill(player).some(([item]) => item.startsWith("lithic_sceptre"))) first = kill;
    assert.notEqual(first, null);
    assert.equal(first, 50, 'given on the 50th');
  } finally {
    Math.random = realRandom;
  }
});

if (process.env.ECHO_GG_DROP_SIM) {
  test("long simulation (ECHO_GG_DROP_SIM)", () => {
    const kills = Number(process.env.ECHO_GG_DROP_SIM);
    for (const tier of [0, 1, 4]) {
      const sim = simulate(kills, tier, 1000 + tier);
      const rows = [...sim.seen.entries()].sort((a, b) => b[1] - a[1]).map(([item, n]) => `${item}=${(n / kills).toFixed(4)}`);
      console.log(`SIM tier ${tier} kills ${kills} piles ${JSON.stringify([...sim.piles.entries()].sort())}`);
      console.log(`SIM tier ${tier} ${rows.join(" ")}`);
    }
  });
}
