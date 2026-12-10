"use strict";

const PvpEffects = require("./PvpEffects.PlayerScripts");
const { isF2pKit } = require("./PvpKits.PlayerScripts");
const { server, data, tileDistance } = require("./Game.PlayerScripts");
const { canSpecTarget, isSpecFinisher, resolveInventorySpecWeapon } = require("./PvpSpecialAttackPolicy.PlayerScripts");

const RANGED_WEAPON_INTERFACES = new Set([
  "SHORTBOW",
  "LONGBOW",
  "DARK_BOW",
  "CROSSBOW",
  "KARILS_CROSSBOW",
  "KNIFE",
  "OBBY_RINGS",
  "THROWNAXE",
  "DART",
  "JAVELIN",
]);

const PROFILE_FREEZE_SPELLS = Object.freeze({
  standard: "Bind",
  veteran: "Snare",
  elite: "Entangle",
});

const STAFF_INTERFACES = new Set(["STAFF", "ANCIENT_STAFF"]);

class PvpFreezeAndKiteNode {
  constructor(options = {}) {
    this.setPhase = options.setPhase;
    this.getProfile = options.getProfile;
    this.scheduleCombatAction = options.scheduleCombatAction;
    this.scheduleFreezeReview = options.scheduleFreezeReview;
    this.pvpPhase = options.pvpPhase;
  }

  tick(context) {
    const { player, state, nowMs, target } = context ?? {};
    const pvp = state?.pvp;
    if (!player || !state || !pvp || !target) {
      return { handled: false, status: "failure" };
    }
    if (isF2pKit(pvp.kitId)) {
      return { handled: false, status: "running" };
    }

    const profile = this.getProfile?.(state) ?? null;
    const openerFreeze = this.shouldOpenWithFreeze(player, state, target, profile);

    if (!openerFreeze && nowMs < Number(pvp.nextFreezeReviewAt ?? 0)) {
      return { handled: false, status: "running" };
    }

    const finish = (handled = false, status = "running") => {
      this.scheduleFreezeReview?.(state, nowMs);
      return { handled, status };
    };

    if (!openerFreeze && nowMs < Number(pvp.nextActionAt ?? 0)) {
      return finish(false, "running");
    }

    if (!this.isMeleeOpponent(target)) {
      return finish(false, "running");
    }
    if (!this.hasBindableMagic(player)) {
      return finish(false, "running");
    }
    const S = server();
    if (S.frozen(target) || S.timerActive(target, "freeze_immunity")) {
      return finish(false, "running");
    }

    const freezeSpell = PROFILE_FREEZE_SPELLS[profile?.id ?? ""] ?? null;
    if (!freezeSpell) {
      return finish(false, "running");
    }

    const freezeUseChance = Number(profile?.freezeUseChance ?? 0);
    if (!openerFreeze && (freezeUseChance <= 0 || Math.random() > freezeUseChance)) {
      return finish(false, "running");
    }

    const currentTarget = S.target(player);
    if (currentTarget && currentTarget !== target) {
      S.resetCombat(player);
    }

    PvpEffects.castOn(player, target, freezeSpell);
    pvp.lastFreezeAt = nowMs;
    this.scheduleCombatAction?.(state, nowMs);
    this.setPhase?.(state, this.pvpPhase?.COMBAT ?? "combat");
    return finish(true, "running");
  }

  maybeMoveBetweenHits(player, state, target, profile, nowMs) {
    const S = server();
    const playerLoc = player ? S.location(player) : null;
    const targetLoc = target ? S.location(target) : null;
    if (!playerLoc || !targetLoc || playerLoc.z !== targetLoc.z) return false;
    if (S.frozen(player)) {
      state.pvp.backstep = null;
      if (state.pvp.lastCombatStep) state.pvp.lastCombatStep.holding = false;
      S.holdMovement(player, 0);
      return false;
    }
    if (S.target(player) !== target && S.attacker(player) !== target) return false;

    if (this.maybeBackstep(player, state, target, profile, nowMs)) return true;

    const delay = S.attackDelay(player);
    const distance = tileDistance(playerLoc, targetLoc);
    const reach = S.attackReach(player);
    const melee = reach.style === "melee";
    const range = reach.distance;
    const opponentReach = S.attackReach(target);
    const opponentMelee = opponentReach.style === "melee";
    const opponentRange = opponentReach.distance;
    const freezeTicks = S.timerTicksLeft(target, "freeze");
    // Judge the position now, not a guaranteed escape from every possible chase.
    const inMeleeReach = (tile) => {
      const dx = Math.abs(tile.x - targetLoc.x);
      const dy = Math.abs(tile.y - targetLoc.y);
      return opponentRange === 1 ? dx + dy === 1 : Math.max(dx, dy) <= opponentRange;
    };
    const lastStep = state.pvp.lastCombatStep;
    const targetUnchanged = lastStep?.target === target &&
      lastStep.targetX === targetLoc.x && lastStep.targetY === targetLoc.y;
    // Reassess when the opponent moves or thaws instead of holding a stale position.
    if (lastStep?.holding && targetUnchanged && delay > 1 &&
        (lastStep.reason !== "pvp_death_dot" || freezeTicks > 1) &&
        playerLoc.x === lastStep.x && playerLoc.y === lastStep.y) {
      S.stopWalking(player);
      S.holdMovement(player);
      return false;
    }
    if (lastStep) lastStep.holding = false;
    S.holdMovement(player, 0);

    const steppingOut = distance === 0;
    const canDeathDot = Number(profile?.confidenceTier ?? 0) >= 3 &&
      state.pvp.preferredCombatStyle === "hybrid" && distance <= 1 && freezeTicks > 1;
    let reason;
    if (canDeathDot && delay > 1) {
      if (steppingOut) {
        S.stopWalking(player);
        S.holdMovement(player);
        return false;
      }
      reason = "pvp_death_dot";
    } else if (steppingOut) {
      reason = "pvp_death_dot_step_out";
    } else if (melee && delay > 2 && distance <= 2) {
      reason = "pvp_reposition";
    } else if (!melee && delay > 1 && opponentMelee && distance <= 2) {
      reason = "pvp_kite";
    } else if (!melee && delay > 2 && !opponentMelee && distance <= range) {
      reason = "pvp_reposition";
    } else {
      return false;
    }

    if (!steppingOut && S.worldCycle() < (lastStep?.nextMoveCycle ?? 0)) return false;

    // A two-tile run can cross an adjacent opponent and finish behind them.
    // Keep both the outward route and melee return within one movement tick.
    const stride = S.runToggled(player) ? 2 : 1;
    const radius = reason === "pvp_reposition" || reason === "pvp_kite" ? stride : 1;
    const offsets = [];
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        if (dx !== 0 || dy !== 0) offsets.push([dx, dy]);
      }
    }
    const candidates = offsets.map(([dx, dy]) => {
      const tile = { x: playerLoc.x + dx, y: playerLoc.y + dy, z: playerLoc.z };
      const tx = Math.abs(tile.x - targetLoc.x);
      const ty = Math.abs(tile.y - targetLoc.y);
      return { tile, distance: Math.max(tx, ty), diagonal: tx > 0 && ty > 0,
        returnSteps: Math.max(tx, ty) + (tx === ty ? 1 : 0) - 1 };
    }).filter((candidate) => {
      if (S.tileBlocked(player, candidate.tile) || S.water(candidate.tile)) return false;
      if (reason === "pvp_death_dot") return candidate.distance === 0;
      if (reason === "pvp_death_dot_step_out") {
        // Melee needs a shared edge; ranged/magic can step diagonally to avoid melee.
        if (candidate.distance !== 1 || (melee && candidate.diagonal)) return false;
        if (!melee && opponentMelee && opponentRange === 1 && !candidate.diagonal) return false;
      } else {
        if (candidate.distance === 0 || candidate.distance > (melee ? 2 : range)) return false;
        if (melee && candidate.returnSteps > stride) return false;
        if (!melee && opponentMelee &&
            (inMeleeReach(candidate.tile) || candidate.distance <= 1 || candidate.distance < distance)) return false;
        if (lastStep?.target === target && candidate.tile.x === lastStep.fromX &&
            candidate.tile.y === lastStep.fromY) return false;
      }
      return melee || S.projectileClear(player, candidate.tile, targetLoc) &&
        S.projectileClear(target, targetLoc, candidate.tile);
    });
    if (!candidates.length) return false;
    if (!steppingOut) {
      // One skill roll per attack opportunity, not repeated rolls until every bot moves.
      const attackCycle = S.worldCycle() + delay;
      const review = state.pvp.movementReview;
      if (review?.target === target && review.attackCycle === attackCycle) return false;
      state.pvp.movementReview = { target, attackCycle };
      if (Math.random() > Number(profile?.combatMoveChance ?? 0)) return false;
    }
    while (candidates.length > 0) {
      const [{ tile }] = candidates.splice(Math.floor(Math.random() * candidates.length), 1);
      if (this.moveCombatStep(player, tile.x, tile.y, {
        state, nowMs, basicPather: false, maxRouteSegmentTiles: radius, reason,
      })) {
        state.pvp.lastCombatStep = {
          target, targetX: targetLoc.x, targetY: targetLoc.y, reason,
          fromX: playerLoc.x, fromY: playerLoc.y,
          x: tile.x, y: tile.y, holding: delay > 1,
          nextMoveCycle: S.worldCycle() + 6 + Math.floor(Math.random() * 5),
        };
        return true;
      }
    }
    return false;
  }

  maybeBackstep(player, state, target, profile, nowMs) {
    const pvp = state.pvp;
    const S = server();
    const location = S.location(player);
    const targetLocation = S.location(target);
    const cycle = S.worldCycle();
    const delay = S.attackDelay(player);
    const distance = tileDistance(location, targetLocation);
    const plan = pvp.backstep;
    if (plan) {
      if (plan.target !== target || pvp.retreat || cycle > plan.expiresAt || distance > 4 ||
          targetLocation.x !== plan.targetX || targetLocation.y !== plan.targetY) {
        pvp.backstep = null;
        S.holdMovement(player, 0);
        return false;
      }
      if (delay <= 1) {
        // Combat following resumes now; run can cover the two-tile return before a hit.
        pvp.backstep = null;
        pvp.nextSpecReviewAt = 0;
        S.holdMovement(player, 0);
        return true;
      }
      S.stopWalking(player);
      S.holdMovement(player);
      return true;
    }
    if (pvp.retreat || delay < 3 || distance !== 1 ||
        !S.runToggled(player) || S.specialActive(player) ||
        cycle < (pvp.nextBackstepCycle ?? 0) ||
        cycle < (pvp.lastCombatStep?.nextMoveCycle ?? 0)) return false;
    const candidate = resolveInventorySpecWeapon(player, state);
    if (!candidate || candidate.special?.style !== "melee" ||
        !canSpecTarget(player, target, candidate.special) ||
        !isSpecFinisher(player, target, state, candidate.special, candidate.weaponId)) return false;
    // Space attempts across several attacks, with difficulty affecting execution.
    pvp.nextBackstepCycle = cycle + 12 + Math.floor(Math.random() * 9);
    if (Math.random() > Number(profile.combatMoveChance ?? 0) * 0.5) return false;
    const choices = [];
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== 2) continue;
        const tile = { x: location.x + dx, y: location.y + dy, z: location.z };
        // End three tiles away, allowing a two-step run back into melee range.
        if (tileDistance(tile, targetLocation) !== 3 ||
            (tile.x !== targetLocation.x && tile.y !== targetLocation.y) ||
            S.tileBlocked(player, tile) || S.water(tile)) continue;
        choices.push(tile);
      }
    }
    while (choices.length) {
      const [tile] = choices.splice(Math.floor(Math.random() * choices.length), 1);
      if (!this.moveCombatStep(player, tile.x, tile.y, {
        state, nowMs, basicPather: false, maxRouteSegmentTiles: 2, reason: "pvp_backstep_combo",
      })) continue;
      pvp.backstep = {
        target, targetX: targetLocation.x, targetY: targetLocation.y,
        expiresAt: cycle + delay + 1,
      };
      pvp.lastCombatStep = null;
      return true;
    }
    return false;
  }

  moveCombatStep(player, x, y, options) {
    const S = server();
    if (!S.requestMove(player, x, y, options)) return false;
    const request = S.pendingMove(player);
    const result = S.dispatchMove(player, request, options.state);
    if (S.pendingMove(player) === request) S.clearMove(player);
    if (!result?.hasRoute) return false;
    // A blocked adjacent tile must not turn a combat step into a long detour.
    let previous = S.location(player);
    let steps = 0;
    for (const tile of S.walkQueue(player)) {
      steps += tileDistance(tile, previous);
      previous = tile;
    }
    if (steps > options.maxRouteSegmentTiles) {
      S.stopWalking(player);
      return false;
    }
    S.holdMovement(player);
    return true;
  }

  shouldOpenWithFreeze(player, state, target, profile) {
    const profileId = profile?.id ?? "";
    if (profileId !== "veteran" && profileId !== "elite") {
      return false;
    }
    if (state?.pvp?.preferredCombatStyle === "melee") {
      return false;
    }
    const S = server();
    const alreadyEngaged =
      S.target(player) === target ||
      S.attacker(player) === target ||
      S.following(player) === target ||
      S.combatFollowing(player) === target;
    if (alreadyEngaged) {
      return false;
    }
    if (S.frozen(target) || S.timerActive(target, "freeze_immunity")) {
      return false;
    }
    return true;
  }

  hasBindableMagic(player) {
    if (!player) {
      return false;
    }
    const S = server();
    if (S.spellbook(player) !== "normal") {
      return false;
    }

    const autocastSpell = S.autocastSpell(player);
    if (autocastSpell === "Ice Barrage") {
      return false;
    }
    if (autocastSpell) {
      return true;
    }
    if (S.staffEquipped(player)) {
      return true;
    }

    return S.inventory(player).some((item) =>
      Number(item?.id ?? -1) > 0 && STAFF_INTERFACES.has(data().item(item.id)?.weaponInterface));
  }

  isMeleeOpponent(target) {
    const S = server();
    if (!target || !S.isPlayer(target)) {
      return false;
    }
    if (S.staffEquipped(target)) {
      return false;
    }
    return !RANGED_WEAPON_INTERFACES.has(S.weaponInterface(target));
  }
}

module.exports = {
  PvpFreezeAndKiteNode,
};
