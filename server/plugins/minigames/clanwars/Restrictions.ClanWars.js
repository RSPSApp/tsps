/**
 * What the agreed terms forbid in a battle (enums 913-926 and 932; Wiki, Clan Wars rev 15379109). Each term is one
 * question about what is being used - a spell's book, an attack's method, a special's kind - so a new weapon or spell
 * is covered the day it is added. The refusals are the setup screen's own descriptions of the terms where it has one.
 */
const C = require("./Common.ClanWars");
const Rules = require("./Rules.ClanWars");
const Food = require("../../items/Food.plugin");
const Potions = require("../../items/Potions.plugin");
const PoweredStaff = require("../../items/PoweredStaff");

const MAGIC = Object.freeze({ ALL: 0, STANDARD: 1, CLASSIC_F2P: 2, BINDING: 3, NONE: 4 });
const SPECIALS = Object.freeze({ ALL: 0, NO_STAFF_OF_THE_DEAD: 1, NONE: 2 });
const PRAYER = Object.freeze({ ALL: 0, NO_OVERHEADS: 1, NONE: 2 });
const BINDING_SPELLS = Object.freeze(["BIND", "SNARE", "ENTANGLE"]);
/** Free-to-play now, but not classic: enum 918 leaves Snare out by name, and Tele Block was members-only until later (Wiki). */
const LATER_F2P_SPELLS = Object.freeze(["SNARE", "TELEBLOCK"]);
/** Power of Death, on the staff of the dead and the staves made from it (Wiki, Staff of the dead: a Magic special here). */
const POWER_OF_DEATH = new Set(["staff_of_the_dead", "toxic_staff_of_the_dead", "staff_of_light", "staff_of_balance"]);

function gameOf(player) {
  const game = C.matches.get(player);
  return game && game.phase !== "over" && game.members.has(player) && player.getArea() === game.area ? game : null;
}
function weaponId(player) { return player.getEquipment().get(C.core.Equipment.WEAPON_SLOT)?.getId() ?? -1; }

// ------------------------------------------------------------------ Magic

function oneOf(spell, names) { return names.some((name) => C.core.CombatSpells[name] === spell); }
function spellAllowed(rules, spell, book = spell?.getSpellbook?.()) {
  const standard = book === C.core.MagicSpellbook.NORMAL;
  switch (rules.magic) {
    case MAGIC.ALL: return true;
    case MAGIC.STANDARD: return standard;
    case MAGIC.CLASSIC_F2P: return standard && spell?.isMembers?.() !== true && !oneOf(spell, LATER_F2P_SPELLS);
    case MAGIC.BINDING: return oneOf(spell, BINDING_SPELLS);
    // "No magical combat is allowed": the standard book's utility spells are no combat. The other books' spells for
    // oneself and one's friends (Vengeance, thralls, Heal Other) decide fights, so those books are shut (TSPS choice).
    default: return standard && typeof spell?.maximumHit !== "function";
  }
}
/**
 * The jailed and the watching are out of the fighting, so the books with spells for friends (Heal Other, Vengeance
 * Other, Energy Transfer) are shut to them whatever the terms: they would be help from outside the team cap.
 */
function spellRefusal(game, { player, spell, spellbook = spell?.getSpellbook?.() }) {
  if (spellbook !== C.core.MagicSpellbook.NORMAL && !C.fighting(game, player)) return "You can't cast that while you're out of the fighting.";
  return spellAllowed(game.rules, spell, spellbook) ? null : Rules.describe(game.rules, "magic");
}
function spellDisabled(event) {
  const game = gameOf(event.player);
  const message = game && spellRefusal(game, event);
  if (!message) return;
  event.disabled = true;
  event.player.sendMessage(message);
}
function selectedSpell(player) {
  const combat = player.getCombat();
  return combat.getCastSpell() ?? (C.core.Autocasting.isActive(player) ? combat.getAutocastSpell() : null);
}

// ------------------------------------------------------------------ attacks

function magicRefusal(player, target, method, rules) {
  // A spell clicked by hand goes before an armed special (CombatFactory.getMethod), so it is still the spell.
  const cast = method === C.core.CombatFactory.MAGIC_COMBAT;
  if (method.poweredStaff === true || !cast && player.isSpecialActivated() && PoweredStaff.isPoweredStaffItem(weaponId(player))) {
    if (rules.magic >= MAGIC.BINDING) return Rules.describe(rules, "magic");
    return target.isPlayer() && rules.tots !== 1 ? "Powered staves can't be used against players in this battle." : null;
  }
  // A weapon's own magical special casts no spell: only the terms that shut out magical combat reach it.
  const allowed = cast ? spellAllowed(rules, selectedSpell(player)) : rules.magic < MAGIC.BINDING;
  return allowed ? null : Rules.describe(rules, "magic");
}
function refusal(player, target, method, rules) {
  const { CombatType, ItemIdentifiers: I } = C.core;
  if (rules.specialattacks === SPECIALS.NONE && player.isSpecialActivated()) return Rules.describe(rules, "specialattacks");
  if (method.type() === CombatType.MAGIC) return magicRefusal(player, target, method, rules);
  if (method.type() === CombatType.RANGED) return rules.ranged === 1 ? Rules.describe(rules, "ranged") : null;
  if (rules.melee === 1) return Rules.describe(rules, "melee");
  return rules.vls !== 1 && [I.VESTAS_BLIGHTED_LONGSWORD, I.VESTAS_BLIGHTED_LONGSWORD_2].includes(weaponId(player))
    ? "Vesta's blighted longsword isn't permitted in this battle." : null;
}
/** Whether the terms let a player attack like this. Without a method (a second victim, Retribution) it is no new attack. */
function canAttack(player, target, method, rules) {
  const message = method == null ? null : refusal(player, target, method, rules);
  if (message) player.sendMessage(message);
  return message == null;
}

// ------------------------------------------------------------------ special attacks

/** Specials with no target never reach `canAttack`, so the ones a term names are refused as they are armed too. */
function specialRefusal(rules, id) {
  const { CombatSpecial, CombatType } = C.core;
  const type = CombatSpecial.getById(id)?.getCombatMethod()?.type();
  if (rules.specialattacks === SPECIALS.NONE) return Rules.describe(rules, "specialattacks");
  if (rules.specialattacks === SPECIALS.NO_STAFF_OF_THE_DEAD && POWER_OF_DEATH.has(id)) return Rules.describe(rules, "specialattacks");
  if (rules.magic >= MAGIC.BINDING && (POWER_OF_DEATH.has(id) || type === CombatType.MAGIC)) return Rules.describe(rules, "magic");
  return rules.ranged === 1 && type === CombatType.RANGED ? Rules.describe(rules, "ranged") : null;
}
function specialDisabled(event) {
  const game = gameOf(event.player);
  const message = game && specialRefusal(game.rules, event.specialAttackId);
  if (!message) return;
  event.disabled = true;
  event.message = message;
}

// ------------------------------------------------------------------ food, drinks and prayers

function canEat(event) {
  const game = gameOf(event.player);
  if (!game) return;
  const food = Food.foodBite(event.itemId)?.food;
  // Food's backend also owns the Drink-option consumables, and potions that heal ask it for permission too.
  if (food?.option === "Drink" && game.rules.drinks === 1
    || game.rules.food === 1 && (food || Potions.isPotionItem(event.itemId))) event.allow = false;
}
function canDrink(event) { if (gameOf(event.player)?.rules.drinks === 1) event.allow = false; }
function prayerForbidden(rules, prayer) {
  return rules.prayer === PRAYER.NONE || rules.prayer === PRAYER.NO_OVERHEADS && prayer.hint !== -1;
}
function prayerDisabled(event) {
  const game = gameOf(event.player);
  if (!game || !prayerForbidden(game.rules, event.prayer)) return;
  event.disabled = true;
  event.message = Rules.describe(game.rules, "prayer");
}

/** Nobody arrives, to fight or to watch, with anything running that the terms forbid. */
function prepare(player, rules) {
  const { PrayerData, PrayerHandler, CombatSpecial } = C.core;
  for (const [id, prayer] of PrayerData.prayerData) {
    if (player.getPrayerActive()[id] && prayerForbidden(rules, prayer)) PrayerHandler.deactivatePrayer(player, id, false);
  }
  // Combat.reset() does not disarm the special bar.
  if (player.isSpecialActivated() && specialRefusal(rules, player.getCombatSpecial()?.getId())) {
    player.setSpecialActivated(false);
    CombatSpecial.updateBar(player);
  }
}
/**
 * TSPS policy: hits still in the air when somebody goes in, falls, leaves or the battle ends land on nobody, and a bleed
 * or burn ends there. At Ferox they would kill for real. Their ammunition, runes and charges stay spent.
 */
function discardQueuedHits(player) {
  player.getCombat().getHitQueue().clearIncoming();
  C.api.emitCustomEvent("combat:clear-bleed", { target: player });
  C.api.emitCustomEvent("combat:clear-burn", { target: player });
  C.core.HitQueue.dropHitsFrom(player);
  player.getCombat().setCastSpell(null);
}
function attach(api) {
  api.onCanEat(canEat);
  api.onCanDrink(canDrink);
  api.onPrayerDisabled(prayerDisabled);
  api.onSpecialAttackDisabled(specialDisabled);
  api.onSpellDisabled(spellDisabled);
}
module.exports = { canAttack, prepare, discardQueuedHits, attach };
