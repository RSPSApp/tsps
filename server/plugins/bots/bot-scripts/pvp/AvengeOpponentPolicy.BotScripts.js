"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");
const { server, tileDistance } = require("./Game.BotScripts");
const { applyGeneratedPvpLoadout } = require("./PvpLoadoutPolicy.BotScripts");
const { scheduleCombatAction, scheduleReviewTimers } = require("./PvpTimingPolicy.BotScripts");
const { isPvpOnlyBotState } = require("../BotState.BotScripts");
const { setModePvp, queueOwnTurn } = require("../BotState.BotScripts");
const IMMEDIATE_PJ_DURATION_MS = 30000;

class AvengeOpponentPolicy {
  constructor(options = {}) {
    this.botStatesByName = options.botStatesByName ?? new Map();
    this.behaviorMode = options.behaviorMode ?? {};
    this.config = options.config ?? {};
  }

  isPersistentPvpState(state) {
    return isPvpOnlyBotState(state);
  }

  clearDeadVictimCombatState(bot, state, victim) {
    if (!bot || !state || !victim) {
      return;
    }
    const S = server();
    const currentTarget = S.target(bot);
    const currentAttacker = S.attacker(bot);
    const following = S.combatFollowing(bot);
    const pvpTargetUsername = state?.pvp?.targetUsername;
    const victimUsername = S.name(victim);
    const targetingVictim =
      currentTarget === victim ||
      currentAttacker === victim ||
      following === victim ||
      state?.pvp?.targetPlayer === victim ||
      (victimUsername && pvpTargetUsername === victimUsername);
    if (!targetingVictim) {
      return;
    }
    S.resetCombat(bot);
    S.clearUnderAttack(bot);
    S.setFollowing(bot, null);
    S.setCombatFollowing(bot, null);
    S.clearInteraction(bot);
    S.stopWalking(bot);
    if (state?.pvp) {
      state.pvp.targetPlayer = null;
      state.pvp.targetUsername = null;
      state.pvp.currentTargetScore = 0;
      state.pvp.targetLockUntil = 0;
    }
  }

  isFriendlyTarget(bot, candidate) {
    if (!bot || !candidate) {
      return false;
    }
    const S = server();
    if (S.owner(bot) === S.name(candidate)) {
      return true;
    }
    const botClan = S.clanChannel(bot);
    return botClan != null && S.clanChannel(candidate) === botClan;
  }

  resolveRealPlayerTarget(bot, realDamagerEntries, distanceTiles) {
    if (!bot || !Array.isArray(realDamagerEntries) || realDamagerEntries.length === 0) {
      return null;
    }
    const S = server();
    const botLoc = S.location(bot);
    const botInstance = S.instance(bot);
    let bestTarget = null;
    let bestDamage = -1;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const entry of realDamagerEntries) {
      const candidate = entry?.player;
      if (!candidate || candidate === bot || S.isBot(candidate)) {
        continue;
      }
      if (this.isFriendlyTarget(bot, candidate)) {
        continue;
      }
      if (!S.online(candidate) || S.hitpoints(candidate) <= 0) {
        continue;
      }
      if (S.instance(candidate) !== botInstance) {
        continue;
      }
      const candidateLoc = S.location(candidate);
      if (!botLoc || !candidateLoc || botLoc.z !== candidateLoc.z || tileDistance(botLoc, candidateLoc) > distanceTiles) {
        continue;
      }
      const distance = tileDistance(botLoc, candidateLoc);
      const damage = Number(entry?.damage ?? 0);
      if (damage > bestDamage || (damage === bestDamage && distance < bestDistance)) {
        bestTarget = candidate;
        bestDamage = damage;
        bestDistance = distance;
      }
    }
    return bestTarget;
  }

  engageImmediately(bot, state, target, nowMs) {
    if (!bot || !state || !state.pvp || !target) {
      return false;
    }
    const S = server();
    const isMultiEngagement = S.inMulti(bot) && S.inMulti(target);
    if (!isMultiEngagement) {
      // Someone else alive and in the world holds the target (attacking, attacked by or following it).
      const occupies = (other) => !!other && other !== bot && S.online(other) && S.hitpoints(other) > 0;
      if (occupies(S.target(target)) || occupies(S.attacker(target)) || occupies(S.combatFollowing(target))) {
        return false;
      }
    }
    if (!S.canAttack(bot, target)) {
      return false;
    }
    const durationMs = Math.max(
      1000,
      Number(this.config.immediatePjDurationMs ?? IMMEDIATE_PJ_DURATION_MS)
    );
    if (
      !setModePvp(
        bot,
        state,
        target,
        nowMs,
        durationMs,
        this.behaviorMode,
        { allowInCombatTransition: true }
      )
    ) {
      return false;
    }

    state.pvp.phase = "combat";
    state.pvp.pjTargetUsername = null;
    state.pvp.pjExpiresAt = 0;
    state.pvp.pjVictimUsername = null;
    state.pvp.pjVictimExpiresAt = 0;
    scheduleCombatAction(state, nowMs);
    scheduleReviewTimers(state, nowMs);
    applyGeneratedPvpLoadout(bot, state);
    S.stopWalking(bot);
    PvpEffects.attack(bot, target);
    return true;
  }

  handle({ killer, victim, nowMs = Date.now() }) {
    if (!victim) {
      return;
    }
    const S = server();
    if (!S.inWilderness(victim) || (killer && !S.inWilderness(killer))) {
      return;
    }

    const damageEntries = S.recentDamagers(victim);
    if (damageEntries.length === 0) {
      return;
    }

    const realDamagerEntries = damageEntries.filter(
      (entry) => !entry?.player || !S.isBot(entry.player)
    );
    const botDamagerEntries = damageEntries.filter(
      (entry) =>
        entry?.player &&
        entry.player !== victim &&
        S.isBot(entry.player)
    );
    if (realDamagerEntries.length === 0 || botDamagerEntries.length === 0) {
      return;
    }

    for (const entry of botDamagerEntries) {
      const bot = entry?.player;
      if (!bot || !S.online(bot) || S.hitpoints(bot) <= 0) {
        continue;
      }
      const state = this.botStatesByName.get(S.name(bot));
      if (!this.isPersistentPvpState(state)) {
        continue;
      }
      // The kill is the world's event: each bot that dealt damage reacts on its own turn.
      queueOwnTurn(state, () => this.react(bot, state, victim, realDamagerEntries, killer, nowMs));
    }
  }

  /** On the bot's own turn: drop the dead victim, then go after the real player who was on it. */
  react(bot, state, victim, realDamagerEntries, killer, nowMs) {
    const S = server();
    {
      if (!S.online(bot) || S.hitpoints(bot) <= 0) return;
      this.clearDeadVictimCombatState(bot, state, victim);
      const target = this.resolveRealPlayerTarget(
        bot,
        realDamagerEntries,
        Number(this.config.pjObserveDistanceTiles ?? 12)
      );
      if (target) {
        if (this.engageImmediately(bot, state, target, nowMs) && target === killer) {
          S.forceChat(bot, "You stole my kill!");
        }
      }
    }
  }
}

module.exports = {
  AvengeOpponentPolicy,
};
