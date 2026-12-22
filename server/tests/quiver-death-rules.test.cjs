// Run after `yarn build`: node --test tests/quiver-death-rules.test.cjs
// PvP deaths and the items plugins pay the killer for (Dizana's quiver, breakable items, the looting bag, the ring of
// wealth (i)): a death that keeps everything (an owner's or a developer's) keeps them as they are, with nothing for the
// killer, and only a player's own quiver pays coins. What each quiver breaks or mangles into, what the killer gets and
// what Perdu repairs it to follow the Wiki (Dizana's quiver, Blessed Dizana's quiver, (broken), (mangled), (l)). Real engine: every plugin loaded, real players in the Wilderness,
// the real PlayerDeathTask.dropItems and the defeated hooks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { CHARGE_META } = require("../plugins/items/DizanasQuiver.plugin");

const LUMBRIDGE = [3222, 3230];
const SHALLOW = [3100, 3600]; // level 11
const DEEP = [3100, 3750]; // level 30
const QUIVER_AMMO = "dizanas-quiver";

let core, I;
let next = 9900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, tile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("qdr" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...tile, 0));
  p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

/**
 * A skulled victim holding `items` (and 500 stored dragon arrows) is killed at `tile`, by a player unless `byPlayer` is
 * false: what it has afterwards, and what falls on the floor or goes to the killer.
 */
function die(t, tile, items, { rights = null, byPlayer = true, skulled = true, mode = null } = {}) {
  const victim = actor(t, tile), killer = byPlayer ? actor(t, tile) : null;
  if (rights) victim.setRights(rights);
  if (mode) victim.setAttribute("ironman:mode", mode);
  items.forEach((item, slot) => victim.getInventory().setItem(slot, item));
  victim.setAttribute(QUIVER_AMMO, { id: I.DRAGON_ARROW, amount: 500 });
  if (skulled) core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const loot = [];
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (_owner, item) => { loot.push([item.getId(), item.getAmount()]); });
  PlayerDeathTask.returnKeptItems(victim, PlayerDeathTask.dropItems(victim, killer, victim.getLocation()));
  PM.emitPlayerDefeated(killer, victim);
  mock.mock.restore();
  const coins = killer?.getInventory().getAmount(I.COINS) ?? 0;
  if (coins > 0) loot.push([I.COINS, coins]);
  return { victim, held: victim.getInventory().getValidItems(), ammo: victim.getAttribute(QUIVER_AMMO) ?? null, loot };
}

const ids = (items) => items.map((item) => item.getId()).sort((a, b) => a - b);
const AMMO = () => ({ id: I.DRAGON_ARROW, amount: 500 });

test("a death that keeps everything keeps the quiver, breakable items, looting bag and ring imbue as they are", (t) => {
  const LootingBag = require("../plugins/items/LootingBag.plugin")._test;
  for (const rights of [core.PlayerRights.OWNER, core.PlayerRights.DEVELOPER]) {
    for (const tile of [SHALLOW, DEEP]) {
      const quiver = new core.Item(I.DIZANAS_QUIVER, 1);
      quiver.setMetaValue(CHARGE_META, 1000);
      const bag = new core.Item(I.LOOTING_BAG_2, 1);
      assert.equal(LootingBag.store(bag, new core.Item(I.ABYSSAL_WHIP, 1)), 1);
      const items = [quiver, bag, ...[I.DIZANAS_MAX_CAPE, I.INFERNAL_CAPE, I.FIRE_CAPE, I.RING_OF_WEALTH_I_].map((id) => new core.Item(id, 1))];
      const before = ids(items);
      const { held, ammo, loot } = die(t, tile, items, { rights });
      assert.deepEqual(ids(held), before);
      assert.equal(held.find((item) => item.getId() === I.DIZANAS_QUIVER).getMetaValue(CHARGE_META), 1000);
      const contents = [];
      PM.emitCustomEvent("storage:contents", { item: held.find((item) => item.getId() === I.LOOTING_BAG_2), contents });
      assert.deepEqual(contents, [{ id: I.ABYSSAL_WHIP, amount: 1 }]);
      assert.deepEqual([ammo, loot], [AMMO(), []]);
    }
  }
});

test("a preset copy of the quiver pays no coins; the player's own stored ammo drops as usual", (t) => {
  for (const tile of [SHALLOW, DEEP]) {
    for (const id of [I.DIZANAS_QUIVER, I.DIZANAS_QUIVER_L_, I.BLESSED_DIZANAS_QUIVER, I.BLESSED_DIZANAS_QUIVER_L_]) {
      const copy = new core.Item(id, 1);
      for (const meta of ["UNTRADEABLE_META", "UNBANKABLE_META", "PRESET_META"]) copy.setMetaValue(core.Item[meta], true);
      const { held, ammo, loot } = die(t, tile, [copy]);
      const locked = id === I.DIZANAS_QUIVER_L_ || id === I.BLESSED_DIZANAS_QUIVER_L_;
      assert.deepEqual([held.length, ammo], [0, null]);
      assert.deepEqual(loot, tile === DEEP && locked ? [] : [[I.DRAGON_ARROW, 500]]);
    }
  }
});

test("an unprotected quiver breaks, is mangled or is destroyed by its kind, and Perdu repairs it", (t) => {
  const Common = require("../plugins/items/brokenitems/Common.BrokenItems");
  const arrows = [I.DRAGON_ARROW, 500];
  // [quiver, level 11: becomes, coins; level 30: becomes, coins; repaired]
  for (const [id, broken, cost, deep, deepCoins, repaired] of [
    [I.DIZANAS_QUIVER_UNCHARGED_, I.DIZANAS_QUIVER_BROKEN_, 270_000, null, 9_600, I.DIZANAS_QUIVER_UNCHARGED_],
    [I.DIZANAS_QUIVER, I.DIZANAS_QUIVER_BROKEN_, 270_000, null, 9_600, I.DIZANAS_QUIVER_UNCHARGED_],
    [I.BLESSED_DIZANAS_QUIVER, I.BLESSED_DIZANAS_QUIVER_BROKEN_, 400_000, null, 9_600, I.BLESSED_DIZANAS_QUIVER],
    [I.DIZANAS_QUIVER_L_UNCHARGED_, I.DIZANAS_QUIVER_L_BROKEN_, 270_000, I.DIZANAS_QUIVER_L_MANGLED_, 500_000, I.DIZANAS_QUIVER_L_UNCHARGED_],
    [I.DIZANAS_QUIVER_L_, I.DIZANAS_QUIVER_L_BROKEN_, 270_000, I.DIZANAS_QUIVER_L_MANGLED_, 500_000, I.DIZANAS_QUIVER_L_UNCHARGED_],
    [I.BLESSED_DIZANAS_QUIVER_L_, I.BLESSED_DIZANAS_QUIVER_L_BROKEN_, 400_000, I.BLESSED_DIZANAS_QUIVER_L_MANGLED_, 500_000, I.BLESSED_DIZANAS_QUIVER_L_],
  ]) {
    const name = core.CacheDefinitions.getItem(id).name;
    const shallow = die(t, SHALLOW, [new core.Item(id, 1)]);
    assert.deepEqual([ids(shallow.held), shallow.ammo], [[broken], null], `${name}, level 11`);
    assert.deepEqual(shallow.loot, [[I.COINS, cost], arrows], `${name}, level 11`);
    assert.equal(Common.repairFee(broken), cost, "the killer gets what Perdu charges");
    assert.equal(Common.lookup(broken).form.repairsTo, repaired);
    for (const [wildernessLevel, coins] of [[11, cost], [30, deepCoins]]) {
      const query = { item: new core.Item(id, 1), wildernessLevel, cost: null };
      PM.emitCustomEvent("broken-items:death-cost", query);
      assert.equal(query.cost, coins, `${name}: the Items Kept on Death screen counts what the killer gets`);
    }
    const above = die(t, DEEP, [new core.Item(id, 1)]);
    assert.deepEqual([ids(above.held), above.ammo], [deep ? [deep] : [], null], `${name}, level 30`);
    // A locked quiver's ammo is lost above level 20, not dropped.
    assert.deepEqual(above.loot, deep ? [[I.COINS, deepCoins]] : [[I.COINS, deepCoins], arrows], `${name}, level 30`);
    if (deep) {
      assert.equal(Common.repairFee(deep), 500_000);
      assert.equal(Common.lookup(deep).form.repairsTo, repaired);
    }
  }
});

const LOCKED = () => [I.DIZANAS_QUIVER_L_UNCHARGED_, I.DIZANAS_QUIVER_L_, I.BLESSED_DIZANAS_QUIVER_L_, I.DIZANAS_MAX_CAPE_L_,
  I.INFERNAL_CAPE_L_, I.FIGHTER_TORSO_L_, I.VOID_KNIGHT_TOP_L_, I.ANCIENT_SCEPTRE_L_, I.RUNE_POUCH_L_];
const graveOf = (player) => (player.getAttribute("gravestones:grave")?.items ?? []).map((item) => item.id);

test("a death to no player leaves locked items with the player, whole, at any Wilderness level", (t) => {
  for (const tile of [LUMBRIDGE, SHALLOW, DEEP]) {
    const items = LOCKED().map((id) => new core.Item(id, 1));
    const quiver = items.find((item) => item.getId() === I.DIZANAS_QUIVER_L_);
    quiver.setMetaValue(CHARGE_META, 1000);
    // A lock Perdu no longer sells protects nothing (Wiki, (l)); neither does no lock.
    const others = [I.FIRE_CAPE_L_, I.INFERNAL_CAPE, I.FIRE_CAPE].map((id) => new core.Item(id, 1));
    const { victim, held, ammo, loot } = die(t, tile, [...items, ...others], { byPlayer: false });
    assert.deepEqual(ids(held), LOCKED().sort((a, b) => a - b), `at ${tile}`);
    assert.deepEqual(graveOf(victim).sort((a, b) => a - b), ids(others), "the others go to the grave, unbroken");
    assert.equal(held.find((item) => item.getId() === I.DIZANAS_QUIVER_L_).getMetaValue(CHARGE_META), 1000);
    assert.deepEqual([ammo, loot], [AMMO(), []]);
  }
});

test("a locked item kept in a death to no player takes none of the kept slots", (t) => {
  const items = [I.TWISTED_BOW, I.SCYTHE_OF_VITUR, I.ELYSIAN_SPIRIT_SHIELD, I.DIZANAS_QUIVER_L_].map((id) => new core.Item(id, 1));
  const { held } = die(t, DEEP, items, { byPlayer: false, skulled: false });
  assert.deepEqual(ids(held), ids(items));
});

test("an Ultimate Ironman's locked quiver drops whole in a death to no player", (t) => {
  for (const tile of [SHALLOW, DEEP]) {
    const { held, loot } = die(t, tile, [new core.Item(I.DIZANAS_QUIVER_L_, 1)], { byPlayer: false, mode: "ultimate" });
    assert.deepEqual([held.length, loot], [0, [[I.DIZANAS_QUIVER_L_, 1]]]);
  }
});
