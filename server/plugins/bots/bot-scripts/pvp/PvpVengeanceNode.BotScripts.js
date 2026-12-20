"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");
const { isF2pKit, VENGEANCE_RUNES } = require("./PvpKits.BotScripts");
const { server, data, tileDistance } = require("./Game.BotScripts");

const PROFILE_VENGEANCE_USE_CHANCE = Object.freeze({
  novice: 0.34,
  standard: 0.56,
  veteran: 0.78,
  elite: 0.92,
});

function randomInRange(min, max) {
  const lower = Math.min(min, max);
  const upper = Math.max(min, max);
  return lower + Math.floor(Math.random() * (upper - lower + 1));
}

function isEngagedWithTarget(player, target) {
  if (!player || !target) {
    return false;
  }
  const S = server();
  return !!(
    S.client.read.target(player) === target ||
    S.client.read.attacker(player) === target ||
    S.client.read.target(target) === player ||
    S.client.read.attacker(target) === player
  );
}

function resolvePrecastDistance(profile) {
  const chaseDistance = Number(profile?.chaseDistanceTiles ?? 8);
  if (!Number.isFinite(chaseDistance)) {
    return 7;
  }
  return Math.max(6, Math.min(10, Math.floor(chaseDistance)));
}

class PvpVengeanceNode {
  constructor(options = {}) {
    this.setPhase = options.setPhase;
    this.scheduleCombatAction = options.scheduleCombatAction;
    this.getProfile = options.getProfile;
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
    const S = server();
    if (S.client.read.spellbook(player) !== "lunar") {
      return { handled: false, status: "running" };
    }
    if (nowMs < Number(pvp.nextVengeanceAttemptAt ?? 0)) {
      return { handled: false, status: "running" };
    }
    if (
      !S.client.read.online(target) ||
      S.client.read.healthRatio(target) <= 0 ||
      S.client.read.healthRatio(player) <= 0
    ) {
      return { handled: false, status: "running" };
    }
    if (S.client.read.hasVengeance(player)) {
      pvp.nextVengeanceAttemptAt = nowMs + randomInRange(1200, 2200);
      return { handled: false, status: "running" };
    }
    if (!S.client.read.vengeanceReady(player)) {
      pvp.nextVengeanceAttemptAt = nowMs + randomInRange(900, 1800);
      return { handled: false, status: "running" };
    }

    const profile = this.getProfile?.(state) ?? null;
    const useChance =
      PROFILE_VENGEANCE_USE_CHANCE[profile?.id ?? ""] ??
      PROFILE_VENGEANCE_USE_CHANCE.standard;
    if (Math.random() > useChance) {
      pvp.nextVengeanceAttemptAt = nowMs + randomInRange(1200, 2600);
      return { handled: false, status: "running" };
    }

    const here = S.client.read.location(player), there = S.client.read.location(target);
    const distance = here && there ? tileDistance(here, there) : 99;
    const engaged = isEngagedWithTarget(player, target);
    if (!engaged && distance > resolvePrecastDistance(profile)) {
      pvp.nextVengeanceAttemptAt = nowMs + randomInRange(1000, 1900);
      return { handled: false, status: "running" };
    }

    // A refused cast for missing runes or Magic level interrupts the current attack.
    if (S.client.read.level(player, "magic") < 94 || S.client.read.maxLevel(player, "defence") < 40) return { handled: false, status: "running" };
    if (!pvp.ownGear) {
      const inventory = S.client.read.inventory(player);
      if (!Object.entries(VENGEANCE_RUNES).every(([key, amount]) =>
        inventory.some(entry => entry?.id === data().items[key] && entry.amount >= amount))) {
        return { handled: false, status: "running" };
      }
    }
    PvpEffects.castSelf(player, "Vengeance");
    if (S.client.read.hasVengeance(player)) {
      pvp.lastVengeanceAt = nowMs;
      pvp.nextVengeanceAttemptAt = nowMs + randomInRange(1800, 3200);
      this.setPhase?.(state, this.pvpPhase?.COMBAT ?? "combat");
      return { handled: true, status: "running" };
    }

    pvp.nextVengeanceAttemptAt = nowMs + randomInRange(1600, 3200);
    return { handled: false, status: "running" };
  }
}

module.exports = {
  PvpVengeanceNode,
};
