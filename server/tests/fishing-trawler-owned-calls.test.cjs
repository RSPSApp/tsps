// Run after `yarn build`: node --test tests/fishing-trawler-owned-calls.test.cjs
//
// Every overhead line of a Murphy belongs to the count that is running when it is heard. Whoever stands by hears each call
// of that count once, on its tick, and nobody hears one of a count that is over, whoever comes and goes in between.
"use strict";

const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, each } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { lobby } = require("../plugins/minigames/fishingtrawler/Lobby.FishingTrawler");
const Sea = require("../plugins/minigames/fishingtrawler/Sea.FishingTrawler");

const PIER = [2670, 3165, 0], DECK = [2672, 3170, 1], FAR = [3222, 3218, 0];
const NOT_GOING = "Looks like the ship's not going after all!";
const LINES = /The ship will leave in [^!]*!|Looks like the ship's not going after all!/g;
let murphys, now = 0;

before(async () => {
  await h.setup([[2675, 3170], [3222, 3218]], { definitions: true });
  const { NpcIdentifiers: N, World, NPC, Location } = h.core;
  murphys = [[N.MURPHY, [2668, 3162, 0]], [N.MURPHY_5, [2671, 3172, 1]]].map(([id, tile]) => {
    const npc = NPC.create(id, new Location(...tile));
    assert.ok(World.getNpcs().add(npc));
    return npc;
  });
});
after(() => {
  for (const npc of murphys) h.core.World.getNpcs().remove(npc);
  h.teardown();
});

function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    now++;
    h.core.World.process();
  }
}

const place = (f, tile) => f.player.moveTo(new h.core.Location(...tile));
const where = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()].join(); };
const LISTENING = [PIER, DECK].map(String);

function person(t, at, bot = false) {
  const f = h.actor(t, { at: FAR, amulet: false });
  const session = f.player.getSession(), sendFrame = session.sendClientPacket.bind(session);
  f.lines = [];
  session.sendClientPacket = (frame) => {
    for (const [line] of Buffer.from(frame).toString("latin1").matchAll(LINES)) f.lines.push([now, line]);
    return sendFrame(frame);
  };
  if (bot) {
    // No client: it keeps no region awake (World.shouldRunNetworkUpdates).
    f.player.isPlayerBot = () => true;
    h.core.World.refreshActiveRegions();
  }
  t.after(() => {
    if (lobby.area.hasMember(f.player)) lobby.area.leave(f.player, true);
    Sea.sea.voyage?.end("sunk");
    tick(2);
  });
  place(f, at);
  return f;
}

/** The call due on this tick of the running count, or null. */
function due() {
  if (lobby.departAt === null) return null;
  const left = lobby.departAt - h.core.World.getProcessCycle();
  if (left <= 0 || left % 16 !== 0) return null;
  return `The ship will leave in ${left === 96 ? "1 minute" : `${left / 16 * 10} seconds`}!`;
}

/**
 * One tick, after which everyone in `people` has heard exactly what belongs to it. A line seen must be the running count's
 * call, or the call called off on the tick its count ended; one who stood by through the tick has heard the call, once.
 */
function checkedTick(people, note) {
  const before = people.map(where), running = lobby.departAt !== null;
  tick();
  const call = due(), ended = running && lobby.departAt === null && !Sea.atSea();
  people.forEach((f, i) => {
    const heard = f.lines.filter(([at]) => at === now).map(([, line]) => line);
    const stood = before[i] === where(f) && LISTENING.includes(where(f));
    assert.ok(heard.length <= 1, `${note}: ${heard}`);
    if (heard.length) assert.equal(heard[0], ended ? NOT_GOING : call, note);
    else if (stood && call && !f.player.isPlayerBot()) assert.fail(`${note}: ${call} not heard at ${where(f)}`);
  });
  return people.map((f) => f.lines.filter(([at]) => at === now).length);
}

test("the last passenger leaves on any tick of the count: no call after it, for who stays and for who comes", () => each(async (t) => {
  const pier = person(t, PIER), passenger = person(t, FAR), next = person(t, FAR);
  tick(3);
  for (let stay = 1; stay <= 97; stay++) {
    // All of the first 34 ticks, then those round each call: the count does the same sixteen ticks over.
    if (stay > 34 && ![0, 1, 2, 3].includes(stay % 16)) continue;
    place(passenger, DECK);
    checkedTick([pier, passenger], `boarding, ${stay}`);
    const from = now;
    for (let i = 1; i < stay; i++) checkedTick([pier, passenger], `tick ${i} of ${stay}`);
    // One leaves the deck, the other the pier, in one tick: nobody is left to hear.
    const alone = stay % 2 === 0;
    place(passenger, FAR);
    if (alone) place(pier, FAR);
    checkedTick([pier, passenger], `leaving after ${stay}`);
    place(next, stay % 3 ? PIER : DECK);
    if (alone) place(pier, PIER);
    for (let i = 0; i < 3; i++) checkedTick([pier, passenger, next], `coming after ${stay}`);
    const called = pier.lines.filter(([at, line]) => at > from && line === NOT_GOING).length;
    if (!alone && stay > 1) assert.ok(called >= 1, `called off after ${stay}`);
    place(next, FAR);
    place(pier, PIER);
    if (Sea.atSea()) Sea.sea.voyage.end("sunk");
    tick(4);
    pier.lines.length = next.lines.length = passenger.lines.length = 0;
  }
}));

test("the last passenger leaves in the turn of a call as another boards: the new one hears only the new count", () => each(async (t) => {
  const pier = person(t, PIER), passenger = person(t, FAR), next = person(t, FAR);
  tick(3);
  place(passenger, DECK);
  tick(1 + 16); // the first call is a tick after boarding
  assert.equal(pier.lines.length, 1);
  pier.lines.length = passenger.lines.length = 0;
  let turn = () => { place(passenger, FAR); place(next, DECK); };
  passenger.player.getSession().setTurnPacketProcessor(() => { turn?.(); turn = null; });
  assert.equal(lobby.departAt - h.core.World.getProcessCycle(), 81, "a call is due");
  tick();
  const at = now;
  tick(20);
  assert.deepEqual(pier.lines, [[at, NOT_GOING], [at + 1, "The ship will leave in 1 minute!"], [at + 17, "The ship will leave in 50 seconds!"]]);
  assert.deepEqual(next.lines, pier.lines.slice(1));
  assert.deepEqual(passenger.lines, []);
}));

/** A repeatable source of numbers in [0, 1). */
function numbers(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed >>> 8) / 0x800000;
  };
}

for (const [crowd, bots] of [[2, 0], [3, 0], [1, 1], [3, 1]]) {
  test(`${crowd} players${bots ? " and a bot nobody watches" : ""} coming and going: each call once, on its tick, none of an old count`, () => each(async (t) => {
    const people = [];
    for (let i = 0; i < crowd; i++) people.push(person(t, FAR));
    for (let i = 0; i < bots; i++) people.push(person(t, FAR, true));
    let heard = 0, trips = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const next = numbers(seed * 977 + crowd * 31 + bots);
      for (let i = 0; i < 400; i++) {
        const out = Sea.atSea();
        for (const f of people) {
          if (Sea.sea.voyage?.crewList().includes(f.player)) continue;
          // Most moves fall on the tick of a call, where a line can be left behind.
          const close = lobby.departAt !== null && (lobby.departAt - h.core.World.getProcessCycle()) % 16 === 1;
          if (next() < (close ? 0.12 : 0.004)) place(f, [PIER, DECK, DECK, FAR][Math.floor(next() * 4)]);
        }
        if (i % 97 === 50) h.PM.emitServerShutdown({ timestamp: Date.now(), stopCalledOff: true });
        // A trip lasts long enough for a second wait to begin while it is out.
        if (out && next() < 0.05) Sea.sea.voyage.end("sunk");
        heard += checkedTick(people, `seed ${seed}, tick ${i}`).reduce((sum, n) => sum + n, 0);
        if (!out && Sea.atSea()) trips++;
      }
    }
    assert.ok(heard > 3 && trips > 0, `${heard} lines, ${trips} trips`);
  }));
}
