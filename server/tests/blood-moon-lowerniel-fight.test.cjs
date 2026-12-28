const test = require('node:test');
const assert = require('node:assert/strict');
const createLowerniel = require('../plugins/quests/bmr/Lowerniel.TheBloodMoonRises');

// The final duel as recorded in Blood_moon_rises_p6.txt: a combo telegraphs for two ticks, then swings land
// one a tick; a two-tile roll on the swing tick dodges even inside the boss's reach; below 2,100 HP the
// obliterate starts the portal waves (south every 6 ticks); below 900 the lunge cycles begin. The fight
// sends no chat at all.
function setup({ bossHp = 2750, prayers = {} } = {}) {
  const now = { t: 100 };
  const hits = [], messages = [], spawns = [], removed = [], projectiles = [], bossAnims = [], sounds = [];
  class Location {
    constructor(x, y, z) { this.x = x; this.y = y; this.z = z; }
    getX() { return this.x; } getY() { return this.y; } getZ() { return this.z; }
    clone() { return new Location(this.x, this.y, this.z); }
  }
  class Animation { constructor(id) { this.id = id; } }
  class Graphic {
    constructor(id) { this.id = id; }
    static delayed(id, delay) { const g = new Graphic(id); g.delay = delay; return g; }
  }
  class Projectile {
    constructor(start, end, lockon, id, delay, speed) { this.id = id; this.delay = delay; this.speed = speed; projectiles.push(this); }
    withAngle() { return this; } withProgress() { return this; } sendProjectile() {}
  }
  const playerLoc = { x: 2502, y: 7838, z: 3 };
  const player = {
    prayersOff: 0, offIds: [],
    getLocation: () => ({ getX: () => playerLoc.x, getY: () => playerLoc.y, getZ: () => playerLoc.z }),
    getPrayerActive: () => prayers,
    getHitpoints: () => 99,
    getPacketSender: () => ({ sendGraphic() {}, sendAreaSound: (id, x, y, z) => sounds.push(z) }),
    sendMessage: (m) => messages.push(m),
    performAnimation() {},
    moveTo: (loc) => { playerLoc.x = loc.x ?? loc.getX(); playerLoc.y = loc.y ?? loc.getY(); playerLoc.z = loc.z ?? loc.getZ(); },
  };
  const bossLoc = { x: 2503, y: 7838, z: 3 };
  let hp = bossHp;
  const boss = {
    getLocation: () => ({ getX: () => bossLoc.x, getY: () => bossLoc.y, getZ: () => bossLoc.z }),
    getSize: () => 2,
    getHitpoints: () => hp,
    setHitpoints: (v) => { hp = v; },
    performAnimation: (a) => bossAnims.push(a.id),
    performGraphicInSlot() {},
    showHitsplat() {},
    fade() { boss.faded = true; },
    moveTo: (loc) => { bossLoc.x = loc.x ?? loc.getX(); bossLoc.y = loc.y ?? loc.getY(); },
    getMovementQueue: () => ({ walkStep() {} }),
  };
  const api = {
    core: {
      Animation, Graphic, Location, Projectile,
      // Real ids: protect magic/missiles/melee, retribution, redemption, smite are the overheads; 5 is not one.
      PrayerHandler: { PROTECT_FROM_MAGIC: 16, PROTECT_FROM_MELEE: 18, OVERHEAD_PRAYERS: [16, 17, 18, 21, 22, 23],
        deactivatePrayer: (p, prayer) => { p.prayersOff++; p.offIds.push(prayer); } },
      World: { getProcessCycle: () => now.t },
      RegionManager: { blocked: () => false },
    },
    spawnNpc: (opts) => {
      spawns.push(opts);
      return { id: opts.id, performAnimation() {}, performGraphicInSlot() {}, setScriptedMovement() {}, setMaxHitpoints() { return this; }, setHitpoints() {}, moveTo() {}, fade() {} };
    },
    removeNpc: (npc) => removed.push(npc),
  };
  const fight = {
    boss, player, area: { enter() {} }, mode: 'final', phase: 1, special: null,
    finished: false, ending: false, deathConfirmed: false,
    warning: null, impactAt: 0, markedX: 2502, markedY: 7838, lungeIndex: 0, lungeCycles: 0, lungeRolled: false,
  };
  const lowerniel = createLowerniel({ api, hit: (f, amount) => hits.push(amount) });
  // Melee chip between specials is rolled and not under test here: keep the specials deterministic.
  lowerniel.state(fight).meleeAt = 1e9;
  const run = (ticks) => { for (let i = 0; i < ticks; i++) { now.t++; lowerniel.process(fight, now.t); } };
  return { now, hits, messages, spawns, removed, projectiles, bossAnims, sounds, fight, player, boss, lowerniel, run, setHp: (v) => { hp = v; } };
}

test('a stationary player eats the combo swings and Drakan heals half of what lands', () => {
  const f = setup({ bossHp: 2750 });
  // Run until the first combo ends (special back to null after hits were recorded).
  for (let i = 0; i < 40 && !(f.hits.length && f.fight.special === null); i++) f.run(1);
  assert.ok(f.bossAnims.includes(14317), 'telegraph animation fires first');
  assert.ok(f.bossAnims.includes(14319), 'ready animation follows');
  assert.ok(f.hits.length >= 2, 'both recorded swings land on a player standing in reach');
  for (const h of f.hits) assert.ok(h >= 9 && h <= 21, `swing damage ${h} in the recorded 9-21 range`);
  const healed = f.hits.reduce((sum, h) => sum + Math.floor(h / 2), 0);
  assert.equal(f.boss.getHitpoints(), 2750 + healed);
  assert.deepEqual(f.messages, []);
});

test('a two-tile click on the swing tick rolls clear of every swing', () => {
  const f = setup({ bossHp: 2750 });
  // Telegraph, telegraph, ready (306-308), then the swings: roll from the ready tick on.
  for (let i = 0; i < 40 && !f.bossAnims.includes(14319); i++) f.run(1);
  assert.ok(f.fight.lw.combo, 'combo is telegraphing');
  assert.deepEqual(f.bossAnims.filter(id => id === 14317).length, 2, 'two telegraph ticks before the ready');
  // The recording rolls once per swing (an exactmove with myq6_wyrd_roll on each swing tick).
  let x = 2502;
  while (f.fight.lw.combo) {
    x -= 2;
    const event = { player: f.player, destination: { x, y: 7838, z: 3 }, handled: false };
    assert.equal(f.lowerniel.onWalkRoute(event, f.fight), true);
    assert.equal(event.handled, true);
    f.run(1);
  }
  assert.ok(f.player.getLocation().getX() <= 2498, 'each roll moves two tiles');
  assert.deepEqual(f.hits, [], 'rolled swings miss even though the player is still in reach');
  assert.equal(f.fight.lw.punish, 0, 'punish is only granted after a sacrifice follow-up combo');
  assert.deepEqual(f.messages, []);
});

test('below 2,100 HP the obliterate fades Drakan out and twelve portals launch the waves', () => {
  const f = setup({ bossHp: 2099 });
  f.run(1);
  assert.equal(f.fight.special, 'obliterate');
  assert.ok(f.bossAnims.includes(14347));
  f.fight.lw.punish = 155; // an unspent punish (as after a perfect follow-up in the phase before)
  f.run(5); // obliterate +5: phase-out (689 -> 694)
  assert.equal(f.fight.lw.punish, 0, 'the unspent punish does not carry across the phase change');
  assert.equal(f.fight.lw.untargetable, true);
  assert.equal(f.spawns.filter(s => s.id === 16206).length, 12);
  f.run(11);
  assert.equal(f.projectiles.length, 0, 'no wave before phase-out +12');
  f.run(1); // phase-out +12: the south portals fire (694 -> 706)
  assert.equal(f.projectiles.filter(p => p.id === 1784 && p.speed === 90).length, 16, 'four portals, four tiles each');
  f.run(3); // the wave reaches the stationary player
  assert.ok(f.hits.some(h => h >= 14 && h <= 16), 'an uncrossed wave deals the recorded 14-16');
  assert.deepEqual(f.player.offIds.sort((a, b) => a - b), [16, 17, 18, 21, 22, 23],
    'the wave disables overhead prayers only (Wiki), not every prayer');
  assert.deepEqual(f.messages, []);
  f.lowerniel.cleanup(f.fight);
  assert.ok(f.removed.length >= 12, 'cleanup removes the portals');
});

test('below 900 HP the afterimage lunges hit a player who never moves', () => {
  const f = setup({ bossHp: 899 });
  f.fight.phase = 2;
  f.run(1);
  assert.equal(f.fight.special, 'lunges');
  assert.equal(f.fight.lw.untargetable, true);
  assert.ok(f.bossAnims.includes(14313), 'phase-out animation plays');
  f.fight.lw.poolAt = f.fight.lw.lightningAt = Infinity; // hazards are rolled; only the lunge is under test
  for (let i = 0; i < 20 && !f.spawns.some(s => s.id === 16208); i++) f.run(1);
  assert.equal(f.spawns.filter(s => s.id === 16208).length, 3, 'three afterimages on one tick');
  assert.ok(['north', 'east', 'south', 'west'].includes(f.fight.lungeDirection));
  f.run(1);
  assert.deepEqual(f.hits, [], 'nothing lands before the strike');
  f.run(1); // the strike lands two ticks after the afterimages
  assert.equal(f.hits.length, 1);
  assert.ok(f.hits[0] >= 20 && f.hits[0] <= 30, 'the caught lunge deals the Wiki 20-30');
  assert.equal(f.removed.length, 3, 'the afterimages go with the strike');
  assert.deepEqual(f.messages, []);
});

test('the combo carries no slam through the blood-magic phase and only gains it below about 1,500 HP', () => {
  const lengths = (hp) => {
    const seen = new Set();
    for (let i = 0; i < 200; i++) {
      const f = setup({ bossHp: hp });
      f.fight.phase = 2;
      for (let k = 0; k < 40 && !f.fight.lw?.combo; k++) f.run(1);
      if (f.fight.lw?.combo) seen.add(f.fight.lw.combo.swings.length + (f.fight.lw.combo.swings.includes('spin') ? 's' : ''));
    }
    return seen;
  };
  const blood = lengths(1600);
  assert.ok(blood.size > 0 && [...blood].every((l) => l === '2' || l === '3'), `2-3 hits, no slam at 1,600 HP: ${[...blood]}`);
  const late = lengths(1400);
  assert.ok(late.has('4s'), `the four-hit slam combo appears below 1,500 HP: ${[...late]}`);
});

test('the combo sounds go out on the roof arena plane (3), not plane 0', () => {
  const f = setup({ bossHp: 2750 });
  for (let i = 0; i < 10 && f.sounds.length === 0; i++) f.run(1);
  assert.ok(f.sounds.length > 0, 'the telegraph sounds were sent');
  assert.ok(f.sounds.every((z) => z === 3), `planes ${f.sounds}`);
});
