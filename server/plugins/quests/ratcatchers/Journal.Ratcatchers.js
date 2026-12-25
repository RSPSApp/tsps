/**
 * Ratcatchers' journal: the pages of the user's revision 243 recording (local 1003250), at every value of
 * `ratcatch_var` it opened the journal on. A page is the finished lines so far, struck through, then what to do now.
 *
 * Ours (never opened there): the pages at 45, 50, 95, 100, 120 and 125, the one before the quest and the last, which keep
 * the recorded finished lines and add the lines below in their manner; 57, 65 and 75 show the page before them.
 */
const { STAGE, WIRE, RATS_TO_CATCH } = require("./State.Ratcatchers");
const { done, now } = require("./data/journal.json");

const COLOURS = { normal: "<col=000080>", highlight: "<col=800000>" };
const colours = (line) => line.replace(/@qj_(normal|highlight)@/g, (_, name) => COLOURS[name]);

const OURS = {
  45: ["@qj_normal@I should @qj_highlight@seek out Hooknosed Jack @qj_normal@in Varrock."],
  50: ["@qj_normal@I should put @qj_highlight@poisoned cheese @qj_normal@in the @qj_highlight@four rat holes @qj_normal@of the",
    "@qj_normal@warehouse south of him. Jack can mix @qj_highlight@rat poison @qj_normal@from a",
    "@qj_highlight@vial@qj_normal@, @qj_highlight@kwuarm @qj_normal@and @qj_highlight@red spiders' eggs@qj_normal@."],
  95: ["@qj_normal@I should light a @qj_highlight@pot @qj_normal@of garden @qj_highlight@weeds @qj_normal@and use it on the @qj_highlight@rat hole@qj_normal@."],
  100: ["@qj_normal@I should tell @qj_highlight@Smokin' Joe @qj_normal@that the rats are gone."],
  120: ["@qj_normal@I should play the snake charmer's @qj_highlight@tune @qj_normal@in @qj_highlight@Port Sarim@qj_normal@."],
  125: ["@qj_normal@I charmed the rats of Port Sarim into the sea.",
    "@qj_normal@I should return to @qj_highlight@Felkrash @qj_normal@in the rat pits."],
};
/** Finished lines are recorded with the page that first shows them; a page of ours borrows what a later one adds. */
const BORROWED = { 45: 2, 50: 6, 95: 3, 100: 11 };

module.exports = function createJournal(state) {
  return function buildJournal(player) {
    const at = state.stage(player);
    if (at <= 0) {
      return [`I can start this quest by speaking to ${COLOURS.highlight}Gertrude</col> in her`, `house, west of ${COLOURS.highlight}Varrock</col>.`];
    }
    const wire = at >= STAGE.COMPLETE ? WIRE[STAGE.COMPLETE] : state.progress(player);
    const finished = done.filter(([from]) => from <= wire).map(([, text]) => `<str>${text}`);
    if (BORROWED[wire]) finished.push(...done.filter(([from]) => from > wire).slice(0, BORROWED[wire]).map(([, text]) => `<str>${text}`));
    if (at >= STAGE.COMPLETE) return [...finished, "", "<col=ff0000>QUEST COMPLETE!</col>"];
    const page = [wire, ...Object.keys(now).map(Number).sort((a, b) => b - a)].find((value) => value <= wire && (now[value] || OURS[value]));
    const lines = OURS[wire] ?? now[page] ?? [];
    const left = Math.max(0, RATS_TO_CATCH - state.ratsCaught(player));
    return [...finished, ...lines.map((line) => colours(line.replace("{left}", left)))];
  };
};
