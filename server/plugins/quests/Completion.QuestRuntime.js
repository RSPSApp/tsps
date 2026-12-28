/**
 * What the end of a quest does to the player on the scroll's tick, before the scroll opens: disease and bleeding end and
 * run energy fills up. The 77 rsprox.com recordings of a quest's scroll on revision 243 show it, a Recipe for Disaster
 * rescue's and Hazeel Cult's "kind of completed" one among them (docs/quest-completion.md). The song needs nothing here:
 * it comes back as the completion jingle ends (`PacketSender.sendJingle`), and only a new area's waits for the scroll.
 */
/** Call it right before the completion jingle. */
function restoreAtCompletion(api, player) {
  api.emitCustomEvent?.("disease:cure", { player });
  api.emitCustomEvent?.("combat:clear-bleed", { target: player });
  player.setRunEnergy?.(100);
  player.getPacketSender().sendRunEnergy?.();
  player.getSession?.()?.holdAreaMusicForWindow?.();
}

module.exports = { restoreAtCompletion };
