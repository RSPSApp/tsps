/**
 * Power of Freezes (pvptut_freeze), as Transcript:Pete Kayer's Challenges and the client's own page tell it. Stage 1:
 * freeze the partner and stay under him. Stage 2: freeze him and stay out of his sight behind the tree, while he plants
 * seeds to step east or west. Stage 3: the same with two of them, both frozen. A player who falls starts the stage
 * over. The partners only use ranged. The words and numbers are in data/pete-kayers-challenges.json.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Completion = require("./Completion.PeteKayer");
const Talk = require("./Talk.PeteKayer");

const { data } = Common;
const { freeze } = data;
const { overhead } = freeze;
const NAME = "pvptut_freeze";
const STAGE = "pvptut_score_freeze_stage";
const SOUTH = 6;
/** Wiki: a freeze ends once the two are more than ten tiles apart. */
const FREEZE_RANGE = 10;
const SCENERY = 10;

const frozen = (npc) => npc.getTimers().has(Common.core.TimerKey.FREEZE);
const stageOf = (session) => freeze.stages[session.stage - 1];
const sameTile = (a, b) => a.getLocation().equals(b.getLocation());

function begin(session) {
  const { player } = session;
  const { CacheDefinitions, MagicSpellbook } = Common.core;
  Object.assign(session, { partners: [], flowers: [], hidden: 0, process });
  Session.giveKit(session);
  session.area.multi = true; // Pete: "draw them together", then "freeze them both"
  player.setSpellbook(MagicSpellbook.ANCIENT);
  player.getPacketSender().sendTabInterface(6, MagicSpellbook.ANCIENT.getInterfaceId());
  session.pete = Session.spawn(session, CacheDefinitions.getNpcId(data.arenaPete), data.arena.pete, SOUTH);
  startStage(session, 1);
  Talk.converse(session, stageOf(session).talk);
}

function startStage(session, stage) {
  session.stage = stage;
  session.hidden = 0;
  session.talkTo = explainAgain;
  Common.varbit(session.player, STAGE, stage);
  session.partners = stageOf(session).partners.map((tile) => {
    const npc = Session.spawn(session, Common.core.CacheDefinitions.getNpcId(freeze.partner), tile, SOUTH);
    npc.setFlag("combat:no-retaliate", true);
    return { npc, clock: 0, step: null, to: null, wasHeld: false, wasUnder: false };
  });
}

function explainAgain(session) {
  Talk.repeat(session, stageOf(session).talk);
}

function clearStage(session) {
  for (const { npc } of session.partners) Session.despawn(session, npc);
  for (const flower of session.flowers) Common.core.ObjectManager.deregister(flower, true);
  session.partners = [];
  session.flowers = [];
}

function process(session) {
  if (session.fallen) return startOver(session);
  for (const { npc } of session.partners) Session.mend(npc);
  if (Talk.listening(session)) return;
  for (const partner of session.partners) act(session, partner);
  session.hidden = session.partners.every((partner) => held(partner) && escaped(session, partner)) ? session.hidden + 1 : 0;
  if (session.hidden === 0) return;
  if (session.hidden > freeze.hideTicks) finishStage(session);
  else if (!stageOf(session).under) session.pete.forceChat(overhead.count[session.hidden - 1]);
}

/** Still frozen, a step taken over a seed included. */
const held = (partner) => partner.step !== null || frozen(partner.npc);

/** Where the stage wants the player: under him, or out of his sight. */
function escaped(session, { npc }) {
  if (stageOf(session).under) return sameTile(npc, session.player);
  return !sameTile(npc, session.player) && !sees(session, npc);
}

const sees = ({ player }, npc) => Common.core.RegionManager.canProjectileAttackTarget(npc, player);

function act(session, partner) {
  const { npc } = partner;
  const { player } = session;
  partner.clock++;
  partner.to = null;
  if (partner.step !== null) refreeze(partner);
  watch(session, partner);
  npc.setPositionToFace(player.getLocation());
  if (sees(session, npc) && !sameTile(npc, player)) {
    if (partner.clock % freeze.attack.everyTicks === 0) shoot(session, npc);
  } else if (!frozen(npc)) approach(session, partner);
  if (frozen(npc) && stageOf(session).seeds && partner.clock % freeze.seedEveryTicks === 0) plant(session, partner);
}

/** Ends a freeze that is too far away, and says what changed: frozen, loose again, or the player under him too soon. */
function watch(session, partner) {
  const { npc } = partner;
  const { player, pete } = session;
  const { under, seeds } = stageOf(session);
  const isHeld = held(partner);
  const isUnder = sameTile(npc, player);
  if (isHeld && !npc.getLocation().isWithinDistance(player.getLocation(), FREEZE_RANGE)) {
    npc.getTimers().cancel(Common.core.TimerKey.FREEZE);
    npc.forceChat(overhead.tooFar);
    player.sendMessage(freeze.tooFarMessage);
  } else if (isHeld && !partner.wasHeld) {
    if (under) pete.forceChat(overhead.frozen);
    else if (seeds && onFlowers(session, npc)) pete.forceChat(overhead.onFlowers);
  } else if (!isHeld && partner.wasHeld) npc.forceChat(overhead.unfrozen);
  else if (!isHeld && under && isUnder && !partner.wasUnder) pete.forceChat(overhead.notFrozen);
  partner.wasHeld = held(partner);
  partner.wasUnder = isUnder;
}

function shoot({ player }, npc) {
  const { Animation, Projectile } = Common.core;
  npc.performAnimation(new Animation(freeze.attack.anim));
  Projectile.createProjectile(npc, player, freeze.attack.projectile, 41, 60, 43, 36).sendProjectile();
  Session.hit(player, freeze.attack);
}

/** Whether nothing stands in the way of one step. */
function free({ area }, at, dx, dy) {
  return Common.core.RegionManager.canMove(at.getX(), at.getY(), at.getX() + dx, at.getY() + dy, at.getZ(), 1, 1, area);
}

/** One tile nearer. Something straight ahead of him, like the tree, is passed on whichever side is open. */
function approach(session, partner) {
  const { npc } = partner;
  const at = npc.getLocation().clone();
  const dx = Math.sign(session.player.getLocation().getX() - at.getX());
  const dy = Math.sign(session.player.getLocation().getY() - at.getY());
  const past = dy === 0 ? [[0, 1], [0, -1]] : dx === 0 ? [[1, 0], [-1, 0]] : [];
  const step = [[dx, dy], [dx, 0], [0, dy], ...past].find(([x, y]) => (x || y) && free(session, at, x, y));
  if (!step) return;
  partner.to = at.transform(step[0], step[1]);
  npc.getMovementQueue().walkStep(step[0], step[1]);
}

const onFlowers = ({ flowers }, npc) => flowers.some((flower) => flower.getLocation().equals(npc.getLocation()));

/** Whether Pete or a partner is on that tile, or a partner is stepping onto it: he would block the step. */
function taken({ partners, pete }, tile) {
  return pete.getLocation().equals(tile) || partners.some(({ npc, to }) => npc.getLocation().equals(tile) || to?.equals(tile) === true);
}

/** Wiki: he plants a seed and moves east or west; it can't go on flowers already there. The freeze is lifted for that step alone. */
function plant(session, partner) {
  const { npc } = partner;
  const { GameObject, ObjectIdentifiers, ObjectManager, TimerKey } = Common.core;
  if (onFlowers(session, npc)) return;
  const at = npc.getLocation().clone();
  const dx = (Math.random() < 0.5 ? [1, -1] : [-1, 1]).find((x) => free(session, at, x, 0) && !taken(session, at.transform(x, 0)));
  if (dx === undefined) return;
  const flower = new GameObject(ObjectIdentifiers[freeze.flower], at, SCENERY, 0, session.area);
  ObjectManager.register(flower, true);
  session.flowers.push(flower);
  partner.to = at.transform(dx, 0);
  partner.step = npc.getTimers().timers().get(TimerKey.FREEZE).ticks();
  npc.getTimers().cancel(TimerKey.FREEZE);
  npc.getMovementQueue().walkStep(dx, 0);
  npc.forceChat(overhead.planted);
  session.pete.forceChat(overhead.planting);
}

function refreeze(partner) {
  const left = partner.step - 1;
  partner.step = null;
  if (left > 0) partner.npc.getTimers().registers(Common.core.TimerKey.FREEZE, left);
}

function finishStage(session) {
  recover(session);
  session.hidden = 0;
  if (session.stage === freeze.stages.length) return complete(session);
  clearStage(session);
  startStage(session, session.stage + 1);
  Talk.converse(session, stageOf(session).talk);
}

/** Nothing follows the third stage until the player goes back to Pete. Its partners stay long enough to be heard. */
function complete(session) {
  Completion.complete(session.player, NAME);
  session.process = partnersLeave;
  session.leavesAt = session.tick + freeze.staysTicks;
  session.talkTo = offerAgain;
  Talk.converse(session, freeze.won);
}

function partnersLeave(session) {
  for (const { npc } of session.partners) Session.mend(npc);
  if (session.tick < session.leavesAt) return;
  clearStage(session);
  session.process = null;
}

function offerAgain(session) {
  const { replay, leave } = freeze.again;
  Talk.converse(session, [], { options: [[replay, () => playAgain(session)], [leave, () => Session.end(session.player)]] });
}

function playAgain(session) {
  session.process = process;
  clearStage(session);
  recover(session);
  startStage(session, freeze.stages.length);
}

/** Between stages: full hitpoints, prayer points and kit, and no arrow still on its way. */
function recover(session) {
  const { player } = session;
  player.getCombat().reset();
  player.getCombat().getHitQueue().clear();
  Session.refill(player);
  Session.giveKit(session);
}

function startOver(session) {
  session.fallen = false;
  clearStage(session);
  session.player.moveTo(session.area.at(data.arena.player));
  recover(session);
  startStage(session, session.stage);
  session.pete.forceChat(stageOf(session).fallen);
}

module.exports = { NAME, begin, _test: { process, held, escaped } };
