// From server/: node --test tests/remaining-reef-scrambled-parity.test.cjs (after yarn build).
const assert = require('node:assert/strict');
const { test, before, afterEach } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const runtime = require('../plugins/quests/QuestRuntime');
const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
const { World } = require('../dist/game/World');
const { ActionDialogue } = require('../dist/game/model/dialogues/entries/impl/ActionDialogue');
const { Inventory } = require('../dist/game/model/container/impl/Inventory');
const { pickVariant } = require('../plugins/npcs/NpcDialogues.plugin');
const transcripts = require('../data/definitions/npc-dialogues.json');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers, O = core.ObjectIdentifiers;
let nextIndex = 1;
const noop = () => {};
afterEach(() => { for (const ship of StaticShips.all()) StaticShips.dispose(ship); });
before(async () => { await CachePipeline.initialize(path.resolve(__dirname, '..')); new NpcDefinitionLoader().load(); });

function harness(name) {
  const hooks = {}, events = {}, tasks = [], areas = [], npcs = [], removed = [], objects = [], ground = [], clicks = new Map(), buttons = new Map(), namedNpcs = new Map(), namedObjects = new Map(), itemActions = new Map();
  const objectManager = { register: object => objects.push(object), deregister: object => { const i = objects.indexOf(object); if (i >= 0) objects.splice(i, 1); } };
  const api = new Proxy({ core: { ...core, World: { ...core.World, getNpcsNear: () => npcs }, TaskManager: {
    submit(task) { task.setRunning(true); tasks.push(task); },
    cancelTasks(key) { tasks.filter(task => task.key === key).forEach(task => task.stop()); },
  }, ObjectManager: { register: object => objects.push(object), deregister: noop } },
    registerArea: area => areas.push(area),
    getObjectManager: () => objectManager,
    getItemOnGroundManager: () => ({ registerLocation: (...args) => ground.push(args), getGroundItem: () => null }),
    onInterfaceActionButton: (ids, fn) => [].concat(ids).forEach(id => { const callbacks = buttons.get(id) ?? []; callbacks.push(fn); buttons.set(id, callbacks); }),
    onObjectClick: (ids, click, fn) => [].concat(ids).forEach(id => clicks.set(id, fn)),
    onNpcInteraction: (name, actions) => namedNpcs.set(name, actions),
    onItemAction: (name, actions) => itemActions.set(name, actions),
    onObjectInteraction: (name, actions) => { if (typeof name === 'function') (hooks.onObjectInteraction ??= []).push(name); else namedObjects.set(name, actions); },
    onObjectFirstClick: (ids, fn) => [].concat(ids).forEach(id => clicks.set(id, fn)),
    persistAttribute: noop,
    onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => (events[key] ?? []).forEach(fn => fn(event)),
    sendMultiChatboxPrompt(p, title, ...pairs) { p.prompt = { title, options: pairs.filter((_, i) => i % 2 === 0), pairs }; return true; },
    spawnNpc(definition) {
      let location = new core.Location(definition.x, definition.y, definition.z), area = null;
      const npc = { ...definition, animations: [], graphics: [], getId: () => definition.id, getIndex: () => npc.index,
        index: nextIndex++, setForceMovement: movement => { npc.forceMovement = movement; }, getLocation: () => location, moveTo: to => { location = to; },
        getArea: () => area, setArea: value => { area = value; }, isNpc: () => true, isPlayer: () => false, getAsNpc: () => npc,
        isRegistered: () => !npc.removed, setPositionToFace: noop, forceChat: text => { npc.said = text; },
        performAnimation: animation => npc.animations.push(animation.getId()), performGraphic: graphic => npc.graphics.push(graphic.id),
        getMovementQueue: () => ({ reset() { return this; }, addSteps: to => { npc.walkingTo = to; }, addCheckpoint: to => { location = to; return this; } }),
        exactMove: (to, options) => { npc.exact = options; location = to; },
        setFollowing: target => { npc.following = target; }, setMobileInteraction: noop, setNpcTransformationId: noop,
        setPet: noop, setOwner: noop, getOwner: () => definition.owner,
        setCombatXpMultiplier: value => { npc.multiplier = value; },
        getCombat: () => ({ attack: player => { npc.target = player; } }),
        getHitpoints: () => npc.hitpoints ?? 100, setHitpoints: value => { npc.hitpoints = value; return npc; },
        getMaxHitpoints: () => npc.maxHitpoints ?? 100,
      }; npcs.push(npc); return npc;
    }, removeNpc: npc => { npc.removed = true; removed.push(npc); },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find(x => typeof x === 'function'))) });
  require(`../plugins/quests/quests/${name}.Quest`)(api);
  PluginManager.emitNpcDialogueCondition = event => {
    for (const fn of hooks.onNpcDialogueCondition ?? []) { const answer = fn(event); if (answer !== null && answer !== undefined) return answer; }
    return null;
  };
  const h = { api, hooks, events, tasks, areas, npcs, removed, objects, ground, clicks, buttons, namedNpcs, namedObjects, itemActions, quest: runtime.getRegisteredQuests().at(-1),
    emit: (name, event) => (events[name] ?? []).forEach(fn => fn(event)),
    line(p, npcId, text) { const event = { player: p, npcId, text }; h.emit('npc-dialogue:line', event); return event; },
    action(p, npcId, stepId) { const event = { player: p, npcId, stepId }; h.emit('npc-dialogue:action', event); return event; },
    talk(p, npcId) { const choice = (hooks.onNpcDialogueVariant ?? []).map(fn => fn({ player: p, npcId })).find(Boolean); assert.ok(choice, `no variant for ${npcId}`); runtime.startTranscript(api, p, npcId, typeof choice === 'string' ? h.quest.name : choice.page, typeof choice === 'string' ? choice : choice.variant); },
    tick(count) { while (count-- > 0) [...tasks].forEach(task => task.tick()); },
    choose(p, text) { const prompt = p.prompt; assert.ok(prompt, `no menu for ${text}`); const index = prompt.options.findIndex(label => label === text); if (index < 0) assert.fail(`missing ${text} in ${JSON.stringify(prompt)}`); p.prompt = null; prompt.pairs[index * 2 + 1](); },
    continueUntil(p, predicate, limit = 120) { while (!predicate()) { assert.ok(limit-- > 0, `dialogue stalled at ${p.text}`); assert.ok(p.manager.getCurrent(), `dialogue ended at ${p.text}`); p.manager.advance(); } },
    continueToMenu(p, limit = 120) { h.continueUntil(p, () => Boolean(p.prompt), limit); },
    logout(p) { for (const fn of hooks.onPlayerLogout ?? []) fn({ player: p }); },
    login(p) { for (const fn of hooks.onPlayerLogin ?? []) fn({ player: p }); },
    /** Continues every line a player could click and lets timed beats (held entries, scenes) tick. */
    drive(p, until, limit = 400) {
      while (!until()) {
        assert.ok(limit-- > 0, `scene stalled at ${p.text}`);
        if (p.prompt) assert.fail(`unanswered menu: ${JSON.stringify(p.prompt)}`);
        const current = p.manager.getCurrent();
        if (current && !(current instanceof ActionDialogue && current.isSelfAdvancing())) p.manager.advance();
        else h.tick(1);
      }
    },
    death(p) { for (const fn of hooks.onPlayerDeath ?? []) fn({ player: p }); },
  }; return h;
}
function player() {
  const attrs = new Map(), items = new Map(), configs = new Map(), varbits = new Map(), log = [], xp = [];
  let location = new core.Location(3210, 3220, 0), area = null;
  const inv = { refreshItems: noop, getAmount: id => items.get(id) ?? 0, isFull: () => Boolean(p.full), getFreeSlots: () => p.full ? 0 : 28, contains: id => (items.get(id) ?? 0) > 0,
    adds(id, amount) { items.set(id, (items.get(id) ?? 0) + amount); },
    deleteNumber(id, amount) { assert.ok((items.get(id) ?? 0) >= amount, `missing item ${id}`); items.set(id, items.get(id) - amount); },
  };
  const packet = new Proxy({
    sendConfig(id, value) { configs.set(id, value); return packet; }, sendVarbit(id, value) { varbits.set(id, value); return packet; },
    getVarbit(id) { return varbits.get(id) ?? 0; }, getVarp(id) { return configs.get(id) ?? 0; },
    isSubInterfaceOpen: () => false, getChatboxGroupId: () => -1, closeInterface: id => { log.push(['closeInterface', id]); return packet; },
    sendString(text, uid) { if ([6, 3, 2].some(child => [217, 231, 229, 193].some(group => uid === (group << 16 | child)))) p.text = text; log.push(['text', uid, text]); return packet; },
    sendInterfaceRemoval() { p.manager.reset(); p.prompt = null; return packet; },
  }, { get: (t, key) => t[key] ?? ((...args) => { log.push([key, ...args]); return packet; }) });
  const p = { setEnteredAmountAction: action => { p.amountAction = action; }, attrs, items, configs, varbits, log, xp, messages: [], animations: [], prompt: null, text: '', index: nextIndex++,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value), getInventory: () => inv,
    getBanks: () => [{ getAmount: id => p.bank?.get(id) ?? 0 }], getSpellbook: () => ({ getInterfaceId: () => 218 }),
    getEquipment: () => ({ refreshItems: noop, get: () => p.amulet ? { getId: () => p.amulet } : null, getItems: () => p.amulet ? [{ getId: () => p.amulet }] : [] }),
    getSession: () => ({ sendClientPacket: frame => { log.push(['frame', Buffer.from(frame)]); return true; } }), getPacketSender: () => packet, getDialogueManager: () => p.manager, getUpdateFlag: () => ({ flag: noop }),
    getSkillManager: () => ({ addExperiences: (skill, amount) => xp.push([skill.getIndex(), amount]), getCombatLevel: () => p.combat ?? 3, getCurrentLevel: () => p.magic ?? 99, getMaxLevel: () => p.level ?? 99 }),
    getPrayerActive: () => new Array(30).fill(false), getQuickPrayers: () => ({ checkActive: noop }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement(value) { p.blocked = value; return this; }, addSteps(to) { location = to; return this; }, addCheckpoint(to) { location = to; return this; }, isBlockMovement: () => Boolean(p.blocked) }),
    setUntargetable: value => { p.untargetable = value; }, setForceMovement: movement => { p.forceMovement = movement; }, getLocation: () => location, moveTo: to => { location = to; },
    getArea: () => area, getPrivateArea: () => area, setArea: value => { area = value; }, getIndex: () => p.index,
    isPlayer: () => true, isNpc: () => false, getAsPlayer: () => p, isRegistered: () => true,
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: damage => { p.damage = damage; } }) }),
    getUsername: () => 'Parity', getDisplayName: () => 'Parity', getAppearance: () => ({ isMale: () => true }), setPositionToFace: noop, forceChat: noop,
    performAnimation: a => p.animations.push(a.getId()), sendMessage: text => p.messages.push(text),
  }; p.manager = new DialogueManager(p); return p;
}
function completeQuestEvent(h, key) {
  (h.events['quest:is-complete'] ??= []).push(event => { if (event.key === key) event.complete = true; });
}
const search = (h, p, objectId) => {
  const handler = h.namedObjects.get('Eggs').Search;
  const event = { player: p, objectId, handled: false };
  handler(event);
  return event;
};
const MEN_ATTRIBUTES = ['acatzin', 'nezketi', 'kauayotl'].map(key => `scrambled:man-${key}`);
const eggVarbits = p => [16766, 16769, 16770].map(id => p.varbits.get(id));
const spoke = (p, words) => p.log.some(row => row[0] === 'text' && String(row[2]).replace(/<br>/g, ' ').includes(words));

test('Scrambled starts only with requirements and plays the egg-fall cutscene from its transcript', () => {
  const h = harness('Scrambled'), p = player();
  h.talk(p, N.ALAN_2); h.continueToMenu(p); h.choose(p, 'Yes.');
  assert.equal(h.quest.getStage(p), 0);
  assert.ok(p.messages.some(text => text.includes('Children of the Sun')));
  completeQuestEvent(h, 'children_of_the_sun');
  const q = player(); h.talk(q, N.ALAN_2); h.continueToMenu(q); h.choose(q, 'Yes.');
  assert.equal(h.quest.getStage(q), 2);
  assert.ok(q.messages.some(text => text.includes("You've started a new quest")));
  assert.equal(h.quest.completionJingleId, 154);
  assert.equal(h.quest.completionMessageColor, undefined, 'the completion link follows the chatbox background (QuestRuntime.questLink)');
  assert.equal(h.quest.scrollItemId, 30972);
  h.continueToMenu(q); h.choose(q, 'Of course!');
  assert.equal(h.quest.getStage(q), 4);

  h.drive(q, () => h.npcs.some(npc => npc.id === 14476 && !npc.removed));
  const egg = h.npcs.find(npc => npc.id === 14487 && !npc.removed);
  assert.ok(egg, 'the cutscene has its own egg');
  assert.equal(q.blocked, true);
  h.drive(q, () => egg.animations.includes(12308));
  assert.equal(h.quest.getStage(q), 4, 'the stage waits for the last word');
  assert.ok(spoke(q, 'Right, time for me to get going.'));
  h.drive(q, () => h.quest.getStage(q) === 6);
  assert.equal(q.varbits.get(16994), 0, 'the egg is off the wall');
  h.drive(q, () => !q.blocked);
  assert.ok(egg.removed);
  assert.ok(q.log.some(row => row[0] === 'sendCameraReset'));

  h.namedNpcs.get('Humphrey Dumphrey').Inspect({ player: q, npcId: N.HUMPHREY_DUMPHREY_2, handled: false });
  h.drive(q, () => !q.manager.getCurrent());
  assert.equal(h.quest.getStage(q), 8);
});

test('Scrambled citizen and King lines point the way and rally the men', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 8);
  h.line(p, N.FARMER_34, "King? Okay, I'll try and find her. Thanks!");
  assert.equal(h.quest.getStage(p), 10);
  h.line(p, N.KING, "They'll be up to the task, but you'll need to rally them up.");
  assert.equal(h.quest.getStage(p), 12);
  h.line(p, N.KING, 'Nezketi should be in the temple just south of here, Kauayotl will most likely be just outside.');
  assert.equal(h.quest.getStage(p), 14);
  assert.equal(h.npcs.length, 0, 'the men are world spawns the cache varbits show, not plugin spawns');
  h.line(p, N.NEZKETI, "I think I can, but I'm going to need to be on top of my game. In other words, I'm going to need some tea.");
  assert.equal(p.varbits.get(16759), 1);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.NEZKETI, option: 'I can get you some tea.' });
  assert.equal(p.varbits.get(16759), 2);
  const silence = { player: p, npcId: N.ALAN_2, text: '...', step: { speaker: 'Egg' } };
  h.emit('npc-dialogue:line', silence);
  assert.equal(silence.speakerId, N.HUMPHREY_DUMPHREY, "the egg's silence carries its own chathead");
});

test('Scrambled hand-overs send each man to the temple behind a blink', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 14);
  const handOver = (npcId, stepId, itemId) => {
    if (itemId) p.items.set(itemId, 1);
    const event = { player: p, npcId, stepId, kind: 'message', handled: false };
    h.emit('npc-dialogue:action', event);
    assert.equal(event.handled, true);
    assert.ok(event.box.holdTicks > 0);
    const key = { [N.ACATZIN]: 'acatzin', [N.NEZKETI]: 'nezketi', [N.KAUAYOTL]: 'kauayotl' }[npcId];
    assert.equal(p.attrs.get(`scrambled:man-${key}`), 7, 'saved with the item, before the blink ends');
    assert.notEqual(p.varbits.get({ acatzin: 16765, nezketi: 16759, kauayotl: 16764 }[key]), 7, 'shown when the screen is back');
    h.tick(event.box.holdTicks);
    if (itemId) assert.equal(p.items.get(itemId), 0);
  };
  handOver(N.ACATZIN, 'vP_T1a', I.ACATZINS_AXE_2);
  handOver(N.NEZKETI, 'mLipel', I.CUP_OF_TEA_22);
  assert.equal(h.quest.getStage(p), 14);
  handOver(N.KAUAYOTL, 'i-UzgE');
  assert.equal(h.quest.getStage(p), 16);
  assert.deepEqual([p.varbits.get(16759), p.varbits.get(16764), p.varbits.get(16765)], [7, 7, 7]);
  h.line(p, N.KAUAYOTL, "Right then. I'll be back once I have some eggs.");
  assert.equal(h.quest.getStage(p), 18);
  assert.deepEqual(eggVarbits(p), [1, 1, 1]);
});

test('Scrambled hand-overs survive a logout or a death inside the blink', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 14);
  p.attrs.set('scrambled:version', 2);
  p.attrs.set('scrambled:man-acatzin', 4);
  p.items.set(I.ACATZINS_AXE_2, 1);
  h.emit('npc-dialogue:action', { player: p, npcId: N.ACATZIN, stepId: 'vP_T1a', kind: 'message', handled: false });
  h.tick(1); h.logout(p); h.tick(10); h.login(p);
  assert.equal(p.items.get(I.ACATZINS_AXE_2), 0);
  assert.equal(p.attrs.get('scrambled:man-acatzin'), 7, 'the axe is not lost with Acatzin left in the village');
  assert.equal(p.varbits.get(16765), 7);

  p.attrs.set('scrambled:man-nezketi', 2);
  p.items.set(I.CUP_OF_TEA_22, 1);
  h.emit('npc-dialogue:action', { player: p, npcId: N.NEZKETI, stepId: 'mLipel', kind: 'message', handled: false });
  p.attrs.set('scrambled:man-kauayotl', 7);
  h.tick(2); h.death(p); h.tick(10);
  assert.equal(p.items.get(I.CUP_OF_TEA_22), 0);
  assert.equal(p.attrs.get('scrambled:man-nezketi'), 7);
  assert.equal(p.varbits.get(16759), 7, 'a death shows what was saved without a relog');
  assert.equal(h.quest.getStage(p), 16, 'the stage follows the men once all three are gone');

  h.quest.setStage(p, 18);
  p.items.set(I.LARGE_EGG, 1);
  h.emit('npc-dialogue:action', { player: p, npcId: N.ACATZIN, stepId: '0pMMZD', kind: 'message', handled: false });
  h.tick(1); h.logout(p); h.tick(10); h.login(p);
  assert.equal(p.items.get(I.LARGE_EGG), 0);
  assert.equal(p.varbits.get(16770), 4, 'a set-up egg stays set up');
  assert.equal(h.quest.getStage(p), 19);

  // An egg dropped inside the blink is not set up a second time out of thin air.
  p.items.set(I.JAGUAR_EGG, 1);
  const event = { player: p, npcId: N.NEZKETI, stepId: 'NXRXMq', kind: 'message', handled: false };
  h.emit('npc-dialogue:action', event);
  assert.equal(p.items.get(I.JAGUAR_EGG), 0);
  p.items.set(I.JAGUAR_EGG, 1);
  const again = { player: p, npcId: N.NEZKETI, stepId: 'NXRXMq', kind: 'message', handled: false };
  h.emit('npc-dialogue:action', again);
  assert.equal(p.items.get(I.JAGUAR_EGG), 1, 'an egg already set up takes nothing more');
});

test('Scrambled first egg set up is stage 19, the third plays the judging, then the jigsaw opens', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 18);
  for (const key of MEN_ATTRIBUTES) p.attrs.set(key, 7);
  for (const key of ['chicken', 'jaguar', 'dragon']) p.attrs.set(`scrambled:egg-${key}`, 3);
  for (const item of [I.LARGE_EGG, I.JAGUAR_EGG, I.DRAGON_EGG]) p.items.set(item, 1);
  h.talk(p, N.ACATZIN);
  h.drive(p, () => h.quest.getStage(p) === 19);
  h.drive(p, () => !p.manager.getCurrent());
  h.talk(p, N.NEZKETI);
  h.drive(p, () => p.items.get(I.JAGUAR_EGG) === 0);
  h.drive(p, () => !p.manager.getCurrent());
  assert.equal(h.quest.getStage(p), 19);
  h.talk(p, N.KAUAYOTL);
  h.drive(p, () => h.quest.getStage(p) === 20);

  h.drive(p, () => h.npcs.some(npc => npc.id === 14494 && !npc.removed));
  const eggs = [14490, 14492, 14494].map(id => h.npcs.find(npc => npc.id === id && !npc.removed));
  assert.ok(eggs.every(Boolean), 'the three set-up eggs stand in the cutscene');
  h.drive(p, () => h.quest.getStage(p) === 22);
  assert.ok(eggs.every(egg => egg.animations.length === 1), 'all three fall');
  assert.deepEqual(eggVarbits(p), [5, 5, 5]);
  assert.ok(spoke(p, 'First up, the chicken egg.'));
  h.drive(p, () => h.quest.getStage(p) === 24);
  assert.ok(eggs.every(egg => egg.removed), 'the judging copy is gone');
  h.drive(p, () => p.configs.get(4756) === 5397);

  assert.ok(p.log.some(row => row[0] === 'sendInterfaceFlagsRange' && row[1] === ((922 << 16) | 7) && row[4] === (1 << 23)));
  const trigger = h.hooks.onInterfaceActionClick[0];
  const event = piece => ({ player: p, groupId: 922, childId: 7, slot: piece, scriptTrigger: true, handled: false });
  trigger({ ...event(3), scriptTrigger: false });
  trigger(event(99));
  assert.equal(p.attrs.get('scrambled:jigsaw'), undefined);
  for (let piece = 0; piece < 26; piece++) trigger(event(piece));
  trigger(event(0));
  assert.equal(p.attrs.get('scrambled:jigsaw'), (1 << 26) - 1);
  assert.equal(p.configs.get(4749), (1 << 26) - 1);
  assert.equal(h.quest.getStage(p), 26);
  assert.equal(p.log.filter(row => row[0] === 'closeInterface' && row[1] === 922).length, 1);
  assert.equal(p.log.filter(row => row[0] === 'sendInterfaceScript' && row[1] === 7970).length, 26);

  h.drive(p, () => h.quest.getStage(p) === 30, 800);
  assert.ok(spoke(p, 'You know, friend,'));
  assert.ok(p.messages.some(text => text.includes("Alan's bones")));
  assert.ok(p.messages.some(text => text.includes('completed a quest')));
  assert.equal(h.ground.length, 1, "Alan's bones lie at the foot of the steps");
  assert.deepEqual([h.ground[0][2].getX(), h.ground[0][2].getY()], [1247, 3156]);
  assert.deepEqual(p.xp, [[core.Skill.CONSTRUCTION.getIndex(), 5000], [core.Skill.COOKING.getIndex(), 5000], [core.Skill.SMITHING.getIndex(), 5000]]);
  assert.equal(p.varbits.get(16994), 1, 'an egg is back on the wall');
  assert.deepEqual(eggVarbits(p), [0, 0, 0]);
  assert.equal(p.blocked, false);
});

test('Scrambled logout during the egg-fall fade cancels the pending scene and teleport', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 4);
  p.attrs.set('scrambled:version', 2);
  const event = { player: p, npcId: N.ALAN_2, stepId: 'KvvDVx', handled: false };
  h.emit('npc-dialogue:action', event);
  event.wait(() => assert.fail('nothing resumes after a logout'));
  assert.equal(p.blocked, true, 'fade takes movement');
  h.logout(p);
  h.tick(10);
  assert.equal(h.npcs.length, 0, 'no egg-fall actors spawn after logout');
  assert.equal(p.blocked, false, 'logout restores movement');
  h.login(p);
  assert.equal(h.quest.getStage(p), 6, 'the relog resumes after the fall');
});

test('Scrambled egg piles wake a guardian that points itself out, and give the egg after the kill', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 18);
  p.attrs.set('scrambled:egg-chicken', 1);
  search(h, p, 56926);
  assert.equal(p.varbits.get(16770), 2);
  assert.ok(p.messages.includes("A nearby chicken doesn't take kindly to you trying to take one of its eggs."));
  const chicken = h.npcs.find(npc => npc.id === N.LARGE_CHICKEN && !npc.removed);
  assert.deepEqual([chicken.x, chicken.y], [1240, 3138]);
  assert.equal(chicken.target, p);
  assert.ok(p.log.some(row => row[0] === 'sendEntityHint'));
  h.hooks.onNpcDeath[0]({ npcId: N.LARGE_CHICKEN, npc: chicken, killer: p });
  assert.equal(p.varbits.get(16770), 3);
  p.full = true;
  search(h, p, 56926); h.tick(1);
  assert.equal(p.items.get(I.LARGE_EGG), undefined);
  p.full = false;
  search(h, p, 56926); h.tick(1);
  assert.equal(p.items.get(I.LARGE_EGG), 1);
  search(h, p, 56926); h.tick(1);
  assert.equal(p.items.get(I.LARGE_EGG), 1, 'one egg is enough');

  p.attrs.set('scrambled:egg-jaguar', 1);
  search(h, p, 56932);
  assert.ok(p.messages.includes("A nearby jaguar doesn't take kindly to you trying to take one of its eggs."), "the Wiki's jaguar wording");
  h.logout(p); h.login(p);
  assert.equal(p.varbits.get(16766), 1, 'a guardian left out goes back to its eggs');
});

test('Scrambled old completed stage-8 saves migrate without granting rewards again', () => {
  const h = harness('Scrambled'), p = player();
  p.attrs.set('quest.scrambled.stage', 8);
  p.attrs.set('quest.points', 5);
  h.login(p);
  assert.equal(h.quest.getStage(p), 30);
  assert.equal(p.attrs.get('quest.points'), 5);
  assert.deepEqual(p.xp, []);
});

test('Red Reef accepts the captured start, advances 4/6/8 through Finn, Katt and Floopa, and arrives at Red Rock', () => {
  const h = harness('RedReef'), p = player();
  p.varbits.set(4608, 1); // transparent (inferred from the capture's 0ab0ff link, per the 081190/0ab0ff correlation: no 4608 print seen for this capture): the link is 0ab0ff on that background
  completeQuestEvent(h, 'troubled_tortugans');
  h.talk(p, N.ELDER_RALEY); h.continueToMenu(p); h.choose(p, 'Yes.');
  assert.equal(h.quest.getStage(p), 2);
  assert.ok(p.messages.includes("You've started a new quest: <col=0ab0ff>The Red Reef</col>"),
    'the captured start message is sent once');
  assert.equal(h.quest.completionJingleId, 154);
  assert.equal(h.quest.completionMessageColor, undefined, 'the completion link follows the chatbox background (QuestRuntime.questLink)');
  assert.equal(h.quest.scrollItemId, 31405);
  const finn = N.FINN_2;
  h.talk(p, finn);
  assert.equal(h.quest.getStage(p), 4);
  h.quest.setStage(p, 4);
  h.talk(p, N.ELDER_KATT);
  assert.equal(h.quest.getStage(p), 8);
  h.line(p, N.FLOOPA_4, 'Good luck, friend, and... thank you.');
  assert.equal(h.quest.getStage(p), 10);
  h.hooks.onZoneEnter[0]({ player: p });
  assert.equal(h.quest.getStage(p), 12);
});

test('Red Reef receptionist, displays and Paxton follow 14/16/18 and the pirate stages do not skip', () => {
  const h = harness('RedReef'), p = player();
  h.quest.setStage(p, 10); h.hooks.onZoneEnter[0]({ player: p }); assert.equal(h.quest.getStage(p), 12);
  h.talk(p, N.RECEPTIONIST); assert.equal(h.quest.getStage(p), 14);
  h.hooks.onObjectInteraction[0]({ player: p, objectId: O.DISPLAY, handled: false });
  const openScript = p.log.find(row => row[0] === 'sendInterfaceScript' && row[1] === 2524);
  assert.deepEqual(openScript, ['sendInterfaceScript', 2524, [-1, -1]]);
  assert.ok(p.log.some(row => row[0] === 'sendInterface' && row[1] === 400));
  const render = p.log.find(row => row[0] === 'sendInterfaceScript' && row[1] === 8565);
  assert.equal(render?.[2][0], 'The Brentwood Trading Company');
  assert.equal(render?.[2][1], 58824);
  assert.ok(render?.[2][2].startsWith('In the year 144 of the Fifth Age'));
  assert.deepEqual(render?.[2].slice(3), [-5, 150, 57, 1938, 0, 320, 0]);
  for (const id of [O.DISPLAY_2, O.DISPLAY_3, O.DISPLAY_4]) {
    h.hooks.onObjectInteraction[0]({ player: p, objectId: id, handled: false });
  }
  assert.equal(h.quest.getStage(p), 16);
  const renders = p.log.filter(row => row[0] === 'sendInterfaceScript' && row[1] === 8565).map(row => row[2]);
  assert.deepEqual(renders.map(args => [args[0], args[1], args[4]]), [
    ['The Brentwood Trading Company', 58824, 150],
    ['Brentwood Diving Bell', 58825, 140],
    ['Red Coral', 58826, 150],
    ['The Red Reef', 58827, 130],
  ]);
  assert.equal(renders.length, 4);
  h.talk(p, N.THEODORE_PAXTON); assert.equal(h.quest.getStage(p), 18);
  h.quest.setStage(p, 18);
  h.hooks.onZoneEnter[1]({ player: p });
  assert.equal(h.quest.getStage(p), 18);
  const pirates = StaticShips.all().filter(ship => ship.boat.ownerPlayerId === p.getIndex() && ship.id.startsWith('red_reef_pirate'));
  assert.deepEqual(pirates.map(ship => ship.id).sort(), ['red_reef_pirate_1', 'red_reef_pirate_2']);
  assert.ok(pirates.every(ship => ship.boat.ownerOnly));
  const foreign = { id: 'red_reef_pirate_1', boat: { ownerPlayerId: p.getIndex() + 1 } };
  h.emit('sailing:ship-sunk', { player: p, ship: foreign });
  assert.equal(p.varbits.get(13219) ?? 0, 0);
  h.emit('sailing:ship-sunk', { player: p, ship: pirates[0] });
  assert.equal(p.varbits.get(13219), 1);
  assert.equal(h.quest.getStage(p), 18);
  h.emit('sailing:ship-sunk', { player: p, ship: pirates[0] });
  assert.equal(p.varbits.get(13219), 1);
  h.emit('sailing:ship-sunk', { player: p, ship: pirates[1] });
  assert.equal(p.varbits.get(13219), 2);
  assert.equal(h.quest.getStage(p), 20);
  h.hooks.onZoneEnter[1]({ player: p });
  assert.equal(h.quest.getStage(p), 22);
  assert.ok(h.npcs.filter(npc => npc.id >= N.PIRATE_53 && npc.id <= N.PIRATE_56 && !npc.removed).length === 6);
  for (const npc of h.npcs.filter(npc => npc.id >= N.PIRATE_53 && npc.id <= N.PIRATE_56 && !npc.removed)) {
    h.hooks.onNpcDeath[0]({ npc, killer: p });
  }
  assert.equal(h.quest.getStage(p), 24);
  const bethel = h.npcs.find(npc => npc.id === N.BLACK_EYE_BETHEL && !npc.removed);
  assert.ok(bethel);
  assert.deepEqual([bethel.x, bethel.y, bethel.z], [2865, 2324, 2], 'captured Bethel add tile');
  if (RegionManager.regions.size === 0) RegionManager.init();
  assert.equal(RegionManager.getClipping(2865, 2324, 2, null) & 0x200000, 0,
    'captured Bethel tile is walkable (old 2862,2323 was blocked)');
  assert.equal(RegionManager.getClipping(2865, 2325, 2, null) & 0x200000, 0,
    'a cardinal melee neighbour of Bethel is walkable');
  h.hooks.onNpcDeath[0]({ npc: bethel, killer: p });
  assert.equal(h.quest.getStage(p), 26);
});

test('Red Reef diving route reaches 42 through lobster, dredger messages and the finale, rewarding once', () => {
  const h = harness('RedReef'), p = player();
  h.quest.setStage(p, 26);
  h.talk(p, N.THEODORE_PAXTON);
  assert.equal(h.quest.getStage(p), 28);
  h.talk(p, N.SPENCER_BRENTWOOD);
  assert.equal(h.quest.getStage(p), 30);
  while (p.manager.getCurrent()) p.manager.advance();
  p.items.set(I.MEDALLION_OF_THE_DEEP, 1); p.amulet = I.MEDALLION_OF_THE_DEEP;
  h.talk(p, N.SPENCER_BRENTWOOD);
  h.continueToMenu(p);
  h.choose(p, "Let's go.");
  assert.equal(h.quest.getStage(p), 32);
  assert.equal(p.varbits.get(19526), 1, 'the dive publishes player_diving');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2837, 8922],
    'the dive lands on the captured player tile');
  assert.equal(h.npcs.some(npc => [15018, 15020].includes(npc.id) && !npc.removed), false,
    'the stage-30 diving Spencer is not a stage-32 talk fallback');

  // The repair object is the raw placed parent 58497; its current definition is 58500.
  if (RegionManager.regions.size === 0) RegionManager.init();
  const dredger = core.MapObjects.get(58497, new core.Location(2844, 8942, 1), null);
  assert.ok(dredger, 'the raw placed dredger exists');
  const dredgerDefinition = core.ObjectDefinition.forPlayer(dredger.getId(), p);
  assert.equal(dredgerDefinition?.id, 58500, 'the placed parent resolves to the repair child');
  // The stage-32 object click, not a Spencer talk, is the canonical first repair.
  h.hooks.onObjectInteraction[0]({ player: p, object: dredger, objectId: dredger.getId(),
    definition: dredgerDefinition, location: { x: 2844, y: 8942, z: 1 }, handled: false });
  const lobster = h.npcs.find(npc => npc.id === N.GIANT_LOBSTER_4 && !npc.removed);
  assert.ok(lobster, 'the stage-32 repair click spawns the giant lobster');
  assert.deepEqual([lobster.x, lobster.y, lobster.z], [2847, 8938, 1], 'captured lobster add tile');
  assert.equal(RegionManager.getClipping(2847, 8938, 1, null) & 0x200000, 0,
    'captured lobster tile is reachable (old 2841,8946 was blocked)');
  h.action(p, 15020, 'XpLPqf');
  assert.equal(h.npcs.filter(npc => npc.id === N.GIANT_LOBSTER_4 && !npc.removed).length, 1,
    'the deck XpLPqf message cannot spawn a second lobster');
  h.hooks.onNpcDeath[0]({ npc: lobster, killer: p });
  assert.equal(h.quest.getStage(p), 34);

  h.hooks.onObjectInteraction[0]({ player: p, object: dredger, objectId: dredger.getId(),
    definition: dredgerDefinition, location: { x: 2844, y: 8942, z: 1 }, handled: false });
  for (let i = 0; i < 20 && h.quest.getStage(p) === 34; i++) {
    if (p.manager.getCurrent()) p.manager.advance(); else break;
  }
  assert.equal(h.quest.getStage(p), 36, 'the second repair finishes through its real message transcript');
  h.action(p, 15020, 'NpiI3y');
  assert.equal(h.quest.getStage(p), 38);
  assert.equal(p.varbits.get(19526), 0, 'surfacing clears player_diving');
  h.line(p, N.SPENCER_BRENTWOOD, "Thank you. I'd best be on my way.");
  assert.equal(h.quest.getStage(p), 40);
  h.action(p, N.ELDER_RALEY, 'vNjARR');
  assert.equal(h.quest.getStage(p), 42);
  assert.deepEqual(p.xp, [[core.Skill.SAILING.getIndex(), 15000], [core.Skill.SMITHING.getIndex(), 5000]]);
  h.action(p, N.ELDER_RALEY, 'vNjARR');
  assert.deepEqual(p.xp, [[core.Skill.SAILING.getIndex(), 15000], [core.Skill.SMITHING.getIndex(), 5000]]);
});

test('Scrambled whetstone and cart repairs use the real locs, take their time and hand over the axes', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 14);
  p.attrs.set('scrambled:man-acatzin', 3);
  const whetstone = h.namedObjects.get('Broken whetstone').Repair;
  whetstone({ player: p, objectId: 56936 });
  assert.equal(p.attrs.get('scrambled:man-acatzin'), 3);
  assert.ok(p.messages.some(text => text.includes('need a hammer')));
  p.items.set(I.HAMMER, 1);
  whetstone({ player: p, objectId: 56936 });
  h.continueToMenu(p); h.choose(p, 'Yes.');
  assert.equal(p.attrs.get('scrambled:man-acatzin'), 3, 'the repair takes three ticks');
  h.tick(3);
  assert.equal(p.attrs.get('scrambled:man-acatzin'), 4);
  h.drive(p, () => !p.manager.getCurrent());

  h.talk(p, N.BLACKSMITH_4);
  h.drive(p, () => p.items.get(I.ACATZINS_AXE) === 1);
  h.drive(p, () => !p.manager.getCurrent());
  for (const handler of h.hooks.onItemOnObject) handler({ player: p, itemId: I.ACATZINS_AXE, objectId: 56936 });
  h.choose(p, 'Yes.');
  h.tick(1);
  assert.equal(p.items.get(I.ACATZINS_AXE), 0);
  assert.equal(p.items.get(I.ACATZINS_AXE_2), 1);
  h.itemActions.get("Acatzin's axe").Wield({ player: p, itemId: I.ACATZINS_AXE_2 });
  assert.ok(p.manager.getCurrent(), 'wielding the repaired axe is refused with a box');
  p.manager.reset();

  p.attrs.set('scrambled:man-kauayotl', 2);
  const cart = h.namedObjects.get('Cart').Repair;
  cart({ player: p, objectId: 56941, handled: false });
  h.drive(p, () => !p.manager.getCurrent() || p.prompt);
  assert.equal(p.attrs.get('scrambled:man-kauayotl'), 2);
  assert.ok(p.messages.some(text => text.includes('two planks')));
  p.prompt = null;
  p.items.set(I.PLANK, 2); p.items.set(I.IRON_NAILS, 4); p.items.set(I.STEEL_NAILS, 2); p.items.set(I.SAW, 1);
  cart({ player: p, objectId: 56941, handled: false });
  h.continueToMenu(p); h.choose(p, 'Yes.');
  assert.equal(p.items.get(I.PLANK), 0, 'the planks go with the saved repair, so dropping them later changes nothing');
  assert.equal(p.attrs.get('scrambled:man-kauayotl'), 3);
  assert.equal(p.items.get(I.IRON_NAILS) + p.items.get(I.STEEL_NAILS), 0, 'nails of any kind go with the planks');
  h.tick(4);
  assert.notEqual(p.varbits.get(16764), 3, 'the cart mends when the hammering is done');
  h.tick(4);
  assert.equal(p.varbits.get(16764), 3);
});

test('Scrambled cart: a logout or death mid-hammer keeps neither the nails nor loses the repair', () => {
  for (const leave of ['logout', 'death']) {
    const h = harness('Scrambled'), p = player();
    h.quest.setStage(p, 14);
    p.attrs.set('scrambled:version', 2);
    p.attrs.set('scrambled:man-kauayotl', 2);
    p.items.set(I.PLANK, 2); p.items.set(I.IRON_NAILS, 6); p.items.set(I.SAW, 1); p.items.set(I.HAMMER, 1);
    h.namedObjects.get('Cart').Repair({ player: p, objectId: 56941, handled: false });
    h.continueToMenu(p); h.choose(p, 'Yes.');
    h.tick(2);
    if (leave === 'logout') { h.logout(p); h.tick(20); h.login(p); } else { h.death(p); h.tick(20); }
    assert.equal(p.items.get(I.IRON_NAILS), 0, leave);
    assert.equal(p.items.get(I.PLANK), 0, leave);
    assert.equal(p.attrs.get('scrambled:man-kauayotl'), 3, leave);
    assert.equal(p.varbits.get(16764), 3, leave);
  }
});

test('Red Reef Bethel sweeps after a wind-up, switches scimitars and disables protection prayers', () => {
  const h = harness('RedReef'), p = player();
  h.quest.setStage(p, 24);
  const bethel = h.npcs.find(npc => npc.id === N.BLACK_EYE_BETHEL && !npc.removed);
  assert.ok(bethel);
  bethel.hitpoints = 180; bethel.maxHitpoints = 180;
  p.moveTo(bethel.getLocation());
  const area = h.areas[0];
  for (let tick = 0; tick < 9; tick++) area.process(p);
  assert.ok(bethel.animations.includes(13131));
  assert.ok(bethel.said === "Dodge this!" || bethel.said === "It's slashin' time!" || bethel.said === "You're done!");
  h.tick(2);
  assert.ok(p.damage?.length === 2, 'sweep should queue two hits');
  bethel.hitpoints = 100;
  area.process(p);
  assert.equal(bethel.said, "Let's see if you can handle this!");
  assert.ok(bethel.animations.includes(1056));
  bethel.hitpoints = 50;
  area.process(p);
  assert.equal(bethel.said, 'I stole this one from a monkey!');
  bethel.hitpoints = 30;
  area.process(p);
  assert.ok(bethel.animations.includes(1872));
  assert.ok(p.messages.some(text => text.includes('protection prayers have been disabled')));
  bethel.hitpoints = 180;
  for (let tick = 0; tick < 9; tick++) area.process(p);
  p.moveTo(new core.Location(3000, 3000, 0));
  h.tick(2);
  assert.ok(p.messages.some(text => text.includes('dodge out of the way')));
});

test('Scrambled and Red Reef versioned migrations map old saves once and keep rewards single', () => {
  const scrambled = harness('Scrambled'), sp = player();
  sp.attrs.set('quest.scrambled.stage', 5);
  scrambled.login(sp);
  assert.equal(scrambled.quest.getStage(sp), 18);
  assert.equal(sp.attrs.get('scrambled:version'), 2);
  scrambled.login(sp);
  assert.equal(scrambled.quest.getStage(sp), 18);
  assert.deepEqual(sp.xp, []);

  const reef = harness('RedReef'), rp = player();
  rp.attrs.set('quest.the_red_reef.stage', 26);
  reef.hooks.onPlayerLogin[0]({ player: rp });
  assert.equal(reef.quest.getStage(rp), 28);
  assert.equal(rp.attrs.get('the-red-reef:version'), 2);
  reef.hooks.onPlayerLogin[0]({ player: rp });
  assert.equal(reef.quest.getStage(rp), 28);
  assert.deepEqual(rp.xp, []);
});

test('Scrambled resumes a partly solved jigsaw with its locks and does not reopen before stage 24', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 18);
  const fix = h.namedNpcs.get('Humphrey Dumphrey').Fix;
  fix({ player: p, npcId: N.HUMPHREY_DUMPHREY_3 });
  assert.equal(p.configs.get(4756), undefined);
  h.quest.setStage(p, 24);
  p.attrs.set('scrambled:jigsaw', 0b101);
  fix({ player: p, npcId: N.HUMPHREY_DUMPHREY_3 });
  assert.equal(p.configs.get(4756), 5397);
  assert.equal(p.configs.get(4749), 0b101);
  const locks = p.log.filter(row => row[0] === 'sendInterfaceScript' && row[1] === 7970);
  assert.equal(locks.length, 2);
  h.login(p);
  assert.equal(p.configs.get(4749), 0b101);
});

test('Red Reef spawns the owner-private Zenith with Spencer on deck, boards and returns cleanly', () => {
  const h = harness('RedReef'), p = player();
  try {
    h.quest.setStage(p, 28);
    const zenith = StaticShips.all().find(ship => ship.id === 'the_zenith' && ship.boat.ownerPlayerId === p.getIndex());
    assert.ok(zenith);
    assert.ok(zenith.boat.ownerOnly);
    const deck = StaticShips.deckLocation(zenith, 8, 13);
    const spencer = [...World.getNpcs()].filter(npc =>
      npc && npc.getId?.() === N.SPENCER_BRENTWOOD && npc.getLocation?.().equals?.(deck));
    assert.equal(spencer.length, 1);
    h.quest.setStage(p, 28);
    const again = [...World.getNpcs()].filter(npc =>
      npc && npc.getId?.() === N.SPENCER_BRENTWOOD && npc.getLocation?.().equals?.(deck));
    assert.equal(again.length, 1, 'deck Spencer must not duplicate');
    const before = p.getLocation().clone();
    assert.equal(StaticShips.board(p, zenith), null);
    assert.equal(p.getArea()?.boat, zenith.boat);
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [
      StaticShips.deckLocation(zenith, zenith.spec.boardingTile.x, zenith.spec.boardingTile.y).getX(),
      StaticShips.deckLocation(zenith, zenith.spec.boardingTile.x, zenith.spec.boardingTile.y).getY(),
    ]);
    assert.equal(StaticShips.leave(p), true);
    assert.equal(p.getArea()?.boat, undefined);
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [before.getX(), before.getY()]);
  } finally {
    for (const ship of StaticShips.all()) {
      if (ship.boat.ownerPlayerId === p.getIndex()) StaticShips.dispose(ship);
    }
  }
});

test('Red Reef removes private ships on logout and resummons only unsunk pirate ships on relog', () => {
  const h = harness('RedReef'), p = player();
  try {
    h.quest.setStage(p, 18);
    const first = StaticShips.all().find(ship => ship.id === 'red_reef_pirate_1' && ship.boat.ownerPlayerId === p.getIndex());
    assert.ok(first);
    h.emit('sailing:ship-sunk', { player: p, ship: first });
    assert.equal(p.varbits.get(13219), 1);
    h.hooks.onPlayerLogout[0]({ player: p });
    assert.ok(!StaticShips.all().some(ship => ship.boat.ownerPlayerId === p.getIndex()));
    h.quest.setStage(p, 18);
    const resumed = StaticShips.all().filter(ship => ship.boat.ownerPlayerId === p.getIndex());
    assert.deepEqual(resumed.map(ship => ship.id), ['red_reef_pirate_2']);
  } finally {
    for (const ship of StaticShips.all()) {
      if (ship.boat.ownerPlayerId === p.getIndex()) StaticShips.dispose(ship);
    }
  }
});

test("Scrambled stage 26 plays the ending when a King's man is spoken to, and completes once", () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 24);
  for (const key of ['acatzin', 'nezketi', 'kauayotl']) p.attrs.set(`scrambled:man-${key}`, 7);
  const talk = h.namedNpcs.get('Nezketi')['Talk-to'];
  const early = { player: p, npcId: N.NEZKETI, handled: false };
  talk(early);
  assert.equal(early.handled, false, 'stage 24 stays gated on the unsolved jigsaw');
  h.talk(p, N.NEZKETI);
  h.drive(p, () => p.configs.get(4756) === 5397);
  assert.equal(h.quest.getStage(p), 24, '"Let\'s fix this egg!" only opens the jigsaw');

  h.quest.setStage(p, 26);
  const event = { player: p, npcId: N.NEZKETI, handled: false };
  talk(event);
  assert.equal(event.handled, true);
  h.drive(p, () => h.quest.getStage(p) === 30, 800);
  const rewards = p.xp.slice();
  assert.deepEqual(rewards, [
    [core.Skill.CONSTRUCTION.getIndex(), 5000],
    [core.Skill.COOKING.getIndex(), 5000],
    [core.Skill.SMITHING.getIndex(), 5000],
  ]);
  h.talk(p, N.NEZKETI);
  h.drive(p, () => !p.manager.getCurrent());
  assert.deepEqual(p.xp, rewards, 'post-quest dialogue must not grant rewards again');
});


test('Red Reef restores player_diving only for the actual seabed and clears it on the surface', () => {
  const h = harness('RedReef'), p = player(), other = player();
  const seabed = new core.Location(2837, 8922, 1);
  const surface = new core.Location(2851, 2326, 0);

  for (const stage of [32, 34, 36]) {
    h.quest.setStage(p, stage);
    p.moveTo(seabed);
    h.login(p);
    assert.equal(p.varbits.get(19526), 1, `stage ${stage} in the seabed restores player_diving`);
  }

  h.quest.setStage(p, 38);
  p.moveTo(surface);
  h.login(p);
  assert.equal(p.varbits.get(19526), 0, 'surface login clears player_diving');
  h.quest.setStage(p, 40);
  h.login(p);
  assert.equal(p.varbits.get(19526), 0, 'stage 40 login stays surfaced');

  // Completed quest must not clear another diving area's bit on login.
  p.varbits.set(19526, 1);
  h.quest.setStage(p, 42);
  h.login(p);
  assert.equal(p.varbits.get(19526), 1, 'stage 42 must not touch unrelated diving state');

  // Scoped to the actual player: another player's login cannot change this one.
  h.quest.setStage(other, 32);
  other.moveTo(seabed);
  h.login(other);
  assert.equal(other.varbits.get(19526), 1);
  assert.equal(p.varbits.get(19526), 1, 'no cross-player varbit writes');
});

test('Red Reef stage-40 Zenith Spencer disembark uses the normal StaticShips return', () => {
  const h = harness('RedReef'), p = player();
  try {
    h.quest.setStage(p, 40);
    const zenith = StaticShips.all().find(ship =>
      ship.id === 'the_zenith' && ship.boat.ownerPlayerId === p.getIndex());
    assert.ok(zenith, 'stage 40 keeps the real Zenith');
    const deckSpencer = () => [...World.getNpcs()].some(npc =>
      npc?.getId?.() === N.SPENCER_BRENTWOOD && !npc.removed);
    assert.ok(deckSpencer(), 'stage 40 keeps the real aboard Spencer until normal exit');
    p.items.set(I.MEDALLION_OF_THE_DEEP, 1);
    p.moveTo(new core.Location(2870, 2504, 0));
    const landing = p.getLocation().clone();
    assert.equal(StaticShips.board(p, zenith), null);
    assert.equal(p.getArea()?.boat, zenith.boat);
    h.talk(p, N.SPENCER_BRENTWOOD);
    h.continueToMenu(p);
    h.choose(p, "Actually, I'd like to disembark.");
    assert.notEqual(p.getArea()?.boat, zenith.boat, 'the normal choice leaves the Zenith');
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()],
      [landing.getX(), landing.getY()], 'returns to the canonical boarding landing');
    assert.equal(h.quest.getStage(p), 40, 'disembarking does not advance the quest');
    assert.ok(deckSpencer(), 'Spencer stays aboard for a later normal exit');
    assert.ok(StaticShips.all().some(ship => ship.id === 'the_zenith' &&
      ship.boat.ownerPlayerId === p.getIndex()), 'the Zenith is not disposed by disembarking');
    assert.deepEqual(p.xp, [], 'no rewards on disembark');
  } finally {
    for (const ship of StaticShips.all()) {
      if (ship.boat.ownerPlayerId === p.getIndex()) StaticShips.dispose(ship);
    }
  }
});


/** Plays Theodore through the real transcript runner, including NpcDialogues' null fallback. */
function theodoreTalk(h, p, stage) {
  h.quest.setStage(p, stage);
  const choice = (h.hooks.onNpcDialogueVariant ?? [])
    .map(fn => fn({ player: p, npcId: N.THEODORE_PAXTON })).find(Boolean);
  const record = transcripts['The Red Reef'];
  let variant = choice;
  if (!variant) {
    const steps = pickVariant(record);
    variant = Object.keys(record.variants).find(key => record.variants[key] === steps);
  }
  assert.ok(variant, 'Theodore must resolve a variant');
  p.manager.reset();
  assert.equal(runtime.startTranscript(h.api, p, N.THEODORE_PAXTON, 'The Red Reef', variant), true);
  const lines = [];
  for (let step = 0; step < 40; step++) {
    const current = p.manager.getCurrent();
    if (!current) break;
    if (current instanceof core.NpcDialogue) {
      lines.push({ speaker: core.NpcDefinition.forId(current.getNpcId())?.getName?.(), text: current.getText() });
    }
    p.manager.advance();
  }
  return { variant, lines };
}

test('Scrambled pet egg is taken from the wall, waits there again when dropped, and needs room', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 30);
  const talk = () => h.namedNpcs.get('Humphrey Dumphrey')['Talk-to']({ player: p, npcId: N.HUMPHREY_DUMPHREY, handled: false });
  p.full = true;
  talk(); h.continueToMenu(p); h.choose(p, 'Yes.');
  h.drive(p, () => !p.manager.getCurrent());
  assert.equal(p.items.get(I.EGG_4), undefined);
  assert.ok(p.messages.includes("You don't have enough room to take the egg."));
  p.full = false;
  talk(); h.continueToMenu(p); h.choose(p, 'Yes.');
  h.drive(p, () => !p.manager.getCurrent());
  assert.equal(p.items.get(I.EGG_4), 1);
  assert.equal(p.varbits.get(16994), 0, 'the wall is empty');
  const drop = { player: p, itemId: I.EGG_4, handled: false, dropToGround: true };
  h.hooks.onItemDropPolicy[0](drop);
  assert.deepEqual([drop.handled, drop.dropToGround, p.items.get(I.EGG_4)], [true, false, 0]);
  assert.equal(p.varbits.get(16994), 1, 'the dropped egg waits on its wall');

  p.attrs.set('quest.scrambled.bits', 4);
  p.bank = new Map([[I.EGG_4, 1]]);
  h.login(p);
  assert.equal(p.varbits.get(16994), 0, 'a banked egg stays taken');
  p.bank.clear();
  h.login(p);
  assert.equal(p.varbits.get(16994), 1, 'a lost egg comes back');
});

test('Scrambled relog after the ending but before the scroll completes once', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 28);
  h.login(p);
  assert.equal(h.quest.getStage(p), 30);
  assert.equal(h.ground.length, 1, "Alan's bones are laid again if the ending's arrival never happened");
  const rewards = p.xp.slice();
  assert.equal(rewards.length, 3);
  h.login(p);
  assert.deepEqual(p.xp, rewards);
});

test('Red Reef stage-30 Zenith disembark leaves the real static ship', () => {
  const h = harness('RedReef'), p = player();
  try {
    h.quest.setStage(p, 30);
    const zenith = StaticShips.all().find(ship =>
      ship.id === 'the_zenith' && ship.boat.ownerPlayerId === p.getIndex());
    assert.ok(zenith, 'stage 30 owns the real Zenith');
    p.items.set(I.MEDALLION_OF_THE_DEEP, 1);
    p.moveTo(new core.Location(2870, 2504, 0));
    const landing = p.getLocation().clone();
    assert.equal(StaticShips.board(p, zenith), null);
    assert.equal(p.getArea()?.boat, zenith.boat);
    h.talk(p, N.SPENCER_BRENTWOOD);
    h.continueToMenu(p);
    h.choose(p, "Actually, I'd like to disembark.");
    assert.notEqual(p.getArea()?.boat, zenith.boat, 'the choice leaves the Zenith at stage 30');
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()],
      [landing.getX(), landing.getY()], 'returns to the canonical boarding landing');
    assert.equal(h.quest.getStage(p), 30, 'disembarking does not advance the quest');
    assert.deepEqual(p.xp, [], 'no rewards on disembark');
  } finally {
    for (const ship of StaticShips.all()) {
      if (ship.boat.ownerPlayerId === p.getIndex()) StaticShips.dispose(ship);
    }
  }
});

test('Red Reef Theodore uses his exact NPC page before the meeting and after completion', () => {
  const h = harness('RedReef'), p = player();
  const pre = 'on-red-rock-talking-to-theodore-paxton-before-talking-to-the-receptionist';
  const before = theodoreTalk(h, p, 0);
  assert.equal(before.variant, pre, 'fresh stage 0 must not fall back to Elder Raley');
  assert.ok(before.lines.some(line => line.speaker === 'Theodore Paxton'
    && line.text.includes("don't seem to recall inviting you")), JSON.stringify(before.lines));
  assert.ok(!before.lines.some(line => /Raley/.test(line.speaker ?? '')), 'must not steal Elder Raley');

  for (const stage of [10, 12, 14]) {
    const active = theodoreTalk(h, p, stage);
    assert.equal(active.variant, pre, 'pre-meeting window at stage ' + stage);
    assert.ok(active.lines.some(line => line.speaker === 'Theodore Paxton'), 'Theodore speaks at stage ' + stage);
  }
  assert.equal(theodoreTalk(h, p, 16).variant, 'on-red-rock-talking-to-theodore-paxton');
  assert.equal(theodoreTalk(h, p, 18).variant, 'on-red-rock-talking-to-theodore-paxton-again');

  const xp = p.xp.slice();
  const done = theodoreTalk(h, p, 42);
  assert.equal(h.quest.getStage(p), 42, 'completed talk must not change stage');
  assert.deepEqual(done.lines.map(line => line.speaker), ['Theodore Paxton']);
  assert.deepEqual(p.xp, xp, 'completed talk must not reward');
});

for (const [background, transparent, colour] of [['opaque (a default player)', false, '081190'], ['transparent', true, '0ab0ff']]) {
  test(`Red Reef's start link is ${colour} on an ${background} chatbox`, () => {
    const h = harness('RedReef'), p = player();
    if (transparent) p.varbits.set(4608, 1);
    completeQuestEvent(h, 'troubled_tortugans');
    h.talk(p, N.ELDER_RALEY); h.continueToMenu(p); h.choose(p, 'Yes.');
    assert.equal(h.quest.getStage(p), 2);
    assert.ok(p.messages.includes(`You've started a new quest: <col=${colour}>The Red Reef</col>`), p.messages.join('|'));
  });

  test(`Scrambled!'s start link is ${colour} on an ${background} chatbox`, () => {
    const h = harness('Scrambled');
    completeQuestEvent(h, 'children_of_the_sun');
    const q = player();
    if (transparent) q.varbits.set(4608, 1);
    h.talk(q, N.ALAN_2); h.continueToMenu(q); h.choose(q, 'Yes.');
    assert.equal(h.quest.getStage(q), 2);
    assert.ok(q.messages.includes(`You've started a new quest: <col=${colour}>Scrambled!</col>`), q.messages.join('|'));
  });
}
