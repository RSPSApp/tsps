"use strict";

/**
 * Path of Het, Akkha (Sands of Time). Wiki: https://oldschool.runescape.wiki/w/Akkha
 *
 * Akkha cycles melee, ranged and magic, praying against the style he attacks with, and runs a
 * special every few attacks: the memory of glowing quadrants, a trail of orbs behind every
 * player, or (with company) detonations. At 80/60/40/20% his shadows appear and fill an
 * hourglass; while he stands on a quadrant whose shadow lives he is immune. Out of health he
 * makes a final stand from one of four shadow tiles, only hurt in melee, among unstable orbs.
 *
 * Where the numbers come from. Captures are rev/rec/tick; 234-235 (3280, 844, 3429, 3431) are
 * after the 25 June 2025 rework, 223/227 (14, 553, 554, 1757...) before it.
 *
 * Wiki:
 * - Melee max 22: the infobox's 55 is that at the +150% damage cap (22 x 2.5). The Shadow's
 *   infobox and his stats (strength 140, +30) give 22; no captured hit is above 22 x its factor.
 * - Protection lets through about a quarter of melee and 10-20% of ranged and magic.
 * - Only prays against the style he attacks with (June 2025). The style changes at a special,
 *   and after 60 seconds without one; players stop attacking when it does.
 * - Specials every 7 attacks, every 6 with Stay Vigilant (June 2025).
 * - Unstable orbs cap at 25; Protect from Magic takes 25% off before the cap; shared on a tile.
 * - Three successful hits (one more per extra player) move him in the final stand; thralls
 *   don't count. He heals to 20%. Fire burns for 5; darkness drains combat stats by 3.
 * - Memory iterations: one more every two path levels. Detonate: group only; 3 tiles in a plus
 *   (Feeling Special: maybe a cross). Feeling Special: 2 ticks between blasts, an orb in front.
 *
 * Captures:
 * - Autos before a special: 7 (234/03280 ticks 5778-5818, 5856-5892), 5 with Stay Vigilant
 *   (235/00844 943-967, 03429 824-852, 03431 636-661). Rev 223 shows the old 6 (00014 2058-2088).
 *   The style swap lands on the special's first tick (03280 5824, 5898).
 * - Melee lands 1 tick after 9770; ranged and magic send their projectile 2 ticks after the
 *   animation, 30 cycles flat at any distance, landing a tick later (03280 5856-5859).
 * - He decides before he moves: 0 of 1,399 auto-attacks in 20 recordings are on a tick he stepped,
 *   and a tick he swings he does not move, so a player who leaves his old tile is not hit (a live
 *   kill: 42 ticks of kiting in 1842-1926, none hit). His reach is one tile of his footprint by
 *   Chebyshev distance, the corner tiles and the tiles under him included: 19 of 20 diagonal ticks
 *   and 9 of 10 inside-footprint ticks across those recordings (1977 and 2031 in the kill).
 * - The living shadows do not stop him: his footprint enters one 9 times in a live kill and he
 *   stands on a shadow's own tile on 5 ticks (1875, 1890, 2166, 2179, 2194).
 * - Thresholds: the "immune" line and the shadows arrive together, one tick after the crossing hit
 *   (live 1867 hit -> 1868 messages, 1924 -> 1925, 2016 -> 2017, 2154 -> 2155). The crossing hit
 *   stops exactly on the floor and the splat shows the applied amount: 218, 436, 654 and 872 of
 *   1090 at 1867, 1924, 2016, 2154, the cumulative damage matching each floor.
 *   Every threshold makes four new shadows; those dispelled before come back immune, and only
 *   the last dispelled plays its spawn (03280 5805, 5824, 5874). A kill makes the rest immune.
 * - His hit reaction is toa_akkha_defend_01 (5688) as an area sound of range 10 at his feet, once
 *   per hit on him or on a shadow - a two-part hit is still one - (117 in one rev 243 room; 171 of
 *   them in 227/00553 at range 9). Live carries it as a sound_area_v2 on the hit tick, never as a
 *   synth on the attacker; the synth ids the report read there are the recorded player's own
 *   weapon (3533, the Eye of Ayak's landing) and block (511) sounds.
 * - After the memory he attacks a full cycle after reappearing (2102 -> 2108), not the 1-2 ticks
 *   tsps took; the style switch follows the same cycle.
 * - Stay Vigilant: he keeps his style when he has not attacked since the last special (his first
 *   memory at 1930 left him in melee; the next special at 2044 switched him).
 * - The style switch's bcs_akh_spawn_02 (5585) is an area sound of range 14 at him (2044, 2080,
 *   2138), not a synth on the player, and the blast's 5727 goes out once a tick however many
 *   shadows slam together (13 blasts, one sound each, including the three- and four-shadow ticks).
 * - An unstable orb that hits a player leaves akkha_enrage_orb_impact (2260, delay 10, height 158)
 *   and toa_akkha_unstable_orb_impact_01 (5735, range 4, delay 10) where it hit (2272).
 * - Hourglass: helper NPC 11805 in each corner shows bar 36, 2 per tick to 100 (00014 2193),
 *   the corner loc is _empty02, then the base loc at 50, _full01 at 100, _empty01 when
 *   dispelled. At 100 the shadow plays 9777, blasts next tick, refills 4 ticks later. Paused
 *   during the memory (03280 5827-5850).
 * - Memory: 9777, message +2, vanish +3, glows from +4 two ticks apart, each lit till the next;
 *   blasts from the last glow +2, 4 ticks apart, back 2 after the last on one of the four middle
 *   tiles (03280 5824-5850; 24+18+16+15 samples). Feeling Special has the first blast on the
 *   last glow, then every 2 (227/00553 10256-10271).
 * - Blasts: quadrant in 75 tiles; delay 30 + 3 per tile by Manhattan distance, from the middle
 *   out for the memory and from the outer edge in for a shadow (03280 5836, 00014 2194). The
 *   damage is taken a tick after the send, from the tile the player stands on then: 6 of 6 steps
 *   out of a blasted quadrant were not hit, and the one hit (a shadow's slam, 2069) landed at +1.
 * - Trail: 9778, message +2, ends 20 later (00844 973-995). An orb appears a tick after each move
 *   on the tile left, one a tick however far the run went (00553 8196-8197), and with Feeling
 *   Special another one tile ahead (00553 10320). Lives 7 ticks (every orb in 553/554).
 * - Detonate: message +2, tiles 8 after that at path levels 0 and 1 (227/01753 1066-1074), 6 at level 3 (227/00581
 *   7538-7544) and 4 at levels 4 and 5 (227/01759 1500-1504, 3972-3976): 40 of 40, all Leagues V, with a white tint of
 *   245, 185 and 125 cycles in the 38 without Double Trouble. Level 2 has no capture: 6 there is ours, from the Wiki's
 *   "every two path levels". His next attack comes 6 ticks after the animation at every level (15 of 15).
 * - The trail's orbs are "behind you" (00014, main game), and "around you" with Feeling Special: in every fight that says
 *   so the memory's blasts are 2 ticks apart (nine in rev 227; 243/930108 says it at 2046 and 2140, and its memory from
 *   2080 to 2102 fits no other spacing).
 * - Facing: a living shadow faces out from its corner and, in the final stand, Akkha and the fakes face in, never a
 *   player; a swap moves both, and both vanish first (three runs at raid level 290).
 * - Final stand: his bar reads 0 on the killing hit (2231), then 9779, 11793 and the line a tick on (2232),
 *   11794 and the heal at +2, vanish +4, 11795 and 11798s appear +5 (2234, 2236, 2237), orbs from +7 every 3
 *   (03280 5908-5924). Each of his
 *   hops is a telejump (2237, 2253, 2269): the model stays in view, and the shadow swapped with telejumps too.
 * - The killing blow leaves the bar at 0, the death animation 9792 a tick later (him and all three
 *   shadows, their options and graphics cleared, the orbs gone), and the room over at +3 (2275-2278).
 * - Unstable orb starts and directions: 160, all seen 11-56 times in 3,500 orbs across 41 fights.
 *   Each orb slides by an in-view teleport, spawns facing the direction it travels (spawnangle, 8
 *   values) and ends silently 1-2 ticks after its last move (57 of 58 in a live kill): the impact
 *   graphic 2260 plays only where an orb hits a player (1 of 58).
 * - Fire (rev 227, all Leagues V): "Argh! It burns!" on the hit, flames 1, 4, 7, 10 and 13 ticks later, each burn a tick
 *   after its flame, "goes out" at 15 (01757 30277-30292). Whoever stands beside somebody's flame n and doesn't burn yet
 *   catches it on that tick and has 6 - n flames: from the next tick on after a first flame, from the second after a later
 *   one (01845 1793, 01838 1060, 00581 5142 and 5147, 01852 31318 and 31324: 17 of 18; the eighteenth raider died on that
 *   tick, 01753 5014). Beside is where the two stood before that tick's steps (00581 7707). Another direct hit starts it
 *   over, line and all (01753 4953, 01762 19877 and 19878). Catching the same fire once each is ours: no capture shows a
 *   second.
 * - A burn is 2 or 3 x the raid's factor, whose cap of 2.5 is on the raid level alone: 4 or 6 at raid level 310, 4 or 7 at
 *   300 with path level 3, 5 or 7 at 500 with 1, 5 or 8 at 500 to 555 with 3 to 5 (121 burns).
 * - The killing blow is not one of the hits that move him in the final stand: live's kill (2275)
 *   plays no vanish and makes no hop.
 *
 * Estimates (fits, from captures only):
 * - Element hits (memory, shadow, trail, detonate) roll 12-16 x the damage factor: 35 hits with an
 *   element message at raid level 0-555, all 12-16 once divided. Orbs and detonate have few.
 * - Ranged and magic max 18: his stats (ranged 100, +40) by the standard formula; the Wiki says
 *   only that melee hits hardest. No hit in ~15 unprotected samples is above 14 x factor.
 * - Darkness 2 x factor a tick for 5 ticks: 00101 12353-5 (rl 0), 01757 30047-9 (cap), 00553 (rl 310).
 * - Unstable orb base 13: 25 at raid level 300+ (15 hits), and 9 at raid level 0 with Protect
 *   from Magic (00014, one sample: 13 x 0.75).
 * - Post-rework batches of 3-6 unstable orbs: 20 batches in 03280, 03429, 03431, 00844 (old 5-8).
 *
 * Still only from Near-Reality: the cooldowns of darkness, lightning and ice in applyEffect, and how
 * long lightning blocks prayer.
 */

const Shared = require("./Shared.TombsOfAmascut");
const PrayerPenetration = require("../../combat/PrayerPenetration");
const Raid = require("./RaidState.TombsOfAmascut");
const DinhsBulwark = require("../../combat/effects/DinhsBulwark.EquipmentEffects");

/** Every start tile and direction an unstable orb was captured with. */
const UNSTABLE_ORB_PATHS = [
  [3670, 5404, "EAST"], [3670, 5404, "NORTH_EAST"], [3670, 5405, "EAST"], [3670, 5405, "NORTH_EAST"],
  [3670, 5405, "SOUTH_EAST"], [3670, 5406, "EAST"], [3670, 5406, "NORTH_EAST"],
  [3670, 5406, "SOUTH_EAST"], [3670, 5407, "EAST"], [3670, 5407, "NORTH_EAST"],
  [3670, 5407, "SOUTH_EAST"], [3670, 5408, "EAST"], [3670, 5408, "NORTH_EAST"],
  [3670, 5408, "SOUTH_EAST"], [3670, 5409, "EAST"], [3670, 5409, "NORTH_EAST"],
  [3670, 5409, "SOUTH_EAST"], [3670, 5410, "EAST"], [3670, 5410, "NORTH_EAST"],
  [3670, 5410, "SOUTH_EAST"], [3670, 5411, "EAST"], [3670, 5411, "SOUTH_EAST"], [3671, 5403, "EAST"],
  [3671, 5403, "NORTH"], [3671, 5403, "NORTH_EAST"], [3671, 5412, "EAST"], [3671, 5412, "SOUTH"],
  [3671, 5412, "SOUTH_EAST"], [3672, 5402, "EAST"], [3672, 5402, "NORTH"], [3672, 5402, "NORTH_EAST"],
  [3672, 5413, "EAST"], [3672, 5413, "SOUTH"], [3672, 5413, "SOUTH_EAST"], [3673, 5401, "EAST"],
  [3673, 5401, "NORTH"], [3673, 5401, "NORTH_EAST"], [3673, 5414, "EAST"], [3673, 5414, "SOUTH"],
  [3673, 5414, "SOUTH_EAST"], [3674, 5400, "EAST"], [3674, 5400, "NORTH"], [3674, 5400, "NORTH_EAST"],
  [3674, 5415, "EAST"], [3674, 5415, "SOUTH"], [3674, 5415, "SOUTH_EAST"], [3675, 5399, "EAST"],
  [3675, 5399, "NORTH"], [3675, 5399, "NORTH_EAST"], [3675, 5416, "EAST"], [3675, 5416, "SOUTH"],
  [3675, 5416, "SOUTH_EAST"], [3676, 5398, "EAST"], [3676, 5398, "NORTH"], [3676, 5398, "NORTH_EAST"],
  [3676, 5417, "EAST"], [3676, 5417, "SOUTH"], [3676, 5417, "SOUTH_EAST"], [3677, 5397, "NORTH"],
  [3677, 5397, "NORTH_EAST"], [3677, 5418, "SOUTH"], [3677, 5418, "SOUTH_EAST"], [3678, 5397, "NORTH"],
  [3678, 5397, "NORTH_EAST"], [3678, 5397, "NORTH_WEST"], [3678, 5418, "SOUTH"],
  [3678, 5418, "SOUTH_EAST"], [3678, 5418, "SOUTH_WEST"], [3679, 5397, "NORTH"],
  [3679, 5397, "NORTH_EAST"], [3679, 5397, "NORTH_WEST"], [3679, 5418, "SOUTH"],
  [3679, 5418, "SOUTH_EAST"], [3679, 5418, "SOUTH_WEST"], [3680, 5397, "NORTH"],
  [3680, 5397, "NORTH_EAST"], [3680, 5397, "NORTH_WEST"], [3680, 5418, "SOUTH"],
  [3680, 5418, "SOUTH_EAST"], [3680, 5418, "SOUTH_WEST"], [3681, 5397, "NORTH"],
  [3681, 5397, "NORTH_EAST"], [3681, 5397, "NORTH_WEST"], [3681, 5418, "SOUTH"],
  [3681, 5418, "SOUTH_EAST"], [3681, 5418, "SOUTH_WEST"], [3682, 5397, "NORTH"],
  [3682, 5397, "NORTH_EAST"], [3682, 5397, "NORTH_WEST"], [3682, 5418, "SOUTH"],
  [3682, 5418, "SOUTH_EAST"], [3682, 5418, "SOUTH_WEST"], [3683, 5397, "NORTH"],
  [3683, 5397, "NORTH_EAST"], [3683, 5397, "NORTH_WEST"], [3683, 5418, "SOUTH"],
  [3683, 5418, "SOUTH_EAST"], [3683, 5418, "SOUTH_WEST"], [3684, 5397, "NORTH"],
  [3684, 5397, "NORTH_WEST"], [3684, 5418, "SOUTH"], [3684, 5418, "SOUTH_WEST"], [3685, 5398, "NORTH"],
  [3685, 5398, "NORTH_WEST"], [3685, 5398, "WEST"], [3685, 5417, "SOUTH"], [3685, 5417, "SOUTH_WEST"],
  [3685, 5417, "WEST"], [3686, 5399, "NORTH"], [3686, 5399, "NORTH_WEST"], [3686, 5399, "WEST"],
  [3686, 5416, "SOUTH"], [3686, 5416, "SOUTH_WEST"], [3686, 5416, "WEST"], [3687, 5400, "NORTH"],
  [3687, 5400, "NORTH_WEST"], [3687, 5400, "WEST"], [3687, 5415, "SOUTH"], [3687, 5415, "SOUTH_WEST"],
  [3687, 5415, "WEST"], [3688, 5401, "NORTH"], [3688, 5401, "NORTH_WEST"], [3688, 5401, "WEST"],
  [3688, 5414, "SOUTH"], [3688, 5414, "SOUTH_WEST"], [3688, 5414, "WEST"], [3689, 5402, "NORTH"],
  [3689, 5402, "NORTH_WEST"], [3689, 5402, "WEST"], [3689, 5413, "SOUTH"], [3689, 5413, "SOUTH_WEST"],
  [3689, 5413, "WEST"], [3690, 5403, "NORTH"], [3690, 5403, "NORTH_WEST"], [3690, 5403, "WEST"],
  [3690, 5412, "SOUTH"], [3690, 5412, "SOUTH_WEST"], [3690, 5412, "WEST"], [3691, 5404, "NORTH_WEST"],
  [3691, 5404, "WEST"], [3691, 5405, "NORTH_WEST"], [3691, 5405, "SOUTH_WEST"], [3691, 5405, "WEST"],
  [3691, 5406, "NORTH_WEST"], [3691, 5406, "SOUTH_WEST"], [3691, 5406, "WEST"],
  [3691, 5407, "NORTH_WEST"], [3691, 5407, "SOUTH_WEST"], [3691, 5407, "WEST"],
  [3691, 5408, "NORTH_WEST"], [3691, 5408, "SOUTH_WEST"], [3691, 5408, "WEST"],
  [3691, 5409, "NORTH_WEST"], [3691, 5409, "SOUTH_WEST"], [3691, 5409, "WEST"],
  [3691, 5410, "NORTH_WEST"], [3691, 5410, "SOUTH_WEST"], [3691, 5410, "WEST"],
  [3691, 5411, "SOUTH_WEST"], [3691, 5411, "WEST"],
];
// Per quadrant (NE, SE, SW, NW): [x, firstY, lastY] column runs.
const QUADRANT_COLUMNS = [
  [[3681, 5408, 5417], [3682, 5408, 5417], [3683, 5408, 5416], [3684, 5408, 5416], [3685, 5408, 5416], [3686, 5408, 5415], [3687, 5408, 5414], [3688, 5408, 5413], [3689, 5408, 5412], [3690, 5408, 5409]],
  [[3681, 5398, 5407], [3682, 5398, 5407], [3683, 5399, 5407], [3684, 5399, 5407], [3685, 5399, 5407], [3686, 5400, 5407], [3687, 5401, 5407], [3688, 5402, 5407], [3689, 5403, 5407], [3690, 5406, 5407]],
  [[3671, 5406, 5407], [3672, 5403, 5407], [3673, 5402, 5407], [3674, 5401, 5407], [3675, 5400, 5407], [3676, 5399, 5407], [3677, 5399, 5407], [3678, 5399, 5407], [3679, 5398, 5407], [3680, 5398, 5407]],
  [[3671, 5408, 5409], [3672, 5408, 5412], [3673, 5408, 5413], [3674, 5408, 5414], [3675, 5408, 5415], [3676, 5408, 5416], [3677, 5408, 5416], [3678, 5408, 5416], [3679, 5408, 5417], [3680, 5408, 5417]],
];

const Z = 1;
const SPAWN = { x: 3673, y: 5407, z: Z };
const MEMORY_TILES = [{ x: 3679, y: 5406 }, { x: 3680, y: 5406 }, { x: 3679, y: 5407 }, { x: 3680, y: 5407 }];
const QUADRANT_BASE = { x: 3681, y: 5408 };
const QUADRANT_ORIGINS = [{ x: 3681, y: 5408 }, { x: 3681, y: 5407 }, { x: 3680, y: 5407 }, { x: 3680, y: 5408 }];
const SHADOW_TILES = [{ x: 3685, y: 5412 }, { x: 3685, y: 5401 }, { x: 3674, y: 5401 }, { x: 3674, y: 5412 }];
/**
 * The tile each of those corners is held facing, live's face coordinate: the living shadows out, eight tiles
 * diagonally from their centre, and in the final stand Akkha and the fakes in, seven tiles (three runs, no exception).
 */
const SHADOW_FACE_OUT = [{ x: 3694, y: 5421 }, { x: 3694, y: 5394 }, { x: 3667, y: 5394 }, { x: 3667, y: 5421 }];
const STAND_FACE_IN = [{ x: 3679, y: 5406 }, { x: 3679, y: 5409 }, { x: 3682, y: 5409 }, { x: 3682, y: 5406 }];
/** He wanders the arena until the challenge starts: the farthest live walked from where he stands (+14). */
const WANDER_RADIUS = 14;
const QUADRANT_LIGHTS = [
  [45871, 3682, 5409], [45869, 3682, 5406], [45870, 3679, 5406], [45868, 3679, 5409],
];
const QUADRANT_GRAPHICS = [2257, 2256, 2259, 2258];
const QUADRANT_SOUNDS = [5591, 3887, 173, 156];
const QUADRANT_NAMES = ["shadow", "lightning", "ice", "fire"];
const BLAST_REACH = 12;
const BLAST_DELAY = 30;
const BLAST_STEP = 3;

/** Per quadrant: the corner the hourglass stands on (and the helper NPC showing its bar) and its stages. */
const HOURGLASSES = [
  { x: 3689, y: 5416, half: 45982, gone: 46057, empty: 46061, full: 46065 },
  { x: 3689, y: 5398, half: 46017, gone: 46059, empty: 46063, full: 46067 },
  { x: 3671, y: 5398, half: 46016, gone: 46058, empty: 46062, full: 46066 },
  { x: 3671, y: 5416, half: 45981, gone: 46056, empty: 46060, full: 46064 },
];
const AKKHA_HEADBAR_NPC = 11805; // akkha_headbar_npc
const HOURGLASS_BAR = 36;
const HOURGLASS_BAR_PER_TICK = 2;

/**
 * The facing an unstable orb spawns with: live's spawnangle, one of eight, the direction it then
 * rolls in (the ids are Direction's: 0 north-west, 1 north, 4 east, 6 south).
 */
const ORB_FACING = {
  NORTH: 1, NORTH_EAST: 2, EAST: 4, SOUTH_EAST: 7, SOUTH: 6, SOUTH_WEST: 5, WEST: 3, NORTH_WEST: 0,
};

const ANIMATION = {
  MELEE: 9770, RANGED: 9772, MAGIC: 9774, VANISH: 9784, APPEAR: 9785, DETONATION: 9776, MEMORY: 9777,
  TRAIL: 9778, FINAL_STAND: 9779, SHADOW_SPAWN: 9790, SHADOW_BLAST: 9777, SHADOW_DEATH: 9792,
};
const HEAL_SPLAT = 6;
const PROJECTILE = { RANGED: 2255, MAGIC: 2253 };
const SOUND = { STYLE: 5585, HIT: 5688, SYMBOL: 5667, QUADRANT: 5727, TRAIL: 5722, FIRE: 4827, DARKNESS: 5675, RANGED_HIT: 5640, MAGIC_HIT: 5774, UNSTABLE_IMPACT: 5735 };
/** How far the room's area sounds carry: the style switch 14, a hit reaction and an orb's end 4. */
const RADIUS = { STYLE: 14, HIT: 10, ORB: 4 };
const GRAPHIC = { FIRE: 128, UNSTABLE_BURST: 2260, MAGIC_IMPACT: 2254 };
/** Ranged and magic are heard, and magic seen, as the projectile lands (live delay 30). */
const PROJECTILE_DELAY = 30;
const TINT = {
  IMMUNE: { startCycle: 0, endCycle: 600, hue: 0, saturation: 0, lightness: 106, weight: 40 },
  NONE: { startCycle: 0, endCycle: 0, hue: -1, saturation: -1, lightness: -1, weight: 0 },
  TRAIL: { startCycle: 0, endCycle: 605, hue: 0, saturation: 0, lightness: 0, weight: 112 },
  DETONATE: { startCycle: 0, hue: 8, saturation: 1, lightness: 100, weight: 112 },
  // With Double Trouble the mark has a colour of its own beside the orbs and beside the memory (rsprox 1753 ticks 4891 and 4998).
  DETONATE_TRAIL: { startCycle: 0, endCycle: 605, hue: 10, saturation: 1, lightness: 60, weight: 112 },
  DETONATE_MEMORY: { startCycle: 0, hue: 6, saturation: 4, lightness: 86, weight: 112 },
};
const IMMUNE_TINT_REFRESH = 15;
/** The fewest ticks between two "currently immune" lines to one player, however fast they attack. */
const IMMUNE_LINE_SPACING = 6;

const MAX_HIT = { melee: 22, ranged: 18, magic: 18, UNSTABLE: 13, UNSTABLE_CAP: 25, DARKNESS: 2 };
const ELEMENT_HIT = { min: 12, max: 16 };
const PRAYER_THROUGH = { melee: 0.25, ranged: 0.15, magic: 0.15 };
const UNSTABLE_PRAYER_THROUGH = 0.75;
const SHADOW_TIMER = 50;
/**
 * His specials, never the same one twice in a row (Wiki) and otherwise at random: of the 88 that followed another in 20 group fights,
 * each of the six changes came 12 to 18 times. rsprox 581, 1753, 1759, 1838, 1844, 1845 and 1852 (revision 227, Leagues V).
 * With Double Trouble two at once, under the animation of the first: 1753 ticks 4936, 4889 and 4996 (one fight).
 */
const SPECIALS = {
  single: [["MEMORY"], ["TRAIL"], ["DETONATION"]],
  pairs: [["MEMORY", "TRAIL"], ["TRAIL", "DETONATION"], ["DETONATION", "MEMORY"]],
};
/** Ticks from the animation that starts a special to its message (16 of 16 in rsprox 1753). */
const SPECIAL_LEAD = 2;
const TRAIL_START = 20;
const TRAIL_TICKS = SPECIAL_LEAD + TRAIL_START;
/** Ticks from the mark to the blast: 2 fewer for every second path level, twice at most. */
const DETONATION_FUSE = 8;
const DETONATION_FASTER = 2;
/** The white tint covers the wait: 30 client cycles a tick, and 5 more. */
const TICK_CYCLES = 30;
const TINT_EXTRA = 5;
const TRAIL_ORB_LIFE = 7;
const UNSTABLE_INTERVAL = 3;
const UNSTABLE_BATCH = { min: 3, max: 6 };
const FINAL_SHARE = 0.2;
/** The four thresholds, high to low: he is immune from the hit that crosses one and stops on it. */
const THRESHOLD_SHARES = [0.8, 0.6, 0.4, 0.2];
const AUTOS = 7;
const AUTOS_VIGILANT = 5;
const ATTACK_SPEED = 6;
const STYLE_TIMEOUT = 100; // Wiki: 60 seconds
const STAT_DRAIN = 3;
/** Fire: what one flame does before the raid's scaling, how many there are and how far apart. */
const BURN_HIT = { min: 2, max: 3 };
const BURNS = 5;
const BURN_INTERVAL = 3;
const DARKNESS_TICKS = 5;
const ICE_TICKS = 25;
const COLLAPSE_TICKS = 2;
/**
 * The killing blow to the death animation is +1 (live 2275 -> 2276, on him and all three enrage
 * shadows, the orbs gone the same tick) and the room closes at +3 (del 2278, "Challenge complete"
 * on that same tick).
 */
const DEATH_TICKS = 3;
const TASK = { PERFECT: "Perfect Akkha", ORBS: "Dropped the ball", EXPERT: "Akkhan't Do it" };
/**
 * Live's music for the arena: `toa_ambience` (730) runs until the challenge starts and is back after the
 * kill (1804-1829, then 2279 on), and `toa_boss_akkha` (739) takes over two ticks after the start
 * (1830 -> 1832).
 */
const AMBIENCE_TRACK = 730;
const BOSS_TRACK = 739;
const EXPERT_PATH_LEVEL = 4;
/** Stab, slash, crush, magic and ranged. */
const DEFENCE_STYLES = 5;
const BULWARK_DEFENCE = 1.5;

/** Mod Ash (12 August 2026): the highest of a player's stab, slash, crush, magic and ranged defence, half as much again with a bulwark on. */
function bestDefence(player) {
  const best = Math.max(...player.getBonusManager().getDefenceBonus().slice(0, DEFENCE_STYLES));
  return DinhsBulwark.wearsBulwark(player, Shared.core()) ? best * BULWARK_DEFENCE : best;
}

class AkkhaRoom extends Raid.Room {
  build() {
    const { NpcIdentifiers } = Shared.core();
    this.forms = [NpcIdentifiers.AKKHA_2, NpcIdentifiers.AKKHA_3, NpcIdentifiers.AKKHA_4];
    this.styles = ["melee", "ranged", "magic"];
    this.formIndex = 0;
    const settings = this.settings;
    this.doubleTrouble = settings.isActive("DOUBLE_TROUBLE");
    this.keepBack = settings.isActive("KEEP_BACK");
    this.stayVigilant = settings.isActive("STAY_VIGILANT");
    this.feelingSpecial = settings.isActive("FEELING_SPECIAL");
    this.autosLeft = this.stayVigilant ? AUTOS_VIGILANT : AUTOS;
    this.lastSpecial = null;
    this.specialAt = null;
    this.lastStyleChange = 0;
    this.memory = [];
    this.memoryDelay = 0;
    this.trailTicks = 0;
    this.detonationTicks = 0;
    this.shadows = [null, null, null, null];
    this.bars = [null, null, null, null];
    this.dispelled = new Set();
    this.lastDispelled = -1;
    this.shadowsUp = false;
    this.dying = false;
    this.fakes = [];
    this.realTile = -1;
    this.swapHits = 0;
    this.trailOrbs = new Map();
    this.trailFrom = new Map();
    this.unstableOrbs = new Set();
    this.unstableTicks = -1;
    this.effects = new Map();
    /** player -> the fire they burn with, until it goes out: a set of all who have caught that one. */
    this.fires = new Map();
    this.standing = false;
    this.falling = false;
    /** The final stand's 20% restore has landed, so a hit now is the killing blow. */
    // A defensive invariant, not a live state: the engine discards a hit on a target at 0
    // hitpoints or one that is untargetable (CombatFactory.ts:1186-1192), and both hold for the two
    // ticks between the transition and the 20% restore.
    this.standReady = false;
    this.lastHp = null;
    this.immune = false;
    this.immuneTint = 0;
    /** player -> the cycle they were last told he is immune. */
    this.immuneToldAt = new WeakMap();
    this.blastSoundTick = -1;
    const steps = Math.min(2, Math.floor(this.pathLevel() / 2));
    this.memoryIterations = 4 + steps;
    this.detonationFuse = DETONATION_FUSE - DETONATION_FASTER * steps;
    // He stands in the arena in his spawn form until the challenge starts: live adds akkha_spawn
    // (11789) three ticks before the click and transforms him to akkha_melee (11790) on it.
    this.akkha = this.spawn(NpcIdentifiers.AKKHA, SPAWN, { points: 1 });
    // Wiki: "while it is a distance attack, he will always try to close the gap between him and
    // his target", so he can be led into the quadrant of a dispelled shadow.
    this.akkha?.setFlag("combat:close-in");
    // The living shadows do not stop him: his footprint enters one 9 times in a live kill and he
    // stands on a shadow's own tile on 5 ticks. He keeps his own tiles and players still stop him.
    this.akkha?.setFlag("movement:walk-through-npcs");
    // Live's chase is the route finder's (779 of 784 steps in three runs; a naive step 636).
    this.akkha?.setFlag("combat:smart-pathing");
    this.akkha?.getMovementCoordinator().setRadius(WANDER_RADIUS);
    if (this.akkha) {
      this.akkha.__toaAkkha = true;
      // Live's boss bar is type 19 on every form, 100 wide (his shadows 12, 70 wide).
      Shared.setHealthBar(this.akkha, Shared.HEALTH_BAR.AKKHA);
    }
  }

  onStart() {
    this.akkha.getMovementCoordinator().setRadius(0);
    this.akkha.getMovementQueue().reset();
    this.raid.scale(this.akkha, this.pathLevel());
    this.akkha.setNpcTransformationId(this.forms[0]);
    this.lastHp = this.akkha.getHitpoints();
    this.lastStyleChange = Shared.cycle();
    this.openBossHud(this.akkha);
  }

  lootSource() {
    return this.akkha;
  }

  /**
   * The area asks this once a tick (`TombsOfAmascutArea.getMusicTrack`) and passes the answer on. Live
   * leaves `toa_ambience` for `toa_boss_akkha` two ticks after the challenge starts (1830 -> 1832) and
   * goes back to the ambience when the kill completes the room (2279). The ambience is named out loud
   * rather than left to null, because the arena's own map area is `toa_boss_akkha` already: null would
   * leave his boss track running from the entry (tsps 1681) instead of from the challenge.
   */
  getMusicTrack(_player) {
    return this.isStarted() ? BOSS_TRACK : AMBIENCE_TRACK;
  }

  onComplete() {
    this.clearAdds();
    this.despawn(this.akkha);
    this.reportTasks();
  }

  onReset() {
    this.clearAdds();
    this.despawn(this.akkha);
    this.build();
  }

  clearAdds() {
    for (const shadow of this.shadows) if (shadow) this.despawn(shadow);
    this.shadows = [null, null, null, null];
    for (const bar of this.bars) if (bar) this.despawn(bar);
    this.bars = [null, null, null, null];
    for (const fake of this.fakes) if (fake) this.despawn(fake);
    this.fakes = [];
    for (const orb of this.trailOrbs.keys()) this.despawn(orb);
    this.trailOrbs.clear();
    for (const orb of this.unstableOrbs) this.despawn(orb);
    this.unstableOrbs.clear();
    this.unstableTicks = -1;
    this.resetObjects();
  }

  // -------------------------------------------------------------- tasks

  allInvocations() {
    return this.doubleTrouble && this.keepBack && this.stayVigilant && this.feelingSpecial;
  }

  /** Perfect Akkha is lost by anyone's mistake; the Wiki's other tasks are "without dying yourself". */
  failPerfect(reason) {
    this.raid.failTask(TASK.PERFECT, reason);
  }

  reportTasks() {
    const survivors = this.deathlessPlayers();
    if (survivors.length > 0) this.raid.completeTask(TASK.ORBS, survivors);
    if (!this.allInvocations()) return;
    if (this.teamSize >= 2) this.raid.completeTask(TASK.PERFECT);
    if (this.pathLevel() >= EXPERT_PATH_LEVEL && survivors.length > 0) this.raid.completeTask(TASK.EXPERT, survivors);
  }

  get style() {
    return this.styles[this.formIndex];
  }

  quadrantOf(location) {
    if (location.getX() >= QUADRANT_BASE.x) return location.getY() >= QUADRANT_BASE.y ? 0 : 1;
    return location.getY() >= QUADRANT_BASE.y ? 3 : 2;
  }

  shadowAlive(shadow) {
    return !!shadow && shadow.getHitpoints() > 0 && shadow.isRegistered?.() !== false;
  }

  /** He can't be hurt while standing in a quadrant whose shadow is alive. */
  onShadedQuadrant() {
    if (!this.shadowsUp) return false;
    const centre = this.akkha.getLocation().transform(1, 1);
    return this.shadowAlive(this.shadows[this.quadrantOf(centre)]);
  }

  /** Standing on a quadrant whose shadow is alive (the shadows go up with the crossing hit). */
  isImmune() {
    return this.onShadedQuadrant();
  }

  /**
   * He has just reached a threshold and the shadows are a tick off: an attack made now does nothing and gets the line
   * (rsprox 1753 crossing shot lands, swing and line 1158, shadows 1159; the same at 4914 and 6366). A shot still on its
   * way does not count: 3280 pays for 3 at 5803 and 3429 for 90 at 823 with the crossing shot in the air.
   */
  thresholdReached() {
    const { akkha } = this;
    const hitpoints = akkha.getHitpoints();
    return THRESHOLD_SHARES.map((share) => Math.floor(akkha.getMaxHitpoints() * share))
      .some((threshold) => this.lastHp > threshold && hitpoints <= threshold);
  }

  /** The hitpoints he has above the next threshold, or undefined below the last. */
  aboveThreshold() {
    const hitpoints = this.akkha.getHitpoints();
    const max = this.akkha.getMaxHitpoints();
    const floor = THRESHOLD_SHARES.map((share) => Math.floor(max * share)).find((threshold) => hitpoints > threshold);
    return floor === undefined ? undefined : hitpoints - floor;
  }

  // -------------------------------------------------------------- tick

  tick() {
    if (!this.isStarted()) return;
    this.tickSpecials();
    this.tickShadows();
    this.tickTrailOrbs();
    if (this.unstableTicks > 0 && --this.unstableTicks <= 0) {
      this.unstableTicks = UNSTABLE_INTERVAL;
      this.spawnUnstableOrbs();
    }
    this.moveUnstableOrbs();
    this.checkThresholds();
    this.tickImmunity();
    this.tickStyleTimeout();
    this.keepTarget();
  }

  /**
   * He's never idle: with no target he takes the player nearest his centre, as after a special.
   * Played over the MCP: his target dropped (generic NPC retreat, now off for the raid's NPCs), and
   * since only a special re-aimed him he stood still for good. No capture shows how live picks up.
   */
  keepTarget() {
    if (!this.akkha || this.standing || this.memory.length > 0) return;
    if (this.akkha.getCombat().getTarget?.()) return;
    this.aggroNearest();
  }

  /** Wiki: he changes style if he hasn't for 60 seconds, as when he can't reach anyone. */
  tickStyleTimeout() {
    if (this.standing || this.memory.length > 0) return;
    if (Shared.cycle() - this.lastStyleChange >= STYLE_TIMEOUT) this.changeStyle();
  }

  /** His tint for as long as the immunity lasts. The "currently immune" line answers an attack (sayImmune). */
  tickImmunity() {
    const akkha = this.akkha;
    if (!akkha || this.standing) return;
    const immune = this.isImmune();
    if (immune && --this.immuneTint <= 0) {
      akkha.tint(TINT.IMMUNE);
      this.immuneTint = IMMUNE_TINT_REFRESH;
    } else if (!immune && this.immune) {
      akkha.tint(TINT.NONE);
      this.immuneTint = 0;
    }
    this.immune = immune;
  }

  /**
   * Told to the attacker as the attack is made, not when the shadows rise (rsprox 14 shadows 2312, swing and
   * line 2316; 844 line 947, shadows 948), and never twice within 6 ticks (581 ticks 7615, 7621 and 7627).
   */
  sayImmune(player) {
    const now = Shared.cycle();
    if (now - (this.immuneToldAt.get(player) ?? -Infinity) < IMMUNE_LINE_SPACING) return;
    this.immuneToldAt.set(player, now);
    player.sendMessage(`${Shared.highlight("mag")}Akkha is currently immune to your attacks, but his shadows are still disrupted.</col>`);
  }

  /**
   * At 80/60/40/20% of his health he is immune and his shadows appear at once, one tick after the
   * hit that crossed the threshold. This tick is that one tick: it reads the hitpoints the hit left
   * (live 1867 hit -> 1868 lines, 4 of 4), so the shadows are spawned here rather than deferred
   * again, which put both lines two ticks after the hit.
   */
  checkThresholds() {
    const akkha = this.akkha;
    if (!akkha || this.standing || this.lastHp === null) return;
    const now = akkha.getHitpoints();
    for (const share of THRESHOLD_SHARES) {
      const threshold = Math.floor(akkha.getMaxHitpoints() * share);
      if (this.lastHp > threshold && now <= threshold && now > 0) {
        this.spawnShadows(!this.shadowsUp);
        break;
      }
    }
    this.lastHp = now;
  }

  /**
   * Live's crossing hit stops on the threshold: 218, 436, 654 and 872 of 1090 were each reached
   * exactly (4 of 4, the cumulative damage matching the floor), and the splat shows the applied
   * amount. capRoll has already cut the roll; this cuts what other hits have since left no room for
   * (3280 pays for 17 at 5821 and lands 6 at 5823).
   */
  clampToFloor(hit) {
    if (!this.akkha) return;
    const above = this.aboveThreshold();
    if (above === undefined) return;
    const parts = hit.getHits();
    const total = parts.reduce((sum, part) => sum + part.getDamage(), 0);
    // The other hits landing this tick are queued, not yet off his hitpoints.
    const room = Math.max(0, above - (this.akkha.getCombat().getHitQueue?.()?.getQueuedDamage?.() ?? 0));
    let excess = total - room;
    if (excess <= 0) return;
    for (const part of parts) {
      if (excess <= 0) break;
      const cut = Math.min(part.getDamage(), excess);
      part.setDamage(part.getDamage() - cut);
      excess -= cut;
    }
    hit.updateTotalDamage();
  }

  /**
   * Live's toa_akkha_defend_01: an area sound of range 10 at the NPC, once per hit on him or a
   * shadow (a hit that rolls two parts is still one hitsplat and one send).
   */
  hitReaction(npc) {
    Shared.areaSound(this, SOUND.HIT, npc.getLocation(), { range: RADIUS.HIT });
  }

  /**
   * His specials' clocks, from the tick after the animation on: the room has its turn with the first of its NPCs, before his attack
   * in that tick or after it.
   */
  tickSpecials() {
    if (this.specialAt === Shared.cycle()) return;
    this.inOrder({ MEMORY: () => this.tickMemory(), DETONATION: () => this.tickDetonation(), TRAIL: () => this.tickTrail() });
  }

  tickTimers() {
    this.inOrder({ DETONATION: () => this.tickDetonation(), TRAIL: () => this.tickTrail() });
  }

  /** Those of the last special first: two at once tell the raiders in the order of the pair (rsprox 1753 ticks 4891, 4938 and 4998). */
  inOrder(clocks) {
    for (const name of new Set([...(this.lastSpecial ?? []), ...Object.keys(clocks)])) clocks[name]?.();
  }

  tickDetonation() {
    if (this.detonationTicks <= 0) return;
    if (--this.detonationTicks === this.detonationFuse) {
      const beside = (name) => this.lastSpecial?.includes(name) ?? false;
      const wait = { endCycle: this.detonationFuse * TICK_CYCLES + TINT_EXTRA };
      const tint = beside("TRAIL") ? TINT.DETONATE_TRAIL : { ...(beside("MEMORY") ? TINT.DETONATE_MEMORY : TINT.DETONATE), ...wait };
      for (const player of this.challengePlayers()) {
        player.sendMessage(`${Shared.highlight("pur")}You have been marked for detonation!</col>`);
        player.tint(tint);
      }
    } else if (this.detonationTicks <= 0) this.detonate();
  }

  tickTrail() {
    if (this.trailTicks <= 0) return;
    if (--this.trailTicks === TRAIL_START) {
      for (const player of this.challengePlayers()) {
        player.sendMessage(`${Shared.highlight("pur")}Magical orbs begin to materialise ${this.feelingSpecial ? "around" : "behind"} you!</col>`);
        player.tint(TINT.TRAIL);
      }
    } else if (this.trailTicks <= 0) {
      for (const player of this.challengePlayers()) player.sendMessage(`${Shared.highlight("gre")}The magical orbs stop materialising.</col>`);
      this.trailFrom.clear();
    }
  }

  trailing() {
    return this.trailTicks > 0 && this.trailTicks <= TRAIL_START;
  }

  // -------------------------------------------------------------- attacks

  /** One swing: an auto, or when they run out a special and the next style. */
  attack(target) {
    const { Animation } = Shared.core();
    const akkha = this.akkha;
    if (this.standing || this.memory.length > 0) return;
    if (this.style === "melee" && akkha.getLocation().getDistance(target.getLocation()) > 3) return;
    if (this.autosLeft <= 0) {
      this.changeStyleAtSpecial();
      this.runSpecial();
      this.aggroNearest();
      return;
    }
    this.autosLeft--;
    if (this.style === "melee") {
      akkha.performAnimation(new Animation(ANIMATION.MELEE));
      this.cleave(target);
    } else {
      // Keep Back: the melee lands first, with no animation of its own.
      if (this.keepBack) this.cleave(null);
      this.volley(this.style === "magic");
    }
  }

  /**
   * Stay Vigilant's style rule: he stays on the style he had when he has not attacked since the last
   * special (live's first memory, at 1930, left him in melee and only the next special switched
   * him). Latent here, not demonstrable: attack() only runs a special once autosLeft is 0, so
   * `attacked` is true on every path the room has and the branch below cannot fire. The rule is
   * live's and is kept where a special run some other way reads it; live's specials are not gated on
   * landing autos, which is the open item.
   */
  changeStyleAtSpecial() {
    const full = this.stayVigilant ? AUTOS_VIGILANT : AUTOS;
    const attacked = this.autosLeft < full;
    this.autosLeft = full;
    if (attacked || !this.stayVigilant) this.changeStyle();
  }

  /** Any of his specials but the last one (`SPECIALS`); alone with Double Trouble he has only the one. */
  runSpecial() {
    const alone = this.challengePlayers().length < 2;
    const open = SPECIALS[this.doubleTrouble ? "pairs" : "single"].filter((special) => !alone || !special.includes("DETONATION"));
    const special = Shared.randomOf(open.length > 1 ? open.filter((other) => other !== this.lastSpecial) : open);
    this.lastSpecial = special;
    this.specialAt = Shared.cycle();
    const { Animation } = Shared.core();
    this.akkha.performAnimation(new Animation(ANIMATION[special[0]]));
    if (special.includes("MEMORY")) this.memoryBlast();
    if (special.includes("TRAIL")) this.trailTicks = TRAIL_TICKS;
    if (special.includes("DETONATION")) this.startDetonation();
  }

  /**
   * Wiki: after a special he goes for the player closest to his centre tile; of several as close, the one whose
   * best defence bonus is highest, the first in the party's order when those are the same too.
   */
  aggroNearest() {
    const centre = this.akkha.getLocation().transform(1, 1);
    let chosen = null;
    let nearest = Infinity;
    for (const player of this.challengePlayers()) {
      const distance = player.getLocation().getDistance(centre);
      if (distance < nearest || (distance === nearest && bestDefence(player) > bestDefence(chosen))) {
        chosen = player;
        nearest = distance;
      }
    }
    if (chosen) this.akkha.getCombat().attack(chosen);
  }

  /** Melee hits his target and anyone beside them in reach. */
  cleave(target) {
    const akkha = this.akkha;
    for (const player of this.challengePlayers()) {
      if (target && player.getLocation().getDistance(target.getLocation()) > 1) continue;
      if (!withinReach(akkha, player)) continue;
      this.landStyled(player, "melee", 1);
    }
  }

  /** Ranged and magic hit everyone in the fight, the damage fixed as the projectile leaves. */
  volley(magic) {
    const { Animation } = Shared.core();
    const akkha = this.akkha;
    akkha.performAnimation(new Animation(magic ? ANIMATION.MAGIC : ANIMATION.RANGED));
    this.later(2, () => {
      if (!this.akkha || this.standing) return;
      const style = magic ? "magic" : "ranged";
      for (const player of this.challengePlayers()) {
        const ticks = Shared.tileProjectile(this.area, akkha, player, magic ? PROJECTILE.MAGIC : PROJECTILE.RANGED,
          { duration: 30, perTile: 0, startHeight: 101, endHeight: 34, angle: 12, progress: 32 });
        Shared.sound(player, magic ? SOUND.MAGIC_HIT : SOUND.RANGED_HIT, PROJECTILE_DELAY);
        if (magic) player.performGraphic(Shared.gfx(GRAPHIC.MAGIC_IMPACT, { delay: PROJECTILE_DELAY, height: 124 }));
        this.landStyled(player, style, ticks);
      }
    });
  }

  landStyled(player, style, delay) {
    if (!Shared.isProtected(player, style)) {
      this.failPerfect(`${Shared.displayName(player)} didn't pray against a ${style} attack.`);
    }
    this.strike(this.akkha, player, this.methodFor(style), style, MAX_HIT[style], delay, { prayerMultiplier: PRAYER_THROUGH[style] });
  }

  methodFor(style) {
    return Raid.styleMethod(style);
  }

  /** Wiki (14 Sep 2022): players stop attacking when he changes style. */
  changeStyle() {
    const akkha = this.akkha;
    this.lastStyleChange = Shared.cycle();
    // bcs_akh_spawn_02 as live sends it: an area sound of range 14 at him, not a synth on the player.
    Shared.areaSound(this, SOUND.STYLE, akkha.getLocation(), { range: RADIUS.STYLE });
    for (const player of this.roomPlayers()) {
      if (player.getCombat().getTarget?.() === akkha) player.getCombat().reset();
    }
    this.formIndex = (this.formIndex + 1) % this.forms.length;
    akkha.setNpcTransformationId(this.forms[this.formIndex]);
  }

  startDetonation() {
    this.detonationTicks = SPECIAL_LEAD + this.detonationFuse;
  }

  /** Three tiles out from every player in a plus (or with Feeling Special, maybe an x). */
  detonate() {
    const cross = this.feelingSpecial && Shared.random(0, 1) === 0;
    const steps = cross ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : [[0, 1], [1, 0], [0, -1], [-1, 0]];
    const hit = new Set();
    const players = this.challengePlayers();
    for (const player of players) {
      const quadrant = this.quadrantOf(player.getLocation());
      for (const [dx, dy] of steps) {
        let tile = player.getLocation();
        for (let i = 0; i < 3; i++) {
          tile = tile.transform(dx, dy);
          const key = `${tile.getX()},${tile.getY()}`;
          if (hit.has(key) || !Shared.floorFree(this.area, tile)) continue;
          hit.add(key);
          this.graphic(QUADRANT_GRAPHICS[quadrant], tile, { height: quadrant === 3 ? 124 : 0 });
          for (const victim of players) {
            if (!victim.getLocation().equals(tile)) continue;
            this.elementHit(victim, quadrant, "a detonation");
          }
        }
      }
    }
  }

  /** Memory, shadow, orb and detonation damage, with the quadrant's element. */
  elementHit(player, quadrant, cause) {
    Shared.bossHit(player, Math.floor(Shared.random(ELEMENT_HIT.min, ELEMENT_HIT.max) * this.damageFactorPastCap()));
    this.failPerfect(`${Shared.displayName(player)} was hit by ${cause}.`);
    this.applyEffect(player, quadrant);
  }

  // -------------------------------------------------------------- memory

  /** He vanishes, lights the quadrants in an order, then blasts every quadrant but the lit one, in turn. */
  memoryBlast() {
    const { Animation } = Shared.core();
    const akkha = this.akkha;
    akkha.getCombat().reset();
    akkha.getMovementQueue().reset();
    akkha.getMovementQueue().setBlockMovement(true);
    const iterations = this.memoryIterations;
    // Wiki: each lit quadrant is next to the last, never across from it.
    const order = [Shared.random(0, 3)];
    for (let i = 1; i < iterations; i++) order.push((order[i - 1] + (Shared.random(0, 1) === 0 ? 3 : 1)) % 4);
    let shown = 0;
    const light = () => {
      const [id, x, y] = QUADRANT_LIGHTS[order[shown++]];
      this.setObject(id, { x, y, z: Z }, 10, 0);
      this.later(2, () => this.setObject(-1, { x, y, z: Z }, 10));
      for (const player of this.challengePlayers()) Shared.sound(player, SOUND.SYMBOL);
    };
    const steps = [];
    steps.push([1, () => {
      for (const player of this.challengePlayers()) player.sendMessage(`${Shared.highlight("pur")}Sections of the room start to glow...</col>`);
    }]);
    steps.push([1, () => {
      akkha.setUntargetable(true);
      akkha.performAnimation(new Animation(ANIMATION.VANISH));
    }]);
    steps.push([2, () => {
      akkha.setVisible(false);
      akkha.moveTo(Shared.loc({ ...Shared.randomOf(MEMORY_TILES), z: Z }));
      light();
    }]);
    for (let i = 1; i < iterations; i++) {
      steps.push([this.feelingSpecial && i === iterations - 1 ? 0 : 2, light]);
    }
    for (let i = 0; i < iterations; i++) {
      const lit = order[i];
      steps.push([i === iterations - 1 ? 2 : this.feelingSpecial ? 2 : 4, () => {
        this.quadrantBlast(false, [0, 1, 2, 3].filter((quadrant) => quadrant !== lit));
      }]);
    }
    steps.push([0, () => {
      akkha.setVisible(true);
      akkha.performAnimation(new Animation(ANIMATION.APPEAR));
      akkha.setUntargetable(false);
      akkha.getMovementQueue().setBlockMovement(false);
      // Live's next attack is a full cycle after he reappears (2102 -> 2108); tsps attacked 1-2
      // ticks later, which is the "too fast after special" the player feels.
      akkha.getCombat().setAttackDelay(ATTACK_SPEED);
      this.aggroNearest();
    }]);
    this.memory = steps;
    this.memoryDelay = SPECIAL_LEAD;
  }

  tickMemory() {
    if (this.memory.length === 0) return;
    if (this.memoryDelay > 0 && --this.memoryDelay > 0) return;
    while (this.memory.length > 0 && this.memoryDelay <= 0) {
      const [delay, action] = this.memory.shift();
      action();
      this.memoryDelay = delay;
    }
  }

  /** Fire across whole quadrants, from the middle out (or, from a shadow, from the rim in). */
  quadrantBlast(fromShadow, quadrants) {
    // Live plays the blast sound once a tick however many shadows slam together (13 blasts, one
    // sound each, including the ticks where three or four shadows land on the same one).
    if (this.blastSoundTick !== Shared.cycle()) {
      this.blastSoundTick = Shared.cycle();
      for (const player of this.challengePlayers()) Shared.sound(player, SOUND.QUADRANT);
    }
    const cause = fromShadow ? "a shadow's blast" : "a memory blast";
    for (const quadrant of quadrants) {
      const origin = QUADRANT_ORIGINS[quadrant];
      const tiles = quadrantTiles(quadrant);
      const stepsOut = (tile) => {
        const out = Math.abs(tile.x - origin.x) + Math.abs(tile.y - origin.y);
        return fromShadow ? BLAST_REACH - out : out;
      };
      for (const tile of tiles) {
        this.graphic(QUADRANT_GRAPHICS[quadrant], tile, { delay: BLAST_DELAY + stepsOut(tile) * BLAST_STEP, height: quadrant === 3 ? 124 : 0 });
      }
      // The near half lands a tick after the blast is sent and the far half two: the player moves
      // on the blast's own tick and is hit only if they are still there afterwards (live: 6 of 6
      // steps out of a blasted quadrant were not hit; the one hit, a shadow's slam, landed at +1).
      // The far half's +2 is not measured: no live hit landed on a far tile.
      for (const tick of [1, 2]) {
        this.later(tick, () => {
          for (const tile of tiles) {
            if ((stepsOut(tile) > BLAST_REACH / 2 ? 2 : 1) !== tick) continue;
            for (const player of this.challengePlayers()) {
              const location = player.getLocation();
              if (location.getX() !== tile.x || location.getY() !== tile.y) continue;
              this.elementHit(player, quadrant, cause);
            }
          }
        });
      }
    }
  }

  // -------------------------------------------------------------- shadows

  /**
   * Four new shadows at each threshold. Those dispelled before come back immune, so each
   * threshold needs a fresh quadrant; only the last dispelled plays its spawn.
   */
  spawnShadows(first) {
    if (this.standing) return;
    const { NpcIdentifiers, Animation } = Shared.core();
    this.shadowsUp = true;
    // Live sends the line one tick after the crossing hit (1867 hit -> 1868, 4 of 4: 1868, 1925, 2017 and 2155).
    for (const player of this.challengePlayers()) {
      player.sendMessage(`${Shared.highlight("mag")}${first ? "Shadows appear throughout the room!" : "The shadows in the room are restored!"}</col>`);
    }
    for (let i = 0; i < 4; i++) {
      if (this.shadows[i]) this.despawn(this.shadows[i]);
      const shadow = this.spawn(NpcIdentifiers.AKKHAS_SHADOW, { ...SHADOW_TILES[i], z: Z }, { points: 1 });
      this.shadows[i] = shadow;
      if (!shadow) continue;
      const immune = this.dispelled.has(i);
      shadow.__toaScripted = true;
      shadow.__toaShadow = { index: i, counter: 0, delay: 0, immune };
      shadow.getMovementQueue().setBlockMovement(true);
      shadow.holdFaceTile(Shared.loc({ ...SHADOW_FACE_OUT[i], z: Z }));
      // Live's bar 12, 70 wide, over his shadows.
      Shared.setHealthBar(shadow, Shared.HEALTH_BAR.AKKHA_SHADOW);
      if (immune) shadow.tint(TINT.IMMUNE);
      if (first || i === this.lastDispelled) shadow.performAnimation(new Animation(ANIMATION.SHADOW_SPAWN));
      this.setHourglass(i, "empty", 0);
    }
  }

  setHourglass(index, stage, fill) {
    const hourglass = HOURGLASSES[index];
    if (!this.bars[index]) {
      const bar = this.spawn(AKKHA_HEADBAR_NPC, { x: hourglass.x, y: hourglass.y, z: Z }, { scale: false, points: 0 });
      if (bar) {
        bar.__toaScripted = true;
        bar.setUntargetable(true);
        bar.getMovementQueue().setBlockMovement(true);
      }
      this.bars[index] = bar;
    }
    if (stage !== this.bars[index]?.__toaStage) {
      if (this.bars[index]) this.bars[index].__toaStage = stage;
      this.setObject(hourglass[stage], { x: hourglass.x, y: hourglass.y, z: Z }, 10, 0);
    }
    this.bars[index]?.showHeadbar?.(HOURGLASS_BAR, { fill });
  }

  /** Each shadow fills its hourglass and then blasts its own quadrant; the memory pauses them. */
  tickShadows() {
    const { Animation } = Shared.core();
    // The tint lasts 600 cycles, less than a memory: live sends it every tick, through the memory too.
    for (const shadow of this.shadows) {
      if (this.shadowAlive(shadow) && shadow.__toaShadow.immune) shadow.tint(TINT.IMMUNE);
    }
    if (this.memory.length > 0) return;
    for (const shadow of this.shadows) {
      if (!this.shadowAlive(shadow)) continue;
      const state = shadow.__toaShadow;
      if (state.delay <= 0) {
        state.counter++;
        const stage = state.counter >= SHADOW_TIMER ? "full" : state.counter >= SHADOW_TIMER / 2 ? "half" : "empty";
        this.setHourglass(state.index, stage, state.counter * HOURGLASS_BAR_PER_TICK);
        if (state.counter >= SHADOW_TIMER) {
          state.counter = 0;
          state.delay = 4;
        }
      } else if (--state.delay === 3) {
        shadow.performAnimation(new Animation(ANIMATION.SHADOW_BLAST));
      } else if (state.delay === 2) {
        this.quadrantBlast(true, [state.index]);
      } else if (state.delay === 0) {
        this.setHourglass(state.index, "empty", 0);
      }
    }
  }

  /**
   * Killing a shadow shields the others until the next threshold. One that falls in the same tick as the first was
   * shielded by it: only one a threshold counts, or the room runs out of open quadrants before his last stand.
   */
  shadowDied(index) {
    if (this.shadows[index]?.__toaShadow?.immune) return;
    this.dispelled.add(index);
    this.lastDispelled = index;
    this.setHourglass(index, "gone", 0);
    this.bars[index]?.removeHeadbar?.(HOURGLASS_BAR);
    this.shadows.forEach((shadow, i) => {
      if (i !== index && this.shadowAlive(shadow)) {
        shadow.__toaShadow.immune = true;
        shadow.tint(TINT.IMMUNE);
        // Live takes the shielded three's bars away on that tick (12 removals a fight, each run).
        shadow.removeHeadbar(Shared.HEALTH_BAR.AKKHA_SHADOW.id);
      }
    });
  }

  // -------------------------------------------------------------- orbs

  /** An orb on the tile each moving player has just left, one a tick however far they ran. */
  tickPlayer(player) {
    if (!this.trailing() || !this.inChallenge(player) || player.getHitpoints() <= 0) return;
    const here = player.getLocation().clone();
    const from = this.trailFrom.get(player);
    this.trailFrom.set(player, here);
    if (!from || from.equals(here)) return;
    this.later(1, () => {
      this.spawnTrailOrb(from, player);
      if (this.feelingSpecial) {
        this.spawnTrailOrb(here.transform(Math.sign(here.getX() - from.getX()), Math.sign(here.getY() - from.getY())), player);
      }
    });
  }

  spawnTrailOrb(location, owner) {
    if (!Shared.floorFree(this.area, location)) return;
    for (const orb of this.trailOrbs.keys()) if (orb.getLocation().equals(location)) return;
    const { NpcIdentifiers } = Shared.core();
    const quadrant = this.quadrantOf(location);
    const ids = [NpcIdentifiers.COL_00FFFF_ORB_OF_DARKNESS_COL_2, NpcIdentifiers.COL_00FFFF_ORB_OF_LIGHTNING_COL,
      NpcIdentifiers.COL_00FFFF_FROZEN_ORB_COL, NpcIdentifiers.COL_00FFFF_BURNING_ORB_COL];
    const orb = this.spawn(ids[quadrant], { x: location.getX(), y: location.getY(), z: Z }, { scale: false, points: 0 });
    if (!orb) return;
    orb.__toaScripted = true;
    orb.setUntargetable(true);
    orb.getMovementQueue().setBlockMovement(true);
    this.trailOrbs.set(orb, { life: TRAIL_ORB_LIFE, quadrant, victim: null });
    // Live sends the orb's spawn sound as an area sound of range 4 at the orb, not a synth on the player.
    Shared.areaSound(this, SOUND.TRAIL, location, { range: RADIUS.ORB });
    this.raid.failTask(TASK.ORBS, "You dropped an orb.", owner);
    this.raid.tally(owner, "orbsDropped");
  }

  /** Stepped on, an orb goes off a tick later (Wiki: "with a minor delay"). */
  tickTrailOrbs() {
    for (const [orb, state] of [...this.trailOrbs]) {
      if (state.victim) {
        const victim = state.victim;
        if (victim.getHitpoints() > 0) {
          Shared.sound(victim, QUADRANT_SOUNDS[state.quadrant]);
          victim.performGraphic(Shared.gfx(QUADRANT_GRAPHICS[state.quadrant], { height: state.quadrant === 3 ? 124 : 0 }));
          this.elementHit(victim, state.quadrant, "an orb");
        }
        this.trailOrbs.delete(orb);
        this.despawn(orb);
        continue;
      }
      state.victim = this.challengePlayers().find((player) => player.getLocation().equals(orb.getLocation())) ?? null;
      if (!state.victim && --state.life <= 0) {
        this.trailOrbs.delete(orb);
        this.despawn(orb);
      }
    }
  }

  spawnUnstableOrbs() {
    const { NpcIdentifiers } = Shared.core();
    const count = Shared.random(UNSTABLE_BATCH.min, UNSTABLE_BATCH.max);
    for (const [x, y, direction] of Shared.shuffle(UNSTABLE_ORB_PATHS).slice(0, count)) {
      const orb = this.spawn(NpcIdentifiers.COL_00FFFF_UNSTABLE_ORB_COL, { x, y, z: Z },
        { scale: false, points: 0, face: ORB_FACING[direction] });
      if (!orb) continue;
      orb.__toaScripted = true;
      orb.__toaDirection = direction;
      orb.__toaMoved = false;
      orb.setUntargetable(true);
      orb.setFlag("movement:walk-through-entities");
      this.unstableOrbs.add(orb);
    }
  }

  /** Wiki: scales with raid and path level; Protect from Magic comes off before the cap of 25; shared on a tile. */
  unstableDamage(victim, sharing) {
    let damage = this.maxHit(MAX_HIT.UNSTABLE);
    if (Shared.isProtected(victim, "magic")) damage = Math.floor(damage * this.throughPrayer(UNSTABLE_PRAYER_THROUGH));
    return Math.floor(Math.min(MAX_HIT.UNSTABLE_CAP, damage) / sharing);
  }

  /** Unstable orbs roll in a straight line. */
  moveUnstableOrbs() {
    const directions = {
      NORTH: [0, 1], SOUTH: [0, -1], EAST: [1, 0], WEST: [-1, 0],
      NORTH_EAST: [1, 1], NORTH_WEST: [-1, 1], SOUTH_EAST: [1, -1], SOUTH_WEST: [-1, -1],
    };
    for (const orb of [...this.unstableOrbs]) {
      const location = orb.getLocation();
      const victims = this.challengePlayers().filter((player) => player.getLocation().equals(location));
      if (victims.length > 0) {
        for (const victim of victims) {
          Shared.bossHit(victim, this.unstableDamage(victim, victims.length));
          this.failPerfect(`${Shared.displayName(victim)} was hit by an unstable orb.`);
        }
        // What an orb that runs into a player leaves behind is an orb that ran into a wall: live
        // plays akkha_enrage_orb_impact (delay 10, height 158) and toa_akkha_unstable_orb_impact_01
        // at range 4 on its tile, then it vanishes (2272).
        orb.performGraphic(Shared.gfx(GRAPHIC.UNSTABLE_BURST, { delay: 10, height: 158 }));
        Shared.areaSound(this, SOUND.UNSTABLE_IMPACT, location, { range: RADIUS.ORB, delay: 10 });
        this.unstableOrbs.delete(orb);
        this.later(1, () => this.despawn(orb));
        continue;
      }
      const [dx, dy] = directions[orb.__toaDirection];
      const next = location.transform(dx, dy);
      // An orb is born on the arena's rim, where live starts them too (every one of the table's 160
      // start tiles is a rim tile, outside the quadrants), so its first step is inward and always
      // taken: 18 of 63 orbs died on that check in one run and never moved. From the second step a
      // wall ends it, and silently - live's orbs leave no burst at a wall (57 of 58 end with
      // nothing at all), only where one runs into a player.
      if (orb.__toaMoved && !Shared.floorFree(this.area, next)) {
        this.unstableOrbs.delete(orb);
        this.later(1, () => this.despawn(orb));
        continue;
      }
      // Live slides an orb along with an in-view teleport, not a walk: the client moves it, it does
      // not step.
      orb.__toaMoved = true;
      orb.teleportInView(next);
    }
  }

  // -------------------------------------------------------------- effects

  /** Each quadrant's element: darkness, lightning, ice or fire. */
  applyEffect(player, quadrant) {
    const kind = QUADRANT_NAMES[quadrant];
    if (kind === "fire") {
      this.setAlight(player);
      return;
    }
    const now = Shared.cycle();
    const last = this.effects.get(player) ?? {};
    const cooldown = { shadow: 4, lightning: 6, ice: 25 }[kind];
    if (now <= (last[kind] ?? -Infinity) + cooldown) return;
    last[kind] = now;
    this.effects.set(player, last);
    if (kind === "shadow") this.applyDarkness(player);
    else if (kind === "lightning") {
      const { PrayerHandler } = Shared.core();
      player.sendMessage(`${Shared.highlight("red")}You have been struck by lightning and can't use protection prayers!</col>`);
      for (const prayer of PrayerHandler.PROTECTION_PRAYERS) PrayerHandler.deactivatePrayer(player, prayer);
      player.getCombat().getPrayerBlockTimer().start(5);
    } else {
      player.sendMessage(`${Shared.highlight("red")}Your attacks have been slowed by some ice!</col>`);
      player.__toaIcedUntil = now + ICE_TICKS;
      this.later(ICE_TICKS, () => this.affected(player) && player.sendMessage(`${Shared.highlight("gre")}The ice around you melts away.</col>`));
    }
  }

  /** Wiki: low, rapid damage and every combat stat down by 3 (June 2025: combat stats only). */
  applyDarkness(player) {
    const { Skill } = Shared.core();
    player.sendMessage(`${Shared.highlight("red")}You have been consumed by darkness!</col>`);
    const skills = player.getSkillManager();
    for (const skill of [Skill.ATTACK, Skill.DEFENCE, Skill.STRENGTH, Skill.RANGED, Skill.MAGIC]) {
      skills.setCurrentLevel(skill, Math.max(0, skills.getCurrentLevel(skill) - STAT_DRAIN), true);
    }
    let ticks = 0;
    this.repeat(1, () => {
      if (!this.affected(player) || ticks++ >= DARKNESS_TICKS) return false;
      Shared.sound(player, SOUND.DARKNESS, 30);
      Shared.bossHit(player, this.maxHit(MAX_HIT.DARKNESS));
      return true;
    });
  }

  /** A fire's lines go on the filtered channel: 47 of 47 on live. */
  fireLine(player, colour, text) {
    player.getPacketSender().sendTypedMessage(Shared.core().ChatType.SPAM, `${Shared.highlight(colour)}${text}</col>`);
  }

  /** A hit starts a fire of five flames, also on somebody who burns; caught from a `flame` of `fire`, it goes on from there. */
  setAlight(player, flame = 0, fire = new Set()) {
    if (!this.canBurn(player)) return;
    fire.add(player);
    this.fires.set(player, fire);
    player.forceChat?.("Argh! It burns!");
    this.fireLine(player, "red", flame ? "Someone has set you alight!" : "You have been set alight!");
    this.later(flame > 1 ? 2 : 1, () => this.burn(player, fire, Math.max(1, flame)));
  }

  /** One flame: it catches whoever is beside them, burns a tick later, and two ticks after the last the fire is out. */
  burn(player, fire, flame) {
    if (this.fires.get(player) !== fire) return;
    if (!this.canBurn(player)) {
      this.fires.delete(player);
      return;
    }
    Shared.sound(player, SOUND.FIRE, 30);
    player.performGraphic(Shared.gfx(GRAPHIC.FIRE, { height: 124 }));
    const beside = this.challengePlayers((other) => other !== player && other.getLocation().getDistance(player.getLocation()) <= 1);
    // Each fire once a raider: three side by side could pass its last flame round for ever otherwise.
    for (const other of beside) if (!this.fires.has(other) && !fire.has(other)) this.setAlight(other, flame, fire);
    // One line a flame, also beside somebody who burns already.
    if (beside.some((other) => this.fires.has(other))) this.fireLine(player, "red", "You have set someone alight!");
    this.later(1, () => this.canBurn(player) && Shared.bossHit(player, this.burnHit(), { carried: true }));
    if (flame < BURNS) this.later(BURN_INTERVAL, () => this.burn(player, fire, flame + 1));
    else this.later(2, () => this.putOut(player, fire));
  }

  putOut(player, fire) {
    if (this.fires.get(player) !== fire) return;
    this.fires.delete(player);
    if (this.canBurn(player)) this.fireLine(player, "gre", "The fire around you goes out.");
  }

  /** Whoever leaves the raid takes their fire out of it: until their screen has faded they still stand here, which `affected` goes by. */
  canBurn(player) {
    return this.isStarted() && this.challengePlayers((other) => other === player).length > 0;
  }

  burnHit() {
    return Math.floor(Shared.random(BURN_HIT.min, BURN_HIT.max) * this.damageFactorPastCap());
  }

  affected(player) {
    return this.isStarted() && player.getHitpoints() > 0 && this.inChallenge(player);
  }

  // -------------------------------------------------------------- final stand

  /** Out of health: he heals to a fifth and takes a stand on a shadow's tile, with fakes on the rest. */
  finalStand() {
    const { Animation, NpcIdentifiers } = Shared.core();
    const akkha = this.akkha;
    this.standing = true;
    this.standReady = false;
    this.immune = false;
    this.memory = [];
    akkha.setVisible(true);
    // Live's bar reads 0 on the transition tick, not 1 (2231).
    this.falling = true;
    akkha.setHitpoints(0);
    this.falling = false;
    akkha.setUntargetable(true);
    akkha.getCombat().reset();
    // In the stand he faces into the room from his corner and never turns to whoever hits him.
    akkha.setFlag("combat:no-retaliate");
    akkha.getMovementQueue().reset();
    akkha.getMovementQueue().setBlockMovement(true);
    this.trailTicks = 0;
    this.detonationTicks = 0;
    // The transition itself is the tick after the hit: live's killing hit is 2231 (bar 0) and the message,
    // 11793, 9779 and the shadows' 9792 are 2232, the heal 2234, the vanish 2236 and the hop 2237.
    this.later(1, () => this.finalStandBegins());
  }

  /** The final stand's transition, a tick after the hit that took him to 0: the form, the line, the shadows' fall. */
  finalStandBegins() {
    const { Animation, NpcIdentifiers } = Shared.core();
    const akkha = this.akkha;
    akkha.tint(TINT.NONE);
    akkha.setNpcTransformationId(NpcIdentifiers.AKKHA_5);
    akkha.performAnimation(new Animation(ANIMATION.FINAL_STAND));
    for (const player of this.challengePlayers()) player.sendMessage(`${Shared.highlight("mag")}Akkha makes his final stand!</col>`);
    for (const shadow of this.shadows) if (this.shadowAlive(shadow)) shadow.performAnimation(new Animation(ANIMATION.SHADOW_DEATH));
    this.later(COLLAPSE_TICKS, () => {
      for (const shadow of this.shadows) if (shadow) this.despawn(shadow);
      this.shadows = [null, null, null, null];
      for (const bar of this.bars) if (bar) this.despawn(bar);
      this.bars = [null, null, null, null];
      for (let i = 0; i < HOURGLASSES.length; i++) {
        this.setObject(HOURGLASSES[i].gone, { x: HOURGLASSES[i].x, y: HOURGLASSES[i].y, z: Z }, 10, 0);
      }
      akkha.setNpcTransformationId(NpcIdentifiers.AKKHA_6);
      const restored = Math.floor(akkha.getMaxHitpoints() * FINAL_SHARE);
      akkha.setHitpoints(restored);
      // Live shows the restore as a heal splat (222 of 1110, 172 of 860, 196 of 980).
      akkha.showHitsplat(restored, { mine: HEAL_SPLAT, others: HEAL_SPLAT });
      this.standReady = true;
    });
    this.later(4, () => akkha.performAnimation(new Animation(ANIMATION.VANISH)));
    this.later(5, () => {
      this.realTile = Shared.random(0, 3);
      // A telejump, as live's enrage hops are: a moveTo drops him from view for a tick.
      akkha.telejump(Shared.loc({ ...SHADOW_TILES[this.realTile], z: Z }));
      akkha.setNpcTransformationId(NpcIdentifiers.AKKHA_7);
      akkha.performAnimation(new Animation(ANIMATION.APPEAR));
      akkha.holdFaceTile(Shared.loc({ ...STAND_FACE_IN[this.realTile], z: Z }));
      akkha.setUntargetable(false);
      this.fakes = SHADOW_TILES.map((tile, index) => {
        if (index === this.realTile) return null;
        const fake = this.spawn(NpcIdentifiers.AKKHAS_SHADOW_2, { ...tile, z: Z }, { scale: false, points: 0 });
        if (!fake) return null;
        fake.__toaScripted = true;
        fake.__toaFake = true;
        fake.getMovementQueue().setBlockMovement(true);
        fake.performAnimation(new Animation(ANIMATION.APPEAR));
        fake.tint(TINT.IMMUNE);
        fake.holdFaceTile(Shared.loc({ ...STAND_FACE_IN[index], z: Z }));
        return fake;
      });
      this.unstableTicks = UNSTABLE_INTERVAL - 1;
    });
  }

  /** Wiki: three successful hits from players (one more per extra player) and he moves. */
  finalHit(hits) {
    this.swapHits += hits;
    if (this.swapHits < 2 + this.teamSize) return;
    this.swapHits = 0;
    const { Animation } = Shared.core();
    const akkha = this.akkha;
    const next = Shared.randomOf(this.fakes.map((fake, index) => (fake ? index : -1)).filter((index) => index !== -1));
    if (next === undefined) return;
    akkha.performAnimation(new Animation(ANIMATION.VANISH));
    // The shadow he swaps with vanishes with him.
    this.fakes[next].performAnimation(new Animation(ANIMATION.VANISH));
    akkha.setUntargetable(true);
    this.later(1, () => {
      // He is dying: the swap belongs to a fight that is still on.
      if (this.isCompleted() || this.dying) return;
      const fake = this.fakes[next];
      // Neither blinks out of view on the swap: live telejumps both.
      fake?.telejump(Shared.loc({ ...SHADOW_TILES[this.realTile], z: Z }));
      this.fakes[this.realTile] = fake;
      this.fakes[next] = null;
      this.realTile = next;
      akkha.telejump(Shared.loc({ ...SHADOW_TILES[next], z: Z }));
      akkha.holdFaceTile(Shared.loc({ ...STAND_FACE_IN[next], z: Z }));
      fake?.holdFaceTile(Shared.loc({ ...STAND_FACE_IN[this.fakes.indexOf(fake)], z: Z }));
      akkha.performAnimation(new Animation(ANIMATION.APPEAR));
      fake?.performAnimation(new Animation(ANIMATION.APPEAR));
      akkha.setUntargetable(false);
    });
  }

  /**
   * All fall together a tick after the killing blow, with the orbs; the room closes two ticks after
   * that. The hitpoints stay where the killing blow left them, 0, as live's bar reads (2275).
   */
  finalDeath() {
    if (this.dying) return;
    this.dying = true;
    const { Animation } = Shared.core();
    const akkha = this.akkha;
    this.unstableTicks = -1;
    akkha.setUntargetable(true);
    this.later(1, () => {
      akkha.performAnimation(new Animation(ANIMATION.SHADOW_DEATH));
      for (const fake of this.fakes) fake?.performAnimation(new Animation(ANIMATION.SHADOW_DEATH));
      // Live clears the Attack option and the graphic on each of them.
      akkha.setEnabledOps(0);
      akkha.performGraphic(Shared.gfx(-1));
      for (const fake of this.fakes) {
        fake?.setEnabledOps(0);
        fake?.performGraphic(Shared.gfx(-1));
      }
      for (const orb of this.unstableOrbs) this.despawn(orb);
      this.unstableOrbs.clear();
    });
    this.later(DEATH_TICKS, () => this.complete());
  }

  graphic(id, tile, options = {}) {
    const viewer = this.roomPlayers()[0];
    if (!viewer) return;
    const location = tile.getX ? tile : Shared.loc({ x: tile.x, y: tile.y, z: Z });
    Shared.graphicAt(viewer, id, location, options);
  }
}

function quadrantTiles(quadrant) {
  const tiles = [];
  for (const [x, first, last] of QUADRANT_COLUMNS[quadrant]) {
    for (let y = first; y <= last; y++) tiles.push({ x, y });
  }
  return tiles;
}

/**
 * His melee reach: one tile from his footprint by Chebyshev distance, the corner tiles and the
 * tiles under him included. Live swings at a player diagonal to his footprint (1977, and 19 of 20
 * across 20 recordings) and at one inside it (2031, 9 of 10); the engine's shared-edge rule and
 * its "not the tile underneath" rule both refuse those, so the room decides its own reach.
 */
function withinReach(npc, player) {
  const size = npc.getSize?.() ?? 1;
  const location = npc.getLocation();
  const target = player.getLocation();
  const dx = target.getX() < location.getX() ? location.getX() - target.getX() : Math.max(0, target.getX() - (location.getX() + size - 1));
  const dy = target.getY() < location.getY() ? location.getY() - target.getY() : Math.max(0, target.getY() - (location.getY() + size - 1));
  return Math.max(dx, dy) <= 1;
}

function akkhaRoom(npc) {
  const room = npc?.__toaRoom;
  return room instanceof AkkhaRoom && !room.destroyed ? room : null;
}

// ------------------------------------------------------------------ hooks

function blockHit(hit) {
  for (const part of hit.getHits()) part.setDamage(0);
  hit.updateTotalDamage();
}

/** Live sends the hit reaction on a hitsplat that carries damage and never on a zero (0 of 30 zero-only ticks). */
function dealsDamage(hit) {
  return hit.getHits().reduce((sum, part) => sum + part.getDamage(), 0) > 0;
}

/** Whether a hit of this style from this attacker does nothing to him now. */
function akkhaBlocks(room, type, fromPlayer) {
  const { CombatType } = Shared.core();
  // Wiki: Protect from Magic and Missiles at once: melee only, and thralls don't count.
  if (room.standing) return type !== CombatType.MELEE;
  return (fromPlayer && type === prayedType(room)) || room.isImmune();
}

function prayedType(room) {
  const { CombatType } = Shared.core();
  return { melee: CombatType.MELEE, ranged: CombatType.RANGED, magic: CombatType.MAGIC }[room.style];
}

/**
 * onNpcImmune: a hit rolled at him or a shadow while immune is a 0 that pays no damage XP (192 "currently immune"
 * ticks in 14, 844, 1751, 1753, 1759, 1852, 3280, 3429, 3431 and 930108).
 */
function immune(event) {
  const { npc, combatType, attacker } = event;
  const room = akkhaRoom(npc);
  if (!room) return;
  const player = attacker?.isPlayer?.() ? attacker.getAsPlayer() : null;
  const told = player && !event.hit.isStatusDamage?.();
  if (npc.__toaAkkha) {
    const shaded = !room.standing && (room.isImmune() || (player && room.thresholdReached()));
    if (!shaded && !akkhaBlocks(room, combatType, !!player)) return;
    // What is left is his prayer: a league's prayer penetration lets its share through, with XP for it.
    if (!shaded && player && PrayerPenetration.atRoll(Shared.api(), npc, event.hit, combatType)) return;
    event.immune = true;
    if (told && shaded) room.sayImmune(player);
  } else if (npc.__toaShadow?.immune) {
    event.immune = true;
    if (told) player.sendMessage(`${Shared.highlight("mag")}This shadow is currently immune to your attacks.</col>`);
  } else if (npc.__toaFake) {
    event.immune = true;
  }
}

/** What a hit still being rolled has left above the threshold. */
const rollRoom = new WeakMap();

/**
 * "combat:hit-finalize": a roll is no more than the hitpoints he has above the next threshold as the attack is made, and
 * XP is paid for that: 1751 swings with 25, 31, 4 and 47 left and is paid for exactly those (937, 1016, 1105, 1165), as
 * are 3280, 3429, 3431, 1753, 1757 and 1759, and no swing in them pays for more.
 */
function capRoll({ target, hit, damage }) {
  if (!target?.__toaAkkha || hit.getBlockedDamage?.() !== undefined) return;
  const room = akkhaRoom(target);
  if (room?.akkha !== target || room.standing) return;
  const left = rollRoom.get(hit) ?? room.aboveThreshold();
  if (left === undefined) return;
  damage.capTo(left);
  rollRoom.set(hit, left - damage.getDamage());
}

/** Player -> what the hits of their attack this tick have left above the threshold. */
const attackRoom = new WeakMap();

/**
 * "combat:hit-queued": the same cap on the final damage, just before its XP, and once for all of a player's hits on him in a
 * tick: a scythe's three, a dark bow's two and a special that sets its own damage share what he had left. Other players'
 * attacks keep their own room. That the hits of one attack share it is ours: no recording has one crossing a threshold.
 */
function capAttack({ player, target, hit }) {
  if (!target?.__toaAkkha || hit.getBlockedDamage?.() !== undefined) return;
  const room = akkhaRoom(target);
  if (room?.akkha !== target || room.standing) return;
  const now = Shared.cycle();
  let mine = attackRoom.get(player);
  if (mine?.at !== now || mine.target !== target) {
    mine = { at: now, target, left: room.aboveThreshold() };
    attackRoom.set(player, mine);
  }
  if (mine.left === undefined) return;
  for (const part of hit.getHits()) {
    part.capTo(mine.left);
    mine.left -= part.getDamage();
  }
  hit.updateTotalDamage();
}

/**
 * "combat:damage-apply": a thrall's hit skips the hit hooks and stops at the threshold too. In 1759, 930108 and 1838 none of
 * 23 crossings goes past it, and a thrall's hit landing on the crossing tick is a 0 (1759 at 1493 and 10042, 930108 at 1924).
 * A shielded shadow takes nothing from anything, also from a hit that was on its way when it was shielded.
 */
function damageLands({ target, hit }) {
  if (target?.__toaShadow?.immune) {
    hit.setDamage(0);
    return;
  }
  if (!target?.__toaAkkha || hit.getOrigin?.() !== "thrall") return;
  const room = akkhaRoom(target);
  if (room?.akkha !== target || room.standing) return;
  if (room.thresholdReached()) hit.setDamage(0);
  else hit.capTo(room.aboveThreshold() ?? Infinity);
}

/** "magic:thrall-attack": a thrall's hit skips the hit hooks, and does nothing to him in a shaded quadrant or to a shielded shadow either. */
function thrallAttack(event) {
  if (event.target?.__toaShadow?.immune) {
    event.cancelled = true;
    return;
  }
  const room = event.target?.__toaAkkha ? akkhaRoom(event.target) : null;
  if (room && !room.standing && room.isImmune()) event.cancelled = true;
}

/** Immunities: the style he prays against, a shaded quadrant, immune shadows, the final stand. */
function filterDamage(event) {
  const npc = event.npc;
  const room = akkhaRoom(npc);
  if (!room) return;
  const { CombatType } = Shared.core();
  const type = event.hit.getCombatType?.();
  const attacker = event.hit.getAttacker?.();
  const fromPlayer = attacker?.isPlayer?.() === true;
  if (npc.__toaAkkha) {
    if (room.standing) {
      // Wiki: Protect from Magic and Missiles at once: melee only, and thralls don't count.
      if (type !== CombatType.MELEE && !PrayerPenetration.cut(Shared.api(), npc, event.hit)) blockHit(event.hit);
      else if (fromPlayer) {
        const landed = event.hit.getHits().filter((part) => part.getDamage() > 0).length;
        const total = event.hit.getHits().reduce((sum, part) => sum + part.getDamage(), 0);
        // The killing blow is not one of the hits that move him: live's kill (2275) plays no
        // vanish and makes no hop, so a hit that reaches his remaining hitpoints does not count.
        if (landed > 0 && total < npc.getHitpoints()) room.finalHit(landed);
      }
      if (dealsDamage(event.hit)) room.hitReaction(npc);
      return;
    }
    // Ours: a hit prayer penetration lets through is no wrong style, as at the Judge of Yama.
    const stopped = type === prayedType(room) && fromPlayer && !PrayerPenetration.cut(Shared.api(), npc, event.hit);
    // A hit that lands with or right after the crossing one is a 0 (3280 pays for 6 at 5822 and shows a 0 at 5824).
    if (stopped || room.isImmune() || room.thresholdReached()) {
      if (stopped) room.failPerfect(`${Shared.displayName(attacker)} hit Akkha with the wrong style.`);
      blockHit(event.hit);
    } else {
      // Live stops the hit that crosses a threshold exactly on the floor and discards the excess.
      room.clampToFloor(event.hit);
    }
  } else if (npc.__toaShadow) {
    if (npc.__toaShadow.immune) blockHit(event.hit);
  } else if (npc.__toaFake) {
    blockHit(event.hit);
  } else {
    return;
  }
  // toa_akkha_defend_01, an area sound of range 10 at his feet, once per hitsplat on him or a shadow, and
  // not on a hit that was blocked or clamped to nothing.
  if (dealsDamage(event.hit)) room.hitReaction(npc);
}

function akkhaDowned(event) {
  const npc = event.npc;
  const room = akkhaRoom(npc);
  if (!room) return;
  if (npc.__toaAkkha) {
    event.preventDeath = true;
    // The room owns the fall: falling is the transition writing 0 hitpoints, and a hit while the bar
    // reads 0 is not the killing blow until the 20% restore has landed. Nothing can land there today
    // (0 hitpoints or untargetable, CombatFactory.ts:1186-1192), so the standReady gate is a
    // defensive invariant rather than a path the room can take.
    if (!room.falling) {
      if (room.standing) {
        if (room.standReady) room.finalDeath();
      } else {
        room.finalStand();
      }
    }
  } else if (npc.__toaShadow) {
    room.shadowDied(npc.__toaShadow.index);
  }
}

/** Ice slows the frozen player's attacks by a tick. */
function iceSlows(event) {
  const player = event.player;
  if (player?.__toaIcedUntil && Shared.cycle() < player.__toaIcedUntil) {
    const combat = player.getCombat();
    combat.setAttackDelay?.((combat.getAttackDelay?.() ?? 0) + 1);
  }
}

/** Actual combat forms; cinematic actors and projectile/scenery helpers stay excluded. */
function describeEncounters({ npcIds }) {
  const N = Shared.core().NpcIdentifiers;
  for (const id of [N.AKKHA, N.AKKHA_2, N.AKKHA_3, N.AKKHA_4, N.AKKHA_5, N.AKKHA_6, N.AKKHA_7, N.AKKHAS_SHADOW]) npcIds.add(id);
}

module.exports = Object.assign(registerAkkha, { QUADRANT_BASE, QUADRANT_LIGHTS, SHADOW_TILES, ANIMATION, DETONATION_FUSE });

function registerAkkha(api) {
  Shared.bind(api);
  api.onCustomEvent("bestiary:encounters", describeEncounters);
  Raid.registerRoom("HET_BOSS", AkkhaRoom);
  const N = Shared.core().NpcIdentifiers;
  api.onNpcImmune([N.AKKHA, N.AKKHA_2, N.AKKHA_3, N.AKKHA_4, N.AKKHA_5, N.AKKHA_6, N.AKKHA_7, N.AKKHAS_SHADOW, N.AKKHAS_SHADOW_2], immune);
  api.onCustomEvent("magic:thrall-attack", thrallAttack);
  api.onCustomEvent("combat:hit-finalize", capRoll);
  api.onCustomEvent("combat:hit-queued", capAttack);
  api.onCustomEvent("combat:damage-apply", damageLands);
  api.onNpcHitModify(filterDamage);
  api.onNpcBeforeDeath(akkhaDowned);
  api.onPlayerDealtDamage(iceSlows);
  registerAkkhaCombat(api);
}

function registerAkkhaCombat(api) {
  const { CombatMethod, CombatType, NpcIdentifiers } = api.core;
  const TYPES = { melee: CombatType.MELEE, ranged: CombatType.RANGED, magic: CombatType.MAGIC };

  class AkkhaCombatMethod extends CombatMethod {
    type() {
      return TYPES.melee;
    }

    attackSpeed() {
      return ATTACK_SPEED;
    }

    /**
     * Melee is given two tiles so the engine's own reach no longer decides: its shared-edge rule
     * refuses the corner tile and its overlap rule the tile under him, and the room's reach
     * (withinReach) allows both. What actually holds him to one tile of the player is canAttack.
     */
    attackDistance(npc) {
      return akkhaRoom(npc)?.style === "melee" ? 2 : 10;
    }

    /**
     * The engine asks this after his step and before the players move. Live's Akkha decides before
     * he moves: 0 of 1,399 auto-attacks in 20 recordings are on a step tick, and a tick he swings
     * he does not move, so a player who steps off his old tile is never hit. A refusal is a
     * transient denial (Combat.ts:1333-1336, 1393-1397): the target is kept and the next tick's
     * pre-movement check re-tests reach against the player's new tile.
     */
    canAttack(npc, target) {
      const room = akkhaRoom(npc);
      if (!room || !room.isStarted() || room.standing || room.memory.length > 0) return false;
      if (npc.getMovementQueue?.().steppedThisWorldCycle()) return false;
      return room.style !== "melee" || (!!target && withinReach(npc, target));
    }

    start(npc, target) {
      akkhaRoom(npc)?.attack(target);
    }

    hits() {
      return [];
    }
  }

  api.registerNpcCombatMethodProvider([NpcIdentifiers.AKKHA, NpcIdentifiers.AKKHA_2, NpcIdentifiers.AKKHA_3, NpcIdentifiers.AKKHA_4,
    NpcIdentifiers.AKKHA_5, NpcIdentifiers.AKKHA_6, NpcIdentifiers.AKKHA_7], AkkhaCombatMethod, { singleton: false });
}

module.exports._test = { AkkhaRoom, filterDamage, akkhaDowned };
