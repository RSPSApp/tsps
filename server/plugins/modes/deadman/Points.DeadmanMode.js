"use strict";

/**
 * Where Skull Points come from (Wiki: Deadman: Annihilation/Points; Skull.DeadmanMode.js keeps the balance). Quest points give
 * none ("points are not rewarded for obtaining quest points from completing quests").
 * - Levelling: 5 points for each level from 2 to 49, 10 for each from 50 to 98, 300 for level 99 (23 skills: 5,520 + 11,270 + 6,900).
 *   Each level pays once however often the skill is reset and regained (the highest level paid is kept per skill).
 * - Collection log: 10 for each new slot.
 * - Clue caskets: 5, 8, 15, 20, 30 or 55 (beginner to master) a casket, five times that for the first of a tier. One that
 *   turns into the Mimic pays as it is opened, like any other; its chest pays nothing after the fight (the kill does, as a boss).
 * - Achievement diaries: 15, 25, 40 or 60 for each easy, medium, hard or elite task.
 * - Combat achievements: 10, 15, 25, 35, 50 or 75 for each easy to grandmaster task.
 * - Boss kills: the first kill pays `first`, each later one `perKill`, up to 100 kills a boss (data/boss-points.json, from the
 *   Wiki's "Points per kill" table). Raids, minigames and the Royal Titans are
 *   not matched; an Awakened boss shares its boss's name, so it pays the normal figure. Kree'arra and K'ril use 35 and 10 a
 *   kill, not the printed 23 and 17: the page's 5x first kill and 100-kill totals give these.
 * Not built: Breach damage.
 */
const LEVEL_POINTS = (level) => (level >= 99 ? 300 : level >= 50 ? 10 : 5);
const CLUE = { beginner: 5, easy: 8, medium: 15, hard: 20, elite: 30, master: 55 };
const DIARY = { easy: 15, medium: 25, hard: 40, elite: 60 };
const COMBAT = [0, 10, 15, 25, 35, 50, 75];
const SLOT_POINTS = 10;
const BOSSES = Object.fromEntries(Object.entries(require("./data/boss-points.json"))
  .filter(([name]) => !/[(:]/.test(name)).map(([name, row]) => [name.toLowerCase(), row]));
const BROTHERS = new Set(["ahrim the blighted", "dharok the wretched", "guthan the infested", "karil the tainted", "torag the corrupted", "verac the defiled"]);
// The Grotesque Guardians' kill ends with Dusk; no NPC carries the row's name.
if (BOSSES["grotesque guardians"]) BOSSES.dusk = BOSSES["grotesque guardians"];
const KILLED = "deadman:skull-bosses";
/** The Points page's maximum per tier is that of 100 caskets. */
const PAID_CASKETS = 100;
const LEVELS = "deadman:skull-levels";
const CLUES = "deadman:skull-clue-counts";

let api;

function award(player, amount, source) {
  if (amount > 0) api.emitCustomEvent("deadman:skull-points", { player, amount, source });
}

function levelUp({ player, skill, oldLevel, newLevel }) {
  const key = String(skill?.getName?.() ?? skill);
  const paid = { ...(player.getAttribute(LEVELS) ?? {}) };
  const from = Math.max(Number(oldLevel) || 1, Number(paid[key]) || 1);
  if (!(newLevel > from)) return;
  let points = 0;
  for (let level = from + 1; level <= newLevel; level++) points += LEVEL_POINTS(level);
  paid[key] = newLevel;
  player.setAttribute(LEVELS, paid);
  award(player, points, "level");
}

function casket({ player, tier }) {
  const base = CLUE[String(tier).toLowerCase()];
  if (!base) return;
  const opened = { ...(player.getAttribute(CLUES) ?? {}) };
  const count = Number(opened[tier]) || 0;
  if (count >= PAID_CASKETS) return;
  opened[tier] = count + 1;
  player.setAttribute(CLUES, opened);
  award(player, count === 0 ? base * 5 : base, "clue");
}

function npcDeath({ npc, killer }) {
  if (killer?.isPlayer?.()) bossKill(killer, npc?.getCurrentDefinition?.()?.getName?.() ?? npc?.getDefinition?.()?.getName?.() ?? "");
}

function bossKill(killer, npcName) {
  const name = npcName.toLowerCase();
  const brother = BROTHERS.has(name);
  const key = brother ? "barrows" : name;
  const row = brother ? { first: BOSSES.barrows.first, perKill: 5 } : BOSSES[name];
  if (!row) return;
  // Wiki: "any kill past the first 100 kills gives no points"; Barrows counts 100 runs of six brothers.
  const kills = { ...(killer.getAttribute(KILLED) ?? {}) };
  const done = Number(kills[key]) || 0;
  if (done >= (brother ? 600 : 100)) return;
  kills[key] = done + 1;
  killer.setAttribute(KILLED, kills);
  award(killer, done === 0 ? row.first : row.perKill, "boss");
}

/** Fights that end without an NPC death report each paid player's kill (the monster name, as Combat Achievements has it). */
const FIGHT_KILLS = new Map([["Nex", "Nex"], ["Hueycoatl, The", "The Hueycoatl"], ["The Nightmare", "The Nightmare"], ["Phosani's Nightmare", "Phosani's Nightmare"]]);

module.exports = function attachPoints(pluginApi) {
  api = pluginApi;
  api.persistAttribute(LEVELS, {});
  api.persistAttribute(CLUES, {});
  api.persistAttribute(KILLED, {});
  api.onNpcDeath(npcDeath);
  api.onCustomEvent("combat-achievements:kill", ({ player, monster }) => {
    if (player && FIGHT_KILLS.has(monster)) bossKill(player, FIGHT_KILLS.get(monster));
  });
  // Doom pays from delve level 8 (the Wiki table's footnote).
  api.onCustomEvent("doom:delve-defeated", ({ player, level }) => player && level >= 8 && bossKill(player, "Doom of Mokhaiotl"));
  api.onPlayerLevelUp(levelUp);
  api.onCustomEvent("collection-log:slot-filled", ({ player }) => player && award(player, SLOT_POINTS, "collection-log"));
  for (const opened of ["treasure-trails:casket-opened", "treasure-trails:casket-mimic"]) {
    api.onCustomEvent(opened, ({ player, tier }) => player && casket({ player, tier }));
  }
  api.onCustomEvent("diary:task-completed", ({ player, tier }) => player && award(player, DIARY[tier], "diary"));
  api.onCustomEvent("combat-achievements:completed", ({ player, task }) => player && award(player, COMBAT[task?.tier] ?? 0, "combat-achievement"));
};
Object.assign(module.exports, { LEVEL_POINTS, CLUE, DIARY, COMBAT });
