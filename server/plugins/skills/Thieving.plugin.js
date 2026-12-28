const Common = require("./thieving/Common.Thieving");
const Pickpocket = require("./thieving/Pickpocket.Thieving");
const CoinPouch = require("./thieving/CoinPouch.Thieving");
const Stalls = require("./thieving/Stalls.Thieving");
const ArdougneCastleDoors = require("./thieving/ArdougneCastleDoors.Thieving");

module.exports = {
  name: "Thieving",
  config: {
    "Thieving:tickRateMultiplier": require("./SkillActions").tickRateConfig("house robbery searches"),
  },
  description: "Thieving: pickpocketing NPCs (with the Civitas urchins' distractions of the Wealthy citizens), opening coin pouches, stealing from stalls (with Port Roberts' market guards and its jail), blackjacking, the ham trapdoor, the H.A.M. Hideout's concussions and jail door, the Ardougne castle doors, Dorgesh-Kaan's rich and average chests and wire machine, the Isle of Souls Dungeon chest, the Aldarin villa chests, the Sailing pirate chests, the Lizardman Temple chests, Jiggig's Ogre coffins, the lock-pick doors of the magic axe hut, Pirates' Hideout, East Ardougne and the Chaos Druid Tower, the Ardougne Sewers gate, the Crumbling Tower's Dark Chest, the trapped chests (10 coins, nature rune, 50 coins and the Chaos Druid Tower dungeon's blood runes) and Civitas illa Fortis's house robbery (stealing valuables).",
  members: true,
  register(api) {
    Common.bind(api);
    Pickpocket.register(api);
    require("./thieving/WealthyCitizens.Thieving")(api);
    CoinPouch.register(api);
    require("./thieving/Blackjacking.Thieving")(api);
    Stalls(api);
    require("./thieving/PortRobertsMarket.Thieving")(api);
    require("./thieving/PortRobertsJail.Thieving")(api);
    require("./thieving/HamTrapdoor.Thieving")(api);
    require("./thieving/HamHideout.Thieving")(api);
    ArdougneCastleDoors.register(api);
    require("./thieving/DorgeshKaanChests.Thieving")(api);
    require("./thieving/WireMachine.Thieving")(api);
    require("./thieving/SoulChest.Thieving")(api);
    require("./thieving/PicklockChests.Thieving")(api);
    require("./thieving/OgreCoffins.Thieving")(api);
    require("./thieving/LockedDoors.Thieving")(api);
    require("./thieving/DarkChest.Thieving")(api);
    require("./thieving/TrappedChests.Thieving")(api);
    require("./thieving/HouseRobbery.Thieving")(api);
    require("./thieving/HouseRobberyCrew.Thieving")(api);
  },
};

module.exports._test = { ...Pickpocket._test, ...Stalls._test, ...ArdougneCastleDoors._test };
