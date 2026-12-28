/**
 * Gear Switching (pvptut_gear_switch), as Transcript:Pete Kayer's Challenges, the Wiki's page and the client's own tell
 * it. The partner wears one style's gear and prays against that style. Stage 1: attack him with another. Stages 2 and 3:
 * he changes after every attack, and eight in a row have to be made in time, in a style he isn't praying against and in
 * all of its gear; the third is faster. Stages 4 and 5: the same by the combat triangle. After that he can be practised
 * on, faster or slower. The words and numbers are in data/pete-kayers-challenges.json.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Completion = require("./Completion.PeteKayer");
const Practice = require("./Practice.PeteKayer");
const Talk = require("./Talk.PeteKayer");

const { data } = Common;
const { gear } = data;
const { overhead, practice } = gear;
const NAME = "pvptut_gear_switch";
const STAGE = "pvptut_score_gear_switch_stage";
const SCORE = "pvptut_score_gear_switch";
const BEST = "pvptut_gear_switch_highest_count";
/** What the scoreboard shows (pvptut_score_update): the stage, the stage and its streak, or the score and the best. */
const SHOWS = "pvptut_score_gear_switch_update";
const [SHOW_STAGE, SHOW_STREAK, SHOW_SCORE] = [0, 1, 2];
const STYLES = Object.keys(gear.partner);

const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
/** Practice goes on by the last stage's rules. */
const stageOf = (session) => gear.stages[session.stage - 1];

function gearSession(player) {
  const session = Session.sessionOf(player);
  return session?.row.name === NAME ? session : null;
}

function begin(session) {
  const { CacheDefinitions } = Common.core;
  Session.giveKit(session);
  Session.useSpellbook(session.player, "ANCIENT");
  session.pete = Session.spawn(session, CacheDefinitions.getNpcId(data.arenaPete), data.arena.pete);
  session.partner = Session.opponent(session, gear.partner[gear.stages[0].look], data.arena.opponent);
  Object.assign(session, { process, talkTo: explainAgain, look: null, practice: false });
  startStage(session, 1);
}

/** `due`: the tick by which he has to be attacked, or null while he is about to change. */
function startStage(session, stage) {
  rest(session.player);
  Object.assign(session, { stage, due: null, briefed: false });
  const { goal, look, talk } = stageOf(session);
  Common.varbit(session.player, STAGE, stage);
  Common.varbit(session.player, SHOWS, goal > 1 ? SHOW_STREAK : SHOW_STAGE);
  Practice.setScore(session, SCORE, 0);
  if (look) change(session);
  Talk.converse(session, talk);
}

function explainAgain(session) {
  restock(session);
  Talk.repeat(session, stageOf(session).talk);
}

/** The attack in hand ends with the stage, and the prayer points it took are back. */
function rest(player) {
  player.getCombat().reset();
  Session.refill(player);
}

/** Full prayer points, and for someone who has lost or used up part of the kit all of it again, worn and carried as it came. */
function restock(session) {
  const { player, row } = session;
  Session.refill(player);
  const held = new Set([...player.getInventory().getItems(), ...player.getEquipment().getItems()].map((item) => item?.getId()));
  if (row.items.some(([, , id]) => !held.has(id))) Session.swapKit(session, row.items);
}

function process(session) {
  const { partner, pete } = session;
  const { goal, hint } = stageOf(session);
  Session.recover(session);
  partner.setPositionToFace(session.player.getLocation());
  Session.mend(partner);
  if (!session.practice && session.score >= goal) return session.stage < gear.stages.length ? startStage(session, session.stage + 1) : complete(session);
  if (Talk.listening(session)) {
    if (session.due !== null) session.due++;
    return;
  }
  if (!session.briefed && hint) pete.forceChat(hint);
  session.briefed = true;
  if (session.due === null) return change(session);
  if (session.tick <= session.due) return;
  if (!session.practice || session.score > 0) pete.forceChat(overhead.slow);
  Practice.setScore(session, SCORE, 0);
  change(session);
}

/** Wiki: he never uses the same style twice in a row. */
function change(session) {
  const { partner } = session;
  const { CacheDefinitions, CombatType, PrayerHandler } = Common.core;
  const { look: only, ticks } = stageOf(session);
  const look = only ?? pickOne(STYLES.filter((style) => style !== session.look));
  if (look !== session.look) {
    partner.setNpcTransformationId(CacheDefinitions.getNpcId(gear.partner[look]));
    PrayerHandler.activatePrayerPrayerId(partner, PrayerHandler.getProtectingPrayer(CombatType[look]));
  }
  const allowed = session.practice ? session.speed : ticks ?? Infinity;
  Object.assign(session, { look, changedAt: session.tick, due: session.tick + allowed });
}

/** A hit on its way to him is an attack made. One in the very tick he changes was aimed at what he wore before. */
function struck({ player, target, hit }) {
  const session = gearSession(player);
  if (target !== session?.partner || session.due === null || session.changedAt === session.tick) return;
  const style = Common.core.CombatType[hit.getCombatType()];
  const mistake = whatIsWrong(session, style);
  Object.assign(session, { due: null, briefed: true });
  if (mistake) {
    session.pete.forceChat(mistake);
    Practice.setScore(session, SCORE, 0);
    return;
  }
  const { goal, praise } = stageOf(session);
  Practice.setScore(session, SCORE, session.score + 1, session.practice ? BEST : null);
  if (praise) session.pete.forceChat(praise[style]);
  else if (session.practice || session.score < goal) session.pete.forceChat(pickOne(overhead.praise));
}

/** What Pete has to say against an attack in `style`, or null. */
function whatIsWrong(session, style) {
  const { goal, triangle, hint } = stageOf(session);
  if (goal === 1) return style === session.look ? hint : null;
  if (triangle && style !== gear.counters[session.look]) return overhead.counter;
  if (style === session.look) return overhead.wrong;
  return dressed(session.player, style) ? null : overhead.partial;
}

function dressed(player, style) {
  const worn = new Set(player.getEquipment().getItems().map((item) => item?.getId()));
  return gear.sets[style].every((name) => worn.has(Common.core.CacheDefinitions.getObjId(name)));
}

function complete(session) {
  const { player } = session;
  rest(player);
  Completion.complete(player, NAME);
  Object.assign(session, { practice: true, speed: stageOf(session).ticks, due: null, talkTo: offerLeave });
  Common.varbit(player, SHOWS, SHOW_SCORE);
  Practice.setScore(session, SCORE, 0);
  Talk.converse(session, gear.won);
}

function offerLeave(session) {
  Practice.offerLeave(session, restock);
}

/** Asked nicely, he changes sooner or later than he did. */
const changeSpeed = (by, [done, no]) => (session) => {
  const speed = session.speed + by;
  if (speed < practice.fastest || speed > practice.slowest) return no;
  session.speed = speed;
  return done;
};

function attachGear(api) {
  api.onCustomEvent("combat:hit-queued", struck);
  api.onNpcInteraction(practice.partner, {
    "Increase speed": Practice.option(NAME, changeSpeed(-1, practice.faster)),
    "Lower speed": Practice.option(NAME, changeSpeed(1, practice.slower)),
  });
}

module.exports = { NAME, attachGear, begin };
