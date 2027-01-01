"use strict";

/**
 * Two Continues in one tick. Both are queued on the first line's box, and the second is answered when the next line is already
 * up. On live it passes that line too, if it is the same kind of box: two clicks pass two of an NPC's lines in a row, and a
 * menu, an item box or the other speaker's line after the first stays up (rsprox.com cb49e38e67da4cf9895ab29063b09a3d, normal
 * world: t716 and t1350-1354 pass two lines, t1857 and t2058 leave a menu, t2061 an item box).
 *
 * For a talk that checks the box a Continue was clicked on. Whether the talk still goes on stays its own check.
 */
const CHATBOX = (162 << 16) | 568;
const MENU = 219;
/** Box (its mount) -> { talks, line }, noted as a click finds it up. Several talks' guards see every click, each with a talk of its own. */
const boxes = new WeakMap();

/** A "player:input" event has the packet. An interface action has none, and a button's has an `opId`. */
const isContinue = ({ packet, opId }) => packet ? packet.type === "dialogue_continue" : opId === undefined;

/**
 * Whether a Continue (a "player:input" or interface action event) counts on the box now up, a later line of the same talk in the
 * same kind of box. Not on a menu, another talk's box, or the same line drawn again (Play). Ask it for every Continue, the first
 * too: that is how the first line's box is known when the second one comes.
 *
 * `talk`: an object that lives as long as the talk whose box is up. Without one it is the box's owner, and a box nobody owns
 * takes no second Continue.
 */
function onNextLine(event, talk = event.player.getPacketSender().getChatboxOwner?.()) {
  const { player, clickedMount } = event;
  const up = player.getPacketSender().getSubInterfaceAt?.(CHATBOX);
  if (!up || !talk || up.groupId === MENU) return false;
  if (!boxes.has(up)) boxes.set(up, { talks: new WeakSet(), line: player.getDialogueManager().getCurrent?.() });
  const from = clickedMount && boxes.get(clickedMount), to = boxes.get(up);
  to.talks.add(talk);
  return !!from && isContinue(event) && up !== clickedMount && up.groupId === clickedMount.groupId
    && from.talks.has(talk) && from.line !== to.line;
}

module.exports = { onNextLine };
