// Run after `yarn build`: node --test tests/wintertodt-life-savers.test.cjs
//
// A phoenix necklace at the Wintertodt (Wiki, Warmth: "a Phoenix Necklace will also activate at 20% or less and restore the
// warmth meter"; Phoenix necklace: it goes before a ring of life), and an escape crystal with Auto-afk on (Wiki, Wintertodt: "The
// inactivity auto-tele feature of an Escape crystal will also activate if enabled"). A player stands in the cold of a
// real round (helpers/wintertodt-cold.cjs).
const assert = require("node:assert/strict");
const { before, beforeEach, after, test } = require("node:test");
const { CRYSTAL_LINE, Round, Warmth, crystals, freeze, heard, hold, inside, setDice, wears, withCrystal } = require("./helpers/wintertodt-cold.cjs");

const { PluginManager } = require("../dist/plugins/PluginManager");

const NECKLACE_LINE = "Your phoenix necklace heals you, but is destroyed in the process.";
const RING_LINE = "Your ring of life saves you and is destroyed in the process.";

hold({ before, beforeEach, after });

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
  setDice(1);
  for (let tick = 0; tick < 300 && !(Round.isActive() && Round._round.ticks % 20 === 12); tick++) await s.ticks(1);
  setDice(0.3);
  await s.ticks(13);
  assert.equal(Round._round.ticks % 20, 5);
  s.player.blows.length = 0;
}

test("the other blow of the same tick is dropped, and the ring stays", async (t) => {
  const cold = await inside(t, [], 1000);
  await beforeBoth(cold);
  await cold.ticks(1);
  assert.equal(cold.player.blows.length, 2, "without a necklace both land");
  setDice(1);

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

/** wornitems:equipment, the button of the Equipment Stats window. */
const EQUIPMENT_STATS = { groupId: 387, childId: 1, widgetId: (387 << 16) | 1 };

test("an open window doesn't stop the crystal: it is closed, as the ring of life closes it", async (t) => {
  const s = await withCrystal(t, { idle: 5 });
  s.sdk.client.write.send({ type: "widget_action", ...EQUIPMENT_STATS, buttonNum: 1, slot: -1, itemId: -1 });
  await s.ticks(1);
  assert.equal(s.player.busy(), true, "the window is open");
  await s.ticks(60);
  assert.deepEqual([await freeze(s), crystals(s), heard(s, CRYSTAL_LINE)], [[], 0, 1]);
  assert.deepEqual([Round.inPrison(s.player), s.player.busy()], [false, false]);
});

for (const [where, point] of [["Lumbridge", null], ["Camelot", "camelot"]]) {
  test(`in the Demonic Pacts League the crystal takes an idle player to the league's home, with their respawn point in locked ${where}`, async (t) => {
    const s = await withCrystal(t);
    const { player } = s, Leagues = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
    player.setProfile("league");
    player.setAttribute("league:type", 6);
    // Varlamore, open from the start, and Kourend with the Wintertodt.
    player.setAttribute("league:areas", [...Leagues.league(6).defaults, [...Leagues.areas.values()].find((area) => /Kourend/.test(area.name)).id]);
    require("../plugins/modes/leaguepacts/Common.LeaguePacts").forgetLeague(player);
    if (point) {
      player.setAttribute("respawn-point:unlocked", [point]);
      player.setAttribute("respawn-point:point", point);
    }
    const home = { player, tile: s.core.GameConstants.DEFAULT_LOCATION };
    PluginManager.emitCustomEvent("league:respawn-tile", home);
    assert.notEqual(home.tile, s.core.GameConstants.DEFAULT_LOCATION, "not Lumbridge");
    assert.deepEqual([await freeze(s), crystals(s), heard(s, CRYSTAL_LINE)], [[], 0, 1]);
    assert.equal(player.getLocation().equals(home.tile), true, String(player.getLocation()));
  });
}
