/**
 * The Temple of Light's light: where each beam goes and in what colour, from what stands in every Pillar of Light.
 * No player here; LightPuzzle.MourningsEndPartII.js keeps the state and sends the result.
 *
 * The passages are the cache's own varbits: mourning_light_temple_<floor>_<pillar>_<pillar> (or _<side> where the beam
 * runs into a wall or a light door) on each floor, mourning_light_temple_<floor>_<pillar>_up between floors,
 * mourning_pillar_light_cross_<floor>_<pillar> where a beam crosses a broken pillar, and mourning_door_<door> for the
 * light doors. A pillar is <floor>_<index> (floors 1-3 are planes 0-2); "b" is the central pillar, "d" the final one.
 * Light enters 2_9 from below, white, out of the crystal dispenser: an empty 2_9 sends it up into the roof. Pillars
 * with no mirror or crystal in them let light straight through; the pillar at 2_10 has a green crystal fused into it
 * and 3_2 a magenta one. A fractured crystal splits a beam travelling along one level axis into straight on and both
 * sides, and stops a beam travelling along the other: crystal 6646 (the "horizontal" one) splits north-south light,
 * crystal 6647 (the "vertical" one) east-west light. The final pillar joins the beams from its east, north and south
 * sides by the same stronger-part rule a crystal uses: the 1_d_west beam shows the colour they make together, a lone
 * white arm lights nothing, and only all three, making white, open the altar door. The roof shows no light: the top
 * floor's _up beams and those of the broken pillars on the middle floor (2_1, 2_12, 2_13, 2_14) are never lit, though
 * the light still runs on through them.
 *
 * Sources: rsprox_transcripts/243/960001.txt (normal world, revision 243; values as quoted in review of PR #10641,
 * transcript not available to us): an empty 2_9 lights 2_9_up (tick 697) and picture 5 turns it north (tick 1105);
 * in 1_6, where the final setting brings the light west from 1_7, crystal 6646 stops it and 6647 splits it (ticks
 * 3844-3860); door_2_4_west opens while door_2_4_south stays shut (tick 1702); 1_d_west (arms 3_5_west south,
 * 3_10_west north, 1_b_west east): north white alone 0 (ticks 3498-3511), north green alone 3 (4089), south white or
 * cyan with north green 3 (4138, 4150, 4163), south blue with north green 4 (4167, 4648), and with red from the east 7
 * (4281); the only _up beams lit over the whole recording are floor 1's and 2_3, 2_6, 2_7, 2_8, 2_9, 2_10, 2_15 and
 * 2_16; cross_3_4 shows white from 3_16 north (tick 3545) and cross_3_14 green from 3_10 south (4085, 4087). Quest
 * Helper puts 6646 in 3_11 and 1_11, where the light comes from the north. The
 * cache (beam loc placements and their varbits, the doors' closed locs showing their colours, the pillar varbits'
 * colour order 1 red, 2 yellow, 3 green, 4 cyan, 5 blue, 6 magenta, 7 white), the Quest Helper guide's pillar
 * conditions, and the Wiki guide's chest solutions (which colours arrive where, and that the final pillar takes a
 * white beam into the black door). A light door opens when the beam that reaches it has the complementary colour
 * (Wiki, Light door: red/cyan, green/magenta, blue/yellow, white/black).
 *
 * Recorded (as above): Rotate goes up through the pictures, 1 to 6 and round, leaving out the ones a pillar does not
 * offer (2_6 1-2-3-4, ticks 1153-3433; 2_15 3-4-5-6-1, ticks 1186-1194), and a few pillars leave out pictures their
 * passages would allow (3_3 no 2, tick 1775; 3_1 no 4 or 5, 1870 and 2181; 3_13 no 3 or 4, 2233; 3_16 no 3, 3546; 3_8
 * no 4 or 6, 4222 and 4225; 1_1 no 2, 1992 and 2044; 3_12 only 4, 4104). A fractured crystal fits 1_6, 1_10, 1_11, 1_14
 * and 3_11 (1_10 at tick 3931) and not 1_3 (3884), 1_7 or 1_12.
 *
 * Ours: what a fractured crystal does with a beam that enters it between floors (it lets it straight through, as in
 * Song of the Elves' library), that the pillars no recording tries refuse a fractured crystal, and the colour a beam
 * keeps when two colours meet at a crossing (the stronger axis's).
 * No beam reaches the south door of the magenta chest room (2_4_south): no beam loc in the cache runs to it, and the
 * recording keeps it shut while the room's west door opens.
 */
const COLOURS = Object.freeze({ red: 1, yellow: 2, green: 3, cyan: 4, blue: 5, magenta: 6, white: 7 });
const NAME_OF = Object.freeze(Object.fromEntries(Object.entries(COLOURS).map(([name, code]) => [code, name])));
const RGB = { 1: [1, 0, 0], 2: [1, 1, 0], 3: [0, 1, 0], 4: [0, 1, 1], 5: [0, 0, 1], 6: [1, 0, 1], 7: [1, 1, 1] };
const COMPLEMENT = { red: "cyan", cyan: "red", green: "magenta", magenta: "green", blue: "yellow", yellow: "blue", white: "black", black: "white" };
const OPPOSITE = { north: "south", south: "north", east: "west", west: "east", up: "down", down: "up" };
const LEVEL = ["north", "east", "south", "west"];

/** The six mirror pictures of interface 635 (lighttemple_pillar), as in Song of the Elves' library: the sides each joins. */
const MIRRORS = {
  1: [["north", "east"], ["south", "west"]], 2: [["north", "west"], ["south", "east"]],
  3: [["south", "down"], ["north", "up"]], 4: [["west", "down"], ["east", "up"]],
  5: [["south", "up"], ["north", "down"]], 6: [["west", "up"], ["east", "down"]],
};
const ROTATION = [1, 2, 3, 4, 5, 6];
/** Pictures a pillar's passages would allow but the recording never offers there (see the header). */
const NOT_OFFERED = { "3_3": [2], "3_1": [4, 5], "3_13": [3, 4], "3_16": [3], "3_8": [4, 6], "1_1": [2], "3_12": [6] };
/** The pillars a fractured crystal fits (see the header). */
const FRACTURED_FITS = new Set(["1_6", "1_10", "1_11", "1_14", "3_11"]);

/** Where light enters the temple: 2_9, from the crystal dispenser below it. */
const SOURCE = { pillar: "2_9", heading: "up", colour: COLOURS.white };

/** Crystals fused into their pillars for good (Wiki chest solutions: white goes green at 2_10, cyan goes blue and yellow goes red at 3_2). */
const FUSED = { "2_10": "green", "3_2": "magenta" };

/** The mirrors already standing in their pillars, and the picture each starts with: 1_1 and 1_13 let light through their doors, 1_b east through its door. */
const PREPLACED = { "1_1": 4, "1_13": 3, "1_b": 4 };

/** Every pillar's tile, from the cache's placements. */
const TILES = {
  "1_1": [1860, 4665, 0], "1_3": [1898, 4665, 0], "1_6": [1898, 4650, 0], "1_7": [1909, 4650, 0],
  "1_10": [1887, 4628, 0], "1_11": [1898, 4628, 0], "1_12": [1909, 4628, 0], "1_13": [1860, 4613, 0],
  "1_14": [1887, 4613, 0], "1_16": [1915, 4613, 0], "1_b": [1881, 4639, 0],
  "2_2": [1887, 4665, 1], "2_3": [1898, 4665, 1], "2_5": [1887, 4650, 1], "2_6": [1898, 4650, 1],
  "2_7": [1909, 4650, 1], "2_9": [1909, 4639, 1], "2_10": [1887, 4628, 1], "2_11": [1898, 4628, 1],
  "2_15": [1898, 4613, 1], "2_16": [1915, 4613, 1],
  "3_1": [1860, 4665, 2], "3_2": [1887, 4665, 2], "3_3": [1898, 4665, 2], "3_5": [1887, 4650, 2],
  "3_6": [1898, 4650, 2], "3_8": [1860, 4639, 2], "3_10": [1887, 4628, 2], "3_11": [1898, 4628, 2],
  "3_12": [1909, 4628, 2], "3_13": [1860, 4613, 2], "3_15": [1898, 4613, 2], "3_16": [1915, 4613, 2],
  "1_d": [1869, 4639, 0],
};
/** The broken pillar spots a beam crosses, with their tiles. */
const CROSS_TILES = {
  "1_2": [1887, 4665, 0], "1_5": [1887, 4650, 0], "1_15": [1898, 4613, 0],
  "2_1": [1860, 4665, 1], "2_12": [1909, 4628, 1], "2_13": [1860, 4613, 1], "2_14": [1887, 4613, 1],
  "2_8": [1860, 4639, 1],
  "3_4": [1915, 4665, 2], "3_7": [1909, 4650, 2], "3_14": [1887, 4613, 2],
};
/** The three Pillar of Light locs on the top floor that light turns at by itself (the shafts down to the final pillar). */
const TURNING_TILES = [[1869, 4628, 2], [1881, 4639, 2], [1869, 4650, 2]];

/**
 * Level passages as [pillar, side, beam name, other pillar or null, other side]
 * (`null` where the beam ends at a wall or a light door). The beam's varbit is shared by both ends.
 */
const LEVEL_PASSAGES = [
  // Floor 1
  ["1_1", "east", "1_1_east", null], ["1_1", "south", "1_1_south", null],
  ["1_3", "west", "1_3_west", "1_2", "east"], ["1_2", "west", "1_3_west", null],
  ["1_3", "east", "1_3_east", null], ["1_3", "south", "1_3_6", "1_6", "north"],
  ["1_6", "west", "1_6_west", "1_5", "east"], ["1_5", "west", "1_6_west", null],
  ["1_6", "east", "1_6_7", "1_7", "west"], ["1_6", "south", "1_6_11", "1_11", "north"],
  ["1_10", "east", "1_10_11", "1_11", "west"], ["1_10", "south", "1_10_14", "1_14", "north"],
  ["1_11", "east", "1_11_12", "1_12", "west"], ["1_11", "south", "1_11_south", "1_15", "north"],
  ["1_15", "south", "1_11_south", null],
  ["1_13", "north", "1_13_north", null], ["1_13", "east", "1_13_east", null],
  ["1_14", "east", "1_14_east", "1_15", "west"], ["1_15", "east", "1_14_east", null],
  ["1_14", "west", "1_14_west", null],
  ["1_16", "north", "1_16_north", null], ["1_16", "west", "1_16_west", null],
  ["1_b", "east", "1_b_east", null], ["1_b", "west", "1_b_west", "1_d", "east"],
  // Floor 2
  ["2_2", "west", "2_2_west", "2_1", "east"], ["2_1", "west", "2_2_west", null],
  ["2_2", "east", "2_2_3", "2_3", "west"], ["2_2", "south", "2_2_5", "2_5", "north"],
  ["2_3", "east", "2_3_east", null], ["2_3", "south", "2_3_south", null],
  ["2_5", "east", "2_5_6", "2_6", "west"],
  ["2_6", "north", "2_6_north", null], ["2_6", "east", "2_6_7", "2_7", "west"],
  ["2_6", "south", "2_6_11", "2_11", "north"],
  ["2_7", "south", "2_7_9", "2_9", "north"], ["2_9", "south", "2_9_south", null],
  ["2_10", "east", "2_10_11", "2_11", "west"],
  ["2_11", "east", "2_11_east", "2_12", "west"], ["2_12", "east", "2_11_east", null],
  ["2_11", "south", "2_11_15", "2_15", "north"],
  ["2_15", "east", "2_15_east", null],
  ["2_15", "west", "2_15_west", "2_14", "east"], ["2_14", "west", "2_15_west", "2_13", "east"],
  ["2_13", "west", "2_15_west", null],
  ["2_16", "north", "2_16_north", null], ["2_16", "west", "2_16_west", null],
  // Floor 3
  ["3_1", "east", "3_1_2", "3_2", "west"], ["3_1", "south", "3_1_8", "3_8", "north"],
  ["3_2", "east", "3_2_3", "3_3", "west"], ["3_2", "south", "3_2_5", "3_5", "north"],
  ["3_3", "east", "3_3_east", "3_4", "west"], ["3_4", "east", "3_3_east", null],
  ["3_3", "south", "3_3_south", null],
  ["3_5", "east", "3_5_6", "3_6", "west"],
  ["3_6", "north", "3_6_north", null], ["3_6", "east", "3_6_east", "3_7", "west"], ["3_7", "east", "3_6_east", null],
  ["3_6", "south", "3_6_11", "3_11", "north"],
  ["3_8", "south", "3_8_13", "3_13", "north"],
  ["3_10", "east", "3_10_11", "3_11", "west"], ["3_10", "south", "3_10_south", null],
  ["3_11", "east", "3_11_12", "3_12", "west"], ["3_11", "south", "3_11_15", "3_15", "north"],
  ["3_13", "east", "3_13_15", "3_14", "west"], ["3_14", "east", "3_13_15", "3_15", "west"],
  ["3_15", "east", "3_15_16", "3_16", "west"], ["3_16", "north", "3_16_north", null],
];
/** The shafts: 3_5 west and 3_10 west run down their shafts into the final pillar's south and north sides; 3_8 east drops to 1_b. */
const SPECIAL_PASSAGES = [
  ["3_5", "west", "3_5_west", "1_d", "south"],
  ["3_10", "west", "3_10_west", "1_d", "north"],
  ["3_8", "east", "3_8_east", "1_b", "down"],
];
/** Between-floor links: [lower pillar, upper pillar, the _up varbit's name]. The top floor's links run out at the roof. */
const LINKS = [
  ["1_1", "2_1", "1_1_up"], ["1_2", "2_2", "1_2_up"], ["1_3", "2_3", "1_3_up"], ["1_5", "2_5", "1_5_up"],
  ["1_6", "2_6", "1_6_up"], ["1_7", "2_7", "1_7_up"], ["1_10", "2_10", "1_10_up"], ["1_11", "2_11", "1_11_up"],
  ["1_12", "2_12", "1_12_up"], ["1_13", "2_13", "1_13_up"], ["1_14", "2_14", "1_14_up"], ["1_15", "2_15", "1_15_up"],
  ["1_16", "2_16", "1_16_up"],
  ["2_1", "3_1", "2_1_up"], ["2_2", "3_2", "2_2_up"], ["2_3", "3_3", "2_3_up"], ["2_5", "3_5", "2_5_up"],
  ["2_6", "3_6", "2_6_up"], ["2_7", "3_7", "2_7_up"], ["2_8", "3_8", "2_8_up"], ["2_9", null, "2_9_up"],
  ["2_10", "3_10", "2_10_up"], ["2_11", "3_11", "2_11_up"], ["2_12", "3_12", "2_12_up"], ["2_13", "3_13", "2_13_up"],
  ["2_14", "3_14", "2_14_up"], ["2_15", "3_15", "2_15_up"], ["2_16", "3_16", "2_16_up"],
  ["3_1", null, "3_1_up"], ["3_2", null, "3_2_up"], ["3_3", null, "3_3_up"], ["3_5", null, "3_5_up"],
  ["3_6", null, "3_6_up"], ["3_7", null, "3_7_up"], ["3_8", null, "3_8_up"], ["3_10", null, "3_10_up"],
  ["3_11", null, "3_11_up"], ["3_12", null, "3_12_up"], ["3_13", null, "3_13_up"], ["3_14", null, "3_14_up"],
  ["3_15", null, "3_15_up"], ["3_16", null, "3_16_up"],
];
/** What a crossing shows, by the beams that pass through it: [varbit name, east-west beam, north-south beam, vertical beam(s)]. */
const CROSSES = {
  "1_2": ["cross_1_2", "1_3_west", null, ["1_2_up"]],
  "1_5": ["cross_1_5", "1_6_west", null, ["1_5_up"]],
  "1_15": ["cross_1_15", "1_14_east", "1_11_south", ["1_15_up"]],
  "2_1": ["cross_2_1", "2_2_west", null, ["2_1_up"]],
  "2_12": ["cross_2_12", "2_11_east", null, ["2_12_up"]],
  "2_13": ["cross_2_13", "2_15_west", null, ["2_13_up"]],
  "2_14": ["cross_2_14", "2_15_west", null, ["2_14_up"]],
  "3_4": ["cross_3_4", "3_3_east", "3_16_north", []],
  "3_7": ["cross_3_7", "3_6_east", null, ["2_7_up", "3_7_up"]],
  "3_14": ["cross_3_14", "3_13_15", "3_10_south", ["2_14_up", "3_14_up"]],
};
/** The light doors: their varbit, the colour the closed loc shows (cache), and the beams that reach them. */
const DOORS = [
  ["door_1_1_south", "yellow", ["1_1_south"]],
  ["door_1_1_east", "yellow", ["1_1_east", "1_3_west"]],
  ["door_1_13_north", "cyan", ["1_13_north"]],
  ["door_1_13_east", "cyan", ["1_13_east", "1_14_west"]],
  ["door_1_16_north", "yellow", ["1_16_north"]],
  ["door_1_16_west", "magenta", ["1_16_west", "1_14_east"]],
  ["door_1_b", "cyan", ["1_b_east"]],
  ["door_1_c", "black", []], // opened by the final pillar's white, not by any one beam's colour
  ["door_2_4_west", "magenta", ["2_3_east"]],
  ["door_2_4_south", "magenta", []],
  ["door_2_16_north", "blue", ["2_16_north"]],
  ["door_2_16_west", "blue", ["2_16_west", "2_15_east"]],
];

/** The colour light makes together, by what the parts have most of once their shared part is taken out: a crystal's on a beam, the final pillar's arms. */
function combine(...colours) {
  const sum = colours.map((colour) => RGB[colour]).reduce((total, rgb) => total.map((part, index) => part + rgb[index]));
  const low = Math.min(...sum), high = Math.max(...sum);
  const parts = sum.map((part) => (part === high || high === low ? 1 : 0)).join();
  return Number(Object.keys(RGB).find((colour) => RGB[colour].join() === parts));
}
const mix = (light, crystal) => combine(light, COLOURS[crystal]);
/** The _up beams never drawn: the roof's, and the middle floor's broken pillars'. */
const UNDRAWN_UP = new Set([...LINKS.filter(([lower]) => lower.startsWith("3_")).map(([, , short]) => short),
  "2_1_up", "2_12_up", "2_13_up", "2_14_up"]);

/** @param varbitNames the cache's varbit names by id (CacheDefinitions.getVarbitNames) */
module.exports = function createLightBeams(varbitNames) {
  const idByName = new Map([...varbitNames].map(([id, name]) => [name, id]));
  const beamId = (short) => idByName.get(`mourning_light_temple_${short}`);
  const doorId = (short) => idByName.get(`mourning_${short}`);
  const crossId = (short) => idByName.get(`mourning_pillar_light_${short}`);

  const passages = new Map();
  const allVarbits = new Set();
  const join = (pillar, side, short, to, toSide, heading) => {
    if (!passages.has(pillar)) passages.set(pillar, {});
    passages.get(pillar)[side] = { varbit: beamId(short), to, heading };
    allVarbits.add(beamId(short));
    if (to && toSide) {
      if (!passages.has(to)) passages.set(to, {});
      passages.get(to)[toSide] = { varbit: beamId(short), to: pillar };
      allVarbits.add(beamId(short));
    }
  };
  for (const [pillar, side, short, to, toSide] of LEVEL_PASSAGES) join(pillar, side, short, to, toSide);
  for (const [pillar, side, short, to, entered] of SPECIAL_PASSAGES) {
    if (to === "1_d") {
      join(pillar, side, short, to, null);
      passages.get(pillar)[side].entered = entered;
    } else join(pillar, side, short, to, entered, "down");
  }
  for (const [lower, upper, short] of LINKS) {
    const undrawn = UNDRAWN_UP.has(short);
    if (!passages.has(lower)) passages.set(lower, {});
    passages.get(lower).up = { varbit: beamId(short), to: upper, undrawn };
    allVarbits.add(beamId(short));
    if (upper) {
      if (!passages.has(upper)) passages.set(upper, {});
      passages.get(upper).down = { varbit: beamId(short), to: lower, undrawn };
    }
  }
  // Every varbit a trace can light, known before any trace runs: the clear-list must cover the final beam, the
  // crossings and the doors too, or a reset leaves them lit on the client.
  allVarbits.add(beamId("1_d_west"));
  for (const [cross] of Object.values(CROSSES)) allVarbits.add(crossId(cross));
  for (const [short] of DOORS) allVarbits.add(doorId(short));
  const sidesOf = (pillar) => passages.get(pillar) ?? {};

  /** The mirror pictures a pillar offers, in the order Rotate goes through them. */
  function facings(pillar) {
    const sides = sidesOf(pillar);
    const open = (side) => side in sides || (pillar === SOURCE.pillar && side === OPPOSITE[SOURCE.heading]);
    const offered = ROTATION.filter((facing) => MIRRORS[facing].some((pair) => pair.every(open))
      && !NOT_OFFERED[pillar]?.includes(facing));
    return offered.length ? offered : [1];
  }

  const placeable = (pillar) => !!pillar && pillar !== "1_d" && pillar !== "3_a"
    && !(pillar in FUSED) && !(pillar in PREPLACED) && !(pillar in CROSS_TILES) && passages.has(pillar);

  /** The pillar on a tile, or null. */
  function pillarAt(x, y, z) {
    for (const [pillar, tile] of Object.entries(TILES)) if (tile.join() === [x, y, z].join()) return pillar;
    if (TURNING_TILES.some((tile) => tile.join() === [x, y, z].join())) return "3_a";
    return null;
  }

  /** The headings light leaves a pillar on, after what stands in it. */
  function leaving(heading, content) {
    if (typeof content === "number") {
      const side = OPPOSITE[heading];
      const pair = MIRRORS[content]?.find((sides) => sides.includes(side));
      return pair ? [pair[0] === side ? pair[1] : pair[0]] : [];
    }
    if (typeof content === "string" && content.startsWith("fractured") && LEVEL.includes(heading)) {
      const eastWest = heading === "east" || heading === "west";
      if (eastWest !== (content === "fractured_v")) return [];
      const at = LEVEL.indexOf(heading);
      return [heading, LEVEL[(at + 3) % 4], LEVEL[(at + 1) % 4]];
    }
    return [heading];
  }

  /**
   * The beams for `contents` (pillar -> mirror picture 1-6, crystal name, or nothing): every lit beam, the doors'
   * state, and whether the final pillar lit the altar door. `contents` may omit the pre-placed mirrors and the fused
   * crystals; those stand as the temple has them.
   */
  function trace(contents) {
    const lit = [], litColour = {}, seen = new Set(), arrivals = {};

    function light(pillar, side, colour) {
      const passage = sidesOf(pillar)[side];
      if (!passage) return;
      if (!passage.undrawn) lit.push({ varbit: passage.varbit, value: colour });
      litColour[passage.varbit] = colour;
      if (passage.to) reach(passage.to, passage.heading ?? side, colour, pillar, passage);
    }

    function reach(pillar, heading, colour, from, passage) {
      const key = `${pillar} ${heading} ${colour}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (pillar === "1_d") {
        const side = passage?.entered ?? OPPOSITE[heading];
        if (!(side in arrivals)) arrivals[side] = colour;
        return;
      }
      const content = FUSED[pillar] ?? contents[pillar] ?? PREPLACED[pillar];
      const next = typeof content === "string" && !content.startsWith("fractured") ? mix(colour, content) : colour;
      for (const side of leaving(heading, content)) light(pillar, side, next);
    }

    reach(SOURCE.pillar, SOURCE.heading, SOURCE.colour, null, null);

    let solved = false;
    const arms = ["east", "north", "south"].filter((side) => arrivals[side] !== undefined);
    const colour = arms.length ? combine(...arms.map((side) => arrivals[side])) : 0;
    if (colour && (colour !== COLOURS.white || arms.length === 3)) {
      lit.push({ varbit: beamId("1_d_west"), value: colour });
      litColour[beamId("1_d_west")] = colour;
      solved = arms.length === 3 && colour === COLOURS.white;
    }

    for (const [pillar, [cross, ew, ns, verts]] of Object.entries(CROSSES)) {
      const axes = { ew: ew ? litColour[beamId(ew)] : undefined, ns: ns ? litColour[beamId(ns)] : undefined };
      for (const vert of verts) if (litColour[beamId(vert)] !== undefined) axes.vert = litColour[beamId(vert)];
      const present = [axes.ew, axes.ns, axes.vert].filter((colour) => colour !== undefined);
      if (!present.length) continue;
      const primary = axes.ew ?? axes.ns ?? axes.vert;
      const value = present.length > 1 ? 21 + primary
        : axes.ew !== undefined ? 7 + axes.ew
        : axes.ns !== undefined ? axes.ns
        : 14 + axes.vert;
      lit.push({ varbit: crossId(cross), value });
    }

    const doors = DOORS.map(([short, colour, beams]) => {
      const need = COLOURS[COMPLEMENT[colour]];
      const open = short === "door_1_c" ? solved : beams.some((beam) => litColour[beamId(beam)] === need);
      return { varbit: doorId(short), value: open ? 1 : 0 };
    });

    return { beams: lit, doors, solved };
  }

  /** Whether a fractured crystal fits this pillar. */
  const fitsFractured = (pillar) => FRACTURED_FITS.has(pillar);

  return {
    COLOURS, NAME_OF, MIRRORS, FUSED, PREPLACED, TILES,
    trace, facings, placeable, pillarAt, fitsFractured,
    pillars: () => [...passages.keys()],
    varbits: [...allVarbits].filter((id) => id !== undefined),
    doorVarbit: Object.fromEntries(DOORS.map(([short]) => [short, doorId(short)])),
  };
};
