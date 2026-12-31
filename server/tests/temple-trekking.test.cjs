// node --test tests/temple-trekking.test.cjs
const assert = require('node:assert/strict');
const { test, before } = require('node:test');

const Common = require('../plugins/minigames/templetrekking/Common.TempleTrekking');
const Trek = require('../plugins/minigames/templetrekking/Trek.TempleTrekking');
const Rewards = require('../plugins/minigames/templetrekking/Rewards.TempleTrekking');

before(() => {
  Common.init({ core: {} });
});

test('hard treks spawn five or six monsters; easy and medium stay fixed (Wiki)', () => {
  const Combat = require('../plugins/minigames/templetrekking/Combat.TempleTrekking');
  const hard = new Trek.Trek({ isRegistered: () => true },
    Common.data.followers.find((entry) => entry.difficulty === 'hard'));
  const easy = new Trek.Trek({ isRegistered: () => true },
    Common.data.followers.find((entry) => entry.difficulty === 'easy'));
  const original = Math.random;
  try {
    Math.random = () => 0;
    assert.equal(Combat.monsterCount(hard), 6);
    assert.equal(Combat.monsterCount(easy), 3);
    Math.random = () => 0.99;
    assert.equal(Combat.monsterCount(hard), 5);
  } finally {
    Math.random = original;
  }
});

function trek(direction, route) {
  const follower = Common.data.followers.find((entry) => entry.direction === direction);
  const t = new Trek.Trek({ isRegistered: () => true }, follower);
  t.route = route;
  return t;
}

test('reward counts follow the Wiki formula and its worked example', () => {
  // Wiki: 500 points on route 2 picking bow strings gives 150 + floor(100 * 175 / 7675) = 152.
  assert.equal(Rewards.count([150, 250], 500), 152);
  assert.equal(Rewards.count([66, 165], 500), 68);
  // Below the minimum counts as 325, above the maximum as 8000.
  assert.equal(Rewards.count([100, 200], 0), 100);
  assert.equal(Rewards.count([100, 200], 99999), 200);
});

test('the map flashes the captured positions in both directions', () => {
  // Captured to Paterdomus: route 1 stops 1, 2, 8, 9 flash 1, 2, 8, 9; route 3 stop 3 flashes 18.
  for (const [n, flash] of [[1, 1], [2, 2], [8, 8], [9, 9]]) assert.equal(trek('temple', 1).flash(n), flash);
  assert.equal(trek('temple', 3).flash(3), 18);
  // Captured to Burgh: route 1 stops 1, 3, 4, 5, 6, 7, 10 flash 10, 8, 7, 6, 5, 4, 1.
  for (const [n, flash] of [[1, 10], [3, 8], [4, 7], [5, 6], [6, 5], [7, 4], [10, 1]]) {
    assert.equal(trek('ramble', 1).flash(n), flash);
  }
  // Route 2 stops 1 and 4 flash 10 and 14; route 3 stops 2, 4, 6, 8 flash 24, 22, 20, 18.
  assert.equal(trek('ramble', 2).flash(1), 10);
  assert.equal(trek('ramble', 2).flash(4), 14);
  for (const [n, flash] of [[2, 24], [4, 22], [6, 20], [8, 18]]) assert.equal(trek('ramble', 3).flash(n), flash);
});

test('every route uses 25 distinct map positions between them', () => {
  const positions = new Set();
  for (const route of Object.values(Common.data.routes)) {
    if (!route.flash) continue;
    assert.equal(route.flash.length, 10);
    route.flash.forEach((position) => positions.add(position));
  }
  assert.equal(positions.size, 25);
  for (let position = 1; position <= 25; position++) assert.ok(Common.data.escapes[position], `escape for ${position}`);
});

test('trip animations cover all eleven trips of every route', () => {
  for (const direction of ['temple', 'ramble']) {
    for (const route of ['1', '2', '3']) {
      const trips = Common.data.trips[direction].trip[route];
      assert.equal(trips.length, 12);
      for (let n = 1; n <= 11; n++) assert.ok(trips[n] > 0, `${direction} route ${route} trip ${n}`);
    }
  }
});

test('rooms are whole chunks small enough for an instance', () => {
  const { rooms } = Common.data;
  const all = [...rooms.swamp, ...rooms.hollows, rooms.shades, rooms.bridge, rooms.river, rooms.boat, Common.data.hub];
  for (const room of all) {
    const [x0, y0, x1, y1] = room.source;
    assert.equal(x0 % 8, 0, `${room.key} x`);
    assert.equal(y0 % 8, 0, `${room.key} y`);
    assert.equal((x1 + 1) % 8, 0, `${room.key} width`);
    assert.equal((y1 + 1) % 8, 0, `${room.key} height`);
    assert.ok((x1 - x0 + 1) / 8 <= 16 && (y1 - y0 + 1) / 8 <= 16, `${room.key} size`);
  }
});

test("the Morytania Diary's hard companion comes with the thanks, before the token (rsprox 227/83 tick 16886)", (t) => {
  const events = [];
  t.mock.method(Common, 'varbit', () => {});
  for (const quiet of ['minimap', 'followerVarp', 'restoreTabs', 'fade']) t.mock.method(Common, quiet, () => {});
  let thanked = 0;
  t.mock.method(Common, 'chat', () => { thanked++; });
  const api = Common.api;
  Common.init({ core: { Location: class { constructor(...at) { this.at = at; } } }, spawnNpc: () => null, emitCustomEvent: (name, event) => events.push([name, event.task]) });
  t.after(() => Common.init(api ?? { core: {} }));
  for (const difficulty of ['easy', 'medium', 'hard']) {
    const follower = Common.data.followers.find((entry) => entry.difficulty === difficulty);
    const player = { isRegistered: () => true, sendMessage() {}, moveTo() {}, getPacketSender: () => ({ closeSubInterface() {} }) };
    const trip = new Trek.Trek(player, follower);
    trip.closeArea = () => {};
    trip.schedule = (_ticks, run) => run();
    trip.reward = () => assert.fail('the token waits for the player to continue');
    events.length = 0;
    trip.arrive();
    assert.deepEqual(events, difficulty === 'hard' ? [['diary:task', 'complete-a-temple-trek-with-a-hard-companion']] : [], difficulty);
  }
  assert.equal(thanked, 3);
});

test('Abidor Crank raises Hitpoints by 15 up to 15 above base, and Defence by the Wiki formula', () => {
  const Samaritan = require('../plugins/minigames/templetrekking/Samaritan.TempleTrekking');
  Common.init({
    core: { Graphic: class {}, Item: class {}, Skill: { HITPOINTS: 'hp', DEFENCE: 'def' }, Bank: { owns: () => false } },
    emitCustomEvent() {},
  });
  const levels = { hp: 10, def: 55 };
  const skills = {
    getMaxLevel: (s) => (s === 'hp' ? 10 : 60),
    getCurrentLevel: (s) => levels[s],
    setCurrentLevel: (s, level) => { levels[s] = level; },
  };
  const player = {
    getSkillManager: () => skills,
    getInventory: () => ({ getItems: () => [], refreshItems() {} }),
    performGraphic() {},
  };
  Samaritan._test.bless({ player });
  assert.equal(levels.hp, 25, 'full Hitpoints rise 15 above base, not capped at base');
  assert.equal(levels.def, 69, 'Defence boost is 3 + floor(60/10) = 9 over base 60');
  levels.hp = 121;
  Samaritan._test.bless({ player });
  assert.equal(levels.hp, 121, 'Hitpoints already over base + 15 are never lowered');
});

test('each undead lumberjack has a 25% outfit-piece chance, capped at one per encounter', (t) => {
  const Bridge = require('../plugins/minigames/templetrekking/Bridge.TempleTrekking');
  Common.init({ core: { Bank: { owns: () => false } }, emitCustomEvent() {} });
  const outfitIds = Common.data.items.lumberjack;
  const kill = (roll, alreadyOutfit = false) => {
    const state = { outfit: alreadyOutfit };
    const npc = { __trekLumberjack: true, __templeTrek: { room: { key: 'bridge', state } } };
    const drops = [];
    t.mock.method(Math, 'random', () => roll);
    Bridge._test.lumberjackDrops({ npc, drops, player: {} });
    return { drops, state };
  };
  const dropped = kill(0.24);
  assert.ok(dropped.drops.some((d) => outfitIds.includes(d.itemId)), 'a roll under 25% drops a missing piece');
  assert.equal(dropped.state.outfit, true, 'the encounter cap is spent');
  const missed = kill(0.26);
  assert.equal(missed.drops.some((d) => outfitIds.includes(d.itemId)), false, 'a roll over 25% drops no piece');
  const capped = kill(0, true);
  assert.equal(capped.drops.some((d) => outfitIds.includes(d.itemId)), false, 'no second piece in one encounter');
});

test('sanfew serum on a nail beast deals 20-40 damage and Attack XP per dose, weapon unequipped first', (t) => {
  const Combat = require('../plugins/minigames/templetrekking/Combat.TempleTrekking');
  const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');
  class FakeHit {
    constructor(damage, mask) { this.damage = damage; this.mask = mask; }
    markAttack() { return this; }
    setSource(source) { this.source = source; return this; }
  }
  const unequipCalls = [];
  let unequipOk = true;
  Common.init({
    core: {
      ItemIdentifiers,
      Equipment: { WEAPON_SLOT: 3 },
      Skill: { ATTACK: 'ATTACK' },
      HitDamage: FakeHit,
      HitMask: { RED: 'RED' },
      EquipPacketListener: { unequip: (player, slot) => { unequipCalls.push([player, slot]); return unequipOk; } },
    },
    emitCustomEvent() {},
  });
  t.mock.method(Math, 'random', () => 0.5);
  const nailId = Common.data.events.nailBeasts.npcs[0];
  const rig = ({ wielded = 0, hp = 100, dying = false, queued = 0 } = {}) => {
    const spent = [], gained = [], hits = [];
    const player = {
      getInventory: () => ({
        deleteNumber: (id, n) => spent.push([id, n]),
        adds: (id, n) => gained.push([id, n]),
        refreshItems() {},
      }),
      getEquipment: () => ({
        getItems: () => { const items = []; items[3] = wielded ? { getId: () => wielded, getAmount: () => 1 } : null; return items; },
      }),
      getSkillManager: () => ({ addExperiences: (skill, xp) => gained.push([skill, xp]) }),
    };
    const target = {
      __trekRevealed: false,
      getId: () => nailId,
      getHitpoints: () => hp,
      isDyingFunction: () => dying,
      getCombat: () => ({ getHitQueue: () => ({
        addPendingDamage: (h) => hits.push(...h),
        getQueuedDamage: () => queued,
      }) }),
    };
    const trek = { room: { key: 'nailBeasts' } };
    target.__templeTrek = trek;
    return { player, target, trek, spent, gained, hits };
  };
  // Bare hands: one dose spent for the next dose down, damage and XP both 30 at the mocked roll.
  const bare = rig();
  assert.equal(Combat.sanfewDose(bare.trek, bare.player, bare.target, ItemIdentifiers.SANFEW_SERUM_4_), true);
  assert.equal(bare.hits.length, 1);
  assert.equal(bare.hits[0].damage, 30, '20-40 damage (mocked roll)');
  assert.deepEqual(bare.spent, [[ItemIdentifiers.SANFEW_SERUM_4_, 1]]);
  assert.ok(bare.gained.some(([id, n]) => id === ItemIdentifiers.SANFEW_SERUM_3_ && n === 1), 'next dose handed back');
  assert.ok(bare.gained.some(([skill, xp]) => skill === 'ATTACK' && xp === 30), 'Attack XP equals the damage');
  // Wielding: the shared unequip takes the weapon off first, keeping its stored data.
  unequipCalls.length = 0; unequipOk = true;
  const armed = rig({ wielded: ItemIdentifiers.RUNE_AXE });
  assert.equal(Combat.sanfewDose(armed.trek, armed.player, armed.target, ItemIdentifiers.SANFEW_SERUM_1_), true);
  assert.deepEqual(unequipCalls, [[armed.player, 3]], 'EquipPacketListener.unequip on the weapon slot');
  assert.ok(armed.gained.some(([id]) => id === ItemIdentifiers.VIAL), 'last dose leaves a vial');
  // Unequip refused (full pack, gear lock): no dose is spent, reported distinctly so the
  // click is marked handled and only the unequip's own message shows.
  unequipCalls.length = 0; unequipOk = false;
  const refused = rig({ wielded: ItemIdentifiers.RUNE_AXE });
  assert.equal(Combat.sanfewDose(refused.trek, refused.player, refused.target, ItemIdentifiers.SANFEW_SERUM_4_), "weapon-refused");
  assert.deepEqual(refused.hits, [], 'no dose spent when the unequip fails');
  assert.deepEqual(refused.spent, []);
  const Trek = require('../plugins/minigames/templetrekking/Trek.TempleTrekking');
  const originalTrekOf = Trek.trekOf;
  Trek.trekOf = () => refused.trek;
  try {
    const event = { player: refused.player, target: refused.target, itemId: ItemIdentifiers.SANFEW_SERUM_4_, handled: false };
    Combat.sanfewOnNailBeast(event);
    assert.equal(event.handled, true, 'a weapon-refused dose on a living beast marks the click handled');
    assert.deepEqual(refused.spent, [], 'still no dose spent');
  } finally {
    Trek.trekOf = originalTrekOf;
  }
  // Dead or dying beasts refuse the dose before anything is unequipped or spent.
  unequipCalls.length = 0; unequipOk = true;
  for (const dead of [rig({ hp: 0, wielded: ItemIdentifiers.RUNE_AXE }), rig({ dying: true, wielded: ItemIdentifiers.RUNE_AXE })]) {
    assert.equal(Combat.sanfewDose(dead.trek, dead.player, dead.target, ItemIdentifiers.SANFEW_SERUM_4_), false, 'no dose on a dead or dying beast');
    assert.deepEqual(dead.hits, []);
    assert.deepEqual(dead.spent, []);
  }
  assert.deepEqual(unequipCalls, [], 'the weapon stays on when the dose is refused');
  // Damage already queued counts against the cap: 50 hp with 35 queued leaves 15, so the
  // mocked 30 roll lands as 15 damage and 15 XP.
  const capped = rig({ hp: 50, queued: 35 });
  assert.equal(Combat.sanfewDose(capped.trek, capped.player, capped.target, ItemIdentifiers.SANFEW_SERUM_4_), true);
  assert.equal(capped.hits[0].damage, 15, 'damage capped at the remaining hitpoints');
  assert.ok(capped.gained.some(([skill, xp]) => skill === 'ATTACK' && xp === 15), 'XP capped with the damage');
  // Queued damage covering the remaining hitpoints refuses the dose outright.
  const covered = rig({ hp: 30, queued: 30 });
  assert.equal(Combat.sanfewDose(covered.trek, covered.player, covered.target, ItemIdentifiers.SANFEW_SERUM_4_), false);
  assert.deepEqual(covered.spent, [], 'no dose spent on a beast the queued damage already kills');
});

test('poison or venom on one boat part afflicts every other living part', () => {
  const Boat = require('../plugins/minigames/templetrekking/Boat.TempleTrekking');
  const applied = [];
  Common.init({
    core: { CombatFactory: { poisonEntity: (target, severity, orb) => applied.push([target, severity, orb]) } },
    emitCustomEvent() {},
  });
  const part = (name, { poisoned = false, venomed = false, severity = 0, alive = true } = {}) => ({
    name, isRegistered: () => alive, getHitpoints: () => (alive ? 50 : 0),
    isPoisoned: () => poisoned, isVenomed: () => venomed, getPoisonDamage: () => severity,
  });
  // The spread check is deferred a tick (CombatFactory raises the hit event before applying
  // weapon poison); the fake trek collects the scheduled checks instead of ticking.
  const setup = (head, tentacles) => {
    const scheduled = [];
    const trek = {
      room: { key: 'boat', state: { head, tentacles: new Set(tentacles) } },
      schedule: (ticks, action) => scheduled.push({ ticks, action }),
    };
    for (const p of [head, ...tentacles]) p.__templeTrek = trek;
    return { trek, scheduled, flush: () => scheduled.splice(0).forEach(({ action }) => action()) };
  };
  // Poisoned tentacle: spreads its severity to the head and the other tentacle, skipping the already-poisoned and the dead.
  const head = part('head');
  const sick = part('sick', { poisoned: true, severity: 30 });
  const well = part('well');
  const already = part('already', { poisoned: true, severity: 10 });
  const dead = part('dead', { alive: false });
  const first = setup(head, [sick, well, already, dead]);
  Boat._test.spreadPoison({ target: sick });
  assert.deepEqual(applied, [], 'nothing spreads on the hit tick itself');
  assert.deepEqual(first.scheduled.map(({ ticks }) => ticks), [1], 'the check is deferred one tick');
  first.flush();
  assert.deepEqual(applied, [[head, 30, 1], [well, 30, 1]], 'ordinary poison spreads at the same severity');
  // Venomed head: spreads as venom (orb type 2) at its damage value.
  applied.length = 0;
  const hotHead = part('hotHead', { poisoned: true, venomed: true, severity: 12 });
  const t1 = part('t1'), t2 = part('t2');
  const second = setup(hotHead, [t1, t2]);
  Boat._test.spreadPoison({ target: hotHead });
  second.flush();
  assert.deepEqual(applied, [[t1, 12, 2], [t2, 12, 2]], 'venom spreads as venom');
  // An unpoisoned hit spreads nothing.
  applied.length = 0;
  const clean = part('clean');
  const third = setup(clean, [part('other')]);
  Boat._test.spreadPoison({ target: clean });
  third.flush();
  assert.deepEqual(applied, [], 'no poison, no spread');
});

test("the trail-end signs list this world's completed treks in each direction", () => {
  const Signs = require('../plugins/minigames/templetrekking/Signs.TempleTrekking');
  // Click through the registered hook, with PluginManager's named-action rule: the click is
  // handled unless the action returns false.
  let registered = null;
  Signs.attachSigns({ onObjectInteraction: (name, actions) => { registered = { name, actions }; } });
  assert.equal(registered.name, "Sign");
  const read = (id) => {
    const sent = [];
    const event = { object: { getId: () => id }, player: { sendMessage: (m) => sent.push(m) }, handled: false };
    if (registered.actions.Read(event) !== false) event.handled = true;
    return { sent, handled: event.handled };
  };
  // temple is Burgh to Paterdomus, ramble is Paterdomus to Burgh (temple-trekking.json).
  Signs.noteCompletion('ramble');
  Signs.noteCompletion('ramble');
  Signs.noteCompletion('temple');
  Signs.noteCompletion('nowhere');
  assert.deepEqual(read(Signs.RESCUED_SIGN), {
    sent: ["A total of 1 souls have been rescued from Burgh de Rott."], handled: true,
  }, "the Burgh sign counts temple (Burgh to Paterdomus) completions");
  assert.deepEqual(read(Signs.SOLDIERS_SIGN), {
    sent: ["A total of 2 soldiers of fortune have been escorted to Burgh de Rott to fight against the Vampyric hordes."], handled: true,
  }, "the Paterdomus sign counts ramble (to Burgh) completions");
  assert.deepEqual(read(26255), { sent: [], handled: false }, "the Hollows sign is left to its own hook");
  assert.deepEqual(read(99999), { sent: [], handled: false }, "other signs are not ours");
});

test('each follower is on the side its direction starts from, with a token per route', () => {
  for (const direction of ['temple', 'ramble']) {
    const followers = Common.data.followers.filter((entry) => entry.direction === direction);
    assert.equal(followers.length, 6);
    assert.deepEqual(new Set(followers.map((entry) => entry.difficulty)), new Set(['easy', 'medium', 'hard']));
    assert.deepEqual(Object.keys(Common.data.directions[direction].tokens), ['1', '2', '3']);
  }
});

test('a revealed ghast keeps to the player: stuck or follower-targeted, it never switches to the follower', () => {
  const Combat = require('../plugins/minigames/templetrekking/Combat.TempleTrekking');
  Common.init({
    core: {
      CombatFactory: { getMethod: () => ({}) },
      CombatRange: { canReach: () => false },
      RegionManager: { canMove: () => false },
    },
    emitCustomEvent() {},
  });
  const hiddenId = Common.data.events.ghasts.npcs[0];
  const visibleId = Common.data.events.ghasts.visible[0];
  const player = { name: 'player' };
  const follower = { name: 'follower', isRegistered: () => true, getHitpoints: () => 50 };
  const ghast = (current, stuckTicks = 0) => {
    const attacks = [];
    let id = hiddenId;
    const npc = {
      __trekRevealed: false, __trekReadyAt: 0, __trekStuckTicks: stuckTicks, __trekLastX: 12, __trekLastY: 10,
      getId: () => id, isRegistered: () => true, getHitpoints: () => 50,
      setNpcTransformationId: (next) => { id = next; },
      getLocation: () => ({ getX: () => 12, getY: () => 10, getZ: () => 0 }),
      getSize: () => 1,
      getCombat: () => ({ getTarget: () => current, attack: (t) => attacks.push(t) }),
    };
    // The pouch reveal, as pouchOnGhast does it: transform to the visible id, then flag it.
    npc.setNpcTransformationId(visibleId);
    npc.__trekRevealed = true;
    assert.equal(npc.getId(), visibleId, 'the revealed ghast carries its visible id, as in game');
    Combat.tickCombat({ tickCount: 100, player, npc: follower }, { monsters: new Set([npc]) });
    return attacks;
  };
  assert.deepEqual(ghast(follower), [player], 'revealed ghast leaves the follower for the player');
  assert.deepEqual(ghast(player, 999), [player], 'stuck revealed ghast stays on the player');
  assert.equal(ghast(follower)[0], player);
});
