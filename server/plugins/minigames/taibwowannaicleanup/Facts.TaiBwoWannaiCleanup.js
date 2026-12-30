"use strict";

/** What a player knows of Tai Bwo Wannai Cleanup (Murcaily's talk, the village, its favour screen), for sdk.data.server.bossFight("Tai Bwo Wannai Cleanup"). */

const data = require("../data/tai-bwo-wannai-cleanup.json");
/** The bank of Shilo Village, the nearest on foot. */
const BANK = [2852, 2952, 0];
const spawns = require("../../../data/definitions/npc-spawns.json");

function bossFight(core) {
  const { CacheDefinitions: cache } = core;
  const loc = (name) => cache.getLocId(name);
  const varbit = (name) => cache.getVarbitId(name);
  const item = (name) => cache.getItem(cache.getObjId(name)).name;
  const villagers = data.villagers.map(({ name, varbit: due, first }) => {
    const { x, y, z = 0 } = spawns.find((spawn) => spawn.name === name);
    return { name, due: varbit(due), first: first === true, home: [x, y, z] };
  });
  return {
    npc: "Tai Bwo Wannai Cleanup",
    village: [2790, 3066, 0],
    bank: BANK,
    teacher: { name: "Murcaily", option: "Talk-to", asks: "Is there anything interesting to do here?", ends: "Ok, thanks." },
    villagers,
    ready: data.villagerCooldown.ready,
    // The last look of a jungle is the stubble, the last of the fence the mended one: neither has the work's option.
    jungles: data.jungle.map(({ level, locs, spar }) => ({ level, ids: locs.slice(0, -1).map(loc), spar: item(spar) })),
    fence: data.fence.locs.slice(0, -1).map(loc),
    hack: "Hack",
    repair: "Repair",
    // The victims of Broodoo: blows hardly hurt them, what each cannot stand does.
    victims: data.events.broodoo.npcs.map((name) => {
      const { kind, potions = {} } = data.events.broodoo.feed[name];
      return { id: cache.getNpcId(name), food: kind === "food", potions: Object.keys(potions) };
    }),
    vars: { favour: varbit(data.varbits.favour), points: varbit(data.varbits.points), progress: varbit(data.varbits.progress) },
    stages: data.progress,
    sticks: item(data.sticks.item),
    machetes: data.machetes.map((machete) => item(machete.item)),
  };
}

module.exports = { bossFight };
