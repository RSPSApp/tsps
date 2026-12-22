"use strict";

/** Wiki Echo identities/rewards with explicitly temporary normal combat controllers. */
module.exports = {
  name: "EchoBosses",
  members: true,
  description: "Leagues VI Echo encounters using normal-mechanics placeholders.",
  register(api) {
    require("./echobosses/Actors.EchoBosses").attach(api);
    require("./echobosses/Sessions.EchoBosses").attach(api);
    require("./echobosses/Loot.EchoBosses").attach(api);
    require("./echobosses/Progress.EchoBosses").attach(api);
    // Raging Echoes' khopesh, dogsword, Sunlight spear, Thousand-dragon ward and Sunlit bracers are Grid Master's items, with its effects.
    const { inRagingEchoes } = require("../items/EchoItems");
    require("./gridmaster/Weapons.GridMaster")(api, (player) => inRagingEchoes(api, player));
    require("./gridmaster/Items.GridMaster")(api);
  },
};
