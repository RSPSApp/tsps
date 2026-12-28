// From server/: node --test tests/blood-moon-manor-fight.test.cjs (after yarn build).
// The Blood Moon Rises' fight in Crombwick Manor against rsprox_transcripts/239/04288.txt (ticks 1491-1654), on a real
// Player, the real map, the real quest plugin and the real task scheduler: the ladder at (3726, 9756, 1) opens a private
// copy at myq6 22 with the five recorded Vyrewatch, the last one down sends 24, the trapdoor leads back, and re-entry
// finds the cleared manor.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
process.env.BROWSER_HOST = '1';
process.env.DISABLE_PLAYER_BOTS = '1';
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');

const STORY = 'quest.the_blood_moon_rises.slepe-story';
const LADDER = 32642;
const TRAPDOOR_OPEN = 32641;
const VYREWATCH = [16125, 16126, 16127, 16128, 16129];
let core;
let quest;
let next = 1;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[3725, 3356], [3727, 9756]]) core.RegionManager.loadMapFiles(x, y);
  require('../plugins/npcs/NpcDialogues.plugin').register(PM.createApi('BloodMoonManorDialogues'));
  require('../plugins/quests/quests/TheBloodMoonRises.Quest')(PM.createApi('BloodMoonManorFight'));
  // The server's order: the monster data loads after the plugins register and before their startup hooks.
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  PM.emitServerStartup({});
  quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === 'the_blood_moon_rises');
});

function login(t, story) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  let connected = true;
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => connected,
    send: () => true, close() { connected = false; }, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  session.setPlayer(p);
  p.setUsername(`manorfight${next++}`);
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(3727, 9756, 1));
  t.mock.method(p, 'onAdd', () => {});
  core.World.getPlayers().add(p);
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  quest.setStage(p, 30);
  p.setAttribute(STORY, story);
  const stages = [];
  const sender = p.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, 'sendVarbit', (id, value, ...rest) => {
    if (id === 15464) stages.push(value);
    return sendVarbit(id, value, ...rest);
  });
  t.after(() => {
    if (p.isRegistered()) { p.requestLogout(); core.World.process(); }
    core.TaskManager.cancelTasks(p);
    core.World.unregisterPlayerPosition(p);
  });
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
      core.World.processCycle++;
      core.TaskManager.process();
      if (p.getMovementQueue().hasPendingWork()) p.getMovementQueue().process();
      p.setNeedsPlacement(false);
      p.resetUpdating?.();
    }
  };
  return { p, tick, stages };
}

const xyz = (p) => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
const sceneNpcs = (p) => [...core.World.getNpcs()].filter((npc) => npc?.__questSceneOwner === p);
const click = (p, id, clickType = 1, at = [3726, 9756, 1]) => PM.emitObjectInteraction({
  player: p, object: new core.GameObject(id, new core.Location(...at), 10, 0, null), objectId: id, clickType, handled: false });
const sourceOf = (p) => { const a = p.getArea(); return [a.toSource(p.getLocation()).getX(), a.toSource(p.getLocation()).getY()]; };

test('the ladder opens the manor copy at 22 with the five recorded Vyrewatch, the clear sends 24, the trapdoor leads out and re-entry finds it cleared', (t) => {
  const { p, tick, stages } = login(t, { royClue: true, ivanFollowing: true });
  assert.equal(click(p, LADDER), true, 'the quest takes the ladder');
  tick(2);
  assert.equal(p.getArea() === null, true, 'still in the tunnel while the fade plays');
  tick(1);
  const copy = p.getArea();
  assert.ok(copy && copy.isMulti(), 'a multi-combat private copy');
  assert.deepEqual(sourceOf(p), [3725, 3356], 'the recorded landing');
  assert.equal(p.getLocation().getZ(), 0);
  assert.equal(p.getAttribute(STORY).manorEntered, true);
  assert.equal(stages.at(-1), 22);
  const foes = sceneNpcs(p).filter((npc) => VYREWATCH.includes(npc.getId()));
  assert.deepEqual(foes.map((npc) => npc.getId()).sort(), VYREWATCH);
  const at = (id) => { const n = foes.find((npc) => npc.getId() === id); return [copy.toSource(n.getLocation()).getX(), copy.toSource(n.getLocation()).getY()]; };
  assert.deepEqual(at(16127), [3727, 3354]);
  assert.deepEqual(at(16129), [3734, 3356]);
  assert.ok(sceneNpcs(p).some((npc) => npc.getId() === 15863) && sceneNpcs(p).some((npc) => npc.getId() === 15884), 'Ivan and Veliaf fight');

  for (const foe of foes.slice(0, 4)) PM.emitNpcDeath({ npc: foe, killer: p });
  assert.notEqual(stages.at(-1), 24, 'not clear while one stands');
  PM.emitNpcDeath({ npc: foes[4], killer: p });
  assert.equal(stages.at(-1), 24);
  tick(5);
  const done = sceneNpcs(p).filter((npc) => npc.getId() === 15864 || npc.getId() === 15885);
  assert.equal(done.length, 2, 'both change to their talkable forms');
  assert.deepEqual(done.map((npc) => [npc.getId(), copy.toSource(npc.getLocation()).getX(), copy.toSource(npc.getLocation()).getY()]).sort(),
    [[15864, 3730, 3358], [15885, 3731, 3359]]);

  assert.equal(click(p, TRAPDOOR_OPEN, 1, [3726, 3356, 0]), true);
  tick(5);
  assert.equal(p.getArea() === null, true);
  assert.deepEqual(xyz(p), [3727, 9756, 1], 'back in the tunnel');
  assert.equal(sceneNpcs(p).length, 0, 'the copy and its actors are gone');

  assert.equal(click(p, LADDER), true, 'the cleared manor can be entered again');
  tick(5);
  assert.deepEqual(sourceOf(p), [3725, 3356]);
  assert.equal(sceneNpcs(p).filter((npc) => VYREWATCH.includes(npc.getId())).length, 0, 'no Vyrewatch come back');
  assert.equal(sceneNpcs(p).filter((npc) => npc.getId() === 15864 || npc.getId() === 15885).length, 2, 'Veliaf and Ivan wait to be talked to');
  assert.equal(stages.at(-1), 24);
});

test('leaving a fight half won by logging out lands in the tunnel', (t) => {
  const { p, tick, stages } = login(t, { royClue: true, ivanFollowing: true });
  click(p, LADDER);
  tick(5);
  assert.ok(p.getArea());
  p.requestLogout();
  core.World.process();
  assert.equal(p.isRegistered(), false);
  assert.deepEqual(xyz(p), [3727, 9756, 1], 'saved at the tunnel, not in the copy');
  assert.equal(p.getAttribute(STORY).manorEnemiesDefeated, undefined);
  assert.equal(stages.at(-1), 22);
});

test('the ladder is the map\'s for a player the quest has no fight for', (t) => {
  const { p } = login(t, { ivanFollowing: true });
  assert.equal(click(p, LADDER), false, 'no clue yet: the generic ladder answers');
  const done = login(t, { royClue: true, ivanFollowing: true, manorComplete: true });
  assert.equal(click(done.p, LADDER), false, 'Ivan has gone: the generic ladder answers');
});

test('a player who stays where they land is hit: Ivan and Veliaf walk off as recorded and a Vyrewatch comes through', (t) => {
  const { p } = login(t, { royClue: true, ivanFollowing: true });
  p.setAutoRetaliate(false);
  click(p, LADDER);
  for (let i = 0; i < 8 && !sceneNpcs(p).length; i++) core.World.process();
  const all = sceneNpcs(p), copy = p.getArea();
  const at = (npc) => { const tile = copy.toSource(npc.getLocation()); return [tile.getX(), tile.getY()]; };
  const allies = [15863, 15884].map((id) => all.find((npc) => npc.getId() === id));
  const seen = [allies.map(at)];
  const foes = all.filter((npc) => VYREWATCH.includes(npc.getId())), hunter = foes.find((npc) => npc.getId() === 16128), hunt = [];
  for (let i = 0; i < 6; i++) { core.World.process(); if (i < 3) seen.push(allies.map(at)); hunt.push(at(hunter)); }
  // rsprox 239/04288, ticks 1497-1503.
  assert.deepEqual(seen, [[[3726, 3357], [3731, 3359]], [[3727, 3357], [3731, 3358]], [[3728, 3357], [3732, 3357]], [[3728, 3357], [3733, 3356]]]);
  assert.deepEqual(hunt, [[3727, 3360], [3727, 3359], [3727, 3358], [3727, 3357], [3726, 3357], [3725, 3357]]);
  // The other three stand where they were placed until 1505 (16127), 1520 (16126) and, ours, 1520 (16129).
  const after = () => foes.filter((npc) => npc.getCombat().getTarget() === p).map((npc) => npc.getId()).sort();
  const waiting = () => [16126, 16127, 16129].map((id) => at(foes.find((npc) => npc.getId() === id)));
  const hurt = () => { const was = p.getHitpoints() < 99; p.setHitpoints(99); return was; };
  assert.deepEqual(after(), [16125, 16128]);
  assert.deepEqual(waiting(), [[3733, 3359], [3727, 3354], [3734, 3356]]);
  let struck = hurt();
  for (let i = 6; i < 9; i++) { core.World.process(); struck = hurt() || struck; }
  assert.deepEqual(after(), [16125, 16127, 16128]);
  assert.deepEqual([waiting()[0], waiting()[2]], [[3733, 3359], [3734, 3356]]);
  for (let i = 9; i < 24; i++) { core.World.process(); struck = hurt() || struck; }
  assert.deepEqual(after(), VYREWATCH);
  for (let i = 0; i < 120 && !struck; i++) { core.World.process(); struck = hurt(); }
  assert.ok(struck, 'hurt without having moved');
  assert.deepEqual(sourceOf(p), [3725, 3356]);
});

test('the Vyrewatch have the cache\'s levels and the recorded hitpoints and speed, not the level 87 ones\'', () => {
  for (const id of VYREWATCH) {
    const definition = core.NpcDefinition.forId(id);
    assert.deepEqual([definition.getHitpoints(), definition.getAttackSpeed(), definition.getMaxHit(), ...definition.getStats().slice(0, 3)],
      [90, 4, 10, 105, 86, 75], String(id));
  }
});

test('a player moved away during the climb is not brought to the manor', (t) => {
  const { p, tick } = login(t, { royClue: true, ivanFollowing: true });
  click(p, LADDER);
  tick(2);
  p.moveTo(new core.Location(3727, 9750, 1));
  tick(4);
  assert.deepEqual(xyz(p), [3727, 9750, 1]);
  assert.equal(p.getArea() === null, true);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
});

test('Ivan follows through the tunnel until he has left the manor for Paterdomus', (t) => {
  const ivans = (p) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === p && npc.getId() === core.NpcIdentifiers.IVAN_STROM_4).length;
  const { p } = login(t, { royClue: true, ivanFollowing: true });
  PM.emitPlayerProcess({ player: p });
  assert.equal(ivans(p), 1);
  p.setAttribute(STORY, { ...p.getAttribute(STORY), manorEntered: true, manorEnemiesDefeated: true, manorComplete: true });
  PM.emitPlayerProcess({ player: p });
  assert.equal(ivans(p), 0);
});
