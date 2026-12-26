// Run after `yarn build`: node --test tests/theatre-vasilias-bounce.test.cjs
// Hard Mode's Nylocas Vasilias: the balls his magic attack sends on from the raider it hits. Who gets one, when it leaves, how
// hard it lands, and what becomes of it as the room is won or as somebody dies or leaves.
const h = require("./helpers/theatre-raid.cjs")("theatre-vasilias-bounce");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Raid, Shared, FULL, OUTSIDE, at, crystal, fight, heal, hitpoints, stand, ticks } = h;

/** What he hits, and what else his balls dealt: the eight in rsprox.net 1837 and 1852 that didn't kill, [first hit, tiles, ball]. */
const RECORDED = [[23, 1, 13], [15, 4, 35], [12, 2, 13], [9, 1, 5], [13, 1, 7], [7, 1, 3], [7, 2, 8], [6, 1, 3]];
/** The first raider's tile, that tile again, and one, two and four tiles off it. */
const HERE = { x: 3291, y: 4245 };
const TILES = [HERE, HERE, { x: 3292, y: 4246 }, { x: 3291, y: 4247 }, { x: 3295, y: 4244 }];
/** The last ball has landed by then: his shot and one ball, up to 7 ticks each. */
const ALL_LANDED = 16;
const BALL = 1610;
/** How long his shot flies to the first raider, in ticks. */
const FLIES = 3;
/** The most he hits in Hard. */
const HIGHEST = 105;
// Assertions compare names, ids and numbers: printing a player or a raid that differs takes gigabytes.

/** Vasilias in his magic form, who only attacks when told to: `swing(roll)` hits the first player for `roll`, or for what the dice say. */
async function vasilias(t) {
  const { raid, room, party } = await fight(t, TILES.length, "NYLOCAS", "hard");
  for (const { player } of party) player.setAutoRetaliate(false); // they would walk up to him
  const line = () => party.forEach((client, index) => stand(client, TILES[index]));
  line();
  for (const nylo of room.nylos) room.despawn(nylo); // the first wave would hurt them too
  room.nylos.clear();
  room.summonVasilias();
  const npc = room.vasilias;
  const tickBoss = room.tickBoss.bind(room);
  let holds = true;
  t.mock.method(room, "tickBoss", (...args) => {
    if (npc.__boss.form === null) tickBoss(...args);
    if (!holds) return;
    npc.getCombat().reset();
    npc.getCombat().setAttackDelay(10);
  });
  for (let tick = 0; tick < 10 && npc.__boss.form === null; tick++) ticks(1);
  room.changeForm(npc, "magic");
  // Every ball: the tile it leaves, whose it is, and when; and what it deals, as the room hands it out.
  const sent = [];
  const { projectile, damage } = Shared;
  t.mock.method(Shared, "projectile", (area, from, to, id, ...rest) => {
    if (id === BALL && from !== npc) sent.push({ from: [Shared.tileOf(from).x, Shared.tileOf(from).y], to: party.findIndex(({ player }) => player === to), tick: Shared.cycle() });
    return projectile(area, from, to, id, ...rest);
  });
  const dealt = new Map();
  t.mock.method(Shared, "damage", (player, amount, mask) => {
    const index = party.findIndex((client) => client.player === player);
    if (index >= 0) dealt.set(index, [...dealt.get(index) ?? [], amount]);
    damage(player, amount, mask);
  });
  let rolled = null;
  let wanted = null;
  const styledHit = room.styledHit.bind(room);
  t.mock.method(room, "styledHit", (...args) => {
    let hit = styledHit(...args);
    for (let tries = 0; wanted !== null && hit.getTotalDamage() !== wanted && tries < 50000; tries++) hit = styledHit(...args);
    rolled = hit.getTotalDamage();
    return hit;
  });
  /** His next attack, just thrown. */
  const swing = (roll = null) => {
    [rolled, wanted, holds] = [null, roll, false];
    dealt.clear();
    sent.length = 0;
    npc.getCombat().setAttackDelay(0);
    npc.getCombat().attack(party[0].player);
    for (let tick = 0; tick < 15 && rolled === null; tick++) ticks(1); // he may have to walk up first
    npc.getCombat().reset();
    holds = true;
    assert.equal(roll === null ? rolled !== null : rolled === roll, true, `he attacks: ${rolled}, not ${roll ?? "a hit"}`);
    return rolled;
  };
  /** What each of the five was dealt by balls. */
  const balls = () => party.map((_, index) => dealt.get(index) ?? []);
  /** Until his shot lands and the balls leave. */
  const lands = () => { for (let tick = 0; tick < 10 && sent.length === 0; tick++) ticks(1); assert.equal(sent.length > 0, true, "balls leave"); };
  return { raid, room, party, npc, line, swing, lands, sent, balls };
}

test("as his hit lands, a ball goes to everyone off that tile at once, the harder the further it flies, up to four tiles", async (t) => {
  const { party, swing, sent, balls } = await vasilias(t);
  const expected = { 23: [13, 26, 53], 15: [8, 17, 35], 12: [6, 13, 28], 9: [5, 10, 21], 13: [7, 15, 30], 7: [3, 8, 16], 6: [3, 6, 14] };
  for (const roll of Object.keys(expected).map(Number)) {
    heal(party);
    swing(roll);
    ticks(ALL_LANDED);
    assert.deepEqual(balls(), [[], [], ...expected[roll].map((amount) => [amount])], `a hit of ${roll}`);
    assert.deepEqual(sent.map(({ from, to }) => [...from, to]), [2, 3, 4].map((to) => [HERE.x, HERE.y, to]), "all from the first raider's tile");
    assert.equal(new Set(sent.map(({ tick }) => tick)).size, 1, "and all on one tick");
    // Taken off them too, but for a point or two they regain in the meantime.
    const regained = [roll, 0, ...expected[roll]].map((taken, index) => hitpoints(party[index]) - (FULL - taken));
    assert.equal(regained.every((points) => points >= 0 && points <= 2), true, `a hit of ${roll}: ${regained}`);
  }
  for (const [first, tiles, ball] of RECORDED) {
    assert.equal(expected[first][[1, 2, 4].indexOf(tiles)], ball, `recorded at ${tiles} tiles of a hit of ${first}`);
  }
  // Ours: 1.75 of the hit at three tiles, and no more beyond four.
  for (const [x, ball] of [[HERE.x + 3, 21], [HERE.x + 5, 28], [HERE.x + 9, 28]]) {
    stand(party[4], { x, y: HERE.y });
    ticks(1); // he doesn't attack somebody who has moved this tick
    heal(party);
    swing(12);
    ticks(ALL_LANDED);
    assert.deepEqual(balls()[4], [ball], `${x - HERE.x} tiles off`);
  }
});

test("one ball deals at most 75, once the distance is counted", async (t) => {
  const { party, swing, balls } = await vasilias(t);
  // [his hit, its share at one, two and four tiles, what the balls deal]. 1852 has 80 of a 54 and 85 of a 45, both at four tiles
  // and over this cap, which is ours.
  for (const [roll, share, dealt] of [
    [32, [18, 37, 74], [18, 37, 74]],
    [33, [18, 38, 77], [18, 38, 75]],
    [45, [25, 52, 105], [25, 52, 75]],
    [54, [30, 62, 126], [30, 62, 75]],
    [64, [36, 74, 149], [36, 74, 75]],
    [65, [37, 75, 152], [37, 75, 75]],
    [66, [37, 76, 154], [37, 75, 75]],
    [88, [50, 102, 205], [50, 75, 75]],
  ]) {
    heal(party);
    swing(roll);
    ticks(ALL_LANDED);
    assert.deepEqual(balls(), [[], [], ...dealt.map((amount) => [amount])], `a hit of ${roll}, for ${share} before the cap`);
  }
});

test("no ball kills a raider at 99 hitpoints, not even off his highest hit", async (t) => {
  const { raid, party, swing, balls } = await vasilias(t);
  const [first, three, ...others] = party;
  stand(three, { x: HERE.x + 3, y: HERE.y });
  // A hit takes no more than its raider has: 105 of one boosted to 120, then all 99 of one who isn't, and dies of it.
  for (const [has, takes, atOne] of [[120, HIGHEST, 59], [FULL, FULL, 56]]) {
    ticks(1); // he doesn't attack somebody who has moved this tick
    heal(party);
    first.player.setHitpoints(has);
    swing(takes);
    ticks(ALL_LANDED);
    assert.equal(raid.member(first.player).jailed, has === takes, `the first raider, ${takes} of ${has}`);
    assert.deepEqual(balls(), [[], [75], [atOne], [75], [75]], `three, one, two and four tiles off a hit of ${takes}`);
    for (const [client, dealt] of [[three, 75], [others[0], atOne], [others[1], 75], [others[2], 75]]) {
      const regained = hitpoints(client) - (FULL - dealt);
      assert.deepEqual([raid.member(client.player).jailed, regained >= 0 && regained <= 2], [false, true], `${hitpoints(client)} left of ${FULL} after ${dealt}`);
    }
  }
});

test("a hit of 0 sends no ball, and his hit on the first raider is an ordinary one", async (t) => {
  const { party, swing, sent, balls } = await vasilias(t);
  const { PrayerHandler } = h.core;
  const [{ player }] = party;
  heal(party);
  swing(0);
  ticks(ALL_LANDED);
  assert.deepEqual([sent.length, balls()], [0, [[], [], [], [], []]]);
  // Protect from Magic leaves a quarter of his 105 (recorded: 15 at most of 11 prayed ones, with raiders standing apart).
  const { PRAYER } = h.core.Skill;
  const hits = [];
  for (let round = 0; round < 40; round++) {
    heal(party);
    player.getSkillManager().setMaxLevels(PRAYER, 99, false).setCurrentLevel(PRAYER, 99, false);
    if (!Shared.isProtected(player, "magic")) PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.PROTECT_FROM_MAGIC);
    assert.equal(Shared.isProtected(player, "magic"), true);
    hits.push(swing());
    ticks(ALL_LANDED);
    assert.equal(sent.length, hits.at(-1) > 0 ? 3 : 0, `balls after a hit of ${hits.at(-1)}`);
  }
  assert.equal(Math.max(...hits) <= 26 && Math.max(...hits) > 0, true, `prayed: ${hits}`);
});

test("who gets a ball and how hard it lands is settled as the hit lands", async (t) => {
  const { party, line, swing, lands, balls } = await vasilias(t);
  const [, same, one, two, four] = party;
  // Apart as he attacks, together as it lands: nobody gets one (1852 t1770).
  heal(party);
  swing(12);
  for (const client of [one, two, four]) stand(client, HERE);
  ticks(ALL_LANDED);
  assert.deepEqual(balls(), [[], [], [], [], []], "together again");
  // Together as he attacks, apart as it lands.
  for (const client of [one, two, four]) stand(client, HERE);
  heal(party);
  swing(12);
  stand(same, { x: 3295, y: 4244 });
  ticks(ALL_LANDED);
  assert.deepEqual(balls(), [[], [28], [], [], []], "stepped off");
  // Beside the first raider by the time the ball arrives: it deals what it left with (1852 t6812 and t6815).
  line();
  ticks(1); // he doesn't attack somebody who has moved this tick
  heal(party);
  swing(12);
  lands();
  stand(four, HERE);
  stand(two, { x: 3300, y: 4244 });
  ticks(ALL_LANDED);
  assert.deepEqual(balls(), [[], [], [6], [13], [28]], "moved under the ball");
});

test("a ball on its way as the room is won hurts nobody", async (t) => {
  for (let waited = 0; waited < 3; waited++) {
    const { raid, room, party, swing, lands } = await vasilias(t);
    stand(party[4], { x: 3300, y: 4253 }); // the longest flight
    swing(60);
    lands();
    ticks(waited);
    room.complete();
    for (let tick = 0; tick <= ALL_LANDED; tick++) {
      assert.deepEqual(party.map(hitpoints), party.map(() => FULL), `won ${waited} ticks after they left, ${tick} ticks on`);
      ticks(1);
    }
    for (const { player } of party) raid.leave(player, "");
    ticks(4);
  }
});

test("as he dies, his hit still in the air sends no ball, and the balls that have left still land", async (t) => {
  const air = await vasilias(t);
  air.swing(12);
  air.npc.setHitpoints(0);
  ticks(ALL_LANDED);
  assert.deepEqual([air.sent.length, air.party.map(hitpoints)], [0, air.party.map(() => FULL)]);
  // 1852: the balls leave at t6812, he is at 0 at t6814, and they land at t6815.
  const left = await vasilias(t);
  left.swing(12);
  left.lands();
  left.npc.setHitpoints(0);
  ticks(ALL_LANDED);
  assert.deepEqual(left.balls(), [[], [], [6], [13], [28]]);
});

test("a ball to somebody who leaves by escape crystal misses them, and the others get theirs", async (t) => {
  const { party, swing, lands, sent, balls } = await vasilias(t);
  const gone = party[4];
  stand(gone, { x: 3300, y: 4253 });
  heal(party);
  swing(12);
  lands();
  assert.equal(sent.some(({ to }) => to === 4), true, "one is on its way to them");
  await crystal(gone); // out two ticks after the click, before it lands
  ticks(ALL_LANDED);
  assert.deepEqual([at(gone), hitpoints(gone), Raid.raidOf(gone.player) === null], [OUTSIDE, FULL, true]);
  assert.deepEqual(balls(), [[], [], [6], [13], []]);
});

test("a hit that kills the first raider sends its balls all the same, and one who left before it landed sends none", async (t) => {
  const { raid, party, swing, balls } = await vasilias(t);
  const [first] = party;
  first.player.setHitpoints(12);
  swing(12);
  ticks(ALL_LANDED);
  assert.equal(raid.member(first.player).jailed, true);
  assert.deepEqual(balls(), [[], [], [6], [13], [28]]);
  const next = await vasilias(t);
  next.swing(12);
  next.raid.leave(next.party[0].player, "");
  ticks(ALL_LANDED);
  assert.deepEqual(next.sent, []);
});

test("the balls deal their share of what his hit takes as it lands, not of what he rolled", async (t) => {
  const { party, npc, swing, lands, sent, balls } = await vasilias(t);
  const [first] = party;
  const { ELYSIAN_SPIRIT_SHIELD } = h.core.ItemIdentifiers;
  // An elysian spirit shield takes a quarter off as it lands: 15 of 20.
  heal(party);
  first.player.getEquipment().setItem(h.core.Equipment.SHIELD_SLOT, new h.core.Item(ELYSIAN_SPIRIT_SHIELD, 1));
  swing(20);
  const luck = t.mock.method(Math, "random", () => 0); // it does so 7 times in 10
  lands();
  luck.mock.restore();
  assert.equal(hitpoints(first), FULL - 15);
  ticks(ALL_LANDED);
  assert.deepEqual(balls(), [[], [], [8], [17], [35]], "the shield");
  first.player.getEquipment().setItem(h.core.Equipment.SHIELD_SLOT, new h.core.Item(-1, 0));
  // Fewer hitpoints left by then than he rolled: 12 of 20.
  heal(party);
  swing(20);
  first.player.setHitpoints(12);
  lands();
  assert.equal(hitpoints(first), 0);
  ticks(ALL_LANDED);
  assert.deepEqual(balls(), [[], [], [6], [13], [28]], "the last hitpoints");
  assert.equal(npc.getHitpoints() > 0 && new Set(sent.map(({ tick }) => tick)).size === 1, true);
});

/** How the first raider leaves, and how many ticks after the attack is too late to get out before his hit lands. */
const LEAVES = {
  "uses an escape crystal": { goes: crystal, tooLate: FLIES - 1 }, // outside the tick after the click has been acted on
  resigns: { goes: async ({ player }, raid) => raid.leave(player, ""), tooLate: FLIES },
  "logs out": { goes: async ({ player }) => { player.getForcedLogoutTimer().start(0); player.requestLogout(); }, tooLate: FLIES },
};
for (const [how, { goes, tooLate }] of Object.entries(LEAVES)) {
  test(`the first raider ${how} with his hit in the air: no ball leaves unless it lands on them in the raid`, async (t) => {
    for (let waited = 0; waited <= tooLate + 1; waited++) {
      const { raid, party, swing, sent, balls } = await vasilias(t);
      const [first] = party;
      heal(party);
      swing(20);
      for (let tick = 0; tick < ALL_LANDED; tick++) {
        if (tick === waited) await goes(first, raid);
        ticks(1);
      }
      const when = `${waited} ticks after the attack`;
      assert.equal(raid.players.includes(first.player), false, when);
      const lands = waited >= tooLate;
      assert.deepEqual([sent.length, balls()], lands ? [3, [[], [], [11], [23], [46]]] : [0, [[], [], [], [], []]], when);
      for (const player of [...raid.players]) raid.leave(player, "");
      ticks(4);
    }
  });
}

test("everybody's tile is the one they are on in the first raider's own turn", async (t) => {
  const { World, core: { Location } } = h;
  const { party, line, swing, sent } = await vasilias(t);
  const [first, , one] = party;
  const beside = { x: HERE.x + 1, y: HERE.y };
  // [their turn comes before the first raider's, steps onto the tile or off it, how many balls]. 1852 t1771 is the first, t6681 the last.
  for (const [before, onto, flies] of [[true, true, 0], [false, true, 1], [true, false, 1], [false, false, 0]]) {
    line();
    for (const client of party.slice(1)) stand(client, HERE);
    stand(one, onto ? beside : HERE);
    ticks(1);
    heal(party);
    const others = World.playerProcessOrder.filter((player) => player !== one.player);
    others.splice(others.indexOf(first.player) + (before ? 0 : 1), 0, one.player);
    World.playerProcessOrder = others;
    World.nextPlayerOrderShuffleCycle = Shared.cycle() + 100;
    swing(12);
    ticks(FLIES - 1);
    const { x, y } = onto ? HERE : beside;
    one.player.setNeedsPlacement(false); // no client here says it has placed them
    one.player.getMovementQueue().addFirstStep(new Location(x, y, 0));
    ticks(1);
    const when = `${before ? "before" : "after"} the first raider's turn, ${onto ? "onto" : "off"} the tile`;
    assert.deepEqual([hitpoints(first), at(one).slice(0, 2)], [FULL - 12, [x, y]], when);
    assert.deepEqual(sent.map(({ to }) => to), flies ? [2] : [], when);
    ticks(ALL_LANDED);
  }
});
