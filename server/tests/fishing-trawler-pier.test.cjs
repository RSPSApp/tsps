// Run after `yarn build`: node --test tests/fishing-trawler-pier.test.cjs
//
// Who hears the docked trawler's countdown, and what boarding during a trip says. Real clicks, every plugin, both Murphys on
// their spawns and the server's own turn. Each line is read from what a player's client is sent.
//
// The maintainer's recording 1002378, which we did not read, has the pier calls (t254 to t302) and the box (t12, Continue
// t15). The call called off is the Wiki's (Transcript:Murphy).
"use strict";

const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, AWAY, each, send, logout } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { decodeClientPackets, encodeChatMessage, encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
const { lobby } = require("../plugins/minigames/fishingtrawler/Lobby.FishingTrawler");
const Sea = require("../plugins/minigames/fishingtrawler/Sea.FishingTrawler");

const GANGPLANK = [2675, 3170], PIER = [2670, 3165, 0], DECK = [2672, 3170, 1], BOX = 229;
const TIMES = ["1 minute", "50 seconds", "40 seconds", "30 seconds", "20 seconds", "10 seconds"];
const CALLS = TIMES.map((time) => `The ship will leave in ${time}!`);
const NOT_GOING = "Looks like the ship's not going after all!";
const BUSY = "There is already someone on a fishing trip!", RETRY = "Try back in a few minutes.";
let murphys;

before(async () => {
  await h.setup([GANGPLANK, [3222, 3218]], { definitions: true });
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

let now = 0;
function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    now++;
    h.core.World.process();
  }
}
h.tick = () => tick();

/** A player whose client frames are kept with the tick they were sent on. */
function person(t, at) {
  const f = h.actor(t, { at, amulet: false });
  const session = f.player.getSession(), sendFrame = session.sendClientPacket.bind(session);
  f.frames = [];
  session.setTurnPacketProcessor(() => f.connection.processTurnPackets());
  session.sendClientPacket = (frame) => {
    f.frames.push([now, Buffer.from(frame)]);
    return sendFrame(frame);
  };
  t.after(() => {
    if (!aboard(f)) return;
    lobby.area.leave(f.player, true);
    tick(); // what Murphy says to that is over before the next test
  });
  return f;
}

/** [tick, line] of each overhead line of Murphy's the client was sent. */
const heard = (f) => f.frames.flatMap(([at, frame]) => {
  const text = frame.toString("latin1");
  return [...CALLS, NOT_GOING].filter((line) => text.includes(line)).map((line) => [at, line]);
});
const ticksOf = (f, expected) => f.frames.filter(([, frame]) => frame.equals(expected)).map(([at]) => at);
const box = (f) => f.player.getPacketSender().getChatboxGroupId();
const aboard = (f) => lobby.area.hasMember(f.player);
const from = (start) => CALLS.map((line, i) => [start + 16 * i, line]);

/** Crosses the gangplank by its click. Returns the tick the player is on deck. */
async function board(f) {
  f.player.moveTo(new h.core.Location(2676, 3170, 0));
  tick(2);
  await f.connection.dispatch([{ type: "object_option", id: h.core.ObjectIdentifiers.GANGPLANK_17, x: GANGPLANK[0], y: GANGPLANK[1], clickType: 1 }]);
  for (let i = 0; i < 15 && f.player.getLocation().getZ() !== 1; i++) tick();
  assert.equal(f.player.getLocation().getZ(), 1, "on deck");
  return now;
}

/** Ends the trip that is out, with its crew ashore, and lets every timed step of it run out. */
function endTrip() {
  Sea.sea.voyage?.end("sunk");
  tick(25);
}

test("both Murphys call the countdown: on the pier and on the deck, on the same ticks, each time", () => each(async (t) => {
  const pier = person(t, PIER);
  tick(3);
  for (const round of [1, 2]) {
    const crew = person(t, [2676, 3170, 0]);
    pier.frames.length = 0;
    const start = await board(crew) + 1;
    tick(97);
    assert.ok(Sea.atSea(), `trip ${round}`);
    assert.deepEqual(heard(pier), from(start), `pier, trip ${round}`);
    assert.deepEqual(heard(crew), from(start), `deck, trip ${round}`);
    assert.deepEqual(ticksOf(pier, encodeChatMessage("game", "Trawler will leave in 1 minute.")), [], "the chat lines are the passengers' own");
    tick(40);
    assert.equal(heard(pier).length, 6, "no call while the trip is out");
    endTrip();
  }
}));

test("one of two passengers leaving changes nothing; the last one calls it off, once, however they go", async () => {
  const exits = {
    "a step ashore": (f) => f.player.moveTo(new h.core.Location(2674, 3170, 0)),
    "a teleport away": AWAY["a move"],
    "a death": AWAY["a death"],
    // By the world's own turn: a line is for the tick it is said on, so it has to be said in one.
    "a logout": (f) => f.player.requestLogout(),
  };
  for (const [name, exit] of Object.entries(exits)) await each(async (t) => {
    const pier = person(t, PIER), one = person(t, [2676, 3170, 0]), other = person(t, [2676, 3170, 0]);
    const start = await board(one) + 1;
    await board(other);
    while (now < start + 20) tick();
    await exit(one);
    while (now < start + 36) tick();
    assert.deepEqual(heard(pier), from(start).slice(0, 3), name);
    await exit(other);
    tick(8);
    const lines = heard(pier).slice(3);
    assert.deepEqual(lines.map(([, line]) => line), [NOT_GOING], name);
    assert.ok(lines[0][0] - (start + 36) <= 2, `${name}: ${lines[0][0] - start - 36} ticks later`);
    tick(60);
    assert.equal(heard(pier).length, 4, `${name}: the old countdown is over`);
    // And it starts again from the top for the next to board.
    const next = person(t, [2676, 3170, 0]);
    pier.frames.length = 0;
    const again = await board(next) + 1;
    tick(20);
    assert.deepEqual(heard(pier), from(again).slice(0, 2), name);
  });
});

test("a stop of the server called off leaves the calls on both decks as they were", () => each(async (t) => {
  const pier = person(t, PIER), crew = person(t, [2676, 3170, 0]);
  const start = await board(crew) + 1;
  while (now < start + 20) tick();
  h.PM.emitServerShutdown({ timestamp: Date.now(), stopCalledOff: true });
  tick(70);
  assert.deepEqual(heard(pier), from(start));
  assert.deepEqual(heard(crew), from(start));
}));

test("boarding while a trip is out: the line and the box the tick after, and the wait aboard goes on", () => each(async (t) => {
  const crew = person(t, [2676, 3170, 0]);
  await board(crew);
  tick(97);
  assert.ok(Sea.atSea());
  const pier = person(t, PIER), late = person(t, [2676, 3170, 0]), second = person(t, [2676, 3170, 0]);
  const line = encodeChatMessage("game", BUSY), text = encodeWidgetSetText((BOX << 16) | 3, `${BUSY}<br>${RETRY}`);
  const chat = encodeChatMessage("game", `${BUSY} ${RETRY}`, "", "", -1, h.core.ChatType.MESBOX);
  const told = [];
  for (let visit = 0; visit < 2; visit++) {
    told.push(await board(late) + 1);
    tick(4);
    for (const frame of [line, text, chat]) assert.deepEqual(ticksOf(late, frame), told, `visit ${visit + 1}`);
    assert.equal(box(late), BOX);
    await late.connection.dispatch([{ type: "dialogue_continue", widgetId: (BOX << 16) | 4, childIndex: -1 }]);
    tick();
    assert.equal(box(late), -1);
    assert.ok(aboard(late));
    if (visit === 0) late.player.moveTo(new h.core.Location(2674, 3170, 0));
    tick(2);
  }
  // A second passenger is told for themselves alone.
  const at = await board(second) + 1;
  tick(3);
  assert.deepEqual(ticksOf(second, line), [at]);
  assert.deepEqual(ticksOf(late, line), told);
  assert.equal(box(second), BOX);
  assert.deepEqual(heard(pier), []);
  // Back in port: the box still open gives way to the first call's.
  pier.frames.length = 0;
  Sea.sea.voyage.end("sunk");
  tick(5);
  assert.deepEqual(heard(pier).map(([, said]) => said), [CALLS[0]]);
  const team = encodeWidgetSetText((BOX << 16) | 3, "Trawler will leave in 1 minute.<br>If you have a team get them on board now!");
  for (const f of [late, second]) {
    assert.equal(ticksOf(f, team).length, 1);
    assert.equal(box(f), BOX);
  }
  tick(96);
  assert.deepEqual(new Set(Sea.sea.voyage.crewList()), new Set([late.player, second.player]));
  endTrip();
}));

test("leaving the deck takes the box along, by every way out", async () => {
  for (const [name, exit] of Object.entries({ ...AWAY, "a logout": logout })) {
    if (name.includes("spell") || name.includes("tablet")) continue;
    await each(async (t) => {
      const crew = person(t, [2676, 3170, 0]);
      await board(crew);
      tick(97);
      const late = person(t, [2676, 3170, 0]);
      await board(late);
      // In the very tick of boarding nothing is open yet, and nothing opens for one who has gone.
      await exit(late);
      tick(3);
      assert.equal(box(late), -1, `${name} at once`);
      if (name === "a logout") return endTrip();
      tick(12);
      await board(late);
      tick(2);
      assert.equal(box(late), BOX, name);
      await exit(late);
      tick(3);
      assert.equal(box(late), -1, name);
      endTrip();
    });
  }
});
