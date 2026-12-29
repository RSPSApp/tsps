const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { BoatDeckArea } = require('../dist/game/content/sailing/BoatDeckArea');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const runtime = require('../plugins/quests/QuestRuntime');
const npcDialogues = require('../plugins/npcs/NpcDialogues.plugin.js');

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
  require('../dist/game/collision/RegionManager').RegionManager.init();
});

const ORIGINAL_START_TRANSCRIPT = runtime.startTranscript;
const ORIGINAL_START_DIALOGUE = runtime.startDialogue;
const ORIGINAL_NPC_DIALOGUE = npcDialogues.startDialogue;

function makeHarness(pluginFile, levels = {}, extraPlugins = []) {
  const hooks = {
    custom: new Map(), variants: [], conditions: [], namedNpcs: new Map(), namedObjects: new Map(),
    genericObjects: [], itemActions: new Map(), itemOnItem: [], itemOnNpc: [], itemDrop: [],
    itemOnObject: [], zones: [], deaths: [], logins: [], logouts: [], beforeObject: [],
  };
  const tasks = [], spawned = [], removed = [], xp = [], transcripts = [], playedDialogues = [], groundSpawns = [], persisted = [], worldObjects = [];
  const boxes = [], itemBoxes = [], prompts = [];
  let tick = 0;
  const executed = new Set();
  const boatAfterTick = [];
  const core = {
    ...PluginManager.getCoreApi(),
    CountdownTask: class { constructor(key, ticks, run) { Object.assign(this, { key, ticks, run }); } },
    TaskManager: {
      submit(task) { task.due = tick + task.ticks; tasks.push(task); },
      cancelTasks(key) { for (const task of tasks) if (task.key === key) executed.add(task); },
    },
    ObjectManager: {
      register(object) { worldObjects.push(object); },
      deregister(object) {
        const index = worldObjects.indexOf(object);
        if (index >= 0) worldObjects.splice(index, 1);
      },
    },
    BoatManager: {
      getBoatAboard: (actor) => actor?.boat,
      getDeck: (boat) => boat?.deck,
      onAfterTick: (listener) => boatAfterTick.push(listener),
    },
  };
  const api = new Proxy({
    core,
    persistAttribute(key, value) { persisted.push([key, value]); },
    onNpcDialogueVariant(fn) { hooks.variants.push(fn); },
    onNpcDialogueCondition(fn) { hooks.conditions.push(fn); },
    onNpcInteraction(target, actions) {
      if (typeof target === 'string') hooks.namedNpcs.set(target, actions);
    },
    onObjectInteraction(target, actions) {
      if (typeof target === 'string') hooks.namedObjects.set(target, actions);
      else hooks.genericObjects.push(target);
    },
    onItemAction(name, actions) { hooks.itemActions.set(name, actions); },
    onItemOnItem(first, second, fn) { hooks.itemOnItem.push({ first, second, fn }); },
    onItemOnNpc(fn) { hooks.itemOnNpc.push(fn); },
    onItemDropPolicy(fn) { hooks.itemDrop.push(fn); },
    onItemOnObject(item, object, fn) { hooks.itemOnObject.push({ item, object, fn }); },
    onCustomEvent(name, fn) { const list = hooks.custom.get(name) ?? []; list.push(fn); hooks.custom.set(name, list); },
    emitCustomEvent(name, event) {
      if (name === 'quest:is-complete') {
        const quest = runtime.getRegisteredQuests().find((entry) => entry.key === event.key);
        if (quest && event.player) event.complete = quest.isComplete(event.player);
      }
      for (const fn of hooks.custom.get(name) ?? []) fn(event);
    },
    spawnNpc(def) {
      let tile = new core.Location(def.x, def.y, def.z), hitpoints = 100, area = null;
      const npc = {
        def, getId: () => def.id, getOwner: () => def.owner, isRegistered: () => true,
        isPlayer: () => false, isNpc: () => true, getAsNpc: () => npc,
        getArea: () => area, setArea(value) { area = value; },
        getHitpoints: () => hitpoints, setHitpoints(value) { hitpoints = value; },
        getCombat: () => ({ getLastDamage: () => ({ reset() { npc.damageClockReset = true; } }) }),
        getLocation: () => tile, moveTo(value) { tile = value; },
        setNpcTransformationId(id) { npc.transformedId = id; },
        forceChat(text) { npc.said = text; }, setPositionToFace() {},
        performAnimation(animation) { npc.animation = animation; },
        getMovementQueue: () => ({ reset() { return this; }, addSteps() {}, addCheckpoint() {}, setBlockMovement() { return this; } }),
        getIndex: () => 10000 + spawned.length,
      };
      spawned.push(npc);
      return npc;
    },
    removeNpc(npc) { removed.push(npc); },
    getItemOnGroundManager: () => ({ registerLocation(player, item, location, area, options) {
      groundSpawns.push({ itemId: item.getId?.() ?? item.id, x: location.getX(), y: location.getY(), despawnDelay: options?.despawnDelay });
    }, getGroundItem: () => null, ownedBy: () => [] }),
    onBeforeObjectInteraction(fn) { hooks.beforeObject.push(fn); },
    sendMultiChatboxPrompt(player, title, ...options) { prompts.push({ title, yes: options[1], no: options[3] }); },
    onPlayerLogin(fn) { hooks.logins.push(fn); },
    onPlayerLogout(fn) { hooks.logouts.push(fn); },
    onZoneEnter(zone, fn) { hooks.zones.push({ zone, fn }); },
    onNpcDeath(fn) { hooks.deaths.push(fn); },
  }, { get(target, key) { return target[key] ?? (() => {}); } });

  // Current Affairs plays its talks through NpcDialogues' own event: the steps it would play.
  hooks.custom.set('npc-dialogue:start', [(request) => {
    const { page, variant } = request.variant ?? {};
    const steps = runtime.loadTranscripts({ core })?.[page]?.variants?.[variant];
    if (!steps || !['Current Affairs', 'Arhein', 'Mayor of Catherby'].includes(page)) return;
    transcripts.push({ npcId: request.npcId, page, variant });
    playedDialogues.push(request.select ? request.select(steps) : steps);
    request.handled = true;
  }]);
  runtime.startTranscript = (apiArg, player, npcId, page, variant) => {
    transcripts.push({ npcId, page, variant });
    return true;
  };
  // Drives QuestRuntime's simple steps synchronously; option picks come from `pick`.
  let pick = () => 0;
  runtime.startDialogue = (apiArg, player, context, steps) => {
    for (const step of steps) {
      if (step.exec) step.exec(player, context);
      else if (step.options) {
        const option = step.options[pick()];
        if (option) for (const next of option.next ?? []) next.exec?.(player, context);
      }
    }
  };
  npcDialogues.startDialogue = (apiArg, event, steps) => { playedDialogues.push(steps); };
  try {
    require(pluginFile)(api);
    for (const extra of extraPlugins) require(extra)(api);
  } finally {
    runtime.startTranscript = ORIGINAL_START_TRANSCRIPT;
    runtime.startDialogue = ORIGINAL_START_DIALOGUE;
  }
  const quest = runtime.getRegisteredQuests().at(-1);

  const attrs = new Map(), inventory = new Map(), varbits = new Map(), messages = [];
  const skillLevels = { getMaxLevel: (skill) => levels[skill.name] ?? 99, getCurrentLevel: (skill) => levels[skill.name] ?? 99 };
  let location = new core.Location(2803, 3430, 0);
  const movement = { getLastMoveCycle: () => -1000, blocked: false, reset() { return this; }, setBlockMovement(value) { this.blocked = value; return this; } };
  const sailing = { boats: [], activeBoatSlot: undefined };
  const hits = [], packets = [];
  const equipped = new Map();
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    sendConfig(id, value) { varbits.set(id, value); return sender; },
    getVarbit(id) { return varbits.get(id) ?? 0; },
    getVarp: () => 0, getOpenSubInterfaces: () => [], hasInputPrompt: () => false, getChatboxGroupId: () => -1,
    sendCameraMoveTo(...args) { packets.push(['moveTo', ...args]); return sender; },
    sendCameraLookAt(...args) { packets.push(['lookAt', ...args]); return sender; },
    sendCameraMoveArc(...args) { packets.push(['moveArc', ...args]); return sender; },
    sendCameraRotateBy(...args) { packets.push(['rotateBy', ...args]); return sender; },
    sendCameraRotateToCoordinate(...args) { packets.push(['rotateCoordinate', ...args]); return sender; },
    sendCameraShake(...args) { packets.push(['shake', ...args]); return sender; },
    sendCameraReset() { packets.push(['reset']); return sender; },
    sendCameraUnlock(value) { packets.push(['unlock', value]); return sender; },
    sendSubInterface(uid, ...args) { packets.push(['subInterface', uid, ...args]); return sender; },
    closeSubInterface(uid) { packets.push(['closeSubInterface', uid]); return sender; },
  }, { get(target, key) { return target[key] ?? (() => sender); } });
  const inventoryApi = {
    getAmount: (id) => inventory.get(id) ?? 0,
    contains: (id) => (inventory.get(id) ?? 0) > 0,
    getItems: () => [...inventory].filter(([, amount]) => amount > 0).map(([id, amount]) => ({ getId: () => id, getAmount: () => amount })),
    deleteNumber(id, count) { inventory.set(id, Math.max(0, (inventory.get(id) ?? 0) - count)); },
    adds(id, count = 1) { inventory.set(id, (inventory.get(id) ?? 0) + count); return true; },
    addItem(item) { inventory.set(item.id, (inventory.get(item.id) ?? 0) + item.amount); },
    forceAdd(_player, item) { inventory.set(item.id, (inventory.get(item.id) ?? 0) + item.amount); },
    getFreeSlots: () => 28 - [...inventory.values()].filter((amount) => amount > 0).length,
    isFull: () => 28 - [...inventory.values()].filter((amount) => amount > 0).length <= 0,
    refreshItems() {},
  };
  let area = null;
  const player = {
    getArea: () => area, setArea(value) { area = value; },
    getAttribute: (key) => attrs.get(key), setAttribute(key, value) { attrs.set(key, value); },
    getPacketSender: () => sender, getFrameUpdater: () => null, sendMessage(message) { messages.push(message); },
    getInventory: () => inventoryApi,
    getEquipment: () => ({ get: (slot) => ({ getId: () => equipped.get(slot) ?? -1 }), getItems: () => [], hasItem: () => equipped.size > 0, getAmount: () => 0, refreshItems() {} }),
    getBanks: () => [],
    getSpellbook: () => ({ getInterfaceId: () => 218 }), getWeapon: () => ({ getCategory: () => 0 }),
    getSailing: () => sailing,
    getMovementQueue: () => movement, getInterfaceId: () => -1, getCreationMenu: () => null,
    setUntargetable() {},
    performAnimation(animation) { player.animation = animation; },
    getCombat: () => ({ reset() {}, getHitQueue: () => ({ addPendingDamage(list) { hits.push(...list); } }) }),
    getSkillManager: () => ({ ...skillLevels, getCombatLevel: () => 100,
      addExperiences(skill, amount) { xp.push({ skill, amount }); } }),
    getLocation: () => location, moveTo(value) { location = value; },
    getPrivateArea: () => null, getUsername: () => 'parity', getIndex: () => 1,
    isRegistered: () => true, isPlayer: () => true, getAsPlayer() { return player; },
    getDialogueManager: () => ({ startDialogues(chain) {
      for (const entry of chain.getDialogues?.().values?.() ?? []) {
        if (typeof entry.getItemId === 'function') {
          const text = entry.getText();
          itemBoxes.push({ itemId: entry.getItemId(), text });
          boxes.push(text.replace(/<br>/g, ' '));
        } else if (typeof entry.text === 'string') boxes.push(entry.text);
      }
    }, reset() {}, isActive: () => false, getOwner: () => undefined }),
    getTeleportSerial: () => 0,
  };
  const emit = (name, event = {}) => api.emitCustomEvent(name, { player, ...event });
  const action = (npcId, stepId, extra = {}) => { const event = { player, npcId, stepId, ...extra }; api.emitCustomEvent('npc-dialogue:action', event); return event; };
  const line = (npcId, text) => { const event = { player, npcId, text }; api.emitCustomEvent('npc-dialogue:line', event); return event; };
  const option = (npcId, text) => emit('npc-dialogue:choice', { npcId, option: text });
  return {
    api, hooks, core, quest, attrs, inventory, varbits, messages, xp, player, tasks, spawned, removed,
    transcripts, playedDialogues, groundSpawns, persisted, worldObjects, boxes, itemBoxes, prompts, emit, action, line, option, sailing, hits, packets,
    setShield(id, slot = core.Equipment.SHIELD_SLOT) { equipped.set(slot, id); },
    tick(count = 1) {
      while (count-- > 0) {
        tick++;
        for (const task of [...tasks]) if (!executed.has(task) && task.due <= tick) { executed.add(task); task.run(); }
      }
    },
    setPick(fn) { pick = fn; },
  };
}

// ---------------------------------------------------------------------------
// Current Affairs
// ---------------------------------------------------------------------------

test('Current Affairs moves its stages and flags where rsprox 3467 does, and gates its start', () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest', { Sailing: 22, Fishing: 10 });
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  const isComplete = h.hooks.custom.get('quest:is-complete') ?? [];
  isComplete.push((event) => { if (event.key === 'pandemonium') event.complete = true; });
  h.hooks.custom.set('quest:is-complete', isComplete);
  h.emit('quest:is-complete', {});
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: N.ARHEIN }), 'starting-off-talking-to-arhein');
  assert.equal(h.quest.getStage(h.player), 0);
  const shown = (event) => { event.before?.(); return event; };

  // Quest Helper requires two free inventory slots at the hand-in stage.
  for (let slot = 0; slot < 27; slot++) h.inventory.set(1000 + slot, 1);
  assert.equal(h.hooks.conditions[0]({ player: h.player, npcId: N.ARHEIN, stepId: 'mNhEI-' }), true);
  h.inventory.clear();
  assert.equal(h.hooks.conditions[0]({ player: h.player, npcId: N.ARHEIN, stepId: 'mNhEI-' }), false);

  h.emit('npc-dialogue:hook', { npcId: N.ARHEIN, hook: 'quest:current-affairs:start' });
  assert.equal(h.quest.getStage(h.player), 0);
  shown(h.line(N.ARHEIN, "Thanks for the warning. I'll head over and see what I can do."));
  assert.equal(h.quest.getStage(h.player), 5);

  shown(h.line(N.COUNCILLOR_CATHERINE, 'Wait... What?'));
  assert.equal(h.varbits.get(18284), 1, 'form dialogue flag at "Wait... What?"');
  const formBox = h.action(N.COUNCILLOR_CATHERINE, 'Xu9bQv', { kind: 'message' });
  assert.deepEqual(formBox.box, { items: [I.FORM_CR_4P] }, 'the form is handed over in an item box');
  assert.equal(h.quest.getStage(h.player), 10);
  assert.equal(h.inventory.get(I.FORM_CR_4P), 1);
  assert.notEqual(h.varbits.get(18285), 1, '18285 waits for the hand-in');

  h.attrs.set('current-affairs:form-answers', '00200201');
  h.action(N.COUNCILLOR_CATHERINE, '-1ABR0', { kind: 'message' });
  assert.equal(h.varbits.get(18285), 1, '18285 as Catherine takes the form');
  assert.equal(h.inventory.get(I.FORM_CR_4P), 0);
  assert.equal(h.quest.getStage(h.player), 10, 'the stage waits for her closing line');
  shown(h.line(N.COUNCILLOR_CATHERINE, 'Then I wish you a very good day.'));
  assert.equal(h.quest.getStage(h.player), 15);

  shown(h.line(N.ARHEIN, "I'll help you replace the fish."));
  assert.equal(h.quest.getStage(h.player), 15, 'the player\'s offer is not the move');
  shown(h.line(N.ARHEIN, 'A wise choice. Go and see Harry at the fishing shop. He should be able to help.'));
  assert.equal(h.quest.getStage(h.player), 20);

  shown(h.line(N.HARRY, 'I can sell you the whole kit for 50 coins.'));
  assert.equal(h.varbits.get(18286), 1, 'Harry chat flag at his price');
  h.inventory.set(I.COINS, 50);
  const kit = h.action(N.HARRY, 'z2S7Yd', { kind: 'message' });
  assert.deepEqual(kit.box, { items: [I.TINY_NET, I.MAYORAL_FISHBOWL] });
  assert.equal(h.inventory.get(I.COINS), 0);
  assert.equal(h.inventory.get(I.MAYORAL_FISHBOWL), 1);
  assert.equal(h.inventory.get(I.TINY_NET), 1);
  assert.equal(h.varbits.get(18287), 1);

  h.inventory.set(I.MAYOR_OF_CATHERBY, 1);
  h.action(N.ARHEIN, 'N4WcCZ', { kind: 'message' });
  assert.equal(h.attrs.get('current-affairs:mayor-chained'), true);
  assert.equal(h.quest.getStage(h.player), 20, 'the stage waits for the player\'s reply');
  shown(h.line(N.ARHEIN, "I'll head over there right away."));
  assert.equal(h.quest.getStage(h.player), 25);

  h.quest.setStage(h.player, 30); // the audit passed (its own test below)
  const form2 = h.action(N.COUNCILLOR_CATHERINE, 'gAbCv_', { kind: 'message' });
  assert.deepEqual(form2.box, { items: [I.FORM_7R4_5H] });
  assert.equal(h.inventory.get(I.FORM_7R4_5H), 1);
  assert.equal(h.varbits.get(18289), 1);

  h.inventory.set(I.FORM_7R4_5H_2, 1);
  const stamped = h.action(N.COUNCILLOR_CATHERINE, 'Z8S0Nw', { kind: 'message' });
  assert.deepEqual(stamped.box, { items: [I.FORM_CR_4P] }, '3467 shows form cr-4p for the stamp');
  assert.equal(h.quest.getStage(h.player), 35);

  const duck = h.action(N.ARHEIN, 'P6m_pN', { kind: 'message' });
  assert.deepEqual(duck.box, { items: [I.CURRENT_DUCK] });
  assert.equal(h.quest.getStage(h.player), 40);
  assert.equal(h.inventory.get(I.CURRENT_DUCK), 1);

  assert.deepEqual(h.action(N.ARHEIN, 'ME41zW', { kind: 'message' }).box, { statement: true });
  h.action(N.ARHEIN, 'Qgq1vn');
  assert.equal(h.quest.getStage(h.player), 40, 'completion waits for the charted currents');

  h.attrs.set('current-affairs:currents-charted', true);
  h.action(N.ARHEIN, 'Qgq1vn');
  assert.equal(h.quest.getStage(h.player), 45);
  assert.ok(h.xp.some((entry) => entry.amount === 1400));
  assert.ok(h.xp.some((entry) => entry.amount === 1000));
  assert.equal(h.inventory.get(I.SAWMILL_COUPON_OAK_PLANK_), 25);
});

/** Walks a built audit conversation: answers each menu with `pick(question)`, returns the verdict action. */
function walkAudit(h, steps, pick) {
  const N = h.core.NpcIdentifiers;
  let verdict = null;
  for (const step of steps) {
    if (step.type === 'line') h.line(N.COUNCILLOR_CATHERINE, step.text).before?.();
    if (step.type === 'choice') {
      const answer = step.options[pick(step.options[0].steps[0].question)].steps[0];
      h.emit('npc-dialogue:action', { npcId: N.COUNCILLOR_CATHERINE, action: answer.action, step: answer });
    }
    if (step.type === 'action' && step.action === 'current-affairs:audit-finish') {
      verdict = { player: h.player, npcId: N.COUNCILLOR_CATHERINE, action: step.action, step };
      h.api.emitCustomEvent('npc-dialogue:action', verdict);
    }
  }
  return verdict;
}

test('Current Affairs audit is one conversation: per-answer correct bits, misses re-asked, stage 30 on passing', () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest', { Sailing: 22, Fishing: 10 });
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  h.quest.setStage(h.player, 25);
  h.attrs.set('current-affairs:mayor-chained', true);
  h.inventory.set(I.MAYOR_OF_CATHERBY, 1);
  // 3467's answers, 0-based: 1,1,3,1,1,3,1,2.
  h.attrs.set('current-affairs:form-answers', '00200201');
  const expected = [0, 0, 2, 0, 0, 2, 0, 1];

  h.hooks.namedNpcs.get('Councillor Catherine')['Talk-to']({ player: h.player, npcId: N.COUNCILLOR_CATHERINE });
  const steps = h.playedDialogues.at(-1);
  assert.equal(steps[0].text, 'Welcome to the Catherby Council Office. Your views are important to us. How can I help you today?');
  assert.ok(steps.some((step) => step.id === 'jRHmfO'), 'the mayor is shown first');
  assert.equal(steps.filter((step) => step.type === 'choice').length, 8);
  const lineBefore = steps[steps.findIndex((step) => step.type === 'choice') - 1];
  assert.equal(lineBefore.text, 'What is your main reason for making port at Catherby?', 'she reads each question out first');

  // Two wrong answers (q3 and q8).
  const wrongFirst = walkAudit(h, steps, (q) => (q === 2 || q === 7 ? (expected[q] + 1) % 3 : expected[q]));
  assert.equal(h.varbits.get(18288), 1, 'audit start at "Very good. In that case, let us begin."');
  assert.equal(h.varbits.get(18298), 1, 'q1 correct bit set as it is answered');
  assert.equal(h.varbits.get(18300), 0, 'q3 wrong');
  assert.equal(h.varbits.get(18305), 0, 'q8 wrong');
  assert.equal(h.quest.getStage(h.player), 25, 'wrong answers cannot finish the audit');
  assert.equal(wrongFirst.steps[0].text, "I'm afraid that one of your answers didn't match the original form. We will have to go through the incorrect questions again.");
  assert.equal(wrongFirst.steps.filter((step) => step.type === 'choice').length, 2, 'only the misses are re-asked');
  assert.equal(wrongFirst.steps.some((step) => step.id === 'ZlQdx9'), false);

  const passed = walkAudit(h, wrongFirst.steps, (q) => expected[q]);
  assert.equal(h.quest.getStage(h.player), 30);
  assert.ok(passed.steps.some((step) => step.id === 'gAbCv_'), 'her passed branch hands over form 7r4-5h');
  assert.deepEqual([...Array(8)].map((_, i) => h.varbits.get(18298 + i)), [1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual([...Array(8)].map((_, i) => h.varbits.get(18290 + i)), [1, 1, 3, 1, 1, 3, 1, 2]);
  assert.equal(h.attrs.get('current-affairs:form-answers'), '00200201', 'the completed form stays saved for relog');
});

test('Current Affairs login restores the completed form answers, correctness and dialogue flags', () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest', { Sailing: 22, Fishing: 10 });
  h.quest.setStage(h.player, 45);
  // Capture 3467's finishing answers, stored 0-based: 1,1,3,1,1,3,1,2.
  h.attrs.set('current-affairs:form-answers', '00200201');
  h.attrs.set('current-affairs:kit-bought', true);
  h.hooks.logins[0]({ player: h.player });
  assert.deepEqual([...Array(8)].map((_, i) => h.varbits.get(18290 + i)), [1, 1, 3, 1, 1, 3, 1, 2]);
  assert.deepEqual([...Array(8)].map((_, i) => h.varbits.get(18298 + i)), [1, 1, 1, 1, 1, 1, 1, 1]);
  // 3467 ends with varp 4956 = 16301: stage 45 and every flag 18283-18289 set.
  assert.deepEqual([...Array(7)].map((_, i) => h.varbits.get(18283 + i)), [1, 1, 1, 1, 1, 1, 1]);
});

test('Current Affairs login mid-quest sends only the flags already set, and catches up a walked-away stage', () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest', { Sailing: 22, Fishing: 10 });
  h.attrs.set('current-affairs:stage-v2', true); // a save already on the captured ladder
  h.quest.setStage(h.player, 10);
  h.attrs.set('current-affairs:form-handed-in', true);
  h.hooks.logins[0]({ player: h.player });
  assert.equal(h.quest.getStage(h.player), 15, 'the form was taken before the player walked off');
  assert.equal(h.varbits.get(18285), 1);
  assert.equal(h.varbits.get(18286), 0, 'Harry not spoken to yet');
  assert.equal(h.varbits.get(18288), 0);

  h.quest.setStage(h.player, 20);
  h.attrs.set('current-affairs:mayor-chained', true);
  h.hooks.logins[0]({ player: h.player });
  assert.equal(h.quest.getStage(h.player), 25, 'the mayor was chained before the player walked off');
  assert.equal(h.varbits.get(18288), 0, 'the audit has not begun');
  assert.equal(h.varbits.get(18289), 0);
});

test('Current Affairs first talk to Arhein introduces him and sets arhein_met (rsprox 3467)', () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest', { Sailing: 22, Fishing: 10 });
  const N = h.core.NpcIdentifiers;
  const talk = () => h.hooks.namedNpcs.get('Arhein')['Talk-to']({ player: h.player, npcId: N.ARHEIN });
  assert.notEqual(talk(), false);
  const steps = h.playedDialogues.at(-1);
  assert.deepEqual(steps.slice(0, 3).map((step) => step.npc ?? step.player), [
    'Hello there!', 'Hello! Who are you?',
    "The name's Arhein. I'm a local merchant. I have a variety of useful goods to sell here, and I also use my ship to deliver various items further afield.",
  ]);
  assert.equal(steps[3].type, 'choice', 'then the quest page\'s menu, without its "Hello again!"');
  assert.ok(steps[3].options.some((option) => option.text === "What's with the duck?"));

  h.line(N.ARHEIN, steps[2].npc).before?.();
  assert.equal(h.varbits.get(18283), 1);
  assert.equal(talk(), true);
  assert.equal(h.playedDialogues.at(-1)[0].npc ?? h.playedDialogues.at(-1)[0].text, 'Hello again!', 'met: the page\'s own opening');
});

test("Current Affairs: after the quest Arhein plays his own page, without the quest's menus", () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest', { Sailing: 22, Fishing: 10 });
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  h.quest.setStage(h.player, 45);
  h.inventory.set(I.CURRENT_DUCK, 1);
  h.inventory.set(I.MAYOR_OF_CATHERBY, 1);
  assert.equal(h.hooks.namedNpcs.get('Arhein')['Talk-to']({ player: h.player, npcId: N.ARHEIN }), true);
  const steps = h.playedDialogues.at(-1);
  assert.equal(steps[0].npc, 'Hello again!');
  assert.deepEqual(steps[1].options.map((option) => option.text), [
    'What do you have for sale?', "I'm sorry, but I've lost the mayor.", 'Where abouts do you make deliveries to?', "I'd best be off.",
  ], 'neither the duck option nor "Where can I find the Council Office?"');

  const lost = () => h.hooks.conditions.map((fn) => fn({ player: h.player, npcId: N.ARHEIN, stepId: 'xUxvjw' })).find((v) => v != null);
  assert.equal(lost(), false, 'the mayor held: the option stays hidden');
  h.inventory.set(I.MAYOR_OF_CATHERBY, 0);
  assert.equal(lost(), true);
  let bankedMayors = 1;
  h.player.getBanks = () => [{ getAmount: (id) => (id === I.MAYOR_OF_CATHERBY ? bankedMayors : 0) }];
  assert.equal(lost(), false, 'a banked mayor is not lost');
  bankedMayors = 0;
  assert.equal(lost(), true);
  const given = h.action(N.ARHEIN, 'QgVqry', { kind: 'message' });
  assert.deepEqual(given.box, { items: [I.MAYOR_OF_CATHERBY] });
  assert.equal(h.inventory.get(I.MAYOR_OF_CATHERBY), 1);
  assert.equal(h.line(N.ARHEIN, 'I believe that puts us at mayor [# of replaced mayors + 27] now. Long live the mayor.').text,
    'I believe that puts us at mayor 28 now. Long live the mayor.');

  // Without the duck, Quest Helper's replacement branch from the quest page.
  h.inventory.set(I.CURRENT_DUCK, 0);
  assert.equal(h.hooks.namedNpcs.get('Arhein')['Talk-to']({ player: h.player, npcId: N.ARHEIN }), true);
  assert.equal(h.transcripts.at(-1).variant, 'going-with-the-flow-talking-to-arhein-without-the-duck');
});

test('Current Affairs boxes, the charcoal refusal, the catch and the consult follow rsprox 3467', () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest', { Sailing: 22, Fishing: 10 });
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  h.quest.setStage(h.player, 10);
  h.inventory.set(I.FORM_CR_4P, 1);
  h.hooks.itemActions.get('Form cr-4p')['Fill-in']({ player: h.player });
  assert.deepEqual(h.itemBoxes.at(-1), { itemId: I.FORM_CR_4P, text: "You'll need some charcoal to fill in the form with." });
  assert.equal(h.messages.length, 0);

  // Each answer is published as it is chosen.
  h.inventory.set(I.CHARCOAL, 1);
  h.hooks.itemActions.get('Form cr-4p')['Fill-in']({ player: h.player });
  h.option(N.COUNCILLOR_CATHERINE, 'Trade.');
  assert.equal(h.varbits.get(18290), 2);

  // A filled form goes straight to being taken: no "looks over" box, no second "Yes, I have it here."
  h.attrs.set('current-affairs:form-answers', '00200201');
  const lookedOver = h.action(N.COUNCILLOR_CATHERINE, 'Gsxlse', { kind: 'message' });
  assert.equal(lookedOver.handled, true);
  assert.equal(lookedOver.box, undefined);
  assert.equal(h.line(N.COUNCILLOR_CATHERINE, 'Yes, I have it here.').skip, true);
  assert.notEqual(h.line(N.COUNCILLOR_CATHERINE, 'Yes, I have it here.').skip, true, 'only the repeat is dropped');

  h.quest.setStage(h.player, 20);
  h.inventory.set(I.TINY_NET, 1);
  h.inventory.set(I.MAYORAL_FISHBOWL, 1);
  h.hooks.genericObjects[0]({ player: h.player, objectId: h.core.ObjectIdentifiers.AQUARIUM, clickType: 1 });
  assert.equal(h.inventory.get(I.MAYOR_OF_CATHERBY), 1);
  assert.equal(h.inventory.get(I.MAYORAL_FISHBOWL), 0);
  assert.equal(h.player.animation.getId(), 827);
  assert.ok(h.xp.some((entry) => entry.skill === h.core.Skill.FISHING && entry.amount === 1), '1 Fishing XP for the catch');
  assert.equal(h.transcripts.at(-1).variant, 'long-live-the-mayor-catching-the-mayor');
  assert.deepEqual(h.action(N.HARRY, '4Mni36', { kind: 'message' }).box, { items: [I.MAYOR_OF_CATHERBY] });

  h.hooks.itemActions.get('Mayor of Catherby').Consult({ player: h.player });
  assert.equal(h.player.animation.getId(), 13081);
  assert.deepEqual(h.action(N.MAYOR_OF_CATHERBY, 'EPiJLX', { kind: 'message' }).box, { items: [I.MAYOR_OF_CATHERBY] });

  h.quest.setStage(h.player, 30);
  h.inventory.set(I.FORM_7R4_5H, 1);
  h.hooks.itemOnItem.find((entry) => entry.first === 'Form 7r4-5h').fn({ player: h.player,
    usedItemId: I.FORM_7R4_5H, usedWithItemId: I.MAYOR_OF_CATHERBY });
  assert.equal(h.inventory.get(I.FORM_7R4_5H_2), 1);
  assert.equal(h.transcripts.at(-1).variant, 'long-live-the-mayor-having-the-mayor-sign-form-7r4-5h');
  assert.deepEqual(h.action(N.MAYOR_OF_CATHERBY, '6m_HE-', { kind: 'message' }).box,
    { items: [I.FORM_7R4_5H_2, I.MAYOR_OF_CATHERBY] });
});

test("Current Affairs: Arhein's mayor boxes stay item boxes beside Merlin's Crystal", () => {
  // Arhein is on Merlin's Crystal's page too; its message handler made every Arhein box a statement.
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest', { Sailing: 22, Fishing: 10 },
    ['../plugins/quests/quests/MerlinsCrystal.Quest']);
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  const pages = [{ page: "Merlin's Crystal" }, { page: 'Current Affairs' }];
  h.inventory.set(I.MAYOR_OF_CATHERBY, 1);
  for (const stepId of ['-eMfrk', 'N4WcCZ']) {
    const event = h.action(N.ARHEIN, stepId, { kind: 'message', step: { type: 'message', id: stepId },
      text: 'You show Arhein the mayor.', pages, playing: { page: 'Current Affairs' } });
    assert.deepEqual(event.box, { items: [I.MAYOR_OF_CATHERBY] }, stepId);
  }
  // Other quests' message steps with Merlin's Crystal NPCs keep its statement box (King's Ransom knights).
  const knight = h.action(3521, 'UWmusj', { kind: 'message', step: { type: 'message', id: 'UWmusj' },
    text: 'The knight empties his pockets and hands you everything that might be useful.',
    pages: [{ page: "Merlin's Crystal" }, { page: "King's Ransom" }], playing: { page: "King's Ransom" } });
  assert.deepEqual(knight.box, { statement: true });
});

// ---------------------------------------------------------------------------
// Prying Times
// ---------------------------------------------------------------------------

test('Prying Times writes the real port task and only advances when the crate is delivered', () => {
  const h = makeHarness('../plugins/quests/quests/PryingTimes.Quest', { Sailing: 12, Smithing: 30 });
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  h.hooks.custom.set('quest:is-complete', [(event) => {
    if (event.key === 'pandemonium' || event.key === 'the_knights_sword') event.complete = true;
  }]);
  h.inventory.set(I.CAPTAINS_LOG, 1);
  for (const login of h.hooks.logins) login({ player: h.player });
  const steve = h.spawned.find((npc) => npc.getId() === 14967);
  assert.ok(steve, 'Steve spawns as the cache base 14967');
  assert.equal(h.spawned.some((npc) => npc.getId() === 14968), false, 'no resolved duplicate spawn');
  assert.equal(CacheDefinitions.getNpc(14967).transformVarbit, 18314);
  assert.equal(CacheDefinitions.resolveNpc(14967, { getVarbit: () => 0, getVarp: () => 0 }).id, 14968);
  assert.equal(CacheDefinitions.resolveNpc(14967, { getVarbit: () => 19, getVarp: () => 0 }).id, 14969);
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: N.SQUAWKING_STEVE_BEANIE }), 'starting-off');

  // rsprox 3455 tick 512 (normal world): Steve's log line sits beside the captain's log (31986),
  // and the task is written with it; the later "You have accepted..." step only marks itself handled.
  assert.deepEqual(h.action(N.SQUAWKING_STEVE_BEANIE, 'tTzJQN', { kind: 'message' }).box, { items: [I.CAPTAINS_LOG_2] });
  assert.equal(h.quest.getStage(h.player), 5);
  assert.deepEqual(h.action(N.SQUAWKING_STEVE_BEANIE, '6GZSFd', { kind: 'message' }).box, { items: [I.CAPTAINS_LOG_2] });
  assert.equal(h.action(N.SQUAWKING_STEVE_BEANIE, 'nbTB-L', { kind: 'message' }).handled, true);
  const slots = h.attrs.get('port-tasks:slots');
  assert.ok(Array.isArray(slots) && slots.some((slot) => slot?.id === 600), 'task 600 is on the board');

  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: N.SQUAWKING_STEVE_BEANIE }),
    'starting-off-subsequent-dialogue-with-squawking-steve-beanie');

  // The ledger clears the row only after a real take/deposit cycle, which also
  // increments the completed-task counter.
  h.attrs.set('port-tasks:slots', [null, null, null, null, null]);
  h.attrs.set('port-tasks:completed', { total: 1 });
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: N.SQUAWKING_STEVE_BEANIE }),
    'retrieving-and-depositing-the-pirate-looty-talking-to-squawking-steve-beanie');
  assert.equal(h.quest.getStage(h.player), 10);

  h.option(N.SQUAWKING_STEVE_BEANIE, 'I delivered that cargo for you.');
  assert.equal(h.quest.getStage(h.player), 15);
});

test('Prying Times crowbar, key and crate need the real materials and stages', () => {
  const h = makeHarness('../plugins/quests/quests/PryingTimes.Quest', { Sailing: 12, Smithing: 30 });
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  h.quest.setStage(h.player, 15);

  h.action(N.THURGO, 'e2Ow6O');
  assert.equal((h.inventory.get(I.CROWBAR) ?? 0), 0, 'no bar, pie or hammer means no crowbar');
  assert.equal(h.quest.getStage(h.player), 15);

  h.inventory.set(I.HAMMER, 1); h.inventory.set(I.STEEL_BAR, 1); h.inventory.set(I.REDBERRY_PIE, 1);
  h.action(N.THURGO, 'e2Ow6O');
  assert.equal(h.inventory.get(I.CROWBAR), 1);
  assert.equal(h.inventory.get(I.STEEL_BAR), 0);
  assert.equal(h.inventory.get(I.REDBERRY_PIE), 0);
  assert.equal(h.quest.getStage(h.player), 20);

  h.option(N.SQUAWKING_STEVE_BEANIE, "I made that 'special key' you needed.");
  assert.equal(h.quest.getStage(h.player), 25);

  const openCrate = (event) => h.hooks.genericObjects[0]({ player: h.player, ...event });
  openCrate({ objectId: 59283 });
  assert.equal(h.quest.getStage(h.player), 25, 'the final crate is not ready before the drink test');

  h.action(N.DRINK_TROLL, 'Gyue8X');
  assert.equal(h.inventory.get(I.BOTTLE_OF_FISH_BLADDER_STOUT), 1);
  h.action(N.DRINK_TROLL, 'jR3WLF');
  assert.equal(h.inventory.get(I.BOTTLE_OF_FISH_BLADDER_STOUT), 0);
  assert.equal(h.attrs.get('prying-times:drank-stout'), true);

  h.option(N.SQUAWKING_STEVE_BEANIE, 'About that crate...');
  assert.equal(h.attrs.get('prying-times:told-steve'), true);
  assert.equal(h.quest.getStage(h.player), 30);

  openCrate({ objectId: 59283 });
  h.action(N.SQUAWKING_STEVE_BEANIE, 'rP9tMj');
  assert.equal(h.quest.getStage(h.player), 35);
  assert.ok(h.xp.some((entry) => entry.amount === 1000));
  assert.ok(h.xp.some((entry) => entry.amount === 800));
});

// rsprox 3455: the grog crate is sea charting's drink crate (59283 "Pry-open") at (3013,2998).
const pryGrogCrate = (h, extra = {}) => {
  const event = { player: h.player, objectId: 59283, clickType: 1, option: 'Pry-open', location: { x: 3013, y: 2998, z: 0 }, handled: false, ...extra };
  for (const fn of h.hooks.beforeObject) fn(event);
  return event;
};

test('Prying Times does not give a second stout after the player has sampled it', () => {
  const h = makeHarness('../plugins/quests/quests/PryingTimes.Quest');
  h.quest.setStage(h.player, 25);
  h.attrs.set('prying-times:drank-stout', true);
  h.varbits.set(19136, 1);
  h.sailing.activeBoatSlot = 0;
  h.sailing.boats = [{
    slot: 0,
    location: { kind: 'at_sea', fineX: 3013 * 128, fineY: 2998 * 128 },
  }];

  pryGrogCrate(h);

  const line = "The crate contains a bottle of fish bladder stout, but you don't take it as you've already sampled it before.";
  assert.ok(h.boxes.includes(line));
  const itemBoxLine = "The crate contains a bottle of fish bladder stout, but<br>you don't take it as you've already sampled it before.";
  assert.ok(h.itemBoxes.some(({ itemId, text }) => itemId === h.core.ItemIdentifiers.BOTTLE_OF_FISH_BLADDER_STOUT && text === itemBoxLine),
    'the sampled response appears beside the stout item with the captured line break');
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.BOTTLE_OF_FISH_BLADDER_STOUT) ?? 0, 0);
  assert.equal(h.transcripts.length, 0, 'the sampled-crate response does not replay the item handout');
});

test('Prying Times drink troll uses the real boat deck, retries spawn failure and detaches', () => {
  const h = makeHarness('../plugins/quests/quests/PryingTimes.Quest', { Sailing: 12, Smithing: 30 });
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  for (const [key, value] of [
    ['prying-times:delivery-assigned', false],
    ['prying-times:delivery-baseline', 0],
    ['prying-times:stage-v2', false],
  ]) {
    assert.ok(h.persisted.some(([stored, fallback]) => stored === key && fallback === value),
      `${key} persists its ${JSON.stringify(value)} default`);
  }
  h.quest.setStage(h.player, 25);
  h.attrs.set('prying-times:drank-stout', true);

  const boat = {
    entityIndex: 7, sceneBaseX: 9000, sceneBaseY: 9000, deckBaseX: 9100, deckBaseY: 9100,
    containsDeckTile: () => true,
  };
  const deck = new BoatDeckArea(boat, { walkableDeck: [], locs: [] });
  boat.deck = deck;
  h.player.boat = boat;

  const spawn = h.api.spawnNpc;
  let failOnce = true;
  h.api.spawnNpc = (definition) => {
    if (failOnce) { failOnce = false; return null; }
    return spawn(definition);
  };
  h.action(N.DRINK_TROLL, '0OeEX0');
  assert.equal(h.spawned.filter((npc) => npc.getId() === N.DRINK_TROLL).length, 0,
    'a failed spawn does not create an outside-deck troll');
  h.tick(1);
  const troll = h.spawned.find((npc) => npc.getId() === N.DRINK_TROLL);
  assert.ok(troll, 'the stout leg retries the troll spawn');
  assert.equal(troll.getOwner(), h.player);
  assert.equal(troll.getArea(), deck, 'the troll is a real BoatDeckArea member');
  assert.ok(deck.entities.includes(troll));

  h.hooks.deaths[0]({ npc: troll, npcId: N.DRINK_TROLL });
  assert.ok(!deck.entities.includes(troll), 'death detaches the troll from the deck');
  assert.equal(troll.getArea(), null);

  h.action(N.DRINK_TROLL, '0OeEX0');
  const second = h.spawned.filter((npc) => npc.getId() === N.DRINK_TROLL).at(-1);
  assert.ok(second && second !== troll, 'the leg can spawn a fresh troll after death');
  assert.equal(second.getArea(), deck);

  h.emit('sailing:left', { boat, reason: 'disembark' });
  assert.ok(!deck.entities.includes(second), 'disembarking detaches the drink troll');
  assert.ok(h.removed.includes(second), 'disembarking removes the drink troll');

  h.action(N.DRINK_TROLL, '0OeEX0');
  const third = h.spawned.filter((npc) => npc.getId() === N.DRINK_TROLL).at(-1);
  assert.ok(third && third !== second, 'the drink troll can be spawned again after disembarking');
  h.hooks.logouts[0]({ player: h.player });
  assert.ok(!deck.entities.includes(third), 'logout detaches the troll');
  assert.ok(h.removed.includes(third), 'logout removes the NPC');

  h.hooks.logins[0]({ player: h.player });
  const resumed = h.spawned.filter((npc) => npc.getId() === N.DRINK_TROLL).at(-1);
  assert.ok(resumed && resumed !== third, 'login resumes the troll on the deck');
  assert.equal(resumed.getArea(), deck);
});

test('Prying Times login resends the completion reward mirror without repeating rewards', () => {
  const complete = makeHarness('../plugins/quests/quests/PryingTimes.Quest', { Sailing: 12, Smithing: 30 });
  const I = complete.core.ItemIdentifiers;
  complete.quest.setStage(complete.player, 35);
  complete.varbits.set(18320, 0);
  complete.inventory.set(I.SAWMILL_COUPON_OAK_PLANK_, 25);
  const xpBefore = complete.xp.length;
  complete.hooks.logins[0]({ player: complete.player });
  assert.equal(complete.varbits.get(18320), 1, 'completed save restores the reward mirror');
  assert.equal(complete.xp.length, xpBefore, 'login does not repeat XP');
  assert.equal(complete.inventory.get(I.SAWMILL_COUPON_OAK_PLANK_), 25, 'login does not repeat coupons');
  const O = complete.core.ObjectIdentifiers;
  const steveCrateLocation = { x: 3048, y: 2965 };
  assert.equal(complete.worldObjects.some((object) => object.getId() === 58403), false,
    'login leaves the cache-placed per-player crate multiloc in place');
  assert.equal(complete.worldObjects.some((object) => object.getId() === O.CRATE_OF_CROWBARS), false,
    'the world object is not globally replaced with the reward crate');
  complete.hooks.genericObjects[0]({
    player: complete.player, objectId: 58403, definition: { id: O.CRATE_OF_CROWBARS }, location: steveCrateLocation,
  });
  assert.equal(complete.inventory.get(I.CROWBAR), 1, 'a completed player can take a crowbar from the shared crate');

  const incomplete = makeHarness('../plugins/quests/quests/PryingTimes.Quest', { Sailing: 12, Smithing: 30 });
  incomplete.quest.setStage(incomplete.player, 25);
  incomplete.varbits.set(18320, 1);
  incomplete.hooks.logins[0]({ player: incomplete.player });
  assert.equal(incomplete.varbits.get(18320), 0, 'incomplete save clears a stale reward mirror');
  assert.equal(incomplete.worldObjects.some((object) => object.getId() === 58403), false,
    'an incomplete save leaves the cache-placed per-player crate multiloc in place');
  incomplete.hooks.genericObjects[0]({
    player: incomplete.player, objectId: 58403, definition: { id: O.SEALED_CRATE }, location: steveCrateLocation,
  });
  assert.equal(incomplete.inventory.get(I.CROWBAR) ?? 0, 0, 'the globally open crate does not unlock for an incomplete player');
  assert.equal(incomplete.transcripts.at(-1)?.variant,
    'making-a-key-attempting-to-open-the-crate-before-talking-with-steve',
    'a stage-25 player still gets the not-ready crate dialogue');
});

function pathExists(RegionManager, start, goal, radius = 48) {
  const seen = new Set([`${start[0]},${start[1]}`]);
  const queue = [start];
  for (let i = 0; i < queue.length && queue.length < 20000; i++) {
    const [x, y] = queue[i];
    if (x === goal[0] && y === goal[1]) return true;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (seen.has(key) || Math.abs(nx - start[0]) > radius || Math.abs(ny - start[1]) > radius) continue;
      if (!RegionManager.canMove(x, y, nx, ny, 0, 1, 1, null)) continue;
      seen.add(key); queue.push([nx, ny]);
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Troubled Tortugans (rsprox 235/3456)
// ---------------------------------------------------------------------------

const TT = '../plugins/quests/quests/TroubledTortugans.Quest';
const at = (h, x, y, z = 0) => ({ getLocation: () => new h.core.Location(x, y, z) });
const varbit = (h, id) => h.varbits.get(id);
const stageOf = (h) => h.quest.getStage(h.player);

/** The monument and the four finds, in the captured order. */
const TRAIL_FINDS = [
  ['Plant', 58455, 3128, 2423], ['Rockslide', 58467, 3127, 2447],
  ['Plant', 58461, 3137, 2468], ['Plant', 58461, 3151, 2474],
];

function inspect(h, name, objectId, x, y) {
  h.hooks.namedObjects.get(name).Inspect({ player: h.player, objectId, object: at(h, x, y) });
  h.tick(2);
}

test('Troubled Tortugans changes stages on the captured lines, repairs and tracking spots', () => {
  const h = makeHarness(TT);
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  const island = N.INJURED_TORTUGAN;
  h.varbits.set(4608, 1); // capture 3456 is transparent-chat beside its 0ab0ff link
  h.emit('npc-dialogue:hook', { npcId: island, hook: 'quest:troubled-tortugans:start' });
  assert.equal(stageOf(h), 2);
  assert.ok(h.messages.includes("You've started a new quest: <col=0ab0ff>Troubled Tortugans</col>"));
  h.line(island, "Right, you take it easy. I'll get your bandages sorted as quick as possible.");
  assert.equal(stageOf(h), 4);

  h.inventory.set(I.SEAWEED, 1); h.inventory.set(I.PALM_LEAF, 1);
  assert.equal(h.hooks.itemOnItem.find((entry) => entry.first === 'Seaweed').fn({ player: h.player }), true);
  assert.equal(h.inventory.get(I.MAKESHIFT_BANDAGES), 1);
  for (const fn of h.hooks.itemOnNpc) fn({ player: h.player, npcId: island, itemId: I.MAKESHIFT_BANDAGES });
  assert.equal(stageOf(h), 4, 'the bandages are used when the player line has been continued');
  const used = h.action(island, 'MmWC3M');
  assert.equal(stageOf(h), 6);
  assert.equal(h.inventory.get(I.MAKESHIFT_BANDAGES), 0);
  assert.deepEqual(used.box, { items: [I.MAKESHIFT_BANDAGES] });
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: island, npc: { getId: () => 14986 } }),
    'part-1-talking-to-injured-tortugan-with-the-makeshift-bandages', 'a closed chat can be started again');
  h.line(island, "Don't mention it. I'm [player name]. Pleased to meet you, Floopa.");
  assert.equal(stageOf(h), 7);
  h.line(N.FLOOPA, "The Great Conch, to the south east. I guess I'll join you on your boat.");
  assert.equal(stageOf(h), 8);

  h.emit('sailing:boarded', {});
  assert.equal(stageOf(h), 10);
  assert.ok(h.spawned.some((npc) => npc.getId() === 14987), 'Floopa rides on the deck');
  h.player.moveTo(new h.core.Location(3185, 2371, 0));
  h.emit('sailing:left', { reason: 'disembark' });
  assert.equal(stageOf(h), 12);
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: 14993, npc: { getId: () => 14988 } }),
    'part-1-arrival-at-the-great-conch', 'the docks Floopa opens the arrival talk');

  const home = h.action(14998, 'bRB9K_');
  assert.equal(home.box.statement, true);
  assert.equal(stageOf(h), 12, 'Floopa leaves behind the fade');
  h.tick(4);
  assert.equal(stageOf(h), 13);
  h.line(14998, 'Very well. I will see that it is done. Now, if you would like');
  assert.equal(stageOf(h), 14);
  assert.equal(varbit(h, 18337), 1, 'Floopa is in the house, injured');
  h.line(N.ELDER_RALEY, 'Oh look, a human! Is this the one you mentioned, Floopa?');
  assert.equal(stageOf(h), 14);
  h.line(N.ELDER_RALEY, "I wouldn't say no to a bit of extra help, though Floopa is right.");
  assert.equal(stageOf(h), 16);
  const list = h.action(N.ELDER_RALEY, '8dFZ4e');
  assert.equal(stageOf(h), 18);
  assert.deepEqual(list.box, { items: [I.LIST_OF_REPAIRS] });
  for (const id of [18327, 18328, 18329, 18330, 18331, 18332]) assert.equal(varbit(h, id), 1);

  const repairs = [
    ['Broken fish stall', 58420, 18327], ['Damaged wall', 58424, 18328], ['Damaged wall', 58425, 18329],
    ['Broken crate', 58422, 18330], ['Broken crafting stall', 58421, 18331], ['Broken coconut crate', 58423, 18332],
  ];
  const repairAll = () => {
    for (const [name, objectId] of repairs) {
      h.hooks.namedObjects.get(name).Repair({ player: h.player, objectId });
      h.tick(1);
    }
  };
  repairAll();
  assert.equal(stageOf(h), 18, 'nothing is repaired without the tools and materials');
  assert.ok(h.boxes.some((text) => text === "You don't have all the items needed to repair the wall. "
    + 'You need two tortugan scutes and two sets of jatoba logs. You will also need a saw and a hammer.'));
  h.inventory.set(I.HAMMER, 1); h.inventory.set(I.SAW, 1);
  h.inventory.set(I.JATOBA_LOGS, 10); h.inventory.set(I.TORTUGAN_SCUTE, 6); h.inventory.set(I.SEA_SHELL, 6);
  repairAll();
  assert.equal(stageOf(h), 20);
  for (const [, , id] of repairs) assert.equal(varbit(h, id), 2);
  assert.equal(varbit(h, 18337), 2, 'Floopa recovers when the repairs are done');
  for (const item of [I.JATOBA_LOGS, I.TORTUGAN_SCUTE, I.SEA_SHELL]) assert.equal(h.inventory.get(item), 0);
  assert.equal(h.xp.filter((entry) => entry.amount === 80).length, 6);

  h.line(N.ELDER_RALEY, "Will do. I'm sure I'll have it dealt with in no time!");
  assert.equal(stageOf(h), 22);
  inspect(h, 'Monument', 58445, 3167, 2410);
  assert.equal(stageOf(h), 24);
  assert.equal(varbit(h, 18322), 1);
  assert.equal(h.hooks.namedObjects.get('Plant').Inspect({ player: h.player, objectId: 1, object: at(h, 3131, 2444) }), false,
    'another plant of the same name is left alone');
  inspect(h, 'Plant', 58455, 3131, 2444);
  assert.equal(h.messages.at(-1), 'Nothing seems out of place here.', 'a plant off the trail');
  inspect(h, 'Rockslide', 58467, 3127, 2447);
  assert.equal(h.messages.at(-1), 'Nothing seems out of place here.', 'the trail is followed in order');
  TRAIL_FINDS.forEach(([name, objectId, x, y], index) => {
    inspect(h, name, objectId, x, y);
    assert.equal(varbit(h, 18323 + index), 1, `find ${index + 2}`);
    assert.equal(h.messages.at(-1), name === 'Rockslide'
      ? 'The ground around the rocks has been disturbed recently. Something came this way.'
      : 'The plant has been disturbed recently. Something came this way.');
  });
  assert.equal(stageOf(h), 26);
  for (const logout of h.hooks.logouts) logout({ player: h.player });
  for (const login of h.hooks.logins) login({ player: h.player });
  for (const id of [18322, 18323, 18324, 18325, 18326]) assert.equal(varbit(h, id), 1);
});

test('Troubled Tortugans clears the lair, fights the Gryphon in it and leaves by its own exit', () => {
  const h = makeHarness(TT);
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  h.quest.setStage(h.player, 26);
  h.attrs.set('troubled-tortugans:trail', 5);
  h.inventory.set(I.BRONZE_AXE, 1);
  h.player.moveTo(new h.core.Location(3175, 2478, 0));
  const entrance = h.hooks.namedObjects.get('Cave entrance');
  entrance.Unblock({ player: h.player, objectId: 58439 });
  assert.equal(stageOf(h), 26, 'chopping takes four ticks');
  h.tick(4);
  assert.equal(stageOf(h), 28);
  assert.ok(h.boxes.includes('You use your axe to clear a path through the branches that were blocking up the entrance.'));

  assert.equal(entrance.Enter({ player: h.player, objectId: 58439 }), true);
  assert.equal(h.prompts.at(-1).title, 'Enter the cave?');
  h.prompts.at(-1).yes();
  h.tick(2);
  assert.equal(stageOf(h), 30);
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY()], [3168, 8874]);
  const gryphon = h.spawned.find((npc) => npc.getId() === N.GRYPHON_3);
  assert.deepEqual([gryphon.getLocation().getX(), gryphon.getLocation().getY()], [3178, 8873]);
  h.tick(2);

  const claim = { npcId: N.GRYPHON_3, handled: false };
  h.api.emitCustomEvent('npc-drops:claim', claim);
  assert.equal(claim.handled, true, 'the quest gryphon drops nothing');
  h.hooks.deaths[0]({ killer: h.player, npc: gryphon, npcId: N.GRYPHON_3 });
  assert.equal(stageOf(h), 32);
  h.hooks.namedObjects.get('Cave exit')['Quick-exit']({ player: h.player, objectId: 58443 });
  h.tick(2);
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY()], [3175, 2478]);
  h.line(N.ELDER_RALEY, 'I will meet you there, human.');
  assert.equal(stageOf(h), 34);
});

/** A boat moored at the Pearl, and the pieces the cutscene needs that need a real world. */
function pearlHarness(t, stage) {
  const h = makeHarness(TT);
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  t.mock.method(StaticShips, 'spawn', () => null);
  t.mock.method(h.core.Sailing, 'instanceAboard', () => ({}));
  t.mock.method(h.core.Sailing, 'boatNearDock', () => true);
  t.mock.method(h.core.Sailing, 'disembark', () => null);
  const fight = { ticks: 0, stopped: false, tick() { this.ticks++; }, stop() { this.stopped = true; } };
  const requests = [];
  h.hooks.custom.set('shellbane-gryphon:quest-fight', [(request) => { requests.push(request); request.fight = fight; }]);
  h.quest.setStage(h.player, stage);
  h.player.moveTo(new h.core.Location(10116, 9604, 0));
  const mooring = () => {
    const event = { player: h.player, option: 'disembark', object: at(h, 3354, 2216) }; // lower-cased by the packet
    for (const fn of h.hooks.beforeObject) fn(event);
    return event.handled === true;
  };
  const gryphon = () => h.spawned.filter((npc) => npc.getId() === 15010).at(-1);
  return { h, fight, requests, mooring, gryphon };
}

test('Troubled Tortugans: the Pearl mooring plays the captured cutscene, then the fight on the island', (t) => {
  const { h, fight, requests, mooring, gryphon } = pearlHarness(t, 34);
  h.emit('sailing:boarded', {});
  h.tick(20);
  assert.equal(stageOf(h), 34, 'sailing near the Pearl starts nothing');
  assert.equal(mooring(), true);
  h.tick(2);
  assert.equal(stageOf(h), 36);
  assert.equal(h.player.getMovementQueue().blocked, true);
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY()], [3354, 2214]);

  const moves = (x, y) => h.packets.filter((packet) => packet[0] === 'moveTo' && packet[1] === x && packet[2] === y);
  h.tick(1);
  assert.equal(moves(3336, 2207).length, 1);
  assert.equal(h.packets.filter((packet) => packet[0] === 'shake').length, 5);
  assert.ok(h.spawned.some((npc) => npc.getId() === 14999));
  h.tick(6);
  assert.equal(moves(3369, 2225)[0][4].cycles, 300);
  h.tick(10);
  assert.equal(moves(3372, 2223)[0][3], 1536);
  h.tick(5);
  assert.equal(moves(3377, 2228)[0][4].cycles, 150);
  h.tick(7);
  assert.equal(stageOf(h), 38, 'the cutscene ends on the fight stage');
  h.tick(2);
  assert.equal(h.player.getMovementQueue().blocked, false);
  assert.ok(h.packets.some((packet) => packet[0] === 'reset'));
  assert.equal(requests.length, 1, 'the Shellbane specials are asked for');
  assert.equal(requests[0].npc, gryphon());
  assert.deepEqual([gryphon().getLocation().getX(), gryphon().getLocation().getY()], [3353, 2207]);
});

test('Troubled Tortugans: the Shellbane kill, the elders, and the hand-in complete once', (t) => {
  const { h, fight, mooring, gryphon } = pearlHarness(t, 38);
  assert.equal(mooring(), true, 'a return to a fight left unfinished skips the cutscene');
  h.tick(2);
  assert.equal(stageOf(h), 38);
  const boss = gryphon();
  assert.ok(boss);
  h.hooks.deaths[0]({ killer: h.player, npc: boss, npcId: 15010 });
  assert.equal(stageOf(h), 40);
  assert.equal(fight.stopped, true);
  const korel = h.spawned.find((npc) => npc.getId() === 14999);
  assert.equal(korel.said, 'Excellent work! The beast is well and truly dead!');
  assert.equal(korel.transformedId, 15000);
  const variantFor = (npcId) => h.hooks.variants[0]({ player: h.player, npcId });
  assert.equal(variantFor(15000), 'part-3-talking-to-elder-korel');
  assert.equal(variantFor(15005), 'part-3-talking-to-elder-hubber');
  assert.equal(variantFor(15008), 'part-3-talking-to-elder-root');
  h.line(15000, 'Alright. I\'ll head back right away.');
  assert.equal(stageOf(h), 42);

  const N = h.core.NpcIdentifiers;
  h.attrs.set('troubled-tortugans:trail', 5);
  h.varbits.set(4608, 1);
  h.line(N.ELDER_RALEY, 'No, no, no! Thank you, Blurite Rock! We will talk again soon.');
  assert.equal(stageOf(h), 44);
  assert.ok(h.messages.includes("Congratulations, you've completed a quest: <col=0ab0ff>Troubled Tortugans</col>"));
  assert.equal(h.quest.completionJingleId, 152);
  assert.equal(h.quest.scrollItemId, h.core.ItemIdentifiers.SEA_SHELL);
  for (const id of [18322, 18323, 18324, 18325, 18326]) assert.equal(varbit(h, id), 0);
  assert.equal(varbit(h, 18337), 2, 'Floopa is still there as the scroll shows');
  assert.equal(h.xp.filter((entry) => entry.amount === 10000).length, 1);
  assert.equal(h.xp.filter((entry) => entry.amount === 8000).length, 1);
  const before = h.xp.length;
  for (const logout of h.hooks.logouts) logout({ player: h.player });
  for (const login of h.hooks.logins) login({ player: h.player });
  assert.equal(stageOf(h), 44);
  assert.equal(h.xp.length, before);
  assert.equal(varbit(h, 18337), 0, 'and gone after a relog (capture 4152)');
});

test('Troubled Tortugans restores the elders after the kill and moves older Pearl saves on', () => {
  const h = makeHarness(TT);
  h.quest.setStage(h.player, 38);
  h.player.setAttribute('troubled-tortugans:stage-v2', true);
  h.player.moveTo(new h.core.Location(3354, 2215, 0));
  for (const login of h.hooks.logins) login({ player: h.player });
  assert.equal(stageOf(h), 40, 'the old "Shellbane dead" value is now 40');
  assert.ok(h.spawned.some((npc) => npc.getId() === 15000), 'Korel waits to be heard');
});

test('Troubled Tortugans: the free shield is offered once, then given, then Blunn trades', () => {
  const h = makeHarness(TT);
  const I = h.core.ItemIdentifiers, blunn = h.core.NpcIdentifiers.ELDER_BLUNN;
  h.quest.setStage(h.player, 34);
  const variant = () => h.hooks.variants[0]({ player: h.player, npcId: blunn });
  assert.equal(variant(), 'part-3-talking-to-elder-blunn');
  h.line(blunn, "Do not lose it, human, for I won't be able to give you another for free.");
  assert.equal(varbit(h, 18333), 1);
  assert.equal(variant(), 'part-3-talking-to-elder-blunn-talking-to-elder-blunn-after-failing-to-take-the-shield');
  const given = h.action(blunn, 'D0cMlA');
  assert.deepEqual(given.box, { items: [I.TORTUGAN_SHIELD] });
  assert.equal(h.inventory.get(I.TORTUGAN_SHIELD), 1);
  assert.equal(varbit(h, 18333), 2, 'the cache shows Blunn\'s Trade form at 2');
  assert.equal(variant(), null);
});

test('Troubled Tortugans Floopa follows the boat and names the way to the Conch', () => {
  const h = makeHarness(TT);
  h.quest.setStage(h.player, 8);
  h.emit('sailing:boarded', {});
  assert.equal(stageOf(h), 10);
  h.sailing.activeBoatSlot = 0;
  h.sailing.boats = [{ slot: 0, location: { kind: 'at_sea', fineX: 2985 * 128, fineY: 2571 * 128 } }];
  h.varbits.set(19136, 1);
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: 14987 }).variant,
    'part-1-talking-to-injured-tortugan-with-the-makeshift-bandages-talking-to-floopa-whilst-at-sea');
  const spoken = h.line(14987, 'You need to head [north/north west/north east/south/south west/south east.');
  assert.equal(spoken.text, 'You need to head south east.');
  h.sailing.boats[0].location = { kind: 'at_sea', fineX: 3185 * 128, fineY: 2371 * 128 };
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: 14987 }).variant,
    'part-1-talking-to-injured-tortugan-with-the-makeshift-bandages-talking-to-floopa-near-the-gangplank');
});

test('Troubled Tortugans start requires Pandemonium and unboosted skills', () => {
  const h = makeHarness(TT, {}, ['../plugins/quests/quests/Pandemonium.Quest']);
  const N = h.core.NpcIdentifiers;
  const pandemonium = runtime.getRegisteredQuests().filter((quest) => quest.key === 'pandemonium').at(-1);
  const condition = () => h.hooks.conditions[0]({ player: h.player, npcId: N.INJURED_TORTUGAN, stepId: 'I3ziiG',
    text: 'If the player does not meet the requirements to begin the quest:' });

  assert.equal(condition(), true, 'Pandemonium not complete refuses the start');
  pandemonium.setStage(h.player, pandemonium.completionValue);
  assert.equal(condition(), false, 'completed Pandemonium plus max skills is eligible');

  const skills = h.player.getSkillManager();
  h.player.getSkillManager = () => ({
    ...skills,
    getMaxLevel: (skill) => (skill === h.core.Skill.SLAYER ? 50 : skills.getMaxLevel(skill)),
    getCurrentLevel: (skill) => (skill === h.core.Skill.SLAYER ? 99 : skills.getCurrentLevel(skill)),
  });
  assert.equal(condition(), true, 'a boosted current Slayer level cannot satisfy the unboosted requirement');
});

test('Troubled Tortugans spawns the cache multinpcs and leaves the materials as world spawns', () => {
  const spawns = require('../data/definitions/npc-spawns.json');
  const row = (x, y) => spawns.find((spawn) => spawn.x === x && spawn.y === y && spawn.level === 0)?.id;
  for (const [x, y, id, varbitId] of [
    [2962, 2605, 14986, 18321], [3186, 2370, 14988, 18321], [3185, 2371, 14995, 18321],
    [3184, 2405, 14989, 18337], [3189, 2405, 14996, 18321], [3159, 2408, 14830, 18321],
    [3171, 2404, 14827, 18321], [3163, 2417, 14833, 18321], [3172, 2416, 14836, 18333],
    [3355, 2209, 14997, 18321],
  ]) {
    assert.equal(row(x, y), id, `${id} at ${x},${y}`);
    assert.equal(CacheDefinitions.getNpc(id).transformVarbit, varbitId, `${id} transforms on ${varbitId}`);
  }
  const items = require('../data/definitions/ground-items.json');
  for (const [id, x, y] of [[401, 2962, 2600], [31393, 3102, 2415], [31393, 3131, 2398], [31395, 3161, 2389], [31395, 3197, 2376]]) {
    assert.ok(items.some((item) => item.id === id && item.location.x === x && item.location.y === y), `${id} at ${x},${y}`);
  }
});

test('Troubled Tortugans shuts both gryphon caves until the quest is done', () => {
  const h = makeHarness(TT);
  const enter = (objectId) => {
    const event = { player: h.player, objectId, option: 'enter' };
    for (const fn of h.hooks.beforeObject) fn(event);
    return event.handled === true;
  };
  for (const cave of [57908, 57915]) {
    h.messages.length = 0;
    assert.equal(enter(cave), true);
    assert.match(h.messages.at(-1), /hear a loud screeching/);
  }
  h.quest.setStage(h.player, 44);
  for (const cave of [57908, 57915]) assert.equal(enter(cave), false);
});

test('Troubled Tortugans leaves jatoba trees to Woodcutting', () => {
  const h = makeHarness(TT);
  assert.equal(h.hooks.namedObjects.has('Jatoba tree'), false);
});

// ---------------------------------------------------------------------------
// Regression: captured sailing/deck route, eligibility and recovery
// ---------------------------------------------------------------------------

test('Current Affairs speaks its lines over sea charting\'s Catherby current duck', () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest');
  const emit = (name, event) => { for (const fn of h.hooks.custom.get(name) ?? []) fn(event); return event; };
  h.quest.setStage(h.player, 40);
  // Another current is no business of the quest's.
  emit('charting:duck-released', { player: h.player, spot: 'current_duck_fairy_ring' });
  assert.equal(h.transcripts.length, 0);

  emit('charting:duck-released', { player: h.player, spot: 'current_duck_catherby_bay' });
  assert.equal(h.transcripts.at(-1).variant, 'going-with-the-flow-deploying-the-current-duck');

  emit('charting:complete', { player: h.player, spot: 'current_duck_catherby_bay' });
  assert.equal(h.attrs.get('current-affairs:currents-charted'), true);
  const collected = emit('charting:duck-collected', { player: h.player, spot: 'current_duck_catherby_bay', handled: false });
  assert.equal(collected.handled, true, 'the quest\'s lines replace the plain object box');
  assert.equal(h.transcripts.at(-1).variant, 'going-with-the-flow-retrieving-the-current-duck');

  // After the quest the duck is plain charting.
  h.quest.setStage(h.player, 45);
  const later = emit('charting:duck-collected', { player: h.player, spot: 'current_duck_catherby_bay', handled: false });
  assert.equal(later.handled, false);
});

test('Current Affairs recovers a lost duck and a revoked form through the real variants', () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest');
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  h.quest.setStage(h.player, 40);
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: N.ARHEIN }),
    'going-with-the-flow-talking-to-arhein-without-the-duck');
  h.action(N.ARHEIN, 'VTzqPC');
  assert.equal(h.inventory.get(I.CURRENT_DUCK), 1, 'Arhein returns the wandering duck');

  h.quest.setStage(h.player, 10);
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: N.COUNCILLOR_CATHERINE }),
    'red-tape-talking-to-councillor-catherine');
  h.action(N.COUNCILLOR_CATHERINE, 'Xu9bQv');
  assert.equal(h.inventory.get(I.FORM_CR_4P), 1);
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: N.COUNCILLOR_CATHERINE }),
    'red-tape-talking-to-councillor-catherine-again');
});

test('Prying Times needs the boat deck at the crate and blocks when task slots are full', () => {
  const h = makeHarness('../plugins/quests/quests/PryingTimes.Quest');
  h.quest.setStage(h.player, 25);
  assert.equal(pryGrogCrate(h).handled, true);
  assert.match(h.messages.at(-1), /on your boat at the crate/);

  h.varbits.set(19136, 1);
  h.sailing.activeBoatSlot = 0;
  h.sailing.boats = [{ slot: 0, location: { kind: 'at_sea', fineX: 3013 * 128, fineY: 2998 * 128 } }];
  pryGrogCrate(h);
  assert.equal(h.transcripts.at(-1).variant, 'the-grog-reaching-the-sealed-crate');

  h.quest.setStage(h.player, 5);
  h.attrs.set('port-tasks:slots', [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }]);
  h.action(h.core.NpcIdentifiers.SQUAWKING_STEVE_BEANIE, 'tTzJQN', { kind: 'message' });
  assert.equal(h.quest.getStage(h.player), 5, 'a full board cannot accept task 600');
  assert.match(h.messages.at(-1), /more port tasks/);
});

test('Prying Times answers the Pry-open of the real drink crate from the deck at stage 25 (#7518)', () => {
  const h = makeHarness('../plugins/quests/quests/PryingTimes.Quest');
  const I = h.core.ItemIdentifiers, N = h.core.NpcIdentifiers;
  const helm = [];
  h.hooks.custom.set('sailing:leave-helm', [(event) => helm.push(event.player)]);
  const sounds = [];
  const sender = h.player.getPacketSender();
  h.player.getPacketSender = () => new Proxy(sender, {
    get: (target, key) => key === 'sendSoundEffect' ? (id) => { sounds.push(id); return target; } : target[key],
  });
  h.varbits.set(19136, 1);
  h.sailing.activeBoatSlot = 0;
  h.sailing.boats = [{ slot: 0, location: { kind: 'at_sea', fineX: 3010 * 128, fineY: 2995 * 128 } }];

  assert.equal(h.worldObjects.length, 0, 'no quest-only 58405 crate is placed over the drink crate');
  assert.ok(!h.worldObjects.some((object) => object.getId?.() === 58405));

  // Before the key test, and once the quest is done, sea charting answers it.
  h.quest.setStage(h.player, 20);
  h.inventory.set(I.CROWBAR, 1);
  assert.equal(pryGrogCrate(h).handled, false);
  assert.equal(h.transcripts.length, 0);

  h.quest.setStage(h.player, 25);
  assert.equal(pryGrogCrate(h, { location: { x: 2994, y: 3134, z: 0 } }).handled, false, 'another drink crate is charting\'s');
  assert.equal(pryGrogCrate(h, { objectId: 58405 }).handled, false, "Steve's crate id is not the grog crate");
  const event = pryGrogCrate(h);
  assert.equal(event.handled, true);
  assert.deepEqual(helm, [h.player], 'Pry-open lets go of the helm');
  assert.equal(h.transcripts.at(-1).variant, 'the-grog-reaching-the-sealed-crate');

  const take = h.action(N.DRINK_TROLL, 'Gyue8X', { kind: 'message' });
  assert.equal(h.inventory.get(I.BOTTLE_OF_FISH_BLADDER_STOUT), 1);
  assert.deepEqual(take.box, { items: [I.BOTTLE_OF_FISH_BLADDER_STOUT] }, 'the pry line sits beside the stout');
  assert.deepEqual(sounds, [67]);
  assert.deepEqual(h.action(N.DRINK_TROLL, 'XoCD16', { kind: 'message' }).box, { items: [I.BOTTLE_OF_FISH_BLADDER_STOUT] });
  assert.deepEqual(h.action(N.DRINK_TROLL, 'e8ZLus', { kind: 'message' }).box, { items: [I.BOTTLE_OF_FISH_BLADDER_STOUT] });

  h.quest.setStage(h.player, 35);
  assert.equal(pryGrogCrate(h).handled, false, 'after the quest it is an ordinary drink crate');
});

test('Prying Times start gate requires both quests, both skills and an open task slot', () => {
  const h = makeHarness('../plugins/quests/quests/PryingTimes.Quest', { Sailing: 12, Smithing: 30 });
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  let questsComplete = true, openSlot = true;
  h.hooks.custom.set('quest:is-complete', [(event) => {
    if (event.key === 'pandemonium' || event.key === 'the_knights_sword') event.complete = questsComplete;
  }]);
  h.hooks.custom.set('sailing:has-port-task-slot', [(event) => { event.available = openSlot; }]);
  h.inventory.set(I.CAPTAINS_LOG, 1);
  const condition = (stepId) => h.hooks.conditions[0]({ player: h.player, npcId: N.SQUAWKING_STEVE_BEANIE, stepId });
  assert.equal(condition('aifq0J'), false);
  assert.equal(condition('KQdAeL'), false);
  assert.equal(condition('PSw89b'), false);

  questsComplete = false; assert.equal(condition('aifq0J'), true); questsComplete = true;
  openSlot = false; assert.equal(condition('PSw89b'), true); openSlot = true;
  h.inventory.delete(I.CAPTAINS_LOG);
  assert.equal(condition('KQdAeL'), true);
});

test('Prying Times start sees the full captain log Pandemonium swaps in, not only the starter log (#6661)', () => {
  const h = makeHarness('../plugins/quests/quests/PryingTimes.Quest', { Sailing: 12, Smithing: 30 });
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  const condition = (stepId) => h.hooks.conditions[0]({ player: h.player, npcId: N.SQUAWKING_STEVE_BEANIE, stepId });
  assert.equal(condition('KQdAeL'), true, 'no log');
  h.inventory.set(I.CAPTAINS_LOG_2, 1);
  assert.equal(condition('KQdAeL'), false, 'full log');
  assert.equal(condition('gOV6qS'), false, 'full log, asked again');
  h.inventory.delete(I.CAPTAINS_LOG_2);
  h.inventory.set(I.CAPTAINS_LOG, 1);
  assert.equal(condition('KQdAeL'), false, 'starter log');
});

test('changed stage ladders migrate legacy saves once without re-awarding rewards', () => {
  const ca = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest');
  ca.quest.setStage(ca.player, 11);
  ca.hooks.logins.forEach((fn) => fn({ player: ca.player }));
  assert.equal(ca.quest.getStage(ca.player), 45);
  assert.equal(ca.xp.length, 0, 'legacy completion does not award XP twice');

  const tt = makeHarness('../plugins/quests/quests/TroubledTortugans.Quest');
  tt.quest.setStage(tt.player, 33);
  tt.hooks.logins.forEach((fn) => fn({ player: tt.player }));
  assert.equal(tt.quest.getStage(tt.player), 44);
  assert.equal(tt.xp.length, 0);

  const pt = makeHarness('../plugins/quests/quests/PryingTimes.Quest');
  pt.quest.setStage(pt.player, 30);
  pt.hooks.logins.forEach((fn) => fn({ player: pt.player }));
  assert.equal(pt.quest.getStage(pt.player), 35);
  assert.equal(pt.xp.length, 0);
});

test('Prying Times owns Steve only after Pandemonium, so the captured start menu is reachable', () => {
  const h = makeHarness('../plugins/quests/quests/PryingTimes.Quest', {}, ['../plugins/quests/quests/Pandemonium.Quest']);
  const N = h.core.NpcIdentifiers;
  const prying = runtime.getRegisteredQuests().filter((quest) => quest.key === 'prying_times').at(-1);
  const pandemonium = runtime.getRegisteredQuests().filter((quest) => quest.key === 'pandemonium').at(-1);
  const variant = () => {
    for (const select of h.hooks.variants) {
      const result = select({ player: h.player, npcId: N.SQUAWKING_STEVE_BEANIE });
      if (result) return result;
    }
    return null;
  };
  pandemonium.setStage(h.player, 0);
  prying.setStage(h.player, 0);
  assert.equal(variant(), null, 'Prying yields to Pandemonium before its prerequisite is done');

  pandemonium.setStage(h.player, pandemonium.completionValue);
  prying.setStage(h.player, 0);
  assert.equal(variant(), 'starting-off');

  prying.setStage(h.player, prying.completionValue);
  const after = variant();
  assert.notEqual(after, 'starting-off', 'completed Prying hands Steve back to Pandemonium');
  assert.ok(after);
});

test('Current Affairs answers mNhEI- itself and its real duck branch shows the start menu when it wins', () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest', {}, ['../plugins/quests/quests/RecipeForDisaster.Quest']);
  const N = h.core.NpcIdentifiers;
  h.attrs.set('quest.pandemonium.stage', 50);
  const isComplete = h.hooks.custom.get('quest:is-complete') ?? [];
  h.hooks.custom.set('quest:is-complete', [...isComplete, (event) => {
    if (event.key === 'pandemonium') event.complete = true;
  }]);
  const condition = (stepId, npcId = N.ARHEIN) =>
    h.hooks.conditions[0]({ player: h.player, npcId, stepId, text: 'If the player does not meet the requirements to begin the quest:' });
  assert.equal(condition('mNhEI-'), false);
  assert.equal(condition('mNhEI-', N.ELDER_KOREL), null, 'conditions are scoped to Arhein/Harry/Catherine');

  const data = require('../data/definitions/npc-dialogues.json');
  const variant = data['Current Affairs'].variants['starting-off-talking-to-arhein'];
  const duck = variant.find((step) => step.type === 'choice').options
    .find((option) => option.text === "What's with the duck?");
  const resolveCondition = (step) => {
    for (const handler of h.hooks.conditions) {
      const answer = handler({ player: h.player, npcId: N.ARHEIN, stepId: step.id, text: step.text,
        pages: [{ page: 'Current Affairs' }] });
      if (typeof answer === 'boolean') return answer;
    }
    return null;
  };
  const flattened = npcDialogues.flatten(duck.steps, { resolveCondition });
  assert.ok(flattened.some((step) => step.type === 'choice' &&
    step.options?.some((option) => option.text === 'Yes.')), 'the real start choice is reachable');
  assert.equal(flattened.some((step) => step.type === 'message' && step.id === 'YodS62'), false);
});

test('actual Sailing.disembark payload carries the boat root for Troubled Tortugans', () => {
  const { Sailing } = require('../dist/game/content/sailing/Sailing');
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  const { emptySailingState } = require('../dist/game/content/sailing/SailingState');
  const { Mobile } = require('../dist/game/entity/impl/Mobile');
  const { Location } = require('../dist/game/model/Location');
  const { Inventory } = require('../dist/game/model/container/impl/Inventory');
  const { PluginManager } = require('../dist/plugins/PluginManager');

  Sailing.initialize();
  Sailing.registerBoatType({
    type: 'tt-test-raft', configId: 1, templateChunkX: 480, templateChunkY: 807,
    sizeX: 8, sizeZ: 8, hull: { offsetX: 0, offsetY: 0, width: 128, length: 384 },
    deckCentreX: 448, deckCentreY: 448, deckLevel: 1,
    walkableDeck: [{ x: 3, y: 2 }, { x: 3, y: 3 }, { x: 3, y: 4 }],
    boardingTile: { x: 3, y: 4 }, locs: [],
  });
  const dock = {
    id: 'tt-native5-conch', mooringPoint: true,
    mooring: { fineX: 3175 * 128 + 64, fineY: 2367 * 128 + 64, level: 0, angle: 1024 },
    landing: { x: 3174, y: 2368, z: 0 },
  };
  Sailing.registerDock(dock);
  let sailing = emptySailingState();
  let location = new Location(3174, 2368, 0);
  const player = Object.create(Mobile.prototype);
  Object.assign(player, {
    getIndex: () => 90601, isPlayer: () => true, isNpc: () => false, getAsPlayer: () => player,
    getUsername: () => 'tt-native5', sendMessage() {}, getLocation: () => location,
    setLocation: next => { location = next; return player; },
    getMovementQueue: () => ({ reset() {}, handleRegionChange() {} }),
    setNeedsPlacement() {}, setResetMovementQueue() {}, setMobileInteraction() {},
    getSailing: () => sailing, setSailing: next => { sailing = next; },
    getPacketSender: () => new Proxy({}, { get: (_t, _k, proxy) => () => proxy }),
  });
  player.inventory = new Inventory(player); player.inventory.resetItems();
  player.getInventory = () => player.inventory;

  const originalEmit = PluginManager.emitCustomEvent;
  const emitted = [];
  PluginManager.emitCustomEvent = (name, event) => { emitted.push({ name, event }); };
  try {
    Sailing.giveBoat(player, 'tt-test-raft', dock.id);
    assert.equal(Sailing.board(player, dock.id), null);
    assert.equal(Sailing.disembark(player, dock.id), null);
  } finally {
    PluginManager.emitCustomEvent = originalEmit;
  }
  const left = emitted.find(entry => entry.name === 'sailing:left')?.event;
  assert.ok(left?.boat, 'disembark still carries the boat instance');
  assert.deepEqual(left.boat.worldTile(), { x: 3175, y: 2367, level: 0 });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3174, 2368]);
  assert.equal(BoatManager.getBoatAboard(player), undefined);

  const h = makeHarness('../plugins/quests/quests/TroubledTortugans.Quest');
  const N = h.core.NpcIdentifiers;
  h.quest.setStage(h.player, 10);
  h.player.moveTo(new h.core.Location(10116, 9604, 0)); // deck coords differ from the boat root
  h.emit('sailing:left', { reason: 'disembark', boat: left.boat });
  assert.equal(h.quest.getStage(h.player), 12, 'the real core payload advances the Conch disembark');
});

// Coupon rewards are stackable: the quest's extra 24 must use engine overflow,
// not be skipped when the inventory is full.
function couponCompletion(pluginFile, key, completionStage) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { Item } = require('../dist/game/model/Item');
  const player = new Player(null);
  player.getUsername = () => 'coupon-parity';
  const sender = new Proxy({ getVarbit: () => 0, getVarp: () => 0,
    sendVarbit: () => sender, sendConfig: () => sender, sendString: () => sender,
    sendJingle: () => sender, sendInterfaceRemoval: () => sender, sendInterface: () => sender,
    sendInterfaceFlagsRange: () => sender, sendInterfaceScript: () => sender,
    sendItemOnInterfaces: () => sender, sendSubInterface: () => sender,
    closeSubInterface: () => sender, sendQuestList: () => sender,
  }, { get: (target, key) => target[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  const api = PluginManager.createApi('coupon-parity-test');
  require(pluginFile)(api);
  const quest = runtime.getRegisteredQuests().filter((entry) => entry.key === key).at(-1);
  quest.setStage(player, completionStage);
  return { player, quest, Item };
}

test('Current Affairs and Prying Times keep all 25 stackable coupons under full inventory', () => {
  const { Item: ItemClass } = require('../dist/game/model/Item');
  const { World } = require('../dist/game/World');
  const I = PluginManager.getCoreApi().ItemIdentifiers;
  const cases = [
    ['../plugins/quests/quests/CurrentAffairs.Quest', 'current_affairs', 44],
    ['../plugins/quests/quests/PryingTimes.Quest', 'prying_times', 34],
  ];
  for (const [file, key, completionStage] of cases) {
    for (const mode of ['zeroFree', 'oneFree', 'existingStack']) {
      const { player, quest } = couponCompletion(file, key, completionStage);
      const inv = player.getInventory();
      const filler = I.MAYOR_OF_CATHERBY;
      const fill = mode === 'zeroFree' ? 28 : mode === 'oneFree' ? 27 : 27;
      for (let i = 0; i < fill; i++) inv.addItem(new ItemClass(filler, 1));
      if (mode === 'existingStack') inv.addItem(new ItemClass(I.SAWMILL_COUPON_OAK_PLANK_, 1));
      const before = inv.getAmount(I.SAWMILL_COUPON_OAK_PLANK_);
      quest.complete(player);
      const inBag = inv.getAmount(I.SAWMILL_COUPON_OAK_PLANK_) - before;
      const onGround = (World.getItems() ?? [])
        .filter((entry) => entry.getItem?.()?.getId?.() === I.SAWMILL_COUPON_OAK_PLANK_)
        .reduce((sum, entry) => sum + (entry.getItem?.()?.getAmount?.() ?? 0), 0);
      if (mode === 'zeroFree') {
        // QuestRuntime's default auto-1 overflow is owned by the common worker;
        // this quest's extra 24 must reach the reward tile instead of vanishing.
        assert.equal(onGround >= 24, true, `${key} zeroFree: extra 24 dropped at reward tile (ground ${onGround})`);
      } else {
        assert.equal(inBag, 25, `${key} ${mode}: all 25 stack in one slot`);
      }
    }
  }
});

test('completed Current Affairs Arhein still replaces a lost duck', () => {
  const h = makeHarness('../plugins/quests/quests/CurrentAffairs.Quest');
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  h.quest.setStage(h.player, 45);
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: N.ARHEIN }),
    'going-with-the-flow-talking-to-arhein-without-the-duck');
  h.action(N.ARHEIN, 'VTzqPC');
  assert.equal(h.inventory.get(I.CURRENT_DUCK), 1);
  h.inventory.set(I.CURRENT_DUCK, 1);
  assert.equal(h.hooks.variants[0]({ player: h.player, npcId: N.ARHEIN }), null,
    "with the duck back, the Arhein page; Talk-to plays it without the quest duck option");
});
