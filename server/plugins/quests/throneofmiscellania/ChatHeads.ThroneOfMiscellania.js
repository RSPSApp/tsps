/**
 * The chat animation live sends with each line of Princess Astrid's route, and the boxes it sends otherwise than the Wiki has them
 * (a sung verse on its own rows, one of Astrid's words, Ghrim's capital Sir), from rsprox.com f239706f and d98bfe20. They are kept
 * by talk, speaker and the words as they were said, so the same words in a talk neither has, for the prince or after the quest,
 * and other words ("Good day, madam."), keep the default. Only the player's name may differ.
 */
const { formatPlayerText } = require("../../npcs/NpcDialogues.plugin.js");
const TALKS = require("../data/throne-of-miscellania-chatheads.json");
const PAGE = "Throne of Miscellania", NAME = "[Fremennik name]";
const TREATY_TALK = "negotiating-the-peace-deal-with-queen-sigrid-talking-to-king-vargas-after-getting-the-treaty";

/** `underWay(player)`: the quest is not complete yet. `fremennikName(player)`: the name "[Fremennik name]" stands for. */
function attach(api, { underWay, fremennikName }) {
  /** f239706f, tick 2049: the king asks before he is shown the treaty. The Wiki has the line only in his talk before it. */
  const KING_ASKS = {
    type: "line", speaker: "King Vargas", speaker_ids: [api.core.NpcIdentifiers.KING_VARGAS],
    text: "How are you getting on, [Fremennik name]? Have you convinced Sigrid yet?",
  };

  function setHead(event) {
    const { step, definition, playing, player } = event;
    const talk = playing?.page === PAGE ? TALKS[playing.variant] : undefined;
    if (!talk || !underWay(player)) return;
    const isPlayer = typeof step?.player === "string";
    const speaker = isPlayer ? "player" : step?.speaker ?? definition?.getName?.();
    const written = (isPlayer ? step.player : step?.text) ?? "";
    const said = formatPlayerText(event.text, player);
    // Asking for the name gives the player one: only a line that has just said it may ask.
    const named = written.includes(NAME) && !said.includes(NAME);
    const words = named ? said.replace(fremennikName(player), NAME) : said;
    event.expression = talk.heads?.[speaker]?.[words] ?? event.expression;
    const box = talk.boxes?.[speaker]?.[words];
    if (box) event.boxes = [box];
    if (playing.variant === TREATY_TALK && written === "Your Majesty.") event.steps = [KING_ASKS];
  }

  api.onCustomEvent("npc-dialogue:line", setHead);
}

module.exports = { attach };
