"use strict";

// What a PvP fighter carries and wears, as its client shows it, and the clicks that change it. Every
// function takes the script's `sdk`; the fighter's memory is `state` (the script's ctx.state).

const COMBAT = require("./data/combat.json");

const STAFF_INTERFACES = new Set(["STAFF", "ANCIENT_STAFF"]);
const RANGED_INTERFACES = new Set([
  "SHORTBOW", "LONGBOW", "DARK_BOW", "CROSSBOW", "KARILS_CROSSBOW", "KNIFE", "OBBY_RINGS", "THROWNAXE", "DART", "JAVELIN", "BLOWPIPE", "CHINCHOMPA",
]);
const BOW_INTERFACES = new Set(["SHORTBOW", "LONGBOW", "DARK_BOW"]);
const CROSSBOW_INTERFACES = new Set(["CROSSBOW", "KARILS_CROSSBOW"]);
const BAG_SLOTS = 28;
const ANCIENT_ICE = ["Ice Barrage", "Ice Blitz", "Ice Burst", "Ice Rush"];

/** Item ids for the identifier names in data/combat.json (unknown names are skipped). */
function ids(sdk, keys) {
  return (keys ?? []).map((key) => sdk.data.cache.items[key]).filter(Number.isInteger);
}

/** The combat lists by item id: spec weapons, heavy weapons (worth a plain finishing swing), KO weapons (both), arrows, bolts, the special cases. */
function combatIds(sdk) {
  const specials = Object.fromEntries(Object.entries(COMBAT.specialCases ?? {}).map(([name, key]) => [name, sdk.data.cache.items[key] ?? -1]));
  const spec = ids(sdk, COMBAT.specWeapons);
  const heavy = ids(sdk, COMBAT.koWeapons);
  return {
    specWeapons: new Set(spec),
    koWeapons: new Set([...spec, ...heavy]),
    heavyWeapons: new Set(heavy),
    arrows: new Set(ids(sdk, COMBAT.arrows)),
    bolts: new Set(ids(sdk, COMBAT.bolts)),
    specAmmo: Object.fromEntries(Object.entries(COMBAT.specAmmo ?? {}).map(([weapon, ammo]) => [sdk.data.cache.items[weapon], ids(sdk, ammo)])),
    startPotions: new Set(COMBAT.startCombatPotions ?? []),
    ...specials,
  };
}

const self = (sdk) => sdk.client.read.self();
const slots = (sdk) => sdk.data.server.slots;
const item = (sdk, id) => (Number.isInteger(id) && id > 0 ? sdk.data.db.item(id) : null);

function wornId(sdk, slotName) {
  return sdk.client.read.equipment(self(sdk))[slots(sdk)[slotName]]?.id ?? -1;
}
const weaponId = (sdk) => wornId(sdk, "weapon");
const ammoId = (sdk) => wornId(sdk, "ammunition");

/** The inventory slot holding an item, or -1. */
function slotOf(sdk, itemId) {
  if (!Number.isInteger(itemId) || itemId <= 0) return -1;
  return sdk.client.read.inventory(self(sdk)).findIndex((entry) => entry?.id === itemId && (entry.amount ?? 1) > 0);
}

/** The style a weapon interface fights with: "magic", "ranged", "melee", or null (unarmed). */
function styleOfInterface(weaponInterface) {
  if (!weaponInterface || weaponInterface === "UNARMED") return null;
  if (STAFF_INTERFACES.has(weaponInterface)) return "magic";
  if (RANGED_INTERFACES.has(weaponInterface)) return "ranged";
  return "melee";
}

/** The style a player is seen fighting with: its worn weapon (and, for this player, its autocast and a cast in progress). */
function styleOf(sdk, handle) {
  const read = sdk.client.read;
  const own = handle === self(sdk);
  if (own && (read.casting(handle) || (read.autocastSpell(handle) != null && sdk.client.queries.staffEquipped(handle)))) return "magic";
  if (!own && sdk.client.queries.staffEquipped(handle)) return "magic";
  return styleOfInterface(sdk.client.queries.weaponInterface(handle));
}

/** The style this fighter was built for, from what it carries: hybrid with a staff or an autocast spell and another weapon, ranged with ammo or a thrown weapon, else melee. */
function kitStyle(sdk) {
  const carried = [...sdk.client.read.equipment(self(sdk)), ...sdk.client.read.inventory(self(sdk))].filter((entry) => entry?.id > 0);
  const styles = new Set(carried.map((entry) => styleOfInterface(item(sdk, entry.id)?.weaponInterface)).filter(Boolean));
  if (styles.has("magic") || sdk.client.read.autocastSpell(self(sdk)) != null) return styles.size > 1 || sdk.client.read.spellbook(self(sdk)) === "ancient" ? "hybrid" : "magic";
  if (styles.has("ranged")) return "range";
  return "melee";
}

/** A two-handed weapon puts the shield away too: with a full bag the game refuses it ("Not enough space in your inventory."). */
function noRoomFor(sdk, itemId) {
  if (!item(sdk, itemId)?.twoHanded || wornId(sdk, "shield") <= 0 || weaponId(sdk) <= 0) return false;
  return sdk.client.read.inventory(self(sdk)).filter((entry) => entry?.id > 0).length >= BAG_SLOTS;
}

/** The Wield/Wear option of an item in the inventory; true when clicked. */
function equip(sdk, itemId) {
  const slot = slotOf(sdk, itemId);
  if (slot < 0 || noRoomFor(sdk, itemId)) return false;
  const actions = item(sdk, itemId)?.actions ?? [];
  const option = actions.find((label) => /^(wield|wear|equip|hold)$/i.test(label ?? "")) ?? "Wield";
  sdk.client.write.useItem(slot, option);
  return true;
}

/** The first option (Eat, Drink) of the item in a slot; true when clicked. */
function use(sdk, slot) {
  if (slot < 0 || !sdk.client.read.inventory(self(sdk))[slot]) return false;
  sdk.client.write.useItem(slot, 1);
  return true;
}

/**
 * The best-scoring worn piece per slot for a style, from what it wears and carries (not weapons or ammo); clicks those not on.
 * Gear the player cannot wear is skipped.
 */
function equipStyleGear(sdk, style) {
  const me = self(sdk);
  const s = slots(sdk);
  const equipment = sdk.client.read.equipment(me);
  const twoHanded = item(sdk, equipment[s.weapon]?.id)?.twoHanded === true;
  const score = (def) => {
    const b = def.bonuses ?? [];
    const attack = style === "magic" ? (b[3] ?? 0) : style === "ranged" ? (b[4] ?? 0) : Math.max(...b.slice(0, 3), 0);
    const strength = b[style === "magic" ? 12 : style === "ranged" ? 11 : 10] ?? 0;
    return attack + strength * 2 + b.slice(5, 10).reduce((sum, value) => sum + value, 0) * 0.01;
  };
  const best = new Map();
  for (const entry of [...equipment, ...sdk.client.read.inventory(me)]) {
    const def = item(sdk, entry?.id);
    const slot = def?.equipSlot ?? -1;
    if (slot < 0 || slot === s.weapon || slot === s.ammunition || (slot === s.shield && twoHanded)) continue;
    if (!sdk.client.queries.canWear(me, entry.id)) continue;
    if (!best.has(slot) || score(def) > score(best.get(slot))) best.set(slot, def);
  }
  let changed = false;
  for (const [slot, def] of best) if (equipment[slot]?.id !== def.id) changed = equip(sdk, def.id) || changed;
  return changed;
}

/** Whether what a weapon fires is worn beside it: a thrown one is its own ammunition, and a blowpipe is loaded with its darts. */
const firesFromSlot = (def) => !!def.ranged && !def.ranged.selfAmmo && def.weaponInterface !== "BLOWPIPE";

/** The weapons in the bag it can fight with in a style, a powered staff for magic; not one with nothing to fire. */
function weaponsFor(sdk, style) {
  const me = self(sdk);
  const carried = [...sdk.client.read.inventory(me), ...sdk.client.read.equipment(me)].map((entry) => entry?.id);
  return sdk.client.read.inventory(me).map((entry) => item(sdk, entry?.id)).filter((def) => {
    if ((def?.weaponInterface === "POWERED_STAFF" ? "magic" : styleOfInterface(def?.weaponInterface)) !== style) return false;
    const ammo = firesFromSlot(def) ? def.ranged.ammo ?? [] : [];
    return (!ammo.length || ammo.some((id) => carried.includes(id))) && sdk.client.queries.canWear(me, def.id);
  });
}

/**
 * A weapon in the bag to fight with in place of the one it holds (a staff out of runes, a melee weapon out of reach): `{ id, style }`,
 * one that is not a special attack weapon first; not another staff, one it cannot wield or one with nothing to fire. Null with none.
 */
function otherWeapon(sdk, combat = null, styles = ["melee", "ranged"]) {
  const me = self(sdk);
  const carried = [...sdk.client.read.inventory(me), ...sdk.client.read.equipment(me)].map((entry) => entry?.id);
  const found = sdk.client.read.inventory(me).map((entry) => {
    const def = item(sdk, entry?.id);
    const style = styleOfInterface(def?.weaponInterface);
    if (!styles.includes(style)) return null;
    const ammo = firesFromSlot(def) ? def.ranged.ammo ?? [] : null;
    if (ammo?.length && !ammo.some((id) => carried.includes(id))) return null;
    return sdk.client.queries.canWear(me, entry.id) ? { id: entry.id, style } : null;
  }).filter(Boolean);
  return found.find(({ id }) => !combat?.specWeapons?.has(id)) ?? found[0] ?? null;
}

/** The combat spell it casts: an ice spell it can cast on the ancient book, else its autocast spell. */
function offensiveSpell(sdk) {
  const me = self(sdk);
  const spells = sdk.client.read.spellbook(me) === "ancient" ? ANCIENT_ICE : [sdk.client.read.autocastSpell(me)].filter(Boolean);
  return spells.find((spell) => sdk.client.queries.canCast(me, spell)) ?? null;
}

/**
 * The hardest hitting heavy weapon in the inventory for a plain swing, or null: one it can wield, with more strength than the weapon
 * it holds, that has no special (a rune two-handed sword, a ket-om) or one it lacks the energy for (a godsword after its special).
 */
function heavyWeaponCarried(sdk, combat) {
  const me = self(sdk);
  const strength = (id) => Number(item(sdk, id)?.bonuses?.[10] ?? 0);
  const energy = sdk.client.read.specialEnergy(me);
  let best = null;
  for (const entry of sdk.client.read.inventory(me)) {
    const id = entry?.id;
    if (!combat.heavyWeapons.has(id) || strength(id) <= strength(best ?? weaponId(sdk)) || !sdk.client.queries.canWear(me, id)) continue;
    const special = combat.specWeapons.has(id) ? sdk.data.server.special(id) : null;
    if (!special || energy < special.drain) best = id;
  }
  return best;
}

/** Draws a weapon for one blow, and remembers the shield a two-handed one puts away. */
function draw(sdk, state, itemId) {
  const shield = wornId(sdk, "shield");
  if (!equip(sdk, itemId)) return false;
  if (shield > 0) state.mainShield = shield;
  return true;
}

/** A weapon in the inventory whose special it may use: `{ weaponId, slot, special }`, its plan's spec weapon first. */
function specWeaponCarried(sdk, combat) {
  const inventory = sdk.client.read.inventory(self(sdk));
  const slot = inventory.findIndex((entry) => combat.specWeapons.has(entry?.id));
  if (slot < 0) return null;
  const id = inventory[slot].id;
  return { weaponId: id, slot, special: sdk.data.server.special(id) };
}

/**
 * The main weapon it fights with: the first weapon it wore, remembered. A kit may fight with a weapon that also has a special
 * (a magic shortbow, a dark bow); one that is not a spec weapon takes its place when worn.
 */
function rememberMainWeapon(sdk, state, combat) {
  const weapon = weaponId(sdk);
  if (weapon > 0 && (state.mainWeapon == null || (combat.specWeapons.has(state.mainWeapon) && !combat.koWeapons.has(weapon)))) {
    state.mainWeapon = weapon;
    state.mainAmmo = ammoId(sdk) > 0 ? ammoId(sdk) : null;
  }
  return state.mainWeapon ?? null;
}

module.exports = {
  combatIds, weaponId, ammoId, slotOf, styleOf, styleOfInterface, kitStyle, equip, use, equipStyleGear, weaponsFor, otherWeapon, offensiveSpell,
  specWeaponCarried, heavyWeaponCarried, draw, rememberMainWeapon, BOW_INTERFACES, CROSSBOW_INTERFACES, RANGED_INTERFACES, STAFF_INTERFACES,
};
