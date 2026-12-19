/**
 * What the clan's channel hears about its members, in live's words (rsprox's
 * MessageClanChannelSystem lines) for those at the rank each Notifications permission asks for.
 */

const Core = require("./Core.Clans");

// Settings by the Permissions screen's rows (data/permissions.json).
const JOIN_LEAVE_SETTING = 27;
const QUEST_SETTING = 28;
const LOOT_SETTING = 29;
const LEVEL_SETTING = 30;
const COMBAT_TASK_SETTING = 100;
const COLLECTION_LOG_SETTING = 58;
const PERSONAL_BEST_SETTING = 59;
const PK_SETTING = 60;
const DIARY_SETTING = 62;
const HARDCORE_DEATH_SETTING = 63;
const POST_99_XP_SETTING = 64;
const LOOT_KEY_SETTING = 97;
const POST_99_INTERVAL = 69; // in millions
const LOOT_KEY_MINIMUM_VALUE = 98;
const XP_AT_99 = 13034431;
const MILLION = 1000000;
const TOTAL_LEVEL_STEP = 25; // rsprox has 1875; SkillLevelUp.plugin.js's step
// How far apart level-ups are told: every 10 from this level, every 5 from this, every 1 from this.
const LEVEL_TENS_FROM = 66;
const LEVEL_FIVES_FROM = 67;
const LEVEL_ONES_FROM = 68;
const LOOT_MINIMUM_VALUE = 31;
const PK_MINIMUM_VALUE = 65;
const TASK_THRESHOLD = 101;

const TIERS = ["easy", "medium", "hard", "elite", "master", "grandmaster"];

let core = null;
let emit = () => {};

function init(apiCore, emitCustomEvent) {
  core = apiCore;
  if (typeof emitCustomEvent === "function") emit = emitCustomEvent;
}

function clanFor(player) {
  return Core.clanOf(player);
}

function tell(clan, setting, text) {
  const needed = Core.permissionRank(clan, setting);
  const channel = Core.channelFor(clan);
  if (!channel) return;
  for (const user of channel.users) {
    if (!user.guest && user.rank >= needed) Core.sendNotice(user.player, text);
  }
}

function levelIsTold(clan, level) {
  const value = (setting) => Core.settingValue(clan, setting);
  if (value(LEVEL_ONES_FROM) > 0 && level >= value(LEVEL_ONES_FROM)) return true;
  if (value(LEVEL_FIVES_FROM) > 0 && level >= value(LEVEL_FIVES_FROM) && level % 5 === 0) return true;
  return value(LEVEL_TENS_FROM) > 0 && level >= value(LEVEL_TENS_FROM) && level % 10 === 0;
}

function levelUp({ player, skill, oldLevel, newLevel }) {
  const clan = clanFor(player);
  if (!clan) return;
  const name = player.getDisplayName();
  if (levelIsTold(clan, newLevel)) tell(clan, LEVEL_SETTING, `${name} has reached ${skill.getName()} level ${newLevel}.`);
  const skills = player.getSkillManager();
  const total = skills.getTotalLevel();
  const reached = Math.floor(total / TOTAL_LEVEL_STEP) * TOTAL_LEVEL_STEP;
  if (reached > total - (newLevel - oldLevel)) tell(clan, LEVEL_SETTING, `${name} has reached a total level of ${reached}.`);
  const combat = skills.getCombatLevel();
  if (lastCombat.has(player) && combat > lastCombat.get(player)) tell(clan, LEVEL_SETTING, `${name} has reached combat level ${combat}.`);
  lastCombat.set(player, combat);
}

const lastCombat = new WeakMap();

function noteCombat(player) {
  lastCombat.set(player, player.getSkillManager().getCombatLevel());
}

function experience({ player, skill, experience: gained }) {
  const clan = clanFor(player);
  if (!clan) return;
  const after = player.getSkillManager().getExperience(skill);
  if (after <= XP_AT_99) return;
  const step = Math.max(1, Core.settingValue(clan, POST_99_INTERVAL)) * MILLION;
  const reached = Math.floor(after / step) * step;
  if (reached > after - gained && reached > XP_AT_99) {
    tell(clan, POST_99_XP_SETTING, `${player.getDisplayName()} has reached ${reached.toLocaleString("en-GB")} XP in ${skill.getName()}.`);
  }
}

function formatTicks(ticks) {
  const seconds = Math.round(ticks * 0.6);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function personalBest({ player, boss, ticks }) {
  const clan = clanFor(player);
  if (clan) tell(clan, PERSONAL_BEST_SETTING, `${player.getDisplayName()} has achieved a new ${boss} personal best: ${formatTicks(ticks)}`);
}

function diaryTier({ player, diary, tier }) {
  const clan = clanFor(player);
  if (clan) tell(clan, DIARY_SETTING, `${player.getDisplayName()} has completed the ${tier} ${diary} diary.`);
}

function hardcoreDeath({ player }) {
  const clan = clanFor(player);
  if (clan) tell(clan, HARDCORE_DEATH_SETTING, `${player.getDisplayName()} has died as a Hardcore Ironman.`);
}

function lootKey({ player, value }) {
  const clan = clanFor(player);
  if (clan && value >= Core.settingValue(clan, LOOT_KEY_MINIMUM_VALUE)) {
    tell(clan, LOOT_KEY_SETTING, `${player.getDisplayName()} has opened a loot key worth ${value.toLocaleString("en-GB")} coins.`);
  }
}

function questCompleted({ player, quest }) {
  const clan = clanFor(player);
  if (clan) tell(clan, QUEST_SETTING, `${player.getDisplayName()} has completed a quest: ${quest?.name ?? quest?.title ?? "a quest"}`);
}

function combatTask({ player, task, silent }) {
  // Tasks caught up at login were done long ago.
  if (silent) return;
  const clan = clanFor(player);
  if (!clan) return;
  const tier = TIERS[(task.tier ?? 1) - 1] ?? "";
  if ((task.tier ?? 1) < Core.settingValue(clan, TASK_THRESHOLD)) return;
  tell(clan, COMBAT_TASK_SETTING, `CA_ID:${task.id}|${player.getDisplayName()} has completed ${tier === "elite" ? "an" : tier === "easy" ? "an" : "a"} ${tier} combat task: ${task.name}.`);
}

function collectionLog({ player, itemId }) {
  const clan = clanFor(player);
  if (!clan) return;
  const name = core.ItemDefinition?.forId?.(Number(itemId))?.getName?.() ?? "an item";
  tell(clan, COLLECTION_LOG_SETTING, `${player.getDisplayName()} received a new collection log item: ${name}`);
}

function dropId(item) {
  return Number(item?.itemId ?? item?.id);
}

function lootValue(item) {
  return core.ItemDefinition?.forId?.(dropId(item))?.getValue?.() * (item.amount ?? 1) || 0;
}

function dropLine(player, item, source, value) {
  const name = core.ItemDefinition?.forId?.(dropId(item))?.getName?.() ?? "an item";
  const amount = (item.amount ?? 1) > 1 ? `${item.amount.toLocaleString("en-GB")} x ` : "";
  const from = source ? ` from ${source}` : "";
  return `${player.getDisplayName()} received a drop: ${amount}${name} (${value.toLocaleString("en-GB")} coins)${from}.`;
}

/**
 * "pets:obtained": a new pet is loot (the Wiki's Loot broadcasts row: "a valuable drop or pet"), told whatever
 * the value row says, at the kill count of the NPC that dropped it or the skilling pet's XP, as recorded:
 * "B endi has a funny feeling like he's being followed: Butch at 293 kills." and "ITS KARIL has a funny feeling
 * like he's being followed: Heron at 10,541,068 XP." (rsprox MessageClanChannelSystem; live also counts
 * "completions" and "crates" for minigame pets, which have no count here, so no suffix). A pet the player
 * already owns is never obtained, so never told.
 */
function petObtained({ player, itemId, npc, experience }) {
  const clan = clanFor(player);
  if (!clan) return;
  const name = core.ItemDefinition?.forId?.(Number(itemId))?.getName?.() ?? "a pet";
  const male = player.getAppearance?.()?.isMale?.();
  const pronoun = male === true ? "he's" : male === false ? "she's" : "they're";
  const category = npc?.getDefinition?.()?.getName?.();
  // A dropped pet is told from inside the "npc-drops:roll" handlers, and CollectionLog.plugin.js counts the kill in a
  // microtask queued from one of them; the count that includes this kill is read from a microtask queued after every
  // handler's, the inner of two, whatever order the handlers ran in.
  queueMicrotask(() => queueMicrotask(() => {
    let at = "";
    if (category) {
      const query = { player, category, count: 0 };
      emit("collection-log:kill-count", query);
      if (query.count > 0) at = ` at ${query.count.toLocaleString("en-GB")} kills`;
    } else if (Number.isFinite(experience) && experience > 0) {
      at = ` at ${Math.floor(experience).toLocaleString("en-GB")} XP`;
    }
    tell(clan, LOOT_SETTING, `${player.getDisplayName()} has a funny feeling like ${pronoun} being followed: ${name}${at}.`);
  }));
}

/** What "npc-drops:roll" reports, read as CollectionLog.plugin.js does: once its handlers have edited it. */
function drops(request) {
  const { player } = request ?? {};
  if (!player) return;
  queueMicrotask(() => {
    const clan = clanFor(player);
    if (!clan) return;
    const minimum = Core.settingValue(clan, LOOT_MINIMUM_VALUE);
    for (const item of request.drops ?? []) {
      const value = lootValue(item);
      if (value >= minimum) tell(clan, LOOT_SETTING, dropLine(player, item, request.npc?.getDefinition?.()?.getName?.(), value));
    }
  });
}

/** Heard only when a death loses items: duels, Castle Wars and LMS answer that they don't, so never get here. */
function deathDrops({ player, killer, items }) {
  if (!killer?.getUsername || killer === player) return;
  const clan = clanFor(killer);
  if (!clan) return;
  const value = items.reduce((sum, item) => sum + (core.ItemDefinition?.forId?.(item.getId())?.getValue?.() ?? 0) * item.getAmount(), 0);
  if (value < Core.settingValue(clan, PK_MINIMUM_VALUE)) return;
  tell(clan, PK_SETTING, `${killer.getDisplayName()} has defeated ${player.getDisplayName()} and received (${value.toLocaleString("en-GB")} coins) worth of loot!`);
}

function joined(clan, name) {
  tell(clan, JOIN_LEAVE_SETTING, `${name} has joined the clan.`);
}

function left(clan, name) {
  tell(clan, JOIN_LEAVE_SETTING, `${name} has left the clan.`);
}

module.exports = {
  collectionLog,
  combatTask,
  deathDrops,
  diaryTier,
  drops,
  experience,
  hardcoreDeath,
  init,
  joined,
  left,
  levelUp,
  lootKey,
  noteCombat,
  personalBest,
  petObtained,
  questCompleted,
};
