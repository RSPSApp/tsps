/**
 * Knight's notes (11842 sealed, 11843 opened): Sir Gerry's scroll for Sir Tiffy. Reading a
 * sealed copy breaks the wax seal and shows its text (Wiki: Knight's notes transcript).
 */
const SEALED = 11842;
const OPENED = 11843;
const TEXT = "My friend, you were right to send me to investigate the dwarf's drunken claims, for I have discovered a treasure beyond our wildest dreams. The aviansie are alive, and I suspect they still guard the Godsword! Beneath the remnants of the temple a great battle is being fought between followers of Bandos, Armadyl, Saradomin and Zamorak. My command was slaughtered and I am grieviously wounded. YOU MUST PREVENT THE GODSWORD FROM FALLING INTO THE WRONG HANDS! I do not know how I am going to get this message to you, why is that talking skull never around when he's needed? Your comrade, Sir Gerry.";

let core = null;

function read({ player, item, itemId }) {
  if (itemId === SEALED && item) {
    const inventory = player.getInventory();
    const at = inventory.getItems().indexOf(item);
    if (at < 0) return;
    inventory.setItem(at, new core.Item(OPENED, 1));
    inventory.refreshItems();
  }
  const lines = core.ChatTextLayout.wrap(TEXT);
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.ItemStatementDialogue(0, itemId === SEALED ? OPENED : itemId, lines.join("<br>"))));
}

module.exports = {
  name: "KnightsNotes",
  description: "Reading Knight's notes breaks the seal and shows Sir Gerry's message.",
  members: true,
  register(api) {
    core = api.core;
    api.onItemAction("Knight's notes", { Read: read });
  },
};
