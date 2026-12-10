"use strict";

const { NPC_CLUSTER_KINDS } = require("../../../player-sdk/Handles.PlayerSdk");
const { server, botOf, clicks, stepState, stationaryFor, chebyshev, amountOf, inventoryFull, walking } = require("./Step.BotScripts");

// Spots of the chosen cluster: within this of its centre.
const SITE_RADIUS = 16;
// Within this of the centre a bot stops walking and looks for a spot.
const SITE_ARRIVE = 8;
const START_RETRY_MS = 3000;
// At the cluster with no spot to fish (all moved off, out of reach): move on.
const IDLE_MS = 60000;
// A spot walked at this many times without the fishing starting (no shore tile in reach):
// skip it.
const SPOT_TRIES = 3;
const SPOT_AVOID_MS = 2 * 60 * 1000;
const SITE_AVOID_MS = 10 * 60 * 1000;
// Walking to a cluster without getting any closer this long (a members-only or level-locked
// door, the Fishing Guild below 68): this bot skips it.
const NO_PROGRESS_MS = 60000;
// Long-route planning is budgeted per tick; after this long unplanned, take the
// cluster anyway (movement plans or straight-lines on the way).
const SITE_PLAN_WAIT_MS = 5000;
// A walk to the site that produces no movement at all this long (the raw route to
// its first segment cannot path, e.g. a closed city gate): drop the site.
const SITE_WALK_STALL_MS = 15000;
// Fishers per spot weighed against walking distance, as combat training does.
const SPREAD_DISTANCE = 150;

// Cluster key -> fishers there (bot handles), shared by every fishing step so bots spread out.
const SITE_OCCUPANTS = new Map();

function occupants(siteKey) {
  let bots = SITE_OCCUPANTS.get(siteKey);
  if (!bots) SITE_OCCUPANTS.set(siteKey, (bots = new Set()));
  for (const bot of bots) if (!server().online(bot)) bots.delete(bot);
  return bots;
}

/**
 * Fishes spots that take `tool` (a Fishing TOOLS name: NET, FLY_FISHING_ROD, LOBSTER_POT,
 * HARPOON...) with the spot's click, as a player does. Spots come from sdk.server's NPC
 * clusters, so no spot coordinates are written down anywhere. Bait or feathers are bot-only
 * setup, like a combat bot's runes, and taken back when it stops, so they never reach a bank.
 *
 * JSON: { "type": "fish", "tool": "FLY_FISHING_ROD", "bait": "feather", "until": { "inventoryFull": true } }
 */
function createFishAction(spec) {
  const toolName = spec.tool;
  if (!server().fishingTool(toolName)) {
    throw new Error(`[bot activities] unknown fishing tool '${toolName}'`);
  }
  const baitId = Number.isInteger(spec.bait) ? spec.bait : null;
  const baitAmount = Math.max(1, Math.floor(Number(spec.baitAmount ?? 300)));
  const optionAt = (spot) => server().fishingOption(spot, toolName);
  const stateFor = (bot) => stepState(action, bot, () => ({
    site: null, avoidedSites: new Map(), avoidedSpots: new WeakMap(), spotTries: new WeakMap(),
    idleSince: 0, lastStartAt: 0, approach: null, position: null, moved: false, bestDistance: Infinity, closerAt: 0,
    siteWaitSince: 0, stillSince: 0,
  }));

  function joinCluster(bot, state, cluster, nowMs) {
    state.site = { key: cluster.key, x: cluster.x, y: cluster.y, z: cluster.z };
    occupants(cluster.key).add(bot);
    state.idleSince = 0;
    state.bestDistance = Infinity;
    state.closerAt = nowMs;
    state.stillSince = nowMs;
  }

  /**
   * The least crowded reachable cluster. null = the route planner's per-tick budget
   * is spent, ask again next tick; with `allowUnplanned` the best cluster is taken
   * anyway, so a planner-starved bot walks instead of standing still.
   */
  function selectSite(bot, state, nowMs, allowUnplanned = false) {
    const S = server();
    const clusters = S.npcClusters("fishingSpots", [toolName], S.location(bot))
      .filter((cluster) => (state.avoidedSites.get(cluster.key) ?? 0) <= nowMs);
    const score = (cluster) => occupants(cluster.key).size / cluster.count + cluster.distance / SPREAD_DISTANCE;
    for (const cluster of clusters.sort((a, b) => score(a) - score(b))) {
      const reachable = S.routeExists(bot, cluster, nowMs);
      if (reachable === undefined) {
        if (!allowUnplanned) return null;
        joinCluster(bot, state, cluster, nowMs);
        return true;
      }
      if (reachable === true) {
        joinCluster(bot, state, cluster, nowMs);
        return true;
      }
      state.avoidedSites.set(cluster.key, nowMs + SITE_AVOID_MS);
    }
    return false;
  }

  function leaveSite(bot, state, nowMs, avoidMs = 0) {
    if (!state.site) return;
    if (avoidMs) state.avoidedSites.set(state.site.key, nowMs + avoidMs);
    occupants(state.site.key).delete(bot);
    state.site = null;
    state.approach = null;
    state.siteWaitSince = 0;
    state.stillSince = 0;
    // A walk left over from the abandoned site must not keep the bot standing.
    server().clearMove(bot);
  }

  /** Spots of this site in live range, regardless of avoid state. */
  function siteSpots(bot, state) {
    const S = server();
    const here = S.location(bot);
    return S.npcsNear(bot, SITE_RADIUS + 8).filter((npc) => {
      if (optionAt(npc) === 0) return false;
      const at = S.location(npc);
      return at && at.z === here.z && chebyshev(at, state.site) <= SITE_RADIUS;
    });
  }

  function nearestSpot(bot, state, nowMs) {
    const S = server();
    const here = S.location(bot);
    let best = null;
    let bestDistance = Infinity;
    for (const npc of siteSpots(bot, state)) {
      if ((state.avoidedSpots.get(npc) ?? 0) > nowMs) continue;
      const distance = chebyshev(S.location(npc), here);
      if (distance < bestDistance) {
        best = npc;
        bestDistance = distance;
      }
    }
    return best;
  }

  const action = {
    id: "fish",
    update(ctx) {
      const { nowMs } = ctx;
      const S = server();
      const bot = botOf(ctx);
      const state = stateFor(bot);
      if (spec.until?.inventoryFull && inventoryFull(bot)) return "success";
      const loc = S.location(bot);
      const position = `${loc.x},${loc.y},${loc.z}`;
      if (position !== state.position) {
        state.position = position;
        state.moved = true;
      }
      const stationaryMs = stationaryFor(state, bot, nowMs);
      if (process.env.BOT_FISH_DEBUG === "1" && nowMs - (state.debugAt ?? 0) >= 30000) {
        state.debugAt = nowMs;
        const request = S.pendingMove(bot);
        S.log("bot_brain_fish_debug", {
          username: S.name(bot),
          site: state.site ? `${state.site.x},${state.site.y}` : "none",
          walk: request ? `${request.x},${request.y}` : "none",
          queue: S.walkQueueSize(bot),
          waitSince: state.siteWaitSince ? nowMs - state.siteWaitSince : 0,
        });
      }
      if (baitId !== null && amountOf(bot, baitId) < baitAmount / 2) {
        S.setup(bot, { ensure: [[baitId, baitAmount]] });
      }
      if (S.skillActive(bot, "fishing")) {
        state.idleSince = 0;
        if (state.approach) state.spotTries.delete(state.approach);
        state.approach = null;
        return "running";
      }
      if (walking(bot)) {
        // A site walk that produces no movement at all cannot path its first
        // segment (a closed city gate the raw router will not open, a members
        // door): drop the site instead of standing out the frame stall on it.
        if (state.site && chebyshev(loc, state.site) > SITE_ARRIVE && stationaryMs >= SITE_WALK_STALL_MS) {
          leaveSite(bot, state, nowMs, SITE_AVOID_MS);
        }
        return "running";
      }
      const home = ctx.state?.home;
      if (!state.site && home && Number.isFinite(home.z) && loc.z !== home.z) {
        // Left upstairs (a bank floor): spots are found per floor, go back down first.
        S.requestMove(bot, home.x, home.y, { nowMs, z: home.z, reason: "brain_fish_walk", basicPather: true });
        return "running";
      }
      if (!state.site) {
        let selected = selectSite(bot, state, nowMs);
        if (selected === null) {
          // The planner's budget is spent (many bots planning at once). Waiting
          // for it left bots standing at home for minutes (a frame stall): after
          // a short grace, take the best cluster and let the movement path plan
          // or straight-line the walk as it goes.
          state.siteWaitSince ||= nowMs;
          if (nowMs - state.siteWaitSince < SITE_PLAN_WAIT_MS) return "running";
          if (process.env.BOT_FISH_DEBUG === "1") {
            S.log("bot_brain_fish_site_unplanned", { username: S.name(bot), waitedMs: nowMs - state.siteWaitSince });
          }
          selected = selectSite(bot, state, nowMs, true);
        }
        state.siteWaitSince = 0;
        if (selected === null) return "running";
        if (!selected) return "failed";
      }
      const spot = nearestSpot(bot, state, nowMs);
      if (spot) {
        // A spot this bot cannot route into clicking reach of (inside the
        // level-locked Fishing Guild, behind a shut gate) is useless: skip it on
        // the first look. When no spot in the cluster is reachable, drop the
        // cluster now instead of waiting out the idle timer on it.
        if (!S.canReachEntity(bot, spot)) {
          state.avoidedSpots.set(spot, nowMs + SPOT_AVOID_MS);
          state.approach = null;
          if (!siteSpots(bot, state).some((npc) => S.canReachEntity(bot, npc))) {
            leaveSite(bot, state, nowMs, SITE_AVOID_MS);
          }
          return "running";
        }
        if (nowMs - state.lastStartAt < START_RETRY_MS) return "running";
        // Walked at before and still not fishing: that spot has no shore tile in reach.
        if (state.approach === spot) {
          const tries = (state.spotTries.get(spot) ?? 0) + 1;
          state.spotTries.set(spot, tries);
          if (tries >= SPOT_TRIES) {
            state.avoidedSpots.set(spot, nowMs + SPOT_AVOID_MS);
            state.spotTries.delete(spot);
            state.approach = null;
            return "running";
          }
        }
        state.approach = spot;
        state.lastStartAt = nowMs;
        // The spot's fishing option, as a player's click: the server walks the bot next to it,
        // faces it and fishes.
        clicks(bot).sendInteractNpc(S.index(spot), optionAt(spot));
        return "running";
      }
      const fromSite = chebyshev(loc, state.site);
      if (fromSite < state.bestDistance) {
        state.bestDistance = fromSite;
        state.closerAt = nowMs;
      } else if (fromSite > SITE_ARRIVE && nowMs - state.closerAt >= NO_PROGRESS_MS) {
        leaveSite(bot, state, nowMs, SITE_AVOID_MS);
        return "running";
      }
      if (fromSite > SITE_ARRIVE) {
        S.requestMove(bot, state.site.x, state.site.y, { nowMs, z: state.site.z, reason: "brain_fish_walk", basicPather: true });
        return "running";
      }
      state.idleSince ||= nowMs;
      if (nowMs - state.idleSince >= IDLE_MS) leaveSite(bot, state, nowMs, SITE_AVOID_MS);
      return "running";
    },
    stop(ctx) {
      const bot = botOf(ctx);
      const state = stateFor(bot);
      // Bait is provisioned for fishing only: take back what is left before a bank trip.
      if (baitId !== null && amountOf(bot, baitId) > 0) server().setup(bot, { remove: [[baitId, amountOf(bot, baitId)]] });
      leaveSite(bot, state, ctx.nowMs);
      state.position = null;
      state.siteWaitSince = 0;
    },
    madeProgress(ctx) {
      const state = stateFor(botOf(ctx));
      const moved = state.moved;
      state.moved = false;
      return moved;
    },
    describe(ctx) {
      const bot = botOf(ctx);
      const state = stateFor(bot);
      return `fish ${toolName} site=${state.site ? `${state.site.x},${state.site.y}` : "none"} ` +
        `active=${server().skillActive(bot, "fishing")}`;
    },
  };
  return action;
}

module.exports = {
  createFishAction,
  // Fishing spots grouped by the tools they take (the "fishingSpots" NPC cluster kind).
  spotKeys: NPC_CLUSTER_KINDS.fishingSpots,
};
