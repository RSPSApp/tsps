"use strict";

/**
 * Advisor Ghrim's side of the kingdom (Wiki transcript; Throne of Miscellania and Royal Trouble
 * pick which page plays):
 * - "How is the Kingdom faring?" reports the approval rating, offers the collection when the
 *   subjects have gathered anything, refuses while the bank lacks the space ("you will need
 *   [amount] more free spaces"), and opens the kingdom interface.
 * - The Collect option collects straight away.
 * - Before Royal Trouble, the transcript's "(Continues in / See After Royal Trouble section)"
 *   markers play that section's lines.
 * Resources go to the bank, as in OSRS; nothing is collected (and nothing lost) without room. An Ultimate Ironman, who has
 * no bank, collects none (Wiki, Ultimate Ironman Mode): Ghrim talks as with nothing gathered.
 *
 * Wiki: https://oldschool.runescape.wiki/w/Transcript:Advisor_Ghrim,
 * https://oldschool.runescape.wiki/w/Advisor_Ghrim
 */

const Common = require("./Common.ManagingMiscellania");
const Interface = require("./Interface.ManagingMiscellania");
const { CONTACT_SELECTED, CONTACTS, answerContact } = require("../../interface/npccontact/Contacts.NpcContact");
const { stillTalking } = require("../../npcs/StillTalking");
const awardClue = require("../../treasuretrails/Award.ClueCapacity");

const PAGE = "Advisor Ghrim";
const AFTER_ROYAL_TROUBLE = "standard-dialogue-after-completing-royal-trouble";
/** Transcript step anchors (npc-dialogues.json, Advisor Ghrim). */
const COND = { nothingToCollect: "XLIotr", bankFull: "yRsN6h", bankHasRoom: "O7CPft", lacksBook: "2bJa5p" };
const ACTION = {
  continuesFaring: "Cv2DrM", seeManage: "a5Xk0V", resourcesCollected: "gppDQ5", nothingCollectedManage: "749o3v",
};
const MANAGE_TARGET = "Managing Miscellania";
/** With nothing to collect, Ghrim still says this before the kingdom interface opens. */
const DISTRIBUTING_EFFORT = [
  { npc: "This is how your subjects are distributing their effort." },
  { type: "action", action: "open_interface", target: MANAGE_TARGET },
];
/** "Your subjects are content", which the page before Royal Trouble has already answered. */
const ENGAGED_GREETINGS = new Set(["4K1i6T", "bPoNQE"]);
const BEFORE_ROYAL_TROUBLE = "standard-dialogue-before-royal-trouble";
/** Royal Trouble's own Ghrim page lists these two questions without their answers. */
const KINGDOM_QUESTIONS = new Set(["How is the Kingdom faring?", "How do I manage the kingdom?"]);

const isGhrim = (definition) => definition?.getName?.() === PAGE || definition?.name === PAGE;

/** The gathered resources for the current points, kept until collected (one roll per collection). */
const pending = new Map();

/** What the roll depends on: the points, the workers and every choice. */
function rollKey(kingdom) {
  const { points, workers, cooked, flax, hardwoodType } = kingdom;
  return JSON.stringify({ points, workers, cooked, flax, hardwoodType });
}

function pendingFor(player, kingdom) {
  const key = rollKey(kingdom);
  const held = pending.get(player);
  if (held && held.key === key) return held.items;
  const items = Common.gather(kingdom, Math.random, Common.rules(player).outputMultiplier);
  pending.set(player, { key, items });
  return items;
}

function onLogout({ player }) {
  pending.delete(player);
}

/** Bank slots the collection needs beyond what the bank has free, and the stacks too near their limit to take their share. */
function shortage(player, collected) {
  const { Bank, Item } = Common.getCore();
  let needed = 0;
  const capped = [];
  // The tabs share one capacity, so the main tab's free slots are the bank's.
  const free = player.getBank(0).getFreeSlots();
  for (const [key, count] of collected) {
    const itemId = key === "clue" ? clueItemId(player) : key;
    if (itemId == null) continue;
    const bank = player.getBank(Bank.getTabForItem(player, itemId));
    if (!bank.contains(itemId)) needed++;
    else if (bank.getAddableAmount(new Item(itemId, count)) < count) capped.push(itemId);
  }
  return { slots: Math.max(0, needed - free), capped };
}

/** What keeps the collection out of the bank, in Ghrim's sentence "you will need ... in your bank"; null when it fits. */
function spaceShort(player, collected) {
  const { slots, capped } = shortage(player, collected);
  const parts = [];
  if (slots > 0) parts.push(`${slots} more free space${slots === 1 ? "" : "s"}`);
  // Ours: more free space doesn't help a stack at its limit.
  if (capped.length > 0) {
    const names = capped.map((id) => Common.getCore().ItemDefinition.forId(id).getName().toLowerCase());
    parts.push(`${names.length === 1 ? "a smaller stack" : "smaller stacks"} of ${names.join(", ").replace(/, ([^,]*)$/, " and $1")}`);
  }
  return parts.length > 0 ? parts.join(" and ") : null;
}

/**
 * Whether content keeps them out of the bank (an Ultimate Ironman), which also tells them. The delivery only puts
 * things in, as a deposit box does: no Bank PIN is asked.
 */
const bankRefused = (player) => Common.getApi().emitCanBank?.(player, "deposit-box") === false;

function isUltimate(player) {
  const query = { player, mode: "none" };
  Common.getApi().emitCustomEvent("ironman:mode", query);
  return query.mode === "ultimate";
}

function hasNothing(player) {
  const kingdom = Common.catchUp(player);
  return !kingdom || kingdom.points <= 0;
}

/** Delivers to the bank and empties the store. False when it won't fit (nothing moves). */
function collect(player) {
  const kingdom = Common.catchUp(player);
  if (!kingdom || kingdom.points <= 0) return false;
  const collected = pendingFor(player, kingdom);
  if (spaceShort(player, collected) !== null) return false;
  const { Bank, Item } = Common.getCore();
  const lines = [];
  for (const [key, count] of collected) {
    if (key === "clue") {
      // The first clue past the cap ends them: one warning for a collection (ours).
      for (let i = 0; i < count; i++) if (!deliverClue(player)) break;
      continue;
    }
    player.getBank(Bank.getTabForItem(player, key)).add(new Item(key, count), false);
    lines.push(`${count.toLocaleString("en-GB")} x ${Common.getCore().ItemDefinition.forId(key).getName()}`);
  }
  kingdom.points = 0;
  Common.save(player, kingdom);
  player.getPacketSender().sendVarbit(Common.varbits().resourceTotal, 0);
  pending.delete(player);
  player.sendMessage("Your subjects have delivered their resources to your bank.");
  // "miscellania:collected" { player, approval }: the collection and its approval percentage,
  // for a league's "Collect Miscellania Resources at Full Approval".
  Common.getApi().emitCustomEvent("miscellania:collected", { player, approval: Common.approvalPercent(Common.favour(player)) });
  for (const line of lines) player.sendMessage(line);
  return true;
}

/** The easy clue the player would get now, for the space it needs: null, without a warning, past the clue system's cap. */
function clueItemId(player) {
  const api = Common.getApi();
  const can = { player, tier: "easy", allowed: null };
  api.emitCustomEvent("treasure-trails:can-receive", can);
  if (can.allowed !== true) return null;
  const clue = { player, itemId: Common.items().TRAIL_CLUE_EASY_SIMPLE001, box: false };
  api.emitCustomEvent("treasure-trails:clue-item", clue);
  return clue.itemId;
}

/** An easy clue goes through the clue system's own capacity, warning and scroll-box rules. False past the cap. */
function deliverClue(player) {
  const itemId = awardClue(Common.getApi(), player, "easy", Common.items().TRAIL_CLUE_EASY_SIMPLE001);
  if (itemId === null) return false;
  const { Bank, Item } = Common.getCore();
  const bank = player.getBank(Bank.getTabForItem(player, itemId));
  const item = new Item(itemId, 1);
  if (bank.getAddableAmount(item) >= 1) bank.add(item, false);
  return true;
}

// --- Dialogue

function onDialogueCondition(event) {
  if (!isGhrim(event.definition) && event.npcId !== undefined && !isGhrimId(event.npcId)) return null;
  switch (event.stepId) {
    // His book can't be had by NPC Contact (Wiki: Advisor Ghrim), so he doesn't offer it there.
    case COND.lacksBook: return event.npc === null ? false : null;
    // hasNothing first: it pays the owed days, and the rating he gives next counts them.
    case COND.nothingToCollect: return hasNothing(event.player) || isUltimate(event.player);
    case COND.bankFull: return !isUltimate(event.player) && shortFor(event.player) !== null;
    case COND.bankHasRoom: return isUltimate(event.player) || shortFor(event.player) === null;
    default: return null;
  }
}

function shortFor(player) {
  const kingdom = Common.catchUp(player);
  return kingdom ? spaceShort(player, pendingFor(player, kingdom)) : null;
}

function isGhrimId(npcId) {
  return Common.getCore().NpcDefinition?.forId?.(npcId)?.getName?.() === PAGE;
}

/** "[number]%" is the approval rating; "[amount] more free space[s]" the bank shortfall. */
function onDialogueLine(request) {
  if (typeof request.text !== "string" || !isGhrimId(request.npcId)) return;
  if (request.text.includes("approval rating is [number]%")) {
    request.text = request.text.replace("[number]", String(Common.approvalPercent(Common.favour(request.player))));
  }
  if (request.text.includes("[amount] more free space[s]")) {
    request.text = request.text.replace("[amount] more free space[s]", shortFor(request.player) ?? "0 more free spaces");
  }
}

/** One of the after-Royal-Trouble page's three questions (from the transcript export). */
function afterRoyalTroubleOption(index) {
  const page = require("../../../data/definitions/npc-dialogues.json")[PAGE];
  const steps = page?.variants?.[AFTER_ROYAL_TROUBLE] ?? [];
  const choice = steps.find((step) => step.type === "choice");
  return choice?.options?.[index]?.steps ?? [];
}

function onDialogueAction(request) {
  if (!isGhrimId(request.npcId) || !Common.ruler(request.player)) return;
  if (request.stepId === ACTION.continuesFaring) {
    request.handled = true;
    // Its first line is the question the player has just asked.
    request.steps = afterRoyalTroubleOption(0).slice(1).filter((step) => !ENGAGED_GREETINGS.has(step.id));
  } else if (request.stepId === ACTION.seeManage) {
    request.handled = true;
    request.steps = afterRoyalTroubleOption(1);
  } else if (request.stepId === ACTION.nothingCollectedManage) {
    request.handled = true;
    request.steps = DISTRIBUTING_EFFORT;
  } else if (request.stepId === ACTION.resourcesCollected) {
    request.handled = true;
    if (!stillTalking(request.player, request.npc)) request.end = true;
    else if (!bankRefused(request.player)) collect(request.player);
  } else if (!request.handled && request.action === "open_interface" && request.target === MANAGE_TARGET) {
    request.handled = true;
    if (!stillTalking(request.player, request.npc)) request.end = true;
    else Interface.open(request.player, request.npc === null);
  }
}

/**
 * Royal Trouble's start page (before that quest) offers the kingdom questions with no steps, so
 * picking one ends the chat; once it has, Ghrim answers from his own page's same question.
 */
function onDialogueChoice({ player, npc, npcId, option }) {
  if (!KINGDOM_QUESTIONS.has(option) || !isGhrimId(npcId) || !Common.ruler(player)) return;
  const { Task, TaskManager } = Common.getCore();
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, player, false);
    }

    execute() {
      this.stop();
      if (player.getDialogueManager?.().isActive?.()) return;
      answerKingdomQuestion(player, npc, npcId, option);
    }
  })());
}

const pageVariant = (player) => ({ page: PAGE, variant: Common.royalTrouble(player) ? AFTER_ROYAL_TROUBLE : BEFORE_ROYAL_TROUBLE });

/**
 * By NPC Contact (docs/npc-contact.md): his greeting, then his page's two questions about the kingdom. His last line is the
 * RuneScape Wiki's Transcript:NPC_Contact, as the Old School one stops at the option.
 */
function contacted({ player, near }) {
  const greeting = [
    { player: "Good day Ghrim!" },
    { npc: "What? Who is this?" },
    { player: "Aha, you've gone crazy, Ghrim. I am your alternate personality... Ghrom!" },
  ];
  if (near) return { steps: [...greeting, { npc: "Very amusing, Your Royal Highness. I can see you talking." }, { player: "Oops." }] };
  return {
    variant: pageVariant(player),
    select(steps) {
      const { options } = steps.find((step) => step.type === "choice");
      return [
        ...greeting,
        { npc: "...Is that you, Your Royal Highness?" },
        { player: "Er... yes, it is. I'm using magic to communicate with you." },
        { npc: "Very amusing, Your Royal Highness. How can I help you?" },
        { type: "choice", options: [
          ...options.filter(({ text }) => KINGDOM_QUESTIONS.has(text)),
          { text: "That's all, thanks.", steps: [
            { player: "That's all, thanks." },
            { npc: "Very well, your Royal Highness. If you have any further problems, please talk to me in person." },
          ] },
        ] },
      ];
    },
  };
}

function answerKingdomQuestion(player, npc, npcId, option) {
  const select = (steps) => steps.find((step) => step.type === "choice")
    ?.options?.find((entry) => entry.text === option)?.steps ?? [];
  Common.getApi().emitCustomEvent("npc-dialogue:start", {
    player, npc, npcId, variant: pageVariant(player), select, handled: false,
  });
}

/** Collect: straight to the bank, or Ghrim's line about the space. */
function collectOption({ player }) {
  if (!Common.ruler(player)) return false;
  if (bankRefused(player)) return true;
  if (hasNothing(player)) {
    player.sendMessage("Your subjects have not yet collected anything.");
    return true;
  }
  const short = shortFor(player);
  if (short !== null) {
    player.sendMessage(`You will need ${short} in your bank to hold all the items your subjects have collected.`);
    return true;
  }
  collect(player);
  return true;
}

/**
 * "miscellania:collect" and "miscellania:check": Ghrim's collection, and the kingdom's approval and
 * coffers, asked from elsewhere (content that manages the kingdom remotely, a league relic's item).
 * The check's wording is ours.
 */
function collectRequest(request) {
  if (!request?.player || request.handled) return;
  request.handled = collectOption({ player: request.player }) === true;
}

function checkRequest(request) {
  if (!request?.player || request.handled) return;
  const kingdom = Common.catchUp(request.player);
  if (!kingdom) return;
  request.handled = true;
  request.player.sendMessage(`Your kingdom's approval rating is ${Common.approvalPercent(Common.favour(request.player))}%`
    + ` and its coffers hold ${kingdom.coffer.toLocaleString("en-GB")} coins.`);
}

module.exports = function registerGhrim(api) {
  Common.bind(api);
  api.onNpcDialogueCondition(onDialogueCondition);
  api.onCustomEvent("npc-dialogue:line", onDialogueLine);
  api.onCustomEvent("npc-dialogue:action", onDialogueAction);
  api.onCustomEvent("npc-dialogue:choice", onDialogueChoice);
  api.onNpcInteraction(PAGE, { Collect: collectOption });
  api.onCustomEvent(CONTACT_SELECTED, answerContact.bind(null, api, CONTACTS.ADVISOR_GHRIM, contacted));
  api.onCustomEvent("miscellania:collect", collectRequest);
  api.onCustomEvent("miscellania:check", checkRequest);
  api.onPlayerLogout(onLogout);
};

module.exports._test = { COND, ACTION, pending, pendingFor, spaceShort, collect, onDialogueCondition, onDialogueLine, onDialogueAction, onDialogueChoice, answerKingdomQuestion, collectOption, collectRequest, checkRequest };
