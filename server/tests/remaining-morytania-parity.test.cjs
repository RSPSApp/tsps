// From server/: node --test tests/remaining-morytania-parity.test.cjs (after yarn build).
// Focused Sins of the Father / Children of the Sun parity checks against the
// RSProx capture 1637.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { RegionManager: CacheRegionManager } = require('../dist/game/collision/RegionManager');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
const TOME_OF_EXPERIENCE = 24690; // myq5 "Tome of Experience"
let nextIndex = 1;
const noop = () => {};
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  CacheRegionManager.init();
});

function harness(name, page = null, options = {}) {
  const hooks = {}, events = {}, tasks = [], npcs = [], removed = [], objects = [], deregistered = [], worldPlayers = [], areas = [], namedNpcs = new Map(), namedObjects = new Map(), namedItemActions = new Map();
  const api = new Proxy({
    core: {
      ...core,
      PathFinder: Object.assign(Object.create(core.PathFinder), { calculateWalkRoute: (npc, x, y) => npc.getMovementQueue().addSteps?.(new core.Location(x, y, npc.getLocation().getZ())) }),
      WeaponInterfaceManager: { sendCategoryText: noop },
      World: { ...core.World, getNpcs: () => npcs, getNpcsNear: () => npcs, getPlayers: () => worldPlayers },
      TaskManager: {
        submit(task) { task.setRunning(true); tasks.push(task); },
        cancelTasks(key) { tasks.filter(task => task.key === key).forEach(task => task.stop()); },
      },
      MapObjects: options.realObjects ? core.MapObjects : { get: () => null, getType: () => null },
      ObjectManager: options.realObjects ? core.ObjectManager : {
        register(object) { if (!objects.includes(object)) objects.push(object); },
        deregister(object) { deregistered.push(object); const index = objects.indexOf(object); if (index >= 0) objects.splice(index, 1); },
      },
    },
    persistAttribute: noop,
    registerArea: area => areas.push(area),
    onNpcInteraction: (target, actions) => namedNpcs.set(target, actions),
    onNpcsInteraction: (names, actions) => names.forEach(name => namedNpcs.set(name, { ...namedNpcs.get(name), ...actions })),
    onItemAction: (target, actions) => {
      if (typeof target === 'function') (hooks.onItemAction ??= []).push(target);
      else namedItemActions.set(target, actions);
    },
    onObjectInteraction: (target, actions) => { if (typeof target === 'function') (hooks.onObjectInteraction ??= []).push(target); else namedObjects.set(target, actions); },
    onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => (events[key] ?? []).forEach(fn => fn(event)),
    sendMultiChatboxPrompt(p, title, ...pairs) { p.prompt = { title, options: pairs.filter((_, i) => i % 2 === 0), pairs }; return true; },
    spawnNpc(definition) {
      if (options.nativeNpcs) {
        const npc = PluginManager.spawnNpc(definition);
        if (npc) npcs.push(npc);
        return npc;
      }
      let location = new core.Location(definition.x, definition.y, definition.z), area = null;
      const npc = {
        ...definition, animations: [], graphics: [], getId: () => definition.id, getIndex: () => npc.index,
        index: nextIndex++, getLocation: () => location, moveTo: to => { location = to; },
        getCurrentDefinition: () => core.NpcDefinition.forId(definition.id),
        getArea: () => area, getPrivateArea: () => area, setArea: value => { area = value; },
        isVisible: () => true, isOwnerOnly: () => definition.ownerOnly === true,
        isNpc: () => true, isPlayer: () => false,
        getAsNpc: () => npc, isRegistered: () => !npc.removed, getOwner: () => definition.owner,
        setPositionToFace: noop, forceChat: noop, performAnimation: noop, performGraphic: noop,
        getMovementQueue: () => ({ reset() { return this; }, hasPendingWork: () => false, addFirstStep: to => { location = to; }, addSteps: to => { npc.walkingTo = to; }, addCheckpoint: to => { npc.walkingTo = to; } }),
        setNpcTransformationId: id => { npc.transformedId = id; }, setCombatXpMultiplier: noop,
        setHitpoints: hp => { npc.hitpoints = hp; return npc; }, getHitpoints: () => npc.hitpoints ?? 2000,
        getCombat: () => ({ reset: noop }),
      };
      npcs.push(npc);
      return npc;
    },
    removeNpc: npc => { if (options.nativeNpcs) PluginManager.removeNpc(npc); npc.removed = true; removed.push(npc); },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find(x => typeof x === 'function'))) });
  require(`../plugins/quests/quests/${name}.Quest`)(api);
  PluginManager.emitNpcDialogueCondition = event => {
    for (const fn of hooks.onNpcDialogueCondition ?? []) {
      const answer = fn(event);
      if (answer !== null && answer !== undefined) return answer;
    }
    return null;
  };
  if (page) {
    (events['npc-dialogue:start'] ??= []).push(request => {
      if (request.handled) return;
      request.handled = runtime.startTranscript(api, request.player, request.npcId, page, request.variant, undefined, null, { scoped: name === 'ChildrenOfTheSun' });
    });
  }
  const h = {
    api, hooks, events, tasks, npcs, removed, objects, deregistered, worldPlayers, areas, namedNpcs, namedObjects, namedItemActions,
    login(player) { (hooks.onPlayerLogin ?? []).forEach(fn => fn({ player })); },
    logout(player) { (hooks.onPlayerLogout ?? []).forEach(fn => fn({ player })); },
    quest: runtime.getRegisteredQuests().at(-1),
    emit: (name, event) => (events[name] ?? []).forEach(fn => fn(event)),
    action(p, npcId, stepId) {
      // A Children of the Sun scene runs on only while the talk that opened it is up, as it is in the game.
      if (name === 'ChildrenOfTheSun' && !p.manager.isActive()) p.manager.startDialogues(new core.DialogueChainBuilder().add(new core.ActionDialogue(0, { execute: noop }, true)), {});
      const event = { player: p, npcId, stepId, ...(name === 'ChildrenOfTheSun' && { startedOn: p.getLocation().clone(), step: { id: stepId }, pages: [{ page: h.quest.name }], playing: { page: h.quest.name } }) };
      h.emit('npc-dialogue:action', event);
      return event;
    },
    talk(p, npcId) {
      const choice = (hooks.onNpcDialogueVariant ?? []).map(fn => fn({ player: p, npcId })).find(Boolean);
      assert.ok(choice, `no variant for ${npcId}`);
      if (h.events['npc-dialogue:start']) {
        const request = { player: p, npcId, variant: typeof choice === 'string' ? choice : choice.variant };
        h.emit('npc-dialogue:start', request);
        assert.ok(request.handled, `variant did not start: ${request.variant}`);
        return;
      }
      runtime.startTranscript(api, p, npcId, h.quest.name, typeof choice === 'string' ? choice : choice.variant, undefined, null, { scoped: name === 'ChildrenOfTheSun' });
    },
    tick(count) { while (count-- > 0) [...tasks].forEach(task => task.tick()); },
    choose(p, text) {
      const prompt = p.prompt;
      assert.ok(prompt, `no menu for ${text}`);
      const index = prompt.options.findIndex(label => label === text);
      assert.ok(index >= 0, `missing ${text} in ${prompt.options}`);
      p.prompt = null;
      prompt.pairs[index * 2 + 1]();
    },
    // `ticks`: scenes hold the chat (self-advancing entries) or close it for a moment; tick through them as the client waits.
    continueUntil(p, predicate, limit = 200, { ticks = false } = {}) {
      let idle = 0;
      while (!predicate()) {
        assert.ok(limit-- > 0, `dialogue stalled at ${p.text}`);
        const current = p.manager.getCurrent();
        if (ticks && (!current || current.isSelfAdvancing?.())) {
          assert.ok(current || idle++ < 20, `dialogue ended at ${p.text}`);
          h.tick(1);
          continue;
        }
        idle = 0;
        assert.ok(current, `dialogue ended at ${p.text}`);
        p.manager.advance();
      }
    },
    condition(event) { return PluginManager.emitNpcDialogueCondition(event); },
  };
  return h;
}

function player() {
  const attrs = new Map(), items = new Map(), configs = new Map(), varbits = new Map(), log = [], xp = [];
  let location = new core.Location(3729, 3318, 0), area = null;
  const inv = {
    getAmount: id => items.get(id) ?? 0,
    isFull: () => false,
    getFreeSlots: () => p.free ?? (p.full ? 0 : 28),
    contains: id => (items.get(id) ?? 0) > 0,
    refreshItems: noop,
    adds(id, amount) { items.set(id, (items.get(id) ?? 0) + amount); if (p.free !== undefined) p.free = Math.max(0, p.free - amount); },
    deleteNumber(id, amount) {
      assert.ok((items.get(id) ?? 0) >= amount, `missing item ${id}`);
      items.set(id, items.get(id) - amount);
      if (p.free !== undefined) p.free += amount;
    },
    get(slot) {
      const entry = [...items.entries()][slot];
      return entry && entry[1] > 0 ? { getId: () => entry[0], getAmount: () => entry[1] } : null;
    },
    deleteAtSlot(slot, amount = 1) {
      const entry = [...items.entries()][slot];
      if (entry) items.set(entry[0], Math.max(0, entry[1] - amount));
    },
  };
  const packet = new Proxy({
    sendConfig(id, value) { configs.set(id, value); return packet; },
    sendVarbit(id, value) { varbits.set(id, value); return packet; },
    getVarbit(id) { return varbits.get(id) ?? 0; },
    sendString(text, uid) { if ([6, 3, 2].some(child => [217, 231, 229, 193].some(group => uid === (group << 16 | child)))) p.text = text; log.push(['text', uid, text]); return packet; },
    // The chatbox a chain opens is its own, as PacketSender keeps it.
    getChatboxOwner: () => p.manager.getOwner(), withChatboxOwner: (_owner, present) => present(), closeChatboxFor(owner) { if (p.manager.getOwner() === owner) p.manager.reset(); },
    getChatboxGroupId: () => (p.manager.isActive() ? 231 : -1),
    sendInterfaceRemoval() { p.manager.reset(); p.prompt = null; return packet; },
  }, { get: (t, key) => t[key] ?? ((...args) => { log.push([key, ...args]); return packet; }) });
  const p = {
    setUntargetable: () => {},
    attrs, items, configs, varbits, log, xp, messages: [], prompt: null, text: '', index: nextIndex++,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value), getInventory: () => inv,
    getEquipment: () => ({ get: () => p.weapon ? { getId: () => p.weapon } : null, getItems: () => p.equippedItems ?? [], refreshItems: noop }),
    getSpellbook: () => ({ getInterfaceId: () => 218 }),
    getBanks: () => p.banks ?? [],
    getBank: () => p.banks?.[0] ?? { getAmount: () => 0 },
    getPacketSender: () => packet, getDialogueManager: () => p.manager, getUpdateFlag: () => ({ flag: noop }),
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: hits => { p.damage = (p.damage ?? []).concat(hits); } }) }),
    getSkillManager: () => ({
      getMaxLevel: () => p.level ?? 99,
      getCurrentLevel: () => p.level ?? 99,
      addExperience: (skill, amount) => xp.push([skill?.getIndex?.(), amount]),
      // The tomes spend a chapter only when the XP lands (#4159), so they read it before and after.
      getExperience: (skill) => xp.filter(([index]) => index === skill?.getIndex?.()).reduce((sum, [, amount]) => sum + amount, 0),
    }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement: noop, addCheckpoint: noop }),
    getLocation: () => location, moveTo: to => { location = to; },
    getArea: () => area, getPrivateArea: () => area, setArea: value => { area = value; },
    getIndex: () => p.index, isPlayer: () => true, isNpc: () => false, getAsPlayer: () => p,
    isRegistered: () => true, isPlayerBot: () => false, getUsername: () => 'Parity', getDisplayName: () => 'Parity',
    getAppearance: () => ({ isMale: () => true }), setPositionToFace: noop, forceChat: noop,
    performAnimation: noop, sendMessage: text => p.messages.push(text),
  };
  p.manager = new DialogueManager(p);
  return p;
}

const completeQuests = (h, keys) => (h.events['quest:is-complete'] ??= []).push(event => {
  if (keys.includes(event.key)) event.complete = true;
});

// ---------------------------------------------------------------------------
// Children of the Sun
// ---------------------------------------------------------------------------

test('Children native stages: start, first meeting and 16→18→20→22→24 handoff complete once', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  p.moveTo(new core.Location(3225, 3426, 0));
  h.talk(p, N.ALINA);
  h.continueUntil(p, () => Boolean(p.prompt));
  h.choose(p, 'Yes.');
  assert.equal(h.quest.getStage(p), 2, 'accepting Alina starts vmq1 at 2');
  assert.equal(p.varbits.get(9646), 1, 'first Alina meeting sets vmq1_met_alina');

  h.quest.setStage(p, 16);
  h.action(p, N.SERGEANT_TOBYN, 'D5boc3');
  assert.equal(h.quest.getStage(p), 18, 'entering the cell is native stage 18');
  h.action(p, N.SERGEANT_TOBYN, '4aa1xN');
  assert.equal(h.quest.getStage(p), 20, 'leaving the cell is native stage 20');
  p.moveTo(new core.Location(3202, 3473, 2));
  h.action(p, N.SERGEANT_TOBYN, 'VS01WH');
  h.tick(3); // rsprox.com fd0123f7 t826-829
  assert.equal(h.quest.getStage(p), 22, 'Itzla departing is native stage 22');
  const resumed = h.hooks.onNpcDialogueVariant.map(fn => fn({ player: p, npcId: N.SERGEANT_TOBYN })).find(Boolean);
  assert.equal(resumed, 'interrogation-talking-again-after-itzla-departs', 'a relog at 22 resumes the closing roof dialogue');
  h.action(p, N.SERGEANT_TOBYN, '9QLQQG');
  assert.equal(h.quest.getStage(p), 24, 'completion is native stage 24');
  assert.equal(p.varbits.get(9645), 2);
  assert.equal(p.varbits.get(9652), 1, 'completion sets vmq2_first_travel to 1');
  assert.equal(p.attrs.get('quest.points'), 1);
  const points = p.attrs.get('quest.points');
  h.action(p, N.SERGEANT_TOBYN, '9QLQQG');
  assert.equal(p.attrs.get('quest.points'), points, 'completion rewards are paid once');
});

test('Children tail failure returns to Alina and restarts through the captured variant', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  h.quest.setStage(p, 4);
  h.action(p, N.ALINA, 'r2Pt3E');
  h.tick(5); // the opening fade: one who is moved out of it leaves the tail
  assert.equal(h.quest.getStage(p), 6);
  const guard = h.npcs.find(npc => npc.getId() === N.GUARD_185);
  assert.ok(guard, 'the primary bag guard spawns when tailing starts');
  assert.ok(!h.npcs.some(npc => npc.getId() === N.GUARD_186), 'the visible sibling is not spawned');
  for (let i = 0; i < 8; i++) {
    p.moveTo(guard.getLocation());
    h.hooks.onPlayerProcess[0]({ player: p });
  }
  assert.equal(h.quest.getStage(p), 6, 'being spotted aborts the tail once the opening fade is over; live keeps stage 6 (rsprox.com 7c77a94f t8134-8152)');
  assert.equal(p.attrs.get('quest.children_of_the_sun.tail-fail'), 1);
  const choice = h.hooks.onNpcDialogueVariant.map(fn => fn({ player: p, npcId: N.ALINA })).find(Boolean);
  assert.equal(choice, 'investigation-talking-to-noah-or-alina-after-starting-to-tail-the-guard');
});

test('Children marking rejects a wrong guard and completes the set of four bandits only', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  h.quest.setStage(p, 12);
  h.hooks.onPlayerLogin[0]({ player: p });
  const mark = (id) => h.namedNpcs.get('Guard').Mark({ player: p, npcId: id });
  mark(N.GUARD_199); // fifth post, one of the real guards
  assert.equal(h.quest.getStage(p), 12);
  assert.equal(p.attrs.get('quest.children_of_the_sun.guards'), 1 << 4);
  assert.equal(p.varbits.get(9637), 2, 'the wrongly marked guard is visibly marked');
  h.namedNpcs.get('Guard').Unmark({ player: p, npcId: N.GUARD_200 });
  for (const id of [N.GUARD_187, N.GUARD_190, N.GUARD_193, N.GUARD_196]) mark(id);
  assert.equal(h.quest.getStage(p), 12, 'live keeps 12 through the marks (capture 1637 tick 8051)');
  assert.equal(p.varbits.get(9637), 1, 'unmarking puts the guard back to Mark');
  assert.equal(h.hooks.onNpcDialogueVariant.map(fn => fn({ player: p, npcId: N.SERGEANT_TOBYN })).find(Boolean),
    'investigation-talking-to-sergeant-tobyn-after-marking-the-imposters');
});

const CHILDREN_GUARD_VARBITS = [9633, 9634, 9635, 9636, 9637, 9640, 9641, 9642, 9643, 9644];
const childrenGuardValues = p => CHILDREN_GUARD_VARBITS.map(id => p.varbits.get(id) ?? 0);

test('Children guard varbits follow capture 1637: plain at 10, Mark at 12, bandits gone at the arrest (14), none at 16', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  p.moveTo(new core.Location(3212, 3437, 0));
  h.quest.setStage(p, 10);
  h.login(p);
  assert.deepEqual(childrenGuardValues(p), Array(10).fill(3), 'stage 10 shows ten plain guards');
  h.quest.setStage(p, 12);
  h.login(p);
  assert.deepEqual(childrenGuardValues(p), Array(10).fill(1), 'the briefing makes every post markable');
  const mark = id => h.namedNpcs.get('Guard').Mark({ player: p, npcId: id });
  for (const id of [N.GUARD_187, N.GUARD_190, N.GUARD_193, N.GUARD_196]) mark(id);
  assert.deepEqual(childrenGuardValues(p), [2, 2, 2, 2, 1, 1, 1, 1, 1, 1]);
  assert.equal(h.quest.getStage(p), 12);
  h.action(p, N.SERGEANT_TOBYN, '_7iCtM');
  assert.equal(h.quest.getStage(p), 12, 'the arrest happens behind the fade, not on the hand-in line');
  h.tick(3);
  assert.equal(h.quest.getStage(p), 14, 'stage 14 is set as the bandits are taken (8076)');
  assert.deepEqual(childrenGuardValues(p), [0, 0, 0, 0, 3, 3, 3, 3, 3, 3], 'the four bandits leave and the real six stay plain');
  const marked = h.npcs.filter(npc => !npc.removed && [N.GUARD_187, N.GUARD_190, N.GUARD_193, N.GUARD_196].includes(npc.getId()));
  assert.deepEqual(marked, [], 'no bandit is left at its post');
  mark(N.GUARD_199);
  assert.equal(p.varbits.get(9637), 3, 'marking is over once they are arrested');
  h.quest.setStage(p, 16);
  h.login(p);
  assert.deepEqual(childrenGuardValues(p), Array(10).fill(0));
});

test('Children Alina and Noah leave the square once the tail is done', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  p.moveTo(new core.Location(3225, 3426, 0));
  const live = id => h.npcs.some(npc => npc.getId() === id && !npc.removed);
  h.quest.setStage(p, 6);
  h.login(p);
  assert.ok(live(N.ALINA) && live(N.NOAH), 'they wait in the square while the tail is on');
  h.logout(p);
  h.quest.setStage(p, 8);
  h.login(p);
  assert.ok(!live(N.ALINA) && !live(N.NOAH), 'no start prompt is left in the square after the tail');
  assert.ok(live(N.SERGEANT_TOBYN));
});

test('Children scene tracks unlock where live plays them: 776 delegation, 774 tail, 775 cell', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  const unlocked = [];
  h.api.onCustomEvent('music:unlock-track', event => unlocked.push(event.trackId));
  h.quest.setStage(p, 2);
  h.action(p, N.ALINA, 'wltzqo');
  h.tick(2);
  assert.deepEqual(unlocked, [776]);
  h.action(p, N.ALINA, 'I40DOA');
  h.tick(3);
  assert.deepEqual(unlocked, [776, 774]);
  h.quest.setStage(p, 16);
  h.action(p, N.SERGEANT_TOBYN, 'D5boc3');
  h.tick(2);
  assert.deepEqual(unlocked, [776, 774, 775]);
  assert.ok(p.log.some(row => row[0] === 'sendSong' && row[1] === 775), 'the cell plays The Burning Sun');
});

test('Children escort chains into the roof interrogation with no game message for the scene lines', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  p.moveTo(new core.Location(3212, 3437, 0));
  h.quest.setStage(p, 14);
  h.login(p);
  h.talk(p, N.SERGEANT_TOBYN);
  h.continueUntil(p, () => /Ah, nilsal, sergeant\./.test(p.text), 400, { ticks: true });
  assert.equal(h.quest.getStage(p), 16);
  assert.equal(p.getLocation().getZ(), 2, 'the talk resumes on the roof');
  assert.deepEqual(p.messages, [], 'the fades carry the prose in the chatbox, not the game log');
});

test('Children described speakers get live names and chatheads', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  const line = speaker => {
    const event = { player: p, npcId: N.SERGEANT_TOBYN, text: '...', step: { speaker }, pages: [{ page: 'Children of the Sun' }] };
    h.emit('npc-dialogue:line', event);
    return [event.speakerId, event.speakerName];
  };
  assert.deepEqual(line('Bandit (woman)'), [N.BANDIT_17, 'Bandit']);
  assert.deepEqual(line('Bandit (bearded)'), [N.BANDIT_19, 'Bandit']);
  assert.deepEqual(line('Guard'), [N.GUARD_186, 'Guard']);
  assert.deepEqual(line('Sergeant Tobyn'), [undefined, undefined]);
});

// ---------------------------------------------------------------------------
// Sins of the Father
// ---------------------------------------------------------------------------

test('Sins uses native myq5 values and Kroy table varbits 1 after death, 2 after smashing', () => {
  const h = harness('SinsOfTheFather'), p = player();
  completeQuests(h, ['taste_of_hope', 'vampyre_slayer']);
  p.moveTo(new core.Location(3729, 3318, 0));
  h.emit('npc-dialogue:choice', { player: p, npcId: N.VELIAF_HURTZ_2, option: 'Yes.' });
  assert.equal(h.quest.getStage(p), 2, 'start message sets myq5=2');
  assert.equal(p.varbits.get(7255), 2);

  h.quest.setStage(p, 18);
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.equal(p.varbits.get(10353), 1, 'both tables read 1 when Kroy is dead');
  assert.equal(p.varbits.get(10354), 1);
  // The table breaks the tick after the player's anim.
  const destroy = (x, y) => {
    h.namedObjects.get('Lab table').Destroy({ player: p, objectId: 37983, location: { x, y, z: 1 } });
    h.tick(1);
  };
  destroy(3729, 9760);
  assert.equal(p.varbits.get(10353), 2, 'a smashed table reads 2');
  assert.equal(h.quest.getStage(p), 18, 'one table is not enough');
  destroy(3725, 9759);
  assert.equal(p.varbits.get(10354), 2);
  assert.equal(h.quest.getStage(p), 20, 'both tables advance myq5 to 20');

  h.quest.setStage(p, 138);
  assert.equal(p.varbits.get(7255), 138, 'completion is native myq5=138');
});

test('Sins disguise condition requires the whole noble set; Trader Sven is marked with the briefing', () => {
  const h = harness('SinsOfTheFather'), p = player();
  h.quest.setStage(p, 70);
  assert.equal(p.varbits.get(10359), 0);
  h.quest.setStage(p, 72);
  assert.equal(p.varbits.get(10359), 1, 'live sets myq5_trader_sven_met with the disguise briefing (capture 1140)');
  const hasDisguise = () => h.condition({ player: p, stepId: 'Y7Eh4F', text: 'If the player has the vyre disguise' });
  const lacksDisguise = () => h.condition({ player: p, stepId: 'CIrOJv', text: 'If the player does not have the vyre disguise' });
  p.items.set(I.VYRE_NOBLE_TOP_UNSCENTED_, 1);
  assert.equal(hasDisguise(), false, 'a single piece is not a disguise');
  assert.equal(lacksDisguise(), true);
  p.items.set(I.VYRE_NOBLE_LEGS_UNSCENTED_, 1);
  p.items.set(I.VYRE_NOBLE_SHOES_UNSCENTED_, 1);
  assert.equal(hasDisguise(), true);
  assert.equal(lacksDisguise(), false);
});

// The quest runtime registers book/quest-list button hooks first; find the lock's own.
const tombButton = h => h.hooks.onInterfaceActionButton.find(fn => fn?.name === 'handleTombPuzzleButton');

test('Sins escort → boat → mausoleum advances through native myq5 checkpoints', () => {
  const h = harness('SinsOfTheFather'), p = player();
  h.quest.setStage(p, 34);
  h.action(p, N.IVAN_STROM_10, 'uRyt8i');
  assert.equal(h.quest.getStage(p), 34);
  h.action(p, N.IVAN_STROM_10, '_popnC');
  assert.equal(h.quest.getStage(p), 36, 'escort starts at 36');
  h.action(p, N.IVAN_STROM_10, 'uD7Qcw');
  assert.equal(h.quest.getStage(p), 38, 'Ivan delivered at 38');
  h.quest.setStage(p, 42); // Veliaf's "I guess we'd better get going then."
  h.emit('ferries:departed', { player: p, route: 'morytania-icyene' }); // the ferries own the boats
  h.tick(3);
  assert.equal(h.quest.getStage(p), 44, 'three ticks into the first sail to the Icyene Graveyard is 44');

  h.quest.setStage(p, 48);
  p.moveTo(new core.Location(3704, 3190, 0));
  const unlock = h.namedObjects.get('Mausoleum door').Unlock;
  unlock({ player: p, objectId: 39519 });
  assert.equal(h.quest.getStage(p), 48, 'the first unlock only plays the briefing');
  h.continueUntil(p, () => !p.manager.getCurrent());
  assert.equal(h.quest.getStage(p), 50, '"I bet I can get it open." marks the lock ready');
  unlock({ player: p, objectId: 39519 });
  const sums = uid => Number(p.log.filter(row => row[0] === 'text' && row[1] === uid).at(-1)?.[2]);
  const rowSums = [26, 27, 28, 29, 30].map(c => sums((665 << 16) | c));
  const colSums = [19, 20, 21, 22, 23].map(c => sums((665 << 16) | c));
  assert.ok(rowSums.every(Number.isInteger) && colSums.every(Number.isInteger), 'the tomb interface receives its sums');
  const click = slot => tombButton(h)({ player: p, buttonId: (665 << 16) | 32, slot, handled: false });
  click(0);
  assert.equal(h.quest.getStage(p), 50, 'an unsolved grid does not unlock the door');
  const rowPatterns = rowSums.map(sum => {
    const patterns = [];
    for (let mask = 0; mask < 32; mask++) {
      const value = [0, 1, 2, 3, 4].filter(c => mask & (1 << c)).reduce((total, c) => total + c + 1, 0);
      if (value === sum) patterns.push(mask);
    }
    return patterns;
  });
  let solution = -1;
  const search = (row, mask) => {
    if (solution >= 0) return;
    if (row === 5) {
      const cols = [0, 1, 2, 3, 4].map(c => [0, 1, 2, 3, 4].filter(r => mask & (1 << (r * 5 + c))).reduce((total, r) => total + r + 1, 0));
      if (cols.every((v, i) => v === colSums[i])) solution = mask;
      return;
    }
    for (const pattern of rowPatterns[row]) search(row + 1, mask | (pattern << (row * 5)));
  };
  search(0, 0);
  assert.ok(solution >= 0, 'the generated Kakurasu puzzle is solvable');
  click(0); click(0); // cycle the probe tile through flagged back to blank
  for (let i = 0; i < 25; i++) if (solution & (1 << i)) click(i);
  assert.equal(h.quest.getStage(p), 52, 'solving the grid opens the mausoleum at 52');
  assert.equal(p.varbits.get(7255), 52, 'the solve is native myq5=52; 54 comes in the cutscene (next test)');
});

test('the open Mausoleum door leads into the tomb and back out', () => {
  const h = harness('SinsOfTheFather'), p = player();
  h.quest.setStage(p, 54); // the lock solved and the scene seen
  const open = h.namedObjects.get('Mausoleum door').Open;
  p.moveTo(new core.Location(3704, 3189, 0));
  open({ player: p, objectId: 38071 });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3704, 3191], 'in');
  open({ player: p, objectId: 38071 });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3704, 3189], 'out again');
  p.moveTo(new core.Location(3704, 3190, 0)); // the doorway itself is inside the door
  open({ player: p, objectId: 38071 });
  assert.equal(p.getLocation().getY(), 3189);
});

test('Sins tomb lock follows the client tile cycle: blank, marked, flagged, blank (issue 6855)', () => {
  const h = harness('SinsOfTheFather'), p = player();
  h.quest.setStage(p, 50); // the briefing heard
  p.moveTo(new core.Location(3704, 3190, 0));
  const unlock = h.namedObjects.get('Mausoleum door').Unlock;
  unlock({ player: p, objectId: 39519 });
  const sums = uid => Number(p.log.filter(row => row[0] === 'text' && row[1] === uid).at(-1)?.[2]);
  const rowSums = [26, 27, 28, 29, 30].map(c => sums((665 << 16) | c));
  const colSums = [19, 20, 21, 22, 23].map(c => sums((665 << 16) | c));
  assert.ok(rowSums.every(Number.isInteger) && colSums.every(Number.isInteger), 'the lock opened with its sums');
  assert.ok(p.log.some(row => row[0] === 'sendInterfaceFlagsRange' && row[1] === ((665 << 16) | 32) && row[2] === 0 && row[3] === 24 && row[4] === (1 << 1)),
    'the tiles get OP1 events (capture 1637), or the real client never sends the clicks');
  const click = slot => tombButton(h)({ player: p, buttonId: (665 << 16) | 32, slot, handled: false });

  let solution = -1;
  const search = (row, mask) => {
    if (solution >= 0) return;
    if (row === 5) {
      const cols = [0, 1, 2, 3, 4].map(c => [0, 1, 2, 3, 4].filter(r => mask & (1 << (r * 5 + c))).reduce((t, r) => t + r + 1, 0));
      if (cols.every((v, i) => v === colSums[i])) solution = mask;
      return;
    }
    for (let pattern = 0; pattern < 32; pattern++) {
      const value = [0, 1, 2, 3, 4].filter(c => pattern & (1 << c)).reduce((t, c) => t + c + 1, 0);
      if (value === rowSums[row]) search(row + 1, mask | (pattern << (row * 5)));
    }
  };
  search(0, 0);
  assert.ok(solution >= 0);
  const blank = [...Array(25).keys()].find(i => !(solution & (1 << i)));

  // The reporter's grid: a tile clicked three times goes back to blank on the client.
  if (blank !== undefined) {
    click(blank);
    assert.equal(p.configs.get(2715), 1 << blank, 'first click marks the tile (star)');
    assert.equal(p.configs.get(2716), 0);
    click(blank);
    assert.equal(p.configs.get(2715), 0, 'second click flags it');
    assert.equal(p.configs.get(2716), 1 << blank);
    click(blank);
    assert.equal(p.configs.get(2715), 0, 'third click clears it');
    assert.equal(p.configs.get(2716), 0);
    click(blank); click(blank); // flag it: flags never count toward the sums
  }
  const solutionCells = [...Array(25).keys()].filter(i => solution & (1 << i));
  for (const i of solutionCells.slice(0, -1)) click(i);
  assert.equal(h.quest.getStage(p), 50, 'an incomplete grid stays locked');
  click(solutionCells.at(-1));
  assert.equal(p.configs.get(2715), solution, 'myq5_puzzle_tile_marked holds the stars');
  assert.equal(h.quest.getStage(p), 52, 'the solved lock opens the mausoleum even with a flagged tile left');
  assert.equal(p.varbits.get(10365), 1, 'myq5_puzzle_completed is set');
});

/** A stub player with the calls a QuestScenes cutscene makes; `walks` records its walk requests. */
function scenePlayer() {
  const p = player();
  Object.assign(p, {
    setUntargetable: noop, getSpellbook: () => ({ getInterfaceId: () => 218 }), getWeapon: () => ({ getCategory: () => 0 }), setLocation: to => p.moveTo(to),
  });
  const inventory = p.getInventory(), equipment = p.getEquipment();
  inventory.refreshItems = noop;
  const walks = [];
  const queue = { reset() { return queue; }, setBlockMovement() { return queue; }, addCheckpoint: (...args) => walks.push(args), addStep: noop,
    requestWalk: (to, run) => walks.push([to, run]) };
  p.getMovementQueue = () => queue;
  p.getEquipment = () => Object.assign(equipment, { refreshItems: noop });
  return { p, walks };
}

test('Sins mausoleum cutscene follows capture 1637: fade, cutscene copy, actors, Well?, back at 3704,3188', () => {
  const h = harness('SinsOfTheFather', null, { realObjects: true }), { p, walks } = scenePlayer();
  h.quest.setStage(p, 50);
  p.moveTo(new core.Location(3704, 3189, 0));
  const unlock = h.namedObjects.get('Mausoleum door').Unlock;
  unlock({ player: p, objectId: 39519 });
  const sums = uid => Number(p.log.filter(row => row[0] === 'text' && row[1] === uid).at(-1)?.[2]);
  const rowSums = [26, 27, 28, 29, 30].map(c => sums((665 << 16) | c));
  const colSums = [19, 20, 21, 22, 23].map(c => sums((665 << 16) | c));
  let solution = -1;
  const search = (row, mask) => {
    if (solution >= 0) return;
    if (row === 5) {
      const cols = [0, 1, 2, 3, 4].map(c => [0, 1, 2, 3, 4].filter(r => mask & (1 << (r * 5 + c))).reduce((t, r) => t + r + 1, 0));
      if (cols.every((v, i) => v === colSums[i])) solution = mask;
      return;
    }
    for (let pattern = 0; pattern < 32; pattern++) {
      const value = [0, 1, 2, 3, 4].filter(c => pattern & (1 << c)).reduce((t, c) => t + c + 1, 0);
      if (value === rowSums[row]) search(row + 1, mask | (pattern << (row * 5)));
    }
  };
  search(0, 0);
  const lines = [];
  (h.events['npc-dialogue:start'] ??= []).push(() => {});
  const click = slot => tombButton(h)({ player: p, buttonId: (665 << 16) | 32, slot, handled: false });
  p.log.length = 0;
  for (let i = 0; i < 25; i++) if (solution & (1 << i)) click(i);
  assert.equal(h.quest.getStage(p), 52);
  assert.ok(p.log.some(row => row[0] === 'sendSound' && row[1] === 2419), 'solve sound 2419');
  assert.notEqual(p.varbits.get(542), 1, 'cutscene_status waits two ticks');
  h.tick(2);
  assert.equal(p.varbits.get(542), 1, '+2: cutscene_status');
  assert.equal(p.varbits.get(4606), 1, '+2: fov_clamp');
  assert.ok(p.log.some(row => row[0] === 'sendSong' && row[1] === 665), '+2: Lament for the Hallowed');
  const before = p.getLocation();
  h.tick(1);
  const copy = p.getLocation();
  assert.ok(copy.getX() !== before.getX() || copy.getY() !== before.getY(), '+3: the player is in the graveyard copy');
  h.tick(1);
  const ids = h.npcs.filter(npc => !npc.removed).map(npc => npc.getId?.() ?? npc.id);
  assert.ok(ids.includes(9539) && ids.includes(9575), '+4: Safalaan and Vanescula cutscene actors');
  assert.ok(p.log.some(row => row[0] === 'sendCameraMoveTo'), '+4: camera');
  assert.ok(walks.some(([to, run]) => run === false && to.getY() - copy.getY() === 4), '+4: the player walks (not runs) four tiles into the tomb');
  const actor = id => h.npcs.find(npc => (npc.getId?.() ?? npc.id) === id);
  h.tick(1);
  h.tick(1);
  assert.equal(actor(9539).walkingTo, undefined, 'Safalaan waits until +7');
  h.tick(1);
  assert.ok(actor(9539).walkingTo, '+7: Safalaan walks in');
  assert.equal(actor(9575).walkingTo, undefined, 'Vanescula waits until +9');
  h.tick(2);
  assert.ok(actor(9575).walkingTo, '+9: Vanescula follows');
  h.tick(6);
  assert.notEqual(p.text, 'Well?', 'not yet at +15');
  h.tick(1);
  assert.equal(p.text, 'Well?', '+16: Safalaan asks "Well?"');

  const line = (speaker, text) => { const event = { player: p, step: { type: 'line', speaker, text }, text }; h.emit('npc-dialogue:line', event); return event; };
  assert.equal(line('Safalaan Hallow', 'Well?').speakerId, 9539, 'Safalaan speaks with his cutscene head');
  assert.equal(line('Vanescula Drakan', 'The powers of an icyene, yes.').speakerId, 9575);
  const inform = line('Safalaan Hallow', 'Blurite Rock, I need some time to think over what we have discovered here. Please, inform the others for me.');
  assert.equal(inform.after, undefined, 'informing the others is not yet 54');
  const last = line('Safalaan Hallow', 'Now, both of you leave. I need some time alone.');
  assert.equal(h.quest.getStage(p), 52, 'still 52 while the chain is built');
  last.before();
  assert.equal(h.quest.getStage(p), 54, '54 as "Of course." is continued and this line opens (capture 1637 tick 3749)');
  let removals = 0;
  const packet = p.getPacketSender();
  packet.getChatboxGroupId = () => 229;
  packet.closeInterface = group => { if (group === 229) removals++; return packet; };
  last.after();
  assert.equal(p.varbits.get(542), 1, 'still in the cutscene while the screen fades');
  h.tick(2);
  assert.equal(p.varbits.get(542), 0, 'cutscene_status off');
  assert.equal(p.varbits.get(4606), 0, 'fov_clamp off');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [3704, 3188, 0], 'back on the real map at 3704,3188');
  assert.ok(h.npcs.filter(npc => [9539, 9575].includes(npc.getId?.() ?? npc.id)).every(npc => npc.removed), 'the actors go with the copy');
  assert.equal(removals, 0, 'the empty chatbox stays until the fade in');
  h.tick(3);
  assert.equal(removals, 1, 'the empty chatbox closes with the fade in (tick 3755)');
});

test('Sins mausoleum fade in leaves a talk the player started after the return alone', () => {
  const h = harness('SinsOfTheFather', null, { realObjects: true }), { p } = scenePlayer();
  h.quest.setStage(p, 52);
  p.moveTo(new core.Location(3704, 3189, 0));
  h.namedObjects.get('Mausoleum door').Open({ player: p, objectId: 38071, handled: false });
  h.tick(16);
  const last = { player: p, step: { type: 'line', speaker: 'Safalaan Hallow' }, text: 'Now, both of you leave. I need some time alone.' };
  h.emit('npc-dialogue:line', last);
  last.after();
  h.tick(2);
  assert.equal(p.varbits.get(542), 0, 'back on the real map');
  let closes = 0;
  const packet = p.getPacketSender();
  packet.getChatboxGroupId = () => 229;
  packet.closeInterface = () => { closes++; return packet; };
  // The player talks to someone as soon as the controls are back.
  runtime.startDialogue(h.api, p, { npcId: N.SAFALAAN_HALLOW_2 }, [{ npc: ['Hello again.'] }]);
  const talking = p.manager.getCurrent();
  assert.ok(talking, 'a new talk is showing');
  h.tick(3);
  assert.equal(closes, 0, 'the fade in does not close a talk opened since the return');
  assert.equal(p.manager.getCurrent(), talking, 'and the talk is still there');
});

test('Sins mausoleum cutscene ends if its talk is closed early, and the open door plays it again (Ours)', () => {
  const h = harness('SinsOfTheFather', null, { realObjects: true }), { p } = scenePlayer();
  h.quest.setStage(p, 52);
  p.moveTo(new core.Location(3704, 3189, 0));
  const open = () => h.namedObjects.get('Mausoleum door').Open({ player: p, objectId: 38071, handled: false });
  assert.equal(open(), true, 'stage 52: the open door plays the cutscene');
  h.tick(16);
  assert.equal(p.text, 'Well?');
  assert.equal(p.varbits.get(542), 1);
  p.manager.reset(); // Esc on the chat modal
  h.tick(2);
  assert.equal(p.varbits.get(542), 1, 'the scene fades out first');
  h.tick(2);
  assert.equal(p.varbits.get(542), 0, 'the scene ends instead of holding the player in the copy');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3704, 3188]);
  assert.equal(h.quest.getStage(p), 52, 'the talk was not finished: still 52');
  assert.equal(open(), true, 'and the door plays it again');
  h.tick(3);
  assert.equal(p.varbits.get(542), 1);
});

// The finale up to this line plays for real in sins-finale.test.cjs.
test('Sins finale reaches 138 and grants the experience tome once', () => {
  const h = harness('SinsOfTheFather'), p = player();
  h.quest.setStage(p, 136);
  h.action(p, N.IVAN_STROM, 'epguG1');
  assert.equal(h.quest.getStage(p), 138);
  assert.equal(p.varbits.get(7255), 138);
  assert.equal(p.items.get(TOME_OF_EXPERIENCE), 1);
  h.action(p, N.IVAN_STROM, 'epguG1');
  assert.equal(p.items.get(TOME_OF_EXPERIENCE), 1, 'completion cannot pay the tome twice');
});


test('Sins tome mirrors the captured chapter varbits', () => {
  const h = harness('SinsOfTheFather'), p = player();
  h.quest.setStage(p, 138);
  p.items.set(TOME_OF_EXPERIENCE, 1);
  const tome = p.getInventory().get(0);
  const inventoryGet = p.getInventory().get.bind(p.getInventory());
  p.getInventory().get = slot => (slot === 0 ? tome : inventoryGet(slot));
  p.getInventory().getItems = () => [p.getInventory().get(0)];
  const boxes = [];
  h.events['xpreward:open'] = [event => boxes.push(event.onConfirm(core.Skill.THIEVING, 'Thieving'))];
  // Game lines and typed lines in one ordered list.
  const chat = [];
  const sendMessage = p.sendMessage;
  p.sendMessage = text => { chat.push(['game', text]); sendMessage(text); };
  const packet = p.getPacketSender();
  packet.sendTypedMessage = (type, text) => { chat.push([type, text]); return packet; };
  const read = () => h.namedItemActions.get('Tome of Experience').Read({
    player: p, itemId: TOME_OF_EXPERIENCE, item: tome, slot: 0,
  });

  read();
  assert.equal(p.varbits.get(10346), 1, 'capture 1637: first chapter is myq5_xp_reward 1');
  assert.equal(p.varbits.get(14611), 0);
  read();
  assert.equal(p.varbits.get(10346), 2);
  read();
  assert.equal(p.varbits.get(10346), 3);
  assert.equal(p.varbits.get(14611), 0);
  read();
  assert.equal(p.varbits.get(10346), 3);
  assert.equal(p.varbits.get(14611), 1, 'capture 1637: fourth chapter starts myq5_bonus_xp_reward 1');
  read();
  assert.equal(p.varbits.get(14611), 2);
  read();
  assert.equal(p.varbits.get(14611), 3);
  assert.equal(p.items.get(TOME_OF_EXPERIENCE), 0, 'the sixth chapter consumes the tome');
  // rsprox 226/01637.txt:137520-137521 and 138011: the chat line and the box, and the last chapter's crumble.
  assert.equal(boxes[0], 'You read a fascinating chapter and earn some experience!<br>You have been awarded 15,000 Thieving experience!');
  assert.equal(boxes.at(-1), 'You read a fascinating chapter and earn some experience!<br>You have been awarded 15,000 Thieving experience!<br>The book crumbles into a dust cloud of knowledge.');
  assert.ok(p.messages.includes('You have been awarded 15,000 Thieving experience!'), JSON.stringify(p.messages));
  // The box's own mesbox line is the xpreward plugin's message box (this stand-in only takes its text).
  assert.deepEqual(chat.map(([type]) => type), Array(6).fill('game'));
  assert.equal(chat.at(-1)[1], 'You have been awarded 15,000 Thieving experience!<br>The book crumbles into a dust cloud of knowledge.');

  const restored = player();
  h.quest.setStage(restored, 138);
  restored.attrs.set('quest.sins_of_the_father.tome-chapters', 4);
  h.hooks.onPlayerLogin[0]({ player: restored });
  assert.equal(restored.varbits.get(10346), 3, 'login restores the first three chapters');
  assert.equal(restored.varbits.get(14611), 1, 'login restores the bonus chapter');
});


test('Sins migrates every legacy overlapping stage once and leaves native saves alone', () => {
  const legacy = [
    [20, 6], [100, 36], [130, 54], [300, 138],
  ];
  for (const [oldStage, nativeStage] of legacy) {
    const h = harness('SinsOfTheFather'), p = player();
    p.attrs.set('quest.sins_of_the_father.stage', oldStage);
    h.hooks.onPlayerLogin[0]({ player: p });
    assert.equal(h.quest.getStage(p), nativeStage, `legacy ${oldStage} maps to ${nativeStage}`);
    assert.equal(p.attrs.get('sins-of-the-father:schema'), 3);
  }
  const oldComplete = harness('SinsOfTheFather'), done = player();
  done.attrs.set('quest.sins_of_the_father.stage', 300);
  done.attrs.set('quest.points', 7);
  oldComplete.hooks.onPlayerLogin[0]({ player: done });
  assert.equal(oldComplete.quest.getStage(done), 138);
  assert.equal(done.attrs.get('quest.points'), 7, 'old completion does not pay quest points again');
  assert.equal(done.items.get(24690) ?? 0, 0, 'old completion does not grant a second tome');

  const h = harness('SinsOfTheFather'), fresh = player();
  h.quest.setStage(fresh, 20); // real native transition writes the schema marker
  assert.equal(fresh.attrs.get('sins-of-the-father:schema'), 3);
  h.hooks.onPlayerLogin[0]({ player: fresh });
  assert.equal(h.quest.getStage(fresh), 20, 'native stage 20 is not reinterpreted as Hameln');
});

test('Children migrates old completed 22 to 24 without paying rewards twice', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  p.attrs.set('quest.children_of_the_sun.stage', 22);
  p.attrs.set('quest.points', 5);
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.equal(h.quest.getStage(p), 24);
  assert.equal(h.quest.isComplete(p), true);
  assert.equal(p.attrs.get('quest.points'), 5, 'migration does not award quest points again');
  assert.equal(p.varbits.get(9645), 2);
  assert.equal(p.varbits.get(9652), 1, 'a finished save still at 0 gains the completion first-travel bit');

  const fresh = player();
  h.quest.setStage(fresh, 22); // native transition writes the schema marker
  assert.equal(fresh.attrs.get('children-of-the-sun:schema'), 2);
  h.hooks.onPlayerLogin[0]({ player: fresh });
  assert.equal(h.quest.getStage(fresh), 22, 'fresh native 22 stays Itzla-left, not complete');
  assert.equal(h.quest.isComplete(fresh), false);
  assert.equal(fresh.varbits.get(9652) ?? 0, 0, 'an unfinished quest does not set the first-travel bit');

  const travelled = player();
  travelled.attrs.set('quest.children_of_the_sun.stage', 24);
  travelled.attrs.set('children-of-the-sun:schema', 2);
  travelled.varbits.set(9652, 3);
  h.hooks.onPlayerLogin[0]({ player: travelled });
  assert.equal(travelled.varbits.get(9652), 3, 'login does not rewind a first trip already underway');
});

test('Children cell scene places captured actors, walks Itzla and recovers on relog', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  h.quest.setStage(p, 16);
  h.action(p, N.SERGEANT_TOBYN, 'D5boc3');
  assert.equal(h.quest.getStage(p), 18);
  h.tick(2); // the cell appears behind the fade (capture 1637 ticks 8100-8102)
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [3204, 3473, 2]);
  const bandit = h.npcs.find(npc => npc.getId() === N.BANDIT_20);
  assert.ok(bandit, 'the captured cell bandit is spawned');
  assert.deepEqual([bandit.getLocation().getX(), bandit.getLocation().getY()], [3201, 3470]);
  const itzla = h.npcs.find(npc => npc.getId() === N.PRINCE_ITZLA_ARKAN_2);
  assert.ok(itzla);
  h.tick(4); // the gate opens three ticks in (rsprox.com fd0123f7 t657-661)
  assert.deepEqual([itzla.getLocation().getX(), itzla.getLocation().getY()], [3204, 3470], 'Itzla walks to the bars');

  const relog = player();
  relog.attrs.set('quest.children_of_the_sun.stage', 18);
  relog.attrs.set('children-of-the-sun:schema', 2);
  h.hooks.onPlayerLogin[0]({ player: relog });
  assert.ok(h.npcs.some(npc => npc.getId() === N.SERGEANT_TOBYN && !npc.removed && npc.getOwner() === relog), 'relogging in 18 restores an interactive roof Tobyn');
  assert.ok(!h.npcs.some(npc => npc.getId() === N.BANDIT_20 && !npc.removed && npc.getOwner() === relog), 'login does not trap the player with non-interactive cutscene actors');

  h.action(p, N.SERGEANT_TOBYN, '4aa1xN');
  assert.equal(h.quest.getStage(p), 20);
  h.tick(2);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [3203, 3474, 2]);
  h.tick(1);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [3203, 3474, 2]);
  assert.ok(!h.npcs.some(npc => npc.getId() === N.BANDIT_20 && !npc.removed && npc.getOwner?.() === p));
  h.action(p, N.SERGEANT_TOBYN, 'VS01WH');
  h.tick(3); // rsprox.com fd0123f7 t826-829
  assert.equal(h.quest.getStage(p), 22);
});

test('Children interrupted final dialogue resumes through an interactive roof NPC at each saved checkpoint', t => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const nativeEvents = new WeakMap(), emit = PluginManager.emitCustomEvent;
  t.mock.method(PluginManager, 'emitCustomEvent', (name, event) => {
    if (name === 'interface:closed') return nativeEvents.get(event.player)?.emit(name, event);
    return emit.call(PluginManager, name, event);
  });
  for (const checkpoint of [16, 18, 20, 22]) {
    const frames = [], channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
      send: frame => { frames.push(Buffer.from(frame)); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
    const h = harness('ChildrenOfTheSun', 'Children of the Sun', { nativeNpcs: true });
    let p = new Player(new PlayerSession(channel));
    p.setIndex(nextIndex++); p.setUsername('ChildrenResume'); p.setRegistered(true);
    p.manager = p.getDialogueManager();
    nativeEvents.set(p, h);
    t.after(() => { h.logout(p); p.closeInterruptibleInterfaces(); p.setRegistered(false); h.tasks.forEach(task => task.stop()); });
    h.quest.setStage(p, 16);
    p.moveTo(new core.Location(3203, 3474, 2));
    h.login(p);
    h.talk(p, N.SERGEANT_TOBYN);
    h.continueUntil(p, () => h.quest.getStage(p) === checkpoint, 400, { ticks: true });
    if (checkpoint !== 20) h.tick(2);
    p.closeInterruptibleInterfaces(); // The ordinary walk handler uses this native close path.
    assert.equal(p.manager.isActive(), false);
    if (checkpoint !== 20) h.tick(1); // Normal page transitions settle before interruption recovery.
    if (checkpoint === 20 || checkpoint === 22) {
      const saved = [p.getAttribute('quest.children_of_the_sun.stage'), p.getAttribute('children-of-the-sun:schema')];
      const oldActors = h.npcs.filter(npc => npc.getOwner() === p);
      if (checkpoint === 22) p.moveTo(new core.Location(3210, 3424, 0));
      require('../dist/game/model/areas/AreaManager').AreaManager.process(p);
      const savedLocation = p.getLocation().clone();
      h.logout(p);
      p.setRegistered(false);
      assert.ok(oldActors.every(npc => !npc.isRegistered()), 'logout removes the old scene actors');
      p = new Player(new PlayerSession(channel));
      p.setIndex(nextIndex++); p.setUsername('ChildrenResume'); p.setRegistered(true);
      p.manager = p.getDialogueManager();
      nativeEvents.set(p, h);
      p.setAttribute('quest.children_of_the_sun.stage', saved[0]);
      p.setAttribute('children-of-the-sun:schema', saved[1]);
      p.moveTo(savedLocation);
      h.login(p);
      assert.equal(h.quest.getStage(p), checkpoint, 'login preserves the earned native checkpoint');
      if (checkpoint === 20) assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [3203, 3474, 2], 'immediate logout never saves a raw instance island tile');
      assert.ok(h.npcs.some(npc => npc.getOwner() === p && npc.isRegistered()), 'login creates replacement quest actors');
    }
    if (checkpoint !== 20) p.moveTo(new core.Location(3203, 3474, 2));
    const tobyn = h.npcs.find(npc => !npc.removed && npc.getOwner() === p && npc.getLocation().getZ() === 2
      && [N.SERGEANT_TOBYN, N.SERGEANT_TOBYN_2].includes(npc.getId()));
    assert.ok(tobyn, `a roof Tobyn survives interruption at ${checkpoint}`);
    assert.ok(tobyn.getCurrentDefinition(p).getActions().some(action => /^talk-to$/i.test(action ?? '')),
      `checkpoint ${checkpoint} Tobyn ${tobyn.getId()}/${tobyn.getContentId(p)} actions ${JSON.stringify(tobyn.getCurrentDefinition(p).getActions())}`);
    // Talk-to as the client sends it: the quest's own hook plays its talks, from where the quest was left.
    const talkTo = { player: p, npc: tobyn, npcId: tobyn.getContentId(p), clickType: 1, handled: false };
    talkTo.definition = core.NpcDefinition.forId(talkTo.npcId);
    talkTo.clickType = talkTo.definition.getActions().findIndex(action => /^talk-to$/i.test(action ?? '')) + 1;
    // As registerNpcActions dispatches it: by name and action, handled unless the handler returns false.
    const talkHandler = h.namedNpcs.get(talkTo.definition.getName())?.[talkTo.definition.getActions()[talkTo.clickType - 1]];
    if (talkHandler && talkHandler(talkTo) !== false) talkTo.handled = true;
    assert.equal(talkTo.handled, true, `the quest plays Tobyn's talk at ${checkpoint}`);
    assert.equal(p.manager.isActive(), true);
    h.continueUntil(p, () => h.quest.isComplete(p), 400, { ticks: true });
    assert.equal(h.quest.getStage(p), 24, `checkpoint ${checkpoint} resumes to completion`);
    assert.equal(p.getAttribute('quest.points'), 1);
    assert.equal(p.getSession().flushPackets(), true);
    assert.ok(frames.length > 0, 'the real packet sender presented the dialogue and quest completion');
    if (checkpoint === 20) {
      const legacy = new Player(new PlayerSession(channel));
      legacy.setIndex(nextIndex++); legacy.setUsername('ChildrenLegacyExit'); legacy.setRegistered(true);
      legacy.setAttribute('quest.children_of_the_sun.stage', 20);
      legacy.setAttribute('children-of-the-sun:schema', 2);
      legacy.moveTo(new core.Location(10172, 3399, 2));
      t.after(() => { h.logout(legacy); legacy.setRegistered(false); });
      h.login(legacy);
      assert.equal(h.quest.getStage(legacy), 20, 'a previously stranded save retains its earned stage');
      assert.deepEqual([legacy.getLocation().getX(), legacy.getLocation().getY(), legacy.getLocation().getZ()], [3203, 3474, 2]);
      assert.equal(Number(legacy.getAttribute('quest.points') ?? 0), 0, 'login recovery grants no duplicate reward');
    }
  }
});

test('Children captured cell cutaways are personal and restore base scenery on exit, logout and login recovery', t => {
  const { ObjectManager, MapObjects, ObjectDefinition, RegionManager, Location, World } = core;
  ObjectDefinition.init();
  const h = harness('ChildrenOfTheSun', null, { realObjects: true }), p = player(), other = player();
  for (const who of [p, other]) {
    who.getSession = () => ({ isTileInScene: () => true });
    who.getRights = () => core.PlayerRights.NONE;
  }
  t.mock.method(World, 'forEachNetworkPlayer', callback => { callback(p); callback(other); });
  t.after(() => h.logout(p));
  const wall = new Location(3207, 3471, 2);
  const original = MapObjects.getType(wall, 0, null);
  assert.equal(original.getId(), 23818, 'native foreground wall from the captured cell');
  const clipping = RegionManager.getClipping(wall.getX(), wall.getY(), wall.getZ(), null);
  const removedBefore = [...World.getRemovedObjects()];
  const owned = () => World.getObjects().filter(object => object.getOwner() === p);
  const enter = () => {
    h.quest.setStage(p, 16);
    h.action(p, N.SERGEANT_TOBYN, 'D5boc3');
    h.tick(2);
    assert.equal(owned().length, 7);
    assert.equal(MapObjects.getPrivateArea(p, 44066, wall).getId(), 44066);
    assert.equal(MapObjects.getPrivateArea(other, 44066, wall), null, 'another player cannot resolve the cutaway');
    h.tick(3);
    assert.equal(owned().length, 8, 'the gate swings to its captured second position');
    const gate = owned().find(object => object.getId() === 50053);
    assert.deepEqual([gate.getLocation().getX(), gate.getLocation().getY(), gate.getFace()], [3205, 3472, 2]);
    assert.equal(RegionManager.getClipping(wall.getX(), wall.getY(), wall.getZ(), null), clipping, 'personal scene never changes shared clipping');
    assert.ok(!other.log.some(row => row[0] === 'sendObject' && row[1].getOwner() === p));
    ObjectManager.onRegionChange(p, 3200, 3456);
    assert.ok(p.log.some(row => row[0] === 'sendObject' && row[1].getOwner() === p), 'region reload replays the personal cutaways');
  };
  const restored = () => {
    assert.equal(owned().length, 0);
    assert.equal(MapObjects.getPrivateArea(p, 44066, wall), null);
    assert.equal(MapObjects.getType(wall, 0, null), original);
    assert.equal(RegionManager.getClipping(wall.getX(), wall.getY(), wall.getZ(), null), clipping);
    assert.ok(p.log.some(row => row[0] === 'sendObject' && row[1] === original), 'base wall is explicitly restored to its owner');
    assert.deepEqual([...World.getRemovedObjects()], removedBefore, 'cleanup leaves no map-removal marker');
    const replayStart = p.log.length;
    ObjectManager.onRegionChange(p, 3200, 3456);
    const replay = p.log.slice(replayStart);
    assert.ok(!replay.some(row => ['sendObjectRemoval', 'sendObject'].includes(row[0]) && row[1].getOwner() === p), 'later region loads do not hide or replay removed scene objects');
  };
  enter();
  h.action(p, N.SERGEANT_TOBYN, '4aa1xN'); h.tick(2); restored();
  enter(); h.logout(p); restored();
  enter(); h.login(p); restored();
  assert.equal(h.quest.getStage(p), 18, 'interruption recovery preserves earned stage');
});

test('Children deferred interface-close recovery does not cancel a newer cell scene', () => {
  const h = harness('ChildrenOfTheSun'), p = player();
  h.quest.setStage(p, 16);
  h.action(p, N.SERGEANT_TOBYN, 'D5boc3');
  h.tick(2);
  h.emit('interface:closed', { player: p, interfaceId: 231 });
  h.action(p, N.SERGEANT_TOBYN, 'D5boc3');
  h.tick(2);
  const current = h.npcs.findLast(npc => npc.getId() === N.BANDIT_20 && !npc.removed);
  assert.ok(current, 'the newer scene has its bandit');
  h.tick(1);
  assert.equal(current.removed, undefined, 'a stale close belongs to the old scenery generation');
  h.logout(p);
});

test('Sins hideout silver-sickle crate uses the real cache 32575 Search handler', () => {
  const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
  const { MapObjects } = core;
  ObjectDefinition.init();
  CacheRegionManager.loadMapFiles(3597, 9615, true);
  const crateTile = new core.Location(3597, 9615, 0);
  assert.equal(MapObjects.get(32575, crateTile, null)?.getId(), 32575, 'real cache places Crate 32575 at 3597,9615');
  assert.equal(MapObjects.get(17987, crateTile, null), null, 'wrong crate 17987 is not at the hideout tile');
  assert.ok((ObjectDefinition.forId(32575)?.getInteractions?.() || []).includes('Search'), '32575 exposes normal Search');

  const h = harness('SinsOfTheFather'), p = player();
  h.quest.setStage(p, 114);
  h.hooks.onPlayerLogin[0]({ player: p });
  const search = { player: p, objectId: 32575, location: { x: 3597, y: 9615, z: 0 }, handled: false };
  h.hooks.onObjectInteraction.at(-1)(search);
  assert.equal(search.handled, true);
  assert.equal(p.items.get(2963), 1, 'normal Search gives exactly one silver sickle (b)');
  assert.equal(p.text, 'You take a blessed silver sickle from the crate.', 'captured item box (1140 t21880)');
  const again = { player: p, objectId: 32575, location: { x: 3597, y: 9615, z: 0 }, handled: false };
  h.hooks.onObjectInteraction.at(-1)(again);
  assert.equal(p.items.get(2963), 1, 'searching again never duplicates the sickle');

  const low = harness('SinsOfTheFather'), q = player();
  low.quest.setStage(q, 113);
  low.hooks.onPlayerLogin[0]({ player: q });
  const early = { player: q, objectId: 32575, location: { x: 3597, y: 9615, z: 0 }, handled: false };
  low.hooks.onObjectInteraction.at(-1)(early);
  assert.equal(early.handled, false, 'pre-logs crate is not handled');
  assert.equal(q.items.get(2963) ?? 0, 0, 'pre-logs crate grants nothing');
});

test('Sins stage-dependent route objects are per-player, not global', () => {
  const h = harness('SinsOfTheFather');
  const late = player();
  const early = player();
  const doorOverlay = (p, id) => h.objects.filter((object) =>
    object.getOwner() === p && object.getId() === id && object.getLocation().getX() === 3704);

  h.quest.setStage(late, 120); // mausoleum opened for the late player
  h.login(late);
  assert.equal(doorOverlay(late, 38071).length, 1, 'late player sees their open door');

  h.quest.setStage(early, 50); // actionable closed door for the early player
  h.login(early);
  assert.equal(doorOverlay(early, 38070).length, 1, 'early player gets their own Unlock door');
  assert.equal(doorOverlay(late, 38071).length, 1, 'early login must not remove the late player\'s overlay');
  assert.equal(h.objects.filter((object) => object.getOwner() === null && [38070, 38071].includes(object.getId())).length, 0,
    'no global mausoleum door may be installed by a single player');

  h.quest.setStage(early, 120);
  h.login(early);
  assert.equal(doorOverlay(early, 38071).length, 1, 'the second player gets their own open door');
  assert.equal(doorOverlay(early, 38070).length, 0);
  assert.equal(doorOverlay(late, 38071).length, 1, 'the first player keeps theirs');

  h.logout(late);
  assert.equal(doorOverlay(late, 38071).length, 0, 'logout removes the owner overlay');
  assert.equal(doorOverlay(early, 38071).length, 1, 'the other player keeps their overlay');
});

test('Children replay sends the captured delegation, eavesdrop and cell cameras with resets', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  const moves = () => p.log.filter(row => row[0] === 'sendCameraMoveTo');
  const resets = () => p.log.filter(row => row[0] === 'sendCameraReset').length;
  h.quest.setStage(p, 4);
  h.action(p, N.ALINA, 'wltzqo');
  h.tick(3);
  assert.ok(moves().some(row => row[1] === 3213 && row[2] === 3433 && row[3] === 460), 'delegation camera');
  h.action(p, N.ALINA, '-vBZ7r');
  h.tick(1);
  assert.ok(moves().some(row => row[1] === 3216 && row[2] === 3434 && row[3] === 390), 'the shot of the guard leaving the castle');
  h.action(p, N.ALINA, 'P8ojsR');
  h.tick(4);
  assert.ok(moves().some(row => row[1] === 3223 && row[2] === 3434 && row[3] === 390), 'the shot of the guard passing');
  const delegationResets = resets();
  h.action(p, N.ALINA, 'I40DOA');
  h.tick(2);
  assert.ok(resets() > delegationResets, 'the tail\'s fade resets the delegation camera (7805)');

  h.quest.setStage(p, 8);
  h.emit('door:toggle', { player: p, objectId: 50048, location: { x: 3259, y: 3400 }, handled: false });
  h.tick(3);
  assert.ok(moves().some(row => row[1] === 3252 && row[2] === 3396), 'mapped eavesdrop camera');
  const eavesdropResets = resets();
  h.tick(30);
  assert.equal(resets(), eavesdropResets, 'the eavesdrop shot holds while its lines are read');
  h.action(p, N.GUARD_185, 'HrKPFI');
  h.tick(2);
  assert.ok(resets() > eavesdropResets, 'eavesdrop camera resets as the player is let out');

  h.quest.setStage(p, 14);
  h.action(p, N.SERGEANT_TOBYN, 'PiLgte');
  h.tick(15);
  assert.ok(!moves().some(row => row[1] === 3207 && row[2] === 3471), 'escorting to the roof does not start the cell camera');
  h.action(p, N.SERGEANT_TOBYN, 'D5boc3');
  h.tick(3);
  assert.ok(moves().some(row => row[1] === 3207 && row[2] === 3471 && row[3] === 311), 'cell camera');
  const cellResets = resets();
  h.tick(60);
  assert.equal(resets(), cellResets, 'the cell shot holds while its lines are read');
  h.action(p, N.SERGEANT_TOBYN, '4aa1xN');
  h.tick(2);
  assert.ok(resets() > cellResets, 'cell camera resets as the cell is left');
});

test('Children camera timeline is cancelled and reset on logout', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  h.quest.setStage(p, 4);
  h.action(p, N.ALINA, 'wltzqo');
  h.tick(3);
  const count = p.log.filter(row => row[0] === 'sendCameraMoveTo').length;
  h.hooks.onPlayerLogout[0]({ player: p });
  assert.ok(p.log.some(row => row[0] === 'sendCameraReset'));
  h.tick(60);
  assert.equal(p.log.filter(row => row[0] === 'sendCameraMoveTo').length, count);
});


test('Sins anchors are per-player personal overlays, resynced after region load and removed only for their owner', () => {
  const h = harness('SinsOfTheFather');
  const a = player(), b = player();
  h.quest.setStage(a, 8);
  h.quest.setStage(b, 8);
  h.worldPlayers.push(a, b);
  h.hooks.onPlayerLogin[0]({ player: a });
  h.hooks.onPlayerLogin[0]({ player: b });
  const barrels = () => h.objects.filter(object => object.getId() === 37980);
  assert.equal(barrels().length, 2, 'each player gets their own barrel overlay');
  assert.deepEqual(new Set(barrels().map(object => object.getOwner())), new Set([a, b]));
  assert.ok(barrels().every(object => object.getOwner()), 'anchors are owner-only, not global');

  assert.ok(h.hooks.onRegionLoaded?.length, 'quest listens for real region loads');
  h.hooks.onRegionLoaded[0]({ regionId: 12345, absX: 3749, absY: 3290 });
  assert.equal(barrels().length, 2, 'region load resync does not duplicate owner objects');
  assert.deepEqual(new Set(barrels().map(object => object.getOwner())), new Set([a, b]));

  h.hooks.onPlayerLogout[0]({ player: a });
  assert.equal(barrels().length, 1, 'logout removes only that player anchor');
  assert.equal(barrels()[0].getOwner(), b);
});

test('Children tail follows the collision-valid captured route to the door and only then finishes', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  h.quest.setStage(p, 4);
  h.action(p, N.ALINA, 'r2Pt3E');
  h.tick(5); // the opening fade: one who is moved out of it leaves the tail
  assert.equal(h.quest.getStage(p), 6);
  const guard = () => h.npcs.find(npc => npc.getId() === N.GUARD_185 && !npc.removed);
  assert.ok(guard());
  let finishedEarly = false;
  for (let tick = 0; tick < 700; tick++) {
    const before = guard();
    if (!before) break;
    p.moveTo(new core.Location(before.getLocation().getX(), before.getLocation().getY() - 10, 0));
    h.hooks.onPlayerProcess[0]({ player: p });
    const after = guard();
    if (!after) break;
    if (h.quest.getStage(p) === 8 && (after.getLocation().getX() !== 3259 || after.getLocation().getY() !== 3400)) finishedEarly = true;
    if (h.quest.getStage(p) === 8) break;
  }
  assert.equal(h.quest.getStage(p), 8, 'tail completed (not stuck at 3248,3391)');
  assert.equal(finishedEarly, false, 'tail does not finish at an early tile');
  assert.deepEqual([guard().getLocation().getX(), guard().getLocation().getY()], [3259, 3400], 'guard reaches the captured door approach');

  const door = { player: p, objectId: 50048, location: { x: 3259, y: 3400 }, handled: false };
  h.emit('door:toggle', door);
  assert.equal(door.handled, true, 'the bandit door cutscene is claimed after the real tail');
  assert.ok(!h.npcs.some(npc => npc.getId() === N.ALINA && !npc.removed), 'Alina has left the square');
  h.tick(2);
  assert.equal(guard(), undefined, 'the door guard goes in behind the fade');
  h.tick(6);
  assert.ok(p.manager.getCurrent(), 'the eavesdrop plays with no door click (1637 tick 7966)');
  assert.ok(p.log.some(row => row[0] === 'sendSong' && row[1] === 774));
});

test('Children house door replays an automatic eavesdrop that was closed early', () => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun'), p = player();
  h.quest.setStage(p, 4);
  h.action(p, N.ALINA, 'r2Pt3E');
  h.tick(5); // the opening fade: one who is moved out of it leaves the tail
  const guard = () => h.npcs.find(npc => npc.getId() === N.GUARD_185 && !npc.removed);
  for (let tick = 0; tick < 700 && h.quest.getStage(p) !== 8; tick++) {
    const before = guard();
    if (!before) break;
    p.moveTo(new core.Location(before.getLocation().getX(), before.getLocation().getY() - 10, 0));
    h.hooks.onPlayerProcess[0]({ player: p });
  }
  assert.equal(h.quest.getStage(p), 8);
  h.tick(10);
  assert.ok(p.manager.getCurrent(), 'the automatic eavesdrop is playing');
  const bandits = () => h.npcs.filter(npc => !npc.removed && npc.getOwner?.() === p
    && [N.BANDIT_16, N.BANDIT_17, N.BANDIT_18, N.BANDIT_19].includes(npc.getId())).length;
  assert.ok(bandits() > 0, 'the eavesdrop bandits are in the house');
  p.manager.reset();
  h.emit('interface:closed', { player: p, interfaceId: 231 });
  h.tick(5);
  assert.equal(bandits(), 0, 'closing the eavesdrop early clears its actors');
  const door = { player: p, objectId: 50048, location: { x: 3259, y: 3400 }, handled: false };
  h.emit('door:toggle', door);
  assert.equal(door.handled, true);
  h.tick(12);
  assert.ok(p.manager.getCurrent(), 'the house door plays the eavesdrop again');
  assert.equal(h.quest.getStage(p), 8);
});

test('Children tail advances through native NPC movement without teleport recovery', t => {
  const h = harness('ChildrenOfTheSun', 'Children of the Sun', { nativeNpcs: true }), p = player();
  t.after(() => h.logout(p));
  h.quest.setStage(p, 4);
  h.action(p, N.ALINA, 'r2Pt3E');
  h.tick(5); // the opening fade: one who is moved out of it leaves the tail
  const guard = h.npcs.find(npc => npc.getId() === N.GUARD_185);
  assert.ok(guard);
  const teleports = [];
  let walkedTiles = 0;
  const moveTo = guard.moveTo.bind(guard);
  t.mock.method(guard, 'moveTo', to => {
    teleports.push([guard.getLocation().getX(), guard.getLocation().getY(), to.getX(), to.getY()]);
    return moveTo(to);
  });
  for (let tick = 0; tick < 700 && h.quest.getStage(p) === 6; tick++) {
    // Placement flags clear after the native update pass, before the next world tick.
    guard.setNeedsPlacement(false);
    p.moveTo(guard.getLocation().clone().add(0, -10));
    h.hooks.onPlayerProcess[0]({ player: p });
    const before = guard.getLocation().clone();
    guard.process();
    if (!guard.getLocation().equals(before)) walkedTiles++;
    guard.getUpdateFlag().reset();
  }
  assert.deepEqual(teleports, [], 'the guard walks rather than jumping when a queued step stalls');
  assert.equal(walkedTiles, 86, 'the real mover follows the 86 walk steps in capture 1637');
  assert.equal(h.quest.getStage(p), 8);
  assert.deepEqual([guard.getLocation().getX(), guard.getLocation().getY()], [3259, 3400]);
});


test('Sins barrel owner overlay resolves through runtime MapObjects for its owner only', () => {
  const { GameObject, Location, MapObjects, ObjectManager, ObjectDefinition, PlayerRights, RegionManager } = core;
  ObjectDefinition.init();
  const owner = { getPrivateArea: () => null, getRights: () => PlayerRights.NONE, getPacketSender: () => ({ getVarbit: () => 0 }) };
  const other = { getPrivateArea: () => null, getRights: () => PlayerRights.NONE, getPacketSender: () => ({ getVarbit: () => 0 }) };
  const tile = new Location(3749, 3291, 0);
  RegionManager.loadMapFiles(tile.getX(), tile.getY());
  const definition = ObjectDefinition.forPlayer(37980, owner);
  assert.equal(definition?.id, 37980, 'the current definition keeps the actionable barrel id');
  const object = new GameObject(37980, tile, 10, 0, null).setOwner(owner);
  ObjectManager.register(object, true);
  try {
    assert.equal(MapObjects.getPrivateArea(owner, 37980, tile), object, 'owner click validation finds the personal overlay');
    assert.notEqual(MapObjects.getPrivateArea(other, 37980, tile), object, 'another player cannot resolve the personal overlay');
  } finally {
    ObjectManager.deregister(object, true);
  }
});


test('Sins canonical crypt landing is walkable and reaches Kroy through real collision', () => {
  const { Location, RegionManager } = core;
  RegionManager.init();
  const landing = new Location(3738, 9703, 1);
  assert.equal(RegionManager.blocked(landing, null), false, 'canonical 32637 destination is walkable');
  const arrival = [3728, 9742];
  assert.equal(RegionManager.blocked(new Location(arrival[0], arrival[1], 1), null), false, 'captured Kroy cutscene arrival is walkable');
  const { MapObjects, ObjectDefinition, ObjectManager } = core;
  ObjectDefinition.init();
  RegionManager.loadMapFiles(3728, 9752);
  const gate = MapObjects.get(39512, new Location(3728, 9752, 1), null);
  assert.ok(gate, 'the crypt gate exists');
  RegionManager.removeObjectClipping(gate);
  const goal = [3727, 9759];
  const queue = [arrival];
  const seen = new Set([queue[0].join(',')]);
  let reached = false;
  for (let index = 0; index < queue.length && !reached; index++) {
    const [x, y] = queue[index];
    if (x === goal[0] && y === goal[1]) { reached = true; break; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (seen.has(key) || Math.abs(nx - 3728) > 40 || Math.abs(ny - 9742) > 70) continue;
      if (RegionManager.blocked(new Location(nx, ny, 1), null)) continue;
      if (RegionManager.canMove(x, y, nx, ny, 1, 1, 1, null) === false) continue;
      seen.add(key);
      queue.push([nx, ny]);
    }
  }
  assert.equal(reached, true, 'crypt landing has a real route to the Kroy lab tile');
});

test('Sins mandatory player landings and cache entry objects are valid', () => {
  const { Location, MapObjects, ObjectDefinition, RegionManager } = core;
  ObjectDefinition.init();
  RegionManager.init();
  const landings = [
    [3738, 9703, 1, 'crypt ladder'], [3704, 3191, 0, 'mausoleum inside'],
    [3529, 3169, 0, 'Burgh boat'], [3696, 3199, 0, 'Icyene boat'],
    [3627, 3332, 0, 'Darkmeyer crack exit'], [3627, 3328, 0, 'Meiyerditch crack'],
    [3706, 3187, 0, 'graveyard after the walk and the fight'], [3598, 9613, 0, 'hideout'], [3606, 3215, 0, 'surface at completion'],
    [3666, 3279, 0, 'Slepe rowboat shore'], [3600, 9740, 0, 'laboratory'],
  ];
  for (const [x, y, z, label] of landings) {
    assert.equal(RegionManager.blocked(new Location(x, y, z), null), false, `${label} landing is walkable`);
  }
  RegionManager.loadMapFiles(3727, 3300);
  RegionManager.loadMapFiles(3704, 3190);
  const stairs = MapObjects.get(32637, new Location(3727, 3300, 0), null);
  assert.ok(stairs, 'church crypt stairs object exists');
  assert.ok((ObjectDefinition.forId(32637).getInteractions() || []).includes('Climb-down'), 'stairs offer Climb-down');
  const door = MapObjects.get(39519, new Location(3704, 3190, 0), null);
  assert.ok(door, 'mausoleum door map object exists');
  assert.ok((ObjectDefinition.forId(38070).getInteractions() || []).includes('Unlock'), 'personal closed door offers Unlock');
  assert.ok((ObjectDefinition.forId(38071).getInteractions() || []).includes('Open'), 'personal open door offers Open');
});

test('Sins Carl captured checkpoints form a fully walkable cache route start to crypt end', () => {
  const { Location, MapObjects, RegionManager } = core;
  RegionManager.init();
  assert.ok(RegionManager.getRegion(3748, 3318), 'real cache region is loaded for the LOS test');
  assert.ok(MapObjects.mapObjects.size > 0, 'real map objects are loaded, not an empty mock');
  const points = require('../plugins/quests/quests/Slepe.SinsOfTheFather').CARL_ROUTE.map(({ x, y }) => [x, y]);

  const walkable = (x, y) => !RegionManager.blocked(new Location(x, y, 0), null);
  const segment = (from, to) => {
    const startKey = `${from[0]},${from[1]}`, goalKey = `${to[0]},${to[1]}`;
    const queue = [from], parent = new Map([[startKey, null]]);
    for (let index = 0; index < queue.length; index++) {
      const [x, y] = queue[index];
      if (`${x},${y}` === goalKey) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
        if (parent.has(key) || !walkable(nx, ny)) continue;
        if (RegionManager.canMove(x, y, nx, ny, 0, 1, 1, null) === false) continue;
        parent.set(key, `${x},${y}`);
        queue.push([nx, ny]);
      }
    }
    if (!parent.has(goalKey)) return null;
    const path = [];
    for (let key = goalKey; key && key !== startKey; key = parent.get(key)) {
      const [x, y] = key.split(',').map(Number);
      path.push([x, y]);
    }
    return path.reverse();
  };
  let steps = 0;
  for (let index = 1; index < points.length; index++) {
    const path = segment(points[index - 1], points[index]);
    assert.ok(path, `Carl segment ${points[index - 1]} → ${points[index]} connects`);
    for (const [x, y] of path) {
      assert.equal(walkable(x, y), true, `Carl step (${x},${y}) is walkable`);
      steps++;
    }
  }
  assert.ok(steps > 100, 'the expanded Carl route covers the full captured walk');
  assert.deepEqual(points[points.length - 1], [3728, 3302], 'route ends where the capture starts the eavesdrop');
});


test('Sins all captured Carl look-backs hide their captured player pose by edge LOS', () => {
  const { RegionManager } = core;
  RegionManager.init();
  const blocked = (from, to) => {
    const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
    let previous = { x: from[0], y: from[1] };
    for (let step = 1; step <= steps; step++) {
      const x = Math.round(from[0] + (to[0] - from[0]) * step / steps);
      const y = Math.round(from[1] + (to[1] - from[1]) * step / steps);
      if (RegionManager.canMove(previous.x, previous.y, x, y, 0, 1, 1, null) === false) return true;
      previous = { x, y };
    }
    return false;
  };
  const windows = [
    { npc: [3748, 3318], player: [3751, 3315], facing: [0, -1] },
    { npc: [3734, 3328], player: [3740, 3324], facing: [1, 0] },
    { npc: [3714, 3328], player: [3718, 3325], facing: [1, 0] },
    { npc: [3702, 3319], player: [3700, 3323], facing: [0, 1] },
    { npc: [3722, 3317], player: [3719, 3312], facing: [-1, 0] },
  ];
  for (const window of windows) {
    const dx = window.player[0] - window.npc[0], dy = window.player[1] - window.npc[1];
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    assert.ok(distance > 1 && distance <= 10, `captured hide ${window.player} is inside Carl range`);
    assert.ok(window.facing[0] * dx + window.facing[1] * dy > 0, 'captured hide is in the look-back cone');
    assert.equal(blocked(window.npc, window.player), true, `cache wall/edge hides ${window.player}`);
  }
});


test('Sins disguise chest returns only missing noble pieces with capacity and ownership checks', () => {
  const { ObjectDefinition, MapObjects, Location } = core;
  ObjectDefinition.init();
  assert.ok((ObjectDefinition.forId(37986).getInteractions() || []).includes('Open'), 'cache closed chest has Open');
  assert.ok((ObjectDefinition.forId(37987).getInteractions() || []).includes('Search'), 'cache open chest has Search');
  assert.ok(MapObjects.get(37986, new Location(3600, 9617, 0), null), 'hideout closed chest is a real map object');
  const h = harness('SinsOfTheFather'), p = player();
  h.quest.setStage(p, 86);
  assert.ok(h.namedObjects.get('Closed Chest'), 'the hideout chest has a real Open handler');
  const open = h.namedObjects.get('Closed Chest').Open;
  const search = h.namedObjects.get('Open Chest').Search;
  const shut = h.namedObjects.get('Open Chest').Shut;
  const openEvent = { player: p, objectId: 37986, location: { x: 3600, y: 9617, z: 0 }, handled: false };
  open(openEvent);
  assert.equal(openEvent.handled, true);
  assert.ok(h.objects.some(object => object.getId() === 37987 && object.getOwner() === p), 'opening installs the player open-chest variant');

  p.full = true;
  search({ player: p, objectId: 37987, location: { x: 3600, y: 9617, z: 0 }, handled: false });
  assert.equal(p.items.get(I.VYRE_NOBLE_TOP), undefined, 'full inventory does not lose a spare');

  p.full = false;
  p.free = 1;
  search({ player: p, objectId: 37987, location: { x: 3600, y: 9617, z: 0 }, handled: false });
  assert.equal(p.items.get(I.VYRE_NOBLE_TOP), 1, 'one free slot gets one piece');
  assert.equal(p.items.get(I.VYRE_NOBLE_LEGS), undefined);
  p.free = 28;
  search({ player: p, objectId: 37987, location: { x: 3600, y: 9617, z: 0 }, handled: false });
  assert.equal(p.items.get(I.VYRE_NOBLE_LEGS), 1);
  assert.equal(p.items.get(I.VYRE_NOBLE_SHOES), 1);
  search({ player: p, objectId: 37987, location: { x: 3600, y: 9617, z: 0 }, handled: false });
  assert.equal(p.items.get(I.VYRE_NOBLE_TOP), 1, 'repeat search never duplicates a held piece');

  p.items.delete(I.VYRE_NOBLE_TOP);
  p.banks = [{ getAmount: id => id === I.VYRE_NOBLE_TOP ? 1 : 0 }];
  search({ player: p, objectId: 37987, location: { x: 3600, y: 9617, z: 0 }, handled: false });
  assert.equal(p.items.get(I.VYRE_NOBLE_TOP), undefined, 'a banked piece is not duplicated');
  p.banks = [];
  p.equippedItems = [{ getId: () => I.VYRE_NOBLE_TOP }];
  search({ player: p, objectId: 37987, location: { x: 3600, y: 9617, z: 0 }, handled: false });
  assert.equal(p.items.get(I.VYRE_NOBLE_TOP), undefined, 'an equipped piece is not duplicated');

  shut({ player: p, objectId: 37987, location: { x: 3600, y: 9617, z: 0 }, handled: false });
  assert.ok(!h.objects.some(object => object.getId() === 37987 && object.getOwner() === p), 'Shut restores the closed chest');

  const u = player();
  h.quest.setStage(u, 78);
  h.namedObjects.get('Closed Chest').Open({ player: u, objectId: 37986, location: { x: 3600, y: 9617, z: 0 }, handled: false });
  h.namedObjects.get('Open Chest').Search({ player: u, objectId: 37987, location: { x: 3600, y: 9617, z: 0 }, handled: false });
  assert.equal(u.items.get(I.VYRE_NOBLE_TOP_UNSCENTED_), 1, 'pre-scent stage gets unscented spares');
  assert.equal(u.items.get(I.VYRE_NOBLE_TOP), undefined);
});


test('Sins disguise chest handlers only claim the exact cache object, tile, plane and stage', () => {
  const h = harness('SinsOfTheFather'), p = player();
  h.quest.setStage(p, 78);
  const open = h.namedObjects.get('Closed Chest').Open;
  const search = h.namedObjects.get('Open Chest').Search;
  const shut = h.namedObjects.get('Open Chest').Shut;
  const at = (objectId, x = 3600, y = 9617, z = 0) => ({ player: p, objectId, location: { x, y, z }, handled: false });

  for (const event of [at(37986, 3601, 9617), at(37986, 3600, 9616), at(37986, 3600, 9617, 1), at(37985)]) {
    assert.equal(open(event), false, 'Open refuses a non-canonical chest target');
    assert.equal(event.handled, false);
  }
  assert.ok(!h.objects.some(object => object.getOwner() === p && object.getId() === 37987), 'no chest overlay from wrong object/location');

  const wrongSearch = at(37987, 3601, 9617);
  assert.equal(search(wrongSearch), false, 'Search refuses an open chest elsewhere');
  assert.equal(wrongSearch.handled, false);
  assert.equal(p.items.get(I.VYRE_NOBLE_TOP_UNSCENTED_), undefined);

  const notOpened = at(37987);
  assert.equal(search(notOpened), false, 'Search requires the player to have opened the real chest');
  assert.equal(shut(at(37987, 3600, 9617, 1)), false, 'Shut refuses wrong plane');

  const early = player();
  h.quest.setStage(early, 72);
  const earlyOpen = { player: early, objectId: 37986, location: { x: 3600, y: 9617, z: 0 }, handled: false };
  assert.equal(open(earlyOpen), false, 'Open is inactive before the disguise is made');
  assert.equal(earlyOpen.handled, false);
  const earlyShut = { player: early, objectId: 37987, location: { x: 3600, y: 9617, z: 0 }, handled: false };
  assert.equal(shut(earlyShut), false, 'Shut is inactive before the disguise is made');
  assert.equal(earlyShut.handled, false);
});
