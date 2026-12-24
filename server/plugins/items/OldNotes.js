/**
 * Old notes that lie about one by one and make a book together: the Lithkren Vault's (LithkrenVaultNotes.plugin.js) and
 * Mount Karuulm's (KaruulmNotes.plugin.js). Finding a note, Read on it and joining all of them; what each place says is
 * its own. Recording 722 has it for the Lithkren notes (docs/lithkren-vault-notes.md).
 */
const NOTE_INTERFACE = 291;
const NOTE_FIRST_LINE = 5;
const FIND_SOUND = 2582;
const COMBINED = "You combine the notes into a makeshift book.";

/** One set: `notes` (obj gamevals), `book` (the obj they make) and `texts` (each note's twelve lines). */
function oldNotes(core, { notes, book, texts }) {
  const obj = (gameval) => core.CacheDefinitions.getObjId(gameval);

  /** Puts the note in the inventory; false when it has no room, which has its own line. */
  function find(player, note) {
    if (player.getInventory().getFreeSlots() < 1) {
      player.getInventory().full();
      return false;
    }
    player.getInventory().add(new core.Item(obj(note), 1), true);
    player.getPacketSender().sendSound(FIND_SOUND, 255, 0);
    return true;
  }

  function read({ player, itemId }) {
    const note = notes.find((gameval) => obj(gameval) === itemId);
    if (!note) return false;
    const sender = player.getPacketSender();
    texts[note].forEach((line, index) => sender.sendString(line, (NOTE_INTERFACE << 16) | (NOTE_FIRST_LINE + index)));
    sender.sendInterface(NOTE_INTERFACE);
    return true;
  }

  /** With every note carried they become the book, in the first slot they leave; false without them all. */
  function combine(player) {
    const inventory = player.getInventory();
    const ids = notes.map(obj);
    if (!ids.every((id) => inventory.contains(id))) return false;
    for (const id of ids) inventory.deleteAtSlot(inventory.getItems().findIndex((item) => item?.getId() === id), 1);
    inventory.add(new core.Item(obj(book), 1), true);
    return true;
  }

  /** Said once `combine` has made the book. */
  const sayCombined = (player) => itemBox(player, COMBINED, obj(book));

  function itemBox(player, text, itemId) {
    const { DialogueChainBuilder, ItemStatementDialogue, EndDialogue } = core;
    // The item box also writes the line to chat as a mesbox, which is all live sends (rec 722).
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ItemStatementDialogue(0, itemId, text),
      new EndDialogue(1),
    ));
  }

  return { find, read, combine, sayCombined, itemBox, includes: (itemId) => notes.some((note) => obj(note) === itemId) };
}

module.exports = { oldNotes, FIND_SOUND, COMBINED };
