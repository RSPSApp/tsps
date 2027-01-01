// Run after `yarn build`: node --test tests/pest-control.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { World } = require("../dist/game/World");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Location } = require("../dist/game/model/Location");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { Skill } = require("../dist/game/model/Skill");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { GameConstants } = require("../dist/game/GameConstants");
const { decodePluginMessagePayload } = require("../dist/net/protocol/ClientProtocol");
const plugin = require("../plugins/minigames/PestControl.plugin");
const Rewards = require("../plugins/minigames/pestcontrol/Rewards.PestControl");
const { PathFinder } = require("../dist/game/model/movement/path/PathFinder");

let objectHandler = null;
const npcHandlers = {};
const buttonHandlers = new Map();
const emitted = [];
const deathHooks = {};
const startupHooks = [];
// Kept, so the lander tests can reach each boat's waiting area and its queue.
const areaManager = { areas: [] };
const api = {
  core: PluginManager.getCoreApi(),
  registerShopCurrency() {},
  persistAttribute() {},
  // Rewards.PestControl announces a claimed reward (claimReward); the real api always has this.
  emitCustomEvent() {},
  registerDefinitionSource() {},
  registerNpcCombatMethodProvider() {},
  getAreaManager: () => areaManager,
  getObjectManager: () => ObjectManager,
  getRegionManager: () => RegionManager,
  getWorld: () => World,
  onServerStartup(handler) { startupHooks.push(handler); },
  onPlayerLogin() {},
  onObjectInteraction(handler) { if (typeof handler === "function") objectHandler = handler; },
  onNpcInteraction(name, options) { npcHandlers[name] = options; },
  onItemOnNpc() {},
  onInterfaceActionButton(uid, handler) { buttonHandlers.set(uid, handler); },
  onCustomEvent() {},
  onCanAttack() {},
  onPlayerDealtDamage() {},
  onNpcDeath() {},
  onPlayerBeforeDeath(handler) { deathHooks.before = handler; },
  onPlayerDeath(handler) { deathHooks.death = handler; },
  onShouldDropItemsOnDeath(handler) { deathHooks.drop = handler; },
  onCanTeleport() {},
  onSpellDisabled() {},
  onItemAction() {},
  emitObjectInteraction(event) {
    emitted.push(event);
    objectHandler?.(event);
    return event.handled === true;
  },
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  RegionManager.loadMapFiles(2656, 2592);
  plugin.register(api);
});

function realPlayer(location) {
  const player = new Player(null);
  // Chainable: core sends `sender.sendVarbit(...).sendVarbit(...)`.
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.setLocation(location.clone());
  return player;
}

test("a game that ends during a death keeps that player's items, and they stay at the outpost", () => {
  const boat = plugin._test.BOATS[0];
  const human = realPlayer(boat.waitingLocation);
  const match = new plugin._test.PestControlMatch(boat, [human], () => {});
  deathHooks.before({ player: human });
  human.getForcedLogoutTimer = () => ({ start() {} });
  human.requestLogout = () => {};
  match.finish(false, "The Void Knight was killed, another of our Order has fallen and that Island is lost.");
  assert.equal(human.getAttribute("pest-control:match"), null, "the match is over");
  const drop = { player: human, shouldDrop: null };
  deathHooks.drop(drop);
  assert.equal(drop.shouldDrop, false, "a death begun in the game is still safe");
  const outpost = human.getLocation().clone();
  const death = { player: human, handled: false };
  deathHooks.death(death);
  assert.equal(death.handled, true);
  assert.ok(human.getLocation().equals(outpost), "and they stay where the game sent them");
  const later = { player: human, shouldDrop: null };
  deathHooks.drop(later);
  assert.equal(later.shouldDrop, null, "a later death elsewhere is the world's own");
});

test("a mark left by a death that never reached Pest Control's death hook does not make a later death outside safe", () => {
  const boat = plugin._test.BOATS[0];
  const human = realPlayer(boat.waitingLocation);
  const match = new plugin._test.PestControlMatch(boat, [human], () => {});
  deathHooks.before({ player: human }); // a death in the game that another hook handled first, so no death hook here
  human.getForcedLogoutTimer = () => ({ start() {} });
  human.requestLogout = () => {};
  match.finish(false, "The Void Knight was killed, another of our Order has fallen and that Island is lost.");
  deathHooks.before({ player: human }); // a later death at the outpost
  const drop = { player: human, shouldDrop: null };
  deathHooks.drop(drop);
  assert.equal(drop.shouldDrop, null, "the world's own rules, not Pest Control's");
  const death = { player: human, handled: false };
  deathHooks.death(death);
  assert.equal(death.handled, false, "and the world's own respawn");
});

// --- Lander boarding and groups ------------------------------------------------------------

const { boardingParty } = plugin._test;
const { MIN_PLAYERS, MAX_PLAYERS } = plugin._test.constants;

/** Players on a lander, in boarding order; boardingParty only needs who they are. */
function waiting(prefix, count) {
  return Array.from({ length: count }, (_, index) => ({ name: `${prefix}${index + 1}` }));
}

function names(players) {
  return players.map((player) => player.name);
}

/** Answers "grouping:members" as the Grouping plugin does, from player -> { id, fits }. */
function mockGrouping(t, groups) {
  const asked = [];
  const original = api.emitCustomEvent;
  api.emitCustomEvent = (name, request) => {
    if (name !== "grouping:members") return;
    asked.push(request);
    const group = groups.get(request.player);
    Object.assign(request, { groupId: group?.id ?? 0, fits: group?.fits ?? true });
  };
  t.after(() => { api.emitCustomEvent = original; });
  return asked;
}

function group(id, members, fits = true) {
  return members.map((player) => [player, { id, fits }]);
}

test("at startup Pest Control tells the Grouping plugin a lander takes 25 players", (t) => {
  const announced = [];
  const original = api.emitCustomEvent;
  api.emitCustomEvent = (name, payload) => announced.push([name, payload]);
  t.after(() => { api.emitCustomEvent = original; });
  assert.equal(startupHooks.length, 1);
  startupHooks[0]({ timestamp: Date.now() });
  assert.deepEqual(announced, [["grouping:activity", { name: "Pest Control", maxSize: 25 }]]);
});

test("a lander with room for everyone takes everyone in waiting order, groups or not", (t) => {
  const queue = waiting("p", MAX_PLAYERS);
  const asked = mockGrouping(t, new Map(group(1, [queue[0], queue[24]])));
  assert.deepEqual(names(boardingParty(queue)), names(queue));
  assert.equal(asked.length, 0, "nobody's group is looked up");
});

test("an over-full lander takes players without groups in waiting order, the first 25", (t) => {
  const queue = waiting("p", MAX_PLAYERS + 3);
  const asked = mockGrouping(t, new Map());
  assert.deepEqual(names(boardingParty(queue)), names(queue.slice(0, MAX_PLAYERS)));
  assert.deepEqual(asked[0], { player: queue[0], activity: "Pest Control", maxSize: 25, groupId: 0, fits: true });
});

test("an over-full lander keeps a group together, at the place of the first of them to board", (t) => {
  const [a1, a2] = waiting("a", 2);
  const lone = waiting("p", 24);
  mockGrouping(t, new Map(group(4, [a1, a2])));
  const party = boardingParty([a1, ...lone, a2]);
  assert.deepEqual(names(party), names([a1, ...lone.slice(0, 23), a2]), "a2 boards with a1; the last lone player waits");
});

test("a group that doesn't fit the seats left waits whole, and later players who fit go instead", (t) => {
  const lone = waiting("p", 23);
  const big = waiting("b", 4);
  const pair = waiting("c", 2);
  const last = waiting("q", 1);
  mockGrouping(t, new Map([...group(7, big), ...group(8, pair)]));
  const queue = [...lone.slice(0, 22), ...big, pair[0], lone[22], pair[1], ...last];
  const party = boardingParty(queue);
  assert.deepEqual(names(party), names([...lone.slice(0, 22), pair[0], lone[22], pair[1]]));
  assert.equal(party.length, MAX_PLAYERS);
  assert.ok(big.every((player) => !party.includes(player)), "none of the four boards");
  assert.ok(!party.includes(last[0]), "the lander filled before the last lone player");
});

test("a group too big for a lander boards as single players, as it would without groups", (t) => {
  const lone = waiting("p", 22);
  const huge = waiting("h", 4);
  mockGrouping(t, new Map(group(9, huge, false)));
  const queue = [...lone, ...huge];
  assert.deepEqual(names(boardingParty(queue)), names(queue.slice(0, MAX_PLAYERS)));
});

test("a group never keeps a lander from leaving: too few left to play takes the first 25", (t) => {
  const [first] = waiting("p", 1);
  const crowd = waiting("g", MAX_PLAYERS);
  mockGrouping(t, new Map(group(3, crowd)));
  const queue = [first, ...crowd];
  const party = boardingParty(queue);
  assert.ok(party.length >= MIN_PLAYERS);
  assert.deepEqual(names(party), names(queue.slice(0, MAX_PLAYERS)));
});

test("a departing lander starts the game with whole groups and keeps a group that didn't fit waiting", (t) => {
  const boat = plugin._test.BOATS[0];
  const state = areaManager.areas.find((waitingArea) => waitingArea.state?.boat === boat).state;
  const human = () => realPlayer(boat.waitingLocation);
  const lone = Array.from({ length: MAX_PLAYERS - 2 }, human);
  const trio = [human(), human(), human()];
  const late = human();
  mockGrouping(t, new Map(group(5, trio)));
  state.queue = [...lone, ...trio, late];
  state.countdown = 1;
  state.launch();
  const match = lone[0].getAttribute("pest-control:match");
  try {
    assert.ok(match instanceof plugin._test.PestControlMatch, "the game starts");
    const aboard = [...match.players.keys()];
    assert.equal(aboard.length, MAX_PLAYERS - 1);
    assert.ok([...lone, late].every((player, index) => aboard[index] === player), "the lone players, in waiting order");
    assert.ok(trio.every((player) => !player.getAttribute("pest-control:match")), "the group stays off this game");
    assert.ok(state.queue.length === 3 && trio.every((player, index) => state.queue[index] === player), "and waits together");
    assert.ok(state.countdown > 1, "for a fresh countdown");
  } finally {
    state.queue = [];
    for (const player of [...match.players.keys()]) {
      player.getForcedLogoutTimer = () => ({ start() {} });
      player.requestLogout = () => {};
    }
    match.finish(false, "test over");
  }
});

// --- Void Knights' Reward Options ---------------------------------------------------------

const REWARD_INTERFACE = 243;
const CONFIRM_UID = (REWARD_INTERFACE << 16) | 6;
const POINTS_VARP = 261;

function rewardPlayer({ points = 1000, level = 99 } = {}) {
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const player = new Player(new PlayerSession({ kind: "test", isOpen: () => true, send: () => true }));
  player.setRegistered(true);
  const calls = [];
  player.getSession().sendClientPacket = (packet) => calls.push(["sendClientPacket", packet]);
  const sender = player.getPacketSender();
  for (const name of ["sendConfig", "sendInterface", "sendInterfaceFlagsRange", "sendExpDrop"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => {
      calls.push([name, ...args]);
      return send(...args);
    };
  }
  player.setLocation(new Location(2656, 2650, 0));
  for (const skill of Skill.values()) {
    player.getSkillManager().setMaxLevels(skill, level, false);
    player.getSkillManager().setCurrentLevel(skill, level, false);
  }
  player.setAttribute(Rewards.POINTS_ATTRIBUTE, points);
  return { player, calls };
}

function exchangeAndConfirm(player, option) {
  npcHandlers["Void Knight"].Exchange({ player });
  buttonHandlers.get(CONFIRM_UID)({ player, buttonId: CONFIRM_UID, slot: option });
}

test("Exchange opens the cache's reward interface with the points varp and Confirm transmitting", () => {
  const { player, calls } = rewardPlayer({ points: 123 });
  npcHandlers["Void Knight"].Exchange({ player });
  assert.equal(player.getInterfaceId(), REWARD_INTERFACE);
  assert.deepEqual(calls.find(([name, id]) => name === "sendConfig" && id === POINTS_VARP), ["sendConfig", POINTS_VARP, 123]);
  assert.deepEqual(calls.find(([name]) => name === "sendInterfaceFlagsRange"), ["sendInterfaceFlagsRange", CONFIRM_UID, 0, 31, 1 << 1]);
});

test("XP rewards: floor(level^2/600) x 35/32/18 per point, +1% for 10 and +10% for 100", () => {
  const { xpPerPoint } = Rewards._test;
  assert.equal(xpPerPoint(0, 25), 35);
  assert.equal(xpPerPoint(4, 25), 32);
  assert.equal(xpPerPoint(5, 25), 18);
  assert.equal(xpPerPoint(0, 99), 560);

  const { player } = rewardPlayer({ points: 200 });
  const before = player.getSkillManager().getExperience(Skill.ATTACK);
  exchangeAndConfirm(player, 2); // Attack XP (+10%): 100 points
  assert.equal(player.getSkillManager().getExperience(Skill.ATTACK) - before, 61600);
  assert.equal(Rewards.getPoints(player), 100);

  const low = rewardPlayer({ points: 20, level: 25 }).player;
  const prayer = low.getSkillManager().getExperience(Skill.PRAYER);
  exchangeAndConfirm(low, 19); // Prayer XP (+1%): 10 points at level 25 is 181.8 XP
  exchangeAndConfirm(low, 19);
  assert.equal(low.getSkillManager().getExperience(Skill.PRAYER) - prayer, 363, "the tenths are kept, 2 x 181.8");
  assert.equal(Rewards.getPoints(low), 0);
});

test("XP rewards and their displayed per-point values use the world's and player's multipliers", (t) => {
  const previous = GameConstants.EXPERIENCE_MULTIPLIER;
  t.after(() => { GameConstants.EXPERIENCE_MULTIPLIER = previous; });
  const message = (calls) => decodePluginMessagePayload(calls.filter(([name, packet]) => name === "sendClientPacket" && packet[0] === pluginOpcode).at(-1)[1].subarray(3));
  const pluginOpcode = api.core.encodePluginMessage("pest-control", {})[0];
  GameConstants.EXPERIENCE_MULTIPLIER = 100;
  for (const [option, skill, base] of [[0, Skill.ATTACK, 245], [3, Skill.STRENGTH, 245], [6, Skill.DEFENCE, 245],
    [9, Skill.RANGED, 224], [12, Skill.MAGIC, 224], [15, Skill.HITPOINTS, 245], [18, Skill.PRAYER, 126]]) {
    const { player, calls } = rewardPlayer({ points: 1, level: 65 });
    const before = player.getSkillManager().getExperience(skill);
    exchangeAndConfirm(player, option);
    assert.equal(player.getSkillManager().getExperience(skill) - before, base * 100, skill.getName());
    assert.equal(Rewards.getPoints(player), 0);
    assert.equal(message(calls).channel, "pest-control");
    assert.equal(message(calls).data.xpPerPoint[skill.getName()], base * 100);
    assert.ok(calls.findIndex(([name]) => name === "sendClientPacket") < calls.findIndex(([name]) => name === "sendInterface"), "send the displayed rewards before the client draws its rows");
  }
  const bulk = rewardPlayer({ points: 100, level: 65 });
  const bulkBefore = bulk.player.getSkillManager().getExperience(Skill.ATTACK);
  exchangeAndConfirm(bulk.player, 2);
  assert.equal(bulk.player.getSkillManager().getExperience(Skill.ATTACK) - bulkBefore, 2_695_000, "100-point bonus also receives the world multiplier");
  bulk.player.getDialogueManager().advance(); // Continue on the receipt reopens the shop with the new rates.
  const nextReward = Rewards._test.xpPerPoint(0, bulk.player.getSkillManager().getMaxLevel(Skill.ATTACK)) * 100;
  assert.equal(message(bulk.calls).data.xpPerPoint.Attack, nextReward, "level-ups refresh the next reward's displayed XP");
  GameConstants.EXPERIENCE_MULTIPLIER = 1.5;
  t.mock.method(PluginManager, "emitCanGainExperience", () => ({ allow: null, multiplier: 2 }));
  const { player, calls } = rewardPlayer({ points: 10, level: 25 });
  const before = player.getSkillManager().getExperience(Skill.PRAYER);
  exchangeAndConfirm(player, 19);
  assert.equal(player.getSkillManager().getExperience(Skill.PRAYER) - before, 545);
  assert.equal(calls.find(([name]) => name === "sendExpDrop")[2], 545.4, "10-point bonus and tenths survive both multipliers");
  assert.equal(message(calls).data.xpPerPoint.Prayer, 54);
});

test("XP rewards refuse skills under 25 and rewards the player cannot afford", () => {
  const { player } = rewardPlayer({ points: 50, level: 24 });
  exchangeAndConfirm(player, 0);
  assert.equal(Rewards.getPoints(player), 50);
  const rich = rewardPlayer({ points: 50 }).player;
  exchangeAndConfirm(rich, 5); // 100 points
  assert.equal(Rewards.getPoints(rich), 50);
});

test("XP rewards preserve points while the ordinary lockxp command has locked experience", () => {
  const commands = new Map();
  require("../plugins/commands/PlayerCommands.plugin").register({
    core: { PlayerRights: require("../dist/game/model/rights/PlayerRights").PlayerRights },
    onInterfaceActionButton() {},
    getWorld() {}, getItemOnGroundManager() {}, getCombatFactory() {}, getPlayerPunishment() {}, persistAttribute() {},
    registerCommand: (name, handler) => commands.set(name, handler),
  });
  const { player, calls } = rewardPlayer({ points: 100 });
  const before = player.getSkillManager().getExperience(Skill.ATTACK);
  commands.get("lockxp")({ player });
  exchangeAndConfirm(player, 2);
  assert.equal(Rewards.getPoints(player), 100);
  assert.equal(player.getSkillManager().getExperience(Skill.ATTACK), before);
  assert.equal(calls.some(([name]) => name === "sendExpDrop"), false);
  commands.get("lockxp")({ player });
  exchangeAndConfirm(player, 2);
  assert.equal(Rewards.getPoints(player), 0);
  assert.equal(player.getSkillManager().getExperience(Skill.ATTACK) - before, 61600);
});

test("packs: herbs and minerals noted, seeds three rolls on the 1,061 table", () => {
  const { player } = rewardPlayer({ points: 60 });
  const inventory = player.getInventory();
  const noted = (id) => ItemDefinition.forId(id).getNoteId();
  exchangeAndConfirm(player, 22); // Mineral pack, 15 points
  assert.equal(inventory.getAmount(noted(ItemIdentifiers.COAL)), 25);
  assert.equal(inventory.getAmount(noted(ItemIdentifiers.IRON_ORE)), 18);
  exchangeAndConfirm(player, 21); // Herb pack, 30 points
  for (const [herb, min, max] of [[ItemIdentifiers.GRIMY_RANARR_WEED, 2, 3], [ItemIdentifiers.GRIMY_KWUARM, 1, 5]]) {
    const amount = inventory.getAmount(noted(herb));
    assert.ok(amount >= min && amount <= max, `herb ${herb}: ${amount}`);
  }
  exchangeAndConfirm(player, 23); // Seed pack, 15 points
  assert.equal(Rewards.getPoints(player), 0);
  const table = Rewards._test.seedTable();
  assert.equal(table.reduce((sum, [, , weight]) => sum + weight, 0) / 2, 1061);
  const seeds = table.reduce((sum, [id, amount]) => sum + inventory.getAmount(id) / amount, 0);
  assert.equal(seeds, 3);
});

test("void equipment needs 42 combat stats and 22 Prayer; Confirm does nothing once the interface closes", () => {
  const weak = rewardPlayer({ points: 250, level: 41 }).player;
  exchangeAndConfirm(weak, 25); // Void Knight Top
  assert.equal(weak.getInventory().getAmount(ItemIdentifiers.VOID_KNIGHT_TOP), 0);
  assert.equal(Rewards.getPoints(weak), 250);

  const { player } = rewardPlayer({ points: 260 });
  exchangeAndConfirm(player, 25);
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.VOID_KNIGHT_TOP), 1);
  assert.equal(Rewards.getPoints(player), 10);
  player.setInterfaceId(-1);
  buttonHandlers.get(CONFIRM_UID)({ player, buttonId: CONFIRM_UID, slot: 31 });
  assert.equal(Rewards.getPoints(player), 10, "no seal without the interface open");
});

test("a defiler's and a torcher's shots hit as they land, scaled by distance (#1862)", () => {
  const { DefilerCombatMethod, TorcherCombatMethod } = plugin._test;
  const { Projectile, DamageFormulas, AccuracyFormulasDpsCalc } = api.core;
  const originalCreate = Projectile.createProjectile;
  const originalBounds = DamageFormulas.sourceHitBounds;
  const originalAccuracy = AccuracyFormulasDpsCalc.rollAccuracy;
  AccuracyFormulasDpsCalc.rollAccuracy = () => false;
  const sent = [];
  Projectile.createProjectile = (_source, _victim, id, delay, end) => ({ sendProjectile: () => sent.push({ id, delay, end }) });
  DamageFormulas.sourceHitBounds = () => ({ minimum: 0, maximum: 0 });
  try {
    for (const [Method, id, perTile] of [[DefilerCombatMethod, 656, 5], [TorcherCombatMethod, 647, 10]]) {
      for (const tiles of [1, 6]) {
        const mobile = (x) => ({
          isPlayer: () => false, isNpc: () => true, isRegistered: () => true, getHitpoints: () => 50,
          getLocation: () => new Location(2656 + x, 2600, 0), getSize: () => 1, getAttackAnim: () => -1,
        });
        const pest = mobile(0);
        const target = mobile(tiles);
        const method = new Method();
        sent.length = 0;
        method.start(pest, target);
        const end = 67 + perTile * tiles;
        assert.deepEqual(sent, [{ id, delay: 62, end }], `${id} at ${tiles} tiles`);
        assert.equal(method.hits(pest, target)[0].getDelay(), Projectile.ticksToLand(end), `${id} at ${tiles} tiles`);
      }
    }
  } finally {
    Projectile.createProjectile = originalCreate;
    DamageFormulas.sourceHitBounds = originalBounds;
    AccuracyFormulasDpsCalc.rollAccuracy = originalAccuracy;
  }
});
