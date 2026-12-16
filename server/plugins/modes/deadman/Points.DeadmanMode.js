"use strict";

/**
 * Where Skull Points come from (Wiki: Deadman: Annihilation/Points; Skull.DeadmanMode.js keeps the balance). Quest points give
 * none ("points are not rewarded for obtaining quest points from completing quests").
 * - Levelling: 5 points for each level from 2 to 49, 10 for each from 50 to 98, 300 for level 99 (23 skills: 5,520 + 11,270 + 6,900).
 *   Each level pays once however often the skill is reset and regained (the highest level paid is kept per skill).
 * - Collection log: 10 for each new slot.
 * - Clue caskets: 5, 8, 15, 20, 30 or 55 (beginner to master) a casket, five times that for the first of a tier.
 * - Achievement diaries: 15, 25, 40 or 60 for each easy, medium, hard or elite task.
 * - Combat achievements: 10, 15, 25, 35, 50 or 75 for each easy to grandmaster task.
 * Not built: boss kills (a first-kill bonus and a per-kill figure per boss) and Breach damage.
 */
const LEVEL_POINTS = (level) => (level >= 99 ? 300 : level >= 50 ? 10 : 5);
const CLUE = { beginner: 5, easy: 8, medium: 15, hard: 20, elite: 30, master: 55 };
const DIARY = { easy: 15, medium: 25, hard: 40, elite: 60 };
const COMBAT = [0, 10, 15, 25, 35, 50, 75];
const SLOT_POINTS = 10;
const BOSSES = Object.fromEntries(Object.entries(require("./data/boss-points.json")).filter(([name]) => !/[(:]/.test(name)).map(([name, row]) => [name.toLowerCase(), row]));
const BROTHERS = new Set(["ahrim the blighted", "dharok the wretched", "guthan the infested", "karil the tainted", "torag the corrupted", "verac the defiled"]);
const KILLED = "deadman:skull-bosses";
const LEVELS = "deadman:skull-levels";
const CLUES = "deadman:skull-clue-tiers";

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
  const seen = new Set(player.getAttribute(CLUES) ?? []);
  const first = !seen.has(tier);
  if (first) player.setAttribute(CLUES, [...seen, tier]);
  award(player, first ? base * 5 : base, "clue");
}

function bossKill({ npc, killer }) {
  if (!killer?.isPlayer?.()) return;
  const name = (npc?.getCurrentDefinition?.()?.getName?.() ?? npc?.getDefinition?.()?.getName?.() ?? "").toLowerCase();
  const brother = BROTHERS.has(name);
  const key = brother ? "barrows" : name;
  const row = brother ? { first: BOSSES.barrows.first, perKill: 5 } : BOSSES[name];
  if (!row) return;
  const seen = new Set(killer.getAttribute(KILLED) ?? []);
  if (!seen.has(key)) killer.setAttribute(KILLED, [...seen, key]);
  award(killer, row.perKill + (seen.has(key) ? 0 : row.first), "boss");
}

module.exports = function attachPoints(pluginApi) {
  api = pluginApi;
  api.persistAttribute(LEVELS, {});
  api.persistAttribute(CLUES, []);
  api.persistAttribute(KILLED, []);
  api.onNpcDeath(bossKill);
  api.onPlayerLevelUp(levelUp);
  api.onCustomEvent("collection-log:slot-filled", ({ player }) => player && award(player, SLOT_POINTS, "collection-log"));
  api.onCustomEvent("treasure-trails:casket-opened", ({ player, tier }) => player && casket({ player, tier }));
  api.onCustomEvent("diary:task-completed", ({ player, tier }) => player && award(player, DIARY[tier], "diary"));
  api.onCustomEvent("combat-achievements:completed", ({ player, task }) => player && award(player, COMBAT[task?.tier] ?? 0, "combat-achievement"));
};
Object.assign(module.exports, { BOSSES, LEVEL_POINTS, CLUE, DIARY, COMBAT });
