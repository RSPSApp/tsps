// Real-engine entry-point checks for the Enakhra's Lament bug fixes:
// - a limb door's lock plays its scene in a copy of the top floor as rsprox
//   243/923317 has it and puts the player back at the door, which then opens
//   for that player alone; a real logout during the scene saves at the door;
// - item use on the map statue multiloc progresses body, chisel and head
//   without replacing the statue with an owner flat ground;
// - the sand pile and recorded secret entrance transitions land clear of
//   obstacles for all four tunnels;
// - each action sends the line, animation and sound of rsprox recording 7471478c;
// - the magic barrier is crossed on foot both ways and stays solid otherwise.
// Run from server/: node --test tests/enakhras-lament-world.test.cjs
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');

const DOOR = 11066;       // right arm, north door
const OPEN_DOOR = 11067;  // its actionless open leaf
const DOOR_X = 3126, DOOR_Y = 9337;
const STATUE_PARENT = 10952;
const STATUE_TILE = [3189, 2925, 0];

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([
    [DOOR_X, DOOR_Y], [3190, 2925], [3148, 2937], [3194, 2925], [3189, 2888], [3146, 2908],
    [3124, 9329], [3087, 9333], [3120, 9289], [3081, 9306], [3104, 9312], [3104, 9319],
  ]);
});
after(() => h.teardown());

const where = (f) => {
  const at = f.player.getLocation();
  return [at.getX(), at.getY(), at.getZ()];
};
const objectsAt = (id, x, y, z = 0) => [...h.core.World.getObjects()]
  .filter((o) => o.getId() === id && o.getLocation().getX() === x && o.getLocation().getY() === y && o.getLocation().getZ() === z);

const TILE = {
  north: [3127, 9337, 0], 'north-west': [3079, 9335, 0], 'south-west': [3081, 9287, 0], 'south-east': [3129, 9289, 0],
};
const DOORS = {
  north: [11066, [3126, 9337], 'STONE_RIGHT_ARM', 1 << 11, 86, 19],
  'north-west': [11068, [3079, 9334], 'STONE_LEFT_LEG', 1 << 10, 1555, 41],
  'south-west': [11064, [3082, 9287], 'STONE_LEFT_ARM', 1 << 9, 86, 38],
  'south-east': [11070, [3129, 9290], 'STONE_RIGHT_LEG', 1 << 8, 1555, 27],
};
const BITS = 'quest.enakhras_lament.bits';
const boulders = (f) => [1598, 1599, 1600, 1601].map((id) => f.player.getPacketSender().getVarbit(id));
const ALL_LOCKS = 0b1111 << 8;
const Z_LOCK = 1 << 25;
/** [limbs of a door carried, whether its lock is set] */
const lockOf = (f, side) => {
  const [, , limb, bit] = DOORS[side];
  return [f.player.getInventory().getAmount(h.core.ItemIdentifiers[limb]), ((f.player.getAttribute(BITS) ?? 0) & bit) !== 0];
};

/** [Z sigils carried, whether its lock is set, the quest's stage] */
const sigilOf = (f) => [f.player.getInventory().getAmount(h.core.ItemIdentifiers.Z_SIGIL),
  ((f.player.getAttribute(BITS) ?? 0) & Z_LOCK) !== 0, h.stage(f)];

/** Fits the limb and continues "Ow, my head...": the scene's own clock starts on that tick. */
async function startScene(t, side, { items = [DOORS[side][2]], attributes } = {}) {
  const [door, tile] = DOORS[side];
  const f = h.actor(t, { stage: 12, items: items.map((name) => h.core.ItemIdentifiers[name]), at: TILE[side], attributes });
  const lines = [];
  const chat = h.core.NpcDialogue.sendDialogueChatLine;
  h.core.NpcDialogue.sendDialogueChatLine = (player, speaker, text) => {
    if (player === f.player) lines.push([f.tick, `${speaker}: ${text}`]);
    return chat.call(h.core.NpcDialogue, player, speaker, text);
  };
  t.after(() => { h.core.NpcDialogue.sendDialogueChatLine = chat; });
  await h.clickObject(f, door, tile);
  const held = () => f.player.getMovementQueue().blockMovement;
  for (let i = 0; i < 8 && !held(); i++) await h.continueLine(f);
  assert.ok(held(), 'the scene holds the player');
  const start = f.tick;
  lines.length = 0;
  return { f, start, lines, until: (tick) => { while (f.tick < start + tick) h.tick(f); } };
}

/** The cast, on the temple's own tiles: the copy of plane 3 keeps every tile's place in its chunk. */
const cast = (f) => {
  const area = f.player.getArea();
  return [...h.core.World.getNpcs()].filter((npc) => npc.getOwner?.() === f.player && npc.getArea?.() === area)
    .map((npc) => {
      const at = area.toSource(npc.getLocation());
      return [npc.getId(), at.getX(), at.getY()];
    });
};

test('the north limb door plays its scene, then opens only for its player', async (t) => {
  const bystander = h.actor(t, { stage: 12, at: [DOOR_X + 1, DOOR_Y, 0] });
  const { f, lines, until } = await startScene(t, 'north');
  assert.deepEqual(where(f), TILE.north, 'the player is at the door while the screen goes dark');
  until(7);
  const area = f.player.getArea();
  const at = area.toSource(f.player.getLocation());
  assert.deepEqual([at.getX(), at.getY()], [3129, 9327]);
  assert.deepEqual(cast(f), [[3581, 3130, 9328]], 'Enakhra stands on the top floor');
  until(18);
  assert.deepEqual(boulders(f), [0, 0, 0, 0], 'east stays shut until the first limb scene finishes');
  until(19);
  assert.deepEqual(boulders(f), [0, 1, 0, 0], 'the first arm lock opens only east');
  assert.deepEqual(lines.map(([, line]) => line), ["Enakhra: At last, it's complete. A temple fit for my lord."]);
  assert.deepEqual(where(f), TILE.north, 'the player is back at the door');
  assert.equal(f.player.getArea(), null);
  assert.equal(h.shown(f), null, 'the last line is gone');
  assert.equal(h.core.ObjectManager.ownedObjectsShownTo(f.player).length, 0, 'the door is still shut');

  await h.dispatch(f, { type: 'object_option', id: DOOR, x: DOOR_X, y: DOOR_Y, clickType: 1 });
  assert.deepEqual(where(f), [DOOR_X, DOOR_Y, 0], 'the click walks its player through');
  assert.ok(h.core.ObjectManager.hiddenMapObjectsFor(f.player).some((o) => o.getId() === DOOR
    && o.getLocation().getX() === DOOR_X && o.getLocation().getY() === DOOR_Y),
  'the shared closed leaf is hidden for the opener');
  assert.ok(h.core.ObjectManager.ownedObjectsShownTo(f.player).some((o) => o.getId() === OPEN_DOOR
    && o.getLocation().getX() === DOOR_X + 1 && o.getLocation().getY() === DOOR_Y),
  'the open leaf is an owner-only object on the next tile');
  assert.equal(h.core.ObjectManager.hiddenMapObjectsFor(bystander.player).length, 0, 'a bystander keeps the closed door');
  assert.equal(h.core.ObjectManager.ownedObjectsShownTo(bystander.player).length, 0, 'a bystander sees no open leaf');

  await h.dispatch(bystander, { type: 'move', worldX: DOOR_X - 1, worldY: DOOR_Y, modifierFlags: 0, run: false });
  h.ticks(bystander, 4);
  assert.ok(bystander.player.getLocation().getX() > DOOR_X, 'a bystander cannot walk through another player\'s open quest door');

  await h.dispatch(f, { type: 'object_option', id: DOOR, x: DOOR_X, y: DOOR_Y, clickType: 1 });
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.core.ObjectManager.hiddenMapObjectsFor(f.player).length, 0, 'logout restores the map door');
  assert.equal(h.core.ObjectManager.ownedObjectsShownTo(f.player).length, 0, 'logout removes the owner open leaf');
});

test('the north-west scene: three knights fall one by one and the last is left to the ice', async (t) => {
  const { f, start, lines, until } = await startScene(t, 'north-west');
  until(10);
  assert.deepEqual(cast(f).sort(), [[3583, 3089, 9337], [3583, 3089, 9338], [3583, 3090, 9337], [3583, 3090, 9338]]);
  until(12);
  assert.ok(cast(f).some(([id, x, y]) => id === 3581 && x === 3085 && y === 9337), 'Enakhra appears after the knight\'s line');
  until(26);
  assert.equal(cast(f).filter(([id]) => id === 3583).length, 2);
  until(30);
  assert.deepEqual(cast(f).filter(([id]) => id === 3583), [[3583, 3089, 9337]]);
  until(41);
  assert.deepEqual(where(f), TILE['north-west']);
  assert.deepEqual(lines.map(([tick]) => tick - start), [7, 15, 24, 28, 34], 'each line on its recorded tick');
});

test('the south-west scene: Akthanakos walks off south', async (t) => {
  const { f, start, lines, until } = await startScene(t, 'south-west');
  until(20);
  assert.deepEqual(cast(f), [[3581, 3079, 9296], [3582, 3079, 9294]]);
  until(30);
  // The harness ticks players only.
  const akthanakos = [...h.core.World.getNpcs()].find((npc) => npc.getId() === 3582 && npc.getOwner?.() === f.player);
  for (let i = 0; i < 3; i++) {
    h.tick(f);
    akthanakos.getMovementQueue().process();
  }
  assert.deepEqual(cast(f), [[3581, 3079, 9296], [3582, 3079, 9291]]);
  until(38);
  assert.deepEqual(where(f), TILE['south-west']);
  assert.deepEqual(lines.map(([tick]) => tick - start), [9, 14, 19, 24, 33]);
});

test('the south-east scene: the bones rise as a skeleton and fall apart again', async (t) => {
  const { f, start, lines, until } = await startScene(t, 'south-east');
  const bonepile = () => [...h.core.World.getObjects()].filter((o) => o.getId() === 11157 && o.getPrivateArea?.() === f.player.getArea()).length;
  until(12);
  assert.deepEqual([cast(f), bonepile()], [[[3581, 3129, 9286]], 1]);
  until(16);
  assert.deepEqual([cast(f), bonepile()], [[[3581, 3129, 9286], [3584, 3129, 9287]], 0]);
  until(20);
  assert.deepEqual([cast(f), bonepile()], [[[3581, 3129, 9286]], 1]);
  until(27);
  assert.deepEqual(boulders(f), [0, 1, 0, 0], 'the first lock can also be a leg');
  assert.deepEqual(where(f), TILE['south-east']);
  assert.deepEqual(lines.map(([tick]) => tick - start), [10, 21]);
});

for (const [side, [door, tile, limb, bit, sound, end]] of Object.entries(DOORS)) {
  test(`the ${side} door takes its own limb as its scene ends, then opens with its sound`, async (t) => {
    const limbs = Object.values(DOORS).map((entry) => entry[2]);
    const { f, until } = await startScene(t, side, { items: limbs, attributes: { [BITS]: ALL_LOCKS & ~bit } });
    until(end - 1);
    assert.deepEqual([lockOf(f, side), h.stage(f)], [[1, false], 12], 'not before the last tick');
    until(end);
    assert.deepEqual([lockOf(f, side), h.stage(f)], [[0, true], 13], 'the fourth lock is the last');
    for (const other of limbs.filter((name) => name !== limb)) {
      assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers[other]), 1, `${other} is kept`);
    }
    f.calls.length = 0;
    await h.clickObject(f, door, tile);
    assert.deepEqual(soundsOf(f), [sound]);
  });
}

/**
 * The eight locked doors, once unlocked: [door, the tile it stands on, the tile beyond, its open leaf's id, sound]. Recorded crossings: north 545344de
 * 3627, north-west 3707 and 7471478c 4688 back, south-west 3785 and 4592 back, south-east 4501, Z 3884, R 4739.
 */
const CROSSINGS = { ...Object.fromEntries(Object.entries(DOORS).map(([side, [id, tile, , , sound]]) => [side, [id, tile, sound]])),
  Z: [11051, null, 1555], M: [11053, null, 1555], R: [11055, null, 1555], K: [11057, null, 1555] };
/** Where each recorded click took its player: [from, to]. */
const RECORDED = { north: [[3127, 9337], [3126, 9337]], 'north-west': [[3079, 9335], [3079, 9334]], 'south-west': [[3081, 9287], [3082, 9287]],
  'south-east': [[3129, 9290], [3129, 9289]], Z: [[3104, 9305], [3104, 9306]], R: [[3104, 9319], [3104, 9318]] };
const ALL_OPEN = ALL_LOCKS | [25, 26, 27, 28].reduce((bits, bit) => bits | (1 << bit), 0);
const leaves = (f) => [h.core.ObjectManager.hiddenMapObjectsFor(f.player), h.core.ObjectManager.ownedObjectsShownTo(f.player)]
  .map((objects) => objects.map((o) => [o.getId(), o.getLocation().getX(), o.getLocation().getY()]));

for (const [side, [id, at, sound]] of Object.entries(CROSSINGS)) {
  test(`the ${side} door walks its player one tile through on the click, both ways, and is shut two ticks later`, async (t) => {
    const tile = at ?? mapObject(id, 0);
    const [dx, dy] = [[-1, 0], [0, 1], [1, 0], [0, -1]][h.core.RegionManager.mapObjectsAt(...tile, 0).find((o) => o.getId() === id).getFace()];
    const beyond = [tile[0] + dx, tile[1] + dy];
    for (const [from, to] of [[tile, beyond], [beyond, tile]]) for (const run of [false, true]) {
      const f = h.actor(t, { stage: 14, at: [...from, 0], attributes: { [BITS]: ALL_OPEN } });
      f.player.setRunning(run);
      h.ticks(f, 2);
      f.calls.length = 0;
      const steps = [where(f).slice(0, 2)];
      await h.dispatch(f, { type: 'object_option', id, x: tile[0], y: tile[1], clickType: 1 });
      steps.push(where(f).slice(0, 2));
      const open = [[[id, ...tile]], [[id + 1, ...beyond]]];
      assert.deepEqual([leaves(f), soundsOf(f)], [open, [sound]], 'open with the click');
      h.tick(f);
      steps.push(where(f).slice(0, 2));
      assert.deepEqual(leaves(f), open, 'and the tick after');
      h.tick(f);
      steps.push(where(f).slice(0, 2));
      assert.deepEqual(leaves(f), [[], []], 'shut two ticks later');
      assert.deepEqual(steps, [from, to, to, to], 'one step');
      assert.equal(f.player.isRunningReturn(), run);
    }
    if (RECORDED[side]) {
      const f = h.actor(t, { stage: 14, at: [...RECORDED[side][0], 0], attributes: { [BITS]: ALL_OPEN } });
      await h.clickObject(f, id, tile);
      assert.deepEqual(where(f).slice(0, 2), RECORDED[side][1], 'as recorded');
    }
    // Nobody can click it from anywhere else: the tiles beside it are rock.
    for (const [bx, by] of [[dy, dx], [-dy, -dx]]) assert.ok(h.core.RegionManager.blocked(new h.core.Location(tile[0] + bx, tile[1] + by, 0), null));
    const frozen = h.actor(t, { stage: 14, at: [...tile, 0], attributes: { [BITS]: ALL_OPEN } });
    h.ticks(frozen, 2);
    frozen.player.getMovementQueue().setBlockMovement(true);
    await h.dispatch(frozen, { type: 'object_option', id, x: tile[0], y: tile[1], clickType: 1 });
    assert.deepEqual([where(frozen).slice(0, 2), leaves(frozen)], [tile, [[], []]], 'one who cannot walk leaves it shut');
  });
}

test('the knights fall and freeze with the spells\' own sounds', async (t) => {
  const { f, start, until } = await startScene(t, 'north-west');
  const heard = [];
  t.mock.method(f.player.getPacketSender(), 'sendAreaSound', (...args) => { heard.push([f.tick - start, args[0], args[6]]); });
  until(41);
  assert.deepEqual(heard, [[21, 102, 5], [22, 102, 5], [23, 102, 5], [34, 168, 5]]);
});

test('a scene that is not seen to its end leaves the limb and the lock as they were', async (t) => {
  const ways = {
    'a logout': (f) => f.player.onLogout(),
    'a move': (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)),
  };
  for (const [name, leave] of Object.entries(ways)) {
    for (const tick of [1, 4, 18]) {
      const { f, until } = await startScene(t, 'north');
      until(tick);
      leave(f);
      h.ticks(f, 25);
      assert.deepEqual(lockOf(f, 'north'), [1, false], `${name} at tick ${tick}`);
      assert.deepEqual(where(f), name === 'a move' ? [3222, 3218, 0] : TILE.north, `${name} at tick ${tick}`);
    }
  }
  const lost = await startScene(t, 'north');
  lost.until(10);
  lost.f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.STONE_RIGHT_ARM, 1);
  lost.until(19);
  assert.deepEqual(lockOf(lost.f, 'north'), [0, false], 'no limb, no lock');
});

test('walking off from the headache leaves the door locked, and fitting the limb again plays the scene', async (t) => {
  const [door, tile] = DOORS.north;
  const f = h.actor(t, { stage: 12, items: [h.core.ItemIdentifiers.STONE_RIGHT_ARM], at: TILE.north });
  await h.clickObject(f, door, tile);
  assert.equal(h.shown(f)?.text, 'Ow, my head...');
  await h.dispatch(f, { type: 'move', worldX: TILE.north[0] + 1, worldY: TILE.north[1], modifierFlags: 0, run: false });
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.deepEqual(lockOf(f, 'north'), [1, false]);
  await h.clickObject(f, door, tile);
  assert.equal(h.shown(f)?.text, 'Ow, my head...', 'the lock takes the limb again');
  assert.equal(h.core.ObjectManager.ownedObjectsShownTo(f.player).length, 0, 'the door is shut');
  await h.continueLine(f);
  h.ticks(f, 20);
  assert.deepEqual(lockOf(f, 'north'), [0, true]);
});

for (const [when, tick] of [['while the screen goes dark', 1], ['in the scene', 10]]) {
  test(`a logout ${when} saves at the door tile`, async (t) => {
    const { f, until } = await startScene(t, 'north');
    until(tick);
    f.player.onLogout();
    assert.deepEqual(where(f), TILE.north);
    assert.equal(f.player.getArea(), null, 'the scene is gone');
    assert.equal([...h.core.World.getNpcs()].some((npc) => npc.getId() === 3581 && npc.getOwner?.() === f.player), false);
    h.ticks(f, 25);
    assert.deepEqual(where(f), TILE.north, 'nothing of the scene runs on');
  });
}

test('a player moved out of a scene stays where they were put', async (t) => {
  const { f, until } = await startScene(t, 'north');
  until(10);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 20);
  assert.deepEqual(where(f), [3222, 3218, 0]);
  assert.equal(f.player.getMovementQueue().blockMovement, false, 'and can move');
});

test('item use on the map statue progresses body, chisel and head without replacing it', async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const tickUntil = (f, predicate, limit = 12) => {
    for (let i = 0; i < limit && !predicate(); i++) h.tick(f);
    assert.ok(predicate(), 'condition reached');
  };
  const mapStatue = () => h.core.RegionManager.mapObjectsAt(...STATUE_TILE).filter((o) => o.getId() === STATUE_PARENT);

  const body = h.actor(t, { stage: 6, items: [I.SANDSTONE_BODY], at: [3190, 2924, 0] });
  assert.equal(mapStatue().length, 1, 'the cache statue multiloc stands on its tile');
  assert.equal(h.core.ObjectManager.ownedObjectsShownTo(body.player).some((o) => o.getId() === 10954), false,
    'no owner flat ground replaces the map statue');
  await h.dispatch(body, {
    type: 'item_on_object', objectId: STATUE_PARENT, x: STATUE_TILE[0], y: STATUE_TILE[1],
    itemId: I.SANDSTONE_BODY, slot: 0, widgetId: 149 << 16,
  });
  tickUntil(body, () => h.stage(body) === 7 && body.player.getInventory().getAmount(I.SANDSTONE_BODY) === 0);
  assert.equal(h.stage(body), 7, 'the sandstone body placed through the map statue');
  assert.equal(mapStatue().length, 1, 'the statue multiloc still stands after placing the body');
  assert.equal(h.core.ObjectManager.ownedObjectsShownTo(body.player).some((o) => o.getId() === 10954), false,
    'placing the body adds no owner flat ground over it');

  const chisel = h.actor(t, { stage: 7, items: [I.CHISEL], at: [3190, 2924, 0] });
  await h.dispatch(chisel, {
    type: 'item_on_object', objectId: STATUE_PARENT, x: STATUE_TILE[0], y: STATUE_TILE[1],
    itemId: I.CHISEL, slot: 0, widgetId: 149 << 16,
  });
  tickUntil(chisel, () => h.stage(chisel) === 8);
  assert.equal(h.stage(chisel), 8, 'chiselling works on the map statue parent');
  assert.equal(mapStatue().length, 1, 'the statue multiloc still stands after chiselling');

  const head = h.actor(t, {
    stage: 9, items: [I.STONE_HEAD], at: [3190, 2924, 0],
    attributes: { 'quest.enakhras_lament.head-choice': 1, 'quest.enakhras_lament.head-made': 1, 'quest.enakhras_lament.bits': 1 << 4 },
  });
  await h.dispatch(head, {
    type: 'item_on_object', objectId: STATUE_PARENT, x: STATUE_TILE[0], y: STATUE_TILE[1],
    itemId: I.STONE_HEAD, slot: 0, widgetId: 149 << 16,
  });
  tickUntil(head, () => head.player.getInventory().getAmount(I.STONE_HEAD) === 0
    && (head.player.getAttribute('quest.enakhras_lament.bits') & (1 << 12)) !== 0);
  assert.equal(head.player.getInventory().getAmount(I.STONE_HEAD), 0, 'the stone head was consumed');
  assert.ok((head.player.getAttribute('quest.enakhras_lament.bits') & (1 << 12)) !== 0, 'the head-placed bit is set');
  assert.deepEqual(boulders(head), [0, 0, 0, 0], 'the fall leaves all boulders shut');
  assert.equal(mapStatue().length, 1, 'the statue multiloc remains after placing the head');
});

test('an early teleport allows a return on foot through east without unlocking other rooms', async (t) => {
  const f = h.actor(t, { stage: 10, at: [3130, 9327, 0] });
  f.player.moveTo(new h.core.Location(3194, 2907, 0));
  h.ticks(f, 2);
  assert.deepEqual(boulders(f), [0, 0, 0, 0]);
  await h.dispatch(f, { type: 'move', worldX: 3194, worldY: 2924, modifierFlags: 0, run: false });
  h.ticks(f, 25);
  assert.deepEqual(where(f), [3194, 2924, 0]);
  assert.deepEqual(boulders(f), [0, 1, 0, 0]);
  await h.clickObject(f, 11046, [3194, 2925]);
  assert.deepEqual(where(f), [3124, 9328, 1]);
  assert.deepEqual(boulders(f), [0, 0, 0, 0], 'the temporary route closes inside');
  await h.clickObject(f, 11042, [3127, 9329]);
  assert.equal(where(f)[2], 0, 'the ladder leads back into the starting room');
});

test('login beside east offers a return only after the fall', (t) => {
  for (const stage of [9, 11]) {
    const f = h.actor(t, { stage, at: [3194, 2924, 0] });
    f.connection.sendPlayerBootstrap();
    assert.deepEqual(boulders(f), [0, Number(stage === 11), 0, 0]);
  }
});

test('all four sand piles and recorded secret entrances land on their clear tiles', async (t) => {
  const cases = [
    { key: 'n', pile: [3087, 9333], hole: [3148, 2937], holeId: 11045, surface: [3148, 2936, 0], tunnel: [3086, 9333, 1] },
    { key: 'e', pile: [3124, 9329], hole: [3194, 2925], holeId: 11046, surface: [3194, 2924, 0], tunnel: [3124, 9328, 1] },
    { key: 's', pile: [3120, 9289], hole: [3189, 2888], holeId: 11047, surface: [3189, 2887, 0], tunnel: [3120, 9288, 1] },
    { key: 'w', pile: [3081, 9306], hole: [3146, 2908], holeId: 11048, surface: [3146, 2907, 0], tunnel: [3080, 9306, 1] },
  ];
  for (const c of cases) {
    const f = h.actor(t, { stage: 11, at: c.tunnel });
    await h.clickObject(f, 10950, c.pile);
    assert.deepEqual(where(f), c.surface, `${c.key}: climbing the sand pile surfaces south of its hole`);
    await h.clickObject(f, c.holeId, c.hole);
    assert.deepEqual(where(f), c.tunnel, `${c.key}: climbing down lands at the recorded tunnel tile`);
  }
});

const GLOBES = (1 << 13) | (1 << 14) | (1 << 15) | (1 << 16);
const soundsOf = (f) => f.calls.filter((c) => c.name === 'sendSoundEffect').map((c) => c.args[0]);
const animationsOf = (f) => f.animations.map((a) => a.id);
/** Plain chat lines: the typed ones are a dialogue's copy in the chat history. */
const BARRIER_LINE = 'You walk through the barrier easily.';
const chatOf = (f) => f.messages.filter((m) => m.type === undefined && !/music track/.test(m.text)).map((m) => m.text);

/** The temple object of one name on a tile's map square: its id and tile, from the real map. */
function mapObject(id, z) {
  for (let x = 3072; x < 3136; x++) {
    for (let y = 9280; y < 9344; y++) {
      if (h.core.RegionManager.mapObjectsAt(x, y, z).some((o) => o.getId() === id)) return [x, y];
    }
  }
  assert.fail(`object ${id} is on the map`);
}

async function itemOnObject(f, itemId, objectId, [x, y]) {
  await h.dispatch(f, { type: 'item_on_object', objectId, x, y, itemId, slot: 0, widgetId: 149 << 16 });
  for (let i = 0; i < 8 && f.messages.length === 0 && !h.shown(f) && f.animations.length === 0; i++) h.tick(f);
}

/** Uses the item in slot 0 on the item in slot 1. */
function itemOnItem(f) {
  const itemId = f.player.getInventory().getItems()[0].getId();
  return h.dispatch(f, { type: 'inventory_use_on', slot: 0, itemId, target: { kind: 'inventory', slot: 1 } });
}

function feedback(f, { chat = [], box = null, animations = [], sounds = [] }, label) {
  assert.deepEqual(chatOf(f), chat, `${label}: chat lines`);
  assert.equal(h.shown(f)?.text ?? null, box, `${label}: chatbox`);
  assert.deepEqual(animationsOf(f), animations, `${label}: animation`);
  assert.deepEqual(soundsOf(f), sounds, `${label}: sounds`);
}

test('chiselling the blocks and the camel head sends the recorded line, animation and sound', async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const at = [3190, 2924, 0];
  const base = h.actor(t, { stage: 2, items: [I.CHISEL, I.SANDSTONE_32KG_], at });
  // Sculpting the blocks needs a real (unboosted) 50 Crafting on the Wiki.
  base.player.getSkillManager().setMaxLevel(h.core.Skill.CRAFTING, 99).setCurrentLevel(h.core.Skill.CRAFTING, 99, false);
  await itemOnItem(base);
  assert.equal(chatOf(base).length, 1, '32 kg: one line');
  assert.deepEqual([animationsOf(base), soundsOf(base)], [[898], [1553]], '32 kg');
  const body = h.actor(t, { stage: 5, items: [I.CHISEL, I.SANDSTONE_20KG_], at });
  body.player.getSkillManager().setMaxLevel(h.core.Skill.CRAFTING, 99).setCurrentLevel(h.core.Skill.CRAFTING, 99, false);
  await itemOnItem(body);
  assert.equal(chatOf(body).length, 1, '20 kg: one line');
  assert.deepEqual([animationsOf(body), soundsOf(body)], [[898], [1553]], '20 kg');
  const granite = h.actor(t, { stage: 14, items: [I.CHISEL, I.GRANITE_5KG_, I.CAMEL_MOULD_P_], at });
  await itemOnItem(granite);
  feedback(granite, {
    chat: ['You carefully chisel the granite block to match the mould you made.'], animations: [898], sounds: [1553],
  }, 'granite');
});

test('placing and chiselling the statue sends the recorded animation and sound', async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const at = [3190, 2924, 0];
  for (const [label, stage, item, animation, sound] of [
    ['base', 3, I.SANDSTONE_BASE, 810, 1550],
    ['body', 6, I.SANDSTONE_BODY, 810, 1550],
    ['chisel', 7, I.CHISEL, 3102, 2586],
  ]) {
    const f = h.actor(t, { stage, items: [item], at });
    await itemOnObject(f, item, STATUE_PARENT, STATUE_TILE);
    assert.deepEqual(animationsOf(f), [animation], `${label}: animation`);
    assert.ok(soundsOf(f).includes(sound), `${label}: sound`);
  }
});

test('a limb lock sends its line with the headache, a sigil lock opens a message box', async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const f = h.actor(t, { stage: 12, items: [I.STONE_RIGHT_ARM], at: [DOOR_X + 1, DOOR_Y, 0] });
  await h.clickObject(f, DOOR, [DOOR_X, DOOR_Y]);
  feedback(f, {
    chat: ['You place the arm in the lock. It fits exactly.'], box: 'Ow, my head...', animations: [810], sounds: [1558],
  }, 'limb');

  const z = mapObject(11051, 0);
  const sigil = h.actor(t, { stage: 13, items: [I.Z_SIGIL], at: [...z, 0] });
  await h.clickObject(sigil, 11051, z);
  feedback(sigil, { box: 'You place the sigil in the lock. It fits exactly.', animations: [810], sounds: [1558] }, 'sigil lock');
  assert.deepEqual(sigilOf(sigil), [1, false, 13], 'nothing changes while the box is open');
  await h.continueLine(sigil);
  assert.deepEqual(sigilOf(sigil), [0, true, 14], 'the lock takes the sigil as the box is continued');
  assert.equal(h.core.ObjectManager.ownedObjectsShownTo(sigil.player).length, 0, 'the door is still shut');
  sigil.calls.length = 0;
  await h.dispatch(sigil, { type: 'object_option', id: 11051, x: z[0], y: z[1], clickType: 1 });
  assert.deepEqual(soundsOf(sigil), [1555], 'it opens on the next click');
  assert.equal(h.core.ObjectManager.ownedObjectsShownTo(sigil.player).length, 1);
});

test('leaving the sigil\'s box leaves the sigil and the lock as they were', async (t) => {
  const { ItemIdentifiers: I, TeleportHandler, TeleportType, Location } = h.core;
  const z = mapObject(11051, 0);
  const fit = async () => {
    const f = h.actor(t, { stage: 13, items: [I.Z_SIGIL], at: [...z, 0] });
    await h.clickObject(f, 11051, z);
    assert.equal(h.shown(f)?.text, 'You place the sigil in the lock. It fits exactly.');
    return f;
  };
  const player = (f) => ({ player: f.player, username: f.player.getUsername() });
  const ways = {
    'walking off': (f) => h.dispatch(f, { type: 'move', worldX: z[0], worldY: z[1] - 1, modifierFlags: 0, run: false }),
    'a teleport': (f) => TeleportHandler.teleport(f.player, new Location(3222, 3218, 0), TeleportType.NORMAL, false),
    'a logout': (f) => { f.player.onLogout(); h.PM.emitPlayerLogout(player(f)); },
    'a dropped connection': (f) => h.PM.emitPlayerDisconnect({ ...player(f), source: 'socket_close' }),
    'a death': (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  };
  for (const [name, leave] of Object.entries(ways)) {
    const f = await fit();
    await leave(f);
    h.ticks(f, 2);
    assert.deepEqual(sigilOf(f), [1, false, 13], name);
  }

  const again = await fit();
  await ways['walking off'](again);
  h.ticks(again, 3);
  await h.clickObject(again, 11051, z);
  await h.continueLine(again);
  assert.deepEqual(sigilOf(again), [0, true, 14], 'the sigil can be fitted again');

  const gone = await fit();
  gone.player.getInventory().deleteNumber(I.Z_SIGIL, 1);
  await h.continueLine(gone);
  assert.deepEqual(sigilOf(gone), [0, false, 13], 'no sigil, no lock');
});

test('the camel pedestal answers in message boxes', async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const pedestal = [3104, 9312];
  const clay = h.actor(t, { stage: 14, items: [I.SOFT_CLAY], at: [3104, 9311, 1] });
  await itemOnObject(clay, I.SOFT_CLAY, 10987, pedestal);
  feedback(clay, {
    box: 'You press the soft clay into the hollow, and make a positive mould of it.', animations: [810],
  }, 'clay');
  const head = h.actor(t, { stage: 14, items: [I.STONE_HEAD_5], at: [3104, 9311, 1] });
  await itemOnObject(head, I.STONE_HEAD_5, 10987, pedestal);
  feedback(head, { box: 'You place the stone head into the hollow. It fits exactly.', animations: [810], sounds: [1558] }, 'head');
  await h.continueLine(head);
  assert.equal(h.shown(head)?.text, 'Ow, not another headache...', 'the headache follows the box');
});

test('braziers light with their sound, and the candle one takes an unlit or a lit candle', async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const cases = [
    [I.MAPLE_LOGS, 3114, 9309], [I.CANDLE, 3116, 9309], [I.LIT_CANDLE, 3116, 9309], [I.COAL, 3118, 9309],
    [I.LOGS, 3114, 9306], [I.OAK_LOGS, 3116, 9306], [I.WILLOW_LOGS, 3118, 9306],
  ];
  for (const [item, x, y] of cases) {
    const id = h.core.RegionManager.mapObjectsAt(x, y, 1).map((o) => o.getId())[0];
    const f = h.actor(t, { stage: 15, items: [item], at: [x, y === 9309 ? 9308 : 9307, 1] });
    await itemOnObject(f, item, id, [x, y]);
    assert.equal(f.player.getInventory().getAmount(item), 0, `${item}: used up`);
    assert.equal(chatOf(f).length, 1, `${item}: one line`);
    assert.deepEqual(animationsOf(f), [], `${item}: no animation`);
    assert.ok(soundsOf(f).includes(2596), `${item}: sound`);
    if (item === I.CANDLE) assert.deepEqual(chatOf(f), ['You place the candle in the brazier, and carefully light it.']);
  }
  const wrong = h.actor(t, { stage: 15, items: [I.CANDLE], at: [3114, 9308, 1] });
  const maple = h.core.RegionManager.mapObjectsAt(3114, 9309, 1).map((o) => o.getId())[0];
  await itemOnObject(wrong, I.CANDLE, maple, [3114, 9309]);
  assert.equal(wrong.player.getInventory().getAmount(I.CANDLE), 1, 'a candle does not light the maple brazier');
});

test('the magic barrier is walked through both ways once open, and is solid before and after', async (t) => {
  const south = [3104, 9318, 1], north = [3104, 9320, 1];
  const click = (f) => h.dispatch(f, { type: 'object_option', id: 11005, x: 3104, y: 9319, clickType: 1 });
  const walk = async (f, y) => {
    await h.dispatch(f, { type: 'move', worldX: 3104, worldY: y, modifierFlags: 0, run: false });
    h.ticks(f, 4);
  };
  const shut = h.actor(t, { stage: 14, at: south });
  await click(shut);
  h.ticks(shut, 3);
  assert.deepEqual(where(shut), south, 'the closed barrier keeps the player out');

  // The server moves a player before it answers the click, so the crossing must already be done when
  // the click is answered: a move left in the queue would be a tick late and could be cancelled.
  const answer = async (f, x = 3104) => {
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    await f.connection.dispatch([{ type: 'object_option', id: 11005, x, y: 9319, clickType: 1 }]);
    h.core.World.processCycle++;
    h.core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().process();
    h.core.TaskManager.processWalkTo(f.player.getIndex());
  };
  for (const running of [false, true]) {
    const f = h.actor(t, { stage: 16, at: south, attributes: { [BITS]: GLOBES } });
    f.player.setRunning(running);
    const energy = f.player.getRunEnergyUnits();
    for (const [from, to] of [[south, north], [north, south]]) {
      assert.deepEqual(where(f), from);
      f.messages.length = 0;
      f.calls.length = 0;
      await answer(f);
      assert.ok(f.messages.some((m) => m.text === BARRIER_LINE), 'the barrier line');
      assert.deepEqual(where(f), to, 'both tiles with the line');
      assert.equal(f.player.getTemporaryMovementType(), 1, 'drawn at walk speed');
      assert.equal(f.player.getMovementQueue().size(), 0, 'nothing left to cancel');
      assert.ok(soundsOf(f).includes(1551), 'the barrier sound');
      h.ticks(f, 3);
      assert.deepEqual(where(f), to, 'the walk ends past the barrier');
      await walk(f, from[1]);
      assert.deepEqual(where(f), to, 'the barrier is still solid to a walk');
    }
    assert.equal(f.player.getRunEnergyUnits() >= energy, true, 'no run energy spent');
  }

  for (const x of [3103, 3105]) {
    const f = h.actor(t, { stage: 16, at: [x, 9318, 1], attributes: { [BITS]: GLOBES } });
    for (const y of [9320, 9318]) {
      f.messages.length = 0;
      await answer(f, x);
      assert.ok(f.messages.some((m) => m.text === BARRIER_LINE), `panel ${x}: the barrier line`);
      assert.deepEqual(where(f), [x, y, 1], `panel ${x}: crossed in its own column`);
      h.ticks(f, 3);
    }
  }

  const frozen = h.actor(t, { stage: 16, at: south, attributes: { [BITS]: GLOBES } });
  frozen.player.getTimers().registers(h.core.TimerKey.FREEZE, 10);
  await answer(frozen);
  h.ticks(frozen, 2);
  assert.deepEqual(where(frozen), south, 'a frozen player stays');
  assert.equal(frozen.messages.some((m) => m.text === BARRIER_LINE), false, 'and is not told they crossed');
});

test('the wall and its rubble send the recorded feedback', async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const attributes = { [BITS]: GLOBES };
  const rubble = h.actor(t, { stage: 18, at: [3107, 9295, 1], attributes });
  await h.dispatch(rubble, { type: 'object_option', id: 11040, x: 3108, y: 9295, clickType: 1 });
  for (let i = 0; i < 4 && rubble.animations.length === 0; i++) h.tick(rubble);
  assert.equal(rubble.player.getInventory().getAmount(I.SANDSTONE_5KG_), 0, 'no stone with the animation');
  h.tick(rubble);
  assert.equal(rubble.player.getInventory().getAmount(I.SANDSTONE_5KG_), 1, 'the stone comes a tick later');
  assert.deepEqual(animationsOf(rubble), [827], 'rubble: animation');

  const wall = mapObject(11027, 1);
  const add = h.actor(t, { stage: 18, items: [I.SANDSTONE_5KG_], at: [wall[0], wall[1] + 1, 1], attributes });
  await itemOnObject(add, I.SANDSTONE_5KG_, 11027, wall);
  assert.equal(chatOf(add).length, 1, 'wall: one line');
  assert.deepEqual(animationsOf(add), [810], 'wall: animation');
  assert.ok(soundsOf(add).includes(1558), 'wall: sound');
  const trim = h.actor(t, {
    stage: 18, items: [I.CHISEL], at: [wall[0], wall[1] + 1, 1], attributes: { [BITS]: GLOBES | (1 << 17) },
  });
  await itemOnObject(trim, I.CHISEL, 11027, wall);
  assert.equal(chatOf(trim).length, 1, 'trim: one line');
  assert.deepEqual(animationsOf(trim), [3102], 'trim: animation');
  assert.ok(soundsOf(trim).includes(1549), 'trim: sound');
});

test('a sigil pedestal, and the furnace, ice and boneguard spells send their recorded lines', async (t) => {
  const { CombatSpells, NpcIdentifiers: N } = h.core;
  const m = mapObject(11061, 0);
  const sigil = h.actor(t, { stage: 13, at: [m[0], m[1] - 1, 0] });
  await h.clickObject(sigil, 11061, m);
  assert.equal(chatOf(sigil).length, 1, 'sigil: one line');
  assert.deepEqual(animationsOf(sigil), [], 'sigil: no animation');
  assert.ok(soundsOf(sigil).includes(2581), 'sigil: sound');

  t.mock.method(h.core.AccuracyFormulasDpsCalc, 'rollAccuracy', () => true);
  const cast = (id, spell, stage, attributes) => {
    const f = h.actor(t, { stage, at: [3104, 9312, 1], attributes });
    const npc = h.spawn(f, id, [3104, 9314, 1]);
    npc.setOwner(f.player);
    const event = { player: f.player, npc, npcId: id, spell, spellId: spell.spellId(), consumeRunes: () => true, handled: false };
    h.PM.emitSpellOnNpc(event);
    assert.equal(event.handled, true);
    for (let i = 0; i < 10 && chatOf(f).length === 0; i++) h.tick(f);
    return f;
  };
  const furnace = cast(N.FURNACE_GRATE, CombatSpells.WIND_BOLT, 15);
  assert.deepEqual(chatOf(furnace), [
    "Wind rushes through the furnace, clearing away what's blocking it.", 'The smoke clears from the room.',
  ]);
  assert.ok(soundsOf(furnace).includes(1560), 'furnace: sound');
  const ice = cast(N.CRUST_OF_ICE, CombatSpells.FIRE_BOLT, 15);
  assert.equal(chatOf(ice).length, 1, 'ice: one line');
  assert.ok(soundsOf(ice).includes(1556), 'ice: sound');
  const spirit = cast(N.BONEGUARD, CombatSpells.CRUMBLE_UNDEAD, 16, { [BITS]: GLOBES | (1 << 18) });
  assert.deepEqual(chatOf(spirit), ['The spirit disappears with a soft sigh.']);
  assert.equal(h.shown(spirit)?.who, 'Freed Spirit', 'the sigh comes with the thanks');
});

test("a sigil pedestal whose door is already unlocked refuses with the recorded line", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const m = mapObject(11061, 0); // the M sigil's pedestal
  // BIT_M_DOOR (1 << 26) set, no M sigil carried: rsprox.net 3021 (rev 231) t926.
  const f = h.actor(t, { stage: 13, at: [m[0], m[1] - 1, 0], attributes: { [BITS]: 1 << 26 } });
  await h.clickObject(f, 11061, m);
  assert.ok(
    f.messages.some((msg) => msg.text === "You've already unlocked the M door; you don't need another sigil."),
    'the recorded refusal',
  );
  assert.equal(f.player.getInventory().getAmount(I.M_SIGIL), 0, 'no second sigil is handed out');
});
