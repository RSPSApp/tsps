// From server/: node --test tests/shellbane-gryphon.test.cjs (after yarn build).
//
// The Shellbane gryphon against the OSRS Wiki (Shellbane_gryphon, /Strategies, Whirlwind,
// Shellbane_Gryphon_Cave, Elder_Nama): the cave's gate, the knockback and its 40 kg counter,
// the corrosive spit, the whirlwinds, the shield rule and the kill.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const core = PluginManager.getCoreApi();

let Common, Knockback, Fight, Cave, Kills, Combat, tasks, events, questDone, onTask, holdsClue = false, clock = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  Common = require('../plugins/bosses/shellbane/Common.ShellbaneGryphon');
  Knockback = require('../plugins/npcs/gryphons/Knockback.Gryphons');
  ({ Fight } = require('../plugins/bosses/shellbane/Fight.ShellbaneGryphon'));
  Cave = require('../plugins/bosses/shellbane/Cave.ShellbaneGryphon');
  Kills = require('../plugins/bosses/shellbane/Kills.ShellbaneGryphon');
  Combat = require('../plugins/bosses/shellbane/Combat.ShellbaneGryphon');
  tasks = [];
  events = [];
  questDone = true;
  onTask = true;
  const api = new Proxy({
    core: {
      ...core, TaskManager: { submit: (task) => tasks.push(task) },
      World: Object.assign(Object.create(core.World), { getProcessCycle: () => clock }),
    },
    persistAttribute: () => {},
    emitCustomEvent(name, event) {
      events.push([name, event]);
      if (name === 'quest:is-complete') event.complete = questDone;
      if (name === 'slayer:on-task') event.onTask = onTask;
      if (name === 'treasure-trails:holds-kill-step') event.holds = holdsClue;
    },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Common.init(api);
  // Kills go on Elder Nama's board: keep its world records out of data/saves.
  require('../plugins/bosses/shellbane/Scoreboard.ShellbaneGryphon')._useFile(
    path.join(require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'shellbane-')), 'board.json'));
});

const loc = (x, y) => new core.Location(x, y, 0);

function flush() {
  const due = tasks;
  tasks = [];
  for (const task of due) task.execute();
}

/** A player wearing `worn` (item ids by slot) at a tile. */
function fakePlayer(x = 3174, y = 8873, worn = {}) {
  let tile = loc(x, y);
  const items = Array.from({ length: 14 }, (_, slot) => (worn[slot] !== undefined ? new core.Item(worn[slot], 1) : new core.Item(-1)));
  const player = {
    damage: [], messages: [], anims: [], attributes: {}, varps: {}, slayer: 99, rangedDefence: 0,
    getLocation: () => tile,
    moveTo: (to) => { tile = to; },
    isRegistered: () => true,
    getHitpoints: () => 99,
    setForceMovement: (move) => { player.slide = move; },
    getForceMovement: () => player.slide ?? null,
    performAnimation: (a) => player.anims.push(a.getId()),
    performGraphic() {},
    getBlockAnim: () => 424,
    isPlayer: () => true,
    getAsPlayer: () => player,
    sendMessage: (m) => player.messages.push(m),
    getAttribute: (k) => player.attributes[k],
    setAttribute: (k, v) => { player.attributes[k] = v; },
    getSkillManager: () => ({ getCurrentLevel: () => player.slayer }),
    getPacketSender: () => ({ sendGraphic() {}, sendVarbit() {}, sendSoundEffect() {}, sendConfig: (id, v) => { player.varps[id] = v; },
      sendTypedMessage: (type, text) => player.messages.push(type === core.ChatType.SPAM ? `spam:${text}` : text) }),
    getEquipment: () => ({ getItems: () => items, get: (slot) => items[slot] }),
    getBonusManager: () => ({ getDefenceBonus: () => [0, 0, 0, 0, player.rangedDefence] }),
    getCombat: () => ({ reset() {}, getHitQueue: () => ({ addPendingDamage: (hits) => player.damage.push(...hits.map((h) => h.getDamage())) }) }),
    items,
  };
  return player;
}

function fakeBoss(x = 3176, y = 8873) {
  let tile = loc(x, y);
  const boss = {
    anims: [], graphics: [], attackDelay: 0,
    getId: () => Common.ids.npcs.boss,
    getLocation: () => tile,
    teleportInView: (to) => { tile = to; },
    getSize: () => 4,
    performGraphic: (g) => boss.graphics.push(g.getId()),
    getHitpoints: () => 400,
    performAnimation: (a) => boss.anims.push(a.getId?.() ?? a),
    getCombat: () => ({ setAttackDelay: (t) => { boss.attackDelay = t; }, extendAttackDelay: (t) => { boss.attackDelay += t; } }),
    getPrivateArea: () => null,
  };
  return boss;
}

function fakeCave(player) {
  const placed = [];
  return {
    placed,
    players: () => [player],
    contains: (l) => Common.inBox(l, Common.data.cave.floor),
    world: {
      placeObject: (id, tile) => { const o = { id, tile }; placed.push(o); return o; },
      removeObject: (o) => { const i = placed.indexOf(o); if (i >= 0) placed.splice(i, 1); },
    },
  };
}

function newFight(player, random = () => 0) {
  const cave = fakeCave(player);
  const boss = fakeBoss();
  const fight = new Fight(cave, boss, random);
  boss.__sgCave = cave;
  cave.fight = fight;
  return { fight, cave, boss };
}

/** Rune full helm, platebody, kiteshield, granite legs and the tortugan shield: about 44 kg. */
const HEAVY = { 0: 1163, 1: 31398, 4: 1127, 5: 1201, 7: 6809 };

/** `n` game ticks: the tasks due, then the fight. */
const ticks = (fight, n) => { for (let i = 0; i < n; i++) { clock += 1; flush(); fight.tick(); } };

test('every id resolves from the cache', () => {
  const { npcs, locs, items, varps } = Common.ids;
  assert.equal(npcs.boss, 14860);
  assert.equal(locs.entrance, 58439, 'the multiloc parent is what a click carries');
  assert.equal(locs.exit, 58442);
  assert.equal(items.shield, 31398);
  assert.equal(varps.kills, 4945);
  assert.deepEqual([locs.whirlwind1, locs.whirlwindActive1, locs.whirlwind5, locs.whirlwindActive5], [57917, 57918, 57925, 57926]);
});

test("the cave takes only a player with 51 Slayer and a gryphon task; before the quest is done it is the quest's", () => {
  const player = fakePlayer(3176, 2476);
  const objectId = Common.ids.locs.entrance;
  questDone = false;
  assert.equal(Cave.enter({ player, objectId }), false, 'left to TroubledTortugans.Quest.js');
  assert.equal(Cave.exit({ player, objectId: Common.ids.locs.exit }), false, "no boss cave: the quest's exit");
  assert.deepEqual(player.messages, []);
  questDone = true;
  player.slayer = 50;
  Cave.enter({ player, objectId });
  assert.equal(player.messages.at(-1), Common.message('noLevel'));
  player.slayer = 51;
  onTask = false;
  Cave.enter({ player, objectId });
  assert.equal(player.messages.at(-1), Common.message('noTask'));
  assert.equal(player.getLocation().getY(), 2476);
  onTask = true;
  assert.equal(Cave.enter({ player, objectId: 1 }), false);
});

test('weight worn counts in kilograms, from equipped items only', () => {
  const light = fakePlayer(3174, 8873, { 1: 31398 });
  assert.equal(Common.wornWeight(light), 10, 'the shield is 10 kg');
  assert.equal(Common.wearingShield(light), true);
  const bare = fakePlayer();
  assert.equal(Common.wornWeight(bare), 0);
  assert.equal(Common.wearingShield(bare), false);
});

test('knockback: a light player is thrown at once and hurt on the next tick (recorded)', () => {
  const light = fakePlayer(3175, 8873);
  const { fight } = newFight(light);
  fight.special(light, 'knockback');
  assert.equal(light.messages.at(-1), Knockback.DATA.throw.message);
  assert.ok(light.getLocation().getX() < 3175, 'pushed away from the gryphon');
  assert.deepEqual(light.damage, []);
  ticks(fight, 1);
  assert.equal(light.damage.length, 1);
  const [min, max] = Common.data.knockback.damage;
  assert.ok(light.damage[0] >= min && light.damage[0] <= max);
  assert.equal(max, 30, 'up to 30 (Wiki)');
});

test('knockback: a player above the third column of its body is thrown straight north (rsprox 241/900143, tick 2436)', () => {
  const light = fakePlayer(3178, 8877);
  const { fight } = newFight(light);
  fight.special(light, 'knockback');
  assert.equal(light.getLocation().getX(), 3178, 'live stood two east and four north of its own tile too');
  assert.ok(light.getLocation().getY() > 8877);
});

test('40 kg worn stops the knockback and stuns the gryphon', () => {
  const heavy = fakePlayer(3175, 8873, HEAVY);
  assert.ok(Common.wornWeight(heavy) >= 40);
  const { fight, boss } = newFight(heavy);
  fight.special(heavy, 'knockback');
  assert.equal(heavy.messages.at(-1), `spam:${Knockback.DATA.stun.message}`, 'spam, as recorded');
  assert.deepEqual(boss.graphics, [80]);
  ticks(fight, Common.data.knockback.stunTicks);
  assert.deepEqual(heavy.damage, []);
  assert.equal(heavy.getLocation().getX(), 3175);
});

test('a heavy player who does not click the stunned gryphon is thrown 3 ticks later (Wiki, recorded)', () => {
  const heavy = fakePlayer(3175, 8873, HEAVY);
  const { fight, boss } = newFight(heavy);
  fight.special(heavy, 'knockback');
  // A swing already under way doesn't count (recorded: one 2 ticks into the stun, thrown all the same).
  ticks(fight, 1);
  Cave.onAttackStarted({ attacker: heavy, target: { isNpc: () => true, getAsNpc: () => boss } });
  assert.equal(fight.stun.countered, false);
  ticks(fight, Common.data.knockback.stunTicks);
  assert.equal(heavy.messages.at(-1), Common.message('regains'));
  assert.ok(heavy.getLocation().getX() < 3175, 'thrown back regardless of weight');
  assert.deepEqual(heavy.damage, []);
  assert.equal(fight.stun, null);
  ticks(fight, 1);
  assert.equal(heavy.damage.length, 1);
});

test('clicking the gryphon during its stun counters the knockback: no throw, no damage', () => {
  const heavy = fakePlayer(3175, 8873, HEAVY);
  const { fight, boss } = newFight(heavy);
  fight.special(heavy, 'knockback');
  ticks(fight, Common.data.knockback.stunTicks);
  Cave.onAttackClick({ player: heavy, npc: boss });
  assert.equal(fight.stun.countered, true);
  ticks(fight, 3);
  assert.deepEqual(heavy.damage, []);
  assert.ok(!heavy.messages.includes(Common.message('regains')));
  assert.equal(fight.stun, null);
});

test('the counter knocks the gryphon back a tile and makes the next attack free of attack delay (Wiki)', () => {
  const heavy = fakePlayer(3175, 8874, HEAVY);
  const { fight, boss } = newFight(heavy);
  const target = { isNpc: () => true, getAsNpc: () => boss };
  const timing = () => { const event = { attacker: heavy, target, ignoreDelay: false }; Cave.attackTiming(event); return event.ignoreDelay; };
  assert.equal(timing(), false, 'no counter, no free attack');
  fight.special(heavy, 'knockback');
  assert.equal(timing(), false, 'the stun alone gives nothing');
  Cave.onAttackClick({ player: heavy, npc: boss });
  assert.deepEqual([boss.getLocation().getX(), boss.getLocation().getY()], [3177, 8873], 'straight away from the west side');
  assert.equal(timing(), true, 'the next attack ignores the delay');
  assert.equal(timing(), true, 'asking again does not spend it');
  Cave.onAttackStarted({ attacker: heavy, target });
  assert.equal(timing(), false, 'one extra attack only');
  Cave.onAttackClick({ player: heavy, npc: boss });
  assert.deepEqual([boss.getLocation().getX(), boss.getLocation().getY()], [3177, 8873], 'another click is no second counter');
  const other = fakePlayer(3175, 8874, HEAVY);
  const event = { attacker: other, target, ignoreDelay: false };
  Cave.attackTiming(event);
  assert.equal(event.ignoreDelay, false);
});

test("the counter's shove stops at the cave's edge, and a stopped fight keeps no free attack", () => {
  const [minX, maxX] = Common.data.cave.floor;
  const heavy = fakePlayer(maxX - 4, 8874, HEAVY);
  const cave = fakeCave(heavy);
  const boss = fakeBoss(maxX - 3, 8873);
  const fight = new Fight(cave, boss, () => 0);
  boss.__sgCave = cave; cave.fight = fight;
  fight.special(heavy, 'knockback');
  assert.equal(fight.counterKnockback(heavy), true);
  assert.equal(boss.getLocation().getX(), maxX - 3, 'no room past the east wall');
  assert.equal(fight.hasFreeAttack(heavy), true);
  fight.stop();
  assert.equal(fight.hasFreeAttack(heavy), false);
  assert.ok(minX < maxX);
});

test('a heavy player gets the knockback less often; no new whirlwinds while some are up', () => {
  const heavy = fakePlayer(3175, 8873, HEAVY);
  const light = fakePlayer();
  const fight = newFight(heavy, () => 0).fight;
  const share = (player) => {
    let knock = 0;
    for (let i = 0; i < 1000; i++) {
      fight.random = () => (i + 0.5) / 1000;
      if (fight.chooseSpecial(player) === 'knockback') knock += 1;
    }
    return knock / 1000;
  };
  assert.ok(share(heavy) < share(light) / 2);
  fight.whirling = { placed: 1 };
  const kinds = new Set();
  for (let i = 0; i < 100; i++) {
    fight.random = () => (i + 0.5) / 100;
    kinds.add(fight.chooseSpecial(light));
  }
  assert.deepEqual([...kinds].sort(), ['knockback', 'spit'], 'a light player can still be knocked back during whirlwinds');
});

// rsprox 235/03456.txt:49039-49483: the first hit lands with the message, then one every 6 ticks; varp corrosion (4966)
// counts the hits left.
test('the spit lands where the player stood: still there, their armour corrodes - 6 hits of one value, 6 ticks apart', () => {
  const player = fakePlayer(3174, 8873, { 4: 1127 });
  const { fight } = newFight(player);
  const corrosionVarp = core.CacheDefinitions.getVarpId('corrosion');
  fight.special(player, 'spit');
  ticks(fight, Common.data.spit.landTicks);
  assert.equal(player.messages.at(-1), Common.message('corroding'));
  assert.equal(player.damage.length, 1, 'the first hit lands with the spit');
  assert.equal(player.varps[corrosionVarp], 5);
  ticks(fight, 5);
  assert.equal(player.damage.length, 1, 'nothing 5 ticks on');
  ticks(fight, 1);
  assert.equal(player.damage.length, 2, 'the next 6 ticks on');
  ticks(fight, 4 * Common.data.spit.every);
  assert.equal(player.damage.length, 6);
  assert.equal(player.varps[corrosionVarp], 0);
  assert.ok(player.damage.every((d) => d === player.damage[0] && d >= 3 && d <= 12));
  assert.equal(fight.corrosion, null);
});

test('stepping off the tile dodges the spit; taking everything off stops the corrosion', () => {
  const player = fakePlayer(3174, 8873, { 4: 1127 });
  const { fight } = newFight(player);
  fight.special(player, 'spit');
  player.moveTo(loc(3173, 8873));
  ticks(fight, Common.data.spit.landTicks);
  assert.equal(fight.corrosion, null);
  assert.deepEqual(player.damage, []);
  player.moveTo(loc(3174, 8873));
  fight.special(player, 'spit');
  ticks(fight, Common.data.spit.landTicks);
  assert.ok(fight.corrosion);
  player.items[4] = new core.Item(-1);
  fight.tick();
  assert.equal(fight.corrosion, null);
  assert.equal(player.messages.at(-1), `spam:${Common.message('stopsCorroding')}`, 'spam, as recorded');
});

test('leaving the cave while corroding resets the corrosion varp, without the in-cave stop line (#4628 review)', () => {
  Cave.attach(new Proxy({}, { get: () => () => {} }));
  const player = fakePlayer(3174, 8873, { 4: 1127 });
  const cave = new Cave.Cave(player);
  let inside = true;
  cave.players = () => (inside ? [player] : []);
  const boss = fakeBoss();
  cave.boss = boss;
  cave.fight = new Fight(cave, boss, () => 0);
  player.setAttribute(Cave.CAVE_ATTRIBUTE, cave);
  const corrosionVarp = core.CacheDefinitions.getVarpId('corrosion');
  cave.fight.special(player, 'spit');
  ticks(cave.fight, Common.data.spit.landTicks);
  assert.ok(cave.fight.corrosion);
  assert.equal(player.varps[corrosionVarp], 5);
  // The exit (and logout) move the player outside before leaveCave, so the cave no longer lists them.
  player.moveTo(Common.toLocation(Common.data.cave.outside));
  inside = false;
  const before = player.messages.length;
  Cave.leaveCave(player);
  assert.equal(player.varps[corrosionVarp], 0);
  assert.equal(player.messages.length, before, 'no stop line once outside');
  assert.equal(player.getAttribute(Cave.CAVE_ATTRIBUTE), null);
});

test('more ranged defence means smaller corrosion splats (+125 brings them to 3)', () => {
  const player = fakePlayer();
  const { fight } = newFight(player);
  player.rangedDefence = 125;
  for (let i = 0; i < 20; i++) assert.equal(fight.corrosionHit(player), 3);
  player.rangedDefence = 0;
  const hits = Array.from({ length: 200 }, () => fight.corrosionHit(player));
  assert.ok(Math.max(...hits) > 3);
  player.rangedDefence = -40;
  for (let i = 0; i < 50; i++) assert.ok(fight.corrosionHit(player) <= 12, 'never more than 12');
});

test('whirlwinds form on the player every 3 ticks; one landing on another makes it stronger', () => {
  const player = fakePlayer(3174, 8873);
  const { fight, cave } = newFight(player);
  fight.special(player, 'whirlwind');
  assert.equal(player.messages.at(-1), Common.message('whirlwind'));
  fight.tick();
  player.moveTo(loc(3172, 8873));
  ticks(fight, 3);
  player.moveTo(loc(3172, 8873));
  ticks(fight, 3);
  assert.equal(fight.whirlwinds.length, 2);
  assert.equal(fight.whirlwindAt(loc(3172, 8873)).strength, 2);
  assert.equal(cave.placed.find((o) => o.tile.getX() === 3172).id, Common.ids.locs.whirlwind2);
});

test('armed whirlwinds hurt whoever stands in them each tick, then burst, the strongest the widest', () => {
  const player = fakePlayer(3174, 8873);
  const { fight, cave } = newFight(player);
  fight.special(player, 'whirlwind');
  ticks(fight, 1 + 3 * 4);
  assert.equal(fight.whirlwinds.length, 1);
  assert.equal(fight.whirlwinds[0].strength, 5, 'standing still stacks all five');
  ticks(fight, Common.data.whirlwind.armTicks);
  assert.ok(cave.placed.every((o) => o.id === Common.ids.locs.whirlwindActive5));
  fight.tick();
  const [min, max] = Common.data.whirlwind.perTick[4];
  assert.ok(player.damage.at(-1) >= min && player.damage.at(-1) <= max);
  player.moveTo(loc(3188, 8880));
  ticks(fight, Common.data.whirlwind.burstTicks);
  assert.equal(player.messages.at(-1), Common.message('burst'));
  assert.ok(player.damage.at(-1) >= 50, 'strength 5 reaches the whole cave');
  assert.equal(cave.placed.length, 0);
  assert.equal(fight.whirling, null);
});

test('without the tortugan shield its melee goes through Protect from Melee, with a warning', () => {
  const { GryphonCombat } = Combat.methods();
  const player = fakePlayer(3175, 8873);
  const boss = fakeBoss();
  const { fight } = newFight(player, () => 0.9);
  boss.__sgCave = { fight };
  const method = new GryphonCombat();
  const npc = { ...boss, getAsNpc: () => boss, isNpc: () => true };
  method.start(npc, player);
  assert.equal(player.messages.at(-1), Common.message('devastating'));
  assert.equal(method.plan.unshielded, true);
  const roll = { attacker: npc, target: player, combatType: core.CombatType.MELEE, bypassProtectionPrayer: false };
  Combat.hitRoll(roll);
  assert.equal(roll.bypassProtectionPrayer, true, 'the prayer is bypassed, through a real PendingHit');
  const shielded = fakePlayer(3175, 8873, { 1: 31398 });
  const second = { attacker: npc, target: shielded, combatType: core.CombatType.MELEE, bypassProtectionPrayer: false };
  Combat.hitRoll(second);
  assert.equal(second.bypassProtectionPrayer, false, 'with the shield the prayer works as usual');
  const ranged = { attacker: npc, target: player, combatType: core.CombatType.RANGED, bypassProtectionPrayer: false };
  Combat.hitRoll(ranged);
  assert.equal(ranged.bypassProtectionPrayer, false);
});

test('once it is dying its specials stop: no whirlwind or corrosion damage after the kill', () => {
  const player = fakePlayer(3174, 8873, { 4: 1127 });
  const { fight, cave } = newFight(player);
  fight.special(player, 'whirlwind');
  ticks(fight, 4);
  assert.ok(cave.placed.length > 0);
  fight.boss.getHitpoints = () => 0;
  fight.tick();
  assert.equal(fight.stopped, true);
  assert.equal(cave.placed.length, 0);
  const before = player.damage.length;
  ticks(fight, 40);
  assert.equal(player.damage.length, before);
});

test('every fourth attack is a special', () => {
  const { GryphonCombat } = Combat.methods();
  const player = fakePlayer(3175, 8873, { 1: 31398 });
  const boss = fakeBoss();
  const { fight } = newFight(player, () => 0.9);
  boss.__sgCave = { fight };
  const npc = { ...boss, getAsNpc: () => boss };
  const kinds = [];
  for (let i = 0; i < 8; i++) {
    const method = new GryphonCombat();
    method.start(npc, player);
    kinds.push(method.plan ? method.style : 'special');
  }
  assert.deepEqual(kinds.map((k) => k === 'special'), [false, false, false, true, false, false, false, true]);
});

test('the kill: its kill count and a second main-table roll', () => {
  const player = fakePlayer();
  const npc = fakeBoss();
  let respawned = 0;
  npc.__sgCave = { bossDied: () => { respawned += 1; } };
  Kills.bossDied({ npc, killer: player });
  flush();
  assert.equal(respawned, 1);
  assert.equal(player.attributes[Common.KILLS_ATTRIBUTE], 1);
  assert.equal(player.varps[Common.ids.varps.kills], 1);
  assert.equal(player.messages.at(-1), Common.message('killCount', { kills: 1 }));
  events = [];
  const roll = { player, npc, npcId: Common.ids.npcs.boss, drops: [] };
  Kills.secondRoll(roll);
  Kills.secondRoll(roll);
  const extra = events.filter(([name]) => name === 'npc-drops:extra-rolls');
  assert.equal(extra.length, 1);
  assert.equal(extra[0][1].rolls, 1);
});

test('its ranged hit lands with a well-formed projectile at any range (#1862)', (t) => {
  const sent = [];
  t.mock.method(core.Projectile.prototype, 'sendProjectile', function () { sent.push(this); });
  const { GryphonCombat } = Combat.methods();
  for (const x of [3175, 3172, 3166]) {
    const player = fakePlayer(x, 8873, { 1: 31398 });
    const boss = fakeBoss();
    const { fight } = newFight(player, () => 0);
    boss.__sgCave = { fight };
    const npc = { ...boss, getAsNpc: () => boss };
    const method = new GryphonCombat();
    method.start(npc, player);
    assert.equal(method.style, 'ranged');
    const shot = sent.at(-1);
    assert.ok(shot.speed > shot.delay + 1, `from ${x} it is drawn as a flight`);
    assert.equal(method.plan.delay, Math.ceil(shot.speed / 30), `from ${x}`);
  }
  assert.equal(Combat.flightEnd(1), 40);
  assert.equal(Combat.flightEnd(4), 60);
});

test('dropping the elite clue scroll in the cave deletes it (Wiki: Shellbane_gryphon)', () => {
  const clueId = [...core.CacheDefinitions.getObjNames().keys()]
    .find((id) => core.CacheDefinitions.getItem(id)?.name === 'Clue scroll (elite)');
  assert.ok(Number.isInteger(clueId), 'an elite clue scroll id in the cache');
  Cave.attach(new Proxy({}, { get: () => () => {} }));
  const player = fakePlayer();
  const inv = Array.from({ length: 28 }, () => new core.Item(-1));
  inv[3] = new core.Item(clueId, 1);
  player.getInventory = () => ({
    getItems: () => inv,
    deleteAtSlot: (slot, amount) => { inv[slot] = new core.Item(-1); player.deleted = [slot, amount]; },
    refreshItems: () => {},
  });
  const drop = () => {
    const event = { player, itemId: clueId, slot: 3, dropToGround: true, handled: false };
    Cave.onItemDrop(event);
    return event;
  };
  // Outside the cave, or without the gryphon clue step, the scroll is left alone.
  holdsClue = true;
  assert.equal(drop().handled, false, 'outside the cave');
  player.setAttribute(Cave.CAVE_ATTRIBUTE, new Cave.Cave(player));
  holdsClue = false;
  assert.equal(drop().handled, false, 'without the clue step');
  player.deleted = null;
  holdsClue = true;
  const event = drop();
  holdsClue = false;
  assert.equal(event.handled, true, 'in the cave with the clue step, the drop is taken over');
  assert.deepEqual(player.deleted, [3, 1], 'the scroll leaves the inventory instead of the floor');
  Cave.leaveCave(player);
});
