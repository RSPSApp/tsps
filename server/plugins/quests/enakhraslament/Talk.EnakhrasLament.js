/**
 * Every talk, box, menu and question of Enakhra's Lament ends when a teleport, a death or any other move takes the player
 * out of it: the line or menu still on screen then goes on to nothing. A walk closes the chat by itself.
 * Ours: no public recording continues such a line.
 */
const { died, onTheWay } = require("../../world/Landing");
const { isThere } = require("../../world/LastClick");

/** From the killing blow, or a teleport's cast, on: each moves and frees the player itself. */
const taken = (player) => died(player) || player.getHitpoints() <= 0 || player.isTeleportingReturn();

/** Called as something is asked: returns whether the player who answers has stayed for it. They may still walk to a halt. */
function stays(player) {
  const unmoved = onTheWay(player);
  return () => !taken(player) && unmoved();
}

/**
 * On or next to the tile the talk began on, or beside its NPC, who may wander off meanwhile. He need not be in the world any
 * more: a boneguard that has fallen or an Akthanakos who has left still has his last words read.
 */
function inReach({ player, npc, startedOn }) {
  const at = player.getLocation();
  return isThere(player, { npc }) || (at.getZ() === startedOn.getZ()
    && Math.max(Math.abs(at.getX() - startedOn.getX()), Math.abs(at.getY() - startedOn.getY())) <= 1);
}

/** `pages`: the transcripts guarded. */
function createTalkGuard(pages) {
  /** A talk (its `startedOn`, one object for all its events) -> {@link stays}, null once it has lost its player. */
  const talks = new WeakMap();
  const ours = ({ playing }) => pages.has(playing?.page);

  function lost(event) {
    const talk = event.startedOn;
    if (!talks.has(talk)) talks.set(talk, stays(event.player));
    const stayed = talks.get(talk);
    if (stayed === null) return true;
    if (stayed() && (!event.npc || inReach(event))) return false;
    talks.set(talk, null);
    return true;
  }

  /** Runs `then` on a continue, or ends a talk that has lost its player. */
  function goOn(event, then) {
    if (!lost(event)) return then?.();
    event.player.getDialogueManager().reset();
    event.player.getPacketSender().sendInterfaceRemoval();
  }

  function holdContinue(event) {
    const { after } = event;
    event.after = () => goOn(event, after);
  }

  /** Last of the quest's line handlers: whatever they set to follow the line's continue waits for the check. */
  function holdLine(event) {
    if (!ours(event)) return;
    if (lost(event)) event.skip = true; // after a box
    else holdContinue(event);
  }

  /** Last of its action handlers: the same for a box. */
  function holdBox(event) {
    if (ours(event) && event.kind === "message" && !event.end) holdContinue(event);
  }

  /** A menu after a box, or its "More..." page. */
  function holdMenu(event) {
    if (ours(event) && lost(event)) event.handled = true;
  }

  /** First of its choice and action handlers: true when the talk ends there. */
  function endsAt(event) {
    if (!ours(event) || !lost(event)) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  return { holdLine, holdBox, holdMenu, endsAt };
}

module.exports = { createTalkGuard, stays };
