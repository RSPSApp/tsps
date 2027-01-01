// From server/: node --test tests/tzhaar-fight-cave.test.cjs (after yarn build).
//
// The TzHaar Fight Cave against the OSRS Wiki (TzHaar_Fight_Cave, Karamja_Diary): no cooldown before
// going back in, double Tokkul and the once-a-day resurrection with the Elite Karamja Diary, and
// the Jad Slayer task and pet.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, beforeEach, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const core = PluginManager.getCoreApi();

let Plugin, Resurrection, hooks, events, diaryElite, onTaskAnswer, spawnNpc;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  Plugin = require('../plugins/minigames/TzhaarFightCaves.plugin');
  Resurrection = require('../plugins/minigames/tzhaar/Resurrection.TzhaarFightCaves');
  hooks = { process: ({ player }) => player.getArea()?.process(player) };
  const api = new Proxy({
    core,
    persistAttribute: () => {},
    emitCustomEvent(name, event) {
      events.push([name, event]);
      if (name === 'diary:is-complete') event.complete = diaryElite;
      if (name === 'diary:tokkul' && diaryElite) event.amount *= 2;
      if (name === 'slayer:on-task') event.onTask = onTaskAnswer === true;
    },
    spawnNpc: (definition) => spawnNpc(definition),
    onObjectFirstClick: (id, handler) => { hooks.enter = hooks.enter ?? handler; },
    onObjectSecondClick: (id, handler) => { hooks.leave = handler; },
    onPlayerBeforeDeath: (handler) => {
      const earlier = hooks.beforeDeath;
      hooks.beforeDeath = (event) => { earlier?.(event); handler(event); };
    },
    onPlayerLogin: (handler) => { hooks.login = handler; (hooks.playerLogins ??= []).push(handler); },
    onPlayerLogout: (handler) => { hooks.logout = handler; },
    onPlayerDeath: (handler) => { hooks.death = handler; },
    onNpcDeath: (handler) => { hooks.npcDeath = handler; },
    onServerShutdown: (handler) => { hooks.shutdown = handler; },
    onCombatHitResolved: (handler) => { (hooks.hitResolved ??= []).push(handler); },
    onCanLogout: (handler) => { hooks.canLogout = handler; },
    onCustomEvent: (name, handler) => {
      ((hooks.custom ??= {})[name] ??= []).push(handler);
      if (name === 'npc-drops:tertiary-chance') hooks.tertiary = [handler];
    },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Plugin.register(api);
  // The fake player records the walks it is sent on; real NPCs walk.
  const walk = core.PathFinder.calculateWalkRoute;
  core.PathFinder.calculateWalkRoute = (mobile, x, y) => (mobile.walks ? mobile.walks.push([x, y]) : walk.call(core.PathFinder, mobile, x, y));
});

beforeEach(() => {
  events = [];
  diaryElite = false;
  spawnNpc = () => null;
});

const loc = (x, y) => new core.Location(x, y, 0);

/**
 * NPCs that stay "in the world" until the test says their body is gone: the cave counts a monster until then, as live
 * does (its death animation over), so a test kills one in two steps, its hitpoints to 0, then gone(npc).
 */
function liveNpcs() {
  const list = [];
  const live = new Set();
  const spawn = ({ id, x, y }) => {
    const npc = core.NPC.create(id, loc(x, y));
    npc.isRegistered = () => live.has(npc);
    // The engine's death (its task, its death event) stays out: the test sends the death event itself.
    npc.appendDeath = () => {};
    live.add(npc);
    list.push(npc);
    return npc;
  };
  const gone = (...npcs) => npcs.forEach((npc) => live.delete(npc));
  return { list, spawn, gone };
}

function fakePlayer() {
  let tile = loc(2438, 5168);
  let area = null;
  const inventory = [];
  const player = {
    messages: [], attributes: {}, levels: {}, sent: [], queue: 0, poison: 1, dialogues: [],
    walks: [], animations: [], jingles: [], areaSounds: [], graphics: [], viewDistance: null,
    getUsername: () => 'caveqa',
    performAnimation: (animation) => player.animations.push(animation.getId?.() ?? animation.id),
    setNpcViewDistance: (distance) => { player.viewDistance = distance; },
    getLocation: () => tile,
    moveTo: (to) => { tile = to; },
    isPlayer: () => true,
    isNpc: () => false,
    isRegistered: () => true,
    getIndex: () => 1,
    getAsPlayer: () => player,
    getArea: () => area,
    setArea: (value) => { area = value; },
    sendMessage: (m) => player.messages.push(m),
    getAttribute: (k) => player.attributes[k],
    setAttribute: (k, v) => { player.attributes[k] = v; },
    setPoisonDamage: (v) => { player.poison = v; },
    setVenomed() {},
    dialogueOwner: undefined,
    getDialogueManager: () => ({
      startDialogues: (chain, owner) => { player.dialogues.push(chain); player.dialogueOwner = owner; },
      getOwner: () => player.dialogueOwner,
    }),
    /** Its continue clicked, or closed by a click elsewhere. */
    closeDialogue: () => { player.dialogueOwner = undefined; },
    getSkillManager: () => ({
      getCurrentLevel: () => 1,
      getMaxLevel: (skill) => (skill === core.Skill.HITPOINTS ? 99 : 70),
      setCurrentLevels: (skill, level) => { player.levels[skill.getName()] = level; },
    }),
    varbits: new Map(),
    loggedOut: 0,
    getSession: () => ({ logout: () => { player.loggedOut++; } }),
    getPacketSender: () => ({
      sendSkill: (skill) => player.sent.push(skill.getName()),
      sendVarbit: (id, value) => player.varbits.set(id, value),
      sendJingle: (id) => player.jingles.push(id),
      sendAreaSound: (...sound) => player.areaSounds.push(sound),
      sendGlobalGraphic: (graphic, at) => player.graphics.push([graphic.id, at.getX(), at.getY()]),
    }),
    getCombat: () => ({ reset() {}, getHitQueue: () => ({ clear: () => { player.queue = 0; } }) }),
    getInventory: () => ({
      contains: (id) => inventory.includes(id),
      getFreeSlots: () => 28,
      getAddableAmount: item => item.getAmount(),
      adds: (id, amount) => inventory.push([id, amount]),
    }),
    inventory,
  };
  return player;
}

// Send the actual NpcDialogue so a cache override of the requested animation is visible here too.
function assertMejJalAnimation(player, expected) {
  const line = player.dialogues.at(-1).getDialogues().get(0);
  const animations = [];
  const sender = {
    sendTypedMessage() {},
    sendChatboxInterface() { return this; },
    sendNpcHeadOnInterface() { return this; },
    sendInterfaceAnimation(component, id) { animations.push([component, id]); return this; },
    sendString() { return this; },
    sendClientScript() { return this; },
    sendInterfaceFlagsRange() { return this; },
  };
  assert.equal(line.getNpcId(), 2180);
  line.send({ getPacketSender: () => sender });
  assert.deepEqual(animations, [[(231 << 16) | 2, expected]]);
}

/** In through the entrance, the entry line closed: wave 1 is up, 6 ticks in (no sooner, as recorded). */
function enterAndStart(player, step) {
  hooks.enter({ player });
  step();
  player.closeDialogue();
  for (let i = 0; i < 5; i++) step();
}

/** A hit on Jad by the player, as combat resolves it (queued, so his hitpoints are still those before it). */
function hitJad(player, jad) {
  for (const handler of hooks.hitResolved) handler({ attacker: player, target: jad, hit: {} });
}

test('logout mid-wave: the first click asks to pause (in red, varbit 1548), a second click in that wave goes through (Wiki)', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { list, spawn } = liveNpcs();
  spawnNpc = spawn;
  const player = fakePlayer();
  enterAndStart(player, () => { cycle++; hooks.process({ player }); });
  assert.equal(list.length, 1, 'control: wave 1 is up');
  const first = { player, allow: true };
  hooks.canLogout(first);
  assert.equal(first.allow, false);
  assert.equal(first.reason, '<col=ef1020>Your logout request has been received. The minigame will be paused at the end of this wave.'
    + '<br><col=ef1020>If you try to log out before that, you will have to repeat this wave.');
  assert.equal(player.varbits.get(1548), 1);
  const second = { player, allow: true };
  hooks.canLogout(second);
  assert.equal(second.allow, true, 'the second click logs out, restarting this wave');
  assert.equal(player.attributes['tzhaar:fight-cave-wave'], 1, 'the saved wave is the one logged out in');
});

test('with Jad down every logout click waits for the exit, which pays the cape and Tokkul, then logs out (#4704 review)', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { list: spawned, spawn, gone } = liveNpcs();
  spawnNpc = spawn;
  const player = fakePlayer();
  player.attributes['tzhaar:fight-cave-wave'] = 63;
  player.moveTo(loc(2400, 5088));
  hooks.login({ player });
  player.closeDialogue();
  let jad = null;
  for (let i = 0; i < 20 && !jad; i++) { cycle++; hooks.process({ player }); jad = spawned.find((npc) => npc.getId() === core.NpcIdentifiers.TZTOK_JAD); }
  assert.ok(jad, 'Jad spawns on wave 63');
  assert.equal(jad.getCombat().getAttackDelay(), 4, 'recorded: his first attack 4 ticks after he spawns');
  const kills = () => events.filter(([name]) => name === 'combat-achievements:kill');
  jad.setHitpoints(0);
  cycle++; hooks.process({ player });
  const fell = cycle;
  assert.equal(kills().length, 0, 'not counted on the killing hit');
  cycle++; hooks.process({ player });
  assert.equal(kills().length, 1, 'recorded: the kill counted (and its line sent) with his death animation, a tick on');
  kills()[0][1].announce(7);
  assert.equal(player.messages.at(-1), 'Your TzTok-Jad kill count is: <col=ff0000>7</col>.');
  for (const click of [1, 2, 3]) {
    const event = { player, allow: true };
    hooks.canLogout(event);
    assert.equal(event.allow, false, `click ${click} waits for the exit`);
  }
  assert.equal(player.attributes['tzhaar:fight-cave-wave'], 63);
  for (let i = 0; i < 5; i++) { cycle++; hooks.process({ player }); }
  const centre = core.Projectile.centreOf(jad);
  assert.deepEqual(player.graphics, [[453, centre.getX(), centre.getY()]], 'his death graphic, 4 ticks after the killing hit');
  assert.equal(player.inventory.length, 0, 'still in the cave while his body is there');
  gone(jad);
  cycle++; hooks.process({ player });
  assert.deepEqual(player.animations, [862], 'the player cheers as his body goes');
  for (let i = 0; i < 2; i++) { cycle++; hooks.process({ player }); }
  assert.equal(player.inventory.length, 0, 'the exit is 3 ticks after');
  cycle++; hooks.process({ player });
  assert.equal(cycle - fell, 10, 'out 10 ticks after the killing hit, as recorded');
  assert.ok(player.jingles.includes(76), 'with the jingle');
  assertMejJalAnimation(player, 569);
  assert.ok(player.inventory.some(([id]) => id === core.ItemIdentifiers.FIRE_CAPE), 'the Fire cape is paid');
  assert.ok(player.inventory.some(([id]) => id === core.ItemIdentifiers.TOKKUL), 'and the Tokkul');
  assert.equal(player.attributes['tzhaar:fight-cave-wave'], null, 'no wave left to resume');
  assert.equal(player.loggedOut, 1, 'then the requested logout');
  assert.equal(player.varbits.get(1548), 0);
  assert.equal(kills().length, 1, 'not counted again on leaving');
});

test('the healers come with the first hit on Jad (a 0 too) once he is under 150, not with the hit that takes him there', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { list: spawned, spawn } = liveNpcs();
  spawnNpc = spawn;
  const player = fakePlayer();
  player.attributes['tzhaar:fight-cave-wave'] = 63;
  player.moveTo(loc(2400, 5088));
  hooks.login({ player });
  player.closeDialogue();
  let jad = null;
  for (let i = 0; i < 20 && !jad; i++) { cycle++; hooks.process({ player }); jad = spawned.find((npc) => npc.getId() === core.NpcIdentifiers.TZTOK_JAD); }
  const healers = () => spawned.filter((npc) => npc.getId() === core.NpcIdentifiers.YT_HURKOT);
  // Recorded: 167 (health bar 20/30), a hit of 25 took him to 142 (17/30); the next hit, a 0, brought them.
  jad.setHitpoints(167);
  hitJad(player, jad);
  jad.setHitpoints(142);
  for (let i = 0; i < 5; i++) { cycle++; hooks.process({ player }); }
  assert.equal(healers().length, 0, 'not with the hit that took him under 150, nor while no hit lands');
  hitJad(player, jad);
  assert.deepEqual(healers().map((npc) => [npc.getLocation().getX(), npc.getLocation().getY()]),
    [[2417, 5080], [2379, 5105], [2379, 5071], [2403, 5071]], 'all four on the hit that lands next');
  hitJad(player, jad);
  assert.equal(healers().length, 4, 'once');
  hooks.leave({ player });
});

// Recorded (rev 243, two live runs): the requested logout's wave ends as usual, its jingle on the tick the next wave
// would have come, "The Fight Cave has been paused. You may now log out." the tick after, and no wave comes; the
// player logs out when they choose.
test('a requested logout pauses the cave at the end of the wave; no wave comes until the player logs out', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { list: npcs, spawn, gone } = liveNpcs();
  spawnNpc = spawn;
  const player = fakePlayer();
  const tick = () => { cycle++; hooks.process({ player }); };
  enterAndStart(player, tick);
  assert.equal(npcs.length, 1, 'control: wave 1 is up');
  hooks.canLogout({ player, allow: true });
  npcs[0].setHitpoints(0);
  tick();
  gone(npcs[0]);
  tick();
  assert.deepEqual(player.jingles, [76], 'the wave jingle as the body goes');
  assert.equal(player.messages.at(-1).includes('logout request'), false, 'control: the request line is not repeated');
  tick();
  assert.equal(player.messages.at(-1), '<col=ef1020>The Fight Cave has been paused. You may now log out.', 'the tick after');
  for (let i = 0; i < 50; i++) tick();
  assert.equal(npcs.length, 1, 'no wave while paused');
  assert.equal(player.messages.filter((m) => m.includes('paused. You may')).length, 1, 'said once');
  assert.equal(player.loggedOut, 0, 'not logged out by the cave');
  assert.equal(player.varbits.get(1548), 1, 'the request stands');
  assert.equal(player.attributes['tzhaar:fight-cave-wave'], 2, 'the next wave is saved');
  const out = { player, allow: true };
  hooks.canLogout(out);
  assert.equal(out.allow, true, 'paused: the logout goes straight through');
  hooks.leave({ player });
});

// Recorded (rev 243): back in, the player is in the middle with "You're on your own now" up again, and the saved wave
// came as its continue was clicked.
test('logging back in puts the player in the middle behind the entry line; the saved wave comes when it closes', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { list: npcs, spawn } = liveNpcs();
  spawnNpc = spawn;
  const player = fakePlayer();
  player.attributes['tzhaar:fight-cave-wave'] = 2;
  player.attributes['tzhaar:fight-cave-rotation'] = 13; // the recorded run's: entered at 03:14 UTC, rotation 9
  player.moveTo(loc(2400, 5088));
  const skip = { player, skip: false };
  for (const handler of hooks.custom['welcome-screen:skip']) handler(skip);
  assert.equal(skip.skip, true, 'no welcome screen');
  hooks.login({ player });
  assert.equal(player.dialogueOwner, undefined, 'the line waits for the game frame');
  for (const handler of hooks.custom['player:bootstrap-complete']) handler({ player });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2400, 5088]);
  assert.equal(player.dialogueOwner !== undefined, true, 'the entry line is up');
  for (let i = 0; i < 30; i++) { cycle++; hooks.process({ player }); }
  assert.equal(npcs.length, 0, 'no wave while it is up');
  assert.deepEqual(player.walks, [], 'no walk-in on a resume');
  const out = { player, allow: true };
  hooks.canLogout(out);
  assert.equal(out.allow, true, 'no wave yet: a logout goes straight through');
  player.closeDialogue();
  cycle++; hooks.process({ player });
  assert.equal(player.messages.at(-1), '<col=ef1020>Wave: 2</col>', 'the saved wave the tick it closes');
  assert.deepEqual(npcs.map((npc) => [npc.getLocation().getX(), npc.getLocation().getY()]), [[2418, 5081], [2378, 5071]],
    'recorded: wave 2 on the south-east and south-west points');
  assert.deepEqual(player.jingles, [], 'no jingle for the first wave back');
  hooks.leave({ player });
});

test('the entry line closed early: wave 1 still waits 6 ticks from being put in (recorded)', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { list: npcs, spawn } = liveNpcs();
  spawnNpc = spawn;
  const player = fakePlayer();
  const tick = () => { cycle++; hooks.process({ player }); };
  hooks.enter({ player });
  assertMejJalAnimation(player, 615);
  // Live: the line up on tick 60, closed by a walk click on 63, wave 1 on 66; up on 12, closed on 17, wave 1 on 18.
  for (let i = 0; i < 3; i++) tick();
  player.closeDialogue();
  tick();
  tick();
  assert.equal(npcs.length, 0, 'nothing 5 ticks in');
  tick();
  assert.deepEqual(npcs.map((npc) => npc.getId()), [core.NpcIdentifiers.TZ_KIH_3], 'wave 1 6 ticks in');
  assert.equal(player.messages.at(-1), '<col=ef1020>Wave: 1</col>');
  hooks.leave({ player });
});

test('logged back in, the entry line closed early: the saved wave waits 11 ticks from the login (recorded)', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { list: npcs, spawn } = liveNpcs();
  spawnNpc = spawn;
  const player = fakePlayer();
  player.attributes['tzhaar:fight-cave-wave'] = 2;
  player.attributes['tzhaar:fight-cave-rotation'] = 0;
  player.moveTo(loc(2400, 5088));
  hooks.login({ player });
  for (const handler of hooks.custom['player:bootstrap-complete']) handler({ player });
  const tick = () => { cycle++; hooks.process({ player }); };
  assertMejJalAnimation(player, 615);
  // Two live log-ins: the line closed by a walk click 5 ticks in, wave 2 came 11 ticks in.
  for (let i = 0; i < 5; i++) tick();
  player.closeDialogue();
  for (let i = 0; i < 5; i++) tick();
  assert.equal(npcs.length, 0, 'nothing 10 ticks in');
  tick();
  assert.equal(player.messages.at(-1), '<col=ef1020>Wave: 2</col>', 'wave 2 11 ticks in');
  assert.equal(npcs.length, 2);
  hooks.leave({ player });
});

test('a logout request cleared by leaving the cave resets varbit 1548 (#4704 review)', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  spawnNpc = liveNpcs().spawn;
  const player = fakePlayer();
  enterAndStart(player, () => { cycle++; hooks.process({ player }); });
  hooks.canLogout({ player, allow: true });
  assert.equal(player.varbits.get(1548), 1);
  hooks.leave({ player });
  assert.equal(player.varbits.get(1548), 0);
  assert.equal(player.loggedOut, 0, 'leaving is not a logout');
});

test('entering: put on 2411,5114 and run to 2399,5089, wave 1 when the entry line closes; each later wave as the last body goes, with its jingle, past a split', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { list: npcs, spawn, gone } = liveNpcs();
  spawnNpc = spawn;
  const player = fakePlayer();
  const tick = (count) => {
    for (let i = 0; i < count; i++) {
      cycle++;
      hooks.process({ player });
    }
  };
  hooks.enter({ player });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2411, 5114]);
  assert.equal(player.viewDistance, 64, 'the whole cave in view');
  assert.equal(player.dialogueOwner !== undefined, true, '"You\'re on your own now" is up');
  tick(1);
  assert.deepEqual(player.walks, [[2399, 5089]], 'sent to 2399,5089 from the next tick');
  const out = { player, allow: true };
  hooks.canLogout(out);
  assert.equal(out.allow, true, 'no wave yet: a logout goes straight through');
  tick(30);
  assert.equal(npcs.length, 0, 'no wave while the line is up');
  const started = () => events.filter(([name]) => name === 'fight-caves:wave-started').map(([, event]) => event.wave);
  assert.deepEqual(started(), [], 'nor is the attempt counted');
  player.closeDialogue();
  tick(1);
  assert.deepEqual(npcs.map((npc) => npc.getId()), [core.NpcIdentifiers.TZ_KIH_3], 'wave 1 the tick it closes');
  assert.equal(player.messages.at(-1), '<col=ef1020>Wave: 1</col>');
  assert.deepEqual(started(), [1], "the Karamja Diary's attempt comes with the line");
  assert.deepEqual(player.jingles, [], 'no jingle for the first wave');
  npcs[0].setHitpoints(0);
  tick(4);
  assert.equal(npcs.length, 1, 'its body still counts');
  gone(npcs[0]);
  tick(1);
  const wave2 = npcs.slice(1);
  assert.deepEqual(wave2.map((npc) => npc.getId()), [core.NpcIdentifiers.TZ_KIH_3, core.NpcIdentifiers.TZ_KIH_4], 'wave 2 the tick it went, the second its twin');
  assert.deepEqual(player.jingles, [76]);
  assert.equal(player.messages.at(-1), '<col=ef1020>Wave: 2</col>');

  for (const npc of wave2) {
    npc.getCombat().reset();
    npc.setHitpoints(5);
    // One hitpoint per 100-tick regen clock (NPC.process).
    for (let i = 0; i < 100; i++) npc.process();
    assert.equal(npc.getHitpoints(), 6, 'living idle NPCs still regenerate');
    npc.setHitpoints(0);
    npc.process(); // NPCs process before the player's wave check in World.process.
  }
  gone(...wave2);
  tick(1);
  const tzKek = npcs.at(-1);
  assert.equal(tzKek.getId(), core.NpcIdentifiers.TZ_KEK_3, 'wave 3 spawns its level-45 Tz-Kek');
  assert.ok(wave2.every((npc) => npc.getHitpoints() === 0), 'dying NPCs stay at zero hitpoints');
  tzKek.setHitpoints(0);
  tick(2);
  assert.equal(npcs.at(-1), tzKek, 'no split while its body is there');
  const at = tzKek.getLocation();
  gone(tzKek);
  tick(1);
  const children = npcs.slice(-2);
  assert.deepEqual(children.map((npc) => npc.getId()), [core.NpcIdentifiers.TZ_KEK_5, core.NpcIdentifiers.TZ_KEK_5]);
  for (const child of children) {
    const dx = child.getLocation().getX() - at.getX();
    const dy = child.getLocation().getY() - at.getY();
    assert.ok(dx >= -1 && dx <= 2 && dy >= -1 && dy <= 2, `on its footprint or the ring round it: ${dx},${dy}`);
  }
  assert.deepEqual(player.areaSounds, [[2214, at.getX(), at.getY(), 0, 1, 0, 5]], 'pop1 from its tile');
  tick(6);
  assert.equal(player.getAttribute('tzhaar:fight-cave-wave'), 3, 'the split monsters still hold the wave');
  children.forEach((npc) => npc.setHitpoints(0));
  gone(...children);
  tick(1);
  assert.equal(player.getAttribute('tzhaar:fight-cave-wave'), 4);
  assert.deepEqual(npcs.slice(-2).map((npc) => npc.getId()), [core.NpcIdentifiers.TZ_KEK_3, core.NpcIdentifiers.TZ_KIH_3]);
  assert.deepEqual(player.jingles, [76, 76, 76]);
  hooks.leave({ player });
  assert.equal(player.viewDistance, null, 'the world\'s view distance back on leaving');
});

test('wave 63 says "Final Challenge!" after its wave line', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  spawnNpc = liveNpcs().spawn;
  const player = fakePlayer();
  Plugin.setNextWave({ player, parts: ['fightcavewave', '63'] });
  enterAndStart(player, () => { cycle++; hooks.process({ player }); });
  assertMejJalAnimation(player, 614);
  assert.deepEqual(player.messages.slice(-2), ['<col=ef1020>Wave: 63</col>', '<col=ef1020>Final Challenge!</col>']);
  hooks.leave({ player });
});

// The recorded run's spawns, wave by wave: its rotation is 3 (wave 1 on the south-west point, wave 2 south-east and
// south). Monsters by kind: h Tz-Kih, e Tz-Kek, x Tok-Xil, m Yt-MejKot, k Ket-Zek, j TzTok-Jad.
const RECORDED_SPAWNS = {
  1: [['h', 2378, 5071]],
  2: [['h', 2418, 5081], ['h', 2403, 5071]],
  4: [['h', 2398, 5086], ['e', 2378, 5106]],
  12: [['h', 2398, 5086], ['x', 2418, 5081], ['h', 2378, 5106], ['e', 2378, 5071]],
  27: [['e', 2398, 5086], ['m', 2418, 5081], ['h', 2378, 5106], ['x', 2378, 5071], ['h', 2378, 5071]],
  58: [['m', 2398, 5086], ['h', 2418, 5081], ['x', 2378, 5106], ['k', 2378, 5071], ['e', 2378, 5071], ['h', 2403, 5071]],
  62: [['k', 2418, 5081], ['k', 2403, 5071]],
};

test('spawns stand on the recorded tiles, Jad on wave 62\'s second Ket-Zek', () => {
  const N = core.NpcIdentifiers;
  const kind = new Map([[N.TZ_KIH_3, 'h'], [N.TZ_KIH_4, 'h'], [N.TZ_KEK_3, 'e'], [N.TZ_KEK_4, 'e'], [N.TOK_XIL_4, 'x'], [N.TOK_XIL_5, 'x'],
    [N.YT_MEJKOT, 'm'], [N.YT_MEJKOT_2, 'm'], [N.KET_ZEK, 'k'], [N.KET_ZEK_2, 'k']]);
  const sorted = (list) => list.map((entry) => entry.join(',')).sort();
  for (const [wave, recorded] of Object.entries(RECORDED_SPAWNS)) {
    const ours = Plugin.waveSpawns(Number(wave), 3).map(({ id, at }) => [kind.get(id), at.x, at.y]);
    assert.deepEqual(sorted(ours), sorted(recorded), `wave ${wave}`);
  }
  assert.deepEqual(Plugin.jadSpawn(3), { x: 2403, y: 5071 }, 'recorded: Jad on 2403,5071');
});

// Wiki (TzHaar Fight Cave/Rotations): each rotation's waves 1 to 3, by the minute of its 16-minute UTC cycle (the
// rotation gadget's order; rotation 4 holds minutes 0 and 15).
const WIKI_ROTATIONS = [
  [0, 4, 'NW', 'C S', 'S'], [1, 2, 'C', 'S SE', 'SE'], [2, 9, 'S', 'SE SW', 'SW'], [3, 11, 'SE', 'SW C', 'C'],
  [4, 13, 'SW', 'C NW', 'NW'], [5, 1, 'C', 'NW SW', 'SW'], [6, 6, 'NW', 'SW SE', 'SE'], [7, 15, 'SW', 'SE S', 'S'],
  [8, 10, 'SE', 'S NW', 'NW'], [9, 8, 'S', 'NW C', 'C'], [10, 5, 'NW', 'C SE', 'SE'], [11, 3, 'C', 'SE SW', 'SW'],
  [12, 12, 'SE', 'SW S', 'S'], [13, 14, 'SW', 'S NW', 'NW'], [14, 7, 'S', 'NW C', 'C'], [15, 4, 'NW', 'C S', 'S'],
];

test('the rotation follows the UTC minute as on the Wiki, and as the live runs entered', () => {
  const points = { '2378,5106': 'NW', '2398,5086': 'C', '2418,5081': 'SE', '2378,5071': 'SW', '2403,5071': 'S' };
  const names = (wave, rotation) => Plugin.waveSpawns(wave, rotation).map(({ at }) => points[`${at.x},${at.y}`]).join(' ');
  const cycleStart = Date.UTC(2026, 11, 8, 2, 8); // 128 minutes into the day: minute 0 of a cycle
  for (const [minute, wiki, ...waves] of WIKI_ROTATIONS) {
    const rotation = Plugin.rotationAt(cycleStart + minute * 60_000 + 59_999);
    assert.deepEqual([1, 2, 3].map((wave) => names(wave, rotation)), waves, `minute ${minute}: Wiki rotation ${wiki}`);
  }
  // Live entries (RSProx, rev 243): rotation 15 (wave 1 south-west), then rotation 4 twice (wave 1 north-west).
  assert.equal(names(1, Plugin.rotationAt(Date.UTC(2026, 11, 7, 13, 59, 51))), 'SW');
  assert.equal(names(1, Plugin.rotationAt(Date.UTC(2026, 11, 8, 1, 52, 31))), 'NW');
  assert.equal(names(1, Plugin.rotationAt(Date.UTC(2026, 11, 8, 2, 24, 24))), 'NW');
  assert.equal(names(1, Plugin.rotationAt(Date.UTC(2026, 11, 8, 3, 14, 22))), 'S', 'a fourth: rotation 9');
  assert.equal(Plugin.rotationAt(Date.UTC(2026, 11, 7, 13, 59, 51)), 3, 'the recorded run above is rotation 3');
});

// Recorded in a full live run: waves 2, 6, 9, 14, 30 and 62 have two of a kind, and the second is always its twin id.
test('the second monster of a kind is its twin: never two of one id in a wave', () => {
  const N = core.NpcIdentifiers;
  assert.deepEqual(Plugin.waveMonsters(2), [N.TZ_KIH_3, N.TZ_KIH_4]);
  assert.deepEqual(Plugin.waveMonsters(6), [N.TZ_KEK_3, N.TZ_KEK_4]);
  assert.deepEqual(Plugin.waveMonsters(9), [N.TOK_XIL_4, N.TZ_KIH_3, N.TZ_KIH_4]);
  assert.deepEqual(Plugin.waveMonsters(14), [N.TOK_XIL_4, N.TOK_XIL_5]);
  assert.deepEqual(Plugin.waveMonsters(30), [N.YT_MEJKOT, N.YT_MEJKOT_2]);
  assert.deepEqual(Plugin.waveMonsters(62), [N.KET_ZEK, N.KET_ZEK_2]);
  for (let wave = 1; wave < 63; wave++) {
    const ids = Plugin.waveMonsters(wave);
    assert.equal(new Set(ids).size, ids.length, `wave ${wave}`);
  }
});

test('going back in right after leaving is never refused', () => {
  const player = fakePlayer();
  hooks.enter({ player });
  hooks.leave({ player });
  assertMejJalAnimation(player, 610);
  const before = player.dialogues.length;
  hooks.enter({ player });
  assert.equal(player.dialogues.length, before + 1, 'the second entry spoke once');
  assert.equal(player.getAttribute('tzhaar:fight-cave-wave'), 1, 'and started a run at wave 1');
  hooks.leave({ player });
});

// Recorded (rev 243): paused before wave 3, the exit paid 24 with the elite diary, 2 x 3 x 4: the wave the run is on.
test('the Tokkul of a run is doubled with the Elite Karamja Diary, not otherwise', () => {
  for (const [elite, expected] of [[false, 12], [true, 24]]) {
    diaryElite = elite;
    const player = fakePlayer();
    // Back in on wave 3 after a logout; leaving then pays for the wave the run is on: 3 * 4.
    player.attributes['tzhaar:fight-cave-wave'] = 3;
    player.moveTo(loc(2400, 5088));
    hooks.login({ player });
    hooks.leave({ player });
    const tokkul = player.inventory.find(([id]) => id === core.ItemIdentifiers.TOKKUL);
    assert.deepEqual(tokkul, [core.ItemIdentifiers.TOKKUL, expected]);
  }
});

test('the Jad Slayer task is cleared when a run ends, naming the cave', () => {
  const player = fakePlayer();
  hooks.enter({ player });
  hooks.leave({ player });
  const [, event] = events.find(([name]) => name === 'slayer:leave-task-area');
  assert.equal(event.npcId, core.NpcIdentifiers.TZTOK_JAD);
  assert.equal(event.player, player);
  assert.equal(event.message, 'the fight cave');
});

// Recorded (rev 243): 0 hitpoints, the death animation 3 ticks on, and 7 ticks on (where a death moves the player out)
// the animation stops, every stat is back and the blessing line comes.
// #7517 review: from an hour up the time has an hours part (a public recording, rev 241: "Duration: 1:06:50.40").
test('a run time of an hour or more shows its hours', () => {
  const { formatTicks } = require('../plugins/minigames/tzhaar/CombatAchievements.TzhaarFightCaves');
  assert.equal(formatTicks(6684, true), '1:06:50.40');
  assert.equal(formatTicks(6684, false), '1:06:50');
  assert.equal(formatTicks(6000, false), '1:00:00');
  assert.equal(formatTicks(5999, false), '59:59', 'under an hour: minutes and seconds, as before');
  assert.equal(formatTicks(3165, true), '31:39.00');
});

// #7517 review: the win is saved from the killing hit, about 10 ticks before the exit pays the run, so a save in between
// (a restart, a dropped connection) pays the win at the next login instead of wave 63 again. The kill is counted with
// his death animation, a tick after the killing hit (recorded in all 13 kills the reviewer and we compared).
/** A run on wave 63 with Jad up; a list of the NPCs spawned and gone() to take a body out of the world. */
function jadUp(t) {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const npcs = liveNpcs();
  spawnNpc = npcs.spawn;
  const player = fakePlayer();
  player.attributes['tzhaar:fight-cave-wave'] = 63;
  player.moveTo(loc(2400, 5088));
  hooks.login({ player });
  player.closeDialogue();
  const step = (who = player) => { cycle++; hooks.process({ player: who }); };
  const jads = () => npcs.list.filter((npc) => npc.getId() === core.NpcIdentifiers.TZTOK_JAD);
  for (let i = 0; i < 20 && !jads().length; i++) step();
  assert.ok(jads().length, 'control: Jad spawns on wave 63');
  return { player, jad: jads()[0], jads, step, gone: npcs.gone };
}

const kills = () => events.filter(([name]) => name === 'combat-achievements:kill');
const credits = (player) => events.filter(([name, event]) => name === 'slayer:credit-kill' && event.player === player);
const leftTask = (player) => events.filter(([name, event]) => name === 'slayer:leave-task-area' && event.player === player);

// #7517 review: Jad's Slayer credit and pet roll come from his death event, when his death animation ends, so the win
// waits for it: the exit does nothing until then, and a win saved before it runs his death again at login.
test('Jad down: the win is saved with his kill; a save in his death animation reruns it at login, one after it pays at login, counted once', (t) => {
  const { player, jad, jads, step, gone } = jadUp(t);
  assert.equal(player.attributes['tzhaar:fight-cave-won'], undefined, 'control: not won yet');
  jad.setHitpoints(0);
  // The exit clicked on the killing tick, before the cave's own turn marks Jad down: not a loss.
  hooks.leave({ player });
  assert.equal(player.inventory.length, 0, 'the exit on the killing tick ends nothing');
  assert.equal(player.attributes['tzhaar:fight-cave-wave'], 63);
  step();
  assert.equal(player.attributes['tzhaar:fight-cave-won'], 'falling', 'the win saved on the killing hit');
  assert.equal(kills().length, 0, 'his kill not counted yet');
  hooks.leave({ player });
  assert.equal(player.inventory.length, 0, 'the exit before his death animation waits too');
  assert.equal(credits(player).length, 0, 'no Slayer credit on the killing hit');
  step();
  assert.equal(kills().length, 1, 'control: the kill counted with his death animation');
  assert.equal(credits(player).length, 1, 'credited with it (recorded, rev 243, tick 3187)');
  assert.equal(player.attributes['tzhaar:fight-cave-won'], 'credited', 'his death to come');
  hooks.leave({ player });
  assert.equal(player.inventory.length, 0, 'the exit in his death animation waits for it');
  assert.notEqual(player.getLocation().getX(), 2438, 'still in the cave');
  // Saved now and loaded on the next login: back in the cave, where Jad falls again, killed by the player.
  const back = fakePlayer();
  Object.assign(back.attributes, player.attributes);
  back.moveTo(loc(2400, 5088));
  hooks.login({ player: back });
  const skip = { player: back, skip: false };
  for (const handler of hooks.custom['welcome-screen:skip']) handler(skip);
  assert.equal(skip.skip, true, 'no welcome screen');
  for (const handler of hooks.custom['player:bootstrap-complete']) handler({ player: back });
  step(back);
  const again = jads()[1];
  assert.ok(again, 'Jad is back');
  assert.equal(again.getHitpoints(), 0, 'and falls');
  assert.equal(again.getCombat().getKiller(false), back, 'killed by the player');
  assert.equal(kills().length, 1, 'the kill not counted again');
  assert.deepEqual(credits(back).map(([, event]) => [event.npc, event.credited]), [[again, true]],
    'his death event marked as credited already, not credited again');
  assert.equal(back.inventory.length, 0, 'nothing paid before his death event');
  hooks.npcDeath({ npc: again, killer: back });
  assert.equal(back.attributes['tzhaar:fight-cave-won'], 'dead');
  // Saved after his death event: paid at login, Jad not back.
  const third = fakePlayer();
  Object.assign(third.attributes, back.attributes);
  third.moveTo(loc(2400, 5088));
  hooks.login({ player: third });
  step(third);
  assert.equal(jads().length, 2, 'no Jad again');
  assert.equal(third.inventory.length, 0, 'paid once the game frame is up');
  for (const handler of hooks.custom['player:bootstrap-complete']) handler({ player: third });
  assert.ok(third.inventory.some(([id]) => id === core.ItemIdentifiers.FIRE_CAPE), 'the Fire cape is paid');
  assert.ok(third.inventory.some(([id, amount]) => id === core.ItemIdentifiers.TOKKUL && amount === 63 * 64 + 4000), 'and the Tokkul');
  assert.equal(third.getLocation().getX(), 2438, 'at the exit');
  assert.equal(third.dialogues.length, 1, "with TzHaar-Mej-Jal's line");
  assert.equal(third.attributes['tzhaar:fight-cave-wave'], null);
  assert.equal(third.attributes['tzhaar:fight-cave-won'], false, 'nothing left to pay');
  assert.equal(kills().length, 1, 'still counted once');
  // The second login's run goes on as usual: the cheer as his body goes, the exit 3 ticks on.
  gone(again);
  for (let i = 0; i < 4; i++) step(back);
  assert.ok(back.inventory.some(([id]) => id === core.ItemIdentifiers.FIRE_CAPE), 'paid by the usual exit');
  assert.equal(leftTask(back).length, 0, 'a win keeps the task: his death event credits it');
  // The first player's exit click once his death event has run: the win at once.
  hooks.npcDeath({ npc: jad, killer: player });
  hooks.leave({ player });
  assert.ok(player.inventory.some(([id]) => id === core.ItemIdentifiers.FIRE_CAPE), 'the exit after his death pays the cape');
  assert.equal(kills().length, 1, 'counted once');
});

// #7517 follow-up: a win never clears the task. Jad's Slayer credit comes with his death animation (or the pay-out, when
// the player died first), and a task of 2 or 3 Jads (the Master and Grandmaster Combat Achievements) keeps the rest.
test("a death to a healer in Jad's death animation pays the win, his kill already credited, and keeps the task", (t) => {
  const { player, jad, step } = jadUp(t);
  jad.setHitpoints(0);
  step();
  step();
  assert.equal(credits(player).length, 1, 'control: credited with his death animation');
  const death = { player, handled: false };
  hooks.death(death);
  assert.equal(death.handled, true);
  assert.ok(player.inventory.some(([id]) => id === core.ItemIdentifiers.FIRE_CAPE), 'the win');
  assert.equal(kills().length, 1, 'counted once');
  hooks.npcDeath({ npc: jad, killer: player });
  core.TaskManager.process();
  assert.equal(credits(player).length, 1, 'credited once');
  assert.equal(leftTask(player).length, 0, 'the task kept');
});

test('a death between the killing hit and his death animation pays the win and counts the kill once', (t) => {
  const { player, jad, step } = jadUp(t);
  jad.setHitpoints(0);
  step();
  assert.equal(kills().length, 0, 'control: not counted yet');
  const death = { player, handled: false };
  hooks.death(death);
  assert.ok(player.inventory.some(([id]) => id === core.ItemIdentifiers.FIRE_CAPE), 'the win');
  assert.equal(kills().length, 1, 'counted with the pay-out');
  assert.equal(credits(player).length, 1, 'and the Slayer credit, not left to his death event');
  assert.equal(credits(player)[0][1].npc, jad);
  step();
  assert.equal(kills().length, 1, 'not again');
  assert.equal(credits(player).length, 1, 'credited once');
  assert.equal(leftTask(player).length, 0, 'the task kept');
});

test('a win saved between the killing hit and his death animation counts the kill when he falls again', (t) => {
  const { player, jad, jads, step } = jadUp(t);
  jad.setHitpoints(0);
  step();
  assert.equal(player.attributes['tzhaar:fight-cave-won'], 'falling', 'control: saved before his death animation');
  const back = fakePlayer();
  Object.assign(back.attributes, player.attributes);
  back.moveTo(loc(2400, 5088));
  hooks.login({ player: back });
  for (const handler of hooks.custom['player:bootstrap-complete']) handler({ player: back });
  step(back);
  assert.equal(jads()[1]?.getHitpoints(), 0, 'Jad is back and falls');
  assert.equal(kills().length, 0, 'not counted with the killing hit');
  assert.equal(credits(back).length, 0, 'not credited yet');
  step(back);
  assert.equal(kills().length, 1, 'counted with his death animation');
  assert.equal(credits(back).length, 1, 'and credited');
  assert.equal(credits(back)[0][1].credited, undefined);
  assert.equal(back.attributes['tzhaar:fight-cave-won'], 'credited');
  step(back);
  assert.equal(kills().length, 1, 'once');
});

// #7538 review: main before this change wrote 'dying' on the killing hit with the kill counted and left the Slayer
// credit to his death event. Such a save gets its credit when he falls again; a save in the new 'credited' state does
// not (the first test).
test("an older save in Jad's death animation, counted but not credited, is credited when he falls again", (t) => {
  const { jads, step } = jadUp(t);
  const back = fakePlayer();
  Object.assign(back.attributes, { 'tzhaar:fight-cave-wave': 63, 'tzhaar:fight-cave-won': 'dying' });
  back.moveTo(loc(2400, 5088));
  hooks.login({ player: back });
  for (const handler of hooks.custom['player:bootstrap-complete']) handler({ player: back });
  assert.equal(credits(back).length, 0, 'not marked as credited at login');
  step(back);
  const again = jads()[1];
  assert.equal(again?.getHitpoints(), 0, 'Jad is back and falls');
  step(back);
  assert.deepEqual(credits(back).map(([, event]) => [event.npc, event.credited]), [[again, undefined]],
    'credited with his death animation');
  assert.equal(kills().length, 0, 'the kill not counted again');
  assert.equal(back.attributes['tzhaar:fight-cave-won'], 'credited');
  hooks.npcDeath({ npc: again, killer: back });
  assert.equal(back.attributes['tzhaar:fight-cave-won'], 'dead');
  assert.equal(credits(back).length, 1, 'once');
});

test("Jad's Slayer experience is the Wiki's 25,250, with the recorded line", () => {
  const [slayerXp] = hooks.custom['slayer:task-kill'];
  const player = fakePlayer();
  const jad = { player, npcId: core.NpcIdentifiers.TZTOK_JAD, xp: 250 };
  slayerXp(jad);
  assert.equal(jad.xp, 25250);
  assert.deepEqual(player.messages, ['You are granted an extra reward of 25k Slayer XP for slaying TzTok-Jad.']);
  const other = { player, npcId: core.NpcIdentifiers.YT_HURKOT, xp: 60 };
  slayerXp(other);
  assert.equal(other.xp, 60);
  assert.equal(player.messages.length, 1, 'no line for another monster');
});

test('a lethal blow in the cave is undone once a day with the Elite Karamja Diary, on the recorded ticks', () => {
  diaryElite = true;
  const player = fakePlayer();
  hooks.enter({ player });
  player.queue = 3;
  player.poison = 5;
  const death = { player, preventDeath: false };
  hooks.beforeDeath(death);
  assert.equal(death.preventDeath, true);
  assert.equal(player.queue, 0, 'pending hits are dropped');
  assert.equal(player.poison, 0);
  assert.equal(player.levels.Hitpoints, undefined, 'nothing back yet');
  for (let tick = 1; tick <= 6; tick++) core.TaskManager.process();
  assert.deepEqual(player.animations, [836], 'the death animation, 3 ticks on');
  assert.equal(player.levels.Hitpoints, undefined, 'still down 6 ticks on');
  core.TaskManager.process();
  assert.equal(player.levels.Hitpoints, 99, 'full hitpoints 7 ticks on');
  assert.equal(player.levels.Prayer, 70, 'and every other stat restored');
  assert.equal(player.animations.length, 2, 'the animation stopped');
  assert.equal(player.messages.at(-1), Resurrection.BLESSING_MESSAGE);
  assert.equal(player.varbits.get(core.CacheDefinitions.getVarbitId('karamja_fightcave_ressurection')), 1, 'marked used today');
  const again = { player, preventDeath: false };
  hooks.beforeDeath(again);
  assert.equal(again.preventDeath, false, 'only once per day');
  player.attributes[Resurrection.RESURRECTED_ATTRIBUTE] = Resurrection.today() - 1;
  const nextDay = { player, preventDeath: false };
  hooks.beforeDeath(nextDay);
  assert.equal(nextDay.preventDeath, true, 'the next day it works again');
  for (let tick = 1; tick <= 7; tick++) core.TaskManager.process();
  hooks.leave({ player });
});

// #7517 review: the day's use and the stats coming back are saved together, so a save inside the 7 ticks keeps both.
test('a save inside the held death keeps the resurrection: a logout restores before it, a login after any other save', () => {
  diaryElite = true;
  const player = fakePlayer();
  hooks.enter({ player });
  const death = { player, preventDeath: false };
  hooks.beforeDeath(death);
  assert.equal(death.preventDeath, true, 'control: resurrected');
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(player.attributes[Resurrection.RESURRECTING_ATTRIBUTE], true, 'saved as under way with the day\'s use');
  // A save now (a restart, the periodic save) at 0 hitpoints, loaded on the next login.
  const back = fakePlayer();
  Object.assign(back.attributes, player.attributes);
  back.moveTo(loc(2400, 5088));
  hooks.playerLogins.forEach((handler) => handler({ player: back }));
  assert.equal(back.levels.Hitpoints, 99, 'the login restores the stats');
  assert.equal(back.levels.Prayer, 70);
  assert.equal(back.attributes[Resurrection.RESURRECTING_ATTRIBUTE], false);
  assert.equal(back.attributes[Resurrection.RESURRECTED_ATTRIBUTE], Resurrection.today(), 'still used today');
  // The player logging out inside it: restored by the logout hook, before the save.
  hooks.logout({ player });
  assert.equal(player.levels.Hitpoints, 99, 'the logout restores the stats');
  assert.equal(player.attributes[Resurrection.RESURRECTING_ATTRIBUTE], false);
  const messages = player.messages.length;
  for (let tick = 1; tick <= 6; tick++) core.TaskManager.process();
  assert.equal(player.messages.length, messages, 'the held death, cancelled with the logout, does not restore twice');
  hooks.leave({ player });
  hooks.leave({ player: back });
});

// Recorded (rev 243): "Oh dear, you are dead!" in wave 31, and 1,984 Tokkul with the Elite Karamja Diary, 2 x 31 x 32.
test('a death keeps the usual line and pays for the wave died in', () => {
  for (const [elite, expected] of [[true, 1984], [false, 992]]) {
    diaryElite = elite;
    const player = fakePlayer();
    player.attributes['tzhaar:fight-cave-wave'] = 31;
    player.moveTo(loc(2400, 5088));
    hooks.login({ player });
    const before = { player, preventDeath: false, announce: true };
    if (!elite) {
      hooks.beforeDeath(before);
      assert.equal(before.message, undefined, 'the usual "Oh dear, you are dead!"');
    }
    const death = { player, handled: false };
    hooks.death(death);
    assert.equal(death.handled, true);
    const tokkul = player.inventory.find(([id]) => id === core.ItemIdentifiers.TOKKUL);
    assert.deepEqual(tokkul, [core.ItemIdentifiers.TOKKUL, expected]);
  }
  const early = fakePlayer();
  hooks.enter({ player: early });
  hooks.death({ player: early, handled: false });
  assert.equal(early.inventory.length, 0, 'nothing for a death before any wave is cleared');
});

test('no resurrection without the diary or outside the cave', () => {
  const noDiary = fakePlayer();
  hooks.enter({ player: noDiary });
  const a = { player: noDiary, preventDeath: false };
  hooks.beforeDeath(a);
  assert.equal(a.preventDeath, false);
  hooks.leave({ player: noDiary });

  diaryElite = true;
  const outside = fakePlayer();
  const c = { player: outside, preventDeath: false };
  hooks.beforeDeath(c);
  assert.equal(c.preventDeath, false);
});

test('an on-task Jad doubles the TzRek-Jad pet chance, any other kill leaves it', () => {
  const jad = { getId: () => core.NpcIdentifiers.TZTOK_JAD };
  const chance = (npc, onTask) => {
    const rules = [];
    onTaskAnswer = onTask;
    for (const handler of hooks.tertiary) handler({ player: {}, npc, rules });
    return rules.filter((rule) => rule.pattern.test('TzRek-Jad')).reduce((total, rule) => total * rule.multiplier, 1);
  };
  assert.equal(chance(jad, true), 2, 'Wiki: 1/100 on task');
  assert.equal(chance(jad, false), 1, '1/200 off task');
  assert.equal(chance({ getId: () => core.NpcIdentifiers.TZ_KEK_3 }, true), 1, 'only Jad');
});

test('::fightcavewave sets the wave the next run starts at', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const player = fakePlayer();
  Plugin.setNextWave({ player, parts: ['fightcavewave', '62'] });
  assert.equal(player.messages.at(-1), 'Your next Fight Cave run starts at wave 62.');
  hooks.enter({ player });
  assert.equal(player.attributes['tzhaar:fight-cave-wave'], 62);
  Plugin.setNextWave({ player, parts: ['fightcavewave', '63'] });
  assert.equal(player.messages.at(-1), 'The next wave is wave 63.');
  assert.equal(player.attributes['tzhaar:fight-cave-wave'], 63);
  Plugin.setNextWave({ player, parts: ['fightcavewave', '64'] });
  assert.match(player.messages.at(-1), /^Usage/);
  hooks.leave({ player });
});

test('a wave monster that lets the player go is sent after them again, and one fighting does not regenerate', (t) => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { list: npcs, spawn } = liveNpcs();
  spawnNpc = spawn;
  const player = fakePlayer();
  Plugin.setNextWave({ player, parts: ['fightcavewave', '62'] });
  enterAndStart(player, () => { cycle++; hooks.process({ player }); });
  assert.equal(npcs.length, 2);
  const [near] = npcs;
  near.getCombat().reset();
  near.moveTo(loc(2410, 5100));
  cycle++;
  hooks.process({ player });
  assert.equal(near.getCombat().getTarget(), player, 'back after the player');
  const reset = t.mock.method(near.getCombat().getLastAttack(), 'reset');
  cycle++;
  hooks.process({ player });
  assert.ok(reset.mock.callCount() > 0, 'in combat while it has the player');
  hooks.leave({ player });
});

test('duplicate entrance and exit clicks cannot replace a run or pay it again', () => {
  const player = fakePlayer();
  hooks.enter({ player });
  const first = player.getArea();
  hooks.enter({ player });
  assert.equal(player.getArea(), first);
  assert.equal(player.dialogues.length, 1);
  hooks.leave({ player });
  hooks.leave({ player });
  assert.equal(player.dialogues.length, 2);
});

test('the walk into the cave yields to another move or a cancelled shutdown, not to a window', t => {
  let cycle = 0;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  for (const change of ['window', 'force', 'hold', 'leaving', 'shutdown', 'death', 'teleport', 'walk']) {
    const player = fakePlayer(), state = {};
    player.getMovementQueue = () => ({ getBlockMovementGeneration: () => state.hold, size: () => state.walk });
    player.getForceMovementGeneration = () => state.force;
    player.isLeavingWorld = () => state.leaving;
    player.isTeleportingReturn = () => state.teleport;
    player.isDyingReturn = () => state.death;
    player.getPacketSender = () => ({ getBusyWrites: () => Number(state.window ?? 0), isBusyModal: () => state.window === true });
    hooks.enter({ player });
    assert.ok(player.getArea());
    state[change] = true;
    if (change === 'shutdown') hooks.shutdown();
    cycle++;
    hooks.process({ player });
    assert.deepEqual(player.walks, change === 'window' ? [[2399, 5089]] : [], change);
    player.getArea().leave(player, true);
  }
});

test('logout retires the old area but preserves the saved wave for a new world', () => {
  const player = fakePlayer();
  player.moveTo(loc(2400, 5088));
  player.attributes['tzhaar:fight-cave-wave'] = '03';
  hooks.login({ player });
  const old = player.getArea();
  old.leave(player, true);
  assert.equal(old.isDestroyed(), true);
  assert.equal(player.attributes['tzhaar:fight-cave-wave'], 3);
  const death = { player, handled: false };
  hooks.death(death);
  assert.equal(death.handled, false);
  hooks.login({ player });
  assert.notEqual(player.getArea(), old);
  hooks.leave({ player });
  assert.deepEqual(player.inventory, [[core.ItemIdentifiers.TOKKUL, 12]]);
});
