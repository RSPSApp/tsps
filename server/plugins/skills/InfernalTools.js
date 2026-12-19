/**
 * Recharging an infernal axe, pickaxe or harpoon, shared by the three tool plugins.
 * OSRS Wiki (Infernal axe, Infernal pickaxe, Infernal harpoon, "Charges"): a smouldering stone or the
 * matching dragon tool used on the infernal tool is consumed, "adding 5,000 charges and granting 350
 * Firemaking and 200 [Woodcutting/Mining/Fishing] experience". Since the 14 October 2026 update (Wiki,
 * Update:More Gathering Efficiencies) that works on a charged tool too: "Infernal Tools can now be recharged
 * without needing to be fully depleted first." The Wiki names no level for recharging (only for creating).
 * It doesn't say whether a top-up can go past 5,000, so the charges are capped at 5,000 (100.0% on
 * "Check") and a full tool keeps the stone. No recording has a recharge, so the messages are ours.
 */
const RECHARGE_FIREMAKING_XP = 350;
const RECHARGE_SKILL_XP = 200;

function chargesOf(item, metaKey, maxCharges) {
  const saved = Number(item.getMetaValue?.(metaKey)?.charges);
  return Number.isFinite(saved) ? Math.max(0, Math.min(maxCharges, Math.floor(saved))) : maxCharges;
}

/**
 * Registers the recharge for one tool. `unchargedByCharged` maps each charged id to its uncharged id;
 * `sourceIds` are the smouldering stone and the dragon tool; `skill` gets the 200 experience.
 */
function registerRecharge(api, { name, unchargedByCharged, sourceIds, metaKey, maxCharges, skill }) {
  const { Skill } = api.core;
  const chargedByUncharged = new Map([...unchargedByCharged].map(([charged, uncharged]) => [uncharged, charged]));
  const isTool = (id) => unchargedByCharged.has(id) || chargedByUncharged.has(id);
  const sources = new Set(sourceIds);

  function recharge(event) {
    const { player } = event;
    const toolFirst = isTool(event.usedItemId) && sources.has(event.usedWithItemId);
    if (!toolFirst && !(isTool(event.usedWithItemId) && sources.has(event.usedItemId))) {
      return;
    }
    event.handled = true;
    const toolSlot = toolFirst ? event.usedItemSlot : event.usedWithItemSlot;
    const sourceSlot = toolFirst ? event.usedWithItemSlot : event.usedItemSlot;
    const inventory = player.getInventory();
    const tool = inventory.getItems()[toolSlot];
    const source = inventory.getItems()[sourceSlot];
    if (!tool || !source) return;
    const charged = unchargedByCharged.has(tool.getId());
    if (charged && chargesOf(tool, metaKey, maxCharges) >= maxCharges) {
      player.sendMessage(`Your ${name} is already fully charged.`);
      return;
    }
    inventory.deleteNumber(source.getId(), 1);
    if (!charged) {
      tool.setId(chargedByUncharged.get(tool.getId()));
    }
    tool.setMetaValue(metaKey, { charges: maxCharges });
    inventory.refreshItems();
    player.getSkillManager().addExperiences(Skill.FIREMAKING, RECHARGE_FIREMAKING_XP);
    player.getSkillManager().addExperiences(skill, RECHARGE_SKILL_XP);
    player.sendMessage(`You recharge your ${name}.`);
  }

  api.onItemOnItem(recharge, { noted: false });
  return recharge;
}

module.exports = { registerRecharge, chargesOf, RECHARGE_FIREMAKING_XP, RECHARGE_SKILL_XP };
