"use strict";

/**
 * Gnome Restaurant, the Aluft Aloft food delivery minigame
 * (https://oldschool.runescape.wiki/w/Gnome_Restaurant).
 *
 * Gianne jnr. hands out an easy (6 minutes, coins tip) or hard (11 minutes, item tip) order:
 * a random gnome dish or cocktail and a random customer, plus an Aluft Aloft box carrying the
 * details. The dish is handed over by talking or item-on-NPC (Delivery.GnomeRestaurant.js) within the
 * limit; the box must be held. Confirming refusal locks hard orders for 5:30 (Wiki mechanics);
 * easy orders retain the transcript's five-minute wait. 12 credits earn a reward token. Only
 * one order at a time; logout, death and
 * disconnection abandon it with no reward.
 *
 * Aluft Gianne snr. and Blurberry provide the tutorial recommendations before orders.
 */

const DATA = require("./data/gnome-restaurant-orders.json");
const Tutorial = require("./Tutorial.GnomeRestaurant");

const GIANNE_NAME = "Gianne jnr.";
const BOX_NAME = "Aluft Aloft box";
const TIER_EASY = "easy";
const TIER_HARD = "hard";
const MIN_COOKING = 29;
const EASY_LOCKOUT_MS = 300_000;
const HARD_LOCKOUT_MS = 330_000;
const CREDITS_PER_TOKEN = 12;
// Allow a short walk up to an interaction during the courier's three ticks.
const COURIER_REACH = 3;
const MAX_CREDITS = 120;
/** The token stores up to 120 credits: ten food items, one per 12 credits (Wiki). */
const MAX_TOKEN_ITEMS = 10;
const ORDER_LINE = "You have made your order, please be patient while the gnome finds you.";
const TIMEOUT_LINE = "Your food order has timed out. Make sure you're somewhere it can be delivered!";
const TOKEN_SPACE_LINE = "You need a free inventory space to carry your reward token.";
const TOKEN_GRANT_LINE = "You have earned a reward token.";
const FOOD_LINE = (name) => `Here you go ${name}, your food delivery - still warm!`;
const CREDIT_FIELD = 2480;
const CREDITS_ATTRIBUTE = "gnome-restaurant:credits";
const LOCKOUTS_ATTRIBUTE = "gnome-restaurant:lockouts";
/** Completed deliveries, by tier: the collection log's two Gnome Restaurant lines (cache script 2735). */
const DELIVERIES_ATTRIBUTE = {
  [TIER_EASY]: "gnome-restaurant:easy-deliveries",
  [TIER_HARD]: "gnome-restaurant:hard-deliveries",
};
const MS_PER_MINUTE = 60_000;
const WARNING_TICKS = 100;
const CHAT_TARGET = (162 << 16) | 568;
const TOO_LATE = "Your delivery is too late! Go back to Aluft jnr. to get another order. You discard your delivery box as you don't need it any more.";

/** The answer to whether the box shall tell where the customer is. */
const NO_DETAILS = "No.";
const ALREADY_LINE = "You already have a delivery on the go. Check your Aluft Aloft box if you've forgotten the details.";
const REFUSAL_LINE = "I'm afraid you don't have the required cooking experience for this job. If you want to work for me you'll have to train up to level 29 Cooking.";
const TRAINING_LINE = "First of all you will need some basic Gnome Cooking and Cocktail making training. Go and talk to my Father, Aluft Gianne snr. and Blurberry, if you haven't already, and they'll tell you what you need to do.";
const NO_ORDERS_LINE = "I'm afraid I have no orders for you at the moment - come back in";
const OFFER_TITLE = "Do you want to take on an easy or a hard delivery?";
const TAKE_TITLE = "Take this order?";
const EASY_OPTION = "I think I'll warm up with an easy one.";
const HARD_OPTION = "The edge of the world is no limit for Aluft Aloft Food Deliveries!";
const REMINDER = "I could do with a reminder of how this game works.";
const Talk = require("./Talk.GnomeRestaurant");
const transcript = require("../../../data/definitions/npc-dialogues.json")[GIANNE_NAME].variants;
const SELECT = "Select an option";
const READY = "I'm ready to take an order now...";
const HAPPY = 567, HAPPY_TWO = 568, HAPPY_THREE = 569, HAPPY_FOUR = 570, QUIZ = 554;
const START_MINUTE = 836, ACTIVE = 2478, LIMIT = 2479, DISH = 2483, CUSTOMER = 2484, PLAYED = 2487;
// Only the four assignments seen on world 516 have known client indices.
const customers = new Map([["Rometti", 6], ["Dalila", 20], ["Meegle", 13], ["Froono", 16]]);
const dishes = new Map([["Toad batta", 10], ["Fruit batta", 9], ["Short green guy", 8]]);
const TAKE_EASY = "Easy-peasy! I'll get started.";
const TAKE_HARD = "Easy-peasy! I'm on the job.";
const DECLINE_OPTION = "I don't think I can complete this one.";
const DECLINE_HARD_OPTION = "I won't be able to do this order.";
const REFUSE_TITLE = "Do you want to refuse this order";
const TAKE_AFTER_WARNING = "I'll take this order then!";
const CONFIRM_REFUSAL = "Yes I'm sure.";
const START_LINE = "You'd better get a move on then. The clock is already running!";
const START_HARD_LINE = "You'd better get started, you have a long way to go...";

let api;
let core;
let BOX_ID;
let TOKEN_ID;
/** Cache script 2735 reads these two varbits for the Gnome Restaurant page, not the generic counts. */
const MAX_DISPLAY_DELIVERIES = 65535;
const HARD_DELIVERIES_VARBIT = 11961; // collection_aluft_hard_deliveries, varp 838 bits 16-31
const EASY_DELIVERIES_VARBIT = 11960; // collection_aluft_easy_deliveries, varp 838 bits 0-15

/** player -> { tier, itemId, itemName, npcName, deadline } */
const sessions = new Map();

function init(pluginApi) {
  Talk.init(pluginApi);
  api = pluginApi;
  core = pluginApi.core;
  BOX_ID = core.ItemIdentifiers.ALUFT_ALOFT_BOX;
  TOKEN_ID = core.ItemIdentifiers.REWARD_TOKEN_4;
}

// --- State helpers

function sessionOf(player) {
  return sessions.get(player);
}

function boxId() {
  return BOX_ID;
}

function cookingLevel(player) {
  return player.getSkillManager().getCurrentLevel(core.Skill.COOKING);
}

function creditsOf(player) {
  const value = player.getAttribute(CREDITS_ATTRIBUTE);
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_CREDITS ? value : 0;
}

/** One token at a time, whether it is carried or banked (Wiki: "only one reward token at a time"). */
function ownsToken(player) {
  return core.Bank.owns(player, TOKEN_ID);
}

/** How many food items the token holds: one per 12 credits, at most ten. */
function tokenItems(player) {
  return Math.max(0, Math.min(MAX_TOKEN_ITEMS, Math.floor(creditsOf(player) / CREDITS_PER_TOKEN)));
}

/**
 * Give the token once 12 credits are stored, when the player has none and room to carry it.
 * An order already on its way owns the credits, so it must not mint a second token.
 */
function ensureToken(player) {
  if (pendingDeliveries.has(player)) return false;
  if (creditsOf(player) < CREDITS_PER_TOKEN || ownsToken(player)) return false;
  if (player.getInventory().getFreeSlots() < 1) {
    player.sendMessage(TOKEN_SPACE_LINE);
    return false;
  }
  player.getInventory().adds(TOKEN_ID, 1);
  player.sendMessage(TOKEN_GRANT_LINE);
  return true;
}

function lockoutsOf(player) {
  const stored = player.getAttribute(LOCKOUTS_ATTRIBUTE);
  if (stored === undefined) return {};
  const now = Date.now();
  const valid = {};
  if (stored && typeof stored === "object" && !Array.isArray(stored)) {
    for (const tier of [TIER_EASY, TIER_HARD]) {
      if (!Object.hasOwn(stored, tier)) continue;
      const until = stored[tier];
      const duration = tier === TIER_HARD ? HARD_LOCKOUT_MS : EASY_LOCKOUT_MS;
      if (Number.isSafeInteger(until) && until > now && until <= now + duration) valid[tier] = until;
    }
  }
  // A rejected deadline could otherwise enter the allowed window as time passes.
  saveLockouts(player, valid);
  return valid;
}

function saveLockouts(player, deadlines) {
  player.setAttribute(LOCKOUTS_ATTRIBUTE, Object.keys(deadlines).length ? deadlines : undefined);
}

function validateLockouts({ player }) {
  lockoutsOf(player);
}

function lockedUntil(player, tier) {
  return lockoutsOf(player)[tier] ?? 0;
}

function isLocked(player, tier) {
  return lockedUntil(player, tier) > Date.now();
}

function waitText(ms) {
  if (ms <= 60_000) return "less than a minute";
  if (ms < 90_000) return "a minute";
  return `${Math.ceil(ms / MS_PER_MINUTE)} minutes`;
}

function remainingText(player, ...tiers) {
  const most = Math.max(...tiers.map((tier) => lockedUntil(player, tier)));
  return waitText(Math.max(0, most - Date.now()));
}

/** The "you just refused this tier" line, with the wait still due. */
function lockedLine(player, tier) {
  if (tier === TIER_EASY) {
    return `Since you've just refused an easy job, I only have a hard job available for you at the moment. If you want to wait for another easy one - come back in ${remainingText(player, TIER_EASY)}.`;
  }
  return `Since you've just refused a hard job, I only have an easy job available for you at the moment. If you want to wait for another hard one - come back in ${remainingText(player, TIER_HARD)}.`;
}

// --- Rolling an order

function pick(list, rng) {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

/**
 * Order dishes the gnome cooking menus cannot make yet, left out of the rolls until they are built, so
 * no order is one the player cannot fill (a delivered one is still accepted). The gnomebowls are made
 * from a half baked bowl in cooking.json. The blurberry special pours from the cocktail menu.
 * Choc saturday still has no heat stage.
 */
const UNBUILT_DISHES = new Set(["Choc saturday"]);

function orderable(tier) {
  return DATA.items[tier].filter((item) => !UNBUILT_DISHES.has(item.name));
}

function rollOrder(tier, rng = Math.random) {
  const item = pick(orderable(tier), rng);
  const recipient = pick(DATA.recipients.filter((entry) => entry.tier === tier), rng);
  return { tier, itemId: item.id, itemName: item.name, npcName: recipient.name, hint: recipient.hint };
}

// --- Talking to Gianne jnr.

function npcSays(player, text, next, face) {
  Talk.line(player, new core.NpcDialogue(0, core.NpcIdentifiers.GIANNE_JNR_, text, GIANNE_NAME, face), next);
}

function echo(player, text, next, face) {
  Talk.line(player, new core.PlayerDialogue(0, text, face), next);
}

function explain(player, steps, next, faces = []) {
  const [step, ...rest] = steps;
  if (!step || step.type) return next();
  const say = step.npc ? npcSays : echo;
  say(player, step.npc ?? step.player, () => explain(player, rest, next, faces.slice(1)), faces[0]);
}

function introduction(player, reminder = false, retry) {
  const [welcome, choice] = transcript["initial-dialogue"];
  const [yes, no] = choice.options;
  const topics = yes.steps.at(-1).options;
  function questions() {
    player.getPacketSender().sendVarbit(PLAYED, 1);
    Talk.menu(player, SELECT, topics.map(({ text, steps }) => [text, () => {
      if (steps[0]?.player === READY) return ready(player, retry);
      if (steps.length) explain(player, steps, questions);
    }]));
  }
  const instructions = () => explain(player, yes.steps.slice(3), questions, [HAPPY_FOUR, HAPPY_TWO, HAPPY_THREE]);
  if (reminder) return echo(player, REMINDER, instructions);
  npcSays(player, welcome.npc, () => Talk.menu(player, SELECT, [
    [yes.text, () => echo(player, yes.text, instructions, QUIZ)],
    [no.text, () => {}],
  ]), HAPPY_FOUR);
}

function ready(player, retry) {
  echo(player, READY, () => tiers(player, retry), HAPPY);
}

/**
 * True while another plugin owns this NPC's dialogue (Path of Glouphrie's Gianne variants),
 * in which case Talk-to falls through to the transcript runtime instead of offering a job.
 */
function questOwnsDialogue(event) {
  const selection = core.PluginManager?.emitNpcDialogueVariant?.({
    player: event.player,
    npc: event.npc,
    npcId: event.npcId,
    definition: event.definition,
    pages: [],
  });
  return selection != null;
}

// Order replies can arrive while the scheduled check is waiting for the chatbox.
function currentOrder(player, order, now = Date.now()) {
  if (sessionOf(player) !== order) return false;
  if (now >= order.deadline) {
    expire(player, order);
    return false;
  }
  return true;
}

/** The three entry paths and their delayed callbacks share the same prerequisites. */
function canOrder(player, retry) {
  if (retry && !currentOrder(player, retry)) return false;
  if (sessions.has(player) && !(retry && creditsOf(player) >= MAX_CREDITS)) { npcSays(player, ALREADY_LINE); return false; }
  if (cookingLevel(player) < MIN_COOKING) { npcSays(player, REFUSAL_LINE); return false; }
  if (!Tutorial.completed(player)) { npcSays(player, TRAINING_LINE); return false; }
  return true;
}

function talkTo(event) {
  if (questOwnsDialogue(event)) return false;
  const { player } = event;
  ensureToken(player);
  const capped = creditsOf(player) >= MAX_CREDITS;
  const retry = capped ? sessionOf(player) : undefined;
  if (!canOrder(player, retry)) return;
  if (capped) {
    const steps = transcript["subsequent-dialogue-with-a-maxed-out-rewards-token"];
    return explain(player, steps, () => Talk.menu(player, SELECT, [
      [READY, () => ready(player, retry)], [steps[2].options[1].text, () => {}],
    ]));
  }
  if (!player.getPacketSender().getVarbit(PLAYED) && !creditsOf(player) && !Object.keys(lockoutsOf(player)).length)
    return introduction(player);
  ready(player);
}

function tiers(player, retry) {
  if (!canOrder(player, retry)) return;
  const available = [TIER_EASY, TIER_HARD].filter((tier) => !isLocked(player, tier));
  if (!available.length) return npcSays(player, `${NO_ORDERS_LINE} ${remainingText(player, TIER_EASY, TIER_HARD)}.`);
  const pairs = available.map(tier => {
    const text = tier === TIER_EASY ? EASY_OPTION : HARD_OPTION;
    return [text, () => echo(player, text, () => offerOrder(player, tier, Math.random, retry),
      tier === TIER_EASY ? HAPPY : undefined)];
  });
  pairs.push([REMINDER, () => introduction(player, true, retry)]);
  Talk.menu(player, OFFER_TITLE, pairs);
}

function getEasyJob(event) {
  getJob(event, TIER_EASY);
}

function getHardJob(event) {
  getJob(event, TIER_HARD);
}

function getJob(event, tier) {
  const { player } = event;
  if (creditsOf(player) >= MAX_CREDITS) return talkTo(event);
  ensureToken(player);
  offerOrder(player, tier);
}

function offerOrder(player, tier, rng = Math.random, retry) {
  if (!canOrder(player, retry)) return;
  if (isLocked(player, tier)) return npcSays(player, lockedLine(player, tier));
  const order = rollOrder(tier, rng);
  if (!assign(player, order, retry)) return;
  const recorded = (order.itemName === "Fruit batta" && ["Froono", "Dalila"].includes(order.npcName)) ||
    (order.npcName === "Meegle" && order.itemName === "Short green guy") ||
    (order.npcName === "Rometti" && order.itemName === "Toad batta");
  const face = order.npcName === "Rometti" ? HAPPY_THREE : HAPPY_TWO;
  npcSays(player, `${order.npcName} wants a ${order.itemName.toLowerCase()}`, () => {
    if (!currentOrder(player, order)) return;
    npcSays(player, order.hint, () => {
      if (!currentOrder(player, order)) return;
      Talk.menu(player, TAKE_TITLE, [
        [tier === TIER_EASY ? TAKE_EASY : TAKE_HARD, () => acceptOrder(player, order)],
        [tier === TIER_EASY ? DECLINE_OPTION : DECLINE_HARD_OPTION, () => confirmDecline(player, order)],
      ]);
    }, customers.has(order.npcName) ? face : undefined);
  }, recorded ? HAPPY : undefined);
}

function confirmDecline(player, order) {
  if (!currentOrder(player, order)) return;
  const warning = order.tier === TIER_EASY
    ? "Are you sure you want to turn this order down, you'll have to wait 5 minutes before I can give you another easy order. I may have a hard one available for you though..."
    : "Are you sure you want to turn this order down, you'll have to wait 5 minutes for another hard order, although I may be able to give you an easy one.";
  npcSays(player, warning, () => {
    if (!currentOrder(player, order)) return;
    Talk.menu(player, REFUSE_TITLE, [
      [TAKE_AFTER_WARNING, () => acceptOrder(player, order)],
      [CONFIRM_REFUSAL, () => {
        if (currentOrder(player, order)) declineOrder(player, order.tier);
      }],
    ]);
  });
}

function assign(player, order, retry) {
  if (!canOrder(player, retry)) return false;
  const inventory = player.getInventory();
  if (!inventory.contains(BOX_ID)) {
    if (!inventory.getFreeSlots()) {
      player.sendMessage("You need a free inventory space to carry your delivery box.");
      return false;
    }
    inventory.adds(BOX_ID, 1);
  }
  if (retry) clearOrder(player);
  const now = Date.now();
  const seconds = DATA.tiers[order.tier].seconds;
  order.deadline = now + seconds * 1000;
  order.wait = 0;
  sessions.set(player, order);
  const sender = player.getPacketSender();
  sender.sendVarbit(PLAYED, 1);
  sender.sendConfig(START_MINUTE, Math.floor(now / MS_PER_MINUTE));
  sender.sendVarbit(LIMIT, seconds / 60 - 1);
  sender.sendVarbit(ACTIVE, 1);
  if (customers.has(order.npcName)) sender.sendVarbit(CUSTOMER, customers.get(order.npcName));
  if (dishes.has(order.itemName)) sender.sendVarbit(DISH, dishes.get(order.itemName));
  return true;
}

function clearOrder(player) {
  sessions.delete(player);
  Talk.close(player);
  const sender = player.getPacketSender();
  for (const field of [ACTIVE, CUSTOMER, DISH, LIMIT]) sender.sendVarbit(field, 0);
}

function acceptOrder(player, order) {
  if (!currentOrder(player, order)) return;
  npcSays(player, order.tier === TIER_HARD ? START_HARD_LINE : START_LINE);
}

function declineOrder(player, tier) {
  if (sessions.has(player)) {
    clearOrder(player);
    if (player.getInventory().contains(BOX_ID)) player.getInventory().deleteNumber(BOX_ID, 1);
  }
  // Spoken warnings round to five minutes; the Wiki specifies 5:30 for hard refusals.
  const duration = tier === TIER_HARD ? HARD_LOCKOUT_MS : EASY_LOCKOUT_MS;
  const lockouts = { ...lockoutsOf(player), [tier]: Date.now() + duration };
  player.setAttribute(LOCKOUTS_ATTRIBUTE, lockouts);
  const line = tier === TIER_EASY
    ? "Fine, your loss. If you want another easy job, come back in five minutes and maybe I'll be able to find you one."
    : "Fine, your loss. I may have an easier job for you. If you want another hard one, come back in five minutes and maybe I'll be able to find you something.";
  npcSays(player, line);
}

/** The box's Check option: the order and the time left. */
function checkBox({ player }) {
  const session = sessions.get(player);
  if (!session) {
    // Wiki (Aluft Aloft box, Trivia): a box with no delivery to its name disappears when checked.
    player.getInventory().deleteNumber(BOX_ID, player.getInventory().getAmount(BOX_ID));
    player.sendMessage("You are not currently playing the game, so you don't need this box!");
    return;
  }
  const now = Date.now();
  if (!currentOrder(player, session, now)) return;
  const minutes = Math.max(1, minutesLeft(session, now));
  const text = `Your current customer is: ${session.npcName} <br> Your current order is: a ${session.itemName.toLowerCase()} <br> You have about ${minutes} minute${minutes === 1 ? "" : "s"} to make your delivery.`;
  Talk.line(player, new core.StatementDialogue(0, text), () => {
    if (!currentOrder(player, session)) return;
    Talk.menu(player, "Do you want details of where to find your customer?", [
      ["Yes.", () => {
        if (currentOrder(player, session)) Talk.line(player, new core.StatementDialogue(0, session.hint));
      }],
      [NO_DETAILS, () => currentOrder(player, session)],
    ]);
  }, { keepWalk: true });
}

/** player -> the order a used token has pending. */
const pendingDeliveries = new Map();

/** The restaurant token shares its name with unrelated minigame tokens. */
function carriedToken({ player, slot, item }) {
  const inventory = player.getInventory();
  return Number.isInteger(slot) && item && inventory.getItems()[slot] === item &&
    item.getId() === TOKEN_ID && item.getAmount() === 1 && inventory.getAmount(TOKEN_ID) === 1;
}

function checkRewardToken(event) {
  const { player, itemId } = event;
  if (itemId !== TOKEN_ID) return false;
  if (!carriedToken(event)) return true;
  const count = tokenItems(player);
  const text = `You can use this token to order gnome food to deliver. You can currently order ${count} items.`;
  Talk.line(player, new core.StatementDialogue(0, text), undefined, { keepWalk: true });
  return true;
}

/** A walkable tile beside the player for the delivery gnome, or null when there is none. */
function nearbyTile(player) {
  const { Location, RegionManager } = core;
  const at = player.getLocation?.();
  if (!at) return null;
  for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const x = at.getX() + dx, y = at.getY() + dy;
    if (RegionManager.getClipping(x, y, at.getZ(), null) === 0) return new Location(x, y, at.getZ());
  }
  return null;
}

/**
 * Activate: order one gnome food per 12 credits, up to ten (Wiki). Only the token is consumed
 * now: the credits stay on the player until the food is handed over, so a save or crash in the
 * window can't lose them. Logout, disconnect or death returns the token before that.
 */
function activateToken(event) {
  const { player, itemId, slot } = event;
  if (itemId !== TOKEN_ID) return false;
  if (!carriedToken(event) || pendingDeliveries.has(player) || Talk.waiting.has(player) ||
      !Talk.available(player)) return true;
  // Activate can follow Check directly. Leave unrelated interfaces alone.
  Talk.close(player);
  if (covered(player)) return true;
  const count = tokenItems(player);
  if (count <= 0) {
    player.sendMessage("You have no gnome food to collect.");
    return true;
  }
  if (player.getInventory().getFreeSlots() + 1 < count) {
    player.sendMessage(`You need ${count - 1} free inventory slots to receive your order.`);
    return true;
  }
  const at = nearbyTile(player);
  if (!at) {
    player.sendMessage(TIMEOUT_LINE);
    return true;
  }
  const spent = count * CREDITS_PER_TOKEN;
  const npc = api.spawnNpc({
    id: core.NpcIdentifiers.MOUNTED_TERRORCHICK_GNOME, wanderRadius: 0,
    x: at.getX(), y: at.getY(), z: at.getZ(),
  });
  if (!npc) {
    player.sendMessage(TIMEOUT_LINE);
    return true;
  }
  npc.__skipDefaultRespawn = true;
  player.getInventory().deleteAtSlot(slot);
  player.sendMessage(ORDER_LINE);
  npc.forceChat(`Delivery for ${player.getDisplayName()}!!!`);
  const order = { count, spent, npc, from: player.getLocation().clone() };
  pendingDeliveries.set(player, order);
  // An interaction can walk the player up to a nearby object before the
  // courier arrives. Check reach at delivery without clearing that walk.
  Talk.delay(player, 3, () => deliverFood(player, order), {
    allowWalk: true, cancelled: () => cancelPendingDelivery({ player }),
  });
  return true;
}

/** Hand the ordered food over; a player who left first gets the token back instead. */
function deliverFood(player, order) {
  if (!order || pendingDeliveries.get(player) !== order) return;
  pendingDeliveries.delete(player);
  if (!Talk.available(player) || !order.npc.isRegistered() ||
      !order.npc.getLocation().isWithinDistance(order.from, 1) ||
      !player.getLocation().isWithinDistance(order.from, COURIER_REACH) ||
      player.getInventory().getFreeSlots() < order.count || creditsOf(player) < order.spent || ownsToken(player)) {
    player.sendMessage(TIMEOUT_LINE);
    refundToken(player, order);
    return;
  }
  const inventory = player.getInventory();
  for (let i = 0; i < order.count; i++) {
    const food = pick(DATA.items.hard, Math.random);
    inventory.adds(food.id, 1);
  }
  // The order's credits are spent only now that its food has been handed over.
  player.setAttribute(CREDITS_ATTRIBUTE, Math.max(0, creditsOf(player) - order.spent));
  player.getPacketSender().sendVarbit(CREDIT_FIELD, creditsOf(player));
  order.npc.forceChat(FOOD_LINE(player.getDisplayName()));
  removeNpcNextTick(order.npc);
}

/** The overhead needs a tick to render, so the gnome leaves on the next one. */
function removeNpcNextTick(npc) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }

    execute() {
      this.stop();
      api.removeNpc?.(npc);
    }
  })());
}

function refundToken(player, order) {
  if (order.npc) api.removeNpc?.(order.npc);
  // The credits were never taken, so only the token comes back.
  if (!ownsToken(player) && player.getInventory().getFreeSlots() > 0) player.getInventory().adds(TOKEN_ID, 1);
}

/**
 * Logout, disconnect, death or a minigame putting the player's things aside before the gnome arrives returns the token;
 * the credits never left. Without room for it, Gianne gives a new one.
 */
function cancelPendingDelivery({ player }) {
  const order = pendingDeliveries.get(player);
  if (!order) return;
  pendingDeliveries.delete(player);
  refundToken(player, order);
}

// --- Time limit

function expire(player, session) {
  if (sessions.get(player) !== session) return;
  clearOrder(player);
  const inventory = player.getInventory();
  if (inventory.contains(BOX_ID)) inventory.deleteNumber(BOX_ID, 1);
  if (covered(player)) player.sendMessage(TOO_LATE);
  else Talk.line(player, new core.StatementDialogue(0, TOO_LATE), undefined, { keepWalk: true });
}

// Varp 836 counts whole UTC minutes. A delayed check can skip the last
// warning altogether (world 516, t10653 to t10769).
function minutesLeft(session, now) {
  return Math.floor(session.deadline / MS_PER_MINUTE) - Math.floor(now / MS_PER_MINUTE);
}

function covered(player) {
  const sender = player.getPacketSender();
  return sender.getChatboxGroupId() >= 0 || sender.getSubInterfaceAt(CHAT_TARGET) ||
    sender.hasInputPrompt() || sender.isBusyModal() || player.getInterfaceId() !== -1;
}

function tick() {
  Talk.tick();
  const now = Date.now();
  for (const [player, session] of [...sessions]) {
    // The next interval runs from the actual notice, not the missed tick.
    if (session.wait > 0 && --session.wait > 0) continue;
    if (covered(player)) continue;
    const minutes = minutesLeft(session, now);
    if (minutes <= 0) {
      expire(player, session);
      continue;
    }
    session.wait = WARNING_TICKS;
    const left = minutes === 1 ? "a minute" : `${minutes} minutes`;
    player.sendMessage(`You have less than ${left} to deliver your current Aluft Aloft Delivery.`);
  }
}

function startTimer() {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1);
    }

    execute() {
      tick();
    }
  })());
}

/** agent:advance-time moves the deadline forward, then reports the order (or its expiry). */
function advanceTime(event) {
  const { player, ms } = event;
  const session = sessions.get(player);
  if (!session) return;
  session.deadline -= ms;
  event.handledBy?.push("GnomeRestaurant");
  if (Date.now() >= session.deadline) expire(player, session);
}

// --- Completing an order

function deliveries(player, tier) {
  const raw = player.getAttribute(DELIVERIES_ATTRIBUTE[tier]);
  return typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 ? raw : 0;
}

function sendDeliveryCount(player, tier) {
  const counter = tier === TIER_EASY ? EASY_DELIVERIES_VARBIT : HARD_DELIVERIES_VARBIT;
  player?.getPacketSender?.()?.sendVarbit(counter, Math.min(deliveries(player, tier), MAX_DISPLAY_DELIVERIES));
}

/** The collection log's Gnome Restaurant page: hard deliveries, then easy deliveries. */
function collectionLogCount(request) {
  if (!request?.player || request.category !== "Gnome Restaurant" || request.count != null) return;
  request.count = deliveries(request.player, TIER_HARD);
  request.extraCounts = [deliveries(request.player, TIER_EASY)];
}

/** Cache script 2735's Gnome branch reads its own two varbits instead of the generic counts. */
function sendDeliveries(player) {
  sendDeliveryCount(player, TIER_HARD);
  sendDeliveryCount(player, TIER_EASY);
}

function categoryShown(event) {
  if (event?.category === "Gnome Restaurant") sendDeliveries(event.player);
}

/** World 516 t12216 gives 80 Cooking XP for the easy delivery. */
function completeDelivery(player, session) {
  clearOrder(player);
  const count = Math.min(deliveries(player, session.tier) + 1, Number.MAX_SAFE_INTEGER);
  player.setAttribute(DELIVERIES_ATTRIBUTE[session.tier], count);
  // The client gets the completed tier immediately, before the collection log opens.
  sendDeliveryCount(player, session.tier);
  // Wiki: after refusing a hard job, "They can wait this out, or take and do an easy job", then come back for a hard one.
  if (session.tier === TIER_EASY && isLocked(player, TIER_HARD)) {
    const { [TIER_HARD]: _ended, ...rest } = lockoutsOf(player);
    saveLockouts(player, rest);
  }
  const tier = DATA.tiers[session.tier];
  player.getSkillManager().addExperiences(core.Skill.COOKING, tier.xp);
  const awarded = awardCredits(player, tier.credits);
  return { xp: tier.xp, ...awarded };
}

function awardCredits(player, amount) {
  // Content may raise the credits ("minigame:points" { player, minigame, points }).
  const request = { player, minigame: "gnome-restaurant", points: amount };
  api?.emitCustomEvent?.("minigame:points", request);
  amount = request.points;
  const before = creditsOf(player);
  const after = Math.min(MAX_CREDITS, before + amount);
  player.setAttribute(CREDITS_ATTRIBUTE, after);
  player.getPacketSender().sendVarbit(CREDIT_FIELD, after);
  // The token stores the credits; only one exists at a time, however many 12s are reached.
  // An order already on its way owns the credits, so don't hand out a second spendable token.
  let tokens = 0;
  if (after >= CREDITS_PER_TOKEN && !pendingDeliveries.has(player) && !ownsToken(player)
    && player.getInventory().getFreeSlots() > 0) {
    player.getInventory().adds(TOKEN_ID, 1);
    tokens = 1;
  }
  return { before, after, tokens };
}

// --- Losing the order

function abandon({ player }) {
  const session = sessions.get(player);
  if (!session || core.PlayerDeathTask.costsNothing(player)) return;
  clearOrder(player);
  const inventory = player.getInventory();
  if (inventory.contains(BOX_ID)) inventory.deleteNumber(BOX_ID, 1);
}

/** A death ends the order, unless it takes nothing carried (`player:death-keeps-carried`). */
function abandonOnDeath(event) {
  const query = { player: event.player, keeps: false };
  api.emitCustomEvent("player:death-keeps-carried", query);
  if (!query.keeps) abandon(event);
}

function attach(pluginApi) {
  init(pluginApi);
  Talk.attach(pluginApi);
  api.persistAttribute(CREDITS_ATTRIBUTE, 0);
  api.persistAttribute(LOCKOUTS_ATTRIBUTE);
  api.persistAttribute(DELIVERIES_ATTRIBUTE[TIER_EASY], 0);
  api.persistAttribute(DELIVERIES_ATTRIBUTE[TIER_HARD], 0);
  api.onCustomEvent("collection-log:category-count", collectionLogCount);
  api.onCustomEvent("collection-log:category-shown", categoryShown);
  api.onNpcInteraction(GIANNE_NAME, { "Talk-to": talkTo, "Get job (easy)": getEasyJob, "Get job (hard)": getHardJob });
  api.onItemAction(BOX_NAME, { Check: checkBox });
  api.onItemAction("Reward token", { Check: checkRewardToken, Activate: activateToken });
  api.onPlayerLogin(validateLockouts);
  api.onPlayerLogout(abandon);
  api.onPlayerDisconnect(abandon);
  api.onPlayerDeath(abandonOnDeath);
  api.onServerStartup(startTimer);
  api.onCustomEvent("agent:advance-time", advanceTime);
}

module.exports = attach;
Object.assign(module.exports, {
  GIANNE_NAME, BOX_NAME, NO_DETAILS, MIN_COOKING, TAKE_EASY, TAKE_HARD, DECLINE_OPTION, DECLINE_HARD_OPTION, CONFIRM_REFUSAL,
  UNBUILT_DISHES, orderable,
  boxId,
  sessionOf,
  expire,
  completeDelivery,
  awardCredits,
  creditsOf,
  deliveries,
  collectionLogCount,
  sendDeliveries,
  categoryShown,
  waitText,
  tokenItems,
  ownsToken,
  ensureToken,
  activateToken,
  deliverFood,
  cancelPendingDelivery,
  pendingDeliveries,
  _test: {
    init,
    reset: () => {
      sessions.clear();
      pendingDeliveries.clear();
    },
    sessions,
    sessionOf,
    talkTo,
    getEasyJob,
    getHardJob,
    offerOrder,
    assign,
    acceptOrder,
    declineOrder,
    checkBox,
    abandon,
    tick,
    advanceTime,
    rollOrder,
    isLocked,
    creditsOf,
    awardCredits,
    completeDelivery,
    lockoutsOf,
    tokenItems,
    ownsToken,
    ensureToken,
    activateToken,
    deliverFood,
    cancelPendingDelivery,
    pendingDeliveries,
  },
});
