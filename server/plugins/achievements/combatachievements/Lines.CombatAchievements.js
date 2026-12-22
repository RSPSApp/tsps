/**
 * When a finished task is told. A task is credited the moment its rule is met, but live tells a kill's tasks after
 * the boss's own lines (kill count, then fight duration) and before its loot, all on one tick: rsprox 227/910596
 * tick 2649 (Vorkath), 911391 tick 1219 (Brutus), 910541 tick 2184 (Nex). The plugins that judge tasks hear an NPC's
 * death before most bosses have said their lines, so what a death finishes waits here until
 *   - the player's loot is rolled ("npc-drops:roll"),
 *   - "combat-achievements:tell" { player }: a boss that has more lines to say after its tasks, or
 *   - every plugin has heard the death ("npc-death:finished"), which nothing waits past.
 * A boss whose fight ends outside a death, or whose tasks follow its loot lines, holds them itself between
 * "combat-achievements:hold" and "combat-achievements:release" (always both, in one call): there a loot roll lets
 * nothing go (Nex, the Hueycoatl).
 * Everything here happens within one call of the death's dispatch: nobody can log out or die in between. A task
 * finished outside an NPC's death is told at once, and so is an Echo boss's: its encounter orders its own lines.
 */
const Data = require("./Data.CombatAchievements");

/** The deaths being dispatched and the bosses' own holds, innermost last: { holds, pastLoot, counted: the players told a kill count }. */
const deaths = [];
/** player -> what to tell them, in the order it was finished. */
const waiting = new Map();

function tell(player) {
  const lines = waiting.get(player);
  if (!lines) return;
  waiting.delete(player);
  for (const line of lines) {
    try {
      line();
    } catch (error) {
      console.warn("[combat-achievements] telling a finished task threw", error);
    }
  }
}

/** Runs `line` now, or with the rest of the kill's when an NPC's death is being dispatched. */
function say(player, line) {
  if (!deaths.at(-1)?.holds) {
    line();
    return;
  }
  const lines = waiting.get(player);
  if (lines) lines.push(line);
  else waiting.set(player, [line]);
}

function deathStarted({ npc } = {}) {
  deaths.push({ holds: !npc?.getAttribute?.("echo-boss:encounter"), counted: new Set() });
}

function deathFinished() {
  deaths.pop();
  if (deaths.length === 0) for (const player of [...waiting.keys()]) tell(player);
}

function held() {
  deaths.push({ holds: true, pastLoot: true, counted: new Set() });
}

/** The player has been told a boss's kill count (interface/BossKillCount.plugin.js). */
function counted(player) {
  deaths.at(-1)?.counted.add(player);
}

/** Loot comes after the tasks, but they still wait for a kill count its boss's plugin tells later in the dispatch (Brutus). */
function lootRolled({ player, npc } = {}) {
  if (!waiting.has(player) || deaths.at(-1)?.pastLoot) return;
  const name = npc?.getCurrentDefinition?.()?.getName?.() ?? npc?.getDefinition?.()?.getName?.() ?? "";
  if (Data.monsterNamed(name)?.byEvent && !deaths.at(-1)?.counted.has(player)) return;
  tell(player);
}

module.exports = function attachLines(api) {
  api.onCustomEvent("npc-death:started", deathStarted);
  api.onCustomEvent("npc-death:finished", deathFinished);
  api.onCustomEvent("npc-drops:roll", lootRolled);
  api.onCustomEvent("combat-achievements:hold", held);
  api.onCustomEvent("combat-achievements:release", deathFinished);
  api.onCustomEvent("combat-achievements:tell", ({ player } = {}) => tell(player));
};

Object.assign(module.exports, { say, counted });
