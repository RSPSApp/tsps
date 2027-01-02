#!/usr/bin/env node
"use strict";
// The exporter of sdk.data.server: the ONLY code that loads content plugins for it. It boots the world headless (as the scenario
// tests do), reads the few static facts only content knows, and writes them to committed JSON under plugins/player-sdk/data/.
// At runtime sdk.data.server reads that JSON (DataServer.PlayerSdk.js) and requires no content plugin.
//   node scripts/player-sdk-data.cjs           write the files
//   node scripts/player-sdk-data.cjs --check   fail when the committed files are stale (tests/player-sdk-data.test.cjs runs this)
const fs = require("node:fs");
const path = require("node:path");

process.env.DISABLE_PLAYER_BOTS ??= "1";
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "plugins", "player-sdk", "data");

/** The boss plugins that describe their fight (`bossFight`, one or a list): sdk.data.server.bossFight. */
const BOSS_FIGHTS = [
  "bosses/Vardorvis.plugin",
  "bosses/DukeSucellus.plugin",
  "bosses/Leviathan.plugin",
  "bosses/Whisperer.plugin",
  "bosses/DoomOfMokhaiotl.plugin",
  "minigames/Barrows.plugin",
  "minigames/TzhaarFightCaves.plugin",
  "minigames/TzHaarKetRak.plugin",
  "minigames/TearsOfGuthix.plugin",
  "areas/motherlode/Facts.MotherlodeMine",
  "skills/farming/Facts.Tithe.Farming",
  "skills/sailing/barracudatrials/Facts.BarracudaTrials",
  "minigames/pyramidplunder/Facts.PyramidPlunder",
  "minigames/sorceressgarden/Facts.SorceresssGarden",
  "minigames/forestry/Facts.Forestry",
  "minigames/gauntlet/Facts.Gauntlet",
  "minigames/hallowedsepulchre/Facts.HallowedSepulchre",
  "minigames/magearena/Facts.MageArena",
  "minigames/roguesden/Facts.RoguesDen",
  "minigames/archerycompetition/Facts.ArcheryCompetition",
  "areas/warriors-guild/Facts.WarriorsGuild",
  "minigames/impetuousimpulses/Facts.ImpetuousImpulses",
  "minigames/shadesofmortton/Facts.ShadesOfMortton",
  "minigames/stealingartefacts/Facts.StealingArtefacts",
  "minigames/themess/Facts.TheMess",
  "minigames/blastfurnace/Facts.BlastFurnace",
  "minigames/giantsfoundry/Facts.GiantsFoundry",
  "minigames/golemcrafting/Facts.GolemCrafting",
  "minigames/gnomerestaurant/Facts.GnomeRestaurant",
  "minigames/mixology/Facts.Mixology",
  "minigames/valetotems/Facts.ValeTotems",
  "minigames/fishingtrawler/Facts.FishingTrawler",
  "minigames/gnomeball/Facts.GnomeBall",
  "minigames/gamesroom/Facts.GamesRoom",
  "minigames/ratpits/Facts.RatPits",
  "minigames/taibwowannaicleanup/Facts.TaiBwoWannaiCleanup",
  "minigames/troublebrewing/Facts.TroubleBrewing",
  "minigames/volcanicmine/Facts.VolcanicMine",
  "minigames/guardiansoftherift/Facts.GuardiansOfTheRift",
  "minigames/pestcontrol/Facts.PestControl",
  "minigames/castlewars/Facts.CastleWars",
  "minigames/soulwars/Facts.SoulWars",
  "minigames/lms/Facts.LastManStanding",
  "minigames/bountyhunter/Facts.BountyHunter",
  "minigames/duelarena/Facts.DuelArena",
  "minigames/barbarianassault/Facts.BarbarianAssault",
  "minigames/clanwars/Facts.ClanWars",
  "minigames/nightmarezone/Facts.NightmareZone",
  "world/Facts.IntelligenceGathering",
  "minigames/templetrekking/Facts.TempleTrekking",
  "skills/construction/Facts.MahoganyHomes",
  "minigames/magetrainingarena/Facts.MageTrainingArena",
  "minigames/Facts.TzhaarFightPits",
  "minigames/brimhavenagilityarena/Facts.BrimhavenAgilityArena",
  "minigames/Inferno.plugin",
  "minigames/colosseum/Facts.Colosseum",
  "minigames/tob/Facts.TheatreOfBlood", "minigames/tfa/Facts.FracturedArchive", "minigames/toa/Facts.TombsOfAmascut", "minigames/cox/Facts.ChambersOfXeric",
  "minigames/wintertodt/Facts.Wintertodt",
  "minigames/tempoross/Facts.Tempoross",
  "bosses/zalcano/Facts.Zalcano",
  "npcs/revenants/Facts.Maledictus",
  "skills/farming/Facts.Hespori",
  "bosses/maggotking/Facts.MaggotKing",
  "bosses/madangel/Facts.MadAngel",
  "bosses/moonsofperil/Facts.MoonsOfPeril",
  "bosses/hueycoatl/Facts.Hueycoatl",
  "bosses/godwars/Facts.GodWars",
  "bosses/nex/Facts.Nex", "bosses/nightmare/Facts.Nightmare", "bosses/yama/Facts.Yama",
  "bosses/corporealbeast/Facts.CorporealBeast",
  "bosses/wildernessbosses/Facts.WildernessBosses",
  "bosses/Zulrah.plugin.js",
  "bosses/KalphiteQueen.plugin.js",
  "bosses/AbyssalSire.plugin.js",
  "bosses/AlchemicalHydra.plugin.js",
  "bosses/PhantomMuspah.plugin.js",
  "bosses/DagannothKings.plugin",
  "bosses/GrotesqueGuardians.plugin",
  "bosses/RoyalTitans.plugin",
  "bosses/Araxxor.plugin",
  "bosses/Cerberus.plugin",
  "bosses/Mimic.plugin",
  "bosses/GemstoneCrab.plugin",
  "bosses/Vorkath.plugin",
  "bosses/ShellbaneGryphon.plugin",
  "bosses/Amoxliatl.plugin", "bosses/Skotizo.plugin",
  "bosses/Brutus.plugin", "bosses/CountDraynor.plugin", "bosses/Elvarg.plugin",
  "bosses/ChaosElemental.plugin", "bosses/ChaosFanatic.plugin", "bosses/CrazyArchaeologist.plugin", "bosses/DerangedArchaeologist.plugin", "bosses/GiantLairs.plugin", "bosses/GiantMole.plugin", "bosses/KingBlackDragon.plugin", "bosses/Kraken.plugin", "bosses/ThermonuclearSmokeDevil.plugin", "bosses/Sarachnis.plugin",
  "bosses/Scurrius.plugin",
  "bosses/wildernessbosses/Scorpia.WildernessBosses",
];

async function build() {
  require(path.join(ROOT, "dist/Server")).Server.installProductionPathResolver();
  const { CachePipeline } = require(path.join(ROOT, "dist/game/cache/CachePipeline"));
  const { PluginManager: PM } = require(path.join(ROOT, "dist/plugins/PluginManager"));
  const { RegionManager } = require(path.join(ROOT, "dist/game/collision/RegionManager"));
  await CachePipeline.initialize(ROOT);
  PM.loadFromDirectory(path.join(ROOT, "plugins"));
  PM.emitServerStartup({});
  RegionManager.init();
  // What is undead or a demon is not the cache's: Crumble Undead's and the demonbane spells' targets need the monsters' own definitions.
  await new (require(path.join(ROOT, "dist/game/definition/loader/impl/NpcDefinitionLoader")).NpcDefinitionLoader)().load();
  const core = PM.getCoreApi();
  const sdk = path.join(ROOT, "plugins", "player-sdk");
  const req = (file) => require(path.join(ROOT, "plugins", file));

  const { COURSES } = req("skills/agility/courses/Courses.Agility");
  const agilityCourses = COURSES
    .filter((course) => !course.anyOrder && course.obstacles.every((o) => o.object != null && o.index != null))
    .map((course) => ({
      key: course.key, name: course.name,
      level: Math.max(...course.obstacles.map((o) => Number(o.level) || 1)),
      obstacles: course.obstacles.map((o) => ({ index: o.index, objects: [o.object].flat() })),
    }))
    .sort((a, b) => a.level - b.level);

  const { salvage } = req("skills/sailing/SailingContent.Sailing").content();
  const salvageSites = salvage.sites.flatMap((site) => {
    const type = salvage.wrecks[site.type];
    return site.wrecks.map((spot) => ({ x: spot.x, y: spot.y, z: spot.z, name: type?.name ?? "Shipwreck", level: type?.level ?? 1 }));
  });

  const { Sailing } = require(path.join(ROOT, "src/main/typescript/elvarg/game/content/sailing/Sailing"));
  const Cooking = req("skills/Cooking.plugin");
  const Woodcutting = req("skills/Woodcutting.plugin");
  const Mining = req("skills/Mining.plugin");
  const Smithing = req("skills/Smithing.plugin");

  // The cache's options for the object names the catalogues use (ObjectCatalog resolves ids by name).
  const catalogues = {
    tree: (Woodcutting.TREES ?? []).map((t) => ({ name: t.name, objectNames: t.objectNames ?? [], ids: t.objectIds ?? [] })),
    rock: (Mining.ROCKS ?? []).map((r) => ({ name: r.objectName, objectNames: r.objectName ? [r.objectName] : [], ids: r.objectIds ?? [] })),
    range: [{ name: "range", objectNames: [...(Cooking.COOKABLE_OBJECT_NAMES ?? [])].filter((n) => !Cooking.FIRE_OBJECT_NAMES?.has(n)), ids: [] }],
    furnace: [{ name: "furnace", objectNames: ["Furnace"], ids: [...(Smithing.FURNACE_OBJECT_IDS ?? [])].filter(Number.isInteger) }],
  };
  const wanted = new Set(Object.values(catalogues).flatMap((list) => list.flatMap((e) => e.objectNames)).filter(Boolean));
  const byName = new Map();
  const count = core.CacheDefinitions.getCounts?.().objects ?? 0;
  for (let id = 0; id < count; id++) {
    const cached = core.CacheDefinitions.getObject(id);
    if (!cached?.name || !wanted.has(cached.name)) continue;
    const list = byName.get(cached.name) ?? [];
    list.push([id, (cached.actions ?? []).filter(Boolean).map((a) => String(a).toLowerCase())]);
    byName.set(cached.name, list);
  }
  const objectCatalogues = Object.fromEntries(Object.entries(catalogues).map(([kind, list]) => [kind, list
    .filter((e) => e.ids.length > 0 || e.objectNames.length > 0)
    .map((e) => {
      const found = e.objectNames.flatMap((name) => byName.get(name) ?? []);
      // resolved by cache name; the plugin's own ids (options unknown: null) when the cache has none
      return { name: e.name, ids: found.length > 0 ? found : e.ids.map((id) => [id, null]) };
    })]));

  // Each boss plugin's own `bossFight`, with its NPC and object ids as the names a client shows.
  const npcName = (npc) => (typeof npc === "string" ? npc : core.CacheDefinitions.getNpc(npc).name);
  const tile = ([x, y, z]) => ({ x, y, z });
  const way = (at) => at && {
    ...at,
    ...(at.object && { object: typeof at.object === "string" ? at.object : core.CacheDefinitions.getObject(at.object).name }),
    ...(at.tile && { tile: tile(at.tile) }),
    ...(at.inside && { inside: tile(at.inside) }),
    ...(at.outer && { outer: { ...way(at.outer), to: tile(at.outer.to) } }),
  };
  // The Slayer gear a monster asks for, by its name (player-sdk-skill-methods.cjs slayerNeeds): the combat rows' `needs`.
  const slayerNeeds = require("./player-sdk-skill-methods.cjs").slayerNeeds(core);
  const finishOf = ({ finish } = {}) => finish && { threshold: finish.threshold, items: [...finish.items, ...finish.consumed] };
  const bossFights = Object.fromEntries(BOSS_FIGHTS.map((file) => req(file).bossFight).flatMap((facts) => (typeof facts === "function" ? facts(core) : facts)).map(({ npc, entrance, ...fight }) => [npcName(npc), JSON.parse(JSON.stringify({
    minions: [], projectiles: {}, fallingGraphics: {}, restingStyle: null, ...fight,
    ...(fight.minions && { minions: [...new Set(fight.minions.map(npcName))] }),
    ...(fight.minionStyles && { minionStyles: Object.fromEntries(Object.entries(fight.minionStyles).map(([id, style]) => [npcName(Number(id)), style])) }),
    ...(fight.healers && { healers: fight.healers.map(npcName) }),
    ...(entrance && { entrance: way(entrance) }),
    exit: way(fight.exit),
    ...(fight.teleport && { teleport: way(fight.teleport) }),
    finish: finishOf(new Map(slayerNeeds).get(npcName(npc))),
    names: fight.names?.map(npcName),
    ...(fight.burster && { burster: { ...fight.burster, npc: npcName(fight.burster.npc) } }),
    ...(fight.prize && { prize: way(fight.prize) }),
    calledBy: way(fight.calledBy),
    follow: way(fight.follow),
    retrieval: way(fight.retrieval),
    lairs: fight.lairs?.map((lair) => ({ ...lair, ...(lair.centre && { centre: tile(lair.centre) }) })),
    rooms: fight.rooms?.map((room) => ({ ...room, centre: tile(room.centre), entrance: way(room.entrance), exit: way(room.exit) })),
    haunts: fight.haunts?.map(tile),
    centre: fight.centre && tile(fight.centre),
    bank: fight.bank && tile(fight.bank),
    ...(fight.builtBank && { builtBank: { ...fight.builtBank, tile: tile(fight.builtBank.tile) } }),
    ...(fight.arena && { arena: { ...fight.arena, way: way(fight.arena.way) } }),
  }))]).sort(([a], [b]) => (a < b ? -1 : 1)));

  const server = {
    bossFights,
    // What a dose does that a player plans by, by item id (Potions' own tables): sdk.data.db.item's `potion`.
    potionEffects: Object.fromEntries(req("items/Potions.plugin").potionEffects().map(({ itemId, ...effect }) => [itemId, effect])),
    presetsLoadButton: req("modes/pvp/Presets.PvpMode").loadButtonUid(),
    wildernessHotspots: req("areas/wilderness/Hotspots.Wilderness").wildernessHotspots(core.WorldDefinition),
    agilityCourses,
    salvageSites,
    sailingDock: { ...(Sailing.getDock("the_pandemonium")?.landing ?? {}) },
    fishingTools: Object.keys(req("skills/Fishing.plugin").TOOLS ?? {}).sort(),
    fireNames: [...(Cooking.FIRE_OBJECT_NAMES ?? [])].sort(),
    smeltingRecipes: (Smithing.SMELTING_RECIPES ?? []).map((r) => JSON.parse(JSON.stringify(r))),
    objectCatalogues,
    slayerNeeds: Object.fromEntries([...slayerNeeds].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
  };
  // The quest each item is worn after, by item id (Equipment.Quests' own table): sdk.data.canWearWithStats' `questDone`.
  const { quests: wornAfter } = req("quests/data/quest-equipment.json");
  server.wearQuests = Object.fromEntries(wornAfter.flatMap(({ quest, items }) => items.map((item) => [core.ItemIdentifiers[item], quest])).sort(([a], [b]) => a - b));
  const skillMethods = JSON.parse(JSON.stringify(require("./player-sdk-skill-methods.cjs").staticMethods(core)));
  return { "server.json": server, "skill-methods.json": skillMethods };
}

// Compact, one entry per line: a top-level array has one element per line; a top-level object has one key per line, and an array or
// object under a key one element or key per line. A change to the content then shows as the entries it touches, and the file stays
// a few thousand lines (indenting every value took the skill methods alone to 48k). The reader parses it as plain JSON.
const lines = (open, close, parts) => (parts.length ? `${open}\n${parts.join(",\n")}\n${close}` : `${open}${close}`);
const spread = (value) => {
  if (Array.isArray(value)) return lines("[", "]", value.map((item) => JSON.stringify(item)));
  if (value && typeof value === "object") return lines("{", "}", Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${JSON.stringify(item)}`));
  return JSON.stringify(value);
};
const text = (value) => {
  if (Array.isArray(value)) return `${spread(value)}\n`;
  const parts = Object.entries(value ?? {}).map(([key, item]) => `${JSON.stringify(key)}: ${spread(item)}`);
  return `${lines("{", "}", parts)}\n`;
};

(async () => {
  const files = await build();
  const stale = [];
  for (const [name, value] of Object.entries(files)) {
    const file = path.join(OUT, name);
    if (process.argv.includes("--check")) {
      if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== text(value)) stale.push(name);
    } else {
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(file, text(value));
      console.log(`wrote ${path.relative(ROOT, file)} (${text(value).length} bytes)`);
    }
  }
  if (stale.length) { console.error(`stale: ${stale.join(", ")}; run node scripts/player-sdk-data.cjs`); process.exit(1); }
  process.exit(0);
})().catch((error) => { console.error(error); process.exit(2); });
