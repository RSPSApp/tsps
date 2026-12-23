// Run after `yarn build`: node --test tests/reanimation-places.test.cjs
// Where an ensouled head can be reanimated (docs/arceuus-reanimation.md): near where its monster dropped it, or by the
// Dark Altar. Every plugin loaded, the kills' own drop code, real Players, ground items, bank and trade.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("reanimation-places");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { ArceuusItemSpells: Spells } = require("../dist/game/content/combat/magic/ArceuusItemSpells");
const { REFUSAL, DROPPED_AT } = require("../plugins/skills/reanimation/Heads.Reanimation");
const Drops = require("../plugins/npcs/NpcDrops.plugin");

const DIED = [3247, 3248];
const ALTAR = [1706, 3880];
let core, FRESH, PLAIN, next = 9850;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.RegionManager.init();
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  Drops.__internals.loadDrops();
  FRESH = core.CacheDefinitions.getObjId("arceuus_corpse_goblin_initial");
  PLAIN = core.CacheDefinitions.getObjId("arceuus_corpse_goblin");
});

function actor(t, at = DIED) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("places" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  const lines = [];
  t.mock.method(player.getPacketSender(), "sendMessage", (line) => { lines.push(line); return player.getPacketSender(); });
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevels(core.Skill.MAGIC, 99, false);
  player.setSpellbook(core.MagicSpellbook.ARCEUUS);
  player.getInventory().adds(core.ItemIdentifiers.BODY_RUNE, 1000).adds(core.ItemIdentifiers.NATURE_RUNE, 1000);
  const client = { player, lines, inv: player.getInventory() };
  stand(client, at);
  return client;
}

function stand({ player }, [x, y]) {
  core.RegionManager.loadMapFiles(x, y, true);
  player.setLocation(new core.Location(x, y, 0));
}

/** A goblin head from `npcId`'s kill, landed by the drop code at `at`; returns the pile. */
function dropped(t, { player }, at = DIED, npcId = core.NpcIdentifiers.GOBLIN) {
  const before = new Set(World.getItems());
  PM.emitCustomEvent("npc-drops:place", { player, npcId, drops: [{ itemId: PLAIN, amount: 1 }], location: new core.Location(...at, 0) });
  const [pile] = [...World.getItems()].filter((item) => !before.has(item));
  t.after(() => ItemOnGroundManager.deregister(pile));
  return pile;
}

const take = ({ player }, pile) => assert.equal(ItemOnGroundManager.transferToInventory(player, pile), 1);
const heads = ({ inv }) => inv.getValidItems().map((item) => item.getId()).filter((id) => [FRESH, PLAIN].includes(id));

/** Casts on the first head carried; whether it was allowed. The creature is not awaited. */
function casts(client) {
  const { player, inv, lines } = client;
  const slot = inv.getItems().findIndex((item) => [FRESH, PLAIN].includes(item.getId()));
  const [count, runes] = [heads(client).length, inv.getAmount(core.ItemIdentifiers.BODY_RUNE)];
  lines.length = 0;
  Spells.castOnItem(player, Spells.BASIC_REANIMATION, inv.getItems()[slot].getId(), slot);
  if (heads(client).length < count) return true;
  assert.deepEqual(lines, [REFUSAL]);
  assert.equal(inv.getAmount(core.ItemIdentifiers.BODY_RUNE), runes, "nothing spent");
  return false;
}

test("a monster's head falls in its fresh form, a boss's plain, as recorded", (t) => {
  const client = actor(t);
  const pile = dropped(t, client);
  assert.equal(pile.getItem().getId(), FRESH);
  assert.equal(pile.despawnDelay, 200);
  for (const boss of ["OBOR", "BRYOPHYTA", "DAGANNOTH_REX", "KALPHITE_QUEEN_3"]) {
    assert.equal(dropped(t, client, DIED, core.NpcIdentifiers[boss]).getItem().getId(), PLAIN, boss);
  }
});

// The drop code every ordinary kill runs (dropFor), not the `npc-drops:place` event the other tests land heads with.
test("an ordinary kill lands the fresh head with its tile, a boss's the plain one", (t) => {
  const client = actor(t);
  t.mock.method(Math, "random", () => 0); // every tertiary roll, a goblin's head too, comes up
  const kill = (name, npcId) => {
    const before = new Set(World.getItems());
    const definition = { getName: () => name };
    const npc = {
      getLocation: () => new core.Location(...DIED, 0), getDefinition: () => definition, getCurrentDefinition: () => definition,
      getId: () => npcId, getAttribute: () => undefined,
    };
    Drops.__internals.dropFor(client.player, npc, npcId, new core.Location(...DIED, 0));
    const piles = [...World.getItems()].filter((item) => !before.has(item));
    t.after(() => piles.forEach((pile) => ItemOnGroundManager.deregister(pile)));
    return piles.map((pile) => pile.getItem()).filter((item) => /^ensouled .+ head$/i.test(item.getDefinition().getName()) && !item.getDefinition().isNoted());
  };
  const goblin = kill("Goblin", core.NpcIdentifiers.GOBLIN);
  assert.deepEqual(goblin.map((item) => item.getId()), [FRESH], "a goblin's head is the fresh one");
  assert.deepEqual(goblin[0].getMeta(), { [DROPPED_AT]: { x: DIED[0], y: DIED[1] } });
  for (const [name, id] of [["Dagannoth Rex", core.NpcIdentifiers.DAGANNOTH_REX], ["Kalphite Queen", core.NpcIdentifiers.KALPHITE_QUEEN_3]]) {
    const heads = kill(name, id);
    assert.ok(heads.length > 0 && heads.every((item) => !item.getMeta() && core.CacheDefinitions.getObjId("arceuus_corpse_" + item.getDefinition().getName().toLowerCase().split(" ")[1]) === item.getId()), `${name}: the plain head`);
  }
});
test("a fresh head can be reanimated up to 15 tiles from where it dropped, then only by the Dark Altar", (t) => {
  const client = actor(t);
  take(client, dropped(t, client));
  stand(client, [DIED[0] + 16, DIED[1]]);
  assert.equal(casts(client), false, "16 tiles east");
  stand(client, [DIED[0], DIED[1] - 16]);
  assert.equal(casts(client), false, "16 tiles south");
  // It goes with the head through a save.
  const [slot, held] = [...client.inv.getItems().entries()].find(([, item]) => item.getId() === FRESH);
  client.inv.setItem(slot, new core.Item(FRESH, 1, JSON.parse(JSON.stringify(held.getMeta()))));
  stand(client, [DIED[0] - 15, DIED[1] + 15]);
  assert.equal(casts(client), true, "15 tiles each way");

  const other = actor(t);
  take(other, dropped(t, other));
  stand(other, ALTAR);
  assert.equal(casts(other), true, "by the altar");
});

test("a plain head, or a fresh one without a place, can be reanimated by the Dark Altar only", (t) => {
  for (const id of [PLAIN, FRESH]) {
    const client = actor(t);
    client.inv.adds(id, 1);
    assert.equal(casts(client), false);
    stand(client, [1663, 3880]);
    assert.equal(casts(client), false, "a tile west of its range");
    stand(client, ALTAR);
    assert.equal(casts(client), true);
  }
});

test("the head the spell is cast on is the one used up", (t) => {
  const client = actor(t);
  take(client, dropped(t, client, [3300, 3300]));
  take(client, dropped(t, client));
  const [far, near] = [...client.inv.getItems().entries()].filter(([, item]) => item.getId() === FRESH).map(([slot]) => slot);
  Spells.castOnItem(client.player, Spells.BASIC_REANIMATION, FRESH, near);
  assert.deepEqual([client.inv.getItems()[far].getId(), client.inv.getItems()[near].getId()], [FRESH, -1]);
});

test("banked heads are one stack of the plain one, from anywhere", (t) => {
  const client = actor(t);
  for (const at of [DIED, [3300, 3300], DIED]) take(client, dropped(t, client, at));
  client.inv.adds(PLAIN, 1);
  const { Bank } = core;
  const slot = client.inv.getSlotForItemId(FRESH);
  Bank.deposit(client.player, FRESH, slot, 2, true);
  assert.deepEqual(heads(client), [FRESH, PLAIN]);
  Bank.depositItems(client.player, client.inv, true);
  const banked = client.player.getBanks().filter(Boolean).flatMap((bank) => bank.getValidItems())
    .filter((item) => [FRESH, PLAIN].includes(item.getId())).map((item) => [item.getId(), item.getAmount(), item.getMeta()]);
  assert.deepEqual(banked, [[PLAIN, 4, null]]);
});

test("a head offered in a trade, taken back or not, is the plain one", (t) => {
  const [client, partner] = [actor(t), actor(t)];
  take(client, dropped(t, client));
  const { player } = client;
  const { Trading } = require("../dist/game/content/Trading");
  const { PlayerStatus } = require("../dist/game/model/PlayerStatus");
  for (const [one, two] of [[player, partner.player], [partner.player, player]]) {
    one.setStatus(PlayerStatus.TRADING);
    one.setInterfaceId(Trading.OFFER_INTERFACE);
    one.getTrading().interact = two;
    one.getTrading().state = core.TradeState.TRADE_SCREEN;
  }
  const trade = player.getTrading();
  trade.handleItem(FRESH, 1, client.inv.getSlotForItemId(FRESH), client.inv, trade.getContainer());
  assert.deepEqual(trade.getContainer().getValidItems().map((item) => [item.getId(), item.getMeta()]), [[PLAIN, null]]);
  trade.handleItem(PLAIN, 1, 0, trade.getContainer(), client.inv);
  assert.deepEqual(heads(client), [PLAIN]);
  assert.equal(casts(client), false);
});

test("a fresh head lost to a player drops as the plain one", (t) => {
  const { player } = actor(t);
  const query = { player, killer: null, item: new core.Item(FRESH, 1), components: [] };
  PM.emitCustomEvent("player-death:components", query);
  assert.deepEqual(query.components.map((item) => item.getId()), [PLAIN]);
});
