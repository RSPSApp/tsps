// Run after yarn build: node --test tests/hunter-bird-snare-timing.test.cjs
// Bird snares as rsprox captures play them (local 1002659, rev 243, and the index's rev 230-243): the bird lands before
// the snare closes, is back 6 ticks after it is gone, and snares laid in a row stand 4 ticks apart.
const assert = require("node:assert/strict");
const { before, afterEach, test } = require("node:test");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const SkillingTimer = require("../plugins/skills/SkillingTimer");
const C = require("../plugins/skills/hunter/Context.Hunter");
const { H } = C;
const Traps = require("../plugins/skills/hunter/Traps.Hunter");
const Rumours = require("../plugins/skills/hunter/Rumours.Hunter");

const BIRD_LANDONTRAP = 5171, HUMAN_LAYTRAP = 5208, SETNOOSE = 2646;
let core, index = 9600, nearbyNpcs = [], saved = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  H.data = require("../plugins/skills/hunter/Data.Hunter").build(core);
  // Placement physics and the world's fan-out are isolated; the actor, bird, inventory, timers and trap logic are real.
  H.core = { ...core,
    MapObjects: { getType: () => null }, RegionManager: { blocked: () => false }, Sounds: { playAreaSound() {} },
    ObjectManager: { register() {}, deregister() {}, objectsAt: () => [] },
    World: { ...core.World, getRemovedObjects: () => [], getNearbyNpcsForUpdate: () => nearbyNpcs, getNearbyPlayersForUpdate: () => [] },
  };
  saved = World.getItems().splice(0);
});
afterEach(() => {
  H.traps.clear(); H.actions.clear(); H.players.clear(); H.reserved.clear(); H.hidden.clear();
  nearbyNpcs = []; World.getItems().splice(0);
});

/** One game tick: the Hunter task runs before the players' clicks. */
function tick() { H.tick++; SkillingTimer.step("hunter"); C.processActions(); Traps.process(); C.processHidden(); }
const ticks = (n) => { for (let i = 0; i < n; i++) tick(); };

function hunter(t, log = []) {
  H.api = { emitCustomEvent: (name, request) => {
    if (name === "hunter:success") log.push("hunter:success");
    if (name === "eagles-peak:box-traps") request.unlocked = true;
  } };
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++); p.setUsername(`snaretime${p.getIndex()}`); p.setRegistered(true);
  p.setLocation(new core.Location(3323, 3302, 0)); p.needsPlacement = false;
  p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, 99).setMaxLevel(core.Skill.HUNTER, 99);
  p.getInventory().adds(core.ItemIdentifiers.BIRD_SNARE, 10);
  p.getInventory().adds(core.ItemIdentifiers.BOX_TRAP, 5);
  const seen = { log, animations: [], sounds: [] };
  t.mock.method(p.getMovementQueue(), "canWalk", () => false);
  t.mock.method(p, "performAnimation", (a) => { seen.animations.push(a.getId()); });
  t.mock.method(p.getPacketSender(), "sendSound", (id) => { seen.sounds.push(id); return p.getPacketSender(); });
  t.mock.method(p.getPacketSender(), "sendTypedMessage", (_type, text) => { log.push(text); return p.getPacketSender(); });
  ticks(10); // an earlier test's timer
  SkillingTimer.clear(p);
  return { p, ...seen };
}

const traps = (p) => [...H.traps].filter((trap) => trap.player === p);
function click(p, x, kind = core.ItemIdentifiers.BIRD_SNARE) {
  p.setLocation(new core.Location(x, 3302, 0));
  Traps.activate({ player: p, itemId: kind });
}

function bird(t, at, id = core.NpcIdentifiers.GOLDEN_WARBLER) {
  const npc = core.NPC.create(id, at.clone());
  npc.setRegistered(true); npc.setNeedsPlacement(false);
  const animations = [];
  t.mock.method(npc, "performAnimation", (a) => { animations.push(a.getId()); });
  t.after(() => npc.setRegistered(false));
  nearbyNpcs = [npc];
  return { npc, animations };
}

/** A standing snare whose owner has stepped off it, with a bird lured and just seen on it. */
function landed(t, roll, log) {
  const h = hunter(t, log);
  h.p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, 5); // a level that can miss
  t.mock.method(Math, "random", () => roll);
  click(h.p, 3323); ticks(3);
  const [trap] = traps(h.p);
  h.p.setLocation(new core.Location(3320, 3302, 0));
  const b = bird(t, trap.location.clone().add(1, 0));
  while (trap.state === "idle") tick();
  assert.equal(trap.state, "luring");
  b.npc.setLocation(trap.location.clone()); // its own walk, between this tick and the next
  tick();
  return { ...h, trap, ...b, animations: b.animations };
}

test("snares laid in a row stand on ticks 3, 7, 11 and 15 (live 569, 573, 577, 581)", (t) => {
  const { p, animations, sounds } = hunter(t);
  const start = H.tick, stood = [];
  const until = (n) => { while (H.tick - start < n) { tick(); if (traps(p).length > stood.length) stood.push(H.tick - start); } };
  const layAt = (n, x) => { until(n); const count = traps(p).length; click(p, x); if (traps(p).length > count) stood.push(H.tick - start); };
  layAt(0, 3323);
  assert.deepEqual([animations.splice(0), sounds.splice(0)], [[HUMAN_LAYTRAP], [SETNOOSE]], "the first plays its set-up");
  until(3); animations.length = 0;
  layAt(6, 3325); // live's line at 572
  assert.equal(animations.includes(HUMAN_LAYTRAP), false, "no set-up animation while the timer runs");
  until(7);
  assert.equal(animations.includes(HUMAN_LAYTRAP), true, "the snare standing plays it");
  layAt(11, 3327); // 577: the timer is up on the click's own tick
  layAt(15, 3329); // 581
  until(20);
  assert.deepEqual(stood, [3, 7, 11, 15]);
  assert.deepEqual(sounds, [], "only the first plays the set-up sound");
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.BIRD_SNARE), 6);
});

test("a snare laid after the timer has run out takes its 3 ticks again", (t) => {
  const { p, sounds } = hunter(t);
  click(p, 3323); ticks(3);
  assert.equal(traps(p).length, 1);
  ticks(5); sounds.length = 0;
  click(p, 3325); ticks(2);
  assert.equal(traps(p).length, 1);
  tick();
  assert.equal(traps(p).length, 2);
  assert.deepEqual(sounds, [SETNOOSE]);
});

test("walking off during a set-up does not make the next snare quicker than the first", (t) => {
  const { p } = hunter(t);
  click(p, 3323); tick();
  p.setLocation(new core.Location(3324, 3302, 0)); tick();
  assert.equal(H.actions.has(p), false);
  click(p, 3324);
  assert.equal(traps(p).length, 0);
  tick();
  assert.equal(traps(p).length, 1, "3 ticks after the first click");
});

test("box traps keep their own set-up time right after a snare", (t) => {
  const { p } = hunter(t);
  click(p, 3323); ticks(3);
  ticks(3);
  click(p, 3325, core.ItemIdentifiers.BOX_TRAP); tick();
  assert.equal(traps(p).length, 1);
  tick();
  assert.equal(traps(p).length, 2);
});

test("laid, caught and failed snares and box traps stand at rotation 2", (t) => {
  const { p } = hunter(t);
  click(p, 3323); ticks(3);
  ticks(4);
  click(p, 3325, core.ItemIdentifiers.BOX_TRAP); ticks(2);
  assert.equal(traps(p).length, 2);
  for (const trap of traps(p)) {
    const creature = H.data.creatures.find((c) => c.trap === trap.kind);
    for (const state of ["idle", "caught", "failed"]) {
      Traps.setState(trap, state, creature);
      assert.equal(trap.objects[0].getFace(), 2, `${trap.kind} ${state}`);
    }
  }
});

// Live: on the snare at 589, bird_landontrap 592, the trapping loc and the bird gone 593, full 595, back 599.
for (const [name, roll, closed] of [["caught", 0, "caught"], ["missed", 0.9999, "failed"]]) {
  test(`a ${name} bird lands 3 ticks after it reaches the snare, which closes a tick later`, (t) => {
    const { trap, npc, animations } = landed(t, roll);
    // `landed` ends one tick after the bird got there.
    assert.deepEqual(animations, []);
    assert.equal(npc.getMovementQueue().isMovementBlocked(), true, "it stays on the snare");
    tick(); assert.deepEqual(animations, []);
    tick(); assert.deepEqual([animations, trap.state], [[BIRD_LANDONTRAP], "luring"]);
    tick(); assert.equal(trap.state, "closing");
    assert.equal(npc.isVisible(), name === "missed");
    if (name === "missed") assert.equal(npc.getMovementQueue().isMovementBlocked(), false, "free to fly on");
    ticks(2); assert.equal(trap.state, closed);
    if (name === "caught") {
      ticks(3); assert.equal(npc.isVisible(), false);
      tick(); assert.equal(npc.isVisible(), true, "back 6 ticks after it was gone");
      assert.equal(npc.getMovementQueue().isMovementBlocked(), false);
      assert.ok(npc.getLocation().equals(npc.getSpawnPosition()));
    }
  });
}

// rsprox captures, rev 230-243: 1,299 catches at rotation 2.
for (const [from, dx, dy, suffix] of [["north", 0, 1, "s"], ["south", 0, -1, "n"], ["east", 1, 0, "w"], ["west", -1, 0, "e"]]) {
  test(`a box trap closing on a chinchompa from the ${from} shows the _${suffix} loc, and it is back after 7 ticks`, (t) => {
    const { p } = hunter(t);
    t.mock.method(Math, "random", () => 0);
    click(p, 3323, core.ItemIdentifiers.BOX_TRAP); ticks(2);
    const [trap] = traps(p);
    p.setLocation(new core.Location(3318, 3302, 0));
    const { npc } = bird(t, trap.location.clone().add(dx, dy), core.NpcIdentifiers.CHINCHOMPA);
    while (trap.state === "idle") tick();
    npc.setLocation(trap.location.clone()); tick();
    assert.equal(trap.state, "closing");
    assert.equal(trap.objects[0].getId(), core.CacheDefinitions.getLocId(`hunting_boxtrap_trapping_chinchompa_${suffix}`));
    assert.equal(trap.objects[0].getFace(), 2);
    ticks(6); assert.equal(npc.isVisible(), false);
    tick(); assert.equal(npc.isVisible(), true);
  });
}

test("a fight cancels a snare clicked on the tick the timer is up, as any other set-up", (t) => {
  const { p } = hunter(t);
  click(p, 3323); ticks(3); ticks(4);
  t.mock.method(p.getCombat(), "getAttacker", () => ({}));
  click(p, 3325); tick();
  assert.equal(traps(p).length, 1);
  assert.equal(H.actions.has(p), false);
});

test("a bird on a snare that goes away is let go", (t) => {
  const { trap, npc } = landed(t, 0);
  Traps.remove(trap);
  assert.equal(npc.getMovementQueue().isMovementBlocked(), false);
  assert.equal(H.reserved.has(npc), false);
  ticks(6);
  assert.equal(npc.isVisible(), true);
});

test("the dismantle lines come before what the catch completes (live 600: diary message last)", (t) => {
  const log = [];
  const { p, trap } = landed(t, 0, log);
  ticks(6); log.length = 0;
  p.setLocation(trap.location.clone().add(-1, 0));
  Traps.check({ player: p, object: trap.objects.at(-1) }); ticks(2);
  assert.deepEqual(log, ["You dismantle the trap.", "You've caught a golden warbler.", "hunter:success"]);
});

// A rumour's rare part and what the catch completes, each where live sends it (rsprox captures): box traps 1104, 1108,
// 1118, 1129 and 4002 (8 of 8), nets 1108, 1115 and 1128 (part after), deadfalls 1105, 1108 and 1757 (22 of 23).
// No recording has a part from a snare: ours follows its other lines.
const PART = "part", DONE = "hunter:success", LINES = ["You dismantle the trap.", "caught"];
for (const [kind, creature, order] of [
  ["box", "CHINCHOMPA", [PART, ...LINES, DONE]],
  ["bird", "TROPICAL_WAGTAIL", [...LINES, DONE, PART]],
  ["swamp", "SWAMP_LIZARD", [...LINES, DONE, PART]],
  ["deadfall", "PYRE_FOX", [DONE, PART, ...LINES]],
]) {
  test(`a ${kind} catch with a rumour part sends ${order.join(", ")}`, (t) => {
    const log = [], { p } = hunter(t, log);
    const emit = H.api.emitCustomEvent;
    H.api.emitCustomEvent = (name, request) => { emit(name, request); if (name === "hunter:success") Rumours.success(request); };
    t.mock.method(p, "sendMessage", (text) => { if (/rare piece/.test(text)) log.push(PART); });
    t.mock.method(Math, "random", () => 0);
    const state = Rumours.state(p);
    state.assignments[3] = { task: Rumours.tasks.findIndex((task) => task.npc === creature), count: 0, found: false };
    state.active = 3;
    const object = new core.GameObject(H.data.traps[kind].idle, new core.Location(3322, 3302, 0), 10, 0, null);
    H.traps.add({ player: p, area: null, kind, state: "caught", location: object.getLocation(), objects: [object], expires: H.tick + 100,
      creature: H.data.creatures.find((c) => c.npc === core.NpcIdentifiers[creature]) });
    log.length = 0;
    Traps.check({ player: p, object }); ticks(3);
    assert.deepEqual(log.map((line) => (/^You've caught/.test(line) ? "caught" : line)), order);
    assert.equal(state.assignments[3].count, 1, "one catch counts once");
    assert.equal(state.assignments[3].found, true);
  });
}
