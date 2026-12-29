"use strict";

/**
 * Thermonuclear smoke devil, the smoke devil boss south-west of Castle Wars
 * (Wiki: Thermonuclear smoke devil; docs/thermonuclear-smoke-devil.md): the multicombat
 * boss room with its crevice entrance, and the fight - a single typeless magical-ranged
 * style (max 8, speed 2, range 8) with the captured smoke projectile, enforced facemask
 * rule and 93 Slayer level. Drops, spawns and kill counting already exist in
 * data/definitions and plugins; this plugin only adds the missing behaviour.
 *
 * The room refuses attacks off-task (Area.ThermonuclearSmokeDevil.js); rented private
 * instances are a follow-up, not implemented here.
 */
const Banks = require("./Banks.Bosses");
const Common = require("./thermonuclear/Common.ThermonuclearSmokeDevil");
const Fight = require("./thermonuclear/Fight.ThermonuclearSmokeDevil");
const Typeless = require("./thermonuclear/Typeless.ThermonuclearSmokeDevil");
const Area = require("./thermonuclear/Area.ThermonuclearSmokeDevil");
const Entrance = require("./thermonuclear/Entrance.ThermonuclearSmokeDevil");

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const bossFight = {
  npc: "Thermonuclear smoke devil",
  bank: Banks.CASTLE_WARS,
  lair: { ...Common.LAIR, z: 0 },
  // Its spawn, out of sight of the crevice.
  centre: Common.DATA.spawnTile,
  // Its one attack ignores protection prayers (Typeless.ThermonuclearSmokeDevil.js): there is no style to name.
  // `outer`: the cave's mouth above ground, where Breive stops whoever has no protection from the smoke.
  entrance: {
    object: "Crevice", tile: Common.OUTSIDE_TILE, options: { public: "Use" },
    outer: { object: "Smoky cave", option: "Enter", tile: [2412, 3060, 0], to: [2404, 9415, 0] },
  },
  exit: { object: "Crevice", option: "Use" },
};

module.exports = {
  bossFight,
  name: "ThermonuclearSmokeDevil",
  description: "The Thermonuclear smoke devil boss room by Castle Wars: crevice entrance, 93 Slayer requirement, facemask rule and its single ranged-magic attack.",
  members: true,
  register(api) {
    Common.init(api);
    Fight.attach(api);
    Typeless.attach(api);
    Area.attach(api);
    Entrance.attach(api);
    require("./thermonuclear/Echo.ThermonuclearSmokeDevil").attach(api);
  },
};
