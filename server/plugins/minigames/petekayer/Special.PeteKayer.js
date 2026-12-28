/**
 * Special Attacks (pvptut_special_attack), as Transcript:Pete Kayer's Challenges, the Wiki's page and the client's own
 * tell it. Stage 1: Blink falls to a godsword special with a granite maul special straight after it. Stage 2: five
 * opponents pray against the weapon they see, so each has to be switched to and struck with in one go. Stage 3: Kevin
 * sees it a tick sooner, and has to be caught out five times. After that comes the extended training, for as long as the
 * player likes: on Kevin, with or without his prayers and his moving about, and with Vengeance on two who strike back
 * (Fighters.PeteKayer.js). A player who has done it all before can ask Pete for that straight away. The words and numbers
 * are in data/pete-kayers-challenges.json.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Completion = require("./Completion.PeteKayer");
const Fighters = require("./Fighters.PeteKayer");
const Guard = require("./Guard.PeteKayer");
const Practice = require("./Practice.PeteKayer");
const Showcase = require("./Showcase.PeteKayer");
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
const SOUTH = 6;
const CARRIED = 93;
const WEAPON_SLOT = 3;
const STEPS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

const objId = (name) => Common.core.CacheDefinitions.getObjId(name);
const npcId = (name) => Common.core.CacheDefinitions.getNpcId(name);
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
/** The extended training has a line-up of its own. */
const stageOf = (session) => special.stages[session.stage - 1] ?? practice;

function specialSession(player) {
  const session = Session.sessionOf(player);
  return session?.row.name === NAME ? session : null;
}

/** The client's list of weapons and supplies for this challenge: [inventory id, slot, item id, amount]. */
function armoury() {
  const { CacheDefinitions, ItemDefinition } = Common.core;
  return [...CacheDefinitions.getEnumValues(special.kitEnum)]
    .map(([slot, id]) => [CARRIED, Number(slot), Number(id), ItemDefinition.forId(Number(id))?.isStackable() ? special.stack : 1])
    .filter(([, , id]) => id > 0);
}

/** Stage 1 has the row's own godsword and maul. After it the whole list is carried, and nothing is wielded yet. */
function kitOf({ row, stage }) {
  if (stage === COMBO) return row.items;
  return [...row.items.filter(([inventory, slot]) => inventory !== CARRIED && slot !== WEAPON_SLOT), ...armoury()];
}

function begin(session) {
  const given = [...session.row.items, ...armoury()].map(([, , id]) => id);
  Object.assign(session, { handsOut: withDoses(Common.core, given), foes: [], process, practising: false, prays: true, roams: true, fighting: null });
  session.pete = Session.spawn(session, npcId(data.arenaPete), data.arena.pete, SOUTH);
  Showcase.begin(session);
  startStage(session, COMBO);
}

/** The stage's kit, whole again: for a new stage, and for a player who has dropped or used up some of it. */
function handKit(session) {
  Session.swapKit(session, kitOf(session));
}

function startStage(session, stage) {
  const { player } = session;
  setStage(session, stage);
  Object.assign(session, { opened: null, blow: null, briefed: false });
  player.getCombat().reset();
  Session.refill(player);
  handKit(session);
  Guard.start(session);
  session.talkTo = askPete;
  session.foes = stageOf(session).foes.map(([name, tile]) => {
    const npc = Session.opponent(session, name, tile);
    return { npc, prayer: null, falls: null, down: 0 };
  });
  if (stage === PRACTICE) openTraining(session);
  Talk.converse(session, stage === PRACTICE ? practice.opening : stageOf(session).talk);
}

/** Wiki (25 November 2026): Vengeance can be used in the extended training, "against two new NPCs". */
function openTraining(session) {
  session.talkTo = offerLeave;
  session.foes.push(...practice.fighters.entries.map((entry) => Fighters.enter(session, entry)));
  Session.useSpellbook(session.player, practice.spellbook);
}

function setStage(session, stage) {
  session.stage = stage;
  session.practice = stage === PRACTICE;
  Common.varbit(session.player, STAGE, stage);
  Practice.setScore(session, SCORE, 0);
}

function explainAgain(session) {
  handKit(session);
  Talk.repeat(session, stageOf(session).talk);
}

/** Wiki (25 November 2026): to the extended training "straight away, provided you've completed it". */
function askPete(session) {
  if (!Common.saved(session.player, data.challenges[NAME].complete)) return explainAgain(session);
  const { explain, training, leave } = data.practice.ask;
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
  if (session.fallen) giveIn(session);
  Guard.fillEnergy(session.player);
  Guard.watch(session, stageOf(session).reaction);
  if (!Talk.listening(session) && !session.briefed) {
    session.briefed = true;
    if (stageOf(session).hint) session.pete.forceChat(stageOf(session).hint);
  }
  Showcase.live(session);
  for (const foe of [...session.foes]) live(session, foe);
  if (session.foes.length === 0) startStage(session, session.stage + 1);
}

/** Struck down by Larry or Joe, the player is back to full where they stand, and he leaves off. */
function giveIn(session) {
  if (session.fighting) session.player.getCombat().reset();
  Fighters.letGo(session);
  Session.recover(session);
}

function live(session, foe) {
  const { npc } = foe;
  if (foe.blows) return Fighters.live(session, foe);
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
  Guard.pray(foe, session.stage !== PRACTICE || (session.practising && session.prays) ? session.prayed : null);
}

function roam(session, npc) {
  const { everyTicks, tiles } = practice.roam;
  if (!session.practising || !session.roams || session.tick % everyTicks !== 0) return;
  const at = npc.getLocation().clone();
  const home = session.area.at(practice.foes[0][1]);
  const isTaken = Fighters.taken(session, npc, session.player);
  const step = pickOne(STEPS.filter(([dx, dy]) => {
    const to = at.transform(dx, dy);
    return Session.free(session, at, dx, dy) && to.isWithinDistance(home, tiles) && !isTaken(to);
  }));
  npc.getMovementQueue().reset();
  if (step) npc.getMovementQueue().walkStep(step[0], step[1]);
}

/** Every hit of the blow that beat him has landed: he falls, whatever they came to. */
function fall(session, foe) {
  Session.fell(session, foe.npc, session.stage === COMBO ? overhead.beaten : pickOne(overhead.farewells));
  foe.down = special.downTicks;
  if (session.stage === SWITCH) Practice.setScore(session, SCORE, session.score + 1);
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
  if (foe) Fighters.attacked(session, foe);
  session.blow = foe && !foe.blows ? { foe, prayer: foe.prayer, left: foe.npc.getHitpoints() - 1, lands: null, ...judge(session, foe) } : null;
}

function judge(session, foe) {
  const { player, stage } = session;
  const isSpecial = player.isSpecialActivated();
  if (stage !== COMBO) {
    const wins = isSpecial && foe.prayer !== Guard.threat(player);
    return { isSpecial, wins, sure: wins && stage !== PRACTICE };
  }
  const [opener, finisher] = special.combo.map(objId);
  const opens = isSpecial && Guard.weaponOf(player) === opener;
  const wins = isSpecial && Guard.weaponOf(player) === finisher && session.opened !== null;
  return { isSpecial, opens, wins, sure: opens || wins };
}

/** A blow that did what the stage asks for hits: the timing is the test, not the roll. A few specials still roll how hard. */
function sureHit(roll) {
  const blow = roll.attacker.isPlayer() ? specialSession(roll.attacker)?.blow : null;
  if (!blow?.sure || blow.foe.npc !== roll.target) return;
  roll.forceAccurate = true;
  roll.forceMaxHit = true;
}

/**
 * Only the blow that beats an opponent takes his last hitpoint: at none he couldn't be attacked again. Larry and Joe have
 * no such `blow`, so any beats them.
 */
function leaveOne({ attacker, target, damage }) {
  const blow = attacker.isPlayer() ? specialSession(attacker)?.blow : null;
  if (!blow || blow.wins || blow.foe.npc !== target) return;
  damage.setDamage(Math.min(damage.getDamage(), blow.left));
  blow.left -= damage.getDamage();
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
  Practice.setScore(session, SCORE, session.score + 1);
  if (session.score < goal) return session.pete.forceChat(caught[session.score - 1]);
  complete(session);
}

/** Kevin stays, as the one the cache has for the extended training. */
function complete(session) {
  Completion.complete(session.player, NAME);
  setStage(session, PRACTICE);
  session.foes[0].npc.setNpcTransformationId(npcId(practice.foes[0][0]));
  openTraining(session);
  Talk.converse(session, special.won);
}

function offerLeave(session) {
  Practice.offerLeave(session, handKit);
}

/** Counted while he has a prayer up: specials in a row that got past it. */
function scorePractice(session, { isSpecial, wins, prayer }) {
  if (isSpecial && prayer !== null) Practice.setScore(session, SCORE, wins ? session.score + 1 : 0, BEST);
}

const practise = (on) => (session) => {
  session.practising = on;
  Practice.setScore(session, SCORE, 0);
  return on ? practice.starts : practice.stops;
};

const toggle = (key, [on, off]) => (session) => {
  session[key] = !session[key];
  return session[key] ? on : off;
};

const inTraining = (player) => specialSession(player)?.stage === PRACTICE;

/** The kit's rune pouch pays for Vengeance in the extended training, as Last Man Standing's does: as long as it is carried. */
function freeVengeance(cost) {
  if (cost.spell !== Common.core.EffectSpells.VENGEANCE || !inTraining(cost.player)) return;
  if (cost.player.getInventory().contains(objId(practice.runePouch))) cost.items = [];
}

function attachSpecial(api) {
  api.onCustomEvent("magic:spell-cost", freeVengeance);
  api.onCustomEvent("combat:attack-started", attackStarted);
  api.onCombatHitRoll(sureHit);
  api.onCustomEvent("combat:hit-finalize", leaveOne);
  api.onCustomEvent("combat:hit-queued", hitQueued);
  api.onCustomEvent("combat:attack-finished", attackFinished);
  api.onNpcInteraction(practice.partner, {
    "Start-practice": Practice.option(NAME, practise(true)),
    "Stop-practice": Practice.option(NAME, practise(false)),
    "Toggle prayers": Practice.option(NAME, toggle("prays", practice.prayers)),
    "Toggle movement": Practice.option(NAME, toggle("roams", practice.movement)),
  });
}

module.exports = { NAME, attachSpecial, begin, _test: { PRACTICE, armoury, threat: Guard.threat } };
