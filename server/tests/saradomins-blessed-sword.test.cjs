// Run after `yarn build`: node --test tests/saradomins-blessed-sword.test.cjs
// Issue 7935: the tear blesses a Saradomin sword, every attack uses one of 10,000 charges (full -> partly used ->
// the tear in the weapon slot), Check reports them, Revert gives the tear back at once, and a lost sword becomes the tear.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { ItemIds } = require("../dist/util/IdEnums");
const Sword = require("../plugins/items/SaradominsBlessedSword.plugin");

const CombatType = { MELEE: "melee", MAGIC: "magic" };
let prompt = null;
let chain = null;
const handlers = {};
Sword.register({
  core: {
    CombatType,
    Equipment,
    Flag: { APPEARANCE: "appearance" },
    ItemIdentifiers: ItemIds,
    WeaponInterfaceManager: { assign() {} },
    BonusManager: { update() {} },
    DialogueChainBuilder: class { constructor() { this.entries = []; } add(e) { this.entries.push(e); return this; } },
    StatementDialogue: class { constructor(i, text) { this.text = text; } },
    ActionDialogue: class { constructor(i, action) { this.action = action; } },
  },
  emitCustomEvent() {},
  onServerStartup: (handler) => handler(),
  onItemOnItem: (a, b, handler) => { handlers.combine = handler; },
  onItemAction: (name, actions) => { handlers[name] = actions; },
  onCustomEvent() {},
  onPlayerDeathItemDrop() {},
  sendMultiChatboxPrompt: (player, title, yes, onYes, no, onNo) => { prompt = { title, onYes, onNo }; },
});

function item(id, amount = 1) {
  return {
    id, amount, meta: {},
    getId() { return this.id; },
    getAmount() { return this.amount; },
    setId(next) { this.id = next; },
    getMetaValue(key) { return this.meta[key]; },
    setMetaValue(key, value) { if (value === undefined) delete this.meta[key]; else this.meta[key] = value; },
  };
}

function createPlayer({ weapon = null, inventory = [] } = {}) {
  const equipment = new Array(14).fill(null);
  equipment[Equipment.WEAPON_SLOT] = weapon;
  const items = [...inventory];
  const messages = [];
  return {
    messages, items, equipment,
    getEquipment: () => ({ getItems: () => equipment, refreshItems() {} }),
    getInventory: () => ({
      getItems: () => items,
      refreshItems() {},
      deleteAtSlot(slot, amount) { items[slot].amount -= amount; if (items[slot].amount <= 0) items[slot] = null; },
    }),
    getDialogueManager: () => ({ startDialogues(built) { chain = built; } }),
    getUpdateFlag: () => ({ flag() {} }),
    sendMessage: (message) => messages.push(message),
    isPlayer: () => true,
    getAsPlayer() { return this; },
  };
}

function swing(player, type = CombatType.MELEE) {
  const event = { attacker: player, method: { type: () => type } };
  Sword._test.onAttackStarted(event);
  Sword._test.onAttackFinished(event);
}

test("the tear blesses a Saradomin sword after the warning, and No keeps both", () => {
  const sword = item(ItemIds.SARADOMIN_SWORD);
  const tear = item(ItemIds.SARADOMINS_TEAR);
  const player = createPlayer({ inventory: [tear, sword] });
  handlers.combine({ player, usedItem: tear, usedWithItem: sword, usedItemSlot: 0, usedWithItemSlot: 1 });
  assert.match(chain.entries[0].text, /After 10,000 hits, the sword crumbles to dust/);
  chain.entries[1].action.execute();
  prompt.onNo();
  assert.equal(sword.getId(), ItemIds.SARADOMIN_SWORD);
  prompt.onYes();
  assert.deepEqual(player.items.map((i) => i?.getId() ?? null), [null, ItemIds.SARAS_BLESSED_SWORD_FULL_]);
});

test("every melee attack uses a charge; the first makes it partly used, the last leaves the tear wielded", () => {
  const sword = item(ItemIds.SARAS_BLESSED_SWORD_FULL_);
  const player = createPlayer({ weapon: sword });
  swing(player, CombatType.MAGIC);
  assert.equal(sword.getId(), ItemIds.SARAS_BLESSED_SWORD_FULL_);
  swing(player);
  assert.equal(sword.getId(), ItemIds.SARADOMINS_BLESSED_SWORD);
  handlers["Saradomin's blessed sword"].Check({ player, item: sword });
  assert.equal(player.messages.at(-1), "Your Saradomin's blessed sword has 9,999 charges remaining.");
  sword.setMetaValue("saradomins-blessed-sword", 1);
  swing(player);
  assert.equal(player.equipment[Equipment.WEAPON_SLOT].getId(), ItemIds.SARADOMINS_TEAR);
  assert.deepEqual(sword.meta, {});
});

test("Revert immediately turns the inventory sword into the tear", () => {
  const sword = item(ItemIds.SARADOMINS_BLESSED_SWORD);
  sword.setMetaValue("saradomins-blessed-sword", 40);
  const player = createPlayer({ inventory: [sword] });
  assert.equal(handlers["Saradomin's blessed sword"].Revert({ player, item: sword, slot: 0, interfaceId: 149 }), true);
  assert.equal(sword.getId(), ItemIds.SARADOMINS_TEAR);
  assert.deepEqual(sword.meta, {});
});

test("an unprotected death fully degrades the sword into the tear; a kept one stays", () => {
  const lost = item(ItemIds.SARAS_BLESSED_SWORD_FULL_);
  Sword._test.onDeathItemDrop({ item: lost, kept: false, shouldDropItems: true });
  assert.equal(lost.getId(), ItemIds.SARADOMINS_TEAR);
  const kept = item(ItemIds.SARADOMINS_BLESSED_SWORD);
  Sword._test.onDeathItemDrop({ item: kept, kept: true, shouldDropItems: true });
  assert.equal(kept.getId(), ItemIds.SARADOMINS_BLESSED_SWORD);
});
