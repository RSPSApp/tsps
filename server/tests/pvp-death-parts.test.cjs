// Run after `yarn build`: node --test tests/pvp-death-parts.test.cjs
// What comes apart when a player kills its owner (Wiki: Items Kept on Death; Bounty Hunter; Ancient Warriors' equipment;
// Elder chaos robes ornament kit):
//  - activated Bounty Hunter equipment: "the coins used to activate the item are given to the killer, and players are left
//    with the inactive item"; an imbued weapon: "the imbue scroll is kept, but the weapon is lost";
//  - an ornamented item: "the item will be lost to the killer but the kit will be sent to the gravestone" (an untradeable
//    kit; the killer gets a tradeable one).
// Real engine: every plugin loaded, and the real death task from 0 hitpoints to the respawn.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { WORLD_ZONE_BOUNDARIES } = require("../dist/game/definition/WorldDefinition");
const { Boundary } = require("../dist/game/model/Boundary");
const { kits } = require("../plugins/items/data/ornament-kits.json");

const WILDERNESS = [3160, 3544]; // level 4
const DEEP_WILDERNESS = [3100, 3750]; // level 29
const ARENA = [3446, 4005];
const OUTSIDE = [3222, 3230];
const ANCHOR_COINS = 230_000; // what a plain barrelchest anchor becomes

let core, I, Plans;
let next = 9900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
  Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
});
after(() => PM.emitServerShutdown({}));

const nameOf = (id) => `${core.CacheDefinitions.getItem(id).name}#${id}`;

/** Activation prices, from each item's Wiki page. */
const ACTIVATED = () => [
  [50_000_000, [I.VESTAS_LONGSWORD_BH_]],
  [10_000_000, [I.STATIUSS_WARHAMMER_BH_, I.MORRIGANS_JAVELIN_BH_]],
  [5_000_000, [I.VESTAS_SPEAR_BH_, I.ZURIELS_STAFF_BH_, I.MORRIGANS_THROWING_AXE_BH_,
    I.VESTAS_CHAINBODY_BH_, I.VESTAS_PLATESKIRT_BH_, I.STATIUSS_FULL_HELM_BH_, I.STATIUSS_PLATEBODY_BH_, I.STATIUSS_PLATELEGS_BH_,
    I.MORRIGANS_COIF_BH_, I.MORRIGANS_LEATHER_BODY_BH_, I.MORRIGANS_LEATHER_CHAPS_BH_,
    I.ZURIELS_HOOD_BH_, I.ZURIELS_ROBE_TOP_BH_, I.ZURIELS_ROBE_BOTTOM_BH_]],
  [1_500_000, [I.CORRUPTED_VESTAS_CHAINBODY_BH_, I.CORRUPTED_VESTAS_PLATESKIRT_BH_,
    I.CORRUPTED_STATIUSS_FULL_HELM_BH_, I.CORRUPTED_STATIUSS_PLATEBODY_BH_, I.CORRUPTED_STATIUSS_PLATELEGS_BH_,
    I.CORRUPTED_MORRIGANS_COIF_BH_, I.CORRUPTED_MORRIGANS_LEATHER_BODY_BH_, I.CORRUPTED_MORRIGANS_LEATHER_CHAPS_BH_,
    I.CORRUPTED_ZURIELS_HOOD_BH_, I.CORRUPTED_ZURIELS_ROBE_TOP_BH_, I.CORRUPTED_ZURIELS_ROBE_BOTTOM_BH_]],
];
const IMBUED = () => [
  [I.DARK_BOW_BH_, I.DARK_BOW, I.DARK_BOW_IMBUE_SCROLL],
  [I.DRAGON_MACE_BH_, I.DRAGON_MACE, I.DRAGON_MACE_IMBUE_SCROLL],
  [I.DRAGON_LONGSWORD_BH_, I.DRAGON_LONGSWORD, I.DRAGON_LONGSWORD_IMBUE_SCROLL],
  [I.ABYSSAL_DAGGER_BH_, I.ABYSSAL_DAGGER, I.ABYSSAL_DAGGER_IMBUE_SCROLL],
  [I.ABYSSAL_DAGGER_BH_P_, I.ABYSSAL_DAGGER_P_, I.ABYSSAL_DAGGER_IMBUE_SCROLL],
  [I.ABYSSAL_DAGGER_BH_P_PLUS_, I.ABYSSAL_DAGGER_P_PLUS_, I.ABYSSAL_DAGGER_IMBUE_SCROLL],
  [I.ABYSSAL_DAGGER_BH_P_PLUS_PLUS_, I.ABYSSAL_DAGGER_P_PLUS_PLUS_, I.ABYSSAL_DAGGER_IMBUE_SCROLL],
];
const ELDER_CHAOS = () => [
  [I.ELDER_CHAOS_HOOD_OR_, I.ELDER_CHAOS_HOOD], [I.ELDER_CHAOS_TOP_OR_, I.ELDER_CHAOS_TOP], [I.ELDER_CHAOS_ROBE_OR_, I.ELDER_CHAOS_ROBE],
];

function actor(t, tile, bot = false) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("part" + p.getIndex());
  p.setPlayerBot(bot);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...tile, 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevels(core.Skill.HITPOINTS, 99, false);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

/** A victim carrying `items` ([id, metadata]) dies at `tile` to `killer` (null: to nobody). Who ends up with what. */
function die(t, tile, items, { killer = actor(t, tile), skulled = true, bot = false } = {}) {
  const victim = actor(t, tile, bot);
  items.forEach((entry, slot) => {
    const [id, meta = null] = [entry].flat();
    assert.ok(id > 0, "every item exists");
    victim.getInventory().setItem(slot, new core.Item(id, 1, meta));
  });
  if (skulled) core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const floor = [];
  const register = core.ItemOnGroundManager.registerLocation;
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, ...rest) => {
    floor.push([owner, item.getId(), item.getAmount(), item.getMeta()]);
    return register.call(core.ItemOnGroundManager, owner, item, ...rest);
  });
  if (killer) victim.getCombat().addDamage(killer, 99);
  victim.setHitpoints(0);
  for (let tick = 0; tick < 20 && victim.isDyingReturn(); tick++) core.TaskManager.process(); // until the respawn
  mock.mock.restore();
  const loot = floor.filter(([owner, id]) => owner === killer && id !== I.BONES && id !== I.COINS);
  return {
    held: victim.getInventory().getValidItems().map((item) => nameOf(item.getId())).sort(),
    loot: loot.map(([, id]) => nameOf(id)).sort(),
    lootMeta: new Map(loot.map(([, id, , meta]) => [id, meta])),
    coins: floor.filter(([owner, id]) => owner === killer && id === I.COINS).reduce((sum, [, , amount]) => sum + amount, 0),
    graveAmount: (victim.getAttribute("gravestones:grave")?.items ?? []).reduce((sum, item) => sum + item.amount, 0),
    grave: (victim.getAttribute("gravestones:grave")?.items ?? []).map((item) => nameOf(item.id)).sort(),
  };
}
const names = (ids) => ids.map(nameOf).sort();
const inactive = (id) => I[`${Object.keys(I).find((name) => I[name] === id)}INACTIVE_`];

for (const [price, index] of [["50,000,000", 0], ["10,000,000", 1], ["5,000,000", 2], ["1,500,000", 3]]) {
  test(`the killer gets the ${price} coins of each activated item, and the victim keeps it inactive`, (t) => {
    const [coins, items] = ACTIVATED()[index];
    const death = die(t, ARENA, items);
    assert.deepEqual([death.held, death.loot, death.coins], [names(items.map(inactive)), [], coins * items.length]);
  });
}

test("the killer gets an imbued weapon plain, and the victim keeps the scroll", (t) => {
  const imbued = IMBUED();
  const death = die(t, ARENA, imbued.map(([id]) => id));
  assert.deepEqual([death.held, death.loot, death.coins], [names(imbued.map(([, , scroll]) => scroll)), names(imbued.map(([, plain]) => plain)), 0]);
});

test("an imbued barrelchest anchor pays the coins a plain one does", (t) => {
  const plain = die(t, ARENA, [I.BARRELCHEST_ANCHOR]);
  const imbued = die(t, ARENA, [I.BARRELCHEST_ANCHOR_BH_]);
  assert.deepEqual([plain.held, plain.loot, plain.coins], [[], [], ANCHOR_COINS]);
  assert.deepEqual([imbued.held, imbued.loot, imbued.coins], [names([I.BARRELCHEST_ANCHOR_IMBUE_SCROLL]), [], ANCHOR_COINS]);
});

test("ornamented elder chaos robes are lost and their kits go to the victim's grave", (t) => {
  const robes = ELDER_CHAOS();
  const death = die(t, WILDERNESS, robes.map(([id]) => id));
  assert.deepEqual([death.held, death.grave, death.loot],
    [[], [nameOf(I.ELDER_CHAOS_ROBES_ORNAMENT_KIT)], names(robes.map(([, plain]) => plain))], "one stack of kits");
  assert.equal(death.graveAmount, robes.length);
});

test("they come apart at any Wilderness level and on a PvP world as in the arena", (t) => {
  const items = [I.VESTAS_LONGSWORD_BH_, I.DARK_BOW_BH_, I.ELDER_CHAOS_TOP_OR_, I.ARMADYL_GODSWORD_OR_];
  const arena = die(t, ARENA, items);
  assert.deepEqual(arena.held, names([I.VESTAS_LONGSWORD_BH_INACTIVE_, I.DARK_BOW_IMBUE_SCROLL, I.ELDER_CHAOS_ROBES_ORNAMENT_KIT]));
  assert.deepEqual(arena.loot, names([I.DARK_BOW, I.ELDER_CHAOS_TOP, I.ARMADYL_GODSWORD, I.ARMADYL_GODSWORD_ORNAMENT_KIT]));
  // The arena makes no grave, so what goes to one elsewhere stays with the victim there.
  const kit = nameOf(I.ELDER_CHAOS_ROBES_ORNAMENT_KIT);
  const elsewhere = { ...arena, held: arena.held.filter((name) => name !== kit), grave: [kit], graveAmount: 1 };
  for (const tile of [WILDERNESS, DEEP_WILDERNESS]) assert.deepEqual(die(t, tile, items), elsewhere);
  const world = new Boundary(0, 0x3fff, 0, 0x3fff, 0);
  WORLD_ZONE_BOUNDARIES.pvp.push(world);
  try { assert.deepEqual(die(t, OUTSIDE, items), elsewhere); } finally { WORLD_ZONE_BOUNDARIES.pvp.splice(WORLD_ZONE_BOUNDARIES.pvp.indexOf(world), 1); }
});

test("every ornamented item is lost as its plain item is, and its kit goes by whether it is tradeable", (t) => {
  const refunded = kits.filter((entry) => entry.refund === true && entry.kit > 0);
  assert.ok(refunded.length > 130, `${refunded.length} kits come back`);
  for (let from = 0; from < refunded.length; from += 14) {
    const batch = refunded.slice(from, from + 14);
    // 14 at a time: what the victim keeps of them and their kits must fit in the inventory.
    const plain = die(t, ARENA, batch.map((entry) => entry.base));
    const ornamented = die(t, ARENA, batch.map((entry) => entry.result));
    const [toKiller, toVictim] = [true, false].map((tradeable) => batch.map((entry) => entry.kit)
      .filter((kit) => new core.Item(kit, 1).isPlayerTradeable() === tradeable).map(nameOf));
    assert.deepEqual(ornamented.loot, [...plain.loot, ...toKiller].sort(), "the killer's");
    assert.deepEqual(ornamented.held, [...plain.held, ...toVictim].sort(), "the victim's");
    assert.equal(ornamented.coins, plain.coins, "the coins");
  }
});

test("ornamented Dragon boots are lost as Dragon boots, and the Bounty hunter ornament kit stays with the victim", (t) => {
  const death = die(t, ARENA, [I.DRAGON_BOOTS_CR_]);
  assert.deepEqual([death.held, death.loot], [names([I.BOUNTY_HUNTER_ORNAMENT_KIT]), names([I.DRAGON_BOOTS])]);
});

test("the plain item keeps its charges, and the kit takes none", (t) => {
  const death = die(t, ARENA, [[I.DRAGON_CROSSBOW_CR_, { "test:charges": 7 }]]);
  assert.deepEqual([death.lootMeta.get(I.DRAGON_CROSSBOW), death.held], [{ "test:charges": 7 }, names([I.BOUNTY_HUNTER_ORNAMENT_KIT])]);
});

test("a protected item stays whole and pays nothing", (t) => {
  const items = [I.VESTAS_LONGSWORD_BH_, I.DARK_BOW_BH_, I.ELDER_CHAOS_TOP_OR_];
  const death = die(t, ARENA, items, { skulled: false });
  assert.deepEqual([death.held, death.loot, death.coins], [names(items), [], 0]);
});

test("a death to nobody takes nothing apart", (t) => {
  const items = [I.VESTAS_LONGSWORD_BH_, I.DARK_BOW_BH_, I.ELDER_CHAOS_TOP_OR_, I.ELDER_MAUL_OR_];
  for (const tile of [ARENA, WILDERNESS]) {
    const death = die(t, tile, items, { killer: null });
    assert.deepEqual([...death.held, ...death.grave].sort(), names(items));
  }
});

test("free preset gear leaves neither coins, scrolls nor kits", (t) => {
  const preset = { [core.Item.PRESET_META]: true, [core.Item.UNTRADEABLE_META]: true };
  const death = die(t, ARENA, [I.VESTAS_LONGSWORD_BH_, I.DARK_BOW_BH_, I.ELDER_CHAOS_TOP_OR_, I.ARMADYL_GODSWORD_OR_].map((id) => [id, preset]));
  assert.deepEqual([death.held, death.loot, death.coins], [[], [], 0]);
});

test("a loot key holds the coins and the plain items", (t) => {
  const LootKeys = require("../plugins/items/LootKeys.plugin");
  const killer = actor(t, ARENA);
  LootKeys.setLootKeysEnabled(killer, true);
  const death = die(t, ARENA, [I.VESTAS_LONGSWORD_BH_, I.DARK_BOW_BH_, I.ELDER_CHAOS_TOP_OR_], { killer });
  assert.deepEqual([death.loot, death.coins], [[], 0], "nothing on the floor");
  assert.equal(LootKeys.openKey(killer, 0), true);
  assert.deepEqual(LootKeys.chestItems(killer).map(({ id, amount }) => [nameOf(id), amount]).sort(),
    [[nameOf(I.COINS), 50_000_000], [nameOf(I.DARK_BOW), 1], [nameOf(I.ELDER_CHAOS_TOP), 1]].sort());
});

test("a bot's equipment pays a player who kills it, but not another bot in a run that withholds currency", (t) => {
  const items = [I.VESTAS_LONGSWORD_BH_, I.STATIUSS_PLATEBODY_BH_, I.ABYSSAL_DAGGER_BH_P_PLUS_PLUS_];
  const kept = names([I.VESTAS_LONGSWORD_BH_INACTIVE_, I.STATIUSS_PLATEBODY_BH_INACTIVE_, I.ABYSSAL_DAGGER_IMBUE_SCROLL]);
  const byPlayer = die(t, ARENA, items, { bot: true });
  assert.deepEqual([byPlayer.held, byPlayer.loot, byPlayer.coins], [kept, names([I.ABYSSAL_DAGGER_P_PLUS_PLUS_]), 55_000_000]);
  const killer = actor(t, ARENA, true);
  const bot = killer.getUsername();
  Plans._state.deployed.set("parts_run", { bots: [bot], rowOf: new Map([[bot, { script: "bounty_hunter" }]]), rows: [] });
  t.after(() => Plans._state.deployed.delete("parts_run"));
  const byBot = die(t, ARENA, items, { bot: true, killer });
  assert.deepEqual([byBot.held, byBot.loot, byBot.coins], [kept, names([I.ABYSSAL_DAGGER_P_PLUS_PLUS_]), 0]);
});

test("the Items Kept on Death preview shows them as the death treats them", () => {
  const ask = (event, answer, id, meta) => {
    const query = { item: new core.Item(id, 1, meta), wildernessLevel: 1, lost: false, cost: null };
    PM.emitCustomEvent(event, query);
    return query[answer];
  };
  const lost = (id, meta) => ask("items:lost-to-pvp-killer", "lost", id, meta);
  const cost = (id, meta) => ask("broken-items:death-cost", "cost", id, meta);
  for (const id of [I.DARK_BOW_BH_, I.ELDER_CHAOS_TOP_OR_, I.ARMADYL_GODSWORD_OR_]) assert.equal(lost(id), true, nameOf(id));
  for (const id of [I.VESTAS_LONGSWORD_BH_, I.FIGHTER_TORSO_OR_, I.DRAGON_DEFENDER_T_]) assert.equal(lost(id), false, nameOf(id));
  assert.equal(cost(I.VESTAS_LONGSWORD_BH_), 50_000_000);
  assert.equal(cost(I.FIGHTER_TORSO_OR_), cost(I.FIGHTER_TORSO));
  assert.ok(cost(I.FIGHTER_TORSO) > 0);
  const preset = { [core.Item.PRESET_META]: true };
  assert.deepEqual([lost(I.DARK_BOW_BH_, preset), cost(I.VESTAS_LONGSWORD_BH_, preset)], [false, null]);
});
