// Run after `yarn build`: node --test tests/toxic-staff.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { ItemIds } = require("../dist/util/IdEnums");

const ToxicStaff = require("../plugins/items/ToxicStaffOfTheDead.plugin");

const poisoned = [];
let itemAction;
ToxicStaff.register({
  core: {
    ItemIdentifiers: ItemIds,
    Bank: {},
    CombatFactory: { poisonEntity: (target, severity, orb) => poisoned.push({ target, severity, orb }) },
  },
  persistAttribute() {},
  onItemAction(handler) { itemAction = handler; },
  onItemOnItem() {},
  onCustomEvent() {},
  onCombatHitResolved() {},
  onPlayerProcess() {},
  onPlayerDeathItemDrop() {},
});

function item(id, meta = {}) {
  const value = {
    id,
    meta: { ...meta },
    getId() { return this.id; },
    setId(next) { this.id = next; },
    getMetaValue(key) { return this.meta[key]; },
    setMetaValue(key, next) {
      if (next === undefined) delete this.meta[key];
      else this.meta[key] = next;
    },
  };
  return value;
}

function createPlayer({ weapon = null, head = -1, inCombat = true, scales = 0, inventorySlots = 10 } = {}) {
  const equipment = new Array(14).fill(null).map(() => item(0));
  if (weapon) equipment[Equipment.WEAPON_SLOT] = weapon;
  if (head > 0) equipment[Equipment.HEAD_SLOT] = item(head);
  const attributes = new Map();
  const inventoryItems = scales > 0 ? [item(ItemIds.ZULRAHS_SCALES)] : [];
  const messages = [];
  return {
    attributes,
    messages,
    equipment,
    getEquipment: () => ({ get: (slot) => equipment[slot], refreshItems: () => {} }),
    getInventory: () => ({
      getAmount: () => scales,
      deleteNumber: (id, amount) => { scales = Math.max(0, scales - (amount ?? 1)); },
      getFreeSlots: () => inventorySlots,
      getAddableAmount: (item) => (inventorySlots > 0 ? item.getAmount() : 0),
      addItem: () => {},
      refreshItems: () => {},
    }),
    getCombat: () => ({ getTarget: () => (inCombat ? {} : null) }),
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (message) => messages.push(message),
    isPlayer: () => true,
    getAsPlayer() { return this; },
    inventoryItems,
  };
}

test("the staff uses ten scales on entering combat and ten more per minute", () => {
  const staff = item(ItemIds.TOXIC_STAFF_OF_THE_DEAD, { "toxic-staff-charges": 100 });
  const player = createPlayer({ weapon: staff });
  ToxicStaff._test.processCombatUpkeep(player);
  assert.equal(ToxicStaff._test.charges(staff), 90, "combat entry spends ten");
  ToxicStaff._test.processCombatUpkeep(player);
  assert.equal(ToxicStaff._test.charges(staff), 90, "under a minute spends nothing");
  player.attributes.set("toxic-staff:combat-charge-at", Date.now() - 61 * 1000);
  ToxicStaff._test.processCombatUpkeep(player);
  assert.equal(ToxicStaff._test.charges(staff), 80);

  const idle = createPlayer({ weapon: staff, inCombat: false });
  idle.attributes.set("toxic-staff:combat-charge-at", Date.now());
  ToxicStaff._test.processCombatUpkeep(idle);
  assert.equal(idle.attributes.get("toxic-staff:combat-charge-at"), null, "leaving combat resets the timer");
});

test("charged hits have a 25% venom chance, guaranteed with a serpentine helm on NPCs", () => {
  poisoned.length = 0;
  const staff = item(ItemIds.TOXIC_STAFF_OF_THE_DEAD, { "toxic-staff-charges": 100 });
  const player = createPlayer({ weapon: staff });
  const npc = { isNpc: () => true, isVenomed: () => false };
  const hit = { isAccurate: () => true, getTotalDamage: () => 5 };
  const original = Math.random;
  try {
    Math.random = () => 0.9;
    ToxicStaff._test.onHitResolved({ attacker: player, target: npc, hit });
    assert.equal(poisoned.length, 0, "outside the roll");
    Math.random = () => 0.1;
    ToxicStaff._test.onHitResolved({ attacker: player, target: npc, hit });
    assert.deepEqual(poisoned.at(-1), { target: npc, severity: 6, orb: 2 });

    const helmed = createPlayer({ weapon: staff, head: ItemIds.SERPENTINE_HELM });
    Math.random = () => 0.9;
    ToxicStaff._test.onHitResolved({ attacker: helmed, target: npc, hit });
    assert.equal(poisoned.length, 2, "the helm guarantees the proc on an NPC");
  } finally {
    Math.random = original;
  }
});

test("scales charge the staff and uncharging returns them", () => {
  const staff = item(ItemIds.TOXIC_STAFF_UNCHARGED_);
  const player = createPlayer({ weapon: staff, scales: 500 });
  ToxicStaff._test.chargeStaff({
    player,
    usedItem: staff,
    usedWithItem: item(ItemIds.ZULRAHS_SCALES),
    usedItemId: ItemIds.TOXIC_STAFF_UNCHARGED_,
    usedWithItemId: ItemIds.ZULRAHS_SCALES,
    handled: false,
  });
  assert.equal(staff.getId(), ItemIds.TOXIC_STAFF_OF_THE_DEAD);
  assert.equal(ToxicStaff._test.charges(staff), 500);

  const topUp = createPlayer({ weapon: staff, scales: 500 });
  ToxicStaff._test.chargeStaff({
    player: topUp,
    usedItem: staff,
    usedWithItem: item(ItemIds.ZULRAHS_SCALES),
    usedItemId: ItemIds.TOXIC_STAFF_OF_THE_DEAD,
    usedWithItemId: ItemIds.ZULRAHS_SCALES,
    handled: false,
  });
  assert.equal(ToxicStaff._test.charges(staff), 1000);

  const uncharged = createPlayer({ weapon: staff });
  ToxicStaff._test.uncharge({ player: uncharged, item: staff });
  assert.equal(staff.getId(), ItemIds.TOXIC_STAFF_UNCHARGED_);
  assert.equal(ToxicStaff._test.charges(staff), 0);
});


test('charging leaves unrelated target items and their materials untouched', () => {
  const target=item(12924),material=item(ItemIds.ZULRAHS_SCALES),player=createPlayer();
  player.getInventory=()=>({getAmount:()=>100,deleteNumber:()=>{throw Error('unrelated charge consumed material');}});
  const event={player,usedItem:material,usedWithItem:target,usedItemId:material.getId(),usedWithItemId:target.getId()};
  ToxicStaff._test.chargeStaff(event);
  assert.equal(event.handled,undefined);assert.deepEqual(target.meta,{});
});

test('"item:fill-charges" hands out a full staff, charging an uncharged one; other items are left alone', () => {
  for (const [id, charged] of [
    [ItemIds.TOXIC_STAFF_OF_THE_DEAD, ItemIds.TOXIC_STAFF_OF_THE_DEAD],
    [ItemIds.TOXIC_STAFF_UNCHARGED_, ItemIds.TOXIC_STAFF_OF_THE_DEAD],
    [ItemIds.TOXIC_STAFF_DEADMAN_, ItemIds.TOXIC_STAFF_DEADMAN_],
    [ItemIds.TOXIC_STAFF_UNCHARGED__3, ItemIds.TOXIC_STAFF_DEADMAN_],
  ]) {
    const staff = item(id);
    const event = { item: staff, handled: false };
    ToxicStaff._test.fillCharges(event);
    assert.equal(event.handled, true, `${id}`);
    assert.equal(staff.getId(), charged, `${id}`);
    assert.equal(ToxicStaff._test.charges(staff), ToxicStaff._test.MAX_CHARGES, `${id}`);
  }
  const other = item(12924);
  const event = { item: other, handled: false };
  ToxicStaff._test.fillCharges(event);
  assert.equal(event.handled, false);
  assert.deepEqual(other.meta, {});
});

test("the Deadman toxic staff charges, uncharges, checks, saves at the poison roll and goes through fill-charges", () => {
  const staff = item(ItemIds.TOXIC_STAFF_UNCHARGED__3);
  const p = createPlayer({ weapon: staff, scales: 500 });
  ToxicStaff._test.chargeStaff({
    player: p, usedItem: staff, usedWithItem: item(ItemIds.ZULRAHS_SCALES),
    usedItemId: ItemIds.TOXIC_STAFF_UNCHARGED__3, usedWithItemId: ItemIds.ZULRAHS_SCALES, handled: false,
  });
  assert.equal(staff.getId(), ItemIds.TOXIC_STAFF_DEADMAN_);
  assert.equal(ToxicStaff._test.charges(staff), 500);
  const event = { player: p, item: staff, itemId: staff.getId(), option: "Check", handled: false };
  itemAction(event);
  assert.equal(event.handled, true);
  assert.equal(p.messages.at(-1), "Your toxic staff has 500 charges left.");
  const uncharged = createPlayer({ weapon: staff });
  assert.equal(ToxicStaff._test.uncharge({ player: uncharged, item: staff }), true);
  assert.equal(staff.getId(), ItemIds.TOXIC_STAFF_UNCHARGED__3);
  assert.equal(ToxicStaff._test.charges(staff), 0);

  poisoned.length = 0;
  const charged = item(ItemIds.TOXIC_STAFF_DEADMAN_, { "toxic-staff-charges": 100 });
  const wielder = createPlayer({ weapon: charged });
  const npc = { isNpc: () => true, isVenomed: () => false };
  const hit = { isAccurate: () => true, getTotalDamage: () => 5 };
  const original = Math.random;
  try {
    Math.random = () => 0.1;
    ToxicStaff._test.onHitResolved({ attacker: wielder, target: npc, hit });
    assert.equal(poisoned.length, 1);
  } finally {
    Math.random = original;
  }
});
