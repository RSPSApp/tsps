"use strict";

/**
 * Rose's diary in the Library Historical Archive, A Kingdom Divided 30 to 34, as rsprox.com
 * 9405d6837b8244138374f753124a1f84 has it (ticks 4877-4888): Istoria's pocket is picked for the display case's key, and
 * the case opens to the diary. Archeio's and Istoria's teleports in and out are Tale of the Righteous', at any stage.
 *
 * The cache (akd, varbit 12296) shows Istoria's Pickpocket at 30-32 and the case's Search at 30-34. So a lost key can be
 * stolen again until the case is open, and a lost diary taken again until Martin has it (Wiki: Bluish key, Display Case).
 */
const { afterArrival, ignoreInputNow, ignoreInputWhenDue } = require("../../objects/ArriveDelay");

const DISPLAY_CASE = 42443; // akd_rose_book_display, at 1559,10219
const STAGE = { ARCHIVE: 30, KEY: 32, DIARY: 34 };
const PICKPOCKET_ANIMATION = 881; // human_pickpocket
const SOUND = { PICK: 2581, UNLOCK: 2419 };
const PICKPOCKET_TICKS = 1;

module.exports = function createArchive(api, { stageOf, setStage, held, owned, give, take, keyId, diaryId, later }) {
  const { Animation, ChatType, DialogueChainBuilder, ItemStatementDialogue, World } = api.core;
  const spam = (player, text) => player.getPacketSender().sendTypedMessage(ChatType.SPAM, text);
  const sound = (player, id) => player.getPacketSender().sendSoundEffect(id, 1, 0);
  const diaryBox = (player, ...texts) => player.getDialogueManager().startDialogues(
    texts.reduce((chain, text, index) => chain.add(new ItemStatementDialogue(index, diaryId, text)), new DialogueChainBuilder()));
  const canSteal = (player) => stageOf(player) >= STAGE.ARCHIVE && stageOf(player) < STAGE.DIARY;
  /** The world cycle each player's last attempt ends on. */
  const endsOn = new WeakMap();

  /** The attempt's line as the player gets to her, and the key a tick later. */
  function pickpocket(event) {
    const { player } = event;
    if (!canSteal(player)) return false;
    event.handled = true;
    if (endsOn.get(player) >= World.getProcessCycle()) return true;
    // Ours: no recording has a second key asked for, or a full inventory.
    if (owned(player, keyId) > 0) {
      player.sendMessage("Istoria has nothing else for you.");
      return true;
    }
    if (player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory space.");
      return true;
    }
    const start = player.getLocation().clone();
    endsOn.set(player, World.getProcessCycle() + PICKPOCKET_TICKS);
    spam(player, "You attempt to pick Istoria's pocket.");
    later(player, PICKPOCKET_TICKS, () => {
      ignoreInputNow(api.core, player);
      if (player.isDyingReturn() || player.getHitpoints() <= 0 || !player.getLocation().equals(start) || !canSteal(player)) return;
      if (!give(player, keyId, 1)) return;
      spam(player, "You pick Istoria's pocket.");
      if (stageOf(player) < STAGE.KEY) setStage(player, STAGE.KEY);
      player.performAnimation(new Animation(PICKPOCKET_ANIMATION));
      sound(player, SOUND.PICK);
    });
    return true;
  }

  function openCase(player) {
    const stage = stageOf(player);
    // Ours: the lines for a case with no diary left for the player, and for one without the key.
    if (stage < STAGE.ARCHIVE || stage > STAGE.DIARY || (stage === STAGE.DIARY && owned(player, diaryId) > 0)) {
      player.sendMessage("The display case is already empty.");
      return;
    }
    if (stage < STAGE.DIARY && !held(player, keyId)) {
      player.sendMessage("The display case is locked. Istoria must have the key.");
      return;
    }
    take(player, keyId);
    if (!give(player, diaryId, 1)) return;
    if (stage < STAGE.DIARY) setStage(player, STAGE.DIARY);
    sound(player, SOUND.UNLOCK);
    diaryBox(player, "You unlock the display case and find a diary."); // ours: the same words for a lost one
  }

  /** The case's Search, and the key used on it. */
  function handleObject({ player, objectId }) {
    if (objectId !== DISPLAY_CASE) return false;
    afterArrival(api.core, player, () => openCase(player));
    return true;
  }

  /** The words are the Wiki's (Rose's diary). Ours: item boxes, as the quest's receipt has (recorded), and two of them, to fit. */
  function inspectDiary(player) {
    diaryBox(player, "You have a quick look through the diary. It contains years of private thoughts from Kourend's last princess.",
      "However, nothing obvious jumps out at you. Maybe Martin will be able to work something out.");
  }

  ignoreInputWhenDue(api);

  return { pickpocket, handleObject, inspectDiary };
};
