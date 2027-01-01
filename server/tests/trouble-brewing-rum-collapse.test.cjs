// Run after `yarn build`: node --test tests/trouble-brewing-rum-collapse.test.cjs
// The way to the lobby after a drink of rum: the fall, the black screen and waking up, and everything that can come between.
// The ticks are inferred from the Wiki's two animations (docs/trouble-brewing.md). Real client bytes and World.process.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ShutdownDeaths } = require("../dist/game/task/impl/ShutdownDeaths");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const Common = require("../plugins/minigames/troublebrewing/Common.TroubleBrewing");

const START = [3213, 3424, 0], FROM = "3213,3424,0", LOBBY = "3816,3024,0";
const GOD_WARS = [2882, 5310, 2];
const RED = 8940, BLUE = 8941;
const LYING = 836, RESET = 65535, OVERLAY = (161 << 16) | 1;
const FALL = 3, BLACK = 5, LAND = 8, OPEN = 10, STAND = 13;
const TICKS = Array.from({ length: STAND - 1 }, (_, i) => i + 1);
let core;
before(async () => {
  await h.setup([START, GOD_WARS, [3816, 3024, 0]], { definitions: true });
  core = h.core;
});
after(h.teardown);

const hi = (v) => (v >> 8) & 255, lo = (v) => v & 255, add = (v) => (v + 128) & 255;
const click = (f, bytes) => f.connection.dispatch(decodeClientPackets(Buffer.from(bytes)));
const walk = (f, x, y) => click(f, [16, hi(y), add(y), 0, hi(x), add(x), 128, 0]);
const go = (ticks) => { for (let i = 0; i < ticks; i++) core.World.process(); };

/** A player who has just drunk: `go(n)` from here is n ticks after the drink. */
async function drunk(t, id = RED, { bottles = 1, prepare = null, at = START } = {}) {
  const f = h.actor(t, { at }), { player } = f, sender = player.getPacketSender();
  player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets(), () => f.connection.hasTurnInput());
  const emit = h.PM.emitCustomEvent.bind(h.PM);
  t.mock.method(Common.api, "emitCustomEvent", (name, e) => {
    if (name === "quest:is-complete" && e.key === "cabin_fever") e.complete = true;
    else emit(name, e);
  });
  for (let i = 0; i < bottles; i++) player.getInventory().add(new core.Item(id, 1));
  go(2);
  const seen = [], drinkTick = () => core.World.getProcessCycle() - f.drank;
  const note = (what) => seen.push([drinkTick(), what]);
  const animate = player.performAnimation, mount = sender.mountSubInterface, close = sender.closeSubInterfaceMount, chat = player.forceChat;
  player.performAnimation = function (a) { if (a) note(a.getId()); return animate.call(this, a); };
  player.forceChat = function (line) { note(line); return chat.call(this, line); };
  sender.mountSubInterface = function (uid, group, type, options) {
    if (uid === OVERLAY) note(`${group} ${options?.postScripts?.[0]?.args.slice(1, 4)}`);
    return mount.call(this, uid, group, type, options);
  };
  sender.closeSubInterfaceMount = function (m) { if (m.targetUid === OVERLAY) note("closed"); return close.call(this, m); };
  Object.assign(f, {
    seen,
    rum: () => player.getInventory().getAmount(id),
    at: () => Common.key(player.getLocation()),
    saved: () => Common.key(PlayerSave.fromPlayer(player).getPosition()),
    over: () => sender.getSubInterfaceAt(OVERLAY)?.groupId,
    held: () => player.getMovementQueue().isMovementBlocked(),
    async drink() {
      const slot = player.getInventory().getSlotForItemId(id);
      const op = [2, 3, 4, 6, 7][core.CacheDefinitions.getItem(id).inventoryActions.indexOf("Drink")];
      await click(f, [91, 0, 149, 0, 0, hi(slot), lo(slot), hi(id), lo(id), op]);
    },
  });
  await prepare?.(f);
  await f.drink();
  f.drank = core.World.getProcessCycle() + 1;
  go(1);
  assert.equal(f.rum(), bottles - 1, "the bottle is drunk");
  return f;
}

/** On their feet in the lobby, under an open screen, free to walk, one bottle the poorer. */
async function awake(f, bottles = 0) {
  assert.equal(f.at(), LOBBY);
  assert.equal(f.over(), undefined, "nothing over the screen");
  assert.equal(f.held(), false, "free to walk");
  assert.equal(f.player.isUntargetable(), false);
  assert.equal(f.player.isTeleportingReturn(), false);
  assert.equal(f.seen.filter(([, what]) => typeof what === "number").at(-1)[1], RESET, "on their feet");
  assert.equal(f.rum(), bottles);
  await walk(f, 3816, 3026);
  go(3);
  assert.notEqual(f.at(), LOBBY, "they walk");
}

for (const [id, sequence, line] of [[RED, 4329, "Oh gods! It tastes like burning!"], [BLUE, 4330, "My liver! My liver is melting!"]]) {
  test(`${id}: they fall with the line, the screen goes black, they land lying, it opens, they stand up`, async (t) => {
    const f = await drunk(t, id);
    const places = [];
    for (let tick = 1; tick <= STAND; tick++) {
      go(1);
      places.push(f.at());
      assert.equal(f.held(), tick < STAND, `held at ${tick}`);
    }
    assert.deepEqual(f.seen, [[0, sequence], [FALL, LYING], [FALL, line], [BLACK, "174 255,0,0"], [OPEN, "174 0,0,255"],
      [STAND, "closed"], [STAND, RESET]]);
    assert.equal(places.indexOf(LOBBY) + 1, LAND);
    await awake(f);
  });
}

test("the fall is a sequence that holds its last frame through the landing", () => {
  const seq = core.CacheDefinitions.getSeq(LYING);
  const falling = seq.frameLengths.slice(0, -1).reduce((sum, cycles) => sum + cycles, 0);
  assert.ok(falling <= (BLACK - FALL) * 30, "down before the black");
  assert.ok(seq.frameLengths.at(-1) >= (STAND - FALL) * 30, "down until they stand");
  assert.notEqual(seq.priority, 1, "the client ends a sequence of priority 1 on a move");
});

for (const tick of TICKS) {
  test(`logging out ${tick} ticks after the drink leaves them in the lobby, the rum spent once`, async (t) => {
    const f = await drunk(t);
    go(tick);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.equal(f.saved(), LOBBY);
    assert.equal(f.rum(), 0);
    assert.equal(f.over(), undefined);
  });

  test(`a server stop ${tick} ticks after the drink saves the lobby, and called off the trip goes on`, async (t) => {
    const f = await drunk(t);
    go(tick);
    h.PM.emitServerShutdown({ timestamp: Date.now() });
    assert.equal(f.saved(), LOBBY);
    assert.equal(f.at(), tick < LAND ? FROM : LOBBY, "the save moves nobody");
    go(STAND - tick);
    assert.equal(f.seen.filter(([, what]) => what === LYING).length, 1);
    await awake(f);
  });

  test(`a death ${tick} ticks after the drink takes the black away and is not stood up from`, async (t) => {
    const f = await drunk(t);
    go(tick);
    f.player.setHitpoints(0);
    f.player.appendDeath();
    const before = f.seen.length;
    go(1);
    assert.equal(f.over(), undefined);
    assert.equal(f.seen.slice(before).some(([, what]) => what === RESET), false);
    go(15);
    assert.equal(f.player.isDyingReturn(), false, "respawned");
    assert.notEqual(f.at(), tick < LAND ? FROM : LOBBY);
    assert.equal(f.held(), false);
    assert.equal(f.player.isUntargetable(), false);
    assert.equal(f.over(), undefined);
    assert.equal(f.rum(), 0);
  });

  test(`a death ${tick} ticks after the drink that a server stop finishes is saved at the respawn`, async (t) => {
    const f = await drunk(t);
    go(tick);
    f.player.setHitpoints(0);
    f.player.appendDeath();
    h.PM.emitServerShutdown({ timestamp: Date.now() });
    ShutdownDeaths.finish();
    const respawn = f.at();
    assert.notEqual(respawn, LOBBY);
    assert.equal(f.saved(), respawn);
    ShutdownDeaths.resume();
    go(STAND);
    assert.equal(f.held(), false);
    assert.equal(f.player.isUntargetable(), false);
    assert.equal(f.over(), undefined);
  });

  test(`another item's hold let go ${tick} ticks after the drink doesn't set them walking`, async (t) => {
    const f = await drunk(t), queue = f.player.getMovementQueue();
    go(tick);
    queue.setBlockMovement(true);
    queue.setBlockMovement(false);
    go(1);
    assert.equal(f.held(), tick + 1 < STAND);
    go(STAND - tick - 1);
    await awake(f);
  });

  test(`Drink on a second bottle ${tick} ticks after the first spends nothing`, async (t) => {
    const f = await drunk(t, RED, { bottles: 2 });
    go(tick);
    await f.drink();
    go(STAND - tick);
    await awake(f, 1);
  });
}

test("a hold somebody else has as they stand up stays theirs", async (t) => {
  const f = await drunk(t), queue = f.player.getMovementQueue();
  go(STAND - 1);
  queue.setBlockMovement(true);
  go(1);
  assert.equal(f.held(), true);
  queue.setBlockMovement(false);
  await awake(f);
});

// Animations the client does not show over the fall (forced priority 10): a push's, two emotes, eating, a teleport's. And one it does.
const WEAKER = [734, 855, 862, 829, 714], STRONGER = 28;
test("the client keeps the fall over the weaker animations, not over the stronger one", () => {
  const priority = (id) => core.CacheDefinitions.getSeq(id).forcedPriority;
  for (const id of WEAKER) assert.ok(priority(id) < priority(LYING), `${id}`);
  assert.ok(priority(STRONGER) >= priority(LYING));
});

for (const tick of TICKS) {
  for (const own of [-1, ...WEAKER, STRONGER]) {
    test(`pushed aside ${tick} ticks after the drink (animation ${own}), they end on their feet`, async (t) => {
      const f = await drunk(t), { player } = f;
      go(tick);
      const from = player.getLocation().clone();
      const push = new core.ForceMovement(from, new core.Location(1, 0, 0), 0, 30, 1, own);
      player.setForceMovement(push);
      if (own >= 0) player.performAnimation(new core.Animation(own));
      player.moveTo(from.clone().add(1, 0));
      go(1);
      const shown = () => f.seen.filter(([, what]) => typeof what === "number").at(-1)[1];
      if (own === STRONGER && tick + 1 !== LAND) assert.equal(shown(), own, "the push keeps its own animation");
      if (own !== STRONGER && tick + 1 >= LAND) assert.equal(shown(), RESET, "up at once");
      player.setForceMovement(null);
      go(STAND - tick);
      assert.equal(f.at(), tick < LAND ? LOBBY : "3817,3024,0");
      // A stronger one that begins as they land plays on over the landing: it has taken the fall's place.
      assert.equal(shown(), tick + 1 >= LAND && own === STRONGER ? own : RESET);
      assert.equal(f.held(), false);
      assert.equal(f.player.isUntargetable(), false);
      assert.equal(f.over(), undefined);
    });
  }
}

for (const tick of TICKS) {
  test(`food eaten ${tick} ticks after the drink leaves nobody lying`, async (t) => {
    const LOBSTER = 379;
    const f = await drunk(t, RED, { prepare: ({ player }) => player.getInventory().add(new core.Item(LOBSTER, 1)) });
    go(tick);
    const slot = f.player.getInventory().getSlotForItemId(LOBSTER);
    await click(f, [91, 0, 149, 0, 0, hi(slot), lo(slot), hi(LOBSTER), lo(LOBSTER), 2]);
    go(STAND - tick);
    assert.ok(f.seen.some(([at, what]) => at === STAND && what === RESET), "up on the same tick as ever");
    assert.equal(f.at(), LOBBY);
    assert.equal(f.held(), false);
    assert.equal(f.over(), undefined);
  });
}

for (const tick of [LAND, BLACK + 4, OPEN, STAND - 1]) {
  test(`moved away ${tick} ticks after the drink, they get up there under an open screen`, async (t) => {
    const f = await drunk(t);
    go(tick);
    f.player.moveTo(new core.Location(...START));
    go(2);
    assert.equal(f.at(), FROM);
    assert.equal(f.over(), undefined);
    assert.equal(f.held(), false);
    assert.equal(f.seen.at(-1)[1], RESET);
  });
}

for (const group of [174, 96]) {
  test(`what lay over the screen already (${group}) gives way to the black, and nothing is left`, async (t) => {
    const f = await drunk(t, RED, {
      prepare: ({ player }) => player.getPacketSender().mountSubInterface(OVERLAY, group, 1),
    });
    go(BLACK);
    assert.equal(f.over(), 174);
    assert.deepEqual(f.seen.at(-1), [BLACK, "174 255,0,0"]);
    go(STAND - BLACK);
    await awake(f);
  });
}

test("the God Wars Dungeon's overlay gives way, and leaving the dungeon doesn't open the black early", async (t) => {
  let before = null;
  const f = await drunk(t, RED, { at: GOD_WARS, prepare: ({ player }) => { before = player.getPacketSender().getSubInterfaceAt(OVERLAY)?.groupId; } });
  assert.equal(before, 406);
  for (let tick = 1; tick < STAND; tick++) {
    go(1);
    assert.equal(f.over(), tick < BLACK ? 406 : 174, `over the screen at ${tick}`);
  }
  assert.deepEqual(f.seen.filter(([, what]) => String(what).startsWith("174")).map(([tick]) => tick), [BLACK, OPEN],
    "the dungeon closes only its own overlay, so the black is never mounted again");
  go(1);
  await awake(f);
});

test("a layer somebody opened over the black and closed again leaves it black", async (t) => {
  const f = await drunk(t), sender = f.player.getPacketSender();
  go(BLACK + 1);
  const other = sender.mountSubInterface(OVERLAY, 303, 1);
  go(1);
  assert.equal(sender.getSubInterfaceAt(OVERLAY), other);
  sender.closeSubInterfaceMount(other);
  go(1);
  assert.equal(f.over(), 174);
  go(STAND - BLACK - 3);
  await awake(f);
});

test("what somebody else opens over the black is left to them", async (t) => {
  const f = await drunk(t);
  go(BLACK + 1);
  const other = f.player.getPacketSender().mountSubInterface(OVERLAY, 303, 1);
  go(STAND - BLACK);
  assert.equal(f.player.getPacketSender().getSubInterfaceAt(OVERLAY), other);
  assert.equal(f.held(), false);
});
