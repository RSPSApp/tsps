"use strict";

// Bot script: PvP. The PvP engine (pvp/: the controller, nodes and policies)
// decides every turn; each decision reaches the game as the click a player's client sends
// (PvpEffects, through this script's SDK). It is a tick script, so as a deployed routine it runs
// inside the bot's turn and its clicks act at once: it reads the result in the same tick (a prayer
// switched on, a brew drunk) as the brain always has.
//
// Deploy it like any script (::bots, the panel, deploy_bots, set_bot_routine). A bot deployed on
// it starts as a PvP bot: a profile, a loadout and a hotspot are drawn for it, and the parameters
// below pin any of them. On a bot that was not a PvP bot it fights with what it has, unless a
// loadout is named.

const { pvpTurn, pvpRuntime } = require("./pvp/PvpFight.ScriptBots");
const PvpEffects = require("./pvp/PvpEffects.ScriptBots");
const { listPvpProfiles } = require("./pvp/PvpProfileRegistry.ScriptBots");
const { listPvpLoadouts } = require("./pvp/PvpLoadoutRegistry.ScriptBots");
const { listWildernessHotspots } = require("./pvp/WildernessHotspotRegistry.ScriptBots");
const {
  assignPvpMetadata, buildHotspotPvpMetadata, buildRoamingPvpMetadata, getPvpLoadout, getPvpProfile, getWildernessHotspot,
} = require("./pvp/PvpAssignment.ScriptBots");

const ANY = "any";

function chosen(params) {
  return { profile: params.profile !== ANY, loadout: params.loadout !== ANY, hotspot: params.hotspot !== ANY };
}

/** The bot's PvP assignment with the parameters' pins applied over what it has (or a fresh draw). */
function assign(state, params) {
  state.pvp.fightsPerHour = params.fightsPerHour ?? null; // null: the hotspot's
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
  group: "combat",
  name: "PvP fighter",
  description:
    "Fights players in the Wilderness: seeks a target, then prays, eats, switches gear, specs, freezes and kites as its profile plays. " +
    "Pin the profile (skill), loadout (gear and style) or hotspot; 'any' keeps the bot's own or draws one.",
  pvpEngine: true,
  // A fight is progress though the bot stands still (frozen, trading blows that miss), as it was
  // for the pvpCombat action this script replaced.
  progress: (server) => !!server.target(server.self()) || !!server.attacker(server.self()),
  // Read when the script is collected (the hotspots come from the sites and the world config).
  get params() {
    return {
    profile: { type: "choice", label: "Profile (skill)", choices: [ANY, ...listPvpProfiles().map((profile) => profile.id)], default: ANY },
    loadout: { type: "choice", label: "Loadout", choices: [ANY, ...listPvpLoadouts().map((loadout) => loadout.id)], default: ANY },
    hotspot: { type: "choice", label: "Hotspot", choices: [ANY, "roaming", ...listWildernessHotspots().map((hotspot) => hotspot.id)], default: ANY },
    until: { type: "choice", label: "Until", choices: ["forever", "fight over"], default: "forever" },
    fightsPerHour: { type: "number", label: "Fights it starts per hour; empty for its hotspot's", min: 0, max: 3600, integer: false },
    };
  },
  // At deploy, before its first turn: the bot's profile, loadout and hotspot (its roaming bounds),
  // and its kit, put on at its first turn (the PvP engine's loadout restore).
  prepare({ state, params }) {
    if (!state.pvp) return;
    const fresh = !state.pvp.profileId;
    if (assign(state, params) || fresh) state.pvp.loadoutPending = true;
    const area = getWildernessHotspot(state.pvp.hotspotId)?.area;
    if (area) {
      state.roaming = state.roaming ?? {};
      state.roaming.roamBounds = { id: state.pvp.hotspotId, minX: area.minX, maxX: area.maxX, minY: area.minY, maxY: area.maxY, z: area.z ?? 0 };
    }
  },
  // Once it is in the world, before its first turn: it puts its kit on, so it does not start its
  // first fight (or its retreat check) naked.
  enter({ player, state }) {
    if (state.pvp) pvpRuntime().controller.ensureLoadout(player, state);
  },
  onStart(ctx) {
    const S = ctx.sdk.server;
    const player = S.self();
    const state = pvpRuntime().statesByName.get(S.name(player));
    if (!state) throw new Error(`${S.name(player)} is not a ScriptBots bot`);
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
    api.onCustomEvent("sdk:collect-scripts", registerScript);
  },
};
