/**
 * Efaritay's aid (https://oldschool.runescape.wiki/w/Efaritay%27s_aid): the vampyre bonuses are
 * Vampyrebane.EquipmentEffects'. This adds the ring's charges, which the Wiki gives:
 * - 200 charges, kept per player like other enchanted jewellery, not on the ring.
 * - "One charge is consumed per attack while Efaritay's aid is equipped, provided the attack was a
 *   successful hit against a relevant target": an accurate melee or ranged hit on a vampyre (the
 *   ring does nothing for spells here). Each target of a chinchompa uses one.
 * - At 10 left "Your ring has 10 charges left." (red); at none "Your ring crumbles to dust." (red).
 * - Check shows the charges; Break destroys the ring so the next one starts with all 200.
 * No recording has a Check or Break reply for this ring: Check follows the Flamtaer bracelet's
 * recorded line (capture 1846), Break the Slayer bracelets' wording.
 */

const CHARGES_ATTRIBUTE = "efaritays-aid-charges";
const MAX_CHARGES = 200;
const WARNING_CHARGES = 10;
const WARNING_MESSAGE = `<col=ff0000>Your ring has ${WARNING_CHARGES} charges left.</col>`;
const CRUMBLE_MESSAGE = "<col=ff0000>Your ring crumbles to dust.</col>";

let core = null;

function charges(player) {
  const saved = Number(player.getAttribute(CHARGES_ATTRIBUTE));
  return Number.isInteger(saved) && saved > 0 && saved <= MAX_CHARGES ? saved : MAX_CHARGES;
}

function isRing(item) {
  return item?.getId?.() === core.ItemIdentifiers.EFARITAYS_AID;
}

function isVampyre(entity) {
  if (!entity?.isNpc?.()) return false;
  const npc = entity.getAsNpc();
  const definition = npc.getCurrentDefinition?.() ?? npc.getDefinition?.();
  return definition?.hasAttribute?.("vampyre") === true;
}

/** One charge for an accurate melee or ranged hit on a vampyre; the last one crumbles the worn ring. */
function onHitResolved({ attacker, target, hit }) {
  if (!attacker?.isPlayer?.() || !hit?.isAccurate?.() || !isVampyre(target)) return;
  const type = hit.getCombatType?.();
  if (type !== core.CombatType.MELEE && type !== core.CombatType.RANGED) return;
  const player = attacker.getAsPlayer();
  const equipment = player.getEquipment();
  if (!isRing(equipment.getItems()[core.Equipment.RING_SLOT])) return;
  const left = charges(player) - 1;
  if (left > 0) {
    player.setAttribute(CHARGES_ATTRIBUTE, left);
    if (left === WARNING_CHARGES) player.sendMessage(WARNING_MESSAGE);
    return;
  }
  player.setAttribute(CHARGES_ATTRIBUTE, MAX_CHARGES);
  equipment.set(core.Equipment.RING_SLOT, new core.Item(-1));
  equipment.refreshItems();
  player.sendMessage(CRUMBLE_MESSAGE);
}

function check({ player, item }) {
  if (!isRing(item)) return false;
  const left = charges(player);
  player.sendMessage(`Your efaritay's aid has ${left} charge${left === 1 ? "" : "s"} left.`);
}

/** Inventory Break only: the worn ring has Check and Remove. */
function breakRing({ player, item, slot, interfaceId }) {
  if (!isRing(item) || interfaceId === core.Equipment.INVENTORY_INTERFACE_ID) return false;
  const inventory = player.getInventory();
  if (!isRing(inventory.get(slot))) return false;
  inventory.deleteAtSlot(slot, 1);
  player.setAttribute(CHARGES_ATTRIBUTE, MAX_CHARGES);
  player.sendMessage(`You break the ring. Your next ring will start with ${MAX_CHARGES} charges.`);
}

module.exports = {
  name: "EfaritaysAid",
  description: "Efaritay's aid: 200 charges, one per successful hit on a vampyre, with Check and Break.",
  members: true,
  register(api) {
    core = api.core;
    api.persistAttribute(CHARGES_ATTRIBUTE, MAX_CHARGES);
    api.onCombatHitResolved(onHitResolved);
    api.onItemAction("Efaritay's aid", { Check: check, Break: breakRing });
  },
  CHARGES_ATTRIBUTE,
  MAX_CHARGES,
  _test: { onHitResolved, check, breakRing, charges },
};
