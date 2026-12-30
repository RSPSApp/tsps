// Run after `yarn build`: node --test tests/galvek-specials.test.cjs
// Galvek's special attacks and his moves between phases (Dragon Slayer II, #8062) on a real Player, a real Galvek
// NPC from the quest's own spawn and the real hit queue.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const core = PluginManager.getCoreApi();
const { Location, NpcIdentifiers: N, Skill, World } = core;
let quest;
let handleNpcDeath;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1631, 5735); // the ship's deck, for real walking
  core.RegionManager.loadMapFiles(2466, 2845); // Pool of Dreams (REMATCH_RETURN), for real walking after rematch
  // Real core, every hook a no-op: only the fight code is exercised.
  const noop = () => {};
  const api = new Proxy({ core, getPluginConfig: (_key, fallback) => fallback, onNpcDeath: (fn) => { handleNpcDeath = fn; } }, {
    get: (target, key) => (key in target ? target[key] : noop),
  });
  quest = require('../plugins/quests/quests/DragonSlayerII.Quest');
  quest(api);
});

function fight(t, { hitpoints = 1200, at = [1631, 5730] } = {}) {
  const shots = [];
  t.mock.method(core.Projectile.prototype, 'sendProjectile', function capture() { shots.push(this); });
  const player = new Player(null, new Location(at[0], at[1], 2));
  player.setRegistered(true);
  player.sendMessage = () => {};
  const booms = [];
  player.getPacketSender = () => new Proxy({}, { get: (_target, key) => (key === 'sendGraphic' ? (graphic, tile) => booms.push([graphic.getId(), tile.getX(), tile.getY()]) : () => {}) });
  player.getSkillManager().setMaxLevel(Skill.HITPOINTS, 99);
  player.setHitpoints(99);
  player.setRunEnergy(100);
  for (const skill of [Skill.ATTACK, Skill.RANGED, Skill.PRAYER, Skill.WOODCUTTING]) player.getSkillManager().setCurrentLevel(skill, 99);
  const area = quest._test.assaultLadder.createArea();
  player.setAttribute('dragon-slayer-ii:instance-area', area);
  quest._test.spawnGalvek(player);
  const galvek = player.getAttribute('dragon-slayer-ii:instance-boss');
  galvek.setHitpoints(hitpoints);
  const animations = [];
  galvek.performAnimation = (animation) => animations.push(animation.getId?.() ?? animation.id);
  const queue = player.getCombat().getHitQueue();
  let cycle = 1000;
  const tick = () => {
    player.getMovementQueue().process(); // the player moves before his area processes, as in the world
    quest._test.galvek.processGalvek(area, player, galvek);
    queue.process(++cycle);
  };
  t.after(() => {
    queue.clear();
    player.setRegistered(false);
    const added = World.getAddNPCQueue();
    for (const npc of area.entities.filter((entity) => entity?.isNpc?.())) {
      for (let i = added.indexOf(npc); i >= 0; i = added.indexOf(npc)) added.splice(i, 1);
    }
    const removed = World.getRemoveNPCQueue();
    removed.splice(0, removed.length);
    area.destroy?.();
  });
  return { player, galvek, area, shots, animations, tick, queue, booms };
}

/** Makes his next special the given one in the fight's alternation (even counts are the fireball). */
function nextSpecial(area, phaseSpecial) {
  area.galvekSpecialCount = phaseSpecial ? 1 : 2;
  area.galvekNextSpecial = 1;
}

test('the fireball is lobbed at the tile, kills on it and deals half beside it', (t) => {
  for (const [offset, expected] of [[0, 0], [1, 50], [2, 99]]) {
    const { player, area, shots, animations, tick } = fight(t);
    tick(); // phase set up
    nextSpecial(area, false);
    tick();
    assert.equal(shots.length, 1, 'one projectile for the bomb');
    assert.equal(shots[0].projectileId, quest._test.galvek.bombProjectile);
    assert.deepEqual([shots[0].end.getX(), shots[0].end.getY()], [1631, 5730], 'lobbed at the tile he aimed at');
    assert.deepEqual(animations, [7910], 'the grounded fire form launches it with galvek_grounded_launch_special');
    area.galvekNextSpecial = 1e9;
    player.moveTo(new Location(1631 + offset, 5730, 2));
    for (let i = 0; i < 3; i++) tick();
    assert.equal(player.getHitpoints(), expected, `${offset} tiles from the bomb`);
  }
});

test('the hurricane drains stats by 2 and run energy by 40, and deals no damage', (t) => {
  const { player, area, shots, animations, tick } = fight(t, { hitpoints: 899 });
  tick();
  nextSpecial(area, true);
  tick();
  assert.equal(shots[0]?.projectileId, quest._test.galvek.windProjectile);
  assert.deepEqual(animations, [7911], 'the flying air form launches it with galvek_flight_launch_special');
  area.galvekNextSpecial = 1e9;
  for (let i = 0; i < 3; i++) tick();
  assert.equal(player.getHitpoints(), 99, 'no damage');
  assert.equal(Math.round(player.getRunEnergy()), 60);
  const skills = player.getSkillManager();
  for (const skill of [Skill.ATTACK, Skill.RANGED, Skill.PRAYER, Skill.WOODCUTTING]) {
    assert.equal(skills.getCurrentLevel(skill), 97, `${skill.getName?.() ?? 'skill'} drained by 2`);
  }
});

test('the tsunami is a wall of 8099 across the deck that hits 70-120 off its gap, once', (t) => {
  t.mock.method(Math, 'random', () => 0); // north to south, gap on the west column, lowest roll
  const { player, area, tick } = fight(t, { hitpoints: 599, at: [1630, 5730] });
  tick();
  nextSpecial(area, true);
  tick();
  area.galvekNextSpecial = 1e9;
  const wave = area.galvekWave;
  assert.ok(wave, 'a tsunami is crossing');
  const { minX, maxX, northY } = quest._test.galvek.tsunami;
  assert.equal(wave.npcs.length, maxX - minX, 'every deck column but the gap');
  assert.ok(wave.npcs.every((npc) => npc.getId() === N.COL_00FFFF_TSUNAMI_COL && npc.getLocation().getY() === northY));
  assert.equal(wave.npcs.some((npc) => npc.getLocation().getX() === wave.gapX), false, 'one tile missing');
  for (let i = 0; i < northY - 5730 - 1; i++) tick();
  assert.equal(player.getHitpoints(), 99, 'not hit before the wall reaches the row');
  tick();
  assert.equal(wave.npcs[0].getLocation().getY(), 5730, 'the wall moves a tile a tick');
  assert.equal(player.getHitpoints(), 29, 'hit for 70 when it passes over');
  player.setHitpoints(99);
  player.moveTo(new Location(1630, 5729, 2));
  tick();
  assert.equal(player.getHitpoints(), 99, 'a wave hits once');
});

test('standing in the tsunami gap lets the wall pass, and it despawns at the far side', (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { player, area, tick } = fight(t, { hitpoints: 599, at: [1626, 5730] });
  tick();
  nextSpecial(area, true);
  tick();
  area.galvekNextSpecial = 1e9;
  const { northY, southY } = quest._test.galvek.tsunami;
  assert.equal(area.galvekWave.gapX, 1626);
  const npcs = area.galvekWave.npcs;
  for (let i = 0; i < northY - southY + 1; i++) tick();
  assert.equal(player.getHitpoints(), 99, 'the gap is safe');
  assert.ok(npcs.every((npc) => npc.getLocation().getY() === southY), 'it crossed the ship');
  tick();
  assert.equal(area.galvekWave, null, 'gone after its despawn');
  assert.ok(npcs.every((npc) => !area.entities.includes(npc)));
});

test('a player on the start row of the tsunami is not hit on its spawn tick, only as it moves off them', (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { northY } = quest._test.galvek.tsunami;
  const { player, area, tick } = fight(t, { hitpoints: 599, at: [1630, northY] });
  tick();
  nextSpecial(area, true);
  tick();
  area.galvekNextSpecial = 1e9;
  assert.ok(area.galvekWave, 'the wall spawned on the player\'s row');
  assert.equal(player.getHitpoints(), 99, 'no hit on the spawn tick');
  tick();
  assert.equal(player.getHitpoints(), 29, 'hit when it first moves');
});

test('running two tiles through the tsunami does not jump it', (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { player, area, tick } = fight(t, { hitpoints: 599, at: [1630, 5728] });
  tick();
  nextSpecial(area, true);
  tick();
  area.galvekNextSpecial = 1e9;
  const wave = area.galvekWave;
  while (wave.y > 5730) tick();
  assert.equal(player.getHitpoints(), 99, 'south of the wall, not yet reached');
  player.getMovementQueue().setBlockMovement?.(false);
  player.setRunning(true);
  player.getMovementQueue().requestWalk(new Location(1630, 5730, 2), true);
  tick();
  assert.deepEqual([player.getLocation().getY(), wave.y], [5730, 5729], 'ran two tiles north as the wall moved one south');
  assert.equal(player.getHitpoints(), 29, 'hit passing through it');
});

test('stepping off the gap behind the tsunami is safe', (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { player, area, tick } = fight(t, { hitpoints: 599, at: [1626, 5730] });
  tick();
  nextSpecial(area, true);
  tick();
  area.galvekNextSpecial = 1e9;
  const wave = area.galvekWave;
  while (wave.y > 5730) tick();
  player.getMovementQueue().setBlockMovement?.(false);
  player.getMovementQueue().requestWalk(new Location(1627, 5730, 2), false);
  tick();
  assert.deepEqual([player.getLocation().getX(), wave.y], [1627, 5729]);
  assert.equal(player.getHitpoints(), 99, 'the wall had already passed');
});

const trapLocs = (area) => area.entities.filter((entity) => entity?.getId?.() === quest._test.galvek.traps.loc && !entity.isNpc?.())
  .map((object) => [object.getLocation().getX(), object.getLocation().getY()]);

test('phase I: eight fire bombs land in set places, and one goes up on a player within a tile of it', (t) => {
  const { player, area, shots, tick, booms } = fight(t);
  const { traps } = quest._test.galvek;
  const all = traps.rows.flatMap((y) => traps.columns.map((x) => [x, y]));
  tick();
  nextSpecial(area, true);
  tick();
  area.galvekNextSpecial = 1e9;
  assert.deepEqual(shots.map((shot) => [shot.projectileId, shot.end.getX(), shot.end.getY()]), all.map((tile) => [traps.projectile, ...tile]));
  assert.deepEqual(trapLocs(area), [], 'still in the air');
  for (let i = 0; i < 3; i++) tick();
  assert.deepEqual(trapLocs(area), all, 'the lane between the columns, where the player stands, is safe');
  assert.equal(player.getHitpoints(), 99);
  player.moveTo(new Location(1632, 5729, 2)); // one tile from 1633,5730 alone
  tick();
  assert.equal(player.getHitpoints(), 0, 'hit for the maximum Hitpoints');
  assert.deepEqual(booms, [[traps.boom, 1633, 5730]], 'only that one goes up');
  assert.equal(trapLocs(area).length, 7);
});

test('fire bombs left alone go up after their fuse, harming nobody out of reach, and can be thrown again', (t) => {
  const { player, area, tick, booms } = fight(t);
  tick();
  nextSpecial(area, true);
  tick();
  area.galvekNextSpecial = 1e9;
  for (let i = 0; i < 3 + quest._test.galvek.traps.fuse - 1; i++) tick();
  assert.equal(trapLocs(area).length, 8);
  tick();
  assert.equal(booms.length, 8);
  assert.deepEqual(trapLocs(area), []);
  assert.equal(area.galvekTraps, null);
  assert.equal(player.getHitpoints(), 99);
});

test('phase IV: the earth binds a player on its tile without damage, and misses one a tile away', (t) => {
  for (const caught of [true, false]) {
    const { player, area, shots, tick } = fight(t, { hitpoints: 299 });
    tick();
    nextSpecial(area, true);
    tick();
    area.galvekNextSpecial = 1e9;
    assert.equal(shots[0].projectileId, quest._test.galvek.earthProjectile);
    if (!caught) player.moveTo(new Location(1632, 5730, 2));
    for (let i = 0; i < 3; i++) tick();
    assert.equal(player.getHitpoints(), 99, 'no damage');
    assert.equal(player.getTimers().has(core.TimerKey.FREEZE), caught);
    if (caught) assert.equal(player.getTimers().left(core.TimerKey.FREEZE), quest._test.galvek.bindTicks);
  }
});

test('he leaves in his old form, then appears at the next phase\'s side of the ship, within melee reach of the deck', (t) => {
  const { CombatRange } = require('../dist/game/content/combat/CombatRange');
  const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
  const { galvek, area, animations, tick } = fight(t);
  const at = () => [galvek.getLocation().getX(), galvek.getLocation().getY()];
  tick();
  assert.deepEqual(at(), [1628, 5733], 'the bow');
  assert.equal(CombatRange.canReach(new Player(null, new Location(1631, 5732, 2)), CombatFactory.MELEE_COMBAT,
    core.NPC.create(N.GALVEK_2, galvek.getLocation().clone())), true, 'melee reaches him from the north row');
  // hitpoints, the leaving seq and its ticks, the form, his tile, the arriving seq, a deck tile beside him
  for (const [hitpoints, leave, ticks, form, tile, arrive, beside] of [
    [900, 7909, 3, N.GALVEK_4, [1619, 5718], 7907, [1626, 5721]],
    [600, 7906, 2, N.GALVEK_3, [1637, 5718], 7907, [1636, 5721]],
    [300, 7906, 2, N.GALVEK_5, [1628, 5718], 7908, [1631, 5717]],
  ]) {
    animations.length = 0;
    const [before, was] = [galvek.getNpcTransformationId(), at()];
    galvek.setHitpoints(hitpoints);
    area.galvekNextSpecial = 0; // due, but he is on his way
    tick();
    for (let i = 1; i < ticks; i++) tick();
    assert.deepEqual([galvek.getNpcTransformationId(), at()], [before, was]);
    assert.deepEqual(animations, [leave], 'no special as he leaves');
    tick();
    assert.deepEqual([galvek.getNpcTransformationId(), at()], [form, tile]);
    assert.deepEqual(animations, [leave, arrive], 'nor as he arrives');
    const player = new Player(null, new Location(...beside, 2));
    player.setPrivateArea?.(galvek.getPrivateArea());
    area.galvekNextSpecial = 1e9;
    const plain = core.NPC.create(N.GALVEK_2, galvek.getLocation().clone());
    assert.equal(CombatRange.canReach(player, CombatFactory.MELEE_COMBAT, plain), true, 'melee reaches him');
  }
});

test('the bombs go up as the phase ends, and are gone once he is dead or the player is off the deck', (t) => {
  for (const [end, blows] of [['phase', 8], ['death', 0], ['away', 0]]) {
    const { player, galvek, area, tick, booms } = fight(t);
    player.setAttribute('quest.dragon_slayer_ii.stage', 13);
    player.getAsPlayer = () => player;
    tick();
    nextSpecial(area, true);
    for (let i = 0; i < 4; i++) tick();
    area.galvekNextSpecial = 1e9;
    assert.equal(trapLocs(area).length, 8);
    if (end === 'phase') galvek.setHitpoints(900);
    if (end === 'death') galvek.setHitpoints(0);
    if (end === 'away') player.moveTo(new Location(1637, 5706, 0));
    area.process(player);
    assert.equal(booms.length, blows, end);
    assert.deepEqual(trapLocs(area), [], end);
  }
});

test('every way onto his deck lands in the pen, from where all of it, and so every phase, can be walked to', () => {
  const landings = require('../plugins/world/data/loc-teleports.json').locs
    .filter(({ name }) => ['ds2_fleet_lift_to_galvek', 'ds2_fleet_main_deck_rope'].includes(name)).map(({ to }) => to);
  const start = quest._test.galvek.rematchStart;
  assert.equal(landings.length, 2);
  for (const [x0, y0, z] of [...landings, [start.getX(), start.getY(), start.getZ()]]) {
    const seen = new Set([`${x0},${y0}`]);
    const queue = [[x0, y0]];
    while (queue.length) {
      const [x, y] = queue.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${x + dx},${y + dy}`;
        if (seen.has(key) || !core.RegionManager.canMove(x, y, x + dx, y + dy, z, 1, 1, null)) continue;
        seen.add(key);
        queue.push([x + dx, y + dy]);
      }
    }
    assert.equal(seen.size, 11 * 22, 'the whole pen and nothing else');
  }
});

test('winning the rematch while bound by earth clears Galvek\'s bind so the player can walk at the Pool of Dreams', (t) => {
  const { player, galvek, area, tick } = fight(t, { hitpoints: 299 });
  player.setAttribute('dragon-slayer-ii:galvek-rematch', true);
  player.getAsPlayer = () => player;
  tick();
  nextSpecial(area, true);
  tick();
  area.galvekNextSpecial = 1e9;
  for (let i = 0; i < 3; i++) tick();
  assert.equal(player.getTimers().has(core.TimerKey.FREEZE), true, 'bound by earth');

  // Win the rematch while still bound.
  galvek.setHitpoints(0);
  handleNpcDeath({ npc: galvek, killer: player });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [2466, 2845, 0]);
  assert.equal(player.getTimers().has(core.TimerKey.FREEZE), false, 'Galvek earth bind released on exit');

  // First walk at the Pool of Dreams succeeds immediately once placed.
  player.needsPlacement = false;
  const start = player.getLocation().clone();
  const dest = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dy]) => new Location(start.getX() + dx, start.getY() + dy, 0))
    .find((tile) => core.RegionManager.canMove(start.getX(), start.getY(), tile.getX(), tile.getY(), 0, 1, 1, null));
  assert.ok(dest, 'adjacent walkable tile at Pool of Dreams');
  player.getMovementQueue().addFirstStep(dest);
  player.getMovementQueue().process();
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [dest.getX(), dest.getY()], 'walked on first tick');
});

test('leaving Galvek preserves an unrelated longer freeze and any replacement freeze', (t) => {
  // 1. Unrelated longer freeze already active when earth lands: extendOrRegister keeps it, so leaving keeps it.
  {
    const { player, area, tick } = fight(t, { hitpoints: 299 });
    player.getAsPlayer = () => player;
    const longer = quest._test.galvek.bindTicks + 10;
    player.getTimers().extendOrRegister(core.TimerKey.FREEZE, longer);
    const unrelated = player.getTimers().timers().get(core.TimerKey.FREEZE);
    tick();
    nextSpecial(area, true);
    tick();
    area.galvekNextSpecial = 1e9;
    for (let i = 0; i < 3; i++) tick();
    assert.equal(player.getTimers().timers().get(core.TimerKey.FREEZE), unrelated);
    area.postLeave(player, false);
    assert.equal(player.getTimers().timers().get(core.TimerKey.FREEZE), unrelated, 'unrelated longer freeze preserved');
  }

  // 2. Replacement freeze registered after earth lands: leaving keeps the replacement.
  {
    const { player, area, tick } = fight(t, { hitpoints: 299 });
    player.getAsPlayer = () => player;
    tick();
    nextSpecial(area, true);
    tick();
    area.galvekNextSpecial = 1e9;
    for (let i = 0; i < 3; i++) tick();
    assert.equal(player.getTimers().has(core.TimerKey.FREEZE), true);
    player.getTimers().extendOrRegister(core.TimerKey.FREEZE, quest._test.galvek.bindTicks + 12);
    const replacement = player.getTimers().timers().get(core.TimerKey.FREEZE);
    area.postLeave(player, false);
    assert.equal(player.getTimers().timers().get(core.TimerKey.FREEZE), replacement, 'replacement freeze preserved');
  }
});
