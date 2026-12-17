"use strict";

const Kudos = require("./museum/Kudos.Museum");

/**
 * Free-to-play Kudos. The members Museum is not loaded on a free world, and a Camdozaal relic
 * handed in there would otherwise be taken with its Kudos never recorded. On a members world the
 * Museum itself answers the same events, so this stays quiet.
 */
module.exports = {
  name: "MuseumKudos",
  description: "Varrock Museum Kudos on a free-to-play world, so a handed-in Camdozaal relic is not lost.",
  register(api) {
    if (api.core.WorldDefinition.isMembersWorld()) return;
    Kudos.register(api);
  },
};
