/**
 * Monsters with a melee and a magic attack that walk up to their target and only cast from where they can't get
 * beside it: basilisk knights and the Basilisk Sentinel (docs/basilisk-knights.md) and the night beast
 * (docs/superior-slayer-monsters.md).
 */

/** The tiles a mobile covers: [minX, minY, maxX, maxY]. */
function footprint(mobile) {
  const at = mobile.getLocation();
  const size = Math.max(1, mobile.getSize?.() ?? 1);
  return [at.getX(), at.getY(), at.getX() + size - 1, at.getY() + size - 1];
}

/** Melee range: the target touches the monster's footprint along an edge (not diagonally), on its floor. */
function beside(npc, target) {
  if (npc.getLocation().getZ() !== target.getLocation().getZ()) return false;
  const [ax, ay, bx, by] = footprint(npc);
  const [cx, cy, dx, dy] = footprint(target);
  const gapX = Math.max(0, cx - bx, ax - dx);
  const gapY = Math.max(0, cy - by, ay - dy);
  return (gapX === 1 && gapY === 0) || (gapX === 0 && gapY === 1);
}

/** In melee range: beside it with that edge open, by core's melee reach (a wall between them isn't). */
function inMelee(core, npc, target) {
  if (!beside(npc, target)) return false;
  return core.CombatRange.canReach(npc, core.CombatFactory.MELEE_COMBAT, target);
}

/** Where each monster last found it couldn't step closer: { x, y, target, tx, ty }. */
const stuck = new WeakMap();

const sameTile = (location, x, y) => location.getX() === x && location.getY() === y;

/**
 * Whether the monster can't get any closer to its target, so it casts from where it stands. It can't when it can't
 * move at all (a freeze), or when its last step toward the target hit scenery. That holds while neither of them
 * moves; once one does, the monster tries again.
 */
function cannotCloseIn(core, npc, target) {
  if (!target) return false;
  // Beside it across a wall there's no closer tile to step to.
  if (beside(npc, target)) return !inMelee(core, npc, target);
  const movement = npc.getMovementQueue?.();
  if (movement && movement.getMobility?.()?.canMove?.() === false) return true;
  const at = npc.getLocation();
  const to = target.getLocation();
  if (movement?.wasRouteInvalidated?.()) {
    stuck.set(npc, { x: at.getX(), y: at.getY(), target, tx: to.getX(), ty: to.getY() });
    return true;
  }
  const last = stuck.get(npc);
  if (last && last.target === target && sameTile(at, last.x, last.y) && sameTile(to, last.tx, last.ty)) return true;
  stuck.delete(npc);
  return false;
}

module.exports = { footprint, beside, inMelee, cannotCloseIn };
