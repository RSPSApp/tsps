// Run after `yarn build`: node --test tests/league-flow-state-smelting.test.cjs
//
// Flow State at a furnace (Wiki: smelting ores and making cannonballs every 2 ticks). The real plugins on a league
// world, real players and World.process: the relic is the player's own pick, answered by its own plugin.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameConstants } = require("../dist/game/GameConstants");
const Smithing = require("../plugins/skills/smithing/Core.Smithing");
const Data = require("../plugins/skills/smithing/Data.Smithing");
const Smelting = require("../plugins/skills/smithing/Smelting.Smithing");
const Cannonballs = require("../plugins/skills/smithing/Cannonballs.Smithing");

const DEMONIC_PACTS = 6;
const FLOW_STATE = { 6: 1 };
const FURNACE = 16469;
let core, I, next = 0;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

function smith(t, relics, items) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), player = new Player(session);
  session.setPlayer(player);
  player.setUsername(`flow${next++}`);
  player.setProfile("league");
  player.setAttribute("bot-skip-persistence", true);
  player.setAttribute("league:type", DEMONIC_PACTS);
  player.setAttribute("league:relics", relics);
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  core.World.getPlayers().add(player);
  player.setNeedsPlacement(false);
  PluginManager.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false, profile: "league" });
  for (const [id, amount] of items) player.getInventory().adds(id, amount);
  t.after(() => {
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    core.TaskManager.cancelTasks(player);
  });
  return player;
}

const held = (player, id) => player.getInventory().getAmount(id);
const experience = (player) => player.getSkillManager().getExperience(core.Skill.SMITHING);
const smelt = (player, barId, amount) =>
  assert.ok(Smelting.startSmelting(player, Data.SMELTING_RECIPES.find((recipe) => recipe.barId === barId), amount, FURNACE));

/** The ticks on which the player's `itemId` grew. */
function madeOn(player, itemId, ticks, onTick) {
  const at = [];
  for (let tick = 1; tick <= ticks; tick++) {
    const had = held(player, itemId);
    core.World.process();
    if (held(player, itemId) > had) at.push(tick);
    onTick?.(tick);
  }
  return at;
}

test("a bar takes 2 ticks with Flow State and 5 without, with its ore and experience once each", (t) => {
  for (const [relics, ticks] of [[FLOW_STATE, [2, 4, 6, 8]], [{}, [5, 10, 15, 20]]]) {
    const player = smith(t, relics, [[I.IRON_ORE, 4], [I.COAL, 8]]);
    const single = smith(t, relics, [[I.IRON_ORE, 1], [I.COAL, 2]]);
    const [start, one] = [experience(player), experience(single)];
    smelt(player, I.STEEL_BAR, 4);
    smelt(single, I.STEEL_BAR, 1);
    assert.deepEqual(madeOn(player, I.STEEL_BAR, 24), ticks);
    assert.deepEqual([I.IRON_ORE, I.COAL, I.STEEL_BAR].map((id) => held(player, id)), [0, 0, 4]);
    assert.ok(Math.abs(experience(player) - start - 4 * (experience(single) - one)) <= 4, "four bars' experience");
  }
});

test("cannonballs take 2 ticks a bar with Flow State, at the Ancient Furnace too", (t) => {
  t.mock.method(Smithing, "questComplete", () => true);
  const ancient = core.CacheDefinitions.getLocId("grimstone_furnace");
  for (const [relics, furnaceId, ticks] of [
    [FLOW_STATE, FURNACE, [2, 4, 6]], [FLOW_STATE, ancient, [2, 4, 6]], [{}, FURNACE, [9, 19, 29]], [{}, ancient, [5, 10, 15]],
  ]) {
    const player = smith(t, relics, [[I.STEEL_BAR, 3], [I.AMMO_MOULD, 1]]);
    const sender = player.getPacketSender();
    let menu;
    sender.sendCreationMenu = (value) => ((menu = value), sender);
    Cannonballs.useOnFurnace({ player, itemId: I.STEEL_BAR, objectId: furnaceId });
    const ball = Data.cannonballs().find((entry) => entry.barId === I.STEEL_BAR).ballId;
    menu.execute(ball, 3);
    assert.deepEqual(madeOn(player, ball, 32), ticks);
    assert.deepEqual([held(player, I.STEEL_BAR), held(player, ball)], [0, 12]);
  }
});

test("walking off, starting again or logging out in the middle of a bar loses and repeats nothing", (t) => {
  const stops = {
    walk: (player) => player.moveTo(player.getLocation().transform(0, 2)),
    logout: (player) => player.requestLogout(),
    again: (player) => smelt(player, I.GOLD_BAR, 5),
  };
  for (const [how, stop] of Object.entries(stops)) for (const at of [1, 2, 3]) {
    const player = smith(t, FLOW_STATE, [[I.GOLD_ORE, 5]]);
    const reference = smith(t, FLOW_STATE, [[I.GOLD_ORE, 1]]);
    const [start, one] = [experience(player), experience(reference)];
    smelt(reference, I.GOLD_BAR, 1);
    smelt(player, I.GOLD_BAR, 5);
    madeOn(player, I.GOLD_BAR, 16, (tick) => tick === at && stop(player));
    const bars = held(player, I.GOLD_BAR);
    assert.equal(bars + held(player, I.GOLD_ORE), 5, `${how} after tick ${at}`);
    if (how === "again") assert.equal(bars, 5);
    else assert.ok(bars < 5, `${how} after tick ${at} ends it`);
    assert.ok(Math.abs(experience(player) - start - bars * (experience(reference) - one)) <= 5, `${how} after tick ${at}: a bar's experience each`);
  }
});
