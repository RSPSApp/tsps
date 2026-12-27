"use strict";

// The rules the boss_fighter takes the Doom of Mokhaiotl by (Delve.BotScripts), over plain data and the boss' own facts. Whole descents are in
// boss-fighter-bosses.test.cjs.

const test = require("node:test");
const assert = require("node:assert/strict");
const Cues = require("../plugins/bots/bot-scripts/boss-fighter/Cues.BotScripts");
const Delve = require("../plugins/bots/bot-scripts/boss-fighter/Delve.BotScripts");
const { plan } = require("../plugins/bots/bot-scripts/boss-fighter/SolHeredit.BotScripts");
const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");

const FACTS = DataServer.bossFight("Doom of Mokhaiotl");
const { delve } = FACTS;
const EXPERT = { reactionTicks: [1, 1], mistakePercent: 0 };

test("the shield steps both ways at once, every so many ticks, and is gone the tick after it gets there", () => {
  assert.deepEqual(Delve.shieldPath({ x: 0, y: 0 }, { x: 2, y: 1 }, 2, 0, 6), [
    { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }, null, null,
  ]);
  assert.deepEqual(Delve.shieldPath({ x: 0, y: 0 }, { x: 5, y: 0 }, 2, 1, 1)[1], { x: 1, y: 0 }, "it last stepped a tick ago");
});

test("of the earth it breaks a pair far enough apart to outlast the shocks, the second one near it", () => {
  const earth = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 8, y: 0 }];
  const { to, from } = Delve.earthPair(earth, { x: 2, y: 1 }, { walks: 1, lasts: 6, reach: 9 });
  assert.deepEqual([to, from], [earth[2], earth[1]]);
  assert.equal(Delve.earthPair(earth.slice(0, 2), { x: 1, y: 1 }, { walks: 1, lasts: 6, reach: 9 }), null, "too near one another");
});

test("the burrowed one runs the compass way the player is, past them, and never off its floor", () => {
  const burrowed = { beyond: 4, stays: { minX: -10, minY: -10, maxX: 6, maxY: 6 } };
  assert.deepEqual(Delve.stopFor({ x: 0, y: 0 }, { x: 3, y: 0 }, burrowed), { x: 7, y: 0 });
  assert.deepEqual(Delve.stopFor({ x: 0, y: 0 }, { x: 3, y: 3 }, burrowed), { x: 7, y: 7 });
  assert.deepEqual(Delve.stopFor({ x: 0, y: 0 }, { x: 7, y: 0 }, burrowed), { x: 8, y: 0 }, "its corner stays in");
});

test("rocks on its way go to pieces, and its slam takes those no other rock shelters", () => {
  const rocks = [{ x: 5, y: 0 }, { x: 13, y: 0 }, { x: 15, y: 0 }];
  const { stand, left } = Delve.rocksAfter(rocks, { x: 0, y: 0 }, { x: 8, y: 0 }, 10);
  assert.deepEqual(stand, rocks.slice(1));
  assert.deepEqual(left, [rocks[2]]);
});

test("it draws the run where a rock is left to hide behind", () => {
  const { burrowed } = delve;
  const { stays } = burrowed;
  const middle = { x: Math.round((stays.minX + stays.maxX) / 2) + 2, y: Math.round((stays.minY + stays.maxY) / 2) + 2 };
  const east = { x: middle.x + 4, y: middle.y }, west = { x: middle.x - 4, y: middle.y };
  // The only rock is to the east: a run there would break it.
  assert.deepEqual(Delve.baitTile([{ x: middle.x + 5, y: middle.y }], middle, [east, west], { runs: 1, burrowed }), west);
  assert.equal(Delve.baitTile([], middle, [east, west], { runs: 1, burrowed }), null);
});

test("a larva is shot with what hurts it, not where it bursts on the player, and on the shielded one only where it bursts on it", () => {
  const id = (style) => +Object.keys(delve.larvae).find((key) => delve.larvae[key].style === style);
  const body = { x: 10, y: 10, size: 5 };
  const larva = (npcId, x, y, more = {}) => ({ id: npcId, index: x * 100 + y, x, y, hitpoints: 2, ...more });
  const pick = (npcs, more = {}) => Delve.larvaToShoot(npcs, delve, { me: { x: 5, y: 5 }, body, means: { ranged: 8, magic: 10, melee: 1 }, shielded: false, ...more });
  assert.equal(pick([larva(id("ranged"), 5, 12)]).style, "ranged");
  assert.equal(pick([larva(id("magic"), 5, 12)]).style, "magic");
  assert.equal(pick([larva(id("melee"), 5, 12)]), null, "out of the blade's reach");
  assert.equal(pick([larva(id("ranged"), 6, 5)]), null, "it would burst on the player");
  assert.equal(pick([larva(id("ranged"), 5, 12)], { shielded: true }), null);
  assert.equal(pick([larva(id("ranged"), 9, 12)], { shielded: true }).style, "ranged");
  // One without a style of its own is met with any but the one it prays.
  assert.equal(pick([larva(id(undefined), 5, 12, { headIcon: delve.prayers.indexOf("ranged") })]).style, "magic");
  const shot = larva(id("ranged"), 5, 12);
  assert.equal(pick([shot], { shots: new Map([[shot.index, 10]]), tick: 12 }), null, "the last shot is still on its way");
});

test("orbs of one kind thrown on one tick are each prayed against, and those a rock tells of are not noticed late", () => {
  const [[id, { style, foretold }]] = Object.entries(FACTS.projectiles);
  const orbs = [90, 150].map((speed) => ({ id: +id, tick: 100, speed, target: { index: 1 } }));
  const seen = (bodies) => {
    const memory = Cues.newMemory();
    Cues.remember(memory, { ...FACTS, windUps: {} }, { tick: 100, myIndex: 1, projectiles: orbs, graphics: [], bodies, me: { x: 0, y: 0 }, pools: [], blocked: () => false }, EXPERT);
    return memory.attacks;
  };
  const plain = seen([]);
  assert.equal(plain.length, 2);
  assert.notEqual(plain[0].landsAt, plain[1].landsAt);
  assert.deepEqual(plain.map((attack) => [attack.style, attack.noticedAt]), [[style, 101], [style, 101]]);
  assert.deepEqual(seen([{ animation: foretold.animation, animationTick: 95 }]).map(({ noticedAt }) => noticedAt), [100, 100]);
});

test("the planner goes round what stands in the way, and counts the steps that takes", () => {
  const wall = new Set(["2,-1", "2,0", "2,1"]);
  const next = plan({ arena: { minX: -5, minY: -5, maxX: 9, maxY: 5 } }, { x: 20, y: 20, size: 5 }, { x: 1, y: 0 }, {
    waits: 9, blocked: (x, y) => wall.has(`${x},${y}`), cost: (ahead, x, y) => Math.max(Math.abs(x - 3), Math.abs(y)) * 5,
  });
  assert.ok(!wall.has(`${next.x},${next.y}`));
  assert.ok(Math.abs(next.y) === 2, `round the end of it, not through: ${next.x},${next.y}`);
});
