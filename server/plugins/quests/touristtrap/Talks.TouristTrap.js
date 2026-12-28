"use strict";

const { stillThere, placeOf } = require("../../world/LastClick");
const { PAGE } = require("./Stages.TouristTrap");

/**
 * What the quest does in its talks: every line, choice and step of the transcript's page it answers goes through here.
 *
 * Ours, as no recording shows it: a talk belongs to where it was begun. Once its player was moved away or died, it is
 * over: the chat closes and nothing more of it happens, whatever its open line or box was to give, take or set off.
 */
/** Talks that ended so, by the engine's own record of each playing: coming back does not wake one up. */
const over = new WeakSet();

const END = {
  line: (event) => { event.skip = true; },
  choice: (event) => { event.end = true; },
  action: (event) => { event.handled = true; event.end = true; },
};

function leftBehind(event) {
  const { player, playing } = event;
  if (over.has(playing)) return true;
  if (player.getHitpoints() > 0 && stillThere(player, placeOf(event))) return false;
  over.add(playing);
  return true;
}

/** The callbacks that wait for a continue ask again when it comes. */
const asking = new WeakSet();
function askAgain(event, when) {
  const run = event[when];
  if (typeof run !== "function" || asking.has(run)) return;
  const asked = () => {
    if (leftBehind(event)) event.player.getPacketSender().sendInterfaceRemoval();
    else run();
  };
  asking.add(asked);
  event[when] = asked;
}

/** `kind`: "line", "choice" or "action", as in "npc-dialogue:line". Talks of other pages pass through unasked. */
function onTalk(api, kind, handler) {
  api.onCustomEvent(`npc-dialogue:${kind}`, (event) => {
    const ours = event.playing?.page === PAGE;
    if (ours && leftBehind(event)) {
      END[kind](event);
      return;
    }
    handler(event);
    if (!ours) return;
    askAgain(event, "before");
    askAgain(event, "after");
  });
}

module.exports = { onTalk };
