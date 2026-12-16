"use strict";

/**
 * Mary, the Fossil Collector at the Museum Camp: fossils for numulites (issue #8057).
 *
 * Wiki (Fossil Collector, rev 15366193): numulites "in exchange for fossils (identified or
 * unidentified)": small 100, medium or plant 200, large 300, rare 500. Her transcript's trade branch
 * is text-only actions, so the trade plays here; right-click Trade and "I'd like to trade some
 * fossils." share it. As recorded (rsprox.net 3033, 3035; local capture 101660):
 * - More than one tier carried: "What fossils would you like to trade?", then a menu of the tiers
 *   carried only ("Large fossils.|Rare fossils."), then "How many?". One tier: "How many?" at once.
 * - An amount over the carried count trades what is carried (98 asked, 3 large fossils, 900).
 * - The numulites come with "All done. Would you like to trade in any more fossils?", then
 *   "Yes please." (the trade again) or "Goodbye." (the player's "Goodbye.").
 * - 0: "So you've changed your mind? Very well." No fossils: "It looks like you don't have any
 *   fossils to trade." Both go on to her main menu, from Talk-to and from Trade alike.
 *
 * Ours, for want of a source: plant fossils are traded as "Medium fossils." (the same 200; her menu has
 * no plant tier); noted fossils are not taken (no recording or Wiki line has them); a tier is taken
 * in inventory order.
 */

const NAME = "Fossil Collector";
const TRADE_OPTION = "I'd like to trade some fossils.";
const STANDARD_VARIANT = "standard-dialogue";

const WHICH = "What fossils would you like to trade?";
const HOW_MANY = "How many?";
const ALL_DONE = "All done. Would you like to trade in any more fossils?";
const CHANGED_MIND = "So you've changed your mind? Very well.";
const NO_FOSSILS = "It looks like you don't have any fossils to trade.";
const YES = "Yes please.";
const GOODBYE = "Goodbye.";

/** Chathead animations as recorded (rsprox.net 3035, 3033): chathap1, chatsad1, chatneu1. */
const HAPPY = 567;
const SAD = 610;
const PLAYER_NEUTRAL = 588;

/** The largest stack an inventory slot holds. */
const MAX_STACK = 2147483647;

/** Her tiers, in her menu's order: its option, the fossils' gameval names, numulites for each. */
const TIERS = [
  { option: "Small fossils.", names: [...numbered("fossil_small", 5), "fossil_small_unid"], numulites: 100 },
  { option: "Medium fossils.", names: [...numbered("fossil_medium", 5), ...numbered("fossil_plant", 5), "fossil_medium_unid"], numulites: 200 },
  { option: "Large fossils.", names: [...numbered("fossil_large", 5), "fossil_large_unid"], numulites: 300 },
  { option: "Rare fossils.", names: [...numbered("fossil_rare", 6), "fossil_rare_unid"], numulites: 500 },
];

let api;
let core;
let tierIds;

function numbered(prefix, count) {
  return Array.from({ length: count }, (_, i) => `${prefix}_${i + 1}`);
}

/** Each tier's fossil ids, from the cache's gameval names. */
function idsOf(tier) {
  tierIds ||= new Map(TIERS.map((t) => [t, t.names.map((name) => core.CacheDefinitions.getObjId(name)).filter((id) => id != null)]));
  return tierIds.get(tier);
}

function carried(player, tier) {
  const inventory = player.getInventory();
  return idsOf(tier).reduce((sum, id) => sum + inventory.getAmount(id), 0);
}

function tiersCarried(player) {
  return TIERS.filter((tier) => carried(player, tier) > 0);
}

function npcIdOf(npc) {
  return npc?.getId?.() ?? core.NpcIdentifiers.FOSSIL_COLLECTOR;
}

function say(player, npc, text, expression, next) {
  const { DialogueChainBuilder, NpcDialogue, ActionDialogue } = core;
  const chain = new DialogueChainBuilder().add(new NpcDialogue(0, npcIdOf(npc), text, NAME, expression));
  chain.add(new ActionDialogue(1, { execute: next }));
  player.getDialogueManager().startDialogues(chain);
}

function choose(player, options, onChoice) {
  const { DialogueChainBuilder, OptionDialogue } = core;
  const chain = new DialogueChainBuilder().add(new OptionDialogue(0, {
    executeOption: (option) => {
      const chosen = options[Number(option) - 1];
      if (chosen === undefined) player.getPacketSender().sendInterfaceRemoval();
      else onChoice(chosen);
    },
  }, ...options));
  player.getDialogueManager().startDialogues(chain);
}

/** Her Talk-to menu, where the trade's ends lead (recorded after "no fossils" and "changed your mind"). */
function mainMenu(player, npc) {
  const request = {
    player, npc, npcId: npcIdOf(npc), variant: STANDARD_VARIANT, exact: true,
    // Her Talk-to from its first menu on, without the greeting before it.
    select: (steps) => {
      const menu = steps.findIndex((step) => step.type === "choice");
      return menu < 0 ? undefined : steps.slice(menu);
    },
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (!request.handled) player.getPacketSender().sendInterfaceRemoval();
}

/**
 * Takes up to `wanted` of the tier, in inventory order, and pays for them. Returns how many.
 * Never more than the numulite stack has room to pay for: a stack is capped silently.
 */
function exchange(player, tier, wanted) {
  const inventory = player.getInventory();
  const room = Math.floor((MAX_STACK - inventory.getAmount(core.ItemIdentifiers.NUMULITE)) / tier.numulites);
  let left = Math.min(Math.floor(Number(wanted)) || 0, carried(player, tier), room);
  const taken = Math.max(left, 0);
  if (taken <= 0) return 0;
  const ids = new Set(idsOf(tier));
  for (let slot = 0; slot < inventory.capacity() && left > 0; slot++) {
    const item = inventory.get(slot);
    if (!item || !ids.has(item.getId())) continue;
    const amount = Math.min(left, item.getAmount());
    inventory.delete(item.getId(), amount);
    left -= amount;
  }
  inventory.adds(core.ItemIdentifiers.NUMULITE, taken * tier.numulites);
  inventory.refreshItems();
  return taken;
}

function askAmount(player, npc, tier) {
  // Closed first: the chatbox's own close would otherwise take the number prompt with it.
  player.getPacketSender().sendInterfaceRemoval();
  player.setEnteredAmountAction({
    acceptsZero: true, // recorded: 0 is answered ("So you've changed your mind?")
    execute: (amount) => {
      if (exchange(player, tier, amount) <= 0) {
        say(player, npc, CHANGED_MIND, SAD, () => mainMenu(player, npc));
        return;
      }
      say(player, npc, ALL_DONE, HAPPY, () => choose(player, [YES, GOODBYE], (answer) =>
        answer === YES ? trade(player, npc) : goodbye(player)));
    },
  });
  player.getPacketSender().sendEnterAmountPrompt(HOW_MANY);
}

function goodbye(player) {
  const { DialogueChainBuilder, PlayerDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, GOODBYE, PLAYER_NEUTRAL)));
}

/** The trade, from either entry. */
function trade(player, npc) {
  const tiers = tiersCarried(player);
  if (tiers.length === 0) {
    say(player, npc, NO_FOSSILS, SAD, () => mainMenu(player, npc));
  } else if (tiers.length === 1) {
    askAmount(player, npc, tiers[0]);
  } else {
    say(player, npc, WHICH, HAPPY, () => choose(player, tiers.map((tier) => tier.option), (option) =>
      askAmount(player, npc, TIERS.find((tier) => tier.option === option))));
  }
}

function tradeOption(event) {
  trade(event.player, event.npc);
  return true;
}

/** Her transcript's "I'd like to trade some fossils." plays the trade instead of its text-only steps. */
function tradeChoice(choice) {
  if (choice.option !== TRADE_OPTION || choice.definition?.getName?.() !== NAME) return;
  choice.end = true;
  trade(choice.player, choice.npc);
}

module.exports = {
  name: "FossilCollector",
  description: "The Fossil Collector at the Museum Camp trades numulites for Fossil Island fossils.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onNpcInteraction(NAME, { Trade: tradeOption });
    api.onCustomEvent("npc-dialogue:choice", tradeChoice);
  },
  _test: { TIERS, exchange, tiersCarried, trade, askAmount, goodbye },
};
