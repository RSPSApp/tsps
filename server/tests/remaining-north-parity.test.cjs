// Secrets of the North as rsprox capture 1694 plays it: the quest plugin and its units, the quest
// runtime, the transcript data and the cache. From server/: node --test tests/remaining-north-parity.test.cjs
// (after yarn build).
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const record = require('../data/definitions/npc-dialogues.json')['Secrets of the North'];
const { STAGE, VARBIT, DUNGEON, ATTRIBUTE } = require('../plugins/quests/quests/Stages.SecretsOfTheNorth');

const core = PluginManager.getCoreApi();
const { Skill, ItemIdentifiers: I } = core;
const PAGE = 'Secrets of the North';
const noop = () => {};
const at = (x, y, z = 0) => new core.Location(x, y, z);

// ------------------------------------------------------------------ stand-ins

/** Quest scenes without a world: what was opened, placed and spawned in it, and a clock of its own. */
function fakeScenes(delayed) {
  const log = [];
  const made = {};
  const createQuestScenes = (api, { onEnd } = {}) => {
    const open = new Map();
    const scenes = {
      log,
      open(player, name, bounds, rules, options = {}) {
        scenes.end(player, false);
        const scene = { name, actors: [], locs: [], area: {}, rules, exit: options.exit };
        open.set(player, scene);
        log.push(['open', name, options.instance?.sourceChunk]);
        if (options.at) player.moveTo(at(...options.at));
        return scene;
      },
      get: (player) => open.get(player) ?? null,
      end(player, logout) {
        const scene = open.get(player);
        if (!scene) return;
        open.delete(player);
        log.push(['end', scene.name]);
        onEnd?.(player, scene, logout);
      },
      actor(scene, id, [x, y, z = 0]) {
        const npc = fakeNpc(id, at(x, y, z));
        npc.__questSceneOwner = [...open].find(([, value]) => value === scene)?.[0];
        scene.actors.push(npc);
        return npc;
      },
      removeActor(scene, npc) {
        scene.actors.splice(scene.actors.indexOf(npc), 1);
        npc.removed = true;
      },
      loc(scene, { id, x, y, z, type, face }) {
        const object = { id, x, y, z, type, face };
        scene.locs.push(object);
        return object;
      },
      later: (player, ticks, callback) => delayed.push({ remaining: ticks, callback }),
      place: (player, tile) => player.moveTo(at(...tile)),
      walk: (mobile, tile) => mobile.moveTo?.(at(...tile)),
      toSource: (player, location) => location ?? player.getLocation(),
      tileFor: (player, tile) => (tile instanceof core.Location ? tile : at(...tile)),
      face: noop, camera: noop, fade: noop, controls: noop, hold: noop,
    };
    made.scenes = scenes;
    return scenes;
  };
  return { createQuestScenes, hideSideTabs: noop, restoreSideTabs: noop, setCutsceneInterface: noop, log, made };
}

function fakeNpc(id, location) {
  let place = location, hitpoints = 100, form = id;
  const npc = {
    getId: () => form,
    getLocation: () => place,
    moveTo: (value) => { place = value; },
    isRegistered: () => npc.removed !== true,
    getHitpoints: () => hitpoints,
    setHitpoints: (value) => { hitpoints = value; },
    setFlag: (flag) => { npc.flags = [...(npc.flags ?? []), flag]; },
    setMaxHitpoints: noop, setUntargetable: noop, setPositionToFace: noop, performAnimation: noop,
    performGraphic: noop, forceChat: noop, setMobileInteraction: noop,
    setNpcTransformationId: (value) => { form = value; },
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }),
    getCombat: () => ({
      attack: (target) => { npc.attacked = target; }, reset: noop, getTarget: () => npc.attacked,
      getLastAttack: () => ({ reset: noop }), getHitQueue: () => ({ addPendingDamage: noop }),
    }),
  };
  return npc;
}

function harness({ completed = [] } = {}) {
  const events = {}, hooks = {}, transcripts = [], delayed = [], prompts = [], persisted = [], spawned = [];
  const completedQuests = new Set(completed);
  class FakeCountdown {
    constructor(key, ticks, callback) { this.key = key; this.remaining = ticks; this.callback = callback; }
  }
  class Chain {
    constructor() { this.entries = []; }
    add(entry) { this.entries.push(entry); return this; }
  }
  const entry = (kind) => class {
    constructor(index, ...args) { Object.assign(this, { index, kind, args }); }
  };
  const scenes = fakeScenes(delayed);
  const worldNpcs = [];
  const apiCore = {
    ...core,
    CountdownTask: FakeCountdown,
    TaskManager: { submit: (task) => { if (task.callback) delayed.push(task); }, cancelTasks: noop },
    ObjectManager: { register: noop, deregister: noop },
    GameObject: class { constructor(id, location, type, face) { Object.assign(this, { id, location, type, face }); } },
    DialogueChainBuilder: Chain,
    StatementDialogue: entry('statement'),
    ItemStatementDialogue: entry('item'),
    DoubleItemStatementDialogue: entry('items'),
    NpcDialogue: entry('npc'),
    PlayerDialogue: entry('player'),
    ActionDialogue: entry('action'),
  };
  const api = new Proxy({
    core: apiCore,
    // The world's NPC list is searched, not an array.
    getWorld: () => ({ getNpcs: () => ({ search: (filter) => worldNpcs.find(filter) ?? null }) }),
    persistAttribute: (key, value) => persisted.push([key, value]),
    sendMultiChatboxPrompt: (player, title, ...pairs) => prompts.push({ player, title, pairs }),
    onCustomEvent: (name, handler) => (events[name] ??= []).push(handler),
    emitCustomEvent: (name, event) => {
      if (name === 'quest:is-complete') event.complete = completedQuests.has(event.key);
      (events[name] ?? []).forEach((handler) => handler(event));
    },
    onNpcInteraction: (name, actions) => (hooks.talk ??= []).push({ name, actions }),
    onZoneEnter: (zone, handler) => (hooks.onZoneEnter ??= []).push(handler),
    spawnNpc: (definition) => {
      const npc = fakeNpc(definition.id, at(definition.x, definition.y, definition.z));
      spawned.push(npc);
      return npc;
    },
    removeNpc: (npc) => { npc.removed = true; },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args[0])) });

  const fresh = Object.keys(require.cache).filter((file) => /SecretsOfTheNorth/.test(file) && !/Stages/.test(file));
  for (const file of fresh) delete require.cache[file];
  const scenesPath = require.resolve('../plugins/quests/QuestScenes');
  const runnerPath = require.resolve('../plugins/skills/agility/ObstacleRunner.Agility');
  const originals = [scenesPath, runnerPath].map((file) => [file, require.cache[file]]);
  const originalStart = runtime.startTranscript;
  require.cache[scenesPath] = { id: scenesPath, filename: scenesPath, loaded: true, exports: scenes };
  require.cache[runnerPath] = {
    id: runnerPath, filename: runnerPath, loaded: true,
    exports: {
      init: noop,
      isBusy: () => false,
      run: ({ player }, steps) => {
        const walk = steps.find((step) => step.walk);
        const [x, y] = walk.walk.at(-1);
        player.moveTo(at(x, y, player.getLocation().getZ()));
      },
    },
  };
  runtime.startTranscript = (_api, player, npcId, page, variant, select) => {
    assert.equal(page, PAGE);
    const steps = record.variants[variant];
    assert.ok(steps, `unknown variant ${variant}`);
    transcripts.push({ npcId, variant, steps: select ? select(steps) : steps });
    return true;
  };
  try {
    require('../plugins/quests/quests/SecretsOfTheNorth.Quest')(api);
  } finally {
    runtime.startTranscript = originalStart;
    for (const [file, original] of originals) {
      if (original) require.cache[file] = original;
      else delete require.cache[file];
    }
  }
  const quest = runtime.getRegisteredQuests().findLast((entry_) => entry_.key === 'secrets_of_the_north');
  const sceneApi = () => scenes;
  const sceneOf = (player) => scenes.made.scenes.get(player);

  const h = {
    api, quest, events, hooks, transcripts, prompts, persisted, completedQuests, scenes: sceneApi, sceneOf, spawned, delayed, worldNpcs,
    emit(name, event) { (events[name] ?? []).forEach((handler) => handler(event)); return event; },
    login(player) { hooks.onPlayerLogin.forEach((handler) => handler({ player })); },
    setStage(player, value) {
      player.attributes.set(ATTRIBUTE.MODEL, 2);
      quest.setStage(player, value);
      h.login(player);
    },
    talk(player, name, npcId) {
      const event = { player, npcId, clickType: 1 };
      for (const hook of hooks.talk.filter((item) => item.name === name)) {
        if (hook.actions['Talk-to'](event) !== false) return true;
      }
      return false;
    },
    object(player, objectId, location, options = ['Open'], clickType = 1) {
      const event = {
        player, objectId, location, clickType,
        definition: { id: objectId, getInteractions: () => options },
      };
      hooks.onObjectInteraction.forEach((handler) => handler(event));
      return event;
    },
    action(player, stepId, extra = {}) {
      return h.emit('npc-dialogue:action', { player, stepId, pages: [{ page: PAGE }], ...extra });
    },
    // As the runtime does: the hooks run when the line is shown.
    line(player, text) {
      const event = h.emit('npc-dialogue:line', { player, text, pages: [{ page: PAGE }] });
      event.before?.();
      return event;
    },
    hook(player, hook) { return h.emit('npc-dialogue:hook', { player, hook }); },
    climb(player, objectId, location) {
      return h.emit('ladders:climb', { player, objectId, object: { getLocation: () => location }, handled: false });
    },
    tick(count = 1) {
      while (count-- > 0) {
        for (const task of [...delayed]) {
          if (--task.remaining > 0) continue;
          delayed.splice(delayed.indexOf(task), 1);
          task.callback();
        }
      }
    },
    choose(player, label) {
      const prompt = prompts.findLast((item) => item.player === player);
      const index = prompt.pairs.indexOf(label);
      assert.ok(index >= 0, `no option ${label}`);
      prompt.pairs[index + 1]();
    },
    variant: () => transcripts.at(-1)?.variant,
    ready() {
      for (const key of ['making_friends_with_my_arm', 'devious_minds', 'hazeel_cult', 'the_generals_shadow']) {
        completedQuests.add(key);
      }
      const player = fakePlayer();
      h.login(player);
      return player;
    },
  };
  return h;
}

function fakePlayer() {
  const attributes = new Map(), items = new Map(), varbits = new Map(), messages = [], xp = new Map();
  const boxes = [], songs = [], npcAnimations = [];
  let location = at(2570, 3276, 0), interfaceId = null;
  const packet = new Proxy({
    getVarbit: (id) => varbits.get(id) ?? 0,
    getVarp: () => 0,
    sendVarbit: (id, value) => { varbits.set(id, value); return packet; },
    sendSong: (id) => { songs.push(id); return packet; },
    sendNpcAnimationSpecific: (npc) => { npcAnimations.push(npc.getId()); return packet; },
    sendInterface: (id) => { interfaceId = id; return packet; },
    sendInterfaceRemoval: () => { interfaceId = null; return packet; },
  }, { get: (target, key) => target[key] ?? (() => packet) });
  const inventory = {
    getAmount: (id) => items.get(id) ?? 0,
    getFreeSlots: () => (player.full ? 0 : 28),
    adds: (id, amount) => items.set(id, (items.get(id) ?? 0) + amount),
    deleteNumber: (id, amount) => items.set(id, (items.get(id) ?? 0) - amount),
    forceAdd: (_, item) => items.set(item.getId(), (items.get(item.getId()) ?? 0) + item.getAmount()),
  };
  const prayer = { level: 70 };
  const player = {
    attributes, items, varbits, messages, xp, boxes, songs, npcAnimations,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inventory,
    getPacketSender: () => packet,
    getLocation: () => location,
    moveTo: (value) => { location = value; },
    getInterfaceId: () => interfaceId,
    setEnteredAmountAction: (action) => { player.enterAction = action; },
    getEnteredAmountAction: () => player.enterAction,
    getDialogueManager: () => ({
      startDialogues: (builder) => boxes.push(builder.entries.map((entry_) => entry_.args?.at(-1)).filter(
        (value) => typeof value === 'string')[0]),
    }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }),
    getCombat: () => ({ reset: noop }),
    performAnimation: noop,
    performGraphic: noop,
    sendMessage: (text) => messages.push(text),
    getHitpoints: () => 99,
    getUsername: () => 'north-tester',
    isPlayerBot: () => false,
    isPlayer: () => true,
    getRights: () => core.PlayerRights.NONE,
    getSkillManager: () => ({
      getMaxLevel: () => player.maxLevel ?? 99,
      getCurrentLevel: () => prayer.level,
      setCurrentLevel: (_, value) => { prayer.level = value; },
      getExperience: (skill) => xp.get(skill) ?? 0,
      addExperiences: (skill, amount) => xp.set(skill, (xp.get(skill) ?? 0) + amount),
    }),
  };
  return player;
}

const stageOf = (h, p) => h.quest.getStage(p);

// ------------------------------------------------------------------ the transcript and the cache

// An unanswered condition plays whatever the runtime falls back to: the chest's "no room" branch.
test("the report menu shown again leaves out the finding just given, as live's does", () => {
  const h = harness();
  const p = h.ready();
  const options = ["I think that's everything.", 'The window was broken from the outside.', 'Ceril was stabbed from behind.',
    'A hidden room above us was broken into.', 'I have to go.'].map((text) => ({ text }));
  const menu = (via, chosen, npcId = 12045) => h.emit('npc-dialogue:menu', { player: p, npcId, via, chosen, options });
  assert.equal(menu('other', 'Ceril was stabbed from behind.').options.length, 4);
  assert.ok(!menu('other', 'Ceril was stabbed from behind.').options.some((option) => option.text.startsWith('Ceril')));
  assert.equal(menu(null, 'Ceril was stabbed from behind.').options.length, 5, 'only an "other" jump');
  assert.equal(menu('other', 'I have to go.').options.length, 5, 'only the three findings');
  assert.equal(menu('other', 'Ceril was stabbed from behind.', 1199).options.length, 5, "only the guard's menu");
});

test("a line's stage hook waits for the line to be shown, not the run it is read with", () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.KHAZARD_SUMMONED);
  const event = h.emit('npc-dialogue:line', { player: p, text: 'This is not up for debate. I have made my will clear.', pages: [{ page: PAGE }] });
  assert.equal(stageOf(h, p), STAGE.KHAZARD_SUMMONED, 'still 34 while the lines before it show');
  event.before();
  assert.equal(stageOf(h, p), STAGE.INVESTIGATE);
});

test('every condition in the transcript has an answer', () => {
  const h = harness();
  const p = h.ready();
  const conditions = new Set();
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') {
      if (value.type === 'condition') conditions.add(value.text);
      Object.values(value).forEach(walk);
    }
  };
  walk(record);
  const answer = (text) => h.hooks.onNpcDialogueCondition[0]({ player: p, text, pages: [{ page: PAGE }] });
  for (const text of conditions) assert.equal(typeof answer(text), 'boolean', text);
  assert.equal(answer('If the player has no inventory space:'), false);
  p.full = true;
  assert.equal(answer('If the player has no inventory space:'), true);
});

test('every dialogue step and line the units hang behaviour on is in the transcript', () => {
  const ids = new Set(), texts = [];
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') {
      if (value.id) ids.add(value.id);
      for (const key of ['text', 'player', 'npc']) if (typeof value[key] === 'string') texts.push(value[key]);
      Object.values(value).forEach(walk);
    }
  };
  walk(record);
  const fs = require('node:fs');
  const directory = path.join(__dirname, '../plugins/quests/quests');
  const units = fs.readdirSync(directory).filter((file) => file.endsWith('.SecretsOfTheNorth.js'))
    .map((file) => fs.readFileSync(path.join(directory, file), 'utf8'));
  const stepIds = ['MFHufR', '5BCL1h', 'ZXfzS0', 'kSSea9', 'dEf_k3', 'iHp8Db', 'VKTCTa', 'HJ2S0x', 'r7ksPz', 'w415Kw',
    '-UE6MH', 'zJc3Yx', '8QrPbp', 'cWWC5j', 'nwF5Kh', 'ZxIdC0', '8ux7U4', 'jsLvFc', 'iR03de', 'z_T8BY', 'JsBkbT',
    'uUYIAn', 'WN9Bk8', 'rrtfiM', 'WlHv57', 'ijqT1z', 'Lmr3tb', 'tdT_B_', 't1w8IH', 'qDWLCo', '3yqRe-',
    '2rSlND', 'HWDQ6d', '-gmPXV', '1jsvX1', '0QH9r5', 'vvqW3S', 'BsyVHb', 'kQnPVV'];
  for (const id of stepIds) {
    assert.ok(ids.has(id), `transcript has step ${id}`);
    assert.ok(units.some((source) => source.includes(id)), `a unit handles ${id}`);
  }
  for (const text of ['Khazard appears before Hazeel, Clivet, and the player.',
    'Khazard appears before Hazeel, Alomone, and the player.', 'Hazeel appears.']) {
    assert.ok(texts.includes(text), `transcript has the action "${text}"`);
  }
  const prefixes = units.flatMap((source) =>
    [...source.matchAll(/^\s*\["([^"]{12,})", (?:reach|told|asked|\(player\))/gm)].map((match) => match[1]));
  assert.ok(prefixes.length >= 18, `found the units' line triggers (${prefixes.length})`);
  for (const prefix of prefixes) assert.ok(texts.some((text) => text.startsWith(prefix)), `a line starts "${prefix}"`);
});

test("live's stage values show the world's quest NPCs and the mine's cave as the capture saw them", () => {
  const shown = (kind, id, sotn, bits = {}) => {
    const vars = { getVarbit: (varbit) => (varbit === VARBIT.STAGE ? sotn : bits[varbit] ?? 0), getVarp: () => 0 };
    if (kind === 'npc') return CacheDefinitions.resolveNpc(id, vars)?.id ?? null;
    const loc = CacheDefinitions.getObject(id);
    const index = vars.getVarbit(loc.varbitId ?? loc.transformVarbit);
    return loc.transforms[index] ?? loc.transforms.at(-1);
  };
  // The mansion guard: here before the start, upstairs while the room is searched, back for the report.
  assert.equal(shown('npc', 11973, 0), 12087);
  assert.equal(shown('npc', 11973, STAGE.GUARD_UPSTAIRS), null);
  assert.equal(shown('npc', 11973, STAGE.BRIBE_ASKED), 12087);
  assert.equal(shown('npc', 1219, STAGE.EVELOT_DEFEATED), 12046);
  assert.equal(shown('npc', 1222, STAGE.CULT), 12050);
  assert.equal(shown('npc', 1222, STAGE.WEISS), null);
  assert.equal(shown('npc', 11963, STAGE.CULT), null);
  assert.equal(shown('npc', 11963, STAGE.KHAZARD_SUMMONED), 12054);
  assert.equal(shown('npc', 4577, STAGE.GO_NORTH), null);
  assert.equal(shown('npc', 4577, STAGE.WEISS), 12053);
  assert.equal(shown('npc', 11964, STAGE.WEISS), 12060);
  assert.equal(shown('npc', 11964, STAGE.MEET_MINE), null);
  const clivetVisible = { 14740: 1 };
  assert.equal(shown('npc', 1221, STAGE.STARTED, clivetVisible), 12049);
  assert.equal(shown('loc', 46905, STAGE.GO_NORTH), 46840);
  assert.equal(shown('loc', 46905, STAGE.MEET_MINE), 46839);
});

test("the world spawns include live's multis, with the guard and Claus where live has them", () => {
  const spawns = require('../data/definitions/npc-spawns.json');
  const has = (id, x, y) => spawns.some((spawn) => spawn.id === id && spawn.x === x && spawn.y === y);
  assert.ok(has(11973, 2570, 3274), 'mansion guard');
  assert.ok(has(1199, 2540, 9699), 'Claus in the basement');
  for (const [id, x, y] of [[1221, 2605, 9674], [1222, 2607, 9669], [11963, 2609, 9671], [1219, 2643, 3202],
    [4577, 2880, 3946], [11964, 2882, 3945]]) assert.ok(has(id, x, y), `multi ${id}`);
  assert.ok(!spawns.some((spawn) => spawn.id === 1200 && spawn.x === 2570), 'the wrong guard parent is gone');
});

// ------------------------------------------------------------------ saves

test("saves from the old 1-34 stages move to live's values once", () => {
  for (const [old, expected] of [[2, STAGE.CRIME_SCENE], [7, STAGE.INVESTIGATE], [12, STAGE.SCROLL_READ],
    [24, STAGE.DUNGEON], [34, STAGE.COMPLETE]]) {
    const h = harness();
    const p = fakePlayer();
    p.attributes.set('quest.secrets_of_the_north.stage', old);
    h.login(p);
    assert.equal(stageOf(h, p), expected, `old ${old}`);
    h.login(p);
    assert.equal(stageOf(h, p), expected, `old ${old} stays on relog`);
  }
  const h = harness();
  const p = fakePlayer();
  p.attributes.set('quest.secrets_of_the_north.stage', 12);
  p.attributes.set('secrets-of-the-north:scroll-handed-in', true);
  h.login(p);
  assert.equal(stageOf(h, p), STAGE.WEISS);
  const gated = fakePlayer();
  gated.attributes.set('quest.secrets_of_the_north.stage', 24);
  h.login(gated);
  assert.equal(gated.varbits.get(VARBIT.GATE_1), 1);
  assert.equal(gated.varbits.get(VARBIT.GATE_2), 1);
  assert.equal(gated.varbits.get(VARBIT.LEVER), 2);
});

// ------------------------------------------------------------------ the mansion

test('the quest needs its four quests and three levels, and the guard otherwise keeps his own words', () => {
  const h = harness();
  const unready = fakePlayer();
  h.completedQuests.add('hazeel_cult');
  assert.equal(h.talk(unready, 'Guard', 12087), false, 'Hazeel Cult keeps its guard dialogue');
  const p = h.ready();
  assert.equal(h.talk(p, 'Guard', 12087), true);
  assert.equal(h.variant(), 'a-death-in-the-family-talking-to-the-carnillean-guard');
  p.maxLevel = 60;
  h.hook(p, 'quest:secrets-of-the-north:start');
  assert.equal(stageOf(h, p), 0);
  p.maxLevel = 99;
  h.hook(p, 'quest:secrets-of-the-north:start');
  assert.equal(stageOf(h, p), STAGE.STARTED);
  assert.equal(p.varbits.get(VARBIT.ENTRY_CULTIST), 1);
  assert.equal(p.varbits.get(VARBIT.CLIVET_VISIBLE), 1);
});

test('the guard goes upstairs, and the stairs lead into the crime scene until the report is done', () => {
  const h = harness();
  const p = h.ready();
  h.hook(p, 'quest:secrets-of-the-north:start');
  const left = h.action(p, 'ZXfzS0', { kind: 'message' });
  assert.deepEqual(left.box, { statement: true, holdTicks: 4 });
  h.tick(4);
  assert.equal(stageOf(h, p), STAGE.GUARD_UPSTAIRS);

  p.moveTo(at(2569, 3271, 0));
  assert.equal(h.climb(p, 46704, at(2568, 3268, 0)).handled, true);
  assert.deepEqual(h.scenes().log.at(-1), ['open', 'sotn-crime-scene', [315, 402]]);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2569, 3267, 1]);
  assert.equal(h.talk(p, 'Guard', 12045), true);
  assert.equal(h.variant(), 'a-death-in-the-family-talking-to-the-carnillean-guard-upstairs');
  h.line(p, "There's a few other things to note, but it's probably best if you have a look around.");
  assert.equal(stageOf(h, p), STAGE.CRIME_SCENE);

  h.climb(p, 46705, at(2568, 3268, 1));
  assert.deepEqual(h.scenes().log.at(-1), ['end', 'sotn-crime-scene']);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2569, 3271, 0]);
});

test('all four pieces of evidence move the stage on, with live\'s inspection varbits', () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.GUARD_UPSTAIRS);
  h.climb(p, 46704, at(2568, 3268, 0));
  h.setStage(p, STAGE.CRIME_SCENE);
  h.climb(p, 46704, at(2568, 3268, 0));

  h.object(p, 46564, at(2573, 3269, 1));
  assert.equal(h.variant(), 'a-death-in-the-family-inspecting-sir-ceril-s-corpse');
  h.action(p, 'kSSea9', { kind: 'message' });
  h.action(p, 'dEf_k3', { kind: 'message' });
  const chest = h.action(p, 'iHp8Db', { kind: 'message' });
  assert.deepEqual(chest.box, { statement: true });
  assert.equal(stageOf(h, p), STAGE.CRIME_SCENE);
  assert.equal(p.varbits.get(VARBIT.INSPECTED_BODY), 1);
  assert.equal(p.varbits.get(VARBIT.INSPECTED_WALL), 0);

  // The knock's "Yes." carries the push.
  p.moveTo(at(2572, 3270, 1));
  h.object(p, 46902, at(2572, 3270, 1), ['Knock-at']);
  const choice = h.transcripts.at(-1).steps;
  const prompt = (function find(steps) {
    for (const step of steps ?? []) {
      if (step.type === 'choice') return step;
      const nested = find(step.steps);
      if (nested) return nested;
    }
    return null;
  })(choice);
  assert.equal(prompt.options.find((option) => option.text === 'Yes.').hook, 'secrets-of-the-north:push-wall');
  h.hook(p, 'secrets-of-the-north:push-wall');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2572, 3271], 'walked through to the ladder');
  assert.equal(p.varbits.get(VARBIT.INSPECTED_WALL), 1);
  assert.equal(stageOf(h, p), STAGE.INSPECTED);

  h.line(p, 'Find anything of note?');
  assert.equal(stageOf(h, p), STAGE.REPORTING);
  h.line(p, 'The window was broken from the outside.');
  h.line(p, 'Ceril was stabbed from behind.');
  h.line(p, 'A hidden room above us was broken into.');
  h.talk(p, 'Guard', 12045);
  assert.equal(h.variant(), 'a-death-in-the-family-talking-to-the-carnillean-guard-after-telling-him-the-three-options');
  h.line(p, 'So someone broke in from the outside, something may have been stolen.');
  h.line(p, "If you want a place to start, I'd suggest the bar at the Fight Arena.");
  assert.equal(stageOf(h, p), STAGE.BAR);
  assert.equal(p.varbits.get(VARBIT.EXPLAINED_CHEST), 1);
});

test('the hidden room is reached by the button and the chest is picked for the dusty scroll', () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.SHADOW);
  h.object(p, 46589, at(2540, 9694, 0), ['Search']);
  assert.equal(h.variant(), 'the-mysterious-benefactor-searching-the-south-west-cooking-shelves');
  h.action(p, 'zJc3Yx', { kind: 'message' });
  assert.equal(stageOf(h, p), STAGE.BUTTON);
  p.moveTo(at(2544, 9697, 0));
  h.object(p, 46897, at(2544, 9698, 0));
  assert.equal(h.variant(), 'the-mysterious-benefactor-inspecting-the-wall-before-entering-the-hidden-room');
  h.action(p, '8QrPbp', { kind: 'message' });
  h.tick(3);
  assert.equal(stageOf(h, p), STAGE.HIDDEN_ROOM);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2533, 9618]);

  p.items.set(I.LOCKPICK, 1);
  h.object(p, 46899, at(2535, 9621, 0), ['Open']);
  assert.equal(stageOf(h, p), STAGE.CHEST);
  assert.ok(p.getEnteredAmountAction(), 'the lock-picking interface is open');
  assert.equal(p.getInterfaceId(), 811);
  const z = h.action(p, 'z_T8BY', { kind: 'message' });
  assert.deepEqual(z.box, { items: [I.DUSTY_SCROLL_3] });
  assert.equal(p.items.get(I.DUSTY_SCROLL_3), 1);
  assert.equal(stageOf(h, p), STAGE.SCROLL);

  h.hooks.onItemAction[0]({ player: p, itemId: I.DUSTY_SCROLL_3, option: 'Inspect' });
  assert.equal(p.getInterfaceId(), 815);
  assert.equal(stageOf(h, p), STAGE.SCROLL_READ);
  h.emit('interface:closed', { player: p, interfaceId: 815 });
  assert.equal(h.variant(), 'the-mysterious-benefactor-reading-the-scroll');
});

// ------------------------------------------------------------------ the trail

test('the barman is paid 100 coins once, with the coins\' item box', () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.BAR);
  h.talk(p, 'Khazard Barman', 1214);
  assert.equal(h.variant(), 'on-the-trail-talking-to-the-khazard-barman');
  h.line(p, "Because you'd be absolutely right! 100 coins will pay for the information you desire.");
  assert.equal(stageOf(h, p), STAGE.BRIBE_ASKED);
  p.items.set(I.COINS, 250);
  const paid = h.action(p, 'WN9Bk8', { kind: 'message' });
  assert.deepEqual(paid.box, { items: [1001] });
  h.action(p, 'WN9Bk8', { kind: 'message' });
  assert.equal(p.items.get(I.COINS), 150);
  assert.equal(stageOf(h, p), STAGE.BRIBE_PAID);
});

test('the trail starts at the barrels and ends after all six, then the rowboat starts Evelot\'s fight', () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.TRAIL);
  const points = [[46873, 2568, 3152], [46874, 2573, 3180], [46878, 2567, 3202], [46877, 2584, 3197],
    [46875, 2605, 3188], [46878, 2621, 3193]];
  assert.notEqual(h.object(p, points[1][0], at(points[1][1], points[1][2]), ['Search']).handled, true, 'barrels first');
  for (const [id, x, y] of points) {
    assert.equal(h.object(p, id, at(x, y), ['Search']).handled, true);
    h.tick(2);
  }
  assert.equal(stageOf(h, p), STAGE.TRAIL_DONE);
  for (const varbit of VARBIT.TRAIL) assert.equal(p.varbits.get(varbit), 1);
  assert.equal(p.messages.at(-1), 'The bush has been disturbed recently. Someone came this way.');

  p.moveTo(at(2641, 3200));
  h.hooks.onZoneEnter[0]({ player: p });
  h.tick(2);
  assert.deepEqual(h.scenes().log.at(-1), ['open', 'sotn-evelot', [323, 394]]);
  h.tick(4);
  assert.equal(stageOf(h, p), STAGE.EVELOT_FIGHT);
  assert.equal(h.variant(), 'on-the-trail-talking-to-evelot');

  const evelot = h.sceneOf(p).actors.find((npc) => npc.getId() === 12047);
  h.action(p, 'ijqT1z');
  assert.equal(evelot.attacked, p);
  assert.deepEqual(evelot.flags, ['combat:unfreezable', 'combat:smart-pathing'], 'Ancient Magicks will not freeze her, and she routefinds so cannot be safespotted');
  // She yields on the killing blow and is found again on the shore.
  const death = { npc: evelot, preventDeath: false };
  h.hooks.onNpcBeforeDeath.forEach((handler) => handler(death));
  assert.equal(death.preventDeath, true);
  assert.equal(stageOf(h, p), STAGE.EVELOT_DEFEATED);
  h.tick(2);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2642, 3202]);
  h.tick(4);
  assert.equal(h.variant(), 'on-the-trail-talking-to-evelot-after-defeating-her');
  h.line(p, 'Well then I guess my best bet is to pay a visit to the Hazeel Cult.');
  assert.equal(stageOf(h, p), STAGE.CULT);
});

// ------------------------------------------------------------------ the cult and Weiss

test('Khazard is summoned, the family question is allowed and the scroll sends them north', () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.CULT);
  h.talk(p, 'Hazeel', 12050);
  assert.equal(h.variant(), 'on-the-trail-talking-to-hazeel-alomone');
  h.worldNpcs.push(fakeNpc(1222, at(2607, 9669)), fakeNpc(11963, at(2609, 9671)));
  h.action(p, 'new-id', { text: 'Hazeel appears.' });
  assert.deepEqual(p.npcAnimations, [1222], "Hazeel's appearance plays on the world's Hazeel");
  h.action(p, 'new-id', { text: 'Khazard appears before Hazeel, Clivet, and the player.' });
  h.tick(1);
  assert.deepEqual(p.npcAnimations, [1222, 11963], "Khazard's arrival plays on the world's Khazard");
  assert.equal(stageOf(h, p), STAGE.KHAZARD_SUMMONED);
  assert.equal(p.varbits.get(VARBIT.TRAIL[0]), 0, 'the trail marks clear');
  h.line(p, 'This is not up for debate. I have made my will clear.');
  assert.equal(stageOf(h, p), STAGE.INVESTIGATE);
  h.talk(p, 'Guard', 12087);
  assert.equal(h.variant(), 'the-mysterious-benefactor-talking-to-the-carnillean-guard');
  h.line(p, "Go right ahead. Lady Carnillean and Philipe are just inside, and you'll find Claus down in the kitchen.");
  assert.equal(stageOf(h, p), STAGE.FAMILY);
  h.talk(p, 'Guard', 12087);
  assert.equal(h.variant(), 'the-mysterious-benefactor-talking-to-the-carnillean-guard-after-being-allowed-to-question-the-family',
    "asked again, the guard's captured line (tick 6699)");
  h.talk(p, 'Claus the Chef', 1199);
  assert.equal(h.variant(), 'the-mysterious-benefactor-talking-to-claus-the-chef');
  h.line(p, 'Well... I thought I saw this shadow in the room, just for a moment.');
  assert.equal(stageOf(h, p), STAGE.SHADOW);

  h.setStage(p, STAGE.SCROLL_READ);
  p.items.set(I.DUSTY_SCROLL_3, 1);
  h.talk(p, 'Hazeel', 12050);
  assert.equal(h.variant(), 'the-mysterious-benefactor-talking-to-hazeel-or-general-khazard-after-reading-the-dusty-scroll');
  h.line(p, 'We should not waste any time. However, we must first deal with the human.');
  assert.equal(p.items.get(I.DUSTY_SCROLL_3), 0);
  h.action(p, 'tdT_B_');
  h.tick(2);
  assert.equal(stageOf(h, p), STAGE.WEISS);
});

test('the Weiss trolls: Big Fish, My Arm and Snowflake, the two questions and the mine', () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.WEISS);
  h.talk(p, 'Big Fish', 12053);
  assert.equal(h.variant(), 'in-the-north-talking-to-big-fish-or-dead-wolf');
  h.line(p, 'Our first step here is to gather information. As you claim to be friends with these trolls');
  assert.equal(stageOf(h, p), STAGE.ASK_TROLLS);
  h.talk(p, 'Snowflake', 8431);
  assert.equal(h.variant(), 'in-the-north-talking-to-my-arm-or-snowflake');
  h.line(p, "There was the cave-in recently down there as well. That's what Goat Poo was investigating");
  assert.equal(stageOf(h, p), STAGE.HEARD);
  h.talk(p, 'Dead Wolf', 12060);
  assert.equal(h.variant(), 'in-the-north-talking-to-big-fish-or-dead-wolf-after-hearing-about-the-weirdness-in-the-mine');
  h.line(p, 'You waste time we may not have, adventurer, but very well.');
  assert.equal(stageOf(h, p), STAGE.QUESTIONS);
  h.line(p, "You've been told enough, human. Finish your questions and let us get back to work.");
  h.line(p, "That's enough! You've already shared too much.");
  assert.equal(p.varbits.get(VARBIT.GHORROCK_QUESTION), 1);
  assert.equal(p.varbits.get(VARBIT.RITUAL_QUESTION), 1);
  h.action(p, 't1w8IH', { kind: 'message' });
  h.tick(4);
  assert.equal(stageOf(h, p), STAGE.MEET_MINE);
});

// ------------------------------------------------------------------ the dungeon

test('entering the cave plays the captured arrival and ends in the assassin fight', () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.MEET_MINE);
  p.moveTo(at(2846, 10333));
  h.object(p, 46905, at(2845, 10332), ['Enter']);
  assert.equal(h.variant(), 'in-the-north-entering-the-salt-mine');

  let resumed = 0;
  const arrival = h.action(p, 'qDWLCo');
  arrival.wait(() => resumed++);
  assert.equal(stageOf(h, p), STAGE.ARRIVAL);
  h.tick(2);
  assert.deepEqual(h.scenes().log.at(-1), ['open', 'sotn-ghorrock', [356, 1286]]);
  assert.equal(p.songs.at(-1), 743);
  h.tick(15);
  assert.equal(resumed, 1, 'the conversation carries on after the camera sweep');

  const walk = h.action(p, '3yqRe-');
  walk.wait(() => resumed++);
  h.tick(19);
  assert.equal(resumed, 2);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2926, 10348]);

  h.action(p, '2rSlND');
  assert.equal(stageOf(h, p), STAGE.ASSASSIN);
  assert.equal(p.songs.at(-1), 744);
});

function fightingPlayer(h) {
  const p = h.ready();
  h.setStage(p, STAGE.MEET_MINE);
  h.action(p, 'qDWLCo').wait(noop);
  h.tick(2);
  h.action(p, '2rSlND');
  return p;
}

test('the assassin dodges outside his smoke, and falling leads to Khazard and Hazeel', () => {
  const h = harness();
  const p = fightingPlayer(h);
  const scene = h.sceneOf(p);
  const assassin = scene.actors.find((npc) => npc.getId() === 12062);
  assert.ok(assassin && scene.actors.some((npc) => npc.getId() === 12059), 'the assassin and Khazard fight');
  assert.equal(assassin.getHitpoints(), 400);

  let damage = 40;
  const hit = {
    getHits: () => [{ setDamage: (value) => { damage = value; } }],
    updateTotalDamage: noop,
  };
  h.hooks.onNpcHitModify.forEach((handler) => handler({ npc: assassin, hit }));
  assert.equal(damage, 0);
  assert.match(p.messages.at(-1), /assassin easily dodges your attack/);

  const death = { npc: assassin, preventDeath: false };
  h.hooks.onNpcBeforeDeath.forEach((handler) => handler(death));
  assert.equal(death.preventDeath, true);
  assert.equal(stageOf(h, p), STAGE.ASSASSIN, 'not until he is gone');
  h.tick(3);
  assert.equal(stageOf(h, p), STAGE.ASSASSIN_DEAD);
  assert.equal(h.variant(), 'in-the-north-defeating-the-assassin');
  assert.deepEqual(scene.actors.map((npc) => npc.getId()).sort(), [12051, 12055]);
  assert.ok(scene.locs.some((loc) => loc.id === 46658), 'the metal gate shuts the arena');
  const toggle = (x, y) => h.emit('door:toggle', { player: p, objectId: 46658, location: at(x, y), handled: false });
  assert.equal(toggle(2933, 10324).handled, false, "the map's other metal gate stays an ordinary door");
  assert.equal(toggle(2927, 10341).handled, true);
  h.line(p, 'And let us hope it stays that way. Now, I will stay here and guard the door');
  assert.equal(stageOf(h, p), STAGE.GUARD_DOOR);
  h.talk(p, 'Hazeel', 12051);
  assert.equal(h.variant(), 'in-the-north-talking-to-hazeel-after-defeating-the-assassin');
  h.line(p, 'This assassin must be found. I will remain here and ensure no one enters or leaves.');
  assert.equal(stageOf(h, p), STAGE.DUNGEON);
});

test('the three locks take the captured codes and their gates open', () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.DUNGEON);
  h.object(p, 46905, at(2845, 10332), ['Enter']);
  h.tick(2);
  assert.equal(h.scenes().log.at(-1)[1], 'sotn-ghorrock');

  p.moveTo(at(2925, 10329));
  h.object(p, 46602, at(2924, 10329));
  p.getEnteredAmountAction().execute(359470);
  assert.equal(p.varbits.get(VARBIT.GATE_2), 1);
  h.object(p, 46602, at(2924, 10329));
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2924, 10329], 'walked through');

  p.moveTo(at(2916, 10337));
  h.object(p, 46601, at(2916, 10338));
  p.getEnteredAmountAction().execute(1794);
  assert.equal(p.varbits.get(VARBIT.GATE_1), 1);

  h.object(p, 46619, at(2919, 10331));
  p.getEnteredAmountAction().execute(740200);
  assert.equal(stageOf(h, p), STAGE.CHEST_OPENED);
  assert.equal(p.items.get(I.ICY_CHEST), 1);
});

test('the lever, the pillar, the braziers in order and the jewel make the icy key', () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.DUNGEON);
  h.object(p, 46905, at(2845, 10332), ['Enter']);
  h.tick(2);

  h.object(p, 46609, at(2923, 10322), ['Search']);
  assert.equal(p.items.get(I.LEVER_HANDLE), 1);
  h.object(p, 46900, at(2917, 10342), ['Inspect']);
  h.choose(p, 'Yes.');
  assert.equal(p.varbits.get(VARBIT.LEVER), 1);
  h.object(p, 46900, at(2917, 10342), ['Pull']);
  assert.equal(p.varbits.get(VARBIT.LEVER), 2);
  h.object(p, 46613, at(2924, 10346), ['Inspect']);
  h.tick(4);
  assert.equal(p.items.get(I.JEWEL_SHARD), 1);

  p.items.set(I.TINDERBOX, 1);
  const braziers = [at(2916, 10331), at(2922, 10325), at(2922, 10331), at(2916, 10325)];
  h.object(p, 46614, braziers[1], ['Light']);
  h.tick(4);
  assert.match(p.messages.at(-1), /specific order/);
  braziers.forEach((brazier, index) => {
    h.object(p, 46614, brazier, ['Light']);
    h.tick(4);
    if (index === 0) assert.equal(p.varbits.get(VARBIT.BRAZIERS[0]), 4);
    if (index === 2) assert.deepEqual(VARBIT.BRAZIERS.slice(0, 3).map((id) => p.varbits.get(id)), [4, 1, 3]);
  });
  assert.equal(p.varbits.get(VARBIT.BRAZIER_CHEST), 1);
  assert.equal(p.varbits.get(VARBIT.BRAZIERS[0]), 0);

  h.object(p, 46618, at(2916, 10327));
  assert.equal(p.items.get(I.SETTLEMENTS_NOTE), 1);
  assert.equal(p.items.get(I.JEWEL_SHARD_2), 1);
  h.hooks.onItemOnItem[0]({ player: p, usedItemId: I.JEWEL_SHARD, usedWithItemId: I.JEWEL_SHARD_2 });
  assert.equal(p.items.get(I.ANCIENT_JEWEL), 1);
  h.setStage(p, STAGE.CHEST_OPENED);
  p.items.set(I.ICY_CHEST, 1);
  h.hooks.onItemOnItem[0]({ player: p, usedItemId: I.ANCIENT_JEWEL, usedWithItemId: I.ICY_CHEST });
  assert.equal(stageOf(h, p), STAGE.ICY_KEY);

  h.object(p, 46905, at(2845, 10332), ['Enter']);
  p.moveTo(at(2919, 10321));
  h.object(p, 46603, at(2918, 10321));
  assert.equal(stageOf(h, p), STAGE.ICY_GATE);
  assert.equal(p.items.get(I.ICY_KEY), 0);
});

// ------------------------------------------------------------------ the creature and the end

test('the Strange Creature is the Muspah fight with its own numbers, and it never dies', () => {
  const Common = require('../plugins/bosses/phantommuspah/Common.PhantomMuspah');
  Common.init({ core });
  const { creatureData, Encounter } = require('../plugins/bosses/phantommuspah/StrangeCreature.PhantomMuspah');
  const data = creatureData();
  assert.deepEqual(data.npcs, { ranged: 12073, melee: 12074, shielded: 12075, final: 12076, teleport: 12081, cloud: 12083 });
  assert.equal(data.boss.hitpoints, 550);
  assert.deepEqual(data.boss.centre, Common.data.boss.centre, 'the same arena');
  assert.deepEqual(data.specials.thresholds, [412, 275]);
  assert.equal(data.specials.first, 'clouds');
  assert.equal(data.shockwave.hitpoints, 110);
  assert.equal(data.attacks.ranged.projectile.id, Common.data.attacks.ranged.projectile.id);
  assert.equal(Common.data.boss.hitpoints, 850, 'the Muspah keeps its own');
  // The Wiki's Quest infobox: attack speed 6 after the first forms, 33 magic after the shield.
  assert.deepEqual([data.forms.shielded.speed, data.forms.final.speed], [6, 6]);
  assert.equal(data.forms.final.magicMax, 33);

  let fallen = null;
  const player = fakePlayer();
  const encounter = new Encounter({ player, area: {}, onDefeated: (npc) => { fallen = npc; } });
  encounter.clearEffects = noop;
  const npc = fakeNpc(12076, at(2845, 4257));
  const fight = { fell: noop, spikes: { clear: noop }, hideHud: noop, shieldDone: true };
  encounter.fight = fight;
  const event = { npc, preventDeath: false };
  assert.equal(encounter.beforeDeath(event, fight), true);
  assert.equal(event.preventDeath, true);
  assert.equal(fallen, npc);
});

test("the finale: Jhallan, the vision, the barrier and Hazeel's one teleport", () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.JHALLAN);
  h.line(p, "Then let him come! I am a faithful servant of the Empty Lord.");
  assert.equal(stageOf(h, p), STAGE.VISION);
  let resumed = 0;
  h.action(p, '-gmPXV').wait(() => resumed++);
  h.tick(2);
  assert.deepEqual(h.scenes().log.at(-1), ['open', 'sotn-vision', [350, 526]]);
  h.tick(4);
  h.action(p, '1jsvX1').wait(() => resumed++);
  h.tick(7);
  h.action(p, '0QH9r5').wait(() => resumed++);
  h.tick(4);
  assert.deepEqual(h.scenes().log.at(-1), ['open', 'sotn-ghorrock', [356, 1286]]);
  h.tick(5);
  h.action(p, 'vvqW3S').wait(() => resumed++);
  h.tick(2);
  h.action(p, 'BsyVHb').wait(() => resumed++);
  h.tick(11);
  assert.equal(resumed, 5);
  assert.equal(stageOf(h, p), STAGE.AFTERMATH);
  h.line(p, 'We should get to work.');
  assert.equal(stageOf(h, p), STAGE.TELEPORT);
  h.action(p, 'kQnPVV');
  h.tick(5);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2564, 3284]);
  assert.equal(p.varbits.get(VARBIT.ARDOUGNE_TELEPORT), 1);
});

test('the guard ends the quest once, with its rewards', () => {
  const h = harness();
  const p = h.ready();
  h.setStage(p, STAGE.TELEPORT);
  h.talk(p, 'Guard', 12087);
  assert.equal(h.variant(), 'more-mahjarrat-more-problems-talking-to-the-guard');
  h.action(p, 'uUYIAn');
  h.action(p, 'uUYIAn');
  assert.equal(stageOf(h, p), STAGE.COMPLETE);
  assert.equal(p.xp.get(Skill.AGILITY), 60000);
  assert.equal(p.xp.get(Skill.THIEVING), 50000);
  assert.equal(p.xp.get(Skill.HUNTER), 40000);
  h.talk(p, 'Guard', 12087);
  assert.equal(h.variant(), 'post-quest-talking-to-the-guard-post-quest');
});

test("Hazeel Cult's travel and basement ladder still serve the route", async () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
  const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
  if (!RegionManager.getRegionid(RegionManager.regionIdForTile(2570, 3267))) RegionManager.init();
  RegionManager.loadingRegions?.clear?.();
  const api = PluginManager.createApi('remaining-north-hazeel-ladder');
  require('../plugins/quests/quests/HazeelCult.Quest')(api);
  require('../plugins/objects/Ladders.plugin').register(api);
  const hazeel = runtime.getRegisteredQuests().filter((quest) => quest.key === 'hazeel_cult').at(-1);
  const p = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  p.getPacketSender = () => sender;
  p.moveTo(at(2569, 3271, 0));
  p.setNeedsPlacement(false);
  hazeel.setStage(p, 4);
  const click = (id, x, y, z = 0) => {
    const object = new GameObject(id, at(x, y, z), 10, 0, null);
    PluginManager.emitObjectInteraction({
      player: p, object, objectId: id, definition: ObjectDefinition.forId(id),
      clickType: 1, location: object.getLocation(), handled: false,
    });
    // The climb takes its recorded ticks: the animation, then the landing.
    for (let i = 0; i < 3; i++) PluginManager.getCoreApi().TaskManager.process();
  };
  click(46717, 2570, 3267);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2544, 9695, 0]);
  click(46716, 2544, 9694);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2570, 3268, 0]);
});
