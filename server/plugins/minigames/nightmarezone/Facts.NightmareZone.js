"use strict";

/** What a player knows of the Nightmare Zone (who makes the dreams, what they cost, what is about in one), for sdk.data.server.bossFight("Nightmare Zone"). */

const data = require("../data/nightmare-zone.json");

const plain = (name) => name.replace(/<[^>]*>/g, "");

const middle = ([minX, minY, maxX, maxY]) => [Math.floor((minX + maxX) / 2), Math.floor((minY + maxY) / 2), 0];

const bossFight = {
  npc: "Nightmare Zone",
  // Inside the ropes by Dominic: the coffer and the vial.
  lobby: { stand: middle(data.lobby.enclosure), host: "Dominic Onion", order: "Dream" },
  bank: [2612, 3092, 0],
  coffer: { object: "Dominic's coffer", option: "Use", deposit: "Deposit money.", unit: data.coffer.unit, varbit: "nzone_cash" },
  vial: { object: "Potion", option: "Drink", begin: "Proceed." },
  prepared: "nzone_purchaseddream",
  prices: data.prices,
  // `middle` on the dream's map: of where the bosses appear.
  dream: { middle: middle(data.arena.spawnBox), screen: "nzone_game", points: "nzone_currentpoints" },
  pointsVarp: data.pointsVarp,
  powerUps: Object.fromEntries(Object.keys(data.powerUps.kinds).map((kind, n) => [kind, plain(data.powerUps.names[n])])),
  absorption: { varbit: "nzone_absorb_potion_effects", most: data.potions.absorption.cap },
};

module.exports = { bossFight };
