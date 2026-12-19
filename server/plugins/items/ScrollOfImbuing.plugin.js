/**
 * Scroll of Imbuing on the rings the Nightmare Zone imbues (#8171). Wiki, Scroll of Imbuing: it imbues "similar
 * to the Nightmare Zone and Soul Wars", and "every item can be uncharged to return the scroll".
 *
 * The items are the cache's Emir's Arena forms: for each enum 815 pair (base -> nzone_<x>), the scroll makes
 * pvpa_<x> (rotg -> nzone_rotg 13202 -> pvpa_rotg 26764), as SalveAmulet does for the salve amulets. Black masks
 * and Slayer helmets are SlayerHelmet's and the salve amulets SalveAmulet's; this takes the rest (the rings).
 * Ours: the lines, from SalveAmulet's ("You imbue the salve amulet with the scroll.", "Remove the imbue?").
 */
const OWNED_ELSEWHERE = /^nzone_(black_mask|salve_amulet)/;

let api;
/** base id -> scroll-imbued id, and back. */
let imbued = new Map();
let bases = new Map();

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

function removeImbue(player, item, slot) {
  const inventory = player.getInventory();
  const base = bases.get(item.getId());
  if (base == null || item.isPresetItem() || inventory.getItems()[slot] !== item) return;
  const scroll = new api.core.Item(api.core.ItemIdentifiers.SCROLL_OF_IMBUING, 1);
  if (inventory.getAddableAmount(scroll) < 1) { inventory.full(); return; }
  inventory.add(scroll, false);
  item.setId(base);
  inventory.refreshItems();
}

/** Only the scroll's own forms; the Nightmare Zone's and Soul Wars' share the names and fall through. */
function uncharge({ player, item }) {
  if (!bases.has(item?.getId())) return false;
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
  for (const [base, nzone] of CacheDefinitions.getEnumValues(815)) {
    const gameval = names.get(Number(nzone));
    if (!gameval?.startsWith("nzone_") || OWNED_ELSEWHERE.test(gameval)) continue;
    const scrollForm = CacheDefinitions.getObjId(gameval.replace(/^nzone_/, "pvpa_"));
    if (Number.isInteger(scrollForm)) imbued.set(Number(base), scrollForm);
  }
  bases = new Map([...imbued].map(([base, form]) => [form, base]));
  for (const name of new Set([...bases.keys()].map((id) => CacheDefinitions.getItem(id)?.name).filter(Boolean))) {
    api.onItemAction(name, { Uncharge: uncharge });
  }
}

module.exports = {
  name: "ScrollOfImbuing",
  description: "Scroll of Imbuing on the Nightmare Zone's imbuable rings, and Uncharge giving the scroll back.",
  members: true,
  register(pluginApi) {
    pluginApi.onServerStartup(initialize.bind(null, pluginApi));
    pluginApi.onItemOnItem(imbue, { noted: false });
  },
  _test: { imbued: () => imbued },
};
