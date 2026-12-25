/**
 * The flooded tunnel under Harmony Island: https://oldschool.runescape.wiki/w/Harmony_Island
 *
 * The water is plane 1. The stairs into and out of it are LocTeleports' and, in the quest, GreatBrainRobbery's. Being in
 * it is recorded in rsprox 3032 (revision 231, normal world 367): brain_water_overlay opens as the player lands and run
 * goes off (ticks 6553, 7254), the diving gear can't be swapped or taken off (6873, 7028, 7113, 7114), and the overlay
 * closes on the way out, by the stairs (7152, 7258) or a teleport (9470).
 *
 * On the dry side past the water the gear stays on as well, in the words of the Wiki's transcript of The Great Brain
 * Robbery ("on the other side of the tunnel", revision 15383317).
 *
 * The water is a zone and not an area: an area of its own would replace the map-wide one of a PvP world here, and with it
 * the fighting, the teleport limits and the level bracket.
 *
 * Ours: the Medallion of the Deep, which the stairs accept in place of the helmet and the apparatus, stays on too; and
 * the far side's line answers a swap as it does a removal.
 */
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const WATER_OVERLAY = 448; // brain_water_overlay
/** Every tile that can be walked under water. */
const WATER = { minX: 3785, maxX: 3830, minY: 9246, maxY: 9261, levels: [1] };
/** The nine dry tiles past it, between the stairs and the ladder to the library. */
const FAR_SIDE = { minX: 3828, maxX: 3830, minY: 9253, maxY: 9255, levels: [0] };
const CANNOT_WEAR = "You cannot wear that without drowning.";
const CANNOT_REMOVE = "You can't remove that without drowning.";
const NO_WAY_BACK = "If you remove that, how will you get back to the other side of the flooded tunnel?";

let core;

function isIn({ minX, maxX, minY, maxY, levels }, player) {
  const at = player.getLocation();
  return at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY && levels.includes(at.getZ());
}

function inWater(player) {
  return isIn(WATER, player);
}

function showWater({ player }) {
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, WATER_OVERLAY, 1);
}

function hideWater({ player }) {
  const sender = player.getPacketSender();
  if (sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID)?.groupId === WATER_OVERLAY) sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
}

/** "gameframe:ready": Play on the welcome screen sent the game window again, without the overlay. */
function showAfterPlay({ player }) {
  if (inWater(player)) showWater({ player });
}

/** "loc-teleports:arrived": down the stairs into the water. The player may switch run on again. */
function stopRunning({ player }) {
  if (!inWater(player)) return;
  player.setRunning(false);
  player.getPacketSender().sendRunStatus();
}

function breathesWith(worn) {
  const { FISHBOWL_HELMET, DIVING_APPARATUS, MEDALLION_OF_THE_DEEP } = core.ItemIdentifiers;
  return worn.has(MEDALLION_OF_THE_DEEP) || (worn.has(FISHBOWL_HELMET) && worn.has(DIVING_APPARATUS));
}

/** What the player breathes with stays on; `replacement` is the item whose Wear would push it off. */
function keepGearOn(event) {
  const { player, item, replacement } = event;
  const wet = inWater(player);
  if (!wet && !isIn(FAR_SIDE, player)) return;
  const worn = new Set(player.getEquipment().getValidItems().map((each) => each.getId()));
  if (!breathesWith(worn)) return;
  worn.delete(item.getId());
  if (replacement) worn.add(replacement.getId());
  if (breathesWith(worn)) return;
  event.allow = false;
  if (!wet) player.sendMessage(NO_WAY_BACK);
  else player.sendMessage(replacement ? CANNOT_WEAR : CANNOT_REMOVE);
}

function bindCore(api) {
  core = api.core;
}

module.exports = {
  name: "HarmonyTunnel",
  description: "Harmony Island's flooded tunnel: the water over the screen, run switched off on the way in, and diving gear that stays on.",
  members: true,
  register(api) {
    bindCore(api);
    api.onZoneEnter(WATER, showWater);
    api.onZoneExit(WATER, hideWater);
    api.onCustomEvent("gameframe:ready", showAfterPlay);
    api.onCustomEvent("loc-teleports:arrived", stopRunning);
    api.onCanUnequip(keepGearOn);
  },
};
