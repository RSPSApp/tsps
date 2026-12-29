// From server/: node --test tests/lumbridge-vampyre-parity.test.cjs (after server build)
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { getRegisteredQuests } = require('../plugins/quests/QuestRuntime');
const data = require('../data/definitions/npc-dialogues.json');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers, O = core.ObjectIdentifiers;
const noop = () => {};

test('canonical Brutus rows load the Wiki respawn without losing cache combat animations or stats', async () => {
  const { CachePipeline } = require('../dist/game/cache/CachePipeline');
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
  await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  // The Wiki's Brutus infobox: 15626 is the post-quest version, 15627 the Charging one (60 Hitpoints, 15 Attack,
  // 30 Strength, 0 Magic).
  for (const [id, hitpoints, levels] of [[15626, 58, [12, 25, 10, 1, 8]], [15627, 60, [15, 30, 10, 1, 0]]]) {
    const definition = NpcDefinition.forId(id);
    assert.equal(definition.getRespawn(), 36);
    assert.equal(definition.getHitpoints(), hitpoints);
    assert.equal(definition.getAttackSpeed(), 5);
    assert.equal(definition.getMaxHit(), 3);
    assert.deepEqual(definition.getStats().slice(0, 5), levels);
    assert.deepEqual([definition.getAttackAnim(), definition.getDefenceAnim(), definition.getDeathAnim()], [13783, 13787, 13784]);
  }
  assert.equal(NpcDefinition.forId(1).getRespawn(), 25, 'unconfigured NPCs keep the standard respawn');
});

function harness(name) {
  const hooks = {}, events = {}, tasks = [], persisted = [];
  const api = new Proxy({
    core: { ...core, TaskManager: { submit: (task) => tasks.push(task) } },
    onCustomEvent: (name, handler) => (events[name] ??= []).push(handler),
    emitCustomEvent: (name, event) => (events[name] ?? []).forEach(handler => handler(event)),
    persistAttribute: (key) => persisted.push(key),
  }, { get: (target, key) => target[key] ?? ((...args) => { (hooks[key] ??= []).push(args.find(arg => typeof arg === 'function')); }) });
  require(`../plugins/quests/quests/${name}.Quest`)(api);
  const quest = getRegisteredQuests().at(-1);
  return { api, hooks, events, tasks, persisted, quest,
    emit: (name, event) => (events[name] ?? []).forEach(handler => handler(event)),
    line(p, npcId, text) { const event = { player: p, npcId, text }; this.emit('npc-dialogue:line', event); return event; },
    action(p, npcId, stepId) { const event = { player: p, npcId, stepId }; this.emit('npc-dialogue:action', event); return event; },
  };
}

function player() {
  const attrs = new Map(), items = new Map(), xp = [], messages = [], configs = [], animations = [];
  const packet = new Proxy({ sendCreationMenu: (menu) => { p.menu = menu; }, sendConfig: (...args) => configs.push(args) }, { get: (t, k) => t[k] ?? noop });
  const inv = {
    getAmount: id => items.get(id) ?? 0,
    adds: (id, amount) => items.set(id, (items.get(id) ?? 0) + amount),
    deleteNumber: (id, amount) => { assert.ok((items.get(id) ?? 0) >= amount); items.set(id, items.get(id) - amount); },
    isFull: () => p.full === true,
  };
  const p = {
    items, attrs, xp, messages, configs, animations,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inv, getBanks: () => [], getPacketSender: () => packet,
    getSkillManager: () => ({ addExperiences: (...args) => xp.push(args), getCombatLevel: () => 3 }),
    sendMessage: message => messages.push(message), performAnimation: animation => animations.push(animation.getId()),
    getLocation: () => new core.Location(3209, 3213, 1), isRegistered: () => true,
  };
  return p;
}

function start(h, p, npcId, hook) {
  h.emit('npc-dialogue:hook', { player: p, npcId, hook });
  const line = hook === 'quest:cook-s-assistant:start' ? "Yes, I'll help you."
    : hook === 'quest:sheep-shearer:start' ? "Yes, okay. I can do that." : null;
  if (line) h.line(p, npcId, line).after?.();
}

test('Cook exchanges the captured ingredients box, then rewards only after the final line', () => {
  const h = harness('CooksAssistant'), p = player();
  for (const id of [I.BUCKET_OF_MILK, I.POT_OF_FLOUR, I.EGG]) p.items.set(id, 2);
  start(h, p, N.COOK_7, 'quest:cook-s-assistant:start');
  const message = h.action(p, N.COOK_7, 'qPWhXs');
  assert.deepEqual(message.box.items, [I.POT_OF_FLOUR, I.BUCKET_OF_MILK]);
  message.after(); // the ingredients leave on continuing past the box
  assert.equal(h.quest.getStage(p), 1);
  assert.equal(p.xp.length, 0);
  const last = h.line(p, N.COOK_7, "Maybe, but I won't be holding my breath.");
  assert.equal(h.quest.getStage(p), 1, 'displaying the last line must not complete early');
  last.after();
  assert.equal(h.quest.getStage(p), 2);
  assert.deepEqual(p.xp, [[core.Skill.COOKING, 300]]);
  assert.equal(p.items.get(I.CAKE), undefined, 'the cake is a scroll model, never a reward');
  for (const id of [I.BUCKET_OF_MILK, I.POT_OF_FLOUR, I.EGG]) assert.equal(p.items.get(id), 1);
  start(h, p, N.COOK_7, 'quest:cook-s-assistant:start');
  last.after();
  assert.equal(h.quest.getStage(p), 2);
  assert.equal(p.xp.length, 1);
});

test('Cook remembers partial deliveries and does not ask for or consume duplicates', () => {
  const h = harness('CooksAssistant'), p = player();
  start(h, p, N.COOK_7, 'quest:cook-s-assistant:start');
  p.items.set(I.EGG, 2);
  // Each ingredient leaves the inventory as its line opens (rsprox 227/910181 ticks 2495-2497), so the line's before hook takes it.
  h.line(p, N.COOK_7, "Here's a fresh egg.").before();
  assert.equal(p.items.get(I.EGG), 1);
  assert.equal(h.line(p, N.COOK_7, "Here's a fresh egg.").skip, true);
  assert.match(h.action(p, N.COOK_7, 'UxCH5X').text, /milk.*flour/);
  assert.ok(!h.action(p, N.COOK_7, 'UxCH5X').text.includes('egg'));
  assert.ok(h.quest.buildJournal(p, h.quest).includes('<str>an egg</str>'));
  p.items.set(I.BUCKET_OF_MILK, 1); p.items.set(I.POT_OF_FLOUR, 1);
  h.line(p, N.COOK_7, "Here's a bucket of milk.").before();
  h.line(p, N.COOK_7, "Here's a pot of flour.").before();
  assert.equal(h.hooks.onNpcDialogueCondition[0]({ npcId: N.COOK_7, player: p, text: 'If the player has the ingredients:' }), true,
    'reopening an interrupted final conversation can still finish');
  h.line(p, N.COOK_7, "Maybe, but I won't be holding my breath.").after();
  assert.equal(h.quest.getStage(p), 2);
});

test('Sheep starts through Yes even with 20 balls and plays the captured final dialogue', () => {
  const steps = data['Sheep Shearer'].variants['starting-off'][1].options[0].steps;
  assert.equal(steps.some(step => step.id === 'JlC38d'), false);
  const yes = steps.find(step => step.type === 'choice').options[0];
  const fast = yes.steps.find(step => step.id === 'JlC38d').steps;
  assert.ok(fast.some(step => step.player === "That's the last of them."));
  const h = harness('SheepShearer'), p = player();
  p.items.set(I.BALL_OF_WOOL, 21);
  start(h, p, N.FRED_THE_FARMER, 'quest:sheep-shearer:start');
  h.action(p, N.FRED_THE_FARMER, 'sheep-shearer:finish-handover');
  assert.equal(h.quest.getStage(p), 1);
  assert.equal(p.items.get(I.BALL_OF_WOOL), 21, 'rsprox 1718: the wool leaves with the reward, not at the box');
  h.action(p, N.FRED_THE_FARMER, 'MW-4c0');
  assert.equal(h.quest.getStage(p), 21);
  assert.equal(p.items.get(I.BALL_OF_WOOL), 1);
  assert.equal(p.items.get(I.COINS), 60);
  assert.equal(h.quest.scrollItemId, I.SHEARS);
  h.action(p, N.FRED_THE_FARMER, 'MW-4c0');
  assert.equal(p.items.get(I.COINS), 60);
});

test('Sheep accepts smaller deliveries and recovers an interrupted final delivery', () => {
  const h = harness('SheepShearer'), p = player();
  start(h, p, N.FRED_THE_FARMER, 'quest:sheep-shearer:start');
  p.items.set(I.BALL_OF_WOOL, 7);
  h.action(p, N.FRED_THE_FARMER, 'XaM2d6');
  assert.equal(h.quest.getStage(p), 8);
  assert.equal(h.line(p, N.FRED_THE_FARMER, 'You need to collect 20 more balls of wool.').text, 'You need to collect 13 more balls of wool.');
  p.items.set(I.BALL_OF_WOOL, 13);
  h.action(p, N.FRED_THE_FARMER, 'sheep-shearer:finish-handover');
  assert.equal(h.hooks.onNpcDialogueVariant[0]({ npcId: N.FRED_THE_FARMER, player: p }).variant, 'finishing-up');
  assert.equal(h.action(p, N.FRED_THE_FARMER, 'sheep-shearer:finish-handover').handled, true);
  h.action(p, N.FRED_THE_FARMER, 'l--V3R');
  assert.equal(h.quest.getStage(p), 21);
});

test('shearing makes a sheep bald for 50 ticks and never yields wool twice', () => {
  const h = harness('SheepShearer'), p = player();
  p.items.set(I.SHEARS, 1);
  const transforms = [], chat = [];
  const sheep = { getDefinition: () => ({ getId: () => N.SHEEP_18 }), setNpcTransformationId: id => transforms.push(id), forceChat: text => chat.push(text), isRegistered: () => true };
  const event = { player: p, npc: sheep, npcId: N.SHEEP_18, clickType: 1, definition: { getActions: () => ['Shear'] } };
  h.hooks.onNpcInteraction[0](event); h.hooks.onNpcInteraction[0](event);
  assert.deepEqual(chat, ['Baa!'], 'a sheep being shorn is already shorn');
  const shorn = h.tasks.at(-1); assert.equal(shorn.getDelay(), 2); shorn.execute();
  assert.equal(p.items.get(I.WOOL), 1);
  assert.deepEqual(transforms, [N.SHEEP_2]);
  const regrow = h.tasks.at(-1); assert.equal(regrow.getDelay(), 50); regrow.execute();
  h.hooks.onNpcInteraction[0](event);
  h.tasks.at(-1).execute();
  assert.equal(p.items.get(I.WOOL), 2);
});

test('Vampyre Slayer journal is sent as the capture has it at every stage', () => {
  const h = harness('VampyreSlayer'), p = player();
  const journal = () => h.quest.buildJournal(p, h.quest);
  const text = () => journal().join(' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(h.quest.journalAsSent, true);
  assert.equal(text(), 'I can start this quest by talking to Morgan at his home in Draynor Village.');
  h.quest.setStage(p, 1);
  assert.equal(journal()[0], '<col=000080>I spoke to <col=800000>Morgan<col=000080> at his home in <col=800000>Draynor Village<col=000080>. He told me');
  assert.equal(journal()[3], '<col=800000>Draynor<col=000080>. <col=800000>Morgan<col=000080> suggested I begin by seeking out <col=800000>Dr Harlow<col=000080>,');
  h.quest.setStage(p, 2);
  assert.equal(journal()[0], '<str>I spoke to Morgan at his home in Draynor Village. He told me');
  assert.equal(journal().at(-1), '<col=000080>buy him a <col=800000>Beer<col=000080> first.');
  p.setAttribute('vampyre-slayer:beer-given', true);
  assert.match(text(), /found Dr Harlow\. I should see what he can tell me about killing vampyres\.$/);
  p.setAttribute('vampyre-slayer:stake-received', true); p.items.set(I.STAKE, 1);
  assert.equal(journal().length, 14, 'rsprox 105381: components 11-24, with no blank line between paragraphs');
  assert.match(text(), /along with a Hammer\. Most General Stores should stock a Hammer\. Dr Harlow also suggested I carry some Garlic on me\. Morgan might have some\.$/);
  p.items.set(I.STAKE, 0);
  assert.match(text(), /If I lose it, I'll need to ask Dr Harlow for another\./);
  h.quest.setStage(p, 3);
  assert.deepEqual(journal().slice(-3), ['<str>gave me to kill him for good.', '', '<col=ff0000>QUEST COMPLETE!']);
});

test('Harlow takes one beer, remembers it in vampire_secondary and hands over one stake', () => {
  const h = harness('VampyreSlayer'), p = player(); p.items.set(I.BEER, 2);
  const varbits = new Map();
  const packet = p.getPacketSender();
  p.getPacketSender = () => new Proxy(packet, { get: (t, k) => k === 'sendVarbit' ? (id, value) => varbits.set(id, value) : t[k] });
  const variant = () => h.hooks.onNpcDialogueVariant[0]({ npcId: N.DR_HARLOW, player: p }).variant;
  const started = [];
  h.api.onCustomEvent('npc-dialogue:start', request => started.push(request.variant.variant));
  const useBeer = () => {
    const event = { player: p, npcId: N.DR_HARLOW_2, itemId: I.BEER, target: {}, handled: false };
    h.hooks.onItemOnNpc[0](event);
    return event.handled;
  };
  start(h, p, N.MORGAN, 'quest:vampyre-slayer:start');
  assert.equal(variant(), 'dr-harlow');
  assert.equal(useBeer(), false, 'no beer is taken before he asks for one');
  h.line(p, N.DR_HARLOW, "Huh? No, I don't think ssho. Now, buy ush a beer.").after();
  assert.equal(h.quest.getStage(p), 2);
  assert.equal(variant(), 'dr-harlow-talking-to-him-again');
  assert.equal(h.hooks.onNpcDialogueCondition[0]({ npcId: N.DR_HARLOW, player: p, text: 'If the player has a beer:' }), true);
  assert.equal(useBeer(), true);
  assert.deepEqual(started, ['dr-harlow-using-a-beer-on-him']);
  assert.deepEqual(h.action(p, N.DR_HARLOW, 'BokFvm').box.items, [I.BEER]);
  assert.equal(p.items.get(I.BEER), 1);
  assert.deepEqual(p.animations, [], 'rsprox 105341, 105381: no animation hands the beer over');
  assert.equal(varbits.get(15609), 1, 'harlow_given_beer');
  assert.equal(varbits.get(15610), 0);
  assert.equal(variant(), 'dr-harlow-after-giving-the-beer', 'a closed chat does not cost a second beer');
  assert.equal(useBeer(), false);
  h.action(p, N.DR_HARLOW, 'jJK9QV'); h.action(p, N.DR_HARLOW, 'jJK9QV');
  assert.equal(p.items.get(I.STAKE), 1);
  assert.equal(varbits.get(15610), 1, 'harlow_given_stake');
  assert.equal(variant(), 'dr-harlow-talking-to-dr-harlow-after-getting-the-stake');
  p.items.delete(I.STAKE); p.getBanks = () => [{ getAmount: id => id === I.STAKE ? 1 : 0 }];
  assert.equal(h.hooks.onNpcDialogueCondition[0]({ npcId: N.DR_HARLOW, player: p, text: 'If the player lost the stake:' }), false);
});

test('Dr Harlow asks about the Count once after Vampyre Slayer, then only for a drink', () => {
  const h = harness('VampyreSlayer'), p = player();
  const talk = () => h.hooks.onNpcDialogueVariant[0]({ npcId: N.DR_HARLOW, player: p }).variant;
  h.quest.setStage(p, 3);
  assert.equal(talk(), 'single-time-dialogue-after-vampyre-slayer');
  assert.equal(talk(), 'standard-dialogue');
  assert.ok(h.persisted.includes('vampyre-slayer:harlow-greeted'), 'the once-only flag survives a relog');
  const pages = require('../data/definitions/npc-dialogues.json')['Dr Harlow'].variants;
  assert.equal(pages['single-time-dialogue-after-vampyre-slayer'][0].npc ?? pages['single-time-dialogue-after-vampyre-slayer'][0].text, 'Yoush back! Killed that vampyre yet?');
});

test('Morgan marks the legends and the relieved talk in vampire_secondary', () => {
  const h = harness('VampyreSlayer'), p = player(), varbits = new Map();
  const packet = p.getPacketSender();
  p.getPacketSender = () => new Proxy(packet, { get: (t, k) => k === 'sendVarbit' ? (id, value) => varbits.set(id, value) : t[k] });
  start(h, p, N.MORGAN, 'quest:vampyre-slayer:start');
  h.line(p, N.MORGAN_2, "Even if the people here don't realise it, we will never be at peace until we know he's dead!");
  assert.equal(varbits.get(15608), 1, 'morgan_extra_dialogue');
  h.quest.setStage(p, 3);
  assert.equal(h.hooks.onNpcDialogueVariant[0]({ npcId: N.MORGAN_2, player: p }).variant, 'after-vampyre-slayer-first-time');
  assert.equal(varbits.get(15611), 1, 'morgan_postquest_dialogue');
  assert.equal(h.hooks.onNpcDialogueVariant[0]({ npcId: N.MORGAN_3, player: p }).variant, 'after-vampyre-slayer-subsequent-times');
  varbits.clear();
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.deepEqual([...varbits], [[15608, 1], [15609, 1], [15610, 1], [15611, 1]]);
});

test("Morgan's cupboard words a second clove differently", () => {
  const h = harness('VampyreSlayer'), p = player(), boxes = [];
  h.quest.setStage(p, 3);
  p.getDialogueManager = () => ({ startDialogues: chain => boxes.push(chain.getDialogues().get(0)) });
  const object = { getDefinition: () => ({ getInteractions: () => ['Search', 'Close'] }) };
  const search = () => h.hooks.onObjectInteraction[0]({ player: p, object, objectId: O.CUPBOARD_19, clickType: 1 });
  search(); search();
  assert.deepEqual(boxes, [], 'rsprox 3202 t14960/t14962: game messages, no box');
  assert.deepEqual(p.messages, [
    'The cupboard contains garlic. You take a clove.',
    'You take a clove of garlic.',
  ]);
  assert.equal(p.items.get(I.GARLIC), 2);
});

test("Morgan's cupboard in-quest gives the clove in an item box (rsprox 105381)", () => {
  const h = harness('VampyreSlayer'), p = player(), boxes = [];
  h.quest.setStage(p, 2);
  p.getDialogueManager = () => ({ startDialogues: chain => boxes.push(chain.getDialogues().get(0)) });
  const object = { getDefinition: () => ({ getInteractions: () => ['Search', 'Close'] }) };
  const search = () => h.hooks.onObjectInteraction[0]({ player: p, object, objectId: O.CUPBOARD_19, clickType: 1 });
  search(); search();
  assert.deepEqual(boxes.map(box => [box.constructor.name, box.getText()]), [
    ['ItemStatementDialogue', 'The cupboard contains garlic. You take a clove.'],
    ['ItemStatementDialogue', 'You take a clove of garlic from the cupboard.'],
  ]);
  assert.deepEqual(p.messages, [], 'rsprox 105381: the box logs the line, so no game message repeats it');
  assert.equal(p.items.get(I.GARLIC), 2);
});

test("Morgan's cupboard with a full inventory shows the recorded no-room box and gives no garlic", () => {
  const h = harness('VampyreSlayer'), p = player(), boxes = [];
  p.getDialogueManager = () => ({ startDialogues: chain => boxes.push(chain.getDialogues().get(0)) });
  p.full = true;
  const object = { getDefinition: () => ({ getInteractions: () => ['Search', 'Close'] }) };
  h.hooks.onObjectInteraction[0]({ player: p, object, objectId: O.CUPBOARD_19, clickType: 1 });
  assert.deepEqual(boxes.map(box => [box.constructor.name, box.getText()]), [
    ['StatementDialogue', "The cupboard contains garlic, but you don't<br>have room to hold it at the moment."],
  ]);
  assert.deepEqual(p.messages, []);
  assert.equal(p.items.get(I.GARLIC) ?? 0, 0);
});

test('the Count regenerates without both tools; the staked death follows the captured ticks', () => {
  const h = harness('VampyreSlayer'), p = player(); h.quest.setStage(p, 2);
  const deaths = [], forms = [];
  const npc = { getId: () => N.COUNT_DRAYNOR, getCombat: () => ({ getKiller: () => p }), getDefinition: () => ({ getHitpoints: () => 35 }), setHitpoints: hp => { npc.hp = hp; },
    setNpcTransformationId: id => forms.push(id), appendDeath: () => deaths.push(true) };
  const run = () => { const task = h.tasks.shift(); assert.equal(task.getDelay(), 1); task.execute(); };
  const death = { npc }; h.hooks.onNpcBeforeDeath[0](death);
  assert.equal(death.preventDeath, true);
  assert.equal(npc.hp, 20, 'rsprox 1710: the Count regenerates with a heal of 20, not to full');
  p.items.set(I.STAKE, 1); p.items.set(I.HAMMER, 1);
  const kill = { npc }; h.hooks.onNpcBeforeDeath[0](kill);
  assert.equal(kill.preventDeath, true, 'the death waits for the hammering');
  assert.deepEqual([p.animations, forms, deaths], [[], [], []]);
  run();
  assert.deepEqual(p.animations, [806]);
  assert.deepEqual(forms, [N.COUNT_DRAYNOR_4]);
  assert.equal(deaths.length, 1);
  const scripted = { npc }; h.hooks.onNpcBeforeDeath[0](scripted);
  assert.equal(scripted.preventDeath, undefined, 'his own death goes through');
  run();
  h.hooks.onNpcDeath[0]({ npcId: N.COUNT_DRAYNOR_4, npc, killer: p });
  assert.equal(h.quest.getStage(p), 2, 'completion waits a tick after he is gone');
  run();
  assert.equal(h.quest.getStage(p), 3);
  assert.equal(p.items.get(I.STAKE), 0); assert.equal(p.items.get(I.HAMMER), 1);
  assert.deepEqual(p.xp, [[core.Skill.ATTACK, 4825]]);
});

test('Count coffin controls the private fight, garlic drains, restoration, candles and basement exit', () => {
  const tasks = [], spawned = [], removed = [], objects = [], hooks = {};
  let cycle = 0, crypt, candles = false, started = true, complete = false;
  class Area { constructor() { this.members = []; } }
  class PrivateArea extends Area {
    constructor() { super(); this.entities = []; }
    enter(entity) { entity.area = this; }
    add(entity) { this.entities.push(entity); entity.area = this; }
    isDestroyed() { return this.destroyed === true; }
    postLeave() {}
    destroy() { this.destroyed = true; }
  }
  const p = player(); let target;
  const said = [];
  p.getCombat = () => ({ getTarget: () => target, getAutocastSpell: () => null, getCastSpell: () => null });
  p.getPacketSender = () => ({ sendObject: object => objects.push(object.getId()), sendObjectRemoval: () => objects.push('removed') });
  p.getLocation = () => new core.Location(3077, 9772, 0);
  p.forceChat = line => said.push(line);
  p.isPlayer = () => true;
  p.isPlayerBot = () => true;
  const api = new Proxy({
    core: { ...core, Area, PrivateArea, World: { getProcessCycle: () => cycle }, TaskManager: { submit: task => tasks.push(task) },
      MapObjects: { get: () => candles ? {} : null } },
    emitCustomEvent: (name, request) => { if (name === 'quest:is-started') request.started = started; if (name === 'quest:is-complete') request.complete = complete; },
    onCustomEvent: noop,
    registerArea: area => { crypt = area; },
    spawnNpc: definition => {
      const base = [30, 25, 30, 1, 1];
      const npc = { definition, hp: 35, anims: [], override: null,
        getId: () => definition.id, getHitpoints: () => npc.hp, getMaxHitpoints: () => 35,
        heal: hp => { npc.hp = Math.min(35, npc.hp + hp); },
        setHitpoints: hp => { npc.hp = hp; },
        performAnimation: anim => npc.anims.push(anim.getId()),
        setCombatXpMultiplier: amount => { npc.xpRate = amount; },
        getCurrentDefinition: () => ({ getStats: () => npc.override?.stats ?? base }),
        setCombatOverride: override => { npc.override = override; },
        getCombat: () => ({ attack: player => { npc.target = player; } }),
      };
      spawned.push(npc); return npc;
    },
    removeNpc: npc => removed.push(npc),
  }, { get: (t, key) => t[key] ?? ((...args) => { hooks[key] = args.find(arg => typeof arg === 'function'); }) });
  require('../plugins/bosses/CountDraynor.plugin').register(api);
  assert.equal(hooks.onPlayerProcess, undefined, 'the encounter never polls every player');
  const coffin = new core.GameObject(O.COFFIN_46, new core.Location(3077, 9775, 0), 10, 3, null);
  const open = () => hooks.onObjectFirstClick({ player: p, object: coffin });
  const boxes = [];
  p.getDialogueManager = () => ({ startDialogues: chain => boxes.push(chain.getDialogues().get(0)) });
  started = false; open();
  started = true; complete = true; open();
  complete = false;
  assert.deepEqual(boxes.map(box => [box.constructor.name, box.getText()]),
    Array(2).fill(['StatementDialogue', 'The coffin is sealed shut.']));
  assert.deepEqual(p.messages, [], 'rsprox 105381, 105337: a message box, not a game message');
  open();
  open();
  assert.deepEqual(p.messages.splice(0), ['You should probably deal with the vampyre!']);
  assert.deepEqual(objects, [], 'rsprox 3275, 1710: the lid opens two ticks after the player arrives');
  const run = delay => tasks.find(task => task.getDelay() === delay).execute();
  run(1);
  assert.deepEqual(objects, [O.COFFIN_9]);
  run(5);
  assert.equal(spawned[0].definition.id, N.COUNT_DRAYNOR_2);
  assert.deepEqual(spawned[0].anims, [3114]);
  assert.deepEqual(objects, [O.COFFIN_9, 26209], 'rsprox 105381: an invisible loc stands in for the coffin');
  run(10);
  const count = spawned[1];
  assert.equal(count.definition.id, N.COUNT_DRAYNOR);
  assert.equal(count.definition.owner, p); assert.equal(count.definition.ownerOnly, true);
  assert.deepEqual(objects, [O.COFFIN_9, 26209, O.COFFIN_46], 'the coffin is closed as he appears');
  assert.deepEqual(removed, [spawned[0]]);
  assert.deepEqual(count.anims, [3115]);
  assert.equal(count.target, undefined, 'the rising Count does not swing on its spawn tick');
  run(11);
  assert.equal(count.target, p); assert.equal(count.xpRate, undefined, 'his -97.5% comes from npc-combat-xp-bonuses.json');

  p.items.set(I.GARLIC, 1);
  const tick = () => p.area.process(count);
  tick();
  assert.equal(count.override, null, 'garlic waits for the player to attack');
  target = count;
  tick();
  assert.equal(count.hp, 25, 'garlic drains 10 Hitpoints');
  assert.deepEqual(count.override.stats, [20, 15, 0, 1, 1]);
  assert.deepEqual(p.messages.splice(0), ["The vampyre seems to be weakened by the garlic you're carrying."]);
  assert.equal(hooks.registerMeleeHitModifier(p, 6), 7);
  tick();
  assert.deepEqual(p.messages, [], 'a drain already in place is not taken again');
  cycle = 5; tick();
  assert.equal(count.hp, 26);
  assert.deepEqual(count.override.stats, [21, 16, 1, 1, 1], 'a point returns every five ticks');
  for (cycle = 10; cycle <= 45; cycle += 5) tick();
  assert.deepEqual(p.messages, []);
  cycle = 50; tick();
  assert.deepEqual(count.override.stats, [20, 15, 10, 1, 1], 'Attack and Strength are taken again once full');
  assert.deepEqual(p.messages.splice(0), ["The vampyre seems to be weakened by the garlic you're carrying."]);

  candles = true; cycle = 100;
  tasks.length = 0;
  p.area.process(p);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].getDelay(), 2, 'the burn follows the step by two ticks');
  cycle = 107; p.area.process(p);
  assert.equal(tasks.length, 1, 'at most once in eight ticks');
  cycle = 108; crypt.process(p);
  assert.equal(tasks.length, 2, 'the basement burns with or without a fight');
  tasks[0].execute();
  assert.deepEqual(p.messages.splice(0), ['The candles on the floor burn your feet!']);
  assert.ok(['Eeek!', 'Gah!', 'Ow!', 'Oooch!'].includes(said[0]));

  hooks.onNpcDeath({ npc: count });
  assert.equal(count.__skipDefaultRespawn, true);
  assert.equal(p.area.owner, p, 'death leaves the player in the basement');
});

test("Cook's special range enforces the quest unlock and applies its food-specific burn levels", () => {
  const Cooking = require('../plugins/skills/Cooking.plugin');
  let complete = false;
  const objectHooks = {};
  Cooking.register(new Proxy({ core, getTaskManager: () => ({ submit: noop }),
    emitCustomEvent: (name, request) => { if (name === 'quest:is-complete') request.complete = complete; },
    onObjectInteraction: (name, actions) => { objectHooks[name] = actions; },
  }, { get: (t, k) => t[k] ?? noop }));
  const p = player(), sessions = new Map();
  const inv = p.getInventory(); inv.contains = id => inv.getAmount(id) > 0;
  p.getInventory = () => inv; p.items.set(I.BREAD_DOUGH, 1);
  const skills = p.getSkillManager(); skills.getCurrentLevel = () => 34; p.getSkillManager = () => skills;
  const range = { getId: () => O.COOKING_RANGE, getDefinition: () => ({ getName: () => 'Cooking range' }),
    getLocation: () => new core.Location(3212, 3215, 0), getPrivateArea: () => null, getType: () => 10, getFace: () => 0 };
  const bread = Cooking.COOKABLE_BY_RAW.get(I.BREAD_DOUGH);
  assert.equal(Cooking._test.startCooking(p, range, bread, sessions), false);
  assert.equal(p.items.get(I.BREAD_DOUGH), 1);
  complete = true;
  assert.equal(Cooking._test.startCooking(p, range, bread, sessions), true);
  assert.equal(Cooking._test.stopBurnLevel(p, bread, O.COOKING_RANGE), 34);
  assert.equal(Cooking._test.isSuccess(p, bread, O.COOKING_RANGE), true);
  for (const recipe of Cooking.COOKABLE_BY_RAW.values()) {
    if (recipe.chance?.lumbridge) {
      assert.ok(Cooking._test.stopBurnLevel(p, recipe, O.COOKING_RANGE) <= Cooking._test.stopBurnLevel(p, recipe), `the special range must improve ${recipe.name}`);
    }
  }
  const shark = Cooking.COOKABLE_BY_RAW.get(I.RAW_SHARK);
  assert.equal(Cooking._test.stopBurnLevel(p, shark, O.COOKING_RANGE), Cooking._test.stopBurnLevel(p, shark));
  assert.ok(objectHooks['Cooking range'].Cook);
});
