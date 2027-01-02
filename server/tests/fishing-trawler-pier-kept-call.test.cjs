// Run after `yarn build`: node --test tests/fishing-trawler-pier-kept-call.test.cjs
//
// A call the Murphy on the pier makes on the tick his only listener goes (up the gangplank, or out of the world) must not
// be kept for whoever comes next. Nor may the deck's, made with only a bot aboard. Real clicks, every plugin and the server's own turn; lines are read from client packets.
"use strict";

const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, each } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { lobby } = require("../plugins/minigames/fishingtrawler/Lobby.FishingTrawler");
const Sea = require("../plugins/minigames/fishingtrawler/Sea.FishingTrawler");

const GANGPLANK = [2675, 3170], FOOT = [2676, 3170, 0], PIER = [2670, 3165, 0], FAR = [3222, 3218, 0];
const CALL = "The ship will leave in ";
let murphys, now = 0;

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

function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    now++;
    h.core.World.process();
  }
}

function person(t, at) {
  const f = h.actor(t, { at, amulet: false });
  const session = f.player.getSession(), sendFrame = session.sendClientPacket.bind(session);
  f.lines = [];
  session.setTurnPacketProcessor(() => f.connection.processTurnPackets());
  session.sendClientPacket = (frame) => {
    const text = Buffer.from(frame).toString("latin1"), i = text.indexOf(CALL);
    if (i >= 0) f.lines.push([now, text.slice(i, text.indexOf("!", i) + 1)]);
    return sendFrame(frame);
  };
  t.after(() => {
    if (!lobby.area.hasMember(f.player)) return;
    lobby.area.leave(f.player, true);
    tick();
  });
  return f;
}

const place = (f, tile) => f.player.moveTo(new h.core.Location(...tile));
const onDeck = (f) => f.player.getLocation().getZ() === 1;
const climb = (f) => f.connection.dispatch([{ type: "object_option", id: h.core.ObjectIdentifiers.GANGPLANK_17, x: GANGPLANK[0], y: GANGPLANK[1], clickType: 1 }]);

/** One passenger waits and one player stands at the gangplank, the only one on the pier. Returns the tick of the first call. */
async function waitingAndWatching(t) {
  const passenger = person(t, FOOT), watcher = person(t, FOOT);
  place(passenger, FOOT);
  place(watcher, FOOT);
  tick(2);
  await climb(passenger);
  for (let i = 0; i < 15 && !onDeck(passenger); i++) tick();
  assert.ok(onDeck(passenger));
  return { passenger, watcher, first: now + 1 };
}

/** A bot nobody watches: it has no client, so it keeps no region awake (World.shouldRunNetworkUpdates). */
function unwatchedBot(t) {
  const f = person(t, FOOT);
  f.player.isPlayerBot = () => true;
  h.core.World.refreshActiveRegions();
  return f;
}

// First in the file: on main the deck does not list its Murphy until a real player has been near, and nothing is kept.
for (const visited of [false, true]) test(`a bot sails alone: a player who boards meanwhile hears no old call from the deck${visited ? ", also after an earlier visit" : ""}`, () => each(async (t) => {
  if (visited) {
    const visitor = person(t, FAR);
    place(visitor, [2672, 3170, 1]);
    tick(3);
    place(visitor, FAR);
    tick(3);
  }
  const bot = unwatchedBot(t);
  place(bot, [2672, 3170, 1]);
  for (let i = 0; i < 150 && !Sea.atSea(); i++) tick();
  assert.ok(Sea.atSea());
  tick(30);
  const boarder = person(t, FOOT);
  place(boarder, FOOT);
  tick(2);
  await climb(boarder);
  tick(5);
  assert.ok(onDeck(boarder));
  Sea.sea.voyage.end("sunk");
  const heard = [...boarder.lines];
  tick(5);
  assert.deepEqual(heard, []);
}));

test("boarding on the tick of a call: the crew coming back to port is not told that a ship will leave", () => each(async (t) => {
  const { passenger, watcher, first } = await waitingAndWatching(t);
  while (now < first + 15) tick();
  await climb(watcher);
  tick();
  assert.ok(onDeck(watcher), "on deck on the tick of the second call");
  while (now < first + 125) tick();
  assert.ok(Sea.atSea());
  passenger.lines.length = watcher.lines.length = 0;
  Sea.sea.voyage.end("returned");
  tick(40);
  assert.equal(passenger.player.getLocation().getZ(), 0, "back on the pier");
  assert.equal(lobby.departAt, null, "nobody is waiting aboard");
  assert.deepEqual([...passenger.lines, ...watcher.lines], []);
}));

test("logging out on the tick of a call: who comes to the pier while the trip is out hears no call", () => each(async (t) => {
  const { watcher, first } = await waitingAndWatching(t);
  while (now < first + 15) tick();
  watcher.player.requestLogout();
  while (now < first + 125) tick();
  assert.ok(Sea.atSea());
  const next = person(t, FAR);
  tick(2);
  place(next, PIER);
  tick(6);
  Sea.sea.voyage.end("sunk");
  tick(5);
  assert.deepEqual(next.lines, []);
}));
