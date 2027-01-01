// Run after `npx tsc --build`: node --test tests/tai-bwo-wannai-cleanup.test.cjs
//
// Tai Bwo Wannai Cleanup through the real plugins: every plugin loaded, the map's own jungle and
// fence locs, clicks dispatched by PluginManager, real tasks ticked, on a real Player with only the
// network stubbed. The world clock is counted here so the 149- and 1000-tick restores can be crossed.
require("./helpers/with-hub-plugins.cjs")("interface/LootTracker");
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after, beforeEach, afterEach } = require('node:test');
const { PluginContext } = require('../dist/plugins/PluginContext');
const originalRandom = Math.random;

const ROOT = path.join(__dirname, '..');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

process.env.DISABLE_PLAYER_BOTS = '1';

let PluginManager, core, MapObjects, ObjectDefinition, Location, Player, Item, Equipment, jungleQuest, UseItemPacketListener;
let Common, Locs, Jungle, Fence, Favour, Villagers, Events, GemRock, Broodoo;
let cycle = 0;
let index = 3000;

const LIGHT = [2770, 3061, 0];
const MEDIUM = [2766, 3057, 0];
const DENSE = [2771, 3075, 0];
const FENCE = [2772, 3064, 0];

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(ROOT);
  ({ PluginManager } = require('../dist/plugins/PluginManager'));
  ({ MapObjects } = require('../dist/game/entity/impl/object/MapObjects'));
  ({ ObjectDefinition } = require('../dist/game/definition/ObjectDefinition'));
  ({ Location } = require('../dist/game/model/Location'));
  PluginManager.loadPluginSwitches = () => ({ switches: new Map() });
  const quiet = [console.log, console.info, console.debug, console.warn];
  console.log = console.info = console.debug = console.warn = () => {};
  try {
    PluginManager.loadFromDirectory(path.join(ROOT, 'plugins'));
    core = PluginManager.getCoreApi();
    core.RegionManager.init();
  } finally {
    [console.log, console.info, console.debug, console.warn] = quiet;
  }
  ({ Player } = require('../dist/game/entity/impl/player/Player'));
  ({ Item, Equipment } = core);
  ({ UseItemPacketListener } = require('../dist/net/packet/impl/UseItemPacketListener'));
  core.World.getProcessCycle = () => cycle;
  for (const [x, y] of [[2760, 3020], [2840, 3020], [2760, 3100], [2840, 3100]]) core.RegionManager.loadMapFiles(x, y);
  const dir = '../plugins/minigames/taibwowannaicleanup/';
  Common = require(`${dir}Common.TaiBwoWannaiCleanup`);
  Locs = require(`${dir}Locs.TaiBwoWannaiCleanup`);
  Jungle = require(`${dir}Jungle.TaiBwoWannaiCleanup`);
  Fence = require(`${dir}Fence.TaiBwoWannaiCleanup`);
  Favour = require(`${dir}Favour.TaiBwoWannaiCleanup`);
  Villagers = require(`${dir}Villagers.TaiBwoWannaiCleanup`);
  Events = require(`${dir}Events.TaiBwoWannaiCleanup`);
  GemRock = require(`${dir}GemRock.TaiBwoWannaiCleanup`);
  Broodoo = require(`${dir}Broodoo.TaiBwoWannaiCleanup`);
  jungleQuest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find((q) => q.key === 'jungle_potion');
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

beforeEach(() => {
  // Every map loc back as the cache placed it.
  for (const entry of [...Locs._changed.values()]) entry.due = -1;
  Locs.process();
});

afterEach(() => {
  for (const player of [...Jungle._sessions.keys(), ...Fence._sessions.keys(), ...GemRock._sessions.keys()]) {
    Jungle._sessions.delete(player);
    Fence._sessions.delete(player);
    GemRock._sessions.delete(player);
  }
  for (const npc of [...Events._spawned.keys()]) Events.remove(npc);
  Events._finders.clear();
});

const id = (kind, name) => core.CacheDefinitions[`get${kind}Id`](name);
const obj = (name) => id('Obj', name);
const loc = (name) => id('Loc', name);
/** A game tick: tasks, then the NPCs the world loop would add and remove. */
function tick(n = 1) {
  const { World } = core;
  for (let i = 0; i < n; i++) {
    cycle++;
    core.TaskManager.process();
    for (let npc; (npc = World.getAddNPCQueue().shift());) World.getNpcs().add(npc);
    for (let npc; (npc = World.getRemoveNPCQueue().shift());) World.getNpcs().remove(npc);
  }
}
const at = ([x, y, z]) => new Location(x, y, z);

/** A real player by the jungle, past Jungle Potion and told of the cleanup, with a red topaz machete. */
function villager(t, { told = true, machete = 'machette_redtopaz', woodcutting = 99, events = false, session = null } = {}) {
  // Most tests fix Math.random, which would also roll jungle events: those are tested on their own.
  if (!events && !Events.roll.mock) t.mock.method(Events, 'roll', () => false);
  const p = new Player(session);
  p.setIndex(index++);
  p.setUsername(`tbwc${p.getIndex()}`);
  p.setRegistered(true);
  if (!session) p.getSession = () => ({ getChannel: () => null, sendClientPacket: () => true, write: () => true });
  p.messages = [];
  t.mock.method(p, 'sendMessage', (text) => p.messages.push(text));
  const sender = p.getPacketSender();
  const spam = sender.sendTypedMessage;
  t.mock.method(sender, 'sendTypedMessage', function (type, text) { p.messages.push(text); return spam.apply(this, arguments); });
  p.varbits = new Map();
  const send = sender.sendVarbit;
  t.mock.method(sender, 'sendVarbit', function (vid, value) { p.varbits.set(vid, value); return send.apply(this, arguments); });
  p.setLocation(new Location(2771, 3062, 0));
  jungleQuest.setStage(p, jungleQuest.completionValue);
  if (told) Common.advance(p, 1);
  if (machete) p.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(obj(machete), 1));
  const skill = p.getSkillManager();
  skill.setMaxLevel(core.Skill.WOODCUTTING, woodcutting).setCurrentLevel(core.Skill.WOODCUTTING, woodcutting);
  return p;
}

/** A login as the login packet sends it (hooks need the username). */
const login = (p) => PluginManager.emitPlayerLogin({ player: p, username: p.getUsername() });
const varbit = (p, name) => p.varbits.get(id('Varbit', name));
const xp = (p) => p.getSkillManager().getExperience(core.Skill.WOODCUTTING);

const CLEANUP_LOCS = () => [...Common.data.jungle.flatMap((jungle) => jungle.locs), ...Common.data.fence.locs].map(loc);

/** The option clicked on arrival: the player stands on the tile east of the loc, as walking there would. */
function click(p, tile, option) {
  const object = Locs.find(CLEANUP_LOCS(), at(tile));
  if (!p.getLocation().isWithinInteractionDistance(at(tile))) p.setLocation(new Location(tile[0] + 1, tile[1], tile[2]));
  assert.ok(object, `a loc at ${tile}`);
  const definition = ObjectDefinition.forPlayer(object.getId(), p);
  const clickType = definition.getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${definition.getName()} has ${option}`);
  const event = { player: p, object, objectId: object.getId(), definition, clickType, location: { x: tile[0], y: tile[1], z: tile[2] }, handled: false };
  PluginManager.emitObjectInteraction(event);
  return event;
}

const locAt = (tile) => Locs.find(CLEANUP_LOCS(), at(tile))?.getId();

test('hacking needs Murcaily first, a wielded machete and the Woodcutting level', (t) => {
  const untold = villager(t, { told: false });
  assert.equal(click(untold, LIGHT, 'Hack').handled, true);
  assert.equal(untold.getDialogueManager().isActive(), true, 'the recorded mesbox');
  assert.equal(Jungle._sessions.has(untold), false);

  const bare = villager(t, { machete: null });
  click(bare, LIGHT, 'Hack');
  assert.deepEqual(bare.messages, ['You need to be holding a machete to cut away this jungle.']);

  const low = villager(t, { woodcutting: 30 });
  click(low, DENSE, 'Hack');
  assert.deepEqual(low.messages, ['You need a Woodcutting level of 35 to hack this jungle.']);
  assert.equal(Jungle._sessions.has(low), false);
});

function hackPacket(p, tile) {
  const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
  const [x, y, z] = tile;
  p.setLocation(new Location(x + 1, y, z));
  p.needsPlacement = false;
  new ObjectActionPacketListener().executeAction(p, locAt(tile), x, y, 4);
  core.TaskManager.processWalkTo(p.getIndex());
  assert.ok(Jungle._sessions.has(p), 'Hack reached the jungle');
}

function captureCuts(p) {
  const cuts = [];
  const session = {
    getChannel: () => null,
    write: () => true,
    sendClientPacket(packet) {
      const frame = Buffer.from(packet);
      if (frame[0] === 170 && [7193, 7194].includes(frame.readUInt16BE(3))) {
        cuts.push([frame.readUInt16BE(3), frame[5], ...[7, 12, 17, 22].map(i => frame.readInt32BE(i))]);
      }
      if (frame[0] === 131 && [1287, 1288].includes(frame.readUInt16BE(2))) cuts.push(frame.readUInt16BE(2));
      return true;
    },
  };
  p.getSession = () => session;
  return cuts;
}

for (const [name, tile, first, spar] of [['light', LIGHT, 9010, 6281], ['medium', MEDIUM, 9015, 6283], ['dense', DENSE, 9020, 6285]]) {
  test(name + ' Hack tracks only awarded spars against the old and new jungle stages', (t) => {
    const p = villager(t);
    const cuts = captureCuts(p);
    let draw = 0.999;
    mockRandom(t, () => draw);
    hackPacket(p, tile);
    hackPacket(p, tile);
    tick(5);
    assert.deepEqual(cuts, [], 'a miss consumes no key');
    draw = 0;
    for (let stage = 0; stage < 4; stage++) {
      tick(8);
      assert.equal(p.getInventory().getAmount(spar), stage + 1);
      assert.deepEqual(cuts.splice(0), [
        [7193, 4, first + stage, stage + 1, 10, -1], 1287,
        [7194, 4, first + stage + 1, stage + 1, spar, 1], 1288,
      ]);
    }
    tick(10);
    assert.deepEqual(cuts, [], 'depleted');
  });
}

test('an interrupted Hack sends no spar or loot entry', (t) => {
  mockRandom(t, () => 0);
  for (const interrupt of [
    p => p.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(-1, 0)),
    p => p.setLocation(new Location(3200, 3200, 0)),
    p => p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0),
    p => p.getInventory().add(new Item(obj('bones'), 28)),
    p => p.onLogout(),
  ]) {
    const p = villager(t);
    p.setAttribute('bot-skip-persistence', true);
    const cuts = captureCuts(p);
    hackPacket(p, LIGHT);
    tick(4);
    interrupt(p);
    tick(4);
    assert.equal(Jungle._sessions.has(p), false);
    assert.equal(p.getInventory().getAmount(6281), 0);
    assert.deepEqual(cuts, []);
  }
});

function pendingCut(t, woodcutting = 10) {
  const p = villager(t, { woodcutting });
  const initialXp = xp(p);
  const cuts = captureCuts(p);
  p.setAttribute('loot-tracker:next-key', 38);
  hackPacket(p, LIGHT);
  tick(12);
  p.resetUpdating();
  function assertCancelled() {
    assert.equal(Jungle._sessions.has(p), false);
    assert.equal(p.getInventory().getAmount(6281), 0);
    assert.equal(locAt(LIGHT), 9010);
    assert.equal(xp(p), initialXp);
    assert.equal(Favour.points(p), 0);
    assert.equal(p.getAttribute(Events.COUNTER) ?? 0, 0);
    assert.equal(p.getAttribute('loot-tracker:next-key'), 38);
    assert.deepEqual(cuts, []);
  }
  return { p, cuts, assertCancelled };
}

for (const kind of ['NORMAL', 'TELE_TAB', 'forced movement', 'same-tile moveTo']) {
  test('Hack retires before the result on ' + kind, (t) => {
    mockRandom(t, () => 0);
    const { p, assertCancelled } = pendingCut(t);
    const destination = new Location(3222, 3218, 0);
    const start = p.getLocation().clone();
    const teleport = kind === 'NORMAL' || kind === 'TELE_TAB';
    if (teleport) {
      core.TeleportHandler.teleport(p, destination, core.TeleportType[kind], false);
      assert.ok(p.isTeleportingReturn());
    } else {
      if (kind === 'forced movement') {
        p.setForceMovement(new core.ForceMovement(start, new Location(1, 0, 0), 0, 150, 1, 819));
        p.performAnimation(819);
      } else {
        p.moveTo(start.clone());
        p.performAnimation(855);
      }
    }
    const movement = p.getForceMovement();
    const animation = p.getAnimationGeneration();
    tick();
    assertCancelled();
    assert.equal(p.getAnimationGeneration(), animation);
    assert.equal(p.getForceMovement(), movement);
    assert.equal(p.isTeleportingReturn(), teleport);
    tick(8);
    assert.deepEqual(p.getLocation(), teleport ? destination : start);
    assertCancelled();
  });
}

for (const decay of [false, true]) {
  test((decay ? 'Boost expiry' : 'Direct drain') + ' resets only the animation Hack owns', (t) => {
    mockRandom(t, () => 0);
    for (const replacement of [null, 855, 819]) {
      const { p, assertCancelled } = pendingCut(t);
      const skills = p.getSkillManager();
      if (decay) {
        skills.setMaxLevel(core.Skill.WOODCUTTING, 9);
        p.setAttribute('potions:drain-timer', 25);
        p.setAttribute('potions:boost-cycle', 1);
        PluginManager.emitCustomEvent('stats:restore-timer-sent', { player: p });
        PluginManager.emitPlayerProcess({ player: p });
      } else {
        skills.setCurrentLevel(core.Skill.WOODCUTTING, 9);
      }
      assert.equal(Common.level(p, 'WOODCUTTING'), 9);
      if (replacement === 819) {
        p.setForceMovement(new core.ForceMovement(p.getLocation().clone(), new Location(1, 0), 0, 150, 1, 819));
      }
      if (replacement) p.performAnimation(replacement);
      const movement = p.getForceMovement();
      tick();
      assert.equal(p.getAnimation().getId(), replacement ?? 65535);
      assert.equal(p.getForceMovement(), movement);
      tick(4);
      assertCancelled();
    }
  });
}

for (const [tile, level, tool] of [[LIGHT, 10, 'machette'], [MEDIUM, 20, 'machette_opal'], [DENSE, 35, 'machette_jade']]) {
  test('Hack stops when Woodcutting drops below ' + level + ' before the result', (t) => {
    const p = villager(t, { woodcutting: level, machete: tool });
    const cuts = captureCuts(p);
    const original = locAt(tile);
    const initialXp = xp(p);
    mockRandom(t, () => 0);
    hackPacket(p, tile);
    tick(13 - Math.floor(level / 10));
    p.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, level - 1);
    tick(1);
    assert.equal(Jungle._sessions.has(p), false);
    p.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, level);
    tick(10);
    assert.equal(locAt(tile), original);
    assert.equal(xp(p), initialXp);
    assert.equal(Favour.points(p), 0);
    assert.equal(p.getAttribute(Events.COUNTER) ?? 0, 0);
    assert.deepEqual(cuts, []);
    hackPacket(p, tile);
    tick(14 - Math.floor(level / 10));
    assert.equal(cuts.length, 4, 'a fresh cut works');
  });
}

test('a hack: the result on tick 7 at level 71, the jungle one stage down in place, its spar, XP, then favour 3 ticks on', (t) => {
  const p = villager(t, { woodcutting: 71 });
  mockRandom(t, () => 0);
  const before = xp(p);
  const original = MapObjects.get(loc('tai_bwo_jungle_vegetation_easy_1'), at(LIGHT), null);
  click(p, LIGHT, 'Hack');
  tick(7);
  assert.equal(locAt(LIGHT), loc('tai_bwo_jungle_vegetation_easy_2'));
  const after = MapObjects.get(loc('tai_bwo_jungle_vegetation_easy_2'), at(LIGHT), null);
  assert.equal(after.getType(), original.getType());
  assert.equal(after.getFace(), original.getFace());
  assert.equal(p.getInventory().getAmount(obj('thatching_spar_light')), 1);
  assert.equal(xp(p) - before, 32);
  assert.equal(varbit(p, 'cleanup_progress'), 2);
  assert.equal(Favour.points(p), 3, 'kept at once');
  assert.equal(varbit(p, 'vill_comm_points') ?? 0, 0, 'shown 3 ticks later');
  tick(3);
  assert.equal(varbit(p, 'vill_comm_points'), 3);
  assert.equal(varbit(p, 'favour_percentage'), 0);
  assert.equal(varbit(p, 'tbw_overlayopen'), 1, 'the overlay is up in the village');
  tick(7);
  assert.equal(locAt(LIGHT), loc('tai_bwo_jungle_vegetation_easy_3'), 'the next result, 10 ticks after the first');
});

test('a miss gives 1 XP and leaves the jungle', (t) => {
  const p = villager(t);
  mockRandom(t, () => 0.999);
  const before = xp(p);
  click(p, MEDIUM, 'Hack');
  tick(7);
  assert.equal(locAt(MEDIUM), loc('tai_bwo_jungle_vegetation_med_1'));
  assert.equal(xp(p) - before, 1);
  assert.equal(p.getInventory().getAmount(obj('thatching_spar_med')), 0);
});

test('cut to the ground: stage 5 ends the hack with the message, and the jungle grows back 149 ticks after its last change', (t) => {
  const p = villager(t);
  mockRandom(t, () => 0);
  const emit = t.mock.method(Common.api, 'emitCustomEvent');
  click(p, DENSE, 'Hack');
  tick(8 * 3 + 5);
  assert.deepEqual(emit.mock.calls.map((call) => call.arguments).filter(([name]) => name === 'tai-bwo-wannai-cleanup:jungle-cleared')
    .map(([, { jungle }]) => jungle), ['dense'], 'the league deed');
  assert.equal(locAt(DENSE), loc('tai_bwo_jungle_vegetation_hard_5'));
  assert.equal(Jungle._sessions.has(p), false);
  assert.equal(p.getAnimation().getId(), Common.seqId('success'));
  tick();
  assert.equal(varbit(p, 'busy'), 1);
  tick(2);
  assert.equal(varbit(p, 'busy'), 0);
  assert.ok(p.messages.includes('This jungle has been cut back to the ground.'));
  assert.equal(p.getInventory().getAmount(obj('thatching_spar_dense')), 4);
  tick(149 - 4);
  assert.equal(locAt(DENSE), loc('tai_bwo_jungle_vegetation_hard_5'));
  tick(1);
  assert.equal(locAt(DENSE), loc('tai_bwo_jungle_vegetation_hard_1'));
});

test('the last free slot gets its spar, then the hack stops with the recorded message', (t) => {
  const p = villager(t);
  mockRandom(t, () => 0);
  p.getInventory().add(new Item(obj('bones'), 27));
  click(p, LIGHT, 'Hack');
  tick(7);
  assert.equal(p.getInventory().getAmount(obj('thatching_spar_light')), 1);
  assert.equal(Jungle._sessions.has(p), false);
  tick(3);
  assert.ok(p.messages.includes('You have no space in your inventory for any further thatching spars.'));
  p.messages.length = 0;
  click(p, LIGHT, 'Hack');
  assert.deepEqual(p.messages, ['You have no space in your inventory for any further thatching spars.']);
});

test('walking away stops the hack and keeps a favour gain already due', (t) => {
  const p = villager(t);
  mockRandom(t, () => 0);
  click(p, LIGHT, 'Hack');
  tick(7);
  p.getMovementQueue().addSteps(new Location(2771, 3063, 0));
  assert.ok(p.getMovementQueue().size() > 0, 'a step queued');
  tick(3);
  assert.equal(Jungle._sessions.has(p), false);
  assert.equal(Favour.points(p), 3);
});

test('the fence: a spar a stage on the 10th tick, every 13, to the finished fence; then back to rotten 1000 ticks on', (t) => {
  const p = villager(t);
  p.getInventory().add(new Item(obj('thatching_spar_light'), 2));
  p.getInventory().add(new Item(obj('thatching_spar_dense'), 3));
  const before = xp(p);
  assert.equal(click(p, FENCE, 'Repair').handled, true);
  tick(9);
  assert.equal(locAt(FENCE), loc('village_fence_rotten'));
  tick(1);
  assert.equal(locAt(FENCE), loc('village_fence_fixed1'));
  assert.equal(p.getInventory().getAmount(obj('thatching_spar_light')), 1);
  assert.equal(Math.floor(xp(p) - before), 28, 'a light spar: 28.1 (whole experience at 99)');
  assert.equal(Favour.points(p), 1);
  assert.equal(varbit(p, 'cleanup_progress'), 4);
  tick(13 * 3);
  assert.equal(locAt(FENCE), loc('village_fence_fixedcomplete'));
  assert.equal(Fence._sessions.has(p), false, 'a finished fence ends the repair');
  assert.equal(p.getInventory().getAmount(obj('thatching_spar_dense')), 1);
  assert.equal(Favour.points(p), 1 + 1 + 5 + 5);
  tick(1000 - 1);
  assert.equal(locAt(FENCE), loc('village_fence_fixedcomplete'));
  tick(1);
  assert.equal(locAt(FENCE), loc('village_fence_rotten'));
});

test('Reinforce puts one spar into the finished fence and restarts its decay', (t) => {
  const p = villager(t);
  p.getInventory().add(new Item(obj('thatching_spar_med'), 6));
  click(p, FENCE, 'Repair');
  tick(10 + 13 * 3);
  assert.equal(locAt(FENCE), loc('village_fence_fixedcomplete'));
  tick(500);
  click(p, FENCE, 'Reinforce');
  tick(10);
  assert.equal(p.getInventory().getAmount(obj('thatching_spar_med')), 1);
  assert.equal(Fence._sessions.has(p), false);
  tick(999);
  assert.equal(locAt(FENCE), loc('village_fence_fixedcomplete'), 'the reinforce restarted the 1000');
  tick(1);
  assert.equal(locAt(FENCE), loc('village_fence_rotten'));
});

test('no spars, or no machete, and the fence is left alone', (t) => {
  const p = villager(t);
  click(p, FENCE, 'Repair');
  assert.deepEqual(p.messages, ['You need some thatching spars in order to repair this fence.']);
  const q = villager(t, { machete: null });
  q.getInventory().add(new Item(obj('thatching_spar_light'), 1));
  click(q, FENCE, 'Repair');
  const warning = q.getDialogueManager().getCurrent();
  assert.equal(warning.getItemId(), obj('machette'));
  assert.equal(warning.getText(), 'You need to be holding a machete in order to cut the<br>thatching spars to length when fixing the fence.');
  assert.equal(Fence._sessions.size, 0);
});

test('favour stops at 100%, with the recorded message', (t) => {
  const p = villager(t);
  Favour.gain(p, 998);
  assert.equal(p.messages.length, 0);
  Favour.gain(p, 3);
  assert.equal(Favour.points(p), 1000);
  assert.equal(varbit(p, 'favour_percentage'), 100);
  assert.deepEqual(p.messages, [
    'Your Favour total is now full, you cannot gain any more.<br>Talk to the villagers to get favour converted to trading sticks.',
    '<col=dc143c>Well done! You have completed a medium task in the Karamja area. Your Achievement Diary has been updated.</col>',
  ]);
});

test('sticks: the fit passes through the three recorded claims', () => {
  assert.equal(Villagers.sticksFor(419), 23);
  assert.equal(Villagers.sticksFor(1000), 79);
  assert.ok(Math.abs(Villagers.sticksFor(921) - 71) <= 2, `${Villagers.sticksFor(921)} at 921`);
  assert.equal(Villagers.sticksFor(0), 0);
  assert.equal(Villagers.sticksFor(12), 1, 'any favour left gives a stick');
});

/** Talk-to as the click packet sends it, on a villager's multinpc as the player sees it. */
function talk(p, name) {
  const villagerData = Common.data.villagers.find((v) => v.name === name);
  const npc = new core.NPC(id('Npc', `${villagerData.npc.replace('tbwcu_', 'tbwcu_')}_multinpc`), new Location(2800, 3080, 0));
  const event = { player: p, npc, npcId: npc.getContentId(p), definition: npc.getCurrentDefinition(p), npcIndex: 1, clickType: 1, location: { x: 2800, y: 3080, z: 0 }, handled: false };
  PluginManager.emitNpcInteraction(event);
  return event;
}

function continueAll(p) {
  for (let i = 0; i < 6 && p.getDialogueManager().isActive(); i++) p.getDialogueManager().advance();
}

test('the first sticks come from Murcaily after a repair; then the others give; each waits 1800 ticks', (t) => {
  const p = villager(t);
  // Logged in: every villager is due (1), so the client shows them holding sticks.
  login(p);
  assert.equal(varbit(p, 'chat_murc'), 1);
  Favour.gain(p, 600);
  // Before a repair nobody gives sticks: Murcaily's own transcript plays instead.
  assert.equal(Villagers.canClaim(p, Common.data.villagers.find((v) => v.name === 'Murcaily')), false);
  Common.advance(p, 4);
  assert.equal(Villagers.canClaim(p, Common.data.villagers.find((v) => v.name === 'Layleen')), false, 'not before Murcaily');
  const event = talk(p, 'Murcaily');
  assert.equal(event.handled, true);
  assert.equal(p.getDialogueManager().getCurrent().constructor.name, 'NpcDialogue');
  const sticks = Villagers.sticksFor(600);
  continueAll(p);
  assert.equal(p.getInventory().getAmount(obj('village_trade_sticks')), sticks);
  assert.equal(Favour.points(p), 600 - sticks);
  assert.equal(varbit(p, 'chat_murc'), 7);
  assert.equal(varbit(p, 'cleanup_progress'), 5);
  // Murcaily has nothing more for a while; Layleen now gives.
  assert.equal(Villagers.canClaim(p, Common.data.villagers.find((v) => v.name === 'Murcaily')), false);
  assert.equal(talk(p, 'Layleen').handled, true);
  continueAll(p);
  assert.equal(varbit(p, 'chat_layleen'), 7);
  tick(300);
  assert.equal(varbit(p, 'chat_murc'), 6);
  tick(300 * 5);
  assert.equal(varbit(p, 'chat_murc'), 1);
  assert.equal(Villagers.canClaim(p, Common.data.villagers.find((v) => v.name === 'Murcaily')), true);
});

test("Murcaily's transcript: his explanation tells the player, and his conditions follow the progress", (t) => {
  const p = villager(t, { told: false });
  const definition = { getName: () => 'Murcaily' };
  assert.equal(Villagers.answerCondition({ player: p, definition, text: 'First time after completing Jungle Potion:' }), true);
  const line = { player: p, definition, text: "Well Bwana, if you're stuck for something to do, you could always do a bit of handymanship about the village and cut away the jungle that lies here about." };
  Villagers.toldOnLine(line);
  assert.equal(Common.progress(p), 0, 'not until the page is reached');
  line.before();
  assert.equal(Common.progress(p), 1);
  const ask = (text) => Villagers.answerCondition({ player: p, definition, text });
  assert.equal(ask('First time after completing Jungle Potion:'), false, 'his welcome back is said until he has told them');
  assert.equal(ask("If the player hasn't hacked away at jungle:"), true);
  Common.advance(p, 2);
  assert.equal(ask('If the player has hacked away at jungle:'), true);
  assert.equal(ask("First time after hacking away at jungle if the fence hasn't been repaired yet:"), true);
  assert.equal(ask("First time after hacking away at jungle if the fence hasn't been repaired yet:"), true, 'asking is not saying it');
  const hacked = { player: p, definition, text: "I see that you've been hacking away at the jungle...good, now if you have some thatching spars you can go and fix the fence." };
  Villagers.toldOnLine(hacked);
  hacked.before();
  assert.equal(ask("First time after hacking away at jungle if the fence hasn't been repaired yet:"), false, 'only the first time it is said');
  assert.equal(ask('First time after repairing the fence:'), false, 'the claim is its own Talk-to');
});

test('a machete on a spar makes 5 skewers; a skewer or an arrow shaft on a spider carcass makes a spider on stick or shaft', (t) => {
  const p = villager(t);
  const slotOfId = (itemId) => p.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  const slotOf = (name) => slotOfId(obj(name));
  // The real packet listener: a use of the slot the first item sits in on the slot of the second,
  // whichever of the two was clicked first.
  const use = (a, b) => UseItemPacketListener.itemOnItem(p, slotOf(a), slotOf(b));
  p.getInventory().add(new Item(obj('machette'), 1));
  p.getInventory().add(new Item(obj('thatching_spar_light'), 1));
  p.getInventory().add(new Item(obj('village_spider_carcass'), 3));
  p.getInventory().add(new Item(obj('arrow_shaft'), 3));
  use('machette', 'thatching_spar_light');
  assert.equal(p.getInventory().getAmount(obj('tbw_skewer_stick')), 5);
  assert.equal(p.getInventory().getAmount(obj('thatching_spar_light')), 0);
  assert.ok(p.messages.includes('You hack the spar into skewers.'));
  use('village_spider_carcass', 'tbw_skewer_stick');
  assert.equal(p.getInventory().getAmount(obj('tbw_skewer_stick')), 4);
  assert.equal(p.getInventory().getAmount(obj('village_spider_carcass')), 2);
  assert.equal(p.getInventory().getAmount(obj('tbw_spider_on_stick_raw')), 1);
  // The stick works with either item clicked first, too.
  use('tbw_skewer_stick', 'village_spider_carcass');
  assert.equal(p.getInventory().getAmount(obj('tbw_skewer_stick')), 3);
  assert.equal(p.getInventory().getAmount(obj('village_spider_carcass')), 1);
  assert.equal(p.getInventory().getAmount(obj('tbw_spider_on_stick_raw')), 2);
  // An arrow shaft is the Wiki's alternative to a skewer stick, and makes a spider on shaft
  // (Spider carcass, Spider on shaft (raw)); one shaft of the stack is used.
  use('arrow_shaft', 'village_spider_carcass');
  assert.equal(p.getInventory().getAmount(obj('arrow_shaft')), 2);
  assert.equal(p.getInventory().getAmount(obj('village_spider_carcass')), 0);
  assert.equal(p.getInventory().getAmount(obj('tbw_spider_on_shaft_raw')), 1);
  assert.equal(p.getInventory().getAmount(obj('tbw_spider_on_stick_raw')), 2, 'no extra stick spider');
  // ...and it works with the carcass clicked first, too.
  p.getInventory().add(new Item(obj('village_spider_carcass'), 1));
  use('village_spider_carcass', 'arrow_shaft');
  assert.equal(p.getInventory().getAmount(obj('arrow_shaft')), 1);
  assert.equal(p.getInventory().getAmount(obj('tbw_spider_on_shaft_raw')), 2);
  // A noted carcass is left alone on either tool: neither it nor the tool is spent, and no
  // spider is made (before the noted filter, the skewer stick was lost and the spider made anyway).
  const notedCarcass = core.ItemDefinition.forId(obj('village_spider_carcass')).getNoteId();
  p.getInventory().add(new Item(notedCarcass, 2));
  for (const tool of ['arrow_shaft', 'tbw_skewer_stick']) {
    const notes = p.getInventory().getAmount(notedCarcass);
    const tools = p.getInventory().getAmount(obj(tool));
    const spiders = p.getInventory().getAmount(obj('tbw_spider_on_shaft_raw'))
      + p.getInventory().getAmount(obj('tbw_spider_on_stick_raw'));
    UseItemPacketListener.itemOnItem(p, slotOfId(notedCarcass), slotOf(tool));
    assert.equal(p.getInventory().getAmount(notedCarcass), notes, `noted carcass kept with the ${tool}`);
    assert.equal(p.getInventory().getAmount(obj(tool)), tools, `no ${tool} spent`);
    assert.equal(p.getInventory().getAmount(obj('tbw_spider_on_shaft_raw'))
      + p.getInventory().getAmount(obj('tbw_spider_on_stick_raw')), spiders, 'no spider made');
  }
});

test('repairing the fence ends a hack, and hacking ends a repair', (t) => {
  const p = villager(t);
  mockRandom(t, () => 0.999);
  p.getInventory().add(new Item(obj('thatching_spar_light'), 3));
  click(p, LIGHT, 'Hack');
  tick(2);
  click(p, FENCE, 'Repair');
  assert.equal(Jungle._sessions.has(p), false);
  assert.equal(Fence._sessions.has(p), true);
  tick(2);
  click(p, LIGHT, 'Hack');
  assert.equal(Fence._sessions.has(p), false);
  assert.equal(Jungle._sessions.has(p), true);
});

test('two players on one fence: the one who finds it finished stops without spending a spar', (t) => {
  const a = villager(t);
  const b = villager(t);
  a.getInventory().add(new Item(obj('thatching_spar_light'), 4));
  b.getInventory().add(new Item(obj('thatching_spar_light'), 4));
  click(a, FENCE, 'Repair');
  tick(5);
  click(b, FENCE, 'Repair');
  tick(10 + 13 * 3);
  assert.equal(locAt(FENCE), loc('village_fence_fixedcomplete'));
  tick(13 * 3);
  assert.equal(locAt(FENCE), loc('village_fence_fixedcomplete'), 'never past finished');
  assert.equal(Fence._sessions.size, 0);
  const left = a.getInventory().getAmount(obj('thatching_spar_light')) + b.getInventory().getAmount(obj('thatching_spar_light'));
  assert.equal(8 - left, 4, 'one spar a stage, between them');
});

test('a teleport away ends a hack and a repair', (t) => {
  const p = villager(t);
  mockRandom(t, () => 0.999);
  click(p, LIGHT, 'Hack');
  tick(2);
  p.setLocation(new Location(3222, 3218, 0));
  tick(1);
  assert.equal(Jungle._sessions.has(p), false);
  const q = villager(t);
  q.getInventory().add(new Item(obj('thatching_spar_light'), 1));
  click(q, FENCE, 'Repair');
  tick(2);
  q.setLocation(new Location(3222, 3218, 0));
  tick(10);
  assert.equal(Fence._sessions.has(q), false);
  assert.equal(q.getInventory().getAmount(obj('thatching_spar_light')), 1);
  assert.equal(locAt(FENCE), loc('village_fence_rotten'));
});

test('a level-up pop-up holds the hack until it is continued', (t) => {
  const p = villager(t);
  mockRandom(t, () => 0);
  click(p, LIGHT, 'Hack');
  let resume = null;
  PluginManager.emitCustomEvent('level-up:popup-opened', { player: p, skill: core.Skill.WOODCUTTING, pause: (session, onResume) => { resume = onResume; } });
  tick(20);
  assert.equal(locAt(LIGHT), loc('tai_bwo_jungle_vegetation_easy_1'), 'held');
  resume();
  tick(7);
  assert.equal(locAt(LIGHT), loc('tai_bwo_jungle_vegetation_easy_2'));
});

test('the fence, like the jungle, waits for Jungle Potion and Murcaily', (t) => {
  const p = villager(t, { told: false });
  p.getInventory().add(new Item(obj('thatching_spar_light'), 1));
  assert.equal(click(p, FENCE, 'Repair').handled, true);
  assert.equal(Fence._sessions.has(p), false);
  assert.equal(p.getDialogueManager().isActive(), true);
  assert.equal(Common.progress(p), 0);
});

test('a claim with a full inventory and no sticks held is refused, and the villager stays due', (t) => {
  const p = villager(t);
  login(p); // the villagers' chat_ varbits, so Murcaily resolves as the player sees him
  Common.advance(p, 4);
  Favour.gain(p, 500);
  p.getInventory().add(new Item(obj('bones'), 28));
  talk(p, 'Murcaily');
  continueAll(p);
  assert.ok(p.messages.includes("You don't have enough inventory space."));
  assert.equal(Favour.points(p), 500);
  assert.equal(Villagers.cooldownOf(p, Common.data.villagers.find((v) => v.name === 'Murcaily')), 1);
});

test("My Arm's Big Adventure reads, spends and hands over favour through the cleanup's events", (t) => {
  const p = villager(t);
  Favour.gain(p, 650);
  const ask = { player: p, percentage: 0 };
  PluginManager.emitCustomEvent('tai-bwo-wannai-cleanup:favour', ask);
  assert.equal(ask.percentage, 65);
  PluginManager.emitCustomEvent('tai-bwo-wannai-cleanup:spend-favour', { player: p, percentage: 60 });
  assert.equal(Favour.points(p), 50);
  // Favour the quest granted itself before the minigame existed moves over once at login.
  p.setAttribute('my-arms-big-adventure:tai-bwo-favour', 60);
  login(p);
  assert.equal(Favour.points(p), 650);
  assert.equal(p.getAttribute('my-arms-big-adventure:tai-bwo-favour'), 0);
  login(p);
  assert.equal(Favour.points(p), 650, 'only once');
  assert.equal(varbit(p, 'favour_percentage'), 65, 'one owner of the varbit');
});

async function sharedWelcomePlay(t, player) {
  const hooks = PluginManager.interfaceActionClickHooks;
  const favourIndex = hooks.findIndex(hook => hook.handlerName === 'showAfterWelcome');
  const musicIndex = hooks.findIndex(hook => hook.handlerName === 'onMusicWelcomeAction');
  assert.ok(favourIndex >= 0 && musicIndex > favourIndex, 'real sorted plugin load puts Music after cleanup');
  const laterNames = new Set(['welcomePlay', 'handleWelcomeReady', 'onMusicWelcomeAction']);
  const later = hooks.slice(favourIndex + 1).filter(hook => laterNames.has(hook.handlerName));
  const seen = [];
  for (const hook of later) {
    const original = hook.handler;
    t.mock.method(hook, 'handler', event => { seen.push(hook.handlerName); return original(event); });
  }
  const flags = [], sender = player.getPacketSender(), sendFlags = sender.sendInterfaceFlagsRange;
  t.mock.method(sender, 'sendInterfaceFlagsRange', function (...args) {
    flags.push(args); return sendFlags.apply(this, args);
  });
  const event = { player, buttonId: (378 << 16) | 72, action: 1, handled: false };
  PluginManager.emitInterfaceActionClick(event);
  await Promise.resolve();
  assert.deepEqual(seen, later.map(hook => hook.handlerName), 'all later shared Play hooks run');
  assert.equal(event.handled, false, 'the shared welcome action remains non-consuming');
  assert.ok(flags.some(([uid, from, to, value]) => uid === ((239 << 16) | 11)
    && from === 0 && to > 0 && value === 62), 'the real late Music hook enables jukebox rows');
  assert.ok(flags.some(([uid, from, to, value]) => uid === ((239 << 16) | 4)
    && from === -1 && to === -1 && value === 60), 'now-playing actions also return');
}

test('shared welcome Play reaches later real listeners outside the village before cleanup starts', async t => {
  const p = villager(t, { told: false, machete: null });
  p.setLocation(new Location(3210, 3217, 0));
  login(p);
  await Promise.resolve(); // Drain login work, so only this Play can produce the observed flags.
  await sharedWelcomePlay(t, p);
  assert.equal(p.getAttribute(Common.ATTR.OVERLAY), false);
  assert.equal(Favour.points(p), 0);
});

test('logged in inside the village, the overlay waits for the welcome screen, then comes back', async (t) => {
  const p = villager(t);
  Favour.gain(p, 10);
  assert.equal(varbit(p, 'tbw_overlayopen'), 1);
  login(p);
  const mounts = [];
  const sender = p.getPacketSender();
  const sub = sender.sendSubInterface;
  t.mock.method(sender, 'sendSubInterface', function (uid, id) { mounts.push(id); return sub.apply(this, arguments); });
  await Promise.resolve(); // Welcome/login work has completed before observing the Play chain.
  await sharedWelcomePlay(t, p);
  const overlay = core.CacheDefinitions.getInterfaceId('village_community_score');
  assert.equal(mounts.filter(id => id === overlay).length, 1, 'cleanup restores its overlay once alongside other UI');
  assert.equal(varbit(p, 'tbw_overlayopen'), 1);
});

// ------------------------------------------------------------------ part 2: the jungle's events

const npc = (name) => id('Npc', name);
const entry = (key) => Common.data.events.table.find((e) => e.key === key);

/** Keep deterministic village rolls local while background plugins use their own randomness. */
function mockRandom(t, draw) {
  t.mock.method(Math, 'random', () => {
    const owner = PluginContext.current();
    return owner == null || owner === 'TaiBwoWannaiCleanup' ? draw() : originalRandom();
  });
}

/** Math.random answers from `values` in turn (then the last, again). */
function randoms(t, values) {
  let i = 0;
  mockRandom(t, () => values[Math.min(i++, values.length - 1)]);
}

test('the event chance: one more in 101 for each result, to 7; none at 0', (t) => {
  const p = villager(t, { events: true });
  mockRandom(t, () => 0.999);
  click(p, LIGHT, 'Hack');
  tick(7);
  assert.equal(varbit(p, 'eventchance'), 1);
  tick(9 * 8);
  assert.equal(varbit(p, 'eventchance'), 7, 'capped');
  assert.equal(Events._spawned.size, 0);
  assert.equal(Events.roll(villager(t, { events: true }), Common.data.jungle[0], null), false, 'a fresh counter never rolls');
});

test('an event takes the swing: the stall, then the message, the step back and the monster on the tile left', (t) => {
  const p = villager(t, { events: true });
  p.setLocation(new Location(LIGHT[0] + 1, LIGHT[1], 0));
  p.setAttribute(Events.COUNTER, 5);
  // The roll (hit), then the table: no gout tuber (0.99), then a snake (spider 22 + tribesman 21 = 43, of 99).
  randoms(t, [0, 0.99, 50 / 99]);
  const before = MapObjects.get(loc('tai_bwo_jungle_vegetation_easy_1'), at(LIGHT), null);
  click(p, LIGHT, 'Hack');
  tick(2);
  assert.equal(Jungle._sessions.has(p), false, 'the hack ends');
  assert.equal(varbit(p, 'eventchance'), 0);
  tick(1);
  assert.ok(p.messages.includes('A snake strikes by surprise.'));
  const [snake] = Events._spawned.keys();
  assert.ok(snake, 'a snake');
  assert.equal(snake.getId(), npc('tbwcu_snakejungle_appear'));
  assert.equal(snake.getLocation().getX(), LIGHT[0] + 1, 'on the tile the player left');
  assert.equal(locAt(LIGHT), before.getId(), 'the jungle is left as it was');
  tick(3);
  assert.equal(snake.getId(), npc('tbwcu_village_snake'), 'its attacking form');
  assert.equal(snake.getCombat().getTarget(), p);
});

test('the table follows the Wiki weights, and the gout tuber odds go 1/100 at 10 to 1/33 at 99', (t) => {
  const keys = [];
  for (let n = 0; n < 99; n++) {
    mockRandom(t, () => (n + 0.5) / 99);
    keys.push(Events.pick().key);
    t.mock.restoreAll();
  }
  const count = (key) => keys.filter((k) => k === key).length;
  assert.deepEqual([count('spider'), count('tribesman'), count('snake'), count('mosquito'), count('swarm17'), count('swarm20'), count('gemRock'), count('broodooCombat'), count('broodooPoison'), count('broodooDisease')], [22, 21, 21, 8, 7, 6, 5, 4, 3, 2]);
  assert.equal(Events.goutChance(10), 1 / 100);
  assert.equal(Events.goutChance(99), 1 / 33);
  assert.ok(Events.goutChance(50) > 1 / 100 && Events.goutChance(50) < 1 / 33);
});

test("a gout tuber: the plant, the finder's to dig with a spade, two digs, the tuber, the jungle cut back", (t) => {
  const finder = villager(t, { events: true });
  const other = villager(t, { events: true });
  finder.setLocation(new Location(LIGHT[0] + 1, LIGHT[1], 0));
  other.setLocation(new Location(LIGHT[0] - 1, LIGHT[1], 0));
  finder.setAttribute(Events.COUNTER, 7);
  randoms(t, [0, 0]); // the roll, then the gout tuber
  click(finder, LIGHT, 'Hack');
  tick(3);
  assert.equal(locAt(LIGHT) ?? MapObjects.get(loc('village_gout_tuber'), at(LIGHT), null)?.getId(), loc('village_gout_tuber'));
  assert.ok(finder.messages.includes('You hack away at the remaining bush to reveal an unusual plant.'));
  const plant = MapObjects.get(loc('village_gout_tuber'), at(LIGHT), null);
  // Both online, as the world's player list would say.
  t.mock.method(core.World, 'getPlayerByName', (name) => [finder, other].find((q) => q.getUsername() === name));
  const spade = (p) => PluginManager.emitItemOnObject({ player: p, object: plant, objectId: plant.getId(), item: new Item(obj('spade'), 1), itemId: obj('spade'), itemSlot: 0, location: { x: LIGHT[0], y: LIGHT[1], z: 0 }, handled: false });
  other.getInventory().add(new Item(obj('spade'), 1));
  spade(other);
  assert.deepEqual(other.messages, ["It's not yours to dig."]);
  finder.getInventory().add(new Item(obj('spade'), 1));
  spade(finder);
  tick(5);
  assert.equal(finder.getInventory().getAmount(obj('village_rare_tuber')), 0);
  tick(1);
  assert.equal(finder.getInventory().getAmount(obj('village_rare_tuber')), 1);
  assert.ok(finder.messages.includes('You dig up the plant and find a tuber.'));
  assert.equal(locAt(LIGHT), loc('tai_bwo_jungle_vegetation_easy_5'));
});

test('a Hack revealing a gem rock sends the game message and discovery sound once', (t) => {
  const p = villager(t, { events: true });
  const frames = gemPackets(p);
  p.setAttribute(Events.COUNTER, 7);
  randoms(t, [0, 0.99, 0.87]); // Event, no gout tuber, gem rock (85-89 of 99).
  hackPacket(p, MEDIUM);
  tick(3);
  assert.ok(Locs.find([9030], at(MEDIUM)));
  assert.ok(p.messages.includes('The jungle parts to reveal a gem-rich rock.'));
  assert.deepEqual(frames, [1270]);
});

function gemPackets(p) {
  const frames = [];
  const session = {
    getChannel: () => null,
    write: () => true,
    sendClientPacket(packet) {
      const buf = Buffer.from(packet);
      if (buf[0] === 120) {
        const end = buf.indexOf(0, 3);
        const text = buf.toString('latin1', 3, end);
        if (text.startsWith('You swing') || text.startsWith('You just mined')) frames.push([buf[end + 1], text]);
      }
      if (buf[0] === 131 && [1270, 2655].includes(buf.readUInt16BE(2))) frames.push(buf.readUInt16BE(2));
      if (buf[0] === 170 && buf.readUInt16BE(3) === 5474) {
        frames.push([5474, buf[5], ...Array.from({ length: buf[5] }, (_, i) => buf.readInt32BE(7 + i * 5))]);
      }
      return true;
    },
  };
  p.getSession = () => session;
  return frames;
}

function mineMedium(p) {
  p.setLocation(new Location(MEDIUM[0] + 1, MEDIUM[1], 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevel(core.Skill.MINING, 60).setCurrentLevel(core.Skill.MINING, 60);
  p.getInventory().add(new Item(obj('rune_pickaxe'), 1));
  Events.revealGemRock(p, Common.data.jungle[1], Locs.find([9015], at(MEDIUM)));
  const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
  new ObjectActionPacketListener().executeAction(p, 9030, MEDIUM[0], MEDIUM[1], 1);
  core.TaskManager.processWalkTo(p.getIndex());
  return GemRock._sessions.get(p).pickaxe.attemptIntervalTicks;
}

test('Mine sends spam and brackets each replacement timer with found_gem, including the stump', (t) => {
  const p = villager(t);
  const frames = gemPackets(p);
  const interval = mineMedium(p);
  assert.deepEqual(frames.splice(0), [1270, [105, 'You swing your pick at the rock.']]);
  let draw = 0.999;
  mockRandom(t, () => draw);
  tick(interval);
  assert.deepEqual(frames, [], 'miss');
  draw = 0;
  for (const id of [9031, 9032, 9014]) {
    tick(interval);
    assert.deepEqual(frames.splice(0), [
      [105, 'You just mined an Opal!'], 2655,
      [5474, 7, (MEDIUM[0] << 14) | MEDIUM[1], id, 10, 1, 99, 16765184, 0], 2655,
    ]);
    assert.ok(Locs.find([id], at(MEDIUM)));
  }
  tick(98);
  assert.equal(locAt(MEDIUM), 9014);
  tick();
  assert.equal(locAt(MEDIUM), 9015);
});

test('a gem clears the mining animation before the next swing, preserving a newer animation', (t) => {
  const p = villager(t);
  const interval = mineMedium(p);
  mockRandom(t, () => 0);
  tick(interval);
  assert.equal(p.getAnimation().getId(), 65535);
  p.resetUpdating(); // Clear the previous sequence mask as World does.
  tick();
  assert.equal(p.getAnimation().getId(), 624);
  p.resetUpdating();
  p.performAnimation(new core.Animation(390));
  tick(interval - 1);
  assert.equal(p.getInventory().getAmount(obj('uncut_opal')), 2);
  assert.equal(p.getAnimation().getId(), 390);
});

test('a full last slot still gets the timer and a single reset, then the rock expires', (t) => {
  const p = villager(t);
  const frames = gemPackets(p);
  const interval = mineMedium(p);
  p.getInventory().add(new Item(obj('bones'), 26));
  mockRandom(t, () => 0);
  tick(interval - 1);
  const generation = p.getAnimationGeneration();
  tick();
  assert.equal(p.getAnimationGeneration(), generation + 1);
  assert.equal(GemRock._sessions.has(p), false);
  assert.deepEqual(frames.slice(-3), [2655, [5474, 7, (MEDIUM[0] << 14) | MEDIUM[1], 9031, 10, 1, 99, 16765184, 0], 2655]);
  tick(98);
  assert.ok(Locs.find([9031], at(MEDIUM)));
  tick();
  assert.equal(locAt(MEDIUM), 9015);
});


test('a gem rock: Mine at 40 with a pickaxe, a gem a swing, 65 XP, three gems and it is gone', (t) => {
  const p = villager(t, { events: true });
  p.setLocation(new Location(LIGHT[0] + 1, LIGHT[1], 0));
  const jungle = MapObjects.get(loc('tai_bwo_jungle_vegetation_easy_1'), at(LIGHT), null);
  Events.revealGemRock(p, Common.data.jungle[0], jungle);
  const rock = () => [1, 2, 3].map((n) => MapObjects.get(loc(`village_gem_rock${n}`), at(LIGHT), null)).find(Boolean);
  assert.equal(rock().getId(), loc('village_gem_rock1'));
  const mine = () => PluginManager.emitObjectInteraction({ player: p, object: rock(), objectId: rock().getId(), definition: ObjectDefinition.forPlayer(rock().getId(), p), clickType: 1, location: { x: LIGHT[0], y: LIGHT[1], z: 0 }, handled: false });
  mine();
  assert.ok(p.messages.includes('You need a Mining level of 40 to mine this rock.'));
  p.getSkillManager().setMaxLevel(core.Skill.MINING, 60).setCurrentLevel(core.Skill.MINING, 60);
  p.messages.length = 0;
  mine();
  assert.deepEqual(p.messages, ['You need a pickaxe to mine this rock.']);
  p.getInventory().add(new Item(obj('rune_pickaxe'), 1));
  mockRandom(t, () => 0);
  const before = p.getSkillManager().getExperience(core.Skill.MINING);
  mine();
  tick(40);
  assert.equal(p.getInventory().getAmount(obj('uncut_opal')), 3, 'opal at the top of the table');
  assert.equal(p.getSkillManager().getExperience(core.Skill.MINING) - before, 65 * 3);
  assert.ok(p.messages.includes('You just mined an Opal!'));
  assert.equal(locAt(LIGHT), loc('tai_bwo_jungle_vegetation_easy_5'));
  assert.equal(GemRock._sessions.has(p), false);
});

test('a red topaz from a cleanup gem rock completes the Karamja Diary task; an opal does not', (t) => {
  const Progress = require('../plugins/achievements/diaries/Progress.AchievementDiaries');
  const karamja = require('../plugins/achievements/diaries/Data.AchievementDiaries').BY_KEY.get('karamja');
  const done = (p) => Progress.doneTasks(p, karamja).has('mine-a-red-topaz-from-a-gem-rock');
  const table = Common.data.events.gem.table;
  const mineAll = (gemName) => {
    const p = villager(t, { events: true });
    p.setLocation(new Location(LIGHT[0] + 1, LIGHT[1], 0));
    p.getSkillManager().setMaxLevel(core.Skill.MINING, 60).setCurrentLevel(core.Skill.MINING, 60);
    p.getInventory().add(new Item(obj('rune_pickaxe'), 1));
    Common.data.events.gem.table = table.filter(([item]) => item === gemName);
    try {
      mockRandom(t, () => 0);
      Events.revealGemRock(p, Common.data.jungle[0], MapObjects.get(loc('tai_bwo_jungle_vegetation_easy_1'), at(LIGHT), null));
      const rock = MapObjects.get(loc('village_gem_rock1'), at(LIGHT), null);
      PluginManager.emitObjectInteraction({ player: p, object: rock, objectId: rock.getId(), definition: ObjectDefinition.forPlayer(rock.getId(), p), clickType: 1, location: { x: LIGHT[0], y: LIGHT[1], z: 0 }, handled: false });
      tick(40);
    } finally {
      Common.data.events.gem.table = table;
    }
    assert.equal(p.getInventory().getAmount(obj(gemName)), 3);
    for (const entry of [...Locs._changed.values()]) entry.due = -1;
    Locs.process();
    return p;
  };
  assert.equal(done(mineAll('uncut_opal')), false);
  assert.equal(done(mineAll('uncut_red_topaz')), true);
});

function spawnFor(t, p, key) {
  const n = Events.spawn(p, entry(key), new Location(LIGHT[0] + 2, LIGHT[1], 0));
  tick(entry(key).turnAfter);
  return n;
}

test("kills: the threat's favour to the killer with the recorded message; mosquitoes' Agility; spiders only after a claim", (t) => {
  const p = villager(t, { events: true });
  p.setLocation(new Location(2771, 3062, 0));
  const kill = (n) => PluginManager.emitNpcDeath({ npc: n, killer: p, npcId: n.getId(), location: { x: 0, y: 0, z: 0 } });
  const snake = spawnFor(t, p, 'snake');
  kill(snake);
  assert.equal(Favour.points(p), 10);
  assert.ok(p.messages.includes('You gain favour for killing a threat to the village.'));
  const swarm = spawnFor(t, p, 'swarm20');
  const agility = p.getSkillManager().getExperience(core.Skill.AGILITY);
  kill(swarm);
  assert.equal(p.getSkillManager().getExperience(core.Skill.AGILITY) - agility, 75);
  assert.ok(p.messages.includes('You gain experience in agility for defeating such an agile foe.'));
  const spider = spawnFor(t, p, 'spider');
  kill(spider);
  assert.equal(Favour.points(p), 20, 'no spider favour before the first sticks');
  Common.advance(p, 5);
  mockRandom(t, () => 0);
  kill(spawnFor(t, p, 'spider'));
  assert.equal(Favour.points(p), 30, '1-2%');
});

test('a tribesman leaves only bones', (t) => {
  const p = villager(t, { events: true });
  const tribesman = spawnFor(t, p, 'tribesman');
  // NpcDrops' own pass: no table for this tribesman any more, and the bones added as content loot.
  const drops = [];
  PluginManager.emitCustomEvent('npc-drops:add', { player: p, npc: tribesman, npcId: tribesman.getId(), drops });
  assert.deepEqual(drops, [{ itemId: obj('bones'), amount: 1, noted: false }]);
});

test("Broodoo victims: a player's hits do at most 3; the right item hurts, with XP; the wrong one does nothing", (t) => {
  const p = villager(t, { events: true });
  const white = spawnFor(t, p, 'broodooCombat');
  // A multi-hit blow (claws, say): 3 in all between its hits, as it is queued (before its XP).
  const { HitDamage, HitMask } = core;
  const parts = [new HitDamage(20, HitMask.RED), new HitDamage(5, HitMask.RED), new HitDamage(0, HitMask.BLUE)];
  let total = null;
  const hit = { isAccurate: () => true, getHits: () => parts, getHandleAfterHitEffects: () => false, getAttacker: () => p, getTarget: () => white, getTotalDamage: () => total ?? 25, updateTotalDamage() { total = parts.reduce((sum, d) => sum + d.getDamage(), 0); } };
  PluginManager.emitPlayerDealtDamage({ player: p, target: white, hit });
  assert.deepEqual(parts.map((d) => d.getDamage()), [3, 0, 0]);
  assert.equal(total, 3);
  p.getInventory().add(new Item(obj('bones'), 1));
  const use = (n, item) => PluginManager.emitItemOnNpc({ player: p, target: n, npcId: n.getId(), targetIndex: 1, item: new Item(item, 1), itemId: item, slot: 0, interfaceId: 149, handled: false });
  use(white, obj('bones'));
  assert.ok(p.messages.includes('Nothing interesting happens.'));
  p.getInventory().add(new Item(obj('cabbage'), 1));
  mockRandom(t, () => 0);
  const cooking = p.getSkillManager().getExperience(core.Skill.COOKING);
  const hp = white.getHitpoints();
  use(white, obj('cabbage'));
  assert.equal(p.getInventory().getAmount(obj('cabbage')), 0);
  assert.equal(white.getHitpoints(), hp - 10);
  assert.equal(p.getSkillManager().getExperience(core.Skill.COOKING) - cooking, 20, 'twice the 10 it took');
  assert.equal(white.getCombat().getKiller(false), p, "the feeder's damage makes the kill theirs");
  p.getInventory().add(new Item(obj('cabbage') + 1, 1)); // noted
  use(white, obj('cabbage') + 1);
  assert.equal(white.getHitpoints(), hp - 10, 'a noted one does nothing');
  assert.equal(p.getInventory().getAmount(obj('cabbage') + 1), 1);
  const green = spawnFor(t, p, 'broodooPoison');
  const family = { itemId: obj('4doseantipoison'), family: null };
  PluginManager.emitCustomEvent('potions:dose-family', family);
  const [, , , three, four] = family.family.byDose;
  p.getInventory().add(new Item(four, 1));
  use(green, four);
  assert.equal(p.getInventory().getAmount(four), 0);
  assert.equal(p.getInventory().getAmount(three), 1, 'one dose used');
});

test("the poison victim's hit weakens: 1-3 off five combat stats, with the message", (t) => {
  const p = villager(t, { events: true });
  const skills = p.getSkillManager();
  for (const name of ['ATTACK', 'STRENGTH', 'DEFENCE', 'RANGED', 'MAGIC']) skills.setMaxLevel(core.Skill[name], 50).setCurrentLevel(core.Skill[name], 50);
  mockRandom(t, () => 0.999);
  Broodoo.weaken(p);
  for (const name of ['ATTACK', 'STRENGTH', 'DEFENCE', 'RANGED', 'MAGIC']) assert.equal(skills.getCurrentLevel(core.Skill[name]), 47);
  assert.ok(p.messages.includes('You feel incredibly weakened.'));
});

test('a spawn left alone goes after 50 minutes', (t) => {
  const p = villager(t, { events: true });
  const snake = spawnFor(t, p, 'snake');
  tick(3000 - 4);
  assert.equal(Events._spawned.has(snake), true);
  tick(2);
  assert.equal(Events._spawned.has(snake), false);
});

test('a pickup that fills the last slot during a swing: the result cuts nothing and gives nothing', (t) => {
  const p = villager(t);
  mockRandom(t, () => 0);
  p.getInventory().add(new Item(obj('bones'), 27));
  const xpBefore = xp(p);
  click(p, LIGHT, 'Hack');
  tick(4);
  // A shark on the player's own tile, taken through the pickup packet's own handler.
  const { ItemOnGroundManager } = core;
  const { PickupItemPacketListener } = require('../dist/net/packet/impl/PickupItemPacketListener');
  const here = p.getLocation();
  ItemOnGroundManager.registerLocation(p, new Item(obj('shark'), 1), here.clone());
  t.mock.method(p, 'busy', () => false);
  PickupItemPacketListener.pickup(p, obj('shark'), here.getX(), here.getY());
  // Standing on it, the walk-to completes at once (the listener's own callback).
  if (p.getInventory().getAmount(obj('shark')) === 0) p.getMovementQueue().process?.();
  assert.equal(p.getInventory().getFreeSlots(), 0, 'the shark took the last slot');
  tick(2);
  assert.equal(locAt(LIGHT), loc('tai_bwo_jungle_vegetation_easy_1'), 'the jungle is not cut');
  assert.equal(xp(p), xpBefore, 'no XP');
  tick(3);
  assert.equal(Favour.points(p), 0, 'no favour');
  assert.equal(Jungle._sessions.has(p), false);
  assert.ok(p.messages.includes('You have no space in your inventory for any further thatching spars.'));
});

// ------------------------------------------------------------------ #1347 review

/** A shark on the player's tile, taken through the pickup packet's own handler. */
function pickUpShark(t, p) {
  const { ItemOnGroundManager } = core;
  const { PickupItemPacketListener } = require('../dist/net/packet/impl/PickupItemPacketListener');
  const here = p.getLocation();
  ItemOnGroundManager.registerLocation(p, new Item(obj('shark'), 1), here.clone());
  t.mock.method(p, 'busy', () => false);
  PickupItemPacketListener.pickup(p, obj('shark'), here.getX(), here.getY());
  assert.equal(p.getInventory().getAmount(obj('shark')), 1, 'picked up');
}

test('a full bag at the dig: the plant stays, still the finder\'s, and no tuber is lost', (t) => {
  const p = villager(t, { events: true });
  p.setLocation(new Location(LIGHT[0] + 1, LIGHT[1], 0));
  const jungle = MapObjects.get(loc('tai_bwo_jungle_vegetation_easy_1'), at(LIGHT), null);
  Events.revealGout(p, Common.data.jungle[0], jungle);
  const plant = MapObjects.get(loc('village_gout_tuber'), at(LIGHT), null);
  p.getInventory().add(new Item(obj('spade'), 1));
  p.getInventory().add(new Item(obj('bones'), 27));
  PluginManager.emitItemOnObject({ player: p, object: plant, objectId: plant.getId(), item: new Item(obj('spade'), 1), itemId: obj('spade'), itemSlot: 0, location: { x: LIGHT[0], y: LIGHT[1], z: 0 }, handled: false });
  tick(6);
  assert.equal(p.getInventory().getAmount(obj('village_rare_tuber')), 0);
  assert.ok(MapObjects.get(loc('village_gout_tuber'), at(LIGHT), null), 'the plant is still there');
  assert.ok(p.messages.includes("You don't have enough inventory space."));
  assert.ok(!p.messages.includes('You dig up the plant and find a tuber.'));
  assert.equal(Events._finders.get(`${LIGHT[0]},${LIGHT[1]},0`)?.username, p.getUsername(), 'still theirs');
});

test('a pickup filling the bag while mining: no gem taken from the rock, no XP', (t) => {
  const p = villager(t, { events: true });
  p.setLocation(new Location(LIGHT[0] + 1, LIGHT[1], 0));
  p.getSkillManager().setMaxLevel(core.Skill.MINING, 60).setCurrentLevel(core.Skill.MINING, 60);
  p.getInventory().add(new Item(obj('rune_pickaxe'), 1));
  p.getInventory().add(new Item(obj('bones'), 26));
  const jungle = MapObjects.get(loc('tai_bwo_jungle_vegetation_easy_1'), at(LIGHT), null);
  Events.revealGemRock(p, Common.data.jungle[0], jungle);
  const rock = MapObjects.get(loc('village_gem_rock1'), at(LIGHT), null);
  mockRandom(t, () => 0);
  PluginManager.emitObjectInteraction({ player: p, object: rock, objectId: rock.getId(), definition: ObjectDefinition.forPlayer(rock.getId(), p), clickType: 1, location: { x: LIGHT[0], y: LIGHT[1], z: 0 }, handled: false });
  pickUpShark(t, p);
  const before = p.getSkillManager().getExperience(core.Skill.MINING);
  tick(20);
  assert.equal(p.getInventory().getAmount(obj('uncut_opal')), 0);
  assert.equal(p.getSkillManager().getExperience(core.Skill.MINING), before);
  assert.ok(MapObjects.get(loc('village_gem_rock1'), at(LIGHT), null), 'the rock still has its gems');
  assert.equal(GemRock._sessions.has(p), false);
  assert.ok(p.messages.includes('Your inventory is too full to hold any more gems.'));
});

test('a Broodoo victim takes its attacking form at full health (100), not its hidden form\'s', (t) => {
  const p = villager(t, { events: true });
  for (const key of ['broodooCombat', 'broodooPoison', 'broodooDisease']) {
    const victim = spawnFor(t, p, key);
    assert.equal(victim.getHitpoints(), 100, key);
    assert.equal(victim.getHitpoints(), victim.getMaxHitpoints());
  }
});

test('the poison victim weakens only when its hit lands and hurts', (t) => {
  const p = villager(t, { events: true });
  const skills = p.getSkillManager();
  skills.setMaxLevel(core.Skill.ATTACK, 50).setCurrentLevel(core.Skill.ATTACK, 50);
  const green = spawnFor(t, p, 'broodooPoison');
  const Method = Broodoo.combatClass();
  const blow = () => {
    const method = new Method(green);
    method.start(green, p);
    return method.hits(green, p)[0].getHits()[0];
  };
  blow(); // dropped with its caster: never applied
  tick(4);
  assert.equal(skills.getCurrentLevel(core.Skill.ATTACK), 50, 'a hit that never lands drains nothing');
  blow().notifyApplied(0);
  assert.equal(skills.getCurrentLevel(core.Skill.ATTACK), 50, 'a hit that does nothing drains nothing');
  blow().notifyApplied(4);
  assert.ok(skills.getCurrentLevel(core.Skill.ATTACK) < 50);
  assert.ok(p.messages.includes('You feel incredibly weakened.'));
});


// Exercise an earned first claim through the registered fence, NPC and dialogue handlers.
test('native villager rewards preserve earned favour when trading sticks cannot fit', async (t) => {
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { SkillManager } = require('../dist/game/content/skill/SkillManager');
  const { MAX_STACK_AMOUNT } = require('../dist/game/model/container/StackType');
  const stick = obj('village_trade_sticks');
  const spar = obj('thatching_spar_light');
  const murcaily = Common.data.villagers.find((v) => v.first === true);
  assert.equal(murcaily.name, 'Murcaily');
  assert.equal(stick, core.ItemIdentifiers.TRADING_STICKS);
  assert.equal(core.ItemDefinition.forId(stick).isStackable(), true);
  assert.equal(Common.data.spars.find((s) => s.item === 'thatching_spar_light').points, 1);

  for (const mode of ['room', 'last stack space', 'full pack without sticks', 'capped stack']) {
    await t.test(mode, async (t) => {
      const channel = {
        kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
        close() {}, onData() {}, onError() {}, onClose() {},
      };
      const p = new Player(new PlayerSession(channel));
      p.setIndex(index++);
      p.setUsername('stickclaim' + p.getIndex());
      p.setRegistered(true);
      p.setLocation(new Location(FENCE[0] + 1, FENCE[1], FENCE[2]));
      p.needsPlacement = false;
      const connection = new ClientConnection(channel);
      connection.player = p;
      // Quest completion and the explanation are prior state; the repair earns the favour.
      jungleQuest.setStage(p, jungleQuest.completionValue);
      Common.advance(p, Common.data.progress.told);
      assert.equal(jungleQuest.isComplete(p), true);
      assert.equal(Favour.points(p), 0);
      PluginManager.emitPlayerLogin({ player: p, username: p.getUsername() });
      p.closeInterruptibleInterfaces();
      const skills = p.getSkillManager();
      const woodcutting = core.Skill.WOODCUTTING;
      skills.setExperience(woodcutting, SkillManager.getExperienceForLevel(99))
        .setMaxLevel(woodcutting, 99).setCurrentLevel(woodcutting, 99);
      assert.equal(skills.getMaxLevel(woodcutting), 99);
      assert.equal(skills.getCurrentLevel(woodcutting), 99);
      const inv = p.getInventory();
      const machete = obj('machette_redtopaz');
      p.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(machete));
      inv.add(new Item(spar), false);
      const near = mode === 'last stack space' || mode === 'capped stack';
      if (near) inv.add(new Item(stick, MAX_STACK_AMOUNT - 1), false);
      const npc = core.NPC.create(id('Npc', `${murcaily.npc}_multinpc`) ?? id('Npc', murcaily.npc),
        new Location(FENCE[0] + 1, FENCE[1] + 1, FENCE[2]));
      assert.equal(core.World.getNpcs().add(npc), true);
      assert.equal(npc.getCurrentDefinition(p).getName(), murcaily.name);
      t.after(() => {
        p.closeInterruptibleInterfaces();
        PluginManager.emitPlayerDisconnect({ player: p, username: p.getUsername() });
        PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() });
        p.setRegistered(false);
        core.TaskManager.cancelTasks(p.getIndex());
        core.TaskManager.cancelTasks(p);
        core.World.getNpcs().remove(npc);
        for (const ground of core.World.getItems().filter((g) => g.getOwner() === p.getUsername())) {
          core.ItemOnGroundManager.deregister(ground);
        }
      });
      const gains = [];
      const addXp = skills.addExperience.bind(skills);
      t.mock.method(skills, 'addExperience', (skill, amount, multipliers) => {
        gains.push({ skill: skill.getIndex(), amount, multipliers: !!multipliers });
        return addXp(skill, amount, multipliers);
      });
      const stores = (itemId) => ({
        inventory: inv.getAmount(itemId), equipment: p.getEquipment().getAmount(itemId),
        bank: p.getBanks().reduce((n, b, tab) => n +
          (b && tab !== core.Bank.BANK_SEARCH_TAB_INDEX ? b.getAmount(itemId) : 0), 0),
        floor: core.World.getItems().filter((g) => !g.isPendingRemoval() && g.getOwner() === p.getUsername() &&
          g.getPrivateArea() === p.getPrivateArea() && g.getItem().getId() === itemId)
          .reduce((n, g) => n + g.getItem().getAmount(), 0),
      });
      const owned = (itemId) => Object.values(stores(itemId)).reduce((n, amount) => n + amount, 0);
      const state = () => ({
        mode, sticks: stores(stick), favour: Favour.points(p), cooldown: Villagers.cooldownOf(p, murcaily),
        progress: Common.progress(p), spar: stores(spar), machete: stores(machete), gains: [...gains],
      });
      let turns = 0;
      const turn = () => {
        assert.ok(++turns <= 48, 'bounded native phase budget');
        p.resetUpdating();
        cycle++;
        core.TaskManager.process();
        connection.processTurnPackets();
        const queue = p.getMovementQueue();
        queue.beginCycle();
        queue.processEntityPursuit();
        if (queue.hasPendingWork()) queue.process();
        core.TaskManager.processWalkTo(p.getIndex());
      };
      const send = async (packet) => { await connection.dispatch([packet]); turn(); };
      if (mode === 'capped stack') {
        const here = p.getLocation();
        core.ItemOnGroundManager.registerLocation(p, new Item(stick), here.clone());
        assert.equal(stores(stick).floor, 1);
        await send({ type: 'ground_item_action', itemId: stick, x: here.getX(), y: here.getY(), option: 'Take', optionIndex: 3 });
        for (let n = 0; n < 6 && stores(stick).floor; n++) turn();
        assert.equal(inv.getAmount(stick), MAX_STACK_AMOUNT, 'native pickup fills the stack');
        assert.equal(stores(stick).floor, 0);
      }
      const fence = Locs.find(Common.data.fence.locs.map(loc), at(FENCE));
      assert.ok(fence, 'actual loaded fence');
      const option = ObjectDefinition.forPlayer(fence.getId(), p).getInteractions().indexOf('Repair') + 1;
      assert.ok(option > 0);
      const xpBefore = skills.getExperience(woodcutting);
      await send({ type: 'object_option', id: fence.getId(), x: FENCE[0], y: FENCE[1], clickType: option, action: 'Repair' });
      for (let n = 0; n < 22 && Favour.points(p) === 0; n++) turn();
      assert.equal(Favour.points(p), 1, 'repair earns one favour point');
      assert.equal(owned(spar), 0, 'repair consumes the light spar');
      assert.equal(Common.progress(p), Common.data.progress.repaired);
      assert.ok(skills.getExperience(woodcutting) > xpBefore);
      assert.equal(skills.getCurrentLevel(woodcutting), 99);
      assert.equal(skills.getMaxLevel(woodcutting), 99);
      assert.deepEqual(gains, [{ skill: woodcutting.getIndex(), amount: 28.1, multipliers: false }]);
      if (mode === 'full pack without sticks') {
        while (inv.getFreeSlots() > 0) inv.add(new Item(core.ItemIdentifiers.LOGS), false);
      }
      const logs = stores(core.ItemIdentifiers.LOGS);
      const repairGains = gains.map((g) => ({ ...g }));
      assert.equal(Villagers.canClaim(p, murcaily), true);
      assert.equal(Villagers.cooldownOf(p, murcaily), 1);
      assert.equal(Villagers.sticksFor(Favour.points(p)), 1, 'the current invoice');
      assert.equal(inv.getAddableAmount(new Item(stick)), mode === 'capped stack' || mode === 'full pack without sticks' ? 0 : 1);
      const before = state();
      const valueBefore = owned(stick) + Favour.points(p);
      const talkOption = npc.getCurrentDefinition(p).getActions().indexOf('Talk-to') + 1;
      assert.ok(talkOption > 0);
      await send({ type: 'npc_option', index: npc.getIndex(), clickType: talkOption });
      const manager = p.getDialogueManager();
      const sender = p.getPacketSender();
      const speech = manager.getCurrent();
      assert.ok(speech instanceof core.NpcDialogue);
      assert.equal(speech.getText(), Common.message('firstClaim'));
      assert.equal(manager.getOwner(), undefined);
      assert.equal(sender.getChatboxGroupId(), 231);
      const mount = sender.subInterfaceTargets.get(231);
      assert.ok(mount);
      assert.equal(sender.getSubInterfaceAt(mount.targetUid), mount);
      assert.deepEqual(state(), before, 'the offer does not consume resources');
      await send({ type: 'dialogue_continue', widgetId: (231 << 16) | 5, childIndex: -1 });
      const end = state();
      const details = JSON.stringify({ before, after: end });
      assert.equal(owned(stick) + Favour.points(p), valueBefore, 'earned favour/payment conservation: ' + details);
      const credited = owned(stick) - Object.values(before.sticks).reduce((n, amount) => n + amount, 0);
      assert.ok(credited === 0 || credited === 1, details);
      if (mode === 'room' || mode === 'last stack space') assert.equal(credited, 1, details);
      if (mode === 'full pack without sticks') assert.equal(credited, 0, details);
      assert.equal(Favour.points(p), 1 - credited, details);
      assert.equal(Villagers.cooldownOf(p, murcaily), credited ? 7 : 1, details);
      assert.equal(Common.progress(p), credited ? Common.data.progress.claimed : Common.data.progress.repaired, details);
      assert.deepEqual(stores(core.ItemIdentifiers.LOGS), logs);
      assert.equal(owned(spar), 0);
      assert.equal(owned(machete), 1);
      assert.deepEqual(gains, repairGains, 'the payout adds no XP beyond the repair');
    });
  }
});

test('the gout tuber roll asks minigame:chance: 1 (or no answer) keeps the level\'s odds, 2 doubles them', (t) => {
  const asked = [];
  let multiplier = 1;
  const emit = Common.api.emitCustomEvent;
  t.mock.method(Common.api, 'emitCustomEvent', function (name, request) {
    if (name === 'minigame:chance') {
      asked.push({ ...request });
      request.multiplier = multiplier;
      return undefined;
    }
    return emit.call(this, name, request);
  });
  const p = villager(t);
  // 99 Woodcutting: 1/33. A roll of 1.5/33 misses it and finds the tuber at twice it.
  mockRandom(t, () => 1.5 / 33);
  assert.equal(Events.goutFound(p), false);
  multiplier = 2;
  assert.equal(Events.goutFound(p), true);
  assert.deepEqual(asked, [1, 2].map(() => ({ player: p, minigame: 'tai-bwo-wannai-cleanup', kind: 'gout-tuber', multiplier: 1 })));
});

test('claimed sticks are asked as minigame:points: an answer is what is handed over, the favour spent is the sticks\' own', (t) => {
  const asked = [];
  const emit = Common.api.emitCustomEvent;
  t.mock.method(Common.api, 'emitCustomEvent', function (name, request) {
    if (name === 'minigame:points') {
      asked.push({ ...request });
      request.points *= 2;
      return undefined;
    }
    return emit.call(this, name, request);
  });
  const p = villager(t);
  login(p);
  Favour.gain(p, 600);
  Common.advance(p, 4);
  talk(p, 'Murcaily');
  const sticks = Villagers.sticksFor(600);
  continueAll(p);
  assert.deepEqual(asked, [{ player: p, minigame: 'tai-bwo-wannai-cleanup', points: sticks }]);
  assert.equal(p.getInventory().getAmount(obj('village_trade_sticks')), sticks * 2);
  assert.equal(Favour.points(p), 600 - sticks);
});

test("content's minigame:points raises favour earned in the village, not favour handed over by an event", (t) => {
  const p = villager(t);
  PluginManager.createApi('FavourBoostTest').onCustomEvent('minigame:points', (request) => {
    if (request.player === p && request.minigame === 'tai-bwo-wannai-cleanup-favour') request.points *= 4;
  });
  const before = Favour.points(p);
  Favour.earn(p, 10);
  assert.equal(Favour.points(p) - before, 40);
  PluginManager.emitCustomEvent('tai-bwo-wannai-cleanup:add-favour', { player: p, percentage: 1 });
  assert.equal(Favour.points(p) - before, 50, "an event's 1% stays 1%");
});

for (const paused of [false, true]) {
  test('shutdown retires ' + (paused ? 'paused' : 'active') + ' Hack even if play resumes', (t) => {
    mockRandom(t, () => 0);
    const { p, cuts, assertCancelled } = pendingCut(t);
    let resume;
    if (paused) {
      PluginManager.emitCustomEvent('level-up:popup-opened', {
        player: p, pause(session, next) { resume = next; },
      });
      assert.ok(Jungle._sessions.get(p).paused);
      p.performAnimation(855);
    }
    PluginManager.emitServerShutdown({});
    assertCancelled();
    assert.equal(p.getAnimation().getId(), paused ? 855 : 65535);
    resume?.();
    tick(10);
    assertCancelled();
    hackPacket(p, LIGHT);
    tick(13);
    assert.equal(p.getInventory().getAmount(6281), 1);
    assert.equal(cuts.length, 4);
  });
}

for (const [woodcutting, interval] of [[10, 16], [55, 12], [71, 10], [89, 9], [90, 8], [99, 8]]) {
  test('Hack opening, repeat, chip and event ticks at ' + woodcutting, (t) => {
    const p = villager(t, { woodcutting, events: true });
    mockRandom(t, () => 0.999);
    const chips = [], rolls = [], results = [], busy = [];
    const start = cycle;
    t.mock.method(Events, 'roll', () => { rolls.push(cycle - start); return false; });
    t.mock.method(p.getPacketSender(), 'sendGlobalGraphic', () => chips.push(cycle - start));
    hackPacket(p, LIGHT);
    const first = interval - 3;
    for (let i = 1; i <= first + interval; i++) {
      const before = xp(p);
      tick();
      if (xp(p) !== before) results.push(i);
      if (varbit(p, 'busy')) busy.push(i);
    }
    assert.deepEqual(results, [first, first + interval]);
    assert.deepEqual(chips, results.flatMap(n => [n - 4, n - 2]).filter(n => n !== 1));
    assert.deepEqual(rolls, results.flatMap(n => Array.from({ length: first - 2 }, (_, j) => n - first + 2 + j)));
    assert.deepEqual(busy, [first + 1, first + 2]);
  });
}

function connectedVillager(t, options) {
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = villager(t, { ...options, session: new PlayerSession(channel) });
  const connection = new ClientConnection(channel);
  connection.player = p;
  p.needsPlacement = false;
  async function send(packet) {
    await connection.dispatch([packet]);
    connection.processTurnPackets();
    core.TaskManager.processWalkTo(p.getIndex());
  }
  return { p, send, connection };
}

function hackOption(tile) {
  return { type: 'object_option', id: locAt(tile), x: tile[0], y: tile[1], clickType: 4 };
}

for (const offset of [5, 6, 7]) {
  test('Hack switches bushes during the result pause at tick ' + offset, async (t) => {
    const { p, send } = connectedVillager(t);
    mockRandom(t, () => 0.999);
    const first = [2767, 3056, 0];
    p.setLocation(at([2766, 3056, 0]));
    const before = xp(p);
    await send(hackOption(first));
    tick(offset);
    const original = Jungle._sessions.get(p);
    assert.ok(original.location.equals(at(first)));
    assert.equal(xp(p) - before, 1);
    await send(hackOption(first));
    assert.equal(Jungle._sessions.get(p), original);
    await send(hackOption(MEDIUM));
    tick(4);
    assert.ok(Jungle._sessions.get(p).location.equals(at(MEDIUM)));
    assert.equal(p.getPacketSender().getVarbit(id('Varbit', 'busy')), 0);
    tick();
    assert.equal(xp(p) - before, 2);
  });
}

test('same-bush Hack clicks at 9221-9223 keep the level-71 result at 9227', async (t) => {
  const { p, send } = connectedVillager(t, { woodcutting: 71 });
  mockRandom(t, () => 0.999);
  p.setLocation(at([2771, 3061, 0]));
  const before = xp(p);
  for (let turn = 9221; turn <= 9227; turn++) {
    if (turn <= 9223) await send(hackOption(LIGHT));
    tick();
    assert.equal(xp(p) - before, turn === 9227 ? 1 : 0);
  }
});

function beforeSettlement(p, kind) {
  if (kind === 'event') {
    p.setAttribute(Events.COUNTER, 7);
    click(p, MEDIUM, 'Hack');
    tick(2);
    assert.equal(varbit(p, 'eventchance'), 0);
    assert.ok(!Jungle._sessions.has(p));
  } else if (kind === 'cut') {
    click(p, LIGHT, 'Hack');
    tick(4);
    assert.ok(Jungle._sessions.has(p));
  } else if (kind === 'repair') {
    p.getInventory().add(new Item(obj('thatching_spar_light'), 1));
    click(p, FENCE, 'Repair');
    tick(9);
    assert.ok(Fence._sessions.has(p));
  } else {
    startMining(p);
    tick(GemRock._sessions.get(p).pickaxe.attemptIntervalTicks - 1);
  }
  const inventory = p.getInventory();
  const woodcutting = xp(p);
  const mining = p.getSkillManager().getExperience(core.Skill.MINING);
  return function assertUnpaid() {
    assert.equal(locAt(MEDIUM), 9015);
    assert.equal(Events._spawned.size, 0);
    assert.ok(Locs.find([kind === 'mine' ? 9030 : 9010], at(LIGHT)));
    assert.equal(locAt(FENCE), loc('village_fence_rotten'));
    assert.equal(inventory.getAmount(obj('thatching_spar_light')), kind === 'repair' ? 1 : 0);
    assert.equal(inventory.getAmount(obj('uncut_opal')), 0);
    assert.equal(xp(p), woodcutting);
    assert.equal(p.getSkillManager().getExperience(core.Skill.MINING), mining);
    for (const action of [Jungle, Fence, GemRock]) assert.equal(action._sessions.has(p), false);
  };
}

function joinWorld(p) {
  p.setAttribute('bot-skip-persistence', true);
  p.setRegistered(false);
  assert.ok(core.World.getPlayers().add(p));
}

test('a revealed snake does not attack a player queued for removal', (t) => {
  const { p } = connectedVillager(t);
  joinWorld(p);
  const snake = entry('snake');
  const npc = Events.spawn(p, snake, at(LIGHT));
  const attack = t.mock.method(npc.getCombat(), 'attack', () => {});
  tick(snake.turnAfter - 1);
  assert.ok(npc.isRegistered());
  p.requestLogout();
  cycle++;
  core.World.process();
  assert.equal(p.isRegistered(), false);
  assert.equal(attack.mock.callCount(), 0);
});

for (const kind of ['event', 'cut', 'repair', 'mine']) {
  test('queued logout prevents ' + kind + ' before World removal', (t) => {
    const { p } = connectedVillager(t, { events: kind === 'event' });
    joinWorld(p);
    mockRandom(t, () => 0);
    const assertUnpaid = beforeSettlement(p, kind);
    p.requestLogout();
    assert.ok(p.isRegistered() && p.isQueuedToLeave());
    cycle++;
    core.World.process();
    assert.equal(p.isRegistered(), false);
    assertUnpaid();
  });

  for (const bot of [false, true]) for (const close of [false, true]) {
    test('equipment stats stop ' + kind + (bot ? ' for unwatched bot' : ' for player') +
        (close ? ' even when closed immediately' : ' while retaining busy'), async (t) => {
      const { p, send } = connectedVillager(t, { events: kind === 'event' });
      p.setPlayerBot(bot);
      assert.equal(p.isUnwatchedBot(), bot);
      mockRandom(t, () => 0);
      const assertUnpaid = beforeSettlement(p, kind);
      const sender = p.getPacketSender();
      await send({ type: 'widget_action', widgetId: (387 << 16) | 1, groupId: 387, childId: 1, buttonNum: 1, slot: 0 });
      assert.equal(p.getInterfaceId(), 84);
      if (close) await send({ type: 'interface_close' });
      const writes = sender.getBusyWrites();
      tick(2);
      assert.equal(p.getInterfaceId() === 84, !close);
      assert.equal(sender.getBusyWrites(), writes);
      if (!close) assert.ok(sender.isBusyModal());
      assertUnpaid();
    });
  }
}

test('Inventory side tab leaves a pending cut running', async (t) => {
  const { p, send } = connectedVillager(t);
  mockRandom(t, () => 0);
  beforeSettlement(p, 'cut');
  await send({ type: 'widget_action', widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1, slot: 0 });
  tick();
  assert.equal(locAt(LIGHT), 9011);
});

for (const after of [0, 1]) {
  test('another busy writer owns the pulse at result +' + after, (t) => {
    const p = villager(t);
    mockRandom(t, () => 0.999);
    click(p, LIGHT, 'Hack');
    tick(5 + after);
    const sender = p.getPacketSender();
    sender.sendVarbit(id('Varbit', 'busy'), 1);
    const writes = sender.getBusyWrites();
    tick(4);
    assert.equal(sender.getBusyWrites(), writes);
    assert.equal(varbit(p, 'busy'), 1);
  });
}

function startMining(p) {
  p.getSkillManager().setMaxLevel(core.Skill.MINING, 60).setCurrentLevel(core.Skill.MINING, 60);
  p.getInventory().add(new Item(obj('rune_pickaxe'), 1));
  Events.revealGemRock(p, Common.data.jungle[0], Locs.find([9010], at(LIGHT)));
  const object = Locs.find([9030], at(LIGHT));
  PluginManager.emitObjectInteraction({ player: p, object, objectId: object.getId(),
    definition: ObjectDefinition.forPlayer(object.getId(), p), clickType: 1,
    location: { x: LIGHT[0], y: LIGHT[1], z: 0 }, handled: false });
  assert.ok(GemRock._sessions.has(p));
}

for (const change of ['loss', 'drain', 'replacement']) {
  test('gem roll rechecks the usable pickaxe and Mining on ' + change, (t) => {
    const p = villager(t);
    mockRandom(t, () => 0);
    startMining(p);
    tick(GemRock._sessions.get(p).pickaxe.attemptIntervalTicks - 1);
    if (change === 'drain') p.getSkillManager().setCurrentLevel(core.Skill.MINING, 39);
    else p.getInventory().delete(obj('rune_pickaxe'), 1);
    if (change === 'replacement') p.getInventory().add(new Item(obj('bronze_pickaxe'), 1));
    tick();
    assert.ok(Locs.find([9030], at(LIGHT)));
    assert.equal(p.getInventory().getAmount(obj('uncut_opal')), 0);
    assert.equal(GemRock._sessions.has(p), change === 'replacement');
    if (change === 'replacement') {
      assert.equal(GemRock._sessions.get(p).pickaxe.id, obj('bronze_pickaxe'));
      tick(10);
      assert.ok(p.getInventory().contains(obj('uncut_opal')));
    }
  });
}

test('unequipping cancels repair, the warning survives Inventory and wielding permits retry', async (t) => {
  const p = villager(t);
  p.getInventory().add(new Item(obj('thatching_spar_light'), 1));
  click(p, FENCE, 'Repair');
  tick(9);
  p.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(-1, 0));
  tick();
  assert.equal(Fence._sessions.has(p), false);
  assert.equal(locAt(FENCE), loc('village_fence_rotten'));
  assert.equal(p.getInventory().getAmount(obj('thatching_spar_light')), 1);
  p.getInventory().add(new Item(obj('machette'), 1));
  click(p, FENCE, 'Repair');
  assert.equal(Fence._sessions.has(p), false);
  const warning = p.getDialogueManager().getCurrent();
  assert.equal(warning.getItemId(), obj('machette'));
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const c = new ClientConnection({ kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  c.player = p;
  p.needsPlacement = false;
  assert.equal(p.getInventory().getItems()[0].getId(), obj('thatching_spar_light'));
  await c.dispatch([{ type: 'widget_action', widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1, slot: 0 }]);
  c.processTurnPackets();
  tick();
  assert.equal(p.getDialogueManager().getCurrent(), warning);
  await c.dispatch([{ type: 'dialogue_continue', widgetId: 193 << 16, childIndex: 0 }]);
  c.processTurnPackets();
  assert.equal(p.getDialogueManager().isActive(), false);
  p.getInventory().delete(obj('machette'), 1);
  p.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(obj('machette'), 1));
  click(p, FENCE, 'Repair');
  tick(10);
  assert.equal(locAt(FENCE), loc('village_fence_fixed1'));
});

async function stopCalledOff(t) {
  const saves = require('../dist/game/GameConstants').GameConstants.PLAYER_PERSISTENCE;
  const refused = t.mock.method(saves, 'refusedAtShutdown', async () => { throw new Error('write failed'); });
  const error = console.error;
  const log = t.mock.method(console, 'error', (...args) => {
    if (!String(args[0]).startsWith('[shutdown] Persistence failed')) error(...args);
  });
  try {
    await Server.gracefulShutdown('test');
    assert.equal(refused.mock.callCount(), 1);
    assert.equal(Server.isShuttingDown(), false);
  } finally {
    log.mock.restore();
    refused.mock.restore();
  }
}

for (const kind of ['walk', 'adjacent tile', 'moveTo', 'obstacle', 'death', 'shutdown', 'logout',
  'ANCIENT', 'LUNAR', 'ARCEUUS', 'LEVER', 'LADDER_UP', 'PURO_PURO']) {
  test('pending event, fence and gem rock yield on ' + kind, async (t) => {
    const event = villager(t, { events: true });
    const miner = villager(t, { events: true });
    const builder = villager(t, { events: true });
    mockRandom(t, () => 0);
    builder.getInventory().add(new Item(obj('thatching_spar_light'), 1));
    click(builder, FENCE, 'Repair');
    startMining(miner);
    event.setAttribute(Events.COUNTER, 7);
    click(event, MEDIUM, 'Hack');
    tick(2);
    assert.equal(varbit(event, 'eventchance'), 0);
    const players = [event, builder, miner];
    const runner = require('../plugins/skills/agility/ObstacleRunner.Agility');
    for (const p of players) {
      const here = p.getLocation();
      const next = new Location(here.getX(), here.getY() + 1, here.getZ());
      if (kind === 'walk') p.getMovementQueue().addSteps(next);
      else if (kind === 'adjacent tile') p.setLocation(next);
      else if (kind === 'moveTo') p.moveTo(here.clone());
      else if (kind === 'obstacle') runner.run({ player: p }, [{ wait: 10 }], { busyVarbit: false });
      else if (kind === 'death') p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0);
      else if (kind === 'logout') {
        p.setAttribute('bot-skip-persistence', true);
        p.onLogout();
      } else if (kind !== 'shutdown') core.TeleportHandler.teleport(p, new Location(3222, 3218, 0), core.TeleportType[kind], false);
    }
    if (kind === 'shutdown') await stopCalledOff(t);
    tick();
    assert.equal(GemRock._sessions.has(miner), false);
    assert.equal(Fence._sessions.has(builder), false);
    assert.equal(locAt(MEDIUM), 9015);
    assert.equal(Events._spawned.size, 0);
    if (kind === 'walk') assert.ok(event.getMovementQueue().size() > 0);
    if (kind === 'obstacle') assert.ok(players.every(p => p.getMovementQueue().isMovementBlocked()));
    tick(15);
    assert.ok(Locs.find([9030], at(LIGHT)));
    assert.equal(locAt(FENCE), loc('village_fence_rotten'));
    assert.equal(builder.getInventory().getAmount(obj('thatching_spar_light')), 1);
  });
}

test('malformed progress and event counters cannot unlock actions or force a roll', (t) => {
  const p = villager(t, { events: true });
  for (const value of [Infinity, -1, 1.5, [5], '5', 999]) {
    p.setAttribute(Common.ATTR.PROGRESS, value);
    p.setAttribute(Events.COUNTER, value);
    assert.equal(Common.progress(p), 0);
    Events.counted(p);
    assert.equal(varbit(p, 'eventchance'), 1);
  }
});

for (const reverse of [false, true]) {
  test('a full bag must fit the whole skewer recipe, reverse=' + reverse, t => {
    const { MAX_STACK_AMOUNT } = require('../dist/game/model/container/StackType');
    const p = villager(t), inv = p.getInventory();
    const spar = obj('thatching_spar_light'), tool = obj('machette'), sticks = obj('tbw_skewer_stick');
    const spider = obj('village_spider_carcass');
    const use = (a, b) => UseItemPacketListener.itemOnItem(p,
      inv.getSlotForItemId(reverse ? b : a), inv.getSlotForItemId(reverse ? a : b));
    for (const id of [spar, tool, spider]) inv.add(new Item(id, 1), false);
    inv.add(new Item(sticks, MAX_STACK_AMOUNT - 4), false);
    inv.add(new Item(core.ItemIdentifiers.LOGS, inv.getFreeSlots()), false);
    assert.equal(inv.getFreeSlots(), 0);
    use(spar, tool);
    assert.equal(inv.getAmount(spar), 1);
    assert.equal(inv.getAmount(sticks), MAX_STACK_AMOUNT - 4);
    assert.ok(!p.messages.includes('You hack the spar into skewers.'));
    use(sticks, spider);
    assert.equal(inv.getAmount(obj('tbw_spider_on_stick_raw')), 1);
    assert.equal(inv.getFreeSlots(), 0);
    use(spar, tool);
    assert.equal(inv.getAmount(sticks), MAX_STACK_AMOUNT);
    assert.equal(inv.getAmount(spar), 0);
    assert.equal(inv.getAmount(tool), 1);
  });
}

for (const mode of ['replacement', 'leaving', 'obstacle', 'cooldown', 'stage', 'cancelled shutdown']) {
  test('a queued village Continue belongs to the original offer: ' + mode, async t => {
    const { p, connection, send } = connectedVillager(t);
    login(p);
    Favour.gain(p, 600);
    Common.advance(p, Common.data.progress.claimed);
    const sticks = obj('village_trade_sticks');
    talk(p, 'Murcaily');
    const sender = p.getPacketSender(), target = (162 << 16) | 568;
    const old = sender.getSubInterfaceAt(target);
    assert.equal(old.groupId, 231);
    const reply = () => ({ type: 'dialogue_continue', widgetId: (231 << 16) | 5, childIndex: -1 });
    await connection.dispatch([reply()]);
    if (mode === 'replacement') {
      talk(p, 'Sharimika');
      assert.notEqual(sender.getSubInterfaceAt(target), old);
    }
    if (mode === 'leaving') p.setRemovingNow();
    if (mode === 'obstacle') {
      require('../plugins/skills/agility/ObstacleRunner.Agility').run({ player: p }, [{ wait: 3 }], { busyVarbit: false });
      assert.ok(p.getMovementQueue().isMovementBlocked());
    }
    if (mode === 'cooldown') p.setAttribute(Common.ATTR.COOLDOWNS, { Murcaily: 7 });
    if (mode === 'stage') p.setAttribute(Common.ATTR.PROGRESS, 1);
    if (mode === 'cancelled shutdown') await stopCalledOff(t);
    connection.processTurnPackets();
    const paid = mode === 'cancelled shutdown' ? Villagers.sticksFor(600) : 0;
    assert.equal(p.getInventory().getAmount(sticks), paid);
    assert.equal(Favour.points(p), 600 - paid);
    if (mode === 'replacement') {
      await send(reply());
      assert.equal(p.getInventory().getAmount(sticks), Villagers.sticksFor(600));
      assert.equal(varbit(p, 'chat_sharimika'), 7);
      assert.equal(varbit(p, 'chat_murc'), 1);
    }
  });
}

for (const type of ['dialogue_continue', 'widget_action']) {
  for (const target of ['native options', 'owned prompt']) {
    test('a queued Layleen ' + type + ' cannot answer replacement ' + target, async t => {
      const { p, connection, send } = connectedVillager(t);
      login(p);
      talk(p, 'Layleen');
      continueAll(p);
      const mount = () => p.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
      const old = mount();
      assert.ok(core.MultiChatboxPrompt.getPending(p));
      const widgetId = (219 << 16) | 1;
      const packet = type === 'dialogue_continue' ? { type, widgetId, childIndex: 1 }
        : { type, widgetId, groupId: 219, childId: 1, buttonNum: 1, slot: 1 };
      await connection.dispatch([packet]);
      let calls = 0;
      if (target === 'native options') {
        p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
          new core.OptionDialogue(0, { executeOption: () => calls++ }, 'First', 'Second')));
        assert.ok(!core.MultiChatboxPrompt.getPending(p));
      } else {
        core.MultiChatboxPrompt.showPrompt('test', p, 'Replacement', ['First', () => calls++]);
        assert.ok(core.MultiChatboxPrompt.getPending(p));
      }
      const current = mount();
      assert.notEqual(current, old);
      connection.processTurnPackets();
      assert.equal(calls, 0);
      assert.equal(mount(), current);
      await send({ ...packet });
      assert.equal(calls, 1);
    });
  }

  for (const source of ['claim', 'player', 'page two', 'refusal', 'claim to refusal']) {
    test('a stale ' + type + ' cannot answer a replacement box: ' + source, async t => {
      const { p, connection, send } = connectedVillager(t);
      login(p);
      const manager = p.getDialogueManager();
      const mount = () => p.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
      const refuse = () => {
        const npc = new core.NPC(id('Npc', 'tbwcu_rionasta_multinpc'), at([2771, 3063, 0]));
        PluginManager.emitNpcInteraction({ player: p, npc, npcId: npc.getContentId(p),
          definition: npc.getCurrentDefinition(p), npcIndex: 1, clickType: 3, handled: false });
        assert.equal(manager.getCurrent()?.getText(), Common.message('parcelTooFew'));
      };
      if (source === 'refusal') refuse();
      else if (source === 'player') {
        PluginManager.emitCustomEvent('npc-dialogue:start', { player: p, npcId: id('Npc', 'tbwcu_layleen'),
          steps: [{ player: "I've been doing some work around the village." }] });
      } else if (source === 'page two') {
        // Force the page break even when the cache font is unavailable.
        const text = Common.data.murcaily.hackedLine + "...good,<br>now if you have some thatching spars<br>" +
          "you can go and fix the fence.<br>It's just to the south near the jungle,<br>again, you'll need a machete for this.";
        PluginManager.emitCustomEvent('npc-dialogue:start', { player: p, npcId: id('Npc', 'tbwcu_murcaily'),
          steps: [{ npc: text }] });
        assert.ok(manager.getCurrent()?.getText()?.startsWith(Common.data.murcaily.hackedLine));
        manager.advance();
        assert.match(manager.getCurrent().getText(), /machete/);
      } else {
        Common.advance(p, Common.data.progress.claimed);
        Favour.gain(p, 600);
        talk(p, 'Murcaily');
      }
      const old = mount();
      const groupId = source === 'player' ? 217 : 231;
      assert.equal(old.groupId, groupId);
      const widgetId = (groupId << 16) | 5;
      await connection.dispatch([type === 'dialogue_continue' ? { type, widgetId, childIndex: -1 }
        : { type, widgetId, groupId, childId: 5, buttonNum: 1, slot: -1 }]);
      let runs = 0;
      if (source === 'claim to refusal') refuse();
      else manager.startDialogues(new core.DialogueChainBuilder().add(
        groupId === 217 ? new core.PlayerDialogue(0, 'Another conversation.')
          : new core.NpcDialogue(0, id('Npc', 'hans'), 'Another conversation.'),
        new core.ActionDialogue(1, { execute: () => runs++ }),
      ));
      const current = mount();
      assert.notEqual(current, old);
      assert.equal(current.groupId, groupId);
      connection.processTurnPackets();
      assert.equal(runs, 0);
      assert.equal(mount(), current);
      assert.ok(manager.isActive());
      await send({ type: 'dialogue_continue', widgetId, childIndex: -1 });
      if (source === 'claim to refusal') assert.equal(manager.isActive(), false);
      else assert.equal(runs, 1);
    });
  }
}
