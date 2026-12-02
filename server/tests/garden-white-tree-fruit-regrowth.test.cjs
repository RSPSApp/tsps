const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const registerGarden = require("../plugins/quests/quests/GardenOfTranquillity.Quest");

before(async () => {
  await CachePipeline.initialize(process.cwd());
  core.ObjectDefinition.init();
  core.RegionManager.init();
});

function api() {
  const noop = () => {};
  return {
    core,
    persistAttribute: noop,
    onInterfaceActionButton: noop,
    onCustomEvent: noop,
    onPlayerLogin: noop,
    onPlayerLogout: noop,
    onPlayerDisconnect: noop,
    onNpcDialogueVariant: noop,
    onNpcDialogueCondition: noop,
    onItemOnObject: noop,
    onItemOnItem: noop,
    onItemOnNpc: noop,
    onObjectInteraction: noop,
    onNpcInteraction: noop,
    emitCustomEvent: noop,
  };
}

function player(t) {
  const p = new Player(null);
  p.setRegistered(true);
  t.mock.method(p, "getSession", () => ({ sendClientPacket: () => true, write() {} }));
  p.setAttribute("quest.garden_of_tranquillity.stage", 60);
  return p;
}

test("white tree grows one fruit per five online minutes and stops at four", (t) => {
  registerGarden(api());
  const garden = registerGarden._test;
  const p = player(t);
  const location = new core.Location(3229, 3474, 0);
  const realNow = Date.now;
  let now = 1_700_000_000_000;
  Date.now = () => now;
  t.after(() => {
    Date.now = realNow;
    garden.handleLogout({ player: p });
    core.TaskManager.cancelTasks(p);
  });

  garden.vset(p, garden.VARBIT_WHITE_TREE, 8);
  garden.setTimer(p, garden.WHITE_TREE_FRUIT_TIMER, 0);
  garden.refreshWhiteTreeFruit(p);
  assert.equal(garden.whiteTreeFruitCount(p), garden.WHITE_TREE_MAX_FRUIT, "post-quest tree seeds four fruits");
  assert.equal(core.TaskManager.hasActiveTask(p, "WhiteTreeFruitTask"), false);

  assert.equal(garden.pickWhiteTreeFruit(p, location), undefined);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.WHITE_TREE_FRUIT), 1);
  assert.equal(garden.whiteTreeFruitCount(p), 3);
  assert.equal(garden.timerOf(p, garden.WHITE_TREE_FRUIT_TIMER), now);
  const task = garden.whiteTreeFruitTasks.get(p);
  assert.ok(task?.isRunning(), "picking schedules the online refill task");
  assert.equal(task.getDelay(), garden.WHITE_TREE_FRUIT_GROWTH_TICKS);

  now += garden.WHITE_TREE_FRUIT_GROWTH_MS / 2;
  task.execute();
  assert.equal(garden.whiteTreeFruitCount(p), 3, "half an interval does not grow a fruit");
  assert.equal(task.isRunning(), true);
  assert.equal(task.getDelay(), Math.ceil(garden.WHITE_TREE_FRUIT_GROWTH_TICKS / 2));

  now += garden.WHITE_TREE_FRUIT_GROWTH_MS / 2;
  task.execute();
  assert.equal(garden.whiteTreeFruitCount(p), garden.WHITE_TREE_MAX_FRUIT, "five minutes grows one fruit");
  assert.equal(task.isRunning(), false, "the task stops once the tree is full");
  assert.equal(core.TaskManager.hasActiveTask(p, "WhiteTreeFruitTask"), false);
});

test("logout stops the refill task and the saved timer resumes it after relog", (t) => {
  registerGarden(api());
  const garden = registerGarden._test;
  const p = player(t);
  const location = new core.Location(3229, 3474, 0);
  const realNow = Date.now;
  let now = 1_700_000_000_000;
  Date.now = () => now;
  t.after(() => {
    Date.now = realNow;
    garden.handleLogout({ player: p });
    core.TaskManager.cancelTasks(p);
  });

  garden.vset(p, garden.VARBIT_WHITE_TREE, 8);
  garden.setTimer(p, garden.WHITE_TREE_FRUIT_TIMER, 0);
  garden.refreshWhiteTreeFruit(p);
  garden.pickWhiteTreeFruit(p, location);
  const running = garden.whiteTreeFruitTasks.get(p);
  assert.ok(running?.isRunning());

  garden.handleLogout({ player: p });
  assert.equal(running.isRunning(), false, "logout stops the online task");
  assert.equal(core.TaskManager.hasActiveTask(p, "WhiteTreeFruitTask"), false);

  now += garden.WHITE_TREE_FRUIT_GROWTH_MS;
  garden.refreshGrowth(p);
  assert.equal(garden.whiteTreeFruitCount(p), garden.WHITE_TREE_MAX_FRUIT, "the saved timer is applied on return");
  assert.equal(core.TaskManager.hasActiveTask(p, "WhiteTreeFruitTask"), false, "a full tree needs no task");
});

let FarmingPatches, FarmingData, FarmingModel;
function cropFixture(t, index, { legacy = false } = {}) {
  require('../plugins/skills/farming/Core.Farming').init({ core });
  FarmingData = require('../plugins/skills/farming/Data.Farming');
  FarmingData.initializeFarmingData();
  FarmingPatches = require('../plugins/skills/farming/Patches.Farming');
  FarmingModel = require('../plugins/skills/farming/Model.Farming');
  const a = api();
  a.emitCustomEvent = (name, event) => { if (name === 'farming:query-patches') FarmingPatches.queryPatches(event); };
  registerGarden(a);
  const garden = registerGarden._test, p = player(t);
  p.setAttribute('quest.garden_of_tranquillity.stage', 40);
  const task = garden.CROP_TASKS[index];
  const patch = FarmingData.CACHE.patches.find(p => p.z === 0 && p.x >= task.area.x1 && p.x <= task.area.x2 && p.y >= task.area.y1 && p.y <= task.area.y2 && p.type === (index ? 'ALLOTMENT' : 'FLOWER'));
  assert.ok(patch);
  const now = Date.now(), since = now - 5 * 60_000;
  garden.vset(p, task.varbit, 1);
  garden.setTimer(p, legacy ? task.key : `${task.key}-accepted`, since);
  const farm = { offset: 0, patches: {}, tools: {}, growthMultiplier: 10 };
  const state = { ...FarmingModel.emptyPatch(now, farm), crop: task.crop, stage: 4, status: 'grown', lives: 3, plantedAt: since + 1000, nextAt: now + 60_000 };
  farm.patches[FarmingData.patchKey(patch)] = state;
  p.setAttribute('farming:state', farm);
  FarmingModel.setGrowthMultiplier(10);
  t.after(() => FarmingModel.setGrowthMultiplier(1));
  return { p, task, patch, state, farm, garden, ready: () => garden.cropTaskReady(p, task) };
}
for (const [index, name] of ['Elstan', 'Lyra', 'Kragen'].entries()) {
  test(`${name}: real mature crop qualifies before the old fixed timer, including legacy saves`, t => {
    const f = cropFixture(t, index, { legacy: true });
    assert.equal(f.ready(), true);
    if (!index) {
      assert.equal(f.garden.marigoldReady(f.p), false, 'Elstan still needs carried marigolds');
      f.p.getInventory().add(new core.Item(core.ItemIdentifiers.MARIGOLDS, 1), false);
      assert.equal(f.garden.marigoldReady(f.p), true);
    }
    const seed = [core.ItemIdentifiers.DELPHINIUM_SEED, core.ItemIdentifiers.ORCHID_SEED, core.ItemIdentifiers.SNOWDROP_SEED][index];
    f.garden.handleAction({ player: f.p, stepId: ['StZldH', '_FjB0S', 'b3RCCp'][index] });
    assert.ok(Number.isInteger(seed));
    assert.equal(f.p.getInventory().getAmount(seed), index === 1 ? 3 : 4);
    if (index === 1) assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.ORCHID_SEED_2), 3);
  });
  test(`${name}: elapsed time cannot qualify dead, diseased, growing, wrong or pre-agreement crops`, t => {
    for (const status of ['dead', 'diseased', 'growing']) {
      const f = cropFixture(t, index); f.state.status = status;
      assert.equal(f.ready(), false, status);
    }
    const f = cropFixture(t, index); f.state.crop = 'POTATO'; assert.equal(f.ready(), false);
    f.state.crop = f.task.crop; f.state.plantedAt = f.garden.timerOf(f.p, `${f.task.key}-accepted`) - 1;
    assert.equal(f.ready(), false, 'must plant after agreement');
    f.state.plantedAt = Date.now(); f.garden.vset(f.p, f.task.varbit, 0);
    assert.equal(f.ready(), false, 'must accept task');
  });
  test(`${name}: successful harvest survives patch clearing and relog without a new timer`, t => {
    const f = cropFixture(t, index);
    f.garden.harvestedQuestCrop({ player: f.p, crop: f.task.crop, patch: f.patch });
    f.farm.patches = {};
    const saved = f.p.getAttribute('quest.garden_of_tranquillity.state');
    const q = player(t); q.setAttribute('quest.garden_of_tranquillity.stage', 40);
    q.setAttribute('quest.garden_of_tranquillity.state', saved);
    assert.equal(f.garden.cropTaskReady(q, f.task), true);
  });
}
test('Farming crop query advances real overdue growth at the configured rate and returns detached snapshots', t => {
  const f = cropFixture(t, 1);
  const crop = FarmingData.CROPS.get('ONION');
  f.state.status = 'growing'; f.state.stage = crop.stages - 1;
  f.state.nextAt = Date.now() - 1000; f.state.protected = true;
  const request = { player: f.p };
  FarmingPatches.queryPatches(request);
  assert.equal(f.state.status, 'grown');
  const snapshot = request.patches.find(p => p.crop === 'ONION');
  snapshot.status = 'dead'; assert.equal(f.state.status, 'grown');
});

test('a grown crop at a different farm cannot satisfy a gardener', t => {
  const f = cropFixture(t, 1);
  const other = FarmingData.CACHE.patches.find(p => p.type === 'ALLOTMENT' && p.x < 3300);
  f.farm.patches = { [FarmingData.patchKey(other)]: f.state };
  assert.equal(f.ready(), false);
});
test('agreement time is recorded once and accepting again does not invalidate a planted crop', t => {
  const f = cropFixture(t, 0); f.garden.vset(f.p, f.task.varbit, 0);
  const event = { player: f.p, npcId: 2663, option: 'I will grow you some marigolds' };
  f.garden.handleDialogueChoice(event);
  const since = f.garden.timerOf(f.p, 'elstan-accepted');
  assert.ok(since > 0);
  f.state.plantedAt = since + 1;
  f.garden.handleDialogueChoice(event);
  assert.equal(f.garden.timerOf(f.p, 'elstan-accepted'), since);
  assert.equal(f.ready(), true);
});

test('legacy task with no planting timestamp can recover by replanting', t => {
  const f = cropFixture(t, 1);
  f.garden.setTimer(f.p, 'lyra-accepted', 0);
  assert.equal(f.ready(), false);
  const since = f.garden.timerOf(f.p, 'lyra-accepted');
  assert.ok(since > 0);
  f.state.plantedAt = since + 1;
  assert.equal(f.ready(), true);
});
