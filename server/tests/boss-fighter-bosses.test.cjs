// Run after `yarn build`: node --test tests/boss-fighter-bosses.test.cjs
//
// Every boss of the boss_fighter script against the bar it has to clear (docs/bot-coverage.json): the kit the default
// plan gives an expert wins at least 8 of 10 seeded fights with the real boss, in and out alive.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { bossScenario, seededFights } = require("./helpers/seeded-fights.cjs");
const { BOSSES, bossTable } = require("../plugins/bots/bot-scripts/BossFighter.script");

// Where the fight starts, and the NPC id of a boss that npc-spawns.json places (a lair of its own spawns its own).
const FIGHTS = {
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
async function twoTrips(t, id, { at, minFood, maxTicks = 4000 }) {
  const params = { boss: id, skill: "expert", minFood };
  const s = await bossScenario(t, { at, seed: 3, params, boss: FIGHTS[id].boss });
  const { lair } = bossTable(s.sdk.data, id);
  const food = [];
  let inside = false;
  const run = await s.runScript("boss_fighter", params, {
    maxTicks,
    until: (sdk) => {
      const { x, y } = sdk.client.read.getPlayer();
      const now = x >= lair.minX && x <= lair.maxX && y >= lair.minY && y <= lair.maxY;
      if (now && !inside) food.push(sdk.client.read.countInventoryItems(/^shark$/i));
      inside = now;
      return food.length === 2;
    },
  });
  assert.equal(run.reached, true, run.why);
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

test("Bryophyta: called back from her chest, kill after kill, her growthlings pruned with the axe it carries", async (t) => {
  const params = { boss: "bryophyta", skill: "expert", kills: 3 };
  const s = await bossScenario(t, { ...FIGHTS.bryophyta, seed: 2, params });
  const run = await s.runScript("boss_fighter", params, { maxTicks: 1500 });
  assert.equal(run.status, "finished", run.why);
  assert.ok(run.logs.some((line) => /Kill 3:/.test(line)));
  assert.ok(s.sdk.client.read.getEquipment().some((item) => item.name === "Abyssal whip"), "its own weapon is back in hand");
});
