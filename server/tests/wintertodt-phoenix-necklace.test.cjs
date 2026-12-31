// Run after `yarn build`: node --test tests/wintertodt-phoenix-necklace.test.cjs
//
// A phoenix necklace at the Wintertodt (Wiki, Warmth: "a Phoenix Necklace will also activate at 20% or less and restore the
// warmth meter"; Phoenix necklace: it goes before a ring of life). A player walks through the Doors of Dinh and stands in the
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

before(async () => { await boot(); Attacks.useRandom(() => 0.999); });
beforeEach(() => { if (Round.isActive()) Round.endRound(); });
after(() => { if (Round.isActive()) Round.endRound(); Attacks.useRandom(Math.random); });

/** Someone in the prison, wearing these, with `warmth` left. */
async function inside(t, worn, warmth, seed = 7) {
  const s = await scenario(t, { at: [1630, 3962], seed, skills: { firemaking: 99, hitpoints: 90 }, inventory: worn.map((name) => [name, 1]) });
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
