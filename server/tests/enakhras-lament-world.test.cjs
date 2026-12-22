// Real-engine entry-point checks for the Enakhra's Lament bug fixes:
// - limb-door unlock opens a player-local leaf and plays the owner-only
//   cutscene, then returns the player to the door tile; a bystander keeps the
//   closed shared door, and a real logout during the scene saves at the door;
// - item use on the map statue multiloc progresses body, chisel and head
//   without replacing the statue with an owner flat ground;
// - the sand pile and recorded secret entrance transitions land clear of
//   obstacles for all four tunnels;
// - each action sends the line, animation and sound of rsprox recording 7471478c;
// - the magic barrier is crossed on foot both ways and stays solid otherwise.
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

const BITS = 'quest.enakhras_lament.bits';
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
  await itemOnItem(base);
  assert.equal(chatOf(base).length, 1, '32 kg: one line');
  assert.deepEqual([animationsOf(base), soundsOf(base)], [[898], [1553]], '32 kg');
  const body = h.actor(t, { stage: 5, items: [I.CHISEL, I.SANDSTONE_20KG_], at });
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
  for (const [label, stage, item, animation, sound, attributes] of [
    ['base', 3, I.SANDSTONE_BASE, 810, 1550],
    ['body', 6, I.SANDSTONE_BODY, 810, 1550],
    ['chisel', 7, I.CHISEL, 3102, 2586],
    ['head', 9, I.STONE_HEAD, 810, 1550, {
      'quest.enakhras_lament.head-choice': 1, 'quest.enakhras_lament.head-made': 1, [BITS]: 1 << 4,
    }],
  ]) {
    const f = h.actor(t, { stage, items: [item], at, attributes });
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
  assert.equal(h.stage(sigil), 14, 'the sigil opened the way up');
});

test('the camel pedestal answers in message boxes', async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const pedestal = [3104, 9312];
  const clay = h.actor(t, { stage: 14, items: [I.SOFT_CLAY], at: [3104, 9311, 1] });
  await itemOnObject(clay, I.SOFT_CLAY, 10988, pedestal);
  feedback(clay, {
    box: 'You press the soft clay into the hollow, and make a positive mould of it.', animations: [810],
  }, 'clay');
  const head = h.actor(t, { stage: 14, items: [I.STONE_HEAD_5], at: [3104, 9311, 1] });
  await itemOnObject(head, I.STONE_HEAD_5, 10988, pedestal);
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
  await h.dispatch(rubble, { type: 'object_option', id: 34663, x: 3108, y: 9295, clickType: 1 });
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
