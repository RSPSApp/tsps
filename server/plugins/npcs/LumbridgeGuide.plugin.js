module.exports = {
  name: "LumbridgeGuide",
  description: "Plays the Lumbridge Guide's live dialogue and answers its conditions: first or later greeting, owed experience, and the Amulet of the Eye recovery.",
  register(api) {
    require("./lumbridgeguide/Dialogue.LumbridgeGuide")(api);
  },
};
