// Run after `yarn build`: node --test tests/souls-bane.test.cjs
// A Soul's Bane against the cache: the rift and its scenery are used with the client's own packets.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const QuestRuntime = require('../plugins/quests/QuestRuntime');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const { AreaManager } = require('../dist/game/model/areas/AreaManager');
const spawns = require('../data/definitions/npc-spawns.json');
const buildJournal = require('../plugins/quests/soulsbane/Journal.SoulsBane');

const SURFACE = [3309, 3452];
const ROPE_ATTACHED = 'souls-bane:rope-attached';
const VARBIT = { FEAR_HOLE: 2012, FEAR_KILLS: 2019, BRIDGE: 2020, ROPE: 2032, RAGE: 2036, WATCHED: 2560, CUTSCENE: 542 };
const ANGER_SWORD = 7806, ANGER_MACE = 7808;
const PASSAGE = { TUNNEL: 13882, LIT_HOLE: 13898, LAST_DOOR: 13912, BRIDGE_EXIT: 13933 };

let core, quest, nextIndex = 6100;
const hookErrors = [];
const originalWarn = console.warn, originalError = console.error;

before(async () => {
  console.warn = (...args) => {
    if (String(args[0]).includes('[plugins]') && /failed|threw/i.test(String(args[0]))) hookErrors.push(args.map(String).join(' '));
    originalWarn(...args);
  };
  console.error = (...args) => { hookErrors.push(args.map((a) => a?.stack ?? String(a)).join(' ')); originalError(...args); };
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  require('../plugins/npcs/NpcDialogues.plugin').register(PM.createApi('NpcDialogues'));
  require('../plugins/quests/quests/SoulsBane.Quest')(PM.createApi('Quests'));
  core.RegionManager.loadMapFiles(3310, 3455);
  quest = QuestRuntime.getRegisteredQuests().find((q) => q.key === 'a_souls_bane');
});
after(() => {
  PM.emitServerShutdown({});
  console.warn = originalWarn;
  console.error = originalError;
  assert.deepEqual(hookErrors, [], 'no hidden plugin hook or engine errors');
});

function actor(t, stage) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(nextIndex++);
  p.setUsername('soulsbane' + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(3310, 3453, 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const said = [];
  t.mock.method(p, 'sendMessage', (text) => said.push(text));
  const spawned = [];
  const spawn = PM.spawnNpc;
  t.mock.method(PM, 'spawnNpc', (definition, ...rest) => {
    const npc = spawn.call(PM, definition, ...rest);
    if (npc) spawned.push(npc);
    return npc;
  });
  if (stage > 0) quest.setStage(p, stage);
  if (stage > 1) p.setAttribute(ROPE_ATTACHED, 1);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
    p.setRegistered(false);
  });
  return { p, c, said, spawned, gone: new Set() };
}

const at = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY()];
const stageOf = (f) => quest.getStage(f.p);
const varbit = (f, id) => f.p.getPacketSender().getVarbit(id);
const inCopy = (f) => f.p.getPrivateArea() != null;
const spoken = (f) => f.p.getDialogueManager().isActive();

function tick(f, n = 1) {
  for (let i = 0; i < n; i++) {
    f.c.processTurnPackets();
    core.TaskManager.process();
    f.p.getMovementQueue().beginCycle();
    f.p.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.p.getIndex());
    AreaManager.process(f.p);
    PM.updatePlayerZones(f.p);
    f.p.resetUpdating();
  }
}

async function carryOn(f) {
  const group = f.p.getPacketSender().getChatboxGroupId();
  if (group >= 0) await f.c.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | 5, childIndex: -1 }]);
  tick(f);
}

/** Ticks and continues whatever is said until `done`. */
async function playTo(f, done, limit = 200) {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    await carryOn(f);
  }
  assert.fail(`not reached in ${limit} ticks: stage ${stageOf(f)} at ${at(f)}`);
}

async function enterRift(f) {
  await f.c.dispatch([{ type: 'object_option', id: 13968, x: 3310, y: 3452, clickType: 1 }]);
  tick(f, 10);
}

/** Clicks a room's scenery, wherever the copy has put it, and walks there. */
async function use(f, objectId) {
  const [px, py] = at(f);
  for (let x = px - 40; x <= px + 40; x++) {
    for (let y = py - 40; y <= py + 40; y++) {
      if (!MapObjects.getPrivateArea(f.p, objectId, new core.Location(x, y, 0))) continue;
      await f.c.dispatch([{ type: 'object_option', id: objectId, x, y, clickType: 1 }]);
      for (let i = 0; i < 45 && !f.p.getMovementQueue().isMovementBlocked(); i++) tick(f);
      return;
    }
  }
  assert.fail(`no ${objectId} near ${at(f)}`);
}

/** The creatures of the running room still standing. */
const alive = (f, ...ids) => f.spawned.filter((npc) => ids.includes(npc.getId()) && !f.gone.has(npc) && npc.__questSceneOwner === f.p);

/** The last hitpoint gone, as the engine has it; the kill counts a tick later. False when the creature comes back. */
function kill(f, npc) {
  npc.setHitpoints(0);
  const falls = npc.isDyingFunction() === true;
  if (falls) f.gone.add(npc);
  tick(f);
  return falls;
}

test('the rift needs a rope, which stays attached', async (t) => {
  const f = actor(t, 1);
  await enterRift(f);
  assert.ok(f.said.includes("You can't just jump down there."));
  assert.equal(inCopy(f), false);
  f.p.getInventory().adds(954, 1);
  const rope = f.p.getInventory().getItems().findIndex((item) => item?.getId() === 954);
  await f.c.dispatch([{ type: 'item_on_object', objectId: 13968, x: 3310, y: 3452, itemId: 954, slot: rope, widgetId: 149 << 16 }]);
  tick(f, 4);
  assert.equal(f.p.getInventory().getAmount(954), 0);
  assert.equal(varbit(f, VARBIT.ROPE), 1);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  assert.equal(varbit(f, VARBIT.ROPE), 1, 'still there after a login');
});

test('before the quest the rift sends the player to Launa', async (t) => {
  const f = actor(t, 0);
  await enterRift(f);
  assert.deepEqual(f.said, ['You must be to Launa first.']);
  assert.equal(inCopy(f), false);
});

test('a click that closes a cut scene throws the player out, to watch it again', async (t) => {
  for (const ticks of [8, 20]) { // while the line is held, and while it waits
    const f = actor(t, 1);
    f.p.setAttribute(ROPE_ATTACHED, 1);
    await enterRift(f);
    tick(f, ticks);
    assert.ok(inCopy(f));
    f.p.getPacketSender().sendInterfaceRemoval();
    f.p.getDialogueManager().reset();
    tick(f, 16);
    assert.deepEqual(at(f), SURFACE);
    assert.equal(stageOf(f), 1);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(varbit(f, VARBIT.CUTSCENE), 0);
    await enterRift(f);
    await playTo(f, () => stageOf(f) === 2);
    t.mock.restoreAll();
  }
});

test('a death or teleport on the way down the rope does not land in the rift', async (t) => {
  const f = actor(t, 2);
  await f.c.dispatch([{ type: 'object_option', id: 13968, x: 3310, y: 3452, clickType: 1 }]);
  tick(f, 2);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), true, 'climbing');
  f.p.moveTo(new core.Location(3222, 3218, 0));
  tick(f, 8);
  assert.deepEqual(at(f), [3222, 3218]);
  assert.equal(inCopy(f), false);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
});

test("saves from the old shared rooms come back to the rift, Tolna's included", (t) => {
  for (const [stage, tile, expected] of [[8, [3020, 5200], SURFACE], [10, [3086, 5302], SURFACE], [11, [3086, 5302], SURFACE], [13, [3086, 5302], [3086, 5302]]]) {
    const f = actor(t, stage);
    f.p.setLocation(new core.Location(...tile, 0));
    PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
    assert.deepEqual(at(f), expected, `stage ${stage}`);
    t.mock.restoreAll();
  }
});

test('logging out takes the room and its monsters with it', async (t) => {
  const f = actor(t, 10);
  await enterRift(f);
  const queue = core.World.getAddNPCQueue(); // the world's own tick, which this harness leaves out, registers these
  for (const npc of queue.splice(0)) core.World.getNpcs().add(npc);
  const standing = () => [...core.World.getNpcs(), ...queue].filter((npc) => npc && f.spawned.includes(npc)).length;
  assert.ok(standing() >= 4, 'Brana and three heads');
  PM.callArea(f.p.getArea(), 'leave', f.p, true); // Player.onLogout's order
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  assert.equal(standing(), 0);
  assert.deepEqual(at(f), SURFACE, 'saved beside the rift');
});

test('each stage leads back to its own room', async (t) => {
  for (const [stage, ids] of [[2, [1060]], [4, []], [6, [1067]], [8, [1072]], [9, []], [10, [1075, 1076, 1077]], [11, [1057]]]) {
    const f = actor(t, stage);
    await enterRift(f);
    assert.ok(inCopy(f), `stage ${stage} is in a copy`);
    for (const id of ids) assert.ok(alive(f, id).length, `stage ${stage} holds ${id}`);
    assert.equal(stageOf(f), stage);
    PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
    t.mock.restoreAll();
  }
});

test('only its own weapon hurts an angry beast, and hits fill the rage bar', async (t) => {
  const f = actor(t, 2);
  await enterRift(f);
  const unicorn = alive(f, 1061)[0];
  const hitWith = (weapon, damage) => {
    f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
    let total = damage;
    const splat = { getDamage: () => total, setDamage: (value) => { total = value; } };
    PM.emitCustomEvent('combat:hit-queued', { player: f.p, target: unicorn, hit: { getHits: () => [splat], updateTotalDamage() {}, getTotalDamage: () => total } });
    return total;
  };
  assert.equal(hitWith(ANGER_MACE, 9), 0);
  assert.ok(f.said.includes("I can't deal any damage..."));
  assert.equal(varbit(f, VARBIT.RAGE), 0);
  const dealt = hitWith(ANGER_SWORD, 9);
  assert.ok(dealt > 80 && dealt <= 90, `${dealt} is up to ten times the roll`);
  assert.equal(varbit(f, VARBIT.RAGE), dealt);
  unicorn.setHitpoints(1);
  const killing = hitWith(ANGER_SWORD, 9);
  assert.equal(varbit(f, VARBIT.RAGE), dealt + killing, 'a killing hit counts in full, as recorded');
  for (let i = 0; i < 40 && varbit(f, VARBIT.RAGE) < 1500; i++) hitWith(ANGER_SWORD, 9);
  await playTo(f, () => stageOf(f) === 3);
  await playTo(f, () => !f.p.getMovementQueue().isMovementBlocked() && !spoken(f) && varbit(f, VARBIT.WATCHED) === 1);
  f.p.getInventory().adds(ANGER_MACE, 1);
  await use(f, PASSAGE.TUNNEL);
  await playTo(f, () => stageOf(f) === 4);
  assert.equal(f.p.getInventory().getAmount(ANGER_MACE), 0);
  assert.notEqual(f.p.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId?.(), ANGER_SWORD, 'the weapons stay in the room');
});

test("a rack weapon stays in the room: leaving, and dying, take it", async (t) => {
  const f = actor(t, 2);
  await enterRift(f);
  f.p.getInventory().adds(ANGER_SWORD, 1);
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(ANGER_MACE, 1));
  const drop = { player: f.p, item: new core.Item(ANGER_SWORD, 1), handled: false };
  PM.emitPlayerDeathItemDrop(drop);
  assert.equal(drop.handled, true);
  f.p.moveTo(new core.Location(...SURFACE, 0));
  tick(f, 2);
  assert.equal(f.p.getInventory().getAmount(ANGER_SWORD), 0);
  assert.notEqual(f.p.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId?.(), ANGER_MACE);
  assert.equal(stageOf(f), 2, 'the room starts again');
});

test('five reapers, never twice running from one hole, open the way out of the room of fear', async (t) => {
  const f = actor(t, 4);
  await enterRift(f);
  let last = -1;
  for (let k = 0; k < 5; k++) {
    await playTo(f, () => !spoken(f));
    const hole = varbit(f, VARBIT.FEAR_HOLE);
    assert.notEqual(hole, last);
    last = hole;
    await use(f, 13891 + ((hole + 1) % 6));
    tick(f, 12);
    assert.equal(alive(f, 1066).length, 0, 'nothing in another hole');
    await use(f, 13891 + hole);
    tick(f, 12);
    const [reaper] = alive(f, 1066);
    assert.ok(reaper, `hole ${hole} holds the reaper`);
    kill(f, reaper);
  }
  assert.equal(stageOf(f), 5);
  await playTo(f, () => !f.p.getMovementQueue().isMovementBlocked() && !spoken(f) && varbit(f, VARBIT.WATCHED) === 1);
  await use(f, PASSAGE.LIT_HOLE);
  await playTo(f, () => stageOf(f) === 6);
});

test('illusions take no damage and vanish; five real beasts clear the last door', async (t) => {
  const f = actor(t, 6);
  await enterRift(f);
  const illusion = alive(f, 1068)[0];
  for (let i = 0; i < 12; i++) {
    let total = 7;
    const splat = { getDamage: () => total, setDamage: (value) => { total = value; } };
    PM.emitNpcHitModify(illusion, { getHits: () => [splat], updateTotalDamage() {}, getTotalDamage: () => total });
    assert.equal(total, 0);
    PM.emitCombatHitResolved({ attacker: f.p, target: illusion, hit: {} });
  }
  tick(f, 2);
  assert.ok(f.said.includes('Does this creature really exist?'));
  assert.ok(f.said.includes("That monster wasn't even real!"));
  for (let k = 0; k < 5; k++) {
    const beasts = alive(f, 1067);
    kill(f, beasts[beasts.length - 1]);
    tick(f, 3);
  }
  assert.equal(stageOf(f), 7);
  await playTo(f, () => !f.p.getMovementQueue().isMovementBlocked() && !spoken(f) && varbit(f, VARBIT.WATCHED) === 1);
  await use(f, PASSAGE.LAST_DOOR);
  await playTo(f, () => stageOf(f) === 8);
});

test('a hopeless creature rises twice, and the fifth to stay down brings the bridge', async (t) => {
  const f = actor(t, 8);
  await enterRift(f);
  const creatures = alive(f, 1072);
  assert.equal(creatures.length, 5);
  for (const npc of creatures) {
    for (const next of [1073, 1074]) {
      assert.equal(kill(f, npc), false, 'it comes back');
      tick(f, 2);
      assert.equal(npc.getCurrentDefinition().getId(), next);
      assert.equal(npc.getHitpoints(), npc.getCurrentDefinition().getHitpoints());
    }
    assert.equal(kill(f, npc), true);
  }
  assert.equal(stageOf(f), 9);
  assert.equal(varbit(f, VARBIT.BRIDGE), 1);
  await playTo(f, () => !f.p.getMovementQueue().isMovementBlocked() && !spoken(f));
  await use(f, PASSAGE.BRIDGE_EXIT);
  await playTo(f, () => stageOf(f) === 10, 300);
});

test("Tolna's three heads must all fall before he is human", async (t) => {
  const f = actor(t, 10);
  await enterRift(f);
  for (const [id, stage] of [[1076, 10], [1077, 10], [1075, 11]]) {
    kill(f, alive(f, id)[0]);
    assert.equal(stageOf(f), stage);
  }
});

test("Tolna's heads attack on sight, whatever the player's level or tolerance (#8179); the south one waits for its first hit", async (t) => {
  const { NpcAggression } = require('../dist/game/entity/impl/npc/NpcAggression');
  const f = actor(t, 10);
  await enterRift(f);
  const back = f.p.getLocation();
  f.p.setLocation(new core.Location(back.getX() + 5, back.getY(), 0)); // ten tiles from the side heads
  t.mock.method(f.p.getSkillManager(), 'getCombatLevel', () => 126);
  t.mock.method(f.p.getAggressionTolerance(), 'finished', () => true);
  const heads = [1075, 1076, 1077].map((id) => alive(f, id)[0]);
  assert.ok(heads.every(Boolean), 'all three heads stand');
  t.mock.method(f.p, 'getLocalNpcs', () => heads); // the client's view, which this test does not send
  NpcAggression.process(f.p);
  assert.deepEqual(heads.map((npc) => npc.getCombat().getTarget() === f.p), [true, false, true]);
  PM.emitCombatHitResolved({ attacker: f.p, target: heads[1], hit: {} });
  NpcAggression.process(f.p);
  assert.equal(heads[1].getCombat().getTarget(), f.p);
});

/** Dies as the engine has it: no hitpoints left, and nobody to credit, as with a late poison splat. */
function diesUncredited(npc) {
  npc.setHitpoints(0);
  npc.appendDeath();
}

test('the last two heads can fall together', async (t) => {
  for (const gap of [0, 2, 8]) {
    const f = actor(t, 10);
    await enterRift(f);
    const heads = [1076, 1077, 1075].map((id) => alive(f, id)[0]);
    diesUncredited(heads[0]);
    tick(f, 16);
    diesUncredited(heads[1]);
    tick(f, gap);
    diesUncredited(heads[2]);
    tick(f, 16);
    assert.equal(stageOf(f), 11, `${gap} ticks apart`);
    assert.ok(alive(f, 1057).length, 'Tolna is there to talk to');
    t.mock.restoreAll();
  }
});

test('a monster nobody is credited for still counts, and only once', async (t) => {
  const f = actor(t, 4);
  await enterRift(f);
  await playTo(f, () => !spoken(f));
  await use(f, 13891 + varbit(f, VARBIT.FEAR_HOLE));
  tick(f, 12);
  diesUncredited(alive(f, 1066)[0]);
  tick(f, 30);
  assert.equal(varbit(f, VARBIT.FEAR_KILLS), 1);
});

test('poisoning one head poisons them all', async (t) => {
  const f = actor(t, 10);
  await enterRift(f);
  const [first, ...rest] = [1075, 1076, 1077].map((id) => alive(f, id)[0]);
  core.CombatFactory.poisonEntity(first, 20);
  PM.emitCombatHitResolved({ attacker: f.p, target: first, hit: {} });
  tick(f, 2);
  assert.ok(rest.every((npc) => npc.isPoisoned()));
});

test('a rack weapon saved by a stopped server is gone at the next login', (t) => {
  const f = actor(t, 2);
  f.p.getInventory().adds(ANGER_SWORD, 1);
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(ANGER_MACE, 1));
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  assert.equal(f.p.getInventory().getAmount(ANGER_SWORD), 0);
  assert.notEqual(f.p.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId?.(), ANGER_MACE);
});

test('completing the quest pays the reward once', async (t) => {
  const f = actor(t, 12);
  const points = f.p.getQuestPoints?.();
  const skills = f.p.getSkillManager();
  const xp = () => [core.Skill.DEFENCE, core.Skill.HITPOINTS].map((skill) => skills.getExperience(skill));
  const [defence, hitpoints] = xp();
  quest.complete(f.p);
  assert.equal(stageOf(f), 13);
  assert.equal(f.p.getInventory().getAmount(995), 500);
  assert.deepEqual(xp(), [defence + 500, hitpoints + 500]);
  if (points != null) assert.equal(f.p.getQuestPoints(), points + 1);
  quest.complete(f.p);
  assert.equal(f.p.getInventory().getAmount(995), 500);
});

test('after the quest the rift leads to the training caves', async (t) => {
  const f = actor(t, 13);
  await enterRift(f);
  assert.deepEqual(at(f), [3105, 5280]);
  assert.equal(inCopy(f), false);
});

test("the training beasts stand on walkable ground in Tolna's Rift", () => {
  const rows = spawns.filter((row) => row.id >= 4688 && row.id <= 4695);
  assert.equal(rows.length, 39);
  core.RegionManager.loadMapFiles(3105, 5280);
  for (const { id, x, y } of rows) {
    assert.ok(x >= 3072 && x <= 3135 && y >= 5248 && y <= 5311, `${id} at ${x},${y}`);
    assert.equal(core.RegionManager.blocked(new core.Location(x, y, 0), null), false, `${id} at ${x},${y} is blocked`);
  }
});

test('the journal strikes out what is done and names what is next', () => {
  for (let stage = 1; stage < 13; stage++) {
    const lines = buildJournal(stage);
    assert.ok(lines.every((line) => typeof line === 'string'), `stage ${stage}`);
    assert.equal(lines.filter((line) => !line.startsWith('<str>')).length, 1, `stage ${stage} has one task`);
  }
  assert.ok(buildJournal(13).join().includes('QUEST COMPLETE!'));
  assert.ok(buildJournal(0).join().includes('Launa'));
});
