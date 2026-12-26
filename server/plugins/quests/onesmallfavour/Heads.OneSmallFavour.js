/**
 * The chat animation live sends with each line of the quest's page, by who speaks and the words, as the public recordings show
 * them (docs/quests/one-small-favour/README.md). A line no recording has keeps the default.
 */
const JOHANHUS_WELCOME = "Welcome [brother/sister]... to our organisation... Ours is a fight for humanity in all its shapes and forms... "
  + "and to rid mankind of the monsters that exist in our world.";
/**
 * How the page opens a line that live words otherwise, and live's line (e7f12737 t892 and t1447, fc1f7ab9 t911 and t1461). The Apothecary's
 * is the newer one: a21ec6db t6452, two days before them, still has the page's.
 */
const LIVE_WORDS = [
  [/^Welcome \S+?\.\.\.to our organisation\.\.\.ours is a fight/, JOHANHUS_WELCOME],
  [/^No, I can\.\.I can order plenty/, "No, I can... I can order plenty, but they'll lose their effectiveness. I need an airtight pot to keep them in."],
];
/**
 * Live's own breaks, where they are not those the text would wrap at (7f3bb30e t4765 and t5407, a21ec6db t6267, t6397, t7073, t7504, t8171
 * and, for the space it opens with, t7919).
 */
const LIVE_BREAKS = new Map([
  "Hey there, did you get your T.R.A.S.H? <br>Arhein said that he'd send one of this associates up with it.",
  "I am the Apothecary. I brew potions.<br>Do you need anything specific?",
  "Ok then! Great... tell me a little more about these chicken cages...<br>Cough Cough Cough!",
  "Wow that was surprisingly easy! <br>Fantastic, thanks very much.",
  "Well, that's the life of an adventurer.<br>Is it a deal, or not?",
  "Yeah, I've heard that before!<br>Go on...tell me anyway.",
  "Rust? What do you mean? <br>How much does it cost?",
  " Just one small favour? Pop along to Port Khazard and get some iron oxide, it's a component of the spell.",
].map((text) => [text.replace(/ ?<br>/, " ").trim(), text]));
const CHATHEADS = require("../data/one-small-favour-chatheads.json");

module.exports = function attachHeads(api, osf) {
  function line(event) {
    if (event.playing?.page !== osf.PAGE) return;
    const speaker = typeof event.step?.player === "string" ? "player" : event.step?.speaker ?? event.definition?.getName?.();
    for (const [opening, words] of LIVE_WORDS) if (opening.test(String(event.text))) event.text = words;
    // The page's own words, with "[player name]" for a name already filled in.
    const name = event.player?.getDisplayName?.();
    const said = String(event.text).replace(/\s+/g, " ").trim();
    const words = name ? said.split(name).join("[player name]") : said;
    event.expression = CHATHEADS[speaker]?.[words] ?? event.expression;
    event.text = LIVE_BREAKS.get(said) ?? event.text;
  }

  api.onCustomEvent("npc-dialogue:line", line);
};
