// Run after yarn build: node --test tests/windmill.test.cjs
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
let core, Items, hopper, controls;

before(async () => {
  await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  Items = core.ItemIdentifiers;
  hopper = core.ObjectIdentifiers.HOPPER_24;
  controls = core.ObjectIdentifiers.HOPPER_CONTROLS_2;
  assert.equal(core.CacheDefinitions.getLocId('hopper1'), hopper);
  assert.equal(core.CacheDefinitions.getLocId('hopperlevers1'), controls);
  require('../plugins/objects/Windmill.plugin').register(PluginManager.createApi('Windmill'));
});

function miller() {
  const player = new Player(null);
  const messages = [];
  const varbits = new Map();
  const sounds = [];
  player.setRegistered(true);
  const sender = new Proxy(
    { sendVarbit: (id, value) => { varbits.set(id, value); return sender; },
      sendSound: (id) => { sounds.push(id); return sender; },
      sendTypedMessage: (_type, message) => { messages.push(message); return sender; } },
    { get: (target, key) => target[key] ?? (() => sender) }
  );
  player.getPacketSender = () => sender;
  player.sendMessage = message => messages.push(message);
  const inventory = player.getInventory();
  function event(id) {
    const object = new core.GameObject(id, new core.Location(3166, 3307, 2), 10, 0);
    return { player, object, objectId: id, location: { x: 3166, y: 3307, z: 2 }, handled: false };
  }
  return {
    player, messages, inventory, varbits, sounds,
    add: (id, amount = 1) => inventory.add(new core.Item(id, amount), false),
    use(id, objectId = hopper) {
      const itemSlot = inventory.getSlotForItemId(id);
      assert.ok(itemSlot >= 0, 'the used item must be carried');
      return PluginManager.emitItemOnObject({ ...event(objectId), itemId: id,
        item: inventory.getItems()[itemSlot], itemSlot });
    },
    click(id, option) {
      return PluginManager.emitObjectInteraction({ ...event(id), option, clickType: 1 });
    },
  };
}

test('using grain fills the hopper once and permits the existing milling action', () => {
  const m = miller();
  m.add(Items.GRAIN, 2);
  assert.equal(m.use(Items.GRAIN), true);
  assert.equal(m.inventory.getAmount(Items.GRAIN), 1);
  // rsprox 3181/1718: the grain goes at once; the message and sound 2576 two ticks later, the next step a tick after.
  const queue = m.player.getMovementQueue();
  assert.deepEqual(m.messages, []);
  assert.equal(queue.isMovementBlocked(), true);
  assert.notEqual(m.player.getAnimation()?.getId(), 3572, 'no animation on the op tick');
  core.TaskManager.process();
  assert.deepEqual(m.messages, []);
  // rsprox 3181 tick 1799, 911347 tick 619: qip_cook_hopper_grain (3572) one tick after the op.
  assert.equal(m.player.getAnimation()?.getId(), 3572);
  core.TaskManager.process();
  assert.deepEqual(m.messages, [
    'You put the grain in the hopper. You should now pull the lever nearby to operate the hopper.',
  ]);
  assert.deepEqual(m.sounds, [2576]);
  assert.equal(queue.isMovementBlocked(), true);
  core.TaskManager.process();
  assert.equal(queue.isMovementBlocked(), false);
  assert.equal(m.use(Items.GRAIN), true);
  assert.equal(m.inventory.getAmount(Items.GRAIN), 1, 'a full hopper does not consume more grain');
  assert.equal(m.messages.at(-1), 'There is already grain in the hopper.');
  assert.equal(m.click(controls, 'Operate'), true);
  assert.equal(m.messages.at(-1), 'You operate the hopper. The grain slides down the chute.');
  assert.equal(m.use(Items.GRAIN), true, 'operating the controls frees the hopper');
  assert.equal(m.inventory.getAmount(Items.GRAIN), 0);
});

test('grain used after Fill gets the captured full-hopper refusal (rsprox 3181)', () => {
  const m = miller();
  m.add(Items.GRAIN, 2);
  assert.equal(m.click(hopper, 'Fill'), true);
  assert.equal(m.inventory.getAmount(Items.GRAIN), 1);
  assert.equal(m.use(Items.GRAIN), true);
  assert.equal(m.messages.at(-1), 'There is already grain in the hopper.');
  assert.equal(m.inventory.getAmount(Items.GRAIN), 1);
});

test('noted grain, quest grain, unrelated items and other scenery fall through', () => {
  const m = miller();
  for (const id of [Items.GRAIN_2, Items.GRAIN_3, Items.POT, Items.GRAIN]) m.add(id);
  assert.equal(core.ItemDefinition.forId(Items.GRAIN_2).isNoted(), true);
  for (const id of [Items.GRAIN_2, Items.GRAIN_3, Items.POT]) {
    assert.equal(m.use(id), false);
    assert.equal(m.inventory.getAmount(id), 1);
  }
  assert.equal(m.use(Items.GRAIN, controls), false);
  assert.equal(m.inventory.getAmount(Items.GRAIN), 1);
  assert.deepEqual(m.messages, []);
  assert.equal(m.player.getAttribute('windmill:hopper'), undefined);
});

test('milling writes the cache flour count varbit, not just the bin flag', () => {
  const m = miller();
  m.add(Items.GRAIN);
  assert.equal(m.use(Items.GRAIN), true);
  assert.equal(m.varbits.has(4920), false, 'nothing has been milled yet');
  assert.equal(m.click(controls, 'Operate'), true);
  assert.equal(m.varbits.get(4920), 1, 'mill_flour carries the bin count for the client');
  assert.equal(m.varbits.get(5325), 1, 'the bin flag still selects the full model');
  assert.equal(m.varbits.has(4923), false, 'wheat leaves the cornflour count alone');
});

test('sweetcorn writes the cornflour count instead of the wheat one', () => {
  const m = miller();
  m.add(Items.SWEETCORN);
  assert.equal(m.use(Items.SWEETCORN), true);
  assert.equal(m.click(controls, 'Operate'), true);
  assert.equal(m.varbits.get(4923), 1, 'mill_cornflour carries the count');
  assert.equal(m.varbits.has(4920), false, 'and the wheat count stays untouched');
});

test('emptying the bin zeroes the count it wrote', () => {
  const m = miller();
  const bin = core.CacheDefinitions.getLocId('millbase_flour');
  assert.equal(bin, core.ObjectIdentifiers.FLOUR_BIN);
  m.add(Items.GRAIN);
  m.add(Items.POT);
  assert.equal(m.use(Items.GRAIN), true);
  assert.equal(m.click(controls, 'Operate'), true);
  assert.equal(m.varbits.get(4920), 1);
  // rsprox 3181: from beside the controls, the count, sounds and spam line all come on the click tick.
  assert.deepEqual(m.sounds.slice(-3), [2400, 2579, 2400]);
  const potOfFlour = m.inventory.getAmount(Items.POT_OF_FLOUR);
  assert.equal(m.click(bin, 'Empty'), true);
  assert.equal(m.sounds.at(-1), 2584);
  assert.equal(m.messages.at(-1), 'You fill a pot with the last of the flour in the bin.');
  assert.equal(m.inventory.getAmount(Items.POT_OF_FLOUR), potOfFlour + 1, 'a flour leaves the bin');
  assert.equal(m.varbits.get(4920), 0, 'the count returns to zero');
  assert.equal(m.varbits.get(5325), 0, 'and the bin flag with it');
});

test('grain does not replace sweetcorn already in the hopper', () => {
  const m = miller();
  m.add(Items.SWEETCORN);
  m.add(Items.GRAIN);
  assert.equal(m.use(Items.SWEETCORN), true);
  assert.equal(m.inventory.getAmount(Items.SWEETCORN), 0);
  assert.equal(m.use(Items.GRAIN), true);
  assert.equal(m.messages.at(-1), 'There is already grain in the hopper.');
  assert.equal(m.inventory.getAmount(Items.GRAIN), 1);
  assert.equal(m.player.getAttribute('windmill:hopper'), 'sweetcorn');
});

test('a relog sends the saved flour count back on mill_flour and the bin flag (capture 237/01099)', () => {
  const m = miller();
  m.player.setAttribute('windmill:flour', 4);
  PluginManager.emitPlayerLogin({ player: m.player, username: 'miller', isNewAccount: false });
  assert.equal(m.varbits.get(4920), 4, 'mill_flour carries the saved count');
  assert.equal(m.varbits.get(5325), 1, 'the bin shows full');
  const corn = miller();
  corn.player.setAttribute('windmill:flour', 2);
  corn.player.setAttribute('windmill:flour-kind', 'sweetcorn');
  PluginManager.emitPlayerLogin({ player: corn.player, username: 'miller2', isNewAccount: false });
  assert.equal(corn.varbits.get(4923), 2, 'cornflour on its own varbit');
});

test('pulling the controls plays seq 3571 and shows the pulled controls for two ticks (rsprox 3181, 911347)', () => {
  const m = miller();
  const animations = [];
  m.player.performAnimation = animation => animations.push(animation.getId());
  const at = new core.Location(3166, 3305, 2);
  core.ObjectManager.register(new core.GameObject(controls, at.clone(), 10, 3, null), true);
  const shown = () => core.MapObjects.getType(at.clone(), 10, null);
  const pull = () => PluginManager.emitObjectInteraction({
    player: m.player, object: shown(), objectId: controls, location: { x: 3166, y: 3305, z: 2 },
    option: 'Operate', clickType: 1, handled: false,
  });
  assert.equal(core.CacheDefinitions.getLocId('inactivehopperlevers'), 24967);
  m.add(Items.GRAIN);
  assert.equal(m.use(Items.GRAIN), true);
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  animations.length = 0; // the hopper fill's own seq 3572 is the first test's

  // 3181 t1961-1963: the line, seq 3571 and loc 24967 on the click tick, hopperlevers1 back two ticks later.
  assert.equal(pull(), true);
  assert.equal(m.messages.at(-1), 'You operate the hopper. The grain slides down the chute.');
  assert.deepEqual(animations, [3571]);
  assert.equal(shown().getId(), 24967);
  core.TaskManager.process();
  assert.equal(shown().getId(), 24967);
  core.TaskManager.process();
  assert.equal(shown().getId(), controls);
  assert.equal(shown().getFace(), 3);

  // 3181 t1389: the empty hopper's line comes with the same pull and one sound 2400.
  const sounds = m.sounds.length;
  assert.equal(pull(), true);
  assert.equal(m.messages.at(-1), 'You operate the empty hopper. Nothing interesting happens.');
  assert.deepEqual(animations, [3571, 3571]);
  assert.deepEqual(m.sounds.slice(sounds), [2400]);
  assert.equal(shown().getId(), 24967);
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(shown().getId(), controls);
});

test('the model-1381 controls swap when pulled; the model-25318 ones keep their loc (rsprox 3181 t4812-4813, 5342)', () => {
  assert.equal(core.ObjectIdentifiers.HOPPER_CONTROLS, 2607);
  assert.equal(core.CacheDefinitions.getLocId('fai_varrock_windmill_levers'), 2607);
  // 2607 is recorded with no swap; 36592, 52592 and 55402 share its model (25318), which has no pulled variant.
  // 2484, 24965 and 24966 share 24964's model (1381): our inference is that they swap to 24967 as it does.
  const placed = [[2607, 3141, 3453, 2, 0, false], [36592, 2197, 3413, 2, 0, false], [52592, 1654, 3047, 2, 0, false],
    [55402, 1399, 2892, 2, 2, false], [2484, 1732, 3540, 2, 3, true], [24965, 2404, 4456, 1, 0, true],
    [24966, 2633, 3385, 2, 2, true]];
  for (const [id, x, y, z, face, swaps] of placed) {
    const m = miller();
    const animations = [];
    m.player.performAnimation = animation => animations.push(animation.getId());
    const at = new core.Location(x, y, z);
    core.ObjectManager.register(new core.GameObject(id, at.clone(), 10, face, null), true);
    const shown = () => core.MapObjects.getType(at.clone(), 10, null);
    const pull = () => PluginManager.emitObjectInteraction({
      player: m.player, object: shown(), objectId: id, location: { x, y, z },
      option: 'Operate', clickType: 1, handled: false,
    });
    const settle = () => { for (let tick = 0; tick < 3; tick++) core.TaskManager.process(); };
    m.player.setAttribute('windmill:hopper', true);
    // 3181 t5342: the count, the line, seq 3571 and sounds 2400/2579/2400.
    assert.equal(pull(), true, `${id} mills`);
    assert.equal(m.varbits.get(4920), 1);
    assert.equal(m.messages.at(-1), 'You operate the hopper. The grain slides down the chute.');
    assert.deepEqual(animations, [3571]);
    assert.deepEqual(m.sounds, [2400, 2579, 2400]);
    assert.equal(shown().getId(), swaps ? 24967 : id, `${id} ${swaps ? 'swaps' : 'is not swapped'}`);
    settle();
    assert.equal(shown().getId(), id);
    assert.equal(shown().getFace(), face);
    // 3181 t4812-4813: the empty hopper's pull.
    assert.equal(pull(), true);
    assert.equal(m.messages.at(-1), 'You operate the empty hopper. Nothing interesting happens.');
    assert.deepEqual(animations, [3571, 3571]);
    assert.equal(shown().getId(), swaps ? 24967 : id);
    settle();
    assert.equal(shown().getId(), id);
  }
});
