"use strict";

/**
 * The collection log's per-page and per-item varbits, from cache DB names:
 *   collection_<tab>_<page>_completed   one flag per category page, on every tab
 *   collection_item_<symbol>            an obtained count the client reads by its own varbit
 *
 * The page slug is the varbit name without collection_ and _completed (motherlode,
 * bosses_zulrah, clues_easy); PAGE_ALIASES maps every one the cache has to its category. A name
 * with no current category (`venators`) stays unsent. The client's category row turns green from
 * this flag (cache script 4103), so an incomplete page must be sent 0 rather than left unset.
 * Item varbits are counts, not flags: 44 of the resolving ones are 8 or 16 bits wide, so they send
 * min(obtained, mask) and are resent after every obtain, repeat fills included. The client's
 * generic log reads the obtained set; these varbits are display parity.
 */

const Data = require("./Data.CollectionLog");
const Progress = require("./Progress.CollectionLog");

/** collection_<page>_completed -> the category's cache name. */
const PAGE_ALIASES = {
  other_aerial_fishing: "Aerial Fishing",
  other_brimhaven_agility: "Brimhaven Agility Arena",
  other_camdozaal: "Camdozaal",
  other_champions: "Champion's Challenge",
  other_chompy: "Chompy Bird Hunting",
  other_colossal_wyrm_agility: "Colossal Wyrm Agility",
  other_creature_creation: "Creature Creation",
  other_cyclopes: "Cyclopes",
  other_forestry: "Forestry",
  other_fossil_notes: "Fossil Island Notes",
  other_hunter_guild: "Hunter Guild",
  other_lost_schematics: "Lost Schematics",
  other_misc: "Miscellaneous",
  other_monkey_backpack: "Monkey Backpacks",
  other_motherlode: "Motherlode Mine",
  other_ocean_encounters: "Ocean Encounters",
  other_pets: "All Pets",
  other_por: "Prison of Ræun",
  other_random: "Random Events",
  other_revenants: "Revenants",
  other_rooftop: "Rooftop Agility",
  other_sailing_misc: "Sailing Miscellaneous",
  other_sailing_paint: "Boat Paints",
  other_sea_treasures: "Sea Treasures",
  other_shayzien: "Shayzien Armour",
  other_skilling: "Skilling Pets",
  other_slayer: "Slayer",
  other_star: "Shooting Stars",
  other_tormented_demons: "Tormented Demons",
  other_tzhaar: "TzHaar",
  other_vale_totems: "Vale Totems",
  other_volcanic_mine: "Volcanic Mine",
  other_gorillas: "Glough's Experiments",
  other_chaos: "Elder Chaos Druids",
  other_barbarian_notes: "My Notes",
  bosses_muspah: "Phantom Muspah",
  bosses_rat_boss: "Scurrius",
  bosses_perilous_moons: "Moons of Peril",
  bosses_colosseum: "Fortis Colosseum",
  bosses_araxxor: "Araxxor",
  bosses_amoxliatl: "Amoxliatl",
  bosses_hueycoatl: "The Hueycoatl",
  bosses_sire: "Abyssal Sire",
  bosses_barrows: "Barrows Chests",
  bosses_bryophyta: "Bryophyta",
  bosses_callisto: "Callisto and Artio",
  bosses_cerberus: "Cerberus",
  bosses_elemental: "Chaos Elemental",
  bosses_fanatic: "Chaos Fanatic",
  bosses_saradomin: "Commander Zilyana",
  bosses_corp: "Corporeal Beast",
  bosses_arch: "Crazy Archaeologist",
  bosses_dagannoth: "Dagannoth Kings",
  bosses_bandos: "General Graardor",
  bosses_mole: "Giant Mole",
  bosses_gargoyle: "Grotesque Guardians",
  bosses_kalphite: "Kalphite Queen",
  bosses_dragon: "King Black Dragon",
  bosses_kraken: "Kraken",
  bosses_armadyl: "Kree'arra",
  bosses_zamorak: "K'ril Tsutsaroth",
  bosses_obor: "Obor",
  bosses_scorpia: "Scorpia",
  bosses_skotizo: "Skotizo",
  bosses_smoke: "Thermonuclear Smoke Devil",
  bosses_inferno: "The Inferno",
  bosses_fight: "The Fight Caves",
  bosses_venenatis: "Venenatis and Spindel",
  bosses_vetion: "Vet'ion and Calvar'ion",
  bosses_vorkath: "Vorkath",
  bosses_wintertodt: "Wintertodt",
  bosses_zalcano: "Zalcano",
  bosses_zulrah: "Zulrah",
  bosses_hydra_boss: "Alchemical Hydra",
  bosses_sarachnis: "Sarachnis",
  bosses_hespori: "Hespori",
  bosses_gauntlet: "The Gauntlet",
  bosses_nightmare: "The Nightmare",
  bosses_tempoross: "Tempoross",
  bosses_nex: "Nex",
  bosses_duke: "Duke Sucellus",
  bosses_whisperer: "The Whisperer",
  bosses_leviathan: "The Leviathan",
  bosses_vardorvis: "Vardorvis",
  bosses_maggotking: "Maggot King",
  bosses_mad_angel: "The Mad Angel",
  bosses_royal_titans: "Royal Titans",
  bosses_yama: "Yama",
  bosses_deranged_archaeologist: "Deranged Archaeologist",
  bosses_dom: "Doom of Mokhaiotl",
  bosses_gryphon_boss: "Shellbane Gryphon",
  bosses_cowboss: "Brutus",
  raids_tob: "Theatre of Blood",
  raids_cox: "Chambers of Xeric",
  raids_toa: "Tombs of Amascut",
  clues_beginner: "Beginner Treasure Trails",
  clues_easy: "Easy Treasure Trails",
  clues_medium: "Medium Treasure Trails",
  clues_hard: "Hard Treasure Trails",
  clues_elite: "Elite Treasure Trails",
  clues_master: "Master Treasure Trails",
  clues_shared: "Shared Treasure Trail Rewards",
  clues_hard_megarare: "Hard Treasure Trails (Rare)",
  clues_elite_megarare: "Elite Treasure Trails (Rare)",
  clues_master_megarare: "Master Treasure Trails (Rare)",
  clues_scroll_cases: "Scroll Cases",
  minigames_castle: "Castle Wars",
  minigames_mta: "Magic Training Arena",
  minigames_ba: "Barbarian Assault",
  minigames_shades: "Shades of Mort'ton",
  minigames_pest: "Pest Control",
  minigames_temple: "Temple Trekking",
  minigames_trawler: "Fishing Trawler",
  minigames_gnome: "Gnome Restaurant",
  minigames_hallowed_sepulchre: "Hallowed Sepulchre",
  minigames_rogues: "Rogues' Den",
  minigames_brewing: "Trouble Brewing",
  minigames_tithe: "Tithe Farm",
  minigames_constructioncontracts: "Mahogany Homes",
  minigames_lms: "Last Man Standing",
  minigames_soul_wars: "Soul Wars",
  minigames_gotr: "Guardians of the Rift",
  minigames_giantsfoundry: "Giants' Foundry",
  minigames_barracuda_trials: "Barracuda Trials",
  minigames_mastering_mixology: "Mastering Mixology",
};

let api;
let initialized = false;
/** { varbit, category } for page flags. */
const pageFlags = [];
/** { varbit, itemId } for item flags. */
const itemFlags = [];

function categoryNamed(name) {
  return Data.tabs().flatMap((tab) => tab.categories).find((category) => category.name === name) ?? null;
}

/** Read the varbit names lazily: the plugin registers before the cache pipeline is initialized. */
function ensureInit() {
  if (initialized) return;
  initialized = true;
  for (const [varbit, name] of api.core.CacheDefinitions.getVarbitNames()) {
    const page = /^collection_(.+)_completed$/.exec(name);
    if (page) {
      const category = categoryNamed(PAGE_ALIASES[page[1]]);
      if (category) pageFlags.push({ varbit, category });
      continue;
    }
    const item = /^collection_item_(.+)$/.exec(name);
    if (!item) continue;
    let itemId = null;
    try {
      itemId = api.core.CacheDefinitions.getObjId(item[1]);
    } catch {
      itemId = null;
    }
    const loggedId = itemId == null ? null : Data.logItemId(itemId);
    if (loggedId != null) itemFlags.push({ varbit, itemId: loggedId });
  }
}

function complete(player, category) {
  return category.items.every((itemId) => Progress.obtained(player, itemId) > 0);
}

/** A varbit's largest value: the client clamps out-of-range values to 0, not the cap. */
function varbitMask(varbit) {
  const { startBit, endBit } = api.core.CacheDefinitions.getVarbit(varbit);
  return 2 ** (endBit - startBit + 1) - 1;
}

function sendItem(sender, player, flag) {
  sender.sendVarbit(flag.varbit, Math.min(Progress.obtained(player, flag.itemId), varbitMask(flag.varbit)));
}

function sendFlags(player) {
  ensureInit();
  const sender = player.getPacketSender();
  for (const { varbit, category } of pageFlags) sender.sendVarbit(varbit, complete(player, category) ? 1 : 0);
  for (const flag of itemFlags) sendItem(sender, player, flag);
}

function onLogin({ player }) {
  if (player) sendFlags(player);
}

/** A reset clears the obtained set, so every page and item flag must go back to 0 too. */
function onReset({ player }) {
  if (player) sendFlags(player);
}

/** Every obtain resends its count: a second vial of blood is 2, not a slot that stays at 1. */
function onItemObtained({ player, itemId }) {
  if (!player) return;
  ensureInit();
  const sender = player.getPacketSender();
  for (const flag of itemFlags) if (flag.itemId === itemId) sendItem(sender, player, flag);
  for (const { varbit, category } of pageFlags) {
    if (category.items.includes(itemId) && complete(player, category)) sender.sendVarbit(varbit, 1);
  }
}

function attachItemVarbits(pluginApi) {
  api = pluginApi;
  pluginApi.onPlayerLogin(onLogin);
  pluginApi.onCustomEvent("collection-log:item-obtained", onItemObtained);
  pluginApi.onCustomEvent("collection-log:reset", onReset);
}

module.exports = attachItemVarbits;
Object.assign(module.exports, {
  init: (pluginApi) => { api = pluginApi; },
  sendFlags,
  sendItem,
  onItemObtained,
  onReset,
  varbitMask,
  PAGE_ALIASES,
});
Object.defineProperties(module.exports, {
  pageFlags: { get() { ensureInit(); return pageFlags; } },
  itemFlags: { get() { ensureInit(); return itemFlags; } },
});
