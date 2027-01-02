/**
 * Clothes pouch (https://oldschool.runescape.wiki/w/Clothes_pouch): leather on the blueprint with
 * a needle and thread, or with a costume needle and none, Crafting 50 and Woodcutting 50, 47
 * Crafting XP and 3 ticks. The blueprint and leather are consumed; the needle is not.
 *
 * No recording shows the craft, so it uses the leather needle animation and the existing sewing
 * delay. The pouch is attached to a Forestry kit/basket by the storage unit.
 */

const TICKS = 3;
const XP = 47;
const LEVEL = 50;
const SEQUENCE = "human_leather_crafting"; // as leather's needle sewing

const PendingCraft = require("../PendingCraft");

let core = null;
let api = null;


function create(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const I = core.ItemIdentifiers;
  const blueprint = I.CLOTHES_POUCH_BLUEPRINT;
  const leather = I.LEATHER;
  const pair = [usedItemId, usedWithItemId];
  if (!pair.includes(blueprint) || !pair.includes(leather)) return;
  event.handled = true;
  if (!core.WorldDefinition.isMembersWorld()) {
    player.sendMessage("You need to be on a members' world to make that.");
    return;
  }
  const inventory = player.getInventory();
  const needle = inventory.contains(I.NEEDLE);
  const costumeNeedle = inventory.contains(I.COSTUME_NEEDLE);
  const useThread = needle && inventory.contains(I.THREAD);
  if (!useThread && !costumeNeedle) {
    player.sendMessage(needle ? "You need some thread to make that." : "You need a needle to make that.");
    return;
  }
  const skills = player.getSkillManager();
  if (skills.getCurrentLevel(core.Skill.CRAFTING) < LEVEL) {
    player.sendMessage(`You need a Crafting level of ${LEVEL} to make that.`);
    return;
  }
  if (skills.getCurrentLevel(core.Skill.WOODCUTTING) < LEVEL) {
    player.sendMessage(`You need a Woodcutting level of ${LEVEL} to make that.`);
    return;
  }
  if (!inventory.contains(blueprint)) return;
  if (!inventory.contains(leather)) {
    player.sendMessage("You need some leather to make that.");
    return;
  }
  if (!PendingCraft.start(api, player, TICKS, () => {
    if (!player.isRegistered?.() || !inventory.contains(blueprint) || !inventory.contains(leather)) return;
    const threadAtCompletion = inventory.contains(I.NEEDLE) && inventory.contains(I.THREAD);
    if (!threadAtCompletion && !inventory.contains(I.COSTUME_NEEDLE)) return;
    inventory.deleteNumber(blueprint, 1);
    inventory.deleteNumber(leather, 1);
    if (threadAtCompletion) api.emitCustomEvent("crafting:use-thread", { player, needleId: I.NEEDLE });
    inventory.adds(I.CLOTHES_POUCH, 1);
    skills.addExperience(core.Skill.CRAFTING, XP);
  })) return;
  const sequence = core.CacheDefinitions.getSeqId(SEQUENCE);
  if (sequence != null) player.performAnimation(new core.Animation(sequence));
}

/** The blueprint's own Craft option: the same as using leather on it. */
function craftOption(event) {
  event.handled = true;
  create({ player: event.player, usedItemId: event.itemId, usedWithItemId: core.ItemIdentifiers.LEATHER });
}

function attach(pluginApi) {
  core = pluginApi.core;
  api = pluginApi;
  api.onItemOnItem("Clothes pouch blueprint", "Leather", create, { noted: false });
  api.onItemAction("Clothes pouch blueprint", { Craft: craftOption });
  api.onPlayerLogout(({ player }) => PendingCraft.clear(player));
}

module.exports = attach;
Object.assign(module.exports, { attach, create, TICKS, XP, LEVEL });
