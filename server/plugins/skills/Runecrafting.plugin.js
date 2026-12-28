let pluginApi;
let Skill;
let Item;
let Graphic;
let Animation;
let Location;
let TeleportHandler;
let Sound;
let Sounds;
let Equipment;
let ItemIdentifiers;
let ObjectIdentifiers;

let RUNES_BY_ALTAR_ID;
let TIARAS_BY_TALISMAN;
let TALISMANS;
let ALTAR_DESTINATIONS;
let EXIT_PORTALS;
let RIFT_RUNES;
let RUINS_BY_ID;
const RUINS_DATA = require("./data/runecrafting-ruins.json");
const OURANIA_DATA = require("./data/ourania-altar.json");
const Pouches = require("./runecrafting/Pouches.Runecrafting");
const DarkMage = require("./runecrafting/DarkMage.Runecrafting");
const Shared = require("./runecrafting/Shared.Runecrafting");
const Combination = require("./runecrafting/Combination.Runecrafting");
const Sunfire = require("./runecrafting/Sunfire.Runecrafting");
const ElementalAmulets = require("./runecrafting/ElementalAmulets.Runecrafting");
const Raiments = require("./runecrafting/Raiments.Runecrafting");
const Lantern = require("./runecrafting/Lantern.Runecrafting");
const BloodEssence = require("./runecrafting/BloodEssence.Runecrafting");
const Extracts = require("./runecrafting/Extracts.Runecrafting");
const DarkEssence = require("./runecrafting/DarkEssence.Runecrafting");
const BarkArmour = require("./runecrafting/BarkArmour.Runecrafting");
const { actionExperience, recipeOutput, recipeGranted } = require("./SkillActions");
const { talkMaySetOff } = require("../world/LastClick");
const ArriveDelay = require("../objects/ArriveDelay");
let RUINS;
/** The exit portal's sound (synth 200). */
const EXIT_PORTAL_SOUND = 200;
let ABYSS_OBSTACLES;
let CRAFT_RUNES_GRAPHIC;
/** The craft graphic (spotanim runecrafting) plays at height 92 (rsprox capture 1693). */
const CRAFT_RUNES_GRAPHIC_HEIGHT = 92;
let CRAFT_RUNES_ANIMATION;
let RUNE_ESSENCE_MINE;
let OURANIA_ALTAR;
let OURANIA_RUNES;
let OURANIA_ESSENCE;
let ABYSS_INNER_RING;
/** Where the Mage of Zamorak lands a player: the outer ring (Wiki: Abyss; rsprox_transcripts/226/01636.txt). */
let ABYSS_OUTER_RING_LANDING;

const RUNE_MYSTERIES_STAGE_ATTRIBUTE = "quest.rune_mysteries.stage";
const RUNE_MYSTERIES_COMPLETE_STAGE = 6;
const ENTER_THE_ABYSS_KEY = "enter_the_abyss";
const ABYSS_LOCKED_MESSAGE = "You need to complete Enter the Abyss before you can enter the Abyss.";
const MOURNINGS_END_PART_II_KEY = "mournings_end_part_ii";
const MOURNINGS_END_PART_II_ALTAR_ACCESS_STAGE = 6;
const ABYSS_OBSTACLE_XP = 25;
const SINS_OF_THE_FATHER_KEY = "sins_of_the_father";
/** Ours: no capture shows the rift refused for the quest; the Wiki gives only the rule. */
const BLOOD_RIFT_LOCKED_MESSAGE = "You need to complete Sins of the Father before you can use this rift.";
/** rsprox 1636, Exit-through (Kourend) by a player who hasn't unlocked it. */
const BLOOD_RIFT_KOUREND_TEXT = "The rift cannot find the true Blood Altar. However, if you bring a<br>sample of the Dark Altar's power to the rift, the Dark Altar can<br>redirect the rift to the place in Arceuus where it focuses the Blood<br>Altar's energy.";
/** Wiki (Blood Altar (Kourend)): the chatbox line when a dark essence block or fragments redirects the rift. The item is not used up. */
const BLOOD_RIFT_UNLOCK_TEXT = "The power of the Dark Altar redirects the rift to the place in Arceuus where the energy of the true Blood Altar is focused.";
/** Set once blood runes have been bound at Kourend's Blood Altar. The essence use does nothing until then; no refusal line is captured. */
const KOUREND_BLOOD_CRAFTED_ATTRIBUTE = "runecrafting:kourend-blood-crafted";
/** Set once dark essence has redirected the blood rift. Exit-through (Kourend) then uses the blood talisman's altar tile. */
const BLOOD_RIFT_UNLOCK_ATTRIBUTE = "runecrafting:blood-rift-kourend";
/**
 * Venerate at the Dark Altar (rsprox 3899, rev 235, world 367): the last step on tick 5468, facing the altar on 5469, then
 * human_pray, synth 3423 and busy set on 5470 (the arrive delay); one already standing there prays at once.
 */
const VENERATE_ANIMATION = 645;
const VENERATE_SOUND = 3423;
const VENERATE_SOUND_DELAY = 15;
/** Varbit busy: set with the prayer, cleared with the blocks (rsprox 3899 ticks 5470-5471, rsprox 970867 ticks 13314-13315). */
const BUSY_VARBIT = 12393;
/** The dense blocks turn the tick after the prayer, with the Prayer drain and Runecraft XP (same recording, tick 5471). */
const VENERATE_TICKS = 1;
/** rsprox 1672 (rev 226, world 481) ticks 422-423: Venerate without dense essence, in a box showing a dense essence block. */
const DARK_ALTAR_NO_ESSENCE = "The Dark Altar ignores anyone who approaches it<br>without bringing suitable essence for it to infest.";
/** Wiki (Skull (status)): the Abyss's skull "disappears 10 minutes after exiting the Abyss", and entering again resets it. */
const ABYSS_SKULL_SECONDS = 10 * 60;
/** Set while the player's skull waits for them to leave the Abyss: saved, so a logout inside doesn't start its 10 minutes. */
const ABYSS_SKULL_ATTRIBUTE = "runecrafting:abyss-skull";
/** `[minX, minY, maxX, maxY]`: the Abyss with the Abyssal Nexus, which a passage inside leads to. */
const ABYSS_BOXES = require("./data/slayer-areas.json").areas["38"].boxes;
/**
 * The Mage of Zamorak's cast (rsprox capture 1636, both teleports): his overhead line, animation
 * 1818 (human_teleport_other_casting), graphic 343 (teleport_other_casting) and sound 199, two ticks
 * later graphic 342 (height 92), animation 1816 and sound 200 on the player, and the landing, with
 * prayer drained, five ticks after the cast.
 */
const ABYSS_TELEPORT_LINE = "Veniens! Sallakar! Rinnesset!";
const ABYSS_CAST_ANIMATION = 1818;
const ABYSS_CAST_GRAPHIC = 343;
const ABYSS_CAST_SOUND = 199;
const ABYSS_LEAVE_SOUND = 200;
const ABYSS_LEAVE_GRAPHIC = 342;
const ABYSS_LEAVE_ANIMATION = 1816;
const ABYSS_LEAVE_TICK = 2;
const ABYSS_TELEPORT_TICKS = 5;
/**
 * The Ourania Altar (Wiki: Ourania Altar) binds pure and daeyalt essence into a random rune each,
 * rolled out of `rolls` on its level's weights. The XP is 1.7 times the crafted rune's (1.5 times
 * that for daeyalt), and the medium Ardougne Diary adds a rune at the rune's `extraChance`, no XP.
 * Messages are captured (rsprox captures 819, 822).
 */
const OURANIA_XP_SCALE = 1.7;
const DAEYALT_XP_SCALE = 1.5;
const OURANIA_CRAFT_MESSAGE = "You bind the temple's power into runes.";
const OURANIA_DIARY_MESSAGE = "Your medium level knowledge of the local area allows you to bind additional runes.";
const OURANIA_NO_ESSENCE = "You do not have any pure or daeyalt essences to bind.";
const RIFT_GUARDIAN_BASE = 1795758;
const BLOOD_RIFT_GUARDIAN_BASE = 804984;

/**
 * Wiki (Rift guardian): 804,984 for "Blood runes (Arceuus)" (the dark essence altar, ObjectIdentifiers.BLOOD_ALTAR),
 * 1,795,758 for every other altar, the true Blood Altar (Altar 83, pure essence) among them.
 */
function riftGuardianBase(altarId) {
  return altarId === ObjectIdentifiers.BLOOD_ALTAR ? BLOOD_RIFT_GUARDIAN_BASE : RIFT_GUARDIAN_BASE;
}
/** The Ourania Altar's rift guardian base, whatever rune is made (Wiki: Rift guardian). */
const OURANIA_RIFT_GUARDIAN_BASE = 1487213;
const ABYSS_TELEPORT_STEP = "o8m7y6";
const ESSENCE_TELEPORT_STEPS = new Set(["ILlRUH", "SvUvek", "PDYldg", "ervkx7"]);
const CROMPERTY_ESSENCE_TELEPORT_STEP = "EkCGKW";
const ARDOUGNE_ESSENCE_TELEPORT_TASK = "have-wizard-cromperty-teleport-you-to-the-rune-e";
const VARROCK_ESSENCE_TELEPORT_TASK = "have-aubury-teleport-you-to-the-essence-mine";
/** The Rune Essence mine's exit portals (loc 34825, "Portal", Use). */
const ESSENCE_MINE_PORTAL = 34825;
/** Where the player stood when a wizard teleported them into the mine: the portals return there. */
const ESSENCE_MINE_RETURN_ATTRIBUTE = "runecrafting:essence-mine-return";
/** Set for the tick between stepping into a portal and the teleport, so a second click waits. */
const ESSENCE_MINE_LEAVING_ATTRIBUTE = "runecrafting:essence-mine-leaving";
/** Without a recorded wizard, back beside Aubury (a captured landing tile). */
const ESSENCE_MINE_DEFAULT_RETURN = Object.freeze([3252, 3400, 0]);
/** The Curse the portal casts on the player: projectile 109, graphic 110 (rsprox captures). */
const ESSENCE_PORTAL_PROJECTILE = 109;
const ESSENCE_PORTAL_IMPACT = 110;
/**
 * A wizard's teleport into the mine is the same Curse, cast by the wizard (rsprox captures 1628,
 * 2280): the overhead line, graphic 108 on the wizard, the projectile from 61 to 100 cycles, 110 on
 * the player after 100 cycles, area sounds 127 and 126, and the landing four ticks later.
 */
const ESSENCE_TELEPORT_LINE = "Senventior Disthine Molenko!";
/** The wizards whose transcripts' teleport this plugin casts, chant included. */
const CHANTING_WIZARDS = new Set(["Archmage Sedridor", "Aubury", "Brimstail", "Wizard Cromperty", "Wizard Distentor"]);
/** A teleport before Rune Mysteries is complete (rsprox captures 105650, 105652). */
const ESSENCE_REFUSAL = "You need to have completed the Rune Mysteries Quest to use this feature.";
const CURSE_CASTING = 108;
const CURSE_SOUND_CAST = 127;
const CURSE_SOUND_IMPACT = 126;
const ESSENCE_TELEPORT_TICKS = 4;
/**
 * The player's delayed move in progress (a wizard's Curse, a talisman held to the ruins), so a
 * second click waits and a death can cancel it. Not saved.
 */
const TRAVEL_ATTRIBUTE = "runecrafting:travel";
/** Holding a talisman to the ruins (rsprox captures): human_pickupfloor a tick after the click, the teleport two after that. */
const HOLD_TALISMAN_ANIMATION = 827;
const HOLD_TALISMAN_TICKS = 2;
/** Tiaras bound at their altar: the talisman's rune names the altar (Wiki: Tiara, XP per tiara). */
const TIARA_XP = new Map([
  ["Air", 25], ["Mind", 27.5], ["Water", 30], ["Earth", 32.5], ["Fire", 35], ["Body", 37.5], ["Cosmic", 40],
  ["Chaos", 42.5], ["Nature", 45], ["Law", 47.5], ["Death", 50], ["Blood", 52.5], ["Wrath", 52.5],
]);

const RUNE_ESSENCE_TELEPORT_NPCS = [
  "Aubury",
  "Archmage Sedridor",
  "Wizard Distentor",
  "Brimstail",
  "Wizard Cromperty",
  "Wizard Jalarast",
];

const RIFT_OBJECT_NAMES = [
  "Air rift",
  "Mind rift",
  "Water rift",
  "Earth rift",
  "Fire rift",
  "Body rift",
  "Cosmic rift",
  "Chaos rift",
  "Nature rift",
  "Law rift",
  "Death rift",
  "Blood rift",
];

function initialize(api) {
  pluginApi = api;
  ({
    Skill,
    Item,
    Graphic,
    Animation,
    Location,
    TeleportHandler,
    Sound,
    Sounds,
    Equipment,
    ItemIdentifiers,
    ObjectIdentifiers,
  } = api.core);

  CRAFT_RUNES_GRAPHIC = new Graphic(186, 0, CRAFT_RUNES_GRAPHIC_HEIGHT);
  CRAFT_RUNES_ANIMATION = new Animation(791);
  RUNE_ESSENCE_MINE = new Location(2913, 4832, 0);
  ABYSS_INNER_RING = new Location(3040, 4839, 0);
  ABYSS_OUTER_RING_LANDING = new Location(3063, 4824, 0);
  // rc_zmi_dungeon_cracked_center_altar.
  OURANIA_ALTAR = ObjectIdentifiers.ALTAR_31;
  OURANIA_RUNES = OURANIA_DATA.runes.map((rune) => ({ ...rune, runeId: ItemIdentifiers[rune.rune] }));
  OURANIA_ESSENCE = [
    { id: ItemIdentifiers.PURE_ESSENCE, xpScale: OURANIA_XP_SCALE },
    { id: ItemIdentifiers.DAEYALT_ESSENCE, xpScale: OURANIA_XP_SCALE * DAEYALT_XP_SCALE },
  ];


  // What each altar binds. Wiki (Runecraft): clicking an altar converts all the essence in the
  // inventory, so rune and pure essence go together where both work.
  const ANY_ESSENCE = { ids: [ItemIdentifiers.RUNE_ESSENCE, ItemIdentifiers.PURE_ESSENCE], missing: "You don't have any essence in your inventory." };
  const PURE_ESSENCE_ONLY = { ids: [ItemIdentifiers.PURE_ESSENCE], missing: "You do not have any pure essences to bind.", mesbox: true };
  const DEATH_ESSENCE = { ids: [ItemIdentifiers.PURE_ESSENCE, ItemIdentifiers.DAEYALT_ESSENCE], missing: "You do not have any pure or daeyalt essences to bind.", mesbox: true };
  // Kourend's Blood and Soul Altars bind dark essence fragments, never pure essence (Wiki: Blood
  // Altar (Kourend), Soul Altar (Kourend)).
  const DARK_ESSENCE = { ids: [ItemIdentifiers.DARK_ESSENCE_FRAGMENTS], missing: "You have nothing suitable to bind.", mesbox: true };

  RUNES_BY_ALTAR_ID = new Map([
    [ObjectIdentifiers.ALTAR_33, { runeId: ItemIdentifiers.AIR_RUNE, level: 1, xp: 5, essence: ANY_ESSENCE, multiplier: [[11, 2], [22, 3], [33, 4], [44, 5], [55, 6], [66, 7], [77, 8], [88, 9], [99, 10]] }],
    [ObjectIdentifiers.ALTAR_34, { runeId: ItemIdentifiers.MIND_RUNE, level: 2, xp: 5.5, essence: ANY_ESSENCE, multiplier: [[14, 2], [28, 3], [42, 4], [56, 5], [70, 6], [84, 7], [98, 8]] }],
    [ObjectIdentifiers.ALTAR_35, { runeId: ItemIdentifiers.WATER_RUNE, level: 5, xp: 6, essence: ANY_ESSENCE, multiplier: [[19, 2], [38, 3], [57, 4], [76, 5], [95, 6]] }],
    [ObjectIdentifiers.ALTAR_36, { runeId: ItemIdentifiers.EARTH_RUNE, level: 9, xp: 6.5, essence: ANY_ESSENCE, multiplier: [[26, 2], [52, 3], [78, 4], [104, 5]] }],
    [ObjectIdentifiers.ALTAR_37, { runeId: ItemIdentifiers.FIRE_RUNE, level: 14, xp: 7, essence: ANY_ESSENCE, multiplier: [[35, 2], [70, 3]] }],
    [ObjectIdentifiers.ALTAR_38, { runeId: ItemIdentifiers.BODY_RUNE, level: 20, xp: 7.5, essence: ANY_ESSENCE, multiplier: [[46, 2], [92, 3]] }],
    [ObjectIdentifiers.ALTAR_39, { runeId: ItemIdentifiers.COSMIC_RUNE, level: 27, xp: 8, essence: PURE_ESSENCE_ONLY, multiplier: [[59, 2]] }],
    // Wiki (Chaos core): a core binds like eleven essence into chaos runes only, for 85 experience; not capture-checked.
    [ObjectIdentifiers.ALTAR_55, { runeId: ItemIdentifiers.CHAOS_RUNE, level: 35, xp: 8.5, essence: PURE_ESSENCE_ONLY, multiplier: [[74, 2]], core: { itemId: ItemIdentifiers.CHAOS_CORE, essence: 11, xp: 85 } }],
    [ObjectIdentifiers.ALTAR_57, { runeId: ItemIdentifiers.ASTRAL_RUNE, level: 40, xp: 8.7, essence: PURE_ESSENCE_ONLY, multiplier: [[82, 2]] }],
    [ObjectIdentifiers.ALTAR_46, { runeId: ItemIdentifiers.NATURE_RUNE, level: 44, xp: 9, essence: PURE_ESSENCE_ONLY, multiplier: [[91, 2]] }],
    [ObjectIdentifiers.ALTAR_40, { runeId: ItemIdentifiers.LAW_RUNE, level: 54, xp: 9.5, essence: PURE_ESSENCE_ONLY, multiplier: [[95, 2]] }],
    [ObjectIdentifiers.ALTAR_56, {
      runeId: ItemIdentifiers.DEATH_RUNE, level: 65, xp: 10, essence: DEATH_ESSENCE,
      essenceXp: { [ItemIdentifiers.PURE_ESSENCE]: 10, [ItemIdentifiers.DAEYALT_ESSENCE]: 15 }, multiplier: [[99, 2]],
    }],
    // Wiki: 95 Runecraft, 8 XP an essence, no multiples.
    [ObjectIdentifiers.ALTAR_58, { runeId: ItemIdentifiers.WRATH_RUNE, level: 95, xp: 8, essence: PURE_ESSENCE_ONLY, multiplier: [] }],
    // Wiki: 77 Runecraft, 23.8 XP and one blood rune a fragment.
    [ObjectIdentifiers.BLOOD_ALTAR, { runeId: ItemIdentifiers.BLOOD_RUNE, level: 77, xp: 23.8, essence: DARK_ESSENCE, multiplier: [] }],
    // Wiki (Soul rune): 90 Runecraft, 29.7 XP and one soul rune a fragment; the refusal with none
    // held is the Blood Altar's (rsprox_transcripts/226/01673.txt).
    [ObjectIdentifiers.SOUL_ALTAR, { runeId: ItemIdentifiers.SOUL_RUNE, level: 90, xp: 29.7, essence: DARK_ESSENCE, multiplier: [] }],
  ]);
  // The true Blood Altar binds pure essence (Wiki: 77 Runecraft, 10.5 XP an essence).
  RUNES_BY_ALTAR_ID.set(ObjectIdentifiers.ALTAR_83, { runeId: ItemIdentifiers.BLOOD_RUNE, level: 77, xp: 10.5, essence: PURE_ESSENCE_ONLY, multiplier: [] });

  TALISMANS = new Map([
    [ItemIdentifiers.AIR_TALISMAN, { name: "Air talisman", runeId: ItemIdentifiers.AIR_RUNE, x: 2841, y: 4829, ruinX: 2983, ruinY: 3288 }],
    [ItemIdentifiers.MIND_TALISMAN, { name: "Mind talisman", runeId: ItemIdentifiers.MIND_RUNE, x: 2793, y: 4828, ruinX: 2980, ruinY: 3511 }],
    [ItemIdentifiers.WATER_TALISMAN, { name: "Water talisman", runeId: ItemIdentifiers.WATER_RUNE, x: 2720, y: 4831, ruinX: 3182, ruinY: 3162 }],
    [ItemIdentifiers.EARTH_TALISMAN, { name: "Earth talisman", runeId: ItemIdentifiers.EARTH_RUNE, x: 2655, y: 4830, ruinX: 3302, ruinY: 3477 }],
    [ItemIdentifiers.FIRE_TALISMAN, { name: "Fire talisman", runeId: ItemIdentifiers.FIRE_RUNE, x: 2576, y: 4846, ruinX: 3310, ruinY: 3252 }],
    [ItemIdentifiers.BODY_TALISMAN, { name: "Body talisman", runeId: ItemIdentifiers.BODY_RUNE, x: 2522, y: 4833, ruinX: 3050, ruinY: 3442 }],
    [ItemIdentifiers.COSMIC_TALISMAN, { name: "Cosmic talisman", runeId: ItemIdentifiers.COSMIC_RUNE, x: 2162, y: 4833, ruinX: 2405, ruinY: 4381 }],
    [ItemIdentifiers.CHAOS_TALISMAN, { name: "Chaos talisman", runeId: ItemIdentifiers.CHAOS_RUNE, x: 2281, y: 4837, ruinX: 3060, ruinY: 3585 }],
    [ItemIdentifiers.NATURE_TALISMAN, { name: "Nature talisman", runeId: ItemIdentifiers.NATURE_RUNE, x: 2400, y: 4835, ruinX: 2865, ruinY: 3022 }],
    [ItemIdentifiers.LAW_TALISMAN, { name: "Law talisman", runeId: ItemIdentifiers.LAW_RUNE, x: 2464, y: 4818, ruinX: 2858, ruinY: 3378 }],
    [ItemIdentifiers.DEATH_TALISMAN, { name: "Death talisman", runeId: ItemIdentifiers.DEATH_RUNE, x: 2208, y: 4830, ruinX: 1863, ruinY: 4639 }],
    // The ruins say "Blood Talisman" when it's held to them (rsprox captures 1636, 1840, 1850); the
    // altar's exit portal leads to (3559, 9780), beside the ruins under Mort'ton (rsprox capture 1636).
    [ItemIdentifiers.BLOOD_TALISMAN, { name: "Blood talisman", holdName: "Blood Talisman", runeId: ItemIdentifiers.BLOOD_RUNE, x: 1722, y: 3826, ruinX: 3559, ruinY: 9780, locateMessage: "The talisman doesn't seem to work. Maybe the ruins are deep underground." }],
    // Wiki (Mysterious ruins, Wrath): the ruins are at (2445, 2824), south of the Myths' Guild. They stand on that tile,
    // so the exit portal (no click on it on rsprox.net or rsprox.com) leads to the walkable one south of them.
    [ItemIdentifiers.WRATH_TALISMAN, { name: "Wrath talisman", runeId: ItemIdentifiers.WRATH_RUNE, x: 2335, y: 4826, ruinX: 2445, ruinY: 2824, exitY: 2823 }],
  ]);

  // Ruins are unnamed base locs; the cache supplies their named variants and tiara varbits.
  RUINS_BY_ID = new Map();
  RUINS = RUINS_DATA.map((ruins) => {
    const definition = api.core.CacheDefinitions.getObject(ruins.ruinsId);
    const talisman = TALISMANS.get(ruins.talismanId);
    return { ...ruins, varbit: definition.transformVarbit, destination: ruins.destination ?? [talisman.x, talisman.y, 0] };
  });
  for (const ruins of RUINS) {
    const definition = api.core.CacheDefinitions.getObject(ruins.ruinsId);
    for (const id of [ruins.ruinsId, ...definition.transforms]) {
      if (id !== -1) RUINS_BY_ID.set(id, ruins);
    }
  }

  TIARAS_BY_TALISMAN = new Map(RUINS_DATA.map((ruins) => [ruins.talismanId, {
    tiaraId: ruins.tiaraId,
    runeId: TALISMANS.get(ruins.talismanId)?.runeId ?? ItemIdentifiers.WRATH_RUNE,
    xp: TIARA_XP.get(ruins.name),
  }]));

  ALTAR_DESTINATIONS = new Map(
    [...TALISMANS.values()].map((talisman) => [
      talisman.runeId,
      { x: talisman.x, y: talisman.y },
    ])
  );

  // Each altar's exit portal leads back outside its ruins (ruinX, ruinY), as rsprox captures show
  // for the earth, fire, water, nature and cosmic altars.
  EXIT_PORTALS = new Map([
    [ObjectIdentifiers.PORTAL_39, ItemIdentifiers.AIR_TALISMAN],
    [ObjectIdentifiers.PORTAL_40, ItemIdentifiers.MIND_TALISMAN],
    [ObjectIdentifiers.PORTAL_41, ItemIdentifiers.WATER_TALISMAN],
    [ObjectIdentifiers.PORTAL_42, ItemIdentifiers.EARTH_TALISMAN],
    [ObjectIdentifiers.PORTAL_43, ItemIdentifiers.FIRE_TALISMAN],
    [ObjectIdentifiers.PORTAL_44, ItemIdentifiers.BODY_TALISMAN],
    [ObjectIdentifiers.PORTAL_45, ItemIdentifiers.COSMIC_TALISMAN],
    [ObjectIdentifiers.PORTAL_46, ItemIdentifiers.LAW_TALISMAN],
    [ObjectIdentifiers.PORTAL_47, ItemIdentifiers.NATURE_TALISMAN],
    [ObjectIdentifiers.PORTAL_48, ItemIdentifiers.CHAOS_TALISMAN],
    [ObjectIdentifiers.PORTAL_49, ItemIdentifiers.DEATH_TALISMAN],
    [ObjectIdentifiers.PORTAL_100, ItemIdentifiers.BLOOD_TALISMAN],
    [ObjectIdentifiers.PORTAL_73, ItemIdentifiers.WRATH_TALISMAN],
  ].map(([portal, talisman]) => [portal, TALISMANS.get(talisman)]));

  RIFT_RUNES = new Map([
    [ObjectIdentifiers.AIR_RIFT, ItemIdentifiers.AIR_RUNE],
    [ObjectIdentifiers.MIND_RIFT, ItemIdentifiers.MIND_RUNE],
    [ObjectIdentifiers.WATER_RIFT, ItemIdentifiers.WATER_RUNE],
    [ObjectIdentifiers.EARTH_RIFT, ItemIdentifiers.EARTH_RUNE],
    [ObjectIdentifiers.FIRE_RIFT, ItemIdentifiers.FIRE_RUNE],
    [ObjectIdentifiers.BODY_RIFT, ItemIdentifiers.BODY_RUNE],
    [ObjectIdentifiers.COSMIC_RIFT, ItemIdentifiers.COSMIC_RUNE],
    [ObjectIdentifiers.CHAOS_RIFT, ItemIdentifiers.CHAOS_RUNE],
    [ObjectIdentifiers.NATURE_RIFT, ItemIdentifiers.NATURE_RUNE],
    [ObjectIdentifiers.LAW_RIFT, ItemIdentifiers.LAW_RUNE],
    [ObjectIdentifiers.DEATH_RIFT, ItemIdentifiers.DEATH_RUNE],
    [ObjectIdentifiers.BLOOD_RIFT, ItemIdentifiers.BLOOD_RUNE],
    [ObjectIdentifiers.BLOOD_RIFT_2, ItemIdentifiers.BLOOD_RUNE],
  ]);

  ABYSS_OBSTACLES = new Map([
    [ObjectIdentifiers.ROCK_111, { objectName: "Rock", action: "Mine", skill: Skill.MINING, tool: "pickaxe", toolMessage: "You need a pickaxe to mine through the rock.", fail: "You fail to mine through the rock." }],
    [ObjectIdentifiers.TENDRILS_4, { objectName: "Tendrils", action: "Chop", skill: Skill.WOODCUTTING, tool: "axe", toolMessage: "You need an axe to chop through the tendrils.", fail: "You fail to chop through the tendrils." }],
    [ObjectIdentifiers.BOIL, { objectName: "Boil", action: "Burn-down", skill: Skill.FIREMAKING, tool: [ItemIdentifiers.TINDERBOX], toolMessage: "You need a tinderbox to burn through the boil.", fail: "You fail to burn through the boil." }],
    [ObjectIdentifiers.EYES, { objectName: "Eyes", action: "Distract", skill: Skill.THIEVING, tool: null, toolMessage: null, fail: "You fail to distract the eyes." }],
    [ObjectIdentifiers.GAP_42, { objectName: "Gap", action: "Squeeze-through", skill: Skill.AGILITY, tool: null, toolMessage: null, fail: "You fail to squeeze through the gap." }],
    [ObjectIdentifiers.PASSAGE_4, { objectName: "Passage", action: "Go-through", skill: null, tool: null, toolMessage: null, fail: null }],
  ]);
}

const craftMultiplier = (player, runeId, altarId) => Shared.craftMultiplier(pluginApi, player, runeId, altarId);
const runeMultiplier = (level, runeData) => Shared.levelMultiplier(level, runeData.multiplier);

/**
 * Wiki (Abyss): the rock needs a "Pickaxe" and the tendrils an "Axe"; "the quality of the pickaxe does not impact
 * success rate". So any one the player can use, as Mining and Woodcutting judge them (crystal, infernal, 3rd age...).
 */
function hasTool(player, tool) {
  if (tool === "pickaxe") {
    const request = { player, pickaxe: null };
    pluginApi.emitCustomEvent("mining:best-pickaxe", request);
    return request.pickaxe != null;
  }
  if (tool === "axe") {
    const request = { player, itemId: null, axe: null };
    pluginApi.emitCustomEvent("woodcutting:axe", request);
    return request.axe != null;
  }
  // The boil's tinderbox: held or wielded.
  const weapon = player.getEquipment().getItems()[Equipment.WEAPON_SLOT];
  return tool.some((itemId) => weapon?.getId() === itemId || player.getInventory().contains(itemId));
}

function hasCompletedRuneMysteries(player) {
  const stage = Number(player.getAttribute(RUNE_MYSTERIES_STAGE_ATTRIBUTE));
  return Number.isFinite(stage) && stage >= RUNE_MYSTERIES_COMPLETE_STAGE;
}

/** The Mage of Zamorak only shares the Abyss after Enter the Abyss (Wiki). */
function hasCompletedEnterTheAbyss(player) {
  const request = { player, key: ENTER_THE_ABYSS_KEY, complete: false };
  pluginApi.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function hasCompletedMourningsEndPartII(player) {
  const request = { player, key: MOURNINGS_END_PART_II_KEY, complete: false };
  pluginApi.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function hasReachedMourningsEndPartIIAltarAccess(player) {
  const request = { player, key: MOURNINGS_END_PART_II_KEY, stage: null };
  pluginApi.emitCustomEvent("quest:get-stage", request);
  if (!Number.isInteger(request.stage) || request.stage < MOURNINGS_END_PART_II_ALTAR_ACCESS_STAGE ||
      hasCompletedMourningsEndPartII(player)) return false;
  const inventory = player.getInventory();
  return inventory.contains(ItemIdentifiers.NEWLY_MADE_CRYSTAL) ||
    inventory.contains(ItemIdentifiers.NEWLY_MADE_CRYSTAL_2);
}

function canEnterDeathAltar(player) {
  if (hasCompletedMourningsEndPartII(player) || hasReachedMourningsEndPartIIAltarAccess(player)) return true;
  player.sendMessage("You must solve the Death Altar puzzle during Mourning's End Part II before entering the Death Altar.");
  return false;
}

function canUseDeathAltar(player, action) {
  if (hasCompletedMourningsEndPartII(player)) return true;
  player.sendMessage(action === "enter"
    ? "You must complete Mourning's End Part II before you can enter the Death Altar."
    : "You must complete Mourning's End Part II before you can craft death runes.");
  return false;
}

/**
 * The easy Wilderness Diary's "Enter the Chaos Runecrafting temple.": through the ruins or the
 * Abyss's rift (Wiki: Chaos Altar). The Tunnel of Chaos and Guardians of the Rift do not count, and
 * do not come through here.
 */
function enteredChaosTemple(player) {
  pluginApi.emitCustomEvent("diary:task", { player, diary: "wilderness", task: "enter-the-chaos-runecrafting-temple" });
}

function requestTeleport(player, destination, onArrival) {
  pluginApi.emitCustomEvent("lever:teleport", { player, destination: destination.clone(), onArrival });
}

function ouraniaWeights(level) {
  let weights = OURANIA_DATA.levels[0].weights;
  for (const bracket of OURANIA_DATA.levels) {
    if (level >= bracket.level) weights = bracket.weights;
  }
  return weights;
}

function rollOuraniaRune(weights) {
  let roll = Math.floor(Math.random() * weights.reduce((sum, weight) => sum + weight, 0));
  for (let index = 0; index < weights.length; index++) {
    roll -= weights[index];
    if (roll < 0) return OURANIA_RUNES[index];
  }
  return OURANIA_RUNES[OURANIA_RUNES.length - 1];
}

function ardougneMediumComplete(player) {
  const request = { player, diary: "ardougne", tier: "medium", complete: false };
  pluginApi.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

/** Every pure and daeyalt essence becomes a rune rolled at the player's level (Wiki: Ourania Altar). */
function craftOurania(player) {
  const inventory = player.getInventory();
  // What binds in place of pure essence binds as it does, after it.
  const essences = OURANIA_ESSENCE.flatMap((essence) => essence.id !== ItemIdentifiers.PURE_ESSENCE ? [essence] : [essence,
    ...standIns(player).filter((id) => !OURANIA_ESSENCE.some((own) => own.id === id)).map((id) => ({ id, xpScale: essence.xpScale }))]);
  if (!essences.some((essence) => inventory.contains(essence.id))) {
    const { DialogueChainBuilder, StatementDialogue } = pluginApi.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, OURANIA_NO_ESSENCE)));
    return;
  }

  // Content may reweight the roll ("runecrafting:ourania-weights"; `runes` names each weight's rune).
  const request = { player, runes: OURANIA_RUNES.map((rune) => rune.rune), weights: [...ouraniaWeights(player.getSkillManager().getCurrentLevel(Skill.RUNECRAFTING))] };
  pluginApi.emitCustomEvent("runecrafting:ourania-weights", request);
  const { weights } = request;
  const diary = ardougneMediumComplete(player);
  // Roll and simulate the whole batch before spending essence, including diary bonus runes.
  const preview = new pluginApi.core.Inventory(player).setItems(inventory.getCopiedItems());
  const plan = [];
  for (const essence of essences) {
    while (preview.contains(essence.id)) {
      preview.deleted(essence.id, 1, false);
      const rune = rollOuraniaRune(weights);
      const multiplier = craftMultiplier(player, rune.runeId, OURANIA_ALTAR);
      const amount = (diary && Math.random() * 100 < rune.extraChance ? 2 : 1) * multiplier;
      const output = new Item(rune.runeId, amount);
      if (preview.getAddableAmount(output) < amount) {
        inventory.full();
        return;
      }
      preview.add(output, false);
      plan.push({ essence, rune, amount, multiplier });
    }
  }

  /** The essence each rune was crafted from, for the rift guardian's rolls. */
  const crafted = new Map();
  let xp = 0;
  for (const { essence, rune, amount, multiplier } of plan) {
    inventory.deleteNumber(essence.id, 1);
    inventory.addItem(new Item(rune.runeId, amount));
    xp += rune.xp * essence.xpScale;
    const entry = crafted.get(rune) ?? { essence: 0, base: 0, runeAmount: 0, essenceIds: new Set() };
    entry.base += multiplier;
    entry.essence++;
    entry.runeAmount += amount;
    entry.essenceIds.add(essence.id);
    crafted.set(rune, entry);
  }
  // The raiments' and the abyssal lantern's bonus runes, a share of each colour's base runes and no XP (Wiki:
  // Ourania Altar). Ours: the lantern's line comes once for the whole craft.
  let lanternExtra = false;
  for (const [rune, entry] of crafted) {
    const lantern = Lantern.roll(player, rune.runeId, entry.base);
    lanternExtra ||= lantern.extra;
    const bonus = Raiments.bonusRunes(player, entry.base) + lantern.amount;
    if (bonus <= 0) continue;
    inventory.addItem(new Item(rune.runeId, bonus));
    entry.runeAmount += bonus;
    entry.bonus = bonus;
  }
  Lantern.announce(player, { extra: lanternExtra });

  player.performGraphic(CRAFT_RUNES_GRAPHIC);
  player.performAnimation(CRAFT_RUNES_ANIMATION);
  Sounds.sendSound(player, Sound.CRAFT_RUNES);
  spam(player, OURANIA_CRAFT_MESSAGE);
  if (diary) spam(player, OURANIA_DIARY_MESSAGE);
  player.getSkillManager().addExperiences(Skill.RUNECRAFTING, actionExperience(pluginApi, player, "RUNECRAFTING", null, xp));
  // The rift guardian rolls per essence at the altar's own base; each rune is reported for its colour.
  for (const [rune, { essence, runeAmount, essenceIds, bonus }] of crafted) {
    pluginApi.emitCustomEvent("runecrafting:success", {
      player,
      skill: Skill.RUNECRAFTING,
      petBase: OURANIA_RIFT_GUARDIAN_BASE,
      rolls: essence,
      runeId: rune.runeId,
      amountPerEssence: 1,
      runeAmount,
      bonusRunes: bonus ?? 0,
      objectId: OURANIA_ALTAR,
      essenceIds: [...essenceIds],
    });
    reportDaeyalt(player, [...essenceIds]);
  }
}

/** "runecrafting:daeyalt-used" { player }: runes were just bound from daeyalt essence. */
function reportDaeyalt(player, essenceIds) {
  if (essenceIds.includes(ItemIdentifiers.DAEYALT_ESSENCE)) pluginApi.emitCustomEvent("runecrafting:daeyalt-used", { player });
}

const standIns = (player, dark) => Shared.standIns(pluginApi, player, dark);

/** The essence an altar binds: its own, and what binds in place of its pure or dark essence. */
function bindable(player, essence) {
  const dark = essence.ids.includes(ItemIdentifiers.DARK_ESSENCE_FRAGMENTS);
  if (!dark && !essence.ids.includes(ItemIdentifiers.PURE_ESSENCE)) return essence.ids;
  return essence.ids.concat(standIns(player, dark).filter((id) => !essence.ids.includes(id)));
}

/** How much of `essenceId` binds: a fragments item holds many fragments in one (DarkEssence). */
function essenceCount(inventory, essenceId) {
  if (essenceId !== ItemIdentifiers.DARK_ESSENCE_FRAGMENTS) return inventory.getAmount(essenceId);
  return inventory.getItems().reduce((sum, item) => sum + DarkEssence.fragmentsIn(item), 0);
}

function takeEssence(inventory, essenceId, count, refresh = false) {
  if (essenceId === ItemIdentifiers.DARK_ESSENCE_FRAGMENTS) {
    DarkEssence.takeFragments(inventory);
    if (refresh) inventory.refreshItems();
  } else if (refresh) {
    inventory.deleteNumber(essenceId, count);
  } else {
    inventory.deleted(essenceId, count, false);
  }
}

function runeRecipeKey(altarId, runeId) {
  return `runecrafting:altar:${altarId}:${runeId}`;
}

function tiaraRecipeKey(talismanId, tiaraId) {
  return `runecrafting:tiara:${talismanId}:${tiaraId}`;
}

function collectRecipes({ recipes }) {
  const { CacheDefinitions } = pluginApi.core;
  for (const [altarId, { runeId, level }] of RUNES_BY_ALTAR_ID) {
    recipes.push({ key: runeRecipeKey(altarId, runeId), itemId: runeId, skill: "runecrafting",
      source: "altar", runeId, level, members: CacheDefinitions.getItem(runeId).isMembers, amount: 1, form: "stack" });
  }
  const altarRunes = new Set([...RUNES_BY_ALTAR_ID.values()].map(({ runeId }) => runeId));
  for (const [talismanId, { runeId, tiaraId }] of TIARAS_BY_TALISMAN) {
    if (!altarRunes.has(runeId)) continue;
    recipes.push({ key: tiaraRecipeKey(talismanId, tiaraId), itemId: tiaraId,
      skill: "runecrafting", source: "tiara", runeId, level: 1, members: CacheDefinitions.getItem(tiaraId).isMembers, amount: 1 });
  }
}

function handleCraftRunes(event) {
  if (event.objectId === OURANIA_ALTAR) {
    craftOurania(event.player);
    event.handled = true;
    return true;
  }
  const runeData = RUNES_BY_ALTAR_ID.get(event.objectId);
  if (!runeData) {
    return false;
  }

  const player = event.player;
  if (runeData.runeId === ItemIdentifiers.DEATH_RUNE && !player.__gotrTrip && !canUseDeathAltar(player, "craft")) {
    event.handled = true;
    return true;
  }
  const level = player.getSkillManager().getCurrentLevel(Skill.RUNECRAFTING);
  if (level < runeData.level) {
    player.sendMessage(
      `You need a Runecrafting level of at least ${runeData.level} to craft this.`
    );
    event.handled = true;
    return true;
  }

  const coresBound = bindCores(player, event, runeData, level);
  if (coresBound === "full") return true;
  const { essence } = runeData;
  let essenceIds = bindable(player, essence);
  // Wiki (Daeyalt essence): every altar that binds pure essence binds daeyalt essence too, for 50%
  // more experience; with both held the daeyalt binds first and the pure essence takes a second
  // click. Kourend's dark essence altars never take it.
  if (essence.ids.includes(ItemIdentifiers.PURE_ESSENCE)
    && player.getInventory().contains(ItemIdentifiers.DAEYALT_ESSENCE)) {
    essenceIds = [ItemIdentifiers.DAEYALT_ESSENCE];
  }
  if (!essenceIds.some((essenceId) => player.getInventory().contains(essenceId))) {
    if (coresBound) { event.handled = true; return true; }
    // The true Blood Altar's and Kourend's refusals are message boxes (rsprox captures 1636, 1673).
    if (essence.mesbox) {
      const { DialogueChainBuilder, StatementDialogue } = pluginApi.core;
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, essence.missing)));
    } else {
      player.sendMessage(essence.missing);
    }
    event.handled = true;
    return true;
  }

  const amountPerEssence = runeMultiplier(level, runeData) * craftMultiplier(player, runeData.runeId, event.objectId);
  let craftedXp = 0;
  const inventory = player.getInventory();
  const preview = new pluginApi.core.Inventory(player).setItems(inventory.getCopiedItems());
  const plan = [];
  // The raiments' bonus runes (no XP) come with the first stack, rolled once for the whole craft.
  const essences = essenceIds.reduce((sum, essenceId) => sum + essenceCount(preview, essenceId), 0);
  // The active blood essence's extra blood runes, charged once the craft goes through.
  const blood = BloodEssence.roll(player, runeData.runeId, essences);
  // Runic extracts, one an essence; they go before the runes are added, so a last one frees its slot.
  const extracts = Extracts.plan(player, runeData.runeId, essences);
  Extracts.take(preview, extracts);
  // The abyssal lantern's share of the base runes, not of the raiments' or the blood essence's (Wiki).
  const lantern = Lantern.roll(player, runeData.runeId, essences * amountPerEssence);
  let bonus = Raiments.bonusRunes(player, essences * amountPerEssence) + lantern.amount + blood.amount;
  const bonusRunes = bonus;
  bonus += extracts.runes;
  const key = runeRecipeKey(event.objectId, runeData.runeId);
  const outputId = !player.__gotrTrip
    ? recipeOutput(pluginApi, player, key, runeData.runeId, essences * amountPerEssence + bonus) : runeData.runeId;
  for (const essenceId of essenceIds) {
    // Simulate each complete input stack in order: its freed slot can hold the runes.
    const count = essenceCount(preview, essenceId);
    if (count <= 0) continue;
    takeEssence(preview, essenceId, count);
    const output = new Item(outputId, count * amountPerEssence + bonus);
    bonus = 0;
    if (preview.getAddableAmount(output) < output.getAmount()) {
      inventory.full();
      event.handled = true;
      return true;
    }
    preview.add(output, false);
    plan.push({ essenceId, count, output });
  }

  let craftedEssence = 0;
  let ordinaryEssence = 0;
  const craftedEssenceIds = [];
  if (plan.length > 0) Extracts.take(inventory, extracts, true);
  for (const { essenceId, count, output } of plan) {
    takeEssence(inventory, essenceId, count, true);
    inventory.addItem(output);
    craftedEssence += count;
    if (essenceId === ItemIdentifiers.RUNE_ESSENCE || essenceId === ItemIdentifiers.PURE_ESSENCE) ordinaryEssence += count;
    craftedXp += count * (runeData.essenceXp?.[essenceId]
      ?? (essenceId === ItemIdentifiers.DAEYALT_ESSENCE ? runeData.xp * DAEYALT_XP_SCALE : runeData.xp));
    craftedEssenceIds.push(essenceId);
  }

  if (craftedEssence > 0) {
    BloodEssence.spend(player, blood);
    Lantern.announce(player, lantern);
    player.performGraphic(CRAFT_RUNES_GRAPHIC);
    player.performAnimation(CRAFT_RUNES_ANIMATION);
    Sounds.sendSound(player, Sound.CRAFT_RUNES);
    const xp = actionExperience(pluginApi, player, "RUNECRAFTING", runeData.runeId, craftedXp);
    player.getSkillManager().addExperiences(Skill.RUNECRAFTING, xp);
    recipeGranted(pluginApi, player, key, runeData.runeId, outputId,
      craftedEssence * amountPerEssence + bonusRunes + extracts.runes);
    // The rift guardian rolls per essence (Wiki).
    pluginApi.emitCustomEvent("runecrafting:success", {
      player,
      skill: Skill.RUNECRAFTING,
      petBase: riftGuardianBase(event.objectId),
      rolls: craftedEssence,
      runeId: runeData.runeId,
      ...(outputId !== runeData.runeId ? { outputItemId: outputId } : {}),
      amountPerEssence,
      runeAmount: craftedEssence * amountPerEssence + bonusRunes + extracts.runes,
      bonusRunes,
      ordinaryEssence: player.__gotrTrip ? 0 : ordinaryEssence,
      extractRunes: extracts.runes,
      source: "altar",
      altarId: event.objectId,
      objectId: event.objectId,
      essenceIds: craftedEssenceIds,
    });
    reportDaeyalt(player, craftedEssenceIds);
    if (event.objectId === ObjectIdentifiers.BLOOD_ALTAR) player.setAttribute(KOUREND_BLOOD_CRAFTED_ATTRIBUTE, 1);
  }

  event.handled = true;
  return true;
}

/**
 * Golem cores an altar binds (`core`: the chaos core, eleven essence and 85 experience each, Wiki: Chaos core). Every core
 * held is bound at the click, with the runes of eleven essence each; false when none, "full" when the runes will not fit.
 * "runecrafting:cores-bound" { player, itemId, cores, runeAmount }.
 */
function bindCores(player, event, runeData, level) {
  // Wiki (Chaos core): cores "cannot be taken through the altar portals at Guardians of the Rift", so a
  // trip's altar leaves them in the pack (the portal's own refusal line is not recorded).
  if (player.__gotrTrip) return false;
  const core = runeData.core;
  const inventory = player.getInventory();
  const cores = core ? inventory.getAmount(core.itemId) : 0;
  if (cores <= 0) return false;
  const runeAmount = cores * core.essence * runeMultiplier(level, runeData) * craftMultiplier(player, runeData.runeId, event.objectId);
  const preview = new pluginApi.core.Inventory(player).setItems(inventory.getCopiedItems());
  preview.deleted(core.itemId, cores, false);
  if (preview.getAddableAmount(new Item(runeData.runeId, runeAmount)) < runeAmount) {
    inventory.full();
    event.handled = true;
    return "full";
  }
  inventory.deleteNumber(core.itemId, cores);
  inventory.addItem(new Item(runeData.runeId, runeAmount));
  player.performGraphic(CRAFT_RUNES_GRAPHIC);
  player.performAnimation(CRAFT_RUNES_ANIMATION);
  Sounds.sendSound(player, Sound.CRAFT_RUNES);
  player.getSkillManager().addExperiences(Skill.RUNECRAFTING, cores * core.xp);
  pluginApi.emitCustomEvent("runecrafting:cores-bound", { player, itemId: core.itemId, cores, runeAmount });
  return true;
}

/**
 * "runecrafting:altar-rune" { player, objectId, rune }: what an altar crafts, for content that
 * crafts its own essence there (Guardians of the Rift): { runeId, level, xp, amount, petBase } with
 * `amount` the runes an essence makes at the player's level, or null.
 */
function answerAltarRune(request) {
  const runeData = RUNES_BY_ALTAR_ID.get(request?.objectId);
  if (!runeData || !request.player) return;
  const level = request.player.getSkillManager().getCurrentLevel(Skill.RUNECRAFTING);
  request.rune = {
    runeId: runeData.runeId, level: runeData.level, xp: runeData.xp, amount: runeMultiplier(level, runeData) * craftMultiplier(request.player, runeData.runeId, request.objectId),
    petBase: riftGuardianBase(request.objectId),
  };
}

function locateDirection(player, ruinX, ruinY) {
  const dx = ruinX - player.getLocation().getX();
  const dy = ruinY - player.getLocation().getY();
  if (dx === 0 && dy === 0) {
    return null;
  }
  const northSouth = dy > 0 ? "North" : dy < 0 ? "South" : "";
  const eastWest = dx > 0 ? "East" : dx < 0 ? "West" : "";
  return [northSouth, eastWest].filter(Boolean).join("-");
}

/**
 * Wiki (Elemental talisman, "Locate function"): it pulls towards whichever of the four elemental
 * altars' ruins is nearest, and when more than one is nearest it cannot tell which. The Wiki does
 * not say how distance is measured; this uses tile distance (the larger of the x and y gaps).
 */
function nearestElementalRuins(player) {
  const here = player.getLocation();
  let nearest = [];
  let best = Infinity;
  for (const ruins of RUINS) {
    if (!ruins.elemental) continue;
    const talisman = TALISMANS.get(ruins.talismanId);
    const distance = Math.max(Math.abs(talisman.ruinX - here.getX()), Math.abs(talisman.ruinY - here.getY()));
    if (distance < best) {
      best = distance;
      nearest = [talisman];
    } else if (distance === best) {
      nearest.push(talisman);
    }
  }
  return nearest.length === 1 ? nearest[0] : null;
}

function handleTalismanLocate(event) {
  const player = event.player;
  if (event.itemId === ItemIdentifiers.CATALYTIC_TALISMAN) {
    // Wiki (Catalytic talisman); rsprox capture 1840, tick 10533.
    player.sendMessage("Nothing interesting happens.");
    return true;
  }

  const elemental = event.itemId === ItemIdentifiers.ELEMENTAL_TALISMAN;
  const talisman = elemental ? nearestElementalRuins(player) : TALISMANS.get(event.itemId);
  if (elemental && !talisman) {
    player.sendMessage("You cannot tell which direction the Talisman is pulling...");
    return true;
  }
  if (!talisman) {
    return false;
  }

  if (talisman.locateMessage) {
    player.sendMessage(talisman.locateMessage);
    return true;
  }

  const direction = locateDirection(player, talisman.ruinX, talisman.ruinY);
  // Live words: "The talisman pulls towards the south-west." (rsprox 83, tick 269, which also awards Leagues' locate task).
  player.sendMessage(
    direction
      ? `The talisman pulls towards the ${direction.toLowerCase()}.`
      : "The talisman is having trouble pin-pointing the location."
  );
  if (direction) pluginApi.emitCustomEvent("runecrafting:located", { player, itemId: event.itemId });
  return true;
}

function matchesRuins(ruins, itemId, tiara) {
  const specific = tiara ? ruins.tiaraId : ruins.talismanId;
  const shared = ruins.elemental
    ? tiara ? ItemIdentifiers.ELEMENTAL_TIARA : ItemIdentifiers.ELEMENTAL_TALISMAN
    : tiara ? ItemIdentifiers.CATALYTIC_TIARA : ItemIdentifiers.CATALYTIC_TALISMAN;
  return itemId === specific || itemId === shared;
}

/** Wiki: a worn Runecraft cape (or a max cape) enters every altar without a talisman or tiara;
 * the ruins' varbits (rc_no_tally_required_*) all switch on, as for a tiara (rsprox captures). */
function wearsRunecraftCape(player) {
  const request = { player, skill: "RUNECRAFTING", result: false };
  pluginApi.emitCustomEvent("skillcape:has-perk", request);
  return request.result === true;
}

function syncTiaraOptions({ player }) {
  const headId = player.getEquipment().getItems()[Equipment.HEAD_SLOT]?.getId();
  const sender = player.getPacketSender();
  const cape = wearsRunecraftCape(player);
  for (const ruins of RUINS) {
    const enabled = cape || matchesRuins(ruins, headId, true) ? 1 : 0;
    if (sender.getVarbit(ruins.varbit) !== enabled) sender.sendVarbit(ruins.varbit, enabled);
  }
}

function spam(player, text) {
  player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, text);
}

/** With a tiara (or the cape) the ruins take the player at once (rsprox captures 1549, 1632, 1636). */
function enterRuins(player, ruins) {
  player.moveTo(new Location(...ruins.destination));
  player.getPacketSender().sendSound(EXIT_PORTAL_SOUND, 1, 0);
  spam(player, "You feel a powerful force take hold of you...");
  if (ruins.name === "Chaos") enteredChaosTemple(player);
}

/**
 * A talisman held to the ruins (rsprox captures 1636, 1757, 1840, 1850): a tick after the click
 * human_pickupfloor, the portal sound, the hold line and varbit busy; two ticks later the teleport.
 */
function handleTalismanOnRuins(event) {
  const ruins = event.handled ? undefined : RUINS_BY_ID.get(event.objectId);
  if (!ruins || !matchesRuins(ruins, event.itemId, false)) return;
  event.handled = true;
  const { player, itemId } = event;
  if (player.getAttribute(TRAVEL_ATTRIBUTE)) return;
  if (ruins.name === "Death" && !canEnterDeathAltar(player)) return;
  const name = TALISMANS.get(itemId)?.holdName ?? pluginApi.core.CacheDefinitions.getItem(itemId)?.name ?? "talisman";
  const busy = pluginApi.core.CacheDefinitions.getVarbitId("busy");
  let held = false;
  travel(player, 1 + HOLD_TALISMAN_TICKS, new Location(...ruins.destination), {
    1: () => {
      held = true;
      player.performAnimation(new Animation(HOLD_TALISMAN_ANIMATION));
      player.getPacketSender().sendSound(EXIT_PORTAL_SOUND, 1, 0);
      spam(player, `You hold the ${name} towards the mysterious ruins.<br>You feel a powerful force take hold of you...`);
      player.getPacketSender().sendVarbit(busy, 1);
    },
    // The landing follows this step in the same tick.
    [1 + HOLD_TALISMAN_TICKS]: () => {
      if (ruins.name === "Chaos") enteredChaosTemple(player);
    },
  }, () => {
    if (held) player.getPacketSender().sendVarbit(busy, 0);
  });
}

/**
 * A talisman (or the tiara) used on its own altar with both in the inventory binds the tiara
 * (Wiki: Tiara; rsprox capture 1636: the line on the click, as spam, with no animation).
 */
function handleBindTiara(event) {
  const runeData = event.handled ? undefined : RUNES_BY_ALTAR_ID.get(event.objectId);
  // Kourend's Blood Altar binds dark essence, not tiaras; the blood tiara is the true Blood Altar's.
  if (!runeData || runeData.essence.ids.includes(ItemIdentifiers.DARK_ESSENCE_FRAGMENTS)) return;
  const { player } = event;
  const inventory = player.getInventory();
  const talismanId = event.itemId === ItemIdentifiers.TIARA
    ? [...TIARAS_BY_TALISMAN.keys()].find((id) => TIARAS_BY_TALISMAN.get(id).runeId === runeData.runeId && inventory.contains(id))
    : event.itemId;
  const tiara = TIARAS_BY_TALISMAN.get(talismanId);
  if (!tiara || tiara.runeId !== runeData.runeId || !inventory.contains(ItemIdentifiers.TIARA) || !inventory.contains(talismanId)) return;
  event.handled = true;
  const key = tiaraRecipeKey(talismanId, tiara.tiaraId);
  const outputId = recipeOutput(pluginApi, player, key, tiara.tiaraId, 1);
  inventory.delete(talismanId, 1);
  inventory.delete(ItemIdentifiers.TIARA, 1);
  const output = new Item(outputId, 1);
  inventory.addItem(output);
  player.getSkillManager().addExperiences(Skill.RUNECRAFTING, tiara.xp);
  if (outputId === tiara.tiaraId) spam(player, "You bind the power of the talisman into your Tiara.");
  recipeGranted(pluginApi, player, key, tiara.tiaraId, outputId, 1);
  pluginApi.emitCustomEvent("runecrafting:tiara", { player, tiaraId: tiara.tiaraId });
}

function handleEnterRuins({ player, objectId }) {
  const ruins = RUINS_BY_ID.get(objectId);
  if (!ruins) return false;
  const headId = player.getEquipment().getItems()[Equipment.HEAD_SLOT]?.getId();
  if (!matchesRuins(ruins, headId, true) && !wearsRunecraftCape(player)) return false;
  if (ruins.name === "Death" && !canEnterDeathAltar(player)) return true;
  enterRuins(player, ruins);
  return true;
}

function handleRuneEssenceTeleport(event) {
  const player = event.player;
  if (!hasCompletedRuneMysteries(player)) {
    player.sendMessage(ESSENCE_REFUSAL);
    return true;
  }
  teleportToEssenceMine(player, event.npc);
  return true;
}

/**
 * The transcripts write the chant as an overhead line before the teleport action; the cast says it
 * itself, on one tick with the rest (rsprox 105338 tick 3662).
 */
function skipTranscriptChant(event) {
  if (event.step?.presentation !== "overhead") return;
  if (String(event.text).toLowerCase() !== ESSENCE_TELEPORT_LINE.toLowerCase()) return;
  if (CHANTING_WIZARDS.has(event.definition?.getName?.())) event.skip = true;
}

/**
 * Into the mine on the wizard's Curse, remembering where the player stood so the portals can send
 * them back.
 */
function teleportToEssenceMine(player, wizard) {
  if (player.getAttribute(TRAVEL_ATTRIBUTE)) return;
  if (!TeleportHandler.checkReqs(player, RUNE_ESSENCE_MINE, Infinity)) return;
  const at = player.getLocation();
  const wizardName = wizard?.getCurrentDefinition?.(player)?.getName();
  player.setAttribute(ESSENCE_MINE_RETURN_ATTRIBUTE, [at.getX(), at.getY(), at.getZ()]);
  player.getPacketSender().sendInterfaceRemoval();
  // A quest may take the arrival over (Wanted!'s last stop is an instanced scene): it adds `steps`
  // for the teleport's ticks and a `land` that replaces the move into the mine.
  const claim = { player, wizard, from: [at.getX(), at.getY(), at.getZ()], steps: {}, land: null };
  pluginApi.emitCustomEvent("runecrafting:essence-teleport", claim);
  travel(player, ESSENCE_TELEPORT_TICKS, RUNE_ESSENCE_MINE.clone(), claim.steps, undefined, undefined,
    typeof claim.land === "function" ? claim.land : undefined);
  // Live credits each wizard's diary task as he casts, four ticks before the landing: Sedridor (rsprox 95, ticks 4449 and
  // 4453), Aubury (70, 855 and 859), Cromperty (911540, 26615 and 26619) and Brimstail (923339, 1832 and 1836).
  if (wizardName === "Wizard Cromperty") {
    pluginApi.emitCustomEvent("diary:task", { player, diary: "ardougne", task: ARDOUGNE_ESSENCE_TELEPORT_TASK });
  } else if (wizardName === "Brimstail") {
    pluginApi.emitCustomEvent("runecrafting:brimstail-essence", { player });
  } else if (wizardName === "Archmage Sedridor") {
    pluginApi.emitCustomEvent("diary:task", { player, diary: "lumbridge", task: "have-sedridor-teleport-you-to-the-essence-mine" });
  } else if (wizardName === "Aubury") {
    pluginApi.emitCustomEvent("diary:task", { player, diary: "varrock", task: VARROCK_ESSENCE_TELEPORT_TASK });
  }
  if (wizard) {
    wizard.forceChat?.(ESSENCE_TELEPORT_LINE);
    wizard.setPositionToFace?.(at);
    wizard.performGraphic?.(new Graphic(CURSE_CASTING, 0, 92));
    player.getPacketSender().sendProjectile(wizard.getLocation(), at, 0, 100, ESSENCE_PORTAL_PROJECTILE, 31, 31, player, 61, 16, 128);
  }
  player.performGraphic(new Graphic(ESSENCE_PORTAL_IMPACT, 100, 124));
  player.getPacketSender()
    .sendAreaSound(CURSE_SOUND_CAST, at.getX(), at.getY(), at.getZ())
    .sendAreaSound(CURSE_SOUND_IMPACT, at.getX(), at.getY(), at.getZ());
}

/**
 * Moves the player to `destination` after `ticks`, running `steps[n]` on tick n first, held as
 * the core's teleports hold them (TeleportHandler): movement blocked, untargetable and
 * teleporting until the landing. The landing emits "teleport:landed" with where the travel began,
 * as the core's teleports do. A death (dying, or the respawn's onPlayerDeath), a logout or a later
 * travel cancels it; `onRelease` runs whenever the hold ends, landed or not.
 * A death leaves the movement and targeting holds to the death sequence, which resets them on
 * respawn. `land`, when given, replaces the move to `destination`, its "teleport:landed" and `onLanded`.
 */
function travel(player, ticks, destination, steps = {}, onRelease = undefined, onLanded = undefined, land = undefined) {
  const { Task } = pluginApi.core;
  const token = { from: player.getLocation?.()?.clone?.() ?? null, fromInstance: player.getPrivateArea?.() != null, onRelease };
  player.setAttribute(TRAVEL_ATTRIBUTE, token);
  player.getMovementQueue().reset();
  player.getMovementQueue().setBlockMovement(true);
  player.setUntargetable?.(true);
  player.setTeleporting?.(true);
  let tick = 0;
  pluginApi.getTaskManager().submit(new (class extends Task {
    constructor() {
      super(1, player, false);
    }
    execute() {
      if (player.getAttribute(TRAVEL_ATTRIBUTE) !== token || player.isRegistered?.() === false) {
        this.stop();
        return;
      }
      if (player.isDyingReturn?.() || player.getHitpoints?.() <= 0) {
        releaseTravel(player, token, false);
        this.stop();
        return;
      }
      tick++;
      steps[tick]?.();
      if (tick < ticks) return;
      releaseTravel(player, token);
      if (land) {
        land();
        this.stop();
        return;
      }
      player.moveTo(destination);
      const landed = player.getLocation?.();
      if (landed?.getX?.() === destination.getX() && landed?.getY?.() === destination.getY() && landed?.getZ?.() === destination.getZ()) {
        pluginApi.emitCustomEvent("teleport:landed", { player, from: token.from, fromInstance: token.fromInstance, to: destination });
        onLanded?.();
      }
      this.stop();
    }
    stop() {
      releaseTravel(player, token);
      super.stop();
    }
  })());
}

/**
 * Ends a travel's hold, once, and only while it is still the player's current one; `restore`
 * false (a death) leaves movement and targeting to the death sequence.
 */
function releaseTravel(player, token, restore = true) {
  if (player.getAttribute(TRAVEL_ATTRIBUTE) !== token) return;
  player.setAttribute(TRAVEL_ATTRIBUTE, null);
  player.setTeleporting?.(false);
  if (restore) {
    player.getMovementQueue().setBlockMovement(false);
    player.setUntargetable?.(false);
  }
  token.onRelease?.();
}

/** A death cancels a travel in progress: the respawned player stays where they respawn. */
function cancelTravelOnDeath({ player }) {
  const token = player?.getAttribute?.(TRAVEL_ATTRIBUTE);
  if (token) releaseTravel(player, token, false);
}

/**
 * A mine portal sends the player back to the wizard who teleported them in (Wiki: Rune
 * Essence mine). As rsprox captures (rev 226-228) show it: on arrival "You step through the
 * portal..." with the portal casting Curse at the player (projectile 109 over 30 cycles,
 * graphic 110 after 30 cycles at height 124), then a tick later the teleport, with sound 200.
 */
function handleEssenceMinePortal(event) {
  const { player, location } = event;
  if (player.getAttribute(ESSENCE_MINE_LEAVING_ATTRIBUTE)) return true;
  const saved = player.getAttribute(ESSENCE_MINE_RETURN_ATTRIBUTE);
  const [x, y, z] = Array.isArray(saved) && saved.length === 3 ? saved : ESSENCE_MINE_DEFAULT_RETURN;
  const here = player.getLocation();
  spam(player, "You step through the portal...");
  player.getPacketSender().sendProjectile(
    new Location(location.x, location.y, location.z), here, 0, 30, ESSENCE_PORTAL_PROJECTILE, 15, 31, player, 0, 16, 128
  );
  player.performGraphic(new Graphic(ESSENCE_PORTAL_IMPACT, 30, 124));
  player.getMovementQueue().reset();
  player.setAttribute(ESSENCE_MINE_LEAVING_ATTRIBUTE, true);
  afterTicks(1, () => {
    player.setAttribute(ESSENCE_MINE_LEAVING_ATTRIBUTE, null);
    player.moveTo(new Location(x, y, z));
    player.getPacketSender().sendSound(EXIT_PORTAL_SOUND, 1, 0);
  });
  return true;
}

function afterTicks(ticks, action) {
  const { Task } = pluginApi.core;
  pluginApi.getTaskManager().submit(new (class extends Task {
    constructor() {
      super(ticks);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

/** Abyssal bracelet (5) to (1), most charges first. */
const ABYSSAL_BRACELETS = [11095, 11097, 11099, 11101, 11103];

/**
 * Wiki (Abyssal bracelet): worn, it prevents the Abyss's skull, using 1 charge an entry, and crumbles after the last.
 * Already skulled, it only keeps the skull's timer from resetting, and uses no charge.
 */
function abyssalBraceletProtects(player) {
  const { Equipment, Item } = pluginApi.core;
  const worn = player.getEquipment().getItems()[Equipment.HANDS_SLOT];
  const index = ABYSSAL_BRACELETS.indexOf(worn?.getId?.());
  if (index < 0) return false;
  if (player.isSkulled?.()) return true;
  const next = ABYSSAL_BRACELETS[index + 1];
  player.getEquipment().setItem(Equipment.HANDS_SLOT, next === undefined ? new Item(-1, 0) : new Item(next, 1));
  player.getEquipment().refreshItems?.();
  if (next === undefined) player.sendMessage("Your abyssal bracelet crumbles to dust.");
  return true;
}

/** Worn Check: the charges in the item's name. Our wording: no recording or Wiki line. */
function checkAbyssalBracelet({ player, itemId }) {
  const charges = ABYSSAL_BRACELETS.length - ABYSSAL_BRACELETS.indexOf(itemId);
  player.sendMessage(`Your abyssal bracelet has ${charges} ${charges === 1 ? "charge" : "charges"} left.`);
}

function teleportToAbyss(player, mage) {
  if (player.getAttribute(TRAVEL_ATTRIBUTE)) return;
  if (!hasCompletedEnterTheAbyss(player)) {
    player.sendMessage(ABYSS_LOCKED_MESSAGE);
    return;
  }
  if (!TeleportHandler.checkReqs(player, ABYSS_OUTER_RING_LANDING)) {
    return;
  }
  player.getPacketSender().sendInterfaceRemoval();
  // The outer ring: its obstacles (the inner ring's way in) and its monsters come first.
  const leave = { [ABYSS_LEAVE_TICK]: () => leaveForAbyss(player) };
  travel(player, ABYSS_TELEPORT_TICKS, ABYSS_OUTER_RING_LANDING.clone(), leave, undefined, () => landInAbyss(player));
  mage?.forceChat?.(ABYSS_TELEPORT_LINE);
  mage?.performAnimation?.(new Animation(ABYSS_CAST_ANIMATION));
  mage?.performGraphic?.(new Graphic(ABYSS_CAST_GRAPHIC));
  mage?.setPositionToFace?.(player.getLocation());
  player.getPacketSender().sendSound(ABYSS_CAST_SOUND, 1, 0);
}

/**
 * The Mage of Zamorak skulls the player (Wiki): on the landing, with no chat line (rsprox 1636, ticks 6877-6882). A skull
 * the player already has keeps its colour, and is never shortened (as in CombatFactory.handleSkull).
 */
function skullForAbyss(player) {
  const { CombatFactory, Flag, Misc, SkullType } = pluginApi.core;
  if (player.isSkulled()) {
    CombatFactory.extendSkull(player, ABYSS_SKULL_SECONDS);
    return;
  }
  player.setSkullType(SkullType.WHITE_SKULL);
  player.setSkullTimer(Misc.getTicks(ABYSS_SKULL_SECONDS));
  player.getUpdateFlag().flag(Flag.APPEARANCE);
}

const inAbyss = (location) => ABYSS_BOXES.some(([x1, y1, x2, y2]) =>
  location.getX() >= x1 && location.getX() <= x2 && location.getY() >= y1 && location.getY() <= y2);

/**
 * "player:skull-hold" { player, hold }, each tick a skulled player's timer would run: inside, the Abyss's skull never
 * falls under its 10 minutes, so they run from the tick the player is out. A death takes the skull, and the wait with it.
 */
function holdAbyssSkull(request) {
  const { player } = request;
  if (!player.getAttribute(ABYSS_SKULL_ATTRIBUTE)) return;
  if (!inAbyss(player.getLocation())) {
    player.setAttribute(ABYSS_SKULL_ATTRIBUTE, false);
    return;
  }
  const { CombatFactory, Misc } = pluginApi.core;
  CombatFactory.extendSkull(player, ABYSS_SKULL_SECONDS);
  if (player.getSkullTimer() <= Misc.getTicks(ABYSS_SKULL_SECONDS)) request.hold = true;
}

function endAbyssSkullHold({ player }) {
  player.setAttribute(ABYSS_SKULL_ATTRIBUTE, false);
}

function leaveForAbyss(player) {
  player.performGraphic(new Graphic(ABYSS_LEAVE_GRAPHIC, 0, 92));
  player.performAnimation(new Animation(ABYSS_LEAVE_ANIMATION));
  player.getPacketSender().sendSound(ABYSS_LEAVE_SOUND, 1, 0);
}

function landInAbyss(player) {
  const skulls = !abyssalBraceletProtects(player);
  if (skulls) skullForAbyss(player);
  player.setAttribute(ABYSS_SKULL_ATTRIBUTE, skulls);
  player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  player.getSkillManager().setCurrentLevels(Skill.PRAYER, 0);
  // The Wilderness Diary's "Have the Mage of Zamorak teleport you to the Abyss."
  pluginApi.emitCustomEvent("diary:task", { player, diary: "wilderness", task: "have-the-mage-of-zamorak-teleport-you-to-the-aby" });
}

function handleZamorakTeleport(event) {
  teleportToAbyss(event.player, event.npc);
  return true;
}

function handleDialogueAction(event) {
  if (event.handled || event.action !== "teleport") {
    return;
  }

  const player = event.player;
  if (event.stepId !== ABYSS_TELEPORT_STEP && event.stepId !== CROMPERTY_ESSENCE_TELEPORT_STEP && !ESSENCE_TELEPORT_STEPS.has(event.stepId)) return;
  if (!talkMaySetOff(event)) return;
  if (event.stepId === ABYSS_TELEPORT_STEP) {
    teleportToAbyss(player, event.npc);
  } else if (event.stepId === CROMPERTY_ESSENCE_TELEPORT_STEP) {
    const npcName = event.npc?.getCurrentDefinition?.(player)?.getName?.();
    if (npcName !== "Wizard Cromperty") return;
    if (!hasCompletedRuneMysteries(player)) {
      player.sendMessage(ESSENCE_REFUSAL);
    } else {
      teleportToEssenceMine(player, event.npc);
    }
  } else if (!hasCompletedRuneMysteries(player)) {
    player.sendMessage(ESSENCE_REFUSAL);
  } else {
    teleportToEssenceMine(player, event.npc);
  }

  event.handled = true;
  event.end = true;
}

function abyssObstacleChance(player, obstacle) {
  if (obstacle.skill == null) {
    return 100;
  }
  return Math.min(100, player.getSkillManager().getCurrentLevel(obstacle.skill) + 1);
}

function handleAbyssObstacle(event) {
  // The map places a multiloc at each gap in the ring; the definition is the obstacle it shows this player.
  const obstacle = ABYSS_OBSTACLES.get(event.definition?.id ?? event.objectId);
  if (!obstacle) {
    return false;
  }

  const player = event.player;
  if (obstacle.tool && !hasTool(player, obstacle.tool)) {
    player.sendMessage(obstacle.toolMessage);
    return true;
  }

  const rolled = { player, success: Math.random() * 100 < abyssObstacleChance(player, obstacle) };
  if (obstacle.skill === Skill.THIEVING) pluginApi.emitCustomEvent("thieving:roll", rolled);
  if (rolled.success) {
    if (obstacle.skill != null) {
      player.getSkillManager().addExperiences(obstacle.skill, ABYSS_OBSTACLE_XP);
    }
    requestTeleport(player, ABYSS_INNER_RING.clone());
  } else {
    player.sendMessage(obstacle.fail);
  }
  return true;
}

/**
 * An altar's exit portal: outside its ruins, with the portal's sound and "You step through the
 * portal...", as captured (on the tick after arriving, when the click is handled). Leaving
 * through Guardians of the Rift's altars returns to the Temple of the Eye instead; that's the
 * minigame's.
 */
function handleExitPortal(event) {
  if (event.objectId === ESSENCE_MINE_PORTAL) return handleEssenceMinePortal(event);
  const talisman = EXIT_PORTALS.get(event.objectId);
  if (!talisman || talisman.ruinX === undefined) return false;
  const { player } = event;
  player.moveTo(new Location(talisman.ruinX, talisman.exitY ?? talisman.ruinY, 0));
  player.getPacketSender().sendSound(EXIT_PORTAL_SOUND, 1, 0);
  spam(player, "You step through the portal...");
  return true;
}

/**
 * rsprox 1636: Exit-through lands at 3226,4831; Exit-through (Kourend) gives a message box until the rift is
 * redirected. Varbit 13783 swaps which slot each is in, so this goes by the label. Wiki (Blood Altar
 * (Kourend)): after blood runes have been bound at that altar, one dark essence block or stack of
 * fragments used on the rift redirects it. The essence is not consumed. The Kourend landing is the
 * blood talisman's altar tile, 1722, 3826.
 */
function handleBloodRift(event) {
  const { player } = event;
  const kourend = String(event.option ?? "").toLowerCase().includes("kourend");
  if (kourend && player.getAttribute(BLOOD_RIFT_UNLOCK_ATTRIBUTE) !== 1) {
    const { DialogueChainBuilder, StatementDialogue } = pluginApi.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, BLOOD_RIFT_KOUREND_TEXT)));
    return true;
  }
  const request = { player, key: SINS_OF_THE_FATHER_KEY, complete: false };
  pluginApi.emitCustomEvent("quest:is-complete", request);
  if (request.complete !== true) {
    player.sendMessage(BLOOD_RIFT_LOCKED_MESSAGE);
    return true;
  }
  const landing = kourend ? TALISMANS.get(ItemIdentifiers.BLOOD_TALISMAN) : null;
  requestTeleport(player, landing ? new Location(landing.x, landing.y, 0) : new Location(3226, 4831, 0));
  return true;
}

/** A dark essence block or fragments used on the blood rift, after Kourend blood runes have been bound. */
function useDarkEssenceOnBloodRift(event) {
  const objectId = event.definition?.id ?? event.objectId;
  const bloodRift = RIFT_RUNES.get(objectId) === ItemIdentifiers.BLOOD_RUNE
    || RIFT_RUNES.get(event.objectId) === ItemIdentifiers.BLOOD_RUNE;
  if (!bloodRift) return;
  if (event.itemId !== ItemIdentifiers.DARK_ESSENCE_BLOCK && event.itemId !== ItemIdentifiers.DARK_ESSENCE_FRAGMENTS) return;
  event.handled = true;
  const { player } = event;
  if (player.getAttribute(BLOOD_RIFT_UNLOCK_ATTRIBUTE) === 1) return;
  if (player.getAttribute(KOUREND_BLOOD_CRAFTED_ATTRIBUTE) !== 1) return;
  player.setAttribute(BLOOD_RIFT_UNLOCK_ATTRIBUTE, 1);
  player.sendMessage(BLOOD_RIFT_UNLOCK_TEXT);
}

function handleEnterRift(event) {
  // The blood rift is a multiloc on the map; the others are plain.
  const runeId = RIFT_RUNES.get(event.definition?.id ?? event.objectId);
  if (!runeId) {
    return false;
  }
  if (runeId === ItemIdentifiers.BLOOD_RUNE) return handleBloodRift(event);
  const destination = ALTAR_DESTINATIONS.get(runeId);
  if (destination) {
    const { player } = event;
    if (runeId === ItemIdentifiers.DEATH_RUNE && !canUseDeathAltar(player, "enter")) return true;
    requestTeleport(player, new Location(destination.x, destination.y, 0),
      runeId === ItemIdentifiers.CHAOS_RUNE ? () => enteredChaosTemple(player) : undefined);
  }
  return true;
}

/**
 * The world Dark Altar takes every carried dense block, even at zero Prayer: after the arrive delay, the prayer, then the
 * blocks infested the next tick (the inventory as it is then). With none, it refuses in an item box.
 */
function convertDenseEssence(player) {
  if (!player || !pluginApi.core.WorldDefinition.isMembersWorld()) return;
  ArriveDelay.afterArrival(pluginApi.core, player, () => venerate(player));
}

function venerate(player) {
  const { DialogueChainBuilder, ItemStatementDialogue, Task, TaskManager } = pluginApi.core;
  if (!player.getInventory().contains(ItemIdentifiers.DENSE_ESSENCE_BLOCK)) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, ItemIdentifiers.DENSE_ESSENCE_BLOCK, DARK_ALTAR_NO_ESSENCE)));
    return;
  }
  player.performAnimation(new Animation(VENERATE_ANIMATION));
  const sender = player.getPacketSender();
  sender.sendSound(VENERATE_SOUND, 1, VENERATE_SOUND_DELAY);
  sender.sendVarbit(BUSY_VARBIT, 1);
  const task = new Task(VENERATE_TICKS, player, false);
  task.execute = () => {
    task.stop();
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    infestDenseEssence(player);
  };
  TaskManager.submit(task);
}

function infestDenseEssence(player) {
  const inventory = player.getInventory();
  const replacements = [];
  for (const [slot, item] of inventory.getItems().entries()) {
    if (item?.getId() !== ItemIdentifiers.DENSE_ESSENCE_BLOCK) continue;
    replacements.push({ slot, item: new Item(ItemIdentifiers.DARK_ESSENCE_BLOCK, item.getAmount(), item.getMeta()), amount: item.getAmount() });
  }
  if (!replacements.length) return;
  const amount = replacements.reduce((total, entry) => total + entry.amount, 0);
  for (const entry of replacements) inventory.setItem(entry.slot, entry.item);
  inventory.refreshItems();
  const skills = player.getSkillManager();
  skills.decreaseCurrentLevel(Skill.PRAYER, amount, 0);
  skills.addExperiences(Skill.RUNECRAFTING, amount * 2.5);
}

function venerateDarkAltar({ player }) {
  convertDenseEssence(player);
}

function useDenseOnDarkAltar(event) {
  if (event.objectId !== ObjectIdentifiers.DARK_ALTAR || event.itemId !== ItemIdentifiers.DENSE_ESSENCE_BLOCK) return;
  event.handled = true;
  convertDenseEssence(event.player);
}

function describeTeleports({ list }) {
  for (const ruins of RUINS) list.push({ path: ["Runecrafting", "Mysterious ruins"], key: ruins.name,
    name: `${ruins.name} altar`, tile: [...ruins.destination] });
  for (const wizard of RUNE_ESSENCE_TELEPORT_NPCS) list.push({ path: ["NPC teleports", wizard], key: "essence-mine",
    name: "Rune essence mine", location: RUNE_ESSENCE_MINE.clone() });
  list.push({ path: ["NPC teleports", "Mage of Zamorak"], key: "abyss", name: "Abyss outer ring", location: ABYSS_OUTER_RING_LANDING.clone() });
}

module.exports = {
  name: "Runecrafting",
  /** Altar loc id -> { runeId, level, xp, essence }: the altars runes are crafted at. */
  altars: () => RUNES_BY_ALTAR_ID ?? new Map(),
  /**
   * Rune id -> how its altar behind Mysterious ruins is entered, as handleTalismanOnRuins and handleEnterRuins check it: `ruinsIds` (the
   * ruins and their cache variants), `outside` (the tile beside the ruins its exit portal returns to), `talismans` (used on the ruins:
   * its own, or the elemental or catalytic one, as matchesRuins takes them) and `tiaras` (worn, then Enter; likewise).
   */
  ruinsEntries: () => new Map((RUINS ?? []).map((ruins) => {
    const talisman = TALISMANS.get(ruins.talismanId);
    const shared = (tiara) => ruins.elemental ? (tiara ? ItemIdentifiers.ELEMENTAL_TIARA : ItemIdentifiers.ELEMENTAL_TALISMAN)
      : (tiara ? ItemIdentifiers.CATALYTIC_TIARA : ItemIdentifiers.CATALYTIC_TALISMAN);
    return [talisman?.runeId, { name: ruins.name, ruinsIds: [...RUINS_BY_ID].filter(([, r]) => r === ruins).map(([id]) => id),
      outside: talisman ? { x: talisman.ruinX, y: talisman.ruinY, z: 0 } : null,
      talismans: [ruins.talismanId, shared(false)], tiaras: [ruins.tiaraId, shared(true)] }];
  }).filter(([runeId]) => Number.isInteger(runeId))),
  /** The wizards whose Teleport option takes a player to the Rune Essence mine once Rune Mysteries is done (handleRuneEssenceTeleport). */
  essenceTeleporters: () => [...RUNE_ESSENCE_TELEPORT_NPCS],
  description: "Runecrafting: entering altars with talismans or tiaras, crafting runes (combination, aether and sunfire runes too), binding tiaras, the Blood, Soul and Dark Altars, dark essence fragments, swampbark and bloodbark infusion, and exit portals.",
  register(api) {
    require("../items/JewelleryPlaceholders")(api, [ABYSSAL_BRACELETS]);
    initialize(api);
    api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
    api.persistAttribute(ESSENCE_MINE_RETURN_ATTRIBUTE);
    api.persistAttribute(KOUREND_BLOOD_CRAFTED_ATTRIBUTE);
    api.persistAttribute(BLOOD_RIFT_UNLOCK_ATTRIBUTE);
    api.persistAttribute(ABYSS_SKULL_ATTRIBUTE, false);

    api.onPlayerLogin(syncTiaraOptions);
    api.onPlayerDeath(cancelTravelOnDeath);
    api.onCustomEvent("equipment:changed", syncTiaraOptions);
    api.onCustomEvent("runecrafting:dark-altar-venerate", venerateDarkAltar);
    ArriveDelay.ignoreInputWhenDue(api);
    api.onCustomEvent("player:skull-hold", holdAbyssSkull);
    api.onCustomEvent("player:died", endAbyssSkullHold);
    for (const [index] of ABYSSAL_BRACELETS.entries()) {
      api.onItemAction(`Abyssal bracelet(${ABYSSAL_BRACELETS.length - index})`, { Check: checkAbyssalBracelet });
    }
    api.onItemOnObject(handleTalismanOnRuins, { noted: false });
    api.onItemOnObject(handleBindTiara, { noted: false });
    api.onItemOnObject(useDenseOnDarkAltar, { noted: false });
    api.onItemOnObject(useDarkEssenceOnBloodRift, { noted: false });
    api.onObjectInteraction("Mysterious ruins", { Enter: handleEnterRuins });
    api.onObjectInteraction("Altar", { "Craft-rune": handleCraftRunes });
    api.onObjectInteraction("Blood Altar", { Bind: handleCraftRunes });
    api.onObjectInteraction("Soul Altar", { Bind: handleCraftRunes });
    api.onObjectInteraction("Portal", { Use: handleExitPortal });

    Pouches.attach(api);
    DarkMage.attach(api);
    Combination.attach(api, { standIns });
    Sunfire.attach(api);
    ElementalAmulets.attach(api);
    Raiments.attach(api);
    Lantern.attach(api);
    BloodEssence.attach(api);
    Extracts.attach(api);
    DarkEssence.attach(api);
    BarkArmour.attach(api);
    api.onCustomEvent("runecrafting:altar-rune", answerAltarRune);
    api.onCustomEvent("skilling:recipe-catalog", collectRecipes);

    for (const talisman of TALISMANS.values()) {
      api.onItemAction(talisman.name, { Locate: handleTalismanLocate });
    }
    api.onItemAction("Elemental talisman", { Locate: handleTalismanLocate });
    api.onItemAction("Catalytic talisman", { Locate: handleTalismanLocate });

    for (const npcName of RUNE_ESSENCE_TELEPORT_NPCS) {
      api.onNpcInteraction(npcName, { Teleport: handleRuneEssenceTeleport });
    }
    api.onNpcInteraction("Mage of Zamorak", { Teleport: handleZamorakTeleport });
    api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
    api.onCustomEvent("npc-dialogue:line", skipTranscriptChant);

    for (const objectName of RIFT_OBJECT_NAMES) {
      api.onObjectInteraction(objectName, {
        "Exit-through": handleEnterRift,
        "Exit-through (Kourend)": handleEnterRift,
      });
    }

    for (const obstacle of ABYSS_OBSTACLES.values()) {
      api.onObjectInteraction(obstacle.objectName, {
        [obstacle.action]: handleAbyssObstacle,
      });
    }

    api.log("registered", {
      altars: RUNES_BY_ALTAR_ID.size,
      talismans: TALISMANS.size,
      rifts: RIFT_RUNES.size,
      abyssObstacles: ABYSS_OBSTACLES.size,
    });
  },
};
