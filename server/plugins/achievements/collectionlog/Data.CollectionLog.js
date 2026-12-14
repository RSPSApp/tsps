/**
 * What the collection log holds, read from the cache (loaded on first use):
 *   tab structs 471-475: param 682 name, 683 enum (category key -> category struct), 684 tab index
 *   category struct:     param 689 name, 690 enum (position -> item)
 * A category's "global" number (the search list's third argument, as captured) is its key plus
 * the key ranges of the tabs before it: bosses 0-56, raids 57-59, clues 60-70, minigames 71-92,
 * other 93-123.
 */
const TAB_STRUCTS = [471, 472, 473, 474, 475];
/** The cache fields that make two ids the same physical item, not two items with a shared name. */
const IDENTITY_FIELDS = [
  "examine", "price", "weight", "model", "resizeX", "resizeY", "resizeZ", "ambient", "contrast",
  "isTradable", "isUntradable", "note", "notedId", "unnotedId", "wearPos", "wearPos2",
];

let CacheDefinitions;
let data = null;

function load() {
  if (data) return data;
  const tabs = [];
  const categoriesByStruct = new Map();
  const categoriesByItem = new Map();
  let offset = 0;
  for (const struct of TAB_STRUCTS) {
    const params = CacheDefinitions.getStructParams(struct);
    const tab = { struct, index: Number(params.get(684)), name: String(params.get(682)), categories: [], offset };
    for (const [key, categoryStruct] of CacheDefinitions.getEnumValues(Number(params.get(683)))) {
      const categoryParams = CacheDefinitions.getStructParams(Number(categoryStruct));
      const items = [...CacheDefinitions.getEnumValues(Number(categoryParams.get(690))).values()].map(Number);
      const category = { key: Number(key), struct: Number(categoryStruct), name: String(categoryParams.get(689)), items, tab };
      tab.categories.push(category);
      categoriesByStruct.set(category.struct, category);
      for (const item of new Set(items)) {
        if (!categoriesByItem.has(item)) categoriesByItem.set(item, []);
        categoriesByItem.get(item).push(category);
      }
    }
    tab.categories.sort((a, b) => a.key - b.key);
    tab.maxKey = Math.max(...tab.categories.map((category) => category.key));
    offset += tab.maxKey + 1;
    tabs.push(tab);
  }
  tabs.sort((a, b) => a.index - b.index);
  // The log counts an item once however many categories list it, and a tab's count takes only the
  // items no earlier tab has: an Abyssal dagger (Abyssal Sire and Slayer) moves Bosses, not Other.
  // As captured, the five tab maximums always add up to collection_count_max.
  const counted = new Set();
  for (const tab of tabs) {
    tab.items = new Set(tab.categories.flatMap((category) => category.items).filter((item) => !counted.has(item)));
    tab.items.forEach((item) => counted.add(item));
  }
  // A cache can carry older or unused copies of the same item (a second "Coal bag", 764, before the
  // real 12019). An id that is not itself a log slot, but whose name belongs to exactly one slot and
  // whose cache definition is otherwise identical (model, examine, price, weight and so on), is that
  // slot's alias, so content that grants the copy still fills the log. Names shared by several slots
  // (the many "Chompy bird hat" ids) are left alone, and placeholders own nothing.
  const loggedByName = new Map();
  for (const itemId of categoriesByItem.keys()) {
    const name = CacheDefinitions.getItem(itemId)?.name;
    if (!name || name === "null") continue;
    loggedByName.set(name, [...(loggedByName.get(name) ?? []), itemId]);
  }
  const aliasById = new Map();
  for (let itemId = 0; itemId < CacheDefinitions.getCounts().items; itemId++) {
    if (categoriesByItem.has(itemId)) continue;
    const item = CacheDefinitions.getItem(itemId);
    if (!item || !item.name || item.name === "null" || item.placeholderTemplate >= 0) continue;
    // A noted copy links to its unnoted item through `note`; that item may itself be an alias.
    if (item.noteTemplate >= 0) {
      const base = item.note;
      const slot = categoriesByItem.has(base) ? base : aliasById.get(base);
      if (slot != null) aliasById.set(itemId, slot);
      continue;
    }
    const logged = loggedByName.get(item.name);
    if (logged?.length !== 1) continue;
    // A released item with its own bank placeholder is not a copy, except a pet variant, which is
    // the same collection-log slot as the base pet.
    if (item.placeholder >= 0) {
      const categories = categoriesByItem.get(logged[0]) ?? [];
      const petSlot = categories.some((category) => category.name === "All Pets" || category.name === "Skilling Pets");
      if (!petSlot) continue;
    }
    const slot = CacheDefinitions.getItem(logged[0]);
    if (slot && IDENTITY_FIELDS.every((field) => item[field] === slot[field])) aliasById.set(itemId, logged[0]);
  }
  const maxCategorySize = Math.max(...tabs.flatMap((tab) => tab.categories.map((category) => category.items.length)));
  data = {
    tabs, categoriesByStruct, categoriesByItem, aliasById,
    categoryTotal: offset, itemTotal: categoriesByItem.size, maxCategorySize,
  };
  return data;
}

const tabs = () => load().tabs;
/** The log slot an item fills: its own id, a same-named variant's id, or null when it isn't logged. */
function logItemId(itemId) {
  const id = Number(itemId);
  const loaded = load();
  return loaded.categoriesByItem.has(id) ? id : loaded.aliasById.get(id) ?? null;
}
const isLogged = (itemId) => logItemId(itemId) != null;
/** The categories of an item, aliases included. */
function categoriesOf(itemId) {
  const id = logItemId(itemId);
  return id == null ? [] : load().categoriesByItem.get(id) ?? [];
}
const categoryByKey = (tab, key) => tab.categories.find((category) => category.key === key) ?? null;
const globalIndex = (category) => category.tab.offset + category.key;
/** The category a search result's global number points to, or null. */
function categoryByGlobal(global) {
  const tab = tabs().find((candidate) => global >= candidate.offset && global <= candidate.offset + candidate.maxKey);
  return tab ? categoryByKey(tab, global - tab.offset) : null;
}

module.exports = function attachData(api) {
  CacheDefinitions = api.core.CacheDefinitions;
};

/** An item's cache name, or undefined. */
function itemName(itemId) {
  return CacheDefinitions.getItem(itemId)?.name;
}

Object.assign(module.exports, { TAB_STRUCTS, itemName, load, tabs, logItemId, isLogged, categoriesOf, categoryByKey, globalIndex, categoryByGlobal });
