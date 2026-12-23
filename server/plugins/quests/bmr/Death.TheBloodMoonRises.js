/**
 * The Blood Moon Rises: a death its fights call off, to wake the player at a checkpoint with everything they
 * carried, still counts against a Hardcore (Wiki, The Blood Moon Rises 15436903: Hardcore Ironmen lose their
 * status "if they die at any point during the quest"). No death task runs, so the fight sends "player:died" itself.
 * Call it with the player healed and still where they died, before the hits are cleared: a Hardcore World names both.
 */
module.exports = function calledOffDeath(api, player) {
  api.emitCustomEvent("player:died", {
    player,
    killer: player.getCombat?.()?.getKiller?.(true) ?? null,
    itemsLost: false,
    dangerous: true,
    groupDangerous: true,
    area: player.getArea?.() ?? null,
  });
};
