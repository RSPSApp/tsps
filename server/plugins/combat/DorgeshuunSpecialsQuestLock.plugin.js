/**
 * The special attacks of the bone dagger (Backstab) and the Dorgeshuun crossbow (Snipe) before Death to the Dorgeshuun.
 * Wiki (Bone dagger): "While the weapon can be used prior to the Death to the Dorgeshuun quest, the special attack can
 * only be used after completion"; (Dorgeshuun crossbow): "The special attack requires completion of the quest Death to
 * the Dorgeshuun." TSPS wording for the refusal: neither page quotes a line.
 *
 * As the other quest requirements of equipment, it is lifted by the world's `quests:equipment-requirements` switch and
 * by "quest:equipment-waived" (whoever hands the weapon out).
 */
const QUEST = { key: "death_to_the_dorgeshuun", name: "Death to the Dorgeshuun" };
const SPECIALS = new Set(["bone_dagger", "dorgeshuun_crossbow"]);
const REQUIREMENTS_CONFIG = "quests:equipment-requirements";
const REFUSAL = `You need to complete ${QUEST.name} to use this special attack.`;

function questComplete(api, player) {
  const request = { player, key: QUEST.key, complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete !== false; // Nothing answers on a server without the quest.
}

function waived(api, player) {
  const { Equipment } = api.core;
  const itemId = player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId();
  const request = { player, itemId, waived: false };
  api.emitCustomEvent("quest:equipment-waived", request);
  return request.waived === true;
}

function specialDisabled(api, event) {
  if (!SPECIALS.has(event.specialAttackId)) return;
  if (api.getPluginConfig(REQUIREMENTS_CONFIG, true) === false) return;
  if (questComplete(api, event.player) || waived(api, event.player)) return;
  event.disabled = true;
  event.message = REFUSAL;
}

module.exports = {
  name: "DorgeshuunSpecialsQuestLock",
  description: "Refuses the bone dagger's and Dorgeshuun crossbow's special attacks until Death to the Dorgeshuun is done.",
  members: true,
  register(api) {
    api.onSpecialAttackDisabled(specialDisabled.bind(null, api));
  },
};
