// Run after yarn build: node --test tests/qh728-q125.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

require('node:test').before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(
    require('node:path').resolve(__dirname, '..'));
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');

// The route test only needs the registered transcript selector to run.
runtime.startTranscript = () => true;

const VARBIT_SUROK_QUEST = 3523;
const VARBIT_FOLDER_CHECK = 3525;
const INVENTORY_SIZE = 28;

function setup() {
  const hooks = {
    custom: new Map(), variants: [], conditions: [], login: [], itemOnItem: [],
    itemOnObject: [], itemOnNpc: [], itemAction: [], objects: [], startup: [], worldObjects: [],
    talk: [], deaths: [], drops: [],
  };
  const core = PluginManager.getCoreApi();
  const api = new Proxy({
    core,
    persistAttribute() {},
    onNpcDialogueVariant: (fn) => hooks.variants.push(fn),
    onNpcDialogueCondition: (fn) => hooks.conditions.push(fn),
    onCustomEvent(name, fn) {
      const list = hooks.custom.get(name) ?? [];
      list.push(fn);
      hooks.custom.set(name, list);
    },
    emitCustomEvent(name, event) { for (const fn of hooks.custom.get(name) ?? []) fn(event); },
    onItemOnItem: (fn) => hooks.itemOnItem.push(fn),
    onItemOnObject: (fn) => hooks.itemOnObject.push(fn),
    onItemOnNpc: (fn) => hooks.itemOnNpc.push(fn),
    onItemAction: (fn) => hooks.itemAction.push(fn),
    onObjectInteraction: (fn) => hooks.objects.push(fn),
    onNpcInteraction: (fn) => hooks.talk.push(fn),
    onNpcDeath: (fn) => hooks.deaths.push(fn),
    onNpcBeforeDeath() {},
    onNpcHitModify() {},
    onPlayerLogin: (fn) => hooks.login.push(fn),
    onServerStartup: (fn) => hooks.startup.push(fn),
    onPlayerLogout() {},
    onPlayerDeath() {},
    spawnNpc(def) {
      return {
        def,
        getId: () => def.id,
        getOwner: () => def.owner,
        getLocation: () => new core.Location(def.x, def.y, def.z),
        getCombat: () => ({ attack() {} }),
        getHitpoints: () => 75,
        setHitpoints() {},
        isRegistered: () => true,
      };
    },
    removeNpc() {},
    getWorld: () => ({ getNpcs: () => [] }),
    getObjectManager: () => ({ register: (object) => hooks.worldObjects.push(object) }),
    getItemOnGroundManager: () => ({ registerLocation: (_owner, item) => hooks.drops.push(item.getId()) }),
  }, { get(target, key) { return target[key] ?? (() => {}); } });
  require('../plugins/quests/quests/WhatLiesBelow.Quest')(api);
  const quest = runtime.getRegisteredQuests().at(-1);

  const attributes = new Map();
  const items = new Map();
  const varbits = new Map();
  const messages = [];
  const bankItems = new Map();
  const equipment = new Map();
  const player = {
    freeSlots: INVENTORY_SIZE,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({
      getAmount: (id) => items.get(id) ?? 0,
      isFull: () => player.freeSlots < 1,
      getFreeSlots: () => player.freeSlots,
      adds(id, amount = 1) {
        if (player.freeSlots < amount) return;
        items.set(id, (items.get(id) ?? 0) + amount);
        player.freeSlots -= amount;
      },
      deleteNumber(id, amount) {
        assert.ok((items.get(id) ?? 0) >= amount, 'cannot consume missing item ' + id);
        items.set(id, items.get(id) - amount);
        player.freeSlots += amount;
      },
    }),
    getBank: (tab) => tab === 0 ? { contains: (id) => (bankItems.get(id) ?? 0) > 0 } : null,
    getEquipment: () => ({ get: (slot) => equipment.get(slot) }),
    getPacketSender: () => sender,
    getSkillManager: () => ({
      getMaxLevel: () => 99,
      addExperiences() {},
    }),
    getDialogueManager: () => ({ reset() {}, startDialogues() {}, isActive: () => false, getCurrent: () => null }),
    sendMessage: (message) => messages.push(message),
    getLocation: () => new core.Location(0, 0, 0),
    isRegistered: () => true,
    getUsername: () => 'qh728-q125',
  };
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    getVarbit: (id) => varbits.get(id) ?? 0,
  }, { get(target, key) { return target[key] ?? (() => sender); } });

  const emit = (name, event = {}) => api.emitCustomEvent(name, { player, ...event });
  const condition = (stepId, npcId = 4158) => {
    for (const fn of hooks.conditions) {
      const answer = fn({ player, npcId, stepId });
      if (typeof answer === 'boolean') return answer;
    }
    return null;
  };
  /** A transcript line about to play: what the quest hangs on it runs as the chatbox reaches it. */
  const line = (npcId, text) => {
    const event = { player, npcId, text };
    api.emitCustomEvent('npc-dialogue:line', event);
    event.before?.();
    return event;
  };
  return { api, core, quest, player, items, bankItems, equipment, attributes, varbits, messages, hooks, emit, condition, line };
}

const LINES = {
  kill: "Kill the outlaws and get those papers back from them for me. Here's a folder in which you can put the pages. Be careful, though; those outlaws are tough.",
  job: "Yes, well, I'm sure that may be the case. However, what I want you to do is take this letter to someone for me.",
  gotIt: 'Letter. Wizard. Varrock. Library. Got it!',
  secret: 'My secret is this. I have been spending time here in the palace library trying to discover some ancient spells and magics.',
  wand: 'Take this metal wand. You will also need 15 chaos runes.',
  excellent: 'Excellent! Well done! I knew that you would not let me down.',
  treason: 'This letter is treasonous! This does indeed confirm my worst fears.',
  getting: "I'm just getting to that.",
  plan: "Okay, here's what I need you to do.",
  zaff: 'His name is Zaff. He runs a staff shop in Varrock.',
  whatNow: 'Okay, so what do I do now?',
  ring: 'Take this beacon ring and some instructions.',
  thanks: 'Okay, thanks, Zaff!',
  guard: "So! You're with the Secret Guard, eh?",
};

test('What Lies Below completes at live stage 150 and an old save is converted once at login', () => {
  const h = setup();
  h.quest.setStage(h.player, 140);
  assert.equal(h.varbits.get(VARBIT_SUROK_QUEST), 140);
  assert.equal(h.quest.isComplete(h.player), false, 'Surok is sealed but the reward is still to claim');

  h.emit('npc-dialogue:action', { npcId: h.core.NpcIdentifiers.RAT_BURGISS, stepId: 'ZJvcFu' });
  assert.equal(h.quest.getStage(h.player), 150);
  assert.equal(h.quest.isComplete(h.player), true);

  // Saves from before live's values: 30 meant briefed, 140 complete.
  for (const [saved, expected] of [[10, 10], [20, 30], [30, 50], [55, 55], [60, 60], [70, 80], [80, 110], [110, 110], [120, 140], [140, 150]]) {
    const legacy = setup();
    legacy.player.setAttribute('quest.what_lies_below.stage', saved);
    for (let repeat = 0; repeat < 2; repeat++) for (const login of legacy.hooks.login) login({ player: legacy.player });
    assert.equal(legacy.quest.getStage(legacy.player), expected, 'saved stage ' + saved);
    assert.equal(legacy.items.get(legacy.core.ItemIdentifiers.BEACON_RING) ?? 0, 0, 'conversion grants nothing');
  }
});

test('What Lies Below sends the rest of varp 992 as live does', () => {
  const h = setup();
  h.quest.setStage(h.player, 72);
  h.emit('quest:stage-changed', { key: 'what_lies_below' });
  assert.equal(h.varbits.get(9654), 0, 'surok_vis before Zaff');
  h.quest.setStage(h.player, 80);
  h.emit('quest:stage-changed', { key: 'what_lies_below' });
  assert.equal(h.varbits.get(9654), 1, 'surok_vis from stage 80');

  h.player.setAttribute('what-lies-below:tunnel', 1);
  h.varbits.clear();
  for (const login of h.hooks.login) login({ player: h.player });
  assert.equal(h.varbits.get(3524), 1, 'dug statue');
  assert.equal(h.varbits.get(3529), 1);
});

test('What Lies Below startup and login use the cached statue without adding another', () => {
  const h = setup();
  for (const startup of h.hooks.startup) startup({});
  for (let repeat = 0; repeat < 2; repeat++) for (const login of h.hooks.login) login({ player: h.player });
  assert.deepEqual(h.hooks.worldObjects, [], 'the cache already supplies the Tunnel of Chaos statue');
});

test('What Lies Below Surok takes the infused wand and bowl as he praises them', () => {
  const h = setup();
  const I = h.core.ItemIdentifiers;
  h.quest.setStage(h.player, 55);
  h.items.set(I.INFUSED_WAND, 1);
  h.items.set(I.BOWL, 1);
  h.player.freeSlots = 0;
  h.line(h.core.NpcIdentifiers.SUROK_MAGIS, LINES.excellent);
  assert.equal(h.items.get(I.INFUSED_WAND) ?? 0, 0);
  assert.equal(h.items.get(I.BOWL) ?? 0, 0);
  assert.equal(h.items.get(I.SUROKS_LETTER), 1);
  assert.equal(h.quest.getStage(h.player), 60);
});

test("What Lies Below replaces a lost Surok's letter and tracks whether it was read", () => {
  const h = setup();
  const I = h.core.ItemIdentifiers;
  const surok = h.core.NpcIdentifiers.SUROK_MAGIS;
  h.quest.setStage(h.player, 60);
  assert.equal(h.condition('au4yB2', surok), true);
  assert.equal(h.condition('ku3VvI', surok), false);
  h.emit('npc-dialogue:action', { npcId: surok, stepId: 'pRyGCh' });
  assert.equal(h.items.get(I.SUROKS_LETTER), 1);
  assert.equal(h.quest.getStage(h.player), 60);

  h.hooks.itemAction[0]({ player: h.player, itemId: I.SUROKS_LETTER, option: 'Read' });
  h.items.set(I.SUROKS_LETTER, 0);
  assert.equal(h.condition('au4yB2', surok), false);
  assert.equal(h.condition('ku3VvI', surok), true, 'destroyed after reading');
});

test('What Lies Below offers to accuse Rat only after the letter was read', () => {
  const h = setup();
  const options = [{ text: 'Yes! I have a letter for you.' }, { text: 'Yes, and you have some explaining to do!' }, { text: "What, you're still here?" }];
  // The quest narrows the menu through the event itself, so it is emitted as it is.
  const unread = { player: h.player, npcId: h.core.NpcIdentifiers.RAT_BURGISS, options };
  h.api.emitCustomEvent('npc-dialogue:menu', unread);
  assert.deepEqual(unread.options.map(option => option.text), ['Yes! I have a letter for you.', "What, you're still here?"]);

  h.player.setAttribute('what-lies-below:read-letter', 1);
  const read = { player: h.player, npcId: h.core.NpcIdentifiers.RAT_BURGISS, options };
  h.api.emitCustomEvent('npc-dialogue:menu', read);
  assert.equal(read.options.length, 3);
});

test('What Lies Below folder retry branch grants a replacement folder', () => {
  const h = setup();
  const I = h.core.ItemIdentifiers;
  h.quest.setStage(h.player, 10);
  h.player.setAttribute('what-lies-below:papers', 4);
  assert.equal(h.condition('c2lR7V'), true);
  assert.equal(h.items.get(I.AN_EMPTY_FOLDER) ?? 0, 0, 'checking a branch does not grant its item');
  h.line(h.core.NpcIdentifiers.RAT_BURGISS, LINES.kill);
  assert.equal(h.items.get(I.AN_EMPTY_FOLDER), 1);
  assert.equal(h.player.getAttribute('what-lies-below:papers'), 0);
  assert.equal(h.varbits.get(VARBIT_FOLDER_CHECK), 0);
  assert.equal(h.condition('c2lR7V'), false, 'an owned folder is not duplicated');
  h.line(h.core.NpcIdentifiers.RAT_BURGISS, LINES.kill);
  assert.equal(h.items.get(I.AN_EMPTY_FOLDER), 1);
});

test('a banked folder keeps its pages and is not replaced by Rat', () => {
  const h = setup();
  h.quest.setStage(h.player, 10);
  h.player.setAttribute('what-lies-below:papers', 4);
  h.bankItems.set(h.core.ItemIdentifiers.USED_FOLDER, 1);
  assert.equal(h.condition('c2lR7V'), false);
  h.line(h.core.NpcIdentifiers.RAT_BURGISS, LINES.kill);
  assert.equal(h.player.getAttribute('what-lies-below:papers'), 4);
  assert.equal(h.items.get(h.core.ItemIdentifiers.AN_EMPTY_FOLDER) ?? 0, 0);
});

test('What Lies Below outlaws drop a page only while pages are still needed', () => {
  const h = setup();
  const I = h.core.ItemIdentifiers;
  const outlaw = { killer: h.player, npcId: h.core.NpcIdentifiers.OUTLAW, npc: { getLocation: () => new h.core.Location(3118, 3474) } };
  const kill = () => h.hooks.deaths[0]({ ...outlaw });
  kill();
  assert.deepEqual(h.hooks.drops, [], 'no page before the quest');
  h.quest.setStage(h.player, 10);
  kill();
  assert.deepEqual(h.hooks.drops, [I.RATS_PAPER]);
  assert.ok(h.messages.includes("<col=ef1020>Untradeable drop: Rat's paper</col>"));
  h.items.set(I.RATS_PAPER, 1);
  h.player.setAttribute('what-lies-below:papers', 4);
  kill();
  assert.equal(h.hooks.drops.length, 1, 'five pages are enough');
});

test('post-quest Zaff reclaims a missing Beacon ring once, with bank, worn and capacity guards', () => {
  const h = setup();
  const N = h.core.NpcIdentifiers;
  const ring = h.core.ItemIdentifiers.BEACON_RING;
  h.quest.setStage(h.player, 150);
  const select = (npcId) => h.hooks.variants.map(fn => fn({ player: h.player, npcId })).find(value => value != null);
  assert.deepEqual(select(N.ZAFF), { page: 'Zaff', variant: 'standard-dialogue-members-worlds' });
  assert.deepEqual(select(N.ANNA_JONES), { page: 'Anna Jones', variant: 'after-completing-what-lies-below-while-the-statue-is-intact' });
  h.bankItems.set(ring, 1);
  assert.equal(h.condition('S2p6HZ', N.ZAFF), true);
  h.emit('npc-dialogue:action', { npcId: N.ZAFF, stepId: '-qkbDJ' });
  assert.equal(h.items.get(ring) ?? 0, 0);
  h.bankItems.clear();
  h.equipment.set(h.core.Equipment.RING_SLOT, new h.core.Item(ring, 1));
  assert.equal(h.condition('hPduM1', N.ZAFF), true);
  h.emit('npc-dialogue:action', { npcId: N.ZAFF, stepId: '-qkbDJ' });
  assert.equal(h.items.get(ring) ?? 0, 0);
  h.equipment.clear();
  h.player.freeSlots = 0;
  assert.equal(h.condition('xgclJB', N.ZAFF), true);
  h.emit('npc-dialogue:action', { npcId: N.ZAFF, stepId: '-qkbDJ' });
  assert.equal(h.items.get(ring) ?? 0, 0);
  h.player.freeSlots = 1;
  h.emit('npc-dialogue:action', { npcId: N.ZAFF, stepId: '-qkbDJ' });
  assert.equal(h.items.get(ring), 1);
  h.emit('npc-dialogue:action', { npcId: N.ZAFF, stepId: '-qkbDJ' });
  assert.equal(h.items.get(ring), 1);
});

test('What Lies Below walks the captured stages from 0 to 150', () => {
  const h = setup();
  const I = h.core.ItemIdentifiers;
  const N = h.core.NpcIdentifiers;
  const at = (stage) => assert.equal(h.quest.getStage(h.player), stage);
  at(0);
  h.line(N.RAT_BURGISS, LINES.kill);
  at(10);
  assert.equal(h.items.get(I.AN_EMPTY_FOLDER), 1);

  h.items.set(I.RATS_PAPER, 5);
  h.player.freeSlots = 22;
  const itemOnItem = h.hooks.itemOnItem[0];
  for (let page = 0; page < 5; page++) {
    const event = { player: h.player, usedItemId: I.RATS_PAPER, usedWithItemId: page === 0 ? I.AN_EMPTY_FOLDER : I.USED_FOLDER, handled: false };
    itemOnItem(event);
    assert.equal(event.handled, true, 'page ' + (page + 1) + ' added');
    assert.equal(h.varbits.get(VARBIT_FOLDER_CHECK), page + 1);
  }
  assert.equal(h.items.get(I.RATS_PAPER) ?? 0, 0);
  assert.equal(h.items.get(I.FULL_FOLDER), 1);
  assert.ok(h.messages.includes('You add the page to the folder that Rat gave to you.'));
  assert.ok(h.messages.includes('You need to find 1 more page.'));

  h.emit('npc-dialogue:action', { npcId: N.RAT_BURGISS, stepId: 'hNHQSL' });
  at(20);
  assert.equal(h.items.get(I.FULL_FOLDER) ?? 0, 0);
  assert.equal(h.varbits.get(VARBIT_FOLDER_CHECK), 0);
  h.line(N.RAT_BURGISS, LINES.job);
  at(25);
  h.line(N.RAT_BURGISS, LINES.gotIt);
  at(30);
  assert.equal(h.items.get(I.LETTER_TO_SUROK), 1);

  const here = h.line(N.SUROK_MAGIS, 'Here it is!');
  assert.equal(here.pauseTicks, 6, 'the letter burns before Surok answers');
  here.after();
  at(40);
  assert.equal(h.items.get(I.LETTER_TO_SUROK) ?? 0, 0);
  h.line(N.SUROK_MAGIS, LINES.secret);
  at(45);
  h.line(N.SUROK_MAGIS, LINES.wand);
  at(50);
  assert.equal(h.items.get(I.WAND), 1);
  assert.equal(h.items.get(I.SINKETHS_DIARY), 1);

  h.items.set(I.CHAOS_RUNE, 15);
  const altar = { player: h.player, itemId: I.WAND, objectId: h.core.ObjectIdentifiers.ALTAR_55, handled: false };
  h.hooks.itemOnObject[0](altar);
  assert.equal(altar.handled, true);
  assert.equal(h.items.get(I.CHAOS_RUNE) ?? 0, 0);
  assert.equal(h.items.get(I.WAND) ?? 0, 0);
  assert.equal(h.items.get(I.INFUSED_WAND), 1);
  at(55);

  h.items.set(I.BOWL, 1);
  h.line(N.SUROK_MAGIS, LINES.excellent);
  at(60);
  assert.equal(h.items.get(I.SUROKS_LETTER), 1);

  h.line(N.RAT_BURGISS, LINES.treason);
  at(70);
  assert.equal(h.items.get(I.SUROKS_LETTER) ?? 0, 0);
  h.line(N.RAT_BURGISS, LINES.getting);
  at(71);
  h.line(N.RAT_BURGISS, LINES.plan);
  at(72);
  h.line(N.RAT_BURGISS, LINES.zaff);
  at(80);

  h.line(N.ZAFF, LINES.whatNow);
  at(81);
  h.line(N.ZAFF, LINES.ring);
  assert.equal(h.items.get(I.BEACON_RING), 1);
  assert.equal(h.items.get(I.ZAFFS_INSTRUCTIONS), 1);
  h.line(N.ZAFF, LINES.thanks);
  at(110);
  h.line(N.SUROK_MAGIS, LINES.guard);
  at(115);

  // The fight and cure need the library copy; the live playthrough covers them.
  h.quest.setStage(h.player, 140);
  h.emit('npc-dialogue:action', { npcId: N.RAT_BURGISS, stepId: 'ZJvcFu' });
  at(150);
  assert.equal(h.quest.isComplete(h.player), true);
});

test('What Lies Below boxes the confirm and altar messages', () => {
  const h = setup();
  for (const stepId of ['24Bsbw', '-7Corj', 'YIsrvp']) {
    const message = { player: h.player, npcId: h.core.NpcIdentifiers.RAT_BURGISS, kind: 'message', stepId };
    h.api.emitCustomEvent('npc-dialogue:action', message);
    assert.deepEqual(message.box, { statement: true }, stepId);
  }
});

test('What Lies Below starts the "Talk-To" conversations the shared player never answers', () => {
  const h = setup();
  const N = h.core.NpcIdentifiers;
  const started = [];
  h.api.onCustomEvent('npc-dialogue:start', (request) => { started.push(request.variant); request.handled = true; });
  const talk = (npcId, action) => {
    const event = { player: h.player, npcId, npc: null, clickType: 1, definition: { getActions: () => [action] }, handled: false };
    h.hooks.talk[0](event);
    return event.handled;
  };

  h.quest.setStage(h.player, 50);
  assert.equal(talk(N.ANNA_JONES, 'Talk-To'), true);
  assert.deepEqual(started, ['statue-of-saradomin-talking-to-anna-jones-before-digging-the-statue-of-saradomin']);
  h.quest.setStage(h.player, 80);
  assert.equal(talk(N.SUROK_MAGIS_2, 'Talk-To'), true);
  assert.equal(started.at(-1), 'confronting-surok-magis');
  assert.equal(talk(N.SUROK_MAGIS, 'Talk-to'), false, 'the shared player answers "Talk-to" itself');
  assert.equal(started.length, 2);
});

test('Anna Jones does not also say "you have one" about the pickaxe she just handed over', () => {
  const h = setup();
  const I = h.core.ItemIdentifiers;
  const N = h.core.NpcIdentifiers;
  h.emit('npc-dialogue:action', { npcId: N.ANNA_JONES, stepId: 'nPRrax' });
  assert.equal(h.items.get(I.BRONZE_PICKAXE), 1);
  assert.equal(h.condition('L6FzLy', N.ANNA_JONES), false);
});
