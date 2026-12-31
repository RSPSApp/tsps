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
const Phases = require("../plugins/bots/bot-scripts/boss-fighter/Phases.BotScripts");
const Supplies = require("../plugins/bots/bot-scripts/boss-fighter/Supplies.BotScripts");
const { DONE, attackDue, leavesBelow, look, newVisit, nextOfSquad, reasonToLeave } = require("../plugins/bots/bot-scripts/boss-fighter/Fight.BotScripts");
const { skillOf } = require("../plugins/bots/bot-scripts/boss-fighter/Skill.BotScripts");
const { BOSSES, bossTable, script, teleportThere } = require("../plugins/bots/bot-scripts/BossFighter.script");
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
  const choices = new Set(["id", "name", "npc", "safeHitpoints", "alwaysLoot", "leaves", "keepFood", "delves"]);
  for (const boss of Object.values(BOSSES)) {
    assert.deepEqual(Object.keys(boss).filter((key) => !choices.has(key)), [], boss.id);
    const fight = DataServer.bossFight(boss.npc);
    for (const fact of ["entrance", "bank", "restingStyle"]) assert.notEqual(fight[fact], undefined, `${boss.id}: ${fact}`);
    assert.ok(fight.lair ?? fight.lairs, `${boss.id}: lair`);
    for (const name of boss.leaves ?? []) assert.ok(fight.minions.includes(name), `${boss.id} has a minion ${name}`);
  }
});

test("it leaves with the food its way home costs, but a small bag does not turn it round at the door", () => {
  const kings = BOSSES["dagannoth-kings"], below = (minFood, packedFood, boss = kings) => leavesBelow({ params: { minFood }, state: { packedFood } }, boss);
  assert.equal(below(4, 17), 8);
  assert.equal(below(12, 17), 12, "the run's own minFood counts where it is more");
  assert.equal(below(4, 10), 5);
  assert.equal(below(4, 17, BOSSES.scurrius), 4);
});

test("Skotizo: sdk.data lists all his minions, and the script goes for his altars alone", () => {
  assert.deepEqual(DataServer.bossFight("Skotizo").minions, ["Awakened Altar", "Reanimated demon spawn", "Dark Ankou"]);
  assert.deepEqual(bossTable({ server: DataServer, db: { monsters: () => [{ size: 3, attackTypes: [] }] } }, "skotizo").minions, ["Awakened Altar"]);
});

test("cues: protects from the next attack to land, on its landing tick already from the one after it, then from melee again", () => {
  const memory = Cues.newMemory();
  const flying = [{ id: MAGIC, tick: 100, target: { index: 1 } }, { id: RANGED, tick: 103, target: { index: 1 } }, { id: RANGED, tick: 100, target: { index: 2 } }];
  Cues.remember(memory, scurrius, seen(103, flying), SHARP, never);
  assert.equal(memory.attacks.length, 2, "another player's projectile is not mine");
  assert.equal(Cues.incomingStyle(memory, scurrius, 103), "magic");
  // It lands now: a prayer clicked now is up for the tick after.
  assert.equal(Cues.incomingStyle(memory, scurrius, 104), "ranged");
  assert.equal(Cues.incomingStyle(memory, scurrius, 107), "ranged", "nothing after it: no reason to change yet");
  assert.equal(Cues.incomingStyle(memory, scurrius, 108), "melee");
  Cues.remember(memory, scurrius, seen(104, flying), SHARP, never);
  assert.equal(memory.attacks.length, 2, "a cue is remembered once");
});

test("cues: of two attacks that land together the harder is prayed against", () => {
  const boss = { ...scurrius, projectiles: { 1: { style: "ranged", hits: 30, landsAfter: 3 }, 2: { style: "magic", hits: 50, landsAfter: 3 } } };
  for (const ids of [[1, 2], [2, 1]]) {
    const memory = Cues.newMemory();
    Cues.remember(memory, boss, seen(100, ids.map((id) => ({ id, tick: 100, target: { index: 1 } }))), SHARP, never);
    assert.equal(Cues.incomingStyle(memory, boss, 101), "magic", String(ids));
  }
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
  assert.equal(reasonToLeave({ ...calm, fighting: true, hurt: true, food: 0, nearly: true }), null, "a boss about to fall is finished first");
  assert.equal(reasonToLeave({ ...calm, fighting: true, food: 1 }), null);
  assert.equal(reasonToLeave({ ...calm, looting: true, food: 1 }), null);
  assert.equal(reasonToLeave({ ...calm, food: 1 }), "supplies are low");
  assert.equal(reasonToLeave({ ...calm, enoughKills: true }), "kills done");
  assert.equal(reasonToLeave({ ...calm, full: true }), "the bag is full");
  assert.equal(reasonToLeave({ ...calm, full: true, fighting: true }), null);
  assert.equal(reasonToLeave({ ...calm, ammoLow: true }), "ammunition is low");
  assert.equal(reasonToLeave({ ...calm, ammoLow: true, fighting: true }), null);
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

test("cues: a boss's wind-up: the tiles before it, or all it charges over, by where the player stood when it began", () => {
  const boss = { ...scurrius, size: 3, animations: { 1: { shape: "front", landsAfter: 4 }, 2: { shape: "dash", length: 4, landsAfter: 3 }, 3: { style: "magic", landsAfter: 2 } } };
  const winds = (animation, me) => {
    const memory = Cues.newMemory();
    const bodies = [{ index: 7, animation, animationTick: 100, x: 10, y: 10 }];
    Cues.remember(memory, boss, { ...seen(100), me, bodies }, SHARP, never);
    Cues.remember(memory, boss, { ...seen(101), me: { x: 0, y: 0 }, bodies }, SHARP, never);
    return memory;
  };
  const tiles = (memory) => [...memory.falling[0].tiles].sort();
  assert.deepEqual(tiles(winds(1, { x: 11, y: 13 })), ["10,13", "11,13", "12,13"], "straight north of it");
  assert.deepEqual(tiles(winds(1, { x: 13, y: 12 })), ["11,13", "12,13", "13,11", "13,12", "13,13"], "over its corner");
  const charge = winds(2, { x: 11, y: 9 });
  assert.equal(charge.falling.length, 1, "a wind-up is seen once");
  assert.equal(Cues.landsOnIn(charge, { x: 12, y: 6 }, 100), 3);
  assert.equal(Cues.landsOnIn(charge, { x: 13, y: 8 }, 100), null, "beside its path");
  assert.equal(Cues.landsOnIn(charge, { x: 11, y: 5 }, 100), null, "past its end");
  assert.equal(Cues.incomingStyle(winds(3, { x: 11, y: 9 }), boss, 101), "magic");
});

test("cues: a pool on the floor hurts at once: stepped out of, and never stepped into", () => {
  const boss = { ...scurrius, size: 1, floor: { minX: 0, maxX: 2, minY: 0, maxY: 0 } };
  const memory = Cues.newMemory();
  const me = { x: 1, y: 0 };
  Cues.remember(memory, boss, { ...seen(100), pools: [{ x: 1, y: 0 }, { x: 0, y: 0 }] }, SHARP, never);
  assert.equal(Cues.landsOnIn(memory, me, 100), 0);
  assert.deepEqual(Cues.dodgeTile(memory, boss, { tick: 100, me, corner: null, reach: 1, blocked: () => false }), { x: 2, y: 0, z: undefined });
  Cues.remember(memory, boss, seen(101), SHARP, never);
  assert.equal(Cues.landsOnIn(memory, me, 101), null, "gone with the pool");
});

test("started again right after a death with the same gear on, it throws away what the service holds; at any other time it leaves it", () => {
  const start = (state, tick, worn = ["Whip"]) => {
    const read = { tick: () => tick, getEquipment: () => worn.map((name) => ({ name, count: 1 })), getInventory: () => [], inventory: () => [], self: () => 1,
      getPlayer: () => ({ x: 3200, y: 3200, z: 0 }), getTemplateTile: () => null, getChat: () => [] };
    const sdk = { client: { read }, data: { server: DataServer, db: { monsters: () => [{ size: 4, attackTypes: [] }] } } };
    script.onStart({ sdk, state, params: { boss: "grotesque-guardians", skill: "expert", minFood: 4 } });
    return state.belongings;
  };
  assert.equal(start({ lastDeath: 100, worn: ["Whip"] }, 130), "discard");
  assert.equal(start({ lastDeath: 100, worn: ["Whip"] }, 1000), null, "long ago: those may be the player's own things");
  assert.equal(start({ lastDeath: 100, worn: ["Whip", "Helm"] }, 130), null, "without its gear nothing is thrown away");
  assert.equal(start({}, 130), null);
});

test("a death in a raid that was gone on from is not counted again outside", async () => {
  const task = (name) => script.tasks.find((each) => each.name === name);
  const chat = [{ type: "game", text: "Oh dear, you are dead!", serial: 7 }];
  const client = { read: { getChat: () => chat, getActivePrayers: () => [], getEquipment: () => [], getInventory: () => [], self: () => 1, tick: () => 100 }, queries: {}, actions: { waitForTicks: async () => {} }, write: {} };
  const state = { boss: {}, visit: { ...newVisit(), leaving: DONE }, diedAt: null, deathSeen: 0 };
  const ctx = { sdk: { client, data: { server: { prayers: {}, overheadPrayers: [] } } }, state, params: { boss: "theatre-of-blood" }, log() {} };
  await task("come out").run(ctx);
  assert.equal(state.visit, null);
  assert.equal(task("died on the way").when(ctx), false);
  chat.push({ ...chat[0], serial: 9 });
  assert.equal(task("died on the way").when(ctx), true, "one after it is");
});

test("cues: a blast round the boss is left, and so is the ground under it", () => {
  const boss = { ...scurrius, size: 2, floor: { minX: 0, maxX: 9, minY: 0, maxY: 9 }, animations: { 5: { shape: "around", length: 1, landsAfter: 2 } } };
  const memory = Cues.newMemory();
  const me = { x: 3, y: 4, z: 0 };
  // A body that has grown since: its own size counts.
  Cues.remember(memory, boss, { ...seen(100), me, bodies: [{ index: 7, animation: 5, animationTick: 100, x: 4, y: 4, size: 3 }] }, SHARP, never);
  assert.equal(Cues.landsOnIn(memory, me, 100), 2);
  assert.equal(Cues.landsOnIn(memory, { x: 7, y: 7 }, 100), 2);
  assert.equal(Cues.landsOnIn(memory, { x: 2, y: 4 }, 100), null);
  const aside = Cues.stepAside(Cues.newMemory(), boss, { tick: 100, me: { x: 4, y: 5, z: 0 }, corner: { x: 4, y: 4 }, size: 3, blocked: () => false });
  assert.deepEqual(aside, { x: 3, y: 5, z: 0 });
});

test("cues: a cell with one opening is left by it, and an orb is walked into before it arrives", () => {
  const boss = { ...scurrius, size: 1, cage: { graphic: 8, closesAfter: 4 }, orbs: { 9: { landsAfter: 10 } } };
  const memory = Cues.newMemory();
  const me = { x: 5, y: 5, z: 0 };
  const graphics = [{ id: 9, tick: 100, x: 8, y: 5 }, { id: 9, tick: 100, x: 5, y: 9 }];
  for (let x = 3; x <= 7; x++) for (let y = 3; y <= 7; y++) {
    if (Math.max(Math.abs(x - 5), Math.abs(y - 5)) === 2 && !(x === 7 && y === 4)) graphics.push({ id: 8, tick: 100, x, y });
  }
  Cues.remember(memory, boss, { ...seen(100), me, graphics }, SHARP, never);
  const open = () => false;
  assert.deepEqual(Cues.wayOut(memory, { tick: 100, me, blocked: open }), { x: 8, y: 4, z: 0 });
  assert.deepEqual(Cues.wayOut(memory, { tick: 100, me, blocked: () => true }), { x: 7, y: 4, z: 0 }, "a wall beyond: the opening itself is safe");
  assert.equal(Cues.wayOut(memory, { tick: 100, me: { x: 8, y: 4 }, blocked: open }), null, "out already");
  assert.deepEqual([Cues.orbToTake(memory, 100, me).x, Cues.orbToTake(memory, 100, me).y], [8, 5]);
  Cues.remember(memory, boss, { ...seen(101), me: { x: 8, y: 5, z: 0 }, graphics: [] }, SHARP, never);
  assert.equal(memory.orbs.length, 1, "the one it stands on is taken");
  Cues.remember(memory, boss, { ...seen(111), me, graphics: [] }, SHARP, never);
  assert.equal(memory.orbs.length, 0);
  assert.equal(memory.cage, null, "the flames are out");
});

test("cues: a helper that runs up to burst: out of its blast once it is near, not before", () => {
  const boss = { ...scurrius, size: 3, floor: { minX: 0, maxX: 20, minY: 0, maxY: 20 }, burster: { npc: "Ruptura Araxyte", near: 2, landsAfter: 3, length: 3 } };
  const memory = Cues.newMemory();
  const me = { x: 9, y: 10, z: 0 };
  const corner = { x: 10, y: 9 };
  const dodge = (tick) => Cues.dodgeTile(memory, boss, { tick, me, corner, reach: 1, blocked: () => false });
  Cues.remember(memory, boss, { ...seen(100), me, bursters: [{ index: 3, x: 5, y: 10, size: 1 }] }, SHARP, never);
  assert.equal(dodge(100), null, "four tiles off it is left to come");
  Cues.remember(memory, boss, { ...seen(101), me, bursters: [{ index: 3, x: 7, y: 10, size: 1 }] }, SHARP, never);
  const to = dodge(101);
  assert.ok(Math.max(Math.abs(to.x - 7), Math.abs(to.y - 10)) > 3, "more than its blast away");
});

test("cues: a row that attacks one after another is prayed against in turn, each a tick before it attacks", () => {
  const boss = { ...scurrius, restingStyle: "magic", row: { styles: { 1: "ranged", 2: "magic", 3: "melee" }, first: 3, every: 2 } };
  const memory = Cues.newMemory();
  const callers = [{ index: 8, id: 3, x: 12 }, { index: 7, id: 1, x: 10 }, { index: 9, id: 2, x: 11 }];
  const styles = [];
  for (let tick = 100; tick <= 107; tick++) {
    Cues.remember(memory, boss, { ...seen(tick), callers }, SHARP, never);
    styles.push(Cues.incomingStyle(memory, boss, tick));
  }
  // They attack at 103, 105 and 107; a prayer clicked after a tick is up from the next one's end.
  assert.deepEqual(styles, ["ranged", "ranged", "ranged", "magic", "magic", "melee", "melee", "melee"]);
});

const blasting = { ...scurrius, size: 5, floor: { minX: 0, maxX: 20, minY: 0, maxY: 20 }, cover: { objects: [7], from: { x: 10, y: 10 }, animations: { 50: { landsAfter: 5 } } } };
const windingUp = (more) => ({ ...seen(100), me: { x: 10, y: 5, z: 0 }, bodies: [{ index: 9, x: 8, y: 8, size: 5, animation: 50, animationTick: 100 }], ...more });

test("a blast over the whole room: behind what stands in its way, unless it turns out another attack", () => {
  const covers = [{ x: 12, y: 6 }];
  const memory = Cues.newMemory();
  Cues.remember(memory, blasting, windingUp({ covers }), SHARP, never);
  const behind = Cues.shelterNow(memory, 100);
  assert.deepEqual([behind.x, behind.y], [12, 5]);
  assert.equal(Cues.shelterNow(memory, 105) !== null, true, "until it has gone off");
  assert.equal(Cues.shelterNow(memory, 106), null);
  Cues.remember(memory, blasting, windingUp({ covers, otherSign: true }), SHARP, never);
  assert.equal(Cues.shelterNow(memory, 101), null);
  const bare = Cues.newMemory();
  Cues.remember(bare, blasting, windingUp({ covers: [{ x: 18, y: 18 }] }), SHARP, never);
  assert.equal(Cues.shelterNow(bare, 100), null, "none it can reach in time");
});

test("the one safe tile: the same tile for the next blast is a new warning, one mark that stays is not", () => {
  const titans = { ...scurrius, shelter: { npc: 14154, lasts: 11 } }, mark = { x: 2911, y: 9567 };
  const memory = Cues.newMemory(), sheltered = [];
  for (let tick = 0; tick <= 34; tick++) {
    const up = tick <= 6 || (tick >= 22 && tick <= 28);
    Cues.remember(memory, titans, { ...seen(tick), shelter: up ? mark : null }, SHARP, never);
    if (Cues.shelterNow(memory, tick)) sheltered.push(tick);
  }
  const ticks = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  assert.deepEqual(sheltered, [...ticks(0, 11), ...ticks(22, 33)]);
});

test("the Mimic's candy lands when its projectile does, near or far", () => {
  const mimic = DataServer.bossFight("The Mimic");
  const id = Number(Object.keys(mimic.projectiles)[0]);
  for (const [speed, ticks] of [[63, 3], [68, 3], [73, 3], [93, 4]]) {
    const memory = Cues.newMemory();
    Cues.remember(memory, { ...scurrius, ...mimic }, seen(100, [{ id, tick: 100, speed, to: { x: 5, y: 5, z: 0 } }]), SHARP, never);
    assert.deepEqual(memory.falling.map(({ landsAt }) => landsAt), [100 + ticks], `${speed} cycles`);
  }
});

test("a walk goes round what hurts, two tiles at a time", () => {
  const memory = Cues.newMemory();
  const me = { x: 5, y: 5, z: 0 };
  const to = { x: 5, y: 8, z: 0 };
  assert.equal(Cues.cleanStep(memory, { me, to, blocked: () => false }), to);
  memory.pools = new Set(["4,6", "5,6", "6,6"]);
  const step = Cues.cleanStep(memory, { me, to, blocked: () => false });
  assert.ok(Math.abs(step.x - 5) === 2 && step.y === 6, JSON.stringify(step));
  assert.equal(Cues.cleanStep(memory, { me, to, blocked: () => true }), to, "no such walk");
});

test("a body that is led about: out of its reach, in the player's own, towards the middle", () => {
  const memory = Cues.newMemory();
  const boss = { floor: blasting.floor };
  const body = { x: 2, y: 2 };
  const away = Cues.kiteTile(memory, boss, { tick: 1, me: { x: 7, y: 4, z: 0 }, body, size: 5, reach: 10, blocked: () => false });
  const { tiles } = Cues.distanceTo(away, body, 5);
  assert.ok(tiles >= Cues.KITE_TILES && tiles <= 10 && away.x > 7);
});

test("Smite between two attacks of a shielded boss, protection before the next begins", () => {
  const boss = { ...scurrius, restingStyle: "ranged", smite: { every: 5 }, projectiles: { 1: { style: "ranged", landsAfter: 2 } } };
  const memory = Cues.newMemory();
  const prayed = [];
  for (let tick = 100; tick <= 106; tick++) {
    const began = tick - (tick % 5);
    Cues.remember(memory, boss, seen(tick, [{ id: 1, tick: began, target: { index: 1 } }]), SHARP, never);
    prayed.push(Cues.incomingStyle(memory, boss, tick));
  }
  assert.deepEqual(prayed, ["ranged", "ranged", "smite", "smite", "ranged", "ranged", "ranged"]);
});

test("prayed before it attacks: what it last did, the other style once it signals, the other each time when it alternates", () => {
  const boss = { ...scurrius, atOnce: true, restingStyle: "ranged", projectiles: { 1: { style: "magic", landsAfter: 3 } }, animations: { 70: { switches: true, landsAfter: 1 } } };
  const memory = Cues.newMemory();
  assert.equal(Cues.incomingStyle(memory, boss, 99), "ranged");
  const thrown = [{ id: 1, tick: 100, target: { index: 1 } }];
  Cues.remember(memory, boss, seen(100, thrown), SHARP, never);
  assert.equal(Cues.incomingStyle(memory, boss, 100), "magic");
  assert.equal(Cues.incomingStyle(memory, { ...boss, alternates: true }, 100), "ranged");
  const sways = { index: 9, x: 0, y: 0, size: 6, animation: 70, animationTick: 102 };
  for (const tick of [102, 103]) Cues.remember(memory, boss, { ...seen(tick, thrown), bodies: [sways] }, SHARP, never);
  assert.equal(Cues.incomingStyle(memory, boss, 103), "ranged", "turned once, though the last one still flies");
});

test("a boss that keeps to one style until it takes turns: its own, then the other of what it did last", () => {
  const boss = { ...scurrius, atOnce: true, takesTurns: true, restingStyle: "ranged" };
  const memory = Cues.newMemory();
  const after = (...styles) => { Object.assign(memory, { styles, last: styles.at(-1) ?? null }); return Cues.incomingStyle(memory, boss, 100); };
  assert.deepEqual([after(), after("ranged", "ranged"), after("ranged", "magic"), after("ranged", "magic", "ranged")], ["ranged", "ranged", "ranged", "magic"]);
  memory.last = "ranged";
  assert.equal(Cues.incomingStyle(memory, { ...boss, takesTurns: false, steady: true, restingStyle: "magic" }, 100), "magic", "a steady one, whatever it slips in");
});

test("a blow aimed where the player stood: before the step it took as the wind-up showed", () => {
  const boss = { ...scurrius, animations: { 58: { shape: "under", length: 1, landsAfter: 6 } } };
  const memory = Cues.newMemory();
  const swings = { index: 9, x: 10, y: 10, size: 5, animation: 58, animationTick: 101 };
  Cues.remember(memory, boss, { ...seen(100), me: { x: 3, y: 3, z: 0 }, bodies: [] }, SHARP, never);
  Cues.remember(memory, boss, { ...seen(101), me: { x: 3, y: 5, z: 0 }, bodies: [swings] }, SHARP, never);
  assert.equal(Cues.landsOnIn(memory, { x: 3, y: 5 }, 101), null, "where it stepped to is safe");
  assert.equal(Cues.landsOnIn(memory, { x: 3, y: 3 }, 101), 6);
});

test("a wide shot covers its tiles from the south-west one it is thrown at", () => {
  const memory = Cues.newMemory();
  Cues.remember(memory, { ...scurrius, projectiles: { 5: { wide: 3, landsAfter: 3 } } }, seen(100, [{ id: 5, tick: 100, to: { x: 3, y: 3 } }]), SHARP, never);
  assert.deepEqual([[3, 3], [5, 5], [2, 3], [6, 5]].map(([x, y]) => Cues.landsOnIn(memory, { x, y }, 100) !== null), [true, true, false, false]);
});

test("nothing but mild pools around: into one just before a blow lands, and never into pools that are not", () => {
  const memory = Cues.newMemory();
  for (let x = -4; x <= 10; x++) for (let y = -4; y <= 10; y++) if (x !== 3 || y !== 3) memory.pools.add(`${x},${y}`);
  memory.falling.push({ landsAt: 106, until: 106, noticedAt: 100, tiles: new Set(["3,3"]) });
  const boss = { ...scurrius, floor: { minX: -4, maxX: 10, minY: -4, maxY: 10 }, poolsMild: true };
  const dodge = (tick, facts = boss) => Cues.dodgeTile(memory, facts, { tick, me: { x: 3, y: 3, z: 0 }, corner: null, reach: 7, blocked: () => false });
  assert.equal(dodge(101), null, "no sooner than it must");
  assert.ok(dodge(103));
  assert.equal(dodge(103, { ...boss, poolsMild: false }), null);
});

test("set orders: which one the boss is on, what the phase brings, and a place to stand clear of it", () => {
  const phase = (form, x, clouds = [], turns) => ({ form, at: { x, y: 10 }, clouds, ...(turns && { turns }) });
  const phases = { opening: phase(1, 0), orders: [[phase(2, 0), phase(1, 20)], [phase(2, 0), phase(3, 0, [{ x: 0, y: 0 }], "magic")]], closing: phase(1, 0, [{ x: 5, y: 5 }]), rises: 73, dives: 72, cloudTiles: 3 };
  const course = Phases.newCourse();
  const up = (id, x, animationTick) => Phases.follow(course, phases, { id, x, y: 10, animation: 73, animationTick });
  assert.equal(up(1, 0, 1), true);
  assert.equal(up(1, 0, 1), false, "still the same phase");
  up(2, 0, 10);
  assert.equal(Phases.ahead(course, phases, 1).known, null, "either order can follow");
  up(3, 0, 20);
  const now = Phases.ahead(course, phases, 0);
  assert.equal(now.turns, "magic");
  assert.deepEqual([Phases.turnStyle(now), Phases.turnStyle(now, "magic"), Phases.turnStyle(now, "ranged")], ["magic", "ranged", "magic"]);
  assert.equal(Phases.ahead(course, phases, 1).known, phases.closing);
  const stand = Phases.standTile(course, Cues.newMemory(), { tick: 1, me: { x: 1, y: 1, z: 0 }, corner: { x: 0, y: 6 }, size: 1, reach: 7, blocked: () => false, phase: now, later: null, floor: { minX: 0, maxX: 9, minY: 0, maxY: 9 } });
  assert.ok(!now.covered.has(`${stand.x},${stand.y}`));
  up(1, 0, 30);
  assert.equal(Phases.ahead(course, phases, 1).known, phases.orders[0][0], "round again");
});

test("what stays on the floor hurts from its landing until it is gone, and nobody misses it for good", () => {
  const boss = { ...scurrius, fallingGraphics: { 5: { landsAfter: 2, lasts: 4 } } };
  const memory = Cues.newMemory();
  const tile = { x: 3, y: 3 };
  const careless = { reactionTicks: [0, 0], mistakePercent: 100 };
  const at = (tick) => { Cues.remember(memory, boss, seen(tick, [], [{ id: 5, tick: 100, ...tile }]), careless, never); return Cues.landsOnIn(memory, tile, tick); };
  assert.deepEqual([100, 102, 103, 106, 107].map(at), [null, 0, 0, 0, null]);
});

test("a graphic that steps after the player: every tile it can be on next is one to leave", () => {
  const memory = Cues.newMemory();
  const boss = { ...scurrius, stalkers: { 6: { lasts: 12 } } };
  Cues.remember(memory, boss, seen(100, [], [{ id: 6, tick: 100, x: 5, y: 5 }]), SHARP, never);
  assert.deepEqual([Cues.landsOnIn(memory, { x: 6, y: 6 }, 100), Cues.landsOnIn(memory, { x: 7, y: 5 }, 100)], [0, null]);
});

test("a blast with nothing safe within three tiles is run from as far as it takes", () => {
  const memory = Cues.newMemory();
  const boss = { floor: { minX: 0, maxX: 40, minY: 0, maxY: 40 }, size: 6 };
  const body = { x: 17, y: 20 };
  const tiles = new Set(Cues.bodyTiles({ x: 13, y: 16 }, 14));
  memory.falling.push({ landsAt: 103, until: 103, noticedAt: 100, tiles });
  const to = Cues.dodgeTile(memory, boss, { tick: 100, me: { x: 19, y: 19, z: 0 }, corner: body, reach: 10, blocked: () => false });
  assert.equal(to.y, 15, "one row past the blast");
});
test("a spot to fight from: across the floor too, and never where an awake tentacle grows", () => {
  const memory = Cues.newMemory();
  memory.pools = new Set(Cues.bodyTiles({ x: 10, y: 20 }, 9));
  const boss = { floor: { minX: 0, maxX: 40, minY: 0, maxY: 40 } };
  const spot = Cues.attackTile(memory, boss, { tick: 100, me: { x: 14, y: 5, z: 0 }, body: { x: 12, y: 34 }, size: 6, reach: 10, blocked: () => false });
  assert.ok(Cues.inReach(spot, { x: 12, y: 34 }, 6, 10));
  assert.ok(!memory.pools.has(`${spot.x},${spot.y}`));
});
test("a lure: past the tile, away from the body, as far as the body keeps off, and on the floor", () => {
  const boss = { floor: { minX: 0, maxX: 23, minY: 0, maxY: 28 } };
  const body = { x: 8, y: 14 };
  assert.deepEqual(Cues.lureTile(boss, { lure: { x: 15, y: 12, follows: 4 }, body, size: 6 }), { x: 20, y: 7 });
  assert.deepEqual(Cues.lureTile(boss, { lure: { x: 6, y: 21, follows: 4 }, body, size: 6 }), { x: 1, y: 26 });
  assert.deepEqual(Cues.lureTile(boss, { lure: { x: 20, y: 21, follows: 4 }, body, size: 6 }), { x: 15, y: 26 }, "nothing past it: from the near side");
});

test("a squad: the one it is on, then whoever is on the player, then by the table's order", () => {
  const boss = { names: ["Supreme", "Prime", "Rex"] };
  const me = { index: 4 };
  const king = (index, name, on = null) => ({ index, name, interactingPlayer: on !== null, interactingIndex: on });
  const next = (mainIndex, ...kings) => nextOfSquad(boss, { mainIndex }, kings, me).name;
  assert.equal(next(null, king(3, "Rex"), king(2, "Prime"), king(1, "Supreme")), "Supreme");
  assert.equal(next(null, king(3, "Rex", 4), king(2, "Prime", 9), king(1, "Supreme")), "Rex");
  assert.equal(next(2, king(1, "Supreme", 4), king(2, "Prime"), king(3, "Rex", 4)), "Prime");
});

test("fighting from: the nearest tile in reach of the target that no pool lies on", () => {
  const boss = { ...scurrius, floor: { minX: 0, maxX: 20, minY: 0, maxY: 20 } };
  const memory = Cues.newMemory();
  Cues.remember(memory, boss, { ...seen(100), pools: [{ x: 7, y: 10 }] }, SHARP, never);
  const spot = Cues.attackTile(memory, boss, { tick: 100, me: { x: 4, y: 10, z: 0 }, body: { x: 8, y: 9 }, size: 3, reach: 1, blocked: () => false });
  assert.deepEqual([spot.x, Math.abs(spot.y - 10)], [7, 1]);
});

test("the attack style: the one the boss defends worst against, and of two alike the strength one; rapid for what shoots", () => {
  const style = (slot, attack, stance) => ({ slot, attack, stance });
  const halberd = [style(0, "stab", "controlled"), style(1, "slash", "aggressive"), style(3, "stab", "defensive")];
  const picked = (slot, styles, defence, bonuses) => {
    const clicks = [];
    const did = Supplies.pickStyle({
      client: { queries: { getCombatStyle: () => ({ slot, styles }) }, read: { getEquipment: () => [{ id: 1 }] }, write: { setCombatStyle: (to) => clicks.push(to) } },
      data: { db: { monsters: () => [{ bonuses: { defence } }], item: () => ({ bonuses }) } },
    }, 13668);
    return did ? clicks : did;
  };
  assert.deepEqual(picked(0, halberd, { stab: 80, slash: 20, crush: 0 }, [80, 80, 0]), [1]);
  assert.equal(picked(1, halberd, { stab: 80, slash: 20, crush: 0 }, [80, 80, 0]), false, "chosen already");
  assert.deepEqual(picked(0, [style(0, "crush", "accurate"), style(1, "crush", "aggressive")], { stab: 0, slash: 0, crush: 15 }, [0, 0, 90]), [1]);
  assert.deepEqual(picked(0, [style(0, "ranged", "accurate"), style(1, "ranged", "aggressive")], { stab: 0, slash: 0, crush: 0 }, [0, 0, 0]), [1], "what shoots goes to rapid");
});

test("cues: a volley after its wind-up: never standing still, never into a pool, and noticed late at worst", () => {
  const boss = { ...scurrius, size: 3, floor: { minX: 0, maxX: 9, minY: 0, maxY: 9 }, animations: { 5: { keepMoving: 20, landsAfter: 3 } } };
  const memory = Cues.newMemory();
  const bodies = [{ index: 7, animation: 5, animationTick: 100, x: 5, y: 5 }];
  Cues.remember(memory, boss, { ...seen(100), bodies, pools: [{ x: 1, y: 2 }] }, { reactionTicks: [2, 2], mistakePercent: 100 }, () => 0);
  assert.deepEqual([101, 102, 119, 120].map((tick) => Cues.mustKeepMoving(memory, tick)), [false, true, true, false]);
  // The click counts a tick after it is made, as on a live server.
  let me = { x: 2, y: 2, z: 0 };
  let going = null;
  const towards = (from, to) => ({ x: from.x + Math.sign(to.x - from.x), y: from.y + Math.sign(to.y - from.y), z: 0 });
  for (let tick = 102; tick < 120; tick++) {
    const clicked = Cues.strideTile(memory, boss, { tick, me, corner: { x: 5, y: 5 }, blocked: () => false });
    const next = going ? towards(me, going) : me;
    if (going) assert.notDeepEqual([next.x, next.y], [me.x, me.y], `stood still at ${tick}`);
    assert.notDeepEqual([next.x, next.y], [1, 2]);
    me = next;
    going = clicked;
  }
});

test("cues: a shot that begins an immune phase: known until it ends", () => {
  const boss = { ...scurrius, projectiles: { 9: { immuneFor: 7 } } };
  const memory = Cues.newMemory();
  Cues.remember(memory, boss, { ...seen(100), projectiles: [{ id: 9, tick: 100, target: { index: 1 }, speed: 60 }] }, SHARP, never);
  assert.deepEqual([100, 106, 107].map((tick) => Cues.isImmune(memory, tick)), [true, true, false]);
});

test("leaving: a boss up again at full health is no reason to stay", () => {
  const low = { looting: false, hurt: false, food: 1, minFood: 4, enoughKills: false };
  assert.equal(reasonToLeave({ ...low, fighting: true }), null);
  assert.equal(reasonToLeave({ ...low, fighting: false }), "supplies are low");
  assert.equal(reasonToLeave({ ...low, fighting: true, enoughKills: true }), "kills done");
  assert.equal(reasonToLeave({ ...low, enoughKills: true, looting: true }), null);
});

test("attacking: another target at once; the one it faces again only when no blow has been struck for a while", () => {
  // Live: the Kraken comes up as the pool the player disturbed, so they face it already, and nothing strikes it.
  let delay = 0;
  const sdk = { client: { read: { self: () => null }, queries: { attackDelay: () => delay } } };
  const visit = newVisit();
  const boss = { index: 751 };
  const due = (tick, targetIndex = 751) => attackDue(sdk, visit, { targetIndex }, boss, tick);
  assert.equal(due(100, 12), true);
  assert.deepEqual([101, 102, 103].map((tick) => due(tick)), [false, false, false]);
  assert.equal(due(104), true, "it faces the boss and does not strike it");
  delay = 3;
  assert.equal(due(108), false, "it strikes");
  delay = 0;
  assert.deepEqual([109, 110, 111].map((tick) => due(tick)), [false, false, false]);
  assert.equal(due(112), true);
  // The Whisperer's Attack goes from her menu for a moment as she changes form: no click then, on whatever the player faces.
  assert.equal(attackDue(sdk, visit, { targetIndex: null }, { ...boss, options: [] }, 200), false);
  assert.equal(attackDue(sdk, visit, { targetIndex: null }, { ...boss, options: ["Attack"] }, 200), true);
});

test("a boss someone else is fighting: its death is not the player's kill", () => {
  const died = (chat) => {
    const visit = newVisit();
    const npc = { index: 5, name: "Scurrius", hitpoints: 0, maxHitpoints: 100, options: ["Attack"], x: 1, y: 1, distance: 1 };
    look({ client: { read: { getNearbyNpcs: () => [npc], getChat: () => chat } } }, scurrius, visit, { index: 1 }, "public", 100);
    return visit.killedAt;
  };
  assert.equal(died([]), 100);
  assert.equal(died([{ text: "Someone else is fighting that.", tick: 95 }]), -Infinity);
  assert.equal(died([{ text: "Someone else is fighting that.", tick: 40 }]), 100, "said long ago, since then it was the player's");
});

test("a gargoyle down to its hammer stays down while its health bar fades", () => {
  const boss = { npc: "Dusk", minions: [], forms: { 7884: { style: "ranged", uses: "ranged" } }, finish: { threshold: 9, items: ["Rock hammer"] } };
  const dawn = (hitpoints) => ({ index: 4, id: 7884, name: "Dawn", hitpoints, maxHitpoints: 450, options: ["Attack"] });
  const visit = newVisit();
  const seen = (hitpoints, tick) => look({ client: { read: { getNearbyNpcs: () => [dawn(hitpoints)] } } }, boss, visit, { index: 1 }, "private", tick).main.hitpoints;
  assert.equal(seen(450, 1), 450, "untouched");
  assert.equal(seen(0, 2), 0);
  assert.equal(seen(450, 14), 0, "the bar faded: a client shows no wound");
  assert.equal(seen(45, 15), 45, "healed, with a bar to show it");
});

test("restocking: a part-used potion comes back as a full one", () => {
  const sdk = { client: { read: { getBankItems: () => [{ name: "Prayer potion(4)" }, { name: "Shark" }] } } };
  assert.equal(Supplies.bankName(sdk, "Prayer potion(2)"), "Prayer potion(4)");
  assert.equal(Supplies.bankName(sdk, "Shark"), "Shark");
  assert.equal(Supplies.bankName(sdk, "Lobster"), null);
  const used = { client: { read: { getBankItems: () => [{ name: "Trident of the seas" }] } } };
  assert.equal(Supplies.bankName(used, "Trident of the seas (full)"), "Trident of the seas", "it has cast since");
});

/** Which of these a fresh player drank from when `act` was called once, whether it clicked and what it remembers. */
async function drinks(t, inventory, act, prepare = () => {}) {
  // The antifire potions need Dragon Slayer I started.
  const s = await world(t, { at: [3254, 3420], skills: { hitpoints: 99 }, quests: { "Dragon Slayer I": "complete" }, inventory });
  await prepare(s);
  const names = () => s.sdk.client.read.getInventory().map((item) => item.name);
  const before = names();
  const memory = {};
  const clicked = act(s, memory);
  await s.ticks(2);
  const after = names();
  return { clicked, memory, drunk: before.filter((name, slot) => after[slot] !== name) };
}

test("dragonfire: it drinks the one that stops it outright, else the longest, for as long as that dose lasts", async (t) => {
  const act = ({ sdk }, memory) => Supplies.antifire(sdk, memory, 100);
  const all = await drinks(t, ["Antifire potion(4)", "Extended antifire(4)", "Super antifire potion(4)"], act);
  assert.deepEqual([all.drunk, all.memory.antifireUntil], [["Super antifire potion(4)"], 100 + 300 - 10]);
  const plain = await drinks(t, ["Antifire potion(4)", "Extended antifire(4)"], act);
  assert.deepEqual([plain.drunk, plain.memory.antifireUntil], [["Extended antifire(4)"], 100 + 1200 - 10]);
  assert.deepEqual(await drinks(t, ["Prayer potion(4)"], act), { clicked: false, memory: {}, drunk: [] });
});

test("poison: once its health orb shows it, it drinks what cures it, a Sanfew serum last", async (t) => {
  const act = ({ sdk }) => Supplies.curePoison(sdk);
  const poisoned = async (s) => {
    s.core.CombatFactory.poisonEntity(s.player, 6);
    const orb = s.sdk.data.cache.varp("poison");
    for (let tick = 0; tick < 60 && !(s.sdk.client.read.getVarp(orb) > 0); tick++) await s.ticks(1);
  };
  const drunk = async (inventory, prepare) => (await drinks(t, inventory, act, prepare)).drunk;
  assert.deepEqual(await drunk(["Prayer potion(4)", "Sanfew serum(4)", "Superantipoison(4)"], poisoned), ["Superantipoison(4)"]);
  assert.deepEqual(await drunk(["Prayer potion(4)", "Sanfew serum(4)"], poisoned), ["Sanfew serum(4)"]);
  assert.deepEqual(await drunk(["Prayer potion(4)"], poisoned), []);
  assert.deepEqual(await drunk(["Superantipoison(4)"]), [], "well");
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

test("a trip that set out with less food than asked for, living on brews, is packed again and gone on with", async (t) => {
  const restock = script.tasks.find(({ name }) => name === "restock");
  for (const [stock, goesOn] of [[20, true], [2, false]]) {
    const s = await scenario(t, { at: [3254, 3420], inventory: [], bank: [["Shark", stock]] });
    const state = { boss: { bank: { x: 3254, y: 3420, z: 0 } }, diedAt: null, needsRestock: true, worn: [], ammo: [], packed: [{ name: "Shark", amount: 3 }], packedFood: 3 };
    const run = await s.run((sdk) => restock.run({ sdk, state, params: { minFood: 4 }, log() {} }), { maxTicks: 100 });
    assert.equal(run.status, "finished", run.why);
    assert.equal(run.result, goesOn ? undefined : "stop", `${stock} in the bank`);
    assert.equal(state.needsRestock, !goesOn);
  }
});

test("an arrow Ava's device draws in while it packs goes back in the bank, and the last of the food comes along", async (t) => {
  const s = await scenario(t, { at: [3254, 3420], inventory: [], bank: [["Prayer potion(4)", 7], ["Shark", 50]] });
  let drawn = false;
  const run = await s.run((sdk) => Supplies.restock(sdk, [{ name: "Prayer potion(4)", amount: 7 }, { name: "Shark", amount: 21 }]), {
    maxTicks: 100,
    until: (sdk) => {
      if (!drawn && sdk.client.read.countInventoryItems(/^prayer potion/i) === 7) {
        drawn = true;
        s.player.getInventory().addItem(new s.core.Item(888, 1));
      }
      return false;
    },
  });
  assert.equal(drawn, true);
  assert.deepEqual(run.result, [], run.why);
  assert.equal(s.sdk.client.read.countInventoryItems(/^shark$/i), 21);
  assert.equal(s.sdk.client.read.countInventoryItems(/^mithril arrow$/i), 0);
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

test("a powered staff fights from range: the client works out magic at its seven tiles, nine on Longrange", async (t) => {
  const s = await scenario(t, { at: AT_THE_BARS, skills: { magic: 99 }, equipment: ["Trident of the seas (full)"] });
  const reach = () => s.sdk.client.queries.attackReach(s.sdk.client.read.self());
  const LONGRANGE = 3; // the button on the combat tab; a staff has no button 2
  await s.ticks(2);
  assert.deepEqual(reach(), { style: "magic", distance: 7 });
  const run = await s.run(async (sdk) => { sdk.client.write.setCombatStyle(LONGRANGE); await sdk.client.actions.waitForTicks(2); }, { maxTicks: 10 });
  assert.equal(run.status, "finished", run.why);
  assert.deepEqual(reach(), { style: "magic", distance: 9 });
});

test("a body that comes after the player: it runs on so that none of its swings reaches it, at the tick each comes", () => {
  const { runTile, runInto, newMemory } = require("../plugins/bots/bot-scripts/boss-fighter/Cues.BotScripts");
  const boss = { floor: { minX: 0, maxX: 20, minY: 0, maxY: 20 } };
  // It swings again five ticks after its last: on tick 105.
  const chase = { tick: 102, body: { x: 8, y: 8, animation: 1, animationTick: 100 }, size: 5, swings: { 1: 5 }, blocked: () => false };
  const beside = { x: 7, y: 10, z: 0 };
  assert.equal(runInto(beside, { ...chase, me: beside, ticks: 0 }).struck, false, "two ticks for a shot end before it swings");
  assert.equal(runInto(beside, { ...chase, me: beside, ticks: 2 }).struck, true, "any longer does not");
  const to = runTile(newMemory(), boss, { ...chase, me: beside, reach: 10, ticks: 4, kite: 8 });
  assert.equal(runInto(to, { ...chase, me: beside, ticks: 4 }).struck, false, "it is out of its reach by then");
  assert.equal(runInto(beside, { ...chase, tick: 110, me: beside, ticks: 0 }).struck, true, "one overdue may swing on any tick");
});

test("a teleport whose first click did nothing is used again, one that was used up is not", async () => {
  const teleport = { item: "Ring", option: "Teleport", pick: "The Scar", tile: { x: 2000, y: 6400 } };
  const trip = async ({ refuses, usedUp = false }) => {
    let clicks = 0, menu = false, amount = 2, arrives = Infinity, tick = 0;
    const read = {
      getPlayer: () => (tick >= arrives ? { x: 2001, y: 6400, z: 0 } : { x: 3164, y: 3487, z: 0 }),
      getInventory: () => [{ slot: 4, name: "Ring", amount }],
      getDialog: () => (menu ? { options: ["Elsewhere", "The Scar"] } : null),
    };
    const write = {
      useItem: () => { if (++clicks <= refuses) return; if (usedUp) { amount--; arrives = tick + 8; } else menu = true; },
      clickDialog: () => { menu = false; arrives = tick + 8; },
    };
    await teleportThere({ sdk: { client: { read, write, actions: { waitForTicks: async () => { tick++; } } } } }, { teleport: usedUp ? { ...teleport, pick: undefined } : teleport });
    return { clicks, there: tick >= arrives };
  };
  assert.deepEqual(await trip({ refuses: 0 }), { clicks: 1, there: true });
  assert.deepEqual(await trip({ refuses: 1 }), { clicks: 2, there: true });
  assert.deepEqual(await trip({ refuses: 0, usedUp: true }), { clicks: 1, there: true });
});
