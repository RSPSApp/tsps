/**
 * The dead explorer just inside the Stronghold (loc `sos_skelly_bag`). The texts are the Wiki's
 * Transcript:Dead Explorer (revision 15402476), the order, animation and sound Bandit-HaxUnit's local
 * rsprox recording 1001332 (revision 240, ticks 767-773):
 * - not owning the Stronghold notes: on the search, human_pickpocket, sound 2581, the notes and the
 *   message box "You rummage around in the dead explorer's bag....."; then "You find a book of hand
 *   written notes.", and the next continue closes the chatbox;
 * - owning them: the game message "You don't find anything.";
 * - with a full inventory: the message box "I'd better make room in my inventory first!".
 * Owning counts the unnoted notes in the inventory, worn items and the bank (Bank.owns), as for
 * other "only if unowned" items. Walked up to, the search waits out the arrive delay (osrs-docs,
 * Delays), and a Search click during it is ignored. Ours: the refusals come at once, before the
 * delay, as the spade's full-inventory line does (rsprox 233/00468 tick 496); and a player who owns
 * the notes gets "You don't find anything." whatever their free space (they would get nothing
 * anyway, so asking them to make room would mislead).
 */
const { afterArrival, isDelayed } = require("../../objects/ArriveDelay");

const RUMMAGE = "You rummage around in the dead explorer's bag.....";
const FOUND = "You find a book of hand written notes.";
const NOTHING = "You don't find anything.";
const NO_ROOM = "I'd better make room in my inventory first!";

let core;

function bind(api) {
  core = api.core;
}

const notesId = () => core.CacheDefinitions.getObjId("sos_stronghold_book");

function boxes(player, texts) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = core;
  const chain = new DialogueChainBuilder();
  texts.forEach((text, index) => chain.add(new StatementDialogue(index, text)));
  chain.add(new EndDialogue(texts.length));
  player.getDialogueManager().startDialogues(chain);
}

function takeNotes(player) {
  if (core.Bank.owns(player, notesId()) || player.getInventory().getFreeSlots() < 1) return;
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_pickpocket")));
  core.Sounds.sendSound(player, core.Sound.PICK);
  player.getInventory().adds(notesId(), 1);
  boxes(player, [RUMMAGE, FOUND]);
}

function search(event) {
  if (event.object?.getId?.() !== core.CacheDefinitions.getLocId("sos_skelly_bag")) return false;
  const { player } = event;
  if (isDelayed(core, player)) return;
  if (core.Bank.owns(player, notesId())) return void player.sendMessage(NOTHING);
  if (player.getInventory().getFreeSlots() < 1) return void boxes(player, [NO_ROOM]);
  afterArrival(core, player, () => takeNotes(player));
}

module.exports = { bind, search };
