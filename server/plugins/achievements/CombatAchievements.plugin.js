/**
 * Combat Achievements (https://oldschool.runescape.wiki/w/Combat_Achievements): 655 tasks in six
 * tiers, their points and tier rewards, and the five interfaces. Tasks, tiers and rewards come
 * from the cache (Data.CombatAchievements); see docs/combat-achievements.md for the captured packets.
 *
 * Plain kill-count tasks finish from kill counts (Kills.CombatAchievements). Every other task is finished by the
 * content it belongs to, through events (the units in ./tasks/ for content this server has):
 *   api.emitCustomEvent("combat-achievements:complete", { player, task: "Perfect Zulrah" })  name or id; optional `silent: true` (no task line or popup) and `unlockMessages: true` (still announce a tier it reaches), as a league area hands out its tasks
 *   api.emitCustomEvent("combat-achievements:kill", { player, monster: "Barrows", count? })
 *                                       comes back with `total`, the kill count it now holds;
 *                                       announce(total), if given, runs before tasks finish
 *   answer "combat-achievements:kill-count" { player, counts, exact }  counts["Zulrah"] = n, at login;
 *                                       exact["Zulrah"] = true makes n the count (a higher saved one comes down)
 *   answer "combat-achievements:personal-best" { player, monster, best }   best in ticks
 *   answer "combat-achievements:reset-best" { player, monster, handled }
 *   api.emitCustomEvent("combat-achievements:tier", { player, tier: "Hard" })
 *                                       comes back with `unlocked`: whether the tier is reached,
 *                                       and `claimed`: whether its rewards were claimed from Ghommal
 *                                       and `currentThresholdMet`: whether current points still reach the tier
 *                                       and `allTasksDone`: whether every task of the tier is done
 *   answer "combat-achievements:team-size" { player, size }   the largest team the player can have
 *                                       (a Group Ironman's group): tasks needing more leave the tiers' thresholds
 *   api.emitCustomEvent("combat-achievements:open", { player, collectionLogCategory? })
 *                                       the account summary's row; a collection log boss's button
 *   answer "combat-achievements:summary" { player }  -> completed (tasks done), speed (speed tasks
 *                                       done), points (Combat Achievement points), tiers (tasks done per tier name), monsters (all finished categories),
 *                                       bosses (finished categories from the native boss list)
 *   api.emitCustomEvent("combat-achievements:failed", { player, task: "Perfect Zebak", reason })
 *                                       "You have failed <task>: <reason>", as the player's
 *                                       failure settings allow
 *   api.emitCustomEvent("combat-achievements:tell", { player })
 *                                       tells the tasks an NPC's death has finished so far. Only for a boss
 *                                       with lines after them (Phantom Muspah, Royal Titans): otherwise they follow the
 *                                       boss's lines and precede its loot (Lines.CombatAchievements.js)
 *   api.emitCustomEvent("combat-achievements:hold", {}) ... api.emitCustomEvent("combat-achievements:release", {})
 *                                       holds what is finished in between, past a loot roll too, and tells it at the
 *                                       release: a boss with lines about its loot before its tasks (Nex, the Hueycoatl).
 *                                       Both in one call, the release in a finally
 * and it emits "combat-achievements:completed" { player, silent, task: { id, name, tier } }.
 *
 *   ::ca complete <task name|id>   finish a task through the real path
 *   ::ca kc <monster> <n>           set a monster's kill count
 *   ::ca reset                      clear every task, claim and kill count, and the task units'
 *                                   saved progress (Praying to the Gods kills, Giants' Den kills, thrall damage)
 */
const Data = require("./combatachievements/Data.CombatAchievements");
const Progress = require("./combatachievements/Progress.CombatAchievements");
const Kills = require("./combatachievements/Kills.CombatAchievements");
const Lines = require("./combatachievements/Lines.CombatAchievements");
const Interface = require("./combatachievements/Interface.CombatAchievements");
const Rewards = require("./combatachievements/Rewards.CombatAchievements");
const SlayerHelmets = require("./combatachievements/SlayerHelmets.CombatAchievements");
const Fights = require("./combatachievements/Fights.CombatAchievements");
const KillingHit = require("./combatachievements/KillingHit.CombatAchievements");
const Spoiled = require("./combatachievements/Spoiled.CombatAchievements");
const ChaosFanaticTasks = require("./combatachievements/tasks/ChaosFanatic.CombatAchievements");
const GiantsTasks = require("./combatachievements/tasks/Giants.CombatAchievements");
const ThrallTasks = require("./combatachievements/tasks/Thralls.CombatAchievements");

const USAGE = "Usage: ::ca complete <task name|id> | ::ca kc <monster> <n> | ::ca reset";

function restore({ player }) {
  Progress.sendAll(player);
  Interface.restore(player);
  Kills.restore(player);
}

/** "combat-achievements:has-task" { player, task } comes back with `done`. */
function onHasTask(request) {
  const task = Data.taskNamed(request?.task);
  if (request?.player && task) request.done = Progress.isComplete(request.player, task.id);
}

function onFailed(request) {
  if (request?.player && request.task !== undefined) Progress.announceFailure(request.player, request.task, request.reason ?? "");
}

function onComplete(request) {
  if (request?.player && request.task !== undefined) request.completed = Progress.complete(request.player, request.task, { silent: request.silent === true, unlockMessages: request.unlockMessages === true });
}

/**
 * Whether the player has reached a tier (by name), for content locked behind one (Nex's private fights),
 * and whether they claimed its rewards, for perks that apply only once claimed.
 */
function onTier(request) {
  const tier = Data.tiers().find((each) => each.name.toLowerCase() === String(request?.tier ?? "").toLowerCase());
  if (!request?.player || !tier) return;
  const status = Progress.tierStatus(request.player, tier);
  request.unlocked = status > 0;
  request.claimed = status === 2;
  // Claimed tiers can outlive a raised threshold; passive rewards need current points.
  const cap = Progress.teamCap(request.player);
  request.currentThresholdMet = Progress.points(request.player) >= Progress.thresholdFor(request.player, tier, cap);
  // Every task of the tier done (Group Ironman's storage unlocks ask this, not the points).
  request.allTasksDone = [...Data.tasks().values()]
    .filter((task) => task.tier === tier.tier && !Progress.excused(task, cap))
    .every((task) => Progress.isComplete(request.player, task.id));
}

/** What the character has done, in totals (the Leagues' tasks ask). */
function onSummary(request) {
  const player = request?.player;
  if (!player) return;
  const done = Progress.completedTasks(player);
  request.completed = done.length;
  request.speed = done.filter((task) => task.type === Data.TYPE.SPEED).length;
  request.points = Progress.points(player);
  request.tiers = Object.fromEntries(Data.tiers().map((tier) => [tier.name, done.filter((task) => task.tier === tier.tier).length]));
  const finished = [...Data.monsters().values()].filter((monster) =>
    monster.tasks.length > 0 && Progress.monsterCount(player, monster) === monster.tasks.length);
  request.monsters = finished.map((monster) => monster.name);
  const bosses = new Set(Data.bossList().map((entry) => entry.monster));
  request.bosses = finished.filter((monster) => bosses.has(monster)).map((monster) => monster.name);
}

function onOpen({ player, collectionLogCategory }) {
  if (!player) return;
  if (collectionLogCategory) Interface.openForCollectionLog(player, collectionLogCategory);
  else Interface.open(player);
}

function caCommand({ player, parts }) {
  const [action, ...rest] = parts.slice(1);
  switch (action?.toLowerCase()) {
    case "complete": {
      const text = rest.join(" ");
      const task = /^\d+$/.test(text) ? Data.task(Number(text)) : Data.taskNamed(text);
      if (!task) player.sendMessage(`No combat task is called "${text}".`);
      else if (!Progress.complete(player, task)) player.sendMessage(`${task.name} is already complete.`);
      return true;
    }
    case "kc": {
      const count = Number(rest.at(-1));
      const monster = Data.monsterNamed(rest.slice(0, -1).join(" "));
      if (!monster || !Number.isInteger(count)) {
        player.sendMessage(USAGE);
        return true;
      }
      Kills.setCount(player, monster, count);
      Kills.checkTasks(player, monster);
      player.sendMessage(`${monster.name} kill count: ${count}.`);
      return true;
    }
    case "reset":
      Kills.reset(player);
      Progress.reset(player);
      player.setAttribute(ChaosFanaticTasks.PRAYING_KILLS_ATTRIBUTE, 0);
      player.setAttribute(GiantsTasks.KILLED_ATTRIBUTE, []);
      player.setAttribute(ThrallTasks.THRALL_DAMAGE_ATTRIBUTE, 0);
      player.sendMessage("Your Combat Achievements have been cleared.");
      return true;
    default:
      player.sendMessage(USAGE);
      return true;
  }
}

module.exports = {
  name: "CombatAchievements",
  description: "Combat Achievements: 655 tasks in six tiers with points, Ghommal's tier rewards, the five interfaces and boss kill counts.",
  register(api) {
    Data(api);
    Progress(api);
    Lines(api);
    Kills(api);
    Fights(api);
    KillingHit(api);
    Spoiled(api);
    Interface(api);
    Rewards(api);
    SlayerHelmets(api);
    // One file per content's tasks (<Unit>.CombatAchievements.js).
    require("./combatachievements/tasks/Barrows.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/GiantLairs.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/KalphiteQueen.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/GiantMole.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/DagannothKings.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/Vorkath.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/Sarachnis.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/Scorpia.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/KingBlackDragon.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/AlchemicalHydra.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/Cerberus.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/CrazyArchaeologist.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/Brutus.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/ChaosElemental.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/ChaosFanatic.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/GreaterDemons.CombatAchievements")(api);
    require("./combatachievements/tasks/Giants.CombatAchievements")(api);
    require("./combatachievements/tasks/DerangedArchaeologist.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/CorporealBeast.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/DemonicGorillas.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/ThermonuclearSmokeDevil.CombatAchievements")(api, Fights);
    require("./combatachievements/tasks/LizardmanShamans.CombatAchievements")(api, Fights);
    ThrallTasks(api);
    api.onPlayerLogin(restore);
    api.onCustomEvent("combat-achievements:complete", onComplete);
    // `combat-achievements:complete-all` { player }: every task done, without a message or popup each.
    api.onCustomEvent("combat-achievements:complete-all", ({ player } = {}) => {
      if (player) for (const id of Data.tasks().keys()) Progress.complete(player, id, { silent: true });
    });
    api.onCustomEvent("combat-achievements:has-task", onHasTask);
    api.onCustomEvent("combat-achievements:failed", onFailed);
    api.onCustomEvent("combat-achievements:open", onOpen);
    api.onCustomEvent("combat-achievements:tier", onTier);
    api.onCustomEvent("combat-achievements:summary", onSummary);
    api.registerCommand("ca", caCommand, api.core.PlayerRights.ADMINISTRATOR, "Combat Achievements: ::ca complete <task> | kc <monster> <n> | reset");
  },
  _test: { restore, onComplete, onTier, onSummary, caCommand },
};
