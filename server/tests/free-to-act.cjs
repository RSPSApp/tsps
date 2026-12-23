/**
 * What the last click of a trip's talk or menu (plugins/world/LastClick.js) asks of a stand-in player: free to act,
 * where the stand-in doesn't say otherwise itself.
 */
module.exports = function freeToAct(player) {
  const free = { busy: () => false, isTeleportingReturn: () => false, getHitpoints: () => 99 };
  for (const [name, answer] of Object.entries(free)) if (!(name in player)) player[name] = answer;
  const queueOf = player.getMovementQueue;
  player.getMovementQueue = () => Object.assign(queueOf?.call(player) ?? {}, { getMobilityIgnoringFreeze: () => ({ canMove: () => true }) });
  return player;
};
