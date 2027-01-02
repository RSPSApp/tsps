"use strict";

// Bot script: PvP. One player's brain, built like any other script: it is given `sdk` and passes it to
// its helpers (pvp-fighter/), keeps what it remembers in ctx.state, and plays with what a client sees
// and clicks. Its kit (levels, gear, spellbook) is the plan's: the script's default plan draws one per
// new bot (`pvpKit`) and pins the profile and kit it drew on that bot's parameters; a restock, a re-gear
// after a death and the restore after a kill are the plan's too (`onDeath`, `onKill`).
//
// Deploy it like any script (::bots, the panel, bot_plan op run). On a player that was not given a kit it
// fights with what it has.

const Fighter = require("./pvp-fighter/Fighter.BotScripts");
const Gear = require("./pvp-fighter/Gear.BotScripts");
const { PROFILE_IDS, profileOf } = require("./pvp-fighter/Profiles.BotScripts");
const HOTSPOT_SETTINGS = require("./pvp-fighter/data/hotspots.json");

const ANY = "any";
const settingsOf = (id) => HOTSPOT_SETTINGS.find((spot) => spot.id === id) ?? {};

/** Where it wanders while it looks for a fight: its hotspot's square, or the 64-tile map square it started in. */
function boundsFor(sdk, hotspotId, home) {
  const hotspot = hotspotId && hotspotId !== ANY && hotspotId !== "roaming"
    ? sdk.data.server.wildernessHotspots().find((spot) => spot.id === hotspotId) : null;
  if (hotspot?.area) return { ...hotspot.area, z: hotspot.area.z ?? 0, wilderness: true };
  if (!home) return null;
  const minX = home.x & ~63, minY = home.y & ~63;
  return { minX, maxX: minX + 63, minY, maxY: minY + 63, z: home.z ?? 0, wilderness: true };
}

const pvpFighter = {
  id: "pvp_fighter",
  name: "PvP fighter",
  description:
    "Fights players in the Wilderness: seeks a target, then prays, eats, switches gear, specs, freezes and kites as its profile plays. " +
    "The plan draws its kit (pin the profile, kit, style or hotspot; 'any' draws one).",
  // The plan keeps its briefing (which players are the plan's bots) current while it fights.
  liveParams: true,
  params: {
    profile: { type: "choice", label: "Profile (skill)", choices: [ANY, ...PROFILE_IDS], default: ANY },
    kit: { type: "string", label: "Kit (a kit id, or 'any')", default: ANY },
    style: { type: "choice", label: "Style", choices: [ANY, "melee", "range", "hybrid"], default: ANY },
    hotspot: { type: "choice", label: "Hotspot", choices: [ANY, "roaming", ...HOTSPOT_SETTINGS.map((spot) => spot.id)], default: ANY },
    patrolArea: { type: "json", label: "Patrol area", hidden: true },
    engagement: { type: "choice", label: "Between fights", choices: ["roam", "stand and seek", "wait for attack"], default: "roam" },
    until: { type: "choice", label: "Until", choices: ["forever", "fight over"], default: "forever" },
    briefing: { type: "json", label: "Briefing from the plan", hidden: true, default: {} },
    retreatChance: { type: "number", label: "Chance (percent) it teleports away when it retreats; empty for the default", min: 0, max: 100 },
    smarterPrayer: { type: "choice", label: "Smarter prayer (protects only against a player who protects, else Smite)", choices: ["default", "on", "off"], default: "default" },
    fightsPerHour: { type: "number", label: "Fights it starts per hour with the plan's bots; empty for its hotspot's", min: 0, max: 3600, integer: false },
  },
  onStart(ctx) {
    const { sdk, state } = ctx;
    state.home ??= sdk.client.read.location(sdk.client.read.self());
    // A profile the plan did not draw (run on a player with no kit): it plays as a standard player.
    state.profileId = PROFILE_IDS.includes(ctx.params.profile) ? ctx.params.profile : state.profileId ?? "standard";
    state.kitStyle = null;
    state.mainWeapon = null;
    state.hadFight = false;
  },
  tick(ctx) {
    const { sdk, state, params, nowMs } = ctx;
    const settings = settingsOf(params.hotspot);
    const result = Fighter.turn(sdk, state, {
      profile: profileOf(state.profileId),
      combat: Gear.combatIds(sdk),
      f2p: !sdk.data.cache.membersWorld() || /^f2p/i.test(String(params.kit ?? "")),
      roster: params.briefing?.bots ?? [],
      fightsPerHour: Number.isFinite(params.fightsPerHour) ? params.fightsPerHour : settings.fightsPerHour ?? null,
      retreatChance: params.retreatChance,
      smarterPrayer: params.smarterPrayer === "on",
      smiteOnly: settings.smite === true,
      seek: params.engagement !== "wait for attack",
      wander: !params.engagement || params.engagement === "roam",
      bounds: params.patrolArea ? { ...params.patrolArea, wilderness: true } : boundsFor(sdk, params.hotspot, state.home),
      nowMs: nowMs ?? Date.now(),
    });
    // "fight over": it ends once it has fought and nobody is on it.
    if (params.until === "fight over" && state.hadFight && (result === "idle" || result === "resting")) return "stop";
    return undefined;
  },
  onStop(ctx) {
    try {
      if (ctx?.sdk && ctx.state) Fighter.stop(ctx.sdk, ctx.state);
    } catch {
      // Logged out: nothing to turn off.
    }
  },
};

module.exports = { script: pvpFighter, boundsFor };
