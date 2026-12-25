"use strict";

/**
 * 'The Guns' by the Tower of Life counts his lifts aloud, one number every three ticks whether or not somebody talks to
 * him: rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 (revision 243), "1399" at tick 202 to "1765" at tick 1300, on the beat
 * all the way, his talk at 443-472 included.
 *
 * Wiki (Transcript:'The Guns'): somewhere between 5,000 and 10,000 he loses count ("10012...15?", "Huh?", "Bah", "Start
 * again!") and starts over. Ours: which number he loses it on (any of them, evenly) and one line a beat for those lines,
 * as no public recording shows them. The count starts from 1 with the server.
 */
const HOME = [2643, 3226, 0];
/** How far from his spawn tile he is looked for (he never wanders). */
const FIND_RADIUS = 1;
const BEAT_TICKS = 3;
const LOSES_COUNT_FROM = 5000, LOSES_COUNT_BEFORE = 10000;
const LOST_COUNT = ["10012...15?", "Huh?", "Bah", "Start again!"];

/** The lines he says, one a call: the count, then the lost count's, and round again. `random`: 0 up to 1. */
function* countLifts(random) {
  for (;;) {
    const last = LOSES_COUNT_FROM + Math.floor(random() * (LOSES_COUNT_BEFORE - LOSES_COUNT_FROM));
    for (let lift = 1; lift <= last; lift++) yield String(lift);
    yield* LOST_COUNT;
  }
}

/** `api.core`, kept as the plugin registers. */
let core = null;

/** Says a line of `lifts` every beat, over his head where he stands. */
function startCounting(lifts) {
  const { Location, NpcIdentifiers, Task, TaskManager, World } = core;
  const home = new Location(...HOME);
  const count = () => {
    const line = lifts.next().value;
    World.getNpcsNear(home, FIND_RADIUS).find((npc) => npc.getId() === NpcIdentifiers.THE_GUNS)?.forceChat(line);
  };
  TaskManager.submit(new (class CountingTask extends Task {
    constructor() {
      super(BEAT_TICKS, null, false);
    }
    execute() {
      count();
    }
  })());
}

function start() {
  startCounting(countLifts(Math.random));
}

function attach(api) {
  core = api.core;
  api.onServerStartup(start);
}

module.exports = {
  name: "TheGuns",
  description: "'The Guns' counts his lifts aloud by the Tower of Life.",
  members: true,
  register: attach,
  _test: { countLifts },
};
