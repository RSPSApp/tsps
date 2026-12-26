/** What the challenges that go on as practice once they are done share: the score, its best, and the partner's options. */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Talk = require("./Talk.PeteKayer");

const { practice } = Common.data;
/** The most a 10-bit score varbit holds. */
const MAX_SCORE = 1023;

/** The number the scoreboard shows; `best`, its record's varbit, is kept across logins. */
function setScore(session, varbit, score, best = null) {
  const { player } = session;
  session.score = Math.min(MAX_SCORE, score);
  Common.varbit(player, varbit, session.score);
  if (best !== null && session.score > Common.saved(player, best)) Common.saveVarbit(player, best, session.score);
}

/** An option on the partner in the challenge `name`; `ask(session)` gives the line that answers it, once it is done. */
const option = (name, ask) => ({ player, npc }) => {
  const session = Session.sessionOf(player);
  if (session?.row.name !== name || !session.npcs.has(npc)) return false;
  player.sendMessage(session.practice ? ask(session) : practice.notYet);
  return true;
};

/** Pete, spoken to once the challenge is done: more of it, or the way out. */
function offerLeave(session, stay) {
  const { ask } = practice;
  Talk.converse(session, [], { options: [[ask.stay, () => stay(session)], [ask.leave, () => Session.end(session.player)]] });
}

module.exports = { setScore, option, offerLeave };
