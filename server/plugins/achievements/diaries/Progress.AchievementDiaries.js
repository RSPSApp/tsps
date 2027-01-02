/**
 * Diary progress: which tasks a player has done and which rewards they have claimed, kept in
 * persisted attributes and shown through the varbits the cache's diary tab reads (scripts 56 and
 * 2200: started, and per tier count, complete and reward).
 *
 * As captured completing Ardougne easy tasks: the task's message and its tier's count land on the
 * same tick; when that was the tier's last task, its complete varbit and the congratulations box
 * follow 3 ticks later. (OSRS also sets a bit per task in a varp, but no cache script reads those,
 * so they are not sent.)
 */
const { TIERS, DIARIES, tierOfTask } = require("./Data.AchievementDiaries");

const TIER_COMPLETE_DELAY = 3;
const LEVEL_UP_HOLD_EVENT = "skill-level-up:hold";
/**
 * Karamja's easy to hard tiers, the first diary, finish their own way (rsprox 237/1102 ticks 16679-16680 and 227/73 ticks
 * 2907-2908): the last task prints nothing on its own tick; the next one brings the tier's line in place of "Well done!",
 * the complete varbit and the congratulations box together. The elite tier, added later, finishes as every other diary's.
 */
const LEGACY_DIARY = "karamja";
const LEGACY_TIER_COMPLETE_DELAY = 1;
/**
 * Karamja's easy to hard tasks also have a sound with their line, by tier, and a tier's last task has it with the tier's
 * line, delayed further. No other diary has one, nor Karamja's elite tasks (docs/achievement-diaries.md).
 */
const LEGACY_SOUNDS = {
  easy: { id: 3602, task: 106, tier: 212 },
  medium: { id: 3601, task: 300, tier: 530 },
  hard: { id: 3603, task: 255, tier: 470 },
};
const tierCompleteText = (diary, tier) =>
  `You have completed all of the ${tier} tasks in the ${diary.name} area. Speak to ${diary.tiers[tier].tierNpcAt ?? diary.tierNpcAt ?? diary.npcAt} to claim your reward.`;
/**
 * wilderness_diary_any_complete: a bit per completed tier, easy first (live logins send 1, 3, 7
 * and 15). The settings scripts read it to unlock the Deep Wilderness lever row.
 */
const ANY_COMPLETE_VARBITS = { wilderness: 4470 };
const tierGenerations = new WeakMap();

/** Done task keys by diary key: { ardougne: ["<task key>", ...] }. */
const TASKS_ATTRIBUTE = "achievement-diaries:tasks";
/** Claimed tiers by diary key: { ardougne: ["easy"] }. */
const REWARDS_ATTRIBUTE = "achievement-diaries:rewards";
/** Save migration: each diary used to keep its own "diary.<key>.tasks" and "diary.<key>.rewards". */
const LEGACY_ATTRIBUTES = DIARIES.flatMap((diary) => [
  [`diary.${diary.key}.tasks`, TASKS_ATTRIBUTE, diary],
  [`diary.${diary.key}.rewards`, REWARDS_ATTRIBUTE, diary],
]);

let api;
let core;

function doneTasks(player, diary) {
  return new Set(player.getAttribute(TASKS_ATTRIBUTE)?.[diary.key] ?? []);
}

function claimedTiers(player, diary) {
  return new Set(player.getAttribute(REWARDS_ATTRIBUTE)?.[diary.key] ?? []);
}

/** Replaces one diary's entry in a progress attribute; an empty one is left out. */
function store(player, attribute, diary, values) {
  const all = { ...player.getAttribute(attribute) };
  if (values.length > 0) all[diary.key] = values;
  else delete all[diary.key];
  player.setAttribute(attribute, all);
}

function tierCount(player, diary, tier) {
  const done = doneTasks(player, diary);
  return diary.tiers[tier].tasks.filter((task) => done.has(task.key)).length;
}

function isTierComplete(player, diary, tier) {
  return tierCount(player, diary, tier) === diary.tiers[tier].tasks.length;
}

function isStarted(player, diary) {
  return doneTasks(player, diary).size > 0;
}

function tierKey(diary, tier) {
  return `${diary.key}:${tier}`;
}

function tierGeneration(player, diary, tier) {
  return tierGenerations.get(player)?.get(tierKey(diary, tier)) ?? 0;
}

function advanceTierGeneration(player, diary, tier) {
  let generations = tierGenerations.get(player);
  if (!generations) tierGenerations.set(player, generations = new Map());
  const key = tierKey(diary, tier);
  const next = (generations.get(key) ?? 0) + 1;
  generations.set(key, next);
  return next;
}

function sendTier(player, diary, tier, { onlySet = false } = {}) {
  const sender = player.getPacketSender();
  const data = diary.tiers[tier];
  const values = [
    [data.countVarbit, tierCount(player, diary, tier)],
    [data.completeVarbit, isTierComplete(player, diary, tier) ? (data.completeValue ?? 1) : 0],
    [data.rewardVarbit, claimedTiers(player, diary).has(tier) ? 1 : 0],
  ];
  for (const [varbit, value] of values) if (!onlySet || value !== 0) sender.sendVarbit(varbit, value);
}

function sendDiary(player, diary, options) {
  const started = isStarted(player, diary) ? 1 : 0;
  if (!options?.onlySet || started) player.getPacketSender().sendVarbit(diary.startedVarbit, started);
  for (const tier of TIERS) sendTier(player, diary, tier, options);
  sendAnyComplete(player, diary, options);
}

function sendAnyComplete(player, diary, { onlySet = false } = {}) {
  const varbit = ANY_COMPLETE_VARBITS[diary.key];
  if (varbit === undefined) return;
  const mask = TIERS.reduce((bits, tier, index) => (isTierComplete(player, diary, tier) ? bits | (1 << index) : bits), 0);
  if (!onlySet || mask !== 0) player.getPacketSender().sendVarbit(varbit, mask);
}

function migrateLegacy(player) {
  for (const [legacy, attribute, diary] of LEGACY_ATTRIBUTES) {
    const values = player.getAttribute(legacy);
    if (!Array.isArray(values)) continue;

    const validValues = attribute === TASKS_ATTRIBUTE
      ? new Set(TIERS.flatMap((tier) => diary.tiers[tier].tasks.map((task) => task.key)))
      : new Set(TIERS);
    const existing = player.getAttribute(attribute)?.[diary.key];
    const current = Array.isArray(existing) ? existing : [];
    const merged = [...current];
    const mergedValues = new Set(current);
    for (const value of values) {
      if (!validValues.has(value) || mergedValues.has(value)) continue;
      merged.push(value);
      mergedValues.add(value);
    }
    store(player, attribute, diary, merged);
    player.setAttribute(legacy, null);
  }
}

/** On login, as captured: only what is set. */
function restore({ player }) {
  migrateLegacy(player);
  for (const diary of DIARIES) sendDiary(player, diary, { onlySet: true });
}

function playLegacySound(player, tier, moment) {
  const sound = LEGACY_SOUNDS[tier];
  if (sound) player.getPacketSender().sendSoundEffect(sound.id, 1, sound[moment], 1);
}

/**
 * What keeps a level-up back (`skill-level-up:hold` { player, hold }, interface/SkillLevelUp.plugin.js: a scene or step
 * that has the player, a quest's completion scroll) keeps a tier's notice back too. Ours: no public recording finishes a
 * tier in one.
 */
function heldBack(player) {
  const request = { player, hold: false };
  api.emitCustomEvent(LEVEL_UP_HOLD_EVENT, request);
  return request.hold === true;
}

/** A notice kept back comes once the player is let go and the chatbox is free of what else waited (the level-ups). */
function awaitRelease(player, announce) {
  api.getTaskManager().submit(new (class extends core.Task {
    constructor() { super(1); }
    execute() {
      if (player.isRegistered() && (heldBack(player) || chatboxTaken(player))) return;
      this.stop();
      announce();
    }
  })());
}

function chatboxTaken(player) {
  return player.getPacketSender().getChatboxGroupId() >= 0 || !!player.getDialogueManager().isActive()
    || !!core.MultiChatboxPrompt?.getPending(player);
}

function announceTierComplete(player, diary, tier, generation, legacyFinish = false) {
  if (!player.isRegistered() || tierGeneration(player, diary, tier) !== generation || !isTierComplete(player, diary, tier)) return;
  const data = diary.tiers[tier];
  if (legacyFinish) {
    player.sendMessage(tierCompleteText(diary, tier));
    playLegacySound(player, tier, "tier");
  }
  player.getPacketSender().sendVarbit(data.completeVarbit, data.completeValue ?? 1);
  sendAnyComplete(player, diary);
  api.emitCustomEvent("diary:tier-complete", { player, diary: diary.name, tier });
  if (claimedTiers(player, diary).has(tier) || player.getDialogueManager().isActive?.()
    || core.MultiChatboxPrompt?.getPending?.(player)) return;
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
    new core.StatementDialogue(0, `Congratulations! ${tierCompleteText(diary, tier)}`),
    new core.EndDialogue(1),
  ));
}

/**
 * Emits progress only for a valid, unfinished task after its owner changes task state. When `stage`
 * is given it is the 1-based stage just reached, and OSRS prints its stage chat line on that tick
 * (rsprox 102, 1710, 1788: e.g. `<col=0040ff>Achievement Diary Stage Task - Current stage: 1.</col>`).
 */
function notifyTaskProgress(player, diary, taskKey, stage) {
  if (!api || typeof player?.getAttribute !== "function" || player.isRegistered?.() !== true
    || !tierOfTask(diary, taskKey) || doneTasks(player, diary).has(taskKey)) return false;
  if (Number.isInteger(stage) && stage > 0) {
    player.sendMessage(`<col=0040ff>Achievement Diary Stage Task - Current stage: ${stage}.</col>`);
  }
  api.emitCustomEvent("diary:task-progressed", { player, diary: diary.key, task: taskKey });
  return true;
}

/**
 * A counted task that moved but is not done: `notifyTaskProgress` without a stage, plus the older
 * task-updated line OSRS prints on each step (rsprox 73, 1102, 1710: every Karamja banana pick and
 * seaweed pickup before the fifth).
 */
function notifyTaskUpdated(player, diary, taskKey) {
  if (!notifyTaskProgress(player, diary, taskKey)) return false;
  player.sendMessage(`Well done! A ${diary.name} task has been updated.`);
  return true;
}

/**
 * Returns false for unknown or completed tasks; emits `diary:task-completed` after normal updates. `silent` (a
 * reward that completes many tasks at once) skips the chat line and the tier pop-up, and leaves saving to the caller;
 * `announce: false` (`diary:task` { announce }) skips only the chat line.
 */
function completeTask(player, diary, taskKey, { silent = false, announce = true } = {}) {
  const tier = tierOfTask(diary, taskKey);
  if (!tier) return false;
  const done = doneTasks(player, diary);
  if (done.has(taskKey)) return false;
  const wasStarted = done.size > 0;
  done.add(taskKey);
  store(player, TASKS_ATTRIBUTE, diary, [...done]);
  const sender = player.getPacketSender();
  const legacyFinish = !silent && diary.key === LEGACY_DIARY && tier !== "elite" && isTierComplete(player, diary, tier);
  if (!silent && announce && !legacyFinish) {
    player.sendMessage(`<col=dc143c>Well done! You have completed ${tier === "easy" || tier === "elite" ? "an" : "a"} ${tier} task in the ${diary.name} area. Your Achievement Diary has been updated.</col>`);
    if (diary.key === LEGACY_DIARY) playLegacySound(player, tier, "task");
  }
  sender.sendVarbit(diary.tiers[tier].countVarbit, tierCount(player, diary, tier));
  if (!wasStarted) sender.sendVarbit(diary.startedVarbit, 1);
  if (!silent && isTierComplete(player, diary, tier)) {
    api.emitCustomEvent("persistence:save", { player, reason: "diary-tier-completion" });
    const generation = advanceTierGeneration(player, diary, tier);
    const announce = () => announceTierComplete(player, diary, tier, generation, legacyFinish);
    api.getTaskManager().submit(new (class extends core.Task {
      constructor() { super(legacyFinish ? LEGACY_TIER_COMPLETE_DELAY : TIER_COMPLETE_DELAY); }
      execute() {
        this.stop();
        if (heldBack(player)) awaitRelease(player, announce);
        else announce();
      }
    })());
  }
  api.emitCustomEvent("diary:task-completed", { player, diary: diary.key, task: taskKey, tier });
  return true;
}

/** Every task of `diaries`, silently, then one save: a reward that completes them all (no chat line or pop-up each). */
function completeAll(player, diaries) {
  for (const diary of diaries) {
    for (const tier of Object.values(diary.tiers)) {
      for (const task of tier.tasks) completeTask(player, diary, task.key, { silent: true });
    }
  }
  api.emitCustomEvent("persistence:save", { player, reason: "diary-complete-all" });
}

function claimTier(player, diary, tier) {
  const claimed = claimedTiers(player, diary);
  claimed.add(tier);
  store(player, REWARDS_ATTRIBUTE, diary, [...claimed]);
  api.emitCustomEvent("persistence:save", { player, reason: "diary-tier-reward" });
  player.getPacketSender().sendVarbit(diary.tiers[tier].rewardVarbit, 1);
}

/** Clears tiers' tasks and rewards (the admin command's reset). */
function resetTiers(player, diary, tiers) {
  for (const tier of tiers) advanceTierGeneration(player, diary, tier);
  const keys = new Set(tiers.flatMap((tier) => diary.tiers[tier].tasks.map((task) => task.key)));
  store(player, TASKS_ATTRIBUTE, diary, [...doneTasks(player, diary)].filter((key) => !keys.has(key)));
  store(player, REWARDS_ATTRIBUTE, diary, [...claimedTiers(player, diary)].filter((tier) => !tiers.includes(tier)));
  sendDiary(player, diary);
}

module.exports = function attachProgress(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.persistAttribute(TASKS_ATTRIBUTE, {});
  api.persistAttribute(REWARDS_ATTRIBUTE, {});
  for (const [legacy] of LEGACY_ATTRIBUTES) api.persistAttribute(legacy, null);
  api.onPlayerLogin(restore);
};

Object.assign(module.exports, {
  TASKS_ATTRIBUTE, REWARDS_ATTRIBUTE, doneTasks, claimedTiers, tierCount, isTierComplete, isStarted,
  notifyTaskProgress, notifyTaskUpdated, completeTask, completeAll, claimTier, resetTiers, restore, sendDiary, tierGeneration, tierCompleteText,
});
