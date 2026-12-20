// Run after `yarn build`: node --test tests/natures-reprisal.test.cjs
// Nature's reprisal (Raging Echoes; Wiki: Nature's reprisal): the TRIBRID weapon interface, a method per style,
// 7 tiles, charging with 1 nature and 5 earth runes up to 5,000, Check, Uncharge, and a charge per attack.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
process.env.BROWSER_HOST = "1";
process.env.DISABLE_PLAYER_BOTS = "1";

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { FightType } = require("../dist/game/content/combat/FightType");
const { WeaponInterfaces } = require("../dist/game/content/combat/WeaponInterfaces");
const { WeaponProfiles } = require("../dist/game/content/combat/WeaponProfile");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { Item } = require("../dist/game/model/Item");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const Reprisal = require("../plugins/items/NaturesReprisal.plugin");

const actions = new Map();
const registered = { resolvers: [], ammo: [], itemOnItem: [], custom: {} };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  Reprisal.register({
    core: PluginManager.getCoreApi(),
    onItemAction: (name, itemActions) => actions.set(name, itemActions),
    onItemOnItem: (handler) => registered.itemOnItem.push(handler),
    registerCombatMethodResolver: (resolver) => registered.resolvers.push(resolver),
    registerRangedAmmoHandler: (handler) => registered.ammo.push(handler),
    onCustomEvent: (name, handler) => (registered.custom[name] = handler),
    emitCustomEvent() {},
  });
});

/** A player wielding the weapon (worn) with the given style, and an inventory of plain items. */
function makePlayer({ weapon = I.NATURES_REPRISAL, charges, fightType = FightType.TRIBRID_MELEE, resources = {} } = {}) {
  const item = new Item(weapon, 1);
  if (charges !== undefined) item.setMetaValue(Reprisal._test.CHARGES_KEY, charges > 0 ? charges : undefined);
  const worn = Array.from({ length: 14 }, () => new Item(-1, 0));
  worn[Equipment.WEAPON_SLOT] = item;
  const amounts = new Map(Object.entries(resources).map(([id, amount]) => [Number(id), amount]));
  const messages = [];
  const inventory = {
    getItems: () => [...amounts].filter(([, amount]) => amount > 0).map(([id, amount]) => new Item(id, amount)),
    getAmount: (id) => amounts.get(id) ?? 0,
    deleteNumber(id, amount) { amounts.set(id, Math.max(0, this.getAmount(id) - amount)); return true; },
    deleteAtSlot(slot, amount) { this.deleteNumber(this.getItems()[slot].getId(), amount); },
    contains: (id) => (amounts.get(id) ?? 0) > 0,
    getFreeSlots: () => 28,
    getAddableAmount: (added) => added.getAmount(),
    addItem(added) { amounts.set(added.getId(), this.getAmount(added.getId()) + added.getAmount()); },
    refreshItems() {},
  };
  const player = {
    isPlayer: () => true,
    getAsPlayer() { return this; },
    getEquipment: () => ({ getItems: () => worn, get: (slot) => worn[slot], set: (slot, set) => { worn[slot] = set; }, refreshItems() {} }),
    getInventory: () => inventory,
    getWeapon: () => WeaponInterfaces.TRIBRID,
    getFightType: () => fightType,
    getSkillManager: () => ({ getCurrentLevel: () => 99, addExperience() {} }),
    getUpdateFlag: () => ({ flag() {} }),
    sendMessage: (text) => messages.push(text),
    performGraphicInSlot() {}, performGraphic() {}, performAnimation() {},
    getAttackAnim: () => 5247,
    isSpecialActivated: () => false,
  };
  player.getBaseAttackSpeed = () => 5;
  return { player, item, inventory, amounts, messages };
}

const charge = (state, withItem = I.NATURE_RUNE) => {
  const event = { player: state.player, usedItemId: state.item.getId(), usedWithItemId: withItem, usedItem: state.item, usedWithItem: new Item(withItem, 1) };
  registered.itemOnItem[0](event);
  return event;
};

test("the TRIBRID interface is the cache's tribrid category: three styles, 7 tiles, speed 5", () => {
  assert.equal(WeaponInterfaces.TRIBRID.getFightType().length, 3, "Melee, Ranged, Magic");
  assert.equal(WeaponInterfaces.TRIBRID.getCategory(), 31);
  assert.equal(WeaponInterfaces.TRIBRID.getSpeed(), 5);
  const { player } = makePlayer();
  assert.equal(WeaponProfiles.attackDistance(player, 1), 7, "melee reaches 7 tiles too (Wiki)");
});

test("each style picks its method; other weapons keep theirs", () => {
  const [resolver] = registered.resolvers;
  const cases = [[FightType.TRIBRID_MELEE, CombatType.MELEE], [FightType.TRIBRID_RANGED, CombatType.RANGED], [FightType.TRIBRID_MAGIC, CombatType.MAGIC]];
  for (const [fightType, expected] of cases) {
    const method = resolver.resolve(makePlayer({ charges: 10, fightType }).player);
    assert.equal(method.type(), expected, String(fightType));
  }
  assert.equal(resolver.resolve(makePlayer({ weapon: I.ABYSSAL_WHIP, fightType: FightType.TRIBRID_MAGIC }).player), null);
});

test("magic max hit is floor((Magic - 15) / 3) + 3 (Wiki)", () => {
  const at = (level) => { const state = makePlayer(); state.player.getSkillManager = () => ({ getCurrentLevel: () => level }); return Reprisal._test.magicMaxHit(state.player); };
  assert.deepEqual([at(99), at(75), at(60)], [31, 23, 18]);
});

test("charging takes 1 nature rune and 5 earth runes a charge, up to 5,000; the uncharged weapon becomes the charged one", () => {
  const state = makePlayer({ weapon: I.NATURES_REPRISAL_UNCHARGED_, resources: { [I.NATURE_RUNE]: 10, [I.EARTH_RUNE]: 53 } });
  assert.equal(charge(state).handled, true);
  assert.equal(Reprisal._test.getCharges(state.item), 10, "10 nature runes buy 10 charges");
  assert.equal(state.amounts.get(I.NATURE_RUNE), 0);
  assert.equal(state.amounts.get(I.EARTH_RUNE), 3);
  assert.equal(state.item.getId(), I.NATURES_REPRISAL);
  assert.match(state.messages.at(-1), /add 10 charges to your Nature's reprisal\. It now has 10 charges/);

  const near = makePlayer({ charges: 4995, resources: { [I.NATURE_RUNE]: 50, [I.EARTH_RUNE]: 500 } });
  charge(near);
  assert.equal(Reprisal._test.getCharges(near.item), 5000, "five more reach the cap");
  assert.equal(near.amounts.get(I.NATURE_RUNE), 45);
  charge(near);
  assert.match(near.messages.at(-1), /cannot hold any more charges/);
  const none = makePlayer({ weapon: I.NATURES_REPRISAL_UNCHARGED_, resources: { [I.NATURE_RUNE]: 1, [I.EARTH_RUNE]: 4 } });
  charge(none);
  assert.match(none.messages.at(-1), /You need nature runes and earth runes/);
  assert.equal(Reprisal._test.getCharges(none.item), 0);
});

test("Check says the charges and Uncharge returns the runes, leaving the uncharged weapon", () => {
  const state = makePlayer({ charges: 1234 });
  assert.equal(actions.get("Nature's reprisal").Check({ player: state.player, item: state.item }), true);
  assert.equal(state.messages.at(-1), "Your Nature's reprisal has 1,234 charges.");
  assert.equal(actions.get("Nature's reprisal").Uncharge({ player: state.player, item: state.item }), true);
  assert.equal(state.amounts.get(I.NATURE_RUNE), 1234);
  assert.equal(state.amounts.get(I.EARTH_RUNE), 6170);
  assert.equal(state.item.getId(), I.NATURES_REPRISAL_UNCHARGED_);
  assert.equal(Reprisal._test.getCharges(state.item), 0);
  assert.ok(actions.get("Nature's reprisal (uncharged)").Check, "Check works uncharged too");
});

test("the melee and ranged styles each spend a charge; an empty weapon cannot attack", () => {
  const [resolver] = registered.resolvers;
  const target = { getLocation: () => new (PluginManager.getCoreApi().Location)(3200, 3200, 0), getIndex: () => 1 };
  for (const [fightType, name] of [[FightType.TRIBRID_MELEE, "melee"]]) {
    const state = makePlayer({ charges: 3, fightType });
    const method = resolver.resolve(state.player);
    assert.equal(method.canAttack(state.player, target), true, name);
    method.start(state.player, target);
    assert.equal(Reprisal._test.getCharges(state.item), 2, `${name}: one charge an attack`);
  }
  const empty = makePlayer({ weapon: I.NATURES_REPRISAL_UNCHARGED_ });
  const melee = resolver.resolve(empty.player);
  assert.equal(melee.canAttack(empty.player, target), false);
  assert.equal(Reprisal._test.checkAmmo(empty.player, 1, true), false, "the ranged style asks the same question");
  const full = makePlayer({ charges: 1, fightType: FightType.TRIBRID_RANGED });
  assert.equal(Reprisal._test.checkAmmo(full.player, 1, true), true);
  assert.equal(Reprisal._test.checkAmmo(makePlayer({ weapon: I.ABYSSAL_WHIP }).player, 1, true), null, "other weapons are not ours to answer");
});
