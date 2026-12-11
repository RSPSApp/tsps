"use strict";

// Where a profile's job is on the map, and how it is played if it comes into the game. Every job
// gets `doing.at` ([x, y, z], or null for one with no place such as a boss lair) and `doing.live`:
// the BotScripts script and parameters it plays live, or null for a job only played on paper.
//
//   scripted method    a work method data/live-jobs.json "scripts" lists: its own script (agility,
//                      thieving, hunter, farming, a stall), at its place or where its NPC lives;
//   skilling routine   a work method data/live-jobs.json lists: the skilling script on its routine;
//   combat method      the train_combat script (melee or ranged), on the cows to begin with;
//   bank skills        the make script on the best method its level allows, else it hangs round a bank;
//   quest              the quest script when it plays that quest, else roams by its first place;
//   Slayer             the slayer script, from the master it qualifies for;
//   PK trip            the pvp_fighter script at the Edgeville ditch;
//   idle               roams a bank;
//   minigame           its script (Pest Control, Castle Wars, Soul Wars, Last Man Standing), else it roams
//                      the lobby data/live-jobs.json has for it, else a bank;
//   boss               the boss script on a boss it can fight where the world spawned it.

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

/** Where the nearest spawns of an NPC are (the people a thief works, the creatures a hunter traps), or null. */
function npcPlace(name, from) {
  if (!name) return null;
  try {
    const at = from ? { x: from[0], y: from[1], z: from[2] } : { x: 3222, y: 3218, z: 0 };
    const [near] = require("../../../player-sdk/Server.PlayerSdk").worldServer().npcClusters("names", [name.toLowerCase()], at);
    return near ? [near.x, near.y, near.z] : null;
  } catch {
    return null; // no world loaded (the rules' tests): the job plays on paper
  }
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
      const scripted = live().scripts?.[doing.key];
      const at = scripted ? tile(scripted.at) ?? npcPlace(scripted.npc, from) : null;
      if (at) {
        doing.at = at;
        doing.live = { script: scripted.script, params: { ...scripted.params } };
        break;
      }
      const method = World.methodByKey(doing.key);
      const routine = method && !method.fight ? live().routines[String(method.outputKey ?? "").replace(/_+$/, "")] : null;
      if (routine) {
        doing.at = tile(routine.at);
        doing.live = { script: "skilling", params: { routine: routine.routine, area: { x: routine.at[0], y: routine.at[1], z: routine.at[2] ?? 0 }, pace: "human" } };
      } else if (method?.fight) {
        const cows = live().combat;
        doing.at = tile(cows.at);
        doing.live = { script: "train_combat", params: { style: doing.trains === "ranged" ? "ranged" : "melee" } };
      } else if (method && live().bankSkills.includes(method.skill)) {
        const bank = nearest(banks(), from);
        // The make script's methods for this skill (data/live-jobs.json "make"): the best its level allows.
        const makes = (live().make?.[method.skill] ?? []).filter(([level]) => level <= method.level);
        doing.at = bank ? [bank.x, bank.y, bank.z ?? 0] : null;
        doing.live = makes.length ? { script: "make", params: { method: makes[makes.length - 1][1], rounds: 3 } } : roam(bank, 3);
      }
      break;
    }
    case "quest": {
      const at = tile(D.file("places.json").quests?.[doing.key]);
      doing.at = at;
      doing.live = (live().quests ?? []).includes(doing.key) ? { script: "quest", params: { quest: doing.key } } : at ? roam({ x: at[0], y: at[1], z: at[2] }, 4) : null;
      break;
    }
    case "slayer": {
      const masters = Object.values(D.file("places.json").masters ?? {}).map(tile).filter((at) => at && at[2] === 0 && at[1] < 6400);
      const at = masters.length ? masters.reduce((best, next) => (distance(next, from) < distance(best, from) ? next : best)) : null;
      doing.at = at;
      doing.live = { script: "slayer", params: { tasks: 1 } };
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
      doing.live = lobby?.script ? { script: lobby.script, params: {} }
        : lobby ? roam({ x: lobby.at[0], y: lobby.at[1], z: lobby.at[2] ?? 0 }, lobby.radius ?? 5) : roam(bank, 4);
      break;
    }
    case "boss": {
      const bank = nearest(banks(), from);
      const boss = D.file("bosses.json").bosses.find((entry) => entry.key === doing.key);
      doing.at = bank ? [bank.x, bank.y, bank.z ?? 0] : null;
      doing.live = boss ? { script: "boss", params: { boss: boss.name, style: boss.style === "ranged" ? "ranged" : boss.style === "magic" ? "magic" : "melee", kills: 2 } } : roam(bank, 4);
      break;
    }
    default:
      break;
  }
}

module.exports = { place, spots, banks, distance, tile };
