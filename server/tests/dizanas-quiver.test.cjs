// Run after `yarn build`: node --test tests/dizanas-quiver.test.cjs
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Ammunition } = require('../dist/game/content/combat/ranged/RangedData');
const { BonusManager } = require('../dist/game/model/equipment/BonusManager');
const { Misc } = require('../dist/util/Misc');
const Quiver = require('../plugins/items/DizanasQuiver.plugin');

const core = PluginManager.getCoreApi();
const { Equipment, Item, ItemIdentifiers: I } = core;
const SLOT = { group: 387, child: 28 };

function fakePlayer({ cape = I.DIZANAS_QUIVER, weapon = I.TWISTED_BOW, ammo = null, ranged = 99 } = {}) {
  const worn = Array.from({ length: 14 }, () => new Item(-1, 0));
  if (cape) worn[Equipment.CAPE_SLOT] = new Item(cape, 1);
  if (weapon) worn[Equipment.WEAPON_SLOT] = new Item(weapon, 1);
  if (ammo) worn[Equipment.AMMUNITION_SLOT] = new Item(ammo[0], ammo[1]);
  const attributes = new Map();
  const varps = new Map();
  const messages = [];
  const carried = new Map();
  const bonuses = new BonusManager();
  const equipment = {
    getItems: () => worn,
    get: (slot) => worn[slot],
    set: (slot, item) => { worn[slot] = item; },
    refreshItems() {},
  };
  const inventory = {
    contains: (id) => carried.has(id),
    getAmount: (id) => carried.get(id) ?? 0,
    getFreeSlots: () => 27,
    getAddableAmount: (item) => item.getAmount(),
    adds(id, amount) { carried.set(id, (carried.get(id) ?? 0) + amount); return inventory; },
    add(item) { carried.set(item.getId(), (carried.get(item.getId()) ?? 0) + item.getAmount()); return inventory; },
    deleteNumber(id, amount) {
      const left = (carried.get(id) ?? 0) - amount;
      if (left > 0) carried.set(id, left); else carried.delete(id);
    },
    getItems: () => [...carried].map(([id, amount]) => new Item(id, amount)),
    deleteAtSlot(slot, amount) { inventory.deleteNumber([...carried.keys()][slot], amount); },
    refreshItems() {},
  };
  const sentStrings = [];
  const sentItems = [];
  const subInterfaces = [];
  const sounds = [];
  const varbits = new Map();
  let interfaceId = -1;
  const location = { getX: () => 3000, getY: () => 3500 };
  const player = {
    worn, varps, varbits, messages, carried, sentStrings, sentItems, subInterfaces, sounds,
    getInterfaceId: () => interfaceId,
    setInterfaceId: (id) => { interfaceId = id; },
    getLocation: () => location,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getEquipment: () => equipment,
    getInventory: () => inventory,
    getBonusManager: () => bonuses,
    // Base levels, as equip checks read them: Ranged as given, the rest 99.
    getSkillManager: () => ({ getMaxLevel: (skill) => (skill === core.Skill.RANGED ? ranged : 99), getCombatLevel: () => 126 }),
    getPacketSender() {
      const sender = {
        sendConfig: (id, value) => { varps.set(id, value); return sender; },
        sendVarbit: (id, value) => { varbits.set(id, value); return sender; },
        sendInterfaceRemoval: () => sender,
        sendSubInterface: (target, group) => { interfaceId = group; subInterfaces.push([target, group]); return sender; },
        sendString: (text, uid) => { sentStrings.push([uid, text]); return sender; },
        sendItemOnInterfaces: (uid, itemId, amount) => { sentItems.push([uid, itemId, amount]); return sender; },
        sendItemOnInterface: (uid, itemId, slot, amount) => { sentItems.push([uid, itemId, amount]); return sender; },
        sendSound: (id) => { sounds.push(id); return sender; },
        sendTypedMessage: (type, message) => { messages.push(type === core.ChatType.SPAM ? `spam: ${message}` : message); return sender; },
      };
      return sender;
    },
    sendMessage: (message) => messages.push(message),
    isPlayer: () => true,
  };
  return player;
}

function click(player, op) {
  const event = { player, groupId: SLOT.group, childId: SLOT.child, opId: op, action: op, handled: false };
  Quiver.slotClicked(event);
  assert.equal(event.handled, true);
}

function rangedStrength(player) {
  BonusManager.update(player);
  return player.getBonusManager().getOtherBonus()[BonusManager.RANGED_STRENGTH];
}

let loginHandlers = [];
let shouldKeepHandlers = [];
let deathDropHandlers = [];

before(async () => {
  await CachePipeline.initialize();
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  const api = PluginManager.createApi('DizanasQuiver');
  const onPlayerLogin = api.onPlayerLogin;
  api.onPlayerLogin = (handler) => { loginHandlers.push(handler); return onPlayerLogin?.(handler); };
  const onShouldKeepItemOnDeath = api.onShouldKeepItemOnDeath;
  api.onShouldKeepItemOnDeath = (handler) => { shouldKeepHandlers.push(handler); return onShouldKeepItemOnDeath?.(handler); };
  const onPlayerDeathItemDrop = api.onPlayerDeathItemDrop;
  api.onPlayerDeathItemDrop = (handler) => { deathDropHandlers.push(handler); return onPlayerDeathItemDrop?.(handler); };
  Quiver.register(api);
});

test('an empty quiver sends -1 for its item, not item 0 (the "Dwarf remains")', () => {
  const player = fakePlayer();
  for (const handler of loginHandlers) handler({ player });
  assert.equal(player.varps.get(Quiver.VARP.ITEM), -1);
  assert.equal(player.varps.get(Quiver.VARP.AMOUNT), 0);
});

test("the gameframe enables the quiver slot's ops, so a left-click reaches the server", () => {
  const { encodeGameframeFlags, encodeWidgetSetFlagsRange } = require('../dist/net/protocol/ClientProtocol');
  const expected = encodeWidgetSetFlagsRange((387 << 16) | 28, -1, -1, (1 << 1) | (1 << 2) | (1 << 10));
  for (const root of [161, 164, 548]) {
    assert.ok(encodeGameframeFlags(root).some((packet) => packet.equals(expected)), `root ${root}`);
  }
});

test('Fill moves the worn arrows into the quiver; with none worn, the Wiki message', () => {
  const player = fakePlayer({ ammo: [I.DRAGON_ARROW, 100] });
  click(player, 2);
  assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_ARROW, amount: 100 });
  assert.equal(player.worn[Equipment.AMMUNITION_SLOT].getId(), -1);
  assert.equal(player.varps.get(Quiver.VARP.ITEM), I.DRAGON_ARROW);
  assert.equal(player.varps.get(Quiver.VARP.AMOUNT), 100);

  const empty = fakePlayer();
  click(empty, 2);
  assert.equal(empty.messages.at(-1), '<col=ff3045>You have nothing in your worn quiver to fill your Dizana\'s Quiver with.', 'in red (rsprox 238/04144.txt:23998)');
});

test('Swap wears the stored ammo only at its Ranged level: no dragon arrows at 50 Ranged', () => {
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  const archer = fakePlayer({ ammo: [I.DRAGON_ARROW, 10] });
  click(archer, 2); // Fill: the dragon arrows into the quiver
  const low = fakePlayer({ ammo: [I.RUNE_ARROW, 10], ranged: 50 });
  low.setAttribute('dizanas-quiver', archer.getAttribute('dizanas-quiver'));
  click(low, 2); // Swap
  assert.equal(low.worn[Equipment.AMMUNITION_SLOT].getId(), I.RUNE_ARROW, 'the rune arrows stay worn');
  assert.deepEqual(Quiver.stored(low), { id: I.DRAGON_ARROW, amount: 10 }, 'the dragon arrows stay stored');
});

test('only arrows and bolts go in, and only of the type already there', () => {
  const blessing = fakePlayer({ ammo: [I.HOLY_BLESSING, 1] });
  click(blessing, 2);
  assert.equal(Quiver.stored(blessing), null);
  const javelins = fakePlayer({ ammo: [I.DRAGON_JAVELIN, 50] });
  click(javelins, 2);
  assert.equal(Quiver.stored(javelins), null, 'no javelins (Wiki)');

  const mixed = fakePlayer({ ammo: [I.DRAGON_ARROW, 10] });
  click(mixed, 2);
  mixed.worn[Equipment.AMMUNITION_SLOT] = new Item(I.RUNE_ARROW, 10);
  // Filled now: op 2 is Swap. Fill only shows on an empty slot.
  click(mixed, 2);
  assert.deepEqual(Quiver.stored(mixed), { id: I.RUNE_ARROW, amount: 10 }, 'swapped');
  assert.equal(mixed.worn[Equipment.AMMUNITION_SLOT].getId(), I.DRAGON_ARROW);
});

test('wielding the arrows the quiver holds adds them to it; the worn ammo stays on', () => {
  const player = fakePlayer({ ammo: [I.RUNE_ARROW, 100] });
  click(player, 2); // Fill: 100 rune arrows into the quiver
  player.worn[Equipment.AMMUNITION_SLOT] = new Item(I.AMETHYST_ARROW, 50);
  player.carried.set(I.RUNE_ARROW, 30);
  assert.equal(PluginManager.emitCanEquip(player, Equipment.AMMUNITION_SLOT, new Item(I.RUNE_ARROW, 30)), false, 'the equip is taken');
  assert.deepEqual(Quiver.stored(player), { id: I.RUNE_ARROW, amount: 130 });
  assert.equal(player.carried.has(I.RUNE_ARROW), false);
  assert.equal(player.worn[Equipment.AMMUNITION_SLOT].getId(), I.AMETHYST_ARROW, 'the amethyst arrows stay worn');

  // Other arrows, or the worn ammo's own kind, equip as usual.
  player.carried.set(I.DRAGON_ARROW, 5);
  assert.equal(PluginManager.emitCanEquip(player, Equipment.AMMUNITION_SLOT, new Item(I.DRAGON_ARROW, 5)), null);
  player.carried.set(I.AMETHYST_ARROW, 5);
  assert.equal(PluginManager.emitCanEquip(player, Equipment.AMMUNITION_SLOT, new Item(I.AMETHYST_ARROW, 5)), null);
  // A rule check of an item not carried as that stack (a preset's) is left alone.
  assert.equal(PluginManager.emitCanEquip(player, Equipment.AMMUNITION_SLOT, new Item(I.RUNE_ARROW, 7)), null);
  // Swap still wears the stored ammo: its own can-equip check is not taken for a wield.
  click(player, 2);
  assert.equal(player.worn[Equipment.AMMUNITION_SLOT].getId(), I.RUNE_ARROW);
  assert.deepEqual(Quiver.stored(player), { id: I.AMETHYST_ARROW, amount: 50 });
});

test('Quiver-Remove puts the ammo in the inventory', () => {
  const player = fakePlayer({ ammo: [I.DRAGON_ARROW, 40] });
  click(player, 2);
  click(player, 1);
  assert.equal(player.carried.get(I.DRAGON_ARROW), 40);
  assert.equal(Quiver.stored(player), null);
  assert.equal(player.varps.get(Quiver.VARP.ITEM), -1);
  assert.equal(player.messages.at(-1), "spam: You remove the ammo from Dizana's Quiver.", 'rsprox 238/04144.txt:23330');
});

test('the bow fires the quiver when the ammo slot holds something it can\'t fire', () => {
  const player = fakePlayer({ ammo: [I.DRAGON_ARROW, 100] });
  click(player, 2);
  player.worn[Equipment.AMMUNITION_SLOT] = new Item(I.HOLY_BLESSING, 1);
  assert.equal(Ammunition.getFor(player), Ammunition.getForItem(I.DRAGON_ARROW));

  // The arrows' ranged strength counts as if worn.
  const wornArrows = fakePlayer({ ammo: [I.DRAGON_ARROW, 100] });
  const blessingStrength = Number(core.ItemDefinition.forId(I.HOLY_BLESSING).getBonuses()?.[11] ?? 0);
  assert.equal(rangedStrength(player), rangedStrength(wornArrows) + blessingStrength - 0);
});

test('the ammo slot comes first when the weapon can fire it (Wiki)', () => {
  const player = fakePlayer({ ammo: [I.RUNE_ARROW, 100] });
  click(player, 2);
  player.worn[Equipment.AMMUNITION_SLOT] = new Item(I.DRAGON_ARROW, 50);
  assert.equal(Quiver.firedAmmunition(player), null);
  assert.equal(Ammunition.getFor(player), Ammunition.getForItem(I.DRAGON_ARROW));

  // A crossbow can't fire the quiver's arrows: its bolts in the ammo slot are fired.
  const crossbow = fakePlayer({ weapon: I.RUNE_CROSSBOW, ammo: [I.DRAGON_ARROW, 100] });
  click(crossbow, 2);
  crossbow.worn[Equipment.AMMUNITION_SLOT] = new Item(I.RUNITE_BOLTS, 50);
  assert.equal(Quiver.firedAmmunition(crossbow), null);
});

test("Dizana's max cape is a worn blessed quiver: filled, it fires and adds Sunfire (#1596)", () => {
  for (const cape of [I.DIZANAS_MAX_CAPE, I.DIZANAS_MAX_CAPE_L_]) {
    const player = fakePlayer({ cape, ammo: [I.DRAGON_ARROW, 100] });
    click(player, 2);
    assert.equal(player.worn[Equipment.AMMUNITION_SLOT].getId(), -1, 'Fill empties the ammo slot');
    assert.equal(Ammunition.getFor(player), Ammunition.getForItem(I.DRAGON_ARROW), `item ${cape}`);
    assert.equal(PluginManager.checkRangedAmmo(player, 1, true), true);
    assert.equal(sunfireBonuses(player)[4], 10, 'blessed: no charges needed');
  }
  // Broken, it's no quiver at all; its death rules are broken-items.json's.
  const broken = fakePlayer({ cape: I.DIZANAS_MAX_CAPE_BROKEN_, ammo: [I.DRAGON_ARROW, 100] });
  click(broken, 2);
  assert.equal(Quiver.firedAmmunition(broken), null);
  assert.equal(Quiver._test.stageOf(I.DIZANAS_MAX_CAPE), null, 'the quiver plugin leaves its death to broken-items');
});

test('without a quiver worn, its ammo is not fired', () => {
  const player = fakePlayer({ ammo: [I.DRAGON_ARROW, 100] });
  click(player, 2);
  player.worn[Equipment.CAPE_SLOT] = new Item(-1, 0);
  assert.equal(Quiver.firedAmmunition(player), null);
  assert.equal(PluginManager.checkRangedAmmo(player, 1, true), null);
});

// #4882 review: a dark bow fires two arrows, but from a quiver holding one it fires one, so it never pays or drops two.
test('a dark bow firing from a quiver holding one arrow fires one, not two', () => {
  const { RangedCombatMethod } = core;
  const player = fakePlayer({ weapon: I.DARK_BOW });
  player.getWeapon = () => core.WeaponInterfaces.DARK_BOW;
  player.setAttribute('dizanas-quiver', { id: I.RUNE_ARROW, amount: 1 });
  assert.equal(core.WeaponProfiles.ranged(player)?.ammoRequired, 2, 'the dark bow wants two');
  assert.equal(RangedCombatMethod.arrowsPerShot(player), 1, 'one arrow stored, one fired');
  player.setAttribute('dizanas-quiver', { id: I.RUNE_ARROW, amount: 5 });
  assert.equal(RangedCombatMethod.arrowsPerShot(player), 2, 'enough stored: both arrows');
});

test('shots use up the quiver: 20% break, the rest drop, and it runs out', () => {
  const player = fakePlayer({ ammo: [I.DRAGON_ARROW, 3] });
  click(player, 2);
  assert.equal(PluginManager.checkRangedAmmo(player, 1, true), true);
  const getRandom = Misc.getRandom;
  const drops = [];
  const registerLocation = core.ItemOnGroundManager.registerLocation;
  core.ItemOnGroundManager.registerLocation = (who, item) => drops.push(item.getAmount());
  try {
    Misc.getRandom = () => 10; // breaks
    assert.equal(PluginManager.decrementRangedAmmo(player, null, 1), true);
    assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_ARROW, amount: 2 });
    Misc.getRandom = () => 50; // drops
    PluginManager.decrementRangedAmmo(player, { getX: () => 0 }, 2);
    assert.deepEqual(drops, [2]);
    assert.equal(Quiver.stored(player), null);
    // No line as it empties (rsprox 227/00096:101682); the next attempt names it.
    assert.ok(!player.messages.includes('You have run out of ammunition!'));
    assert.equal(player.varps.get(Quiver.VARP.ITEM), -1);
  } finally {
    Misc.getRandom = getRandom;
    core.ItemOnGroundManager.registerLocation = registerLocation;
  }
});

test("quiver shots are fired ammunition: saving and extra shots apply", () => {
  const player = fakePlayer({ ammo: [I.DRAGON_ARROW, 10] });
  click(player, 2);
  const api = PluginManager.createApi("QuiverAmmoSavingTest");
  api.onCustomEvent("ranged:ammo-saving", (event) => {
    if (event.player !== player) return;
    event.saved = 1;
    event.extra = 2;
  });
  const getRandom = Misc.getRandom;
  try {
    Misc.getRandom = () => 10; // the two rolled shots break
    assert.equal(PluginManager.decrementRangedAmmo(player, null, 3), true);
    // 10 - 2 broken + 2 extra; the one saved shot was never rolled.
    assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_ARROW, amount: 10 });
  } finally {
    Misc.getRandom = getRandom;
  }
});

test("every quiver stage is a cape with the Wiki's +18 ranged attack and +3 ranged strength", () => {
  for (const id of [I.DIZANAS_QUIVER_UNCHARGED_, I.DIZANAS_QUIVER, I.BLESSED_DIZANAS_QUIVER]) {
    const definition = core.ItemDefinition.forId(id);
    assert.equal(definition.getEquipmentType().getSlot(), Equipment.CAPE_SLOT, `item ${id}`);
    assert.equal(definition.getBonuses()[4], 18, `ranged attack ${id}`);
    assert.equal(definition.getBonuses()[11], 3, `ranged strength ${id}`);
    assert.equal(definition.getRequirements()[4], 75, `ranged level ${id}`);
  }
});

function splinterEvent(player, amount) {
  player.carried.set(I.SUNFIRE_SPLINTERS, amount);
  const splinters = new Item(I.SUNFIRE_SPLINTERS, amount);
  const quiver = player.worn[Equipment.CAPE_SLOT];
  return {
    player, usedItem: splinters, usedWithItem: quiver,
    usedItemId: I.SUNFIRE_SPLINTERS, usedWithItemId: quiver.getId(), handled: false,
  };
}

test('sunfire splinters charge up to 20,000, and uncharging returns them', () => {
  const player = fakePlayer();
  const event = splinterEvent(player, 100);
  assert.equal(Quiver._test.chargeWithSplinters(event), true);
  assert.equal(player.worn[Equipment.CAPE_SLOT].getId(), I.DIZANAS_QUIVER);
  assert.equal(Quiver._test.itemCharges(player.worn[Equipment.CAPE_SLOT]), 100);
  assert.equal(player.carried.has(I.SUNFIRE_SPLINTERS), false);
  assert.match(player.messages.at(-1), /It now has 100 charges/);

  const capped = fakePlayer();
  Quiver._test.chargeWithSplinters(splinterEvent(capped, 30000));
  assert.equal(Quiver._test.itemCharges(capped.worn[Equipment.CAPE_SLOT]), 20000);
  assert.equal(capped.carried.get(I.SUNFIRE_SPLINTERS), 10000);

  assert.equal(Quiver._test.uncharge({ player: capped, item: capped.worn[Equipment.CAPE_SLOT] }), true);
  assert.equal(capped.worn[Equipment.CAPE_SLOT].getId(), I.DIZANAS_QUIVER_UNCHARGED_);
  assert.equal(Quiver._test.itemCharges(capped.worn[Equipment.CAPE_SLOT]), 0);
  assert.equal(capped.carried.get(I.SUNFIRE_SPLINTERS), 30000, 'the charge is reversible');
});

function sunfireBonuses(player) {
  const bonuses = new Array(14).fill(0);
  Quiver._test.quiverBonuses({ player, bonuses });
  return bonuses;
}

test("Dizana's Sunfire adds +10 ranged attack and +1 ranged strength to arrows and bolts", () => {
  const charged = fakePlayer({ ammo: [I.DRAGON_ARROW, 100] });
  charged.worn[Equipment.CAPE_SLOT].setMetaValue(Quiver.CHARGE_META, 5);
  assert.equal(sunfireBonuses(charged)[4], 10);
  assert.equal(sunfireBonuses(charged)[11], 1);

  const uncharged = fakePlayer({ ammo: [I.DRAGON_ARROW, 100] });
  assert.equal(sunfireBonuses(uncharged)[4], 0);

  const blessing = fakePlayer({ ammo: [I.HOLY_BLESSING, 1] });
  blessing.worn[Equipment.CAPE_SLOT].setMetaValue(Quiver.CHARGE_META, 5);
  assert.equal(sunfireBonuses(blessing)[4], 0, 'not a storable arrow/bolt');

  const quiverAmmo = fakePlayer({ ammo: [I.DRAGON_ARROW, 100] });
  click(quiverAmmo, 2);
  quiverAmmo.worn[Equipment.AMMUNITION_SLOT] = new Item(I.HOLY_BLESSING, 1);
  quiverAmmo.worn[Equipment.CAPE_SLOT].setMetaValue(Quiver.CHARGE_META, 5);
  assert.equal(sunfireBonuses(quiverAmmo)[4], 10);
});

test('one in three shots spends a charge, and exhausting it leaves the uncharged quiver', () => {
  const player = fakePlayer({ ammo: [I.DRAGON_ARROW, 100] });
  player.worn[Equipment.CAPE_SLOT].setMetaValue(Quiver.CHARGE_META, 2);
  const getRandom = Misc.getRandom;
  try {
    Misc.getRandom = () => 0;
    Quiver._test.spendCharge({ attacker: player, hit: { getCombatType: () => core.CombatType.RANGED } });
    assert.equal(Quiver._test.itemCharges(player.worn[Equipment.CAPE_SLOT]), 1);
    assert.equal(player.worn[Equipment.CAPE_SLOT].getId(), I.DIZANAS_QUIVER);
    Quiver._test.spendCharge({ attacker: player, hit: { getCombatType: () => core.CombatType.RANGED } });
    assert.equal(player.worn[Equipment.CAPE_SLOT].getId(), I.DIZANAS_QUIVER_UNCHARGED_);
    assert.equal(player.messages.at(-1), "Your Dizana's quiver has run out of charges.");
  } finally {
    Misc.getRandom = getRandom;
  }
});

test("an NPC attacker never spends the quiver charge", () => {
  const npc = { isPlayer: () => false };
  assert.doesNotThrow(() => Quiver._test.spendCharge({ attacker: npc, hit: { getCombatType: () => core.CombatType.RANGED } }));
});

test("Ava's device applies its recovery without being consumed", () => {
  const player = fakePlayer();
  const device = new Item(I.AVAS_ASSEMBLER, 1);
  player.carried.set(I.AVAS_ASSEMBLER, 1);
  const event = {
    player, usedItem: player.worn[Equipment.CAPE_SLOT], usedWithItem: device,
    usedItemId: player.worn[Equipment.CAPE_SLOT].getId(), usedWithItemId: I.AVAS_ASSEMBLER, handled: false,
  };
  assert.equal(Quiver._test.upgradeWithAva(event), true);
  assert.equal(player.getAttribute(Quiver.AVA_ATTRIBUTE), 80);
  assert.equal(player.carried.get(I.AVAS_ASSEMBLER), 1, 'the device is not consumed');
  assert.equal(Quiver._test.avaRecovery(player), 80);

  const noQuiver = fakePlayer({ cape: null });
  assert.equal(Quiver._test.avaRecovery(noQuiver), null);
});

test('Open opens cache interface 592 in the side panel, syncs ammo varps, and shows charges', () => {
  const player = fakePlayer({ cape: I.DIZANAS_QUIVER_UNCHARGED_, ammo: [I.DRAGON_ARROW, 100] });
  click(player, 2);
  assert.equal(Quiver._test.openQuiver({ player }), true);
  assert.equal(player.getInterfaceId(), 592);
  assert.deepEqual(player.subInterfaces.at(-1), [(161 << 16) | 74, 592]);
  assert.equal(player.varps.get(Quiver.VARP.ITEM), I.DRAGON_ARROW);
  assert.equal(player.varps.get(Quiver.VARP.AMOUNT), 100);
  assert.deepEqual(player.sentStrings.at(-1), [(592 << 16) | 9, 'Charges: None']);
  assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_ARROW, amount: 100 });
  assert.equal(player.carried.size, 0);

  // Clicking Remove on 592:11 moves the stored ammo to inventory and clears the varps.
  const removeEvent = { player, groupId: 592, childId: 11, opId: 1, handled: false };
  Quiver.slotClicked(removeEvent);
  assert.equal(removeEvent.handled, true);
  assert.equal(Quiver.stored(player), null);
  assert.equal(player.carried.get(I.DRAGON_ARROW), 100);
  assert.equal(player.varps.get(Quiver.VARP.ITEM), -1);
  assert.equal(player.varps.get(Quiver.VARP.AMOUNT), 0);
});

test('Open shows formatted charges for a charged quiver and blank text for a blessed quiver or max cape', () => {
  const charged = fakePlayer({ cape: I.DIZANAS_QUIVER });
  charged.worn[Equipment.CAPE_SLOT].setMetaValue(Quiver.CHARGE_META, 12345);
  assert.equal(Quiver._test.openQuiver({ player: charged }), true);
  assert.deepEqual(charged.sentStrings.at(-1), [(592 << 16) | 9, 'Charges: 12,345']);

  for (const cape of [I.BLESSED_DIZANAS_QUIVER, I.DIZANAS_MAX_CAPE, I.DIZANAS_MAX_CAPE_L_]) {
    const player = fakePlayer({ cape });
    player.carried.set(I.DIZANAS_QUIVER_UNCHARGED_, 1);
    assert.equal(Quiver._test.openQuiver({ player }), true);
    assert.deepEqual(player.sentStrings.at(-1), [(592 << 16) | 9, ''], `item ${cape}`);
  }
});

test('brutal arrows and seeking dragon arrows work with Dizana\'s quiver, and Masori assembler grants 80% saving', () => {
  assert.equal(Quiver._test.isArrowOrBolt(I.RUNE_BRUTAL), true);
  assert.equal(Quiver._test.isArrowOrBolt(I.SEEKING_DRAGON_ARROW), true);

  const player = fakePlayer({ cape: I.DIZANAS_QUIVER, ammo: [I.SEEKING_DRAGON_ARROW, 250] });
  const upgradeEvent = {
    player,
    usedItem: new Item(I.MASORI_ASSEMBLER, 1),
    usedWithItem: player.worn[Equipment.CAPE_SLOT],
    handled: false,
  };
  assert.equal(Quiver._test.upgradeWithAva(upgradeEvent), true);
  assert.equal(Quiver._test.avaRecovery(player), 80);
  assert.equal(player.varbits.get(9803), 2);

  click(player, 2);
  assert.deepEqual(Quiver.stored(player), { id: I.SEEKING_DRAGON_ARROW, amount: 250 });
  assert.equal(Quiver.firedAmmunition(player), Ammunition.SEEKING_DRAGON_ARROW);

  const fillEvent = { player, item: new Item(I.DIZANAS_QUIVER, 1), handled: false };
  Quiver._test.fillCharges(fillEvent);
  assert.equal(fillEvent.handled, true);
  assert.equal(Quiver._test.itemCharges(fillEvent.item), 20000);
});

test('using arrows/bolts on Dizana\'s quiver fills, tops up, swaps, and ignores non-ammo items', () => {
  const player = fakePlayer({ cape: null });
  const quiver = new Item(I.DIZANAS_QUIVER, 1);
  player.carried.set(I.DIZANAS_QUIVER, 1);
  player.carried.set(I.SEEKING_DRAGON_ARROW, 120);

  // Fill empty quiver directly from inventory
  const e1 = { player, usedItem: new Item(I.SEEKING_DRAGON_ARROW, 120), usedWithItem: quiver, handled: false };
  assert.equal(Quiver._test.fillFromInventory(e1), true);
  assert.deepEqual(Quiver.stored(player), { id: I.SEEKING_DRAGON_ARROW, amount: 120 });
  assert.equal(player.carried.has(I.SEEKING_DRAGON_ARROW), false);
  assert.equal(player.messages.at(-1), "spam: You put the ammo into Dizana's Quiver.");
  assert.equal(player.sounds.at(-1), 2244);

  // Top up matching ammo
  player.carried.set(I.SEEKING_DRAGON_ARROW, 30);
  const e2 = { player, usedItem: quiver, usedWithItem: new Item(I.SEEKING_DRAGON_ARROW, 30), handled: false };
  assert.equal(Quiver._test.fillFromInventory(e2), true);
  assert.deepEqual(Quiver.stored(player), { id: I.SEEKING_DRAGON_ARROW, amount: 150 });
  assert.equal(player.messages.at(-1), "spam: You put the ammo into Dizana's Quiver.");

  // Swap with different ammo
  player.carried.set(I.DRAGON_BOLTS_2, 80);
  const e3 = { player, usedItem: new Item(I.DRAGON_BOLTS_2, 80), usedWithItem: quiver, handled: false };
  assert.equal(Quiver._test.fillFromInventory(e3), true);
  assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_BOLTS_2, amount: 80 });
  assert.equal(player.carried.get(I.SEEKING_DRAGON_ARROW), 150);
  assert.equal(player.messages.at(-1), "spam: You put the ammo into Dizana's Quiver.");

  // Swap refused when inventory cannot accept the full stored stack (e.g. near-max stack)
  const origAddable = player.getInventory().getAddableAmount;
  player.getInventory().getAddableAmount = () => 10;
  try {
    const eCap = { player, usedItem: new Item(I.SEEKING_DRAGON_ARROW, 50), usedWithItem: quiver, handled: false };
    assert.equal(Quiver._test.fillFromInventory(eCap), true);
    assert.equal(player.messages.at(-1), "You don't have enough inventory space to do that.");
    assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_BOLTS_2, amount: 80 });
  } finally {
    player.getInventory().getAddableAmount = origAddable;
  }

  // Reject non-arrow/bolt ammo-slot items (javelins)
  const e4 = { player, usedItem: new Item(I.DRAGON_JAVELIN, 10), usedWithItem: quiver, handled: false };
  assert.equal(Quiver._test.fillFromInventory(e4), true);
  assert.match(player.messages.at(-1), /only hold arrows or bolts/);
  assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_BOLTS_2, amount: 80 });

  // Non-ammo-slot items (e.g. arrow shafts, knife) fall through untouched
  const msgCount = player.messages.length;
  for (const id of [52, I.KNIFE]) {
    const eSkip = { player, usedItem: new Item(id, 10), usedWithItem: quiver, handled: false };
    assert.equal(Quiver._test.fillFromInventory(eSkip), false);
    assert.equal(eSkip.handled, false);
  }
  assert.equal(player.messages.length, msgCount);
});

test("swapping ammo on a full inventory succeeds when the used stack frees its slot, and still guards stack overflow", () => {
  const { Inventory } = require('../dist/game/model/container/impl/Inventory');
  const player = fakePlayer({ cape: I.DIZANAS_QUIVER });
  const inv = new Inventory(player);
  inv.refreshItems = () => {};
  player.getInventory = () => inv;
  for (let i = 0; i < 27; i++) inv.adds(I.KNIFE, 1);
  inv.adds(I.RUNE_ARROW, 100);

  const quiver = player.worn[Equipment.CAPE_SLOT];
  assert.equal(Quiver._test.fillFromInventory({
    player, usedItem: new Item(I.RUNE_ARROW, 100), usedWithItem: quiver, handled: false,
  }), true);
  assert.deepEqual(Quiver.stored(player), { id: I.RUNE_ARROW, amount: 100 });
  assert.equal(inv.getFreeSlots(), 1);

  inv.adds(I.DRAGON_ARROW, 50);
  assert.equal(inv.getFreeSlots(), 0);
  assert.equal(Quiver._test.fillFromInventory({
    player, usedItem: new Item(I.DRAGON_ARROW, 50), usedWithItem: quiver, handled: false,
  }), true);
  assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_ARROW, amount: 50 });
  assert.equal(inv.getAmount(I.RUNE_ARROW), 100);
  assert.equal(inv.getAmount(I.DRAGON_ARROW), 0);

  // If the inventory already holds a near-max stack of the stored ammo, overflow is still refused.
  inv.deleteNumber(I.KNIFE, 1);
  inv.adds(I.DRAGON_ARROW, 2147483640);
  assert.equal(Quiver._test.fillFromInventory({
    player, usedItem: new Item(I.RUNE_ARROW, 100), usedWithItem: quiver, handled: false,
  }), true);
  assert.equal(player.messages.at(-1), "You don't have enough inventory space to do that.");
  assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_ARROW, amount: 50 });
});

test('Check reports charges and blessing progress; Venator bow does not spend quiver charges', () => {
  const player = fakePlayer({ cape: I.DIZANAS_QUIVER, weapon: I.VENATOR_BOW, ammo: [I.SEEKING_DRAGON_ARROW, 50] });
  const quiver = player.worn[Equipment.CAPE_SLOT];
  quiver.setMetaValue(Quiver.CHARGE_META, 3000);
  quiver.setMetaValue('dizanas-quiver:blessing', 3000);

  assert.equal(Quiver._test.checkQuiver({ player, item: quiver }), true);
  assert.equal(player.messages.at(-1), "Dizana's quiver has <col=ff0000>3,000 charges</col> remaining. It has made 2% progress towards being blessed.");

  // Venator bow gets Sunfire bonuses without spending quiver charges
  const origRandom = Misc.getRandom;
  Misc.getRandom = () => 0;
  try {
    Quiver._test.spendCharge({ attacker: player, hit: { getCombatType: () => core.CombatType.RANGED } });
  } finally {
    Misc.getRandom = origRandom;
  }
  assert.equal(Quiver._test.itemCharges(quiver), 3000);
});

test('blessing costs the remaining 150,000 splinters and makes Sunfire permanent', () => {
  const player = fakePlayer();
  Quiver._test.chargeWithSplinters(splinterEvent(player, 1000));
  player.carried.set(I.SUNFIRE_SPLINTERS, 149000);
  const item = player.worn[Equipment.CAPE_SLOT];
  const event = { player, item, handled: false };
  assert.equal(Quiver._test.blessAtShrine(event), true);
  assert.equal(item.getId(), I.BLESSED_DIZANAS_QUIVER);
  assert.equal(player.carried.has(I.SUNFIRE_SPLINTERS), false);
  assert.match(player.messages.at(-1), /allowing it to not need charges/);
});

test('Wilderness death below 20 breaks the quiver, drops 270,000 coins and its ammo', () => {
  const player = fakePlayer({ ammo: [I.DRAGON_ARROW, 50] });
  click(player, 2);
  const item = player.worn[Equipment.CAPE_SLOT];
  const levelAt = core.Wilderness.levelAt;
  const registerLocation = core.ItemOnGroundManager.registerLocation;
  const drops = [];
  core.Wilderness.levelAt = () => 10;
  core.ItemOnGroundManager.registerLocation = (who, dropped) => drops.push(dropped);
  try {
    assert.equal(shouldKeepHandlers[0]({ player, item }), true);
    const event = { player, killer: { isPlayer: () => true }, item, location: { getX: () => 0, getY: () => 0 }, handled: false };
    deathDropHandlers[0](event);
    assert.equal(item.getId(), I.DIZANAS_QUIVER_BROKEN_);
    assert.equal(Quiver.stored(player), null);
    assert.ok(drops.some((drop) => drop.getId() === 995 && drop.getAmount() === 270000));
    assert.ok(drops.some((drop) => drop.getId() === I.DRAGON_ARROW && drop.getAmount() === 50));
  } finally {
    core.Wilderness.levelAt = levelAt;
    core.ItemOnGroundManager.registerLocation = registerLocation;
  }
});

test('Wilderness death above 20 destroys an unlocked quiver, but keeps a locked one and its ammo loss', () => {
  const levelAt = core.Wilderness.levelAt;
  const registerLocation = core.ItemOnGroundManager.registerLocation;
  const drops = [];
  core.Wilderness.levelAt = () => 30;
  core.ItemOnGroundManager.registerLocation = (who, dropped) => drops.push(dropped);
  try {
    const unlocked = fakePlayer({ ammo: [I.DRAGON_ARROW, 50] });
    click(unlocked, 2);
    const unlockedItem = unlocked.worn[Equipment.CAPE_SLOT];
    unlockedItem.setMetaValue(Quiver.CHARGE_META, 10);
    assert.equal(shouldKeepHandlers[0]({ player: unlocked, item: unlockedItem }), null);
    const destroyed = { player: unlocked, killer: { isPlayer: () => true }, item: unlockedItem, location: { getX: () => 0, getY: () => 0 }, handled: false };
    deathDropHandlers[0](destroyed);
    assert.equal(destroyed.handled, true);
    assert.equal(unlockedItem.getId(), -1);
    assert.ok(drops.some((drop) => drop.getId() === 995 && drop.getAmount() === 9600));
    assert.ok(drops.some((drop) => drop.getId() === I.DRAGON_ARROW));

    drops.length = 0;
    const locked = fakePlayer({ cape: I.DIZANAS_QUIVER_L_, ammo: [I.DRAGON_ARROW, 50] });
    click(locked, 2);
    const lockedItem = locked.worn[Equipment.CAPE_SLOT];
    lockedItem.setMetaValue(Quiver.CHARGE_META, 10);
    assert.equal(shouldKeepHandlers[0]({ player: locked, item: lockedItem }), true);
    const kept = { player: locked, killer: { isPlayer: () => true }, item: lockedItem, location: { getX: () => 0, getY: () => 0 }, handled: false };
    deathDropHandlers[0](kept);
    assert.equal(kept.handled, false);
    assert.equal(lockedItem.getId(), I.DIZANAS_QUIVER_L_UNCHARGED_);
    assert.equal(Quiver.stored(locked), null);
    assert.equal(drops.length, 0, 'locked quivers keep nothing to drop');
  } finally {
    core.Wilderness.levelAt = levelAt;
    core.ItemOnGroundManager.registerLocation = registerLocation;
  }
});

// Native shot producer and registered quiver slot operations; no full plugin startup/World loop.
for (const outcome of ['break', 'drop']) {
  for (const replacement of ['stationary', 'different-id', 'same-id']) {
    test(`in-flight quiver ${outcome}: ${replacement} contents`, (t) => {
      const { Player } = require('../dist/game/entity/impl/player/Player');
      const { NPC } = require('../dist/game/entity/impl/npc/NPC');
      const { Location } = require('../dist/game/model/Location');
      const { NpcIdentifiers } = require('../dist/util/NpcIdentifiers');
      const { RangedWeapon } = require('../dist/game/content/combat/ranged/RangedData');
      const { RangedCombatMethod } = require('../dist/game/content/combat/method/impl/RangedCombatMethod');
      const { WeaponInterfaces } = require('../dist/game/content/combat/WeaponInterfaces');
      const { FightType } = require('../dist/game/content/combat/FightType');
      const { Task, TaskManager, ItemOnGroundManager } = core;
      const { World } = require('../dist/game/World');
      const player = new Player(null, new Location(3200, 3200));
      player.setUsername(`qflight_${outcome}_${replacement}`);
      t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
      player.getMovementQueue().reset();
      player.resetUpdating();
      const scheduled = [];
      const submit = TaskManager.submit;
      t.mock.method(TaskManager, 'submit', function (task) {
        scheduled.push(task);
        return submit.call(this, task);
      });
      t.after(() => {
        for (const task of scheduled) task.stop();
        TaskManager.process();
        const items = World.getItems();
        for (const item of ItemOnGroundManager.ownedBy(player.getUsername())) {
          const index = items.indexOf(item);
          if (index >= 0) items.splice(index, 1);
        }
      });
      const oldId = I.BRONZE_ARROW;
      const newId = replacement === 'different-id' ? I.RUNE_ARROW : oldId;
      const eq = player.getEquipment();
      const inv = player.getInventory();
      eq.set(Equipment.CAPE_SLOT, new Item(I.DIZANAS_QUIVER_UNCHARGED_, 1));
      eq.set(Equipment.WEAPON_SLOT, new Item(I.MAGIC_SHORTBOW, 1));
      eq.set(Equipment.AMMUNITION_SLOT, new Item(oldId, 3));
      player.setWeapon(WeaponInterfaces.SHORTBOW);
      player.setFightType(FightType.SHORTBOW_RAPID);
      const slot = (op) => {
        const event = { player, buttonId: (387 << 16) | 28, groupId: 387, childId: 28,
          opId: op, action: op, handled: false };
        assert.equal(PluginManager.emitInterfaceActionClick(event), true);
        assert.equal(event.handled, true);
      };
      slot(2);
      assert.deepEqual(Quiver.stored(player), { id: oldId, amount: 3 });
      if (replacement !== 'stationary') inv.adds(newId, 7);
      const stores = () => {
        const floor = ItemOnGroundManager.ownedBy(player.getUsername());
        const amount = (id) => inv.getAmount(id)
          + eq.getItems().filter(x => x.getId() === id).reduce((n, x) => n + x.getAmount(), 0)
          + (Quiver.stored(player)?.id === id ? Quiver.stored(player).amount : 0)
          + floor.filter(x => x.getItem().getId() === id).reduce((n, x) => n + x.getItem().getAmount(), 0);
        return { old: amount(oldId), other: newId === oldId ? 0 : amount(newId),
          floor: floor.map(x => [x.getItem().getId(), x.getItem().getAmount()]) };
      };
      const initial = stores();
      player.getCombat().setRangedWeapon(RangedWeapon.getFor(player));
      player.getCombat().setAmmunition(Ammunition.getFor(player));
      const target = NPC.create(NpcIdentifiers.MAN, new Location(3204, 3200));
      const method = new RangedCombatMethod();
      assert.equal(method.canAttack(player, target), true);
      const flight = Math.max(1, ...RangedCombatMethod.landingDelays(player, target).map(x => x + 1));
      assert.equal(flight, 3, 'actual same-floor NPC shot producer');
      assert.equal(player.getBaseAttackSpeed(), 3, 'native cache/style cadence');
      const getRandom = Misc.getRandom;
      let ammoRolls = 0;
      Misc.getRandom = function (max, ...args) {
        if (max === 99) { ammoRolls++; return outcome === 'break' ? 10 : 50; }
        return getRandom.call(this, max, ...args);
      };
      try { method.start(player, target); method.finished(player, target); } finally { Misc.getRandom = getRandom; }
      assert.equal(ammoRolls, 1);
      const ammoTask = scheduled.find(x => x.key === Task.DEFAULT_KEY && x.getDelay() === flight);
      assert.ok(ammoTask?.isRunning(), 'real default-key deferred ammo task');
      assert.deepEqual(stores(), initial, 'launch preserves all ammo stores');
      let selected;
      if (replacement !== 'stationary') {
        slot(1); // Full Quiver-Remove: old contents returned before refill.
        assert.equal(Quiver.stored(player), null);
        assert.equal(inv.getAmount(oldId), newId === oldId ? 10 : 3);
        inv.deleteNumber(newId, 7);
        eq.set(Equipment.AMMUNITION_SLOT, new Item(newId, 7));
        slot(2); // Canonical Fill of an empty quiver, not a same-store top-up.
        selected = player.getAttribute(Quiver.ATTRIBUTE);
        assert.deepEqual(Quiver.stored(player), { id: newId, amount: 7 });
        assert.equal(inv.getAmount(oldId), 3, 'old returned contents retained');
        assert.deepEqual(stores(), initial, 'Remove/equip/Fill conserves all stores');
      }
      for (let phase = 1; phase < flight; phase++) {
        TaskManager.process();
        assert.equal(ammoTask.isRunning(), true);
        assert.deepEqual(stores(), initial, `pre-impact task phase ${phase}`);
      }
      TaskManager.process();
      assert.equal(ammoTask.isStopped(), true, 'shot task reached terminal apply');
      if (replacement === 'stationary') {
        assert.deepEqual(Quiver.stored(player), { id: oldId, amount: 2 });
        assert.deepEqual(stores(), { old: outcome === 'break' ? 2 : 3, other: 0,
          floor: outcome === 'break' ? [] : [[oldId, 1]] });
      } else {
        // TSPS's existing swap/empty contract leaves new contents alone. No retail policy inferred.
        assert.equal(inv.getAmount(oldId), 3, 'old returned ammo is untouched');
        assert.deepEqual(Quiver.stored(player), { id: newId, amount: 7 }, 'replacement contents untouched');
        assert.equal(player.getAttribute(Quiver.ATTRIBUTE), selected, 'replacement store identity retained');
        assert.deepEqual(stores(), initial, 'replacement shot causes no cross-store debit or floor credit');
      }
    });
  }
}

// Partial removal and another pending shot leave the selected stack in place.
for (const change of ['partial removal', 'another shot']) {
  test(`in-flight quiver shot after ${change} still consumes its selected stack`, (t) => {
    const player = fakePlayer({ ammo: [I.DRAGON_ARROW, 3] });
    click(player, 2);
    const selected = player.getAttribute(Quiver.ATTRIBUTE);
    const tasks = [];
    t.mock.method(core.TaskManager, 'submit', (task) => { tasks.push(task); });
    t.mock.method(Misc, 'getRandom', () => 10); // Both shots break.
    assert.equal(PluginManager.decrementRangedAmmo(player, null, 1, 3), true);
    if (change === 'partial removal') {
      t.mock.method(player.getInventory(), 'getAddableAmount', () => 1);
      click(player, 1);
      assert.equal(player.getInventory().getAmount(I.DRAGON_ARROW), 1);
    } else {
      assert.equal(PluginManager.decrementRangedAmmo(player, null, 1, 3), true);
      tasks[1].execute();
    }
    assert.equal(player.getAttribute(Quiver.ATTRIBUTE), selected);
    assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_ARROW, amount: 2 });
    tasks[0].execute();
    assert.deepEqual(Quiver.stored(player), { id: I.DRAGON_ARROW, amount: 1 });
  });
}
