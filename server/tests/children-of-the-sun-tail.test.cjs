// Run after `yarn build`: node --test tests/children-of-the-sun-tail.test.cjs
//
// The tail of Children of the Sun's suspicious guard, tick by tick, as the public recordings listed in
// docs/quests/children-of-the-sun/README.md show it, and the Wiki's rule that he must not see the player when he looks
// back. Real packets, plugins, cache and map, and the server's own world tick.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const SQUARE = [3224, 3426, 0];
/** [tile he stops on, ticks after his first step that he arrives, turns round, and walks on] (fd0123f7 t206-363). */
const STOPS = [
  ["3239,3429", 10, 17, 25, "west"], ["3243,3412", 43, 50, 58, "north"], ["3239,3401", 70, 77, 85, "east"],
  ["3243,3389", 105, 112, 120, "west"], ["3253,3397", 136, 143, 151, "west"],
];
const START = "3226,3428";
const AT_DOOR = 156, STAGE_8 = 159;
/** Where the players of the five recordings, and of rsprox.net 1637, stood while he looked back and did not see them, by stop. */
const HIDING = [
  [[3233, 3427], [3233, 3425], [3232, 3425], [3233, 3426]], [[3238, 3417], [3240, 3417], [3239, 3418], [3239, 3417], [3238, 3418]], [[3241, 3404], [3241, 3403]],
  [[3235, 3392], [3235, 3394], [3236, 3394], [3236, 3392]], [[3245, 3391], [3247, 3390], [3247, 3391], [3247, 3397]],
];
/** From which tick the player is where, about as the recordings have it: a stop's hiding place, or a tile on the way there. */
const PLAN = [[0, 0], [42, 1], [63, [3242, 3415]], [73, 2], [94, [3238, 3399]], [99, 3], [125, [3241, 3391]], [131, 4]];
let core, N;

before(async () => {
  h.key = "children_of_the_sun";
  // Thousands of ticks land shooting stars: their noticeboard stays off the disk.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([SQUARE, [3259, 3398]], { definitions: true });
  ({ core } = h);
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

const own = (f) => [...core.World.getNpcs()].filter((npc) => npc && npc.isRegistered() && npc.getOwner?.() === f.player);
const tile = (mobile) => `${mobile.getLocation().getX()},${mobile.getLocation().getY()}`;
const tick = (f) => { f.tick++; core.World.process(); };

/** Asks Alina when the delegation arrives and reads on to the tail's fade: stage 6. */
async function begin(t) {
  const f = h.actor(t, { stage: 2, at: SQUARE, done: [], attributes: { "children-of-the-sun:schema": 2 } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await h.talk(f, own(f).find((npc) => npc.getId() === N.ALINA));
  while (h.shown(f)?.who !== "menu") await h.continueLine(f);
  await h.choose(f, "When will this delegation arrive?");
  for (let i = 0; i < 200 && h.stage(f) < 6; i++) {
    const line = h.shown(f);
    if (line && line.text !== "") await h.continueLine(f); else h.tick(f);
  }
  assert.equal(h.stage(f), 6);
  f.guard = own(f).find((npc) => npc.getId() === N.GUARD_185);
  f.faces = [];
  const face = f.guard.setPositionToFace.bind(f.guard);
  f.guard.setPositionToFace = (to) => { if (to) f.faces.push([f.tick, to.getX(), to.getY()]); return face(to); };
  return f;
}

/** Follows him with \`hide(stop, ticks since his first step)\` choosing the player's tile; what he did, in ticks since that step. */
function follow(f, hide) {
  let placed = null, first = null, last = tile(f.guard);
  const walk = [];
  const failures = () => f.player.getAttribute("quest.children_of_the_sun.tail-fail");
  for (let i = 0; i < 220 && h.stage(f) === 6 && !failures(); i++) {
    tick(f);
    if (failures()) break;
    if (placed === null && tile(f.player) === START) placed = f.tick;
    const here = tile(f.guard);
    if (here !== last) {
      first ??= f.tick;
      walk.push([here, f.tick - first]);
      last = here;
    }
    if (first !== null) {
      const at = hide(walk.at(-1)[0], f.tick - first);
      if (at && !f.player.getMovementQueue().isMovementBlocked()) f.player.moveTo(new core.Location(...at, 0));
    }
  }
  return { placed, first, walk, faces: f.faces.map(([at, x, y]) => [at - first, x, y]), ended: f.tick - first };
}

/** The recorded players' own hiding places. */
function hidden(pick) {
  return (_here, ticks) => {
    const [, spot] = PLAN.findLast(([from]) => ticks >= from);
    if (Array.isArray(spot)) return spot;
    return HIDING[spot][Math.min(pick, HIDING[spot].length - 1)];
  };
}

test("he walks, stops, turns round and goes in on the recorded ticks, and sees nobody in the recorded hiding places", async (t) => {
  for (const pick of [0, 1, 2, 3, 4]) {
    const f = await begin(t);
    const { placed, first, walk, faces, ended } = follow(f, hidden(pick));
    assert.equal(h.stage(f), 8, `hiding places ${pick}: ${ended} ticks in, he at ${walk.at(-1)}, the player at ${tile(f.player)}`);
    assert.equal(first - placed, 1, "he sets off a tick after the player is put beside Noah");
    for (const [index, [at, arrives, turns, leaves, side]] of STOPS.entries()) {
      const step = walk.findIndex(([here]) => here === at);
      assert.equal(walk[step][1], arrives, `stop ${index + 1}: arrives`);
      assert.equal(walk[step + 1][1], leaves, `stop ${index + 1}: walks on`);
      const [x, y] = at.split(",").map(Number);
      const look = { west: [-1, 0], north: [0, 1], east: [1, 0] }[side];
      assert.deepEqual(faces[index], [turns, x + look[0], y + look[1]], `stop ${index + 1}: turns ${side}`);
    }
    assert.deepEqual(walk.at(-1), ["3259,3400", AT_DOOR]);
    assert.equal(ended, STAGE_8);
  }
});

test("townspeople on his way do not hold him up", async (t) => {
  const f = await begin(t);
  for (const at of [[3242, 3405, 0], [3249, 3393, 0]]) h.spawn(f, N.GUARD_196, at);
  const { walk, ended } = follow(f, hidden(0));
  assert.ok(walk.some(([here]) => here === "3242,3405") && walk.some(([here]) => here === "3249,3393"));
  assert.equal(ended, STAGE_8);
});

test("the player starts the tail where every recording has them", async (t) => {
  const f = await begin(t);
  for (let i = 0; i < 3; i++) tick(f);
  assert.equal(tile(f.player), START);
});

/** The end of a tail he won: what the client is sent from the tick he notices, in ticks since then. */
async function failed(f, plan) {
  const sent = [];
  const sender = f.player.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text, ...rest) => { sent.push([f.tick, text]); return typed(type, text, ...rest); };
  const song = sender.sendSong.bind(sender);
  sender.sendSong = (id, ...rest) => { sent.push([f.tick, "song"]); return song(id, ...rest); };
  const shout = f.guard.forceChat.bind(f.guard);
  f.guard.forceChat = (text) => { sent.push([f.tick, `says ${text}`]); return shout(text); };
  follow(f, plan);
  const noticed = f.tick;
  sent.length = 0;
  for (let i = 1; i <= 5; i++) {
    const [gone, at] = [f.guard.isRegistered(), tile(f.player)];
    tick(f);
    if (gone && !f.guard.isRegistered()) sent.push([f.tick, "guard gone"]);
    if (at !== tile(f.player)) sent.push([f.tick, `moved ${tile(f.player)}`]);
  }
  return { sent: sent.map(([at, what]) => `${at - noticed} ${what}`), last: f.faces.at(-1), noticed };
}

test("he turns to a player beside him, shouts, and the player is back beside Alina and Noah (7c77a94f t8133-8144)", async (t) => {
  const f = await begin(t);
  // They run up to him while he walks: a tile away at (3243, 3418).
  const { sent, last, noticed } = await failed(f, (here, ticks) => (here === "3243,3418" ? [3242, 3419] : ticks < 38 ? [3233, 3427] : null));
  assert.deepEqual([last[1], last[2]], [3242, 3419]);
  assert.equal(noticed - last[0], 0);
  assert.equal(h.stage(f), 6);
  assert.deepEqual(sent, [
    "1 says Hey! What are you doing?", "1 Guard|Hey! What are you doing?", "1 You failed to stay hidden from the guard.",
    "3 guard gone", "3 moved 3225,3427", "4 song", "5 You failed to stay hidden from the guard.",
  ]);
  assert.equal(h.shown(f).text, "You failed to stay hidden from the guard.");
  await h.continueLine(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);

  // Alina's talk starts it again, from the same place (7c77a94f t8144-8153).
  await h.talk(f, own(f).find((npc) => npc.getId() === N.ALINA));
  assert.equal(h.shown(f).text, "That was quite a large bag that guard was carrying. I wonder where he's taking it...");
  await h.continueLine(f);
  for (let i = 0; i < 6; i++) tick(f);
  assert.equal(tile(f.player), START);
  assert.ok(own(f).some((npc) => npc.getId() === N.GUARD_185));
  assert.equal(h.stage(f), 6);
});

test("looking back he sees a player in his view, from the tick after he turns (7c77a94f t8230-8232)", async (t) => {
  const f = await begin(t);
  const plan = hidden(0);
  const seen = follow(f, (here, ticks) => (ticks >= STOPS[2][1] + 2 ? [3241, 3402] : plan(here, ticks)));
  assert.equal(seen.ended === undefined, false);
  const turned = seen.faces.find(([, x, y]) => x === 3240 && y === 3401);
  assert.equal(turned[0], STOPS[2][2]);
  assert.deepEqual(seen.faces.at(-1), [STOPS[2][2] + 1, 3241, 3402]);

  // Out of view again before he turns, they are not seen.
  const quick = await begin(t);
  const passed = follow(quick, (here, ticks) => (ticks >= 12 && ticks < 16 ? [3235, 3430] : plan(here, ticks)));
  assert.equal(h.stage(quick), 8, `${passed.ended}`);
});

test("a player who falls behind has lost him; one who teleports away stays where they are", async (t) => {
  const f = await begin(t);
  const { sent } = await failed(f, (_here, ticks) => (ticks < 41 ? [3233, 3427] : null));
  assert.deepEqual(sent, [
    "1 You failed to stay close enough to the guard.", "3 guard gone", "3 moved 3225,3427", "4 song",
    "5 You failed to stay close enough to the guard.",
  ]);
  assert.equal(h.shown(f).text, "You failed to stay close enough to the guard.");

  const away = await begin(t);
  follow(away, (_here, ticks) => (ticks < 20 ? [3233, 3427] : [3213, 3466]));
  for (let i = 0; i < 8; i++) tick(away);
  assert.equal(tile(away.player), "3213,3466");
  assert.equal(h.stage(away), 6);
  assert.equal(away.guard.isRegistered(), false);
  assert.ok(away.messages.some(({ text }) => text === "You failed to stay close enough to the guard."));
});

test("he does not notice one whom a death or a teleport already has: the tail is over, and they are held for that alone", async (t) => {
  const HOME = [3222, 3218, 0];
  const ways = { death: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); } };
  for (const type of ["NORMAL", "TELE_TAB", "ANCIENT"]) {
    ways[type] = (f) => core.TeleportHandler.teleport(f.player, new core.Location(...HOME), core.TeleportType[type], false);
  }
  for (const [way, leave] of Object.entries(ways)) {
    const f = await begin(t);
    for (let i = 0; i < 12; i++) tick(f);
    const said = [], shout = f.guard.forceChat.bind(f.guard);
    f.guard.forceChat = (text) => { said.push(text); return shout(text); };
    const { x, y } = { x: f.guard.getLocation().getX(), y: f.guard.getLocation().getY() };
    f.player.moveTo(new core.Location(x + 1, y - 1, 0));
    const serial = f.player.getTeleportSerial();
    leave(f);
    for (let i = 0; i < 15; i++) {
      tick(f);
      if (f.player.isTeleportingReturn() || f.player.isDyingReturn()) assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, `${way}: ${i}`);
    }
    assert.deepEqual([said, f.guard.isRegistered(), h.stage(f), h.shown(f)], [[], false, 6, null], way);
    assert.equal(f.player.getTeleportSerial() - serial, 1, way);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, way);
  }
});

test("one who runs from him as he walks has fallen behind, from whatever distance they start", async (t) => {
  for (const start of [3230, 3229, 3228]) {
    const f = await begin(t);
    for (let i = 0; i < 6; i++) tick(f); // the fade is over
    f.player.moveTo(new core.Location(start, 3428, 0));
    for (let i = 0; i < 40 && !f.player.getAttribute("quest.children_of_the_sun.tail-fail"); i++) {
      tick(f);
      if (!f.player.getMovementQueue().isMovementBlocked()) f.player.moveTo(new core.Location(f.player.getLocation().getX() - 2, 3428, 0));
    }
    for (let i = 0; i < 8; i++) tick(f);
    assert.equal(tile(f.player), "3225,3427", `from ${start}`);
    assert.equal(h.shown(f)?.text, "You failed to stay close enough to the guard.");
  }
});

test("a login during the tail leaves it to Alina and Noah", async (t) => {
  const f = await begin(t);
  for (let i = 0; i < 12; i++) tick(f);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.stage(f), 6);
  assert.equal(own(f).some((npc) => npc.getId() === N.GUARD_185), false);
  assert.ok(own(f).some((npc) => npc.getId() === N.ALINA) && own(f).some((npc) => npc.getId() === N.SERGEANT_TOBYN));
});
