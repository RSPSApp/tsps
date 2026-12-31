"use strict";

/**
 * Elnock Inquisitor's "Can I buy a few impling jars?": 2,000 coins a jar, up to ten a day
 * (https://oldschool.runescape.wiki/w/Elnock_Inquisitor). The conversation is his transcript's; this
 * unit answers its number prompt and conditions, fills in its blanks and makes the sale.
 *
 * rsprox database 1104 (rev 237, ticks 685-699): the two opening lines, the count prompt
 * "How many jars would you like to purchase? (1 - 10)", the line with the total, the menu
 * "Purchase 10 impling jars for 20,000 coins?", and on Yes with too little room the game message
 * "You don't have enough inventory space to do that." and no more chat. The prompt, the total line and
 * the menu each come a tick after the click or number before them. No capture shows a sale going
 * through, so what he says then is the Wiki transcript's.
 */
const Talk = require("./Talk.ImpetuousImpulses");
const JarGenerator = require("./JarGenerator.ImpetuousImpulses");
const { startTranscript } = require("../../quests/QuestRuntime");

const ELNOCK_NPC_ID = 5734;
const PAGE = "Elnock Inquisitor";
const AFTER_LEARNING = "standard-dialogue-after-learning-how-to-catch-implings-from-elnock";
const BUY_OPTION = "Can I buy a few impling jars?";

const PRICE = 2000;
const DAILY_LIMIT = 10;
/** Persisted: { day: "YYYY-MM-DD" (UTC), count } of jars bought that day. */
const BOUGHT_ATTRIBUTE = "impetuous-impulses:jars-bought";

/** Transcript step ids: the number prompt and the "(Continues from input prompt above.)" after too many. */
const INPUT_STEP = "nXXs7J";
const ASK_AGAIN_STEP = "HFK9OP";
const SOLD_OUT_TODAY_CONDITION = "_D5iJJ";
/** "If the player doesn't have enough coins on them", before the prompt: not even one jar's worth. */
const NO_COINS_ON_THEM_CONDITION = "U0X7HU";
const NONE_CONDITION = "53Ut-5";
const SOME_CONDITION = "RAupkr";
const TOO_MANY_CONDITION = "gY5Fr3";
const NO_COINS_CONDITION = "HTtzLX";
const PAID_CONDITION = "S43wnV";
const BOUGHT_THE_LAST_CONDITION = "P-dOXi";

const TOTAL_LINE = "So you would like to purchase [number] [jar/jars], costing you a total of [number] coins. " +
  "Is that correct?";
const NO_COINS_LINE = "You don't seem to have brought enough coins, please come back with [number] coins " +
  "if you'd like to buy the jars.";
const TOO_MANY_LINE = "That's too many, I can let you purchase a maximum of [number] jars for a total of " +
  "[number] coins today.";
const NO_ROOM_MESSAGE = "You don't have enough inventory space to do that.";

/** What each player asked for, whether the confirmation is on screen, and how their "Yes" went. */
const orders = new WeakMap();
let core;
let api;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function order(player) {
  let current = orders.get(player);
  if (!current) orders.set(player, current = { quantity: 0, confirming: false, outcome: null });
  return current;
}

const today = () => new Date().toISOString().slice(0, 10);

function boughtToday(player) {
  const state = player.getAttribute(BOUGHT_ATTRIBUTE);
  if (state == null) return 0;
  // Only a valid earlier record resets the allowance. Corrupt data cannot authorize payment.
  const { day, count } = state;
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return DAILY_LIMIT;
  const date = new Date(day);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return DAILY_LIMIT;
  const now = today();
  if (day < now) return 0;
  if (day > now || (typeof count !== "number" && typeof count !== "string")
      || (typeof count === "string" && !count.trim())) return DAILY_LIMIT;
  const value = Number(count);
  return Number.isSafeInteger(value) && value >= 0 && value <= DAILY_LIMIT ? value : DAILY_LIMIT;
}

const remaining = (player) => Math.max(0, DAILY_LIMIT - boughtToday(player));
const coins = (amount) => amount.toLocaleString("en-US");
const jars = (amount) => (amount === 1 ? "jar" : "jars");

/** Runs `then` a tick later, unless the chat that is waiting has been closed or replaced by then. */
function nextTick(player, then) {
  const manager = player.getDialogueManager();
  const waiting = manager.getCurrent();
  const talk = Talk.active.get(player);
  core.TaskManager.submit(new core.CountdownTask(player, 1, () => {
    if (waiting && manager.getCurrent() === waiting && (!talk || Talk.valid(player, talk))) then();
  }));
}

/** The chatbox count prompt; 0 is an answer he has a line for. */
function askQuantity(player, then) {
  const talk = Talk.active.get(player);
  const prompt = {
    acceptsZero: true,
    execute: (amount) => {
      if (talk) {
        if (talk.prompt !== prompt || player.getEnteredAmountAction() !== prompt || !Talk.valid(player, talk)) return;
        talk.prompt = null;
        talk.advance = true;
      }
      Object.assign(order(player), { quantity: Math.max(0, Math.floor(Number(amount) || 0)), outcome: null });
      nextTick(player, then);
    },
  };
  player.setEnteredAmountAction(prompt);
  player.getPacketSender().sendEnterAmountPrompt(
    `How many jars would you like to purchase? (1 - ${remaining(player)})`);
  if (talk) Object.assign(talk, { prompt, windows: player.getPacketSender().getInterruptibleInterfaceOpens() });
}

/** The transcript from just after its number prompt, to judge a second answer. */
function afterPrompt(steps) {
  for (const step of steps ?? []) {
    for (const option of step.options ?? []) {
      const index = option.text === BUY_OPTION ? option.steps?.findIndex((entry) => entry.id === INPUT_STEP) : -1;
      if (index >= 0) return option.steps.slice(index + 1);
      const found = afterPrompt(option.steps);
      if (found) return found;
    }
  }
  return null;
}

/** The prompt a tick after the click that asks for it. */
const promptNextTick = (player, then) => nextTick(player, () => askQuantity(player, then));

function askAgain(player, npcId, npc) {
  promptNextTick(player, () => Talk.active.has(player)
    ? Talk.play({ player, npcId, npc }, AFTER_LEARNING, afterPrompt)
    : startTranscript(api, player, npcId, PAGE, AFTER_LEARNING, afterPrompt, npc));
}

function dialogueAction(event) {
  if (event.npcId !== ELNOCK_NPC_ID) return;
  const { player, stepId } = event;
  if (stepId === INPUT_STEP) event.wait = (resume) => promptNextTick(player, resume);
  else if (stepId === ASK_AGAIN_STEP) event.wait = () => askAgain(player, event.npcId, event.npc);
  else return;
  event.handled = true;
}

function dialogueCondition({ player, npcId, stepId }) {
  if (npcId !== ELNOCK_NPC_ID) return null;
  switch (stepId) {
    case SOLD_OUT_TODAY_CONDITION: return remaining(player) === 0;
    case NO_COINS_ON_THEM_CONDITION: return player.getInventory().getAmount(core.ItemIdentifiers.COINS) < PRICE;
    case NONE_CONDITION: return order(player).quantity === 0;
    case SOME_CONDITION: return order(player).quantity >= 1 && order(player).quantity <= remaining(player);
    case TOO_MANY_CONDITION: return order(player).quantity > remaining(player);
    case NO_COINS_CONDITION: return order(player).outcome === "no-coins";
    case PAID_CONDITION: return order(player).outcome === "paid";
    case BOUGHT_THE_LAST_CONDITION: return order(player).outcome === "bought-the-last";
    default: return null;
  }
}

/** Fills in the transcript's "[number]" blanks. */
function dialogueLine(request) {
  if (request.npcId !== ELNOCK_NPC_ID) return;
  const { player } = request;
  const { quantity } = order(player);
  if (request.text === TOTAL_LINE) {
    request.pauseTicks = 1; // The Yes/No comes a tick after this line's Continue.
    request.text = `So you would like to purchase ${quantity} ${jars(quantity)}, costing you a total of ` +
      `${coins(quantity * PRICE)} coins. Is that correct?`;
  } else if (request.text === NO_COINS_LINE) {
    request.text = NO_COINS_LINE.replace("[number]", coins(quantity * PRICE));
  } else if (request.text === TOO_MANY_LINE) {
    const left = remaining(player);
    request.text = TOO_MANY_LINE.replace("[number]", String(left)).replace("[number]", coins(left * PRICE));
  }
}

/** The one menu of his whose "Yes" leads to the coin check. */
const isPurchaseMenu = (options) =>
  (options ?? []).some((option) => option.steps?.some((step) => step.id === NO_COINS_CONDITION));

/** Titles the Yes/No as captured; the export leaves it unnamed. */
function dialogueMenu(notice) {
  if (notice.npcId !== ELNOCK_NPC_ID) return;
  const current = order(notice.player);
  current.confirming = isPurchaseMenu(notice.options);
  if (!current.confirming) return;
  const { quantity } = current;
  const items = notice.player.getInventory().getItems();
  current.slot = items.findIndex(item => item?.getId() === core.ItemIdentifiers.COINS);
  current.coins = items[current.slot];
  notice.prompt = `Purchase ${quantity} impling ${jars(quantity)} for ${coins(quantity * PRICE)} coins?`;
}

/**
 * "Yes": takes the coins and hands over the jars, and records which of his answers follows. Returns
 * false when there is no room, which ends the talk with the game message.
 */
function buy(player) {
  if (player.isLeavingWorld?.()) return false;
  const current = order(player);
  const { quantity } = current;
  const left = remaining(player);
  if (quantity < 1 || quantity > left) return false;
  const inventory = player.getInventory();
  const cost = quantity * PRICE;
  const held = inventory.getAmount(core.ItemIdentifiers.COINS);
  if (held < cost) {
    current.outcome = "no-coins";
    return true;
  }
  const items = inventory.getItems();
  if (items[current.slot] !== current.coins || current.coins?.getId() !== core.ItemIdentifiers.COINS
      || current.coins.getAmount() !== held || JarGenerator.restricted(current.coins)
      || items.some((item, slot) => slot !== current.slot && item?.getId() === core.ItemIdentifiers.COINS)) return false;
  // Jars do not stack; spending the last coin frees the coins' own slot.
  if (inventory.getFreeSlots() + (held === cost ? 1 : 0) < quantity) {
    player.sendMessage(NO_ROOM_MESSAGE);
    return false;
  }
  inventory.deleteAtSlot(current.slot, cost, false);
  inventory.adds(core.ItemIdentifiers.IMPLING_JAR, quantity);
  inventory.refreshItems();
  player.setAttribute(BOUGHT_ATTRIBUTE, { day: today(), count: boughtToday(player) + quantity });
  current.outcome = quantity === left ? "bought-the-last" : "paid";
  return true;
}

function dialogueChoice(choice) {
  if (choice.npcId !== ELNOCK_NPC_ID) return;
  const { player } = choice;
  const current = order(player);
  if (!current.confirming || choice.option !== "Yes") return;
  current.confirming = false;
  if (buy(player)) return;
  player.getPacketSender().sendInterfaceRemoval();
  choice.end = true;
}

function registerJarSales(pluginApi) {
  init(pluginApi);
  pluginApi.persistAttribute(BOUGHT_ATTRIBUTE, null);
  pluginApi.onNpcDialogueCondition(dialogueCondition);
  pluginApi.onCustomEvent("npc-dialogue:action", dialogueAction);
  pluginApi.onCustomEvent("npc-dialogue:line", dialogueLine);
  pluginApi.onCustomEvent("npc-dialogue:menu", dialogueMenu);
  pluginApi.onCustomEvent("npc-dialogue:choice", dialogueChoice);
}

module.exports = registerJarSales;
Object.assign(module.exports, {
  init,
  _test: {
    init, buy, order, remaining, boughtToday, afterPrompt, dialogueAction, dialogueCondition,
    dialogueLine, dialogueMenu, dialogueChoice, askQuantity,
    ELNOCK_NPC_ID, PAGE, AFTER_LEARNING, BUY_OPTION, PRICE, DAILY_LIMIT, BOUGHT_ATTRIBUTE,
    INPUT_STEP, ASK_AGAIN_STEP, NO_ROOM_MESSAGE,
    CONDITIONS: {
      SOLD_OUT_TODAY_CONDITION, NO_COINS_ON_THEM_CONDITION, NONE_CONDITION, SOME_CONDITION, TOO_MANY_CONDITION, NO_COINS_CONDITION,
      PAID_CONDITION, BOUGHT_THE_LAST_CONDITION,
    },
    LINES: { TOTAL_LINE, NO_COINS_LINE, TOO_MANY_LINE },
  },
});
