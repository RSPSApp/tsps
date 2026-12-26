/**
 * A Soul's Bane: the ids, stages and rooms its modules share. Tiles, varbits and tracks are those of a live
 * recording of the whole quest (rev 243); the varbit names are the cache's (soulbane_*).
 */

const STAGE = {
  STARTED: 1, RAGE: 2, RAGE_DONE: 3, FEAR: 4, FEAR_DONE: 5, CONFUSION: 6, CONFUSION_DONE: 7,
  HOPELESS: 8, HOPELESS_DONE: 9, TOLNA: 10, TOLNA_HUMAN: 11, RESCUED: 12, COMPLETE: 13,
};

const VARBIT = {
  PROGRESS: 2011,
  FEAR_HOLE: 2012,
  CONFUSION_DOOR: 2014, // 2014-2018: a door goes as each real beast dies
  FEAR_KILLS: 2019,
  HOPE_BRIDGE: 2020,
  HOPE_KILLS: 2021,
  TOLNA_HEAD_DEAD: 2022, // 2022-2024
  TOLNA_SURFACE: 2025,
  LAUNA_GONE: 2026,
  FEAR_LAST_HOLE: 2027,
  RAGE_FLAMES_OUT: 2028,
  RAGE_RACK: 2029,
  FEAR_EXIT_LIT: 2030,
  CONFUSION_FINAL_DOOR: 2031,
  RIFT_ROPE: 2032,
  TOLNA_MET: 2033,
  SIGNS: 2034,
  FEAR_REAPER_UP: 2035,
  RAGE_DAMAGE: 2036,
  CONFUSION_HITS: 2037, // 2037-2040, one per illusion
  HOPE_HITS: 2041,
  RAGE_SPECIAL: 2042,
  CUTSCENE_WATCHED: 2560,
};

const NPC = {
  LAUNA: 1054, LAUNA_YOUNG: 1055, BRANA: 1056, TOLNA_FREED: 1057, TOLNA: 1058, TOLNA_YOUNG: 1059,
  BEAR: 1060, UNICORN: 1061, RAT: 1062, GOBLIN: 1065,
  REAPER: 1066,
  CONFUSION: [1067, 1068, 1069, 1070, 1071], // the first is the real one
  HOPELESS: [1072, 1073, 1074],
  HEADS: [1075, 1076, 1077],
  TRAINING: { UNICORN: 4688, RATS: [4689, 4690], GOBLIN: 4691, BEAR: 4692, REAPER: 4693, CONFUSION: 4694, HOPELESS: 4695 },
};

const PAGE = "A Soul's Bane";
const SURFACE = [3309, 3452, 0];
const SILENCE = 147;

/**
 * Every room plays in a private copy of its map. Tolna's chamber is the cave's upper floor laid out as
 * the copy's ground, so its tiles are level 0 here.
 */
const groundOnly = (chunkX, chunkY, size, plane = 0) => {
  const chunks = [];
  for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) chunks.push([x, y, 0, chunkX + x, chunkY + y, plane]);
  return { sourceChunk: [chunkX, chunkY], layout: { size: [size, size], filler: [chunkX, chunkY, plane], chunks } };
};
const ROOM = {
  rage: { name: "rage", copy: { sourceChunk: [376, 652], size: [4, 4] }, at: [3015, 5244, 0], music: 565 },
  fear: { name: "fear", copy: { sourceChunk: [380, 652], size: [4, 4] }, at: [3054, 5244, 0], music: 602 },
  confusion: { name: "confusion", copy: { sourceChunk: [380, 648], size: [4, 4] }, at: [3060, 5210, 0], music: 600 },
  hope: { name: "hope", copy: { sourceChunk: [384, 648], size: [4, 4] }, at: [3085, 5210, 0], music: 594 },
  bridge: { name: "bridge", copy: { sourceChunk: [376, 648], size: [4, 4] }, at: [3021, 5210, 0], music: 594 },
  tolna: { name: "tolna", copy: groundOnly(370, 649, 5, 1), at: [2971, 5212, 0], back: [2968, 5212, 0], music: 565, multi: true },
  varrock: { name: "varrock", copy: groundOnly(405, 424, 4), at: [3256, 3399, 0], music: SILENCE },
  surface: { name: "surface", copy: groundOnly(412, 427, 4), at: [3310, 3430, 0], music: SILENCE },
};
/** Every room's playable box, in source tiles: one scene moves through all of them. */
const BOUNDS = [
  [3008, 3071, 5184, 5247, 0], [3072, 3103, 5184, 5215, 0], [2960, 2999, 5192, 5231, 0],
  [3240, 3271, 3392, 3423, 0], [3296, 3327, 3416, 3447, 0],
];

/** The room a stage resumes in. */
function roomFor(stage) {
  if (stage <= STAGE.RAGE_DONE) return ROOM.rage;
  if (stage <= STAGE.FEAR_DONE) return ROOM.fear;
  if (stage <= STAGE.CONFUSION_DONE) return ROOM.confusion;
  if (stage === STAGE.HOPELESS) return ROOM.hope;
  if (stage === STAGE.HOPELESS_DONE) return ROOM.bridge;
  return ROOM.tolna;
}

/** Chathead expressions the recording uses. */
const HEAD = { HAPPY: 567, ASKING: 554, ASKING_LONG: 555, SHOCKED: 571, SHOCKED_LONG: 572, NEUTRAL: 588, NEUTRAL_LONG: 589, NEUTRAL_LONGER: 590, PLEADING: 597, SAD: 610 };

module.exports = { STAGE, VARBIT, NPC, PAGE, SURFACE, SILENCE, ROOM, BOUNDS, HEAD, roomFor };
