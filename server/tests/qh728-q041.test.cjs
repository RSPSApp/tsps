// Fishing Contest (q041) route contract.
// From server/: node --test tests/qh728-q041.test.cjs (dist from the baseline build).
//
// The main test walks the mandatory Quest Helper legs from stage 0 through the
// trophy hand-in, dispatching the plugin's registered handlers. Recovery and
// guard tests fixture a clearly labelled stage/inventory first. Ground item
// pickups (Seers' garlic) and travel are world content, not this plugin.
const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

require('node:test').before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(
    require('node:path').resolve(__dirname, '..'));
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();

const transcripts = [];
const originalStartTranscript = runtime.startTranscript;
runtime.startTranscript = (_api, _player, npcId, page, variant) => {
  transcripts.push({ npcId, page, variant });
  return true;
};
after(() => { runtime.startTranscript = originalStartTranscript; });

const START_HOOK = 'quest:fishing-contest:start';
const PAGE = 'Fishing Contest';
const S = { STARTED: 1, COMPETING: 2, GARLIC: 3, WON: 4, COMPLETE: 5 };
const PIPE_SPOT = 4080;
const BIG_DAVE_SPOT = 4081;
const WALL_PIPE = 41;
const GATE = 48;
const GATE_HINGE = 47;
const GATE_OPEN_IDS = new Set([49, 50]);
const HEMENSTER_GATE_IDS = new Set([GATE_HINGE, GATE]);
const VINE = 58;

function setup({ withDoors = false, withTranscript = false, promptChoice = null } = {}) {
  const realCore = PluginManager.getCoreApi();
  class FakeCountdownTask {
    constructor(_player, _ticks, callback) { this.callback = callback; }
  }
  const TaskManager = { submit(task) { if (typeof task.callback === 'function') task.callback(); }, cancelTasks() {} };
  const questCore = { ...realCore, TaskManager, CountdownTask: FakeCountdownTask };
  if (withTranscript) {
    questCore.NpcDefinition = {
      forId: (id) => ({ getId: () => id, getName: () => (id === 4069 ? 'Bonzo' : undefined) }),
    };
  }
  const doorWorld = new Map();
  const doorOps = [];
  let dialogueManager = { isActive: () => false, getCurrent: () => null, reset() {} };
  let transcriptCleanup = () => {};
  if (withDoors) {
    questCore.CacheDefinitions = {
      // Keep the startup catalog scan empty; the wooden gate table is static.
      getCounts: () => ({ objects: 0 }),
      getLocNames: () => new Map(),
      getLocId: (name) => require('../dist/game/cache/CacheDefinitions').CacheDefinitions.getLocId(name),
      getObject: (id) => (HEMENSTER_GATE_IDS.has(id) ? { name: 'Gate' } : undefined),
    };
    questCore.MapObjects = {
      get: (id, location) => doorWorld.get(
        `${id}@${location.getX()},${location.getY()},${location.getZ()}`) ?? null,
    };
    questCore.Sounds = { sendSound() {} };
    questCore.ObjectDefinition = { forPlayer: (id) => ({ id }) };
    questCore.ObjectManager = {
      deregister: (object) => doorOps.push(['deregister', object.getId()]),
      register: (object) => doorOps.push(['register', object.getId()]),
    };
  }

  const custom = new Map();
  const variants = [];
  const conditions = [];
  const namedInteractions = new Map();
  const genericInteractions = [];
  const namedObjects = new Map();
  const itemOnObjectHandlers = [];
  const objectRoutes = [];
  const loginHandlers = [];

  const api = new Proxy({
    core: questCore,
    persistAttribute() {},
    onNpcDialogueVariant(handler) { variants.push(handler); },
    onNpcDialogueCondition(handler) { conditions.push(handler); },
    onNpcInteraction(nameOrHandler, actions) {
      if (typeof nameOrHandler === 'function') genericInteractions.push(nameOrHandler);
      else namedInteractions.set(nameOrHandler, actions);
    },
    onObjectInteraction(nameOrHandler, actions) {
      if (typeof nameOrHandler === 'function') namedObjects.set('*', nameOrHandler);
      else namedObjects.set(nameOrHandler, actions);
    },
    onItemOnObject(...args) {
      const handler = args.find((value) => typeof value === 'function');
      if (handler) itemOnObjectHandlers.push(handler);
    },
    onObjectRoute(handler) { objectRoutes.push(handler); },
    onPlayerLogout() {},
    onPlayerLogin(handler) { loginHandlers.push(handler); },
    onCustomEvent(name, handler) {
      const handlers = custom.get(name) ?? [];
      handlers.push(handler);
      custom.set(name, handlers);
    },
    emitCustomEvent(name, event) {
      for (const handler of custom.get(name) ?? []) handler(event);
    },
    sendMultiChatboxPrompt(_player, _prompt, ...pairs) {
      for (let index = 0; index < pairs.length; index += 2) {
        const callback = pairs[index + 1];
        if (typeof callback !== 'function') continue;
        if (promptChoice && !promptChoice.test(String(pairs[index] ?? ''))) continue;
        callback();
        return true;
      }
      return false;
    },
  }, { get(target, key) { return key in target ? target[key] : () => {}; } });

  require('../plugins/quests/quests/FishingContest.Quest')(api);
  if (withDoors) {
    delete require.cache[require.resolve('../plugins/objects/Doors.plugin')];
    require('../plugins/objects/Doors.plugin').register(api);
  }
  const quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === 'fishing_contest');

  const attributes = new Map();
  const items = new Map();
  const messages = [];
  const configs = [];
  const varbits = [];
  const xp = [];
  let full = false;
  let location = new core.Location(2821, 3486, 0);

  const sender = new Proxy({}, { get: (_target, key) => {
    if (key === 'sendTypedMessage') return (_type, text) => { messages.push(text); return sender; };
    if (key === 'getChatboxGroupId') return () => -1;
    if (key === 'sendConfig') return (id, value) => { configs.push({ id, value }); return sender; };
    if (key === 'sendVarbit') return (id, value) => { varbits.push({ id, value }); return sender; };
    return () => sender;
  } });

  const inventory = {
    getAmount: (id) => items.get(id) ?? 0,
    contains: (id) => (items.get(id) ?? 0) > 0,
    adds(id, amount = 1) {
      if (full && !(items.get(id) ?? 0)) return false;
      items.set(id, (items.get(id) ?? 0) + amount);
      return true;
    },
    deleteNumber(id, amount = 1) {
      const left = Math.max(0, (items.get(id) ?? 0) - amount);
      if (left === 0) items.delete(id); else items.set(id, left);
      return true;
    },
    addItem(item) {
      const id = item.getId();
      const amount = item.getAmount();
      if (full && !(items.get(id) ?? 0)) return false;
      items.set(id, (items.get(id) ?? 0) + amount);
      return true;
    },
    getAddableAmount: (item) => full && !items.has(item.getId()) ? 0 : item.getAmount(),
    getFreeSlots: () => (full ? 0 : 28),
    isFull: () => full,
    full() { messages.push('full'); },
  };

  const skills = {
    getCurrentLevel: (skill) => (skill === core.Skill.FISHING ? 10 : 1),
    getMaxLevel: () => 10,
    addExperiences(skill, amount) { xp.push({ skill: skill.getIndex?.() ?? skill, amount }); },
  };

  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inventory,
    getEquipment: () => ({ contains: () => false }),
    getPacketSender: () => sender,
    getSkillManager: () => skills,
    getDialogueManager: () => dialogueManager,
    getLocation: () => location,
    getIndex: () => 1,
    getPrivateArea: () => null,
    getUsername: () => 'qh728-q041', getDisplayName: () => 'qh728-q041',
    getHitpoints: () => 10,
    isRegistered: () => true,
    moveTo: (next) => { location = next; },
    performAnimation(animation) { this.animation = animation; },
    isArrivalAnimation() { return false; },
    isLastAppliedAnimation(animation) { return this.animation === animation; },
    sendMessage: (message) => messages.push(message),
  };

  if (withTranscript) {
    dialogueManager = new DialogueManager(player);
    const hooks = conditions.map((handler) => ({ pluginName: 'qh728-q041', handler }));
    PluginManager.npcDialogueConditionHooks.push(...hooks);
    transcriptCleanup = () => {
      for (const hook of hooks) {
        const index = PluginManager.npcDialogueConditionHooks.indexOf(hook);
        if (index !== -1) PluginManager.npcDialogueConditionHooks.splice(index, 1);
      }
    };
  }

  const variant = (npcId) => variants.map((handler) => handler({ player, npcId })).find(Boolean) ?? null;
  const condition = (npcId, text) => {
    for (const handler of conditions) {
      const answer = handler({ player, npcId, text });
      if (answer !== null && answer !== undefined) return answer;
    }
    return null;
  };
  const action = (npcId, stepId, extra = {}) => {
    const event = { player, npcId, stepId, handled: false, ...extra };
    for (const handler of custom.get('npc-dialogue:action') ?? []) handler(event);
    return event;
  };
  const hook = (npcId, name) => {
    const event = { player, npcId, hook: name, handled: false };
    for (const handler of custom.get('npc-dialogue:hook') ?? []) handler(event);
    return event;
  };
  const line = (npcId, text) => {
    const event = { player, npcId, text, handled: false };
    for (const handler of custom.get('npc-dialogue:line') ?? []) handler(event);
    return event;
  };
  const choice = (npcId, option) => {
    const event = { player, npcId, option, handled: false };
    for (const handler of custom.get('npc-dialogue:choice') ?? []) handler(event);
    return event;
  };
  const npcInteraction = (name, npcId, option = 'Talk-to') => {
    const event = {
      player, npcId, clickType: 1, handled: false,
      definition: { getName: () => name, getActions: () => [option] },
      npc: { getLocation: () => location },
    };
    const actions = namedInteractions.get(name);
    if (actions?.[option]) actions[option](event);
    if (!event.handled) for (const handler of genericInteractions) handler(event);
    return event;
  };
  const object = (name, objectId, option, at) => {
    const event = {
      player, objectId, handled: false,
      object: { getLocation: () => new core.Location(at.x, at.y, at.z ?? 0) },
    };
    const actions = namedObjects.get(name);
    if (actions?.[option]) actions[option](event);
    return event;
  };
  const itemOnObject = (itemId, objectId, at) => {
    const event = {
      player, itemId, objectId, handled: false,
      object: { getLocation: () => new core.Location(at.x, at.y, at.z ?? 0) },
    };
    for (const handler of itemOnObjectHandlers) handler(event);
    return event;
  };
  const route = (objectId, at) => {
    const event = {
      player, objectId, clickType: 1, handled: false, destination: null,
      object: { getLocation: () => new core.Location(at.x, at.y, at.z ?? 0) },
      sourceLocation: { x: location.getX(), y: location.getY(), z: location.getZ() },
    };
    for (const handler of objectRoutes) handler(event);
    return event;
  };
  const login = () => loginHandlers.forEach((handler) => handler({ player }));
  const placeGate = (id, x, y, face = 0) => {
    const object = new realCore.GameObject(id, new realCore.Location(x, y, 0), 0, face, null);
    doorWorld.set(`${id}@${x},${y},0`, object);
    return object;
  };
  const clickGate = (id, x, y, face = 0) => {
    const object = placeGate(id, x, y, face);
    const event = {
      player, objectId: id, clickType: 1, handled: false, object,
      definition: { getName: () => 'Gate', getActions: () => ['Open'] },
      location: object.getLocation(),
    };
    const opened = namedObjects.get('Gate')?.Open?.(event) === true;
    return { event, opened };
  };
  const emit = (name, event) => {
    for (const handler of custom.get(name) ?? []) handler(event);
    return event;
  };

  const drive = (limit = 200) => {
    while (limit-- > 0 && dialogueManager.isActive()) dialogueManager.advance();
  };
  const cleanup = () => transcriptCleanup();

  return {
    quest, player, api, attributes, items, messages, configs, varbits, xp, transcripts,
    variant, condition, action, hook, line, choice, npcInteraction, object, itemOnObject, route, login, emit,
    clickGate, placeGate, doorOps, drive, cleanup,
    stage: () => quest.getStage(player),
    setStage: (value) => attributes.set('quest.fishing_contest.stage', value),
    setFull(value) { full = value; },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
  };
}

test('Fishing Contest runs the mandatory route from stage 0 to completion', () => {
  const h = setup();
  const N = core.NpcIdentifiers;
  const I = core.ItemIdentifiers;

  h.items.set(I.COINS, 10);
  h.items.set(I.SPADE, 1);
  h.items.set(I.GARLIC, 1);
  assert.equal(h.stage(), 0);

  // Start: only continuing the pass box starts the quest.
  h.npcInteraction('Vestri', N.VESTRI);
  assert.equal(h.transcripts.at(-1).variant, 'starting-out-speaking-to-vestri-or-austri-to-start-the-quest');
  h.hook(N.VESTRI, START_HOOK);
  assert.equal(h.stage(), 0);
  const pass = h.action(N.VESTRI, 'DMXLo9', { kind: 'message', step: { type: 'message', text: 'You got the Fishing Contest Pass!' } });
  const [box, give] = pass.steps;
  assert.deepEqual(h.action(N.VESTRI, box.id, { kind: 'message' }).box.items, [I.FISHING_PASS]);
  assert.equal(h.items.has(I.FISHING_PASS), false);
  h.action(N.VESTRI, give.id);
  assert.equal(h.stage(), S.STARTED);
  assert.equal(h.items.get(I.FISHING_PASS), 1);
  assert.equal(h.action(N.VESTRI, give.id).end, true);
  assert.equal(h.items.get(I.FISHING_PASS), 1);

  // Red vine worm from the McGrubor's Woods vine (spade in the inventory).
  h.object('Vine', VINE, 'Check', { x: 2631, y: 3498 });
  assert.equal(h.items.get(I.RED_VINE_WORM), 1, 'the vine yields a red vine worm');

  // Grandpa Jack: guard conditions, then the actual hand-over message sells the rod.
  assert.equal(h.condition(N.GRANDPA_JACK, 'If the player has a fishing rod in their inventory:'), false);
  assert.equal(h.condition(N.GRANDPA_JACK, 'If the player has insufficient coins:'), false);
  assert.equal(h.condition(N.GRANDPA_JACK, 'If the player has insufficient inventory space:'), false);
  h.choice(N.GRANDPA_JACK, 'Can I buy one of your fishing rods?');
  assert.equal(h.items.get(I.COINS), 10, 'asking about a rod is not the purchase');
  assert.equal(h.items.get(I.FISHING_ROD), undefined);
  h.action(N.GRANDPA_JACK, 'qkk2D3', { kind: 'message' });
  assert.equal(h.items.get(I.COINS), 5, 'the rod costs 5 coins');
  assert.equal(h.items.get(I.FISHING_ROD), 1);

  // Requesting a route does not grant entry before the player reaches Morris.
  const gate = h.route(GATE, { x: 2642, y: 3441 });
  assert.equal(gate.handled, false);
  assert.equal(h.attributes.get('fishing-contest:gate-pass-shown'), undefined);

  // Bonzo's entry fee.
  assert.equal(h.variant(N.BONZO).variant, 'the-contest-speaking-to-bonzo');
  const entry = h.choice(N.BONZO, "I'll enter the competition please.");
  assert.equal(h.stage(), S.STARTED);
  h.action(N.BONZO, entry.steps.find(step => step.type === 'message').id, { kind: 'message' });
  assert.equal(h.stage(), S.COMPETING);
  assert.equal(h.items.get(I.COINS) ?? 0, 0, 'Bonzo takes the 5 coin entry fee');
  assert.equal(h.condition(N.BONZO, 'If garlic was placed in the pipes:'), false);

  // Put the garlic in the wall pipe; the stranger moves and the wire advances.
  h.itemOnObject(I.GARLIC, WALL_PIPE, { x: 2638, y: 3446 });
  assert.equal(h.items.get(I.GARLIC), 1);
  h.action(N.BONZO, 'fishing-contest:stash-garlic');
  assert.equal(h.items.get(I.GARLIC), undefined, 'the garlic is consumed');
  assert.equal(h.attributes.get('fishing-contest:garlic-in-pipe'), true);
  assert.equal(h.stage(), S.GARLIC);

  // Catch the winning carp beside the pipes.
  h.setLocation(2637, 3445);
  h.npcInteraction('Fishing spot', PIPE_SPOT, 'Bait');
  assert.equal(h.items.get(I.RAW_GIANT_CARP), 1, 'the pipe spot yields the raw giant carp');
  assert.equal(h.items.get(I.RED_VINE_WORM), undefined, 'the bait is consumed');

  // Bonzo takes the carp and hands over the trophy.
  assert.equal(h.variant(N.BONZO).variant, 'the-contest-speaking-to-bonzo-after-catching-a-fish');
  assert.equal(h.condition(N.BONZO, 'With the giant carp:'), true);
  const step = { generation: h.attributes.get('fishing-contest:round').generation };
  const wait = h.action(N.BONZO, '3xCeSp', { kind: 'message', text: 'You wait', step });
  assert.equal(wait.box.statement, true);
  assert.equal(wait.box.pauseTicks, 9);
  assert.equal(typeof wait.box.onPause, 'function');
  assert.equal(wait.handled, false, 'the real "You wait" message is shown, not skipped');
  h.action(N.BONZO, 'fishing-contest:take-carp', { step });
  h.action(N.BONZO, 'jUkdtL', { step, kind: 'message', text: 'You are given the Hemenster fishing trophy!' });
  assert.equal(h.stage(), S.WON);
  assert.equal(h.items.get(I.RAW_GIANT_CARP), undefined);
  assert.equal(h.items.get(I.FISHING_TROPHY), 1);

  // Vestri finishes the quest and consumes the trophy.
  h.npcInteraction('Vestri', N.VESTRI);
  assert.equal(h.transcripts.at(-1).variant, 'returning-to-vestri-or-austri');
  h.action(N.VESTRI, 'VGuVO2', { kind: 'action', text: 'Congratulations! Quest complete!' }).wait(() => {});
  assert.equal(h.stage(), S.COMPLETE);
  assert.equal(h.quest.isComplete(h.player), true);
  assert.equal(h.items.get(I.FISHING_TROPHY), undefined);
  assert.equal(h.attributes.get('quest.points'), 1);
  assert.deepEqual(h.xp, [{ skill: core.Skill.FISHING.getIndex(), amount: 2437.5 }]);
  assert.ok(h.configs.some((entry) => entry.id === 11 && entry.value === 5),
    'completion sends the canonical varp 11 at the cache threshold 5');

  // Login/replay re-sends the saved stage on the canonical wire.
  h.configs.length = 0;
  h.login();
  assert.ok(h.configs.some((entry) => entry.id === 11 && entry.value === 5),
    'login bootstrap re-sends varp 11 = 5');
});

test('Fishing Contest rod purchase respects its transcript guards', () => {
  const h = setup();
  const N = core.NpcIdentifiers;
  const I = core.ItemIdentifiers;

  h.items.set(I.COINS, 5);
  assert.equal(h.condition(N.GRANDPA_JACK, 'If the player has a fishing rod in their inventory:'), false);
  assert.equal(h.condition(N.GRANDPA_JACK, 'If the player has insufficient coins:'), false);
  h.choice(N.GRANDPA_JACK, 'Can I buy one of your fishing rods?');
  assert.equal(h.items.get(I.COINS), 5, 'the first dialogue option never charges');

  // Full inventory: the transcript's space guard is true and the message does not sell.
  h.setFull(true);
  assert.equal(h.condition(N.GRANDPA_JACK, 'If the player has insufficient inventory space:'), true);
  h.action(N.GRANDPA_JACK, 'qkk2D3', { kind: 'message' });
  assert.equal(h.items.get(I.COINS), 5);
  assert.equal(h.items.get(I.FISHING_ROD), undefined);
  h.setFull(false);

  // Already carrying a rod: refused, no second rod.
  h.items.set(I.FISHING_ROD, 1);
  assert.equal(h.condition(N.GRANDPA_JACK, 'If the player has a fishing rod in their inventory:'), true);
  h.action(N.GRANDPA_JACK, 'qkk2D3', { kind: 'message' });
  assert.equal(h.items.get(I.COINS), 5);
  assert.equal(h.items.get(I.FISHING_ROD), 1);

  // Too few coins: the transcript's coin guard is true.
  h.items.set(I.FISHING_ROD, 0);
  h.items.set(I.COINS, 4);
  assert.equal(h.condition(N.GRANDPA_JACK, 'If the player has insufficient coins:'), true);
});

test('Fishing Contest replaces a lost pass and a lost trophy on the canonical branches', () => {
  const h = setup();
  const N = core.NpcIdentifiers;
  const I = core.ItemIdentifiers;

  // Fixture: started and paid, pass destroyed, no trophy.
  h.setStage(S.COMPETING);
  h.npcInteraction('Vestri', N.VESTRI);
  assert.equal(h.transcripts.at(-1).variant, 'starting-out-retrieving-another-fishing-pass-from-vestri-or-austri');
  h.choice(N.VESTRI, 'I need another competition pass.');
  assert.equal(h.items.get(I.FISHING_PASS), 1, 'Vestri replaces the lost pass');
  h.choice(N.VESTRI, 'I need another competition pass.');
  assert.equal(h.items.get(I.FISHING_PASS), 1, 'the replacement does not stack');

  // Fixture: won, trophy lost. Bonzo's spare-trophy line is the recovery route.
  h.setStage(S.WON);
  assert.equal(h.variant(N.BONZO).variant, 'the-contest-talking-to-bonzo-after-winning');
  assert.equal(h.condition(N.BONZO, 'If the fishing trophy has been lost:'), true);
  h.line(N.BONZO, "Is that all chump? Don't worry, I have a spare!");
  assert.equal(h.items.get(I.FISHING_TROPHY), 1, 'Bonzo replaces the lost trophy');
});

test('Fishing Contest unlocks the White Wolf tunnel stairs only after completion', () => {
  const h = setup();
  const climb = (at) => h.emit('ladders:climb', {
    player: h.player, handled: false,
    object: { getLocation: () => new core.Location(at.x, at.y, at.z ?? 0) },
  });

  h.setStage(S.WON);
  const locked = climb({ x: 2820, y: 3484 });
  assert.equal(locked.handled, true, 'the west tunnel stairs are blocked before completion');
  assert.ok(h.messages.some((text) => /won the Fishing Contest/.test(text)));
  assert.equal(climb({ x: 2820, y: 3500 }).handled, false, 'unrelated stairs are not blocked');

  h.setStage(S.COMPLETE);
  assert.equal(climb({ x: 2820, y: 3484 }).handled, false, 'completion unlocks the tunnel');
});

test('Fishing Contest early and competing interactions stay on their branches', () => {
  const h = setup({ withDoors: true });
  const N = core.NpcIdentifiers;
  const I = core.ItemIdentifiers;

  // Stage 0, no pass: the registered Doors gate click refuses and the spots point at Bonzo.
  const gate = h.route(GATE, { x: 2642, y: 3441 });
  assert.equal(gate.handled, false);
  const gateClick = h.clickGate(GATE, 2642, 3441);
  assert.equal(gateClick.opened, true, 'Doors accepts the quest refusal');
  assert.equal(h.doorOps.length, 0, 'Doors does not open the gate');
  assert.deepEqual(h.transcripts.at(-1), { npcId: N.MORRIS, page: 'Morris', variant: 'standard-dialogue-entering-the-gate' });
  assert.equal(h.attributes.get('fishing-contest:gate-pass-shown'), undefined);
  h.npcInteraction('Fishing spot', PIPE_SPOT, 'Bait');
  assert.equal(h.transcripts.at(-1).variant, 'the-contest-fishing-before-entering-the-competition');
  assert.equal(h.items.get(I.RAW_GIANT_CARP), undefined);

  // Paid but garlic not placed: the pipe spot is still the stranger's.
  h.setStage(S.COMPETING);
  h.items.set(I.RED_VINE_WORM, 1);
  h.npcInteraction('Fishing spot', PIPE_SPOT, 'Bait');
  assert.equal(h.transcripts.at(-1).variant, 'the-contest-trying-to-fish-in-the-other-spots-sinister-stranger');
  assert.equal(h.items.get(I.RAW_GIANT_CARP), undefined);

  // Someone else's spot at the fishing stage.
  h.setStage(S.GARLIC);
  h.npcInteraction('Fishing spot', BIG_DAVE_SPOT, 'Bait');
  assert.equal(h.transcripts.at(-1).variant, 'the-contest-trying-to-fish-in-the-other-spots-big-dave');
  assert.equal(h.items.get(I.RAW_GIANT_CARP), undefined);

  // Both transformed Sinister Stranger ids play the contestant page.
  assert.equal(h.variant(N.SINISTER_STRANGER).variant, 'speaking-to-the-other-contestants-sinister-stranger');
  assert.equal(h.variant(N.SINISTER_STRANGER_2).variant, 'speaking-to-the-other-contestants-sinister-stranger');
});


function transcriptSetup(promptChoice) {
  const saved = runtime.startTranscript;
  runtime.startTranscript = originalStartTranscript;
  try {
    return setup({ withTranscript: true, promptChoice });
  } finally {
    runtime.startTranscript = saved;
  }
}

test('Fishing Contest reaches the imported wait message through the real transcript with carp only', () => {
  const h = transcriptSetup(/big fish/i);
  const N = core.NpcIdentifiers;
  const I = core.ItemIdentifiers;
  try {
    h.setStage(S.COMPETING);
    h.items.set(I.RAW_GIANT_CARP, 1);

    h.npcInteraction('Bonzo', N.BONZO);
    h.drive();

    assert.ok(h.messages.includes('You wait'), 'the real condition runner passes the carp branch and reaches 3xCeSp');
    assert.equal(h.stage(), S.WON, 'the winning hand-over after the wait completes the contest');
    assert.equal(h.items.get(I.RAW_GIANT_CARP), undefined, 'the winning carp is handed over');
    assert.equal(h.items.get(I.FISHING_TROPHY), 1);
  } finally {
    h.cleanup();
  }
});

test('losing a cooked carp during Bonzo’s dialogue suppresses the trophy message', () => {
  const h = transcriptSetup(/big fish/i);
  const I = core.ItemIdentifiers;
  try {
    h.setStage(S.COMPETING);
    h.items.set(I.GIANT_CARP, 1);
    h.npcInteraction('Bonzo', core.NpcIdentifiers.BONZO);
    const manager = h.player.getDialogueManager();
    for (let i = 0; i < 20 && !manager.getCurrent()?.getText?.().includes('new winner'); i++) {
      manager.advance();
    }
    assert.match(manager.getCurrent().getText(), /new winner/);
    h.items.delete(I.GIANT_CARP);
    h.drive();
    assert.equal(h.stage(), S.COMPETING);
    assert.equal(h.items.has(I.FISHING_TROPHY), false);
    assert.equal(h.messages.includes('You are given the Hemenster fishing trophy!'), false);
    assert.equal(manager.isActive(), false);
  } finally {
    h.cleanup();
  }
});

test('Fishing Contest real transcript takes regular fish first when both fish are held', () => {
  const h = transcriptSetup(/big fish/i);
  const N = core.NpcIdentifiers;
  const I = core.ItemIdentifiers;
  try {
    h.setStage(S.COMPETING);
    h.items.set(I.RAW_GIANT_CARP, 1);
    h.items.set(I.RAW_SARDINE, 1);

    h.npcInteraction('Bonzo', N.BONZO);
    h.drive();

    assert.equal(h.messages.includes('You wait'), false, 'H12Vw3 regular fish is chosen before O3plju carp');
    assert.equal(h.messages.includes('You hand over your catch.'), true, 'the regular fish is handed over');
    assert.equal(h.stage(), S.COMPETING, 'a regular fish does not win');
    assert.equal(h.items.get(I.FISHING_TROPHY), undefined);
    assert.equal(h.items.get(I.RAW_SARDINE), undefined);
    assert.equal(h.items.get(I.RAW_GIANT_CARP), 1, 'the carp is not consumed on the losing branch');
  } finally {
    h.cleanup();
  }
});

test('Fishing Contest only shows Morris the pass when the player owns one', () => {
  const h = setup();
  const N = core.NpcIdentifiers;
  const I = core.ItemIdentifiers;

  assert.equal(h.stage(), 0);
  const noPass = h.variant(N.MORRIS);
  assert.equal(noPass.page, 'Morris');
  assert.equal(noPass.variant, 'standard-dialogue');
  h.action(N.MORRIS, 'O2HuL5', { kind: 'message', text: 'You show Morris your pass.' });
  assert.equal(h.attributes.get('fishing-contest:gate-pass-shown'), undefined,
    'the pass-show message must not mark the gate shown without the pass');

  h.setStage(S.STARTED);
  assert.equal(h.variant(N.MORRIS).variant, 'standard-dialogue',
    'a started player without the pass is told what he is there for');
  h.items.set(I.FISHING_PASS, 1);
  assert.equal(h.variant(N.MORRIS).page, PAGE);
  assert.equal(h.variant(N.MORRIS).variant, 'entering-the-competition-talking-to-morris');
  h.action(N.MORRIS, 'O2HuL5', { kind: 'message', text: 'You show Morris your pass.' });
  assert.equal(h.attributes.get('fishing-contest:gate-pass-shown'), true);
});

test('Fishing Contest gate asks for the pass through the registered Doors dispatch', () => {
  const h = setup({ withDoors: true });
  const N = core.NpcIdentifiers;
  const I = core.ItemIdentifiers;

  h.placeGate(GATE_HINGE, 2642, 3442);

  // Started but pass lost: the shared gate handler must keep it closed.
  h.setStage(S.STARTED);
  const refused = h.clickGate(GATE, 2642, 3441);
  assert.equal(refused.opened, true, 'Doors treats the quest claim as handled');
  assert.equal(h.doorOps.length, 0, 'no hinge/extension is replaced while the gate stays shut');

  h.items.set(I.FISHING_PASS, 1);
  h.setLocation(2643, 3441);
  assert.equal(h.clickGate(GATE, 2642, 3441).opened, true);
  assert.equal(h.transcripts.at(-1).variant, 'entering-the-competition-clicking-on-the-gate');
  assert.equal(h.doorOps.length, 0, 'Morris has not finished speaking');
});

test('Fishing Contest only claims the canonical Hemenster gate tiles', () => {
  const h = setup({ withDoors: true });

  h.setStage(S.STARTED);
  h.setLocation(2651, 3440);
  const talks = h.transcripts.length;
  const wrongTile = h.clickGate(GATE_HINGE, 2650, 3440);
  assert.equal(wrongTile.event.handled, false, 'a synthetic 47 outside its canonical tile is not claimed');
  assert.equal(wrongTile.opened, false, 'Doors finds no gate partner there');
  assert.equal(h.transcripts.length, talks, 'Morris says nothing for a wrong-location gate');
});

test('Fishing Contest post-quest dwarves use their post-quest dialogue', () => {
  const h = setup();
  const N = core.NpcIdentifiers;
  const I = core.ItemIdentifiers;

  h.setStage(S.COMPLETE);
  h.items.set(I.FISHING_PASS, 1);
  h.npcInteraction('Austri', N.AUSTRI);
  assert.deepEqual(h.transcripts.at(-1), {
    npcId: N.AUSTRI, page: 'Austri', variant: 'standard-dialogue-after-fishing-contest',
  });

  h.items.delete(I.FISHING_PASS);
  h.npcInteraction('Vestri', N.VESTRI);
  assert.deepEqual(h.transcripts.at(-1), {
    npcId: N.VESTRI, page: 'Vestri', variant: 'standard-dialogue-after-fishing-contest',
  }, 'a completed player without the pass is not offered a spare pass');

  // Before completion the active branches are preserved.
  h.setStage(S.WON);
  h.items.set(I.FISHING_TROPHY, 1);
  h.npcInteraction('Vestri', N.VESTRI);
  assert.equal(h.transcripts.at(-1).variant, 'returning-to-vestri-or-austri');
});
test('Fishing Contest native rounds stop after three catches and keep manual hand-in', async (t) => {
  const path = require('node:path');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
  const { SkillManager } = require('../dist/game/content/skill/SkillManager');
  const oldBots = process.env.DISABLE_PLAYER_BOTS, savedTranscript = runtime.startTranscript;
  const oldSubmit = core.TaskManager.submit, oldError = console.error;
  const tasks = new Set(), players = [], npcs = [], errors = [], clients = new Map(), messages = new Map();
  let started = false;
  process.env.DISABLE_PLAYER_BOTS = '1';
  t.after(() => {
    try {
      for (const task of tasks) if (task.isRunning()) task.stop();
      for (const npc of npcs) if (npc.isRegistered()) core.World.getNpcs().removes(npc);
      for (const player of players) {
        if (player.isRegistered()) core.World.getPlayers().removes(player);
      }
      if (started) PluginManager.emitServerShutdown({});
      for (const task of tasks) if (task.isRunning()) task.stop();
      core.World.process();
      assert.ok([...tasks].every((task) => !task.isRunning()), 'fixture tasks stopped');
      assert.ok(npcs.every((npc) => !npc.isRegistered()), 'fixture NPCs removed');
      assert.deepEqual(errors, [], 'native execution and teardown have no hidden plugin errors');
    } finally {
      core.TaskManager.submit = oldSubmit; console.error = oldError;
      runtime.startTranscript = savedTranscript;
      if (oldBots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = oldBots;
    }
  });
  core.TaskManager.submit = function (...args) { if (args[0]) tasks.add(args[0]); return oldSubmit.apply(this, args); };
  console.error = (...args) => { errors.push(args.map(String).join(' ')); return oldError.apply(console, args); };
  // Earlier route tests deliberately replace this; the native case needs the actual transcript runner.
  runtime.startTranscript = originalStartTranscript;
  // Unit fixtures registered the singleton's widget handlers on a stub API.
  // Boot a fresh runtime so the real scroll close button is wired too.
  delete require.cache[require.resolve('../plugins/quests/QuestRuntime')];
  const nativeRuntime = require('../plugins/quests/QuestRuntime');
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  const { World, Location, Item, NPC, Skill, ItemIdentifiers: I, NpcIdentifiers: N } = core;
  core.RegionManager.init(); core.RegionManager.loadMapFiles(2637, 3445);
  PluginManager.emitServerStartup({}); started = true;
  const quest = nativeRuntime.getRegisteredQuests().filter((entry) => entry.key === 'fishing_contest').at(-1);
  assert.ok(quest, 'real plugin registers the quest');
  const channel = () => ({ kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  function actor(name, stage, loadedSave = null) {
    assert.match(name, /^[a-z0-9]{1,12}$/, 'fixture actor has a legal username');
    const wire = channel(), p = new Player(new PlayerSession(wire)); players.push(p);
    const client = new ClientConnection(wire); client.player = p; clients.set(p, client);
    const send = p.sendMessage.bind(p); messages.set(p, []);
    p.sendMessage = (text, ...args) => { messages.get(p).push(String(text)); return send(text, ...args); };
    p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name));
    if (loadedSave) loadedSave.applyToPlayer(p);
    else p.setLocation(new Location(2637, 3445, 0));
    p.setAttribute('bot-skip-persistence', true);
    assert.equal(World.getPlayers().add(p), true); p.needsPlacement = false;
    if (!loadedSave) {
      const skills = p.getSkillManager();
      skills.setExperience(Skill.FISHING, SkillManager.getExperienceForLevel(20));
      skills.setMaxLevel(Skill.FISHING, 20); skills.setCurrentLevel(Skill.FISHING, 20, true);
      p.getInventory().add(new Item(I.FISHING_ROD), true);
      p.getInventory().add(new Item(I.RED_VINE_WORM, 10), true);
      quest.setStage(p, stage);
    }
    return p;
  }
  function makeNpc(id, x, y) {
    const n = NPC.create(id, new Location(x, y, 0)); npcs.push(n); n.setScriptedMovement(true);
    assert.equal(World.getNpcs().add(n), true); n.needsPlacement = false; return n;
  }
  const pipe = makeNpc(4080, 2638, 3445), willow = makeNpc(4079, 2638, 3446);
  const bonzo = makeNpc(N.BONZO, 2637, 3446);
  function click(p, npc, action) {
    const definition = npc.getCurrentDefinition(p), clickType = definition.getActions().indexOf(action) + 1;
    const at = npc.getLocation();
    assert.ok(clickType > 0, `cache exposes ${action} on ${npc.getId()}`);
    // Exercise the registered hook with the native event shape; no walk-to packet is claimed.
    assert.equal(PluginManager.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), npcIndex: npc.getIndex(),
      location: { x: at.getX(), y: at.getY(), z: at.getZ() }, definition, clickType, handled: false }), true);
  }
  // Normal rev 243, 4562c610668e49d4937365bd039b972d: box at 530, pass and varp 11 at 532.
  const vestri = makeNpc(N.VESTRI, 2636, 3445);
  async function sendInput(p, packet) {
    const client = clients.get(p);
    await client.dispatch([packet]);
    client.processTurnPackets();
  }
  async function openPass(p, dwarf) {
    await sendInput(p, { type: 'npc_option', index: dwarf.getIndex(), clickType: 1 });
    World.process();
    const sender = p.getPacketSender();
    for (let i = 0; i < 32 && !sender.isChatboxInterface(193); i++) {
      const prompt = MultiChatboxPrompt.getPending(p);
      const current = p.getDialogueManager().getCurrent();
      const options = prompt?.options ?? current?.getOptions?.();
      if (options) {
        const index = options.findIndex(text => /wondering what was down|Why not|If you were my friend|let's be friends|^Yes\./i.test(text));
        assert.ok(index >= 0, JSON.stringify(options));
        await sendInput(p, { type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: index + 1 });
      } else {
        if (/Go to Hemenster/.test(current?.getText?.())) break;
        const group = [217, 231, 229].find(id => sender.isChatboxInterface(id));
        assert.ok(group, JSON.stringify(messages.get(p)));
        assert.ok(p.getDialogueManager().handleResume(group << 16, 0));
      }
    }
    assert.deepEqual([sender.isChatboxInterface(193), quest.getStage(p), p.getInventory().getAmount(I.FISHING_PASS)], [true, 0, 0]);
    itemBox(p, I.FISHING_PASS, 'You got the Fishing Contest Pass!');
  }
  await t.test('Vestri gives the pass and starts the quest only on Continue', async () => {
    const p = actor('cntpass', 0);
    await openPass(p, vestri);
    await sendInput(p, { type: 'dialogue_continue', widgetId: 193 << 16, childIndex: 0 });
    assert.equal(p.getInventory().getAmount(I.FISHING_PASS), 1);
    assert.equal(quest.getStage(p), S.STARTED);
    assert.match(p.getDialogueManager().getCurrent().getText(), /Go to Hemenster/);
  });
  await t.test('cancelling the pass or filling the last slot leaves the quest restartable', async () => {
    const p = actor('cntpassfull', 0);
    const austri = makeNpc(N.AUSTRI, 2637, 3444);
    await openPass(p, austri);
    await sendInput(p, { type: 'move', worldX: 2637, worldY: 3444, modifierFlags: 0 });
    assert.equal(p.getPacketSender().isChatboxInterface(193), false);
    assert.equal(quest.getStage(p), 0);
    assert.equal(p.getInventory().getAmount(I.FISHING_PASS), 0);
    await openPass(p, austri);
    p.getInventory().add(new Item(I.FISHING_ROD, p.getInventory().getFreeSlots()), true);
    assert.equal(p.getInventory().getFreeSlots(), 0);
    await sendInput(p, { type: 'dialogue_continue', widgetId: 193 << 16, childIndex: 0 });
    assert.equal(quest.getStage(p), 0);
    assert.equal(p.getInventory().getAmount(I.FISHING_PASS), 0);
    assert.equal(p.getDialogueManager().isActive(), false);
    p.getInventory().deleteNumber(I.FISHING_ROD, 1);
    await openPass(p, vestri);
    await sendInput(p, { type: 'dialogue_continue', widgetId: 193 << 16, childIndex: 0 });
    assert.equal(quest.getStage(p), S.STARTED);
    assert.equal(p.getInventory().getAmount(I.FISHING_PASS), 1);
  });
  await t.test('checking a vine digs now and awards one worm on the next tick', () => {
    const p = actor('cntvine', S.STARTED);
    p.setLocation(new Location(2632, 3495, 0));
    const vine = new core.GameObject(2994, new Location(2633, 3495, 0), 10, 0);
    const sounds = [];
    t.mock.method(p.getPacketSender(), 'sendSoundEffect', (...args) => sounds.push(args.slice(0, 3)));
    const check = () => PluginManager.emitObjectInteraction({ player: p, object: vine, objectId: 2994, clickType: 1,
      location: { x: 2633, y: 3495, z: 0 }, handled: false });
    assert.ok(check());
    assert.equal(messages.get(p).at(-1), 'You need a spade to dig up this vine.');
    assert.deepEqual(sounds, []);
    p.getInventory().add(new Item(I.SPADE), true);
    const worms = () => p.getInventory().getAmount(I.RED_VINE_WORM);
    assert.ok(check());
    assert.ok(check(), 'a second click before the task runs is handled');
    assert.equal(p.getAnimation()?.getId(), 830);
    assert.deepEqual(sounds, [[1470, 1, 0]]);
    assert.equal(worms(), 10);
    World.process();
    assert.equal(worms(), 11);
    assert.deepEqual(messages.get(p).slice(-2), ['You dig in amongst the vines.', 'You find a red vine worm.']);
    check();
    p.getInventory().deleteNumber(I.SPADE, 1);
    World.process();
    assert.equal(worms(), 11, 'cannot finish a dig without the tool');
    p.getInventory().add(new Item(I.SPADE), true);
    check();
    p.setLocation(new Location(2630, 3495, 0));
    World.process();
    assert.equal(worms(), 11, 'moving away interrupts the dig');
    p.setLocation(new Location(2632, 3495, 0));
    check();
    p.getInventory().deleteNumber(I.RED_VINE_WORM, 11);
    p.getInventory().add(new Item(I.FISHING_ROD, p.getInventory().getFreeSlots()), true);
    assert.ok(p.getInventory().isFull());
    World.process();
    assert.equal(worms(), 0, 'no room for a new stack at completion');
    assert.equal(messages.get(p).filter(line => line === 'You find a red vine worm.').length, 1);
  });

  function itemBox(p, id, text) {
    const current = p.getDialogueManager().getCurrent();
    assert.ok(p.getPacketSender().isChatboxInterface(193), text);
    assert.equal(current.getItemId(), id);
    assert.equal(current.getText(), text);
    assert.ok(!messages.get(p).includes(text), 'no duplicate plain game line');
  }
  function useGarlic(p) {
    const object = new core.GameObject(WALL_PIPE, new Location(2638, 3446, 0), 0, 0);
    assert.ok(PluginManager.emitItemOnObject({ player: p, itemId: I.GARLIC, objectId: WALL_PIPE, object,
      location: { x: 2638, y: 3446, z: 0 }, handled: false }));
  }
  function stash(p) {
    useGarlic(p);
    itemBox(p, I.GARLIC, 'You stash the garlic in the pipe.');
  }
  async function enterByTalking(p) {
    click(p, bonzo, 'Talk-to');
    const manager = p.getDialogueManager();
    for (let i = 0; i < 3; i++) assert.ok(manager.handleResume(231 << 16, 0));
    const prompt = MultiChatboxPrompt.getPending(p);
    if (prompt) {
      assert.match(prompt.options[0], /enter the competition/);
      await clients.get(p).dispatch([{ type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: 1 }]);
      clients.get(p).processTurnPackets();
    } else {
      assert.match(manager.getCurrent().getOptions()[0], /enter the competition/);
      assert.ok(manager.handleResume((219 << 16) | 1, 1));
    }
    assert.ok(manager.handleResume(217 << 16, 0));
    bonzoLine(p, ['Marvelous!']);
  }
  const { NPCOptionPacketListener } = require('../dist/net/packet/impl/NPCOptionPacketListener');
  const sharedStranger = makeNpc(6185, 2637, 3440);
  const spectator = actor('cntwatch', S.STARTED);
  function strangerAt(p, x, y) {
    const visible = p.getLocalNpcs().filter(n => n.getId() === 6185);
    assert.equal(visible.length, 1, 'one visible Stranger');
    const at = visible[0].getLocation();
    assert.deepEqual([at.getX(), at.getY()], [x, y]);
    assert.deepEqual(spectator.getLocalNpcs().filter(n => n.getId() === 6185).map(n => n.getIndex()), [sharedStranger.getIndex()]);
    return visible[0];
  }
  await t.test('Talk-to takes five coins at the recorded coin box and confirms the willow spot', async () => {
    const p = actor('cnttalk', S.STARTED), inv = p.getInventory(), manager = p.getDialogueManager();
    inv.add(new Item(I.COINS, 10), true);
    await enterByTalking(p);
    assert.equal(inv.getAmount(I.COINS), 10);
    assert.equal(quest.getStage(p), S.STARTED);
    assert.ok(manager.handleResume(231 << 16, 0));
    itemBox(p, I.COINS, 'You pay Bonzo 5 coins.');
    assert.equal(inv.getAmount(I.COINS), 5);
    assert.equal(quest.getStage(p), S.COMPETING);
    assert.ok(!messages.get(p).some(line => line.startsWith('You pay Bonzo')));
    World.process();
    assert.equal(World.getNpcs().get(sharedStranger.getIndex()), sharedStranger, "shared actor registered");
    assert.ok(sharedStranger.canBeObservedBy(p));
    const { UseItemPacketListener } = require('../dist/net/packet/impl/UseItemPacketListener');
    const slot = inv.getItems().findIndex(item => item?.getId() === I.COINS);
    const useCoins = () => UseItemPacketListener.itemOnNpc(p, 149, sharedStranger.getIndex(), I.COINS, slot);
    const routes = t.mock.method(p.getMovementQueue(), 'walkToEntity', () => {});
    const uses = t.mock.method(PluginManager, 'emitItemOnNpc', () => {});
    try {
      useCoins();
      assert.equal(routes.mock.callCount(), 1);
      assert.ok(manager.handleResume(193 << 16, 0));
      bonzoLine(p, ["Ok, we've got all the fishermen! It's time to roll!"]);
      assert.ok(manager.handleResume(231 << 16, 0));
      assert.match(manager.getCurrent().getText(), /willow tree/);
      assert.ok(manager.handleResume(231 << 16, 0));
      routes.mock.calls[0].arguments[1]();
      assert.equal(uses.mock.callCount(), 0, 'shared target hidden during approach');
      useCoins();
      assert.equal(routes.mock.callCount(), 1, 'hidden target cannot start another approach');
    } finally {
      routes.mock.restore();
      uses.mock.restore();
    }
    // 8fc558e6 t2777–2788. Walk starts one tick after Continue.
    const start = sharedStranger.getLocation();
    assert.deepEqual([start.getX(), start.getY()], [2631, 3435]);
    assert.ok(NPC.ownedBy(p).find(n => n.getId() === 6185).getLocation().equals(start));
    for (const [x, y] of [[2632,3435],[2633,3436],[2634,3437],[2635,3438],[2636,3439],
      [2637,3439],[2638,3440],[2638,3441],[2638,3442],[2638,3443]]) {
      assert.equal(p.getPacketSender().getChatboxGroupId(), -1);
      World.process();
      strangerAt(p, x, y);
    }
    assert.ok(p.getPacketSender().isChatboxInterface(229));
    assert.equal(manager.getCurrent().getText(), 'Your fishing competition spot is beside the willow tree.');
    World.process();
    await drive(p);
    assert.equal(inv.getAmount(I.COINS), 5);
    const personal = strangerAt(p, 2638, 3444);
    assert.equal(NPCOptionPacketListener.clickDropReason(p, sharedStranger), 'hidden from player');
    assert.equal(NPCOptionPacketListener.clickDropReason(spectator, personal), 'foreign owner');
    assert.equal(NPCOptionPacketListener.clickDropReason(spectator, sharedStranger), null);
    inv.add(new Item(I.GARLIC), true);
    stash(p);
    assert.ok(manager.handleResume(193 << 16, 0));
    World.process();
    assert.ok(manager.handleResume(231 << 16, 0));
    const back = [[2638,3443],[2638,3442],[2638,3441],[2638,3440],[2637,3439],
      [2636,3438],[2635,3437],[2634,3436],[2633,3435],[2632,3435],[2631,3435]];
    for (const [x, y] of back) {
      strangerAt(p, x, y);
      World.process();
    }
    World.getPlayers().removes(p);
    World.process();
    assert.equal(personal.isRegistered(), false);
  });
  // 680ffe9f t3280–3289 and t3293–3302, 3c2b27ed t5095–5104 and t5109–5118.
  function waitForSpotLine(p, npcId) {
    assert.ok(p.getDialogueManager().handleResume(231 << 16, 0));
    for (let tick = 0; tick < 9; tick++) {
      assert.equal(p.getPacketSender().getChatboxGroupId(), -1, 'chat closed at +' + tick);
      World.process();
    }
    assert.ok(p.getPacketSender().isChatboxInterface(231));
    assert.equal(p.getDialogueManager().getCurrent().getNpcId(), npcId);
  }
  function assignPipeSpot(p) {
    const manager = p.getDialogueManager();
    assert.ok(manager.handleResume(231 << 16, 0));
    assert.match(manager.getCurrent().getText(), /willow tree/);
    assert.ok(manager.handleResume(231 << 16, 0));
    const approach = [[2632,3435],[2633,3436],[2634,3437],[2635,3438],[2636,3439],[2637,3439],
      [2638,3440],[2638,3441],[2638,3442],[2638,3443],[2638,3443],[2638,3444]];
    const personal = NPC.ownedBy(p).find(n => n.getId() === 6185);
    for (const [tick, [x, y]] of approach.entries()) {
      if (tick) World.process();
      assert.deepEqual([personal.getLocation().getX(), personal.getLocation().getY()], [x, y]);
      if (tick) strangerAt(p, x, y);
      if (tick < 9) assert.equal(p.getPacketSender().getChatboxGroupId(), -1);
      else assert.equal(manager.getCurrent().getNpcId(), 6185);
    }
    assert.match(manager.getCurrent().getText(), /GHASTLY/);
    World.process();
    waitForSpotLine(p, N.BONZO);
    bonzoLine(p, ["Hmm. You'd better go and take the area by the pipes then."]);
    assert.equal(quest.getStage(p), S.GARLIC);
    assert.ok(manager.handleResume(231 << 16, 0));
  }
  await t.test('garlic before Talk-to skips the willow confirmation and never charges twice', async () => {
    const p = actor('cntfirst', S.STARTED), inv = p.getInventory(), manager = p.getDialogueManager();
    inv.add(new Item(I.GARLIC), true);
    inv.add(new Item(I.COINS, 10), true);
    stash(p);
    assert.ok(manager.handleResume(193 << 16, 0));
    assert.equal(manager.isActive(), false);
    await enterByTalking(p);
    assert.ok(manager.handleResume(231 << 16, 0));
    itemBox(p, I.COINS, 'You pay Bonzo 5 coins.');
    assert.ok(manager.handleResume(193 << 16, 0));
    assignPipeSpot(p);
    assert.equal(manager.getCurrent().getText(), 'Your fishing competition spot is now beside the pipes.');
    assert.ok(manager.handleResume(229 << 16, 0));
    assert.equal(manager.isActive(), false);
    assert.equal(quest.getStage(p), S.GARLIC);
    assert.equal(inv.getAmount(I.COINS), 5);
  });
  await t.test('closing the Talk-to coin box keeps the paid round', async () => {
    const p = actor('cntpaid', S.STARTED), inv = p.getInventory(), manager = p.getDialogueManager();
    inv.add(new Item(I.COINS, 10), true);
    await enterByTalking(p);
    assert.ok(manager.handleResume(231 << 16, 0));
    itemBox(p, I.COINS, 'You pay Bonzo 5 coins.');
    manager.reset();
    click(p, bonzo, 'Pay');
    await drive(p);
    assert.equal(quest.getStage(p), S.COMPETING);
    assert.equal(inv.getAmount(I.COINS), 5);
  });
  await t.test('abandoned or unfunded Talk-to entry cannot start a round', async () => {
    const p = actor('cntpoor', S.STARTED), inv = p.getInventory(), manager = p.getDialogueManager();
    inv.add(new Item(I.COINS, 5), true);
    await enterByTalking(p);
    manager.reset();
    assert.equal(inv.getAmount(I.COINS), 5);
    await enterByTalking(p);
    inv.deleteNumber(I.COINS, 5);
    assert.ok(manager.handleResume(231 << 16, 0));
    assert.equal(quest.getStage(p), S.STARTED);
    assert.equal(manager.isActive(), false);
    assert.ok(messages.get(p).includes('You need 5 coins to enter the competition.'));
  });
  await t.test('paid garlic Continue plays the Stranger, Bonzo and pipe assignment once', async () => {
    const p = actor('cntlate', S.COMPETING), manager = p.getDialogueManager();
    p.getInventory().add(new Item(I.GARLIC), true);
    stash(p);
    assert.ok(manager.handleResume(193 << 16, 0));
    assert.equal(quest.getStage(p), S.GARLIC);
    assert.equal(p.getInventory().getAmount(I.GARLIC), 0);
    assert.ok(p.getPacketSender().isChatboxInterface(231));
    assert.equal(manager.getCurrent().getNpcId(), 6185);
    assert.equal(manager.getCurrent().getText(), 'Arrgh! WHAT is that GHASTLY smell??? I think I will move over here instead...');
    waitForSpotLine(p, N.BONZO);
    bonzoLine(p, ["Hmm. You'd better go and take the area by the pipes then."]);
    assert.ok(manager.handleResume(231 << 16, 0));
    assert.ok(p.getPacketSender().isChatboxInterface(229));
    assert.equal(manager.getCurrent().getText(), 'Your fishing competition spot is now beside the pipes.');
    await drive(p);
  });
  await t.test('closing the payment box cannot charge twice or grant the pipe spot', async () => {
    const p = actor('cntpay', S.STARTED);
    click(p, bonzo, 'Pay');
    assert.equal(quest.getStage(p), S.STARTED);
    assert.equal(p.getPacketSender().isChatboxInterface(193), false);
    p.getInventory().add(new Item(I.COINS, 10), true);
    click(p, bonzo, 'Pay');
    itemBox(p, I.COINS, 'You pay Bonzo 5 coins to enter the competition.');
    p.getDialogueManager().reset();
    click(p, bonzo, 'Pay');
    await drive(p);
    assert.equal(p.getInventory().getAmount(I.COINS), 5);
    assert.equal(quest.getStage(p), S.COMPETING);
  });
  await t.test('walking during the first pause cancels the dialogue and Pay resumes without a second fee', async () => {
    const p = actor('cntpausepay', S.STARTED), inv = p.getInventory(), manager = p.getDialogueManager();
    inv.add(new Item(I.GARLIC), true);
    inv.add(new Item(I.COINS, 10), true);
    stash(p);
    assert.ok(manager.handleResume(193 << 16, 0));
    click(p, bonzo, 'Pay');
    assert.ok(manager.handleResume(193 << 16, 0));
    assert.ok(manager.handleResume(231 << 16, 0));
    assert.ok(manager.handleResume(231 << 16, 0));
    await finishInput(p, { type: 'move', worldX: 2637, worldY: 3444, modifierFlags: 0 });
    for (let tick = 0; tick < 10; tick++) World.process();
    assert.equal(manager.isActive(), false);
    assert.equal(quest.getStage(p), S.COMPETING);
    click(p, bonzo, 'Pay');
    assert.ok(manager.handleResume(217 << 16, 0));
    waitForSpotLine(p, 6185);
    const retried = strangerAt(p, 2638, 3444);
    assert.equal(NPC.ownedBy(p).filter(n => n.getId() === 6185).length, 1);
    // Interrupt during the return. A second Pay must not send him out again.
    assert.ok(manager.handleResume(231 << 16, 0));
    World.process();
    await finishInput(p, { type: 'move', worldX: 2637, worldY: 3444, modifierFlags: 0 });
    click(p, bonzo, 'Pay');
    assert.ok(manager.handleResume(217 << 16, 0));
    waitForSpotLine(p, 6185);
    strangerAt(p, 2631, 3435);
    assert.ok(manager.handleResume(231 << 16, 0));
    for (let tick = 0; tick < 9; tick++) {
      World.process();
      strangerAt(p, 2631, 3435);
    }
    bonzoLine(p, ["Hmm. You'd better go and take the area by the pipes then."]);
    p.moveTo(new Location(3222, 3218, 0));
    for (let tick = 0; tick < 5; tick++) World.process();
    assert.equal(retried.isRegistered(), false);
    assert.equal(sharedStranger.canBeObservedBy(p), true);
    assert.equal(quest.getStage(p), S.GARLIC);
    assert.equal(inv.getAmount(I.COINS), 5);
  });
  await t.test('garlic commits on Continue, then Pay leads from the coin box to Bonzo and the pipe spot', async () => {
    const p = actor('cntentry', S.STARTED), inv = p.getInventory(), manager = p.getDialogueManager();
    inv.add(new Item(I.GARLIC), true);
    inv.add(new Item(I.COINS, 10), true);
    stash(p);
    assert.equal(inv.getAmount(I.GARLIC), 1);
    assert.ok(manager.handleResume(193 << 16, 0));
    assert.equal(inv.getAmount(I.GARLIC), 0);
    assert.equal(p.getAttribute('fishing-contest:garlic-in-pipe'), true);
    click(p, bonzo, 'Pay');
    itemBox(p, I.COINS, 'You pay Bonzo 5 coins to enter the competition.');
    assert.equal(inv.getAmount(I.COINS), 5);
    assert.ok(manager.handleResume(193 << 16, 0));
    bonzoLine(p, ["Ok, we've got all the fishermen! It's time to roll!"]);
    assignPipeSpot(p);
    assert.ok(p.getPacketSender().isChatboxInterface(229));
    assert.equal(manager.getCurrent().getText(), 'Your fishing competition spot is now beside the pipes.');
    await drive(p);
    assert.equal(quest.getStage(p), S.GARLIC);
    click(p, bonzo, 'Pay');
    await drive(p);
    assert.equal(inv.getAmount(I.COINS), 5, 'already paid');
  });
  await t.test('an abandoned garlic box or missing garlic cannot move the stranger', () => {
    const p = actor('cntcancel', S.COMPETING);
    p.getInventory().add(new Item(I.GARLIC), true);
    stash(p);
    p.getDialogueManager().reset();
    assert.equal(p.getInventory().getAmount(I.GARLIC), 1);
    stash(p);
    p.getInventory().deleteNumber(I.GARLIC, 1);
    assert.ok(p.getDialogueManager().handleResume(193 << 16, 0));
    assert.equal(quest.getStage(p), S.COMPETING);
    assert.notEqual(p.getAttribute('fishing-contest:garlic-in-pipe'), true);
  });

  await t.test('garlic cannot roll back a reassignment, win or completion without the saved garlic flag', () => {
    for (const stage of [S.GARLIC, S.WON, S.COMPLETE]) {
      const p = actor('cntpast' + stage, stage);
      p.getInventory().add(new Item(I.GARLIC), true);
      useGarlic(p);
      assert.equal(p.getPacketSender().isChatboxInterface(193), false);
      assert.equal(p.getInventory().getAmount(I.GARLIC), 1);
      assert.equal(quest.getStage(p), stage);
    }
    const p = actor('cntchanged', S.COMPETING);
    p.getInventory().add(new Item(I.GARLIC), true);
    stash(p);
    quest.setStage(p, S.WON);
    p.getDialogueManager().handleResume(193 << 16, 0);
    assert.equal(quest.getStage(p), S.WON);
    assert.equal(p.getInventory().getAmount(I.GARLIC), 1);
    assert.notEqual(p.getAttribute('fishing-contest:garlic-in-pipe'), true);
  });

  function ticks() { for (let i = 0; i < 4; i++) World.process(); }
  function cast(p, spot) { click(p, spot, 'Bait'); ticks(); }
  /** Pay without the garlic: the coin box, two lines, the Stranger's ten-tick walk and the willow box. */
  async function payForWillow(p) {
    click(p, bonzo, 'Pay');
    for (const group of [193, 231, 231]) assert.ok(p.getDialogueManager().handleResume(group << 16, 0));
    for (let tick = 0; tick < 10; tick++) World.process();
    assert.equal(p.getDialogueManager().getCurrent().getText(), 'Your fishing competition spot is beside the willow tree.');
    await drive(p);
  }
  function bonzoLine(p, expected) {
    const current = p.getDialogueManager().getCurrent();
    const normalize = (text) => String(text).replace(/\s+/g, ' ').trim();
    assert.ok(current instanceof core.NpcDialogue, 'the active result is an NPC dialogue');
    assert.equal(current.getNpcId(), N.BONZO, 'Bonzo owns the result line');
    assert.equal(p.getPacketSender().isChatboxInterface(231), true, 'Bonzo dialogue is mounted');
    assert.ok(expected.map(normalize).includes(normalize(current.getText())), 'the complete existing Bonzo line is shown');
  }
  async function drive(p, stopAtWait = false) {
    const manager = p.getDialogueManager(), sender = p.getPacketSender();
    for (let i = 0; i < 30 && (manager.isActive() || MultiChatboxPrompt.getPending(p)); i++) {
      const prompt = MultiChatboxPrompt.getPending(p);
      if (prompt) {
        assert.equal(prompt.title, 'Select an option', 'the actor owns the native prompt');
        assert.equal(sender.isChatboxInterface(219), true, 'native prompt is mounted');
        assert.deepEqual(prompt.options, ['I have this big fish. Is it enough to win?', 'I think I might still be able to find a bigger fish.']);
        await clients.get(p).dispatch([{ type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: 1 }]);
        clients.get(p).processTurnPackets();
        continue;
      }
      const current = manager.getCurrent();
      if (current instanceof core.StatementDialogue && current.getText() === 'You wait') {
        if (stopAtWait) return;
        assert.ok(manager.handleResume(229 << 16, 0));
        for (let tick = 0; tick < 9; tick++) World.process();
        continue;
      }
      if (current instanceof core.OptionDialogue) {
        const options = current.getOptions(), index = options.findIndex((text) => /big fish/i.test(text));
        assert.equal(sender.isChatboxInterface(219), true, 'native option dialogue owns the mounted chatbox');
        assert.deepEqual(options, ['I have this big fish. Is it enough to win?', 'I think I might still be able to find a bigger fish.']);
        assert.ok(index >= 0, 'native manual hand-in offers the big-fish choice');
        assert.equal(manager.handleResume((219 << 16) | 1, index + 1), true);
      } else {
        const group = [217, 231, 229, 193].find((id) => sender.isChatboxInterface(id));
        assert.ok(group, 'current native dialogue has a mounted chatbox');
        assert.equal(manager.handleResume(group << 16, 0), true);
      }
    }
    assert.equal(manager.isActive(), false, 'native dialogue finishes');
    assert.equal(MultiChatboxPrompt.getPending(p), null, 'the actor has no pending native prompt');
  }
  World.process(); for (const npc of npcs) npc.needsPlacement = false;
  const manual = actor('cntmanual', S.GARLIC);
  const beforeCast = messages.get(manual).length;
  click(manual, pipe, 'Bait');
  const atStart = messages.get(manual).slice(beforeCast);
  ticks();
  assert.deepEqual({ atStart, all: messages.get(manual).slice(beforeCast) },
    { atStart: [], all: ['You catch a giant carp.'] }, 'only the catch is announced at the pipes');
  assert.equal(manual.getInventory().getAmount(I.RAW_GIANT_CARP), 1, 'control: actual quest Bait produces one carp');
  assert.equal(manual.getInventory().getAmount(I.RED_VINE_WORM), 9, 'control: the catch consumes bait');
  click(manual, bonzo, 'Talk-to');
  ticks(); ticks();
  assert.equal(manual.getInventory().getAmount(I.RED_VINE_WORM), 9, 'talking interrupts repeats');
  // 4562c610668e49d4937365bd039b972d t920-937: close, wait nine ticks,
  // hand over, then exchange the carp on Continue before the winner line.
  const resumeBox = async p => {
    await clients.get(p).dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: 0 }]);
    clients.get(p).processTurnPackets();
  };
  await drive(manual, true);
  assert.equal(manual.getDialogueManager().getCurrent()?.getText(), 'You wait');
  await resumeBox(manual);
  const handoverAnimations = [];
  const manualPerform = manual.performAnimation.bind(manual);
  let handoverTick = 0;
  manual.performAnimation = animation => {
    handoverAnimations.push([handoverTick, animation.getId()]);
    return manualPerform(animation);
  };
  for (handoverTick = 1; handoverTick <= 9; handoverTick++) {
    assert.equal(manual.getPacketSender().isChatboxInterface(229), false);
    World.process();
  }
  assert.deepEqual(handoverAnimations, [[9, 832]]);
  assert.equal(manual.getDialogueManager().getCurrent().getText(), 'You hand over your catch.');
  assert.ok(manual.getPacketSender().isChatboxInterface(229));
  assert.equal(manual.getInventory().getAmount(I.RAW_GIANT_CARP), 1);
  assert.equal(manual.getInventory().getAmount(I.FISHING_TROPHY), 0);
  await resumeBox(manual);
  assert.ok(manual.getPacketSender().isChatboxInterface(231));
  assert.equal(manual.getInventory().getAmount(I.RAW_GIANT_CARP), 0);
  assert.equal(manual.getInventory().getAmount(I.FISHING_TROPHY), 1);
  assert.equal(quest.getStage(manual), S.WON);
  assert.ok(manual.getDialogueManager().handleResume(231 << 16, 0));
  assert.ok(manual.getPacketSender().isChatboxInterface(193));
  await drive(manual);
  assert.equal(quest.getStage(manual), S.WON, 'control: one carp wins through Bonzo dialogue');
  assert.equal(manual.getInventory().getAmount(I.FISHING_TROPHY), 1);
  const talkBonzo = p => sendInput(p, { type: 'npc_option', index: bonzo.getIndex(), clickType: 1 });
  // 4562c610668e49d4937365bd039b972d: Talk-to at 928 does not restart the wait (920-929).
  for (const delay of [3, 8]) {
    await t.test('Bonzo Talk-to at +' + delay + ' preserves the nine-tick handover', async () => {
      const p = actor('cntwait' + delay, S.GARLIC);
      cast(p, pipe);
      click(p, bonzo, 'Talk-to');
      await drive(p, true);
      await resumeBox(p);
      const waiting = p.getDialogueManager().getCurrent();
      for (let tick = 1; tick <= 8; tick++) {
        World.process();
        if (tick === delay) await talkBonzo(p);
        assert.equal(p.getDialogueManager().getCurrent() === waiting, true, 'still waiting at +' + tick);
      }
      World.process();
      assert.equal(p.getDialogueManager().getCurrent()?.getText(), 'You hand over your catch.');
      assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 1);
      await resumeBox(p);
      assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 0);
      assert.equal(p.getInventory().getAmount(I.FISHING_TROPHY), 1);
      assert.equal(quest.getStage(p), S.WON);
    });
  }
  for (const [name, delay, interrupt] of [
    ['cntquit', 3, p => World.getPlayers().removes(p)],
    ['cntlost', 3, p => p.getInventory().deleteNumber(I.RAW_GIANT_CARP, 1)],
    ['cntdrop', 9, p => p.getInventory().deleteNumber(I.RAW_GIANT_CARP, 1)],
    ['cntnewround', 9, p => p.setAttribute('fishing-contest:round', { ...p.getAttribute('fishing-contest:round'), generation: 99 })],
    ['cntretry', 9, talkBonzo],
    ['cntwalk', 3, p => sendInput(p, { type: 'move', worldX: 2637, worldY: 3444, modifierFlags: 0 })],
  ]) {
    await t.test(name + ' cancels manual handover without a stale trophy', async () => {
      const p = actor(name, S.GARLIC);
      cast(p, pipe);
      click(p, bonzo, 'Talk-to');
      await drive(p, true);
      await resumeBox(p);
      for (let tick = 0; tick < delay; tick++) World.process();
      assert.equal(p.getPacketSender().isChatboxInterface(229), delay === 9);
      await interrupt(p);
      if (delay === 9 && name !== 'cntretry') await resumeBox(p);
      for (let tick = 0; tick < 10; tick++) World.process();
      assert.equal(p.getInventory().getAmount(I.FISHING_TROPHY), 0);
      assert.equal(quest.getStage(p), S.GARLIC);
      assert.equal(p.getPacketSender().isChatboxInterface(229), false);
      if (name === 'cntwalk') assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 1);
      if (name === 'cntretry') {
        bonzoLine(p, ['So how are you doing so far?']);
        assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 1);
        await drive(p);
        assert.equal(p.getInventory().getAmount(I.FISHING_TROPHY), 1);
        assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 0);
      }
    });
  }
  const gateAt = (id, x, y) => core.MapObjects.get(id, new Location(x, y, 0), null);
  const gateInput = (p, y) => sendInput(p, { type: 'object_option', id: y === 3441 ? 48 : 47, x: 2642, y, action: 'Open' });
  const nextGateLine = (p, group) => sendInput(p, { type: 'dialogue_continue',
    widgetId: (group << 16) | (group === 231 ? 5 : 0), childIndex: 0 });
  const gatePlayer = (name, x, y) => {
    const p = actor(name, S.STARTED);
    p.setLocation(new Location(x, y, 0));
    p.getInventory().adds(I.FISHING_PASS, 1);
    return p;
  };
  for (const y of [3441, 3442]) {
    await t.test('Morris keeps the gate closed through the pass box on row ' + y, async () => {
      const p = gatePlayer('gate' + y, 2643, y);
      const facesMorris = () => p.getPositionToFace()?.equals(new Location(2643, 3440, 0));
      const sounds = [];
      t.mock.method(p.getPacketSender(), 'sendSoundEffect', (...args) => sounds.push(args.slice(0, 3)));
      await gateInput(p, y);
      World.process();
      const current = () => p.getDialogueManager().getCurrent()?.getText();
      const closed = () => !!gateAt(47, 2642, 3442) && !!gateAt(48, 2642, 3441);
      assert.deepEqual(sounds, []);
      assert.equal(current(), 'Competition pass please.');
      assert.ok(facesMorris());
      assert.equal(closed(), true);
      assert.ok(!p.getAttribute('fishing-contest:gate-pass-shown'));
      await nextGateLine(p, 231);
      itemBox(p, I.FISHING_PASS, 'You show Morris your pass.');
      await nextGateLine(p, 193);
      assert.equal(current(), 'Move on through. Talk to Bonzo to enter the competition.');
      assert.ok(facesMorris());
      assert.equal(closed(), true);
      assert.equal(p.getLocation().getX(), 2643);
      await nextGateLine(p, 231);
      assert.ok(gateAt(49, 2643, 3442) && gateAt(50, 2644, 3442));
      assert.ok(gateAt(38848, 2642, 3441) && gateAt(38848, 2642, 3442));
      assert.equal(p.getInventory().getAmount(I.FISHING_PASS), 1);
      assert.equal(p.getAttribute('fishing-contest:gate-pass-shown'), true);
      assert.equal(core.RegionManager.canMove(2643, y, 2642, y, 0, 1, 1), false, 'the shared doorway still blocks ordinary movement');
      World.process();
      assert.ok(p.getLocation().equals(new Location(2642, y, 0)));
      assert.equal(closed(), false);
      World.process();
      assert.equal(closed(), true);
      assert.deepEqual(sounds.filter(([id]) => id === 67), [[67, 0, 0]]);
    });
  }
  await t.test('two entrants can finish during one opening without admitting a bystander', async () => {
    const first = gatePlayer('gatefirst', 2643, 3441);
    const second = gatePlayer('gatesecond', 2643, 3442);
    const bystander = actor('gateother', S.STARTED);
    bystander.setLocation(new Location(2643, 3441, 0));
    for (const p of [first, second]) {
      await gateInput(p, p.getLocation().getY());
      World.process();
      await nextGateLine(p, 231);
      await nextGateLine(p, 193);
    }
    await nextGateLine(first, 231);
    await nextGateLine(second, 231);
    await sendInput(bystander, { type: 'move', worldX: 2642, worldY: 3441, modifierFlags: 0 });
    World.process();
    assert.equal(first.getLocation().getX(), 2642);
    assert.equal(second.getLocation().getX(), 2642);
    assert.ok(bystander.getLocation().getX() >= 2643);
    World.process();
    assert.ok(gateAt(47, 2642, 3442) && gateAt(48, 2642, 3441));
    assert.ok(!bystander.getAttribute('fishing-contest:gate-pass-shown'));
  });
  await t.test('a distant gate click waits for arrival and walking away cancels the pass box', async () => {
    const p = gatePlayer('gateroute', 2646, 3441);
    await gateInput(p, 3441);
    assert.equal(p.getDialogueManager().isActive(), false);
    assert.ok(!p.getAttribute('fishing-contest:gate-pass-shown'));
    for (let i = 0; i < 6; i++) World.process();
    assert.equal(p.getDialogueManager().getCurrent()?.getText(), 'Competition pass please.');
    await nextGateLine(p, 231);
    itemBox(p, I.FISHING_PASS, 'You show Morris your pass.');
    await sendInput(p, { type: 'move', worldX: 2645, worldY: 3441, modifierFlags: 0 });
    await nextGateLine(p, 193);
    for (let i = 0; i < 3; i++) World.process();
    assert.equal(p.getDialogueManager().isActive(), false);
    assert.ok(!p.getAttribute('fishing-contest:gate-pass-shown'));
    assert.ok(gateAt(48, 2642, 3441));
    assert.equal(p.getInventory().getAmount(I.FISHING_PASS), 1);
  });
  await t.test('switching leaves repeats the question, and losing the pass before the last Continue prevents entry', async () => {
    const p = gatePlayer('gateswitch', 2643, 3442);
    await gateInput(p, 3442);
    World.process();
    assert.equal(p.getDialogueManager().getCurrent()?.getText(), 'Competition pass please.');
    await gateInput(p, 3441);
    for (let i = 0; i < 3; i++) World.process();
    assert.ok(p.getLocation().equals(new Location(2643, 3441, 0)));
    assert.equal(p.getDialogueManager().getCurrent()?.getText(), 'Competition pass please.');
    await nextGateLine(p, 231);
    itemBox(p, I.FISHING_PASS, 'You show Morris your pass.');
    await nextGateLine(p, 193);
    p.getInventory().deleteNumber(I.FISHING_PASS, 1);
    await nextGateLine(p, 231);
    World.process();
    assert.ok(!p.getAttribute('fishing-contest:gate-pass-shown'));
    assert.ok(gateAt(48, 2642, 3441));
    assert.equal(p.getLocation().getX(), 2643);
    await gateInput(p, 3441);
    World.process();
    // Without the pass he offers his own answers in place of the box.
    await nextGateLine(p, 231);
    assert.deepEqual(MultiChatboxPrompt.getPending(p)?.options, ["I don't have one of them.", 'What do I need that for?']);
    assert.ok(gateAt(48, 2642, 3441));
  });
  await t.test('a player can leave the field without a pass or a conversation', async () => {
    const p = actor('gateexit', S.WON);
    p.setLocation(new Location(2642, 3441, 0));
    await gateInput(p, 3441);
    for (let i = 0; i < 4; i++) World.process();
    assert.ok(p.getLocation().equals(new Location(2643, 3441, 0)));
    assert.equal(p.getDialogueManager().isActive(), false);
    assert.ok(gateAt(48, 2642, 3441));
  });
  await t.test('a step holds animation 622 one tick before the two-tick wait', () => {
    const p = actor('cntarrival', S.GARLIC);
    const movement = p.getMovementQueue();
    const stepped = movement.steppedThisWorldCycle;
    movement.steppedThisWorldCycle = () => true;
    try { click(p, pipe, 'Bait'); } finally { movement.steppedThisWorldCycle = stepped; }
    World.process(); World.process();
    assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 0);
    World.process();
    assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 1);
    p.stopAction();
  });
  await t.test('interruptions stop pipe repeats without spending another worm', () => {
    for (const [name, interrupt] of [
      ['cntwalk', p => p.setLocation(new Location(2637, 3444, 0))],
      ['cntstop', p => p.stopAction()],
      ['cntrod', p => p.getInventory().deleteNumber(I.FISHING_ROD, 1)],
    ]) {
      const p = actor(name, S.GARLIC);
      cast(p, pipe);
      interrupt(p);
      ticks(); ticks();
      assert.equal(p.getInventory().getAmount(I.RED_VINE_WORM), 9, name);
      assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 1, name);
    }
  });
  const listener = new NPCOptionPacketListener();
  for (const [name, change, refusal] of [
    ['cntlow', p => p.getSkillManager().setCurrentLevel(Skill.FISHING, 9, true),
      'You need a Fishing level of at least 10 to fish here.'],
    ['cntnorod', p => p.getInventory().deleteNumber(I.FISHING_ROD, 1),
      'You need a fishing rod to fish here.'],
    ['cntnobait', p => p.getInventory().deleteNumber(I.RED_VINE_WORM, 9),
      'You do not have the required bait.'],
    ['cntfull', p => p.getInventory().add(new Item(I.FISHING_ROD, p.getInventory().getFreeSlots()), true),
      'Not enough space in your inventory.'],
  ]) {
    await t.test('Bait during a repeat immediately reports: ' + refusal, () => {
      const p = actor(name, S.GARLIC), inv = p.getInventory();
      const bait = pipe.getCurrentDefinition(p).getActions().indexOf('Bait') + 1;
      listener.executeOption(p, pipe.getIndex(), bait);
      ticks();
      assert.equal(inv.getAmount(I.RAW_GIANT_CARP), 1);
      change(p);
      const worms = inv.getAmount(I.RED_VINE_WORM), before = messages.get(p).length;
      listener.executeOption(p, pipe.getIndex(), bait);
      assert.deepEqual(messages.get(p).slice(before), [refusal]);
      assert.equal(p.getAnimation()?.getId(), core.Animation.DEFAULT_RESET_ANIMATION.getId());
      ticks(); ticks();
      assert.equal(inv.getAmount(I.RAW_GIANT_CARP), 1);
      assert.equal(inv.getAmount(I.RED_VINE_WORM), worms);
      assert.deepEqual(messages.get(p).slice(before), [refusal]);
    });
  }
  for (const restoreSpace of [false, true]) {
    await t.test('a refused willow retry cancels the original cast, restoreSpace=' + restoreSpace, () => {
      const p = actor(restoreSpace ? 'cntspace' : 'cntpacked', S.COMPETING), inv = p.getInventory();
      p.setLocation(new Location(2639, 3446, 0));
      const bait = willow.getCurrentDefinition(p).getActions().indexOf('Bait') + 1;
      listener.executeOption(p, willow.getIndex(), bait);
      World.process();
      assert.equal(messages.get(p).at(-1), 'You begin to fish..');
      inv.add(new Item(I.FISHING_ROD, inv.getFreeSlots()), true);
      const before = messages.get(p).length;
      listener.executeOption(p, willow.getIndex(), bait);
      if (restoreSpace) inv.deleteNumber(I.FISHING_ROD, 1);
      ticks();
      assert.deepEqual(messages.get(p).slice(before), ['Not enough space in your inventory.']);
      assert.equal(inv.getAmount(I.RAW_SARDINE), 0);
      assert.equal(inv.getAmount(I.RED_VINE_WORM), 10);
    });
  }
  await t.test('restoring bait in the refusal tick starts a fresh pipe cast', () => {
    const p = actor('cntrestore', S.GARLIC), inv = p.getInventory();
    const bait = pipe.getCurrentDefinition(p).getActions().indexOf('Bait') + 1;
    const clickPipe = () => listener.executeOption(p, pipe.getIndex(), bait);
    clickPipe(); ticks();
    inv.deleteNumber(I.RED_VINE_WORM, 9);
    clickPipe();
    assert.equal(messages.get(p).at(-1), 'You do not have the required bait.');
    inv.add(new Item(I.RED_VINE_WORM, 1), true);
    clickPipe();
    World.process(); World.process();
    assert.equal(inv.getAmount(I.RAW_GIANT_CARP), 2);
    p.stopAction();
  });
  await t.test('a refusal cancels a fishing animation held on arrival', () => {
    const p = actor('cnthold', S.GARLIC), movement = p.getMovementQueue();
    const stepped = movement.steppedThisWorldCycle;
    movement.steppedThisWorldCycle = () => true;
    try { click(p, pipe, 'Bait'); } finally { movement.steppedThisWorldCycle = stepped; }
    p.getInventory().deleteNumber(I.FISHING_ROD, 1);
    click(p, pipe, 'Bait');
    const generation = p.getAnimationGeneration();
    World.process();
    assert.equal(p.getAnimationGeneration(), generation, 'no late fishing animation');
  });
  for (const arrival of [false, true]) {
    await t.test('a refusal preserves a replacement animation, arrival=' + arrival, () => {
      const p = actor(arrival ? 'cntstepanim' : 'cntanim', S.GARLIC);
      if (arrival) {
        const movement = p.getMovementQueue(), stepped = movement.steppedThisWorldCycle;
        movement.steppedThisWorldCycle = () => true;
        try { click(p, pipe, 'Bait'); } finally { movement.steppedThisWorldCycle = stepped; }
      } else {
        cast(p, pipe);
      }
      p.performAnimation(new core.Animation(830));
      p.getInventory().deleteNumber(I.FISHING_ROD, 1);
      click(p, pipe, 'Bait');
      assert.equal(p.getAnimation()?.getId(), 830);
    });
  }
  for (const replaceAfter of [false, true]) {
    await t.test('held cast refusal preserves 830 across sync, replaceAfter=' + replaceAfter, () => {
      const p = actor(replaceAfter ? 'cntlater' : 'cntearlier', S.GARLIC);
      const movement = p.getMovementQueue(), stepped = movement.steppedThisWorldCycle;
      if (!replaceAfter) p.performAnimation(new core.Animation(830));
      movement.steppedThisWorldCycle = () => true;
      try { click(p, pipe, 'Bait'); } finally { movement.steppedThisWorldCycle = stepped; }
      if (replaceAfter) p.performAnimation(new core.Animation(830));
      const generation = p.getAnimationGeneration();
      if (replaceAfter) World.process();
      p.getInventory().deleteNumber(I.FISHING_ROD, 1);
      click(p, pipe, 'Bait');
      World.process();
      assert.equal(p.getAnimationGeneration(), generation, 'neither a reset nor a late 622');
    });
  }
  for (const [name, retry] of [
    ['cnt357', tick => [3, 5, 7].includes(tick)],
    ['cnteven', tick => tick % 2 === 0],
    ['cntalways', () => true],
  ]) {
    await t.test(name + ' repeated Bait preserves the original catch ticks', () => {
      const p = actor(name, S.GARLIC);
      const bait = pipe.getCurrentDefinition(p).getActions().indexOf('Bait') + 1;
      const reclick = () => listener.executeOption(p, pipe.getIndex(), bait);
      const landings = [];
      reclick();
      for (let tick = 1; tick <= 21; tick++) {
        World.process();
        if (p.getInventory().getAmount(I.RAW_GIANT_CARP) > landings.length) landings.push(tick);
        if (tick < 21 && retry(tick)) reclick();
      }
      assert.deepEqual(landings, [2, 8, 14]);
      assert.equal(p.getInventory().getAmount(I.RED_VINE_WORM), 7);
      bonzoLine(p, ["Okay folks, time's up! Let's see who caught the biggest fish!"]);
    });
  }
  await t.test('a cancelled repeat from a previous tick cannot delay a fresh Bait', () => {
    const p = actor('cntrecast', S.GARLIC);
    cast(p, pipe);
    p.getMovementQueue().walkToReset();
    World.process();
    click(p, pipe, 'Bait');
    World.process();
    assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 1);
    World.process();
    assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 2);
    p.stopAction();
  });
  await t.test('duplicate clicks and interrupted results cannot create extra fish or trophies', async () => {
    const p = actor('cntdupe', S.GARLIC);
    click(p, pipe, 'Bait'); click(p, pipe, 'Bait');
    for (let i = 0; i < 21; i++) World.process();
    assert.equal(p.getInventory().getAmount(I.RED_VINE_WORM), 7);
    assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), 3);
    p.getDialogueManager().reset();
    click(p, pipe, 'Bait');
    assert.ok(p.getDialogueManager().handleResume(231 << 16, 0));
    for (let tick = 0; tick < 12; tick++) World.process();
    p.getInventory().deleteNumber(I.RAW_GIANT_CARP, 3);
    assert.ok(p.getDialogueManager().handleResume(229 << 16, 0));
    assert.equal(p.getInventory().getAmount(I.FISHING_TROPHY), 0);
    assert.equal(quest.getStage(p), S.GARLIC);
  });
  for (const [name, delay, interrupt] of [
    ['cntwalkaway', 3, p => p.getMovementQueue().requestWalk(new Location(2638, 3444, 0))],
    ['cntpause', 9, p => p.stopAction()],
    ['cntlogout', 8, p => World.getPlayers().removes(p)],
    ['cntnocarp', 7, p => p.getInventory().deleteNumber(I.RAW_GIANT_CARP, 3)],
    ['cntstage', 7, p => quest.setStage(p, S.WON)],
  ]) {
    await t.test(name + ' interrupts the handover without settling it', () => {
      const p = actor(name, S.GARLIC);
      p.setLocation(new Location(2638, 3444, 0));
      click(p, pipe, 'Bait');
      for (let tick = 0; tick < 21; tick++) World.process();
      const previousTasks = new Set(tasks);
      assert.ok(p.getDialogueManager().handleResume(231 << 16, 0));
      for (let tick = 0; tick < delay; tick++) World.process();
      assert.equal(p.getLocation().getY(), Math.max(3437, 3444 - delay));
      const pending = [...tasks].filter(task => !previousTasks.has(task) && task.isRunning() && task.key === p.getIndex());
      assert.equal(pending.length, 1);
      interrupt(p);
      if (name === 'cntlogout') assert.equal(pending[0].isRunning(), false);
      for (let tick = 0; tick < 12; tick++) World.process();
      assert.equal(p.getPacketSender().isChatboxInterface(229), false);
      assert.equal(p.getInventory().getAmount(I.FISHING_TROPHY), 0);
      assert.equal(p.getInventory().getAmount(I.RAW_GIANT_CARP), name === 'cntnocarp' ? 0 : 3);
      if (name === 'cntwalkaway') {
        click(p, pipe, 'Bait');
        assert.ok(p.getDialogueManager().handleResume(231 << 16, 0));
        for (let tick = 0; tick < 10; tick++) World.process();
        assert.ok(p.getDialogueManager().handleResume(229 << 16, 0));
        assert.equal(p.getInventory().getAmount(I.FISHING_TROPHY), 1);
        assert.equal(p.getInventory().getAmount(I.RED_VINE_WORM), 7);
      }
    });
  }
  const winner = actor('cntwinner', S.GARLIC);
  winner.setRunning(true);
  winner.setLocation(new Location(2638, 3444, 0));
  // Normal-world rev 243, 3c2b27edff574d7d80fbd9f9d85d1f32, relative to animation 622 at 5139.
  const sounds = [];
  const sender = winner.getPacketSender(), sendSound = sender.sendSoundEffect.bind(sender);
  let elapsed = 0;
  sender.sendSoundEffect = (...args) => {
    if (args[0] === 1567) sounds.push([elapsed, ...args]);
    return sendSound(...args);
  };
  const flags = [], faces = [];
  const destination = sender.sendDestination.bind(sender);
  sender.sendDestination = (x, y) => {
    flags.push([x, y]);
    return destination(x, y);
  };
  const face = winner.forcePositionToFace.bind(winner);
  winner.forcePositionToFace = tile => {
    faces.push([tile.getX(), tile.getY()]);
    return face(tile);
  };
  click(winner, pipe, 'Bait');
  for (elapsed = 1; elapsed <= 21; elapsed++) {
    World.process();
    if (elapsed === 15 || elapsed === 20) {
      winner.getMovementQueue().walkToReset();
      click(winner, pipe, 'Bait');
    }
    const caught = [2, 8, 14].filter(tick => tick <= elapsed).length;
    assert.equal(winner.getInventory().getAmount(I.RAW_GIANT_CARP), caught, `carp at +${elapsed}`);
    assert.equal(winner.getInventory().getAmount(I.RED_VINE_WORM), 10 - caught);
    assert.equal(winner.getDialogueManager().isActive(), elapsed === 21);
    assert.equal(quest.getStage(winner), S.GARLIC);
  }
  assert.deepEqual(sounds, [[20, 1567, 1, 0]]);
  bonzoLine(winner, ["Okay folks, time's up! Let's see who caught the biggest fish!"]);
  assert.deepEqual(faces, [[2641, 3437]]);
  flags.length = 0;
  await clients.get(winner).dispatch([{ type: 'dialogue_continue', widgetId: (231 << 16) | 5, childIndex: 0 }]);
  clients.get(winner).processTurnPackets();
  assert.deepEqual(flags.at(-1), [0, 0], 'the scripted walk clears the flag');
  // 680ffe9f6eb74e66b30e63dae54e657b t3344-3354, from the east pipe tile.
  assert.equal(sender.isChatboxInterface(229), false, 'no handover at the pipe');
  const animations = [];
  const perform = winner.performAnimation.bind(winner);
  winner.performAnimation = animation => {
    animations.push([elapsed, animation.getId()]);
    return perform(animation);
  };
  for (elapsed = 1; elapsed <= 10; elapsed++) {
    World.process();
    assert.deepEqual([winner.getLocation().getX(), winner.getLocation().getY()],
      [2639, Math.max(3437, 3444 - elapsed)], 'walk one tile per tick, then wait');
    assert.equal(sender.isChatboxInterface(229), elapsed === 10);
  }
  assert.deepEqual(animations, [[10, 832]]);
  assert.deepEqual(faces, [[2641, 3437], [2641, 3437]]);
  assert.deepEqual(flags.slice(-2), [[0, 0], [0, 0]], 'flag clears on departure and arrival');
  assert.equal(winner.getInventory().getAmount(I.RAW_GIANT_CARP), 3);
  assert.equal(winner.getInventory().getAmount(I.FISHING_TROPHY), 0);
  await clients.get(winner).dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: 0 }]);
  clients.get(winner).processTurnPackets();
  assert.deepEqual(faces, [[2641, 3437], [2641, 3437], [2641, 3437]]);
  assert.equal(winner.getInventory().getAmount(I.RAW_GIANT_CARP), 0);
  assert.equal(quest.getStage(winner), S.WON);
  assert.equal(winner.getInventory().getAmount(I.FISHING_TROPHY), 1);
  bonzoLine(winner, ["We have a new winner! The heroic-looking person who was fishing by the pipes has caught the biggest carp I've seen since Grandpa Jack used to compete!"]);
  await drive(winner);
  assert.equal(winner.getInventory().getAmount(I.RAW_GIANT_CARP), 0, 'result replay does not hand over fish twice');
  assert.equal(winner.getInventory().getAmount(I.FISHING_TROPHY), 1, 'result replay awards no second trophy');
  cast(winner, pipe);
  assert.equal(winner.getInventory().getAmount(I.RED_VINE_WORM), 7, 'a won round cannot consume a fourth worm');
  const stale = actor('conteststale', S.GARLIC);
  cast(stale, pipe);
  click(stale, pipe, 'Bait');
  click(stale, bonzo, 'Talk-to'); await drive(stale); ticks();
  assert.equal(quest.getStage(stale), S.WON, 'manual win closes the round');
  assert.equal(stale.getInventory().getAmount(I.RED_VINE_WORM), 9, 'pre-win queued cast cannot consume bait later');
  assert.equal(stale.getInventory().getAmount(I.RAW_GIANT_CARP), 0, 'pre-win queued cast cannot award a later fish');
  const loser = actor('contestloser', S.COMPETING);
  loser.getInventory().add(new Item(I.RAW_SARDINE, 2), true);
  const beforeWillow = messages.get(loser).length;
  cast(loser, willow);
  assert.deepEqual(messages.get(loser).slice(beforeWillow), ['You begin to fish..', 'You catch a raw sardine.'],
    'the separate willow spot keeps its existing messages');
  cast(loser, willow);
  click(loser, willow, 'Bait'); click(loser, willow, 'Bait'); ticks();
  assert.equal(loser.getInventory().getAmount(I.RED_VINE_WORM), 7, 'the queued fourth cast cannot consume bait');
  assert.equal(loser.getInventory().getAmount(I.RAW_SARDINE), 2, 'automatic loss hands over no more than round fish');
  bonzoLine(loser, ['And the winner is... The stranger in black!', 'And the winner is... local favourite - Big Dave!']);
  await drive(loser);
  assert.equal(loser.getInventory().getAmount(I.RAW_SARDINE), 2, 'loss replay does not hand over another fish');
  const worms = loser.getInventory().getAmount(I.RED_VINE_WORM);
  cast(loser, willow);
  assert.equal(loser.getInventory().getAmount(I.RED_VINE_WORM), worms, 'closed round cannot catch a fourth fish');
  const guidance = "Your fishing round has ended. Use Bonzo's Pay option to start another round.";
  await t.test('a closed round explains its actual re-entry route', async () => {
    assert.equal(messages.get(loser).at(-1), guidance, 'closed Bait explains the real re-entry option');
    const closedRound = structuredClone(loser.getAttribute('fishing-contest:round'));
    click(loser, bonzo, 'Talk-to');
    assert.equal(messages.get(loser).at(-1), guidance, 'closed Talk also explains re-entry');
    assert.deepEqual(loser.getAttribute('fishing-contest:round'), closedRound, 'talking alone does not reopen or debit');
    assert.equal(loser.getInventory().getAmount(I.COINS), 0);
  });
  click(loser, bonzo, 'Pay');
  bonzoLine(loser, ["You've already paid, you don't need to pay me again!"]);
  await drive(loser);
  cast(loser, willow);
  assert.equal(loser.getInventory().getAmount(I.RAW_SARDINE), 3, 'existing Pay route reopens a lost round');

  await t.test('manual regular-fish loss closes before a queued cast', async () => {
  const mixed = actor('cntmixed', S.GARLIC);
  cast(mixed, willow); cast(mixed, pipe);
  click(mixed, pipe, 'Bait'); // a cast queued before the manual loss
  click(mixed, bonzo, 'Talk-to'); await drive(mixed); ticks();
  assert.equal(quest.getStage(mixed), S.GARLIC, 'manual regular-fish result loses, even with a carp');
  assert.equal(mixed.getInventory().getAmount(I.RAW_SARDINE), 0, 'manual regular result consumes one sardine');
  assert.equal(mixed.getInventory().getAmount(I.RAW_GIANT_CARP), 1, 'manual regular-first result preserves the carp');
  assert.equal(mixed.getInventory().getAmount(I.RED_VINE_WORM), 8, 'queued cast cannot finish after manual loss');
  click(mixed, pipe, 'Bait'); ticks();
  assert.equal(messages.get(mixed).at(-1), guidance, 'manual loss also requires re-entry');
  click(mixed, bonzo, 'Pay'); await drive(mixed);
  click(mixed, bonzo, 'Talk-to'); await drive(mixed);
  assert.equal(quest.getStage(mixed), S.WON, 'preserved carp can be handed in after re-entry');
  assert.equal(mixed.getInventory().getAmount(I.RAW_GIANT_CARP), 0);
  assert.equal(mixed.getInventory().getAmount(I.FISHING_TROPHY), 1, 'manual hand-in awards one trophy');
  });

  await t.test('a fresh paid entry resets old round and queued work', async () => {
  const reset = actor('cntreset', S.COMPETING);
  cast(reset, willow);
  click(reset, willow, 'Bait'); // stale work from the previous round
  quest.setStage(reset, S.STARTED); // explicit admin/debug stage reset, not normal quest progression
  reset.getInventory().add(new Item(I.COINS, 5), true);
  await payForWillow(reset); ticks();
  assert.equal(reset.getInventory().getAmount(I.COINS), 0, 'fresh entry takes the actual fee');
  assert.equal(reset.getInventory().getAmount(I.RED_VINE_WORM), 9, 'fresh entry invalidates the old pending cast');
  assert.equal(reset.getInventory().getAmount(I.RAW_SARDINE), 1, 'no stale fish is awarded after entry');
  cast(reset, willow); cast(reset, willow); cast(reset, willow);
  assert.equal(reset.getInventory().getAmount(I.RAW_SARDINE), 1, 'fresh paid entry starts a full new round');
  await drive(reset);
  });

  await t.test('a fresh paid entry clears an already-closed round', async () => {
  const closed = actor('cntclosed', S.COMPETING);
  cast(closed, willow); cast(closed, willow); cast(closed, willow);
  assert.equal(closed.getAttribute('fishing-contest:round').closed, true, 'the actual three-catch loss closed the round');
  await drive(closed);
  quest.setStage(closed, S.STARTED); // model an admin/debug reset of the quest stage
  closed.getInventory().add(new Item(I.COINS, 5), true);
  await payForWillow(closed);
  assert.equal(closed.getInventory().getAmount(I.COINS), 0, 'the new entry fee is paid');
  cast(closed, willow);
  assert.equal(closed.getInventory().getAmount(I.RAW_SARDINE), 1, 'paid entry reopens the formerly closed round');
  assert.equal(closed.getInventory().getAmount(I.RED_VINE_WORM), 6, 'the new cast consumes one worm');
  });

  await t.test('round survives a serialized save and logout cancels the queued cast', async () => {
  // A real logout cancels the index-keyed pending cast. Serialize the actual
  // PlayerSave through the existing JSON codec, then restore it to a new actor.
  const savedPlayer = actor('cntpersist', S.GARLIC);
  cast(savedPlayer, pipe);
  const previousTasks = new Set(tasks);
  click(savedPlayer, pipe, 'Bait');
  const pending = [...tasks].filter((task) => !previousTasks.has(task) && task.key === savedPlayer.getIndex() && task.isRunning());
  assert.equal(pending.length, 1, 'the old player owns an active queued cast before logout');
  assert.equal(World.getPlayers().removes(savedPlayer), true, 'native World removal runs logout');
  assert.equal(savedPlayer.isRegistered(), false);
  assert.ok(pending.every((task) => !task.isRunning()), 'real logout cancels the queued cast');
  let codec;
  require('../plugins/persistence/JsonPlayerPersistence.plugin').register({
    getSkillManager: () => SkillManager, setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
  const snapshot = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(savedPlayer), codec.replacer.bind(codec)), codec.reviver.bind(codec));
  assert.equal(snapshot.attributes['fishing-contest:round'].catches, 1, 'actual saved round contains the first catch');
  const reloaded = actor('cntpersist', null, codec.hydratePlayerSave(snapshot));
  PluginManager.emitPlayerLogin({ player: reloaded, username: reloaded.getUsername(), isNewAccount: false });
  reloaded.needsPlacement = false;
  assert.equal(quest.getStage(reloaded), S.GARLIC, 'quest stage survives the save codec');
  assert.equal(reloaded.getAttribute('fishing-contest:round').catches, 1, 'round progress survives the save codec');
  ticks();
  assert.equal(reloaded.getInventory().getAmount(I.RED_VINE_WORM), 9, 'old queued cast does not affect the reloaded actor');
  assert.equal(reloaded.getInventory().getAmount(I.RAW_GIANT_CARP), 1);
  click(reloaded, pipe, 'Bait');
  for (let tick = 0; tick < 15; tick++) World.process();
  assert.ok(reloaded.getDialogueManager().handleResume(231 << 16, 0));
  for (let tick = 0; tick < 12; tick++) World.process();
  await drive(reloaded);
  assert.equal(quest.getStage(reloaded), S.WON, 'the restored third catch finishes the round');
  assert.equal(reloaded.getInventory().getAmount(I.FISHING_TROPHY), 1);
  await drive(reloaded);
  });

  async function finishInput(p, ...packets) {
    const client = clients.get(p);
    await client.dispatch(packets);
    client.processTurnPackets();
  }
  async function returnTrophy(p, dwarf, lose = false) {
    p.getInventory().add(new Item(I.FISHING_TROPHY), true);
    await finishInput(p, { type: 'npc_option', index: dwarf.getIndex(), clickType: 1 });
    World.process();
    for (let i = 0; i < 8; i++) {
      const group = p.getPacketSender().getChatboxGroupId();
      const last = /shiny and gold/.test(p.getDialogueManager().getCurrent()?.getText?.());
      assert.ok([217, 231].includes(group), String(group));
      if (last && lose) p.getInventory().deleteNumber(I.FISHING_TROPHY, 1);
      await finishInput(p, { type: 'dialogue_continue', widgetId: group << 16, childIndex: -1 });
      if (last) return;
    }
    assert.fail('did not reach the trophy hand-in');
  }
  const finishVestri = makeNpc(N.VESTRI, 2636, 3446);
  const finishAustri = makeNpc(N.AUSTRI, 2637, 3444);
  // Normal rev 243: 4562c610 t1003–1005 and 3c2b27ed t5335–5367.
  for (const [dwarf, groupId, childId, delay] of [[finishVestri, 153, 16, 2], [finishAustri, 983, 14, 31]]) {
    await t.test('the dwarf waits for dismissal via ' + groupId, async () => {
      const p = actor('cntend' + groupId, S.WON);
      const sender = p.getPacketSender();
      const jingle = t.mock.method(sender, 'sendJingle');
      const model = t.mock.method(sender, 'sendItemOnInterfaces');
      const position = t.mock.method(sender, 'sendInterfacePosition');
      const labels = t.mock.method(sender, 'sendString');
      await returnTrophy(p, dwarf);
      assert.equal(quest.getStage(p), S.COMPLETE);
      assert.equal(p.getInventory().getAmount(I.FISHING_TROPHY), 0);
      assert.equal(p.getInterfaceId(), 153, p.getDialogueManager().getCurrent()?.getText?.());
      assert.ok(sender.isChatboxInterface(983));
      assert.ok(jingle.mock.calls.some(c => c.arguments[0] === 152));
      assert.ok(model.mock.calls.some(c => c.arguments[0] === ((153 << 16) | 5) && c.arguments[1] === 26 && c.arguments[2] === 400));
      assert.ok(position.mock.calls.some(c => c.arguments[0] === ((153 << 16) | 5) && c.arguments[1] === 78 && c.arguments[2] === 128));
      for (const [i, line] of ['1 Quest Point', '2,437 Fishing XP', 'Access to the White Wolf', 'Mountain Tunnel'].entries()) {
        assert.ok(labels.mock.calls.some(c => c.arguments[1] === ((153 << 16) | (9 + i)) && c.arguments[0] === line), line);
      }
      for (let i = 0; i < delay; i++) World.process();
      assert.equal(p.getInterfaceId(), 153);
      assert.equal(sender.isChatboxInterface(231), false);
      await finishInput(p, { type: 'interface_close' }, { type: 'widget_action', groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1 });
      World.process();
      assert.match(p.getDialogueManager().getCurrent()?.getText?.() ?? '', /done us proud/);
      await finishInput(p, { type: 'dialogue_continue', widgetId: 231 << 16, childIndex: -1 });
      assert.match(p.getDialogueManager().getCurrent()?.getText?.() ?? '', /In where/);
      assert.equal(p.getAttribute('quest.points'), 1);
    });
  }
  await t.test('a missing trophy at Continue cannot finish the quest', async () => {
    const p = actor('cntlostend', S.WON);
    await returnTrophy(p, finishVestri, true);
    assert.equal(quest.getStage(p), S.WON);
    assert.notEqual(p.getInterfaceId(), 153);
    assert.ok(!p.getAttribute('quest.points'));
  });

  for (const [groupId, childId] of [[153, 16], [983, 14]]) {
    await t.test('button alone dismisses the reward screen via ' + groupId, async () => {
      const p = actor('cntbtn' + groupId, S.WON);
      await returnTrophy(p, finishVestri);
      await finishInput(p, { type: 'widget_action', groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1 });
      assert.match(p.getDialogueManager().getCurrent()?.getText?.() ?? '', /done us proud/);
      assert.equal(p.getInterfaceId(), -1);
    });
  }
  await t.test('a delayed scroll button after IF_CLOSE cannot dismiss the resumed line', async () => {
    const p = actor('cntsplit', S.WON);
    await returnTrophy(p, finishVestri);
    await finishInput(p, { type: 'interface_close' });
    World.process();
    assert.match(p.getDialogueManager().getCurrent()?.getText?.() ?? '', /done us proud/);
    await finishInput(p, { type: 'widget_action', groupId: 153, childId: 16, widgetId: (153 << 16) | 16, buttonNum: 1 });
    assert.match(p.getDialogueManager().getCurrent()?.getText?.() ?? '', /done us proud/);
  });
  await t.test("the web client's IF_CLOSE after the scroll's button cannot dismiss the resumed line, a later one can (#8301)", async () => {
    for (const split of [false, true]) {
      const p = actor('cntweb' + split, S.WON);
      await returnTrophy(p, finishVestri);
      const button = { type: 'widget_action', groupId: 153, childId: 16, widgetId: (153 << 16) | 16, buttonNum: 1 };
      if (split) {
        await finishInput(p, button);
        await finishInput(p, { type: 'interface_close' });
      } else await finishInput(p, button, { type: 'interface_close' });
      assert.match(p.getDialogueManager().getCurrent()?.getText?.() ?? '', /done us proud/);
      await finishInput(p, { type: 'interface_close' });
      assert.equal(p.getDialogueManager().isActive(), false, 'Esc still closes the talk');
    }
  });
  await t.test('teleporting off the scroll does not reopen dialogue mid-spell', async () => {
    const p = actor('cntendtele', S.WON);
    await returnTrophy(p, finishVestri);
    core.TeleportHandler.teleport(p, new Location(3222, 3218, 0), core.TeleportType.NORMAL, false);
    assert.ok(p.isTeleportingReturn());
    World.process();
    assert.equal(p.getDialogueManager().isActive(), false);
    assert.equal(p.getInterfaceId(), -1);
    assert.equal(p.getAttribute('quest.points'), 1);
  });
  await t.test('logout on the reward screen cannot replay the hand-in', async () => {
    const p = actor('cntendquit', S.WON);
    await returnTrophy(p, finishVestri);
    World.getPlayers().removes(p);
    World.process();
    assert.equal(p.isRegistered(), false);
    assert.equal(p.getDialogueManager().isActive(), false);
    assert.equal(p.getAttribute('quest.points'), 1);
    assert.equal(p.getInventory().getAmount(I.FISHING_TROPHY), 0);
  });
  await t.test('walking away closes the scroll without starting a remote conversation', async () => {
    const p = actor('cntendwalk', S.WON);
    await returnTrophy(p, finishVestri);
    await finishInput(p, { type: 'move', worldX: 2637, worldY: 3444, modifierFlags: 0 });
    World.process();
    assert.equal(p.getInterfaceId(), -1);
    assert.equal(p.getDialogueManager().isActive(), false);
    assert.equal(quest.getStage(p), S.COMPLETE);
  });
  assert.deepEqual(errors, [], 'real quest and tasks do not report hidden errors');
});
