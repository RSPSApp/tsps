const test = require('node:test');
const assert = require('node:assert/strict');
const createLowernielEarly = require('../plugins/quests/bmr/LowernielEarly.TheBloodMoonRises');

// First Blood and the hideout siege as recorded (rsprox p1/p3 and 4288); the one game message either fight
// sends is the red line when his blood orb bursts on the player (4288 t2730, t2769; p1 t2145).
// First Blood's combo shows two sparkling tiles on its ready tick (4288 19206-19226) and a one-tile roll onto
// the near one on the jab tick dodges; four dodged cycles let the player's damage through. Vanescula says
// "You're supposed to avoid the spear!" after repeated spear hits (Wiki transcript). In the siege Efaritay
// calls "Hallowed judgement!" about every 51 ticks (4288 25669, 25720, 25771), which heals the player 19 two
// ticks later, and asks for distance when
// Lowerniel is on her (Wiki).
function setup(t, { mode = 'first-blood', bossHp = 3000 } = {}) {
  t.mock.method(Math, 'random', () => 0.1); // every pick a combo, every jab a left one
  const now = { t: 100 };
  const hits = [], messages = [], graphics = [], bossAnims = [], allyLines = [], efaritayLines = [];
  const sounds = [], splats = [], playerLines = [], veliafLines = [], veliafAnims = [];
  class Location {
    constructor(x, y, z) { this.x = x; this.y = y; this.z = z; }
    getX() { return this.x; } getY() { return this.y; } getZ() { return this.z; }
  }
  class Animation { constructor(id) { this.id = id; } }
  class Graphic {
    constructor(id) { this.id = id; }
    getId() { return this.id; }
    static delayed(id, delay) { const g = new Graphic(id); g.delay = delay; return g; }
  }
  class Projectile { constructor() {} sendProjectile() {} }
  const z = mode === 'first-blood' ? 0 : 1;
  const [bx, by] = mode === 'first-blood' ? [2710, 7840] : [3168, 7853];
  const playerLoc = { x: bx + 2, y: by, z };
  const player = {
    getLocation: () => new Location(playerLoc.x, playerLoc.y, playerLoc.z),
    getPrayerActive: () => [],
    hp: 99,
    getHitpoints() { return this.hp; },
    setHitpoints(value) { this.hp = value; },
    getSkillManager: () => ({ getMaxLevel: () => 99 }),
    showHitsplat: (amount, splat) => splats.push([now.t, amount, splat.mine]),
    forceChat: (line) => playerLines.push([now.t, line]),
    performGraphicInSlot() {},
    getDisplayName: () => 'Blurite Rock',
    getPacketSender: () => ({ sendGraphic: (g, at) => graphics.push([g.getId(), at.getX(), at.getY()]), sendAreaSound: (...args) => sounds.push([now.t, ...args]) }),
    sendMessage: (m) => messages.push(m),
    performAnimation() {},
  };
  let hp = bossHp;
  const boss = {
    getLocation: () => new Location(bx, by, z),
    getSize: () => 2,
    getHitpoints: () => hp,
    performAnimation: (a) => bossAnims.push(a.id),
    performGraphicInSlot() {},
    setFlag(name, value) { this.flags = { ...this.flags, [name]: value }; },
    getCombat: () => ({ attack(target) { boss.target = target; } }),
    getMovementQueue: () => ({ walkStep() {} }),
  };
  const vanescula = { forceChat: (line) => allyLines.push([now.t, line]) };
  const veliaf = {
    getLocation: () => new Location(bx - 1, by, z),
    forceChat: (line) => veliafLines.push([now.t, line]),
    performAnimation: (a) => veliafAnims.push([now.t, a.id]),
    performGraphicInSlot() {},
  };
  const efaritayLoc = { x: bx - 6, y: by };
  const efaritay = {
    getLocation: () => new Location(efaritayLoc.x, efaritayLoc.y, z),
    forceChat: (line) => efaritayLines.push([now.t, line]),
    performAnimation() {},
    performGraphicInSlot() {},
  };
  const api = {
    core: {
      Animation, Graphic, Location, Projectile,
      PrayerHandler: { PROTECT_FROM_MAGIC: 10, PROTECT_FROM_MELEE: 11 },
      Skill: { HITPOINTS: 3 },
      World: { getProcessCycle: () => now.t },
      RegionManager: { blocked: () => false, canMove: () => true },
    },
  };
  const fight = mode === 'first-blood'
    ? { mode, boss, player, area: {}, veliaf, allies: [vanescula, veliaf], damageUnlocked: false, lungesDodged: 0, finished: false, ending: false }
    : { mode, boss, player, area: {}, efaritay, finished: false, ending: false };
  const early = createLowernielEarly({ api, hit: (f, amount) => hits.push(amount) });
  early.state(fight).meleeAt = 1e9; // his rolled melee is not under test
  const step = () => { now.t++; early.process(fight, now.t); };
  const roll = ([x, y]) => {
    early.onWalkRoute({ player, destination: { x, y, z } }, fight);
    playerLoc.x = x; playerLoc.y = y;
  };
  return { now, hits, messages, graphics, bossAnims, allyLines, efaritayLines, fight, boss, player, early, step, roll,
    sounds, splats, playerLines, veliafLines, veliafAnims, efaritayLoc, setHp: (v) => { hp = v; } };
}

const SPARKLES = [3834, 3835, 3836, 3837, 3838, 3839, 3840];
const sparkles = (f) => f.graphics.filter(([id]) => SPARKLES.includes(id));

test('First Blood: a roll onto the sparkle on the jab tick dodges, and four dodges open him up', (t) => {
  const f = setup(t);
  let dodges = 0;
  for (let i = 0; i < 200 && !f.fight.damageUnlocked; i++) {
    const before = sparkles(f).length;
    f.step();
    if (sparkles(f).length === before) continue;
    // The ready tick (14320) carries the pair; the next tick is the jab.
    assert.equal(f.bossAnims.at(-1), 14320, 'the sparkles come with the ready animation');
    const pair = sparkles(f).slice(before);
    assert.equal(pair.length, 2, 'two sparkling tiles, as recorded');
    assert.equal(pair[0][0], SPARKLES[dodges], 'the sparkle id climbs with each dodge (3834, 3835, ...)');
    const p = f.player.getLocation();
    assert.equal(Math.max(Math.abs(pair[0][1] - p.getX()), Math.abs(pair[0][2] - p.getY())), 1, 'the near one is a single roll away');
    f.now.t++;
    f.roll([pair[0][1], pair[0][2]]);
    f.early.process(f.fight, f.now.t);
    assert.ok([14322, 14324].includes(f.bossAnims.at(-1)), 'the jab lands on the roll tick');
    dodges++;
  }
  assert.equal(dodges, 4);
  assert.equal(f.hits.length, 0, 'no jab caught a rolling player');
  assert.equal(f.fight.damageUnlocked, true);
  assert.equal(f.boss.target, f.player, 'he turns to the player');
  assert.deepEqual(f.messages, [], 'the fight sends no game message');
});

test('First Blood: standing still is caught, unlocks nothing, and draws Vanescula\'s spear line', (t) => {
  const f = setup(t);
  for (let i = 0; i < 60 && f.hits.length < 3; i++) f.step();
  assert.equal(f.hits.length, 3);
  for (const h of f.hits) assert.ok(h >= 6 && h <= 16, `jab ${h}`);
  assert.equal(f.fight.damageUnlocked, false);
  assert.deepEqual(f.allyLines.map(([, line]) => line), ["You're supposed to avoid the spear!"]);
  assert.deepEqual(f.messages, []);
});

test('First Blood: below 2,900 HP the telegraph comes without sparkles', (t) => {
  const f = setup(t, { bossHp: 2899 });
  for (let i = 0; i < 30; i++) f.step();
  assert.ok(f.bossAnims.includes(14318) && f.bossAnims.includes(14320), 'the combo still telegraphs');
  assert.equal(sparkles(f).length, 0);
});

test('First Blood: once he can be hurt, Veliaf shouts his battleaxe shout and the player with him', (t) => {
  const f = setup(t);
  for (let i = 0; i < 160; i++) f.step();
  assert.deepEqual(f.veliafLines, [], 'no shout before the player can hurt him');
  f.fight.damageUnlocked = true;
  for (let i = 0; i < 160; i++) f.step();
  assert.ok(f.veliafLines.length >= 1);
  assert.equal(f.veliafLines[0][1], 'Raarrrrrgggggghhhhhhh!');
  assert.deepEqual(f.playerLines, f.veliafLines, 'the player shouts on the same tick');
  assert.deepEqual(f.veliafAnims, f.veliafLines.map(([tick]) => [tick, 1056]));
});

test('Siege: Efaritay calls her judgement every 51 ticks, heals the player 19 with it and asks for distance when he is on her', (t) => {
  const f = setup(t, { mode: 'siege', bossHp: 2550 });
  f.efaritayLoc.x = 3170; f.efaritayLoc.y = 7853 - 4; // well clear of him
  for (let i = 0; i < 103; i++) f.step();
  const judgements = f.efaritayLines.filter(([, line]) => line === 'Hallowed judgement!').map(([tick]) => tick);
  assert.deepEqual(judgements, [106, 157]);
  assert.deepEqual(f.splats, [[108, 19, 6], [159, 19, 6]], 'the heal shows two ticks after each');
  assert.equal(f.player.hp, 118, 'over the maximum by one heal at most');
  const at = [f.efaritayLoc.x, f.efaritayLoc.y, f.fight.efaritay.getLocation().getZ()];
  assert.deepEqual(f.sounds.filter(([, id]) => id === 11733),
    [[108, 11733, ...at, 1, 10, 11, 2], [159, 11733, ...at, 1, 10, 11, 2]], 'the heal is heard at Efaritay');
  assert.equal(f.efaritayLines.length, 2, 'no distance call while she is clear');
  f.efaritayLoc.x = 3170; f.efaritayLoc.y = 7853 - 1;
  f.step();
  assert.deepEqual(f.efaritayLines.at(-1), [204, 'Create some distance for me, Blurite Rock!']);
  assert.ok(f.bossAnims.includes(14318) && f.bossAnims.includes(14320), 'he fights with the lame-wing combo');
  assert.deepEqual(f.messages, [], 'the fight sends no game message');
});

test('a blood orb bursting on the unprayed player says so in red (4288 t2730, t2769)', (t) => {
  const f = setup(t);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.8; // every attack pick lands in the orb band (75-85), at range
  f.roll([2716, 7840]); // six tiles off: orbs are only cast at range
  for (let i = 0; i < 30 && !f.messages.length; i++) f.step();
  assert.deepEqual(f.messages, ["<col=ff3045>You're badly hurt by the exploding blood orb!</col>"]);
  assert.ok(f.hits.length >= 1 && f.hits.every((h) => h >= 1 && h <= 20), `orb damage ${f.hits}`);
});

test('the roll animation plays only on a roll during a combo, not on every short click', (t) => {
  const f = setup(t);
  const played = [];
  f.player.performAnimation = (a) => played.push(a.id);
  const dest = (x, y) => ({ x, y, z: 0 });
  f.early.onWalkRoute({ player: f.player, destination: dest(2713, 7840) }, f.fight);
  assert.deepEqual(played, [], 'no combo, no roll animation');
  f.fight.lwEarly.combo = {};
  f.early.onWalkRoute({ player: f.player, destination: dest(2713, 7840) }, f.fight);
  assert.deepEqual(played, [14239], 'during a combo the strafe roll (14239) plays');
  f.early.onWalkRoute({ player: f.player, destination: dest(2715, 7840) }, f.fight);
  assert.deepEqual(played, [14239], 'a click further than one tile is no roll');
});
