/**
 * A player's Combat Achievements: the finished tasks (one bit each, in the 21 ca_task_completed
 * varps the cache's scripts test) and everything the interfaces show from them - points, tasks
 * done per tier and per boss, the tier thresholds and each tier's status.
 *
 * As captured finishing a task, all on the tick: its ca_task_completed varp, its tier's count,
 * ca_points, its boss's count, the tier's status when that crosses the threshold, the message
 * (CA_ID-prefixed from rev 234: the chat script makes it a "View" link), then the "Combat Task
 * Completed!" popup with jingle 76; the unlock message a tick later. Popups queue
 * (Notifications.plugin.js).
 */
const Data = require("./Data.CombatAchievements");
const Lines = require("./Lines.CombatAchievements");

const COMPLETED_ATTRIBUTE = "combat-achievements:completed";
const CLAIMED_ATTRIBUTE = "combat-achievements:claimed";

const POPUP_SETTING_VARBIT = 12455; // ca_task_popup: popups showed live while it was 0
const POPUP_OFF = 1;
const POPUP_TITLE = "Combat Task Completed!";
const POPUP_COLOUR = 14733725;
const JINGLE = { id: 76, length: 4974 };
const TASK_NAME_COLOUR = "0cc919";
// All Settings: "Combat Achievement Tasks - Failure" (on by default) and "- Repeat failure".
const FAILURE_SETTING_VARBIT = 12454; // ca_failure_notifications_enabled
const REFAILURE_SETTING_VARBIT = 12457; // ca_refailure_notifications_enabled

let pluginApi;

/** The 21 varp values, task id N at bit N % 32 of the (N / 32)th. */
function words(player) {
  const stored = player.getAttribute(COMPLETED_ATTRIBUTE);
  return Data.TASK_VARPS.map((_, index) => (Array.isArray(stored) ? Number(stored[index]) | 0 : 0));
}

function isComplete(player, taskId) {
  const id = Number(taskId);
  return ((words(player)[id >>> 5] >>> (id & 31)) & 1) === 1;
}

function completedTasks(player) {
  return [...Data.tasks().values()].filter((task) => isComplete(player, task.id));
}

function points(player) {
  return completedTasks(player).reduce((sum, task) => sum + task.points, 0);
}

function claimedTiers(player) {
  const stored = player.getAttribute(CLAIMED_ATTRIBUTE);
  return new Set(Array.isArray(stored) ? stored.map(Number) : []);
}

/**
 * The largest team the player can ever take part in, as content says
 * ("combat-achievements:team-size" { player, size }: a Group Ironman's group), or null for any.
 */
function teamCap(player) {
  const query = { player, size: null };
  pluginApi?.emitCustomEvent("combat-achievements:team-size", query);
  return Number.isInteger(query.size) && query.size > 0 ? query.size : null;
}

/** Whether a task needs a bigger team than `cap` (such a task isn't asked of the player). */
function excused(task, cap) {
  return cap !== null && task.teamSize > cap;
}

/**
 * The points the player needs for `tier`: every point of it and the tiers below, less the tasks
 * that need a bigger team than they can have (Wiki, Group Ironman Mode: Combat Achievements).
 */
function thresholdFor(player, tier, cap = teamCap(player)) {
  if (cap === null) return tier.threshold;
  let left = tier.threshold;
  for (const task of Data.tasks().values()) if (task.tier <= tier.tier && excused(task, cap)) left -= task.points;
  return left;
}

/** 0 locked, 1 unlocked (rewards to claim), 2 claimed. */
function tierStatus(player, tier, total = points(player)) {
  if (claimedTiers(player).has(tier.tier)) return 2;
  return total >= thresholdFor(player, tier) ? 1 : 0;
}

/** The tiers with rewards waiting, Easy first. */
function claimableTiers(player) {
  const total = points(player);
  return Data.tiers().filter((tier) => tierStatus(player, tier, total) === 1);
}

function setClaimed(player, tier) {
  const claimed = claimedTiers(player);
  claimed.add(tier.tier);
  player.setAttribute(CLAIMED_ATTRIBUTE, [...claimed].sort((a, b) => a - b));
  const sender = player.getPacketSender();
  sender.sendVarbit(Data.TIER_VARBITS.STATUS[tier.index], 2);
  sender.sendVarbit(Data.TIER_VARBITS.LAMP_CLAIMED[tier.index], 1);
}

function tierCount(player, tier) {
  return tier.tasks.filter((task) => isComplete(player, task.id)).length;
}

function monsterCount(player, monster) {
  return monster.tasks.filter((task) => isComplete(player, task.id)).length;
}

/** Everything the interfaces read, as sent at login (only what is set, as captured). */
function sendAll(player, { onlySet = true } = {}) {
  const sender = player.getPacketSender();
  const send = (varbit, value) => { if (!onlySet || value !== 0) sender.sendVarbit(varbit, value); };
  const total = points(player);
  Data.TASK_VARPS.forEach((varp, index) => {
    const value = words(player)[index];
    if (!onlySet || value !== 0) sender.sendConfig(varp, value);
  });
  for (const tier of Data.tiers()) {
    send(Data.TIER_VARBITS.STATUS[tier.index], tierStatus(player, tier, total));
    send(Data.TIER_VARBITS.LAMP_CLAIMED[tier.index], claimedTiers(player).has(tier.tier) ? 1 : 0);
    send(Data.TIER_VARBITS.COMPLETED[tier.index], tierCount(player, tier));
  }
  for (const monster of Data.monsters().values()) {
    if (monster.tasksVarbit !== null) send(monster.tasksVarbit, monsterCount(player, monster));
  }
  send(Data.POINTS_VARBIT, total);
  const cap = teamCap(player);
  for (const tier of Data.tiers()) sender.sendVarbit(Data.TIER_VARBITS.THRESHOLD[tier.index], thresholdFor(player, tier, cap));
}

/** The counts again (points, per tier, per boss), as captured when a boss page goes back to the list. */
function sendCounts(player) {
  const sender = player.getPacketSender();
  sender.sendVarbit(Data.POINTS_VARBIT, points(player));
  for (const tier of Data.tiers()) sender.sendVarbit(Data.TIER_VARBITS.COMPLETED[tier.index], tierCount(player, tier));
  for (const monster of Data.monsters().values()) {
    if (monster.tasksVarbit !== null) sender.sendVarbit(monster.tasksVarbit, monsterCount(player, monster));
  }
}

function article(tierName) {
  return /^[aeiou]/i.test(tierName) ? "an" : "a";
}

function pointsText(task) {
  return `${task.points} point${task.points === 1 ? "" : "s"}`;
}

function announce(player, task) {
  const tierName = Data.tiers()[task.tier - 1].name.toLowerCase();
  player.sendMessage(`CA_ID:${task.id}|Congratulations, you've completed ${article(tierName)} ${tierName} combat task: <col=${TASK_NAME_COLOUR}>${task.name}</col> (${pointsText(task)}).`);
}

/**
 * Who hands the rewards out, as live words it: Raging Echoes (rev 227 "Leagues V") "either Ghommal or the Sage in
 * Lumbridge", Demonic Pacts (237) "either Ghommal or Leagues Tutor In Yama's League lair", Grid Master (234) "Laidee
 * Gnonock", the main game (231) "Ghommal".
 */
function rewardsFrom(player) {
  const query = { player, league: null };
  pluginApi?.emitCustomEvent("league:profile", query);
  const league = Number(query.league);
  if (query.league !== null && league === 5) return "either Ghommal or the Sage in Lumbridge";
  if (query.league !== null && league === 6) return "either Ghommal or Leagues Tutor In Yama's League lair";
  const grid = { player, playing: false };
  pluginApi?.emitCustomEvent("gridmaster:is-playing", grid);
  return grid.playing === true ? "Laidee Gnonock" : "Ghommal";
}

function announceUnlock(player, tier) {
  player.sendMessage(`You've completed enough Combat Achievement tasks to unlock ${tier.name} Tier rewards! You can now claim your rewards from ${rewardsFrom(player)}.`);
}

/** The tier lines waiting for the next tick, by player (`announceLater`). */
const pendingUnlocks = new Map();

/**
 * Announces tiers one tick on. Live never sends the tier line on the task's own tick: all 16 recorded with a task line
 * come one or two ticks later (227/910264: Vorkath's task on tick 5210, the tier on 5211), and so does the one an area's
 * tasks reach (237/01107: the tasks and the area line on tick 4958, the tier line on 4959). Tiers asked for in the same tick
 * go out together, in order, once. A player who logs out first gets nothing: the tier's status varbit is already set
 * and is sent again at login, so the line is not owed and is never repeated.
 */
function announceLater(player, tiers) {
  if (!tiers.length) return;
  const waiting = pendingUnlocks.get(player);
  if (waiting) {
    waiting.push(...tiers);
    return;
  }
  pendingUnlocks.set(player, [...tiers]);
  const { Task, TaskManager } = pluginApi.core;
  // Its own key: a cancel of the player's tasks (logout, a quest) must not strand the entry, and the task always clears it.
  const key = {};
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, key, false);
    }

    execute() {
      this.stop();
      const list = pendingUnlocks.get(player) ?? [];
      pendingUnlocks.delete(player);
      if (player.isRegistered?.() === false) return;
      for (const each of list) announceUnlock(player, each);
    }
  })());
}

/**
 * "You have failed <task>: <reason>", when failure notifications are on, and for a task already
 * done only when repeat failures are on too.
 */
function announceFailure(player, taskName, reason) {
  const task = Data.taskNamed(taskName);
  const sender = player.getPacketSender();
  if (sender.getVarbit(FAILURE_SETTING_VARBIT) !== 1) return false;
  if (task && isComplete(player, task.id) && sender.getVarbit(REFAILURE_SETTING_VARBIT) !== 1) return false;
  player.sendMessage(`You have failed <col=${TASK_NAME_COLOUR}>${task?.name ?? taskName}</col>: ${reason}`);
  return true;
}

function popup(player, task) {
  if (player.getPacketSender().getVarbit?.(POPUP_SETTING_VARBIT) === POPUP_OFF) return;
  pluginApi?.emitCustomEvent("notification:show", {
    player,
    title: POPUP_TITLE,
    text: `Task Completed: <col=ffffff>${task.name}</col> (${pointsText(task)})`,
    colour: POPUP_COLOUR,
    jingle: JINGLE,
  });
}

function tellCompleted(player, task, silent) {
  pluginApi?.emitCustomEvent("combat-achievements:completed", { player, silent, task: { id: task.id, name: task.name, tier: task.tier } });
}

/**
 * Finishes a task, by id, cache name or task. True when it was not done before. `silent` skips the
 * messages and popup (retroactive completions at login).
 */
function complete(player, taskRef, { silent = false, unlockMessages = false } = {}) {
  const task = typeof taskRef === "object" ? taskRef : typeof taskRef === "string" ? Data.taskNamed(taskRef) : Data.task(taskRef);
  if (!player || !task || isComplete(player, task.id)) return false;
  const before = points(player);
  const all = words(player);
  all[task.id >>> 5] = (all[task.id >>> 5] | (1 << (task.id & 31))) | 0;
  player.setAttribute(COMPLETED_ATTRIBUTE, all);
  const after = before + task.points;

  const sender = player.getPacketSender();
  sender.sendConfig(Data.TASK_VARPS[task.id >>> 5], all[task.id >>> 5]);
  const tier = Data.tiers()[task.tier - 1];
  sender.sendVarbit(Data.TIER_VARBITS.COMPLETED[tier.index], tierCount(player, tier));
  sender.sendVarbit(Data.POINTS_VARBIT, after);
  if (task.monster?.tasksVarbit != null) sender.sendVarbit(task.monster.tasksVarbit, monsterCount(player, task.monster));
  const cap = teamCap(player);
  const unlocked = Data.tiers().filter((each) => {
    const threshold = thresholdFor(player, each, cap);
    return before < threshold && after >= threshold && !claimedTiers(player).has(each.tier);
  });
  for (const each of unlocked) sender.sendVarbit(Data.TIER_VARBITS.STATUS[each.index], 1);
  if (!silent) {
    // After the kill's own lines, when an NPC's death finished it (Lines.CombatAchievements.js).
    Lines.say(player, () => {
      announce(player, task);
      popup(player, task);
      announceLater(player, unlocked);
      tellCompleted(player, task, silent);
    });
    return true;
  }
  if (unlockMessages) {
    // A task handed out with an area (Demonic Pacts): no task line or popup, but a tier it reaches is still announced,
    // a tick after the area's own message.
    announceLater(player, unlocked);
  }
  tellCompleted(player, task, silent);
  return true;
}

function reset(player) {
  player.setAttribute(COMPLETED_ATTRIBUTE, Data.TASK_VARPS.map(() => 0));
  player.setAttribute(CLAIMED_ATTRIBUTE, []);
  sendAll(player, { onlySet: false });
}

module.exports = function attachProgress(api) {
  pluginApi = api;
  api.persistAttribute(COMPLETED_ATTRIBUTE, Data.TASK_VARPS.map(() => 0));
  api.persistAttribute(CLAIMED_ATTRIBUTE, []);
};

Object.assign(module.exports, {
  COMPLETED_ATTRIBUTE, CLAIMED_ATTRIBUTE,
  isComplete, completedTasks, points, claimedTiers, teamCap, excused, thresholdFor, tierStatus, claimableTiers, setClaimed,
  tierCount, monsterCount, sendAll, sendCounts, complete, announceFailure, reset,
  /** How many players have a tier line waiting for the next tick (a test's check that nothing is left holding one). */
  pendingAnnouncements: () => pendingUnlocks.size,
});
