"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");
const FreezeMemory = require("./FreezeMemory.BotScripts");
const { isF2pKit } = require("./PvpKits.BotScripts");
const { server, data, tileDistance } = require("./Game.BotScripts");
const { canSpecTarget, isSpecFinisher, resolveInventorySpecWeapon } = require("./PvpSpecialAttackPolicy.BotScripts");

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
    if (S.client.read.frozen(target) || FreezeMemory.freezeImmune(target)) {
      return finish(false, "running");
    }

    const freezeSpell = PROFILE_FREEZE_SPELLS[profile?.id ?? ""] ?? null;
    if (!freezeSpell || !S.client.queries.canCast(player, freezeSpell)) {
      return finish(false, "running");
    }

    const freezeUseChance = Number(profile?.freezeUseChance ?? 0);
    if (!openerFreeze && (freezeUseChance <= 0 || Math.random() > freezeUseChance)) {
      return finish(false, "running");
    }


    PvpEffects.castOn(player, target, freezeSpell);
    pvp.lastFreezeAt = nowMs;
    this.scheduleCombatAction?.(state, nowMs);
    this.setPhase?.(state, this.pvpPhase?.COMBAT ?? "combat");
    return finish(true, "running");
  }

  maybeMoveBetweenHits(player, state, target, profile, nowMs) {
    const S = server();
    const playerLoc = player ? S.client.read.location(player) : null;
    const targetLoc = target ? S.client.read.location(target) : null;
    if (!playerLoc || !targetLoc || playerLoc.z !== targetLoc.z) return false;
    if (S.client.read.frozen(player)) {
      state.pvp.backstep = null;
      if (state.pvp.lastCombatStep) state.pvp.lastCombatStep.holding = false;
      return false;
    }
    if (S.client.read.target(player) !== target && S.client.read.attacker(player) !== target) return false;

    if (this.maybeBackstep(player, state, target, profile, nowMs)) return true;

    const delay = S.client.queries.attackDelay(player);
    const distance = tileDistance(playerLoc, targetLoc);
    const reach = S.client.queries.attackReach(player);
    const melee = reach.style === "melee";
    const range = reach.distance;
    const opponentReach = S.client.queries.attackReach(target);
    const opponentMelee = opponentReach.style === "melee";
    const opponentRange = opponentReach.distance;
    const freezeTicks = FreezeMemory.freezeTicksLeft(target);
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
      PvpEffects.stand(player);
      return false;
    }
    if (lastStep) lastStep.holding = false;

    const steppingOut = distance === 0;
    const canDeathDot = Number(profile?.confidenceTier ?? 0) >= 3 &&
      state.pvp.preferredCombatStyle === "hybrid" && distance <= 1 && freezeTicks > 1;
    let reason;
    if (canDeathDot && delay > 1) {
      if (steppingOut) {
        PvpEffects.stand(player);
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

    if (!steppingOut && S.client.queries.worldCycle() < (lastStep?.nextMoveCycle ?? 0)) return false;

    // A two-tile run can cross an adjacent opponent and finish behind them.
    // Keep both the outward route and melee return within one movement tick.
    const stride = S.client.read.runToggled(player) ? 2 : 1;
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
      if (S.client.queries.tileBlocked(player, candidate.tile) || S.data.cache.water(candidate.tile)) return false;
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
      return melee || S.client.queries.projectileClear(player, candidate.tile, targetLoc) &&
        S.client.queries.projectileClear(target, targetLoc, candidate.tile);
    });
    if (!candidates.length) return false;
    if (!steppingOut) {
      // One skill roll per attack opportunity, not repeated rolls until every bot moves.
      const attackCycle = S.client.queries.worldCycle() + delay;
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
          nextMoveCycle: S.client.queries.worldCycle() + 6 + Math.floor(Math.random() * 5),
        };
        return true;
      }
    }
    return false;
  }

  maybeBackstep(player, state, target, profile, nowMs) {
    const pvp = state.pvp;
    const S = server();
    const location = S.client.read.location(player);
    const targetLocation = S.client.read.location(target);
    const cycle = S.client.queries.worldCycle();
    const delay = S.client.queries.attackDelay(player);
    const distance = tileDistance(location, targetLocation);
    const plan = pvp.backstep;
    if (plan) {
      if (plan.target !== target || pvp.retreat || cycle > plan.expiresAt || distance > 4 ||
          targetLocation.x !== plan.targetX || targetLocation.y !== plan.targetY) {
        pvp.backstep = null;
          return false;
      }
      if (delay <= 1) {
        // Combat following resumes now; run can cover the two-tile return before a hit.
        pvp.backstep = null;
        pvp.nextSpecReviewAt = 0;
          return true;
      }
      PvpEffects.stand(player);
      return true;
    }
    if (pvp.retreat || delay < 3 || distance !== 1 ||
        !S.client.read.runToggled(player) || S.client.read.specialActive(player) ||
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
            S.client.queries.tileBlocked(player, tile) || S.data.cache.water(tile)) continue;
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

  /** A combat step: one walk click (as a player's). False when the tile is on another floor. */
  moveCombatStep(player, x, y) {
    return PvpEffects.walkToward(player, x, y);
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
      S.client.read.target(player) === target ||
      S.client.read.attacker(player) === target;
    if (alreadyEngaged) {
      return false;
    }
    if (S.client.read.frozen(target) || FreezeMemory.freezeImmune(target)) {
      return false;
    }
    return true;
  }

  hasBindableMagic(player) {
    if (!player) {
      return false;
    }
    const S = server();
    if (S.client.read.spellbook(player) !== "normal") {
      return false;
    }

    const autocastSpell = S.client.read.autocastSpell(player);
    if (autocastSpell === "Ice Barrage") {
      return false;
    }
    if (autocastSpell) {
      return true;
    }
    if (S.client.read.staffEquipped(player)) {
      return true;
    }

    return S.client.read.inventory(player).some((item) =>
      Number(item?.id ?? -1) > 0 && STAFF_INTERFACES.has(data().item(item.id)?.weaponInterface));
  }

  isMeleeOpponent(target) {
    const S = server();
    if (!target || !S.client.read.isPlayer(target)) {
      return false;
    }
    if (S.client.read.staffEquipped(target)) {
      return false;
    }
    return !RANGED_WEAPON_INTERFACES.has(S.client.read.weaponInterface(target));
  }
}

module.exports = {
  PvpFreezeAndKiteNode,
};
