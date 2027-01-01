// Run after `yarn build`: node --test tests/theatre-sotetseg-balls.test.cjs
// Sotetseg's ball: it splits a tick before it hits, and the right prayer shows a 0 (259 blocked balls in nine rsprox.net recordings).
const h = require("./helpers/theatre-raid.cjs")("theatre-sotetseg-balls");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Shared, FULL, fight, heal, hitpoints, stand, ticks } = h;

const { GRAPHIC } = require("../plugins/minigames/tob/Sotetseg.TheatreOfBlood");
const STYLES = { [GRAPHIC.MAGIC]: "magic", [GRAPHIC.RANGED]: "ranged" };
// Assertions compare numbers and names: printing a player or a raid that differs takes gigabytes.

/**
 * One ball of his at `size` raiders, each praying against what comes at them if `prays`: what was thrown and what each was shown and
 * told, by the ticks since the throw. `before` runs before each tick from the throw's next on.
 */
async function ball(t, size, prays, before = () => {}) {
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
  const told = [];
  for (const { player } of party) {
    const send = player.sendMessage.bind(player);
    t.mock.method(player, "sendMessage", (line) => { if (/injured/.test(line)) told.push([Shared.cycle() - start, who(player), line]); return send(line); });
  }
  for (let i = 0; i < 30 && start === null; i++) ticks(1);
  room.attack = () => {};
  for (let tick = 1; tick <= 20; tick++) {
    before({ tick, room, party, target: party[thrown[0].to] });
    ticks(1);
  }
  const praying = party.map(({ player }) => Object.values(PRAYERS).some((prayer) => PrayerHandler.isActivated(player, prayer)));
  const state = { thrown, shown, told, praying, left: party.map(hitpoints) };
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
  const { thrown, shown, told, praying, left } = await ball(t, 2, false);
  const [first, second] = thrown;
  assert.deepEqual([thrown.length, second.at, second.from], [2, 6, first.to]);
  assert.deepEqual([shown.length, shown[0].at, shown[0].who], [2, 7, first.to]);
  assert.ok(shown.every(({ damage }) => damage > 0) && left.every((hp) => hp < FULL));
  assert.deepEqual(praying, [false, false]);
  assert.deepEqual(told, shown.map(({ at, who }) => [at, who, "@mes_hl_red@You've been injured and can't use protection prayers!</col>"]));
});

test("it splits only to raiders within 9 tiles of the one it is about to hit (375 of 376)", async (t) => {
  for (const [away, split] of [[9, 1], [10, 0]]) {
    const { thrown } = await ball(t, 2, true, ({ tick, party, target }) => {
      if (tick > 6) return;
      const [x, y, z] = [3270, 4315, 0];
      stand(target, { x, y, z });
      stand(party.find((client) => client !== target), { x: x + away, y, z });
    });
    assert.equal(thrown.length, 1 + split, `${away} tiles`);
  }
});

test("it splits to one who has fallen too, where nothing lands, but not to one in the cell (rsprox.net 1852 t2335, t7035)", async (t) => {
  let fallen, jailed;
  const { thrown: [, ...split], shown } = await ball(t, 3, true, ({ tick, room, party, target }) => {
    if (tick === 3) {
      fallen = party.findIndex((client) => client !== target);
      Shared.damage(party[fallen].player, FULL);
    }
    if (tick === 6) assert.equal(party[fallen].player.getHitpoints(), 0);
  });
  assert.equal(split.length, 2);
  assert.ok(split.some(({ to }) => to === fallen));
  assert.deepEqual(shown.filter(({ who }) => who === fallen).map(({ damage }) => damage), [FULL]);

  const { thrown: [, ...other] } = await ball(t, 3, true, ({ tick, room, party, target }) => {
    if (tick !== 5) return;
    jailed = party.findIndex((client) => client !== target);
    for (const client of party) stand(client, { x: 3274, y: 4312 }); // 4 tiles from the cell, so that the range isn't what keeps it away
    room.raid.jail(party[jailed].player, room);
  });
  assert.deepEqual(other.map(({ to }) => to === jailed), [false]);
});

test("on the tick a maze begins, or the room is won, nothing splits (0 of 12); a tick before it does", async (t) => {
  const HP = { maze: (npc) => npc.setHitpoints(Math.floor(npc.getMaxHitpoints() * 0.6)), win: (npc) => npc.setHitpoints(0) };
  // The win comes four ticks after the one that sees him without hitpoints.
  for (const [what, on, split] of [["maze", 5, 0], ["maze", 6, 0], ["maze", 7, 2], ["win", 1, 0], ["win", 2, 0], ["win", 3, 2]]) {
    const { thrown } = await ball(t, 3, true, ({ tick, room }) => { if (tick === on) HP[what](room.sotetseg); });
    assert.equal(thrown.length, 1 + split, `${what}, ${on} ticks after the throw`);
  }
});

test("alone, there is nobody for it to split to", async (t) => {
  const { thrown, shown } = await ball(t, 1, true);
  assert.deepEqual([thrown.length, shown.map(({ at, damage }) => [at, damage])], [1, [[7, 0]]]);
});
