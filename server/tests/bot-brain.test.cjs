// Run after `yarn build`: node --test tests/bot-brain.test.cjs
const assert = require('node:assert/strict');
const { afterEach, before, test } = require('node:test');
// Accounts writes its file to this path; keep it off the real data/saves, before `dist` is required.
process.env.TSPS_ACCOUNTS_FILE = require('node:path').join(require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'accounts-')), 'accounts.json');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize();
  require('../plugins/items/ItemDefinitionLoader.plugin').register({
    log() {}, onPlayerLogin() {}, registerContentEndpoint() {},
  });
});
const { BotBrain } = require('../plugins/bots/brain/Brain.PlayerBots');
const {
  buildPvpSeekIndex,
  nearby,
  activeTargetCount,
  hotspotFightCount,
  trackEngagement,
} = require('../plugins/bots/scripts/pvp/PvpSeekIndex.PlayerBots');

const fakePlayer = (name = 'bot', x = 3100, y = 3600) => ({
  getUsername: () => name,
  isRegistered: () => true,
  isPlayerBot: () => true,
  getDisplayName() { return this.displayName || name; },
  setDisplayName(value) { this.displayName = value; },
  getForceMovement: () => null,
  getMovementQueue: () => ({ size: () => 0 }),
  getLocation: () => ({ getX: () => x, getY: () => y, getZ: () => 0 }),
});

/** Registry stub that counts capacity slots and records cooldown blocks. */
function fakeRegistry(next = []) {
  const slots = new Map();
  const blocked = [];
  return {
    slots,
    blocked,
    occupy: (a) => slots.set(a.id, (slots.get(a.id) ?? 0) + 1),
    release: (a) => slots.set(a.id, (slots.get(a.id) ?? 0) - 1),
    blockActivity: (_, id) => blocked.push(id),
    pickActivity: () => next.shift() ?? null,
    resolversFor: (req) => req.resolvers ?? [],
  };
}

/**
 * Runs the skilling steps (plugins/bots/scripts/skilling) on a test's fake world: sdk.server reads
 * its core overrides, object search and routes, and the bot's clicks are recorded in
 * `world.clicks` (`[name, ...args]`), each also handed to `world.onClick(name, args, player)`.
 * Objects the fake object search returned resolve as map objects. Undone after each test.
 */
let skillingWorldBound = false;
function skillingWorld(world) {
  const sdkServer = require('../plugins/sdk/Server.PlayerSdk');
  const real = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  const seen = [];
  const search = world.objectSearch;
  const objectSearch = search && {
    ...search,
    findCandidatesByIds: (...args) => {
      const found = search.findCandidatesByIds?.(...args) ?? [];
      seen.push(...found);
      return found;
    },
  };
  // The real core API (its properties are read-only), with the test's own parts in place.
  const descriptors = Object.getOwnPropertyDescriptors(real);
  for (const descriptor of Object.values(descriptors)) descriptor.configurable = true;
  const core = Object.create(Object.getPrototypeOf(real), descriptors);
  const put = (key, value) => Object.defineProperty(core, key, { value, writable: true, configurable: true, enumerable: true });
  put('RsmodRouteFinding', undefined);
  for (const [key, value] of Object.entries(world.core ?? {})) put(key, value);
  put('MapObjects', world.core?.MapObjects ?? {
    get: (id, loc, area) => seen.find((object) => object.getId() === id && object.getLocation().getX() === loc.getX() &&
      object.getLocation().getY() === loc.getY() && object.getLocation().getZ() === loc.getZ()) ?? real.MapObjects.get(id, loc, area),
  });
  sdkServer.bindCore(core);
  sdkServer.bindBotWorld({ ...world, core, objectSearch });
  world.clicks = [];
  const click = (player, name) => (...args) => {
    world.clicks.push([name, ...args]);
    return world.onClick?.(name, args, player);
  };
  sdkServer.BotServer.prototype.client = function client(handle) {
    const player = sdkServer.BotServer.playerOf(handle);
    const sends = ['sendInteractLoc', 'sendInteractNpc', 'sendUseItemOnLoc', 'sendUseItemOnItem', 'sendDropItem', 'sendMakeItem',
      'sendShopSell', 'sendCloseShop', 'sendBankWithdraw', 'sendBankDeposit', 'sendBankDepositInventory', 'sendCloseModal',
      'sendSetAutoRetaliate'];
    return {
      ...Object.fromEntries(sends.map((name) => [name, click(player, name)])),
      getCreationMenu: () => world.creationMenu?.(player) ?? null,
      getShop: () => world.shop?.(player) ?? null,
      isBankOpen: () => world.bankOpen?.(player) === true,
      getBankItems: () => world.bankItems?.(player) ?? [],
    };
  };
  skillingWorldBound = true;
  return world;
}
const realBotClient = require('../plugins/sdk/Server.PlayerSdk').BotServer.prototype.client;
afterEach(() => {
  if (!skillingWorldBound) return;
  const sdkServer = require('../plugins/sdk/Server.PlayerSdk');
  sdkServer.BotServer.prototype.client = realBotClient;
  sdkServer.bindCore(null);
  sdkServer.bindBotWorld(null);
  skillingWorldBound = false;
});

const action = (id, results) => ({ id, update: () => results.shift() ?? 'running' });
const tickN = (brain, n) => { for (let i = 0; i < n; i++) brain.tick(i); };

test('one-shot graph completion leaves the bot idle instead of reassignment loops', () => {
  let picks = 0;
  const registry = fakeRegistry();
  registry.pickActivity = () => { picks++; return null; };
  const brain = new BotBrain({ player: fakePlayer(), state: {}, registry, world: {}, nowMs: 0,
    activity: { id: 'custom_single', oneShot: true, repeat: false, actions: [{ id: 'done', update: () => 'success', madeProgress: () => true }] },
  });
  brain.tick(1); brain.tick(2); brain.tick(3);
  assert.equal(brain.stopped, true);
  assert.equal(brain.frames.length, 0);
  assert.equal(picks, 0);
  brain.tick(4);
  assert.equal(picks, 0);
});

test('unmet setup pushes a resolver; the parent resumes once it succeeds', () => {
  let hasAxe = false;
  const resolver = {
    id: 'withdraw_axe', resolver: true,
    actions: [{ id: 'bank', update: () => { hasAxe = true; return 'success'; } }],
  };
  const chop = action('chop', []);
  const activity = {
    id: 'woodcutting', mode: 'woodcutting', repeat: true,
    setup: [{ id: 'axe', check: () => hasAxe, resolvers: [resolver] }],
    actions: [chop],
  };
  const registry = fakeRegistry();
  const state = { mode: 'roaming' };
  const brain = new BotBrain({ player: fakePlayer(), state, registry, activity });
  brain.tick(0);
  assert.equal(brain.frames.at(-1).behaviour.id, 'withdraw_axe');
  tickN(brain, 4);
  assert.equal(brain.frames.length, 1);
  assert.equal(brain.frames[0].action().id, 'chop');
  assert.equal(state.mode, 'woodcutting');
  assert.equal(registry.slots.get('woodcutting'), 1, 'resolvers take no capacity slot');
});

test('a failed activity is blocked, releases its slot and the brain picks the next one', () => {
  const roam = { id: 'roam', mode: 'roaming', actions: [action('wander', [])] };
  const registry = fakeRegistry([roam]);
  const activity = { id: 'mining', mode: 'mining', actions: [action('mine', ['failed'])] };
  const brain = new BotBrain({ player: fakePlayer(), state: {}, registry, activity });
  tickN(brain, 3);
  assert.deepEqual(registry.blocked, ['mining']);
  assert.equal(registry.slots.get('mining'), 0);
  assert.equal(brain.frames[0].behaviour.id, 'roam');
});

test('an ended action takes its pending walk with it', () => {
  const { requestMovement, peekMovementRequest } = require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  // A busy queue keeps the brain from dispatching the walk for real.
  const player = { ...fakePlayer('walker'), getMovementQueue: () => ({ size: () => 1 }) };
  let pendingAtMine = 'unset';
  const bank = { id: 'bank', update: () => { requestMovement(player, 3268, 3169, { reason: 'brain_bank_approach' }); return 'success'; } };
  const mine = { id: 'mine', update: () => { pendingAtMine = peekMovementRequest(player); return 'running'; } };
  const brain = new BotBrain({ player, state: {}, registry: fakeRegistry(), activity: { id: 'mining', repeat: true, actions: [bank, mine] } });
  tickN(brain, 3);
  assert.equal(pendingAtMine, null, 'a booth walk that never completes must not hold up the next action');
});

test('an ended action closes the interface it left open (bank screen after a deposit)', () => {
  let interfaceId = 12;
  let closed = 0;
  const player = {
    ...fakePlayer('banker'), getInterfaceId: () => interfaceId,
    getPacketSender: () => ({ sendInterfaceRemoval: () => { closed += 1; interfaceId = -1; } }),
  };
  const bank = { id: 'bank', update: () => 'success' };
  const train = { id: 'train', update: () => 'running' };
  const brain = new BotBrain({ player, state: {}, registry: fakeRegistry(), activity: { id: 'a', repeat: true, actions: [bank, train] } });
  tickN(brain, 2);
  assert.equal(closed, 1);
  assert.equal(interfaceId, -1, 'the next action starts with no interface open (not busy)');
});

test('the wilderness ditch is jumped across its own axis (north-south piece at 2996,3530-3533)', () => {
  const { resolveJump } = require('../plugins/objects/WildernessDitch.plugin');
  const at = (x, y) => ({ getLocation: () => ({ getX: () => x, getY: () => y }) });
  assert.deepEqual(resolveJump(at(3090, 3520), { x: 3090, y: 3521 }, { x: 3090, y: 3520 }, 0), { dx: 0, dy: 3, direction: 0 });
  assert.deepEqual(resolveJump(at(3090, 3523), { x: 3090, y: 3521 }, { x: 3090, y: 3523 }, 2), { dx: 0, dy: -3, direction: 2 });
  assert.deepEqual(resolveJump(at(2995, 3533), { x: 2996, y: 3533 }, { x: 2995, y: 3533 }, 3), { dx: 3, dy: 0, direction: 1 }, 'west side jumps east');
  assert.deepEqual(resolveJump(at(2998, 3533), { x: 2996, y: 3533 }, { x: 2998, y: 3533 }, 3), { dx: -3, dy: 0, direction: 3 }, 'east side jumps west');
});

test('a bot without a rotation returns to its own activity, never a random one (wilderness pvp bots)', () => {
  const pvp = { id: 'pvp', mode: 'pvp', actions: [action('fight', ['failed'])] };
  const asked = [];
  const registry = { ...fakeRegistry(), pickActivity: (_, __, options) => { asked.push(options); return options.own === 'pvp' ? pvp : null; } };
  const brain = new BotBrain({ player: fakePlayer('WildyBot1'), state: {}, registry, activity: pvp });
  tickN(brain, 3);
  assert.deepEqual(asked[0], { own: 'pvp' }, 'only its own activity, whatever the capacity');
  assert.equal(brain.frames[0]?.behaviour.id, 'pvp');
});

test('cooking: food goes on a fire nearby; with no range or fire about, the bot lights one', () => {
  const Cooking = require('../plugins/skills/Cooking.plugin');
  Cooking._test.setApi({ core: require('../dist/plugins/PluginManager').PluginManager.getCoreApi(), emitCustomEvent() {} });
  const Firemaking = require('../plugins/skills/Firemaking.plugin');
  const { createCookAction } = require('../plugins/bots/scripts/skilling/Cook.PlayerBots');
  const { Skill } = require('../dist/game/model/Skill');
  const { Location: Loc } = require('../dist/game/model/Location');
  const real = { cooking: Cooking.isCookingActive, firemaking: Firemaking.isFiremakingActive,
    canBurn: Firemaking.canPlayerBurnLog, logs: Firemaking.LIGHTABLE_LOGS };
  const RAW_SHRIMPS = 317;
  const LOGS = 1511;
  const items = new Map([[RAW_SHRIMPS, 27]]);
  const used = [];
  let lit = null;
  const fire = { getId: () => 26185, getLocation: () => new Loc(3230, 3220, 0), getDefinition: () => ({ getName: () => 'Fire' }) };
  const objects = [];
  try {
    Cooking.isCookingActive = () => false;
    Firemaking.isFiremakingActive = () => false;
    Firemaking.canPlayerBurnLog = () => true;
    Firemaking.LIGHTABLE_LOGS = [{ itemId: LOGS }];
    const slots = () => [...items].flatMap(([id, n]) => Array.from({ length: n }, () => ({ getId: () => id, getAmount: () => 1 })));
    const world = skillingWorld({
      core: { Skill, World: { getObjects: () => objects } },
      objectSearch: { findCandidatesByIds: () => [] },
      onClick: (name, [slot, ...rest]) => {
        if (name === 'sendUseItemOnLoc') used.push([slots()[slot].getId(), rest[2]]);
        // The tinderbox used on the log.
        if (name === 'sendUseItemOnItem' && slots()[slot].getId() === 590) lit = slots()[rest[0]].getId();
      },
    });
    const a = createCookAction({}, world);
    const player = {
      ...fakePlayer('cook', 3225, 3220),
      getSkillManager: () => ({ getCurrentLevel: () => 1 }),
      getInventory: () => ({
        getItems: slots,
        getAmount: (id) => items.get(id) ?? 0,
        adds: (id, n) => items.set(id, (items.get(id) ?? 0) + n),
        isFull: () => false,
        deleteNumber: () => {},
      }),
      getMovementQueue: () => ({ size: () => 0, walkToObject: (object, { execute }) => execute() }),
    };
    items.set(LOGS, 1);
    assert.equal(a.update({ player, nowMs: 1000 }), 'running');
    assert.equal(lit, LOGS, 'no range or fire nearby: lights one fire with its log (the tinderbox used on it)');
    assert.ok(items.get(590) > 0, 'with a tinderbox it was given (a tool)');
    objects.push(fire);
    a.update({ player, nowMs: 5000 });
    assert.deepEqual(used, [[RAW_SHRIMPS, 26185]], 'then uses the raw food on the fire');
    items.set(RAW_SHRIMPS, 0);
    assert.equal(a.update({ player, nowMs: 9000 }), 'success', 'nothing left to cook');
  } finally {
    Object.assign(Cooking, { isCookingActive: real.cooking });
    Object.assign(Firemaking, { isFiremakingActive: real.firemaking, canPlayerBurnLog: real.canBurn, LIGHTABLE_LOGS: real.logs });
  }
});

test("cooking: a bot leaves Hunter meat its Hunters' Rumours do not unlock", () => {
  const Cooking = require('../plugins/skills/Cooking.plugin');
  const core = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  let rumours = 0;
  const api = { core, emitCustomEvent: (name, request) => { if (name === 'hunter:rumours-completed') request.completed = rumours; } };
  Cooking._test.setApi(api);
  const { createCookAction } = require('../plugins/bots/scripts/skilling/Cook.PlayerBots');
  const { Skill } = require('../dist/game/model/Skill');
  const { Location: Loc } = require('../dist/game/model/Location');
  const { WorldDefinition } = core;
  const KYATT = core.CacheDefinitions.getObjId('hunting_kyatt_meat');
  assert.equal(Cooking.COOKABLE_BY_RAW.get(KYATT)?.rumours, 25, "Wiki (Hunters' Rumours): kyatt cooks after 25 rumours");
  const real = { cooking: Cooking.isCookingActive, members: WorldDefinition.isMembersWorld };
  const used = [];
  const fire = { getId: () => 26185, getLocation: () => new Loc(3230, 3220, 0), getDefinition: () => ({ getName: () => 'Fire' }) };
  try {
    Cooking.isCookingActive = () => false;
    WorldDefinition.isMembersWorld = () => true;
    const world = skillingWorld({
      core: { Skill, World: { getObjects: () => [fire] } },
      objectSearch: { findCandidatesByIds: () => [] },
      onClick: (name, [slot]) => { if (name === 'sendUseItemOnLoc') used.push(slot === 0 ? KYATT : -1); },
    });
    const a = createCookAction({}, world);
    const player = {
      ...fakePlayer('hunter-cook', 3225, 3220),
      getSkillManager: () => ({ getCurrentLevel: () => 99 }),
      getInventory: () => ({ getItems: () => [{ getId: () => KYATT, getAmount: () => 1 }], getAmount: (id) => (id === KYATT ? 1 : 0) }),
      getMovementQueue: () => ({ size: () => 0, walkToObject: (object, { execute }) => execute() }),
    };
    assert.equal(a.update({ player, nowMs: 1000 }), 'success', 'no rumours: nothing it may cook');
    assert.deepEqual(used, []);
    rumours = 25;
    a.update({ player, nowMs: 5000 });
    assert.deepEqual(used, [KYATT], '25 rumours: the kyatt goes on the fire');
  } finally {
    Cooking.isCookingActive = real.cooking;
    WorldDefinition.isMembersWorld = real.members;
    Cooking._test.setApi({ core, emitCustomEvent() {} });
  }
});

test('fishing spots are indexed by the tools they take (from the cache option list)', () => {
  const { spotKeys } = require('../plugins/bots/scripts/skilling/Fish.PlayerBots');
  const spot = (name, actions) => ({ getName: () => name, getId: () => 1520, getActions: () => actions });
  assert.deepEqual(spotKeys(spot('Fishing spot', ['Cage', 'Harpoon', null, null, null])), ['LOBSTER_POT', 'HARPOON']);
  assert.deepEqual(spotKeys(spot('Rod Fishing spot', ['Lure', 'Bait', null, null, null])), ['FLY_FISHING_ROD', 'PIKE_ROD']);
  assert.equal(spotKeys(spot('Goblin', ['Attack'])), null);
});

/** Fishing action scene: a spot the bot cannot route into reach, and one it can. */
function fishingScene(reachableDestX, playerX = 2600, playerY = 3400) {
  const { Location: Loc } = require('../dist/game/model/Location');
  const spotNpc = (x, y, index) => ({
    getIndex: () => index,
    getLocation: () => new Loc(x, y, 0),
    getSpawnPosition: () => new Loc(x, y, 0),
    getDefinition: () => ({ getName: () => 'Fishing spot', getId: () => 1520, getActions: () => ['Cage'] }),
    getId: () => 1520,
    getSize: () => 1,
    isRegistered: () => true,
  });
  const near = spotNpc(2600, 3400, 1);
  const far = spotNpc(2608, 3400, 2);
  const walked = [];
  const world = skillingWorld({
    // The spot's fishing click: the bot walks at that spot.
    onClick: (name, [index]) => { if (name === 'sendInteractNpc') walked.push(index === 1 ? near : far); },
    core: {
      World: { getNpcs: () => [near, far], getNpcsNear: () => [near, far] },
      RsmodRouteFinding: class {
        findRoute({ destX, destY }) { return { success: true, endX: destX, endY: destY }; }
        reachedAbsolute({ destX }) { return destX === reachableDestX; }
      },
    },
    routes: { canReachSpot: () => true },
  });
  const player = {
    ...fakePlayer('fisher', playerX, playerY),
    getPrivateArea: () => null,
    getSize: () => 1,
    getInventory: () => ({ isFull: () => false, getAmount: () => 0, adds: () => {}, deleteNumber: () => {} }),
    getMovementQueue: () => ({ size: () => 0, walkToEntity: (spot) => walked.push(spot) }),
  };
  return { world, player, walked, near, far };
}

test('a fishing spot the bot cannot reach is skipped for a reachable one', () => {
  const { createFishAction } = require('../plugins/bots/scripts/skilling/Fish.PlayerBots');
  const Fishing = require('../plugins/skills/Fishing.plugin');
  const real = { spotTools: Fishing.spotTools, isFishingActive: Fishing.isFishingActive };
  Fishing.spotTools = () => [{ tool: 'LOBSTER_POT', clickType: 1 }];
  Fishing.isFishingActive = () => false;
  try {
    // Only the far spot (2608) can be routed into reach; the near one is locked away.
    const s = fishingScene(2608);
    const a = createFishAction({ tool: 'LOBSTER_POT' }, s.world);
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 10000 }), 'running');
    assert.equal(s.walked.length, 0, 'never walks at the unreachable spot');
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 20000 }), 'running');
    assert.deepEqual(s.walked, [s.far], 'walks at the reachable spot instead');
  } finally {
    Fishing.spotTools = real.spotTools;
    Fishing.isFishingActive = real.isFishingActive;
  }
});

test('a fishing cluster with no reachable spot is dropped, not idled on', () => {
  const { createFishAction } = require('../plugins/bots/scripts/skilling/Fish.PlayerBots');
  const Fishing = require('../plugins/skills/Fishing.plugin');
  const real = { spotTools: Fishing.spotTools, isFishingActive: Fishing.isFishingActive };
  Fishing.spotTools = () => [{ tool: 'LOBSTER_POT', clickType: 1 }];
  Fishing.isFishingActive = () => false;
  try {
    // No spot can be routed into reach: the level-locked Fishing Guild.
    const s = fishingScene(0);
    const a = createFishAction({ tool: 'LOBSTER_POT' }, s.world);
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 10000 }), 'running');
    assert.equal(s.walked.length, 0, 'never walks at any of them');
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 20000 }), 'failed', 'the cluster is abandoned');
  } finally {
    Fishing.spotTools = real.spotTools;
    Fishing.isFishingActive = real.isFishingActive;
  }
});

test('a fishing site whose planning is starved is taken after a short grace, not stood on', () => {
  const { createFishAction } = require('../plugins/bots/scripts/skilling/Fish.PlayerBots');
  const Fishing = require('../plugins/skills/Fishing.plugin');
  const real = { spotTools: Fishing.spotTools, isFishingActive: Fishing.isFishingActive };
  Fishing.spotTools = () => [{ tool: 'LOBSTER_POT', clickType: 1 }];
  Fishing.isFishingActive = () => false;
  try {
    const s = fishingScene(2608);
    s.world.routes.canReachSpot = () => undefined; // the planner's budget is always spent
    const a = createFishAction({ tool: 'LOBSTER_POT' }, s.world);
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 10000 }), 'running');
    assert.equal(s.walked.length, 0, 'waits out the short grace');
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 20000 }), 'running');
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 30000 }), 'running');
    assert.deepEqual(s.walked, [s.far], 'then takes the best cluster and walks at a spot');
  } finally {
    Fishing.spotTools = real.spotTools;
    Fishing.isFishingActive = real.isFishingActive;
  }
});

test('a site walk that produces no movement at all is dropped quickly', () => {
  const { createFishAction } = require('../plugins/bots/scripts/skilling/Fish.PlayerBots');
  const { peekMovementRequest: peek } =
    require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const Fishing = require('../plugins/skills/Fishing.plugin');
  const real = { spotTools: Fishing.spotTools, isFishingActive: Fishing.isFishingActive };
  Fishing.spotTools = () => [{ tool: 'LOBSTER_POT', clickType: 1 }];
  Fishing.isFishingActive = () => false;
  try {
    const s = fishingScene(2608, 2500, 3400);
    s.world.core.World.getNpcsNear = () => []; // none near: the bot is walking to the site
    const a = createFishAction({ tool: 'LOBSTER_POT' }, s.world);
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 10000 }), 'running');
    assert.notEqual(peek(s.player), null, 'walk request to the site is out');
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 20000 }), 'running');
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 30000 }), 'running');
    assert.equal(peek(s.player), null, 'no-movement site walk is dropped and its request cleared');
    assert.equal(a.update({ player: s.player, state: {}, nowMs: 40000 }), 'failed', 'the site is abandoned');
  } finally {
    Fishing.spotTools = real.spotTools;
    Fishing.isFishingActive = real.isFishingActive;
  }
});

for (const outcome of ['success', 'failed']) {
  test(`an overlay hands state.mode back to its parent on ${outcome}`, () => {
    const state = {};
    const registry = fakeRegistry();
    const parent = { id: 'roam', mode: 'roaming', repeat: true, actions: [action('wander', [])] };
    const brain = new BotBrain({ player: fakePlayer(), state, registry, activity: parent });
    brain.tick(0);
    brain.pushActivity({ id: 'pvp_engage', mode: 'pvp', actions: [action('fight', [outcome])] }, 1);
    assert.equal(state.mode, 'pvp');
    tickN(brain, 3);
    assert.equal(state.mode, 'roaming');
    assert.equal(brain.frames.length, 1);
    assert.equal(registry.slots.get('pvp_engage'), 0);
  });
}

test('an exhausted ephemeral brain calls onExhausted instead of picking work', () => {
  let exhausted = 0;
  const registry = fakeRegistry([{ id: 'roam', actions: [action('wander', [])] }]);
  const brain = new BotBrain({
    player: fakePlayer(), state: {}, registry, ephemeral: true,
    onExhausted: () => exhausted++,
    activity: { id: 'bank_trip', actions: [action('bank', ['success'])] },
  });
  tickN(brain, 3);
  assert.equal(exhausted, 1);
  assert.equal(brain.frames.length, 0);
});

test('reset releases every frame slot, not just the top one', () => {
  const registry = fakeRegistry();
  const brain = new BotBrain({
    player: fakePlayer(), state: {}, registry,
    activity: { id: 'roam', actions: [action('wander', [])] },
  });
  brain.pushActivity({ id: 'pvp_engage', actions: [action('fight', [])] }, 0);
  brain.reset();
  assert.equal(registry.slots.get('roam'), 0);
  assert.equal(registry.slots.get('pvp_engage'), 0);
});

test('pvp seek index buckets nearby bots and tracks target caps within a tick', () => {
  const a = fakePlayer('a', 3100, 3600);
  const b = fakePlayer('b', 3105, 3600);
  const far = fakePlayer('far', 3300, 3900);
  const entries = [
    { player: a, state: { mode: 'pvp', pvp: {} } },
    { player: b, state: { mode: 'pvp', pvp: { targetUsername: 'victim', hotspotId: 'edge', phase: 'combat' } } },
    { player: far, state: { mode: 'pvp', pvp: {} } },
  ];
  const index = buildPvpSeekIndex({
    entries,
    world: { getPlayers: () => [] },
    pvpMode: 'pvp',
    isInCombat: () => true,
  });
  const near = nearby(index.botBuckets, a, 16).map((entry) => entry.player.getUsername());
  assert.deepEqual(near.sort(), ['a', 'b']);
  assert.equal(index.entryByPlayer.get(a), entries[0]);
  assert.equal(activeTargetCount(index, 'victim'), 1);
  assert.equal(activeTargetCount(index, 'victim', 'b'), 0, 'a bot does not count against itself');
  trackEngagement(index, a, { pvp: { hotspotId: 'edge' } }, 'victim');
  assert.equal(activeTargetCount(index, 'victim'), 2);
  assert.equal(hotspotFightCount(index, 'edge'), 1);
});

test('with nothing in live range a gatherer walks to the nearest indexed object, else searches home', () => {
  const { createInteractObjectAction } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  const { peekMovementRequest: peek, clearMovementRequest: clear } =
    require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  // Swamp copper sits 70 tiles from the Lumbridge spawn: outside the live 3x3 search.
  // The nearer indexed rock has no route (the planner says so), the next one does.
  const indexed = [{ id: 7, x: 3200, y: 3150 }, { id: 7, x: 3229, y: 3148 }];
  const asked = [];
  const world = skillingWorld({
    objectSearch: {
      findCandidatesByIds: () => [],
      findNearestIndexedLocation: (_, ids, { accept }) => {
        asked.push(ids);
        const hit = indexed.find((entry) => accept(entry.id, entry.x, entry.y, 0));
        return hit ? { x: hit.x, y: hit.y, z: 0 } : null;
      },
    },
    routes: { canReachSpot: (_player, spot) => spot.x !== 3200 },
  });
  const run = () => {
    const a = createInteractObjectAction({ catalog: 'rock', tier: 'copper', option: 'Mine' }, world);
    const player = {
      ...fakePlayer('miner'), getLocation: () => new Loc(3222, 3218, 0), getPrivateArea: () => null,
      getInventory: () => ({ isFull: () => false }), getUpdateFlag: () => ({ flag() {} }),
    };
    assert.equal(a.update({ player, state: { home: { x: 3222, y: 3218 } }, nowMs: 0, frame: { lastProgressAt: 0 } }), 'wait');
    const request = peek(player);
    clear(player);
    return request;
  };
  const toMine = run();
  assert.ok(Math.abs(toMine.x - 3229) <= 10 && Math.abs(toMine.y - 3148) <= 10,
    `walks to the nearest reachable indexed rock, got ${toMine.x},${toMine.y}`);
  indexed.length = 0;
  const home = run();
  assert.ok(Math.abs(home.x - 3222) <= 10 && Math.abs(home.y - 3218) <= 10, 'nothing indexed: searches around home');
  assert.ok(asked.length >= 2 && asked[0].length > 0, 'asks the index with the catalog ids');
});

test('re-mining a respawned rock from the same tile is not mistaken for an unreachable rock', () => {
  const { createInteractObjectAction, CLAIMS } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  const rock = { getId: () => 11161, getLocation: () => new Loc(3230, 3145, 0) };
  CLAIMS.clear();
  let clicks = 0;
  const world = skillingWorld({
    objectSearch: { findCandidatesByIds: () => [rock] },
    onClick: (name) => { if (name === 'sendInteractLoc') clicks += 1; },
  });
  const a = createInteractObjectAction({ catalog: 'rock', tier: 'copper', option: 'Mine' }, world);
  const player = {
    ...fakePlayer('miner'), getLocation: () => new Loc(3230, 3146, 0),
    // The instance branch of MapObjects.get resolves the rock without loading map files.
    getPrivateArea: () => ({ getObjects: () => [rock] }),
    getInventory: () => ({ isFull: () => false }),
    getMovementQueue: () => ({ size: () => 0, walkToObject: (_, { execute }) => execute() }),
  };
  const frame = { lastProgressAt: 0 };
  const tick = (nowMs) => a.update({ player, state: {}, nowMs, frame });
  for (let nowMs = 2000; nowMs <= 10000; nowMs += 2000) {
    tick(nowMs);
    frame.lastProgressAt = nowMs + 500; // mining:success - an ore landed, the rock respawned
  }
  assert.equal(clicks, 5);
  assert.match(a.describe({ player, nowMs: 10000 }), /target=11161@3230,3145/, 'a productive rock is kept');
  for (let nowMs = 12000; nowMs <= 26000; nowMs += 2000) tick(nowMs); // >= 10 s of clicks doing nothing
  assert.match(a.describe({ player, nowMs: 26000 }), /target=none/, 'clicks that do nothing: this bot moves on');
  CLAIMS.clear();
  const other = { ...player, getUsername: () => 'other' };
  a.update({ player: other, state: {}, nowMs: 27000, frame: { lastProgressAt: 0 } });
  assert.match(a.describe({ player: other, nowMs: 27000 }), /target=11161@3230,3145/, 'other bots still use the rock');
});

test('idle bots re-send their facing so it survives the final walk step', () => {
  const { refreshIdleFace } = require('../plugins/bots/behaviours/task/BehaviorTask.PlayerBots');
  let forced = 0;
  const player = {
    getPositionToFace: () => ({ x: 1, y: 2 }),
    getMovementQueue: () => ({ size: () => 0 }),
    getForceMovement: () => null,
    forcePositionToFace: () => { forced += 1; },
  };
  assert.equal(refreshIdleFace(player), true, 'idle with a face target re-sends it');
  assert.equal(forced, 1);
  player.getMovementQueue = () => ({ size: () => 1 });
  assert.equal(refreshIdleFace(player), false, 'not while walking');
  player.getMovementQueue = () => ({ size: () => 0 });
  player.getPositionToFace = () => null;
  assert.equal(refreshIdleFace(player), false, 'nothing to face');
});

test('forced facing is re-sent after walking (same-coordinate setPositionToFace no-ops)', () => {
  const { Mobile } = require('../dist/game/entity/impl/Mobile');
  const { UpdateFlag } = require('../dist/game/model/UpdateFlag');
  const { Location: Loc } = require('../dist/game/model/Location');
  const { Flag } = require('../dist/game/model/Flag');
  const { Direction } = require('../dist/game/model/Direction');
  const mobile = Object.assign(Object.create(Mobile.prototype), {
    positionToFace: null,
    updateFlag: new UpdateFlag(),
  });
  mobile.setLocation(new Loc(0, 0, 0));
  const tree = new Loc(2, 2, 0);
  mobile.setPositionToFace(tree);
  assert.ok(mobile.updateFlag.flagged(Flag.FACE_POSITION), 'the first set flags the face');
  assert.equal(mobile.getFacingDirection(), Direction.NORTH_EAST, 'the real helper updates the heading');
  mobile.updateFlag.reset(); // the packet was sent; walking turned the visual facing
  mobile.setPositionToFace(tree);
  assert.equal(mobile.updateFlag.flagged(Flag.FACE_POSITION), false, 'same coordinates no-op');
  mobile.forcePositionToFace(tree);
  assert.ok(mobile.updateFlag.flagged(Flag.FACE_POSITION), 'force re-sends the face');
});

test('walking at a live gather target counts as progress for the brain stall', () => {
  const { createInteractObjectAction } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  const world = skillingWorld({ objectSearch: { findCandidatesByIds: () => [] }, emitObjectInteraction: () => {} });
  const a = createInteractObjectAction({ catalog: 'rock', tier: 'tin', option: 'Mine' }, world);
  const player = { ...fakePlayer('miner'), getPrivateArea: () => null };
  let moved = true;
  const ctx = { player, state: {}, nowMs: 1000, brain: { movedSinceLastTick: () => moved } };
  assert.equal(a.madeProgress(ctx), true, 'a long approach is progress');
  moved = false;
  assert.equal(a.madeProgress(ctx), false, 'standing still is not');
});

test('a gather walk that produces no movement is dropped instead of retried forever', () => {
  const { createInteractObjectAction } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  const rock = { getId: () => 11361, getLocation: () => new Loc(3155, 3340, 0), getType: () => 10, getFace: () => 0 };
  const world = skillingWorld({
    core: { RsmodRouteFinding: class { findRoute() { return { success: false }; } } },
    objectSearch: { findCandidatesByIds: () => [rock] },
    emitObjectInteraction: () => {},
  });
  const a = createInteractObjectAction({ catalog: 'rock', tier: 'tin', option: 'Mine' }, world);
  const player = {
    ...fakePlayer('miner'), getLocation: () => new Loc(3161, 3347, 0),
    getPrivateArea: () => ({ getObjects: () => [rock] }),
    getInventory: () => ({ isFull: () => false }), getUpdateFlag: () => ({ flag() {} }),
    getMovementQueue: () => ({ size: () => 0, walkToObject: () => {} }),
  };
  const frame = { lastProgressAt: 0 };
  a.update({ player, state: {}, nowMs: 2000, frame });
  assert.match(a.describe({ player, nowMs: 2000 }), /target=11361@3155,3340/, 'approaches the rock first');
  for (let nowMs = 4000; nowMs <= 26000; nowMs += 2000) {
    frame.lastProgressAt = nowMs; // the activity is alive; only movement is missing
    a.update({ player, state: {}, nowMs, frame });
  }
  assert.match(a.describe({ player, nowMs: 26000 }), /target=none/, 'the stalled walk is dropped');
});

test('an object behind a fence is walked at with brain movement, not clicked blindly', () => {
  const { createInteractObjectAction } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  const { peekMovementRequest: peek, clearMovementRequest: clear } =
    require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  const rock = { getId: () => 11361, getLocation: () => new Loc(3172, 3366, 0), getType: () => 10, getFace: () => 0 };
  let clicks = 0;
  const world = skillingWorld({
    core: { RsmodRouteFinding: class { findRoute() { return { success: false }; } } },
    objectSearch: { findCandidatesByIds: () => [rock] },
    onClick: (name) => { if (name === 'sendInteractLoc') clicks += 1; },
  });
  const a = createInteractObjectAction({ catalog: 'rock', tier: 'tin', option: 'Mine' }, world);
  const player = {
    ...fakePlayer('miner'), getLocation: () => new Loc(3161, 3347, 0),
    getPrivateArea: () => ({ getObjects: () => [rock] }),
    getInventory: () => ({ isFull: () => false }), getUpdateFlag: () => ({ flag() {} }),
    getMovementQueue: () => ({ size: () => 0, walkToObject: (_, { execute }) => execute() }),
  };
  const frame = { lastProgressAt: 0 };
  a.update({ player, state: {}, nowMs: 2000, frame });
  assert.equal(clicks, 0, 'no click that cannot arrive');
  assert.deepEqual([peek(player)?.x, peek(player)?.y, peek(player)?.reason], [3172, 3366, 'brain_target_approach']);
  for (let nowMs = 4000; nowMs <= 16000; nowMs += 2000) a.update({ player, state: {}, nowMs, frame });
  assert.match(a.describe({ player, nowMs: 16000 }), /target=none/, 'this bot gives the rock up');
  assert.equal(a.madeProgress({ player }), true, 'giving the rock up is progress: no frame stall');
  clear(player);
});

test('a far spot the route planner cannot reach (an island) is never picked', () => {
  const { createInteractObjectAction } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  const { clearMovementRequest: clear } = require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  const spots = [{ x: 3100, y: 3100, z: 0 }, { x: 3150, y: 3230, z: 0 }]; // Tutorial Island, then the mainland
  const world = skillingWorld({
    objectSearch: {
      findCandidatesByIds: () => [],
      findNearestIndexedLocation: (_player, _ids, { accept }) => spots.find((spot) => accept(1276, spot.x, spot.y, 0)) ?? null,
    },
    routes: { canReachSpot: (_player, spot) => spot.x !== 3100 },
  });
  const a = createInteractObjectAction({ catalog: 'tree', tier: 'normal', option: 'Chop down' }, world);
  const player = {
    ...fakePlayer('chopper'), getLocation: () => new Loc(3155, 3147, 0), getPrivateArea: () => null,
    getInventory: () => ({ isFull: () => false }), getUpdateFlag: () => ({ flag() {} }),
    getMovementQueue: () => ({ size: () => 0 }),
  };
  a.update({ player, state: {}, nowMs: 1000, frame: { lastProgressAt: 1000 } });
  assert.match(a.describe({ player, nowMs: 1000 }), /far=3150,3230/, 'the island is skipped for the next reachable spot');
  clear(player);
});

test('gatherers claim their rock; a crowd moves on to the next spot instead of queueing', () => {
  const { createInteractObjectAction, CLAIMS } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  const { peekMovementRequest: peek, clearMovementRequest: clear } =
    require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  CLAIMS.clear();
  const rock = { getId: () => 11161, getLocation: () => new Loc(3230, 3145, 0) };
  const asked = [];
  const world = skillingWorld({
    objectSearch: {
      findCandidatesByIds: () => [rock],
      // Another copper mine 150 tiles away, plus the crowded rock itself.
      findNearestIndexedLocation: (player, _ids, { accept }) => {
        const hit = [[3230, 3145], [3300, 3290]].find(([x, y]) => accept(11161, x, y, 0));
        asked.push(hit);
        return hit ? { x: hit[0], y: hit[1], z: 0 } : null;
      },
    },
    emitObjectInteraction: () => {},
  });
  const miner = (name) => ({
    ...fakePlayer(name), getLocation: () => new Loc(3230, 3146, 0), isRegistered: () => true,
    getPrivateArea: () => ({ getObjects: () => [rock] }),
    getInventory: () => ({ isFull: () => false }), getUpdateFlag: () => ({ flag() {} }),
    getMovementQueue: () => ({ size: () => 0, walkToObject: (_, { execute }) => execute() }),
  });
  const a = createInteractObjectAction({ catalog: 'rock', tier: 'copper', option: 'Mine' }, world);
  const first = miner('first');
  const second = miner('second');
  const { requestMovement } = require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  requestMovement(first, 3308, 3015, { reason: 'brain_search_walk' }); // leftover far search walk
  a.update({ player: first, state: {}, nowMs: 1000, frame: { lastProgressAt: 0 } });
  assert.equal(CLAIMS.get('11161:3230:3145:0')?.bot, require('../plugins/sdk/Server.PlayerSdk').BotServer.handleOf(first), 'the first miner claims the rock');
  assert.equal(peek(first), null, 'the leftover search walk is dropped, so it cannot drag the miner away');
  assert.equal(a.update({ player: second, state: {}, nowMs: 1000, frame: { lastProgressAt: 0 } }), 'wait');
  assert.equal(asked.length, 0, 'a short crowd is waited out: the rock respawns in seconds');
  assert.equal(peek(second), null);
  CLAIMS.get('11161:3230:3145:0').until = 90000; // the first miner is still on it a minute later
  a.update({ player: second, state: {}, nowMs: 62000, frame: { lastProgressAt: 0 } });
  assert.deepEqual(asked.at(-1), [3300, 3290], 'a lasting crowd: the second looks past the crowded spot');
  assert.deepEqual([peek(second)?.x >= 3290, peek(second)?.y >= 3280], [true, true], 'and heads for the next mine');
  clear(first); clear(second); CLAIMS.clear();
});

test('a far walk that stalls makes only that bot try another spot', () => {
  const { createInteractObjectAction } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  const { clearMovementRequest: clear } = require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  const spots = [{ x: 3285, y: 3361, z: 0 }, { x: 3300, y: 3290, z: 0 }];
  const world = skillingWorld({
    objectSearch: {
      findCandidatesByIds: () => [],
      findNearestIndexedLocation: (_player, _ids, { accept }) => spots.find((spot) => accept(11161, spot.x, spot.y, 0)) ?? null,
    },
    routes: { canReachSpot: () => true },
  });
  const a = createInteractObjectAction({ catalog: 'rock', tier: 'copper', option: 'Mine' }, world);
  const bot = (name, x, y) => ({
    ...fakePlayer(name), getLocation: () => new Loc(x, y, 0), getPrivateArea: () => null,
    getInventory: () => ({ isFull: () => false }), getUpdateFlag: () => ({ flag() {} }),
    getMovementQueue: () => ({ size: () => 0 }),
  });
  const stuck = bot('stuck', 3230, 3146);
  const far = (player) => a.describe({ player, nowMs: 0 }).match(/far=(\S+)/)[1];
  const tick = (player, nowMs) => { a.update({ player, state: {}, nowMs, frame: { lastProgressAt: nowMs - 1000 } }); clear(player); };
  tick(stuck, 1000);
  assert.equal(far(stuck), '3285,3361');
  tick(stuck, 40000);
  assert.equal(far(stuck), '3285,3361', 'not yet: 60 s without getting closer');
  tick(stuck, 62000);
  assert.equal(far(stuck), '3300,3290', 'no closer for a minute: this bot tries another spot');
  const other = bot('other', 3240, 3300);
  tick(other, 63000);
  assert.equal(far(other), '3285,3361', 'other bots still go there: ores never run out');
});

test('choose re-rolls a weighted option each time and runs its actions in order', () => {
  const { createChooseAction } = require('../plugins/bots/brain/actions/Choose.PlayerBots');
  const ran = [];
  const step = (name) => ({ id: name, update: () => { ran.push(name); return 'success'; } });
  const a = createChooseAction({
    options: [
      { weight: 3, actions: ['drop'] },
      { weight: 1, actions: ['smelt', 'sell'] },
    ],
  }, step);
  const realRandom = Math.random;
  const ctx = { player: fakePlayer('bot') };
  try {
    Math.random = () => 0.1; // 0.4 of 4 -> first option
    assert.equal(a.update(ctx), 'success');
    Math.random = () => 0.9; // 3.6 of 4 -> second option, two steps
    assert.equal(a.update(ctx), 'running');
    assert.equal(a.update(ctx), 'success');
  } finally {
    Math.random = realRandom;
  }
  assert.deepEqual(ran, ['drop', 'smelt', 'sell']);
});

test('sellItems walks to the nearest general store keeper and sells through the shop', () => {
  const { createSellItemsAction } = require('../plugins/bots/scripts/skilling/SellItems.PlayerBots');
  const { peekMovementRequest: peek, clearMovementRequest: clear } =
    require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  const { BotServer } = require('../plugins/sdk/Server.PlayerSdk');
  // Lumbridge's general store keeper (shops.json): a general store by name.
  const keeper = {
    ...fakeNpc('Shop keeper', 3212, 3246),
    getIndex: () => 7,
    isNpc: () => true,
    getId: () => 2813,
    getDefinition: () => ({ getId: () => 2813, getName: () => 'Shop keeper' }),
  };
  assert.notEqual(new BotServer(require('../dist/plugins/PluginManager').PluginManager.getCoreApi()).generalStoreShop(keeper), null);
  let stand = new Loc(3230, 3146, 0);
  let shopOpen = false;
  const inventory = new Map([[436, 3], [438, 2], [333, 16]]);
  const slots = () => [...inventory.keys()].map((id) => ({ getId: () => id, getAmount: () => inventory.get(id) }));
  const world = skillingWorld({
    core: { World: { getNpcs: () => [keeper], getNpcsNear: () => [keeper] } },
    shop: () => (shopOpen ? { name: 'General store', items: [] } : null),
    onClick: (name, args) => {
      if (name === 'sendInteractNpc') shopOpen = args[0] === 7 && args[1] === 'Trade';
      if (name === 'sendShopSell') inventory.delete(slots()[args[0]].getId());
      if (name === 'sendCloseShop') shopOpen = false;
    },
  });
  const player = {
    ...fakePlayer('miner'), getLocation: () => stand, getPrivateArea: () => null,
    getMovementQueue: () => ({ size: () => 0 }),
    getInventory: () => ({ getAmount: (id) => inventory.get(id) ?? 0, getItems: slots }),
  };
  const a = createSellItemsAction({ itemIds: [436, 438] });
  assert.equal(a.update({ player, nowMs: 1000 }), 'running');
  assert.deepEqual([peek(player).x, peek(player).y], [3212, 3246], 'walks to the store keeper');
  clear(player);
  stand = new Loc(3213, 3247, 0);
  assert.equal(a.update({ player, nowMs: 60000 }), 'running');
  assert.deepEqual(world.clicks[0], ['sendInteractNpc', 7, 'Trade'], "clicks Trade on the keeper");
  assert.equal(a.update({ player, nowMs: 60600 }), 'success');
  assert.deepEqual(world.clicks.slice(1).map(([name]) => name), ['sendShopSell', 'sendShopSell', 'sendCloseShop'],
    'sells each listed resource with Sell clicks, then closes the shop');
  assert.equal(inventory.get(333), 16, 'the rest of the inventory is kept');
});

test('a bank one bot cannot walk to is skipped by that bot only', () => {
  const { createBankAction } = require('../plugins/bots/scripts/skilling/Bank.PlayerBots');
  const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
  const { peekMovementRequest: peek, clearMovementRequest: clear } =
    require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  const boothId = 6083; // a bank booth id; no cache in tests, so give it its Bank option
  const realForId = ObjectDefinition.forId;
  ObjectDefinition.forId = (id) => (id === boothId ? { getInteractions: () => ['Bank'] } : realForId.call(ObjectDefinition, id));
  const booth = (x, y) => ({ getId: () => boothId, getLocation: () => new Loc(x, y, 0) });
  const alKharid = booth(3269, 3167);
  const draynor = booth(3092, 3243);
  const world = skillingWorld({ objectSearch: { findCandidatesByIds: () => [alKharid, draynor] } });
  const a = createBankAction({}, world);
  const player = {
    ...fakePlayer('miner'), getLocation: () => new Loc(3240, 3180, 0), getPrivateArea: () => null,
    getInventory: () => ({ isFull: () => true }), getUpdateFlag: () => ({ flag() {} }),
    getMovementQueue: () => ({ size: () => 0 }), getCombat: () => ({ getTarget: () => null }),
  };
  a.update({ player, state: {}, nowMs: 1000 });
  assert.equal(peek(player)?.x, 3269, 'heads for the nearest bank first');
  clear(player);
  a.update({ player, state: {}, nowMs: 22000 }); // stood at the toll gate the whole time
  a.update({ player, state: {}, nowMs: 23000 });
  assert.equal(peek(player)?.x, 3092, 'this bot uses the next-nearest bank');
  clear(player);
  const other = { ...player, getUsername: () => 'other' };
  a.update({ player: other, state: {}, nowMs: 24000 });
  assert.equal(peek(other)?.x, 3269, 'other bots still use the nearest one');
  clear(other);
  ObjectDefinition.forId = realForId;
});

test('a nearby bank booth across a wall is approached by brain movement, not a failed direct walk', () => {
  const { createBankAction } = require('../plugins/bots/scripts/skilling/Bank.PlayerBots');
  const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
  const { peekMovementRequest: peek, clearMovementRequest: clear } =
    require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  const boothId = 6083;
  const realForId = ObjectDefinition.forId;
  ObjectDefinition.forId = (id) => (id === boothId ? { getInteractions: () => ['Bank'] } : realForId.call(ObjectDefinition, id));
  const booth = {
    getId: () => boothId,
    getLocation: () => new Loc(2946, 3369, 0),
    getDefinition: () => ({ getSizeX: () => 1, getSizeY: () => 1 }),
  };
  const world = skillingWorld({
    objectSearch: { findCandidatesByIds: () => [booth] },
    // Every strict route fails: the Falador wall between the bot and the booth.
    core: { RsmodRouteFinding: class { findRoute() { return { success: false }; } } },
  });
  const a = createBankAction({}, world);
  const player = {
    ...fakePlayer('chopper'), getLocation: () => new Loc(2935, 3367, 0), getPrivateArea: () => null,
    getInventory: () => ({ isFull: () => true }), getUpdateFlag: () => ({ flag() {} }),
    getMovementQueue: () => ({
      size: () => 0,
      walkToObject: () => { throw new Error('core walk used across a wall'); },
    }),
    getCombat: () => ({ getTarget: () => null }),
  };
  a.update({ player, state: {}, nowMs: 2000 });
  assert.equal(peek(player)?.x, 2946, 'walks at the booth with brain movement');
  assert.equal(peek(player)?.y, 3369);
  clear(player);
  ObjectDefinition.forId = realForId;
});

test('a bank upstairs: the bot walks back down to its floor before the step ends', () => {
  const { createBankAction } = require('../plugins/bots/scripts/skilling/Bank.PlayerBots');
  const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
  const { peekMovementRequest: peek, clearMovementRequest: clear } =
    require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  const boothId = 18491;
  const realForId = ObjectDefinition.forId;
  ObjectDefinition.forId = (id) => (id === boothId ? { getInteractions: () => [null, 'Bank'] } : realForId.call(ObjectDefinition, id));
  const castleBooth = { getId: () => boothId, getLocation: () => new Loc(3208, 3221, 2) };
  const world = skillingWorld({ objectSearch: { findCandidatesByIds: (_, __, { z }) => (z === 2 ? [castleBooth] : []) } });
  const a = createBankAction({}, world);
  let at = new Loc(3215, 3218, 0);
  let full = true;
  const player = {
    ...fakePlayer('banker'), getLocation: () => at, getPrivateArea: () => null,
    getInventory: () => ({ isFull: () => full }), getUpdateFlag: () => ({ flag() {} }),
    getMovementQueue: () => ({ size: () => 0 }), getCombat: () => ({ getTarget: () => null }),
  };
  a.update({ player, state: {}, nowMs: 1000 });
  assert.equal(peek(player)?.z, 2, 'walks to the booth on the top floor');
  clear(player);
  at = new Loc(3208, 3220, 2);
  full = false; // deposited
  assert.equal(a.update({ player, state: {}, nowMs: 2000 }), 'running', 'not done while upstairs');
  assert.deepEqual([peek(player)?.x, peek(player)?.y, peek(player)?.z], [3215, 3218, 0], 'heads back down to where it came from');
  clear(player);
  at = new Loc(3206, 3229, 0);
  assert.equal(a.update({ player, state: {}, nowMs: 3000 }), 'success', 'done once back on its floor');
  ObjectDefinition.forId = realForId;
});

test('a firemaker on a tile that refuses fires (a bank floor) moves off it, and gives up if nowhere works', () => {
  const Firemaking = require('../plugins/skills/Firemaking.plugin');
  const { createLightFireAction } = require('../plugins/bots/scripts/skilling/LightFire.PlayerBots');
  const { peekMovementRequest: peek, clearMovementRequest: clear } =
    require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  const real = { ...Firemaking };
  // The bank tile the bot stands on refuses fires; the street outside does not.
  let blockedTiles = (loc) => loc.getX() === 3208 && loc.getY() === 3220;
  let started = 0;
  Object.assign(Firemaking, {
    isFiremakingActive: () => false,
    isWoodcuttingLog: () => true,
    canPlayerBurnLog: () => true,
    isFireTileBlocked: (loc) => blockedTiles(loc),
  });
  try {
    skillingWorld({ onClick: (name) => { if (name === 'sendUseItemOnItem') started += 1; } });
    const a = createLightFireAction({});
    const items = new Map([[1511, 1]]);
    const player = {
      ...fakePlayer('firemaker', 3208, 3220), getPrivateArea: () => null,
      getInventory: () => ({
        getItems: () => [...items.keys()].map((id) => ({ getId: () => id, getAmount: () => items.get(id) })),
        getAmount: (id) => items.get(id) ?? 0,
        adds: (id, n) => items.set(id, (items.get(id) ?? 0) + n),
      }),
      getMovementQueue: () => ({ size: () => 0 }),
    };
    assert.equal(a.update({ player }), 'running');
    assert.ok(peek(player), 'walks to a clear tile instead of retrying the refused one');
    assert.equal(started, 0, 'never lights on a refused tile');
    clear(player);
    blockedTiles = () => true; // nowhere clear around
    a.update({ player }); clear(player);
    a.update({ player }); clear(player);
    assert.equal(a.update({ player }), 'failed', 'nowhere clear: the step gives up so the activity moves on');
    blockedTiles = () => false;
    assert.equal(a.update({ player }), 'running');
    assert.equal(started, 1, 'lights on a clear tile: the tinderbox used on the log');
    assert.ok(items.get(590) > 0, 'with a tinderbox it was given (a tool)');
  } finally {
    Object.assign(Firemaking, real);
  }
});

test('a gatherer commits to its far spot: no turning back halfway, and it waits on arrival', () => {
  const { createInteractObjectAction } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  const { peekMovementRequest: peek, clearMovementRequest: clear } =
    require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  let at = new Loc(3230, 3150, 0);
  const asked = [];
  const world = skillingWorld({
    objectSearch: {
      findCandidatesByIds: () => [],
      // Nearest spot from wherever the bot stands: the swamp mine behind it, or Varrock ahead.
      findNearestIndexedLocation: (player) => {
        const here = player.getLocation();
        const spot = here.getY() < 3260 ? { x: 3230, y: 3146, z: 0 } : { x: 3285, y: 3361, z: 0 };
        asked.push(spot);
        return spot;
      },
    },
    routes: { canReachSpot: () => true },
  });
  const a = createInteractObjectAction({ catalog: 'rock', tier: 'copper', option: 'Mine' }, world);
  const player = {
    ...fakePlayer('miner'), getLocation: () => at, getPrivateArea: () => null,
    getInventory: () => ({ isFull: () => false }), getUpdateFlag: () => ({ flag() {} }),
    getMovementQueue: () => ({ size: () => 0 }),
  };
  const far = () => a.describe({ player, nowMs: 0 }).match(/far=(\S+)/)[1];
  const frame = { lastProgressAt: 0 };
  at = new Loc(3260, 3300, 0); // heading for Varrock
  a.update({ player, state: {}, nowMs: 1000, frame });
  assert.equal(far(), '3285,3361');
  clear(player);
  at = new Loc(3270, 3330, 0); // halfway, the swamp mine no longer in reach either way
  a.update({ player, state: {}, nowMs: 5000, frame });
  assert.equal(far(), '3285,3361', 'keeps its spot instead of re-picking from here');
  clear(player);
  at = new Loc(3283, 3358, 0); // arrived, rocks all depleted
  a.update({ player, state: {}, nowMs: 9000, frame });
  a.update({ player, state: {}, nowMs: 60000, frame });
  assert.equal(far(), '3285,3361', 'waits on arrival rather than turning back');
  clear(player);
});

test('a long walk toward a far spot counts as progress for the brain', () => {
  const { createInteractObjectAction } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  const { clearMovementRequest: clear } = require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  let at = new Loc(3150, 3307, 0);
  const world = skillingWorld({ objectSearch: { findCandidatesByIds: () => [], findNearestIndexedLocation: () => ({ x: 3285, y: 3361, z: 0 }) } });
  const a = createInteractObjectAction({ catalog: 'rock', tier: 'copper', option: 'Mine' }, world);
  const player = {
    ...fakePlayer('miner'), getLocation: () => at, getPrivateArea: () => null,
    getInventory: () => ({ isFull: () => false }), getUpdateFlag: () => ({ flag() {} }),
    getMovementQueue: () => ({ size: () => 0 }),
  };
  const ctx = (nowMs) => ({ player, state: {}, nowMs, frame: { lastProgressAt: nowMs - 1000 } });
  a.update(ctx(1000));
  assert.equal(a.madeProgress(ctx(1000)), false, 'just picked the spot');
  at = new Loc(3200, 3320, 0);
  clear(player);
  a.update(ctx(30000));
  assert.equal(a.madeProgress(ctx(30000)), true, 'closer: progress');
  assert.equal(a.madeProgress(ctx(30000)), false, 'reported once');
  clear(player);
});

test('a tier list gathers from every listed rock kind', () => {
  const { resolveCatalogObjectIds } = require('../plugins/bots/brain/ObjectCatalog.PlayerBots');
  const copper = resolveCatalogObjectIds({ catalog: 'rock', tier: 'copper' });
  const tin = resolveCatalogObjectIds({ catalog: 'rock', tier: 'tin' });
  const both = resolveCatalogObjectIds({ catalog: 'rock', tier: ['copper', 'tin'] });
  assert.ok(copper.length > 0 && tin.length > 0);
  assert.deepEqual([...both].sort(), [...new Set([...copper, ...tin])].sort());
});

const { pvpTurn } = require('../plugins/bots/scripts/pvp/PvpFight.PlayerBots');
const { PvpController } = require('../plugins/bots/scripts/pvp/PvpController.PlayerBots');
const { Location } = require('../dist/game/model/Location');
const { peekMovementRequest, clearMovementRequest } = require('../plugins/bots/behaviours/navigation/Navigation.PlayerBots');
const { __testing: loadoutTesting } = require('../plugins/bots/scripts/pvp/PvpLoadoutPolicy.PlayerBots');
const { getWildernessHotspot, listWildernessHotspots } = require('../plugins/bots/scripts/pvp/WildernessHotspotRegistry.PlayerBots');
const { SkillManager } = require('../dist/game/content/skill/SkillManager');

test('a requested PvP profile and archetype reach the first kit before the bot joins the world', () => {
  const { createBotRegistry } = require('../plugins/bots/runtime/Registry.PlayerBots');
  const { assignPvpMetadata } = require('../plugins/bots/scripts/pvp/PvpAssignment.PlayerBots');
  let equipped, joined = false;
  const activities = [];
  const metadata = { profileId: 'elite', loadoutId: 'deep_wild_nh', generatedArchetypeId: 'elite_nh_ags',
    combatLevelRange: { min: 121, max: 126 } };
  const registry = createBotRegistry({
    botApi: { getRegionManager: () => ({}), core: {
      DisplayNames: { refusal: () => null },
      World: { getPlayers: () => [], getAddPlayerQueue: () => [] },
    } }, botCount: 0, spawn: new Location(3423, 4120),
    behaviorMode: { PVP: 'pvp' }, worldGetPlayerByName: () => null,
    createBotPlayer: (name, location, options) => {
      activities.push(options.activity);
      return { ...fakePlayer(name), getLocation: () => location };
    },
    createInitialState: () => ({ pvp: {} }), assignPvpMetadata,
    buildRoamingPvpMetadata: () => { throw new Error('an explicit kit must not be replaced by a random one'); },
    applyInitialPvpLoadout: (_, state) => { assert.equal(joined, false); equipped = state.pvp; return true; },
    emitPlayerLogin: () => { joined = true; }, ensureBehaviorTaskStarted() {},
  });
  assert.ok(registry.spawnPvpBot(new Location(3423, 4120), { username: 'BhProfile', activity: 'bounty-hunter', pvpMetadata: metadata }));
  for (const key of ['profileId', 'loadoutId', 'generatedArchetypeId', 'combatLevelRange']) {
    assert.deepEqual(equipped[key], metadata[key], key);
  }
  assert.equal(joined, true);
  assignPvpMetadata({ pvp: equipped }, { metadata: { profileId: 'elite', loadoutId: 'deep_wild_nh' } });
  assert.equal(equipped.generatedArchetypeId, 'elite_nh_ags', 'ordinary reassignment preserves its chosen archetype');
  joined = false;
  assert.ok(registry.spawnPvpBot(new Location(3423, 4120), { username: 'Unnamed', pvpMetadata: metadata }));
  assert.deepEqual(activities, ['bounty-hunter', 'world'], 'the activity reaches the factory; unset, it is the world population');
});

test('regional PvP bots use varied catalogue gear and favour towns over the levelled Wilderness', (t) => {
  const { Wilderness } = require('../dist/game/content/wilderness/Wilderness');
  const { createBotRegistry } = require('../plugins/bots/runtime/Registry.PlayerBots');
  const { buildRoamingPvpMetadata, assignPvpMetadata } = require('../plugins/bots/scripts/pvp/PvpAssignment.PlayerBots');
  const { PVP_BOT_SETTINGS } = require('../plugins/bots/scripts/pvp/WildernessHotspotRegistry.PlayerBots');
  let seed = 652;
  t.mock.method(Math, 'random', () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // A PvP world makes the town attackable too; keep the real Wilderness level calculation.
  t.mock.method(Wilderness, 'intersectsArea', () => true);
  t.mock.method(Wilderness, 'isInLocation', () => true);
  let regionsUpdated;
  const generated = [];
  const registry = createBotRegistry({
    botApi: { getRegionManager: () => ({ blocked: () => false, isWater: () => false }), core: {
      DisplayNames: { refusal: () => null },
      World: { getPlayers: () => [], getAddPlayerQueue: () => [] },
    } },
    botCount: 0,
    wildernessRoamerBotCount: 128,
    wildernessActiveRegionBotsPerRegion: PVP_BOT_SETTINGS.activeRegionBotsPerRegion,
    spawn: new Location(3222, 3218),
    behaviorMode: { PVP: 'pvp' },
    createBotPlayer: (name, location) => ({ ...fakePlayer(name), getLocation: () => location, isPlayerBot: () => true }),
    createInitialState: () => ({ pvp: {} }),
    buildRoamingPvpMetadata: () => buildRoamingPvpMetadata({ config: { pvp: { profileWeights: [{ value: 'elite', weight: 1 }] } } }),
    assignPvpMetadata,
    applyInitialPvpLoadout: (player, state) => {
      generated.push(loadoutTesting.buildGeneratedKit(player, state));
      return true;
    },
    emitPlayerLogin() {}, ensureBehaviorTaskStarted() {},
    randomInRange: (min) => min,
    onActiveRegionsUpdated: (handler) => { regionsUpdated = handler; },
  });
  registry.scheduleInitialSpawn();
  const snapshot = { regions: [
    { key: '0:50:50', regionX: 50, regionY: 50, z: 0 },
    { key: '0:50:57', regionX: 50, regionY: 57, z: 0 },
  ] };
  for (let batch = 0; batch < 20; batch++) regionsUpdated(snapshot);
  const counts = new Map();
  for (const { player } of registry.entries) {
    const regionY = player.getLocation().getY() >> 6;
    counts.set(regionY, (counts.get(regionY) ?? 0) + 1);
  }
  assert.equal(counts.get(50), 16, 'a town PvP region gets the per-region target');
  assert.equal(counts.get(57), 16, 'a levelled Wilderness region gets the same target');
  assert.ok(generated.every((entry) => entry && !entry.archetypeId.startsWith('preset:')),
    'roamers use the varied catalogue instead of the eighteen player presets');
  assert.ok(new Set(generated.map((entry) => entry.archetypeId)).size > 18);
  const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');
  assert.ok(generated.some((entry) => entry.kit.inventory.some((item) => item.id === ItemIdentifiers.DRAGON_CLAWS)),
    'valuable gear can appear in the loot');
});

test('unmatched pvp bots walk between seek retries; overlays return to their activity', (t) => {
  let target = null;
  useFakeServer(t, {
    hitpoints: () => 99, dying: () => false, online: () => true,
    attacker: () => null, target: () => target,
  });
  const calls = [];
  const controller = {
    tick: () => calls.push('fight'), ensureLoadout() {},
    seek: () => calls.push('seek'), wanderWhileSeeking: () => calls.push('walk'),
  };
  const ctx = { nowMs: 10, player: { getHitpoints: () => 99 }, state: { pvp: { nextActionAt: 100 } } };
  pvpTurn({ ...ctx, controller });
  assert.deepEqual(calls, ['walk']);
  calls.length = 0;
  assert.equal(pvpTurn({ ...ctx, controller, exitWhenIdle: true }), 'success');
  assert.deepEqual(calls, []);
  target = { name: 'opponent' };
  pvpTurn({ ...ctx, controller });
  assert.deepEqual(calls, ['fight']);
});

/** Puts sdk.server in place with `overrides` over the real one, for the test's length. */
function useFakeServer(t, overrides) {
  const { bindServer } = require('../plugins/bots/scripts/pvp/Game.PlayerBots');
  const { worldServer } = require('../plugins/sdk/Server.PlayerSdk');
  bindServer(Object.assign(Object.create(worldServer()), overrides));
  t.after(() => bindServer(null));
}

test('the PvP action and controller retaliate against bot attacks without a player-click event', (t) => {
  // The decision only: the Attack click itself is covered by tests/pvp-sdk-parity.test.cjs.
  const { BotServer } = require('../plugins/sdk/Server.PlayerSdk');
  const raw = (handle) => BotServer.playerOf(handle);
  t.mock.method(require('../plugins/bots/scripts/pvp/PvpEffects.PlayerBots'), 'attack', (bot, target) => raw(bot).getCombat().attack(raw(target)));
  const { PvpValidateEngagementNode } = require('../plugins/bots/scripts/pvp/PvpValidateEngagementNode.PlayerBots');
  const { CanAttackResponse } = require('../dist/game/content/combat/CombatFactory');
  const actor = (name) => ({ ...fakePlayer(name), isPlayer: () => true,
    isRegistered: () => true, getHitpoints: () => 99, busy: () => false });
  const player = actor('defender'), quarry = actor('assigned-target'), attacker = actor('rogue');
  let combatTarget = null, incoming = attacker, permitted = true;
  const attacks = [];
  player.getCombat = () => ({ getTarget: () => combatTarget, getAttacker: () => incoming,
    attack: (target) => { attacks.push(target); combatTarget = target; } });
  const state = { mode: 'pvp', pvp: {} };
  const controller = Object.create(PvpController.prototype);
  const pass = { tick: () => ({ handled: false }) };
  Object.assign(controller, {
    botStatesByName: new Map([[player.getUsername(), state]]), behaviorMode: { PVP: 'pvp' },
    ServerPerf: { measurePhase: (_, fn) => fn() }, ensureLoadout() {},
    replenishAfterKillNode: pass, jumpKilledTargetNode: pass,
    freezeAndKiteNode: { ...pass, maybeMoveBetweenHits() {} }, vengeanceNode: pass,
    combatExecutionNode: { tick: () => 'running' }, getProfile: () => ({}),
    CombatFactory: { getMethod: () => null, canAttackPermission: (_, target) =>
      permitted || target !== attacker ? CanAttackResponse.CAN_ATTACK : CanAttackResponse.CANT_ATTACK_IN_AREA },
  });
  useFakeServer(t, { inMulti: () => false, canAttack: (a, b) =>
    controller.CombatFactory.canAttackPermission(raw(a), raw(b)) === CanAttackResponse.CAN_ATTACK });
  controller.validateEngagementNode = new PvpValidateEngagementNode({
    resolveTargetPlayer: (state) => state.pvp.targetPlayer,
    isValidTarget: controller.isValidTarget.bind(controller),
  });
  const tick = () => pvpTurn({ player, state, controller, nowMs: 1000 });
  const pursue = () => { combatTarget = quarry; state.pvp = {
    targetPlayer: BotServer.handleOf(quarry), targetUsername: quarry.getUsername(), endsAt: 10_000,
  }; attacks.length = 0; };

  tick();
  assert.equal(attacks.at(-1), attacker, 'an unmatched bot also fights back');
  pursue();
  tick();
  assert.equal(attacks.at(-1), attacker, 'an assigned quarry cannot lock out retaliation');
  assert.equal(state.pvp.targetUsername, attacker.getUsername());
  assert.ok(state.pvp.endsAt > 1000);

  for (const invalid of [
    null, { ...attacker, getHitpoints: () => 0 }, { ...attacker, isRegistered: () => false },
    { ...attacker, isPlayer: () => false }, { ...attacker, getPrivateArea: () => ({}) },
  ]) {
    pursue(); incoming = invalid; tick();
    assert.equal(state.pvp.targetPlayer, BotServer.handleOf(quarry), 'invalid or absent attackers cannot replace the quarry');
    assert.equal(attacks.length, 0);
  }
  pursue(); incoming = attacker; permitted = false; tick();
  assert.equal(state.pvp.targetPlayer, BotServer.handleOf(quarry), 'retaliation respects combat permissions');
  assert.equal(attacks.length, 0);
});

/** A real Wilderness actor: level 26 at (3100, 3720), with no stored level (the tile decides). */
function wildernessActor(name, combatLevel, isBot, at = new Location(3100, 3720, 0)) {
  return {
    ...fakePlayer(name, at.getX(), at.getY()),
    getLocation: () => at,
    getSkillManager: () => ({ getCombatLevel: () => combatLevel }),
    isPlayer: () => true,
    isPlayerBot: () => isBot,
    isRegistered: () => true,
    getHitpoints: () => 99,
    getPrivateArea: () => null,
    getCombat: () => ({ getTarget: () => null, getAttacker: () => null }),
  };
}

test('a PvP bot rejects a real player outside the Wilderness combat-level range', () => {
  const controller = Object.create(PvpController.prototype);
  const bot = wildernessActor('level70', 70, true);
  assert.equal(controller.isValidTarget(bot, wildernessActor('main', 126, false)), false,
    'a level 70 bot cannot hold a level 126 player at level 26 Wilderness');
  assert.equal(controller.isValidTarget(bot, wildernessActor('pker', 90, false)), true,
    'a player within 26 combat levels is still a valid target');
});

test('jump-on-kill only assigns bystander bots that can attack the player at this depth', (t) => {
  const { PvpJumpOnKillPolicy } = require('../plugins/bots/scripts/pvp/PvpJumpOnKillPolicy.PlayerBots');
  const at = new Location(3100, 3720, 0);
  const low = wildernessActor('LowBot', 70, true, at);
  const inRange = wildernessActor('MidBot', 100, true, at);
  const target = wildernessActor('Main', 126, false, at);
  const victim = wildernessActor('VictimBot', 100, true, at);
  const state = (profileId) => ({
    mode: 'pvp', autonomy: { allowedAutonomousModes: ['pvp'] },
    pvp: { profileId, targetUsername: null, targetPlayer: null },
  });
  const lowState = state('elite'), midState = state('elite');
  useFakeServer(t, { nearbyPlayers: () => [low, inRange] });
  const policy = new PvpJumpOnKillPolicy({
    botStatesByName: new Map([[low.getUsername(), lowState], [inRange.getUsername(), midState]]),
    behaviorMode: { PVP: 'pvp' },
    config: { pjUseChanceByProfile: { elite: 1 }, pjObserveDistanceTiles: 12, pjMaxResponders: 3 },
  });
  assert.deepEqual(
    policy.resolveNearbyJumpBots(victim, target, 12, 3).map(({ bot }) => bot.getUsername()),
    ['MidBot'],
    'the level 70 bystander is out of range and stays out of the response',
  );
  assert.equal(policy.signalJump(low, lowState, target, 1000), false);
  assert.equal(lowState.pvp.pjTargetUsername ?? null, null);
  assert.equal(policy.signalJump(inRange, midState, target, 1000), true);
  assert.equal(midState.pvp.pjTargetUsername, 'Main');
});

test('an attack click from outside the Wilderness range does not trigger a bot reaction', () => {
  const { handlePlayerAttackReaction } = require('../plugins/bots/brain/PlayerAttackReaction.PlayerBots');
  const at = new Location(3100, 3720, 0);
  const bot = wildernessActor('ReactiveBot', 70, true, at);
  const player = wildernessActor('Main', 126, false, at);
  const state = { mode: 'pvp', pvp: { targetUsername: null, targetPlayer: null } };
  const reacted = handlePlayerAttackReaction({
    bot, state, attacker: player, attackerIsPlayerBot: false, nowMs: 1000,
    playerAttackFleeChance: 0, api: {},
  });
  assert.equal(reacted, false, 'the refused click must not seed a PvP reaction');
  assert.equal(state.pvp.targetUsername, null);
});

test('PvP brains retaliate before eating consumes the turn, including an assigned attacker', (t) => {
  // The decision only: the Attack click itself is covered by tests/pvp-sdk-parity.test.cjs.
  const { BotServer } = require('../plugins/sdk/Server.PlayerSdk');
  const raw = (handle) => BotServer.playerOf(handle);
  t.mock.method(require('../plugins/bots/scripts/pvp/PvpEffects.PlayerBots'), 'attack', (bot, target) => raw(bot).getCombat().attack(raw(target)));
  const { PvpValidateEngagementNode } = require('../plugins/bots/scripts/pvp/PvpValidateEngagementNode.PlayerBots');
  const { CanAttackResponse } = require('../dist/game/content/combat/CombatFactory');
  const actor = (name) => ({ ...fakePlayer(name), isPlayer: () => true,
    isRegistered: () => true, getHitpoints: () => 99, busy: () => false });
  const player = actor('defender'), quarry = actor('assigned-target'), attacker = actor('incoming');
  let combatTarget = null, permitted = true, fleeing = false, actions = 0;
  const attacks = [];
  player.getCombat = () => ({ getTarget: () => combatTarget, getAttacker: () => attacker,
    attack: (target) => { attacks.push(target); combatTarget = target; } });
  const state = { mode: 'pvp', pvp: { targetPlayer: BotServer.handleOf(quarry), targetUsername: quarry.getUsername() } };
  const controller = Object.create(PvpController.prototype);
  Object.assign(controller, {
    botStatesByName: new Map([[player.getUsername(), state]]), behaviorMode: { PVP: 'pvp' },
    maintainCombatBoostsActionNode: { tick: () => 'failure' },
    defensiveActionNode: { tick: () => ({ handled: fleeing }) },
    eatFoodActionNode: { tick: () => 'success' },
    resolveTargetPlayer: (state) => state.pvp.targetPlayer,
    CombatFactory: { getMethod: () => null, canAttackPermission: () => permitted
      ? CanAttackResponse.CAN_ATTACK : CanAttackResponse.CANT_ATTACK_IN_AREA },
  });
  useFakeServer(t, { inMulti: () => false, canAttack: (a, b) =>
    controller.CombatFactory.canAttackPermission(raw(a), raw(b)) === CanAttackResponse.CAN_ATTACK });
  controller.validateEngagementNode = new PvpValidateEngagementNode({
    isValidTarget: controller.isValidTarget.bind(controller),
  });
  const brain = new BotBrain({ player, state, registry: fakeRegistry(),
    activity: { id: 'pvp', mode: 'pvp', actions: [{ id: 'fight', update: () => { actions++; return 'running'; } }] },
    world: { supportTick: (context) => controller.tickSupport(context) },
  });
  brain.tick(1000);
  assert.equal(actions, 0, 'eating holds the normal action');
  assert.deepEqual(attacks, [attacker], 'support still establishes a legal return attack');
  assert.equal(state.pvp.targetPlayer, BotServer.handleOf(attacker), 'an unrelated assignment cannot hide the actual attacker');
  assert.equal(state.pvp.targetUsername, attacker.getUsername());
  assert.equal(state.pvp.endsAt, 31000);
  brain.tick(1600);
  assert.equal(attacks.length, 1, 'established combat is not reissued each turn');
  combatTarget = null;
  brain.tick(2200);
  assert.equal(attacks.length, 2, 'the assigned target is re-engaged if combat was interrupted');
  combatTarget = null;
  permitted = false;
  brain.tick(2800);
  assert.equal(attacks.length, 2, 'area and single-combat permissions still apply');
  permitted = true;
  fleeing = true;
  state.pvp.retreat = {};
  brain.tick(3400);
  assert.equal(attacks.length, 2, 'a committed retreat remains in control');
});

test('idle pvp walking stays inside its hotspot and pauses for movement or combat', () => {
  const hotspot = getWildernessHotspot('edge_mains');
  const { x: spotX, y: spotY } = hotspot.anchor;
  const player = { ...fakePlayer('wander', spotX, spotY), getLocation: () => new Location(spotX, spotY, 0) };
  const state = { autonomy: { allowedAutonomousModes: ['pvp'] }, pvp: { hotspotId: 'edge_mains' },
    roaming: { nextWalkAt: 0, roamBounds: hotspot.area } };
  const controller = Object.create(PvpController.prototype);
  controller.api = { getRegionManager: () => ({ blocked: () => false, isWater: () => false }) };
  controller.getEntries = () => [];
  controller.wanderWhileSeeking({ player, state, nowMs: 100 });
  const request = peekMovementRequest(player);
  assert.ok(request);
  assert.ok(request.x >= hotspot.area.minX && request.x <= hotspot.area.maxX &&
    request.y >= hotspot.area.minY && request.y <= hotspot.area.maxY);
  assert.notDeepEqual([request.x, request.y], [spotX, spotY]);
  assert.ok(state.roaming.nextWalkAt >= 3600);
  clearMovementRequest(player);
  assert.equal(controller.wanderWhileSeeking({ player, state, nowMs: 101 }), false);
  player.getCombat = () => ({ getAttacker: () => ({}) });
  assert.equal(controller.wanderWhileSeeking({ player, state, nowMs: 20000 }), false);
  assert.equal(peekMovementRequest(player), null);
});

test('hotspot clusters fill their band from their loadout catalogue; the ditch stays f2p', () => {
  for (const hotspot of listWildernessHotspots()) {
    if (hotspot.id === 'varrock_ditch') {
      assert.equal(hotspot.presetGroup ?? null, null, 'the ditch is not a preset cluster');
      for (const loadoutId of hotspot.allowedLoadouts) {
        assert.ok(loadoutId.startsWith('f2p_'), `${hotspot.id} is free-to-play only`);
      }
      continue;
    }
    assert.equal(hotspot.presetGroup ?? null, null, `${hotspot.id} does not use player presets`);
    const band = hotspot.combatLevelRange;
    for (const loadoutId of hotspot.allowedLoadouts) {
      assert.equal(loadoutId.startsWith('f2p_'), false, `${hotspot.id} is members-only`);
      const generated = loadoutTesting.buildGeneratedKit(null, {
        pvp: { hotspotId: hotspot.id, loadoutId, profileId: hotspot.allowedProfiles[0] },
      });
      assert.ok(generated, `${hotspot.id}/${loadoutId} generates a loadout`);
      const stats = generated.kit.stats;
      const level = SkillManager.prototype.getCombatLevel.call({ skills: { maxLevel: stats } });
      assert.ok(level >= band.min && level <= band.max,
        `${hotspot.id}/${loadoutId}: level ${level} outside ${band.min}-${band.max}`);
    }
  }
});

test('every catalogue archetype builds a full loadout, including optional empty inventory slots', () => {
  const { PVP_LOADOUTS, PVP_LOADOUT_DEFINITIONS } = require('../plugins/bots/scripts/pvp/PvpLoadoutRegistry.PlayerBots');
  for (const loadout of Object.values(PVP_LOADOUTS)) {
    for (const archetypeId of loadout.archetypes) {
      const generated = loadoutTesting.buildGeneratedKit(null, {
        pvp: { loadoutId: loadout.id, profileId: 'elite', generatedArchetypeId: archetypeId },
      });
      assert.equal(generated?.archetypeId, archetypeId, `${loadout.id}/${archetypeId}`);
      assert.equal(generated.kit.inventory.length, 28);
      assert.ok(generated.kit.equipment.length > 0);
      const slots = generated.kit.equipment.map((item) => require('../dist/game/definition/ItemDefinition').ItemDefinition.forId(item.id).getEquipmentType().getSlot());
      assert.ok(slots.includes(Equipment.WEAPON_SLOT), `${archetypeId} has a usable weapon`);
      const definition = PVP_LOADOUT_DEFINITIONS.archetypes.find((entry) => entry.id === archetypeId);
      for (const [key, slot] of [['body', Equipment.BODY_SLOT], ['legs', Equipment.LEG_SLOT]]) {
        if (!Array.isArray(definition.equipment[key]) || !definition.equipment[key].includes(null)) {
          assert.ok(slots.includes(slot), `${archetypeId} has wearable ${key} armour`);
        }
      }
    }
  }
});

const fs = require('node:fs');
const { createTrainCombatAction } = require('../plugins/bots/brain/actions/TrainCombat.PlayerBots');
const { Skill } = require('../dist/game/model/Skill');
const { Equipment } = require('../dist/game/model/container/impl/Equipment');
const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');
const { FightStyle } = require('../dist/game/content/combat/FightStyle');
const { Flag } = require('../dist/game/model/Flag');
const trainingDefinition = JSON.parse(fs.readFileSync('data/definitions/bot-activities.json', 'utf8'))
  .activities.find((a) => a.id === 'combat_training').actions[0];
const combatGear = JSON.parse(fs.readFileSync('data/definitions/bot-combat-gear.json', 'utf8'))[trainingDefinition.gearRef];
const trainingSpec = { ...trainingDefinition, ...combatGear };

const chickenSpec = trainingSpec;
const NPC_LEVELS = { Chicken: 1, Duck: 1, Goblin: 2, Cow: 2, Frog: 5, Barbarian: 10, 'Big frog': 10, Guard: 21 };

/** A fake NPC spawned at x,y; indexed by World.getNpcs and found by the live search. */
function fakeNpc(name, x, y, extra = {}) {
  const definition = { isAttackable: () => true, getName: () => name, getCombatLevel: () => NPC_LEVELS[name] ?? 1 };
  return {
    isNpc: () => true, isRegistered: () => true, isDyingFunction: () => false,
    getHitpoints: () => 3, getPrivateArea: () => null,
    getLocation: () => new Location(x, y, 0), getSpawnPosition: () => new Location(x, y, 0),
    getDefinition: () => definition,
    getCurrentDefinition: () => definition,
    getCombat: () => ({ getTarget: () => null, getAttacker: () => null }),
    ...extra,
  };
}

/** A walk that never moves the bot: three brain ticks over 9 s. Returns the last result. */
function freeze(s, a) {
  let result;
  for (let i = 0; i < 3; i += 1) { s.ctx.nowMs += 3000; result = a.update(s.ctx); }
  return result;
}

function trainingScene(level = 1) {
  let target = null, owner = null, hp = 10, npcHp = 3, registered = true;
  let location = new Location(3230, 3298, 0), permission = true;
  const levels = Array(24).fill(level), items = [], inventory = new Map();
  const attacks = [], changes = [], logs = [], xp = [];
  const styles = [FightStyle.ACCURATE, FightStyle.AGGRESSIVE, FightStyle.DEFENSIVE]
    .map((style, index) => ({ getStyle: () => style, getChildId: () => index }));
  class TrainingItem {
    constructor(id, amount = 1) { this.id = id; this.amount = amount; }
    getId() { return this.id; }
    getAmount() { return this.amount; }
    getDefinition() { return { getRequirements: () => [], isDoubleHanded: () => true }; }
  }
  const npc = {
    isNpc: () => true, isRegistered: () => registered, isDyingFunction: () => false,
    getHitpoints: () => npcHp, getPrivateArea: () => null,
    getLocation: () => new Location(3230, 3298, 0), getSpawnPosition: () => new Location(3230, 3298, 0),
    getDefinition: () => ({ isAttackable: () => true, getName: () => 'Chicken', getCombatLevel: () => 1 }),
    getCurrentDefinition: () => ({ isAttackable: () => true, getName: () => 'Chicken', getCombatLevel: () => 1 }),
    getCombat: () => ({ getTarget: () => owner, getAttacker: () => owner }),
  };
  const player = {
    ...fakePlayer('trainee'), getLocation: () => location, getPrivateArea: () => null,
    isRegistered: () => true, getHitpoints: () => hp, isDyingReturn: () => false,
    getCombat: () => ({ getTarget: () => target, getAttacker: () => null,
      attack: (n) => { target = n; attacks.push(n); }, reset: () => { target = null; } }),
    getSkillManager: () => ({ getMaxLevel: (s) => levels[s.getIndex()],
      getCurrentLevel: (s) => levels[s.getIndex()], addExperience: (...args) => xp.push(args) }),
    getEquipment: () => ({ getItems: () => items, set: (slot, item) => { items[slot] = item; }, refreshItems() {} }),
    getInventory: () => ({ getAmount: (id) => inventory.get(id) ?? 0,
      adds: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) + amount),
      deleteNumber: (id, amount) => inventory.set(id, Math.max(0, (inventory.get(id) ?? 0) - amount)) }),
    getWeapon: () => ({ getFightType: () => styles }), getUpdateFlag: () => ({ flag() {} }),
    setCombatFollowing() {},
  };
  const world = {
    core: { Skill, Equipment, Item: TrainingItem, ItemIdentifiers, Flag, FightStyle,
      World: { getNpcsNear: () => [npc], getNpcs: () => [npc] },
      WorldDefinition: { isMembersArea: () => false },
      RsmodRouteFinding: class { findRoute({ destX, destY }) { return { success: true, endX: destX, endY: destY }; } },
      CombatSpells: new Proxy({}, { get: () => ({ levelRequired: () => 1, itemsRequired: () => [] }) }),
      Autocasting: { setAutocast() {} },
      CombatFactory: { getMethod: () => ({}), canAttackPermission: () => permission ? 'yes' : 'no' },
      CanAttackResponse: { CAN_ATTACK: 'yes' },
      WeaponInterfaceManager: { assign() {}, changeCombatStyle: (_, slot) => changes.push(slot) },
    },
    refreshEquipment() {}, regionManager: { loadMapFiles() {} }, log: (_, d) => logs.push(d),
  };
  const ctx = { player, state: { combatStyle: 'melee' }, nowMs: 1000 };
  return { player, npc, world, ctx, attacks, changes, items, levels, logs, inventory, xp, TrainingItem,
    kill: () => { npcHp = 0; }, die: () => { hp = 0; }, revive: () => { hp = 10; },
    occupy: () => { owner = {}; }, deny: () => { permission = false; },
    unregister: () => { registered = false; },
    move: (x, y) => { location = new Location(x, y, 0); },
  };
}

test('combat trainers start on chickens, provision tier-one gear and use normal NPC attacks', () => {
  const s = trainingScene(), a = createTrainCombatAction(chickenSpec, s.world);
  a.update(s.ctx);
  const tierOne = trainingSpec.gearTiers.find((tier) => tier.minLevel === 1);
  assert.equal(s.logs[0].stage, 'beginner');
  assert.deepEqual(s.attacks, [s.npc]);
  assert.ok(tierOne.weapons.map((key) => ItemIdentifiers[key])
    .includes(s.items[Equipment.WEAPON_SLOT].getId()), 'weapon comes from the tier pool');
  assert.ok(tierOne.armour.BODY_SLOT.filter(Boolean).map((key) => ItemIdentifiers[key])
    .includes(s.items[Equipment.BODY_SLOT].getId()), 'body comes from the tier pool');
  assert.equal(s.inventory.get(ItemIdentifiers.TROUT), 16);
  assert.equal(s.changes[0], 0);
  s.ctx.nowMs += 600; a.update(s.ctx);
  assert.equal(s.attacks.length, 1, 'do not restart a fight every tick');
  assert.deepEqual(s.xp, [], 'no artificial XP');
  a.stop(s.ctx);
});

test('training balances melee skills and upgrades weapons and armour independently', () => {
  const s = trainingScene(5);
  s.levels[Skill.ATTACK.getIndex()] = 20;
  s.levels[Skill.DEFENCE.getIndex()] = 10;
  const a = createTrainCombatAction(trainingSpec, s.world); a.update(s.ctx);
  const weaponTier = trainingSpec.gearTiers.find((tier) => tier.minLevel === 20);
  const armourTier = trainingSpec.gearTiers.find((tier) => tier.minLevel === 10);
  assert.ok(weaponTier.weapons.map((key) => ItemIdentifiers[key])
    .includes(s.items[Equipment.WEAPON_SLOT].getId()), 'weapon tier follows Attack');
  assert.ok(armourTier.armour.BODY_SLOT.filter(Boolean).map((key) => ItemIdentifiers[key])
    .includes(s.items[Equipment.BODY_SLOT].getId()), 'armour tier follows Defence');
  assert.equal(s.changes[0], 1, 'train lowest skill: Strength');
  assert.equal(s.logs[0].stage, 'beginner', 'high Attack alone does not promote fragile bots');
  a.stop(s.ctx);
});

test('trainers finish fights before level promotion or ending a timed session', () => {
  const s = trainingScene();
  s.world.core.World.getNpcs = () => [s.npc, fakeNpc('Goblin', 3250, 3246)];
  const a = createTrainCombatAction({ ...chickenSpec, durationSeconds: { min: 1, max: 1 } }, s.world);
  a.update(s.ctx); s.levels.fill(10); s.ctx.nowMs = 5000;
  assert.equal(a.update(s.ctx), 'running');
  s.kill(); assert.equal(a.update(s.ctx), 'success'); a.stop(s.ctx);
  s.ctx.nowMs = 6000; a.update(s.ctx);
  assert.equal(s.logs.at(-1).stage, 'novice');
  a.stop(s.ctx);
});

test('higher training tiers select monks/barbarians and guards and walk from home', () => {
  for (const [level, stage] of [[20, 'intermediate'], [40, 'advanced']]) {
    const s = trainingScene(level); s.move(3089, 3524);
    s.world.core.World.getNpcs = () => [s.npc, fakeNpc('Barbarian', 3080, 3420), fakeNpc('Guard', 3211, 3430)];
    const a = createTrainCombatAction(trainingSpec, s.world); a.update(s.ctx);
    assert.equal(s.logs[0].stage, stage);
    assert.equal(s.attacks.length, 0);
    assert.equal(peekMovementRequest(s.player).reason, 'brain_combat_training');
    a.stop(s.ctx);
  }
});

test('NPC training skips occupied, forbidden, dead and unregistered targets', () => {
  for (const setup of ['occupy', 'deny', 'kill', 'unregister']) {
    const s = trainingScene(); s[setup]();
    const a = createTrainCombatAction(chickenSpec, s.world); a.update(s.ctx);
    assert.equal(s.attacks.length, 0, setup); a.stop(s.ctx);
  }
});

test('NPC reservations prevent simultaneous claims, and stop releases them', () => {
  const first = trainingScene(), second = trainingScene();
  second.world.core.World.getNpcsNear = () => [first.npc];
  const a = createTrainCombatAction(chickenSpec, first.world);
  const b = createTrainCombatAction(chickenSpec, second.world);
  a.update(first.ctx); b.update(second.ctx);
  assert.equal(second.attacks.length, 0);
  a.stop(first.ctx); second.ctx.nowMs += 2000; b.update(second.ctx);
  assert.deepEqual(second.attacks, [first.npc]); b.stop(second.ctx);
});

test('stalled targets are abandoned and death resets the training destination', () => {
  const s = trainingScene(), a = createTrainCombatAction(chickenSpec, s.world); a.update(s.ctx);
  s.ctx.nowMs += 46000; a.update(s.ctx);
  assert.equal(s.player.getCombat().getTarget(), null);
  assert.equal(s.attacks.length, 1);
  s.die(); a.update(s.ctx); s.revive(); s.ctx.nowMs += 2000; a.update(s.ctx);
  assert.equal(s.logs.length, 2); a.stop(s.ctx);
});

test('trainers skip a cluster the route planner cannot reach (jail, desert pass)', () => {
  const s = trainingScene();
  s.world.core.World.getNpcs = () => [fakeNpc('Chicken', 3330, 3298), fakeNpc('Chicken', 3130, 3298)];
  s.world.core.World.getNpcsNear = () => [];
  s.world.routes = { canReachSpot: (_player, cluster) => cluster.x < 3300 };
  const a = createTrainCombatAction(chickenSpec, s.world);
  a.update(s.ctx);
  assert.equal(s.logs[0].site, `${3130 >> 5},${3298 >> 5},0`, 'the unreachable one is passed over');
  a.stop(s.ctx);
});

test('beginners train on any NPC in their combat-level band, not on named ones', () => {
  const s = trainingScene();
  const frog = fakeNpc('Frog', 3218, 3185);
  const bigFrog = fakeNpc('Big frog', 3219, 3185);
  const duck = fakeNpc('Duck', 3217, 3185);
  s.move(3218, 3190);
  s.world.core.World.getNpcs = () => [duck, bigFrog, frog];
  s.world.core.World.getNpcsNear = () => [duck, bigFrog, frog];
  const a = createTrainCombatAction(trainingSpec, s.world);
  a.update(s.ctx);
  assert.equal(s.logs[0].site, `${3218 >> 5},${3185 >> 5},0`, 'the swamp frogs are found by level');
  assert.deepEqual(s.attacks, [frog], 'level 5 frog: in band; level 10 big frog: not yet; duck: excluded');
  a.stop(s.ctx);
});

test('a frozen movement request is dropped and the site rotates', () => {
  const realRandom = Math.random;
  Math.random = () => 0;
  try {
    const s = trainingScene();
    s.move(3170, 3240);
    s.world.core.World.getNpcs = () => [s.npc, fakeNpc('Chicken', 3330, 3298)];
    s.world.core.World.getNpcsNear = () => []; // nothing in view: walk to the cluster
    const a = createTrainCombatAction(trainingSpec, s.world);
    a.update(s.ctx);
    const firstSite = s.logs[0].site;
    assert.equal(firstSite, `${3230 >> 5},${3298 >> 5},0`, 'the nearest chicken cluster');
    assert.ok(peekMovementRequest(s.player), 'walking to the cluster');
    freeze(s, a);
    const visits = s.logs.filter((entry) => entry.stage);
    assert.equal(visits.length, 2, 'site is re-selected after the frozen walk');
    assert.notEqual(visits.at(-1).site, firstSite);
    assert.ok(peekMovementRequest(s.player), 'movement is re-requested');
    a.stop(s.ctx);
  } finally {
    Math.random = realRandom;
  }
});

test('a slow-ticking far bot does not call its fresh walk frozen after one late tick', () => {
  const s = trainingScene();
  s.move(3170, 3240);
  s.world.core.World.getNpcsNear = () => [];
  const a = createTrainCombatAction(trainingSpec, s.world);
  a.update(s.ctx);
  s.ctx.nowMs += 15000; // LOD + task budget: the next brain tick comes 15 s later
  a.update(s.ctx);
  assert.equal(s.logs.filter((entry) => entry.stage).length, 1, 'keeps its cluster');
  assert.ok(peekMovementRequest(s.player), 'still walking');
  a.stop(s.ctx);
});

test('a trainer at its cluster with nothing to fight waits there instead of blacklisting it', () => {
  const s = trainingScene();
  s.move(3229, 3297);
  s.world.core.World.getNpcsNear = () => []; // every chicken busy with someone else
  const a = createTrainCombatAction(trainingSpec, s.world);
  for (let i = 0; i < 6; i += 1) { a.update(s.ctx); s.ctx.nowMs += 3000; }
  assert.equal(peekMovementRequest(s.player), null, 'no walk onto the tile it already stands on');
  assert.equal(s.logs.filter((entry) => entry.stage).length, 1, 'stays on its cluster');
  a.stop(s.ctx);
});

test('a centre on water: a stalled walk within the cluster radius trains from where it stopped', () => {
  const s = trainingScene();
  s.move(3218, 3298); // 12 tiles from the centre, can get no closer
  s.world.core.World.getNpcsNear = () => [];
  const a = createTrainCombatAction(trainingSpec, s.world);
  a.update(s.ctx);
  assert.ok(peekMovementRequest(s.player), 'walks toward the centre');
  freeze(s, a);
  assert.equal(s.logs.filter((entry) => entry.stage).length, 1, 'keeps its cluster');
  s.ctx.nowMs += 2000; a.update(s.ctx);
  assert.equal(peekMovementRequest(s.player), null, 'settled: no more centre walks');
  a.stop(s.ctx);
});

test('a walk frozen on the way to one fenced NPC skips that NPC, not the cluster', () => {
  const s = trainingScene();
  s.move(3230, 3290);
  s.world.core.World.getNpcs = () => [s.npc, fakeNpc('Chicken', 3226, 3310)];
  s.world.core.RsmodRouteFinding = class {
    findRoute({ destX, destY, moveNear }) { return { success: moveNear === true, endX: destX, endY: destY - 1 }; }
  };
  const a = createTrainCombatAction(trainingSpec, s.world);
  a.update(s.ctx);
  assert.ok(peekMovementRequest(s.player), 'walking at the fenced chicken');
  freeze(s, a);
  assert.equal(s.logs.filter((entry) => entry.stage).length, 1, 'and for this bot');
  a.stop(s.ctx);
});

test('maxFailedTargets targets in a row that never take damage fail the training site', () => {
  const realRandom = Math.random;
  Math.random = () => 0;
  try {
    const s = trainingScene();
    const second = { ...s.npc, getLocation: () => new Location(3232, 3298, 0) };
    const third = { ...s.npc, getLocation: () => new Location(3234, 3298, 0) };
    s.world.core.World.getNpcsNear = () => [s.npc, second, third];
    const a = createTrainCombatAction({ ...chickenSpec, maxFailedTargets: 3 }, s.world);
    a.update(s.ctx);
    assert.equal(s.attacks.length, 1);
    s.move(3231, 3298); s.ctx.nowMs = 47000;
    assert.equal(a.update(s.ctx), 'running');
    s.move(3232, 3298); s.ctx.nowMs = 93000;
    assert.equal(a.update(s.ctx), 'running');
    s.move(3233, 3298); s.ctx.nowMs = 139000;
    assert.equal(a.update(s.ctx), 'failed', 'the site is abandoned after three stalled targets');
    assert.equal(s.attacks.length, 3, 'every stalled target was replaced');
    a.stop(s.ctx);
  } finally {
    Math.random = realRandom;
  }
});

test('repeated frozen movement requests fail the site instead of hopping forever', () => {
  const s = trainingScene();
  s.move(3170, 3240);
  s.world.core.World.getNpcs = () => [s.npc, fakeNpc('Chicken', 3330, 3298), fakeNpc('Chicken', 3400, 3298)];
  const a = createTrainCombatAction({ ...chickenSpec, maxFailedTargets: 3 }, s.world);
  a.update(s.ctx);
  for (let i = 0; i < 2; i += 1) assert.equal(freeze(s, a), 'running');
  assert.equal(freeze(s, a), 'failed', 'three stalls fail the activity');
  assert.ok(s.logs.some((entry) => entry.failures === 3), 'the stall is logged');
  a.stop(s.ctx);
});

test('a held fight that lands no hit walks the target so gates can open', () => {
  const s = trainingScene();
  const a = createTrainCombatAction(chickenSpec, s.world);
  a.update(s.ctx);
  assert.equal(s.player.getCombat().getTarget(), s.npc);
  s.ctx.nowMs += 7000;
  a.update(s.ctx);
  const request = peekMovementRequest(s.player);
  assert.equal(request?.reason, 'brain_combat_training');
  assert.equal(request?.x, 3230);
  assert.equal(request?.y, 3298);
  a.stop(s.ctx);
});

test('a two-handed weapon clears the shield slot', () => {
  const s = trainingScene();
  s.ctx.state.combatStyle = 'ranged';
  s.items[Equipment.SHIELD_SLOT] = new s.TrainingItem(ItemIdentifiers.WOODEN_SHIELD, 1);
  const a = createTrainCombatAction(chickenSpec, s.world);
  a.update(s.ctx);
  assert.equal(s.items[Equipment.SHIELD_SLOT].getId(), -1, 'shield removed for a two-handed bow');
  a.stop(s.ctx);
});

test('a long walk counts as progress for an action that reports none (a far bank)', () => {
  let x = 3200;
  const walking = { id: 'bank', update: () => 'running' };
  const player = { ...fakePlayer('walker'), getLocation: () => ({ getX: () => x, getY: () => 3200, getZ: () => 0 }) };
  const brain = new BotBrain({ player, state: {}, world: { log() {} }, registry: fakeRegistry(),
    activity: { id: 'walk_activity', actions: [walking], repeat: true } });
  for (let t = 1000; t <= 400000; t += 60000) { x += 10; brain.tick(t); }
  assert.equal(brain.frames.length, 1, 'still walking after more than three minutes');
});

test('a pvp_fighter routine counts seeking and fighting as progress, so its wait is not a stall', () => {
  const { scriptAction } = require('../plugins/sdk/ScriptRuntime.PlayerSdk');
  const { Location: Loc } = require('../dist/game/model/Location');
  const fighter = require('../plugins/bots/scripts/PvpFighterScript.plugin').script;
  const a = scriptAction(fighter, () => ({ sdk: {}, bot: {} }));
  let x = 3200;
  const attributes = new Map();
  const player = {
    ...fakePlayer('wildy'), getLocation: () => new Loc(x, 3500, 0),
    getCombat: () => ({ getTarget: () => null, getAttacker: () => null }),
    getInventory: () => ({ getItems: () => [] }), getSkillManager: () => ({ getTotalExp: () => 0 }), getHitpoints: () => 99,
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
  };
  const ctx = { player, state: {}, nowMs: 1000 };
  a.update(ctx); // starts the run, which notes where the bot stands
  assert.equal(a.madeProgress(ctx), false, 'standing still with no fight is not progress');
  x = 3201;
  assert.equal(a.madeProgress(ctx), true, 'seeking movement is progress without a target');
  const target = {};
  player.getCombat = () => ({ getTarget: () => target, getAttacker: () => null });
  a.madeProgress(ctx);
  assert.equal(a.madeProgress(ctx), true, 'a live fight is progress while standing still');
  a.stop(ctx);
});

test('a frame with no progress for three minutes fails and logs a stall', () => {
  const logs = [];
  const stalled = { id: 'stalled', update: () => 'running' };
  const activity = { id: 'stall_activity', actions: [stalled], repeat: true };
  const brain = new BotBrain({
    player: fakePlayer(), state: {},
    world: { log: (message, details) => logs.push({ message, details }) },
    registry: fakeRegistry(), activity,
  });
  brain.tick(1000);
  brain.tick(181000);
  brain.tick(181001);
  assert.equal(brain.frames.length, 0, 'the stalled frame was dropped');
  assert.ok(logs.some((entry) => entry.message === 'bot_brain_frame_stalled'));
  assert.ok(brain.registry.blocked.includes('stall_activity'), 'the activity is cooled down');
});

test('a door is opened when it unblocks the current segment of a longer route', () => {
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { maybeOpenDoor } = require('../plugins/bots/brain/DoorOpening.PlayerBots');
  const gate = {
    getId: () => 7,
    getLocation: () => ({ getX: () => 104, getY: () => 102, getZ: () => 0 }),
    getDefinition: () => ({ name: 'Gate', getInteractions: () => ['Open'] }),
  };
  MapObjects.mapObjects.set(MapObjects.getHash(104, 102, 0), [gate]);
  let open = false;
  const world = {
    core: {
      RegionManager: {
        getClipping: () => 0,
        removeObjectClipping: () => { open = true; },
        addObjectClipping: () => { open = false; },
      },
      RsmodRouteFinding: class {
        findRoute({ destX, destY, locShape, moveNear }) {
          if (locShape === -2 && !moveNear) return { success: open };
          if (destX === 200 && destY === 200) {
            return { success: false, endX: 100, endY: 100 };
          }
          return open
            ? { success: true, endX: 110, endY: 110 }
            : { success: true, endX: 100, endY: 100 };
        }
      },
      PathFinder: { calculateWalkRoute: () => 1 },
    },
    emitObjectInteraction: () => true,
  };
  const player = { ...fakePlayer('bot', 100, 100), getMovementQueue: () => ({ size: () => 0 }) };
  const request = { x: 200, y: 200, z: 0, lastSegmentX: 110, lastSegmentY: 110 };
  assert.equal(maybeOpenDoor({ player, state: {}, world, request, select: true }), true,
    'final target is unroutable, but the segment behind the gate is reachable');
  MapObjects.mapObjects.delete(MapObjects.getHash(104, 102, 0));
});

test('training stages pick opponents by overlapping NPC combat-level bands', () => {
  const stages = [...trainingSpec.stages].sort((a, b) => a.minLevel - b.minLevel);
  assert.equal(stages[0].minLevel, 1);
  for (const [index, stage] of stages.entries()) {
    assert.ok(stage.npcLevels.min >= 1 && stage.npcLevels.max >= stage.npcLevels.min, stage.id);
    const next = stages[index + 1];
    if (next) assert.ok(next.npcLevels.min <= stage.npcLevels.max, `${stage.id} -> ${next.id} leaves no gap`);
  }
  assert.ok(stages.every((stage) => !stage.names && !stage.sites), 'no hard-coded NPC names or areas');
});

test('the NPC cluster index never places a cluster in the Wilderness', () => {
  const { buildNpcClusters, nearestClusters } = require('../plugins/bots/brain/NpcClusterIndex.PlayerBots');
  const spawns = JSON.parse(fs.readFileSync('data/definitions/npc-spawns.json', 'utf8'));
  const index = buildNpcClusters(spawns.map((n) => ({ key: n.name, x: n.x, y: n.y, z: n.level })));
  assert.ok(nearestClusters(index, ['Goblin'], { x: 3222, y: 3218, z: 0 })[0].distance < 100);
  assert.equal(nearestClusters(index, ['Goblin'], { x: 3100, y: 3700, z: 0 })
    .some((cluster) => cluster.y >= 3520 && cluster.y <= 3967 && cluster.x >= 2944 && cluster.x <= 3392), false);
});

test('bots discover unvisited NPC spawns and count activated spawns only once', () => {
  const { npcClustersFor, nearestClusters } = require('../plugins/bots/brain/NpcClusterIndex.PlayerBots');
  const at = { getX: () => 3222, getY: () => 3218, getZ: () => 0 };
  const npc = (owner) => ({
    getSpawnPosition: () => at,
    getDefinition: () => ({ name: 'Chicken' }),
    getSpawnLineage: () => ({ owner }),
  });
  const world = { core: {
    NpcSpawnDefinition: { all: () => [{ getId: () => 1, getPosition: () => at }] },
    NpcDefinition: { forId: () => ({ name: 'Chicken' }) },
    World: { getNpcs: () => [npc('npc-spawns'), npc('a plugin')] },
  } };
  const index = npcClustersFor(world, 'name', (definition) => definition.name);
  const [cluster] = nearestClusters(index, ['Chicken'], { x: 3222, y: 3218, z: 0 });
  assert.equal(cluster.count, 2, 'one recorded spawn plus one plugin spawn');
  const unvisited = { core: { ...world.core, World: { getNpcs: () => [] } } };
  const [pending] = nearestClusters(npcClustersFor(unvisited, 'name', (definition) => definition.name), ['Chicken'], { x: 3000, y: 3000, z: 0 });
  assert.equal(pending.count, 1, 'a bot can choose a destination before its NPCs exist');
});

test('replacing a training brain stops its NPC fight and releases its claim', () => {
  const s = trainingScene();
  const a = createTrainCombatAction(chickenSpec, s.world);
  const activity = { id: 'train', actions: [a], repeat: true };
  const brain = new BotBrain({ player: s.player, state: s.ctx.state, world: s.world,
    registry: fakeRegistry(), activity });
  brain.tick(1000); brain.tick(1600);
  assert.equal(s.player.getCombat().getTarget(), s.npc);
  brain.reset();
  assert.equal(s.player.getCombat().getTarget(), null);
  assert.equal(peekMovementRequest(s.player), null);
});

test('far bots visited round-robin under the task budget still think every stride', () => {
  const { BotBehaviorTask } = require('../plugins/bots/behaviours/task/BehaviorTask.PlayerBots');
  const task = { _cycleCounter: 0 };
  const state = {};
  const ran = [];
  // The budget lets the round-robin reach this bot only every 8th cycle; LOD stride 12.
  // `(cycle + shard) % 12 === 0` never holds on cycles 3, 11, 19, ... (shard 3): starved.
  for (let cycle = 3; cycle < 400; cycle += 8) {
    task._cycleCounter = cycle;
    if (BotBehaviorTask.prototype.isDue.call(task, state, 12, 3)) ran.push(cycle);
  }
  const gaps = ran.slice(1).map((cycle, index) => cycle - ran[index]);
  assert.ok(ran.length > 20, `ran ${ran.length} times`);
  assert.ok(Math.max(...gaps) <= 16, 'never more than one visit past its stride');
});

test('the long route planner finds detours past walls and through gates, and gives up on islands', () => {
  const { planRoute } = require('../plugins/bots/behaviours/navigation/LongRoutePlanner.PlayerBots');
  const WALL_EAST = 0x8, WALL_WEST = 0x80, BLOCK_WALK = 0x200000;
  // A north-south wall at x=100|101 from y=0..399; its only gap is 150 tiles north of the bot.
  const wall = (x, y) => (y < 400 && y !== 350 ? (x === 100 ? WALL_EAST : x === 101 ? WALL_WEST : 0) : 0);
  const detour = planRoute({ from: { x: 90, y: 200, z: 0 }, to: { x: 110, y: 200 }, getFlag: wall });
  assert.ok(detour, 'a way round exists');
  assert.ok(detour.waypoints.some((point) => point.y >= 340), 'the route goes up to the gap, past the 128-tile window');
  // The same wall with a gate at y=200: through the gate, the far side marked as a door.
  const gated = planRoute({ from: { x: 90, y: 200, z: 0 }, to: { x: 110, y: 200 }, getFlag: wall,
    isDoor: (x, y) => (x === 100 || x === 101) && y === 200 });
  assert.ok(gated.tiles < 40, 'straight through the gate');
  assert.deepEqual(gated.waypoints.find((point) => point.door), { x: 101, y: 200, z: 0, door: true });
  // An island ringed by water: no route.
  const island = (x, y) => (Math.max(Math.abs(x - 300), Math.abs(y - 300)) <= 3 ? 0 : Math.max(Math.abs(x - 300), Math.abs(y - 300)) <= 12 ? BLOCK_WALK : 0);
  assert.equal(planRoute({ from: { x: 250, y: 300, z: 0 }, to: { x: 300, y: 300 }, getFlag: island }), null);
});

test('the long route planner goes through a closed door that blocks its whole tile (a diagonal door)', () => {
  const { planRoute } = require('../plugins/bots/behaviours/navigation/LongRoutePlanner.PlayerBots');
  const LOC = 0x100, BLOCK_WALK = 0x200000;
  // A one-tile corridor north-south at x=158, y=120..160, blocked floor all round; a closed
  // diagonal door stands on (158, 140), the only way from the north half to the south half.
  const corridor = (door) => (x, y) => (x !== 158 || y < 120 || y > 160 ? BLOCK_WALK : y === 140 && door ? LOC : 0);
  const isDoor = (x, y) => x === 158 && y === 140;
  const route = planRoute({ from: { x: 158, y: 152, z: 0 }, to: { x: 158, y: 125 }, getFlag: corridor(true), isDoor, exactOnly: true });
  assert.ok(route, 'a route through the door');
  // The walk stops before the door, and the door's own tile is the crossing the bot must stand on.
  const at = route.waypoints.findIndex((point) => point.door);
  assert.deepEqual(route.waypoints[at], { x: 158, y: 140, z: 0, door: true });
  assert.deepEqual(route.waypoints[at - 1], { x: 158, y: 141, z: 0 });
  // Any other loc blocking the tile still blocks it.
  assert.equal(planRoute({ from: { x: 158, y: 152, z: 0 }, to: { x: 158, y: 125 }, getFlag: corridor(true), exactOnly: true }), null);
});

test('a planned walk never skips the far side of a gate it has not crossed', () => {
  const { nextWaypoint } = require('../plugins/bots/behaviours/navigation/LongRoutes.PlayerBots');
  const { Location: Loc } = require('../dist/game/model/Location');
  let at = new Loc(3254, 3268, 0);
  const player = { getLocation: () => at, getPrivateArea: () => null };
  const request = {
    x: 3285, y: 3361, z: 0,
    route: { index: 0, waypoints: [
      { x: 3254, y: 3267, z: 0 }, { x: 3253, y: 3267, z: 0, door: true }, { x: 3247, y: 3274, z: 0 },
    ] },
  };
  assert.deepEqual(nextWaypoint(player, request), { x: 3253, y: 3267, z: 0, door: true },
    'a tile away but inside the fence: still walk (and open the gate) to the far side');
  at = new Loc(3253, 3267, 0);
  assert.deepEqual(nextWaypoint(player, request), { x: 3247, y: 3274, z: 0 }, 'crossed: on to the next');
});

test('bots are given tools, never resources: inputs come from gathering or the bank', () => {
  const raw = JSON.parse(fs.readFileSync('data/definitions/bot-activities.json', 'utf8'));
  const TOOLS = new Set(['tinderbox', 'small_fishing_net', 'fly_fishing_rod', 'lobster_pot', 'harpoon']);
  // A template's "$tool" is whatever each activity fills it with.
  for (const activity of raw.activities) {
    if (activity.fields?.tool !== undefined) {
      assert.ok(TOOLS.has(activity.fields.tool), `${activity.id}: ${activity.fields.tool} is a tool`);
    }
  }
  TOOLS.add('$tool');
  const conjured = [];
  const walk = (node, where) => {
    if (Array.isArray(node)) return node.forEach((child) => walk(child, where));
    if (!node || typeof node !== 'object') return;
    if (node.type === 'ensureItem') conjured.push(`${where}: ${node.item}`);
    for (const [key, child] of Object.entries(node)) walk(child, `${where}.${key}`);
  };
  walk(raw.templates, 'templates');
  walk(raw.activities, 'activities');
  assert.deepEqual(conjured.filter((entry) => !TOOLS.has(entry.split(': ')[1])), [], 'ensureItem only for tools');
  // Fresh bots have empty banks, so nothing withdraws inputs: smelting and burning only
  // follow on from mining and woodcutting, using what the bot just gathered.
  assert.ok(!JSON.stringify(raw).includes('"withdraw"'), 'no activity relies on a stocked bank');
  const followOns = (template) => template.actions.find((action) => action.type === 'choose').options
    .flatMap((option) => option.actions.map((action) => action.type));
  assert.ok(followOns(raw.templates.chop_trees).includes('lightFire'), 'woodcutters can burn their logs');
  assert.ok(followOns(raw.templates.mine_rocks).includes('smelt'), 'miners can smelt their ore');
});

test('old local activity files are not loaded or rewritten by the real registry', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { createBotActivityRegistry } = require('../plugins/bots/brain/ActivityRegistry.PlayerBots');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-editor-registry-'));
  try {
    const editorPath = path.join(dir, 'activities.json');
    const source = JSON.stringify([
      { id: 'custom_walk', repeat: false, actions: [{ type: 'walkTo', x: 3222, y: 3218, z: 0, radius: 3 }] },
      { id: 'custom_graph', repeat: false, graph: { nodes: [], edges: [] } },
    ]);
    fs.writeFileSync(editorPath, source);
    const registry = createBotActivityRegistry({ editorPath, world: { core: PluginManager.getCoreApi() } });
    assert.equal(registry.byId.has('custom_walk'), false);
    assert.equal(registry.byId.has('custom_graph'), false);
    assert.equal(fs.readFileSync(editorPath, 'utf8'), source);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('combat-training preset and a plugin variant compile against the real core API', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { createBotActivityRegistry } = require('../plugins/bots/brain/ActivityRegistry.PlayerBots');
  const core = PluginManager.getCoreApi();
  const api = { emitCustomEvent(_, { registerRoutine }) {
    registerRoutine({ id: 'magic_training', name: 'Magic training', createActions: ({ action }) => [
      action({ type: 'trainCombat', preset: 'default', styles: ['magic'], durationSeconds: { min: 30, max: 90 }, food: 'LOBSTER', foodAmount: 12, maxFailedTargets: 9, spreadDistance: 240 }),
    ] });
  } };
  const registry = createBotActivityRegistry({ world: { core }, api });
  assert.equal(registry.byId.get('combat_training').actions[0].id, 'trainCombat');
  assert.equal(registry.byId.get('magic_training').actions[0].id, 'trainCombat');
});

test('a rotation switches activity after its time, never mid-fight or under an overlay', () => {
  const chop = { id: 'chop', repeat: true, actions: [action('c', [])] };
  const mine = { id: 'mine', repeat: true, actions: [action('m', [])] };
  const picks = [];
  const registry = {
    ...fakeRegistry(),
    pickActivity: (_, __, options) => { picks.push(options); return options.avoid === 'chop' ? mine : chop; },
  };
  let target = null;
  const player = { ...fakePlayer(), getCombat: () => ({ getTarget: () => target, getAttacker: () => null }) };
  const logs = [];
  const brain = new BotBrain({
    player, state: {}, registry, world: { log: (message) => logs.push(message) }, activity: chop, nowMs: 0,
    rotation: { activityIds: ['chop', 'mine'], weights: { chop: 2, mine: 1 }, switchAfterMs: { min: 1000, max: 1000 } },
  });
  brain.tick(500);
  assert.equal(brain.frames[0].behaviour.id, 'chop', 'not due yet');
  target = {};
  brain.tick(1500);
  assert.equal(brain.frames[0].behaviour.id, 'chop', 'waits for the fight to end');
  target = null;
  brain.pushActivity({ id: 'bank_trip', actions: [action('bank', ['success'])] }, 1500);
  brain.tick(1600);
  brain.tick(1650);
  assert.equal(brain.frames[0].behaviour.id, 'chop', 'waits for the overlay to finish');
  brain.tick(1700);
  assert.equal(brain.frames.length, 1);
  assert.equal(brain.frames[0].behaviour.id, 'mine');
  assert.deepEqual(picks.at(-1), { allowed: ['chop', 'mine'], weights: { chop: 2, mine: 1 }, avoid: 'chop' });
  assert.equal(registry.slots.get('chop'), 0, 'the old activity gave its slot back');
  assert.ok(logs.includes('bot_brain_activity_switch'));
});

test('sites split each mode\'s count over the tiers and the registry only assigns their activities', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { createBotActivityRegistry } = require('../plugins/bots/brain/ActivityRegistry.PlayerBots');
  const registry = createBotActivityRegistry({ world: { core: PluginManager.getCoreApi() } });
  const bySite = new Map(registry.sites.map((site) => [site.id, site]));
  const towns = ['lumbridge'];
  const configured = JSON.parse(fs.readFileSync('data/definitions/bot-sites.json', 'utf8')).sites;
  const total = (counts) => typeof counts === 'number' ? counts : Object.values(counts).reduce((sum, count) => sum + count, 0);
  for (const town of towns) {
    const bots = configured.find((site) => site.id === town).bots;
    assert.equal(registry.sites.filter((site) => site.id.startsWith(`${town}_`)).reduce((sum, site) => sum + site.count, 0),
      Object.values(bots).reduce((sum, counts) => sum + total(counts), 0), `${town} spawns exactly its configured bots`);
  }
  const raw = JSON.parse(fs.readFileSync('data/definitions/bot-activities.json', 'utf8'));
  for (const site of registry.sites) {
    assert.equal(site.activities.length, 1, site.id);
    const level = raw.activities.find((activity) => activity.id === site.activities[0].id)?.fields?.level ?? 1;
    assert.ok(level <= site.levels.all[0], `${site.id} can do ${site.activities[0].id} (needs ${level})`);
  }
  assert.deepEqual(bySite.get('lumbridge_woodcutting_experts').levels, { all: [60, 99], combat: [90, 126] });
  assert.equal(bySite.get('lumbridge_woodcutting_experts').activities[0].id, 'yew_trees', 'each tier takes the best activity it can do');
  assert.equal(bySite.get('lumbridge_woodcutting_novices').activities[0].id, 'normal_trees');
  assert.equal(bySite.get('lumbridge_mining_experts').activities[0].id, 'mithril_rocks');
  const expertsRotation = bySite.get('lumbridge_woodcutting_experts').rotation;
  assert.equal(bySite.get('lumbridge_mining_experts').rotation, expertsRotation, 'a site tier shares one rotation');
  assert.deepEqual(expertsRotation.switchAfterMs, { min: 15 * 60000, max: 25 * 60000 });
  assert.equal(expertsRotation.weights.yew_trees, bySite.get('lumbridge_woodcutting_experts').count, 'switches are weighted by the mode counts');
  const os = require('node:os');
  const path = require('node:path');
  const sitesPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bot-sites-')), 'bot-sites.json');
  fs.writeFileSync(sitesPath, JSON.stringify({ sites: [{ id: 'camp', x: 3222, y: 3218, bots: { woodcutting: 30, mining: { experts: 7 } } }] }));
  const split = new Map(createBotActivityRegistry({ world: { core: PluginManager.getCoreApi() }, sitesPath }).sites
    .map((site) => [site.id, site.count]));
  assert.deepEqual(['novices', 'intermediates', 'advanced', 'experts'].map((tier) => split.get(`camp_woodcutting_${tier}`)),
    [8, 8, 7, 7], '30 woodcutters split evenly, lowest tiers take the remainder');
  assert.deepEqual(['novices', 'intermediates', 'advanced', 'experts'].map((tier) => split.get(`camp_mining_${tier}`)),
    [undefined, undefined, undefined, 7], 'per-tier counts: only the listed tiers spawn');
  fs.writeFileSync(sitesPath, JSON.stringify({ sites: [{ id: 'camp', x: 3222, y: 3218, bots: { basket_weaving: 4 } }] }));
  assert.throws(() => createBotActivityRegistry({ world: { core: PluginManager.getCoreApi() }, sitesPath }), /unknown mode 'basket_weaving'/);
  fs.writeFileSync(sitesPath, JSON.stringify({ sites: [{ id: 'camp', x: 3222, y: 3218, bots: { woodcutting: { gods: 4 } } }] }));
  assert.throws(() => createBotActivityRegistry({ world: { core: PluginManager.getCoreApi() }, sitesPath }), /unknown tier 'gods'/);
  fs.writeFileSync(sitesPath, JSON.stringify({ sites: [{ id: 'camp', x: 3222, y: 3218, bots: { woodcutting: 4, mining: 4 } }] }));
  const fixed = createBotActivityRegistry({ world: { core: PluginManager.getCoreApi() }, sitesPath });
  assert.ok(fixed.sites.every((site) => site.rotation === null), 'no switchMinutes, no switching');
  const weighted = new Map();
  for (let i = 0; i < 2000; i++) {
    const skilled = { ...fakePlayer(), getSkillManager: () => ({ getCurrentLevel: () => 99 }) };
    const id = registry.pickActivity(skilled, 0, { allowed: ['yew_trees', 'mithril_rocks'], weights: { yew_trees: 3, mithril_rocks: 1 } })?.id;
    weighted.set(id, (weighted.get(id) ?? 0) + 1);
  }
  const yewShare = weighted.get('yew_trees') / 2000;
  assert.ok(yewShare > 0.68 && yewShare < 0.82, `weights bias the pick (yews ${yewShare})`);
  const sitesFile = JSON.parse(fs.readFileSync('data/definitions/bot-sites.json', 'utf8'));
  const loadouts = JSON.parse(fs.readFileSync('plugins/bots/scripts/pvp/data/pvp-bot-loadouts.json', 'utf8')).loadouts;
  for (const site of sitesFile.sites.filter((entry) => entry.pvp)) {
    const tagged = loadouts.filter((loadout) => loadout.tags.includes(site.pvp.style) &&
      (site.pvp.style === 'f2p' || !loadout.tags.includes('f2p'))).map((loadout) => loadout.id);
    assert.deepEqual([...getWildernessHotspot(site.id).allowedLoadouts], tagged, `${site.id} gears from its '${site.pvp.style}' loadouts`);
    assert.equal(getWildernessHotspot(site.id).targetBots, site.bots, site.id);
  }
  const { siteToHotspot } = require('../plugins/bots/scripts/pvp/WildernessHotspotRegistry.PlayerBots')._test;
  const pure = sitesFile.sites.find((entry) => entry.pvp?.style === 'pure');
  const listed = (ids) => siteToHotspot({ ...pure, pvp: { ...pure.pvp, loadouts: ids } }, loadouts).allowedLoadouts;
  assert.deepEqual(listed(['initiate_pure', 'f2p_rune_pure', 'initiate_pure']), ['initiate_pure', 'f2p_rune_pure'],
    'pvp.loadouts replaces the style tags, f2p groups included, once each');
  assert.throws(() => listed(['initiate_pure', 'no_such_group']), /unknown loadout no_such_group/);
  assert.throws(() => listed([]), /at least one loadout/);
  const player = fakePlayer();
  assert.equal(registry.pickActivity(player, 0, { allowed: ['combat_training'] })?.id, 'combat_training');
  assert.equal(registry.pickActivity(player, 0, { allowed: ['combat_training'], avoid: 'combat_training' }), null);
});

test('a site\'s levels are applied to every skill of a spawned bot (hitpoints at least 10)', () => {
  const { applyLevels } = require('../plugins/bots/brain/SiteSpawner.PlayerBots');
  const set = new Map();
  const manager = {
    setCurrentLevel(skill, level) { set.set(skill.getName(), level); return this; },
    setMaxLevels() { return this; },
    setExperience() { return this; },
  };
  const bot = { getSkillManager: () => manager, getUpdateFlag: () => ({ flag() {} }) };
  applyLevels(bot, 1);
  assert.equal(set.get(Skill.ATTACK.getName()), 1);
  assert.equal(set.get(Skill.HITPOINTS.getName()), 10, 'hitpoints never below 10');
  assert.equal(set.get(Skill.AGILITY.getName()), 99, 'agility is always 99 so shortcuts are usable');
  applyLevels(bot, { all: 40, mining: 60 });
  assert.equal(set.get(Skill.ATTACK.getName()), 40);
  assert.equal(set.get(Skill.MINING.getName()), 60, 'per-skill override');
  applyLevels(bot, { all: [30, 35] });
  const rolled = set.get(Skill.ATTACK.getName());
  assert.ok(rolled >= 30 && rolled <= 35, `a band rolls inside it (got ${rolled})`);
  const { combatLevelOf } = require('../plugins/bots/brain/SiteSpawner.PlayerBots');
  assert.equal(combatLevelOf([1, 1, 1, 10, 1, 1, 1]), 3);
  assert.equal(combatLevelOf([99, 99, 99, 99, 99, 99, 99]), 126);
  const combatSkills = [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.HITPOINTS, Skill.RANGED, Skill.MAGIC, Skill.PRAYER];
  for (const band of [[3, 30], [30, 60], [60, 90], [90, 126]]) {
    for (let i = 0; i < 50; i++) {
      applyLevels(bot, { all: [1, 19], combat: band });
      const combat = combatLevelOf(combatSkills.map((skill) => set.get(skill.getName())));
      assert.ok(combat >= band[0] && combat <= band[1], `combat ${combat} inside ${band}`);
      assert.ok(set.get(Skill.MINING.getName()) <= 19, 'non-combat skills keep the skill band');
    }
  }
});

test('a spawned bot is dressed for its tier with real items and keeps the weapon slot free', () => {
  const { applyOutfit, outfitTier } = require('../plugins/bots/brain/SiteSpawner.PlayerBots');
  const { Equipment } = require('../src/main/typescript/elvarg/game/model/container/impl/Equipment');
  assert.equal(outfitTier(1), 'novice');
  assert.equal(outfitTier({ all: [1, 19] }), 'novice');
  assert.equal(outfitTier({ all: [20, 39] }), 'mid');
  assert.equal(outfitTier({ all: [40, 59] }), 'advanced');
  assert.equal(outfitTier({ all: [60, 99] }), 'elite');
  const slots = [Equipment.HEAD_SLOT, Equipment.CAPE_SLOT, Equipment.AMULET_SLOT, Equipment.BODY_SLOT,
    Equipment.LEG_SLOT, Equipment.HANDS_SLOT, Equipment.FEET_SLOT];
  const worn = new Map();
  const bot = {
    getEquipment: () => ({ set: (slot, item) => worn.set(slot, item.getId()), refreshItems() {} }),
    getUpdateFlag: () => ({ flag() {} }),
  };
  applyOutfit(bot, 'elite');
  for (const slot of slots) {
    assert.ok(worn.get(slot) > 0, `slot ${slot} has a real item`);
  }
  assert.equal(worn.has(Equipment.WEAPON_SLOT), false, 'the skill tool owns the weapon slot');
});

test('timed visits rotate between sites without requiring a level-up', () => {
  const s = trainingScene(10);
  s.world.core.World.getNpcs = () => [fakeNpc('Cow', 3253, 3284), fakeNpc('Goblin', 3250, 3246)];
  const a = createTrainCombatAction({ ...trainingSpec, durationSeconds: { min: 1, max: 1 } }, s.world);
  a.update(s.ctx);
  const firstSite = s.logs[0].site;
  s.ctx.nowMs += 1500;
  assert.equal(a.update(s.ctx), 'success');
  a.stop(s.ctx); a.update(s.ctx);
  assert.notEqual(s.logs.at(-1).site, firstSite);
  a.stop(s.ctx);
});

test('trainers spread over NPC clusters by size and distance', () => {
  // Bots stand at 3230,3298. West and east clusters are equally far; the big near one is closest.
  const npcs = [
    fakeNpc('Chicken', 3130, 3298), fakeNpc('Chicken', 3130, 3299),
    fakeNpc('Chicken', 3330, 3298), fakeNpc('Chicken', 3330, 3299),
    ...Array.from({ length: 4 }, (_, i) => fakeNpc('Chicken', 3232 + i, 3298)),
  ];
  const trainers = Array.from({ length: 16 }, () => {
    const s = trainingScene();
    s.world.core.World.getNpcs = () => npcs;
    const a = createTrainCombatAction(chickenSpec, s.world);
    a.update(s.ctx);
    return { s, a };
  });
  const counts = new Map();
  for (const { s } of trainers) counts.set(s.logs[0].site, (counts.get(s.logs[0].site) ?? 0) + 1);
  const at = (x, y) => counts.get(`${x >> 5},${y >> 5},0`) ?? 0;
  assert.equal(counts.size, 3, `every cluster is used: ${JSON.stringify([...counts])}`);
  assert.ok(Math.abs(at(3130, 3298) - at(3330, 3298)) <= 1, 'equal clusters share equally');
  assert.ok(at(3232, 3298) > at(3130, 3298) * 2, 'the bigger, nearer cluster takes the most');
  for (const { s, a } of trainers) a.stop(s.ctx);
});

test('NPC trainers do not cross private areas or attack a non-attackable NPC', () => {
  for (const kind of ['instance', 'noncombat']) {
    const s = trainingScene();
    if (kind === 'instance') s.npc.getPrivateArea = () => ({});
    else s.npc.getCurrentDefinition = () => ({ isAttackable: () => false, getName: () => 'Chicken' });
    const a = createTrainCombatAction(trainingSpec, s.world); a.update(s.ctx);
    assert.equal(s.attacks.length, 0);
    a.stop(s.ctx);
  }
});

test('a path-blocked movement request walks to and opens the door that unblocks the route', () => {
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { maybeOpenDoor } = require('../plugins/bots/brain/DoorOpening.PlayerBots');
  const gate = (id, x, y, action = 'Open') => ({
    getId: () => id,
    getLocation: () => ({ getX: () => x, getY: () => y, getZ: () => 0 }),
    getDefinition: () => ({ name: 'Gate', getInteractions: () => [action] }),
  });
  const wrongDoor = gate(1, 104, 102);
  const rightDoor = gate(2, 109, 108);
  const behind = gate(3, 95, 95);
  const openGate = gate(4, 106, 104, 'Close');
  const objects = [wrongDoor, rightDoor, behind, openGate];
  for (const object of objects) {
    const loc = object.getLocation();
    MapObjects.mapObjects.set(MapObjects.getHash(loc.getX(), loc.getY(), 0), [object]);
  }
  const openClips = new Set();
  let routeImproves = false;
  const world = {
    core: {
      RegionManager: {
        getClipping: () => 0,
        removeObjectClipping: (object) => { openClips.add(object.getId()); routeImproves = openClips.has(2); },
        addObjectClipping: (object) => { openClips.delete(object.getId()); routeImproves = openClips.has(2); },
      },
      RsmodRouteFinding: class {
        findRoute({ locShape, moveNear }) {
          if (locShape === -2 && !moveNear) return { success: routeImproves };
          if (!moveNear) return { success: true, endX: 0, endY: 0 };
          return routeImproves
            ? { success: true, endX: 110, endY: 110 }
            : { success: true, endX: 100, endY: 100 };
        }
      },
      PathFinder: { calculateWalkRoute: (_player, x, y) => { world.walked.push(`${x},${y}`); return 1; } },
    },
    emitObjectInteraction: (payload) => { world.emitted.push(payload); return true; },
    emitted: [],
    walked: [],
  };
  let location = { getX: () => 100, getY: () => 100, getZ: () => 0 };
  const player = {
    ...fakePlayer('bot', 100, 100),
    getLocation: () => location,
    getMovementQueue: () => ({ size: () => 0 }),
  };
  const state = {};
  assert.equal(maybeOpenDoor({ player, state, world, request: { x: 110, y: 110, z: 0 }, select: true }), true);
  assert.equal(world.walked[0], '108,107', 'routes to the nearest stand tile of the door that helps');
  assert.equal(world.emitted.length, 0, 'does not click before arriving');
  assert.equal(openClips.size, 0, 'simulated clipping is restored');
  location = { getX: () => 108, getY: () => 107, getZ: () => 0 };
  assert.equal(maybeOpenDoor({ player, state, world, request: { x: 110, y: 110, z: 0 } }), true);
  assert.equal(world.emitted[0].objectId, 2, 'clicks Open through the normal interaction hook');
  assert.equal(state.doorAttempt, null);
  for (const object of objects) {
    const loc = object.getLocation();
    MapObjects.mapObjects.delete(MapObjects.getHash(loc.getX(), loc.getY(), 0));
  }
});

test('a degenerate segment on the bot does not hide the gate that traps it', () => {
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { maybeOpenDoor } = require('../plugins/bots/brain/DoorOpening.PlayerBots');
  const gate = {
    getId: () => 2,
    getLocation: () => ({ getX: () => 109, getY: () => 108, getZ: () => 0 }),
    getDefinition: () => ({ name: 'Gate', getInteractions: () => ['Open'] }),
  };
  MapObjects.mapObjects.set(MapObjects.getHash(109, 108, 0), [gate]);
  const openClips = new Set();
  const walked = [];
  const world = {
    core: {
      RegionManager: {
        getClipping: () => 0,
        removeObjectClipping: (object) => { openClips.add(object.getId()); },
        addObjectClipping: (object) => { openClips.delete(object.getId()); },
      },
      RsmodRouteFinding: class {
        findRoute({ locShape, moveNear, destX, destY, srcX, srcY }) {
          if (locShape === -2 && !moveNear) {
            // Exact route: to the bot's own tile, or through the opened gate.
            if (destX === srcX && destY === srcY) return { success: true };
            return { success: openClips.has(2) };
          }
          if (!moveNear) return { success: true, endX: 0, endY: 0, waypoints: [] };
          return { success: true, endX: 100, endY: 100 };
        }
      },
      PathFinder: { calculateWalkRoute: (_player, x, y) => { walked.push(`${x},${y}`); return 1; } },
    },
    emitObjectInteraction: () => true,
  };
  const player = { ...fakePlayer('bot', 100, 100), getMovementQueue: () => ({ size: () => 0 }) };
  const state = {};
  // The failed dispatch left the segment on the bot's own tile (plan exhausted in
  // the pen): without falling back to the real goal the gate is never tested.
  assert.equal(
    maybeOpenDoor({
      player, state, world, select: true,
      request: { x: 110, y: 110, z: 0, lastSegmentX: 100, lastSegmentY: 100 },
    }),
    true
  );
  assert.equal(state.doorAttempt?.object, gate, 'the trapping gate is found and approached');
  assert.ok(walked.length > 0, 'walks to the gate stand tile');
  MapObjects.mapObjects.delete(MapObjects.getHash(109, 108, 0));
});

test('a gate behind the bot is opened when it unblocks the route', () => {
  // A moveNear walk parks the bot on the fence tile nearest the target, past the
  // pen's gate (Lumbridge cow fields); a "toward the target" filter hid that gate.
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { maybeOpenDoor } = require('../plugins/bots/brain/DoorOpening.PlayerBots');
  const gate = {
    getId: () => 6,
    getLocation: () => ({ getX: () => 96, getY: () => 97, getZ: () => 0 }),
    getDefinition: () => ({ name: 'Gate', getInteractions: () => ['Open'] }),
  };
  MapObjects.mapObjects.set(MapObjects.getHash(96, 97, 0), [gate]);
  let open = false;
  const walked = [];
  const world = {
    core: {
      RegionManager: {
        getClipping: () => 0,
        removeObjectClipping: () => { open = true; },
        addObjectClipping: () => { open = false; },
      },
      RsmodRouteFinding: class {
        findRoute({ locShape, moveNear }) {
          if (locShape === -2 && !moveNear) return { success: open };
          if (!moveNear) return { success: true, endX: 0, endY: 0, waypoints: [] };
          return open ? { success: true, endX: 110, endY: 110 } : { success: true, endX: 100, endY: 100 };
        }
      },
      PathFinder: { calculateWalkRoute: (_player, x, y) => { walked.push(`${x},${y}`); return 1; } },
    },
    emitObjectInteraction: () => true,
  };
  const player = { ...fakePlayer('bot', 100, 100), getMovementQueue: () => ({ size: () => 0 }) };
  const state = {};
  assert.equal(maybeOpenDoor({ player, state, world, request: { x: 110, y: 110, z: 0 }, select: true }), true);
  assert.equal(state.doorAttempt?.object, gate);
  assert.equal(walked.length, 1, 'walks back to the gate');
  MapObjects.mapObjects.delete(MapObjects.getHash(96, 97, 0));
});

test('a gate is opened even when the walk already ends touching the target across the fence', () => {
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { maybeOpenDoor } = require('../plugins/bots/brain/DoorOpening.PlayerBots');
  const gate = {
    getId: () => 7,
    getLocation: () => ({ getX: () => 103, getY: () => 101, getZ: () => 0 }),
    getDefinition: () => ({ name: 'Gate', getInteractions: () => ['Open'] }),
  };
  MapObjects.mapObjects.set(MapObjects.getHash(103, 101, 0), [gate]);
  let open = false;
  const world = {
    core: {
      RegionManager: { getClipping: () => 0, removeObjectClipping: () => { open = true; }, addObjectClipping: () => { open = false; } },
      RsmodRouteFinding: class {
        findRoute({ locShape, moveNear }) {
          if (locShape === -2 && !moveNear) return { success: open };
          // moveNear parks the bot on the tile touching the cow: 1 tile, wrong side.
          return moveNear ? { success: true, endX: 100, endY: 101 } : { success: true, endX: 0, endY: 0, waypoints: [] };
        }
      },
      PathFinder: { calculateWalkRoute: () => 1 },
    },
    emitObjectInteraction: () => true,
  };
  const player = { ...fakePlayer('bot', 100, 101), getMovementQueue: () => ({ size: () => 0 }) };
  const state = {};
  assert.equal(maybeOpenDoor({ player, state, world, request: { x: 100, y: 102, z: 0 }, select: true }), true);
  assert.equal(state.doorAttempt?.object, gate, 'the fence gate is opened, not treated as already reached');
  MapObjects.mapObjects.delete(MapObjects.getHash(103, 101, 0));
});

test('a toll gate is passed with its Pay-toll option, the toll provisioned so bots need no money', () => {
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { maybeOpenDoor } = require('../plugins/bots/brain/DoorOpening.PlayerBots');
  const tollGate = {
    getId: () => 44598,
    getLocation: () => ({ getX: () => 101, getY: () => 100, getZ: () => 0 }),
    getDefinition: () => ({ name: 'Gate', getName: () => 'Gate', getInteractions: () => ['Open', null, null, 'Pay-toll(10gp)', null] }),
  };
  MapObjects.mapObjects.set(MapObjects.getHash(101, 100, 0), [tollGate]);
  let open = false;
  const clicks = [];
  const world = {
    core: {
      RegionManager: { getClipping: () => 0, removeObjectClipping: () => { open = true; }, addObjectClipping: () => { open = false; } },
      RsmodRouteFinding: class {
        findRoute({ locShape, moveNear }) {
          if (locShape === -2 && !moveNear) return { success: open };
          return moveNear ? { success: true, endX: 100, endY: 100 } : { success: true, endX: 0, endY: 0, waypoints: [] };
        }
      },
      PathFinder: { calculateWalkRoute: () => 1 },
    },
    emitObjectInteraction: (event) => { clicks.push(event.clickType); return true; },
  };
  let coins = 0;
  const player = {
    ...fakePlayer('bot', 100, 100), getMovementQueue: () => ({ size: () => 0 }),
    getInventory: () => ({ getAmount: (id) => (id === 995 ? coins : 0), adds: (id, n) => { if (id === 995) coins += n; } }),
  };
  assert.equal(maybeOpenDoor({ player, state: {}, world, request: { x: 110, y: 100, z: 0 }, select: true }), true,
    'a broke bot still treats the toll gate as a way through');
  assert.deepEqual(clicks, [4], 'adjacent: clicks Pay-toll(10gp), not Open (the guard dialogue)');
  assert.equal(coins, 10, 'the toll is provisioned just before paying');
  MapObjects.mapObjects.delete(MapObjects.getHash(101, 100, 0));
});

test('a door that does not improve the route is left closed', () => {
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { maybeOpenDoor } = require('../plugins/bots/brain/DoorOpening.PlayerBots');
  const useless = {
    getId: () => 5,
    getLocation: () => ({ getX: () => 104, getY: () => 102, getZ: () => 0 }),
    getDefinition: () => ({ name: 'Gate', getInteractions: () => ['Open'] }),
  };
  MapObjects.mapObjects.set(MapObjects.getHash(104, 102, 0), [useless]);
  const walked = [];
  const world = {
    core: {
      RegionManager: { getClipping: () => 0, removeObjectClipping() {}, addObjectClipping() {} },
      RsmodRouteFinding: class {
        findRoute({ locShape, moveNear }) {
          return locShape === -2 && !moveNear ? { success: false } : { success: true, endX: 100, endY: 100 };
        }
      },
      PathFinder: { calculateWalkRoute: () => { walked.push(1); return 1; } },
    },
    emitObjectInteraction: () => true,
  };
  const player = { ...fakePlayer('bot', 100, 100), getMovementQueue: () => ({ size: () => 0 }) };
  assert.equal(maybeOpenDoor({ player, state: {}, world, request: { x: 110, y: 110, z: 0 }, select: true }), false);
  assert.equal(walked.length, 0);
  MapObjects.mapObjects.delete(MapObjects.getHash(104, 102, 0));
});

test('a path-blocked movement request climbs the wall that unblocks the route', () => {
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { maybeUseShortcut } = require('../plugins/bots/brain/ShortcutCrossing.PlayerBots');
  const CRUMBLING_WALL_3 = 24222;
  const wall = {
    getId: () => CRUMBLING_WALL_3,
    getLocation: () => ({ getX: () => 2935, getY: () => 3355, getZ: () => 0 }),
  };
  MapObjects.mapObjects.set(MapObjects.getHash(2935, 3355, 0), [wall]);
  let passable = false;
  const world = {
    core: {
      RegionManager: {
        removeObjectClipping: () => { passable = true; },
        addObjectClipping: () => { passable = false; },
      },
      RsmodRouteFinding: class {
        findRoute({ locShape, moveNear }) {
          if (locShape === -2 && !moveNear) return { success: passable };
          if (!moveNear) return { success: true, endX: 0, endY: 0, waypoints: [] };
          return passable
            ? { success: true, endX: 2920, endY: 3355 }
            : { success: true, endX: 2936, endY: 3355 };
        }
      },
      PathFinder: { calculateWalkRoute: () => 1 },
    },
    emitObjectInteraction: (event) => { world.emitted.push(event); return true; },
    emitted: [],
  };
  const player = { ...fakePlayer('bot', 2936, 3355), getMovementQueue: () => ({ size: () => 0 }) };
  const state = {};
  assert.equal(maybeUseShortcut({ player, state, world, request: { x: 2920, y: 3355, z: 0 }, select: true }), true);
  assert.equal(world.emitted[0]?.objectId, CRUMBLING_WALL_3, 'clicks the wall once at its near end');
  assert.equal(world.emitted[0]?.clickType, 1, 'first click (Climb-over)');
  assert.equal(state.shortcutAttempt, null);
  assert.equal(passable, false, 'simulated clipping is restored');
  assert.equal(
    maybeUseShortcut({ player, state, world, request: { x: 2920, y: 3355, z: 0 }, select: true }),
    false,
    'not retried while the attempt cooldown runs'
  );
  MapObjects.mapObjects.delete(MapObjects.getHash(2935, 3355, 0));
});

test('trainers do not attack a target their combat route cannot reach', () => {
  const s = trainingScene();
  s.move(3230, 3290);
  // A second chicken moves the cluster centre off the fenced one's tile.
  s.world.core.World.getNpcs = () => [s.npc, fakeNpc('Chicken', 3226, 3310)];
  // Fenced off: the route ends on a tile touching the chicken, but strict reach fails.
  s.world.core.RsmodRouteFinding = class {
    findRoute({ destX, destY, moveNear }) { return { success: moveNear === true, endX: destX, endY: destY - 1 }; }
  };
  const a = createTrainCombatAction(trainingSpec, s.world);
  a.update(s.ctx);
  assert.equal(s.attacks.length, 0, 'blocked target is not pursued');
  const request = peekMovementRequest(s.player);
  assert.equal(request.reason, 'brain_combat_training');
  assert.deepEqual([request.x, request.y], [3230, 3298], 'walks at the fenced NPC so the gate gets opened');
  a.stop(s.ctx);
});

test('stopping training (switching to skilling) takes back the food and runes it provisioned', () => {
  const s = trainingScene();
  s.ctx.state.combatStyle = 'magic';
  s.inventory.set(ItemIdentifiers.COPPER_ORE, 4); // the bot's own items stay
  const a = createTrainCombatAction(chickenSpec, s.world);
  a.update(s.ctx);
  assert.equal(s.inventory.get(ItemIdentifiers.TROUT), 16, 'provisioned for the fight');
  a.stop(s.ctx);
  assert.equal(s.inventory.get(ItemIdentifiers.TROUT), 0, 'food taken back');
  assert.equal(s.inventory.get(ItemIdentifiers.COPPER_ORE), 4, 'its own items are kept');
});

test('ranged trainers equip a tier bow and a stack of arrows', () => {
  const s = trainingScene();
  s.ctx.state.combatStyle = 'ranged';
  const a = createTrainCombatAction(chickenSpec, s.world);
  a.update(s.ctx);
  const tier = trainingSpec.rangedTiers.find((entry) => entry.minLevel === 1);
  assert.ok(tier.weapons.map((key) => ItemIdentifiers[key])
    .includes(s.items[Equipment.WEAPON_SLOT].getId()), 'bow comes from the ranged tier');
  const ammo = s.items[Equipment.AMMUNITION_SLOT];
  assert.ok(ammo && tier.ammo.map((key) => ItemIdentifiers[key]).includes(ammo.getId()), 'arrows from the tier pool');
  assert.ok(ammo.getAmount() >= 1000, 'arrows are stocked');
  assert.deepEqual(s.attacks, [s.npc], 'ranged bots use the normal attack handoff');
  a.stop(s.ctx);
});

test('magic trainers equip a staff, set autocast and carry runes', () => {
  const s = trainingScene();
  const cast = [];
  s.world.core.Autocasting = { setAutocast: (_player, spell) => cast.push(spell) };
  s.world.core.CombatSpells = new Proxy({}, {
    get: () => ({
      levelRequired: () => 1,
      itemsRequired: () => [{ getId: () => ItemIdentifiers.AIR_RUNE }],
    }),
  });
  s.ctx.state.combatStyle = 'magic';
  const a = createTrainCombatAction(chickenSpec, s.world);
  a.update(s.ctx);
  const tier = trainingSpec.magicTiers.find((entry) => entry.minLevel === 1);
  assert.ok(tier.weapons.map((key) => ItemIdentifiers[key])
    .includes(s.items[Equipment.WEAPON_SLOT].getId()), 'staff comes from the magic tier');
  assert.equal(cast.length, 1, 'autocast set for the picked spell');
  assert.ok(s.inventory.get(ItemIdentifiers.AIR_RUNE) >= 3000, 'runes stocked for the spell');
  assert.deepEqual(s.attacks, [s.npc], 'magic bots attack through the normal engine');
  a.stop(s.ctx);
});

test('bot spawns are paced a few per game tick', (t) => {
  const { runPaced, SPAWNS_PER_BATCH, SPAWN_BATCH_DELAY_MS } = require('../plugins/bots/runtime/SpawnPacing.PlayerBots');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let ran = 0;
  let done = false;
  runPaced(Array.from({ length: SPAWNS_PER_BATCH * 2 + 3 }, () => () => ran++), () => { done = true; });
  assert.equal(ran, SPAWNS_PER_BATCH, 'first batch runs at once');
  t.mock.timers.tick(SPAWN_BATCH_DELAY_MS);
  assert.equal(ran, SPAWNS_PER_BATCH * 2);
  assert.equal(done, false);
  t.mock.timers.tick(SPAWN_BATCH_DELAY_MS);
  assert.equal(ran, SPAWNS_PER_BATCH * 2 + 3);
  assert.equal(done, true);
});

test('a failed step falls back down its orElse chain: bank, else sell, else drop', () => {
  const { createOrElseAction } = require('../plugins/bots/brain/actions/OrElse.PlayerBots');
  const ran = [];
  const step = (id, result) => ({ id, update: () => { ran.push(id); return result; }, stop() {} });
  const player = fakePlayer();
  const ctx = { player };
  const chain = createOrElseAction(step('bank', 'failed'), createOrElseAction(step('sell', 'failed'), step('drop', 'success')));
  assert.equal(chain.update(ctx), 'success');
  assert.deepEqual(ran, ['bank', 'sell', 'drop']);
  ran.length = 0;
  assert.equal(createOrElseAction(step('bank', 'success'), step('sell', 'success')).update(ctx), 'success');
  assert.deepEqual(ran, ['bank'], 'a working bank never sells');

  const raw = JSON.parse(fs.readFileSync('data/definitions/bot-activities.json', 'utf8'));
  for (const name of ['chop_trees', 'mine_rocks', 'catch_fish']) {
    const options = raw.templates[name].actions.find((action) => action.type === 'choose').options;
    for (const option of options) {
      assert.notEqual(option.actions[0].type, 'bank', `${name}: raw resources are never banked`);
      for (const action of option.actions.filter((entry) => entry.type === 'bank' || entry.type === 'sellItems')) {
        assert.ok(action.orElse, `${name}: ${action.type} has a fallback`);
      }
    }
  }
});

test('a bot stows a KO weapon it has held for 15-20s without finishing the fight', (t) => {
  const { trackSpecWeaponHold } = require('../plugins/bots/scripts/pvp/PvpSpecialAttackPolicy.PlayerBots');
  const { SUPPORTED_SPEC_WEAPONS } = require('../plugins/bots/scripts/pvp/PvpCombatRuntimeCache.PlayerBots');
  const { Equipment } = require('../dist/game/model/container/impl/Equipment');

  const specWeaponId = SUPPORTED_SPEC_WEAPONS[0];
  const primaryWeaponId = SUPPORTED_SPEC_WEAPONS[SUPPORTED_SPEC_WEAPONS.length - 1];
  assert.notEqual(specWeaponId, primaryWeaponId, 'need distinct spec and primary weapons');
  let wielded = specWeaponId;
  useFakeServer(t, { equipment: () => Object.assign([], { [Equipment.WEAPON_SLOT]: { id: wielded, amount: 1 } }) });
  const player = {};
  const pvp = { generatedPrimaryWeaponId: primaryWeaponId };

  assert.equal(trackSpecWeaponHold(pvp, player, 1000), false, 'hold starts');
  assert.ok(pvp.specWeaponStowAt >= 16000 && pvp.specWeaponStowAt <= 21000, 'stow deadline is 15-20s out');
  assert.equal(trackSpecWeaponHold(pvp, player, pvp.specWeaponStowAt - 1), false, 'still holding before the deadline');
  assert.equal(trackSpecWeaponHold(pvp, player, pvp.specWeaponStowAt), true, 'stows once the hold expires');

  wielded = primaryWeaponId;
  assert.equal(trackSpecWeaponHold(pvp, player, pvp.specWeaponStowAt + 1), false, 'back on primary');
  assert.equal(pvp.heldSpecWeaponId, 0, 'hold state cleared');
});

test('random bot chatter excludes event-only prayer reactions', () => {
  const { selectChatterLine, CHATTER_LINES, PRAYER_LINES } = require('../plugins/bots/scripts/pvp/PvpChatter.PlayerBots');
  for (let i = 0; i < 400; i++) {
    const line = selectChatterLine();
    assert.ok(CHATTER_LINES.includes(line));
    assert.ok(!PRAYER_LINES.includes(line));
  }
});

test('a stale bot index rebuilds without loading live maps and preserves bridge planes', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { createTraversalAssist } = require('../plugins/bots/lib/TraversalAssist.PlayerBots');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-index-test-'));
  const cachePath = path.join(directory, 'object-index.json');
  const settings = new Uint8Array(4 * 64 * 64);
  settings[(1 << 12) | (10 << 6) | 11] = 2;
  const chunks = [[
    { id: 2, localX: 3, localY: 4, plane: 0 },
    { id: 2, localX: 10, localY: 11, plane: 1 },
    { id: 2, localX: 10, localY: 11, plane: 0 }, // Ground beneath a bridge is not spawned.
    { id: 2, localX: 10, localY: 11, plane: 2 },
    { id: 99, localX: 1, localY: 1, plane: 0 },
  ]];
  let reads = 0;
  const region = { isLoaded: () => false };
  const regions = new Map([[0, region], [1, region]]);
  const manager = {
    regions, getRegionid: id => regions.get(id), regionIdForTile: (x, y) => ((x >> 6) << 8) | (y >> 6),
    loadMapFiles: () => assert.fail('indexing must not load live objects or collision'),
  };
  const api = {
    getRegionManager: () => manager,
    core: { readTemplateRegion: id => { reads++; return id === 0 ? { settings, chunks } : null; } },
  };
  try {
    fs.writeFileSync(cachePath, JSON.stringify({ v: 2, cache: fs.readFileSync('target.txt', 'utf8').trim(), ids: '1', r: {} }));
    const index = createTraversalAssist(api, { objectIds: [2], cachePath });
    assert.equal(index.initializePersistentIndex(), true);
    assert.equal(reads, 2);
    const saved = JSON.parse(fs.readFileSync(cachePath));
    assert.deepEqual(saved.r, { 0: { 2: [[3, 4, 0], [10, 11, 0], [10, 11, 1]] } });
    assert.deepEqual(index.findNearestIndexedLocation(fakePlayer('bot', 10, 10), [2]), { x: 10, y: 11, z: 0 });
    const cached = createTraversalAssist(api, { objectIds: [2], cachePath });
    assert.equal(cached.initializePersistentIndex(), true);
    assert.equal(reads, 2, 'a valid index needs no rescan');
    assert.ok([...regions.values()].every(region => !region.isLoaded()));
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('the packaged bot object index matches the current cache and tracked resource IDs', () => {
  // Earlier brain tests resolve catalogs without a cache; use a fresh process for the real cache.
  require('node:child_process').execFileSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    require('./dist/Server').Server.installProductionPathResolver();
    (async () => {
      await require('./dist/game/cache/CachePipeline').CachePipeline.initialize();
      const { ObjectIds } = require('./dist/util/IdEnums');
      const { listCatalogObjectIds } = require('./plugins/bots/brain/ObjectCatalog.PlayerBots');
      const { BANK_BOOTH_IDS } = require('./plugins/bots/lib/BankBooths.PlayerBots');
      const ids = [...new Set([ObjectIds.WILDERNESS_DITCH, ...listCatalogObjectIds(), ...BANK_BOOTH_IDS])].sort((a, b) => a - b).join(',');
      const index = require('./plugins/bots/data/object-index.json');
      assert.equal(index.cache, fs.readFileSync('target.txt', 'utf8').trim());
      assert.equal(index.ids, ids, 'regenerate the bot object index when resource IDs change');
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `], { cwd: require('node:path').resolve(__dirname, '..'), stdio: 'pipe' });
});


test('the shared PvP world population has more one-defence pures without protection prayers', t => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const { createRequire } = require('node:module');
  const path = require('node:path');
  const filename = path.resolve(__dirname, '../plugins/bots/PlayerBots.plugin.js');
  const context = { require: createRequire(filename), module: { exports: {} }, process, console,
    __dirname: path.dirname(filename) };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8') + '\nmodule.exports.config = BOT_CONFIG;', context, { filename });
  const { buildRoamingPvpMetadata } = require('../plugins/bots/scripts/pvp/PvpAssignment.PlayerBots');
  let seed = 1385;
  t.mock.method(Math, 'random', () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32));
  let noProtectionPures = 0;
  const types = new Set();
  for (let index = 0; index < 1000; index++) {
    const metadata = buildRoamingPvpMetadata({ config: context.module.exports.config });
    const generated = loadoutTesting.buildGeneratedKit(null, { pvp: metadata });
    assert.ok(generated);
    const stats = generated.kit.stats;
    if (stats[1] === 1 && stats[5] < 37) noProtectionPures++;
    types.add(generated.archetypeId);
  }
  t.diagnostic(`${noProtectionPures}/1000 one-defence pures without protection prayers`);
  assert.ok(noProtectionPures >= 250 && noProtectionPures <= 400, `${noProtectionPures}/1000 no-protection pures`);
  assert.ok(types.size > 25, 'the rest of the catalogue remains represented');
});

test('a roam target that cannot be reached is abandoned instead of walked at forever', () => {
  const { createWanderAction } = require('../plugins/bots/brain/actions/Wander.PlayerBots');
  const player = fakePlayer('roamer', 3100, 3600);
  const state = {
    mode: 'roaming',
    home: { x: 3100, y: 3600, z: 0 },
    roaming: { target: { x: 3200, y: 3700, z: 0 }, targetPickedAt: 1000, nextWalkAt: 0, endpointPauseUntil: 0 },
  };
  const wander = createWanderAction({ walkRadius: 4 }, {
    regionManager: { blocked: () => false, isWater: () => false },
    ditch: null,
  });
  assert.equal(wander.update({ player, state, nowMs: 1000 + 29999 }), 'running');
  assert.deepEqual(state.roaming.target, { x: 3200, y: 3700, z: 0 }, 'still trying before the timeout');
  assert.equal(wander.update({ player, state, nowMs: 1000 + 30001 }), 'running');
  assert.notDeepEqual(state.roaming.target, { x: 3200, y: 3700, z: 0 }, 'a new target is picked');
  assert.equal(state.roaming.targetPickedAt, 31001);
});

test('a wilderness bot pacing one 8x8 square is flagged as stuck, a fight or its hotspot is not', () => {
  const { __testing: behaviorTesting } = require('../plugins/bots/behaviours/task/BehaviorTask.PlayerBots');
  const { trackStuckArea, STUCK_AREA_MS } = behaviorTesting;
  let x = 3100;
  let y = 3600;
  const player = {
    ...fakePlayer('pacer', x, y),
    getLocation: () => ({ getX: () => x, getY: () => y, getZ: () => 0 }),
    getCombat: () => ({ getTarget: () => null, getAttacker: () => null }),
    getCombatFollowing: () => null,
  };
  const state = {
    autonomy: { allowedAutonomousModes: ['pvp'] },
    pvp: { hotspotId: null },
    roaming: { roamBounds: { minX: 3072, maxX: 3135, minY: 3584, maxY: 3647, z: 0 } },
  };
  const entry = { player, state };
  assert.equal(trackStuckArea(entry, 1000), null);
  assert.equal(trackStuckArea(entry, 1000 + STUCK_AREA_MS - 1), null);
  const stuck = trackStuckArea(entry, 1000 + STUCK_AREA_MS + 1);
  assert.ok(stuck && stuck.elapsedMs >= STUCK_AREA_MS, 'the same square for five minutes is stuck');

  x = 3108;
  assert.equal(trackStuckArea(entry, 1000 + STUCK_AREA_MS + 2), null, 'leaving the square resets the clock');

  x = 3090;
  y = 3531;
  state.pvp.hotspotId = 'edge_mid';
  assert.equal(trackStuckArea({ player, state }, 2000), null);
  assert.equal(trackStuckArea({ player, state }, 2000 + STUCK_AREA_MS + 1), null,
    'lingering inside its own hotspot is not an unreachable roam target');

  const fighting = {
    ...player,
    getCombat: () => ({ getTarget: () => ({ getId: () => 1 }), getAttacker: () => null }),
  };
  state.pvp.hotspotId = null;
  assert.equal(trackStuckArea({ player: fighting, state }, 3000), null);
  assert.equal(trackStuckArea({ player: fighting, state }, 3000 + STUCK_AREA_MS + 1), null,
    'a live fight is real progress');
});

test('a PvP bot wearing armour but no weapon needs a loadout restore', (t) => {
  const { Equipment } = require('../dist/game/model/container/impl/Equipment');
  const { needsLoadoutRestore } = require('../plugins/bots/scripts/pvp/PvpLoadoutPolicy.PlayerBots');
  const empty = Array.from({ length: 14 }, () => null);
  const armourOnly = empty.slice();
  armourOnly[Equipment.BODY_SLOT] = { id: 1129, amount: 1 };
  const armed = armourOnly.slice();
  armed[Equipment.WEAPON_SLOT] = { id: 4151, amount: 1 };
  useFakeServer(t, { equipment: (handle) => handle.items });
  const bot = (items) => ({ items });
  assert.equal(needsLoadoutRestore(bot(empty)), true, 'nothing worn');
  assert.equal(needsLoadoutRestore(bot(armourOnly)), true, 'armour but no weapon');
  assert.equal(needsLoadoutRestore(bot(armed)), false, 'a complete kit is left alone');
});

test('a PvP bot that lost its brain is recovered and moved onto a walkable Wilderness tile', (t) => {
  const { Wilderness } = require('../dist/game/content/wilderness/Wilderness');
  t.mock.method(Wilderness, 'isInLocation', () => true);
  const { BotBehaviorTask } = require('../plugins/bots/behaviours/task/BehaviorTask.PlayerBots');
  let movedTo = null;
  const player = {
    ...fakePlayer('lost', 3100, 3600),
    isDyingReturn: () => false,
    getHitpoints: () => 99,
    getCombat: () => ({ getTarget: () => null, getAttacker: () => null, reset() {}, setUnderAttack() {} }),
    getCombatFollowing: () => null,
    setFollowing() {},
    setCombatFollowing() {},
    setMobileInteraction() {},
    setPositionToFace() {},
    getMovementQueue: () => ({ size: () => 0, reset() {}, walkToReset() {} }),
    moveTo: (location) => { movedTo = location; },
    getEquipment: () => ({ getItems: () => [] }),
  };
  const state = {
    mode: 'pvp',
    home: { x: 3100, y: 3600, z: 0 },
    pvp: { phase: 'seeking', hotspotId: null },
    roaming: {
      target: null,
      nextWalkAt: 0,
      roamBounds: { minX: 3072, maxX: 3135, minY: 3584, maxY: 3647, z: 0 },
    },
    autonomy: { allowedAutonomousModes: ['pvp'] },
  };
  const entry = { player, state, brain: null };
  const logs = [];
  const task = new BotBehaviorTask([entry], 1, {
    idleEntryStride: 1,
    api: {
      getWorld: () => ({}),
      getRegionManager: () => ({ blocked: () => false, isWater: () => false }),
      getCombatFactory: () => ({}),
      getAreaManager: () => ({}),
      getServerPerf: () => ({ measurePhase: (_, fn) => fn() }),
      log: (message, extra) => logs.push([message, extra]),
    },
  });
  task.processEntry(entry, 0, 1000);
  assert.equal(movedTo, null, 'a missing brain gets a grace period first');
  task.processEntry(entry, 0, 16001);
  assert.ok(movedTo, 'the bot is moved back onto the map');
  assert.ok(logs.some(([message]) => message === 'bot_stuck_recovered'), 'the recovery is logged');
  assert.equal(state.pvp.phase, 'seeking', 'its PvP frame starts over');
});


test('a minigame PvP bot without wilderness roam bounds is left to its own controller', () => {
  const { __testing: behaviorTesting, BotBehaviorTask } = require('../plugins/bots/behaviours/task/BehaviorTask.PlayerBots');
  const { isManagedWildernessBot, trackStuckArea, STUCK_AREA_MS } = behaviorTesting;
  const waiting = {
    autonomy: { allowedAutonomousModes: ['pvp'] },
    pvp: { hotspotId: null },
    roaming: { target: null, nextWalkAt: 0 },
  };
  assert.equal(isManagedWildernessBot(waiting), false, 'LMS/BH bots carry no assigned roam bounds');
  let movedTo = null;
  const player = {
    ...fakePlayer('LmsBot1', 3100, 3600),
    isDyingReturn: () => false,
    getHitpoints: () => 99,
    getCombat: () => ({ getTarget: () => null, getAttacker: () => null, reset() {}, setUnderAttack() {} }),
    getCombatFollowing: () => null,
    setFollowing() {},
    setCombatFollowing() {},
    setMobileInteraction() {},
    setPositionToFace() {},
    getMovementQueue: () => ({ size: () => 0, reset() {}, walkToReset() {} }),
    moveTo: (location) => { movedTo = location; },
    getEquipment: () => ({ getItems: () => [] }),
  };
  const entry = { player, state: waiting, brain: null };
  assert.equal(trackStuckArea(entry, 1000), null);
  assert.equal(trackStuckArea(entry, 1000 + STUCK_AREA_MS + 1), null,
    'the waiting area is not a stuck wilderness square');

  const logs = [];
  const task = new BotBehaviorTask([entry], 1, {
    idleEntryStride: 1,
    api: {
      getWorld: () => ({}),
      getRegionManager: () => ({ blocked: () => false, isWater: () => false }),
      getCombatFactory: () => ({}),
      getAreaManager: () => ({}),
      getServerPerf: () => ({ measurePhase: (_, fn) => fn() }),
      log: (message, extra) => logs.push([message, extra]),
    },
  });
  task.processEntry(entry, 0, 1000);
  task.processEntry(entry, 0, 16001);
  assert.equal(movedTo, null, 'its waiting-area position is left alone');
  assert.equal(waiting.pvp.loadoutPending, undefined, 'its stashed kit is not regenerated');
  assert.equal(logs.some(([message]) => message === 'bot_stuck_recovered' || message === 'bot_pvp_loadout_restored'), false);
});

// Minigames intentionally use PvP entries without a roaming assignment, brain or kit.
test('recovery watchdogs leave independently managed PvP waiters untouched', () => {
  const { BotBehaviorTask } = require('../plugins/bots/behaviours/task/BehaviorTask.PlayerBots');
  let gearChecks = 0, moves = 0;
  const player = {
    ...fakePlayer('waiting', 3141, 3641),
    getHitpoints: () => 99, isDyingReturn: () => false,
    getCombat: () => ({ getTarget: () => null, getAttacker: () => null }),
    getEquipment: () => { gearChecks++; return { getItems: () => [] }; },
    moveTo: () => { moves++; },
  };
  const state = { mode: 'pvp', pvp: {}, roaming: {}, autonomy: { allowedAutonomousModes: ['pvp'] } };
  const entry = { player, state, brain: null };
  const task = new BotBehaviorTask([entry], 1, { api: {
    getWorld: () => ({}),
    getRegionManager: () => ({ blocked: () => false, isWater: () => false }),
    getCombatFactory: () => ({}), getAreaManager: () => ({}),
    getServerPerf: () => ({ measurePhase: (_, fn) => fn() }),
  } });
  task.processEntry(entry, 0, 1000);
  task.processEntry(entry, 0, 17000);
  assert.equal(gearChecks, 0, 'an intentional empty kit must not be inspected or replaced');
  assert.equal(moves, 0);
  assert.equal(entry.brain, null);
});

// Real movement/combat behind these checks: fake combat links would miss both regressions.
function nativeFollowCombatPlayer(t, name, location) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { Skill } = require('../dist/game/model/Skill');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const player = new Player(new BotPlayerSession(), location);
  const sender = new Proxy({}, { get: () => () => sender });
  player.setUsername(name);
  player.setPlayerBot(true);
  player.getPacketSender = () => sender;
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  for (const skill of Skill.values()) {
    player.getSkillManager().setMaxLevel(skill, 99);
    player.getSkillManager().setCurrentLevel(skill, 99);
  }
  t.after(() => player.setRegistered(false));
  return player;
}

test('wait begins a fresh interval after an interrupted action resumes', (t) => {
  const { createWaitAction } = require('../plugins/bots/brain/actions/Wait.PlayerBots');
  const player = nativeFollowCombatPlayer(t, 'wait-resume', new Location(3200, 3200));
  const wait = createWaitAction({ seconds: 5 });
  assert.equal(wait.update({ player, nowMs: 1000 }), 'running');
  wait.stop({ player, nowMs: 2000 });
  assert.equal(wait.update({ player, nowMs: 5000 }), 'running', 'time spent in recovery does not count toward the wait');
  assert.equal(wait.update({ player, nowMs: 9999 }), 'running');
  assert.equal(wait.update({ player, nowMs: 10000 }), 'success');
});

test('a teleblocked recruit walks a segmented route after a distant owner teleport', (t) => {
  const { createFollowOwnerAction } = require('../plugins/bots/brain/actions/FollowOwner.PlayerBots');
  const { ATTR_RECRUIT_OWNER_USERNAME } = require('../plugins/bots/runtime/RecruitConstants.PlayerBots');
  const { FriendsChatManager } = require('../plugins/interface/FriendsChatManager');
  const bot = nativeFollowCombatPlayer(t, 'blocked-recruit', new Location(3100, 3550));
  const owner = nativeFollowCombatPlayer(t, 'recruit-owner', new Location(3100, 3850));
  bot.setAttribute(ATTR_RECRUIT_OWNER_USERNAME, owner.getUsername());
  bot.getCombat().getTeleblockTimer().start(300);
  t.mock.method(FriendsChatManager, 'getOwnedChannel', () => ({}));
  const state = { pvp: {}, home: { x: 3100, y: 3550, z: 0 } };
  const world = { getPlayerByName: () => owner, areaManager: { inMulti: () => false } };
  const activity = { id: 'follow_owner', actions: [createFollowOwnerAction({}, world)] };
  const brain = new BotBrain({ player: bot, state, world, registry: fakeRegistry(), activity, nowMs: 1000 });
  t.after(() => brain.reset());
  for (let tick = 0; tick < 8; tick++) {
    brain.tick(1000 + tick * 600);
    bot.getMovementQueue().beginCycle();
    bot.getMovementQueue().process();
  }
  assert.equal(brain.lastError, null);
  assert.ok(bot.getLocation().getY() > 3550, 'the dispatched walk survives the action update');
  assert.ok(bot.getLocation().getY() < 3570, 'the recruit walks rather than snapping to the owner');
  assert.equal(bot.getCombat().getTeleblockTimer().finished(), false);
});

test('regional culling waits for an incoming ranged hit before the first attacker link', (t) => {
  const { createBotRegistry } = require('../plugins/bots/runtime/Registry.PlayerBots');
  const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
  const { RangedCombatMethod } = require('../dist/game/content/combat/method/impl/RangedCombatMethod');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let regionsUpdated;
  let snapshot = { regions: [{ key: '0:50:57', regionX: 50, regionY: 57, z: 0 }] };
  const registry = createBotRegistry({
    botApi: { getRegionManager: () => ({ blocked: () => false, isWater: () => false }), log() {}, core: {
      DisplayNames: { refusal: () => null },
      World: { getPlayers: () => [], getAddPlayerQueue: () => [] },
    } },
    botCount: 0, wildernessRoamerBotCount: 1, wildernessActiveRegionBotsPerRegion: 1,
    spawn: new Location(3222, 3218), behaviorMode: { PVP: 'pvp' },
    worldGetPlayerByName: () => null,
    createBotPlayer: (name, location) => nativeFollowCombatPlayer(t, name, location),
    createInitialState: () => ({ pvp: {} }), applyInitialPvpLoadout: () => true,
    emitPlayerLogin() {}, ensureBehaviorTaskStarted() {}, randomInRange: (min) => min,
    onActiveRegionsUpdated: (handler) => { regionsUpdated = handler; },
    getActiveRegionSnapshot: () => snapshot,
  });
  registry.scheduleInitialSpawn();
  regionsUpdated(snapshot);
  const bot = registry.entries[0].player;
  bot.setNeedsPlacement(false);
  const attacker = nativeFollowCombatPlayer(t, 'ranged-attacker',
    new Location(bot.getLocation().getX(), bot.getLocation().getY() + 5));
  let logouts = 0;
  t.mock.method(bot, 'requestLogout', () => { logouts++; });
  for (const hit of new RangedCombatMethod().hits(attacker, bot)) CombatFactory.addPendingHit(hit);
  t.after(() => bot.getCombat().getHitQueue().clear());
  assert.equal(bot.getCombat().getTarget(), null);
  assert.equal(bot.getCombat().getAttacker(), null);
  assert.equal(bot.getCombat().getHitQueue().hasPendingWork(), true);
  snapshot = { regions: [] };
  regionsUpdated(snapshot);
  t.mock.timers.tick(30000);
  assert.equal(logouts, 0, 'a shot in flight prevents culling before attacker is set');
  assert.equal(bot.getForcedLogoutTimer().isRunning(), false);
  bot.getCombat().getHitQueue().clear();
  regionsUpdated(snapshot);
  t.mock.timers.tick(30000);
  assert.equal(logouts, 1, 'culling resumes after the incoming hit is gone');
});

test('regional roamers in the Revenant Caves spawn only where the player can walk to them (#2834)', (t) => {
  let seed = 2834;
  t.mock.method(Math, 'random', () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32));
  const { createBotRegistry } = require('../plugins/bots/runtime/Registry.PlayerBots');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { RsmodRouteFinding } = require('../dist/game/model/movement/path/RsmodRouteFinding');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  RegionManager.init();
  RegionManager.loadMapFiles(3226, 10140);
  const route = new RsmodRouteFinding((x, y, z, area) => RegionManager.getClipping(x, y, z, area));
  const walkable = (x, y) => {
    const path = route.findRoute({ level: 0, srcX: x, srcY: y, srcSize: 1, destX: 3226, destY: 10140, privateArea: null, moveNear: false });
    return path.success && !path.alternative;
  };
  assert.equal(RegionManager.blocked(new Location(3249, 10120), null), false, 'the cave void is not flagged');
  assert.equal(walkable(3249, 10120), false, 'so it is only unreachable');
  const human = nativeFollowCombatPlayer(t, 'rev-cave-human', new Location(3226, 10140));
  human.setPlayerBot(false);
  let regionsUpdated;
  const snapshot = { regions: [{ key: '0:50:158', regionX: 50, regionY: 158, z: 0 }] };
  const registry = createBotRegistry({
    botApi: { getRegionManager: () => RegionManager, log() {}, core: {
      DisplayNames: { refusal: () => null }, RsmodRouteFinding,
      World: { getPlayers: () => [human], getAddPlayerQueue: () => [] },
    } },
    botCount: 0, wildernessRoamerBotCount: 16, wildernessActiveRegionBotsPerRegion: 16,
    spawn: new Location(3222, 3218), behaviorMode: { PVP: 'pvp' },
    worldGetPlayerByName: () => null,
    createBotPlayer: (name, location) => nativeFollowCombatPlayer(t, name, location),
    createInitialState: () => ({ pvp: {} }), applyInitialPvpLoadout: () => true,
    emitPlayerLogin() {}, ensureBehaviorTaskStarted() {},
    randomInRange: (min, max) => min + Math.floor(Math.random() * (max - min + 1)),
    onActiveRegionsUpdated: (handler) => { regionsUpdated = handler; },
    getActiveRegionSnapshot: () => snapshot,
  });
  registry.scheduleInitialSpawn();
  regionsUpdated(snapshot);
  t.mock.timers.tick(60000);
  const caveRoamers = registry.entries.filter(({ state }) => state.roaming.roamBounds?.minY >= 6400);
  assert.ok(caveRoamers.length > 0, 'regional roamers still spawn in the caves');
  assert.ok(registry.entries.some(({ player }) => player.getLocation().getY() < 6400), 'persistent surface hotspots remain populated');
  for (const { player } of caveRoamers) {
    const at = player.getLocation();
    assert.ok(walkable(at.getX(), at.getY()), `${player.getUsername()} at ${at.getX()},${at.getY()} is reachable`);
  }
});

test('every PvP archetype equips real, wearable, un-noted gear', () => {
  // A noted item and an item with no wear position are both slot -1, so both would silently drop
  // out of the equipment filter and leave the bot half-dressed instead of failing loudly.
  const coreLocal = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  const definitions = JSON.parse(fs.readFileSync('plugins/bots/scripts/pvp/data/pvp-bot-loadouts.json', 'utf8'));
  const I = coreLocal.ItemIdentifiers;
  const SLOTS = { 0: 'head', 1: 'cape', 2: 'amulet', 3: 'weapon', 4: 'body', 5: 'shield',
    7: 'legs', 9: 'hands', 10: 'feet', 12: 'ring', 13: 'ammo' };
  const expand = (name, out = []) => {
    if (typeof name !== 'string') return out;
    if (name.startsWith('@')) {
      for (const inner of definitions.pools[name.slice(1)] ?? []) expand(inner, out);
    } else {
      out.push(name);
    }
    return out;
  };
  const problems = [];
  for (const archetype of definitions.archetypes) {
    for (const [slot, spec] of Object.entries(archetype.equipment ?? {})) {
      for (const name of [].concat(spec).flatMap((entry) => expand(entry))) {
        const id = I[name];
        if (typeof id !== 'number') continue;
        const definition = coreLocal.ItemDefinition.forId(id);
        if (!definition?.getName?.()) {
          problems.push(`${archetype.id}: ${slot}=${name} has no definition`);
          continue;
        }
        if (definition.isNoted?.()) problems.push(`${archetype.id}: ${slot}=${name} is the noted ${id}`);
        const wears = definition.getEquipmentType().getSlot();
        if (wears >= 0 && SLOTS[wears] !== slot) {
          problems.push(`${archetype.id}: ${slot}=${name} actually wears ${SLOTS[wears]}`);
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});


function nativePvpSwitchKit(t, weaponId, spell, staffId) {
  const { Item } = require('../dist/game/model/Item');
  const { ItemIdentifiers: ids } = require('../dist/util/ItemIdentifiers');
  const { Equipment } = require('../dist/game/model/container/impl/Equipment');
  const { WeaponInterfaceManager } = require('../dist/game/content/combat/WeaponInterfaceManager');
  const kit = ++nativePvpSwitchKit.count;
  const player = nativeFollowCombatPlayer(t, `switch-kit${kit}`, new Location(3100, 3550));
  const target = nativeFollowCombatPlayer(t, `switch-target${kit}`, new Location(3101, 3550));
  // In the World, as the bots' clicks name a player by index.
  const { World } = require('../dist/game/World');
  for (const p of [player, target]) {
    const quiet = p.getPacketSender;
    delete p.getPacketSender; // log in with the real sender, then stay quiet
    p.setRegistered(false);
    assert.equal(World.getPlayers().add(p), true);
    p.getPacketSender = quiet;
    p.setNeedsPlacement(false);
    t.after(() => { if (World.getPlayers().get(p.getIndex()) === p) World.getPlayers().remove(p); });
  }
  player.getEquipment().set(Equipment.WEAPON_SLOT, new Item(weaponId));
  player.getInventory().setItem(0, new Item(staffId));
  for (const [i, id] of [ids.AIR_RUNE, ids.FIRE_RUNE, ids.DEATH_RUNE].entries()) {
    player.getInventory().setItem(i + 1, new Item(id, 100));
  }
  player.setAttribute('pvp:current-preset', { getAutocastSpellId: () => spell.spellId() });
  WeaponInterfaceManager.assign(player);
  target.getEquipment().set(Equipment.WEAPON_SLOT, new Item(ids.STAFF_OF_AIR));
  WeaponInterfaceManager.assign(target);
  return { player, target, state: { pvp: { generatedPrimaryWeaponId: staffId } } };
}
nativePvpSwitchKit.count = 0;

test('F2P pressure restores the elemental staff and queues magic against melee protection', t => {
  const { CombatSpells } = require('../dist/game/content/combat/magic/CombatSpells');
  const { ItemIdentifiers: ids } = require('../dist/util/ItemIdentifiers');
  const { PrayerHandler } = require('../dist/game/content/PrayerHandler');
  const { CombatType } = require('../dist/game/content/combat/CombatType');
  const { maybeRunPressureCombatScript } =
    require('../plugins/bots/scripts/pvp/PvpPressureCombatPolicy.PlayerBots');
  t.mock.method(Math, 'random', () => 0);
  for (const weapon of [ids.RUNE_2H_SWORD, ids.RUNE_BATTLEAXE, ids.RUNE_WARHAMMER]) {
   for (const hp of [20, 99]) {
    const spell = CombatSpells.FIRE_BLAST, staff = ids.STAFF_OF_FIRE;
    const h = nativePvpSwitchKit(t, weapon, spell, staff);
    h.target.setHitpoints(hp);
    h.target.getPrayerActive()[PrayerHandler.PROTECT_FROM_MELEE] = true;
    const result = maybeRunPressureCombatScript({ ...h, nowMs: 100000, profile: {
      id: 'standard', nextHitScriptChance: 1, nextHitStyleSwitchChance: 1,
    } });
    assert.equal(result.forcedCombatType, 'magic');
    assert.equal(h.player.getEquipment().getWeapon().getId(), staff);
    assert.equal(h.player.getCombat().getCastSpell(), spell);
    assert.equal(h.player.getCombat().getTarget(), h.target);
    assert.equal(spell.canCast(h.player, false), true, 'real cast requirements pass after equip');
   }
  }
  for (const protection of [PrayerHandler.PROTECT_FROM_MAGIC, PrayerHandler.PROTECT_FROM_MISSILES]) {
    const h = nativePvpSwitchKit(t, ids.RUNE_BATTLEAXE, CombatSpells.FIRE_BLAST, ids.STAFF_OF_FIRE);
    h.target.setHitpoints(20);
    h.target.getPrayerActive()[protection] = true;
    const result = maybeRunPressureCombatScript({ ...h, nowMs: 100000, profile: {
      id: 'standard', nextHitScriptChance: 1, nextHitStyleSwitchChance: 1,
    } });
    assert.equal(result.forcedCombatType, 'melee', 'unprotected melee finisher stays viable');
    assert.equal(h.player.getEquipment().getWeapon().getId(), ids.RUNE_BATTLEAXE);
  }
});

test('all F2P KO weapons share P2P hold/stow and primary/ordinary weapons stay excluded', t => {
  const { CombatSpells } = require('../dist/game/content/combat/magic/CombatSpells');
  const { ItemIdentifiers: ids } = require('../dist/util/ItemIdentifiers');
  const { trackSpecWeaponHold, maybeSwitchBackToPrimaryWeapon } =
    require('../plugins/bots/scripts/pvp/PvpSpecialAttackPolicy.PlayerBots');
  const { SUPPORTED_SPEC_WEAPONS } = require('../plugins/bots/scripts/pvp/PvpCombatRuntimeCache.PlayerBots');
  t.mock.method(Math, 'random', () => 0);
  for (const weapon of [ids.RUNE_2H_SWORD, ids.RUNE_BATTLEAXE, ids.RUNE_WARHAMMER, SUPPORTED_SPEC_WEAPONS[0]]) {
    const h = nativePvpSwitchKit(t, weapon, CombatSpells.FIRE_BLAST, ids.STAFF_OF_FIRE);
    const pvp = h.state.pvp;
    assert.equal(trackSpecWeaponHold(pvp, h.player, 1000), false);
    assert.ok(pvp.specWeaponStowAt >= 16000 && pvp.specWeaponStowAt <= 21000);
    assert.equal(trackSpecWeaponHold(pvp, h.player, pvp.specWeaponStowAt - 1), false);
    assert.equal(trackSpecWeaponHold(pvp, h.player, pvp.specWeaponStowAt), true);
    assert.equal(maybeSwitchBackToPrimaryWeapon({ ...h, nowMs: pvp.specWeaponStowAt }), true);
    assert.equal(h.player.getEquipment().getWeapon().getId(), ids.STAFF_OF_FIRE);
    assert.equal(pvp.heldSpecWeaponId, 0);
    assert.equal(pvp.specWeaponStowAt, 0);
    assert.equal(trackSpecWeaponHold(pvp, h.player, 50000), false, 'primary excluded');
  }
  const h = nativePvpSwitchKit(t, ids.RUNE_SCIMITAR, CombatSpells.FIRE_BLAST, ids.STAFF_OF_FIRE);
  assert.equal(trackSpecWeaponHold(h.state.pvp, h.player, 1000), false, 'ordinary weapon excluded');
  assert.equal(maybeSwitchBackToPrimaryWeapon({ ...h, nowMs: 50000 }), false);
  for (const id of [ids.RUNE_2H_SWORD, ids.RUNE_BATTLEAXE, ids.RUNE_WARHAMMER]) {
    assert.equal(SUPPORTED_SPEC_WEAPONS.includes(id), false, 'KO lifecycle does not enable special attacks');
  }
});

test('manual control preserves both characters and restores the bot on return or disconnect', (t) => {
  const { ClientConnection, controlPlayer, releasePlayerControl } = require('../dist/net/NetworkBuilder');
  const { HeadlessBinaryChannel } = require('../dist/net/BinaryChannel');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const { World } = require('../dist/game/World');
  const owner = nativeFollowCombatPlayer(t, 'controller', new Location(3200, 3200));
  owner.setPlayerBot(false);
  const bot = nativeFollowCombatPlayer(t, 'controlled', new Location(3100, 3500));
  const botSession = new BotPlayerSession();
  bot.setSession(botSession);
  const channel = new HeadlessBinaryChannel();
  const connection = new ClientConnection(channel);
  const bootstraps = [];
  t.mock.method(connection, 'sendPlayerBootstrap', () => bootstraps.push(connection.player));
  t.mock.method(World, 'refreshActiveRegions', () => {});
  connection.bindControlledPlayer(owner);
  owner.setNeedsPlacement(false);
  let releases = 0;
  assert.equal(controlPlayer(owner, bot, () => releases++), true);
  assert.equal(connection.player, bot);
  assert.equal(bot.isPlayerBot(), true, 'taking control must not change bot identity or rank');
  assert.equal(owner.getLocation().getX(), 3200);
  assert.equal(bot.getLocation().getY(), 3500);
  assert.equal(controlPlayer(owner, bot, () => {}), false, 'the parked owner cannot nest control');
  assert.equal(releasePlayerControl(owner), false, 'only the controlling connection can return');
  assert.equal(releasePlayerControl(bot), true);
  assert.equal(connection.player, owner);
  assert.equal(bot.getSession(), botSession);
  assert.equal(releases, 1);
  assert.equal(releasePlayerControl(bot), false);
  owner.setNeedsPlacement(false);
  bot.setNeedsPlacement(false);
  assert.equal(controlPlayer(owner, bot, () => releases++), true);
  connection.cleanup('test-disconnect');
  assert.equal(bot.getSession(), botSession);
  assert.equal(connection.player, owner);
  assert.equal(releases, 2);
  assert.equal(World.getRemovePlayerQueue().includes(owner), true);
  assert.equal(World.getRemovePlayerQueue().includes(bot), false);
  World.getRemovePlayerQueue().splice(World.getRemovePlayerQueue().indexOf(owner), 1);
  assert.deepEqual(bootstraps, [owner, bot, owner, bot, owner]);
});

test('watch control is released when either side is removed and never restores a removed owner', async (t) => {
  const { Readable } = require('node:stream');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { World } = require('../dist/game/World');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { HeadlessBinaryChannel } = require('../dist/net/BinaryChannel');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const { botRoutes } = require('../plugins/tools/worldadmin/Bots.WorldAdmin');
  const { setActiveBotRuntime } = require('../plugins/bots/runtime/RuntimeRegistry.PlayerBots');
  const { registerBotControlCommands } = require('../plugins/bots/runtime/Control.PlayerBots');
  const core = PluginManager.createApi('BotWatchRemovalTest').core;
  const online = new Map();
  t.mock.method(World, 'getPlayerByName', username => online.get(String(username).toLowerCase()) ?? null);
  t.mock.method(World, 'refreshActiveRegions', () => {});

  const runtime = { entriesByUsername: new Map() };
  let onLogout, onDisconnect;
  registerBotControlCommands({
    api: {
      core,
      registerCommand() {},
      onPlayerLogout(handler) { onLogout = handler; },
      onPlayerDisconnect(handler) { onDisconnect = handler; },
    },
    runtime,
    resetMovementState() {},
  });
  assert.equal(typeof onLogout, 'function');
  assert.equal(typeof onDisconnect, 'function');
  setActiveBotRuntime(runtime, {}, { activities: [] });

  const players = [], connections = [];
  t.after(() => {
    for (const connection of connections) connection.cleanup('watch-removal-test-cleanup');
    const removeQueue = World.getRemovePlayerQueue();
    for (let index = removeQueue.length - 1; index >= 0; index--) {
      if (players.includes(removeQueue[index])) removeQueue.splice(index, 1);
    }
    setActiveBotRuntime(null, null, null);
  });
  const pair = (ownerName, botName) => {
    const owner = nativeFollowCombatPlayer(t, ownerName, new Location(3200, 3200));
    owner.setPlayerBot(false);
    const bot = nativeFollowCombatPlayer(t, botName, new Location(3100, 3500));
    const botSession = new BotPlayerSession();
    bot.setSession(botSession);
    const entry = { player: bot, manuallyControlled: false, spectating: false, spectatorOwner: null };
    runtime.entriesByUsername.set(botName, entry);
    online.set(ownerName.toLowerCase(), owner);
    const connection = new ClientConnection(new HeadlessBinaryChannel());
    t.mock.method(connection, 'sendPlayerBootstrap', () => {});
    connection.bindControlledPlayer(owner);
    owner.setNeedsPlacement(false);
    bot.setNeedsPlacement(false);
    players.push(owner, bot);
    connections.push(connection);
    return { owner, bot, botSession, entry, connection };
  };
  const post = async (pathname, body) => {
    const request = Readable.from([Buffer.from(JSON.stringify(body))]);
    request.method = 'POST';
    request.headers = { 'content-type': 'application/json' };
    const response = { status: null, body: null, writeHead(status) { this.status = status; }, end(value) { this.body = JSON.parse(value); } };
    const ok = await botRoutes(request, response, new URL(`http://localhost${pathname}`), { core });
    return { ok, response };
  };

  const ownerRemoved = pair('WatchOwnerLogout', 'WatchedBotLogout');
  const ownerWatch = await post('/api/bots/watch', { bot: ownerRemoved.bot.getUsername(), viewer: ownerRemoved.owner.getUsername() });
  assert.equal(ownerWatch.response.status, 200);
  assert.equal(ownerRemoved.connection.player, ownerRemoved.bot);
  online.delete(ownerRemoved.owner.getUsername().toLowerCase());
  onLogout({ player: ownerRemoved.owner });
  assert.equal(ownerRemoved.connection.player, undefined, 'a removed parked owner closes its borrowed client');
  assert.equal(ownerRemoved.bot.getSession(), ownerRemoved.botSession, 'the bot regains its own session');
  assert.equal(ownerRemoved.entry.spectating, false);
  assert.equal(ownerRemoved.entry.spectatorOwner, null);
  await assert.rejects(post('/api/bots/unwatch', { viewer: ownerRemoved.owner.getUsername() }), error => error.status === 404);
  assert.equal(ownerRemoved.connection.player, undefined, 'unwatch cannot resurrect an owner removed from the world');

  const targetRemoved = pair('WatchOwnerDisconnect', 'WatchedBotDisconnect');
  const targetWatch = await post('/api/bots/watch', { bot: targetRemoved.bot.getUsername(), viewer: targetRemoved.owner.getUsername() });
  assert.equal(targetWatch.response.status, 200);
  assert.equal(targetRemoved.connection.player, targetRemoved.bot);
  onDisconnect({ player: targetRemoved.bot });
  assert.equal(targetRemoved.connection.player, targetRemoved.owner, 'a removed target returns the client to its online owner');
  assert.equal(targetRemoved.bot.getSession(), targetRemoved.botSession);
  assert.equal(targetRemoved.entry.spectating, false);
  assert.equal(targetRemoved.entry.spectatorOwner, null);
  await assert.rejects(post('/api/bots/unwatch', { viewer: targetRemoved.owner.getUsername() }), error => error.status === 409);
  assert.equal(targetRemoved.connection.player, targetRemoved.owner, 'a later unwatch does not rebind a cleared session');
});

test('read-only spectator control receives bot updates but ignores game-changing client input', async (t) => {
  const { ClientConnection, controlPlayer, dispatchClientMessages } = require('../dist/net/NetworkBuilder');
  const { HeadlessBinaryChannel } = require('../dist/net/BinaryChannel');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const { World } = require('../dist/game/World');
  const owner = nativeFollowCombatPlayer(t, 'spectator-owner', new Location(3089, 3524));
  owner.setPlayerBot(false);
  const bot = nativeFollowCombatPlayer(t, 'spectated-bot', new Location(3100, 3524));
  bot.setSession(new BotPlayerSession());
  const connection = new ClientConnection(new HeadlessBinaryChannel());
  t.mock.method(connection, 'sendPlayerBootstrap', () => {});
  t.mock.method(World, 'refreshActiveRegions', () => {});
  connection.bindControlledPlayer(owner);
  owner.setNeedsPlacement(false);
  bot.setNeedsPlacement(false);
  assert.equal(controlPlayer(owner, bot, () => {}, { readOnly: true }), true);
  assert.equal(dispatchClientMessages(bot, [{ type: 'move', worldX: 3096, worldY: 3524, modifierFlags: 0 }]), true);
  await new Promise(setImmediate);
  bot.process();
  assert.equal(bot.getLocation().getX(), 3100, 'spectator movement input must not move the bot');
  assert.equal(bot.getFollowing() ?? null, null, 'spectator interactions must not issue game actions');
  assert.equal(connection.releasePlayerControl(), true);
  assert.equal(connection.player, owner);
});

test('manually controlled bots skip recovery, re-gearing and brain decisions', () => {
  const { BotBehaviorTask } = require('../plugins/bots/behaviours/task/BehaviorTask.PlayerBots');
  const entry = { player: fakePlayer(), state: { mode: 'pvp' }, manuallyControlled: true,
    brain: { tick() { assert.fail('manual control must pause the brain'); } } };
  const task = new BotBehaviorTask([entry], 1, { api: {
    getWorld: () => ({}), getRegionManager: () => ({}), getCombatFactory: () => ({}),
    getAreaManager: () => ({}), getServerPerf: () => ({ measurePhase: (_, fn) => fn() }),
  } });
  task.recoverBlockedWildernessBot = () => assert.fail('manual control must skip recovery');
  task.processEntry(entry, 0, 1000);
  entry.manuallyControlled = false;
  entry.behaviorPaused = true;
  task.processEntry(entry, 0, 2000);
});

test('a bot with a real client receives world updates while an unattended bot does not', (t) => {
  const { World } = require('../dist/game/World');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const bot = nativeFollowCombatPlayer(t, 'viewed-bot', new Location(3100, 3500));
  bot.setSession(new BotPlayerSession());
  assert.equal(World.shouldRunNetworkUpdates(bot), false);
  bot.setSession(new PlayerSession({ kind: 'websocket', readyState: 1 }));
  assert.equal(World.shouldRunNetworkUpdates(bot), true);
  assert.equal(World.shouldProcessBotPlayerThisTick(bot, 1), true);
  bot.setSession(new BotPlayerSession());
  assert.equal(World.shouldRunNetworkUpdates(bot), false);
});

test('a controlled bot accepts walking and Follow packets on its next turn', async (t) => {
  const { ClientConnection, controlPlayer, dispatchClientMessages } = require('../dist/net/NetworkBuilder');
  const { HeadlessBinaryChannel } = require('../dist/net/BinaryChannel');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const { World } = require('../dist/game/World');
  const owner = nativeFollowCombatPlayer(t, 'walk-owner', new Location(3089, 3524));
  owner.setPlayerBot(false);
  const bot = nativeFollowCombatPlayer(t, 'walk-bot', new Location(3089, 3524));
  bot.setSession(new BotPlayerSession());
  const connection = new ClientConnection(new HeadlessBinaryChannel());
  t.mock.method(connection, 'sendPlayerBootstrap', () => {});
  t.mock.method(World, 'refreshActiveRegions', () => {});
  connection.bindControlledPlayer(owner);
  owner.setNeedsPlacement(false);
  assert.equal(controlPlayer(owner, bot, () => {}), true);
  bot.setNeedsPlacement(false);
  assert.equal(dispatchClientMessages(bot, [{ type: 'move', worldX: 3086, worldY: 3524, modifierFlags: 0 }]), true);
  await new Promise(setImmediate);
  bot.process();
  assert.ok(bot.getLocation().getX() < 3089, 'the walk packet must move the controlled bot');
  t.mock.method(World.getPlayers(), 'get', () => owner);
  assert.equal(dispatchClientMessages(bot, [{ type: 'player_option', index: 26, option: 3 }]), true);
  await new Promise(setImmediate);
  bot.process();
  assert.equal(bot.getFollowing(), owner, 'Follow must attach to the parked main character');
  connection.releasePlayerControl();
});

test('bh manual stops AI and movement without logging out; another bh assignment resumes it', (t) => {
  const { registerBotCommands } = require('../plugins/bots/runtime/RegisterBotCommands.PlayerBots');
  const { configureBrainActivities } = require('../plugins/bots/brain/BrainActivities.PlayerBots');
  const { resetMovementState } = require('../plugins/bots/scripts/BotState.PlayerBots');
  const { PlayerRights } = require('../dist/game/model/rights/PlayerRights');
  const owner = nativeFollowCombatPlayer(t, 'manual-owner', new Location(3089, 3524));
  const bot = nativeFollowCombatPlayer(t, 'manual-bot', new Location(3085, 3524));
  let resets = 0;
  const state = { mode: 'pvp', autonomy: {}, home: { x: 3085, y: 3524, z: 0 } };
  const entry = { player: bot, state, brain: { reset() { resets++; } } };
  const runtime = {
    entriesByUsername: new Map([[bot.getUsername(), entry]]),
    botStatesByName: new Map([[bot.getUsername(), state]]),
    resolveControlledPlayer: () => bot,
    hasControllerForUsername: () => true,
  };
  const roam = { id: 'roam', mode: 'roaming', actions: [] };
  const pvp = { id: 'pvp', mode: 'pvp', actions: [] };
  const brainRegistry = { activities: [roam, pvp], byId: new Map([['roam', roam], ['pvp', pvp]]) };
  configureBrainActivities({ runtime, registry: brainRegistry, world: {}, resetMovementState });
  const commands = new Map();
  let releaseControl;
  runtime.playerBotUsernames = new Set([bot.getUsername()]);
  registerBotCommands({
    api: { core: { PlayerRights,
      controlPlayer(_owner, _bot, released) { releaseControl = released; return true; },
      releasePlayerControl() { releaseControl(); return true; },
    }, registerCommand: (name, handler) => commands.set(name, handler),
      registerCustomInterface() {}, onInterfaceActionButton() {}, onCustomEvent() {},
      onPlayerProcess() {}, onPlayerLogout() {}, onPlayerDisconnect() {} },
    runtime, brainRegistry, resetMovementState, botApi: { log() {} },
    taskManager: { submit() {} }, flashHintArrowTaskFactory() {},
  });
  const assign = (mode) => commands.get('bh')({ player: owner, parts: ['bh', bot.getUsername(), mode] });
  bot.setFollowing(owner);
  assign('manual');
  assert.equal(resets, 1, 'the old activity releases its resources');
  assert.equal(entry.behaviorPaused, true);
  assert.equal(entry.brain, null);
  assert.equal(bot.getFollowing(), null);
  assert.equal(bot.getMovementQueue().hasPendingWork(), false);
  assert.equal(bot.isRegistered(), true, 'manual keeps the same character logged in');
  commands.get('botcontrol')({ player: owner, parts: ['botcontrol', bot.getUsername()] });
  bot.setFollowing(owner);
  commands.get('botback')({ player: bot });
  assert.equal(entry.manuallyControlled, false);
  assert.equal(entry.behaviorPaused, true, 'returning to the main must not restart paused AI');
  assert.equal(bot.getFollowing(), owner, 'manual Follow survives returning to the main');
  assign('auto');
  assert.equal(entry.behaviorPaused, false);
  assert.ok(entry.brain);
  assign('manual');
  assign('pvp');
  assert.equal(entry.behaviorPaused, false);
  assert.ok(entry.brain.isRunningActivity('pvp'));
  entry.brain.reset();
});

test('::botstatsme requires the active character to be an administrator and copies valid stats', (t) => {
  const { registerBotControlCommands } = require('../plugins/bots/runtime/Control.PlayerBots');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { CommandPacketListener } = require('../dist/net/packet/impl/CommandPacketListener');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { HeadlessBinaryChannel } = require('../dist/net/BinaryChannel');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const api = PluginManager.createApi('BotStatsMeTest');
  const { Equipment, Flag, Item, ItemIdentifiers, PlayerRights, Skill, World } = api.core;
  const admin = nativeFollowCombatPlayer(t, 'admin', new Location(3200, 3200));
  admin.setPlayerBot(false);
  admin.setRights(PlayerRights.ADMINISTRATOR);
  const bot = nativeFollowCombatPlayer(t, 'devbot1', new Location(3200, 3200));
  bot.setDisplayName('Dev Bot1');
  bot.setSession(new BotPlayerSession());
  const connection = new ClientConnection(new HeadlessBinaryChannel());
  t.mock.method(connection, 'sendPlayerBootstrap', () => {});
  t.mock.method(World, 'refreshActiveRegions', () => {});
  connection.bindControlledPlayer(admin);
  admin.setNeedsPlacement(false);
  t.after(() => {
    if (connection.player === bot) connection.releasePlayerControl();
  });

  const messages = [];
  t.mock.method(admin, 'sendMessage', (message) => messages.push(message));
  t.mock.method(bot, 'sendMessage', (message) => messages.push(message));
  let snapshots = 0;
  const sender = new Proxy({
    sendSkillsSnapshot() { snapshots++; },
  }, { get: (target, key) => target[key] ?? (() => sender) });
  t.mock.method(bot, 'getPacketSender', () => sender);
  const source = admin.getSkillManager();
  const target = bot.getSkillManager();
  for (const skill of Skill.values()) {
    const index = skill.getIndex();
    source.setMaxLevels(skill, 40 + index, false)
      .setCurrentLevel(skill, 10, false)
      .setExperiences(skill, 100000 + index, false);
  }

  registerBotControlCommands({
    api,
    runtime: {
      entriesByUsername: new Map([[bot.getUsername(), { player: bot }]]),
      playerBotUsernames: new Set([bot.getUsername()]),
    },
    resetMovementState() {},
  });
  const command = (raw) => CommandPacketListener.execute(connection.player, raw);
  const copy = '::botstatsme dev_bot1';
  const denied = 'You do not have permission to use this command.';

  admin.setRights(PlayerRights.NONE);
  command(copy);
  assert.equal(messages.at(-1), denied, 'a nonadministrator cannot copy stats');
  admin.setRights(PlayerRights.ADMINISTRATOR);
  command('::botcontrol dev_bot1');
  assert.equal(connection.player, bot);
  assert.equal(bot.getRights(), PlayerRights.NONE);
  command(copy);
  assert.equal(messages.at(-1), denied, 'the driven bot cannot use its parked owner’s rights');
  command('::botback');
  assert.equal(connection.player, admin);

  const whip = new Item(ItemIdentifiers.ABYSSAL_WHIP);
  bot.getEquipment().set(Equipment.WEAPON_SLOT, whip);
  command(copy);
  assert.match(messages.at(-1), /unequip Abyssal whip/i);
  for (const skill of Skill.values()) {
    assert.equal(target.getMaxLevel(skill), 99, 'an equipment rejection leaves the stats intact');
  }
  assert.equal(snapshots, 0, 'denied and rejected copies do not send a skills snapshot');

  const scimitar = new Item(ItemIdentifiers.RUNE_SCIMITAR);
  bot.getEquipment().set(Equipment.WEAPON_SLOT, scimitar);
  bot.getUpdateFlag().reset();
  command(copy);
  for (const skill of Skill.values()) {
    assert.equal(target.getMaxLevel(skill), source.getMaxLevel(skill), skill.getName());
    assert.equal(target.getCurrentLevel(skill), source.getMaxLevel(skill), skill.getName());
    assert.equal(target.getExperience(skill), source.getExperience(skill), skill.getName());
  }
  assert.equal(snapshots, 1, 'one skills snapshot refresh');
  assert.ok(bot.getUpdateFlag().flagged(Flag.APPEARANCE), 'the visible combat level is refreshed');
  assert.equal(bot.getWeapon(), scimitar.getDefinition().getWeaponInterface());
  assert.equal(bot.getBonusManager().getAttackBonus()[1], scimitar.getDefinition().getBonuses()[1]);
  assert.equal(messages.at(-1), 'Copied your stats to Dev Bot1.');

  command('::botstatsme missing');
  assert.match(messages.at(-1), /Usage: ::botstatsme/);
});

test('::botgearme requires the active character to be an administrator and copies worn gear', (t) => {
  const { registerBotControlCommands } = require('../plugins/bots/runtime/Control.PlayerBots');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { CommandPacketListener } = require('../dist/net/packet/impl/CommandPacketListener');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { HeadlessBinaryChannel } = require('../dist/net/BinaryChannel');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const api = PluginManager.createApi('BotGearMeTest');
  const { Equipment, Flag, Item, ItemIdentifiers, PlayerRights, Skill, World } = api.core;
  const admin = nativeFollowCombatPlayer(t, 'gear-admin', new Location(3200, 3200));
  admin.setPlayerBot(false);
  admin.setRights(PlayerRights.ADMINISTRATOR);
  const bot = nativeFollowCombatPlayer(t, 'devbot2', new Location(3200, 3200));
  bot.setDisplayName('Dev Bot2');
  bot.setSession(new BotPlayerSession());
  const connection = new ClientConnection(new HeadlessBinaryChannel());
  t.mock.method(connection, 'sendPlayerBootstrap', () => {});
  t.mock.method(World, 'refreshActiveRegions', () => {});
  connection.bindControlledPlayer(admin);
  admin.setNeedsPlacement(false);
  t.after(() => {
    if (connection.player === bot) connection.releasePlayerControl();
  });

  const messages = [];
  t.mock.method(admin, 'sendMessage', (message) => messages.push(message));
  t.mock.method(bot, 'sendMessage', (message) => messages.push(message));
  let containerRefreshes = 0;
  const sender = new Proxy({
    sendItemContainer() { containerRefreshes++; },
  }, { get: (target, key) => target[key] ?? (() => sender) });
  t.mock.method(bot, 'getPacketSender', () => sender);

  registerBotControlCommands({
    api,
    runtime: {
      entriesByUsername: new Map([[bot.getUsername(), { player: bot }]]),
      playerBotUsernames: new Set([bot.getUsername()]),
    },
    resetMovementState() {},
  });
  const command = (raw) => CommandPacketListener.execute(connection.player, raw);
  const copy = '::botgearme dev_bot2';
  const denied = 'You do not have permission to use this command.';

  admin.setRights(PlayerRights.NONE);
  command(copy);
  assert.equal(messages.at(-1), denied, 'a nonadministrator cannot copy gear');
  admin.setRights(PlayerRights.ADMINISTRATOR);
  command('::botcontrol dev_bot2');
  assert.equal(connection.player, bot);
  command(copy);
  assert.equal(messages.at(-1), denied, 'the driven bot cannot use its parked owner’s rights');
  command('::botback');
  assert.equal(connection.player, admin);

  const whip = new Item(ItemIdentifiers.ABYSSAL_WHIP);
  const body = new Item(ItemIdentifiers.RUNE_PLATEBODY);
  const glory = new Item(ItemIdentifiers.AMULET_OF_GLORY);
  admin.getEquipment().set(Equipment.WEAPON_SLOT, whip);
  admin.getEquipment().set(Equipment.BODY_SLOT, body);
  admin.getEquipment().set(Equipment.AMULET_SLOT, glory);
  const scimitar = new Item(ItemIdentifiers.RUNE_SCIMITAR);
  bot.getEquipment().set(Equipment.WEAPON_SLOT, scimitar);
  bot.getSkillManager().setMaxLevel(Skill.ATTACK, 1);
  command(copy);
  assert.match(messages.at(-1), /cannot wear Abyssal whip/i);
  assert.equal(bot.getEquipment().getItems()[Equipment.WEAPON_SLOT], scimitar, 'a rejection leaves the bot’s gear intact');
  assert.equal(containerRefreshes, 0, 'denied and rejected copies do not refresh the worn items');

  bot.getSkillManager().setMaxLevel(Skill.ATTACK, 99);
  bot.getUpdateFlag().reset();
  command('::botgearme Dev Bot2');
  const worn = bot.getEquipment().getItems();
  const source = admin.getEquipment().getItems();
  for (let slot = 0; slot < bot.getEquipment().capacity(); slot++) {
    assert.equal(worn[slot].getId(), source[slot].getId(), `slot ${slot} id`);
    assert.equal(worn[slot].getAmount(), source[slot].getAmount(), `slot ${slot} amount`);
    assert.notEqual(worn[slot], source[slot], `slot ${slot} is a copy, not a shared item`);
  }
  assert.equal(containerRefreshes, 1, 'one worn-item refresh');
  assert.ok(bot.getUpdateFlag().flagged(Flag.APPEARANCE), 'the visible gear is refreshed');
  assert.equal(bot.getWeapon(), whip.getDefinition().getWeaponInterface());
  const slashBonus = source.reduce((total, item) =>
    item.getId() > 0 ? total + item.getDefinition().getBonuses()[1] : total, 0);
  assert.equal(bot.getBonusManager().getAttackBonus()[1], slashBonus, 'bonuses cover the whole copied gear');
  assert.equal(messages.at(-1), 'Copied your gear to Dev Bot2.');

  command('::botgearme missing');
  assert.match(messages.at(-1), /Usage: ::botgearme/);
});

// Review fixes (#3676): a bot an administrator drives has a real client, so it gets what a player gets.
function watchedBot(t, name, location, watched) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const bot = new Player(null, location);
  bot.setUsername(name);
  bot.setPlayerBot(true);
  bot.setRegistered(true);
  bot.setNeedsPlacement(false);
  bot.setSession(watched ? new PlayerSession({ kind: 'websocket', readyState: 1, send() {} }) : new BotPlayerSession());
  t.after(() => bot.setRegistered(false));
  return bot;
}

test('a controlled bot is sent the interfaces it opens; an unattended bot is not', (t) => {
  for (const watched of [true, false]) {
    const bot = watchedBot(t, `iface-${watched}`, new Location(3200, 3200), watched);
    const frames = [];
    t.mock.method(bot.getSession(), 'sendClientPacket', (frame) => { frames.push(frame); return true; });
    bot.getPacketSender().sendInterface(12);
    assert.equal(bot.getInterfaceId(), 12);
    assert.equal(frames.length > 0, watched, watched ? 'the driving admin sees the interface' : 'no client, no packets');
  }
});

test('moving a controlled bot to a new map square wakes the regions around it; an unattended bot does not', (t) => {
  const { World } = require('../dist/game/World');
  for (const watched of [true, false]) {
    const bot = watchedBot(t, `region-${watched}`, new Location(3200, 3200), watched);
    let refreshes = 0;
    const mock = t.mock.method(World, 'refreshActiveRegions', () => { refreshes++; });
    World.onPlayerMoved(bot, new Location(3200, 3200), new Location(2960, 3380));
    mock.mock.restore();
    assert.equal(refreshes, watched ? 1 : 0, watched ? 'the admin\'s regions load' : 'bots alone wake nothing');
  }
});

test('an AI bot held by an administrator (::botcontrol or ::bh manual) neither acts nor is logged out', () => {
  const { tickMinds, logOutAiBot } = require('../plugins/bots/ai/RegisterAiBots.PlayerBots');
  for (const hold of ['manuallyControlled', 'behaviorPaused', null]) {
    let ticks = 0;
    let logouts = 0;
    const bot = { requestLogout() { logouts++; }, getForcedLogoutTimer: () => ({ start() {} }) };
    const entry = { player: bot };
    if (hold) entry[hold] = true;
    const runtime = { entriesByUsername: new Map([['ai bot', entry]]) };
    tickMinds(new Map([['ai bot', { name: 'ai bot', bot, tick() { ticks++; } }]]), runtime, 1000);
    logOutAiBot(runtime, bot);
    assert.equal(ticks, hold ? 0 : 1, `${hold ?? 'free'}: the model's tick`);
    assert.equal(logouts, hold ? 0 : 1, `${hold ?? 'free'}: Presence's logout`);
  }
});

test('the parked owner leaving ends the control: the bot is released and the connection closes, never re-attached', (t) => {
  const { ClientConnection, controlPlayer, releasePlayerControl, endPlayerControl } = require('../dist/net/NetworkBuilder');
  const { HeadlessBinaryChannel } = require('../dist/net/BinaryChannel');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const { World } = require('../dist/game/World');
  const { registerBotControlCommands } = require('../plugins/bots/runtime/Control.PlayerBots');
  const { PlayerRights } = require('../dist/game/model/rights/PlayerRights');
  const owner = nativeFollowCombatPlayer(t, 'kicked-owner', new Location(3200, 3200));
  owner.setPlayerBot(false);
  const bot = nativeFollowCombatPlayer(t, 'kept-bot', new Location(3100, 3500));
  const botSession = new BotPlayerSession();
  bot.setSession(botSession);
  const channel = new HeadlessBinaryChannel();
  let closed = 0;
  t.mock.method(channel, 'close', () => { closed++; });
  const connection = new ClientConnection(channel);
  t.mock.method(connection, 'sendPlayerBootstrap', () => {});
  t.mock.method(World, 'refreshActiveRegions', () => {});
  connection.bindControlledPlayer(owner);
  owner.setNeedsPlacement(false);
  const commands = new Map();
  const logoutHooks = [];
  const entry = { player: bot, manuallyControlled: false };
  registerBotControlCommands({
    api: { core: { PlayerRights, controlPlayer, releasePlayerControl, endPlayerControl },
      registerCommand: (name, handler) => commands.set(name, handler),
      onPlayerLogout: (hook) => logoutHooks.push(hook), onPlayerDisconnect() {} },
    runtime: { entriesByUsername: new Map([[bot.getUsername(), entry]]), playerBotUsernames: new Set([bot.getUsername()]) },
    resetMovementState() {},
  });
  commands.get('botcontrol')({ player: owner, parts: ['botcontrol', bot.getUsername()] });
  assert.equal(connection.player, bot, 'the admin drives the bot');
  // The owner is kicked or banned: its removal runs the logout hooks.
  for (const hook of logoutHooks) hook({ player: owner });
  assert.equal(bot.getSession(), botSession, 'the bot has its own session back');
  assert.equal(entry.manuallyControlled, false, 'and is no longer held');
  assert.notEqual(connection.player, owner, 'the open socket is not re-attached to the removed owner');
  assert.equal(closed, 1, 'the connection is closed');
  const queued = World.getRemovePlayerQueue().includes(owner);
  if (queued) World.getRemovePlayerQueue().splice(World.getRemovePlayerQueue().indexOf(owner), 1);
  assert.equal(queued, false, 'and its close does not queue the removed owner again');
});

// Follow-up (#3676): the rest of what a player's client is sent, and a WebRTC client counted as one.
test('a controlled bot is told game messages and shown ground items; an unattended bot is not', (t) => {
  const { ItemOnGround, State } = require('../dist/game/entity/impl/grounditem/ItemOnGround');
  const { ItemOnGroundManager, OperationType } = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager');
  const { Item } = require('../dist/game/model/Item');
  for (const watched of [true, false]) {
    const at = new Location(3200, 3200);
    const bot = watchedBot(t, `told-${watched}`, at, watched);
    const frames = [];
    t.mock.method(bot.getSession(), 'sendClientPacket', (frame) => { frames.push(frame); return true; });
    bot.sendMessage(`Controlling ${bot.getDisplayName()}.`);
    assert.equal(frames.length > 0, watched, `${watched ? 'controlled' : 'unattended'}: the game message`);
    let created = 0;
    t.mock.method(bot.getPacketSender(), 'createGroundItem', () => { created++; return bot.getPacketSender(); });
    const coins = new ItemOnGround(State.SEEN_BY_EVERYONE, undefined, at.clone(), new Item(995, 10), true, -1, null);
    ItemOnGroundManager.performPlayer(bot, coins, OperationType.CREATE);
    assert.equal(created, watched ? 1 : 0, `${watched ? 'controlled' : 'unattended'}: the ground item`);
  }
});

test('a controlled bot is sent the tick clock and poison orb each turn; an unattended bot is not', (t) => {
  for (const watched of [true, false]) {
    const bot = watchedBot(t, `clock-${watched}`, new Location(3200, 3200), watched);
    let clocks = 0;
    let orbs = 0;
    t.mock.method(bot, 'sendMapClock', () => { clocks++; });
    t.mock.method(bot, 'syncPoisonOrb', () => { orbs++; });
    bot.process();
    assert.deepEqual([clocks, orbs], watched ? [1, 1] : [0, 0], watched ? 'controlled' : 'unattended');
  }
});

test('a WebRTC client is a real client: a bot driven over it is watched', (t) => {
  const { PlayerSession } = require('../dist/net/PlayerSession');
  for (const kind of ['websocket', 'tcp', 'webrtc']) {
    assert.equal(new PlayerSession({ kind, readyState: 1, send() {} }).hasNetworkClient(), true, kind);
  }
  assert.equal(new PlayerSession({ kind: 'headless', readyState: 1, send() {} }).hasNetworkClient(), false, 'headless');
  const bot = watchedBot(t, 'webrtc-driven', new Location(3200, 3200), true);
  bot.setSession(new PlayerSession({ kind: 'webrtc', readyState: 1, send() {} }));
  assert.equal(bot.isUnwatchedBot(), false, 'the admin on WebRTC is watching');
});

// #3885: a fight away from every player only runs the brain every 20 cycles. Its eating ran
// with it, so F2P bots (whose one-more-hit wait needs two looks at the HP) died with full food.
test('a bot fighting away from players eats every cycle while its activity stays downsampled', (t) => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { BotBehaviorTask } = require('../plugins/bots/behaviours/task/BehaviorTask.PlayerBots');
  const { PvpController } = require('../plugins/bots/scripts/pvp/PvpController.PlayerBots');
  const { createInitialState } = require('../plugins/bots/scripts/BotState.PlayerBots');
  const Food = require('../plugins/items/Food.plugin');
  const core = PluginManager.getCoreApi();
  Food.register(PluginManager.createApi('Food'));
  const bot = (name, y) => {
    const player = new Player(null, new core.Location(3093, y, 0));
    player.setUsername(name);
    player.setPlayerBot(true);
    player.setSession(new BotPlayerSession());
    player.setRegistered(true);
    player.sendMessage = () => {};
    t.after(() => player.setRegistered(false));
    return player;
  };
  const player = bot('far-f2p', 3700);
  const opponent = bot('far-foe', 3701);
  player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 88, false).setMaxLevels(core.Skill.HITPOINTS, 88, false);
  player.getInventory().adds(core.ItemIdentifiers.SWORDFISH, 20);
  player.getCombat().attack(opponent);
  opponent.getCombat().attack(player);

  const behaviorMode = { PVP: 'pvp', ROAMING: 'roaming' };
  const state = createInitialState({ x: 3093, y: 3700, z: 0 }, behaviorMode);
  state.mode = 'pvp';
  Object.assign(state.pvp, { loadoutId: 'f2p_rune_pure', profileId: 'standard' });
  const states = new Map([['far-f2p', state]]);
  const api = PluginManager.createApi('PlayerBots#3885');
  api.log = () => {};
  const controller = new PvpController(states, api, { behaviorMode });
  let activityTicks = 0;
  const registry = { byId: new Map(), acquire: () => true, release() {}, pickNext: () => null, isBlocked: () => false };
  const brain = new BotBrain({
    player, state, registry,
    world: { supportTick: (context) => controller.tickSupport(context) },
    activity: { id: 'pvp', repeat: true, actions: [{ id: 'fight', update: () => { activityTicks++; return 'running'; } }] },
  });
  const entry = { player, state, brain };
  const task = new BotBehaviorTask([entry], 1, {
    timingDesyncMs: 0, behaviorMode,
    lodConfig: { enabled: true, farStride: 4, mediumStride: 2, nearStride: 1 },
    api: {
      getWorld: () => ({ getPlayers: () => [], isPlayerSessionConnected: () => false }),
      getRegionManager: () => ({ blocked: () => false, isWater: () => false }),
      getCombatFactory: () => ({}), getAreaManager: () => ({}),
      getServerPerf: () => ({ measurePhase: (_, fn) => fn() }),
    },
  });

  // A 15 every four cycles: 88 HP lasts 24 cycles unfed, about one downsampled brain tick.
  let lowest = 88;
  for (let cycle = 0; cycle < 60; cycle++) {
    if (cycle % 4 === 0) {
      // A landed hit also marks who is attacking (CombatFactory), which is what keeps the bot engaged.
      player.setHitpoints(Math.max(0, player.getHitpoints() - 15));
      player.getCombat().setUnderAttack(opponent);
    }
    lowest = Math.min(lowest, player.getHitpoints());
    if (player.getHitpoints() <= 0) break;
    task.processEntry(entry, 0, 1000 + cycle * 600);
    player.getTimers().process();
  }
  assert.ok(lowest > 0, `the bot keeps itself alive (lowest ${lowest} HP)`);
  assert.ok(player.getInventory().getAmount(core.ItemIdentifiers.SWORDFISH) < 20, "it ate its real food");
  assert.ok(activityTicks < 10, `its activity is still downsampled (${activityTicks} of 60 cycles)`);
});

test('a bot retreating on foot away from players walks every cycle; its activity stays downsampled', (t) => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { BotPlayerSession } = require('../dist/net/BotPlayerSession');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { BotBehaviorTask } = require('../plugins/bots/behaviours/task/BehaviorTask.PlayerBots');
  const { createInitialState } = require('../plugins/bots/scripts/BotState.PlayerBots');
  const core = PluginManager.getCoreApi();
  const bot = (name, y) => {
    const player = new Player(null, new core.Location(3093, y, 0));
    player.setUsername(name);
    player.setPlayerBot(true);
    player.setSession(new BotPlayerSession());
    player.setRegistered(true);
    player.sendMessage = () => {};
    t.after(() => player.setRegistered(false));
    return player;
  };
  const behaviorMode = { PVP: 'pvp', ROAMING: 'roaming' };
  const run = (retreating) => {
    const player = bot(retreating ? 'far-retreat' : 'far-fight', 3700);
    const opponent = bot(retreating ? 'far-chaser' : 'far-foe', 3701);
    opponent.getCombat().attack(player);
    player.getCombat().setUnderAttack(opponent);
    const state = createInitialState({ x: 3093, y: 3700, z: 0 }, behaviorMode);
    state.mode = 'pvp';
    if (retreating) state.pvp.retreat = { startedAtMs: 0, runUntilMs: 0 };
    let activityTicks = 0, supportTicks = 0, walks = 0;
    const registry = { byId: new Map(), acquire: () => true, release() {}, pickNext: () => null, isBlocked: () => false };
    const brain = new BotBrain({
      player, state, registry,
      world: { supportTick: () => { supportTicks++; return null; } },
      activity: { id: 'pvp', repeat: true, actions: [{ id: 'fight', update: () => { activityTicks++; return 'running'; } }] },
    });
    t.mock.method(brain, 'dispatchMovement', () => { walks++; });
    const entry = { player, state, brain };
    const task = new BotBehaviorTask([entry], 1, {
      timingDesyncMs: 0, behaviorMode,
      lodConfig: { enabled: true, farStride: 4, mediumStride: 2, nearStride: 1 },
      api: {
        getWorld: () => ({ getPlayers: () => [], isPlayerSessionConnected: () => false }),
        getRegionManager: () => ({ blocked: () => false, isWater: () => false }),
        getCombatFactory: () => ({}), getAreaManager: () => ({}),
        getServerPerf: () => ({ measurePhase: (_, fn) => fn() }),
      },
    });
    for (let cycle = 0; cycle < 60; cycle++) task.processEntry(entry, 0, 1000 + cycle * 600);
    return { activityTicks, supportTicks, walks };
  };
  const retreat = run(true), fight = run(false);
  assert.equal(retreat.supportTicks, 60, 'support still runs every cycle');
  assert.equal(retreat.walks, 60, `the retreat's route goes out every cycle (${retreat.walks} of 60)`);
  assert.ok(retreat.activityTicks < 10, `its activity is still downsampled (${retreat.activityTicks} of 60 cycles)`);
  assert.ok(fight.walks < 10, `a bot that isn't retreating keeps its walk on the brain tick (${fight.walks} of 60)`);
});

test('rare cosmetic swaps replace armour with stat-identical variants in the same slot', () => {
  const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');
  const { Item } = require('../dist/game/model/Item');
  const { PVP_LOADOUT_DEFINITIONS } = require('../plugins/bots/scripts/pvp/PvpLoadoutRegistry.PlayerBots');
  const { applyCosmeticSwaps } = loadoutTesting;
  const rolls = (...values) => () => values.shift() ?? 0;
  const body = { id: ItemIdentifiers.RUNE_PLATEBODY, amount: 1 };
  const legs = { id: ItemIdentifiers.RUNE_PLATELEGS, amount: 1 };
  // Roll under the chance, then 1 slot, then pick the body, then its first variant (gilded).
  const [swapped, kept] = applyCosmeticSwaps([body, legs], () => true, rolls(0, 0, 0, 0));
  assert.equal(swapped.id, ItemIdentifiers.GILDED_PLATEBODY);
  assert.equal(kept, legs);
  assert.deepEqual(applyCosmeticSwaps([body, legs], () => true, rolls(0.99)), [body, legs]);
  for (const [base, variants] of Object.entries(PVP_LOADOUT_DEFINITIONS.cosmetics.swaps)) {
    const def = new Item(ItemIdentifiers[base], 1).getDefinition();
    for (const key of variants) {
      const variant = new Item(ItemIdentifiers[key], 1).getDefinition();
      assert.equal(variant.getEquipmentType().getSlot(), def.getEquipmentType().getSlot(), key);
      assert.deepEqual(variant.getBonuses(), def.getBonuses(), `${key} matches ${base}`);
      assert.equal(variant.getRequirements?.()?.toString(), def.getRequirements?.()?.toString(), key);
    }
  }
});

test('a name only a league character is saved under is taken for a new AI bot', () => {
  const { nameHeld } = require('../plugins/bots/ai/RegisterAiBots.PlayerBots');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const real = PluginManager.getCoreApi();
  const saves = new Set(['main:mainonly', 'league:leagueonly']);
  const core = {
    PLAYER_PROFILES: real.PLAYER_PROFILES,
    GameConstants: { PLAYER_PERSISTENCE: { exists: (name, profile = real.MAIN_PROFILE) => saves.has(`${profile}:${name}`) } },
    World: { getPlayerByName: (name) => (name === 'online' ? {} : undefined) },
  };
  const roster = { has: (name) => name === 'rostered' };
  assert.ok(real.PLAYER_PROFILES.includes(real.LEAGUE_PROFILE), 'PRE: the league profile is one of the profiles');
  for (const name of ['mainonly', 'leagueonly', 'online', 'rostered']) assert.equal(nameHeld(core, roster, name), true, name);
  assert.equal(nameHeld(core, roster, 'free'), false);
});


test('admin bot deployment works without registering or calling the standalone bots UI',t=>{
  const {registerBotCommands}=require('../plugins/bots/runtime/RegisterBotCommands.PlayerBots');
  const {configureBrainActivities}=require('../plugins/bots/brain/BrainActivities.PlayerBots');
  const {collectActivityLaunchers}=require('../plugins/bots/runtime/LauncherCatalog.PlayerBots');
  const core=require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  const owner=nativeFollowCombatPlayer(t,'launch-owner',new Location(3200,3200));
  owner.setPlayerBot(false);owner.setRights(core.PlayerRights.DEVELOPER);
  const runtime={entriesByUsername:new Map(),botStatesByName:new Map(),playerBotUsernames:new Set(),hasControllerForPlayer:()=>false};
  runtime.hasControllerForUsername=name=>runtime.entriesByUsername.has(name);
  runtime.resolveControlledPlayer=name=>runtime.entriesByUsername.get(name)?.player;
  runtime.spawnPvpBot=location=>{
    const name=`launcher${runtime.entriesByUsername.size}`;
    const player=nativeFollowCombatPlayer(t,name,location.clone());
    const state={mode:'pvp',autonomy:{},home:{x:location.getX(),y:location.getY(),z:location.getZ()}};
    runtime.entriesByUsername.set(name,{player,state});runtime.botStatesByName.set(name,state);runtime.playerBotUsernames.add(name);
    return player;
  };
  const activities=[{id:'pvp',mode:'pvp',actions:[]},{id:'follow_owner',mode:'follow_owner',actions:[]},{id:'roam',mode:'roaming',actions:[]}];
  const brainRegistry={activities,byId:new Map(activities.map(a=>[a.id,a]))};
  configureBrainActivities({runtime,registry:brainRegistry,world:{},resetMovementState(){}});
  const hooks=new Map();let interfaceRegistrations=0;
  const api={core,registerCommand(){},registerCustomInterface(){interfaceRegistrations++;},onInterfaceActionButton(){},onPlayerProcess(){},onPlayerLogout(){},onPlayerDisconnect(){},
    onCustomEvent(name,handler){hooks.set(name,handler);},emitCustomEvent(name,event){hooks.get(name)?.(event);}};
  registerBotCommands({api,runtime,brainRegistry,behaviorMode:{PVP:'pvp'},botApi:{log(){}},resetMovementState(){},taskManager:{submit(){}},flashHintArrowTaskFactory(){}});
  assert.equal(interfaceRegistrations,0,'runtime does not register either standalone interface');
  assert.equal(hooks.has('bots:open-standalone'),false,'no standalone UI handler is installed');
  const Bots=require('../plugins/tools/adminpanel/Bots.AdminPanel');
  const adminState={};
  assert.ok(Bots.rows(api,owner,adminState).some(row=>row.name==='Autonomous bot'));
  const launchers=collectActivityLaunchers(api);
  assert.ok(launchers.some(l=>l.name==='Autonomous bot'));
  for(const [id,brain] of [['player-bot.pvp','pvp'],['player-bot.recruit','follow_owner']]){
    const launcher=launchers.find(l=>l.id===id);assert.ok(launcher);
    owner.moveTo(new Location(2884,9798,2));
    Bots.act(api,owner,adminState,launcher.key);
    const before=runtime.entriesByUsername.size;
    assert.match(Bots.act(api,owner,adminState,'deploy'),/Spawned 1\/1/);
    const entry=runtime.entriesByUsername.get(`launcher${before}`);
    assert.ok(entry.brain.isRunningActivity(brain));
    assert.equal(entry.player.getLocation().getZ(),2);
    if(brain==='follow_owner')assert.equal(entry.player.getAttribute(require('../plugins/bots/runtime/RecruitConstants.PlayerBots').ATTR_RECRUIT_OWNER_USERNAME),owner.getUsername());
  }
  const bot=runtime.entriesByUsername.values().next().value.player;
  const request={actor:owner,action:'apply',operation:'behavior',mode:'manual',username:bot.getUsername()};
  hooks.get('admin:bot-controls')(request);assert.equal(request.error,undefined);assert.equal(runtime.entriesByUsername.get(bot.getUsername()).behaviorPaused,true);
});

test('expired object claims are swept without waiting for the claim map to fill', () => {
  const { CLAIMS, claim } = require('../plugins/bots/scripts/skilling/InteractObject.PlayerBots');
  CLAIMS.clear();
  const t0 = Date.now() + 1e7; // past any sweep earlier tests scheduled on the real clock
  const loggedOut = { isRegistered: () => false };
  const miner = { isRegistered: () => true };
  claim('rock:1', loggedOut, t0);
  claim('rock:2', miner, t0);
  claim('rock:3', miner, t0 + 29_000); // well past the first claims' lifetime
  assert.equal(CLAIMS.has('rock:1'), false, 'the expired claim no longer holds its logged-out bot');
  assert.equal(CLAIMS.has('rock:2'), false, 'an expired claim is swept even while its bot is online');
  assert.equal(CLAIMS.has('rock:3'), true);
  CLAIMS.clear();
});
