// From server/: node --test tests/p2p-varlamore-group-2-parity.test.cjs (after yarn build).
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const freeToAct = require('./free-to-act.cjs');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { TickStopwatch } = require('../dist/util/TickStopwatch');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
let nextIndex = 1;
const noop = () => {};
before(async () => { await CachePipeline.initialize(path.resolve(__dirname, '..')); new NpcDefinitionLoader().load(); });

function harness(name) {
  const hooks = {}, events = {}, tasks = [], areas = [], combatResolvers = [], npcs = [], removed = [], objects = [], ground = [], clicks = new Map(), buttons = new Map(), namedNpcs = new Map(), namedObjects = new Map(), itemActions = new Map();
  const objectManager = {register: object => objects.push(object), deregister: object => { const i=objects.indexOf(object); if(i>=0)objects.splice(i,1); }};
  const taskManager = {
    submit(task) { task.setRunning(true); tasks.push(task); },
    cancelTasks(key) { tasks.filter(task => task.key === key).forEach(task => task.stop()); },
  };
  function attach(map, name, actions) {
    const current = map.get(name) ?? {};
    for (const [action, callback] of Object.entries(actions)) {
      const previous = current[action];
      current[action] = previous ? event => {
        const result = previous(event);
        return result === true || event.handled ? result : callback(event);
      } : callback;
    }
    map.set(name, current);
  }
  const api = new Proxy({ core: { ...core, PathFinder: Object.assign(Object.create(core.PathFinder), { calculateWalkRoute: (npc, x, y) => {
    npc.getMovementQueue().addSteps(new core.Location(x, y, npc.getLocation().getZ()));
  } }), World: { ...core.World, getNpcsNear: () => npcs }, TaskManager: taskManager,
    MultiChatboxPrompt: { getPending: p => p.prompt }, ObjectManager: objectManager },
    getTaskManager: () => taskManager,
    onNpcsInteraction: (names, actions) => names.forEach(name => attach(namedNpcs, name, actions)),
    onItemAction: (name, actions) => { if (typeof name === 'function') (hooks.onItemAction ??= []).push(name); else itemActions.set(name, actions); },
    registerArea: area => areas.push(area),
    registerCombatMethodResolver: resolver => combatResolvers.push(resolver),
    getObjectManager: () => objectManager,
    getItemOnGroundManager: () => ({ registerLocation: (...args) => ground.push(args) }),
    onInterfaceActionButton: (ids, fn) => [].concat(ids).forEach(id => { const callbacks=buttons.get(id) ?? []; callbacks.push(fn); buttons.set(id,callbacks); }),
    onObjectClick: (ids, click, fn) => [].concat(ids).forEach(id => clicks.set(id, fn)),
    onNpcInteraction: (name, actions) => { if (typeof name === 'function') (hooks.onNpcInteraction ??= []).push(name); else attach(namedNpcs, name, actions); },
    onObjectInteraction: (name, actions) => { if (typeof name === 'function') (hooks.onObjectInteraction ??= []).push(name); else attach(namedObjects, name, actions); },
    onObjectFirstClick: (ids, fn) => [].concat(ids).forEach(id => clicks.set(id, fn)),
    persistAttribute: noop,
    onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => (events[key] ?? []).forEach(fn => fn(event)),
    sendMultiChatboxPrompt(p, title, ...pairs) { p.prompt = { title, options: pairs.filter((_, i) => i % 2 === 0), pairs }; return true; },
    spawnNpc(definition) {
      let location = new core.Location(definition.x, definition.y, definition.z), area = null;
      const queue = {
        points: [],
        reset() { queue.points.length = 0; return queue; },
        addSteps(to) {
          npc.walkingTo = to;
          let x = location.getX(), y = location.getY();
          const z = to.getZ();
          while (x !== to.getX() || y !== to.getY()) {
            x += Math.sign(to.getX() - x);
            y += Math.sign(to.getY() - y);
            queue.points.push(new core.Location(x, y, z));
          }
          return queue;
        },
        addFirstStep(to) { queue.reset(); return queue.addSteps(to); },
        // Open map: a walk to a checkpoint takes the same tiles as the straight line.
        addCheckpoint(to) { return queue.addSteps(to); },
        hasPendingWork: () => queue.points.length > 0,
        size: () => queue.points.length,
        isMovings: () => queue.points.length > 0,
        advance() {
          const next = queue.points.shift();
          if (next) location = next;
        },
      };
      const lastAttack = new TickStopwatch();
      const npc = { ...definition, animations: [], graphics: [], getId: () => definition.id, getIndex: () => npc.index,
        index: nextIndex++, setForceMovement: movement => {p.forceMovement=movement;}, getLocation: () => location, moveTo: to => { location = to; },
        getArea: () => area, setArea: value => { area = value; }, isNpc: () => true, isPlayer: () => false, getAsNpc: () => npc,
        isRegistered: () => !npc.removed, setPositionToFace: target => { npc.faceTo = target; }, forceChat: text => { npc.said = text; },
        setScriptedMovement: value => { npc.scriptedMovement = value; },
        setFlag: (flag, enabled = true) => { npc.flags ??= new Map(); if (enabled) npc.flags.set(flag, true); else npc.flags.delete(flag); },
        hasFlag: flag => npc.flags?.has(flag) === true,
        removeFlag: flag => npc.setFlag(flag, false),
        performAnimation: animation => npc.animations.push(animation.getId()), performGraphic: graphic => npc.graphics.push(graphic.id),
        getMovementQueue: () => queue,
        exactMove: (to, options) => { npc.exact = options; location = to; },
        setFollowing: target => { npc.following = target; }, setMobileInteraction: noop, setNpcTransformationId: id => { npc.transformed = id; },
        hitpoints: 100, maxHitpoints: 100, getHitpoints: () => npc.hitpoints, getMaxHitpoints: () => npc.maxHitpoints,
        setHitpoints: value => { npc.hitpoints = value; }, heal: amount => { npc.hitpoints += amount; },
        setPet: noop, setOwner: noop, getOwner: () => definition.owner,
        setCombatXpMultiplier: value => { npc.multiplier = value; },
        getCombat: () => ({
          attack: player => { npc.target = player; }, reset: () => { npc.target = null; },
          getLastAttack: () => lastAttack,
          getHitQueue: () => ({
            addPendingDamage(hits) {
              const total = hits.reduce((sum, hit) => sum + hit.getDamage(), 0);
              npc.damage = (npc.damage ?? 0) + total;
              npc.hitpoints = Math.max(0, npc.hitpoints - total);
              if (npc.hitpoints > 0 || npc.removed) return;
              const death = { npc, npcId: npc.getId(), preventDeath: false };
              for (const fn of hooks.onNpcBeforeDeath ?? []) fn(death);
              if (death.preventDeath) return;
              npc.removed = true; removed.push(npc);
              // NPCDeathTask only emits onNpcDeath when getKiller(true) finds a player, so an
              // allied blow (no player damage credit) never reaches that lifecycle event.
              if (npc.creditKiller) for (const fn of hooks.onNpcDeath ?? []) fn({ npc, npcId: npc.getId(), killer: npc.creditKiller });
            },
          }),
        }),
      }; npcs.push(npc); return npc;
    }, removeNpc: npc => { npc.removed = true; removed.push(npc); },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find(x => typeof x === 'function'))) });
  require(`../plugins/quests/quests/${name}.Quest`)(api);
  PluginManager.emitNpcDialogueCondition = event => {
    for (const fn of hooks.onNpcDialogueCondition ?? []) { const answer = fn(event); if (answer !== null && answer !== undefined) return answer; }
    return null;
  };
  const h = { api, hooks, events, tasks, areas, combatResolvers, npcs, removed, objects, ground, clicks, buttons, namedNpcs, namedObjects, itemActions, quest: runtime.getRegisteredQuests().at(-1),
    emit: (name, event) => (events[name] ?? []).forEach(fn => fn(event)),
    line(p, npcId, text, step = { npc: text }) { const event = { player: p, startedOn: p.getLocation().clone(), npcId, step, text, pages: [{ page: h.quest.name }], playing: { page: h.quest.name } }; h.emit('npc-dialogue:line', event); return event; },
    action(p, npcId, stepId) {
      // A Children of the Sun scene runs on only while the talk that opened it is up, as it is in the game.
      if (name === 'ChildrenOfTheSun' && !p.manager.isActive()) p.manager.startDialogues(new core.DialogueChainBuilder().add(new core.ActionDialogue(0, { execute: noop }, true)), {});
      const event = { player: p, startedOn: p.getLocation().clone(), npcId, step: { id: stepId }, stepId, pages: [{ page: h.quest.name }], playing: { page: h.quest.name } };
      h.emit('npc-dialogue:action', event);
      return event;
    },
    talk(p, npcId) { const choice = (hooks.onNpcDialogueVariant ?? []).map(fn => fn({ player: p, npcId })).find(Boolean); assert.ok(choice); runtime.startTranscript(api, p, npcId, typeof choice === 'string' ? h.quest.name : choice.page, typeof choice === 'string' ? choice : choice.variant, undefined, null, { scoped: name === 'ChildrenOfTheSun' }); },
    tick(count) { while (count-- > 0) {
      if (h.simulateNpcProcess) core.World.processCycle = (core.World.getProcessCycle() + 1) & 0x7fffffff;
      [...tasks].forEach(task => task.tick());
      for (const npc of npcs) if (!npc.removed) {
        npc.getMovementQueue().advance?.();
        if (!h.simulateNpcProcess || !npc.__process || npc.hitpoints <= 0) continue;
        // The production out-of-combat regeneration in NPC.process(): 10% of max, every
        // 20 seconds (33 ticks) since the last combat involvement.
        if (!npc.getCombat().getLastAttack().hasElapsed(20000)) continue;
        const max = npc.getMaxHitpoints();
        if (max > npc.hitpoints) npc.setHitpoints(Math.min(max, Math.floor(npc.hitpoints + Math.max(1, Math.floor(max * 0.1)))));
      }
    } },
    choose(p, text) { const prompt = p.prompt; assert.ok(prompt, `no menu for ${text}`); const index = prompt.options.findIndex(label => label === text); assert.ok(index >= 0, `missing ${text} in ${prompt.options}`); p.prompt = null; prompt.pairs[index * 2 + 1](); },
    continueUntil(p, predicate, limit = 80) { while (!predicate()) { assert.ok(limit-- > 0, `dialogue stalled at ${p.text}`); assert.ok(p.manager.getCurrent(), `dialogue ended at ${p.text}`); p.manager.advance(); } },
  }; return h;
}
function player() {
  const attrs = new Map(), items = new Map(), configs = new Map(), varbits = new Map(), log = [], xp = [];
  let location = new core.Location(3210, 3220, 0), area = null;
  const inv = { getAmount: id => items.get(id) ?? 0, isFull: () => Boolean(p.full), getFreeSlots: () => p.full ? 0 : 28, contains: id => (items.get(id)??0)>0,
    adds(id, amount) { items.set(id, (items.get(id) ?? 0) + amount); },
    refreshItems: noop,
    deleteNumber(id, amount) { assert.ok((items.get(id) ?? 0) >= amount); items.set(id, items.get(id) - amount); },
  };
  const packet = new Proxy({
    sendInterfaceScript(id, args) { require('../dist/net/protocol/ClientProtocol').encodeWidgetRunScript(id, args); log.push(['sendInterfaceScript', id, args]); return packet; },
    sendConfig(id, value) { configs.set(id, value); return packet; }, sendVarbit(id, value) { varbits.set(id, value); return packet; },
    getVarbit: id => varbits.get(id) ?? 0, getVarp: id => configs.get(id) ?? 0, getChatboxGroupId: () => -1,
    sendString(text, uid) { if ([6,3,2].some(child => [217,231,229,193].some(group => uid === (group << 16 | child)))) p.text = text; log.push(['text',uid,text]); return packet; },
    // The chatbox a chain opens is its own, as PacketSender keeps it.
    getChatboxOwner: () => p.manager.getOwner(), withChatboxOwner: (_owner, present) => present(), closeChatboxFor(owner) { if (p.manager.getOwner() === owner) p.manager.reset(); },
    sendInterfaceRemoval() { p.manager.reset(); p.prompt = null; return packet; },
  }, { get: (t, key) => t[key] ?? ((...args) => { log.push([key, ...args]); return packet; }) });
  const p = { setEnteredAmountAction: action => { if (action !== null) assert.equal(typeof action.execute, 'function'); p.amountAction = action; }, attrs, items, configs, varbits, log, xp, messages: [], animations: [], prompt: null, text: '', index: nextIndex++,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value), getInventory: () => inv,
    getBanks: () => [{ getAmount: id => p.bank?.get(id) ?? 0 }], getEquipment: () => ({ get: () => p.amulet ? { getId: () => p.amulet } : null, getItems: () => p.equipment ??= [],
      setItem(slot, item) { (p.equipment ??= [])[slot] = item; return this; }, refreshItems: noop }),
    getSpellbook: () => ({ getInterfaceId: () => 218 }), getWeapon: () => ({ getCategory: () => 0 }),
    setInterfaceId: id => { p.interfaceId = id; }, getInterfaceId: () => p.interfaceId ?? -1,
    getSession: () => ({ sendClientPacket: frame => { log.push(['frame',Buffer.from(frame)]); return true; } }), getPacketSender: () => packet, getDialogueManager: () => p.manager, getUpdateFlag: () => ({ flag: noop }),
    getSkillManager: () => ({ addExperiences: (skill, amount) => xp.push([skill.getIndex(),amount]), getCombatLevel: () => p.combat ?? 3, getCurrentLevel: () => p.magic ?? 99, getMaxLevel: () => p.level ?? 99 }),
    getMovementQueue: () => ({ handleRegionChange: noop, reset() { return this; }, setBlockMovement(value) { p.blocked = value; return this; }, addSteps(to) { location = to; return this; }, stepWhileHeld(x, y) { location = location.transform(x, y); return true; }, isBlockMovement: () => Boolean(p.blocked) }),
    setUntargetable: value => { p.untargetable = value; }, setForceMovement: movement => {p.forceMovement=movement;}, getLocation: () => location, moveTo: to => { location = to; },
    getArea: () => area, getPrivateArea: () => area, setArea: value => { area = value; }, getIndex: () => p.index,
    isPlayer: () => true, isNpc: () => false, getAsPlayer: () => p, isRegistered: () => true,
    getCombat: () => ({reset: noop, getHitQueue:()=>({addPendingDamage: damage=>{p.damage=damage;}})}),
    getUsername: () => 'Parity', getDisplayName: () => 'Parity', getAppearance: () => ({ isMale: () => true }), setPositionToFace: noop, forceChat: noop,
    getHitpoints: () => 99, setLocation: to => { location = to; }, setWalkingDirection: noop,
    getSkillAnimation: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => area, setSkillAnimation: noop, getForceMovement: () => p.forceMovement,
    performAnimation: a => p.animations.push(a.getId()), sendMessage: text => p.messages.push(text),
  }; p.manager = new DialogueManager(p); return freeToAct(p);
}
const continueToMenu = (h,p) => h.continueUntil(p, () => Boolean(p.prompt));

// ---------------------------------------------------------------------------
// Ethically Acquired Antiquities (RSProx 1695, ticks 7114-7934)
// ---------------------------------------------------------------------------
const EAA_STAGE = 'quest.ethically_acquired_antiquities.stage';
const at = (p, x, y) => p.moveTo(new core.Location(x, y, 0));
function eaa() {
  const h = harness('EthicallyAcquiredAntiquities'), p = player();
  (h.events['quest:is-complete'] ??= []).push(event => { if (['children_of_the_sun', 'shield_of_arrav', 'one_small_favour'].includes(event.key)) event.complete = true; });
  return { h, p };
}
const talkName = (h, p, name, npcId) => h.namedNpcs.get(name)['Talk-to']({ player: p, npcId, npc: null });

test('EAA starts from the display notice, then Herminius, the tools and the display move it through 2, 4 and 6 as captured', () => {
  const { h, p } = eaa(); at(p, 1720, 3165);
  h.namedObjects.get('Empty display').Inspect({ player: p, definition: { id: core.ObjectIdentifiers.EMPTY_DISPLAY_5 } });
  assert.ok(p.log.some(row => row[0] === 'sendInterface' && row[1] === 873));
  const notice = p.log.find(row => row[0] === 'sendClientScript' && row[1] === 5006);
  assert.equal(notice[2], "Xerna's Diadem"); assert.equal(notice[3], 53130);
  h.tick(3); assert.equal(p.text, '');
  h.tick(1); assert.match(p.text, /somewhat of an expert/);
  continueToMenu(h, p); h.choose(p, 'Yes.'); assert.equal(h.quest.getStage(p), 2);
  assert.ok(p.messages.includes("You've started a new quest: <col=081190>Ethically Acquired Antiquities</col>"));
  p.manager.reset();
  h.talk(p, N.CURATOR_HERMINIUS); continueToMenu(h, p); h.choose(p, 'Could you tell me more about that empty display?');
  h.continueUntil(p, () => p.text.startsWith('I was starting to consider')); assert.equal(h.quest.getStage(p), 2);
  p.manager.advance(); assert.match(p.text, /^Perhaps you'll have better luck/); assert.equal(h.quest.getStage(p), 4);
  h.continueUntil(p, () => !p.manager.getCurrent());
  h.namedObjects.get('Tools').Investigate({ player: p, definition: { id: core.ObjectIdentifiers.TOOLS_13 } });
  assert.equal(p.varbits.get(11195), 1); assert.match(p.text, /specialist tools/);
  assert.ok(p.log.some(row => row.includes(29908)), 'the tools box shows the eaa_tools model');
  p.manager.advance();
  h.namedObjects.get('Empty display').Inspect({ player: p, definition: { id: core.ObjectIdentifiers.EMPTY_DISPLAY_5 } });
  assert.equal(p.varbits.get(11194), 1); assert.match(p.text, /tampered/); assert.equal(h.quest.getStage(p), 4);
  p.manager.advance(); assert.match(p.text, /find much more just lying/); assert.equal(h.quest.getStage(p), 6);
});

test('EAA start needs 25 base Thieving: a boost from 24 does not count (Wiki: not boostable)', () => {
  const { h, p } = eaa(); at(p, 1720, 3165); p.level = 24; p.magic = 30;
  h.namedObjects.get('Empty display').Inspect({ player: p, definition: { id: core.ObjectIdentifiers.EMPTY_DISPLAY_5 } });
  h.tick(4);
  const refusal = 'You do not meet all of the requirements to start the Ethically Acquired Antiquities quest.';
  h.continueUntil(p, () => p.text === refusal || Boolean(p.prompt) || !p.manager.getCurrent());
  // Wiki transcript: the refusal (step jJSphm) is a text box, not a chat message.
  assert.equal(p.text, refusal, 'the refusal opens a statement box');
  assert.ok(!p.messages.includes(refusal), 'the refusal is not sent to the chat log');
  h.continueUntil(p, () => Boolean(p.prompt) || !p.manager.getCurrent());
  try { h.choose(p, 'Yes.'); } catch {}
  assert.equal(h.quest.getStage(p), 0);
});

test('EAA crate shield and repeat hand-outs show object boxes, not chat (rsprox 243/920838)', () => {
  const findStep = (node, id) => {
    if (Array.isArray(node)) { for (const child of node) { const hit = findStep(child, id); if (hit) return hit; } return null; }
    if (!node || typeof node !== 'object') return null;
    if (node.id === id) return node;
    for (const value of Object.values(node)) if (value && typeof value === 'object') { const hit = findStep(value, id); if (hit) return hit; }
    return null;
  };
  const probe = eaa().h, variants = runtime.loadTranscripts(probe.api)[probe.quest.name].variants;
  // [step, variant, speaker, item]: the capture's objectbox item for the same text (lines 468099, 461658, 463380, 466516).
  for (const [stepId, variant, npcId, item] of [
    ['1W8l53', 'in-varrock-museum-searching-the-two-crates', N.CURATOR_HAIG_HALEN, I.BROODOO_SHIELD_5],
    ['-1DZ27', 'clues-in-civitas-illa-fortis-talking-to-trader-crewmember-after-agreeing-to-the-favour', 9312, I.TATTERED_SAILS],
    ['123zW4', 'clues-in-civitas-illa-fortis-talking-to-trader-crewmember-after-agreeing-to-the-favour', 9312, I.TATTERED_SAILS],
    ['6yZD0M', 'clues-in-civitas-illa-fortis-talking-to-artima-after-losing-the-repaired-sails', N.ARTIMA, I.SAILS],
    ['9CiLQ7', 'clues-in-port-sarim-talking-to-betty-again', N.BETTY, I.BETTYS_NOTES],
  ]) {
    const { h, p } = eaa();
    const step = findStep(variants[variant], stepId);
    assert.ok(step && step.type === 'message', `${stepId} is a message step of ${variant}`);
    assert.ok(runtime.startTranscript(h.api, p, npcId, h.quest.name, variant, () => [step]), `${stepId} plays`);
    assert.equal(p.text, step.text, `${stepId} opens a box with its text`);
    const box = p.log.findLast(row => row[0] === 'sendItemOnInterface' || row[0] === 'sendItemModelOnInterface' || row[0] === 'sendItemOnInterfaces');
    assert.ok(box && box.includes(item), `${stepId} shows item ${item} in an object box (got ${JSON.stringify(box)})`);
    assert.deepEqual(p.messages, [], `${stepId} is not sent to the chat log`);
  }
});

test('EAA visitors: any museum Citizen/Tourist/Academic answers by kind; the informant alone moves the quest to 8', () => {
  const { h, p } = eaa(); at(p, 1712, 3162); h.quest.setStage(p, 6); p.attrs.set('quest.ethically_acquired_antiquities.informant', 'citizen');
  talkName(h, p, 'Tourist', N.TOURIST); assert.equal(p.text, 'Hello there.'); p.manager.advance(); assert.equal(p.text, 'Hi! Can I help you?');
  h.continueUntil(p, () => /^(No, I don't think so|Oh\.\.\. Sorry)/.test(p.text));
  assert.equal(p.varbits.get(11197), 1); assert.equal(h.quest.getStage(p), 6);
  h.continueUntil(p, () => !p.manager.getCurrent());
  talkName(h, p, 'Citizen', 13200); p.manager.advance(); assert.equal(p.text, 'Nilsal! Can I help you?');
  h.continueUntil(p, () => p.text.startsWith('You did?')); assert.equal(h.quest.getStage(p), 6);
  p.manager.advance(); assert.match(p.text, /towards the quetzal landing site/); assert.equal(h.quest.getStage(p), 8); assert.equal(p.varbits.get(11196), 1);
  at(p, 1690, 3160); h.quest.setStage(p, 6); p.manager.reset();
  assert.equal(talkName(h, p, 'Citizen', 13200), false, 'outside the Grand Museum visitors are ordinary');
});

test('EAA charter crews and Artima follow the capture: favour flag, sails boxes, timed stitching, Port Sarim Trader Stan', () => {
  const { h, p } = eaa(); h.quest.setStage(p, 8);
  h.talk(p, N.REGULUS_CENTO_3); continueToMenu(h, p); h.choose(p, 'Have you seen anybody suspicious around?');
  h.continueUntil(p, () => p.text.startsWith('He asked if he could')); assert.equal(h.quest.getStage(p), 8);
  p.manager.advance(); assert.match(p.text, /towards the Cothon/); assert.equal(h.quest.getStage(p), 10);
  h.continueUntil(p, () => !p.manager.getCurrent());
  at(p, 1741, 3135);
  assert.equal(talkName(h, p, 'Trader Crewmember', 9371), true); continueToMenu(h, p); h.choose(p, 'Have you seen a man with a case?');
  h.continueUntil(p, () => p.text.startsWith('Although, we could use a hand')); assert.equal(p.varbits.get(11200), 1);
  continueToMenu(h, p); h.choose(p, 'As long as it is just the one favour...');
  h.continueUntil(p, () => /tattered sails/.test(p.text)); assert.equal(h.quest.getStage(p), 12); assert.equal(p.items.get(I.TATTERED_SAILS), 1);
  assert.ok(p.log.some(row => row.includes(I.TATTERED_SAILS)));
  p.manager.reset(); at(p, 1767, 3103);
  const artima = { performAnimation: a => (artima.animations ??= []).push(a.getId()) };
  const choice = (h.hooks.onNpcDialogueVariant ?? []).map(fn => fn({ player: p, npcId: N.ARTIMA })).find(Boolean);
  h.events['npc-dialogue:line'].unshift(event => { event.npc = artima; });
  runtime.startTranscript(h.api, p, N.ARTIMA, h.quest.name, choice);
  continueToMenu(h, p); h.choose(p, 'I was hoping for some help.');
  h.continueUntil(p, () => p.text.startsWith('Oh, in that case')); assert.equal(p.varbits.get(11201), 1);
  continueToMenu(h, p); h.choose(p, 'Go on then.');
  h.continueUntil(p, () => p.text === 'Here you go.'); assert.equal(p.items.get(I.TATTERED_SAILS), 1);
  p.manager.advance(); assert.match(p.text, /^Let's see/); assert.equal(p.items.get(I.TATTERED_SAILS), 0);
  assert.deepEqual(artima.animations, [10794]);
  h.tick(3); assert.match(p.text, /^Let's see/); h.tick(1); assert.match(p.text, /^Grab some of that/);
  h.tick(4); assert.match(p.text, /^Tie off/); assert.equal(p.items.get(I.SAILS) ?? 0, 0);
  h.tick(4); assert.match(p.text, /^There we have it/); assert.equal(p.items.get(I.SAILS), 1); assert.equal(p.varbits.get(11205), 1);
  assert.deepEqual(artima.animations, [10794, 10794, 10794]);
  h.events['npc-dialogue:line'].shift(); p.manager.reset(); at(p, 1738, 3137);
  talkName(h, p, 'Trader Crewmember', 9371); continueToMenu(h, p); h.choose(p, 'So, about that man with the case.');
  h.continueUntil(p, () => /newly fixed sails/.test(p.text)); assert.equal(h.quest.getStage(p), 14); assert.equal(p.items.get(I.SAILS), 0);
  h.continueUntil(p, () => p.text.startsWith('Well, we explained')); assert.equal(h.quest.getStage(p), 16);
  p.manager.reset(); at(p, 3039, 3193);
  talkName(h, p, 'Trader Stan', N.TRADER_STAN); assert.equal(p.text, 'Can I help you?');
  assert.ok(p.log.some(row => row[0] === 'text' && row[2] === 'Trader Stan'), 'Trader Stan keeps his own name and head');
  continueToMenu(h, p); h.choose(p, 'Have you seen a grey-haired man with a case?');
  h.continueUntil(p, () => p.text.startsWith('Wandered up north')); assert.equal(h.quest.getStage(p), 18);
});

test("EAA Betty's notes open interface 291 and the Varrock storeroom runs pickpocket, pass-through door and crate as captured", () => {
  const { h, p } = eaa(); h.quest.setStage(p, 18);
  h.talk(p, N.BETTY); continueToMenu(h, p); h.choose(p, 'Have you seen a grey-haired man with a case?');
  h.continueUntil(p, () => p.text.startsWith('I did take some notes')); assert.equal(h.quest.getStage(p), 18);
  assert.equal(p.items.get(I.BETTYS_NOTES) ?? 0, 0, 'mentioning the notes does not hand them over');
  h.continueUntil(p, () => /Betty hands you the notes/.test(p.text)); assert.equal(p.items.get(I.BETTYS_NOTES), 1);
  assert.equal(h.quest.getStage(p), 20, 'the inventory-checked handoff earns the read-notes stage');
  assert.equal(p.varbits.get(11206), 1); assert.notEqual(p.varbits.get(11202), 1, 'the capture never sets betty_told_about_note');
  p.manager.reset();
  h.itemActions.get("Betty's notes").Read({ player: p, itemId: I.BETTYS_NOTES });
  assert.equal(h.quest.getStage(p), 22);
  assert.ok(p.log.some(row => row[0] === 'sendInterface' && row[1] === 291));
  assert.ok(p.log.some(row => row[0] === 'text' && row[1] === ((291 << 16) | 8) && row[2] === 'One that lets me travel, but not fight.'));
  h.emit('interface:closed', { player: p, interfaceId: 291 }); assert.equal(p.text, 'What could this mean?');
  p.manager.reset(); at(p, 3258, 3449);
  const haig = h.namedNpcs.get('Curator Haig Halen');
  haig['Talk-to']({ player: p, npcId: N.CURATOR_HAIG_HALEN }); continueToMenu(h, p); h.choose(p, "I'm looking for Xerna's Diadem.");
  h.continueUntil(p, () => p.text.startsWith('What awful news')); assert.equal(h.quest.getStage(p), 24);
  h.continueUntil(p, () => !p.manager.getCurrent());
  haig.Pickpocket({ player: p, npcId: N.CURATOR_HAIG_HALEN }); assert.equal(p.items.get(I.STOREROOM_KEY_3), 1);
  assert.deepEqual(p.animations, [881]); assert.match(p.text, /steal a key/); assert.equal(h.quest.getStage(p), 24, 'pickpocketing does not advance the stage');
  p.manager.reset();
  const door = { getLocation: () => new core.Location(3266, 3456, 0), getType: () => 0, getFace: () => 3 };
  at(p, 3266, 3455); h.emit('door:toggle', { player: p, object: door, objectId: core.ObjectIdentifiers.DOOR_746 });
  assert.ok(p.messages.includes('You use the key to unlock the door.'));
  h.namedObjects.get('Crate').Search({ player: p, definition: { id: core.ObjectIdentifiers.CRATE_340 } });
  assert.equal(h.quest.getStage(p), 28); assert.match(p.text, /find Xerna's Diadem/); assert.ok(p.log.some(row => row.includes(29907)));
  assert.notEqual(p.varbits.get(11207), 1, 'the display stays empty until after completion');
});

// The Wiki's "increase shame" options.
const SHAMING = new Set([
  "A real historian would never steal!",
  "Are you even a real historian, or just a petty criminal?",
  "Aren't you embarrassed to have stolen items in your collection?",
  "Did you know Varlamore sends thieves to the Colosseum?",
  "Do you really think you did the right thing?",
  "Do your colleagues know what you've done? What do they think?",
  "Hand that artefact back this instant!",
  "How will Varlamorians learn their history now?",
  "How would you feel if someone came in here and stole all your stuff?",
  "I guess you were just in it for the glory, were you?",
  "I thought archaeology was cool. I didn't realise it was just thieving!",
  "If you're looking for stolen goods, I can get my hands on plenty.",
  "Is everything here stolen from other museums?",
  "Just give it back already!",
  "Look me in the eye and tell me you did the right thing.",
  "Nobody wants to see stolen goods on display!",
  "So can anyone just go around stealing and call it archaeology?",
  "Stealing is against the law!",
  "Stealing is stealing, no matter how you try to justify it.",
  "Think of the Varlamorian children who won't get to see this artefact.",
  "This is stealing! Thieving! Taking what's not yours!",
  "Varlamore might close their lands again after this.",
  "Varlamore might never let you and your colleagues visit again!",
  "You can't justify theft by saying it's for preservation.",
  "You could have damaged the artefact!",
  "You ought to be ashamed.",
  "You should give Varlamore a chance before stealing their stuff.",
  "You're a disgrace to your entire profession!",
  "You're a loose cannon.",
  "You're hoarding artefacts, but you should be sharing them!",
  "You're not above the law! You stole this stuff!",
  "You're setting a terrible example.",
  "You're supposed to protect history, not steal it!",
  "You've betrayed the trust of Varlamore.",
  "You've committed a crime.",
]);
function confront(h, p) {
  at(p, 3256, 3447); h.quest.setStage(p, 28);
  h.namedNpcs.get('Curator Haig Halen')['Talk-to']({ player: p, npcId: N.CURATOR_HAIG_HALEN });
  continueToMenu(h, p); h.choose(p, "I found Xerna's Diadem...");
  h.continueUntil(p, () => p.text === 'Ah...'); p.manager.advance();
}
const shameOf = p => p.varbits.get(11199);
const lastTurn = p => p.log.findLast(row => row[0] === 'sendCameraRotateBy')?.slice(1);

test('EAA interrogation: private museum, Haig actor, meter at 50, captured -4/+4 opening, three-option rounds and speaker turns', () => {
  const { h, p } = eaa(); confront(h, p);
  assert.equal(p.blocked, true); assert.equal(p.varbits.get(542), 1); assert.equal(p.varbits.get(6719), 2);
  h.tick(2); assert.equal(p.getLocation().getX(), 3258); assert.equal(p.getLocation().getY(), 3449); assert.ok(p.getArea());
  const actor = h.npcs.find(npc => npc.id === N.CURATOR_HAIG_HALEN_2); assert.ok(actor); assert.deepEqual([actor.x, actor.y], [3256, 3449]);
  h.tick(1); assert.deepEqual(p.log.findLast(row => row[0] === 'sendCameraLookAt').slice(1), [3256, 3449, 220, { rate: 232, rate2: 100 }]);
  h.tick(3); assert.equal(shameOf(p), 50); assert.match(p.text, /^So you found the diadem/);
  h.continueUntil(p, () => p.text === "I don't know what you're talking about!"); assert.equal(h.quest.getStage(p), 30);
  p.manager.advance(); assert.ok(p.log.some(row => row[0] === 'sendSubInterface' && row[2] === 881));
  p.manager.advance(); assert.match(p.text, /^Steal\?!/); assert.equal(shameOf(p), 46); assert.deepEqual(lastTurn(p), [0, 1024, 5, 'linear']);
  p.manager.advance(); assert.deepEqual(lastTurn(p), [0, -1024, 5, 'linear']);
  p.manager.advance(); assert.match(p.text, /^They'd understand/); assert.equal(shameOf(p), 50); assert.deepEqual(lastTurn(p), [0, 1024, 5, 'linear']);
  p.manager.advance(); assert.ok(p.prompt); assert.deepEqual(lastTurn(p), [0, -1024, 5, 'linear'], 'the menu turns back to the player');
  const seen = new Set();
  for (let round = 0; round < 30 && h.quest.getStage(p) === 30; round++) {
    if (!p.prompt) { p.manager.advance(); continue; }
    assert.equal(p.prompt.options.length, 3);
    const menu = p.prompt.options.join('|'); assert.ok(!seen.has(menu), 'each group of three appears once'); seen.add(menu);
    const before = shameOf(p), pick = p.prompt.options.find(option => SHAMING.has(option));
    assert.ok(pick, `every captured menu offers a shaming option: ${menu}`);
    h.choose(p, pick); p.manager.advance();
    const rise = shameOf(p) - before; assert.ok(rise >= 4 && rise <= 9 || shameOf(p) === 100, `rise ${rise}`);
    p.manager.advance();
  }
  assert.equal(shameOf(p), 100); assert.equal(h.quest.getStage(p), 32);
  assert.match(p.text, /^You can't just keep claiming/); assert.ok(p.log.some(row => row[0] === 'closeSubInterface' && row[1] === ((161 << 16) | 1)));
  p.manager.advance(); assert.match(p.text, /^I didn't steal anything!/);
  assert.deepEqual(p.log.findLast(row => row[0] === 'sendCameraLookAt').slice(1), [3256, 3449, 220, { rate: 232, rate2: 100 }]);
});

test('EAA flashback replays the Grand Museum scene and returns to Haig; the hand-off sets 36 and Herminius completes at 38', () => {
  const { h, p } = eaa(); p.items.set(I.BETTYS_NOTES, 1); confront(h, p); h.tick(6);
  for (let step = 0; step < 200 && h.quest.getStage(p) < 32; step++) {
    if (p.prompt) h.choose(p, p.prompt.options.find(option => SHAMING.has(option))); else p.manager.advance();
  }
  h.continueUntil(p, () => p.text === 'Well...'); p.manager.advance(); h.tick(2);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1712, 3167]);
  const haig = h.npcs.findLast(npc => npc.id === N.CURATOR_HAIG_HALEN_2 && !npc.removed), thief = h.npcs.find(npc => npc.id === N.THIEF_18);
  assert.deepEqual([haig.x, haig.y, thief.x, thief.y], [1704, 3165, 1720, 3164]);
  assert.ok(h.npcs.filter(npc => npc.id === N.CURATOR_HAIG_HALEN_2).every(npc => npc === haig || npc.removed), 'the confrontation actor is gone');
  h.tick(4); assert.match(p.text, /^Naturally/); assert.deepEqual(haig.animations, [857]);
  p.manager.advance(); p.manager.advance(); assert.match(p.text, /^All of a sudden/); p.manager.advance();
  assert.deepEqual([haig.walkingTo.getX(), thief.walkingTo.getX()], [1710, 1714]);
  h.tick(1); assert.deepEqual(p.log.findLast(row => row[0] === 'sendCameraMoveTo').slice(1), [1712, 3160, 300, { cycles: 210, easing: 'ease_out_sine', ignoreTerrain: true }]);
  h.tick(6); assert.match(p.text, /^It was a thief!/); p.manager.advance(); p.manager.advance();
  h.tick(4); assert.deepEqual(haig.animations, [857, 11736, 11737, 11736]); assert.deepEqual(thief.animations, [11738, 9101]);
  h.tick(1); assert.match(p.text, /^He went down easily/); p.manager.advance(); p.manager.advance();
  assert.deepEqual(haig.animations.at(-1), 827);
  h.tick(4); assert.equal(h.quest.getStage(p), 34); h.tick(2);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3258, 3447]); assert.equal(p.getArea(), null);
  assert.equal(p.blocked, false); assert.equal(p.varbits.get(542), 0); assert.ok(h.npcs.filter(npc => npc.id >= 13816).every(npc => npc.removed));
  h.tick(4); assert.equal(p.text, "Now I don't know what to do...");
  h.continueUntil(p, () => p.text.startsWith('Okay...')); assert.equal(h.quest.getStage(p), 36);
  h.continueUntil(p, () => !p.manager.getCurrent());
  at(p, 1712, 3162); h.talk(p, N.CURATOR_HERMINIUS); continueToMenu(h, p); h.choose(p, 'About that empty display...');
  h.continueUntil(p, () => h.quest.isComplete(p));
  assert.equal(h.quest.getStage(p), 38); assert.deepEqual(p.xp, [[core.Skill.THIEVING.getIndex(), 6000]]);
  assert.equal(p.items.get(I.COINS), 5000); assert.equal(p.items.get(I.BETTYS_NOTES), 0);
  assert.ok(p.messages.includes("Congratulations, you've completed a quest: <col=081190>Ethically Acquired Antiquities</col>"));
  h.tick(63); assert.notEqual(p.varbits.get(11207), 1); h.tick(1); assert.equal(p.varbits.get(11207), 1);
});

test('EAA failed interrogation and logout both return the player to Haig with controls back; talking again starts over', () => {
  const { h, p } = eaa(); confront(h, p); h.tick(6);
  for (let step = 0; step < 200 && shameOf(p) > 0; step++) {
    if (p.prompt) h.choose(p, p.prompt.options.find(option => !SHAMING.has(option)) ?? p.prompt.options[0]); else p.manager.advance();
  }
  h.continueUntil(p, () => p.text.startsWith('Oh, pish posh!')); p.manager.advance(); h.tick(2);
  assert.equal(h.quest.getStage(p), 30); assert.equal(p.getArea(), null); assert.equal(p.blocked, false);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3258, 3447]);
  p.manager.reset(); h.namedNpcs.get('Curator Haig Halen')['Talk-to']({ player: p, npcId: N.CURATOR_HAIG_HALEN });
  continueToMenu(h, p); assert.ok(p.prompt.options.includes("I found Xerna's Diadem..."));
  const q = eaa(); confront(q.h, q.p); q.h.tick(6); q.p.manager.advance();
  q.h.hooks.onPlayerLogout[0]({ player: q.p });
  assert.equal(q.p.blocked, false); assert.equal(q.p.getArea(), null); assert.deepEqual([q.p.getLocation().getX(), q.p.getLocation().getY()], [3258, 3447]);
  const cameras = q.p.log.length; q.h.tick(20); assert.equal(q.p.log.filter(row => String(row[0]).startsWith('sendCamera')).length, q.p.log.slice(0, cameras).filter(row => String(row[0]).startsWith('sendCamera')).length);
});

test('EAA closing the scene dialogue (Escape) brings the line or menu back instead of stranding the player', () => {
  const { h, p } = eaa(); confront(h, p); h.tick(6);
  assert.match(p.text, /^So you found/); p.manager.reset(); p.text = ''; h.tick(1); assert.match(p.text, /^So you found/);
  for (let step = 0; step < 20 && !p.prompt; step++) p.manager.advance();
  const menu = p.prompt.options; p.prompt = null; h.tick(1); assert.deepEqual(p.prompt.options, menu);
});

// ---------------------------------------------------------------------------
// Meat and Greet (RSProx 1695, ticks 7980-8789)
// ---------------------------------------------------------------------------
function mag() {
  const h = harness('MeatAndGreet'), p = player();
  (h.events['quest:is-complete'] ??= []).push(event => { if (event.key === 'children_of_the_sun') event.complete = true; });
  p.attrs.set('meat-and-greet:stage-version', 1);
  return { h, p };
}
const talkMag = (h, p, name, npcId, npc = null) => h.namedNpcs.get(name)['Talk-to']({ player: p, npcId, npc });
const eatSounds = p => p.log.filter(row => row[0] === 'sendSound' && row[1] === 2393).length;
const hp = (npc, current, max) => { npc.getHitpoints = () => current; npc.getMaxHitpoints = () => max; };

test('MAG starts at 2, sets the deliveries at 4 and the spice box keypad takes the captured code', () => {
  const { h, p } = mag();
  talkMag(h, p, 'Emelio', N.EMELIO); continueToMenu(h, p); h.choose(p, 'Yes.');
  assert.equal(h.quest.getStage(p), 2); assert.ok(p.messages.includes("You've started a new quest: <col=081190>Meat and Greet</col>"));
  h.continueUntil(p, () => p.text.startsWith("Okay, I guess I can go see")); assert.equal(h.quest.getStage(p), 4);
  assert.equal(p.varbits.get(11183), 1); assert.equal(p.varbits.get(11184), 1);
  h.continueUntil(p, () => !p.manager.getCurrent());
  talkMag(h, p, 'Spice Merchant', N.SPICE_MERCHANT); continueToMenu(h, p); h.choose(p, "I'm here about a missing delivery.");
  h.continueUntil(p, () => p.text === 'Sure thing!'); assert.equal(p.varbits.get(11183), 2);
  p.manager.advance(); h.tick(1);
  assert.ok(p.log.some(row => row[0] === 'sendInterface' && row[1] === 888));
  assert.deepEqual(p.log.find(row => row[0] === 'sendClientScript' && row[1] === 7374).slice(2), [(888 << 16) | 6, (888 << 16) | 5, 2, 5, 4, 6, 2]);
  p.amountAction.execute(1234); assert.equal(p.varbits.get(11183), 2);
  talkMag(h, p, 'Spice Merchant', N.SPICE_MERCHANT); continueToMenu(h, p); h.choose(p, 'Could I have a look at that locked box?');
  h.continueUntil(p, () => p.text === 'Sure thing!'); p.manager.advance(); h.tick(1);
  p.amountAction.execute(2546); assert.equal(p.varbits.get(11183), 3); assert.match(p.text, /You unlock the box/);
  p.manager.advance(); assert.match(p.text, /^Kuani! You did it/); assert.equal(p.varbits.get(11183), 4); assert.equal(h.quest.getStage(p), 4);
});

test('MAG wolf den: private den with the alpha, one pack call, Exit asking during the fight and leaving at once after it, and Alba sorting the meat (stage 6)', () => {
  const { h, p } = mag(); h.quest.setStage(p, 4); p.attrs.set('meat-and-greet:vars', 4 << 7 | 1 << 11);
  talkMag(h, p, 'Alba', N.ALBA); h.continueUntil(p, () => p.text.startsWith("Okay, I'll head over there")); assert.equal(p.varbits.get(11184), 2);
  h.continueUntil(p, () => !p.manager.getCurrent());
  at(p, 1497, 3130); h.namedObjects.get('Wolf Den').Enter({ player: p });
  assert.deepEqual(p.animations, [11580]); assert.equal(p.blocked, true);
  h.tick(2); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1486, 9502, 1]);
  const alpha = h.npcs.find(npc => npc.id === N.DIRE_WOLF_ALPHA); assert.deepEqual([alpha.x, alpha.y, alpha.z], [1477, 9501, 1]);
  const exitFrame = () => p.log.filter(row => row[0] === 'sendObject' && row[1].getId() === 54691).at(-1)?.[1];
  assert.ok(exitFrame(), 'the instance Cave is placed over the map one, as live');
  assert.equal(exitFrame().getOpFlags?.(), undefined, 'Exit and Quick-exit during the fight, as live');
  h.tick(1); assert.equal(p.blocked, false); h.tick(1); assert.equal(alpha.said, 'Grrr!');
  h.tick(1); assert.equal(alpha.target, p, 'it attacks unprompted, a tick after the growl (#8252)');
  // Exit during the fight asks first (Wiki); No stays inside.
  h.namedObjects.get('Cave').Exit({ player: p });
  assert.equal(p.prompt.title, 'Are you sure you want to leave?'); h.choose(p, 'No.');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1486, 9502, 1]);
  const resolved = target => h.hooks.onCombatHitResolved[0]({ target, attacker: p, hit: {} });
  hp(alpha, 70, 100); resolved(alpha); assert.equal(h.npcs.some(npc => npc.id === 13813), false);
  hp(alpha, 66, 100); resolved(alpha);
  const pack = h.npcs.find(npc => npc.id === 13813); assert.ok(pack); assert.equal(pack.target, p); assert.equal(alpha.said, 'Aarrooooo!');
  assert.ok(p.messages.includes('<col=e00a19>The dire wolf calls to its pack!'));
  assert.equal(alpha.animations.includes(6559), false, '6559 is its attack, not part of the call');
  assert.ok(p.log.some(row => row[0] === 'sendSound' && row[1] === 1736));
  hp(alpha, 30, 100); resolved(alpha); assert.equal(h.npcs.filter(npc => npc.id === 13813).length, 1, 'one call');
  hp(alpha, 0, 100); resolved(alpha); assert.equal(p.varbits.get(11184), 3); assert.equal(exitFrame().getOpFlags(), 1);
  assert.equal(pack.said, 'Aarrooooo!'); h.tick(3); assert.equal(pack.removed, true);
  // After the kill Exit leaves at once, and a click during the crawl does nothing.
  h.namedObjects.get('Cave').Exit({ player: p });
  assert.equal(p.prompt, null, 'after the kill Exit does not ask');
  h.tick(1); h.namedObjects.get('Cave').Exit({ player: p, option: 'exit' }); h.tick(1);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1499, 3130, 0]); assert.equal(p.getArea(), null);
  assert.equal(p.animations.filter(animation => animation === 11580).length, 2, 'one crawl in and one out');
  h.tick(1); assert.equal(p.blocked, false);
  talkMag(h, p, 'Alba', N.ALBA); h.continueUntil(p, () => p.text.startsWith('Kuani! Thank you so much'));
  assert.equal(p.varbits.get(11184), 4); assert.equal(h.quest.getStage(p), 6);
});

test('MAG wolf den: Quick-exit leaves at once while the alpha still lives, closing an open question', () => {
  const { h, p } = mag(); h.quest.setStage(p, 4); p.attrs.set('meat-and-greet:vars', 4 << 7 | 2 << 11);
  at(p, 1497, 3130); h.namedObjects.get('Wolf Den').Enter({ player: p }); h.tick(2);
  assert.equal(p.getLocation().getZ(), 1);
  h.namedObjects.get('Cave').Exit({ player: p });
  assert.equal(p.prompt.title, 'Are you sure you want to leave?');
  h.namedObjects.get('Cave')['Quick-exit']({ player: p, option: 'quick-exit' });
  assert.equal(p.prompt, null, 'Quick-exit closes the question it interrupts');
  h.tick(2);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1499, 3130, 0]); assert.equal(p.getArea(), null);
});

test('MAG wolf den: a login inside the den is moved back outside rather than stranded without the scene', () => {
  const { h, p } = mag(); h.quest.setStage(p, 4); p.attrs.set('meat-and-greet:vars', 4 << 7 | 2 << 11);
  p.moveTo(new core.Location(1486, 9502, 1));
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1499, 3130, 0]);
});

test('MAG recipe: Emelio sends the player to the connoisseurs (8), native portion menus, test kebab, Renata loves 4/2/1/3 (10)', () => {
  const { h, p } = mag(); h.quest.setStage(p, 6); p.attrs.set('meat-and-greet:vars', 4 << 7 | 4 << 11);
  talkMag(h, p, 'Emelio', N.EMELIO); h.continueUntil(p, () => p.text.startsWith('Head on out there')); assert.equal(h.quest.getStage(p), 8);
  h.continueUntil(p, () => !p.manager.getCurrent());
  talkMag(h, p, 'Emelio', N.EMELIO); continueToMenu(h, p); h.choose(p, 'I think so.');
  assert.equal(p.text, 'I think so.'); p.manager.advance();
  assert.match(p.text, /one portion each of meat/); for (const id of [11185, 11186, 11187, 11188]) assert.equal(p.varbits.get(id), 1);
  continueToMenu(h, p);
  assert.deepEqual(p.prompt.options, ['Adjust meat (currently at one portion).', 'Adjust salad (currently at one portion).',
    'Adjust spice (currently at one portion).', 'Adjust sauce (currently at one portion).', "I think that's perfect!"]);
  const pick = (ingredient, count) => {
    h.choose(p, p.prompt.options.find(option => option.startsWith(`Adjust ${ingredient}`)));
    assert.equal(p.prompt.title, `Adjust number of ${ingredient} portions to:`);
    h.choose(p, p.prompt.options.find(option => option.startsWith(count)));
    p.manager.advance(); continueToMenu(h, p);
  };
  pick('meat', 'Four'); assert.equal(p.varbits.get(11185), 4);
  assert.equal(p.prompt.options[0], 'Adjust meat (currently at four portions).');
  h.choose(p, 'Adjust meat (currently at four portions).'); assert.deepEqual(p.prompt.options, ['One.', 'Two.', 'Three.', 'Four (current).', 'Cancel.']);
  h.choose(p, 'Cancel.'); continueToMenu(h, p);
  pick('salad', 'Two'); pick('sauce', 'Three');
  h.choose(p, "I think that's perfect!"); p.manager.advance();
  assert.equal(p.text.replace(/<br>/g, '').replace(/\s+/g, ' '), 'Kuani! That gives us four portions of meat, two portions of salad, one portion of spice and three portions of sauce. Definitely happy with that?');
  continueToMenu(h, p); h.choose(p, 'Sounds good to me.');
  h.continueUntil(p, () => /Emelio gives you a kebab/.test(p.text)); assert.equal(p.items.get(I.TEST_KEBAB), 1); assert.equal(p.varbits.get(11189), 1);
  assert.ok(p.log.some(row => row.includes(I.TEST_KEBAB)));
  p.manager.reset();
  const renata = { performAnimation: a => { renata.animation = a.getId(); } };
  talkMag(h, p, 'Renata', N.RENATA, renata); assert.equal(p.text, 'What do you make of this?');
  p.manager.advance(); assert.equal(h.quest.getStage(p), 10); assert.equal(p.items.get(I.TEST_KEBAB), 0); assert.equal(renata.animation, 829);
  assert.equal(eatSounds(p), 1, 'the bite sounds as the verdict opens, on the same tick as live');
  assert.equal(p.text, 'This is brilliant! Amazing stuff!');
});

test('MAG the test kebab used on a connoisseur plays the taste test, as captured (RSProx 105797 OpNpcT on Vincens)', () => {
  const { h, p } = mag(); h.quest.setStage(p, 8);
  p.attrs.set('meat-and-greet:vars', (4 << 7 | 4 << 11 | 4 << 15 | 2 << 18 | 1 << 21 | 3 << 24 | 1 << 27) >>> 0);
  p.items.set(I.TEST_KEBAB, 1);
  const vincens = { performAnimation: a => { vincens.animation = a.getId(); } };
  const use = (itemId, npcId) => { const event = { player: p, itemId, npcId, target: vincens, handled: false }; h.hooks.onItemOnNpc[0](event); return event.handled; };
  assert.equal(use(I.TEST_KEBAB_2, N.VINCENS), false, 'only the test kebab');
  assert.equal(use(I.TEST_KEBAB, N.EMELIO), false, 'only on a connoisseur');
  assert.equal(use(I.TEST_KEBAB, N.VINCENS), true);
  assert.equal(p.text, 'What do you make of this?');
  p.manager.advance(); assert.equal(h.quest.getStage(p), 10); assert.equal(p.items.get(I.TEST_KEBAB), 0); assert.equal(vincens.animation, 829);
  assert.equal(p.text, 'This is brilliant! Amazing stuff!');
});

test('MAG a wrong recipe fails the taste test and Emelio reopens the portion menu with the current portions', () => {
  const { h, p } = mag(); h.quest.setStage(p, 8); p.attrs.set('meat-and-greet:vars', (4 << 7 | 4 << 11 | 1 << 15 | 1 << 18 | 1 << 21 | 1 << 24) >>> 0);
  p.items.set(I.TEST_KEBAB, 1);
  talkMag(h, p, 'Lucas', N.LUCAS); p.manager.advance(); assert.equal(p.text, 'Eww! This is awful.'); assert.equal(h.quest.getStage(p), 8);
  h.continueUntil(p, () => !p.manager.getCurrent());
  talkMag(h, p, 'Emelio', N.EMELIO); h.continueUntil(p, () => p.text.startsWith('Tatamo!'));
  // Wrapped lines keep their spacing: compare the words, not the line breaks.
  assert.match(p.text.replace(/\s*<br>\s*/g, ' ').replace(/\s+/g, ' '), /one portion of meat/); continueToMenu(h, p); assert.equal(p.prompt.options[0], 'Adjust meat (currently at one portion).');
});

test('MAG marketing and the Colosseum: kebabs (12/14), Lelia eats one (16/18), the advert, the minotaur fight (20) and the reward at 26', () => {
  const { h, p } = mag(); h.quest.setStage(p, 10); p.attrs.set('meat-and-greet:vars', 4 << 7 | 4 << 11);
  talkMag(h, p, 'Emelio', N.EMELIO); h.continueUntil(p, () => p.text.startsWith('You must visit Lelia')); assert.equal(h.quest.getStage(p), 12);
  p.manager.advance(); assert.match(p.text, /some kebabs/); assert.equal(h.quest.getStage(p), 14); assert.equal(p.items.get(I.TEST_KEBAB_2), 2);
  p.manager.reset(); at(p, 1820, 9485);
  const lelia = { performAnimation: a => { lelia.animation = a.getId(); } };
  talkMag(h, p, 'Lelia', N.LELIA, lelia); h.continueUntil(p, () => /Lelia eats the kebab/.test(p.text));
  assert.equal(h.quest.getStage(p), 16); assert.equal(p.items.get(I.TEST_KEBAB_2), 1); assert.equal(lelia.animation, 829); assert.equal(eatSounds(p), 1);
  h.continueUntil(p, () => p.text.startsWith('Yup.')); assert.equal(h.quest.getStage(p), 18);
  continueToMenu(h, p); assert.deepEqual(p.prompt.options, ['I think so.', 'I need to prepare first.']);
  h.choose(p, 'I think so.'); h.continueUntil(p, () => p.text === 'Right, get to it then.');
  p.manager.advance(); h.tick(2);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1824, 3098]); assert.equal(p.varbits.get(542), 1);
  assert.deepEqual(p.log.filter(row => /^sendHide(Npc|Obj)Ops$/.test(row[0])).map(row => row.slice(0, 2)), [['sendHideNpcOps', true], ['sendHideObjOps', true]], 'the advert hides ops, as captured');
  const cutscene = h.npcs.find(npc => npc.id === N.MINOTAUR_6); assert.deepEqual([cutscene.x, cutscene.y], [1824, 3111]);
  h.tick(1); assert.deepEqual(p.log.findLast(row => row[0] === 'sendCameraMoveTo').slice(1), [1819, 3099, 600, { rate: 232, rate2: 100 }]);
  assert.equal(p.getLocation().getY(), 3099, 'the player walks into view from the tick the camera moves (#8252)');
  h.tick(3); assert.match(p.text, /^Welcome, one and all/); assert.equal(p.getLocation().getY(), 3102, 'a tile a tick, still walking under the first line');
  const guarded = name => { const event = { player: p, handled: false }; h.emit(name, event); return event.handled; };
  assert.equal(guarded('player:world-input'), true, 'a click cannot close a line');
  const closedTabs = () => p.log.filter(row => row[0] === 'closeSubInterface').length, openedTabs = () => p.log.filter(row => row[0] === 'sendTabInterface').length;
  assert.equal(closedTabs(), 9, 'the advert closes the side tabs, as captured'); assert.equal(openedTabs(), 0);
  h.tick(3); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1824, 3105]); h.tick(2);
  assert.equal(p.getLocation().getY(), 3105, 'and stops there'); assert.equal(p.blocked, true, 'held throughout');
  h.continueUntil(p, () => p.text.startsWith('Indeed, observe')); assert.equal(p.animations.includes(829), false); p.manager.advance();
  assert.ok(p.animations.includes(829)); assert.equal(eatSounds(p), 2, "the player's bite sounds too"); assert.equal(p.text, '', 'an empty box for the bite');
  h.tick(1); assert.equal(p.text, 'Huh? Human... eat... friend?');
  h.continueUntil(p, () => p.text === 'Oh boy...'); p.manager.advance();
  assert.equal(h.quest.getStage(p), 20); assert.equal(p.items.get(I.TEST_KEBAB_2), 0);
  h.tick(2); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1824, 3105]);
  const minotaur = h.npcs.find(npc => npc.id === N.MINOTAUR_7); assert.deepEqual([minotaur.x, minotaur.y], [1824, 3113]); assert.equal(cutscene.removed, true);
  assert.ok(p.log.some(row => row[0] === 'sendObject' && row[1].getId() === 54689));
  assert.deepEqual(p.log.filter(row => /^sendHide(Npc|Obj)Ops$/.test(row[0])).slice(-2).map(row => row[1]), [false, false], 'the fight shows ops again');
  h.tick(2); assert.equal(p.blocked, false); assert.equal(minotaur.target, p, 'it attacks unprompted (#8252)');
  assert.equal(guarded('player:world-input'), false, 'the fight is played with clicks'); assert.ok(openedTabs() >= 9, 'and with the side tabs back');
  h.hooks.onNpcDeath[0]({ npc: minotaur, npcId: N.MINOTAUR_7, killer: p });
  h.tick(1); assert.equal(h.quest.getStage(p), 22); h.tick(2);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1820, 9484]); assert.equal(p.getArea(), null);
  h.tick(4); assert.match(p.text, /^You put on a good performance in there/);
  h.continueUntil(p, () => p.text.startsWith('Now, I need to get things ready')); assert.equal(h.quest.getStage(p), 24);
  h.continueUntil(p, () => !p.manager.getCurrent());
  talkMag(h, p, 'Emelio', N.EMELIO); h.continueUntil(p, () => p.text === 'Right...'); assert.equal(h.quest.isComplete(p), false);
  p.manager.advance(); assert.equal(h.quest.getStage(p), 26); assert.deepEqual(p.xp, [[core.Skill.COOKING.getIndex(), 8000]]);
});

test("MAG minotaur: three melee swings then the Moo! magic, and each threshold's Moooooo! shout makes it a tick faster", () => {
  const { h } = mag();
  const Method = h.hooks.registerNpcCombatMethodProvider[0];
  const minotaur = { animations: [], graphics: [], performAnimation: a => minotaur.animations.push(a.getId()), performGraphic: g => minotaur.graphics.push(g.id), forceChat: text => { minotaur.said = text; }, isPlayer: () => false };
  const target = player();
  // A fresh method per swing, as the provider builds them: the fight state stays on the NPC.
  const swing = () => { const method = new Method(minotaur); const speed = method.attackSpeed(minotaur); method.start(minotaur, target); return speed; };
  assert.deepEqual([swing(), swing(), swing()], [5, 5, 5]); assert.deepEqual(minotaur.animations, [11584, 11584, 11584]);
  h.tick(2); assert.equal(minotaur.said, undefined); h.tick(1); assert.equal(minotaur.said, 'Moo!', 'the warning half a cycle before the magic swing');
  assert.equal(swing(), 5); assert.equal(minotaur.animations.at(-1), 11585); assert.deepEqual(minotaur.graphics, [2950]);
  minotaur.__minotaurFight.shouts++; assert.equal(swing(), 3); assert.equal(minotaur.animations.at(-1), 11586); assert.equal(minotaur.said, 'Moooooo!');
  assert.equal(target.log.filter(row => row[0] === 'sendCameraShake').length, 3);
  assert.equal(swing(), 4, 'a tick faster after the shout');
  assert.deepEqual(target.log.filter(row => row[0] === 'sendSound').map(row => row[1]), [9707], 'the shout sound only: the magic swing has none of its own');
});

test('MAG a death in the minotaur fight puts the grave and the respawn in the Colosseum lobby, where Lelia lets the player back in', () => {
  const { h, p } = mag(); h.quest.setStage(p, 20); at(p, 1820, 9485);
  const lelia = { performAnimation: noop };
  talkMag(h, p, 'Lelia', N.LELIA, lelia); continueToMenu(h, p); h.choose(p, 'I think so.'); p.manager.advance(); h.tick(4);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1824, 3105]);
  const grave = { player: p, tile: null }; h.emit('gravestones:grave-location', grave); assert.deepEqual(grave.tile, { x: 1820, y: 9484, z: 0 });
  const death = { player: p, handled: false }; h.hooks.onPlayerDeath[0](death);
  assert.equal(death.handled, true); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1820, 9484]); assert.equal(p.getArea(), null);
  assert.equal(h.npcs.find(npc => npc.id === N.MINOTAUR_7).removed, true);
  const outside = { player: p, tile: null }; h.emit('gravestones:grave-location', outside); assert.equal(outside.tile, null, 'only inside the fight');
});

test('MAG migrates the old 0-7 stage saves onto the captured stages once', () => {
  const { h } = mag();
  const old = (stage, bits = 0) => { const p = player(); p.attrs.set('quest.meat_and_greet.stage', stage); p.attrs.set('quest.meat_and_greet.bits', bits); h.emit('player:bootstrap-complete', { player: p }); return p; };
  assert.equal(h.quest.getStage(old(1, 1 << 1)), 4);
  const delivering = old(1, (1 << 1) | (1 << 3)); assert.equal(delivering.varbits.get(11183), 4); assert.equal(delivering.varbits.get(11184), 3);
  assert.equal(h.quest.getStage(old(2)), 6); assert.equal(h.quest.getStage(old(5, 1 << 5)), 18); assert.equal(h.quest.getStage(old(5, 1 << 6)), 20);
  const done = old(7); assert.equal(h.quest.getStage(done), 26);
  h.emit('player:bootstrap-complete', { player: done }); assert.equal(h.quest.getStage(done), 26, 'only once');
});

// ---------------------------------------------------------------------------
// At First Light (RSProx 1695, ticks 5134-5763)
// ---------------------------------------------------------------------------
function afl() {
  const h = harness('AtFirstLight'), p = player();
  (h.events['quest:is-complete'] ??= []).push(event => { if (['children_of_the_sun', 'eagles_peak'].includes(event.key)) event.complete = true; });
  p.attrs.set('at-first-light:stage-version', 1);
  return { h, p };
}
const talkAfl = (h, p, name, npcId) => h.namedNpcs.get(name)['Talk-to']({ player: p, npcId, npc: null });
const objectClick = (h, p, id, clickType = 1) => (h.hooks.onObjectInteraction ?? []).forEach(fn => fn({ player: p, objectId: id, clickType,
  definition: { id, getActions: () => ({ 53020: ['Pick'], 53022: ['Pick'], 53011: ['Check'], 50880: ['Set-up'] })[id] ?? [] } }));

test('AFL stages 1-4 as captured: Verity names Wolf (2), the mouse (3), Kiko distracted, the bed checked, the pyre fox hint (4)', () => {
  const { h, p } = afl();
  h.talk(p, N.GUILDMASTER_APATURA); continueToMenu(h, p); h.choose(p, 'Can I help you with anything?');
  continueToMenu(h, p); h.choose(p, 'Yes.'); assert.equal(h.quest.getStage(p), 1); assert.equal(p.varbits.get(9841), 1);
  assert.ok(p.messages.includes("You've started a new quest: <col=081190>At First Light</col>"));
  p.manager.reset();
  talkAfl(h, p, 'Guild Scribe Verity', N.GUILD_SCRIBE_VERITY); h.continueUntil(p, () => p.text.startsWith('If anyone did'));
  assert.equal(h.quest.getStage(p), 2); h.continueUntil(p, () => !p.manager.getCurrent());
  talkAfl(h, p, 'Guild Hunter Wolf (Master)', N.GUILD_HUNTER_WOLF_MASTER_); h.continueUntil(p, () => p.text.startsWith("He's very easy to distract"));
  assert.equal(h.quest.getStage(p), 3);
  h.continueUntil(p, () => /small toy mouse/.test(p.text)); assert.equal(p.items.get(I.TOY_MOUSE), 1); assert.equal(p.varbits.get(9843), 1);
  p.manager.reset();
  // Wind belongs to construction/ClockworkToys.Construction.js (tests/construction-clockwork-toys.test.cjs).
  assert.equal(h.itemActions.get('Toy mouse')?.Wind, undefined, 'the quest leaves Wind to the clockwork toys');
  p.items.set(I.TOY_MOUSE, 0); p.items.set(I.TOY_MOUSE_WOUND_, 1);
  p.amulet = I.CATSPEAK_AMULET; // Kiko's "A mouse? Fantastic!" needs catspeak (#8549)
  h.hooks.onItemOnNpc[0]({ player: p, itemId: I.TOY_MOUSE_WOUND_, npcId: N.GUILD_HUNTER_KIKO });
  assert.equal(p.items.get(I.TOY_MOUSE_WOUND_), 0); assert.equal(p.varbits.get(9839), 1); assert.equal(p.text, 'Here you go, little guy.');
  p.manager.advance(); assert.equal(p.text, 'A mouse? Fantastic!'); p.manager.reset();
  objectClick(h, p, 53011); assert.match(p.text, /You check the cat's bed/); assert.equal(p.varbits.get(9837), 1); assert.equal(h.quest.getStage(p), 3);
  p.manager.reset();
  talkAfl(h, p, 'Guild Hunter Wolf (Master)', N.GUILD_HUNTER_WOLF_MASTER_); h.continueUntil(p, () => p.text.startsWith('Why not?'));
  assert.equal(h.quest.getStage(p), 3); p.manager.advance(); assert.equal(h.quest.getStage(p), 4);
});

test('AFL Fox: found at 5 (bushes pickable then), poultice 6, sample 7, Atza 8 with the pile, trimmed fur 9, report 10', () => {
  const { h, p } = afl(); h.quest.setStage(p, 4); p.items.set(I.JERBOA_TAIL, 2); p.items.set(I.HAMMER, 1);
  talkAfl(h, p, 'Guild Hunter Fox', N.GUILD_HUNTER_FOX); h.continueUntil(p, () => p.text.startsWith("Don't forget"));
  assert.equal(h.quest.getStage(p), 5); p.manager.reset();
  objectClick(h, p, 53020); assert.ok(p.animations.includes(10094)); assert.equal(p.items.get(I.SMOOTH_LEAF) ?? 0, 0);
  h.tick(2); assert.equal(p.items.get(I.SMOOTH_LEAF), 1); assert.match(p.text, /smooth leaf/); p.manager.reset();
  objectClick(h, p, 53022); h.tick(2); assert.equal(p.items.get(I.STICKY_LEAF), 1); p.manager.reset();
  h.hooks.onItemOnItem[0]({ player: p, usedItemId: I.SMOOTH_LEAF, usedWithItemId: I.JERBOA_TAIL });
  assert.equal(p.items.get(I.MAKESHIFT_POULTICE), 1); assert.equal(p.items.get(I.JERBOA_TAIL), 1); assert.ok(p.animations.includes(10097));
  assert.match(p.text, /makeshift poultice/); p.manager.reset();
  talkAfl(h, p, 'Guild Hunter Fox', N.GUILD_HUNTER_FOX); h.continueUntil(p, () => /give the poultice/.test(p.text));
  assert.equal(h.quest.getStage(p), 6); assert.equal(p.items.get(I.MAKESHIFT_POULTICE), 0);
  h.continueUntil(p, () => p.text.startsWith("Well, it's your lucky day! Take")); assert.equal(h.quest.getStage(p), 7);
  h.continueUntil(p, () => /fur sample/.test(p.text)); assert.equal(p.items.get(I.FUR_SAMPLE), 1); assert.equal(p.varbits.get(9842), 1);
  p.manager.reset();
  h.namedNpcs.get('Atza')['Talk-to']({ player: p, npcId: N.ATZA }); h.continueUntil(p, () => /give the fur sample/.test(p.text));
  assert.equal(h.quest.getStage(p), 8); h.continueUntil(p, () => p.text.startsWith("It's all in that pile")); assert.equal(p.varbits.get(9840), 1);
  p.manager.reset();
  objectClick(h, p, 50880); assert.ok(p.animations.includes(3676)); h.tick(2); assert.match(p.text, /^So anyway/);
  // After each of the player's two lines the chat closes for two ticks of building (pauseTicks).
  h.continueUntil(p, () => p.text.startsWith('Well, he actually')); p.manager.advance(); h.tick(2); assert.match(p.text, /^Shouldn't you/);
  h.continueUntil(p, () => p.text.startsWith('Oh he')); p.manager.advance(); h.tick(2);
  assert.equal(p.text, 'All done!'); assert.equal(p.varbits.get(9840), 2);
  h.continueUntil(p, () => /trimmed fur/.test(p.text)); assert.equal(h.quest.getStage(p), 9); assert.equal(p.items.get(I.TRIMMED_FUR), 1);
  p.manager.reset();
  talkAfl(h, p, 'Guild Hunter Fox', N.GUILD_HUNTER_FOX); h.continueUntil(p, () => /gives you a report/.test(p.text));
  assert.equal(h.quest.getStage(p), 10); assert.equal(p.items.get(I.FOXS_REPORT), 1);
});

test('AFL report to Verity keeps 10, the tail on the bed repairs it (11) and Apatura completes at 12 after her last line', () => {
  const { h, p } = afl(); h.quest.setStage(p, 10); p.items.set(I.FOXS_REPORT, 1); p.items.set(I.TRIMMED_FUR, 1); p.items.set(I.JERBOA_TAIL, 1); p.items.set(I.NEEDLE, 1);
  talkAfl(h, p, 'Guild Scribe Verity', N.GUILD_SCRIBE_VERITY); assert.match(p.text, /give Fox's report/);
  assert.equal(p.varbits.get(9836), 1); assert.equal(h.quest.getStage(p), 10); assert.equal(p.items.get(I.FOXS_REPORT), 0);
  p.manager.reset();
  h.hooks.onItemOnObject[0]({ player: p, itemId: I.JERBOA_TAIL, objectId: 53011 });
  assert.match(p.text, /carefully fix up/); assert.equal(h.quest.getStage(p), 11); assert.equal(p.varbits.get(9838), 1);
  assert.ok(p.animations.includes(10794)); assert.deepEqual(p.xp, [[core.Skill.CRAFTING.getIndex(), 10]]);
  assert.equal(p.items.get(I.JERBOA_TAIL), 0); assert.equal(p.items.get(I.TRIMMED_FUR), 0);
  p.manager.reset();
  h.talk(p, N.GUILDMASTER_APATURA); h.continueUntil(p, () => p.text.startsWith('Actually...')); assert.equal(h.quest.isComplete(p), false);
  p.manager.advance(); assert.equal(h.quest.getStage(p), 12);
});

test('AFL migrates the old stage model once (bed check, poultice and report steps)', () => {
  const { h } = afl();
  const old = (stage, flags = 0, items = {}) => { const p = player(); p.attrs.set('quest.at_first_light.stage', stage); p.attrs.set('quest.at_first_light.flags', flags);
    for (const [id, n] of Object.entries(items)) p.items.set(Number(id), n); h.emit('player:bootstrap-complete', { player: p }); return p; };
  const bed = old(4); assert.equal(h.quest.getStage(bed), 3); assert.equal(bed.varbits.get(9837), 1);
  assert.equal(h.quest.getStage(old(5)), 4); assert.equal(h.quest.getStage(old(6)), 5);
  assert.equal(h.quest.getStage(old(7)), 6); assert.equal(h.quest.getStage(old(7, 0, { [I.FUR_SAMPLE]: 1 })), 7);
  const delivered = old(11); assert.equal(h.quest.getStage(delivered), 10); assert.equal(delivered.varbits.get(9836), 1);
  assert.equal(h.quest.getStage(old(11, 1)), 11);
});

test('EAA favour menu offers the acceptance beside "Not right now." with or without One Small Favour', () => {
  for (const osf of [true, false]) {
    const h = harness('EthicallyAcquiredAntiquities'), p = player();
    (h.events['quest:is-complete'] ??= []).push(event => { if (event.key === 'one_small_favour') event.complete = osf; });
    h.quest.setStage(p, 10); at(p, 1741, 3135);
    h.namedNpcs.get('Trader Crewmember')['Talk-to']({ player: p, npcId: 9371 }); continueToMenu(h, p); h.choose(p, 'Have you seen a man with a case?');
    continueToMenu(h, p);
    const accept = osf ? 'As long as it is just the one favour...' : 'Sure. What do you need?';
    assert.deepEqual(p.prompt.options, [accept, 'Not right now.']);
    h.choose(p, accept); h.continueUntil(p, () => /tattered sails/.test(p.text)); assert.equal(h.quest.getStage(p), 12);
  }
});

test("AFL keeps its line hooks when The Corsair Curse's line handler runs after it", () => {
  const { h, p } = afl();
  require('../plugins/quests/quests/CorsairCurse.Quest')(h.api);
  const quest = runtime.getRegisteredQuests().find(q => q.key === 'at_first_light');
  quest.setStage(p, 1);
  const line = h.line(p, N.GUILD_SCRIBE_VERITY, "If anyone did, it would've been Wolf. She's always getting Fox into some kind of trouble.");
  line.before(); assert.equal(quest.getStage(p), 2);
});

// ---------------------------------------------------------------------------
// Twilight's Promise (RSProx 1695, ticks 400-2423)
// ---------------------------------------------------------------------------
function tp() {
  const h = harness('TwilightPromise'), p = player();
  (h.events['quest:is-complete'] ??= []).push(event => { if (event.key === 'children_of_the_sun') event.complete = true; });
  (h.events['quest:is-started'] ??= []).push(event => { if (event.key === 'the_heart_of_darkness') event.started = false; });
  return { h, p };
}
/** A scene position as the source tile it stands for: the quest's scenes play in a copy of the map. */
function src(p, location) {
  const area = p.getArea?.();
  const at = area?.toSource && area.contains(location) ? area.toSource(location) : location;
  return [at.getX(), at.getY()];
}
/** The scene's copy, checked against the capture's rebuild_region: 13 x 13 chunks from `sourceChunk`, every plane. */
function assertCopy(p, [chunkX, chunkY]) {
  const area = p.getArea();
  assert.ok(area instanceof core.TemplatedInstanceArea, 'the scene plays in an instance');
  assert.ok(area.getBaseX() >= 8192, 'outside the real map');
  assert.equal(area.widthChunks, 13); assert.equal(area.heightChunks, 13);
  for (const z of [0, 3]) {
    assert.deepEqual(area.getChunk(z, 0, 0), { sourceChunkX: chunkX, sourceChunkY: chunkY, sourcePlane: z, rotation: 0 });
    assert.deepEqual(area.getChunk(z, 12, 12), { sourceChunkX: chunkX + 12, sourceChunkY: chunkY + 12, sourcePlane: z, rotation: 0 });
  }
  return area;
}
const mockNpc = (id, x, y) => ({ getId: () => id, getLocation: () => new core.Location(x, y, 0), isRegistered: () => true, performAnimation: noop, forceChat: noop });
function tpTalk(h, p, npcId, npc = null) {
  const variant = (h.hooks.onNpcDialogueVariant ?? []).map(fn => fn({ player: p, npcId, npc })).find(Boolean);
  assert.ok(variant, `no variant for ${npcId}`);
  runtime.startTranscript(h.api, p, npcId, h.quest.name, variant, null, npc);
  return variant;
}
const finish = (h, p) => { h.continueUntil(p, () => !p.manager.getCurrent() && !p.prompt); };
const lastBox = (p) => p.log.filter(row => row[0] === 'sendItemOnInterfaces').at(-1);

test('TP: the twins start it (2) and point to the temple (4); Metzli moves it to 6 and 8; the crypt to 10 and 12', () => {
  const { h, p } = tp();
  tpTalk(h, p, N.ENNIUS_TULLUS_2); continueToMenu(h, p); assert.equal(p.prompt.title, "Start the Twilight's Promise quest?");
  h.choose(p, 'Yes.'); assert.equal(h.quest.getStage(p), 2);
  assert.ok(p.messages.includes("You've started a new quest: <col=081190>Twilight's Promise</col>"));
  h.continueUntil(p, () => p.text === 'Where do I find this temple?'); assert.equal(h.quest.getStage(p), 2);
  p.manager.advance(); assert.equal(p.text, 'On the other side of the bazaar, south of here.'); assert.equal(h.quest.getStage(p), 2);
  p.manager.advance(); assert.equal(p.text, 'Okay. Guess I should get going then.'); assert.equal(h.quest.getStage(p), 4);
  finish(h, p);
  const metzli = mockNpc(13376, 1698, 3088);
  tpTalk(h, p, N.METZLI_TEOKAN_OF_RANUL, metzli);
  h.continueUntil(p, () => p.text.startsWith('Yes. As Teokan of Ranul')); assert.equal(h.quest.getStage(p), 6);
  continueToMenu(h, p); h.choose(p, "I'm meant to be meeting Prince Itzla here.");
  h.continueUntil(p, () => p.text.startsWith('Yes you are.')); assert.equal(h.quest.getStage(p), 8);
  p.manager.reset(); p.prompt = null;
  const prince = mockNpc(13378, 1683, 9515);
  tpTalk(h, p, N.PRINCE_ITZLA_ARKAN_3, prince);
  h.continueUntil(p, () => p.text.startsWith("You're quite right, of course.")); assert.equal(h.quest.getStage(p), 10);
  h.continueUntil(p, () => p.text.startsWith('Then it sounds like we')); assert.equal(h.quest.getStage(p), 12);
});

test('TP crypt gate: the open leaf and gateway stand for the party, then the gate shuts two ticks after crossing', () => {
  const { h, p } = tp(); h.quest.setStage(p, 8);
  require('../plugins/skills/agility/ObstacleRunner.Agility').init(h.api);
  p.moveTo(new core.Location(1698, 9497, 0));
  const gate = {
    getId: () => 50861,
    getType: () => 0,
    getFace: () => 3,
    getLocation: () => new core.Location(1698, 9496, 0),
  };
  h.namedObjects.get('Gate').Open({ player: p, definition: { id: 50861 }, objectId: 50861, object: gate });
  const open = h.objects.find(object => object.getId() === 50862);
  const gateway = h.objects.find(object => object.getId() === 38848);
  assert.ok(open, 'the open leaf is registered in the world, not just sent to the clicker');
  assert.ok(gateway, 'the captured inviswall stands on the gate tile');
  assert.deepEqual([open.getLocation().getX(), open.getLocation().getY(), open.getFace()], [1698, 9495, 0]);
  assert.ok(!p.log.some(row => row[0] === 'sendSong' && row[1] === 810), 'the rev 242 gate plays no quest track of its own');
  h.tick(6);
  assert.equal(h.objects.some(object => object.getId() === 50862 || object.getId() === 38848), false);
  assert.ok(h.objects.some(object => object.getId() === 50861), 'the closed gate is back');
});

test('TP: Furia hands over the crest in its item box (14), showing the crest box to each group of knights', () => {
  const { h, p } = tp(); h.quest.setStage(p, 12);
  tpTalk(h, p, N.FURIA_TULLUS_2);
  h.continueUntil(p, () => p.text === 'Furia gives you a crest.');
  assert.equal(lastBox(p)[2], I.VARLAMORE_CREST); assert.equal(p.items.get(I.VARLAMORE_CREST), 1);
  assert.equal(h.quest.getStage(p), 14); assert.equal(p.varbits.get(9833), 1); assert.equal(p.varbits.get(9834), 1);
  p.manager.reset(); p.prompt = null;
  tpTalk(h, p, N.KNIGHT_OF_VARLAMORE_9);
  h.continueUntil(p, () => p.text === 'You show the crest to the knights.'); assert.equal(lastBox(p)[2], I.VARLAMORE_CREST);
  h.continueUntil(p, () => p.text.startsWith('Well, this doesn')); assert.equal(p.varbits.get(9829), 1);
});

test('TP bazaar: the man in blue gives up the amulet a tick after the attempt (2); handing it in makes 3 and 16', () => {
  const { h, p } = tp(); h.quest.setStage(p, 14); p.attrs.set('quest.twilights_promise.recruits', 1);
  const event = { player: p, npcId: N.CITIZEN_27, npc: mockNpc(13399, 1686, 3108) };
  assert.equal(h.namedNpcs.get('Citizen').Pickpocket(event), true);
  assert.deepEqual(p.messages, ["You attempt to pick the man's pocket."]);
  h.tick(1); assert.equal(p.messages.at(-1), "You pick the man's pocket and find the stolen amulet.");
  assert.equal(p.text, "You pick the man's pocket and find the stolen amulet."); assert.equal(lastBox(p)[2], I.STOLEN_AMULET);
  assert.equal(p.items.get(I.STOLEN_AMULET), 1); assert.equal(p.varbits.get(9829), 2);
  p.manager.reset();
  tpTalk(h, p, N.KNIGHT_OF_VARLAMORE_9);
  h.continueUntil(p, () => p.text === 'You give the amulet to the knights.');
  assert.equal(p.items.get(I.STOLEN_AMULET), 0); assert.equal(p.varbits.get(9829), 3); assert.equal(h.quest.getStage(p), 16);
});

test("TP cothon: only the crate at 1778,3149 holds the weapons, in the capture's two-item box", () => {
  const { h, p } = tp(); h.quest.setStage(p, 14); p.attrs.set('quest.twilights_promise.recruits', 1 << 2);
  const search = (x, y, id = 50870) => { p.manager.reset(); h.namedObjects.get(id === 50870 ? 'Crate' : 'Crates').Search({ player: p, definition: { id }, objectId: id, location: { x, y, z: 0 } }); };
  search(1738, 3130); assert.equal(p.messages.at(-1), "You search the crate, but you don't find the weapons you're looking for.");
  search(1778, 3149); assert.ok(p.log.some(row => row[0] === 'text' && /full of weapons/.test(row[2])));
  const box = p.log.filter(row => row[0] === 'sendItemOnInterfaces').slice(-2).map(row => row[2]);
  assert.deepEqual(box, [1279, 1311]); assert.equal(p.varbits.get(9830), 2);
  p.manager.reset(); tpTalk(h, p, N.KNIGHT_OF_VARLAMORE_13);
  h.continueUntil(p, () => p.text === 'Great!'); assert.equal(p.varbits.get(9830), 3); assert.equal(h.quest.getStage(p), 16);
});

test('TP pub: Azali left behind is the follower until she is back at the pub, both told on one tick (rsprox 242/900261 t1711)', () => {
  const { h, p } = tp(); h.quest.setStage(p, 14); p.items.set(I.VARLAMORE_CREST, 1);
  tpTalk(h, p, N.KNIGHT_OF_VARLAMORE_15);
  h.continueUntil(p, () => p.text.startsWith('Ohh...'));
  const azali = h.npcs.find(npc => npc.id === 13393), named = (13393 << 16) | azali.index;
  finish(h, p);
  at(p, 1721, 3120);
  h.hooks.onPlayerProcess.forEach(fn => fn({ player: p }));
  const seen = [];
  for (let n = 0; n < 6; n++) { h.tick(1); seen.push([p.configs.get(447) === named, p.varbits.get(9834)]); }
  assert.ok(azali.removed);
  assert.deepEqual(seen.at(-1), [false, 1]); assert.equal(p.configs.get(447), -1);
  for (const [follows, told] of seen) assert.equal(follows, told === 2, JSON.stringify(seen));
});

test('TP pub: Azali follows (9834=2) and the fountain scene sobers her (pub 2, 9834=3); her answer makes 3', () => {
  const { h, p } = tp(); h.quest.setStage(p, 14); p.items.set(I.VARLAMORE_CREST, 1);
  tpTalk(h, p, N.KNIGHT_OF_VARLAMORE_15);
  h.continueUntil(p, () => p.text.startsWith('Ohh...'));
  assert.equal(p.varbits.get(9831), 1); assert.equal(p.varbits.get(9834), 2);
  const azali = h.npcs.find(npc => npc.id === 13393); assert.ok(azali); assert.equal(azali.following, p);
  assert.deepEqual([azali.x, azali.y], [1721, 3075]);
  // follower_npc: what the client reads the follower from, and Quest Helper that she is with you (id << 16 | index).
  assert.equal(p.configs.get(447), (13393 << 16) | azali.index);
  finish(h, p);
  at(p, 1756, 3070); azali.moveTo(new core.Location(1755, 3069, 0));
  h.hooks.onPlayerProcess.forEach(fn => fn({ player: p }));
  assert.ok(azali.removed); assert.equal(p.configs.get(447), -1); h.tick(2);
  const actors = h.npcs.filter(npc => !npc.removed).map(npc => npc.id);
  assert.ok(actors.includes(12913) && actors.includes(12930));
  assertCopy(p, [213, 377]); assert.deepEqual(src(p, p.getLocation()), [1756, 3070]);
  h.tick(1); assert.ok(p.log.some(row => row[0] === 'sendCameraMoveTo' && row[3] === 650
    && src(p, new core.Location(row[1], row[2], 0)).join() === '1760,3060'));
  const bather = h.npcs.find(npc => npc.id === 12913);
  h.tick(4);
  assert.deepEqual(src(p, bather.getLocation()), [1756, 3068],
    'Azali walks the last two tiles instead of teleporting into the fountain');
  h.tick(3);
  assert.deepEqual(src(p, bather.getLocation()), [1757, 3068], 'the walk reaches the fountain tile before the splash');
  assert.equal(bather.hasFlag('movement:ignore-clipping'), true, "the walk carries the scene's scoped clipping bypass");
  h.tick(1); assert.ok(h.npcs.find(npc => npc.id === 12930).animations.includes(10942));
  assert.equal(bather.hasFlag('movement:ignore-clipping'), false, 'the bypass ends with the walk, before the splash removes her');
  h.tick(6); assert.equal(p.varbits.get(9831), 2); assert.equal(p.varbits.get(9834), 3);
  h.tick(6); assert.equal(p.text, 'Oh boy...');
  h.continueUntil(p, () => p.text.startsWith('This day is the worst')); assert.equal(p.varbits.get(9831), 3); assert.equal(h.quest.getStage(p), 16);
});

test('TP fountain: production movement only reaches the clipped fountain tile inside the scene bypass', () => {
  const { MovementQueue } = require('../dist/game/model/movement/MovementQueue');
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1757, 3068);
  let location = new core.Location(1755, 3068, 0), bypass = false;
  const azali = {
    getId: () => 12913, isPlayer: () => false, isNpc: () => true, getAsNpc: () => azali,
    getLocation: () => location, setLocation: next => { location = next; },
    getSize: () => 1, getPrivateArea: () => null, getWalkClipArea: () => null, getTeleportSerial: () => 0, getArea: () => null,
    getTimers: () => ({ has: () => false }), isNeedsPlacement: () => false,
    getFollowing: () => null, getMovementSteps: () => 1,
    hasFlag: flag => flag === MovementQueue.IGNORE_CLIPPING_FLAG && bypass,
    canWalkThroughNPCs: () => false, canWalkThroughPlayers: () => false, setWalkingDirection: noop, setRunningDirection: noop,
  };
  const movement = new MovementQueue(azali);
  assert.equal(movement.canWalkTo(new core.Location(1757, 3068, 0)), false, 'the real map clips the fountain tile');
  movement.addSteps(new core.Location(1757, 3068, 0));
  movement.process();
  assert.deepEqual([location.getX(), location.getY()], [1756, 3068]);
  movement.process();
  assert.deepEqual([location.getX(), location.getY()], [1756, 3068], 'ordinary movement stops on the tile before the fountain');
  assert.equal(movement.hasPendingWork(), true);
  bypass = true; // what beginFountain sets on Azali for the last two tiles
  movement.process();
  assert.deepEqual([location.getX(), location.getY()], [1757, 3068], 'the scene bypass walks onto the fountain tile');
  bypass = false; // what beginFountain clears before the splash
  location = new core.Location(1755, 3068, 0);
  assert.equal(movement.canWalkTo(new core.Location(1757, 3068, 0)), false, 'ordinary collision applies once the bypass ends');
});

test('TP Mezan prays against a style used four times, falls without dying and answers in the lobby', () => {
  const { h, p } = tp(); h.quest.setStage(p, 14); p.attrs.set('quest.twilights_promise.recruits', 1 << 6);
  tpTalk(h, p, N.KNIGHT_OF_VARLAMORE_21); continueToMenu(h, p); h.choose(p, "I'm ready. Let's do this.");
  h.continueUntil(p, () => p.text === 'Kuani!'); p.manager.advance(); h.tick(2);
  const mezan = h.npcs.find(npc => npc.id === 12916 && !npc.removed); assert.ok(mezan);
  assertCopy(p, [222, 381]); assert.equal(p.getArea().getMusicTrack(p), 775, "vmq1_cs3_01 plays in Mezan's spar (tick 1984)");
  const prayers = []; Object.assign(mezan, { getPrayerActive: () => prayers, setPrayerActive: (id, on) => { prayers[id] = on; }, getHeadIcon: () => mezan.icon ?? -1, setHeadIcon: icon => { mezan.icon = icon; } });
  const hit = (type) => { const parts = [{ damage: 5, setDamage(v) { this.damage = v; } }]; return { getCombatType: () => type, getHits: () => parts, updateTotalDamage: noop, parts }; };
  for (let i = 0; i < 4; i++) h.hooks.onCombatHitResolved.forEach(fn => fn({ attacker: p, target: mezan, hit: hit(core.CombatType.MELEE) }));
  h.tick(1); assert.equal(mezan.__tpProtecting, 'melee'); assert.ok(['Ralos will defend me!', "Ralos' light protects me!", 'Shield me, Ralos!'].includes(mezan.said));
  const blocked = hit(core.CombatType.MELEE); h.hooks.onNpcHitModify.forEach(fn => fn({ npc: mezan, hit: blocked })); assert.equal(blocked.parts[0].damage, 0);
  const event = { npc: mezan, preventDeath: false }; h.hooks.onNpcBeforeDeath.forEach(fn => fn(event)); assert.equal(event.preventDeath, true);
  h.tick(2); assert.equal(p.varbits.get(9832), 2);
  h.tick(6); assert.deepEqual(src(p, p.getLocation()), [1803, 9521], 'the player returns to the captured lobby tile');
  const lobbyMezan = require('../data/definitions/npc-spawns.json').find(row => row.id === 13396 && row.name === 'Knight of Varlamore');
  assert.deepEqual([lobbyMezan.x, lobbyMezan.y, lobbyMezan.direction], [1804, 9520, 2], 'the stationary lobby Mezan anchor matches his captured post-fight tile and facing');
  assert.match(p.text, /^You fought well in there/);
  h.continueUntil(p, () => p.text === 'Perfect! Thanks.'); assert.equal(p.varbits.get(9832), 3); assert.equal(h.quest.getStage(p), 16);
});

test('TP Mezan Quick-exit returns to the captured lobby tile beside the stationary NPC spawn', () => {
  const { h, p } = tp(); h.quest.setStage(p, 14); p.attrs.set('quest.twilights_promise.recruits', 1 << 6);
  tpTalk(h, p, N.KNIGHT_OF_VARLAMORE_21); continueToMenu(h, p); h.choose(p, "I'm ready. Let's do this.");
  h.continueUntil(p, () => p.text === 'Kuani!'); p.manager.advance(); h.tick(2);
  assertCopy(p, [222, 381]);
  const event = { player: p };
  h.namedObjects.get('Gate')['Quick-exit'](event);
  assert.equal(event.handled, true);
  assert.deepEqual(src(p, p.getLocation()), [1803, 9521], 'Quick-exit uses the same captured return tile as the fight result');
  const lobbyMezan = require('../data/definitions/npc-spawns.json').find(row => row.id === 13396 && row.name === 'Knight of Varlamore');
  assert.deepEqual([lobbyMezan.x, lobbyMezan.y, lobbyMezan.direction], [1804, 9520, 2], 'the lobby NPC stays on his recorded post-fight tile and facing');
});

test('TP judgement: the crest goes back (24), the letter (26) and its paper (28), then the verdict (30, 32) and Regulus (34)', () => {
  const { h, p } = tp(); h.quest.setStage(p, 22); p.items.set(I.VARLAMORE_CREST, 1);
  tpTalk(h, p, N.FURIA_TULLUS_2); h.continueUntil(p, () => p.text === "We'll keep the knights busy until you're done.");
  assert.equal(h.quest.getStage(p), 24); assert.equal(p.items.get(I.VARLAMORE_CREST), 0); assert.equal(p.varbits.get(11123), 1); assert.equal(p.varbits.get(9834), 0);
  finish(h, p);
  const chest = (id) => ({ getLocation: () => new core.Location(1648, 3142, 2), getType: () => 10, getFace: () => 0, getId: () => id });
  h.namedObjects.get('Chest').Open({ player: p, definition: { id: 50865 }, objectId: 50865, object: chest(50865) });
  assert.equal(p.messages.at(-1), 'You search the chest, but find nothing of interest.');
  h.namedObjects.get('Chest').Open({ player: p, definition: { id: 50866 }, objectId: 50866, object: chest(50866) }); h.tick(1);
  assert.equal(p.text, 'You search the chest and find a letter inside.'); assert.equal(lastBox(p)[2], I.INCRIMINATING_LETTER);
  assert.equal(h.quest.getStage(p), 26); assert.ok(p.log.some(row => row[0] === 'sendObject' && row[1].getId() === 50869));
  finish(h, p);
  h.itemActions.get('Incriminating letter').Read({ player: p });
  assert.ok(p.log.some(row => row[0] === 'text' && row[2] === 'Velam,')); assert.equal(h.quest.getStage(p), 28);
  tpTalk(h, p, N.ENNIUS_TULLUS_2); h.continueUntil(p, () => p.text.startsWith('Then it sounds like Velam')); assert.equal(h.quest.getStage(p), 30);
  p.manager.advance(); h.tick(2);
  const live = () => h.npcs.filter(npc => !npc.removed).map(npc => npc.id);
  for (const id of [12903, 12905, 12907, 12909, 12911, 12915, 12891, 12893]) assert.ok(live().includes(id), `actor ${id}`);
  const ennius = h.npcs.find(npc => npc.id === 12893);
  assertCopy(p, [204, 388]); assert.deepEqual(src(p, p.getLocation()), [1684, 3157]);
  assert.equal(p.getArea().getMusicTrack(p), 810, 'A Matter of Intrigue is the judgement copy\'s track (tick 2290)');
  h.tick(2); assert.deepEqual(src(p, ennius.getLocation()), [1682, 3156]);
  for (const x of [1681, 1680, 1679]) {
    h.tick(1);
    assert.deepEqual(src(p, ennius.getLocation()), [x, 3156], 'captured approach walks one tile each tick');
  }
  h.tick(1); assert.equal(p.text, ''); h.tick(1); assert.equal(p.text, 'Velam, step forward.');
  p.manager.advance(); h.tick(3); assert.match(p.text, /found to be a traitor/);
  assert.deepEqual(src(p, ennius.getLocation()), [1679, 3158], 'Ennius stands beside Velam before the execution');
  h.continueUntil(p, () => p.text === "For you, this is the only thing that's right."); p.manager.advance();
  const executioner = h.npcs.find(npc => npc.id === 12893), victim = h.npcs.find(npc => npc.id === 12909);
  assert.deepEqual(src(p, executioner.faceTo), src(p, victim.getLocation()), 'Ennius faces Velam as the strike starts');
  h.tick(1); assert.ok(victim.animations.includes(836));
  h.tick(6); assert.equal(p.text, 'The rest of you are dismissed.');
  p.manager.advance(); h.tick(3); assert.equal(h.quest.getStage(p), 32); assert.equal(p.items.get(I.INCRIMINATING_LETTER), 0);
  h.tick(6); assert.equal(p.text, 'You killed him!'); assert.ok(!live().includes(12893));
  h.continueUntil(p, () => p.text.startsWith('You should not waste time')); assert.equal(h.quest.getStage(p), 34);
});

test('TP Regulus hands over the feed (36); Renu eats for nine ticks (38), then the quetzal map opens', () => {
  const { h, p } = tp(); h.quest.setStage(p, 34);
  const quetzal = []; for (const name of ['quetzal:introduce', 'quetzal:unlock', 'quetzal:open']) (h.events[name] ??= []).push(() => quetzal.push(name));
  tpTalk(h, p, N.REGULUS_CENTO_3); continueToMenu(h, p); h.choose(p, 'I was told to ask you about getting to the Teomat.');
  h.continueUntil(p, () => p.text === 'Renu perks up at the sound of her name.');
  h.continueUntil(p, () => p.text === 'Regulus gives you some quetzal feed.'); assert.equal(lastBox(p)[2], I.QUETZAL_FEED);
  assert.equal(h.quest.getStage(p), 36); assert.equal(p.items.get(I.QUETZAL_FEED), 1); assert.deepEqual(quetzal, ['quetzal:introduce']);
  finish(h, p);
  const renu = mockNpc(13355, 1696, 3141);
  h.namedNpcs.get('Renu').Feed({ player: p, npcId: N.RENU_2, npc: renu });
  assert.equal(p.text, 'Hello, Renu. I have something for you here.'); p.manager.advance();
  assert.ok(p.animations.includes(10939)); h.tick(8); assert.equal(h.quest.getStage(p), 36);
  h.tick(1); assert.equal(h.quest.getStage(p), 38); assert.equal(p.items.get(I.QUETZAL_FEED), 0);
  assert.equal(p.text, 'Renu eagerly takes the feed from you.'); assert.deepEqual(quetzal, ['quetzal:introduce', 'quetzal:unlock']);
  h.continueUntil(p, () => p.text === "Kuani! I reckon she'll let you ride her now."); p.manager.advance();
  assert.deepEqual(quetzal.at(-1), 'quetzal:open');
});

test('TP Teomat: Itzla (40, 42), Metzli and the attack (44), eight cultists (46), the guard (48) and completion', () => {
  const { h, p } = tp(); h.quest.setStage(p, 38);
  h.events['npc-dialogue:line'].unshift(event => { event.text = event.text.replaceAll('[player name]', p.getUsername()); });
  const itzla = mockNpc(13379, 1454, 3173);
  tpTalk(h, p, N.PRINCE_ITZLA_ARKAN_3, itzla);
  h.continueUntil(p, () => /^Now, Parity, did your/.test(p.text)); assert.equal(h.quest.getStage(p), 40);
  h.continueUntil(p, () => p.text === "Right, I'll go and see if she can help me."); assert.equal(h.quest.getStage(p), 42);
  finish(h, p);
  tpTalk(h, p, N.METZLI_TEOKAN_OF_RANUL, mockNpc(13377, 1451, 3194));
  h.continueUntil(p, () => p.text === "I guess I'd better..."); assert.equal(h.quest.getStage(p), 44);
  h.continueUntil(p, () => /I need you outside, now!/.test(p.text)); p.manager.advance(); h.tick(2);
  const cultists = h.npcs.filter(npc => !npc.removed && npc.id >= 12918 && npc.id <= 12923);
  const guards = h.npcs.filter(npc => !npc.removed && npc.id >= 12924 && npc.id <= 12927);
  assert.equal(cultists.length, 8); h.tick(1); assert.equal(cultists.find(npc => npc.id === 12918).target, p);
  // Run the production out-of-combat regeneration for every battle actor from here on.
  for (const npc of [...cultists, ...guards]) npc.__process = true;
  h.simulateNpcProcess = true;
  // Every pair with an ally closes to melee range and trades real hits.
  const doomed = cultists.find(npc => npc.id === 12923);
  h.tick(7);
  for (let i = 0; i < 4 && cultists.some(npc => !npc.removed && npc.__tpPartner && npc.getLocation().getDistance(npc.__tpPartner.getLocation()) > 1); i++) h.tick(1);
  for (const cultist of cultists) {
    if (!cultist.__tpPartner || cultist.removed) continue;
    assert.ok(cultist.getLocation().getDistance(cultist.__tpPartner.getLocation()) <= 1, `cultist ${cultist.getId()} closes to melee range`);
    assert.ok(cultist.__tpPartner.animations.length > 0, `ally paired with cultist ${cultist.getId()} fights`);
  }
  assertCopy(p, [174, 391]); assert.equal(p.getArea().getMusicTrack(p), 774, 'vmq1_cs2_01 plays in the battle (tick 2539)');
  assert.deepEqual(src(p, cultists[6].faceTo), [1444, 3176], 'the cultist turns to the guard it fights');
  assert.ok(guards.some(npc => (npc.damage ?? 0) > 0), 'the cultists take hitpoints off the guards');
  assert.ok(cultists.some(npc => (npc.damage ?? 0) > 0), 'the guards take hitpoints off the cultists');
  // A scripted exchange is combat: over forty production-style NPC ticks the pairs never
  // heal back the damage their real hits took.
  const traces = new Map(cultists.filter(npc => npc.__tpPartner).map(npc => [npc, [npc.hitpoints]]));
  for (let i = 0; i < 40; i++) {
    h.tick(1);
    for (const [npc, trace] of traces) if (!npc.removed) trace.push(npc.hitpoints);
  }
  for (const [npc, trace] of traces) {
    if (npc.removed) continue;
    for (let i = 1; i < trace.length; i++) assert.ok(trace[i] <= trace[i - 1], `cultist ${npc.getId()} does not regenerate while its pair fights`);
    assert.ok(trace.at(-1) < trace[0], `cultist ${npc.getId()} takes real damage from its ally`);
    assert.ok(npc.getCombat().getLastAttack().elapsed() < 20000, 'the scripted exchange refreshes combat participation');
  }
  doomed.hitpoints = 2;
  const guard = guards[0]; guard.hitpoints = 0;
  const allyDeath = { npc: guard, preventDeath: false }; h.hooks.onNpcBeforeDeath.forEach(fn => fn(allyDeath));
  assert.equal(allyDeath.preventDeath, true, 'a scene guard is not killed by the cultists');
  for (let i = 0; i < 8 && (guard.hitpoints === 0 || !doomed.removed); i++) h.tick(1);
  assert.ok(!guard.removed); assert.ok(guard.hitpoints > 0, 'the guard recovers and stays in the scene');
  assert.ok(doomed.removed, 'an allied kill removes the cultist'); assert.equal(p.messages.at(-1), 'Enemies Defeated: 1/8');
  assert.equal(p.messages.filter(text => text === 'Enemies Defeated: 1/8').length, 1,
    'an uncredited allied kill is counted exactly once');
  // The rest die with player credit: production emits both onNpcBeforeDeath and onNpcDeath.
  for (const npc of cultists.filter(n => !n.removed)) {
    npc.creditKiller = p;
    npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(npc.hitpoints, core.HitMask.RED)]);
  }
  assert.equal(p.messages.at(-1), 'Enemies Defeated: 8/8');
  const defeats = p.messages.filter(text => text.startsWith('Enemies Defeated:'));
  assert.equal(defeats.length, 8, 'each of the eight cultists is counted once');
  assert.equal(new Set(defeats).size, 8);
  h.tick(3); assert.equal(h.quest.getStage(p), 46); assert.equal(p.varbits.get(11123), 2);
  h.tick(8); assert.equal(p.text, 'What happened?!');
  assertCopy(p, [174, 390]); assert.deepEqual(src(p, p.getLocation()), [1447, 3173]);
  assert.equal(p.getArea().getMusicTrack(p), 774, 'and in the aftermath (tick 2764)');
  const unrelated = { player: p, npcId: N.PRINCE_ITZLA_ARKAN_3, step: { speaker: 'Guard' },
    pages: [{ page: 'Another quest' }], speakerId: 397, text: 'Unrelated guard speech' };
  h.emit('npc-dialogue:line', unrelated);
  assert.equal(unrelated.speakerId, 397, 'scene heads do not change another transcript');
  for (const [index, expected] of [12897, 12928, 12897, 12928, 12897, 12928].entries()) {
    assert.equal(p.log.filter(row => row[0] === 'sendNpcHeadOnInterface').at(-1)[1], expected,
      'aftermath uses the captured scene actor head rather than a global same-name NPC');
    if (index < 5) p.manager.advance();
  }
  assert.equal(p.text, "Of course, my Prince. We'll go at once."); p.manager.advance();
  assert.equal(h.quest.getStage(p), 48); assert.equal(p.varbits.get(11123), 1);
  h.tick(6); assert.equal(p.text, 'Well... this has been a bit of a mess.');
  assert.equal(p.getArea(), null); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1453, 3173], 'back on the real Teomat');
  // Nothing answers The Heart of Darkness's requirements here: the capture's ending (below them).
  h.continueUntil(p, () => p.text.startsWith('Thank you, iknami. Timoiva for now')); assert.equal(h.quest.getStage(p), 48);
  p.manager.advance(); assert.equal(h.quest.getStage(p), 50);
  assert.ok(p.messages.includes("Congratulations, you've completed a quest: <col=081190>Twilight's Promise</col>"));
  assert.deepEqual(p.xp, [[core.Skill.THIEVING.getIndex(), 3000]]);
});

test('TP ending: below The Heart of Darkness requirements Itzla says "Timoiva for now"; meeting them, he offers it', () => {
  const AFTER_GUARD = 'the-twilight-emissaries-talking-to-prince-itzla-arkan-after-the-guard-leaves';
  for (const met of [false, true]) {
    const { h, p } = tp(); h.quest.setStage(p, 48);
    const asked = [];
    (h.events['heart-of-darkness:requirements'] ??= []).push(request => { asked.push(request.player); request.met = met; });
    runtime.startTranscript(h.api, p, N.PRINCE_ITZLA_ARKAN_3, h.quest.name, AFTER_GUARD);
    assert.equal(p.text, 'Well... this has been a bit of a mess.');
    h.continueUntil(p, () => p.text === 'What do we do now?'); p.manager.advance();
    assert.ok(asked.includes(p), 'the ending asks The Heart of Darkness for its requirements');
    if (!met) {
      assert.match(p.text, /^I'm not sure\.\.\. yet\. No doubt mother will quickly\s+learn/, p.text);
      h.continueUntil(p, () => p.text.startsWith('Thank you, iknami. Timoiva for now')); assert.equal(h.quest.getStage(p), 48);
      p.manager.advance(); assert.equal(h.quest.getStage(p), 50);
      finish(h, p); assert.equal(p.prompt, null, 'no Heart of Darkness offer below its requirements');
    } else {
      assert.match(p.text, /^Word has been sent to\s+mother/, p.text);
      // Completes as the line shows (rec 1695 tick 2411); the offer follows.
      h.continueUntil(p, () => p.text.startsWith("However, let's not worry")); assert.equal(h.quest.getStage(p), 50);
      continueToMenu(h, p); assert.equal(p.prompt.title, 'Start The Heart of Darkness quest?');
    }
    assert.equal(p.messages.filter(text => text.startsWith("Congratulations, you've completed a quest")).length, 1);
  }
});

test('TP battle: real NPC.process() does not heal the spar damage back between swings', () => {
  const npc = new core.NPC(12923, new core.Location(1438, 3172, 0));
  npc.__skipDefaultRespawn = true;
  const cycle = core.World.getProcessCycle();
  try {
    assert.equal(npc.getMaxHitpoints(), 25, 'the real cache cultist has 25 hitpoints');
    // What sparHit() does to both fighters after each exchange, four ticks apart.
    // sparHit() gives neither fighter a combat target; NPC regeneration is 1 hitpoint per
    // 100 ticks whatever the NPC is doing (#6297), so a spar's damage stays.
    npc.setHitpoints(23);
    for (let tick = 1; tick <= 99; tick++) {
      core.World.processCycle = 100 + tick;
      npc.process();
    }
    assert.equal(npc.getHitpoints(), 23, 'no healing inside the 100-tick regen interval');
    core.World.processCycle = 200;
    npc.process();
    assert.equal(npc.getHitpoints(), 24, 'one hitpoint on the 100th tick');
  } finally {
    core.World.processCycle = cycle;
  }
});

test('TP old saves map once to the captured stages', () => {
  const h = harness('TwilightPromise');
  const old = (stage, flags = 0) => { const p = player(); p.attrs.set('quest.twilights_promise.stage', stage); p.attrs.set('quest.twilights_promise.flags', flags); h.emit('player:bootstrap-complete', { player: p }); return h.quest.getStage(p); };
  assert.equal(old(4), 6); assert.equal(old(10), 12); assert.equal(old(26), 26); assert.equal(old(26, 1), 28);
  assert.equal(old(28), 30); assert.equal(old(30), 32); assert.equal(old(32), 34); assert.equal(old(40), 38); assert.equal(old(44), 44);
});

// The Heart of Darkness: actual transcript choices, lock input and recoverable encounters.
function hod() {
  const h = harness('TheHeartOfDarkness'), p = player();
  require('../plugins/skills/agility/ObstacleRunner.Agility').init(h.api);
  (h.events['quest:is-complete'] ??= []).push(event => { if (event.key === 'twilights_promise') event.complete = true; });
  const action = (name, option, id, extra = {}) => h.namedObjects.get(name)[option]({ player: p, objectId: id, definition: { id }, ...extra });
  const talk = id => tpTalk(h, p, id);
  const enterTower = value => { h.quest.setStage(p, value); const event = { player: p, objectId: 54369 }; h.emit('ladders:climb', event); assert.equal(event.handled, true); h.tick(4); };
  return { h, p, action, talk, enterTower };
}

test('HOD start, Queen, room payment and sleep follow the captured checkpoints and cannot rent without coins', () => {
  const { h, p, talk, action } = hod();
  talk(12896); continueToMenu(h, p); h.choose(p, 'Yes.');
  assert.equal(h.quest.getStage(p), 2);
  h.continueUntil(p, () => p.text === 'Ah... This should be fun.'); assert.equal(h.quest.getStage(p), 4);
  p.manager.advance(); h.tick(12); assert.equal(p.text, 'Mother.');
  h.continueUntil(p, () => p.text === 'Yes, my Queen. May the sun light your way.'); p.manager.advance();
  assert.equal(h.quest.getStage(p), 6); h.tick(7);
  h.continueUntil(p, () => p.text.startsWith('One of the only people')); assert.equal(h.quest.getStage(p), 8);
  finish(h, p); talk(14020); continueToMenu(h, p); h.choose(p, "I'd like to rent the basement room.");
  finish(h, p); assert.equal(h.quest.getStage(p), 10); assert.equal(p.items.get(I.COINS), undefined);
  p.items.set(I.COINS, 30); talk(14020); continueToMenu(h, p); h.choose(p, "I'd like to rent the basement room."); continueToMenu(h, p); h.choose(p, "I'll take it.");
  h.continueUntil(p, () => h.quest.getStage(p) === 12);
  assert.equal(h.quest.getStage(p), 12); assert.equal(p.items.get(I.COINS), 0);
  finish(h, p); action('Bed', 'Rest', 55374); h.continueUntil(p, () => /quickly fall asleep/.test(p.text));
  h.tick(4); assert.equal(h.quest.getStage(p), 14); h.tick(2);
  h.continueUntil(p, () => p.text.startsWith('Exactly! Return to me')); assert.equal(h.quest.getStage(p), 16);
  p.manager.advance(); assert.equal(h.quest.getStage(p), 18);
});

test('HOD sends live\'s follower_npc for Itzla (14053) while he follows, keeps a pet\'s slot, and clears it when he goes (rsprox 237/01140)', () => {
  const { h, p } = hod(); const process = () => h.hooks.onPlayerProcess.forEach(fn => fn({ player: p }));
  h.quest.setStage(p, 28); process();
  const itzla = h.npcs.find(npc => npc.id === 14053 && !npc.removed);
  assert.equal(p.configs.get(447), (14053 << 16) | itzla.getIndex());
  h.quest.setStage(p, 32); process();
  assert.equal(itzla.removed, true); assert.equal(p.configs.get(447), -1);
  p.configs.set(447, (12345 << 16) | 7); h.quest.setStage(p, 54); process();
  assert.equal(p.configs.get(447), (12345 << 16) | 7);
  h.quest.setStage(p, 60); h.hooks.onPlayerLogout.forEach(fn => fn({ player: p }));
  assert.equal(p.configs.get(447), (12345 << 16) | 7);
});

test('HOD reclaims only missing robes when other pieces are equipped', () => {
  const { h, p, action } = hod(); h.quest.setStage(p, 50);
  p.equipment = [29868,29870,29872].map(id => new core.Item(id));
  action('Chest', 'Open', 54515); h.tick(1); finish(h, p);
  assert.equal(p.items.get(29874), 1);
  for (const id of [29868,29870,29872]) assert.equal(p.items.get(id), undefined);
});

test('HOD first trial uses the cache letter wheels and ordered direction lock, handles a full bag and recovers the saved puzzle', () => {
  const { h, p, action, enterTower } = hod(); enterTower(30); finish(h, p);
  h.namedNpcs.get('Emissary Ascended').Pickpocket({ player: p, npcId: 13767 }); h.tick(1);
  assert.equal(p.items.get(29877), 1);
  h.hooks.onItemOnObject.forEach(fn => fn({ player: p, itemId: 29877, objectId: 55354 }));
  assert.equal(p.varbits.get(11165), 1); assert.equal(p.items.get(29877), 0);
  const gate = new core.GameObject(55354, new core.Location(1644,3220,1), 0, 1);
  p.moveTo(new core.Location(1644,3221,1));
  h.emit('door:toggle', { player: p, objectId: 55354, object: gate }); h.tick(8);
  assert.equal(p.getLocation().getY(), 3220);
  p.full = true; action('Chest', 'Open', 54372); assert.equal(p.items.get(29878), undefined);
  p.full = false; action('Chest', 'Open', 54372); assert.equal(p.items.get(29878), 1);
  const data = p.attrs.get('the-heart-of-darkness:tower');
  action('Chest', 'Open', 54376); const wrong = p.amountAction; wrong.execute(-1); assert.equal(p.varbits.get(11166), 0);
  action('Chest', 'Open', 54376);
  const code = Number(data.letters.split('').map((letter, i) => core.CacheDefinitions.getDbRow(3698 + i).columns.get(0).indexOf(letter)).join('') + '00');
  p.amountAction.execute(code); assert.equal(p.items.get(29879), 1); assert.equal(p.varbits.get(11166), 1);
  action('Chest', 'Open', 54374); p.amountAction.execute(data.directions.reduce((sum, dir, i) => sum + dir * 4 ** i, 0) * 10 + 4);
  assert.equal(p.items.get(29882), 1);
  h.itemActions.get('Scrap of paper').Inspect({ player: p, itemId: 29880 }); assert.equal(p.items.get(29883), 1);
  for (const id of [29880, 29881, 29882]) assert.equal(p.items.get(id), 0);
  p.manager.reset(); p.prompt = null;
  h.namedNpcs.get('Forebearer Janus')['Talk-to']({ player: p, npcId: 13766 }); continueToMenu(h, p); h.choose(p, 'About that passphrase...'); continueToMenu(h, p);
  for (const word of data.phrase) h.choose(p, word + '.');
  assert.equal(h.quest.getStage(p), 34);
  p.manager.reset(); p.prompt = null;
  h.namedNpcs.get('Forebearer Janus')['Talk-to']({ player: p, npcId: 13766 }); continueToMenu(h, p); h.choose(p, 'Yes.');
  h.continueUntil(p, () => p.text.startsWith('Welcome to your next trial.')); p.manager.advance(); h.tick(4);
  assert.equal(h.quest.getStage(p), 36);
  h.hooks.onPlayerLogout.forEach(fn => fn({ player: p }));
  assert.equal(p.getLocation().getZ(), 0); assert.deepEqual(p.attrs.get('the-heart-of-darkness:tower').phrase, data.phrase);
});

test('HOD second trial has four waves, finite medical boxes, companion healing and failure recovery', () => {
  const { h, p, action, enterTower } = hod(); enterTower(36); p.manager.reset();
  const itzla = h.npcs.find(npc => npc.id === 13771 && !npc.removed);
  const medical = { getId: () => 54378, getLocation: () => new core.Location(1645, 3218, 2) };
  for (let i = 0; i < 6; i++) action('Medical box', 'Take-from', 54378, { object: medical });
  assert.equal(p.items.get(29884), 5);
  h.hooks.onItemOnNpc.forEach(fn => fn({ player: p, itemId: 29884, target: itzla }));
  assert.equal(itzla.hitpoints, 118); assert.equal(p.items.get(29884), 4);
  p.heal = amount => { p.healed = amount; };
  h.itemActions.get('Bandages').Heal({ player: p, itemId: 29884 });
  assert.equal(p.healed, 12); assert.equal(p.items.get(29884), 3);
  const otherBox = { getId: () => 54378, getLocation: () => new core.Location(1645, 3219, 2) };
  action('Medical box', 'Take-many', 54378, { object: otherBox }); p.amountAction.execute(-1);
  assert.equal(p.items.get(29884), 3); p.amountAction.execute(99);
  assert.equal(p.items.get(29884), 8);
  h.namedNpcs.get('Prince Itzla Arkan').Heal({ player: p, npc: itzla });
  assert.equal(itzla.hitpoints, 136); assert.equal(p.items.get(29884), 7);

  const line = h.line(p, 13766, 'Then let the trial commence.'); line.after(); h.tick(3);
  let defeated = 0;
  for (let wave = 0; wave < 4; wave++) {
    for (let pair = 0; pair < (wave === 3 ? 1 : 2); pair++) {
      const fighters = h.npcs.filter(npc => npc.__hodTrial && !npc.__hodDefeated);
      assert.equal(fighters.length, wave === 3 ? 4 : 2);
      if (wave === 3) assert.deepEqual(fighters.map(npc => [npc.x,npc.y]), [[1637,3217],[1636,3218],[1636,3225],[1637,3226]]);
      for (const npc of fighters) { const event = { npc }; h.hooks.onNpcBeforeDeath.forEach(fn => fn(event)); assert.equal(event.preventDeath, true); defeated++; }
    }
    h.tick(6);
  }
  assert.equal(defeated, 16); assert.equal(h.quest.getStage(p), 38);
  h.hooks.onPlayerLogout.forEach(fn => fn({ player: p })); enterTower(36); p.manager.reset();
  h.line(p, 13766, 'Then let the trial commence.').after();
  const companion = h.npcs.find(npc => npc.__hodCompanion && !npc.removed);
  const event = { npc: companion }; h.hooks.onNpcBeforeDeath.forEach(fn => fn(event));
  assert.equal(event.preventDeath, true); assert.equal(p.varbits.get(11133), 1); assert.equal(p.getLocation().getZ(), 0);
  assert.equal(h.quest.getStage(p), 36);
});

test('HOD the third trial exposes the random traitor and the final duel yields without killing Itzla', () => {
  const { h, p, enterTower } = hod(); enterTower(38); p.manager.reset();
  h.namedNpcs.get('Forebearer Janus')['Talk-to']({ player: p, npcId: 13766 }); continueToMenu(h, p); h.choose(p, 'Yes.');
  h.continueUntil(p, () => p.text.startsWith('Welcome to your third trial.')); p.manager.advance(); h.tick(4);
  assert.equal(h.quest.getStage(p), 40);
  assert.equal(h.npcs.filter(npc => npc.id >= 13780 && npc.id <= 13783 && !npc.removed).length, 4);
  finish(h, p);
  const data = p.attrs.get('the-heart-of-darkness:tower');
  const names = ['Tenoch','Silia','Adrius','Eleuia'];
  h.namedNpcs.get(names[data.traitor]).Choose({ player: p, npcId: 13780 + data.traitor });
  h.choose(p, 'Yes.'); h.continueUntil(p, () => h.quest.getStage(p) === 42); finish(h, p);
  h.namedNpcs.get('Forebearer Janus')['Talk-to']({ player: p, npcId: 13766 }); continueToMenu(h, p); h.choose(p, 'Yes.');
  h.continueUntil(p, () => p.text === 'Ready yourselves! May the best warrior win!'); p.manager.advance();
  assert.equal(h.quest.getStage(p), 44);
  const opponent = h.npcs.find(npc => npc.id === 13784 && !npc.removed); assert.ok(opponent); assert.equal(opponent.target, p);
  const event = { npc: opponent }; h.hooks.onNpcBeforeDeath.forEach(fn => fn(event));
  assert.equal(event.preventDeath, true); assert.equal(opponent.transformed, 13785); assert.equal(h.quest.getStage(p), 46);
  h.tick(2); finish(h, p); assert.equal(p.getLocation().getZ(), 0);
});

test('HOD the strong brawler warns on every third swing and its slam can be dodged', () => {
  const { h, p, enterTower } = hod(); enterTower(36); p.manager.reset();
  h.line(p, 13766, 'Then let the trial commence.').after(); h.tick(3);
  const npc = h.npcs.find(npc => npc.__hodTrial), scene = npc.__hodTrial;
  const Brawler = h.hooks.registerNpcCombatMethodProvider.find(ctor => ctor.name === 'BrawlerCombat');
  npc.__hodSwings = 2; scene.itzla.isRegistered = () => false;
  p.moveTo(new core.Location(npc.getLocation().getX(), npc.getLocation().getY() + 1, 2));
  assert.deepEqual(new Brawler().hits(npc, p), []); assert.ok(npc.animations.includes(11556));
  assert.ok(p.log.some(row => row[0] === 'sendGraphic'));
  p.moveTo(new core.Location(npc.getLocation().getX(), npc.getLocation().getY() + 3, 2));
  h.tick(3); assert.equal(p.damage, undefined);
});

test('HOD ruins require all levers and icons in the random mural order, then award Servius rewards once', () => {
  const { h, p, action } = hod(); h.quest.setStage(p, 62);
  for (const id of [55365, 55366, 55367]) action('Lever', 'Pull', id);
  assert.equal(h.quest.getStage(p), 62); action('Lever', 'Pull', 55368); assert.equal(h.quest.getStage(p), 64);
  const data = p.attrs.get('the-heart-of-darkness:ruins');
  action('Markings', 'Inspect', 55361);
  assert.equal(p.text, `The mural depicts fire. The word '${['Zema', 'Oma', 'Yeya', 'Naui'][data.order.indexOf(0)]}' is carved into it.`);
  p.manager.reset();
  action('Broken statue', 'Inspect', 54459);
  assert.ok(p.text.startsWith('The statue has a fire symbol at the base.'));
  p.manager.reset();
  for (const [i, id] of [55356, 55357, 55358, 55359].entries()) {
    if (i === data.intact) continue;
    action('Urn', 'Search', id);
    const icon = [29885, 29888, 29887, 29886][i];
    h.hooks.onItemOnObject.forEach(fn => fn({ player: p, itemId: icon, objectId: [54459, 54465, 54471, 54477][i] }));
    assert.equal(p.items.get(icon), 0);
  }
  for (const i of [...data.order].reverse()) action('Statue', 'Touch', [54459, 54465, 54471, 54477][i]);
  assert.equal(h.quest.getStage(p), 64); assert.ok(p.damage);
  for (const i of data.order) action('Statue', 'Touch', [54459, 54465, 54471, 54477][i]);
  assert.equal(h.quest.getStage(p), 68);
  h.quest.setStage(p, 74); p.manager.reset();
  h.namedNpcs.get('Servius, Teokan of Ralos')['Talk-to']({ player: p, npcId: 13694 });
  h.continueUntil(p, () => p.text === 'Timoiva, my child, and may the sun light your way.'); assert.equal(h.quest.getStage(p), 74);
  p.manager.advance(); assert.equal(h.quest.getStage(p), 76); assert.equal(p.xp.length, 4);
  assert.ok(p.xp.every(([, xp]) => xp === 8000));
  h.quest.complete(p); assert.equal(p.xp.length, 4);
});

test('HOD the tower staircase never climbs to the static upper floor, and its Exit leads out outside a trial (issue 6267)', () => {
  const climb = (h, p, value) => { h.quest.setStage(p, value); p.manager.reset(); p.text = ''; const event = { player: p, objectId: 54369 }; h.emit('ladders:climb', event); return event; };
  for (const [value, text] of [[0, "Hey you! You're not allowed up there."], [24, "Hey you! You're not allowed up there."],
    [46, "You don't need to be going up there. You've already completed your trials."],
    [74, "You've already completed the trials so have no need to go back up there."], [76, "You've already completed the trials so have no need to go back up there."]]) {
    const { h, p } = hod(); p.moveTo(new core.Location(1636, 3223, 0));
    const event = climb(h, p, value); h.tick(4);
    assert.equal(event.handled, true, `stage ${value}: the quest claims the staircase before the generic Ladders climb`);
    if (value >= 74) assert.deepEqual(p.messages, [text], `stage ${value}`); else assert.equal(p.text, text, `stage ${value}`);
    assert.equal(p.getLocation().getZ(), 0);
  }
  for (const value of [50, 76]) for (const [id, z] of [[54370, 1], [54371, 2]]) for (const option of ['Exit', 'Quick-exit']) {
    const { h, p, action } = hod(); h.quest.setStage(p, value); p.moveTo(new core.Location(1636, 3223, z));
    assert.equal(action('Staircase', option, id), true);
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1637, 3221, 0], `stage ${value}: ${option} on ${id}`);
  }
});

test('HOD the private ruins restore their mining blockage and damaging traps on relog', () => {
  const { h, p } = hod(); p.attrs.set('the-heart-of-darkness:stage-version', 1);
  h.quest.setStage(p, 58); p.moveTo(new core.Location(1693, 9633, 2));
  h.emit('player:bootstrap-complete', { player: p });
  assert.ok(h.objects.some(object => object.getId() === 54501 && object.getPrivateArea() === p.getArea()));
  h.namedObjects.get('Barrel')['Take-pickaxe']({ player: p, objectId: 54517 });
  assert.equal(p.items.get(1265), 1);
  h.hooks.onPlayerLogout.forEach(fn => fn({ player: p }));
  h.quest.setStage(p, 62); p.moveTo(new core.Location(1682, 9604, 2));
  p.attrs.get('the-heart-of-darkness:ruins').intact = 1;
  const stunned = []; p.getTimers = () => ({ register: (...args) => stunned.push(args) });
  h.emit('player:bootstrap-complete', { player: p });
  const area = p.getArea(); assert.equal(area.canTeleport(), true);
  for (const id of [54459,54465,54471,54477]) assert.ok(h.objects.some(object => object.getId() === id && object.getType() === 11));
  assert.deepEqual([11124,11127,11125,11126].map(id => p.varbits.get(id)), [0,1,0,0]);
  assert.ok(h.npcs.some(npc => !npc.removed && npc.id === N.FROST_NAGUA_3));
  assert.ok(h.npcs.some(npc => !npc.removed && npc.id === N.FROST_CRAB_2));
  for (let i = 0; i < 3; i++) area.process(p);
  assert.ok(p.damage[0].getDamage() >= 6 && p.damage[0].getDamage() <= 12);
  assert.equal(stunned[0][1], 2);
  h.hooks.onPlayerLogout.forEach(fn => fn({ player: p }));
  assert.equal(p.getArea(), null);
});

test('HOD platforms land on the clicked tile and pulling the shortcut leaves the player downstairs', () => {
  const { h, p, action } = hod(); h.quest.setStage(p, 62);
  p.attrs.set('the-heart-of-darkness:stage-version', 1);
  p.moveTo(new core.Location(1698,9655,1)); h.emit('player:bootstrap-complete', { player: p });
  const route = { player: p, objectId: 54539, object: new core.GameObject(54539,new core.Location(1696,9655,1),10,0), sourceLocation: { x:1698,y:9655,z:1 } };
  h.hooks.onObjectRoute.forEach(fn => fn(route)); assert.deepEqual(route.destination, { x:1698,y:9655,z:1 });
  action('Frozen platform','Jump-to',54539,{ object: new core.GameObject(54539,new core.Location(1696,9655,1),10,0) }); h.tick(4);
  assert.deepEqual([p.getLocation().getX(),p.getLocation().getY()], [1696,9655]);
  p.moveTo(new core.Location(1670,9632,0));
  action('Chain','Pull',55375,{ object: new core.GameObject(55375,new core.Location(1670,9631,0),10,0) }); h.tick(3);
  assert.equal(p.varbits.get(11174), 1); assert.equal(p.getLocation().getZ(), 0);
  action('Chain','Climb-up',55375,{ object: new core.GameObject(55375,new core.Location(1670,9631,0),10,0) }); h.tick(4);
  assert.equal(p.getLocation().getZ(), 2);
});

function doti() {
  const h = harness('DeathOnTheIsle'), p = player();
  p.attrs.set('death-on-the-isle:stage-version', 1);
  (h.events['quest:is-complete'] ??= []).push(event => { if (event.key === 'children_of_the_sun') event.complete = true; });
  const npc = (id, option = 'Talk-to', extra = {}) => {
    const event = { player: p, npcId: id, clickType: 1, definition: { getActions: () => [option] }, ...extra };
    h.hooks.onNpcInteraction.forEach(fn => fn(event)); return event;
  };
  const object = (id, extra = {}) => {
    const event = { player: p, objectId: id, definition: { id }, ...extra };
    h.hooks.onObjectInteraction.forEach(fn => fn(event)); return event;
  };
  return { h, p, npc, object };
}

test('DOTI starts at 2, gives the uniform instructions at 4, enters the window at 6 and rejects a full bag', () => {
  const { h, p, npc, object } = doti();
  npc(13818); continueToMenu(h, p); h.choose(p, 'Yes.'); assert.equal(h.quest.getStage(p), 2);
  finish(h, p); assert.equal(h.quest.getStage(p), 4);
  object(54701); assert.equal(h.quest.getStage(p), 4); assert.deepEqual(p.animations, [828], 'the squeeze (1106 tick 6009)');
  h.tick(1); assert.equal(h.quest.getStage(p), 6);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1401, 2967]);
  p.full = true; object(54723); assert.equal(p.items.get(29916), undefined);
  p.full = false; object(54723); assert.equal(p.items.get(29916), 1); assert.equal(p.items.get(29918), 1);
  finish(h, p); npc(13818);
  h.continueUntil(p, () => p.text.startsWith('Just good fortune.')); p.manager.advance();
  assert.equal(h.quest.getStage(p), 6); h.tick(3); assert.equal(h.quest.getStage(p), 8); h.tick(1);
  finish(h, p); assert.equal(h.quest.getStage(p), 10);
});

test('DOTI reports every cellar clue without an incorrect missing-evidence warning', () => {
  const { h, p, npc } = doti(); h.quest.setStage(p, 22);
  for (const key of ['clue.jug','clue.pottery','clue.storage','clue.box','clue.stool','body']) p.attrs.set('quest.death_on_the_isle.' + key, true);
  npc(13834); continueToMenu(h, p); h.choose(p, "I think I've found everything there is to find so far. What now?");
  finish(h, p); assert.equal(h.quest.getStage(p), 26);
  assert.ok(!p.log.some(row => row[0] === 'text' && row[2].includes('Are you sure')));
});

test('DOTI asking either of Patzi and Adala about the murder counts for the pair', () => {
  for (const [name, npcId] of [['Patzi', N.PATZI], ['Patzi in the villa', N.PATZI_2], ['Adala', N.ADALA]]) {
    const { h, p, npc } = doti(); h.quest.setStage(p, 21);
    assert.ok(!p.varbits.get(11234));
    npc(npcId);
    h.continueUntil(p, () => p.text === 'Are you blaming Livius for his own murder?');
    assert.ok(!p.varbits.get(11234), name + ': a talk left before the answer does not count');
    p.manager.advance();
    assert.match(p.text, /^Of course not!/);
    assert.equal(p.varbits.get(11234), 1, name + ' (doti_investigated_patzi, 1695 t6437, with the answer)');
  }
});

test('DOTI holds and returns the original inventory and equipment with metadata, across login and repeat visits', () => {
  const { h, p } = doti();
  const container = size => {
    let items = Array.from({ length: size }, () => new core.Item(-1, 0));
    return { getItems: () => items, setItems: next => { items = next; }, refreshItems: noop,
      getAmount: id => items.filter(item => item.getId() === id).reduce((n, item) => n + item.getAmount(), 0),
      getFreeSlots: () => items.filter(item => item.getId() < 0).length,
      adds(id, amount) { const i = items.findIndex(item => item.getId() < 0); assert.ok(i >= 0); items[i] = new core.Item(id, amount); },
      deleteNumber(id, amount) { const i = items.findIndex(item => item.getId() === id); assert.ok(i >= 0); items[i] = new core.Item(-1, 0); },
    };
  };
  const inventory = container(28), equipment = container(14);
  inventory.getItems()[8] = new core.Item(995, 12345);
  equipment.getItems()[3] = new core.Item(12926, 1, { charges: 6789 });
  p.getInventory = () => inventory; p.getEquipment = () => equipment;
  h.quest.setStage(p, 12); h.action(p, 13833, '9kVMFj'); h.tick(4);
  assert.equal(h.quest.getStage(p), 14); assert.equal(inventory.getAmount(995), 0);
  assert.ok(p.attrs.get('death-on-the-isle:held-gear'));
  assert.equal(p.varbits.get(14283), 5, 'holding_inventory_location while the butler holds it (1106 t6102, 1695 t6039)');
  assert.equal(equipment.getItems()[core.Equipment.WEAPON_SLOT].getId(), I.BUTLERS_TRAY_3, 'villa entry equips the captured party tray');
  inventory.adds(29922, 1);
  p.varbits.delete(14283);
  h.hooks.onPlayerLogout.forEach(fn => fn({ player: p })); h.hooks.onPlayerLogin.forEach(fn => fn({ player: p }));
  assert.equal(p.varbits.get(14283), 5, 'sent again at login');
  h.action(p, 13833, 'GMJFxO'); h.tick(4);
  assert.equal(p.varbits.get(14283), 0, 'and 0 once it is handed back (1106 t7067, 1695 t7019)');
  assert.equal(inventory.getItems()[8].getAmount(), 12345);
  assert.deepEqual(equipment.getItems()[3].meta, { charges: 6789 });
  h.action(p, 13833, '9kVMFj'); h.tick(4); assert.equal(inventory.getAmount(29922), 1);
  h.action(p, 13833, 'GMJFxO'); h.tick(4); assert.equal(inventory.getAmount(995), 12345);
});

test('DOTI backstage requires searching the real bookshelf and discussing every clue', () => {
  const { h, p, npc, object } = doti(); h.quest.setStage(p, 38);
  const key = flag => 'quest.death_on_the_isle.' + flag;
  for (const flag of ['backstage.poison','backstage.clothing','chat.actors','chat.poison','chat.clothing','chat.bookshelf']) p.attrs.set(key(flag), true);
  h.emit('npc-dialogue:choice', { player: p, npcId: 13837, stepId: '4N708L', option: 'Did you know there was a hidden passage in here?' });
  assert.notEqual(p.attrs.get(key('backstage.bookshelf')), true); assert.equal(h.quest.getStage(p), 38);
  object(54726); assert.equal(p.attrs.get(key('backstage.bookshelf')), true); assert.equal(h.quest.getStage(p), 40);
});

test('DOTI clue and evidence messages use the captured boxes', () => {
  const { h, p } = doti(); h.quest.setStage(p, 22);
  // 1106 ticks 6368 (body), 6500-6507 (evidence), 6794 (crate), 6799 (bookshelf), 6804 (rack).
  assert.deepEqual(h.action(p, 13873, '_txlA4').box, { statement: true }, 'the body inspection is a message box');
  assert.deepEqual(h.action(p, 13873, '63uQ2F').box, { statement: true });
  assert.deepEqual(h.action(p, 13834, 'RLaYIv').box, { items: [I.WINE_LABELS] });
  assert.deepEqual(h.action(p, 13834, 'oaeiGo').box, { items: [I.THREATENING_NOTE] });
  assert.deepEqual(h.action(p, 13834, '8zP_Pi').box, { items: [I.DRINKING_FLASK] });
  assert.deepEqual(h.action(p, 13834, 'bnEZRK').box, { items: [I.SHIPPING_CONTRACT] });
  h.quest.setStage(p, 38);
  assert.deepEqual(h.action(p, 13837, 'SAM47H').box, { items: [I.POISON] });
  assert.deepEqual(h.action(p, 13837, 'BpumsX').box, { items: [I.BUTLERS_UNIFORM_3] });
  assert.deepEqual(h.action(p, 13837, 'nSxoFv').box, { statement: true });
});

test('DOTI Costumer asks about a clue only once it is found, and the crate holds poison after his talk', () => {
  const { h, p, object } = doti(); h.quest.setStage(p, 38);
  const ask = stepId => PluginManager.emitNpcDialogueCondition({ player: p, npcId: 13837, stepId, text: '' });
  // 1695 tick 6843: before any clue only the actors question and "keep looking" show.
  for (const stepId of ['7XZaiY', 'gG3NLs', '8Qe3cB', 'wYlPLN', '4N708L', 'cGI66G']) assert.equal(ask(stepId), false, stepId);
  for (const flag of ['backstage.poison', 'backstage.clothing', 'backstage.bookshelf']) p.attrs.set('quest.death_on_the_isle.' + flag, true);
  for (const stepId of ['7XZaiY', 'gG3NLs', '8Qe3cB', 'wYlPLN', '4N708L', 'cGI66G']) assert.equal(ask(stepId), true, stepId);
  // 1106 ticks 6823-6842: the menu comes back without the question just asked, ending "keep looking around".
  const menuOptions = ['What can you tell me about the actors?', "What's the crate of poison for?",
    "I'm going to get looking around."].map(text => ({ text, steps: [] }));
  const menu = { player: p, npcId: 13837, options: menuOptions, via: 'other', chosen: 'What can you tell me about the actors?' };
  h.emit('npc-dialogue:menu', menu);
  assert.deepEqual(menu.options.map(option => option.text), ["What's the crate of poison for?", "I'm going to keep looking around."]);
  // 1695 tick 6843: the first talk's menu keeps every option and its "get looking around".
  const first = { player: p, npcId: 13837, options: menuOptions, via: null, chosen: null };
  h.emit('npc-dialogue:menu', first);
  assert.deepEqual(first.options, menuOptions);
  // 1106 tick 6793 and 1695 tick 6844: the crate is searched first, straight after the Costumer, and holds poison.
  const fresh = doti(); fresh.h.quest.setStage(fresh.p, 38);
  fresh.object(54731); fresh.h.tick(1);
  assert.equal(fresh.p.attrs.get('quest.death_on_the_isle.backstage.poison'), true);
  const early = doti(); early.h.quest.setStage(early.p, 36);
  early.object(54731); early.h.tick(1);
  assert.notEqual(early.p.attrs.get('quest.death_on_the_isle.backstage.poison'), true, 'before the Costumer talk the crate shows nothing');
});

test('DOTI the interrogation room door lets the player out once the questioning is over', () => {
  const { h, p, object } = doti();
  const door = new core.GameObject(54706, new core.Location(1438, 2939, 0), 0, 0);
  h.quest.setStage(p, 20); p.moveTo(new core.Location(1438, 2939, 0));
  object(54706, { object: door }); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1438, 2939], 'held during the questioning');
  h.quest.setStage(p, 22);
  object(54706, { object: door }); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1438, 2940], '1106 tick 6307: walks out');
  object(54706, { object: door }); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1438, 2939], 'and back in');
});

test('DOTI backstage bookshelf is a player-scoped stage spawn, not a global object spawn', () => {
  assert.equal(require('../data/definitions/object-spawns.json').some(spawn => [54734, 54735].includes(spawn.id)), false);
  const { h, p } = doti(); h.quest.setStage(p, 36);
  const shelf = h.objects.find(object => object.getId() === 54734 && object.getLocation().getX() === 1461);
  assert.ok(shelf, 'the searchable changing bookshelf appears for this player');
  assert.equal(shelf.getOwner(), p);
  assert.deepEqual([shelf.getLocation().getX(), shelf.getLocation().getY(), shelf.getLocation().getZ()], [1461, 9331, 0]);
  h.quest.setStage(p, 40);
  assert.equal(h.objects.some(object => object.getId() === 54734), false);
  const base = h.objects.find(object => object.getId() === 54735 && object.getLocation().getX() === 1461);
  assert.ok(base, 'the cache bookshelf returns once the backstage clue is done');
  assert.equal(base.getOwner(), p);
});

test('DOTI replaces both cache bookshelf placements so either wall can be searched', () => {
  const { h, p, object } = doti(); h.quest.setStage(p, 36);
  const shelves = h.objects.filter(object => object.getId() === 54734)
    .map(object => [object.getLocation().getX(), object.getLocation().getY()]);
  assert.deepEqual(shelves.sort(), [[1458, 9331], [1461, 9331]],
    'both loc 54735 placements on the cellar wall become the searchable clue variant');
  for (const shelf of h.objects.filter(object => object.getId() === 54734)) assert.equal(shelf.getOwner(), p);
  // Clicking the west replacement must go through the real resolved Bookshelf id, not 54735.
  object(54735, { definition: { id: 54726 }, location: { x: 1458, y: 9331, z: 0 } });
  assert.equal(p.attrs.get('quest.death_on_the_isle.backstage.bookshelf'), true);
  h.quest.setStage(p, 40);
  assert.equal(h.objects.some(object => object.getId() === 54734), false);
  assert.deepEqual(h.objects.filter(object => object.getId() === 54735)
    .map(object => [object.getLocation().getX(), object.getLocation().getY()]).sort(), [[1458, 9331], [1461, 9331]]);
});

test('DOTI cellar entrance and stair exit fade to the captured tiles, beside the cache locs', () => {
  const { h, p, object } = doti(); h.quest.setStage(p, 16);
  object(55047, { location: { x: 1447, y: 2938, z: 0 }, sourceLocation: { x: 1450, y: 2938, z: 0 } });
  assert.equal(h.quest.getStage(p), 18); h.tick(1);
  assert.notDeepEqual([p.getLocation().getX(), p.getLocation().getY()], [1446, 9338], 'the move waits for the fade');
  h.tick(1);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1446, 9338, 0], '1106 tick 6195');
  object(54716, { location: { x: 1447, y: 9338, z: 0 } });
  assert.match(p.text, /empty handed/, 'the stairs refuse before the wine is found');
  p.manager.reset(); h.quest.setStage(p, 19);
  object(54716, { location: { x: 1447, y: 9338, z: 0 } });
  assert.match(p.text, /investigating that noise/, 'and before the crash is checked');
  p.manager.reset(); h.quest.setStage(p, 22);
  object(54716, { location: { x: 1447, y: 9338, z: 0 } }); h.tick(2);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1450, 2938, 0], '1106 tick 6383, 1695 tick 6366');
  assert.notDeepEqual([p.getLocation().getX(), p.getLocation().getY()], [1447, 2938],
    'the exit does not land on the blocked cellar entrance loc');
});

test('DOTI theatre stairs avoid Stradius and the bookshelf passage crosses the cellar wall', () => {
  const { h, p, object } = doti(); h.quest.setStage(p, 42);
  object(54717, { location: { x: 1469, y: 9327, z: 0 }, sourceLocation: { x: 1468, y: 9329, z: 0 } }); h.tick(2);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1478, 2926], 'the captured path south of 1478,2928 (1106 tick 6849)');
  assert.ok(require('../data/definitions/npc-spawns.json').some(spawn => spawn.x === 1472 && spawn.y === 2925),
    'the world spawns Stradius on the old landing tile');
  assert.notDeepEqual([p.getLocation().getX(), p.getLocation().getY()], [1472, 2925], 'never land on Stradius');
  h.quest.setStage(p, 50);
  object(54735, { definition: { id: 54728 }, location: { x: 1461, y: 9331, z: 0 }, sourceLocation: { x: 1462, y: 9331, z: 0 } });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1457, 9331],
    'the theatre-side passage lands in the wine cellar beside the opposite shelf');
  object(54735, { definition: { id: 54728 }, location: { x: 1458, y: 9331, z: 0 }, sourceLocation: { x: 1457, y: 9331, z: 0 } });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1462, 9331],
    'the wine-cellar-side passage lands in the theatre cellar');
});

test('DOTI entryways: the Villa Guards hold them during the quest, and both pass through after it', () => {
  const { h, p, object } = doti(); h.quest.setStage(p, 20);
  object(54707, { location: { x: 1454, y: 2934, z: 0 }, sourceLocation: { x: 1455, y: 2934, z: 0 } });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1453, 2934],
    'the theatre side still lets the player back into the villa');
  object(54707, { location: { x: 1454, y: 2934, z: 0 }, sourceLocation: { x: 1453, y: 2934, z: 0 } });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1453, 2934]);
  assert.equal(p.text, 'Sorry, entry here is for guests only.');
  p.manager.reset();
  object(54707, { location: { x: 1426, y: 2933, z: 0 }, sourceLocation: { x: 1427, y: 2933, z: 0 } });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1453, 2934]);
  assert.equal(p.text, "Sorry, you'll need to use the staff exit.", 'the guest entrance from inside');
  p.manager.reset(); h.quest.setStage(p, 42);
  object(54707, { location: { x: 1426, y: 2933, z: 0 }, sourceLocation: { x: 1427, y: 2933, z: 0 } });
  assert.equal(p.text, "Shouldn't you be on stage?");
  p.manager.reset();
  h.quest.setStage(p, 50);
  object(54707, { location: { x: 1426, y: 2933, z: 0 }, sourceLocation: { x: 1425, y: 2933, z: 0 } });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1427, 2933],
    'the guest entrance passes through after the quest');
});

test('DOTI guest entrance refuses before admission too', () => {
  const { h, p, object } = doti();
  h.quest.setStage(p, 10); p.moveTo(new core.Location(1425, 2933, 0));
  const before = [p.getLocation().getX(), p.getLocation().getY()];
  object(54707, { location: { x: 1426, y: 2933, z: 0 }, sourceLocation: { x: 1425, y: 2933, z: 0 } });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], before,
    'the guest entrance stays guarded while the quest is pre-admission');
  assert.match(p.text, /guest|staff|entrance|invite|party/i, 'the Villa Guard refusal plays');

  const fresh = doti();
  fresh.object(54707, { location: { x: 1426, y: 2933, z: 0 }, sourceLocation: { x: 1425, y: 2933, z: 0 } });
  assert.deepEqual([fresh.p.getLocation().getX(), fresh.p.getLocation().getY()], [1427, 2933],
    'an unstarted quest can still use the guest entrance');
});

test('DOTI landing tiles are walkable in the cache map and the replaced tiles are not', () => {
  const rm = core.RegionManager; rm.init();
  const blocked = (x, y, z = 0) => rm.blocked(new core.Location(x, y, z), null);
  for (const [x, y] of [[1446, 9338], [1450, 2938], [1478, 2926], [1468, 9328], [1472, 2929], [1457, 9331], [1462, 9331]]) {
    assert.equal(blocked(x, y), false, `${x},${y} is a walkable landing`);
  }
  for (const [x, y] of [[1447, 9338], [1447, 2938], [1445, 9336]]) {
    assert.equal(blocked(x, y), true, `${x},${y} is a blocked loc tile`);
  }
});

test('DOTI dialogue fades change the scene at T+3 and fade in at T+4, a tick behind the loc fades', () => {
  const where = p => [p.getLocation().getX(), p.getLocation().getY()];
  const stage = doti(); stage.h.quest.setStage(stage.p, 40);
  const before = where(stage.p); let resumed = false;
  stage.h.action(stage.p, 13834, 'lPk2UZ').wait(() => { resumed = true; });
  stage.h.tick(2); assert.deepEqual(where(stage.p), before, 'not on stage at T+2');
  stage.h.tick(1); assert.deepEqual(where(stage.p), [1472, 2929], 'on stage at T+3 (1106 6886 -> 6889)');
  assert.equal(resumed, false, 'the conversation waits for the fade in');
  stage.h.tick(1); assert.equal(resumed, true, 'fade in at T+4 (1106 tick 6890)');

  const arrest = doti(); arrest.h.quest.setStage(arrest.p, 19);
  arrest.h.action(arrest.p, 14091, 'GTGWOB').wait(noop);
  arrest.h.tick(2); assert.equal(arrest.h.quest.getStage(arrest.p), 19, 'not arrested at T+2');
  arrest.h.tick(1); assert.equal(arrest.h.quest.getStage(arrest.p), 20, 'arrested at T+3 (1106 6237 -> 6240)');
});

test('DOTI Attack uses the staged combat method and preserves actors through their scripted moves', () => {
  const { h, p } = doti(); h.quest.setStage(p, 40); h.action(p, 13834, 'lPk2UZ').wait(noop); h.tick(3);
  assert.equal(p.equipment[core.Equipment.WEAPON_SLOT].getId(), I.PROP_SWORD_3, 'the prop sword is wielded');
  const method = h.combatResolvers[0].resolve(p); assert.ok(method);
  assert.equal(h.combatResolvers[0].overridesWeapon, true, 'stage Attack outranks weapon resolvers loaded earlier');
  // Each Continue gets a tick: the strikes land a tick on, and the exit is a fade.
  const settle = () => { for (let i = 0; i < 60; i++) { if (p.manager.getCurrent() && !p.prompt) p.manager.advance(); h.tick(1); } };
  const naiatli = h.npcs.find(npc => npc.id === 13838 && !npc.removed);
  for (let i = 0; i < 4; i++) {
    const npc = h.npcs.find(npc => npc.id === 13838 && !npc.removed); assert.ok(npc);
    method.start(p, npc); assert.deepEqual(method.hits(), []); settle();
    if (i < 3) assert.equal(npc.removed, undefined);
  }
  assert.ok(naiatli.animations.includes(425), 'Naiatli blocks each swing');
  assert.equal(naiatli.animations.at(-1), 9101, 'and falls at the end (1106 tick 6940)');
  assert.equal(h.quest.getStage(p), 50);
});

test('DOTI interruption cannot win Adala, and the finale rewards wait for the guards\' final line', () => {
  const { h, p, npc } = doti(); h.quest.setStage(p, 30); p.attrs.set('quest.death_on_the_isle.fight.active', true);
  h.hooks.onPlayerLogin.forEach(fn => fn({ player: p }));
  assert.equal(h.quest.getStage(p), 30); assert.equal(p.attrs.get('quest.death_on_the_isle.fight.outcome'), 0);
  h.quest.setStage(p, 49);
  runtime.startTranscript(h.api, p, 13838, 'Death on the Isle', 'the-stage-attacking-naiatli-again', steps => steps.slice(steps.findIndex(step => step.id === 'wdaiPu') + 1));
  h.continueUntil(p, () => p.text.startsWith('You win some and you lose some I guess.'));
  assert.equal(h.quest.getStage(p), 49); assert.equal(p.xp.length, 0);
  p.manager.advance(); assert.equal(h.quest.getStage(p), 50);
  assert.deepEqual(p.xp.map(([, amount]) => amount), [10000, 7500, 5000]);
  h.quest.complete(p); assert.equal(p.xp.length, 3);
});

test('DOTI login restores the captured finale fight varbit', () => {
  const { h, p } = doti();
  h.quest.setStage(p, 50);
  p.attrs.set('death-on-the-isle:final-fight', 6);
  p.varbits.delete(11258);
  h.hooks.onPlayerLogin.forEach(fn => fn({ player: p }));
  assert.equal(p.varbits.get(11258), 6, 'capture 1695 leaves doti_final_fight at 6 after completion');
});

test('Quetzals use cache destinations, reject closed or locked map clicks, and finish the captured flight once', () => {
  const h = harness('TwilightPromise'), p = player();
  const plugin = require('../plugins/world/Quetzals.plugin'); plugin.register(h.api);
  h.emit('quetzal:unlock', { player: p });
  const sites = plugin._test.landingSites(), slot = sites.findIndex(site => site.id !== 1 && site.autoUnlocked);
  assert.ok(slot >= 0); const site = sites[slot];
  const click = chosen => plugin._test.chooseSite({ player: p, groupId: 874, childId: 12, slot: chosen });
  click(slot); assert.notEqual(p.blocked, true);
  h.namedNpcs.get('Renu').Travel({ player: p }); h.tick(1); const opened = h.tasks.length;
  p.setInterfaceId(874); click(sites.findIndex(site => !site.autoUnlocked)); assert.notEqual(p.blocked, true);
  click(slot); assert.equal(p.blocked, true); click(slot); assert.equal(h.tasks.length, opened + 1);
  h.tick(3); assert.notEqual(p.getLocation().getX(), site.x);
  h.tick(1); assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [site.x, site.y, site.z]);
  h.tick(3); assert.equal(p.blocked, false); assert.equal(p.varbits.get(6719), 0);
  assert.ok(p.log.some(row => row[0] === 'closeSubInterface' && row[1] === ((161 << 16) | 1)));
});

test('Primio opens the canonical first-trip menu and flies both ways only after Children of the Sun', t => {
  // Trusted transcript presentation needs the actual sender/manager owners;
  // the legacy catch-all sender above would silently swallow its callback.
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const frames = [], channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: frame => { frames.push(Buffer.from(frame)); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const h = harness('ChildrenOfTheSun'), p = new Player(new PlayerSession(channel));
  p.setIndex(2900); p.setUsername('PrimioParity'); p.setRegistered(true); p.setNeedsPlacement(false); p.setLocation(new core.Location(3210, 3220));
  p.manager = p.getDialogueManager(); p.messages = [];
  const sendMessage = p.sendMessage.bind(p);
  p.sendMessage = text => { p.messages.push(text); return sendMessage(text); };
  p.varbits = { get: id => p.getPacketSender().getVarbit(id) };
  Object.defineProperty(p, 'text', { get: () => p.manager.getCurrent()?.getText?.() ?? '' });
  t.after(() => { p.closeInterruptibleInterfaces(); p.setRegistered(false); h.tasks.forEach(task => task.stop()); });
  // This large parity file intentionally registers many copies of each quest
  // in one process; make the public completion query resolve against this
  // test's current Children of the Sun player rather than an older fixture.
  (h.events['quest:is-complete'] ??= []).push(request => {
    if (request.key === 'children_of_the_sun') request.complete = h.quest.isComplete(request.player);
  });
  require('../plugins/world/Quetzals.plugin').register(h.api);
  const starts = [];
  h.events['npc-dialogue:start'] = [event => starts.push(event)];
  const primio = h.namedNpcs.get('Primio').Travel;
  const keeper = h.namedNpcs.get('Regulus Cento').Travel;

  assert.equal(primio({ player: p, npcId: N.PRIMIO_2 }), true);
  assert.equal(h.tasks.length, 0, 'an uncompleted quest cannot start the flight');
  assert.match(p.messages.at(-1), /complete Children of the Sun/i);

  h.quest.complete(p);
  p.getPacketSender().sendInterfaceRemoval(); // the reward scroll
  const baselineTasks = h.tasks.length;
  primio({ player: p, npcId: N.PRIMIO_2 });
  assert.notEqual(p.varbits.get(9652), 2, 'opening the conversation alone does not agree to the trip');
  assert.equal(starts.at(-1).npcId, N.REGULUS_CENTO_2);
  assert.equal(starts.at(-1).variant, 'talking-in-varrock-talking-to-take-the-first-trip');
  assert.equal(p.getLocation().getX(), 3210, 'opening the menu does not move the player');
  // "Sounds good." agrees to it (rec 1695 tick 450): 1 -> 2, and both of them gain Travel.
  h.line(p, N.REGULUS_CENTO_2, 'Sounds good.').after();
  assert.equal(p.varbits.get(9652), 2, 'agreeing to the trip advances the captured menu state');

  // Closing/reopening before accepting uses the source's shorter retry menu.
  keeper({ player: p, npcId: N.REGULUS_CENTO_2 });
  assert.equal(starts.at(-1).variant, 'talking-in-varrock-talking-again-before-taking-the-first-trip');
  assert.equal(h.tasks.length, baselineTasks, 'the cancel/reopen path does not launch a flight');

  // Exercise the real resolver on arrival using Fortis's cache ID and the
  // selected tail of the canonical first-trip transcript.
  require('../plugins/npcs/NpcDialogues.plugin').register(h.api);
  h.action(p, N.REGULUS_CENTO_2, 'Kectpl');
  h.action(p, N.REGULUS_CENTO_2, 'Kectpl');
  assert.equal(h.tasks.length, baselineTasks + 1, 'the canonical accepted menu action starts the flight');
  h.tick(4);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1700, 3141, 0]);
  assert.equal(p.varbits.get(9650), 1, 'the first arrival records Varlamore visited');
  assert.equal(p.varbits.get(9652), 3, 'the captured first-trip state advances on landing');
  assert.equal(starts.at(-1).npcId, N.REGULUS_CENTO_3);
  assert.equal(starts.at(-1).variant, 'talking-in-varrock-talking-to-take-the-first-trip');
  assert.equal(typeof starts.at(-1).select, 'function', 'arrival resumes from the source transcript after Kectpl');
  h.continueUntil(p, () => p.text.includes('Well, here we are!'), 20);
  assert.match(p.text, /Well, here we are! Welcome to Fortis!/,
    'the registered runner resolves the arrival to the canonical Varrock transcript tail');
  assert.ok(p.manager.getOwner(), 'the trusted arrival uses an actual dialogue owner');
  assert.equal(p.getSession().flushPackets(), true, 'flush the actual session queue to the captured transport');
  assert.ok(frames.some(frame => frame.includes(Buffer.from('Well, here we are! Welcome to Fortis!'))),
    'the actual sender encoded the welcome, rather than a catch-all test double skipping presentation');

  h.tick(3);
  h.continueUntil(p, () => p.varbits.get(9652) === 4, 30);
  assert.equal(p.varbits.get(9652), 4, 'finishing the captured welcome reaches the final first-trip state');

  h.namedNpcs.get('Primio').Travel({ player: p, npcId: N.PRIMIO_3 });
  h.tick(4);
  // rsprox 226/01695.txt:41709 (and 234/03275.txt:91289, :91595): Primio lands at (3280, 3412, 0).
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [3280, 3412, 0]);
  h.tick(3);
  h.namedNpcs.get('Primio').Travel({ player: p, npcId: N.PRIMIO_2 });
  h.tick(4);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1700, 3141, 0]);
  assert.equal(p.varbits.get(9652), 4, 'later Fortis trips keep the completed first-trip state');
  assert.equal(starts.length, 3, 'repeat flights do not replay the initial menu or arrival dialogue');
});

// ---------------------------------------------------------------------------
// Children of the Sun - live scene spawns (RSProx 1637)
// ---------------------------------------------------------------------------
function childrenOfTheSun() {
  const h = harness('ChildrenOfTheSun'), p = player();
  return { h, p };
}

test('COTS delegation walks into the square and stops in the captured formation', () => {
  const { h, p } = childrenOfTheSun();
  h.quest.setStage(p, 2);
  const before = h.npcs.length;
  h.action(p, N.ALINA_2, 'wltzqo');
  assert.equal(h.npcs.length, before, 'the delegation appears behind the fade, not before it');
  h.tick(2); // 1637: the fade at 7759, the delegation at 7761
  const arrived = h.npcs.slice(before);
  // rsprox.com fd0123f7 t137: King Roald's party of four waits at x 3217.
  const spawned = arrived.filter(npc => npc.x !== 3217);
  assert.equal(arrived.length - spawned.length, 4, 'the king, Aeonisig Raispher and two guards wait for it');
  assert.equal(spawned.length, 10, 'the delegation is ten NPCs, not just a camera move');
  const byId = new Map(spawned.map(npc => [npc.getId(), npc]));
  const origins = [
    [N.PRINCE_ITZLA_ARKAN_2, 3233, 3430],
    [N.SERVIUS_TEOKAN_OF_RALOS, 3233, 3429],
    [N.FURIA_TULLUS, 3234, 3430],
    [N.ENNIUS_TULLUS, 3234, 3429],
    [N.KNIGHT_OF_VARLAMORE_3, 3232, 3430],
    [N.KNIGHT_OF_VARLAMORE_4, 3232, 3429],
    [N.KNIGHT_OF_VARLAMORE_5, 3234, 3430],
    [N.KNIGHT_OF_VARLAMORE_6, 3234, 3429],
    [N.KNIGHT_OF_VARLAMORE_7, 3236, 3430],
    [N.KNIGHT_OF_VARLAMORE_8, 3236, 3429],
  ];
  const stops = [
    [N.PRINCE_ITZLA_ARKAN_2, 3219, 3430],
    [N.SERVIUS_TEOKAN_OF_RALOS, 3219, 3429],
    [N.FURIA_TULLUS, 3220, 3430],
    [N.ENNIUS_TULLUS, 3220, 3429],
    [N.KNIGHT_OF_VARLAMORE_3, 3219, 3431],
    [N.KNIGHT_OF_VARLAMORE_4, 3219, 3428],
    [N.KNIGHT_OF_VARLAMORE_5, 3220, 3431],
    [N.KNIGHT_OF_VARLAMORE_6, 3220, 3428],
    [N.KNIGHT_OF_VARLAMORE_7, 3221, 3430],
    [N.KNIGHT_OF_VARLAMORE_8, 3221, 3429],
  ];
  for (const [id, x, y] of origins) {
    const npc = byId.get(id);
    assert.ok(npc, `delegation member ${id} spawned`);
    assert.deepEqual([npc.x, npc.y], [x, y], `delegation ${id} spawns at the captured origin`);
    assert.ok(npc.getMovementQueue().hasPendingWork(), `delegation ${id} queues its walk instead of teleporting`);
    assert.equal(npc.scriptedMovement, true, `delegation ${id} keeps the wander coordinator off its route`);
  }
  const itzla = byId.get(N.PRINCE_ITZLA_ARKAN_2);
  assert.deepEqual([itzla.getLocation().getX(), itzla.getLocation().getY()], [3232, 3430], 'the walk starts on the tick it appears (7761)');
  h.tick(1);
  assert.deepEqual([itzla.getLocation().getX(), itzla.getLocation().getY()], [3231, 3430], 'the delegation advances one tile per tick');
  h.tick(20);
  for (const [id, x, y] of stops) {
    const npc = byId.get(id);
    assert.ok(npc, `delegation member ${id} spawned`);
    assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [x, y], `delegation ${id} stop`);
    assert.equal(npc.getMovementQueue().hasPendingWork(), false, `delegation ${id} finished its walk`);
  }
});

test('COTS guards use the captured posts, facings and wander paths', () => {
  const { h, p } = childrenOfTheSun();
  h.quest.setStage(p, 10);
  p.moveTo(new core.Location(3211, 3437, 0));
  h.line(p, N.SERGEANT_TOBYN, "Alright, I'll get to it.", { player: "Alright, I'll get to it." }).before();
  const guards = h.npcs.filter(npc => [N.GUARD_187, N.GUARD_190, N.GUARD_193, N.GUARD_196,
    N.GUARD_199, N.GUARD_202, N.GUARD_205, N.GUARD_208, N.GUARD_211, N.GUARD_214].includes(npc.getId()));
  assert.equal(guards.length, 10);
  const posts = new Map(guards.map(npc => [npc.getId(), npc]));
  const leaning = posts.get(N.GUARD_196); // 12677, the guard on Lowe's north wall
  assert.deepEqual([leaning.getLocation().getX(), leaning.getLocation().getY()], [3237, 3427]);
  assert.equal(leaning.face, 1, 'leaning guard faces north (rsprox.com fd0123f7 t530)');
  assert.equal(leaning.wanderRadius, 0, 'the leaning guard stays put');
  const patrol = posts.get(N.GUARD_199);
  assert.equal(patrol.wanderRadius, 2, 'a real guard walks the tiles round his post');
  assert.equal(posts.get(N.GUARD_187).face, 4, 'bandit outside the tent faces east');
  assert.equal(posts.get(N.GUARD_190).face, 7, 'bandit by the news stand faces south-east');
});

test('COTS door scene spawns the waiting bandits inside the house', () => {
  const { h, p } = childrenOfTheSun();
  h.quest.setStage(p, 8);
  const before = h.npcs.length;
  const event = { player: p, objectId: core.ObjectIdentifiers.DOOR_695, location: { x: 3259, y: 3400 }, handled: false };
  h.emit('door:toggle', event);
  assert.equal(event.handled, true);
  h.tick(2); // the scene is set behind the fade
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3254, 3397], 'player is placed where live walks them to the window from');
  const spawned = h.npcs.slice(before);
  assert.equal(spawned.length, 5, 'bag guard and four bandits appear for the eavesdrop');
  assert.deepEqual(spawned.map(npc => npc.getId()).sort(), [N.GUARD_186, N.BANDIT_16, N.BANDIT_17, N.BANDIT_18, N.BANDIT_19].sort());
  assert.deepEqual(spawned.map(npc => [npc.getLocation().getX(), npc.getLocation().getY()]).sort(),
    [[3260, 3400], [3261, 3398], [3261, 3402], [3263, 3399], [3263, 3401]].sort());
});

test('COTS Unmark puts a marked guard back only while the guards are being marked', () => {
  const { h, p } = childrenOfTheSun();
  const { Unmark } = h.namedNpcs.get('Guard');
  p.setAttribute('quest.children_of_the_sun.guards', 0b1111);

  h.quest.setStage(p, 24);
  const before = h.npcs.length;
  assert.equal(Unmark({ player: p, npcId: N.GUARD_191 }), true);
  assert.equal(h.npcs.length, before, 'no guard is respawned in Varrock Square after the quest');
  assert.equal(p.getAttribute('quest.children_of_the_sun.guards'), 0b1111, 'the marks are left as they were');

  h.quest.setStage(p, 14);
  assert.equal(Unmark({ player: p, npcId: N.GUARD_191 }), true);
  assert.equal(h.npcs.length, before, 'the bandits are already arrested at 14');
  assert.equal(p.getAttribute('quest.children_of_the_sun.guards'), 0b1111);

  h.quest.setStage(p, 12);
  Unmark({ player: p, npcId: N.GUARD_191 });
  assert.equal(h.npcs.at(-1).getId(), N.GUARD_190, 'the guard offers Mark again');
  assert.equal(p.getAttribute('quest.children_of_the_sun.guards'), 0b1101);
  assert.equal(h.quest.getStage(p), 12, 'marking stays at 12 until the arrest');
});

test('QuestScenes instances: the copy, translated tiles, and walking out, logout, death and a server stop all land on the real map', () => {
  const { createQuestScenes } = require('../plugins/quests/QuestScenes');
  const { h, p } = tp();
  const ended = [];
  const Scenes = createQuestScenes(h.api, { onEnd: (_player, scene, logout) => ended.push([scene.name, logout]), recoveryAttribute: 'test:scene-exit' });
  const login = h.hooks.onPlayerLogin.at(-1), grave = h.events['gravestones:grave-location'].at(-1);
  const BOUNDS = [[1745, 1770, 3058, 3080, 0]], EXIT = [1756, 3070, 0];
  const open = () => Scenes.open(p, 'dunk', BOUNDS, {}, { instance: { sourceChunk: [213, 377] }, at: [1756, 3070, 0], exit: EXIT });
  p.moveTo(new core.Location(1750, 3070, 0));

  const scene = open();
  const area = assertCopy(p, [213, 377]);
  assert.deepEqual(src(p, p.getLocation()), [1756, 3070]);
  assert.deepEqual(p.attrs.get('test:scene-exit'), EXIT, 'the exit is saved while the copy plays');
  const fountain = Scenes.actor(scene, 12930, [1757, 3068], [1787, 3069]);
  assert.ok(area.contains(fountain.getLocation())); assert.deepEqual(src(p, fountain.getLocation()), [1757, 3068]);
  assert.deepEqual(Scenes.toSource(fountain).getX(), 1757, 'an actor reads back as its source tile');
  const loc = Scenes.loc(scene, { id: 29733, x: 1757, y: 3068 });
  assert.deepEqual(src(p, loc.getLocation()), [1757, 3068]);
  Scenes.camera(p, [1760, 3060, 650], [1757, 3072, 350]);
  const move = p.log.filter(row => row[0] === 'sendCameraMoveTo').at(-1);
  assert.deepEqual([...src(p, new core.Location(move[1], move[2], 0)), move[3]], [1760, 3060, 650]);
  Scenes.face(p, fountain.getLocation()); // a mobile's own position is used as it is
  const request = { player: p, location: p.getLocation(), tile: null };
  grave(request); assert.deepEqual(request.tile, { x: 1756, y: 3070, z: 0 }, 'a death leaves its grave at the exit');

  // Walking off the playable box ends it on the matching real tile, a tick later.
  p.moveTo(area.sourceTile(1744, 3070, 0)); area.process(p);
  assert.ok(Scenes.get(p)); h.tick(1);
  assert.equal(Scenes.get(p), null); assert.equal(p.getArea(), null);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1744, 3070]);
  assert.ok(area.isDestroyed()); assert.ok(fountain.removed); assert.equal(p.attrs.get('test:scene-exit'), null);
  assert.deepEqual(ended.at(-1), ['dunk', false]);

  // A logout is saved at the exit, wherever in the copy the player stood.
  open(); const second = p.getArea(); p.moveTo(second.sourceTile(1762, 3076, 0));
  Scenes.end(p, true);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [1756, 3070]); assert.ok(second.isDestroyed());
  assert.deepEqual(ended.at(-1), ['dunk', true]);

  // A server stop mid-scene: the save holds a copy's tile and the exit, and login brings them back.
  const stopped = player(); stopped.attrs.set('test:scene-exit', EXIT); stopped.moveTo(new core.Location(9000, 9000, 0));
  login({ player: stopped });
  assert.deepEqual([stopped.getLocation().getX(), stopped.getLocation().getY()], [1756, 3070]);
  assert.equal(stopped.attrs.get('test:scene-exit'), null);

  // Scenes without an instance are the private areas they were.
  const plain = Scenes.open(p, 'plain', BOUNDS);
  assert.ok(!(plain.area instanceof core.TemplatedInstanceArea)); Scenes.end(p, false);
});

test("TP ending: another quest's requirements guard (Beneath Cursed Sands) leaves Twilight's Promise's condition to it", () => {
  const h = harness('BeneathCursedSands'), p = player();
  const ask = (page, text) => (h.hooks.onNpcDialogueCondition ?? []).map(fn => fn({ player: p, npcId: N.PRINCE_ITZLA_ARKAN_3,
    pages: [{ page }], stepId: 'Yuos3g', text })).find(answer => answer !== null && answer !== undefined) ?? null;
  const unmet = 'If the player does not meet all of the requirements to start The Heart of Darkness:';
  assert.equal(ask("Twilight's Promise", unmet), null, 'Beneath Cursed Sands does not answer for Twilight\'s Promise');
  assert.equal(ask('Prince Itzla Arkan', 'If the player does not meet all of the requirements:'), null, "nor for Prince Itzla Arkan's page");
});

test('QuestScenes music: a scene copy plays its own track, unlocks it, and the area\'s own music comes back as it ends', () => {
  // The palace region has more than one area track and PlayerSession picks one with Math.random (PlayerSession.ts, through
  // Music.pickAreaTrack), so the first and the second pick can differ: pin the random for this test (restored in finally) so
  // the "same music comes back" comparison below does not depend on the draw.
  const realRandom = Math.random;
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { createQuestScenes } = require('../plugins/quests/QuestScenes');
  const { h, p } = tp();
  const Scenes = createQuestScenes(h.api, {});
  const songs = [], unlocked = [];
  const sender = p.getPacketSender();
  const audio = p.getAudioSettings;
  p.getAudioSettings = () => ({ 18: 0 });
  const sendSong = sender.sendSong;
  const realSender = new Proxy(sender, { get: (target, key) => key === 'sendSong' ? (id => { songs.push(id); return realSender; }) : target[key] });
  p.getPacketSender = () => realSender;
  const ground = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager').ItemOnGroundManager;
  const onRegionChange = ground.onRegionChange, emit = PluginManager.emitCustomEvent;
  ground.onRegionChange = noop;
  PluginManager.emitCustomEvent = (name, event) => { if (name === 'music:unlock-track') unlocked.push(event.trackId); };
  const session = new PlayerSession({ isOpen: true });
  session.setPlayer(p);
  const flush = () => { try { session.flush(); } catch {} };
  Math.random = () => 0;
  try {
    p.moveTo(new core.Location(1683, 3156, 0));
    flush(); const palace = songs.splice(0);
    assert.equal(palace.length, 1, 'the palace region plays its track');
    Scenes.open(p, 'verdict', [[1665, 1700, 3145, 3170, 0]], { musicTrack: 810 },
      { instance: { sourceChunk: [204, 388] }, at: [1684, 3157, 0], exit: [1683, 3156, 0] });
    unlocked.length = 0;
    flush(); assert.deepEqual(songs.splice(0), [810]); assert.deepEqual(unlocked, [810], 'and unlocks it (tick 2290)');
    Scenes.end(p, false); p.moveTo(new core.Location(1683, 3156, 0));
    flush(); assert.deepEqual(songs.splice(0), palace, 'the palace music comes back (tick 2352)');
    assert.throws(() => Scenes.open(p, 'nowhere', [[1665, 1700, 3145, 3170, 0]], {}, { instance: { sourceChunk: [204, 388] } }),
      /without an exit/, 'an instance scene needs an exit to save a logout at');
  } finally {
    Math.random = realRandom; ground.onRegionChange = onRegionChange; PluginManager.emitCustomEvent = emit; p.getAudioSettings = audio; void sendSong;
  }
});

// The start link follows the chatbox (chatbox_transparency 4608): <col=081190> opaque (a default player), <col=0ab0ff> transparent.
// Each quest's own start hook through its own plugin; the helper is the real questStartMessage.
for (const [background, transparent, colour] of [['opaque (a default player)', false, '081190'], ['transparent', true, '0ab0ff']]) {
  const startLink = (name, make, hook, extra = {}) => {
    const { h, p } = make();
    if (transparent) p.varbits.set(4608, 1);
    h.emit('npc-dialogue:hook', { player: p, hook, ...extra });
    assert.ok(p.messages.includes(`You've started a new quest: <col=${colour}>${name}</col>`), p.messages.join('|'));
  };
  test(`start links on an ${background} chatbox are ${colour}: Ethically Acquired Antiquities, Meat and Greet, At First Light, Twilight's Promise`, () => {
    startLink('Ethically Acquired Antiquities', eaa, 'quest:ethically-acquired-antiquities:start');
    startLink('Meat and Greet', mag, 'quest:meat-and-greet:start', { npcId: N.EMELIO });
    startLink('At First Light', afl, 'quest:at-first-light:start', { npcId: N.GUILDMASTER_APATURA });
    startLink("Twilight's Promise", tp, 'quest:twilight-s-promise:start');
  });
}
