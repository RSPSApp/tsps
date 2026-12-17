"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");

const { server } = require("./Game.BotScripts");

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
    const attacker = S.read.attacker(player);
    if (attacker && S.read.isPlayer(attacker) &&
        (attacker !== pvp.targetPlayer || S.read.target(player) !== attacker) &&
        this.isValidTarget?.(player, attacker) &&
        S.queries.canAttack(player, attacker)) {
      pvp.targetPlayer = attacker;
      pvp.targetUsername = S.read.name(attacker);
      pvp.endsAt = Math.max(pvp.endsAt ?? 0, nowMs + 30_000);
      if (S.read.target(player) !== attacker) PvpEffects.attack(player, attacker);
      return;
    }
    // A monster hitting it (the Wilderness has plenty): a player fights back as a client would, with
    // an Attack click, unless it is busy with a live player opponent.
    if (attacker && !S.read.isPlayer(attacker) && S.read.healthRatio(attacker) > 0 &&
        S.read.target(player) !== attacker) {
      const foe = pvp.targetPlayer;
      const fightingPlayer = !!foe && S.read.isPlayer(foe) && S.read.online(foe) && S.read.healthRatio(foe) > 0 &&
        S.read.target(player) === foe;
      if (!fightingPlayer) PvpEffects.attack(player, attacker);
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
    if (S.read.healthRatio(player) <= 0) {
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

    const isMultiEngagement = S.queries.inMulti(player) && S.queries.inMulti(target);
    // Someone else alive and in the world holds the target (attacking, attacked by or following it).
    const occupies = (other) => !!other && other !== player && S.read.online(other) && S.read.healthRatio(other) > 0;
    const hasOtherOccupant =
      occupies(S.read.target(target)) || occupies(S.read.attacker(target));
    if (!isMultiEngagement && hasOtherOccupant && !S.queries.canAttack(player, target)) {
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
