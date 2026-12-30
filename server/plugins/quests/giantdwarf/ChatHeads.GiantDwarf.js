/**
 * The chat animation live sends with each line of the quest's talks, by speaker and the transcript's words
 * (../data/giant-dwarf-chatheads.json, from the public recordings docs/quests/giant-dwarf/README.md lists). The data has
 * the one-row head of each line's mood; the next ones are for two, three and four rows, so a line with a name in it follows
 * how many rows that name makes. A line no public recording has keeps the default, and a company's people have the heads of
 * the lines recorded from them, not of another company's.
 */
const CHATHEADS = require("../data/giant-dwarf-chatheads.json");

const MOST_ROWS = 4;
const PLAYER = "player";
const PLAYER_SPEAKER = /^(?:\[(?:player name|playername|player)\]|<player name>)$/i;

module.exports = function createSetHead(api, page) {
  return function setHead(event) {
    if (event.playing?.page !== page) return;
    const { step, player, definition } = event;
    const spoken = step?.player ?? step?.text ?? step?.npc;
    const isPlayer = typeof step?.player === "string" || PLAYER_SPEAKER.test(step?.speaker);
    const speaker = isPlayer ? PLAYER : event.speakerName ?? step?.speaker ?? definition?.getName?.()?.replaceAll("_", " ");
    const oneRow = CHATHEADS[speaker]?.[spoken];
    if (oneRow === undefined) return;
    const said = String(event.text ?? spoken).replaceAll("[player name]", () => player.getDisplayName());
    const rows = api.core.ChatTextLayout.wrap(said).length;
    event.expression = oneRow + Math.min(Math.max(rows, 1), MOST_ROWS) - 1;
  };
};
