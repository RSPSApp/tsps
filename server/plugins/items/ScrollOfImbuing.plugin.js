/**
 * Scroll of Imbuing on the rings the Nightmare Zone imbues (#8171), and Uncharge on every imbued item. Wiki, Scroll
 * of Imbuing: it imbues "similar to the Nightmare Zone and Soul Wars", and "every item can be uncharged to return
 * the scroll".
 *
 * The items are the cache's Emir's Arena forms: for each enum 815 pair (base -> nzone_<x>), the scroll makes
 * pvpa_<x> (rotg -> nzone_rotg 13202 -> pvpa_rotg 26764), as SalveAmulet does for the salve amulets. Black masks
 * and Slayer helmets are SlayerHelmet's and the salve amulets SalveAmulet's; this takes the rest (the rings).
 *
 * Uncharge gives back what that form's imbue cost: nzone_<x> its Nightmare Zone points, sw_<x> its Zeal Tokens
 * (Wiki, Nightmare Zone and Soul Wars Reward Shop, 10 April 2024: "Manually uncharging an imbued item will refund
 * 100% of the points", "items imbued at the Nightmare Zone cannot be unimbued for Zeal Tokens, nor vice versa"),
 * pvpa_<x> the scroll. The price is today's, halved with the Hard Combat Achievement rewards (Wiki, Black mask (i)).
 * An nzone_<x> item is marked (NMZ_IMBUED_META) when it is imbued with points, and only a marked one is paid back:
 * without the mark, as on one imbued before it existed, it stays imbued. The Nightmare Zone's black masks stay with
 * SlayerHelmet, which has its own mark, and the scroll's salve amulets with SalveAmulet.
 * Ours: the lines, from SalveAmulet's ("You imbue the salve amulet with the scroll.", "Remove the imbue?"); the
 * refusal when there is no mark or the points would pass their cap; and a ring of suffering keeping its recoil
 * charges. The Wiki, Ring of suffering (i): "If a player uncharged the ring, the recoil rings stored will not be
 * refunded", which can mean that they stay in the ring or that they are lost.
 */
const OWNED_ELSEWHERE = /^nzone_(black_mask|salve_amulet)/;
const UNCHARGED_ELSEWHERE = /^(nzone_black_mask|pvpa_salve_amulet)/;
const NMZ_IMBUED_META = "scroll-of-imbuing:nmz-imbued";
const CANT_REFUND = "You can't be refunded for that right now, so it stays imbued.";

let api;
/** base id -> scroll-imbued id. */
let imbued = new Map();
/** imbued id -> { base, giveBack }: what Uncharge makes of it, and how it gives back what the imbue cost. */
let uncharged = new Map();

function isScroll(id) {
  const I = api.core.ItemIdentifiers;
  return id === I.SCROLL_OF_IMBUING || id === I.SCROLL_OF_IMBUING_2;
}

function imbue(event) {
  if (event.handled) return;
  const first = isScroll(event.usedItemId), second = isScroll(event.usedWithItemId);
  if (first === second) return;
  const item = first ? event.usedWithItem : event.usedItem;
  const scroll = first ? event.usedItem : event.usedWithItem;
  const result = imbued.get(item?.getId());
  if (result == null) return;
  const inventory = event.player.getInventory();
  const scrollSlot = inventory.getItems().indexOf(scroll);
  if (!scroll || scrollSlot < 0 || scroll.getAmount() < 1 || !inventory.getItems().includes(item)) return;
  if (item.isPresetItem() || scroll.isPresetItem()) return;
  event.handled = true;
  const name = api.core.CacheDefinitions.getItem(item.getId())?.name ?? "item";
  inventory.deleteAtSlot(scrollSlot, 1, false);
  // The ring keeps what it carries (a ring of suffering's recoil charges).
  item.setId(result);
  inventory.refreshItems();
  event.player.sendMessage(`You imbue the ${name.toLowerCase()} with the scroll.`);
}

/** "nightmare-zone:imbued": marks an item whose Uncharge is this plugin's as imbued with points. */
function markNmzImbue({ item, imbuedItemId }) {
  if (uncharged.has(Number(imbuedItemId))) item?.setMetaValue(NMZ_IMBUED_META, true);
}

/** Each gives back what the imbue cost, or says why it can't and answers false. */
function returnScroll(player) {
  const inventory = player.getInventory();
  const scroll = new api.core.Item(api.core.ItemIdentifiers.SCROLL_OF_IMBUING, 1);
  if (inventory.getAddableAmount(scroll) < 1) { inventory.full(); return false; }
  inventory.add(scroll, false);
  return true;
}

function refund(event, player, baseItemId, item) {
  const request = { player, baseItemId, imbuedItemId: item.getId(), refunded: null };
  api.emitCustomEvent(event, request);
  if (request.refunded == null) player.sendMessage(CANT_REFUND);
  return request.refunded != null;
}

function refundPoints(player, baseItemId, item) {
  if (item.getMetaValue(NMZ_IMBUED_META) !== true) {
    player.sendMessage(CANT_REFUND);
    return false;
  }
  if (!refund("nightmare-zone:refund-imbue", player, baseItemId, item)) return false;
  item.setMetaValue(NMZ_IMBUED_META, undefined);
  return true;
}

const GIVE_BACK = {
  nzone_: refundPoints,
  sw_: refund.bind(null, "soul-wars:refund-imbue"),
  pvpa_: returnScroll,
};

function removeImbue(player, item, slot) {
  const inventory = player.getInventory();
  const form = uncharged.get(item.getId());
  if (!form || item.isPresetItem() || inventory.getItems()[slot] !== item) return;
  if (!form.giveBack(player, form.base, item)) return;
  item.setId(form.base);
  inventory.refreshItems();
}

/** Forms another plugin uncharges share the names and fall through. */
function uncharge({ player, item }) {
  if (!uncharged.has(item?.getId())) return false;
  if (item.isPresetItem()) return true;
  const slot = player.getInventory().getItems().indexOf(item);
  if (slot < 0) return false;
  api.sendMultiChatboxPrompt(player, "Remove the imbue?", "Yes.", () => removeImbue(player, item, slot), "No.", () => {});
  return true;
}

function initialize(pluginApi) {
  api = pluginApi;
  const { CacheDefinitions } = api.core;
  const names = CacheDefinitions.getObjNames();
  imbued = new Map();
  uncharged = new Map();
  for (const [base, nzone] of CacheDefinitions.getEnumValues(815)) {
    const gameval = names.get(Number(nzone));
    if (!gameval?.startsWith("nzone_")) continue;
    for (const [prefix, giveBack] of Object.entries(GIVE_BACK)) {
      const name = gameval.replace(/^nzone_/, prefix);
      const form = CacheDefinitions.getObjId(name);
      if (!Number.isInteger(form)) continue;
      if (!UNCHARGED_ELSEWHERE.test(name)) uncharged.set(form, { base: Number(base), giveBack });
      if (prefix === "pvpa_" && !OWNED_ELSEWHERE.test(gameval)) imbued.set(Number(base), form);
    }
  }
  for (const name of new Set([...uncharged.keys()].map((id) => CacheDefinitions.getItem(id)?.name).filter(Boolean))) {
    api.onItemAction(name, { Uncharge: uncharge });
  }
}

module.exports = {
  name: "ScrollOfImbuing",
  description: "Scroll of Imbuing on the Nightmare Zone's imbuable rings, and Uncharge on every imbued item, giving back its points, Zeal Tokens or scroll.",
  members: true,
  register(pluginApi) {
    pluginApi.onServerStartup(initialize.bind(null, pluginApi));
    pluginApi.onItemOnItem(imbue, { noted: false });
    pluginApi.onCustomEvent("nightmare-zone:imbued", markNmzImbue);
  },
  _test: { imbued: () => imbued },
};
