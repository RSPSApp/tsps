// Run after `yarn build`: node --test tests/wintertodt-life-savers.test.cjs
//
// A phoenix necklace at the Wintertodt (Wiki, Warmth: "a Phoenix Necklace will also activate at 20% or less and restore the
// warmth meter"; Phoenix necklace: it goes before a ring of life), and an escape crystal with Auto-afk on (Wiki, Wintertodt: "The
// inactivity auto-tele feature of an Escape crystal will also activate if enabled"). A player walks through the Doors of Dinh and stands in the
// cold of a real round (helpers/scenario.cjs, every plugin loaded). The dice are held so that only the ordinary cold strikes: at
// 99 Firemaking with no brazier lit it takes 161, every ten ticks, and the energy stays full.
const assert = require("node:assert/strict");
const { before, beforeEach, after, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const Round = require("../plugins/minigames/wintertodt/Round.Wintertodt");
const Attacks = require("../plugins/minigames/wintertodt/Attacks.Wintertodt");
const Warmth = require("../plugins/minigames/wintertodt/Warmth.Wintertodt");

const NECKLACE_LINE = "Your phoenix necklace heals you, but is destroyed in the process.";
const RING_LINE = "Your ring of life saves you and is destroyed in the process.";

/** 0.999: only the ordinary cold strikes. 1: nothing does. 0.3: the ordinary cold and the area attacks. */
let dice = 0.999;

before(async () => { await boot(); Attacks.useRandom(() => dice); });
beforeEach(() => { dice = 0.999; if (Round.isActive()) Round.endRound(); });
after(() => { if (Round.isActive()) Round.endRound(); Attacks.useRandom(Math.random); });

/** Someone in the prison, wearing these and carrying those, with `warmth` left. */
async function inside(t, worn, warmth, seed = 7, carried = []) {
  const s = await scenario(t, { at: [1630, 3962], seed, skills: { firemaking: 99, hitpoints: 90 }, inventory: [...worn, ...carried].map((name) => [name, 1]) });
  const run = await s.run(async (sdk) => {
    for (const name of worn) await sdk.client.actions.equipItem(new RegExp(`^${name}$`));
    await sdk.client.actions.interactLoc("Doors of Dinh", "Enter");
  }, { maxTicks: 60 });
  assert.equal(run.reached, true, run.why);
  await s.ticks(5); // the fade
  assert.ok(Round.inPrison(s.player), "walked in");
  // Out of the sheltered part by the doors.
  await s.run(async (sdk) => { await sdk.client.actions.walkTo(1630, 3994); }, { maxTicks: 40 });
  Warmth.setWarmth(s.player, warmth);
  const { player } = s;
  player.lines = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line, ...rest) => { player.lines.push(String(line)); return send(line, ...rest); };
  /** The warmth each blow of the cold left. */
  player.blows = [];
  const splat = player.showHitsplat.bind(player);
  player.showHitsplat = (damage, look, health, ...rest) => { player.blows.push(health.current); return splat(damage, look, health, ...rest); };
  return s;
}

const wears = (s, name) => s.player.getEquipment().getItems().some((item) => item?.getDefinition?.()?.getName?.() === name);
const heard = (s, line) => s.player.lines.filter((it) => it === line).length;

/** The round goes on until `done` or the player is out of the prison. Returns the warmth each blow left. */
async function freeze(s, done = () => false, limit = 1500) {
  s.player.blows.length = 0;
  for (let tick = 0; tick < limit && Round.inPrison(s.player) && !done(); tick++) await s.ticks(1);
  return [...s.player.blows];
}

test("at 20% warmth or less the necklace breaks and gives 30% back, before the ring of life", async (t) => {
  const s = await inside(t, ["Phoenix necklace", "Ring of life"], 1000);
  const blows = await freeze(s, () => !wears(s, "Phoenix necklace"));
  const left = blows.pop();
  assert.ok(left > 0 && left <= 200, `it broke at ${left}`);
  assert.ok(blows.length > 0 && blows.every((it) => it > 200), `and not before: ${blows}`);
  assert.equal(Warmth.warmthOf(s.player), left + 300);
  assert.equal(wears(s, "Ring of life"), true, "the ring stays");
  assert.deepEqual([heard(s, NECKLACE_LINE), heard(s, RING_LINE)], [1, 0]);
  assert.equal(Round.inPrison(s.player), true);
  assert.equal(s.player.getHitpoints(), 90, "Hitpoints are left alone");

  const later = await freeze(s);
  await s.ticks(5);
  assert.equal(Round.inPrison(s.player), false, "then the ring takes them out");
  assert.ok(later.pop() < 100 && later.every((it) => it >= 100), `${later}`);
  assert.deepEqual([wears(s, "Ring of life"), heard(s, NECKLACE_LINE), heard(s, RING_LINE)], [false, 1, 1]);
});

/** The next blow of the cold, on someone it leaves with `left` warmth. Away from the tick on which warmth regenerates. */
async function struckTo(s, left) {
  for (let tick = 0; tick < 300 && !(Round.isActive() && Round._round.ticks % 100 === 5); tick++) {
    Warmth.setWarmth(s.player, 1000);
    await s.ticks(1);
  }
  Warmth.setWarmth(s.player, left + Warmth.warmthDamageFor(s.player, "standard"));
  assert.deepEqual(await freeze(s, () => s.player.blows.length > 0, 30), [left]);
}

test("exactly 20% breaks it, a hair above does not", async (t) => {
  for (const [left, after] of [[200, 500], [201, 201]]) {
    const s = await inside(t, ["Phoenix necklace"], 1000);
    await struckTo(s, left);
    assert.equal(Warmth.warmthOf(s.player), after);
    assert.equal(wears(s, "Phoenix necklace"), left === 201);
  }
});

/** Stops on the tick before an area attack and the ordinary cold strike together: cold on 15, both launched for 26 on 20 and 25. */
async function beforeBoth(s) {
  dice = 1;
  for (let tick = 0; tick < 300 && !(Round.isActive() && Round._round.ticks % 20 === 12); tick++) await s.ticks(1);
  dice = 0.3;
  await s.ticks(13);
  assert.equal(Round._round.ticks % 20, 5);
  s.player.blows.length = 0;
}

test("the other blow of the same tick is dropped, and the ring stays", async (t) => {
  const cold = await inside(t, [], 1000);
  await beforeBoth(cold);
  await cold.ticks(1);
  assert.equal(cold.player.blows.length, 2, "without a necklace both land");
  dice = 1;

  const s = await inside(t, ["Phoenix necklace", "Ring of life"], 1000, 8);
  await beforeBoth(s);
  Warmth.setWarmth(s.player, 340); // either blow leaves 20% or less
  await s.ticks(1);
  assert.equal(s.player.blows.length, 1);
  assert.equal(Warmth.warmthOf(s.player), s.player.blows[0] + 300);
  assert.deepEqual([wears(s, "Phoenix necklace"), wears(s, "Ring of life"), heard(s, NECKLACE_LINE)], [false, true, 1]);
  await freeze(s, () => s.player.blows.length > 0, 30);
  assert.equal(s.player.blows.length > 0, true, "the next blows land");
});

test("somebody already dying keeps the necklace", async (t) => {
  const s = await inside(t, ["Phoenix necklace"], 1000);
  await beforeBoth(s);
  Warmth.setWarmth(s.player, 340);
  s.player.setHitpoints(0);
  await s.ticks(1);
  assert.equal(s.player.blows.length, 1, "the area attack lands");
  assert.deepEqual([wears(s, "Phoenix necklace"), heard(s, NECKLACE_LINE)], [true, 0]);
});

test("a blow that takes all warmth still kills, and the necklace does nothing", async (t) => {
  const s = await inside(t, ["Phoenix necklace"], 1000);
  await struckTo(s, 0);
  assert.equal(heard(s, NECKLACE_LINE), 0);
  assert.equal(heard(s, "<col=ef1020>The cold of the Wintertodt has overcome you!"), 1);
  await s.ticks(1);
  assert.equal(s.player.getHitpoints(), 0);
});

test("without a necklace the ring of life answers below 10% as before", async (t) => {
  const s = await inside(t, ["Ring of life"], 1000);
  await struckTo(s, 100);
  assert.equal(s.player.isTeleportingReturn(), false, "not at 10%");
  await struckTo(s, 99);
  await s.ticks(5);
  assert.equal(Round.inPrison(s.player), false);
  assert.deepEqual([wears(s, "Ring of life"), heard(s, RING_LINE), heard(s, NECKLACE_LINE)], [false, 1, 0]);
});

const CRYSTAL_LINE = "Your escape crystal saves you and is destroyed in the process.";
const crystals = (s) => s.player.getInventory().getItems().filter((item) => item?.getDefinition?.()?.getName?.() === "Escape crystal").length;

/** Someone in the cold of a round with an escape crystal: its own option switches Auto-afk on unless `off`, `idle` ticks before the cold strikes. */
async function withCrystal(t, { off = false, idle = 60, warmth = 1000 } = {}) {
  dice = 1;
  const s = await inside(t, [], 1000, 7, ["Escape crystal"]);
  for (let tick = 0; tick < 500 && !Round.isActive(); tick++) await s.ticks(1);
  assert.equal(Round.isActive(), true);
  if (!off) {
    const { slot } = s.sdk.client.read.getInventory().find((item) => item.name === "Escape crystal");
    s.sdk.client.write.useItem(slot, "Auto-afk");
  }
  await s.ticks(idle);
  Warmth.setWarmth(s.player, warmth);
  dice = 0.999;
  return s;
}

test("an escape crystal with Auto-afk on takes an idle player out before the blow lands", async (t) => {
  const s = await withCrystal(t);
  assert.deepEqual(await freeze(s), [], "no blow landed");
  assert.equal(Round.inPrison(s.player), false);
  assert.deepEqual([crystals(s), heard(s, CRYSTAL_LINE)], [0, 1]);
  await s.ticks(2);
  assert.equal(Warmth.warmthOf(s.player), 1000, "the meter is left behind");
  assert.equal(s.player.getHitpoints(), 90);
});

test("it stays with one who has just clicked, with one who left Auto-afk off, and under a blow that kills", async (t) => {
  for (const [why, options] of [["just clicked", { idle: 1 }], ["Auto-afk off", { off: true }], ["the blow kills", { warmth: 100 }]]) {
    const s = await withCrystal(t, options);
    const blows = await freeze(s, () => s.player.blows.length > 0, 12);
    assert.equal(blows.length, 1, why);
    assert.deepEqual([crystals(s), heard(s, CRYSTAL_LINE)], [1, 0], why);
  }
});
