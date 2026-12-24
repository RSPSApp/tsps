// Run after `yarn build`: node --test tests/quiver-death-rules.test.cjs
// PvP deaths and the items plugins pay the killer for (Dizana's quiver, breakable items, the looting bag, the ring of
// wealth (i)): a death that keeps everything (an owner's or a developer's) keeps them as they are, with nothing for the
// killer, and only a player's own quiver pays coins. What each quiver breaks or mangles into, what the killer gets and
// what Perdu repairs it to follow the Wiki (Dizana's quiver, Blessed Dizana's quiver, (broken), (mangled), (l)). Real engine: every plugin loaded, real players in the Wilderness,
// the real PlayerDeathTask (or its dropItems) and the defeated hooks.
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
const { WORLD_ZONE_BOUNDARIES } = require("../dist/game/definition/WorldDefinition");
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

/** A PvP world until the test ends: its `pvp` zone has no bounds, one boundary over the whole map on every plane. */
function pvpWorld(t) {
  const zones = WORLD_ZONE_BOUNDARIES.pvp;
  const everywhere = [0, 1, 2, 3].map((z) => new core.Boundary(0, 0x3fff, 0, 0x3fff, z));
  zones.push(...everywhere);
  t.after(() => { zones.splice(zones.indexOf(everywhere[0]), everywhere.length); });
}

test("on a PvP world's ground outside the Wilderness an unprotected quiver breaks as below level 20 (Wiki, Items Kept on Death)", (t) => {
  const kinds = [I.DIZANAS_QUIVER_UNCHARGED_, I.DIZANAS_QUIVER, I.BLESSED_DIZANAS_QUIVER, I.DIZANAS_QUIVER_L_UNCHARGED_,
    I.DIZANAS_QUIVER_L_, I.BLESSED_DIZANAS_QUIVER_L_, I.DIZANAS_MAX_CAPE, I.DIZANAS_MAX_CAPE_L_];
  const killed = (tile, id, options) => {
    const quiver = new core.Item(id, 1);
    quiver.setMetaValue(CHARGE_META, 1000);
    const { victim, held, ammo, loot } = die(t, tile, [quiver], options);
    const grave = (victim.getAttribute("gravestones:grave")?.items ?? []).map((item) => item.id);
    return { ids: ids(held), grave, charges: held[0]?.getMetaValue(CHARGE_META), ammo, loot };
  };
  const shallow = kinds.map((id) => killed(SHALLOW, id));
  const deep = kinds.map((id) => killed(DEEP, id));
  const ordinary = kinds.map((id) => killed(LUMBRIDGE, id));
  pvpWorld(t);
  assert.deepEqual([core.Wilderness.isInLocation(new core.Location(...LUMBRIDGE, 0)), core.Wilderness.levelAt(...LUMBRIDGE)], [true, 0]);
  for (const [i, id] of kinds.entries()) {
    const name = core.CacheDefinitions.getItem(id).name;
    assert.match(core.CacheDefinitions.getItem(shallow[i].ids[0]).name, /\(broken\)$/, name);
    assert.ok(shallow[i].loot.some(([item, amount]) => item === I.DRAGON_ARROW && amount === 500), name);
    assert.deepEqual(killed(LUMBRIDGE, id), shallow[i], `${name}: as at level 11`);
    // The Wilderness keeps its own levels there, and a kill on the same ground of an ordinary world costs no quiver.
    assert.deepEqual([killed(SHALLOW, id), killed(DEEP, id)], [shallow[i], deep[i]], `${name}: in the Wilderness`);
    const locked = /\(l\)/.test(name);
    assert.deepEqual([ordinary[i].ids, ordinary[i].grave, ordinary[i].ammo, ordinary[i].loot],
      [locked ? [id] : [], locked ? [] : [id], AMMO(), []], `${name}: whole on an ordinary world`);
    // Protected, or in a death to no player, it stays whole.
    for (const options of [{ skulled: false }, { byPlayer: false, skulled: false }]) {
      const whole = killed(LUMBRIDGE, id, options);
      assert.deepEqual(whole, { ids: [id], grave: [], charges: 1000, ammo: AMMO(), loot: [] }, `${name}: ${JSON.stringify(options)}`);
    }
  }
});

test("a death to no player on a PvP world's ground outside the Wilderness sends an unprotected quiver to the grave whole", (t) => {
  pvpWorld(t);
  const { victim, held, ammo, loot } = die(t, LUMBRIDGE, [new core.Item(I.DIZANAS_QUIVER, 1)], { byPlayer: false });
  assert.deepEqual([held.length, graveOf(victim), ammo, loot], [0, [I.DIZANAS_QUIVER], AMMO(), []]);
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

/** Runs a whole death to no player, or to `killer`, from the animation to the respawn. Returns what fell on the floor. */
function dieFully(t, victim, killer = null) {
  if (killer) victim.getCombat().addDamage(killer, 50);
  const floor = [];
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (_owner, item) => { floor.push([item.getId(), item.getAmount()]); });
  const errors = t.mock.method(console, "error", () => {});
  const task = new PlayerDeathTask(victim);
  task.setRunning(true);
  for (let tick = 0; tick < 5; tick++) task.execute();
  mock.mock.restore();
  assert.equal(errors.mock.callCount(), 0);
  errors.mock.restore();
  assert.ok(task.isStopped());
  return floor.filter(([id]) => id !== I.BONES);
}

function wear(player, slots) {
  for (const [slot, id] of Object.entries(slots)) player.getEquipment().setItem(core.Equipment[slot], new core.Item(id, 1));
  player.getBonusManager().constructor.update(player);
}

const LOCKED_WORN = () => ({ CAPE_SLOT: I.INFERNAL_CAPE_L_, BODY_SLOT: I.VOID_KNIGHT_TOP_L_ });
const bonusesOf = (player) => [player.getBonusManager().getAttackBonus(), player.getBonusManager().getDefenceBonus(), player.getBonusManager().getOtherBonus()].map((all) => [...all]);

test("worn locked items are still worn after a death to no player (rsprox 236/911325 tick 4332; Wiki, (l))", (t) => {
  for (const tile of [LUMBRIDGE, SHALLOW, DEEP]) {
    const victim = actor(t, tile), bare = actor(t, tile);
    wear(bare, LOCKED_WORN());
    // A two-handed weapon and a full inventory: nothing that stays worn needs room.
    wear(victim, { ...LOCKED_WORN(), WEAPON_SLOT: I.SCYTHE_OF_VITUR, HEAD_SLOT: I.TORVA_FULL_HELM });
    victim.getInventory().getItems().forEach((_, slot) => victim.getInventory().setItem(slot, new core.Item(I.IRON_ORE, 1)));
    victim.getInventory().setItem(0, new core.Item(I.FIGHTER_TORSO_L_, 1));
    const floor = dieFully(t, victim);
    assert.deepEqual(ids(victim.getEquipment().getValidItems()), Object.values(LOCKED_WORN()).sort((a, b) => a - b), `worn at ${tile}`);
    assert.equal(victim.getEquipment().getItems()[core.Equipment.CAPE_SLOT].getId(), I.INFERNAL_CAPE_L_);
    const held = ids(victim.getInventory().getValidItems());
    assert.deepEqual(held, ids([I.SCYTHE_OF_VITUR, I.TORVA_FULL_HELM, I.FIGHTER_TORSO_L_, I.IRON_ORE].map((id) => new core.Item(id, 1))), "the three most valuable, and the locked torso carried");
    assert.deepEqual([floor, victim.getAttribute("gravestones:grave").items.map(({ id, amount }) => [id, amount])], [[], [[I.IRON_ORE, 26]]], "the rest goes to the grave, once");
    assert.deepEqual(bonusesOf(victim), bonusesOf(bare), "the bonuses of what is left on");
    assert.ok(victim.getUpdateFlag().flagged(core.Flag.APPEARANCE));
  }
});

test("a raid that takes its dead's items leaves worn locked ones on, and the bonuses follow", (t) => {
  const victim = actor(t, LUMBRIDGE), bare = actor(t, LUMBRIDGE);
  wear(bare, LOCKED_WORN());
  wear(victim, { ...LOCKED_WORN(), WEAPON_SLOT: I.ABYSSAL_WHIP });
  victim.getUpdateFlag().reset();
  PlayerDeathTask.loseItemsAsDeath(victim, victim.getLocation());
  assert.deepEqual(ids(victim.getEquipment().getValidItems()), ids(bare.getEquipment().getValidItems()));
  assert.deepEqual(ids(victim.getInventory().getValidItems()), [I.ABYSSAL_WHIP]);
  assert.deepEqual(bonusesOf(victim), bonusesOf(bare));
  assert.ok(victim.getUpdateFlag().flagged(core.Flag.APPEARANCE));
});

test("a worn locked item comes off, broken or mangled, in a death to a player, and off an Ultimate Ironman", (t) => {
  for (const [tile, broken] of [[SHALLOW, I.INFERNAL_CAPE_L_BROKEN_], [DEEP, I.INFERNAL_CAPE_L_MANGLED_]]) {
    const victim = actor(t, tile), killer = actor(t, tile);
    wear(victim, { CAPE_SLOT: I.INFERNAL_CAPE_L_ });
    core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
    dieFully(t, victim, killer);
    assert.deepEqual([ids(victim.getEquipment().getValidItems()), ids(victim.getInventory().getValidItems())], [[], [broken]]);
  }
  const ultimate = actor(t, SHALLOW);
  ultimate.setAttribute("ironman:mode", "ultimate");
  wear(ultimate, { CAPE_SLOT: I.INFERNAL_CAPE_L_ });
  assert.deepEqual(dieFully(t, ultimate), [[I.INFERNAL_CAPE_L_, 1]]);
  assert.deepEqual([ultimate.getEquipment().getValidItems().length, ultimate.getInventory().getValidItems().length], [0, 0]);
});

test("a locked rune pouch survives a death to a player, emptied; an unlocked one is destroyed (Wiki, Rune pouch)", (t) => {
  const Pouch = require("../plugins/items/runepouch/Common.RunePouch");
  const RUNES = [[I.DEATH_RUNE, 700], [I.BLOOD_RUNE, 400]];
  for (const tile of [SHALLOW, DEEP]) {
    for (const [id, kept] of [[I.RUNE_POUCH_L_, true], [I.DIVINE_RUNE_POUCH_L_, true], [I.RUNE_POUCH, false], [I.DIVINE_RUNE_POUCH, false]]) {
      const victim = actor(t, tile), killer = actor(t, tile);
      victim.getInventory().setItem(0, new core.Item(id, 1));
      Pouch.setSlots(victim, [...RUNES.map(([rune, amount]) => ({ id: rune, amount })), null, null]);
      core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
      const floor = dieFully(t, victim, killer);
      const name = `${core.CacheDefinitions.getItem(id).name} at ${tile}`;
      assert.deepEqual(ids(victim.getInventory().getValidItems()), kept ? [id] : [], name);
      assert.deepEqual(floor, RUNES, `${name}: its runes, once, and no coins`);
      assert.equal(killer.getInventory().getValidItems().length, 0);
      assert.deepEqual(Pouch.slots(victim).filter(Boolean), []);
    }
  }
});
