// Run after `yarn build`: node --test tests/swamp-decay-chill.test.cjs
const assert = require("node:assert/strict");
const { test, before, beforeEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const SwampDecay = require("../plugins/areas/SwampDecay.plugin");
const Chill = require("../plugins/areas/Chill.plugin");

let core;
let queued = [];
/** The next game tick: the tasks due run. */
const nextTick = () => { const due = queued; queued = []; for (const task of due) task.execute(); };
/** Answers "swamp-decay:warded" / "chill:protect", as a worn ward or Fire of Dehumidification would. */
let shielded = false;
/** Answers "swamp-decay:protect", as Filliman's camp aura does. */
let campProtected = false;

before(async () => {
  await CachePipeline.initialize();
  core = { ...PluginManager.getCoreApi(), TaskManager: { submit: (task) => queued.push(task) }, CombatSpecial: { updateBar() {} } };
  for (const plugin of [SwampDecay, Chill]) {
    plugin.register({
      core,
      onServerStartup: (handler) => { if (handler.name === "defineWards") handler(); },
      onPlayerLogin() {}, onPlayerMapSquareChange() {}, onPlayerLogout() {}, onCustomEvent() {},
      emitCustomEvent: (name, request) => {
        if (name === SwampDecay.PROTECT_EVENT && campProtected) {
          request.protected = true;
          request.player.sendMessage("The aura of Fillimans camp protects you from the swamp.");
          return;
        }
        request.protected = shielded;
      },
    });
  }
});

beforeEach(() => {
  shielded = false;
  campProtected = false;
  queued = [];
  for (const plugin of [SwampDecay, Chill]) plugin._test.timers.clear();
});

function fakePlayer(x, y) {
  const levels = new Map(core.Skill.values().map((skill) => [skill, 50]));
  const player = {
    at: new Location(x, y, 0), carried: new Set(), messages: [], hits: [], run: 100, special: 100, interfaceOpen: false,
    getLocation: () => player.at,
    getHitpoints: () => 50,
    isRegistered: () => true,
    sounds: [],
    sendMessage: (message) => player.messages.push(message),
    graphics: [],
    performGraphic: (graphic) => player.graphics.push([graphic.getId(), graphic.getDelay()]), performAnimation() {},
    busy: () => false,
    isLocked: () => player.locked === true,
    hasBlockingInterface: () => player.interfaceOpen,
    getPacketSender: () => ({ sendSoundEffect: (id) => player.sounds.push(id) }),
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => player.hits.push(...hits) }) }),
    getInventory: () => ({ contains: (id) => player.carried.has(id) }),
    getEquipment: () => ({ contains: () => false }),
    setRunEnergy: (value) => { player.run = value; },
    setSpecialPercentage: (value) => { player.special = value; },
    level: (skill) => levels.get(skill),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => levels.get(skill),
      decreaseCurrentLevel: (skill, amount, minimum) => levels.set(skill, Math.max(minimum, levels.get(skill) - amount)),
      setLevel: (skill, value) => levels.set(skill, value),
    }),
  };
  return player;
}

const repeat = (times, step) => { for (let i = 0; i < times; i++) step(); };

test("swamp decay strikes 200 ticks after the swamp is entered, and again 200 later", () => {
  const { decay } = SwampDecay._test;
  const player = fakePlayer(3440, 3340);
  repeat(200, () => decay(player));
  assert.equal(player.hits.length, 0, "the timer starts on the first tick in the swamp");
  decay(player);
  assert.deepEqual(player.messages, ["The swamp decays you!"]);
  assert.deepEqual([player.hits.length, player.sounds.length], [0, 0], "the wound comes a tick after the message (rsprox 1635 ticks 227, 228)");
  nextTick();
  assert.equal(player.hits.length, 1);
  assert.ok(player.sounds[0] >= 518 && player.sounds[0] <= 521, `sound ${player.sounds[0]}`);
  const damage = player.hits[0].getDamage();
  assert.ok(damage >= 1 && damage <= 3, `damage ${damage}`);
  repeat(200, () => decay(player));
  nextTick();
  assert.equal(player.hits.length, 2);
});

test("the decay area is the Wiki's four map squares: the swamp's east strikes, the road north of it does not", () => {
  const { decay, timers } = SwampDecay._test;
  const east = fakePlayer(3506, 3440);
  repeat(201, () => decay(east));
  assert.deepEqual(east.messages, ["The swamp decays you!"]);
  const north = fakePlayer(3440, 3340);
  decay(north);
  north.at = new Location(3410, 3488, 0);
  repeat(200, () => decay(north));
  assert.deepEqual(north.messages, ["The swamp decay effect is now over."]);
  assert.equal(timers.has(north), false);
});

test("Filliman's camp turns the decay away with its own line", () => {
  const listeners = {};
  const Quest = require("../plugins/quests/quests/NatureSpirit.Quest");
  const anything = new Proxy(function () {}, { get: (_, key) => (key === "core" ? core : anything), apply: () => anything });
  Quest(new Proxy({}, { get: (_, key) => (key === "core" ? core : key === "onCustomEvent" ? (name, handler) => { listeners[name] = handler; } : anything) }));
  const camper = Object.assign(fakePlayer(3440, 3333), {});
  const request = { player: camper, protected: false };
  listeners["swamp-decay:protect"](request);
  assert.equal(request.protected, true);
  assert.deepEqual(camper.messages, ["The aura of Fillimans camp protects you from the swamp."]);
  const below = { player: fakePlayer(3442, 9734), protected: false };
  listeners["swamp-decay:protect"](below);
  assert.equal(below.protected, true, "in the grotto too (rsprox.com 246a7568 t4962, e4757109 t1650)");
  assert.equal(below.player.messages.length, 1);
  const outside = { player: fakePlayer(3440, 3350), protected: false };
  listeners["swamp-decay:protect"](outside);
  assert.equal(outside.protected, false);
});

test("a ward drops a running decay timer without the over line", () => {
  const { decay, timers } = SwampDecay._test;
  const player = fakePlayer(3440, 3340);
  decay(player);
  assert.equal(timers.has(player), true);
  shielded = true;
  decay(player);
  assert.equal(timers.has(player), false);
  assert.deepEqual(player.messages, []);
});

test("a blessed sickle or the Rod of Ivandis stops the timer; content may protect against a strike", () => {
  const { decay, timers } = SwampDecay._test;
  for (const ward of [core.ItemIdentifiers.SILVER_SICKLE_B_, core.ItemIdentifiers.ROD_OF_IVANDIS_1_]) {
    const player = fakePlayer(3440, 3340);
    player.carried.add(ward);
    decay(player);
    assert.equal(timers.has(player), false);
  }
  const warded = fakePlayer(3440, 3340);
  shielded = true;
  repeat(201, () => decay(warded));
  assert.equal(warded.hits.length + warded.messages.length, 0);
});

test("a decay timer runs on outside the swamp, and ends harmlessly there", () => {
  const { decay, timers } = SwampDecay._test;
  const player = fakePlayer(3440, 3340);
  decay(player);
  player.at = new Location(3222, 3218, 0);
  repeat(200, () => decay(player));
  assert.deepEqual(player.messages, ["The swamp decay effect is now over."]);
  assert.equal(player.hits.length, 0);
  assert.equal(timers.has(player), false);
});

test("walking out through the north gate stops the decay timer; a teleport past it does not", () => {
  const { decay, timers } = SwampDecay._test;
  const walker = fakePlayer(3444, 3457);
  decay(walker);
  walker.at = new Location(3444, 3458, 0);
  decay(walker);
  assert.equal(timers.has(walker), false);
  const teleporter = fakePlayer(3420, 3340);
  decay(teleporter);
  teleporter.at = new Location(3444, 3470, 0);
  decay(teleporter);
  assert.equal(timers.has(teleporter), true);
});

test("coming into the southern bridge's zone starts the two minutes again, from inside the swamp too (rsprox 1635 t26-227, rsprox.com e4757109 t1832-2033)", () => {
  const { decay } = SwampDecay._test;
  for (const from of [[3432, 3327], [3423, 3335]]) {
    const player = fakePlayer(3440, 3340);
    repeat(150, () => decay(player));
    player.at = new Location(...from, 0);
    decay(player);
    player.at = new Location(3425, 3334, 0);
    decay(player);
    player.at = new Location(3431, 3328, 0); // about inside it
    repeat(200, () => decay(player));
    assert.deepEqual(player.messages, [], String(from));
    decay(player);
    assert.deepEqual(player.messages, ["The swamp decays you!"], String(from));
    repeat(200, () => decay(player));
    assert.equal(player.messages.length, 2, "200 from strike to strike");
  }
});

test("coming back in by the north gate starts a running timer again (rsprox.com bf485a95 t1801-2001, 246a7568 t4336-4536)", () => {
  const { decay, timers } = SwampDecay._test;
  const player = fakePlayer(3440, 3340);
  repeat(100, () => decay(player));
  player.at = new Location(3496, 3486, 0); // a teleport out: the timer runs on
  repeat(50, () => decay(player));
  player.at = new Location(3444, 3458, 0);
  decay(player);
  player.at = new Location(3444, 3457, 0);
  decay(player);
  player.at = new Location(3440, 3440, 0);
  repeat(199, () => decay(player));
  assert.deepEqual(player.messages, []);
  decay(player);
  assert.deepEqual(player.messages, ["The swamp decays you!"]);
  assert.equal(timers.has(player), true);
});

test("a decay strike waits for an open chat or a jump, comes as it ends and counts on from there (rsprox.com e4757109 t1616-1650, rsprox 1638 t2909-2913)", () => {
  const { decay } = SwampDecay._test;
  for (const state of ["interfaceOpen", "locked"]) {
    const player = fakePlayer(3440, 3340);
    repeat(190, () => decay(player));
    player[state] = true;
    repeat(40, () => decay(player));
    assert.deepEqual(player.messages, [], state);
    player[state] = false;
    decay(player);
    assert.deepEqual(player.messages, ["The swamp decays you!"], state);
    repeat(199, () => decay(player));
    assert.equal(player.messages.length, 1);
    decay(player);
    assert.equal(player.messages.length, 2);
  }
  const away = fakePlayer(3440, 3340);
  decay(away);
  away.at = new Location(3222, 3218, 0);
  away.interfaceOpen = true;
  repeat(210, () => decay(away));
  assert.deepEqual(away.messages, []);
  away.interfaceOpen = false;
  decay(away);
  assert.deepEqual(away.messages, ["The swamp decay effect is now over."], "b63de824 t3309-3317");
});

test("the timer comes round in Filliman's grotto, and does not start there", () => {
  const { decay, timers } = SwampDecay._test;
  const player = fakePlayer(3440, 3337);
  decay(player);
  player.at = new Location(3442, 9734, 0);
  repeat(200, () => decay(player));
  assert.deepEqual(player.messages, ["The swamp decays you!"], "a strike, for the camp's aura to turn away");
  assert.equal(timers.has(player), true);
  const inside = fakePlayer(3442, 9734);
  decay(inside);
  assert.equal(timers.has(inside), false);
});

test("with the blessed sickle a running timer goes on, each strike a line instead; Filliman's aura comes first (rsprox.com d3035462 t200, t400, e4757109 t1650, t2033)", () => {
  const { decay } = SwampDecay._test;
  const LINE = "The blessed sickle prevents the swamp from decaying you.";
  const running = fakePlayer(3440, 3340);
  repeat(100, () => decay(running));
  running.carried.add(core.ItemIdentifiers.SILVER_SICKLE_B_);
  repeat(101, () => decay(running));
  assert.deepEqual(running.messages, [LINE]);
  repeat(200, () => decay(running));
  nextTick();
  assert.deepEqual([running.messages, running.hits, running.sounds, running.graphics], [[LINE, LINE], [], [], [[255, 30], [255, 30]]]);
  const bridge = fakePlayer(3428, 3331);
  bridge.carried.add(core.ItemIdentifiers.SILVER_SICKLE_B_);
  repeat(202, () => decay(bridge));
  assert.deepEqual(bridge.messages, [LINE], "the bridge starts it with the sickle carried");
  campProtected = true;
  const camp = fakePlayer(3428, 3331);
  camp.carried.add(core.ItemIdentifiers.SILVER_SICKLE_B_);
  repeat(202, () => decay(camp));
  assert.deepEqual(camp.messages, ["The aura of Fillimans camp protects you from the swamp."], "Filliman's aura comes before the blessed sickle line (e4757109 t1650)");
});

test("the cold drains every skill by 1 each ten ticks, never below 1, empties run first and special every time, and hits 1 a tick on", () => {
  const { chill } = Chill._test;
  const player = fakePlayer(2890, 3720);
  repeat(9, () => chill(player));
  assert.equal(player.level(core.Skill.ATTACK), 50);
  chill(player);
  for (const skill of core.Skill.values()) assert.equal(player.level(skill), 49);
  assert.deepEqual([player.run, player.special], [0, 0]);
  assert.deepEqual(player.hits, [], "capture: the stats on the x0 tick, the hit on the x1");
  nextTick();
  assert.deepEqual(player.hits.map((hit) => hit.getDamage()), [1]);
  player.run = player.special = 60;
  player.getSkillManager().setLevel(core.Skill.HITPOINTS, 1);
  repeat(10, () => chill(player));
  assert.equal(player.level(core.Skill.ATTACK), 48);
  assert.equal(player.level(core.Skill.HITPOINTS), 1, "the cold never kills");
  assert.deepEqual([player.run, player.special], [60, 0], "only the first drain empties run; every drain empties special (capture: varp 300 to 0 each cold tick)");
  player.getHitpoints = () => 1;
  nextTick();
  assert.equal(player.hits.length, 1, "no hit at 1 hitpoint");
});

test("the cold waits for an open interface, stops outside, and may be protected against", () => {
  const { chill, timers } = Chill._test;
  const busy = fakePlayer(2830, 3800);
  busy.interfaceOpen = true;
  repeat(30, () => chill(busy));
  assert.equal(busy.level(core.Skill.ATTACK), 50);
  const warded = fakePlayer(2890, 3720);
  shielded = true;
  repeat(30, () => chill(warded));
  assert.equal(warded.level(core.Skill.ATTACK), 50);
  const gone = fakePlayer(3222, 3218);
  chill(gone);
  assert.equal(timers.has(gone), false);
});
