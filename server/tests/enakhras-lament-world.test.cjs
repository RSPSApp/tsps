// Real-engine entry-point checks for the Enakhra's Lament bug fixes:
// - limb-door unlock opens a player-local leaf and plays the owner-only
//   cutscene, then returns the player to the door tile; a bystander keeps the
//   closed shared door, and a real logout during the scene saves at the door;
// - item use on the map statue multiloc progresses body, chisel and head
//   without replacing the statue with an owner flat ground;
// - the sand pile and recorded secret entrance transitions land clear of
//   obstacles for all four tunnels.
// Run from server/: node --test tests/enakhras-lament-world.test.cjs
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');

const DOOR = 11066;       // right arm, north door
const OPEN_DOOR = 11067;  // its actionless open leaf
const DOOR_X = 3126, DOOR_Y = 9337;
const STATUE_PARENT = 10952;
const STATUE_TILE = [3189, 2925, 0];

before(async () => {
  h.key = 'enakhras_lament';
  await h.setup([
    [DOOR_X, DOOR_Y], [3190, 2925], [3148, 2937], [3194, 2925], [3189, 2888], [3146, 2908],
    [3124, 9329], [3087, 9333], [3120, 9289], [3081, 9306],
  ]);
});
after(() => h.teardown());

const where = (f) => {
  const at = f.player.getLocation();
  return [at.getX(), at.getY(), at.getZ()];
};
const objectsAt = (id, x, y, z = 0) => [...h.core.World.getObjects()]
  .filter((o) => o.getId() === id && o.getLocation().getX() === x && o.getLocation().getY() === y && o.getLocation().getZ() === z);

test('the north limb door opens only for its player, plays its cutscene and is walkable', async (t) => {
  const { ItemIdentifiers: I, NpcIdentifiers: N } = h.core;
  const f = h.actor(t, { stage: 12, items: [I.STONE_RIGHT_ARM], at: [DOOR_X + 1, DOOR_Y, 0] });
  const bystander = h.actor(t, { stage: 12, at: [DOOR_X + 1, DOOR_Y, 0] });
  await h.clickObject(f, DOOR, [DOOR_X, DOOR_Y]);
  assert.equal(f.player.getInventory().getAmount(I.STONE_RIGHT_ARM), 0, 'the limb was consumed');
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

  for (let i = 0; i < 8 && h.shown(f); i++) await h.continueLine(f);
  const enakhra = [...h.core.World.getNpcs()].find((npc) => npc.getId() === N.ENAKHRA
    && npc.getOwner?.() === f.player
    && npc.getLocation().getX() === 3104 && npc.getLocation().getY() === 9310 && npc.getLocation().getZ() === 0);
  assert.ok(enakhra, 'the cutscene spawns Enakhra for the owner');
  assert.deepEqual(where(f), [3104, 9314, 0], 'the cutscene stages the player in the temple hall');

  // The continuation that closes the transcript ends the scene a tick later.
  h.ticks(f, 3);
  assert.equal([...h.core.World.getNpcs()].includes(enakhra), false, 'the cutscene actor is removed');
  assert.deepEqual(where(f), [DOOR_X + 1, DOOR_Y, 0], 'the player returns to the door tile');

  await h.dispatch(f, { type: 'move', worldX: DOOR_X - 1, worldY: DOOR_Y, modifierFlags: 0, run: false });
  h.ticks(f, 4);
  assert.equal(f.player.getLocation().getX(), DOOR_X - 1, 'the opener walks through the open doorway');

  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.core.ObjectManager.hiddenMapObjectsFor(f.player).length, 0, 'logout restores the map door');
  assert.equal(h.core.ObjectManager.ownedObjectsShownTo(f.player).length, 0, 'logout removes the owner open leaf');
});

test('a real logout during a limb-door cutscene saves at the door tile, not the temple hall', async (t) => {
  const { ItemIdentifiers: I, NpcIdentifiers: N } = h.core;
  const f = h.actor(t, { stage: 12, items: [I.STONE_RIGHT_ARM], at: [DOOR_X + 1, DOOR_Y, 0] });
  await h.clickObject(f, DOOR, [DOOR_X, DOOR_Y]);
  for (let i = 0; i < 8 && h.shown(f) && where(f)[1] !== 9314; i++) await h.continueLine(f);
  assert.deepEqual(where(f), [3104, 9314, 0], 'the cutscene has staged the player in the temple hall');
  assert.ok(f.player.getArea(), 'the player is inside the cutscene area before logout');
  const enakhra = [...h.core.World.getNpcs()].find((npc) => npc.getId() === N.ENAKHRA
    && npc.getOwner?.() === f.player);
  assert.ok(enakhra, 'the cutscene actor is present before logout');

  // Player.onLogout leaves the area before emitting the logout hooks; the
  // area's leave must still put the save back at the door tile.
  f.player.onLogout();
  assert.deepEqual(where(f), [DOOR_X + 1, DOOR_Y, 0], 'logout returns the player to the door tile');
  assert.equal(f.player.getArea(), null, 'the cutscene area is gone');
  assert.equal([...h.core.World.getNpcs()].includes(enakhra), false, 'the cutscene actor is removed on logout');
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
  assert.equal(mapStatue().length, 1, 'the statue multiloc remains after placing the head');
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
