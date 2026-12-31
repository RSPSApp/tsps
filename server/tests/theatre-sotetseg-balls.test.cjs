// Run after `yarn build`: node --test tests/theatre-sotetseg-balls.test.cjs
// Sotetseg's ball: it splits a tick before it hits, and the right prayer shows a 0 (275 blocked balls in ten rsprox.net recordings).
const h = require("./helpers/theatre-raid.cjs")("theatre-sotetseg-balls");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Shared, FULL, fight, heal, hitpoints, ticks } = h;

const { GRAPHIC } = require("../plugins/minigames/tob/Sotetseg.TheatreOfBlood");
const STYLES = { [GRAPHIC.MAGIC]: "magic", [GRAPHIC.RANGED]: "ranged" };
// Assertions compare numbers and names: printing a player or a raid that differs takes gigabytes.

/**
 * One ball of his at `size` raiders, each praying against what comes at them if `prays`: what was thrown and what each was shown,
 * by the ticks since the throw.
 */
async function ball(t, size, prays) {
  const { raid, room, party } = await fight(t, size, "SOTETSEG");
  const { PrayerHandler, Skill } = h.core;
  const PRAYERS = { magic: PrayerHandler.PROTECT_FROM_MAGIC, ranged: PrayerHandler.PROTECT_FROM_MISSILES };
  const who = (player) => party.findIndex((client) => client.player === player);
  heal(party);
  for (const { player } of party) player.getSkillManager().setMaxLevels(Skill.PRAYER, FULL, false).setCurrentLevel(Skill.PRAYER, FULL, false);
  let start = null;
  const thrown = [];
  const { projectile } = Shared;
  t.mock.method(Shared, "projectile", (area, from, to, id, ...rest) => {
    start ??= Shared.cycle();
    thrown.push({ at: Shared.cycle() - start, from: who(from), to: who(to), style: STYLES[id] });
    for (const prayer of Object.values(PRAYERS)) PrayerHandler.deactivatePrayer(to, prayer);
    if (prays) PrayerHandler.activatePrayerPrayerId(to, PRAYERS[STYLES[id]]);
    return projectile(area, from, to, id, ...rest);
  });
  const shown = [];
  for (const { player } of party) {
    const show = player.addTickHit.bind(player);
    t.mock.method(player, "addTickHit", (hit) => { shown.push({ at: Shared.cycle() - start, who: who(player), damage: hit.getDamage(), mask: hit.getHitmask() }); return show(hit); });
  }
  for (let i = 0; i < 30 && start === null; i++) ticks(1);
  room.attack = () => {};
  ticks(20);
  const praying = party.map(({ player }) => Object.values(PRAYERS).some((prayer) => PrayerHandler.isActivated(player, prayer)));
  const state = { thrown, shown, praying, left: party.map(hitpoints) };
  for (const { player } of party) raid.leave(player, "");
  ticks(4);
  return state;
}

test("a blocked ball shows a 0 on the 7th tick and has split on the 6th; the split ones show theirs", async (t) => {
  const { HitMask } = h.core;
  const { thrown: [first, ...split], shown, praying, left } = await ball(t, 3, true);
  assert.deepEqual([first.from, first.style], [-1, "magic"]);
  assert.deepEqual(split.map(({ at, from }) => [at, from]), [[6, first.to], [6, first.to]], "off the raider it is about to hit");
  assert.deepEqual([split.map(({ style }) => style).sort(), new Set([first, ...split].map(({ to }) => to)).size], [["magic", "ranged"], 3]);
  assert.deepEqual(shown.map(({ who, damage, mask }) => [who, damage, mask]).sort((a, b) => a[0] - b[0]), [0, 1, 2].map((who) => [who, 0, HitMask.BLUE]));
  assert.equal(shown.find(({ who }) => who === first.to).at, 7);
  for (const { to } of split) assert.ok(shown.find(({ who }) => who === to).at > 6 + 3, "later, and once");
  assert.deepEqual([praying, left], [[true, true, true], [FULL, FULL, FULL]], "their prayers stay on");
});

test("one that isn't blocked hurts on the same tick, splits all the same and turns the prayer off", async (t) => {
  const { thrown, shown, praying, left } = await ball(t, 2, false);
  const [first, second] = thrown;
  assert.deepEqual([thrown.length, second.at, second.from], [2, 6, first.to]);
  assert.deepEqual([shown.length, shown[0].at, shown[0].who], [2, 7, first.to]);
  assert.ok(shown.every(({ damage }) => damage > 0) && left.every((hp) => hp < FULL));
  assert.deepEqual(praying, [false, false]);
});

test("alone, there is nobody for it to split to", async (t) => {
  const { thrown, shown } = await ball(t, 1, true);
  assert.deepEqual([thrown.length, shown.map(({ at, damage }) => [at, damage])], [1, [[7, 0]]]);
});
