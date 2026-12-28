// From server/: node --test tests/qh728-q102.test.cjs (after yarn build).
// Focused Sea Slug contracts: the mandatory helper stage graph on the registered
// handlers, the canonical varp 159 completion value, post-quest page selection
// and the torch recovery / early-interaction boundaries.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
// The server resolves its data directories from the working directory, so run from server/.
// It also makes `node --test server/tests/qh728-q102.test.cjs` work from the repository root.
process.chdir(path.resolve(__dirname, '..'));
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
const runtime = require('../plugins/quests/QuestRuntime');
const dialogues = require('../data/definitions/npc-dialogues.json');
const dialogueIndex = require('../data/definitions/npc-dialogue-index.json');
const groundItemDefinitions = require('../data/definitions/ground-items.json');
const FERRY_ROUTES = require('../plugins/world/data/ferries.json').routes;
const { pickVariant, flatten } = require('../plugins/npcs/NpcDialogues.plugin');
const core = PluginManager.getCoreApi();
const noop = () => {};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  RegionManager.init();
});

function makePlayer(username = 'sea-slug-test') {
  const attrs = new Map();
  const items = new Map();
  const messages = [];
  const moves = [];
  const log = [];
  const drops = [];
  const xp = [];
  let full = false;
  let firemaking = 30;
  let location = new core.Location(2717, 3303, 0);
  const inventory = {
    getAmount: id => items.get(id) ?? 0,
    contains: id => (items.get(id) ?? 0) > 0,
    adds: (id, amount = 1) => {
      if (!items.has(id) && inventory.getFreeSlots() <= 0) {
        inventory.full();
        return false;
      }
      items.set(id, (items.get(id) ?? 0) + amount);
      return true;
    },
    forceAdd: (_player, item) => {
      const id = item.getId();
      const amount = item.getAmount();
      if (full) {
        drops.push([id, amount]);
        return;
      }
      items.set(id, (items.get(id) ?? 0) + amount);
    },
    deleteNumber: (id, amount = 1) => {
      items.set(id, Math.max(0, (items.get(id) ?? 0) - amount));
      return true;
    },
    getFreeSlots: () => (full ? 0 : 28 - [...items.values()].filter(amount => amount > 0).length),
    isFull: () => full || inventory.getFreeSlots() <= 0,
    full: () => messages.push('Not enough space in your inventory.'),
    // The count-only fixture uses each item id as its slot.
    getSlotForItemId: id => inventory.contains(id) ? id : -1,
    get: id => inventory.contains(id) ? new core.Item(id, 1) : null,
    setItem(id, item) {
      inventory.deleteNumber(id);
      inventory.adds(item.getId(), item.getAmount());
      return inventory;
    },
    refreshItems: noop,
    getItems: () => [],
  };
  const sender = new Proxy({}, { get: (_target, prop) => (...args) => { log.push([String(prop), ...args]); return sender; } });
  return {
    attrs, items, messages, moves, log, drops, xp,
    setFull(value) { full = value; },
    setFiremaking(value) { firemaking = value; },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    getAttribute: key => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory,
    getEquipment: () => ({ get: () => null }),
    getSkillManager: () => ({
      getCurrentLevel: () => firemaking,
      addExperiences: (skill, amount) => xp.push([skill, amount]),
    }),
    getUsername: () => username,
    getPrivateArea: () => null,
    getPacketSender: () => sender,
    getDialogueManager: () => ({ isActive: () => false, getCurrent: () => null, startDialogues: noop, handleResume: noop, reset: noop }),
    getLocation: () => location,
    getMovementQueue: () => ({ didMovePreviousCycle: () => false }),
    moveTo: next => { location = next; moves.push([next.getX(), next.getY(), next.getZ()]); },
    performAnimation: animation => log.push(['performAnimation', animation.getId?.() ?? animation.id]),
    performGraphic: graphic => log.push(['performGraphic', graphic.getId?.() ?? graphic.id]),
    sendMessage: text => messages.push(text),
    isRegistered: () => true,
  };
}

function harness() {
  const events = {};
  const variants = [];
  const conditions = [];
  const objectInteraction = [];
  const itemOnItem = [];
  const itemActions = [];
  const npcInteractions = [];
  const submittedTasks = [];
  const transcriptCalls = [];
  const groundItems = [];
  const spawnedNpcs = [];
  const removedNpcs = [];
  const playerLogin = [];
  const playerLogout = [];
  const trips = [];
  const dampSticksSpawn = groundItemDefinitions.find(entry =>
    entry.id === core.ItemIdentifiers.DAMP_STICKS && entry.location?.x === 2784 && entry.location?.y === 3289);
  assert.ok(dampSticksSpawn, 'the canonical public damp-sticks spawn is configured');
  // The real static spawn loader handles its short respawn; this fixture is shared by all players.
  const worldGroundItems = [{
    item: new core.Item(dampSticksSpawn.id, dampSticksSpawn.amt),
    position: new core.Location(dampSticksSpawn.location.x, dampSticksSpawn.location.y, dampSticksSpawn.location.z),
    owner: null,
    respawn: dampSticksSpawn.respawn,
  }];
  const testCore = { ...core, TaskManager: { submit: task => submittedTasks.push(task) } };
  const api = new Proxy({
    core: testCore,
    persistAttribute: noop,
    onNpcDialogueVariant: handler => variants.push(handler),
    onNpcDialogueCondition: handler => conditions.push(handler),
    onObjectInteraction: handler => objectInteraction.push(handler),
    onObjectRoute: noop,
    onItemOnItem: (nameOrHandler, otherName, namedHandler) => {
      if (typeof nameOrHandler === 'function') itemOnItem.push(nameOrHandler);
      else if (typeof namedHandler === 'function') itemOnItem.push(namedHandler);
    },
    onItemAction: (name, actions) => itemActions.push({ name, actions }),
    onNpcInteraction: (name, actions) => npcInteractions.push({ name, actions }),
    onPlayerLogin: handler => playerLogin.push(handler),
    onPlayerLogout: handler => playerLogout.push(handler),
    onInterfaceActionButton: noop,
    spawnNpc: definition => {
      const npc = {
        id: definition.id,
        x: definition.x,
        y: definition.y,
        z: definition.z ?? 0,
        owner: definition.owner,
        ownerOnly: !!definition.ownerOnly,
      };
      spawnedNpcs.push(npc);
      return npc;
    },
    removeNpc: npc => removedNpcs.push(npc),
    getItemOnGroundManager: () => ({
      registerLocation: (player, item, position) => {
        const entry = { player, owner: player.getUsername(), item, position };
        groundItems.push(entry);
        return { item };
      },
      // The real manager: an owner-scoped item is only found by its owner, a public one
      // by everybody.
      getGroundItem: (owner, id, position) => {
        const sameTile = entry => entry.position.getX() === position.getX() &&
          entry.position.getY() === position.getY() &&
          entry.position.getZ() === position.getZ();
        const own = groundItems.find(entry => entry.owner === owner &&
          entry.item.getId() === id && sameTile(entry));
        if (own) return own;
        return worldGroundItems.find(entry => entry.item.getId() === id && sameTile(entry)) ?? null;
      },
    }),
    onCustomEvent: (key, handler) => (events[key] ??= []).push(handler),
    emitCustomEvent: (key, event) => {
      // The Ferries plugin takes Holgart's crossings (ferries:travel): recorded, and the player
      // lands where the route's ferries.json row puts them (no trip is sailed).
      if (key === 'ferries:travel') {
        trips.push(event.route);
        const to = FERRY_ROUTES[event.route]?.to;
        if (to) event.player.moveTo(new core.Location(...to));
        event.handled = true;
        (events['ferries:departed'] ??= []).forEach(handler => handler({ player: event.player, route: event.route }));
      }
      (events[key] ??= []).forEach(handler => handler(event));
    },
  }, { get: (target, key) => target[key] ?? noop });

  const original = runtime.startTranscript;
  runtime.startTranscript = (_api, _player, npcId, page, variant, select) => {
    transcriptCalls.push({ npcId, page, variant, ...(select ? { select } : {}) });
    return true;
  };
  // The timed scenes have their own test (sea-slug-scenes.test.cjs); here they are recorded.
  const sceneCalls = [];
  const sceneHooks = {};
  const scenesPath = require.resolve('../plugins/quests/seaslug/Scenes.SeaSlug');
  const realScenes = require.cache[scenesPath];
  const record = name => (...args) => { sceneCalls.push([name, ...args]); };
  require.cache[scenesPath] = { id: scenesPath, filename: scenesPath, loaded: true, exports: (_api, hooks) => {
    Object.assign(sceneHooks, hooks);
    return {
      boatRepair: record('boatRepair'), startKent: record('startKent'), kickPanel: record('kickPanel'),
      crane: record('crane'), interrupted: noop, marker: () => false,
      PANEL: { kickSeq: 4804, kickSound: 3024 },
    };
  } };
  try {
    require('../plugins/quests/quests/SeaSlug.Quest')(api);
  } finally {
    runtime.startTranscript = original;
    if (realScenes) require.cache[scenesPath] = realScenes;
    else delete require.cache[scenesPath];
  }

  return { events, variants, conditions, objectInteraction, itemOnItem, itemActions, npcInteractions,
    submittedTasks, transcriptCalls, groundItems, worldGroundItems, spawnedNpcs, removedNpcs,
    playerLogin, playerLogout, trips, sceneCalls, sceneHooks, quest: runtime.getRegisteredQuests().at(-1) };
}

const N = core.NpcIdentifiers;
const I = core.ItemIdentifiers;
const VAR_SEA_SLUG = 159;
// The platform Holgart (cache id 5070) is what the world's 6241 shows while slug2_npc_track1 is 0;
// the mainland Holgart is the spawn parent 5071, which the server resolves per player to 7324 or 7789.
const PLATFORM_HOLGART = core.NpcIdentifiers.HOLGART_3;
const MAINLAND_HOLGART = core.NpcIdentifiers.HOLGART_7;

const REWARD_LINE = "Here, take these Oyster pearls as a reward. They're worth quite a bit and can be used to make lethal crossbow bolts.";

function variant(h, player, npcId) {
  return h.variants.at(-1)({ player, npcId });
}

function condition(h, player, text, npcId = N.CAROLINE) {
  return h.conditions.at(-1)({ player, npcId, text });
}

function action(h, player, npcId, stepId) {
  const event = { player, npcId, stepId, handled: false };
  h.events['npc-dialogue:action'].forEach(handler => handler(event));
  return event;
}

/** The player continues past one of the player's or the NPC's lines: what its handlers queued for then runs. */
function continued(h, player, npcId, text) {
  const event = { player, npcId, step: { player: text }, text, playing: { page: 'Sea Slug' } };
  h.events['npc-dialogue:line'].forEach(handler => handler(event));
  event.after?.();
}

function wireValue(player) {
  return player.log.filter(row => row[0] === 'sendConfig' && row[1] === VAR_SEA_SLUG).at(-1)?.[2];
}

function takeGroundItem(h, player, itemId) {
  const index = h.groundItems.findIndex(entry =>
    entry.owner === player.getUsername() && entry.item.getId() === itemId);
  assert.notEqual(index, -1, `ground item ${itemId} owned by ${player.getUsername()}`);
  const [entry] = h.groundItems.splice(index, 1);
  player.items.set(itemId, (player.items.get(itemId) ?? 0) + entry.item.getAmount());
  return entry;
}

/** The damp sticks source is the public world fixture until it is picked up. */
function takeDampSticks(h, player) {
  const own = h.groundItems.findIndex(entry =>
    entry.owner === player.getUsername() && entry.item.getId() === I.DAMP_STICKS);
  if (own !== -1) return takeGroundItem(h, player, I.DAMP_STICKS);
  const index = h.worldGroundItems.findIndex(entry => entry.item.getId() === I.DAMP_STICKS);
  assert.notEqual(index, -1, 'a damp sticks source is on the canonical tile');
  const [entry] = h.worldGroundItems.splice(index, 1);
  player.items.set(I.DAMP_STICKS, (player.items.get(I.DAMP_STICKS) ?? 0) + entry.item.getAmount());
  return entry;
}

// The transcript runner: the id index picks the pages, the plugin's variant selector picks
// the variant, and the runner's own flatten/chooseCondition picks the branch.
function resolveTranscript(h, player, npcId) {
  const pages = (dialogueIndex[String(npcId)] ?? [])
    .map(entry => ({
      page: String(entry.page ?? '').replace(/^Transcript:/, ''),
      variants: Array.isArray(entry.variants) ? entry.variants : [],
    }))
    .filter(entry => Object.hasOwn(dialogues, entry.page));
  const choice = h.variants.at(-1)({ player, npcId });
  const wanted = typeof choice === 'string' ? choice : choice?.variant;
  const wantedPage = typeof choice === 'object' ? choice?.page : undefined;
  if (wanted || wantedPage) {
    const page = wantedPage
      ? pages.find(entry => entry.page === wantedPage)
      : pages.find(entry => entry.variants.includes(wanted)) ??
        pages.find(entry => Object.hasOwn(dialogues[entry.page]?.variants ?? {}, wanted));
    if (page) {
      const record = dialogues[page.page];
      const steps = wanted && record?.variants ? record.variants[wanted] : pickVariant(record);
      if (Array.isArray(steps)) return { page: page.page, steps };
    }
  }
  const first = pages.find(entry => pickVariant(dialogues[entry.page]));
  return first ? { page: first.page, steps: pickVariant(dialogues[first.page]) } : { page: null, steps: undefined };
}

function runTranscript(h, player, npcId) {
  const resolved = resolveTranscript(h, player, npcId);
  const steps = flatten(resolved.steps ?? [], {
    resolveCondition: step => h.conditions.at(-1)({
      player, npcId, text: step.text, stepId: step.id,
    }),
  });
  return { page: resolved.page, steps };
}

const actionIds = steps => steps.filter(step => step.type === 'action').map(step => step.id);
const messageIds = steps => steps.filter(step => step.type === 'message').map(step => step.id);
const lineTexts = steps => steps.filter(step => step.type === 'line').map(step => step.text);
const spokenLines = steps => steps.filter(step => typeof step.npc === 'string').map(step => step.npc);
const playerLines = steps => steps.filter(step => typeof step.player === 'string').map(step => step.player);

function rubDrySticks(h, player) {
  const random = Math.random;
  Math.random = () => 0;
  try {
    const event = { player, itemId: I.DRY_STICKS, slot: 0, clickType: 1, handled: false };
    h.itemActions.find(entry => entry.name === 'Dry sticks').actions['Rub-together'](event);
    return event;
  } finally {
    Math.random = random;
  }
}

// Natural registered dispatch to stage 6: no fixture stage writes, no free torch.
function reachTorchStage(h, player) {
  player.items.set(I.SWAMP_PASTE, 1);
  continued(h, player, N.CAROLINE, "Ok, I'll go and see if they're ok.");
  assert.equal(variant(h, player, N.HOLGART), 'talking-to-holgart');
  assert.equal(h.quest.getStage(player), 1);
  action(h, player, N.HOLGART, 'rSdV8b');
  assert.equal(h.quest.getStage(player), 3);
  action(h, player, N.HOLGART, '46f1OE');
  assert.equal(variant(h, player, N.KENNITH), 'at-the-fishing-platform-talking-to-kennith');
  continued(h, player, N.KENNITH, "That's good advice, you stay here and I'll go try and find your father.");
  assert.equal(h.quest.getStage(player), 4);
  assert.equal(variant(h, player, PLATFORM_HOLGART), 'talking-to-holgart-after-talking-to-kennith');
  action(h, player, PLATFORM_HOLGART, 'zUdSJX');
  assert.equal(h.quest.getStage(player), 5);
  assert.equal(variant(h, player, N.KENT), 'at-the-shipwreck-island-talking-to-kent');
  action(h, player, N.KENT, 'EkOxin');
  assert.equal(h.quest.getStage(player), 6);
  action(h, player, N.HOLGART, 'Jn71UA');
}

test('fresh stage 0 reaches completion through the mandatory Quest Helper legs', () => {
  const h = harness();
  const p = makePlayer();
  // Required item from the helper setup list; everything else is earned or
  // generated by the registered handlers below.
  p.items.set(I.SWAMP_PASTE, 1);
  p.setLocation(2717, 3303, 0);

  assert.equal(h.quest.getStage(p), 0, 'fresh stage 0');
  assert.equal(variant(h, p, N.CAROLINE), 'starting-off');
  assert.equal(variant(h, p, N.HOLGART), null, 'Holgart has no Sea Slug line before stage 1');

  continued(h, p, N.CAROLINE, "Ok, I'll go and see if they're ok.");
  assert.equal(h.quest.getStage(p), 1, 'the start, once the player agrees to go');
  assert.equal(variant(h, p, N.CAROLINE), 'starting-off-talking-to-caroline-again');

  assert.equal(variant(h, p, N.HOLGART), 'talking-to-holgart');
  assert.equal(h.quest.getStage(p), 1, 'with the paste in the pack live goes 1 -> 3 (capture tick 38)');
  assert.equal(condition(h, p, 'If the player already has one swamp paste in their inventory:', N.HOLGART), true);
  assert.equal(p.items.get(I.SWAMP_PASTE), 1, 'the paste stays until "You give Holgart the swamp paste."');
  const given = action(h, p, N.HOLGART, 'rSdV8b');
  assert.equal(given.handled, false, 'the hand-in message still shows');
  assert.equal(p.items.get(I.SWAMP_PASTE) ?? 0, 0, 'one swamp paste is consumed');
  assert.equal(h.quest.getStage(p), 3, 'boat repaired');
  const repair = action(h, p, N.HOLGART, 'YlJKOo');
  assert.deepEqual([repair.handled, repair.end], [true, true], 'the conversation ends for the cutscene');
  assert.deepEqual(h.sceneCalls.at(-1), ['boatRepair', p]);

  const sail = action(h, p, N.HOLGART, '46f1OE');
  assert.deepEqual([sail.handled, sail.end], [true, true], 'the trip replaces the arrival message');
  assert.deepEqual(h.trips.at(-1), 'sea-slug-platform', 'Holgart rows to the fishing platform');

  assert.equal(variant(h, p, N.KENNITH), 'at-the-fishing-platform-talking-to-kennith');
  assert.equal(h.quest.getStage(p), 3, 'not while they talk');
  continued(h, p, N.KENNITH, "That's good advice, you stay here and I'll go try and find your father.");
  assert.equal(h.quest.getStage(p), 4, 'first Kennith talk advances to the Kent search');

  assert.equal(variant(h, p, PLATFORM_HOLGART), 'talking-to-holgart-after-talking-to-kennith');
  action(h, p, PLATFORM_HOLGART, 'zUdSJX');
  assert.equal(h.quest.getStage(p), 5, 'sail to the shipwreck island');
  assert.equal(h.trips.at(-1), 'sea-slug-island');

  assert.equal(variant(h, p, N.KENT), 'at-the-shipwreck-island-talking-to-kent');
  const kent = action(h, p, N.KENT, 'EkOxin');
  assert.equal(h.quest.getStage(p), 6, 'Kent reveals the sea slugs');
  assert.deepEqual([kent.handled, kent.end], [true, true], 'his first talk closes before the grab');
  assert.equal(h.sceneCalls.at(-1)[0], 'startKent');
  assert.equal(h.sceneCalls.at(-1)[4], 'at-the-shipwreck-island-talking-to-kent');

  assert.equal(variant(h, p, N.HOLGART_2),
    'at-the-shipwreck-island-talking-to-holgart-again-before-returning-to-the-fishing-platform');
  action(h, p, N.HOLGART_2, 'Jn71UA');
  assert.equal(h.trips.at(-1), 'sea-slug-island-return', 'return to the platform');

  assert.equal(variant(h, p, N.BAILEY), 'rescuing-kennith-talking-to-bailey');
  action(h, p, N.BAILEY, 'G6lOss');
  assert.equal(p.items.get(I.UNLIT_TORCH), 1, 'Bailey hands over the unlit torch');

  p.items.set(I.BROKEN_GLASS_2, 1);
  p.items.set(I.DAMP_STICKS, 1);
  const glass = { player: p, usedItemId: I.BROKEN_GLASS_2, usedWithItemId: I.DAMP_STICKS, usedWithItemSlot: I.DAMP_STICKS, handled: false };
  h.itemOnItem.forEach(handler => handler(glass));
  assert.equal(glass.handled, true);
  assert.equal(p.items.get(I.BROKEN_GLASS_2), 1, 'the broken glass is kept (capture tick 276)');
  assert.equal(p.items.get(I.DAMP_STICKS) ?? 0, 0, 'damp sticks are consumed');
  assert.equal(p.items.get(I.DRY_STICKS), 1, 'dry sticks are made');
  assert.ok(p.log.some(row => row[0] === 'performAnimation' && row[1] === 4809), 'seaslug_player_drying_sticks');
  assert.ok(p.log.some(row => row[0] === 'performGraphic' && row[1] === 791), 'seaslug_drying_sticks');

  const random = Math.random;
  Math.random = () => 0;
  try {
    const rub = { player: p, itemId: I.DRY_STICKS, slot: 0, clickType: 1, handled: false };
    const dry = h.itemActions.find(entry => entry.name === 'Dry sticks');
    dry.actions['Rub-together'](rub);
    assert.equal(rub.handled, true);
  } finally {
    Math.random = random;
  }
  assert.equal(p.items.get(I.LIT_TORCH), 1, 'the unlit torch becomes lit');
  assert.equal(p.items.get(I.UNLIT_TORCH) ?? 0, 0);
  assert.equal(p.items.get(I.DRY_STICKS), 1, 'the dry sticks stay in the pack (capture tick 297)');
  assert.equal(h.quest.getStage(p), 7, 'torch lit');
  assert.equal(wireValue(p), 7, 'stage 7 is mirrored to varp 159');
  assert.ok(p.log.some(row => row[0] === 'sendSound' && row[1] === 3028), 'slug_torch_lit');

  assert.equal(variant(h, p, N.KENNITH), 'rescuing-kennith-talking-to-kennith');
  continued(h, p, N.KENNITH, "Okay, you wait here and I'll go figure another way to get you out.");
  assert.equal(h.quest.getStage(p), 8, 'Kennith asks for an escape route');

  assert.equal(condition(h, p, 'If the player kicks the loose panel near Kennith after talking to Bailey:',
    N.BAILEY), true);
  const panel = { player: p, objectId: 18251, location: { x: 2768, y: 3289, z: 1 }, handled: false };
  h.objectInteraction.forEach(handler => handler(panel));
  assert.equal(panel.handled, true, 'the raw multi-loc panel id is claimed');
  assert.deepEqual(h.sceneCalls.at(-1), ['kickPanel', p], 'the timed kick plays');
  h.sceneHooks.onPanelOpened(p);
  assert.equal(h.quest.getStage(p), 9, 'the wall panel opens');

  assert.equal(variant(h, p, N.KENNITH),
    'freeing-kennith-talking-to-kennith-after-making-a-hole-in-the-wall');
  continued(h, p, N.KENNITH, "Ok, when you have I'll come out.");
  assert.equal(h.quest.getStage(p), 10, 'Kennith is ready for the crane');

  p.setLocation(2800, 3300, 0);
  assert.equal(condition(h, p, 'If the player is too far away from the crane:', N.BAILEY), true);
  assert.equal(condition(h, p, 'If the player is one tile from the crane:', N.BAILEY), false);
  const remoteCrane = { player: p, objectId: 18327, location: { x: 2500, y: 3300, z: 0 }, handled: false };
  h.objectInteraction.forEach(handler => handler(remoteCrane));
  assert.equal(remoteCrane.handled, false, 'an unrelated crane loc does not start Kennith rescue');

  // Live refuses beside the crane's west side (2769,3287, tick 365) and works from its north controls.
  p.setLocation(2769, 3287, 1);
  assert.equal(condition(h, p, 'If the player is too far away from the crane:', N.BAILEY), true);
  const refused = { player: p, objectId: 18327, location: { x: 2770, y: 3287, z: 1 }, handled: false };
  h.objectInteraction.forEach(handler => handler(refused));
  assert.deepEqual(h.transcriptCalls.at(-1),
    { npcId: N.BAILEY, page: 'Sea Slug', variant: 'freeing-kennith-using-the-crane' });
  p.setLocation(2771, 3291, 1);
  assert.equal(condition(h, p, 'If the player is too far away from the crane:', N.BAILEY), false);
  assert.equal(condition(h, p, 'If the player is one tile from the crane:', N.BAILEY), true);
  const crane = { player: p, objectId: 18327, location: { x: 2770, y: 3287, z: 1 }, handled: false };
  h.objectInteraction.forEach(handler => handler(crane));
  assert.equal(crane.handled, true);
  assert.deepEqual(h.sceneCalls.at(-1), ['crane', p], 'the crane cutscene plays');
  h.sceneHooks.onCraneDone(p);
  assert.equal(h.quest.getStage(p), 11, 'Kennith is lowered to Holgart');

  assert.equal(variant(h, p, PLATFORM_HOLGART), 'freeing-kennith-talking-to-holgart');
  action(h, p, PLATFORM_HOLGART, 'i9MI4w');
  assert.equal(h.trips.at(-1), 'sea-slug-witchaven', 'return to Witchaven');

  assert.equal(variant(h, p, N.CAROLINE), 'freeing-kennith-talking-to-caroline');
  const pearls = { player: p, npcId: N.CAROLINE, step: { type: 'line', speaker: 'Caroline', text: REWARD_LINE }, text: REWARD_LINE, playing: { page: 'Sea Slug' } };
  h.events['npc-dialogue:line'].forEach(handler => handler(pearls));
  assert.equal(h.quest.getStage(p), 11, 'not while the line is up');
  pearls.after();
  assert.equal(h.quest.getStage(p), 12, 'quest complete');
  assert.equal(h.quest.isComplete(p), true);
  assert.equal(wireValue(p), 12, 'completion is sent on varp 159 at the cache threshold');
  assert.equal(p.items.get(I.OYSTER_PEARLS), 1, 'one oyster pearls reward');
  assert.deepEqual(p.xp, [[core.Skill.FISHING, 7175]], '7175 Fishing XP');

  action(h, p, N.CAROLINE, 'U0muMo');
  pearls.after();
  assert.equal(p.items.get(I.OYSTER_PEARLS), 1, 'the reward is granted once');
  assert.equal(p.xp.length, 1, 'the XP reward is granted once');
});

test('the stage-8 wall multiloc exposes and dispatches its real Kick action', () => {
  const h = harness();
  const p = makePlayer('sea-slug-panel-cache');
  h.quest.setStage(p, 8);
  const sender = new Proxy({
    getVarp: id => id === VAR_SEA_SLUG ? 8 : 0,
    getVarbit: () => 0,
  }, { get: (target, key) => target[key] ?? ((...args) => { p.log.push([String(key), ...args]); }) });
  p.getPacketSender = () => sender;

  const tile = new core.Location(2768, 3289, 1);
  const visible = ObjectDefinition.forPlayer(18251, p);
  assert.equal(visible.id, 18381, 'varp 159 stage 8 transforms the placed base loc to Badly repaired wall');
  assert.equal(visible.getInteractions()[0], 'Kick');
  const object = MapObjects.getPrivateArea(p, visible.id, tile);
  assert.ok(object, 'the client-visible transformed id resolves to its placed base map loc');
  assert.equal(object.getId(), 18251, 'the plugin callback receives the raw map loc id');

  const event = { player: p, object, objectId: object.getId(), location: { x: 2768, y: 3289, z: 1 }, handled: false };
  h.objectInteraction.forEach(handler => handler(event));
  assert.equal(event.handled, true);
  assert.deepEqual(h.sceneCalls.at(-1), ['kickPanel', p], 'stage 8 plays the timed kick');
  h.sceneHooks.onPanelOpened(p);
  assert.equal(h.quest.getStage(p), 9, 'the kick completes the wall transition');

  // Before stage 8 the transcript's "But nothing interesting happens." plays, with the kick.
  h.quest.setStage(p, 6);
  h.objectInteraction.forEach(handler => handler({ ...event, handled: false }));
  assert.equal(h.transcriptCalls.at(-1).variant, 'at-the-fishing-platform-subsequent-dialogue-with-kennith');
  assert.equal(h.quest.getStage(p), 6);
});

test('helper loadSteps keys map onto durable stages 1-12 and varp 159, including login replay', () => {
  const h = harness();
  const p = makePlayer();

  assert.equal(h.quest.varpId, VAR_SEA_SLUG);
  assert.equal(h.quest.varbitId, undefined, 'Sea Slug is a full varp, not a varbit');
  assert.equal(h.quest.completionValue, 12);

  // Helper loadSteps keys are 0..11; the durable stages omit 0 and run 1..12.
  const helperToDurable = stage => stage + 1;
  for (let helper = 0; helper <= 11; helper++) {
    const stage = helperToDurable(helper);
    h.quest.setStage(p, stage);
    assert.equal(wireValue(p), stage, `helper ${helper} -> durable stage ${stage} -> varp 159`);
  }

  h.quest.setStage(p, 12);
  assert.equal(wireValue(p), 12);
  assert.equal(h.quest.isComplete(p), true);

  // Existing saves are already in the durable numbering; replay must not renumber them.
  h.quest.setStage(p, 11);
  p.log.length = 0;
  runtime.sendQuestVarps({ player: p });
  assert.equal(wireValue(p), 11, 'stage 11 replays on login');
  h.quest.setStage(p, 12);
  p.log.length = 0;
  runtime.sendQuestVarps({ player: p });
  assert.equal(wireValue(p), 12, 'completed stage 12 replays on login');
});

test('completed players get the named-NPC post-quest pages, not the in-quest lines', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 12);

  assert.deepEqual(variant(h, p, N.CAROLINE), { page: 'Caroline', variant: 'after-sea-slug' });
  assert.ok(dialogues.Caroline.variants['after-sea-slug']?.length);
  assert.ok(dialogueIndex['5067'].some(entry => entry.page === 'Transcript:Caroline' &&
    entry.variants.includes('after-sea-slug')));

  for (const [npcId, page, variantName] of [
    [N.KENNITH, 'Kennith', 'standard-dialogue-after-completion-of-sea-slug'],
    [N.KENT, 'Kent', 'standard-dialogue-after-completion-of-sea-slug'],
    [N.BAILEY, 'Bailey', 'standard-dialogue-after-sea-slug-quest'],
  ]) {
    assert.equal(variant(h, p, npcId), null, `${page} falls back to its named page after completion`);
    assert.ok(dialogues[page].variants[variantName]?.length, `${page} has the canonical post-quest variant`);
    assert.ok(dialogueIndex[String(npcId)].some(entry => entry.page === `Transcript:${page}` &&
      entry.variants.includes(variantName)));
  }
  assert.equal(variant(h, p, N.HOLGART), null, 'Holgart is released for the shared Slug Menace conversations');
});

test('early and out-of-order interactions do not reach late stage effects', () => {
  const h = harness();
  const p = makePlayer();

  assert.equal(variant(h, p, N.HOLGART), null, 'stage 0 Holgart stays on the generic pre-quest page');
  assert.equal(condition(h, p, 'If the player is one tile from the crane:', N.BAILEY), false,
    'the crane is inert before the crane stage');

  h.quest.setStage(p, 6);
  assert.equal(condition(h, p, 'If the player is one tile from the crane:', N.BAILEY), false);
  const crane = { player: p, objectId: 18327, location: { x: 2770, y: 3287, z: 1 }, handled: false };
  h.objectInteraction.forEach(handler => handler(crane));
  assert.equal(h.sceneCalls.some(([name]) => name === 'crane'), false, 'no cutscene before the crane stage');
  assert.equal(h.transcriptCalls.at(-1).variant, 'rescuing-kennith-interacting-with-the-items');
  h.sceneHooks.onCraneDone(p);
  assert.equal(h.quest.getStage(p), 6, 'an early crane rotation does not save Kennith');

  h.quest.setStage(p, 7);
  assert.equal(condition(h, p, 'If the player kicks the loose panel near Kennith after talking to Bailey:',
    N.BAILEY), false, 'the panel stays shut before Kennith asks for an escape route');
});

test('a lost torch after the torch stage is replaced through Bailey', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 7);

  assert.equal(variant(h, p, N.BAILEY), 'rescuing-kennith-talking-to-bailey');
  assert.equal(condition(h, p, 'If the player loses their unlit torch:', N.BAILEY), true);

  // The transcript runner picks the lost-torch branch, not the hand-out.
  const { page, steps } = runTranscript(h, p, N.BAILEY);
  assert.equal(page, 'Sea Slug');
  assert.ok(playerLines(steps).includes("I've managed to lose my torch."));
  assert.deepEqual(actionIds(steps), ['o9pnQL'], 'the lost-torch branch is chosen');
  assert.ok(!actionIds(steps).includes('G6lOss'));

  action(h, p, N.BAILEY, 'o9pnQL');
  assert.equal(p.items.get(I.UNLIT_TORCH), 1, 'Bailey gives a replacement torch');
  assert.equal(h.quest.getStage(p), 7, 'recovery does not change stage');
});

test('Bailey hands the torch over on the free-space branch, not the lost-torch branch', () => {
  const h = harness();
  const p = makePlayer('sea-slug-handout');
  reachTorchStage(h, p);

  const { page, steps } = runTranscript(h, p, N.BAILEY);
  assert.equal(page, 'Sea Slug');
  assert.deepEqual(actionIds(steps), ['G6lOss'], 'the one-free-space branch is chosen');
  assert.deepEqual(messageIds(steps), ['05RBJj'], '"Bailey gives you a torch." (capture tick 248)');
  const box = { player: p, npcId: N.BAILEY, stepId: '05RBJj', kind: 'message', handled: false };
  h.events['npc-dialogue:action'].forEach(handler => handler(box));
  assert.deepEqual(box.box, { items: [I.UNLIT_TORCH] }, 'shown as the torch item box');
  assert.equal(p.items.get(I.UNLIT_TORCH) ?? 0, 0, 'the torch comes after the box');
  assert.ok(lineTexts(steps).includes(
    'I doubt the fishermen will come near you if you can get this torch lit.'));
  assert.ok(!playerLines(steps).includes("I've managed to lose my torch."));
  assert.ok(!lineTexts(steps).includes('That was silly, fortunately I have another. Here, take it.'));

  action(h, p, N.BAILEY, 'G6lOss');
  assert.equal(p.items.get(I.UNLIT_TORCH), 1, 'the hand-out grants the torch');

  // Talking to him again with the torch in hand is the "find a way to light it" line.
  assert.equal(variant(h, p, N.BAILEY), 'rescuing-kennith-talking-to-bailey-again-with-the-unlit-torch');
});

test('Bailey drops the torch on the floor when the bag is full', () => {
  const h = harness();
  const p = makePlayer('sea-slug-fullbag');
  reachTorchStage(h, p);
  p.setFull(true);

  const { steps } = runTranscript(h, p, N.BAILEY);
  assert.ok(messageIds(steps).includes('wKrin9'), 'the full-bag branch is chosen');
  assert.deepEqual(actionIds(steps), ['ab-u4V']);
  assert.ok(!actionIds(steps).includes('G6lOss'), 'the hand-out branch is not taken');
});

test('the platform Holgart is the world spawn: the quest spawns none of its own', () => {
  const h = harness();
  const p = makePlayer('sea-slug-platform');
  for (const stage of [1, 4, 5, 8, 11, 12]) {
    h.quest.setStage(p, stage);
    h.playerLogin.forEach(handler => handler({ player: p }));
  }
  assert.equal(h.spawnedNpcs.length, 0, "6241 at 2782,3276 shows Holgart (5070) while slug2_npc_track1 is 0");
});

test("Holgart's Travel rows the leg the stage and dock give, from the boat repair on", () => {
  const h = harness();
  const p = makePlayer('sea-slug-travel');
  const travel = h.npcInteractions.find(entry => entry.name === 'Holgart').actions.Travel;
  const go = (stage, x, y) => {
    h.quest.setStage(p, stage);
    p.setLocation(x, y, 0);
    const before = h.trips.length;
    const result = travel({ player: p });
    return result === false ? null : h.trips.slice(before).at(-1) ?? null;
  };
  // Before the repair Holgart is 7324, which has no Travel; the server refuses it too.
  assert.equal(go(2, 2721, 3305), null);
  // Live: Travel at stage 3 (capture tick 78), from the island at 6 (220), from the platform at 11 (420).
  assert.equal(go(3, 2721, 3305), 'sea-slug-platform');
  assert.equal(go(6, 2797, 3322), 'sea-slug-island-return');
  assert.equal(go(11, 2781, 3274), 'sea-slug-witchaven');
  // Ours: the stage 4 platform Travel takes the Talk-to's island leg.
  assert.equal(go(4, 2781, 3274), 'sea-slug-island');
  assert.equal(h.quest.getStage(p), 5);
  // Ours: stage 5 back on the platform before meeting Kent, Travel goes to the island too.
  assert.equal(go(5, 2781, 3274), 'sea-slug-island');
  assert.equal(go(3, 2781, 3274), 'sea-slug-witchaven');
});

test("Holgart's words follow where he is: the platform Holgart rows back, Witchaven's rows out (issue 6879)", () => {
  const h = harness();
  const p = makePlayer('sea-slug-places');
  const at = (stage, x, y) => {
    h.quest.setStage(p, stage);
    p.setLocation(x, y, 0);
    return variant(h, p, N.HOLGART);
  };
  const SHORE = 'talking-to-holgart-talking-to-holgart-after-fixing-the-boat';
  const PLATFORM = 'at-the-fishing-platform-talking-to-holgart-at-the-fishing-platform';
  const ISLAND_RETURN = 'at-the-shipwreck-island-talking-to-holgart-again-before-returning-to-the-fishing-platform';
  // Stage 3 off the boat (2782,3273): the platform Holgart offers the way back, not the platform.
  assert.equal(at(3, 2782, 3273), PLATFORM);
  assert.equal(at(3, 2721, 3305), SHORE);
  assert.equal(at(4, 2782, 3273), 'talking-to-holgart-after-talking-to-kennith');
  assert.equal(at(5, 2782, 3273), 'talking-to-holgart-after-talking-to-kennith', 'Ours: back to the island before Kent');
  assert.equal(at(5, 2800, 3320), 'at-the-shipwreck-island-talking-to-holgart');
  assert.equal(at(6, 2800, 3320), ISLAND_RETURN);
  for (const stage of [6, 7, 8, 9, 10]) {
    assert.equal(at(stage, 2782, 3273), PLATFORM, `stage ${stage} on the platform`);
    assert.equal(at(stage, 2721, 3305), SHORE, `stage ${stage} at Witchaven`);
  }
  assert.equal(at(11, 2782, 3273), 'freeing-kennith-talking-to-holgart');
  assert.equal(at(11, 2721, 3305), SHORE, 'Ours: Witchaven never rows to Witchaven');

  // The platform talk's "Okay, let's go back." rows to Witchaven and lands there.
  h.quest.setStage(p, 3);
  p.setLocation(2782, 3273, 0);
  action(h, p, N.HOLGART, 'w8c3IN');
  assert.equal(h.trips.at(-1), 'sea-slug-witchaven');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2722, 3305]);
  assert.equal(variant(h, p, N.HOLGART), SHORE);
});

test("Holgart's Travel yields once The Slug Menace has his boat (its capture, ticks 1441, 5164)", () => {
  const h = harness();
  const p = makePlayer('sea-slug-boat-lost');
  const travel = h.npcInteractions.find(entry => entry.name === 'Holgart').actions.Travel;
  h.quest.setStage(p, 12);
  p.setLocation(2721, 3305, 0);
  let lost = false;
  (h.events['sea-slug:holgart-boat'] ??= []).push((request) => { if (request.player === p && lost) request.lost = true; });
  const before = h.trips.length;
  lost = true;
  assert.equal(travel({ player: p }), false, 'left to The Slug Menace');
  assert.equal(h.trips.length, before, 'no crossing');
  lost = false;
  assert.notEqual(travel({ player: p }), false);
  assert.equal(h.trips.at(-1), 'sea-slug-platform');
});

test('a completed player gets the canonical Holgart page, not the Sea Slug lines', () => {
  const h = harness();
  const p = makePlayer('sea-slug-post');

  // Before the completion the Sea Slug page owns the return home, from the platform.
  h.quest.setStage(p, 11);
  p.setLocation(2782, 3273, 0);
  const before = runTranscript(h, p, MAINLAND_HOLGART);
  assert.equal(before.page, 'Sea Slug');
  assert.equal(variant(h, p, MAINLAND_HOLGART), 'freeing-kennith-talking-to-holgart');

  // After it the plugin releases him and the named page plays its standard dialogue.
  h.quest.setStage(p, 12);
  assert.equal(variant(h, p, MAINLAND_HOLGART), null, 'Holgart is released to his named page');
  const after = runTranscript(h, p, MAINLAND_HOLGART);
  assert.equal(after.page, 'Holgart');
  assert.ok(spokenLines(after.steps).includes("Well hello. Beautiful day isn't it."));
  assert.ok(!playerLines(after.steps).includes('Did you get the kid back to shore?'),
    'the Sea Slug return line is not replayed');
});

test('natural torch route uses the damp sticks at the canonical tile and never consumes dry sticks without a torch', () => {
  const h = harness();
  const p = makePlayer('sea-slug-normal');
  reachTorchStage(h, p);

  // The public world fixture is the source while it lasts: the quest adds no second one.
  const copies = h.groundItems.filter(entry => entry.item.getId() === I.DAMP_STICKS);
  assert.equal(copies.length, 0, 'no player copy while the public fixture is there');
  const fixture = h.worldGroundItems.find(entry => entry.item.getId() === I.DAMP_STICKS);
  assert.ok(fixture, 'the damp sticks fixture is on the canonical tile');
  assert.deepEqual(
    [fixture.position.getX(), fixture.position.getY(), fixture.position.getZ()],
    [2784, 3289, 0]
  );

  takeDampSticks(h, p);
  p.items.set(I.BROKEN_GLASS_2, 1);
  const glass = { player: p, usedItemId: I.BROKEN_GLASS_2, usedWithItemId: I.DAMP_STICKS, usedWithItemSlot: I.DAMP_STICKS, handled: false };
  h.itemOnItem.forEach(handler => handler(glass));
  assert.equal(p.items.get(I.DRY_STICKS), 1, 'glass turns the player-owned sticks into dry sticks');

  const noTorch = rubDrySticks(h, p);
  assert.equal(noTorch.handled, true);
  assert.equal(p.items.get(I.DRY_STICKS), 1, 'dry sticks survive the no-torch outcome');
  assert.equal(p.items.get(I.LIT_TORCH) ?? 0, 0);
  assert.equal(h.quest.getStage(p), 6, 'no-torch rub cannot advance the torch stage');

  action(h, p, N.BAILEY, 'G6lOss');
  assert.equal(p.items.get(I.UNLIT_TORCH), 1, 'normal Bailey handout still works');
  rubDrySticks(h, p);
  assert.equal(p.items.get(I.LIT_TORCH), 1);
  assert.equal(p.items.get(I.DRY_STICKS), 1, 'the sticks are kept when the torch lights too (capture tick 297)');
  assert.equal(h.quest.getStage(p), 7);
});

test('damp sticks use the canonical shared spawn with the smallest supported respawn delay', () => {
  const spawn = groundItemDefinitions.find(entry =>
    entry.id === I.DAMP_STICKS && entry.location?.x === 2784 && entry.location?.y === 3289);
  assert.deepEqual(spawn?.location, { x: 2784, y: 3289, z: 0 });
  // OSRS lists 0 ticks; the loader reserves 0 for a permanent fixture, so one tick
  // is the shortest repeatable source this server can represent.
  assert.equal(spawn.respawn, 1);

  const h = harness();
  const p1 = makePlayer('sea-slug-sticks-a');
  const p2 = makePlayer('sea-slug-sticks-b');
  reachTorchStage(h, p1);
  reachTorchStage(h, p2);
  assert.equal(h.worldGroundItems.length, 1, 'both players share one world spawn');
  assert.equal(h.worldGroundItems[0].respawn, 1, 'the core item manager owns replenishment');
  takeDampSticks(h, p1);
  assert.equal(h.worldGroundItems.length, 0, 'pickup removes the current shared copy');
  assert.equal(h.groundItems.some(entry => entry.item.getId() === I.DAMP_STICKS), false,
    'the quest does not create per-player replacements');

  h.quest.setStage(p1, 7);
  h.playerLogin.forEach(handler => handler({ player: p2 }));
  assert.equal(h.groundItems.some(entry => entry.item.getId() === I.DAMP_STICKS), false,
    'stage changes and login do not duplicate the static source');
});

test('Bailey full-bag action ab-u4V drops one recoverable torch and retry hands one over', () => {
  const h = harness();
  const p = makePlayer('sea-slug-full');
  reachTorchStage(h, p);
  p.setLocation(2784, 3276, 0);
  p.setFull(true);

  assert.equal(condition(h, p, 'If the player has no space in their inventory:', N.BAILEY), true);
  action(h, p, N.BAILEY, 'ab-u4V');
  const dropped = () => h.groundItems.filter(entry =>
    entry.owner === p.getUsername() && entry.item.getId() === I.UNLIT_TORCH);
  assert.equal(dropped().length, 1, 'the unlit torch is dropped on the floor');
  assert.deepEqual(
    [dropped()[0].position.getX(), dropped()[0].position.getY(), dropped()[0].position.getZ()],
    [2784, 3276, 0],
    'the drop is at the player tile'
  );
  assert.equal(p.items.get(I.UNLIT_TORCH) ?? 0, 0);

  action(h, p, N.BAILEY, 'ab-u4V');
  assert.equal(dropped().length, 1, 'repeating the action does not duplicate the drop');

  p.setFull(false);
  assert.equal(condition(h, p, 'If the player has no space in their inventory:', N.BAILEY), false);
  action(h, p, N.BAILEY, 'G6lOss');
  assert.equal(p.items.get(I.UNLIT_TORCH), 1, 'freeing a slot lets the retry deliver a torch');
});

test('back at Holgart: swamp tar alone does not mend the boat, the paste does', () => {
  const h = harness();
  const p = makePlayer('sea-slug-tar');
  p.items.set(I.SWAMP_TAR, 1);

  continued(h, p, N.CAROLINE, "Ok, I'll go and see if they're ok.");
  assert.equal(variant(h, p, N.HOLGART), 'talking-to-holgart');
  assert.equal(h.quest.getStage(p), 2);
  assert.equal(variant(h, p, N.HOLGART), 'talking-to-holgart-talking-to-holgart-again');
  const asked = () => ['3Vzp8j', 'OtijM_'].map(stepId => h.conditions.at(-1)({ player: p, npcId: N.HOLGART, text: 'If the player has swamp tar:', stepId }));
  assert.deepEqual(asked(), [true, false], "I'm afraid not.");
  action(h, p, N.HOLGART, '9PPZhe');
  assert.equal(h.quest.getStage(p), 2, 'nothing to mend it with');

  p.items.set(I.SWAMP_PASTE, 1);
  assert.equal(variant(h, p, N.HOLGART), 'talking-to-holgart-talking-to-holgart-again');
  assert.deepEqual(asked(), [false, true], 'Yes, I have some here.');
  const repair = action(h, p, N.HOLGART, '9PPZhe');
  assert.deepEqual([repair.handled, repair.end], [true, true], 'the conversation ends for the cutscene');
  assert.deepEqual([p.items.get(I.SWAMP_PASTE) ?? 0, p.items.get(I.SWAMP_TAR), h.quest.getStage(p)], [0, 1, 3]);
  assert.deepEqual(h.sceneCalls.at(-1), ['boatRepair', p]);
});
