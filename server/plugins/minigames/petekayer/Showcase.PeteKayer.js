/**
 * The six who practise around the arena of Special Attacks (pvptut_sa_npc_showcase_1 to _6), whom Pete says to mimic.
 * The Wiki has a page for each that tells what they use on whom; each move looks as when a player makes it, with the
 * weapon in hand, but makes no sound. Where the three pairs stand, how often they go at it and what their hits come to
 * are ours. They are no opponents: the cache gives them one option, Hide, which takes one away for this attempt.
 */
const DarkBow = require("../../combat/specials/DarkBow.SpecialAttack");
const DragonThrownaxe = require("../../combat/specials/DragonThrownaxe.SpecialAttack");
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");

const { pairs, names, moves, turnTicks, readyAt, weaponSlot } = Common.data.special.showcase;
/** The two moves that send something through the air: the weapons' own files show those. */
const shots = {
  darkBow: { shoot: (npc, target) => DarkBow.showDescent(Common.core, npc, target, Common.core.Ammunition.DRAGON_ARROW) },
  thrownaxe: {
    shoot: (npc, target) => DragonThrownaxe.showThrow(Common.core, npc, target),
    impact: (target) => DragonThrownaxe.showImpact(Common.core, target),
  },
};

function begin(session) {
  const npcId = (name) => Common.core.CacheDefinitions.getNpcId(name);
  session.showcase = pairs.map((pair) => pair.map(({ npc, tile, combination }) => ({ npc: Session.spawn(session, npcId(npc), tile), combination })));
  session.showcase.forEach(ready);
}

/**
 * The two of a pair take turns, each with the whole combination, once the challenge has gone on for the length of one.
 * Nobody goes on alone when the other is hidden.
 */
function live(session) {
  const [turn, inTurn] = [Math.floor(session.tick / turnTicks), session.tick % turnTicks];
  if (turn === 0) return;
  for (const pair of session.showcase) {
    if (!pair.every(({ npc }) => session.npcs.has(npc))) continue;
    if (inTurn === readyAt) ready(pair);
    const [striker, struck] = turn % 2 === 1 ? pair : [...pair].reverse();
    for (const [at, name, weapon] of striker.combination) {
      const move = { ...moves[name], ...shots[name] };
      if (inTurn === at) show(striker.npc, struck.npc, move, weapon);
      if (inTurn === at + move.lands) land(struck.npc, move);
    }
  }
}

/** Facing each other and at rest. */
function ready(pair) {
  const [one, other] = pair.map(({ npc }) => npc);
  one.setPositionToFace(other.getLocation());
  other.setPositionToFace(one.getLocation());
  pair.forEach(rest);
}

/** Whole again, and with what the cache gives them in hand. */
function rest({ npc }) {
  Session.mend(npc);
  npc.setModelCustomisation(null);
}

function show(npc, target, { anim, spot, shoot }, weapon) {
  const { Animation, Graphic } = Common.core;
  npc.setModelCustomisation([{ slot: weaponSlot, modelId: weapon }]);
  if (shoot) return void shoot(npc, target);
  npc.performAnimation(new Animation(anim));
  if (spot) npc.performGraphic(Graphic.atHeight(...spot));
}

function land(npc, { hits, impact }) {
  const { HitDamage, HitMask } = Common.core;
  impact?.(npc);
  npc.getCombat().getHitQueue().addPendingDamage(hits.map((most) => {
    const damage = Math.floor(Math.random() * (most + 1));
    return new HitDamage(damage, damage ? HitMask.RED : HitMask.BLUE);
  }));
}

/** Wiki: any of them "may be hidden using the left-click 'Hide' option". */
function hide({ player, npc }) {
  const session = Session.sessionOf(player);
  const pair = session?.showcase?.find((two) => two.some((one) => one.npc === npc));
  if (!pair) return false;
  Session.despawn(session, npc);
  pair.filter((one) => one.npc !== npc).forEach(rest);
  return true;
}

function attachShowcase(api) {
  api.onNpcsInteraction(names, { Hide: hide });
}

module.exports = { attachShowcase, begin, live };
