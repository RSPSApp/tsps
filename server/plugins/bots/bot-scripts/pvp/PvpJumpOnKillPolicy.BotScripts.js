"use strict";

const { server, tileDistance } = require("./Game.BotScripts");
const Briefing = require("../Briefing.BotScripts");
const { isPvpOnlyBotState } = require("../BotState.BotScripts");

const IMMEDIATE_PJ_DURATION_MS = 30000;
const DEFAULT_PJ_USE_CHANCE_BY_PROFILE = Object.freeze({
  novice: 0.42,
  standard: 0.66,
  veteran: 0.88,
  elite: 1,
});
const DEFAULT_PJ_MAX_RESPONDERS = 3;

class PvpJumpOnKillPolicy {
  constructor(options = {}) {
    this.botStatesByName = options.botStatesByName ?? new Map();
    this.behaviorMode = options.behaviorMode ?? {};
    this.config = options.config ?? {};
  }

  isPersistentPvpState(state) {
    return isPvpOnlyBotState(state);
  }

  resolvePrimaryRealPlayerDamager(victim, killer) {
    const S = server();
    if (killer && !Briefing.isBot(S, killer) && S.client.read.online(killer) && S.client.read.healthRatio(killer) > 0) {
      return killer;
    }

    const damageEntries = victim ? Briefing.recentDamagers(S, victim) : [];
    let bestTarget = null;
    let bestDamage = -1;

    for (const entry of damageEntries) {
      const target = entry?.player;
      if (!target || Briefing.isBot(S, target)) {
        continue;
      }
      if (!S.client.read.online(target) || S.client.read.healthRatio(target) <= 0) {
        continue;
      }

      const damage = Number(entry?.damage ?? 0);
      if (damage > bestDamage) {
        bestTarget = target;
        bestDamage = damage;
      }
    }

    return bestTarget;
  }

  getPjUseChance(state) {
    const profileId = state?.pvp?.profileId ?? "standard";
    const configuredChance =
      this.config?.pjUseChanceByProfile?.[profileId] ??
      DEFAULT_PJ_USE_CHANCE_BY_PROFILE[profileId] ??
      DEFAULT_PJ_USE_CHANCE_BY_PROFILE.standard;
    if (!Number.isFinite(configuredChance)) {
      return DEFAULT_PJ_USE_CHANCE_BY_PROFILE.standard;
    }
    return Math.max(0, Math.min(1, configuredChance));
  }

  shouldUsePj(state) {
    return Math.random() <= this.getPjUseChance(state);
  }

  resolveNearbyJumpBots(victim, target, distanceTiles, maxResponders) {
    if (!victim || !target) {
      return [];
    }

    const S = server();
    const nearbyPlayers = S.client.read.nearbyPlayers(victim);
    const victimLoc = S.client.read.location(victim);
    const victimInstance = Briefing.instance(S, victim);
    const candidates = [];

    for (const candidate of nearbyPlayers) {
      if (!candidate || candidate === victim || candidate === target) {
        continue;
      }
      if (!Briefing.isBot(S, candidate) || !S.client.read.online(candidate)) {
        continue;
      }
      if (S.client.read.healthRatio(candidate) <= 0) {
        continue;
      }
      if (Briefing.instance(S, candidate) !== victimInstance) {
        continue;
      }
      // A jump-on-kill response is still a Wilderness attack: only bots that may actually
      // attack the real player at this depth join in. Otherwise a low-level bystander turns
      // at a player it can never hit, and core refuses it a tick later (#5329).
      if (!S.client.queries.inLevelRange(candidate, target)) {
        continue;
      }

      const state = this.botStatesByName.get(S.client.read.name(candidate));
      if (!this.isPersistentPvpState(state)) {
        continue;
      }
      if (!this.shouldUsePj(state)) {
        continue;
      }

      const candidateLoc = S.client.read.location(candidate);
      if (!victimLoc || !candidateLoc || victimLoc.z !== candidateLoc.z) {
        continue;
      }
      const distance = tileDistance(victimLoc, candidateLoc);
      if (distance > distanceTiles) {
        continue;
      }
      candidates.push({ bot: candidate, state, distance });
    }

    candidates.sort((left, right) => left.distance - right.distance);
    return candidates.slice(0, Math.max(1, maxResponders));
  }

  signalJump(bot, state, target, nowMs) {
    if (!bot || !state?.pvp || !target) {
      return false;
    }
    if (state.mode !== this.behaviorMode.PVP) {
      return false;
    }

    const durationMs = Math.max(
      1000,
      Number(this.config.immediatePjDurationMs ?? IMMEDIATE_PJ_DURATION_MS)
    );
    const targetUsername = server().client.read.name(target);
    if (!targetUsername) {
      return false;
    }
    if (!server().client.queries.inLevelRange(bot, target)) {
      return false;
    }

    state.pvp.pjTargetUsername = targetUsername;
    state.pvp.pjExpiresAt = nowMs + durationMs;
    state.pvp.pjVictimUsername = null;
    state.pvp.pjVictimExpiresAt = 0;
    state.pvp.nextActionAt = nowMs;
    return true;
  }

  handle({ killer, victim, nowMs = Date.now() }) {
    const S = server();
    if (!victim || !Briefing.isBot(S, victim) || !S.client.queries.inWilderness(victim)) {
      return;
    }

    const target = this.resolvePrimaryRealPlayerDamager(victim, killer);
    if (!target || !S.client.queries.inWilderness(target)) {
      return;
    }

    const jumpCandidates = this.resolveNearbyJumpBots(
      victim,
      target,
      Number(this.config.pjObserveDistanceTiles ?? 12),
      Number(this.config.pjMaxResponders ?? DEFAULT_PJ_MAX_RESPONDERS)
    );
    if (jumpCandidates.length === 0) {
      return;
    }

    for (const candidate of jumpCandidates) {
      this.signalJump(candidate.bot, candidate.state, target, nowMs);
    }
  }
}

module.exports = {
  PvpJumpOnKillPolicy,
};
