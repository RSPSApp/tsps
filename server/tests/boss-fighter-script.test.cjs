// Run after `yarn build`: node --test tests/boss-fighter-script.test.cjs
//
// The boss_fighter bot script: its rules over plain data (cues, dodging, leaving, skill), then real Scurrius fights
// in the headless world (tests/helpers/scenario.cjs) with the kits its default plan gives.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario: world } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Cues = require("../plugins/bots/bot-scripts/boss-fighter/Cues.BotScripts");
const Supplies = require("../plugins/bots/bot-scripts/boss-fighter/Supplies.BotScripts");
const { reasonToLeave } = require("../plugins/bots/bot-scripts/boss-fighter/Fight.BotScripts");
const { skillOf } = require("../plugins/bots/bot-scripts/boss-fighter/Skill.BotScripts");
const { BOSSES, bossTable } = require("../plugins/bots/bot-scripts/BossFighter.script");
const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");
const scurrius = bossTable({ server: DataServer, db: { monsters: () => [{ size: 3, attackTypes: [] }] } }, "scurrius");
const Lair = require("../plugins/bosses/scurrius/Common.Scurrius");
const defaultPlan = require("../plugins/bots/plans/default/default-boss_fighter.json");

const SHARP = { reactionTicks: [0, 0], mistakePercent: 0 };
const never = () => 0.999;
const MAGIC = Lair.GFX.magicProjectile;
const RANGED = Lair.GFX.rangedProjectile;
const seen = (tick, projectiles = [], graphics = []) => ({ tick, myIndex: 1, projectiles, graphics });
const shower = (tick, ...tiles) => tiles.map(([x, y]) => ({ id: Lair.GFX.debris, x, y, z: 0, tick }));

test("the boss table names the game's own ids, tiles and minions", () => {
  assert.equal(scurrius.projectiles[MAGIC].style, "magic");
  assert.equal(scurrius.projectiles[RANGED].style, "ranged");
  assert.ok(scurrius.fallingGraphics[Lair.GFX.debris]);
  for (const edge of ["minX", "maxX", "minY", "maxY"]) {
    assert.equal(scurrius.lair[edge], Lair.LAIR[edge]);
    assert.equal(scurrius.floor[edge], Lair.FLOOR[edge]);
  }
  assert.deepEqual([scurrius.entrance.tile.x, scurrius.entrance.tile.y], Lair.OUTSIDE_TILE.slice(0, 2));
});

test("a boss's own file holds only the player's choices: what the boss does is sdk.data's", () => {
  const choices = new Set(["id", "name", "npc", "safeHitpoints", "alwaysLoot"]);
  for (const boss of Object.values(BOSSES)) {
    assert.deepEqual(Object.keys(boss).filter((key) => !choices.has(key)), [], boss.id);
    const fight = DataServer.bossFight(boss.npc);
    for (const fact of ["lair", "entrance", "bank", "restingStyle"]) assert.notEqual(fight[fact], undefined, `${boss.id}: ${fact}`);
  }
});

test("cues: protects from the next attack to land, through its landing tick, then from melee again", () => {
  const memory = Cues.newMemory();
  const flying = [{ id: MAGIC, tick: 100, target: { index: 1 } }, { id: RANGED, tick: 103, target: { index: 1 } }, { id: RANGED, tick: 100, target: { index: 2 } }];
  Cues.remember(memory, scurrius, seen(103, flying), SHARP, never);
  assert.equal(memory.attacks.length, 2, "another player's projectile is not mine");
  assert.equal(Cues.incomingStyle(memory, scurrius, 104), "magic");
  assert.equal(Cues.incomingStyle(memory, scurrius, 105), "ranged");
  assert.equal(Cues.incomingStyle(memory, scurrius, 108), "melee");
  Cues.remember(memory, scurrius, seen(104, flying), SHARP, never);
  assert.equal(memory.attacks.length, 2, "a cue is remembered once");
});

test("cues: a slow player notices late, a mistake is never noticed", () => {
  const late = Cues.newMemory();
  Cues.remember(late, scurrius, seen(100, [{ id: MAGIC, tick: 100 }]), { reactionTicks: [3, 3], mistakePercent: 0 }, never);
  assert.equal(Cues.incomingStyle(late, scurrius, 102), "melee");
  assert.equal(Cues.incomingStyle(late, scurrius, 103), "magic");
  const missed = Cues.newMemory();
  Cues.remember(missed, scurrius, seen(100, [{ id: MAGIC, tick: 100 }]), { reactionTicks: [0, 0], mistakePercent: 100 }, never);
  assert.equal(Cues.incomingStyle(missed, scurrius, 104), "melee");
});

test("dodging: steps to the nearest clear tile in reach of the boss, and stays put on a safe tile", () => {
  const corner = { x: 3297, y: 9866 };
  const me = { x: 3296, y: 9867, z: 0 };
  const memory = Cues.newMemory();
  Cues.remember(memory, scurrius, seen(100, [], shower(100, [3296, 9867], [3296, 9868])), SHARP, never);
  const look = { tick: 100, me, corner, reach: 1, blocked: () => false };
  assert.deepEqual(Cues.dodgeTile(memory, scurrius, look), { x: 3296, y: 9866, z: 0 });
  assert.equal(Cues.dodgeTile(memory, scurrius, { ...look, me: { x: 3296, y: 9866, z: 0 } }), null);
  assert.equal(Cues.dodgeTile(memory, scurrius, { ...look, blocked: () => true }), null, "nowhere to go");
});

test("dodging: with no clear tile in reach it fights on and leaves at the last moment", () => {
  const corner = { x: 3297, y: 9866 };
  const me = { x: 3296, y: 9867, z: 0 };
  const memory = Cues.newMemory();
  Cues.remember(memory, scurrius, seen(100, [], shower(100, [3296, 9867])), SHARP, never);
  const look = { me, corner, reach: 1, blocked: (tile) => Cues.inReach(tile, corner, scurrius.size, 1) };
  assert.equal(Cues.dodgeTile(memory, scurrius, { ...look, tick: 105 }), null);
  const tile = Cues.dodgeTile(memory, scurrius, { ...look, tick: 109 - Cues.LAST_MOMENT_TICKS });
  assert.ok(tile);
  assert.ok(Cues.distanceTo(tile, corner, scurrius.size).tiles > 0, "never under the boss");
});

test("leaving: in danger without food at once, otherwise between kills once the loot is up", () => {
  const calm = { fighting: false, looting: false, hurt: false, food: 10, minFood: 4, enoughKills: false };
  assert.equal(reasonToLeave(calm), null);
  assert.equal(reasonToLeave({ ...calm, fighting: true, hurt: true, food: 0 }), "out of food");
  assert.equal(reasonToLeave({ ...calm, fighting: true, food: 1 }), null);
  assert.equal(reasonToLeave({ ...calm, looting: true, food: 1 }), null);
  assert.equal(reasonToLeave({ ...calm, food: 1 }), "supplies are low");
  assert.equal(reasonToLeave({ ...calm, enoughKills: true }), "kills done");
});

test("skill: a plan's reaction and mistakes replace the level's, zero included", () => {
  assert.deepEqual(skillOf({ skill: "average", reactionTicks: 0, mistakePercent: 0 }).reactionTicks, [0, 0]);
  assert.equal(skillOf({ skill: "learner", mistakePercent: 0 }).mistakePercent, 0);
  assert.deepEqual(skillOf({ skill: "learner" }).reactionTicks, [2, 5]);
});

test("cues: a projectile thrown at a tile is stepped out of, over the area it bursts; its flight times the landing", () => {
  const boss = { ...scurrius, projectiles: { 9: { area: 1 } } };
  const memory = Cues.newMemory();
  Cues.remember(memory, boss, seen(100, [{ id: 9, tick: 100, speed: 80, to: { x: 3296, y: 9867 } }]), SHARP, never);
  assert.equal(memory.attacks.length, 0);
  assert.equal(Cues.landsOnIn(memory, { x: 3297, y: 9868 }, 100), 3, "80 client cycles are 3 ticks");
  assert.equal(Cues.landsOnIn(memory, { x: 3298, y: 9867 }, 100), null);
  assert.equal(Cues.landsNear(memory, { x: 3299, y: 9867 }, 101, 2), true);
  assert.equal(Cues.landsNear(memory, { x: 3299, y: 9867 }, 104, 2), false, "it has landed");
});

test("leaving: a boss up again at full health is no reason to stay", () => {
  const low = { looting: false, hurt: false, food: 1, minFood: 4, enoughKills: false };
  assert.equal(reasonToLeave({ ...low, fighting: true }), null);
  assert.equal(reasonToLeave({ ...low, fighting: false }), "supplies are low");
  assert.equal(reasonToLeave({ ...low, fighting: true, enoughKills: true }), "kills done");
  assert.equal(reasonToLeave({ ...low, enoughKills: true, looting: true }), null);
});

test("restocking: a part-used potion comes back as a full one", () => {
  const sdk = { client: { read: { getBankItems: () => [{ name: "Prayer potion(4)" }, { name: "Shark" }] } } };
  assert.equal(Supplies.bankName(sdk, "Prayer potion(2)"), "Prayer potion(4)");
  assert.equal(Supplies.bankName(sdk, "Shark"), "Shark");
  assert.equal(Supplies.bankName(sdk, "Lobster"), null);
});

// ---- Real fights -----------------------------------------------------------------------------------------------------------

/** A scenario whose NPCs have the stats they have on a server. */
async function scenario(t, setup) {
  const s = await world(t, setup);
  loadNpcDefinitions();
  return s;
}

const AT_THE_BARS = [3277, 9870];
function kitFor(skill) {
  const { when, ...base } = defaultPlan.rows[0].setup;
  return { ...base, ...when.find((entry) => entry.params.skill === skill).setup };
}
const inLair = ({ x, y }) => x >= scurrius.lair.minX && x <= scurrius.lair.maxX && y >= scurrius.lair.minY && y <= scurrius.lair.maxY;

test("scurrius, private: a non-bot expert gets its kills and walks out alive with its prayers off", async (t) => {
  const s = await scenario(t, { at: AT_THE_BARS, seed: 6, ...kitFor("expert") });
  s.player.setPlayerBot(false); // a script works on anyone's own player
  let lowest = Infinity;
  const prayed = new Set();
  const run = await s.runScript("boss_fighter", { skill: "expert", kills: 2 }, {
    maxTicks: 1000,
    until: (sdk) => { lowest = Math.min(lowest, sdk.client.read.getPlayer().hitpoints); sdk.client.read.getActivePrayers().forEach((name) => prayed.add(name)); return false; },
  });
  assert.equal(run.status, "finished", run.why);
  assert.ok(run.logs.some((line) => line.includes("Kill 2")), run.logs.join("\n"));
  assert.ok(lowest > 30, `fell to ${lowest}`);
  for (const name of ["Piety", "Protect from Melee", "Protect from Magic"]) assert.ok(prayed.has(name), `${name}: ${[...prayed]}`);
  assert.equal(inLair(s.sdk.client.read.getPlayer()), false);
  await s.ticks(2);
  assert.deepEqual(s.sdk.client.read.getActivePrayers(), []);
});

test("scurrius, public: gets a kill in the shared lair", async (t) => {
  const s = await scenario(t, { at: AT_THE_BARS, seed: 5, ...kitFor("average") });
  const run = await s.runScript("boss_fighter", { lair: "public", kills: 1 }, { maxTicks: 2500 });
  assert.equal(run.status, "finished", run.why);
  assert.ok(run.logs.some((line) => line.includes("Kill 1")), run.logs.join("\n"));
});

test("low on food it leaves, packs the same trip again from the bank and goes back in", async (t) => {
  const s = await scenario(t, { at: AT_THE_BARS, seed: 2, ...kitFor("average"), inventory: ["Prayer potion(4)", "Shark", "Shark", "Shark", "Shark", "Shark"] });
  const trip = [];
  let visits = 0, inside = false;
  const run = await s.runScript("boss_fighter", { minFood: 5 }, {
    maxTicks: 2500,
    until: (sdk) => {
      const now = inLair(sdk.client.read.getPlayer());
      if (now && !inside) { visits += 1; trip.push(sdk.client.read.countInventoryItems(/^shark$/i)); }
      inside = now;
      return visits === 2;
    },
  });
  assert.equal(run.reached, true, run.why);
  assert.deepEqual(trip, [5, 5]);
});

test("home hurt, it eats from the bank before it packs, so the trip starts well and with all its food", async (t) => {
  const s = await scenario(t, { at: [3254, 3420], skills: { hitpoints: 99 }, inventory: [], bank: [["Shark", 20], ["Prayer potion(4)", 5]] });
  s.player.setHitpoints(20);
  const run = await s.run((sdk) => Supplies.restock(sdk, [{ name: "Prayer potion(4)", amount: 1 }, { name: "Shark", amount: 5 }]), { maxTicks: 100 });
  assert.deepEqual(run.result, [], run.why);
  const { hitpoints, maxHitpoints } = s.sdk.client.read.getPlayer();
  assert.ok(hitpoints >= maxHitpoints * 0.8, `${hitpoints} of ${maxHitpoints}`);
  assert.equal(s.sdk.client.read.countInventoryItems(/^shark$/i), 5);
});

test("after a death without its gear it stops and says so", async (t) => {
  const s = await scenario(t, { at: AT_THE_BARS, seed: 1, ...kitFor("learner") });
  let died = false;
  const run = await s.runScript("boss_fighter", { skill: "learner" }, {
    maxTicks: 400,
    until: (sdk) => {
      // Sent home without its gear, as a death leaves a player.
      if (!died && inLair(sdk.client.read.getPlayer())) {
        died = true;
        s.player.getEquipment().resetItems().refreshItems();
        s.player.moveTo(new s.core.Location(3222, 3218, 0));
      }
      return false;
    },
  });
  assert.equal(run.status, "finished", run.why);
  assert.ok(run.logs.some((line) => line.includes("grave")), run.logs.join("\n"));
});

test("a death on the way out is a death: it does not go back in without its gear", async (t) => {
  const s = await scenario(t, { at: AT_THE_BARS, seed: 1, ...kitFor("learner") });
  s.player.setPlayerBot(false);
  const worn = [];
  let inside = false, stay = 0;
  const run = await s.runScript("boss_fighter", { skill: "learner" }, {
    maxTicks: 600,
    until: (sdk) => {
      const now = inLair(sdk.client.read.getPlayer());
      if (now && !inside) { worn.push(sdk.client.read.getEquipment().length); stay = 0; }
      inside = now;
      if (!inside || worn.length > 1) return worn.length > 1;
      stay += 1;
      // Hurt and with nothing left to eat it heads for the way out; then the rat king gets it.
      if (stay === 3) { s.player.getInventory().resetItems().refreshItems(); s.player.setHitpoints(20); }
      if (stay === 5) s.player.getCombat().getHitQueue().addPendingDamage([new s.core.HitDamage(99, s.core.HitMask.RED)]);
      return false;
    },
  });
  assert.ok(run.logs.some((line) => line.includes("Leaving: out of food")), run.logs.join("\n"));
  assert.deepEqual(run.logs.filter((line) => line.includes("Died")).map((line) => /Died \(\d+\)/.exec(line)[0]), ["Died (1)"], run.logs.join("\n"));
  assert.equal(worn.length, 1, `went in again wearing ${worn[1]} items`);
  assert.ok(run.logs.some((line) => line.includes("grave")), run.logs.join("\n"));
});

/** The sewers are drawn north of the whole surface. */
const SEWERS_Y = 6400;
for (const [where, when] of [["to the bank", (packed) => !packed], ["back to the lair", (packed, at) => packed && at.y > SEWERS_Y]]) {
  test(`a death on the way ${where}: it does not go in without its gear`, async (t) => {
    const s = await scenario(t, { at: AT_THE_BARS, seed: 2, ...kitFor("average"), onboarded: true, inventory: ["Prayer potion(4)", ...Array(12).fill("Shark")], bank: [["Shark", 50], ["Prayer potion(4)", 10]] });
    s.player.setPlayerBot(false);
    let visits = 0, inside = false, emptied = false, died = false, outside = 0;
    const run = await s.runScript("boss_fighter", {}, {
      maxTicks: 1500,
      until: (sdk) => {
        const now = inLair(sdk.client.read.getPlayer());
        if (now && !inside) visits += 1;
        inside = now;
        if (now && !emptied) { emptied = true; s.player.getInventory().resetItems().refreshItems(); }
        outside = now || !emptied ? 0 : outside + 1;
        const packed = sdk.client.read.countInventoryItems(/^shark$/i) === 12;
        if (!died && outside > 5 && when(packed, sdk.client.read.getPlayer())) {
          died = true;
          s.player.getCombat().getHitQueue().addPendingDamage([new s.core.HitDamage(99, s.core.HitMask.RED)]);
        }
        return visits === 2;
      },
    });
    assert.equal(died, true);
    assert.equal(visits, 1, `went in again wearing ${s.sdk.client.read.getEquipment().length} items`);
    assert.equal(run.status, "finished", run.why);
    assert.equal(run.logs.filter((line) => line.includes("Died")).length, 1, run.logs.join("\n"));
    assert.ok(run.logs.some((line) => line.includes("grave")), run.logs.join("\n"));
  });
}

test("started again with another pack, that is the trip; started again part way through one, the trip stays", async (t) => {
  const bank = [["Shark", 50], ["Monkfish", 50], ["Prayer potion(4)", 10]];
  const s = await scenario(t, { at: AT_THE_BARS, seed: 2, ...kitFor("average"), inventory: ["Prayer potion(4)", ...Array(12).fill("Shark")], bank });
  const fighting = (sdk) => inLair(sdk.client.read.getPlayer());
  const nextTrip = async (params) => {
    let left = false, trip = null;
    const run = await s.runScript("boss_fighter", params, {
      maxTicks: 2500,
      until: (sdk) => {
        if (!fighting(sdk)) left = true;
        else if (left) trip = [/^shark$/i, /^monkfish$/i].map((name) => sdk.client.read.countInventoryItems(name));
        return trip !== null;
      },
    });
    assert.equal(run.reached, true, run.why);
    return trip;
  };
  assert.equal((await s.runScript("boss_fighter", {}, { maxTicks: 200, until: fighting })).reached, true);
  const carry = (name, amount) => {
    s.player.getInventory().resetItems();
    applySetup(s.player, { inventory: Array(amount).fill(name) }, s.core);
  };
  carry("Shark", 2);
  assert.deepEqual(await nextTrip({ minFood: 3 }), [12, 0], "two of its sharks left: the same trip again");
  carry("Monkfish", 10);
  assert.deepEqual(await nextTrip({ minFood: 10 }), [0, 10], "monkfish instead: that is what it packs");
});

test("a run that got its kills, started again as a plan does with little food left, packs the whole trip", async (t) => {
  const s = await scenario(t, { at: AT_THE_BARS, seed: 2, ...kitFor("average"), inventory: ["Prayer potion(4)", ...Array(12).fill("Shark")], bank: [["Shark", 50], ["Prayer potion(4)", 10]] });
  const done = await s.runScript("boss_fighter", { kills: 1 }, { maxTicks: 1500 });
  assert.equal(done.status, "finished", done.why);
  assert.equal(inLair(s.sdk.client.read.getPlayer()), false);
  s.player.getInventory().resetItems();
  applySetup(s.player, { inventory: ["Shark", "Shark"] }, s.core);
  const again = await s.runScript("boss_fighter", { kills: 1 }, { maxTicks: 1500, until: (sdk) => inLair(sdk.client.read.getPlayer()) });
  assert.equal(again.reached, true, again.why);
  assert.equal(s.sdk.client.read.countInventoryItems(/^shark$/i), 12);
});

/** A fighter who packed 12 sharks and a potion and has been in the lair; `carry` and `start` go on from there. */
async function onceInside(t) {
  const s = await scenario(t, { at: AT_THE_BARS, seed: 2, ...kitFor("average"), inventory: ["Prayer potion(4)", ...Array(12).fill("Shark")], bank: [["Shark", 50], ["Prayer potion(4)", 10]] });
  const inside = (sdk) => inLair(sdk.client.read.getPlayer());
  const start = async (params, until) => {
    const run = await s.runScript("boss_fighter", params, { maxTicks: 2500, until });
    assert.equal(run.reached, true, run.why);
  };
  /** Starts it and waits for the next time it goes in, from outside. */
  const goesIn = (params) => { let out = false; return start(params, (sdk) => { out ||= !inside(sdk); return out && inside(sdk); }); };
  const carry = (...inventory) => { s.player.getInventory().resetItems(); applySetup(s.player, { inventory }, s.core); };
  // Without the dose: it may have had a sip by the time it is inside.
  const bag = () => Object.fromEntries(Supplies.packed(s.sdk).map(({ name, amount }) => [name.replace(/\(\d\)$/, ""), amount]));
  await start({}, inside);
  return { s, start, goesIn, carry, bag };
}
const FULL_TRIP = { "Prayer potion": 1, Shark: 12 };

test("started again with all its food but its potion gone and loot in the bag, the next restock packs the trip as it was", async (t) => {
  const { goesIn, start, carry, bag } = await onceInside(t);
  carry(...Array(12).fill("Shark"), "Adamant platebody");
  await start({}, () => true);
  carry("Shark", "Shark", "Adamant platebody");
  await goesIn({ minFood: 3 });
  assert.deepEqual(bag(), FULL_TRIP);
});

test("started again twice before it is back in the lair, it still packs the whole trip", async (t) => {
  const { s, goesIn, start, carry, bag } = await onceInside(t);
  const done = await s.runScript("boss_fighter", { kills: 1 }, { maxTicks: 1500 });
  assert.equal(done.status, "finished", done.why);
  carry(...Array(6).fill("Shark"));
  let ticks = 0;
  await start({ minFood: 4 }, () => ++ticks === 3);
  assert.equal(inLair(s.sdk.client.read.getPlayer()), false);
  // The next restock is the one after this trip.
  await goesIn({ minFood: 4 });
  carry("Shark");
  await goesIn({ minFood: 4 });
  assert.deepEqual(bag(), FULL_TRIP);
});

test("a restock broken off is finished first", async (t) => {
  const { goesIn, start, carry, bag } = await onceInside(t);
  carry("Shark");
  await start({ minFood: 3 }, (sdk) => sdk.client.read.isBankOpen?.() ?? sdk.client.read.getBankItems().length > 0);
  carry(...Array(8).fill("Shark"));
  await goesIn({ minFood: 3 });
  assert.deepEqual(bag(), FULL_TRIP);
});

test("with no food it says what to pack instead of setting out", async (t) => {
  const s = await scenario(t, { at: AT_THE_BARS, equipment: ["Rune scimitar"] });
  const run = await s.runScript("boss_fighter", {}, { maxTicks: 20 });
  assert.equal(run.status, "finished", run.why);
  assert.ok(run.logs.some((line) => line.includes("food")), run.logs.join("\n"));
});
