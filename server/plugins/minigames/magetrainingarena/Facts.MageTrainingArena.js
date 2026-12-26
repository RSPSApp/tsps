"use strict";

/**
 * What a player knows of the Mage Training Arena, for sdk.data.server.bossFight("Mage Training Arena"): its four rooms, what stands in them,
 * the spells they are played with and where their overlays show the points. The numbers are the content's own (data/mage-training-arena.json).
 */

const data = require("../data/mage-training-arena.json");
const { enchantSpells } = require("../../skills/Spells.EnchantJewellery");

/** Emir's Arena, the nearest bank. */
const BANK = [3382, 3269, 0];

function bossFight(core) {
  const cache = core.CacheDefinitions;
  const { names } = data;
  const loc = (key) => cache.getLocId(names.locs[key]);
  const item = (key) => cache.getObjId(names.items[key]);
  const npc = (key) => cache.getNpcId(names.npcs[key]);
  const box = ([minX, maxX, minY, maxY, z]) => ({ minX, maxX, minY, maxY, ...(z === undefined ? {} : { z }) });
  const room = (key, name, points, more) => ({ key, name, level: data[key].level, box: box(data[key].bounds), points: names.components[points], ...more });
  const { alchemists, enchant, graveyard, telekinetic } = data;
  return {
    npc: "Mage Training Arena",
    bank: BANK,
    hall: { box: box(data.lobby.bounds), at: data.lobby.arrive },
    out: { id: loc("exit"), option: "Enter" },
    runes: ["law", "air", "cosmic", "nature", "water", "earth", "fire"].map((rune) => `${rune[0].toUpperCase()}${rune.slice(1)} rune`),
    chambers: [
      room("telekinetic", "Telekinetic Theatre", "lobbyTelekinetic", {
        portal: loc("telekineticPortal"), spell: "Telekinetic Grab",
        guardian: ["mazeGuardian", "mazeGuardianMoving", "mazeGuardianComplete"].map(npc), next: "New-maze", inARow: telekinetic.bonusEvery,
        mazes: telekinetic.mazes.map(({ walls, goal, arrive: [x, y, z] }) => ({ walls: { ...box(walls), z: goal[2] }, goal, arrive: { x, y, z } })),
      }),
      room("alchemists", "Alchemists' Playground", "lobbyAlchemist", {
        portal: loc("alchemistsPortal"), spells: [{ name: "High Level Alchemy", level: 55 }, { name: "Low Level Alchemy", level: 21 }], castTicks: alchemists.alchemyTicks,
        // The cupboards and what they hold go round in the same order; only where it starts changes.
        cupboards: alchemists.cupboards.map(loc), take: "Take-5", takes: alchemists.takeMany, order: alchemists.items.map((key) => (key ? item(key) : null)),
        costs: alchemists.items.filter(Boolean).map((key, i) => ({ item: item(key), cost: names.components[`cost${i + 1}`], free: names.components[`free${i + 1}`] })),
        coins: item("arenaCoins"), collector: { id: loc("coinCollector"), option: "Deposit" }, coinsPerPoint: alchemists.coinsPerPoint,
      }),
      room("enchanting", "Enchanting Chamber", "lobbyEnchantment", {
        portal: loc("enchantPortal"), spells: enchantSpells().map(({ data: { name, level } }) => ({ name, level })).sort((a, b) => b.level - a.level),
        shapes: ["Cube", "Cylinder", "Icosahedron", "Pentamid"].map((shape) => ({
          item: item(shape.toLowerCase()), pile: loc(`${shape.toLowerCase()}Pile`), bonus: names.components[`bonus${shape}`],
        })),
        dragonstone: item("dragonstone"), orb: item("orb"), pile: "Take-from", hole: { id: loc("hole"), option: "Deposit" }, orbsPerReward: enchant.orbsPerReward,
      }),
      room("graveyard", "Creature Graveyard", "lobbyGraveyard", {
        portal: loc("graveyardPortal"), spell: "Bones to Bananas",
        // Each kind of bone turns into one banana more than the kind before it.
        bones: ["bones1", "bones2", "bones3", "bones4"].map(item), fruit: item("banana"), pile: "Grab", piles: ["bonePile1", "bonePile2", "bonePile3", "bonePile4"].map(loc),
        chute: { id: loc("foodChute"), option: "Deposit" }, fruitPerPoint: graveyard.fruitPerPoint,
      }),
    ],
  };
}

module.exports = { bossFight };
