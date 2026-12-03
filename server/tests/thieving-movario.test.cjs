// Run after `yarn build`: node --test tests/thieving-movario.test.cjs
// Pickpocketing Movario in Dorgesh-Kaan (pickpocketing.json `movario`): rsprox 1843 (revision 227) ticks 5109-5111, the
// Wiki's Movario (15360514) and Darve (14862016). Real engine: every plugin loaded, a real Player, Movario and Darve as
// the cache's multinpcs (wgs_movario_vis, varbit 10809, at 1) in the world, the Pickpocket option through
// PluginManager's NPC interaction dispatch, tick by tick. No client ran.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

const PENDANT = 86;
const ATTEMPT = "spam: You attempt to pick the dark wizard's pocket.";
const SUCCESS = "spam: You pick the dark wizard's pocket.";
const ROGUE = { HEAD_SLOT: 5554, BODY_SLOT: 5553, LEG_SLOT: 5555, HANDS_SLOT: 5556, FEET_SLOT: 5557 };
let core;
let id;
let next = 2800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  id = (gameval) => core.CacheDefinitions.getNpcId(gameval);
  // The room's collision: a rock at 2705,5239, the walls around 2705-2709 x 5237-5241.
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2707, 5239);
});
after(() => PM.emitServerShutdown({}));

/** An NPC spawned into the world at (x, y, 3), removed after the test. */
function spawn(t, gameval, x, y) {
  const npc = core.NPC.create(id(gameval), new core.Location(x, y, 3));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().removes(npc));
  return npc;
}

/** A player at (x, y), south of Movario, who sees him and Darve (varbit 10809 at 1); `log` collects what happens, per tick. */
function actor(t, x = 2706, y = 5241) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername('movariopick' + p.getIndex());
  p.setRegistered(true);
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(x, y, 3));
  p.needsPlacement = false;
  p.getPacketSender().sendVarbit(10809, 1);
  const skills = p.getSkillManager();
  skills.setMaxLevels(core.Skill.THIEVING, 50, false);
  skills.setCurrentLevel(core.Skill.THIEVING, 50, false);
  skills.setExperiences(core.Skill.THIEVING, core.SkillManager.getExperienceForLevel(50), false);
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  const f = { p, log: [], clock: 0 };
  const note = (entry) => f.log.push(`${f.clock} ${entry}`);
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendMessage', (text) => { note(text); return sender; });
  t.mock.method(sender, 'sendTypedMessage', (type, text) => { note(`${type === core.ChatType.SPAM ? 'spam' : type}: ${text}`); return sender; });
  const animate = p.performAnimation.bind(p);
  t.mock.method(p, 'performAnimation', (animation) => { note(`anim ${animation.getId()}`); return animate(animation); });
  const sendSound = core.Sounds.sendSound;
  t.mock.method(core.Sounds, 'sendSound', (player, sound) => {
    if (player !== p) return sendSound(player, sound);
    note(sound === core.Sound.THIEVING_PICKPOCKET ? 'sound 2581' : sound === core.Sound.THIEVING_STUNNED ? 'sound 2727' : 'sound other');
  });
  t.mock.method(p.getCombat().getHitQueue(), 'addPendingDamage', (pending) => note(`hit ${pending.map((hit) => hit.getDamage()).join(',')}`));
  t.after(() => {
    core.World.unregisterPlayerPosition(p);
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return f;
}

/** Records what `npc` says and plays into `f.log`, under `name`, and where it stood for each animation into `f.at`. */
function watch(t, f, npc, name) {
  f.at ??= [];
  t.mock.method(npc, 'forceChat', (text) => f.log.push(`${f.clock} ${name}: ${text}`));
  t.mock.method(npc, 'performAnimation', (animation) => {
    f.log.push(`${f.clock} ${name} anim ${animation.getId()}`);
    f.at.push(`${name} ${npc.getLocation().getX()},${npc.getLocation().getY()}`);
  });
}

/**
 * Pickpocket Movario, as `f` and the same tick as each of `thieves`, with Math.random at `random` until the outcome tick
 * and `later` after it, then `ticks` ticks, running each of `npcs` as the world does (their movement and wandering) and
 * noting where they stand at the end of each tick in `f.tiles`, and whether they move on their own in `f.scripted`;
 * `onTick` runs at the start of each tick. Returns `f`'s Thieving xp gained.
 */
function pickpocket(t, f, movario, random, { ticks = 3, npcs = [], later = random, thieves = [], onTick } = {}) {
  const roll = t.mock.method(Math, 'random', () => (f.clock >= 2 ? later : random));
  const xp = f.p.getSkillManager().getExperience(core.Skill.THIEVING);
  f.tiles = [];
  f.scripted = [];
  f.clock = 0;
  for (const thief of [f, ...thieves]) {
    thief.clock = 0;
    attempt(thief, movario);
  }
  for (f.clock = 1; f.clock <= ticks; f.clock++) {
    for (const thief of thieves) thief.clock = f.clock;
    onTick?.(f.clock);
    core.World.processCycle++;
    core.TaskManager.process();
    for (const npc of npcs) npc.process();
    f.tiles.push(npcs.map((npc) => `${npc.getLocation().getX()},${npc.getLocation().getY()}`).join(' '));
    f.scripted.push(npcs.map((npc) => npc.isScriptedMovement()).join(' '));
  }
  roll.mock.restore();
  return f.p.getSkillManager().getExperience(core.Skill.THIEVING) - xp;
}

/** `thief` clicks Movario's Pickpocket option. */
function attempt(thief, movario) {
  const definition = movario.getCurrentDefinition(thief.p);
  assert.equal(definition.getName(), 'Movario');
  PM.emitNpcInteraction({ player: thief.p, npc: movario, definition, npcId: movario.getContentId(thief.p), clickType: definition.getActions().indexOf('Pickpocket') + 1, handled: false });
}

/** Collects the custom events named in `names` for `player` into the returned list, until the test ends. */
function listen(t, player, names) {
  const seen = [];
  const api = PM.createApi('MovarioEventsTest');
  for (const name of names) api.onCustomEvent(name, (event) => { if (event.player === player) seen.push(name); });
  t.after(() => {
    for (const name of names) PM.customEventHooks.set(name, PM.customEventHooks.get(name).filter((hook) => hook.pluginName !== 'MovarioEventsTest'));
  });
  return seen;
}

const STRUCK = (f, darve, tick) => [
  `${tick} darve anim ${darve.getAttackAnim()}`,
  `${tick} anim ${f.p.getBlockAnim()}`,
  `${tick} sound 2727`,
  `${tick + 1} spam: You've been stunned!`,
  `${tick + 1} hit 1`,
];
const FAILED = [`0 ${ATTEMPT}`, "1 spam: You fail to pick the dark wizard's pocket."];

// rsprox 1843 (revision 227) ticks 5110-5111: on arrival "You attempt to pick the dark wizard's pocket.", a tick later
// "You pick the dark wizard's pocket.", seq 881, the pendant of Lucien and sound 2581, no Thieving xp (spam lines).
// Wiki (Movario): level 42, 0 XP, the pendant always. Ours: no loot tracker entry, as the Digsite student's captured
// pickpocket (rsprox 3228) sends none.
test('a success, as captured: the lines, seq 881, the pendant and sound 2581, no xp, no loot tracker entry', (t) => {
  const movario = spawn(t, 'dorgesh_dark_wizard', 2706, 5240);
  spawn(t, 'dorgesh_khazard_bodyguard', 2707, 5239);
  const f = actor(t);
  const tracked = [];
  PM.createApi('MovarioTrackerTest').onCustomEvent('loot-tracker:add-npc', (request) => { if (request.player === f.p) tracked.push(request.items); });
  t.after(() => {
    const hooks = PM.customEventHooks.get('loot-tracker:add-npc');
    if (hooks) PM.customEventHooks.set('loot-tracker:add-npc', hooks.filter((hook) => hook.pluginName !== 'MovarioTrackerTest'));
  });
  const xp = pickpocket(t, f, movario, 0.01);
  assert.deepEqual(f.log, [`0 ${ATTEMPT}`, '1 anim 881', `1 ${SUCCESS}`, '1 sound 2581']);
  assert.equal(f.p.getInventory().getAmount(PENDANT), 1);
  assert.equal(xp, 0);
  assert.deepEqual(tracked, [], 'no loot tracker entry');
});

// A 2020 video of the elite Lumbridge & Draynor diary task (youtube.com/watch?v=xpN9W7UF-VY, 2:26): with the pendant just
// picked carried, "You attempt to pick the dark wizard's pocket." and then "The dark wizard's pockets are empty.", in
// separate frames 0.23 s apart (the success's two lines, a tick apart in rsprox 1843, were 0.33 s apart), as the player
// crouches as in the success. Wiki: a pendant in the bank or inventory (Lumbridge & Draynor Diary, oldid 314213, 2015) or
// worn ("in your possession", Movario, oldid 1365943) counts; the refusal replaces a success, and a failure still fails
// ("you can still successfully check the contents of his pockets", Movario, oldid 1365943). Ours: no sound, as the
// Digsite student's captured refusal has none; the line is spam, as the attempt line is; a full inventory still refuses,
// as nothing is added to the inventory. The refusal sends no success and ends the attempt, as the student's does.
test("with a pendant owned: the attempt line, then the dark wizard's pockets are empty, or a failure", (t) => {
  const movario = spawn(t, 'dorgesh_dark_wizard', 2706, 5240);
  const darve = spawn(t, 'dorgesh_khazard_bodyguard', 2707, 5241);
  const owners = [
    ['carried', (p) => p.getInventory().add(new core.Item(PENDANT, 1))],
    ['worn', (p) => p.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(PENDANT, 1))],
    ['banked', (p) => p.getBank(0).add(new core.Item(PENDANT, 1))],
    ['carried, inventory full', (p) => { p.getInventory().setItem(0, new core.Item(PENDANT, 1)); for (let slot = 1; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(1511, 1)); }],
  ];
  for (const [where, own] of owners) {
    const f = actor(t);
    own(f.p);
    watch(t, f, darve, 'darve');
    const events = listen(t, f.p, ['thieving:success', 'thieving:done']);
    f.p.setMobileInteraction(movario);
    assert.equal(pickpocket(t, f, movario, 0.01), 0);
    assert.deepEqual(f.log, [`0 ${ATTEMPT}`, '1 anim 881', "1 spam: The dark wizard's pockets are empty."], `${where}, a success`);
    assert.deepEqual(events, [], `${where}: no success, and no repeat`);
    assert.notEqual(f.p.getInteractingMobile(), movario, `${where}: no longer tracking Movario`);
    f.log.length = 0;
    assert.equal(pickpocket(t, f, movario, 0.99), 0);
    assert.deepEqual(f.log, [...FAILED, ...STRUCK(f, darve, 2)], `${where}, a failure`);
    assert.equal(f.p.getInventory().getAmount(PENDANT), where.startsWith('carried') ? 1 : 0, where);
  }
});

// Ours: the rogue outfit never doubles the pendant, as a second one isn't meant to be had (Movario refuses while one is
// owned) and the Wiki notes that some items are unaffected (Rogue equipment, oldid 15361540).
test('the rogue outfit never doubles the pendant', (t) => {
  const movario = spawn(t, 'dorgesh_dark_wizard', 2706, 5240);
  spawn(t, 'dorgesh_khazard_bodyguard', 2707, 5241);
  const f = actor(t);
  for (const [slot, item] of Object.entries(ROGUE)) f.p.getEquipment().setItem(core.Equipment[slot], new core.Item(item, 1));
  pickpocket(t, f, movario, 0.01);
  assert.equal(f.p.getInventory().getAmount(PENDANT), 1);
});

// Wiki (Darve): Darve hits the player on a failure; RS Wiki (Darve, oldid 396078, 2008), which the OSRS page was copied
// from: "hits you for 1 damage". Ours: no line, as no source gives Darve or Movario one; Darve's attack animation (the
// server's 422: the cache gives him none).
// He keeps his tile as he strikes, although the walk he was on goes on past the player.
test('a failure with Darve next to the player: he strikes a tick later, says nothing, and the player is stunned for 1', (t) => {
  const movario = spawn(t, 'dorgesh_dark_wizard', 2706, 5240);
  const darve = spawn(t, 'dorgesh_khazard_bodyguard', 2708, 5241);
  const f = actor(t);
  watch(t, f, movario, 'movario');
  watch(t, f, darve, 'darve');
  darve.getMovementQueue().addSteps(new core.Location(2707, 5241, 3));
  darve.getMovementQueue().addSteps(new core.Location(2707, 5240, 3));
  assert.equal(pickpocket(t, f, movario, 0.99, { npcs: [darve] }), 0);
  assert.deepEqual(f.log, [...FAILED, ...STRUCK(f, darve, 2)]);
  assert.deepEqual(f.tiles.slice(0, 2), ['2707,5241', '2707,5241'], 'next to the player from the failure, and still after the strike');
  assert.equal(f.p.getInventory().getAmount(PENDANT), 0);
});

// Ours, as a stall guard catches a thief (rsprox 1554 tick 1128, 1098 tick 14190: the guard walks a tile a tick from the
// next tick and strikes on the tick it arrives, stepping as the engine's NPC pursuit does): Darve 3 tiles off, a step into
// a wander walk as the player fails, walks up, diagonally first, and strikes as he arrives, without wandering, although he
// has the spawns' wander radius (5), his region is active and the wander roll (Math.random below 0.26) comes up every tick.
test('a failure with Darve a few tiles off: he walks a tile a tick and strikes as he arrives', (t) => {
  const movario = spawn(t, 'dorgesh_dark_wizard', 2706, 5240);
  const darve = spawn(t, 'dorgesh_khazard_bodyguard', 2709, 5240);
  darve.getMovementCoordinator().setRadius(5);
  t.mock.method(core.World, 'isLocationActive', () => true);
  const f = actor(t);
  watch(t, f, movario, 'movario');
  watch(t, f, darve, 'darve');
  darve.getMovementQueue().addSteps(new core.Location(2709, 5236, 3));
  pickpocket(t, f, movario, 0.99, { ticks: 6, npcs: [darve], later: 0.01 });
  assert.deepEqual(f.log, [...FAILED, ...STRUCK(f, darve, 3)]);
  // The strike plays on the tick of the last step, so he stands a tile short until the movement phase moves him.
  assert.deepEqual(f.at, ['darve 2708,5240'], 'he struck as he stepped next to the player');
  assert.deepEqual(f.tiles.slice(0, 3), ['2709,5239', '2708,5240', '2707,5241'], 'his wander step, a diagonal step, then next to the player');
  assert.equal(darve.isScriptedMovement(), false, 'wanders again once he has struck');
});

// Ours, as a stall guard catches one thief at a time: a second thief failing the same tick, or while Darve walks up to
// the first, isn't struck, and Darve wanders again once he has struck the first.
test('two thieves failing at once: Darve strikes the first, nobody strikes the second', (t) => {
  for (const [when, failed] of [['the same tick', FAILED], ['while Darve walks', [`2 ${ATTEMPT}`, "2 spam: You fail to pick the dark wizard's pocket."]]]) {
    const movario = spawn(t, 'dorgesh_dark_wizard', 2706, 5240);
    const darve = spawn(t, 'dorgesh_khazard_bodyguard', 2709, 5241);
    const f = actor(t);
    const second = actor(t, 2707, 5240);
    watch(t, f, darve, 'darve');
    const together = when === 'the same tick';
    const late = (tick) => { second.clock = tick; if (!together && tick === 2) attempt(second, movario); };
    pickpocket(t, f, movario, 0.99, { ticks: 6, npcs: [darve], thieves: together ? [second] : [], onTick: late });
    assert.deepEqual(f.log, [...FAILED, ...STRUCK(f, darve, 3)], when);
    assert.deepEqual(second.log, failed, when);
    assert.equal(darve.isScriptedMovement(), false, `${when}: wanders again once he has struck`);
    core.World.getNpcs().removes(movario);
    core.World.getNpcs().removes(darve);
  }
});

// Ours, as a stall guard catches a thief up to 5 tiles off (rsprox 1554 tick 1128, 1098 tick 14190): Darve exactly 5
// tiles north of the player walks up and strikes.
test('a failure with Darve 5 tiles off: he walks up and strikes', (t) => {
  const movario = spawn(t, 'dorgesh_dark_wizard', 2706, 5236);
  const darve = spawn(t, 'dorgesh_khazard_bodyguard', 2707, 5241);
  const f = actor(t, 2707, 5236);
  watch(t, f, darve, 'darve');
  pickpocket(t, f, movario, 0.99, { ticks: 7, npcs: [darve] });
  assert.deepEqual(f.log, [...FAILED, ...STRUCK(f, darve, 5)]);
  assert.equal(f.tiles[4], '2707,5237', 'next to the player');
});

/** Movario and, behind him, Darve, with the spawns' wander radius (5) and his region active. */
function blocked(t) {
  const movario = spawn(t, 'dorgesh_dark_wizard', 2706, 5240);
  movario.getMovementCoordinator().setRadius(0);
  const darve = spawn(t, 'dorgesh_khazard_bodyguard', 2707, 5239);
  darve.getMovementCoordinator().setRadius(5);
  t.mock.method(core.World, 'isLocationActive', () => true);
  const f = actor(t);
  watch(t, f, movario, 'movario');
  watch(t, f, darve, 'darve');
  return { movario, darve, f };
}

// rsprox 1104 tick 10620, 1102 tick 17789: a guard whose diagonal is blocked steps along x, then holds where it is blocked
// (in 1104, about 95 ticks), and strikes only if it arrives. Ours: Darve holds while the player stays in the reach and
// sight a catch starts from.
test('a failure with Darve blocked by Movario: he waits, and strikes once Movario steps aside', (t) => {
  const { movario, darve, f } = blocked(t);
  const aside = (tick) => { if (tick === 100) movario.getMovementQueue().walkStep(1, 0); };
  pickpocket(t, f, movario, 0.99, { ticks: 102, npcs: [movario, darve], later: 0.01, onTick: aside });
  assert.deepEqual(f.log, [...FAILED, ...STRUCK(f, darve, 101)]);
  assert.equal(f.tiles[1], '2706,5240 2706,5239', 'an x step, the diagonal being behind Movario');
  assert.ok(f.scripted.slice(0, 100).every((both) => both === 'false true'), 'held while blocked');
  assert.equal(f.tiles[100], '2707,5240 2706,5240', 'next to the player once Movario stepped aside');
});

// rsprox 1104 tick 10620, 1102 tick 17789: a blocked guard holds where it is blocked, so Darve stops a walk he was on.
test('a failure with Darve blocked by Movario: he holds where he is blocked, though he was on a walk', (t) => {
  const { movario, darve, f } = blocked(t);
  darve.getMovementQueue().addSteps(new core.Location(2706, 5239, 3));
  darve.getMovementQueue().addSteps(new core.Location(2706, 5235, 3));
  pickpocket(t, f, movario, 0.99, { ticks: 5, npcs: [darve] });
  assert.deepEqual(f.log, FAILED);
  assert.deepEqual(f.tiles, Array(5).fill('2706,5239'), 'a step of his walk on the failure tick, then held behind Movario');
});

// Ours: once the player is out of the reach or sight a catch starts from, Darve gives up, and nobody strikes.
test('a failure with Darve blocked by Movario: he gives up once the player leaves his reach or sight, and nobody strikes', (t) => {
  // Darve, held at 2706,5239, can see 2700,5239, 6 tiles off; the hidden tile is within 5 tiles but out of his sight.
  const held = new core.Location(2706, 5239, 3);
  let hidden = null;
  for (let x = 2701; x <= 2711 && !hidden; x++) {
    for (let y = 5234; y <= 5244 && !hidden; y++) {
      const tile = new core.Location(x, y, 3);
      if (!core.RegionManager.canProjectileAttackBounds(held, tile, 1, 1, 1, 1, null)) hidden = [x, y];
    }
  }
  assert.ok(hidden, 'a tile within 5 that Darve cannot see');
  assert.ok(core.RegionManager.canProjectileAttackBounds(held, new core.Location(2700, 5239, 3), 1, 1, 1, 1, null), 'out of reach, in sight');
  for (const [where, x, y, z = 3] of [['out of reach', 2700, 5239], ['out of sight', ...hidden], ['another floor', 2706, 5241, 2]]) {
    const { movario, darve, f } = blocked(t);
    const away = (tick) => { if (tick === 6) f.p.setLocation(new core.Location(x, y, z)); };
    pickpocket(t, f, movario, 0.99, { ticks: 10, npcs: [darve], later: 0.01, onTick: away });
    assert.deepEqual(f.log, FAILED, where);
    assert.equal(f.tiles[4], '2706,5239', `${where}: held behind Movario`);
    assert.deepEqual(f.scripted.slice(0, 6), [...Array(5).fill('true'), 'false'], `${where}: held until the player left on tick 6`);
    assert.equal(darve.isScriptedMovement(), false, `${where}: wanders again once he gives up`);
    core.World.getNpcs().removes(movario);
    core.World.getNpcs().removes(darve);
  }
});

// Ours: a new failure takes over a Darve whose every step towards the last thief is blocked, so a thief he can't reach
// doesn't shield the others.
test('a failure while Darve is blocked on his way to another thief: he takes over and strikes the new one', (t) => {
  const { movario, darve, f } = blocked(t);
  const second = actor(t, 2707, 5240);
  watch(t, second, darve, 'darve');
  const late = (tick) => { second.clock = tick; if (tick === 4) attempt(second, movario); };
  pickpocket(t, f, movario, 0.99, { ticks: 10, npcs: [darve], onTick: late });
  assert.deepEqual(f.log, FAILED, 'the first thief, behind Movario, is never struck');
  assert.deepEqual(second.log, [`4 ${ATTEMPT}`, "4 spam: You fail to pick the dark wizard's pocket.", ...STRUCK(second, darve, 5)]);
  assert.deepEqual(f.tiles.slice(3), ['2706,5239', ...Array(6).fill('2707,5239')], 'held behind Movario, then next to the second thief, and stays');
  assert.deepEqual(f.scripted.slice(4, 6), ['true', 'false'], 'released the tick after the strike');
});

// Ours, as no stall guard catches a thief it can't see or is more than 5 tiles from (rsprox 1554, 1098; Wiki: Thieving,
// stalls): with Darve out of reach, nobody strikes, and Movario doesn't either.
test('a failure with no Darve in reach or in sight: nobody strikes', (t) => {
  const reach = (player, npc) => Math.max(Math.abs(player.getX() - npc.getX()), Math.abs(player.getY() - npc.getY()));
  const player = new core.Location(2706, 5241, 3);
  let hidden = null;
  for (let x = 2701; x <= 2711 && !hidden; x++) {
    for (let y = 5236; y <= 5246 && !hidden; y++) {
      const tile = new core.Location(x, y, 3);
      if (reach(player, tile) <= 5 && !core.RegionManager.canProjectileAttackBounds(tile, player, 1, 1, 1, 1, null)) hidden = [x, y];
    }
  }
  assert.ok(hidden, 'a tile within 5 that cannot see the player');
  for (const [where, x, y] of [['6 tiles off', 2706, 5235], ['out of sight', ...hidden]]) {
    const movario = spawn(t, 'dorgesh_dark_wizard', 2706, 5240);
    const darve = spawn(t, 'dorgesh_khazard_bodyguard', x, y);
    const f = actor(t);
    watch(t, f, movario, 'movario');
    watch(t, f, darve, 'darve');
    pickpocket(t, f, movario, 0.99, { ticks: 4 });
    assert.deepEqual(f.log, FAILED, where);
    assert.equal(darve.isScriptedMovement(), false, `${where}: he never starts walking`);
    core.World.getNpcs().removes(movario);
    core.World.getNpcs().removes(darve);
  }
});
