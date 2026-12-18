// Run after `yarn build`: node --test tests/saradomins-blessed-sword.test.cjs
// Issue 7935: the tear blesses a Saradomin sword, every attack uses one of 10,000 charges (full -> partly used ->
// the tear in the weapon slot), Check reports them, Revert gives the tear back after the destroy prompt, a lost sword
// becomes the tear (and goes in a loot key like any tradeable), preset copies don't combine, and the full sword specs.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { ItemIds } = require("../dist/util/IdEnums");
const { Item } = require("../dist/game/model/Item");
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Sword = require("../plugins/items/SaradominsBlessedSword.plugin");

const CombatType = { MELEE: "melee", MAGIC: "magic" };
let prompt = null;
let chain = null;
let destroy = null;
const handlers = {};
Sword.register({
  core: {
    CombatType,
    Equipment,
    Flag: { APPEARANCE: "appearance" },
    ItemIdentifiers: ItemIds,
    Item,
    WeaponInterfaceManager: { assign() {} },
    BonusManager: { update() {} },
    DialogueChainBuilder: class { constructor() { this.entries = []; } add(e) { this.entries.push(e); return this; } },
    StatementDialogue: class { constructor(i, text) { this.text = text; } },
    ActionDialogue: class { constructor(i, action) { this.action = action; } },
  },
  emitCustomEvent: (name, payload) => { if (name === "destroy-item:confirm") destroy = payload; },
  onServerStartup: (handler) => handler(),
  onItemOnItem: (a, b, handler) => { handlers.combine = handler; },
  onItemAction: (name, actions) => { handlers[name] = actions; },
  onCustomEvent() {},
  onPlayerDeathItemDrop() {},
  sendMultiChatboxPrompt: (player, title, yes, onYes, no, onNo) => { prompt = { title, onYes, onNo }; },
});

const TRADEABLE = new Set([ItemIds.SARADOMINS_TEAR, ItemIds.SARADOMIN_SWORD]);

function item(id, amount = 1) {
  return {
    id, amount, meta: {},
    getId() { return this.id; },
    isPlayerTradeable() { return TRADEABLE.has(this.id); },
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

test("Revert asks on the destroy prompt; only Yes turns the inventory sword into the tear", () => {
  const sword = item(ItemIds.SARADOMINS_BLESSED_SWORD);
  sword.setMetaValue("saradomins-blessed-sword", 40);
  const player = createPlayer({ inventory: [sword] });
  destroy = null;
  assert.equal(handlers["Saradomin's blessed sword"].Revert({ player, item: sword, slot: 0, interfaceId: 149 }), true);
  assert.equal(sword.getId(), ItemIds.SARADOMINS_BLESSED_SWORD, "nothing changes before the answer");
  assert.equal(destroy.item, sword);
  assert.equal(destroy.slot, 0);
  assert.equal(destroy.note, "This will destroy your sword immediately. Only Saradomin's Tear will be returned.");
  destroy.confirm(player, sword);
  assert.equal(sword.getId(), ItemIds.SARADOMINS_TEAR);
  assert.deepEqual(sword.meta, {});
});

test("a preset tear or sword never combines", () => {
  const sword = item(ItemIds.SARADOMIN_SWORD);
  const tear = item(ItemIds.SARADOMINS_TEAR);
  tear.setMetaValue(Item.PRESET_META, true);
  const player = createPlayer({ inventory: [tear, sword] });
  chain = null;
  handlers.combine({ player, usedItem: sword, usedWithItem: tear, usedItemSlot: 1, usedWithItemSlot: 0 });
  assert.equal(chain, null);
  assert.equal(player.messages.at(-1), "Preset items cannot be used for this.");
  assert.equal(sword.getId(), ItemIds.SARADOMIN_SWORD);
});

test("the full sword has the special attack as well as the partly used one", () => {
  require("../plugins/combat/specials/SaradominsBlessedSword.SpecialAttack")({
    core: PluginManager.getCoreApi(),
    registerCombatSpecial: CombatSpecial.register,
  });
  const special = CombatSpecial.getById("saradomins_blessed_sword");
  assert.ok(special);
  assert.equal(CombatSpecial.getForWeaponId(ItemIds.SARAS_BLESSED_SWORD_FULL_), special);
  assert.equal(CombatSpecial.getForWeaponId(ItemIds.SARADOMINS_BLESSED_SWORD), special);
});

// Wiki Saradomin's blessed sword, Special attack: Saradomin's Lightning "increases the player's max hit by 25%" and rolls
// against Magic defence; Mod Ash: the hit "counts as *melee*". The special used to read the selected spell's max hit,
// which is 1 with no spell selected. A real player with the sword and 99 Strength: 25 normally, floor(25 x 1.25) = 31.
test("the special hits up to the melee max hit plus 25%, not the selected spell's max hit", async () => {
  const path = require("node:path");
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  const core = PluginManager.getCoreApi();
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  if (!CombatSpecial.getById("saradomins_blessed_sword")) {
    require("../plugins/combat/specials/SaradominsBlessedSword.SpecialAttack")({ core, registerCombatSpecial: CombatSpecial.register });
  }
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const target = new core.NPC(core.NpcIdentifiers.GREEN_DRAGON, new core.Location(3223, 3218, 0));
  for (const [strength, normal, special] of [[99, 25, 31], [70, 19, 23]]) {
    const player = new Player(new PlayerSession(channel), new core.Location(3222, 3218));
    player.getSkillManager().setMaxLevel(core.Skill.STRENGTH, strength);
    player.getSkillManager().setCurrentLevels(core.Skill.STRENGTH, strength);
    player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(ItemIds.SARADOMINS_BLESSED_SWORD, 1));
    core.WeaponInterfaceManager.assign(player);
    core.BonusManager.update(player);
    assert.equal(core.DamageFormulas.calculateMaxMeleeHit(player), normal, `${strength} Strength, no special`);
    player.setCombatSpecial(CombatSpecial.getForWeaponId(ItemIds.SARADOMINS_BLESSED_SWORD));
    player.setSpecialPercentage(100);
    player.setSpecialActivated(true);
    assert.equal(core.DamageFormulas.sourceMaxHit(player, core.CombatType.MELEE), special, `${strength} Strength, special`);
    const random = Math.random;
    Math.random = () => 0.999999;
    try {
      assert.equal(core.CombatFactory.rollHitDamage(player, target, core.CombatType.MELEE).getDamage(), special, "the top damage roll");
    } finally {
      Math.random = random;
    }
  }
});

test("an unprotected death fully degrades the sword into the tear; a kept one stays", () => {
  const lost = item(ItemIds.SARAS_BLESSED_SWORD_FULL_);
  const event = { item: lost, kept: false, shouldDropItems: true, dropEligible: false };
  Sword._test.onDeathItemDrop(event);
  assert.equal(lost.getId(), ItemIds.SARADOMINS_TEAR);
  assert.equal(event.dropEligible, true, "the tear is a normal loss: a loot key takes it");
  const kept = item(ItemIds.SARADOMINS_BLESSED_SWORD);
  Sword._test.onDeathItemDrop({ item: kept, kept: true, shouldDropItems: true });
  assert.equal(kept.getId(), ItemIds.SARADOMINS_BLESSED_SWORD);
});
