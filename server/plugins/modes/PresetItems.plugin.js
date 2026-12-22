/**
 * Players' saved presets and the preset copies they carry outlast PvP mode: a world that turns
 * PvpMode off (the shipped world.json does) keeps the saved presets in its saves, for when it is
 * turned on again, and still refuses to bank a preset's free copy.
 */
const Presets = require("./pvp/Presets.PvpMode");

module.exports = {
  name: "PresetItems",
  description: "Keeps players' saved presets in their saves and preset copies out of the bank, whether or not PvP mode is on.",
  register(api) {
    Presets.registerPlayerData(api);
  },
};
