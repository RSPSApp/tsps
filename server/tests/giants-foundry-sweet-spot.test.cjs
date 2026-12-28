// Run after `yarn build`: node --test tests/giants-foundry-sweet-spot.test.cjs
//
// Clicks on the machine being worked, replayed from two rsprox.com recordings (rev 241):
// A = a8ee79f581054a2ea9b9326e10e70dcf, B = e08077a543814b2bb45aa8cee6ad104b.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const Shared = require('../plugins/minigames/giantsfoundry/Shared.GiantsFoundry');
const Tools = require('../plugins/minigames/giantsfoundry/Tools.GiantsFoundry');

const V = Shared.VARBIT;
const PERFECT = '<col=229628>Your quick reactions allow you to find the perfect position to work the preform!';
const REPAIR = '<col=229628>Your quick reactions allow you to repair some of the quality of your preform!';
const OVERWORK = '<col=ff3045>Your attempt to overwork the preform causes you to miss the action altogether.';
const HAMMER = { object: Shared.OBJECT.TRIP_HAMMER, tool: Tools.TOOL.HAMMER, temperature: 900, xp: 4.5, sound: 5601 };
const GRIND = { object: Shared.OBJECT.GRINDSTONE, tool: Tools.TOOL.GRIND, temperature: 450, xp: 3.2, sound: 5604 };
const POLISH = { object: Shared.OBJECT.POLISHING_WHEEL, tool: Tools.TOOL.POLISH, temperature: 200, xp: 3.3, sound: 5608 };
const uses = new Map();

before(() => {
  CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent() {} });
  Tools({ onObjectInteraction: (name, options) => uses.set(name, options.Use) });
});

/** A player at `machine` with the preform at `completion`; `sweetAt` is where the gold border comes. */
function working(t, machine, { completion, sweetAt, stage = machine === HAMMER ? 0 : 1, quality = 50, startQuality = 50, now }) {
  const { Equipment, Location } = Shared.core();
  const attributes = new Map();
  const location = new Location(3363, 11496, 0);
  let log = [];
  const packets = {
    getVarbit: () => 0,
    sendVarbit() {},
    sendSound: (id) => log.push(`sound ${id}`),
    sendClientScript: (id, value) => log.push(`border ${value}`),
  };
  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getEquipment: () => ({ contains: () => false, get: (slot) => (slot === Equipment.WEAPON_SLOT ? { getId: () => Shared.ITEM.PREFORM } : { getId: () => -1 }) }),
    getLocation: () => location,
    getPacketSender: () => packets,
    performAnimation() {},
    sendMessage: (text) => log.push(text),
  };
  t.mock.method(Shared, 'questComplete', () => true);
  t.mock.method(Shared, 'step', () => {});
  t.mock.method(Shared, 'playerSays', (_player, text) => log.push(text));
  t.mock.method(Shared, 'addXp', (_player, _skill, xp) => log.push(`xp ${xp}`));
  t.after(() => Shared.stopWork(player));
  // Difficulty 0: three stages. Stage 0 is the hammer's; the machine being tested has the other two.
  Shared.set(player, V.PREFORM_DIFFICULTY, 0);
  Shared.set(player, V.SEED_FIRST, machine.tool);
  Shared.set(player, V.SEED_FIRST + 1, machine.tool);
  Shared.set(player, V.TEMPERATURE, machine.temperature);
  Shared.set(player, V.COMPLETION, completion);
  Shared.set(player, V.PREFORM_QUALITY, quality);
  Shared.set(player, V.PREFORM_START_QUALITY, startQuality);
  Shared.setField(player, 'sweetSpots', sweetAt === undefined ? [] : [{ stage, at: sweetAt }]);
  const click = () => uses.get(machine.object)({ player });
  click();
  return {
    click,
    use: (other) => uses.get(other.object)({ player }),
    set: (varbit, value) => Shared.set(player, varbit, value),
    get: (varbit) => Shared.get(player, varbit),
    /** Runs one game tick, after a click when `clicks` says so; what the player got, and the two bars' change. */
    tick(clicks = 0) {
      log = [];
      const [progress, heat] = [Shared.get(player, V.COMPLETION), Shared.get(player, V.TEMPERATURE)];
      for (let i = 0; i < clicks; i++) click();
      Shared.runTick(player, now++);
      return { log, progress: Shared.get(player, V.COMPLETION) - progress, heat: Shared.get(player, V.TEMPERATURE) - heat };
    },
  };
}

const NOTHING = { log: [], progress: 0, heat: 0 };
const beat = (machine, progress, heat, extra = []) => ({ log: [`sound ${machine.sound}`, `xp ${machine.xp}`, ...extra], progress, heat });

test('a trip hammer sweet spot is green on the click and pays on the next fall of the hammer (A 40-55)', (t) => {
  const run = working(t, HAMMER, { completion: 80, sweetAt: 120, now: 40 });
  assert.deepEqual(run.tick(), beat(HAMMER, 20, -25)); // 40
  for (let i = 41; i < 45; i++) assert.deepEqual(run.tick(), NOTHING);
  assert.deepEqual(run.tick(), beat(HAMMER, 20, -25, ['border 1'])); // 45
  assert.deepEqual(run.tick(), NOTHING); // 46
  assert.deepEqual(run.tick(1), { ...NOTHING, log: ['border 2'] }); // 47: the click
  assert.deepEqual(run.tick(), NOTHING); // 48
  assert.deepEqual(run.tick(), NOTHING); // 49
  assert.deepEqual(run.tick(), { log: [PERFECT, 'sound 2192', 'xp 9', 'border 0'], progress: 70, heat: -25 }); // 50
  for (let i = 51; i < 55; i++) assert.deepEqual(run.tick(), NOTHING);
  assert.deepEqual(run.tick(), beat(HAMMER, 20, -25)); // 55: ordinary XP again
});

test('a polishing wheel sweet spot wins back 5 lost quality and keeps the wheel\'s beat (A 1059-1063, B 5630-5634)', (t) => {
  const run = working(t, POLISH, { completion: 400, sweetAt: 410, quality: 40, now: 1057 });
  assert.deepEqual(run.tick(), NOTHING);
  assert.deepEqual(run.tick(), beat(POLISH, 10, -17, ['border 1'])); // 1059
  assert.deepEqual(run.tick(), NOTHING); // 1060
  assert.deepEqual(run.tick(1), { log: ['border 2', REPAIR, 'sound 2192', 'xp 6.6', 'border 0'], progress: 60, heat: -17 }); // 1061
  assert.equal(run.get(V.PREFORM_QUALITY), 45);
  assert.deepEqual(run.tick(), NOTHING); // 1062
  assert.deepEqual(run.tick(), beat(POLISH, 10, -17)); // 1063
});

test('quality never rises above what the preform started with', (t) => {
  const run = working(t, POLISH, { completion: 400, sweetAt: 410, quality: 48, now: 1 });
  run.tick(); run.tick(); run.tick();
  assert.equal(run.tick(1).log[1], REPAIR);
  assert.equal(run.get(V.PREFORM_QUALITY), 50);
});

test('overworking says so on the machine\'s next beat, which neither works nor heats (A 135-139, 260-280)', (t) => {
  const grind = working(t, GRIND, { completion: 400, now: 134 });
  grind.tick();
  assert.deepEqual(grind.tick(), beat(GRIND, 10, 15)); // 135
  assert.deepEqual(grind.tick(), NOTHING); // 136
  assert.deepEqual(grind.tick(1), { ...NOTHING, log: [OVERWORK] }); // 137
  assert.deepEqual(grind.tick(), NOTHING); // 138
  assert.deepEqual(grind.tick(), beat(GRIND, 10, 15)); // 139

  const hammer = working(t, HAMMER, { completion: 80, now: 260 });
  assert.deepEqual(hammer.tick(), beat(HAMMER, 20, -25)); // 260
  assert.deepEqual(hammer.tick(1), NOTHING); // 261: no line on the click
  hammer.tick(); hammer.tick();
  assert.deepEqual(hammer.tick(1), NOTHING); // 264
  assert.deepEqual(hammer.tick(), { ...NOTHING, log: [OVERWORK] }); // 265: one line for both clicks
});

test('a second click inside the window loses the sweet spot without damage (Wiki)', (t) => {
  const run = working(t, HAMMER, { completion: 80, sweetAt: 100, now: 40 });
  run.tick();
  assert.deepEqual(run.tick(2), { ...NOTHING, log: ['border 2'] });
  run.tick(); run.tick(); run.tick();
  assert.deepEqual(run.tick(), { ...NOTHING, log: [OVERWORK, 'border 0'] });
  assert.equal(run.get(V.PREFORM_QUALITY), 50);
});

test('a sweet spot at the wrong heat has its line and sound, then damages the preform (rsprox.net 101, tick 5860)', (t) => {
  const run = working(t, POLISH, { completion: 400, sweetAt: 410, now: 1 });
  run.tick(); run.tick();
  run.set(V.TEMPERATURE, 900);
  run.tick();
  const hit = run.tick(1);
  assert.deepEqual(hit, { log: ['border 2', PERFECT, 'sound 2192', 'border 0', 'sound 2724'], progress: 0, heat: -17 });
  assert.equal(run.get(V.PREFORM_QUALITY), 45);
});

test('an unclicked window closes after 9 ticks; a clicked one waits for the hammer', (t) => {
  const missed = working(t, HAMMER, { completion: 80, sweetAt: 100, now: 40 });
  missed.tick();
  for (let i = 1; i < 9; i++) missed.tick();
  assert.deepEqual(missed.tick().log, ['border 0']); // 49

  const late = working(t, HAMMER, { completion: 80, sweetAt: 100, now: 40 });
  late.tick();
  for (let i = 1; i < 8; i++) late.tick();
  assert.deepEqual(late.tick(1).log, ['border 2']); // 48
  assert.deepEqual(late.tick().log, []); // 49
  assert.equal(late.tick().progress, 70); // 50
});

test('a grindstone sweet spot pays on the stone\'s own beat', (t) => {
  const run = working(t, GRIND, { completion: 400, sweetAt: 410, now: 1 });
  run.tick();
  assert.deepEqual(run.tick(), beat(GRIND, 10, 15, ['border 1']));
  assert.deepEqual(run.tick(1), { ...NOTHING, log: ['border 2'] });
  assert.deepEqual(run.tick(), { log: [PERFECT, 'sound 2192', 'xp 6.4', 'border 0'], progress: 60, heat: 15 });
});

test('a sweet spot can finish the sword', (t) => {
  const run = working(t, POLISH, { completion: 950, sweetAt: 960, stage: 2, now: 1 });
  run.tick(); run.tick(); run.tick();
  assert.deepEqual(run.tick(1), {
    log: ['border 2', PERFECT, 'sound 2192', 'xp 6.6', 'border 0', 'Looks like the sword is finished. I should take it to Kovac.'],
    progress: 40, heat: -17,
  });
  assert.deepEqual(run.tick(), NOTHING);
});

test('going to another machine after the click loses the sweet spot', (t) => {
  const run = working(t, POLISH, { completion: 400, sweetAt: 410, now: 1 });
  run.tick(); run.tick();
  run.click();
  run.use(GRIND);
  run.use(POLISH);
  assert.deepEqual(run.tick(), NOTHING);
  assert.deepEqual(run.tick(), beat(POLISH, 10, -17));
});
