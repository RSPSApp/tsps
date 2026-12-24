// Run after `yarn build`: node --test tests/galvek-specials.test.cjs
// Galvek's fireball, hurricane and tsunami (Dragon Slayer II, #8062) on a real Player, a real Galvek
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

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1631, 5735); // the ship's deck, for real walking
  // Real core, every hook a no-op: only the fight code is exercised.
  const noop = () => {};
  const api = new Proxy({ core, getPluginConfig: (_key, fallback) => fallback }, {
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
  player.getPacketSender = () => new Proxy({}, { get: () => () => {} });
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
  return { player, galvek, area, shots, animations, tick, queue };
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
