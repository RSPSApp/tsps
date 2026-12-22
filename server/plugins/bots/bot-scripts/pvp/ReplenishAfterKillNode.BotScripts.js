"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");
const { server, data, tileDistance } = require("./Game.BotScripts");

const { PvpProfileId } = require("./PvpProfileRegistry.BotScripts");
const { isVisibleRealPlayer } = require("./PvpTargetFilters.BotScripts");
const { EatFoodActionNode } = require("./EatFoodActionNode.BotScripts");
const { usesSmiteOnlyPrayers } = require("./WildernessHotspotRegistry.BotScripts");

const PROTECTION_DURATION_MS = 10_000;
const RUNNING = Object.freeze({ handled: false, status: "running" });

class ReplenishAfterKillNode {
  constructor(botStatesByName, api) {
    this.api = api;
    this.eatFoodActionNode = new EatFoodActionNode(botStatesByName, api);
  }

  tick(context) {
    const { player, state } = context ?? {};
    const pvp = state?.pvp;
    if (!player || !state || !pvp) {
      return RUNNING;
    }
    const smiteOnly = usesSmiteOnlyPrayers(player, state);
    if (smiteOnly) {
      for (const prayerId of data().protectionPrayers) {
        if (server().client.read.prayerActive(player, prayerId)) {
          PvpEffects.prayerOff(player, prayerId);
          pvp.nextPrayerReviewAt = 0;
        }
      }
      pvp.replenishPrayerId = null;
      pvp.replenishPrayerUntil = 0;
    }
    this.clearExpiredPrayerProtection(player, pvp);
    if (pvp.replenishAfterKillPending !== true) {
      return RUNNING;
    }

    pvp.replenishAfterKillPending = false;
    this.eatFoodActionNode.tick(context);
    if (smiteOnly) {
      return RUNNING;
    }

    const profileId = pvp.profileId;
    if (profileId !== PvpProfileId.VETERAN && profileId !== PvpProfileId.ELITE) {
      return RUNNING;
    }

    const closestRealPlayer = this.findClosestRealLocalPlayer(player);
    if (!closestRealPlayer) {
      return RUNNING;
    }

    const prayerId =
      profileId === PvpProfileId.ELITE
        ? this.resolveProtectPrayerForTarget(closestRealPlayer)
        : data().prayers.PROTECT_FROM_MELEE;

    PvpEffects.prayerOn(player, prayerId);
    pvp.replenishPrayerId = prayerId;
    pvp.replenishPrayerUntil = Date.now() + PROTECTION_DURATION_MS;
    return RUNNING;
  }

  clearExpiredPrayerProtection(player, pvp) {
    const expiresAt = Number(pvp?.replenishPrayerUntil ?? 0);
    if (!Number.isFinite(expiresAt) || expiresAt <= 0 || Date.now() < expiresAt) {
      return;
    }
    const prayerId = Number(pvp?.replenishPrayerId);
    if (Number.isInteger(prayerId) && server().client.read.prayerActive(player, prayerId)) {
      PvpEffects.prayerOff(player, prayerId);
    }
    pvp.replenishPrayerId = null;
    pvp.replenishPrayerUntil = 0;
  }

  findClosestRealLocalPlayer(player) {
    const S = server();
    // The world's nearby players: a bot has no client, so its client-side local player list stays empty.
    const localPlayers = S.client.read.nearbyPlayers(player);
    const playerLoc = S.client.read.location(player);
    let bestTarget = null;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const candidate of localPlayers) {
      if (!isVisibleRealPlayer(player, candidate)) {
        continue;
      }
      const candidateLoc = S.client.read.location(candidate);
      const distance = playerLoc && candidateLoc ? tileDistance(playerLoc, candidateLoc) : 9999;
      if (distance < bestDistance) {
        bestTarget = candidate;
        bestDistance = distance;
      }
    }

    return bestTarget;
  }

  resolveProtectPrayerForTarget(target) {
    // The opponent's style as a client reads it: from the weapon it is seen wielding.
    const weapon = String(server().client.read.weaponInterface(target) ?? "");
    const style = /STAFF|WAND/.test(weapon) ? "magic" : /BOW|DART|KNIFE|THROW|BLOWPIPE|CHINCHOMPA/.test(weapon) ? "ranged" : "melee";
    return data().protectingPrayer(style);
  }
}

module.exports = {
  ReplenishAfterKillNode,
};
