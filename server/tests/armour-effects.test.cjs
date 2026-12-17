// Run after `yarn build`: node --test tests/armour-effects.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");

// Obsidian gear is matched by item name, read from the cache.
CachePipeline.initialize();

const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { Bank } = require("../dist/game/model/container/impl/Bank");
const { Item } = require("../dist/game/model/Item");
const { Flag } = require("../dist/game/model/Flag");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const registerObsidianEffects = require("../plugins/combat/effects/ObsidianArmour.EquipmentEffects");
const Graceful = require("../plugins/items/GracefulOutfit.plugin");
const VoidEquipment = require("../plugins/items/VoidEquipment.plugin");
const BarrowsEquipment = require("../plugins/items/BarrowsEquipment.plugin");
const EquipmentStats = require("../plugins/interface/EquipmentStats.plugin");

function item(id) {
  return { getId: () => id };
}

function playerWithEquipment(overrides) {
  const items = new Array(14).fill(null).map(() => item(0));
  for (const [slot, id] of Object.entries(overrides)) {
    items[Number(slot)] = item(id);
  }
  return {
    isPlayer: () => true,
    getAsPlayer() { return this; },
    getEquipment: () => ({ getItems: () => items }),
    getUpdateFlag: () => ({ flag: () => {} }),
    items,
  };
}

/** A fake plugin api that keeps modifiers, hooks and custom-event listeners. */
function buildApi(overrides = {}) {
  const listeners = new Map();
  const noop = () => {};
  const api = {
    core: { Bank, Equipment, ItemIdentifiers, CombatType, Flag, WeaponInterfaceManager, ItemDefinition },
    onCustomEvent(name, handler) {
      listeners.set(name, [...(listeners.get(name) ?? []), handler]);
    },
    emitCustomEvent(name, payload) {
      for (const handler of listeners.get(name) ?? []) handler(payload);
    },
    onNpcDialogueCondition: noop,
    registerCombatEffectiveLevelModifier: noop,
    registerMagicDamageBonusModifier: noop,
    registerMeleeHitModifier: noop,
    registerMeleeAttackAccuracyModifier: noop,
    registerRunEnergyRestoreModifier: noop,
    registerBonusProvider: noop,
    registerMeleeDefenseModifier: noop,
    registerRangedDefenseModifier: noop,
    registerMagicDefenseModifier: noop,
    onCombatHitRoll: noop,
    onCombatHitDamage: noop,
    onPlayerDealtDamage: noop,
    onCombatHitResolved: noop,
    onPlayerLogin: noop,
    onPlayerLogout: noop,
    onCanEquip: noop,
    onItemDropPolicy: noop,
    onPlayerDeathItemDrop: noop,
    onNpcInteraction: noop,
    onItemAction: noop,
    onInterfaceActionButton: noop,
    onPlayerProcess: noop,
    getBonusManager: () => ({ update: noop }),
    getTaskManager: () => ({ submit: noop }),
    getCombatFactory: () => ({ inCombat: () => false, addPendingHit: noop }),
    sendMultiChatboxPrompt: noop,
    log: noop,
    ...overrides,
  };
  return { api, listeners };
}

test("the obsidian armour set adds 10% melee accuracy and damage, stacking with the berserker necklace", () => {
  let hitModifier;
  let accuracyModifier;
  registerObsidianEffects(buildApi({
    registerMeleeHitModifier: (modifier) => { hitModifier = modifier; },
    registerMeleeAttackAccuracyModifier: (modifier) => { accuracyModifier = modifier; },
  }).api);
  assert.equal(typeof hitModifier, "function");
  assert.equal(typeof accuracyModifier, "function");

  const weapon = 6528;
  const fullSet = { 0: ItemIdentifiers.OBSIDIAN_HELMET, 4: ItemIdentifiers.OBSIDIAN_PLATEBODY, 7: ItemIdentifiers.OBSIDIAN_PLATELEGS, 3: weapon };
  const setOnly = playerWithEquipment(fullSet);
  assert.ok(Math.abs(hitModifier(setOnly, 100) - 110) < 1e-9);
  assert.ok(Math.abs(accuracyModifier(setOnly, 100) - 110) < 1e-9);

  const withNecklace = playerWithEquipment({ ...fullSet, 2: ItemIdentifiers.BERSERKER_NECKLACE });
  assert.ok(Math.abs(hitModifier(withNecklace, 100) - 132) < 1e-9, "20% necklace * 10% set");
  assert.ok(Math.abs(accuracyModifier(withNecklace, 100) - 110) < 1e-9, "the necklace is damage only");

  const necklaceOnly = playerWithEquipment({ 2: ItemIdentifiers.BERSERKER_NECKLACE, 3: weapon });
  assert.ok(Math.abs(hitModifier(necklaceOnly, 100) - 120) < 1e-9);
  assert.equal(accuracyModifier(necklaceOnly, 100), 100);

  const noWeapon = playerWithEquipment({ 0: ItemIdentifiers.OBSIDIAN_HELMET, 4: ItemIdentifiers.OBSIDIAN_PLATEBODY, 7: ItemIdentifiers.OBSIDIAN_PLATELEGS });
  assert.equal(hitModifier(noWeapon, 100), 100, "no obsidian weapon, no bonus");
});

test("graceful pieces give 3-4% each and the full set another 10%", () => {
  const names = {
    0: "Graceful hood",
    4: "Graceful top",
    7: "Graceful legs",
    9: "Graceful gloves",
    10: "Graceful boots",
    1: "Graceful cape",
  };
  assert.equal(Graceful._test.gracefulRestoreBonusFromSlots({ 0: "Graceful hood" }, false), 0.03);
  assert.ok(Math.abs(Graceful._test.gracefulRestoreBonusFromSlots(names, false) - 0.30) < 1e-9);
  const noCape = { ...names, 1: "Spottier cape" };
  assert.ok(Math.abs(Graceful._test.gracefulRestoreBonusFromSlots(noCape, false) - 0.17) < 1e-9);
  // Wiki (Agility cape): it is a graceful cape - its own 3%, and the set's sixth piece.
  assert.ok(Math.abs(Graceful._test.gracefulRestoreBonusFromSlots(noCape, true) - 0.30) < 1e-9, "five pieces and the agility cape are the full set");
  assert.equal(Graceful._test.gracefulRestoreBonusFromSlots({ 1: "Agility cape" }, true), 0.03, "the agility cape alone restores 3%");
  assert.ok(Math.abs(Graceful._test.gracefulRestoreBonusFromSlots(names, true) - 0.30) < 1e-9, "a worn graceful cape is not counted twice");
  assert.equal(Graceful._test.gracefulRestoreBonusFromSlots({ 1: "Graceful cape (Arceuus)" }, false), 0.03);
  assert.equal(Graceful._test.gracefulRestoreBonusFromSlots({ 1: "Spottier cape", 0: "Rune full helm" }, false), 0);
});

function realEquipment(idsBySlot) {
  const items = new Array(14).fill(null).map(() => new Item(-1));
  for (const [slot, id] of Object.entries(idsBySlot)) items[Number(slot)] = new Item(id);
  return items;
}

test("void set bonus is surfaced only for a complete matching set", () => {
  const { api } = buildApi();
  VoidEquipment.register(api);

  const full = playerWithEquipment({
    0: ItemIdentifiers.VOID_MELEE_HELM,
    4: ItemIdentifiers.VOID_KNIGHT_TOP,
    7: ItemIdentifiers.VOID_KNIGHT_ROBE,
    9: ItemIdentifiers.VOID_KNIGHT_GLOVES,
  });
  const shown = { player: full, lines: [], slotWeights: {} };
  api.emitCustomEvent("equipment:effects", shown);
  assert.deepEqual(shown.lines, ["Void (melee): +10% melee accuracy and damage"]);

  full.items[9] = item(0);
  const removed = { player: full, lines: [], slotWeights: {} };
  api.emitCustomEvent("equipment:effects", removed);
  assert.deepEqual(removed.lines, [], "removing the gloves removes the displayed bonus");

  const eliteRanged = playerWithEquipment({
    0: ItemIdentifiers.VOID_RANGER_HELM,
    4: ItemIdentifiers.ELITE_VOID_TOP,
    7: ItemIdentifiers.ELITE_VOID_ROBE,
    9: ItemIdentifiers.VOID_KNIGHT_GLOVES,
  });
  const ranged = { player: eliteRanged, lines: [], slotWeights: {} };
  api.emitCustomEvent("equipment:effects", ranged);
  assert.deepEqual(ranged.lines, ["Elite void (ranged): +10% accuracy, +12.5% damage"]);

  const magic = playerWithEquipment({
    0: ItemIdentifiers.VOID_MAGE_HELM,
    4: ItemIdentifiers.VOID_KNIGHT_TOP,
    7: ItemIdentifiers.VOID_KNIGHT_ROBE,
    9: ItemIdentifiers.VOID_KNIGHT_GLOVES,
  });
  const magicShown = { player: magic, lines: [], slotWeights: {} };
  api.emitCustomEvent("equipment:effects", magicShown);
  assert.deepEqual(magicShown.lines, ["Void (magic): +45% magic accuracy"]);
});

test("void helm/top/robe/gloves swaps refresh the combat tab", () => {
  const originalAssign = WeaponInterfaceManager.assign;
  let assigned = 0;
  WeaponInterfaceManager.assign = () => { assigned++; };
  try {
    const { api } = buildApi();
    VoidEquipment.register(api);
    const player = playerWithEquipment({
      0: ItemIdentifiers.VOID_MELEE_HELM,
      4: ItemIdentifiers.VOID_KNIGHT_TOP,
      7: ItemIdentifiers.VOID_KNIGHT_ROBE,
      9: ItemIdentifiers.VOID_KNIGHT_GLOVES,
    });
    let appearanceFlags = 0;
    player.getUpdateFlag = () => ({ flag: () => { appearanceFlags++; } });

    api.emitCustomEvent("equipment:changed", { player });
    api.emitCustomEvent("equipment:changed", { player });
    assert.equal(assigned, 1, "an unchanged refresh does not reassign the tab");
    player.items[0] = item(ItemIdentifiers.VOID_RANGER_HELM);
    api.emitCustomEvent("equipment:changed", { player });
    assert.equal(assigned, 2, "a helm swap reassigns it");
    assert.equal(appearanceFlags, 2);
    player.items[9] = item(0);
    api.emitCustomEvent("equipment:changed", { player });
    assert.equal(assigned, 3, "removing a piece reassigns it");
  } finally {
    WeaponInterfaceManager.assign = originalAssign;
  }
});

test("obsidian armour and berserker necklace bonuses are surfaced", () => {
  const { api } = buildApi();
  registerObsidianEffects(api);

  const full = playerWithEquipment({
    0: ItemIdentifiers.OBSIDIAN_HELMET,
    4: ItemIdentifiers.OBSIDIAN_PLATEBODY,
    7: ItemIdentifiers.OBSIDIAN_PLATELEGS,
    3: 6528,
    2: ItemIdentifiers.BERSERKER_NECKLACE,
  });
  const shown = { player: full, lines: [], slotWeights: {} };
  api.emitCustomEvent("equipment:effects", shown);
  assert.deepEqual(shown.lines, [
    "Obsidian armour: +10% melee accuracy and damage",
    "Berserker necklace: +20% melee damage",
  ]);

  full.items[3] = item(0);
  const unarmed = { player: full, lines: [], slotWeights: {} };
  api.emitCustomEvent("equipment:effects", unarmed);
  assert.deepEqual(unarmed.lines, [], "the bonuses need an obsidian weapon");

  full.items[3] = item(6528);
  full.items[0] = item(0);
  const noHelm = { player: full, lines: [], slotWeights: {} };
  api.emitCustomEvent("equipment:effects", noHelm);
  assert.deepEqual(noHelm.lines, ["Berserker necklace: +20% melee damage"]);
});

test("obsidian weapon/necklace/armour swaps refresh the combat tab", () => {
  const originalAssign = WeaponInterfaceManager.assign;
  let assigned = 0;
  WeaponInterfaceManager.assign = () => { assigned++; };
  try {
    const { api } = buildApi();
    registerObsidianEffects(api);
    const player = playerWithEquipment({
      0: ItemIdentifiers.OBSIDIAN_HELMET,
      4: ItemIdentifiers.OBSIDIAN_PLATEBODY,
      7: ItemIdentifiers.OBSIDIAN_PLATELEGS,
      3: 6528,
    });
    api.emitCustomEvent("equipment:changed", { player });
    api.emitCustomEvent("equipment:changed", { player });
    assert.equal(assigned, 1);
    player.items[3] = item(4151);
    api.emitCustomEvent("equipment:changed", { player });
    assert.equal(assigned, 2);
    player.items[2] = item(ItemIdentifiers.BERSERKER_NECKLACE);
    api.emitCustomEvent("equipment:changed", { player });
    assert.equal(assigned, 3);
  } finally {
    WeaponInterfaceManager.assign = originalAssign;
  }
});

test("graceful effects and weights cover every colour variant", () => {
  const { api } = buildApi();
  Graceful.register(api);

  const defaultSet = playerWithEquipment({ 0: 11850, 1: 11852, 4: 11854, 7: 11856, 9: 11858, 10: 11860 });
  const shown = { player: defaultSet, lines: [], slotWeights: {} };
  api.emitCustomEvent("equipment:effects", shown);
  assert.deepEqual(shown.lines, ["Graceful set: +30% run energy restore"]);
  assert.equal(Object.values(shown.slotWeights).reduce((sum, kg) => sum + kg, 0), -25);

  const arceuusSet = playerWithEquipment({ 0: 13579, 1: 13581, 4: 13583, 7: 13585, 9: 13587, 10: 13589 });
  const recoloured = { player: arceuusSet, lines: [], slotWeights: {} };
  api.emitCustomEvent("equipment:effects", recoloured);
  assert.deepEqual(recoloured.lines, shown.lines);
  assert.deepEqual(recoloured.slotWeights, shown.slotWeights, "a recolour never changes the weight");

  defaultSet.items[1] = item(0);
  const noCape = { player: defaultSet, lines: [], slotWeights: {} };
  api.emitCustomEvent("equipment:effects", noCape);
  assert.deepEqual(noCape.lines, [], "five pieces alone do not complete the set effect");
  assert.equal(Object.values(noCape.slotWeights).reduce((sum, kg) => sum + kg, 0), -21);
});

test("graceful restoration is recomputed from the worn pieces after death and relog", () => {
  const { api } = buildApi();
  Graceful.register(api);
  const ids = { 0: 11850, 1: 11852, 4: 11854, 7: 11856, 9: 11858, 10: 11860 };

  assert.ok(Math.abs(Graceful._test.energyRestoreBonus(playerWithEquipment(ids)) - 0.30) < 1e-9);
  assert.ok(Math.abs(Graceful._test.energyRestoreBonus(playerWithEquipment(ids)) - 0.30) < 1e-9, "a relog rebuilds the same bonus");
  assert.equal(Graceful._test.energyRestoreBonus(playerWithEquipment({})), 0, "lost pieces grant nothing");
  assert.ok(Math.abs(Graceful._test.gracefulRestoreBonusFromSlots({
    0: "Graceful hood (Arceuus)",
    1: "Graceful cape (Trailblazer)",
    4: "Graceful top (Hallowed)",
    7: "Graceful legs (Varlamore)",
    9: "Graceful gloves (Kourend)",
    10: "Graceful boots (Agility Arena)",
  }, false) - 0.30) < 1e-9, "mixed recolours still complete the set");
});

function barrowsPlayer({ equipmentIds = {}, inventoryItems = [], coins = 1_000_000 } = {}) {
  const items = realEquipment(equipmentIds);
  const inventory = [...inventoryItems];
  const messages = [];
  const flags = [];
  const counts = { equipment: 0, inventory: 0, paid: 0 };
  const equipment = {
    getItems: () => items,
    get: (slot) => items[slot],
    set: (slot, newItem) => { items[slot] = newItem; },
    refreshItems: () => { counts.equipment++; },
  };
  const inventoryContainer = {
    getItems: () => inventory,
    refreshItems: () => { counts.inventory++; },
    getAmount: (id) => (id === 995 ? coins : 0),
    deleteNumber: (id, amount) => { if (id === 995) { counts.paid += amount; coins -= amount; } },
  };
  const player = {
    isPlayer: () => true,
    isNpc: () => false,
    getAsPlayer() { return this; },
    getEquipment: () => equipment,
    getInventory: () => inventoryContainer,
    getUpdateFlag: () => ({ flag: (flag) => flags.push(flag) }),
    sendMessage: (message) => messages.push(message),
    getCombat: () => ({ getTarget: () => null }),
  };
  return { player, items, inventory, messages, flags, counts, get coins() { return coins; } };
}

test("barrows degradation reports each stage, breaks at 0 and refreshes the panels", () => {
  const { api } = buildApi();
  BarrowsEquipment.register(api);
  const { Barrows } = require("../dist/game/content/combat/Barrows");
  const { player, items, messages, flags, counts } = barrowsPlayer({ equipmentIds: { 0: 4716 } });

  for (let i = 0; i < 250; i++) BarrowsEquipment._test.degradeEquipment(player);
  // rsprox 227/00086:294617-294622: red "<Brother>'s <part> has degraded slightly.", on first use (pristine -> 100) too.
  assert.deepEqual(messages, ["<col=ef1020>Dharok's helmet has degraded slightly.</col>", "<col=ef1020>Dharok's helmet has degraded slightly.</col>"]);
  assert.equal(counts.equipment, 250);
  assert.equal(counts.inventory, 250);
  assert.equal(flags.length, 250, "the appearance flag redraws the worn model");

  for (let i = 0; i < 750; i++) BarrowsEquipment._test.degradeEquipment(player);
  assert.equal(messages.at(-1), "Your Dharok's helm has fully degraded and can no longer be used.");
  assert.equal(messages.filter((message) => message.includes("degraded slightly")).length, 4, "pristine -> 100, 75, 50, 25");
  assert.ok(Barrows.isBroken(items[0].getId()));
  assert.equal(BarrowsEquipment._test.durability(items[0]), 0);
});

test("the degrade line names the part as recorded: helmet, hood, body, legs (have), skirt", () => {
  const { api } = buildApi();
  BarrowsEquipment.register(api);
  const expected = [
    [0, 4716, "Dharok's helmet has"], [0, 4708, "Ahrim's hood has"], [4, 4720, "Dharok's body has"],
    [7, 4722, "Dharok's legs have"], [7, 4759, "Verac's skirt has"], [7, 4738, "Karil's skirt has"],
  ];
  for (const [slot, id, text] of expected) {
    const { player, messages } = barrowsPlayer({ equipmentIds: { [slot]: id } });
    BarrowsEquipment._test.degradeEquipment(player);
    assert.deepEqual(messages, [`<col=ef1020>${text} degraded slightly.</col>`], `${id}`);
  }
});

test("an Echo Ahrim's piece degrades through its own staged ids", () => {
  const { api } = buildApi();
  BarrowsEquipment.register(api);
  const { Barrows } = require("../dist/game/content/combat/Barrows");
  const { ItemIds } = require("../dist/util/IdEnums");
  Barrows.registerVariantStages(ItemIds.AHRIMS_HOOD, [
    ItemIds.ECHO_AHRIMS_HOOD_100, ItemIds.ECHO_AHRIMS_HOOD_75, ItemIds.ECHO_AHRIMS_HOOD_50,
    ItemIds.ECHO_AHRIMS_HOOD_25, ItemIds.ECHO_AHRIMS_HOOD_0,
  ], ItemIds.ECHO_AHRIMS_HOOD);
  const { player, items, messages } = barrowsPlayer({ equipmentIds: { 0: 30445 } });

  for (let i = 0; i < 250; i++) BarrowsEquipment._test.degradeEquipment(player);
  assert.equal(items[0].getId(), 30525, "Echo ahrim's hood 75");
  assert.equal(Barrows.baseItemId(items[0].getId()), 4708);
  assert.deepEqual(messages, ["<col=ef1020>Echo ahrim's hood has degraded slightly.</col>", "<col=ef1020>Echo ahrim's hood has degraded slightly.</col>"]);

  for (let i = 0; i < 750; i++) BarrowsEquipment._test.degradeEquipment(player);
  assert.equal(items[0].getId(), 30543, "Echo ahrim's hood 0");
  assert.equal(Barrows.isBroken(items[0].getId()), true);
  assert.equal(BarrowsEquipment._test.durability(items[0]), 0);
});

test("barrows weapon degradation refreshes the weapon interface and stage name", () => {
  const originalAssign = WeaponInterfaceManager.assign;
  let assigned = 0;
  WeaponInterfaceManager.assign = () => { assigned++; };
  try {
    const { api } = buildApi();
    BarrowsEquipment.register(api);
    const { Barrows } = require("../dist/game/content/combat/Barrows");
    const { player, items, counts } = barrowsPlayer({ equipmentIds: { 3: 4718 } });
    BarrowsEquipment._test.degradeEquipment(player);
    assert.equal(assigned, 1);
    assert.equal(counts.equipment, 1);
    assert.equal(Barrows.baseItemId(items[3].getId()), 4718);
    assert.equal(items[3].getDefinition().getName(), "Dharok's greataxe 100");
  } finally {
    WeaponInterfaceManager.assign = originalAssign;
  }
});

test("barrows repair restores the base item and reports the cost", () => {
  const originalAssign = WeaponInterfaceManager.assign;
  let assigned = 0;
  WeaponInterfaceManager.assign = () => { assigned++; };
  try {
    const { api } = buildApi();
    BarrowsEquipment.register(api);
    const damagedHelm = new Item(4716);
    BarrowsEquipment._test.setDurability(damagedHelm, 500);
    const damagedAxe = new Item(4718);
    BarrowsEquipment._test.setDurability(damagedAxe, 900);
    const { player, inventory, messages, flags } = barrowsPlayer({
      inventoryItems: [damagedHelm, damagedAxe],
    });

    BarrowsEquipment._test.repairAll(player);
    assert.equal(damagedHelm.getId(), 4716, "the helm returns to its base id");
    assert.equal(damagedAxe.getId(), 4718, "the weapon returns to its base id");
    assert.equal(damagedHelm.getMetaValue("barrows"), undefined, "repair clears the durability");
    assert.ok(messages.at(-1).includes("has been repaired for"), messages.at(-1));
    assert.equal(assigned, 1, "a repaired weapon reassigns the weapon interface");
    assert.ok(flags.length > 0);
    assert.equal(inventory.length, 2);
  } finally {
    WeaponInterfaceManager.assign = originalAssign;
  }
});

test("barrows amulet of the damned crumbles and the target rows read the new equipment", () => {
  const { api } = buildApi();
  BarrowsEquipment.register(api);
  const { Barrows } = require("../dist/game/content/combat/Barrows");
  const amulet = new Item(Barrows.AMULET_OF_THE_DAMNED_FULL);
  amulet.setMetaValue("barrows", { remaining: 1 });
  const { player, items, messages, counts } = barrowsPlayer({ equipmentIds: { 2: Barrows.AMULET_OF_THE_DAMNED_FULL } });
  items[2] = amulet;

  BarrowsEquipment._test.degradeEquipment(player);
  assert.equal(items[2].getId(), -1);
  assert.ok(messages.includes("Your amulet of the damned crumbles to dust."));
  assert.equal(counts.equipment, 1);

  items[2] = new Item(4081);
  assert.ok(EquipmentStats._test.getTargetBonuses(player).undead, "a salve amulet shows its target bonus");
  items[2] = new Item(Barrows.AMULET_OF_THE_DAMNED_FULL);
  assert.equal(EquipmentStats._test.getTargetBonuses(player).undead, undefined,
    "replacing it refreshes the target rows from the worn equipment");
});

test("Verac's Defiler hits for certain, through prayer, and for 1 more against monsters", (t) => {
  const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
  const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
  const hooks = {};
  const { api } = buildApi({
    onCombatHitRoll: (handler) => { hooks.roll = handler; },
    onCombatHitDamage: (handler) => { hooks.damage = handler; },
    getCombatFactory: () => ({ inCombat: () => false, addPendingHit() {}, fullVeracs: (entity) => entity.veracs === true }),
  });
  BarrowsEquipment.register(api);
  const attacker = { veracs: true, isNpc: () => false, isPlayer: () => true };
  const monster = { isNpc: () => true, isPlayer: () => false };
  const player = { isNpc: () => false, isPlayer: () => true };

  // The order PendingHit uses: the roll hooks, then the damage hooks on the rolled hitsplat.
  const swing = (target, rolled, combatType = CombatType.MELEE) => {
    const roll = { attacker, target, combatType, forceAccurate: false, forceMaxHit: false, bypassProtectionPrayer: false };
    hooks.roll(roll);
    const damage = new HitDamage(rolled, rolled > 0 ? HitMask.RED : HitMask.BLUE);
    hooks.damage?.({ attacker, target, combatType, hit: {}, damage, accurate: roll.forceAccurate });
    return { roll, damage: damage.getDamage() };
  };

  t.mock.method(Math, "random", () => 0);
  const proc = swing(monster, 6);
  assert.equal(proc.roll.forceAccurate, true);
  assert.equal(proc.roll.bypassProtectionPrayer, true);
  assert.equal(proc.damage, 7, "a Defiler hit on a monster does 1 extra damage");
  assert.equal(swing(monster, 0).damage, 1, "even when the damage roll was 0");
  assert.equal(swing(player, 6).damage, 6, "no extra damage against players");
  assert.equal(swing(monster, 6, CombatType.RANGED).damage, 6, "only melee attacks proc");

  Math.random.mock.mockImplementation(() => 0.9);
  const ordinary = swing(monster, 6);
  assert.equal(ordinary.roll.forceAccurate, false);
  assert.equal(ordinary.damage, 6, "an ordinary hit is unchanged");

  Math.random.mock.mockImplementation(() => 0);
  attacker.veracs = false;
  assert.equal(swing(monster, 6).damage, 6, "the set must be complete");
});

test("the equipment panel shows weight and set effects and re-renders on an equipment change", () => {
  const { api } = buildApi();
  Graceful.register(api);
  EquipmentStats.register(api);
  // The panel reads Player's carried weight, which asks PluginManager for graceful's slot weights.
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  if (!PluginManager.customEventHooks.get("equipment:weights")?.length) {
    Graceful.register(PluginManager.createApi("GracefulOutfit"));
  }

  const sent = [];
  const messages = [];
  const items = realEquipment({ 0: 11850, 1: 11852, 4: 11854, 7: 11856, 9: 11858, 10: 11860 });
  const player = {
    getInterfaceId: () => 84,
    sendMessage: (message) => messages.push(message),
    getPacketSender: () => ({
      sendString: (text, uid) => sent.push({ text, uid }),
      sendInterfaceRemoval: () => {},
      sendVarbit: () => player.getPacketSender(),
    }),
    getBonusManager: () => ({
      update: () => {},
      getAttackBonus: () => new Array(14).fill(0),
      getDefenceBonus: () => new Array(14).fill(0),
      getOtherBonus: () => new Array(14).fill(0),
    }),
    getEquipment: () => ({ getItems: () => items }),
    getInventory: () => ({ getItems: () => [] }),
    getCarriedWeightGrams() { return Player.prototype.getCarriedWeightGrams.call(this); },
    getWeapon: () => null,
    getBaseAttackSpeed: () => 4,
    getCombat: () => ({ getTarget: () => null }),
    getUpdateFlag: () => ({ flag: () => {} }),
  };

  api.emitCustomEvent("equipment:changed", { player });
  const weightRow = () => sent.filter((entry) => entry.uid === ((84 << 16) | 50)).at(-1).text;
  assert.equal(weightRow(), "-25 kg");
  assert.ok(EquipmentStats._test.describeEffects(player).lines.includes("Graceful set: +30% run energy restore"));
  assert.deepEqual(messages, [], "set effects are shown in the panel, not spammed in chat");

  items[1] = new Item(-1);
  api.emitCustomEvent("equipment:changed", { player });
  assert.equal(weightRow(), "-21 kg");
  assert.ok(!EquipmentStats._test.describeEffects(player).lines.some((line) => line.startsWith("Graceful set:")));
});

// Wiki (Weight): the Equipment Stats screen shows whole kilograms; 9.979 kg shows 9 kg, -4.535 kg shows -4 kg.
test("the equipment panel weight drops the fraction toward zero", () => {
  const weight = (grams) => EquipmentStats._test.getWeight({ getCarriedWeightGrams: () => grams });
  assert.equal(`${weight(9979)} kg`, "9 kg");
  assert.equal(`${weight(-4535)} kg`, "-4 kg");
  assert.equal(`${weight(-500)} kg`, "0 kg");
  assert.equal(`${weight(0)} kg`, "0 kg");
});

test("Skillcape.forId resolves every cape variant", () => {
  const { Skillcape } = require("../dist/game/model/Skillcape");
  for (const id of [9747, 9748, 10639]) {
    assert.equal(Skillcape.forId(id), Skillcape.ATTACK);
  }
  assert.equal(Skillcape.forId(9771), Skillcape.AGILITY);
  assert.equal(Skillcape.forId(9813), Skillcape.QUEST_POINT);
  assert.equal(Skillcape.forId(123456), undefined);
});

test("all six Barrows families Check pristine and each used quarter in inventory and equipment", () => {
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  let action;
  const { api } = buildApi({ onItemAction: (handler) => { if (typeof handler === "function") action = handler; } });
  api.core.CacheDefinitions = CacheDefinitions;
  BarrowsEquipment.register(api);
  const bases = [4708, 4710, 4712, 4714, 4716, 4718, 4720, 4722, 4724, 4726, 4728, 4730,
    4732, 4734, 4736, 4738, 4745, 4747, 4749, 4751, 4753, 4755, 4757, 4759];
  for (const base of bases) {
    const item = new Item(base);
    const { player, messages } = barrowsPlayer();
    const invoke = (worn, option) => {
      const definition = CacheDefinitions.getItem(item.getId());
      const event = { player, item, itemId: item.getId(), slot: 0, handled: false,
        interfaceId: worn ? Equipment.INVENTORY_INTERFACE_ID : 3214,
        clickType: worn ? 2 : definition.inventoryActions.indexOf(option ?? "Check") + 1 };
      if (option) event.option = option;
      action(event);
      return event.handled;
    };
    for (const worn of [false, true]) {
      assert.equal(invoke(worn), true, base);
      assert.match(messages.at(-1), /: This item is pristine\.$/);
    }
    for (const remaining of [999, 751, 750, 501, 500, 251, 250, 1]) {
      BarrowsEquipment._test.setDurability(item, remaining);
      const expected = Math.ceil(((remaining - 1) % 250 + 1) * 100 / 250);
      for (const worn of [false, true]) {
        assert.equal(invoke(worn), true, `${base}/${remaining}`);
        assert.ok(messages.at(-1).endsWith(`: ${expected}% remaining until the next degradation.`));
        assert.equal(BarrowsEquipment._test.durability(item), remaining, "Check consumes no charge");
      }
    }
    assert.equal(invoke(true, "Remove"), false, "Remove remains available");
    BarrowsEquipment._test.setDurability(item, 0);
    assert.equal(invoke(true), false, "broken equipment has no Check");
  }
});

test("Barrows login task uses eligible combat ticks only, preserves stages and repairs exact costs", () => {
  const assign = WeaponInterfaceManager.assign;
  WeaponInterfaceManager.assign = () => {};
  try {
    let login, logout, task, combat = false, cycle = 0;
    const { api } = buildApi({
      onPlayerLogin: (handler) => { login = handler; },
      onPlayerLogout: (handler) => { logout = handler; },
      getTaskManager: () => ({ submit: (submitted) => { task = submitted; } }),
      getCombatFactory: () => ({ inCombat: () => combat }),
    });
    api.core.World = { getProcessCycle: () => cycle };
    BarrowsEquipment.register(api);
    const { Barrows } = require("../dist/game/content/combat/Barrows");
    for (const base of [4708, 4716, 4724, 4732, 4745, 4753]) {
      const fixture = barrowsPlayer({ equipmentIds: { 0: base } });
      const { player, items, inventory, counts } = fixture;
      inventory.push(new Item(base));
      login({ player });
      const tick = (count) => { for (let i = 0; i < count; i++) { cycle++; task.execute(); } };
      // Combat for the gear starts on a swing, either side's (issue 6061).
      const swing = () => api.emitCustomEvent("combat:attack-started", { attacker: player, target: {} });
      combat = false;
      tick(1000);
      assert.equal(items[0].getId(), base, "idle does not degrade");
      combat = true;
      tick(50);
      assert.equal(items[0].getId(), base, "a target picked but not yet swung at does not degrade");
      swing();
      tick(1);
      assert.equal(BarrowsEquipment._test.durability(items[0]), 999, "combat entry spends one point");
      assert.equal(Barrows.stageOf(items[0].getId()), 0);
      tick(89);
      assert.equal(BarrowsEquipment._test.durability(items[0]), 999);
      tick(1);
      assert.equal(BarrowsEquipment._test.durability(items[0]), 998, "one further point per 90 ticks");
      assert.equal(inventory[0].getId(), base, "inventory gear does not wear");
      for (const remaining of [750, 500, 250, 0]) {
        tick((BarrowsEquipment._test.durability(items[0]) - remaining) * 90);
        assert.equal(items[0].getId(), Barrows.stageItemId(base, [750, 500, 250, 0].indexOf(remaining) + 1));
        const saved = JSON.parse(JSON.stringify(items[0]));
        items[0] = new Item(saved.id, saved.amount, saved.meta);
        logout({ player }); login({ player });
        combat = false; tick(100);
        assert.equal(BarrowsEquipment._test.durability(items[0]), remaining, "serialized item survives relog and idle");
        combat = true;
        // Re-entry consumes a point on its first swing; do it before the next accelerated interval.
        swing();
        if (remaining) tick(1);
      }
      BarrowsEquipment._test.repairAll(player);
      assert.equal(counts.paid, 60000);
      assert.equal(items[0].getId(), base);
      assert.equal(items[0].getMetaValue("barrows"), undefined);
      assert.equal(fixture.coins, 940000);
    }
  } finally { WeaponInterfaceManager.assign = assign; }
});

test("Check distinguishes every pristine Echo Ahrim piece from its used 100% variant", () => {
  const { Barrows } = require("../dist/game/content/combat/Barrows");
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  let action;
  const { api } = buildApi({ onItemAction: (handler) => { if (typeof handler === "function") action = handler; } });
  api.core.CacheDefinitions = CacheDefinitions;
  BarrowsEquipment.register(api);
  for (const part of ["HOOD", "STAFF", "ROBETOP", "ROBESKIRT"]) {
    const plain = ItemIdentifiers[`AHRIMS_${part}`];
    const pristine = ItemIdentifiers[`ECHO_AHRIMS_${part}`];
    const stages = [100, 75, 50, 25, 0].map((stage) => ItemIdentifiers[`ECHO_AHRIMS_${part}_${stage}`]);
    Barrows.registerVariantStages(plain, stages, pristine);
    assert.equal(Barrows.isPristine(plain), true);
    for (const [id, expected] of [[pristine, ": This item is pristine."],
      [stages[0], ": 100% remaining until the next degradation."]]) {
      assert.equal(Barrows.isPristine(id), id === pristine);
      const item = new Item(id);
      const { player, messages } = barrowsPlayer();
      for (const worn of [false, true]) {
        const event = { player, item, itemId: id, slot: 0, handled: false,
          interfaceId: worn ? Equipment.INVENTORY_INTERFACE_ID : 3214,
          clickType: worn ? 2 : CacheDefinitions.getItem(id).inventoryActions.indexOf("Check") + 1 };
        action(event);
        assert.equal(event.handled, true, `${part} ${id}`);
        assert.ok(messages.at(-1).endsWith(expected), messages.at(-1));
        assert.equal(item.getId(), id);
        assert.equal(item.getMetaValue("barrows"), undefined, "Check leaves metadata untouched");
      }
    }
  }
});

const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const registerJusticiarEffects = require("../plugins/combat/effects/JusticiarArmour.EquipmentEffects");

function setTexts(api, player) {
  const request = { player, lines: [], slotWeights: {}, setTexts: [] };
  api.emitCustomEvent("equipment:effects", request);
  return request.setTexts;
}

const GUTHANS = {
  [Equipment.HEAD_SLOT]: 4724,
  [Equipment.WEAPON_SLOT]: 4726,
  [Equipment.BODY_SLOT]: 4728,
  [Equipment.LEG_SLOT]: 4730,
};

// Enum 3047 is the panel's text by worn_items_set_text: 3 Guthan's, 2003 with the amulet of the damned.
test("a full Barrows set reports its brother's set text, the damned text with the amulet", () => {
  const { api } = buildApi();
  api.onCustomEvent("equipment:effects", BarrowsEquipment._test.addSetTexts);
  const player = playerWithEquipment(GUTHANS);
  player.getEquipment = () => ({ getItems: () => player.items, get: (slot) => player.items[slot] });
  assert.deepEqual(setTexts(api, player), [3]);
  player.items[Equipment.AMULET_SLOT] = item(12851);
  assert.deepEqual(setTexts(api, player), [2003]);
  player.items[Equipment.WEAPON_SLOT] = item(0);
  assert.deepEqual(setTexts(api, player), [], "the set needs the warspear");
  const degraded = playerWithEquipment({ ...GUTHANS, [Equipment.BODY_SLOT]: 4916 });
  assert.deepEqual(setTexts(api, degraded), [3], "a degraded piece still counts");
});

test("void, obsidian and justiciar sets report their set texts", () => {
  const { api } = buildApi();
  VoidEquipment.register(api);
  registerObsidianEffects(api);
  api.registerIncomingDamageModifier = () => {};
  registerJusticiarEffects(api);
  const voidSet = (helm, top, robe) => playerWithEquipment({ 0: helm, 4: top, 7: robe, 9: ItemIdentifiers.VOID_KNIGHT_GLOVES });
  assert.deepEqual(setTexts(api, voidSet(ItemIdentifiers.VOID_MELEE_HELM, ItemIdentifiers.ELITE_VOID_TOP, ItemIdentifiers.ELITE_VOID_ROBE)), [10]);
  assert.deepEqual(setTexts(api, voidSet(ItemIdentifiers.VOID_RANGER_HELM, ItemIdentifiers.VOID_KNIGHT_TOP, ItemIdentifiers.VOID_KNIGHT_ROBE)), [11]);
  assert.deepEqual(setTexts(api, voidSet(ItemIdentifiers.VOID_RANGER_HELM, ItemIdentifiers.ELITE_VOID_TOP, ItemIdentifiers.ELITE_VOID_ROBE)), [12]);
  assert.deepEqual(setTexts(api, voidSet(ItemIdentifiers.VOID_MAGE_HELM, ItemIdentifiers.VOID_KNIGHT_TOP, ItemIdentifiers.VOID_KNIGHT_ROBE)), [13]);
  assert.deepEqual(setTexts(api, voidSet(ItemIdentifiers.VOID_MAGE_HELM, ItemIdentifiers.ELITE_VOID_TOP, ItemIdentifiers.ELITE_VOID_ROBE)), [14]);

  const obsidian = playerWithEquipment({
    0: ItemIdentifiers.OBSIDIAN_HELMET, 4: ItemIdentifiers.OBSIDIAN_PLATEBODY, 7: ItemIdentifiers.OBSIDIAN_PLATELEGS,
  });
  assert.deepEqual(setTexts(api, obsidian), [9], "the armour set shows without a TzHaar weapon");

  const justiciar = playerWithEquipment({
    0: ItemIdentifiers.JUSTICIAR_FACEGUARD, 4: ItemIdentifiers.JUSTICIAR_CHESTGUARD, 7: ItemIdentifiers.JUSTICIAR_LEGGUARDS,
  });
  assert.deepEqual(setTexts(api, justiciar), [15]);
  justiciar.items[0] = item(0);
  assert.deepEqual(setTexts(api, justiciar), []);
});

test("the equipment effects panel's set text varbit follows the worn set", () => {
  const { api } = buildApi();
  api.core.CacheDefinitions = CacheDefinitions;
  api.onPlayerProcess = () => {};
  api.onInterfaceActionButton = () => {};
  api.getBonusManager = () => ({ update: () => {} });
  let login;
  api.onPlayerLogin = (handler) => { login = handler; };
  EquipmentStats.register(api);
  api.onCustomEvent("equipment:effects", BarrowsEquipment._test.addSetTexts);
  VoidEquipment.register(buildApi().api);
  api.onCustomEvent("equipment:effects", VoidEquipment._test.addVoidEffects);

  const varbit = CacheDefinitions.getVarbitId("worn_items_set_text");
  assert.equal(varbit, 10535);
  const varbits = new Map();
  const sent = [];
  const player = playerWithEquipment(GUTHANS);
  const sender = {
    getVarbit: (id) => varbits.get(id) ?? 0,
    sendVarbit(id, value) { varbits.set(id, value); sent.push(value); return sender; },
  };
  player.getPacketSender = () => sender;
  player.getInterfaceId = () => -1;

  login({ player });
  assert.equal(varbits.get(varbit), 3, "Guthan's shows its Infestation text from login");
  api.emitCustomEvent("equipment:changed", { player });
  assert.deepEqual(sent, [3], "an unchanged set is not resent");

  Object.assign(player.items, {
    0: item(ItemIdentifiers.VOID_MELEE_HELM), 4: item(ItemIdentifiers.VOID_KNIGHT_TOP),
    7: item(ItemIdentifiers.VOID_KNIGHT_ROBE), 9: item(ItemIdentifiers.VOID_KNIGHT_GLOVES),
  });
  api.emitCustomEvent("equipment:changed", { player });
  assert.equal(varbits.get(varbit), 10);

  player.items.fill(item(0));
  api.emitCustomEvent("equipment:changed", { player });
  assert.equal(varbits.get(varbit), 0, "no set brings back the default line");
});
