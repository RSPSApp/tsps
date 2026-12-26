// Run after `yarn build`: node --test tests/fremennik-trials-stale-chain.test.cjs
//
// Sigmund's trading chain: every request, trade and reminder of all thirteen links, left at every line by every exit (a real
// death, teleports, a move, a walk, Escape, the orbs and tabs, a logout), then the line continued. Nothing may be traded or heard.
require("./helpers/clean-hook-log.cjs");
const { before, after } = require("node:test");
const { h, REGIONS } = require("./helpers/fremennik-trials-interrupts.cjs");
const { sweep } = require("./helpers/fremennik-trials-stale-talks.cjs");

let N, I;
before(async () => {
  await h.setup(REGIONS, { definitions: true });
  N = h.core.NpcIdentifiers;
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

/** Outwards from Sigmund: who, what they want and what they give for it. */
const LINKS = [
  ["SAILOR_2", "FREMENNIK_BALLAD", "EXOTIC_FLOWER"], ["OLAF_THE_BARD", "STURDY_BOOTS", "FREMENNIK_BALLAD"], ["YRSA_2", "FISCAL_STATEMENT", "STURDY_BOOTS"],
  ["BRUNDT_THE_CHIEFTAIN", "TRACKING_MAP", "FISCAL_STATEMENT"], ["SIGLI_THE_HUNTSMAN", "CUSTOM_BOW_STRING", "TRACKING_MAP"],
  ["SKULGRIMEN", "UNUSUAL_FISH", "CUSTOM_BOW_STRING"], ["FISHERMAN", "SEA_FISHING_MAP", "UNUSUAL_FISH"], ["SWENSEN_THE_NAVIGATOR", "WEATHER_FORECAST", "SEA_FISHING_MAP"],
  ["PEER_THE_SEER", "WARRIORS_CONTRACT", "WEATHER_FORECAST"], ["THORVALD_THE_WARRIOR", "CHAMPIONS_TOKEN", "WARRIORS_CONTRACT"],
  ["MANNI_THE_REVELLER", "LEGENDARY_COCKTAIL", "CHAMPIONS_TOKEN"], ["THORA_THE_BARKEEP", "PROMISSORY_NOTE", "LEGENDARY_COCKTAIL"],
];
const ALL_HEARD = 14, MERCHANT = { MERCHANT: 1 };
const talks = {};
LINKS.forEach(([who, wants, gives], index) => {
  const name = who.split("_")[0].toLowerCase();
  talks[`${name}'s request`] = () => ({ npc: N[who], trials: MERCHANT, chain: 1 + index, says: "Ask about the Merchant's trial" });
  talks[`${name}'s trade`] = () => ({ npc: N[who], trials: MERCHANT, chain: ALL_HEARD, items: [I[wants]], says: "Ask about the Merchant's trial" });
  talks[`${name} after the trade`] = () => ({ npc: N[who], trials: MERCHANT, chain: ALL_HEARD, items: [I[gives]] });
});
const askeladden = (more) => () => ({ npc: N.ASKELADDEN, trials: MERCHANT, ...more() });
sweep({
  "Sigmund's offer": () => ({ npc: N.SIGMUND_THE_MERCHANT, lines: 10 }),
  "Sigmund mid-trial": () => ({ npc: N.SIGMUND_THE_MERCHANT, trials: MERCHANT, chain: 3 }),
  "Sigmund given the flower": () => ({ npc: N.SIGMUND_THE_MERCHANT, trials: MERCHANT, chain: ALL_HEARD, items: [I.EXOTIC_FLOWER], says: "Here's that flower" }),
  "Sigmund after his trial": () => ({ npc: N.SIGMUND_THE_MERCHANT, trials: { MERCHANT: 2 } }),
  ...talks,
  "Askeladden's sale": askeladden(() => ({ chain: 13, items: [[I.COINS, 6000]], says: "Yes" })),
  "Askeladden's sale again": askeladden(() => ({ chain: ALL_HEARD, items: [[I.COINS, 6000]], says: "Yes" })),
  "Askeladden's sale to the poor": askeladden(() => ({ chain: 13 })),
  "Askeladden after the sale": askeladden(() => ({ chain: ALL_HEARD, items: [I.PROMISSORY_NOTE] })),
});
