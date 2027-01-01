"use strict";

const { Animation, CacheDefinitions, Direction, ItemIdentifiers, PluginManager } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");
const Menu = require("./Menu.Construction");
const { HOUSE_ATTRIBUTE } = require("./StorageState.Construction");

// Combat dummies (rsprox captures): Attach swaps the dummy for its NPC ("You attach the sand
// bag."), which takes hits and never falls; Detach swaps back. The NPC has the cache's 1,000
// hitpoints, topped up every tick, and never retaliates. Its Upgrade and Remove only refuse
// until the sand bag is detached (rsprox.net recs 2765, 2767; rev 229).
const DUMMY_NPCS = { COMBAT_DUMMY: Ids.npc("poh_combat_dummy_npc"), UNDEAD_COMBAT_DUMMY: Ids.npc("poh_combat_dummy_undeadslayer_npc") };
/**
 * The ornate dummy's kinds in the order of its Swap menu, which is also poh_dummy_current's value (rsprox 229/2767 ticks 693-2202;
 * the kurask and dragon ones by the menu and the Wiki). The labels and costs are the menu's own words. `items`: any of them pays, so
 * a head may be stuffed. A cost is paid once.
 */
const I = ItemIdentifiers;
const ornate = (name, label, cost, amount, items) => (
  { loc: Ids.loc(`poh_combat_dummy_upgraded_1${name}`), npc: Ids.npc(`poh_combat_dummy_upgraded${name === "_undead" ? "_undeadslayer" : name}_npc`), label, cost, amount, items });
const ORNATE = "ORNATE_UNDEAD_COMBAT_DUMMY";
const ORNATE_KINDS = [
  ornate("_undead", "Ornate undead combat dummy"),
  ornate("", "Ornate combat dummy"),
  ornate("_ether", "Ornate wilderness combat dummy", "500 x Revenant ether", 500, [I.REVENANT_ETHER]),
  ornate("_kq", "Ornate Kalphite combat dummy", "10 x Ensouled kalphite head", 10, [I.ENSOULED_KALPHITE_HEAD_2, I.ENSOULED_KALPHITE_HEAD]),
  ornate("_kurask", "Ornate Kurask combat dummy", "1 x Kurask head or 1 x Stuffed kurask head", 1, [I.KURASK_HEAD, I.STUFFED_KURASK_HEAD]),
  ornate("_vampire", "Ornate Vampyre combat dummy", "20 x Vampyre dust", 20, [I.VAMPYRE_DUST]),
  ornate("_vorkath", "Ornate dragon combat dummy", "1 x Vorkath's head or 1 x Vorkath's stuffed head", 1, [I.VORKATHS_HEAD, I.VORKATHS_STUFFED_HEAD]),
];
const DUMMY_NPC_IDS = new Set([...Object.values(DUMMY_NPCS), ...ORNATE_KINDS.map(({ npc }) => npc)]);
const CURRENT_DUMMY = Ids.varbit("poh_dummy_current");
/** Every dummy's, as the cache has it; the ornate combat dummy (8598) has none there. */
const HITPOINTS = 1000;
const PICK_UP = Ids.seq("human_pickuptable");
const SWAP = Ids.seq("human_throw_away");
const NO_RETALIATE = "combat:no-retaliate";

/** house -> Map(npc -> furniture it stands in for) */
const attached = new WeakMap();

function dummiesIn(house) {
  let dummies = attached.get(house);
  if (!dummies) attached.set(house, dummies = new Map());
  return dummies;
}

/** The ornate dummy the house shows, by its place in ORNATE_KINDS. */
const currentKind = (save) => ORNATE_KINDS[save?.ornateDummy?.current] ? save.ornateDummy.current : 0;

/** The loc an ornate dummy draws, or null for any other piece. */
function drawnLoc(house, buildable) {
  return buildable.key === ORNATE ? ORNATE_KINDS[currentKind(house.save)].loc : null;
}

const npcFor = (house, furniture) => furniture?.buildableKey === ORNATE
  ? ORNATE_KINDS[currentKind(house.save)].npc : DUMMY_NPCS[furniture?.buildableKey];

/** Swap, on the dummy or on its NPC while the sand bag is on: "Pick a dummy", with the cost of each kind not unlocked yet. */
function swap(event) {
  const { player } = event, house = House.houseFor(player);
  const furniture = event.npc ? house && dummiesIn(house).get(event.npc)
    : house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  if (furniture?.buildableKey !== ORNATE) return false;
  if (house.owner !== player) {
    // Ours: no recording or Wiki line for a guest.
    player.sendMessage("Only the owner of the house can swap the combat dummy.");
    return true;
  }
  const unlocked = (index) => !ORNATE_KINDS[index].cost || house.save.ornateDummy?.unlocked?.includes(index) === true;
  const labels = ORNATE_KINDS.map(({ label, cost }, index) => unlocked(index) ? label : `${label}<br><col=800000>Cost: ${cost} to unlock</str></col>`);
  Menu.openMenu(player, "Pick a dummy", labels, (index) => {
    if (House.houseFor(player) !== house || !house.furnitureEntries().some((entry) => entry.furniture === furniture)) return;
    if (!unlocked(index) && !payFor(player, ORNATE_KINDS[index])) return;
    const kept = house.save.ornateDummy?.unlocked ?? [];
    house.save.ornateDummy = { current: index, unlocked: unlocked(index) ? kept : [...kept, index] };
    House.saveHouse(house);
    showCurrent(player, house.save);
    player.performAnimation(new Animation(SWAP));
    for (const [npc, piece] of dummiesIn(house)) if (piece.buildableKey === ORNATE) npc.setNpcTransformationId(ORNATE_KINDS[index].npc);
    house.redrawFurniture();
  });
  return true;
}

function payFor(player, { label, cost, amount, items }) {
  const inventory = player.getInventory();
  if (items.reduce((held, id) => held + inventory.getAmount(id), 0) < amount) {
    player.sendMessage(`You will need ${cost} to unlock: ${label}.`);
    return false;
  }
  let left = amount;
  for (const id of items) {
    const taken = Math.min(left, inventory.getAmount(id));
    if (taken > 0) inventory.deleteNumber(id, taken);
    left -= taken;
  }
  return true;
}

function showCurrent(player, save) {
  player.getPacketSender().sendVarbit(CURRENT_DUMMY, currentKind(save));
}

function attach(event) {
  const player = event.player;
  const house = House.houseFor(player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  const npcId = house && npcFor(house, furniture);
  if (!npcId) return false;
  if (house.buildingMode) {
    player.sendMessage("You cannot set up the combat dummy in building mode.");
    return true;
  }
  const { x, y, z } = event.location;
  if ([...dummiesIn(house).values()].includes(furniture)) return true;
  const face = [Direction.SOUTH, Direction.WEST, Direction.NORTH, Direction.EAST][event.object.getFace() & 3];
  const npc = PluginManager.spawnNpc({ id: npcId, x, y, z, wanderRadius: 0, face: face.getId() });
  if (!npc) return true;
  npc.setFlag?.(NO_RETALIATE, true);
  npc.setMaxHitpoints(HITPOINTS);
  npc.setHitpoints(HITPOINTS);
  house.enter(npc);
  dummiesIn(house).set(npc, furniture);
  house.hideFurniture(furniture);
  player.performAnimation(new Animation(PICK_UP));
  player.sendMessage("You attach the sand bag.");
  return true;
}

function detach(event) {
  const house = House.houseFor(event.player);
  const furniture = house && dummiesIn(house).get(event.npc);
  if (!furniture) return false;
  dummiesIn(house).delete(event.npc);
  house.leave(event.npc, false);
  PluginManager.removeNpc(event.npc);
  house.showFurniture(furniture);
  event.player.performAnimation(new Animation(PICK_UP));
  event.player.sendMessage("You detach the sand bag.");
  return true;
}

/** The attached dummy NPC's Upgrade and Remove: the loc must come back first. */
function refuseWhileAttached(message, event) {
  const house = House.houseFor(event.player);
  if (!house || !dummiesIn(house).has(event.npc)) return false;
  event.player.sendMessage(message);
  return true;
}

const refuseUpgrade = refuseWhileAttached.bind(null, "You should detach the sand bag first.");
const refuseRemove = refuseWhileAttached.bind(null, "You must detach the sand bag before you can remove this.");

/** PlayerHouseInstance.process: dummies never fall. */
function tendDummies(house) {
  for (const npc of attached.get(house)?.keys() ?? []) {
    if (npc.getHitpoints() < HITPOINTS) npc.setHitpoints(HITPOINTS);
  }
}

/**
 * Wiki (Combat dummy, revision 14913427): "no experience will be granted for hitting it". Ours: nor for the cast, a spell's
 * base experience or Invocate's.
 */
function payNoExperience(award) {
  if (award.target?.isNpc?.() && DUMMY_NPC_IDS.has(award.target.getId())) award.multiplier = 0;
}

function attachCombatRoom(api) {
  api.onCustomEvent("combat:experience", payNoExperience);
  api.onObjectInteraction("Combat dummy", { Attach: attach });
  api.onObjectInteraction("Undead combat dummy", { Attach: attach });
  for (const { loc } of ORNATE_KINDS) api.onObjectInteraction(CacheDefinitions.getObject(loc).name, { Attach: attach, Swap: swap });
  // The cache names them in colour tags; match the plain names too.
  api.onNpcsInteraction(["<col=00ffff>Combat dummy</col>", "<col=00ffff>Undead Combat dummy</col>", "Combat dummy", "Undead Combat dummy",
    ...new Set(ORNATE_KINDS.map(({ npc }) => CacheDefinitions.getNpc(npc).name))], {
    Detach: detach, Upgrade: refuseUpgrade, Swap: swap, Remove: refuseRemove,
  });
  api.onPlayerLogin(({ player }) => showCurrent(player, player.getAttribute(HOUSE_ATTRIBUTE)));
}

Object.assign(module.exports, { attachCombatRoom, drawnLoc, tendDummies });
