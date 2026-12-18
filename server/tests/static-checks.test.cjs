// Run: node --test tests/static-checks.test.cjs
//
// Repo-wide checks that need no build and no install: they read plugins/ and data/ as text with only what node has
// built in, so the whole file runs in about a second on a fresh checkout. Each one comes from a kind of bug that shipped:
//   - every JSON file under data/ and plugins/ parses (rebases have broken them more than a dozen times);
//   - every command declares the rank that may run it (server/AGENTS.md rule 8: with none, every player may);
//   - hooks match by name or a named constant, never a bare number (rule 4);
//   - plugins reach core through api.core, never by requiring src/ or dist/ (rule 2);
//   - a plugin that releases a movement hold checks the hold is still its own (#7939: one shared flag, so a plain
//     release also ends a hold that other content took since);
//   - no NPC spawns twice on the same tile.
// The lists at the bottom hold what was already there when a check was added (18 December 2026). They only get
// shorter: a new case fails, and so does an entry that no longer applies, until it is taken off its list.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const ROOT = path.resolve(__dirname, "..");
const relative = (file) => path.relative(ROOT, file).split(path.sep).join("/");

function filesUnder(dir, pattern) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : filesUnder(full, pattern);
    return pattern.test(entry.name) ? [full] : [];
  });
}

/** Whether the "/" at `index` starts a regex literal rather than a division. */
function startsRegex(text, index) {
  let before = index - 1;
  while (before >= 0 && /\s/.test(text[before])) before--;
  if (before < 0 || "(,=:[!&|?{};+-*%<>~^".includes(text[before])) return true;
  return /(?:^|[^\w$])(?:return|typeof|case|in|of|void|delete|throw|new|yield|await)$/.test(text.slice(Math.max(0, before - 7), before + 1));
}

/** The index just past the string, template or regex literal that starts at `index`. */
function endOfLiteral(text, index) {
  const quote = text[index];
  let inClass = false;
  for (let i = index + 1; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") { i++; continue; }
    if (quote === "/") {
      if (c === "[") inClass = true;
      else if (c === "]") inClass = false;
      else if (c === "/" && !inClass) return i + 1;
      else if (c === "\n") return i;
    } else if (c === quote) return i + 1;
    else if (c === "\n" && quote !== "`") return i;
  }
  return text.length;
}

/** The source with its comments blanked (newlines kept, so line numbers hold): code a comment only mentions isn't counted. */
function stripComments(text) {
  const out = [];
  const special = /[/"'`]/g;
  let from = 0;
  for (let i = 0; ; ) {
    special.lastIndex = i;
    const hit = special.exec(text);
    if (!hit) break;
    i = hit.index;
    const next = text[i + 1];
    if (text[i] === "/" && next === "/") {
      out.push(text.slice(from, i));
      i = from = text.indexOf("\n", i) < 0 ? text.length : text.indexOf("\n", i);
    } else if (text[i] === "/" && next === "*") {
      out.push(text.slice(from, i));
      const end = text.indexOf("*/", i + 2) < 0 ? text.length : text.indexOf("*/", i + 2) + 2;
      out.push(text.slice(i, end).replace(/[^\n]/g, " "));
      i = from = end;
    } else if (text[i] === "/" && !startsRegex(text, i)) {
      i++;
    } else {
      i = endOfLiteral(text, i);
    }
  }
  out.push(text.slice(from));
  return out.join("");
}

/** The top-level arguments, as source text, of the call whose "(" ends just before `start`; null if it never closes. */
function callArguments(text, start) {
  const args = [];
  let depth = 0;
  let from = start;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`" || (c === "/" && startsRegex(text, i))) {
      i = endOfLiteral(text, i) - 1;
    } else if (c === "(" || c === "[" || c === "{") {
      depth++;
    } else if (c === ")" || c === "]" || c === "}") {
      if (depth-- > 0) continue;
      args.push(text.slice(from, i).trim());
      if (args[args.length - 1] === "") args.pop(); // f() and a trailing comma
      return args;
    } else if (c === "," && depth === 0) {
      args.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  return null;
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;

/** Adds `location` under `key` in a Map of key -> locations. */
function note(map, key, location) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(location);
}

const HOOK_CALL = /\.((?:on|register)[A-Z]\w*)\(/g;
const BARE_ID = /^-?\d+$|^\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*,?\s*\]$/;
const CORE_REQUIRE = /\brequire\(\s*["'`](?:\.\.\/)+(?:src|dist)\//g;
const MOVEMENT_RELEASE = /\.setBlockMovement\(\s*false\s*\)/g;
const MOVEMENT_GUARD = /getBlockMovementGeneration/;

/** Everything the tests compare, read from the files as they are now. */
function scan() {
  const result = {
    pluginFiles: 0, hookCalls: 0, unreadCalls: [], commands: [],
    bareIds: new Map(), coreRequires: new Map(), unguardedReleases: new Map(), spawnRows: 0, spawnDuplicates: new Map(),
  };
  for (const full of filesUnder(path.join(ROOT, "plugins"), /\.c?js$/)) {
    const file = relative(full);
    const text = stripComments(fs.readFileSync(full, "utf8"));
    result.pluginFiles++;
    for (const match of text.matchAll(HOOK_CALL)) {
      result.hookCalls++;
      const args = callArguments(text, match.index + match[0].length);
      if (!args) result.unreadCalls.push(`${file}:${lineOf(text, match.index)}`);
      else if (match[1] === "registerCommand") result.commands.push({ file, line: lineOf(text, match.index), args });
      else if (BARE_ID.test(args[0] ?? "")) note(result.bareIds, file, `line ${lineOf(text, match.index)}: ${match[1]}(${args[0]}, ...)`);
    }
    for (const match of text.matchAll(CORE_REQUIRE)) note(result.coreRequires, file, `line ${lineOf(text, match.index)}`);
    if (!MOVEMENT_GUARD.test(text)) {
      for (const match of text.matchAll(MOVEMENT_RELEASE)) note(result.unguardedReleases, file, `line ${lineOf(text, match.index)}`);
    }
  }
  const spawns = JSON.parse(fs.readFileSync(path.join(ROOT, "data/definitions/npc-spawns.json"), "utf8"));
  result.spawnRows = spawns.length;
  for (const spawn of spawns) note(result.spawnDuplicates, `${spawn.id ?? spawn.key},${spawn.x},${spawn.y},${spawn.level ?? 0}`, spawn.name);
  for (const [key, names] of result.spawnDuplicates) if (names.length < 2) result.spawnDuplicates.delete(key);
  return result;
}

/**
 * Found (key -> locations) against a list (key -> how many it allows; a key not listed allows none): what is over, with
 * where, and what is now under its list's count, so a fix takes it off the list.
 */
function againstList(found, list) {
  const over = [...found]
    .filter(([key, where]) => where.length > (list.get(key) ?? 0))
    .map(([key, where]) => `${key}: ${where.length}, list allows ${list.get(key) ?? 0} (${where.join("; ")})`);
  const under = [...list]
    .filter(([key, allowed]) => (found.get(key)?.length ?? 0) < allowed)
    .map(([key, allowed]) => `${key}: ${found.get(key)?.length ?? 0}, list says ${allowed}`);
  return { over, under };
}

// ---------------------------------------------------------------------------------------------------------------------
// The lists: what was already there on 18 December 2026. Lower a count or take an entry off when you fix it; never add.

/** Hooks given a bare number (rule 4): give the id a named constant from the cache, or hook by name. */
const BARE_ID_HOOKS = new Map([
  ["plugins/quests/quests/DragonSlayerII.Quest.js", 1],
]);

/** Plugins that require core from src/ or dist/ (rule 2): take it from api.core instead. */
const CORE_REQUIRES = new Map([
  ["plugins/accounts/setup/Actions.AccountSetup.js", 1],
  ["plugins/areas/MotherlodeMine.plugin.js", 7],
  ["plugins/areas/RevenantCaves.plugin.js", 3],
  ["plugins/areas/Wilderness.plugin.js", 11],
  ["plugins/areas/deathsoffice/Coffer.DeathsOffice.js", 1],
  ["plugins/areas/deathsoffice/Retrieval.DeathsOffice.js", 1],
  ["plugins/areas/ferox/Bounds.FeroxEnclave.js", 2],
  ["plugins/areas/ferox/CastleWarsPortal.FeroxEnclave.js", 1],
  ["plugins/areas/ferox/FreeForAll.FeroxEnclave.js", 1],
  ["plugins/areas/motherlode/Machine.MotherlodeMine.js", 10],
  ["plugins/areas/motherlode/Rockfalls.MotherlodeMine.js", 6],
  ["plugins/areas/motherlode/State.MotherlodeMine.js", 2],
  ["plugins/areas/motherlode/Veins.MotherlodeMine.js", 5],
  ["plugins/areas/motherlode/World.MotherlodeMine.js", 5],
  ["plugins/areas/strongholdofsecurity/Data.StrongholdOfSecurity.js", 2],
  ["plugins/areas/strongholdofsecurity/Dialogues.StrongholdOfSecurity.js", 1],
  ["plugins/areas/strongholdofsecurity/Doors.StrongholdOfSecurity.js", 9],
  ["plugins/areas/strongholdofsecurity/Rewards.StrongholdOfSecurity.js", 10],
  ["plugins/areas/strongholdofsecurity/Travel.StrongholdOfSecurity.js", 5],
  ["plugins/areas/tutorialisland/Interface.TutorialIsland.js", 1],
  ["plugins/bosses/GemstoneCrab.plugin.js", 13],
  ["plugins/bosses/mimic/Retrieval.Mimic.js", 1],
  ["plugins/bosses/vorkath/Retrieval.Vorkath.js", 1],
  ["plugins/bosses/zulrah/Shrine.Zulrah.js", 1],
  ["plugins/combat/HomeTeleports.plugin.js", 1],
  ["plugins/combat/KillStreaks.plugin.js", 5],
  ["plugins/combat/effects/DharoksArmour.EquipmentEffects.js", 1],
  ["plugins/combat/effects/Gadderhammer.EquipmentEffects.js", 1],
  ["plugins/combat/effects/GearChecks.EquipmentEffects.js", 3],
  ["plugins/combat/effects/InquisitorsArmour.EquipmentEffects.js", 3],
  ["plugins/combat/effects/JusticiarArmour.EquipmentEffects.js", 4],
  ["plugins/combat/effects/LeafBladedBattleaxe.EquipmentEffects.js", 2],
  ["plugins/combat/effects/ObsidianArmour.EquipmentEffects.js", 1],
  ["plugins/combat/effects/SalveAmulet.EquipmentEffects.js", 1],
  ["plugins/combat/effects/SpiritShields.EquipmentEffects.js", 2],
  ["plugins/combat/effects/Vampyrebane.EquipmentEffects.js", 1],
  ["plugins/combat/specials/MorrigansThrowingAxeBh.SpecialAttack.js", 1],
  ["plugins/commands/AdminCommands.plugin.js", 30],
  ["plugins/commands/ClickTeleport.plugin.js", 2],
  ["plugins/commands/DisplayName.plugin.js", 1],
  ["plugins/commands/MaxGear.plugin.js", 1],
  ["plugins/commands/PlayerCommands.plugin.js", 7],
  ["plugins/interface/CustomShops.plugin.js", 4],
  ["plugins/interface/EquipmentStats.plugin.js", 4],
  ["plugins/interface/FriendsChatManager.js", 8],
  ["plugins/interface/GrandExchange.plugin.js", 7],
  ["plugins/interface/MaxHitsInterface.plugin.js", 3],
  ["plugins/interface/PriceChecker.plugin.js", 6],
  ["plugins/interface/SetSkillLevel.plugin.js", 4],
  ["plugins/interface/Settings.plugin.js", 3],
  ["plugins/interface/Teleports.plugin.js", 3],
  ["plugins/interface/WorldMapPosition.plugin.js", 3],
  ["plugins/interface/XpReward.plugin.js", 7],
  ["plugins/items/BarrowsEquipment.plugin.js", 13],
  ["plugins/items/ChuggingBarrel.plugin.js", 1],
  ["plugins/items/CrystalArmour.plugin.js", 1],
  ["plugins/items/DizanasQuiver.plugin.js", 4],
  ["plugins/items/ElementalStaves.plugin.js", 2],
  ["plugins/items/Emblems.plugin.js", 4],
  ["plugins/items/Jewellery.plugin.js", 8],
  ["plugins/items/Keris.plugin.js", 3],
  ["plugins/items/LootKeys.plugin.js", 11],
  ["plugins/items/LootingBag.plugin.js", 8],
  ["plugins/items/OrnamentKits.plugin.js", 1],
  ["plugins/items/Potions.plugin.js", 14],
  ["plugins/items/QuestRewardDeathCoins.plugin.js", 2],
  ["plugins/items/RingOfEndurance.plugin.js", 2],
  ["plugins/items/RingOfLife.plugin.js", 2],
  ["plugins/items/RingOfWealth.plugin.js", 6],
  ["plugins/items/ScytheOfVitur.plugin.js", 1],
  ["plugins/items/Teleports.Jewellery.js", 4],
  ["plugins/items/ToxicStaffOfTheDead.plugin.js", 2],
  ["plugins/items/TwistedBow.plugin.js", 4],
  ["plugins/items/VenatorBow.plugin.js", 1],
  ["plugins/items/WebweaverBow.plugin.js", 1],
  ["plugins/items/brokenitems/Death.BrokenItems.js", 1],
  ["plugins/items/diaryrewards/Alchemy.DiaryRewards.js", 1],
  ["plugins/minigames/Barrows.plugin.js", 15],
  ["plugins/minigames/DuelArena.plugin.js", 13],
  ["plugins/minigames/Inferno.plugin.js", 1],
  ["plugins/minigames/PestControl.plugin.js", 22],
  ["plugins/minigames/barbarianassault/Match.BarbarianAssault.js", 1],
  ["plugins/minigames/duelarena/Loadouts.DuelArena.js", 3],
  ["plugins/minigames/lms/Loadouts.LastManStanding.js", 1],
  ["plugins/minigames/magearena/Spells.MageArena.js", 1],
  ["plugins/minigames/taibwowannaicleanup/Parcels.TaiBwoWannaiCleanup.js", 1],
  ["plugins/minigames/toa/Retrieval.TombsOfAmascut.js", 1],
  ["plugins/minigames/tob/Retrieval.TheatreOfBlood.js", 1],
  ["plugins/modes/PvpMode.plugin.js", 2],
  ["plugins/modes/pvp/Presets.PvpMode.js", 21],
  ["plugins/npcs/Dragons.plugin.js", 8],
  ["plugins/npcs/NpcDialogues.plugin.js", 13],
  ["plugins/npcs/NpcDrops.plugin.js", 5],
  ["plugins/npcs/Pets.plugin.js", 10],
  ["plugins/npcs/Shopkeepers.plugin.js", 2],
  ["plugins/npcs/SilkMerchant.plugin.js", 3],
  ["plugins/npcs/TrainingSkeleton.plugin.js", 2],
  ["plugins/npcs/pets/Recovery.Pets.js", 1],
  ["plugins/objects/Altars.plugin.js", 8],
  ["plugins/objects/BananaTree.plugin.js", 4],
  ["plugins/objects/BankDepositBooth.plugin.js", 4],
  ["plugins/objects/ClimbLinks.js", 5],
  ["plugins/objects/DairyCow.plugin.js", 9],
  ["plugins/objects/Ladders.plugin.js", 6],
  ["plugins/objects/Pickable.plugin.js", 12],
  ["plugins/objects/RejuvenationPool.plugin.js", 4],
  ["plugins/objects/Windmill.plugin.js", 5],
  ["plugins/persistence/JsonPlayerPersistence.plugin.js", 12],
  ["plugins/persistence/SqlitePlayerPersistence.plugin.js", 12],
  ["plugins/player-sdk/ClientCollision.PlayerSdk.js", 2],
  ["plugins/player-sdk/ClientScene.PlayerSdk.js", 1],
  ["plugins/player-sdk/MapIcons.PlayerSdk.js", 1],
  ["plugins/player-sdk/ObjectReach.PlayerSdk.js", 1],
  ["plugins/player-sdk/Queries.PlayerSdk.js", 3],
  ["plugins/player-sdk/Scene.PlayerSdk.js", 12],
  ["plugins/player-sdk/Sdk.PlayerSdk.js", 1],
  ["plugins/player-sdk/WorldLocations.PlayerSdk.js", 1],
  ["plugins/quests/QuestCommand.plugin.js", 1],
  ["plugins/quests/QuestRuntime.js", 1],
  ["plugins/quests/quests/FallenFromGrace.Quest.js", 2],
  ["plugins/skills/Fishing.plugin.js", 8],
  ["plugins/skills/Mining.plugin.js", 11],
  ["plugins/skills/Woodcutting.plugin.js", 10],
  ["plugins/skills/agility/courses/AgilityPyramid.Agility.js", 3],
  ["plugins/skills/agility/courses/AlKharidRooftop.Agility.js", 1],
  ["plugins/skills/agility/courses/ArdougneRooftop.Agility.js", 1],
  ["plugins/skills/agility/courses/BarbarianOutpost.Agility.js", 1],
  ["plugins/skills/agility/courses/CanifisRooftop.Agility.js", 1],
  ["plugins/skills/agility/courses/DraynorRooftop.Agility.js", 1],
  ["plugins/skills/agility/courses/FaladorRooftop.Agility.js", 1],
  ["plugins/skills/agility/courses/GnomeStronghold.Agility.js", 1],
  ["plugins/skills/agility/courses/PollnivneachRooftop.Agility.js", 1],
  ["plugins/skills/agility/courses/PrifddinasRooftop.Agility.js", 1],
  ["plugins/skills/agility/courses/RellekkaRooftop.Agility.js", 1],
  ["plugins/skills/agility/courses/SeersRooftop.Agility.js", 1],
  ["plugins/skills/agility/courses/VarrockRooftop.Agility.js", 1],
  ["plugins/skills/agility/courses/WildernessCourse.Agility.js", 1],
  ["plugins/skills/construction/Menagerie.Construction.js", 1],
  ["plugins/skills/sailing/BoatFacilities.Sailing.js", 1],
  ["plugins/skills/sailing/BoatParts.Sailing.js", 1],
  ["plugins/skills/sailing/BoatShop.Sailing.js", 1],
  ["plugins/skills/sailing/BoatTeleport.Sailing.js", 1],
  ["plugins/skills/sailing/Cargo.Sailing.js", 1],
  ["plugins/skills/sailing/CargoHold.Sailing.js", 7],
  ["plugins/skills/sailing/Commands.Sailing.js", 6],
  ["plugins/skills/sailing/Gangplank.Sailing.js", 9],
  ["plugins/skills/sailing/Helm.Sailing.js", 12],
  ["plugins/skills/sailing/Kegs.Sailing.js", 7],
  ["plugins/skills/sailing/Panel.Sailing.js", 5],
  ["plugins/skills/sailing/SailingContent.Sailing.js", 8],
  ["plugins/skills/sailing/Salvaging.Sailing.js", 11],
  ["plugins/skills/sailing/Shipwrecks.Salvaging.js", 8],
  ["plugins/skills/sailing/Shipwright.Sailing.js", 10],
  ["plugins/skills/sailing/Shipyard.Sailing.js", 15],
  ["plugins/skills/sailing/ShipyardFacilities.Sailing.js", 10],
  ["plugins/skills/sailing/SummonBoat.Sailing.js", 1],
  ["plugins/skills/sailing/Trim.Helm.js", 12],
  ["plugins/skills/sailing/WindCatcher.Helm.js", 8],
  ["plugins/skills/sailing/barracudatrials/Run.BarracudaTrials.js", 1],
  ["plugins/skills/smithing/Common.Smithing.js", 1],
  ["plugins/tools/cache-editor/Catalog.CacheEditor.plugin.js", 1],
  ["plugins/tools/worldadmin/ItemIcons.WorldAdmin.js", 1],
  ["plugins/world/BarnabyFerry.plugin.js", 2],
  ["plugins/world/Darkness.plugin.js", 2],
  ["plugins/world/EditModeApi.plugin.js", 2],
  ["plugins/world/FairyRings.plugin.js", 3],
  ["plugins/world/GnomeGliders.plugin.js", 3],
  ["plugins/world/ProceduralRegionStream.plugin.js", 5],
  ["plugins/world/gravestones/Interface.Gravestones.js", 1],
  ["plugins/world/procedural/BuildingUtil.ProceduralRegionStream.js", 1],
  ["plugins/world/procedural/LadderUtil.ProceduralRegionStream.js", 2],
  ["plugins/world/procedural/RegionBuildingAnalysisUtil.ProceduralRegionStream.js", 4],
  ["plugins/world/procedural/TerrainBiomeUtil.ProceduralRegionStream.js", 1],
]);

/** Plugins that release a movement hold without checking it is still their own (#7939). */
const UNGUARDED_MOVEMENT_RELEASES = new Map([
  ["plugins/areas/BabaYagasHouse.plugin.js", 1],
  ["plugins/areas/CatacombsOfKourend.plugin.js", 1],
  ["plugins/areas/CooksGuild.plugin.js", 2],
  ["plugins/areas/DorgeshuunGuides.plugin.js", 2],
  ["plugins/areas/SophanemBankLadder.plugin.js", 1],
  ["plugins/areas/brimhavendungeon/Backdoor.BrimhavenDungeon.js", 1],
  ["plugins/areas/brimhavendungeon/Entry.BrimhavenDungeon.js", 1],
  ["plugins/areas/shantaypass/Gate.ShantayPass.js", 1],
  ["plugins/areas/strongholdofsecurity/Doors.StrongholdOfSecurity.js", 1],
  ["plugins/areas/strongholdofsecurity/Travel.StrongholdOfSecurity.js", 1],
  ["plugins/bosses/Elvarg.plugin.js", 1],
  ["plugins/bosses/godwars/Common.GodWars.js", 1],
  ["plugins/bosses/godwars/Dungeon.GodWars.js", 1],
  ["plugins/bosses/madangel/Fight.MadAngel.js", 2],
  ["plugins/bosses/moonsofperil/BlueMoon.MoonsOfPeril.js", 1],
  ["plugins/bosses/moonsofperil/EclipseMoon.MoonsOfPeril.js", 1],
  ["plugins/bosses/nex/Fight.Nex.js", 1],
  ["plugins/bosses/nightmare/Fight.Nightmare.js", 1],
  ["plugins/bosses/nightmare/Flowers.Nightmare.js", 2],
  ["plugins/bosses/nightmare/Surge.Nightmare.js", 1],
  ["plugins/bosses/sarachnis/Entrance.Sarachnis.js", 2],
  ["plugins/bosses/scurrius/Lair.Scurrius.js", 1],
  ["plugins/bosses/skotizo/Common.Skotizo.js", 1],
  ["plugins/bosses/vardorvis/Strangle.Vardorvis.js", 2],
  ["plugins/bosses/yama/Fight.Yama.js", 2],
  ["plugins/bosses/yama/Judge.Yama.js", 1],
  ["plugins/combat/HomeTeleportSequence.js", 2],
  ["plugins/items/PendantOfAtes.plugin.js", 1],
  ["plugins/items/skillcapes/MacIsland.SkillCapes.js", 1],
  ["plugins/minigames/gauntlet/EchoHunllef.Gauntlet.js", 1],
  ["plugins/minigames/gauntlet/Hunllef.Gauntlet.js", 1],
  ["plugins/minigames/guardiansoftherift/Shared.GuardiansOfTheRift.js", 1],
  ["plugins/minigames/impetuousimpulses/Defenders.ImpetuousImpulses.js", 1],
  ["plugins/minigames/impetuousimpulses/Entry.ImpetuousImpulses.js", 1],
  ["plugins/minigames/impetuousimpulses/Gate.ImpetuousImpulses.js", 1],
  ["plugins/minigames/impetuousimpulses/Wheat.ImpetuousImpulses.js", 1],
  ["plugins/minigames/inferno/Entry.Inferno.js", 3],
  ["plugins/minigames/inferno/Run.Inferno.js", 2],
  ["plugins/minigames/inferno/Zuk.Inferno.js", 1],
  ["plugins/minigames/lms/Match.LastManStanding.js", 2],
  ["plugins/minigames/mixology/Stairs.Mixology.js", 2],
  ["plugins/minigames/shadesofmortton/Shades.ShadesOfMortton.js", 1],
  ["plugins/minigames/sorceressgarden/Apprentice.SorceresssGarden.js", 1],
  ["plugins/minigames/sorceressgarden/Maze.SorceresssGarden.js", 2],
  ["plugins/minigames/taibwowannaicleanup/Grove.TaiBwoWannaiCleanup.js", 1],
  ["plugins/minigames/tempoross/Cannons.Tempoross.js", 1],
  ["plugins/minigames/tempoross/Tethers.Tempoross.js", 1],
  ["plugins/minigames/tfa/Entry.FracturedArchive.js", 4],
  ["plugins/minigames/tfa/Ocellus.FracturedArchive.js", 1],
  ["plugins/minigames/tfa/RaidState.FracturedArchive.js", 8],
  ["plugins/minigames/toa/Akkha.TombsOfAmascut.js", 1],
  ["plugins/minigames/toa/BaBa.TombsOfAmascut.js", 2],
  ["plugins/minigames/toa/Scabaras.TombsOfAmascut.js", 1],
  ["plugins/minigames/toa/Wardens.TombsOfAmascut.js", 5],
  ["plugins/minigames/tob/Entry.TheatreOfBlood.js", 4],
  ["plugins/minigames/tob/RaidState.TheatreOfBlood.js", 2],
  ["plugins/minigames/tob/Spectate.TheatreOfBlood.js", 1],
  ["plugins/minigames/tob/Verzik.TheatreOfBlood.js", 2],
  ["plugins/minigames/tzhaar/Resurrection.TzhaarFightCaves.js", 1],
  ["plugins/minigames/tzhaarketrak/Challenge.TzHaarKetRak.js", 1],
  ["plugins/modes/leagueareas/HomeTeleport.LeagueAreaUnlocks.js", 1],
  ["plugins/modes/leagueareas/YamaExit.LeagueAreaUnlocks.js", 1],
  ["plugins/npcs/Caique.plugin.js", 2],
  ["plugins/npcs/CamdozaalGolems.plugin.js", 2],
  ["plugins/npcs/DormantNpcs.plugin.js", 1],
  ["plugins/npcs/vampyrejuveniles/Hold.VampyreJuveniles.js", 1],
  ["plugins/objects/Ladders.plugin.js", 1],
  ["plugins/quests/anothersliceofham/Railway.AnotherSliceOfHAM.js", 1],
  ["plugins/quests/anothersliceofham/Tunnel.AnotherSliceOfHAM.js", 3],
  ["plugins/quests/anothersliceofham/Village.AnotherSliceOfHAM.js", 1],
  ["plugins/quests/beneathcursedsands/Common.BeneathCursedSands.js", 1],
  ["plugins/quests/beneathcursedsands/Tomb.BeneathCursedSands.js", 1],
  ["plugins/quests/betweenarock/Mine.BetweenARock.js", 2],
  ["plugins/quests/betweenarock/Scenes.BetweenARock.js", 4],
  ["plugins/quests/birdsandthewasps/Scenes.BirdsAndTheWasps.js", 2],
  ["plugins/quests/cabinfever/Scenes.CabinFever.js", 1],
  ["plugins/quests/contact/Scenes.Contact.js", 1],
  ["plugins/quests/corsaircurse/Scenes.CorsairCurse.js", 3],
  ["plugins/quests/crab/Ceremony.CrabQuest.js", 1],
  ["plugins/quests/daddyshome/Lecture.DaddysHome.js", 2],
  ["plugins/quests/deathtothedorgeshuun/Hideout.DeathToTheDorgeshuun.js", 1],
  ["plugins/quests/deathtothedorgeshuun/Mill.DeathToTheDorgeshuun.js", 2],
  ["plugins/quests/fairytalei/Scenes.FairytaleIGrowingPains.js", 4],
  ["plugins/quests/fairytaleii/Scenes.FairytaleIICureAQueen.js", 2],
  ["plugins/quests/fenkenstrain/Common.CreatureOfFenkenstrain.js", 1],
  ["plugins/quests/fightarena/Scenes.FightArena.js", 3],
  ["plugins/quests/finaldawn/Ennius.TheFinalDawn.js", 1],
  ["plugins/quests/finaldawn/Metzli.TheFinalDawn.js", 1],
  ["plugins/quests/fremenniktrials/Bard.FremennikTrials.js", 1],
  ["plugins/quests/fremenniktrials/Warrior.FremennikTrials.js", 2],
  ["plugins/quests/garden/Falador.GardenOfTranquillity.js", 2],
  ["plugins/quests/garden/Finale.GardenOfTranquillity.js", 2],
  ["plugins/quests/garden/Statues.GardenOfTranquillity.js", 1],
  ["plugins/quests/generalsshadow/Bouncer.TheGeneralsShadow.js", 3],
  ["plugins/quests/ghostsahoy/Voyage.GhostsAhoy.js", 3],
  ["plugins/quests/grandtree/Demon.GrandTree.js", 2],
  ["plugins/quests/grandtree/Scenes.GrandTree.js", 6],
  ["plugins/quests/hallowvale/Errands.DarknessOfHallowvale.js", 1],
  ["plugins/quests/hallowvale/Hassle.DarknessOfHallowvale.js", 5],
  ["plugins/quests/hallowvale/Lab.DarknessOfHallowvale.js", 1],
  ["plugins/quests/inaid/Rod.InAidOfTheMyreque.js", 1],
  ["plugins/quests/insearchofthemyreque/Bridge.InSearchOfTheMyreque.js", 2],
  ["plugins/quests/losttribe/Cellar.LostTribe.js", 1],
  ["plugins/quests/monkeymadnessi/Battle.MonkeyMadnessI.js", 2],
  ["plugins/quests/monkeymadnessi/Common.MonkeyMadnessI.js", 1],
  ["plugins/quests/monkeymadnessi/Jail.MonkeyMadnessI.js", 1],
  ["plugins/quests/monkeymadnessi/Scenes.MonkeyMadnessI.js", 1],
  ["plugins/quests/monkeymadnessii/Scene.MonkeyMadnessII.js", 1],
  ["plugins/quests/onesmallfavour/Lights.OneSmallFavour.js", 1],
  ["plugins/quests/quests/ARuffSituation.Quest.js", 1],
  ["plugins/quests/quests/AnotherSliceOfHAM.Quest.js", 1],
  ["plugins/quests/quests/BelowIceMountain.Quest.js", 6],
  ["plugins/quests/quests/BetweenARock.Quest.js", 1],
  ["plugins/quests/quests/BlackKnightsFortress.Quest.js", 1],
  ["plugins/quests/quests/CabinFever.Quest.js", 1],
  ["plugins/quests/quests/ChildrenOfTheSun.Quest.js", 1],
  ["plugins/quests/quests/CrabQuest.Quest.js", 1],
  ["plugins/quests/quests/Darkmeyer.SinsOfTheFather.js", 1],
  ["plugins/quests/quests/DemonSlayer.Quest.js", 1],
  ["plugins/quests/quests/DragonSlayer.Quest.js", 7],
  ["plugins/quests/quests/ElementalWorkshopI.Quest.js", 2],
  ["plugins/quests/quests/ElementalWorkshopII.Quest.js", 1],
  ["plugins/quests/quests/ErnestTheChicken.Quest.js", 2],
  ["plugins/quests/quests/FightArena.Quest.js", 2],
  ["plugins/quests/quests/GardenOfDeath.Quest.js", 2],
  ["plugins/quests/quests/GertrudesCat.Quest.js", 1],
  ["plugins/quests/quests/GettingAhead.Quest.js", 3],
  ["plugins/quests/quests/GoblinCook.RecipeForDisaster.js", 2],
  ["plugins/quests/quests/Graveyard.SinsOfTheFather.js", 1],
  ["plugins/quests/quests/HandInTheSand.Quest.js", 1],
  ["plugins/quests/quests/HauntedMine.Quest.js", 1],
  ["plugins/quests/quests/HazeelCult.Quest.js", 4],
  ["plugins/quests/quests/HeroesQuest.Quest.js", 2],
  ["plugins/quests/quests/IdesOfMilk.Quest.js", 4],
  ["plugins/quests/quests/ImpCatcher.Quest.js", 1],
  ["plugins/quests/quests/InSearchOfTheMyreque.Quest.js", 2],
  ["plugins/quests/quests/Invasion.DefenderOfVarrock.js", 1],
  ["plugins/quests/quests/LostTribe.Quest.js", 2],
  ["plugins/quests/quests/LunarDiplomacy.Quest.js", 2],
  ["plugins/quests/quests/MakingHistory.Quest.js", 1],
  ["plugins/quests/quests/MerlinsCrystal.Quest.js", 1],
  ["plugins/quests/quests/MisthalinMystery.Quest.js", 2],
  ["plugins/quests/quests/MonkeyMadnessII.Quest.js", 1],
  ["plugins/quests/quests/Pandemonium.Quest.js", 1],
  ["plugins/quests/quests/PathOfGlouphrie.Quest.js", 1],
  ["plugins/quests/quests/PerilousMoons.Quest.js", 2],
  ["plugins/quests/quests/PiratesTreasure.Quest.js", 3],
  ["plugins/quests/quests/PlagueCity.Quest.js", 5],
  ["plugins/quests/quests/QueenOfThieves.Quest.js", 2],
  ["plugins/quests/quests/RecipeForDisaster.Quest.js", 3],
  ["plugins/quests/quests/RestlessGhost.Quest.js", 2],
  ["plugins/quests/quests/RomeoAndJuliet.Quest.js", 4],
  ["plugins/quests/quests/Scene.SinsOfTheFather.js", 1],
  ["plugins/quests/quests/Scenes.DefenderOfVarrock.js", 1],
  ["plugins/quests/quests/Scenes.Scrambled.js", 1],
  ["plugins/quests/quests/Shared.SecretsOfTheNorth.js", 1],
  ["plugins/quests/quests/SleepingGiants.Quest.js", 2],
  ["plugins/quests/quests/Slepe.SinsOfTheFather.js", 1],
  ["plugins/quests/quests/SongOfTheElves.Quest.js", 3],
  ["plugins/quests/quests/SpiritsOfTheElid.Quest.js", 1],
  ["plugins/quests/quests/TearsOfGuthix.Quest.js", 3],
  ["plugins/quests/quests/TempleOfTheEye.Quest.js", 3],
  ["plugins/quests/quests/TheFinalDawn.Quest.js", 1],
  ["plugins/quests/quests/TheFremennikExiles.Quest.js", 1],
  ["plugins/quests/quests/TheWritingsOnTheWall.Quest.js", 4],
  ["plugins/quests/quests/WaterfallQuest.Quest.js", 3],
  ["plugins/quests/quests/WhatLiesBelow.Quest.js", 2],
  ["plugins/quests/quests/WitchsHouse.Quest.js", 2],
  ["plugins/quests/recruitmentdrive/Course.RecruitmentDrive.js", 2],
  ["plugins/quests/seaslug/Scenes.SeaSlug.js", 1],
  ["plugins/quests/soulsbane/Rift.SoulsBane.js", 1],
  ["plugins/quests/soulsbane/Tolna.SoulsBane.js", 1],
  ["plugins/quests/trollromance/Mountain.TrollRomance.js", 1],
  ["plugins/quests/undergroundpass/Lair.UndergroundPass.js", 1],
  ["plugins/quests/valetotems/Scenes.ValeTotems.js", 1],
  ["plugins/quests/wanted/Scenes.Wanted.js", 1],
  ["plugins/quests/wgs/Alliance.WhileGuthixSleeps.js", 2],
  ["plugins/quests/wgs/Stone.WhileGuthixSleeps.js", 2],
  ["plugins/skills/Runecrafting.plugin.js", 1],
  ["plugins/skills/construction/Dungeon.Construction.js", 1],
  ["plugins/skills/construction/House.Construction.js", 1],
  ["plugins/skills/construction/Scrying.Construction.js", 1],
  ["plugins/skills/construction/ThroneRoom.Construction.js", 1],
  ["plugins/skills/ectofuntus/Ectophial.Ectofuntus.js", 1],
  ["plugins/skills/farming/Hespori.Farming.js", 3],
  ["plugins/skills/sailing/seacombat/Loot.SeaCombat.js", 1],
  ["plugins/skills/slayer/WallBeast.Slayer.js", 2],
  ["plugins/skills/thieving/HamHideout.Thieving.js", 3],
  ["plugins/world/Bellshroom.plugin.js", 1],
  ["plugins/world/CharterShips.plugin.js", 2],
  ["plugins/world/GnomeGliders.plugin.js", 1],
  ["plugins/world/LakeMolchBoaty.plugin.js", 2],
  ["plugins/world/MagicCarpets.plugin.js", 1],
  ["plugins/world/MagicMushtrees.plugin.js", 2],
  ["plugins/world/SpiritTrees.plugin.js", 2],
  ["plugins/world/TarSwampMushroom.plugin.js", 1],
  ["plugins/world/balloontransport/Controls.BalloonTransport.js", 1],
  ["plugins/world/canoes/Network.Canoes.js", 1],
  ["plugins/world/ferries/Morytania.Ferries.js", 1],
  ["plugins/world/quetzals/Common.Quetzals.js", 1],
  ["plugins/world/quetzals/Renu.Quetzals.js", 1],
  ["plugins/world/quetzals/Whistle.Quetzals.js", 1],
]);

/** "npc,x,y,plane" -> how many rows spawn that NPC there, for tiles that already had more than one. */
const DUPLICATE_SPAWNS = new Map([
  ["1029,3746,3334,0", 2], // Sleepwalker
  ["3544,3371,9301,0", 2], // Desert snake / Snake
  ["3544,3371,9303,0", 2], // Desert snake / Snake
  ["3544,3371,9305,0", 2], // Desert snake / Snake
  ["3544,3371,9307,0", 2], // Desert snake / Snake
  ["3544,3371,9309,0", 2], // Desert snake / Snake
  ["3544,3373,9301,0", 2], // Desert snake / Snake
  ["3544,3373,9303,0", 2], // Desert snake / Snake
  ["3544,3373,9306,0", 2], // Desert snake / Snake
  ["3544,3373,9308,0", 2], // Desert snake / Snake
  ["3544,3375,9301,0", 2], // Desert snake / Snake
  ["3544,3375,9303,0", 2], // Desert snake / Snake
  ["3544,3375,9305,0", 2], // Desert snake / Snake
  ["3544,3375,9307,0", 2], // Desert snake / Snake
  ["3544,3375,9309,0", 2], // Desert snake / Snake
  ["5823,2390,10286,1", 2], // Ice troll runt / Frenzied ice troll runt
  ["5823,2393,10286,1", 2], // Ice troll runt / Frenzied ice troll runt
  ["5823,2396,10286,1", 2], // Ice troll runt / Frenzied ice troll runt
  ["5824,2376,10280,1", 2], // Ice troll male / Frenzied ice troll male
  ["5824,2378,10271,1", 2], // Ice troll male / Frenzied ice troll male
  ["5824,2386,10268,1", 2], // Ice troll male / Frenzied ice troll male
  ["5824,2397,10271,1", 2], // Ice troll male / Frenzied ice troll male
  ["5824,2401,10285,1", 2], // Ice troll male / Frenzied ice troll male
  ["5825,2381,10285,1", 2], // Ice troll female / Frenzied ice troll female
  ["5825,2382,10275,1", 2], // Ice troll female / Frenzied ice troll female
  ["5825,2388,10272,1", 2], // Ice troll female / Frenzied ice troll female
  ["5825,2388,10283,1", 2], // Ice troll female / Frenzied ice troll female
  ["5825,2393,10280,1", 2], // Ice troll female / Frenzied ice troll female
  ["5825,2398,10278,1", 2], // Ice troll female / Frenzied ice troll female
  ["5825,2420,10274,1", 2], // Ice troll female / Frenzied ice troll female
  ["5826,2383,10281,1", 2], // Ice troll grunt / Frenzied ice troll grunt
  ["5826,2388,10277,1", 2], // Ice troll grunt / Frenzied ice troll grunt
  ["5826,2394,10274,1", 2], // Ice troll grunt / Frenzied ice troll grunt
  ["7074,1479,3873,0", 3], // <col=ff9040>Blasted ore</col>
  ["7074,1498,3870,0", 3], // <col=ff9040>Blasted ore</col>
  ["9233,2299,3328,0", 2], // Mourner
]);

// ---------------------------------------------------------------------------------------------------------------------

const found = scan();

test("the scanner finds what it should (guards against matching nothing)", () => {
  assert.ok(found.pluginFiles > 3000, `read ${found.pluginFiles} plugin files`);
  assert.ok(found.hookCalls > 10000, `found ${found.hookCalls} hook calls`);
  assert.ok(found.commands.length > 250, `found ${found.commands.length} registerCommand calls`);
  assert.ok(found.spawnRows > 30000, `read ${found.spawnRows} spawn rows`);
  assert.deepEqual(found.unreadCalls, [], "the argument reader lost its place in these calls: fix callArguments or stripComments");
});

test("every JSON file under data/ and plugins/ parses", () => {
  const broken = [];
  for (const file of ["data", "plugins"].flatMap((dir) => filesUnder(path.join(ROOT, dir), /\.json$/))) {
    try {
      JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      broken.push(`${relative(file)}: ${error.message}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("every command declares the rank that may run it (server/AGENTS.md rule 8)", () => {
  const unranked = found.commands.filter(({ args }) => args.length < 3).map(({ file, line, args }) => `${file}:${line} ${args[0]}`);
  assert.deepEqual(unranked, [], "with no third argument every player may run it: pass the lowest PlayerRights that may");
});

test("hooks match by name or a named constant, never a bare number (rule 4)", () => {
  const { over, under } = againstList(found.bareIds, BARE_ID_HOOKS);
  assert.deepEqual(over, [], 'hook by name (api.onObjectInteraction("Ladder", { "Climb-up": climbUp })), or name the id with a constant from the cache');
  assert.deepEqual(under, [], "fixed: lower its count in BARE_ID_HOOKS, or take it off");
});

test("plugins reach core through api.core, not by requiring src/ or dist/ (rule 2)", () => {
  const { over, under } = againstList(found.coreRequires, CORE_REQUIRES);
  assert.deepEqual(over, [], "take the class from api.core; if it is missing, add it to getCoreApi() and PluginCoreApi");
  assert.deepEqual(under, [], "fixed: lower its count in CORE_REQUIRES, or take it off");
});

test("a plugin that releases a movement hold checks the hold is still its own (#7939)", () => {
  const { over, under } = againstList(found.unguardedReleases, UNGUARDED_MOVEMENT_RELEASES);
  assert.deepEqual(over, [], "save queue.getBlockMovementGeneration() right after setBlockMovement(true) and release only while it is unchanged, as plugins/quests/quests/RumDeal.Quest.js does");
  assert.deepEqual(under, [], "fixed: lower its count in UNGUARDED_MOVEMENT_RELEASES, or take it off");
});

test("no NPC spawns twice on the same tile", () => {
  const { over, under } = againstList(found.spawnDuplicates, DUPLICATE_SPAWNS);
  assert.deepEqual(over, [], "data/definitions/npc-spawns.json spawns these twice: remove the extra row, and if a sync adds it back, skip it in npc-spawn-sync.json (docs/npc-spawns.md)");
  assert.deepEqual(under, [], "fixed: lower its count in DUPLICATE_SPAWNS, or take it off");
});
