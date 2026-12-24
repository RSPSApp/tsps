/**
 * Special Attacks (pvptut_special_attack), as Transcript:Pete Kayer's Challenges, the Wiki's page and the client's own
 * tell it. Stage 1: Blink falls to a godsword special with a granite maul special straight after it. Stage 2: five
 * opponents pray against the weapon they see, so each has to be switched to and struck with in one go. Stage 3: Kevin
 * sees it a tick sooner, and has to be caught out five times. After that he can be practised on for as long as the
 * player likes, with or without his prayers and his moving about; a player who has done it all before can ask Pete for
 * that straight away. The words and numbers are in data/pete-kayers-challenges.json.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Completion = require("./Completion.PeteKayer");
const Talk = require("./Talk.PeteKayer");
const { withDoses } = require("../../items/ItemCopies");

const { data } = Common;
const { special } = data;
const { overhead, practice } = special;
const NAME = "pvptut_special_attack";
const STAGE = "pvptut_score_special_attack_stage";
const SCORE = "pvptut_score_special_attack";
const BEST = "pvptut_special_attack_highest_count";
const COMBO = 1;
const SWITCH = 2;
const FASTER = 3;
/** The stage the scoreboard shows a score and a best for: any above the third. */
const PRACTICE = 4;
/** The most a 10-bit score varbit holds. */
const MAX_SCORE = 1023;
const FULL_ENERGY = 100;
const SOUTH = 6;
const CARRIED = 93;
const WEAPON_SLOT = 3;
const STEPS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

/** Every opponent standing in a challenge: none of them dies the way a monster does. */
const standing = new WeakSet();

const objId = (name) => Common.core.CacheDefinitions.getObjId(name);
const npcId = (name) => Common.core.CacheDefinitions.getNpcId(name);
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
const weaponOf = (player) => player.getEquipment().getItems()[WEAPON_SLOT]?.getId() ?? -1;
/** Practice goes on with the third stage's opponent. */
const stageOf = (session) => special.stages[Math.min(session.stage, FASTER) - 1];

function specialSession(player) {
  const session = Session.sessionOf(player);
  return session?.row.name === NAME ? session : null;
}

/** The client's list of weapons and supplies for this challenge: [inventory id, slot, item id, amount]. */
function armoury() {
  const { CacheDefinitions, ItemDefinition } = Common.core;
  const without = new Set(special.leftOut.map(objId));
  return [...CacheDefinitions.getEnumValues(special.kitEnum)]
    .map(([slot, id]) => [CARRIED, Number(slot), Number(id), ItemDefinition.forId(Number(id))?.isStackable() ? special.stack : 1])
    .filter(([, , id]) => id > 0 && !without.has(id));
}

/** Stage 1 has the row's own godsword and maul. After it the whole list is carried, and nothing is wielded yet. */
function kitOf({ row, stage }) {
  if (stage === COMBO) return row.items;
  return [...row.items.filter(([inventory, slot]) => inventory !== CARRIED && slot !== WEAPON_SLOT), ...armoury()];
}

function begin(session) {
  const given = [...session.row.items, ...armoury()].map(([, , id]) => id);
  Object.assign(session, { handsOut: withDoses(Common.core, given), foes: [], process, practising: false, prays: true, roams: true });
  session.pete = Session.spawn(session, npcId(data.arenaPete), data.arena.pete, SOUTH);
  startStage(session, COMBO);
}

/** The stage's kit, whole again: for a new stage, and for a player who has dropped or used up some of it. */
function handKit(session) {
  Session.swapKit(session, kitOf(session));
}

function startStage(session, stage) {
  const { player } = session;
  setStage(session, stage);
  Object.assign(session, { opened: null, blow: null, shown: null, shownFor: 0, briefed: false });
  player.getCombat().reset();
  Session.refill(player);
  handKit(session);
  session.prayed = threat(player);
  session.talkTo = stage === PRACTICE ? offerLeave : askPete;
  session.foes = stageOf(session).foes.map(([name, tile]) => {
    const npc = Session.spawn(session, npcId(name), tile, SOUTH);
    npc.setFlag("combat:no-retaliate", true);
    standing.add(npc);
    return { npc, prayer: null, falls: null, down: 0 };
  });
  Talk.converse(session, stage === PRACTICE ? practice.opening : stageOf(session).talk);
}

function setStage(session, stage) {
  session.stage = stage;
  Common.varbit(session.player, STAGE, stage);
  setScore(session, 0);
}

function setScore(session, score) {
  session.score = Math.min(MAX_SCORE, score);
  Common.varbit(session.player, SCORE, session.score);
}

function explainAgain(session) {
  handKit(session);
  Talk.repeat(session, stageOf(session).talk);
}

/** Wiki (25 November 2026): to the extended training "straight away, provided you've completed it". */
function askPete(session) {
  if (!Common.saved(session.player, data.challenges[NAME].complete)) return explainAgain(session);
  const { explain, training, leave } = practice.ask;
  Talk.converse(session, [], { options: [
    [explain, () => explainAgain(session)],
    [training, () => train(session)],
    [leave, () => Session.end(session.player)],
  ] });
}

function train(session) {
  for (const { npc } of session.foes) Session.despawn(session, npc);
  startStage(session, PRACTICE);
}

function process(session) {
  if (session.fallen) recover(session);
  fillEnergy(session.player);
  watch(session);
  if (!Talk.listening(session) && !session.briefed) {
    session.briefed = true;
    if (stageOf(session).hint) session.pete.forceChat(stageOf(session).hint);
  }
  for (const foe of [...session.foes]) live(session, foe);
  if (session.foes.length === 0) startStage(session, session.stage + 1);
}

/** Nobody here strikes the player, but nobody is to be stuck at 0 hitpoints either, where the server takes no clicks. */
function recover(session) {
  session.fallen = false;
  Session.refill(session.player);
}

function fillEnergy(player) {
  if (player.getSpecialPercentage() >= FULL_ENERGY) return;
  player.setSpecialPercentage(FULL_ENERGY);
  Common.core.CombatSpecial.updateBar(player);
}

/** The style a weapon is feared for: its special's own damage where that is another, as the Voidwaker's magic is. */
function threat(player) {
  const { CombatFactory, CombatSpecial, CombatType } = Common.core;
  const own = CombatSpecial.getForWeaponId(weaponOf(player))?.getTraits()?.damageType;
  return own ? CombatType[own.toUpperCase()] : CombatFactory.getMethod(player).type();
}

/**
 * What the opponents have seen by now. This runs before the tick's clicks, so with a `reaction` of 1 a weapon is only
 * unseen in the very tick it is drawn, and with 2 also in the next.
 */
function watch(session) {
  const style = threat(session.player);
  session.shownFor = style === session.shown ? session.shownFor + 1 : 1;
  session.shown = style;
  if (session.shownFor >= stageOf(session).reaction) session.prayed = style;
}

function live(session, foe) {
  const { npc } = foe;
  if (foe.down > 0) {
    if (--foe.down === 0) remove(session, foe);
    return;
  }
  if (foe.falls !== null) {
    if (session.tick > foe.falls) fall(session, foe);
    return;
  }
  npc.setPositionToFace(session.player.getLocation());
  if (session.stage === COMBO) boast(session, npc);
  else pray(session, foe);
  if (session.stage === PRACTICE) roam(session, npc);
  if (session.opened === null) Session.mend(npc);
}

/** Blink eats back up once the maul is too late. */
function boast(session, npc) {
  if (session.opened !== null && session.tick - session.opened > special.comboTicks) {
    session.opened = null;
    npc.forceChat(overhead.tooSlow);
  } else if (session.opened === null && session.tick % special.boastEvery === 0) npc.forceChat(overhead.boast);
}

/** In practice he prays only while it is on, and only if he hasn't been asked to stop. */
function pray(session, foe) {
  const { PrayerHandler } = Common.core;
  const against = session.stage !== PRACTICE || (session.practising && session.prays) ? session.prayed : null;
  if (foe.prayer === against) return;
  foe.prayer = against;
  PrayerHandler.deactivatePrayers(foe.npc);
  if (against !== null) PrayerHandler.activatePrayerPrayerId(foe.npc, PrayerHandler.getProtectingPrayer(against));
}

function roam(session, npc) {
  const { everyTicks, tiles } = practice.roam;
  if (!session.practising || !session.roams || session.tick % everyTicks !== 0) return;
  const at = npc.getLocation().clone();
  const home = session.area.at(stageOf(session).foes[0][1]);
  const others = [session.player, session.pete];
  const step = pickOne(STEPS.filter(([dx, dy]) => {
    const to = at.transform(dx, dy);
    return Session.free(session, at, dx, dy) && to.isWithinDistance(home, tiles) && !others.some((other) => other.getLocation().equals(to));
  }));
  if (step) npc.getMovementQueue().walkStep(step[0], step[1]);
}

/** Every hit of the blow that beat him has landed: he falls, whatever they came to. */
function fall(session, foe) {
  const { npc } = foe;
  const { Animation, PrayerHandler } = Common.core;
  const combat = session.player.getCombat();
  if (npc.getHitpoints() > 0) npc.setHitpoints(0);
  PrayerHandler.deactivatePrayers(npc);
  npc.performAnimation(new Animation(npc.getDefinition().getDeathAnim()));
  npc.forceChat(session.stage === COMBO ? overhead.beaten : pickOne(overhead.farewells));
  if (combat.getTarget() === npc) combat.clearInteraction();
  foe.down = special.downTicks;
  if (session.stage === SWITCH) setScore(session, session.score + 1);
}

function remove(session, foe) {
  session.foes.splice(session.foes.indexOf(foe), 1);
  Session.despawn(session, foe.npc);
}

/** What an attack on an opponent is, settled before it is rolled. */
function attackStarted({ attacker, target }) {
  const session = attacker.isPlayer() ? specialSession(attacker) : null;
  if (!session) return;
  const foe = session.foes.find(({ npc }) => npc === target);
  session.blow = foe ? { foe, prayer: foe.prayer, left: foe.npc.getHitpoints() - 1, lands: null, ...judge(session, foe) } : null;
}

function judge(session, foe) {
  const { player, stage } = session;
  const isSpecial = player.isSpecialActivated();
  if (stage !== COMBO) {
    const wins = isSpecial && foe.prayer !== threat(player);
    return { isSpecial, wins, sure: wins && stage !== PRACTICE };
  }
  const [opener, finisher] = special.combo.map(objId);
  const opens = isSpecial && weaponOf(player) === opener;
  const wins = isSpecial && weaponOf(player) === finisher && session.opened !== null;
  return { isSpecial, opens, wins, sure: opens || wins };
}

/** A blow that did what the stage asks for hits: the timing is the test, not the roll. A few specials still roll how hard. */
function sureHit(roll) {
  const blow = roll.attacker.isPlayer() ? specialSession(roll.attacker)?.blow : null;
  if (!blow?.sure || blow.foe.npc !== roll.target) return;
  roll.forceAccurate = true;
  roll.forceMaxHit = true;
}

/** Only the blow that beats an opponent takes his last hitpoint: at none he couldn't be attacked again. */
function leaveOne({ attacker, target, damage }) {
  const blow = attacker.isPlayer() ? specialSession(attacker)?.blow : null;
  if (!blow || blow.wins || blow.foe.npc !== target) return;
  damage.setDamage(Math.min(damage.getDamage(), blow.left));
  blow.left -= damage.getDamage();
}

/** Pete: "your protection prayers will only reduce damage by 40%", and so do theirs. */
function asBetweenPlayers({ target, hit }) {
  if (standing.has(target)) hit.setProtectionShare(Session.PROTECTED_SHARE);
}

/** When the last of the blow's hits lands: an arrow flies for a while, and the claws strike again a tick later. */
function hitQueued({ player, target, hit }) {
  const blow = specialSession(player)?.blow;
  if (blow?.foe.npc !== target) return;
  const delays = hit.getHitDelays() ?? [0];
  const last = hit.getDelay() + Common.core.CombatFactory.hitProcessingDelay(hit) + Math.max(...delays) - Math.min(...delays);
  blow.lands = Math.max(blow.lands ?? 0, last);
}

/** A special that made no hits is no blow, and a second one in the same tick (the maul's is instant) is the same draw. */
function attackFinished({ attacker }) {
  const session = attacker.isPlayer() ? specialSession(attacker) : null;
  const blow = session?.blow;
  if (!blow) return;
  session.blow = null;
  if (blow.lands === null || blow.foe.falls !== null) return;
  if (session.stage === COMBO || session.stage === SWITCH) {
    if (blow.opens) session.opened = session.tick;
    if (blow.wins) blow.foe.falls = session.tick + blow.lands;
    return;
  }
  if (blow.wins && session.caughtAt === session.tick) return;
  if (blow.wins) session.caughtAt = session.tick;
  if (session.stage === FASTER) catchOut(session, blow);
  else scorePractice(session, blow);
}

function catchOut(session, { isSpecial, wins }) {
  const { goal, caught } = stageOf(session);
  if (!wins) return session.pete.forceChat(isSpecial ? overhead.seen : overhead.notSpecial);
  setScore(session, session.score + 1);
  if (session.score < goal) return session.pete.forceChat(caught[session.score - 1]);
  complete(session);
}

function complete(session) {
  Completion.complete(session.player, NAME);
  setStage(session, PRACTICE);
  session.talkTo = offerLeave;
  Talk.converse(session, special.won);
}

function offerLeave(session) {
  const { stay, leave } = practice.ask;
  Talk.converse(session, [], { options: [[stay, () => handKit(session)], [leave, () => Session.end(session.player)]] });
}

/** Counted while he has a prayer up: specials in a row that got past it. */
function scorePractice(session, { isSpecial, wins, prayer }) {
  const { player } = session;
  if (!isSpecial || prayer === null) return;
  setScore(session, wins ? session.score + 1 : 0);
  if (session.score > Common.saved(player, BEST)) Common.saveVarbit(player, BEST, session.score);
}

/** An option on the partner, for a player whose practice has begun; `ask(session)` gives the line that answers it. */
const option = (ask) => ({ player, npc }) => {
  const session = specialSession(player);
  if (!session?.foes.some((foe) => foe.npc === npc)) return false;
  player.sendMessage(session.stage === PRACTICE ? ask(session) : practice.notYet);
  return true;
};

const practise = (on) => (session) => {
  session.practising = on;
  setScore(session, 0);
  return on ? practice.starts : practice.stops;
};

const toggle = (key, [on, off]) => (session) => {
  session[key] = !session[key];
  return session[key] ? on : off;
};

function neverDies(event) {
  if (standing.has(event.npc)) event.preventDeath = true;
}

function attachSpecial(api) {
  api.onCustomEvent("combat:attack-started", attackStarted);
  api.onCombatHitRoll(sureHit);
  api.onCustomEvent("combat:hit-finalize", leaveOne);
  api.onPlayerDealtDamage(asBetweenPlayers);
  api.onCustomEvent("combat:hit-queued", hitQueued);
  api.onCustomEvent("combat:attack-finished", attackFinished);
  api.onNpcBeforeDeath(neverDies);
  api.onNpcInteraction(practice.partner, {
    "Start-practice": option(practise(true)),
    "Stop-practice": option(practise(false)),
    "Toggle prayers": option(toggle("prays", practice.prayers)),
    "Toggle movement": option(toggle("roams", practice.movement)),
  });
}

module.exports = { NAME, attachSpecial, begin, _test: { PRACTICE, armoury, threat } };
