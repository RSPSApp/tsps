"use strict";

// Near mode: the Living World comes into the game where players are. Every scan:
//
//   coming in   a profile whose job can be played live (Places: doing.live) and whose place is
//               within `radius` tiles of a player logs in there as a ScriptBots bot, through the
//               bots' one control surface (script-bots:control), with its account written onto
//               it: its levels and its bank. It plays the same job live, on the job's script.
//               At most `maxLive` at once, `perScan` a scan, `perPlace` at one place.
//   leaving     `leaveAfterMs` after the last player went out of sight, it logs out; what it has
//               is read back (its levels and its bank, through sdk.server) and it carries on on
//               paper, its job's time used by what it played live.
//
// Everything it reads of the game it reads through the player SDK's server view (sdk.server).

const { worldServer } = require("../../sdk/Server.PlayerSdk");
const D = require("./Data.LivingWorld");
const { distance, tile } = require("./Places.LivingWorld");

const DEFAULTS = Object.freeze({ radius: 40, maxLive: 60, perScan: 4, perPlace: 5, perBank: 15, leaveAfterMs: 45_000, sightTiles: 48 });

function createNear({ world, control, settings = {}, log = () => {} }) {
  const options = { ...DEFAULTS, ...settings };
  /** name (lower case) → { profile, since, lastSeenAt, job } */
  const live = new Map();
  const failedAt = new Map();

  const isLive = (profile) => live.has(profile.name.toLowerCase());
  const S = () => worldServer();

  function playerTiles() {
    const server = S();
    return server.realPlayers().map((handle) => {
      const at = server.location(handle);
      return at ? [at.x, at.y, at.z] : null;
    }).filter(Boolean);
  }

  /** The account a profile logs in with: levels, the bank (replacing what a save had), its run energy. */
  function setupOf(profile) {
    const skills = Object.fromEntries(D.SKILLS.map((skill) => [skill, { xp: Math.floor(Number(profile.xp[skill]) || 0) }]));
    const bank = Object.entries(profile.items).map(([id, amount]) => ({ item: Number(id), amount })).filter((entry) => entry.amount > 0).slice(0, 400);
    return { skills, bank, quests: Object.fromEntries(profile.quests.map((key) => [key, "complete"])), runEnergy: 100, replace: ["bank", "inventory"] };
  }

  function comeIn(profile, at, nowMs) {
    // Its time since its last turn first: the job it comes in on is the one it would be doing now.
    world.catchUp(profile, nowMs);
    const doing = profile.doing;
    if (!doing?.live || !doing.at) return false;
    const jitter = (value) => value + Math.round((Math.random() * 2 - 1) * 3);
    const location = { x: jitter(doing.at[0]), y: jitter(doing.at[1]), z: doing.at[2] ?? 0 };
    let result;
    try {
      result = control("deploy", {
        script: doing.live.script, params: doing.live.params ?? {}, count: 1, names: [profile.name],
        location, setup: setupOf(profile), source: "living-world",
      });
    } catch (error) {
      // A setup naming a quest or item this server lacks: in without it rather than not at all.
      try {
        const setup = setupOf(profile);
        delete setup.quests;
        result = control("deploy", { script: doing.live.script, params: doing.live.params ?? {}, count: 1, names: [profile.name], location, setup, source: "living-world" });
      } catch (retry) {
        log("living_near_in_failed", { bot: profile.name, error: retry.message });
        failedAt.set(profile.name.toLowerCase(), nowMs);
        return false;
      }
    }
    if (!result?.spawned?.length) {
      failedAt.set(profile.name.toLowerCase(), nowMs);
      return false;
    }
    live.set(profile.name.toLowerCase(), { profile, since: nowMs, lastSeenAt: nowMs, job: doing, at });
    world.note(profile, `logged in at ${doing.label.toLowerCase()}`);
    return true;
  }

  /** Reads its account back and logs it out. */
  function leave(entry, nowMs, reason = "no player near") {
    const { profile } = entry;
    const server = S();
    const handle = server.player(profile.name);
    if (handle) {
      try {
        for (const skill of D.SKILLS) {
          const xp = server.experience(handle, skill);
          if (xp > (Number(profile.xp[skill]) || 0)) profile.xp[skill] = Math.floor(xp);
        }
        // Its bank and what it carries are its bank on paper (a PKer's kit was the fight's, not its own).
        const items = {};
        const add = (id, amount) => { if (id > 0 && amount > 0) items[id] = (items[id] ?? 0) + amount; };
        for (const { id, amount } of server.bankItems(handle)) add(id, amount);
        if (entry.job?.kind !== "pk") for (const item of server.inventory(handle) ?? []) if (item) add(item.id, item.amount ?? 1);
        if (entry.job?.kind === "pk") items[D.COINS()] ??= Number(profile.items[D.COINS()]) || 0;
        if (Object.keys(items).length) profile.items = items;
      } catch (error) {
        log("living_near_capture_failed", { bot: profile.name, error: error.message });
      }
      try {
        control("remove", { username: profile.name });
      } catch {
        // already gone
      }
    }
    // The minutes played live are the job's.
    if (profile.doing) profile.doing.left = Math.max(0, profile.doing.left - (nowMs - entry.since) / 60_000);
    profile.lastAt = nowMs;
    live.delete(profile.name.toLowerCase());
    world.note(profile, `logged out (${reason})`);
  }

  /** One scan: who leaves, who comes in. */
  function scan(nowMs = Date.now()) {
    const players = playerTiles();
    const server = S();
    // Leaving.
    for (const entry of [...live.values()]) {
      const handle = server.player(entry.profile.name);
      if (!handle) {
        // Logged out from elsewhere (a kick, a death that ended its script): back to paper.
        leave(entry, nowMs, "gone");
        continue;
      }
      const at = server.location(handle);
      const here = at ? [at.x, at.y, at.z] : null;
      if (players.some((player) => distance(player, here) <= options.sightTiles)) entry.lastSeenAt = nowMs;
      else if (nowMs - entry.lastSeenAt >= options.leaveAfterMs) leave(entry, nowMs);
    }
    if (!players.length || live.size >= options.maxLive) return;
    // Coming in: the nearest first.
    const perPlace = new Map();
    for (const entry of live.values()) {
      const key = String(entry.job?.at);
      perPlace.set(key, (perPlace.get(key) ?? 0) + 1);
    }
    const candidates = [];
    for (const profile of world.roster.bots) {
      if (isLive(profile) || !profile.doing?.live || !profile.doing.at) continue;
      if (nowMs - (failedAt.get(profile.name.toLowerCase()) ?? 0) < 120_000) continue;
      const at = tile(profile.doing.at);
      const near = Math.min(...players.map((player) => distance(player, at)));
      if (near <= options.radius) candidates.push([profile, at, near]);
    }
    candidates.sort((a, b) => a[2] - b[2]);
    let brought = 0;
    for (const [profile, at] of candidates) {
      if (brought >= options.perScan || live.size >= options.maxLive) break;
      const key = String(profile.doing.at);
      const bank = profile.doing.live?.script === "roam" && profile.doing.kind !== "quest";
      if ((perPlace.get(key) ?? 0) >= (bank ? options.perBank : options.perPlace)) continue;
      if (server.player(profile.name)) continue; // a real account by that name is online
      if (comeIn(profile, at, nowMs)) {
        brought++;
        perPlace.set(key, (perPlace.get(key) ?? 0) + 1);
      }
    }
  }

  /** Everyone out (the plugin stops, ::lw off). */
  function leaveAll(nowMs = Date.now()) {
    for (const entry of [...live.values()]) leave(entry, nowMs, "Living World stopped");
  }

  return { scan, leave, leaveAll, isLive, live, options };
}

module.exports = { createNear, DEFAULTS };
