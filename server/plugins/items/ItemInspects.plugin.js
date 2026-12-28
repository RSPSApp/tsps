/**
 * Inspect and Read on items whose only answer is a line beside an item: the object box (193), the
 * line also going to the chat. Inspect's lines are in data/item-inspects.json, from rsprox.net index
 * recordings; Read's are in data/item-reads.json, from a recording and the Wiki (docs/item-inspects.md),
 * one of them a chat line with no box. Neither changes anything.
 */
const lines = require("./data/item-inspects.json");
const reads = require("./data/item-reads.json");

/** Item name -> its Inspect line. */
const INSPECTS = new Map(Object.entries(lines).filter(([name]) => !name.startsWith("_")));
/** Item name -> its Read line, with the item to show instead of itself, the text's colour, and whether it is only a chat line. */
const READS = new Map(Object.entries(reads).filter(([name]) => !name.startsWith("_")));

let core;

/** The item's object box, its line wrapped as live breaks it. */
function inspect({ player, itemId }) {
  const text = INSPECTS.get(core.ItemDefinition.forId(itemId).getName());
  if (!text) return false;
  showBox(player, itemId, text);
}

/** A readable item's object box, or chat line. */
function read({ player, itemId }) {
  const entry = READS.get(core.ItemDefinition.forId(itemId).getName());
  if (!entry) return false;
  if (entry.chat) {
    player.sendMessage(`<col=${entry.colour}>${entry.text}</col>`);
    return;
  }
  showBox(player, entry.item ? core.ItemIdentifiers[entry.item] : itemId, entry.text, entry.colour);
}

function showBox(player, itemId, text, colour) {
  // The client drops a colour at a line break, so each line opens it again and the last closes it, as live's boxes do.
  const lines = core.ChatTextLayout.wrap(text).map(line => colour ? `<col=${colour}>${line}` : line);
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.ItemStatementDialogue(0, itemId, lines.join("<br>") + (colour ? "</col>" : ""))));
}

module.exports = {
  name: "ItemInspects",
  description: "Inspect on the sailing keys and shipbuilding parts (stormy, fetid and serrated keys, barrel stand, bottled storm, captured wind mote, Heart of Ithell, the three Barracuda Trial fabric rolls), the unscented vyre noble disguise, Vorkath's head, the inert sailors' amulet and the black tourmaline core shows the item's line in an object box, and so does Read on the rune pouch note and the Trouver parchment; the looting bag note's is a chat message.",
  members: true,
  _test: { INSPECTS, READS, inspect, read },
  register(api) {
    core = api.core;
    for (const name of INSPECTS.keys()) api.onItemAction(name, { Inspect: inspect });
    for (const name of READS.keys()) api.onItemAction(name, { Read: read });
  },
};
