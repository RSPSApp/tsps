// Run after `yarn build`: node --test tests/deadman-skull-store-off.test.cjs
//
// An ordinary world (DeadmanMode:enabled off, the default) is unchanged by the Skull Store: no skull at login, the item does nothing,
// no Skull Point balance, no sigil sell-back, and the Omnishop's sale rules for other shops are the cache's own.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
before(async () => {
  PluginManager.pluginConfigCache = {};
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

test("on an ordinary world there is no skull, no points and no sell-back", (t) => {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setIndex(9390);
  player.setUsername("skulloff");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3234, 3222, 0));
  t.after(() => player.setRegistered(false));
  PluginManager.emitPlayerLogin({ player, username: "skulloff", isNewAccount: false, profile: "main" });
  assert.equal(player.getInventory().getAmount(33065), 0, "no skull given");
  PluginManager.emitCustomEvent("deadman:skull-points", { player, amount: 500, source: "test" });
  const query = { player, balance: null };
  PluginManager.emitCustomEvent("deadman:skull-points-balance", query);
  assert.equal(query.balance, null, "nobody keeps a balance");
  const sell = { player, shop: "deadman_skull_shop", stock: "x", itemId: 28490, cancel: false, sellable: false, refund: null };
  PluginManager.emitCustomEvent("omnishop:can-sell", sell);
  assert.equal(sell.sellable, false, "nothing sells a sigil back");
  const currency = { player, shop: "deadman_skull_shop", currency: core.CacheDefinitions.getDbRowId("omnishop_currency_deadman_skull_points"), itemId: -1, balance: null, set: null };
  PluginManager.emitCustomEvent("omnishop:currency", currency);
  assert.equal(currency.set, null, "no Skull Point wallet");
  assert.equal(player.getAttribute("deadman:skull-points-earned"), undefined);
});

test("another omnishop's sale rules are the cache's: a non-sellable row stays refused", () => {
  const request = { player: null, shop: "cw_shop_data", stock: "x", itemId: 1, cancel: false, sellable: false, refund: null };
  PluginManager.emitCustomEvent("omnishop:can-sell", request);
  assert.equal(request.sellable, false);
  assert.equal(request.refund, null);
});

test("on an ordinary world levelling, caskets, diary tasks and log slots earn no Skull Points", (t) => {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setIndex(9391);
  player.setUsername("pointsoff");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  t.after(() => player.setRegistered(false));
  PluginManager.emitPlayerLevelUp({ player, skill: core.Skill.MINING, oldLevel: 98, newLevel: 99 });
  PluginManager.emitCustomEvent("treasure-trails:casket-opened", { player, tier: "master" });
  PluginManager.emitCustomEvent("diary:task", { player, diary: "varrock", task: "steal-from-the-tea-stall-in-varrock" });
  PluginManager.emitNpcDeath({ npc: { getCurrentDefinition: () => ({ getName: () => "Zulrah" }) }, killer: player });
  for (const key of ["deadman:skull-bosses", "deadman:skull-points-earned", "deadman:skull-levels", "deadman:skull-clue-tiers"]) assert.equal(player.getAttribute(key), undefined, key);
});
