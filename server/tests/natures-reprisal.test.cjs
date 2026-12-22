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
  const seen = { animations: [], graphics: [], resets: 0, prompts: [], dialogues: [], entered: null };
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
    performGraphicInSlot() {}, performGraphic: (graphic) => seen.graphics.push(graphic.getId()), performAnimation: (animation) => seen.animations.push(animation.getId()),
    getCombat: () => ({ reset() { seen.resets++; } }),
    setEnteredAmountAction: (action) => { seen.entered = action; },
    getPacketSender: () => ({ sendEnterAmountPrompt: (text) => seen.prompts.push(text), sendSoundEffect() {}, sendProjectile() {}, sendAreaSound() {} }),
    getLocation: () => new (PluginManager.getCoreApi().Location)(3200, 3200, 0), getSize: () => 1, getIndex: () => 2, getPrivateArea: () => null, getInstance: () => null, isNpc: () => false,
    getDialogueManager: () => ({ startDialogues: (chain) => seen.dialogues.push(chain) }),
    getAttackAnim: () => 5247,
    isSpecialActivated: () => false,
  };
  player.getBaseAttackSpeed = () => 5;
  return { player, item, inventory, amounts, messages, seen };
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

test("charging asks how many (up to what the runes buy), then takes 1 nature and 5 earth runes a charge; uncharged becomes charged", () => {
  const state = makePlayer({ weapon: I.NATURES_REPRISAL_UNCHARGED_, resources: { [I.NATURE_RUNE]: 10, [I.EARTH_RUNE]: 53 } });
  assert.equal(charge(state).handled, true);
  assert.deepEqual(state.seen.prompts, ["How many charges would you like to give to the Nature's reprisal? (0 - 10)"]);
  assert.equal(Reprisal._test.getCharges(state.item), 0, "nothing is taken before the amount is entered");
  state.seen.entered.execute(4);
  assert.equal(Reprisal._test.getCharges(state.item), 4);
  assert.equal(state.amounts.get(I.NATURE_RUNE), 6);
  assert.equal(state.amounts.get(I.EARTH_RUNE), 33);
  assert.equal(state.item.getId(), I.NATURES_REPRISAL);
  assert.deepEqual(state.seen.animations, [11899]);
  assert.deepEqual(state.seen.graphics, [1250]);
  assert.equal(state.seen.dialogues.length, 1, "the item box says how many were given");
  state.seen.entered.execute(1000);
  assert.equal(Reprisal._test.getCharges(state.item), 10, "an amount above what the runes buy is capped");
  state.seen.entered.execute(0);
  assert.equal(Reprisal._test.getCharges(state.item), 10, "0 charges nothing");

  const near = makePlayer({ charges: 4995, resources: { [I.NATURE_RUNE]: 50, [I.EARTH_RUNE]: 500 } });
  charge(near);
  assert.match(near.seen.prompts[0], /\(0 - 5\)$/, "the room left caps the prompt");
  near.seen.entered.execute(5);
  assert.equal(Reprisal._test.getCharges(near.item), 5000);
  assert.equal(near.amounts.get(I.NATURE_RUNE), 45);
  charge(near);
  assert.match(near.messages.at(-1), /cannot hold any more charges/);
  const none = makePlayer({ weapon: I.NATURES_REPRISAL_UNCHARGED_, resources: { [I.NATURE_RUNE]: 1, [I.EARTH_RUNE]: 4 } });
  charge(none);
  assert.equal(none.messages.at(-1), "You need one nature rune and five earth runes to feed the Nature's reprisal.");
  assert.equal(none.seen.prompts.length, 0);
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

/** A real player wielding the reprisal in `fightType`, and a real NPC `distance` tiles away. */
function realFight({ fightType, charges, distance = 1 }) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { Location } = require("../dist/game/model/Location");
  const player = new Player(null, new Location(3200, 3200, 0));
  const seen = { animations: [], graphics: [], messages: [] };
  player.getPacketSender = () => new Proxy({}, { get: () => () => {} });
  player.performAnimation = (animation) => seen.animations.push(animation.getId());
  player.performGraphic = (graphic) => seen.graphics.push(graphic.getId());
  player.sendMessage = (text) => seen.messages.push(text);
  const item = new Item(charges > 0 ? I.NATURES_REPRISAL : I.NATURES_REPRISAL_UNCHARGED_, 1);
  if (charges > 0) item.setMetaValue(Reprisal._test.CHARGES_KEY, charges);
  player.getEquipment().getItems()[Equipment.WEAPON_SLOT] = item;
  player.setWeapon(WeaponInterfaces.TRIBRID);
  player.setFightType(fightType);
  const target = PluginManager.getCoreApi().NPC.create(3106, new Location(3200 + distance, 3200, 0));
  target.setHitpoints(1000);
  const impacts = [];
  target.performGraphic = (graphic) => impacts.push(graphic.getId());
  return { player, item, target, seen, impacts };
}

test("the Ranged style is Rapid (4 ticks) and the Magic style Defensive (Wiki: Multi-Style)", () => {
  const speed = (fightType) => realFight({ fightType, charges: 5 }).player.getBaseAttackSpeed();
  assert.equal(FightType.TRIBRID_RANGED.isRapid(), true);
  assert.deepEqual([speed(FightType.TRIBRID_MELEE), speed(FightType.TRIBRID_RANGED), speed(FightType.TRIBRID_MAGIC)], [5, 4, 5]);
  assert.equal(FightType.TRIBRID_MAGIC.getStyle(), PluginManager.getCoreApi().FightStyle.DEFENSIVE);
  assert.notEqual(FightType.TRIBRID_RANGED.getStyle(), PluginManager.getCoreApi().FightStyle.ACCURATE, "Ranged gets no Accurate +3");
});

test("every style attacks with the recorded look, spends a charge and lands with its projectile; an empty weapon is refused", () => {
  const looks = [[FightType.TRIBRID_MELEE, 3072, 3078], [FightType.TRIBRID_RANGED, 3071, 3077], [FightType.TRIBRID_MAGIC, 3070, 3076]];
  for (const [fightType, cast, impact] of looks) {
    const fight = realFight({ fightType, charges: 3 });
    const { player, target, seen } = fight;
    const method = Reprisal._test.resolve(player);
    assert.equal(method.canAttack(player, target), true, String(fightType));
    assert.equal(method.shouldRenew(player), true);
    assert.equal(method.canPursue(player), true);
    method.start(player, target);
    assert.equal(Reprisal._test.getCharges(fight.item), 2, "one charge an attack");
    assert.deepEqual(seen.animations, [11915]);
    assert.deepEqual(seen.graphics, [cast]);
    const [hit] = method.hits(player, target);
    const shownOn = (h) => h.getDelay() + PluginManager.getCoreApi().CombatFactory.hitProcessingDelay(h);
    assert.equal(shownOn(hit), 2, "one tile away: shows +2 ticks, the projectile's");
    assert.ok([impact, 85].includes(fight.impacts[0]), "the style's impact spotanim, or the splash");
    target.setLocation?.(new (PluginManager.getCoreApi().Location)(3203, 3200, 0));
    assert.equal(shownOn(method.hits(player, target)[0]), 3, "three tiles away: +3");
  }
  for (const fightType of [FightType.TRIBRID_MELEE, FightType.TRIBRID_RANGED]) {
    const empty = realFight({ fightType, charges: 0 });
    const method = Reprisal._test.resolve(empty.player);
    let resets = 0;
    empty.player.getCombat().reset = () => { resets++; };
    assert.equal(method.canAttack(empty.player, empty.target), false);
    assert.equal(resets, 1, "combat stops");
    assert.match(empty.seen.messages.at(-1), /has no charges/);
    assert.equal(method.shouldRenew(empty.player), false);
  }
  assert.equal(Reprisal._test.checkAmmo(makePlayer({ weapon: I.NATURES_REPRISAL_UNCHARGED_ }).player, 1, true), false, "the ammunition handler asks the same question");
  assert.equal(Reprisal._test.checkAmmo(makePlayer({ charges: 1, fightType: FightType.TRIBRID_RANGED }).player, 1, true), true);
  assert.equal(Reprisal._test.checkAmmo(makePlayer({ weapon: I.ABYSSAL_WHIP }).player, 1, true), null, "other weapons are not ours to answer");
});
