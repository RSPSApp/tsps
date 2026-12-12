"use strict";

/**
 * Untradeables that break on a PvP death, and Perdu, who repairs, locks and unlocks them
 * (https://oldschool.runescape.wiki/w/(broken), docs/broken-items.md). Each part lives in
 * ./brokenitems/.
 */
const Common = require("./brokenitems/Common.BrokenItems");

function wearableForm(event) {
  const form = Common.lookup(event.itemId)?.form;
  if (form?.repairsTo != null) event.wearableId = form.repairsTo;
}

function preservesInstance(event) {
  if (event.action === "use" && event.target?.kind === "npc" && event.target.name === "Perdu"
    && Common.lookup(event.item.getId())) event.preserves = true;
}

module.exports = {
  name: "BrokenItems",
  description: "Untradeable items that break on a PvP death, and Perdu, who repairs, locks and unlocks them.",
  register(api) {
    Common.init(api);
    api.onCustomEvent("item:wearable-form", wearableForm);
    api.onCustomEvent("item:preserves-instance", preservesInstance);
    require("./brokenitems/Death.BrokenItems")(api);
    require("./brokenitems/Perdu.BrokenItems")(api);
  },
};
