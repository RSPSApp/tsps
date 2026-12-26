/**
 * In Aid of the Myreque: what live says and offers where the transcript page has something else
 * (rsprox.com f46dc501, 2bfb1300 and 529de720 and rsprox.net 3060, ticks below).
 */
const CITIZENS = "entering-burgh-de-rott-speaking-to-citizens";
const FURNACE = "entering-burgh-de-rott-fixing-the-furnace-speaking-to-citizens-while-fixing-the-furnace";
const AUREL = "entering-burgh-de-rott-fixing-the-general-store-aurel";
const BANK = "entering-burgh-de-rott-fixing-the-bank-speaking-to-citizens-while-fixing-the-bank";
const OFF = "I'd best be off.", THANKS = "Okay, thanks.";
const ASKS = 554;
const HELP = "I'd like to help fix up the town.", NEXT = "What should I do now?", PROMISE = "I'll take a look.";

/** Variant -> [the page's goodbye, live's]. */
const GOODBYES = Object.freeze({
  "entering-burgh-de-rott-attempting-to-enter": ["Ok, goodbye.", "Okay, goodbye."], // f46dc501 t2759, 2bfb1300 t4209
  [CITIZENS]: [THANKS, OFF], // f46dc501 t2813, 2bfb1300 t4264
  [BANK]: [THANKS, OFF], // f46dc501 t4977
  [FURNACE]: [THANKS, OFF], // f46dc501 t5027
  // Ours: no public recording of these two; the town's other menus all end so.
  "entering-burgh-de-rott-speaking-to-citizens-while-clearing-the-inn": [THANKS, OFF],
  "entering-burgh-de-rott-fixing-the-general-store-speaking-to-citizens-while-fixing-the-general-store": [THANKS, OFF],
});
/** The furnace citizens' answers, which the page ends the talk on; live goes back to the menu (f46dc501 t5031-5039, "What should I do now?"; Ours: the others too). */
const GOES_BACK = new Set(["What do you think of your town?", "Why does everyone stay in this town?", NEXT]);

/** Between the chest and the inn a townsperson opens with one of these, straight into the menu (2bfb1300 t4261, f46dc501 t2809, 529de720 t3485). */
const CHEST_GREETINGS = Object.freeze([
  "Hey, we're all wondering what you put in that chest...",
  "It's really good of you to put something in that chest for us!",
  "Hey, what did you put in that chest? Is it something tasty, like a nice cooked snail? Or perhaps a well matured piece of cheese with some fresh bread? Ohhh, I bet it's dead tasty...",
]);
/** The page's line -> live's. */
const LINES = Object.freeze({
  "Yes, it seems to be more dangerous in Morytania doesn't it?": "Yes, it seems to be getting more dangerous in Morytania doesn't it?", // f46dc501 t7865
  "A good deal and I'm sure of it!": "A good deal I'm sure!", // rsprox.net 3060 t3665
  "No thanks, I'll leave it, 3000 coins is too much to pay.": "No thanks, I'll leave it. 3000 coins is too much to pay.", // t3311
  "Very good then! I'll have no guilty conscience in offering it to other adventurers that frequent my shop then. Many thanks for your time and good day to ya sir.": "Very well.", // t3312
  "I'm Aurel the village store owner.": "I'm Aurel, the village store owner.", // t3365
  "It's just perfect, thanks so much for your efforts.": "It's just perfect. Thanks so much for your efforts.", // a townsperson's, t571
});

/** The chat heads the recordings show, by who says the words (docs/quests/in-aid-of-the-myreque/README.md, "Chat heads"). */
const CHATHEADS = require("../data/in-aid-of-the-myreque-chatheads.json");

module.exports = function attachWords({ api, state, STAGE, PAGE }) {
  /** Talks in which Aurel has just been promised his roof and walls. */
  const promised = new WeakSet();

  function onMenu(notice) {
    const { player, playing, startedOn } = notice;
    if (!player || playing?.page !== PAGE || !Array.isArray(notice.options)) return;
    const { variant } = playing;
    if (variant === AUREL && startedOn) {
      // f46dc501 t3739, 2bfb1300 t4891: neither question comes back in the talk that settled them.
      if (promised.has(startedOn)) notice.options = notice.options.filter((option) => option?.text !== HELP && option?.text !== NEXT);
    }
    const [from, to] = GOODBYES[variant] ?? [];
    notice.options = notice.options.map((option) => {
      if (from && option?.text === from) return { ...option, text: to, steps: [{ player: to }] };
      if (variant === FURNACE && GOES_BACK.has(option?.text)) return { ...option, steps: [...option.steps, { type: "jump", reference: "other", id: "back" }] };
      return option;
    });
  }

  function onLine(event) {
    const { playing, step } = event;
    if (playing?.page !== PAGE && playing?.page !== "Aurel") return;
    if (playing.variant === AUREL && step?.player === PROMISE && event.startedOn) promised.add(event.startedOn);
    if (LINES[event.text]) event.text = LINES[event.text];
    const heads = typeof step?.player === "string" ? CHATHEADS.player : CHATHEADS.npc;
    // "What should I do now?" has another face to Aurel (f46dc501 t3842, 2bfb1300 t5488, 529de720 t4456) and to the townspeople
    // until the bank is mended (2bfb1300 t6410; 588 from then on, f46dc501 t4981 and t5031).
    const asks = step?.player === NEXT && (playing.variant === AUREL || (playing.variant === BANK && state.stage(event.player) < STAGE.BANK_WALL_FIXED));
    const head = asks ? ASKS
      : heads[step?.player ?? step?.npc ?? step?.text] ?? heads[event.text];
    // The shared table of heads knows a line by its words alone: what this quest's recordings show goes before it.
    if (head !== undefined) event.expression = head;
  }

  /** The citizens' page from live's greeting on, for a player let in for the chest. */
  function afterChest(steps) {
    const text = CHEST_GREETINGS[Math.floor(Math.random() * CHEST_GREETINGS.length)];
    return [{ type: "line", speaker: "Citizen", text }, ...steps.filter((step) => step?.type === "choice")];
  }

  api.onCustomEvent("npc-dialogue:menu", onMenu);
  api.onCustomEvent("npc-dialogue:line", onLine);
  return { afterChest, CHEST_GREETINGS };
};
