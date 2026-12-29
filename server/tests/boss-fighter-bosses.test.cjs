// Run after `yarn build`: node --test tests/boss-fighter-bosses.test.cjs
//
// Every boss of the boss_fighter script against the bar it has to clear (docs/bot-coverage.json): the kit the default
// plan gives an expert wins at least 8 of 10 seeded fights with the real boss, in and out alive.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { bossScenario, seededFights } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { ANIMATION } = require("../plugins/quests/quests/IdesOfMilk.Quest");
const { inLair } = require("../plugins/bots/bot-scripts/boss-fighter/Fight.BotScripts");
const { BOSSES, bossTable } = require("../plugins/bots/bot-scripts/BossFighter.script");

const { _test: crab } = require("../plugins/bosses/GemstoneCrab.plugin");
/** Each fight has a crab just risen at one of its mines, not one the last fight left half way through its time. */
function freshCrab({ World }) {
  if (crab.state.crab) World.getNpcs().remove(crab.state.crab);
  if (crab.state.shell) crab.removeShell();
  crab.state.burrow = null;
  crab.spawnCrab();
}

// Where the fight starts, and the NPC id of a boss that npc-spawns.json places (a lair of its own spawns its own).
const FIGHTS = {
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
  test(`${id}: the expert kit wins at least 8 of 10 seeded fights`, async (t) => {
    const { kills = 1, ...setup } = fight;
    const { won, lines } = await seededFights(t, { ...setup, params: { boss: id, kills } });
    assert.ok(won >= 8, `won ${won} of 10\n${lines.join("\n")}`);
  });
}

/** Runs a boss's trips from its bank until the bot has gone in a second time; the food it had each time. */
async function twoTrips(t, id, options) {
  const { minFood, skill = "expert" } = options;
  // The way there, the bank and the way back are what is tested: no missed cue decides it (the fights above keep theirs).
  const params = { boss: id, skill, minFood, mistakePercent: 0 };
  let trips = await setOut(t, id, params, options);
  // The best kit still loses a fight now and then, which says nothing about the way.
  if (trips.run.logs.some((line) => /^Died/.test(line))) trips = await setOut(t, id, params, options);
  assert.equal(trips.run.reached, true, trips.run.why);
  assert.deepEqual(trips.run.logs.map(String).filter((line) => /ran short/.test(line)), [], "the kit's bank restocks everything it packs");
  return trips.food;
}

async function setOut(t, id, params, { at, maxTicks = 4000, passes = [], onTrip = () => {}, onTick = () => {} }) {
  const s = await bossScenario(t, { at, seed: 3, params, boss: FIGHTS[id].boss, lair: FIGHTS[id].lair, squad: FIGHTS[id].squad, world: FIGHTS[id].world, passes });
  const table = bossTable(s.sdk.data, id);
  const food = [];
  let inside = false;
  const run = await s.runScript("boss_fighter", params, {
    maxTicks,
    until: (sdk) => {
      onTick(sdk);
      const now = inLair(sdk, table);
      if (now && !inside) {
        food.push(sdk.client.read.countInventoryItems(/^(shark|swordfish)$/i));
        onTrip(sdk);
      }
      inside = now;
      return food.length === 2;
    },
  });
  return { run, food };
}

test("a whole trip: from Edgeville to the King Black Dragon, home poisoned, packed again and back", async (t) => {
  assert.equal((await twoTrips(t, "king-black-dragon", { at: [3094, 3492], minFood: 17 }))[1], 18, "it packed the trip it set out with again");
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
