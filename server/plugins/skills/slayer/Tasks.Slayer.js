"use strict";

/**
 * Slayer tasks: assigning, counting kills, completing, cancelling.
 *
 * - A master assigns from its slayer_master_task rows (Data.Slayer.js): rows whose task the
 *   player has the Slayer, combat (unless combat checks are off, varbit
 *   combat_level_reqs_disabled; Krystilia never checks) and stat levels for, whose required
 *   unlock is bought, that no bought unlock removes, and that the player hasn't blocked. One is
 *   picked by weight, its amount from min..max, or the extension range with its unlock.
 * - A Slayer cape (or max cape): worn, it bypasses the combat level a master or task needs;
 *   worn or carried, a new task has a 10% chance to be the previous one again (Wiki: Slayer
 *   cape), if the player could still get it.
 * - The "Boss" task picks one of the boss tasks the player qualifies for. Konar picks one of the
 *   task's areas (varp slayer_area).
 * - Content may take a task, a boss task or one of Konar's areas out of the assignment
 *   ("slayer:task-available", a league's locked areas: Wiki, "assign their standard task list,
 *   taking into account unlocked areas").
 * - A kill counts when the NPC counts for the task (Data.npcCountsFor); Konar's must be in her
 *   area, Krystilia's in the Wilderness. Slayer XP is the monster's own (Experience.Slayer.js). Content may also count
 *   a monster the task does not name as on task ("slayer:on-task-match", the Fight Caves' and the
 *   Inferno's monsters under a TzTok-Jad or TzKal-Zuk task): its bonuses and its Slayer XP, but no kill.
 * - Hot Stuff: a TzHaar task taken alone may be swapped for TzTok-Jad, or TzKal-Zuk once the player
 *   has killed him, from the same master (tzhaarOffer, takeTzhaarOffer; Masters.Slayer.js asks): 1
 *   kill, up to 2 with the Master Combat Achievement rewards and 3 with the Grandmaster ones.
 * - Content may offer a choice of tasks with a kill count the player picks (Offer.Slayer.js,
 *   "slayer:task-offer": a league relic); the pick comes here (assignPicked).
 * - Mortimer offers a choice of tasks instead (Choice.Slayer.js); the chosen one comes here
 *   (assignChosen) with its modifier (varbits slayer_modifier_id, _value, _negative): Slayer
 *   points on completion, a longer or shorter task, more clue scrolls, more superior uniques
 *   (Superiors.Slayer.js) or more Slayer XP.
 * - Completing: Krystilia's tasks add to the Wilderness streak, Mortimer's to his own
 *   (slayer_mortimer_tasks_completed) and give only their points modifier; the others add to
 *   the standard streak. No points for the first four (Wiki), then the master's points times
 *   the 10th/50th/100th/250th/1,000th multiplier. Messages are captured lines. A Boss task adds
 *   5,000 Slayer XP (Wiki).
 */
const Data = require("./Data.Slayer");
const State = require("./State.Slayer");
const SlaughterBracelet = require("./SlaughterBracelet.Slayer");
const ExpeditiousBracelet = require("./ExpeditiousBracelet.Slayer");
const MorytaniaDiary = require("./MorytaniaDiary.Slayer");
const { killXp } = require("./Experience.Slayer");
const { actionExperience } = require("../SkillActions");
const { JEWELLERY } = require("../../items/Teleports.Jewellery");

const COMPLETE = "<col=ef1020>You have completed your task! You killed</col> {amount} {name}<col=ef1020>. You gained</col> {xp} xp<col=ef1020>.";
const FREE_TASK = "<col=ef1020>You've completed </col>{streak} {tasks}<col=ef1020> and will need </col>{more} more<col=ef1020> before you start receiving Slayer points; return to a Slayer master.</col>";
const POINTS = "<col=ef1020>You've completed </col>{streak} tasks <col=ef1020>and received </col>{points} points<col=ef1020>, giving you a total of </col>{total}<col=ef1020>; return to a Slayer master.</col>";
const MORTIMER_POINTS = "<col=ef1020>You've completed </col>{streak} Mortimer tasks<col=ef1020> and received </col>{points} points<col=ef1020>, giving you a total of </col>{total}<col=ef1020>; return to a Slayer master.</col>";
/** Ours: no capture shows a Mortimer task without a points modifier. */
const MORTIMER_NO_POINTS = "<col=ef1020>You've completed </col>{streak} Mortimer tasks<col=ef1020>; return to a Slayer master.</col>";
const NO_POINTS_MASTER = "<col=ef1020>You've completed </col>{streak} tasks<col=ef1020>. You'll be eligible to earn reward points if you complete tasks from a more advanced Slayer Master.";

const COUNT_REMINDER = "You still need to kill {remaining} monsters to complete your current Slayer assignment.";
const COUNT_REMINDER_STEP = 10;

/** Slayer XP for finishing a Boss task, however short (Wiki, Boss Slayer). */
const BOSS_TASK_XP = 5000;

/** Masters whose tasks give no points and say so (Turael/Aya, Spria). */
const NO_POINTS = 0;
const KRYSTILIA = 7;
/** The Slayer XP gained on the current task, for the completion message. */
const TASK_XP_ATTRIBUTE = "slayer:task-xp";
/** The last task assigned (its slayer_task row), which a Slayer cape may offer again. */
const PREVIOUS_TASK_ATTRIBUTE = "slayer:previous-task";
const CAPE_REPEAT_CHANCE = 0.1;
const { MORTIMER, MODIFIER } = Data;
/** The modifier of the task each NPC was killed on, for drop rolls that come after the last kill. */
const killModifiers = new WeakMap();

let api = null;
let core = null;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));
}

/** The player's current task, or null. */
function current(player) {
  const count = State.varp(player, "slayer_count");
  if (count <= 0) return null;
  const taskId = State.varp(player, "slayer_target");
  const data = Data.get();
  const bossId = State.varbit(player, "slayer_target_bossid");
  const task = taskId === Data.BOSS_TASK_ID ? data.bosses.get(bossId) ?? data.taskById.get(taskId) : data.taskById.get(taskId);
  return {
    taskId,
    task,
    bossId: taskId === Data.BOSS_TASK_ID ? bossId : 0,
    count,
    original: State.varp(player, "slayer_count_original"),
    masterId: State.varbit(player, "slayer_master"),
    area: areaById(State.varp(player, "slayer_area")),
    modifier: modifier(player),
  };
}

/** The current task's Mortimer modifier ({ id, value, negative }), or null. */
function modifier(player) {
  const id = State.varbit(player, "slayer_modifier_id");
  if (!id) return null;
  return { id, value: State.varbit(player, "slayer_modifier_value"), negative: State.varbit(player, "slayer_modifier_negative") === 1 };
}

/** 1 + the modifier's percentage when the task has this modifier (clue, superior, XP), else 1. */
function modifierBoost(task, id) {
  return task?.modifier?.id === id ? 1 + task.modifier.value / 100 : 1;
}

/**
 * The boost a modifier gives a kill of this NPC (clue scrolls, superior uniques): the task it was
 * killed on, or the player's task if it counts for it.
 */
function killBoost(player, npc, id) {
  const killed = killModifiers.get(npc);
  if (killed) return killed.player === player ? modifierBoost(killed, id) : 1;
  const task = current(player);
  return countsFor(task, npc, player) ? modifierBoost(task, id) : 1;
}

function areaById(id) {
  if (!id) return null;
  for (const area of Data.get().areas.values()) if (area.id === id) return area;
  return null;
}

/** The task's name as masters say it in "still hunting": lowercase. */
function taskName(task) {
  return task?.name || task?.displayName?.toLowerCase() || "";
}

// --- Requirements

function hasUnlock(player, unlockRow) {
  const unlock = Data.get().unlocks.get(unlockRow);
  return unlock ? hasUnlockBit(player, unlock.bit) : false;
}

/**
 * Bought unlocks the Rewards screen can switch off again (script 414), by unlock bit, with the varbit that holds
 * "off": Bigger and Badder's superiors, Stop the Wyvern's fossil wyvern block, and the longer revenant tasks.
 */
const TOGGLES = new Map([
  [35, "slayer_toggleoff_superiormobs"],
  [43, "slayer_toggleoff_fossilwyvernblock"],
  [53, "slayer_toggleoff_longerrevenants"],
]);

/** Bought and not switched off: the unlock's effect applies to assignment. */
function unlockActive(player, unlockRow) {
  const unlock = Data.get().unlocks.get(unlockRow);
  if (!unlock || !hasUnlockBit(player, unlock.bit)) return false;
  const toggle = TOGGLES.get(unlock.bit);
  return !toggle || State.varbit(player, toggle) !== 1;
}

/** Unlock bits 0-31, 32-63, 64-95 are slayer_rewards_unlocks, ...1, ...2. */
function hasUnlockBit(player, bit) {
  const varp = ["slayer_rewards_unlocks", "slayer_rewards_unlocks1", "slayer_rewards_unlocks2"][bit >> 5];
  return varp ? ((State.varp(player, varp) >>> (bit & 31)) & 1) === 1 : false;
}

function blockedTaskIds(player, master) {
  const ids = new Set();
  for (const suffix of ["1", "2", "3", "4", "5", "6", "diary"]) {
    const id = core.CacheDefinitions.getVarbitId(`slayer_blocked_${master.blocks}_${suffix}`);
    if (id == null) continue;
    const value = player.getPacketSender().getVarbit(id);
    if (value > 0) ids.add(value);
  }
  return ids;
}

/** Stat requirements use the client's stat ids, which index Skill.values(). */
function meetsStats(player, task) {
  const skills = player.getSkillManager();
  const level = ({ skill }) => skills.getMaxLevel(core.Skill.values()[skill]);
  if (!task.statsAll.every((req) => level(req) >= req.level)) return false;
  return task.statsAny.length === 0 || task.statsAny.some((req) => level(req) >= req.level);
}

function checksCombat(player, master) {
  return master.id !== KRYSTILIA && State.varbit(player, "combat_level_reqs_disabled") !== 1 && !hasSlayerCape(player, false);
}

/**
 * "slayer:task-combat" { player, task, min, max }: the combat levels a task is given between, which content may
 * change (a league's own). A task has no `max` unless content sets one, and turning combat checks off lifts only `min`.
 */
function meetsCombat(player, master, task) {
  const request = { player, task, min: task.minCombat, max: Infinity };
  api.emitCustomEvent("slayer:task-combat", request);
  const level = player.getSkillManager().getCombatLevel();
  return level <= request.max && (level >= request.min || !checksCombat(player, master));
}

/** "skillcape:has-perk": a worn Slayer cape (or max cape), or with `inventory` a carried one. */
function hasSlayerCape(player, inventory) {
  const request = { player, skill: "SLAYER", inventory, result: false };
  api.emitCustomEvent("skillcape:has-perk", request);
  return request.result === true;
}

/** Whether the player may get this row from this master. */
function eligible(player, master, entry, blocked) {
  const task = entry.task;
  if (entry.unlockRow != null && !hasUnlock(player, entry.unlockRow)) return false;
  if (task.blockedByUnlockRow != null && unlockActive(player, task.blockedByUnlockRow)) return false;
  if (blocked.has(task.id)) return false;
  if (task.id === Data.BOSS_TASK_ID) return bossChoices(player, master).length > 0;
  if (player.getSkillManager().getMaxLevel(core.Skill.SLAYER) < Data.taskLevel(task.id)) return false;
  if (!meetsCombat(player, master, task)) return false;
  return meetsStats(player, task) && meetsQuests(player, task.id) && available(player, master, task, null)
    && (!master.locations || openAreas(player, master, entry).length > 0);
}

/** Konar's areas for this row that content leaves open (all of them when the row has none to pick). */
function openAreas(player, master, entry) {
  const all = entry.areaRows.map((row) => Data.get().areas.get(row)).filter(Boolean);
  if (!all.length) return [null];
  return all.filter((area) => available(player, master, entry.task, null, area));
}

/**
 * "slayer:task-available" { player, master, task, bossId, area, wilderness, counts(npcId, name), available }:
 * whether content lets this master give the task (a boss task with `bossId`, or one of Konar's
 * `area`s for it). `counts` says whether an NPC counts for it; `wilderness` when only kills in the
 * Wilderness count (Krystilia). Available unless a handler answers false.
 */
function available(player, master, task, bossId, area = null) {
  const request = {
    player, master: master?.id ?? null, task, bossId, area, wilderness: master?.id === KRYSTILIA,
    counts: (npcId, name) => (bossId ? Data.isBossNpc(bossId, name) : Data.npcCountsFor(task.id, npcId, name)),
    available: true,
  };
  api.emitCustomEvent("slayer:task-available", request);
  return request.available !== false;
}

/**
 * The task's quests (Data.taskQuests): any one complete, or only started for the ones the Wiki
 * needs partly done. A quest no plugin answers for (not in tsps yet) doesn't block the task.
 */
function meetsQuests(player, taskId) {
  const needs = Data.taskQuests(taskId);
  if (!needs) return true;
  const event = needs.started ? "quest:is-started" : "quest:is-complete";
  const field = needs.started ? "started" : "complete";
  const answers = needs.any.map((key) => {
    const request = { player, key, [field]: null };
    api.emitCustomEvent(event, request);
    return request[field];
  });
  if (answers.some((answer) => answer === true)) return true;
  return answers.every((answer) => answer == null);
}

/** Whether the task needs Priest in Peril for Morytania, and the player hasn't done it (Spria cancels such a task). */
function needsMorytania(player, task) {
  return task != null && Data.taskQuests(task.taskId)?.any.includes("priest_in_peril") === true && !meetsQuests(player, task.taskId);
}

/**
 * The boss tasks the player has the levels for (their Slayer levels are stat requirements), and
 * only the master's own when it has a list (slayer-masters.json `bosses`: Krystilia's Wilderness bosses).
 */
function bossChoices(player, master = null) {
  const own = Array.isArray(master?.bosses) ? new Set(master.bosses) : null;
  return [...Data.get().bosses.entries()].filter(([bossId, task]) => (!own || own.has(bossId)) && meetsStats(player, task)
    && available(player, master, task, bossId));
}

/** Whether a player may get tasks from this master at all (the master's own levels). */
function meetsMaster(player, master) {
  const skills = player.getSkillManager();
  const combat = skills.getCombatLevel() >= master.combat || hasSlayerCape(player, false);
  const request = { player, master, allowed: combat && skills.getMaxLevel(core.Skill.SLAYER) >= master.slayer };
  api.emitCustomEvent("slayer:master-access", request);
  return request.allowed;
}

/** The combat level `master` asks of this player (a league may ask another). */
function combatNeeded(player, master) {
  const request = { player, master, allowed: false };
  api.emitCustomEvent("slayer:master-access", request);
  return request.combat ?? master.combat;
}

// --- Assigning

function weightedPick(entries, random) {
  const total = entries.reduce((sum, entry) => sum + Math.max(0, entry.weight), 0);
  let roll = Math.floor(random() * total);
  for (const entry of entries) {
    roll -= Math.max(0, entry.weight);
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

const between = (min, max, random) => min + Math.floor(random() * (max - min + 1));

// --- Slayer Partners (Partner.Slayer.js answers; Wiki: Slayer § Receiving a task)

/** At least this many tasks both partners can get, or no task is assigned (update post: "15 instead of 10"). */
const MIN_PARTNER_TASKS = 15;
/**
 * The partner's key (Partner.Slayer.js `identity`) on a task both partners were given together, so
 * shared kills can tell a partner task from one taken alone. A cancel, a block, a completion or
 * storing the task drops it (Wiki: "stored tasks will no longer count as partner tasks when unstored").
 */
const PARTNER_TASK_ATTRIBUTE = "slayer:partner-task";
/** How much of the current task the player killed themself (the count their own kills took off it). */
const OWN_KILLS_ATTRIBUTE = "slayer:task-own-kills";
/** Ours: the Wiki gives the rule (under 20% of the task: no points, no streak) and no line for it. */
const NOT_ENOUGH_SHARE = "<col=ef1020>You didn't kill enough of this task yourself to earn Slayer points or add to your task streak.</col>";
/** Ours: the Wiki says no task is assigned below 15 shared tasks, and gives no line for it. */
const TOO_FEW_SHARED = "I don't have enough tasks that both you and your Slayer partner can do. Try another Slayer master, or unlock more tasks.";

/**
 * "slayer:assignment-partner" { player, master, partner: null, refused: null }, asked before a master
 * assigns: Partner.Slayer.js sets `partner` to the partner who gets the same task, or `refused` to the
 * master's line when no task may be given (the partner still has one, or the warning before a task
 * taken without an absent partner ends the partnership). Neither set: the task is the player's alone.
 */
function partnerFor(player, master) {
  const request = { player, master, partner: null, refused: null };
  api.emitCustomEvent("slayer:assignment-partner", request);
  return { partner: request.partner ?? null, refused: request.refused ?? null };
}

/** "slayer:has-partner" { player, partnered: false }: whether the player has a Slayer partner at all. */
function partnered(player) {
  const request = { player, partnered: false };
  api.emitCustomEvent("slayer:has-partner", request);
  return request.partnered === true;
}

/**
 * Whether the partner (not the player asking) can do this row's task: their own Slayer, combat
 * (with their own combat-check setting) and stat levels and quests, and content's
 * `slayer:task-available` asked for them too (a league's unlocked areas; Wiki: "Both players must
 * have the requirements to complete the same task") — for Konar, at least one of the row's areas open
 * to both. Their block list and unlocks don't count — only the asking player's do (Wiki) — except Like
 * a Boss, which a boss task needs on both sides (Slayer changelog, 14 August 2024: "provided they have
 * also unlocked the option").
 */
function partnerEligible(partner, master, entry, player = null) {
  const task = entry.task;
  if (task.id === Data.BOSS_TASK_ID) {
    if (entry.unlockRow != null && !hasUnlock(partner, entry.unlockRow)) return false;
    return true;
  }
  if (partner.getSkillManager().getMaxLevel(core.Skill.SLAYER) < Data.taskLevel(task.id)) return false;
  if (!meetsCombat(partner, master, task)) return false;
  if (!meetsStats(partner, task) || !meetsQuests(partner, task.id) || !available(partner, master, task, null)) return false;
  return !master.locations || sharedAreas(player, partner, master, entry).length > 0;
}

/**
 * Konar's areas for this row open to the asking player and, with a partner, to the partner too
 * (each asked of `slayer:task-available`); [null] for a row with no areas to pick from.
 */
function sharedAreas(player, partner, master, entry) {
  const mine = player ? openAreas(player, master, entry) : entry.areaRows.map((row) => Data.get().areas.get(row)).filter(Boolean);
  if (!partner) return mine;
  return mine.filter((area) => area == null || available(partner, master, entry.task, null, area));
}

/** A boss both can fight: the partner's own Slayer and stat levels for it, and content lets them have it. */
function partnerBoss(partner, master) {
  return (task, bossId) => meetsStats(partner, task) && available(partner, master, task, bossId ?? null);
}

/**
 * The rows this master may give the player: theirs (Tasks.eligible), and with a partner only those
 * the partner can do too. A boss row with a partner needs a boss both can fight.
 */
function taskPool(player, master) {
  const pool = { player, master, entries: master.tasks, tasks: Data.get().taskById };
  api.emitCustomEvent("slayer:task-pool", pool);
  return pool.entries;
}

function assignable(player, master, partner = null) {
  const blocked = blockedTaskIds(player, master);
  return taskPool(player, master).filter((entry) => {
    if (!eligible(player, master, entry, blocked)) return false;
    if (!partner) return true;
    if (!partnerEligible(partner, master, entry, player)) return false;
    const both = partnerBoss(partner, master);
    return entry.task.id !== Data.BOSS_TASK_ID || bossChoices(player, master).some(([bossId, task]) => both(task, bossId));
  });
}

/**
 * Why a partnered assignment can't be given (the master's line), or null when it can: no row at all,
 * or fewer than 15 both can do. Reads no current task, so Turael's replacement can ask it before it
 * takes the held task away (review of PR #7111, finding 1).
 */
function partnerShortfall(player, master, partner) {
  const rows = assignable(player, master, partner).length;
  if (rows === 0) return `${master.names[0]} was unable to give you a Slayer task. Please try again later.`;
  if (partner && rows < MIN_PARTNER_TASKS) return TOO_FEW_SHARED;
  return null;
}

/**
 * Gives the player a task from this master. Returns { line } with the master's line, or
 * { refused: line } when the master has nothing for them. The caller checks the existing task.
 * With a Slayer partner the same task goes to both (assignLine), from the rows both can do. `gate` is
 * partnerFor's answer when the caller has already asked it (Turael's replacement asks before clearing).
 */
function assign(player, master, random = Math.random, gate = partnerFor(player, master)) {
  const { partner, refused } = gate;
  if (refused) return { refused };
  const short = partnerShortfall(player, master, partner);
  if (short) return { refused: short };
  // "slayer:task-weights" { player, master, choices }: content may weigh the tasks its own way.
  const weighing = { player, master: master.id, choices: assignable(player, master, partner) };
  api.emitCustomEvent("slayer:task-weights", weighing);
  const choices = weighing.choices;
  const previous = choices.find((entry) => entry.task.id === player.getAttribute(PREVIOUS_TASK_ATTRIBUTE));
  const repeat = previous && hasSlayerCape(player, true) && random() < CAPE_REPEAT_CHANCE;
  const entry = repeat ? previous : weightedPick(choices, random);
  const bossId = entry.task.id === Data.BOSS_TASK_ID ? rollBoss(player, random, partner ? partnerBoss(partner, master) : null, master) : 0;
  return { line: assignLine(player, master, entry, bossId, null, random, partner) };
}

/**
 * Sets the task (Konar's with one of its areas) and returns the master's line for it. `amount`
 * is a kill count the player chose (Offer.Slayer.js); without it the count is rolled. A `partner`
 * gets exactly the same task: the same row, boss, area and count (Wiki: "exactly the same assignment").
 */
function assignLine(player, master, entry, bossId, amount, random, partner = null) {
  const area = master.locations ? pickArea(entry, random, player, master, partner) : null;
  const set = setTask(player, master, entry, bossId, area, null, random, amount);
  const name = set.task.displayName;
  const line = area
    ? `You are to bring balance to ${set.amount} ${name} ${area.text}.`
    : `Your new task is to kill ${set.amount} ${name}.`;
  if (partner) sharePartnerTask(player, partner, master, entry, bossId, area, null, set.base, random);
  return line;
}

/**
 * Gives the partner the task just set on the player, with the same count (and Mortimer's modifier),
 * then "slayer:partner-task-assigned" { player, partner, task, amount, area }: Partner.Slayer.js marks
 * both tasks as partner tasks and tells the partner.
 */
function sharePartnerTask(player, partner, master, entry, bossId, area, chosenModifier, base, random) {
  const set = setTask(partner, master, entry, bossId, area, chosenModifier, random, base);
  api.emitCustomEvent("slayer:partner-task-assigned", { player, partner, task: set.task, amount: set.amount, area });
}

/** Marks (or with null unmarks) the player's current task as one shared with this partner key. */
function setPartnerTask(player, partnerKey) {
  player.setAttribute(PARTNER_TASK_ATTRIBUTE, partnerKey ?? null);
}

/** The partner key the player's current task was shared with, or null for a task of their own. */
function partnerTask(player) {
  const value = player.getAttribute(PARTNER_TASK_ATTRIBUTE);
  return typeof value === "string" && value ? value : null;
}

/** A task the player picked from an offer (Offer.Slayer.js), with the kill count they chose; returns the master's line. */
function assignPicked(player, master, entry, bossId, amount, random = Math.random) {
  return assignLine(player, master, entry, bossId, amount, random);
}

/** The TzHaar task (slayer_task 96) and the two it may become with Hot Stuff. */
const TZHAAR_TASK_ID = 96;
const TZTOK_JAD_TASK_ID = 97;
const TZKAL_ZUK_TASK_ID = 105;
const HOT_STUFF = "Hot Stuff";

/**
 * "combat-achievements:count" { player, monster } -> total: the player's TzKal-Zuk kill count, which the
 * Inferno's completions feed at login and with each win.
 */
function zukKills(player) {
  const request = { player, monster: "TzKal-Zuk", total: 0 };
  api.emitCustomEvent("combat-achievements:count", request);
  return Number(request.total) || 0;
}

/**
 * The tasks a TzHaar task may become, TzKal-Zuk first as live's menu lists them (rsprox 198), or [] when
 * there is no offer. The unlock's own text promises it ("You may also be offered a chance to slay TzTok-Jad
 * or TzKal-Zuk"); TzKal-Zuk needs one kill of him first (Wiki: Slayer task/TzHaar), and a task shared with
 * a Slayer partner has none, as the master's line offers it "as you are undertaking this task alone".
 */
function tzhaarOffer(player) {
  const task = current(player);
  if (task?.taskId !== TZHAAR_TASK_ID || partnerTask(player)) return [];
  const unlock = [...Data.get().unlocks.values()].find((entry) => entry.name === HOT_STUFF);
  if (!unlock || !hasUnlockBit(player, unlock.bit)) return [];
  return zukKills(player) > 0 ? [TZKAL_ZUK_TASK_ID, TZTOK_JAD_TASK_ID] : [TZTOK_JAD_TASK_ID];
}

/**
 * The most kills a TzTok-Jad or TzKal-Zuk task may be: 1, 2 with the Master Combat Achievement rewards,
 * 3 with the Grandmaster ones (Wiki: Combat Achievements, the tiers' rewards), held as the other tier
 * perks are (combatAchievementTier).
 */
function tzhaarBossMax(player) {
  const tier = combatAchievementTier(player);
  if (tier >= CA_TIERS.indexOf("Grandmaster") + 1) return 3;
  return tier >= CA_TIERS.indexOf("Master") + 1 ? 2 : 1;
}

/**
 * Swaps the TzHaar task for the TzTok-Jad or TzKal-Zuk one `taskId` names, of `amount` kills, from the
 * same master, and returns the master's line for it; null when the offer no longer stands (the task
 * changed meanwhile, or the amount is out of range), leaving the task as it is.
 */
function takeTzhaarOffer(player, taskId, amount) {
  if (!tzhaarOffer(player).includes(taskId)) return null;
  if (!Number.isInteger(amount) || amount < 1 || amount > tzhaarBossMax(player)) return null;
  const master = Data.get().masters.get(current(player).masterId);
  const task = Data.get().taskById.get(taskId);
  if (!master || !task) return null;
  clear(player);
  const set = setTask(player, master, { task, min: amount, max: amount, areaRows: [] }, 0, null, null, Math.random, amount);
  return `Your new task is to kill ${set.amount} ${set.task.displayName}.`;
}

/** One of the boss tasks the player qualifies for from this master (and `allowed` lets through), by boss id. */
function rollBoss(player, random = Math.random, allowed = null, master = null) {
  const bosses = bossChoices(player, master).filter(([bossId, task]) => !allowed || allowed(task, bossId));
  return bosses.length ? bosses[Math.floor(random() * bosses.length)][0] : 0;
}

/**
 * How many Combat Achievement tiers' rewards the player has claimed and still holds the points
 * for (Easy 1 ... Grandmaster 6), as the God Wars key perk reads them: tier perks need the
 * current threshold (Wiki, Combat Achievements: rewards "become unequippable until the new
 * point requirement is met").
 */
function combatAchievementTier(player) {
  let reached = 0;
  for (const [index, tier] of CA_TIERS.entries()) if (combatAchievementClaimed(player, tier)) reached = index + 1;
  return reached;
}

/** Whether the player claimed `tier`'s Combat Achievement rewards and still holds its points. */
function combatAchievementClaimed(player, tier) {
  const request = { player, tier, claimed: false, currentThresholdMet: false };
  api.emitCustomEvent("combat-achievements:tier", request);
  return request.claimed === true && request.currentThresholdMet === true;
}

/** Wiki, Boss task: 3-35 kills (3-36 for Barrows), each claimed tier adding 5 (6 for Barrows). */
function bossAmountRange(player, bossId) {
  const tiers = combatAchievementTier(player);
  const barrows = bossId === BARROWS_BOSS_ID;
  return { min: BOSS_AMOUNT.min, max: (barrows ? BARROWS_BOSS_MAX : BOSS_AMOUNT.max) + tiers * (barrows ? 6 : 5) };
}

/** A task's amount: the boss range, min..max, or the extension range with its unlock. */
function rollAmount(player, entry, bossId, random) {
  if (bossId) {
    const { min, max } = bossAmountRange(player, bossId);
    return between(min, max, random);
  }
  const extension = entry.task.extension;
  const extended = extension && unlockActive(player, extension.unlockRow);
  if (extended && !extension.additive) return between(extension.min, extension.max, random);
  return between(entry.min, entry.max, random) + (extended ? between(extension.min, extension.max, random) : 0);
}

/**
 * Sets the task. A Mortimer modifier is set first; a quantity modifier then changes the count
 * the base roll set (live sends the base count, then the changed one; the original count stays
 * the base roll).
 */
function setTask(player, master, entry, bossId, area, chosenModifier, random, chosenAmount = null) {
  player.setAttribute(PREVIOUS_TASK_ATTRIBUTE, entry.task.id);
  const task = bossId ? Data.get().bosses.get(bossId) ?? entry.task : entry.task;
  const base = Number.isInteger(chosenAmount) && chosenAmount > 0 ? chosenAmount : rollAmount(player, entry, bossId, random);
  if (chosenModifier) {
    State.update(player, {
      slayer_modifier_id: chosenModifier.id,
      slayer_modifier_value: chosenModifier.value,
      slayer_modifier_negative: chosenModifier.negative ? 1 : 0,
    });
  }
  State.update(player,
    { slayer_master: master.id, slayer_target_bossid: bossId },
    { slayer_count_original: base, slayer_count: base, slayer_target: entry.task.id, slayer_area: area?.id ?? 0 });
  let amount = base;
  if (chosenModifier?.id === MODIFIER.QUANTITY) {
    amount = Math.max(1, base + (chosenModifier.negative ? -chosenModifier.value : chosenModifier.value));
    State.setVarp(player, "slayer_count", amount);
  }
  // Ours (no capture sets it): her first Wilderness task, given after its warning, unlocks Krystilia's NPC Contact
  // entry (cs2 9733 reads wilderness_master_warning; Wiki, Astral Contact: after the first Wilderness assignment).
  if (master.id === KRYSTILIA && State.varbit(player, "wilderness_master_warning") === 0) {
    State.setVarbit(player, "wilderness_master_warning", 1);
  }
  // A new task is the player's own until a partner share marks it (sharePartnerTask's event).
  setPartnerTask(player, null);
  player.setAttribute(OWN_KILLS_ATTRIBUTE, 0);
  api.emitCustomEvent("slayer:task-assigned", { player, master: master.id, task: task.name, taskId: entry.task.id });
  return { task, amount, base };
}

/**
 * Mortimer's chosen task (Choice.Slayer.js): the row, its boss and its modifier. A `partner` gets the
 * same task and modifier: Mortimer's tasks are shared without the both-must-be-able-to rule (Wiki).
 */
function assignChosen(player, master, entry, bossId, chosenModifier, random = Math.random, partner = null) {
  const set = setTask(player, master, entry, bossId, null, chosenModifier, random);
  if (partner) sharePartnerTask(player, partner, master, entry, bossId, null, chosenModifier, set.base, random);
  return set;
}

/** Wiki, Boss task: 3-35 kills (the player's choice in OSRS; here rolled in that range). */
const BOSS_AMOUNT = { min: 3, max: 35 };
/** The Barrows brothers' boss task (slayer_task_sublist id 17): 3-36 kills (Wiki, Boss task). */
const BARROWS_BOSS_ID = 17;
const BARROWS_BOSS_MAX = 36;
const CA_TIERS = ["Easy", "Medium", "Hard", "Elite", "Master", "Grandmaster"];

function pickArea(entry, random, player = null, master = null, partner = null) {
  const all = entry.areaRows.map((row) => Data.get().areas.get(row)).filter(Boolean);
  // The areas content leaves open (eligible made sure there is one), to the partner too when there
  // is one (partnerEligible made sure of that); all of them without a player.
  const open = player ? sharedAreas(player, partner, master, entry).filter(Boolean) : all;
  const areas = open.length ? open : all;
  return areas.length ? areas[Math.floor(random() * areas.length)] : null;
}

/** The line a master says about the current task. */
function stillHunting(player, task) {
  if (task.area) {
    return `You're currently assigned to bring balance to ${taskName(task.task)} ${task.area.text}; you have ${task.count} more to go. Your reward point tally is ${State.varbit(player, "slayer_points")}.`;
  }
  return `You're still hunting ${taskName(task.task)}; you have ${task.count} to go. Come back when you've finished your task.`;
}

/** Ends the current task without a reward (cancelling, Turael's replacement). */
function clear(player) {
  player.setAttribute(TASK_XP_ATTRIBUTE, null);
  setPartnerTask(player, null);
  player.setAttribute(OWN_KILLS_ATTRIBUTE, 0);
  State.update(player,
    { slayer_target_bossid: 0, slayer_modifier_id: 0, slayer_modifier_value: 0, slayer_modifier_negative: 0 },
    { slayer_count: 0, slayer_target: 0, slayer_count_original: 0, slayer_area: 0 });
}

// --- Kills

function npcName(npc) {
  return (npc.getCurrentDefinition?.() ?? npc.getDefinition?.())?.getName?.() ?? "";
}

/**
 * What a dying NPC was killed as: the id the death event read before any death handler ran, with
 * its definition. A handler may already have transformed the NPC (the Royal Titans become their
 * corpses, which no task counts and which have less hitpoints); without an event id, the NPC as it is.
 */
function killedAs(npc, npcId) {
  if (Number.isInteger(npcId) && npcId >= 0 && npcId !== npc.getId()) {
    const definition = core.NpcDefinition.forId(npcId);
    if (definition) return { id: npcId, name: definition.getName?.() ?? npcName(npc), definition };
  }
  return { id: npc.getId(), name: npcName(npc), definition: npc.getCurrentDefinition?.() ?? npc.getDefinition() };
}

/**
 * Whether a kill of this NPC (where it died) counts for the player's task; `as` is what it was
 * killed as (killedAs), when that is not the NPC as it is now.
 */
function countsFor(task, npc, player = null, as = null) {
  if (!task || !npc) return false;
  // An encounter can exclude this exact NPC instance (for example an alternate mode)
  // from task credit and all equipment bonuses that ask slayer:on-task. `counted: false` only keeps
  // its kill off the count, for a minion that "slayer:on-task-match" has on task.
  const query = { player, npc, eligible: true, counted: true };
  api.emitCustomEvent("slayer:target-eligible", query);
  if (query.eligible === false || query.counted === false) return false;
  return countsForTarget(task, { id: as?.id ?? npc.getId(), name: as?.name ?? npcName(npc), location: npc.getLocation(), npc, player });
}

/**
 * `slayer:task-area-match` { player, npc, area, location, allowed }: a specific encounter may
 * admit its actual NPC for the selected area after task matching and Wilderness checks. The
 * default is false; id-only or alternate-location queries keep the ordinary area result.
 */
function matchesTaskArea(task, { id, location, npc, player }) {
  if (!task.area || Data.inArea(task.area, location)) return true;
  if (!npc || npc.getId() !== id || !location) return false;
  const actual = npc.getLocation();
  if (!actual || actual.getX() !== location.getX() || actual.getY() !== location.getY() || actual.getZ() !== location.getZ()) return false;
  const request = { player, npc, area: task.area, location, allowed: false };
  api.emitCustomEvent("slayer:task-area-match", request);
  return request.allowed === true;
}

/**
 * `slayer:on-task-match` { player, task, npc, npcId, name, location, onTask }: an encounter may count a
 * monster the task's own list does not cover as on task, for the equipment and drop bonuses that ask
 * `slayer:on-task` (the Fight Caves' and the Inferno's monsters under a TzTok-Jad or TzKal-Zuk task, whose
 * Wiki pages promise them). Its kill gives its Slayer XP (encounterKill), but it is no counted kill: the
 * task's count stays what it was.
 */
function matchesOnTaskEncounter(task, { npc = null, npcId, name, location = null, player = null }) {
  const request = { player, task, npc, npcId, name, location, onTask: false };
  api.emitCustomEvent("slayer:on-task-match", request);
  return request.onTask === true;
}

/** The same check from an NPC's id, name and where it is. */
function countsForTarget(task, { id, name, location, npc = null, player = null }) {
  if (!task) return false;
  const matches = task.taskId === Data.BOSS_TASK_ID
    ? Data.isBossNpc(task.bossId, name)
    : Data.npcCountsFor(task.taskId, id, name);
  if (!matches) {
    const request = { player, task, id, name, matches: false };
    api.emitCustomEvent("slayer:task-variant", request);
    if (!request.matches) return false;
  }
  if (task.masterId === KRYSTILIA && !core.Wilderness.isInLocation(location)) return false;
  if (!matchesTaskArea(task, { id, location, npc, player })) return false;
  return true;
}

/**
 * "slayer:always-on-task" { player, npc?, npcId, name, onTask }: asked for a Slayer monster the
 * player's task does not cover; content may count every one as on task (a league relic). Task
 * credit then gives the monster's Slayer XP and its superior, without counting down the task.
 */
function alwaysOnTask(player, npc, npcId, name) {
  if (!player || !Data.isTaskMonster(npcId, name)) return false;
  if (npc) {
    // An encounter's excluded NPC (an alternate mode) is never on task, as countsFor has it.
    const query = { player, npc, eligible: true };
    api.emitCustomEvent("slayer:target-eligible", query);
    if (query.eligible === false) return false;
  }
  const request = { player, npc, npcId, name, onTask: false };
  api.emitCustomEvent("slayer:always-on-task", request);
  return request.onTask === true;
}

/**
 * "slayer:on-task": is this NPC part of the player's assignment or eligible for on-task bonuses?
 * Supply { npc } (a live NPC) or { npcId, location } for an NPC by id, such as a form it isn't in yet.
 * `assignedOnly` requires a match on the assignment itself.
 */
function onTaskEvent(request) {
  const { player, npc = null, npcId, assignedOnly } = request;
  const task = current(player);
  if (Number.isInteger(npcId)) {
    const name = core.NpcDefinition.forId(npcId)?.getName?.() ?? "";
    const location = request.location ?? npc?.getLocation?.();
    request.onTask = countsForTarget(task, { id: npcId, name, location, npc, player })
      || (!assignedOnly && (
        alwaysOnTask(player, npc, npcId, name)
        || matchesOnTaskEncounter(task, { npc, npcId, name, location, player })
      ));
    return;
  }
  request.onTask = countsFor(task, npc, player)
    || (!assignedOnly && !!npc && (
      alwaysOnTask(player, npc, npc.getId(), npcName(npc))
      || matchesOnTaskEncounter(task, { npc, npcId: npc.getId(), name: npcName(npc), location: npc.getLocation(), player })
    ));
}

/**
 * "slayer:task-only" { player, npc, refused }: is this a monster that may only be fought on a task
 * the player doesn't have? For damage that never asks canAttack (a league's Thorns); unlike
 * canAttack it covers no other rule and says nothing to the player. The Areas that keep such
 * monsters answer with `refusesOffTask(player, npc)`, the player's and then the NPC's, as for canAttack.
 */
function taskOnlyEvent(request) {
  const { player, npc } = request;
  if (!player || !npc) return;
  for (const area of new Set([player.getArea(), npc.getArea()])) {
    if (area?.refusesOffTask?.(player, npc)) request.refused = true;
  }
}

/**
 * Who a kill pays, and what share of its Slayer XP: half to the player who dealt the most damage (`killer`, whose the
 * loot is) and half to the one who attacked last, or all of it to one who did both (Wiki, Slayer/Experience table). A
 * half whose player has no task for the monster goes to nobody. `slayer:kill-share` { player, damagers, share }:
 * content may lower a share (an Ironman another player helped).
 */
function killShares({ killer, lastToAttack, damagers = [] }) {
  const last = lastToAttack?.isPlayer?.() ? lastToAttack : killer;
  const players = last === killer ? [killer] : [killer, last];
  return players.map((player) => {
    const request = { player, damagers, share: 1 / players.length };
    api.emitCustomEvent("slayer:kill-share", request);
    return { player, share: request.share };
  });
}

function npcKilled(event) {
  const { killer, npc } = event;
  if (!killer?.isPlayer?.() || !npc) return;
  if (creditedEarly.delete(npc)) return;
  const shares = killShares(event);
  const sharers = shares.map(({ player }) => player);
  for (const { player, share } of shares) creditKill(event, player, share, sharers);
}

/** One player's part of a kill: `share` of its Slayer XP, and a whole kill off their own task. */
function creditKill({ killer, npc, npcId, lootLater = false }, player, share, sharers) {
  const loot = player === killer;
  const task = current(player);
  const killed = killedAs(npc, npcId);
  if (!countsFor(task, npc, player, killed)) {
    // An encounter's kill has had its XP: a relic that counts it as on task too only hears of it.
    const paid = encounterKill(player, task, npc, killed, share);
    offTaskKill(player, npc, killed, { lootLater, loot, share: paid ? 0 : share });
    return;
  }
  // Superiors.Slayer.js may spawn a superior, or set a superior's own XP. A boss with its own
  // Slayer XP sets it here; `npcId` is the id it died as (`npc` may have turned into its corpse since). `loot`: whether
  // the monster's loot is this player's, which it is not for one who only attacked last.
  const kill = { player, npc, npcId: killed.id, xp: killXp(killed.id, killed.definition), lootLater, loot };
  api.emitCustomEvent("slayer:task-kill", kill);
  // `slayer:on-task-kill` { player, npcName }: a kill that counts for the player's own task (not an always-on-task
  // kill without one), the NPC's name flat for triggers ("Slay 250 creatures", "Kill an Abyssal Demon on task").
  api.emitCustomEvent("slayer:on-task-kill", { player, npcName: killed.name });
  // Mortimer's Slayer XP modifier counts superiors too (Wiki).
  // The Morytania Diary adds to a kill in the Slayer Tower (MorytaniaDiary.Slayer.js).
  const boost = modifierBoost(task, MODIFIER.XP) * MorytaniaDiary.boost(player, npc) * share;
  const xp = actionExperience(api, player, "SLAYER", null, kill.xp * boost);
  if (xp > 0) player.getSkillManager().addExperiences(core.Skill.SLAYER, xp);
  const taskXp = kill.taskXp == null ? xp : actionExperience(api, player, "SLAYER", null, kill.taskXp * boost);
  player.setAttribute(TASK_XP_ATTRIBUTE, (Number(player.getAttribute(TASK_XP_ATTRIBUTE)) || 0) + taskXp);
  if (task.modifier && loot) killModifiers.set(npc, { player, modifier: task.modifier });
  const prevented = SlaughterBracelet.preventsDecrement(player, npc);
  // An unlock (Double Trouble) or an expeditious bracelet credits more kills; a task cannot go below zero.
  let remaining = task.count;
  if (!prevented) {
    remaining = Math.max(0, task.count - unlockKills(player, npc) - ExpeditiousBracelet.extraKills(player, npc));
    if (remaining > 0) {
      // Extra credit reduces the remaining count without a second kill or XP award.
      const credit = { player, npc, remaining, extra: 0 };
      api.emitCustomEvent("slayer:kill-credit", credit);
      if (Number.isSafeInteger(credit.extra) && credit.extra > 0) remaining = Math.max(0, remaining - credit.extra);
    }
    player.setAttribute(OWN_KILLS_ATTRIBUTE, ownKills(player, task) + (task.count - remaining));
    State.setVarp(player, "slayer_count", remaining);
  }
  // The kill counts for a Slayer partner's task too (Partner.Slayer.js), before this one can complete
  // and drop its partner mark. A slaughter bracelet keeps only its wearer's count where it was.
  api.emitCustomEvent("slayer:partner-kill", { player, npc, killed, task, sharers });
  if (prevented) return;
  if (remaining > 0) {
    if (remaining % COUNT_REMINDER_STEP === 0 && wearsChargedCombatBracelet(player)) {
      player.sendMessage(fill(COUNT_REMINDER, { remaining }));
    }
    return;
  }
  complete(player, task);
}

/**
 * Wiki (Combat bracelet): a charged one "informs its wearer of their current Slayer task count every 10 kills", as the
 * count changes (https://rsprox.com/recordings/9fea59ec00954c7b9f854a9521545510/?from=2875&to=2878#t2877). Unrecorded, so
 * silent: a Slayer partner's kill, and extra credit that steps over a multiple of 10.
 */
function wearsChargedCombatBracelet(player) {
  const worn = player.getEquipment().getItems()[core.Equipment.HANDS_SLOT]?.getId();
  return JEWELLERY.find(({ key }) => key === "combat").charged.some(([id]) => id === worn);
}

/**
 * A Slayer partner's kill counted for this player's task (Partner.Slayer.js decides when): one off
 * the count, none of the killer's unlocks or bracelets, no XP (the kill is theirs), and the task
 * completes here when it reaches zero. Returns whether it counted.
 */
function creditPartnerKill(player, npc, killed) {
  const task = current(player);
  if (!task || !countsFor(task, npc, player, killed)) return false;
  // Phase-2 tasks have no saved contribution, and every prior decrement was their own.
  // Save that share before the first partner decrement, even when it is zero.
  player.setAttribute(OWN_KILLS_ATTRIBUTE, ownKills(player, task));
  const remaining = task.count - 1;
  State.setVarp(player, "slayer_count", remaining);
  if (remaining <= 0) complete(player, task);
  return true;
}

/** The kills of the current task this player made themself, as the count they took off it. */
function ownKills(player, task = current(player)) {
  const saved = player.getAttribute(OWN_KILLS_ATTRIBUTE);
  if (saved == null) return task ? Math.max(0, killedAmount(task) - task.count) : 0;
  return Math.max(0, Number(saved) || 0);
}

/**
 * A partner task's points: the master's points in proportion to the player's own share of the task,
 * a half rounded up (Wiki: 60% of 15 is 9, exactly 50% is 8, 100 of 150 is 10). Never more than the
 * whole.
 */
function partnerShare(points, own, total) {
  if (!(total > 0)) return points;
  const kills = Math.min(own, total);
  return Math.floor((2 * points * kills + total) / (2 * total));
}

/** At least a fifth of the task killed themself, or a partner task pays nothing and keeps no streak. */
function contributed(own, total) {
  return total > 0 && own * 5 >= total;
}

/** NPCs whose kill was credited before their death event ("slayer:credit-kill"): the death event leaves them. */
const creditedEarly = new WeakSet();

/**
 * "slayer:credit-kill" { player, npc, npcId?, credited?, lootLater? }: credits `player` with the kill of `npc` now, for content
 * whose kill counts before the death event ends (TzTok-Jad's, as his death animation starts, recorded). Its death
 * event then gives no second credit. `credited: true` only marks it, for a kill already credited before a save
 * (the fight resumed at login). `lootLater: true`: its loot comes with its death event, so a Slayer key waits for that
 * (Keys.Slayer.js).
 */
function creditKillEvent({ player, npc, npcId, credited = false, lootLater = false }) {
  if (!player || !npc || creditedEarly.has(npc)) return;
  if (!credited) npcKilled({ killer: player, npc, npcId, lootLater });
  creditedEarly.add(npc);
}

/** How many kills a counted kill of this NPC is worth: an unlock's (slayer-masters.json `unlockKills`), else 1. */
function unlockKills(player, npc) {
  const name = npcName(npc);
  for (const rule of Data.config.unlockKills ?? []) {
    if (!rule.names.includes(name)) continue;
    const unlock = [...Data.get().unlocks.values()].find((entry) => entry.name === rule.unlock);
    if (unlock && hasUnlockBit(player, unlock.bit)) return rule.kills;
  }
  return 1;
}

/**
 * What a kill of this NPC is to a player before it is credited, as creditKill has it: { npcId, offTask }, or null when it
 * is neither their task's nor counted as on task, or has been credited ("slayer:credit-kill"). For the loot, which is
 * rolled first (Keys.Slayer.js).
 */
function killFor(player, npc, npcId) {
  if (creditedEarly.has(npc)) return null;
  const task = current(player);
  const killed = killedAs(npc, npcId);
  if (countsFor(task, npc, player, killed)) return { npcId: killed.id, offTask: false };
  return alwaysOnTask(player, npc, killed.id, killed.name) ? { npcId: killed.id, offTask: true } : null;
}

/** A kill counted as on task with no task covering it ("slayer:always-on-task"): its XP and superior, no count. */
function offTaskKill(player, npc, killed, { lootLater, loot, share }) {
  if (!alwaysOnTask(player, npc, killed.id, killed.name)) return;
  const kill = { player, npc, npcId: killed.id, xp: killXp(killed.id, killed.definition), offTask: true, lootLater, loot };
  api.emitCustomEvent("slayer:task-kill", kill);
  // The Morytania Diary counts it too (not Mortimer's modifier: there is no task).
  const xp = kill.xp * MorytaniaDiary.boost(player, npc) * share;
  if (xp > 0) player.getSkillManager().addExperiences(core.Skill.SLAYER, xp);
}

/**
 * A kill an encounter counts as the task's ("slayer:on-task-match"): the monster's own Slayer XP,
 * added to the task's own for its completion line, and no kill taken off the task. On a TzTok-Jad task the
 * Fight Caves' waves and Jad's healers give theirs (Wiki, Slayer task/TzHaar: 25,250 from Jad and 11,760
 * from the waves; rsprox 83, every wave monster and healer on a TzTok-Jad task), and the Inferno's on a
 * TzKal-Zuk one (rsprox 198 and 199). False when the encounter doesn't count it.
 */
function encounterKill(player, task, npc, killed, share) {
  if (!task || !matchesOnTaskEncounter(task, { npc, npcId: killed.id, name: killed.name, location: npc.getLocation(), player })) return false;
  const xp = actionExperience(api, player, "SLAYER", null, killXp(killed.id, killed.definition) * modifierBoost(task, MODIFIER.XP) * share);
  if (xp > 0) player.getSkillManager().addExperiences(core.Skill.SLAYER, xp);
  player.setAttribute(TASK_XP_ATTRIBUTE, (Number(player.getAttribute(TASK_XP_ATTRIBUTE)) || 0) + Math.max(0, xp));
  return true;
}

/**
 * A task's end is told a tick after its count reaches 0 (recorded: the Abyssal Sire, the count on tick 525 and the
 * lines on 526; TzTok-Jad, 3187 and 3188). The varps change at once.
 */
function tellNextTick(player, text) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, player, false);
    }

    execute() {
      this.stop();
      player.sendMessage(text);
    }
  })());
}

function complete(player, task) {
  const master = Data.get().masters.get(task.masterId);
  const xp = Math.floor(Number(player.getAttribute(TASK_XP_ATTRIBUTE)) || 0);
  const amount = killedAmount(task);
  // A partner task is paid by the player's own share (Wiki, Slayer § Reward points); read before clear().
  const share = partnerTask(player) ? { own: ownKills(player), total: amount } : null;
  tellNextTick(player, fill(COMPLETE, { amount, name: task.task?.displayName ?? "", xp: xp.toLocaleString("en-US") }));
  clear(player);
  // With a Slayer partner, only for somebody who killed the boss at least once themself (Wiki, Slayer § Changes).
  if (task.taskId === Data.BOSS_TASK_ID && share?.own !== 0) {
    player.getSkillManager().addExperiences(core.Skill.SLAYER, BOSS_TASK_XP);
  }
  // Under a fifth killed themself: no points, no streak, and not a completed task (update post: it "will
  // only count as completed for both players if each of them has killed at least 20%").
  if (share && !contributed(share.own, share.total)) {
    tellNextTick(player, NOT_ENOUGH_SHARE);
    return;
  }
  // "slayer:task-completed" { player, master }: a task done (a league's "Complete 1 Slayer task").
  api.emitCustomEvent("slayer:task-completed", { player, master: task.masterId, task: taskName(task.task) });
  if (task.masterId === MORTIMER) {
    completeMortimer(player, task.modifier, share);
    return;
  }
  const streakVarbit = task.masterId === KRYSTILIA ? "slayer_wilderness_tasks_completed" : "slayer_tasks_completed";
  const streak = State.varbit(player, streakVarbit) + 1;
  State.setVarbit(player, streakVarbit, streak);
  // "slayer:base-points" { player, master, points }: content may give every master the same.
  const awarded = { player, master: master?.id ?? null, points: basePoints(player, master) };
  api.emitCustomEvent("slayer:base-points", awarded);
  const base = awarded.points;
  if (base === NO_POINTS) {
    tellNextTick(player, fill(NO_POINTS_MASTER, { streak }));
    return;
  }
  const reward = taskReward(player, task.masterId);
  if (streak <= reward.freeTasks) {
    tellNextTick(player, fill(FREE_TASK, { streak, tasks: streak === 1 ? "task" : "tasks", more: reward.freeTasks + 1 - streak }));
    return;
  }
  // Whole points, as the message shows them: a multiplier may be fractional (a league fragment's +10%).
  // A partner task pays the share, and a streak milestone's bonus beyond the task's own points whole
  // (Wiki: Duradel's 10th task is 60 points of streak bonus "and up to 15 points from the shared task").
  const earned = share
    ? partnerShare(base, share.own, share.total) + base * (multiplier(streak) - 1)
    : base * multiplier(streak);
  const points = Math.floor(earned * reward.multiplier);
  grantPoints(player, points);
  taskPointsEarned(player, points);
  tellNextTick(player, fill(POINTS, { streak, points, total: State.varbit(player, "slayer_points") }));
}

/**
 * A master's points per task: slayer-masters.json's `diaryPoints` replace them once its diary
 * tier is complete (Wiki, Slayer reward point: Nieve/Steve 15 with the elite Western Provinces
 * Diary, Konar 20 with the elite Kourend & Kebos Diary).
 */
function basePoints(player, master) {
  const base = master?.points ?? 0;
  const bonus = master?.diaryPoints;
  if (!bonus) return base;
  const request = { player, diary: bonus.diary, tier: bonus.tier, complete: false };
  api?.emitCustomEvent?.("diary:is-complete", request);
  return request.complete ? bonus.points : base;
}

/** The task's amount: the original roll, changed by a quantity modifier. */
function killedAmount(task) {
  const quantity = task.modifier?.id === MODIFIER.QUANTITY ? task.modifier : null;
  if (!quantity) return task.original;
  return Math.max(1, task.original + (quantity.negative ? -quantity.value : quantity.value));
}

/**
 * Mortimer's own streak; his tasks give only their points modifier (Wiki), no multiplier. A partner
 * task's modifier points are split by share like any task's points (derived: no source speaks of
 * Mortimer's points with a partner).
 */
function completeMortimer(player, taskModifier, share = null) {
  const streak = State.varp(player, "slayer_mortimer_tasks_completed") + 1;
  State.setVarp(player, "slayer_mortimer_tasks_completed", streak);
  if (taskModifier?.id !== MODIFIER.POINTS) {
    tellNextTick(player, fill(MORTIMER_NO_POINTS, { streak }));
    return;
  }
  const value = share ? partnerShare(taskModifier.value, share.own, share.total) : taskModifier.value;
  const points = Math.floor(value * taskReward(player, MORTIMER).multiplier);
  grantPoints(player, points);
  taskPointsEarned(player, points);
  tellNextTick(player, fill(MORTIMER_POINTS, { streak, points, total: State.varbit(player, "slayer_points") }));
}

/**
 * "slayer:task-reward" { player, master, freeTasks, multiplier }, asked as a task completes:
 * plugins lower the tasks that pay nothing or multiply the points (a league's tier passive).
 */
function taskReward(player, master) {
  const reward = { player, master, freeTasks: Data.config.freeTasks, multiplier: 1 };
  api.emitCustomEvent("slayer:task-reward", reward);
  return reward;
}

function multiplier(streak) {
  for (const [every, times] of Data.config.streakMultipliers) {
    if (streak % every === 0) return times;
  }
  return 1;
}

/** "slayer:points-earned" { player, points }: a task's points granted (not Turael's, the free tasks', or another plugin's grant): a league's "Earn some Slayer points". */
function taskPointsEarned(player, points) {
  if (points > 0) api.emitCustomEvent("slayer:points-earned", { player, points });
}

/** Adds points, capped at what slayer_points can hold. */
function grantPoints(player, points) {
  const total = Math.min(POINTS_CAP, State.varbit(player, "slayer_points") + Math.max(0, Math.floor(points)));
  State.setVarbit(player, "slayer_points", total);
}

/** slayer_points is 17 bits wide. */
const POINTS_CAP = (1 << 17) - 1;

/**
 * "slayer:current-task" { player, task: null, points: 0 }: fills points and task with { master, taskId, name, count,
 * area, needsMorytania } (name lowercase, as "kalphites"; area the slayer_area row's text) or leaves it null.
 */
function currentTaskEvent(request) {
  request.points = request.player ? State.varbit(request.player, "slayer_points") : 0;
  const task = request?.player ? current(request.player) : null;
  if (!task) return;
  request.task = { master: task.masterId, taskId: task.taskId, name: taskName(task.task), count: task.count, area: task.area?.text ?? null, needsMorytania: needsMorytania(request.player, task) };
}

/**
 * "slayer:has-unlock" { player, name, unlocked: false }: sets `unlocked` when the player bought the
 * Rewards unlock with that slayer_unlock name ("Broader Fletching").
 */
function hasUnlockEvent(request) {
  if (!request?.player || !request.name) return;
  for (const unlock of Data.get().unlocks.values()) {
    if (unlock.name === request.name) {
      request.unlocked = hasUnlockBit(request.player, unlock.bit);
      return;
    }
  }
}

const CLUE_SCROLL = /^clue scroll/i;

/** "npc-drops:tertiary-chance": Mortimer's clue modifier makes clue scrolls more likely on task. */
function clueChance(request) {
  if (!request?.player || !request.npc || !Array.isArray(request.rules)) return;
  const boost = killBoost(request.player, request.npc, MODIFIER.CLUES);
  if (boost > 1) request.rules.push({ pattern: CLUE_SCROLL, multiplier: boost });
}

/**
 * "slayer:leave-task-area" { player, npcId, message }: the player left a place where `npcId` is fought for
 * good ("the fight cave"), so a task of that monster is cleared without resetting the streak
 * (Wiki: TzTok-Jad, Slayer).
 */
function leaveTaskAreaEvent({ player, npcId, message }) {
  const name = core.NpcDefinition.forId(npcId)?.getName?.() ?? "";
  if (!player || !countsForTarget(current(player), { id: npcId, name, location: null })) return;
  clear(player);
  player.sendMessage(`You no longer have a slayer task as you left ${message ?? "the area"}.`);
}

/** "slayer:grant-points" { player, points }: a quest or reward adding points. */
function grantPointsEvent({ player, points }) {
  if (player && Number.isFinite(points)) grantPoints(player, points);
}

function attach(pluginApi) {
  pluginApi.persistAttribute(TASK_XP_ATTRIBUTE);
  pluginApi.persistAttribute(PREVIOUS_TASK_ATTRIBUTE, 0);
  pluginApi.persistAttribute(PARTNER_TASK_ATTRIBUTE, null);
  pluginApi.persistAttribute(OWN_KILLS_ATTRIBUTE, null);
  pluginApi.onNpcDeath(npcKilled);
  pluginApi.onCustomEvent("slayer:on-task", onTaskEvent);
  pluginApi.onCustomEvent("slayer:task-only", taskOnlyEvent);
  pluginApi.onCustomEvent("slayer:grant-points", grantPointsEvent);
  pluginApi.onCustomEvent("slayer:current-task", currentTaskEvent);
  pluginApi.onCustomEvent("slayer:has-unlock", hasUnlockEvent);
  pluginApi.onCustomEvent("npc-drops:tertiary-chance", clueChance);
  pluginApi.onCustomEvent("slayer:leave-task-area", leaveTaskAreaEvent);
  pluginApi.onCustomEvent("slayer:credit-kill", creditKillEvent);
}

module.exports = {
  TASK_XP_ATTRIBUTE,
  PARTNER_TASK_ATTRIBUTE,
  MIN_PARTNER_TASKS,
  TOO_FEW_SHARED,
  partnerFor,
  partnered,
  partnerEligible,
  needsMorytania,
  partnerShortfall,
  taskPool,
  assignable,
  setPartnerTask,
  partnerTask,
  OWN_KILLS_ATTRIBUTE,
  NOT_ENOUGH_SHARE,
  creditPartnerKill,
  ownKills,
  partnerShare,
  contributed,
  TOGGLES,
  unlockActive,
  init,
  attach,
  current,
  modifier,
  modifierBoost,
  killBoost,
  assign,
  assignChosen,
  assignPicked,
  TZHAAR_TASK_ID,
  TZTOK_JAD_TASK_ID,
  TZKAL_ZUK_TASK_ID,
  tzhaarOffer,
  tzhaarBossMax,
  takeTzhaarOffer,
  bossChoices,
  eligible,
  blockedTaskIds,
  weightedPick,
  rollAmount,
  bossAmountRange,
  combatAchievementTier,
  combatAchievementClaimed,
  rollBoss,
  stillHunting,
  clear,
  meetsMaster,
  combatNeeded,
  countsFor,
  killFor,
  meetsQuests,
  hasUnlockBit,
  hasUnlock,
  grantPoints,
  multiplier,
  complete,
  npcKilled,
  taskName,
};
