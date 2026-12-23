// Run after `yarn build`: node --test tests/amulet-of-the-damned.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { Barrows } = require("../dist/game/content/combat/Barrows");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { Bank } = require("../dist/game/model/container/impl/Bank");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const BarrowsEquipment = require("../plugins/items/BarrowsEquipment.plugin");

let dropPolicy;
let deathDrop;
let dealtDamage;
let hitResolved;
BarrowsEquipment.register({
  core: { Bank, PlayerDeathTask: { isPvpDeath: () => false } },
  onNpcDialogueCondition() {},
  getBonusManager: () => ({ update() {} }),
  getTaskManager: () => ({ submit() {} }),
  getCombatFactory: () => ({ inCombat: () => false, fullGuthans: () => false, fullAhrims: () => false, fullKarils: () => false, fullTorags: () => false }),
  registerBonusProvider() {},
  registerMeleeDefenseModifier() {},
  registerRangedDefenseModifier() {},
  registerMagicDefenseModifier() {},
  registerMeleeHitModifier() {},
  onCombatHitRoll() {},
  onCombatHitDamage() {},
  onPlayerDealtDamage(handler) { dealtDamage = handler; },
  onCombatHitResolved(handler) { hitResolved = handler; },
  onPlayerLogin() {},
  onPlayerLogout() {},
  onCanEquip() {},
  onItemDropPolicy(handler) { dropPolicy = handler; },
  onPlayerDeathItemDrop(handler) { deathDrop = handler; },
  onNpcInteraction() {},
  onItemAction() {},
  onCustomEvent() {},
  sendMultiChatboxPrompt() {},
});

function item(id) {
  return {
    id,
    getId() { return this.id; },
    setId(next) { this.id = next; return this; },
    getMetaValue() { return undefined; },
    setMetaValue() {},
  };
}

function playerWearing(ids) {
  const items = new Array(14).fill(null).map(() => item(-1));
  for (const [slot, id] of Object.entries(ids)) items[slot] = item(id);
  return { getEquipment: () => ({ getItems: () => items, get: (slot) => items[slot] }) };
}

const DHAROKS_SET = {
  [Equipment.HEAD_SLOT]: 4716,
  [Equipment.WEAPON_SLOT]: 4718,
  [Equipment.BODY_SLOT]: 4720,
  [Equipment.LEG_SLOT]: 4722,
};

test("the amulet of the damned only empowers a complete, unbroken Barrows set", () => {
  const full = playerWearing({ ...DHAROKS_SET, [Equipment.AMULET_SLOT]: Barrows.AMULET_OF_THE_DAMNED_FULL });
  assert.equal(Barrows.hasDamnedSet(full, "dharoks"), true);
  assert.equal(Barrows.hasDamnedSet(playerWearing(DHAROKS_SET), "dharoks"), false, "no amulet, no bonus");

  const broken = playerWearing({
    ...DHAROKS_SET,
    [Equipment.HEAD_SLOT]: Barrows.stageItemId(4716, 4),
    [Equipment.AMULET_SLOT]: Barrows.AMULET_OF_THE_DAMNED,
  });
  assert.equal(Barrows.hasDamnedSet(broken, "dharoks"), false, "a broken piece breaks the set");
});

test("the Barrows death hook leaves both amulets alone: NeverKeptOnDeath destroys a used one", () => {
  const full = item(Barrows.AMULET_OF_THE_DAMNED_FULL);
  const fullEvent = { player: {}, item: full, handled: false };
  deathDrop(fullEvent);
  assert.equal(full.getId(), Barrows.AMULET_OF_THE_DAMNED_FULL, "the tradeable full amulet is kept");
  assert.equal(fullEvent.handled, false);

  const used = item(Barrows.AMULET_OF_THE_DAMNED);
  const usedEvent = { player: {}, item: used, handled: false };
  deathDrop(usedEvent);
  assert.equal(used.getId(), Barrows.AMULET_OF_THE_DAMNED);
  assert.equal(usedEvent.handled, false);
});

test("an intact amulet can be dropped while a used one is destroyed", () => {
  const full = item(Barrows.AMULET_OF_THE_DAMNED_FULL);
  assert.equal(dropPolicy({ player: {}, item: full, handled: false }), undefined);
  assert.equal(full.getId(), Barrows.AMULET_OF_THE_DAMNED_FULL);

  const used = item(Barrows.AMULET_OF_THE_DAMNED);
  assert.equal(dropPolicy({ player: {}, item: used, handled: false }), undefined);
  assert.equal(used.getId(), -1);
});

const AHRIMS_SET = {
  [Equipment.HEAD_SLOT]: 4708,
  [Equipment.WEAPON_SLOT]: 4710,
  [Equipment.BODY_SLOT]: 4712,
  [Equipment.LEG_SLOT]: 4714,
};

/** An accurate 20-damage magic hit; `primary` false is a victim a burst or barrage caught. */
function magicHit(primary) {
  const splat = { multiplied: false, multiplyDamage() { this.multiplied = true; }, getDamage: () => 20 };
  return {
    splat,
    getHandleAfterHitEffects: () => true,
    isPrimaryTarget: () => primary,
    isAccurate: () => true,
    getCombatType: () => CombatType.MAGIC,
    getTotalDamage: () => 20,
    getHits: () => [splat],
    updateTotalDamage() {},
  };
}

// The damned Ahrim's damage boost and the damned Dharok's reflection belong to the hit on the target the spell
// was cast on: an Ice Barrage's caught victims run the spell's after-hit effects but trigger neither.
test("damned set effects skip a barrage's caught victims and keep the primary target", (t) => {
  t.mock.method(Math, "random", () => 0);
  const ahrims = playerWearing({ ...AHRIMS_SET, [Equipment.AMULET_SLOT]: Barrows.AMULET_OF_THE_DAMNED_FULL });
  const dharoks = { ...playerWearing({ ...DHAROKS_SET, [Equipment.AMULET_SLOT]: Barrows.AMULET_OF_THE_DAMNED_FULL }),
    isPlayer: () => true, getAsPlayer() { return this; }, getHitpoints: () => 99 };
  const reflected = [];
  const caster = { ...ahrims, isNpc: () => false, isPlayer: () => true, getAsPlayer() { return this; },
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (damage) => reflected.push(damage) }) }) };

  for (const primary of [false, true]) {
    const hit = magicHit(primary);
    dealtDamage({ player: caster, target: dharoks, hit });
    hitResolved({ attacker: caster, target: dharoks, hit });
    const who = primary ? "the primary target" : "a caught victim";
    assert.equal(hit.splat.multiplied, primary, `damned Ahrim's boost on ${who}`);
    assert.equal(reflected.length, primary ? 1 : 0, `damned Dharok's reflection from ${who}`);
  }
});
