// From server/: node --test tests/echo-corrupted-hunllef-drops.test.cjs (after yarn build).
// ECHO_CH_DROP_SIM=<kills> prints a long simulation's per-kill rates instead of the default seeded run.
//
// The Leagues VI Echo Corrupted Hunllef's loot through its real reward path: the completion
// (EchoBosses Sessions.completed, which rolls the Echo equipment and queues it with the run's
// reward), then the lobby chest (Rewards.openChest: 7-12 crystal shards, three rolls on the
// corrupted table and the tertiaries). For a Leagues VI character with no relic, a tier-1 relic
// (boosted drops 2x) and a tier-4 relic (5x), against the Wiki (Reward Chest (The Gauntlet);
// Demonic Pacts League/Boosted drops; Corrupted Hunllef (Echo): the Crystal blessing at 1/15,
// guaranteed by the 30th kill).
const assert = require("node:assert/strict");
const submitted = [];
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

let core, Shared, Rewards, Sessions;
const hooks = {};
const custom = {};
const realRandom = Math.random;
let rolled = null;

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
  const emit = (name, payload) => {
    if (name === "npc-drops:roll" && rolled) rolled.push(...payload.drops.map((drop) => ({ ...drop })));
    for (const handler of custom[name] ?? []) handler(payload);
  };
  const api = new Proxy({
    core: { ...core, TaskManager: { submit(task) { submitted.push(task); } } },
    persistAttribute() {},
    getPluginConfig: (key, fallback) => (key === "league:type" ? 6 : fallback),
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    getItemOnGroundManager: () => ({ registerLocation() {} }),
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
  Shared = require("../plugins/minigames/gauntlet/Shared.Gauntlet");
  Shared.bind(api);
  Rewards = require("../plugins/minigames/gauntlet/Rewards.Gauntlet");
  require("../plugins/modes/echobosses/Actors.EchoBosses").attach(api);
  Sessions = require("../plugins/modes/echobosses/Sessions.EchoBosses");
  Sessions.attach(api);
  require("../plugins/modes/echobosses/Loot.EchoBosses").attach(api);
  require("../plugins/modes/echobosses/Progress.EchoBosses").attach(api);
});

after(() => { Math.random = realRandom; });

/** A Leagues VI character with relics chosen up to `tier`, carrying the Tirannwn echo orb. */
function character(name, tier) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile("league");
  player.setLocation(new Location(3032, 6127, 1));
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  player.isRegistered = () => true;
  player.setAttribute("league:type", 6);
  const picks = {};
  for (let index = 0; index < tier; index++) picks[index] = 1;
  player.setAttribute("league:relics", picks);
  hooks.onPlayerLogin?.({ player, username: name, isNewAccount: false, profile: "league" });
  return player;
}

/** One Echo kill through the completion and the chest; answers the chest's items as [name, amount]. */
function echoKill(player) {
  const inventory = player.getInventory();
  inventory.resetItems();
  inventory.add(new core.Item(core.ItemIdentifiers.TIRANNWN_ECHO_ORB, 1));
  // Live's players already hold the Gauntlet cape from their first Corrupted completion.
  player.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(Rewards.ID.GAUNTLET_CAPE, 1));
  const claim = { player, boss: "corrupted-hunllef", token: null };
  Sessions.claim(claim);
  assert.ok(claim.token, "the encounter is claimed");
  const npc = core.NPC.create(core.CacheDefinitions.getNpcId("crystal_hunllef_melee_hm"), new Location(11702, 11622, 1));
  const configure = { player, boss: "corrupted-hunllef", role: "boss", npc, token: claim.token, configured: false };
  Sessions.configure(configure);
  assert.ok(configure.configured);
  let queued = false;
  Sessions.completed({ player, boss: "corrupted-hunllef", token: claim.token, npcs: [npc],
    queueReward: (drops) => { Rewards.setReward(player, "corrupted", "completed", drops); queued = true; } });
  Sessions.release({ player, token: claim.token });
  assert.ok(queued, "the reward waits in the chest");
  inventory.resetItems();
  rolled = [];
  const from = submitted.length;
  Rewards.openChest(player);
  // The chest's loot comes a tick after the open (its delivery task).
  for (const task of submitted.splice(from)) task.execute();
  const items = rolled.map((drop) => [name(drop.id ?? drop.itemId), drop.amount ?? 1]);
  rolled = null;
  return items;
}

const names = new Map();
function name(id) {
  if (!names.has(id)) names.set(id, core.CacheDefinitions.getObjNames().get(id) ?? String(id));
  return names.get(id);
}

const TERTIARY = {
  clue: "trail_elite_emote_exp1", weapon: "crystal_seed_old", armour: "prif_armour_seed",
  enhanced: "prif_weapon_seed_enhanced", pet: "gauntletpet",
};
const BLESSING_ID = require("../data/definitions/npc-encounter-variants.json").bosses["corrupted-hunllef"].unique_table.entries[0].item_id;

/** Per-kill counts of each item and of the main table's piles. */
function simulate(kills, tier, seed) {
  Math.random = seeded(seed);
  const player = character(`echo-ch-sim-${tier}-${seed}`, tier);
  const seen = new Map(), piles = new Map(), main = new Map();
  let shards = [Infinity, -Infinity];
  try {
    for (let i = 0; i < kills; i++) {
      const items = echoKill(player);
      for (const item of new Set(items.map(([item]) => item))) seen.set(item, (seen.get(item) ?? 0) + 1);
      const shard = items.filter(([item]) => item === "prif_crystal_shard");
      assert.equal(shard.length, 1, "one pile of shards");
      shards = [Math.min(shards[0], shard[0][1]), Math.max(shards[1], shard[0][1])];
      const rolls = items.filter(([item]) => item !== "prif_crystal_shard" && !Object.values(TERTIARY).includes(item) && item !== name(BLESSING_ID));
      piles.set(rolls.length, (piles.get(rolls.length) ?? 0) + 1);
      for (const [item] of rolls) main.set(item, (main.get(item) ?? 0) + 1);
    }
  } finally {
    Math.random = realRandom;
  }
  return { kills, seen, piles, main, shards, count: (item) => seen.get(item) ?? 0 };
}

const within = (got, kills, p, sigmas = 4) => Math.abs(got - kills * p) <= sigmas * Math.sqrt(kills * p * (1 - p)) + 2;

test("every Echo kill gives 7-12 crystal shards and exactly three rolls of the corrupted table (recorded: 111 of 111)", () => {
  const sim = simulate(600, 0, 1);
  assert.deepEqual([...sim.piles.keys()], [3], "three main-table piles every kill");
  assert.deepEqual(sim.shards, [7, 12]);
  // The table's 24 rows: 23 at 2/48 (each about 4.2% of the piles), the dragon halberd at 1/48, coins at 3/48.
  const total = 3 * sim.kills;
  for (const [item, piles] of sim.main) {
    const p = item === "dragon_halberd" ? 1 / 48 : item === "coins" ? 3 / 48 : 2 / 48;
    assert.ok(within(piles, total, p), `${item}: ${piles} of ${total}`);
  }
});

test("the crystal seeds follow the Wiki's rates, boosted 2x at relic tier 1 and 5x at tier 4; the clue and pet are not boosted", () => {
  for (const [tier, multiplier] of [[0, 1], [1, 2], [4, 5]]) {
    const sim = simulate(3000, tier, 7 + tier);
    for (const [key, outOf, boosted] of [["weapon", 50, true], ["armour", 50, true], ["enhanced", 400, true], ["clue", 20, false], ["pet", 800, false]]) {
      const p = Math.min(1, (boosted ? multiplier : 1) / outOf);
      assert.ok(within(sim.count(TERTIARY[key]), sim.kills, p), `tier ${tier} ${key}: ${sim.count(TERTIARY[key])} in ${sim.kills}, expected ${(p * sim.kills).toFixed(1)}`);
    }
  }
});

test("the Crystal blessing comes at 1/15 a kill whatever the relics, and by the 30th kill at the latest (Wiki)", () => {
  const blessing = name(BLESSING_ID);
  for (const tier of [0, 4]) {
    const sim = simulate(1500, tier, 99 + tier);
    assert.ok(within(sim.count(blessing), sim.kills, 1 / 15), `tier ${tier}: ${sim.count(blessing)} in 1500`);
  }
  Math.random = () => 0.999;
  try {
    const player = character("echo-ch-guarantee", 0);
    let first = null;
    for (let kill = 1; kill <= 30 && first === null; kill++) if (echoKill(player).some(([item]) => item === blessing)) first = kill;
    assert.equal(first, 30, "given on the 30th");
  } finally {
    Math.random = realRandom;
  }
});

if (process.env.ECHO_CH_DROP_SIM) {
  test("long simulation (ECHO_CH_DROP_SIM)", () => {
    const kills = Number(process.env.ECHO_CH_DROP_SIM);
    for (const tier of [0, 1, 4]) {
      const sim = simulate(kills, tier, 1000 + tier);
      const rows = [...sim.seen.entries()].sort((a, b) => b[1] - a[1]).map(([item, n]) => `${item}=${(n / kills).toFixed(4)}`);
      console.log(`SIM tier ${tier} kills ${kills} piles ${JSON.stringify([...sim.piles.entries()])} shards ${sim.shards}`);
      console.log(`SIM tier ${tier} ${rows.join(" ")}`);
    }
  });
}
