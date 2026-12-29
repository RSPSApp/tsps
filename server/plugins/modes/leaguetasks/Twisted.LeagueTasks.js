"use strict";

const Common = require("./Common.LeagueTasks");
const Complete = require("./Complete.LeagueTasks");
const RECEIVED = "league:twisted-raid-uniques";

function assignment({ player, task }) {
  if (!task || Common.leagueOf(player) !== 1) return;
  const name = task.toLowerCase().trim().replace(/\s+/g, "-");
  const target = /^(bronze|iron|steel)-dragons?$/.test(name) ? "metal-dragon"
    : name === "jellies" ? "jelly" : name === "lizardmen" ? "lizardman"
    : name.replace(/s$/, "");
  Common.api.emitCustomEvent("twisted:assignment", { player, target });
}

function unique({ player, itemId, table }) {
  if (Common.leagueOf(player) !== 1 || !table?.includes(itemId)) return;
  const ids = new Set(player.getAttribute(RECEIVED) ?? []);
  ids.add(itemId);
  player.setAttribute(RECEIVED, [...ids]);
  if (table.every(id => ids.has(id))) Complete.complete(player, "receive-all-chambers-of-xeric-uniques", 1);
}

// Twisted League/Guide/Slayer. Historical weights are unknown, so draw
// uniformly. Keep Konar's unlock rows for red dragons and lizardmen.
const KONAR = 8;
const assignments = new Map([
  ["aberrant spectres", [50, 99, 60]], ["abyssal demons", [135, 170, 85]],
  ["ankou", [60, 99]], ["banshees", [96, 142, 15]], ["black demons", [59, 99]],
  ["bloodveld", [130, 180, 50]], ["blue dragons", [53, 97]], ["brutal black dragons", [20, 33, 77]],
  ["cows", [27, 43]], ["dagannoth", [136, 143]], ["drakes", [50, 100, 84]],
  ["dust devils", [81, 150, 65]], ["fire giants", [98, 146]], ["greater demons", [80, 150]],
  ["hellhounds", [90, 146]], ["hill giants", [25, 80]], ["hydras", [100, 150, 95]],
  ["iron dragons", [25, 40]], ["jellies", [103, 146, 52]], ["lizardmen", [87, 160]],
  ["moss giants", [51, 94]], ["nechryael", [90, 148, 80]], ["red dragons", [50, 100]],
  ["sand crabs", [45, 50]], ["steel dragons", [10, 24]], ["sulphur lizards", [50, 100, 44]],
  ["temple spiders", [50, 100]], ["trolls", [84, 144]], ["undead druids", [80, 145]],
  ["wyrms", [130, 169, 62]],
]);

function konarAccess(e) {
  if (e.master.id !== KONAR || Common.leagueOf(e.player) !== 1) return;
  e.combat = 5;
  e.allowed = e.player.getSkillManager().getCombatLevel() >= e.combat;
}

function konarPool(e) {
  if (e.master.id !== KONAR || Common.leagueOf(e.player) !== 1) return;
  const skills = e.player.getSkillManager();
  const level = skills.getMaxLevel(Common.api.core.Skill.SLAYER);
  const entries = [];
  for (const task of e.tasks.values()) {
    const range = assignments.get(task.name);
    if (!range || level < (range[2] ?? 1)) continue;
    if (skills.getCombatLevel() > 50 && ["cows", "sand crabs"].includes(task.name)) continue;
    const base = e.entries.find(row => row.task.id === task.id);
    entries.push({ ...base, masterId: KONAR, task, min: range[0], max: range[1], weight: 1, areaRows: base?.areaRows ?? [] });
  }
  e.entries = entries;
}

// Some historic tasks now share a broader NPC category, such as spiders.
function variant(e) {
  if (!e.player || e.task.masterId !== KONAR || Common.leagueOf(e.player) !== 1) return;
  const name = e.task.task?.name;
  if (!assignments.has(name) || !name.endsWith("s")) return;
  if (e.name?.toLowerCase() === name.slice(0, -1)) e.matches = true;
}

module.exports = function attach(api) {
  api.onCustomEvent("slayer:master-access", konarAccess);
  api.onCustomEvent("slayer:task-pool", konarPool);
  api.onCustomEvent("slayer:task-variant", variant);
  api.persistAttribute(RECEIVED, []);
  api.onCustomEvent("slayer:task-completed", assignment);
  api.onCustomEvent("cox:unique-received", unique);
};
