// Run after `yarn build`: node --test tests/fremennik-trials-stale-council.test.cjs
//
// The council's own talks (the start, the offers, the votes, the hand-outs), Lalli, Askeladden, the workman and the poison salesman:
// left at every line by every exit (a real death, teleports, a move, a walk, Escape, the orbs and tabs, a logout), then the line
// continued. Nothing may start, pass, be handed out, sold or banked.
require("./helpers/clean-hook-log.cjs");
const { before, after } = require("node:test");
const { h, REGIONS, bits, KEY, TRIAL } = require("./helpers/fremennik-trials-interrupts.cjs");
const { sweep } = require("./helpers/fremennik-trials-stale-talks.cjs");

let N, I;
before(async () => {
  await h.setup(REGIONS, { definitions: true });
  N = h.core.NpcIdentifiers;
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const SOUP = 0b111100, PLAN = 1, ROCK_GIVEN = 2, EXPLAINED = 4, FIRECRACKER = 1, LOW_ALCOHOL = 2, DRAUGEN = 1 << 6, MAZE = 1 << 7;
const OLAF = "the-council-members-olaf-the-bard";
const ALL = Object.fromEntries(Object.keys(TRIAL).map((name) => [name, 2]));
/** Brundt's talk with all seven votes is a click on him: the menu's own way there. */
const talkToBrundt = async (f) => {
  f.player.setAttribute(`${KEY}trials`, bits(ALL));
  await h.talk(f, h.spawn(f, N.BRUNDT_THE_CHIEFTAIN, [2660, 3669, 0]));
};

sweep({
  "Brundt before the quest": () => ({ npc: N.BRUNDT_THE_CHIEFTAIN, stage: 0, lines: 20, says: "Yes." }),
  "Brundt's vote count": () => ({ npc: N.BRUNDT_THE_CHIEFTAIN, trials: { BARD: 2, HUNTER: 2 } }),
  "Brundt with seven votes": () => ({ stage: 7, start: talkToBrundt }),
  "Manni's offer": () => ({ npc: N.MANNI_THE_REVELLER, says: "Yes" }),
  "Manni without a keg": () => ({ npc: N.MANNI_THE_REVELLER, trials: { REVELLER: 1 } }),
  "Manni's contest, lost": () => ({ npc: N.MANNI_THE_REVELLER, trials: { REVELLER: 1 }, items: [I.KEG_OF_BEER], says: "Come back", lines: 8 }),
  "Manni's contest, won": () => ({ npc: N.MANNI_THE_REVELLER, trials: { REVELLER: 1 }, flags: LOW_ALCOHOL, items: [I.KEG_OF_BEER], says: "I jusht can't", lines: 7 }),
  "Manni catching the switch": () => ({ trials: { REVELLER: 1 }, items: [I.KEG_OF_BEER, I.LOW_ALCOHOL_KEG], start: (f) => useOnItem(f, I.LOW_ALCOHOL_KEG, I.KEG_OF_BEER), lines: 1 }),
  "Manni after his trial": () => ({ npc: N.MANNI_THE_REVELLER, trials: { REVELLER: 2 } }),
  "the council workman": () => ({ npc: N.COUNCIL_WORKMAN, trials: { REVELLER: 1 }, items: [I.BEER], says: "Yes" }),
  "the council workman given a beer": () => ({ trials: { REVELLER: 1 }, items: [I.BEER], start: giveBeer }),
  "the poison salesman": () => ({ npc: N.POISON_SALESMAN, trials: { REVELLER: 1 }, items: [[I.COINS, 600]], says: "Yes", lines: 10 }),
  "the poison salesman again": () => ({ npc: N.POISON_SALESMAN, trials: { REVELLER: 1 }, flags: 1 << 8, items: [[I.COINS, 600]], says: "Yes" }),
  "Olaf's offer": () => ({ npc: N.OLAF_THE_BARD, says: "Yes" }),
  "Olaf's walkthrough": () => ({ npc: N.OLAF_THE_BARD, trials: { BARD: 1 }, lines: 20 }),
  "Olaf's reminder": () => ({ npc: N.OLAF_THE_BARD, trials: { BARD: 1 }, bard: EXPLAINED }),
  "Olaf after his trial": () => ({ npc: N.OLAF_THE_BARD, trials: { BARD: 2 } }),
  "Lalli": () => ({ npc: N.LALLI, trials: { BARD: 1 }, lines: 8 }),
  "Lalli and the pet rock": () => ({ npc: N.LALLI, trials: { BARD: 1 }, items: [I.PET_ROCK], says: "cunning plan" }),
  "Lalli asking for food": () => ({ npc: N.LALLI, trials: { BARD: 1 }, bard: PLAN }),
  "Lalli's fleece": () => ({ npc: N.LALLI, trials: { BARD: 1 }, flags: SOUP, says: "Here you go. Hah!" }),
  "Askeladden's pet rock": () => ({ npc: N.ASKELADDEN, trials: { BARD: 1 }, says: "Sure thing buddy" }),
  "Askeladden's second pet rock": () => ({ npc: N.ASKELADDEN, trials: { BARD: 1 }, bard: ROCK_GIVEN, says: "Sure thing buddy" }),
  "Sigli's offer": () => ({ npc: N.SIGLI_THE_HUNTSMAN, says: "Yes", lines: 10 }),
  "Sigli and a lost talisman": () => ({ npc: N.SIGLI_THE_HUNTSMAN, trials: { HUNTER: 1 }, says: "I lost the talisman" }),
  "Sigli mid-hunt": () => ({ npc: N.SIGLI_THE_HUNTSMAN, trials: { HUNTER: 1 }, items: [I.HUNTERS_TALISMAN_2] }),
  "Sigli after the hunt": () => ({ npc: N.SIGLI_THE_HUNTSMAN, trials: { HUNTER: 1 }, flags: DRAUGEN, items: [I.HUNTERS_TALISMAN], says: "Thanks!" }),
  "Sigli after his trial": () => ({ npc: N.SIGLI_THE_HUNTSMAN, trials: { HUNTER: 2 } }),
  "Swensen's offer": () => ({ npc: N.SWENSEN_THE_NAVIGATOR, says: "Yes" }),
  "Swensen mid-maze": () => ({ npc: N.SWENSEN_THE_NAVIGATOR, trials: { NAVIGATOR: 1 } }),
  "Swensen's vote, not heard out at the maze": () => ({ trials: { NAVIGATOR: 1 }, flags: MAZE, says: "Thanks!", start: (f) => h.talk(f, h.spawn(f, N.SWENSEN_THE_NAVIGATOR, [2660, 3669, 0])) }),
  "Swensen after his trial": () => ({ npc: N.SWENSEN_THE_NAVIGATOR, trials: { NAVIGATOR: 2 } }),
  "Peer's offer and his bank spell": () => ({ npc: N.PEER_THE_SEER, trials: { MERCHANT: 2 }, items: [I.BREAD], lines: 10, says: "Yes" }),
  "Peer's menu": () => ({ npc: N.PEER_THE_SEER, items: [I.BREAD], lines: 10, says: "Bank your equipment" }),
  "Peer's bank spell again": () => ({ npc: N.PEER_THE_SEER, trials: { SEER: 1, MERCHANT: 2 }, items: [I.BREAD], lines: 4, says: "Yes" }),
  "Peer after his trial": () => ({ npc: N.PEER_THE_SEER, trials: { SEER: 2, MERCHANT: 2 }, lines: 1 }),
  "Thorvald's offer": () => ({ npc: N.THORVALD_THE_WARRIOR, says: "Yes", lines: 10 }),
  "Thorvald mid-trial": () => ({ npc: N.THORVALD_THE_WARRIOR, trials: { WARRIOR: 1 }, lines: 8 }),
  "Thorvald after his trial": () => ({ npc: N.THORVALD_THE_WARRIOR, trials: { WARRIOR: 2 } }),
});

async function useOnItem(f, used, target) {
  await require("./helpers/fremennik-trials-interrupts.cjs").useOnItem(f, used, target);
}
async function giveBeer(f) {
  const workman = h.spawn(f, N.COUNCIL_WORKMAN, [2660, 3669, 0]);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: workman.getIndex(), itemId: I.BEER, slot: f.player.getInventory().getSlotForItemId(I.BEER), widgetId: h.core.Inventory.INTERFACE_ID << 16 }]);
}
