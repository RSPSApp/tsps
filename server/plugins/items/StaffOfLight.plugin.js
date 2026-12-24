/**
 * Saradomin's light on a staff of the dead makes a staff of light, for good: "This process is irreversible" (Wiki:
 * Staff of Light 15364807, which names no skill, tool or quest).
 * Ours: no recording or Wiki page shows the combination. It asks first and answers in item boxes, as the quartz
 * sceptres do (rsprox 821, docs/quartz-sceptres.md), because it costs two valuable items and cannot be undone. No
 * animation or sound is known, so it has none.
 * Only the plain staff takes the light: the toxic one has its own name, and a minigame's copy shares this one's.
 */
const { restricted, PRESET_TEXT } = require("./PoweredStaff");

const LIGHT = "Saradomin's light";
const STAFF = "Staff of the Dead";
const PARTS = `${LIGHT} and ${STAFF}`;

let api, core;

function combineNow(player, light, staff) {
  const { ItemIdentifiers: I } = core;
  const inventory = player.getInventory(), items = inventory.getItems();
  // Either may have gone while the question was open.
  if (!items.includes(light) || light.getId() !== I.SARADOMINS_LIGHT) return;
  if (!items.includes(staff) || staff.getId() !== I.STAFF_OF_THE_DEAD) return;
  inventory.deleteAtSlot(items.indexOf(light), 1);
  staff.setId(I.STAFF_OF_LIGHT);
  inventory.refreshItems();
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.ItemStatementDialogue(0, I.STAFF_OF_LIGHT, `You successfully combine the ${PARTS} to create a Staff of Light.`))
    .add(new core.EndDialogue(1)));
}

function combine({ player, usedItem, usedWithItem }) {
  const { ItemIdentifiers: I } = core;
  const light = usedItem.getId() === I.SARADOMINS_LIGHT ? usedItem : usedWithItem;
  const staff = light === usedItem ? usedWithItem : usedItem;
  if (light.getId() !== I.SARADOMINS_LIGHT || staff.getId() !== I.STAFF_OF_THE_DEAD) return false;
  if (restricted(light) || restricted(staff)) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.DoubleItemStatementDialogue(0, I.SARADOMINS_LIGHT, I.STAFF_OF_THE_DEAD,
      `Are you sure you wish to combine the ${PARTS} to create a Staff of Light?`))
    .add(new core.ActionDialogue(1, {
      execute: () => api.sendMultiChatboxPrompt(player, `Combine the ${PARTS}?`,
        "Yes.", () => combineNow(player, light, staff),
        "No.", () => {}),
    })));
}

module.exports = {
  name: "StaffOfLight",
  description: "Combines Saradomin's light with a staff of the dead into a staff of light, after asking.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    api.onItemOnItem(LIGHT, STAFF, combine, { noted: false });
  },
};
