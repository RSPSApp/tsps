"use strict";

/**
 * Keldagrim tasks (Wiki: Keldagrim tasks, revid 15392311): one of seven dwarves at a time has an errand. Talk-to
 * the giver plays the "keldagrim-tasks-*" variants of their transcript (Transcript:Agmundi 15030856, Gunslik
 * 15030857, Hervi 15030861, Rowdy dwarf 15029502, Santiri 15337077, Saro 15337085, Tati 15030863), whose blanks
 * are filled here. The giver picks a theme by their own rates, then any item of it at equal chance and an amount;
 * bringing that many unnoted items in time pays coins or XP per item. Running out of time, logging out, giving up
 * or leaving the offer fails the task. Each new giver is a different dwarf from the previous one. Clay, copper and
 * tin pay coins with no question, the player saying "Show me the gold!": the Wiki page (revid 15392311, "Ores
 * below iron do not get an option of an experience reward."), the transcripts' hidden note "Low level ore requests
 * skip directly to the player asking for gold, no options" and two Wiki edits on tin and copper hand-ins (revid
 * 14046682 "instantly yells show me the gold", 14046692 "instantly yells for gold reward").
 * Data: ../data/keldagrim-tasks.json.
 * No recording exists of any of it. Attached by ../Keldagrim.plugin.js, deferred so that a quest's own
 * conversation with a giver answers first.
 *
 * Ours, where no source says:
 * - The rowdy dwarf weighs 1 against a shopkeeper's 4: the Wiki says he is chosen "much less frequently", and a
 *   quarter of a shopkeeper's chance is clearly rarer and still reachable.
 * - The first giver is drawn with those weights: there is no previous giver to leave out.
 * - Amounts and the wacky time are uniform in the Wiki's ranges: the Wiki gives only the ranges.
 * - The coins are rolled once per task and paid per item: two old Wiki edits report 477 coins for 3 coal and 453
 *   for 3 clay (revids 14537468, 14537515), three times one value in the range.
 * - Choosing the offer's first option ("What do you need help with?") accepts the task and starts its time: the
 *   lines after it only state the request, and the Wiki fails a task left before it is accepted.
 * - Declining the offer or leaving it fails the task and draws a new giver at once: the Wiki fails a task left
 *   before it is accepted; a left offer is noticed at the next Talk-to of a giver, or at logout.
 * - Running out of time is silent; the giver keeps the task and plays the failed variant at the next Talk-to, then
 *   a new giver is drawn: the Wiki's note says the giver only changes once the current one has been spoken to.
 * - Time that runs out during the hand-in's conversation fails the task too, with nothing taken: the Wiki asks for the
 *   items in time, and they change hands at the reward.
 * - Logging out (or a login after a crash) fails an accepted task the same way and counts an open offer as declined:
 *   the Wiki lists logging out among the failures and says nothing more.
 * - A giver whose Talk-to a quest holds (Santiri and Saro in The Giant Dwarf, the rowdy dwarf in Forgettable
 *   Tale...) gives the task up at a later Talk-to of another of the seven: the task ends silently and a new giver is
 *   drawn, so the tasks do not stop while the quest's conversation lasts.
 * - Death does not fail a task: the Wiki lists only time, world switch, logout, quitting and leaving the offer.
 * - No partial hand-ins: with fewer unnoted items than asked the giver plays the before-acquiring variant, as the
 *   Wiki gives no partial delivery.
 * - The four givers whose "has the items after failing" branch the Wiki leaves empty (Hervi, Santiri, Saro, Tati)
 *   end the conversation after their line: no words are invented.
 * - The first reward pair ("I'd like the gold." / "Please teach me that.") shows when there is a choice, the
 *   "Alternative" pair never: the transcripts mark the second pair only as an alternative wording.
 * - Gunslik's wacky items take the low ores' way, "Show me the gold!" with no question: the Wiki gives the wacky
 *   theme no XP, so there is nothing to choose.
 * - A shopkeeper's Talk-to plays the task while they are the giver, so its shop route waits until the task ends
 *   (Trade still opens the shop): the transcripts play the task variant on Talk-to.
 * - Saro's bar and ore offer declines through "same as above" with no target: the player says the chosen
 *   option and Saro answers with his armour offer's decline, the only decline above it on his page.
 * - The item's words in the transcripts' blanks ("3 iron maces", "bars of iron", "a cabbage"): the transcripts
 *   show only some ("pieces of copper ore", "iron pickaxes", Agmundi's four clothing items), and the rest follow
 *   them; a bare "[item]" gets the count too, and after "my" or "your" a wacky item drops its article.
 * - A hand-in whose items have left the inventory takes nothing and ends the conversation, as there is nothing left
 *   to pay for; one whose coins would not fit keeps the task and the items with "You don't have enough inventory
 *   space.", the server's usual refusal for a reward that cannot be held.
 */
const data = require("../data/keldagrim-tasks.json");

const GIVER_ATTRIBUTE = "keldagrim-tasks:giver";
const TASK_ATTRIBUTE = "keldagrim-tasks:task";
const STATUS_ATTRIBUTE = "keldagrim-tasks:status";
const DEADLINE_ATTRIBUTE = "keldagrim-tasks:deadline"; // epoch ms
const OFFERED = "offered";
const ACTIVE = "active";
const FAILED = "failed";
const MINUTE_MS = 60_000;
const MAX_STACK = 2147483647;
const GOLD = "I'd like the gold.";
/** The transcripts' other gold option: what the player says when there is no XP to choose. */
const SHOW_GOLD = "Show me the gold!";
/** Asked of the quests: { player, giver, held } (a quest that owns the giver's Talk-to sets held). */
const HELD_EVENT = "keldagrim-tasks:giver-held";
const TEACH = "Please teach me that.";
const HAS_ITEMS = "If the player has the items:";
const LACKS_ITEMS = "If the player doesn't have the items:";
const ALTERNATIVES = new Set(["Alternative to the other gold option:", "Alternative to the other xp option:"]);
const THEME_CONDITIONS = new Set(Object.values(data.themes).map((theme) => theme.condition).filter(Boolean));
/** A transcript's count blank: "[X]", "[3/4/5]", "[2-3]", "[15-20]". */
const COUNT = String.raw`\[(?:X|\d+(?:[-/]\d+)*)\]`;
const COUNTED_ITEM = new RegExp(String.raw`${COUNT} (?:\[pieces of/bars of\] )?\[(?:item|needles/[^\][]*)\]`, "g");
const COUNTED_EXAMPLE = new RegExp(String.raw`${COUNT} pieces of copper ore`, "g");

let api;
let core;
/** player -> the conversation a task variant is playing: { npcId, name, task, kind }. Never saved. */
const conversations = new WeakMap();

const roll = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
function pick(list, weight) {
  let at = Math.random() * list.reduce((sum, each) => sum + weight(each), 0);
  return list.find((each) => (at -= weight(each)) < 0) ?? list.at(-1);
}

// --- State: the giver, the task ("theme|item id|amount|minutes"), its status and deadline.

function giverOf(player) {
  return String(player.getAttribute(GIVER_ATTRIBUTE) ?? "");
}

function statusOf(player) {
  return String(player.getAttribute(STATUS_ATTRIBUTE) ?? "");
}

function taskOf(player) {
  const [themeName, id, amount, minutes] = String(player.getAttribute(TASK_ATTRIBUTE) ?? "").split("|");
  const theme = Object.hasOwn(data.themes, themeName) ? data.themes[themeName] : undefined;
  const item = theme?.items.find((each) => each.id === Number(id));
  if (!item || !(Number(amount) > 0) || !(Number(minutes) > 0)) return null;
  return { theme: themeName, item, amount: Number(amount), minutes: Number(minutes) };
}

function saveTask(player, task) {
  player.setAttribute(TASK_ATTRIBUTE, task ? `${task.theme}|${task.item.id}|${task.amount}|${task.minutes}` : "");
}

/** Whether a quest owns this giver's Talk-to now (Santiri in The Giant Dwarf, say). */
function held(player, giver) {
  const request = { player, giver, held: false };
  api.emitCustomEvent(HELD_EVENT, request);
  return request.held === true;
}

/** Wiki: a different dwarf from the previous one, the rowdy dwarf rarely; never one a quest holds. */
function drawGiver(player) {
  const previous = giverOf(player);
  const names = Object.keys(data.givers).filter((name) => name !== previous);
  const free = names.filter((name) => !held(player, name));
  player.setAttribute(GIVER_ATTRIBUTE, pick(free.length ? free : names, (name) => data.givers[name].weight));
}

/** The task is over: no task, and a new giver. */
function endTask(player) {
  saveTask(player, null);
  player.setAttribute(STATUS_ATTRIBUTE, "");
  player.setAttribute(DEADLINE_ATTRIBUTE, 0);
  drawGiver(player);
}

/** The giver keeps the task and tells the player at the next Talk-to. */
function failTask(player) {
  player.setAttribute(STATUS_ATTRIBUTE, FAILED);
  player.setAttribute(DEADLINE_ATTRIBUTE, 0);
}

/** Theme by the giver's rates, any item of it, an amount and the time it allows. */
function drawTask(name) {
  const [theme, , fewest, most] = pick(data.givers[name].themes, (entry) => entry[1]);
  const { minutes, items } = data.themes[theme];
  const amount = roll(fewest, most);
  const item = items[Math.floor(Math.random() * items.length)];
  const time = minutes.from !== undefined ? roll(minutes.from, minutes.to) : minutes.base + minutes.each * amount;
  return { theme, item, amount, minutes: time };
}

const outOfTime = (player) => {
  const deadline = Number(player.getAttribute(DEADLINE_ATTRIBUTE) ?? 0);
  return deadline > 0 && Date.now() > deadline;
};

/**
 * A task offered and left, or taken and out of time, is settled before the giver is asked; a giver a quest holds
 * gives the task up and another dwarf becomes the giver.
 */
function settle(player) {
  if (statusOf(player) === OFFERED) endTask(player);
  if (statusOf(player) === ACTIVE && outOfTime(player)) failTask(player);
  if (!Object.hasOwn(data.givers, giverOf(player))) drawGiver(player);
  else if (held(player, giverOf(player))) endTask(player);
}

const unnoted = (player, task) => player.getInventory().getAmount(task.item.id);

// --- The giver's variant on Talk-to.

function selectVariant(event) {
  const { player, npcId } = event;
  const name = event.definition?.getName?.();
  conversations.delete(player);
  const giver = Object.hasOwn(data.givers, name ?? "") ? data.givers[name] : undefined;
  if (!giver || !player) return null;
  settle(player);
  if (giverOf(player) !== name) return null;
  const status = statusOf(player);
  let task = taskOf(player);
  let kind;
  if (status === FAILED && task) {
    kind = "failed";
    endTask(player);
  } else if (status === ACTIVE && task) {
    kind = unnoted(player, task) >= task.amount ? "handIn" : "before";
  } else {
    task = drawTask(name);
    saveTask(player, task);
    player.setAttribute(STATUS_ATTRIBUTE, OFFERED);
    kind = "offer";
  }
  conversations.set(player, { npcId, name, task, kind });
  return kind === "offer" ? giver.offers[task.theme] : giver[kind];
}

/** The task conversation with this NPC, unless the event names a variant that is not a task's. */
function conversationFor(event) {
  const conversation = conversations.get(event.player);
  if (!conversation || conversation.npcId !== event.npcId) return null;
  const variant = event.playing?.variant;
  if (variant !== undefined && !String(variant).startsWith("keldagrim-tasks-")) return null;
  return conversation;
}

// --- Words: the transcripts' blanks.

function describe(task, possessive = false) {
  if (task.item.phrase) return possessive ? task.item.phrase.replace(/^(?:an?|some) /, "") : task.item.phrase;
  return `${task.amount} ${task.item.plural}`;
}

function fill(text, task) {
  return String(text)
    .replace(/\[[^\][]*\]\]? minutes/g, `${task.minutes} minutes`)
    .replace(COUNTED_ITEM, describe(task))
    .replace(COUNTED_EXAMPLE, describe(task))
    .replace(/\b5 iron pickaxes\b/g, describe(task))
    .replace(/\b(my|your) \[item\]/g, (_, owner) => `${owner} ${describe(task, true)}`)
    .replace(/\[item\]/g, describe(task))
    .replace(new RegExp(COUNT, "g"), String(task.amount));
}

function fillLine(event) {
  const conversation = conversationFor(event);
  if (!conversation || typeof event.text !== "string") return;
  event.text = fill(event.text, conversation.task);
  const payLine = data.givers[conversation.name].payLine;
  if (conversation.kind === "handIn" && payLine && event.step?.npc === payLine) {
    // An earlier line hook's own step before the pay line still runs.
    const previous = event.before;
    event.before = () => {
      previous?.();
      if (handIn(event.player, conversation, "coins")) return;
      event.player.getPacketSender().sendInterfaceRemoval();
    };
  }
}

/** Fills the reminder's option; with no XP to teach, the player asks for the gold at once ("Show me the gold!"). */
function fillMenu(notice) {
  const conversation = conversationFor(notice);
  if (!conversation || !Array.isArray(notice.options)) return;
  notice.options = notice.options.map((option) =>
    String(option.text ?? "").includes("[") ? { ...option, text: fill(option.text, conversation.task) } : option);
  if (conversation.kind === "handIn" && !conversation.task.item.xp) {
    const gold = notice.options.find((option) => option.text === SHOW_GOLD);
    if (!gold) return;
    // The transcripts mark it as an alternative, which is hidden when there is a choice.
    notice.options = [{ ...gold, condition: undefined }];
    notice.select = notice.options[0];
  }
}

function answerCondition(event) {
  const conversation = conversationFor(event);
  if (!conversation) return null;
  const { text } = event;
  const { task } = conversation;
  if (text === HAS_ITEMS) return unnoted(event.player, task) >= task.amount;
  if (text === LACKS_ITEMS) return unnoted(event.player, task) < task.amount;
  if (ALTERNATIVES.has(text)) return false;
  // The reward question: only the task's own theme, and none for a task without XP.
  if (THEME_CONDITIONS.has(text)) return text === data.themes[task.theme].condition && task.item.xp > 0;
  return null;
}

// --- Choices: accepting, declining, giving up and the reward.

function choose(event) {
  const conversation = conversationFor(event);
  if (!conversation) return;
  const { player, option } = event;
  const giver = data.givers[conversation.name];
  if (conversation.kind === "offer" && statusOf(player) === OFFERED) {
    if (giver.accept.includes(option)) {
      player.setAttribute(STATUS_ATTRIBUTE, ACTIVE);
      player.setAttribute(DEADLINE_ATTRIBUTE, Date.now() + conversation.task.minutes * MINUTE_MS);
    } else if (giver.decline.includes(option)) {
      endTask(player);
      const reroute = giver.reroute?.[option];
      if (reroute) {
        event.end = true;
        replyAs(event, reroute);
      }
    }
    return;
  }
  if (conversation.kind === "before" && giver.giveUp.includes(option) && statusOf(player) === ACTIVE) {
    endTask(player);
    return;
  }
  if (conversation.kind === "handIn" && (option === GOLD || option === SHOW_GOLD || option === TEACH)) {
    const reward = option === TEACH && conversation.task.item.xp > 0 ? "xp" : "coins";
    if (handIn(player, conversation, reward)) return;
    event.end = true;
    player.getPacketSender().sendInterfaceRemoval();
  }
}

/** The player says the chosen option and the NPC answers as another variant's option does. */
function replyAs(event, reroute) {
  const { player, npc, npcId, option } = event;
  const request = {
    player, npc, npcId, variant: reroute.variant, exact: true, handled: false,
    select: (steps) => {
      const body = steps.find((step) => step.type === "choice")?.options
        ?.find((each) => each.text === reroute.option)?.steps ?? [];
      return [{ player: option }, ...(typeof body[0]?.player === "string" ? body.slice(1) : body)];
    },
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (!request.handled) player.getPacketSender().sendInterfaceRemoval();
}

/**
 * Atomic: the time and the items are checked again and the reward is rolled and checked before anything is taken;
 * then the items go, the reward is paid and a new giver is drawn. False when nothing was handed in.
 */
function handIn(player, conversation, reward) {
  const task = taskOf(player);
  const { task: asked } = conversation;
  if (statusOf(player) !== ACTIVE || giverOf(player) !== conversation.name || !task
    || task.item.id !== asked.item.id || task.amount !== asked.amount) return false;
  if (outOfTime(player)) {
    failTask(player);
    return false;
  }
  const inventory = player.getInventory();
  if (inventory.getAmount(task.item.id) < task.amount) return false;
  // The items stay when none of the theme's skills can take the experience (::lockxp, a world mode, the cap).
  if (reward !== "coins" && !data.themes[task.theme].skills.some((skill) =>
    player.getSkillManager().canGainExperience(core.Skill[skill], task.item.xp * task.amount))) {
    player.sendMessage("You cannot gain experience in those skills right now.");
    return false;
  }
  const { COINS } = core.ItemIdentifiers;
  let coins = 0;
  if (reward === "coins") {
    const range = task.item.phrase ? data.givers[conversation.name].wackyCoins : task.item.coins;
    coins = task.item.phrase ? roll(...range) : roll(...range) * task.amount;
    const held = inventory.getAmount(COINS);
    const freed = core.ItemDefinition.forId(task.item.id).isStackable()
      ? (inventory.getAmount(task.item.id) === task.amount ? 1 : 0) : task.amount;
    if (held + coins > MAX_STACK || (held === 0 && inventory.getFreeSlots() + freed < 1)) {
      player.sendMessage("You don't have enough inventory space.");
      return false;
    }
  }
  inventory.deleteNumber(task.item.id, task.amount);
  if (coins > 0) inventory.add(new core.Item(COINS, coins));
  else {
    for (const skill of data.themes[task.theme].skills) {
      player.getSkillManager().addExperience(core.Skill[skill], task.item.xp * task.amount);
    }
  }
  endTask(player);
  return true;
}

// --- Logout, login and the agent clock.

/** Wiki: logging out fails the task; an offer not yet taken counts as left. */
function failOnLeave({ player }) {
  if (!player) return;
  if (statusOf(player) === OFFERED) endTask(player);
  else if (statusOf(player) === ACTIVE) failTask(player);
  conversations.delete(player);
}

function advanceTime(event) {
  const { player, ms } = event;
  if (!player || !Number.isFinite(ms) || ms <= 0 || statusOf(player) !== ACTIVE) return;
  const deadline = Number(player.getAttribute(DEADLINE_ATTRIBUTE) ?? 0);
  if (deadline <= 0) return;
  player.setAttribute(DEADLINE_ATTRIBUTE, Math.max(1, deadline - ms));
  event.handledBy?.push?.("KeldagrimTasks");
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.persistAttribute(GIVER_ATTRIBUTE, "");
  api.persistAttribute(TASK_ATTRIBUTE, "");
  api.persistAttribute(STATUS_ATTRIBUTE, "");
  api.persistAttribute(DEADLINE_ATTRIBUTE, 0);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", fillLine);
  api.onCustomEvent("npc-dialogue:menu", fillMenu);
  api.onCustomEvent("npc-dialogue:choice", choose);
  api.onCustomEvent("agent:advance-time", advanceTime);
  api.onPlayerLogout(failOnLeave);
  api.onPlayerLogin(failOnLeave);
}

module.exports = { attach, data, fill, taskOf, GIVER_ATTRIBUTE, TASK_ATTRIBUTE, STATUS_ATTRIBUTE, DEADLINE_ATTRIBUTE };
