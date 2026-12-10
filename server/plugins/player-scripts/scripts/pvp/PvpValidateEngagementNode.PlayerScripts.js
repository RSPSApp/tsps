"use strict";

const PvpEffects = require("./PvpEffects.PlayerScripts");

const { server } = require("./Game.PlayerScripts");

class PvpValidateEngagementNode {
  constructor(options = {}) {
    this.behaviorMode = options.behaviorMode;
    this.setPhase = options.setPhase;
    this.stopPvp = options.stopPvp;
    this.resolveTargetPlayer = options.resolveTargetPlayer;
    this.isValidTarget = options.isValidTarget;
    this.isActivelyEngagedWithTarget = options.isActivelyEngagedWithTarget;
    this.randomInRange = options.randomInRange;
    this.pvpPhase = options.pvpPhase;
    this.isPvpOnly = options.isPvpOnly;
    this.resetSeekingState = options.resetSeekingState;
  }

  retaliate(context) {
    const { player, state, nowMs } = context ?? {};
    const pvp = state?.pvp;
    if (!player || !pvp || pvp.retreat) return;
    // Bot attacks bypass the player-click reaction hook; defend against the actual attacker.
    const S = server();
    const attacker = S.attacker(player);
    if (attacker && S.isPlayer(attacker) &&
        (attacker !== pvp.targetPlayer || S.target(player) !== attacker) &&
        this.isValidTarget?.(player, attacker) &&
        S.canAttack(player, attacker)) {
      pvp.targetPlayer = attacker;
      pvp.targetUsername = S.name(attacker);
      pvp.endsAt = Math.max(pvp.endsAt ?? 0, nowMs + 30_000);
      if (S.target(player) !== attacker) PvpEffects.attack(player, attacker);
    }
  }

  tick(context) {
    const { player, state, nowMs } = context ?? {};
    const pvp = state?.pvp;
    const pvpOnly = this.isPvpOnly?.(state) === true;
    if (!player || !state || !pvp) {
      return { handled: true, status: "failure", target: null };
    }
    this.retaliate(context);
    if (!pvp.targetUsername) {
      this.setPhase?.(state, this.pvpPhase?.SEEKING ?? "seeking");
      if (pvpOnly) {
        this.resetSeekingState?.(player, state, nowMs, "missing_target");
      } else {
        this.stopPvp?.(player, state, nowMs, "missing_target");
      }
      return { handled: true, status: "success", target: null };
    }

    const S = server();
    if (S.hitpoints(player) <= 0) {
      this.setPhase?.(state, this.pvpPhase?.DEAD ?? "dead");
      this.stopPvp?.(player, state, nowMs, "dead");
      return { handled: true, status: "success", target: null };
    }

    const target = this.resolveTargetPlayer?.(state) ?? null;
    if (!this.isValidTarget?.(player, target)) {
      this.setPhase?.(state, this.pvpPhase?.SEEKING ?? "seeking");
      if (pvpOnly) {
        this.resetSeekingState?.(player, state, nowMs, "invalid_target");
      } else {
        this.stopPvp?.(player, state, nowMs, "invalid_target");
      }
      return { handled: true, status: "success", target: null };
    }

    if (nowMs >= (pvp.endsAt ?? 0)) {
      if (this.isActivelyEngagedWithTarget?.(player, target)) {
        pvp.endsAt = nowMs + this.randomInRange?.(8000, 15000);
      } else {
        this.setPhase?.(state, this.pvpPhase?.IDLE ?? "idle");
        if (pvpOnly) {
          this.resetSeekingState?.(player, state, nowMs, "expired");
        } else {
          this.stopPvp?.(player, state, nowMs, "expired");
        }
        return { handled: true, status: "success", target: null };
      }
    }

    const isMultiEngagement = S.inMulti(player) && S.inMulti(target);
    // Someone else alive and in the world holds the target (attacking, attacked by or following it).
    const occupies = (other) => !!other && other !== player && S.online(other) && S.hitpoints(other) > 0;
    const hasOtherOccupant =
      occupies(S.target(target)) || occupies(S.attacker(target)) || occupies(S.combatFollowing(target));
    if (!isMultiEngagement && hasOtherOccupant && !S.canAttack(player, target)) {
      this.setPhase?.(state, this.pvpPhase?.SEEKING ?? "seeking");
      if (pvpOnly) {
        this.resetSeekingState?.(player, state, nowMs, "target_in_other_combat");
      } else {
        this.stopPvp?.(player, state, nowMs, "target_in_other_combat");
      }
      return { handled: true, status: "success", target: null };
    }

    return { handled: false, status: "running", target };
  }
}

module.exports = {
  PvpValidateEngagementNode,
};
