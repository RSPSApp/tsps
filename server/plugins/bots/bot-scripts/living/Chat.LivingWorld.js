"use strict";

// What the Living World's bots in the game say (data/phrases.json): mostly nothing, as in public
// chat; now and then a line about what they are doing or where they are, their own level-ups, a
// "gz" from those around, a greeting when they log in. Said with the client's public-chat message
// (sdk.server.client(bot).say), as a player types it.

const { worldServer } = require("../../../player-sdk/Server.PlayerSdk");
const D = require("./Data.LivingWorld");
const { distance } = require("./Places.LivingWorld");

const SAY_CHANCE = 0.03;
const GZ_CHANCE = 0.5;
const GZ_TILES = 12;

const phrases = () => D.file("phrases.json");

const JOB_LINES = { woodcutting: "woodcutting", mining: "mining", fishing: "fishing" };

/** A line for what it is doing, or where it is. */
function lineFor(entry) {
  const doing = entry.profile.doing;
  const lines = phrases();
  if (doing?.kind === "pk") return D.pick(lines.ambient?.pk ?? []);
  const method = doing?.kind === "work" ? doing.key : null;
  const skill = method ? (doing.trains ?? "") : "";
  const jobs = lines.jobs ?? {};
  const forJob = JOB_LINES[skill] ? jobs[JOB_LINES[skill]] : doing?.kind === "work" && skill && ["attack", "strength", "defence", "ranged"].includes(skill) ? jobs.combat_training : null;
  if (Array.isArray(forJob) && forJob.length && Math.random() < 0.7) return D.pick(forJob);
  if (Array.isArray(jobs.roaming) && jobs.roaming.length) return D.pick(jobs.roaming);
  return null;
}

const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");

function createChat({ near, log = () => {} }) {
  const levels = new Map();
  // What each account will say, by name: the world decides, each bot says its own line on its turn
  // (one script = one player's brain).
  const lines = new Map();

  function say(handle, text) {
    if (!handle || !text) return;
    lines.set(worldServer().name(handle).toLowerCase(), String(text).slice(0, 80));
  }

  /** On a bot's own turn: it says the line the world gave it, if any. */
  function speak(server) {
    const self = server.self();
    const key = self && server.name(self).toLowerCase();
    const text = key && lines.get(key);
    if (!text) return;
    lines.delete(key);
    try {
      server.client(self).say(text);
    } catch (error) {
      log("living_chat_failed", { error: error.message });
    }
  }

  /** Each live bot: its level-ups (and gz from those near), now and then a line. */
  function tick() {
    const server = worldServer();
    const entries = [...near.live.values()];
    const handles = new Map(entries.map((entry) => [entry, server.player(entry.profile.name)]));
    for (const entry of entries) {
      const handle = handles.get(entry);
      if (!handle) continue;
      const name = entry.profile.name.toLowerCase();
      const known = levels.get(name) ?? {};
      for (const skill of D.SKILLS) {
        const now = server.maxLevel(handle, skill);
        if (known[skill] !== undefined && now > known[skill]) {
          const values = { skill: D.pretty(skill).toLowerCase(), level: now };
          say(handle, fill(D.pick(now === 99 ? phrases().events.level99 : phrases().events.levelUp), values));
          const at = server.location(handle);
          for (const other of entries) {
            const otherHandle = handles.get(other);
            if (other === entry || !otherHandle || Math.random() > GZ_CHANCE) continue;
            const there = server.location(otherHandle);
            if (distance([at.x, at.y, at.z], [there.x, there.y, there.z]) <= GZ_TILES) say(otherHandle, D.pick(phrases().events.gz));
          }
        }
        known[skill] = now;
      }
      levels.set(name, known);
      if (Math.random() < SAY_CHANCE) say(handle, lineFor(entry));
    }
    for (const name of levels.keys()) if (!near.live.has(name)) levels.delete(name);
    for (const name of lines.keys()) if (!near.live.has(name)) lines.delete(name);
  }

  /** A greeting as it logs in, now and then. */
  function greet(profile) {
    if (Math.random() < 0.2) say(worldServer().player(profile.name), D.pick(phrases().greetings ?? []));
  }

  return { tick, greet, say, speak };
}

module.exports = { createChat };
