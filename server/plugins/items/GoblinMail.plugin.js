// OSRS Wiki: Goblin_mail. Wear is a real cache action (BODY slot), but only
// the Land of the Goblins transformation makes this armour fit the player.
// Cache gameval: lotg_player_is_a_goblin, varbit 13612.
const GOBLIN_FORM_VARBIT = 13612;
const GOBLIN_MAIL_NAME = /^(?:(?:orange|blue|red|black|yellow|green|purple|pink|white) )?goblin mail$/i;

/**
 * Dyeing. The mail changes in its own slot, the dye's slot empties, "You dye the goblin mail <colour>." and the sound:
 * plain mail blue and orange (rsprox.com d197c6b7 ticks 1501 and 1503, d6cfc3ea ticks 489 and 494, revision 241) and
 * black (rsprox 1694 tick 1001); white mail yellow, yellow blue, blue orange, orange purple (1694 ticks 1724, 1755,
 * 1789 and 1822). Ours: the other pairs of these five dyes and nine mails do the same, and mail that already has
 * the dye's colour is left alone. Missing: red, green and pink dye do nothing, and pink mail cannot be dyed.
 */
const DYE_COLOURS = ["yellow", "blue", "orange", "purple", "black"];
const MAIL_COLOURS = [...DYE_COLOURS, "red", "green", "white"];
const DYE_SOUND = 2392;
const PRESET_LINE = "Preset items cannot be used for this.";

/** Preset copies are tagged untradeable, unbankable and preset: they never make a plain mail. */
const isPreset = (item) => item.isPresetItem() || item.isUntradeable() || item.isUnbankable();

function dyeGoblinMail(core, event) {
  const { ItemIdentifiers: Items } = core;
  const { player, usedItemId, usedItemSlot, usedWithItemId, usedWithItemSlot } = event;
  const colourOf = (id) => DYE_COLOURS.find((colour) => Items[`${colour.toUpperCase()}_DYE`] === id);
  const dyeUsed = colourOf(usedItemId) !== undefined;
  const colour = colourOf(dyeUsed ? usedItemId : usedWithItemId);
  if (!colour) return;
  const mailId = dyeUsed ? usedWithItemId : usedItemId;
  const dyedId = Items[`${colour.toUpperCase()}_GOBLIN_MAIL`];
  const mails = [Items.GOBLIN_MAIL, ...MAIL_COLOURS.map((name) => Items[`${name.toUpperCase()}_GOBLIN_MAIL`])];
  if (mailId === dyedId || !mails.includes(mailId)) return;
  event.handled = true;
  if (isPreset(event.usedItem) || isPreset(event.usedWithItem)) {
    player.sendMessage(PRESET_LINE);
    return;
  }
  const inventory = player.getInventory();
  inventory.deleteAtSlot(dyeUsed ? usedItemSlot : usedWithItemSlot, 1, false);
  inventory.setItem(dyeUsed ? usedWithItemSlot : usedItemSlot, new core.Item(dyedId, 1));
  inventory.refreshItems();
  player.sendMessage(`You dye the goblin mail ${colour}.`);
  player.getPacketSender().sendSound(DYE_SOUND, 1, 0);
}

function canWearGoblinMail(event) {
  if (!GOBLIN_MAIL_NAME.test(event.item.getDefinition().getName())) return;
  if (event.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT) === 1) return;
  event.allow = false;
  event.player.sendMessage("This armour is too small for you. It was made for a goblin.");
}

/**
 * Mail on a player who is no goblin comes off into the pack. With the pack full it stays on until there is room, but after
 * a teleport out of the goblins' caves it is "permanently destroyed" (Wiki, Land of the Goblins). The line then is ours.
 */
function repairHumanGoblinMail(core, { player, teleported = false }) {
  if (player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT) === 1) return;
  const item = player.getEquipment().get(core.Equipment.BODY_SLOT);
  if (!GOBLIN_MAIL_NAME.test(item.getDefinition().getName())) return;
  // Keep an existing invalid item safe: the ordinary unequip path only runs
  // when it can put the item in the bag. Never destroy it or drop it on login.
  if (player.getInventory().getFreeSlots() < 1) {
    if (teleported) {
      player.getEquipment().set(core.Equipment.BODY_SLOT, new core.Item(-1, 0));
      player.getEquipment().refreshItems();
      core.BonusManager?.update?.(player);
      player.getUpdateFlag().flag(core.Flag.APPEARANCE);
      player.sendMessage("The goblin mail is too small for you now, and you have no room for it. It is destroyed.");
      return;
    }
    player.sendMessage("Make an inventory space to remove the goblin mail; it is too small for you.");
    return;
  }
  core.EquipPacketListener.unequip(player, core.Equipment.BODY_SLOT);
}

module.exports = {
  name: "GoblinMail",
  description: "Dyes goblin mail, stops it being worn unless the player is in the Land of the Goblins goblin form, and unequips it if they stop being one.",
  register(api) {
    api.onCanEquip(canWearGoblinMail);
    api.onItemOnItem(dyeGoblinMail.bind(null, api.core));
    api.onCustomEvent("player:bootstrap-complete", repairHumanGoblinMail.bind(null, api.core));
    api.onCustomEvent("equipment:changed", repairHumanGoblinMail.bind(null, api.core));
    // Wiki (Land of the Goblins): the mail comes off when the goblin form reverts, e.g. at the quest's end.
    api.onCustomEvent("goblin-form:ended", repairHumanGoblinMail.bind(null, api.core));
  },
};
