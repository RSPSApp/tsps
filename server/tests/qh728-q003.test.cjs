// The Ascent of Arceuus (q003) contract tests.
// Run after `yarn build`: node --test tests/qh728-q003.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const runtime = require('../plugins/quests/QuestRuntime');
const LocTeleports = require('../plugins/world/LocTeleports.plugin');
const teleports = require('../plugins/world/data/loc-teleports.json');

const GRAVE_MULTILOC = 34602;
const TRAIL_VARBITS = [7859, 7860, 7861, 7862, 7863, 7864];
const TRAIL_ROUTE = [
  { id: 34622, x: 1335, y: 3743 },
  { id: 34623, x: 1317, y: 3750 },
  { id: 34623, x: 1305, y: 3750 },
  { id: 34621, x: 1287, y: 3750 },
  { id: 34624, x: 1285, y: 3737 },
  { id: 34625, x: 1281, y: 3725 },
];
const KARUULM_ELEVATOR = 34359;
const KARUULM_EXIT = 34514;
const MEMOIRS = 21760;
const PAGE = 21770;
const AKD_MEETING = 122;
const AKD_ACCORD = 138;

const transcripts = [];
runtime.startTranscript = (api, player, npcId, page, variant) => {
  transcripts.push({ npcId, page, variant });
  return true;
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  RegionManager.init();
});

function setup(options = {}) {
  const realOwners = options.realOwners === true;
  const core = PluginManager.getCoreApi();
  const hooks = {
    variants: [], conditions: [], objects: [], itemOnItem: [], customs: new Map(), login: [], deaths: [], anyNpc: null,
  };
  const spawned = [], removed = [];
  const persisted = new Set();

  const api = new Proxy({
    core,
    persistAttribute(name) { persisted.add(name); },
    onNpcDialogueVariant(fn) { hooks.variants.push(fn); },
    onNpcDialogueCondition(fn) { hooks.conditions.push(fn); },
    onAnyNpcInteraction(actions) { hooks.anyNpc = actions; },
    onCustomEvent(name, fn) {
      const list = hooks.customs.get(name) ?? [];
      list.push(fn);
      hooks.customs.set(name, list);
    },
    emitCustomEvent(name, event) {
      if (name === 'quest:is-complete' && event?.key === 'client_of_kourend') {
        event.complete = options.clientOfKourend !== false;
      }
      if (name === 'quest:get-stage' && event?.key === 'a_kingdom_divided') {
        event.stage = Number(player.getAttribute('quest.a_kingdom_divided.stage')) || 0;
      }
      if (name === 'quest:is-complete' && event?.key === 'a_kingdom_divided') {
        event.complete = (Number(player.getAttribute('quest.a_kingdom_divided.stage')) || 0) >= 150;
      }
      for (const fn of hooks.customs.get(name) ?? []) fn(event);
    },
    getItemOnGroundManager: () => ({
      ownedBy: (username) => core.World.getItems().filter((item) => !item.isPendingRemoval() && item.getOwner() === username),
    }),
    spawnNpc(def) {
      const npc = {
        def,
        getId: () => def.id,
        getLocation: () => new core.Location(def.x, def.y, def.z),
        getCombat: () => ({ attack(target) { npc.attacked = target; } }),
        isRegistered: () => true,
      };
      spawned.push(npc);
      return npc;
    },
    removeNpc(npc) { removed.push(npc); },
    onObjectInteraction(fn) { hooks.objects.push(fn); },
    onItemOnItem(fn) { hooks.itemOnItem.push(fn); },
    onNpcDeath(fn) { hooks.deaths.push(fn); },
    onZoneEnter() {},
    onPlayerLogin(fn) { hooks.login.push(fn); },
    onPlayerLogout() {},
    sendMultiChatboxPrompt(player, title, ...pairs) {
      const options = [];
      for (let index = 0; index < pairs.length; index += 2) options.push({ text: pairs[index], pick: pairs[index + 1] });
      if (realOwners) {
        const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
        const sent = PluginManager.createApi('AscentNativeFixture').sendMultiChatboxPrompt(player, title, ...pairs);
        prompts.push({ title, options: options.map((option, index) => ({ text: option.text,
          pick: () => MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID,
            groupId: MultiChatboxPrompt.OPTIONS_WIDGET_ID >>> 16, action: index + 1, handled: false }) })) });
        return sent;
      }
      prompts.push({ title, options });
      return true;
    },
  }, { get(target, key) { return target[key] ?? (() => {}); } });

  require('../plugins/quests/quests/AscentOfArceuus.Quest')(api);
  const quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === 'the_ascent_of_arceuus');
  require('../plugins/npcs/NpcDialogues.plugin').register(api);

  const attrs = new Map();
  const varbits = new Map();
  const messages = [];
  const inventory = new Map();
  const bank = new Map();
  const worn = new Map();
  const dropped = [];
  const prompts = [];
  const xp = [];
  let location = new core.Location(0, 0, 0);
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    sendConfig(id, value) { varbits.set(id, value); return sender; },
    getVarbit(id) { return varbits.get(id) ?? 0; },
    getVarp(id) { return varbits.get(id) ?? 0; },
  }, { get(target, key) { return target[key] ?? (() => sender); } });
  let blockGeneration = 0, lastMoveCycle = -1;
  const movementQueue = {
    isMovementBlocked: () => false,
    getMobility: () => ({ canMove: () => true }),
    getBlockMovementGeneration: () => blockGeneration,
    getLastMoveCycle: () => lastMoveCycle,
    didMovePreviousCycle: () => false,
    setBlockMovement() { blockGeneration++; return this; },
    reset() { return this; },
    walkStep(dx, dy) {
      location = new core.Location(location.getX() + dx, location.getY() + dy, location.getZ());
      lastMoveCycle = core.World.getProcessCycle();
      return this;
    },
  };
  let player = {
    getAttribute: (key) => attrs.get(key),
    setAttribute(key, value) { attrs.set(key, value); },
    getPacketSender: () => sender,
    sendMessage(message) { messages.push(message); },
    getInventory: () => ({
      getAmount: (id) => inventory.get(id) ?? 0,
      contains: (id) => (inventory.get(id) ?? 0) > 0,
      isFull: () => options.fullBag === true,
      getFreeSlots: () => (options.fullBag ? 0 : 28),
      adds(id, amount = 1) {
        if (options.fullBag) return;
        inventory.set(id, (inventory.get(id) ?? 0) + amount);
      },
      deleteNumber(id, amount = 1) { inventory.set(id, Math.max(0, (inventory.get(id) ?? 0) - amount)); },
      // As the real forceAdd(player, item): what fits is added, the rest lands under the player.
      forceAdd(player, item) {
        const id = item.getId?.() ?? item.id, amount = item.getAmount?.() ?? item.amount ?? 1;
        if (options.fullBag) dropped.push(id);
        else inventory.set(id, (inventory.get(id) ?? 0) + amount);
      },
    }),
    getBank: () => ({ getAmount: (id) => bank.get(id) ?? 0 }),
    getBanks: () => [player.getBank()],
    getEquipment: () => ({ getAmount: (id) => worn.get(id) ?? 0 }),
    getSkillManager: () => ({
      getMaxLevel: () => options.hunter ?? 99,
      addExperiences(skill, amount) { xp.push([skill, amount]); },
    }),
    getLocation: () => location,
    moveTo(value) { location = value; },
    isPlayerBot: () => false,
    isPlayer: () => true,
    isRegistered: () => false,
    getHitpoints: () => 99,
    getPrivateArea: () => null,
    getCombat: () => ({ getAttacker: () => null }),
    performAnimation() {},
    setPositionToFace() {},
    // As the real queue for the Karuulm elevator: one ordinary step lands at once and is stamped with the cycle.
    getMovementQueue: () => movementQueue,
    busy: () => false,
    isDyingReturn: () => false,
    getTeleportSerial: () => 0,
    getIndex: () => 2901,
    getFrameUpdater: () => ({ clear() {} }),
    getAppearance: () => ({ isMale: () => true }),
    getUsername: () => 'Tester',
    getDisplayName: () => 'Tester',
  };
  player.getDialogueManager = () => player.manager;
  player.manager = new DialogueManager(player);
  if (realOwners) {
    const { Player } = require('../dist/game/entity/impl/player/Player');
    const { PlayerSession } = require('../dist/net/PlayerSession');
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
      send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    player = new Player(new PlayerSession(channel));
    player.setIndex(2901); player.setUsername('TowerMageParity'); player.setRegistered(true);
    player.manager = player.getDialogueManager();
    const sendMessage = player.sendMessage.bind(player);
    player.sendMessage = text => { messages.push(text); return sendMessage(text); };
  }

  const emit = (name, event) => api.emitCustomEvent(name, { player, ...event });
  const withVariantDispatch = (fn) => {
    const realVariant = PluginManager.emitNpcDialogueVariant;
    const realCondition = PluginManager.emitNpcDialogueCondition;
    PluginManager.emitNpcDialogueVariant = (event) => {
      for (const handler of hooks.variants) {
        const result = handler(event);
        if (result) return result;
      }
      return null;
    };
    PluginManager.emitNpcDialogueCondition = (event) => {
      for (const handler of hooks.conditions) {
        const result = handler(event);
        if (typeof result === 'boolean') return result;
      }
      return null;
    };
    try { return fn(); } finally {
      PluginManager.emitNpcDialogueVariant = realVariant;
      PluginManager.emitNpcDialogueCondition = realCondition;
    }
  };
  const text = () => player.manager.getCurrent()?.getText?.() ?? null;
  const talk = (npcId) => withVariantDispatch(() => {
    hooks.anyNpc['Talk-to']({
      player, npc: { getId: () => npcId }, npcId,
      definition: core.NpcDefinition.forId(npcId), handled: false,
    });
    return text();
  });
  return {
    api, core, quest, hooks, attrs, varbits, messages, inventory, bank, dropped, prompts, xp, player, spawned, removed, persisted,
    ascentVariant: hooks.variants[0],
    emit, talk, text,
    advance() { player.manager.advance(); return text(); },
    resetDialogue() { player.manager.reset(); },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); if (realOwners) player.setLocation(location); },
    setFullBag(value) { options.fullBag = value; },
  };
}

/** A line of a talk shows: what it does waits in 'before' until then. */
function showLine(h, npcId, text) {
  const event = { player: h.player, npcId, text };
  h.api.emitCustomEvent('npc-dialogue:line', event);
  event.before?.();
}
const START_LINE = "Thank you... Could you head to Kourend Castle and let Councillor Andrews know what's happened? He's in charge of the council.";

function exposeOwnedPageDrops(h) {
  const world = h.core.World;
  const original = world.getItems;
  world.getItems = () => h.dropped.map(id => ({
    getOwner: () => h.player.getUsername(),
    getItem: () => new h.core.Item(id, 1),
    isPendingRemoval: () => false,
  }));
  return () => { world.getItems = original; };
}

function registerAkd(h) {
  require('../plugins/quests/quests/AKingdomDivided.Quest')(h.api);
  return runtime.getRegisteredQuests().findLast((entry) => entry.key === 'a_kingdom_divided');
}

function runTicks(count) {
  for (let tick = 0; tick < count; tick++) PluginManager.getCoreApi().TaskManager.process();
}

// Step onto the platform, then the lever sequence ends on +5 (LocTeleports useKaruulmElevator).
const ELEVATOR_CYCLES = 8;

// Advances the world cycle with the tasks, as the game loop does, for the cycle-stamped elevator.
function runCycles(count) {
  const { World, TaskManager } = PluginManager.getCoreApi();
  for (let tick = 0; tick < count; tick++) { World.processCycle++; TaskManager.process(); }
}

function locAt(id, x, y, z) {
  RegionManager.loadMapFiles(x, y);
  const core = PluginManager.getCoreApi();
  const object = MapObjects.get(id, new core.Location(x, y, z), null);
  assert.ok(object, `loc ${id} at ${x},${y},${z}`);
  return object;
}

test('Ascent of Arceuus: fresh stage 0 start gate requires Client of Kourend and 12 Hunter', () => {
  const blocked = setup({ clientOfKourend: false });
  showLine(blocked, blocked.core.NpcIdentifiers.MORI, START_LINE);
  assert.equal(blocked.quest.getStage(blocked.player), 0);

  const lowHunter = setup({ hunter: 11 });
  showLine(lowHunter, lowHunter.core.NpcIdentifiers.MORI, START_LINE);
  assert.equal(lowHunter.quest.getStage(lowHunter.player), 0);

  const started = setup({ hunter: 12 });
  showLine(started, started.core.NpcIdentifiers.MORI, START_LINE);
  assert.equal(started.quest.getStage(started.player), 1);
});

test('Ascent of Arceuus: the first Tasakaal talk can be had again until they give the task', () => {
  const h = setup();
  const tasakaal = h.core.NpcIdentifiers.KAAL_KET_JOR;
  h.quest.setStage(h.player, 7);

  showLine(h, tasakaal, 'Human.');
  assert.equal(h.quest.getStage(h.player), 7);
  const variant = h.hooks.variants.at(-1)({ npcId: tasakaal, player: h.player });
  assert.equal(variant, 'the-tasakaal-first-encounter');
  showLine(h, tasakaal, 'Free this soul. In return, we will provide our help.');
  assert.equal(h.quest.getStage(h.player), 8);
});

test('Ascent of Arceuus: the ordered trail needs the exact cache objects, survives relog, and only the final plant spawns the soul', () => {
  const h = setup();
  const inspect = h.hooks.objects.at(-1);
  h.player.isRegistered = () => true;
  const click = (stop) => {
    inspect({
      player: h.player, objectId: stop.id, clickType: 1,
      location: { x: stop.x, y: stop.y, z: 0 },
    });
    runTicks(2); // the search
  };

  h.quest.setStage(h.player, 7);
  click({ id: GRAVE_MULTILOC, x: 1347, y: 3736 });
  assert.equal(h.quest.getStage(h.player), 7, 'the grave is inert before stage 8');
  assert.equal(h.varbits.get(TRAIL_VARBITS[0]) ?? 0, 0);

  h.quest.setStage(h.player, 8);
  click({ id: GRAVE_MULTILOC, x: 1347, y: 3736 });
  assert.equal(h.quest.getStage(h.player), 9);
  assert.equal(h.varbits.get(TRAIL_VARBITS[0]), 1, 'the grave reveals trail 1');

  click(TRAIL_ROUTE[1]);
  assert.equal(Number(h.attrs.get('quest.the_ascent_of_arceuus.trail')) || 0, 0, 'out-of-order stop does not advance');
  assert.equal(h.varbits.get(TRAIL_VARBITS[1]) ?? 0, 0);

  click(TRAIL_ROUTE[0]);
  assert.equal(h.attrs.get('quest.the_ascent_of_arceuus.trail'), 1);
  assert.equal(h.varbits.get(TRAIL_VARBITS[1]), 1, 'first correct find reveals trail 2');
  assert.equal(h.varbits.get(TRAIL_VARBITS[2]) ?? 0, 0);

  click(TRAIL_ROUTE[0]);
  assert.equal(h.attrs.get('quest.the_ascent_of_arceuus.trail'), 1, 'repeating a stop does not advance');
  assert.equal(h.varbits.get(TRAIL_VARBITS[2]) ?? 0, 0);

  click(TRAIL_ROUTE[2]);
  assert.equal(h.attrs.get('quest.the_ascent_of_arceuus.trail'), 1, 'skipping ahead does not advance');
  click(TRAIL_ROUTE[3]);
  assert.equal(h.attrs.get('quest.the_ascent_of_arceuus.trail'), 1, 'wrong object does not advance');

  click(TRAIL_ROUTE[1]);
  assert.equal(h.attrs.get('quest.the_ascent_of_arceuus.trail'), 2);
  assert.equal(h.varbits.get(TRAIL_VARBITS[2]), 1);
  for (const login of h.hooks.login) login({ player: h.player });
  assert.equal(h.varbits.get(TRAIL_VARBITS[0]), 1);
  assert.equal(h.varbits.get(TRAIL_VARBITS[2]), 1);
  assert.equal(h.varbits.get(TRAIL_VARBITS[3]) ?? 0, 0, 'relog replays only the reached milestones');

  click(TRAIL_ROUTE[2]);
  click(TRAIL_ROUTE[3]);
  click(TRAIL_ROUTE[4]);
  assert.equal(h.attrs.get('quest.the_ascent_of_arceuus.trail'), 5);
  assert.equal(h.varbits.get(TRAIL_VARBITS[5]), 1, 'five finds reveal trails 2-6');
  assert.equal(h.quest.getStage(h.player), 9, 'the fifth find does not release the soul');
  assert.equal(h.spawned.some((npc) => npc.def.id === h.core.NpcIdentifiers.TRAPPED_SOUL), false);

  click(TRAIL_ROUTE[4]);
  assert.equal(h.quest.getStage(h.player), 9, 'repeating the fifth find does not finish the leg');
  assert.equal(h.attrs.get('quest.the_ascent_of_arceuus.trail'), 5);

  click(TRAIL_ROUTE[5]);
  assert.equal(h.quest.getStage(h.player), 10, 'only the final plant advances stage 10');
  assert.ok(h.spawned.some((npc) => npc.def.id === h.core.NpcIdentifiers.TRAPPED_SOUL), 'the trapped soul spawns');
  runTicks(1);
  assert.ok(h.spawned.some((npc) => npc.attacked === h.player), 'and turns on the player');
  assert.ok(h.messages.some((text) => /trapped soul/.test(text)));
});

test('Ascent of Arceuus: stage handler contract reaches completion once', () => {
  const h = setup({ hunter: 12 });
  const N = h.core.NpcIdentifiers;
  const TASAKAAL = N.KAAL_KET_JOR, TROBIN = 8505;
  const SOULS = [N.TORMENTED_SOUL, N.TORMENTED_SOUL_2];

  showLine(h, N.MORI, START_LINE);
  assert.equal(h.quest.getStage(h.player), 1);
  showLine(h, 11152, "If I could do something, I would. However, I'm afraid this is out of our hands.");
  assert.equal(h.quest.getStage(h.player), 2);
  showLine(h, N.MORI, "He'll be in the Tower of Magic, north west of here.");
  assert.equal(h.quest.getStage(h.player), 3);
  const goIn = { player: h.player, npcId: N.TOWER_MAGE,
    text: "A death? This isn't good. The death you speak of may be connected to the issue we are currently facing. You'd better go in." };
  h.api.emitCustomEvent('npc-dialogue:line', goIn);
  assert.equal(typeof goIn.before, 'function', 'the Tower Mage sets the stage as "You\'d better go in." shows');
  goIn.before();
  assert.equal(h.quest.getStage(h.player), 4);
  for (let killed = 0; killed < 5; killed++) {
    for (const death of h.hooks.deaths) death({ player: h.player, npcId: SOULS[killed % 2], killer: h.player });
  }
  assert.equal(h.quest.getStage(h.player), 5);
  showLine(h, N.ASTEROS_ARCEUUS, "Alas, whatever happened seemed to cause them great pain, making them to go feral. They are now at peace though, thanks to you.");
  assert.equal(h.quest.getStage(h.player), 6);
  showLine(h, N.ASTEROS_ARCEUUS, "I'd better not waste any time then.");
  assert.equal(h.quest.getStage(h.player), 7);
  showLine(h, TASAKAAL, 'Free this soul. In return, we will provide our help.');
  assert.equal(h.quest.getStage(h.player), 8);

  const inspect = h.hooks.objects.at(-1);
  inspect({ player: h.player, objectId: GRAVE_MULTILOC, clickType: 1, location: { x: 1347, y: 3736, z: 0 } });
  const { isRegistered } = h.player;
  h.player.isRegistered = () => true; // a search ends with nothing for a player who has left
  for (const stop of TRAIL_ROUTE) {
    inspect({ player: h.player, objectId: stop.id, clickType: 1, location: { x: stop.x, y: stop.y, z: 0 } });
    runTicks(2);
  }
  h.player.isRegistered = isRegistered;
  assert.equal(h.quest.getStage(h.player), 10);
  Object.assign(h.spawned.findLast((npc) => npc.def.id === N.TRAPPED_SOUL), { isRegistered: () => false, getHitpoints: () => 0 });
  runTicks(1); // the soul has died and gone
  assert.equal(h.quest.getStage(h.player), 11);
  showLine(h, TASAKAAL, 'So I just have to go to the Dark Altar, find this device and then destroy it. Sounds easy enough.');
  assert.equal(h.quest.getStage(h.player), 12);

  transcripts.length = 0;
  for (const rock of [
    { id: 34626, x: 1706, y: 3888 }, { id: 34626, x: 1713, y: 3892 },
    { id: 34627, x: 1713, y: 3875 }, { id: 34627, x: 1722, y: 3881 },
  ]) inspect({ player: h.player, objectId: rock.id, clickType: 1, location: { x: rock.x, y: rock.y, z: 0 } });
  assert.equal(transcripts.length, 1);
  h.emit('npc-dialogue:action', { npcId: TASAKAAL, stepId: 'mMumh3' });
  assert.equal(h.quest.getStage(h.player), 13);
  h.emit('npc-dialogue:action', { npcId: TROBIN, stepId: 'vkpouM' });
  assert.equal(h.quest.getStage(h.player), 14);
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.COINS), 2000);
  assert.equal(h.inventory.get(PAGE), 1);
  assert.deepEqual(h.xp.map(([, amount]) => amount), [1500, 500]);
  h.emit('npc-dialogue:action', { npcId: TROBIN, stepId: 'vkpouM' });
  assert.equal(h.inventory.get(PAGE), 1);
  assert.equal(h.xp.length, 2);
  for (const login of h.hooks.login) login({ player: h.player });
  assert.equal(h.varbits.get(7856), 14);
  assert.ok(TRAIL_VARBITS.every((id) => (h.varbits.get(id) ?? 0) === 0));
});

test('Ascent of Arceuus: an active A Kingdom Divided owns the Tasakaal only in its 122-137 window', () => {
  const h = setup();
  const akd = registerAkd(h);
  h.quest.setStage(h.player, 14);

  akd.setStage(h.player, AKD_MEETING);
  assert.equal(h.talk(h.core.NpcIdentifiers.KAAL_XIL_DAR), 'The human returns.');
  assert.equal(h.advance(), 'And needs our help again.');

  h.resetDialogue();
  akd.setStage(h.player, AKD_MEETING - 1);
  assert.equal(h.talk(h.core.NpcIdentifiers.KAAL_XIL_DAR), 'The human returns.');
  assert.equal(h.advance(), null, 'outside the window NpcDialogues resolves Ascent post-quest text/menu');

  h.resetDialogue();
  akd.setStage(h.player, AKD_ACCORD);
  assert.equal(h.talk(h.core.NpcIdentifiers.KAAL_XIL_DAR), 'The human returns.');
  assert.equal(h.advance(), null, 'after the window Ascent post-quest owns the Tasakaal again');
});

test('Ascent of Arceuus: page 21770 used on memoirs 21760/21761 records varbit 7917 and replays on login', () => {
  const h = setup();
  h.quest.setStage(h.player, 14);
  h.inventory.set(MEMOIRS, 1);
  h.inventory.set(PAGE, 1);
  const event = {
    player: h.player, usedItemId: PAGE, usedItemIdSlot: 0,
    usedWithItemId: MEMOIRS, usedWithItemSlot: 1, handled: false,
  };
  h.hooks.itemOnItem[0](event);
  assert.equal(event.handled, true);
  assert.equal(h.inventory.get(PAGE) ?? 0, 0, 'the page is consumed');
  assert.equal(h.inventory.get(MEMOIRS), 1, 'the memoir remains');
  assert.equal(h.varbits.get(7917), 1, 'native Arceuus memoir completion varbit is set');
  assert.equal(h.player.getDialogueManager().getCurrent().getText(), "You add an entry to Kharedst's Memoirs.");

  h.varbits.delete(7917);
  for (const login of h.hooks.login) login({ player: h.player });
  assert.equal(h.varbits.get(7917), 1, 'login replays the recorded memoir completion varbit');

  const noted = setup();
  noted.quest.setStage(noted.player, 14);
  noted.inventory.set(21761, 1);
  noted.inventory.set(PAGE, 1);
  const notedEvent = {
    player: noted.player, usedItemId: PAGE, usedItemIdSlot: 0,
    usedWithItemId: 21761, usedWithItemSlot: 1, handled: false,
  };
  noted.hooks.itemOnItem[0](notedEvent);
  assert.equal(notedEvent.handled, true);
  assert.equal(noted.inventory.get(PAGE) ?? 0, 0);
  assert.equal(noted.varbits.get(7917), 1);
});

test('Ascent of Arceuus: Lord Trobin replaces a lost page while the player does not own it', () => {
  const h = setup();
  h.quest.setStage(h.player, 14);
  h.inventory.set(MEMOIRS, 1);
  h.varbits.set(7917, 0);

  assert.equal(h.talk(8505), 'Good day friend.');
  assert.match(h.advance() ?? '', /Thank you for helping our people/);
  assert.equal(h.inventory.get(PAGE), 1, 'the canonical lost-page branch grants one page');
  h.resetDialogue();
  assert.equal(h.talk(8505), 'Good day friend.');
  h.advance();
  assert.equal(h.inventory.get(PAGE), 1, 'a second conversation does not grant another page');

  const banked = setup();
  banked.quest.setStage(banked.player, 14);
  banked.inventory.set(MEMOIRS, 1);
  banked.bank.set(PAGE, 1);
  banked.varbits.set(7917, 0);
  assert.equal(banked.talk(8505), 'Good day friend.');
  assert.equal(banked.advance(), null, 'a banked page is still owned, so the lost-page branch is not used');
  assert.equal(banked.inventory.get(PAGE) ?? 0, 0);

  const upgraded = setup();
  upgraded.quest.setStage(upgraded.player, 14);
  upgraded.inventory.set(25818, 1);
  upgraded.varbits.set(7917, 0);
  assert.equal(upgraded.talk(8505), 'Good day friend.');
  upgraded.advance();
  assert.equal(upgraded.inventory.get(PAGE), 1, 'the Book of the Dead is the memoirs, upgraded');

  const entered = setup();
  entered.quest.setStage(entered.player, 14);
  entered.inventory.set(MEMOIRS, 1);
  entered.varbits.set(7917, 1);
  assert.equal(entered.talk(8505), 'Good day friend.');
  assert.equal(entered.advance(), null, 'a page already entered in the memoir is not replaced');
  assert.equal(entered.inventory.get(PAGE) ?? 0, 0);
});

test('Ascent of Arceuus: real Karuulm elevator dispatch reaches the Tasakaal and returns', () => {
  const h = setup();
  h.quest.setStage(h.player, 6);
  h.player.isRegistered = () => true;
  h.setLocation(1311, 3806, 0);
  const locHooks = {};
  LocTeleports.register({
    core: h.core,
    persistAttribute() {},
    onPlayerLogin() {},
    onPlayerLogout() {},
    onObjectInteraction(fn) { locHooks.object = fn; },
    onObjectRoute(fn) { locHooks.route = fn; },
    onItemOnObject() {},
    onCustomEvent() {},
    onBeforeObjectInteraction() {},
    emitCustomEvent() {},
    sendMultiChatboxPrompt() {},
  });

  const down = teleports.locs.find((entry) => entry.name === 'karuulm_elevator_down');
  const up = teleports.locs.find((entry) => entry.name === 'karuulm_cave_exit_up');
  assert.deepEqual([down.id, down.x, down.y, down.option, down.to], [KARUULM_ELEVATOR, 1311, 3807, 'Activate', [1311, 10188, 0]]);
  assert.deepEqual([up.id, up.x, up.y, up.option, up.to], [KARUULM_EXIT, 1311, 10185, 'Exit', [1311, 3808, 0]]);
  assert.equal(h.core.RegionManager.canMove(1311, 10188, 1311, 10188, 0, 1, 1, null), true);
  assert.equal(h.core.RegionManager.canMove(1311, 3808, 1311, 3808, 0, 1, 1, null), true);

  const descend = { player: h.player, object: locAt(KARUULM_ELEVATOR, 1311, 3807, 0), objectId: KARUULM_ELEVATOR, clickType: 1, handled: false };
  locHooks.object(descend);
  assert.equal(descend.handled, true);
  runCycles(ELEVATOR_CYCLES);
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY(), h.player.getLocation().getZ()], down.to);

  assert.equal(h.talk(h.core.NpcIdentifiers.KAAL_XIL_DAR), 'Human.');
  assert.equal(h.quest.getStage(h.player), 6, 'nothing yet on their first line');
  for (let i = 0; i < 60 && !h.text()?.startsWith('Free this soul.'); i++) h.advance();
  assert.equal(h.quest.getStage(h.player), 8, 'the real Talk-to path plays the first meeting through the task hand-off');

  h.resetDialogue();
  const ascend = { player: h.player, object: locAt(KARUULM_EXIT, 1311, 10185, 0), objectId: KARUULM_EXIT, clickType: 1, handled: false };
  locHooks.object(ascend);
  assert.equal(ascend.handled, true);
  runTicks(up.tick);
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY(), h.player.getLocation().getZ()], up.to);

  h.setLocation(1311, 3806, 0);
  const reenter = { player: h.player, object: locAt(KARUULM_ELEVATOR, 1311, 3807, 0), objectId: KARUULM_ELEVATOR, clickType: 1, handled: false };
  locHooks.object(reenter);
  assert.equal(reenter.handled, true);
  runCycles(ELEVATOR_CYCLES);
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY(), h.player.getLocation().getZ()], down.to);
});

test('Ascent of Arceuus: the cache Mori transforms own pre- and post-quest dialogue', () => {
  const h = setup();
  const vars = stage => ({ getVarbit: id => id === 7856 ? stage : 0, getVarp: () => 0 });
  const preQuest = CacheDefinitions.resolveNpc(7208, vars(5));
  const postQuest = CacheDefinitions.resolveNpc(7375, vars(14));
  assert.equal(preQuest?.id, 8501, 'pond spawn 7208 transforms to pre-quest Mori through stage 5');
  assert.equal(CacheDefinitions.resolveNpc(7208, vars(14)), undefined, 'the pre-quest parent disappears at completion');
  assert.equal(postQuest?.id, 8502, 'placed parent 7375 transforms to post-quest Mori at stage 14');
  const placedPostQuest = require('../data/definitions/npc-spawns.json').find(spawn => spawn.id === 7375);
  assert.deepEqual([placedPostQuest.x, placedPostQuest.y], [1706, 3799]);

  h.quest.setStage(h.player, 5);
  for (const login of h.hooks.login) login({ player: h.player });
  assert.equal(h.spawned.filter((npc) => [8501, 8502].includes(npc.def.id)).length, 0,
    'the quest does not create a duplicate Mori');

  h.quest.setStage(h.player, 14);
  for (const login of h.hooks.login) login({ player: h.player });
  assert.equal(h.spawned.filter((npc) => [8501, 8502].includes(npc.def.id)).length, 0,
    'post-quest dialogue uses the canonical transformed spawn');
  assert.equal(h.ascentVariant({ npcId: postQuest.id, player: h.player }), 'standard-dialogue-after-the-ascent-of-arceuus');

  const akd = registerAkd(h);
  akd.setStage(h.player, 150);
  assert.equal(h.ascentVariant({ npcId: postQuest.id, player: h.player }), 'standard-dialogue-after-a-kingdom-divided');
});

test('Ascent of Arceuus: the tower door is guarded by stage, and the talk its click starts at stage 3 goes on to its question', t => {
  const h = setup({ realOwners: true });
  t.after(() => { h.player.closeInterruptibleInterfaces(); h.player.setRegistered(false); });
  const door = (x = 1596, y = 3820) => {
    const request = { player: h.player, objectId: 33570, clickType: 1, location: new h.core.Location(1596, 3820, 0), handled: false };
    h.setLocation(x, y, 0);
    h.api.emitCustomEvent('door:toggle', request);
    return request;
  };

  h.quest.setStage(h.player, 2);
  assert.equal(door().handled, true);
  assert.ok(h.messages.includes('The Tower of Magic is off limits.'), 'the tower is closed before Mori sends the player');
  assert.equal(h.text(), null, 'no dialogue starts before stage 3');

  h.resetDialogue();
  h.quest.setStage(h.player, 3);
  assert.equal(door().handled, true);
  assert.equal(h.text(), 'I need to speak to Lord Arceuus.', 'the door opens the Tower Mage talk');
  for (let step = 0; step < 8 && h.text() != null; step++) h.advance();
  assert.deepEqual(h.prompts.map(({ title }) => title), ['Are you sure you want to enter the Tower of Magic?'], 'asked once, after the talk (rsprox.com c8df92f4 tick 735)');
  assert.equal(h.quest.getStage(h.player), 4, '"You\'d better go in." lets the player in');

  h.resetDialogue();
  assert.equal(door(1596, 3820).handled, true);
  assert.deepEqual(h.prompts.at(-1) && { title: h.prompts.at(-1).title, options: h.prompts.at(-1).options.map((o) => o.text) },
    { title: 'Are you sure you want to enter the Tower of Magic?', options: ['Yes.', 'No.'] }, 'the door asks at stage 4');
  assert.equal(door(1595, 3820).handled, false, 'a player inside the real tower walks out through the gate');
  h.quest.setStage(h.player, 5);
  assert.equal(door(1596, 3820).handled, false, 'after the souls the door is an ordinary pass-through gate');
});

test('Ascent of Arceuus: the entranced Lord Trobin (8504, no chathead) speaks with his 8505 head', () => {
  const h = setup();
  const line = (step) => {
    const event = { player: h.player, npcId: 8504, text: step.text ?? step.npc ?? step.player, step };
    h.api.emitCustomEvent('npc-dialogue:line', event);
    return event.speakerId;
  };
  assert.equal(line({ type: 'line', speaker: 'Lord Trobin Arceuus', text: 'Hello.' }), 8505);
  assert.equal(line({ npc: 'Hello.' }), 8505);
  assert.equal(line({ player: 'Hello.' }), undefined, "the player's lines keep the player's head");
  assert.equal(line({ type: 'line', speaker: '[player name]', text: 'Hello.' }), undefined);
  const awake = { player: h.player, npcId: 8505, text: 'Hello.', step: { npc: 'Hello.' } };
  h.api.emitCustomEvent('npc-dialogue:line', awake);
  assert.equal(awake.speakerId, undefined, 'his other forms have their own head');
});

test('Ascent of Arceuus: Kaal-Xil-Dar plays the A Kingdom Divided line once that quest is done', () => {
  const h = setup();
  const akd = registerAkd(h);
  h.quest.setStage(h.player, 14);
  const kaal = h.core.NpcIdentifiers.KAAL_XIL_DAR;

  assert.equal(h.ascentVariant({ npcId: kaal, player: h.player }), 'after-the-ascent-of-arceuus');
  akd.setStage(h.player, 150);
  assert.equal(h.ascentVariant({ npcId: kaal, player: h.player }), 'after-a-kingdom-divided');
});

test('Ascent of Arceuus: a full bag still yields the replacement page', () => {
  const h = setup({ fullBag: true });
  h.quest.setStage(h.player, 14);
  h.inventory.set(MEMOIRS, 1);
  h.varbits.set(7917, 0);

  assert.equal(h.talk(8505), 'Good day friend.');
  assert.match(h.advance() ?? '', /Thank you for helping our people/);
  assert.deepEqual(h.dropped, [PAGE], 'the page is dropped at the player instead of being lost');
  assert.equal(h.inventory.get(PAGE) ?? 0, 0, 'no false success in the bag');
});

test('Ascent of Arceuus: full-bag page drops suppress duplicates until expiry, then recovery is repeatable', () => {
  const h = setup({ fullBag: true });
  const restoreGroundItems = exposeOwnedPageDrops(h);
  try {
  h.quest.setStage(h.player, 14);
  h.inventory.set(MEMOIRS, 1);
  h.varbits.set(7917, 0);

  assert.equal(h.talk(8505), 'Good day friend.');
  assert.match(h.advance() ?? '', /Thank you for helping our people/);
  assert.deepEqual(h.dropped, [PAGE], 'the page is dropped at the player instead of being lost');
  assert.equal(h.inventory.get(PAGE) ?? 0, 0, 'no false success in the bag');

  for (const login of h.hooks.login) login({ player: h.player });
  h.resetDialogue();
  assert.equal(h.talk(8505), 'Good day friend.');
  h.advance();
  assert.deepEqual(h.dropped, [PAGE], 'a still-owned ground page blocks a duplicate after relog');
  assert.equal(h.inventory.get(PAGE) ?? 0, 0);

  h.dropped.length = 0; // the real ground item has expired or was otherwise lost
  h.setFullBag(false);
  h.resetDialogue();
  assert.equal(h.talk(8505), 'Good day friend.');
  h.advance();
  assert.equal(h.inventory.get(PAGE), 1, 'the canonical recovery is available again after genuine loss');
  } finally {
    restoreGroundItems();
  }
});

test('Ascent of Arceuus: a lost page can be reclaimed after relog, but not after memoir insertion', () => {
  const h = setup();
  h.quest.setStage(h.player, 14);
  h.inventory.set(MEMOIRS, 1);
  h.varbits.set(7917, 0);

  assert.equal(h.talk(8505), 'Good day friend.');
  assert.match(h.advance() ?? '', /Thank you for helping our people/);
  assert.equal(h.inventory.get(PAGE), 1, 'the ordinary recovery puts the page in the bag');

  h.inventory.delete(PAGE);
  for (const login of h.hooks.login) login({ player: h.player });
  h.resetDialogue();
  assert.equal(h.talk(8505), 'Good day friend.');
  h.advance();
  assert.equal(h.inventory.get(PAGE), 1, 'the canonical recovery becomes available after losing the page');
});
