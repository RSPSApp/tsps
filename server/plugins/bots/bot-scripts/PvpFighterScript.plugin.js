"use strict";

// Bot script: PvP. The PvP engine (pvp/: the controller, nodes and policies)
// decides every turn; each decision reaches the game as the click a player's client sends
// (PvpEffects, through this script's SDK). It is a tick script, so as a deployed routine it runs
// inside the bot's turn and its clicks act at once: it reads the result in the same tick (a prayer
// switched on, a brew drunk) as the brain always has.
//
// Deploy it like any script (::bots, the panel, bot_plan op run). A bot deployed on
// it starts as a PvP bot: a profile, a kit and a hotspot are drawn for it, and the parameters
// below pin any of them. On a bot that was not a PvP bot it fights with what it has, unless a
// kit is named.

const { pvpTurn, pvpRuntime } = require("./pvp/PvpFight.BotScripts");
const { pvpStateFor, releasePvpState } = require("./pvp/PvpRuntime.BotScripts");
const PvpEffects = require("./pvp/PvpEffects.BotScripts");
const { listPvpProfiles } = require("./pvp/PvpProfileRegistry.BotScripts");
const { getKit, kitStyle, listKits } = require("./pvp/PvpKits.BotScripts");
const { listWildernessHotspots } = require("./pvp/WildernessHotspotRegistry.BotScripts");
const {
  assignPvpMetadata, buildPvpMetadata, getWildernessHotspot,
} = require("./pvp/PvpAssignment.BotScripts");

const Briefing = require("./Briefing.BotScripts");

const ANY = "any";

/** The bot's PvP assignment with the parameters' pins applied over what it has (or a fresh draw); true when its kit changed. */
function assign(state, params) {
  state.pvp.fightsPerHour = params.fightsPerHour ?? null; // null: the hotspot's
  const pinned = (name) => params[name] != null && params[name] !== ANY;
  if (state.pvp.kitId && !["profile", "kit", "style", "hotspot"].some(pinned)) return false;
  const hotspotId = params.hotspot === "roaming" ? null : pinned("hotspot") ? params.hotspot : state.pvp.hotspotId ?? null;
  // Keep what the bot was given; only the pinned parts change (another hotspot draws afresh).
  const keep = state.pvp.kitId != null && hotspotId === (state.pvp.hotspotId ?? null);
  const current = keep ? getKit(state.pvp.kitId) : null;
  const metadata = buildPvpMetadata({
    hotspotId,
    profileId: pinned("profile") ? params.profile : keep ? state.pvp.profileId ?? null : null,
    kitId: pinned("kit") ? params.kit : current && (!pinned("style") || kitStyle(current) === params.style) ? current.id : null,
    style: pinned("style") ? params.style : null,
  });
  const kitChanged = metadata.kitId !== state.pvp.kitId;
  assignPvpMetadata(state, { metadata });
  return kitChanged;
}

const pvpFighter = {
  id: "pvp_fighter",
  name: "PvP fighter",
  description:
    "Fights players in the Wilderness: seeks a target, then prays, eats, switches gear, specs, freezes and kites as its profile plays. " +
    "Pin the profile (skill), kit (stats and gear), style or hotspot; 'any' keeps the bot's own or draws one.",
  pvpEngine: true,
  // The plan keeps its briefing (who is a bot, who hurt whom, who is in the Wilderness) current while it fights.
  liveParams: true,
  // A fight is progress though the bot stands still (frozen, trading blows that miss), as it was
  // for the pvpCombat action this script replaced.
  progress: (server) => !!server.target(server.self()) || !!server.attacker(server.self()),
  // Read when the script is collected (the hotspots come from the sites and the world config).
  get params() {
    return {
    profile: { type: "choice", label: "Profile (skill)", choices: [ANY, ...listPvpProfiles().map((profile) => profile.id)], default: ANY },
    kit: { type: "choice", label: "Kit", choices: [ANY, ...listKits().map((kit) => kit.id)], default: ANY },
    style: { type: "choice", label: "Style", choices: [ANY, "melee", "range", "hybrid"], default: ANY },
    hotspot: { type: "choice", label: "Hotspot", choices: [ANY, "roaming", ...listWildernessHotspots().map((hotspot) => hotspot.id)], default: ANY },
    until: { type: "choice", label: "Until", choices: ["forever", "fight over"], default: "forever" },
    briefing: Briefing.PARAM,
    retreatChance: { type: "number", label: "Chance (percent) it teleports away when it retreats; empty for the default", min: 0, max: 100 },
    fightsPerHour: { type: "number", label: "Fights it starts per hour; empty for its hotspot's", min: 0, max: 3600, integer: false },
    };
  },
  // At deploy, before its first turn: the bot's profile, kit and hotspot (its roaming bounds),
  // and its kit, put on at its first turn (the PvP engine's loadout restore).
  prepare({ state, params }) {
    if (!state.pvp) return;
    if (assign(state, params)) state.pvp.loadoutPending = true;
    const area = getWildernessHotspot(state.pvp.hotspotId)?.area;
    if (area) {
      state.roaming = state.roaming ?? {};
      state.roaming.roamBounds = { id: state.pvp.hotspotId, minX: area.minX, maxX: area.maxX, minY: area.minY, maxY: area.maxY, z: area.z ?? 0 };
    } else if (state.home) {
      // The plan maintains a roaming population per 64-tile map square.
      const { x, y, z } = state.home;
      const minX = x & ~63, minY = y & ~63;
      state.roaming.roamBounds = { minX, maxX: minX + 63, minY, maxY: minY + 63, z: z ?? 0 };
    }
  },
  // Once it is in the world, before its first turn: it puts its kit on, so it does not start its
  // first fight (or its retreat check) naked.
  enter({ player, state }) {
    if (state.pvp) pvpRuntime().controller.ensureLoadout(player, state);
  },
  // After the plan restored the bot's loadout (its `onKill` or `onDeath` "restore"): what the engine remembered of the gear it wore is stale.
  afterRestore({ state }) {
    if (state.pvp) state.pvp.runtimeCombatSnapshot = null;
  },
  // The plan is waiting to restore this bot after a kill (`onKill`): it stays put, available for a PJ, instead of seeking its next target.
  restoreWait({ state }, waiting) {
    if (state.pvp) state.pvp.restoreWaiting = waiting === true;
  },
  onStart(ctx) {
    Briefing.keep(ctx);
    const S = ctx.sdk;
    const player = S.client.read.self();
    // A bot the host logged in has its PvP state; any other player (yours) gets one for this run.
    const { state, adopted } = pvpStateFor(S, player);
    // A bot defending itself (until "fight over", the pvp_engage overlay) fights the target its
    // reaction seeded; it has no PvP state otherwise, and the tick fails as the brain's did.
    if (!state.pvp && ctx.params.until === "forever") state.pvp = { phase: "seeking", nextActionAt: ctx.nowMs ?? Date.now() };
    if (state.pvp && assign(state, ctx.params)) state.pvp.loadoutPending = true;
    PvpEffects.bindSdk(player, ctx.sdk);
    ctx.pvp = { player, state, adopted };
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
    if (ctx?.pvp?.adopted) releasePvpState(ctx.sdk.client.read.name(ctx.pvp.player), ctx.pvp.state);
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
