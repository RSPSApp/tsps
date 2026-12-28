/**
 * Item on item: every recipe in data/fletching.json starts here (Shared.Fletching.js has the
 * pairs, menus and timing). Celastrus bark's own Fletch option opens the knife menu too.
 */
const Shared = require("./Shared.Fletching");

let knifeId = null;
let barkId = null;
let sapId = null;
let litFireArrows = new Set();
/** Wiki (Bucket of bloodwood sap, oldid 15438221): lit fire arrows on the sap. */
const SAP_ON_LIT_ARROW = "The sap begins to violently shrivel from the fire. You cannot apply it to this arrow.";

function itemOnItem(event) {
  const pair = [event.usedItemId, event.usedWithItemId];
  if (pair.includes(sapId) && pair.some((id) => litFireArrows.has(id))) {
    event.player.sendMessage(SAP_ON_LIT_ARROW);
    event.handled = true;
    return;
  }
  if (Shared.handlePair(event.player, event.usedItemId, event.usedWithItemId)) event.handled = true;
}

function fletchBark({ player }) {
  Shared.handlePair(player, knifeId, barkId);
}

function stop({ player }) {
  Shared.stopFletching(player);
}

function init() {
  knifeId = Shared.itemId("KNIFE");
  barkId = Shared.itemId("CELASTRUS_BARK");
  sapId = Shared.itemId("BUCKET_OF_BLOODWOOD_SAP");
  litFireArrows = new Set(["BRONZE", "IRON", "STEEL", "MITHRIL", "ADAMANT", "RUNE", "AMETHYST", "DRAGON"]
    .map((metal) => Shared.itemId(`${metal}_FIRE_ARROW_LIT_`)));
}

function attach(api) {
  api.onItemOnItem(itemOnItem, { noted: false });
  api.onItemAction("Celastrus bark", { Fletch: fletchBark });
  api.onPlayerDisconnect(stop);
  api.onCustomEvent("level-up:popup-opened", Shared.pauseFletching);
  api.onCustomEvent("skilling:recipe-catalog", Shared.collectRecipes);
};

module.exports = { init, attach };
