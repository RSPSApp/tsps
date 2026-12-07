// From server/: node --test tests/qh-f2p-basics-parity.test.cjs
// QH f2p-basics: Cook's Assistant, Doric's Quest, Sheep Shearer, Imp Catcher.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
require(root + '/dist/Server').Server.installProductionPathResolver();
const core = require(root + '/dist/plugins/PluginManager').PluginManager.getCoreApi();
const transcripts = require(root + '/data/definitions/npc-dialogues.json');
const noop = () => {};

before(async () => {
  const { CachePipeline } = require(root + '/dist/game/cache/CachePipeline');
  const { NpcDefinitionLoader } = require(root + '/dist/game/definition/loader/impl/NpcDefinitionLoader');
  await CachePipeline.initialize(root);
  new NpcDefinitionLoader().load();
});

function player(items = [], attrs = [], skillLevel = 99) {
  const attributes = new Map(attrs), inventory = new Map(items);
  const packet = new Proxy({
    sendInterfaceRemoval() { p.manager?.reset(); p.prompt = null; return packet; },
  }, { get: (target, key) => target[key] ?? (() => packet) });
  const p = {
    getAttribute: key => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({
      getAmount: id => inventory.get(id) ?? 0,
      contains: id => inventory.has(id),
      isFull: () => false,
      getFreeSlots: () => 28,
      getItems: () => [],
      getValidItems: () => [],
      adds: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) + amount),
      deleteNumber: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
    }),
    getEquipment: () => ({ get: () => null, getAmount: () => 0 }),
    getSkillManager: () => ({
      getCurrentLevel: () => skillLevel,
      getMaxLevel: () => 99,
      getCombatLevel: () => 3,
      addExperiences: (skill, amount) => p.xp.push([skill.getIndex(), amount]),
    }),
    getPacketSender: () => packet,
    getLocation: () => new core.Location(3210, 3220),
    getBanks: () => [],
    getUsername: () => 'QH basics', getDisplayName: () => 'QH basics',
    getUpdateFlag: () => ({ flag: noop }),
    messages: [],
    xp: [],
    sendMessage(message) { p.messages.push(message); },
    performAnimation: noop,
    isRegistered: () => true,
    items: inventory,
    attrs: attributes,
  };
  return p;
}

function questHarness(name) {
  const hooks = {};
  const tasks = [];
  // Submitted tasks run when the test calls tick(), one game tick per call.
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
      for (const task of tasks.splice(0)) if (task.tick()) tasks.push(task);
    }
  };
  const api = new Proxy({
    core: { ...core, TaskManager: { submit: task => { task.setRunning(true); tasks.push(task); }, cancelTasks: noop } },
    persistAttribute: noop,
    onCustomEvent: (key, fn) => (hooks[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => (hooks[key] ?? []).forEach(fn => fn(event)),
    sendMultiChatboxPrompt(p, title, ...pairs) {
      p.prompt = { title, options: pairs.filter((_, index) => index % 2 === 0), pairs };
      return true;
    },
  }, { get: (target, key) => target[key] ?? ((...args) => {
    if (key === 'onObjectInteraction') {
      (hooks[key] ??= []).push(args[1]);
      return;
    }
    (hooks[key] ??= []).push(args.find(arg => typeof arg === 'function'));
  }) });
  require(root + '/plugins/quests/quests/' + name + '.Quest')(api);
  const { getRegisteredQuests } = require(root + '/plugins/quests/QuestRuntime');
  return { api, hooks, tick, quest: getRegisteredQuests().at(-1) };
}

function dialoguePlayer(items, attrs) {
  const { DialogueManager } = require(root + '/dist/game/model/dialogues/DialogueManager');
  const p = player(items, attrs);
  p.manager = new DialogueManager(p);
  p.getDialogueManager = () => p.manager;
  return p;
}
function capacityPlayer() {
  const { DialogueManager } = require(root + '/dist/game/model/dialogues/DialogueManager');
  const { Inventory } = require(root + '/dist/game/model/container/impl/Inventory');
  const p = player();
  const inventory = new Inventory(p);
  for (let slot = 0; slot < 28; slot++) inventory.setItem(slot, new core.Item(core.ItemIdentifiers.BUCKET, 1));
  p.getInventory = () => inventory;
  p.inventory = inventory;
  p.manager = new DialogueManager(p);
  p.getDialogueManager = () => p.manager;
  return p;
}

function withConditions(hooks, fn) {
  const { PluginManager } = require(root + '/dist/plugins/PluginManager');
  const original = PluginManager.emitNpcDialogueCondition;
  PluginManager.emitNpcDialogueCondition = event => {
    for (const handler of hooks.onNpcDialogueCondition ?? []) {
      const answer = handler(event);
      if (typeof answer === 'boolean') return answer;
    }
    return null;
  };
  try {
    return fn();
  } finally {
    PluginManager.emitNpcDialogueCondition = original;
  }
}

function continueToMenu(p) {
  for (let step = 0; step < 400; step++) {
    if (p.prompt) return;
    if (!p.manager.getCurrent()) return;
    p.manager.advance();
  }
  throw new Error('dialogue did not reach a menu');
}

function choose(p, text) {
  const prompt = p.prompt;
  assert.ok(prompt, 'no menu for ' + text);
  const index = prompt.options.findIndex(option => option === text);
  assert.ok(index >= 0, 'missing ' + text + ' in ' + JSON.stringify(prompt.options));
  p.prompt = null;
  prompt.pairs[index * 2 + 1]();
}

function conditionText(page, stepId) {
  let result;
  (function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value.type === 'condition' && value.id === stepId) result = value.text;
    Object.values(value).forEach(visit);
  })(transcripts[page]);
  assert.ok(result, page + ' condition ' + stepId);
  return result;
}

test('shearing changes each sheep into the same-colour sheared gameval npc', () => {
  const { CacheDefinitions } = require(root + '/dist/game/cache/CacheDefinitions');
  // The client gamevals are the authoritative unsheared/sheared pairs.
  const gameval = fs.readFileSync(path.resolve(__dirname, '../../client/runelite/api/gameval/NpcID.ts'), 'utf8');
  const ids = new Map([...gameval.matchAll(/^export const (\w+) = (\d+);$/gm)].map(match => [match[1], Number(match[2])]));
  const pairs = [['SHEEPUNSHEERED', 'SHEEPSHEERED'], ['SHEEPUNSHEEREDG', 'SHEEPSHEEREDG'],
    ['SHEEPUNSHEEREDW', 'SHEEPSHEEREDW'], ['SHEEPUNSHEERED2', 'SHEEPSHEERED2'],
    ['SHEEPUNSHEERED2G', 'SHEEPSHEERED2G'], ['SHEEPUNSHEERED2W', 'SHEEPSHEERED2W'],
    ['SHEEPUNSHEERED3', 'SHEEPSHEERED3'], ['SHEEPUNSHEERED3G', 'SHEEPSHEERED3G'],
    ['SHEEPUNSHEERED3W', 'SHEEPSHEERED3W'], ['SHEEPUNSHEEREDSHAGGY', 'SHEEPSHEEREDSHAGGY'],
    ['SHEEPUNSHEEREDSHAGGY2', 'SHEEPSHEEREDSHAGGY2']];

  const { hooks, tick } = questHarness('SheepShearer');
  const shear = hooks.onNpcInteraction[0];
  const I = core.ItemIdentifiers;
  for (const [unshearedName, shearedName] of pairs) {
    const unshearedId = ids.get(unshearedName), shearedId = ids.get(shearedName);
    assert.ok(unshearedId && shearedId, unshearedName + '/' + shearedName);
    assert.ok(CacheDefinitions.getNpc(unshearedId).actions.includes('Shear'), unshearedName + ' is shearable');
    assert.ok(!CacheDefinitions.getNpc(shearedId).actions.includes('Shear'), shearedName + ' is sheared');

    const p = player([[I.SHEARS, 1]]);
    const transforms = [];
    const npc = { getDefinition: () => ({ getId: () => unshearedId }), setNpcTransformationId: id => transforms.push(id), forceChat: noop, isRegistered: () => true };
    const event = { player: p, npc, npcId: unshearedId, clickType: 1, definition: { getActions: () => ['Shear'] } };
    shear(event);
    assert.equal(event.handled, true);
    tick(2);
    assert.equal(p.items.get(I.WOOL), 1);
    assert.deepEqual(transforms, [shearedId], unshearedName + ' -> ' + shearedName);
  }
});

function sheep(id) {
  const npc = {
    id, transforms: [], chat: [], animations: [],
    getDefinition: () => ({ getId: () => id }),
    setNpcTransformationId: next => npc.transforms.push(next),
    forceChat: text => npc.chat.push(text),
    performAnimation: animation => npc.animations.push(animation.getId()),
    isRegistered: () => true,
  };
  return npc;
}

function shearOption(npc) {
  return { npc, npcId: npc.id, clickType: 1, definition: { getActions: () => ['Shear'] } };
}

function shearsOn(npc, npcId = npc.id) {
  return { npc, npcId, itemId: core.ItemIdentifiers.SHEARS };
}

test('shearing gives the wool two ticks after the animation and the wool regrows after 50 ticks', () => {
  const { hooks, tick } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
  const p = player([[I.SHEARS, 1]]);
  const animations = [];
  p.performAnimation = animation => animations.push(animation.getId());
  const npc = sheep(N.SHEEP_18);

  hooks.onNpcInteraction[0]({ player: p, ...shearOption(npc) });
  assert.deepEqual(animations, [893]);
  tick();
  assert.equal(p.items.get(I.WOOL), undefined, 'no wool on the next tick');
  assert.deepEqual(npc.transforms, []);
  tick();
  assert.equal(p.items.get(I.WOOL), 1);
  assert.deepEqual(p.messages, ['You get some wool.']);
  assert.deepEqual(npc.transforms, [N.SHEEP_2]);
  assert.deepEqual(npc.chat, [], 'the sheep complains on the next tick');

  // A shorn sheep answers shears with the live message until its wool is back.
  hooks.onItemOnNpc[0]({ player: p, ...shearsOn(npc) });
  assert.equal(p.messages.at(-1), 'This sheep has already been shorn.');
  assert.deepEqual(npc.chat, ['Baa!']);

  tick();
  assert.deepEqual(npc.chat, ['Baa!', 'Baa!'], 'rsprox 105335: "Baa!" the tick after the shear');
  tick(48);
  assert.deepEqual(npc.transforms, [N.SHEEP_2], 'still shorn after 49 ticks');
  tick();
  assert.deepEqual(npc.transforms, [N.SHEEP_2, -1], 'wool back after 50 ticks');
  hooks.onNpcInteraction[0]({ player: p, ...shearOption(npc) });
  tick(2);
  assert.equal(p.items.get(I.WOOL), 2);
});

test('shears used on a sheared sheep say it has already been shorn', () => {
  const { hooks } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
  for (const shearedId of [N.SHEEP_2, N.SHEEP_14, N.SHEEP_27]) {
    const p = player([[I.SHEARS, 1]]);
    const npc = sheep(shearedId);
    const event = { player: p, ...shearsOn(npc) };
    hooks.onItemOnNpc[0](event);
    assert.equal(event.handled, true, String(shearedId));
    assert.deepEqual(p.messages, ['This sheep has already been shorn.']);
    assert.deepEqual(npc.chat, ['Baa!']);
    assert.equal(p.items.get(I.WOOL), undefined);
  }
});

test('Zanaris sheep take shears, fail a quarter of the time and regrow after 100 ticks', (t) => {
  const { hooks, tick } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
  const roll = { value: 0 };
  t.mock.method(Math, 'random', () => roll.value);

  for (const id of [N.SHEEP_25, N.SHEEP_26]) {
    const p = player([[I.SHEARS, 1]]);
    const npc = sheep(id);
    roll.value = 0.24;
    const failed = { player: p, ...shearsOn(npc) };
    hooks.onItemOnNpc[0](failed);
    assert.equal(failed.handled, true);
    tick(2);
    assert.deepEqual(p.messages, ['The sheep manages to get away from you!']);
    assert.equal(p.items.get(I.WOOL), undefined);
    assert.deepEqual(npc.transforms, []);

    roll.value = 0.25;
    hooks.onItemOnNpc[0]({ player: p, ...shearsOn(npc) });
    tick(2);
    assert.equal(p.messages.at(-1), 'You get some wool.');
    assert.equal(p.items.get(I.WOOL), 1);
    assert.deepEqual(npc.transforms, [N.SHEEP_27], 'both colours become fairy_sheepsheered');
    tick(99);
    assert.deepEqual(npc.transforms, [N.SHEEP_27]);
    tick();
    assert.deepEqual(npc.transforms, [N.SHEEP_27, -1]);
  }
});

test('The Thing rears up a tick after the shear and gets away on the third', () => {
  const { hooks, tick, quest } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers;
  const p = player([[I.SHEARS, 1]]);
  quest.setStage(p, 1);
  const thing = sheep(core.NpcIdentifiers.SHEEP);
  const event = { player: p, ...shearOption(thing) };
  hooks.onNpcInteraction[0](event);
  assert.equal(event.handled, true);
  assert.deepEqual(p.messages, []);
  tick();
  assert.deepEqual(thing.animations, [3570]);
  tick();
  assert.deepEqual(p.messages, []);
  assert.notEqual(p.getAttribute('sheep-shearer:saw-thing'), true);
  tick();
  assert.deepEqual(p.messages, ['The... whatever it is... manages to get away from you!']);
  assert.equal(p.getAttribute('sheep-shearer:saw-thing'), true);
  assert.equal(p.items.get(I.WOOL), undefined);
});

test('Sheep Shearer fills the remaining-wool blanks through the real partial hand-in dialogue', () => {
  const runtime = require(root + '/plugins/quests/QuestRuntime');
  const { api, quest } = questHarness('SheepShearer');
  const p = dialoguePlayer([[core.ItemIdentifiers.BALL_OF_WOOL, 5]]);
  quest.setStage(p, 8);

  runtime.startTranscript(api, p, core.NpcIdentifiers.FRED_THE_FARMER,
    'Sheep Shearer', 'handing-in-any-balls-of-wool');
  const texts = [];
  for (let step = 0; step < 80 && p.manager.getCurrent(); step++) {
    const current = p.manager.getCurrent();
    if (typeof current?.getText === 'function') texts.push(current.getText());
    p.manager.advance();
  }
  assert.equal(quest.getStage(p), 13);
  assert.equal(p.items.get(core.ItemIdentifiers.BALL_OF_WOOL), 0);
  assert.ok(texts.includes('I have some.'));
  assert.ok(texts.includes('I need 8 more before I can pay you.'), JSON.stringify(texts));
  assert.ok(!texts.some(text => text.includes('[1-19]')), JSON.stringify(texts));
});

/** Talk to Fred through the variant the quest selects, collecting every page's text until a menu or the end. */
function talkToFred(hooks, api, p) {
  const runtime = require(root + '/plugins/quests/QuestRuntime');
  const choice = hooks.onNpcDialogueVariant.map(fn => fn({ player: p, npcId: core.NpcIdentifiers.FRED_THE_FARMER })).find(Boolean);
  assert.ok(choice);
  runtime.startTranscript(api, p, core.NpcIdentifiers.FRED_THE_FARMER, choice.page, choice.variant);
  return choice.variant;
}
function readPages(p, texts = []) {
  for (let step = 0; step < 400; step++) {
    if (p.prompt) return texts;
    const current = p.manager.getCurrent();
    if (!current) return texts;
    // Pages come back wrapped; compare the words, not the line breaks.
    if (typeof current.getText === 'function') texts.push(String(current.getText()).replace(/\s+/g, ' ').trim());
    p.manager.advance();
  }
  throw new Error('dialogue did not settle');
}

test('after The Thing, the shearing option with no balls plays the wool talk, not the hand-in (2026-11-06 capture)', () => {
  const { api, hooks, quest } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers;
  withConditions(hooks, () => {
    for (const [items, expected] of [
      [[[I.SHEARS, 1], [I.WOOL, 3]], "I've got some wool. I've not managed to make it into a ball though."],
      [[[I.SHEARS, 1]], "I haven't got any at the moment."],
    ]) {
      const p = dialoguePlayer(items, [['sheep-shearer:saw-thing', true]]);
      quest.setStage(p, 1);
      assert.equal(talkToFred(hooks, api, p), 'after-interacting-with-the-the-thing');
      assert.deepEqual(readPages(p), ['What are you doing on my land?']);
      choose(p, "I need to talk to you about shearing these sheep!");
      const texts = readPages(p);
      assert.deepEqual(texts.slice(0, 5), [
        'I need to talk to you about shearing these sheep!',
        'Oh. How are you doing getting those balls of wool?',
        'How many more do I need to give you?',
        'You need to collect 20 more balls of wool.',
        expected,
      ], JSON.stringify(texts));
      assert.ok(!texts.includes('What are you doing on my land?'), 'opening line is not repeated');
      assert.ok(!texts.includes('I have some.') && !texts.includes("Give 'em here then."), JSON.stringify(texts));
      assert.equal(quest.getStage(p), 1);
    }
  });
});

test('the last ball after earlier deliveries completes with no "You give Fred" box (2026-11-06 capture)', () => {
  const { api, hooks, quest } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers;
  withConditions(hooks, () => {
    const p = dialoguePlayer([[I.SHEARS, 1], [I.BALL_OF_WOOL, 1]], [['sheep-shearer:saw-thing', true]]);
    quest.setStage(p, 20);
    assert.equal(talkToFred(hooks, api, p), 'finishing-up');
    readPages(p);
    choose(p, "I need to talk to you about shearing these sheep!");
    const texts = readPages(p);
    assert.deepEqual(texts.slice(0, 5), [
      'I need to talk to you about shearing these sheep!',
      'Oh. How are you doing getting those balls of wool?',
      'I have some.',
      "Give 'em here then.",
      "That's the last of them.",
    ], JSON.stringify(texts));
    assert.ok(!texts.concat(p.messages).some(text => /You give Fred/.test(text)), JSON.stringify([texts, p.messages]));
    assert.equal(quest.getStage(p), 21);
    assert.equal(p.items.get(I.BALL_OF_WOOL), 0);
    assert.equal(p.items.get(I.COINS), 60);
  });
});

test('finishing up without having met The Thing has no Thing option and goes straight to the hand-in (Transcript:Sheep Shearer)', () => {
  const { api, hooks, quest } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers;
  withConditions(hooks, () => {
    const p = dialoguePlayer([[I.SHEARS, 1], [I.BALL_OF_WOOL, 1]]);
    quest.setStage(p, 20);
    assert.equal(talkToFred(hooks, api, p), 'finishing-up');
    const texts = readPages(p);
    assert.equal(p.prompt, null, 'no menu: ' + JSON.stringify(p.prompt?.options));
    assert.deepEqual(texts.slice(0, 6), [
      'What are you doing on my land?',
      'I need to talk to you about shearing these sheep!',
      'Oh. How are you doing getting those balls of wool?',
      'I have some.',
      "Give 'em here then.",
      "That's the last of them.",
    ], JSON.stringify(texts));
    assert.equal(quest.getStage(p), 21);
    assert.equal(p.items.get(I.BALL_OF_WOOL), 0);
    assert.equal(p.items.get(I.COINS), 60);
  });
});

test("after the quest, Fred offers The Thing only to players who met it (Transcript:Fred the Farmer)", () => {
  const { api, hooks, quest } = questHarness('SheepShearer');
  withConditions(hooks, () => {
    for (const saw of [false, true]) {
      const p = dialoguePlayer([], saw ? [['sheep-shearer:saw-thing', true]] : []);
      quest.setStage(p, 21);
      assert.equal(talkToFred(hooks, api, p), 'after-sheep-shearer');
      readPages(p);
      assert.equal(p.prompt.options.includes("Fred! Fred! I've seen The Thing!"), saw, JSON.stringify(p.prompt.options));
      assert.ok(p.prompt.options.includes("I'm lost."));
    }
  });
});

test('Fred handing out shears goes on to spinning without the has-shears lines, and the map icon is a box', () => {
  const { api, hooks, quest } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers;
  withConditions(hooks, () => {
    for (const items of [[], [[I.SHEARS, 1]]]) {
      const p = dialoguePlayer(items);
      talkToFred(hooks, api, p);
      readPages(p);
      choose(p, "I'm looking for a quest.");
      readPages(p);
      choose(p, 'Yes.');
      const texts = readPages(p);
      assert.equal(quest.getStage(p), 1);
      assert.equal(p.items.get(I.SHEARS), 1);
      const handedOut = items.length === 0;
      assert.equal(texts.includes('Fred gives you a set of sharp shears.'), handedOut, JSON.stringify(texts));
      assert.equal(texts.some(text => text.startsWith("Well, you're half way there already!")), !handedOut, JSON.stringify(texts));
      assert.equal(texts.filter(text => text === 'Do you know how to spin wool?').length, 1, JSON.stringify(texts));
      // The 2026-11-06 capture shows the icon in an object box, not as a chat message.
      assert.ok(texts.includes('This icon denotes a Spinning Wheel on the world map.'), JSON.stringify(texts));
      assert.ok(!p.messages.includes('This icon denotes a Spinning Wheel on the world map.'), JSON.stringify(p.messages));
    }
  });
});

test('starting with 20 balls keeps the "You give Fred 20 balls of wool." box (rsprox 1718)', () => {
  const { api, hooks, quest } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers;
  withConditions(hooks, () => {
    const p = dialoguePlayer([[I.SHEARS, 1], [I.BALL_OF_WOOL, 20]]);
    talkToFred(hooks, api, p);
    readPages(p);
    choose(p, "I'm looking for a quest.");
    readPages(p);
    choose(p, 'Yes.');
    const texts = readPages(p);
    assert.ok(texts.includes('You give Fred 20 balls of wool.'), JSON.stringify(texts));
    assert.equal(quest.getStage(p), 21);
    assert.equal(p.items.get(I.BALL_OF_WOOL), 0);
  });
});

/** Every value sent for varp 179, in order. */
function recordSheepVarp(p) {
  const sent = [];
  const packet = p.getPacketSender();
  const recording = new Proxy(packet, {
    get: (target, key) => key === 'sendConfig'
      ? (id, value) => { if (id === 179) sent.push(value); return recording; }
      : target[key],
  });
  p.getPacketSender = () => recording;
  return sent;
}

test('all 20 balls after the start: no box, one varp per ball, the last ball with the reward (rsprox 105335)', () => {
  const { api, hooks, quest } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers;
  withConditions(hooks, () => {
    const p = dialoguePlayer([[I.SHEARS, 1], [I.BALL_OF_WOOL, 20]]);
    quest.setStage(p, 1);
    const varps = recordSheepVarp(p);
    assert.equal(talkToFred(hooks, api, p), 'finishing-up');
    const texts = [];
    while (!texts.includes("That's the last of them.")) {
      const current = p.manager.getCurrent();
      assert.ok(current, JSON.stringify(texts));
      if (typeof current.getText === 'function') texts.push(String(current.getText()).replace(/\s+/g, ' ').trim());
      if (!texts.includes("That's the last of them.")) p.manager.advance();
    }
    // On this page Fred has 19 of them; the quest completes with the last.
    assert.equal(quest.getStage(p), 20);
    assert.equal(p.items.get(I.BALL_OF_WOOL), 1);
    readPages(p, texts);
    assert.deepEqual(varps, Array.from({ length: 20 }, (_, index) => index + 2));
    assert.equal(p.items.get(I.BALL_OF_WOOL), 0);
    assert.equal(p.items.get(I.COINS), 60);
    assert.ok(!texts.concat(p.messages).some(text => /You give Fred/.test(text)), JSON.stringify([texts, p.messages]));
  });
});

test('a partial hand-in raises varp 179 once per ball', () => {
  const { api, hooks, quest } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers;
  withConditions(hooks, () => {
    const p = dialoguePlayer([[I.SHEARS, 1], [I.BALL_OF_WOOL, 4]]);
    quest.setStage(p, 3);
    const varps = recordSheepVarp(p);
    assert.equal(talkToFred(hooks, api, p), 'handing-in-any-balls-of-wool');
    readPages(p);
    assert.deepEqual(varps, [4, 5, 6, 7]);
    assert.equal(quest.getStage(p), 7);
    assert.equal(p.items.get(I.BALL_OF_WOOL), 0);
  });
});

test('the journal in progress is the live text and takes off the balls carried (rsprox 105335)', () => {
  const { quest } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers;
  for (const [stage, balls, needed] of [[1, 0, 20], [1, 19, 1], [8, 3, 10]]) {
    const p = player([[I.BALL_OF_WOOL, balls]]);
    quest.setStage(p, stage);
    assert.deepEqual(quest.buildJournal(p, quest), [
      "<str>I asked Farmer Fred, near Lumbridge, for a quest. Fred said",
      "<str>he'd pay me for shearing his sheep for him!",
      "<col=000080>Fred gave me some shears to use, to get the job done.",
      "<col=800000>Farmer Fred<col=000080> said there was a <col=800000>spinning wheel<col=000080> in <col=800000>Lumbridge",
      "<col=800000>castle<col=000080> I could use to make the balls of wool.",
      `<col=000080>I need to collect ${needed} more <col=800000>balls of wool.`,
    ]);
  }
  assert.equal(quest.journalAsSent, true);
});

test("the player's captured chat heads apply to talks with Fred only", () => {
  const { hooks } = questHarness('SheepShearer');
  const line = npcId => {
    const request = { player: player(), npcId, text: 'I have some.', step: { player: 'I have some.' } };
    hooks['npc-dialogue:line'].forEach(fn => fn(request));
    return request.expression;
  };
  assert.equal(line(core.NpcIdentifiers.FRED_THE_FARMER), 567);
  assert.equal(line(core.NpcIdentifiers.SHEEP), undefined);
});

test('Sheep does not start when Fred cannot hand over shears on a full inventory', () => {
  const runtime = require(root + '/plugins/quests/QuestRuntime');
  const { api, hooks, quest } = questHarness('SheepShearer');
  const I = core.ItemIdentifiers;
  withConditions(hooks, () => {
    const p = capacityPlayer();
    const start = () => {
      const choice = hooks.onNpcDialogueVariant.map(fn => fn({ player: p, npcId: core.NpcIdentifiers.FRED_THE_FARMER })).find(Boolean);
      assert.ok(choice);
      runtime.startTranscript(api, p, core.NpcIdentifiers.FRED_THE_FARMER, choice.page, choice.variant);
      continueToMenu(p);
      choose(p, "I'm looking for a quest.");
      continueToMenu(p);
      choose(p, 'Yes.');
      continueToMenu(p);
    };
    start();
    assert.equal(quest.getStage(p), 0, 'full inventory must not commit the start');
    assert.equal(p.inventory.getAmount(I.SHEARS), 0);
    assert.ok(p.messages.some(message => /couldn't hold|Not enough space|free inventory slot/i.test(message)));

    p.prompt = null;
    p.manager.reset();
    p.inventory.setItem(27, new core.Item(-1, 0));
    start();
    assert.equal(quest.getStage(p), 1);
    assert.equal(p.inventory.getAmount(I.SHEARS), 1);
  });
});

test('Doric starts from the shipped Talk-to and anvil-refusal graphs', () => {
  const runtime = require(root + '/plugins/quests/QuestRuntime');
  const { PluginManager } = require(root + '/dist/plugins/PluginManager');
  const originalCondition = PluginManager.emitNpcDialogueCondition;
  const { api, hooks, quest } = questHarness('DoricsQuest');
  PluginManager.emitNpcDialogueCondition = event => {
    for (const fn of hooks.onNpcDialogueCondition ?? []) {
      const answer = fn(event);
      if (typeof answer === 'boolean') return answer;
    }
    return null;
  };
  try {
    const talk = dialoguePlayer();
    const choice = hooks.onNpcDialogueVariant.map(fn => fn({ player: talk, npcId: core.NpcIdentifiers.DORIC })).find(Boolean);
    assert.ok(choice);
    runtime.startTranscript(api, talk, core.NpcIdentifiers.DORIC, choice.page, choice.variant);
    continueToMenu(talk);
    choose(talk, 'I wanted to use your anvils.');
    continueToMenu(talk);
    choose(talk, 'Yes.');
    continueToMenu(talk);
    assert.equal(quest.getStage(talk), 10);
    assert.equal(talk.items.get(core.ItemIdentifiers.BRONZE_PICKAXE), 1);
    assert.ok(talk.prompt.options.includes('Where can I find those?'));

    const anvil = dialoguePlayer();
    const object = new core.GameObject(2031, new core.Location(2952, 3452, 0));
    const event = { player: anvil, objectId: 2031, object };
    hooks.onObjectInteraction.find(actions => actions.Smith).Smith(event);
    assert.equal(event.handled, true);
    assert.equal(event.denied, true);
    continueToMenu(anvil);
    choose(anvil, 'Sorry, would it be OK if I used your anvils?');
    continueToMenu(anvil);
    choose(anvil, 'Yes, I will get you materials.');
    continueToMenu(anvil);
    assert.equal(quest.getStage(anvil), 10);
    assert.equal(anvil.items.get(core.ItemIdentifiers.BRONZE_PICKAXE), 1);
    assert.ok(anvil.messages.some(message => message.includes("started a new quest")));
    assert.ok(anvil.prompt.options.includes('Where can I find those?'));

    const fast = dialoguePlayer([[core.ItemIdentifiers.CLAY, 6], [core.ItemIdentifiers.COPPER_ORE, 4], [core.ItemIdentifiers.IRON_ORE, 2]]);
    const fastEvent = { player: fast, objectId: 2031, object: new core.GameObject(2031, new core.Location(2952, 3452, 0)) };
    hooks.onObjectInteraction.find(actions => actions.Smith).Smith(fastEvent);
    continueToMenu(fast);
    choose(fast, 'Sorry, would it be OK if I used your anvils?');
    continueToMenu(fast);
    choose(fast, 'Yes, I will get you materials.');
    for (let step = 0; step < 400 && quest.getStage(fast) !== 100; step++) {
      assert.ok(fast.manager.getCurrent(), 'fast anvil route ended early');
      fast.manager.advance();
    }
    assert.equal(quest.getStage(fast), 100);
    assert.equal(fast.items.get(core.ItemIdentifiers.COINS), 180);
    assert.equal(fast.items.get(core.ItemIdentifiers.CLAY), 0);
    assert.deepEqual(fast.xp, [[core.Skill.MINING.getIndex(), 1300]]);
  } finally {
    PluginManager.emitNpcDialogueCondition = originalCondition;
  }
});

test('Doric starts on a full inventory and drops the pickaxe under the player, as live does', () => {
  // rsprox 105413 tick 631: varp 31 -> 10, the start message, then ObjAddSpecific(1265) under the player.
  const runtime = require(root + '/plugins/quests/QuestRuntime');
  const { api, hooks, quest } = questHarness('DoricsQuest');
  const I = core.ItemIdentifiers;
  withConditions(hooks, () => {
    const p = capacityPlayer();
    const dropped = [];
    const addPlain = p.inventory.adds.bind(p.inventory);
    p.inventory.forceAdd = (_player, item) => {
      if (p.inventory.isFull()) dropped.push(item.getId());
      else addPlain(item.getId(), item.getAmount());
    };
    const choice = hooks.onNpcDialogueVariant.map(fn => fn({ player: p, npcId: core.NpcIdentifiers.DORIC })).find(Boolean);
    assert.ok(choice);
    runtime.startTranscript(api, p, core.NpcIdentifiers.DORIC, choice.page, choice.variant);
    continueToMenu(p);
    choose(p, 'I wanted to use your anvils.');
    continueToMenu(p);
    choose(p, 'Yes.');
    continueToMenu(p);
    assert.equal(quest.getStage(p), 10, 'a full inventory still starts the quest');
    assert.equal(p.inventory.getAmount(I.BRONZE_PICKAXE), 0);
    assert.deepEqual(dropped, [I.BRONZE_PICKAXE], 'the pickaxe goes to the floor');
  });
});

test('the full quest registry dispatches the f2p-basics variants and conditions to their quests', () => {
  const conditions = [], variants = [];
  let registering = '';
  const api = new Proxy({ core,
    onNpcDialogueCondition(fn) { conditions.push({ quest: registering, fn }); },
    onNpcDialogueVariant(fn) { variants.push({ quest: registering, fn }); },
    onCustomEvent: noop,
    emitCustomEvent: noop,
    getWorld: () => core.World,
  }, { get: (target, key) => target[key] ?? noop });
  const Tutorial = require(root + '/plugins/areas/tutorialisland/Common.TutorialIsland');
  Tutorial.init(api);
  require(root + '/plugins/areas/tutorialisland/Instructors.TutorialIsland')(api);
  for (const quest of require(root + '/plugins/quests/Quests.plugin').QUESTS) {
    registering = quest;
    require(root + '/plugins/quests/quests/' + quest + '.Quest')(api);
  }
  const resolve = (page, stepId, npcId, p) => {
    const request = { player: p, npcId, stepId, text: conditionText(page, stepId), pages: [{ page, variants: [] }] };
    for (const condition of conditions) {
      let answer;
      try {
        answer = condition.fn(request);
      } catch {
        continue;
      }
      if (typeof answer === 'boolean') return { quest: condition.quest, answer };
    }
    return { quest: null, answer: null };
  };
  const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
  const allIngredients = [[I.BUCKET_OF_MILK, 1], [I.EGG, 1], [I.POT_OF_FLOUR, 1]];
  const allBeads = [[I.RED_BEAD, 1], [I.BLACK_BEAD, 1], [I.WHITE_BEAD, 1], [I.YELLOW_BEAD, 1]];
  const allMaterials = [[I.CLAY, 6], [I.COPPER_ORE, 4], [I.IRON_ORE, 2]];

  const cases = [
    ["Cook's Assistant", 'vci6DY', N.COOK_7, player(), ['CooksAssistant', false]],
    ["Cook's Assistant", 'QDPNgE', N.COOK_7, player(), ['CooksAssistant', true]],
    ["Cook's Assistant", 'YUVvh3', N.COOK_7, player([], [['cooks-assistant:delivered-ingredients', 1]]), ['CooksAssistant', true]],
    ["Cook's Assistant", 'YUVvh3', N.COOK_7, player([[I.EGG, 1]], [['cooks-assistant:delivered-ingredients', 1]]), ['CooksAssistant', false]],
    ["Cook's Assistant", 'ZJGbmd', N.COOK_7, player([[I.EGG, 1]]), ['CooksAssistant', true]],
    ["Cook's Assistant", 'OYHTNa', N.COOK_7, player([[I.EGG, 1]]), ['CooksAssistant', true]],
    ["Cook's Assistant", '_FB4HO', N.COOK_7, player(allIngredients), ['CooksAssistant', true]],
    ["Cook's Assistant", '_FB4HO', N.COOK_7, player([[I.EGG, 1]]), ['CooksAssistant', false]],
    ["Doric's Quest", 'aaa-pe', N.DORIC, player(), ['DoricsQuest', true]],
    ["Doric's Quest", 'qv9cGD', N.DORIC, player(allMaterials), ['DoricsQuest', true]],
    ["Doric's Quest", 'FgVDzP', N.DORIC, player(allMaterials), ['DoricsQuest', true]],
    ["Doric's Quest", 'FgVDzP', N.DORIC, player([...allMaterials, [I.CLAY, 1]]), ['DoricsQuest', false]],
    ["Doric's Quest", '8Tgk_i', N.DORIC, player([], [], 10), ['DoricsQuest', true]],
    ["Doric's Quest", '8Tgk_i', N.DORIC, player([], [], 15), ['DoricsQuest', false]],
    ['Imp Catcher', '4IIsgs', 5005, player(allBeads), ['ImpCatcher', true]],
    ['Imp Catcher', 'UpevmT', 5005, player(), ['ImpCatcher', true]],
    ['Wizard Mizgog', '1d3gWH', N.WIZARD_MIZGOG, player(allBeads), ['ImpCatcher', true]],
    ['Wizard Mizgog', 'Ss41sr', N.WIZARD_MIZGOG, player(), ['ImpCatcher', true]],
    ['Sheep Shearer', 'br3A1e', N.FRED_THE_FARMER, player(), ['SheepShearer', false]],
    ['Sheep Shearer', 'JlC38d', N.FRED_THE_FARMER, player([[I.BALL_OF_WOOL, 20]]), ['SheepShearer', true]],
    ['Sheep Shearer', 'HK3p0J', N.FRED_THE_FARMER, player(), ['SheepShearer', true]],
    ['Sheep Shearer', '4-ne12', N.FRED_THE_FARMER, player([[I.SHEARS, 1]]), ['SheepShearer', true]],
  ];
  for (const [page, stepId, npcId, p, [quest, answer]] of cases) {
    assert.deepEqual(resolve(page, stepId, npcId, p), { quest, answer }, page + ' ' + stepId);
  }

  const variant = (npcId, p) => {
    const request = { player: p, npcId };
    for (const entry of variants) {
      let result;
      try {
        result = entry.fn(request);
      } catch {
        continue;
      }
      if (result) return { quest: entry.quest, result };
    }
    return null;
  };
  const stage = (key, value) => player([], [['quest.' + key + '.stage', value]]);
  const expects = [
    [N.COOK_7, stage('cooks_assistant', 0), 'CooksAssistant', 'starting-off'],
    [N.COOK_7, stage('cooks_assistant', 1), 'CooksAssistant', 'talking-to-the-cook-again'],
    [N.COOK_7, stage('cooks_assistant', 2), 'CooksAssistant', 'standard-dialogue-after-cook-s-assistant'],
    [N.DORIC, stage('dorics_quest', 0), 'DoricsQuest', { page: "Doric's Quest", variant: 'starting-off' }],
    [N.DORIC, stage('dorics_quest', 10), 'DoricsQuest', { page: "Doric's Quest", variant: 'starting-off-talking-to-doric-without-all-of-the-materials' }],
    [N.DORIC, stage('dorics_quest', 100), 'DoricsQuest', { page: 'Doric', variant: 'after-doric-s-quest' }],
    [N.FRED_THE_FARMER, stage('sheep_shearer', 0), 'SheepShearer', { page: 'Sheep Shearer', variant: 'starting-off' }],
    [N.FRED_THE_FARMER, stage('sheep_shearer', 1), 'SheepShearer', { page: 'Sheep Shearer', variant: 'starting-off-before-delivering-any-balls-of-wool' }],
    [N.FRED_THE_FARMER, stage('sheep_shearer', 21), 'SheepShearer', { page: 'Fred the Farmer', variant: 'after-sheep-shearer' }],
    [5005, stage('imp_catcher', 0), 'ImpCatcher', { page: 'Imp Catcher', variant: 'starting-out-talking-to-wizard-mizgog' }],
    [N.WIZARD_MIZGOG, stage('imp_catcher', 1), 'ImpCatcher', { page: 'Imp Catcher', variant: 'finding-the-beads-speaking-to-wizard-mizgog-with-no-beads' }],
    [N.WIZARD_MIZGOG, stage('imp_catcher', 2), 'ImpCatcher', { page: 'Wizard Mizgog', variant: 'after-imp-catcher' }],
    [N.WIZARD_GRAYZAG, stage('imp_catcher', 1), 'ImpCatcher', { page: 'Imp Catcher', variant: 'finding-the-beads-speaking-to-wizard-grayzag' }],
  ];
  for (const [npcId, p, quest, result] of expects) {
    assert.deepEqual(variant(npcId, p), { quest, result }, 'npc ' + npcId + ' variant');
  }
});
