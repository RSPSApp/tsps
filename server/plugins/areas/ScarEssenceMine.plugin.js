"use strict";

/**
 * The Scar essence mine (docs/scar-essence-mine.md): the way in from the Scar, Hagus, the amalgamations, Ventriculus and
 * the coffer. The altars' side of the extracts is Runecrafting's (Extracts.Runecrafting.js).
 */
const Common = require("./scaressencemine/Common.ScarEssenceMine");
const Access = require("./scaressencemine/Access.ScarEssenceMine");
const Hagus = require("./scaressencemine/Hagus.ScarEssenceMine");
const Ventriculus = require("./scaressencemine/Ventriculus.ScarEssenceMine");
const Coffer = require("./scaressencemine/Coffer.ScarEssenceMine");

function restore({ player }) {
  Common.sync(player);
}

module.exports = {
  name: "ScarEssenceMine",
  description: "The Scar essence mine: tainted essence from the amalgamations, turned into pure essence or runic extracts.",
  members: true,
  register(api) {
    Common.attach(api);
    Access.attach(api);
    Hagus.attach(api);
    Ventriculus.attach(api);
    Coffer.attach(api);
    api.onPlayerLogin(restore);
  },
};
