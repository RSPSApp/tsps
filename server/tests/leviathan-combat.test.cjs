const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const H = require('./helpers/leviathan.cjs');
before(H.initialize);

test('normal Leviathan preserves HP across the real idle NPC clock without resetting attack timestamps',t=>{
  const h=H.harness(t);h.fight.nextAttack=Infinity;h.step(40);
  const boss=h.fight.boss;boss.setHitpoints(300);boss.getCombat().getLastAttack().reset(1);
  boss.process();assert.equal(boss.getHitpoints(),300,'scripted boss HP must not heal before its fight task');
  h.step();assert.ok(boss.getCombat().getLastAttack().elapsed()>=24000,'regen policy does not falsify an attack');
  boss.process();assert.equal(boss.getHitpoints(),300);
});

test('the native cache pool gives exactly forty bite tiles including diagonals, excluding every outer wall', t => {
  const h = H.harness(t), floor = h.fight.hazards.floor, pool = new Set(), queue = [[2081,6372]];
  const { west, east, south, north } = h.Common.data.arena;
  const key = ([x,y]) => `${x},${y}`;
  // Independently flood only the central blocked-water component. Do not use
  // the implementation's distance bound to decide which obstruction is pool.
  for (let i = 0; i < queue.length; i++) {
    const [x,y] = queue[i], at = [x,y];
    if (x < west || x > east || y < south || y > north || floor.has(key(at)) || pool.has(key(at))) continue;
    pool.add(key(at)); queue.push([x+1,y],[x-1,y],[x,y+1],[x,y-1]);
  }
  assert.equal(pool.size, 77);
  let biteTiles = 0;
  for (const entry of floor) {
    const [x,y] = entry.split(',').map(Number);
    let adjacent = false;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
      if ((dx || dy) && pool.has(key([x+dx,y+dy]))) adjacent = true;
    h.move([x,y]);
    assert.equal(h.fight.hazards.nearPool(), adjacent, entry);
    if (adjacent) biteTiles++;
  }
  assert.equal(biteTiles, 40);
});

test('cache-backed normal boss and bridge-correct arena are usable', t => {
  const h = H.harness(t);
  assert.equal(h.fight.boss.getId(), 12214);
  assert.equal(h.fight.boss.getHitpoints(), 900);
  assert.equal(h.fight.boss.getSize(), 7);
  assert.equal(h.area.getChunk(1, 0, 0).sourcePlane, 1);
  assert.equal(h.area.getClip(h.session.tile([2072, 6370, 0])) & 0x200100, 0);
  assert.equal(h.Common.ids.gfx.magic, 2489);
  assert.equal(h.Common.ids.awakenerOrb, 28334);
});

test('orbs check protection on impact and actual avoidable HP loss spoils perfection', t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity;
  h.fight.orb('magic', 2);
  h.prayer('magic');
  h.step(2);
  assert.equal(h.p.getHitpoints(), 99);
  assert.equal(h.fight.perfect, true);
  h.fight.orb('ranged', 2);
  h.prayer('magic');
  t.mock.method(Math, 'random', () => 0.999);
  h.step(2);
  assert.equal(h.p.getHitpoints(), 75);
  assert.equal(h.fight.perfect, false);
});

for (const effect of ['recoil', 'vengeance']) test(`the real normal bite supports ${effect} retaliation`, t => {
  const h = H.harness(t);
  t.mock.method(Math, 'random', () => 0.999);
  t.mock.method(h.Common, 'biteCheck', () => true);
  if (effect === 'recoil') h.p.getEquipment().set(h.core.Equipment.RING_SLOT, new h.core.Item(h.core.ItemIdentifiers.RING_OF_RECOIL));
  else h.p.setHasVengeance(true);
  h.move([2076, 6372]); h.fight.nextAttack = 1;
  h.step(3); // bite on tick 1, damage on tick 2 (live +1), reflection on the boss's next turn
  assert.equal(h.p.getHitpoints(), 49);
  assert.equal(h.fight.boss.getHitpoints(), effect === 'recoil' ? 894 : 863);
  assert.equal(h.fight.perfect, false);
  if (effect === 'recoil') assert.equal(h.p.getAttribute(h.core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE), 6);
  else assert.equal(h.p.hasVengeanceReturn(), false);
});

for (const awakened of [false, true]) test(`${awakened ? 'awakened' : 'normal'} bite damage lands the tick after the bite animation and the next attack is four ticks later (rsprox 550, 1703, 1751, 1754)`, t => {
  const h = H.harness(t, awakened), bites = [];
  t.mock.method(Math, 'random', () => 0.999);
  t.mock.method(h.Common, 'biteCheck', () => true);
  const animate = h.fight.boss.performAnimation.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'performAnimation', animation => {
    if (animation.getId() === h.Common.ids.seqs.bite) bites.push(h.fight.tick);
    return animate(animation);
  });
  h.move([2076, 6372]); h.fight.nextAttack = 1;
  h.step();
  assert.deepEqual(bites, [1]);
  assert.equal(h.p.getHitpoints(), 99, 'the bite has not landed yet');
  assert.equal(h.fight.nextAttack, 5, 'next attack four ticks after the bite');
  h.step();
  assert.equal(h.p.getHitpoints(), 99 - h.fight.stats.orbMax.melee);
});

test('a bite is a 1-in-10 roll at each attack opportunity: early and after roars alike (rsprox 100, 550, 555, 1703, 1750, 1751, 1754, 788, 3285)', t => {
  const h = H.harness(t);
  const rolls = [0.0999, 0.1, 0, 0.5];
  let i = 0;
  t.mock.method(Math, 'random', () => rolls[i++ % rolls.length]);
  assert.equal(h.Common.data.biteChance, 0.1);
  assert.deepEqual(rolls.map(() => h.Common.biteCheck()), [true, false, true, false],
    'below 0.1 bites, at or above does not');
});

test('the bite chance is rolled per pool-adjacent attack opportunity, with no unlock after roars', t => {
  const h = H.harness(t), bites = [], orbs = [], results = [true, false, false, true];
  let calls = 0, roarCount = 0;
  t.mock.method(h.Common, 'biteCheck', () => results[calls++] ?? false);
  t.mock.method(Math, 'random', () => 0.5);
  const animate = h.fight.boss.performAnimation.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'performAnimation', animation => {
    if (animation.getId() === h.Common.ids.seqs.bite) bites.push(h.fight.tick);
    return animate(animation);
  });
  t.mock.method(h.fight, 'orb', () => orbs.push(h.fight.tick));
  t.mock.method(h.fight, 'roar', () => { roarCount++; });
  t.mock.method(h.fight.hazards, 'roar', () => {});
  h.move([2076, 6372]);
  h.step(14);
  assert.deepEqual(bites, [4, 14], 'one attempt in four is a bite, starting at the first opportunity (tick 4, no roars yet)');
  assert.ok(orbs.includes(8) && orbs.includes(11), 'the failed rolls are ordinary orb attacks');
  assert.equal(calls, 4);
});

test('a bite roll is never made for a player off the bite tiles', t => {
  const h = H.harness(t), bites = [];
  let calls = 0;
  t.mock.method(h.Common, 'biteCheck', () => { calls++; return true; });
  const animate = h.fight.boss.performAnimation.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'performAnimation', animation => {
    if (animation.getId() === h.Common.ids.seqs.bite) bites.push(h.fight.tick);
    return animate(animation);
  });
  t.mock.method(h.fight, 'orb', () => {});
  h.move([2089, 6371]);
  h.step(8);
  assert.equal(calls, 0);
  assert.deepEqual(bites, []);
});

for (const awakened of [false, true]) test(`${awakened ? 'awakened' : 'normal enrage'} bites are four ticks apart and rolled at the same chance`, t => {
  const h = H.harness(t, awakened), bites = [];
  t.mock.method(h.Common, 'biteCheck', () => true);
  t.mock.method(Math, 'random', () => 0.5);
  if (!awakened) { h.fight.enraged = true; h.fight.nextEnrageDebris = Infinity; }
  const animate = h.fight.boss.performAnimation.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'performAnimation', animation => {
    if (animation.getId() === h.Common.ids.seqs.bite) bites.push(h.fight.tick);
    return animate(animation);
  });
  // Four ticks after a bite everywhere: normal 00100 enrage bite +51 -> +55 and +55 -> +59;
  // awakened 1751 12740 -> 12744.
  h.move([2076,6372]); h.prayer('melee'); h.fight.nextAttack = 1; h.step(5);
  assert.deepEqual(bites, [1, 5]);
});

test('a protected normal bite neither damages nor consumes recoil or Vengeance', t => {
  const h = H.harness(t);
  t.mock.method(Math, 'random', () => 0.999);
  t.mock.method(h.Common, 'biteCheck', () => true);
  h.p.getEquipment().set(h.core.Equipment.RING_SLOT, new h.core.Item(h.core.ItemIdentifiers.RING_OF_RECOIL));
  h.p.setHasVengeance(true); h.prayer('melee');
  h.move([2076, 6372]); h.fight.nextAttack = 1; h.step(2);
  assert.equal(h.p.getHitpoints(), 99);
  assert.equal(h.fight.boss.getHitpoints(), 900);
  assert.equal(h.p.hasVengeanceReturn(), true);
  assert.equal(h.p.getAttribute(h.core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE), undefined);
  assert.equal(h.fight.perfect, true);
});

test('normal orbs damage the player without reflecting or consuming Vengeance', t => {
  const h = H.harness(t);
  t.mock.method(Math, 'random', () => 0.999);
  h.p.getEquipment().set(h.core.Equipment.RING_SLOT, new h.core.Item(h.core.ItemIdentifiers.RING_OF_RECOIL));
  h.p.setHasVengeance(true); h.fight.nextAttack = Infinity;
  h.fight.orb('magic', 1); h.step(2);
  assert.equal(h.p.getHitpoints(), 67);
  assert.equal(h.fight.boss.getHitpoints(), 900);
  assert.equal(h.p.hasVengeanceReturn(), true);
  assert.equal(h.p.getAttribute(h.core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE), undefined);
});

for (const terminal of ['lethal', 'departure']) test(`queued normal bite keeps its source and is cancelled on ${terminal}`, t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity; h.step();
  h.p.getEquipment().set(h.core.Equipment.RING_SLOT, new h.core.Item(h.core.ItemIdentifiers.RING_OF_RECOIL));
  h.p.setHasVengeance(true);
  h.Common.biteDamage(h.fight, 30);
  assert.equal(h.p.getCombat().getHitQueue().getAccumulatedDamage(), 30);
  assert.equal([...h.fight.pendingDamage][0].getSource(), h.fight.boss);
  if (terminal === 'lethal') h.kill();
  else h.fight.stop();
  h.apply();
  assert.equal(h.p.getHitpoints(), 99);
  assert.equal(h.fight.perfect, true);
  assert.equal(h.p.hasVengeanceReturn(), true);
  assert.equal(h.p.getAttribute(h.core.CombatFactory.RECOIL_DAMAGE_ATTRIBUTE), undefined);
});

test('a reflected bite can kill the boss and freezes the already-imperfect fight at that lethal boundary', t => {
  const h = H.harness(t);
  t.mock.method(Math, 'random', () => 0.999);
  t.mock.method(h.Common, 'biteCheck', () => true);
  h.p.getEquipment().set(h.core.Equipment.RING_SLOT, new h.core.Item(h.core.ItemIdentifiers.RING_OF_RECOIL));
  h.fight.boss.setHitpoints(6);
  // Hold enrage entry to exercise the physical bite's lethal reflection itself.
  h.fight.enraged = true; h.fight.nextEnrageDebris = Infinity;
  h.move([2076, 6372]); h.fight.nextAttack = 1;
  h.step();
  assert.equal(h.p.getHitpoints(), 99, 'the bite lands on the tick after its animation');
  h.step();
  assert.equal(h.p.getHitpoints(), 49);
  assert.equal(h.fight.perfect, false);
  h.step();
  assert.equal(h.fight.boss.getHitpoints(), 0);
  assert.equal(h.fight.over, true);
  assert.equal(h.fight.finishedTicks, undefined, 'the timer runs on to the kill message');
  h.step(4);
  assert.equal(h.p.getHitpoints(), 49);
  assert.equal(h.fight.perfect, false);
});

test('a bite queued after the player turn applies HP before lethal reflection on the next NPC turn', t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity; h.step();
  h.p.getEquipment().set(h.core.Equipment.RING_SLOT, new h.core.Item(h.core.ItemIdentifiers.RING_OF_RECOIL));
  h.fight.boss.setHitpoints(6);
  h.fight.enraged = true; h.fight.nextEnrageDebris = Infinity;
  // Player.process already drained its queue before Area.process schedules the
  // bite. The next world turn processes the NPC before processing the player.
  h.Common.biteDamage(h.fight, 50);
  assert.equal(h.p.getHitpoints(), 99);
  h.step();
  assert.equal(h.p.getHitpoints(), 49);
  assert.equal(h.fight.boss.getHitpoints(), 6);
  assert.equal(h.fight.perfect, false);
  assert.equal(h.fight.over, false);
  h.step();
  assert.equal(h.fight.boss.getHitpoints(), 0);
  assert.equal(h.fight.over, true);
  assert.equal(h.fight.finishedTicks, undefined, 'the timer runs on to the kill message');
  assert.equal(h.fight.perfect, false);
});

test('roar chip does not spoil perfection; debris can be dodged and blocks its tile', t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity;
  t.mock.method(Math, 'random', () => 0.999);
  h.fight.roar();
  h.step();
  assert.equal(h.p.getHitpoints(), 92);
  assert.equal(h.fight.perfect, true);
  const old = h.session.sourceTile(h.p.getLocation());
  h.move([old[0], old[1] + 1]);
  h.step(h.Common.data.roar.flightTicks - 1);
  assert.equal(h.p.getHitpoints(), 92);
  assert.ok(h.fight.hazards.blockers.has(old.slice(0, 2).join(',')));
  assert.ok(h.area.getClip(h.session.tile(old)) & h.core.RegionManager.BLOCKED_TILE);
});

test('shadow stuns are spell-ID based, front cap and ranged rear punishment lead to alternating specials', t => {
  const h = H.harness(t);
  t.mock.method(Math, 'random', () => 0);
  h.fight.nextAttack = Infinity;
  const spell = h.core.CombatSpells.SHADOW_RUSH.getSpell();
  h.api.emitCustomEvent('magic:hit-effects', { attacker: h.p, target: h.fight.boss, spell });
  // rsprox 1703/00100: the stun lands two ticks after the impact, with its message.
  assert.equal(h.fight.stuns, 0);
  h.step(); assert.equal(h.fight.stuns, 0);
  h.step();
  assert.equal(h.fight.stuns, 1);
  assert.deepEqual(h.messages.filter(m => m.includes('stuns the Leviathan')), ['<col=06600c>Your spell stuns the Leviathan!</col>'], 'on an opaque chatbox');
  assert.equal(h.fight.stunnedUntil - h.fight.tick, 14, 'thirteen ticks from the animation reset a tick later (rsprox 243: 692->706)');
  const front = h.hit(40);
  h.dispatch('onNpcHitModify', { npc: h.fight.boss, hit: front });
  assert.equal(front.getTotalDamage(), 10);
  h.move([2090, 6371]);
  const rear = h.hit(0);
  t.mock.method(h.core.DamageFormulas, 'sourceMaxHit', () => 40);
  h.dispatch('onNpcHitModify', { npc: h.fight.boss, hit: rear });
  assert.equal(rear.getTotalDamage(), 26);
  h.applyBoss(rear);
  assert.equal(h.fight.stunnedUntil, 0);
  assert.ok(['lightning', 'smoke'].includes(h.fight.special));
  const first = h.fight.special;
  h.fight.endSpecial();
  h.fight.beginSpecial();
  assert.notEqual(h.fight.special, first);
});

test('a shadow stun resets the animation with spotanim 2379 a tick later and releases thirteen ticks after that', t => {
  const h = H.harness(t), graphics = [], poses = [];
  h.fight.nextAttack = Infinity;
  t.mock.method(h.fight.boss, 'performGraphic', graphic => graphics.push([graphic.getId(), graphic.getDelay()]));
  t.mock.method(h.fight.boss, 'setBaseAnimations', sequences => { poses.push(sequences); return h.fight.boss; });
  h.fight.stun();
  assert.notEqual(h.fight.boss.getAnimation()?.getId(), 10282, 'no roar or stun-idle sequence: rsprox 1703/00100');
  assert.deepEqual(graphics, []);
  assert.deepEqual(poses, []);
  h.step();
  // rsprox 227/00100 tick 8243: sequence reset, 2379 at delay 30, ready animation 10294 (stun idle).
  assert.equal(h.fight.boss.getAnimation().getId(), 65535);
  assert.deepEqual(graphics, [[2379, 30]]);
  assert.deepEqual(poses, [{ idle: 10294 }]);
  h.step(12);
  assert.equal(h.fight.stunnedUntil > h.fight.tick, true);
  assert.equal(poses.length, 1);
  h.step();
  assert.equal(h.fight.stunnedUntil, 0);
  // It attacks on the tick its stun ends, restarting the volley rather than only resetting (rsprox 243: 706).
  assert.equal(h.fight.boss.getAnimation().getId(), h.Common.ids.seqs.orbStart);
  assert.deepEqual(poses, [{ idle: 10294 }, null], 'the stun idle is cleared when the stun ends');
});

test('the stun message clears facing, the stun-end tick restores it and plays the bite without a reset animation (rsprox 243)', t => {
  const h = H.harness(t), animations = [], faces = [];
  h.step(); // tick 1: let the spawn's own one-tick entity facing event pass first
  t.mock.method(h.Common, 'biteCheck', () => true);
  t.mock.method(Math, 'random', () => 0.5);
  const animate = h.fight.boss.performAnimation.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'performAnimation', animation => { animations.push([h.fight.tick, animation.getId()]); return animate(animation); });
  const interact = h.fight.boss.setMobileInteraction.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'setMobileInteraction', mobile => { faces.push([h.fight.tick, mobile === h.p]); return interact(mobile); });
  h.fight.nextAttack = Infinity;
  h.move([2076, 6372]);
  h.fight.stun(); // message tick 1
  assert.deepEqual(faces, [[1, false]], 'the stun message tick resets the boss facing');
  assert.equal(h.fight.boss.hasFlag('combat:keep-facing'), true, 'the stunned boss keeps its reset facing');
  h.fight.boss.getCombat().faceTarget(h.p, true); // what auto-retaliation does when the player hits it
  assert.equal(h.fight.boss.getInteractingMobile(), null, 'a hit during the stun does not make it face the attacker');
  h.step(); // tick 2: the stun reaction reset and pose
  assert.deepEqual(animations, [[2, 65535]]);
  h.step(12); // tick 14, still stunned
  assert.equal(h.fight.tick, 14);
  assert.equal(h.fight.boss.getInteractingMobile(), null, 'still not facing the player while stunned');
  h.step(); // tick 15: the stun ends and the boss bites
  assert.ok(faces.some(([tick, self]) => tick === 15 && self), 'facing player restored on the tick the stun ends');
  assert.equal(h.fight.boss.hasFlag('combat:keep-facing'), false, 'the keep-facing hold is released at stun end');
  assert.equal(h.fight.boss.getInteractingMobile(), h.p);
  assert.deepEqual(animations.filter(([tick]) => tick === 15).map(([, id]) => id), [h.Common.ids.seqs.bite],
    'no reset animation on the stun-end tick: the bite animation plays');
});

for (const end of ['rear', 'enrage']) test(`a stun broken by ${end} clears the stun idle`, t => {
  const h = H.harness(t), poses = [];
  t.mock.method(Math, 'random', () => 0);
  h.fight.nextAttack = Infinity;
  t.mock.method(h.fight.boss, 'setBaseAnimations', sequences => { poses.push(sequences); return h.fight.boss; });
  h.fight.stun();
  h.step();
  assert.deepEqual(poses, [{ idle: 10294 }]);
  if (end === 'rear') h.fight.afterDamage(1, true); else h.fight.enterEnrage();
  assert.deepEqual(poses, [{ idle: 10294 }, null], end);
});

test('a rear punishment before the stun reaction ends cannot be overwritten by its queued idle', t => {
  const h = H.harness(t);
  t.mock.method(Math, 'random', () => 0);
  h.fight.nextSpecial = 'lightning';
  h.fight.stun();
  h.fight.boss.setHitpoints(899);
  h.fight.afterDamage(1, true);
  h.step(3);
  // Wound hit 10282, then 10285 at +3 (rsprox 243: 360_start three ticks after the roar).
  assert.equal(h.fight.boss.getAnimation().getId(), 10285);
  assert.equal(h.fight.special, 'lightning');
});

test('enrage has a moving 5x5 aura, impact prayer piercing outside and no shadow restun', t => {
  const h = H.harness(t);
  let random = 0;
  t.mock.method(Math, 'random', () => random);
  h.fight.nextAttack = Infinity;
  h.fight.boss.setHitpoints(180);
  h.step(4);
  h.fight.nextAttack = Infinity;
  assert.equal(h.fight.enraged, true);
  assert.ok(h.messages.includes("<col=ef0083>The Leviathan focuses on you intensely...</col>"), 'on an opaque chatbox: rsprox 1703, 8572 (ff289d on a transparent one: 227/00100.txt:77699)');
  assert.ok(h.fight.hazards.pathfinder);
  h.api.emitCustomEvent('magic:hit-effects', { attacker: h.p, target: h.fight.boss, spell: h.core.CombatSpells.SHADOW_BARRAGE.getSpell() });
  assert.equal(h.fight.stuns, 0);
  const centre = h.fight.hazards.pathCentre;
  h.move(centre);
  h.step(2);
  assert.equal(h.fight.hazards.inAura(), true);
  // The enrage roar's own chip lands a tick after it (4 to 7: rsprox 243).
  const afterRoar = h.p.getHitpoints();
  assert.equal(afterRoar, 95, 'the entry roar chips 4 at this roll');
  h.prayer('magic');
  h.fight.orb('magic', 1);
  h.step();
  assert.equal(h.p.getHitpoints(), afterRoar, 'the aura blocks it entirely');
  h.move([2089, 6365]);
  h.fight.orb('magic', 1);
  random = 0.999;
  h.step();
  // Outside the aura the right prayer lets a share through: 32 x 1/4 = 8 (rsprox 243 chips 1 to 5).
  assert.equal(h.p.getHitpoints(), afterRoar - 8);
  assert.equal(h.fight.perfect, false);
});

test('enrage maintains its two-tick cadence across debris volleys', t => {
  const h = H.harness(t);
  t.mock.method(Math, 'random', () => 0);
  h.fight.boss.setHitpoints(180);
  h.step();
  h.move([2074, 6379]);
  const launches = [];
  t.mock.method(h.fight, 'orb', () => launches.push(h.fight.tick));
  h.step(26);
  assert.ok(launches.length >= 10);
  for (let i = 1; i < launches.length; i++) assert.equal(launches[i] - launches[i - 1], 2);
});

test('lethal boss damage freezes grade; post-death impacts and stale fights cannot change it', t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity;
  h.fight.orb('magic', 2);
  h.kill();
  assert.equal(h.fight.over, true, 'actual NPC lethal transition dispatches before-death hook');
  h.step(3);
  assert.equal(h.p.getHitpoints(), 99);
  assert.equal(h.fight.perfect, true);
  assert.equal(h.fight.hazards.blockers.size, 0);
});

test('already queued boss damage is cancelled on lethal transition or departure before draining', t => {
  const h = H.harness(t);
  h.Common.damage(h.fight, 30);
  assert.equal(h.p.getCombat().getHitQueue().getQueuedDamage(), 30);
  h.kill();
  h.apply();
  assert.equal(h.p.getHitpoints(), 99);
});
test('departure cancels already queued damage and detaches hazard NPCs', t => {
  const h = H.harness(t);
  h.fight.hazards.spawnPathfinder();
  const pathfinder = h.fight.hazards.pathfinder;
  h.Common.damage(h.fight, 30);
  h.fight.stop(); h.apply();
  assert.equal(h.p.getHitpoints(), 99);
  assert.equal(pathfinder.getPrivateArea(), null);
  assert.equal(h.area.entities.includes(pathfinder), false);
});

test('a due lethal PendingHit suppresses the orb before the production NPC queue drains', t => {
  const h = H.harness(t, false, 99, { productionTasks: true });
  const boss = h.fight.boss;
  boss.setMaxHitpoints(1000);
  boss.setHitpoints(200);
  h.fight.nextAttack = h.fight.tick + 1;
  h.move([2089, 6371]);
  const method = new (class extends h.core.CombatMethod { type() { return h.core.CombatType.RANGED; } })();
  const lethal = new h.core.PendingHit(h.p, boss, method,
    { delay: 0, damage: 200, rollAccuracy: false, experience: false, handleAfterHitEffects: false, bypassProtectionPrayer: true });
  h.core.CombatFactory.addPendingHit(lethal);
  const launches = [];
  t.mock.method(h.fight, 'orb', (...args) => launches.push(args));
  const graphics = [];
  const projectile = h.Common.projectile;
  t.mock.method(h.Common, 'projectile', (...args) => { graphics.push(args); return projectile(...args); });
  h.step();
  assert.equal(launches.length, 0, 'no new attack is authored while lethal damage is due');
  assert.equal(graphics.length, 0, 'no launch graphic or projectile escapes');
  assert.equal(boss.getHitpoints(), 0, 'the real NPC queue then drains the lethal hit');
  assert.equal(h.fight.over, true);
});

test('a future nonlethal hit does not suppress the next orb', t => {
  const h = H.harness(t, false, 99, { productionTasks: true });
  const boss = h.fight.boss;
  boss.setMaxHitpoints(1000);
  boss.setHitpoints(200);
  h.fight.nextAttack = h.fight.tick + 1;
  h.move([2089, 6371]);
  const method = new (class extends h.core.CombatMethod { type() { return h.core.CombatType.RANGED; } })();
  const future = new h.core.PendingHit(h.p, boss, method,
    { delay: 2, damage: 200, rollAccuracy: false, experience: false, handleAfterHitEffects: false, bypassProtectionPrayer: true });
  h.core.CombatFactory.addPendingHit(future);
  const launches = [];
  t.mock.method(h.fight, 'orb', (...args) => launches.push(args));
  h.step();
  assert.equal(launches.length, 1);
  assert.equal(boss.getHitpoints(), 200);
});

for (const terminal of ['death', 'stop']) test(`${terminal} rejects attacks in both directions and clears facing and targets`, t => {
  const h = H.harness(t, false, 99, { productionTasks: true });
  const boss = h.fight.boss;
  h.step(); // spawn facing has been established
  boss.getCombat().attack(h.p, true);
  assert.ok(boss.getCombat().getTarget() === h.p);
  h.core.CombatFactory.handleRetaliation(h.p, boss);
  if (terminal === 'death') h.kill(); else h.fight.stop();
  assert.equal(boss.getCombat().getTarget() === null, true, 'target cleared');
  assert.equal(boss.getInteractingMobile() === null, true, 'interaction cleared');
  assert.equal(boss.getPositionToFace() == null, true, 'tile facing cleared');
  const outbound = { attacker: boss, target: h.p, allow: null };
  const inbound = { attacker: h.p, target: boss, allow: null };
  h.dispatch('onCanAttack', outbound);
  h.dispatch('onCanAttack', inbound);
  assert.equal(outbound.allow, false);
  assert.equal(inbound.allow, false);
  // The retaliation task queued above runs after the terminal transition.
  h.step();
  assert.equal(boss.getCombat().getTarget() === null, true, 'delayed target blocked');
  assert.equal(boss.getInteractingMobile() === null, true, 'next-tick facing blocked');
});

test('the scripted boss does not schedule native retaliation when hit', t => {
  const h = H.harness(t, false, 99, { productionTasks: true });
  const boss = h.fight.boss;
  assert.equal(boss.hasFlag('combat:no-retaliate'), true);
  const method = new (class extends h.core.CombatMethod { type() { return h.core.CombatType.RANGED; } })();
  const hit = new h.core.PendingHit(h.p, boss, method,
    { delay: 0, damage: 1, rollAccuracy: false, experience: false, handleAfterHitEffects: false, bypassProtectionPrayer: true });
  h.core.CombatFactory.addPendingHit(hit);
  h.step();
  assert.equal(boss.getCombat().getTarget() === null, true);
  assert.equal(boss.getInteractingMobile() === h.p, true, 'ordinary encounter facing remains independent of retaliation');
});

test('real PendingHit traverses NPC manipulation, rear accuracy and applied-damage stun break', t => {
  const h = H.harness(t);
  h.fight.stun();
  h.step();
  const method = new (class extends h.core.CombatMethod { type() { return h.core.CombatType.RANGED; } })();
  const front = new h.core.PendingHit(h.p, h.fight.boss, method, { damage: 40, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
  h.core.CombatFactory.addPendingHit(front);
  h.step(2);
  assert.equal(h.fight.boss.getHitpoints(), 890);
  h.move([2090, 6371]); h.step();
  t.mock.method(h.core.DamageFormulas, 'sourceMaxHit', () => 40);
  t.mock.method(Math, 'random', () => 0);
  const rear = new h.core.PendingHit(h.p, h.fight.boss, method, { damage: 0, experience: false, handleAfterHitEffects: false });
  assert.equal(rear.isAccurate(), true);
  h.core.CombatFactory.addPendingHit(rear);
  h.step(2);
  assert.equal(h.fight.boss.getHitpoints(), 864);
  assert.equal(h.fight.stunnedUntil, 0);
  assert.ok(h.fight.special);
});

/** Every main-game shot at the stunned boss, a line per stun, in tiles from its centre: [cast, ...[fired from, stood as it landed, hit the wound]]. */
const STUN_SHOTS = [
  [[-3,8], [[1,-5],[1,-5],true]],
  [[-6,-3], [[5,1],[5,1],true]],
  [[1,8], [[-2,-5],[-2,-5],true]],
  [[1,8], [[-2,-5],[-2,-5],true]],
  [[-3,-7], [[5,2],[5,2],false]],
  [[3,5], [[-3,-6],[-3,-6],true]],
  [[-4,6], [[2,-5],[2,-5],true]],
  [[6,8], [[-5,-4],[-5,-4],true]],
  [[-6,1], [[5,-3],[5,-3],true]],
  [[-6,2], [[5,-2],[5,-2],true]],
  [[6,0], [[-5,2],[-5,2],true]],
  [[7,0], [[-6,0],[-6,0],true]],
  [[6,1], [[-7,0],[-7,0],true]],
  [[4,6], [[-4,-4],[-4,-4],true]],
  [[-6,4], [[4,-4],[4,-4],true]],
  [[7,-1], [[-5,2],[-5,4],true]],
  [[-7,0], [[5,-2],[5,-2],true]],
  [[-8,-1], [[5,-1],[5,-1],true]],
  [[5,3], [[-6,-1],[-7,-2],true]],
  [[-7,0], [[5,-2],[5,-2],true]],
  [[-8,-1], [[5,-3],[5,-3],true]],
  [[-7,-1], [[5,-3],[5,-3],true]],
  [[2,5], [[-2,-7],[-2,-7],true]],
  [[-8,-1], [[5,-4],[6,-2],true]],
  [[7,-5], [[-4,5],[-4,5],true]],
  [[-8,-2], [[5,-1],[6,-1],true]],
  [[-7,-1], [[5,-3],[5,-3],true]],
  [[4,-5], [[-5,-3],[-5,-1],false], [[-5,-1],[-5,1],true]],
  [[-8,-2], [[2,-5],[3,-5],false], [[3,-5],[4,-5],true]],
  [[-8,-2], [[3,-5],[4,-4],true]],
  [[-6,-6], [[5,-3],[5,-1],false], [[5,-1],[5,1],true]],
  [[6,-3], [[-2,-5],[-4,-5],false], [[-4,-5],[-5,-3],false], [[-5,-3],[-5,-1],false], [[-5,-1],[-5,1],true]],
  [[-6,-5], [[5,-2],[6,-1],true]],
  [[6,-4], [[0,5],[-1,5],true]],
];
/** A stun through the real order of a tick, cast from `cast`; `shoot` fires a real ranged hit of `damage`. */
function stunnedFrom(t, cast, { delay = 1, damage = 40 } = {}) {
  const h = H.harness(t, false, 99, { productionTasks: true });
  const at = ([x, y]) => h.move([2081 + x, 6372 + y]);
  t.mock.method(h.core.DamageFormulas, 'sourceMaxHit', () => 40);
  t.mock.method(h.Common, 'biteCheck', () => false);
  h.fight.nextAttack = Infinity;
  at(cast);
  h.step();
  h.api.emitCustomEvent('magic:hit-effects', { attacker: h.p, target: h.fight.boss, spell: h.core.CombatSpells.SHADOW_RUSH.getSpell() });
  const method = new (class extends h.core.CombatMethod { type() { return h.core.CombatType.RANGED; } })();
  const shoot = () => h.core.CombatFactory.addPendingHit(new h.core.PendingHit(h.p, h.fight.boss, method, { damage, delay, rollAccuracy: false, experience: false, handleAfterHitEffects: false }));
  const lost = () => h.fight.stats.hitpoints - h.fight.boss.getHitpoints();
  return { h, at, shoot, lost };
}

test('a shot at the stunned boss hits the wound by where the stun was cast and the shot fired (40 of 40)', t => {
  let shots = 0;
  for (const [cast, ...fired] of STUN_SHOTS) {
    const { h, at, shoot, lost } = stunnedFrom(t, cast);
    h.step(2);
    assert.equal(h.fight.stuns, 1);
    for (const [from, landed, wound] of fired) {
      const before = lost(), name = `cast ${cast}, fired ${from}, landed ${landed}`;
      at(from); shoot(); at(landed);
      h.step(2);
      assert.equal(!!h.fight.special, wound, name);
      assert.equal(lost() - before > 10, wound, name);
      shots++;
    }
  }
  assert.equal(shots, 40);
});

test("the back is opposite where the stun was cast, not where the player stands as it takes hold", t => {
  const { h, at, shoot } = stunnedFrom(t, [-7, -1]);
  at([-4, -5]);
  h.step(2);
  at([5, -3]); shoot(); h.step(2);
  assert.ok(h.fight.special);
});

test('the boss does not wake while a shot at its wound is in the air', t => {
  const { h, at, shoot, lost } = stunnedFrom(t, [6, 1], { delay: 2 });
  h.step(2);
  at([-7, 0]);
  h.step(h.fight.stunnedUntil - h.fight.tick - 2); // fired 12 ticks after the message, landing at 15
  const wake = h.fight.stunnedUntil, orbs = [];
  t.mock.method(h.fight, 'orb', () => orbs.push(h.fight.tick));
  shoot();
  h.step(2);
  assert.equal(h.fight.tick, wake);
  assert.deepEqual([orbs.length, lost()], [0, 0]);
  h.step();
  assert.equal(lost() > 10, true);
  assert.ok(h.fight.special, 'the wound still counts a tick after the stun');
  assert.deepEqual(orbs, []);
});

test('a shot that misses the wound does not hold the boss asleep', t => {
  const { h, at, shoot } = stunnedFrom(t, [6, 1], { delay: 2 });
  h.step(2);
  at([6, 1]);
  h.step(h.fight.stunnedUntil - h.fight.tick - 2);
  const wake = h.fight.stunnedUntil, orbs = [];
  t.mock.method(h.fight, 'orb', () => orbs.push(h.fight.tick));
  shoot(); h.step(3);
  assert.equal(orbs[0], wake);
});

test('a shot fired before the stun takes hold lands in full during it', t => {
  const { h, shoot, lost } = stunnedFrom(t, [-7, 0], { delay: 2 });
  h.step();
  shoot();
  h.step(3);
  assert.equal(h.fight.stunnedUntil > h.fight.tick, true);
  assert.deepEqual([lost(), h.fight.special], [40, null]);
});

test('a ranged hit on the wound rolls from 65% of its maximum, and keeps a bolt effect above it', t => {
  const h = H.harness(t), dealt = [];
  t.mock.method(h.core.DamageFormulas, 'sourceMaxHit', () => 40);
  t.mock.method(h.fight, 'aim', () => ({ stunned: true, rear: true }));
  const land = rolled => { const hit = h.hit(rolled); h.dispatch('onNpcHitModify', { npc: h.fight.boss, hit }); return hit.getTotalDamage(); };
  for (let i = 0; i < 2000; i++) dealt.push(land(0));
  assert.deepEqual([Math.min(...dealt), Math.max(...dealt)], [26, 40]);
  assert.ok(dealt.filter(damage => damage === 26).length < 60, 'low rolls are not raised to the minimum');
  assert.equal(land(70), 70);
});

for (const awakened of [false, true]) test(`a front hit cut short of the enrage does not cost the ${awakened ? 'awakened' : 'normal'} boss its attack as it wakes`, t => {
  const h = H.harness(t, awakened, 99, { productionTasks: true });
  t.mock.method(h.Common, 'biteCheck', () => false);
  h.move([2089, 6371]);
  const boss = h.fight.boss, above = h.fight.enrageHitpoints() + 15;
  boss.setHitpoints(above);
  h.fight.stunnedUntil = h.fight.tick + 1;
  const method = new (class extends h.core.CombatMethod { type() { return h.core.CombatType.RANGED; } })();
  h.core.CombatFactory.addPendingHit(new h.core.PendingHit(h.p, boss, method,
    { delay: 0, damage: 20, rollAccuracy: false, experience: false, handleAfterHitEffects: false }));
  const launches = [];
  t.mock.method(h.fight, 'orb', (...args) => launches.push(args));
  h.step();
  assert.equal(boss.getHitpoints(), above - 10);
  assert.equal(h.fight.enraged, false);
  assert.equal(launches.length, 1, 'the first orb leaves on the wake tick');
});
