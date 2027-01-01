"use strict";

/**
 * Barbarian Assault's reward shop, interface 491 (barbassault_reward_shop). Commander Connad's
 * Get-rewards opens it (local rsprox 1001398), and so does "Can I trade some of my points?"
 * (Transcript:Commander Connad: "Of course.", then the Barbarian Assault Reward Shop).
 *
 * The cache draws the sixteen rows (scripts 1364-1374, enums 1403-1408). Select (op 1 on a row:
 * dynamic child row - 1 of 491:3) picks a row the client lets the player take (script 1368;
 * its checks are repeated here, so a refused click selects nothing on either side), and Accept
 * (491:8) takes it:
 * - rows 1-4 level up the attacker, collector, defender and healer roles;
 * - rows 5-12 are the penance items at their price in each role, rows 5-10 after a Queen kill
 *   (enum 1404), on the generic shop's rules;
 * - row 13 is the granite body for 95,000 coins;
 * - rows 14-16 are the low, medium and high gambles (Gambles.BarbarianAssault).
 * The shop reads the player's wave from varp 262: Points.wave, which the match keeps and
 * "Could I have my current wave reset to one?" puts back to 1.
 */
const Visit = require("./Visit.BarbarianAssault");
const data = require("./Data.BarbarianAssault");
const Points = require("./Points.BarbarianAssault");
const Shop = require("./Shop.BarbarianAssault");
const Gambles = require("./Gambles.BarbarianAssault");
const Tutorial = require("./Tutorial.BarbarianAssault");

const MAIN_MODAL_OPEN = 2524;
const ROWS_UID = (data.SHOP_INTERFACE << 16) | 3;
const ACCEPT_UID = (data.SHOP_INTERFACE << 16) | 8;
const OP1_TRANSMIT = 1 << 1;
const SELECTED_ATTRIBUTE = "barbarian-assault:reward-row";
const COMMANDER_NPC = "barbassault_barbarian_commander";
/** Connad's "Can I trade some of my points?": its open_shop step. */
const TRADE_STEP = "ho9hrP";
/** "Could I have my current wave reset to one?": "If the player is already on wave one:" and "If the player is on a higher wave:". */
const ON_WAVE_ONE = "Nv40G8";
const ON_HIGHER_WAVE = "T1k3Rk";
/** The higher-wave branch, which the Wiki marks as missing. Ours: the reset and a game message. */
const RESET_STEP = "Sn3WkP";
const WAVE_RESET = "Your current wave has been reset to one.";
const NOT_ENOUGH_POINTS = "You don't have enough Honour Points.";
const STOCK = new Map(data.SHOP_STOCK.map((entry) => [entry.id, entry]));

let api = null;

function rowOf(number) {
  return data.REWARD_ROWS.find((entry) => entry.row === number) ?? null;
}

function needsQueen(entry) {
  if (entry.item != null) return STOCK.get(entry.item)?.queen === true;
  if (entry.gamble) return Gambles.TIERS[entry.gamble].queen;
  return entry.graniteBody === true;
}

/** Script 1369: what the player can pay for. */
function affordable(player, entry) {
  if (entry.level) {
    const cost = Points.upgradeCost(player, entry.level);
    return cost != null && Points.points(player, entry.level) >= cost;
  }
  if (entry.item != null) return Points.allRoleMinimum(player) >= STOCK.get(entry.item).price;
  if (entry.graniteBody) return player.getInventory().getAmount(api.core.ItemIdentifiers.COINS) >= Shop.GRANITE_BODY_COST;
  const tier = Gambles.TIERS[entry.gamble];
  return Points.wave(player) >= tier.wave && data.ROLES.some((role) => Points.points(player, role) >= tier.cost);
}

/** Script 1368: a row is selected only if it is affordable and its Queen kill, if any, is done. */
function selectable(player, entry) {
  if (!entry) return false;
  if (needsQueen(entry) && Points.shownQueenKills(player) <= 0) return false;
  return affordable(player, entry);
}

function open(player) {
  if (!Visit.ready(player)) return;
  const sender = player.getPacketSender();
  Points.sync(player);
  player.setAttribute(SELECTED_ATTRIBUTE, 0);
  sender.sendConfig(data.SHOP_VARP.SELECTED, 0);
  sender.sendConfig(data.SHOP_VARP.WAVE, Points.wave(player));
  sender.sendConfig(data.SHOP_VARP.QUEEN_KILL_ODD, Points.shownQueenKills(player) % 2);
  // Normal world 662, 6a9137c7defc459ea6dceef845cee188 t908: reset the main window before 491.
  sender.sendInterfaceScript(MAIN_MODAL_OPEN, [-1, -1]);
  sender.sendInterface(data.SHOP_INTERFACE);
  Visit.opened(player);
  sender.sendInterfaceFlagsRange(ROWS_UID, 0, data.REWARD_ROWS.length - 1, OP1_TRANSMIT);
  sender.sendInterfaceFlagsRange(ACCEPT_UID, -1, -1, OP1_TRANSMIT);
}

function select(event) {
  const { player, slot } = event;
  if (!Visit.clicked(event) || !Number.isInteger(slot)) return;
  const entry = rowOf(slot + 1);
  if (selectable(player, entry)) player.setAttribute(SELECTED_ATTRIBUTE, entry.row);
}

function buyItem(player, itemId) {
  const stock = STOCK.get(itemId);
  if (stock.queen && !Points.queenKilled(player)) {
    player.sendMessage(Shop.queenRefusal(itemId));
    return false;
  }
  if (Points.allRoleMinimum(player) < stock.price) {
    player.sendMessage(NOT_ENOUGH_POINTS);
    return false;
  }
  if (player.getInventory().getFreeSlots() < 1) {
    player.sendMessage(Gambles.SPACE_REFUSAL);
    return false;
  }
  Points.removeFromAllRoles(player, stock.price);
  player.getInventory().adds(itemId, 1);
  api.emitCustomEvent("collection-log:obtain", { player, itemId, amount: 1 });
  return true;
}

/** Accept: the selected row, checked again (the client only offers what it lets you take). */
function take(player, entry) {
  if (entry.level) return Points.upgradeRole(player, entry.level);
  if (entry.item != null) return buyItem(player, entry.item);
  if (entry.graniteBody) return Shop.buyGraniteBody({ player });
  return Gambles.offer(player, entry.gamble);
}

function accept(event) {
  if (!Visit.clicked(event) || (event.slot != null && event.slot !== -1)) return;
  const { player } = event;
  const entry = rowOf(Number(player.getAttribute(SELECTED_ATTRIBUTE)));
  if (entry) take(player, entry);
}

/** Get-rewards: the Tutorial gate answers first while Captain Cain hasn't been seen. */
function getRewards({ player }) {
  if (Tutorial.state(player) < Tutorial.SKIPPED) return false;
  open(player);
  return true;
}

function isCommander(npcId) {
  return npcId != null && npcId === api.core.CacheDefinitions?.getNpcId?.(COMMANDER_NPC);
}

function tradeLine(request) {
  if ((request.text === "Can I trade some of my points?" || request.text === "Of course.")
      && isCommander(request.npcId)) Visit.tradeLine(request);
}

function dialogueAction(request) {
  const player = request?.player;
  if (!player || request.handled || !isCommander(request.npcId)) return;
  if (request.stepId === TRADE_STEP) {
    // End the talk first: closing it closes every interface, the shop included.
    request.handled = true;
    request.end = true;
    Visit.afterTalk(request, open);
  } else if (request.stepId === RESET_STEP) {
    Points.setWave(player, 1);
    player.sendMessage(WAVE_RESET);
    request.handled = true;
    request.end = true;
  }
}

function condition({ player, npcId, stepId }) {
  if (!player || !isCommander(npcId)) return null;
  if (stepId === ON_WAVE_ONE) return Points.wave(player) <= 1;
  if (stepId === ON_HIGHER_WAVE) return Points.wave(player) > 1;
  return null;
}

function attach(pluginApi) {
  api = pluginApi;
  Visit.attach(pluginApi);
  pluginApi.onNpcInteraction?.("Commander Connad", { "Get-rewards": getRewards });
  pluginApi.onInterfaceActionButton?.(ROWS_UID, select);
  pluginApi.onInterfaceActionButton?.(ACCEPT_UID, accept);
  pluginApi.onCustomEvent?.("npc-dialogue:line", tradeLine);
  pluginApi.onCustomEvent?.("npc-dialogue:action", dialogueAction);
  pluginApi.onNpcDialogueCondition?.(condition);
}

module.exports = {
  ROWS_UID, ACCEPT_UID, SELECTED_ATTRIBUTE, TRADE_STEP, RESET_STEP, WAVE_RESET, NOT_ENOUGH_POINTS,
  attach, open, select, accept, getRewards, selectable, condition, dialogueAction,
};
