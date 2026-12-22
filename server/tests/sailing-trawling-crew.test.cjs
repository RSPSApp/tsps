// Run after `yarn build`: node --test tests/sailing-trawling-crew.test.cjs
// Crewmates at the trawling nets: their rolls, what the captain gets from them, and their lines.
// rsprox 907, 940, 941, 944 and 987 and videos (docs/deep-sea-trawling.md, Crewmates).
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const {
  start, sailor, atShoal, boardGuest, assign, crewmates, clickPanel, dockAtShoal, withRandom, worldSpeed, plain, PluginManager, nets,
} = require("./helpers/trawling.cjs");
const operateUnit = require("../plugins/skills/sailing/trawling/Operate.Trawling");
const storage = require("../plugins/skills/sailing/trawling/Storage.Trawling");
const { hookTile } = require("../plugins/skills/sailing/Salvaging.Sailing");
before(start);

const JOBLESS_JIM = 1;
const ADA = 2;
const JOLLY_JIM = 4;
const OLGA = 6;
const JENKINS = 10;
const RAW_KRILL = 32309;
const MISS = [0.999];
const NETS = [["Cotton trawling net", 1], ["Cotton trawling net", 3]];

test("a crewmate's net rolls every five ticks and teaches the captain a share of its Sailing XP", () => {
  // Jenkins's Deckhandiness is 4: 70% of a cotton net's 15 (Wiki: 10.5, and 5.2 at the wrong depth).
  const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JENKINS], phase: 1110 });
  const { captain, hotspots: [, port] } = at;
  try {
    const { played } = at.assign(0, port);
    played.length = 0;
    at.tick(3);
    assert.deepEqual(played.map(([, seq]) => seq), [13475, 13475, 13475], "the raised net's idle, every tick");
    clickPanel(captain, port, 1);
    assert.match(captain.chat.at(-1), /Cabin Boy Jenkins lowers the net to the correct depth for the nearby giant krill shoal\./);
    played.length = 0;
    captain.chat.length = 0;
    const rolls = [];
    withRandom(MISS, () => at.tick(30, (now) => {
      if (captain.xp.length) rolls.push([now, ...captain.xp.splice(0)]);
    }));
    assert.equal(rolls.length, 6);
    assert.deepEqual(rolls.slice(1).map(([now], i) => now - rolls[i][0]), Array(5).fill(5));
    assert.deepEqual(rolls[0][1], ["Sailing", 10.5]);
    // rsprox 907 ticks 3886 to 3967: the pull on two ticks of five, the second of them the roll's.
    const first = rolls[0][0];
    assert.deepEqual(played.filter(([now]) => now < first + 9), [
      [first - 1, 13474], [first, 13474], [first + 4, 13474], [first + 5, 13474],
    ]);
    // w-AbsPku-TM: every 25 ticks.
    assert.deepEqual(captain.chat, Array(2).fill("You gain some experience by watching your crew work."));
  } finally {
    at.leave();
  }
});

test("a crewmate's net rests while the captain goes ashore, whose fish would be lost, but not for a guest", (t) => {
  const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JENKINS], phase: 1110 });
  const { captain, hotspots: [, port] } = at;
  const guest = boardGuest(at, sailor({ name: "guest" }));
  const dock = dockAtShoal(t);
  const caughtAsTheyLeave = (player) => {
    storage.discard(captain);
    captain.xp.length = 0;
    at.tick(1, undefined, () => dock.disembark(player));
    at.tick(5);
    assert.equal(storage.count(captain) > 0, captain.xp.length > 0);
    const caught = storage.count(captain) > 0;
    storage.discard(captain);
    at.tick(3);
    assert.equal(dock.landed.splice(0).length, 1);
    return caught;
  };
  try {
    at.assign(0, port);
    clickPanel(captain, port, 1);
    withRandom([0.01], () => {
      at.tick(6);
      assert.ok(storage.count(captain) > 0);
      dock.wait = 5;
      assert.equal(caughtAsTheyLeave(captain), false);
      assert.equal(caughtAsTheyLeave(guest), true);
    });
  } finally {
    at.leave();
  }
});

test("a crewmate's rolls go by the world's Sailing speed, each with its two pulls", (t) => {
  const world = worldSpeed(t, "Sailing");
  for (const [rate, ticks] of [[1, 5], [2, 3], [0.5, 10], [10, 2]]) {
    world.rate = rate;
    const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JENKINS], phase: 1110 });
    const { captain, hotspots: [, port] } = at;
    try {
      const { played } = at.assign(0, port);
      clickPanel(captain, port, 1);
      played.length = 0;
      captain.xp.length = 0;
      const rolls = [];
      withRandom(MISS, () => at.tick(3 * ticks + 2, (now) => { if (captain.xp.splice(0).length) rolls.push(now); }));
      const [first] = rolls;
      assert.deepEqual(rolls.map((now) => now - first), [0, 1, 2, 3].map((roll) => roll * ticks), `${rate}`);
      assert.deepEqual(played.map(([now, seq]) => [now - first, seq]),
        [0, 1, 2, 3].flatMap((roll) => [[roll * ticks - 1, 13474], [roll * ticks, 13474]]), `${rate}`);
    } finally {
      at.leave();
    }
  }
});

test("the captain's share goes by the crewmate's Deckhandiness, and halves at the wrong depth", () => {
  // 4 is the Wiki's 70% above; 1 to 3 are ours, as at the sails: 40, 50 and 60% of the net's 7, 9 and 11.
  for (const [id, net, share] of [[ADA, "Rope", 2.8], [OLGA, "Linen", 4.5], [JOBLESS_JIM, "Hemp", 6.6]]) {
    const at = atShoal("Sunset Bay", { facilities: [[`${net} trawling net`, 1]], crew: [id], phase: 1110 });
    const { captain, hotspots: [starboard] } = at;
    try {
      at.assign(0, starboard);
      clickPanel(captain, starboard, 1);
      captain.xp.length = 0;
      withRandom(MISS, () => at.tick(5));
      assert.deepEqual(captain.xp.map(([skill, xp]) => [skill, Number(xp.toFixed(6))]), [["Sailing", share]], net);
      if (net === "Rope") continue;
      clickPanel(captain, starboard, 1);
      withRandom(MISS, () => at.tick(5));
      assert.equal(Number(captain.xp.at(-1)[1].toFixed(6)), share / 2, `${net}, too deep`);
    } finally {
      at.leave();
    }
  }
});

test("they pull as a shoal comes into reach, and on the next tick pull again, roll and call out", () => {
  // Sunset Bay's krill swim north, two tiles a tick, from tick 5 to 15 of the lap; as rsprox 907 ticks 3881 and 1549.
  const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JOLLY_JIM], phase: 1110 });
  const { captain, boat, shoal, hotspots: [, port] } = at;
  try {
    const { played, said } = at.assign(0, port);
    withRandom(MISS, () => {
      for (let i = 0; i < 2; i++) clickPanel(captain, port, 1);
      at.offset = 40;
      at.runTo(7);
      at.anchored = true;
      const { x, y } = hookTile(boat, nets.netAt(boat, port).loc);
      boat.fineX += (shoal.boat.tileX - x) * 128;
      boat.fineY += (shoal.boat.tileY + 12 - y) * 128;
      const seen = [];
      for (const list of [captain.xp, captain.chat, said, played]) list.length = 0;
      at.tick(7, () => seen.push([played.splice(0).length, captain.xp.splice(0).map(([, xp]) => xp),
        plain(captain.chat.splice(0)).filter((line) => line.includes("too deep")).length, said.splice(0)]));
      const line = "This net doesn't look like it's at the right depth, Captain.";
      // Ten tiles off, then eight.
      assert.deepEqual(seen, [[1, [], 0, []], [1, [], 0, []], [1, [5.25], 1, [line]], [0, [], 0, []], [0, [], 0, []], [0, [], 0, []], [1, [], 0, []]]);
    });
  } finally {
    at.leave();
  }
});

test("what comes up in a crewmate's net goes by its depth, the captain's bait, the keg and the room left", () => {
  const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JOLLY_JIM], phase: 1110 });
  const { captain, boat, owned, shoal, hotspots: [starboard] } = at;
  const caught = (...values) => {
    captain.chat.length = 0;
    const before = storage.count(captain);
    withRandom([0, 0.9, ...values, 0.999], () => at.tick(5));
    return storage.count(captain) - before;
  };
  try {
    at.assign(0, starboard);
    clickPanel(captain, starboard, 1);
    withRandom(MISS, () => at.tick(5));
    // One fish, and a roll for the bait or the keg.
    assert.equal(caught(0, 0.04), 1);
    shoal.baited.add(sailor({ name: "guest" }));
    assert.equal(caught(0, 0.04), 1, "another's bait");
    shoal.baited.add(captain);
    assert.equal(caught(0, 0.19), 2, "the captain's");
    shoal.baited.clear();
    owned.hotspotData = [6]; // trawler's trust
    assert.equal(caught(0, 0.04), 2);
    assert.ok(captain.spam.includes("Trawler's trust: You catch an additional fish."));
    owned.hotspotData = [];
    clickPanel(captain, starboard, 1);
    assert.equal(caught(0.99, 0.6), 2, "half of five");
    assert.equal(caught(0, 0.6), 0, "a single one rounded away");
    assert.ok(captain.chat.includes("Your net has no more space for any raw giant krill."));
    clickPanel(captain, starboard, 2);
    storage.add(captain, boat, RAW_KRILL, 250);
    assert.equal(caught(0.99), 0);
    assert.ok(captain.chat.includes("Your net has no more space for any raw giant krill."));
    assert.ok(!captain.chat.some((line) => line.includes("catches")));
  } finally {
    at.leave();
  }
});

test("an error at one crewmate's net leaves the other's going", (t) => {
  const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JENKINS, JOLLY_JIM], phase: 1110 });
  const { captain, hotspots: [starboard, port] } = at;
  const logged = t.mock.method(console, "error", () => {});
  try {
    const { member } = at.assign(0, starboard);
    at.assign(1, port);
    for (const net of [starboard, port]) clickPanel(captain, net, 1);
    member.npc.performAnimation = () => { throw new Error("broken"); };
    captain.xp.length = 0;
    withRandom(MISS, () => at.tick(10));
    assert.equal(captain.xp.length, 2);
    assert.equal(logged.mock.callCount(), 1, "once: the crewmate is let go of");
  } finally {
    at.leave();
  }
});

test("a crewmate catches one roll in twenty-five into the captain's nets, without Fishing XP, paint or pets", () => {
  const events = [];
  const api = PluginManager.createApi("TrawlingCrewTest");
  for (const name of ["sailing:success", "fishing:success", "fishing:clue-bottles", "collection-log:obtain"]) {
    api.onCustomEvent(name, ({ itemId }) => events.push([name, itemId]));
  }
  const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JOLLY_JIM], phase: 1110 });
  const { captain, hotspots: [starboard] } = at;
  try {
    const { said } = at.assign(0, starboard);
    clickPanel(captain, starboard, 1);
    withRandom([0.04, 0.999], () => at.tick(1));
    assert.equal(storage.count(captain), 0, "0.04 misses");
    captain.xp.length = 0;
    withRandom([0.0399, 0.9, 0.99, 0.999], () => at.tick(5));
    assert.equal(captain.chat.at(-1), "Jolly Jim catches five giant krill!");
    assert.equal(storage.storeOf(captain).get(RAW_KRILL), 5);
    assert.deepEqual(captain.xp.map(([skill]) => skill), ["Sailing"]);
    assert.deepEqual(events, []);
    assert.deepEqual(said, ["Woaaah, look at the size o' that fish!"]);
    // A rare fish they can catch, and it counts for the captain's log.
    withRandom([0, 0, 0.999], () => at.tick(5));
    assert.equal(captain.chat.at(-1), "Jolly Jim catches a giant blue krill!");
    assert.deepEqual(events, [["collection-log:obtain", 31408]]);
  } finally {
    at.leave();
  }
});

test("a shoal that moves: whose roll meets it first decides the lines", () => {
  // Brittle Isle's third stop, at tick 133 of the lap; the shoal dives a tick later (w-AbsPku-TM).
  const run = (work) => {
    const at = atShoal("Brittle Isle", { facilities: NETS, crew: [JOLLY_JIM], phase: 90 });
    const { captain, hotspots: [starboard, port] } = at;
    try {
      const crew = at.assign(0, port);
      withRandom(MISS, () => {
        for (let i = 0; i < 2; i++) clickPanel(captain, port, 1);
        work({ ...at, starboard, port, ...crew });
      });
    } finally {
      at.leave();
    }
  };
  // Alone, the crewmate's net is red at once, without the blue line.
  run(({ captain, runTo, tick, said }) => {
    runTo(133);
    captain.chat.length = 0;
    said.length = 0;
    tick(12);
    assert.deepEqual(captain.chat.filter((line) => line.includes("marlin")),
      ["<col=ff3045>Jolly Jim's net is not deep enough to catch fish from the nearby marlin shoal.</col>"]);
    assert.deepEqual([...new Set(said)], ["This net doesn't look like it's at the right depth, Captain."]);
    assert.ok(said.length >= 2, "with each roll");
  });
  // The captain's roll first: blue, then red for each net.
  run(({ captain, runTo, tick, click, starboard }) => {
    runTo(130);
    click(captain, starboard, "Operate");
    for (let i = 0; i < 2; i++) clickPanel(captain, starboard, 1);
    runTo(133);
    captain.chat.length = 0;
    tick(12);
    const about = plain(captain.chat).filter((line) => line.includes("marlin"));
    assert.equal(about.length, 3);
    assert.equal(about[0], "The nearby marlin shoal swims deeper into the depths.");
    assert.deepEqual(about.slice(1).sort(), ["Jolly Jim's net is not deep enough to catch fish from the nearby marlin shoal.",
      "Your net is not deep enough to catch fish from the nearby marlin shoal."]);
  });
  // A shoal that comes to the crewmate's net is blue, with their name.
  run(({ captain, runTo, tick, port, boat }) => {
    runTo(140);
    clickPanel(captain, port, 1);
    assert.equal(nets.depthOf(boat, port), 3);
    clickPanel(captain, port, 2);
    runTo(158);
    captain.chat.length = 0;
    tick(7);
    assert.ok(plain(captain.chat).includes("The nearby marlin shoal swims up to the same depth as Jolly Jim's net."));
  });
});

test("a net at the wrong depth is red for everyone at it, once until it is at another, whoever moved it", () => {
  // Sunset Bay's krill stay shallow.
  const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JOLLY_JIM], phase: 1110 });
  const { captain, hotspots: [starboard, port] } = at;
  const guest = boardGuest(at, sailor({ name: "guest" }));
  const players = [captain, guest];
  /** The red lines the captain and the guest get over the next rolls of whoever is at the nets. */
  const red = (...moves) => {
    for (const player of players) player.chat.length = 0;
    for (const move of moves) move();
    withRandom(MISS, () => at.tick(11));
    return players.map(({ chat }) => chat.filter((line) => line.startsWith("<col=ff3045>")).map((line) => plain([line])[0].split(" to catch")[0]));
  };
  try {
    for (const player of players) at.click(player, starboard, "Operate");
    const [lower, raise] = [1, 2].map((button) => () => clickPanel(captain, starboard, button));
    const [both, none] = [[["Your net is too deep"], ["Your net is too deep"]], [[], []]];
    assert.deepEqual(red(lower), none, "the right depth");
    for (const [name, moves, expected] of [["wrong", [lower], both], ["deeper", [lower], both], ["up, still wrong", [raise], both],
      ["there and back before a roll", [lower, raise], none], ["right again", [raise], none], ["wrong again", [lower], both],
      ["out of the water", [raise, raise], none], ["and back", [lower, lower], both], ["left as it is", [], none],
      ["taken anew", [() => operateUnit.stop(captain), () => at.click(captain, starboard, "Operate")], [["Your net is too deep"], []]]]) {
      assert.deepEqual(red(...moves), expected, name);
    }

    // A crewmate's net, which its own options move too: their captain is told.
    at.assign(0, port);
    const byHand = (player, option) => () => at.click(player, port, option);
    const theirs = [["Jolly Jim's net is too deep"], []];
    assert.deepEqual(red(byHand(captain, "Lower")), none);
    assert.deepEqual(red(byHand(captain, "Lower")), theirs);
    assert.deepEqual(red(byHand(guest, "Lower")), theirs);
    assert.deepEqual(red(byHand(captain, "Raise")), theirs);
    assert.deepEqual(red(byHand(captain, "Raise"), byHand(captain, "Raise")), none);
    assert.deepEqual(red(byHand(captain, "Lower"), byHand(captain, "Lower")), theirs);
    assert.deepEqual(red(), none);
  } finally {
    at.leave();
  }
});

test("a crewmate sent to rest works the net no more", () => {
  const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JENKINS], phase: 1110 });
  const { captain, boat, owned, hotspots: [starboard] } = at;
  try {
    const { member } = at.assign(0, starboard);
    clickPanel(captain, starboard, 1);
    withRandom(MISS, () => at.tick(6));
    assert.ok(captain.xp.length > 0);
    assign.order(captain, boat, owned, member, { label: "Idle", position: crewmates.POSITION.IDLE });
    captain.xp.length = 0;
    withRandom([0], () => at.tick(15));
    assert.deepEqual([captain.xp, storage.count(captain)], [[], 0]);
  } finally {
    at.leave();
  }
});

test("a guest moves no crewmate's net from the side panel, and sends them off one by taking it", () => {
  const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JENKINS], phase: 1110 });
  const { captain, boat, hotspots: [starboard] } = at;
  const guest = boardGuest(at, sailor({ name: "guest" }));
  try {
    const { member } = at.assign(0, starboard);
    clickPanel(guest, starboard, 1);
    assert.equal(nets.depthOf(boat, starboard), 0);
    at.click(guest, starboard, "Operate");
    assert.deepEqual([member.position, crewmates.state(captain).positions[0]], [crewmates.POSITION.IDLE, crewmates.POSITION.IDLE],
      "and in what the captain's save keeps");
  } finally {
    at.leave();
  }
});

test("the captain takes a net from their crewmate, and gives none a player works", () => {
  const at = atShoal("Sunset Bay", { facilities: NETS, crew: [JENKINS], phase: 1110 });
  const { captain, boat, owned, hotspots: [starboard, port] } = at;
  try {
    const { member } = at.assign(0, starboard);
    at.click(captain, starboard, "Operate");
    assert.equal(member.position, crewmates.POSITION.IDLE);
    assign.order(captain, boat, owned, member, assign.jobAt(owned, crewmates.POSITION.HOTSPOT0 + starboard));
    assert.equal(captain.chat.at(-1), "A player is already working at that facility.");
    assert.equal(member.position, crewmates.POSITION.IDLE);
    // The other net is theirs to have, and the captain keeps his.
    at.assign(0, port);
    assert.equal(member.position, crewmates.POSITION.HOTSPOT0 + port);
    assert.equal(captain.varbits.get(19103), starboard + 1);
  } finally {
    at.leave();
  }
});

test("crewmates do not fish what the captain has not the level for", () => {
  const at = atShoal("Sunset Bay", { captain: sailor({ levels: { Fishing: 68 } }), facilities: NETS, crew: [JENKINS], phase: 1110 });
  const { captain, hotspots: [starboard] } = at;
  try {
    at.assign(0, starboard);
    clickPanel(captain, starboard, 1);
    at.tick(15);
    assert.deepEqual(captain.xp, []);
    captain.levels.Fishing = 69;
    withRandom(MISS, () => at.tick(5));
    assert.deepEqual(captain.xp, [["Sailing", 10.5]]);
    // A cotton net takes Sailing 84 of the captain (Jagex, 7 January 2026).
    captain.levels.Sailing = 83;
    withRandom(MISS, () => at.tick(10));
    assert.equal(captain.xp.length, 1);
  } finally {
    at.leave();
  }
});
