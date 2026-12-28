// Run after `yarn build`: node --test tests/troll-romance-sled-start.test.cjs
// When the sled sets off, on live's ticks. rsprox.com: a click made standing at the slope slides in the
// same tick (8fa6a7185b82467daaa48024ce01b99b tick 1999, 78796958eaa94c7f876c99f2734fd7cf tick 5947); after
// walking up, the tick after the last step (that recording ticks 5901-5902, b42dff9d4d424090bf7645134461ba64
// ticks 2248-2249, 0fa27169aa2042b38b4e7adc9fb0ff7b ticks 26072-26073 and 26136-26137).
// Real packets, whole world ticks, plugins, cache and map; `view` is the player update sent each tick.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SLOPE = 5015;
const FIRST = { slope: [2773, 3835], beside: [2773, 3836, 0], up: [2773, 3839, 0], tiles: ["2772,3834", "2770,3832"], sound: 1868, xpTick: 18 };
const SECOND = { slope: [2786, 3771], beside: [2786, 3772, 0], up: [2786, 3776, 0], tiles: ["2785,3770", "2783,3768"], sound: 1863, xpTick: 28 };
const WALK = 1;
const BUSY_VARBIT = 12393;
let core, I;

before(async () => {
  h.key = "troll_romance";
  await h.setup([[2773, 3836], [2786, 3771], [2794, 3719], [2899, 3555]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

const where = (f) => `${f.player.getLocation().getX()},${f.player.getLocation().getY()}`;
const xp = (f) => f.player.getSkillManager().getExperience(core.Skill.AGILITY);
const weapon = (f) => f.player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
const sounds = (f, from = 0) => f.calls.filter((call) => call.name === "sendSoundEffect" && call.tick >= from).map((call) => call.args[0]);

/** A player on the mountain wearing the waxed sled (or not), ticking with the world. */
function rider(t, at, { stage = 25, sled = true, items = [] } = {}) {
  const f = h.actor(t, { stage, at, items, done: ["death_plateau", "troll_stronghold"] });
  const session = f.player.getSession();
  const link = f.connection;
  session.setTurnPacketProcessor(() => link.processTurnPackets(), () => link.hasTurnInput(), () => link.lastQueuedWorldClick());
  f.player.getSkillManager().setMaxLevels(core.Skill.AGILITY, 60);
  f.player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 60, false);
  if (sled) f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.SLED_2, 1));
  const createView = session.createPlayerView.bind(session);
  session.createPlayerView = (target, ...rest) => {
    const view = createView(target, ...rest);
    if (target === f.player) f.view = view;
    return view;
  };
  const chat = f.player.forceChat.bind(f.player);
  f.overhead = [];
  f.player.forceChat = (text) => { f.overhead.push([f.tick, text]); return chat(text); };
  return f;
}
async function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    await core.World.process();
  }
}
const click = (f, [x, y]) => f.connection.dispatch([{ type: "object_option", id: SLOPE, x, y, clickType: 1 }]);
const pace = (f) => f.view.temporaryMovementType;

for (const [name, slope] of [["first", FIRST], ["second", SECOND]]) {
  test(`the ${name} slope, clicked from beside it, slides in the same tick`, async (t) => {
    const f = rider(t, slope.beside);
    await tick(f, 3);
    const before = xp(f);
    await click(f, slope.slope);
    await tick(f);
    const start = f.tick;
    assert.equal(where(f), slope.tiles[0]);
    assert.ok(sounds(f, start).includes(slope.sound));
    assert.equal(pace(f), WALK, "the first two tiles at walking speed");
    assert.equal(f.view.faceDirection, undefined, "no turn to the slope");
    await tick(f);
    assert.equal(where(f), slope.tiles[1]);
    assert.equal(pace(f), undefined);
    const busy = () => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === BUSY_VARBIT && call.tick >= start)
      .map((call) => [call.tick - start, call.args[1]]);
    assert.deepEqual(busy(), [[1, 1]]);
    await tick(f, slope.xpTick - 2);
    assert.equal(xp(f), before, "no experience before the ride ends");
    await tick(f);
    assert.equal(xp(f) - before, 25);
    assert.deepEqual(busy(), [[1, 1], [slope.xpTick, 0]]);
  });

  test(`the ${name} slope, walked up to, slides the tick after the last step`, async (t) => {
    const f = rider(t, slope.up);
    await tick(f, 3);
    await click(f, slope.slope);
    const [x, y] = slope.beside;
    for (let i = 0; i < 6 && where(f) !== `${x},${y}`; i++) await tick(f);
    assert.equal(where(f), `${x},${y}`, "walked up to the slope");
    assert.equal(sounds(f).includes(slope.sound), false);
    await tick(f);
    assert.equal(where(f), slope.tiles[0]);
    assert.ok(sounds(f, f.tick).includes(slope.sound));
    assert.equal(f.view.faceDirection, undefined);
  });
}

test("the second ride's last two tiles are at walking speed too (b42dff9d t2275, 78796958 t5973)", async (t) => {
  const f = rider(t, SECOND.beside);
  await tick(f, 3);
  await click(f, SECOND.slope);
  const paces = [];
  for (let i = 0; i < 28; i++) { await tick(f); if (pace(f) === WALK) paces.push([i, where(f)]); }
  assert.deepEqual(paces, [[0, "2785,3770"], [26, "2794,3719"]]);
});

test("each ride turns back to the clicked slope (rsprox 243/923733 t2018, 243/923509 t5921, t5974)", async (t) => {
  for (const [slope, faceTick] of [[FIRST, 19], [SECOND, 27]]) {
    const f = rider(t, slope.beside);
    await tick(f, 3);
    await click(f, slope.slope);
    const faces = [];
    const face = f.player.setPositionToFace.bind(f.player);
    f.player.setPositionToFace = (tile) => { if (tile) faces.push([f.tick, tile.getX(), tile.getY()]); return face(tile); };
    const start = f.tick + 1;
    await tick(f, faceTick + 2);
    assert.deepEqual(faces.at(-1), [start + faceTick, ...slope.slope]);
  }
});

test("two clicks in one tick, and more on the way down, are one ride", async (t) => {
  const f = rider(t, FIRST.beside);
  await tick(f, 3);
  const before = xp(f);
  await click(f, FIRST.slope);
  await click(f, FIRST.slope);
  await tick(f);
  await click(f, FIRST.slope);
  await tick(f);
  assert.equal(where(f), FIRST.tiles[1]);
  await f.connection.dispatch([{ type: "move", worldX: 2773, worldY: 3830, modifierFlags: 0, run: false }]);
  await tick(f, 25);
  assert.equal(where(f), "2790,3794");
  assert.equal(xp(f) - before, 25);
  assert.equal(f.overhead.filter(([, text]) => text === "Here we go!").length, 1);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("without the sled on, or walking off before the slope, nothing starts", async (t) => {
  const f = rider(t, FIRST.beside, { sled: false });
  await tick(f, 3);
  await click(f, FIRST.slope);
  await tick(f, 3);
  assert.equal(where(f), "2773,3836");
  assert.ok(f.messages.some(({ text }) => text === "You need to be riding a waxed sled to slide down here."));

  const g = rider(t, FIRST.up);
  await tick(g, 3);
  await click(g, FIRST.slope);
  await tick(g);
  await g.connection.dispatch([{ type: "move", worldX: 2773, worldY: 3839, modifierFlags: 0, run: false }]);
  await tick(g, 6);
  assert.equal(where(g), "2773,3839");
  assert.equal(g.overhead.length, 0);
});

test("a death or a logout on the ride's first tick ends it at the bottom, once", async (t) => {
  const f = rider(t, FIRST.beside);
  await tick(f, 3);
  const before = xp(f);
  await click(f, FIRST.slope);
  await tick(f);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(where(f), "2790,3794");
  assert.equal(xp(f) - before, 25);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);

  const g = rider(t, FIRST.beside);
  await tick(g, 3);
  const start = xp(g);
  await click(g, FIRST.slope);
  await tick(g);
  g.player.setHitpoints(0);
  g.player.appendDeath();
  await tick(g, 12);
  assert.equal(xp(g) - start, 25);
  assert.equal(g.player.getMovementQueue().isMovementBlocked(), false);
  assert.notEqual(weapon(g)?.getId(), I.SLED_2, "not left riding away from the mountain");
});

test("a teleport begun before the click takes the player away without a ride", async (t) => {
  const f = rider(t, FIRST.beside, { items: [I.GAMES_NECKLACE_8] });
  await tick(f, 3);
  const { TeleportHandler, TeleportType } = core;
  assert.ok(TeleportHandler, "the core's teleport handler");
  TeleportHandler.teleport(f.player, new core.Location(2899, 3555, 0), TeleportType.JEWELLERY_RUB ?? TeleportType.NORMAL, false);
  await tick(f);
  await click(f, FIRST.slope);
  await tick(f, 12);
  assert.equal(where(f), "2899,3555");
  assert.equal(f.overhead.length, 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});
