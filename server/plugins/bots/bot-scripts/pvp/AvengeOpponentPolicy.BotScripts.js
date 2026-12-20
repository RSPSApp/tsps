"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");
const Briefing = require("../Briefing.BotScripts");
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
    const currentTarget = S.client.read.target(bot);
    const currentAttacker = S.client.read.attacker(bot);
    const pvpTargetUsername = state?.pvp?.targetUsername;
    const victimUsername = S.client.read.name(victim);
    const targetingVictim =
      currentTarget === victim ||
      currentAttacker === victim ||
      state?.pvp?.targetPlayer === victim ||
      (victimUsername && pvpTargetUsername === victimUsername);
    if (!targetingVictim) {
      return;
    }
    PvpEffects.stand(bot);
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
    if (Briefing.of(S).owner === S.client.read.name(candidate).toLowerCase()) {
      return true;
    }
    // Another of the plan's bots is a friend (its roster is the briefing's; a client cannot see a player's clan).
    return Briefing.isBot(S, candidate);
  }

  resolveRealPlayerTarget(bot, realDamagerEntries, distanceTiles) {
    if (!bot || !Array.isArray(realDamagerEntries) || realDamagerEntries.length === 0) {
      return null;
    }
    const S = server();
    const botLoc = S.client.read.location(bot);
    const botInstance = Briefing.instance(S, bot);
    let bestTarget = null;
    let bestDamage = -1;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const entry of realDamagerEntries) {
      const candidate = entry?.player;
      if (!candidate || candidate === bot || Briefing.isBot(S, candidate)) {
        continue;
      }
      if (this.isFriendlyTarget(bot, candidate)) {
        continue;
      }
      if (!S.client.read.online(candidate) || S.client.read.healthRatio(candidate) <= 0) {
        continue;
      }
      if (Briefing.instance(S, candidate) !== botInstance) {
        continue;
      }
      const candidateLoc = S.client.read.location(candidate);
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
    const isMultiEngagement = S.client.queries.inMulti(bot) && S.client.queries.inMulti(target);
    if (!isMultiEngagement) {
      // Someone else alive and in the world holds the target (attacking, attacked by or following it).
      const occupies = (other) => !!other && other !== bot && S.client.read.online(other) && S.client.read.healthRatio(other) > 0;
      if (occupies(S.client.read.target(target)) || occupies(S.client.read.attacker(target))) {
        return false;
      }
    }
    if (!S.client.queries.canAttack(bot, target)) {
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
    PvpEffects.attack(bot, target);
    return true;
  }

  handle({ killer, victim, nowMs = Date.now() }) {
    if (!victim) {
      return;
    }
    const S = server();
    if (!S.client.queries.inWilderness(victim) || (killer && !S.client.queries.inWilderness(killer))) {
      return;
    }

    const damageEntries = Briefing.recentDamagers(S, victim);
    if (damageEntries.length === 0) {
      return;
    }

    const realDamagerEntries = damageEntries.filter(
      (entry) => !entry?.player || !Briefing.isBot(S, entry.player)
    );
    const botDamagerEntries = damageEntries.filter(
      (entry) =>
        entry?.player &&
        entry.player !== victim &&
        Briefing.isBot(S, entry.player)
    );
    if (realDamagerEntries.length === 0 || botDamagerEntries.length === 0) {
      return;
    }

    for (const entry of botDamagerEntries) {
      const bot = entry?.player;
      if (!bot || !S.client.read.online(bot) || S.client.read.healthRatio(bot) <= 0) {
        continue;
      }
      const state = this.botStatesByName.get(S.client.read.name(bot));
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
      if (!S.client.read.online(bot) || S.client.read.healthRatio(bot) <= 0) return;
      this.clearDeadVictimCombatState(bot, state, victim);
      const target = this.resolveRealPlayerTarget(
        bot,
        realDamagerEntries,
        Number(this.config.pjObserveDistanceTiles ?? 12)
      );
      if (target) {
        if (this.engageImmediately(bot, state, target, nowMs) && target === killer) {
          S.client.read.forceChat(bot, "You stole my kill!");
        }
      }
    }
  }
}

module.exports = {
  AvengeOpponentPolicy,
};
