"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");
const { server, data, tileDistance } = require("./Game.BotScripts");
const { applyGeneratedPvpLoadout } = require("./PvpLoadoutPolicy.BotScripts");
const { getEnabledWildernessHotspots, hotspotAnchorTile } = require("./WildernessHotspotRegistry.BotScripts");

const sameTile = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y && a.z === b.z;

const RETREAT_TELEPORT_CHANCE_CONFIG = "Bots:retreatTeleportChance";
const DEFAULT_RETREAT_TELEPORT_CHANCE = 25;
const RETREAT_STEP_TILES = 12;
const RETREAT_TELEPORT_LEVEL = 20;
// The home-town teleport spells a retreating player casts (the runes come with its pack).
const RETREAT_SPELLS = Object.freeze([
  { name: "Varrock Teleport", at: Object.freeze({ x: 3213, y: 3424, z: 0 }) },
  { name: "Lumbridge Teleport", at: Object.freeze({ x: 3222, y: 3218, z: 0 }) },
  { name: "Falador Teleport", at: Object.freeze({ x: 2965, y: 3379, z: 0 }) },
]);
const RETREAT_CAST_RETRY_MS = 3000;
// A retreating bot runs before it teleports. The grace window is what gives the player
// who has nearly killed it a chance to land the kill instead of it vanishing mid-fight.
const RETREAT_RUN_GRACE_MS = 5000;

class PvpDefensiveActionNode {
  constructor(options = {}) {
    this.setPhase = options.setPhase;
    this.stopPvp = options.stopPvp;
    this.api = options.api;
    this.pvpPhase = options.pvpPhase;
  }

  tick(context) {
    const { player, state, nowMs, target } = context ?? {};
    const pvp = state?.pvp;
    if (!player || !state || !pvp) {
      return { handled: true, status: "failure" };
    }

    const S = server();
    const currentHp = S.hitpoints(player);
    if (currentHp <= 0 || S.dying(player)) {
      return { handled: true, status: "failure" };
    }
    // A script that knows its place (a minigame's arena: no teleport out) answers first.
    const own = pvp.defensive?.({ player, state, nowMs, target });
    if (own) return own;
    if (!pvp.retreat && this.shouldRetreat(player)) {
      const configuredChance = S.config(RETREAT_TELEPORT_CHANCE_CONFIG);
      const chance = Number.isInteger(configuredChance) && configuredChance >= 0 && configuredChance <= 100
        ? configuredChance : DEFAULT_RETREAT_TELEPORT_CHANCE;
      pvp.retreat = {
        tryTeleport: Math.random() * 100 < chance,
        autoRetaliate: S.autoRetaliate(player),
        teleportStarted: false,
        runUntilMs: Number(nowMs ?? 0) + RETREAT_RUN_GRACE_MS,
      };
      PvpEffects.setAutoRetaliate(player, false);
      S.clearMove(player);
      S.stopWalking(player);
    }

    if (pvp.retreat) {
      return this.retreat(player, state, nowMs, target);
    }

    if (S.forceMoving(player)) {
      this.setPhase?.(state, this.pvpPhase?.COMBAT ?? "combat");
      return { handled: true, status: "running" };
    }

    return { handled: false, status: "running" };
  }

  // The actual supplies decide when to flee, even if the last meal left high HP.
  shouldRetreat(player) {
    const S = server();
    return !S.inventory(player).some((item) => data().isFood(item?.id));
  }

  retreat(player, state, nowMs, target) {
    const pvp = state.pvp;
    const retreat = pvp.retreat;
    const running = { handled: true, status: "running" };
    this.setPhase(state, "retreating");
    const S = server();
    if (S.teleporting(player) || S.forceMoving(player)) return running;

    S.setCombatFollowing(player, null);
    S.setFollowing(player, null);
    const home = { x: state.home.x, y: state.home.y, z: state.home.z ?? 0 };
    const location = S.location(player);
    const atHome = sameTile(location, home);
    const arrived = retreat.destination && sameTile(location, retreat.destination);
    if (retreat.teleportStarted) {
      // Discard combat links from the old location only after arriving.
      if (arrived) {
        S.clearUnderAttack(player);
        // An escaped fight must not win a later death's kill credit/key.
        S.clearDamageMap(player);
      }
      retreat.teleportStarted = false;
    }
    if ((atHome || arrived) && !S.attacker(player)) {
      // Walking home while teleblocked must finish the same recovery as teleporting.
      if (S.target(player)) S.resetCombat(player);
      S.clearUnderAttack(player);
      S.clearDamageMap(player);
      S.clearMove(player);
      if (!applyGeneratedPvpLoadout(player, state, { api: this.api })) return running;
      state.virtualFoodChargesRemaining = null;
      PvpEffects.setAutoRetaliate(player, retreat.autoRetaliate);
      pvp.retreat = null;
      this.stopPvp(player, state, nowMs, "retreated");
      return { handled: true, status: "success" };
    }

    const level = !S.worldTag("pvp") && S.inWilderness(player)
      ? S.wildernessLevelAt(location.x, location.y) : 0;
    const teleblocked = S.teleblocked(player);
    const runGraceElapsed = Number(nowMs ?? 0) >= Number(retreat.runUntilMs ?? 0);
    if (retreat.tryTeleport && level < RETREAT_TELEPORT_LEVEL && !teleblocked && runGraceElapsed) {
      if (!retreat.destination) {
        const hotspots = getEnabledWildernessHotspots().filter((hotspot) =>
          tileDistance(location, hotspotAnchorTile(hotspot)) > RETREAT_STEP_TILES
        );
        retreat.destination = hotspotAnchorTile(hotspots[Math.floor(Math.random() * hotspots.length)]) ?? home;
      }
      if (S.canTeleport(player, retreat.destination, RETREAT_TELEPORT_LEVEL)) {
        if (S.target(player)) S.resetCombat(player);
        S.clearUnderAttack(player);
        // Escaping wipes the old opponent's damage so a later death credits its real killer.
        S.clearDamageMap(player);
        S.clearMove(player);
        // Teleports as a player does: casts a home-town teleport spell (it needs the runes in its pack, else
        // nothing happens and the retreat goes on on foot below).
        const spell = RETREAT_SPELLS.find((entry) => S.canTeleport(player, entry.at, RETREAT_TELEPORT_LEVEL));
        if (spell && Number(nowMs ?? 0) >= (retreat.castAtMs ?? 0)) {
          retreat.castAtMs = Number(nowMs ?? 0) + RETREAT_CAST_RETRY_MS;
          retreat.destination = spell.at;
          S.client(player).sendSpellOnTarget(spell.name);
          retreat.teleportStarted = true;
          return running;
        }
      }
    }

    if (S.frozen(player) || S.movementBlocked(player)) {
      S.clearMove(player);
      S.stopWalking(player);
      return this.fightWhileTrapped(player, state, nowMs, target);
    }
    const pending = S.pendingMove(player);
    if (pending?.noPathAttempts > 0 && pending.nextDispatchAtMs > nowMs &&
        S.walkQueueSize(player) === 0) {
      this.fightWhileTrapped(player, state, nowMs, target);
      return running;
    }
    if (S.target(player)) S.resetCombat(player);
    PvpEffects.setRunning(player, S.runEnergy(player) > 0);
    if (level < RETREAT_TELEPORT_LEVEL && !S.attacker(player)) {
      S.queueRoute(player, home.x, home.y, {
        state, reason: "pvp_retreat_return",
      });
      return running;
    }
    // Run below the teleport limit in deep Wilderness. At lower levels, flee the pursuer.
    const pursuer = S.attacker(player) ?? target;
    const attackerLocation = pursuer ? S.location(pursuer) : null;
    const dx = attackerLocation ? Math.sign(location.x - attackerLocation.x) : 1;
    const dy = attackerLocation ? Math.sign(location.y - attackerLocation.y) : 0;
    const deep = level >= RETREAT_TELEPORT_LEVEL;
    const targetX = location.x + (deep ? 0 : (dx || (dy ? 0 : 1)) * RETREAT_STEP_TILES);
    const targetY = location.y + (deep ? -RETREAT_STEP_TILES : dy * RETREAT_STEP_TILES);
    S.queueRoute(player, targetX, targetY, { state, reason: "pvp_retreat" });
    return running;
  }

  fightWhileTrapped(player, state, nowMs, target) {
    const S = server();
    const attacker = S.attacker(player) ?? target;
    if (!attacker || !S.canAttack(player, attacker)) {
      return { handled: true, status: "running" };
    }
    state.pvp.targetPlayer = attacker;
    state.pvp.targetUsername = S.name(attacker);
    state.pvp.endsAt = Math.max(state.pvp.endsAt ?? 0, nowMs + 30000);
    if (S.target(player) !== attacker) PvpEffects.attack(player, attacker);
    return { handled: false, status: "running" };
  }
}

module.exports = {
  PvpDefensiveActionNode,
  RETREAT_TELEPORT_CHANCE_CONFIG,
  DEFAULT_RETREAT_TELEPORT_CHANCE,
};
