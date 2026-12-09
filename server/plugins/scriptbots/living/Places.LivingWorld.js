"use strict";

// Where a profile's job is on the map, and how it is played if it comes into the game. Every job
// gets `doing.at` ([x, y, z], or null for one with no place such as a boss lair) and `doing.live`:
// the ScriptBots script and parameters it plays live, or null for a job only played on paper.
//
//   skilling routine   a work method data/live-jobs.json lists: the skilling script on its routine;
//   bank skills        hangs around the nearest bank (roam), as bank-standers do;
//   quest, Slayer      roams by the quest's first place or the Slayer master;
//   PK trip            the pvp_fighter script at the Edgeville ditch;
//   idle               roams a bank;
//   minigame           roams its lobby when data/live-jobs.json has one, else a bank;
//   boss               roams a bank: its fight is in an instance, so it gears up where players see it.

const D = require("./Data.LivingWorld");
const World = require("./World.LivingWorld");

const live = () => D.file("live-jobs.json");
const tile = (at) => (Array.isArray(at) ? [at[0], at[1], at[2] ?? 0] : null);
const distance = (a, b) => (a && b && (a[2] ?? 0) === (b[2] ?? 0) ? Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) : Infinity);

/** The town and bank spots (data/spots.json), and the banks among them. */
function spots() {
  return D.file("spots.json").spots;
}
const banks = () => spots().filter((spot) => (spot.jobs ?? []).some((job) => job.mode === "bankstand"));

function nearest(list, from) {
  if (!list.length) return null;
  if (!from) return D.pick(list);
  return list.reduce((best, next) => (distance(tile([next.x, next.y, next.z]), from) < distance(tile([best.x, best.y, best.z]), from) ? next : best));
}

const roam = (spot, radius = spot?.radius ?? 6) => (spot ? { script: "roam", params: { area: { x: spot.x, y: spot.y, z: spot.z ?? 0 }, radius } } : null);

/** Puts the profile's current job on the map (doing.at, doing.live). */
function place(profile) {
  const doing = profile.doing;
  if (!doing) return;
  const from = tile(profile.lastPlace);
  doing.at = null;
  doing.live = null;
  switch (doing.kind) {
    case "work": {
      const method = World.methodByKey(doing.key);
      const routine = method && !method.fight ? live().routines[String(method.outputKey ?? "").replace(/_+$/, "")] : null;
      if (routine) {
        doing.at = tile(routine.at);
        doing.live = { script: "skilling", params: { routine: routine.routine, area: { x: routine.at[0], y: routine.at[1], z: routine.at[2] ?? 0 }, pace: "human" } };
      } else if (method && live().bankSkills.includes(method.skill)) {
        const bank = nearest(banks(), from);
        doing.at = bank ? [bank.x, bank.y, bank.z ?? 0] : null;
        doing.live = roam(bank, 3);
      }
      break;
    }
    case "quest": {
      const at = tile(D.file("places.json").quests?.[doing.key]);
      doing.at = at;
      doing.live = at ? roam({ x: at[0], y: at[1], z: at[2] }, 4) : null;
      break;
    }
    case "slayer": {
      const masters = Object.values(D.file("places.json").masters ?? {}).map(tile).filter((at) => at && at[2] === 0 && at[1] < 6400);
      const at = masters.length ? masters.reduce((best, next) => (distance(next, from) < distance(best, from) ? next : best)) : null;
      doing.at = at;
      doing.live = at ? roam({ x: at[0], y: at[1], z: at[2] }, 3) : null;
      break;
    }
    case "pk": {
      const pk = live().pk;
      doing.at = tile(pk.at);
      doing.live = { script: pk.script, params: {} };
      break;
    }
    case "idle": {
      const bank = nearest(banks(), from);
      doing.at = bank ? [bank.x, bank.y, bank.z ?? 0] : null;
      doing.live = roam(bank, 4);
      break;
    }
    case "minigame": {
      const lobby = live().minigames?.[doing.key];
      const bank = lobby ? null : nearest(banks(), from);
      doing.at = lobby ? tile(lobby.at) : bank ? [bank.x, bank.y, bank.z ?? 0] : null;
      doing.live = lobby ? roam({ x: lobby.at[0], y: lobby.at[1], z: lobby.at[2] ?? 0 }, lobby.radius ?? 5) : roam(bank, 4);
      break;
    }
    case "boss": {
      const bank = nearest(banks(), from);
      doing.at = bank ? [bank.x, bank.y, bank.z ?? 0] : null;
      doing.live = roam(bank, 4);
      break;
    }
    default:
      break;
  }
}

module.exports = { place, spots, banks, distance, tile };
