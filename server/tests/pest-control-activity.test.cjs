// Run after `yarn build`: node --test tests/pest-control-activity.test.cjs
// The activity counter's scale and timing follow RSProx captures; reaching zero permanently
// removes reward eligibility and leaves the live counter at zero for the rest of the match.
"use strict";
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { World } = require("../dist/game/World");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const plugin = require("../plugins/minigames/PestControl.plugin");
const Rewards = require("../plugins/minigames/pestcontrol/Rewards.PestControl");

const api = {
  core: PluginManager.getCoreApi(),
  registerShopCurrency() {},
  emitCustomEvent() {},
  registerDefinitionSource() {},
  registerNpcCombatMethodProvider() {},
  onServerStartup() {},
  getAreaManager: () => ({ areas: [] }),
  getObjectManager: () => ObjectManager,
  getRegionManager: () => RegionManager,
  getWorld: () => World,
  onPlayerLogin() {},
  onItemAction() {},
  persistAttribute() {},
  onObjectInteraction() {},
  onNpcInteraction() {},
  onItemOnNpc() {},
  onInterfaceActionButton() {},
  onCustomEvent() {},
  onCanAttack() {},
  onPlayerDealtDamage() {},
  onNpcDeath() {},
  onPlayerBeforeDeath() {},
  onPlayerDeath() {},
  onShouldDropItemsOnDeath() {},
  onCanTeleport() {},
  onSpellDisabled() {},
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  RegionManager.loadMapFiles(2656, 2592);
  plugin.register(api);
});

function startMatch() {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "novice");
  const player = new Player(null);
  const sent = [];
  const sender = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]); return sender; } });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => sent.push(["sendMessage", text]);
  player.setLocation(boat.waitingLocation.clone());
  const match = new plugin._test.PestControlMatch(boat, [player], () => {});
  return { player, match, sent };
}

function tick(match) {
  match.lastCycle = Symbol("advance one match tick");
  match.processOnce();
}

test("activity starts at 25, decays on ticks 27 and 30, and caps at 50", () => {
  const { player, match } = startMatch();
  try {
    const state = match.players.get(player);
    assert.equal(state.activity, 25, "captured starting value");

    match.elapsedTicks = 25;
    tick(match);
    assert.equal(match.elapsedTicks, 26);
    assert.equal(state.activity, 25, "no decay before tick 27");
    tick(match);
    assert.equal(match.elapsedTicks, 27);
    assert.equal(state.activity, 24, "first decay at tick 27");
    tick(match);
    tick(match);
    assert.equal(match.elapsedTicks, 29);
    assert.equal(state.activity, 24, "no decay at ticks 28 or 29");
    tick(match);
    assert.equal(match.elapsedTicks, 30);
    assert.equal(state.activity, 23, "next decay at tick 30");

    state.activity = 49;
    const portal = match.portals.values().next().value.npc;
    match.handleDamage(player, portal, 100);
    assert.equal(state.activity, 50, "damage cannot exceed the captured cap");
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

test("activity stays at zero after damage and repairs, and a win awards no commendations", () => {
  const { player, match, sent } = startMatch();
  try {
    const state = match.players.get(player);
    state.activity = 1;
    match.elapsedTicks = 26;
    tick(match);
    assert.equal(state.activity, 0, "tick 27 empties the counter");
    assert.equal(state.rewardEligible, false, "zero forfeits eligibility");

    const portal = match.portals.values().next().value.npc;
    match.handleDamage(player, portal, 10);
    assert.equal(state.activity, 0, "later damage does not refill the counter");

    const barricade = [...match.structures.values()].find((entry) => entry.kind === "barricade");
    barricade.damage = 1;
    match.replaceStructure(barricade);
    player.getInventory().resetItems();
    player.getInventory().adds(ItemIdentifiers.HAMMER, 1);
    player.getInventory().adds(ItemIdentifiers.LOGS, 1);
    assert.equal(match.handleObject(player, barricade.object, 3), true, "the repair still succeeds");
    assert.equal(state.activity, 0, "a later repair does not refill the counter");

    match.finish(true, "test win");
    assert.equal(Rewards.getPoints(player), 0, "the win awards no commendations");
    assert.equal(
      player.getDialogueManager().getCurrent()?.getText(),
      "The knights noticed your lack of zeal in that battle and have not presented you with any points."
    );
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

test("a won game says the Void Knight's lowest hitpoints (a league's veteran 150 task)", () => {
  const { player, match } = startMatch();
  const events = [], emit = api.emitCustomEvent;
  api.emitCustomEvent = (name, payload) => { if (name === "pest-control:won") events.push(payload); };
  try {
    const state = match.players.get(player);
    state.activity = 100;
    state.rewardEligible = true;
    const top = match.knight.getHitpoints();
    tick(match);
    match.knight.setHitpoints(top - 40);
    tick(match);
    match.knight.setHitpoints(top);
    tick(match);
    match.finish(true, "test win");
    assert.deepEqual(events.map((e) => e.knightLowest), [top - 40]);
  } finally {
    api.emitCustomEvent = emit;
    if (!match.ended) match.finish(false, "test over");
  }
});

test("a portal's 50-hitpoint heal does not hide a dip in the same tick from the lowest", () => {
  const { player, match } = startMatch();
  const events = [], emit = api.emitCustomEvent;
  api.emitCustomEvent = (name, payload) => { if (name === "pest-control:won") events.push(payload); };
  try {
    match.players.get(player).rewardEligible = true;
    tick(match);
    match.knight.setHitpoints(140);
    match.handleNpcDeath([...match.portalByNpc.keys()][0]);
    tick(match);
    assert.ok(match.knight.getHitpoints() > 140, "the portal healed the Knight");
    match.finish(true, "test win");
    assert.deepEqual(events.map((e) => e.knightLowest), [140]);
  } finally {
    api.emitCustomEvent = emit;
    if (!match.ended) match.finish(false, "test over");
  }
});
