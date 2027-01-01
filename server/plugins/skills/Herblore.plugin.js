/**
 * Herblore (https://oldschool.runescape.wiki/w/Herblore): cleaning grimy herbs, mixing potions
 * and grinding secondaries with a pestle and mortar, from plugins/skills/data/herblore.json and
 * rsprox captures. See docs/herblore.md; the custom events it answers are in
 * herblore/Events.Herblore.js.
 */
module.exports = {
  name: "Herblore",
  config: {
    "Herblore:tickRateMultiplier": require("./SkillActions").tickRateConfig("mixing and grinding"),
  },
  description: "Herblore: cleaning grimy herbs, mixing potions, grinding secondaries with a pestle and mortar, and Guthix balance.",
  members: true,
  register(api) {
    api.onCustomEvent("herblore:register", require("./herblore/Common.Herblore").register);
    require("./herblore/Events.Herblore")(api);
    require("./herblore/Cleaning.Herblore")(api);
    require("./herblore/Mixing.Herblore")(api);
    require("./herblore/Grinding.Herblore")(api);
    require("./herblore/Coconut.Herblore")(api);
    require("./herblore/Tar.Herblore")(api);
    require("./herblore/GuthixBalance.Herblore")(api);
  },
};
