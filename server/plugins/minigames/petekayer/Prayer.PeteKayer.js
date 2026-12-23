/**
 * Prayer Protection (pvptut_prayer). The client's page: "Your sparring partner will attack at a speed far faster than
 * normal", switching between common equipment sets, and "in PvP combat, prayers reduce damage by 40%". The partner is
 * seven NPCs, one a weapon; it changes into the next, then strikes. Wiki: the player's health never depletes, and seven
 * protected attacks ("they don't need to be consecutive") complete it, on every visit; the partner then speeds up and
 * the scoreboard (972) changes from "Challenge: n / 7" to a score and a best. He attacks only a player beside him.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Completion = require("./Completion.PeteKayer");

const { data } = Common;
const NAME = "pvptut_prayer";
const COUNT = "pvptut_score_prayer_challenge";
const ENDLESS = "pvptut_score_prayer_extended_stage";
const SCORE = "pvptut_score_prayer";
const BEST = "pvptut_prayer_switching_highest_count";
/** The most a 10-bit score varbit holds. */
const MAX_SCORE = 1023;
const SOUTH = 6;
const SPOT_HEIGHT = 0;

const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const npcId = (attack) => Common.core.CacheDefinitions.getNpcId(attack.npc);

function begin(session) {
  const { player } = session;
  Object.assign(session, { count: 0, score: 0, clock: 0, endless: false, attack: null, process, onEnd: ({ player: gone }) => Completion.claim(gone) });
  Common.varbit(player, COUNT, 0);
  Common.varbit(player, SCORE, 0);
  Common.varbit(player, ENDLESS, 0);
  session.attack = pick(null);
  session.partner = Session.spawn(session, npcId(session.attack), data.arena.opponent, SOUTH);
  Session.spawn(session, Common.core.CacheDefinitions.getNpcId(data.arenaPete), data.arena.pete, SOUTH);
}

/** Any weapon but the one it holds, so every attack is a switch. */
function pick(last) {
  const choices = data.prayer.attacks.filter((attack) => attack !== last);
  return choices[randomInt(0, choices.length - 1)];
}

function process(session) {
  const { player, partner } = session;
  if (!partner?.isRegistered()) return;
  Session.refill(player); // "Your health never depletes": back to full each tick, before anything new lands
  partner.setPositionToFace(player.getLocation());
  if (!Session.beside(player, partner)) return;
  const phase = session.clock++ % (session.endless ? data.prayer.fasterTicks : data.prayer.everyTicks);
  if (phase === 0) {
    session.attack = pick(session.attack);
    partner.setNpcTransformationId(npcId(session.attack));
  } else if (phase === data.prayer.warningTicks) strike(session);
}

function strike(session) {
  const { player, partner, attack } = session;
  const { Animation, Graphic, Projectile } = Common.core;
  partner.performAnimation(new Animation(attack.anim));
  if (attack.spot) partner.performGraphic(Graphic.atHeight(attack.spot, attack.spotHeight ?? SPOT_HEIGHT));
  if (attack.impact) player.performGraphic(new Graphic(attack.impact));
  if (attack.projectile) Projectile.createProjectile(partner, player, attack.projectile, 41, 60, 43, 36).sendProjectile();
  const safe = Session.hit(player, attack);
  if (session.endless) scoreEndless(session, safe);
  else if (safe) countProtected(session);
}

function countProtected(session) {
  const { player } = session;
  session.count++;
  Common.varbit(player, COUNT, session.count);
  if (session.count < data.prayer.goal) return;
  Completion.complete(player, NAME);
  session.endless = true;
  session.clock = 0;
  Common.varbit(player, ENDLESS, 1);
}

function scoreEndless(session, safe) {
  const { player } = session;
  session.score = safe ? Math.min(MAX_SCORE, session.score + 1) : 0;
  Common.varbit(player, SCORE, session.score);
  if (session.score > Common.saved(player, BEST)) Common.saveVarbit(player, BEST, session.score);
}

module.exports = { NAME, begin, _test: { process, strike } };
