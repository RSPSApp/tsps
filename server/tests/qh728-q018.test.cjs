// From server/: node --test tests/qh728-q018.test.cjs (after yarn build).
// Death to the Dorgeshuun: the registered handlers and the units in plugins/quests/deathtothedorgeshuun/, on fakes.
// Fixture stages are labelled; these prove handler contracts, not a natural playthrough.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NPC } = require('../dist/game/entity/impl/npc/NPC');
const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers, O = core.ObjectIdentifiers;
let nextIndex = 1;
const noop = () => {};
before(async () => { await CachePipeline.initialize(path.resolve(__dirname, '..')); new NpcDefinitionLoader().load(); });

const PAGE = 'Death to the Dorgeshuun';
const STAGE_KEY = 'quest.death_to_the_dorgeshuun.stage';
const BITS_KEY = 'quest.death_to_the_dorgeshuun.bits';
const START_HOOK = 'quest:death-to-the-dorgeshuun:start';
const { STAGE, BIT, createScript } = require('../plugins/quests/deathtothedorgeshuun/Script.DeathToTheDorgeshuun');

function harness(realFollower = false) {
  const hooks = {}, events = {}, tasks = [], zones = [], objects = [], npcs = [], removed = [];
  const objectManager = { register: object => objects.push(object), deregister: object => { const i = objects.indexOf(object); if (i >= 0) objects.splice(i, 1); } };
  const taskManager = { submit(task) { task.setRunning(true); tasks.push(task); }, cancelTasks(key) { tasks.filter(task => task.key === key).forEach(task => task.stop()); } };
  const api = new Proxy({
    core: { ...core, World: { ...core.World, getNpcsNear: () => npcs }, TaskManager: taskManager,
      MultiChatboxPrompt: { getPending: p => p.prompt }, ObjectManager: objectManager },
    getTaskManager: () => taskManager,
    getBonusManager: () => ({ update: noop }),
    registerArea: noop,
    getObjectManager: () => objectManager,
    onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => (events[key] ?? []).forEach(fn => fn(event)),
    persistAttribute: noop,
    onNpcInteraction: (name, actions) => { for (const fn of Object.values(actions)) (hooks.onNpcInteraction ??= []).push(event => {
      const resolved = CacheDefinitions.resolveNpc(event.npcId, event.player.getPacketSender());
      if (NpcDefinition.forId(resolved?.id ?? event.npcId)?.getName() === name) return fn(event);
    }); },
    onObjectInteraction: (first, actions) => {
      const list = typeof first === 'function' ? [first] : Object.values(actions ?? {});
      for (const fn of list) (hooks.onObjectInteraction ??= []).push(fn);
    },
    onZoneEnter: (zone, fn) => zones.push({ zone, fn }),
    onPlayerLogin: fn => (hooks.onPlayerLogin ??= []).push(fn),
    onPlayerLogout: fn => (hooks.onPlayerLogout ??= []).push(fn),
    spawnNpc(definition) {
      if (realFollower && [4508,4509].includes(definition.id)) {
        const npc = new NPC(definition.id, new core.Location(definition.x,definition.y,definition.z));
        npc.setOwner(definition.owner); npc.isRegistered = () => !npc.removed;
        npcs.push(npc); return npc;
      }
      let location = new core.Location(definition.x, definition.y, definition.z), area = null, following = null, transformed = definition.id;
      const npc = { ...definition, getId: () => definition.id, index: nextIndex++, getLocation: () => location, moveTo: to => { location = to; },
        getArea: () => area, setArea: value => { area = value; },
        getFollowing: () => following, setFollowing: value => { following = value; }, setMobileInteraction: noop,
        setNpcTransformationId: value => { transformed = value; }, getContentId: () => transformed,
        getCurrentDefinition: player => NpcDefinition.forId(CacheDefinitions.resolveNpc(transformed, player.getPacketSender())?.id ?? transformed),
        isRegistered: () => !npc.removed, setPositionToFace: noop,
        performAnimation: noop, showHitsplat: noop, getMovementQueue: () => ({ addSteps: to => { npc.walkingTo = to; } }),
        getOwner: () => definition.owner, getCombat: () => ({ attack: player => { npc.target = player; }, reset: noop }) };
      npcs.push(npc); return npc;
    },
    removeNpc: npc => { npc.removed = true; removed.push(npc); },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find(x => typeof x === 'function'))) });
  require('../plugins/quests/quests/DeathToTheDorgeshuun.Quest')(api);
  PluginManager.emitNpcDialogueCondition = event => {
    for (const fn of hooks.onNpcDialogueCondition ?? []) { const answer = fn(event); if (answer !== null && answer !== undefined) return answer; }
    return null;
  };
  const h = { api, hooks, events, tasks, zones, objects, npcs, removed,
    quest: runtime.getRegisteredQuests().at(-1),
    emit: (name, event) => (events[name] ?? []).forEach(fn => fn(event)),
    action(p, npcId, stepId) { const event = { player: p, npcId, stepId, pages: [{ page: PAGE }] }; h.emit('npc-dialogue:action', event); return event; },
    npc(p, npcId, option = 'Talk-to') { const event = { player: p, npcId, clickType: 1, definition: { getActions: () => [option] } }; (hooks.onNpcInteraction ?? []).forEach(fn => fn(event)); return event; },
    object(p, objectId) { const event = { player: p, objectId, definition: { id: objectId }, handled: false }; (hooks.onObjectInteraction ?? []).forEach(fn => fn(event)); return event; },
    zoneAt(x, y) { return zones.find(({ zone }) => x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY); },
    login(p) { (hooks.onPlayerLogin ?? []).forEach(fn => fn({ player: p })); },
    tick(count) { while (count-- > 0) [...tasks].forEach(task => task.tick()); },
    clearChat(p) { p.manager.reset(); p.prompt = null; },
  };
  return h;
}

function container(size) {
  let items = Array.from({ length: size }, () => new core.Item(-1, 0));
  return { getItems: () => items, setItems: next => { items = next; }, refreshItems: noop,
    get: slot => items[slot],
    getAmount: id => items.filter(item => item.getId() === id).reduce((n, item) => n + item.getAmount(), 0),
    getFreeSlots: () => items.filter(item => item.getId() < 0).length,
    isFull: () => items.every(item => item.getId() >= 0), full: noop,
    adds(id, amount) { const i = items.findIndex(item => item.getId() < 0); assert.ok(i >= 0, 'inventory full'); items[i] = new core.Item(id, amount); },
    deleteNumber(id, amount) { const i = items.findIndex(item => item.getId() === id); assert.ok(i >= 0, `missing item ${id}`); items[i] = new core.Item(-1, 0); },
  };
}

function player(stage = 0) {
  const attrs = new Map(), configs = new Map(), varbits = new Map(), log = [], xp = [], messages = [];
  let location = new core.Location(3210, 3220, 0), area = null, text = '', prompt = null;
  const inventory = container(28), equipment = container(14);
  let manager;
  const packet = new Proxy({
    sendConfig(id, value) { configs.set(id, value); return packet; }, sendVarbit(id, value) {
      const {baseVar,startBit,endBit}=CacheDefinitions.getVarbit(id);
      const mask=(2**(endBit-startBit+1)-1)<<startBit;
      configs.set(baseVar,((configs.get(baseVar)??0)&~mask)|((value<<startBit)&mask));
      varbits.set(id, value); return packet;
    },
    getVarbit: id => varbits.get(id) ?? 0, getVarp: id => configs.get(id) ?? 0,
    sendString(value) { text = value; log.push(['text', value]); return packet; },
    sendInterfaceRemoval() { manager.reset(); prompt = null; return packet; },
  }, { get: (t, key) => t[key] ?? ((...args) => { log.push([key, ...args]); return packet; }) });
  const p = { attrs, configs, varbits, log, xp, messages, inventory, equipment, index: nextIndex++,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value), getInventory: () => inventory,
    getEquipment: () => equipment, getBanks: () => [], getPacketSender: () => packet, getDialogueManager: () => manager,
    getSkillManager: () => ({ addExperiences: (skill, amount) => xp.push([skill.getIndex(), amount]), getMaxLevel: () => 99, getCurrentLevel: () => 99 }),
    getMovementQueue: () => ({ isMovings: () => false, followX: -1, followY: -1, reset() { return this; }, addSteps(to) { location = to; return this; }, setBlockMovement() { return this; } }),
    getLocation: () => location, moveTo: to => { location = to; }, getArea: () => area, getPrivateArea: () => area, setArea: value => { area = value; },
    isPlayer: () => true, isNpc: () => false, getAsPlayer: () => p, isRegistered: () => true, getUsername: () => 'q018', getDisplayName: () => 'q018', getIndex: () => p.index,
    setUntargetable: noop, setPositionToFace: noop, performAnimation: noop, sendMessage: value => messages.push(value),
    getCombat: () => ({ reset: noop }), getHitpoints: () => 99,
    isTeleportingReturn: () => false, isPlayerBot: () => false, isDyingReturn: () => false,
    tiles: () => [location],
    outterTiles: () => [new core.Location(location.getX()-1,location.getY(),location.getZ()),
      new core.Location(location.getX()+1,location.getY(),location.getZ())],
  };
  manager = new DialogueManager(p);
  Object.defineProperty(p, 'text', { get: () => text, set: value => { text = value; } });
  Object.defineProperty(p, 'prompt', { get: () => prompt, set: value => { prompt = value; } });
  Object.defineProperty(p, 'manager', { get: () => manager });
  attrs.set(STAGE_KEY, stage);
  return p;
}

function dttd(stage = 0) {
  const h = harness(), p = player(stage);
  (h.events['quest:is-complete'] ??= []).push(event => {
    if (event.key === 'the_lost_tribe') event.complete = true;
    if (event.key === 'giant_dwarf') event.complete = false;
  });
  return { h, p };
}

function giveHamSet(p, amount = 1) {
  for (const id of [I.HAM_SHIRT, I.HAM_ROBE, I.HAM_HOOD, I.HAM_CLOAK, I.HAM_LOGO, I.HAM_GLOVES, I.HAM_BOOTS]) {
    for (let n = 0; n < amount; n++) p.inventory.adds(id, 1);
  }
}

function wearHam(p) {
  const worn = [[core.Equipment.HEAD_SLOT, I.HAM_HOOD], [core.Equipment.BODY_SLOT, I.HAM_SHIRT],
    [core.Equipment.LEG_SLOT, I.HAM_ROBE], [core.Equipment.HANDS_SLOT, I.HAM_GLOVES],
    [core.Equipment.FEET_SLOT, I.HAM_BOOTS], [core.Equipment.CAPE_SLOT, I.HAM_CLOAK],
    [core.Equipment.AMULET_SLOT, I.HAM_LOGO]];
  for (const [slot, id] of worn) p.equipment.getItems()[slot] = new core.Item(id, 1);
}

test('q018 fresh stage 0 starts with The Lost Tribe alone and transmits wire 1', () => {
  const { h, p } = dttd(0);
  h.npc(p, N.MISTAG_4, 'Talk-to');
  assert.equal(p.messages.some(m => /Giant Dwarf/.test(m)), false, 'The Giant Dwarf is not a requirement');
  assert.ok(p.manager.getCurrent() || /favour|Dorgeshuun/i.test(p.text ?? ''), 'the Mistag start conversation is offered');
  h.emit('npc-dialogue:hook', { player: p, hook: START_HOOK, npcId: N.MISTAG_4 });
  assert.equal(h.quest.getStage(p), 1);
  assert.equal(p.varbits.get(2258), 1, 'dttd_main wire value for started');
});

test('q018 robe hand-in consumes one set and moves to the tour wire value 3', () => {
  const { h, p } = dttd(1);
  giveHamSet(p, 2);
  h.action(p, N.ZANIK, 'ottYm8');
  assert.equal(h.quest.getStage(p), 2, 'tour starts');
  assert.equal(p.varbits.get(2258), 3, 'Quest Helper tour stage');
  for (const id of [I.HAM_SHIRT, I.HAM_ROBE, I.HAM_HOOD, I.HAM_CLOAK, I.HAM_LOGO, I.HAM_GLOVES, I.HAM_BOOTS]) {
    assert.equal(p.inventory.getAmount(id), 1, `one ${id} remains`);
  }
  const one = dttd(1);
  giveHamSet(one.p, 1);
  one.h.action(one.p, N.ZANIK, 'ottYm8');
  assert.equal(one.h.quest.getStage(one.p), 1, 'one set is not enough');
  assert.equal(one.p.inventory.getAmount(I.HAM_SHIRT), 1, 'robes are not taken without two sets');
});

test('q018 Zanik is brought back after the engine drops her on a plane change', () => {
  const { h, p } = dttd(2);
  h.login(p);
  const follower = h.npcs.find(npc => npc.getFollowing?.() === p);
  assert.ok(follower, 'Zanik spawns on login');
  p.moveTo(new core.Location(p.getLocation().getX(), p.getLocation().getY(), 1));
  follower.setFollowing(null);
  for (const fn of h.hooks.onPlayerProcess ?? []) fn({ player: p });
  assert.equal(follower.getFollowing(), p, 'the quest re-attaches her after the plane change');
  assert.equal(follower.getLocation().getZ(), 1, 'she moves onto the player’s plane');

  p.configs.set(447, (123 << 16) | 0);
  follower.setFollowing(null);
  for (const fn of h.hooks.onPlayerProcess ?? []) fn({ player: p });
  assert.equal(follower.getFollowing(), null, 'another follower owner is left alone');
});

test('q018 persisted stages keep their saves and replay the mapped dttd_main wire value', () => {
  const { h, p } = dttd(0);
  const wire = [0, 1, 3, 4, 4, 5, 5, 6, 6, 7, 8, 10, 11, 12, 13];
  for (let stage = 0; stage < wire.length; stage++) {
    h.quest.setStage(p, stage);
    assert.equal(h.quest.getStage(p), stage, `saved stage ${stage} unchanged`);
    assert.equal(p.varbits.get(2258), wire[stage], `wire value for stage ${stage}`);
  }
  h.quest.setStage(p, 11);
  p.varbits.clear();
  runtime.sendQuestVarps({ player: p });
  assert.equal(h.quest.getStage(p), 11, 'relogin keeps the durable stage');
  assert.equal(p.varbits.get(2258), 10, 'relogin replays the mapped wire value');
});

test('q018 the cellar Zanik (npc 4507 via varbit 2264) shows only until she joins as the follower', () => {
  const { h, p } = dttd(0);
  h.emit('npc-dialogue:hook', { player: p, hook: START_HOOK, npcId: N.MISTAG_4 });
  assert.equal(h.quest.getStage(p), 1);
  assert.equal(p.varbits.get(2264), 1, 'she waits in the cellar once the quest starts');
  giveHamSet(p, 2);
  h.action(p, N.ZANIK, 'ottYm8');
  assert.equal(h.quest.getStage(p), 2);
  assert.equal(p.varbits.get(2264), 0, 'no second, cellar Zanik beside the follower');
  for (const stage of [3, 4, 10, 14]) {
    const later = dttd(stage);
    later.h.login(later.p);
    assert.equal(later.p.varbits.get(2264), 0, `stage ${stage} hides the cellar Zanik on login`);
  }
});

// --- The transcript page

const UNITS = path.resolve(__dirname, '../plugins/quests/deathtothedorgeshuun');
const steps = (api = core && { core }) => createScript(api);

test('q018 every conversation, line and option the units name is on the transcript page', () => {
  const fs = require('node:fs');
  const S = steps();
  let checked = 0;
  for (const file of fs.readdirSync(UNITS)) {
    const source = fs.readFileSync(path.join(UNITS, file), 'utf8');
    const named = new Map([...source.matchAll(/const ([A-Z]+) = "([a-z0-9-]+)";/g)].map(([, name, value]) => [name, value]));
    const text = source.replace(/\$\{([A-Z]+)\}/g, (all, name) => named.get(name) ?? all);
    const nameOf = raw => named.get(raw) ?? (/^["`][a-z0-9-]+["`]$/.test(raw) ? raw.slice(1, -1) : null);
    for (const [, call, raw, words] of text.matchAll(/S\.(variant|pick|option)\(([^,()]+?)(?:, "([^"]+)")?\)/g)) {
      const name = nameOf(raw.trim());
      if (!name || (call !== 'variant' && !words)) continue;
      assert.ok(call === 'variant' ? S.variant(name) : S[call](name, words), `${file}: ${name}`);
      checked++;
    }
    // Whole variants named as strings (S.talk's, the tutors' and the optional stops' maps).
    for (const [, name] of text.matchAll(/["`]((?:out-of-the-dark|a-tour-of-lumbridge|ham-infiltrators|ham-seek|the-power-of-the-tears|showdown-with-sigmund)-[a-z0-9-]+)["`]/g)) {
      assert.ok(S.variant(name), `${file}: ${name}`);
      checked++;
    }
  }
  assert.ok(checked > 50, `checked ${checked}`);
});

test('q018 a variant\'s bare menu options get the answers on the NPC\'s own page', () => {
  const S = steps();
  // The Cook goes on with his own talk from his menu, as the tutors do (Tour.DeathToTheDorgeshuun).
  for (const name of ['a-tour-of-lumbridge-kazgar', 'ham-infiltrators-talking-to-ham-guard-near-the-door']) {
    const menu = S.answered(name, S.variant(name)).find(step => step.options);
    assert.ok(menu, name);
    for (const option of menu.options) assert.ok(option.steps?.length > 0, `${name}: ${option.text}`);
  }
});

test('q018 the transcript\'s broken lines are put right', () => {
  const S = steps(), page = { page: PAGE };
  const line = text => { const request = { text, step: {}, playing: page }; S.handleLine(request); return request.text; };
  assert.equal(line('back to Dorgesh- Kaan!'), 'back to Dorgesh-Kaan!');
  assert.equal(line('Curse you, Player, and your goblin friend!'), 'Curse you, [player name], and your goblin friend!');
  const other = { text: 'Dorgesh- Kaan', step: {}, playing: { page: 'Mistag' } };
  S.handleLine(other);
  assert.equal(other.text, 'Dorgesh- Kaan', 'another page is left alone');
});

// --- The fight

function fighter(id, x, y) {
  const npc = { id, hp: 50, form: id, said: [], target: null, isRegistered: () => !npc.gone, getHitpoints: () => npc.hp, setHitpoints: hp => { npc.hp = hp; },
    getLocation: () => new core.Location(x, y, 0), setNpcTransformationId: form => { npc.form = form; }, forceChat: text => npc.said.push(text),
    setPositionToFace: noop, setFollowing: who => { npc.following = who; }, moveTo: noop, performGraphic: noop,
    getMovementQueue: () => ({ isMovings: () => false, addCheckpoint: noop }),
    getCombat: () => ({ attack: who => { npc.target = who; }, getTarget: () => npc.target, reset: () => { npc.target = null; },
      getHitQueue: () => ({ addPendingDamage: hits => { npc.hp -= hits[0].getDamage(); } }) }) };
  return npc;
}

function fight(t) {
  const { createFight } = require('../plugins/quests/deathtothedorgeshuun/Fight.DeathToTheDorgeshuun');
  const p = player(STAGE.REVIVED), later = [], spoken = [], solid = new Map();
  p.moveTo(new core.Location(2004, 5086, 0));
  let mask = 0, stage = STAGE.REVIVED, state = null;
  const stagehand = { Scenes: { toSource: mobile => mobile.getLocation(), tileFor: (_, tile) => new core.Location(...tile) },
    actor(to, key, id, [x, y]) { return to.cast[key] = Object.assign(fighter(id, x, y), { __questSceneOwner: p }); },
    remove(from, key) { if (from.cast[key]) from.cast[key].gone = true; delete from.cast[key]; },
    solid: (npc, on) => solid.set(npc, on), speak: (_, __, ___, lines, done) => { spoken.push(lines); done(); },
    at: (_, __, ticks, fn) => later.push(fn), sound: noop, areaSound: noop, anim: noop, projectile: noop, song: noop };
  const ctx = { script: Object.assign(steps(), { chatOpen: () => false }), stagehand, follower: { sync: noop },
    advance: (_, to) => { stage = Math.max(stage, to); }, millGuards: () => mask, setMillGuards: (_, next) => { mask = next; } };
  const made = createFight({ core }, ctx, () => state);
  const start = (returning) => {
    state = { cast: { zanik: fighter(N.ZANIK_7, 2003, 5086) } };
    state.cast.zanik.__questSceneOwner = p;
    made.place(p, state, returning);
    return state;
  };
  return { made, p, start, spoken, solid, later, mask: () => mask, stage: () => stage };
}

test('q018 Sigmund speaks within four tiles, and everyone in the fight blocks everyone else', () => {
  const f = fight(), state = f.start(), { sigmund } = state.cast;
  f.p.moveTo(new core.Location(2005, 5086, 0));
  f.made.tick(f.p, state);
  assert.ok(!state.fighting, 'five tiles away nothing happens');
  assert.equal(f.made.mayAttack(state, f.p, sigmund), false, 'nor can he be attacked');
  f.p.moveTo(new core.Location(2004, 5086, 0));
  f.made.tick(f.p, state);
  assert.ok(state.fighting);
  assert.equal(f.stage(), STAGE.MILL);
  assert.ok(sigmund.target === f.p);
  assert.equal(sigmund.form, N.SIGMUND_2, 'Protect from Melee first, as captured');
  for (const key of ['zanik', 'sigmund', 'guard0', 'guard1', 'guard2']) assert.equal(f.solid.get(state.cast[key]), true, key);
  assert.equal(f.made.mayAttack(state, state.cast.guard0, f.p), false, 'the first guard is Zanik\'s');
  assert.equal(f.made.mayAttack(state, f.p, state.cast.zanik), false);
  assert.equal(f.made.mayAttack(state, f.p, sigmund), null);
});

test('q018 his prayer follows the style that hit him, until the guards are down', () => {
  const f = fight(), state = f.start(), { sigmund } = state.cast;
  f.made.tick(f.p, state);
  const hit = type => f.made.hitTaken({ npc: sigmund, hit: { getCombatMethod: () => ({ type: () => type }) } });
  hit(core.CombatType.RANGED); assert.equal(sigmund.form, N.SIGMUND_3);
  hit(core.CombatType.MAGIC); assert.equal(sigmund.form, N.SIGMUND_4);
  hit(core.CombatType.MELEE); assert.equal(sigmund.form, N.SIGMUND_2);
  const words = sigmund.said.length;
  hit(core.CombatType.MELEE); assert.equal(sigmund.said.length, words, 'said once for each change');
  for (const key of ['guard0', 'guard1', 'guard2']) { state.cast[key].gone = true; f.made.guardDied({ npc: state.cast[key] }); }
  f.made.tick(f.p, state); f.made.tick(f.p, state);
  assert.equal(sigmund.form, N.SIGMUND_2);
  f.made.tick(f.p, state);
  assert.equal(sigmund.form, N.SIGMUND_5, 'three ticks after the last guard, against Zanik');
  hit(core.CombatType.MELEE); assert.equal(sigmund.form, N.SIGMUND_5);
});

test('q018 Sigmund swings twice and stands off while a guard lives, unless the player goes for him', () => {
  const f = fight(), state = f.start(), { sigmund } = state.cast;
  let aim = null;
  f.p.getCombat = () => ({ getTarget: () => aim, reset: noop });
  const ticks = n => { for (let i = 0; i < n; i++) f.made.tick(f.p, state); };
  ticks(8);
  assert.ok(sigmund.target === f.p, 'his two swings');
  ticks(1);
  assert.ok(!sigmund.target, 'then the guards have the player');
  assert.ok(state.cast.guard1.target === f.p && state.cast.guard2.target === f.p && !state.cast.guard0.target);
  aim = sigmund; ticks(1);
  assert.ok(sigmund.target === f.p, 'he answers a player who attacks him');
  aim = null; ticks(1);
  assert.ok(!sigmund.target);
  for (const key of ['guard0', 'guard1', 'guard2']) { state.cast[key].gone = true; f.made.guardDied({ npc: state.cast[key] }); }
  ticks(1);
  assert.ok(sigmund.target === f.p, 'and comes back once they are dead');
});

test('q018 the mill trapdoor is shut before the last chapter, and left to its recorded way down after the quest', () => {
  for (const [stage, handled] of [[STAGE.NOT_STARTED ?? 0, true], [STAGE.JAILED, true], [STAGE.COMPLETE, false]]) {
    const { h, p } = dttd(stage);
    p.moveTo(new core.Location(3230, 3285, 0));
    const event = { player: p, objectId: 15765, definition: { id: stage < STAGE.BODY ? O.TRAPDOOR_64 : O.TRAPDOOR_65 }, location: new core.Location(3230, 3286, 0), option: 'Open', handled: false };
    // The early hook: the ordinary one runs after LocTeleports'.
    h.hooks.onBeforeObjectInteraction.forEach(fn => fn(event));
    assert.equal(event.handled, handled, `stage ${stage}`);
    assert.equal(p.getLocation().getY(), 3285);
  }
});

test('q018 a dead guard is back on a return, and Sigmund escapes instead of dying, once', () => {
  const f = fight(), first = f.start();
  f.made.tick(f.p, first);
  const { guard1 } = first.cast;
  f.made.guardDied({ npc: guard1 }); f.made.guardDied({ npc: guard1 });
  assert.equal(f.mask(), 0b010);
  const state = f.start(true), { sigmund, zanik } = state.cast;
  assert.deepEqual(Object.keys(state.cast).sort(), ['guard0', 'guard1', 'guard2', 'sigmund', 'zanik']);
  assert.equal(f.mask(), 0);
  f.made.tick(f.p, state);
  for (const npc of [zanik, sigmund, sigmund]) {
    const event = { npc };
    f.made.dying(event);
    assert.equal(event.preventDeath, true);
    assert.equal(npc.getHitpoints(), 1);
  }
  assert.equal(f.stage(), STAGE.SIGMUND_DEFEATED);
  assert.equal(f.spoken.length, 2, 'one confrontation, and one farewell');
  assert.equal(state.cast.guard0, undefined, 'his guards go with him');
  assert.equal(f.solid.get(zanik), false);
  const stranger = { npc: fighter(N.SIGMUND, 1, 1) };
  f.made.dying(stranger);
  assert.equal(stranger.preventDeath, undefined, 'an NPC of no scene dies as usual');
});

test('q018 her body can be picked up again once it is lost, but not while it is in the bank', () => {
  const { h, p } = dttd(STAGE.BODY);
  let banked = true;
  p.getBanks = () => [undefined, { getAmount: id => banked && id === I.ZANIK ? 1 : 0 }];
  h.action(p, N.ZANIK_7, '8TfJKO');
  assert.equal(p.inventory.getAmount(I.ZANIK), 0);
  banked = false;
  h.action(p, N.ZANIK_7, '8TfJKO');
  assert.equal(p.inventory.getAmount(I.ZANIK), 1);
  h.action(p, N.ZANIK_7, '8TfJKO');
  assert.equal(p.inventory.getAmount(I.ZANIK), 1);
});

// --- The mill's crate

function carrying() {
  const { h, p } = dttd(STAGE.REVIVED);
  p.attrs.set(BITS_KEY, BIT.CRATE | BIT.MEETING);
  p.getUpdateFlag = () => ({ flag: noop });
  p.equipment.setItem = (slot, item) => { p.equipment.getItems()[slot] = item; };
  p.equipment.setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.CRATE_WITH_ZANIK, 1));
  p.moveTo(new core.Location(3230, 3278, 0));
  h.carried = () => p.equipment.get(core.Equipment.WEAPON_SLOT).getId() === I.CRATE_WITH_ZANIK;
  h.process = () => (h.hooks.onPlayerProcess ?? []).forEach(fn => fn({ player: p }));
  return { h, p };
}

test('q018 the crate is put down nine tiles from the trapdoor, by arming oneself, and by dying', t => {
  t.mock.method(core.WeaponInterfaceManager, 'assign', noop);
  const walk = carrying();
  walk.h.process(); assert.ok(walk.h.carried(), 'eight tiles away');
  walk.p.moveTo(new core.Location(3230, 3277, 0));
  walk.h.process(); assert.equal(walk.h.carried(), false);
  assert.equal(walk.p.attrs.get(BITS_KEY) & BIT.CRATE, 0);

  const arm = carrying(), helmet = { player: arm.p, slot: core.Equipment.HEAD_SLOT, allow: true };
  arm.h.hooks.onCanEquip.forEach(fn => fn(helmet));
  assert.ok(helmet.allow && arm.h.carried(), 'a helmet needs no hands');
  const shield = { player: arm.p, slot: core.Equipment.SHIELD_SLOT, allow: true };
  arm.h.hooks.onCanEquip.forEach(fn => fn(shield));
  assert.equal(shield.allow, false); assert.equal(arm.h.carried(), false);

  const saved = carrying();
  saved.h.hooks.onPlayerBeforeDeath.forEach(fn => fn({ player: saved.p, preventDeath: true }));
  assert.ok(saved.h.carried(), 'a prevented death changes nothing');
  saved.h.hooks.onPlayerBeforeDeath.forEach(fn => fn({ player: saved.p }));
  assert.equal(saved.h.carried(), false);
  assert.ok(saved.p.attrs.get(BITS_KEY) & BIT.WAITING, 'Zanik goes back to the castle cellar');
});

test('q018 no pet can be put down while Zanik is the follower or in the crate', t => {
  const ask = ({ h, p }) => { const event = { player: p, message: null }; h.emit('pets:can-drop', event); return event.message; };
  assert.match(ask(carrying()), /holding the heavy crate/);
  const tour = dttd(STAGE.TOURING); tour.h.login(tour.p);
  assert.ok(ask(tour));
  assert.equal(ask(dttd(0)), null);
});

// --- The store room's walls

test('q018 the storerooms\' cracks cross their own wall edge both ways at level 23, from the trapdoor on; their doors are LockedDoors\'', () => {
  const use = (id, tile, from, level = 23, stage = STAGE.JAILED) => {
    const { h, p } = dttd(stage);
    const skills = p.getSkillManager();
    p.getSkillManager = () => ({ ...skills, getCurrentLevel: () => level });
    p.moveTo(new core.Location(...from, 0));
    const event = { player: p, objectId: id, option: 'Pick-lock', definition: { id }, location: { x: tile[0], y: tile[1], z: 0 }, handled: false };
    h.hooks.onObjectInteraction.forEach(fn => fn(event));
    h.tick(2);
    return { event, at: [p.getLocation().getX(), p.getLocation().getY()] };
  };
  const edges = [[O.CRACK_8, [2569, 5190], [2569, 5189]], [O.CRACK_8, [2569, 5194], [2569, 5195]]];
  for (const [id, own, other] of edges) {
    for (const [from, to] of [[own, other], [other, own]]) {
      const done = use(id, own, from);
      assert.equal(done.event.handled, true);
      assert.deepEqual(done.at, to, `${id} at ${own} from ${from}`);
    }
    const low = use(id, own, own, 22);
    assert.equal(low.event.handled, true);
    assert.deepEqual(low.at, own, 'level 22 stays');
  }
  assert.equal(use(O.CRACK_8, [2569, 5190], [2569, 5189], 23, STAGE.INFILTRATING).event.handled, false, 'not before the trapdoor');
  assert.equal(use(O.DOOR_362, [2567, 5192], [2566, 5192]).event.handled, false, 'outside the copy the doors are not the quest\'s');
});

test('q018 caught with no scene left (a logout in it): the player has still been in the cell', () => {
  const { h, p } = dttd(STAGE.CAUGHT);
  h.login(p);
  (h.hooks.onPlayerProcess ?? []).forEach(fn => fn({ player: p }));
  assert.equal(h.quest.getStage(p), STAGE.JAILED);
  assert.equal(p.varbits.get(2258), 6);
});

// --- Journal, scroll and what completion opens

test('q018 the journal has a page for every stage and ends complete', () => {
  const { h, p } = dttd(0);
  let last = '';
  for (let stage = 0; stage <= STAGE.COMPLETE; stage++) {
    p.attrs.set(STAGE_KEY, stage);
    const lines = h.quest.buildJournal(p, h.quest);
    assert.ok(lines.length > 0 && lines.every(line => typeof line === 'string'), `stage ${stage}`);
    assert.equal(lines.some(line => line.includes('QUEST COMPLETE!')), stage === STAGE.COMPLETE);
    if (stage > 0 && stage < STAGE.COMPLETE) assert.ok(lines.some(line => !line.startsWith('<str>')), `stage ${stage} says what is next`);
    last = lines.join('\n');
  }
  assert.ok(last.includes('smashed Sigmund'));
});

test('q018 the scroll is the captured one', () => {
  const { h } = dttd(0);
  assert.equal(h.quest.questPoints, 1);
  assert.deepEqual(h.quest.xpRewards.map(({ amount, label }) => [label, amount]), [['Thieving', 2000], ['Ranged', 2000]]);
  assert.deepEqual([h.quest.rewardOrder, h.quest.otherRewards], [['other', 'xp'], ['Access to Dorgesh-Kaan']]);
  assert.equal(h.quest.scrollItemId, I.ZANIK);
});

test('q018 completing it moves The Lost Tribe\'s varbit 532 from 11 to 12, for the guides\' quick travel', () => {
  const { h, p } = dttd(0);
  let done = false;
  h.events['quest:is-complete'].push(event => { if (event.key === 'death_to_the_dorgeshuun') event.complete = done; });
  require('../plugins/quests/quests/LostTribe.Quest')(h.api);
  p.attrs.set('quest.the_lost_tribe.stage', 12);
  h.emit('quest:stage-changed', { player: p, key: 'death_to_the_dorgeshuun', stage: 13 });
  assert.equal(p.varbits.get(532), 11);
  done = true;
  h.emit('quest:stage-changed', { player: p, key: 'death_to_the_dorgeshuun', stage: 14 });
  assert.equal(p.varbits.get(532), 12);
  p.attrs.set('quest.the_lost_tribe.stage', 3);
  h.emit('quest:stage-changed', { player: p, key: 'death_to_the_dorgeshuun', stage: 14 });
  assert.equal(p.varbits.get(532), 3, 'not before The Lost Tribe itself is done');
});

// --- Issue #8247

test('q018 two sets of robes count with one of them worn, and the set she takes is the carried one (#8247)', () => {
  const { h, p } = dttd(1);
  giveHamSet(p, 1);
  wearHam(p);
  h.action(p, N.ZANIK, 'ottYm8');
  assert.equal(h.quest.getStage(p), 2, 'a worn set and a carried set are two sets');
  for (const id of [I.HAM_SHIRT, I.HAM_ROBE, I.HAM_HOOD, I.HAM_CLOAK, I.HAM_LOGO, I.HAM_GLOVES, I.HAM_BOOTS]) {
    assert.equal(p.inventory.getAmount(id), 0, `the carried ${id} is handed over`);
  }
  assert.equal(p.equipment.get(core.Equipment.BODY_SLOT).getId(), I.HAM_SHIRT, 'the worn set stays on');

  const worn = dttd(1);
  wearHam(worn.p);
  worn.h.action(worn.p, N.ZANIK, 'ottYm8');
  assert.equal(worn.h.quest.getStage(worn.p), 1, 'the worn set alone is one set');
});

test('q018 Call follower brings Zanik from afar and says she is close when she is (#8247)', () => {
  const { h, p } = dttd(STAGE.TOURING);
  h.login(p);
  const zanik = h.npcs.find(npc => npc.getFollowing?.() === p);
  assert.ok(zanik);
  const near = { player: p, handled: false };
  h.emit('follower:call', near);
  assert.equal(near.handled, true);
  assert.deepEqual(p.messages, ['Your follower is already close enough.']);
  zanik.moveTo(new core.Location(p.getLocation().getX() + 7, p.getLocation().getY(), 0));
  const far = { player: p, handled: false };
  h.emit('follower:call', far);
  assert.equal(far.handled, true);
  assert.ok(zanik.getLocation().isWithinDistance(p.getLocation(), 1), 'she is put beside the player');
  const taken = { player: p, handled: true };
  zanik.moveTo(new core.Location(p.getLocation().getX() + 7, p.getLocation().getY(), 0));
  h.emit('follower:call', taken);
  assert.equal(zanik.getLocation().getX(), p.getLocation().getX() + 7, 'a call another follower answered is left alone');
  const none = dttd(0), nobody = { player: none.p, handled: false };
  none.h.emit('follower:call', nobody);
  assert.equal(nobody.handled, false, 'without her the call is not answered');
});

test('q018 held behind something, or eight tiles behind, she is put beside the player (#8247)', () => {
  const { h, p } = dttd(STAGE.TOURING);
  h.login(p);
  const zanik = h.npcs.find(npc => npc.getFollowing?.() === p);
  const away = (n) => zanik.moveTo(new core.Location(p.getLocation().getX() + n, p.getLocation().getY(), 0));
  away(5);
  h.emit('movement:follow-blocked', { entity: zanik, following: p, reason: 'held-by-entity' });
  assert.ok(zanik.getLocation().isWithinDistance(p.getLocation(), 1), 'a blocked follow brings her up');
  away(8);
  for (const fn of h.hooks.onPlayerProcess ?? []) fn({ player: p });
  assert.equal(zanik.getLocation().getX(), p.getLocation().getX() + 8, 'eight tiles is still within reach');
  away(9);
  for (const fn of h.hooks.onPlayerProcess ?? []) fn({ player: p });
  assert.ok(zanik.getLocation().isWithinDistance(p.getLocation(), 1), 'nine tiles is not (live never let her fall further)');
  const other = { getFollowing: () => p };
  away(5);
  h.emit('movement:follow-blocked', { entity: other, following: p, reason: 'held-by-entity' });
  assert.equal(zanik.getLocation().getX(), p.getLocation().getX() + 5, 'another follower being blocked moves nothing of hers');
});

test('q018 Zanik\'s lines show her head as she is, talking to her or to anyone else (#8247)', () => {
  const head = ({ h, p }, name, extra = {}) => {
    const request = { player: p, step: { type: 'line', speaker: 'Zanik', text: 'x' }, pages: [{ page: PAGE }],
      definition: { getName: () => name }, ...extra };
    h.emit('npc-dialogue:line', request);
    return request.speakerId;
  };
  const touring = dttd(STAGE.TOURING); touring.h.login(touring.p);
  assert.equal(head(touring, 'Man'), N.ZANIK_7, 'following, to a man on the tour (1002637 tick 754)');
  const robed = dttd(STAGE.INFILTRATING); robed.h.login(robed.p);
  assert.equal(head(robed, 'HAM member'), N.ZANIK_8, 'in her robes, to a HAM member (#8247)');
  const zanik = robed.h.npcs.find(npc => npc.getFollowing?.() === robed.p);
  assert.equal(head(robed, 'Zanik', { npc: zanik }), N.ZANIK_8, 'in her robes, talking to her');
  assert.equal(head(robed, 'Zanik', { npc: null }), undefined, 'a scene\'s own Zanik keeps the head it was given');
  // A scene with no follower out speaks with npc null: young Zanik keeps her own head (1002637 ticks 1236, 1290).
  const story = dttd(STAGE.TOURING);
  assert.equal(head(story, 'Zanik', { npc: null }), undefined, 'the mark story\'s young Zanik, with no follower out');
});
