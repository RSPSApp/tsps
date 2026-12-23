/**
 * Kill counts for Combat Achievements, and the kill-count tasks they finish ("Kill the King Black
 * Dragon 10 times.", "Open Obor's chest once."). The count's target comes from the task's own
 * description (Data.CombatAchievements.killCountTarget), so every plain kill-count task works without a rule.
 *
 * A kill counts for its monster when an NPC of that name dies with the player as killer. Content
 * that is not one NPC's death (a chest, a wave, a subdued boss, a raid) is counted by its plugin:
 *   api.emitCustomEvent("combat-achievements:kill", { player, monster: "Barrows", count? })
 * where `count` is the plugin's own count after this kill, when it keeps one; the request comes
 * back with `total`, the kill count Combat Achievements now holds (what the boss page shows), so
 * the plugin can tell the player one number. An `announce(total)` function in the request is
 * called with it before any task finishes, so the kill-count message comes first, as live sends
 * it. "combat-achievements:count" { player, monster } comes back with `total` and changes
 * nothing. At login, plugins
 * that keep a count answer
 *   "combat-achievements:kill-count" { player, counts, exact }  -> counts["Zulrah"] = 41
 * so kills from before Combat Achievements still finish their tasks (as the Wiki says kill-count
 * tasks were completed retroactively). A saved count only rises to a plugin's, unless the plugin
 * marks its count as the count (`exact["Zulrah"] = true`): then a higher saved count comes down to
 * it (Zulrah's, which counted each kill twice before #3577). The boss pages show the count through
 * the monster's kill-count varp (data/bosses.json).
 *
 * A quest's own kill of Desert Treasure II's bosses is in the kill count but not in the tasks (rsprox 1703;
 * Wiki): its plugin adds `quest: true` to the request, or sets QUEST_KILL on the boss it leaves to be counted
 * here. Those kills are saved beside the counts, so a later kill or login doesn't count them either.
 *
 * Counts are saved by monster name: the cache's monster keys (enum 3970) are alphabetical and move
 * when a monster is added. Saves keyed by number are from before, and read through the keys of
 * the cache they were written on (data/legacy-monster-keys.json).
 */
const Data = require("./Data.CombatAchievements");
const Progress = require("./Progress.CombatAchievements");
const Wilderness = require("../../bosses/wildernessbosses/Common.WildernessBosses");
const LEGACY_KEYS = require("./data/legacy-monster-keys.json").names;

const KILLS_ATTRIBUTE = "combat-achievements:kills";
/** The kills among them, by monster name, that no task counts. */
const QUEST_KILLS_ATTRIBUTE = "combat-achievements:quest-kills";
/** Set on an NPC: this boss is a quest's, so no Combat Achievement counts its fight. */
const QUEST_KILL = "combat-achievements:quest-kill";

let pluginApi;

function counts(player) {
  const all = {};
  for (const [key, value] of Object.entries(player.getAttribute(KILLS_ATTRIBUTE) ?? {})) {
    const name = /^\d+$/.test(key) ? LEGACY_KEYS[key] : key;
    if (name) all[name] = Math.max(Number(all[name]) || 0, Number(value) || 0);
  }
  return all;
}

function killCount(player, monster) {
  return Number(counts(player)[monster.name]) || 0;
}

function sendKillCount(player, monster) {
  // A monster whose page adds several varps (TzHaar-Ket-Rak's challenges) is left to its plugin.
  if (monster.killVarps.length !== 1) return;
  player.getPacketSender().sendConfig(monster.killVarps[0], killCount(player, monster));
}

/**
 * The monsters an Echo boss's kill counts for (Raging Echoes, 10 December 2024: "Echo boss kills now count
 * towards the Kill Count tasks of Combat Achievements"), by echo-boss key. Sol Heredit and the Corrupted
 * Hunllef are not here: the Colosseum and the Gauntlet report their Echo kills themselves (rsprox.net 1158).
 */
const ECHO_MONSTERS = {
  cerberus: ["Cerberus"], "kalphite-queen": ["Kalphite Queen"],
  "dagannoth-kings": ["DK: Rex", "DK: Prime", "DK: Supreme"],
  "thermonuclear-smoke-devil": ["Thermonuclear Smoke Devil"], "grotesque-guardians": ["Grotesque Guardians"],
  "king-black-dragon": ["King Black Dragon"], hespori: ["Hespori"], amoxliatl: ["Amoxliatl"],
};

/** The saved Echo kills that count for `name`: added for the tasks only, never to the normal kill count. */
function echoKills(player, name) {
  const request = { player };
  pluginApi?.emitCustomEvent?.("echo-boss:progress", request);
  let total = 0;
  for (const [boss, names] of Object.entries(ECHO_MONSTERS)) if (names.includes(name)) total += request.kills?.[boss] ?? 0;
  return total;
}

/** "league:echo-statistics" { player }: after an Echo kill's own lines, and at login. */
function onEchoStatistics({ player }) {
  for (const name of Object.values(ECHO_MONSTERS).flat()) {
    const monster = Data.monsterNamed(name);
    if (monster) checkTasks(player, monster);
  }
}

/** Finishes the monster's kill-count tasks its count now reaches. */
function checkTasks(player, monster, { silent = false } = {}) {
  const questKills = Number(player.getAttribute(QUEST_KILLS_ATTRIBUTE)?.[monster.name]) || 0;
  const count = killCount(player, monster) - questKills + echoKills(player, monster.name);
  for (const task of monster.tasks) {
    if (task.killCount !== null && count >= task.killCount) Progress.complete(player, task, { silent });
  }
}

function setCount(player, monster, value) {
  const all = counts(player);
  all[monster.name] = Math.max(0, Math.floor(value));
  player.setAttribute(KILLS_ATTRIBUTE, all);
  sendKillCount(player, monster);
}

/**
 * One more kill (or `amount`), raised to the plugin's own `count` when it is ahead. `announce`
 * hears the new count before any kill-count task finishes. `quest`: the tasks don't count this one.
 */
function addKill(player, monster, { amount = 1, count = null, announce = null, quest = false } = {}) {
  if (!player || !monster) return;
  if (quest) {
    const quests = player.getAttribute(QUEST_KILLS_ATTRIBUTE) ?? {};
    player.setAttribute(QUEST_KILLS_ATTRIBUTE, { ...quests, [monster.name]: (Number(quests[monster.name]) || 0) + amount });
  }
  const next = Math.max(killCount(player, monster) + amount, Number.isFinite(count) ? count : 0);
  setCount(player, monster, next);
  if (typeof announce === "function") announce(next);
  checkTasks(player, monster);
}

function npcName(npc) {
  return npc?.getCurrentDefinition?.()?.getName?.() ?? npc?.getDefinition?.()?.getName?.() ?? null;
}

function onNpcDeath(event) {
  if (event?.npc?.getAttribute?.("echo-boss:encounter")) return;
  if (event?.npc?.getMaxHitpoints?.() === 1) return;
  const player = event?.killer;
  if (!player?.isPlayer?.() && !player?.getPacketSender) return;
  const monster = Data.monsterForNpc(npcName(event.npc) ?? "");
  if (!monster || monster.byEvent) return;
  addKill(player, monster, { quest: event.npc.getAttribute?.(QUEST_KILL) === true });
}

function onKill(request) {
  const monster = Data.monsterNamed(request?.monster ?? "");
  if (!request?.player || !monster) return;
  addKill(request.player, monster, {
    amount: Number(request.amount ?? 1),
    count: Number.isFinite(request.count) ? request.count : null,
    announce: request.announce ?? null,
    quest: request.quest === true,
  });
  request.total = killCount(request.player, monster);
}

/** "combat-achievements:count" { player, monster } -> total: the count, read only. */
function onCount(request) {
  const monster = Data.monsterNamed(request?.monster ?? "");
  if (!request?.player || !monster) return;
  request.total = killCount(request.player, monster);
}

/** A category's name as its monster keys compare: "Nightmare, The" and "The Nightmare" are one. */
function logKey(name) {
  return String(name)
    .toLowerCase()
    .replace(/, the$/, "")
    .replace(/^the /, "")
    .replace(/'/g, "")
    .trim();
}

let logCategories = null;

/**
 * Collection log category key -> the monsters whose kills its page counts. A category named after
 * one monster answers with that monster; shared pages are laid out by PAGE_COUNTERS below, and
 * data/monsters.json's collectionLog names name the pages whose names differ.
 */
function collectionLogCategories() {
  if (logCategories) return logCategories;
  logCategories = new Map();
  const add = (category, monster) => {
    const key = logKey(category);
    if (!key) return;
    if (!logCategories.has(key)) logCategories.set(key, new Set());
    logCategories.get(key).add(monster);
  };
  const monsters = [...Data.monsters().values()];
  for (const monster of monsters) add(monster.name, monster.name);
  // data/monsters.json's names are hand-written: compare them without the article or apostrophes.
  const byKey = new Map(monsters.map((monster) => [logKey(monster.name), monster.name]));
  for (const [name, page] of Object.entries(Data.collectionLogPages())) {
    const canonical = byKey.get(logKey(name));
    if (canonical) add(page, canonical);
  }
  return logCategories;
}

/**
 * Pages with more than one count line, in cache script 2735's order: the first monster fills
 * `count`, the rest `extraCounts`. The script labels them itself (Dagannoth Supreme/Prime/Rex,
 * Corrupted/Normal Gauntlet, Nightmare/Phosani's Nightmare).
 */
const PAGE_COUNTERS = {
  "Dagannoth Kings": ["DK: Supreme", "DK: Prime", "DK: Rex"],
  "The Gauntlet": ["Corrupted Hunllef", "Crystalline Hunllef"],
  "The Nightmare": ["Nightmare, The", "Phosani's Nightmare"],
};

/**
 * The Wilderness pairs: cache script 2735 puts the singles boss on the first line and the main
 * boss on the second. The singles' kills live in the Wilderness bosses plugin, not Combat
 * Achievements.
 */
const WILDERNESS_PAIRS = {
  "Callisto and Artio": "Callisto",
  "Venenatis and Spindel": "Venenatis",
  "Vet'ion and Calvar'ion": "Vet'ion",
};

let pageCounters = null;
let wildernessPairs = null;

function countedPages() {
  pageCounters ??= new Map(Object.entries(PAGE_COUNTERS).map(([page, monsters]) => [logKey(page), monsters]));
  return pageCounters;
}

function wildernessPairMain(key) {
  wildernessPairs ??= new Map(Object.entries(WILDERNESS_PAIRS).map(([page, monster]) => [logKey(page), monster]));
  return wildernessPairs.get(key);
}

/** A page named after one monster answers with it; a shared page must be in PAGE_COUNTERS. */
function singlePageMonster(key) {
  const names = collectionLogCategories().get(key);
  return names && names.size === 1 ? [...names] : null;
}

/**
 * "collection-log:category-count" { player, category }: the log's boss page shows the monster's
 * kill count. Content that keeps its own count answers first; only a page nobody else answered
 * is filled here, from the Combat Achievements count the boss page already shows. A shared page
 * fills each of its lines in the order cache script 2735 reads them.
 */
function onCollectionLogCount(request) {
  if (!request?.player || typeof request.category !== "string" || Number.isFinite(request.count)) return;
  const key = logKey(request.category);
  const mainName = wildernessPairMain(key);
  if (mainName) {
    const main = Data.monsterNamed(mainName);
    const single = Wilderness.LAIRS.find((lair) => lair.killVarp && lair.monster === mainName);
    if (!main || !single) return;
    const kills = request.player.getAttribute(Wilderness.KILLS_ATTRIBUTE) ?? {};
    request.count = Number(kills[single.key]) || 0;
    request.extraCounts = [killCount(request.player, main)];
    return;
  }
  const monsters = countedPages().get(key) ?? singlePageMonster(key);
  if (!monsters) return;
  const [first, ...extra] = monsters;
  const monster = Data.monsterNamed(first);
  if (!monster) return;
  request.count = killCount(request.player, monster);
  request.extraCounts = extra.map((name) => {
    const other = Data.monsterNamed(name);
    return other ? killCount(request.player, other) : 0;
  });
}

/** At login: catch up with the counts plugins keep, send every count, finish what they reach. */
function restore(player) {
  const request = { player, counts: {}, exact: {} };
  pluginApi?.emitCustomEvent("combat-achievements:kill-count", request);
  const all = counts(player);
  for (const [name, value] of Object.entries(request.counts)) {
    const monster = Data.monsterNamed(name);
    const count = Math.floor(Number(value));
    if (!monster || !(count >= 0)) continue;
    if (count > (Number(all[monster.name]) || 0) || request.exact[name] === true) all[monster.name] = count;
  }
  player.setAttribute(KILLS_ATTRIBUTE, all);
  for (const monster of Data.monsters().values()) {
    if (killCount(player, monster) > 0) {
      sendKillCount(player, monster);
      checkTasks(player, monster, { silent: true });
    }
  }
}

/** `::ca reset`. The quest kills stay: plugins that keep their own count give it back at login, the quest's with it. */
function reset(player) {
  const all = counts(player);
  player.setAttribute(KILLS_ATTRIBUTE, {});
  for (const name of Object.keys(all)) {
    const monster = Data.monsterNamed(name);
    if (monster) sendKillCount(player, monster);
  }
}

module.exports = function attachKills(api) {
  pluginApi = api;
  api.persistAttribute(KILLS_ATTRIBUTE, {});
  api.persistAttribute(QUEST_KILLS_ATTRIBUTE, {});
  api.onNpcDeath(onNpcDeath);
  api.onCustomEvent("combat-achievements:kill", onKill);
  api.onCustomEvent("league:echo-statistics", onEchoStatistics);
  api.onCustomEvent("combat-achievements:count", onCount);
  api.onCustomEvent("collection-log:category-count", onCollectionLogCount);
};

Object.assign(module.exports, { KILLS_ATTRIBUTE, QUEST_KILLS_ATTRIBUTE, QUEST_KILL, counts, killCount, setCount, addKill, checkTasks, onNpcDeath, onKill, onEchoStatistics, ECHO_MONSTERS, onCount, onCollectionLogCount, collectionLogCategories, logKey, restore, reset });
