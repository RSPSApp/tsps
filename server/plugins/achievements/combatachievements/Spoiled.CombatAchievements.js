/**
 * For tasks that hold only while nobody is hit ("without it hitting anyone", "which has not dealt
 * damage to anyone"). What breaks one is kept on the monster, not per player: it counts whoever was
 * hit, before or after this player joined in. It lasts as long as the monster does (a respawn is a new
 * NPC), or until someone attacks it at full health more than FORGET_TICKS after the last of them: a
 * mishap in a fight somebody gave up is not part of the next one.
 */
const FORGET_TICKS = 100;

/** npc -> the tick it was last spoiled. */
const spoiledAt = new WeakMap();

let core;

/** Judged as its killing hit lands, like KillingHit: what is still in the air as it dies doesn't count. */
function spoil(npc) {
  if (npc.getHitpoints() <= 0) return;
  spoiledAt.set(npc, core.World.getProcessCycle());
}

function attacked({ target }) {
  const at = spoiledAt.get(target);
  if (at === undefined || target.getHitpoints() < target.getMaxHitpoints()) return;
  if (core.World.getProcessCycle() - at > FORGET_TICKS) spoiledAt.delete(target);
}

module.exports = function attachSpoiled(api) {
  core = api.core;
  api.onPlayerDealtDamage(attacked);
};

Object.assign(module.exports, { spoil, isSpoiled: (npc) => spoiledAt.has(npc), FORGET_TICKS });
