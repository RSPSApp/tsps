// From server/: node --test tests/hallowed-shard-hold.test.cjs (after yarn build).
//
// A Hallowed crystal shard takes its player to the lobby as any other teleport does (TeleportHandler): until it lands
// they stay where they are, can't be attacked and start no other teleport, and a player who dies first stays where they
// fell. Recorded (rsprox.net 3299, T25323 to T25326): the cast, the shard used up, the sound heard 5 tiles round and the
// landing 3 ticks later.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const Common = require("../plugins/minigames/hallowedsepulchre/Common.HallowedSepulchre");
const Run = require("../plugins/minigames/hallowedsepulchre/Run.HallowedSepulchre");

const SHARD = 24709, TABLET = 8007, FROM = [3222, 3228, 0], LOBBY = [2399, 5981, 0];
const SOUND = { id: 200, radius: 5 }, LANDING = 3;
/** Stepping stones in one of each floor's layouts: the tile before the first, and a stone of the row. */
const STONES = {
  2: { variant: 3, from: [2518, 5999, 2], id: 38470, at: [2518, 6001, 2] },
  5: { variant: 0, from: [2272, 5865, 0], id: 38477, at: [2272, 5863, 0] },
};
const landings = [];
let core;
before(async () => {
  ({ core } = await world.start([FROM, LOBBY]));
  core.PluginManager.createApi("ShardLandings").onCustomEvent("teleport:landed", (event) => landings.push(event));
});
after(world.stop);
const tileOf = (at) => [at.getX(), at.getY(), at.getZ()];
const at = (player) => tileOf(player.getLocation());
const walk = (player, [x, y]) => world.send(player, { type: "move", worldX: x, worldY: y, modifierFlags: 0 });
const kill = (player) => player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);

/** A player with three shards and a teleport tablet. */
function carrier(t, from) {
  const player = world.player(t, from);
  player.getInventory().adds(SHARD, 3);
  player.getInventory().adds(TABLET, 1);
  return player;
}

/** They click a shard: it is acted on in the next tick. */
async function activates(t, from = FROM) {
  const player = carrier(t, from);
  world.tick(2);
  await world.clickItem(player, SHARD, "Activate");
  return player;
}

/** The player's run, on floor 1. */
function started(player) {
  const run = Run.start(player, 0);
  assert.ok(world.until(() => run.running, 12), "on floor 1");
  return run;
}

/** On a floor, before its stepping stones, whose first they then click. */
async function atStones(t, number) {
  const player = carrier(t, LOBBY);
  const run = started(player);
  const { variant, from, id, at: tile } = STONES[number];
  const floor = Common.data.floors.find((entry) => entry.floor === number);
  run.move(floor, floor.variants[variant], from);
  world.tick(2);
  const stone = run.area.at(tile);
  await world.send(player, { type: "object_option", id, x: stone.getX(), y: stone.getY(), clickType: 1 });
  return { player, run };
}

/** Nothing holds the player any more: they can walk, be attacked and use another shard. */
async function free(player) {
  assert.deepEqual([player.isTeleportingReturn(), player.isUntargetable()], [false, false]);
  const from = at(player);
  await walk(player, [from[0] + 1, from[1]]);
  world.tick(2);
  assert.notDeepEqual(at(player), from, "walks again");
}

test("the cast, its sound for the players around and the landing, as recorded", async (t) => {
  const player = carrier(t, FROM);
  world.tick(2);
  const shown = [], sounds = [], play = core.Sounds.playAreaSound;
  for (const method of ["performAnimation", "performGraphic"]) {
    const perform = player[method];
    t.mock.method(player, method, function (effect) { if (effect) shown.push(effect.getId()); return perform.call(this, effect); });
  }
  t.mock.method(core.Sounds, "playAreaSound", function (options) {
    if (options.source === player) sounds.push({ id: options.soundId, radius: options.radius });
    return play.call(this, options);
  });
  landings.length = 0;
  await world.clickItem(player, SHARD, "Activate");
  world.tick();
  assert.equal(player.getInventory().getAmount(SHARD), 2);
  assert.deepEqual([shown, sounds], [[714, 111], [SOUND]]);
  world.tick(LANDING - 1);
  assert.deepEqual(at(player), FROM);
  world.tick();
  assert.deepEqual(at(player), LOBBY);
  assert.deepEqual(shown.slice(2), [65535], "the animation ends");
  // Content that remembers where a teleport began hears of this one too.
  assert.deepEqual(landings.map((event) => [event.player === player, tileOf(event.from), event.fromInstance, tileOf(event.to)]),
    [[true, FROM, false, LOBBY]]);
  await free(player);
});

for (const ticks of [0, 1, 2]) {
  test(`a shard, a tablet and a walk clicked ${ticks} ticks later change nothing: one shard, and the lobby`, async (t) => {
    const player = await activates(t);
    world.tick(ticks);
    await world.clickItem(player, SHARD, "Activate");
    await world.clickItem(player, TABLET, "Break");
    await walk(player, [FROM[0], FROM[1] + 5]);
    for (let tick = ticks; tick < LANDING; tick++) {
      world.tick();
      assert.deepEqual([at(player), player.isUntargetable()], [FROM, true], `tick ${tick}`);
    }
    world.tick();
    assert.deepEqual(at(player), LOBBY);
    world.tick(5);
    assert.deepEqual(at(player), LOBBY);
    assert.deepEqual([SHARD, TABLET].map((id) => player.getInventory().getAmount(id)), [2, 1]);
    await free(player);
  });

  // A hit that comes with the landing, 3 ticks after the click, lands after it, as with a teleport tablet.
  test(`a player who dies ${ticks} ticks after the click dies where they fell`, async (t) => {
    const player = await activates(t);
    world.tick(ticks);
    kill(player);
    world.tick();
    for (let i = 0; i < 4; i++) {
      assert.deepEqual(at(player), FROM, `tick ${i}`);
      world.tick();
    }
    assert.ok(world.until(() => player.getHitpoints() > 0, 12), "back alive");
    assert.notDeepEqual(at(player), LOBBY);
    world.tick(2);
    await free(player);
  });
}

test("a player who dies on a floor while a shard works dies on that floor", async (t) => {
  const player = carrier(t, LOBBY);
  const run = started(player);
  const { area } = run;
  await world.clickItem(player, SHARD, "Activate");
  world.tick();
  kill(player);
  world.tick(3);
  assert.ok(player.getPrivateArea() === area, "still there when the shard would have landed");
  assert.ok(world.until(() => player.getHitpoints() > 0, 12), "back alive");
  assert.ok(run.ended);
  world.tick(2);
  await free(player);
});

for (const ticks of [0, 1, 2, 3]) {
  test(`a shard clicked ${ticks} ticks after floor 2's stepping stones ends the run, and the player stays in the lobby`, async (t) => {
    const { player, run } = await atStones(t, 2);
    world.tick(ticks);
    await world.clickItem(player, SHARD, "Activate");
    world.tick();
    assert.ok(player.getForceMovement() || ticks === 0, "crossing the stones");
    world.tick(LANDING);
    for (let i = 0; i < 6; i++) {
      assert.deepEqual(at(player), LOBBY, `${i} ticks after the landing`);
      world.tick();
    }
    assert.ok(run.ended);
    assert.equal(player.getInventory().getAmount(SHARD), 2);
    await free(player);
  });
}

test("a teleport tablet clicked in the same tick as floor 5's stepping stones takes the player to Varrock", async (t) => {
  const { player, run } = await atStones(t, 5);
  await world.clickItem(player, TABLET, "Break");
  world.tick(5);
  assert.ok(run.ended);
  const landed = at(player);
  assert.ok(landed[0] > 3200 && landed[0] < 3225 && landed[1] > 3415 && landed[1] < 3435, `${landed}`);
  world.tick(5);
  assert.deepEqual(at(player), landed);
  await free(player);
});
