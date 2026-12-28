#!/usr/bin/env node
/**
 * Import the osrsreboxed ItemSpawnLine export into ground-items.json.
 * Every source-clean row is imported unless it is owned by a quest/instance plugin (OWNED_EXACT,
 * OWNED_LOCATIONS) or a same-item legacy spawn sits within two tiles (held for placement review).
 * Legacy definitions keep their fields and order except where the source explicitly identifies
 * a pickup replacement at the same tile. Raw and conditional rows remain in the report.
 *
 * Infobox Item documents respawn in ticks. For rows with no tile override, apply the item's
 * explicit infobox value as the spawn's timer. This is an import policy, not automatic
 * inheritance supplied by the Wiki map template; untyped overrides never become guessed ticks:
 * a row carrying one stays held unless captures show the spawn, and then takes the infobox value.
 * Members rows use the existing row-membership loader gate.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const SOURCE_PIN = Object.freeze({
  repository: "RSPSApp/osrsreboxed-db",
  revision: "6a0d09b19e5698d18f3b1adc594fe3d2a63e92d9",
  exportSha256: "4c5619a145f07a8ca59496c046aac803bcef8c4249d4d842f87795c72eb75546",
  inputSha256: "00d8bcd0ed7d8d0340f69953fb73aa2e51813f03dbbc964b70d9872fe4ad048a",
});
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
// This member quest stock is public; pickup eligibility remains in TempleOfIkov.Quest.js.
// The producer reconciles case-only page aliases and retains their source identities.
const AUDITED_MEMBER_QUEST_ROWS = new Map([
  ["Staff of Armadyl:84:2638:9906:0", "[[Temple of Ikov (dungeon)|Temple of Ikov]]"],
  ["Staff of armadyl:84:2638:9906:0", "[[Temple of Ikov (dungeon)|Temple of Ikov]]"],
]);
function isAuditedMemberQuestRow(row) {
  const location = AUDITED_MEMBER_QUEST_ROWS.get([row.page,row.id,row.x,row.y,row.plane].join(":"));
  return location !== undefined && row.members === true && location === row.location;
}
// Exact previously audited legacy state, not replacement output. Values to import
// always come from the pinned producer; other legacy discrepancies remain held.
const AUDITED_LEGACY_STATE = new Map([
  ["84:2638:9906:0", { quantity:1, respawn:0, members:false }],
]);
const OWNED_EXACT = new Map([
  ["560:2500:2967:0", "Quests.plugin.js Watchtower definition provider"],
  ["2398:2528:9415:0", "Quests.plugin.js Watchtower definition provider"],
  ["2398:2530:9462:0", "Quests.plugin.js Watchtower definition provider"],
  ["2397:2617:9437:0", "Quests.plugin.js Watchtower definition provider"],
  ["532:1475:9498:1", "MeatAndGreet.Quest.js post-Alpha private scene"],
  ["532:1477:9499:1", "MeatAndGreet.Quest.js post-Alpha private scene"],
  ["532:1478:9497:1", "MeatAndGreet.Quest.js post-Alpha private scene"],
  ["1351:1683:2975:0", "RibbitingTale.Quest.js takes the axe from the Locus logs loc"],
  ["2162:1365:3632:0", "Molch Island's king worm is scenery there (docs/free-item-scenery.md)"],
  ["2349:1466:9573:0", "TheFinalDawn.Quest.js Teumo's basement barrels"],
  ["307:1331:3330:0", "ShadowsOfCustodia.Quest.js definition provider"],
  ["245:3018:10353:0", "WineOfZamorak.plugin.js Deep Wilderness Dungeon wine"],
  // Its 7-tick respawn is taken from the Deep Wilderness Dungeon page and captures (4abb2bfb7).
  ["23489:3018:10353:0", "WineOfZamorak.plugin.js Deep Wilderness Dungeon wine"],
  // c166cbdf2 gave the base tinderboxes a 2-tick respawn with the Castle Wars supplies rework.
  ...[[2431,3072,0],[2423,3080,1],[2368,3135,0],[2376,3127,1]]
    .map(([x,y,z]) => ["590:"+x+":"+y+":"+z, "CastleWars supplies: 2-tick base tinderboxes"]),
]);
// Rows beside a same-item legacy spawn that live captures show as a second, separate spawn:
// rsprox (https://rsprox.net/database) has an obj_add on both tiles in the same recordings.
const SEPARATE_FROM_NEARBY_LEGACY = new Map([
  ["1511:2959:3205:0", "Rimmington logs: 2958,3205 and 2959,3205 both added in 37 recordings"],
]);
// Rows whose only problem is a tile `respawn:` value with no unit. rsprox (https://rsprox.net/database)
// shows each of these spawns on its exact tile with the row's quantity, so it is imported with the
// infobox timer like every other spawn. The only respawns timed (3194,3495, twice) took 95 ticks,
// which fits the 100-tick infobox value scaled for population, not the row's 45.
const CAPTURE_CONFIRMED_UNTYPED = new Set([
  // Body runes
  ...[[3021,3637,0],[3091,3865,0],[3194,3495,0],[3223,3583,0],[3229,3566,0],[3232,3574,0],[3290,3191,1]]
    .map(([x,y,z]) => "559:"+x+":"+y+":"+z),
  // Chaos runes
  ...[[3021,3640],[3137,3833],[3139,3814],[3144,3826],[3145,3814],[3149,3823],[3151,3831]]
    .map(([x,y]) => "562:"+x+":"+y+":0"),
  // Cosmic runes
  "564:2947:3898:0",
]);
// Rows whose tile holds a different legacy item: rsprox shows the Wiki's item there and never the
// legacy one. Keyed by the row, valued by the legacy item id it replaces.
// Coins at 3368,3238 stay held: the Wiki lists a bronze axe on that tile too, and only Leagues
// captures show the coins.
const CAPTURE_CONFIRMED_REPLACEMENTS = new Map([
  // Lit candle, listed as the unlit candle
  ...[[1500,3431,0],[2547,3114,0],[2598,3211,0],[3208,3395,1],[3644,3360,0],[3698,3339,1],[3715,3302,0],[3750,3339,1]]
    .map(([x,y,z]) => ["33:"+x+":"+y+":"+z, 36]),
  // Slice of cake, listed as the whole cake
  ["1895:2691:3203:0", 1891],
  ["1895:2691:3218:0", 1891],
  // Half a redberry pie, listed as the whole pie
  ["2333:3042:3952:0", 2325],
  // Waxed sled, listed as the unwaxed one (CAPTURE_CONFIRMED_VERSIONS)
  ["4084:2804:3785:0", 4083],
]);
// Rows on a page with several versions of one item (one name, several ids), where the Wiki's spawn line does
// not say which version lies there. The source leaves such a row without an id or a timer, so it stays held and
// whatever the legacy data has on the tile is kept. A version named here is the one recordings show on that tile; the
// row takes its id and its infobox timer. Keyed by page and tile, valued by the id.
const CAPTURE_CONFIRMED_VERSIONS = new Map([
  // Trollweiss Mountain's sled is the waxed one in all five recordings of it, never the unwaxed one
  // (rsprox.com 6a2e12566b9e46298af1fce846130f3c, 8fa6a7185b82467daaa48024ce01b99b, 0fa27169aa2042b38b4e7adc9fb0ff7b,
  // b42dff9d4d424090bf7645134461ba64, 78796958eaa94c7f876c99f2734fd7cf).
  ["Sled:2804:3785:0", 4084],
  // The lantern near the Twilight Temple is the unlit one with a white candle in all five recordings of it (rsprox 235/03467,
  // 237/01149), as the Wiki's section for the row says.
  ["Candle lantern:1700:3272:0", 4529],
]);
// Rows the pinned source gives neither an id nor a timer, where a recording shows the item. Keyed by page and tile, valued by
// the recorded id and the timer on the item's current Wiki page.
const CAPTURE_CONFIRMED_UNIDENTIFIED = new Map([
  // The guides inside Trouble Brewing's arena, the first one taken there (rsprox 227/01849, ticks 432-434).
  ["Brewin' guide (unobtainable item):3811:2953:0", { id:8990, respawn:100 }],
  ["Brewin' guide (unobtainable item):3817:2953:0", { id:8990, respawn:100 }],
  // The cabbage in the Salvager Overlook's east tower (CAPTURE_CONFIRMED_TILES).
  ["Cabbage:1645:3285:0", { id:1965, respawn:100 }],
  // The lamp in Corsair Cove Dungeon is the lit one (CAPTURE_CONFIRMED_TILES). Its page has no timer: 100, as UNTIMED_SPAWN_RESPAWNS gives.
  ["Oil lamp:2030:9005:0", { id:4524, respawn:100 }],
]);
// Rows the Wiki gives no timer because the item is never taken: a hook refuses it. They get 100, as UNTIMED_SPAWN_RESPAWNS does, which
// nothing uses. The Summer Shore's keepsakes (SummerShoreKeepsakes.plugin.js): recordings show the first three on these tiles
// (rsprox 235/00939, 235/03456); the tankard is the Wiki's alone.
const NEVER_TAKEN = new Set(["31251:3172:2428:0", "31252:3167:2423:0", "31253:3168:2399:0", "31254:3133:2413:1"]);
// Rows the Wiki lists on an item's ordinary page where recordings show a look-alike of it with its own id, on every one of
// these tiles and never the ordinary item. The row and the legacy definition both take the recorded id.
// Meiyerditch's buckets, which can't be taken (MeiyerditchBuckets.plugin.js): 4 to 75 recordings a tile, rsprox 243/923787 has all.
const CAPTURE_CONFIRMED_IDS = new Map([
  // Oil lamp, Corsair Cove Dungeon: lit, in all 14 recordings of it
  ["4522:2030:9005:0", 4524],
  // Bucket
  ...[
    [3593,3219,0],[3597,3190,0],[3597,3301,0],[3604,3219,0],[3605,3251,1],[3606,3267,0],[3611,3246,1],
    [3621,3282,0],[3622,3243,1],[3624,3211,0],[3624,3236,1],[3626,3254,0],[3626,3259,0],[3627,3291,0],
    [3628,3275,0],[3629,3198,0],[3635,3276,0],[3638,3243,0],
  ].map(([x,y,z]) => ["1925:"+x+":"+y+":"+z, 9660]),
  // Bucket of water
  ...[
    [3596,3210,0],[3598,3190,0],[3601,3303,0],[3604,3252,1],[3604,3300,0],[3612,3214,0],[3612,3224,0],
    [3615,3230,0],[3616,3197,0],[3620,3282,0],[3622,3223,0],[3627,3273,0],[3627,3316,0],[3627,3323,0],
    [3628,3260,0],[3633,3264,0],[3633,3322,0],[3634,3282,0],[3636,3315,0],[3639,3258,1],
  ].map(([x,y,z]) => ["1929:"+x+":"+y+":"+z, 9659]),
]);
const VERSION_REASONS = new Set(["ambiguous-item-id", "missing-positive-infobox-respawn"]);
// Wiki tiles that live recordings place one tile away (a normal-world recording beats the Wiki,
// docs/quests/clock-tower/README.md): the white cog is added on 2577,9655 in rsprox 242/912009 (tick 10872, five
// more adds and the pickup at 11471), 242/912116 and 242/912233, the Wiki lists it on 2578,9655.
// Keyed by the source row, valued by the tile (and plane, where that differs) the spawn takes; the legacy definition moves with it.
const CAPTURE_CONFIRMED_TILES = new Map([
  ["20:2578:9655:0", { x:2577, y:9655 }],
  // The feathered journal and the two coin piles in the Eagles' Peak cave lie on plane 3, where players are; the Wiki
  // lists plane 0, which is empty (rsprox 230/02820, 230/02821, 242/912100, 243/921668).
  ["10179:2004:4983:0", { x:2004, y:4983, plane:3 }],
  ["995:2017:4949:0", { x:2017, y:4949, plane:3 }],
  ["995:2020:4948:0", { x:2020, y:4948, plane:3 }],
  // The Salvager Overlook's east tower has a cabbage and, one tile east of it, a potato, in all eight recordings of the room
  // (rsprox 242/920562). The Wiki lists them on 1645,3285 and 1645,3284.
  ["1965:1645:3285:0", { x:1645, y:3284 }],
  ["1942:1645:3284:0", { x:1646, y:3284 }],
  // The Sunrise Palace's papyrus lies one tile west of its bread, in all ten recordings of the room (rsprox 243/971058).
  // The Wiki lists both on the bread's tile.
  ["970:1672:3159:1", { x:1671, y:3159 }],
  // The Prifddinas mahogany logs: the legacy row's y, 611929, is the Wiki's 6119 with that row's map id (29) run on to it.
  // Three recordings on 3314,6119 show the spawn there (rsprox 237/01103, 01104 and 01106) and nothing on the long number.
  ["6332:3314:611929:0", { x:3314, y:6119 }],
  // Corsair Cove Dungeon's oil lamp lies on plane 1 with the rest of the dungeon (PROJECTED_MAP_IDS); the row has no id to project by
  // (rsprox 230/00350, 233/00778).
  ["4524:2030:9005:0", { x:2030, y:9005, plane:1 }],
  // The Daeyalt essence mine is on plane 2 (rsprox 241/900149).
  ["1269:3670:9772:0", { x:3670, y:9772, plane:2 }],
  // The Yanille Agility Dungeon's lockpick: the Wiki's position is the world map's, which draws Salarin's part elsewhere (rsprox 230/00361).
  ["1523:2631:9480:0", { x:2615, y:9571 }],
]);
// Respawn timers that a live recording measures where the infobox says 100 (a normal-world recording
// beats the Wiki, docs/quests/clock-tower/README.md): in rsprox 242/912009 the blue cog taken at tick 11143
// is back at 11234 and the rat poison taken at 11377 is back at 11468, 91 ticks each. Other worlds took 85 to 95
// ticks, the two a tick apart at most in any one run (presumably scaled with the players online). The black cog's 91 is
// inferred: no recording times it in the world of the 91s, but it took the blue one's number in both that do time it, 89
// in rsprox.com 36efc1fd9cb24b5da3ae15375a5dbe61 (ticks 604-693, blue 481-570) and 94 in d26d02cf88f94aa1a61b1f17e6565043
// (ticks 1031-1125, blue 914-1008). The red and white cogs have no measured pair and keep the infobox timer.
const CAPTURE_CONFIRMED_RESPAWNS = new Map([
  ["21:2613:9639:0", 91],
  ["22:2574:9633:0", 91],
  ["24:2564:9662:0", 91],
  // Witch's House: the ball and the Diary (docs/quests/witchs-house/README.md, rsprox 243/923010, 243/923261).
  ["2407:2935:3460:0", 92],
  ["2408:2903:3471:0", 22],
  // Spirits of the Elid: the ancestral key, back three ticks after each take (rsprox.com 3bcd4d93 ticks 934-937, 090b2699 3014-3017).
  ["6792:3432:2928:0", 3],
]);
// Spawns the Wiki lists with no respawn timer, which the legacy data kept at respawn 0. Each takes a timer here,
// keyed by the legacy definition (after CAPTURE_CONFIRMED_TILES).
// The Wiki and the recordings time three of them: the Royal Trouble engine and lift manual and the Address form have a respawn
// of 0 on their pages, and in rsprox 227/00091 each take removes the item and puts it back in the same tick, so they come back
// after 1 tick, as the keg in The Fremennik Trials does. The Prifddinas mahogany logs row says 100, the spade's 7 ticks is the
// Recruitment Drive plugin's own recorded return (Cheevers.RecruitmentDrive.js, ticks 1308-1315). No page or recording times the rest;
// they get 100, the timer of 2,344 of the 2,868 Wiki rows, as a choice. A timer replaces only a 0: a row the importer resolves
// from the source keeps the source's own.
const UNTIMED_SPAWN_RESPAWNS = new Map([
  ["11680:2739:3581:1", 1], // Address form, Sinclair Mansion
  ["369:2026:5621:0", 100], // Burnt fish, Crash Site Cavern (not reachable by a player)
  ["10010:1500:3423:0", 100], // Insect net, Land's End: no Wiki row, no recording
  ["7967:2504:10287:0", 1], // Engine, Miscellania dungeon
  ["298:2569:9897:0", 100], // Waterfall Dungeon keys
  ["298:2589:9888:0", 100],
  ["7972:2506:10289:0", 1], // Lift manual, Miscellania dungeon
  ["6332:3314:6119:0", 100], // Mahogany logs, Prifddinas: the Wiki row's own timer is 100
  ["5586:2473:4941:0", 7], // Metal spade, Temple Knight training grounds
  ["2959:3752:3297:1", 100], // Rotten food, Slepe (not reachable by a player)
  ["10587:3179:4634:0", 100], // Tarn's diary
]);
// The only definitions that may keep respawn 0, because a plugin owns them and the item is never taken from them:
// the display copies that a take turns into something else and leaves in place, and the items a hook refuses.
const PERMANENT_SPAWNS = new Map([
  ...[[3804,3010],[3812,3017],[3818,3010],[3813,3014],[3823,3001],[3818,2998]]
    .map(([x,y]) => ["8990:"+x+":"+y+":0", "Stations.TroubleBrewing.js: a take gives the real guide and the copy stays"]),
  ...[[2700,10163],[2703,10155],[2718,10163]]
    .map(([x,y]) => ["11046:"+x+":"+y+":0", "Cavern.OlafsQuest.js: a take gives rope and the pile stays"]),
  ["11044:2710:10157:0", "Cavern.OlafsQuest.js: the wreckage can't be taken"],
  ["11044:2711:10157:0", "Cavern.OlafsQuest.js: the wreckage can't be taken"],
  ["4838:2593:3103:1", "ZogreFleshEaters.Quest.js: Sithik refuses a take or a grab"],
  ["740:2379:4712:0", "Lower.LegendsQuest.js: the hat can't be picked up, by hand or by magic"],
  ["6561:3049:3257:0", "AhabsBeer.plugin.js: Ahab refuses a take, and the spell is refused (rsprox 233/00465)"],
  ["6796:3369:9317:0", "SpiritsOfTheElid.Quest.js: the genie refuses a take or a spell (rsprox 232/03199)"],
  ["7155:1822:4827:1", "CabinFever.Quest.js: a take gives rope and the copy stays"],
  ["7156:1814:4825:0", "CabinFever.Quest.js: a take gives a tinderbox and the copy stays"],
]);
/** Definitions with no respawn timer that no plugin keeps in place. */
export function untimedSpawns(definitions) {
  return definitions.filter(d => !(d.respawn > 0) && !PERMANENT_SPAWNS.has(definitionKey(d)));
}
/** Every correction still names a definition that is there, so a moved or removed row can't leave a stale entry. */
export function staleSpawnCorrections(definitions) {
  const keys = new Set(definitions.map(definitionKey));
  return [...UNTIMED_SPAWN_RESPAWNS.keys(), ...PERMANENT_SPAWNS.keys()].filter(key => !keys.has(key));
}
// Legacy definitions a live recording shows are not there: the wreckage in the Brine Rat Cavern holds only the
// barrel's ground form 11044, not the inventory form 11045 as well (rsprox 262fc23ac5d74db8bb3016c683aefb16, tick 11329).
// Its three rope piles hold only the ground form 11046, in all eleven recordings of them and never with the ordinary rope 954
// (rsprox 243/923749, 243/970919). The Wiki's Rope page lists the same tiles as special spawns; those rows stay held for the pile.
// The guides around Trouble Brewing are display copies, 8990, in all 17 recordings of them and never with the real guide
// 8989 beside it (rsprox 242/930052). Taking one gives the real guide (Stations.TroubleBrewing.js).
// The four kegs on Harmony Island's crashed ship are the display keg 10885 alone, with no 10898 beside it, on every
// pass of the deck in rsprox 231/03032: the Wiki calls 10885 the source that hands out 10898 (GreatBrainRobbery.Quest.js
// gives it). The werewolf course's stick lies only as the one thrown for a player, seen by that player alone (rsprox 227/01849,
// 227/01858, 243/930054; WerewolfAgility.plugin.js), never as a shared pile.
const CAPTURE_REFUTED = new Set(["11045:2710:10157:0",
  ...[[3801,2870],[3801,2876],[3803,2870],[3803,2876]].map(([x,y]) => "10898:"+x+":"+y+":1"), "4179:3542:9911:0", "11045:2711:10157:0",
  "954:2700:10163:0", "954:2703:10155:0", "954:2718:10163:0",
  ...[[3804,3010],[3812,3017],[3818,3010],[3813,3014],[3823,3001],[3818,2998]].map(([x,y]) => "8989:"+x+":"+y+":0")]);
// Rows inside instanced areas whose plugins build the floor per player or party.
const OWNED_LOCATIONS = [
  ["[[Hallowed Sepulchre]]", "HallowedSepulchre per-player floor template integration required"],
  ["[[Chambers of Xeric]]", "Chambers of Xeric raid instance"],
];
for (const [id, points] of [[5559, [[2969,4999],[2970,5000],[3009,5063],[3009,5070]]], [5568, [[3018,5080],[3018,5086],[3011,5082],[3013,5090]]]]) {
  for (const [x,y] of points) for (const plane of [0,1]) {
    OWNED_EXACT.set([id,x,y,plane].join(":"), "Lobby.RoguesDen.js owns plane1; legacy plane0 must not be duplicated");
  }
}
const keyOf = (id, x, y, z) => [id, x, y, z].join(":");
const rowKey = (r) => keyOf(r.id, r.x, r.y, r.plane);
const definitionKey = (r) => keyOf(r.id, r.location?.x, r.location?.y, r.location?.z);
const ownerOf = (r) => OWNED_EXACT.get(rowKey(r))
  ?? OWNED_LOCATIONS.find(([link]) => r.location?.includes(link))?.[1] ?? null;

function reconcilePickupReplacements(rows, existing) {
  const statuses = new Map();
  const replacements = new Map();
  const projections = new Set();
  for (const row of rows) {
    const pickup = row.pickup_replacement;
    if (!pickup || row.unresolved_reasons.length) continue;
    const key = rowKey(row);
    const display = existing.filter(d => definitionKey(d) === key);
    if (display.length !== 1 || (display[0].amt ?? 1) !== row.quantity
      || display[0].respawn !== row.infobox_respawn_ticks || (display[0].members === true) !== row.members) continue;

    const rewardKey = keyOf(pickup.id, row.x, row.y, row.plane);
    const projectionsAtTile = rows.filter(other => rowKey(other) === rewardKey && other.name === row.name
      && other.location === row.location && other.members === row.members && other.quantity === row.quantity
      && !other.unresolved_reasons.length && !other.pickup_replacement);
    if (projectionsAtTile.length !== 1) continue;
    const [projection] = projectionsAtTile;

    replacements.set(key, {
      id: pickup.id,
      ...(pickup.telegrab_denial ? { telegrabDenial: pickup.telegrab_denial } : {}),
    });
    projections.add(rewardKey);
    statuses.set(row, "existing-pickup-replacement");
    statuses.set(projection, "pickup-reward-projection");
  }
  const definitions = existing.filter(d => !projections.has(definitionKey(d))).map(d => {
    const replacement = replacements.get(definitionKey(d));
    return replacement ? { ...d, pickupReplacement: replacement } : d;
  });
  return { definitions, statuses };
}

function conflictingCaseAliases(rows) {
  const byTitle = new Map(), conflicts = new Set();
  for (const row of rows) {
    // An empty coordinate names no tile. Compared as "any tile", it held every other row of the item.
    if (row.coordinate_raw === "") continue;
    const title = row.page.toLowerCase();
    byTitle.set(title, [...(byTitle.get(title) ?? []), row]);
  }
  const couldShareIdentity = (a,b) => ["id","x","y","plane"].every(key => {
    if (Number.isInteger(a[key]) && Number.isInteger(b[key]) && a[key] !== b[key]) return false;
    if (key === "id") for (const [known, uncertain] of [[a,b],[b,a]]) {
      if (Number.isInteger(known.id) && uncertain.candidate_ids?.length
        && !uncertain.candidate_ids.includes(known.id)) return false;
    }
    return true;
  });
  const state = row => JSON.stringify([row.quantity,row.infobox_respawn_ticks,row.members,
    row.location,row.tile_respawn_raw,row.pickup_replacement ?? null]);
  for (const aliases of byTitle.values()) for (let i=0;i<aliases.length;i++) {
    for (let k=i+1;k<aliases.length;k++) {
      const a=aliases[i], b=aliases[k];
      if (!couldShareIdentity(a,b)) continue;
      // Already-unresolved pairs stay held under their original source diagnostics.
      if (a.unresolved_reasons.length && b.unresolved_reasons.length) continue;
      if (a.unresolved_reasons.length || b.unresolved_reasons.length || state(a) !== state(b)) {
        conflicts.add(a); conflicts.add(b);
      }
    }
  }
  return conflicts;
}

// Coordinate-system support is audited per map, not per item. The producer preserves
// mapID in row_parameters; its x/y are the Wiki display positions. Map 42's cache
// sections provide the actual Hive planes/tiles.
// Map 26 draws the King Black Dragon's lair beside the Lava Maze's dungeon: 3105,10252 there is 2265,4684 (rsprox 242/900155
// tick 1114 and 243/923999 tick 1441 add all 21 items on the projected tiles).
// Map 14 puts Slayer Tower's basement on plane 3 and the Sisterhood Sanctuary on plane 1 (rsprox 241/900078, 231/00392), and
// map 31 the Myths' Guild basement and Corsair Cove Dungeon on plane 1 (rsprox 230/00350, 233/00778); the Wiki says 0 for all.
// Map 10 stays out: its Laughing Miner pot is upstairs, as the Wiki says, where the map only knows plane 0 (rsprox 241/911598).
// Other maps await their own audit.
const PROJECTED_MAP_IDS = new Set([14, 26, 31, 42]);
// Live recording 224/01511 (world 448) places this cactus 2 tiles north of the cache projection
// (obj_add at 3470,9502). Keyed by the projected tile; applied after the cache projection.
const PROJECTED_TILE_CORRECTIONS = new Map([
  ["3138:3470:9500:0", { x:3470, y:9502, plane:0 }],
]);

export function projectMapSpawns(source, existing, areas) {
  const moves = new Map();
  const rows = source.rows.map(row => {
    const parameters = (row.row_parameters ?? []).filter(p => p.name === "mapID");
    if (row.unresolved_reasons.length || parameters.length !== 1 || !PROJECTED_MAP_IDS.has(Number(parameters[0].value))) return row;
    const area = areas.get(Number(parameters[0].value));
    if (!area) throw new Error("Missing audited map area " + parameters[0].value);
    const tile = area.coord(row.x, row.y);
    if (!tile) throw new Error("Unmapped display coordinate: " + rowKey(row));
    const fix = PROJECTED_TILE_CORRECTIONS.get([row.id,tile.x,tile.y,tile.plane].join(":"));
    const projected = { ...row, x: fix?.x ?? tile.x, y: fix?.y ?? tile.y, plane: fix?.plane ?? tile.plane };
    const key = rowKey(row);
    if (moves.has(key) && rowKey(moves.get(key)) !== rowKey(projected)) throw new Error("Ambiguous map projection: " + key);
    moves.set(key, projected);
    // A definition already sitting on the uncorrected projected tile moves with the correction.
    if (fix) moves.set(keyOf(row.id, tile.x, tile.y, tile.plane), projected);
    return projected;
  });
  // Move only exact rows imported from these source positions. Their unrelated
  // fields and all other definitions survive. Never leave a duplicate on the map.
  const definitions = existing.map(d => {
    const row = moves.get(definitionKey(d));
    return row ? { ...d, location: { x:row.x, y:row.y, z:row.plane } } : d;
  });
  return { source: { ...source, rows }, definitions };
}

export async function loadProjectedMapAreas() {
  const require = createRequire(import.meta.url);
  const ts = require("typescript");
  const previous = require.extensions[".ts"];
  let WorldMapArea;
  try {
    require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 },
    }).outputText, file);
    // Reuse the client's decoder rather than duplicating cache section layouts.
    ({ WorldMapArea } = require("../../client/rs/map/WorldMapArea.ts"));
  } finally {
    if (previous) require.extensions[".ts"] = previous;
    else delete require.extensions[".ts"];
  }
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  const { CacheIndexDat2 } = require("../dist/game/cache/codec/rs/cache/CacheIndex");
  const { IndexType } = require("../dist/game/cache/codec/rs/cache/IndexType");
  await CachePipeline.initialize(path.resolve(here,".."));
  const archive = CacheIndexDat2.fromStore(IndexType.OSRS.worldMap, CachePipeline.getStore()).getArchive(0);
  return new Map([...PROJECTED_MAP_IDS].map(id => {
    const file = archive.getFile(id);
    if (!file) throw new Error("Missing map details: " + id);
    return [id, WorldMapArea.decode(id, new Int8Array(file.data))];
  }));
}

/** A row whose version recordings settle, or whose item is never taken, with that version's id and timer; any other row, or one held for more, as it is. */
function withConfirmedVersion(row) {
  if (NEVER_TAKEN.has(rowKey(row)) && row.unresolved_reasons.join() === "missing-positive-infobox-respawn") {
    return { ...row, infobox_respawn_ticks: 100, unresolved_reasons: [] };
  }
  if (!row.unresolved_reasons.includes("ambiguous-item-id")) return row;
  const key = [row.page,row.x,row.y,row.plane].join(":");
  const unidentified = CAPTURE_CONFIRMED_UNIDENTIFIED.get(key);
  const id = unidentified?.id ?? CAPTURE_CONFIRMED_VERSIONS.get(key);
  if (id === undefined) return row;
  const respawn = unidentified?.respawn ?? Number(row.item_versions?.find(candidate => candidate.id === id)?.respawn_raw);
  if (!Number.isInteger(respawn) || respawn <= 0) return row;
  return { ...row, id, infobox_respawn_ticks: respawn,
    unresolved_reasons: row.unresolved_reasons.filter(reason => !VERSION_REASONS.has(reason)) };
}

export function importSpawns(source, existing) {
  if (source.schema !== 1 || !Array.isArray(source.rows) || !Array.isArray(existing)) {
    throw new Error("Expected source schema1 and an array of existing definitions");
  }
  source = { ...source, rows: source.rows.map(withConfirmedVersion).map(row => {
    const id = CAPTURE_CONFIRMED_IDS.get(rowKey(row));
    return id === undefined ? row : { ...row, id, wikiId: row.id };
  }).map(row => {
    const tile = CAPTURE_CONFIRMED_TILES.get(rowKey(row));
    const moved = tile ? { ...row, ...tile, wikiTile:{ x:row.x, y:row.y, ...(tile.plane === undefined ? {} : { plane:row.plane }) } } : row;
    const respawn = CAPTURE_CONFIRMED_RESPAWNS.get(rowKey(row));
    return respawn ? { ...moved, infobox_respawn_ticks: respawn, wikiRespawnTicks: row.infobox_respawn_ticks } : moved;
  }) };
  existing = existing.filter(d => !CAPTURE_REFUTED.has(definitionKey(d))).map(d => {
    const id = CAPTURE_CONFIRMED_IDS.get(definitionKey(d));
    return id === undefined ? d : { ...d, id };
  }).map(d => {
    const tile = CAPTURE_CONFIRMED_TILES.get(definitionKey(d));
    if (!tile) return d;
    // A source row calls the floor "plane"; a definition's location calls it "z".
    const { plane = d.location.z, ...at } = tile;
    return { ...d, location:{ ...d.location, ...at, z:plane } };
  });
  existing = existing.map(d => {
    const respawn = UNTIMED_SPAWN_RESPAWNS.get(definitionKey(d));
    return respawn !== undefined && !(d.respawn > 0) ? { ...d, respawn } : d;
  });
  const aliasConflicts = conflictingCaseAliases(source.rows);
  const reconciled = reconcilePickupReplacements(source.rows.filter(row => !aliasConflicts.has(row)), existing);
  existing = reconciled.definitions;
  const definitions = structuredClone(existing);
  const exact = new Map();
  for (const d of existing) {
    const key = definitionKey(d);
    exact.set(key, [...(exact.get(key) ?? []), d]);
  }
  const eligible = new Map();
  const report = [];
  for (const row of source.rows) {
    const entry = { source: row, status: null, reasons: [...row.unresolved_reasons] };
    const owner = ownerOf(row);
    const confirmedUntyped = CAPTURE_CONFIRMED_UNTYPED.has(rowKey(row))
      && row.unresolved_reasons.length === 1 && row.unresolved_reasons[0] === "untyped-tile-respawn";
    if (aliasConflicts.has(row)) {
      entry.status = "conflicting-source-alias-state";
      entry.reasons = [...new Set([...entry.reasons, "conflicting-source-alias-state"])];
    } else if (reconciled.statuses.has(row)) {
      entry.status = reconciled.statuses.get(row);
    } else if (/scenery/i.test(row.section ?? "")) {
      // Listed under "Scenery object spawns": the item is taken from a loc, not lying on the ground.
      entry.status = "scenery-object-spawn";
    } else if (owner) {
      entry.status = "area-owned-or-instance-integration";
      entry.owner = owner;
    } else if (entry.reasons.length && !confirmedUntyped) {
      entry.status = "unresolved-source";
    } else if (typeof row.members !== "boolean") {
      entry.status = "unresolved-source";
      entry.reasons.push("unknown-world-membership");
    } else if (![row.id,row.x,row.y,row.plane,row.quantity,row.infobox_respawn_ticks].every(Number.isInteger)
      || row.id < 0 || row.plane < 0 || row.plane > 3 || row.quantity <= 0
      || row.infobox_respawn_ticks <= 0 || (row.tile_respawn_raw != null && !confirmedUntyped)) {
      throw new Error("Invalid source-complete row: "+JSON.stringify(row));
    } else {
      const key = rowKey(row);
      eligible.set(key, [...(eligible.get(key) ?? []), entry]);
    }
    report.push(entry);
  }
  for (const [key, entries] of eligible) {
    const states = new Set(entries.map(({ source:r }) => [r.quantity,r.infobox_respawn_ticks,r.members].join(":")));
    if (states.size !== 1) {
      for (const entry of entries) entry.status = "conflicting-source-quantity-timer-or-membership";
      continue;
    }
    const row = entries[0].source;
    const present = exact.get(key);
    if (present?.length) {
      const prior = AUDITED_LEGACY_STATE.get(key);
      if (prior && present.length === 1 && entries.every(entry => isAuditedMemberQuestRow(entry.source))
        && (!Object.hasOwn(present[0], "amt") || (Number.isInteger(present[0].amt) && present[0].amt === prior.quantity))
        && present[0].respawn === prior.respawn
        && (!Object.hasOwn(present[0], "members") || (typeof present[0].members === "boolean" && present[0].members === prior.members))) {
        const index = existing.indexOf(present[0]);
        definitions[index] = { ...definitions[index], amt:row.quantity,
          respawn:row.infobox_respawn_ticks, members:row.members };
        for (const entry of entries) {
          entry.status = "existing-audited-source-state-reconciled";
          entry.existingCount = 1;
        }
        continue;
      }
      const matches = present.every(d => (d.amt ?? 1) === row.quantity && d.respawn === row.infobox_respawn_ticks
        && (d.members === true) === row.members);
      // A single legacy entry on the row's exact tile is that spawn: take its amount, timer and
      // world membership from the source. Several entries on one tile, or fields of an unexpected
      // type, stay reported for review rather than guessed.
      const [legacy] = present;
      const wellTyped = present.length === 1
        && (!Object.hasOwn(legacy, "amt") || (Number.isInteger(legacy.amt) && legacy.amt > 0))
        && Number.isInteger(legacy.respawn) && legacy.respawn >= 0
        && (!Object.hasOwn(legacy, "members") || typeof legacy.members === "boolean");
      if (!matches && wellTyped) {
        const index = existing.indexOf(legacy);
        const { id, location, amt: _amt, respawn: _respawn, members: _members, ...rest } = definitions[index];
        definitions[index] = { id, location, amt:row.quantity, respawn:row.infobox_respawn_ticks,
          ...(row.members ? { members:true } : {}), ...rest };
      }
      for (const entry of entries) {
        entry.status = matches ? "existing-exact"
          : wellTyped ? "existing-source-state-reconciled" : "existing-exact-state-discrepancy";
        entry.existingCount = present.length;
        if (!matches && wellTyped) entry.previousState = { amt:legacy.amt, respawn:legacy.respawn, members:legacy.members };
      }
      continue;
    }
    const occupants = existing.filter(d => d.location?.x === row.x && d.location?.y === row.y
      && d.location?.z === row.plane && d.id !== row.id);
    if (occupants.length) {
      if (occupants.length === 1 && occupants[0].id === CAPTURE_CONFIRMED_REPLACEMENTS.get(key)) {
        const index = existing.indexOf(occupants[0]);
        const { id, location, amt: _amt, respawn: _respawn, members: _members, ...rest } = definitions[index];
        definitions[index] = { id:row.id, location, amt:row.quantity, respawn:row.infobox_respawn_ticks,
          ...(row.members ? { members:true } : {}), ...rest };
        exact.set(key, [definitions[index]]);
        for (const entry of entries) {
          entry.status = "replaced-capture-confirmed-id";
          entry.previousId = id;
        }
        continue;
      }
      for (const entry of entries) {
        entry.status = "possible-replaced-id-review";
        entry.existingOccupants = occupants;
      }
      continue;
    }
    const nearby = existing.filter(d => d.location?.z === row.plane
      && Math.abs(d.location.x-row.x) <= 2 && Math.abs(d.location.y-row.y) <= 2);
    // A legacy spawn of the same item within two tiles is most likely this row placed slightly off.
    // Adding the row would double the spawn, so it is held for placement review instead.
    const sameItemNearby = nearby.filter(d => d.id === row.id);
    if (sameItemNearby.length && !SEPARATE_FROM_NEARBY_LEGACY.has(key)) {
      for (const entry of entries) {
        entry.status = "near-legacy-placement-review";
        entry.nearbyLegacy = sameItemNearby;
      }
      continue;
    }
    const definition = { id:row.id, location:{x:row.x,y:row.y,z:row.plane},
      amt:row.quantity, respawn:row.infobox_respawn_ticks, ...(row.members === true ? {members:true} : {}), description:"OSRS Wiki: "+row.page+" — "+row.location };
    definitions.push(definition);
    exact.set(key, [definition]);
    entries.forEach((entry,index) => {
      entry.status = index === 0 ? "added" : "duplicate-source-exact";
      if (nearby.length) entry.nearbyPlacementWarnings = nearby;
    });
  }
  const counts = {};
  for (const entry of report) counts[entry.status] = (counts[entry.status] ?? 0) + 1;
  return { definitions, report: { schema:1, sourceInputSha256:source.input_sha256,
    policy:"Every source-clean ground row (not under a Scenery object spawns heading, no unresolved reason, no alias conflict, not owned by a quest or instance) with explicit infobox ticks and no tile override (capture-confirmed tiles with an untyped override take the infobox ticks); a different legacy item on a capture-confirmed tile is replaced; a row the Wiki leaves open between versions of one item takes the version recordings show; a recorded item the source gives no id takes the recorded one; a row listed as the ordinary item where recordings show its look-alike takes the look-alike's id; members rows carry the loader membership gate; rows with a same-item legacy spawn within two tiles are held for placement review; a single legacy entry on a row's exact tile takes the row's amount, timer and membership; legacy entries otherwise preserved except exact source-proven pickup reward projections and audited Temple of Ikov staff state reconciliation from pinned source (alias provenance retained).",
    counts, rows:report } };
}

async function main() {
  const args = process.argv.slice(2);
  const options = {};
  for (let i=0;i<args.length;i++) {
    if (args[i]==="--check") options.check=true;
    else if (["--source","--existing","--output","--report"].includes(args[i])) options[args[i].slice(2)]=args[++i];
    else throw new Error("Unknown option "+args[i]);
  }
  const sourceFile = options.source ?? path.resolve(repoRoot,"../osrsreboxed-db/docs/ground-item-spawns.json");
  const existingFile = options.existing ?? path.join(repoRoot,"server/data/definitions/ground-items.json");
  const output = options.output ?? existingFile;
  const raw = fs.readFileSync(sourceFile);
  const sourceHash = crypto.createHash("sha256").update(raw).digest("hex");
  const source = JSON.parse(raw);
  if (sourceHash !== SOURCE_PIN.exportSha256 || source.input_sha256 !== SOURCE_PIN.inputSha256) {
    throw new Error("Pinned source export changed; re-audit source conditions and update the explicit pin before importing");
  }
  const projected = projectMapSpawns(source, JSON.parse(fs.readFileSync(existingFile,"utf8")), await loadProjectedMapAreas());
  const result = importSpawns(projected.source, projected.definitions);
  result.report.sourceRepository = SOURCE_PIN.repository;
  result.report.sourceRevision = SOURCE_PIN.revision;
  result.report.sourceExportSha256 = crypto.createHash("sha256").update(raw).digest("hex");
  const untimed = untimedSpawns(result.definitions), stale = staleSpawnCorrections(result.definitions);
  if (untimed.length || stale.length) {
    throw new Error("Ground spawns with no respawn timer (add one to UNTIMED_SPAWN_RESPAWNS, or to PERMANENT_SPAWNS if a plugin keeps the item in place): "
      + JSON.stringify(untimed.map(definitionKey)) + "; corrections that match no definition: " + JSON.stringify(stale));
  }
  const rendered = "[\n"+result.definitions.map(row => "  "+JSON.stringify(row)).join(",\n")+"\n]\n";
  if (options.check) {
    if (JSON.stringify(JSON.parse(fs.readFileSync(output,"utf8"))) !== JSON.stringify(result.definitions)) {
      throw new Error("Ground definitions need regeneration");
    }
  } else {
    fs.writeFileSync(output, rendered);
  }
  if (options.report) fs.writeFileSync(options.report,JSON.stringify(result.report,null,2)+"\n");
  console.log(JSON.stringify({ definitions:result.definitions.length, counts:result.report.counts }));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error); process.exitCode = 1; });
