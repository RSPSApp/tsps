/**
 * Sawmill operators (https://oldschool.runescape.wiki/w/Sawmill), from
 * plugins/npcs/data/sawmill.json, as captured:
 * - Buy-plank (and Talk-to's "Yes, please make me some planks.") opens the skillmulti menu:
 *   "How many do you wish to make?", "Wood - 100gp" ... "Rosewood - 7,500gp", at most the logs
 *   carried, opening on the last amount chosen;
 * - the choice is made on the spot, plank by plank: the coins, a log, then the plank in the
 *   first free slot, until the amount, the logs or the coins run out. Without logs: "You'll
 *   need to bring me some more logs."; coins running short: "Those planks cost 1500 coins. You
 *   don't have enough money for all of them.";
 * - a sawmill coupon for the log's plank pays that plank's fee instead of the coins, one per log,
 *   and is used before a voucher, which is then kept (Wiki, Sawmill coupon). The choice ends with
 *   "You redeem 27 sawmill coupons to pay for some planks." (spam, as captured);
 * - a sawmill voucher carried, with room for the extra plank, doubles one log's planks (Wiki);
 * - a log used on an operator makes one plank straight away;
 * - a carried plank sack takes the planks before the inventory (Wiki, since 1 November 2023).
 * On a free world he only helps in Dragon Slayer I (sawmill/FreeWorld.Sawmill.js).
 * Trade and Talk-to's housing supplies open the "Construction supplies" shop (shops.json).
 */
const fs = require("fs");
const path = require("path");
const FreeWorld = require("./sawmill/FreeWorld.Sawmill");

const LAST_AMOUNT_ATTRIBUTE = "sawmill:last-amount";
const SAWDUST_LIFETIME = 200; // rsprox3225: public quantity1,199ticks left on its first tick.

let api = null;
let core = null;
let DATA = null;
/** The free world's operator, on a free world. */
let freeWorld = null;

/** The data, read on first use through api.core's definitions path. */
function data() {
  if (!DATA) DATA = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "sawmill.json"), "utf8"));
  return DATA;
}

const priceLabel = (plank) => `${plank.name} - ${plank.cost.toLocaleString("en-US")}gp`;

function logsHeld(player) {
  return data().planks.reduce((sum, plank) => sum + player.getInventory().getAmount(plank.log), 0);
}

function say(player, npcId, text) {
  const { DialogueChainBuilder, NpcDialogue, EndDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, npcId, text),
    new EndDialogue(1),
  ));
}

/** A carried plank sack takes the plank first (Wiki; "storage:gather"); otherwise the inventory does. */
function givePlank(player, plankId) {
  const request = { player, itemId: plankId, amount: 1, stored: 0 };
  api.emitCustomEvent("storage:gather", request);
  if (request.stored === 0) player.getInventory().adds(plankId, 1);
}

/**
 * Plank by plank until the amount, the logs or the coins and coupons run out. A log with its
 * coupon carried spends the coupon instead of the coins and makes one plank, the voucher kept
 * (Wiki: coupons can't be combined with a voucher and are used first); otherwise vouchers double
 * a log. Without `extras` neither is taken.
 */
function convert(player, npcId, plank, amount, { extras = true } = {}) {
  const { coins, voucher, messages, diary } = data();
  const inventory = player.getInventory();
  if (!inventory.contains(plank.log)) {
    say(player, npcId, messages.noLogs);
    return 0;
  }
  let made = 0;
  let redeemed = 0;
  let shortOfCoins = false;
  for (let i = 0; i < amount && inventory.contains(plank.log); i++) {
    if (extras && plank.coupon && inventory.contains(plank.coupon)) {
      inventory.delete(plank.coupon, 1);
      inventory.delete(plank.log, 1);
      givePlank(player, plank.plank);
      made += 1;
      redeemed += 1;
      continue;
    }
    if (inventory.getAmount(coins) < plank.cost) {
      shortOfCoins = true;
      break;
    }
    inventory.delete(coins, plank.cost);
    inventory.delete(plank.log, 1);
    const doubled = extras && inventory.contains(voucher) && inventory.getFreeSlots() >= 2;
    if (doubled) inventory.delete(voucher, 1);
    givePlank(player, plank.plank);
    if (doubled) givePlank(player, plank.plank);
    made += doubled ? 2 : 1;
  }
  // rsprox 20261105T005429 tick 9698: one spam line for the whole choice, on its tick.
  if (redeemed > 0) {
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, messages.couponsRedeemed.replace("{count}", String(redeemed)));
  }
  if (shortOfCoins) say(player, npcId, messages.noCoins.replace("{cost}", String(plank.cost)));
  if (made > 0) {
    // `sawmill:planks-made` { player, npcId, itemId, amount }: the planks of one choice, on its tick (the
    // league's "Turn any Logs Into a Plank" completes there, rsprox 237/1103 tick 485).
    api.emitCustomEvent("sawmill:planks-made", { player, npcId, itemId: plank.plank, amount: made });
    const floor = api.getItemOnGroundManager(), location = player.getLocation().clone(), area = player.getPrivateArea();
    if (!floor.getGroundItem(null, core.ItemIdentifiers.SAWDUST, location, area)) {
      const dust = new core.ItemOnGround(core.GroundItemState.SEEN_BY_EVERYONE, undefined, location,
        new core.Item(core.ItemIdentifiers.SAWDUST, 1), false, -1, area);
      dust.setDespawnDelay(SAWDUST_LIFETIME);
      floor.register(dust);
    }
  }
  if (made > 0 && plank.plank === diary.anyPlank.plank) api.emitCustomEvent("diary:task", { player, diary: diary.anyPlank.diary, task: diary.anyPlank.task });
  if (plank.plank === diary.mahogany.plank && made >= diary.mahogany.count) {
    api.emitCustomEvent("diary:task", { player, diary: diary.mahogany.diary, task: diary.mahogany.task });
  }
  return made;
}

function openPlankMenu(player, npcId) {
  if (freeWorld) { freeWorld.openMenu(player, npcId); return; }
  const { planks } = data();
  openMenu(player, npcId, planks, logsHeld(player), (amount, logId) => {
    player.setAttribute(LAST_AMOUNT_ATTRIBUTE, amount);
    convert(player, npcId, planks.find((plank) => plank.log === logId), amount);
  });
}

/** The amount menu over `planks`; `choose` gets the amount and the log. */
function openMenu(player, npcId, planks, maxAmount, choose) {
  const { title, menuMode } = data();
  const remembered = Number(player.getAttribute(LAST_AMOUNT_ATTRIBUTE));
  const menu = new core.CreationMenu(title, planks.map((plank) => plank.log), {
    execute(logId, amount) {
      choose(amount, logId);
    },
  }, {
    labels: planks.map(priceLabel),
    maxAmount,
    lastAmount: Number.isInteger(remembered) && remembered > 0 ? remembered : maxAmount,
    mode: menuMode,
  });
  player.getPacketSender().sendCreationMenu(menu);
}

/** A log used on an operator becomes one plank on the spot, as captured (no menu). */
function useLogOnOperator(event) {
  const name = (event.definition ?? event.target?.getDefinition?.())?.getName?.();
  const plank = data().planks.find((entry) => entry.log === event.itemId);
  if (!plank || !data().operators.includes(name)) return;
  event.handled = true;
  convert(event.player, event.npcId ?? event.target.getId(), plank, 1);
}

function buyPlank({ player, npc }) {
  openPlankMenu(player, npc.getId());
  return true;
}

/**
 * Talk-to's "Yes, please make me some planks." ends in the transcript's Plank-making action. The
 * conversation closes the chatbox as it ends, so the menu opens the tick after.
 */
function plankMaking(event) {
  if (event.action !== "open_interface" || event.target !== "Plank-making") return;
  if (!data().operators.includes(event.npc?.getDefinition?.()?.getName?.() ?? event.definition?.getName?.())) return;
  event.handled = true;
  event.end = true;
  const { player } = event;
  const npcId = event.npc?.getId?.() ?? event.npcId;
  // Walk-to resets cancel player-indexed tasks, including this deferred menu.
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, player.getIndex(), false);
    }
    execute() {
      this.stop();
      if (player.isRegistered() && !player.getDialogueManager().isActive()
        && !player.getPacketSender().hasInterruptibleInterface()) openPlankMenu(player, npcId);
    }
  })());
}

function start(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

module.exports = {
  priceLabel,
  name: "Sawmill",
  description: "Sawmill operators: Buy-plank turns logs and coins into planks, with the amount menu and the Wiki's refusal messages.",
  register(pluginApi) {
    pluginApi.onServerStartup(() => start(pluginApi));
    pluginApi.onCustomEvent("npc-dialogue:action", plankMaking);
    pluginApi.persistAttribute(FreeWorld.MADE_ATTRIBUTE, 0);
    if (!pluginApi.core.WorldDefinition.isMembersWorld()) {
      freeWorld = FreeWorld.register(pluginApi, { data, convert, openMenu });
      return;
    }
    pluginApi.onNpcInteraction("Sawmill operator", { "Buy-plank": buyPlank });
    pluginApi.onNpcInteraction("Sawmill Operator", { "Buy-plank": buyPlank });
    pluginApi.onItemOnNpc(useLogOnOperator, { noted: false });
  },
  _test: { start, convert, useLogOnOperator, openPlankMenu, plankMaking, priceLabel, data, LAST_AMOUNT_ATTRIBUTE },
};
