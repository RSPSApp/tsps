// Run after `yarn build`: node --test tests/ham-storeroom.test.cjs
// The H.A.M. storerooms below the H.A.M. Hideout (Death to the Dorgeshuun): the storeroom guards' pickpocket
// (pickpocketing.json `ham_storeroom_guard`), their attacks, the hidden trapdoor and its varbit, the ladder, the cracks,
// the lock-pick doors (LockedDoors.Thieving.js), the small chests (KeyChests) and the snipe's own copy of the
// storerooms. Wiki: Guard (H.A.M. Storerooms) 15200083, H.A.M. Storerooms 15302533, Door (H.A.M. Storerooms) 15302582,
// Small chest 15302520, the four H.A.M. keys, Transcript:Death to the Dorgeshuun 15399471; the lines, timings and
// patrols of three YouTube videos (2021 HTsAXRUkAhU, 2023 m8FpSbzquxo, 2026 DV69LjVXl60). Real engine: every plugin
// loaded, the cache map of the storerooms and the hideout, real Players, the storeroom guards spawned on their
// npc-spawns.json tiles, object clicks through ObjectActionPacketListener, tick by tick. No client ran.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, beforeEach, afterEach, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
const { UseItemPacketListener } = require('../dist/net/packet/impl/UseItemPacketListener');
const { AreaManager } = require('../dist/game/model/areas/AreaManager');
const Pickpocket = require('../plugins/skills/thieving/Pickpocket.Thieving');
const LockedDoors = require('../plugins/skills/thieving/LockedDoors.Thieving')._test;
const Storeroom = require('../plugins/quests/deathtothedorgeshuun/Storeroom.DeathToTheDorgeshuun')._test;

const STAGE_KEY = 'quest.death_to_the_dorgeshuun.stage';
const BITS_KEY = 'quest.death_to_the_dorgeshuun.bits';
const GUARDS_KEY = 'quest.death_to_the_dorgeshuun.guards';
/** The guards attribute's bitmask marker: bit i below it is quest guard 4516 + i shot. */
const GUARDS_BITMASK = 1 << 5;
const BIT_TRAPDOOR = 1 << 7;
const HAM_TRAPDOOR_VARBIT = 2270;
/** The storeroom guards' npc-spawns.json tiles, by id. */
const SPAWNS = { 4522: [2566, 5189], 4523: [2566, 5201], 4524: [2567, 5195], 4525: [2577, 5201], 4526: [2567, 5202] };
const KEYS = { steel: 8866, bronze: 8867, silver: 8868, iron: 8869 };
/** Each small chest's loc, tile, key (Wiki: Small chest) and a tile beside it. */
const CHESTS = [
  { loc: 15722, at: [2573, 5193], metal: 'steel', from: [2573, 5192] },
  { loc: 15723, at: [2570, 5192], metal: 'bronze', from: [2569, 5192] },
  { loc: 15724, at: [2569, 5199], metal: 'silver', from: [2568, 5199] },
  { loc: 15726, at: [2573, 5198], metal: 'iron', from: [2572, 5198] },
];
const OPEN_CHEST = 15725;
let core;
let next = 3100;
const players = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2570, 5195);
  core.RegionManager.loadMapFiles(3166, 9622);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const at = (x, y) => new core.Location(x, y, 0);
const where = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];

/**
 * A storeroom guard on its spawn tile, as the world spawns it; removed after the test. `tick()` leaves it where it
 * stands: only a `patroller` takes its turns (and so patrols).
 */
function guard(t, id) {
  const [x, y] = SPAWNS[id];
  const npc = core.NPC.create(id, at(x, y));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => { npc.getCombat().reset(); core.World.getNpcs().removes(npc); });
  return npc;
}

/** NPCs that take their turn in `tick()`, as the world processes them: movement, combat and the storerooms' patrols. */
const walkers = [];

/** A storeroom guard on its spawn tile that takes its turns: it patrols. */
function patroller(t, id, npc = guard(t, id)) {
  walkers.push(npc);
  t.after(() => walkers.includes(npc) && walkers.splice(walkers.indexOf(npc), 1));
  return npc;
}

/**
 * A player at (x, y) at the quest's internal `stage`; `f.log` collects what they are told and shown, by tick. A
 * `combat` player takes hits and fights back in `tick()` (with 99 Hitpoints); any other's hits are only noted.
 */
function actor(t, x, y, { stage = 14, bits = 0, thieving = 99, agility = 99, combat = false } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername('hamstore' + p.getIndex());
  p.setRegistered(true);
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(at(x, y));
  p.needsPlacement = false;
  p.setAttribute(STAGE_KEY, stage);
  p.setAttribute(BITS_KEY, bits);
  const skills = p.getSkillManager();
  const levels = [[core.Skill.THIEVING, thieving], [core.Skill.AGILITY, agility]];
  if (combat) levels.push([core.Skill.HITPOINTS, 99]);
  for (const [skill, level] of levels) {
    skills.setMaxLevels(skill, level, false);
    skills.setCurrentLevel(skill, level, false);
    skills.setExperiences(skill, core.SkillManager.getExperienceForLevel(level), false);
  }
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  const f = { p, log: [], clock: 0, combat };
  const note = (entry) => f.log.push(`${f.clock} ${entry}`);
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendMessage', (text) => { note(text); return sender; });
  t.mock.method(sender, 'sendTypedMessage', (type, text) => {
    note(`${type === core.ChatType.SPAM ? 'spam' : type === core.ChatType.MESBOX ? 'mesbox' : type}: ${text}`);
    return sender;
  });
  const sendSound = sender.sendSound.bind(sender);
  t.mock.method(sender, 'sendSound', (id, loops, delay) => { note(`sound ${id}`); return sendSound(id, loops, delay); });
  const animate = p.performAnimation.bind(p);
  t.mock.method(p, 'performAnimation', (animation) => { note(`anim ${animation.getId()}`); return animate(animation); });
  if (!combat) t.mock.method(p.getCombat().getHitQueue(), 'addPendingDamage', (pending) => note(`hit ${pending.map((hit) => hit.getDamage()).join(',')}`));
  players.push(f);
  t.after(() => {
    p.getArea()?.leave?.(p, true);
    core.World.unregisterPlayerPosition(p);
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
    players.splice(players.indexOf(f), 1);
  });
  return f;
}

/**
 * The plugins' "area ... failed" lines: an area hook that throws (the storerooms' patrol, or its `postLeave`) is only
 * logged. Each test starts with none and fails on any left at its end, so one cannot fail a later test.
 */
const areaFailures = [];
const consoleError = console.error;
console.error = (...args) => {
  if (/^\[plugins\] area \w+ failed/.test(String(args[0]))) areaFailures.push(args.map(String).join(' '));
  consoleError(...args);
};
beforeEach(() => { areaFailures.length = 0; });
afterEach(() => { if (areaFailures.length) throw new Error(areaFailures.splice(0).join('\n')); });

/**
 * One world tick: the tasks, the walkers, then each test player's hits and combat (a `combat` player's), movement,
 * walk-to and area, then the walkers' end-of-tick reset. A tick on which an area hook throws fails the test.
 */
function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    for (const f of players) f.clock++;
    core.TaskManager.process();
    for (const npc of [...walkers]) npc.process();
    for (const { p, combat } of players) {
      // The world's update cycle places a moved player; nothing else here does.
      p.setNeedsPlacement(false);
      if (combat) p.getCombat().getHitQueue().process(core.World.getProcessCycle());
      const fights = combat && p.getCombat().hasPendingWork();
      if (fights) p.getCombat().preMovementProcess();
      p.getMovementQueue().process();
      if (fights) p.getCombat().postMovementProcess();
      core.TaskManager.processWalkTo(p.getIndex());
      AreaManager.process(p);
    }
    // As the world's reset_npcs: without it an NPC moved by moveTo keeps needsPlacement and never walks again.
    for (const npc of walkers) npc.resetUpdating();
    if (areaFailures.length) throw new Error(areaFailures.splice(0).join('\n'));
  }
}

/** `f` clicks option `clickType` (1-based) of the loc `id` at (x, y). */
function click(f, id, x, y, clickType) {
  new ObjectActionPacketListener().executeAction(f.p, id, x, y, clickType);
}

/** `f` clicks `option` on `npc` (the cache's option, through the plugins' NPC interaction dispatch). */
function npcOption(f, npc, option) {
  const definition = npc.getCurrentDefinition(f.p);
  const event = { player: f.p, npc, definition, npcId: npc.getContentId(f.p), clickType: definition.getActions().indexOf(option) + 1, handled: false };
  return PM.emitNpcInteraction(event);
}

const lines = (f) => f.log.map((entry) => entry.replace(/^\d+ /, ''));
const xp = (f) => f.p.getSkillManager().getExperience(core.Skill.THIEVING);
/** The ids of the quest guards in `f`'s copy of the storerooms. */
const questGuards = (f) => core.World.getNpcsNear(f.p.getLocation(), 40, f.p.getPrivateArea())
  .filter((npc) => npc.getId() >= 4516 && npc.getId() <= 4520).map((npc) => npc.getId()).sort();

test('the storeroom guards are their own pickpocket target; the generic guard keeps every other Guard', () => {
  for (const id of Object.keys(SPAWNS)) assert.equal(Pickpocket.targetFor('Guard', Number(id)).key, 'ham_storeroom_guard', id);
  assert.equal(Pickpocket.targetFor('Guard', core.NpcIdentifiers.GUARD).key, 'guard');
  // The four keys' recorded lines end in "!" (YouTube 2021, 2023); the rest keep theirs.
  const steal = Object.fromEntries(Pickpocket.targetFor('Guard', 4522).table.map((entry) => [entry.id, entry.steal]));
  assert.deepEqual([KEYS.bronze, KEYS.iron, KEYS.silver, KEYS.steel].map((id) => steal[id]),
    ['You steal a bronze key!', 'You steal an iron key!', 'You steal a silver key!', 'You steal a steel key!']);
  assert.equal(steal[core.ItemIdentifiers.BRONZE_PICKAXE], 'You steal a bronze pickaxe.');
  // The key lines alone are game messages (YouTube, 2023, 1:44, the Game filter on "Filtered"); the rest stay spam.
  const table = Pickpocket.targetFor('Guard', 4522).table;
  assert.deepEqual(table.filter((entry) => entry.channel).map((entry) => [entry.id, entry.channel]),
    [[KEYS.bronze, 'game'], [KEYS.iron, 'game'], [KEYS.silver, 'game'], [KEYS.steel, 'game']]);
  // Coal: the guard's recorded line (YouTube, 2021, 10:21), the H.A.M. member's for the same item.
  assert.equal(steal[core.ItemIdentifiers.COAL], 'You steal some coal.');
  const member = Pickpocket.targetFor('H.A.M. Member', 2540).table.find((entry) => entry.id === core.ItemIdentifiers.COAL);
  assert.equal(member.steal, 'You steal some coal.');
  assert.equal(member.channel, undefined);
  for (const id of [4516, 4517, 4518, 4519, 4520]) {
    assert.deepEqual(core.NpcDefinition.forId(id).getActions().filter(Boolean), ['Talk-to'], `quest guard ${id} has no Pickpocket`);
  }
});

test('pickpocketing a storeroom guard: refused before the snipe is done (stage 5), then a key with the guard lines', (t) => {
  const npc = guard(t, 4522);
  const early = actor(t, 2566, 5190, { stage: 5, bits: BIT_TRAPDOOR });
  const before5 = xp(early);
  assert.equal(npcOption(early, npc, 'Pickpocket'), false, 'unanswered at stage 5');
  tick(2);
  assert.deepEqual(lines(early), []);
  assert.equal(xp(early), before5);

  const f = actor(t, 2566, 5190, { stage: 6 });
  const gained = [];
  const skills = f.p.getSkillManager();
  const add = skills.addExperiences.bind(skills);
  t.mock.method(skills, 'addExperiences', (skill, amount) => { gained.push([skill, amount]); return add(skill, amount); });
  // Success, no clue (6/500), then the table's first 50/494: a bronze key.
  const random = t.mock.method(Math, 'random', () => 0.05);
  f.clock = 0;
  assert.equal(npcOption(f, npc, 'Pickpocket'), true);
  tick(1);
  random.mock.restore();
  // The recorded lines (YouTube 2021 and 2026; the key lines 2023, a game message with the Game filter on "Filtered" at
  // 1:44).
  assert.deepEqual(lines(f).filter((line) => !line.startsWith('sound') && !line.startsWith('anim')), [
    "spam: You attempt to pick the HAM guard's pocket.",
    "spam: You pick the HAM guard's pocket.",
    'You steal a bronze key!',
  ]);
  assert.equal(f.p.getInventory().getAmount(KEYS.bronze), 1);
  assert.deepEqual(gained, [[core.Skill.THIEVING, 22.2]]);
  // Any other loot keeps its spam line: 0.85 is a success, no clue, then thread (the table's 417th to 425th of 494).
  tick(2);
  f.log.length = 0;
  const thread = t.mock.method(Math, 'random', () => 0.85);
  assert.equal(npcOption(f, npc, 'Pickpocket'), true);
  tick(1);
  thread.mock.restore();
  assert.deepEqual(lines(f).filter((line) => !line.startsWith('sound') && !line.startsWith('anim')), [
    "spam: You attempt to pick the HAM guard's pocket.",
    "spam: You pick the HAM guard's pocket.",
    'spam: You steal some thread.',
  ]);

  const low = actor(t, 2566, 5190, { stage: 14, thieving: 19 });
  npcOption(low, npc, 'Pickpocket');
  assert.deepEqual(lines(low), ["mesbox: You need level 20 thieving to pick the HAM guard's pocket."]);
});

/** The chathead line `f` is shown, as [NPC id, text], or null. */
const chathead = (f) => {
  const current = f.p.getDialogueManager().getCurrent();
  return current?.getNpcId ? [current.getNpcId(), current.getText()] : null;
};

test('a guard who sees a player try a door warns and attacks; one in its death answers neither a door try nor a Talk-to', (t) => {
  // 4522 at 2566,5189 sees the west corridor side of the door at 2567,5192.
  const watcher = guard(t, 4522);
  const f = actor(t, 2566, 5192);
  click(f, 15759, 2567, 5192, 1);
  tick(2);
  assert.ok(lines(f).includes('The door is locked.'), lines(f).join(' | '));
  assert.equal(watcher.getCombat().getTarget(), f.p, 'Open in sight: attacked');
  // YouTube, 2021, 1:54: the guard's chathead.
  assert.deepEqual(chathead(f), [4522, 'Hey! Get away from that door!']);
  f.p.getDialogueManager().reset();
  // Talk-to from the player he fights: no chat, and he fights on (Ours).
  assert.equal(npcOption(f, watcher, 'Talk-to'), true);
  assert.equal(f.p.getDialogueManager().isActive(), false, 'no chat mid-fight');
  assert.equal(watcher.getCombat().getTarget(), f.p, 'still fighting the talker');
  watcher.getCombat().reset();

  const picker = actor(t, 2566, 5192);
  LockedDoors.setRandom(() => 0.9999);
  click(picker, 15759, 2567, 5192, 4);
  tick(1);
  assert.equal(watcher.getCombat().getTarget(), picker.p, 'Pick-lock in sight: attacked on the click');
  assert.deepEqual(chathead(picker), [4522, 'Hey! Get away from that door!']);
  tick(5);
  LockedDoors.setRandom(null);
  assert.ok(lines(picker).includes('You fail to pick the lock.'), lines(picker).join(' | '));
  watcher.getCombat().reset();

  // A guard in its death (0 hitpoints) answers nothing.
  watcher.setHitpoints(0);
  const late = actor(t, 2566, 5192);
  click(late, 15759, 2567, 5192, 1);
  tick(2);
  assert.ok(lines(late).includes('The door is locked.'));
  assert.equal(watcher.getCombat().getTarget() ?? null, null, 'a dying guard: no attack');
  assert.equal(chathead(late), null, 'a dying guard: no warning');
  // Nor a Talk-to without the robes (Ours): nothing said and no attack.
  assert.equal(npcOption(late, watcher, 'Talk-to'), true, 'handled');
  assert.equal(late.p.getDialogueManager().isActive(), false, 'a dying guard: no chat');
  assert.equal(watcher.getCombat().getTarget() ?? null, null, 'a dying guard: no attack on a Talk-to');
});

test('the nearest guard that sees the try attacks and holds the fight near its spawn; one already fighting keeps to it, and the next one lets go past the leash', (t) => {
  // Both see the west corridor side of 2567,5192 from their spawn tiles: 4522 three tiles away, 4523 nine.
  const far = patroller(t, 4523);
  const near = patroller(t, 4522);
  const f = actor(t, 2566, 5192);
  click(f, 15759, 2567, 5192, 1);
  tick(2);
  assert.equal(near.getCombat().getTarget(), f.p, 'the nearer guard');
  assert.deepEqual(chathead(f), [4522, 'Hey! Get away from that door!'], 'the nearer guard warns');
  assert.equal(far.getCombat().getTarget() ?? null, null);
  // 4523 walks south from its spawn meanwhile: on 2566,5200, eight tiles off the player and still in sight.
  assert.deepEqual(where(far), [2566, 5200]);
  const second = actor(t, 2566, 5192);
  click(second, 15759, 2567, 5192, 1);
  tick(1);
  assert.deepEqual(chathead(second), [4523, 'Hey! Get away from that door!'], 'the next one that sees warns');
  assert.equal(far.getCombat().getTarget(), second.p, 'and attacks');
  // The player stands nine tiles from 4523's spawn, past the engine's leash (eight): it lets go a tick later and
  // walks home, while 4522, three tiles from its own, holds its fight.
  const home = walk(far, 4);
  assert.equal(far.getCombat().getTarget() ?? null, null, `then lets go: ${home.join(' ')}`);
  assert.ok(home.includes('2566,5201'), `and walks home: ${home.join(' ')}`);
  tick(4);
  assert.equal(near.getCombat().getTarget(), f.p, 'near its spawn: still fighting ten ticks on');
});

test('at the south-east room\'s east door a guard warns, targets the player a tick, lets go and walks home: the pick goes through', (t) => {
  // 4525 walks south from its spawn (2577,5201): on 2577,5193, beside the corridor tile 2577,5192, after eight steps.
  const npc = patroller(t, 4525);
  tick(9);
  assert.deepEqual(where(npc), [2577, 5193]);
  const f = actor(t, 2577, 5192, { thieving: 23 });
  const gained = [];
  const skills = f.p.getSkillManager();
  const add = skills.addExperiences.bind(skills);
  t.mock.method(skills, 'addExperiences', (skill, amount) => { gained.push([skill, amount]); return add(skill, amount); });
  LockedDoors.setRandom(() => 0);
  f.clock = 0;
  click(f, 15759, 2576, 5192, 4);
  const targets = [];
  const steps = [];
  for (let i = 0; i < 7; i++) {
    tick(1);
    targets.push(npc.getCombat().getTarget() === f.p ? 'T' : '-');
    steps.push(where(npc).join(','));
  }
  LockedDoors.setRandom(null);
  assert.deepEqual(chathead(f), [4525, 'Hey! Get away from that door!']);
  // The player is nine tiles from 4525's spawn, past the leash (eight).
  assert.equal(targets.join(''), 'T------', steps.join(' '));
  assert.deepEqual(steps.slice(2), ['2577,5194', '2577,5195', '2577,5196', '2577,5197', '2577,5198'], 'home along its corridor');
  assert.ok(lines(f).includes('You pick the lock on the door.'), f.log.join(' | '));
  assert.deepEqual(where(f.p), [2576, 5192], 'through into the room');
  assert.deepEqual(gained, [[core.Skill.THIEVING, 3.8]]);
});

test('the stage check refuses only the storeroom guards: any other Guard is pickpocketed as before', (t) => {
  const id = 3010; // fai_varrock_guard
  assert.equal(core.NpcDefinition.forId(id).getName(), 'Guard');
  const npc = core.NPC.create(id, at(2566, 5191));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().removes(npc));
  const f = actor(t, 2566, 5190, { stage: 5, thieving: 99 });
  const random = t.mock.method(Math, 'random', () => 0.99);
  assert.equal(npcOption(f, npc, 'Pickpocket'), true);
  random.mock.restore();
  assert.ok(lines(f).includes("spam: You attempt to pick the guard's pocket."));
  core.TaskManager.cancelTasks(f.p);
});

test('a door tried out of every guard\'s sight: nobody attacks', (t) => {
  // 4524 at 2567,5195 sees neither side of any door from its tile (line of sight from the spawn tiles).
  const blind = guard(t, 4524);
  const f = actor(t, 2566, 5192);
  click(f, 15759, 2567, 5192, 1);
  tick(2);
  LockedDoors.setRandom(() => 0.9999);
  click(f, 15759, 2567, 5192, 4);
  tick(6);
  LockedDoors.setRandom(null);
  assert.ok(lines(f).includes('The door is locked.'));
  assert.equal(blind.getCombat().getTarget() ?? null, null);
  assert.equal(chathead(f), null, 'nobody warns');
});

test('a guard a player failed to pickpocket attacks nobody until a Talk-to\'s dialogue ends or it respawns', (t) => {
  const npc = guard(t, 4522);
  const thief = actor(t, 2566, 5190, { stage: 14 });
  const random = t.mock.method(Math, 'random', () => 0.99);
  thief.clock = 0;
  npcOption(thief, npc, 'Pickpocket');
  tick(1);
  random.mock.restore();
  tick(3);
  assert.ok(lines(thief).includes("spam: You fail to pick the HAM guard's pocket."), lines(thief).join(' | '));
  assert.ok(lines(thief).some((line) => /^hit [123]$/.test(line)), 'the stun deals 1-3 (Wiki)');
  assert.deepEqual(where(thief.p), [2566, 5190], 'not thrown out');

  const f = actor(t, 2566, 5192);
  click(f, 15759, 2567, 5192, 1);
  tick(2);
  assert.ok(lines(f).includes('The door is locked.'));
  assert.equal(npc.getCombat().getTarget() ?? null, null, 'the guard stays calm');
  assert.equal(chathead(f), null, 'and says nothing');
  const robeless = actor(t, 2566, 5190);
  npcOption(robeless, npc, 'Talk-to');
  assert.equal(npc.getCombat().getTarget() ?? null, null, 'nor does he attack when spoken to');
  assert.equal(robeless.p.getDialogueManager().getCurrent()?.getText?.(),
    "Ordinary members aren't allowed down here! You should get back upstairs.", 'he sends the player away');
  robeless.p.getDialogueManager().advance();
  robeless.p.getDialogueManager().handleOption(2);
  assert.equal(robeless.p.getDialogueManager().isActive(), false, '"Make me!" ends the chat');
  assert.equal(npc.getCombat().getTarget() ?? null, null, 'and the calm guard still does not attack');

  // A respawn is a new NPC (NPCRespawnTask's clone).
  t.after(() => core.World.getNpcs().removes(npc));
  core.World.getNpcs().removes(npc);
  const respawned = npc.clone();
  assert.equal(core.World.getNpcs().add(respawned), true);
  t.after(() => { respawned.getCombat().reset(); core.World.getNpcs().removes(respawned); });
  const again = actor(t, 2566, 5192);
  click(again, 15759, 2567, 5192, 1);
  tick(2);
  assert.equal(respawned.getCombat().getTarget(), again.p, 'the respawned guard attacks again');
});

/** Where `npc` stands after each of `n` ticks, as "x,y". */
const walk = (npc, n) => Array.from({ length: n }, () => { tick(1); return where(npc).join(','); });

/** The tiles of guard `id`'s round, from its spawn, as "x,y". */
const roundOf = (id) => Storeroom.roundTiles(Storeroom.ROUTES[id]).map((tile) => tile.join(','));

/**
 * Where a guard that starts on its spawn tile stands after each of `n` ticks: its first turn queues the first step,
 * then it walks a tile a tick and stands five ticks on each end tile.
 */
function expectedWalk(id, n) {
  const tiles = roundOf(id);
  const last = tiles.length - 1;
  const stand = (tile) => Array(5).fill(tile);
  const lap = [...tiles.slice(1), ...stand(tiles[last]), ...tiles.slice(0, last).reverse(), ...stand(tiles[0])];
  const out = [tiles[0]];
  while (out.length < n) out.push(...lap);
  return out.slice(0, n);
}

test('each storeroom guard patrols its own corridor from its spawn: a tile a tick, five ticks on each end (YouTube 2021, 2023)', (t) => {
  // The 2021 video's end tiles (1:48-10:36), the first one each guard's spawn tile.
  assert.deepEqual(Storeroom.ROUTES, {
    4522: [[2566, 5189], [2577, 5189]],
    4523: [[2566, 5201], [2566, 5189]],
    4524: [[2567, 5195], [2576, 5195]],
    4525: [[2577, 5201], [2577, 5189]],
    4526: [[2567, 5202], [2576, 5202]],
  });
  assert.equal(Storeroom.END_TICKS, 5);
  // Only the patrol moves them: their spawn rows wander nowhere.
  const spawns = require('../data/definitions/npc-spawns.json');
  for (const [id, [x, y]] of Object.entries(SPAWNS)) {
    assert.deepEqual(Storeroom.ROUTES[id][0], [x, y], `${id} starts on its spawn tile`);
    const rows = spawns.filter((row) => row.id === Number(id));
    assert.deepEqual(rows.map((row) => [row.x, row.y, row.wanderRadius]), [[x, y, 0]], `${id}: one spawn row, radius 0`);
  }
  for (const id of Object.keys(Storeroom.ROUTES).map(Number)) {
    const npc = patroller(t, id);
    // Two whole laps and a bit.
    const n = 2 * (2 * (roundOf(id).length - 1) + 10) + 3;
    assert.deepEqual(walk(npc, n), expectedWalk(id, n), String(id));
    walkers.splice(walkers.indexOf(npc), 1);
    core.World.getNpcs().removes(npc);
  }
});

test('a guard a player fails to pickpocket finishes its round to its spawn, stands there calm and patrols again after a Talk-to', (t) => {
  const npc = patroller(t, 4522);
  const tiles = roundOf(4522);
  assert.deepEqual(walk(npc, 4), expectedWalk(4522, 4));
  const thief = actor(t, 2566, 5190, { stage: 14 });
  const random = t.mock.method(Math, 'random', () => 0.99);
  npcOption(thief, npc, 'Pickpocket');
  tick(1);
  random.mock.restore();
  assert.ok(lines(thief).includes("spam: You fail to pick the HAM guard's pocket."), lines(thief).join(' | '));
  // It walks on to the far end and back, as before, and from its arrival on the spawn tile (tick 2 * 11 + 6) stays.
  const home = 2 * (tiles.length - 1) + 6;
  assert.deepEqual(walk(npc, 60), expectedWalk(4522, 65).map((tile, i) => (i + 1 >= home ? tiles[0] : tile)).slice(5));
  // Calm: a door try in its sight gets neither the warning nor an attack.
  const f = actor(t, 2566, 5192);
  click(f, 15759, 2567, 5192, 1);
  tick(2);
  assert.equal(npc.getCombat().getTarget() ?? null, null, 'calm: no attack');
  assert.equal(chathead(f), null, 'calm: no warning');
  // A Talk-to: the dialogue plays; the guard stands while it lasts and patrols from the tick after it ends.
  const talker = actor(t, 2566, 5190);
  npcOption(talker, npc, 'Talk-to');
  const chat = talker.p.getDialogueManager();
  assert.equal(chat.getCurrent()?.getText?.(), "Ordinary members aren't allowed down here! You should get back upstairs.");
  assert.deepEqual(walk(npc, 3), Array(3).fill(tiles[0]), 'stands while the dialogue lasts');
  chat.advance();
  chat.handleOption(3);
  assert.equal(chat.isActive(), false);
  assert.deepEqual(walk(npc, 3), [tiles[0], tiles[1], tiles[2]], 'patrols again (RuneNation 2016)');
  // No longer calm: a robe-less Talk-to makes it attack.
  const robeless = actor(t, 2566, 5190);
  npcOption(robeless, npc, 'Talk-to');
  assert.equal(npc.getCombat().getTarget(), robeless.p, 'no longer calm');
});

test('a calm guard talked to while it fights the talker patrols again at once; a robed Talk-to on a patrolling guard leaves its round as it was', (t) => {
  const npc = patroller(t, 4524);
  const tiles = roundOf(4524);
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4524, npc });
  tick(1);
  // At its spawn on its first turn: it stops there.
  assert.deepEqual(walk(npc, 3), Array(3).fill(tiles[0]), 'calm on its spawn');
  const f = actor(t, 2566, 5195);
  npc.getCombat().attack(f.p);
  assert.equal(npcOption(f, npc, 'Talk-to'), true);
  assert.equal(f.p.getDialogueManager().isActive(), false, 'no chat mid-fight');
  npc.getCombat().reset();
  f.p.moveTo(at(2566, 5185));
  // Out of the fight it walks its round again, and it is no longer calm.
  const steps = walk(npc, 4);
  assert.ok(steps.includes(tiles[1]), steps.join(' '));
  const robeless = actor(t, 2566, 5196);
  npcOption(robeless, npc, 'Talk-to');
  assert.equal(npc.getCombat().getTarget(), robeless.p, 'no longer calm');
  npc.getCombat().reset();

  // A robed Talk-to on a patrolling guard: the dialogue, and it goes on walking as before.
  const walking = patroller(t, 4526);
  walk(walking, 4);
  const robed = actor(t, 2566, 5185);
  for (const [slot, item] of [['HEAD_SLOT', 'HAM_HOOD'], ['BODY_SLOT', 'HAM_SHIRT'], ['LEG_SLOT', 'HAM_ROBE'], ['HANDS_SLOT', 'HAM_GLOVES'],
    ['FEET_SLOT', 'HAM_BOOTS'], ['CAPE_SLOT', 'HAM_CLOAK'], ['AMULET_SLOT', 'HAM_LOGO']]) {
    robed.p.getEquipment().setItem(core.Equipment[slot], new core.Item(core.ItemIdentifiers[item], 1));
  }
  npcOption(robed, walking, 'Talk-to');
  assert.equal(robed.p.getDialogueManager().isActive(), true);
  robed.p.getDialogueManager().advance();
  robed.p.getDialogueManager().handleOption(3);
  assert.deepEqual(walk(walking, 30), expectedWalk(4526, 34).slice(4));
});

test('a respawned guard patrols from its spawn at once (YouTube, 2021, 2:02), not calm', (t) => {
  const npc = patroller(t, 4523);
  walk(npc, 3);
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4523, npc });
  walkers.splice(walkers.indexOf(npc), 1);
  core.World.getNpcs().removes(npc);
  // NPCRespawnTask's clone: a new NPC on the spawn tile.
  const respawned = npc.clone();
  assert.equal(core.World.getNpcs().add(respawned), true);
  t.after(() => { respawned.getCombat().reset(); core.World.getNpcs().removes(respawned); });
  patroller(t, 4523, respawned);
  assert.deepEqual(walk(respawned, 20), expectedWalk(4523, 20));
  const robeless = actor(t, 2566, 5190);
  npcOption(robeless, respawned, 'Talk-to');
  assert.equal(respawned.getCombat().getTarget(), robeless.p, 'not calm');
});

test('a guard stops patrolling while it fights, then walks back onto its round and goes on (Ours)', (t) => {
  const npc = patroller(t, 4523);
  const tiles = roundOf(4523);
  assert.deepEqual(walk(npc, 5), expectedWalk(4523, 5), 'walking south');
  // Off its round: in the middle corridor, east of the west corridor (2566).
  const f = actor(t, 2568, 5195);
  assert.equal(npcOption(f, npc, 'Talk-to'), true);
  assert.equal(npc.getCombat().getTarget(), f.p, 'attacked');
  const chase = walk(npc, 12);
  assert.ok(!chase.slice(-4).some((tile) => tiles.includes(tile)), `off its round while it fights: ${chase.join(' ')}`);
  assert.deepEqual(where(npc), [2567, 5195], 'beside the player');
  npc.getCombat().reset();
  f.p.moveTo(at(2566, 5185));
  // Back onto its round at the nearest tile, 2566,5195, then on south (the way it went) to its far end and back.
  const back = walk(npc, 20);
  const rejoined = back.indexOf('2566,5195');
  assert.ok(rejoined >= 0 && rejoined <= 2, back.join(' '));
  assert.deepEqual(back.slice(rejoined, rejoined + 13), ['2566,5195', '2566,5194', '2566,5193', '2566,5192', '2566,5191',
    '2566,5190', '2566,5189', '2566,5189', '2566,5189', '2566,5189', '2566,5189', '2566,5189', '2566,5190']);
});

test('a guard the engine sends home from a fight walks to its spawn first, then patrols and fights again (Ours)', (t) => {
  const { CoordinateState } = require('../dist/game/entity/impl/npc/NPCMovementCoordinator');
  const npc = patroller(t, 4524);
  assert.deepEqual(walk(npc, 6), expectedWalk(4524, 6), 'walking east');
  const f = actor(t, 2566, 5185);
  npcOption(f, npc, 'Talk-to');
  tick(1);
  // As Combat.shouldRetreat does for a target out of the guard's range.
  npc.getMovementCoordinator().setCoordinateState(CoordinateState.RETREATING);
  const back = walk(npc, 12);
  const home = back.indexOf('2567,5195');
  assert.ok(home > 0, back.join(' '));
  const xs = back.map((tile) => Number(tile.split(',')[0]));
  assert.ok(xs.slice(0, home + 1).every((x, i) => i === 0 || x <= xs[i - 1]), `west to its spawn first: ${back.join(' ')}`);
  assert.ok(xs.slice(home).some((x) => x > 2567), `then east on its round: ${back.join(' ')}`);
  assert.equal(npc.getCombat().getTarget() ?? null, null);
  // It fights again: the engine's retreat is over.
  const next = actor(t, 2570, 5195);
  npcOption(next, npc, 'Talk-to');
  tick(2);
  assert.equal(npc.getCombat().getTarget(), next.p, 'still fighting two ticks on');

  // Sent home before its patrol has seen the target at all: the same.
  const north = patroller(t, 4526);
  walk(north, 6);
  npcOption(f, north, 'Talk-to');
  north.getMovementCoordinator().setCoordinateState(CoordinateState.RETREATING);
  const home2 = walk(north, 14);
  const at2 = home2.indexOf('2567,5202');
  assert.ok(at2 > 0 && home2.slice(at2).some((tile) => Number(tile.split(',')[0]) > 2567), `home, then east: ${home2.join(' ')}`);
});

/** The robed player's seven pieces, as [equipment slot, item]. */
const ROBES = [['HEAD_SLOT', 'HAM_HOOD'], ['BODY_SLOT', 'HAM_SHIRT'], ['LEG_SLOT', 'HAM_ROBE'], ['HANDS_SLOT', 'HAM_GLOVES'],
  ['FEET_SLOT', 'HAM_BOOTS'], ['CAPE_SLOT', 'HAM_CLOAK'], ['AMULET_SLOT', 'HAM_LOGO']];

/** A player in the full H.A.M. robes. */
function robedActor(t, x, y) {
  const f = actor(t, x, y);
  for (const [slot, item] of ROBES) f.p.getEquipment().setItem(core.Equipment[slot], new core.Item(core.ItemIdentifiers[item], 1));
  return f;
}

/** Takes a patrolling guard out of `tick()` and the world. */
function retire(npc) {
  walkers.splice(walkers.indexOf(npc), 1);
  core.World.getNpcs().removes(npc);
}

/** Whether `npc` holds the engine's walk-through-NPCs flag. */
const passes = (npc) => npc.hasFlag(core.NPC.WALK_THROUGH_NPCS_FLAG);

/**
 * Where each of `npcs` stands after each of `n` ticks ("x,y") and whether it holds the walk-through flag then. A guard
 * holds it only with a step queued or while the engine walks it home: the engine keeps processing such an NPC, so the
 * storerooms' hook cannot stop for want of players while a guard holds it.
 */
function trail(npcs, n) {
  const { CoordinateState } = require('../dist/game/entity/impl/npc/NPCMovementCoordinator');
  const out = new Map(npcs.map((npc) => [npc, { tiles: [], through: [] }]));
  for (let i = 0; i < n; i++) {
    tick(1);
    for (const npc of npcs) {
      const { tiles, through } = out.get(npc);
      tiles.push(where(npc).join(','));
      through.push(passes(npc));
      if (passes(npc)) {
        assert.ok(npc.getMovementQueue().size() > 0 || npc.getMovementCoordinator().getCoordinateState() !== CoordinateState.HOME,
          `${npc.getId()} holds the flag with nothing queued on ${tiles.at(-1)}`);
      }
    }
  }
  return out;
}

/** A storeroom guard that takes no turns, standing on (x, y) as another guard would; removed after the test. */
function holder(t, id, x, y) {
  const npc = core.NPC.create(id, at(x, y));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().removes(npc));
  return npc;
}

test('a guard whose end tile another guard or a player stands on turns one tile short of it, as if there (Ours)', (t) => {
  // A calm 4522 stands on its spawn, the west round's far end (2566,5189): 4523 turns on 2566,5190 and walks back
  // north.
  const south = patroller(t, 4522);
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4522, npc: south });
  const west = patroller(t, 4523);
  const tiles = roundOf(4523);
  assert.deepEqual(walk(west, 25), [...expectedWalk(4523, 12), ...Array(6).fill(tiles[11]), ...tiles.slice(0, 11).reverse().slice(0, 7)]);
  assert.deepEqual(where(south), SPAWNS[4522], 'the calm guard stays home');
  retire(west);
  retire(south);

  // A player on the end tile does the same.
  const blocker = actor(t, 2566, 5185);
  blocker.p.moveTo(at(2566, 5189));
  const again = patroller(t, 4523);
  assert.deepEqual(walk(again, 25), [...expectedWalk(4523, 12), ...Array(6).fill(tiles[11]), ...tiles.slice(0, 11).reverse().slice(0, 7)]);
  retire(again);
  // A player on any other tile of the round holds the guard until they move, as the engine holds any NPC.
  blocker.p.moveTo(at(2566, 5196));
  const held = patroller(t, 4523);
  assert.deepEqual(walk(held, 10), [...expectedWalk(4523, 5), ...Array(5).fill(tiles[4])], 'held on the tile before the player');
  blocker.p.moveTo(at(2567, 5196));
  assert.deepEqual(walk(held, 3), [tiles[5], tiles[6], tiles[7]], 'and on south once they move');
});

test('a calm guard on its way home waits short of its spawn tile while a player stands on it, then stands home', (t) => {
  const npc = patroller(t, 4524);
  const tiles = roundOf(4524);
  // Out to its far end (tick 10) and back to the tile before its spawn (tick 23), calm from its first turn.
  assert.deepEqual(walk(npc, 2), expectedWalk(4524, 2));
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4524, npc });
  const blocker = actor(t, 2566, 5185);
  blocker.p.moveTo(at(2567, 5195));
  assert.deepEqual(walk(npc, 28), [...expectedWalk(4524, 23).slice(2), ...Array(7).fill(tiles[1])], 'waits on the tile before');
  blocker.p.moveTo(at(2566, 5185));
  assert.deepEqual(walk(npc, 8), Array(8).fill(tiles[0]), 'then home, and stays');
});

test('a guard held short of its end tile walks on to it once the hold ends and stands there', (t) => {
  const npc = patroller(t, 4526);
  const tiles = roundOf(4526);
  // On the tile before its far end on tick 9, its step to the end queued.
  assert.deepEqual(walk(npc, 9), expectedWalk(4526, 9));
  // A step hold (as a freeze holds an NPC) keeps its step queued without anyone on the end tile.
  npc.getMovementQueue().holdStepsFor(4);
  assert.deepEqual(walk(npc, 3), Array(3).fill(tiles[8]), 'held');
  assert.deepEqual(walk(npc, 8), [...Array(6).fill(tiles[9]), tiles[8], tiles[7]], 'on to its end, five ticks there, back');
});

test('all five guards patrolling together keep their rounds: each stands only to turn, on its end tile or the tile before', (t) => {
  const npcs = Object.keys(SPAWNS).map(Number).map((id) => patroller(t, id));
  const walks = new Map(npcs.map((npc) => [npc, []]));
  for (let i = 0; i < 240; i++) {
    tick(1);
    for (const npc of npcs) {
      walks.get(npc).push(where(npc).join(','));
      // On its round a guard never walks through another.
      assert.equal(passes(npc), false, `${npc.getId()} on ${where(npc)} at ${i}`);
    }
  }
  let short = 0;
  for (const npc of npcs) {
    const tiles = roundOf(npc.getId());
    const steps = walks.get(npc);
    assert.ok(steps.every((tile) => tiles.includes(tile)), `${npc.getId()} on its round: ${steps.join(' ')}`);
    // Runs of one tile after the first: six samples on an end tile (the arrival and five), seven on the tile before one
    // that another guard holds, then back the way it came.
    const runs = [];
    for (let i = 0; i < steps.length; i++) {
      if (i > 0 && steps[i] === steps[i - 1]) runs.at(-1).length++;
      else runs.push({ tile: steps[i], at: i, length: 1 });
    }
    for (const run of runs.slice(1, -1)) {
      if (run.length === 1) continue;
      const index = tiles.indexOf(run.tile);
      const end = index === 0 || index === tiles.length - 1;
      const besideEnd = index === 1 || index === tiles.length - 2;
      const message = `${npc.getId()} stands ${run.length} on ${run.tile} from ${run.at}: ${steps.join(' ')}`;
      assert.ok((end && run.length === 6) || (besideEnd && run.length === 7), message);
      const before = steps[run.at - 1];
      const after = steps[run.at + run.length];
      if (!end) {
        short++;
        assert.equal(after, before, `${message}: back the way it came`);
      }
    }
  }
  assert.ok(short > 0, 'some guard turned short of a held corner');
});

test('a guard whose next tile mid-round another guard holds turns back at once without a stand, so a fight there does not hold it (Ours)', (t) => {
  const west = patroller(t, 4523);
  const middle = patroller(t, 4524);
  // 4524 stands on its spawn by the junction with the west corridor, which 4523 walks north.
  tick(52);
  assert.deepEqual([where(middle).join(','), where(west).join(',')], [expectedWalk(4524, 52)[51], expectedWalk(4523, 52)[51]]);
  assert.deepEqual(where(middle), SPAWNS[4524]);
  // A player without the robes talks to 4524 from the junction and steps two tiles north into the west corridor, 4524
  // after them; it fights them there, on 4523's round, as 4523 comes north.
  const f = actor(t, 2566, 5195);
  npcOption(f, middle, 'Talk-to');
  assert.equal(middle.getCombat().getTarget() === f.p, true, 'attacked');
  for (const y of [5196, 5197, 5197, 5197]) {
    f.p.getMovementQueue().reset();
    if (where(f.p)[1] !== y) f.p.getMovementQueue().walkStep(0, y - where(f.p)[1]);
    tick(1);
  }
  assert.deepEqual([where(middle), where(west)], [[2566, 5196], [2566, 5193]]);
  const walks = { west: [], middle: [] };
  const record = (n) => {
    for (let i = 0; i < n; i++) {
      tick(1);
      walks.west.push(where(west).join(','));
      walks.middle.push(where(middle).join(','));
    }
  };
  record(6);
  // 4523 is held a tick on 2566,5195 by 4524 on the tile ahead, then walks back south at once; 4524 fights on.
  assert.deepEqual(walks.west, ['2566,5194', '2566,5195', '2566,5195', '2566,5194', '2566,5193', '2566,5192'], walks.west.join(' '));
  assert.deepEqual(walks.middle, Array(6).fill('2566,5196'), 'fights on beside the player');
  assert.equal(middle.getCombat().getTarget() === f.p, true, 'still fighting');
  // The player teleports away, and 4524 walks home through the junction.
  f.p.moveTo(at(3222, 3218));
  record(74);
  assert.ok(walks.middle.slice(6, 14).includes('2567,5195'), walks.middle.join(' '));
  // Both go on patrolling: 4523 on its own round, 4524 out along its own to its far end.
  const tiles = roundOf(4523);
  assert.ok(walks.west.every((tile) => tiles.includes(tile)), walks.west.join(' '));
  assert.ok(walks.west.slice(-20).some((tile) => tile !== walks.west.at(-1)), `4523 still walks: ${walks.west.join(' ')}`);
  assert.ok(walks.middle.slice(-30).includes(roundOf(4524)[9]), `4524 out to its far end: ${walks.middle.join(' ')}`);
});

test('a guard on its far end whose next tile another NPC holds waits there, never turning back off an end tile, and walks on once the tile is free', (t) => {
  const north = patroller(t, 4526);
  const tiles = roundOf(4526);
  // On its far end (2576,5202) from tick 10.
  assert.deepEqual(walk(north, 11), expectedWalk(4526, 11));
  const held = holder(t, 4524, 2575, 5202);
  assert.deepEqual(walk(north, 12), Array(12).fill(tiles[9]), 'waits on its end tile');
  core.World.getNpcs().removes(held);
  assert.deepEqual(walk(north, 3), [tiles[8], tiles[7], tiles[6]], 'then back west');
});

test('a guard moved off its round other than by a fight walks back to the nearest tile of it and goes on the way it went', (t) => {
  const npc = patroller(t, 4523);
  assert.deepEqual(walk(npc, 4), expectedWalk(4523, 4), 'walking south');
  // As content's moveTo puts it: in the middle corridor, east of the west corridor's 2566,5195.
  npc.moveTo(at(2570, 5195));
  assert.deepEqual(walk(npc, 12), ['2570,5195', '2570,5195', '2569,5195', '2568,5195', '2567,5195', '2566,5195', '2566,5194',
    '2566,5193', '2566,5192', '2566,5191', '2566,5190', '2566,5189']);
});

test('a guard walking back onto its round walks through a calm guard on the only tile back, and a Talk-to then gets both walking (Ours)', (t) => {
  const west = roundOf(4523);
  const south = roundOf(4522);
  // 4523 put on 2567,5189 (content's moveTo), in the south corridor beside a calm 4522 on its spawn: the west round's
  // far end, the one tile back onto that round.
  const calm = patroller(t, 4522);
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4522, npc: calm });
  const moved = patroller(t, 4523);
  walk(moved, 4);
  moved.moveTo(at(2567, 5189));
  const back = trail([calm, moved], 4);
  // Placed on the first tick, it heads back on the second and steps onto the corner through the calm guard on the
  // third, then north at once: the flag for that walk alone.
  assert.deepEqual(back.get(moved).tiles, ['2567,5189', '2567,5189', west[12], west[11]]);
  assert.deepEqual(back.get(moved).through, [false, true, false, false]);
  assert.deepEqual(back.get(calm).tiles, Array(4).fill(south[0]), 'the calm guard stays home');
  assert.deepEqual(back.get(calm).through, Array(4).fill(false), 'standing home, it walks nowhere');
  // A Talk-to restarts 4522: it walks east from the tick after the dialogue ends.
  const robed = robedActor(t, 2566, 5185);
  npcOption(robed, calm, 'Talk-to');
  robed.p.getDialogueManager().advance();
  robed.p.getDialogueManager().handleOption(3);
  const on = trail([calm, moved], 3);
  assert.deepEqual(on.get(calm).tiles, south.slice(0, 3));
  assert.deepEqual(on.get(moved).tiles, west.slice(8, 11).reverse());
  assert.deepEqual([...on.get(calm).through, ...on.get(moved).through], Array(6).fill(false));
  retire(calm);
  retire(moved);

  // The restart on the tick 4523 is put there, 4522 moving first: within four ticks of the dialogue's end both walk
  // their rounds. 4522's step east waits two ticks while 4523 heads back and walks through onto the corner; then each
  // goes on.
  const stopped = patroller(t, 4522);
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4522, npc: stopped });
  const talker = robedActor(t, 2566, 5185);
  npcOption(talker, stopped, 'Talk-to');
  talker.p.getDialogueManager().advance();
  const cut = patroller(t, 4523);
  walk(cut, 4);
  cut.moveTo(at(2567, 5189));
  talker.p.getDialogueManager().handleOption(3);
  assert.equal(talker.p.getDialogueManager().isActive(), false);
  const both = trail([stopped, cut], 16);
  assert.deepEqual(both.get(stopped).tiles, [...Array(3).fill(south[0]), ...south.slice(1), ...Array(2).fill(south[11])]);
  assert.deepEqual(both.get(cut).tiles, ['2567,5189', '2567,5189', ...west.slice().reverse(), west[0]]);
  assert.deepEqual(both.get(cut).through, [false, true, ...Array(14).fill(false)], 'back on its round, it walks through nobody');
  assert.deepEqual(both.get(stopped).through, Array(16).fill(false), 'restarted, it walks its round');
});

test('a calm guard walks home through a guard on its spawn tile, holding the flag only while it steps, until it stands home or a Talk-to restarts it (Ours)', (t) => {
  const tiles = roundOf(4522);
  holder(t, 4523, ...SPAWNS[4522]);
  const npc = patroller(t, 4522);
  assert.deepEqual(walk(npc, 4), expectedWalk(4522, 4));
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4522, npc });
  // On to its far end, its stand there and back to its spawn tile (tick 2 * 11 + 6), onto the other guard, where it stays.
  const home = 2 * (tiles.length - 1) + 6;
  const { tiles: steps, through } = trail([npc], 31).get(npc);
  assert.deepEqual(steps, expectedWalk(4522, 35).map((tile, i) => (i + 1 >= home ? tiles[0] : tile)).slice(4));
  // The flag while a step is queued: never during the far end's stand, nor once home.
  assert.deepEqual(through.slice(0, 30), steps.slice(0, 30).map((tile, i) => steps[i + 1] !== tile));
  assert.ok(through.some(Boolean) && !through.slice(-8).some(Boolean), through.join(' '));
  // A Talk-to restarts it while it walks home: from then on it walks its round, through nobody.
  const again = patroller(t, 4524);
  walk(again, 3);
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4524, npc: again });
  tick(1);
  assert.equal(passes(again), true, 'walking home');
  const robed = robedActor(t, 2566, 5185);
  npcOption(robed, again, 'Talk-to');
  robed.p.getDialogueManager().advance();
  robed.p.getDialogueManager().handleOption(3);
  const on = trail([again], 12).get(again);
  assert.deepEqual(on.through, Array(12).fill(false), on.tiles.join(' '));
  assert.deepEqual(on.tiles, expectedWalk(4524, 16).slice(4), 'on out along its round');
});

test('a calm guard that walked home onto another guard keeps its tile shut once that guard walks on: the west guard turns short of it on later laps (Ours)', (t) => {
  const south = patroller(t, 4522);
  tick(12);
  const west = patroller(t, 4523);
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4522, npc: south });
  // 4522 walks home from its far end and steps onto the corner while 4523 stands there on its own far end.
  const shared = [];
  for (let i = 0; i < 20; i++) {
    tick(1);
    shared.push(where(south).join(',') === where(west).join(','));
  }
  assert.ok(shared.some(Boolean), 'the calm guard walked through onto the corner guard');
  const laps = walk(west, 70);
  assert.deepEqual(where(south), SPAWNS[4522], 'calm, home');
  assert.ok(!laps.includes('2566,5189'), `4523 never steps onto the calm guard: ${laps.join(' ')}`);
  assert.ok(laps.filter((tile) => tile === '2566,5190').length >= 7, `it turns on the tile before: ${laps.join(' ')}`);
});

test('a guard respawned under another guard keeps its tile shut once that guard walks on: calm there, the west guard turns short of it on every later lap (Ours)', (t) => {
  const west = patroller(t, 4523);
  const tiles = roundOf(4523);
  tick(13);
  assert.deepEqual(where(west), SPAWNS[4522], 'the west guard stands on its far end, the south guard\'s spawn tile');
  // A respawn puts a new NPC on its spawn tile, here under the west guard; made calm at once, it stays there.
  const south = patroller(t, 4522);
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4522, npc: south });
  const laps = walk(west, 100);
  assert.deepEqual(where(south), SPAWNS[4522], 'calm, home');
  // The rest of its stand, north to its spawn and its stand there, then south to the tile before the corner and back.
  const lap = [...tiles.slice(0, 11).reverse(), ...Array(5).fill(tiles[0]), ...tiles.slice(1, 11), ...Array(7).fill(tiles[11])];
  assert.deepEqual(laps, [...Array(5).fill(tiles[12]), ...tiles.slice(0, 12).reverse(), ...Array(5).fill(tiles[0]), ...tiles.slice(1, 11), ...Array(7).fill(tiles[11]), ...lap, ...lap].slice(0, 100), laps.join(' '));
});

test('a patrolling guard on its spawn stand keeps its tile shut once a guard walking back through it walks on: the west guard turns short of it (Ours)', (t) => {
  // The south guard, processed first, stands its five ticks on its spawn tile, the west round's far end, with the west
  // guard three tiles north of it. A third guard put on that tile walks back east to its round and leaves it, which
  // lowers the south guard's flag (docs/entity-collision.md, "Stacking"); raised again, the west guard turns on the
  // tile before.
  const south = patroller(t, 4522);
  tick(18);
  const west = patroller(t, 4523);
  tick(10);
  const tiles = roundOf(4523);
  const corridor = roundOf(4522);
  assert.deepEqual([where(south), where(west).join(',')], [SPAWNS[4522], tiles[9]], 'the south guard stands on its spawn tile');
  const east = core.NPC.create(4525, at(...SPAWNS[4522]));
  assert.equal(core.World.getNpcs().add(east), true);
  t.after(() => { east.getCombat().reset(); core.World.getNpcs().removes(east); });
  patroller(t, 4525, east);
  const all = trail([west, south, east], 12);
  assert.deepEqual(all.get(east).tiles, corridor.slice(0, 12), 'the third guard walks back east along the south corridor');
  assert.deepEqual(all.get(south).tiles, [...Array(5).fill(corridor[0]), ...corridor.slice(1, 8)], 'the south guard stands, then walks on');
  assert.deepEqual(all.get(west).tiles, [tiles[10], ...Array(7).fill(tiles[11]), ...tiles.slice(7, 11).reverse()], 'it never steps onto the south guard');
});

test('a guard fighting beside its target in a stack is left open once the other guard walks on, as the engine leaves any NPC idle beside its target: the west guard steps onto it on its next lap', (t) => {
  // As in the test above, but the south guard fights a player beside it instead of standing calm (that test is the
  // control: a guard left behind that does not fight is raised again).
  const west = patroller(t, 4523);
  const tiles = roundOf(4523);
  tick(13);
  assert.deepEqual(where(west), SPAWNS[4522], 'the west guard stands on its far end, the south guard\'s spawn tile');
  const south = patroller(t, 4522);
  const target = actor(t, 2567, 5189);
  npcOption(target, south, 'Talk-to');
  const laps = walk(west, 50);
  assert.equal(south.getCombat().getTarget(), target.p, 'the south guard fights on');
  assert.deepEqual(where(south), SPAWNS[4522], 'beside its target, on its spawn tile');
  // The rest of its stand, north to its spawn and its stand there, then south onto the corner, under the south guard.
  assert.deepEqual(laps.slice(0, 39), [...Array(5).fill(tiles[12]), ...tiles.slice(0, 12).reverse(), ...Array(5).fill(tiles[0]), ...tiles.slice(1, 13), ...Array(5).fill(tiles[12])], laps.join(' '));
});

test('a player crossing a patrolling guard on its end tile lowers its NPC flag as the engine does: the west guard steps onto it, and the stack ends when one walks on', (t) => {
  // The south guard, processed first, stands its five ticks on its spawn tile, the west round's far end; a player steps
  // onto it and off again, which lowers its flag (docs/entity-collision.md, "Stacking"). The west guard, due onto that
  // corner the next tick, steps onto it.
  const south = patroller(t, 4522);
  tick(19);
  const west = patroller(t, 4523);
  tick(9);
  assert.deepEqual(where(south), SPAWNS[4522], 'the south guard stands on its spawn tile');
  const f = actor(t, 2566, 5185);
  f.p.moveTo(at(2567, 5189));
  tick(1);
  f.p.getMovementQueue().walkStep(-1, 0);
  tick(1);
  assert.deepEqual(where(f.p), [2566, 5189], 'the player stands on the guard');
  f.p.getMovementQueue().walkStep(1, 0);
  tick(1);
  assert.deepEqual([where(f.p), where(west)], [[2567, 5189], [2566, 5190]], 'off again, the west guard on the tile before');
  f.p.moveTo(at(2566, 5185));
  const both = trail([south, west], 4);
  assert.deepEqual(both.get(west).tiles, Array(4).fill('2566,5189'), 'the west guard steps onto the south guard and stands there');
  assert.deepEqual(both.get(south).tiles, ['2566,5189', '2566,5189', '2567,5189', '2568,5189'], 'the south guard walks on after its stand');
});

test('the engine\'s walk home from a fight passes another guard, and a new fight, its death or leaving the storerooms ends the walk-through (Ours)', (t) => {
  const { CoordinateState } = require('../dist/game/entity/impl/npc/NPCMovementCoordinator');
  // 4524 sent home by the engine (its target out of range) from 2572,5195: the flag on the way, and its death there
  // ends it.
  const far = actor(t, 2566, 5185);
  const dying = patroller(t, 4524);
  assert.deepEqual(walk(dying, 6), expectedWalk(4524, 6));
  npcOption(far, dying, 'Talk-to');
  tick(1);
  dying.getMovementCoordinator().setCoordinateState(CoordinateState.RETREATING);
  tick(2);
  assert.equal(passes(dying), true, 'walked home by the engine');
  dying.setHitpoints(0);
  tick(1);
  assert.equal(passes(dying), false, 'in its death on the way');
  retire(dying);
  // Sent home the same way past a guard on 2569,5195, it walks through it.
  const middle = patroller(t, 4524);
  assert.deepEqual(walk(middle, 6), expectedWalk(4524, 6));
  holder(t, 4523, 2569, 5195);
  npcOption(far, middle, 'Talk-to');
  tick(1);
  middle.getMovementCoordinator().setCoordinateState(CoordinateState.RETREATING);
  const home = trail([middle], 10).get(middle);
  const at2567 = home.tiles.indexOf('2567,5195');
  assert.ok(home.tiles.includes('2569,5195') && at2567 > 0, home.tiles.join(' '));
  assert.ok(home.through.slice(0, at2567).every(Boolean) && !home.through.slice(at2567).some(Boolean), home.through.join(' '));
  retire(middle);

  // Walking back after a move off its round: a new fight ends the flag (the engine walks it), its end gives it back,
  // and its death ends it.
  const npc = patroller(t, 4523);
  walk(npc, 4);
  npc.moveTo(at(2570, 5195));
  tick(2);
  assert.equal(passes(npc), true, 'walking back');
  const f = actor(t, 2573, 5195);
  npcOption(f, npc, 'Talk-to');
  tick(1);
  assert.equal(npc.getCombat().getTarget(), f.p, 'attacked');
  assert.equal(passes(npc), false, 'fighting');
  npc.getCombat().reset();
  f.p.moveTo(at(2566, 5185));
  tick(1);
  assert.equal(passes(npc), true, 'walking back after the fight');
  npc.setHitpoints(0);
  tick(1);
  assert.equal(passes(npc), false, 'in its death');
  retire(npc);

  // Taken out of the storerooms while it walks back.
  const moved = patroller(t, 4523);
  walk(moved, 4);
  moved.moveTo(at(2570, 5195));
  tick(2);
  assert.equal(passes(moved), true, 'walking back');
  moved.moveTo(at(3222, 3218));
  tick(1);
  assert.equal(passes(moved), false, 'out of the storerooms');
});

test('a guard back on its round on an end tile goes on along it from there: after a fight by its spawn, and on its far end (Ours)', (t) => {
  // Walking home west, it fights a player beside its spawn tile, the round's first tile.
  const npc = patroller(t, 4522);
  const tiles = roundOf(4522);
  assert.deepEqual(walk(npc, 25), expectedWalk(4522, 25));
  const f = actor(t, 2566, 5190);
  npcOption(f, npc, 'Talk-to');
  assert.deepEqual(walk(npc, 4), [tiles[2], tiles[1], tiles[0], tiles[0]], 'to the player, on its spawn tile');
  npc.getCombat().reset();
  f.p.moveTo(at(2566, 5185));
  assert.deepEqual(walk(npc, 16), [...tiles, ...Array(4).fill(tiles[11])], 'east along its round');
  // A fight begun while it stands on an end tile ends that stand: once the fight is over it walks on at once.
  // Out to the far end and back: on its spawn tile from 12 ticks on, two ticks into its stand there.
  walk(npc, 14);
  assert.deepEqual(where(npc), SPAWNS[4522], 'standing home again');
  const g = actor(t, 2566, 5190);
  npcOption(g, npc, 'Talk-to');
  assert.equal(npc.getCombat().getTarget() === g.p, true, 'fights the player beside it');
  tick(1);
  npc.getCombat().reset();
  g.p.moveTo(at(2566, 5185));
  assert.deepEqual(walk(npc, 3), [tiles[0], tiles[1], tiles[2]], 'east at once');

  // A fight on a far end tile ends there against a player beside it within the leash: 4524 on its far end
  // (2576,5195) and a player at 2575,5195, eight tiles from its spawn. Once the fight is over it walks west at once.
  const middle = patroller(t, 4524);
  const tiles4524 = roundOf(4524);
  assert.deepEqual(walk(middle, 11), expectedWalk(4524, 11), 'on its far end');
  const h = actor(t, 2575, 5195);
  npcOption(h, middle, 'Talk-to');
  assert.deepEqual(walk(middle, 4), Array(4).fill(tiles4524[9]), 'fights from its far end');
  assert.equal(middle.getCombat().getTarget() === h.p, true, 'still fighting');
  middle.getCombat().reset();
  h.p.moveTo(at(2566, 5185));
  assert.deepEqual(walk(middle, 3), [tiles4524[9], tiles4524[8], tiles4524[7]], 'west at once');

  // The rejoin itself: one put on its far end while walking out (by content's moveTo; a fight cannot end it there
  // walking out, as the player would stand past the leash) turns there; on its spawn tile it goes out; mid-round it
  // keeps its way.
  const ends = Storeroom.roundTiles(Storeroom.ROUTES[4524]);
  const out = { tiles: ends, index: 4, step: 1 };
  Storeroom.rejoin(out, at(2576, 5196));
  assert.deepEqual([out.index, out.step], [ends.length - 1, -1], 'on the far end, going back');
  const home = { tiles: ends, index: 4, step: -1 };
  Storeroom.rejoin(home, at(2567, 5194));
  assert.deepEqual([home.index, home.step], [0, 1], 'on the spawn tile, going out');
  const mid = { tiles: ends, index: 4, step: -1 };
  Storeroom.rejoin(mid, at(2572, 5196));
  assert.deepEqual([mid.index, mid.step], [5, -1], 'mid-round: the way it went');
});

test('a robed Talk-to on a patrolling guard standing on an end tile leaves its stand as it was', (t) => {
  const npc = patroller(t, 4526);
  // On its far end from tick 10.
  assert.deepEqual(walk(npc, 11), expectedWalk(4526, 11));
  // Off its round, so the player holds no tile of it.
  const robed = robedActor(t, 2577, 5202);
  npcOption(robed, npc, 'Talk-to');
  const chat = robed.p.getDialogueManager();
  assert.equal(chat.isActive(), true);
  chat.advance();
  chat.handleOption(3);
  assert.equal(chat.isActive(), false);
  assert.deepEqual(walk(npc, 20), expectedWalk(4526, 31).slice(11));
});

test('a calm guard a second player fails to pickpocket while the talker\'s dialogue is open stays calm after it', (t) => {
  const npc = patroller(t, 4524);
  const tiles = roundOf(4524);
  PM.emitCustomEvent('thieving:failure', { player: null, method: 'pickpocket', target: 'guard', npcId: 4524, npc });
  tick(1);
  const talker = actor(t, 2566, 5195);
  npcOption(talker, npc, 'Talk-to');
  const chat = talker.p.getDialogueManager();
  assert.equal(chat.getCurrent()?.getText?.(), "Ordinary members aren't allowed down here! You should get back upstairs.");
  const thief = actor(t, 2568, 5196, { stage: 14 });
  const random = t.mock.method(Math, 'random', () => 0.99);
  npcOption(thief, npc, 'Pickpocket');
  tick(1);
  random.mock.restore();
  assert.ok(lines(thief).includes("spam: You fail to pick the HAM guard's pocket."), lines(thief).join(' | '));
  chat.advance();
  chat.handleOption(3);
  assert.equal(chat.isActive(), false);
  assert.deepEqual(walk(npc, 5), Array(5).fill(tiles[0]), 'stands on its spawn');
  const robeless = actor(t, 2566, 5195);
  npcOption(robeless, npc, 'Talk-to');
  assert.equal(Boolean(npc.getCombat().getTarget()), false, 'still calm: no attack');
});

test('Talk-to without the full H.A.M. robes: the guard attacks; with them only on "Make me!"', (t) => {
  const npc = guard(t, 4525);
  const f = actor(t, 2577, 5200);
  assert.equal(npcOption(f, npc, 'Talk-to'), true);
  assert.equal(npc.getCombat().getTarget(), f.p);
  // Talked to again by the player he fights: he says nothing and fights on (Ours).
  assert.equal(npcOption(f, npc, 'Talk-to'), true);
  assert.equal(f.p.getDialogueManager().isActive(), false, 'no chat mid-fight');
  assert.equal(npc.getCombat().getTarget(), f.p);
  npc.getCombat().reset();

  const robed = actor(t, 2577, 5200);
  const worn = [['HEAD_SLOT', 'HAM_HOOD'], ['BODY_SLOT', 'HAM_SHIRT'], ['LEG_SLOT', 'HAM_ROBE'], ['HANDS_SLOT', 'HAM_GLOVES'],
    ['FEET_SLOT', 'HAM_BOOTS'], ['CAPE_SLOT', 'HAM_CLOAK'], ['AMULET_SLOT', 'HAM_LOGO']];
  for (const [slot, item] of worn) robed.p.getEquipment().setItem(core.Equipment[slot], new core.Item(core.ItemIdentifiers[item], 1));
  npcOption(robed, npc, 'Talk-to');
  assert.equal(npc.getCombat().getTarget() ?? null, null, 'robed: no attack');
  // The transcript's "Talking to a guard below the trapdoor".
  const chat = robed.p.getDialogueManager();
  assert.equal(chat.getCurrent().getText(), "Ordinary members aren't allowed down here! You should get back upstairs.");
  assert.equal(chat.getCurrent().getNpcId(), 4525);
  chat.advance();
  assert.deepEqual(chat.getCurrent().getOptions(), ['All right', 'Make me!', "What's down here?"]);
  chat.handleOption(1);
  assert.equal(chat.getCurrent().getText(), 'All right.');
  chat.advance();
  assert.equal(chat.getCurrent().getText(), "Run along then. If I catch you again you're in trouble!");
  assert.equal(chat.getCurrent().getNpcId(), 4525, 'said by the guard talked to');
  // "What's down here?" ends the chat (Ours); "Make me!" ends it with an attack (older Wiki revisions).
  npcOption(robed, npc, 'Talk-to');
  chat.advance();
  chat.handleOption(3);
  assert.equal(chat.isActive(), false, 'option 3 ends the chat');
  assert.equal(npc.getCombat().getTarget() ?? null, null, 'option 3: no attack');
  npcOption(robed, npc, 'Talk-to');
  chat.advance();
  chat.handleOption(2);
  assert.equal(chat.isActive(), false, 'option 2 ends the chat');
  assert.equal(npc.getCombat().getTarget(), robed.p, '"Make me!": attacked');
  // A guard already fighting someone else answers with the dialogue and keeps to his fight (Ours).
  const bystander = actor(t, 2577, 5200);
  npcOption(bystander, npc, 'Talk-to');
  assert.equal(bystander.p.getDialogueManager().getCurrent()?.getText?.(),
    "Ordinary members aren't allowed down here! You should get back upstairs.", 'robe-less, but he is busy');
  bystander.p.getDialogueManager().advance();
  bystander.p.getDialogueManager().handleOption(2);
  assert.equal(bystander.p.getDialogueManager().isActive(), false);
  assert.equal(npc.getCombat().getTarget(), robed.p, '"Make me!" to a busy guard: he keeps his target');
  npc.getCombat().reset();
  // A guard removed between the Talk-to and the answer does not attack.
  npcOption(robed, npc, 'Talk-to');
  chat.advance();
  core.World.getNpcs().removes(npc);
  chat.handleOption(2);
  assert.equal(npc.getCombat().getTarget() ?? null, null, '"Make me!" to a removed guard: no attack');
  assert.equal(core.World.getNpcs().add(npc), true);
  robed.p.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(-1, 0));
  npcOption(robed, npc, 'Talk-to');
  assert.equal(npc.getCombat().getTarget(), robed.p, 'one piece short: attacked');
});

/** `f` climbs down the hidden trapdoor they opened (15756 through the multiloc 15766). */
function climbDown(f) {
  const climb = core.ObjectDefinition.forPlayer(15766, f.p).getInteractions().indexOf('Climb-down') + 1;
  assert.ok(climb > 0, 'the open trapdoor offers Climb-down');
  click(f, 15766, 3166, 9622, climb);
}

test('the hidden trapdoor: varbit 2270 per player, no runtime trapdoor and from stage 6 a sure pick that opens it a tick after the crouch, then Climb-down', (t) => {
  const tile = at(3166, 9622);
  assert.equal(core.MapObjects.get(15755, tile, null), null, 'no runtime Hidden trapdoor for everyone');
  assert.ok(core.MapObjects.get(15766, tile, null), 'the cache multiloc');
  const varbit = (stage, bits) => {
    const f = actor(t, 3166, 9623, { stage, bits });
    PM.emitCustomEvent('player:bootstrap-complete', { player: f.p });
    return f.p.getPacketSender().getVarbit(HAM_TRAPDOOR_VARBIT);
  };
  assert.equal(varbit(4, 0), 0);
  assert.equal(varbit(5, BIT_TRAPDOOR), 1);
  assert.equal(varbit(6, 0), 1);
  assert.equal(varbit(14, 0), 1);

  const f = actor(t, 3166, 9623, { stage: 14, thieving: 23 });
  PM.emitCustomEvent('player:bootstrap-complete', { player: f.p });
  assert.equal(core.ObjectDefinition.forPlayer(15766, f.p).id, 15755);
  const pick = core.ObjectDefinition.forPlayer(15766, f.p).getInteractions().indexOf('Pick-lock') + 1;
  f.clock = 0;
  click(f, 15766, 3166, 9622, pick);
  tick(1);
  // The pick always works at 23 and opens the trapdoor for this player alone: the crouch on the click, then a tick
  // later the line alone as a game message, sound 2402 and the open trapdoor (Bandit-HaxUnit's local rsprox recording
  // 1000109, revision 225, ticks 81-82).
  assert.deepEqual(f.log, [`1 anim ${core.CacheDefinitions.getSeqId('human_openchest')}`]);
  assert.equal(f.p.getPacketSender().getVarbit(HAM_TRAPDOOR_VARBIT), 1, 'still shut on the click');
  tick(1);
  assert.deepEqual(f.log, [
    `1 anim ${core.CacheDefinitions.getSeqId('human_openchest')}`,
    '2 You pick the lock on the trapdoor.',
    '2 sound 2402',
  ]);
  assert.deepEqual(where(f.p), [3166, 9623], 'not down yet');
  assert.equal(f.p.getPacketSender().getVarbit(HAM_TRAPDOOR_VARBIT), 2, 'open');
  assert.equal(core.ObjectDefinition.forPlayer(15766, f.p).id, 15756, 'the open Trapdoor');
  const other = actor(t, 3166, 9623, { stage: 14 });
  PM.emitCustomEvent('player:bootstrap-complete', { player: other.p });
  assert.equal(other.p.getPacketSender().getVarbit(HAM_TRAPDOOR_VARBIT), 1, 'shut for everyone else');
  // A refresh of the quest's varbits keeps it open.
  PM.emitCustomEvent('player:bootstrap-complete', { player: f.p });
  assert.equal(f.p.getPacketSender().getVarbit(HAM_TRAPDOOR_VARBIT), 2, 'still open');
  f.clock = 0;
  f.log.length = 0;
  climbDown(f);
  tick(2);
  assert.deepEqual(where(f.p), [2568, 5185], 'Climb-down: down beside the ladder');
  assert.deepEqual(f.log, [], 'no line climbing down');
  assert.equal(f.p.getPacketSender().getVarbit(HAM_TRAPDOOR_VARBIT), 1, 'shut again once down');
  assert.equal(Boolean(f.p.getPrivateArea()), false, 'after the snipe the storeroom is the shared one');

  // From stage 6, right after the snipe, too.
  const caught = actor(t, 3166, 9623, { stage: 6, bits: BIT_TRAPDOOR, thieving: 23 });
  PM.emitCustomEvent('player:bootstrap-complete', { player: caught.p });
  click(caught, 15766, 3166, 9622, pick);
  tick(2);
  assert.deepEqual(where(caught.p), [3166, 9623], 'stage 6: opened, not down');
  climbDown(caught);
  tick(2);
  assert.deepEqual(where(caught.p), [2568, 5185], 'stage 6');
  assert.equal(Boolean(caught.p.getPrivateArea()), false, 'stage 6: the shared storeroom');

  // At stage 5, with the trapdoor found, Pick-lock is the quest's way down into the snipe.
  const sniper = actor(t, 3166, 9623, { stage: 5, bits: BIT_TRAPDOOR, thieving: 23 });
  PM.emitCustomEvent('player:bootstrap-complete', { player: sniper.p });
  click(sniper, 15766, 3166, 9622, pick);
  tick(2);
  assert.deepEqual(where(sniper.p), [2568, 5185], 'stage 5');
  assert.equal(Boolean(sniper.p.getPrivateArea()), true, 'stage 5: the player\'s own copy');
  assert.deepEqual(questGuards(sniper), [4516, 4517, 4518, 4519, 4520]);
  assert.ok(lines(sniper).includes('You pick the lock and climb down.'), lines(sniper).join(' | '));

  // Open does not pick it: the Wiki says it must be pick-locked.
  const open = core.ObjectDefinition.forPlayer(15766, f.p).getInteractions().indexOf('Open') + 1;
  assert.ok(open > 0 && open !== pick);
  const opener = actor(t, 3166, 9623, { stage: 14, thieving: 23 });
  PM.emitCustomEvent('player:bootstrap-complete', { player: opener.p });
  opener.clock = 0;
  click(opener, 15766, 3166, 9622, open);
  tick(2);
  assert.deepEqual(where(opener.p), [3166, 9623], 'Open: not down');
  // One game message of two lines and sound 2402 (Bandit-HaxUnit's local rsprox recording 1000109, revision 225,
  // tick 76).
  assert.deepEqual(opener.log, ['1 You try to open the trap door.<br>This trapdoor seems totally locked.', '1 sound 2402']);
  assert.equal(opener.p.getPacketSender().getVarbit(HAM_TRAPDOOR_VARBIT), 1, 'Open opens nothing');

  const clumsy = actor(t, 3166, 9623, { stage: 14, thieving: 22 });
  PM.emitCustomEvent('player:bootstrap-complete', { player: clumsy.p });
  click(clumsy, 15766, 3166, 9622, pick);
  tick(2);
  assert.deepEqual(where(clumsy.p), [3166, 9623]);
  assert.deepEqual(lines(clumsy), ['mesbox: You need a thieving level of 23 in order to pick the lock of that trapdoor.']);
});

test('a hidden trapdoor pick whose player walks, is moved, logs out or dies before the tick after the crouch leaves it shut, with no line or sound', (t) => {
  const leaves = {
    walks: (p) => { p.getMovementQueue().walkToReset(); p.getMovementQueue().walkStep(0, 1); },
    'is moved': (p) => p.moveTo(at(3166, 9624)),
    'logs out': (p) => p.setRegistered(false),
    dies: (p) => p.setHitpoints(0),
  };
  for (const [name, leave] of Object.entries(leaves)) {
    const f = actor(t, 3166, 9623, { stage: 14, thieving: 23 });
    PM.emitCustomEvent('player:bootstrap-complete', { player: f.p });
    const pick = core.ObjectDefinition.forPlayer(15766, f.p).getInteractions().indexOf('Pick-lock') + 1;
    f.clock = 0;
    click(f, 15766, 3166, 9622, pick);
    tick(1);
    leave(f.p);
    tick(2);
    // The death's own animation aside (dies), only the crouch.
    assert.deepEqual(f.log.filter((line) => line === `1 anim ${core.CacheDefinitions.getSeqId('human_openchest')}` || !line.includes(' anim ')),
      [`1 anim ${core.CacheDefinitions.getSeqId('human_openchest')}`], `${name}: ${f.log.join(' | ')}`);
    assert.equal(f.p.getPacketSender().getVarbit(HAM_TRAPDOOR_VARBIT), 1, `${name}: still shut`);
    assert.equal(core.ObjectDefinition.forPlayer(15766, f.p).getInteractions().includes('Climb-down'), false, `${name}: no Climb-down`);
    // Nor does a refresh of the quest's varbits show it open.
    PM.emitCustomEvent('player:bootstrap-complete', { player: f.p });
    assert.equal(f.p.getPacketSender().getVarbit(HAM_TRAPDOOR_VARBIT), 1, `${name}: shut after a refresh`);
  }
});

test('the storerooms\' zone hook gives a copy at stage 5 only: from stage 6 the player stays in the shared storeroom', (t) => {
  const shared = guard(t, 4522);
  // A stage-5 player the zone hook finds in the storerooms gets their copy.
  const sniper = actor(t, 2568, 5185, { stage: 5, bits: BIT_TRAPDOOR });
  PM.updatePlayerZones(sniper.p);
  assert.equal(Boolean(sniper.p.getPrivateArea()), true, 'stage 5: their own copy');
  assert.deepEqual(questGuards(sniper), [4516, 4517, 4518, 4519, 4520]);
  for (const stage of [6, 7, 14]) {
    const f = actor(t, 3166, 9623, { stage, bits: BIT_TRAPDOOR, thieving: 23 });
    PM.updatePlayerZones(f.p);
    PM.emitCustomEvent('player:bootstrap-complete', { player: f.p });
    const pick = core.ObjectDefinition.forPlayer(15766, f.p).getInteractions().indexOf('Pick-lock') + 1;
    click(f, 15766, 3166, 9622, pick);
    tick(2);
    climbDown(f);
    // As the world runs them: the zone hooks after each tick's movement.
    for (let i = 0; i < 3; i++) {
      tick(1);
      PM.updatePlayerZones(f.p);
    }
    assert.deepEqual(where(f.p), [2568, 5185], `stage ${stage}: down`);
    assert.equal(Boolean(f.p.getPrivateArea()), false, `stage ${stage}: the shared storeroom`);
    assert.ok(core.World.getNpcsNear(f.p.getLocation(), 40, null).includes(shared), `stage ${stage}: sees the shared guard`);
  }
});

test('the ladder climbs up beside the hidden trapdoor with the reach animation and the line on one tick (rsprox 1723)', (t) => {
  // Two tiles from the ladder, so the tick the player lands comes after the click's.
  const f = actor(t, 2570, 5185);
  f.clock = 0;
  click(f, 15747, 2567, 5185, 1);
  let landed = null;
  for (let i = 0; i < 6; i++) {
    tick(1);
    if (landed === null && where(f.p)[0] === 3166) landed = f.clock;
  }
  assert.deepEqual([...where(f.p), f.p.getLocation().getZ()], [3166, 9623, 0]);
  assert.ok(landed > 1, `landed on ${landed}: ${f.log.join(' | ')}`);
  assert.deepEqual(f.log.filter((line) => !line.includes('sound')), [`${landed} spam: You climb up the ladder.`, `${landed} anim 828`]);
  // A climb refused (movement blocked) sends neither the line nor the animation.
  const held = actor(t, 2568, 5185);
  held.p.getMovementQueue().setBlockMovement(true);
  click(held, 15747, 2567, 5185, 1);
  tick(4);
  held.p.getMovementQueue().setBlockMovement(false);
  assert.deepEqual(where(held.p), [2568, 5185], 'refused: not up');
  assert.deepEqual(held.log.filter((line) => !line.includes('sound')), [], 'refused: no line or animation');
  // Only this ladder: another one on its tile is left to Ladders.plugin.js.
  const id = core.ObjectIdentifiers.LADDER_186 + 1;
  const other = { player: f.p, object: new core.GameObject(id, at(2567, 5185), 10, 0), objectId: id, clickType: 1, handled: false };
  PM.emitCustomEvent('ladders:climb', other);
  assert.equal(other.handled, false);
});

test('the cracks: from stage 5 on, at 23 Agility, the line on the click and across a tick later with the squeeze', (t) => {
  const seq = core.CacheDefinitions.getSeqId('dttd_player_through_crack');
  for (const stage of [5, 6, 14]) {
    const f = actor(t, 2569, 5189, { stage, bits: BIT_TRAPDOOR });
    f.clock = 0;
    click(f, 15731, 2569, 5190, 1);
    tick(1);
    assert.deepEqual(where(f.p), [2569, 5189], `stage ${stage}: not across on the click's tick`);
    tick(1);
    assert.deepEqual(where(f.p), [2569, 5190], `stage ${stage}`);
    // YouTube, 2023, 2:46.
    assert.deepEqual(f.log, ['1 You squeeze through.', `2 anim ${seq}`], `stage ${stage}`);
    f.p.getArea()?.leave?.(f.p, true);
  }
  // A player who has walked off the tile by then stays where they are.
  const walked = actor(t, 2569, 5189, { stage: 14 });
  click(walked, 15731, 2569, 5190, 1);
  tick(1);
  walked.p.moveTo(at(2570, 5189));
  tick(2);
  assert.deepEqual(where(walked.p), [2570, 5189], 'not pulled through');
  const stiff = actor(t, 2569, 5189, { stage: 14, agility: 22 });
  click(stiff, 15731, 2569, 5190, 1);
  tick(2);
  assert.deepEqual(where(stiff.p), [2569, 5189]);
  assert.deepEqual(lines(stiff), ['mesbox: You need an agility level of 23 to squeeze through that crack.']);
  const early = actor(t, 2569, 5189, { stage: 4 });
  click(early, 15731, 2569, 5190, 1);
  tick(2);
  assert.deepEqual(where(early.p), [2569, 5189], 'before the trapdoor stage nothing crosses');
});

/** The storeroom door's locs on `tile` in the main world, as [id, face]. */
const doorLocs = (x, y) => core.MapObjects.getObjectsAt(at(x, y), null)
  .filter((loc) => loc.getId() === 15759 || loc.getId() === 38848).map((loc) => [loc.getId(), loc.getFace()]);

test('the doors: the Wiki\'s level 23, 3.8 XP and 0.5 on a failure; the recorded five-tick pick, the swing and the way out', (t) => {
  const f = actor(t, 2566, 5192, { thieving: 23 });
  const gained = [];
  const skills = f.p.getSkillManager();
  const add = skills.addExperiences.bind(skills);
  t.mock.method(skills, 'addExperiences', (skill, amount) => { gained.push([skill, amount]); return add(skill, amount); });
  const pickanim = `anim ${core.CacheDefinitions.getSeqId('human_pickuptable')}`;
  LockedDoors.setRandom(() => 0.9999);
  f.clock = 0;
  click(f, 15759, 2567, 5192, 4);
  tick(6);
  // Both lines together, game messages, about five ticks after the player arrives (YouTube, 2023, 2:41-2:44, the Game
  // filter on "Filtered" at 2:42); the failure line is Ours.
  assert.deepEqual(f.log, [`1 ${pickanim}`, '6 You attempt to pick the lock on the door.', '6 You fail to pick the lock.']);
  assert.deepEqual(where(f.p), [2566, 5192]);
  assert.deepEqual(gained, [[core.Skill.THIEVING, 0.5]]);
  LockedDoors.setRandom(() => 0);
  const effects = [];
  const sender = f.p.getPacketSender();
  const effect = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, 'sendSoundEffect', (id, ...rest) => { effects.push([f.clock, id]); return effect(id, ...rest); });
  f.clock = 0;
  f.log.length = 0;
  click(f, 15759, 2567, 5192, 4);
  tick(5);
  assert.deepEqual(f.log, [`1 ${pickanim}`], 'nothing more before the fifth tick');
  assert.deepEqual(doorLocs(2567, 5192), [[15759, 0]], 'shut while the pick runs');
  tick(1);
  LockedDoors.setRandom(null);
  assert.deepEqual(lines(f).filter((line) => !line.startsWith('sound')),
    [pickanim, 'You attempt to pick the lock on the door.', 'You pick the lock on the door.']);
  assert.ok(f.log.every((line) => line.startsWith('1 ') || line.startsWith('6 ')), f.log.join(' | '));
  // The door swings open with `door_open` (Ours, as the captured zombie-pirate door).
  assert.deepEqual(effects, [[6, 62]]);
  assert.deepEqual(where(f.p), [2567, 5192], 'walked through into the room');
  assert.deepEqual(gained, [[core.Skill.THIEVING, 0.5], [core.Skill.THIEVING, 3.8]]);
  // The door swung open and shuts about two ticks later (Ours: the leaf on the corridor tile, a quarter turned).
  assert.deepEqual([doorLocs(2567, 5192), doorLocs(2566, 5192)], [[[38848, 0]], [[15759, 1]]], 'open');
  tick(2);
  assert.deepEqual([doorLocs(2567, 5192), doorLocs(2566, 5192)], [[[15759, 0]], []], 'shut again');
  // From the room, Open and Pick-lock walk out with the recorded line (YouTube, 2026, 27:29); no XP.
  for (const option of [1, 4]) {
    f.log.length = 0;
    click(f, 15759, 2567, 5192, option);
    tick(2);
    assert.deepEqual(where(f.p), [2566, 5192], `${option}: out: ${f.log.join(' | ')}`);
    assert.ok(lines(f).includes('The door opens easily from this side.'), `${option}: ${f.log.join(' | ')}`);
    tick(2);
    assert.deepEqual(doorLocs(2567, 5192), [[15759, 0]], `${option}: shut again`);
    f.p.moveTo(at(2567, 5192));
    tick(1);
  }
  assert.equal(gained.length, 2, 'no XP leaving');

  // A step or another click during the five ticks drops the pick.
  const restless = actor(t, 2566, 5192, { thieving: 23 });
  LockedDoors.setRandom(() => 0);
  click(restless, 15759, 2567, 5192, 4);
  tick(2);
  restless.p.moveTo(at(2566, 5193));
  tick(5);
  assert.equal(lines(restless).some((line) => line.includes('attempt')), false, `a step: ${restless.log.join(' | ')}`);
  const clicker = actor(t, 2566, 5192, { thieving: 23 });
  click(clicker, 15759, 2567, 5192, 4);
  tick(2);
  assert.ok(lines(clicker).includes(`anim ${core.CacheDefinitions.getSeqId('human_pickuptable')}`), `the pick starts: ${clicker.log.join(' | ')}`);
  click(clicker, 15759, 2567, 5192, 1);
  tick(5);
  LockedDoors.setRandom(null);
  assert.equal(lines(clicker).some((line) => line.includes('attempt')), false, `a click: ${clicker.log.join(' | ')}`);
  assert.deepEqual(where(clicker.p), [2566, 5192]);

  // In combat the pick is refused (YouTube, 2021, 1:54): no animation, no roll.
  const fighting = actor(t, 2566, 5192, { thieving: 23 });
  const inCombat = t.mock.method(core.CombatFactory, 'inCombat', (mobile) => mobile === fighting.p);
  LockedDoors.setRandom(() => 0);
  click(fighting, 15759, 2567, 5192, 4);
  tick(7);
  LockedDoors.setRandom(null);
  inCombat.mock.restore();
  assert.deepEqual(lines(fighting), ["You can't pick the lock during combat."]);
  assert.deepEqual(where(fighting.p), [2566, 5192]);

  const low = actor(t, 2566, 5192, { thieving: 22 });
  LockedDoors.setRandom(() => 0);
  click(low, 15759, 2567, 5192, 4);
  tick(7);
  LockedDoors.setRandom(null);
  assert.deepEqual(lines(low), ['You need a Thieving level of 23 to pick this lock.']);
  assert.deepEqual(where(low.p), [2566, 5192]);
  // At 23 a roll of 0.4 fails bare-handed (25%) and passes with a lockpick (44%).
  const picker = actor(t, 2566, 5198, { thieving: 23 });
  LockedDoors.setRandom(() => 0.4);
  click(picker, 15759, 2567, 5198, 4);
  tick(7);
  assert.ok(lines(picker).includes('You fail to pick the lock.'));
  picker.p.getInventory().add(new core.Item(core.ItemIdentifiers.LOCKPICK, 1));
  click(picker, 15759, 2567, 5198, 4);
  tick(7);
  LockedDoors.setRandom(null);
  assert.deepEqual(where(picker.p), [2567, 5198], 'the lockpick raised the chance');
  // The Wiki's chart: 10/256 at level 1 to 254 at 99, and 60 to 300 (every roll) with a lockpick.
  assert.equal(LockedDoors.successChance(LockedDoors.STOREROOM, 1), 10 / 256);
  assert.equal(LockedDoors.successChance(LockedDoors.STOREROOM, 99), 254 / 256);
  assert.equal(LockedDoors.successChance(LockedDoors.STOREROOM, 1, true), 60 / 256);
  assert.equal(LockedDoors.successChance(LockedDoors.STOREROOM, 99, true), 1);
});

/**
 * The four storeroom doors: the door's tile (the room side), its corridor tile, the corridor tile across its leaf and the
 * room's tile behind the door.
 */
const STOREROOM_DOORS = [
  { door: [2567, 5192], out: [2566, 5192], beside: [2566, 5193], room: [2568, 5192], face: 0 },
  { door: [2567, 5198], out: [2566, 5198], beside: [2566, 5199], room: [2568, 5198], face: 0 },
  { door: [2576, 5192], out: [2577, 5192], beside: [2577, 5191], room: [2575, 5192], face: 2 },
  { door: [2576, 5198], out: [2577, 5198], beside: [2577, 5197], room: [2575, 5198], face: 2 },
];

/** `opener` on the corridor tile of door `d` picks it (a sure roll): on the sixth tick it is through, the leaf up. */
function swing(t, d) {
  const opener = actor(t, ...d.out, { thieving: 23 });
  LockedDoors.setRandom(() => 0);
  click(opener, 15759, ...d.door, 4);
  tick(6);
  LockedDoors.setRandom(null);
  assert.deepEqual([where(opener.p), doorLocs(...d.out)], [d.door, [[15759, d.face + 1]]], opener.log.join(' | '));
}
const leafTries = [];
before(() => PM.createApi('HamStoreroomLeafTest').onCustomEvent('thieving:locked-door', ({ player, option }) => leafTries.push([player, option])));

for (const d of STOREROOM_DOORS) {
  test(`while the door at ${d.door} swings open, its leaf on the corridor tile is the door: Open and Pick-lock meet the lock, and a pick on it goes straight through`, (t) => {
    const opener = actor(t, ...d.out, { thieving: 23 });
    const opens = actor(t, ...d.beside, { thieving: 1 });
    const picks = actor(t, ...d.beside, { thieving: 1 });
    LockedDoors.setRandom(() => 0);
    click(opener, 15759, ...d.door, 4);
    tick(6);
    assert.deepEqual(where(opener.p), d.door, 'the opener is through');
    assert.deepEqual(doorLocs(...d.out), [[15759, d.face + 1]], 'the leaf stands on the corridor tile');
    leafTries.length = 0;
    click(opens, 15759, ...d.out, 1);
    click(picks, 15759, ...d.out, 4);
    tick(3);
    LockedDoors.setRandom(null);
    assert.deepEqual(where(opens.p), d.beside, `Open on the leaf: still out: ${opens.log.join(' | ')}`);
    assert.ok(lines(opens).includes('The door is locked.'), opens.log.join(' | '));
    assert.deepEqual(where(picks.p), d.beside, `Pick-lock on the leaf: still out: ${picks.log.join(' | ')}`);
    assert.deepEqual(lines(picks), ['You need a Thieving level of 23 to pick this lock.']);
    assert.deepEqual(leafTries, [[opens.p, 'Open'], [picks.p, 'Pick-lock']], 'both told to content as tries at the door');
    assert.deepEqual(doorLocs(...d.door), [[15759, d.face]], 'shut again');

    // A thief who can pick it picks the leaf as the door: five ticks and the lines, then a step onto the corridor tile
    // and through the doorway a tick later, never across the wall's corner.
    const thief = actor(t, ...d.beside, { thieving: 23 });
    LockedDoors.setRandom(() => 0);
    const second = actor(t, ...d.out, { thieving: 23 });
    click(second, 15759, ...d.door, 4);
    tick(6);
    assert.deepEqual([where(second.p), doorLocs(...d.out)], [d.door, [[15759, d.face + 1]]], second.log.join(' | '));
    thief.clock = 0;
    click(thief, 15759, ...d.out, 4);
    const trail = Array.from({ length: 7 }, () => { tick(1); return where(thief.p).join(','); });
    LockedDoors.setRandom(null);
    assert.ok(thief.log.includes('6 You pick the lock on the door.'), thief.log.join(' | '));
    assert.deepEqual(trail, [...Array(5).fill(d.beside.join(',')), d.out.join(','), d.door.join(',')], 'out, then through');
    tick(2);
    assert.deepEqual(doorLocs(...d.door), [[15759, d.face]], 'shut again');

    // A player in the room opens the door as the pick comes due: its leaf swings across the step, which lands once the
    // door shuts, and the crossing follows a tick later.
    const insider = actor(t, ...d.room, { thieving: 1 });
    const held = actor(t, ...d.beside, { thieving: 23 });
    swing(t, d);
    LockedDoors.setRandom(() => 0);
    held.clock = 0;
    click(held, 15759, ...d.out, 4);
    const waited = [];
    const leaf = [];
    for (let i = 0; i < 9; i++) {
      if (held.clock === 3) click(insider, 15759, ...d.door, 1);
      tick(1);
      waited.push(where(held.p).join(','));
      leaf.push(doorLocs(...d.out).length > 0);
    }
    LockedDoors.setRandom(null);
    assert.ok(held.log.includes('6 You pick the lock on the door.'), held.log.join(' | '));
    assert.equal(leaf[5], true, 'the leaf on the corridor tile as the pick comes due');
    assert.deepEqual(waited, [...Array(6).fill(d.beside.join(',')), d.out.join(','), d.door.join(','), d.door.join(',')],
      'held a tick by the leaf, then out and through');
    tick(5);
    assert.deepEqual([where(insider.p), doorLocs(...d.door)], [d.out, [[15759, d.face]]], 'the insider out, the door shut');

    // A player standing on the corridor tile under the leaf picks it: through on the pick's tick.
    const under = actor(t, ...d.out, { thieving: 23 });
    swing(t, d);
    LockedDoors.setRandom(() => 0);
    under.clock = 0;
    click(under, 15759, ...d.out, 4);
    const straight = walk(under.p, 7);
    LockedDoors.setRandom(null);
    assert.ok(under.log.includes('6 You pick the lock on the door.'), under.log.join(' | '));
    assert.deepEqual(straight, [...Array(5).fill(d.out.join(',')), d.door.join(','), d.door.join(',')], 'through on the sixth tick');
    tick(2);
  });
}

for (const retaliate of [false, true]) {
  test(`a door pick while a guard attacks the player is refused when it comes due (auto-retaliate off) or dropped by the fight (on): no pick, no XP (auto-retaliate ${retaliate ? 'on' : 'off'})`, (t) => {
    // 4522 sees the try at 2567,5192 from its spawn, walks up and hits the player during the five ticks.
    const watcher = patroller(t, 4522);
    const f = actor(t, 2566, 5192, { thieving: 23, combat: true });
    f.p.setAutoRetaliate(retaliate);
    const gained = [];
    const skills = f.p.getSkillManager();
    const add = skills.addExperiences.bind(skills);
    t.mock.method(skills, 'addExperiences', (skill, amount) => { gained.push([skill, amount]); return add(skill, amount); });
    LockedDoors.setRandom(() => 0);
    f.clock = 0;
    click(f, 15759, 2567, 5192, 4);
    tick(8);
    LockedDoors.setRandom(null);
    assert.equal(watcher.getCombat().getTarget() === f.p, true, 'attacked');
    assert.equal(lines(f).some((line) => line.includes('pick the lock on the door')), false, f.log.join(' | '));
    assert.equal(where(f.p)[0] !== 2567, true, `not through: ${where(f.p)}`);
    assert.deepEqual(gained.filter(([skill]) => skill === core.Skill.THIEVING), [], 'no Thieving XP');
    if (!retaliate) assert.ok(f.log.includes("6 You can't pick the lock during combat."), f.log.join(' | '));
    // With auto-retaliate on, the player's attack back ends the pick before it comes due: no line.
    else assert.equal(lines(f).includes("You can't pick the lock during combat."), false, f.log.join(' | '));
  });
}

test('a pick refused in combat is no try at the door: no other guard warns or attacks', (t) => {
  const near = guard(t, 4522);
  const far = guard(t, 4523);
  const f = actor(t, 2566, 5192);
  LockedDoors.setRandom(() => 0.9999);
  click(f, 15759, 2567, 5192, 4);
  tick(1);
  assert.equal(near.getCombat().getTarget() === f.p, true, 'the nearer guard attacks the first try');
  f.p.getDialogueManager().reset();
  f.p.getCombat().setUnderAttack(near);
  assert.equal(core.CombatFactory.inCombat(f.p), true);
  click(f, 15759, 2567, 5192, 4);
  tick(1);
  LockedDoors.setRandom(null);
  assert.ok(lines(f).includes("You can't pick the lock during combat."), f.log.join(' | '));
  assert.equal(Boolean(far.getCombat().getTarget()), false, 'the other guard does not attack');
  assert.equal(chathead(f), null, 'nor warn');
});

test('a door pick that comes due after the player has died or logged out does nothing, nor a leaf pick\'s crossing after a logout or a click on its step', (t) => {
  for (const leave of [(p) => p.setHitpoints(0), (p) => p.setRegistered(false)]) {
    const f = actor(t, 2566, 5192, { thieving: 23 });
    LockedDoors.setRandom(() => 0);
    f.clock = 0;
    click(f, 15759, 2567, 5192, 4);
    tick(3);
    leave(f.p);
    tick(4);
    LockedDoors.setRandom(null);
    assert.equal(lines(f).some((line) => line.includes('pick the lock on the door')), false, f.log.join(' | '));
    assert.deepEqual(where(f.p), [2566, 5192]);
    assert.deepEqual(doorLocs(2567, 5192), [[15759, 0]], 'the door stays shut');
  }
  // A pick on the swung leaf whose player logs out on the tick they step onto the corridor tile: nobody crosses.
  const d = STOREROOM_DOORS[0];
  const thief = actor(t, ...d.beside, { thieving: 23 });
  swing(t, d);
  LockedDoors.setRandom(() => 0);
  thief.clock = 0;
  click(thief, 15759, ...d.out, 4);
  tick(6);
  LockedDoors.setRandom(null);
  assert.ok(thief.log.includes('6 You pick the lock on the door.'), thief.log.join(' | '));
  assert.deepEqual(where(thief.p), d.out, 'on the corridor tile');
  thief.p.setRegistered(false);
  for (let i = 0; i < 3; i++) {
    tick(1);
    assert.deepEqual([where(thief.p), doorLocs(...d.door), doorLocs(...d.out)], [d.out, [[15759, d.face]], []], `tick ${i + 7}`);
  }
  // A click on that tick drops the crossing too, as it ends any of the player's keyed actions.
  const clicker = actor(t, ...d.beside, { thieving: 23 });
  swing(t, d);
  LockedDoors.setRandom(() => 0);
  clicker.clock = 0;
  click(clicker, 15759, ...d.out, 4);
  tick(6);
  LockedDoors.setRandom(null);
  assert.deepEqual(where(clicker.p), d.out, clicker.log.join(' | '));
  click(clicker, 15759, ...d.door, 1);
  tick(3);
  assert.ok(lines(clicker).includes('The door is locked.'), clicker.log.join(' | '));
  assert.deepEqual([where(clicker.p), doorLocs(...d.door)], [d.out, [[15759, d.face]]], 'still out, the door shut');
});

/** Opens chest `c` with the player standing beside it; `random` is Math.random through the loot tick. */
function openChest(t, f, c, random) {
  const roll = t.mock.method(Math, 'random', () => random);
  f.clock = 0;
  click(f, c.loc, c.at[0], c.at[1], 1);
  tick(2);
  roll.mock.restore();
}

test('each small chest opens with its own key: the animation, then the key breaks, the find line and the chest shows open four ticks', (t) => {
  const openchest = core.CacheDefinitions.getSeqId('human_openchest');
  for (const c of CHESTS) {
    const f = actor(t, ...c.from);
    f.p.getInventory().add(new core.Item(KEYS[c.metal], 1));
    // What the inventory holds as each line goes out (RuneLite's chest tracker reads the inventory from the line on).
    const necklace = core.CacheDefinitions.getObjId('sapphire_necklace');
    const sender = f.p.getPacketSender();
    const told = sender.sendMessage;
    const held = [];
    sender.sendMessage = (text) => {
      held.push([f.p.getInventory().getAmount(KEYS[c.metal]), f.p.getInventory().getAmount(necklace)]);
      return told.call(sender, text);
    };
    const tile = at(...c.at);
    const closed = core.MapObjects.get(c.loc, tile, null);
    /** A loc's shape and face, which the open and the closed chest keep (the silver chest is 11/3). */
    const placed = (loc) => [loc.getType(), loc.getFace()];
    // 0.5: the 76th of 150, a sapphire necklace.
    openChest(t, f, c, 0.5);
    assert.deepEqual(held, [[1, 0], [0, 1]], `${c.metal}: the break line goes out before the key and the loot (rsprox 2963), the find line after`);
    // The break line, then one line an item (YouTube 2021, 2023 and 2026).
    assert.deepEqual(f.log.filter((line) => !line.includes('sound 2402')), [
      `1 anim ${openchest}`,
      `2 Your ${c.metal} key breaks in the lock.`,
      '2 You find a sapphire necklace!',
    ], c.metal);
    assert.ok(f.log.includes('1 sound 2402'), `${c.metal}: sound 2402 with the animation`);
    assert.equal(f.p.getInventory().getAmount(KEYS[c.metal]), 0, `${c.metal}: the key goes`);
    assert.equal(f.p.getInventory().getAmount(core.CacheDefinitions.getObjId('sapphire_necklace')), 1, c.metal);
    assert.ok(core.MapObjects.get(OPEN_CHEST, tile, null), `${c.metal}: open for everyone`);
    assert.deepEqual(placed(core.MapObjects.get(OPEN_CHEST, tile, null)), placed(closed), `${c.metal}: the open chest as the closed one stood`);
    // Open four ticks, then closed (YouTube, 2023, 2:51-2:58).
    tick(3);
    assert.ok(core.MapObjects.get(OPEN_CHEST, tile, null), `${c.metal}: still open on its fourth tick`);
    tick(1);
    assert.equal(core.MapObjects.get(OPEN_CHEST, tile, null), null, `${c.metal}: closed again`);
    assert.ok(core.MapObjects.get(c.loc, tile, null), c.metal);
    assert.deepEqual(placed(core.MapObjects.get(c.loc, tile, null)), placed(closed), `${c.metal}: closed as it stood`);
  }
});

test('a small chest without its key: "You don\'t have the right key for that chest." with no key, the wrong key or the wrong key used on it', (t) => {
  const WRONG = "You don't have the right key for that chest.";
  const c = CHESTS[0];
  const none = actor(t, ...c.from);
  openChest(t, none, c, 0.5);
  assert.deepEqual(lines(none), [WRONG]);

  const wrong = actor(t, ...c.from);
  wrong.p.getInventory().add(new core.Item(KEYS.bronze, 1));
  openChest(t, wrong, c, 0.5);
  assert.deepEqual(lines(wrong), [WRONG]);
  assert.equal(wrong.p.getInventory().getAmount(KEYS.bronze), 1, 'the bronze key is kept');

  const used = actor(t, ...c.from);
  used.p.getInventory().add(new core.Item(KEYS.bronze, 1));
  const slot = used.p.getInventory().getSlotForItemId(KEYS.bronze);
  UseItemPacketListener.itemOnObject(used.p, 0, c.loc, KEYS.bronze, slot, ...c.at);
  tick(2);
  assert.deepEqual(lines(used), [WRONG]);

  // The wrong key used on it is refused even when the player carries the right one.
  const both = actor(t, ...c.from);
  both.p.getInventory().add(new core.Item(KEYS.steel, 1));
  both.p.getInventory().add(new core.Item(KEYS.bronze, 1));
  UseItemPacketListener.itemOnObject(both.p, 0, c.loc, KEYS.bronze, both.p.getInventory().getSlotForItemId(KEYS.bronze), ...c.at);
  tick(2);
  assert.deepEqual(lines(both), [WRONG]);
  assert.deepEqual([both.p.getInventory().getAmount(KEYS.steel), both.p.getInventory().getAmount(KEYS.bronze)], [1, 1], 'both keys kept');
  assert.equal(core.MapObjects.get(OPEN_CHEST, at(...c.at), null), null, 'the chest stays closed');

  const right = actor(t, ...c.from);
  right.p.getInventory().add(new core.Item(KEYS.steel, 1));
  const roll = t.mock.method(Math, 'random', () => 0.5);
  UseItemPacketListener.itemOnObject(right.p, 0, c.loc, KEYS.steel, right.p.getInventory().getSlotForItemId(KEYS.steel), ...c.at);
  tick(2);
  roll.mock.restore();
  assert.ok(lines(right).includes('Your steel key breaks in the lock.'), 'its own key used on it opens it');
  tick(4);

  // Another item named "Bronze key" (Prince Ali Rescue's) is no chest's key: it falls through.
  const prince = core.CacheDefinitions.getObjId('princeskey');
  assert.equal(core.ItemDefinition.forId(prince).getName(), 'Bronze key');
  const other = actor(t, ...c.from);
  other.p.getInventory().add(new core.Item(prince, 1));
  UseItemPacketListener.itemOnObject(other.p, 0, c.loc, prince, other.p.getInventory().getSlotForItemId(prince), ...c.at);
  tick(2);
  assert.deepEqual(lines(other), ['Nothing interesting happens.']);

  // Walked up, the refusal waits for the arrive delay too: the steel key used on the bronze chest from the door tile.
  const walker = actor(t, 2567, 5192);
  walker.p.getInventory().add(new core.Item(KEYS.steel, 1));
  walker.clock = 0;
  UseItemPacketListener.itemOnObject(walker.p, 0, 15723, KEYS.steel, walker.p.getInventory().getSlotForItemId(KEYS.steel), 2570, 5192);
  let last = null;
  for (let i = 0; i < 6; i++) {
    const before = where(walker.p).join(',');
    tick(1);
    if (where(walker.p).join(',') !== before) last = walker.clock;
  }
  assert.deepEqual(walker.log, [`${last + 2} ${WRONG}`]);
});

test('a key gone by the loot tick: no break line, no loot and the chest stays closed', (t) => {
  const c = CHESTS[0];
  const f = actor(t, ...c.from);
  f.p.getInventory().add(new core.Item(KEYS.steel, 1));
  const roll = t.mock.method(Math, 'random', () => 0.5);
  f.clock = 0;
  click(f, c.loc, c.at[0], c.at[1], 1);
  tick(1);
  assert.ok(f.log.includes(`1 anim ${core.CacheDefinitions.getSeqId('human_openchest')}`), 'the open started');
  f.p.getInventory().deleteNumber(KEYS.steel, 1);
  tick(2);
  roll.mock.restore();
  assert.deepEqual(lines(f).filter((line) => !line.startsWith('anim') && !line.startsWith('sound')), []);
  assert.equal(f.p.getInventory().getItems().filter((item) => item && item.getId() > 0).length, 0, 'no loot');
  assert.equal(core.MapObjects.get(OPEN_CHEST, at(...c.at), null), null);
});

test('a roll of 0 coins gives nothing, but the key still breaks and the chest still opens', (t) => {
  const c = CHESTS[1];
  const f = actor(t, ...c.from);
  f.p.getInventory().add(new core.Item(KEYS.bronze, 1));
  openChest(t, f, c, 0);
  assert.ok(lines(f).includes('Your bronze key breaks in the lock.'));
  assert.equal(f.p.getInventory().getAmount(KEYS.bronze), 0);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 0);
  assert.equal(f.p.getInventory().getItems().filter((item) => item && item.getId() > 0).length, 0, 'no item at all');
  assert.ok(core.MapObjects.get(OPEN_CHEST, at(...c.at), null));
  assert.equal(lines(f).some((line) => line.startsWith('You find')), false, 'no find line');
  tick(4);
});

test('a small chest says each item it gives: "You find N coins!" and "You find a/an <item>!" (YouTube 2021, 2023, 2026)', (t) => {
  /** Opens chest `c` with Math.random at `random` through the loot; the lines after the animation. */
  const open = (c, random) => {
    const f = actor(t, ...c.from);
    f.p.getInventory().add(new core.Item(KEYS[c.metal], 1));
    openChest(t, f, c, random);
    tick(4);
    return lines(f).filter((line) => !line.startsWith('anim') && !line.startsWith('sound'));
  };
  // 0.3: the 46th of 150, coins (the first 75), 30 of 0-99.
  assert.deepEqual(open(CHESTS[1], 0.3), ['Your bronze key breaks in the lock.', 'You find 30 coins!']);
  // The 99th: an emerald ring, a sapphire amulet and a sapphire necklace, a line each in the table's order.
  assert.deepEqual(open(CHESTS[2], 98.5 / 150), ['Your silver key breaks in the lock.', 'You find an emerald ring!',
    'You find a sapphire amulet!', 'You find a sapphire necklace!']);
  // The 147th: an emerald with three sapphire pieces.
  assert.deepEqual(open(CHESTS[3], 146.5 / 150), ['Your iron key breaks in the lock.', 'You find an emerald!',
    'You find a sapphire amulet!', 'You find a sapphire necklace!', 'You find a sapphire ring!']);
  // The 87th: a gold ring.
  assert.deepEqual(open(CHESTS[0], 86.5 / 150), ['Your steel key breaks in the lock.', 'You find a gold ring!']);
});

test('walked up to a chest, the player opens it after the arrive delay: step S, the animation S+2 (rsprox 2963)', (t) => {
  const openchest = core.CacheDefinitions.getSeqId('human_openchest');
  // The south-west room: from the door tile two steps east to the bronze chest.
  const c = CHESTS[1];
  const f = actor(t, 2567, 5192);
  f.p.getInventory().add(new core.Item(KEYS.bronze, 1));
  f.clock = 0;
  click(f, c.loc, c.at[0], c.at[1], 1);
  let last = null;
  for (let i = 0; i < 6; i++) {
    const before = where(f.p).join(',');
    tick(1);
    if (where(f.p).join(',') !== before) last = f.clock;
  }
  assert.deepEqual(where(f.p), c.from);
  const animated = Number(f.log.find((line) => line.endsWith(`anim ${openchest}`))?.split(' ')[0]);
  assert.equal(animated, last + 2, `last step on ${last}: ${f.log.join(' | ')}`);
  tick(2);
  // Clicks on the tick the delayed open is due are ignored (osrs-docs); on other ticks they are not.
  const bronze = actor(t, 2567, 5192);
  bronze.p.getInventory().add(new core.Item(KEYS.bronze, 1));
  click(bronze, c.loc, c.at[0], c.at[1], 1);
  const inputs = [];
  for (let i = 0; i < 6; i++) {
    tick(1);
    const input = { player: bronze.p, packet: { type: 'move' }, handled: false };
    PM.emitCustomEvent('player:world-input', input);
    inputs.push(`${bronze.log.some((line) => line.startsWith(`${bronze.clock} anim`)) ? 'open' : '-'}:${input.handled}`);
  }
  assert.ok(inputs.includes('open:true'), inputs.join(' '));
  assert.equal(inputs.filter((entry) => entry.endsWith(':true')).length, 1, inputs.join(' '));
  tick(2);

  // The crystal chest too: every key chest waits for it.
  core.RegionManager.loadMapFiles(2914, 3452);
  const crystal = actor(t, 2914, 3450);
  crystal.p.getInventory().add(new core.Item(core.ItemIdentifiers.CRYSTAL_KEY, 1));
  // The crystal key and the uncut dragonstone (always in the loot) as each line goes out.
  const dragonstone = core.CacheDefinitions.getObjId('uncut_dragonstone');
  const crystalSender = crystal.p.getPacketSender();
  const crystalTold = crystalSender.sendMessage;
  const crystalHeld = new Map();
  crystalSender.sendMessage = (text) => {
    crystalHeld.set(text, [crystal.p.getInventory().getAmount(core.ItemIdentifiers.CRYSTAL_KEY), crystal.p.getInventory().getAmount(dragonstone)]);
    return crystalTold.call(crystalSender, text);
  };
  crystal.clock = 0;
  click(crystal, 172, 2914, 3452, 1);
  last = null;
  for (let i = 0; i < 6; i++) {
    const before = where(crystal.p).join(',');
    tick(1);
    if (where(crystal.p).join(',') !== before) last = crystal.clock;
  }
  const opened = Number(crystal.log.find((line) => line.endsWith(`anim ${openchest}`))?.split(' ')[0]);
  assert.equal(opened, last + 2, crystal.log.join(' | '));
  assert.ok(lines(crystal).includes('spam: You unlock the chest with your key.'), 'the crystal chest keeps its lines, the unlock line as spam (rsprox 2963)');
  assert.ok(lines(crystal).includes('You find some treasure in the chest!'));
  assert.deepEqual(crystalHeld.get('You find some treasure in the chest!'), [1, 0], 'the loot line goes out before the key and the loot (rsprox 2963)');
  assert.deepEqual([crystal.p.getInventory().getAmount(core.ItemIdentifiers.CRYSTAL_KEY), crystal.p.getInventory().getAmount(dragonstone)], [0, 1]);
  tick(2);
});

test('a delayed open that comes due after another player opened the crystal chest does nothing', (t) => {
  core.RegionManager.loadMapFiles(2914, 3452);
  const openchest = core.CacheDefinitions.getSeqId('human_openchest');
  // Created first, so processed first on each tick: its open is due before the walker's.
  const first = actor(t, 2914, 3451);
  const late = actor(t, 2914, 3448);
  for (const f of [late, first]) f.p.getInventory().add(new core.Item(core.ItemIdentifiers.CRYSTAL_KEY, 1));
  const roll = t.mock.method(Math, 'random', () => 0.5);
  late.clock = 0;
  click(late, 172, 2914, 3452, 1);
  for (let i = 0; i < 6 && where(late.p).join(',') !== '2914,3451'; i++) tick(1);
  assert.deepEqual(where(late.p), [2914, 3451], late.log.join(' | '));
  // The other player opens on the tick the walker arrives: the chest shows open on the walker's due tick.
  first.clock = late.clock;
  click(first, 172, 2914, 3452, 1);
  tick(2);
  const openWhenDue = core.MapObjects.get(173, at(2914, 3452), null) != null;
  tick(2);
  roll.mock.restore();
  assert.equal(openWhenDue, true, 'the chest showed open when the delayed open came due');
  assert.ok(lines(first).includes('You find some treasure in the chest!'), first.log.join(' | '));
  assert.equal(late.log.some((line) => line.endsWith(`anim ${openchest}`)), false, late.log.join(' | '));
  assert.deepEqual(lines(late).filter((line) => !line.startsWith('sound')), []);
  assert.equal(late.p.getInventory().getAmount(core.ItemIdentifiers.CRYSTAL_KEY), 1, 'the walker keeps the key');
});

/** The crystal chest's locs on its tile in the main world (172 closed, 173 open). */
const crystalChests = () => core.MapObjects.getObjectsAt(at(2914, 3452), null)
  .filter((loc) => loc.getId() === 172 || loc.getId() === 173).map((loc) => loc.getId());

test('two players open the crystal chest on one tick: one open chest in place of the closed one, one closed chest after and a scene reload shows only that', (t) => {
  core.RegionManager.loadMapFiles(2914, 3452);
  const a = actor(t, 2914, 3451);
  const b = actor(t, 2914, 3451);
  for (const f of [a, b]) f.p.getInventory().add(new core.Item(core.ItemIdentifiers.CRYSTAL_KEY, 1));
  const roll = t.mock.method(Math, 'random', () => 0.5);
  click(a, 172, 2914, 3452, 1);
  click(b, 172, 2914, 3452, 1);
  tick(2);
  const open = crystalChests();
  tick(2);
  roll.mock.restore();
  assert.deepEqual([a, b].map((f) => f.p.getInventory().getAmount(core.ItemIdentifiers.CRYSTAL_KEY)), [0, 0]);
  assert.deepEqual(open, [173], 'open: the open chest alone');
  assert.deepEqual(crystalChests(), [172], 'closed again: one closed chest');
  const closed = core.MapObjects.getObjectsAt(at(2914, 3452), null).find((loc) => loc.getId() === 172);
  assert.ok(closed.isBaseMap(), 'it stands for the map\'s chest, so the next open hides the map\'s copy on a scene reload');
  // A player whose scene loads now is sent the closed chest and nothing else on its tile.
  const viewer = actor(t, 2914, 3448);
  const sent = [];
  const sender = viewer.p.getPacketSender();
  const onTile = (loc) => loc.getLocation().equals(at(2914, 3452));
  t.mock.method(sender, 'sendObject', (loc) => { if (onTile(loc)) sent.push(`add ${loc.getId()}`); return sender; });
  t.mock.method(sender, 'sendObjectRemoval', (loc) => { if (onTile(loc)) sent.push(`remove ${loc.getId()}`); return sender; });
  core.ObjectManager.onRegionChange(viewer.p, 2914 - 52, 3452 - 52);
  assert.deepEqual(sent, ['add 172']);
});

test('a chest closes where it opened, though its opener is in a private area by the close', (t) => {
  core.RegionManager.loadMapFiles(2914, 3452);
  const f = actor(t, 2914, 3451);
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.CRYSTAL_KEY, 1));
  const roll = t.mock.method(Math, 'random', () => 0.5);
  click(f, 172, 2914, 3452, 1);
  tick(2);
  assert.deepEqual(crystalChests(), [173]);
  const area = new core.PrivateArea([new core.Boundary(2900, 2930, 3440, 3460, 0)]);
  t.after(() => { f.p.getArea()?.leave?.(f.p, true); area.destroy?.(); });
  area.enter(f.p);
  tick(2);
  roll.mock.restore();
  assert.equal(f.p.getPrivateArea() === area, true, 'in the private area');
  assert.deepEqual(crystalChests(), [172], 'closed in the main world');
  assert.deepEqual(core.ObjectManager.objectsAt(at(2914, 3452)).filter((loc) => loc.getPrivateArea() === area), [], 'nothing in the area');
});

test('the snipe runs in the player\'s own storeroom: their quest guards and Zanik, the shared guards untouched', (t) => {
  const shared = Object.keys(SPAWNS).map((id) => guard(t, Number(id)));
  const f = actor(t, 3166, 9623, { stage: 5, bits: BIT_TRAPDOOR, thieving: 23 });
  PM.emitCustomEvent('player:bootstrap-complete', { player: f.p });
  click(f, 15766, 3166, 9622, 1);
  tick(2);
  assert.deepEqual(where(f.p), [2568, 5185]);
  assert.ok(lines(f).includes('You pick the lock and climb down.'), 'stage 5 as before');
  const area = f.p.getPrivateArea();
  assert.equal(Boolean(area), true, 'in a private copy');
  const seen = core.World.getNpcsNear(f.p.getLocation(), 40, area);
  const quest = seen.filter((npc) => npc.getId() >= 4516 && npc.getId() <= 4520);
  assert.deepEqual(quest.map((npc) => npc.getId()).sort(), [4516, 4517, 4518, 4519, 4520]);
  assert.deepEqual(Object.fromEntries(quest.map((npc) => [npc.getId() + 6, where(npc)])), SPAWNS,
    'each on the tile of the storeroom guard with its number');
  assert.ok(quest.every((npc) => npc.isOwnerOnly() && npc.getOwner() === f.p));
  // The quest guards stand still, though they take their turns.
  for (const npc of quest) patroller(t, null, npc);
  tick(8);
  for (const npc of quest) walkers.splice(walkers.indexOf(npc), 1);
  assert.deepEqual(Object.fromEntries(quest.map((npc) => [npc.getId() + 6, where(npc)])), SPAWNS, 'the quest guards stand still');
  assert.ok(seen.some((npc) => npc.getId() === core.NpcIdentifiers.ZANIK_8), 'Zanik is with the player');
  assert.equal(seen.some((npc) => npc.getId() >= 4522 && npc.getId() <= 4526), false, 'no shared guard in the copy');

  const other = actor(t, 2566, 5190, { stage: 14 });
  const outside = core.World.getNpcsNear(other.p.getLocation(), 40, null);
  assert.equal(outside.some((npc) => quest.includes(npc)), false, 'another player never sees the quest guards');
  assert.equal(shared.filter((npc) => outside.includes(npc)).length, 5);

  // Talk-to shoots the player's own guard; the shared one on its tile stays.
  const first = quest.find((npc) => npc.getId() === 4516);
  assert.equal(npcOption(f, first, 'Talk-to'), true);
  assert.equal(f.p.getAttribute(GUARDS_KEY), GUARDS_BITMASK | 0b00001);
  assert.ok(lines(f).includes('Zanik shoots the guard from behind.'));
  tick(1);
  assert.equal(first.isRegistered(), false, 'the quest guard is gone');
  assert.ok(shared.every((npc) => npc.isRegistered()), 'every shared guard stays');
  f.p.getPacketSender().sendInterfaceRemoval();
  // Another player's quest guard, talked to or killed, counts for nobody else.
  const rival = actor(t, 2566, 5190, { stage: 5, bits: BIT_TRAPDOOR });
  PM.emitPlayerLogin({ player: rival.p, username: rival.p.getUsername() });
  assert.equal(Boolean(rival.p.getPrivateArea()) && rival.p.getPrivateArea() !== area, true, 'logging in inside at stage 5: their own copy');
  const second = quest.find((npc) => npc.getId() === 4517);
  npcOption(rival, second, 'Talk-to');
  assert.ok(second.isRegistered(), 'not shot for the rival');
  PM.emitNpcDeath({ killer: rival.p, npc: second, npcId: 4517, location: { x: 2566, y: 5201, z: 0 } });
  assert.equal(Number(rival.p.getAttribute(GUARDS_KEY) ?? 0), 0);
  PM.emitPlayerLogout({ player: rival.p, username: rival.p.getUsername() });
  rival.p.getArea()?.leave?.(rival.p, true);
  const third = quest.find((npc) => npc.getId() === 4518);
  PM.emitNpcDeath({ killer: f.p, npc: third, npcId: 4518, location: { x: 2567, y: 5195, z: 0 } });
  assert.equal(f.p.getAttribute(GUARDS_KEY), GUARDS_BITMASK | 0b00101, 'one of the player\'s own guards killed counts');

  // A door tried in the snipe sets no quest guard on the player (4519 sees the east corridor).
  const watching = quest.find((npc) => npc.getId() === 4519);
  f.p.moveTo(at(2577, 5198));
  tick(1);
  click(f, 15759, 2576, 5198, 1);
  tick(2);
  assert.ok(quest.every((npc) => (npc.getCombat().getTarget() ?? null) === null), 'no attack in the snipe');
  assert.ok(shared.every((npc) => (npc.getCombat().getTarget() ?? null) === null), 'nor from a shared guard');
  assert.ok(watching.isRegistered());
  f.p.moveTo(at(2568, 5185));
  tick(1);

  // Leaving by the ladder ends the copy and its guards; Zanik follows.
  click(f, 15747, 2567, 5185, 1);
  tick(4);
  assert.deepEqual(where(f.p), [3166, 9623], `${f.log.join(' | ')} busy ${f.p.busy()}`);
  assert.equal(Boolean(f.p.getPrivateArea()), false, 'out of the copy');
  assert.ok(area.isDestroyed());
  tick(1);
  const removing = core.World.getRemoveNPCQueue();
  assert.ok(quest.every((npc) => !npc.isRegistered() || removing.includes(npc)), 'the quest guards end with the copy');
  const zanik = seen.find((npc) => npc.getId() === core.NpcIdentifiers.ZANIK_8);
  assert.ok(zanik.isRegistered() && !removing.includes(zanik) && !zanik.getPrivateArea(), 'Zanik is kept');

  // Back down: the two guards already shot (4516 and 4518) stay down.
  click(f, 15766, 3166, 9622, 1);
  tick(2);
  assert.deepEqual(questGuards(f), [4517, 4519, 4520], 'the two already down stay down');
});

test('the snipe keeps which quest guards were shot, in any order, and reads an old saved count as the first ones', (t) => {
  /** The quest's guard death varbits, guard 4516 first. */
  const deathVarbits = (f) => [2275, 2277, 2278, 2280, 2282].map((id) => f.p.getPacketSender().getVarbit(id));
  const f = actor(t, 3166, 9623, { stage: 5, bits: BIT_TRAPDOOR, thieving: 23 });
  PM.emitCustomEvent('player:bootstrap-complete', { player: f.p });
  click(f, 15766, 3166, 9622, 1);
  tick(2);
  const last = core.World.getNpcsNear(f.p.getLocation(), 40, f.p.getPrivateArea()).find((npc) => npc.getId() === 4520);
  assert.equal(npcOption(f, last, 'Talk-to'), true);
  f.p.getPacketSender().sendInterfaceRemoval();
  assert.equal(f.p.getAttribute(GUARDS_KEY), GUARDS_BITMASK | 0b10000);
  assert.deepEqual(deathVarbits(f), [0, 0, 0, 0, 1], 'the death varbit of the guard shot');
  assert.ok(!lines(f).some((line) => line.startsWith("That's the last of them!")), 'one down is not the last');
  tick(1);
  click(f, 15747, 2567, 5185, 1);
  tick(4);
  assert.deepEqual(where(f.p), [3166, 9623]);
  click(f, 15766, 3166, 9622, 1);
  tick(2);
  assert.deepEqual(questGuards(f), [4516, 4517, 4518, 4519], 'the guard shot first stays down; the others stand');

  // A save from before the bitmask holds a count: 2 is guards 4516 and 4517, here on a login inside.
  const saved = actor(t, 2568, 5185, { stage: 5, bits: BIT_TRAPDOOR });
  saved.p.setAttribute(GUARDS_KEY, 2);
  PM.emitPlayerLogin({ player: saved.p, username: saved.p.getUsername() });
  assert.equal(Boolean(saved.p.getPrivateArea()), true, 'logging in inside at stage 5: their own copy');
  assert.deepEqual(questGuards(saved), [4518, 4519, 4520]);
  assert.deepEqual(deathVarbits(saved), [1, 1, 0, 0, 0]);
  PM.emitPlayerLogout({ player: saved.p, username: saved.p.getUsername() });

  // Three down (4517-4519): the fourth shot is not the last of them, the fifth is, once; talked to or killed.
  const LAST = "That's the last of them! Now to listen to what's happening in the meeting room.";
  for (const way of ['Talk-to', 'death']) {
    const three = actor(t, 2568, 5185, { stage: 5, bits: BIT_TRAPDOOR });
    three.p.setAttribute(GUARDS_KEY, GUARDS_BITMASK | 0b01110);
    PM.emitPlayerLogin({ player: three.p, username: three.p.getUsername() });
    assert.deepEqual(questGuards(three), [4516, 4520], way);
    const own = core.World.getNpcsNear(three.p.getLocation(), 40, three.p.getPrivateArea());
    for (const id of [4520, 4516]) {
      const npc = own.find((guard) => guard.getId() === id);
      if (way === 'Talk-to') npcOption(three, npc, 'Talk-to');
      else PM.emitNpcDeath({ killer: three.p, npc, npcId: id, location: { x: npc.getLocation().getX(), y: npc.getLocation().getY(), z: 0 } });
      three.p.getPacketSender().sendInterfaceRemoval();
      assert.equal(lines(three).filter((line) => line === LAST).length, id === 4520 ? 0 : 1, `${way} ${id}: ${lines(three).join(' | ')}`);
    }
    assert.deepEqual(deathVarbits(three), [1, 1, 1, 1, 1], way);
    PM.emitPlayerLogout({ player: three.p, username: three.p.getUsername() });
  }
});

test('a small chest opened during the snipe opens in the player\'s copy of the storerooms only', (t) => {
  const f = actor(t, 3166, 9623, { stage: 5, bits: BIT_TRAPDOOR, thieving: 23 });
  PM.emitCustomEvent('player:bootstrap-complete', { player: f.p });
  click(f, 15766, 3166, 9622, 1);
  tick(2);
  const area = f.p.getPrivateArea();
  assert.equal(Boolean(area), true, 'in the snipe copy');
  const c = CHESTS[0];
  f.p.moveTo(at(...c.from));
  tick(1);
  assert.equal(f.p.getPrivateArea() === area, true, 'still in the copy');
  f.p.getInventory().add(new core.Item(KEYS[c.metal], 1));
  const tile = at(...c.at);
  /** The locs on the chest's tile: [id, in the copy]. */
  const locs = () => core.ObjectManager.objectsAt(tile).map((loc) => [loc.getId(), loc.getPrivateArea() === area]);
  openChest(t, f, c, 0.5);
  assert.ok(lines(f).includes(`Your ${c.metal} key breaks in the lock.`), f.log.join(' | '));
  assert.ok(locs().some(([id, inCopy]) => id === OPEN_CHEST && inCopy), `open in the copy: ${JSON.stringify(locs())}`);
  assert.equal(core.MapObjects.get(OPEN_CHEST, tile, null), null, 'not open in the main world');
  assert.ok(core.MapObjects.get(c.loc, tile, null), 'the main world\'s chest stands for everyone else');
  tick(4);
  assert.equal(locs().some(([id]) => id === OPEN_CHEST), false, 'closed again');
  assert.ok(core.MapObjects.get(c.loc, tile, area), 'the closed chest stands in the copy');
  assert.equal(core.MapObjects.get(OPEN_CHEST, tile, null), null);

  // The copy ends between an open and its close: the close puts nothing back, and no loc outlives the copy.
  f.p.getInventory().add(new core.Item(KEYS[c.metal], 1));
  openChest(t, f, c, 0.5);
  assert.ok(locs().some(([id, inCopy]) => id === OPEN_CHEST && inCopy), 'open in the copy again');
  area.leave(f.p, false);
  assert.ok(area.isDestroyed(), 'the copy ends with its last player');
  // Past the close, four ticks after the open.
  tick(4);
  assert.deepEqual(core.World.getObjects().filter((loc) => loc.getPrivateArea() === area).map((loc) => loc.getId()), [],
    'no loc left in the ended copy');
  assert.deepEqual(core.ObjectManager.objectsAt(tile).filter((loc) => loc.getPrivateArea()).map((loc) => loc.getId()), [],
    'nothing on the chest\'s tile but the main world\'s');
  assert.ok(core.MapObjects.get(c.loc, tile, null), 'the main world\'s chest stands');
  assert.equal(core.MapObjects.get(OPEN_CHEST, tile, null), null);
});

test('the same small chest opened in the snipe and in the main world on one tick: each opens and closes in its own world', (t) => {
  const c = CHESTS[3];
  const tile = at(...c.at);
  const sniper = actor(t, 3166, 9623, { stage: 5, bits: BIT_TRAPDOOR, thieving: 23 });
  PM.emitCustomEvent('player:bootstrap-complete', { player: sniper.p });
  click(sniper, 15766, 3166, 9622, 1);
  tick(2);
  const area = sniper.p.getPrivateArea();
  assert.equal(Boolean(area), true, 'in the snipe copy');
  sniper.p.moveTo(at(...c.from));
  tick(1);
  const other = actor(t, ...c.from);
  for (const f of [sniper, other]) f.p.getInventory().add(new core.Item(KEYS[c.metal], 1));
  /** The chest's locs on its tile in `world` (null: the main world). */
  const locs = (world) => core.ObjectManager.objectsAt(tile).filter((loc) => (loc.getPrivateArea() ?? null) === world).map((loc) => loc.getId());
  const roll = t.mock.method(Math, 'random', () => 0.5);
  click(sniper, c.loc, c.at[0], c.at[1], 1);
  click(other, c.loc, c.at[0], c.at[1], 1);
  tick(2);
  assert.deepEqual([locs(null), locs(area)], [[OPEN_CHEST], [OPEN_CHEST]], 'open in each world');
  tick(4);
  roll.mock.restore();
  for (const f of [sniper, other]) assert.ok(lines(f).includes(`Your ${c.metal} key breaks in the lock.`), f.log.join(' | '));
  assert.deepEqual([locs(null), locs(area)], [[c.loc], [c.loc]], 'closed in each world');
  assert.ok(core.MapObjects.get(c.loc, tile, null).isBaseMap(), 'the main world\'s closed chest stands for the map\'s');
});
