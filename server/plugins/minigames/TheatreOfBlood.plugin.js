"use strict";

/**
 * Theatre of Blood: parties at Ver Sinhaza, the raid's rooms in their private copy of the
 * theatre, and the retrieval chest. Each unit lives in ./tob/; add one line per unit.
 */
module.exports = {
  name: "TheatreOfBlood",
  description: "Adds the Theatre of Blood raid: parties at Ver Sinhaza, the rooms in a private copy of the theatre, the retrieval chest and the residents' Talk-to transcripts.",
  members: true,
  register(api) {
    require("./tob/Entry.TheatreOfBlood")(api);
    require("./tob/Lobby.TheatreOfBlood")(api);
    require("./tob/Raid.TheatreOfBlood")(api);
    api.onPlayerLogin(require("./tob/Lobby.TheatreOfBlood").syncPartyOnLogin);
    require("./tob/Retrieval.TheatreOfBlood")(api);
    require("./tob/Supplies.TheatreOfBlood")(api);
    require("./tob/Maiden.TheatreOfBlood")(api);
    require("./tob/Bloat.TheatreOfBlood")(api);
    require("./tob/Nylocas.TheatreOfBlood")(api);
    require("./tob/Sotetseg.TheatreOfBlood")(api);
    require("./tob/Xarpus.TheatreOfBlood")(api);
    require("./tob/Verzik.TheatreOfBlood")(api);
    require("./tob/Rewards.TheatreOfBlood")(api);
    require("./tob/InfoBoard.TheatreOfBlood")(api);
    require("./tob/Stats.TheatreOfBlood")(api);
    require("./tob/CombatAchievements.TheatreOfBlood")(api);
    require("./tob/EscapeCrystal.TheatreOfBlood")(api);
    require("./tob/Spectate.TheatreOfBlood")(api);
    require("./tob/Books.TheatreOfBlood")(api);
    require("./tob/Residents.TheatreOfBlood")(api);
    require("./tob/Commands.TheatreOfBlood")(api);
  },
};
