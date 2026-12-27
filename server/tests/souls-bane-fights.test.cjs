// Run after `yarn build`: node --test tests/souls-bane-fights.test.cjs
//
// A Soul's Bane's fights in a ticking world, against rsprox.com 00053d5da5cb4fbdbfb6a77609269945 and
// ef167fcf0e574c6e8a2779b2f3f738b0 (both revision 243, normal worlds): what each creature does on which tick, where the
// next one appears, and how far they roam.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const W = require("./helpers/boss-world.cjs");
require("./helpers/clean-hook-log.cjs");
require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

let core, api, quest;
const log = [];
let visitor = null;

before(async () => {
  ({ core, api } = await W.start([[3310, 3455], [3222, 3218]], { questsDone: false }));
  quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((entry) => entry.key === "a_souls_bane");
  api.onCombatHitResolved(({ attacker, target, hit }) => log.push([core.World.getProcessCycle(), "hit", target.isPlayer?.() ? attacker?.getId?.() : target.getId(), hit.getTotalDamage(), target.isPlayer?.()]));
  const send = core.Projectile.prototype.sendProjectile;
  core.Projectile.prototype.sendProjectile = function sendProjectile(...args) {
    log.push([core.World.getProcessCycle(), "shot", this.projectileId ?? this.getProjectileId?.(), this.speed ?? this.getSpeed?.(), this]);
    return send.apply(this, args);
  };
  const spawn = PM.spawnNpc;
  PM.spawnNpc = function spawnNpc(...args) {
    const npc = spawn.apply(this, args);
    if (visitor && npc?.isOwnerOnly?.()) {
      visitor.beasts.push(npc);
      npc.born = { tick: now(), tile: source(visitor, npc.getLocation()), id: npc.getId() };
      const play = npc.performAnimation.bind(npc);
      npc.performAnimation = (animation) => { log.push([now(), "anim", npc.getId(), animation.getId(), npc]); return play(animation); };
    }
    return npc;
  };
});
after(W.stop);

const now = () => core.World.getProcessCycle();

/** A player in the quest's room for `stage`, their beasts in `beasts` as they appear. */
async function inRoom(t, stage) {
  log.length = 0;
  const p = W.player(t, [3309, 3452, 0]);
  p.setAttribute("account:onboarded", true);
  p.setAttribute("souls-bane:rope-attached", 1);
  quest.setStage(p, stage);
  p.beasts = [];
  visitor = p;
  const sender = p.getPacketSender(), areaSound = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (id, x, y, level, loops, delay) => {
    log.push([now(), "area sound", id, delay, source(p, new core.Location(x, y, level))]);
    return areaSound(id, x, y, level, loops, delay);
  };
  await W.send(p, { type: "object_option", id: 13968, x: 3310, y: 3452, clickType: 1 });
  W.tick(8);
  assert.ok(p.getPrivateArea(), "in the rift");
  return p;
}

const source = (p, location) => {
  const there = p.getPrivateArea().toSource(location);
  return [there.getX(), there.getY()];
};
const put = (p, [x, y]) => p.moveTo(p.getPrivateArea().sourceTile(x, y, 0));
/** Stands a creature on a tile of the room, which is its place from then on. */
const move = (p, npc, [x, y]) => {
  const tile = p.getPrivateArea().sourceTile(x, y, 0);
  npc.moveTo(tile);
  npc.setSpawnPosition(tile);
  npc.getMovementCoordinator().setRadius(0);
};
const alive = (p, ...ids) => p.beasts.filter((npc) => ids.includes(npc.getCurrentDefinition().getId()) && npc.isRegistered() && npc.getHitpoints() > 0
  && npc.getPrivateArea() === p.getPrivateArea());
const varbit = (p, id) => p.getPacketSender().getVarbit(id);
const shots = (id) => log.filter(([, kind, projectile]) => kind === "shot" && projectile === id);
/** Ticks from the first shot of this projectile to the first hit on the player after it. */
const flight = (id) => {
  const [[from, , , end]] = shots(id);
  return [end, log.find(([tick, kind, , , onPlayer]) => kind === "hit" && onPlayer && tick > from)[0] - from];
};
/** The area sounds of the first shot of this projectile: [sound, delay, where it is heard from]. */
const heard = (id, sounds) => {
  const [[from]] = shots(id);
  return log.filter(([tick, kind, sound]) => tick === from && kind === "area sound" && sounds.includes(sound)).map(([, , ...sound]) => sound);
};
const gaps = (ticks) => ticks.slice(1).map((tick, index) => tick - ticks[index]);

test("a slain bear leaves a unicorn and a slain unicorn a bear, on the tick after the last hit", async (t) => {
  const p = await inRoom(t, 2);
  const kill = (npc) => {
    npc.setHitpoints(0);
    const from = now();
    W.tick(1);
    const next = p.beasts.at(-1);
    assert.equal(next.born.tick - from, 1);
    return next;
  };
  const [bear] = alive(p, 1060);
  let next = kill(bear);
  assert.deepEqual([next.born.id, next.born.tile], [1061, [3014, 5228]]); // rsprox ef167fcf tick 1879
  next = kill(next);
  assert.deepEqual([next.born.id, next.born.tile], [1060, [3023, 5244]]); // rsprox 00053d5d tick 572
  next = kill(alive(p, 1062)[0]);
  assert.equal(next.born.id, 1065);
  next = kill(next);
  assert.equal(next.born.id, 1062);
});

const radius = (npc) => npc.getMovementCoordinator().getRadius();

test("the angry beasts roam as far as recorded, and no farther", async (t) => {
  const p = await inRoom(t, 2);
  assert.deepEqual([1060, 1061, 1062, 1065].map((id) => radius(alive(p, id)[0])), [11, 4, 8, 3]);
});

test("the confusion beasts roam as far as recorded, and no farther", async (t) => {
  const p = await inRoom(t, 6);
  assert.deepEqual(alive(p, 1067, 1068, 1069, 1070, 1071).map(radius), [3, 3, 3, 3, 3]);
});

test("the hopeless creatures roam as far as recorded, and no farther", async (t) => {
  const p = await inRoom(t, 8);
  assert.deepEqual(alive(p, 1072).map(radius), [14, 14, 14, 14, 14]);
});

test("each round of beasts stands in new places, two of them on the corners between the first two", async (t) => {
  const p = await inRoom(t, 6);
  const rounds = [];
  for (let round = 0; round < 5; round++) {
    const beasts = p.beasts.slice(-5);
    const [real, first, second, third, fourth] = beasts.map((npc) => npc.born.tile);
    assert.deepEqual(beasts.map((npc) => npc.born.id), [1067, 1068, 1069, 1070, 1071]);
    assert.deepEqual(third, [real[0], first[1]]);
    assert.deepEqual(fourth, [first[0], real[1]]);
    for (const [x, y] of [real, first, second]) assert.ok(x >= 3049 && x <= 3066 && y >= 5189 && y <= 5204, `${x},${y}`);
    for (const npc of beasts) {
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        assert.equal(core.RegionManager.blocked(new core.Location(npc.born.tile[0] + dx, npc.born.tile[1] + dy, 0), null), false, `${npc.born.tile} is blocked`);
      }
    }
    rounds.push(JSON.stringify([real, first, second]));
    beasts[0].setHitpoints(0);
    const from = now();
    W.tick(1);
    if (round < 4) assert.equal(p.beasts.at(-1).born.tick - from, 1, "the next round comes at once");
    assert.equal(varbit(p, 2014 + round), 1);
    assert.equal(alive(p, 1068, 1069, 1070, 1071).length, round < 4 ? 4 : 0);
  }
  assert.ok(new Set(rounds).size > 1);
  assert.equal(quest.getStage(p), 7);
});

test("no beast stands on another in any round", async (t) => {
  for (let visit = 0; visit < 8; visit++) {
    const p = await inRoom(t, 6);
    for (let round = 0; round < 5; round++) {
      const beasts = p.beasts.slice(-5), tiles = beasts.map((npc) => npc.born.tile);
      tiles.forEach(([x, y], index) => {
        for (const [ox, oy] of tiles.slice(index + 1)) assert.ok(Math.abs(x - ox) >= 2 || Math.abs(y - oy) >= 2, JSON.stringify(tiles));
      });
      beasts[0].setHitpoints(0);
      W.tick(1);
    }
    p.moveTo(new core.Location(3309, 3452, 0));
    W.tick(2);
  }
});

test("an illusion goes the tick after its eighth hit", async (t) => {
  const p = await inRoom(t, 6);
  const [illusion] = alive(p, 1068);
  move(p, illusion, [3056, 5197]);
  put(p, [3055, 5197]);
  W.tick(1);
  W.wear(p, "RUNE_SCIMITAR");
  p.getCombat().attack(illusion);
  W.until(() => varbit(p, 2037) === 8, 120);
  assert.equal(illusion.getHitpoints(), 0);
  assert.ok(p.messages.includes("Does this creature really exist?"));
  assert.ok(!p.messages.includes("That monster wasn't even real!"));
  W.tick(1);
  assert.ok(p.messages.includes("That monster wasn't even real!")); // rsprox ef167fcf ticks 2761-2762
  assert.equal(illusion.getHitpoints(), 0);
});

/** Range -> [the projectile's end, the ticks to its hit], read from the recordings' 148 shots of the beasts. */
for (const [tiles, end] of [[2, 90], [3, 95], [4, 100], [5, 105], [6, 110]]) {
  test(`a confusion beast's shot from ${tiles} tiles ends at ${end} and hits three ticks later, with no attack animation`, async (t) => {
    for (const side of ["east", "west"]) await t.test(side, async (t) => {
      const p = await inRoom(t, 6);
      const [beast] = alive(p, 1067);
      for (const other of alive(p, 1068, 1069, 1070, 1071)) other.getMovementCoordinator().setRadius(0);
      move(p, beast, [3056, 5197]);
      put(p, side === "east" ? [3057 + tiles, 5197] : [3056 - tiles, 5197]);
      W.tick(1);
      log.length = 0;
      beast.getCombat().attack(p);
      W.tick(12);
      assert.deepEqual(flight(637), [end, 3], side);
      // The shot where the beast is, and the hit, as it lands, where the player is.
      assert.deepEqual(heard(637, [385, 384]), [[385, 0, [3056, 5197]], [384, end, [side === "east" ? 3057 + tiles : 3056 - tiles, 5197]]]);
      assert.deepEqual([...new Set(log.filter(([, kind, , , npc]) => kind === "anim" && npc === beast).map(([, , , id]) => id))], [-1]);
      assert.deepEqual([...new Set(gaps(shots(637).map(([tick]) => tick)))], [4]);
    });
  });
}

/** The same of the hopeless creatures' 93. */
for (const [tiles, end, ticks] of [[1, 105, 3], [2, 110, 3], [3, 115, 3], [4, 120, 4]]) {
  test(`a hopeless creature's shot from ${tiles} tiles ends at ${end} and hits ${ticks} ticks later`, async (t) => {
    const p = await inRoom(t, 8);
    const [creature, ...others] = alive(p, 1072);
    others.forEach((other) => move(p, other, [3096, 5199]));
    move(p, creature, [3085, 5203]);
    put(p, [3085, 5204 + tiles]);
    W.tick(1);
    log.length = 0;
    creature.getCombat().attack(p);
    W.tick(12);
    assert.deepEqual(flight(634), [end, ticks]);
    assert.deepEqual(heard(634, [495]), [[495, 0, [3085, 5203]]]);
    assert.deepEqual([...new Set(gaps(shots(634).map(([tick]) => tick)))], [4]);
  });
}

test("a hopeless creature shoots first whatever the player's level; risen again it leaves them alone until it is hit", async (t) => {
  const p = await inRoom(t, 8);
  assert.ok(p.getSkillManager().getCombatLevel() > 81, "over twice its level");
  const [creature, ...others] = alive(p, 1072);
  others.forEach((other) => { move(p, other, [3096, 5199]); });
  move(p, creature, [3084, 5208]);
  put(p, [3081, 5208]); // rsprox ef167fcf tick 3664
  assert.ok(W.until(() => shots(634).length > 0, 12), "unprovoked");
  p.getCombat().attack(creature);
  creature.setHitpoints(0);
  const from = now();
  W.tick(1);
  assert.equal(creature.getCurrentDefinition().getId(), 1073);
  assert.equal(creature.getHitpoints(), 25);
  assert.equal(p.getCombat().getTarget(), null, "the click is spent"); // rsprox 00053d5d ticks 2735-2742
  assert.equal(creature.getCombat().getTarget(), null);
  W.tick(20);
  assert.equal(shots(634).filter(([tick]) => tick > from).length, 0);
  W.castNext(p, "FIRE_BLAST");
  p.getCombat().attack(creature);
  assert.ok(W.until(() => shots(634).some(([tick]) => tick > from) || log.some(([tick, kind, , id]) => kind === "anim" && id === 3823 && tick > from), 30), "it fights back");
});

test("a reaper strikes the tick after it appears", async (t) => {
  // rsprox ef167fcf ticks 2366-2368: it appears, strikes, and the hit lands as the light comes back.
  const p = await inRoom(t, 4);
  await W.send(p, { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 });
  W.tick(2);
  const hole = 13891 + varbit(p, 2012), at = p.getLocation();
  for (let x = at.getX() - 40; x <= at.getX() + 40; x++) {
    for (let y = at.getY() - 40; y <= at.getY() + 40; y++) {
      if (MapObjects.getPrivateArea(p, hole, new core.Location(x, y, 0))) await W.send(p, { type: "object_option", id: hole, x, y, clickType: 1 });
    }
  }
  assert.ok(W.until(() => alive(p, 1066).length === 1, 60));
  const [reaper] = alive(p, 1066);
  let engaged = null, clear = null;
  const watch = () => {
    if (reaper.getCombat().getTarget() === p) engaged ??= now();
    const dx = p.getLocation().getX() - reaper.getLocation().getX(), dy = p.getLocation().getY() - reaper.getLocation().getY();
    if (dx < 0 || dx > 1 || dy < 0 || dy > 1) clear ??= now(); // off its two by two tiles
    return log.some(([, kind, id]) => kind === "hit" && id === 1066);
  };
  watch();
  assert.ok(W.until(watch, 60));
  const struck = log.find(([, kind, id, animation]) => kind === "anim" && id === 1066 && animation === 3812)[0];
  // Beside the player it strikes at once. At two of the holes it lands on top of the player and has to step off first, as on
  // live (00053d5d ticks 1220-1224, 3 ticks from that step to the strike). The step is random and may take several tries, so
  // there it has to turn on the player at once and strike soon after it has stepped off.
  const [x, y] = reaper.born.tile, [px, py] = source(p, p.getLocation());
  const beside = Math.max(x - px, px - x - 1, 0) + Math.max(y - py, py - y - 1, 0) === 1;
  if (beside) assert.equal(struck - reaper.born.tick, 1);
  else {
    assert.ok(engaged !== null && engaged - reaper.born.tick <= 1, `turns on the player after ${engaged - reaper.born.tick}`);
    assert.ok(struck - clear >= 1 && struck - clear <= 3, `strikes ${struck - clear} after stepping off`);
  }
  assert.equal(log.find(([, kind, id]) => kind === "hit" && id === 1066)[0] - struck, 1);
});

test("Tolna's heads: the east one from the door, the north one from ten tiles, the south one only once hit", async (t) => {
  const p = await inRoom(t, 10);
  p.setHitpoints(5000);
  put(p, [2971, 5212]);
  log.length = 0;
  W.tick(20);
  const by = (id) => log.filter(([, kind, npc, animation]) => kind === "anim" && npc === id && animation === 3831).map(([tick]) => tick);
  assert.deepEqual([...new Set(gaps(by(1075)))], [6]); // 34 of 34 in the recordings
  assert.deepEqual([by(1076), by(1077)], [[], []]); // rsprox ef167fcf ticks 4015-4023
  assert.deepEqual(flight(640), [202, 7]);
  W.tick(8);
  log.length = 0;
  put(p, [2973, 5212]);
  W.tick(45);
  assert.deepEqual(gaps(by(1077)), [20, 20]); // rsprox ef167fcf ticks 4024-4044
  assert.deepEqual(by(1076), []); // rsprox 00053d5d ticks 3166-3215
  assert.deepEqual([...new Set(log.filter(([, kind]) => kind === "shot").map(([, , , end]) => end))].sort(), [152, 182]);
  const [south] = alive(p, 1076);
  W.castNext(p, "FIRE_BLAST");
  p.getCombat().attack(south);
  assert.ok(W.until(() => log.some(([, kind, id, , onPlayer]) => kind === "hit" && id === 1076 && !onPlayer), 12));
  const hit = log.find(([, kind, id, , onPlayer]) => kind === "hit" && id === 1076 && !onPlayer)[0];
  W.tick(22);
  assert.equal(by(1076)[0] - hit, 4); // rsprox 00053d5d ticks 3211-3215, ef167fcf ticks 4068-4072
  assert.deepEqual([...new Set(gaps(by(1076)))], [8]);
});

test("the heads' shots land after five to seven ticks", async (t) => {
  for (const [x, end, ticks] of [[2977, 142, 5], [2973, 182, 6], [2971, 202, 7]]) await t.test(`from ${x}`, async (t) => {
    const p = await inRoom(t, 10);
    for (const npc of alive(p, 1076, 1077)) npc.getCombat().setAttackDelay(200);
    put(p, [x, 5212]);
    W.tick(8); // what was in the air
    log.length = 0;
    W.tick(16);
    const own = shots(640); // each hit follows its own shot: the one before it lands by the next tick
    assert.equal(own[0][3], end);
    assert.equal(log.find(([tick, kind, id]) => kind === "hit" && id === 1075 && tick > own[0][0] + 1)[0] - own[0][0], ticks);
  });
});
