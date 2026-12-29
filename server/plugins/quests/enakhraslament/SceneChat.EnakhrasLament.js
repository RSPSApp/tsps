/**
 * The chat a scene of Enakhra's Lament has up: its own lines, and no other. Whatever else opens (a talk, a box, a menu, an
 * item box) ends the scene on its next tick and is left as it is. Ours: no public recording opens one. A menu does not
 * outlast the move back out of a scene's copy: a move closes it, as anywhere else.
 */

/** Whether any chatbox is up, of whatever kind. */
const chatUp = (player) => player.getPacketSender().getChatboxGroupId() !== -1 || player.getDialogueManager().isActive();

function createSceneChat(player) {
  const sender = player.getPacketSender(), manager = player.getDialogueManager();
  const owner = {};
  const up = () => manager.getOwner() === owner && sender.getChatboxOwner() === owner;
  return {
    /** Starts a chain on one of the scene's lines. */
    start: (chain) => manager.startDialogues(chain, owner),
    /** Has the chat it mounts counted as the scene's: for a line that an action of the chain shows. */
    present: (show) => sender.withChatboxOwner(owner, show),
    up,
    /** Something else is up. */
    replaced: () => chatUp(player) && !up(),
    /**
     * Closes its own line, and nothing else. A lone box or a menu takes the chatbox and leaves the scene's chain running
     * behind it, which would answer that box's continue: the chain ends too.
     */
    close() {
      sender.closeChatboxFor(owner);
      if (manager.getOwner() === owner) manager.reset();
    },
  };
}

module.exports = { createSceneChat, chatUp };
