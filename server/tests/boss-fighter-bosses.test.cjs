// Run after `yarn build`: node --test tests/boss-fighter-bosses.test.cjs
//
// Every boss of the boss_fighter script against the bar it has to clear (docs/bot-coverage.json): the kit the default
// plan gives an expert wins at least 8 of 10 seeded fights with the real boss, in and out alive.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { bossScenario, seededFights } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { ANIMATION } = require("../plugins/quests/quests/IdesOfMilk.Quest");
const { inLair } = require("../plugins/bots/bot-scripts/boss-fighter/Fight.BotScripts");
const { BOSSES, bossTable } = require("../plugins/bots/bot-scripts/BossFighter.script");

// Where the fight starts, and the NPC id of a boss that npc-spawns.json places (a lair of its own spawns its own).
const FIGHTS = {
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

for (const [id, fight] of Object.entries(FIGHTS)) {
  test(`${id}: the expert kit wins at least 8 of 10 seeded fights`, async (t) => {
    const { won, lines } = await seededFights(t, { ...fight, params: { boss: id } });
    assert.ok(won >= 8, `won ${won} of 10\n${lines.join("\n")}`);
  });
}

/** Runs a boss's trips from its bank until the bot has gone in a second time; the food it had each time. */
async function twoTrips(t, id, { at, minFood, maxTicks = 4000, passes = [], skill = "expert" }) {
  const params = { boss: id, skill, minFood };
  const s = await bossScenario(t, { at, seed: 3, params, boss: FIGHTS[id].boss, passes });
  const table = bossTable(s.sdk.data, id);
  const food = [];
  let inside = false;
  const run = await s.runScript("boss_fighter", params, {
    maxTicks,
    until: (sdk) => {
      const now = inLair(sdk, table);
      if (now && !inside) food.push(sdk.client.read.countInventoryItems(/^(shark|swordfish)$/i));
      inside = now;
      return food.length === 2;
    },
  });
  assert.equal(run.reached, true, run.why);
  assert.deepEqual(run.logs.map(String).filter((line) => /ran short/.test(line)), [], "the kit's bank restocks everything it packs");
  return food;
}

test("a whole trip: from Edgeville to the King Black Dragon, home poisoned, packed again and back", async (t) => {
  assert.equal((await twoTrips(t, "king-black-dragon", { at: [3094, 3492], minFood: 17 }))[1], 18, "it packed the trip it set out with again");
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
  const params = { boss: "brutus", skill: "expert", kills: 4, reactionTicks: 0, mistakePercent: 0 };
  const s = await bossScenario(t, { ...FIGHTS.brutus, seed: 1, params });
  applySetup(s.player, { equipment: ["Bronze dagger"], skills: { attack: 60, strength: 40 } }, s.core);
  const specials = new Set();
  let hitpoints = 99, heavy = 0;
  const run = await s.runScript("boss_fighter", params, {
    maxTicks: 1500,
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
