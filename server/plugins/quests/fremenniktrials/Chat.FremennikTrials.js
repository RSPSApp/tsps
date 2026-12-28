/**
 * The chat of a scene of The Fremennik Trials: its own talk and no other. Another talk, a message box (229), a menu (219)
 * or an item box (193) that opens during the scene, or takes the place of its talk, ends the scene and is left alone.
 * Ours: no public recording shows one opening during a scene.
 */

/** Whether anything is in the chatbox: a talk, or a box or menu without one. */
const inChat = (player) => player.getDialogueManager().isActive() || player.getPacketSender().getChatboxGroupId() >= 0;

/** Called as a scene starts. It has no chat until it speaks, so one that is open already is not its own. */
function sceneChat(player) {
  const manager = player.getDialogueManager(), sender = player.getPacketSender();
  let owner = null;
  return {
    /** `start(owner)` opens the scene's talk in that owner's name, or leaves it one of its own (playTalk's). */
    speak(start) {
      owner = {};
      start(owner);
      owner = manager.getOwner() ?? owner;
    },
    /** Whether the chatbox is no longer the scene's: another chat is in it, or its talk is gone. */
    lost() {
      return owner ? manager.getOwner() !== owner || sender.getChatboxOwner() !== owner : inChat(player);
    },
    /** Closes the scene's talk, and nothing that has taken its place. */
    close() {
      if (!owner) return;
      sender.closeChatboxFor(owner);
      // A box sent on its own leaves the talk under it, which its continue would go on with.
      if (manager.getOwner() === owner) manager.reset();
    },
  };
}

module.exports = { inChat, sceneChat };
