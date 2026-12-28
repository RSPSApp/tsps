/**
 * Monkey Madness II: the tortured gorillas of Glough's laboratory go back into their cage instead of dying.
 *
 * Wiki (Monkey Madness II): "When they reach low health, the gorillas will go back into the cage", and Glough has the player
 * "get them back under control". Ours, as no recording has the laboratory: the blow that would kill one sends it off, it
 * walks to the open cage of the lower room, by its two broken cages (12261 and 12262), and is gone as it gets there.
 */
"use strict";

const CAGE = [2210, 5473];
const LONGEST_WALK = 20; // ticks, for one that is kept from the cage

/** `gorillaId`; `counts(player)`: whether they still have to be beaten; `beaten(player)`: one more is. */
module.exports = function attach(api, { gorillaId, counts, beaten }) {
  const { CountdownTask, NPC, PathFinder } = api.core;
  const caged = new WeakSet();

  function walkIn(npc, ticks = LONGEST_WALK) {
    if (npc.isRegistered?.() === false) return;
    const at = npc.getLocation();
    if (ticks <= 0 || (at.getX() === CAGE[0] && at.getY() === CAGE[1])) {
      api.removeNpc(npc);
      return;
    }
    if (npc.getMovementQueue().size() === 0) PathFinder.calculateWalkRoute(npc, ...CAGE);
    api.getTaskManager().submit(new CountdownTask(npc, 1, () => walkIn(npc, ticks - 1)));
  }

  api.onNpcBeforeDeath((event) => {
    const { npc } = event;
    if (event.preventDeath || npc?.getId?.() !== gorillaId) return;
    if (caged.has(npc)) {
      event.preventDeath = true;
      npc.setHitpoints(1);
      return;
    }
    const player = npc.getOwner?.();
    if (!player || !counts(player)) return;
    event.preventDeath = true;
    caged.add(npc);
    npc.setHitpoints(1);
    npc.setUntargetable(true);
    npc.getCombat().reset();
    if (player.getCombat().getTarget() === npc) player.getCombat().reset();
    npc.setScriptedMovement(true);
    npc.setFlag(NPC.WALK_THROUGH_ENTITIES_FLAG); // the room is narrow, and the others stand in it
    walkIn(npc);
    beaten(player);
  });

  return { isCaged: (npc) => caged.has(npc) };
};
