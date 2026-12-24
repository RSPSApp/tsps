const { Equipment } = require("../../../src/main/typescript/elvarg/game/model/container/impl/Equipment");
const { BonusManager } = require("../../../src/main/typescript/elvarg/game/model/equipment/BonusManager");
const { CombatType } = require("../../../src/main/typescript/elvarg/game/content/combat/CombatType");
const { ItemIdentifiers } = require("../../../src/main/typescript/elvarg/util/ItemIdentifiers");

// Wiki: full Justiciar set reduces non-PvP, non-typeless combat damage by
// defenceBonus / 3000 for the attack's style, always at least 1 and never more
// than the hit itself. It stacks additively with the Elysian passive.
const SET = new Map([
  [Equipment.HEAD_SLOT, ItemIdentifiers.JUSTICIAR_FACEGUARD],
  [Equipment.BODY_SLOT, ItemIdentifiers.JUSTICIAR_CHESTGUARD],
  [Equipment.LEG_SLOT, ItemIdentifiers.JUSTICIAR_LEGGUARDS],
]);

/** The set in the equipment effects panel (enum 3047). */
const SET_TEXT = 15;

function defenceBonusIndex(context) {
  if (context.type === CombatType.MAGIC) {
    return BonusManager.DEFENCE_MAGIC;
  }
  if (context.type === CombatType.RANGED) {
    return BonusManager.DEFENCE_RANGE;
  }
  return Number.isInteger(context.meleeAttackBonusIndex) ? context.meleeAttackBonusIndex : BonusManager.DEFENCE_CRUSH;
}

function wearingFullSet(player) {
  const items = player.getEquipment().getItems();
  for (const [slot, id] of SET) {
    if (items[slot]?.getId?.() !== id) {
      return false;
    }
  }
  return true;
}

function addSetText(request) {
  const player = request?.player;
  if (player?.getEquipment && wearingFullSet(player)) request.setTexts?.push(SET_TEXT);
}

function applyJusticiarDamage(entity, hitDamage, context = {}) {
  if (!entity?.isPlayer?.() || !(hitDamage?.getDamage?.() > 0)) {
    return;
  }
  if (context.attacker?.isPlayer?.()) {
    return; // the set effect does not apply in PvP
  }
  const player = entity.getAsPlayer();
  if (!wearingFullSet(player)) {
    return;
  }
  const index = defenceBonusIndex(context);
  const bonus = Math.max(0, Number(player.getBonusManager?.()?.getDefenceBonus?.()?.[index] ?? 0));
  // The reduction comes off the roll (Wiki: of the incoming damage, a minimum of 1): a hit cut to the health left
  // (HitDamage.capTo) is reduced from its uncapped roll and capped again, so a 20 on 1 health still deals 1.
  const damage = hitDamage.getDamage();
  const rolled = hitDamage.getUncappedDamage?.() ?? damage;
  const reduction = Math.max(1, Math.floor((rolled * bonus) / 3000));
  hitDamage.setDamage(Math.max(0, rolled - reduction));
  if (rolled > damage) hitDamage.capTo(damage);
}

module.exports = function registerJusticiarEffects(api) {
  api.registerIncomingDamageModifier(applyJusticiarDamage, { reducesRoll: true });
  api.onCustomEvent?.("equipment:effects", addSetText);
};

module.exports._test = { addSetText };
