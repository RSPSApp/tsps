/**
 * Every talk of the quest ends when its player has been moved away or is being moved, has died, is leaving by a teleport or
 * has logged out, and when anything else covers its chat: another line, box or menu, sent alone or not, a creation menu, a
 * prompt, or a window such as the bank. The line, box or menu then answered leads to nothing. The talk closes its own chat
 * and leaves the rest open.
 * Ours: no public recording shows a player leaving any of them.
 *
 * The quest starts its talks with an owner (`startTranscript`'s `scoped`, `npc-dialogue:start`), which their boxes and menus
 * carry. All that follows a Continue or an option runs at once, so those are the only places to look.
 */
const { taken } = require("../../world/Landing");

/** `guarded(event)`: whether the talk of a dialogue event is the quest's. */
module.exports = function createTalks(guarded) {
  /**
   * A talk (its `startedOn`, one object for all its events) -> { serial, ended, menu }: the player's teleports as it began,
   * whether it was ended here, and, while its menu is open, the count of windows opened with that menu.
   */
  const talks = new WeakMap();

  function talkOf({ player, startedOn }) {
    let talk = talks.get(startedOn);
    if (!talk) talks.set(startedOn, talk = { serial: player.getTeleportSerial(), ended: false, menu: null });
    return talk;
  }

  const gone = (player, talk) => player.isRegistered() === false || taken(player) || player.getForceMovement() != null
    || player.getTeleportSerial() !== talk.serial;

  /** Whether chatbox `group` is still on screen: a creation menu takes its place without the sender's chatbox changing. */
  const mounted = (sender, group) => sender.getOpenSubInterfaces().some((open) => open.groupId === group);

  /** Whether the chatbox is `owner`'s, with no window, creation menu or prompt open beside it or over it. */
  function showsOwn(player, owner) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    return owner !== undefined && chatbox >= 0 && sender.getChatboxOwner() === owner && !(player.getInterfaceId() > 0)
      && !sender.hasInputPrompt() && !sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && (type === 0 || type === 3));
  }

  /** Ends the talk and closes its own chat. A lone box of nobody's over it is what the player has continued: it closes, as it does with no talk behind it. */
  function end(player, talk) {
    talk.ended = true;
    const dialogues = player.getDialogueManager(), sender = player.getPacketSender();
    const owner = dialogues.getOwner(); // the talk's: its own chain is running this
    dialogues.reset();
    const chatbox = sender.getChatboxGroupId();
    if (!mounted(sender, chatbox)) return;
    if (owner !== undefined && sender.closeChatboxFor(owner)) return;
    if (sender.getChatboxOwner() === undefined && !sender.isChatboxHeld()) sender.closeInterface(chatbox);
  }

  /** What follows the Continue of a line or box of the talk, after a look at whose it was. */
  const checked = (event, then) => () => {
    const { player } = event, talk = talkOf(event);
    if (!gone(player, talk) && showsOwn(player, player.getDialogueManager().getOwner())) then?.();
    else end(player, talk);
  };

  /** Whether the option was picked in the talk's own menu, still the last thing opened. Another menu sent over it takes its picks, and is closed by them. */
  function picked({ player }, talk) {
    return !gone(player, talk) && (talk.menu === null || player.getPacketSender().getInterruptibleInterfaceOpens() === talk.menu);
  }

  function endsAtHook(event) {
    const talk = talks.get(event.startedOn); // a hook event doesn't name its page; the talk's lines have by now
    if (!talk) return false;
    talk.ended ||= !picked(event, talk);
    if (talk.ended) event.end = true;
    return talk.ended;
  }

  return {
    /** Last of the quest's line handlers: whatever they set to follow the Continue waits for the check. */
    holdLine(event) {
      if (!guarded(event)) return;
      talkOf(event);
      event.after = checked(event, event.after);
    },
    /** A menu about to open. A long one's "More..." comes here too, with no choice before it. */
    holdMenu(event) {
      if (!guarded(event)) return;
      const talk = talkOf(event);
      if (talk.ended || !picked(event, talk)) {
        talk.ended = true;
        event.handled = true;
      } else talk.menu = event.player.getPacketSender().getInterruptibleInterfaceOpens() + 1; // with the menu itself
    },
    /** First of the quest's hook handlers: true when the talk ends at the option that carries it. Its menu has closed by itself. */
    endsAtHook,
    /** The same for every option. */
    holdChoice(event) {
      if (guarded(event) && !endsAtHook(event)) talkOf(event).menu = null;
    },
    /** First of its action handlers: true for a step of a talk that has ended, which stops there. A box's Continue is checked like a line's. */
    endsAtStep(event) {
      if (!guarded(event)) return false;
      const talk = talkOf(event);
      if (talk.ended) {
        event.handled = true;
        event.end = true;
        event.player.getDialogueManager().reset();
      } else if (event.kind === "message") event.after = checked(event, event.after);
      return talk.ended;
    },
  };
};
