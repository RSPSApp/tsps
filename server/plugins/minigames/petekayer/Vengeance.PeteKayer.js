/**
 * Taste Vengeance (pvptut_vengeance), as the Wiki's page, Transcript:Pete Kayer's Challenges and the client's own page
 * tell it. Six opponents, each beaten by what he does to the player: Vengeance has to be up when his heavy attack lands
 * and, from the second on but for the third, a special attack of the player's own has to land with it. After that Pete
 * offers the extended training, where Kasper fights on in three styles for as long as the player likes. The words and
 * numbers are in data/pete-kayers-challenges.json.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Completion = require("./Completion.PeteKayer");
const Guard = require("./Guard.PeteKayer");
const Talk = require("./Talk.PeteKayer");
const { withDoses } = require("../../items/ItemCopies");

const { data } = Common;
const { vengeance } = data;
const { attacks, ask, overhead } = vengeance;
const NAME = "pvptut_vengeance";
const STAGE = "pvptut_score_vengeance_stage";
const LAST = vengeance.stages.length;
/** What the scoreboard calls "Free for all": the extended training. */
const EXTENDED = LAST + 1;
const SOUTH = 6;

/** Opponent -> the session he is in. */
const sessions = new WeakMap();

const npcId = (name) => Common.core.CacheDefinitions.getNpcId(name);
const between = ([low, high]) => low + Math.floor(Math.random() * (high - low + 1));
const stageOf = (session) => vengeance.stages[session.stage - 1] ?? vengeance.extended;

function vengeanceSession(player) {
  const session = Session.sessionOf(player);
  return session?.row.name === NAME ? session : null;
}

function begin(session) {
  const { player, row } = session;
  Object.assign(session, { handsOut: withDoses(Common.core, row.items.map(([, , id]) => id)), foe: null, process, talkTo: askPete });
  Session.useSpellbook(player, vengeance.spellbook);
  session.pete = Session.spawn(session, npcId(data.arenaPete), data.arena.pete, SOUTH);
  startStage(session, 1);
  Talk.converse(session, stageOf(session).talk);
}

function startStage(session, stage) {
  session.stage = stage;
  Common.varbit(session.player, STAGE, stage);
  bringIn(session);
}

/** The stage's opponent, fresh, against a player with full hitpoints, prayer points and kit. */
function bringIn(session) {
  if (session.foe) Session.despawn(session, session.foe.npc);
  session.foe = { npc: Session.opponent(session, stageOf(session).foe, data.arena.opponent), prayer: null, falls: null, down: 0, made: 0, follows: false, landing: null };
  sessions.set(session.foe.npc, session);
  session.foe.due = session.tick + vengeance.firstTicks;
  Object.assign(session, { rebound: null, special: null, blow: null });
  recover(session);
  Guard.start(session);
}

function recover(session) {
  session.player.getCombat().reset();
  Session.refill(session.player);
  Session.giveKit(session);
}

function process(session) {
  const { foe } = session;
  Guard.fillEnergy(session.player);
  Guard.watch(session, vengeance.reaction);
  if (session.fallen) fallen(session);
  if (!session.foe || session.foe !== foe) return;
  if (foe.down > 0) {
    if (--foe.down === 0) next(session);
    return;
  }
  if (foe.falls !== null) {
    if (session.tick > foe.falls) beaten(session);
    return;
  }
  live(session);
}

/** Wiki: "If both you and your opponent die at the same time, the stage will be completed in your favour." */
function fallen(session) {
  const { player, foe } = session;
  session.fallen = false;
  player.getCombat().getHitQueue().clear();
  if (foe && (foe.falls !== null || foe.down > 0 || (stageOf(session).real && foe.npc.getHitpoints() <= 0))) return Session.refill(player);
  player.moveTo(session.area.at(data.arena.player));
  if (foe) bringIn(session);
  else recover(session);
}

function live(session) {
  const { player, foe } = session;
  const { npc } = foe;
  const stage = stageOf(session);
  npc.setPositionToFace(player.getLocation());
  if (stage.prays) Guard.pray(foe, session.prayed);
  if (stage.real) {
    if (npc.getHitpoints() <= 0) return beaten(session);
  } else keepUp(session);
  if (foe.landing) land(session);
  if (Talk.listening(session)) foe.due = Math.max(foe.due, session.tick + vengeance.firstTicks);
  else fight(session, stage);
}

/** One half of what beats him, without the other in time, is slept off. */
function keepUp(session) {
  const late = (tick) => tick !== null && session.tick - tick > vengeance.togetherTicks;
  if (late(session.rebound)) session.rebound = null;
  if (late(session.special)) session.special = null;
  const { npc } = session.foe;
  if ((session.rebound === null && session.special === null) || npc.getHitpoints() <= 0) Session.mend(npc);
}

/** What he does next: the list in turn, or his own special once a shot has hit hard. In the training he changes style as he goes. */
function upcoming({ foe }, stage) {
  if (foe.follows) return attacks[stage.follow];
  if (!stage.styles) return attacks[stage.attacks[foe.made % stage.attacks.length]];
  if (!foe.style || foe.made % stage.changeEvery === 0 && foe.changedAt !== foe.made) {
    const others = stage.styles.filter((name) => name !== foe.style);
    foe.style = others[Math.floor(Math.random() * others.length)];
    foe.changedAt = foe.made;
  }
  return attacks[foe.style];
}

function fight(session, stage) {
  const { player, foe, pete, tick } = session;
  const attack = upcoming(session, stage);
  if (attack.form) wear(foe.npc, attack.form);
  const [at, to] = [foe.npc.getLocation(), player.getLocation()];
  if (stage.dare && !Session.nextTo(session, at, to)) {
    if (tick % vengeance.dareEvery === 0) foe.npc.forceChat(stage.dare);
    foe.due = tick + vengeance.firstTicks;
    return;
  }
  if (stage.special && attack.heavy && foe.due - tick === vengeance.warnTicks) pete.forceChat(overhead.now);
  const near = !isHandToHand(attack) || Session.inReach(session, at, to);
  const step = near ? null : Session.stepTowards(session, foe.npc, (tile) => pete.getLocation().equals(tile));
  // He strikes on the tick he steps up, as the engine's own NPCs do: a tick later, a player who keeps moving is out of reach again.
  if (tick >= foe.due && (near || (step !== null && Session.inReach(session, step, to)))) strike(session, stage, attack);
}

/** The Voidwaker's damage is magic, but it has to reach. */
const isHandToHand = (attack) => attack.reach === true || attack.style === "MELEE";

function wear(npc, form) {
  if (npc.getId() !== npcId(form)) npc.setNpcTransformationId(npcId(form));
}

function strike(session, stage, attack) {
  const { player, foe, tick } = session;
  const { Animation, Graphic, Projectile } = Common.core;
  foe.npc.performAnimation(new Animation(attack.anim));
  if (attack.spot) foe.npc.performGraphic(new Graphic(attack.spot));
  if (attack.projectile) Projectile.createProjectile(foe.npc, player, attack.projectile, 41, 60, 43, 36).sendProjectile();
  const rolled = between(attack.high && Math.random() < attack.highChance ? attack.high : attack.damage);
  foe.landing = { attack, rolled };
  foe.made = foe.follows ? 0 : foe.made + 1;
  foe.follows = Boolean(stage.follow) && !attack.heavy && rolled >= vengeance.highFrom;
  const { heavy } = upcoming(session, stage);
  foe.due = tick + (heavy && !attack.heavy ? vengeance.windupTicks : attack.ticks);
  if (!attack.projectile) land(session);
}

/** A blow lands as it is made, and what was thrown a tick later. Vengeance that is up by then rebounds it. */
function land(session) {
  const { player, foe } = session;
  const { CombatFactory, Graphic } = Common.core;
  const { attack, rolled } = foe.landing;
  foe.landing = null;
  const dealt = Session.deal(player, rolled, attack.style);
  if (attack.impact) player.performGraphic(new Graphic(attack.impact));
  if (dealt <= 0 || !player.hasVengeanceReturn()) return;
  CombatFactory.handleVengeance(player, foe.npc, dealt);
  if (!attack.heavy || stageOf(session).real) return;
  session.rebound = session.tick;
  settle(session);
}

/** Vengeance has to rebound his heavy attack and, where the stage wants it, a special has to land within a few ticks of that. */
function settle(session) {
  const { foe, rebound, special } = session;
  if (rebound === null || foe.falls !== null) return;
  if (!stageOf(session).special) foe.falls = rebound;
  else if (special !== null && Math.abs(special - rebound) <= vengeance.togetherTicks) foe.falls = Math.max(rebound, special);
}

function beaten(session) {
  Session.fell(session, session.foe.npc, overhead.beaten);
  session.foe.down = vengeance.downTicks;
}

function next(session) {
  if (session.stage === EXTENDED) return bringIn(session);
  if (session.stage === LAST) return complete(session);
  startStage(session, session.stage + 1);
  Talk.converse(session, stageOf(session).talk);
}

/** Nothing follows the sixth stage until the player goes back to Pete. */
function complete(session) {
  Session.despawn(session, session.foe.npc);
  session.foe = null;
  recover(session);
  Completion.complete(session.player, NAME);
  Talk.converse(session, vengeance.won);
}

/** Pete, spoken to: he explains, lets the player go, or starts the extended training for one who has done the challenge. */
function askPete(session) {
  const { player } = session;
  const done = Common.saved(player, data.challenges[NAME].complete) > 0;
  const say = (lines) => () => Talk.converse(session, lines);
  Session.giveKit(session);
  Talk.converse(session, done ? ask.back : [], { options: [
    [ask.explain.option, say(ask.explain.lines)],
    [ask.leave.option, () => (done ? Talk.converse(session, ask.leave.lines.slice(0, 1), { then: () => Session.end(player) }) : askToLeave(session))],
    [ask.extended.option, done ? () => train(session) : say(ask.extended.notYet)],
    [ask.good.option, say(ask.good.lines)],
  ] });
}

function askToLeave(session) {
  const { lines, title, yes, no } = ask.leave;
  Talk.converse(session, lines, { title, options: [[yes, () => Session.end(session.player)], [no, () => {}]] });
}

function train(session) {
  startStage(session, EXTENDED);
  Talk.converse(session, ask.extended.starts);
}

/** What the player's attack on him is, settled before it is rolled: a special he isn't praying against. */
function attackStarted({ attacker, target }) {
  const session = attacker.isPlayer() ? vengeanceSession(attacker) : null;
  if (!session) return;
  const { foe, player } = session;
  if (foe?.npc !== target || stageOf(session).real) return void (session.blow = null);
  session.blow = { npc: target, counts: player.isSpecialActivated() && foe.prayer !== Guard.threat(player), lands: null };
}

const blowOn = (attacker, target) => {
  const blow = attacker.isPlayer() ? vengeanceSession(attacker)?.blow : null;
  return blow?.npc === target ? blow : null;
};

/** The timing is the test, not the roll. */
function sureHit(roll) {
  if (!blowOn(roll.attacker, roll.target)?.counts) return;
  roll.forceAccurate = true;
  roll.forceMaxHit = true;
}

/** Until he is beaten, what lands on him leaves a hitpoint: at none the player's own attack on him would end. */
function leaveOne({ target, hit }) {
  const session = sessions.get(target);
  if (!session || session.foe?.npc !== target || session.foe.falls !== null || stageOf(session).real) return;
  hit.setDamage(Math.min(hit.getDamage(), target.getHitpoints() - 1));
}

function hitQueued({ player, target, hit }) {
  const blow = blowOn(player, target);
  if (blow) blow.lands = Math.max(blow.lands ?? 0, hit.getDelay() + Common.core.CombatFactory.hitProcessingDelay(hit));
}

function attackFinished({ attacker }) {
  const session = attacker.isPlayer() ? vengeanceSession(attacker) : null;
  const blow = session?.blow;
  if (!blow) return;
  session.blow = null;
  if (!blow.counts || blow.lands === null) return;
  session.special = session.tick + blow.lands;
  settle(session);
}

/** The kit's rune pouch pays for this one spell. Any other still needs its runes, which the kit has none of. */
function freeVengeance(cost) {
  const { EffectSpells } = Common.core;
  if (vengeanceSession(cost.player) && cost.spell === EffectSpells.VENGEANCE) cost.items = [];
}

/** Wiki: "here the cooldown is reduced to 5 seconds". */
function shortCooldown(cooldown) {
  if (vengeanceSession(cooldown.player)) cooldown.seconds = vengeance.cooldownSeconds;
}

function attachVengeance(api) {
  api.onCustomEvent("magic:spell-cost", freeVengeance);
  api.onCustomEvent("magic:vengeance-cooldown", shortCooldown);
  api.onCustomEvent("combat:attack-started", attackStarted);
  api.onCombatHitRoll(sureHit);
  api.onCustomEvent("combat:damage-apply", leaveOne);
  api.onCustomEvent("combat:hit-queued", hitQueued);
  api.onCustomEvent("combat:attack-finished", attackFinished);
}

module.exports = { NAME, attachVengeance, begin, _test: { EXTENDED, LAST, startStage, upcoming } };
