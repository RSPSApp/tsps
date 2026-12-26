/** Ours, as for the Combat Achievement rewards. */
const TALK_DISTANCE = 5;

/**
 * Whether a talk can still hand the player something. The chatbox stays open through the tick a player dies in, a move that
 * is no teleport, and the NPC's leaving. Someone spoken to by NPC Contact is no NPC here, and only the player counts.
 */
function stillTalking(player, npc = null) {
  if (!player.isRegistered() || player.getHitpoints() <= 0) return false;
  return npc === null || (npc.isRegistered() && npc.getHitpoints() > 0 && npc.getPrivateArea() === player.getPrivateArea()
    && player.getLocation().isWithinDistance(npc.getLocation(), TALK_DISTANCE));
}

module.exports = { stillTalking };
