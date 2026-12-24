/** The items of data/telegrab-refusals.json can't be taken by Telekinetic Grab: the cast is refused before any runes go. */
const { refuseTelegrab } = require("./NoTelegrab");
const { refusals } = require("./data/telegrab-refusals.json");

module.exports = {
  name: "TelegrabRefusals",
  description: "Quest items, Karamjan rum and achievement diary rewards can't be taken with Telekinetic Grab.",
  members: false,
  register(api) {
    const Items = api.core.ItemIdentifiers;
    for (const { items, message } of refusals) {
      const ids = new Set(items.map((name) => Items[name]));
      refuseTelegrab(api, (_player, groundItem) => ids.has(groundItem.getItem().getId()), message);
    }
  },
};
