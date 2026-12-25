/**
 * Crab Quest's shells as playable items: the quest's own shells and their drums on the sand (one note
 * each), and the shell collection the quest leaves behind (rsprox local 1003242, ticks 4908-5060).
 */
const SHELL_COLLECTION = 34589;
/** crab_shell_reward_1..7: the collection unpacked, in the order live fills the inventory. */
const REWARD_SHELLS = [34591, 34592, 34593, 34594, 34595, 34596, 34597];
/** The note of each quest shell, 34575-34581, then the two bad ones (crab_quest_musical_shell_*). */
const NOTES = [12142, 12143, 12144, 12145, 12146, 12140, 12141];
const QUEST_SHELL_NOTES = new Map([...NOTES.map((note, index) => [34575 + index, note]), [34582, 2128], [34583, 12112]]);
/** The shells handed in, on the sand around the crab: crab_shell_1..7_multi_final. */
const SAND_SHELL_NOTES = new Map(NOTES.map((note, index) => [62442 + index * 2, note]));
const QUEST_NOTE_RADIUS = 3;
const REWARD_NOTE_RADIUS = 6;
const REWARD_NOTE_DELAY = 16;
const FIRST_PLAY_ANIMATION = 14503;
const UNPACK_ANIMATION = 14415; // human_fletching_single_no_items_silent
const TEXT = {
  unpacked: "You unpack your shell collection.",
  packed: "You pack your shells up.",
  incomplete: "You need all 7 shells to collapse them back down.",
  // The two refusals are the Wiki's (Shell collection, Trivia); no recording tries either.
  bank: "Perhaps a bank is not the best place to practise...",
  wilderness: "Perhaps the Wilderness isn't the best place to practise...",
  // Ours: no recording unpacks it with a full inventory.
  full: "You don't have enough inventory space to unpack your shell collection.",
};

module.exports = function attachShellCollection(api) {
  const { Animation, DialogueChainBuilder, ItemStatementDialogue, Item, MapObjects, Sounds, Wilderness } = api.core;

  function note(player, soundId, at, radius, delay = 0) {
    Sounds.playAreaSound({ soundId, x: at.getX(), y: at.getY(), level: at.getZ(), loops: 1, delay, radius, source: player });
  }

  function itemBox(player, itemId, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
  }

  /** The Wiki's "next to a bank": a bank booth, chest or banker touching the player's tile (Ours: the distance). */
  function besideBank(player) {
    const at = player.getLocation();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const objects = MapObjects.mapObjects.get(MapObjects.getHash(at.getX() + dx, at.getY() + dy, at.getZ())) ?? [];
        if (objects.some((object) => object?.getDefinition?.()?.getActions?.()?.includes("Bank"))) return true;
      }
    }
    return false;
  }

  function unpack({ player, itemId, slot }) {
    if (itemId !== SHELL_COLLECTION) return false;
    const at = player.getLocation();
    if (Wilderness?.levelAt?.(at.getX(), at.getY()) > 0) return void player.sendMessage(TEXT.wilderness);
    if (besideBank(player)) return void player.sendMessage(TEXT.bank);
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() < REWARD_SHELLS.length - 1) return void player.sendMessage(TEXT.full);
    if (inventory.getItems()[slot]?.getId() !== SHELL_COLLECTION) return;
    inventory.setItem(slot, new Item(REWARD_SHELLS[0], 1));
    for (const shell of REWARD_SHELLS.slice(1)) inventory.adds(shell, 1);
    inventory.refreshItems();
    player.performAnimation(new Animation(UNPACK_ANIMATION));
    itemBox(player, SHELL_COLLECTION, TEXT.unpacked);
  }

  function collapse({ player, itemId }) {
    if (!REWARD_SHELLS.includes(itemId)) return false;
    const inventory = player.getInventory();
    if (!REWARD_SHELLS.every((shell) => inventory.getAmount(shell) > 0)) {
      itemBox(player, itemId, TEXT.incomplete);
      return;
    }
    const slot = inventory.getSlotForItemId(REWARD_SHELLS[0]);
    for (const shell of REWARD_SHELLS) inventory.deleteNumber(shell, 1);
    inventory.setItem(slot, new Item(SHELL_COLLECTION, 1));
    inventory.refreshItems();
    itemBox(player, SHELL_COLLECTION, TEXT.packed);
  }

  function play({ player, itemId }) {
    const index = REWARD_SHELLS.indexOf(itemId);
    if (index >= 0) {
      player.performAnimation(new Animation(FIRST_PLAY_ANIMATION + index));
      note(player, NOTES[index], player.getLocation(), REWARD_NOTE_RADIUS, REWARD_NOTE_DELAY);
      return;
    }
    const sound = QUEST_SHELL_NOTES.get(itemId);
    if (sound === undefined) return false;
    note(player, sound, player.getLocation(), QUEST_NOTE_RADIUS);
  }

  /** "Sound" on a shell handed in; true when the loc is one. */
  function playSandShell(player, objectId, at) {
    // The click carries the multiloc's id; its visible child is the next id.
    const sound = SAND_SHELL_NOTES.get(objectId) ?? SAND_SHELL_NOTES.get(objectId - 1);
    if (sound === undefined) return false;
    note(player, sound, at, QUEST_NOTE_RADIUS);
    return true;
  }

  api.onItemAction("Shell collection", { Unpack: unpack });
  api.onItemAction("Shell", { Sound: play });
  for (const name of ["Shell C", "Shell D", "Shell E", "Shell F", "Shell G", "Shell A", "Shell A#"]) {
    api.onItemAction(name, { Sound: play, Collapse: collapse });
  }

  return { SHELL_COLLECTION, REWARD_SHELLS, playSandShell };
};
