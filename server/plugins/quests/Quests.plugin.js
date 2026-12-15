/**
 * Quests. Each quest lives in ./quests/<Name>.Quest.js and registers its own
 * logic, handlers and (for transcript-driven quests) variant/condition answers
 * through `api.core`; add each quest to QUESTS (and F2P_QUESTS if free-to-play).
 *
 * Shield of Arrav is registered last so the shared Varrock NPCs it finishes on
 * (King Roald, Reldo, ...) fall back to it after the other quests' handlers.
 */
const QUESTS = [
  "AlfredGrimhandsBarcrawl",
  "RecipeForDisaster",
  "WhileGuthixSleeps",
  "ANightAtTheTheatre",
  // Sins of the Father is the last Myreque chapter, so it registers before the
  // earlier ones (In Search of/In Aid/Darkness of Hallowvale, A Taste of Hope):
  // its stage window wins the shared Myreque NPCs and it defers outside it.
  "SinsOfTheFather", "TheBloodMoonRises",
  "AKingdomDivided", "AnimalMagnetism", "AnotherSliceOfHAM", "ARuffSituation", "AscentOfArceuus",
  "AtFirstLight", "BelowIceMountain", "BeneathCursedSands", "BetweenARock",
  "BigChompyBirdHunting", "Biohazard", "BlackKnightsFortress", "BoneVoyage",
  "CabinFever", "ChildrenOfTheSun", "ClientOfKourend", "ClockTower",
  "ColdWar", "Contact", "CooksAssistant", "CorsairCurse",
  "CrabQuest", "CreatureOfFenkenstrain", "CurrentAffairs", "CurseOfArrav", "CurseOfTheEmptyLord",
  "DaddysHome",
  "DarknessOfHallowvale", "DeathOnTheIsle", "DeathPlateau", "DeathToTheDorgeshuun",
  // BearYourSoul also searches the Arceuus Library shelves; DepthsOfDespair's active
  // book step must claim that shared search first.
  "DefenderOfVarrock", "DemonSlayer", "DepthsOfDespair", "BearYourSoul", "DesertTreasureI", "DesertTreasureII",
  "DeviousMinds", "DigSite", "DoricsQuest", "DragonSlayer", "DragonSlayerII",
  "DreamMentor", "DruidicRitual", "DwarfCannon", "EadgarsRuse",
  "EaglesPeak", "ElementalWorkshopI", "ElementalWorkshopII", "EnakhrasLament",
  "EnlightenedJourney", "ErnestTheChicken", "EthicallyAcquiredAntiquities", "EyesOfGlouphrie",
  "FairytaleIGrowingPains", "FairytaleIICureAQueen", "FallenFromGrace",
  // Family Pest first: dialogue variant hooks run in registration order and Family Crest answers every Dimintheis/sons conversation once done.
  "FamilyPest", "FamilyCrest",
  "FightArena", "FishingContest", "ForgettableTale", "ForsakenTower", "FrozenDoor",
  // Exiles owns eligible Brundt conversations and yields for earlier quests and lost Seals.
  "TheFremennikExiles", "FremennikTrials", "GardenOfDeath", "GardenOfTranquillity", "GertrudesCat",
  "GettingAhead", "GhostsAhoy", "GiantDwarf", "GoblinDiplomacy",
  "GrandTree", "GreatBrainRobbery", "GrimTales", "HandInTheSand",
  "HauntedMine", "HazeelCult", "HeroesQuest", "HisFaithfulServants", "HolyGrail",
  "HorrorFromTheDeep", "IcthlarinsLittleHelper", "IdesOfMilk", "ImpCatcher",
  "InAidOfTheMyreque", "InSearchOfKnowledge", "InSearchOfTheMyreque", "JunglePotion", "KingsRansom",
  "KnightsSword", "LairOfTarnRazorlor", "LandOfTheGoblins", "HopespearsWill", "LearningTheRopes", "LegendsQuest", "LostCity",
  "LostTribe", "LunarDiplomacy", "MakingFriendsWithMyArm", "MakingHistory",
  "MeatAndGreet", "MerlinsCrystal", "MisthalinMystery", "MonkeyMadnessI",
  "MonkeyMadnessII", "MonksFriend", "MountainDaughter", "MourningsEndPartI",
  "MourningsEndPartII", "MudfootsBigAdventure", "MurderMystery", "MyArmsBigAdventure", "NatureSpirit",
  // Prying Times owns Steve after Pandemonium and yields outside its own stage window.
  "ObservatoryQuest", "OlafsQuest", "OneSmallFavour", "PryingTimes", "Pandemonium",
  "PathOfGlouphrie", "PerilousMoons", "PiratesTreasure", "PlagueCity",
  "PorcineOfInterest", "PriestInPeril", "PrinceAliRescue",
  "QueenOfThieves", "RagAndBoneManI", "RagAndBoneManII", "Ratcatchers",
  "RecruitmentDrive", "RedReef", "Regicide", "RestlessGhost",
  "RibbitingTale", "RomeoAndJuliet", "RovingElves", "RoyalTrouble",
  "RumDeal", "RuneMysteries", "ScorpionCatcher", "Scrambled",
  "SeaSlug", "SecretsOfTheNorth", "ShadesOfMortton", "ShadowOfTheStorm",
  "ShadowsOfCustodia", "SheepHerder", "SheepShearer", "ShieldOfArrav", "SongOfTheElves",
  "ShiloVillage", "SkippyAndTheMogres", "SleepingGiants", "SlugMenace", "SoulsBane",
  "SpiritsOfTheElid", "SwanSong", "TaiBwoWannaiTrio", "TailOfTwoCats",
  "TaleOfTheRighteous", "TasteOfHope", "TearsOfGuthix", "TempleOfIkov", "TempleOfTheEye",
  "TheBirdsAndTheWasps", "TheFeud", "TheFinalDawn", "TheFremennikIsles",
  "TheGeneralsShadow", "TheGolem", "TheHeartOfDarkness", "ThroneOfMiscellania", "TouristTrap",
  "TowerOfLife", "TreeGnomeVillage", "TribalTotem", "TrollRomance",
  "TrollStronghold", "TroubledTortugans", "TwilightPromise", "UndergroundPass",
  "ValeTotems", "VampyreSlayer", "Wanted", "Watchtower", "WaterfallQuest",
  "WhatLiesBelow", "WitchsHouse", "WitchsPotion", "TheWritingsOnTheWall", "XMarksTheSpot",
  "ZogreFleshEaters",
  // Enter the Abyss shares the Mage of Zamorak with Temple of the Eye and Wanted.
  // Registering it last lets their own stage windows claim the shared NPC first.
  "EnterTheAbyss",
]

// Free-to-play quests (OSRS wiki); the rest stay unloaded on a free-to-play world.
const F2P_QUESTS = new Set([
  "BelowIceMountain",
  "BlackKnightsFortress", "CooksAssistant", "CorsairCurse", "DemonSlayer", "DoricsQuest",
  "DragonSlayer", "ErnestTheChicken", "GoblinDiplomacy", "ImpCatcher", "KnightsSword",
  "LearningTheRopes", "MisthalinMystery", "MudfootsBigAdventure", "IdesOfMilk", "PiratesTreasure", "PrinceAliRescue", "RestlessGhost", "RomeoAndJuliet",
  "RuneMysteries", "SheepShearer", "ShieldOfArrav", "VampyreSlayer", "WitchsPotion",
  "XMarksTheSpot",
]);

/**
 * The api the quests get: their login and death hooks skip bots. A bot has no client to send
 * quest progress to and does no quests, and running every quest's login hook (about 160 of them)
 * cost a bot ~85 ms to log in: a minute of startup with the bot population, and a frozen tick
 * when Pest Control fills a lander with bots. The death hooks are worse per event: the bot
 * population dies constantly in combat training, and Horror from the Deep's cleanup scans every
 * NPC in the world (about 30k) on each one, which showed up as the Quests plugin's top cost in
 * `::pluginperf`.
 */
const BOT_SKIPPED_HOOKS = new Set(["onPlayerLogin", "onPlayerDeath"]);

function forPlayers(api) {
  return new Proxy(api, {
    get(target, property) {
      if (BOT_SKIPPED_HOOKS.has(property)) {
        return (handler) => {
          const guarded = (event) => {
            if (event?.player?.isPlayerBot?.() === true) return;
            return handler(event);
          };
          Object.defineProperty(guarded, "name", { value: handler.name });
          return target[property](guarded);
        };
      }
      const value = target[property];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

let itemIds = null;

/** Watchtower's members-only ground spawns: the death rune, the two cave nightshades and the shaman robe. */
function watchtowerGroundItems() {
  const { CAVE_NIGHTSHADE, DEATH_RUNE, SHAMAN_ROBE } = itemIds;
  return [
    { id: DEATH_RUNE, location: { x: 2500, y: 2967, z: 0 }, amt: 1, respawn: 200 },
    { id: CAVE_NIGHTSHADE, location: { x: 2528, y: 9415, z: 0 }, amt: 1, respawn: 100 },
    { id: CAVE_NIGHTSHADE, location: { x: 2530, y: 9462, z: 0 }, amt: 1, respawn: 100 },
    // The shaman robe in the enclave's south-east corner (Wiki; Watchtower capture t5833). Ours: the respawn.
    { id: SHAMAN_ROBE, location: { x: 2617, y: 9437, z: 0 }, amt: 1, respawn: 100 },
  ];
}

function registerWatchtowerGroundItems(api) {
  if (!api.core.WorldDefinition.isMembersWorld()) return;
  itemIds = api.core.ItemIdentifiers;
  api.registerDefinitionSource("ground_items", { name: "watchtower", load: watchtowerGroundItems });
}

function questsForWorld({ WorldDefinition }) {
  return WorldDefinition.isMembersWorld() ? QUESTS : QUESTS.filter((quest) => F2P_QUESTS.has(quest));
}

module.exports = {
  name: "Quests",
  description: "Registers every implemented quest from the quests folder, members and free-to-play, plus their shared widgets and ground items.",
  config: {
    "quests:equipment-requirements": {
      type: "boolean", label: "Quest equipment and spellbook requirements", default: true,
      help: "Require quest completion for equipment and spellbook access (including the Arceuus spells that need A Kingdom Divided and the Lunar spells that need Dream Mentor), and boss kills for ancient rings. Turn off to remove these restrictions. Player bots bypass equipment requirements.",
    },
  },
  QUESTS,
  register(api) {
    registerWatchtowerGroundItems(api);
    require("./Equipment.Quests")(api);
    require("./Shops.Quests")(api);
    require("./QuestRuntime").registerQuestWidgets(forPlayers(api));
    require("./ChatheadAnimations.QuestRuntime")(forPlayers(api));
    for (const quest of questsForWorld(api.core)) {
      const questApi = forPlayers(api.withProfileLabel?.(`Quests/${quest}`) ?? api);
      require(`./quests/${quest}.Quest`)(questApi);
    }
    if (api.core.WorldDefinition.isMembersWorld()) require("./SirTiffy.Quests")(api);
    // After every quest, so a later Fremennik quest's own stage window claims a shared Rellekka NPC first.
    if (api.core.WorldDefinition.isMembersWorld()) require("./fremenniktrials/Townsfolk.FremennikTrials")(api);
  },
};
