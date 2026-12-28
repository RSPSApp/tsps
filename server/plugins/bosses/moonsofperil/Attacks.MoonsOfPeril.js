/**
 * A Moon's standard attack (docs/moons-of-peril.md), once every 6 ticks while a glyph is up: the
 * combo animation, its sounds a tick before, then three typeless hits a tick apart for each
 * fighter, max 4, 8 and 20, rolled against slash defence with +100 accuracy; once one misses the
 * rest miss, and protection prayers do nothing (Wiki).
 * - Each accurate hit adds the Moon's curse stacks (2, 4, 10; capture) and the first sends its
 *   spam message ("The Blood Moon pierces your defence and saps your vitality!").
 * - The Blood Moon heals 1x the first hit, 2x the second and 30-50 from the third (Wiki).
 * - On the attack's tick and each of the two after it, the Moon loses a hundredth of its health
 *   (at least 1) of its own, with no hitsplat (captured on all three Moons).
 * - Off the glyph (burn): every 2 ticks, 1, 1, 2, 2, 4, 4, 8, 8, then 16 each time, with the
 *   curse's stacks, whether or not the Moon is attacking; meanwhile the Moon's hits and its own
 *   loss of health pass that fighter by. League worlds only (no normal-world recording stands off
 *   the glyph): rsprox 3276 (rev 234) ticks 29921, 30010, 30053, 30055, 30065, 30210 and 30221 burn
 *   1, 1, 2, 2, 4, 4, 8 through two Blood Rains (30208's extra 4 is unexplained), rsprox 1104
 *   (rev 237) ticks 24414/24416 and 24415-24418 (hits and loss pass by). The cap of 16 is the
 *   Wiki's ("1 damage per tick ... double up to 16"); Blue's +2 cold is only in a local rev-243
 *   recording that is not in the archive. Every recorded fight's first burn is 1; when (if ever)
 *   the count resets within a fight is not recorded, so it keeps for the fight.
 */
const Common = require("./Common.MoonsOfPeril");
const Curses = require("./Curses.MoonsOfPeril");

const styleMethods = { method: null };

function meleeMethod() {
  if (styleMethods.method) return styleMethods.method;
  const { CombatMethod, CombatType } = Common.core;
  styleMethods.method = new (class extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    hits() {
      return [];
    }
  })();
  return styleMethods.method;
}

/** One rolled hit from the Moon on the player, landing now. Returns { damage, accurate }. */
function strike(npc, player, maxHit) {
  const { PendingHit, CombatFactory, World } = Common.core;
  const hit = new PendingHit(npc, player, meleeMethod(), { delay: 0, rollAccuracy: true });
  CombatFactory.applyStyleDamage(hit, maxHit, { bypassProtectionPrayer: true });
  const accurate = hit.isAccurate() && hit.getTotalDamage() > 0;
  player.getCombat().getHitQueue().addPendingHit(hit, World.getProcessCycle());
  return { damage: hit.getTotalDamage(), accurate };
}

/** A missed hit: the block hitsplat, nothing rolled. */
function miss(player) {
  const { HitDamage, HitMask } = Common.core;
  player.getCombat().getHitQueue().addPendingDamage([new HitDamage(0, HitMask.BLUE).markAttack()]);
}

/** The attack's sounds, a tick before it (capture). */
function warn(fight) {
  if (!fight.killed) Common.sounds(fight.player, fight.arena.spec.attack.sounds);
}

/** The Moon attacks: its animation once, then each fighter's three hits. */
function attack(arena) {
  if (!arena.npc?.isRegistered?.()) return;
  Common.animate(arena.npc, arena.spec.attack.anim);
  const focus = arena.focus();
  for (const fight of arena.fights.values()) {
    if (fight.killed || fight.ended || !Common.alive(fight.player)) continue;
    // The attack's glyph is the one the burn watches, once the fighter has one (arm).
    if (fight.lastFocus != null) setLastFocus(fight, focus);
    series(fight, focus);
  }
}

function setLastFocus(fight, focus) {
  fight.lastFocus = focus;
  Common.varbit(fight.player, "lastFocus", focus);
}

/**
 * When a fighter without a glyph to stand on is given one; before that, nothing burns.
 * - Out of a special: 3 ticks before the glyph's first attack, but never before its own first 3
 *   ticks, so at the attack itself when that is at 3. rsprox 1104 (Blood) ticks 24406/24409 and
 *   24562/24565 and rsprox 1693 (rev 226, normal world) ticks 2954/2957: focus, then last_focus
 *   with the attack 3 ticks later; Blue's glyph after Frost Storm (attack at 15): rsprox 1693
 *   ticks 2663/2675, attack 2678; Eclipse's after its clones (attack at 8): rsprox 1104 ticks
 *   25462/25467 and rsprox 1693 ticks 3241/3246, attacks 25470 and 3249.
 * - Just walked in, mid-glyph: on the next glyph's first tick, 3 before its attack, given the glyph
 *   that is going out; the attack then moves it on (rsprox 3276 ticks 30559-30574: in at 30559,
 *   last_focus 1 at 30571 as focus goes 1 to 2, then 2 with the attack at 30574).
 */
function armAt(arena, { segment, index }) {
  const first = segment.attacks?.[0];
  if (first == null) return null;
  return previous(arena, index).special ? Math.max(Math.min(first, 3), first - 3) : Math.max(0, first - 3);
}

function previous(arena, index) {
  return arena.segments[(index + arena.segments.length - 1) % arena.segments.length];
}

function armFocus(arena, { segment, index }) {
  const before = previous(arena, index);
  return before.special ? segment.focus : before.focus;
}

function arm(arena, where) {
  if (where.offset !== armAt(arena, where)) return;
  for (const fight of arena.fights.values()) {
    if (fight.lastFocus == null && !fight.killed && !fight.ended) setLastFocus(fight, armFocus(arena, where));
  }
}

/** A glyph to stand on (1-3, 5-7); 0 and 4 are the specials' moons. */
const isGlyph = (focus) => focus != null && focus !== 0 && focus !== 4 && Common.data.glyphs[focus] != null;

/** Whether the fighter stands off glyph `focus` (the one an attack was aimed at). */
function offGlyph(fight, focus) {
  return isGlyph(focus) && !Common.onGlyph(fight.moon, focus, fight.player.getLocation());
}

/**
 * Whether an armed fighter is burning: off the lit glyph, and off the glyph of their last attack
 * too. So the newly lit glyph is safe from its first tick (rsprox 1104 ticks 24418-24420: on glyph
 * 2 from the tick it lit, last_focus still 1, no burn), and so is the old one until the new glyph's
 * first attack moves last_focus (rsprox 3276 ticks 30007-30010 and 30218-30221, rsprox 1104 ticks
 * 24430-24432: on the old glyph or stepping over, no burn until that attack).
 */
function burning(fight) {
  if (fight.lastFocus == null) return false;
  const lit = fight.arena.focus();
  const at = fight.player.getLocation();
  if (!isGlyph(lit) || Common.onGlyph(fight.moon, lit, at)) return false;
  return !(isGlyph(fight.lastFocus) && Common.onGlyph(fight.moon, fight.lastFocus, at));
}

/**
 * Each tick, after the tick's attack (which moves last_focus): a fighter off their glyph burns,
 * then every 2 ticks while they stay off; back on it, the next step off burns at once. The tick's
 * task runs before players move, so this reads where the last tick left them (rsprox 1104: off at
 * 24413, burnt at 24414). A fighter still on the old glyph burns on the new glyph's
 * attack tick itself (rsprox 3276 ticks 30010 and 30221, 29921: last_focus, the attack and a burn
 * on one tick). Arming with no attack that tick runs after this (Cycle.process), so a fighter given
 * a glyph then first burns the tick after (the rev-243 local recording's 185/186 and 396/397).
 */
function burn(fight, { segment }) {
  if (fight.ended || fight.killed || fight.special || segment.special || !Common.alive(fight.player) || !burning(fight)) {
    fight.burnWait = 0;
    return;
  }
  if (fight.burnWait > 0) {
    fight.burnWait--;
    return;
  }
  const { first, max, every, repeats, stacks } = Common.data.attack.offGlyph;
  const amount = Math.min(max, first * 2 ** Math.floor(fight.burns / repeats));
  fight.burns++;
  fight.burnWait = every - 1;
  const dealt = fight.hurt(amount);
  Curses.add(fight, stacks[fight.moon] ?? stacks.default);
  if (fight.moon === "blood" && dealt > 0) fight.heal(dealt);
}

function series(fight, focus) {
  const { maxHits } = Common.data.attack;
  const state = { landing: true, first: true, thirdHitBlocked: false };
  chip(fight, focus);
  maxHits.forEach((maxHit, index) => {
    // One chip for each hit, a tick before it lands (the first went with the attack itself).
    if (index > 0) Common.later(index, () => chip(fight, focus));
    Common.later(index + 1, () => landHit(fight, focus, index, maxHit, state));
  });
}

/** The Moon's own loss of health, no hitsplat; none while the fighter is off the glyph (recording). */
function chip(fight, focus) {
  if (fight.ended || fight.killed || offGlyph(fight, focus)) return;
  fight.selfDamage(Math.max(1, Math.floor(fight.hp / Common.data.selfDamage.divisor)));
}

function landHit(fight, focus, index, maxHit, state) {
  const { player, arena } = fight;
  if (fight.ended || fight.killed || !Common.alive(player) || !arena.fights.has(player)) return;
  // Wiki strategy: a step under Blood Moon during the combo avoids the final
  // attack as well as its heal. Off-glyph burn remains a separate mechanic.
  if (fight.moon === "blood" && underMoon(fight)) state.thirdHitBlocked = true;
  // Off the glyph the hits pass by, with no hitsplat: the burn is all the fighter takes
  // (rsprox 1104 ticks 24415-24418, league; the rev-243 local recording on Blue and Blood too).
  if (offGlyph(fight, focus)) {
    state.landing = false;
    return;
  }
  if (!state.landing || (index === 2 && state.thirdHitBlocked)) {
    miss(player);
    return;
  }
  const { damage, accurate } = strike(arena.npc, player, maxHit);
  if (!accurate) {
    state.landing = false;
    return;
  }
  if (state.first) {
    state.first = false;
    player.getPacketSender().sendMessage(arena.spec.attack.message);
  }
  Curses.add(fight, Common.data.curses.stacks[index] ?? 0);
  if (fight.moon === "blood") bloodHeal(fight, index, damage);
}

function underMoon(fight) {
  const at = fight.player.getLocation(), npc = fight.arena.npc, base = npc.getLocation(), size = npc.getSize();
  return at.getZ() === base.getZ() && at.getX() >= base.getX() && at.getX() < base.getX() + size &&
    at.getY() >= base.getY() && at.getY() < base.getY() + size;
}

/** The Blood Moon's thirst: 1x, 2x, then 30-50 (Wiki), each drawn from the player (capture). */
function bloodHeal(fight, index, damage) {
  const { heal } = fight.arena.spec;
  const amount = index === 2 ? Common.randomInt(heal.third[0], heal.third[1]) : damage * (index + 1);
  if (amount <= 0) return;
  Common.sound(fight.player, heal.sound);
  Common.projectile(fight.player, fight.player, fight.arena.npc, heal.projectile);
  if (index === 2) Common.projectile(fight.player, fight.player, fight.arena.npc, heal.thirdProjectile);
  fight.heal(amount);
}

module.exports = { warn, attack, strike, miss, arm, burn, offGlyph, burning };
