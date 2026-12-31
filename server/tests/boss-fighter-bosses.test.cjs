// Run after `yarn build`: node --test tests/boss-fighter-bosses.test.cjs
//
// Every boss of the boss_fighter script against the bar it has to clear (docs/bot-coverage.json): the kit the default
// plan gives an expert wins at least 8 of 10 seeded fights with the real boss, in and out alive.
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { bossScenario, seededFights, teamFights } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { ANIMATION } = require("../plugins/quests/quests/IdesOfMilk.Quest");
const Cues = require("../plugins/bots/bot-scripts/boss-fighter/Cues.BotScripts");
const { inLair } = require("../plugins/bots/bot-scripts/boss-fighter/Fight.BotScripts");
const { shielded, decide } = require("../plugins/bots/bot-scripts/boss-fighter/Moons.BotScripts");
const { BOSSES, bossTable } = require("../plugins/bots/bot-scripts/BossFighter.script");

/** The serpent whole again: its fight outlives a player, and keeps count of its own parts. */
const freshHueycoatl = () => require("../plugins/bosses/hueycoatl/Fight.Hueycoatl").reset([...require("../plugins/bosses/hueycoatl/Shared.Hueycoatl").sessions][0]);

const { _test: crab } = require("../plugins/bosses/GemstoneCrab.plugin");
/** Each fight has a crab just risen at one of its mines, not one the last fight left half way through its time. */
function freshCrab({ World }) {
  if (crab.state.crab) World.getNpcs().remove(crab.state.crab);
  if (crab.state.shell) crab.removeShell();
  crab.state.burrow = null;
  crab.spawnCrab();
}

// Where the fight starts, and the NPC id of a boss that npc-spawns.json places (a lair of its own spawns its own).
const SHARK = 385;

/** No boss up, none just beaten, and nothing counted towards the next. */
function freshCaves() {
  Object.assign(require("../plugins/npcs/revenants/Maledictus.Revenants").state, { total: 0, quietUntil: 0, boss: null });
}

/** Where the revenants of the caves stand. */
const REVENANTS = require("../data/definitions/npc-spawns.json").filter(({ name, x, y }) => /^Revenant /.test(name) && x >= 3136 && x <= 3271 && y >= 10036 && y <= 10249).map(({ x, y }) => [x, y]);

/** Nobody in Nex's chamber, and none of her fight left over. */
function freshPrison() {
  const chamber = require("../plugins/bosses/nex/Chamber.Nex").state;
  chamber.fight?.end(false);
  Object.assign(chamber, { fight: null, spawnAt: null });
}

/** The dream is shared: a fight left half done would keep the next team out. */
function freshDream() {
  const { World } = require("../plugins/bosses/nightmare/Common.Nightmare").core;
  for (const player of World.getPlayers()) if (player) require("../plugins/bosses/nightmare/Dream.Nightmare").dreamOf(player)?.end();
}

const { bossFight } = require("../plugins/player-sdk/data/DataServer.PlayerSdk").DataServer;
const FIGHTS = {
  // The first of TzHaar-Ket-Rak's Challenges; all six are in boss-fighter-waves.test.cjs.
  "jaltok-jad": { at: [2544, 5111], passes: [[2545, 5110]] },
  // All 63 waves of the Fight Cave, from outside it.
  "tztok-jad": { at: [2440, 5170], maxTicks: 6500 },
  // All 12 waves of the Fortis Colosseum, with a modifier chosen before each, from its lobby.
  "sol-heredit": { at: [1809, 9507], maxTicks: 7000, passes: [[1805, 9508]] },
  // All eight delves of the Doom of Mokhaiotl and what they won, from its lobby.
  "doom-of-mokhaiotl": { at: [1311, 9556], maxTicks: 4000 },
  // All 69 waves of the Inferno and TzKal-Zuk, from outside it.
  "tzkal-zuk": { at: [2496, 5115], maxTicks: 24000 },
  vardorvis: { at: [1115, 3428], maxTicks: 1500 },
  "duke-sucellus": { at: [3039, 6430], maxTicks: 1500 },
  leviathan: { at: [2061, 6435], maxTicks: 1500 },
  "the-whisperer": { at: [2656, 6386], maxTicks: 1500 },
  // From her safe room, through the barrier and all five phases.
  nex: { at: [2906, 5203], maxTicks: 1500, team: 8, world: freshPrison },
  // From beside her sleeping body: three shields, twelve totems and three waves of sleepwalkers.
  "the-nightmare": { at: [3808, 9757, 1], boss: 9460, maxTicks: 2000, team: 5, world: freshDream },
  // From the Voice in the Chasm of Fire: his throne, three phases and the Judge twice.
  yama: { at: [1439, 10077], boss: 7668, maxTicks: 2000 },
  // Ver Sinhaza's notice board to the vault: every room of the raid.
  "theatre-of-blood": { at: [3662, 3217], maxTicks: 3500, team: 5, raid: true },
  // From the Grouping Board: the Guardian, a boss of each section, Ocellus and the chest in his vault.
  "tombs-of-amascut": { at: [3358, 9117], maxTicks: 6000, team: 5, raid: true },
  // The lobby to the reward chest under the Great Olm, by whatever rooms the raid is made of.
  "chambers-of-xeric": { at: [1246, 3560], maxTicks: 6000, team: 5, raid: true },
  "the-fractured-archive": { at: [4130, 5550], maxTicks: 5000, team: 5, raid: true },
  zalcano: { at: [3283, 6058], maxTicks: 3000, team: 4 },
  "revenant-maledictus": { at: [3130, 3631], maxTicks: 4000, world: freshCaves, passes: REVENANTS },
  hespori: { at: [1253, 3741] },
  "maggot-king": { at: [2679, 7850], maxTicks: 2500 },
  "mad-angel": { at: [2539, 2216] },
  // One round: each of the three once, and the chest.
  "moons-of-peril": { at: [1414, 9632], kills: 3, maxTicks: 1500 },
  hueycoatl: { at: [1527, 3287], maxTicks: 2000, world: freshHueycoatl },
  "kril-tsutsaroth": { at: [2925, 5333, 2], boss: 3129, team: 4 },
  "commander-zilyana": { at: [2909, 5265, 0], boss: 2205, team: 4 },
  "kree-arra": { at: [2839, 5294, 2], boss: 3162, team: 4 },
  "general-graardor": { at: [2862, 5354, 2], boss: 2215, team: 4 },
  // No one player brings it down: `team` players of the same kit.
  "corporeal-beast": { at: [2970, 4254, 2], boss: 319, team: 5 },
  "vet-ion": { at: [3222, 3785], boss: 6611 },
  venenatis: { at: [3320, 3797], boss: 6610 },
  callisto: { at: [3292, 3847], boss: 6609 },
  zulrah: { at: [2213, 3056] },
  "kalphite-queen": { at: [3508, 9493], boss: 963 },
  // Its chambers are filled when the server starts, and each fight's world is emptied after it.
  "abyssal-sire": { at: [2980, 4816], world: () => { for (const lair of require("../plugins/bosses/abyssalsire/Lair.AbyssalSire").lairs) lair.reset(); } },
  "alchemical-hydra": { at: [1354, 10259] },
  "phantom-muspah": { at: [2909, 10317] },
  "dagannoth-kings": { at: [2900, 4449], boss: 2265, lair: [2906, 4448], squad: [2266, 2267], kills: 3 },
  "the-mimic": { at: [1645, 3570] },
  "gemstone-crab": { at: [1277, 3168], maxTicks: 3000, world: freshCrab },
  cerberus: { at: [1310, 1238], passes: [[1238, 1250]] },
  araxxor: { at: [3658, 9815] },
  "royal-titans": { at: [2950, 9574] },
  "grotesque-guardians": { at: [3426, 3539, 2] },
  vorkath: { at: [2272, 4052] },
  "shellbane-gryphon": { at: [3176, 2476] },
  scurrius: { at: [3277, 9870] },
  "chaos-fanatic": { at: [2979, 3826], boss: 6619 },
  "crazy-archaeologist": { at: [2977, 3680], boss: 6618 },
  "chaos-elemental": { at: [3240, 3903], boss: 2054 },
  "king-black-dragon": { at: [3067, 10255], boss: 239 },
  scorpia: { at: [3232, 3938], boss: 6615 },
  obor: { at: [3095, 9834] },
  bryophyta: { at: [3174, 9899] },
  sarachnis: { at: [1842, 9914], boss: 8713 },
  "giant-mole": { at: [2987, 3385], boss: 5779 },
  "deranged-archaeologist": { at: [3682, 3715], boss: 7806 },
  kraken: { at: [2280, 10016], boss: 496 },
  brutus: { at: [3260, 3290] },
  "count-draynor": { at: [3115, 3356] },
  elvarg: { at: [2845, 9636] },
  amoxliatl: { at: [1602, 9631] },
  skotizo: { at: [1662, 10049] },
  "thermonuclear-smoke-devil": { at: [2379, 9452], boss: 499 },
};

test("every boss of the script has its fight here", () => {
  assert.deepEqual(Object.keys(BOSSES).sort(), Object.keys(FIGHTS).sort());
});

test("what a kit opens for its player is still open once it has logged in", async (t) => {
  const { rows: [{ setup }] } = require("../plugins/bots/plans/default/default-boss_fighter.json");
  for (const { params: { boss, skill }, setup: { varbits } } of setup.when.filter((kit) => kit.params.boss && kit.setup.varbits)) {
    const s = await bossScenario(t, { at: [3094, 3492], seed: 1, params: { boss, skill } });
    const shown = Object.fromEntries(Object.keys(varbits).map((id) => [id, s.sdk.client.read.getVarbit(/^\d+$/.test(id) ? Number(id) : s.core.CacheDefinitions.getVarbitId(id))]));
    assert.deepEqual(shown, varbits, `${boss}, ${skill}`);
    s.clear();
  }
});

test("the doors into Mor Ul Rek's inner city let a player through who has a kit for a fight behind them", async (t) => {
  for (const boss of ["tzkal-zuk", "jaltok-jad"]) for (const skill of ["learner", "average", "expert"]) {
    const s = await bossScenario(t, { at: [2474, 5140], seed: 1, params: { boss, skill } });
    const { status, result, error } = await s.run("return sdk.client.actions.walkTo(2496, 5115, 2, { z: 0 })", { maxTicks: 200 });
    assert.ok(result?.success, `${boss}, ${skill}: ${status} ${error ?? result?.message}`);
    s.clear();
  }
});

test("every kit can wear all the gear it carries", async (t) => {
  const cannot = [];
  for (const id of Object.keys(BOSSES)) for (const skill of ["learner", "average", "expert"]) {
    const s = await bossScenario(t, { at: [3094, 3492], seed: 1, params: { boss: id, skill } });
    const { read, queries } = s.sdk.client;
    for (const item of [...read.getInventory(), ...read.getEquipment()]) {
      const worn = (s.sdk.data.db.item(item.id)?.equipSlot ?? -1) >= 0;
      if (worn && !queries.canWear(read.self(), item.id)) cannot.push(`${id}, ${skill}: ${item.name}`);
    }
    s.clear();
  }
  assert.deepEqual(cannot, []);
});

for (const [id, fight] of Object.entries(FIGHTS)) {
  test(`${id}: ${fight.team ? `a team of ${fight.team} with the expert kit` : "the expert kit"} wins at least 8 of 10 seeded fights`, async (t) => {
    const { kills = 1, ...setup } = fight;
    const { won, lines } = await (fight.team ? teamFights : seededFights)(t, { ...setup, params: { boss: id, kills, party: fight.team ?? 1 } });
    assert.ok(won >= 8, `won ${won} of 10\n${lines.join("\n")}`);
  });
}

/** Runs a boss's trips from its bank until the bot has gone in a second time; the food it had packed for each. */
async function twoTrips(t, id, options) {
  const { minFood, skill = "expert" } = options;
  // The way there, the bank and the way back are what is tested: no missed cue decides it (the fights above keep theirs).
  const params = { boss: id, skill, minFood, mistakePercent: 0, party: FIGHTS[id].team ?? 1 };
  let trips = await setOut(t, id, params, options);
  // The best kit still loses a fight now and then, which says nothing about the way.
  if (trips.run.logs.some((line) => /^Died/.test(line))) trips = await setOut(t, id, params, options);
  assert.equal(trips.run.reached, true, trips.run.why);
  assert.deepEqual(trips.run.logs.map(String).filter((line) => /ran short/.test(line)), [], "the kit's bank restocks everything it packs");
  return trips.food;
}

/** How far apart a team may be as the first of it goes in: at the way in, or just through it. */
const TOGETHER_TILES = 16;
/** A team is kept above this in its lair: the way there and back is tested, and one that falls in the fight has the rest wait for it. */
const STANDS_AT = 60;
const nameOf = (scene) => scene.player.getUsername().toLowerCase();

async function setOut(t, id, params, { at, maxTicks = 4000, passes = [], onTrip = () => {}, onTick = () => {} }) {
  const { team: players = 1 } = FIGHTS[id];
  const s = await bossScenario(t, { at, seed: 3, params, boss: FIGHTS[id].boss, lair: FIGHTS[id].lair, squad: FIGHTS[id].squad, world: FIGHTS[id].world, passes });
  const team = [];
  const scenes = [s];
  for (let n = 1; n < players; n++) scenes.push(await bossScenario(t, { at, seed: 3, params }));
  // As the plan's briefing names them to each.
  const briefed = (scene) => ({ ...params, briefing: { team: scenes.filter((other) => other !== scene).map(nameOf) } });
  for (const mate of scenes.slice(1)) team.push(mate.startScript("boss_fighter", briefed(mate)));
  const table = bossTable(s.sdk.data, id);
  const { tile } = table.entrance;
  const door = tile ? new s.core.Location(tile.x, tile.y, tile.z ?? 0) : s.player.getLocation();
  const food = [];
  let inside = false;
  // A step out of the lair and back is no new trip: each starts at a bank.
  let banked = true;
  // The most it carried on the way: it may eat before it goes in.
  let packed = 0;
  const run = await s.runScript("boss_fighter", players > 1 ? briefed(s) : params, {
    maxTicks, team,
    until: (sdk) => {
      onTick(sdk);
      const now = inLair(sdk, table);
      if (players > 1) for (const { player, sdk: own } of scenes) if (player.getHitpoints() > 0 && player.getHitpoints() < STANDS_AT && inLair(own, table)) player.setHitpoints(STANDS_AT);
      if (!now) packed = Math.max(packed, sdk.client.read.countInventoryItems(/^(shark|swordfish|anglerfish)$/i));
      if (sdk.client.read.isBankOpen()) banked = true;
      if (now && !inside && banked) {
        banked = false;
        const here = sdk.client.read.getPlayer();
        for (const mate of scenes) assert.ok([s.player.getLocation(), door].some((place) => mate.player.getLocation().getDistance(place) <= TOGETHER_TILES), `${nameOf(mate)} is with it as it goes in at ${here.x}, ${here.y}`);
        food.push(packed);
        packed = 0;
        // A trip on which nobody has to eat needs no bank: this one has eaten something.
        if (food.length === 1) s.player.getInventory().deleteNumber(SHARK, 1);
        onTrip(sdk);
      }
      inside = now;
      return food.length === 2;
    },
  });
  // Setting out again in the same world would meet a second boss beside the first.
  for (const scene of scenes.reverse()) scene.clear();
  return { run, food };
}

test("a whole trip: from Edgeville to the King Black Dragon, home poisoned, packed again and back", async (t) => {
  assert.equal((await twoTrips(t, "king-black-dragon", { at: [3094, 3492], minFood: 17 }))[1], 18, "it packed the trip it set out with again");
});

for (const [id, name, minFood] of [["callisto", "Callisto", 19], ["venenatis", "Venenatis", 19], ["vet-ion", "Vet'ion", 19]]) {
  test(`a whole trip: from Ferox Enclave to ${name}'s lair, the fee paid, home through the Escape Caves and back`, async (t) => {
    const food = await twoTrips(t, id, { at: [3130, 3631], minFood, maxTicks: 6000, passes: [[3130, 3631]] });
    assert.equal(food[1], food[0], "it packed the trip it set out with again");
  });
}

for (const [id, name] of [["general-graardor", "General Graardor"], ["kree-arra", "Kree'arra"], ["commander-zilyana", "Commander Zilyana"], ["kril-tsutsaroth", "K'ril Tsutsaroth"]]) {
  test(`a whole trip: a team from Falador by Trollheim to ${name}, home by spell and back`, async (t) => {
    const food = await twoTrips(t, id, { at: [2946, 3368], minFood: 16, maxTicks: 3000 });
    assert.equal(food[1], food[0], "it packed the trip it set out with again");
  });
}

test("Nex: with what a death left there still in the chest, it goes in with its team all the same", async (t) => {
  const params = { boss: "nex", skill: "expert", party: 1 };
  const s = await bossScenario(t, { ...FIGHTS.nex, seed: 1, params });
  s.player.setAttribute(require("../plugins/bosses/nex/Common.Nex").RECLAIM_ATTRIBUTE, [[SHARK, 1]]);
  const table = bossTable(s.sdk.data, "nex");
  const run = await s.runScript("boss_fighter", params, { maxTicks: 60, until: (sdk) => inLair(sdk, table) });
  s.clear();
  assert.equal(run.reached, true, run.why);
});

test("a whole trip: a team from Falador by Trollheim and through the Ancient Prison to Nex, back in by a key each to the bank at her door", async (t) => {
  const food = await twoTrips(t, "nex", { at: [2946, 3368], minFood: 4, maxTicks: 4000, passes: [[2904, 5205]] });
  // Home hurt, it takes out a meal first, more than it packs.
  assert.ok(food[1] >= food[0], `it packed the trip it set out with again: ${food}`);
});

test("a whole trip: a team from Darkmeyer over its wall and under Slepe to The Nightmare, and back", async (t) => {
  const food = await twoTrips(t, "the-nightmare", { at: [3604, 3366], minFood: 16, maxTicks: 5000, passes: [[3808, 9757, 1]] });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from Shayzien down the Chasm of Fire to Yama, out past his flames, and back", async (t) => {
  const food = await twoTrips(t, "yama", { at: [1488, 3592], minFood: 18, maxTicks: 5000, passes: [[1439, 10077]] });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: a team from Ferox Enclave to the Corporeal Beast, out through the Wilderness and back", async (t) => {
  const food = await twoTrips(t, "corporeal-beast", { at: [3130, 3631], minFood: 22, maxTicks: 6000, passes: [[3130, 3631]] });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from Lletya to Zulrah's boat, home by teleport or its scroll, packed again and back", async (t) => {
  const food = await twoTrips(t, "zulrah", { at: [2352, 3163], minFood: 17, maxTicks: 6000, passes: [[2352, 3163], [2196, 3056]] });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from Hosidius through the Forthos Dungeon's webs to Sarachnis, home and back", async (t) => {
  const food = await twoTrips(t, "sarachnis", { at: [1749, 3599], minFood: 19 });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from Falador down a mole hill with a spade to the Giant Mole, out by the rope and back", async (t) => {
  const food = await twoTrips(t, "giant-mole", { at: [2946, 3368], minFood: 19 });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from the bank island by rowboat and through the Tar Swamp to the Deranged archaeologist, home and back", async (t) => {
  const food = await twoTrips(t, "deranged-archaeologist", { at: [3766, 3899], minFood: 19 });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from the Piscatoris colony into the Kraken Cove, its pools woken kill after kill, home to Arnold and back", async (t) => {
  const food = await twoTrips(t, "kraken", { at: [2329, 3689], minFood: 21, passes: [[2329, 3689]] });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from Castle Wars down the smoky cave to the Thermonuclear smoke devil, home and back", async (t) => {
  const food = await twoTrips(t, "thermonuclear-smoke-devil", { at: [2442, 3083], minFood: 19 });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from Lumbridge through the pen's gate to Brutus, over the same field as the public one, home and back", async (t) => {
  const food = await twoTrips(t, "brutus", { at: [3221, 3218], minFood: 20, skill: "learner" });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("Brutus's stomps and charges: a sharp player steps out of them, on the ticks the game lands them", async (t) => {
  // A weak weapon, or he is dead before he uses them.
  const params = { boss: "brutus", skill: "expert", kills: 8, reactionTicks: 0, mistakePercent: 0 };
  const s = await bossScenario(t, { ...FIGHTS.brutus, seed: 1, params });
  applySetup(s.player, { equipment: ["Bronze dagger"], skills: { attack: 60, strength: 40 } }, s.core);
  const specials = new Set();
  let hitpoints = 99, heavy = 0;
  const run = await s.runScript("boss_fighter", params, {
    maxTicks: 3000,
    until: (sdk) => {
      const now = s.player.getHitpoints();
      if (hitpoints - now > 3) heavy += 1; // his plain blows hit 3 at most
      hitpoints = now;
      const brutus = sdk.client.read.getNearbyNpcs({ radius: 20 }).find((npc) => npc.name === "Brutus");
      if (brutus && [ANIMATION.stomp, ANIMATION.charge].includes(brutus.animation)) specials.add(brutus.animationTick);
      return false;
    },
  });
  assert.equal(run.status, "finished", run.why);
  assert.ok(specials.size >= 3, `he used ${specials.size} specials`);
  assert.equal(heavy, 0);
});

test("Count Draynor, a quest's boss: from Draynor Village into the crypt, staked once, out again and done", async (t) => {
  const params = { boss: "count-draynor", skill: "expert" };
  const s = await bossScenario(t, { at: [3093, 3243], seed: 1, params });
  const run = await s.runScript("boss_fighter", params, { maxTicks: 1000 });
  assert.equal(run.status, "finished", run.why);
  assert.equal(run.logs.filter((line) => /^Kill \d/.test(line)).length, 1);
  const { x, y } = s.sdk.client.read.getPlayer();
  assert.deepEqual([x, y], [3115, 3356], "it stands at the top of the crypt's stairs");
  const again = await s.runScript("boss_fighter", params, { maxTicks: 50 });
  assert.equal(again.status, "finished", "his quest is complete: there is nobody left to fight");
});

test("Elvarg, a quest's boss: from Draynor Village by ship and through Crandor's wall, killed once, home over the wall and done", async (t) => {
  const params = { boss: "elvarg", skill: "expert" };
  const s = await bossScenario(t, { at: [3093, 3243], seed: 1, params, passes: [[3029, 3217], [2956, 3146]] });
  const run = await s.runScript("boss_fighter", params, { maxTicks: 1500 });
  assert.equal(run.status, "finished", run.why);
  assert.equal(run.logs.filter((line) => /^Kill \d/.test(line)).length, 1);
  assert.equal(inLair(s.sdk, bossTable(s.sdk.data, "elvarg")), false);
  // Her quest still wants Oziach told: started again, it finds the lair empty and leaves it.
  const again = await s.runScript("boss_fighter", params, { maxTicks: 300 });
  assert.equal(again.status, "finished", again.why);
  assert.equal(again.logs.some((line) => /^Kill/.test(line)), false);
});

test("the Hueycoatl: from Quetzacalli Gorge up into the Darkfrost, over the chain, and back to the camp's bank for the next one", async (t) => {
  const food = await twoTrips(t, "hueycoatl", { at: [1519, 3229], minFood: 19, maxTicks: 6000, passes: [[1519, 3229]] });
  assert.equal(food.length, 2);
  assert.ok(Math.min(...food) >= 21, `it went in with ${food} sharks`);
});

test("the Hespori: harvested, struggled free of its vines, its patch dug up, and the trip is over", async (t) => {
  let held = 0;
  let freed = 0;
  for (const seed of [1, 2, 3, 4]) {
    const params = { boss: "hespori", skill: "average" };
    const s = await bossScenario(t, { ...FIGHTS.hespori, seed, params });
    const lines = new Map();
    const { status, logs } = await s.runScript("boss_fighter", params, { maxTicks: 900, until: (sdk) => {
      for (const line of sdk.client.read.getChat({ limit: 12 })) lines.set(line.serial, line.text);
      return false;
    } });
    const said = [...lines.values()];
    held += said.filter((text) => text.includes("entangles you in some vines")).length;
    freed += said.filter((text) => text.includes("break free of the vines")).length;
    assert.ok(logs.some((line) => line.startsWith("Kill 1")), `seed ${seed}: ${logs.join(" | ")}`);
    assert.equal(status, "finished", "one kill for each seed grown: it does not go back for another");
    const { read } = s.sdk.client;
    assert.ok(read.getInventory().some((item) => /seed/i.test(item.name)), "what the Hespori left is in the bag");
    assert.ok(read.getPlayer().y < 4000, "out of the cave");
  }
  // Sent in again with nothing grown, it waits by the patch.
  const bare = { boss: "hespori", skill: "average" };
  const s = await bossScenario(t, { ...FIGHTS.hespori, seed: 1, params: bare });
  Object.values(s.player.getAttribute("farming:state").patches)[0].status = "growing";
  s.player.getPacketSender().sendVarbit(7908, 4);
  const idle = await s.runScript("boss_fighter", bare, { maxTicks: 200 });
  assert.deepEqual([idle.status, idle.logs], ["cancelled", []]);
  assert.ok(s.sdk.client.read.getPlayer().y > 10000, "in the cave");
  assert.ok(held > 0, "the vines were thrown in one of these fights");
  assert.equal(freed, held, "every time it worked itself loose before they closed");
});

test("the Maggot King: from Darkmeyer through Castle Drakan's portal to his lair, his corpse opened, to the bank chest and back", async (t) => {
  let bodyAt = null;
  let opened = false;
  let built = false;
  // Few enough that it never turns back for food before he has been fought.
  const food = await twoTrips(t, "maggot-king", { at: [3604, 3366], minFood: 17, maxTicks: 6000, passes: [[3604, 3366], [2577, 7832], [2679, 7850]],
    onTick: (sdk) => {
      const body = sdk.client.read.getNearbyNpcs({ radius: 20 }).some((npc) => npc.name === "Maggot King Corpse");
      const held = sdk.client.read.getInventory().reduce((sum, item) => sum + item.count, 0);
      if (body) bodyAt ??= held;
      opened ||= bodyAt !== null && held > bodyAt;
      if (!body) bodyAt = null;
      const { x } = sdk.client.read.getPlayer();
      built ||= sdk.client.read.isBankOpen() && x < 3000;
    } });
  assert.ok(built, "at the chest built in Sangvesti, not all the way back to Darkmeyer");
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
  assert.ok(opened, "it opened his corpse before it left");
});

test("the Maggot King's cues: no protection prayer while he screeches, the other style after it, and slams waited for", async (t) => {
  const s = await bossScenario(t, { ...FIGHTS["maggot-king"], seed: 1, params: { boss: "maggot-king", skill: "average" } });
  const { ranged, screech } = require("../plugins/bosses/maggotking/data/maggot-king.json").combat.animations;
  const boss = { ...bossTable(s.sdk.data, "maggot-king"), size: 5 };
  const skill = { reactionTicks: [1, 1], mistakePercent: 0 };
  const memory = Cues.newMemory();
  const me = { x: 2911, y: 8034, z: 0 };
  const seen = (tick, animation, animationTick, graphics = []) => Cues.remember(memory, boss, {
    tick, myIndex: 1, projectiles: [], graphics, me, bodies: [{ index: 1, x: 2909, y: 8039, size: 5, animation, animationTick }],
  }, skill, () => 0.5);
  seen(100, ranged, 100);
  seen(101, ranged, 100);
  assert.equal(Cues.incomingStyle(memory, boss, 101), "ranged");
  seen(110, screech, 110);
  assert.equal(Cues.incomingStyle(memory, boss, 110), "ranged", "not noticed yet");
  for (let tick = 111; tick < 115; tick++) {
    seen(tick, screech, 110);
    assert.equal(Cues.incomingStyle(memory, boss, tick), null, String(tick));
  }
  seen(115, screech, 110);
  assert.equal(Cues.incomingStyle(memory, boss, 115), "magic");
  const slam = (tick) => ({ id: 3998, tick, x: me.x, y: me.y });
  seen(120, -1, 0, [slam(120)]);
  assert.equal(Cues.landsOnIn(memory, me, 120), null, "the first is a surprise");
  seen(125, -1, 0, [slam(125)]);
  assert.equal(Cues.landsOnIn(memory, me, 125), 2, "the next is not");
  seen(150, -1, 0, [slam(150)]);
  assert.equal(Cues.landsOnIn(memory, me, 150), null, "after a while it is one again");
});

test("the Mad Angel's cues: the half each swing covers, a mark to stay on, and Protect from Magic just as the lightning lands", async (t) => {
  const s = await bossScenario(t, { ...FIGHTS["mad-angel"], seed: 1, params: { boss: "mad-angel", skill: "expert" } });
  const { quarter, sweepTiles, directionTo } = require("../plugins/bosses/madangel/Fight.MadAngel");
  const { sweep, arena, smite, blast } = require("../plugins/bosses/data/mad-angel.json");
  const boss = { ...bossTable(s.sdk.data, "mad-angel"), size: 3 };
  const corner = { x: 2532, y: 2215 };
  const skill = { reactionTicks: [0, 0], mistakePercent: 0, flicks: true };
  const seen = (memory, tick, me, animation, more = {}) => Cues.remember(memory, boss, {
    tick, myIndex: 1, projectiles: [], graphics: [], me, bodies: [{ index: 1, ...corner, size: 3, animation, animationTick: 100 }], ...more,
  }, skill, () => 0.5);
  // Every way it can face, with either hand: the tiles the fight itself strikes.
  for (const [x, y] of [[2536, 2217], [2530, 2214], [2533, 2220], [2533, 2212], [2535, 2218]]) for (const side of ["right", "left"]) {
    const memory = Cues.newMemory();
    seen(memory, 99, { x, y, z: 0 }, -1);
    seen(memory, 100, { x, y, z: 0 }, sweep.anims.windup[side]);
    const front = directionTo([corner.x + 1, corner.y + 1], { getX: () => x, getY: () => y });
    const struck = new Set(sweepTiles(quarter(front, side), [corner.x + 1, corner.y + 1], arena.rows).map(([tx, ty]) => `${tx},${ty}`));
    for (const [ty, minX, maxX] of arena.rows) for (let tx = minX; tx <= maxX; tx++) {
      assert.equal(Cues.landsOnIn(memory, { x: tx, y: ty }, 100) !== null, struck.has(`${tx},${ty}`), `${front} ${side}: ${tx}, ${ty}`);
    }
  }
  // Up a tick before each strike and down again in between.
  const memory = Cues.newMemory();
  const me = { x: 2536, y: 2217, z: 0 };
  const magic = [];
  for (let after = 0; after <= 13; after++) {
    seen(memory, 100 + after, me, smite.enragedAnim);
    if (Cues.incomingStyle(memory, boss, 100 + after) === "magic") magic.push(after + 1);
  }
  assert.deepEqual(magic, smite.enragedStrikeTicks.map((tick) => tick + 1));
  // Two throws: on the mark of the last, for as long as the ball is in the air, which is shorter once it is enraged.
  const mark = (tick, x) => ({ id: blast.shadow, tick, x, y: 2217 });
  const ball = (tick, x, speed) => ({ id: blast.projectile, tick, to: { x, y: 2217 }, speed });
  for (const [cycles, ticks] of [[blast.flightCycles, 6], [blast.enragedFlightCycles, 5]]) {
    const balls = Cues.newMemory();
    const shown = { graphics: [mark(100, 2536)], projectiles: [ball(100, 2536, cycles)] };
    seen(balls, 100, me, -1, shown);
    assert.equal(Cues.orbToTake(balls, 100, me).x, 2536, "it stays on the one it is on");
    const next = { graphics: [...shown.graphics, mark(100 + ticks, 2535)], projectiles: [...shown.projectiles, ball(100 + ticks, 2535, cycles)] };
    seen(balls, 100 + ticks, me, -1, next);
    assert.equal(Cues.orbToTake(balls, 100 + ticks, me).x, 2535);
    // No throw after it: the mark counts until the ball lands and not a tick longer.
    seen(balls, 100 + 2 * ticks, me, -1, next);
    assert.equal(Cues.orbToTake(balls, 100 + 2 * ticks, me)?.x, 2535);
    seen(balls, 101 + 2 * ticks, me, -1, next);
    assert.equal(Cues.orbToTake(balls, 101 + 2 * ticks, me), null, `${cycles} cycles`);
  }
});

test("the Mad Angel's balls: each mark comes with the ball thrown at it, calm and enraged", async (t) => {
  const { blast, specials, npcs } = require("../plugins/bosses/data/mad-angel.json");
  const params = { boss: "mad-angel", skill: "expert", kills: 1 };
  const s = await bossScenario(t, { ...FIGHTS["mad-angel"], seed: 1, params });
  const speeds = new Set();
  await s.runScript("boss_fighter", params, {
    maxTicks: 1500,
    until: ({ client: { read } }) => {
      for (const mark of read.getGraphics().filter(({ id }) => id === blast.shadow)) {
        const ball = read.getProjectiles().find((each) => each.id === blast.projectile && each.tick === mark.tick && each.to.x === mark.x && each.to.y === mark.y);
        if (mark.tick === read.tick()) assert.ok(ball, `a ball for the mark of tick ${mark.tick}`);
        if (ball) speeds.add(ball.speed);
      }
      // It stays calm until its calm blast is seen, and outlives the smite it starts with once enraged, to the blast after it.
      const least = speeds.has(blast.flightCycles) ? specials.enrageAt / 2 : specials.enrageAt * 2;
      s.core.World.getNpcs().forEach((npc) => {
        if (npc?.getId() === npcs.fighting && npc.getHitpoints() > 0 && npc.getHitpoints() < least) npc.setHitpoints(least);
      });
      return speeds.size === 2;
    },
  });
  assert.deepEqual([...speeds].sort(), [blast.enragedFlightCycles, blast.flightCycles]);
});

test("the Mad Angel: from Seers' Village by scroll to the cathedral, home by spell, packed again and back", async (t) => {
  const food = await twoTrips(t, "mad-angel", { at: [2725, 3493], minFood: 19, maxTicks: 4000, passes: [[2725, 3493], [2543, 2216]] });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("Vardorvis: from Seers' Village by ring to the Stranglewood, home by spell, packed again and back", async (t) => {
  const food = await twoTrips(t, "vardorvis", { at: [2725, 3493], minFood: 19, maxTicks: 4000, passes: [[2725, 3493]] });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("Duke Sucellus: from Seers' Village by ring and past the prison, home by spell, packed again and back", async (t) => {
  const food = await twoTrips(t, "duke-sucellus", { at: [2725, 3493], minFood: 11, maxTicks: 4000, passes: [[2725, 3493]] });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("the Whisperer: from Edgeville by ring and on foot through Lassar, home by an ancient teleport, packed again and back", async (t) => {
  const food = await twoTrips(t, "the-whisperer", { at: [3094, 3492], minFood: 15, maxTicks: 5000, passes: [[3094, 3492]] });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("the Leviathan: from Edgeville by ring and boat, home in the post-kill boat, packed again and back", async (t) => {
  const table = bossTable({ server: { bossFight: (npc) => require("../plugins/player-sdk/data/server.json").bossFights[npc] }, db: { monsters: () => [{ size: 7, attackTypes: [] }] } }, "leviathan");
  let inside = false, felled = false, returned = 0;
  const food = await twoTrips(t, "leviathan", { at: [3094, 3492], minFood: 15, maxTicks: 5000, passes: [[3094, 3492]], onTick: (sdk) => {
    const now = inLair(sdk, table), me = sdk.client.read.getPlayer();
    if (now && sdk.client.read.getNearbyNpcs({ radius: 25 }).some((npc) => npc.name === table.npc && npc.hitpoints <= 0)) felled = true;
    if (inside && !now && felled) {
      assert.deepEqual([me.x, me.y, me.z], [2063, 6435, 0], "the post-kill Rowboat's Travel returns to camp; the ring fallback lands at 2019,6434");
      returned += 1;
      felled = false;
    }
    inside = now;
  } });
  assert.equal(returned, 1, "the completed kill leaves by the boat, not the teleport fallback; the helper stops on the second entry");
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("the Doom of Mokhaiotl: from Tal Teklan's bank by lift and through the crypt and the ruins, a delve down, and to the bank between two", async (t) => {
  const params = { boss: "doom-of-mokhaiotl", skill: "expert", delves: 1, kills: 2, minFood: 4, mistakePercent: 0 };
  const s = await bossScenario(t, { at: [1244, 3120], seed: 3, params });
  let banked = 0, away = false;
  const run = await s.runScript("boss_fighter", params, { maxTicks: 2500, until: (sdk) => {
    const me = sdk.client.read.getPlayer();
    const near = Math.max(Math.abs(me.x - 1244), Math.abs(me.y - 3120)) <= 3;
    if (near && away) banked += 1;
    away = !near;
    return false;
  } });
  assert.equal(run.status, "finished", run.error);
  assert.deepEqual(run.logs.map(String), ["Delve 1 done", "Kill 1: the Doom of Mokhaiotl", "Delve 1 done", "Kill 2: the Doom of Mokhaiotl"]);
  assert.equal(banked, 1, "packed again before the second");
});

test("the Moons of Peril: from Cam Torum's bank through the three arenas to the Lunar Chest, all of it to the bank, and round again", async (t) => {
  const params = { boss: "moons-of-peril", skill: "expert", kills: 6, mistakePercent: 0 };
  const s = await bossScenario(t, { at: [1453, 9567, 1], seed: 3, params });
  const bank = () => s.player.getBank(0).getValidItems().reduce((sum, item) => sum + item.getAmount(), 0);
  let inTheBank = null;
  const run = await s.runScript("boss_fighter", params, {
    maxTicks: 3500,
    until: () => {
      inTheBank ??= bank();
      return false;
    },
  });
  assert.equal(run.status, "finished", run.why);
  const lines = run.logs.map(String).filter((line) => /^Kill|chest|^Died/.test(line)).map((line) => line.replace(/^Kill \d+: /, ""));
  const round = ["the Blood Moon", "the Blue Moon", "the Eclipse Moon", "Opened the chest"];
  assert.deepEqual(lines, [...round, ...round]);
  assert.ok(bank() > inTheBank, "what was in the chest is in the bank");
});

test("a team at the way in: a stranger inside is none of them, and it waits for the one who is late", async (t) => {
  const outside = [2968, 4254, 2];
  const params = { boss: "corporeal-beast", skill: "expert", party: 2 };
  const s = await bossScenario(t, { at: outside, seed: 1, params });
  const stranger = await bossScenario(t, { at: [2978, 4254, 2], seed: 1, params });
  const late = await bossScenario(t, { at: [3130, 3631], seed: 1, params });
  const { Location } = s.core;
  const boss = bossTable(s.sdk.data, "corporeal-beast");
  let tick = 0;
  let wentIn = null;
  const run = await s.runScript("boss_fighter", { ...params, briefing: { team: [nameOf(late)] } }, {
    maxTicks: 200,
    until: (sdk) => {
      tick += 1;
      if (tick === 80) late.player.moveTo(new Location(2968, 4255, 2));
      if (wentIn === null && inLair(sdk, boss)) wentIn = tick;
      return wentIn !== null;
    },
  });
  assert.equal(run.reached, true, run.why);
  assert.ok(wentIn > 80, `went in at ${wentIn}, the other came at 80`);
  for (const scene of [late, stranger, s]) scene.clear();
});

test("a team at the way in: nobody else comes, so it does not go in and says why it stops", async (t) => {
  const params = { boss: "corporeal-beast", skill: "expert", party: 2 };
  const s = await bossScenario(t, { at: [2968, 4254, 2], seed: 1, params });
  const stranger = await bossScenario(t, { at: [2978, 4254, 2], seed: 1, params });
  const boss = bossTable(s.sdk.data, "corporeal-beast");
  const run = await s.runScript("boss_fighter", { ...params, briefing: { team: ["someone else"] } }, { maxTicks: 1700, until: (sdk) => inLair(sdk, boss) });
  assert.equal(run.status, "finished", run.why);
  assert.match(String(run.logs.at(-1)), /Only 1 of 2 of the team came; stopping/);
  for (const scene of [stranger, s]) scene.clear();
});

/** At the Lunar Chest with all three Moons down and coins from an earlier time still in it. */
async function atTheChest(t) {
  const Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  const params = { boss: "moons-of-peril", skill: "expert" };
  const s = await bossScenario(t, { at: [1512, 9578], seed: 3, params });
  for (const moon of Common.MOONS) Common.setDead(s.player, moon, true);
  s.player.setAttribute("moons-of-peril:chest", [{ id: s.core.ItemIdentifiers.COINS, amount: 7 }]);
  const banked = (id) => s.player.getBank(0).getAmount(id);
  return { s, params, Common, banked, down: () => Common.MOONS.filter((moon) => Common.isDead(s.player, moon)).length };
}

test("the Lunar Chest: what an earlier round left in it comes out first, then this round's reward", async (t) => {
  const { s, params, banked, down } = await atTheChest(t);
  const items = () => s.player.getBank(0).getValidItems().reduce((sum, item) => sum + item.getAmount(), 0);
  const [coins, before] = [banked(s.core.ItemIdentifiers.COINS), items()];
  let since = 0;
  const run = await s.runScript("boss_fighter", params, { maxTicks: 100, until: () => { since += down() === 0 ? 1 : 0; return since > 12; } });
  assert.equal(run.reached, true, run.why);
  assert.equal(run.logs.filter((line) => /Opened the chest/.test(line)).length, 1);
  assert.ok(banked(s.core.ItemIdentifiers.COINS) >= coins + 7);
  assert.ok(items() > before + 7, "this round's reward is in the bank too");
  assert.equal(s.player.getAttribute("moons-of-peril:chest") ?? null, null, "nothing is left in the chest");
});

test("the Lunar Chest: a bank that takes nothing stops it, with the reason", async (t) => {
  const { s, params, down } = await atTheChest(t);
  const { Bank } = s.core;
  const takes = Bank.takesDeliveries;
  Bank.takesDeliveries = () => false;
  t.after(() => { Bank.takesDeliveries = takes; });
  const run = await s.runScript("boss_fighter", params, { maxTicks: 100 });
  assert.equal(run.status, "finished", run.why);
  assert.match(String(run.logs.at(-1)), /Could not bank what is in the chest/);
  assert.equal(down(), 3, "this round's reward is still to be had");
});

test("the Blue Moon: a storm where an ice block stands is no ice block, and the brazier is lit all the same", async (t) => {
  const s = await bossScenario(t, { at: [1440, 9656], seed: 1, params: { boss: "moons-of-peril", skill: "expert" } });
  const table = bossTable(s.sdk.data, "moons-of-peril");
  const room = table.rooms.find(({ moon }) => moon.ice);
  const [brazier] = room.moon.braziers;
  const loc = { id: brazier.object, x: brazier.x, y: brazier.y };
  const play = (npcs) => decide({ client: { read: { getVarbit: (id) => (id === brazier.out ? 1 : 0) } } }, { ...table, ...room }, { memory: Cues.newMemory() }, {
    me: { x: brazier.x, y: brazier.y, z: 0 }, tick: 100, skill: { reactionTicks: [0, 0], mistakePercent: 0 }, random: () => 0.5, npcs, locs: [loc], blocked: () => false,
  });
  const [block] = room.moon.ice.blocks;
  const at = { index: 5, x: block.x, y: block.y, size: 1 };
  assert.deepEqual(play([{ ...at, id: room.moon.storms }]), { use: loc });
  assert.deepEqual(play([{ ...at, id: block.npc }]), {}, "the block itself: nothing frozen in it, nothing to do");
});

test("the Moons' shield: a player is spared where the line from the Moon crosses it", () => {
  const moon = { corner: { x: 0, y: 0 }, size: 5, shield: { size: 2 } };
  const shield = { x: 5, y: -2 };
  assert.equal(shielded(moon, shield, { x: 7, y: -3 }), true, "behind it");
  assert.equal(shielded(moon, shield, { x: 7, y: 2 }), false, "beside it");
  assert.equal(shielded(moon, shield, { x: -4, y: 7 }), false, "across the Moon from it");
  assert.equal(shielded(moon, shield, { x: 2, y: -3 }), false, "straight below the Moon");
});

test("the Hueycoatl's tail: a player sees the whole wave and when it gets to each tile", async (t) => {
  const s = await bossScenario(t, { ...FIGHTS.hueycoatl, at: [1512, 3286], seed: 1, params: { boss: "hueycoatl", skill: "expert" } });
  const { sessions, SHOCKWAVES } = require("../plugins/bosses/hueycoatl/Shared.Hueycoatl");
  // The mirror keeps what comes in from the first look on.
  s.sdk.client.read.getGraphics();
  require("../plugins/bosses/hueycoatl/Attacks.Hueycoatl").slam([...sessions][0], "west");
  const { waves } = s.sdk.data.server.bossFight("The Hueycoatl");
  const seen = s.sdk.client.read.getGraphics().filter((graphic) => waves.includes(graphic.id)).map(({ x, y, delay }) => [x, y, delay]);
  assert.deepEqual(seen, SHOCKWAVES.west.map(([x, y, delay]) => [x, y, delay]));
});

test("the Hueycoatl's tail: over a wave as it comes, and not before", () => {
  const boss = { projectiles: {}, fallingGraphics: {}, waves: [1] };
  const skill = { reactionTicks: [0, 0], mistakePercent: 0 };
  // One row of tiles east of the tail, each two reached a tick after the two before them.
  const graphics = Array.from({ length: 12 }, (_, i) => ({ id: 1, x: 10 + i, y: 5, z: 0, tick: 100, delay: 30 + i * 15 }));
  const memory = Cues.newMemory();
  const me = { x: 14, y: 5, z: 0 };
  const blocked = (tile) => tile.y !== 5 || tile.x < 10;
  const at = (tick) => {
    Cues.remember(memory, boss, { tick, myIndex: 1, projectiles: [], graphics, me }, skill, () => 0.5);
    return Cues.overWave(memory, { tick, me, blocked });
  };
  assert.equal(at(100), null, "it is still some way off");
  assert.equal(at(101), null);
  // Reached at 103: by then it is past the tiles before this one.
  assert.deepEqual([at(102)?.x, at(102)?.y], [13, 5]);
  assert.equal(at(103), null, "it is over");
});

test("Amoxliatl: from Quetzacalli Gorge down the lift into her chamber and back; without the Slayer level it gives up at once", async (t) => {
  const food = await twoTrips(t, "amoxliatl", { at: [1519, 3229], minFood: 16, passes: [[1519, 3229]] });
  assert.equal(food.length, 2);
  assert.ok(Math.min(...food) >= 20, `it went in with ${food} sharks`);
  const params = { boss: "amoxliatl", skill: "expert" };
  const low = await bossScenario(t, { ...FIGHTS.amoxliatl, seed: 1, params });
  applySetup(low.player, { skills: { slayer: 1 } }, low.core);
  const run = await low.runScript("boss_fighter", params, { maxTicks: 100 });
  assert.equal(run.status, "finished", run.why);
  assert.match(run.logs.at(-1), /Slayer level is too low/);
});

test("Skotizo: a dark totem a kill, straight back in while it has one, then home to Kourend for more", async (t) => {
  const params = { boss: "skotizo", skill: "expert", minFood: 1, kills: 4 };
  const s = await bossScenario(t, { at: [1612, 3681, 2], seed: 2, params });
  applySetup(s.player, { skills: { hitpoints: 99 } }, s.core);
  const banked = [];
  const run = await s.runScript("boss_fighter", params, {
    maxTicks: 5000,
    until: (sdk) => {
      if (sdk.client.read.getBankItems().length && banked.at(-1) !== s.sdk.client.read.countInventoryItems(/^Dark totem$/)) banked.push(s.sdk.client.read.countInventoryItems(/^Dark totem$/));
      return false;
    },
  });
  assert.equal(run.status, "finished", run.why);
  assert.equal(run.logs.filter((line) => /^Kill/.test(line)).length, 4, run.logs.join("; "));
  assert.equal(banked.at(-1), 3, "it packed three totems again");
});

test("a whole trip: from the Great Conch's bank into the Shellbane gryphon's cave, home and back", async (t) => {
  const food = await twoTrips(t, "shellbane-gryphon", { at: [3182, 2418], minFood: 16 });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from Seers' Village by boat to Vorkath, poked awake kill after kill, home and back", async (t) => {
  const food = await twoTrips(t, "vorkath", { at: [2725, 3493], minFood: 13, maxTicks: 6000 });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from Hosidius up to Watson's strange casket, the Mimic beaten and opened, a new casket from the bank and back", async (t) => {
  const food = await twoTrips(t, "the-mimic", { at: [1676, 3616], minFood: 10 });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from Canifis up the Slayer Tower to the Grotesque Guardians, home for food and bolts and back", async (t) => {
  const bolts = [];
  const food = await twoTrips(t, "grotesque-guardians", { at: [3512, 3480], minFood: 14, skill: "average", maxTicks: 6000,
    onTrip: (sdk) => { bolts.push(sdk.client.read.getEquipment().find((item) => /bolts/.test(item.name))?.count); } });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
  // A trip set out on again after a death (twoTrips) is counted too: the last two are the ones asked about.
  assert.deepEqual(bolts.slice(-2), [150, 150], "with the bolts it fired replaced");
});

test("a whole trip: from Falador down the trapdoor to the Royal Titans, both beaten and one looted, home and back", async (t) => {
  let looted = 0;
  const food = await twoTrips(t, "royal-titans", { at: [2946, 3368], minFood: 20, maxTicks: 6000,
    onTick: (sdk) => { looted ||= sdk.client.read.getChat({ limit: 10 }).some((line) => /do not feel worthy|eligible to take loot/.test(line.text)) ? sdk.client.read.getInventory().filter((item) => !/shark|potion|restore|vial/i.test(item.name)).length : 0; } });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
  assert.ok(looted > 0, "it carries what the titan it searched gave");
});

test("a whole trip: from Canifis through the spider cave to Araxxor, killed and harvested, home and back", async (t) => {
  let harvested = false;
  let lay = false;
  const trip = () => twoTrips(t, "araxxor", { at: [3511, 3479], minFood: 14, maxTicks: 6000,
    onTick: (sdk) => {
      const lies = sdk.client.read.getNearbyNpcs({ radius: 20 }).some((npc) => npc.options?.includes("Harvest"));
      // Her body goes when it has been worked; what it gives is not always worth taking home.
      if (lay && !lies && sdk.client.read.getPlayer().hitpoints > 0) harvested = true;
      lay = lies;
    } });
  let food = await trip();
  // Out of food with her nearly dead it goes home without her, now and then.
  if (!harvested) food = await trip();
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
  assert.ok(harvested, "it harvested her");
});

test("a whole trip: from Neitiznot by boat to Waterbirth and down its dungeon to the Dagannoth Kings, up again, home and back", async (t) => {
  const ferries = [[2311, 3781], [2620, 3684], [2543, 3760], [2644, 3710], [2421, 3781]];
  const staffs = [];
  // Food enough to get past Rex, for whom it casts: its trident is no longer a full one when it packs again.
  const food = await twoTrips(t, "dagannoth-kings", { at: [2337, 3807], minFood: 12, maxTicks: 9000, passes: ferries,
    onTrip: (sdk) => { staffs.push(sdk.client.read.getInventory().filter((item) => /^Trident/.test(item.name)).length); } });
  assert.deepEqual(staffs.slice(-2), [1, 1]);
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("a whole trip: from Falador through Taverley Dungeon to Cerberus, through her fire wall and out, home and back", async (t) => {
  const food = await twoTrips(t, "cerberus", { at: [2946, 3368], minFood: 19, maxTicks: 6000, passes: FIGHTS.cerberus.passes });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
});

test("out of Vorkath's lair by the ice it came over, not by the like at the other end, which is nearer from the middle", async (t) => {
  const params = { boss: "vorkath", skill: "expert", minFood: 27 };
  const s = await bossScenario(t, { at: FIGHTS.vorkath.at, seed: 3, params });
  s.player.moveTo(new s.core.Location(2268, 4067, 0));
  // Walking, it was turned back before it was nearer to the right one.
  s.player.setRunEnergy(0);
  const run = await s.runScript("boss_fighter", params, { maxTicks: 60, until: (sdk) => sdk.client.read.getPlayer().y <= 4052 });
  assert.equal(run.reached, true, run.why);
});

for (const regeared of [true, false]) {
  test(`a death on the Slayer Tower roof: ${regeared ? "geared again by its plan, it throws the chest's things away" : "it pays the chest and wears its gear again"}, and goes back up`, async (t) => {
    const params = { boss: "grotesque-guardians", skill: "expert", minFood: 14 };
    const s = await bossScenario(t, { at: FIGHTS["grotesque-guardians"].at, seed: 3, params });
    applySetup(s.player, { bank: [["Coins", 60000]] }, s.core);
    const table = bossTable(s.sdk.data, "grotesque-guardians");
    const held = () => s.player.getAttribute("grotesque-guardians:retrieval");
    let died = false;
    let kept = 0;
    const run = await s.runScript("boss_fighter", params, {
      maxTicks: 6000,
      until: (sdk) => {
        const inside = inLair(sdk, table);
        if (inside && !died) {
          died = true;
          s.player.setHitpoints(0);
          s.player.appendDeath();
        } else if (died && !inside && !kept && held()) {
          kept = held().items.length;
          if (regeared) for (const part of Plan.expandSetup({ script: "boss_fighter", params })) applySetup(s.player, part, s.core);
        }
        return kept > 0 && inside;
      },
    });
    assert.equal(run.reached, true, `${run.why}\n${run.logs.join("\n")}`);
    assert.ok(kept > 5, `the chest held ${kept} items`);
    assert.equal(held() ?? null, null, "the chest is empty");
    assert.ok(s.sdk.client.read.getEquipment().some((item) => item.name === "Ghrazi rapier"));
  });
}

test("the Gemstone Crab: mines its share of the shell, follows it to the next mine, and banks the gems", async (t) => {
  const params = { boss: "gemstone-crab", skill: "expert", minFood: 6 };
  const s = await bossScenario(t, { at: [1277, 3168], seed: 3, params, world: freshCrab });
  const gems = (sdk) => sdk.client.read.getInventory().filter((item) => item.name.startsWith("Uncut")).length;
  let mined = 0;
  const run = await s.runScript("boss_fighter", params, {
    maxTicks: 6000,
    until: (sdk) => {
      mined = Math.max(mined, gems(sdk));
      return mined > 0 && gems(sdk) === 0 && inLair(sdk, bossTable(sdk.data, "gemstone-crab"));
    },
  });
  assert.equal(run.reached, true, run.why);
  assert.ok(mined >= 6, `${mined} gems of two shells\n${run.logs.join("\n")}`);
  assert.deepEqual(run.logs.map(String).filter((line) => /ran short/.test(line)), []);
});

test("the last kill's loot is waited for: nothing worth taking stays on the floor", async (t) => {
  for (const id of ["kraken", "obor", "giant-mole"]) {
    const params = { boss: id, skill: "expert", kills: 1, lootValue: 0 };
    const s = await bossScenario(t, { ...FIGHTS[id], seed: 1, params, respawns: false });
    const run = await s.runScript("boss_fighter", params, { maxTicks: 1500 });
    assert.equal(run.status, "finished", run.why);
    await s.ticks(12);
    assert.deepEqual(s.sdk.client.read.getGroundItems({ radius: 30 }).map((item) => item.name), [], id);
    s.clear();
  }
});

test("Bryophyta: called back from her chest, kill after kill, her growthlings pruned with the axe it carries", async (t) => {
  const params = { boss: "bryophyta", skill: "expert", kills: 3 };
  const s = await bossScenario(t, { ...FIGHTS.bryophyta, seed: 2, params });
  const run = await s.runScript("boss_fighter", params, { maxTicks: 1500 });
  assert.equal(run.status, "finished", run.why);
  assert.ok(run.logs.some((line) => /Kill 3:/.test(line)));
  assert.ok(s.sdk.client.read.getEquipment().some((item) => item.name === "Abyssal whip"), "its own weapon is back in hand");
});

test("low on food at the north wall of the King Black Dragon's lair, too far to see the lever, it still gets out", async (t) => {
  const params = { boss: "king-black-dragon", skill: "expert", minFood: 17 };
  for (const [x, y] of [[2271, 4708], [2281, 4707], [2262, 4707]]) {
    const s = await bossScenario(t, { at: [x, y], seed: 1, params });
    const { lair } = bossTable(s.sdk.data, "king-black-dragon");
    for (const item of s.sdk.client.read.getInventory().filter(({ name }) => name === "Shark").slice(3)) s.player.getInventory().deleteNumber(item.id, 1);
    const run = await s.runScript("boss_fighter", params, {
      maxTicks: 100,
      until: (sdk) => { const me = sdk.client.read.getPlayer(); return me.x < lair.minX || me.x > lair.maxX || me.y < lair.minY || me.y > lair.maxY; },
    });
    assert.equal(run.reached, true, `from ${x},${y}: ${run.logs.join("; ")} at ${JSON.stringify(s.sdk.client.read.getPlayer(), ["x", "y"])}`);
    assert.ok(s.sdk.client.read.getPlayer().hitpoints > 0);
  }
});

test("out of food behind Vorkath, nearer to the ice chunks in the north, it leaves by those at the way out", async (t) => {
  const params = { boss: "vorkath", skill: "expert", minFood: 1 };
  const s = await bossScenario(t, { ...FIGHTS.vorkath, seed: 1, params });
  let moved = false;
  const inside = (sdk) => sdk.client.read.getPlayer().y >= 4054;
  const run = await s.runScript("boss_fighter", params, {
    maxTicks: 150,
    until: (sdk) => {
      if (moved) {
        s.player.setHitpoints(30); // the way out is what is tested, not whether it lives to take it
        return !inside(sdk);
      }
      if (!inside(sdk) || !s.player.getPrivateArea()) return false;
      moved = true;
      const { z } = sdk.client.read.getPlayer();
      s.player.moveTo(new s.core.Location(2274, 4074, z));
      for (const { id } of sdk.client.read.getInventory().filter((item) => s.sdk.data.server.isFood(item.id))) s.player.getInventory().deleteNumber(id, 1);
      return false;
    },
  });
  assert.ok(moved && run.reached, `${run.logs.join("; ")} at ${JSON.stringify(s.sdk.client.read.getPlayer(), ["x", "y"])}`);
});

const noTask = (s) => applySetup(s.player, { varps: { slayer_count: 0, slayer_count_original: 0, slayer_target: 0 } }, s.core);
// One charge left: the first cast empties it, as the last of 2,500 does.
const emptyTrident = (s) => s.player.getEquipment().getItems()[s.core.Equipment.WEAPON_SLOT].setMetaValue("trident-charges", 1);
for (const [what, id, spoil] of [
  ["with a trident that runs empty, at the Kraken", "kraken", emptyTrident],
  ["without a Slayer task, at the Kraken", "kraken", noTask],
  ["without a Slayer task, at the Thermonuclear smoke devil", "thermonuclear-smoke-devil", noTask],
]) {
  test(`it gives up on a boss it cannot hurt: ${what}`, async (t) => {
    const params = { boss: id, skill: "expert" };
    const s = await bossScenario(t, { ...FIGHTS[id], seed: 1, params });
    spoil(s);
    const run = await s.runScript("boss_fighter", params, { maxTicks: 4000 });
    assert.equal(run.status, "finished", `${run.why ?? ""} ${run.logs.slice(-3).join("; ")}`);
    assert.ok(run.logs.includes("Leaving: nothing it does hurts this boss"), run.logs.join("; "));
    assert.ok(!run.logs.some((line) => /^Kill/.test(line)));
  });
}

test("a whole trip: from Keldagrim by boat to Weiss and through its salt mine to the Phantom Muspah, home and back", async (t) => {
  const food = await twoTrips(t, "phantom-muspah", { at: [2837, 10207], minFood: 15, maxTicks: 6000, passes: [[2837, 10207]] });
  assert.deepEqual(food, [18, 18]);
});

test("a whole trip: from Mount Karuulm's bank down the elevator and through the pipe to the Alchemical Hydra, home and back", async (t) => {
  const food = await twoTrips(t, "alchemical-hydra", { at: [1324, 3824], minFood: 19, passes: [[1324, 3824]] });
  assert.deepEqual(food, [20, 20]);
});

test("a whole trip: from Edgeville through the Abyss to the Abyssal Sire, home by its appendage and back", async (t) => {
  const food = await twoTrips(t, "abyssal-sire", { at: [3094, 3492], minFood: 18, passes: [[3094, 3492], [3106, 3559]] });
  assert.deepEqual(food, [19, 19]);
});

test("a boss that wants a Slayer task: without one the player is told, walks out and stops", async (t) => {
  const params = { boss: "abyssal-sire", skill: "expert", kills: 1 };
  const s = await bossScenario(t, { ...FIGHTS["abyssal-sire"], seed: 2, params });
  applySetup(s.player, { varps: { slayer_count: 0 } }, s.core);
  const run = await s.runScript("boss_fighter", params, { maxTicks: 400 });
  assert.equal(run.status, "finished", run.why);
  assert.ok(run.logs.some((line) => /without its Slayer task/.test(line)), run.logs.join("; "));
});

test("the Abyssal Sire from a tired start, as after the walk there: no run energy and no Prayer left", async (t) => {
  const params = { boss: "abyssal-sire", skill: "expert", kills: 1, mistakePercent: 0 };
  const s = await bossScenario(t, { ...FIGHTS["abyssal-sire"], seed: 4, params });
  s.player.setRunEnergy(0);
  s.player.getSkillManager().setCurrentLevels(s.core.Skill.PRAYER, 0);
  const run = await s.runScript("boss_fighter", params, { maxTicks: 1500 });
  assert.equal(run.status, "finished", run.why);
  assert.ok(run.logs.some((line) => /^Kill 1/.test(line)) && !run.logs.some((line) => /^Died/.test(line)), run.logs.join("; "));
});

test("a whole trip: from the Shantay Pass down two ropes of its own to the Kalphite Queen, home and back", async (t) => {
  const food = await twoTrips(t, "kalphite-queen", { at: [3308, 3120], minFood: 12, maxTicks: 5000, passes: [[3308, 3120], [3304, 3117]] });
  assert.deepEqual(food, [13, 13]);
});

test("the Revenant maledictus: from its chamber, a kill behind it, back to the orks at the other end of the caves", async (t) => {
  const params = { boss: "revenant-maledictus", skill: "expert", mistakePercent: 0 };
  const s = await bossScenario(t, { ...FIGHTS["revenant-maledictus"], at: [3238, 10203], seed: 2, params });
  const run = await s.runScript("boss_fighter", params, {
    maxTicks: 400,
    until: (sdk) => {
      const me = sdk.client.read.getPlayer();
      return sdk.client.read.getNearbyNpcs({ radius: 25 }).some((npc) => npc.index === me.targetIndex && npc.name === "Revenant ork");
    },
  });
  assert.equal(run.reached, true, run.why);
});

test("the Revenant maledictus: orks until the caves say it has come, then straight to its chamber, and out by the stairs", async (t) => {
  const { state, SPAWNS } = require("../plugins/npcs/revenants/Maledictus.Revenants");
  const params = { boss: "revenant-maledictus", skill: "expert", kills: 1 };
  const s = await bossScenario(t, { ...FIGHTS["revenant-maledictus"], seed: 2, params });
  const orks = new Set();
  let others = 0;
  let orksOnceUp = 0;
  let up = null;
  const run = await s.runScript("boss_fighter", params, {
    maxTicks: 4000,
    until: (sdk) => {
      const me = sdk.client.read.getPlayer();
      const target = sdk.client.read.getNearbyNpcs({ radius: 25 }).find((npc) => npc.index === me.targetIndex);
      const wasUp = up !== null;
      if (state.boss) up ??= state.boss.getLocation().clone();
      if (target?.name === "Revenant ork") {
        orks.add(target.index);
        if (wasUp && state.boss && me.y > 10110) orksOnceUp += 1;
      } else if (target && target.name !== "Revenant maledictus") others += 1;
      return false;
    },
  });
  assert.equal(run.status, "finished", run.why);
  assert.ok(orks.size > 0, "it fought orks first");
  assert.ok(SPAWNS.some(({ x, y }) => x === up.getX() && y === up.getY()), "it came up in one of its chambers");
  assert.equal(others, 0, "nothing else on the way");
  assert.ok(orksOnceUp <= 5, `it let go of the ork as it heard: ${orksOnceUp} ticks`);
  assert.ok(run.logs.some((line) => /^Kill 1/.test(line)));
  assert.ok(s.sdk.client.read.getPlayer().y < 10000, "out of the caves");
});

test("Zalcano: from Prifddinas to her prison, each on a tile of its own, home for food and back", async (t) => {
  let shared = 0;
  let worked = 0;
  const food = await twoTrips(t, "zalcano", { at: [3295, 6059], minFood: 7, maxTicks: 5000, onTick: (sdk) => {
    const me = sdk.client.read.getPlayer();
    const { rock, furnace, altar } = sdk.data.server.bossFight("Zalcano").tephra;
    const beside = ({ x, y }, size) => me.x >= x - 1 && me.x <= x + size && me.y >= y - 1 && me.y <= y + size;
    if (me.targetIndex >= 0 || !me.animation || me.animation < 0 || !sdk.client.read.getNearbyLocs({ radius: 6 }).some((loc) => [rock, furnace, altar].some(({ id, size }) => loc.id === id && beside(loc, size)))) return;
    worked += 1;
    if (sdk.client.read.getNearbyPlayers({ radius: 5 }).some((other) => other.x === me.x && other.y === me.y)) shared += 1;
  } });
  assert.equal(food[1], food[0], "it packed the trip it set out with again");
  assert.ok(worked > 50 && shared < worked * 0.1, `${shared} of ${worked} ticks on another's tile`);
});

test("Zalcano's ore: a golem before anything, some kept for the next one, and her armour finished with the last of it", async (t) => {
  const { decide } = require("../plugins/bots/bot-scripts/boss-fighter/Tephra.BotScripts");
  const s = await bossScenario(t, { ...FIGHTS.zalcano, seed: 1, params: { boss: "zalcano", skill: "expert" } });
  const boss = bossTable(s.sdk.data, "zalcano");
  const { rock, furnace, altar, fallen } = boss.tephra;
  const locs = [{ id: rock.id, x: 3025, y: 6057 }, { id: furnace.id, x: 3041, y: 6048 }, { id: altar.id, x: 3023, y: 6048 }];
  const her = { index: 1, id: 9049, x: 3031, y: 6048, size: 5, hitpoints: 300 };
  const at = (visit, seen) => decide(boss, visit, { me: { x: 3028, y: 6050, z: 0 }, body: her, golems: [], locs, dropped: [], free: 10, players: 1, tick: 1, skill: { picksStyle: true }, ...seen, bag: { ore: 0, refined: 0, imbued: 0, ...seen.bag } });
  const visit = {};
  const golem = { index: 2, x: 3033, y: 6060 };
  assert.equal(at(visit, {}).kind, "mine");
  assert.equal(at(visit, { free: 0, bag: { ore: 20 } }).kind, "refine");
  assert.equal(at(visit, { bag: { refined: 20 } }).kind, "imbue");
  assert.deepEqual(at(visit, { bag: { refined: 3, imbued: 9 }, golems: [golem] }).npc, golem);
  assert.equal(at(visit, { bag: { imbued: 6 } }).kind, "throw");
  assert.equal(at(visit, { bag: { imbued: 5 } }).kind, "mine", "the last few are for the golems");
  assert.equal(at(visit, { bag: { imbued: 5 }, body: { ...her, hitpoints: 30 } }).kind, "throw", "unless they finish her armour");
  assert.equal(at(visit, { dropped: [{ x: 3030, y: 6050, id: 1 }] }).kind, "take");
  assert.deepEqual([at(visit, { bag: { imbued: 9 }, body: { ...her, id: fallen } })].map(({ kind, option }) => [kind, option]), [["chip", "Mine"]]);
});

/** The lines of the game that tell of a kill or the way to it, as a stranger beside the fighter could type them. */
const CUES = {
  nex: ({ coven }) => [coven.phases[1].says, coven.dying.says],
  "tzkal-zuk": ({ horde }) => [`${horde.over}: 1.`],
};
for (const [id, name] of [["nex", "Nex"], ["tzkal-zuk", "TzKal-Zuk"]]) test(`${id}: a stranger who types what the game says at a kill makes none`, async (t) => {
  const { maxTicks, team, ...setup } = FIGHTS[id];
  const params = { boss: id, skill: "expert", kills: 1, mistakePercent: 0, party: 1 };
  const s = await bossScenario(t, { ...setup, seed: 3, params, respawns: false });
  const lines = CUES[id](bossFight(name));
  const heard = () => lines.every((line) => s.sdk.client.read.getChat({ types: ["public"] }).some(({ text }) => text === line));
  const run = await s.runScript("boss_fighter", params, { maxTicks: 150, until: () => {
    for (const line of lines) s.player.getPacketSender().sendPublicChat(line, "Stranger", 1999);
    return false;
  } });
  assert.ok(heard(), "the player hears them");
  assert.ok(!run.logs.some((line) => line.startsWith("Kill")), run.logs.join("; "));
  s.clear();
});

test("whatever the fighter reads in the chat, it reads of the game's own lines, or says that it listens to players: anyone can type the rest", () => {
  const root = path.join(__dirname, "../plugins/bots/bot-scripts");
  const files = [path.join(root, "BossFighter.script.js"), ...fs.readdirSync(path.join(root, "boss-fighter"), { recursive: true }).filter((file) => file.endsWith(".js")).map((file) => path.join(root, "boss-fighter", file))];
  const open = files.flatMap((file) => fs.readFileSync(file, "utf8").split("\n").filter((line) => line.includes("getChat(") && !/types: \["(game"|public"\])/.test(line)).map((line) => `${path.basename(file)}: ${line.trim()}`));
  assert.deepEqual(open, []);
});

for (const id of ["vardorvis", "duke-sucellus", "leviathan", "the-whisperer"]) {
  test(`${id}: with an awakener's orb in its bag, looted before, it still fights the ordinary boss`, async (t) => {
    const { kills = 1, maxTicks = 1500, ...setup } = FIGHTS[id];
    const params = { boss: id, skill: "expert", kills, mistakePercent: 0 };
    const s = await bossScenario(t, { ...setup, seed: 2, params, respawns: false });
    const orb = s.core.ItemDefinition.forName?.("Awakener's orb")?.getId() ?? 28334;
    const bag = s.player.getInventory();
    bag.deleteNumber(s.sdk.client.read.getInventory().find(({ name }) => name === "Shark").id, 1);
    bag.adds(orb, 1);
    const run = await s.runScript("boss_fighter", params, { maxTicks });
    s.clear();
    assert.ok(run.logs.some((line) => line.startsWith("Kill 1:")), `${run.status} ${run.error ?? ""} ${run.logs.join("; ")}`);
    assert.ok(bag.getAmount(orb) >= 1, "the orb is not used up"); // more if the boss dropped one
  });
}
