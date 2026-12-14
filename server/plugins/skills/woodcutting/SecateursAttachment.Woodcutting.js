/**
 * Secateurs blade and attachment (https://oldschool.runescape.wiki/w/Secateurs_attachment):
 * a blade on an iron bar makes 50 attachments (Smithing 35, Woodcutting 35, 32 Crafting XP,
 * 3 ticks); a carried attachment is consumed on a successful tree-leaf roll and adds a second
 * leaf, whether it is in the pack or stored in the Forestry kit.
 *
 * The creation is the Wiki's; no recording shows its animation or lines, so it uses the
 * Smithing hammering animation and no invented chat line.
 */
const PendingCraft = require("../PendingCraft");

let core = null;
let api = null;

const CREATIONS_PER_ACTION = 50;
const CREATION_TICKS = 3;
const CRAFTING_XP = 32;
const SMITHING_LEVEL = 35;
const WOODCUTTING_LEVEL = 35;


function hammering() {
  const sequence = core.CacheDefinitions.getSeqId("human_smithing");
  return sequence == null ? null : new core.Animation(sequence);
}

function create(event) {
  const blade = core.ItemIdentifiers.SECATEURS_BLADE;
  const bar = core.ItemIdentifiers.IRON_BAR;
  const pair = [event.usedItemId, event.usedWithItemId];
  if (!pair.includes(blade) || !pair.includes(bar)) return;
  event.handled = true;
  const { player } = event;
  if (!core.WorldDefinition.isMembersWorld()) {
    player.sendMessage("You need to be on a members' world to make that.");
    return;
  }
  const skills = player.getSkillManager();
  if (skills.getCurrentLevel(core.Skill.SMITHING) < SMITHING_LEVEL) {
    player.sendMessage(`You need a Smithing level of ${SMITHING_LEVEL} to make that.`);
    return;
  }
  if (skills.getCurrentLevel(core.Skill.WOODCUTTING) < WOODCUTTING_LEVEL) {
    player.sendMessage(`You need a Woodcutting level of ${WOODCUTTING_LEVEL} to make that.`);
    return;
  }
  const inventory = player.getInventory();
  if (!inventory.contains(blade) || !inventory.contains(bar)) return;
  if (!PendingCraft.start(api, player, CREATION_TICKS, () => {
    if (!player.isRegistered?.() || !inventory.contains(blade) || !inventory.contains(bar)) return;
    inventory.deleteNumber(blade, 1);
    inventory.deleteNumber(bar, 1);
    inventory.adds(core.ItemIdentifiers.SECATEURS_ATTACHMENT, CREATIONS_PER_ACTION);
    skills.addExperience(core.Skill.CRAFTING, CRAFTING_XP);
  })) return;
  const animation = hammering();
  if (animation) player.performAnimation(animation);
}

/** Whether a leaf that was just received also consumes a carried attachment; true when it did. */
function extraLeaf(player) {
  const attachment = core.ItemIdentifiers.SECATEURS_ATTACHMENT;
  const inventory = player.getInventory();
  if (inventory.contains(attachment)) {
    inventory.deleteNumber(attachment, 1);
    return true;
  }
  const held = { player, itemId: attachment, amount: 0 };
  api.emitCustomEvent("storage:amount", held);
  if (held.amount < 1) return false;
  const take = { player, itemId: attachment, amount: 1, taken: 0 };
  api.emitCustomEvent("storage:take", take);
  return take.taken > 0;
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.onItemOnItem("Secateurs blade", "Iron bar", create, { noted: false });
  api.onPlayerLogout(({ player }) => PendingCraft.clear(player));
}

module.exports = { attach, create, extraLeaf, CREATIONS_PER_ACTION, CRAFTING_XP };
