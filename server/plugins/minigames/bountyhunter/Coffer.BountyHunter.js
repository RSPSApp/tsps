"use strict";

const Interactions = require("./Interactions.BountyHunter");

/**
 * The Bounty Hunter coffer (OSRS Wiki: Coffer (Bounty Hunter), Bounty Hunter#Coffer, Emblem
 * Trader and Corrupted Warrior transcripts).
 *
 * Coins kept here (up to 2,000,000) pay for taking part: a player needs the minimum deposit for
 * their combat level to get a target. When another player kills you in the crater, your minimum
 * deposit (10,000 if you were skulled) leaves your coffer and goes to your killer.
 *
 * Reached through the Coffer loc, the Coffer option on the Emblem Trader and Corrupted Warriors,
 * and their "manage my Coffer" dialogue.
 */

const COFFER_ATTRIBUTE = "bounty-hunter:coffer";

const MAX_COFFER = 2_000_000;
const SKULLED_DEATH_COST = 10_000;
/** [highest combat level, minimum deposit] */
const MINIMUM_DEPOSITS = [[60, 30_000], [88, 50_000], [110, 100_000], [126, 150_000]];

/** The transcript lines that lead into the deposit/withdraw choice. */
const COFFER_LINES = new Set([
  "Do you want to add or remove coins from your coffer?",
  "Certainly. Would you like to add or remove coins from it?",
]);

let core;
let pluginApi;

function balance(player) {
  const value = Number(player.getAttribute(COFFER_ATTRIBUTE));
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function minimumDeposit(combatLevel) {
  return (MINIMUM_DEPOSITS.find(([level]) => combatLevel <= level) ?? MINIMUM_DEPOSITS[MINIMUM_DEPOSITS.length - 1])[1];
}

function playerMinimumDeposit(player) {
  return minimumDeposit(player.getSkillManager().getCombatLevel());
}

function coins(player) {
  return player.getInventory().getAmount(core.ItemIdentifiers.COINS);
}

/** The bank tab holding the player's coins, or -1 (read as BankSpace does). */
function bankCoinsTab(player) {
  const tab = core.Bank.getTabForItem(player, core.ItemIdentifiers.COINS);
  return Number.isInteger(tab) && tab >= 0 && player.getBank(tab).getAmount(core.ItemIdentifiers.COINS) > 0 ? tab : -1;
}

function openCoffer({ player }) {
  Interactions.ask(player, `Current coffer: ${balance(player).toLocaleString()}`,
    "Deposit coins.", () => askAmount(player, "Deposit how many coins?", deposit),
    "Withdraw coins.", () => askAmount(player, "Withdraw how many coins?", withdraw));
}

function askAmount(player, title, then) {
  const inventory = player.getInventory(), id = core.ItemIdentifiers.COINS;
  const tab = bankCoinsTab(player), bank = tab < 0 ? null : player.getBank(tab);
  const held = stackCheck(inventory, id), stored = bank && stackCheck(bank, id);
  const before = balance(player), present = Interactions.stay(player);
  function current() {
    return present() && balance(player) === before && held()
      && (then === withdraw || (bankCoinsTab(player) === tab && (!bank || stored())));
  }
  Interactions.amount(player, title, value => {
    if (current()) then(player, value, current);
  });
}

function stackCheck(container, id) {
  const stacks = [];
  for (const item of container.getItems()) {
    if (item.getId() === id && item.getAmount() > 0) stacks.push({ item, amount: item.getAmount() });
  }
  const total = container.getAmount(id);
  // The same stacks, in whatever slots they have been dragged to.
  return () => container.getAmount(id) === total && stacks.every(({ item, amount }) =>
    container.getItems().includes(item) && item.getId() === id && item.getAmount() === amount);
}

function deposit(player, amount, current) {
  const held = coins(player);
  let bank;
  if (amount > held) {
    let accepted;
    // The payment follows the PIN by a tick. Asking for no delay gives a check that starts when the PIN is accepted.
    const pin = { player, feature: "bounty-hunter-coffer", delay: 0, resume: () => {
      if (!accepted()) return;
      const present = Interactions.windowCheck(player);
      core.TaskManager.submit(new (class extends core.Task {
        execute() {
          this.stop();
          if (present() && !player.getPacketSender().hasInputPrompt() && current()) deposit(player, amount, current);
        }
      })(1, player));
    } };
    pluginApi.emitCustomEvent("bank-pin:guard", pin);
    if (pin.locked) {
      accepted = Interactions.pinCheck(player);
      return;
    }
    const tab = bankCoinsTab(player);
    bank = tab >= 0 ? player.getBank(tab) : null;
    if (amount > held + (bank?.getAmount(core.ItemIdentifiers.COINS) ?? 0)) {
      player.sendMessage("You don't have enough coins.");
      return;
    }
  }
  const count = Math.min(amount, MAX_COFFER - balance(player));
  if (!(count > 0)) return;
  // The inventory's coins first, then the bank's.
  const fromInventory = Math.min(count, held);
  if (fromInventory > 0) player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, fromInventory);
  if (count > fromInventory) bank.deleteNumber(core.ItemIdentifiers.COINS, count - fromInventory);
  player.setAttribute(COFFER_ATTRIBUTE, balance(player) + count);
}

function withdraw(player, amount) {
  const wanted = Math.min(amount, balance(player));
  if (!(wanted > 0)) return;
  // What the coin stack can still hold; the coffer keeps the rest.
  const count = player.getInventory().getAddableAmount(new core.Item(core.ItemIdentifiers.COINS, wanted));
  if (count <= 0) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  player.setAttribute(COFFER_ATTRIBUTE, balance(player) - count);
  player.getInventory().addItem(new core.Item(core.ItemIdentifiers.COINS, count));
}

/** What a death costs the victim's coffer. */
function deathCost(player, skulled) {
  return Math.min(balance(player), skulled ? SKULLED_DEATH_COST : playerMinimumDeposit(player));
}

function died({ player, killer, skulled }) {
  // A killer who had left the world before the death began is paid nothing: the coffer keeps its coins.
  if (!killer || core.PlayerDeathTask.killerLeftBefore(player, killer)) return;
  // An Ironman killer takes no other player's loot (PlayerDeathTask.lootOwner, as every other PvP payout asks): the
  // coins stay in the victim's coffer. This paid the killer directly, so an Ironman got another player's coins.
  if (core.PlayerDeathTask.lootOwner(player, killer) !== killer) return;
  const cost = deathCost(player, skulled);
  if (cost <= 0 || !core.PlayerDeathTask.allowsLoot(player, killer, core.ItemIdentifiers.COINS)) return;
  player.setAttribute(COFFER_ATTRIBUTE, balance(player) - cost);
  core.PlayerDeathTask.giveKiller(killer, new core.Item(core.ItemIdentifiers.COINS, cost));
  pluginApi.emitCustomEvent("persistence:save", { players: [player, killer], reason: "bounty-hunter-coffer" });
}

function cofferLine(request) {
  if (COFFER_LINES.has(request.text)) request.after = () => openCoffer(request);
}

function useCoffer(event) {
  if (event.objectId !== core.ObjectIdentifiers.COFFER_4) return false;
  openCoffer(event);
}

function answerBalance(query) {
  query.balance = balance(query.player);
}

function answerMinimumDeposit(query) {
  query.amount = playerMinimumDeposit(query.player);
}

module.exports = function attachBountyHunterCoffer(api) {
  core = api.core;
  pluginApi = api;
  api.persistAttribute(COFFER_ATTRIBUTE, 0);
  api.onObjectInteraction("Coffer", { Use: useCoffer });
  api.onNpcsInteraction(["Emblem Trader", "Corrupted Warrior"], { Coffer: openCoffer });
  api.onCustomEvent("npc-dialogue:line", cofferLine);
  api.onCustomEvent("bounty-hunter:died", died);
  api.onCustomEvent("bounty-hunter:coffer-balance", answerBalance);
  api.onCustomEvent("bounty-hunter:minimum-deposit", answerMinimumDeposit);
};
Object.assign(module.exports, { balance, minimumDeposit, playerMinimumDeposit, deathCost, deposit, withdraw, died });
