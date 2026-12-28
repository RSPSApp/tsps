/**
 * The Stronghold of Security (https://oldschool.runescape.wiki/w/Stronghold_of_Security), from
 * plugins/areas/data/stronghold-of-security.json. See docs/stronghold-of-security.md.
 */
const ArriveDelay = require("../../objects/ArriveDelay");
const CountCheck = require("./CountCheck.StrongholdOfSecurity");
const Data = require("./Data.StrongholdOfSecurity");
const Doors = require("./Doors.StrongholdOfSecurity");
const Explorer = require("./Explorer.StrongholdOfSecurity");
const Notes = require("./Notes.StrongholdOfSecurity");
const Rewards = require("./Rewards.StrongholdOfSecurity");
const Sceptre = require("./Sceptre.StrongholdOfSecurity");
const Travel = require("./Travel.StrongholdOfSecurity");

module.exports = {
  name: "StrongholdOfSecurity",
  description: "Stronghold of Security: its doors and security questions, ladders, ropes, portals, reward rooms, the dead explorer, the Stronghold notes and the skull sceptre.",
  register(api) {
    Doors.bind(api);
    Explorer.bind(api);
    Notes.bind(api);
    Travel.bind(api);
    Sceptre.attach(api);
    CountCheck.attach(api);
    api.persistAttribute(Data.CLAIMED_ATTRIBUTE);
    api.onPlayerLogin(Data.restore);
    api.onObjectInteraction("Entrance", { "Climb-down": Travel.enter });
    api.onObjectInteraction("Dead Explorer", { Search: Explorer.search });
    ArriveDelay.ignoreInputWhenDue(api);
    api.onItemAction("Stronghold notes", { Read: Notes.read });
    for (const floor of Data.FLOORS) {
      api.onObjectInteraction(floor.door, { Open: Doors.open });
      api.onObjectInteraction(floor.reward.name, { [floor.reward.option]: Rewards.open });
    }
    // Ladder handlers return false outside the Stronghold, leaving every other ladder to Ladders.
    for (const name of ["Ladder", "Dripping vine", "Boney ladder"]) api.onObjectInteraction(name, { "Climb-down": Travel.climbDown, "Climb-up": Travel.climbUp });
    api.onObjectInteraction("Bone Chain", { "Climb-up": Travel.climbUp });
    // Rope handlers return false outside the Stronghold, leaving every other rope and chain to its own handler.
    for (const name of ["Spikey chain", "Rope", "Goo covered vine"]) api.onObjectInteraction(name, { "Climb-up": Travel.climbRope });
    api.onObjectInteraction("Portal", { Use: Travel.usePortal });
  },
};
