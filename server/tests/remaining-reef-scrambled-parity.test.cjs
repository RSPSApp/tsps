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
/** Ticks run by any harness, so fakes can say when something happened. */
let worldTick = 0;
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
    getItemOnGroundManager: () => ({ registerLocation: (...args) => ground.push(args), getGroundItem: () => null,
      ownedBy: (username) => ground.filter((args) => args[0].getUsername() === username).map((args) => ({ getItem: () => args[1] })) }),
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
      const npc = { ...definition, animations: [], graphics: [], trail: [], getId: () => definition.id, getIndex: () => npc.index,
        index: nextIndex++, setForceMovement: movement => { npc.forceMovement = movement; }, getLocation: () => location, moveTo: to => { location = to; },
        getArea: () => area, setArea: value => { area = value; }, isNpc: () => true, isPlayer: () => false, getAsNpc: () => npc,
        isRegistered: () => !npc.removed, setPositionToFace: noop, forceChat: text => { npc.said = text; },
        performAnimation: animation => { npc.animations.push(animation.getId()); npc.trail.push([worldTick, 'animation', animation.getId()]); }, performGraphic: graphic => npc.graphics.push(graphic.id),
        getMovementQueue: () => ({ reset() { return this; }, addSteps: to => { npc.walkingTo = to; }, addCheckpoint: to => { location = to; npc.trail.push([worldTick, 'walk', to]); return this; } }),
        exactMove: (to, options) => { npc.exact = options; location = to; },
        setFollowing: target => { npc.following = target; }, setMobileInteraction: noop, setNpcTransformationId: id => npc.trail.push([worldTick, 'type', id]),
        setFace: face => npc.trail.push([worldTick, 'face', face]),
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
    tick(count) { while (count-- > 0) { worldTick++; [...tasks].forEach(task => task.tick()); } },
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
    getBanks: () => [{ getAmount: id => p.bank?.get(id) ?? 0 }], getSpellbook: () => ({ getInterfaceId: () => 218 }), getWeapon: () => ({ getCategory: () => 0 }),
    getEquipment: () => ({ refreshItems: noop, getAmount: id => p.amulet === id ? 1 : 0, get: () => p.amulet ? { getId: () => p.amulet } : null, getItems: () => p.amulet ? [{ getId: () => p.amulet }] : [] }),
    getSession: () => ({ sendClientPacket: frame => { log.push(['frame', Buffer.from(frame)]); return true; } }), getPacketSender: () => packet, getDialogueManager: () => p.manager, getUpdateFlag: () => ({ flag: noop }),
    getSkillManager: () => ({ addExperiences: (skill, amount) => xp.push([skill.getIndex(), amount]), getCombatLevel: () => p.combat ?? 3, getCurrentLevel: () => p.magic ?? 99, getMaxLevel: () => p.level ?? 99 }),
    getPrayerActive: () => new Array(30).fill(false), getQuickPrayers: () => ({ checkActive: noop }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement(value) { p.blocked = value; log.push(['blocked', value, worldTick]); return this; }, addSteps(to) { location = to; return this; }, addCheckpoint(to) { location = to; log.push(['walk', to, worldTick]); return this; }, isBlockMovement: () => Boolean(p.blocked) }),
    setWalkOnly: (source, value) => log.push(['walkOnly', source, value, worldTick]),
    isRunningReturn: () => Boolean(p.running), setRunning: value => { p.running = value; return p; },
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
/** Each jigsaw piece's spot, as captures 3072 and 1106 lock it (script 7970's x, y). */
const JIGSAW_SPOTS = [
  [194, 121], [217, 27], [260, 22], [250, 41], [175, 58], [198, 60],
  [288, 71], [231, 71], [231, 99], [257, 113], [273, 115], [306, 119],
  [243, 149], [309, 160], [269, 177], [297, 217], [252, 213], [244, 255],
  [199, 248], [222, 199], [187, 210], [149, 179], [209, 160], [165, 141],
  [157, 103], [196, 105],
];
/** A script trigger's ints as the client packs them (zigzag varints): the jigsaw sends [piece, x, y, angle]. */
const triggerArgs = (...ints) => Buffer.from(ints.flatMap(value => {
  const bytes = [];
  let v = ((value << 1) ^ (value >> 31)) >>> 0;
  while (v > 0x7f) { bytes.push((v & 0x7f) | 0x80); v >>>= 7; }
  bytes.push(v);
  return bytes;
}));
const jigsawDrop = (p, piece, x, y, angle = 0) => ({
  player: p, groupId: 922, childId: 7, slot: piece, scriptTrigger: true, handled: false, argsData: triggerArgs(piece, x, y, angle),
});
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
  assert.equal(h.ground.length, 0, 'the hammer, saw and planks are world spawns too, not owner-only drops (#8550)');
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
  const event = piece => jigsawDrop(p, piece, ...JIGSAW_SPOTS[piece]);
  trigger({ ...event(3), scriptTrigger: false });
  trigger(jigsawDrop(p, 99, 0, 0));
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
  assert.ok(p.messages.includes("A nearby jaguar doesn't take kindly to you trying to take one of the eggs."), 'rsprox 3072 tick 1548 jaguar wording');
  assert.ok(!p.messages.includes("A nearby jaguar doesn't take kindly to you trying to take one of its eggs."));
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

/** Clicks through to the end of the open conversation, timed beats included. */
const finish = (h, p) => h.drive(p, () => !p.manager.getCurrent());
const RED_REEF_VARBITS = { floopaHouse: 18337, parrot: 18342 };

test('Red Reef sets 2 and 4 with Raley, 6 with a townsperson, 8 with Katt, 10 with Floopa and 12 at Red Rock', () => {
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
  h.drive(p, () => spoke(p, "Sounds like a plan. I'll get to it."));
  assert.equal(h.quest.getStage(p), 4, 'capture tick 63: trr 4 as the player says they will ask around');
  finish(h, p);

  h.talk(p, N.FINN_2);
  assert.equal(h.quest.getStage(p), 4, 'a townsperson moves the quest on with the answer, not the greeting');
  finish(h, p);
  assert.equal(h.quest.getStage(p), 6);
  for (const variant of Object.keys(transcripts['The Red Reef'].variants).filter(key => /^the-search-for-floopa-talking-to-(?!elder-katt|floopa|elder-raley)/.test(key))) {
    assert.ok(JSON.stringify(transcripts['The Red Reef'].variants[variant]).includes("Perfect, thank you. I'll head over there"), `${variant} ends on the line that sets 6`);
  }

  // The recorded route: straight from Raley (4) to Elder Katt, who sets 6 and 8 on one tick (160).
  const direct = player(), stages = [];
  h.quest.setStage(direct, 4);
  (h.events['quest:stage-changed'] ??= []).push(event => { if (event.player === direct) stages.push(h.quest.getStage(direct)); });
  h.talk(direct, N.ELDER_KATT);
  assert.equal(h.quest.getStage(direct), 4);
  finish(h, direct);
  assert.equal(h.quest.getStage(direct), 8);
  assert.deepEqual(stages.slice(-2), [6, 8]);

  h.talk(p, N.ELDER_KATT); finish(h, p);
  assert.equal(h.quest.getStage(p), 8);
  h.talk(p, N.FLOOPA_4);
  h.drive(p, () => spoke(p, 'Good luck, Parity, and... thank you.'));
  assert.equal(h.quest.getStage(p), 10);
  finish(h, p);
  assert.equal(h.hooks.onNpcDialogueVariant[0]({ player: p, npcId: 15011 }), 'the-search-for-floopa-talking-to-floopa-again');
  assert.equal(p.varbits.get(RED_REEF_VARBITS.floopaHouse), undefined, 'Floopa is not home yet');
  h.hooks.onZoneEnter[0]({ player: p });
  assert.equal(h.quest.getStage(p), 12);
  assert.equal(p.varbits.get(RED_REEF_VARBITS.floopaHouse), 2, 'capture tick 479: floopa_conch_vis 2 with the docking');
  const house = { player: p, value: 0 };
  h.emit('troubled-tortugans:floopa-house', house);
  assert.equal(house.value, 2, 'Troubled Tortugans keeps her home once this quest has brought her back');
});

test('Red Reef receptionist, displays and Paxton follow 14/16/18 and the pirate stages do not skip', () => {
  const h = harness('RedReef'), p = player();
  h.quest.setStage(p, 10); h.hooks.onZoneEnter[0]({ player: p }); assert.equal(h.quest.getStage(p), 12);
  h.talk(p, N.RECEPTIONIST); assert.equal(h.quest.getStage(p), 12);
  h.drive(p, () => spoke(p, "I'll do just that. Thank you."));
  assert.equal(h.quest.getStage(p), 14, 'capture tick 555: trr 14 on the last line');
  finish(h, p);
  h.hooks.onObjectInteraction[0]({ player: p, objectId: O.DISPLAY, handled: false });
  const openScript = p.log.find(row => row[0] === 'sendInterfaceScript' && row[1] === 2524);
  assert.deepEqual(openScript, ['sendInterfaceScript', 2524, [-1, -1]]);
  assert.ok(p.log.some(row => row[0] === 'sendInterface' && row[1] === 400));
  const render = p.log.find(row => row[0] === 'sendInterfaceScript' && row[1] === 8565);
  assert.equal(render?.[2][0], 'The Brentwood Trading Company');
  assert.equal(render?.[2][1], 58824);
  assert.ok(render?.[2][2].startsWith('In the year 144 of the Fifth Age'));
  assert.deepEqual(render?.[2].slice(3), [-5, 150, 57, 1938, 0, 320, 0]);
  h.emit('interface:closed', { player: p, interfaceId: 400 });
  assert.ok(!p.manager.getCurrent(), 'closing an earlier case says nothing');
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
  h.emit('interface:closed', { player: p, interfaceId: 400 });
  assert.ok(spoke(p, "Mr Paxton will see you now. He's waiting in his office."), 'capture tick 592: the receptionist speaks as the fourth case closes');
  finish(h, p);
  h.talk(p, N.THEODORE_PAXTON); assert.equal(h.quest.getStage(p), 16);
  h.drive(p, () => spoke(p, 'Yes. Do well here and I might have more work for you'));
  assert.equal(h.quest.getStage(p), 18, 'capture tick 612');
  finish(h, p);
  // The box comes up on the boat as it sails into Last Light's waters (capture tick 695).
  const ashore = p.getArea();
  assert.equal(h.hooks.onPlayerProcess, undefined, 'no per-player hook for the approach (rule 7)');
  const boatTick = () => core.BoatManager.afterTickListeners.forEach(fn => fn());
  p.setArea({ boat: { tileX: 2820, tileY: 2390 } }); boatTick();
  assert.ok(!spoke(p, 'As you approach the island, you spot some pirate boats circling.'), 'not yet north of the island');
  p.setArea({ boat: { tileX: 2820, tileY: 2382 } }); boatTick();
  p.setArea(ashore);
  assert.equal(h.quest.getStage(p), 18);
  assert.ok(spoke(p, 'As you approach the island, you spot some pirate boats circling.'), 'the approach is a message box');
  finish(h, p);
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
  assert.ok(spoke(p, 'With the pirate boats sunk, you can now deal with the pirates on Last Light.'));
  finish(h, p);
  h.hooks.onZoneEnter[1]({ player: p });
  assert.equal(h.quest.getStage(p), 22);
  assert.ok(!p.log.some(row => row[2] === 'You disembark at Last Light.'), 'the gangplank already says it (capture tick 1218)');
  const crew = () => h.npcs.filter(npc => npc.id >= N.PIRATE_53 && npc.id <= N.PIRATE_56 && !npc.removed);
  assert.deepEqual(crew().map(npc => [npc.id, npc.x, npc.y]), [
    [15021, 2849, 2323], [15022, 2855, 2322], [15024, 2854, 2326], [15021, 2860, 2325], [15023, 2858, 2330], [15022, 2865, 2322],
  ], 'the six recorded pirates on their recorded tiles');
  h.hooks.onZoneEnter[1]({ player: p });
  assert.equal(crew().length, 6, 'walking back in does not add more');
  for (const npc of crew()) h.hooks.onNpcDeath[0]({ npc, killer: p });
  assert.deepEqual(p.messages.filter(text => text.startsWith('Enemies Defeated')), [1, 2, 3, 4, 5, 6].map(n => `Enemies Defeated: ${n}/6`));
  assert.equal(h.quest.getStage(p), 24);
  const bethel = h.npcs.find(npc => npc.id === N.BLACK_EYE_BETHEL && !npc.removed);
  assert.ok(bethel);
  assert.deepEqual([bethel.x, bethel.y, bethel.z], [2865, 2324, 2], 'captured Bethel add tile');
  if (RegionManager.regions.size === 0) RegionManager.init();
  assert.equal(RegionManager.getClipping(2865, 2324, 2, null) & 0x200000, 0,
    'captured Bethel tile is walkable (old 2862,2323 was blocked)');
  assert.equal(RegionManager.getClipping(2865, 2325, 2, null) & 0x200000, 0,
    'a cardinal melee neighbour of Bethel is walkable');
  h.areas.at(-1).postEnter(p);
  assert.ok(spoke(p, "Looks like we've got some fresh meat!"), 'capture tick 1374: her greeting at the top of the lighthouse');
  finish(h, p);
  assert.equal(p.varbits.get(RED_REEF_VARBITS.parrot) ?? 0, 0);
  h.hooks.onNpcDeath[0]({ npc: bethel, killer: p });
  assert.equal(h.quest.getStage(p), 26);
  assert.equal(p.varbits.get(RED_REEF_VARBITS.parrot), 1, 'capture tick 1463: trr_parrot 1 with her death');

  const cage = [...h.namedNpcs.keys()].find(key => typeof key === 'function');
  const click = { player: p, npcId: 15047, clickType: 1, handled: false };
  cage(click);
  assert.ok(click.handled);
  assert.ok(spoke(p, 'You open the cage and free the parrot. It flies away, squawking happily as it does.'));
  assert.deepEqual(p.log.filter(row => row[0] === 'sendSoundEffect' && row[1] === 4739).map(row => row[3]), [50, 65, 100]);
  h.tick(2);
  assert.equal(p.varbits.get(RED_REEF_VARBITS.parrot), 1);
  h.tick(1);
  assert.equal(p.varbits.get(RED_REEF_VARBITS.parrot), 2, 'capture tick 1482: three ticks into the held box');
  finish(h, p);
  cage({ player: p, npcId: 15047, clickType: 1 });
  assert.ok(!p.manager.getCurrent(), 'the parrot is freed once');
  h.login(p);
  assert.equal(p.varbits.get(RED_REEF_VARBITS.parrot), 2, 'and stays free after a login');
});

test('Red Reef dives at 30, repairs through 32/34/36, surfaces at 38 and finishes at 42, rewarding once', () => {
  const h = harness('RedReef'), p = player();
  const worn = new Set();
  p.getEquipment = () => ({ refreshItems: noop, get: () => null, getItems: () => [...worn].map(id => ({ getId: () => id })), deleteNumber: id => worn.delete(id) });
  try {
    h.quest.setStage(p, 26);
    h.talk(p, N.THEODORE_PAXTON);
    assert.ok(spoke(p, 'Yes?'));
    h.drive(p, () => spoke(p, "I'll let him be the one to tell you that."));
    assert.equal(h.quest.getStage(p), 28, 'capture tick 1655');
    finish(h, p);

    const zenith = StaticShips.all().find(ship => ship.id === 'the_zenith' && ship.boat.ownerPlayerId === p.getIndex());
    assert.ok(zenith);
    const boarding = { player: p, ship: zenith, cancel: false };
    h.emit('sailing:static-ship-boarding', boarding);
    assert.equal(boarding.cancel, false);
    assert.equal(StaticShips.board(p, zenith), null);
    h.emit('sailing:static-ship-boarded', { player: p, ship: zenith });
    assert.ok(p.log.some(row => row[0] === 'sendTypedMessage' && row[1] === core.ChatType.SPAM && row[2] === 'You board the Zenith.'), 'capture tick 1752');
    h.drive(p, () => spoke(p, 'Hello! Welcome! You must be our friend who has a knack for solving problems.'));
    assert.equal(h.quest.getStage(p), 28, 'capture tick 1754: Spencer welcomes the player aboard without a click');
    h.drive(p, () => spoke(p, 'Excellent! I have some diving gear here'));
    assert.equal(h.quest.getStage(p), 30, 'capture tick 1791');
    h.drive(p, () => spoke(p, 'Spencer gives you some diving equipment.'));
    assert.deepEqual([p.items.get(I.DEEP_SEA_HELMET_4), p.items.get(I.DEEP_SEA_APPARATUS_4)], [1, 1]);
    finish(h, p);

    p.items.set(I.DEEP_SEA_HELMET_4, 0); p.items.set(I.DEEP_SEA_APPARATUS_4, 0);
    worn.add(I.DEEP_SEA_HELMET_4); worn.add(I.DEEP_SEA_APPARATUS_4);
    h.talk(p, N.SPENCER_BRENTWOOD);
    h.continueToMenu(p);
    p.running = true;
    h.choose(p, "Let's go.");
    h.drive(p, () => p.getLocation().getY() === 8922);
    assert.equal(h.quest.getStage(p), 30, 'the dive itself changes nothing (trr stays 30 until tick 1890)');
    assert.equal(p.varbits.get(19526), 1, 'the dive publishes player_diving');
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2837, 8922], 'the dive lands on the captured player tile');
    // rsprox 241/900144 tick 4664 (reviewer's reading): option_run 1->0 in the same tick as player_diving 0->1.
    assert.equal(p.running, false, 'the dive turns run off');
    assert.ok(p.log.some(([key]) => key === 'sendRunStatus'), 'the orb is sent off at the dive');
    const first = h.npcs.find(npc => npc.id === 15018 && !npc.removed);
    assert.deepEqual([first?.x, first?.y, first?.z], [2836, 8922, 1], 'Spencer is beside the player');
    const unequip = { player: p, item: { getId: () => I.DEEP_SEA_HELMET_4 }, allow: null };
    h.hooks.onCanUnequip[0](unequip);
    assert.equal(unequip.allow, false);
    assert.ok(p.messages.includes("You can't remove that without drowning."));

    h.drive(p, () => spoke(p, "Beautiful down here, isn't it?"));
    h.drive(p, () => spoke(p, 'Spencer reaches into the coral dredger and takes out some red coral.'));
    h.drive(p, () => spoke(p, 'Spencer fixes the coral dredger before moving on to the next one.'));
    assert.equal(h.quest.getStage(p), 30);
    h.tick(2);
    assert.equal(h.quest.getStage(p), 30);
    h.tick(1);
    assert.equal(h.quest.getStage(p), 32, 'capture tick 1890: three ticks into the held box');
    assert.ok(first.removed, 'the first Spencer goes with it');
    const east = h.npcs.find(npc => npc.id === 15019 && !npc.removed);
    assert.deepEqual([east?.x, east?.y, east?.z], [2857, 8915, 1], 'the other waits at the eastern dredger');
    finish(h, p);

    // The repair object is the raw placed parent 58497; its current definition is 58500.
    if (RegionManager.regions.size === 0) RegionManager.init();
    const dredger = core.MapObjects.get(58497, new core.Location(2844, 8942, 1), null);
    assert.ok(dredger, 'the raw placed dredger exists');
    const dredgerDefinition = core.ObjectDefinition.forPlayer(dredger.getId(), p);
    assert.equal(dredgerDefinition?.id, 58500, 'the placed parent resolves to the repair child');
    const repair = () => h.hooks.onObjectInteraction[0]({ player: p, object: dredger, objectId: dredger.getId(),
      definition: dredgerDefinition, location: { x: 2844, y: 8942, z: 1 }, handled: false });
    repair();
    const lobster = h.npcs.find(npc => npc.id === N.GIANT_LOBSTER_4 && !npc.removed);
    assert.ok(lobster, 'the stage-32 repair click spawns the giant lobster');
    assert.ok(p.messages.includes('A giant lobster attacks you!'));
    assert.deepEqual([lobster.x, lobster.y, lobster.z], [2847, 8938, 1], 'captured lobster add tile');
    assert.equal(RegionManager.getClipping(2847, 8938, 1, null) & 0x200000, 0,
      'captured lobster tile is reachable (old 2841,8946 was blocked)');
    assert.ok(p.log.some(row => row[0] === 'sendEntityHint' && row[1] === lobster), 'with its hint arrow');
    repair();
    assert.equal(h.npcs.filter(npc => npc.id === N.GIANT_LOBSTER_4 && !npc.removed).length, 1, 'a second click cannot spawn another');
    h.hooks.onNpcDeath[0]({ npc: lobster, killer: p });
    assert.equal(h.quest.getStage(p), 34);

    repair();
    assert.equal(h.quest.getStage(p), 36, 'capture tick 1987: trr 36 with the click');
    assert.deepEqual(p.animations.slice(-1), [832]);
    assert.ok(spoke(p, 'The dredger is mostly in good order, but some pieces have become detached.'));
    finish(h, p);

    h.talk(p, 15020);
    h.drive(p, () => spoke(p, 'Spencer fixes the coral dredger and the two of you return to the surface.'));
    assert.equal(h.quest.getStage(p), 36);
    h.tick(4);
    assert.equal(h.quest.getStage(p), 38, 'capture tick 2037: four ticks into the held box');
    assert.equal(p.varbits.get(19526), 0, 'surfacing clears player_diving');
    assert.equal(p.getArea()?.boat, zenith.boat, 'back on the Zenith');
    assert.equal(worn.size, 0, "Spencer's helmet and apparatus are gone from the worn slots");
    h.drive(p, () => spoke(p, "Right, let's get down to brass tacks shall we?"));
    h.drive(p, () => spoke(p, "Thank you. I'd best be on my way."));
    assert.equal(h.quest.getStage(p), 40, 'capture tick 2070');
    h.drive(p, () => p.getArea()?.boat !== zenith.boat);
    assert.ok(p.log.some(row => row[0] === 'sendTypedMessage' && row[2] === 'You reboard your boat.'), 'capture tick 2073');
    h.tick(3);

    const again = { player: p, ship: zenith, cancel: false };
    h.emit('sailing:static-ship-boarding', again);
    assert.equal(again.cancel, true);
    assert.ok(spoke(p, 'You have no reason to reboard the Zenith. You should return to the Great Conch instead.'));
    finish(h, p);

    h.talk(p, N.ELDER_RALEY);
    h.drive(p, () => h.quest.getStage(p) === 42);
    assert.ok(spoke(p, 'Now, before you go I had something to give you that you might find useful.'));
    assert.ok(p.messages.includes('Elder Raley hands you a schematic.'));
    assert.deepEqual(p.xp, [[core.Skill.SAILING.getIndex(), 15000], [core.Skill.SMITHING.getIndex(), 5000]]);
    h.action(p, N.ELDER_RALEY, 'vNjARR');
    assert.deepEqual(p.xp, [[core.Skill.SAILING.getIndex(), 15000], [core.Skill.SMITHING.getIndex(), 5000]]);
  } finally {
    for (const ship of StaticShips.all()) {
      if (ship.boat.ownerPlayerId === p.getIndex()) StaticShips.dispose(ship);
    }
  }
});

test('Red Reef journal is the recorded page at 40 and crosses out the recorded history before it', () => {
  const { journalLines } = require('../plugins/quests/redreef/Journal.RedReef');
  const at40 = journalLines(40, 42);
  assert.equal(at40.length, 45, 'capture tick 2237: components 11-55 of the journal');
  assert.equal(at40[0], '<str>I spoke to Raley at his home on the Great Conch. He mentioned');
  assert.equal(at40[35], '<col=000080>I helped <col=800000>Spencer<col=000080> fix some damaged <col=800000>Coral Dredgers<col=000080> and we');
  assert.equal(at40.at(-1), "<col=000080>what I've learnt.");
  const struck = stage => journalLines(stage, 42).filter(line => line.startsWith('<str>')).length;
  assert.deepEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 26, 28, 30, 32, 36, 38].map(struck), [0, 0, 2, 2, 6, 16, 16, 16, 22, 22, 26, 29, 32, 35, 35]);
  assert.equal(journalLines(0, 42).some(line => line.startsWith('<str>')), false);
  assert.equal(journalLines(42, 42).at(-1), '<col=ff0000>QUEST COMPLETE!</col>');
  const h = harness('RedReef');
  assert.equal(h.quest.journalAsSent, true);
});

test('Red Reef seabed refuses the run orb with the recorded line; ashore it is left alone', () => {
  const h = harness('RedReef'), p = player();
  // rsprox 241/900144 (reviewer's reading): orb click and the line in the same tick at 4815, 4820 and 4822, at 2846,8941,1.
  p.moveTo(new core.Location(2846, 8941, 1));
  const on = { player: p, varpId: 173, value: 1, handled: false };
  h.emit('player:varp-transmit', on);
  assert.equal(on.handled, true);
  assert.deepEqual(p.messages, ['The water prevents you from moving too fast.']);
  assert.ok(p.log.some(([key]) => key === 'sendRunStatus'), 'the orb is sent back off');
  const off = { player: p, varpId: 173, value: 0, handled: false };
  h.emit('player:varp-transmit', off);
  assert.equal(off.handled, false, 'turning run off is never refused');
  p.moveTo(new core.Location(3210, 3220, 0));
  const ashore = { player: p, varpId: 173, value: 1, handled: false };
  h.emit('player:varp-transmit', ashore);
  assert.equal(ashore.handled, false);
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
  assert.equal(p.text, 'This axe feels a little much for unfamiliar hands to wield it.');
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
  // Rec 4152 tick 1402-1405: Bethel on 2864,2327 facing the player on 2863,2327.
  bethel.moveTo(new core.Location(2864, 2327, 2));
  p.moveTo(new core.Location(2863, 2327, 2));
  const area = h.areas[0];
  for (let tick = 0; tick < 19; tick++) area.process(p);
  assert.ok(bethel.animations.includes(13131));
  assert.ok(bethel.said === "Dodge this!" || bethel.said === "It's slashin' time!" || bethel.said === "You're done!");
  h.tick(2);
  assert.ok(!p.damage?.length, 'the sweep lands three ticks after the wind-up (1402 -> 1405)');
  h.tick(1);
  assert.equal(p.damage?.length, 1, 'one hit, as recorded');
  const swept = p.damage[0].getDamage?.() ?? p.damage[0].damage;
  assert.ok(swept >= 18 && swept <= 27, String(swept));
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
  // Stepping back along her row still takes it; a step to the side does not (Wiki, Strategy).
  const sweep = (to) => {
    p.damage = undefined;
    p.moveTo(new core.Location(2863, 2327, 2));
    bethel.hitpoints = 180;
    for (let tick = 0; tick < 19; tick++) area.process(p);
    p.moveTo(to);
    h.tick(3);
    return p.damage?.length ?? 0;
  };
  assert.equal(sweep(new core.Location(2861, 2327, 2)), 1, 'three tiles back along the row is still hit');
  assert.equal(sweep(new core.Location(2863, 2328, 2)), 0, 'one tile to the side is clear');
  assert.equal(sweep(new core.Location(2860, 2327, 2)), 0, 'past the dust is clear');
  assert.ok(!p.messages.some(text => text.includes('dodge out of the way')), 'no unsourced dodge message');
});

test('Red Reef Bethel waits out her greeting and a death leaves one Bethel behind', () => {
  const h = harness('RedReef'), p = player();
  h.quest.setStage(p, 24);
  const live = () => h.npcs.filter(npc => npc.id === N.BLACK_EYE_BETHEL && !npc.removed);
  const bethel = live()[0];
  bethel.hitpoints = 180; bethel.maxHitpoints = 180;
  p.moveTo(bethel.getLocation());
  const area = h.areas[0];
  area.postEnter(p);
  assert.equal(h.hooks.onCanAttack, undefined, 'no global attack hook (rule 7)');
  const asks = (attacker, target) => area.canAttack(attacker, target);
  assert.equal(asks(bethel, p), false, 'she holds off while her line is up (capture ticks 1374-1398)');
  assert.equal(asks(p, bethel), false);
  for (let tick = 0; tick < 12; tick++) area.process(p);
  assert.equal(bethel.said, undefined, 'no sweep during the greeting');
  finish(h, p);
  assert.equal(asks(bethel, p), null, 'clicking the line away starts the fight');
  for (let tick = 0; tick < 19; tick++) area.process(p);
  assert.ok(bethel.said);
  // A box left open only holds her so long.
  area.postEnter(p);
  for (let tick = 0; tick < 25; tick++) area.process(p);
  assert.equal(asks(bethel, p), null);
  h.death(p); h.tick(2);
  assert.equal(live().length, 1, 'the old Bethel went with the death');
  assert.notEqual(live()[0], bethel);
});

test('Red Reef lets a player back down to the seabed at 32-36 and ignores held boxes after a teleport', () => {
  const h = harness('RedReef'), p = player();
  const worn = new Set([I.DEEP_SEA_HELMET_4, I.DEEP_SEA_APPARATUS_4]);
  p.getEquipment = () => ({ refreshItems: noop, get: () => null, getItems: () => [...worn].map(id => ({ getId: () => id })), deleteNumber: id => worn.delete(id) });
  const lumbridge = new core.Location(3222, 3218, 0);
  try {
    // A teleport inside the first-repair box leaves 30 alone (it is set on the seabed only).
    h.quest.setStage(p, 30);
    p.moveTo(new core.Location(2837, 8922, 1));
    h.talk(p, 15018);
    h.drive(p, () => spoke(p, 'Spencer fixes the coral dredger before moving on to the next one.'));
    p.moveTo(lumbridge);
    h.tick(5);
    assert.equal(h.quest.getStage(p), 30, 'no 32 off the seabed');
    finish(h, p);

    // Left the seabed at 34 and lost the gear (a death to the lobster): Spencer on the Zenith offers
    // the way back down and, as his "Talking to Spencer again" section does, hands the gear over again.
    h.quest.setStage(p, 34);
    h.death(p); h.tick(2);
    worn.clear();
    const zenith = StaticShips.all().find(ship => ship.id === 'the_zenith' && ship.boat.ownerPlayerId === p.getIndex());
    assert.ok(zenith);
    p.moveTo(new core.Location(2870, 2504, 0));
    h.emit('sailing:static-ship-boarding', { player: p, ship: zenith, cancel: false });
    assert.equal(StaticShips.board(p, zenith), null);
    h.emit('sailing:static-ship-boarded', { player: p, ship: zenith });
    finish(h, p);
    h.talk(p, N.SPENCER_BRENTWOOD);
    assert.ok(spoke(p, 'Shall we return to the seabed?'), 'the after-going-underwater variant');
    h.drive(p, () => spoke(p, 'Spencer gives you some diving equipment.'));
    assert.deepEqual([p.items.get(I.DEEP_SEA_HELMET_4), p.items.get(I.DEEP_SEA_APPARATUS_4)], [1, 1], 'the gear again');
    finish(h, p);
    p.items.set(I.DEEP_SEA_HELMET_4, 0); p.items.set(I.DEEP_SEA_APPARATUS_4, 0);
    worn.add(I.DEEP_SEA_HELMET_4); worn.add(I.DEEP_SEA_APPARATUS_4);
    h.talk(p, N.SPENCER_BRENTWOOD);
    h.drive(p, () => spoke(p, 'Are you ready to go diving?'));
    h.continueToMenu(p);
    h.choose(p, "Let's go.");
    h.drive(p, () => p.getLocation().getY() === 8922);
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2837, 8922, 1]);
    assert.equal(h.quest.getStage(p), 34, 'going back down changes nothing');
    const east = h.npcs.find(npc => npc.id === 15019 && !npc.removed);
    assert.deepEqual([east?.x, east?.y, east?.z], [2857, 8915, 1], 'Spencer waits at the eastern dredger');
    const said = () => p.log.filter(row => row[0] === 'text' && String(row[2]).includes('Beautiful down here')).length;
    const before = said();
    h.tick(6);
    assert.equal(said(), before, 'his first seabed talk is only at 30');
    finish(h, p);

    // A teleport inside the surfacing box does not pull the player onto the Zenith.
    h.quest.setStage(p, 36);
    p.moveTo(new core.Location(2855, 8917, 1));
    h.talk(p, 15020);
    h.drive(p, () => spoke(p, 'Spencer fixes the coral dredger and the two of you return to the surface.'));
    p.moveTo(lumbridge);
    h.tick(5);
    assert.equal(h.quest.getStage(p), 36, 'no 38 off the seabed');
    assert.notEqual(p.getArea()?.boat, zenith.boat, 'not pulled aboard the Zenith');
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3222, 3218]);
  } finally {
    for (const ship of StaticShips.all()) {
      if (ship.boat.ownerPlayerId === p.getIndex()) StaticShips.dispose(ship);
    }
  }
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
  assert.equal(rp.attrs.get('the-red-reef:version'), 3);
  // Version 2 called "told about the grove" 4; the recording has it at 6 (4 is "ask around town").
  const grove = player();
  grove.attrs.set('quest.the_red_reef.stage', 4); grove.attrs.set('the-red-reef:version', 2);
  reef.hooks.onPlayerLogin[0]({ player: grove });
  assert.equal(reef.quest.getStage(grove), 6);
  const current = player();
  reef.quest.setStage(current, 4);
  reef.hooks.onPlayerLogin[0]({ player: current });
  assert.equal(reef.quest.getStage(current), 4, 'a save already on the recorded scale keeps its 4');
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

test('Scrambled jigsaw locks a piece only when it is dropped upright on its spot, not on a click (#8253)', () => {
  const h = harness('Scrambled'), p = player();
  h.quest.setStage(p, 24);
  const trigger = h.hooks.onInterfaceActionClick[0];
  const locks = () => p.log.filter(row => row[0] === 'sendInterfaceScript' && row[1] === 7970).map(row => row[2][1]);
  const drop = (...args) => { const event = jigsawDrop(p, ...args); trigger(event); return event; };

  // Capture 3072, piece 14: Rotate clicks where it lay (triggers like a drop), then one at angle 0 that locked.
  assert.equal(drop(14, 188, 171, 1024).handled, true, 'the click is the jigsaw\'s, even when nothing locks');
  drop(14, 272, 181, 1536);
  drop(14, 272, 181, 1792);
  assert.deepEqual(locks(), [], 'a click on Rotate does not place a piece');
  drop(14, 272, 181, 0);
  assert.deepEqual(locks(), [14]);
  assert.deepEqual(p.log.filter(row => row[0] === 'sendInterfaceScript' && row[1] === 7970)[0][2], [5397, 14, 269, 177]);

  // On its spot but turned, and upright but too far off: live left both where they lay.
  drop(13, 309, 160, 256);
  drop(1, 219, 16, 0); // 2, -11
  drop(6, 288, 82, 0); // 0, 11
  drop(25, 209, 114, 0); // 13, 9
  drop(14, 269, 177, 0); // already locked
  trigger({ ...jigsawDrop(p, 9, 257, 113, 0), argsData: undefined });
  assert.deepEqual(locks(), [14]);

  // The furthest drops live locked: (-5, -10) and (9, 4).
  drop(2, 255, 12, 0);
  drop(23, 174, 145, 0);
  assert.deepEqual(locks(), [14, 2, 23]);
  assert.equal(p.attrs.get('scrambled:jigsaw'), (1 << 14) | (1 << 2) | (1 << 23));
  assert.equal(h.quest.getStage(p), 24);
});

test('Scrambled damaged axe answers Inspect with the Wiki line, the repaired one does not (#8550)', () => {
  const h = harness('Scrambled'), p = player();
  const axe = h.itemActions.get("Acatzin's axe");
  assert.equal(axe.Inspect({ player: p, itemId: I.ACATZINS_AXE_2 }), false, 'the repaired axe has no Inspect option');
  assert.ok(!p.manager.getCurrent());
  axe.Inspect({ player: p, itemId: I.ACATZINS_AXE });
  assert.ok(p.manager.getCurrent(), 'the damaged axe shows a box');
  assert.equal(p.text, 'The axe is damaged and needs repairing on a whetstone.');
});

test("Scrambled's hammer, saw and planks are permanent Tal Teklan spawns (#8550)", () => {
  const spawns = require('../data/definitions/ground-items.json');
  const at = (id, x, y) => spawns.filter(spawn => spawn.id === id && spawn.location.x === x && spawn.location.y === y && spawn.location.z === 0);
  // Captures 3072 (tick 452, before the quest) and 1106 (ticks 4485-4935) send these on every zone load, public and permanent.
  for (const [id, x, y] of [[I.SAW, 1212, 3093], [I.HAMMER, 1207, 3108], [I.PLANK, 1238, 3076], [I.PLANK, 1235, 3074]]) {
    const found = at(id, x, y);
    assert.equal(found.length, 1, `item ${id} at ${x},${y}`);
    assert.equal(found[0].respawn, 100);
    assert.equal(found[0].members, true);
  }
});

test('Scrambled workbench gives its twenty iron nails once (#8253)', () => {
  const h = harness('Scrambled'), p = player();
  const search = h.namedObjects.get('Workbench').Search;
  h.quest.setStage(p, 12);
  search({ player: p, objectId: 56945, handled: false });
  assert.equal(p.prompt, null, 'nothing to take before the King sends you to her men');
  assert.ok(p.messages.includes('You find nothing of interest.'));

  h.quest.setStage(p, 14);
  search({ player: p, objectId: 56945, handled: false });
  assert.equal(p.prompt.title, 'There are some iron nails on the workbench.');
  h.choose(p, 'Take the nails.');
  assert.equal(p.items.get(I.IRON_NAILS), 20);
  assert.equal(p.varbits.get(16995), 1, 'the workbench shows its nails gone');
  assert.ok(spoke(p, 'You take some iron nails from the workbench.'));

  p.messages.length = 0;
  search({ player: p, objectId: 56945, handled: false });
  assert.equal(p.prompt, null);
  assert.ok(p.messages.includes('You find nothing of interest.'));
  h.login(p);
  assert.equal(p.varbits.get(16995), 1, 'still taken after a relog');
  assert.equal(p.items.get(I.IRON_NAILS), 20);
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
      npc && npc.getId?.() === 15016 && npc.getLocation?.().equals?.(deck));
    assert.equal(spencer.length, 1);
    h.quest.setStage(p, 28);
    const again = [...World.getNpcs()].filter(npc =>
      npc && npc.getId?.() === 15016 && npc.getLocation?.().equals?.(deck));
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

  // #8253: Alan leads the way back to the top step and poses there, facing down the steps; the
  // player follows two tiles behind at walking pace (capture 3072, ticks 3146-3149).
  const alan = h.npcs.find(npc => npc.id === 14476);
  const topStep = new core.Location(alan.x, alan.y, alan.z);
  const [walkedAt, , walkedTo] = alan.trail.filter(row => row[1] === 'walk').at(-1);
  assert.ok(walkedTo.equals(topStep), 'Alan walks back to the top of the steps he came up');
  const playerWalk = p.log.find(row => row[0] === 'walk' && row[2] >= walkedAt);
  assert.equal(playerWalk[2], walkedAt + 2, 'the player sets off behind him, not with him');
  assert.deepEqual([playerWalk[1].getX(), playerWalk[1].getY()], [topStep.getX(), topStep.getY() + 2]);
  const since = (row, tick) => row.at(-1) >= tick;
  const walkOnly = p.log.filter(row => row[0] === 'walkOnly');
  assert.deepEqual(walkOnly.slice(0, 2).map(row => row.slice(2)), [[true, walkedAt + 2], [false, walkedAt + 5]],
    'at walking pace, whatever the run setting');
  assert.equal(walkOnly.at(-1)[2], false, 'and the end of the scene leaves it off');
  assert.deepEqual(p.log.filter(row => row[0] === 'blocked' && since(row, walkedAt)).map(row => row.slice(1)).slice(0, 2),
    [[false, walkedAt + 2], [true, walkedAt + 5]], 'held again only once they are both there');
  const pose = alan.trail.filter(row => row[0] === walkedAt + 5).map(row => row.slice(1));
  assert.deepEqual(pose, [['face', core.Direction.SOUTH], ['type', 14477], ['animation', 12316]],
    'he poses standing on the top step, faced down it (the new type re-adds him facing that way)');
  assert.ok(!alan.trail.some(row => row[1] === 'type' && row[0] < walkedAt + 5));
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
      npc?.getId?.() === 15016 && !npc.removed);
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
