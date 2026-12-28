// Run after `yarn build`: node --test tests/revenants.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const Data = require("../plugins/npcs/revenants/Data.Revenants");
const { createRevenantCombat, chooseStyle, takeHeal } = require("../plugins/npcs/revenants/Combat.Revenants");
const Drops = require("../plugins/npcs/revenants/Drops.Revenants");
const Bracelet = require("../plugins/npcs/revenants/Bracelet.Revenants");
const Revenants = require("../plugins/npcs/revenants/Common.Revenants");
const Loot = require("../plugins/npcs/revenants/Loot.Revenants");

const { ITEMS } = Data;
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
  await new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
});

/** An item with charges kept in its metadata, as the server's items do. */
function item(id, amount = 1) {
  const meta = new Map();
  return {
    id,
    amount,
    getId() { return this.id; },
    setId(next) { this.id = next; },
    getAmount() { return this.amount; },
    getMetaValue: (key) => meta.get(key),
    setMetaValue: (key, value) => (value === undefined ? meta.delete(key) : meta.set(key, value)),
  };
}

function player({ hands = null, amulet = null, protect = null, at = new Location(3200, 10100, 0) } = {}) {
  const attributes = new Map();
  const messages = [];
  const equipment = [];
  equipment[9] = hands;
  equipment[2] = amulet;
  const inventory = [];
  const p = {
    messages,
    protect,
    isPlayer: () => true,
    isNpc: () => false,
    getAsPlayer: () => p,
    getLocation: () => at,
    getSize: () => 1,
    getPrivateArea: () => null,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (message) => messages.push(message),
    isSkulled: () => false,
    getEquipment: () => ({ getItems: () => equipment, refreshItems() {} }),
    getInventory: () => ({
      getItems: () => inventory,
      refreshItems() {},
      delete(id, amount) { const i = inventory.find((x) => x?.getId() === id); i.amount -= amount; },
      add(added) { inventory.push(added); },
      adds(id, amount) { inventory.push(item(id, amount)); },
      deleteAtSlot(slot) { inventory[slot] = null; },
      contains: (id) => inventory.some((x) => x?.getId() === id),
      getFreeSlots: () => 28 - inventory.filter(Boolean).length,
    }),
    getCombat: () => ({ getTarget: () => null }),
    performGraphic: (graphic) => messages.push(`gfx ${graphic.getId()}`),
    getPacketSender: () => ({ sendSound: (id) => messages.push(`sound ${id}`) }),
  };
  return p;
}

// ------------------------------------------------------------------ data

test("each revenant attacks, blocks and dies with its own animations (cache lists, captures)", () => {
  const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
  const expected = {
    7881: [169, 170, 172], 7931: [6184, 6183, 6182], 7932: [1582, 1581, 1580], 7933: [164, 165, 167],
    7934: [4652, 4651, 4653], 7935: [6579, 6578, 6558], 7936: [64, 65, 67], 7937: [4320, 4322, 4321],
    7938: [2731, 2732, 2733], 7939: [390, 388, 836], 7940: [80, 89, 92],
  };
  for (const [id, [attack, block, death]] of Object.entries(expected)) {
    const definition = NpcDefinition.forId(Number(id));
    assert.match(definition.getName(), /^Revenant /);
    assert.deepEqual([definition.getAttackAnim(), definition.getDefenceAnim(), definition.getDeathAnim()], [attack, block, death], id);
  }
  assert.equal(NpcDefinition.forId(7935).getDeathSound(), 3718, "hellhound death sound, captured");
});

test("the drop table's item ids are the items the Wiki names", () => {
  const name = (id) => CacheDefinitions.getItem(id).name;
  assert.deepEqual(Drops.UNIQUES.map(([id]) => name(id)),
    ["Amulet of avarice", "Craw's bow (u)", "Thammaron's sceptre (u)", "Viggora's chainmace (u)"]);
  assert.equal(name(Drops.MAIN[0][0]), "Bracelet of ethereum (uncharged)");
  assert.equal(Drops.MAIN.reduce((sum, row) => sum + row[1], 0), Drops.MAIN_TOTAL);
  assert.equal(Drops.BLIGHTED.reduce((sum, row) => sum + row[1], 0), 100);
  assert.equal(Drops.ARTEFACTS.reduce((sum, row) => sum + row[1], 0), 39, "plus the unique slot: 40");
  assert.deepEqual([ITEMS.ETHER, ITEMS.BRACELET_CHARGED].map(name), ["Revenant ether", "Bracelet of ethereum"]);
});

test("the imported revenant tables keep both task variants and independent weighted pools", () => {
  const { npcs, tables } = require("../data/definitions/npc-drops.json");
  assert.equal(npcs[Data.MALEDICTUS_ID], undefined, "Maledictus has separate loot rules");
  for (const npcId of Data.REVENANT_IDS) {
    const variants = npcs[npcId].tables.map(tableId => tables[tableId]);
    assert.deepEqual(variants.map(table => table.label), ["Off-task", "On-task"], String(npcId));
    for (const table of variants) {
      const entries = table.entries;
      const label = table.table_name;
      assert.ok(entries.some(row => row.item_id === ITEMS.ETHER && row.always), label);
      const main = entries.filter(row => !row.always && !row.pre_roll && !row.separate_roll);
      assert.ok(main.every(row => row.out_of === table.main_max_roll), label);
      assert.equal(main.reduce((total, row) => total + row.weight, 0), table.main_max_roll, label);
      const groups = new Map();
      for (const row of entries.filter(row => row.pre_roll || row.separate_roll)) {
        assert.equal(row.separate_roll, true, label);
        for (const field of ["pre_roll", "group_access_weight", "group_access_out_of"]) {
          assert.ok(!(field in row), `${label}: ${field}`);
        }
        const rows = groups.get(row.roll_group) ?? [];
        rows.push(row);
        groups.set(row.roll_group, rows);
      }
      const unique = table.label === "Off-task" ? "unique" : "unique (on-task)";
      assert.deepEqual([...groups.keys()].sort(), ["secondary", unique], label);
      for (const rows of groups.values()) {
        const denominator = rows[0].out_of;
        assert.ok(rows.every(row => row.out_of === denominator), label);
        assert.ok(rows.reduce((total, row) => total + row.weight, 0) < denominator, label);
      }
      assert.ok(groups.get(unique).some(row => row.item_id === ITEMS.AMULET_OF_AVARICE), label);
    }
  }

  const [offTask, onTask] = npcs[Data.REVENANTS.GOBLIN].tables.map(tableId => tables[tableId]);
  const coins = offTask.entries.find(row => row.item_id === ITEMS.COINS);
  assert.deepEqual([coins.weight, coins.out_of], [910800, 967560]);
  assert.deepEqual(offTask.entries.find(row => row.item_id === ITEMS.ETHER).quantity, [2, 8]);
  for (const [table, denominator] of [[offTask, 19546911], [onTask, 3909089]]) {
    const avarice = table.entries.find(row => row.item_id === ITEMS.AMULET_OF_AVARICE);
    assert.equal(avarice.weight * denominator, avarice.out_of * 400);
  }
});

// ------------------------------------------------------------------ combat

test("style: melee next to the target unless protected, Magic further away unless protected", () => {
  assert.equal(chooseStyle(true, {}), "melee");
  assert.equal(chooseStyle(true, { melee: true }), "magic");
  assert.equal(chooseStyle(false, {}), "magic");
  assert.equal(chooseStyle(false, { magic: true }), "ranged");
  assert.equal(chooseStyle(false, { melee: true }), "magic");
});

test("heals: below half, 15 ticks apart, and only as many times as rolled", () => {
  const state = { left: 2, readyAt: 0 };
  assert.equal(takeHeal(state, 40, 80, 100), false, "at half health");
  assert.equal(takeHeal(state, 39, 80, 100), true);
  assert.equal(takeHeal(state, 39, 80, 114), false, "cooldown");
  assert.equal(takeHeal(state, 39, 80, 115), true);
  assert.equal(takeHeal(state, 10, 80, 200), false, "no heals left");
});

/** The method with a recording core: projectiles, hits and freezes are logged. */
function combatHarness({ others = [] } = {}) {
  const log = [];
  class FakeHit {
    constructor(npc, target, method, delay) {
      this.target = target;
      this.type = core.CombatType[method.type()];
      this.delay = delay;
      this.damage = 20;
      log.push(`hit ${this.type} delay ${delay}`);
    }
    getTotalDamage() { return this.damage; }
    setTotalDamage(damage) { this.damage = damage; }
    changeRolls(change) { this.damage = Math.floor(change(this.damage)); }
    isAccurate() { return true; }
  }
  const projectile = (id, end) => ({ withProgress() { return this; }, sendProjectile: () => { log.push(`projectile ${id}`); ends.push(end); } });
  const ends = [];
  const RevenantCombat = createRevenantCombat({
    ...core,
    PendingHit: FakeHit,
    // Lands `delay` + 10 cycles a tile out, like the real arrivalCycles.
    Projectile: {
      createProjectile: (n, t, id, delay, end) => projectile(id, end),
      arrivalCycles: (npc, _target, delay) => delay + 10 * npc.calculateDistance(),
      ticksToLand: core.Projectile.ticksToLand,
    },
    Sounds: { sendSound: (who, sound) => log.push(`sound ${sound.getId()}`) },
    CombatFactory: { freeze: () => log.push("frozen") },
    World: { getProcessCycle: () => 100, getPlayers: () => others },
    PrayerHandler: { ...core.PrayerHandler, isActivated: (target, prayer) => target.protect === prayer },
  });
  return { method: new RevenantCombat(), log, ends };
}

function revenant(id, { distance = 1, hitpoints = 80, max = 80 } = {}) {
  const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
  const animations = [];
  return {
    animations,
    getId: () => id,
    getDefinition: () => NpcDefinition.forId(id),
    getHitpoints: () => hitpoints,
    getMaxHitpoints: () => max,
    heal(amount) { hitpoints = Math.min(max, hitpoints + amount); },
    calculateDistance: () => distance,
    performAnimation: (animation) => animations.push(animation.getId()),
    performGraphic: (graphic) => animations.push(`gfx ${graphic.getId()}`),
    getCombat: () => ({ getAttacker: () => null }),
  };
}

test("a pyrefiend melees next to you and casts from afar (captured animations and projectile)", () => {
  const { method, log } = combatHarness();
  const target = player();
  const near = revenant(Data.REVENANTS.PYREFIEND, { distance: 1 });
  method.start(near, target);
  method.hits(near, target);
  assert.deepEqual(near.animations, [1582]);
  assert.deepEqual(log, ["sound 696", "hit MELEE delay 0"]);

  log.length = 0;
  const far = revenant(Data.REVENANTS.PYREFIEND, { distance: 5 });
  method.start(far, target);
  method.hits(far, target);
  assert.deepEqual(far.animations, [7820], "pyrefiend_casting");
  assert.deepEqual(log.slice(0, 3), ["sound 696", "sound 162", "projectile 1415"]);
  assert.ok(log.includes("hit MAGIC delay 4"), "lands at 46 + 50 = 96 cycles: the 4th tick");
  assert.ok(target.messages.includes("gfx 1454") || target.messages.includes("gfx 369"));
});

test("against Protect from Magic a revenant at range shoots (projectile 206)", () => {
  const { method, log } = combatHarness();
  const target = player({ protect: core.PrayerHandler.PROTECT_FROM_MAGIC });
  const ork = revenant(Data.REVENANTS.ORK, { distance: 4 });
  method.start(ork, target);
  method.hits(ork, target);
  assert.deepEqual(ork.animations, [6972], "the ork's ranged attack");
  assert.deepEqual(log, ["projectile 206", "hit RANGED delay 3"], "lands at 42 + 40 = 82 cycles: the 3rd tick");
});

test("a revenant's spell and shot hit as their projectiles land, near and far (#1862)", () => {
  for (const [protect, base, type] of [[null, 46, "MAGIC"], [core.PrayerHandler.PROTECT_FROM_MAGIC, 42, "RANGED"]]) {
    for (const distance of [2, 8]) {
      const { method, log, ends } = combatHarness();
      const target = player({ protect });
      const ork = revenant(Data.REVENANTS.ORK, { distance });
      method.start(ork, target);
      method.hits(ork, target);
      assert.deepEqual(ends, [base + 10 * distance], `${type} at ${distance}`);
      assert.ok(log.includes(`hit ${type} delay ${core.Projectile.ticksToLand(ends[0])}`), `${type} at ${distance}: ${log}`);
    }
  }
});

test("Magic also hits the others on the target's tile", () => {
  const bystander = player();
  const { method, log } = combatHarness({ others: [bystander, player({ at: new Location(1, 1, 0) })] });
  const target = player();
  const dragon = revenant(Data.REVENANTS.DRAGON, { distance: 6 });
  method.start(dragon, target);
  assert.equal(method.hits(dragon, target).length, 2, "the target and the one player beside them");
  assert.deepEqual(dragon.animations, [80], "its attack animation (captured)");
});

test("below half health it heals 20 instead of attacking (graphic 1221)", () => {
  const { method, log } = combatHarness();
  const hurt = revenant(Data.REVENANTS.HELLHOUND, { hitpoints: 30, max: 80 });
  method.start(hurt, player());
  assert.deepEqual(method.hits(hurt, player()), []);
  assert.equal(hurt.getHitpoints(), 50);
  assert.deepEqual(hurt.animations, ["gfx 1221", 65535], "the heal graphic and a reset animation, as captured");
  assert.deepEqual(log, ["sound 3887"]);
});

test("a charged bracelet: 75% off for a charge, and no aggression until attacked", () => {
  const bracelet = item(ITEMS.BRACELET_CHARGED);
  bracelet.setMetaValue("charges", 2);
  const target = player({ hands: bracelet });
  const { method, log } = combatHarness();
  const knight = revenant(Data.REVENANTS.KNIGHT, { distance: 1 });
  assert.equal(method.canAttack(knight, target), false, "tolerant");
  const attacked = { ...knight, getCombat: () => ({ getAttacker: () => target }) };
  assert.equal(method.canAttack(attacked, target), true, "fights back");

  method.start(knight, target);
  const [hit] = method.hits(knight, target);
  assert.equal(hit.getTotalDamage(), 5, "20 -> 5");
  assert.equal(Bracelet.charges(bracelet), 1);
  method.start(knight, target);
  method.hits(knight, target);
  assert.equal(bracelet.getId(), ITEMS.BRACELET_UNCHARGED, "out of charges");
  assert.ok(target.messages.includes("Your bracelet of ethereum has run out of charges."));
});

// ------------------------------------------------------------------ the bracelet

test("bracelet messages as captured: charging, check and the absorption toggle", () => {
  const p = player();
  const uncharged = item(ITEMS.BRACELET_UNCHARGED);
  const ether = item(ITEMS.ETHER, 100);
  p.getInventory().getItems().push(ether, uncharged);
  Bracelet.chargeWithEther({ player: p, usedItem: ether, usedItemId: ITEMS.ETHER, usedWithItem: uncharged });
  assert.equal(uncharged.getId(), ITEMS.BRACELET_CHARGED);
  assert.equal(p.messages.at(-1), "The bracelet has 100 (<col=007f00>0.6%</col>) charges, it will not absorb ether from defeated revenants.");
  Bracelet.toggleAbsorption({ player: p });
  assert.equal(p.messages.at(-1), "Your bracelet will now automatically absorb ether from defeated revenants.");
  Bracelet.toggleAbsorption({ player: p });
  assert.equal(p.messages.at(-1), "Your bracelet will no longer automatically absorb ether from defeated revenants.");
});

// ------------------------------------------------------------------ drops

test("drop thresholds follow the Wiki's formula", () => {
  assert.deepEqual(Drops.thresholds(135), { A: 200, B: 205 }, "dragon: no coins row");
  assert.deepEqual(Drops.thresholds(7), { A: 1100, B: 37 }, "imp: mostly coins");
});

test("every kill drops an even amount of ether in range; the rolls land in the right tables", () => {
  for (let i = 0; i < 200; i++) {
    const [ether] = Drops.rollDrops({ npcId: 7940, combat: 135 });
    assert.equal(ether.itemId, ITEMS.ETHER);
    assert.ok(ether.amount % 2 === 0 && ether.amount >= 2 && ether.amount <= 24, String(ether.amount));
  }
  const high = () => 0.999;
  const dragon = Drops.rollDrops({ npcId: 7940, combat: 135, random: high });
  assert.ok(Drops.MAIN.some(([id]) => id === dragon[1].itemId), "dragon: the main table");
  const imp = Drops.rollDrops({ npcId: 7881, combat: 7, random: high });
  assert.equal(imp[1].itemId, ITEMS.COINS, "imp: coins");
  const lucky = Drops.rollDrops({ npcId: 7881, combat: 7, random: () => 0 });
  assert.equal(lucky[1].itemId, 22557, "a unique on a perfect roll");
});

test("a killer who already owns a looting bag gets no second one; the other rolls are unchanged", () => {
  const LOOTING_BAG = 11941;
  const bag = Drops.rollDrops({ npcId: 7881, combat: 7, random: () => 0 });
  assert.ok(bag.some((drop) => drop.itemId === LOOTING_BAG), "a perfect roll drops a bag");
  const owner = Drops.rollDrops({ npcId: 7881, combat: 7, ownsLootingBag: true, random: () => 0 });
  assert.deepEqual(owner, bag.filter((drop) => drop.itemId !== LOOTING_BAG));
});

test("loot: under the revenant for the killer through npc-drops:place, ether absorbed, avarice notes", () => {
  const placed = [];
  const obtains = [];
  Revenants.init({
    core,
    getPluginConfig: (_key, fallback) => fallback,
    emitCustomEvent: (name, event) => {
      if (name === "collection-log:obtain") obtains.push(event);
      if (name === "npc-drops:place") placed.push(event);
    },
  });
  const bracelet = item(ITEMS.BRACELET_CHARGED);
  bracelet.setMetaValue("charges", 10);
  const killer = player({ hands: bracelet, amulet: item(ITEMS.AMULET_OF_AVARICE) });
  killer.setAttribute(Bracelet.ABSORB_ATTRIBUTE, true);
  const at = new Location(3240, 10200, 0);
  const npc = { getDefinition: () => ({ getCombatLevel: () => 135 }), getLocation: () => at };
  const random = Math.random;
  Math.random = () => 0.999;
  try {
    Loot.dropLoot({ killer, npc, npcId: 7940 });
  } finally {
    Math.random = random;
  }
  assert.equal(placed.length, 1, "one placement per kill, so NpcDrops reports it to the Loot Tracker as the kill's");
  const [{ player: owner, drops, location, npcId }] = placed;
  assert.equal(owner, killer);
  assert.equal(npcId, 7940);
  assert.ok(location.equals(at) && location !== at, "under the revenant, on a copy of its tile");
  assert.ok(!drops.some((drop) => drop.itemId === ITEMS.ETHER), "the ether went into the bracelet");
  assert.ok(Bracelet.charges(bracelet) > 10);
  assert.ok(drops.length > 0 && drops.every((drop) => drop.noted === true), "noted by the amulet");
  assert.ok(drops.every((drop) => Number.isInteger(drop.itemId) && drop.amount > 0));
  assert.ok(obtains.length > 0 && obtains.every((event) => event.player === killer), "each drop is credited to the killer");
  assert.ok(obtains.some((event) => event.itemId === ITEMS.ETHER), "ether is credited even when the bracelet absorbs it");
});

test("revenant deaths skip generic loot while other NPCs still roll their tables; a ring of wealth collects their coins (#8338)", (t) => {
  const NpcDrops = require("../plugins/npcs/NpcDrops.plugin");
  const registered = [];
  const genericKills = [];
  const groundItems = [];
  const ground = { registerLocation: (_owner, drop) => {
    registered.push(drop.getId());
    groundItems.push({ id: drop.getId(), amount: drop.getAmount() });
  } };
  NpcDrops.register({ ...PluginManager.createApi("NpcDrops"), getItemOnGroundManager: () => ground });
  const api = PluginManager.createApi("Revenants");
  Revenants.init({ ...api, core: { ...core, ItemOnGroundManager: ground } });
  Loot(api);
  api.onCustomEvent("npc-drops:generated", ({ npcId }) => genericKills.push(npcId));
  const random = t.mock.method(Math, "random", () => 0.999);

  const at = new Location(3222, 3218, 0);
  const killer = player({ at });
  killer.getPacketSender = () => ({ sendClientScript() {} });
  const kill = (npcId) => {
    const npc = { ...revenant(npcId), getLocation: () => at };
    PluginManager.emitNpcDeath({ killer, npc, npcId });
  };

  const chicken = core.NpcIdentifiers.CHICKEN;
  kill(chicken);
  assert.ok(registered.includes(core.ItemIdentifiers.RAW_CHICKEN));
  for (const id of Data.REVENANT_IDS) {
    assert.equal(NpcDrops.__internals.tablesByNpc.get(id).length, 2, String(id));
    registered.length = 0;
    kill(id);
    assert.equal(registered.filter(itemId => itemId === ITEMS.ETHER).length, 1, String(id));
  }
  kill(Data.MALEDICTUS_ID);
  assert.deepEqual(genericKills, [chicken]);

  // #8338: the revenant's loot goes through NpcDrops' placement, so a worn ring of wealth with Currency
  // collection on takes the coins into the pack as it does for any other monster. An imp's roll at
  // 0.999 lands on the coins row (the Drops test above).
  const RING_OF_WEALTH = 2572;
  const imp = { ...revenant(7881), getLocation: () => at };
  const killWithRing = ({ ring, collect }) => {
    const wearer = player({ at });
    wearer.getPacketSender = () => ({ sendClientScript() {} });
    const equipment = wearer.getEquipment().getItems();
    equipment[12] = ring;
    wearer.getEquipment = () => ({ getItems: () => equipment, get: (slot) => equipment[slot] ?? null, refreshItems() {} });
    if (collect === false) wearer.setAttribute("ring-of-wealth-auto-collect", false);
    const inventory = wearer.getInventory();
    inventory.getAddableAmount = (i) => i.getAmount();
    wearer.getInventory = () => inventory;
    registered.length = 0;
    PluginManager.emitNpcDeath({ killer: wearer, npc: imp, npcId: 7881 });
    return { packed: inventory.getItems().filter((x) => x?.getId() === ITEMS.COINS).length, ground: registered.filter((id) => id === ITEMS.COINS).length };
  };
  assert.deepEqual(killWithRing({ ring: item(RING_OF_WEALTH) }), { packed: 1, ground: 0 }, "ring worn, collection on: coins in the pack");
  assert.ok(registered.includes(ITEMS.ETHER), "the other drops still land under the revenant");
  assert.deepEqual(killWithRing({ ring: item(RING_OF_WEALTH), collect: false }), { packed: 0, ground: 1 }, "collection off: coins on the ground");
  assert.deepEqual(killWithRing({ ring: null }), { packed: 0, ground: 1 }, "no ring: coins on the ground");

  // Drive the real death hook, custom placement event and NpcDrops noting conversion together.
  const avarice = player({ at, amulet: item(ITEMS.AMULET_OF_AVARICE) });
  avarice.getPacketSender = () => ({ sendClientScript() {} });
  for (const shared of [24589, 24598]) {
    const rolls = [0.5, 0.999, 0.5, weightedRoll(Drops.MAIN, Drops.MAIN_TOTAL, shared), 0,
      0, weightedRoll(Drops.BLIGHTED, 100, shared), 0, 0.999];
    random.mock.mockImplementation(() => {
      assert.ok(rolls.length, 'unchanged RNG consumption');
      return rolls.shift();
    });
    groundItems.length = 0;
    PluginManager.emitNpcDeath({ killer: avarice, npc: { ...revenant(7940), getLocation: () => at }, npcId: 7940 });
    random.mock.mockImplementation(() => 0.999);
    assert.equal(rolls.length, 0);
    const note = core.ItemDefinition.forId(shared).getNoteId();
    assert.ok(note > 0);
    assert.deepEqual(groundItems.filter(drop => drop.id === note), [{ id: note, amount: shared === 24589 ? 10 : 1 }], 'main-table item becomes an actual bank note');
    assert.deepEqual(groundItems.filter(drop => drop.id === shared), [{ id: shared, amount: 1 }], 'same item from secondary roll stays usable on the floor');
  }
});

// ------------------------------------------------------------------ spawns

test("the caves' spawns: the Wiki's 30 revenant tiles and the captured ghosts, all walkable", () => {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const spawns = require("../data/definitions/npc-spawns.json");
  const inCaves = spawns.filter((s) => s.x >= 3136 && s.x <= 3271 && s.y >= 10036 && s.y <= 10249 && s.level === 0);
  const count = (id) => inCaves.filter((s) => s.id === id).length;
  const { REVENANTS: R } = Data;
  assert.deepEqual(
    [R.IMP, R.GOBLIN, R.PYREFIEND, R.HOBGOBLIN, R.CYCLOPS, R.HELLHOUND, R.DEMON, R.ORK, R.DARK_BEAST, R.KNIGHT, R.DRAGON].map(count),
    [4, 2, 4, 2, 2, 2, 4, 4, 2, 2, 2],
  );
  assert.equal(count(10474), 5, "the uninteractable ghosts");
  assert.equal(spawns.filter((s) => /^Revenant /.test(s.name)).length, 30, "none outside the caves");
  RegionManager.init();
  for (const s of inCaves) {
    RegionManager.loadMapFiles(s.x, s.y);
    assert.equal(RegionManager.getClipping(s.x, s.y, 0, null) & 0x100, 0, `${s.name} at ${s.x},${s.y}`);
  }
});

test("the freeze's Ice Barrage impact is on the ground; the revenant impact at height 124", () => {
  const { Graphic } = core;
  const freeze = new Graphic(Data.MAGIC.freezeGraphic, Data.MAGIC.graphicDelay);
  assert.deepEqual([freeze.getDelay(), freeze.getHeight()], [56, 0]);
  const impact = new Graphic(Data.MAGIC.impact, Data.MAGIC.graphicDelay, Data.MAGIC.graphicHeight);
  assert.deepEqual([impact.getDelay(), impact.getHeight()], [56, 124]);
});

// ------------------------------------------------------------------ the maledictus

const Maledictus = require("../plugins/npcs/revenants/Maledictus.Revenants");
const Avarice = require("../plugins/npcs/revenants/Avarice.Revenants");

function maledictusHarness({ players = [], order = null } = {}) {
  const spawned = [];
  const ground = [];
  const surged = [];
  const obtains = [];
  const tracked = [];
  const places = [];
  const received = [];
  const fakeCore = {
    ...core,
    World: { ...core.World, getProcessCycle: () => 0, getPlayers: () => players },
    TaskManager: { submit() {} },
    ItemOnGroundManager: { registerLocation: (owner, i, at) => { ground.push([owner.name, i.getId(), i.getAmount()]); places.push([owner.name, i.getId(), at.getX(), at.getY()]); } },
  };
  const api = {
    spawnNpc: (def) => {
      const npc = { def, multi: false, setMultiCombat(v) { this.multi = v; }, getLocation: () => new Location(def.x, def.y, 0), getSize: () => 5, getHitpoints: () => 1250 };
      spawned.push(npc);
      return npc;
    },
    removeNpc() {},
    emitCustomEvent(name, event) {
      if (name === "collection-log:obtain") { obtains.push(event); order?.push(`log ${event.player.name} ${event.itemId}`); }
      if (name === "loot-tracker:add-npc") tracked.push(event);
      if (name === "drops:received") { received.push(event); order?.push(`valuable ${event.player.name}`); }
    },
  };
  const m = Maledictus.createMaledictus(api, fakeCore, { inCaves: Data.inCaves, surge: { grant: (p) => { surged.push(p.name); order?.push(`surge ${p.name}`); } } });
  return { m, spawned, ground, surged, obtains, tracked, places, received };
}

/** A dead maledictus: a 5x5 NPC whose south-west tile is (x, y), as rsprox_transcripts/235/03396.txt deletes it at (3239, 10201). */
function deadBoss(entries, at = new Location(3239, 10201, 0)) {
  return { getId: () => Maledictus.ID, getSize: () => 5, getLocation: () => at, getPrivateArea: () => null, getCombat: () => ({ getRecentDamagerEntries: () => entries }) };
}

function caver(name, at = new Location(3200, 10100, 0), amulet = null) {
  const p = player({ at, amulet });
  p.name = name;
  p.getUsername = () => name;
  p.getDisplayName = () => name;
  p.getHitpoints = () => 99;
  p.isRegistered = () => true;
  p.getPacketSender = () => ({ sendEntityHint() {}, sendPositionalHint() {}, clearHintArrow() {}, sendSound() {} });
  return p;
}

test("maledictus: specials come every 2-3 standard attacks, never the same one twice running", () => {
  const { m } = maledictusHarness();
  const boss = {};
  const seen = Array.from({ length: 60 }, () => m.nextAttack(boss));
  const specials = seen.map((a, i) => [a, i]).filter(([a]) => a !== "standard");
  for (let i = 1; i < specials.length; i++) {
    const gap = specials[i][1] - specials[i - 1][1] - 1;
    assert.ok(gap === 2 || gap === 3, `gap ${gap}`);
    assert.notEqual(specials[i][0], specials[i - 1][0]);
  }
  assert.ok(new Set(specials.map(([a]) => a)).size === 3, "ice, surge and blood all appear");
});

test("maledictus: revenant kills add up until a roll spawns it, announced in the caves; then 45 quiet minutes", () => {
  Maledictus.state.boss = null;
  Maledictus.state.quietUntil = 0;
  Maledictus.state.total = 0;
  const inside = caver("inside");
  const outside = caver("outside", new Location(3200, 3600, 0));
  const { m, spawned } = maledictusHarness({ players: [inside, outside] });
  assert.equal(m.onRevenantKilled(135, () => 0.5), false, "135 of 10,000 against a roll of 5,000");
  assert.equal(Maledictus.state.total, 135);
  assert.equal(m.onRevenantKilled(135, () => 0.02), true, "270 beats a roll of 200");
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].multi, true, "multi-combat in the singles caves");
  assert.ok(Maledictus.SPAWNS.some((s) => s.x === spawned[0].def.x && s.y === spawned[0].def.y));
  assert.match(inside.messages.at(-1), /^<col=ef1020>A superior revenant has been awoken in the (north|middle|south) of the caves\.\.$/);
  assert.deepEqual(outside.messages, []);
  Maledictus.state.boss = null;
  assert.equal(m.onRevenantKilled(135, () => 0), false, "the 45-minute cooldown");
  Maledictus.state.quietUntil = 0;
});

test("maledictus loot: the top damager's artefact and dragon rolls, blighted supplies for the rest, announced to all", () => {
  const top = caver("top");
  const helper = caver("helper");
  const { m, ground, surged, obtains, tracked } = maledictusHarness({ players: [top, helper] });
  const npc = deadBoss([{ player: helper, damage: 100 }, { player: top, damage: 900 }]);
  m.rememberDamagers({ npc });
  m.dropLoot({ npc });
  const topItems = ground.filter(([owner]) => owner === "top").map(([, id]) => id);
  assert.ok(topItems[0] === 21807 || topItems[0] === 21810, "an emblem or totem first");
  assert.deepEqual(surged, ["top"], "Forinthry surge goes to the top damager");
  const helperItems = ground.filter(([owner]) => owner === "helper");
  assert.deepEqual(helperItems[0].slice(1), [24598, 1], "a blighted super restore");
  assert.equal(helperItems.length, 3, "and two blighted food");
  assert.ok([24589, 24592, 24595].includes(helperItems[1][1]));
  assert.match(helper.messages.find((x) => /top received/.test(x)), /^<col=005f00>top received a drop: Ancient (emblem|totem)<\/col> <col=106f10>\(Revenant maledictus\)<\/col>$/);
  assert.ok(top.messages.some((x) => x === "<col=005f00>helper received a drop: Blighted super restore(4)</col> <col=106f10>(Revenant maledictus)</col>"));
  assert.ok(obtains.length > 0 && obtains.some((event) => event.player === top && (event.itemId === 21807 || event.itemId === 21810)),
    "the top damager's unique is credited");
  assert.ok(obtains.some((event) => event.player === helper && event.itemId === 24598), "the others' supplies are credited");
  const topTrack = tracked.find((e) => e.player === top);
  const helperTrack = tracked.find((e) => e.player === helper);
  assert.equal(topTrack?.npcId, Maledictus.ID);
  assert.ok(topTrack?.items.some(([id]) => id === 21807 || id === 21810), "top damager's unique reaches Loot Tracker");
  assert.equal(helperTrack?.npcId, Maledictus.ID);
  assert.ok(helperTrack?.items.some(([id]) => id === 24598), "helper's supplies reach Loot Tracker");
});

/** A seeded random(), so the kill's rolls can be replayed. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

test("maledictus loot with an amulet of avarice: main-table rolls noted, supply and unique rolls, the emblem or totem and the others' supplies not", () => {
  const killOnce = (seed, amulet) => {
    const top = caver("top", undefined, amulet);
    const helper = caver("helper", undefined, amulet ? item(ITEMS.AMULET_OF_AVARICE) : null);
    const { m, ground } = maledictusHarness({ players: [top, helper] });
    const npc = deadBoss([{ player: helper, damage: 100 }, { player: top, damage: 900 }]);
    m.rememberDamagers({ npc });
    const real = Math.random;
    Math.random = seeded(seed);
    try { m.dropLoot({ npc }); } finally { Math.random = real; }
    return ground;
  };
  const noteOf = (id) => core.ItemDefinition.forId(id).getNoteId();
  const totals = (rows) => {
    const sums = new Map();
    for (const [, id, amount] of rows) sums.set(id, (sums.get(id) ?? 0) + amount);
    return sums;
  };
  let notedMain = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const rng = seeded(seed);
    const first = rng(); // which of the emblem and totem
    const rolled = [0, 1].flatMap(() => Drops.rollDrops({ npcId: 7940, combat: 135, skulled: false, random: rng, boost: () => 1 }).slice(1));
    const expected = new Map();
    for (const drop of rolled) {
      const noted = drop.noted === true || drop.rollGroup === undefined;
      const id = noted && noteOf(drop.itemId) >= 0 ? noteOf(drop.itemId) : drop.itemId;
      if (id !== drop.itemId) notedMain += 1;
      expected.set(id, (expected.get(id) ?? 0) + drop.amount);
    }
    expected.set(first < 0.5 ? 21807 : 21810, 1);
    const worn = totals(killOnce(seed, item(ITEMS.AMULET_OF_AVARICE)).filter(([owner]) => owner === "top"));
    assert.deepEqual([...worn].sort(), [...expected].sort(), `seed ${seed}: the top damager's drops with the amulet`);
    const helperWorn = killOnce(seed, item(ITEMS.AMULET_OF_AVARICE)).filter(([owner]) => owner === "helper").map(([, id]) => id);
    assert.ok(helperWorn.every((id) => id === 24598 || [24589, 24592, 24595].includes(id)), `seed ${seed}: the others' supplies stay unnoted`);
  }
  assert.ok(notedMain > 20, "the seeds cover noted main-table rolls");
});

test("maledictus loot: the rolls lie on the boss's centre tile, the supplies under each recipient; a sole damager gets the pack, the top damager with a helper does not", () => {
  const tile = (rows) => [...new Set(rows.map(([, , x, y]) => `${x},${y}`))];
  const kill = (entries, players) => {
    const h = maledictusHarness({ players });
    const npc = deadBoss(entries); // south-west tile (3239, 10201): centre (3241, 10203)
    h.m.rememberDamagers({ npc });
    h.m.dropLoot({ npc });
    return { ...h, at: (name) => h.places.filter(([owner]) => owner === name) };
  };
  // Alone: the main rolls on the centre tile, then a restore and two of one food on their own tile.
  const solo = caver("solo", new Location(3241, 10198, 0));
  const alone = kill([{ player: solo, damage: 900 }], [solo]);
  const soloRows = alone.at("solo");
  const pack = soloRows.slice(-3);
  assert.equal(pack[0][1], 24598, "a blighted super restore");
  assert.ok([24589, 24592, 24595].includes(pack[1][1]) && pack[1][1] === pack[2][1], "and two of one blighted food");
  assert.deepEqual(tile(pack), ["3241,10198"], "on their own tile");
  assert.deepEqual(tile(soloRows.slice(0, -3)), ["3241,10203"], "the emblem or totem and the dragon rolls on the boss's centre tile");
  assert.ok(alone.tracked.find((e) => e.player === solo).items.some(([id]) => id === 24598), "the pack reaches Loot Tracker with the kill");
  // With a helper: the top damager has no pack, the helper does.
  const top = caver("top", new Location(3241, 10198, 0));
  const helper = caver("helper", new Location(3238, 10201, 0));
  const group = kill([{ player: helper, damage: 100 }, { player: top, damage: 900 }], [top, helper]);
  assert.deepEqual(tile(group.at("top")), ["3241,10203"], "only the centre-tile loot, no pack under the top damager (a main-table roll can also be a restore)");
  assert.deepEqual(group.at("helper").map(([, id]) => id).slice(0, 1), [24598]);
  assert.equal(group.at("helper").length, 3);
  assert.deepEqual(tile(group.at("helper")), ["3238,10201"]);
  // A helper who left before the drop takes no pack, so the top damager is the only one left and gets it.
  const gone = caver("gone");
  gone.isRegistered = () => false;
  const left = kill([{ player: gone, damage: 100 }, { player: top, damage: 900 }], [top]);
  assert.equal(left.at("gone").length, 0);
  assert.equal(left.at("top").slice(-3)[0][1], 24598, "the top damager is the sole recipient");
});

test("maledictus announcements: the emblem or totem to the other players only, the dragon rolls to no one, supplies to their owner; the top damager's piles go to the loot notifications", () => {
  const dropLines = (p) => p.messages.filter((x) => / received a drop: /.test(x));
  // Alone: the emblem or totem has no one else to be announced to; only the pack is announced.
  const solo = caver("solo");
  const alone = maledictusHarness({ players: [solo] });
  const npcSolo = deadBoss([{ player: solo, damage: 900 }]);
  alone.m.rememberDamagers({ npc: npcSolo });
  alone.m.dropLoot({ npc: npcSolo });
  assert.equal(dropLines(solo).length, 2, "a restore and the food");
  assert.ok(dropLines(solo).every((x) => /Blighted/.test(x)), "no line for their own emblem, totem or rolls");
  // With a helper: the helper hears of the emblem or totem and of nothing the top damager rolled.
  const top = caver("top");
  const helper = caver("helper");
  const group = maledictusHarness({ players: [top, helper] });
  const npc = deadBoss([{ player: helper, damage: 100 }, { player: top, damage: 900 }]);
  group.m.rememberDamagers({ npc });
  group.m.dropLoot({ npc });
  const heard = dropLines(helper).filter((x) => /^<col=005f00>top received/.test(x));
  assert.equal(heard.length, 1, "one line about the top damager's piles");
  assert.match(heard[0], /Ancient (emblem|totem)<\/col>/);
  assert.deepEqual(dropLines(top).filter((x) => /^<col=005f00>top received/.test(x)), [], "none for their own piles");
  // The notifications setting hears the top damager's emblem or totem and rolls, never the supplies.
  assert.equal(group.received.length, 1);
  assert.equal(group.received[0].player, top);
  assert.ok([21807, 21810].includes(group.received[0].drops[0].itemId));
  assert.ok(group.received[0].drops.length >= 2, "and its dragon rolls");
});

test("maledictus loot: the chat order is the surge line, the Valuable drop lines, the log lines, the packs, then the emblem or totem to the others", () => {
  const spy = (p, order) => {
    const send = p.sendMessage;
    p.sendMessage = (m) => { send(m); if (/received a drop/.test(m)) order.push(`line ${p.name}: ${m.replace(/<[^>]*>/g, "")}`); };
  };
  const kind = (x) => (x.startsWith("line") ? (/Blighted/.test(x) ? "pack-line" : "unique-line") : x.split(" ")[0]);
  // Alone: surge, Valuable, the log lines of the emblem or totem and each roll, then the pack (log, line, log, line).
  const solo = caver("solo");
  const soloOrder = [];
  spy(solo, soloOrder);
  const alone = maledictusHarness({ players: [solo], order: soloOrder });
  const npcSolo = deadBoss([{ player: solo, damage: 900 }]);
  alone.m.rememberDamagers({ npc: npcSolo });
  alone.m.dropLoot({ npc: npcSolo });
  const piles = alone.received[0].drops.length; // the emblem or totem and the rolls
  assert.deepEqual(soloOrder.map(kind), ["surge", "valuable", ...Array(piles).fill("log"), "log", "pack-line", "log", "pack-line"]);
  // With a helper: the helper hears of its own pack, and only then of the top damager's emblem or totem.
  const top = caver("top");
  const helper = caver("helper");
  const groupOrder = [];
  spy(top, groupOrder);
  spy(helper, groupOrder);
  const group = maledictusHarness({ players: [top, helper], order: groupOrder });
  const npc = deadBoss([{ player: helper, damage: 100 }, { player: top, damage: 900 }]);
  group.m.rememberDamagers({ npc });
  group.m.dropLoot({ npc });
  const n = group.received[0].drops.length;
  assert.deepEqual(groupOrder.map(kind), ["surge", "valuable", ...Array(n).fill("log"),
    "log", "pack-line", "pack-line", "log", "pack-line", "pack-line", "unique-line"], "the top damager's own piles are not announced to them");
  assert.match(groupOrder.at(-1), /^line helper: top received a drop: Ancient (emblem|totem) \(Revenant maledictus\)$/);
  assert.match(groupOrder.at(-2), /^line helper: helper received a drop: 2 x /);
});

test("maledictus blood: heals half of what lands, so Protect from Magic read later heals nothing (#4067)", () => {
  const { HitDamage, HitMask } = core;
  for (const [prayed, healed] of [[false, 10], [true, 0]]) {
    const tasks = [];
    let hp = 500;
    const boss = { getHitpoints: () => hp, heal(amount) { hp += amount; } };
    const target = caver("blood");
    target.getPacketSender = () => ({ sendGlobalGraphic() {} });
    const queued = [];
    class FakeHit {
      constructor() { this.parts = [new HitDamage(21, HitMask.RED)]; }
      getHits() { return this.parts; }
      getTotalDamage() { return this.parts.reduce((sum, part) => sum + part.getDamage(), 0); }
    }
    const fakeCore = {
      ...core,
      World: { ...core.World, getProcessCycle: () => 0, getPlayers: () => [target] },
      TaskManager: { submit: (task) => tasks.push(task) },
      PendingHit: FakeHit,
      CombatFactory: { addPendingHit: (hit) => queued.push(hit) },
      Sounds: { playAreaSound() {} },
    };
    const m = Maledictus.createMaledictus({}, fakeCore, { inCaves: Data.inCaves, surge: { grant() {} } });
    m.tileSpell(boss, [target], "blood");
    assert.equal(tasks.length, 1);
    tasks[0].execute();
    assert.equal(hp, 500, "nothing healed when the hit is queued");
    // The victim's turn: the prayer is read, then the hit lands.
    const [part] = queued[0].getHits();
    if (prayed) part.setDamage(0);
    part.notifyApplied(part.getDamage());
    assert.equal(hp, 500 + healed, prayed ? "blocked: no heal" : "half of 21, rounded down");
  }
});

test("maledictus spawn tiles are walkable, in the caves", () => {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  RegionManager.init();
  for (const s of Maledictus.SPAWNS) {
    assert.ok(Data.inCaves({ x: s.x, y: s.y, z: 0 }));
    RegionManager.loadMapFiles(s.x, s.y);
    assert.equal(RegionManager.getClipping(s.x, s.y, 0, null) & 0x100, 0, `${s.x},${s.y}`);
  }
});

test("an NPC marked multi-combat ignores the singles rule; others don't", () => {
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const npc = (multi) => ({ isNpc: () => true, getAsNpc: () => ({ isMultiCombat: () => multi }), getArea: () => null, getLocation: () => new Location(3200, 10100, 0) });
  const someone = { isNpc: () => false, getArea: () => null, getLocation: () => new Location(3200, 10100, 0) };
  assert.equal(CombatFactory.multiCombatBetween(someone, npc(true)), true);
  assert.equal(CombatFactory.multiCombatBetween(someone, npc(false)), false, "the caves are singles");
});

test("the amulet of avarice: +20% against revenants in the caves, and Forinthry surge 15% more", () => {
  const target = { isNpc: () => true, getAsNpc: () => ({ getId: () => Data.REVENANTS.DRAGON }) };
  const p = player({ amulet: item(ITEMS.AMULET_OF_AVARICE) });
  p.getCombat = () => ({ getTarget: () => target });
  assert.equal(Avarice.boost(p, 1000), 1200);
  p.setAttribute(Avarice.SURGE_ATTRIBUTE, Date.now() + 60_000);
  assert.equal(Avarice.boost(p, 1000), 1380);
  const bare = player();
  bare.getCombat = () => ({ getTarget: () => target });
  assert.equal(Avarice.boost(bare, 1000), 1000, "no amulet");
  const outside = player({ amulet: item(ITEMS.AMULET_OF_AVARICE), at: new Location(3200, 3600, 0) });
  outside.getCombat = () => ({ getTarget: () => target });
  assert.equal(Avarice.boost(outside, 1000), 1000, "outside the caves");
});

test("Forinthry surge lines as captured: granted with the amulet, refused without (rev 235 03393, 03396; 03387, 03388)", () => {
  Avarice(PluginManager.createApi("RevenantSurgeTest"));
  const worn = player({ amulet: item(ITEMS.AMULET_OF_AVARICE) });
  worn.getSkullType = () => core.SkullType.WHITE_SKULL;
  worn.setSkullType = () => {};
  worn.getUpdateFlag = () => ({ flag() {} });
  Avarice.grant(worn);
  assert.deepEqual(worn.messages, ["<col=006000>You feel the power of Forinthry Surge granting you additional strength against the revenants.</col>"]);
  assert.ok(Avarice.surgeActive(worn));
  const bare = player();
  Avarice.grant(bare);
  assert.deepEqual(bare.messages, ["<col=7f007f>You can't have Forinthry Surge without wearing an Amulet of Avarice</col>"]);
  assert.ok(!Avarice.surgeActive(bare));
});

// Issue 8086: worn, both bracelets offer "Check" and "Toggle absorption" (cache params 451-452,
// no hyphen); the inventory spells it "Toggle-absorption".
test("a worn bracelet's Check and Toggle absorption work, charged or not", () => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
  Bracelet(PluginManager.createApi("RevenantBraceletWornTest"));
  for (const id of [ITEMS.BRACELET_CHARGED, ITEMS.BRACELET_UNCHARGED]) {
    const p = new Player(null);
    p.setUsername("etherworn");
    p.getSession = () => ({ sendClientPacket: () => true });
    const messages = [];
    p.sendMessage = (message) => messages.push(message);
    const bracelet = new core.Item(id, 1);
    if (id === ITEMS.BRACELET_CHARGED) bracelet.setMetaValue("charges", 100);
    p.getEquipment().setItem(core.Equipment.HANDS_SLOT, bracelet);
    const worn = [0, 1, 2, 3, 4].map((i) => CacheDefinitions.getItem(id).params?.get?.(451 + i));
    assert.deepEqual(worn.slice(0, 2), ["Check", "Toggle absorption"], `${id}'s worn options (cache)`);
    const click = (option) => ItemActionPacketListener.handleAction(
      p, core.Equipment.INVENTORY_INTERFACE_ID, id, core.Equipment.HANDS_SLOT, 2 + worn.indexOf(option));
    click("Toggle absorption");
    assert.equal(messages.at(-1), "Your bracelet will now automatically absorb ether from defeated revenants.", `${id} toggles on`);
    click("Check");
    const amount = id === ITEMS.BRACELET_CHARGED ? "100 (<col=007f00>0.6%</col>)" : "0 (<col=007f00>0.0%</col>)";
    assert.equal(messages.at(-1), `The bracelet has ${amount} charges, it will absorb ether from defeated revenants.`, `${id} checks`);
    click("Toggle absorption");
    assert.equal(messages.at(-1), "Your bracelet will no longer automatically absorb ether from defeated revenants.", `${id} toggles off`);
    assert.ok(!messages.includes("Nothing interesting happens."), `${id}: ${messages.join(" | ")}`);
  }
});


// Table provenance must survive until avarice conversion: the same supply can be on both tables.
function weightedRoll(rows, total, id) {
  let before = 0;
  for (const row of rows) {
    if (row[0] === id) return (before + row[1] / 2) / total;
    before += row[1];
  }
  throw new Error(`Missing test row ${id}`);
}

for (const amulet of [false, true]) {
  for (const secondary of Drops.BLIGHTED) {
    test(`avarice ${amulet}: secondary ${secondary[0]} stays usable alongside main-table loot`, t => {
      const placed = [], obtains = [];
      Revenants.init({ core, getPluginConfig: (_key, fallback) => fallback, emitCustomEvent(name, event) {
        if (name === 'npc-drops:place') placed.push(event);
        if (name === 'collection-log:obtain') obtains.push(event);
        if (name === 'looting-bag:owned') event.owned = true;
      } });
      let death;
      Loot({ onCustomEvent() {}, onNpcDeath(handler) { death = handler; } });
      const killer = player({ amulet: amulet ? item(ITEMS.AMULET_OF_AVARICE) : null });
      const sharedMain = [24589, 24598].includes(secondary[0]) ? secondary[0] : 24589;
      const rolls = [0.5, 0.999, 0.5, weightedRoll(Drops.MAIN, Drops.MAIN_TOTAL, sharedMain),
        0, 0, weightedRoll(Drops.BLIGHTED, 100, secondary[0]), 0, 0.999];
      const random = t.mock.method(Math, 'random', () => {
        assert.ok(rolls.length, 'the fix must not add random rolls');
        return rolls.shift();
      });
      const at = new Location(3240, 10200, 0);
      const npc = { getDefinition: () => ({ getCombatLevel: () => 135 }), getLocation: () => at };
      death({ killer, npc, npcId: 7940 });
      random.mock.restore();
      assert.equal(rolls.length, 0, 'all expected rolls are consumed in the same order');
      assert.equal(placed.length, 1, 'one placement/loot-tracker event per kill');
      const drops = placed[0].drops;
      assert.equal(drops.length, 3, 'ether, main and secondary; no extra rewards');
      assert.deepEqual(drops[1], { itemId: sharedMain, amount: sharedMain === 24589 ? 10 : 1, noted: amulet });
      assert.deepEqual(drops[2], { itemId: secondary[0], amount: secondary[2], noted: false });
      assert.equal(obtains.length, 3, 'collection logging still receives every roll');
      assert.ok(drops.every(drop => !('rollGroup' in drop)), 'private roll metadata does not leak into placement');
      assert.equal(placed[0].player, killer);
      assert.ok(placed[0].location.equals(at));
    });
  }
}

test('avarice leaves uniques unnoted and preserves an inherently noted main-table drop', t => {
  const placed = [];
  Revenants.init({ core, getPluginConfig: (_key, fallback) => fallback, emitCustomEvent(name, event) {
    if (name === 'npc-drops:place') placed.push(event);
    if (name === 'looting-bag:owned') event.owned = true;
  } });
  const killer = player({ amulet: item(ITEMS.AMULET_OF_AVARICE) });
  const npc = { getDefinition: () => ({ getCombatLevel: () => 135 }), getLocation: () => new Location(3240, 10200, 0) };
  const random = t.mock.method(Math, 'random', () => 0);
  Loot.dropLoot({ killer, npc, npcId: 7940 });
  assert.equal(placed[0].drops.find(drop => drop.itemId === ITEMS.AMULET_OF_AVARICE).noted, false);
  assert.equal(placed[0].drops.find(drop => drop.itemId === 24607).noted, false);
  random.mock.restore();
  for (const amulet of [false, true]) {
    const p = player({ amulet: amulet ? item(ITEMS.AMULET_OF_AVARICE) : null });
    const rolls = [0.5, 0.999, 0.5, weightedRoll(Drops.MAIN, Drops.MAIN_TOTAL, 453), 0, 0.999, 0.999];
    const normal = t.mock.method(Math, 'random', () => rolls.shift());
    Loot.dropLoot({ killer: p, npc, npcId: 7940 });
    normal.mock.restore();
    assert.equal(rolls.length, 0);
    assert.equal(placed.at(-1).drops.find(drop => drop.itemId === 453).noted, true);
  }
});
