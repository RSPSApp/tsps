/**
 * Power of Freezes (pvptut_freeze). The client's page: "Use a binding spell on your opponent to stop them from moving",
 * then break their line of sight behind an obstacle, or stand under them. Wiki: three stages. One partner; then one who
 * plants seeds to step east or west while frozen; then two, who both have to be frozen. Out of reach for a count of three
 * ends a stage, and a player who falls starts it over. The partners only use ranged.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Completion = require("./Completion.PeteKayer");

const { data } = Common;
const { freeze } = data;
const NAME = "pvptut_freeze";
const STAGE = "pvptut_score_freeze_stage";
const SOUTH = 6;
/** Wiki: a freeze ends once the two are more than ten tiles apart. */
const FREEZE_RANGE = 10;
const EAST_OR_WEST = [1, -1];
const SCENERY = 10;

const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const frozen = (npc) => npc.getTimers().has(Common.core.TimerKey.FREEZE);

function begin(session) {
  const { player } = session;
  const { MagicSpellbook } = Common.core;
  Object.assign(session, { partners: [], flowers: [], hidden: 0, rest: 0, process, onEnd: ({ player: gone }) => Completion.claim(gone) });
  Session.giveKit(session);
  player.setSpellbook(MagicSpellbook.ANCIENT);
  player.getPacketSender().sendTabInterface(6, MagicSpellbook.ANCIENT.getInterfaceId());
  place(session, Common.core.CacheDefinitions.getLocId(freeze.tree.loc), session.area.at(freeze.tree.at));
  Session.spawn(session, Common.core.CacheDefinitions.getNpcId(data.arenaPete), data.arena.pete, SOUTH);
  startStage(session, 1);
}

/** Scenery in this copy of the arena; it goes when the copy does. */
function place(session, id, tile) {
  const { GameObject, ObjectManager } = Common.core;
  const object = new GameObject(id, tile, SCENERY, 0, session.area);
  ObjectManager.register(object, true);
  return object;
}

function startStage(session, stage) {
  session.stage = stage;
  session.hidden = 0;
  Common.varbit(session.player, STAGE, stage);
  session.partners = freeze.stages[stage - 1].partners.map((tile) => {
    const npc = Session.spawn(session, Common.core.CacheDefinitions.getNpcId(freeze.partner), tile, SOUTH);
    npc.setFlag("combat:no-retaliate", true);
    return { npc, clock: 0, step: null };
  });
}

function clearStage(session) {
  for (const { npc } of session.partners) Session.despawn(session, npc);
  for (const flower of session.flowers) Common.core.ObjectManager.deregister(flower, true);
  session.partners = [];
  session.flowers = [];
}

function process(session) {
  if (session.fallen) return startOver(session);
  if (session.rest > 0) {
    if (--session.rest === 0) startStage(session, session.stage + 1);
    return;
  }
  for (const partner of session.partners) act(session, partner);
  session.hidden = session.partners.every((partner) => held(partner) && !reaches(session, partner)) ? session.hidden + 1 : 0;
  if (session.hidden === 0) return;
  if (session.hidden <= freeze.hideTicks) session.player.forceChat(String(freeze.hideTicks + 1 - session.hidden));
  else finishStage(session);
}

/** Still frozen, a step taken over a seed included. */
const held = (partner) => partner.step !== null || frozen(partner.npc);

/** He sees the player and isn't stood on. */
function reaches({ player }, { npc }) {
  return !npc.getLocation().equals(player.getLocation()) && Common.core.RegionManager.canProjectileAttackTarget(npc, player);
}

function act(session, partner) {
  const { npc } = partner;
  const { player } = session;
  partner.clock++;
  if (partner.step !== null) refreeze(partner);
  if (frozen(npc) && !npc.getLocation().isWithinDistance(player.getLocation(), FREEZE_RANGE)) npc.getTimers().cancel(Common.core.TimerKey.FREEZE);
  npc.setPositionToFace(player.getLocation());
  if (reaches(session, partner)) {
    if (partner.clock % freeze.attack.everyTicks === 0) shoot(session, npc);
  } else if (!frozen(npc)) approach(session, npc);
  if (frozen(npc) && freeze.stages[session.stage - 1].seeds && partner.clock % freeze.seedEveryTicks === 0) plant(session, partner);
}

function shoot({ player }, npc) {
  const { Animation, HitDamage, HitMask, Projectile } = Common.core;
  npc.performAnimation(new Animation(freeze.attack.anim));
  Projectile.createProjectile(npc, player, freeze.attack.projectile, 41, 60, 43, 36).sendProjectile();
  const damage = randomInt(0, freeze.attack.maxHit);
  player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage ? HitMask.RED : HitMask.BLUE)]);
}

const free = (session, from, to) => Common.core.RegionManager.canMove(from, to, 1, 1, session.area);

/** One tile nearer: straight at the player, or along whichever side is open. */
function approach({ area, player }, npc) {
  const at = npc.getLocation();
  const dx = Math.sign(player.getLocation().getX() - at.getX());
  const dy = Math.sign(player.getLocation().getY() - at.getY());
  const step = [[dx, dy], [dx, 0], [0, dy], [1, 0], [-1, 0]].find(([x, y]) => (x || y) && free({ area }, at, at.transform(x, y)));
  if (step) npc.getMovementQueue().walkStep(step[0], step[1]);
}

/** Wiki: he plants a seed and moves east or west; it can't go on flowers already there. The freeze is lifted for that step alone. */
function plant(session, partner) {
  const { npc } = partner;
  const { ObjectIdentifiers, TimerKey } = Common.core;
  const at = npc.getLocation().clone();
  if (session.flowers.some((flower) => flower.getLocation().equals(at))) return;
  const dx = EAST_OR_WEST.find((x) => free(session, at, at.transform(x, 0)));
  if (dx === undefined) return;
  session.flowers.push(place(session, ObjectIdentifiers[freeze.flower], at));
  partner.step = npc.getTimers().timers().get(TimerKey.FREEZE).ticks();
  npc.getTimers().cancel(TimerKey.FREEZE);
  npc.getMovementQueue().walkStep(dx, 0);
}

function refreeze(partner) {
  const left = partner.step - 1;
  partner.step = null;
  if (left > 0) partner.npc.getTimers().registers(Common.core.TimerKey.FREEZE, left);
}

function finishStage(session) {
  clearStage(session);
  session.hidden = 0;
  if (session.stage === freeze.stages.length) return complete(session);
  recover(session);
  session.rest = freeze.restTicks;
}

/** Nothing follows the third stage: the player leaves through Pete, or starts it again by coming back. */
function complete(session) {
  Completion.complete(session.player, NAME);
  session.process = null;
}

function recover(session) {
  const { player } = session;
  player.getSkillManager().setCurrentLevel(Common.core.Skill.HITPOINTS, player.getSkillManager().getMaxLevel(Common.core.Skill.HITPOINTS), true);
  Session.giveKit(session);
}

function startOver(session) {
  const { player } = session;
  session.fallen = false;
  clearStage(session);
  player.getCombat().reset();
  player.getCombat().getHitQueue().clear();
  player.moveTo(session.area.at(data.arena.player));
  recover(session);
  startStage(session, session.stage);
}

module.exports = { NAME, begin, _test: { process, held, reaches } };
