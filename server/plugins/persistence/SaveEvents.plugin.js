/** Critical content changes share the asynchronous backends and coalesce within an operation. */
const VALUABLE_ITEM_COINS = 10_000_000;
/** Bots that are never saved. */
const SKIP_PERSISTENCE_ATTRIBUTE = "bot-skip-persistence";
let api;

function bind(pluginApi) { api = pluginApi; }

/** `players` instead of `player`: items changed hands between them, so they are stored in one write. */
function request({ player, players, reason }) {
  if (players) api.core.GameConstants.PLAYER_PERSISTENCE.requestSaveTogether(players, reason);
  else if (player) api.core.GameConstants.PLAYER_PERSISTENCE.requestSave(player, reason);
}

/** "persistence:can-save" `{ players, allowed: true }`: `allowed` turns false when one of them can't be saved as they are now. */
function canSave(event) {
  for (const player of event.players) {
    if (player?.getAttribute?.(SKIP_PERSISTENCE_ATTRIBUTE) === true) continue;
    try {
      api.core.GameConstants.PLAYER_PERSISTENCE.checkSave?.(player);
    } catch (error) {
      event.allowed = false;
      console.error(`[persistence] ${player.getUsername()} can't be saved`, error);
    }
  }
}

function questCompleted({ player }) {
  request({ player, reason: "quest-completion" });
}

function shopPurchase({ player, currency }) {
  if (currency && currency !== "COINS") request({ player, reason: "reward-shop" });
}

function valuable(item, discard = false) {
  const definition = item.getDefinition();
  const collectible = { itemId: definition.unNote(), logged: false };
  const valueDefinition = definition.isNoted()
    ? api.core.ItemDefinition.forId(collectible.itemId) : definition;
  api.emitCustomEvent("collection-log:is-item", collectible);
  return (discard && (!item.isTradeable() || !item.isDropable())) || collectible.logged ||
    valueDefinition.getGrandExchangeValue() * item.getAmount() >= VALUABLE_ITEM_COINS;
}

function discarded({ player, item }) {
  if (valuable(item, true)) request({ player, reason: "valuable-item-discard" });
}

/** A stack taken off the floor. The one who takes it is linked with whoever it came from (SaveLinks), and a valuable one is stored at once. */
function taken({ player, groundItem, itemId, amount }) {
  if (!player) return;
  if (groundItem?.givers) api.core.GameConstants.PLAYER_PERSISTENCE.received(player, groundItem.givers);
  if (player.getAttribute?.(SKIP_PERSISTENCE_ATTRIBUTE) === true || !(itemId > 0 && amount > 0)) return;
  if (valuable(new api.core.Item(itemId, amount))) request({ player, reason: "valuable-item-pickup" });
}

function lootGenerated(event) {
  queueMicrotask(() => {
    if (event.drops?.some(drop => {
      const id = drop.itemId ?? drop.id;
      return id > 0 && drop.amount > 0 && valuable(new api.core.Item(id, drop.amount));
    })) request({ player: event.player, reason: "rare-drop" });
  });
}

module.exports = {
  name: "SaveEvents",
  description: "Requests an immediate player save after important events: quest completions, reward-shop purchases, valuable discards and valuable drops.",
  register(pluginApi) {
    bind(pluginApi);
    pluginApi.onCustomEvent("persistence:save", request);
    pluginApi.onCustomEvent("persistence:can-save", canSave);
    pluginApi.onCustomEvent("quest:completed", questCompleted);
    pluginApi.onCustomEvent("shop:purchase", shopPurchase);
    pluginApi.onCustomEvent("item:discarded", discarded);
    pluginApi.onCustomEvent("npc-drops:roll", lootGenerated);
    pluginApi.onCustomEvent("ground-items:taken", taken);
    // Into an open Looting bag, which isn't a take to the content that counts them.
    pluginApi.onCustomEvent("ground-items:stored", taken);
  },
};
