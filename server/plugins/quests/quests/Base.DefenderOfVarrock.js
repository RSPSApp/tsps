"use strict";

/** The main-world base's combat population is hidden during Elias's first investigation. */
module.exports = function attachBase(api, { stageOf, inCutscene, minimumStage }) {
  const { Area, Boundary, World } = api.core;
  const zombies = new Set(Array.from({ length: 10 }, (_, i) => api.core.CacheDefinitions.getNpcId(
    `dov_armoured_zombie_${i < 5 ? "melee" : "ranged"}_${i % 5 + 1}`)));
  const visible = (player) => stageOf(player) >= minimumStage || inCutscene(player);
  function configure(npc) {
    if (!npc?.isNpc?.() || !zombies.has(npc.getId())) return;
    const at = npc.getLocation();
    if (at.getX() < 3490 || at.getX() > 3620 || at.getY() < 4530 || at.getY() > 4630 || at.getZ() !== 0) return;
    npc.setVisibilityPredicate(visible);
  }
  function configureSpawns() { for (const npc of World.getNpcs()) configure(npc); }
  class Base extends Area {
    constructor() { super([new Boundary(3490, 3620, 4530, 4630, 0)]); }
    getName() { return "Zemouregal's Base"; }
    isMulti() { return true; }
    postEnter(actor) { configure(actor); }
    npcAggression(player, npc) { return zombies.has(npc.getId()) && !visible(player) ? false : null; }
    canAttack(attacker, target) {
      const player = attacker.isPlayer() ? attacker : target.isPlayer() ? target : null;
      const npc = attacker.isNpc() ? attacker : target.isNpc() ? target : null;
      return player && npc && zombies.has(npc.getId()) && !visible(player) ? false : null;
    }
  }
  api.registerArea(new Base());
  api.onServerStartup(configureSpawns);
};
