/**
 * Construction: the shared `api.core`, filled in by the plugin before the other construction
 * files load, plus the plugin's own `api`. The files destructure what they need from it at
 * load time.
 */
module.exports = {
  ANY_NAILS_OBJ: 32923, // The furniture table's generic nails item.
  // Wiki (Nails): with several kinds carried, the higher tier goes first.
  nailIds(items) {
    return [items.DRAGON_NAILS, items.RUNE_NAILS, items.ADAMANTITE_NAILS, items.MITHRIL_NAILS,
      items.BLACK_NAILS, items.STEEL_NAILS, items.IRON_NAILS, items.BRONZE_NAILS];
  },
  init(api) {
    Object.assign(module.exports, api.core, { api });
  },
};
