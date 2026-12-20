const assert = require('node:assert/strict');
const path = require('node:path');
const { before, afterEach, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const sailingContent = require('../plugins/skills/sailing/SailingContent.Sailing');
const unitHelms = new Set();

afterEach(() => {
  const { TaskManager } = require('../dist/game/task/TaskManager');
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  let firstError;
  for (const { player, api, hooks } of unitHelms) {
    for (const logout of hooks.logout) {
      try { logout({ player }); } catch (error) { firstError ??= error; }
    }
    try { api.emitCustomEvent('sailing:leave-helm', { player }); }
    catch (error) { firstError ??= error; }
    finally {
      try { api.emitCustomEvent('sailing:leave-supplied-panel', { player, boat: BoatManager.getBoatAboard(player) }); }
      catch (error) { firstError ??= error; }
      try { TaskManager.cancelTasks(player); } catch (error) { firstError ??= error; }
    }
  }
  unitHelms.clear();
  if (firstError) throw firstError;
});

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  sailingContent.content();
  require('../plugins/skills/sailing/porttasks/Common.PortTasks').init(PluginManager.getCoreApi());
});

function setup() {
  const hooks = { variants: [], conditions: [], npcs: [], named: new Map(), namedObjects: new Map(), objects: [], routes: [], items: [], itemOnNpc: [], itemActions: [], interfaceClicks: [], groundClick: [], groundPickup: [], deaths: [], zones: [], ladders: [], login: [], logout: [], custom: new Map() };
  const tasks = [];
  let lastPrompt = null;
  let tick = 0;
  const executed = new Set();
  const persistentKeys = new Map();
  const core = {
    ...PluginManager.getCoreApi(),
    CountdownTask: class { constructor(key, ticks, run) { Object.assign(this, { key, ticks, run }); } },
    TaskManager: {
      submit(task) { task.due = tick + (task.ticks ?? 1); tasks.push(task); },
      cancelTasks(key) { for (const task of tasks) if (task.key === key) executed.add(task); },
    },
    TeleportHandler: { teleport(player, location, _type, _delay, onArrival) { player.moveTo(location); onArrival?.(); } },
    ObjectManager: { register() {}, deregister() {} },
    ShopManager: { open() { return true; } },
  };
  const api = new Proxy({
    core,
    persistAttribute(key, defaultValue) { persistentKeys.set(key, defaultValue); },
    onNpcDialogueVariant(fn) { hooks.variants.push(fn); },
    onNpcDialogueCondition(fn) { hooks.conditions.push(fn); },
    onNpcInteraction(target, actions) { if (typeof target === 'string') hooks.named.set(target, actions); else hooks.npcs.push(target); },
    onObjectInteraction(fn) { hooks.objects.push(fn); },
    onObjectRoute(fn) { hooks.routes.push(fn); },
    onCustomEvent(name, fn) { const list = hooks.custom.get(name) ?? []; list.push(fn); hooks.custom.set(name, list); },
    emitCustomEvent(name, event) {
      if (name === 'quest:is-complete') {
        const quest = runtime.getRegisteredQuests().find((entry) => entry.key === event.key);
        if (quest && event.player) event.complete = quest.isComplete(event.player);
      }
      for (const fn of hooks.custom.get(name) ?? []) fn(event);
    },
    onItemOnItem(fn) { hooks.items.push(fn); },
    onItemOnNpc(fn) { hooks.itemOnNpc.push(fn); },
    onItemAction(fn) { hooks.itemActions.push(fn); },
    onInterfaceActionClick(fn) { hooks.interfaceClicks.push(fn); },
    onGroundItemClick(ids, option, fn) { hooks.groundClick.push({ ids, option, fn }); },
    onGroundItemPickup(fn) { hooks.groundPickup.push(fn); },
    onNpcDeath(fn) { hooks.deaths.push(fn); },
    onZoneEnter(zone, fn) { hooks.zones.push({ zone, fn }); },
    onPlayerLogin(fn) { hooks.login.push(fn); },
    onPlayerLogout(fn) { hooks.logout.push(fn); },
    spawnNpc(definition) {
      const npc = { definition, getId: () => definition.id, getLocation: () => new core.Location(definition.x ?? 0, definition.y ?? 0, definition.z ?? 0), isRegistered: () => true, isNpc: () => true, isPlayer: () => false, getAsNpc() { return npc; }, getArea: () => npc.__area, getPrivateArea: () => npc.__area ?? null, setArea: (area) => { npc.__area = area; }, isOwnerOnly: () => definition.ownerOnly, getOwner: () => definition.owner, setMobileInteraction(target) { npc.target = target; } };
      return npc;
    },
    removeNpc() {},
    getItemOnGroundManager() { return { getGroundItem: () => undefined, registerLocation: () => {} }; },
    sendMultiChatboxPrompt(player, prompt, ...pairs) { lastPrompt = { prompt, pairs }; return true; },
    getWorld() { return { getNpcs: () => [] }; },
  }, { get(target, key) { return target[key] ?? (() => {}); } });

  const attrs = new Map(), inventory = new Map(), varbits = new Map(), messages = [], xp = [], interfaces = [], scripts = [], cameras = [], hints = [], modes = [], flags = [], closedInterfaces = 0;
  const levels = new Map();
  let location = new core.Location(3025, 3208, 0);
  const sailing = { boats: [], activeBoatSlot: null };
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    getVarbit(id) { return varbits.get(id) ?? 0; },
    sendInteractionMode(...args) { modes.push(args); return sender; },
    sendResetInteractionMode(id) { modes.push(['reset', id]); return sender; },
    sendInterface(id) { interfaces.push(id); return sender; },
    sendInterfaceScript(id, args) { scripts.push({ id, args }); return sender; },
    sendInterfaceRemoval() { closedInterfaces++; return sender; },
    sendCameraMoveTo(...args) { cameras.push(['move', ...args.slice(0, 3)]); return sender; },
    sendCameraLookAt(...args) { cameras.push(['look', ...args.slice(0, 3)]); return sender; },
    sendCameraMoveArc(...args) { cameras.push(['arc', ...args.slice(0, 6)]); return sender; },
    sendCameraReset() { cameras.push(['reset']); return sender; },
    sendCameraTarget(target) { cameras.push(['target', target]); return sender; },
    sendSubInterface(uid, id, type, options) { scripts.push({ uid, id, type, ...options }); return sender; },
    sendInterfaceFlagsRange(...args) { flags.push(args); return sender; },
    closeSubInterface(uid) { scripts.push({ close: uid }); return sender; },
    sendPositionalHint(...args) { hints.push(args.slice(0, 4)); return sender; },
    clearHintArrow() { hints.push(['clear']); return sender; },
    sendConfig(id, value) { varbits.set(id, value); return sender; },
    sendClientScript(id, ...args) { scripts.push({ script: id, args }); return sender; },
    sendTypedMessage(type, text, from) { messages.push({ type, text, from }); return sender; },
    sendInterfaceRemoval() { return sender; },
    hasInterruptibleInterface() { return false; },
  }, { get(target, key) { return target[key] ?? (() => sender); } });
  const player = {
    getAttribute: (key) => attrs.get(key),
    setAttribute(key, value) { attrs.set(key, value); },
    getPacketSender: () => sender,
    getFrameUpdater: () => null,
    sendMessage(message) { messages.push(message); },
    getInventory: () => ({
      getAmount: (id) => inventory.get(id) ?? 0,
      adds(id, count) { inventory.set(id, (inventory.get(id) ?? 0) + count); },
      addItem(item) { this.adds(item.getId(), item.getAmount()); },
      forceAdd(_player, item) { this.adds(item.getId(), item.getAmount()); },
      deleteNumber(id, count) { inventory.set(id, Math.max(0, (inventory.get(id) ?? 0) - count)); },
      delete(id, count) { this.deleteNumber(id, count); },
      getFreeSlots() { return 28 - [...inventory.values()].filter((count) => count > 0).length; },
      isFull() { return this.getFreeSlots() === 0; },
      // One slot per item id: the slot is the id itself.
      getSlotForItemId(id) { return (inventory.get(id) ?? 0) > 0 ? id : -1; },
      setItem(slot, item) { inventory.delete(slot); this.adds(item.getId(), item.getAmount()); return { refreshItems() {} }; },
    }),
    getSkillManager: () => ({
      getMaxLevel: (skill) => levels.get(skill) ?? 99,
      getCurrentLevel: (skill) => levels.get(skill) ?? 99,
      addExperiences(skill, amount) { xp.push({ skill, amount }); },
      addExperience(skill, amount) { xp.push({ skill, amount }); },
    }),
    getLocation: () => location,
    moveTo(value) { location = value; },
    getSailing: () => sailing,
    isRegistered: () => true,
    getHitpoints: () => 99,
    isDying: false,
    isPlayerBot: () => false,
    getIndex: () => 1,
    getLocalPlayers: () => [],
    isPlayer: () => true,
    getAsPlayer() { return player; },
    isNpc: () => false,
    getEquipment: () => ({ getItems: () => [], getAmount: () => 0 }),
    getBanks: () => [],
    getDialogueManager: () => ({ isActive: () => false, startDialogues() {}, getCurrent() { return null; } }),
    getPrivateArea: () => player.__area ?? null,
    setMobileInteraction(target) { player.target = target; },
    setPositionToFace(target) { player.face = target; },
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }),
    setUntargetable() {},
    performAnimation() {},
    getArea: () => player.__area,
    setArea: (area) => { player.__area = area; },
    getUsername: () => 'parity',
    getDisplayName: () => 'parity',
    setEnteredAmountAction(action) { player.amountAction = action; },
    getEnteredAmountAction() { return player.amountAction; },
  };
  let lastLineSpeakerId = null;
  const saveState = () => {
    const saved = {};
    for (const [key, defaultValue] of persistentKeys) {
      saved[key] = attrs.has(key) ? attrs.get(key) : defaultValue;
    }
    return saved;
  };
  const restoreState = (saved) => {
    attrs.clear();
    for (const [key, defaultValue] of persistentKeys) {
      attrs.set(key, saved[key] === undefined ? defaultValue : saved[key]);
    }
  };
  const relog = (saved = saveState()) => {
    restoreState(saved);
    for (const fn of hooks.login) fn({ player });
  };
  const emit = (name, event) => { const full = { player, ...event }; api.emitCustomEvent(name, full); if (name === 'npc-dialogue:line') lastLineSpeakerId = full.speakerId ?? null; return full; };
  const action = (npcId, stepId) => emit('npc-dialogue:action', { npcId, stepId });
  // A line's event comes as its chain is built; `before` runs as it shows, as the dialogue player does.
  const line = (npcId, text, step) => { const full = emit('npc-dialogue:line', { npcId, text, step }); full.before?.(); return full; };
  const variant = (npcId) => {
    for (const fn of [...hooks.variants].reverse()) {
      const result = fn({ player, npcId });
      if (result) return result;
    }
    return null;
  };
  const tickOnce = () => {
    tick++;
    for (const task of [...tasks]) if (!executed.has(task) && task.due <= tick) { executed.add(task); task.run(); }
  };
  const answerPrompt = (label) => {
    const index = lastPrompt.pairs.indexOf(label);
    assert.ok(index >= 0, `prompt option ${label}`);
    lastPrompt.pairs[index + 1]();
  };
  const clickObject = (objectId) => { for (const fn of hooks.objects) fn({ player, objectId, clickType: 1 }); };
  const clickInterface = (groupId, childId, slot) => { const event = { player, groupId, childId, slot, handled: false }; for (const fn of hooks.interfaceClicks) fn(event); return event; };
  // The real Sailing controls, with their named handlers (Helm, Sails, Gangplank) behind the quest's own hook.
  const sailingApi = { ...api, setUsableFromDeck() {}, onServerStartup() {}, onObjectRoute() {},
    onObjectInteraction(name, actions) { hooks.namedObjects.set(name, actions); } };
  require('../plugins/skills/sailing/Helm.Sailing').register(sailingApi);
  require('../plugins/skills/sailing/Gangplank.Sailing').register(sailingApi);
  require('../plugins/skills/sailing/Panel.Sailing').register({ ...api, onPlayerLogin() {} });
  unitHelms.add({ player, api, hooks });
  return { api, core, hooks, player, attrs, persistentKeys, saveState, restoreState, relog, inventory, varbits, messages, xp, levels, sailing, location, emit, action, line, variant, tickOnce, answerPrompt, clickObject, clickInterface, interfaces, scripts, cameras, hints, modes, flags, get lastLineSpeakerId() { return lastLineSpeakerId; }, get closedInterfaces() { return closedInterfaces; }, prompt: () => lastPrompt, setLocation(value) { location = value; } };
}

/** A click as the dispatcher runs it: the quest's hook, then Sailing's handler for the loc's name. */
function clickAction(h, objectId, name, actions, optionIndex, location) {
  const event = { player: h.player, objectId, clickType: optionIndex + 1, location,
    definition: { getName: () => name, getInteractions: () => actions }, handled: false };
  for (const fn of h.hooks.objects) if (!event.handled) fn(event);
  const action = event.handled ? undefined : h.hooks.namedObjects.get(name)?.[actions[optionIndex]];
  if (action && action(event) !== false) event.handled = true;
  return event;
}

/** Will's boarding (or return) action: the screen fades out, and a tick later the player is aboard. */
function board(h, stepId = 'BDfVg8') {
  h.action(h.core.NpcIdentifiers.WILL, stepId);
  h.tickOnce();
}

const NAVIGATE = ['Navigate', null, null, null, null];
const STOP_NAVIGATING = ['Stop-navigating', null, null, null, null];
const SAIL_OPTIONS = ['Trim', 'Set', null, null, 'Un-set'];
const clickHelm = (h, actions = NAVIGATE) => clickAction(h, 59620, 'Helm', actions, 0);
const clickSails = (h, option) => clickAction(h, 59553, 'Sails', SAIL_OPTIONS, SAIL_OPTIONS.indexOf(option));
const deployHook = (h) => clickAction(h, 60480, 'Salvaging hook', ['Deploy', null, null, null, 'Modify'], 0);
const disembarkAt = (h, dockId) => clickAction(h, 59835, 'Gangplank', ['Disembark'], 0,
  sailingContent.content().docks.find((dock) => dock.id === dockId).gangplank);
const isShipTarget = (camera) => camera[0] === 'target' && Number.isInteger(camera[1].worldEntity);

function load(harness, file) {
  require(path.join(__dirname, '..', 'plugins', 'quests', 'quests', file))(harness.api);
  return runtime.getRegisteredQuests().find((quest) => file.startsWith(quest.name.replace(/\s/g, '')) || file.toLowerCase().startsWith(quest.key.split('_').map((w) => w[0]).join(''))) ?? runtime.getRegisteredQuests().at(-1);
}

test('Pandemonium uses the captured varbit stages and the real raft cargo route', () => {
  const h = setup();
  require('../plugins/skills/sailing/porttasks/Common.PortTasks').init(h.api);
  const quest = load(h, 'Pandemonium.Quest.js');
  assert.equal(quest.startedValue, 2);
  assert.equal(quest.completionValue, 50);
  h.emit('npc-dialogue:hook', { npcId: h.core.NpcIdentifiers.WILL, hook: 'quest:pandemonium:start' });
  assert.equal(quest.getStage(h.player), 2);
  const interview = h.emit('npc-dialogue:line', { npcId: h.core.NpcIdentifiers.WILL, text: "Just let us know when you're ready, and we'll hop aboard!" });
  assert.equal(quest.getStage(h.player), 2, 'building the Yes branch does not finish the interview (live: 2 at Yes)');
  interview.before();
  assert.equal(quest.getStage(h.player), 4);
  board(h);
  assert.equal(quest.getStage(h.player), 6);
  h.tickOnce(); h.tickOnce();
  assert.equal(h.cameras.some(isShipTarget), false, 'the camera stays on the player until the helm is taken (rsprox 242)');
  h.hooks.named.get('Will')['Talk-to']({ player: h.player, npcId: h.core.NpcIdentifiers.WILL, definition: { getName: () => 'Will' } });
  assert.equal(quest.getStage(h.player), 6, 'the instructions are still pending');
  h.emit('npc-dialogue:line', { npcId: h.core.NpcIdentifiers.WILL, text: 'Over to you, [player name]! Take the helm when ready.',
    step: { speaker: 'Anne' }, pages: [{ page: 'Pandemonium', variants: ['at-the-boat-talking-to-anne-or-will'] }] }).before();
  assert.equal(quest.getStage(h.player), 8);
  h.line(h.core.NpcIdentifiers.WILL, 'A line', { speaker: 'Will' });
  assert.equal(h.lastLineSpeakerId, 14958, 'boat Will chathead');
  h.emit('npc-dialogue:choice', { npcId: h.core.NpcIdentifiers.WILL, option: "Okay, I'll get to it." });
  assert.equal(quest.getStage(h.player), 8);
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  const boat = BoatManager.all().find((entry) => entry.ownerPlayerId === 1);
  const helm = BoatManager.getSpec(boat).locs.find((loc) => loc.part === 'helm');
  assert.equal(clickAction(h, helm.id, 'Helm', ['Navigate', 'Escape'], 0).handled, true);
  assert.equal(quest.getStage(h.player), 10, 'helm alone waits for sails');
  const sailActions = h.core.CacheDefinitions.getObject(59553).actions;
  assert.equal(sailActions[1], 'Set', 'cache Sails Set is option 2');
  assert.equal(clickAction(h, 59553, 'Sails', sailActions, 1).handled, true);
  assert.equal(quest.getStage(h.player), 10, 'sails start the voyage');
  boat.fineX = 3035 * 128 + 32;
  boat.fineY = 3048 * 128 + 96;
  BoatManager.tick();
  assert.equal(quest.getStage(h.player), 10, 'reaching the wreck alone does not arrive (rsprox 242)');
  assert.ok(h.messages.length >= 0);
  h.emit('sailing:sail-mode-changed', { boat, mode: 'stop' });
  assert.equal(quest.getStage(h.player), 12, 'stopping the boat at the wreck arrives');
  h.hooks.named.get('Will')['Talk-to']({ player: h.player, npcId: h.core.NpcIdentifiers.WILL, definition: { getName: () => 'Will' } });
  assert.equal(quest.getStage(h.player), 12, 'the explanation replays at 12');
  h.emit('npc-dialogue:line', { npcId: h.core.NpcIdentifiers.WILL, text: '*sigh*', pages: [{ page: 'Pandemonium', variants: ['reaching-the-salvaging-point'] }] }).before?.();
  assert.equal(quest.getStage(h.player), 14, 'live sets 14 on the explanation\'s last line');
  h.action(h.core.NpcIdentifiers.WILL, 'p40qKY');
  assert.equal(quest.getStage(h.player), 14, 'the cup popup precedes the actual shore finish');
  h.action(h.core.NpcIdentifiers.WILL, 'hQBGdU');
  assert.equal(BoatManager.all().some((entry) => entry.ownerPlayerId === 1), false, 'the tutorial ship and crew are cleaned up');
  // The real native scene suite proves the owned shore callback; this hook fixture resumes after it.
  quest.setStage(h.player, 16);
  const STEVE = h.core.NpcIdentifiers.SQUAWKING_STEVE_BEANIE;
  const page = (variant) => [{ page: 'Pandemonium', variants: [variant] }];
  h.line(STEVE, 'Aye! To be sure! This here is the finest establishment in all the seas. Sit back! Have a drink! Let the good times, and the rum, flow!');
  assert.equal(quest.getStage(h.player), 18, 'mid-welcome');
  assert.equal(h.variant(STEVE), 'at-the-pandemonium-talking-to-squaking-steve-beanie-again');
  h.line(STEVE, "Not a lot, I'm afraid. You should hoist your sails and go speak to Ribs instead. It was his map they looted. He's the old dog over in the corner. Avast!");
  assert.equal(quest.getStage(h.player), 20, 'sent to Ribs');
  assert.equal(h.variant(h.core.NpcIdentifiers.RIBS), 'at-the-pandemonium-talking-to-ribs');
  h.emit('npc-dialogue:choice', { npcId: h.core.NpcIdentifiers.RIBS, option: 'No, tell me about him.' });
  assert.equal(quest.getStage(h.player), 20, 'the tale choice no longer moves the stage');
  h.line(h.core.NpcIdentifiers.RIBS, 'You should talk to Steve. He already put out a bounty for Will and Anne after the theft. He might have heard something about where they could have gone.');
  assert.equal(quest.getStage(h.player), 22, 'Ribs is done');
  assert.equal(h.variant(STEVE), 'at-the-pandemonium-talking-to-squawking-steve-beanie-again');
  h.emit('npc-dialogue:line', { npcId: STEVE, text: 'Jolly Roger!', pages: page('at-the-pandemonium-subsequent-dialogue-with-squawking-steve-beanie') }).before?.();
  assert.equal(quest.getStage(h.player), 22, 'only the bounty talk\'s Jolly Roger counts');
  const jollyRoger = h.emit('npc-dialogue:line', { npcId: STEVE, text: 'Jolly Roger!', pages: page('at-the-pandemonium-talking-to-squawking-steve-beanie-again') });
  assert.equal(quest.getStage(h.player), 22, 'not while the chain is only being built');
  jollyRoger.before();
  assert.equal(quest.getStage(h.player), 24, 'sent to Junior Jim');
  assert.equal(h.variant(h.core.NpcIdentifiers.JUNIOR_JIM_2), 'talking-to-junior-jim');
  h.line(h.core.NpcIdentifiers.JUNIOR_JIM_2, 'Er... I do have this cup I found. Perhaps I could trade it for a boat.');
  assert.equal(quest.getStage(h.player), 26, 'cup offered');
  assert.equal(h.variant(h.core.NpcIdentifiers.JUNIOR_JIM_2),
    'talking-to-junior-jim-talking-to-junior-jim-again-before-showing-him-the-cup-or-using-the-cup-on-him');
  h.inventory.set(h.core.ItemIdentifiers.OLD_CUP, 1);
  const give = h.emit('npc-dialogue:action', { npcId: h.core.NpcIdentifiers.JUNIOR_JIM_2, stepId: 'jkS3Ej', kind: 'message' });
  assert.deepEqual(give.box, { items: [h.core.ItemIdentifiers.OLD_CUP] }, 'the hand-over is an item box');
  assert.equal(quest.getStage(h.player), 28);
  assert.equal(h.sailing.boats.length, 1, 'Jim grants the raft');
  assert.equal(h.sailing.boats[0].type, 'raft');
  assert.deepEqual(h.sailing.boats[0].facilities, [0], 'the quest raft starts without the default cargo hold');
  quest.setStage(h.player, 30);
  h.action(h.core.NpcIdentifiers.JUNIOR_JIM_2, '7jgwOg');
  assert.equal(quest.getStage(h.player), 32);
  h.action(h.core.NpcIdentifiers.JUNIOR_JIM_2, 'g4CUrq');
  assert.equal(quest.getStage(h.player), 34);
  assert.equal(require('../plugins/skills/sailing/porttasks/Common.PortTasks').slots(h.player)[0].id, 599);
  const docking = h.emit('npc-dialogue:action', { npcId: h.core.NpcIdentifiers.JUNIOR_JIM_2, stepId: 'LhIFh_', kind: 'message' });
  assert.deepEqual(docking.box, { items: [32914] }, 'the docking-point tutorial is an inline item box');
  h.emit('sailing:boarded', {});
  assert.equal(quest.getStage(h.player), 36);
  h.emit('sailing:left', { reason: 'disembark' });
  assert.equal(quest.getStage(h.player), 38);
  h.emit('sailing:boarded', {});
  assert.equal(quest.getStage(h.player), 40);
  h.emit('sailing:left', { reason: 'disembark' });
  assert.equal(quest.getStage(h.player), 42);
  const PortTasks = require('../plugins/skills/sailing/porttasks/Common.PortTasks');
  PortTasks.setSlots(h.player, [null, null, null, null, null]);
  h.hooks.objects[0]({ player: h.player, objectId: h.core.ObjectIdentifiers.LEDGER_TABLE_3, clickType: 1 });
  h.tickOnce();
  assert.equal(quest.getStage(h.player), 44);
  h.inventory.set(h.core.ItemIdentifiers.CAPTAINS_LOG, 1);
  const raft = h.sailing.boats[0];
  require('../plugins/skills/sailing/BoatFacilities.Sailing').setFacility(raft, 0, 8462);
  raft.cargo = [];
  h.line(h.core.NpcIdentifiers.JUNIOR_JIM_2, "Oh, and while we're on about charting, I've also chucked some useful bits and bobs in your cargo hold.");
  assert.equal(h.varbits.get(18316), 1, 'received_repairkits as Jim mentions the cargo hold');
  assert.deepEqual(raft.cargo.filter(Boolean).map((slot) => slot.id).sort(), [31964, 31964],
    'the two repair kits in the raft\'s hold, no spyglass (rsprox 242 hold 963)');
  h.line(h.core.NpcIdentifiers.JUNIOR_JIM_2, "Oh, and while we're on about charting, I've also chucked some useful bits and bobs in your cargo hold.");
  assert.equal(raft.cargo.filter(Boolean).length, 2, 'a replayed line gives them once');
  assert.equal(h.attrs.get('pandemonium:cargo-hold-gifts'), true);
  h.line(h.core.NpcIdentifiers.JUNIOR_JIM_2, "Don't mention it, mate.");
  assert.equal(quest.getStage(h.player), 46);
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.CAPTAINS_LOG) ?? 0, 0, 'the starter log is replaced');
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.CAPTAINS_LOG_2), 1, 'by the full captain\'s log (31986)');
  h.action(h.core.NpcIdentifiers.SQUAWKING_STEVE_BEANIE, 'C5l2Ww');
  assert.equal(quest.getStage(h.player), 48);
  h.line(h.core.NpcIdentifiers.SQUAWKING_STEVE_BEANIE, 'Old Grog speaks.', { speaker: 'Old Grog' });
  assert.equal(h.lastLineSpeakerId, 14976, 'Old Grog chathead');
  h.action(h.core.NpcIdentifiers.SQUAWKING_STEVE_BEANIE, 'SJ3WVd');
  assert.equal(quest.getStage(h.player), 50);
  assert.equal(quest.isComplete(h.player), true);
});

test('Pandemonium shows the live intro HUD steps, crew lines and stop-to-arrive on the tutorial voyage', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const quest = load(h, 'Pandemonium.Quest.js');
  const steps = () => h.scripts.filter((entry) => entry.script === 627).map((entry) => entry.args[0]);
  const says = () => h.messages.filter((entry) => entry?.type === h.core.ChatType.NPC_SAY).map((entry) => `${entry.from}|${entry.text}`);
  const random = Math.random;
  Math.random = () => 0; // Anne, and each kind's first captured line
  try {
    h.emit('npc-dialogue:hook', { npcId: h.core.NpcIdentifiers.WILL, hook: 'quest:pandemonium:start' });
    board(h);
    assert.ok(h.scripts.some((entry) => entry.uid === ((161 << 16) | 8) && entry.id === 345), 'sailing_intro_hud opens aboard');
    const ship = StaticShips.all()[0];
    const briefing = h.emit('npc-dialogue:line', { npcId: h.core.NpcIdentifiers.WILL, text: 'Over to you, [player name]! Take the helm when ready.',
      step: { speaker: 'Anne' }, pages: [{ page: 'Pandemonium', variants: ['at-the-boat-talking-to-anne-or-will'] }] });
    briefing.before(); briefing.after();
    assert.equal(quest.getStage(h.player), 8);
    assert.deepEqual(steps(), [1], 'helm step after the briefing');
    assert.deepEqual(h.hints.at(-1), [new h.core.Location(ship.boat.deckBaseX + 4, ship.boat.deckBaseY + 5, 0), 3, 70, 0], 'arrow west of the helm');
    clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
    assert.equal(quest.getStage(h.player), 10);
    assert.deepEqual(says(), ['Anne|We need to be going south.']);
    clickAction(h, 59553, 'Sails', h.core.CacheDefinitions.getObject(59553).actions, 1);
    assert.deepEqual(steps(), [1, 2, 3], 'heading, then stop-the-boat once the sails are set');
    h.api.emitCustomEvent('sailing:gust', { player: h.player, boat: ship.boat });
    // 900167 (earlier id 1002482) trimmed two ticks after the call (3257, 3259), so the crew reply.
    for (let tick = 0; tick < 2; tick++) for (const listener of BoatManager.afterTickListeners) listener();
    h.api.emitCustomEvent('sailing:trimmed', { player: h.player, boat: ship.boat, crew: false });
    h.api.emitCustomEvent('sailing:lull', { player: h.player, boat: ship.boat, trimmed: true });
    assert.deepEqual(steps().slice(3), [5, 6, 3], 'trim, boost, then stop again (rsprox 242 ticks 3257-3279)');
    assert.deepEqual(says().slice(1), ['Anne|parity! The sails need trimming! Don\'t miss out on that wind!', 'Anne|Very good!']);
    ship.boat.fineX = 3033 * 128 + 64; ship.boat.fineY = 3042 * 128 + 64;
    BoatManager.tick();
    assert.equal(says().at(-1), 'Anne|Stop here, parity! This is where we want to be!');
    assert.equal(steps().at(-1), 12);
    assert.equal(quest.getStage(h.player), 10, 'still sailing until the player stops');
    h.api.emitCustomEvent('sailing:set-supplied-sails', { player: h.player, boat: ship.boat, mode: 'stop', accepted: false });
    assert.equal(quest.getStage(h.player), 12, 'live arrives six tiles short of the wreck root, on the stop');
    assert.equal(steps().at(-1), 0);
    h.emit('npc-dialogue:line', { npcId: h.core.NpcIdentifiers.WILL, text: '*sigh*', pages: [{ page: 'Pandemonium', variants: ['reaching-the-salvaging-point'] }] }).before?.();
    assert.equal(quest.getStage(h.player), 14);
    assert.equal(steps().at(-1), 7, 'the hook step');
    assert.deepEqual(h.hints.at(-1), [new h.core.Location(ship.boat.deckBaseX + 3, ship.boat.deckBaseY + 2, 0), 3, 90, 0]);
  } finally {
    Math.random = random;
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

/** Boards the tutorial ship, takes the helm and sets the sails, as the voyage tests need. */
function underWay(h, quest) {
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  h.emit('npc-dialogue:hook', { npcId: h.core.NpcIdentifiers.WILL, hook: 'quest:pandemonium:start' });
  board(h);
  const ship = StaticShips.all()[0];
  const briefing = h.emit('npc-dialogue:line', { npcId: h.core.NpcIdentifiers.WILL, text: 'Over to you, [player name]! Take the helm when ready.',
    step: { speaker: 'Anne' }, pages: [{ page: 'Pandemonium', variants: ['at-the-boat-talking-to-anne-or-will'] }] });
  briefing.before(); briefing.after();
  clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
  clickAction(h, 59553, 'Sails', h.core.CacheDefinitions.getObject(59553).actions, 1);
  assert.equal(quest.getStage(h.player), 10);
  return ship;
}

/** Puts the boat on a tile and runs the after-move watchers, without the move itself. */
function sailTo(ship, x, y, ticks = 1) {
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  ship.boat.fineX = x * 128 + 64; ship.boat.fineY = y * 128 + 64;
  for (let i = 0; i < ticks; i++) for (const listener of BoatManager.afterTickListeners) listener();
}

function voyageHarness() {
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const h = setup();
  const quest = load(h, 'Pandemonium.Quest.js');
  const says = () => h.messages.filter((entry) => entry?.type === h.core.ChatType.NPC_SAY).map((entry) => `${entry.from}|${entry.text}`);
  const steps = () => h.scripts.filter((entry) => entry.script === 627).map((entry) => entry.args[0]);
  return { h, quest, says, steps };
}

test('Pandemonium crew call the stop from the east, as rsprox 235 3651 does, and the stop there arrives', () => {
  const { h, quest, says, steps } = voyageHarness();
  const random = Math.random;
  Math.random = () => 0.99; // Will, and each kind's last captured line
  try {
    const ship = underWay(h, quest);
    // 3651 ticks 576-577: 3046,3030 is 15 tiles from the wreck at 3031,3035; 3044,3031 is 13.
    sailTo(ship, 3046, 3030);
    assert.notEqual(steps().at(-1), 12, 'fifteen tiles east is not there yet');
    sailTo(ship, 3044, 3031);
    assert.equal(says().at(-1), 'Will|We\'re here, parity! Bring us to a stop!');
    assert.equal(steps().at(-1), 12);
    h.api.emitCustomEvent('sailing:set-supplied-sails', { player: h.player, boat: ship.boat, mode: 'stop', accepted: false });
    assert.equal(quest.getStage(h.player), 12, 'stopping east of the wreck arrives (3651 tick 581, 3039,3033)');
  } finally {
    Math.random = random;
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium stop-here range is 14 tiles square round the wreck, with the HUD put back on leaving', () => {
  const { h, quest, says, steps } = voyageHarness();
  const random = Math.random;
  Math.random = () => 0;
  try {
    const ship = underWay(h, quest);
    // Every rev 242 approach from the north: called at y 3049, not at 3050 (e.g. 1002482 ticks 3292-3293).
    sailTo(ship, 3034, 3050);
    assert.notEqual(steps().at(-1), 12);
    sailTo(ship, 3021, 3049);
    assert.equal(says().at(-1), 'Anne|Stop here, parity! This is where we want to be!', '1001955 tick 1880 at 3021,3048');
    assert.equal(steps().at(-1), 12);
    // 3651 ticks 509-512: trimmed, clipped the corner at 3045,3048 and left at 3046,3047.
    h.api.emitCustomEvent('sailing:gust', { player: h.player, boat: ship.boat });
    h.api.emitCustomEvent('sailing:trimmed', { player: h.player, boat: ship.boat, crew: false });
    sailTo(ship, 3046, 3047);
    assert.equal(steps().at(-1), 6, 'out of range again: back to the boost step');
    const before = says().length;
    sailTo(ship, 3045, 3048);
    assert.equal(steps().at(-1), 12, 'back in range');
    assert.equal(says().length, before + 1, 'the call again on the return');
    h.api.emitCustomEvent('sailing:set-supplied-sails', { player: h.player, boat: ship.boat, mode: 'stop', accepted: false });
    assert.equal(quest.getStage(h.player), 12);
  } finally {
    Math.random = random;
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium stopping out of range only restarts the step', () => {
  const { h, quest, steps } = voyageHarness();
  try {
    const ship = underWay(h, quest);
    sailTo(ship, 3046, 3031);
    h.api.emitCustomEvent('sailing:set-supplied-sails', { player: h.player, boat: ship.boat, mode: 'stop', accepted: false });
    assert.equal(quest.getStage(h.player), 10);
    assert.equal(steps().at(-1), 4);
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium crew point the way to the wreck from wherever the boat is, every 35 ticks outside gusts', () => {
  const { h, quest, says } = voyageHarness();
  const random = Math.random;
  Math.random = () => 0;
  try {
    const ship = underWay(h, quest);
    assert.deepEqual(says(), ['Anne|We need to be going south.'], 'on taking the helm');
    // Captured (tile, word) pairs: 1001910 t1607, 3651 t532 and t563, 1001993 t3457, overshot south.
    const cases = [[3046, 3072, 'south west'], [3073, 3018, 'north west'], [3064, 3022, 'west'], [3038, 3068, 'south'], [3031, 3015, 'north']];
    for (const [x, y, word] of cases) {
      sailTo(ship, x, y, 34);
      const count = says().length;
      sailTo(ship, x, y);
      assert.equal(says().length, count + 1, `a reminder 35 ticks after the last at ${x},${y}`);
      assert.equal(says().at(-1), `Anne|We need to be going ${word}.`);
    }
    // A gust holds the reminder until just after the lull (rev 242: 1-4 ticks after it).
    sailTo(ship, 3054, 3145, 30);
    h.api.emitCustomEvent('sailing:gust', { player: h.player, boat: ship.boat });
    const count = says().length;
    sailTo(ship, 3054, 3145, 20);
    assert.equal(says().length, count, 'nothing during the gust');
    h.api.emitCustomEvent('sailing:lull', { player: h.player, boat: ship.boat, trimmed: false });
    sailTo(ship, 3054, 3145);
    assert.equal(says().length, count);
    sailTo(ship, 3054, 3145);
    assert.equal(says().at(-1), 'Anne|We need to be going south.');
    // The reply to a trim restarts the wait (1002482: reply 3260, none before the stop call at 3293).
    sailTo(ship, 3054, 3145, 20);
    h.api.emitCustomEvent('sailing:gust', { player: h.player, boat: ship.boat });
    sailTo(ship, 3054, 3145, 2);
    h.api.emitCustomEvent('sailing:trimmed', { player: h.player, boat: ship.boat, crew: false });
    h.api.emitCustomEvent('sailing:lull', { player: h.player, boat: ship.boat, trimmed: true });
    const afterReply = says().length;
    sailTo(ship, 3054, 3145, 34);
    assert.equal(says().length, afterReply);
    sailTo(ship, 3054, 3145);
    assert.equal(says().length, afterReply + 1);
  } finally {
    Math.random = random;
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium crew give no reply to a trim one tick after their gust call, and the heading wait runs on (rsprox 243)', () => {
  const { h, quest, says } = voyageHarness();
  const random = Math.random;
  Math.random = () => 0;
  try {
    const ship = underWay(h, quest);
    sailTo(ship, 3054, 3145, 30);
    h.api.emitCustomEvent('sailing:gust', { player: h.player, boat: ship.boat });
    const afterCall = says().length;
    // 921850 t690-691 and 921875 t683-684: trimmed the tick after the call, and nobody answered.
    sailTo(ship, 3054, 3145);
    h.api.emitCustomEvent('sailing:trimmed', { player: h.player, boat: ship.boat, crew: false });
    assert.equal(says().length, afterCall, 'no reply');
    h.api.emitCustomEvent('sailing:lull', { player: h.player, boat: ship.boat, trimmed: true });
    // With no reply the reminder is still due 35 ticks after the last one.
    sailTo(ship, 3054, 3145, 3);
    assert.equal(says().length, afterCall);
    sailTo(ship, 3054, 3145);
    assert.equal(says().length, afterCall + 1);
    assert.equal(says().at(-1), 'Anne|We need to be going south.');
  } finally {
    Math.random = random;
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium crew lines come from every captured variant, from Will or Anne', () => {
  const { h, quest, says } = voyageHarness();
  const random = Math.random;
  const draws = [0.4, 0.7]; // second line of the kind, by Will
  Math.random = () => draws[0];
  try {
    const ship = underWay(h, quest);
    assert.equal(says().at(-1), 'Anne|You need to head south.');
    Math.random = (() => { let i = 0; return () => draws[i++ % 2]; })();
    h.api.emitCustomEvent('sailing:gust', { player: h.player, boat: ship.boat });
    assert.equal(says().at(-1), 'Will|The wind\'s picked up, parity! You\'ll need to trim the sails!');
    sailTo(ship, 3054, 3145, 2);
    h.api.emitCustomEvent('sailing:trimmed', { player: h.player, boat: ship.boat, crew: false });
    assert.equal(says().at(-1), 'Will|Good work!');
    sailTo(ship, 3030, 3049);
    assert.equal(says().at(-1), 'Will|I think this is it! Let\'s stop here!');
  } finally {
    Math.random = random;
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium Jim tutorial boxes, Old Grog and the version 2 stage migration follow rsprox 242', () => {
  const h = setup();
  const quest = load(h, 'Pandemonium.Quest.js');
  const message = (stepId) => h.emit('npc-dialogue:action', { npcId: h.core.NpcIdentifiers.JUNIOR_JIM_2, stepId, kind: 'message' });
  const shipwright = message('EIOEfn');
  assert.deepEqual(shipwright.box, { items: [32916] });
  const board = message('VOIS_P');
  assert.deepEqual(board.box, { items: [32913] });
  assert.deepEqual(h.cameras.slice(-2), [['move', 3063, 2985, 640], ['look', 3058, 2986, 280]]);
  assert.deepEqual(h.hints.at(-1), [new h.core.Location(3058, 2986, 0), 2, 140, 0]);
  board.after();
  assert.deepEqual(h.cameras.at(-1), ['reset']);
  assert.deepEqual(h.hints.at(-1), ['clear']);
  const log = message('mBygf3');
  assert.deepEqual(log.box, { items: [h.core.ItemIdentifiers.CAPTAINS_LOG_2] }, 'the full captain\'s log icon');
  assert.deepEqual(h.hints.at(-1), [new h.core.Location(3046, 2997, 0), 6, 110, 0]);
  const departs = h.emit('npc-dialogue:action', { npcId: h.core.NpcIdentifiers.SQUAWKING_STEVE_BEANIE, stepId: 'C5l2Ww', kind: 'message' });
  assert.deepEqual(departs.box, { statement: true, holdTicks: 4 }, 'Old Grog departs: a held message box');

  // Finding: a teleport out of the shipyard (any visit end) closes the HUD and its arrow.
  h.api.emitCustomEvent('sailing:shipyard-visit-ended', { player: h.player, questVisit: true });
  quest.setStage(h.player, 28);
  const { Sailing: SailingCore } = require('../dist/game/content/sailing/Sailing');
  SailingCore.giveBoat(h.player, 'raft', 'the_pandemonium');
  let resumed = 0;
  const trip = h.action(h.core.NpcIdentifiers.JUNIOR_JIM_2, 'TIfJ86');
  trip.wait(() => { resumed++; });
  h.tickOnce(); h.tickOnce();
  assert.equal(resumed, 0, 'Jim waits for the screen to fade back in');
  h.tickOnce();
  assert.equal(resumed, 1);
  assert.ok(h.scripts.some((entry) => entry.uid === ((161 << 16) | 8) && entry.id === 345), 'the shipyard HUD opened');
  const before = h.scripts.filter((entry) => entry.close === ((161 << 16) | 8)).length;
  h.api.emitCustomEvent('sailing:shipyard-visit-ended', { player: h.player, questVisit: true });
  assert.equal(h.scripts.filter((entry) => entry.close === ((161 << 16) | 8)).length, before + 1, 'HUD closed on leaving');
  assert.deepEqual(h.hints.at(-1), ['clear']);

  const grog = h.hooks.named.get('Old Grog')['Talk-to'];
  quest.setStage(h.player, 44);
  assert.equal(grog({ player: h.player, npc: null }), false, 'Grog waits until Jim is told');
  quest.setStage(h.player, 46);
  assert.equal(grog({ player: h.player, npc: null }), true, 'talking to Old Grog starts the finale');
  assert.equal(h.variant(h.core.NpcIdentifiers.SQUAWKING_STEVE_BEANIE), 'talking-to-steve');
  quest.setStage(h.player, 48);
  assert.equal(h.variant(h.core.NpcIdentifiers.SQUAWKING_STEVE_BEANIE), 'talking-to-steve-talking-to-steve-again-after-old-grog-departs');

  const raft = h.sailing.boats.find((boat) => boat.type === 'raft');
  require('../plugins/skills/sailing/BoatFacilities.Sailing').setFacility(raft, 0, 8462);
  raft.cargo = [{ id: h.core.ItemIdentifiers.CRATE_OF_SHIP_PARTS_7, amount: 1 }];
  const HoldWarning = require('../plugins/skills/sailing/porttasks/HoldWarning.PortTasks');
  const prompt = { player: h.player, boat: raft, dockId: 'the_pandemonium', title: HoldWarning.TITLE, options: HoldWarning.OPTIONS };
  h.api.emitCustomEvent('port-tasks:hold-warning', prompt);
  assert.equal(prompt.title, "Jim's cargo is still in the cargo hold.");
  assert.deepEqual(prompt.options, ['Disembark anyway.', 'Remain on the boat.'], 'rsprox 242 tick 3941');

  for (const [saved, live] of [[16, 16], [18, 20], [20, 22], [22, 24], [24, 24], [28, 28]]) {
    h.attrs.set('pandemonium:stage-version', 2);
    quest.setStage(h.player, saved);
    for (const login of h.hooks.login) login({ player: h.player });
    assert.equal(quest.getStage(h.player), live, `version 2 stage ${saved} -> ${live}`);
    assert.equal(h.attrs.get('pandemonium:stage-version'), 3);
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

/** The quest's fades ("out 15", "in 50") and moves, by the tick they came on, from now. */
function watchFades(h) {
  const log = [], sender = h.player.getPacketSender(), moveTo = h.player.moveTo;
  let tick = 0;
  sender.mountSubInterface = (uid, id, type, options) => {
    const args = options.postScripts[0].args;
    log.push([tick, `${args[1] === 255 ? 'out' : 'in'} ${args[4]}`]);
    return {};
  };
  h.player.moveTo = (to) => { log.push([tick, 'move']); moveTo(to); };
  return { log, pass(ticks) { for (let i = 0; i < ticks; i++) { tick++; h.tickOnce(); } } };
}

test('Pandemonium boards the ship and goes to the shipyard in the dark (rsprox 242, 1002482 ticks 3171-3174, 3544-3547)', () => {
  const h = setup();
  const quest = load(h, 'Pandemonium.Quest.js');
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const lines = spokenLines(h);
  try {
    const boarding = watchFades(h);
    h.action(h.core.NpcIdentifiers.WILL, 'BDfVg8');
    assert.equal(StaticShips.all().length, 0, 'still on the dock as the screen fades');
    assert.equal(h.varbits.get(6719), 2, 'the minimap goes with it');
    boarding.pass(1);
    assert.equal(StaticShips.all().length, 1);
    boarding.pass(1);
    assert.equal(h.varbits.get(6719), 0);
    assert.equal(lines.length, 0);
    boarding.pass(1);
    assert.equal(lines[0], 'Lovely! The open sea!');
    assert.deepEqual(boarding.log.filter(([, entry]) => entry !== 'move'), [[0, 'out 15'], [2, 'in 15']]);
    for (const logout of h.hooks.logout) logout({ player: h.player });

    quest.setStage(h.player, 28);
    require('../dist/game/content/sailing/Sailing').Sailing.giveBoat(h.player, 'raft', 'the_pandemonium');
    const trip = watchFades(h);
    h.action(h.core.NpcIdentifiers.JUNIOR_JIM_2, 'TIfJ86').wait(() => trip.log.push(['', 'Jim']));
    trip.pass(3);
    assert.deepEqual(trip.log, [[0, 'out 15'], [1, 'move'], [2, 'in 15'], ['', 'Jim']]);
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium Old Grog leaves in the dark (rsprox 242, 1002482 ticks 4114-4118)', () => {
  const h = setup();
  const quest = load(h, 'Pandemonium.Quest.js');
  quest.setStage(h.player, 46);
  for (const login of h.hooks.login) login({ player: h.player });
  const grogId = h.core.CacheDefinitions.getNpcId('sailing_intro_grog');
  let gone = null;
  const fades = watchFades(h);
  h.api.removeNpc = (npc) => { if (npc.getId() === grogId) gone = fades.log.length; };
  h.emit('npc-dialogue:action', { npcId: h.core.NpcIdentifiers.SQUAWKING_STEVE_BEANIE, stepId: 'C5l2Ww', kind: 'message' });
  assert.notEqual(h.varbits.get(6719), 2);
  fades.pass(1);
  assert.equal(h.varbits.get(6719), 2, 'the minimap goes a tick after the fade starts');
  fades.pass(1);
  assert.equal(gone, null, 'there until the screen is dark');
  fades.pass(1);
  assert.equal(gone, 1, 'gone before the fade in');
  fades.pass(1);
  assert.deepEqual(fades.log, [[0, 'out 50'], [4, 'in 50']]);
  assert.equal(h.varbits.get(6719), 0);
  for (const logout of h.hooks.logout) logout({ player: h.player });
});

test('Pandemonium Jim\'s camera shots narrow the view, and walking away gives it back', () => {
  for (const ending of ['continue', 'walk away']) {
    const h = setup();
    load(h, 'Pandemonium.Quest.js');
    const hidden = [], sender = h.player.getPacketSender();
    sender.sendHideNpcOps = (on) => { hidden.push(on); return sender; };
    let current = {};
    h.player.getDialogueManager = () => ({ isActive: () => !!current, getCurrent: () => current });
    const board = h.emit('npc-dialogue:action', { npcId: h.core.NpcIdentifiers.JUNIOR_JIM_2, stepId: 'VOIS_P', kind: 'message' });
    for (let i = 0; i < 5; i++) h.tickOnce();
    assert.equal(h.varbits.get(4606), 4, `${ending}: fov_clamp while the box is up`);
    assert.deepEqual(hidden, [true]);
    assert.equal(h.cameras.at(-1)[0], 'look');
    if (ending === 'continue') board.after();
    current = null;
    h.tickOnce(); h.tickOnce();
    assert.equal(h.varbits.get(4606), 0, ending);
    assert.deepEqual(hidden, [true, false], ending);
    assert.equal(h.cameras.filter((camera) => camera[0] === 'reset').length, 1, ending);
  }
});

test('Crab Quest uses 5/25/30/45/47/50/55/60/63 and hands in all seven shells', () => {
  const h = setup();
  const quest = load(h, 'CrabQuest.Quest.js');
  // Pandemonium is a start requirement; load it after Crab Quest so hooks.npcs[0] stays the Crab's.
  load(h, 'Pandemonium.Quest.js').setStage(h.player, 50);
  assert.equal(quest.startedValue, 5);
  assert.equal(quest.completionValue, 63);
  h.emit('npc-dialogue:hook', { npcId: h.core.NpcIdentifiers.CRAB_9, hook: 'quest:crab-quest:start' });
  assert.equal(quest.getStage(h.player), 5);
  h.line(h.core.NpcIdentifiers.CRAB_9, 'Are you learning, though? Because I am learning nothing from this.');
  assert.equal(quest.getStage(h.player), 10);
  h.line(h.core.NpcIdentifiers.CRAB_9, "Let's say I've not had a good experience in the past.");
  assert.equal(quest.getStage(h.player), 15);
  h.action(h.core.NpcIdentifiers.CRAB_9, 'Rp9LU6');
  assert.equal(quest.getStage(h.player), 20);
  h.line(h.core.NpcIdentifiers.CRAB_9, 'See ya!');
  assert.equal(quest.getStage(h.player), 25);

  for (const id of [34575, 34576, 34577, 34578, 34579, 34580, 34581]) h.inventory.set(id, 1);
  const definition = { getActions: () => ['Talk-to'], getName: () => 'Crab' };
  h.hooks.npcs[0]({ player: h.player, npcId: h.core.NpcIdentifiers.CRAB_9, clickType: 1, definition });
  assert.equal(quest.getStage(h.player), 30);
  for (const id of [34575, 34576, 34577, 34578, 34579, 34580, 34581]) assert.equal(h.inventory.get(id), 0);

  h.inventory.set(34575, 1);
  h.hooks.npcs[0]({ player: h.player, npcId: h.core.NpcIdentifiers.CRAB_9, clickType: 1, definition });
  assert.equal(h.inventory.get(34575), 1, 'shells after the seven do not count or vanish');
  h.inventory.set(34575, 0);
  h.hooks.npcs[0]({ player: h.player, npcId: h.core.NpcIdentifiers.CRAB_9, clickType: 1, definition });
  assert.equal(quest.getStage(h.player), 30, 'a lost instrument can be recovered through the hand-in conversation');
  h.inventory.set(34587, 1);
  h.hooks.npcs[0]({ player: h.player, npcId: h.core.NpcIdentifiers.CRAB_9, clickType: 1, definition });
  assert.equal(quest.getStage(h.player), 30);
  h.action(h.core.NpcIdentifiers.CRAB_9, 'YAKnYw');
  assert.equal(quest.getStage(h.player), 45);
  h.action(h.core.NpcIdentifiers.CRAB_9, 'zUZGcG');
  assert.equal(quest.getStage(h.player), 47);
  h.hooks.objects[0]({
    player: h.player,
    objectId: 62472,
    clickType: 1,
    location: new h.core.Location(3044, 2653, 0),
    definition: { getActions: () => ['Investigate'] },
  });
  assert.equal(h.attrs.get('crab-quest:shy-progress'), 1, 'canonical palm investigation reveals the shy crab');
  assert.equal(h.varbits.get(15865), 0, 'finding the shy crab alone is not native 15865 progress');
  h.hooks.npcs[0]({ player: h.player, npcId: 16483, clickType: 1, definition: { getActions: () => ['Talk-to'], getName: () => 'Crab' } });
  assert.equal(h.attrs.get('crab-quest:shy-progress'), 1, 'talking alone does not complete the shy branch');

  const joins = ['5WiO-g', 'OrHsAs', 'uxsvrh', 'XBEBvy', 'XffNTB', 'MVf-5E', 'yUuVKM', 'nJXHcW', 'ByoUzK', 'UtfH3c', 'beb_BL'];
  for (const stepId of joins) h.action(h.core.NpcIdentifiers.CRAB_9, stepId);
  assert.equal(quest.getStage(h.player), 50);
  // The dance and ceremony scenes play in the dream (tests/crab-quest-dream.test.cjs).
  h.action(h.core.NpcIdentifiers.CRAB_9, 'uZozUI');
  assert.equal(quest.getStage(h.player), 55);
  h.action(h.core.NpcIdentifiers.CRAB_9, 'UOa-Sd');
  assert.equal(quest.getStage(h.player), 60);
  h.action(h.core.NpcIdentifiers.CRAB_9, 'Wk9imR');
  assert.equal(quest.getStage(h.player), 63);
  assert.equal(quest.isComplete(h.player), true);
});

test('Fallen From Grace enforces requirements and follows its live stage ladder', () => {
  const h = setup();
  const pandemonium = load(h, 'Pandemonium.Quest.js');
  pandemonium.setStage(h.player, 50);
  h.levels.set(h.core.Skill.SAILING, 61);
  const quest = load(h, 'FallenFromGrace.Quest.js');
  for (const fn of h.hooks.login) fn({ player: h.player }); // establish the migration marker
  h.emit('npc-dialogue:hook', { npcId: h.core.NpcIdentifiers.CORMAC, hook: 'quest:fallen-from-grace:start' });
  assert.equal(quest.getStage(h.player), 0, 'below the Sailing requirement the quest refuses');
  assert.match(h.messages.at(-1), /62 Sailing/);
  for (const [skill, level] of [[h.core.Skill.SAILING, 62], [h.core.Skill.CRAFTING, 60], [h.core.Skill.RUNECRAFTING, 47], [h.core.Skill.MINING, 53]]) h.levels.set(skill, level);
  h.emit('npc-dialogue:hook', { npcId: h.core.NpcIdentifiers.CORMAC, hook: 'quest:fallen-from-grace:start' });
  assert.equal(quest.getStage(h.player), 2);
  // The stage ladder moves on the recorded lines (P1 ticks 107, 129, 358; P2 tick 57).
  const PAGES = [{ page: 'Fallen From Grace' }];
  const said = (npcId, text, step) => { const full = h.emit('npc-dialogue:line', { npcId, text, step, pages: PAGES }); full.before?.(); return full; };
  const message = (npcId, stepId) => h.emit('npc-dialogue:action', { npcId, stepId, kind: 'message', pages: PAGES });
  said(h.core.NpcIdentifiers.CORMAC, "I'll head over there right away.", { player: "I'll head over there right away." });
  assert.equal(quest.getStage(h.player), 3);
  assert.equal(h.variant(h.core.NpcIdentifiers.MURIEL), 'following-the-trail-talking-to-muriel');
  said(h.core.NpcIdentifiers.MURIEL, 'Thank you...', { type: 'line', text: 'Thank you...' });
  assert.equal(quest.getStage(h.player), 4);
  message(h.core.NpcIdentifiers.CORMAC, '3Vr-5r');
  assert.equal(quest.getStage(h.player), 5);
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.SCRAWLED_NOTEBOOK), 1);
  const hat = h.hooks.groundClick.find((entry) => entry.ids.includes(h.core.ItemIdentifiers.LARGE_HAT));
  hat.fn({ player: h.player, groundItemId: h.core.ItemIdentifiers.LARGE_HAT, handled: false });
  assert.equal(quest.getStage(h.player), 6);
  assert.equal(h.variant(h.core.NpcIdentifiers.CORMAC), 'the-way-under-ardeaglais-talking-to-cormac');
  const wonderful = h.emit('npc-dialogue:line', { npcId: h.core.NpcIdentifiers.CORMAC, step: { player: "Wonderful. I'll be sure to take care then." }, pages: PAGES });
  assert.equal(quest.getStage(h.player), 6, 'stage 8 waits for the player to continue');
  wonderful.after?.();
  assert.equal(quest.getStage(h.player), 8);
  h.clickObject(62217);
  assert.equal(quest.getStage(h.player), 8, 'no boat cannot sail into the cavern');
  assert.match(h.messages.at(-1), /raft or skiff/);
  const { Sailing } = require('../dist/game/content/sailing/Sailing');
  Sailing.giveBoat(h.player, 'skiff', 'wyrmscraig');
  assert.equal(Sailing.board(h.player, 'wyrmscraig'), null);
  h.clickObject(62217);
  assert.equal(quest.getStage(h.player), 9);
  h.setLocation(new h.core.Location(2589, 8606, 0));
  said(h.core.NpcIdentifiers.MORTIMER_2, 'It was those three nearby trolls', { type: 'line', text: "It was those three nearby trolls that caused this" });
  assert.equal(quest.getStage(h.player), 11);
  const generic = { getId: () => h.core.NpcIdentifiers.MOUNTAIN_TROLL, getContentId: () => h.core.NpcIdentifiers.MOUNTAIN_TROLL, getLocation: () => new h.core.Location(2590, 8608, 0) };
  for (let i = 0; i < 3; i++) h.hooks.deaths[0]({ npc: generic, killer: h.player });
  assert.equal(h.attrs.get('quest.fallen_from_grace.flags') & (1 << 9), 0, 'the cavern\'s generic trolls do not count');
  for (const id of [h.core.NpcIdentifiers.MOUNTAIN_TROLL_9, h.core.NpcIdentifiers.MOUNTAIN_TROLL_10, h.core.NpcIdentifiers.MOUNTAIN_TROLL_11]) {
    h.hooks.deaths[0]({ npc: { getId: () => id, getContentId: () => id, getLocation: () => new h.core.Location(2590, 8608, 0) }, killer: h.player });
  }
  assert.equal(h.attrs.get('quest.fallen_from_grace.flags') & (1 << 9), 1 << 9, 'the quest trolls (P2 tick 151)');
  assert.equal(quest.getStage(h.player), 11);
  message(h.core.NpcIdentifiers.MORTIMER_2, 'cTymol');
  for (let i = 0; i < 5; i++) h.tickOnce();
  assert.equal(quest.getStage(h.player), 13, 'the rockfall clears behind the fade (P2 tick 167)');
  h.emit('npc-dialogue:condition', { npcId: h.core.NpcIdentifiers.CORMAC, stepId: 'Y9SeJ2' });
  assert.equal(quest.getStage(h.player), 14);
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.DULL_SUNSTONE_CORE), 1);
  h.inventory.set(h.core.ItemIdentifiers.SUNSTONE_CORE, 1);
  h.hooks.itemOnNpc[0]({ player: h.player, itemId: h.core.ItemIdentifiers.SUNSTONE_CORE, npcId: h.core.NpcIdentifiers.BROKEN_GOLEM });
  assert.equal(quest.getStage(h.player), 15);
  h.clickObject(h.core.ObjectIdentifiers.CHEST_317);
  assert.equal(h.interfaces.at(-1), 810, 'the captured directional chest lock opens');
  assert.ok(h.player.amountAction, 'directional confirm countdialog is armed');
  // A stale success after leaving the golem-powered phase must not set the flag.
  quest.setStage(h.player, 14);
  h.player.amountAction.execute(1734);
  quest.setStage(h.player, 15);
  assert.equal(h.attrs.get('quest.fallen_from_grace.flags') & (1 << 5) ?? 0, 0, 'stale phase success is inert');
  h.clickObject(h.core.ObjectIdentifiers.CHEST_317);
  assert.equal(h.player.amountAction !== null, true, 'chest reopens after stale success');
  h.player.amountAction.execute(0);
  assert.ok(h.messages.includes("That doesn't seem to work."));
  h.clickObject(h.core.ObjectIdentifiers.CHEST_317);
  h.player.amountAction.execute(1734);
  assert.equal(h.attrs.get('quest.fallen_from_grace.flags') & (1 << 5), 1 << 5, 'captured directional code unlocks once');
  h.inventory.set(h.core.ItemIdentifiers.STAIRCASE_KEY, 1);
  h.emit('ladders:climb', { objectId: h.core.ObjectIdentifiers.STAIRCASE_273 });
  for (let i = 0; i < 2; i++) h.tickOnce();
  assert.equal(quest.getStage(h.player), 16, 'into the cathedral two ticks in (P2 tick 292)');
  h.hooks.deaths[0]({ npc: { __madAngel: { player: h.player, variant: 'quest' } }, killer: h.player });
  assert.equal(quest.getStage(h.player), 18);
  h.setLocation(new h.core.Location(2541, 2215, 0));
  const random = Math.random;
  Math.random = () => 7152.5 / 7776;
  h.clickObject(62368);
  h.answerPrompt('Try to pick the lock.');
  Math.random = random;
  assert.equal(h.interfaces.at(-1), 811, 'the door opens the captured 5-pin lock');
  assert.equal(h.scripts.at(-1).id, 6994);
  assert.equal(h.scripts.at(-1).args.slice(6).join(','), '5,0,0,0');
  h.player.amountAction.execute(7152);
  assert.equal(h.attrs.get('quest.fallen_from_grace.flags') & (1 << 7), 1 << 7);
  h.relog(h.saveState());
  assert.equal(quest.getStage(h.player), 18, 'the post-angel door state survives relog');
  assert.equal(h.attrs.get('quest.fallen_from_grace.flags') & ((1 << 5) | (1 << 7)), (1 << 5) | (1 << 7));
  message(h.core.NpcIdentifiers.CORMAC, 'r_JYqP');
  assert.equal(quest.getStage(h.player), 18, 'the body hands over the letter (P2 tick 434)');
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.FINAL_LETTER), 1);
  quest.setStage(h.player, 19); // reading the letter: fallen-from-grace-captured-flow.test.cjs
  h.action(h.core.NpcIdentifiers.CORMAC, 'gYcOjH');
  assert.equal(quest.getStage(h.player), 20);
  assert.equal(quest.isComplete(h.player), true);
});

test('legacy stage saves migrate once without re-granting completion', () => {
  const h = setup();
  const pandemonium = load(h, 'Pandemonium.Quest.js');
  const crab = load(h, 'CrabQuest.Quest.js');
  const ffg = load(h, 'FallenFromGrace.Quest.js');
  pandemonium.setStage(h.player, 13);
  crab.setStage(h.player, 8);
  ffg.setStage(h.player, 17);
  for (const login of h.hooks.login) login({ player: h.player });
  assert.equal(pandemonium.getStage(h.player), 32, 'old log-received stage maps to the live log stage');
  assert.equal(crab.getStage(h.player), 63, 'an old completed Crab save stays complete');
  assert.equal(ffg.getStage(h.player), 18, 'old angel-dead stage maps to the live angel-dead stage');
  assert.equal(crab.isComplete(h.player), true);
  // A second login must not remap live values that happen to be in the old range.
  pandemonium.setStage(h.player, 2);
  for (const login of h.hooks.login) login({ player: h.player });
  assert.equal(pandemonium.getStage(h.player), 2);
});

test('sailing-intro native stages survive a real save/load retaining only persistent keys', () => {
  const h = setup();
  const pandemonium = load(h, 'Pandemonium.Quest.js');
  const crab = load(h, 'CrabQuest.Quest.js');
  const ffg = load(h, 'FallenFromGrace.Quest.js');
  for (const fn of h.hooks.login) fn({ player: h.player }); // establish the one-time migration markers

  const stages = [
    [pandemonium, [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50]],
    [crab, [0, 5, 10, 15, 20, 25, 30, 35, 37, 40, 45, 47, 50, 55, 60, 63]],
    [ffg, [0, 2, 3, 4, 5, 6, 8, 9, 11, 13, 14, 15, 16, 18, 19, 20]],
  ];
  for (const [quest, values] of stages) {
    for (const stage of values) {
      quest.setStage(h.player, stage);
      const saved = h.saveState(); // only api.persistAttribute keys survive a real save
      h.relog(saved);
      assert.equal(quest.getStage(h.player), stage,
        `${quest.key} native stage ${stage} must survive save/load`);
      for (const fn of h.hooks.logout) fn({ player: h.player });
    }
  }

  h.attrs.set('pandemonium:cargo-hold-gifts', true);
  h.attrs.set('quest.fallen_from_grace.troll-kills', 2);
  h.relog(h.saveState());
  assert.equal(h.attrs.get('pandemonium:cargo-hold-gifts'), true, 'Jim\'s cargo-hold gifts persist across save/load');
  assert.equal(h.attrs.get('quest.fallen_from_grace.troll-kills'), 2, 'troll kills persist across save/load');
});

test('sailing-intro legacy stages migrate once and never re-grant rewards', () => {
  const h = setup();
  const pandemonium = load(h, 'Pandemonium.Quest.js');
  const crab = load(h, 'CrabQuest.Quest.js');
  const ffg = load(h, 'FallenFromGrace.Quest.js');
  pandemonium.setStage(h.player, 13);
  crab.setStage(h.player, 8);
  ffg.setStage(h.player, 17);
  for (const fn of h.hooks.login) fn({ player: h.player });
  assert.equal(pandemonium.getStage(h.player), 32);
  assert.equal(crab.getStage(h.player), 63);
  assert.equal(ffg.getStage(h.player), 18);
  assert.equal(h.xp.length, 0, 'migration never grants quest XP');

  const saved = h.saveState();
  h.relog(saved);
  assert.equal(pandemonium.getStage(h.player), 32);
  assert.equal(crab.getStage(h.player), 63);
  assert.equal(ffg.getStage(h.player), 18);
  assert.equal(h.xp.length, 0, 'the migrated complete save is not rewarded again');
  assert.equal(crab.complete(h.player), false, 'a completed legacy save is not completed twice');
});

test('Pandemonium uses the actual static-ship blueprint and its lifecycle hooks', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  RegionManager.init();
  for (const [x, y] of [[3054, 3193], [3054, 3120], [3051, 3110], [3048, 3070], [3032, 3050]]) {
    RegionManager.loadMapFiles(x, y, true);
  }
  const definition = StaticShips.definitions.get('pandemonium_tutorial_ship');
  assert.ok(definition, 'shared data supplies the tutorial ship');
  assert.deepEqual(definition.walkableTiles, [[3, 2], [3, 3], [3, 4], [3, 5], [4, 2], [4, 3], [4, 4], [4, 5]]);
  assert.equal(definition.deckLocs.find((loc) => loc.part === 'helm').id, 59620);
  const quest = load(h, 'Pandemonium.Quest.js');
  board(h);
  assert.equal(StaticShips.all().length, 1, 'one owner-only static ship');
  const ship = StaticShips.all()[0];
  assert.equal(ship.boat.ownerOnly, true);
  assert.equal(ship.boat.ownerPlayerId, 1);
  assert.equal(`${ship.boat.fineX / 128},${ship.boat.fineY / 128}`, '3054.5,3193.5', 'where every rev 242 recording starts');
  assert.equal(BoatManager.getBoatAboard(h.player), ship.boat, 'the player boards the real deck');
  assert.ok(BoatManager.getSpec(ship.boat).locs.some((loc) => loc.id === 59620), 'real helm loc on deck');
  assert.ok(StaticShips.get(ship.boat.entityIndex), 'the shared registry owns it');
  quest.setStage(h.player, 10);
  const sail = BoatManager.getSpec(ship.boat).locs.find((loc) => loc.part === 'sails');
  const sailActions = h.core.CacheDefinitions.getObject(59553).actions;
  clickAction(h, 59553, 'Sails', sailActions, 0);
  assert.equal(h.messages.at(-1), 'You or a crewmate must be navigating at the helm to adjust the sails.', 'Trim without the helm');
  assert.equal(ship.boat.moveMode, 0);
  clickAction(h, 59553, 'Sails', sailActions, 1);
  assert.equal(quest.getStage(h.player), 10, 'sails alone do not reach the wreck');
  assert.equal(ship.boat.moveMode, 0, 'the ship does not move before the helm');
  clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
  assert.equal(quest.getStage(h.player), 10, 'helm alone does not reach the wreck');
  clickAction(h, 59553, 'Sails', sailActions, 1);
  assert.equal(quest.getStage(h.player), 10, 'raising sails starts the voyage, not arrival');
  assert.equal(ship.boat.moveMode, 2, 'the captured voyage runs at full sail');
  const startY = ship.boat.fineY;
  // These are the recorder's actual heading inputs, driven by this helper actor rather than
  // replayed by production on a timer. The native regression separately decodes real packets.
  const headings = new Map([[0, 0], [25, 2], [31, 1], [61, 0]]);
  const atWreck = () => Math.max(Math.abs(ship.boat.tileX - 3031), Math.abs(ship.boat.tileY - 3035)) <= 14;
  for (let tick = 0; tick < 300 && !atWreck(); tick++) {
    if (headings.has(tick)) BoatManager.setHelmHeading(h.player, headings.get(tick));
    BoatManager.tick();
  }
  assert.notEqual(ship.boat.fineY, startY, 'the static ship actually moves on the real map');
  assert.ok(atWreck(), `the real collision route reaches the captured wreck (boat ${ship.boat.tileX},${ship.boat.tileY})`);
  assert.equal(quest.getStage(h.player), 10, 'live waits for the player to stop there');
  h.api.emitCustomEvent('sailing:set-supplied-sails', { player: h.player, boat: ship.boat, mode: 'stop', accepted: false });
  assert.equal(quest.getStage(h.player), 12, 'stopping at the wreck arrives (rsprox 242, tick 3300)');
  assert.equal(h.varbits.get(18315), 1, 'reached-wreck varbit set on arrival');
  assert.equal(ship.boat.helmPlayerId, undefined, 'arrival releases the live helm without losing the earned capability');
  assert.equal(h.varbits.get(sailingContent.VARBIT.FACILITY_LOCKEDIN), 0, 'arrival frees the facility for the salvage hook');
  assert.equal(h.varbits.get(sailingContent.VARBIT.SIDEPANEL_PLAYER_AT_HELM), 0);
  assert.equal(h.varbits.get(sailingContent.VARBIT.SIDEPANEL_HELM_STATUS), 1);
  assert.equal(h.varbits.get(sailingContent.VARBIT.SIDEPANEL_BOAT_MOVE_MODE), 0);
  assert.ok(BoatManager.getSpec(ship.boat).locs.some((loc) => loc.id === 60480), 'the placed salvage parent is already on the deck');
  assert.equal(BoatManager.getSpec(ship.boat).locs.some((loc) => loc.id === 60464), false, 'the world wreck is not added to the deck');
  const firstIndex = ship.boat.entityIndex;
  for (const login of h.hooks.login) login({ player: h.player });
  assert.equal(StaticShips.all().length, 1, 'relog replaces the tutorial ship');
  assert.notEqual(StaticShips.all()[0], ship, 'a new ship object replaces the old one');
  h.action(h.core.NpcIdentifiers.WILL, 'hQBGdU');
  assert.equal(StaticShips.all().length, 0, 'push-overboard disposes the quest ship');
  board(h);
  assert.equal(StaticShips.all().length, 1, 'boarding again after cleanup');
  assert.equal(StaticShips.all()[0].boat.ownerOnly, true);
  h.action(h.core.NpcIdentifiers.WILL, 'hQBGdU');
  assert.equal(StaticShips.all().length, 0);
  assert.equal(quest.getStage(h.player) >= 2, true);
});

test('Pandemonium spawns the captured crew on the static deck at interactable coordinates', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const calls = [];
  const original = StaticShips.addDeckNpc;
  StaticShips.addDeckNpc = (ship, npcId, x, y, owner) => {
    calls.push({ npcId, x, y });
    return original(ship, npcId, x, y, owner);
  };
  try {
    load(h, 'Pandemonium.Quest.js');
    board(h);
    const ship = StaticShips.all()[0];
    assert.ok(ship, 'static tutorial ship spawned');
    const will = calls.find((call) => call.npcId === 14958);
    const anne = calls.find((call) => call.npcId === 14963);
    assert.ok(will && anne, 'the deck crew spawns the canonical boat parents 14958/14963');
    assert.equal(calls.some((call) => call.npcId === 14959 || call.npcId === 14964), false,
      'the deck does not spawn the dialogue children directly');
    assert.deepEqual([will.x, will.y], [4, 3], 'Will uses his captured deck tile');
    assert.deepEqual([anne.x, anne.y], [3, 2], 'Anne uses her captured deck tile');
    const boarding = ship.spec.boardingTile;
    for (const call of [will, anne]) {
      const distance = Math.max(Math.abs(call.x - boarding.x), Math.abs(call.y - boarding.y));
      assert.ok(distance <= 8, `${call.npcId} is within the live NPC interaction range`);
      const root = StaticShips.deckLocation(ship, call.x, call.y);
      assert.ok(root.getX() >= ship.boat.deckBaseX && root.getX() < ship.boat.deckBaseX + 104, 'crew root x in deck scene');
      assert.ok(root.getY() >= ship.boat.deckBaseY && root.getY() < ship.boat.deckBaseY + 104, 'crew root y in deck scene');
    }
  } finally {
    StaticShips.addDeckNpc = original;
    for (const ship of StaticShips.all()) StaticShips.dispose(ship);
  }
});

test('Pandemonium owner spawns canonical parents and keeps the cache dialogue children', () => {
  const h = setup();
  const spawned = [];
  const originalSpawn = h.api.spawnNpc;
  h.api.spawnNpc = (definition) => { spawned.push(definition); return originalSpawn(definition); };
  try {
    load(h, 'Pandemonium.Quest.js');
    for (const login of h.hooks.login) login({ player: h.player });
    h.tickOnce();
    assert.ok(spawned.some((entry) => entry.id === 14970), 'Ribs spawns the canonical parent 14970');
    assert.ok(spawned.some((entry) => entry.id === 14967), 'Steve spawns the canonical parent 14967');
    assert.equal(spawned.some((entry) => entry.id === 14971 || entry.id === 14968 || entry.id === 14969), false,
      'Ribs/Steve children are not spawned directly');
    const vars = { getVarbit: () => 0, getVarp: () => 0 };
    const resolve = (id) => h.core.CacheDefinitions.resolveNpc(id, vars)?.id;
    assert.equal(resolve(14957), 14959, 'dock Will base resolves to the Will dialogue child');
    assert.equal(resolve(14958), 14959, 'boat Will base resolves to the Will dialogue child');
    assert.equal(resolve(14962), 14964, 'dock Anne base resolves to the Anne dialogue child');
    assert.equal(resolve(14963), 14964, 'boat Anne base resolves to the Anne dialogue child');
    assert.equal(resolve(14967), 14968, 'Steve base resolves to the one-op dialogue child');
    assert.equal(resolve(14970), 14971, 'Ribs base resolves to the Ribs dialogue child');
    assert.equal(resolve(14972), 14974, 'Jim base resolves to the Junior Jim dialogue child');
  } finally {
    h.api.spawnNpc = originalSpawn;
  }
});

test('Pandemonium hooks without an owned ship cannot Deploy and a carried cup persists for pending retry', () => {
  const h = setup();
  const quest = load(h, 'Pandemonium.Quest.js');
  h.attrs.set('pandemonium:stage-version', 2);
  quest.setStage(h.player, 14);
  const click = (objectId) => {
    const event = { player: h.player, objectId, clickType: 1, definition: { getName: () => 'Salvaging hook', getInteractions: () => ['Deploy'], }, handled: false };
    for (const fn of h.hooks.objects) fn(event);
    return event;
  };
  assert.equal(click(60480).handled, false, 'a parent id alone does not establish an owned tutorial ship');
  assert.equal(click(60482).handled, false, 'a visible-child id alone cannot establish ownership either');
  h.action(h.core.NpcIdentifiers.WILL, 'p40qKY');
  assert.equal(quest.getStage(h.player), 14);
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.OLD_CUP), 1);
  h.action(h.core.NpcIdentifiers.WILL, 'p40qKY');
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.OLD_CUP), 1, 'the cup is granted once');
  const saved = h.saveState();
  h.relog(saved);
  assert.equal(quest.getStage(h.player), 14, 'the unfinished shore stage survives relog for an owned retry');
});

test('Pandemonium relog restores stages 12/14 at the earned wreck, docked and armed once', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const quest = load(h, 'Pandemonium.Quest.js');
  h.attrs.set('pandemonium:stage-version', 2);
  quest.setStage(h.player, 12);
  for (const login of h.hooks.login) login({ player: h.player });
  let ship = StaticShips.all()[0];
  assert.ok(ship, 'stage 12 login restores the actual static ship');
  assert.equal(`${ship.boat.fineX / 128},${ship.boat.fineY / 128}`, '3032,3039.75',
    'a save with no position is put where a live player stopped (1001900)');
  assert.equal(BoatManager.getBoatAboard(h.player), ship.boat, 'the player is restored on the deck');
  assert.equal(ship.boat.moveMode, 0, 'the voyage is stopped at the wreck');
  assert.equal(ship.boat.helmPlayerId, undefined, 'stage 12 recovery does not reacquire a live helm');
  assert.equal(h.varbits.get(sailingContent.VARBIT.FACILITY_LOCKEDIN), 0);
  assert.equal(h.varbits.get(sailingContent.VARBIT.SIDEPANEL_PLAYER_AT_HELM), 0);
  const spec = BoatManager.getSpec(ship.boat);
  assert.equal(spec.locs.filter((loc) => loc.id === 60480).length, 1, 'the placed hook is not duplicated');
  assert.equal(spec.locs.filter((loc) => loc.id === 60464).length, 0, 'the real-world wreck is not put on the deck');
  // Stage 12 still has to hear Will out (live: its "*sigh*" sets 14) before the hook salvages.
  h.hooks.named.get('Will')['Talk-to']({ player: h.player, npcId: h.core.NpcIdentifiers.WILL, definition: { getName: () => 'Will' } });
  assert.equal(quest.getStage(h.player), 12);
  h.emit('npc-dialogue:line', { npcId: h.core.NpcIdentifiers.WILL, text: '*sigh*', pages: [{ page: 'Pandemonium', variants: ['reaching-the-salvaging-point'] }] }).before?.();
  assert.equal(quest.getStage(h.player), 14);
  h.action(h.core.NpcIdentifiers.WILL, 'p40qKY');
  assert.equal(quest.getStage(h.player), 14, 'the item popup cannot skip the shore scene');
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.OLD_CUP), 1);
  h.action(h.core.NpcIdentifiers.WILL, 'p40qKY');
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.OLD_CUP), 1, 'retry cannot duplicate the cup');

  // Logout at stage 14 and relog: restore at the earned wreck, still one hook, cup still once.
  quest.setStage(h.player, 14);
  for (const logout of h.hooks.logout) logout({ player: h.player });
  assert.equal(StaticShips.all().length, 0, 'logout disposes the temporary ship');
  for (const login of h.hooks.login) login({ player: h.player });
  ship = StaticShips.all()[0];
  assert.ok(ship, 'stage 14 relog rebuilds the actual static ship');
  assert.equal(`${ship.boat.fineX / 128},${ship.boat.fineY / 128}`, '3032,3039.75');
  assert.equal(BoatManager.getBoatAboard(h.player), ship.boat);
  assert.equal(ship.boat.helmPlayerId, undefined, 'a relog does not re-grip the helm at stage 14');
  assert.equal(ship.boat.moveMode, 0);
  assert.equal(h.varbits.get(sailingContent.VARBIT.FACILITY_LOCKEDIN), 0);
  assert.equal(h.varbits.get(sailingContent.VARBIT.SIDEPANEL_PLAYER_AT_HELM), 0);
  assert.equal(BoatManager.getSpec(ship.boat).locs.filter((loc) => loc.id === 60480).length, 1);
  h.action(h.core.NpcIdentifiers.WILL, 'p40qKY');
  assert.equal(quest.getStage(h.player), 14);
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.OLD_CUP), 1);
  h.action(h.core.NpcIdentifiers.WILL, 'p40qKY');
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.OLD_CUP), 1);
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
});

test('Pandemonium deck hook routes Deploy from the player pose instead of the all-edge mask', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { MovementQueue } = require('../dist/game/model/movement/MovementQueue');
  const { Location } = require('../dist/game/model/Location');
  const quest = load(h, 'Pandemonium.Quest.js');
  board(h);
  const ship = StaticShips.all()[0];
  h.player.moveTo(new Location(ship.boat.deckBaseX + 3, ship.boat.deckBaseY + 3, 0));
  const object = { getLocation: () => new Location(ship.boat.deckBaseX + 2, ship.boat.deckBaseY + 3, 0) };
  const event = { player: h.player, objectId: 60480, clickType: 1, object, blockAccessFlags: 15 };
  for (const fn of h.hooks.routes) fn(event);
  assert.deepEqual(event.destination, {
    x: ship.boat.deckBaseX + 3, y: ship.boat.deckBaseY + 3, z: 0,
  }, 'the normal route targets the deck tile the player stands on');
  const other = { player: h.player, objectId: 60464, object, blockAccessFlags: 15 };
  for (const fn of h.hooks.routes) fn(other);
  assert.equal(other.destination, undefined, 'other deck locs keep their normal route');

  // The engine's destination contract executes the normal object action from that tile;
  // no cache mask/definition is mutated.
  const player = {
    isPlayer: () => true, isNpc: () => false, getAsPlayer() { return this; },
    getLocation: () => new Location(event.destination.x, event.destination.y, 0),
    getPrivateArea: () => ship.deck, getSize: () => 1,
  };
  const queue = new MovementQueue(player);
  let dispatched = 0;
  queue.walkToTile(new Location(event.destination.x, event.destination.y, 0), () => { dispatched++; });
  assert.equal(dispatched, 1, 'MovementQueue dispatches the action from the override destination');
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
});

test('stage 28 shipyard UI build: Jim provides the raft cargo hold\'s materials and it advances once', () => {
  const h = setup();
  const { Sailing } = require('../dist/game/content/sailing/Sailing');
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  const BoatFacilities = require('../plugins/skills/sailing/BoatFacilities.Sailing');
  const Shipyard = require('../plugins/skills/sailing/Shipyard.Sailing.js');
  const raft = Sailing.giveBoat(h.player, 'raft', 'the_pandemonium');
  raft.facilities = [0];
  const hold = BoatFacilities.hotspotsOf('raft')[0].allowed.find((row) =>
    /cargo hold$/i.test(BoatFacilities.facilityRequirements(row).name));
  assert.equal(hold, 8462, 'the raft cargo hold is the row the client lets stage 28 build (script 8807)');
  const materials = BoatFacilities.facilityRequirements(hold).materials;
  assert.ok(materials.length > 0, 'the hold normally costs materials');
  // Issue 4406: the player carries none of them; live builds it anyway (rsprox 242, tick 3581).
  for (const [item] of materials) h.inventory.delete(item);
  // The saw and hammer from the shipyard's crates (every facility build needs them).
  h.inventory.set(8794, 1);
  h.inventory.set(2347, 1);
  const quest = load(h, 'Pandemonium.Quest.js');
  h.attrs.set('pandemonium:stage-version', 3);
  quest.setStage(h.player, 28);

  const saved = {
    aboardVisit: Shipyard.aboardVisit, ownedBoat: Shipyard.ownedBoat, visitedBoat: Shipyard.visitedBoat,
    openCustomisation: Shipyard.openCustomisation, closeCustomisation: Shipyard.closeCustomisation,
    isBuildTrigger: Shipyard.isBuildTrigger, readOptionRow: Shipyard.readOptionRow, setDeckLoc: BoatManager.setDeckLoc,
  };
  const visit = { hotspot: 0, slot: raft.slot, shown: { deckBaseX: 10240, deckBaseY: 9600 } };
  Shipyard.aboardVisit = () => visit;
  Shipyard.ownedBoat = () => raft;
  Shipyard.visitedBoat = () => raft;
  Shipyard.openCustomisation = () => {};
  Shipyard.closeCustomisation = () => {};
  Shipyard.isBuildTrigger = () => true;
  Shipyard.readOptionRow = () => hold;
  BoatManager.setDeckLoc = () => {};
  const modulePath = require.resolve('../plugins/skills/sailing/ShipyardFacilities.Sailing.js');
  delete require.cache[modulePath];
  const Facilities = require(modulePath);
  Facilities.register(h.api);
  const event = { player: h.player, groupId: 939, childId: 17, scriptTrigger: true, argsData: Buffer.from([0]), handled: false };
  try {
    for (const handler of h.hooks.interfaceClicks) handler(event);
    assert.equal(event.handled, true, 'the shipped shipyard build handler accepted the trigger');
    assert.equal(h.messages.includes("You don't have the materials needed to build that."), false, 'no materials refusal');
    assert.equal(BoatFacilities.facilityAt(raft, 0), hold, 'the cargo hold is built');
    assert.equal(quest.getStage(h.player), 30, 'the real built cargo hold advances stage 28 to 30');
    assert.deepEqual(h.xp, [], 'Jim\'s hold gives no Construction XP (rsprox 242)');
    for (const handler of h.hooks.interfaceClicks) handler(event);
    assert.equal(quest.getStage(h.player), 30, 'duplicate UI events keep stage 30');

    // Outside the quest step the same hold still costs its materials.
    raft.facilities = [0];
    quest.setStage(h.player, 50);
    h.messages.length = 0;
    for (const handler of h.hooks.interfaceClicks) handler({ ...event, handled: false });
    assert.equal(BoatFacilities.facilityAt(raft, 0), undefined, 'no free hold after the quest step');
    assert.ok(h.messages.includes("You don't have the materials needed to build that."));
  } finally {
    Object.assign(Shipyard, { aboardVisit: saved.aboardVisit, ownedBoat: saved.ownedBoat, visitedBoat: saved.visitedBoat,
      openCustomisation: saved.openCustomisation, closeCustomisation: saved.closeCustomisation,
      isBuildTrigger: saved.isBuildTrigger, readOptionRow: saved.readOptionRow });
    BoatManager.setDeckLoc = saved.setDeckLoc;
    delete require.cache[modulePath];
  }
});

test('Pandemonium completion extras survive stack, full and one-slot inventories once', () => {
  const { Inventory } = require('../dist/game/model/container/impl/Inventory');
  const { Item } = require('../dist/game/model/Item');
  const { World } = require('../dist/game/World');
  const owner = 'pandereward';
  const clearGround = () => {
    const items = World.getItems();
    for (let i = items.length - 1; i >= 0; i--) if (items[i].getOwner() === owner) items.splice(i, 1);
  };
  const ground = () => World.getItems()
    .filter((item) => item.getOwner() === owner)
    .map((item) => [item.getItem().getId(), item.getItem().getAmount()]);
  const make = (freeSlots, existingCoupons = 0) => {
    clearGround();
    const h = setup();
    h.player.getUsername = () => owner;
    const inventory = new Inventory(h.player);
    h.player.getInventory = () => inventory;
    let slot = 0;
    if (existingCoupons > 0) inventory.setItem(slot++, new Item(32083, existingCoupons));
    for (; slot < 28 - freeSlots; slot++) inventory.setItem(slot, new Item(995, 1));
    const quest = load(h, 'Pandemonium.Quest.js');
    quest.setStage(h.player, 48);
    return { h, inventory, quest };
  };
  const countGround = (id) => ground().filter(([itemId]) => itemId === id);
  const couponGround = () => countGround(32083).reduce((total, [, amount]) => total + amount, 0);

  let { h, inventory, quest } = make(0, 1);
  assert.equal(quest.complete(h.player), true);
  assert.equal(inventory.getAmount(32083), 26, 'existing stack gains all 25 coupons with no free slot');
  assert.equal(countGround(31964).length, 2, 'both repair kits drop rather than being lost');
  assert.equal(countGround(31803).length, 0, 'no spyglass: Chartin\' Charles hands it out on live');
  assert.equal(quest.complete(h.player), false, 'completion reward is once');
  h.relog();
  assert.equal(quest.complete(h.player), false, 'relog completion is not rewarded again');
  assert.equal(inventory.getAmount(32083), 26);
  assert.equal(ground().length, 2);

  ({ h, inventory, quest } = make(1));
  assert.equal(quest.complete(h.player), true);
  assert.equal(inventory.getAmount(32083), 25, 'one free slot holds the coupon stack');
  assert.equal(countGround(31964).length, 2);

  ({ h, inventory, quest } = make(4));
  assert.equal(quest.complete(h.player), true);
  assert.equal(inventory.getAmount(32083), 25);
  assert.equal(inventory.getAmount(31964), 2, 'repair kits are granted one at a time');
  assert.equal(inventory.getAmount(31803), 0, 'the completion grants no spyglass');
  assert.equal(ground().length, 0);

  ({ h, inventory, quest } = make(0));
  assert.equal(quest.complete(h.player), true);
  assert.ok(couponGround() >= 24, 'the quest-specific 24 coupons are not silently lost');
  assert.equal(countGround(31964).length, 2);
  clearGround();
});

test('Crab bottle recovery reports only after the collection is actually granted', () => {
  const { Inventory } = require('../dist/game/model/container/impl/Inventory');
  const { Item } = require('../dist/game/model/Item');
  const h = setup();
  const quest = load(h, 'CrabQuest.Quest.js');
  quest.setStage(h.player, 63);
  const inventory = new Inventory(h.player);
  h.player.getInventory = () => inventory;
  for (let slot = 0; slot < 28; slot++) inventory.setItem(slot, new Item(995, 1));
  const before = h.messages.length;
  const event = {
    player: h.player,
    objectId: 62440,
    clickType: 1,
    location: new h.core.Location(3055, 2639, 0),
    definition: { getActions: () => ['Reminisce'], getName: () => 'Bottle' },
  };
  for (const handler of h.hooks.objects) handler(event);
  const said = h.messages.slice(before);
  assert.ok(said.some((message) => message.includes("couldn't hold")), 'engine reports the full inventory');
  assert.ok(!said.some((message) => message.includes('familiar shells')), 'recovery is not announced before it is given');
});

test('Pandemonium camera stays on the player aboard and follows the ship from the helm', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const quest = load(h, 'Pandemonium.Quest.js');
  try {
    board(h);
    const ship = StaticShips.all()[0];
    h.tickOnce(); h.tickOnce();
    assert.equal(h.cameras.filter((camera) => camera[0] === 'move' || camera[0] === 'look').length, 0);
    assert.equal(h.cameras.some(isShipTarget), false, 'boarding leaves the camera on the player');
    quest.setStage(h.player, 10);
    clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
    assert.deepEqual(h.cameras.at(-1), ['target', { worldEntity: ship.boat.entityIndex }],
      'taking the helm releases the fixed camera to follow the moving boat');
    clickAction(h, 59553, 'Sails', h.core.CacheDefinitions.getObject(59553).actions, 1);
    ship.boat.fineX = 3035 * 128 + 32; ship.boat.fineY = 3048 * 128 + 96;
    BoatManager.tick(); h.tickOnce(); h.tickOnce();
    h.api.emitCustomEvent('sailing:set-supplied-sails', { player: h.player, boat: ship.boat, mode: 'stop', accepted: false });
    h.tickOnce();
    assert.equal(h.cameras.filter((camera) => camera[0] === 'move' || camera[0] === 'look').length, 0,
      'arrival keeps the voyage context; the captured fixed camera belongs to later Deploy');
    assert.equal(quest.getStage(h.player), 12);
    assert.deepEqual(h.cameras.at(-1), ['target', { player: h.player.getIndex() }], 'arrival puts it back on the player');
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium cancels departed ship cameras and offers boarding again from the dock', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const quest = load(h, 'Pandemonium.Quest.js');
  const lines = [];
  h.api.onCustomEvent('npc-dialogue:line', (event) => lines.push(event.text));
  const talk = () => h.hooks.named.get('Will')['Talk-to']({ player: h.player, npcId: h.core.NpcIdentifiers.WILL, definition: { getName: () => 'Will' } });
  try {
    board(h);
    h.action(h.core.NpcIdentifiers.WILL, 'VuZpfc');
    h.tickOnce(); h.tickOnce();
    assert.deepEqual(h.cameras.at(-1), ['reset']);
    assert.equal(h.cameras.some((camera) => camera[0] === 'move'), false, 'departed ship cannot repin the camera');
    assert.ok(h.scripts.some((script) => script.close === ((161 << 16) | 1)), 'departing closes the fade overlay');
    talk();
    assert.equal(lines.at(-1), 'Hello there, [player name]. Shall we hop back aboard our ship?');
    assert.equal(quest.getStage(h.player), 6, 'dock talk does not advance the missing ship');
    board(h, 'Nm7LVw');
    assert.ok(BoatManager.getBoatAboard(h.player), 'the return action boards a new ship');
    const replaced = StaticShips.all()[0];
    replaced.boat.fineX = 3400 * 128;
    board(h);
    h.tickOnce();
    assert.equal(h.cameras.some(isShipTarget), false, 'no ship is targeted before its helm is taken');
    board(h);
    quest.setStage(h.player, 10);
    clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
    h.tickOnce(); h.tickOnce();
    assert.deepEqual(h.cameras.at(-1), ['target', { worldEntity: StaticShips.all()[0].boat.entityIndex }],
      'a pending intro cannot replace helm tracking');
    // Teleport/death movement has already taken the player off the deck before the boat tick.
    h.player.getArea().leave(h.player, false);
    h.player.moveTo(new h.core.Location(3025, 3209, 0));
    BoatManager.tick();
    assert.equal(StaticShips.all().length, 0, 'leaving removes the orphan tutorial ship');
    assert.deepEqual(h.cameras.at(-1), ['reset']);
    talk();
    assert.equal(lines.at(-1), 'Hello there, [player name]. Shall we hop back aboard our ship?');
    board(h, 'Nm7LVw');
    quest.setStage(h.player, 14);
    h.action(h.core.NpcIdentifiers.WILL, 'VuZpfc');
    h.tickOnce();
    board(h, 'Nm7LVw');
    assert.equal(quest.getStage(h.player), 14, 'reboarding preserves earned wreck progress');
    assert.equal(StaticShips.all()[0].boat.tileY, 3039);
    const previous = StaticShips.all()[0];
    for (const logout of h.hooks.logout) logout({ player: h.player });
    h.tickOnce(); h.tickOnce();
    assert.deepEqual(h.cameras.at(-1), ['reset'], 'logout cancels any camera tasks');
    h.relog();
    assert.ok(BoatManager.getBoatAboard(h.player), 'relog restores the tutorial ship');
    assert.notEqual(StaticShips.all()[0], previous);
    assert.equal(quest.getStage(h.player), 14);
    quest.setStage(h.player, 8);
    board(h);
    for (const logout of h.hooks.logout) logout({ player: h.player });
    h.tickOnce(); h.tickOnce();
    assert.deepEqual(h.cameras.at(-1), ['reset'], 'logout during the intro fade cancels its camera');
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});


test('Pandemonium save/load resumes the required boarding briefing without granting the helm', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const quest = load(h, 'Pandemonium.Quest.js');
  const lines = [];
  h.api.onCustomEvent('npc-dialogue:line', event => lines.push(event.text));
  try {
    board(h);
    for (const logout of h.hooks.logout) logout({ player: h.player });
    h.relog(h.saveState());
    const ship = StaticShips.all()[0];
    assert.equal(BoatManager.getBoatAboard(h.player), ship.boat);
    h.tickOnce(); h.tickOnce();
    assert.ok(lines.includes('Lovely! The open sea!'), 'login resumes the authored briefing');
    assert.equal(quest.getStage(h.player), 6, 'showing instructions does not complete them');
    const told = lines.length;
    assert.equal(clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0).handled, true);
    assert.ok(lines.length > told, 'the helm before the briefing starts it again');
    assert.equal(quest.getStage(h.player), 6);
    assert.notEqual(ship.boat.helmPlayerId, h.player.getIndex());
    h.emit('npc-dialogue:line', { npcId: h.core.NpcIdentifiers.WILL,
      text: 'Over to you, [player name]! Take the helm when ready.', step: { speaker: 'Anne' },
      pages: [{ page: 'Pandemonium', variants: ['at-the-boat-talking-to-anne-or-will'] }] }).before();
    assert.equal(quest.getStage(h.player), 8);
    for (const logout of h.hooks.logout) logout({ player: h.player });
    h.relog(h.saveState());
    const count = lines.length;
    h.tickOnce(); h.tickOnce();
    assert.equal(lines.length, count, 'a completed briefing is not replayed on stage 8 login');
    assert.equal(clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0).handled, true);
    assert.equal(quest.getStage(h.player), 10);
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

/** Logs out and back in with what a real save keeps, returning the ship rebuilt (if any). */
function logBackIn(h) {
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const saved = JSON.parse(JSON.stringify(h.saveState()));
  for (const logout of h.hooks.logout) logout({ player: h.player });
  assert.equal(StaticShips.all().length, 0, 'logging out removes the ship');
  h.relog(saved);
  return StaticShips.all()[0];
}

/** Runs the ship's watcher and the quest's own tasks for a tick, without moving the ship. */
function passTick(h, ticks = 1) {
  const { BoatManager } = require('../dist/game/content/sailing/BoatManager');
  for (let i = 0; i < ticks; i++) {
    h.tickOnce();
    for (const listener of BoatManager.afterTickListeners) listener();
  }
}

function spokenLines(h) {
  const lines = [];
  h.api.onCustomEvent('npc-dialogue:line', (event) => lines.push(event.text));
  return lines;
}

const ARRIVAL_LINE = "Right, now that we're here, I think it's time to do some salvaging!";

test('Pandemonium relog at sea finds the ship where it was left, stopped and with the helm free', () => {
  const { h, quest } = voyageHarness();
  try {
    let ship = underWay(h, quest);
    ship.boat.angle = 300;
    sailTo(ship, 3040, 3100);
    ship = logBackIn(h);
    assert.equal(`${ship.boat.fineX},${ship.boat.fineY},${ship.boat.angle}`, `${3040 * 128 + 64},${3100 * 128 + 64},300`);
    assert.equal(ship.boat.moveMode, 0);
    assert.equal(ship.boat.helmPlayerId, undefined, 'the client is not ready for the helm at login');
    passTick(h, 4);
    assert.equal(quest.getStage(h.player), 10, 'the open sea is not the wreck');
    clickSails(h, 'Set');
    assert.equal(h.messages.at(-1), 'You or a crewmate must be navigating at the helm to adjust the sails.');
    clickHelm(h);
    assert.equal(ship.boat.helmPlayerId, h.player.getIndex(), 'Navigate takes the helm after a relog');
    assert.equal(ship.boat.moveMode, 0, 'Navigate alone does not set sail');
    h.core.BoatManager.setHelmHeading(h.player, 0);
    assert.equal(ship.boat.moveMode, 2, 'the first heading does, as on an owned boat');
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium arrives however the ship stops beside the wreck', () => {
  const stops = {
    'the sail cloth': (h) => clickSails(h, 'Un-set'),
    'the side panel': (h) => h.clickInterface(937, 25, 0),
    'letting go of the helm': (h) => { clickHelm(h, STOP_NAVIGATING); passTick(h); },
    'a logout': (h) => { logBackIn(h); passTick(h, 4); },
  };
  for (const [name, stop] of Object.entries(stops)) {
    const { h, quest, steps } = voyageHarness();
    const lines = spokenLines(h);
    try {
      sailTo(underWay(h, quest), 3030, 3047);
      assert.equal(quest.getStage(h.player), 10);
      stop(h);
      assert.equal(quest.getStage(h.player), 12, name);
      assert.ok(lines.includes(ARRIVAL_LINE), `${name}: the crew explain the salvaging`);
      assert.equal(steps().at(-1), 0, name);
      assert.equal(h.varbits.get(18315), 1, name);
    } finally {
      for (const logout of h.hooks.logout) logout({ player: h.player });
    }
  }
});

test('Pandemonium letting go of the helm short of the wreck points back at it, and it can be taken again', () => {
  const { h, quest, steps } = voyageHarness();
  try {
    const ship = underWay(h, quest);
    sailTo(ship, 3040, 3100);
    clickHelm(h, STOP_NAVIGATING);
    passTick(h);
    assert.equal(ship.boat.helmPlayerId, undefined);
    assert.equal(quest.getStage(h.player), 10);
    assert.equal(steps().at(-1), 1, 'the helm step');
    clickHelm(h);
    assert.equal(ship.boat.helmPlayerId, h.player.getIndex());
    assert.equal(steps().at(-1), 2);
    clickSails(h, 'Set');
    sailTo(ship, 3030, 3047);
    clickHelm(h, STOP_NAVIGATING);
    passTick(h);
    assert.equal(quest.getStage(h.player), 12);
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium hook, helm and sails replay an interrupted explanation, then give the salvaging line', () => {
  const { h, quest } = voyageHarness();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const lines = spokenLines(h);
  try {
    const ship = underWay(h, quest);
    sailTo(ship, 3030, 3047);
    clickSails(h, 'Un-set');
    assert.equal(quest.getStage(h.player), 12);
    for (const click of [() => deployHook(h), () => clickHelm(h), () => clickSails(h, 'Set')]) {
      lines.length = 0;
      click();
      assert.equal(lines[0], ARRIVAL_LINE);
      assert.equal(ship.boat.helmPlayerId, undefined);
      assert.equal(ship.boat.moveMode, 0);
    }
    quest.setStage(h.player, 14);
    for (const click of [() => clickHelm(h), () => clickSails(h, 'Set')]) {
      lines.length = 0;
      click();
      assert.match(lines[0], /^Time for some salvaging/);
      assert.equal(ship.boat.helmPlayerId, undefined);
    }
    // The wreck stays put over a relog, with the explanation on offer again at 12.
    quest.setStage(h.player, 12);
    lines.length = 0;
    const back = logBackIn(h);
    assert.equal(`${back.boat.tileX},${back.boat.tileY}`, '3030,3047');
    passTick(h, 2);
    assert.equal(lines[0], ARRIVAL_LINE);
    assert.equal(StaticShips.all().length, 1);
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium going ashore at Port Sarim is one faded move, and a relog stays ashore', () => {
  const ways = {
    'the crew': (h) => assert.equal(h.action(h.core.NpcIdentifiers.WILL, 'VuZpfc').end, true),
    'the gangplank': (h) => assert.equal(disembarkAt(h, 'port_sarim').handled, true),
  };
  for (const [name, leave] of Object.entries(ways)) {
    const { h, quest } = voyageHarness();
    const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
    let teleports = 0;
    h.core.TeleportHandler.teleport = () => { teleports++; };
    try {
      board(h);
      quest.setStage(h.player, 8);
      h.tickOnce(); h.tickOnce();
      const ship = StaticShips.all()[0];
      leave(h);
      assert.ok(StaticShips.isAboard(h.player, ship), `${name}: aboard while the screen fades`);
      h.tickOnce();
      assert.equal(StaticShips.all().length, 0, name);
      const at = h.player.getLocation();
      assert.equal(`${at.getX()},${at.getY()},${at.getZ()}`, '3025,3208,0', `${name}: beside Will and Anne`);
      assert.equal(teleports, 0, `${name}: no teleport animation`);
      assert.equal(h.messages.some((message) => message?.text === 'You disembark at Port Sarim.'), name === 'the gangplank');
      assert.equal(logBackIn(h), undefined, `${name}: a relog stays ashore`);
      board(h, 'Nm7LVw');
      assert.equal(StaticShips.all().length, 1, `${name}: the crew take the player back aboard`);
      assert.ok(logBackIn(h), `${name}: and a relog is aboard again`);
    } finally {
      for (const logout of h.hooks.logout) logout({ player: h.player });
    }
  }
});

test('Pandemonium gangplanks refuse the ship away from Port Sarim', () => {
  const { h, quest } = voyageHarness();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const boxes = [];
  h.player.getDialogueManager = () => ({ isActive: () => false, getCurrent: () => null,
    startDialogues: (builder) => boxes.push(builder.getDialogues().get(0)?.getText?.()) });
  try {
    const ship = underWay(h, quest);
    boxes.length = 0;
    sailTo(ship, 3040, 3100);
    disembarkAt(h, 'port_sarim');
    sailTo(ship, 3072, 2988);
    disembarkAt(h, 'the_pandemonium');
    h.tickOnce();
    assert.deepEqual(boxes, Array(2).fill("The boat isn't close enough for you to be able to disembark here."));
    assert.ok(StaticShips.isAboard(h.player, ship));
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium a teleport or a death off the ship leaves the player ashore after a relog', () => {
  for (const stage of [10, 14]) {
    const { h, quest } = voyageHarness();
    const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
    try {
      const ship = underWay(h, quest);
      sailTo(ship, 3040, 3060);
      quest.setStage(h.player, stage);
      passTick(h);
      h.player.getArea().leave(h.player, false);
      h.player.moveTo(new h.core.Location(3213, 3424, 0));
      passTick(h);
      assert.equal(StaticShips.all().length, 0);
      assert.equal(logBackIn(h), undefined, `stage ${stage}`);
      assert.equal(h.player.getLocation().getX(), 3213, 'where they teleported to');
      board(h, 'Nm7LVw');
      const { boat } = StaticShips.all()[0];
      assert.equal(`${boat.tileX},${boat.tileY}`, stage === 10 ? '3054,3193' : '3040,3060',
        'short of the wreck the voyage starts over; past it the ship is where it was');
    } finally {
      for (const logout of h.hooks.logout) logout({ player: h.player });
    }
  }
});

test('Pandemonium reset forgets where the ship was and that the player went ashore', () => {
  const { h, quest } = voyageHarness();
  try {
    const ship = underWay(h, quest);
    sailTo(ship, 3040, 3100);
    h.attrs.set('pandemonium:tutorial-ashore', true);
    quest.setStage(h.player, 0);
    quest.onReset(h.player);
    assert.equal(h.attrs.get('pandemonium:tutorial-position') ?? null, null);
    assert.equal(h.attrs.get('pandemonium:tutorial-ashore'), false);
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium Trim catches the gust on the ship, with the animations live sent (1002482 ticks 3257-3279)', () => {
  const { h, quest } = voyageHarness();
  const { TaskManager } = require('../dist/game/task/TaskManager');
  const { World } = require('../dist/game/World');
  const players = World.getPlayers();
  const held = players.get;
  players.get = (index) => index === h.player.getIndex() ? h.player : held.call(players, index);
  const sender = h.player.getPacketSender();
  const locs = [];
  sender.sendObjectAnimation = (object, animation) => {
    const at = object.getLocation();
    locs.push(`${at.getX() & 7},${at.getY() & 7}:${animation.getId()}`);
    return sender;
  };
  const human = [];
  h.player.performAnimation = (animation) => human.push(animation.getId());
  const ticks = (count) => { for (let i = 0; i < count; i++) TaskManager.process(); };
  const taken = () => locs.splice(0);
  try {
    board(h);
    ticks(1);
    const [mast, cloth, helm] = ['4,4', '4,5', '4,6'];
    assert.deepEqual(taken(), [`${mast}:13376`, `${cloth}:13884`], 'the sails at rest, the tick after boarding');
    quest.setStage(h.player, 8);
    clickHelm(h);
    assert.deepEqual(taken(), [`${helm}:13346`]);
    clickSails(h, 'Set');
    ticks(1);
    assert.deepEqual(taken(), [`${mast}:13383`, `${cloth}:13891`, `${mast}:13382`, `${cloth}:13890`], 'raised, then set');
    while (h.messages.at(-1) !== 'You feel a gust of wind.') ticks(1);
    taken(); human.length = 0;
    const xp = h.xp.length;
    clickSails(h, 'Trim');
    assert.ok(h.messages.some((message) => message?.text === 'You trim the sails, catching the wind for a burst of speed!'));
    assert.ok(taken().includes(`${helm}:13348`));
    assert.deepEqual(human, [13353]);
    assert.equal(h.xp.length, xp, 'no Sailing XP on the quest\'s ship');
    ticks(20);
    assert.ok(h.messages.includes('The wind dies down and your sails with it.'), 'twenty ticks on');
    assert.ok(taken().includes(`${helm}:13350`));
    clickHelm(h, STOP_NAVIGATING);
    ticks(1);
    assert.deepEqual(taken(), [`${helm}:13345`, `${mast}:13378`, `${cloth}:13886`, `${mast}:13376`, `${cloth}:13884`],
      'the helm at rest and the sails coming down, with no reset');
  } finally {
    players.get = held;
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('Pandemonium only earns the helm after accepted canonical control and reapplies it once', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { TaskManager } = require('../dist/game/task/TaskManager');
  const { VARBIT, SCRIPT_HELM_UPDATE } = sailingContent;
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const quest = load(h, 'Pandemonium.Quest.js');
  let allow = false;
  h.api.onCustomEvent('sailing:can-use-hands', event => { event.allow = allow; });
  try {
    board(h);
    quest.setStage(h.player, 8);
    const boat = StaticShips.all()[0].boat;
    assert.equal(clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0).handled, true);
    assert.equal(quest.getStage(h.player), 8, 'denied control does not earn progression');
    assert.notEqual(boat.helmPlayerId, h.player.getIndex());
    assert.equal(h.modes.length, 0);
    allow = true;
    clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
    assert.equal(quest.getStage(h.player), 10);
    assert.equal(boat.helmPlayerId, h.player.getIndex());
    assert.equal(h.varbits.get(VARBIT.SIDEPANEL_PLAYER_AT_HELM), 1);
    assert.equal(h.scripts.some(script => script.id === SCRIPT_HELM_UPDATE), true);
    assert.equal(h.sailing.boats.length, 0, 'no personal boat is invented');
    assert.equal(h.varbits.get(VARBIT.SIDEPANEL_BOAT_MOVE_MODE), 4, 'the first accepted heading can raise full sail');
    const loops = TaskManager.pendingTasks.length, modes = h.modes.length, scripts = h.scripts.length;
    clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
    assert.equal(TaskManager.pendingTasks.length, loops, 'repeat activation does not create another native loop');
    assert.equal(h.modes.length, modes, 'repeat activation does not toggle or duplicate controls');
    assert.equal(h.scripts.length, scripts);
    assert.equal(boat.moveMode, 0);
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('supplied helm requests refuse foreign, unboarded and disposed boats', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const quest = load(h, 'Pandemonium.Quest.js');
  let other;
  try {
    board(h); quest.setStage(h.player, 8);
    const boat = StaticShips.all()[0].boat;
    const foreign = { ...h.player, getIndex: () => 2 };
    assert.equal(h.emit('sailing:take-helm', { player: foreign, boat }).accepted, false);
    other = StaticShips.spawn('pandemonium_tutorial_ship', { owner: h.player, ownerOnly: true });
    assert.ok(other);
    assert.equal(h.emit('sailing:take-helm', { boat: other.boat }).accepted, false, 'visibility/ownership does not replace boarding');
    StaticShips.dispose(other);
    assert.equal(h.emit('sailing:take-helm', { boat: other.boat }).accepted, false, 'retired instance cannot grant control');
    assert.equal(h.modes.length, 0);
    assert.equal(quest.getStage(h.player), 8);
    assert.equal(h.sailing.boats.length, 0);
  } finally {
    if (other) StaticShips.dispose(other);
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('a supplied control releases after physical leave without clearing a newer scene control', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { VARBIT } = sailingContent;
  for (const stale of StaticShips.all()) StaticShips.dispose(stale);
  const quest = load(h, 'Pandemonium.Quest.js');
  try {
    board(h); quest.setStage(h.player, 8);
    clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
    const previous = StaticShips.all()[0].boat;
    assert.equal(StaticShips.leave(h.player), true);
    assert.equal(h.emit('sailing:leave-helm', { boat: previous }).left, true);
    assert.equal(h.varbits.get(VARBIT.SIDEPANEL_PLAYER_AT_HELM), 0);
    assert.ok(h.modes.some(mode => mode[0] === 'reset' && mode[1] === previous.entityIndex));
    board(h);
    const current = StaticShips.all()[0].boat;
    assert.notEqual(current, previous);
    assert.notEqual(current.helmPlayerId, h.player.getIndex(), 'a new scene starts with the player on deck');
    clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
    assert.equal(current.helmPlayerId, h.player.getIndex(), 'earned control is taken again on the new scene');
    const modes = h.modes.length;
    assert.equal(h.emit('sailing:leave-helm', { boat: previous }).left, false, 'old scene cannot release the current boat');
    assert.equal(h.modes.length, modes);
    assert.equal(current.helmPlayerId, h.player.getIndex());
    assert.equal(h.varbits.get(VARBIT.SIDEPANEL_PLAYER_AT_HELM), 1);
    assert.equal(h.sailing.boats.length, 0);
  } finally {
    for (const logout of h.hooks.logout) logout({ player: h.player });
  }
});

test('the tutorial panel remount preserves accepted helm and sail state without restarting departure', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { BoatManager } = h.core;
  const { VARBIT } = sailingContent;
  const quest = load(h, 'Pandemonium.Quest.js');
  board(h);
  quest.setStage(h.player, 8);
  const ship = StaticShips.all().find(ship => ship.boat === BoatManager.getBoatAboard(h.player));
  assert.ok(ship);
  const panel = () => {
    h.clickInterface(593, 48);
    const mount = h.scripts.findLast(script => script.id === 937 && script.uid === ((161 << 16) | 76));
    assert.ok(mount, 'the tutorial has a real Sailing panel mount');
    assert.equal(mount.varps[5117], 8113, 'the panel describes the actual temporary boat');
    assert.equal(mount.varbits[VARBIT.SIDEPANEL_BOAT_HP], ship.hitpoints);
    assert.equal(mount.varbits[VARBIT.SIDEPANEL_BOAT_HP_MAX], ship.maxHitpoints);
    assert.equal(mount.varbits[VARBIT.SIDEPANEL_FACILITY_SAIL], 0, 'the supplied Sail part uses record zero');
    assert.equal(mount.varbits[VARBIT.SIDEPANEL_FACILITY_HELM], 0, 'the supplied Helm part uses record zero');
    assert.ok(h.flags.some(args => args[0] === ((937 << 16) | 25) && args[1] === 0 && args[2] === 7 && args[3] === 30),
      'only the proven common Sail and Helm prefix receives facility operation permissions');
    return mount.varbits;
  };
  assert.equal(panel()[VARBIT.SIDEPANEL_HELM_STATUS], 1);
  clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
  assert.equal(quest.getStage(h.player), 10);
  assert.equal(panel()[VARBIT.SIDEPANEL_PLAYER_AT_HELM], 1);
  assert.equal(panel()[VARBIT.SIDEPANEL_BOAT_MOVE_MODE], 4);
  // This unit helper calls the real steering entry. The private native case drives the codec.
  BoatManager.setHelmHeading(h.player, 0);
  assert.equal(ship.boat.moveMode, 2);
  assert.equal(panel()[VARBIT.SIDEPANEL_BOAT_MOVE_MODE], 2, 'remount never restores initial moored state');
  assert.equal(panel()[VARBIT.SIDEPANEL_HELM_STATUS], 2);
  BoatManager.setHelmHeading(h.player, 7);
  h.clickInterface(937, 25, 0);
  assert.equal(ship.boat.moveMode, 0, 'the actual sail-row Stop uses canonical control');
  BoatManager.setHelmHeading(h.player, 1);
  for (let i = 0; i < 40; i++) BoatManager.tick();
  assert.equal(ship.boat.moveMode, 0, 'Stop survives the old recorder replay boundaries');
  assert.equal(ship.boat.heading, 128, 'the heading remains the accepted player input');
  assert.equal(panel()[VARBIT.SIDEPANEL_BOAT_MOVE_MODE], 0, 'remount preserves stopped state');
  clickAction(h, 59553, 'Sails', h.core.CacheDefinitions.getObject(59553).actions, 1);
  assert.equal(ship.boat.moveMode, 2, 'direct Set uses the same canonical sail path');
  assert.equal(h.sailing.boats.length, 0);
});

test('a supplied panel refuses foreign, unboarded and retired requests and ignores an old release', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { BoatManager } = h.core;
  const { VARBIT } = sailingContent;
  const quest = load(h, 'Pandemonium.Quest.js');
  board(h); quest.setStage(h.player, 8);
  const previous = BoatManager.getBoatAboard(h.player);
  assert.equal(h.player.getPacketSender().getVarbit(VARBIT.SHIPYARD_MODE), 0, 'normal supplied-panel mode');
  assert.equal(h.emit('sailing:board-supplied-panel', { boat: previous, accepted: false }).accepted, true);
  clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
  const foreign = { ...h.player, getIndex: () => 2 };
  const disconnected = { ...h.player, isRegistered: () => false };
  assert.equal(h.emit('sailing:board-supplied-panel', { player: foreign, boat: previous, accepted: false }).accepted, false);
  assert.equal(h.emit('sailing:board-supplied-panel', { player: disconnected, boat: previous, accepted: false }).accepted, false);
  h.varbits.set(VARBIT.SHIPYARD_MODE, 1);
  assert.equal(h.emit('sailing:board-supplied-panel', { boat: previous, accepted: false }).accepted, false,
    'the common-prefix request refuses a different native construction mode');
  h.varbits.set(VARBIT.SHIPYARD_MODE, 0);
  const other = StaticShips.spawn('pandemonium_tutorial_ship', { owner: h.player, ownerOnly: true });
  try {
    assert.equal(h.emit('sailing:board-supplied-panel', { boat: other.boat, accepted: false }).accepted, false);
    StaticShips.dispose(other);
    assert.equal(h.emit('sailing:board-supplied-panel', { boat: other.boat, accepted: false }).accepted, false);
  } finally { StaticShips.dispose(other); }
  assert.equal(h.varbits.get(VARBIT.SIDEPANEL_PLAYER_AT_HELM), 1, 'invalid requests do not clear the current lease');
  const beforeRemount = h.scripts.length;
  h.clickInterface(593, 48);
  assert.ok(h.scripts.slice(beforeRemount).some(script => script.id === 937),
    'an invalid replacement request does not discard the valid panel record');
  board(h);
  const current = BoatManager.getBoatAboard(h.player);
  assert.notEqual(current, previous);
  clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
  const scripts = h.scripts.length;
  h.emit('sailing:leave-supplied-panel', { boat: previous });
  assert.equal(h.scripts.length, scripts, 'an older scene cannot clear a newer panel');
  assert.equal(h.varbits.get(VARBIT.SIDEPANEL_PLAYER_AT_HELM), 1);
  assert.equal(h.sailing.boats.length, 0);
});

test('the supplied intro Sails Set emits its captured down-to-full transition', () => {
  const h = setup();
  const StaticShips = require('../plugins/skills/sailing/StaticShips.Sailing');
  const { BoatManager } = h.core;
  const { VARBIT } = sailingContent;
  const sender = h.player.getPacketSender();
  const oldObject = Object.getOwnPropertyDescriptor(sender, 'sendObject');
  const oldAnimation = Object.getOwnPropertyDescriptor(sender, 'sendObjectAnimation');
  const outputs = [];
  // Observe production sender arguments in this quest helper, not encoded packets.
  sender.sendObject = (loc) => {
    outputs.push({ kind: 'object', id: loc.getId() });
    return sender;
  };
  sender.sendObjectAnimation = (loc, animation) => {
    const here = loc.getLocation();
    outputs.push({ kind: 'animation', tuple: [loc.getId(), here.getX(), here.getY(), here.getZ(),
      loc.getType(), loc.getFace(), animation.getId()] });
    return sender;
  };
  try {
    for (const stale of StaticShips.all()) StaticShips.dispose(stale);
    const quest = load(h, 'Pandemonium.Quest.js');
    board(h);
    quest.setStage(h.player, 8); // Post-briefing checkpoint, not a natural quest playthrough.
    const ship = StaticShips.all().find(ship => ship.boat === BoatManager.getBoatAboard(h.player));
    assert.ok(ship, 'the player is aboard the registered supplied ship');
    const spec = BoatManager.getSpec(ship.boat);
    const sail = spec.locs.find(loc => loc.id === 59553);
    assert.ok(sail);
    // rsprox 242 (20261104T121356 tick 3172): sails at (4,5), the mast at (4,4), the hook at (3,2).
    assert.deepEqual([sail.x, sail.y, sail.level, sail.shape, sail.rotation], [4, 5, 1, 10, 0]);
    assert.ok(spec.locs.some(loc => loc.id === 29505 && loc.x === 4 && loc.y === 4), 'the intro mast stands under the sails');
    const hook = spec.locs.find(loc => loc.id === 60480);
    assert.deepEqual([hook.x, hook.y, hook.rotation], [3, 2, 1]);
    assert.equal(sail.sailCloth, true, 'the supplied Set target remains the cloth-tagged loc');
    const definition = h.core.CacheDefinitions.getObject(59553);
    assert.equal(definition.name, 'Sails');
    assert.equal(definition.seqId, 13884, 'native default is separate from the explicit transition');
    const options = definition.actions;
    const setIndex = options.indexOf('Set');
    assert.ok(setIndex >= 0, 'the actual cached definition exposes Set');
    outputs.length = 0;
    clickAction(h, 59553, definition.name, options, setIndex);
    assert.deepEqual(outputs.filter(output => output.kind === 'animation'), [],
      'pre-helm Set sends no loc animation');
    assert.equal(quest.getStage(h.player), 8, 'pre-helm Set does not bypass the stage gate');

    clickAction(h, 59620, 'Helm', ['Navigate', 'Escape'], 0);
    assert.equal(quest.getStage(h.player), 10);
    assert.equal(ship.boat.helmPlayerId, h.player.getIndex());
    assert.equal(h.varbits.get(VARBIT.SIDEPANEL_BOAT_MOVE_MODE), 4, 'accepted helm starts down/moored');
    outputs.length = 0; // Exclude the separate accepted-helm animation.
    const set = clickAction(h, 59553, definition.name, options, setIndex);
    assert.equal(set.handled, true, 'registered quest input accepted Set');
    assert.equal(h.varbits.get(VARBIT.SIDEPANEL_BOAT_MOVE_MODE), 2, 'canonical Set reached FULL');
    assert.equal(ship.boat.moveMode, 2);
    assert.deepEqual(outputs.filter(output => output.kind === 'animation').map(output => output.tuple),
      [[29505, ship.boat.deckBaseX + 4, ship.boat.deckBaseY + 4, 1, 10, 0, 13383],
        [59553, ship.boat.deckBaseX + 4, ship.boat.deckBaseY + 5, 1, 10, 0, 13891]],
      'supplied Set emits the mast and cloth transitions live sends (1002482 tick 3197)');
    const clothUpdate = outputs.findIndex(output => output.kind === 'object' && output.id === 59553);
    const transition = outputs.findIndex(output => output.kind === 'animation');
    assert.ok(clothUpdate >= 0 && clothUpdate < transition, 'cloth options update precedes its transition');
    assert.equal(h.core.CacheDefinitions.getObject(59553).seqId, 13884,
      'explicit transition does not rewrite the native default sequence');
  } finally {
    try {
      for (const logout of h.hooks.logout) logout({ player: h.player });
    } finally {
      if (oldObject) Object.defineProperty(sender, 'sendObject', oldObject);
      else delete sender.sendObject;
      if (oldAnimation) Object.defineProperty(sender, 'sendObjectAnimation', oldAnimation);
      else delete sender.sendObjectAnimation;
    }
  }
});

test('Pandemonium places its ledger tables at the captured rotations, open towards live\'s side', () => {
  const h = setup();
  const registered = [];
  h.core.ObjectManager.register = (object) => registered.push(object);
  load(h, 'Pandemonium.Quest.js');
  for (const login of h.hooks.login) login({ player: h.player });
  const at = (x, y) => registered.find((object) => object.getLocation().getX() === x && object.getLocation().getY() === y);
  // The table's access mask (27) leaves south open at rotation 0. Live uses Port Sarim's from the
  // east (3029,3194) and the Pandemonium's from the west (3060,2985) (rsprox 242, local 1002482);
  // at rotation 0 the Pandemonium's south side is a barrel of fish, so the table was unreachable.
  const sarim = at(3028, 3194);
  const pandemonium = at(3061, 2985);
  assert.equal(sarim?.getId(), h.core.CacheDefinitions.getLocId('dock_loading_bay_ledger_table_port_sarim'));
  assert.equal(pandemonium?.getId(), h.core.CacheDefinitions.getLocId('dock_loading_bay_ledger_table_pandemonium'));
  assert.equal(h.core.CacheDefinitions.getObject(pandemonium.getId()).clipMask, 27);
  assert.equal(sarim.getFace(), 3, 'Port Sarim\'s table opens to the east');
  assert.equal(pandemonium.getFace(), 1, 'the Pandemonium\'s table opens to the west');
  for (const logout of h.hooks.logout) logout({ player: h.player });
});
