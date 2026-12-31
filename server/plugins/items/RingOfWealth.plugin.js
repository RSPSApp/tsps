const { PlayerDeathTask } = require("../../src/main/typescript/elvarg/game/task/impl/PlayerDeath");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { TeleportHandler } = require("../../src/main/typescript/elvarg/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../../src/main/typescript/elvarg/game/model/teleportation/TeleportType");
const { Equipment } = require("../../src/main/typescript/elvarg/game/model/container/impl/Equipment");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { RING_OF_WEALTH_DESTINATIONS, LOCKED_DESTINATION_MESSAGE } = require("./Teleports.Jewellery");
const { createChoices } = require("./jewellery/Choices.Jewellery");
const { gone } = require("../world/ScopedTalks");

const RING_OF_WEALTH_SCROLL = 12783;
const IMBUE_COST = 50000;
const COINS = 995;
const AUTO_COLLECT_ATTRIBUTE = "ring-of-wealth-auto-collect";
const INVENTORY_INTERFACE_ID = 3214;
const CHARGED_RINGS = new Map([
  [11980, { charges: 5, nextId: 11982, imbuedId: 20786 }],
  [11982, { charges: 4, nextId: 11984, imbuedId: 20787 }],
  [11984, { charges: 3, nextId: 11986, imbuedId: 20788 }],
  [11986, { charges: 2, nextId: 11988, imbuedId: 20789 }],
  [11988, { charges: 1, nextId: 2572, imbuedId: 20790 }],
  [20786, { charges: 5, nextId: 20787, imbuedId: 20786, imbued: true }],
  [20787, { charges: 4, nextId: 20788, imbuedId: 20787, imbued: true }],
  [20788, { charges: 3, nextId: 20789, imbuedId: 20788, imbued: true }],
  [20789, { charges: 2, nextId: 20790, imbuedId: 20789, imbued: true }],
  [20790, { charges: 1, nextId: 12785, imbuedId: 20790, imbued: true }],
  [21456, { charges: 5, nextId: 11982, imbuedId: 21458 }],
  [21457, { charges: 1, nextId: 2572, imbuedId: 21459 }],
  [21458, { charges: 5, nextId: 20787, imbuedId: 21458, imbued: true }],
  [21459, { charges: 1, nextId: 12785, imbuedId: 21459, imbued: true }],
]);
const UNCHARGED_RINGS = new Map([[2572, 11980], [12785, 20786]]);
const IMBUED_RING_IDS = new Set([12785, 20786, 20787, 20788, 20789, 20790, 21458, 21459]);
const UNIMBUED_RING_IDS = new Map([
  [12785, 2572], [20786, 11980], [20787, 11982], [20788, 11984], [20789, 11986], [20790, 11988],
  [21458, 21456], [21459, 21457],
]);
const RING_IDS = new Set([...CHARGED_RINGS.keys(), ...UNCHARGED_RINGS.keys()]);
const TELEPORTS = RING_OF_WEALTH_DESTINATIONS.map(({ label, tile, quest }) => ({ label, destination: new Location(...tile), quest }));
/**
 * The ring's options in the cache's order (item params 451-456: Miscellania, Grand Exchange,
 * Falador, Dondakan, Boss Log, Coin Collection), which both the inventory Rub submenu (by sub-op)
 * and the worn options follow.
 */
const ACTIONS = [
  { type: "teleport", teleport: TELEPORTS[1] },
  { type: "teleport", teleport: TELEPORTS[0] },
  { type: "teleport", teleport: TELEPORTS[2] },
  { type: "teleport", teleport: TELEPORTS[3] },
  { type: "boss-log" },
  { type: "coin-collection" },
];

function ringState(itemId) {
  return CHARGED_RINGS.get(Number(itemId)) ?? null;
}

function isRingOfWealth(itemId) {
  return RING_IDS.has(Number(itemId));
}

function isImbuedRingOfWealth(itemId) {
  return IMBUED_RING_IDS.has(Number(itemId));
}

function isWearingRingOfWealth(player) {
  const ring = player?.getEquipment?.()?.get?.(Equipment.RING_SLOT);
  return isRingOfWealth(ring?.getId?.());
}

function isWearingImbuedRingOfWealth(player) {
  const ring = player?.getEquipment?.()?.get?.(Equipment.RING_SLOT);
  return isImbuedRingOfWealth(ring?.getId?.());
}

function autoCollectCurrencies(player) {
  return player?.getAttribute?.(AUTO_COLLECT_ATTRIBUTE) !== false;
}

function refresh(player) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

function sourceMatches(player, event, item) {
  const container = event.interfaceId === Equipment.INVENTORY_INTERFACE_ID
    ? player.getEquipment()
    : player.getInventory();
  return container?.getItems?.()[event.slot] === item;
}

// Indexed by the number left after the teleport, including the spent ring.
const CHARGE_MESSAGES = [
  "run out of charges",
  "one charge left",
  "two charges left",
  "three charges left",
  "four charges left",
];

function consumeCharge(player, item) {
  const state = ringState(item.getId());
  if (!state) {
    return false;
  }
  // A plugin can make the use free ("jewellery:use-charge" { player, key, free }: Eternal Jeweller), as the other jewellery asks.
  const use = { player, key: "wealth", free: false };
  pluginApi?.emitCustomEvent("jewellery:use-charge", use);
  if (use.free) {
    player.sendMessage("<col=7f007f>No charges were used since it holds unlimited charges.</col>");
    return true;
  }
  item.setId(state.nextId);
  refresh(player);
  player.sendMessage(`<col=7f007f>Your Ring of Wealth has ${CHARGE_MESSAGES[state.charges - 1]}.</col>`);
  return true;
}

/** Set at register: the quest check and the refusal box need it outside the handlers' own `api`. */
let pluginApi = null;

function questComplete(player, key) {
  const query = { player, key, complete: false };
  pluginApi.emitCustomEvent("quest:is-complete", query);
  return query.complete === true;
}

function teleport(player, event, item, destination) {
  if (!sourceMatches(player, event, item)) {
    return;
  }
  if (!ringState(item.getId())) {
    player.sendMessage("Your ring of wealth has no charges left.");
    return;
  }
  // Miscellania and Dondakan's need their quests (Wiki), refused with the jewellery's shared line and no charge.
  const quest = TELEPORTS.find((entry) => entry.destination === destination)?.quest;
  if (quest && !questComplete(player, quest.key)) {
    const { DialogueChainBuilder, StatementDialogue } = pluginApi.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, LOCKED_DESTINATION_MESSAGE)));
    return;
  }
  // Members' dragonstone jewellery works through level 30 Wilderness, unlike spells.
  if (!TeleportHandler.checkReqs(player, destination, 30)) {
    return;
  }
  // The charge goes on arrival, like the other teleport jewellery (Jewellery.plugin.js).
  const ringId = item.getId();
  const confirmation = choices.confirmation(player, item);
  TeleportHandler.confirm(player, destination, () => TeleportHandler.teleport(player, destination, TeleportType.NORMAL, false, () => {
    const ring = findRing(player, confirmation.selected, ringId);
    if (ring) consumeCharge(player, ring);
  }), 30, confirmation);
}

/**
 * The carried ring on arrival: this object, or else one with the id it had when the teleport
 * started (moving it between the inventory and equipment can replace the object).
 */
function findRing(player, item, ringId) {
  const containers = [player.getEquipment(), player.getInventory()];
  for (const container of containers) {
    if (container.getItems().includes(item)) return item;
  }
  for (const container of containers) {
    const ring = container.getItems().find((other) => other?.getId?.() === ringId);
    if (ring) return ring;
  }
  return null;
}

function imbue(player, ring) {
  const state = ringState(ring.getId());
  const imbuedId = state?.imbuedId ?? (ring.getId() === 2572 ? 12785 : null);
  if (!imbuedId || isImbuedRingOfWealth(ring.getId())) {
    return false;
  }
  if (player.getInventory().getAmount(COINS) < IMBUE_COST) {
    player.sendMessage("You need 50,000 coins to imbue this ring.");
    return false;
  }
  player.getInventory().deleteNumber(RING_OF_WEALTH_SCROLL, 1);
  player.getInventory().deleteNumber(COINS, IMBUE_COST);
  ring.setId(imbuedId);
  refresh(player);
  player.sendMessage("You imbue your ring of wealth.");
  return true;
}

const choices = createChoices("RingOfWealth", () => pluginApi.core);
const CHATBOX = (162 << 16) | 568;
const MODAL_TYPES = new Set([0, 3]);
const offers = new Map();
const displaced = new WeakMap();

function covered(sender, offer) {
  const mount = sender.getSubInterfaceAt(CHATBOX);
  return mount && mount !== offer.mount;
}

function stillHere({ player, event, tile, serial, forceGeneration }) {
  return !choices.unavailable(player) && !gone(player) && player.getForceMovementGeneration?.() === forceGeneration
    && player.getTeleportSerial() === serial && tile.equals(player.getLocation())
    && event.item.getId() === event.itemId && sourceMatches(player, event, event.item);
}

// A creation menu can take the mount without replacing the chatbox owner.
// Forget our callback immediately, but never close the new occupant.
function retire(offer) {
  const { player } = offer, sender = player.getPacketSender();
  if (offers.get(player) !== offer) return;
  offers.delete(player);
  if (sender.getChatboxOwner() !== offer) return;
  pluginApi.core.MultiChatboxPrompt.forget(player);
  if (covered(sender, offer)) displaced.set(player, offer);
  else sender.closeChatboxFor(offer);
}

function checkOffer(offer) {
  const { player } = offer, sender = player.getPacketSender();
  if (sender.getChatboxOwner() !== offer || !pluginApi.core.MultiChatboxPrompt.getPending(player)
      || !stillHere(offer) || sender.hasInputPrompt()
      || player.getInterfaceId() > 0 || sender.getSubInterfaceAt(CHATBOX) !== offer.mount
      || sender.getOpenSubInterfaces().some(({ groupId, type }) =>
        groupId !== sender.getChatboxGroupId() && MODAL_TYPES.has(type))) retire(offer);
}

function beforeRingReply(input) {
  const { player, packet } = input;
  const offer = offers.get(player) ?? displaced.get(player);
  if (!offer || player.getPacketSender().getChatboxOwner() !== offer) return;
  // An amount or text answer clears the prompt before the next tick. Leave the answer to its handler.
  checkOffer(offer);
  if (packet?.type === "dialogue_continue" && packet.widgetId === pluginApi.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID
      && offers.get(player) !== offer) input.handled = true;
}

function ringWindow({ player, type }) {
  const offer = offers.get(player);
  if (offer && MODAL_TYPES.has(type)) checkOffer(offer);
}

function ringLogout({ player }) {
  const offer = offers.get(player);
  if (offer) retire(offer);
}

function closeRingMenus() {
  for (const offer of offers.values()) retire(offer);
}

function watchOffer(offer) {
  const { Task, TaskManager } = pluginApi.core;
  const { player } = offer, sender = player.getPacketSender();
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, offer, false); }
    execute() {
      if (offers.get(player) === offer) checkOffer(offer);
      if (offers.get(player) === offer) return;
      const occupied = covered(sender, offer);
      if (sender.getChatboxOwner() === offer && occupied && player.isRegistered()) return;
      if (displaced.get(player) === offer) displaced.delete(player);
      if (!occupied) sender.closeChatboxFor(offer);
      this.stop();
    }
  })());
}

function openTeleportPrompt(api, event) {
  const { player, item } = event;
  if (!ringState(item.getId())) {
    player.sendMessage("Your ring of wealth has no charges left.");
    return;
  }
  const sender = player.getPacketSender();
  const offer = { player, event, forceGeneration: player.getForceMovementGeneration?.(),
    tile: player.getLocation().clone(), serial: player.getTeleportSerial() };
  const shown = sender.withChatboxOwner(offer, () => api.sendMultiChatboxPrompt(
    player,
    "Where would you like to teleport to?",
    ...TELEPORTS.flatMap(({ label, destination }) => [
      label,
      () => {
        if (offers.get(player) !== offer) return;
        offers.delete(player);
        if (stillHere(offer)) teleport(player, event, item, destination);
      },
    ])
  ));
  if (!shown) return;
  // Unwatched bots may have no rendered mount. A later mount still invalidates the offer.
  offer.mount = sender.getSubInterfaceAt(CHATBOX);
  choices.trackMount(offer.mount);
  player.getMovementQueue().reset();
  offers.set(player, offer);
  watchOffer(offer);
}

function teleportForOption(option) {
  const normalized = String(option ?? "").toLowerCase();
  return TELEPORTS.find(({ label }) => normalized.startsWith(label.toLowerCase())) ?? null;
}

function actionForOption(option) {
  const teleportOption = teleportForOption(option);
  if (teleportOption) {
    return { type: "teleport", teleport: teleportOption };
  }
  const normalized = String(option ?? "").toLowerCase();
  if (normalized.startsWith("boss log")) {
    return { type: "boss-log" };
  }
  if (normalized.startsWith("coin collection")) {
    return { type: "coin-collection" };
  }
  return null;
}

function toggleAutoCollect(player) {
  const enabled = !autoCollectCurrencies(player);
  player.setAttribute?.(AUTO_COLLECT_ATTRIBUTE, enabled);
  player.sendMessage(`Your ring of wealth will ${enabled ? "now" : "no longer"} collect currency drops.`);
}

function handleRingAction(event, action) {
  if (!action) {
    return false;
  }
  event.handled = true;
  if (action.type === "teleport") {
    teleport(event.player, event, event.item, action.teleport.destination);
  } else if (action.type === "coin-collection") {
    toggleAutoCollect(event.player);
  } else {
    const open = { player: event.player, log: "boss", handled: false };
    pluginApi.emitCustomEvent("kill-log:open", open);
    if (!open.handled) event.player.sendMessage("Boss log is not available yet.");
  }
  return true;
}

/**
 * Wiki (Ring of wealth (i); Items Kept on Death): the imbue is always lost on death, kept ring or not, and becomes
 * 50,000 coins. Lost to a player, they are the killer's (an Ironman killer's go on the floor for the victim,
 * PlayerDeathTask.lootOwner). Any other death puts them with what the death loses (`extraDrops`): the grave, or the
 * floor where there is none. They used to go straight on the floor on every PvM death.
 * A death that keeps everything (an owner's or a developer's) keeps the imbue too.
 */
function removeImbueOnDeath(event, itemOnGroundManager) {
  const unimbuedId = UNIMBUED_RING_IDS.get(event.item?.getId?.());
  if (!unimbuedId || event.shouldDropItems === false) {
    return;
  }
  event.item.setId(unimbuedId);
  // LootKeys retains this event before the conversion. Its later decision must see
  // the normal ring's player-tradeability, while respecting kept/preset/safe deaths.
  event.dropEligible = event.shouldDropItems === true && event.kept !== true
    && event.item.isPlayerTradeable() && !event.item.isLostOnDeath();
  if (!PlayerDeathTask.allowsLoot(event.player, event.killer, COINS)) return;
  const coins = new Item(COINS, IMBUE_COST);
  const killer = event.killer;
  if (killer && killer !== event.player && killer.isPlayer?.() === true && killer.getInventory) {
    // A killer who had left the world before the death began is paid nothing.
    if (PlayerDeathTask.killerLeftBefore(event.player, killer)) return;
    if (PlayerDeathTask.lootOwner(event.player, killer) === killer) {
      PlayerDeathTask.giveKiller(killer, coins);
      pluginApi?.emitCustomEvent("persistence:save", { players: [event.player, killer], reason: "ring-of-wealth" });
    } else itemOnGroundManager.registerLocation(event.player, coins, event.location);
    return;
  }
  if (Array.isArray(event.extraDrops)) event.extraDrops.push(coins);
}

/** Read-only PvP preview: an unprotected imbued ring becomes its tradeable normal ring. */
function answerLostToPvpKiller(query) {
  const item = query?.item;
  const unimbuedId = UNIMBUED_RING_IDS.get(item?.getId?.());
  if (unimbuedId && !item.isLostOnDeath()
      && new Item(unimbuedId, item.getAmount(), item.getMeta()).isPlayerTradeable()) {
    query.lost = true;
  }
}

module.exports = {
  name: "RingOfWealth",
  description: "Handles the ring of wealth: charge counts, imbuing for 50,000 coins, teleport destinations, drop-collection settings and the ring's crumbling.",
  members: true,
  ACTIONS,
  register(api) {
    pluginApi = api;
    api.onCustomEvent("player:input", beforeRingReply);
    api.onCustomEvent("player:input", choices.checkCoveredChoice);
    api.onPlayerLogout(choices.retireChoice);
    api.onServerShutdown(choices.retireChoices);
    api.onCustomEvent("interface:opened", ringWindow);
    api.onPlayerLogout(ringLogout);
    api.onServerShutdown(closeRingMenus);
    const itemOnGroundManager = api.getItemOnGroundManager();
    api.onItemAction((event) => {
      if (!isRingOfWealth(event.itemId) || choices.unavailable(event.player)) {
        return;
      }
      const option = String(event.option ?? "").toLowerCase();
      const selectedAction = actionForOption(option);
      const submenuAction = Number.isInteger(event.subOpId)
        ? ACTIONS[event.subOpId - 1]
        : null;
      const equippedAction = event.interfaceId === Equipment.INVENTORY_INTERFACE_ID
        ? ACTIONS[event.clickType - 2]
        : null;
      if (!handleRingAction(event, selectedAction ?? submenuAction ?? equippedAction) &&
          (option === "rub" || (event.clickType === 1 && event.interfaceId !== Equipment.INVENTORY_INTERFACE_ID))) {
        event.handled = true;
        openTeleportPrompt(api, event);
      } else if (!event.handled && (option === "features" || event.clickType === 2)) {
        event.handled = true;
        api.sendMultiChatboxPrompt(
          event.player,
          "Ring of wealth features",
          `Currency collection: ${autoCollectCurrencies(event.player) ? "On" : "Off"}`,
          () => toggleAutoCollect(event.player),
          "Cancel",
          () => {}
        );
      } else if (!event.handled && event.clickType === 3) {
        event.handled = true;
        openTeleportPrompt(api, event);
      }
    });

    api.onItemOnItem((event) => {
      const ring = event.usedItemId === RING_OF_WEALTH_SCROLL ? event.usedWithItem
        : event.usedWithItemId === RING_OF_WEALTH_SCROLL ? event.usedItem
        : null;
      if (!ring || !isRingOfWealth(ring.getId()) || isImbuedRingOfWealth(ring.getId())) {
        return;
      }
      event.handled = true;
      imbue(event.player, ring);
    });

    api.onPlayerDeathItemDrop((event) => removeImbueOnDeath(event, itemOnGroundManager));
    api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
    require("./JewelleryPlaceholders")(api, [false, true].map(imbued =>
      [...CHARGED_RINGS].filter(([, state]) => Boolean(state.imbued) === imbued).map(([id]) => id)));
  },
  isWearingRingOfWealth,
  isWearingImbuedRingOfWealth,
  autoCollectCurrencies,
  _test: { CHARGED_RINGS, IMBUED_RING_IDS, TELEPORTS, consumeCharge, imbue, removeImbueOnDeath, ringState, teleport },
};
