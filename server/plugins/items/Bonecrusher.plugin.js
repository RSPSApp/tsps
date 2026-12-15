module.exports = {
  name: "Bonecrusher",
  description: "Bonecrusher and bonecrusher necklace: while charged and active, crushes the bones a kill drops for Prayer XP, in full with the elite Morytania diary. The necklace also restores Prayer while worn.",
  members: true,
  register(api) {
    require("./bonecrusher/Charges.Bonecrusher")(api);
    require("./bonecrusher/Crushing.Bonecrusher")(api);
    require("./bonecrusher/Necklace.Bonecrusher")(api);
  },
};
