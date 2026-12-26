/**
 * What the end of a quest does to the player on the scroll's tick, before the scroll opens: disease and bleeding end,
 * run energy fills up, and the area's music stops ahead of the jingle. The 77 rsprox.com recordings of a quest's scroll
 * on revision 243 show it, a Recipe for Disaster rescue's and Hazeel Cult's "kind of completed" one among them
 * (docs/quest-completion.md). The music comes back as the player enters another music area or map square
 * (PlayerSession.silenceMusic).
 *
 * Ours: a player who picked one song to play (the Music tab's Single mode) keeps it. The recordings don't show the mode.
 */
function silenceArea(api, player) {
  const Music = api.core?.Music;
  if (Music && player.getAudioSettings?.()?.[Music.MODE_VARP] === Music.SINGLE_MODE) return;
  player.getSession?.()?.silenceMusic?.();
}

/** Call it right before the completion jingle. */
function restoreAtCompletion(api, player) {
  api.emitCustomEvent?.("disease:cure", { player });
  api.emitCustomEvent?.("combat:clear-bleed", { target: player });
  player.setRunEnergy?.(100);
  player.getPacketSender().sendRunEnergy?.();
  silenceArea(api, player);
}

module.exports = { restoreAtCompletion };
