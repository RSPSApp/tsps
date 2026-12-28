// Where each shoal is on every tick of its lap (data/shoal-routes.json). The shoals of live follow
// the server's map clock: the same tick of a lap finds most shoals on the same spot in every
// world and week (rsprox, 48 recordings of rev 235 to 238; docs/deep-sea-trawling.md). So a route is
// worked out once, as a table by tick of the lap, and where the shoal is depends on the clock alone.
const ROUTES = require("../data/shoal-routes.json").routes;
const { species } = require("../data/shoals.json");

const FINE = 128;
/** Live's shoals move in quarter tiles. */
const STEP = FINE / 4;
const HEADINGS = 16;
const FULL_TURN = 2048;
/** The most a shoal turns in a tick: one of the 16, in every recording. */
const TURN = FULL_TURN / HEADINGS;

/** The heading (0 south, clockwise, of 2048) nearest a move's direction, of the 16 a boat has. */
function headingOf(dx, dz) {
  const sixteenth = Math.round((Math.atan2(-dx, -dz) * HEADINGS) / (2 * Math.PI));
  return (((sixteenth % HEADINGS) + HEADINGS) % HEADINGS) * TURN;
}

function mod(value, lap) {
  return ((value % lap) + lap) % lap;
}

/** The centre in fine units on a tick of the lap: straight between the track's entries around it. */
function centreAt({ track, lap }, tick) {
  let index = track.length - 1;
  for (let i = 0; i < track.length && track[i][0] <= tick; i++) index = i;
  const [fromTick, fromX, fromZ] = track[index];
  const [toTick, toX, toZ] = track[(index + 1) % track.length];
  const part = mod(tick - fromTick, lap) / (mod(toTick - fromTick, lap) || lap);
  const at = (from, to) => Math.round(((from + (to - from) * part) * FINE) / STEP) * STEP;
  return { x: at(fromX, toX), z: at(fromZ, toZ) };
}

/** The heading a recording shows on each tick of the lap, undefined where none shows the shoal. */
function recordedHeadings({ headings = [], lap }) {
  const recorded = new Array(lap).fill(undefined);
  headings.forEach(([from, heading], i) => recorded.fill(heading ?? undefined, from, headings[i + 1]?.[0] ?? lap));
  return recorded;
}

/** `from` turned towards `to` the short way round, as far as a tick allows. */
function turned(from, to) {
  const way = mod(to - from + FULL_TURN / 2, FULL_TURN) - FULL_TURN / 2;
  return mod(from + Math.max(-TURN, Math.min(TURN, way)), FULL_TURN);
}

/**
 * The heading on each tick of the lap. The recorded ones and those of the stops, at which a shoal keeps the
 * one it came in with, are fixed. In between it turns to the way it swims, a step a tick, and begins
 * early enough to be at the next fixed one in time.
 */
function headingsOf(data, centres, stopTicks) {
  const { lap, stops, track } = data;
  const fixed = recordedHeadings(data);
  const swum = new Array(lap);
  // The way it swims carries over a stand, so this runs on from a moving tick.
  const first = mod(stops[0], lap);
  let heading = 0;
  for (let i = 0; i < lap; i++) {
    const tick = mod(first + i, lap);
    const [from, to] = [centres[mod(tick - 1, lap)], centres[tick]];
    if (from.x !== to.x || from.z !== to.z) heading = headingOf(to.x - from.x, to.z - from.z);
    swum[tick] = heading;
  }
  for (const arrival of stops) {
    const stood = track.find(([tick]) => tick === arrival)?.[3] ?? swum[arrival];
    for (let i = 0; i <= stopTicks; i++) fixed[mod(arrival + i, lap)] = stood;
  }
  const angles = new Array(lap);
  for (let i = 0; i < lap; i++) {
    const tick = mod(first + i, lap);
    angles[tick] = fixed[tick] ?? turned(angles[mod(tick - 1, lap)], swum[tick]);
  }
  for (let i = lap; i > 0; i--) {
    const [tick, before] = [mod(first + i, lap), mod(first + i - 1, lap)];
    angles[before] = fixed[before] ?? turned(angles[tick], angles[before]);
  }
  return angles;
}

/** A route with its tables: `at(clock)` gives the centre, the heading and the stop, if at one. */
function build(data) {
  const { lap, stops } = data;
  const { stopTicks } = species[data.species];
  const centres = Array.from({ length: lap }, (_, tick) => centreAt(data, tick));
  const angles = headingsOf(data, centres, stopTicks);
  const stopOf = new Array(lap).fill(-1);
  stops.forEach((arrival, stop) => {
    for (let i = 0; i <= stopTicks; i++) stopOf[mod(arrival + i, lap)] = stop;
  });
  return {
    name: data.name, species: data.species, zone: data.zone, lap, stops, stopTicks,
    /**
     * `elapsed` counts from the tick the shoal arrives, 0, to the last one it stands, `stopTicks`;
     * -1 while it moves.
     */
    at(clock) {
      const tick = mod(clock, lap);
      const stop = stopOf[tick];
      return {
        ...centres[tick], angle: angles[tick], stop, elapsed: stop < 0 ? -1 : mod(tick - stops[stop], lap),
      };
    },
  };
}

let built;

function all() {
  built ??= ROUTES.map(build);
  return built;
}

module.exports = { all, FINE };
