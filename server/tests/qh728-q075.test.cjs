// From server/: node --test tests/qh728-q075.test.cjs (after yarn build).
//
// Monkey Madness I source-contract test. It dispatches the registered plugin
// handlers for the Quest Helper route from a fresh stage 0 to completion.
// Starting inventory/state is deliberately fixtured where the source route
// needs an item that another plugin or a wait provides; those points are
// labelled. Trips, cutscenes and the jail run on the real TaskManager, ticked by
// the test; lines move the quest as live does, when they are continued past
// (event.after). The test does not prove a live packet path or the Quest Helper
// overlay: monkey-madness-i-capture.test.cjs plays the route with real packets.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const freeToAct = require('./free-to-act.cjs');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers, O = core.ObjectIdentifiers;

let nextIndex = 1;
const noop = () => {};
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
});

function harness(names = ['MonkeyMadnessI']) {
  const firstQuest = runtime.getRegisteredQuests().length;
  const hooks = {}, events = {}, npcs = [], zones = [];
  const api = new Proxy({
    core: { ...core, World: { ...core.World, getProcessCycle: () => cycle, getNpcsNear: () => npcs, getNpcs: () => npcs } },
    onZoneEnter(zone, fn) { zones.push({ zone, fn }); },
    getItemOnGroundManager: () => ({ registerLocation: noop }),
    onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => (events[key] ?? []).forEach(fn => fn(event)),
    persistAttribute: noop,
    spawnNpc(definition) {
      const index = nextIndex++;
      let area = null;
      const npc = { ...definition, getId: () => definition.id, getIndex: () => index,
        getArea: () => area, setArea: value => { area = value; }, isPlayer: () => false, isNpc: () => true,
        getAsNpc: () => npc,
        getLocation: () => new core.Location(definition.x, definition.y, definition.z),
        isRegistered: () => !npc.removed, getOwner: () => definition.owner,
        getCombat: () => ({ attack: noop, reset: noop, getTarget: () => null }),
        // The final battle's squad and demon.
        getHitpoints: () => (npc.removed ? 0 : 170), getSize: () => 1, setScriptedMovement: noop,
        performAnimation: noop, performGraphic: noop, setPositionToFace: noop,
        getMovementQueue: () => ({ walkStep: noop, reset() { return this; }, setBlockMovement() { return this; } }) };
      npcs.push(npc); return npc;
    },
    removeNpc: npc => { npc.removed = true; },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find(x => typeof x === 'function'))) });
  for (const name of names) require(`../plugins/quests/quests/${name}.Quest`)(api);
  // The Grand Tree and Tree Gnome Village count as finished unless a test
  // says otherwise (the wiki's requirement list).
  api.onCustomEvent('quest:is-complete', request => {
    if (request.key === 'grand_tree' || request.key === 'tree_gnome_village') request.complete = true;
  });
  // The Greegrees plugin answers the form; here a held Karamjan greegree is the monkey form.
  api.onCustomEvent('greegree:form', request => {
    if (request.player.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId() === I.KARAMJAN_MONKEY_GREEGREE) {
      request.form = 'karamjan-monkey';
    }
  });
  const addedQuests = runtime.getRegisteredQuests().slice(firstQuest);
  const h = {
    api, hooks, events, npcs,
    quest: addedQuests.find(quest => quest.key === 'monkey_madness_i') ?? addedQuests.at(-1),
    quests: new Map(addedQuests.map(quest => [quest.key, quest])),
    emit: (name, event) => (events[name] ?? []).forEach(fn => fn(event)),
    variant(p, npcId) {
      for (const fn of hooks.onNpcDialogueVariant ?? []) {
        const answer = fn({ player: p, npcId });
        if (typeof answer === 'string') return { variant: answer };
        if (answer) return answer;
      }
      return null;
    },
    condition(p, npcId, stepId) {
      for (const fn of hooks.onNpcDialogueCondition ?? []) {
        const answer = fn({ player: p, npcId, stepId });
        if (answer !== null && answer !== undefined) return answer;
      }
      return null;
    },
    line(p, npcId, text) { const event = { player: p, startedOn: p.getLocation(), npcId, text }; h.emit('npc-dialogue:line', event); return event; },
    action(p, npcId, stepId) { const event = { player: p, startedOn: p.getLocation(), npcId, stepId, handled: false }; h.emit('npc-dialogue:action', event); return event; },
    choice(p, npcId, option) { h.emit('npc-dialogue:choice', { player: p, npcId, option }); },
    npc(p, npcId, option = 'Talk-to') {
      const event = { player: p, npcId, clickType: 1, definition: { getActions: () => [option] }, handled: false };
      (hooks.onNpcInteraction ?? []).forEach(fn => fn(event)); return event;
    },
    object(p, objectId, option = 'Open') {
      const event = { player: p, objectId, clickType: 1, definition: { getActions: () => [option] }, handled: false };
      (hooks.onObjectInteraction ?? []).forEach(fn => fn(event)); return event;
    },
    itemOnNpc(p, npcId, itemId) {
      const event = { player: p, npcId, itemId, handled: false };
      (hooks.onItemOnNpc ?? []).forEach(fn => fn(event)); return event;
    },
    itemOnObject(p, itemId, objectId) {
      const event = { player: p, itemId, objectId, handled: false };
      (hooks.onItemOnObject ?? []).forEach(fn => fn(event)); return event;
    },
    itemOnItem(p, usedItemId, usedWithItemId) {
      const event = { player: p, usedItemId, usedWithItemId, handled: false };
      (hooks.onItemOnItem ?? []).forEach(fn => fn(event)); return event;
    },
    /** Enters every registered zone the player stands in. */
    zone(p) {
      const at = p.getLocation();
      const inside = ({ minX, maxX, minY, maxY, levels }) => at.getX() >= minX && at.getX() <= maxX
        && at.getY() >= minY && at.getY() <= maxY && (!levels || levels.includes(at.getZ()));
      zones.filter(({ zone }) => inside(zone)).forEach(({ fn }) => fn({ player: p }));
    },
    death(npc, killer) { (hooks.onNpcDeath ?? []).forEach(fn => fn({ npc, killer })); },
  };
  return h;
}

function container(size) {
  let items = Array.from({ length: size }, () => new core.Item(-1, 0));
  const overflow = [];
  return {
    overflow,
    getItems: () => items,
    getAmount: id => items.filter(item => item.getId() === id).reduce((n, item) => n + item.getAmount(), 0),
    getFreeSlots: () => items.filter(item => item.getId() < 0).length,
    isFull: () => items.every(item => item.getId() >= 0),
    // The engine's forceAdd drops the item at the player's tile when the bag is
    // full (ItemContainer.forceAdd), so a full bag never swallows a reward.
    forceAdd(player, item) {
      const slot = items.findIndex(entry => entry.getId() < 0);
      if (slot >= 0) items[slot] = item;
      else overflow.push(item);
    },
    get: slot => items[slot],
    refreshItems: noop,
    set(slot, item) { items[slot] = item; },
    adds(id, amount) {
      const stack = items.find(item => item.getId() === id && item.getAmount() > 0);
      if (stack) { stack.setAmount(stack.getAmount() + amount); return; }
      const slot = items.findIndex(item => item.getId() < 0);
      assert.ok(slot >= 0, `inventory full adding ${id}`);
      items[slot] = new core.Item(id, amount);
    },
    deleteNumber(id, amount) {
      let left = amount;
      for (let i = 0; i < items.length && left > 0; i++) {
        const item = items[i];
        if (item.getId() !== id) continue;
        const taken = Math.min(left, item.getAmount());
        left -= taken;
        items[i] = item.getAmount() > taken ? new core.Item(id, item.getAmount() - taken) : new core.Item(-1, 0);
      }
      assert.equal(left, 0, `missing ${amount} of item ${id}`);
    },
  };
}

function player() {
  const attrs = new Map(), varbits = new Map(), configs = new Map(), messages = [], xp = [];
  let location = new core.Location(2465, 3496, 0), text = '';
  const inventory = container(28), equipment = container(14);
  const packet = new Proxy({
    sendConfig: (id, value) => configs.set(id, value), sendVarbit: (id, value) => varbits.set(id, value),
    getVarbit: id => varbits.get(id) ?? 0,
    getVarp: () => 0, sendInterfaceRemoval: noop, getChatboxGroupId: () => -1,
  }, { get: (t, key) => t[key] ?? (() => packet) });
  let manager, blocked = false, holds = 0, area = null;
  const movement = {
    reset: () => movement, setBlockMovement: value => { blocked = !!value; holds++; return movement; }, getBlockMovementGeneration: () => holds,
    isMovementBlocked: () => blocked, walkStep: noop, addStep: noop,
    // A held walk (gates, doors) takes its step at once: there is no movement phase here.
    stepWhileHeld(dx, dy) { location = new core.Location(location.getX() + dx, location.getY() + dy, location.getZ()); },
  };
  const flags = new Set();
  const p = { attrs, varbits, configs, messages, xp, inventory, equipment,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory, getEquipment: () => equipment, getPacketSender: () => packet,
    getDialogueManager: () => manager,
    getSkillManager: () => ({ addExperiences: (skill, amount) => xp.push([skill.getIndex(), amount]), getCurrentLevel: () => 1 }),
    getLocation: () => location, moveTo: to => { location = to; },
    getAppearance: () => ({ isMale: () => true }),
    getUsername: () => 'q075', getDisplayName: () => 'q075', sendMessage: value => messages.push(value),
    // An antipoison holds (the recorded account was immune too), so the archers' poison takes no hold.
    getCombat: () => ({ reset: noop, getPoisonClock: () => ({ finished: () => false, isVenomImmune: () => true }) }),
    getHitpoints: () => 99, isVenomed: () => false, isNpc: () => false, isPlayer: () => true,
    // The cutscenes, trips and the jail hold the player still and animate them.
    getMovementQueue: () => movement, performAnimation: noop, cancelOwnedAnimation: a => { p.endedAnimation = a.getId(); }, performGraphic: noop, forceChat: noop,
    setUntargetable: noop, setFlag: flag => flags.add(flag), removeFlag: flag => flags.delete(flag),
    hasFlag: flag => flags.has(flag), getInterfaceId: () => -1, isPoisoned: () => false,
    getPrivateArea: () => null, setLocation: to => { location = to; },
    // The cutscenes play in a copy of the map, which the player enters as an area.
    getArea: () => area, setArea: value => { area = value; }, getIndex: () => 2047, getAsPlayer: () => p,
    getSpellbook: () => ({ getInterfaceId: () => 218 }), getWeapon: () => ({ getCategory: () => 0 }),
  };
  freeToAct(p);
  manager = new DialogueManager(p);
  Object.defineProperty(p, 'text', { get: () => text, set: value => { text = value; } });
  Object.defineProperty(p, 'manager', { value: manager });
  return p;
}

function monkeyMadness() {
  const h = harness(), p = player();
  return { h, p };
}

function equip(p, slot, itemId) {
  p.equipment.set(slot, new core.Item(itemId, 1));
}

/** A map object as the Ladders plugin hands it over: its id and its placement. */
function mapObject(objectId, x, y, z) {
  return {
    getId: () => objectId,
    getLocation: () => new core.Location(x, y, z),
    getFace: () => 0,
    getType: () => 10,
  };
}

/** A ladders:climb request for the object standing at that tile. */
function climbRequest(p, objectId, x, y, z, clickType = 1) {
  return {
    player: p, objectId, clickType, handled: false,
    object: mapObject(objectId, x, y, z),
  };
}

/** The climbs the quest hands to the Ladders plugin. */
function captureClimbs(h) {
  const climbs = [];
  h.api.onCustomEvent('ladders:climbUp', request => climbs.push({ direction: 'up', ...request }));
  h.api.onCustomEvent('ladders:climbDown', request => climbs.push({ direction: 'down', ...request }));
  return climbs;
}

/** Whether the imported transcript has this exact spoken line (a matched line must exist). */
function transcriptLine(text) {
  const pages = require('../data/definitions/npc-dialogues.json');
  return JSON.stringify(pages['Monkey Madness I']).includes(JSON.stringify(text));
}

/** The game clock, which only `ticks` moves. */
let cycle = 0;
/** Runs the game's scheduled tasks (fades, trips, cutscene steps) for this many ticks. */
function ticks(count) {
  for (let i = 0; i < count; i++) {
    cycle++;
    core.TaskManager.process();
  }
}

/**
 * Plays out a step that holds the conversation (a faded trip, a cutscene): its `wait` runs, the game
 * ticks on, and the conversation is resumed. Returns whether it was.
 */
function settle(event, count = 40) {
  let resumed = !event.wait;
  // Resumed, the conversation runs on to its end here, which is what lets a cutscene close.
  event.wait?.(() => { resumed = true; event.player.getDialogueManager().reset(); });
  ticks(count);
  return resumed;
}

/** A transcript action, played out. */
function act(h, p, npcId, stepId, count) {
  const event = h.action(p, npcId, stepId);
  settle(event, count);
  return event;
}

/** Says the line and continues past it, which is when live moves the quest on. */
function said(h, p, npcId, text) {
  const event = h.line(p, npcId, text);
  event.after?.();
  return event;
}

/** The squad the sigil musters (Battle.MonkeyMadnessI.js SQUAD). */
const SQUAD_SIZE = require('../plugins/quests/monkeymadnessi/Battle.MonkeyMadnessI')._test.SQUAD.length;

/**
 * The sigil's "Yes": the shake, the teleport into the arena and the squad, 32 ticks on
 * (capture local 1003132), then Garkor's line resumes the conversation.
 */
function summonSquad(h, p) {
  const event = h.action(p, N.GARKOR, 'HCYL75');
  assert.equal(typeof event.wait, 'function', 'the sigil waits for its teleport');
  let resumed = false;
  event.wait(() => { resumed = true; });
  ticks(32);
  assert.equal(resumed, true, 'the conversation carries on once the squad is there');
  assert.deepEqual(here(p), [2702, 9173, 1], 'the sigil lands the player in the arena');
}

/** Continues the open conversation to its end. */
function continueDialogue(p) {
  let guard = 100;
  while (p.manager.getCurrent() && guard-- > 0) p.manager.advance();
}

/** The player's tile. */
const here = p => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];

/** The imported transcript's Monkey Madness I line that starts so (one must exist). */
function transcriptLineStarting(start) {
  const found = [];
  const walk = value => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') {
      const text = typeof value.player === 'string' ? value.player : value.speaker ? value.text : null;
      if (typeof text === 'string' && text.startsWith(start)) found.push(text);
      Object.values(value).forEach(walk);
    }
  };
  walk(require('../data/definitions/npc-dialogues.json')['Monkey Madness I']);
  assert.ok(found.length > 0, `the transcript has a line starting "${start}"`);
  return found[0];
}

/** mm_main as the client last saw it. */
const MM_MAIN = 365;

/** The tile a climb lands on. */
function tile(climb) {
  const destination = climb?.destination;
  return destination ? [destination.getX(), destination.getY(), destination.getZ()] : null;
}

test('Monkey Madness I: stage 0 route reaches completion and grants the reward once', () => {
  const { h, p } = monkeyMadness();
  const STAGE = {
    started: 1, shipyard: 2, orders: 3, daero: 4, reinitialised: 5,
    crash: 6, atoll: 7, chapters: 8, complete: 9, training: 10,
  };

  // Fresh stage 0: the transcript's start hook and its seal message.
  h.emit('npc-dialogue:hook', { player: p, npcId: N.KING_NARNODE_SHAREEN, hook: 'quest:monkey-madness-i:start' });
  assert.equal(h.quest.getStage(p), STAGE.started);
  h.action(p, N.KING_NARNODE_SHAREEN, 'AT80aC');
  assert.equal(p.inventory.getAmount(I.GNOME_ROYAL_SEAL), 1);

  // Shipyard: selectors are read-only; the canonical final lines set progress.
  assert.equal(h.variant(p, N.G_L_O_CARANOCK).variant, 'chapter-1-talking-to-g-l-o-caranock');
  assert.equal(h.quest.getStage(p), STAGE.started);
  assert.equal(p.varbits.get(122) ?? 0, 0, 'opening Caranock does not advance Quest Helper');
  // Live moves mm_caranock 1-3 as the player continues past these lines (capture local 1003132).
  const caranockLines = ['He was plotting to start a war', 'They were to oversee the decommission', 'Decommission the shipyard ...'];
  for (const start of caranockLines) said(h, p, N.G_L_O_CARANOCK, transcriptLineStarting(start));
  said(h, p, N.G_L_O_CARANOCK, 'I shall see personally to the decommission. You should report to the King immediately.');
  assert.equal(h.quest.getStage(p), STAGE.shipyard);
  assert.equal(p.varbits.get(122), 3, 'Quest Helper sees the Caranock conversation');
  assert.equal(h.variant(p, N.KING_NARNODE_SHAREEN).variant, 'chapter-1-returning-to-king-narnode');
  assert.equal(h.quest.getStage(p), STAGE.shipyard, 'opening Narnode does not advance the quest');
  assert.equal(p.varbits.get(121), 3, 'opening Narnode leaves mm_narnode where the seal put it (capture: narnode 3)');
  // The report moves mm_narnode 4-6 by its lines and 7 as Narnode writes (capture local 1003132).
  for (const start of ['Hello. I investigated the shipyard.', 'The name sounds a little familiar', 'Never mind that - did you find anything out']) {
    said(h, p, N.KING_NARNODE_SHAREEN, transcriptLineStarting(start));
  }
  h.action(p, N.KING_NARNODE_SHAREEN, '69IlCI');
  h.action(p, N.KING_NARNODE_SHAREEN, '1b-5vN');
  assert.equal(h.quest.getStage(p), STAGE.orders);
  assert.equal(p.varbits.get(121), 7, 'Quest Helper sees the report to Narnode');
  assert.equal(p.inventory.getAmount(I.NARNODES_ORDERS), 1);

  // Daero takes the orders, blindfolds the player, and the hangar introduces the puzzle.
  assert.equal(h.variant(p, N.DAERO).variant, 'chapter-1-speaking-to-daero');
  h.action(p, N.DAERO, 'S_fRY7');
  assert.equal(h.quest.getStage(p), STAGE.daero);
  assert.equal(p.inventory.getAmount(I.NARNODES_ORDERS), 0);
  assert.equal(settle(h.action(p, N.DAERO, 'XnjEtK')), true, 'the blindfolded trip resumes the conversation');
  assert.deepEqual(here(p), [2393, 9892, 0], 'blindfolded into the hangar (capture local 1003132)');
  assert.equal(h.variant(p, N.DAERO).variant, 'chapter-1-the-underground-hangar-speaking-to-daero-in-the-underground-hangar');
  // Daero sets the task in the hangar: mm_daero 5, which the panel waits for.
  said(h, p, N.DAERO, transcriptLineStarting('Very well. Notify me when you have managed'));
  assert.equal(p.varbits.get(123), 5);

  // The panel opens Waydar's sliding puzzle; the stage moves when its last piece slides home. The scramble is
  // fixed (Math.random = 0 takes each first neighbour) so the way back is known; the real board is not recorded.
  const randomBefore = Math.random;
  Math.random = () => 0;
  const panel = h.object(p, O.REINITIALISATION_PANEL, 'Operate');
  Math.random = randomBefore;
  assert.equal(panel.handled, true);
  assert.equal(h.quest.getStage(p), STAGE.daero, 'operating the panel only opens the puzzle');
  const { neighbours, slide, solvedBoard } = require('../plugins/treasuretrails/trails/Puzzle.TreasureTrails');
  // The blank walks slot 24 -> p1 -> ... -> pn; the way back clicks p(n-1) ... slot 24.
  const walk = solvedBoard(), visited = [24];
  for (let i = 0; i < 101; i++) { const at = neighbours(walk.indexOf(-1))[0]; visited.push(at); slide(walk, at); }
  const way = visited.slice(0, -1);
  const pieces = core.CacheDefinitions.getComponentId('trail_slidepuzzle:pieces');
  for (const slot of way.reverse()) {
    (h.hooks.onInterfaceActionButton ?? []).forEach(fn => fn({ player: p, buttonId: pieces, action: 0, slot, handled: false }));
  }
  assert.equal(h.quest.getStage(p), STAGE.reinitialised);
  // The gliders unfold (a scene of its own) and the player is left in the opened hangar.
  ticks(32);
  assert.equal(p.varbits.get(123), 6, 'the gliders unfold once the puzzle is solved');
  assert.deepEqual(here(p), [2649, 4507, 0]);
  assert.equal(h.variant(p, N.DAERO).variant, 'chapter-1-the-underground-hangar-speaking-to-daero-in-the-underground-hangar-after-the-puzzle-is-complete');
  assert.equal(p.varbits.get(123), 6, 'opening the post-puzzle dialogue does not mark it complete');
  said(h, p, N.DAERO, transcriptLineStarting('You are clearly a human of many talents.'));
  assert.equal(p.varbits.get(123), 7);
  assert.equal(h.variant(p, N.WAYDAR).variant, 'chapter-1-speaking-to-waydar-after-solving-the-puzzle-travelling-with-waydar');
  said(h, p, N.WAYDAR, "Yes, let's go.");
  said(h, p, N.WAYDAR, 'As you wish.');
  ticks(8);
  assert.equal(h.quest.getStage(p), STAGE.crash);
  assert.deepEqual(here(p), [2893, 2727, 0], 'Waydar crashes on Crash Island');

  // Crash Island: Waydar persuades Lumdo; Lumdo rows to the atoll.
  assert.equal(h.variant(p, N.WAYDAR).variant, 'chapter-1-landing-on-crash-island-speaking-to-waydar-on-crash-island');
  said(h, p, N.WAYDAR, transcriptLineStarting('I am not sure. We appear to have landed'));
  assert.equal(p.varbits.get(124), 1, 'mm_waydar 1 (capture: "waydar 1")');
  assert.equal(h.variant(p, N.WAYDAR).variant, 'chapter-1-landing-on-crash-island-returning-to-waydar-on-crash-island');
  assert.equal(p.configs.get(MM_MAIN), 2, 'chapter 1 is mm_main 1-2 on the wire');
  // "Meanwhile, far away in Karamja...": the chapter 2 cutscene, then the player stands where they were.
  const crashIsland = here(p);
  act(h, p, N.WAYDAR, '7EU-SF');
  assert.equal(h.quest.getStage(p), STAGE.atoll);
  assert.deepEqual(here(p), crashIsland, 'the cutscene lands the player where they stood');
  assert.equal(p.configs.get(MM_MAIN), 3, 'Quest Helper keys chapter 2 on mm_main 3');
  assert.equal(p.varbits.get(125), 3);
  assert.equal(h.variant(p, N.LUMDO_3).variant, 'chapter-2-talking-to-lumbo-on-crash-island');
  said(h, p, N.LUMDO_3, 'As you wish.');
  ticks(10);
  assert.deepEqual(here(p), [2802, 2707, 0], 'Lumdo rows to the atoll');

  // The west valley jails a human; the cell door opens by picking its lock (Math.random fixes the
  // cell tile and a lock that gives).
  const randomJail = Math.random;
  try {
    Math.random = () => 0;
    p.moveTo(new core.Location(2721, 2746, 0));
    h.zone(p);
    ticks(16);
    p.manager.reset();
    assert.deepEqual(here(p), [2772, 2794, 0], 'knocked out and carried to the cell');
    assert.equal(p.getAttribute('quest.monkey_madness_i.jail-count'), 1);
    Math.random = () => 0.99;
    const pick = { player: p, objectId: O.JAIL_DOOR, clickType: 1, location: { x: 2771, y: 2795, z: 0 },
      definition: { getActions: () => ['Pick-lock'] }, handled: false };
    (h.hooks.onObjectInteraction ?? []).forEach(fn => fn(pick));
    ticks(8);
  } finally {
    Math.random = randomJail;
  }
  assert.deepEqual(here(p), [2771, 2796, 0], 'out of the cell');

  // Garkor and the amulet parts.
  assert.equal(h.variant(p, N.GARKOR).variant, 'chapter-2-talking-to-garkor');
  assert.equal(p.varbits.get(126) ?? 0, 0, 'opening Garkor does not advance Quest Helper');
  assert.equal(p.getAttribute('quest.monkey_madness_i.garkor-asked'), undefined);
  for (const start of ['Awowogei?', 'Yes, but -']) said(h, p, N.GARKOR, transcriptLineStarting(start));
  said(h, p, N.GARKOR, 'Just go and find my squad mage, human.');
  assert.equal(p.varbits.get(126), 2, 'Quest Helper sees Garkor first spoken to');
  assert.equal(p.getAttribute('quest.monkey_madness_i.garkor-asked'), true);
  // Each crate says it is searched and shows what it holds three ticks later.
  h.object(p, O.CRATE_43, 'Search');
  ticks(3);
  p.manager.reset();
  h.action(p, N.ZOOKNOCK, '7qrIPj');
  assert.equal(p.inventory.getAmount(I.MONKEY_DENTURES), 1);
  h.object(p, O.CRATE_42, 'Search');
  ticks(3);
  p.manager.reset();
  // Into the hole under the crate as the box is continued: a faded trip, safe on this roll.
  const randomHole = Math.random;
  Math.random = () => 0;
  try {
    h.action(p, N.ZOOKNOCK, 'D5FkX-').after();
  } finally {
    Math.random = randomHole;
  }
  ticks(10);
  assert.deepEqual(here(p), [2802, 9167, 0], 'the hole drops into the mould room');
  assert.equal(p.endedAnimation, 1407, 'the safe landing ends');
  h.object(p, O.CRATE_52, 'Search');
  ticks(3);
  p.manager.reset();
  h.action(p, N.ZOOKNOCK, 'K1x01y');
  assert.equal(p.inventory.getAmount(I.MAMULET_MOULD), 1);

  // Zooknock: first talk, then the three amulet parts in either order.
  assert.equal(h.variant(p, N.ZOOKNOCK_3).variant, 'chapter-2-talking-to-zooknock');
  assert.equal(p.varbits.get(127) ?? 0, 0, 'opening Zooknock does not advance Quest Helper');
  assert.equal(p.getAttribute('quest.monkey_madness_i.zooknock-met'), undefined);
  // mm_zooknock 1-5 move with these lines (capture local 1003132: "zooknock 1" ... "zooknock 5").
  said(h, p, N.ZOOKNOCK_3,
    'I am Zooknock, the 10th squad mage. These are Bunkwicket and Waymottin, two of our finest sappers. I assume you will want to know how we got here?');
  assert.equal(p.getAttribute('quest.monkey_madness_i.zooknock-met'), true);
  for (const start of ['Waydar ordered him to leave his post', 'We have considered this, but every entrance',
    'But why a human? Why me?', 'Similarly, the transformation spell should be']) {
    said(h, p, N.ZOOKNOCK_3, transcriptLineStarting(start));
  }
  assert.equal(p.varbits.get(127), 5, 'Quest Helper advances after the Garkor/Zooknock conversation');
  p.inventory.adds(I.GOLD_BAR, 1);
  // Item-on-NPC starts the transcript, whose message steps run the real
  // hand-over handler (the same code a live dialogue reaches) as it is played.
  h.itemOnNpc(p, N.ZOOKNOCK_3, I.MONKEY_DENTURES);
  continueDialogue(p);
  assert.equal(p.getAttribute('quest.monkey_madness_i.dentures-given'), true);
  assert.equal(p.inventory.getAmount(I.MONKEY_DENTURES), 0);
  h.itemOnNpc(p, N.ZOOKNOCK_3, I.MAMULET_MOULD);
  continueDialogue(p);
  assert.equal(p.getAttribute('quest.monkey_madness_i.mould-given'), true);
  assert.equal(p.inventory.getAmount(I.MAMULET_MOULD), 0);
  assert.equal(h.condition(p, N.ZOOKNOCK_3, 'aH18LQ'), false,
    'the branch is not ready until the gold-bar handover message runs');
  h.itemOnNpc(p, N.ZOOKNOCK_3, I.GOLD_BAR);
  assert.equal(p.inventory.getAmount(I.GOLD_BAR), 0);
  assert.equal(h.condition(p, N.ZOOKNOCK_3, 'aH18LQ'), true,
    'the transcript checks the all-items-given condition after FYkajk consumes the bar');
  // The last part is followed by the spell, which returns the enchanted bar and the mould (URF9yW).
  for (let i = 0; i < 20 && p.manager.getCurrent()?.getText; i++) p.manager.advance();
  assert.equal(p.inventory.getAmount(I.ENCHANTED_BAR), 0, 'Zooknock casts for four ticks first');
  ticks(5);
  continueDialogue(p);
  assert.equal(p.inventory.getAmount(I.ENCHANTED_BAR), 1);
  assert.equal(p.inventory.getAmount(I.MAMULET_MOULD), 1);
  h.action(p, N.ZOOKNOCK_3, 'URF9yW');
  assert.equal(p.inventory.getAmount(I.ENCHANTED_BAR), 1, 'the spell is not cast twice');

  // Temple trapdoor, wall of flame, then string the amulet and climb out.
  const climbs = captureClimbs(h);
  p.moveTo(new core.Location(2807, 2784, 0)); // teleport out to resupply, as the source route does
  h.object(p, O.TRAPDOOR_20, 'Open');
  ticks(3);
  assert.deepEqual(here(p), [2807, 2784, 0], 'opening the trapdoor goes nowhere (capture local 1003132)');
  const trapdoorClimb = climbRequest(p, O.TRAPDOOR_21, 2807, 2785, 0); // the open object's Climb-down
  h.emit('ladders:climb', trapdoorClimb);
  assert.equal(trapdoorClimb.handled, true);
  ticks(6);
  assert.deepEqual(here(p), [2807, 9201, 0], 'the open trapdoor drops the player into the temple dungeon');
  p.inventory.adds(I.BALL_OF_WOOL, 1);
  h.itemOnObject(p, I.ENCHANTED_BAR, O.WALL_OF_FLAME);
  assert.equal(p.inventory.getAmount(I.ENCHANTED_BAR), 0);
  assert.equal(p.inventory.getAmount(I.MSPEAK_AMULET_2), 1);
  h.itemOnItem(p, I.BALL_OF_WOOL, I.MSPEAK_AMULET_2);
  assert.equal(p.inventory.getAmount(I.MSPEAK_AMULET), 1);
  const templeClimb = climbRequest(p, O.CLIMBING_ROPE_7, 2808, 9201, 0);
  h.emit('ladders:climb', templeClimb);
  assert.equal(templeClimb.handled, true);
  assert.deepEqual(tile(climbs.at(-1)), [2807, 2784, 0], 'the rope climbs up to the temple surface');

  // Monkey child: five bananas, then the talisman after the source wait. He only understands a
  // player wearing the monkeyspeak amulet.
  p.inventory.deleteNumber(I.MSPEAK_AMULET, 1);
  equip(p, core.Equipment.AMULET_SLOT, I.MSPEAK_AMULET);
  p.inventory.adds(I.BANANA, 5);
  h.variant(p, N.MONKEY_CHILD);
  h.choice(p, N.MONKEY_CHILD, "Well I'll be a monkey's uncle!");
  h.choice(p, N.MONKEY_CHILD, 'How many bananas did Aunty want?');
  h.action(p, N.MONKEY_CHILD, 'QOZti5');
  assert.equal(p.inventory.getAmount(I.BANANA), 0);
  p.setAttribute('quest.monkey_madness_i.child-bananas-at', Date.now() - 60000); // elapsed aunt round
  assert.equal(h.variant(p, N.MONKEY_CHILD).variant, 'chapter-2-monkey-talisman-talking-to-the-monkey-child-after-he-receives-the-toy');
  h.action(p, N.MONKEY_CHILD, '795Rk5');
  assert.equal(p.inventory.getAmount(I.MONKEY_TALISMAN), 1);

  // Tunnel content id 7170 handles the initial exchange; 1442 is the arena actor.
  p.inventory.adds(I.MONKEY_BONES, 1);
  h.itemOnNpc(p, N.ZOOKNOCK_3, I.MONKEY_TALISMAN);
  h.action(p, N.ZOOKNOCK_3, 'RiFs2s');
  h.itemOnNpc(p, N.ZOOKNOCK_3, I.MONKEY_BONES);
  said(h, p, N.ZOOKNOCK_3, transcriptLineStarting('Bear with me human'));
  assert.equal(p.inventory.getAmount(I.KARAMJAN_MONKEY_GREEGREE), 0, 'Zooknock casts for four ticks first');
  ticks(4);
  h.action(p, N.ZOOKNOCK_3, '-wRWky');
  assert.equal(p.inventory.getAmount(I.MONKEY_TALISMAN), 0);
  assert.equal(p.inventory.getAmount(I.MONKEY_BONES), 0);
  assert.equal(p.inventory.getAmount(I.KARAMJAN_MONKEY_GREEGREE), 0, 'the box only shows it');
  // hOYpYN is chapter 3's cutscene ("Meanwhile, somewhere far below the Ape Atoll..."); the chapter
  // starts as its curtain falls.
  const chapterThree = h.action(p, N.ZOOKNOCK_3, 'hOYpYN');
  assert.equal(h.quest.getStage(p), STAGE.atoll, 'the initial scene is not complete before its cutscene ends');
  // A repeated hand-back during the unfinished scene cannot charge or grant again.
  h.action(p, N.ZOOKNOCK_3, '-wRWky');
  assert.equal(p.inventory.getAmount(I.KARAMJAN_MONKEY_GREEGREE), 0);
  assert.equal(settle(chapterThree), true);
  assert.equal(p.inventory.getAmount(I.KARAMJAN_MONKEY_GREEGREE), 1, 'it comes with the landing');
  assert.equal(h.quest.getStage(p), STAGE.chapters);
  assert.equal(p.configs.get(MM_MAIN), 4, 'Quest Helper keys the zoo trip on mm_main 4');
  assert.equal(p.varbits.get(127), 6, 'capture: "main 4", "zooknock 6"');
  settle(h.action(p, N.ZOOKNOCK_3, 'hOYpYN'));
  assert.equal(h.quest.getStage(p), STAGE.chapters, 'replaying the chapter scene does not advance again');
  assert.equal(p.inventory.getAmount(I.KARAMJAN_MONKEY_GREEGREE), 1);
  equip(p, core.Equipment.WEAPON_SLOT, I.KARAMJAN_MONKEY_GREEGREE);

  // Ardougne Zoo: talk the minder as a monkey, take a monkey, then leave.
  // Same distinct outside/pen fixtures as the real-packet minder-cage test.
  // The tiles are capture local 1003132's: the pen, and where the Minder lets the human out.
  const zooOutside = new core.Location(2596, 3276, 0);
  const zooPen = new core.Location(2604, 3281, 0);
  const zooExit = new core.Location(2612, 3284, 0);
  p.moveTo(zooOutside);
  h.npc(p, N.MONKEY_MINDER);
  assert.notEqual(p.getAttribute('quest.monkey_madness_i.monkey-captured'), true,
    'starting the capture conversation does not capture the player');
  assert.ok(p.getLocation().equals(zooOutside), 'the player stays outside during the conversation');
  const minderLastLine = "I must be imagining things ... monkeys can't talk.";
  assert.ok(transcriptLine(minderLastLine), 'the exact final minder line exists in the imported transcript');
  const minderLine = h.line(p, N.MONKEY_MINDER, minderLastLine);
  assert.equal(typeof minderLine.after, 'function', 'the final line supplies the capture continuation');
  assert.notEqual(p.getAttribute('quest.monkey_madness_i.monkey-captured'), true,
    'showing the final line still waits for continuation');
  assert.ok(p.getLocation().equals(zooOutside), 'the final line has not yet moved the player');
  minderLine.after();
  p.manager.reset();
  ticks(8); // a faded trip into the pen
  assert.equal(p.getAttribute('quest.monkey_madness_i.monkey-captured'), true);
  assert.ok(p.getLocation().equals(zooPen), 'continuing past the final line places the player in the pen');
  assert.equal(h.variant(p, N.MONKEY_7).variant, 'chapter-3-talking-to-a-monkey-in-the-cage');
  said(h, p, N.MONKEY_7, 'Ook!');
  assert.equal(p.inventory.getAmount(I.MONKEY), 1, 'a monkey climbs into the backpack');
  equip(p, core.Equipment.WEAPON_SLOT, -1);
  assert.equal(h.npc(p, N.MONKEY_MINDER).handled, true, 'a human in the pen gets the escape conversation');
  said(h, p, N.MONKEY_MINDER, "Well, don't worry. We'll have you out of there shortly.");
  p.manager.reset();
  ticks(10);
  assert.equal(p.getAttribute('quest.monkey_madness_i.monkey-captured'), false);
  assert.ok(p.getLocation().equals(zooExit), 'the Minder lets the human out');

  // Disguise: Garkor, the guard, Kruk's teleport, Awowogei, then the sigil.
  equip(p, core.Equipment.WEAPON_SLOT, I.KARAMJAN_MONKEY_GREEGREE);
  assert.equal(h.variant(p, N.GARKOR).variant, 'chapter-3-talking-to-garkor-while-disguised');
  assert.equal(p.varbits.get(126), 2, 'opening the disguise dialogue does not advance Quest Helper');
  said(h, p, N.GARKOR, transcriptLineStarting('And by happy coincidence you appear'));
  said(h, p, N.GARKOR,
    'I need you now to seek audience with Awowogei. Claim you are an envoy from the monkeys of Karamja and are seeking an alliance.');
  assert.equal(p.varbits.get(126), 4, 'Quest Helper sees Garkor spoken to while disguised (capture: "garkor 4")');
  assert.equal(h.variant(p, N.GARKOR).variant, 'chapter-3-talking-to-garkor-again-after-showing-him-a-karamjam-monkey-disguise');
  assert.equal(h.variant(p, N.ELDER_GUARD).variant, 'chapter-3-talking-to-an-elder-guard');
  const bridgeClimb = climbRequest(p, O.BAMBOO_LADDER_7, 2729, 2766, 2);
  h.emit('ladders:climb', bridgeClimb);
  assert.equal(bridgeClimb.handled, true);
  assert.deepEqual(tile(climbs.at(-1)), [2730, 2766, 0], 'the watchtower ladder comes down next to Kruk');
  assert.equal(h.variant(p, N.KRUK).variant, 'chapter-3-talking-to-kruk');
  act(h, p, N.KRUK, 'AhUbiz');
  assert.deepEqual(here(p), [2802, 2762, 0], 'Kruk escorts the envoy to the throne room');
  assert.ok(p.messages.includes('Kruk escorts you to Awowogei.'));
  // Awowogei is scenery: his throne starts each audience, and his lines move the quest on.
  const AWOWOGEI = N.AWOWOGEI_3; // the throne's chathead
  h.object(p, O.AWOWOGEI, 'Talk-to');
  p.manager.reset();
  said(h, p, AWOWOGEI, 'Very well. I will be back later, with one of the captives.');
  assert.equal(p.getAttribute('quest.monkey_madness_i.awowogei-met'), true);
  h.object(p, O.AWOWOGEI, 'Talk-to');
  p.manager.reset();
  said(h, p, AWOWOGEI, 'Yes, I have.');
  assert.equal(p.getAttribute('quest.monkey_madness_i.monkey-delivered'), true);
  assert.equal(p.inventory.getAmount(I.MONKEY), 0);
  assert.equal(p.configs.get(MM_MAIN), 4, 'mm_main stays 4 until Garkor\'s chapter 4 cutscene');
  assert.equal(h.variant(p, N.GARKOR).variant, 'chapter-3-returning-to-garkor');
  act(h, p, N.GARKOR, 'NP0anE');
  assert.equal(p.configs.get(MM_MAIN), 5, 'Quest Helper keys the sigil on mm_main 5');
  assert.equal(p.varbits.get(126), 5, 'capture: "main 5", "garkor 5"');
  assert.equal(h.variant(p, N.GARKOR).variant, 'chapter-4');
  said(h, p, N.GARKOR, transcriptLineStarting('It is these sigils that identify us'));
  h.action(p, N.GARKOR, '1ZViOR');
  assert.equal(p.varbits.get(126), 6, 'Quest Helper sees the squad sigil handover');
  assert.equal(p.inventory.getAmount(I._10TH_SQUAD_SIGIL), 1);

  // Sigil: the squad and the owner-only demon, the fight, Zooknock's way out.
  summonSquad(h, p);
  assert.equal(h.condition(p, N.GARKOR, 'VcMNHp'), true, 'the first wear plays "the final battle begins!"');
  said(h, p, N.GARKOR, 'Ready yourself, human: the final battle begins!');
  const demon = h.npcs.find(npc => npc.getId() === N.JUNGLE_DEMON);
  assert.ok(demon, 'owner-only Jungle Demon spawned');
  assert.equal(demon.getOwner(), p);
  const squad = h.npcs.filter(npc => !npc.removed && npc.getId() !== N.JUNGLE_DEMON && npc.getOwner() === p
    && npc.getLocation().getZ() === 1);
  assert.equal(squad.length, SQUAD_SIZE, 'the squad is summoned with the player');
  assert.equal(p.getLocation().getZ(), 1);
  assert.equal(h.variant(p, N.ZOOKNOCK).variant, 'chapter-4-talking-to-garkor-or-zooknock-during-the-final-battle');
  h.death(demon, p);
  assert.equal(p.getAttribute('quest.monkey_madness_i.demon-killed'), true);
  assert.equal(p.configs.get(MM_MAIN), 6, 'Quest Helper keys the return to Narnode on mm_main 6');
  assert.equal(h.variant(p, N.GARKOR).variant, 'chapter-4-talking-to-garkor-after-killing-the-jungle-demon');
  const stays = squad.filter(npc => !npc.removed).map(npc => npc.getId()).sort((a, b) => a - b);
  assert.deepEqual(stays, [N.GARKOR, N.ZOOKNOCK], 'only Garkor and Zooknock stay once it is dead');
  assert.equal(h.variant(p, N.ZOOKNOCK).variant, 'chapter-4-talking-to-zooknock');
  act(h, p, N.ZOOKNOCK, '44E_SM');
  assert.deepEqual(here(p), [2712, 2777, 0], 'Zooknock teleports the player out of the arena');
  assert.ok(squad.every(npc => npc.removed), 'the arena NPCs are removed with the player gone');
  assert.equal(h.variant(p, N.KING_NARNODE_SHAREEN).variant, 'chapter-4-returning-to-king-narnode');
  h.action(p, N.KING_NARNODE_SHAREEN, 'iKXnuQ');
  assert.equal(h.quest.getStage(p), STAGE.complete);
  assert.equal(p.configs.get(MM_MAIN), 9);
  assert.equal(p.inventory.getAmount(I.COINS), 10000);
  assert.equal(p.inventory.getAmount(I.DIAMOND), 3);
  assert.ok(p.messages.some(text => text.includes('Congratulations')));

  p.varbits.clear();
  (h.hooks.onPlayerLogin ?? []).forEach(fn => fn({ player: p }));
  assert.deepEqual([121, 122, 126, 127].map(id => p.varbits.get(id)), [7, 3, 6, 6],
    'login restores the Quest Helper milestones from persisted quest state');

  // Repeating the completion action must not grant a second reward.
  h.action(p, N.KING_NARNODE_SHAREEN, 'iKXnuQ');
  assert.equal(p.inventory.getAmount(I.COINS), 10000);
  assert.equal(p.inventory.getAmount(I.DIAMOND), 3);

  // Post-quest Daero training is once only.
  h.action(p, N.DAERO, 'KpGxV1');
  assert.equal(h.quest.getStage(p), STAGE.training);
  assert.equal(p.xp.length, 4);
  h.action(p, N.DAERO, '2R3K5Y');
  assert.equal(p.xp.length, 4, 'training cannot be claimed twice');
});

test('Monkey Madness I recovery: lost seal and lost orders are reissued, Waymottin replaces a lost sigil', () => {
  const { h, p } = monkeyMadness();
  h.quest.setStage(p, 2);
  // A lost seal has its own section, whose only step is the start page's seal box (no start question).
  assert.equal(h.variant(p, N.KING_NARNODE_SHAREEN).variant, 'chapter-1-talking-to-king-narnode-after-losing-the-royal-seal');
  assert.deepEqual(h.action(p, N.KING_NARNODE_SHAREEN, 'jVSc3d').steps.map(step => step.id), ['AT80aC']);
  h.action(p, N.KING_NARNODE_SHAREEN, 'AT80aC');
  assert.equal(p.inventory.getAmount(I.GNOME_ROYAL_SEAL), 1);
  assert.equal(h.variant(p, N.KING_NARNODE_SHAREEN).variant, 'chapter-1-returning-to-king-narnode');

  h.quest.setStage(p, 3);
  p.inventory.adds(I.NARNODES_ORDERS, 1);
  h.npc(p, N.KING_NARNODE_SHAREEN);
  p.inventory.deleteNumber(I.NARNODES_ORDERS, 1);
  h.npc(p, N.KING_NARNODE_SHAREEN);
  h.action(p, N.KING_NARNODE_SHAREEN, 'g-Kuxc');
  assert.equal(p.inventory.getAmount(I.NARNODES_ORDERS), 1);

  h.quest.setStage(p, 8);
  p.setAttribute('quest.monkey_madness_i.sigil-given', true);
  assert.equal(h.variant(p, N.WAYMOTTIN).variant, 'chapter-4-talking-to-waymottin-without-a-sigil');
  h.action(p, N.WAYMOTTIN, '5DPD9f');
  assert.equal(p.inventory.getAmount(I._10TH_SQUAD_SIGIL), 1);
});

test('Monkey Madness I temple: the already-open trapdoor (4880) also descends', () => {
  const { h, p } = monkeyMadness();
  const climbs = captureClimbs(h);
  h.quest.setStage(p, 7);
  p.moveTo(new core.Location(2807, 2784, 0));
  const event = h.object(p, O.TRAPDOOR_21, 'Climb-down');
  assert.equal(event.handled, true);
  // The way down is a faded trip (capture local 1003132), not a Ladders climb.
  assert.equal(climbs.length, 0);
  ticks(2);
  assert.deepEqual(here(p), [2807, 9201, 0], 'the open trapdoor drops into the temple dungeon');
  ticks(4);
});

test('Monkey Madness I login does not spawn a second Grand Tree Daero', () => {
  const { h, p } = monkeyMadness();
  const before = h.npcs.length;
  (h.hooks.onPlayerLogin ?? []).forEach(fn => fn({ player: p }));
  assert.equal(h.npcs.length, before, 'the existing npc 2020 spawn at 2484,3486 is enough');
  assert.equal(p.varbits.get(123), 0, 'login still sends the mm_daero transform varbit');
});

test('Monkey Madness I claims only its own climbs, in the direction the option names', () => {
  const { h, p } = monkeyMadness();
  const climbs = captureClimbs(h);

  // The temple trapdoor on the surface: Climb-down drops into the dungeon, as a faded trip of the quest's own.
  const trapdoor = climbRequest(p, O.TRAPDOOR_21, 2807, 2785, 0);
  h.emit('ladders:climb', trapdoor);
  assert.equal(trapdoor.handled, true);
  ticks(6);
  assert.deepEqual(here(p), [2807, 9201, 0]);
  assert.equal(climbs.length, 0, 'the trapdoor is not handed to Ladders');

  // The trapdoor's other option (Close) is not a climb.
  const close = climbRequest(p, O.TRAPDOOR_21, 2807, 2785, 0, 2);
  h.emit('ladders:climb', close);
  assert.equal(close.handled, false, 'Close is left to the Doors plugin');
  assert.equal(climbs.length, 0);

  // The temple rope in the dungeon: the bare "Climb" option leads up.
  const rope = climbRequest(p, O.CLIMBING_ROPE_7, 2808, 9201, 0);
  h.emit('ladders:climb', rope);
  assert.equal(rope.handled, true);
  assert.equal(climbs.at(-1).direction, 'up');
  assert.deepEqual(tile(climbs.at(-1)), [2807, 2784, 0]);

  // The mould-room rope in the cavern climbs up into the western building.
  const mouldRope = climbRequest(p, O.CLIMBING_ROPE_8, 2764, 9165, 0);
  h.emit('ladders:climb', mouldRope);
  assert.equal(mouldRope.handled, true);
  assert.deepEqual(tile(climbs.at(-1)), [2749, 2767, 0]);

  // The watchtower's top ladder is on the tower's upper floor and climbs down.
  const watchtower = climbRequest(p, O.BAMBOO_LADDER_7, 2729, 2766, 2);
  h.emit('ladders:climb', watchtower);
  assert.equal(watchtower.handled, true);
  assert.equal(climbs.at(-1).direction, 'down');
  assert.deepEqual(tile(climbs.at(-1)), [2730, 2766, 0]);

  // The same object id somewhere else in the world is not the quest's climb.
  const elsewhere = climbRequest(p, O.CLIMBING_ROPE_7, 2800, 2800, 0);
  h.emit('ladders:climb', elsewhere);
  assert.equal(elsewhere.handled, false, 'the claim is scoped to the object placement');
  assert.equal(climbs.length, 3);
});

test('Narnode stage and orders survive cancel/reopen through the imported transcript runner', () => {
  const { h, p } = monkeyMadness();
  h.quest.setStage(p, 2);
  p.inventory.adds(I.GNOME_ROYAL_SEAL, 1);
  const variant = h.variant(p, N.KING_NARNODE_SHAREEN).variant;
  assert.equal(variant, 'chapter-1-returning-to-king-narnode');

  assert.equal(runtime.startTranscript(h.api, p, N.KING_NARNODE_SHAREEN, 'Monkey Madness I', variant), true);
  p.manager.reset();
  assert.equal(h.quest.getStage(p), 2);
  assert.equal(p.inventory.getAmount(I.NARNODES_ORDERS), 0);
  assert.equal(p.varbits.get(121) ?? 0, 0);

  assert.equal(h.variant(p, N.KING_NARNODE_SHAREEN).variant, variant);
  assert.equal(runtime.startTranscript(h.api, p, N.KING_NARNODE_SHAREEN, 'Monkey Madness I', variant), true);
  let guard = 100;
  while (p.manager.getCurrent() && guard-- > 0) p.manager.advance();
  assert.ok(guard > 0, 'transcript runner finishes');
  assert.equal(h.quest.getStage(p), 3);
  assert.equal(p.inventory.getAmount(I.NARNODES_ORDERS), 1);
  assert.equal(p.varbits.get(121), 7);
});

test('Monkey Madness I start: The Grand Tree and Tree Gnome Village are required', () => {
  const { h, p } = monkeyMadness();
  const done = { grand_tree: false, tree_gnome_village: false };
  h.api.onCustomEvent('quest:is-complete', request => {
    if (request.key in done) request.complete = done[request.key];
  });

  h.emit('npc-dialogue:hook', { player: p, npcId: N.KING_NARNODE_SHAREEN, hook: 'quest:monkey-madness-i:start' });
  assert.equal(h.quest.getStage(p), 0, 'the quest does not start without the prerequisites');
  assert.equal(h.action(p, N.KING_NARNODE_SHAREEN, 'AT80aC').handled, true,
    'the refused handover suppresses the transcript message');
  assert.equal(p.inventory.getAmount(I.GNOME_ROYAL_SEAL), 0, 'no royal seal while the start is refused');
  assert.ok(p.messages.some(text => text.includes('The Grand Tree')));

  done.grand_tree = true;
  h.emit('npc-dialogue:hook', { player: p, npcId: N.KING_NARNODE_SHAREEN, hook: 'quest:monkey-madness-i:start' });
  assert.equal(h.quest.getStage(p), 0, 'one prerequisite is not enough');

  done.tree_gnome_village = true;
  h.emit('npc-dialogue:hook', { player: p, npcId: N.KING_NARNODE_SHAREEN, hook: 'quest:monkey-madness-i:start' });
  assert.equal(h.quest.getStage(p), 1);
  h.action(p, N.KING_NARNODE_SHAREEN, 'AT80aC');
  assert.equal(p.inventory.getAmount(I.GNOME_ROYAL_SEAL), 1);
});

test('Monkey Madness I reward: a full inventory drops the reward instead of losing it', () => {
  const { h, p } = monkeyMadness();
  for (let slot = 0; slot < 28; slot++) p.inventory.adds(1000 + slot, 1);
  assert.equal(p.inventory.isFull(), true);

  h.quest.setStage(p, 8);
  h.action(p, N.KING_NARNODE_SHAREEN, 'iKXnuQ');
  assert.equal(h.quest.getStage(p), 9);

  const dropped = p.inventory.overflow;
  const coins = dropped.filter(item => item.getId() === I.COINS)
    .reduce((sum, item) => sum + item.getAmount(), 0);
  const diamonds = dropped.filter(item => item.getId() === I.DIAMOND)
    .reduce((sum, item) => sum + item.getAmount(), 0);
  assert.equal(coins, 10000, 'the whole 10,000 coin reward is recoverable');
  assert.equal(diamonds, 3, 'the three diamonds are recoverable');
  assert.equal(p.inventory.getAmount(I.COINS), 0, 'nothing was squeezed into the full bag');

  // A second hand-in must not pay the reward twice.
  h.action(p, N.KING_NARNODE_SHAREEN, 'iKXnuQ');
  assert.equal(p.inventory.overflow.length, dropped.length, 'the reward is granted once');
});

test('MM1 yields throne object 4771 once MM2 has briefed the player; MM2 answers it, also after completion', () => {
  const calls = [];
  const originalStartTranscript = runtime.startTranscript;
  runtime.startTranscript = function (...args) {
    calls.push({ npcId: args[2], page: args[3], variant: args[4] });
    return originalStartTranscript.apply(this, args);
  };
  let h;
  try {
    h = harness(['MonkeyMadnessI', 'MonkeyMadnessII']);
  } finally {
    runtime.startTranscript = originalStartTranscript;
  }
  const mm1 = h.quests.get('monkey_madness_i');
  const mm2 = h.quests.get('monkey_madness_ii');
  assert.ok(mm1 && mm2, 'both original quest plugins are registered');
  // QuestRuntime registers its quest:is-complete answer once per process; this
  // isolated test bus answers from the real registered MM2 handle instead.
  h.api.onCustomEvent('quest:is-complete', request => {
    if (request.key === 'monkey_madness_ii') request.complete = mm2.isComplete(request.player);
  });

  // Before MM2 completion, MM1 still owns the throne object and starts its route.
  const before = player();
  mm1.setStage(before, 8);
  calls.length = 0;
  const beforeEvent = h.object(before, O.AWOWOGEI, 'Talk-to');
  assert.equal(beforeEvent.handled, true);
  // Awowogei counts as met once his "I will be back later" line is continued, so the
  // throne's own conversation starting is what MM1 owning the object shows.
  assert.ok(
    calls.some(call => call.page === 'Monkey Madness I' && call.variant === 'chapter-3-talking-to-awowogei'),
    `expected MM1's first audience, got ${JSON.stringify(calls)}`,
  );

  // After real MM2 completion the throne object plays MM2's canonical page.
  const after = player();
  mm1.setStage(after, 8);
  mm2.complete(after);
  assert.equal(mm2.isComplete(after), true);
  calls.length = 0;
  const afterEvent = h.object(after, O.AWOWOGEI, 'Talk-to');
  assert.equal(afterEvent.handled, true);
  assert.equal(after.getAttribute('quest.monkey_madness_i.awowogei-met'), undefined);
  assert.ok(
    calls.some(call => call.npcId === N.AWOWOGEI_4 && call.page === 'Awowogei' && call.variant === 'after-completing-monkey-madness-ii'),
    `expected MM2's canonical variant with its Awowogei chathead, got ${JSON.stringify(calls)}`,
  );

  // From Garkor's briefing (MM2 stage 60) the throne plays MM2's chapter II talk, not MM1's.
  const briefed = player();
  mm1.setStage(briefed, 9);
  mm2.setStage(briefed, 60);
  calls.length = 0;
  const briefedEvent = h.object(briefed, O.AWOWOGEI, 'Talk-to');
  assert.equal(briefedEvent.handled, true);
  assert.deepEqual(
    calls.map(call => [call.npcId, call.page, call.variant]),
    [[N.AWOWOGEI_4, 'Monkey Madness II', 'chapter-ii-talking-to-awowogei']],
  );
});

test('Monkey Madness I: a second sigil wear plays the "again" line', () => {
  const { h, p } = monkeyMadness();
  h.quest.setStage(p, 8);
  summonSquad(h, p);
  assert.equal(h.condition(p, N.GARKOR, 'VcMNHp'), true);
  const first = h.npcs.filter(npc => !npc.removed).length;
  assert.equal(first, SQUAD_SIZE, 'the whole squad is mustered (capture local 1003132)');
  summonSquad(h, p);
  assert.equal(h.condition(p, N.GARKOR, 'VcMNHp'), false);
  assert.equal(h.condition(p, N.GARKOR, 'pgN5Sw'), true);
  assert.equal(h.npcs.filter(npc => !npc.removed).length, SQUAD_SIZE, 'a re-wear replaces the earlier arena');
  (h.hooks.onPlayerLogout ?? []).forEach(fn => fn({ player: p }));
});

test('Monkey Madness I: a login back in the arena re-summons the squad, not a dead demon', () => {
  const { h, p } = monkeyMadness();
  h.quest.setStage(p, 8);
  summonSquad(h, p);
  h.condition(p, N.GARKOR, 'VcMNHp');
  p.setAttribute('quest.monkey_madness_i.demon-killed', true);
  (h.hooks.onPlayerLogout ?? []).forEach(fn => fn({ player: p }));
  assert.ok(h.npcs.every(npc => npc.removed), 'logout clears the arena');
  (h.hooks.onPlayerLogin ?? []).forEach(fn => fn({ player: p }));
  const live = h.npcs.filter(npc => !npc.removed).map(npc => npc.getId()).sort((a, b) => a - b);
  assert.deepEqual(live, [N.GARKOR, N.ZOOKNOCK].sort((a, b) => a - b));
  (h.hooks.onPlayerLogout ?? []).forEach(fn => fn({ player: p }));
});

test('Monkey Madness I: mm_main follows the live scale while saved stages stay', () => {
  const { h, p } = monkeyMadness();
  const wire = stage => h.quest.varpValue(stage, p);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(wire), [0, 1, 2, 2, 2, 2, 2, 3, 4, 9, 10]);
  p.setAttribute('quest.monkey_madness_i.monkey-delivered', true);
  assert.equal(wire(8), 4, 'the delivery alone keeps mm_main 4');
  // Live sends mm_main 5 with Garkor's chapter 4 cutscene (capture local 1003132: "main 5", "garkor 5").
  p.setAttribute('quest.monkey_madness_i.chapter4-seen', true);
  assert.equal(wire(8), 5);
  p.setAttribute('quest.monkey_madness_i.demon-killed', true);
  assert.equal(wire(8), 6);
});

test("Monkey Madness I: Daero's Travel in the Grand Tree returns the player to the hangar", () => {
  const { h, p } = monkeyMadness();
  const starts = [];
  h.api.onCustomEvent('npc-dialogue:start', event => starts.push(event.variant));
  h.quest.setStage(p, 7);
  p.moveTo(new core.Location(2482, 3486, 1));
  assert.equal(h.npc(p, N.DAERO_2, 'Travel').handled, true);
  assert.equal(starts.at(-1), 'chapter-1-the-underground-hangar-talking-to-daero-outside-of-the-bunker');
  p.moveTo(new core.Location(2394, 9889, 0));
  h.npc(p, N.DAERO_2, 'Travel');
  assert.equal(starts.at(-1), 'chapter-1-the-underground-hangar-selecting-travel-at-daero-when-in-the-hangar',
    'in the hangar Travel is the "how do I leave" quip');
});

test('Monkey Madness I: the Bamboo Gate crosses through its one gap', () => {
  const { h, p } = monkeyMadness();
  h.quest.setStage(p, 8);
  equip(p, core.Equipment.WEAPON_SLOT, I.KARAMJAN_MONKEY_GREEGREE); // only a monkey passes
  // The gap is x 2721 (capture local 1003132: 2721,2765 -> 2721,2767), after Kruk's word to the archers.
  p.moveTo(new core.Location(2721, 2765, 0));
  assert.equal(h.object(p, O.BAMBOO_GATE, 'Open').handled, true);
  continueDialogue(p);
  ticks(6);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2721, 2767]);
  h.object(p, O.BAMBOO_GATE_2, 'Open');
  continueDialogue(p);
  ticks(6);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2721, 2765]);
});

test('Monkey Madness I owns the temple trapdoor and denture doorway before the Doors plugin', () => {
  const { h, p } = monkeyMadness();
  const climbs = captureClimbs(h);
  h.quest.setStage(p, 7);
  p.moveTo(new core.Location(2807, 2784, 0));
  const trapdoor = { player: p, objectId: O.TRAPDOOR_20, location: { x: 2807, y: 2785, z: 0 }, handled: false };
  h.emit('door:toggle', trapdoor);
  assert.equal(trapdoor.handled, true, 'Doors would swap in the open trapdoor a tile off, out of reach');
  ticks(3);
  assert.deepEqual(here(p), [2807, 2784, 0], 'opening the trapdoor goes nowhere (capture local 1003132)');
  const open = { player: p, objectId: O.TRAPDOOR_21, location: { x: 2807, y: 2785, z: 0 }, handled: false };
  h.emit('door:toggle', open);
  assert.equal(open.handled, true);
  ticks(6);
  assert.deepEqual(here(p), [2807, 9201, 0], 'the open trapdoor drops the player into the temple dungeon');
  assert.equal(climbs.length, 0);

  p.moveTo(new core.Location(2764, 2763, 0));
  const doorway = { player: p, objectId: O.DOORWAY_7, location: { x: 2764, y: 2764, z: 0 }, handled: false };
  h.emit('door:toggle', doorway);
  assert.equal(doorway.handled, true);
  ticks(3);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2764, 2764], 'the porch walks through to the doorway tile');

  const elsewhere = { player: p, objectId: O.DOORWAY_7, location: { x: 3000, y: 3000, z: 0 }, handled: false };
  h.emit('door:toggle', elsewhere);
  assert.equal(elsewhere.handled, false, 'the same doorway id elsewhere stays with Doors');
});

test('Monkey Madness I: a caged player talks to the minder across the zoo fence', () => {
  const { h, p } = monkeyMadness();
  const route = request => { (h.hooks.onNpcRoute ?? []).forEach(fn => fn(request)); return request; };
  p.moveTo(new core.Location(2606, 3280, 0));
  assert.equal(route({ player: p, npcId: N.MONKEY_MINDER, range: 1 }).range, 1, 'not captured: normal reach');
  p.setAttribute('quest.monkey_madness_i.monkey-captured', true);
  const caged = route({ player: p, npcId: N.MONKEY_MINDER, range: 1 });
  assert.equal(caged.range, 3);
  assert.equal(caged.ignoreProjectileClip, true);
});

test('Monkey Madness I: Narnode plays the after-quest talk until Monkey Madness II starts', () => {
  const { h, p } = monkeyMadness();
  let mm2Stage = 0;
  h.api.onCustomEvent('quest:get-stage', request => {
    if (request.key === 'grand_tree') request.stage = 160;
    if (request.key === 'monkey_madness_ii') request.stage = mm2Stage;
  });
  h.quest.setStage(p, 9);
  assert.equal(h.variant(p, N.KING_NARNODE_SHAREEN).variant, 'after-monkey-madness-i');
  mm2Stage = 5;
  assert.equal(h.variant(p, N.KING_NARNODE_SHAREEN), null, 'a started Monkey Madness II owns Narnode');
});

test('Monkey Madness I: a human is jailed on every approach; Lumo counts the catches', () => {
  // The plugin takes startTranscript from the runtime as it registers; record what the gnomes say.
  const starts = [], boxes = [];
  const originalStartTranscript = runtime.startTranscript;
  runtime.startTranscript = function (api, player, npcId, page, variant, select, ...rest) {
    starts.push(variant);
    const raw = require('../data/definitions/npc-dialogues.json')[page]?.variants?.[variant] ?? [];
    const steps = typeof select === 'function' ? select(raw) : raw;
    boxes.push(steps.filter(step => step.type === 'message').map(step => step.text));
    return originalStartTranscript.call(this, api, player, npcId, page, variant, select, ...rest);
  };
  let built;
  try {
    built = monkeyMadness();
  } finally {
    runtime.startTranscript = originalStartTranscript;
  }
  const { h, p } = built;
  let mm2Complete = false;
  h.api.onCustomEvent('quest:is-complete', request => {
    if (request.key === 'monkey_madness_ii') request.complete = mm2Complete;
  });
  h.quest.setStage(p, 7);
  // The knock-out lands the player on one of the cell's recorded tiles 7 ticks on and wakes them on
  // tick 15 (capture local 1003132); the tile is Math.random's, fixed here to the first.
  const random = Math.random;
  Math.random = () => 0;
  const atCell = () => p.getLocation().getX() === 2772 && p.getLocation().getY() === 2794;
  const knockedOut = () => { ticks(16); p.manager.reset(); };
  const valley = new core.Location(2721, 2746, 0); // the west valley below the Bamboo Gate

  try {
    p.moveTo(valley);
    h.zone(p);
    knockedOut();
    assert.ok(atCell(), 'the first approach jails the player');
    assert.equal(starts.at(-1), 'chapter-2-approaching-the-bamboo-gate', 'the gnomes welcome a newcomer');
    assert.deepEqual(boxes.at(-1), ['You have been hit by poisoned arrows and knocked out!'], 'the arrows box comes first');
    // The lock gives (a roll over its one-in-five fail chance), then the player walks through the door.
    const pick = { player: p, objectId: O.JAIL_DOOR, clickType: 1, location: { x: 2771, y: 2795, z: 0 },
      definition: { getActions: () => ['Pick-lock'] }, handled: false };
    Math.random = () => 0.99;
    (h.hooks.onObjectInteraction ?? []).forEach(fn => fn(pick));
    ticks(8);
    Math.random = () => 0;
    assert.ok(p.messages.includes('You manage to pick the lock.'));
    assert.deepEqual(here(p), [2771, 2796, 0], 'out of the cell');
    p.moveTo(valley);
    h.zone(p);
    knockedOut();
    assert.ok(atCell(), 'so does every later one (wiki: "placed in the jail cell again")');
    assert.equal(p.getAttribute('quest.monkey_madness_i.jail-count'), 2);
    assert.equal(starts.at(-1), 'chapter-2-getting-sent-back-to-jail');

    p.moveTo(new core.Location(2721, 2765, 0));
    h.object(p, O.BAMBOO_GATE_2, 'Open');
    knockedOut();
    assert.ok(atCell(), 'a human opening the Bamboo Gate is shot down too');
    assert.equal(p.getAttribute('quest.monkey_madness_i.jail-count'), 3);

    p.setAttribute('quest.monkey_madness_i.jail-count', 9);
    assert.equal(h.condition(p, N.LUMO_3, 'rpSCo_'), false);
    p.moveTo(valley);
    h.zone(p);
    knockedOut();
    assert.equal(h.condition(p, N.LUMO_3, 'rpSCo_'), true, 'the tenth catch plays "ten times now"');
    assert.equal(h.condition(p, N.LUMO_3, '2JIjG3'), false);

    p.setAttribute('quest.monkey_madness_i.jail-count', 100);
    h.action(p, N.LUMO_3, 'rB_S-V');
    assert.equal(p.inventory.getAmount(I.STUFFED_MONKEY), 1, 'Lumo throws the stuffed monkey');

    equip(p, core.Equipment.WEAPON_SLOT, I.KARAMJAN_MONKEY_GREEGREE);
    p.moveTo(new core.Location(2720, 2750, 0));
    h.zone(p);
    ticks(16);
    assert.equal(p.getLocation().getY(), 2750, 'monkey form walks past the archers');
    equip(p, core.Equipment.WEAPON_SLOT, -1);
    // The archers still shoot a human after this quest; Monkey Madness II ends that (the Bamboo Gate's
    // "after the quest's sequel" path).
    h.quest.setStage(p, 9);
    h.zone(p);
    knockedOut();
    assert.ok(atCell(), 'a human is still shot down after this quest');
    p.moveTo(new core.Location(2720, 2750, 0));
    mm2Complete = true;
    h.zone(p);
    ticks(16);
    assert.equal(p.getLocation().getY(), 2750, 'no jail once Monkey Madness II is complete');
  } finally {
    Math.random = random;
  }
});

test('Monkey Madness I: the sent-back page is a random block plus the catch-count conditions', () => {
  // The plugin plays either one count condition (by id) or the random block; that only
  // holds while the export keeps this shape.
  const pages = require('../data/definitions/npc-dialogues.json');
  const page = pages['Monkey Madness I'].variants['chapter-2-getting-sent-back-to-jail'];
  assert.equal(page.filter(step => step.type === 'random').length, 1);
  assert.deepEqual(page.filter(step => step.type === 'condition').map(step => step.id),
    ['rDup8m', 'rpSCo_', '2JIjG3', 'KVGnoh', 'k9jVap', 'YoHOAf']); // rDup8m (5 catches) imported with the recorded lines
});

test('Monkey Madness I: the south-east bridge ladder, the jump and the hangar exit', () => {
  const { h, p } = monkeyMadness();
  const climbs = captureClimbs(h);
  p.moveTo(new core.Location(2803, 2735, 0));
  const up = climbRequest(p, O.BAMBOO_LADDER, 2803, 2734, 0);
  h.emit('ladders:climb', up);
  assert.equal(up.handled, true, 'Ladders finds nothing on plane 1 above this ladder');
  assert.deepEqual(tile(climbs.at(-1)), [2803, 2733, 2]);
  const down = climbRequest(p, O.BAMBOO_LADDER_2, 2803, 2734, 2);
  h.emit('ladders:climb', down);
  assert.equal(down.handled, true);
  assert.deepEqual(tile(climbs.at(-1)), [2803, 2735, 0]);

  p.moveTo(new core.Location(2803, 2728, 2));
  assert.equal(h.object(p, O.END_OF_BRIDGE, 'Jump off').handled, true);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2806, 2724, 0]);

  p.moveTo(new core.Location(2398, 9872, 0));
  assert.equal(h.object(p, O.TELEPORTATION_DEVICE_2, 'Operate').handled, true);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2393, 3466]);
});
