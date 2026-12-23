/**
 * The Grand Library's light: where each beam goes and in what colour, from what stands in every pillar. No player
 * here; Library.SongOfTheElves.js keeps the state and sends the result.
 *
 * The passages are the cache's own varbit names: sote_light_<pillar>_to_<pillar>, _<side> for a beam that runs into a
 * wall, _to_seal, and sote_pillar_<pillar>_to_<pillar> between floors. A side with no varbit has no passage. Pillars
 * are <floor>_<column>_<row>, and ithell_<column>_<row> for the small grid of the first seal.
 *
 * Recorded (rsprox 236/911323 ticks 5125-7870 and 911324 ticks 57-3658, replayed in
 * tests/library-light-song-of-the-elves.test.cjs): the six sources and their colours, what each mirror picture
 * reflects, the pictures a pillar offers and their order, the colour a crystal gives, the wedged crystals, the
 * fractured crystal on a level beam, and the colours that meet before six of the seals.
 *
 * Ours: a pillar no light can reach takes a mirror with one picture; a fractured crystal lets a beam between floors straight through; a colour mix the recordings do not have
 * follows the rule that fits all those they do; a wrong colour before a seal lights nothing.
 */
const COLOURS = Object.freeze({ white: 1, cyan: 2, blue: 3, magenta: 4, red: 5, yellow: 6, green: 7 });
const RGB = { 1: [1, 1, 1], 2: [0, 1, 1], 3: [0, 0, 1], 4: [1, 0, 1], 5: [1, 0, 0], 6: [1, 1, 0], 7: [0, 1, 0] };
const OPPOSITE = { north: "south", south: "north", east: "west", west: "east", up: "down", down: "up" };
const LEVEL = ["north", "east", "south", "west"];

/** The six mirror pictures of interface 635: the sides each joins, the second pair on the mirror's back. */
const MIRRORS = {
  1: [["north", "east"], ["south", "west"]], 2: [["north", "west"], ["south", "east"]],
  3: [["south", "down"], ["north", "up"]], 4: [["west", "down"], ["east", "up"]],
  5: [["south", "up"], ["north", "down"]], 6: [["west", "up"], ["east", "down"]],
};
const ROTATION = [2, 1, 3, 4, 5, 6];

/** Where light enters the library, in the order live sends the beams. */
const SOURCES = [
  { pillar: "1_c_1", heading: "west", colour: COLOURS.white },
  { pillar: "1_c_3", heading: "west", colour: COLOURS.magenta },
  { pillar: "1_d_4", heading: "north", colour: COLOURS.magenta },
  { pillar: "1_f_4", heading: "north", colour: COLOURS.yellow },
  { pillar: "1_g_3", heading: "east", colour: COLOURS.yellow },
  { pillar: "ithell_a_2", heading: "east", colour: COLOURS.white },
];

/** The black crystals wedged in place, by the colour they work as. */
const WEDGED = { ithell_d_2: "cyan", "0_e_4": "blue", "1_a_1": "green" };

/** The two pillars that turn light from above into the seal of Iorwerth with nothing placed in them (911324 t3502, t3617). */
const TURNING = { "1_h_7": 6, "1_f_7": 4 };

/** The pillars that end a beam at a seal: the colour each side must bring, and the colour that leaves for the seal. */
const SEALS = {
  ithell_f_2: { seal: "ithell" },
  "0_e_1": { seal: "cadarn" },
  "1_b_6": { seal: "crwys", needs: { "1_b_5": "magenta", "1_b_7": "cyan" }, gives: "blue" },
  "0_d_5": { seal: "amlodd", needs: { "0_d_6": "red", "0_c_5": "green" }, gives: "yellow" },
  "2_b_5": { seal: "meilyr", needs: { "2_b_4": "magenta", "2_c_5": "yellow" }, gives: "red" },
  "2_a_3": { seal: "hefin", needs: { "2_a_4": "blue", "2_b_3": "green" }, gives: "cyan" },
  "2_g_4": { seal: "trahaearn", needs: { "2_g_3": "cyan", "2_g_5": "yellow" }, gives: "green" },
  "1_g_7": { seal: "iorwerth", needs: { "1_g_8": "green", "1_h_7": "red", "1_f_7": "blue" }, gives: "white" },
};

/**
 * Pillars with a varbit up to the next floor but no opening: their loc never changes with it (the open ones are
 * multilocs), and live offers no mirror for it at either end.
 */
const CLOSED_ABOVE = new Set(["0_f_6", "0_h_6", "1_e_5", "1_f_6", "1_h_6", "1_i_4", "1_i_5"]);

/** The two seals with a pillar of their own in the beam: the side the seal is on. */
const SEAL_SIDE = { ithell_f_2: "east", "0_e_1": "south" };

/** The level 2 pillars that stand off the grid, and the small grid's own steps. */
const ROW_EXCEPTIONS = { "2_g_0": 6094, "2_h_0": 6094, "2_g_2": 6110, "2_h_2": 6110 };

/** A pillar's tile. */
function tileOf(pillar) {
  const [floor, column, row] = pillar.split("_");
  const x = column.charCodeAt(0) - 97, y = Number(row);
  if (floor === "ithell") return [2651 + x * 4, 6094 + y * 4, 1];
  return [2567 + x * 14, ROW_EXCEPTIONS[pillar] ?? 6088 + y * 14, Number(floor)];
}

function headingBetween(from, to) {
  const [x, y, z] = tileOf(from), [tx, ty, tz] = tileOf(to);
  if (tz !== z) return tz > z ? "up" : "down";
  if (tx !== x) return tx > x ? "east" : "west";
  return ty > y ? "north" : "south";
}

/** The colour a crystal gives a beam: what light and crystal have most of once their shared part is taken out. */
function mix(light, crystal) {
  const sum = RGB[light].map((part, index) => part + RGB[COLOURS[crystal]][index]);
  const low = Math.min(...sum), high = Math.max(...sum);
  const parts = sum.map((part) => (part === high || high === low ? 1 : 0)).join();
  return Number(Object.keys(RGB).find((colour) => RGB[colour].join() === parts));
}

/** @param varbitNames the cache's varbit names by id (CacheDefinitions.getVarbitNames) */
module.exports = function createLibraryBeams(varbitNames) {
  /** pillar -> side -> { varbit, to }: `to` is the next pillar, or null at a wall or a seal. */
  const passages = new Map();
  const varbits = [];

  function join(pillar, side, varbit, to) {
    if (!passages.has(pillar)) passages.set(pillar, {});
    passages.get(pillar)[side] = { varbit, to };
  }

  for (const [id, name] of [...varbitNames].sort(([a], [b]) => a - b)) {
    const match = /^sote_(?:light|pillar)_((?:\d|ithell)_[a-i]_\d)_(?:to_)?(\w+)$/.exec(name);
    if (!match) continue;
    varbits.push(id);
    const [, from, end] = match;
    if (LEVEL.includes(end)) join(from, end, id, null);
    else if (end === "seal") join(from, "seal", id, null);
    else {
      const to = /^[a-i]_\d$/.test(end) ? `ithell_${end}` : end;
      if (name.startsWith("sote_pillar_") && CLOSED_ABOVE.has(from)) continue;
      const heading = headingBetween(from, to);
      join(from, heading, id, to);
      join(to, OPPOSITE[heading], id, from);
    }
  }

  const sidesOf = (pillar) => passages.get(pillar) ?? {};

  /** The mirror pictures a pillar offers, in the order Rotate goes through them. */
  function facings(pillar) {
    const sides = sidesOf(pillar);
    const source = SOURCES.find((entry) => entry.pillar === pillar);
    const open = (side) => side in sides || SEAL_SIDE[pillar] === side || (!!source && OPPOSITE[source.heading] === side);
    const offered = ROTATION.filter((facing) => MIRRORS[facing].some((pair) => pair.every(open)));
    if (!offered.length) return [1];
    const level = LEVEL.filter(open).length, between = ["up", "down"].filter(open).length;
    // A corner with one way between floors goes round its three sides instead.
    if (level !== 2 || between !== 1 || offered.length !== 3) return offered;
    const onEastWest = offered.filter((facing) => facing === 4 || facing === 6);
    return [...offered.filter((facing) => facing < 3), ...onEastWest, ...offered.filter((facing) => facing === 3 || facing === 5)];
  }

  const placeable = (pillar) => !SEALS[pillar]?.needs && !(pillar in WEDGED) && !(pillar in TURNING);

  /** The pillar on a tile, or null; those no light can reach have no varbits but take a mirror or crystal too. */
  function pillarAt(x, y, z) {
    for (const pillar of passages.keys()) if (tileOf(pillar).join() === [x, y, z].join()) return pillar;
    const column = (x - 2567) / 14, row = (y - 6088) / 14;
    if (![column, row, z].every(Number.isInteger) || column < 0 || column > 8 || row < 0 || row > 8 || z < 0 || z > 2) return null;
    return `${z}_${"abcdefghi"[column]}_${row}`;
  }

  /** The headings light leaves a pillar on, after what stands in it. */
  function leaving(heading, content) {
    if (typeof content === "number") {
      const side = OPPOSITE[heading];
      const pair = MIRRORS[content]?.find((sides) => sides.includes(side));
      return pair ? [pair[0] === side ? pair[1] : pair[0]] : [];
    }
    if (content === "fractured" && LEVEL.includes(heading)) {
      const at = LEVEL.indexOf(heading);
      return [heading, LEVEL[(at + 3) % 4], LEVEL[(at + 1) % 4]];
    }
    return [heading];
  }

  /**
   * The beams for `contents` (pillar -> mirror picture 1-6, crystal name, or nothing): each lit varbit in the order the
   * light reaches it, as { varbit, value, seal } with `seal` named where the beam ends at one.
   */
  function trace(contents) {
    const lit = [], seen = new Set(), arrived = {};

    function light(pillar, side, colour) {
      const passage = sidesOf(pillar)[side];
      if (!passage) return;
      lit.push({ varbit: passage.varbit, value: colour });
      if (passage.to) reach(passage.to, side, colour, pillar);
    }

    function lightSeal(pillar, colour) {
      lit.push({ varbit: sidesOf(pillar).seal.varbit, value: colour, seal: SEALS[pillar].seal });
    }

    function reach(pillar, heading, colour, from) {
      const key = `${pillar} ${heading} ${colour}`;
      if (seen.has(key)) return;
      seen.add(key);
      const { needs, gives } = SEALS[pillar] ?? {};
      if (needs) {
        const sides = arrived[pillar] ??= new Set();
        if (COLOURS[needs[from]] !== colour || sides.has(from)) return;
        if (sides.add(from).size === Object.keys(needs).length) lightSeal(pillar, COLOURS[gives]);
        return;
      }
      const content = WEDGED[pillar] ?? TURNING[pillar] ?? contents[pillar];
      const next = typeof content === "string" && content !== "fractured" ? mix(colour, content) : colour;
      for (const side of leaving(heading, content)) {
        if (SEAL_SIDE[pillar] === side) lightSeal(pillar, next);
        else light(pillar, side, next);
      }
    }

    for (const { pillar, heading, colour } of SOURCES) reach(pillar, heading, colour, null);
    return lit;
  }

  return {
    COLOURS, WEDGED, TURNING, trace, facings, placeable, varbits, tileOf,
    pillars: () => [...passages.keys()],
    pillarAt,
  };
};
