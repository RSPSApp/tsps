"use strict";

// Bot script: PvP. The PvP brain (brain/pvp, behaviours/nodes/pvp, behaviours/policies/Pvp*)
// decides every turn; each decision reaches the game as the click a player's client sends
// (PvpEffects, through this script's SDK). It is a tick script, so as a deployed routine it runs
// inside the bot's turn and its clicks act at once: it reads the result in the same tick (a prayer
// switched on, a brew drunk) as the brain always has.
//
// Deploy it like any script (::bots, the panel, deploy_bots, set_bot_routine). A bot deployed on
// it starts as a PvP bot: a profile, a loadout and a hotspot are drawn for it, and the parameters
// below pin any of them. On a bot that was not a PvP bot it fights with what it has, unless a
// loadout is named.

const { pvpTurn, pvpRuntime } = require("../brain/pvp/PvpFight.PlayerBots");
const PvpEffects = require("./pvp/PvpEffects.PlayerBots");
const { listPvpProfiles } = require("../behaviours/pvp/PvpProfileRegistry.PlayerBots");
const { listPvpLoadouts } = require("../behaviours/pvp/PvpLoadoutRegistry.PlayerBots");
const { listWildernessHotspots } = require("../behaviours/pvp/WildernessHotspotRegistry.PlayerBots");
const {
  assignPvpMetadata, buildHotspotPvpMetadata, buildRoamingPvpMetadata, getPvpLoadout, getPvpProfile,
} = require("../behaviours/pvp/PvpAssignment.PlayerBots");

const ANY = "any";

function chosen(params) {
  return { profile: params.profile !== ANY, loadout: params.loadout !== ANY, hotspot: params.hotspot !== ANY };
}

/** The bot's PvP assignment with the parameters' pins applied over what it has (or a fresh draw). */
function assign(state, params) {
  const pinned = chosen(params);
  if (state.pvp.profileId && !pinned.profile && !pinned.loadout && !pinned.hotspot) return false;
  const hotspotId = params.hotspot === "roaming" ? null : pinned.hotspot ? params.hotspot : state.pvp.hotspotId ?? null;
  const metadata = hotspotId ? buildHotspotPvpMetadata({ hotspotId }) : buildRoamingPvpMetadata({ excludeF2p: true });
  if (!pinned.hotspot && state.pvp.profileId) {
    // Keep what the bot was given; only the pinned parts change.
    Object.assign(metadata, {
      profileId: state.pvp.profileId, loadoutId: state.pvp.loadoutId, hotspotId: state.pvp.hotspotId ?? null,
      engagementStyle: state.pvp.engagementStyle ?? metadata.engagementStyle,
    });
  }
  if (pinned.profile) {
    const profile = getPvpProfile(params.profile);
    Object.assign(metadata, {
      profileId: profile.id, escapeThreshold: profile.retreatHpRatio,
      riskTolerance: profile.riskTolerance, confidenceTier: profile.confidenceTier,
    });
  }
  const loadoutChanged = pinned.loadout && metadata.loadoutId !== params.loadout;
  if (pinned.loadout) metadata.loadoutId = params.loadout;
  const tags = getPvpLoadout(metadata.loadoutId)?.tags ?? [];
  metadata.preferredCombatStyle = tags.includes("hybrid") ? "hybrid" : tags.includes("range") ? "range" : "melee";
  assignPvpMetadata(state, { metadata });
  return loadoutChanged;
}

const pvpFighter = {
  id: "pvp_fighter",
  name: "PvP fighter",
  description:
    "Fights players in the Wilderness: seeks a target, then prays, eats, switches gear, specs, freezes and kites as its profile plays. " +
    "Pin the profile (skill), loadout (gear and style) or hotspot; 'any' keeps the bot's own or draws one.",
  pvpEngine: true,
  // A fight is progress though the bot stands still (frozen, trading blows that miss), as it was
  // for the pvpCombat action this script replaced.
  progress: (player) => !!player.getCombat?.()?.getTarget?.() || !!player.getCombat?.()?.getAttacker?.(),
  params: {
    profile: { type: "choice", label: "Profile (skill)", choices: [ANY, ...listPvpProfiles().map((profile) => profile.id)], default: ANY },
    loadout: { type: "choice", label: "Loadout", choices: [ANY, ...listPvpLoadouts().map((loadout) => loadout.id)], default: ANY },
    hotspot: { type: "choice", label: "Hotspot", choices: [ANY, "roaming", ...listWildernessHotspots().map((hotspot) => hotspot.id)], default: ANY },
    until: { type: "choice", label: "Until", choices: ["forever", "fight over"], default: "forever" },
  },
  onStart(ctx) {
    const player = ctx.sdk.player();
    const state = pvpRuntime().statesByName.get(player.getUsername());
    if (!state) throw new Error(`${player.getUsername()} is not a PlayerBots bot`);
    // A bot defending itself (until "fight over", the pvp_engage overlay) fights the target its
    // reaction seeded; it has no PvP state otherwise, and the tick fails as the brain's did.
    if (!state.pvp && ctx.params.until === "forever") state.pvp = { phase: "seeking", nextActionAt: ctx.nowMs ?? Date.now() };
    if (state.pvp && assign(state, ctx.params)) state.pvp.loadoutPending = true;
    PvpEffects.bindSdk(player, ctx.sdk);
    ctx.pvp = { player, state };
  },
  tick(ctx) {
    const { player, state } = ctx.pvp;
    const result = pvpTurn({
      player, state, controller: pvpRuntime().controller, nowMs: ctx.nowMs ?? Date.now(),
      exitWhenIdle: ctx.params.until === "fight over",
    });
    if (result === "failed") throw new Error("The bot has no PvP state");
    return result === "success" ? "stop" : undefined;
  },
  onStop(ctx) {
    if (ctx?.pvp) PvpEffects.unbindSdk(ctx.pvp.player, ctx.sdk);
  },
};

function registerScript(event) {
  event.register(pvpFighter);
}

module.exports = {
  name: "PvpFighterScript",
  description: "Bot script: the PvP bots' fighting, as a configurable script.",
  script: pvpFighter,
  register(api) {
    api.onCustomEvent("bots:collect-scripts", registerScript);
  },
};
