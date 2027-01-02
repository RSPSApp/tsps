/**
 * Transcript conditions with an exact wording that the world or the player's own state settles: a members world, a quest
 * completed or under way, a diary tier completed, a number of coins carried, a skill level, quest points, a Slayer task. `data/dialogue-common-conditions.json` lists the steps answered this way (page ->
 * step id -> the condition as the page words it). Plugins answer first.
 *
 * A step goes on the list once a native talk has shown that what its branch says is taken or given is taken or given,
 * and that a reward is not given twice. A step whose wording has changed since is not answered.
 */
const { DIARIES } = require("../../achievements/diaries/Data.AchievementDiaries");
const { coinTest } = require("../DialogueHandouts.plugin");
const STEPS = require("../data/dialogue-common-conditions.json");

/** [pattern, name group, whether it asks for a completed one]. A name with more to it ("X, but has not ...") is no quest's. */
const COMPLETED = [
  // "If the player has completed Demon Slayer", "If player hasn't finished ...", "If the player has not yet completed ..."
  [/^if (?:the )?player has(| not|n't) (?:yet )?(?:completed|finished) (.+)$/i, 2, (m) => m[1] === ""],
  // "If Royal Trouble is complete", "If Monkey Madness II is not completed", "If The Giant Dwarf hasn't been completed"
  [/^if (.+?) (?:is|has)(| not|n't)(?: been)? completed?$/i, 1, (m) => m[2] === ""],
  [/^(before completing|after completing|after the completion of|after completion of|after the completed|having completed|before(?! starting\b)|after) (.+)$/i, 2,
    (m) => !/^before/i.test(m[1])],
];

/** [pattern, what the quest's progress must be]. */
const PROGRESS = [
  [/^during (.+)$/i, ({ started, complete }) => started && !complete],
  [/^if (.+) is in progress$/i, ({ started, complete }) => started && !complete],
  [/^before starting the (.+) quest$/i, ({ started }) => !started],
  [/^if (.+) has not been started$/i, ({ started }) => !started],
  [/^if the player has not started (.+)$/i, ({ started }) => !started],
];

const MEMBERS_WORLD = /^(?:if (?:the player is )?(?:logged into )?)?(not )?(?:on |in )?(?:an? )?(free-to-play|f2p|non-members|free|members(?:'|-only)?|member's) worlds?$/i;
const MEMBER = /^if the player is (not )?a member$/i;

/** What the wording says about the world ("a members world", "a PvP world"), or null. Membership comes with the world here. */
function worldTest({ isMembersWorld, hasGlobalWorldTag }, text) {
  const member = MEMBER.exec(text);
  if (member) return isMembersWorld() !== Boolean(member[1]);
  if (/^if the player is on a pvp world$/i.test(text)) return hasGlobalWorldTag("pvp");
  const world = MEMBERS_WORLD.exec(text);
  return world ? (/^member/i.test(world[2]) === isMembersWorld()) !== Boolean(world[1]) : null;
}

/** [pattern, the skill's group, the test of the base level]. */
const LEVELS = [
  [/^if the player has (?:level )?(\d+) ([a-z]+)$/i, 2, (m, level) => level >= Number(m[1])],
  [/^if the player does not have (?:at least |level )?(\d+) ([a-z]+)$/i, 2, (m, level) => level < Number(m[1])],
  [/^if the player has level (\d+) ([a-z]+) or higher$/i, 2, (m, level) => level >= Number(m[1])],
  [/^if the player (?:has under level|is below) (\d+) ([a-z]+)$/i, 2, (m, level) => level < Number(m[1])],
  [/^if the player's ([a-z]+) level is (\d+) or (lower|higher)$/i, 1,
    (m, level) => (/lower/i.test(m[3]) ? level <= Number(m[2]) : level >= Number(m[2]))],
  [/^if the player's ([a-z]+) level is between (\d+) and (\d+)$/i, 1, (m, level) => level >= Number(m[2]) && level <= Number(m[3])],
];

/** A skill level, quest points, full Hitpoints or a Slayer task, as the wording asks for it. */
function playerTest(api, player, text) {
  const { Skill } = api.core;
  for (const [pattern, name, holds] of LEVELS) {
    const match = pattern.exec(text);
    const skill = match && Skill.values().find((entry) => entry.getName().toLowerCase() === match[name].toLowerCase());
    if (skill) return holds(match, player.getSkillManager().getMaxLevel(skill));
  }
  const points = /^if the player has (?:(\d+) or more|less than (\d+)) quest points$/i.exec(text);
  if (points) {
    const own = Number(player.getAttribute("quest.points")) || 0;
    return points[1] ? own >= Number(points[1]) : own < Number(points[2]);
  }
  if (/^if the player (?:has|is already) full hitpoints$/i.test(text)) return player.getHitpoints() >= player.getSkillManager().getMaxLevel(Skill.HITPOINTS);
  const combat = /^if the player(?:'s combat level is| has a combat level) less than (\d+)$/i.exec(text);
  if (combat) return player.getSkillManager().getCombatLevel() < Number(combat[1]);
  const pin = /^if the player (has|does not have) a bank pin$/i.exec(text);
  if (pin) {
    const request = { player };
    api.emitCustomEvent("bank-pin:status", request);
    return typeof request.set === "boolean" ? request.set === (pin[1].toLowerCase() === "has") : null;
  }
  // Accounts here are the server's own, never a Jagex Account.
  const jagex = /^if the player's account is (not )?attached to a jagex account$/i.exec(text);
  if (jagex) return Boolean(jagex[1]);
  const task = /^if the player (has|does not have) (.+) as a slayer task$/i.exec(text);
  if (task) {
    const request = { player };
    api.emitCustomEvent("slayer:current-task", request);
    // "bronze, iron or steel dragons": each kind is a task of its own.
    const kinds = task[2].toLowerCase().split(/, | or /), kind = / (\S+)$/.exec(kinds.at(-1))?.[1];
    const names = kinds.map((name) => (name.includes(" ") || !kind ? name : `${name} ${kind}`));
    return names.includes(request.task?.name?.toLowerCase()) === (task[1].toLowerCase() === "has");
  }
  return null;
}

const NO = "does not have|doesn't have|is not|isn't";
/** [pattern, where it looks]: "has a mint cake", "is wearing a ghostspeak amulet". */
const ITEMS = [
  [new RegExp(`^if (?:the )?player (?:(${NO})|is|has) +wearing (?:an? |the )?(.+)$`, "i"), "worn"],
  [new RegExp(`^if (?:the )?player (?:(${NO})|has) (?:an? |the )?(.+) equipped$`, "i"), "worn"],
  [new RegExp(`^if (?:the )?player (?:(${NO})|has|does have|already has|is)(?: carrying)? (?:an? |any |the |their )?(.+?)(?: in their inventory)?$`, "i"), "carried"],
];
let idsByName = null;

/** The items of this name as a transcript writes it ("mint cakes", "amulet of ghostspeak"), or undefined. An imbued one counts. */
function itemsNamed({ ItemDefinition }, name) {
  if (!idsByName) {
    idsByName = new Map();
    for (const [id, definition] of ItemDefinition.definitions) {
      const key = String(definition.getName?.() ?? "").toLowerCase();
      if (key) idsByName.set(key, [...(idsByName.get(key) ?? []), id]);
    }
  }
  const plain = name.toLowerCase();
  const turned = /^(amulet|ring) of (.+)$/.exec(plain);
  const ids = idsByName.get(plain) ?? idsByName.get(plain.replace(/s$/, "")) ?? (turned ? idsByName.get(`${turned[2]} ${turned[1]}`) : undefined);
  return ids && [...ids, ...(idsByName.get(`${plain} (i)`) ?? [])];
}

/** Whether an item is carried or worn. A name no item has isn't answered. */
function itemTest({ core }, player, text) {
  for (const [pattern, where] of ITEMS) {
    const match = pattern.exec(text);
    const ids = match && itemsNamed(core, match[2]);
    if (!ids) continue;
    const container = where === "worn" ? player.getEquipment() : player.getInventory();
    return ids.some((id) => container.getAmount(id) > 0) !== Boolean(match[1]);
  }
  return null;
}

/** Whether the quest or diary tier of this name is completed; null for a name that is neither. */
function isCompleted(api, player, name) {
  const [, first, tier, area] = /^the (?:(.+) )??(easy|medium|hard|elite) (?:tier of the )?(?:(.+?) )?(?:achievement )?diary$/i.exec(name) ?? [];
  if (tier) {
    const diary = DIARIES.find((entry) => entry.name.toLowerCase() === (first ?? area)?.toLowerCase());
    const request = { player, diary: diary?.key, tier: tier.toLowerCase() };
    api.emitCustomEvent("diary:is-complete", request);
    return request.complete ?? null;
  }
  // "The Dig Site quest" is The Dig Site, while Doric's Quest has the word in its name.
  for (const asked of [name, name.replace(/ quest$/, "")]) {
    const request = { player, name: asked };
    api.emitCustomEvent("quest:is-complete", request);
    if (typeof request.complete === "boolean") return request.complete;
  }
  return null;
}

/** How far the quest of this name is, or null when no quest has it. */
function progressOf(api, player, name) {
  const request = { player, name };
  api.emitCustomEvent("quest:is-started", request);
  api.emitCustomEvent("quest:is-complete", request);
  return typeof request.started === "boolean" ? request : null;
}

/**
 * "Pirate's Treasure and Goblin Diplomacy", "A, B, and C": after them every one is completed, before them none is. With
 * only some of them done it is neither, so the branches for single quests beside it get their turn.
 */
function allCompleted(api, player, names, wanted) {
  const done = names.split(/,? and |, /).map((name) => isCompleted(api, player, name));
  return done.length < 2 || done.includes(null) ? null : done.every((entry) => entry === wanted);
}

/** What the wording says about this player: true, false, or null when it is none of the above. */
function readCondition(api, player, text) {
  const coins = coinTest(text);
  if (coins) return coins(player.getInventory().getAmount(api.core.ItemIdentifiers.COINS));
  const plain = String(text ?? "").trim().replace(/[:.]$/, "");
  const world = worldTest(api.core.WorldDefinition, plain);
  if (world !== null) return world;
  // Two facts in one sentence, answered when both are known.
  const both = /^(if the player .+), (?:and|but) ((?:is|has|does) .+)$/i.exec(plain);
  if (both) {
    const answers = [readCondition(api, player, both[1]), readCondition(api, player, `If the player ${both[2]}`)];
    return answers.includes(null) ? null : answers.every(Boolean);
  }
  for (const [pattern, name, wanted] of COMPLETED) {
    const match = pattern.exec(plain);
    if (!match) continue;
    const completed = isCompleted(api, player, match[name]);
    if (typeof completed === "boolean") return completed === wanted(match);
    // "has not completed A and B" could mean either of them, so only the plain forms are read as a list.
    const list = /^(?:before|after|if the player has) complet/i.test(plain) ? allCompleted(api, player, match[name], wanted(match)) : null;
    if (list !== null) return list;
  }
  for (const [pattern, holds] of PROGRESS) {
    const match = pattern.exec(plain);
    const progress = match && progressOf(api, player, match[1]);
    if (progress) return holds(progress);
  }
  return playerTest(api, player, plain) ?? itemTest(api, player, plain);
}

/** The answer for a listed step, or null. */
function commonCondition(api, player, page, stepId, text) {
  const steps = Object.hasOwn(STEPS, page ?? "") ? STEPS[page] : null;
  return steps && Object.hasOwn(steps, stepId ?? "") && steps[stepId] === text ? readCondition(api, player, text) : null;
}

module.exports = { commonCondition, readCondition, STEPS };
