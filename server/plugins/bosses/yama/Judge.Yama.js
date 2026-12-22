/**
 * The phase change and the Judge of Yama (captured, with the Wiki's numbers):
 * - At his next attack after 66.6% (then 33.3%) Yama says one of his lines and slams the ground
 *   (12147, spot 3276). The flares and hazards go, the glyphs go out, the player falls (12149)
 *   and fades out, and six ticks in lands face down by the stepping stones (12152) as the Judge
 *   appears at the corridor's far end, praying Melee and Missiles.
 * - While the player crosses the stones the Judge casts every 4 ticks, sending fire surges
 *   down the corridor a tile a tick (up to 30); a surge has no options (captured), and only a water spell can be
 *   used on it (Wiki: it puts it out with its max hit). On the platform it throws a fireball at the
 *   player's tile every 5 ticks (about 20, or 13-18 to itself if it lands under it), and the
 *   cavern shakes, hurting 5-7, on its 5th cast of either kind and every 5th after (captured: 5th and 10th).
 * - It always takes its attackers' max hit, but prays against two styles: Missiles always, and
 *   Melee until hit by magic, then Magic until hit by melee.
 * - The player is busy (varbit 12393) from the slam to 2 ticks after the landing, when their prayers are cancelled, and
 *   can't act until the third tick (captured: the first jump is 3 ticks after landing); coming back, busy from 4 ticks before the landing to 1
 *   after it, acting from the second tick.
 * - Its death animation starts the tick after the killing hit; five ticks on the player falls,
 *   and lands in the arena in front of the throne (the fade, as captured, starts with the fall).
 * - The stones are jumped one a tick, from the tile the player stands on to any stone within three
 *   tiles, back and sideways too (captured).
 */
const Common = require("./Common.Yama");
const Hits = require("./Hits.Yama");
const Glyphs = require("./Glyphs.Yama");
const Flares = require("./Flares.Yama");
const Hazards = require("./Hazards.Yama");
const Attacks = require("./Attacks.Yama");
const Domain = require("./Domain.Yama");
const CombatAchievements = require("./CombatAchievements.Yama");

const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;
const MINIMAP_STATE_VARBIT = 6719;
const NO_RETALIATE_FLAG = "combat:no-retaliate";
/** How far a stone can be jumped to, in tiles either way (captured: the longest jump is 2 across and 3 along). */
const JUMP_REACH = 3;
/**
 * The exact move's client angles (0 south, 512 west, 1024 north, 1536 east) as PlayerSession's direction indexes name them.
 * Wire-level an identity (the session maps the indexes back to the same angles); kept to document the protocol, and
 * `slide` passes any other angle (a diagonal) through as the raw client angle.
 */
const CARDINAL_INDEX = { 1024: 0, 1536: 1, 0: 2, 512: 3 };
/** The Judge's count on the tick after the landing, when it casts first (captured). */
const FIRST_CAST_TICK = 2;

function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
}

/**
 * The fall out of the arena, and the landing `landTicks` later somewhere else (as captured). The
 * fade goes out `fadeTicks` into the fall (2 from Yama's slam; with the fall itself on the way back)
 * and the minimap goes dark with it (2 in either case). `hold` is what the landing does to the player: busy for
 * `busyTicks`, no action for `freeTicks` (captured).
 */
function fall(fight, landTicks, land, fadeTicks, hold) {
  const { transition } = Common.data;
  const { player } = fight;
  const sender = player.getPacketSender();
  player.performAnimation(new Common.core.Animation(transition.fallAnim, transition.fallAnimDelay));
  const fadeOut = () => {
    fade(player, true);
    require("./Contracts.Yama").afterFade(fight);
  };
  if (fadeTicks > 0) fight.at(fadeTicks, fadeOut);
  else fadeOut();
  fight.at(transition.minimapOffTicks, () => sender.sendVarbit(MINIMAP_STATE_VARBIT, 2));
  fight.at(landTicks, () => {
    sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
    land();
    player.performAnimation(new Common.core.Animation(transition.landAnim));
    player.performGraphicInSlot(transition.landSpot.slot, Hits.graphic(transition.landSpot.id, { height: transition.landSpot.height }));
    fade(player, false);
    fight.at(2, () => sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID));
    holdPlayer(fight, hold);
  });
}

/** The player can't act for `freeTicks` ticks from the landing, and the client's busy clears at `busyTicks` (captured). */
function holdPlayer(fight, { busyTicks, freeTicks, prayersOff }) {
  const { player } = fight;
  const queue = player.getMovementQueue();
  fight.freeAt = fight.tick + freeTicks;
  queue.setBlockMovement(true).reset();
  fight.at(busyTicks, () => {
    player.getPacketSender().sendVarbit(Common.data.varbits.busy, 0);
    // Captured: every prayer on is cancelled (with its sound) as the busy clears at the Judge's.
    if (prayersOff) Common.core.PrayerHandler.deactivatePrayers(player);
  });
  fight.at(freeTicks, () => queue.setBlockMovement(false));
}

// ------------------------------------------------------------------ the phase change

function begin(fight) {
  const { transition } = Common.data;
  const { yama, player } = fight;
  fight.state = "transition";
  yama.setUntargetable(true);
  yama.getCombat().reset();
  yama.getMovementQueue().setBlockMovement(true).reset();
  Attacks.say(fight, "transition");
  yama.performAnimation(new Common.core.Animation(transition.anim));
  yama.performGraphic(Hits.graphic(transition.spot));
  // Captured: the floor opens under the player on the slam's tick, and the client is busy from it.
  player.getPacketSender().sendVarbit(Common.data.varbits.busy, 1);
  Hits.stopBurn(fight);
  player.performGraphicInSlot(transition.slamSpot.slot, Hits.graphic(transition.slamSpot.id));
  Flares.clear(fight);
  Hazards.clear(fight);
  fight.at(transition.fallTicks, () => {
    Glyphs.putAllOut(fight);
    fight.hideHud();
    fall(fight, transition.landTicks - transition.fallTicks, () => {
      player.getPacketSender().sendVarbit(transition.phaseVarbit, 1);
      CombatAchievements.exiled(fight);
      player.moveTo(fight.session.tile(transition.landing));
      player.setPositionToFace(fight.session.tile([transition.landing[0], transition.landing[1] + 5, 0]));
      spawnJudge(fight);
    }, transition.fadeTicks - transition.fallTicks, transition.landHold);
  });
  fight.judge = { npc: null, tick: 0, attacks: 0, casts: 0, cast: 0, nextCast: FIRST_CAST_TICK, surges: [], onPlatform: false, jumpTick: -1 };
}

function spawnJudge(fight) {
  const { judge } = Common.data;
  const npc = fight.session.spawn(judge.npc, judge.tile, judge.face);
  if (!npc) return;
  npc.setFlag?.(NO_RETALIATE_FLAG, true);
  npc.getMovementQueue().setBlockMovement(true);
  npc.setHealthBar?.(judge.healthBar);
  npc.setHeadIcon(judge.icons.meleeRanged);
  npc.__yamaJudge = fight;
  fight.judge.npc = npc;
  fight.judge.prayers = "meleeRanged";
  fight.state = "judge";
}

// ------------------------------------------------------------------ the Judge's turn

/**
 * The Judge's turn, in two parts. `process` is the fight's own tick (before the players act): its count and the surges' walk.
 * `cast` runs once the player has acted (the domain's area process), so that what it decides reads where the player is
 * at the end of this tick, as live does (captured: a cast is a fireball exactly when the player ends its tick on the platform, 84 of 84).
 */
function process(fight) {
  const state = fight.judge;
  if (!state?.npc || fight.state !== "judge") return;
  state.tick++;
  moveSurges(fight);
}

/**
 * One clock for both kinds of cast (captured: 84 of 84 casts in 10 Judge phases): the first a tick after the landing,
 * the next 4 ticks after a surge cast and 5 after a fireball, its kind chosen by where the player ends the tick it is
 * due on (the platform from y `platformY`). A challenger who goes back onto the stones gets surges on that clock, and
 * fireballs again once back on the platform (940001:2242: fireballs at 29, then surges at 34, 38 and 42, a fireball at 46).
 */
function cast(fight) {
  const state = fight.judge;
  if (!state?.npc || fight.state !== "judge" || !state.tick) return;
  const { judge } = Common.data;
  const [, py] = fight.session.worldTile(fight.player.getLocation());
  state.onPlatform = py >= judge.platformY;
  if (state.tick >= (state.nextCast ?? FIRST_CAST_TICK)) {
    if (!state.onPlatform) {
      sendSurges(fight);
      state.nextCast = state.tick + judge.surge.everyTicks;
    } else {
      const { fireballEveryTicks, fireballs } = Common.rules(fight).judge;
      fireball(fight);
      // A contract's second fireball follows a tick later, at where the challenger is then.
      for (let extra = 1; extra < fireballs; extra++) fight.at(extra, () => fight.state === "judge" && fireball(fight, false));
      state.nextCast = state.tick + fireballEveryTicks;
    }
  }
  // Where the player ended this tick: what the next fireball aims at (captured: the tile they stood on the tick before).
  state.lastTile = fight.player.getLocation().clone();
}

/**
 * The Judge's cast, a surge's or a fireball's, is counted: every 5th shakes the cavern (captured: the 5th, 19 ticks
 * after the landing, and the 10th), hurting 2 ticks after the shake.
 */
function countCast(fight) {
  const { shake } = Common.data.judge;
  const state = fight.judge;
  if (++state.cast % shake.everyCasts !== 0) return;
  const { player } = fight;
  Hits.sound(player, shake.sound);
  Hits.shake(fight, shake);
  fight.at(shake.hitTicks, () => {
    if (fight.state !== "judge") return;
    Hits.damage(player, Hits.randomInt(...shake.damage));
    player.getPacketSender().sendVarbit(Common.data.transition.damageVarbit, 1);
  });
}

function sendSurges(fight) {
  const { judge } = Common.data;
  const state = fight.judge;
  state.npc.performAnimation(new Common.core.Animation(judge.castAnim));
  // Captured: a cast sends two on different columns, the first of a crossing one in about 4 of 9.
  const count = state.casts++ === 0 && Math.random() < judge.surge.firstOnlyShare ? 1 : 2;
  countCast(fight);
  const columns = [...judge.surge.columns].sort(() => Math.random() - 0.5).slice(0, count);
  for (const x of columns) {
    const surge = fight.session.spawn(judge.surge.npc, [x, judge.surge.startY, 0], "SOUTH");
    if (!surge) continue;
    surge.setFlag?.(NO_RETALIATE_FLAG, true);
    surge.setHitpoints(judge.surge.hitpoints);
    surge.__yamaSurge = fight;
    // Captured: a fire spell has no options at all (enabled ops 0), so the menu offers nothing; a water spell cast on
    // it still counts (Wiki), which a spell's own Cast entry on the NPC, not an option, allows.
    surge.setTypeCustomisation?.({ noOps: true });
    state.surges.push({ npc: surge, x, y: judge.surge.startY });
  }
}

/**
 * A surge catches the player when both end a tick on the same tile (captured: tick-perfect crossings, in the
 * opposite direction, jump through them: none of 8 crossings was hit, where reading the player a tick stale
 * would have hit 4). The fight's tick runs before the player acts, so it reads where they ended the tick before, against
 * where the surge ended it too; a jump (which moves the player at once) reads its landing against the surges as they stand.
 */
function surgeHit(fight, surge) {
  surge.hit = true;
  const { player } = fight;
  Hits.damage(player, Hits.randomInt(0, Common.data.judge.surge.maxHit), { source: "fire" });
  player.performGraphicInSlot(2, Hits.graphic(Common.data.judge.surge.spot, { height: Common.data.judge.surge.spotHeight }));
  player.getPacketSender().sendVarbit(Common.data.transition.damageVarbit, 1);
}

/** The surges that stand on the player's tile now and haven't hurt them yet get their hit. */
function catchPlayer(fight) {
  const [px, py] = fight.session.worldTile(fight.player.getLocation());
  for (const surge of fight.judge?.surges ?? []) {
    if (!surge.hit && surge.x === px && surge.y === py && surge.npc.isRegistered()) surgeHit(fight, surge);
  }
}

function moveSurges(fight) {
  const { judge } = Common.data;
  const state = fight.judge;
  const { session } = fight;
  // Where everything ended the last tick: the player's tile (they have not acted yet) and each surge's.
  catchPlayer(fight);
  state.surges = state.surges.filter((surge) => {
    if (!surge.npc.isRegistered()) return false;
    if (surge.fresh !== false) {
      surge.fresh = false;
      return true;
    }
    surge.y--;
    if (surge.y < judge.surge.endY) {
      Common.api.removeNpc(surge.npc);
      return false;
    }
    surge.npc.exactMove(session.tile([surge.x, surge.y, 0]));
    return true;
  });
}

function fireball(fight, counted = true) {
  const { judge } = Common.data;
  const spec = judge.fireball;
  const state = fight.judge;
  const { player, session } = fight;
  if (!state?.npc?.isRegistered()) return;
  if (counted) state.attacks++;
  // Captured: it aims at the tile the player stood on at the end of the tick before.
  const target = (state.lastTile ?? player.getLocation()).clone();
  const [tx, ty] = session.worldTile(target);
  state.npc.performAnimation(new Common.core.Animation(judge.castAnim));
  Hits.tileGraphic(player, target, spec.warnSpot, { delay: spec.warnDelay });
  Hits.projectile(fight, state.npc, target, spec.projectile);
  Hits.tileGraphic(player, target, spec.impact.id, { delay: spec.impact.delay, height: spec.impact.height });
  for (const [id, delay] of spec.sounds) Hits.sound(player, { id, delay });
  if (counted) countCast(fight);
  fight.at(spec.hitTicks, () => {
    if (!state.npc?.isRegistered()) return;
    const [px, py] = session.worldTile(player.getLocation());
    if (px === tx && py === ty) {
      Hits.damage(player, Hits.randomInt(...spec.damage), { source: "fire" });
      player.getPacketSender().sendVarbit(Common.data.transition.damageVarbit, 1);
    }
    const [jx, jy] = session.worldTile(state.npc.getLocation());
    if (tx >= jx && tx < jx + 3 && ty >= jy && ty < jy + 3) {
      const { HitDamage, HitMask } = Common.core;
      state.npc.getCombat().getHitQueue().addPendingDamage([new HitDamage(Hits.randomInt(...spec.selfDamage), HitMask.RED)]);
    }
  });
}

// ------------------------------------------------------------------ its prayers

/** Hits on the Judge always land at their max, unless it prays against them. */
function judgeHitRoll(roll) {
  if (!roll.target?.__yamaJudge || !roll.attacker?.isPlayer?.()) return;
  roll.forceAccurate = true;
  roll.forceMaxHit = true;
}

/** Two protection prayers at once: Missiles always, with Melee or Magic (Wiki). */
function praysAgainst(prayers, type) {
  const { CombatType } = Common.core;
  return type === CombatType.RANGED
    || (type === CombatType.MELEE && prayers === "meleeRanged")
    || (type === CombatType.MAGIC && prayers === "rangedMagic");
}

/**
 * "combat:attack-started": a melee or magic attack turns its prayer as it is made, not as it lands (940001: cast and icon 6
 * at 322, 54 lands 325; slash and icon 7 at 327, 59 lands 328), so the next attack meets the new prayer even with the first
 * still in the air. The style is the attack's own: a hit that comes with it, as Frostweaver's spear with a cast, turns
 * nothing (ours: no recording has one).
 */
function judgeAttacked({ attacker, target, method }) {
  const judge = target?.__yamaJudge?.judge;
  if (!judge || !attacker?.isPlayer?.()) return;
  const { CombatType, World } = Common.core;
  const type = method.type();
  judge.attack = { at: World.getProcessCycle(), type };
  const next = type === CombatType.MAGIC ? "rangedMagic" : type === CombatType.MELEE ? "meleeRanged" : judge.prayers;
  if (next === judge.prayers) return;
  judge.turned = { at: World.getProcessCycle(), from: judge.prayers };
  judge.prayers = next;
  target.setHeadIcon(Common.data.judge.icons[next]);
}

/**
 * onNpcImmune: a player's hit of a style it prays against is a 0 as it is rolled. Every hit of one attack meets the prayer
 * the attack began with. Prayer penetration, a league's or Grid Master's, lets its share through: 60% of the hit in 3347,
 * 3386 and 3389 (casts at 131 and 132 pay for 152 and 68 before either lands: about 109 with the magic mastery's 40% for the
 * wait, then with its 5% for one tick and times 0.6). An attack that gets through this way is not in the wrong style for
 * Back so soon? (3285: the kill at 5618 earns it with nothing but a bow on both Judges, 37 to 43 a hit under icon 7).
 */
function judgeImmune(event) {
  const fight = event.npc?.__yamaJudge;
  const judge = fight?.judge;
  if (!judge || !event.attacker?.isPlayer?.()) return;
  const now = Common.core.World.getProcessCycle();
  const met = judge.turned?.at === now ? judge.turned.from : judge.prayers;
  if (!praysAgainst(met, event.combatType)) return;
  const status = event.hit.isStatusDamage?.();
  if (!status && penetrates(event)) return;
  event.immune = true;
  // Only the attack's own hits: one in another style that comes with it, as Frostweaver's spear, is no choice of style.
  if (!status && judge.attack?.at === now && judge.attack.type === event.combatType) CombatAchievements.wrongStyle(fight);
}

/** "combat:npc-prayer-penetration": whether some of this hit goes through the prayer; whoever answers cuts it. */
function penetrates({ npc, hit, combatType, attacker }) {
  const request = { attacker, target: npc, hit, combatType, share: 0 };
  Common.api.emitCustomEvent("combat:npc-prayer-penetration", request);
  return request.share > 0;
}

// ------------------------------------------------------------------ the stones

/** The client's angle (0 south, 512 west, 1024 north, 1536 east) for a move of `dx`, `dy`, as live sends it. */
function jumpAngle(dx, dy) {
  return (Math.round(1024 + (Math.atan2(dx, dy) * 2048) / (2 * Math.PI)) + 2048) % 2048;
}

/** One jump: the exact move and the player at its end in the same tick, as captured; nothing holds the player after. */
function slide(fight, player, to) {
  const { stones } = Common.data.judge;
  const { ForceMovement, Location, Animation } = Common.core;
  const from = player.getLocation().clone();
  const angle = jumpAngle(to.getX() - from.getX(), to.getY() - from.getY());
  const movement = new ForceMovement(
    from, new Location(to.getX() - from.getX(), to.getY() - from.getY()), 0, stones.cycles, CARDINAL_INDEX[angle] ?? angle, stones.anim,
  );
  player.getMovementQueue().reset();
  player.performAnimation(new Animation(stones.anim));
  player.setForceMovement(movement);
  player.moveTo(to);
  Hits.sound(player, stones.sound);
  // The move was sent with this tick's update; it is cleared by the next tick's tasks unless a jump has replaced it.
  Common.later(1, () => player.getForceMovement() === movement && player.setForceMovement(null));
}

/**
 * A stepping stone: a jump to it from wherever the player stands, as one-tick as a click can be
 * (captured: a jump a tick when clicked every tick). Any stone within three tiles will do, back and
 * sideways included; further is "I can't reach that!" (captured).
 */
function jump({ player, object, objectId }) {
  const { stones } = Common.data.judge;
  const fight = player && Domain.sessionOf(player)?.fight;
  if (objectId !== stones.id || !fight || fight.state !== "judge") return false;
  if (fight.tick < fight.freeAt) return true;
  const { session } = fight;
  const [px, py] = session.worldTile(player.getLocation());
  const [sx, sy] = session.worldTile(object.getLocation());
  const reach = Math.max(Math.abs(sx - px), Math.abs(sy - py));
  if (reach === 0) return true;
  if (reach > JUMP_REACH) {
    player.sendMessage("I can't reach that!");
    return true;
  }
  // One jump a tick: a second click in the same turn is dropped, so two stones can't be crossed in one tick.
  if (fight.judge.jumpTick === fight.tick) return true;
  fight.judge.jumpTick = fight.tick;
  slide(fight, player, object.getLocation());
  catchPlayer(fight);
  return true;
}

/** A stone is jumped to from where the player stands: no walking up to it first (captured). */
function stayToJump(event) {
  if (event.objectId !== Common.data.judge.stones.id) return;
  const fight = Domain.sessionOf(event.player)?.fight;
  if (!fight || fight.state !== "judge") return;
  const at = event.player.getLocation();
  event.destination = { x: at.getX(), y: at.getY(), z: at.getZ() };
}

// ------------------------------------------------------------------ its death, and back

/**
 * Its death (as captured): the death animation starts the tick after the killing hit, and from there the player's
 * portal spot, five ticks to the fall, and the landing in front of the throne.
 */
function onJudgeDeath(event) {
  const fight = event.npc?.__yamaJudge;
  if (!fight || fight.stopped || fight.state !== "judge") return;
  const { judge, transition } = Common.data;
  const { player } = fight;
  for (const surge of fight.judge.surges) if (surge.npc.isRegistered()) Common.api.removeNpc(surge.npc);
  fight.judge.surges = [];
  fight.judge.npc = null;
  fight.state = "returning";
  fight.at(1, () => {
    Hits.sound(player, { id: judge.deathSound });
    player.performGraphicInSlot(2, Hits.graphic(3274, { delay: 90 }));
    fight.at(judge.returnTicks, () => {
      const sender = player.getPacketSender();
      sender.sendVarbit(Common.data.varbits.busy, 1);
      sender.sendVarbit(transition.damageVarbit, 0);
      sender.sendVarbit(transition.phaseVarbit, 0);
      CombatAchievements.returned(fight);
      fight.yama?.moveTo(fight.session.tile(transition.yamaReturn));
    });
    fight.at(judge.returnTicks + 1, () => {
      fall(fight, 3, () => {
        const [x, y] = returnTile();
        player.moveTo(fight.session.tile([x, y, 0]));
        player.setPositionToFace(fight.session.tile([x, y - 5, 0]));
        fight.nextPhase();
      }, 0, transition.returnHold);
    });
  });
}

/**
 * Where the player lands in front of the throne: a random tile within `returnSpread` of `returnTo` on each axis
 * (captured: 10 of 10 returns within 1 of (1503, 10086), 7 different tiles; 940001:567, 940002:688).
 */
function returnTile() {
  const { returnTo: [x, y], returnSpread: spread = 0 } = Common.data.transition;
  const offset = () => Math.floor(Math.random() * (2 * spread + 1)) - spread;
  return [x + offset(), y + offset()];
}

/** The Judge's attacks are its own turn (process); the combat engine gives it none. */
function idleCombat() {
  const { CombatMethod, CombatType } = Common.core;
  return class JudgeCombat extends CombatMethod {
    start() {}

    hits() {
      return [];
    }

    type() {
      return CombatType.MAGIC;
    }
  };
}

// ------------------------------------------------------------------ putting out a fire spell

let waterSpells = null;

function castsWater(player) {
  const { CombatSpells } = Common.core;
  waterSpells ??= new Set(["WATER_STRIKE", "WATER_BOLT", "WATER_BLAST", "WATER_WAVE", "WATER_SURGE"].map((name) => CombatSpells[name]));
  return waterSpells.has(player.getCombat().getSelectedSpell?.());
}

/** Only a water spell can be used on a fire spell (Wiki). */
function surgeCanAttack(event) {
  if (!event.target?.__yamaSurge || !event.attacker?.isPlayer?.()) return;
  if (castsWater(event.attacker)) return;
  event.allow = false;
  event.message = Common.data.judge.surge.waterOnly;
}

/** A water spell always lands its max hit on a fire spell (Wiki). */
function surgeHitRoll(roll) {
  if (!roll.target?.__yamaSurge || !roll.attacker?.isPlayer?.() || !castsWater(roll.attacker)) return;
  roll.forceAccurate = true;
  roll.forceMaxHit = true;
}

/** ...and puts it out once the hit shows. */
function surgeDoused({ npc, hit }) {
  const fight = npc?.__yamaSurge;
  if (!fight || !hit?.getAttacker?.()?.isPlayer?.()) return;
  const surge = fight.judge?.surges.find((entry) => entry.npc === npc);
  if (!surge || surge.doused) return;
  surge.doused = true;
  Common.later(1, () => {
    if (npc.isRegistered()) Common.api.removeNpc(npc);
  });
}

function attachJudge(api) {
  api.registerNpcCombatMethodProvider(Common.data.judge.npc, idleCombat());
  api.onObjectInteraction("Stone", { Jump: jump });
  api.onObjectRoute(stayToJump);
  api.onCombatHitRoll(judgeHitRoll);
  api.onNpcImmune(Common.data.judge.npc, judgeImmune);
  api.onCustomEvent("combat:attack-started", judgeAttacked);
  api.onCanAttack(surgeCanAttack);
  api.onCombatHitRoll(surgeHitRoll);
  api.onNpcHitModify(surgeDoused);
  api.onNpcBeforeDeath(onJudgeDeath);
}

module.exports = { attachJudge, begin, process, cast, catchPlayer, jump, surgeCanAttack, jumpAngle, returnTile, JUMP_REACH };
