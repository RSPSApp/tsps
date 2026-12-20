"use strict";

const { getPvpProfile, listPvpProfiles } = require("./PvpProfileRegistry.BotScripts");
const { getKit, kitStyle, pickKit } = require("./PvpKits.BotScripts");
const { server } = require("./Game.BotScripts");
const { getWildernessHotspot } = require("./WildernessHotspotRegistry.BotScripts");

function choose(values) {
  return values[Math.floor(Math.random() * values.length)] ?? null;
}

/**
 * The kits a bot may draw: its hotspot's (free-to-play or not, its combat band) or, roaming,
 * members kits on a members world unless `excludeF2p` is false. `band` overrides the hotspot's.
 */
function kitOptions({ hotspotId = null, band = null, style = null, profile = null, excludeF2p = true } = {}) {
  const hotspot = hotspotId ? getWildernessHotspot(hotspotId) : null;
  return {
    f2p: hotspot ? hotspot.f2p : excludeF2p && server().client.queries.membersWorld() ? false : null,
    band: band ?? hotspot?.combatLevelRange ?? null,
    style,
    profile,
  };
}

/** A kit for these options (kitOptions), loosening the band and then the style when none fits. */
function drawKit(options) {
  const wanted = kitOptions(options);
  return pickKit(wanted) ?? pickKit({ ...wanted, band: null }) ?? pickKit({ ...wanted, band: null, style: null });
}

/**
 * A PvP bot's assignment: its profile, kit and hotspot (null roams). `profileId` and `kitId` pin
 * those; otherwise the profile is one its hotspot allows and the kit is drawn for the hotspot's
 * band (or `band`) in `style`.
 */
function buildPvpMetadata({ hotspotId = null, profileId = null, kitId = null, style = null, band = null, excludeF2p = true } = {}) {
  const hotspot = hotspotId ? getWildernessHotspot(hotspotId) : null;
  const profiles = hotspot?.allowedProfiles?.length ? hotspot.allowedProfiles : listPvpProfiles().map((entry) => entry.id);
  const profile = getPvpProfile(profileId ?? choose(profiles));
  const kit = getKit(kitId) ?? drawKit({ hotspotId, band, style, profile, excludeF2p });
  return {
    profileId: profile.id,
    kitId: kit?.id ?? null,
    hotspotId,
    engagementStyle: hotspotId ? "hotspot" : "roaming",
    preferredCombatStyle: kit ? kitStyle(kit) : "melee",
    escapeThreshold: profile.retreatHpRatio,
    riskTolerance: profile.riskTolerance,
    confidenceTier: profile.confidenceTier,
    ...(band ? { combatLevelRange: band } : {}),
  };
}

function assignPvpMetadata(state, options = {}) {
  if (!state?.pvp) {
    return state;
  }
  const metadata =
    options?.metadata && typeof options.metadata === "object"
      ? options.metadata
      : buildPvpMetadata(options);
  state.pvp.profileId = metadata.profileId;
  state.pvp.kitId = metadata.kitId;
  state.pvp.hotspotId = metadata.hotspotId;
  state.pvp.engagementStyle = metadata.engagementStyle;
  state.pvp.preferredCombatStyle = metadata.preferredCombatStyle;
  state.pvp.escapeThreshold = metadata.escapeThreshold;
  state.pvp.riskTolerance = metadata.riskTolerance;
  state.pvp.confidenceTier = metadata.confidenceTier;
  if (metadata.combatLevelRange) state.pvp.combatLevelRange = metadata.combatLevelRange;
  return state;
}

module.exports = {
  assignPvpMetadata,
  buildPvpMetadata,
  drawKit,
  getPvpProfile,
  getWildernessHotspot,
};
