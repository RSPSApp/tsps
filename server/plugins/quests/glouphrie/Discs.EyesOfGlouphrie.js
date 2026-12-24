/**
 * Crystal discs and the gnomes' disc exchanger, for Oaknock's (The Eyes of Glouphrie) and Yewnock's
 * (The Path of Glouphrie). A disc is worth its colour's place in the rainbow times its shape's number.
 */
module.exports = function createCrystalDiscs(api) {
  const { ItemIdentifiers } = api.core;
  const COLOURS = ["RED", "ORANGE", "YELLOW", "GREEN", "BLUE", "INDIGO", "VIOLET"];
  const SHAPES = [["CIRCLE", 1], ["TRIANGLE", 3], ["SQUARE", 4], ["PENTAGON", 5]];
  /** Exchanger input limit: the most a single disc is worth (violet pentagon). */
  const MAX_EXCHANGE = 35;

  /** The discs of each colour, circle to pentagon. */
  const COLOUR_DISCS = COLOURS.map((colour) => SHAPES.map(([shape]) => ItemIdentifiers[`${colour}_${shape}`]));
  const VALUE_BY_ITEM = new Map(COLOUR_DISCS.flatMap((row, colour) => row.map((id, shape) => [id, (colour + 1) * SHAPES[shape][1]])));

  // Wiki: the exchanger cannot produce yellow circles.
  const BY_VALUE = new Map();
  for (const [id, value] of VALUE_BY_ITEM) {
    if (id !== ItemIdentifiers.YELLOW_CIRCLE) BY_VALUE.set(value, [...(BY_VALUE.get(value) ?? []), id]);
  }
  /** What the exchanger pays out for the last 1-4 points: always these discs in the recordings. */
  const SMALL_CHANGE = [null, ItemIdentifiers.RED_CIRCLE, ItemIdentifiers.ORANGE_CIRCLE, ItemIdentifiers.RED_TRIANGLE, ItemIdentifiers.GREEN_CIRCLE];

  const value = (itemId) => VALUE_BY_ITEM.get(itemId) ?? 0;

  /**
   * One Exchange press. Recordings 243/923400, 922103, 921319 and 923583 (180 presses, each
   * matching this; 243/970523 at Yewnock's too): while more than 4 points remain, a value is drawn
   * from those a disc has between half the remaining points plus one (rounded up) and all of them,
   * then one of that value's discs; the last 1-4 points are always the same disc. The eyeglo_temp1
   * and eyeglo_maxloops2 varps sent with each press trace these draws. An offer is at most four discs
   * and can be the input disc itself (243/923400 tick 1736: violet pentagon -> indigo square,
   * orange square, red triangle).
   */
  function exchangeOffer(points) {
    const random = api.core.Misc.getRandom;
    let remaining = points;
    const offer = [];
    while (remaining > 4) {
      const low = Math.ceil(remaining / 2) + 1;
      const values = [...BY_VALUE.keys()].filter((each) => each >= low && each <= remaining).sort((a, b) => a - b);
      const drawn = values[random(values.length - 1)];
      const discs = BY_VALUE.get(drawn);
      offer.push(discs[random(discs.length - 1)]);
      remaining -= drawn;
    }
    if (remaining > 0) offer.push(SMALL_CHANGE[remaining]);
    return offer;
  }

  return { COLOUR_DISCS, VALUE_BY_ITEM, BY_VALUE, MAX_EXCHANGE, value, exchangeOffer };
};