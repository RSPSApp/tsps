// Run after `yarn build`: node --test tests/fremennik-trials-removed-items.test.cjs
//
// A talk that takes something over several boxes looks for it again at the box that takes it. Each talk is played whole, then once for
// every line and menu with the item gone from the pack at that line: nothing is given, nothing else is taken, and the talk ends before
// the lines that thank the player for it.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, REGIONS, each, startTalk, actor, amount, carried, onGround, saved, trial } = require("./helpers/fremennik-trials-interrupts.cjs");

const WATERBIRTH = [2525, 3740, 0];
let I, N;
before(async () => {
  await h.setup([...REGIONS, WATERBIRTH], { definitions: true });
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(h.teardown);

const ALL_HEARD = 14, DRAUGEN = 1 << 6, CHAIN = ["Ask about the Merchant's trial"];
/** Outwards from Sigmund: who, what they want, what they give for it, and the line that hands it over. */
const LINKS = [
  ["SAILOR_2", "FREMENNIK_BALLAD", "EXOTIC_FLOWER", "Oh. It's by Olaf?"], ["OLAF_THE_BARD", "STURDY_BOOTS", "FREMENNIK_BALLAD", "Oh! Superb!"],
  ["YRSA_2", "FISCAL_STATEMENT", "STURDY_BOOTS", "Certainly! Let me have a look"], ["BRUNDT_THE_CHIEFTAIN", "TRACKING_MAP", "FISCAL_STATEMENT", "Excellent work outerlander!"],
  ["SIGLI_THE_HUNTSMAN", "CUSTOM_BOW_STRING", "TRACKING_MAP", "Well met, outerlander."], ["SKULGRIMEN", "UNUSUAL_FISH", "CUSTOM_BOW_STRING", "Ohh... That's a nice fish."],
  ["FISHERMAN", "SEA_FISHING_MAP", "UNUSUAL_FISH", "Great work outerlander!"], ["SWENSEN_THE_NAVIGATOR", "WEATHER_FORECAST", "SEA_FISHING_MAP", "Here, outerlander; you may take my map"],
  ["PEER_THE_SEER", "WARRIORS_CONTRACT", "WEATHER_FORECAST", "You have not only persuaded one"], ["THORVALD_THE_WARRIOR", "CHAMPIONS_TOKEN", "WARRIORS_CONTRACT", "Here outerlander, take this contract;"],
  ["MANNI_THE_REVELLER", "LEGENDARY_COCKTAIL", "CHAMPIONS_TOKEN", "Here outerlander, you may take my token."], ["THORA_THE_BARKEEP", "PROMISSORY_NOTE", "LEGENDARY_COCKTAIL", "Here you go, on the house!"],
];
const merchant = (more) => ({ trials: { MERCHANT: 1 }, chain: ALL_HEARD, ...more });
const askeladden = (items) => ({ stage: 8, trials: { BARD: 2 }, at: WATERBIRTH, items });
const ASKS = "Ask what Askeladden is doing here";

/** Talk -> its player, npc and picks; `wants` what it takes (`gives` instead), and `thanks`, the first line that has it. */
const TALKS = {
  ...Object.fromEntries(LINKS.map(([who, wants, gives, thanks]) => [`${who.toLowerCase().replaceAll("_", " ")}'s trade`,
    () => ({ setup: merchant({ items: [I[wants]] }), npc: N[who], picks: CHAIN, wants: I[wants], gives: I[gives], thanks })])),
  "Sigmund's flower": () => ({ setup: merchant({ items: [I.EXOTIC_FLOWER] }), npc: N.SIGMUND_THE_MERCHANT, wants: I.EXOTIC_FLOWER, passes: "MERCHANT", thanks: "Here's that flower you wanted." }),
  "Sigli's talisman back": () => ({ setup: { trials: { HUNTER: 1 }, flags: DRAUGEN, items: [I.HUNTERS_TALISMAN] }, npc: N.SIGLI_THE_HUNTSMAN, wants: I.HUNTERS_TALISMAN, passes: "HUNTER", thanks: "Thanks!" }),
  "Lalli's fleece after the quest": () => ({ setup: { stage: 8, trials: { BARD: 2 }, items: [[I.COINS, 1000]] }, npc: N.LALLI, picks: ["Pay"], wants: I.COINS, gives: I.GOLDEN_FLEECE, thanks: "Ha! Stupid human think" }),
  "all kegs": () => ({ setup: askeladden([I.KEG_OF_BEER, I.KEG_OF_BEER]), npc: N.ASKELADDEN, picks: [ASKS, "YES", "Sell all Kegs"], wants: I.KEG_OF_BEER, gives: I.COINS, thanks: "You sell Askeladden" }),
  "one keg": () => ({ setup: askeladden([I.KEG_OF_BEER]), npc: N.ASKELADDEN, picks: [ASKS, "YES", "Sell One Keg", "NO"], wants: I.KEG_OF_BEER, gives: I.COINS, thanks: "You sell Askeladden" }),
  "a second keg": () => ({ setup: askeladden([I.KEG_OF_BEER, I.KEG_OF_BEER]), npc: N.ASKELADDEN, picks: [ASKS, "YES", "Sell One Keg", "YES"], wants: I.KEG_OF_BEER, gives: I.COINS, thanks: "You sell Askeladden" }),
  "all parts": () => ({ setup: askeladden([I.DAGANNOTH_HIDE]), npc: N.ASKELADDEN, picks: [ASKS, "YES", "Trade all parts"], wants: I.DAGANNOTH_HIDE, gives: I.LOBSTER, thanks: "You trade" }),
  "one kind of part": () => ({ setup: askeladden([I.DAGANNOTH_HIDE]), npc: N.ASKELADDEN, picks: [ASKS, "YES", "Sell one type only", "Darkened Hides"], wants: I.DAGANNOTH_HIDE, gives: I.LOBSTER, thanks: "You trade" }),
};

/** Plays it; at answer `loseAt` (0: the first line) the item is gone. The lines and boxes shown from then on. */
async function play(f, { npc, picks = [], wants }, loseAt = -1) {
  const left = [...picks], shown = [];
  let messages = 0;
  startTalk(f, npc);
  for (let step = 0, idle = 0; step < 90 && idle < 4; step++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    shown.push({ text: line.text, had: amount(f, wants) });
    if (shown.length - 1 === loseAt) {
      f.player.getInventory().deleteNumber(wants, amount(f, wants));
      f.was = { saved: saved(f), pack: carried(f), ground: onGround(f) };
      messages = f.messages.length;
      shown.length = 0;
      loseAt = -1;
    }
    if (line.who !== "menu") await h.continueLine(f);
    else if (left.length && line.text.split("|").includes(left[0])) await h.choose(f, left.shift());
    else if (left.length && f.was) await h.choose(f, line.text.split("|").at(-1)); // the menu of a player without it
    else break;
  }
  return { shown, messages: f.messages.slice(messages).map(({ text }) => text) };
}

for (const [name, make] of Object.entries(TALKS)) test(`${name}: with it gone at any line of the talk, nothing is given and nobody says thanks`, async () => {
  let lines = 0;
  await each(async (t) => {
    const talk = make(), f = actor(t, talk.setup), { shown, messages } = await play(f, talk);
    assert.equal(amount(f, talk.wants), 0, "it is taken");
    if (talk.gives) assert.ok(amount(f, talk.gives) > 0, `it is given: ${JSON.stringify(shown)}`);
    if (talk.passes) assert.equal(trial(f, talk.passes), 2);
    assert.ok([...shown.map(({ text }) => text), ...messages].some((text) => text.startsWith(talk.thanks)), JSON.stringify([shown, messages]));
    lines = shown.filter(({ had }) => had > 0).length; // the lines at which the player still has it
  });
  assert.ok(lines >= 1, `${lines} lines`);
  for (let at = 0; at < lines; at++) await each(async (t) => {
    const talk = make(), f = actor(t, talk.setup), { shown, messages } = await play(f, talk, at), what = `gone at line ${at}`;
    assert.ok(f.was, what);
    assert.deepEqual(saved(f), f.was.saved, what);
    assert.deepEqual(carried(f), f.was.pack, what);
    assert.deepEqual(onGround(f), f.was.ground, what);
    assert.ok(![...shown.map(({ text }) => text), ...messages].some((text) => text.startsWith(talk.thanks)), `${what}: ${JSON.stringify([shown, messages])}`);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), h.shown(f) ? f.player.getPacketSender().getChatboxGroupId() : -1, `${what}: a chat left open`);
  });
});

test("Lalli's fleece paid for with a full pack lies at the player's feet, once", async () => {
  await each(async (t) => {
    const talk = TALKS["Lalli's fleece after the quest"](), f = actor(t, { ...talk.setup, items: [[I.COINS, 3000]] }), inventory = f.player.getInventory();
    while (inventory.getFreeSlots() > 0) inventory.add(new h.core.Item(I.LOBSTER, 1), false);
    await play(f, talk);
    assert.deepEqual([amount(f, I.COINS), amount(f, I.GOLDEN_FLEECE), onGround(f)], [2000, 0, [I.GOLDEN_FLEECE]]);
  });
});
