"use strict";

/**
 * The Falador Party Room (Wiki: Party Room, Party chest, Party balloon). The rules are in
 * ./partyroom/Room.PartyRoom.js, the chest's file in ./partyroom/Store.PartyRoom.js, the NPCs in
 * ./partyroom/Npcs.PartyRoom.js, the staircases to the museum in ./partyroom/Stairs.PartyRoom.js,
 * and the offer screen it shares with Clan Halls in interface/partychest.
 */
const Room = require("./partyroom/Room.PartyRoom");
const Npcs = require("./partyroom/Npcs.PartyRoom");
const Stairs = require("./partyroom/Stairs.PartyRoom");

module.exports = {
  name: "PartyRoom",
  description: "Adds the Falador Party Room: the party chest, its offer interface, the balloon drops, the barmaids' beer and dances, and the staircases to the Old School Museum.",
  register(api) {
    Room.attach(api);
    Npcs.attach(api);
    Stairs.attach(api);
  },
};
