const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const Harness = require("./helpers/duke-sucellus.cjs");
const createGhorrock = require("../plugins/quests/dt2/Ghorrock.DesertTreasureII");

before(Harness.initialize);

// Desert Treasure II's asylum, the Duke Sucellus boss plugin's preparation run by the quest (Ghorrock module), on a copy
// of the asylum's map as the quest's own prison instance makes it (source origin 2872, 6336).
function arena(t) {
  const h = Harness.harness(t);
  const ghorrock = createGhorrock(h.api);
  const area = new h.core.TemplatedInstanceArea(22, 16);
  for (let x = 0; x < 22; x++)
    for (let y = 0; y < 16; y++)
      area.setChunk(0, x, y, { sourceChunkX: 359 + x, sourceChunkY: 792 + y, sourcePlane: 0, rotation: 0 });
  t.after(() => area.destroy());
  const placed = [];
  t.mock.method(h.core.ObjectManager, "register", (object) => placed.push(object.getId()));
  const prep = ghorrock.startArena(h.p, area);
  h.p.setLocation(prep.tile([3039, 6434]));
  const tick = () => {
    h.step();
    ghorrock.processArena(prep);
  };
  const eyeAnimations = () => h.packets.filter(([name]) => name === "sendObjectAnimation").map(([, , animation]) => animation.getId());
  return { h, ghorrock, prep, placed, tick, eyeAnimations, C: h.C };
}

test("the quest's asylum starts its supplies and room clocks from the arrival's tick, as the boss's room (1703)", (t) => {
  const { ghorrock, prep, placed, tick, eyeAnimations, C } = arena(t);
  ghorrock.processArena(prep);
  assert.equal(prep.tick, 0, "the arrival's own cycle is tick 0, whichever phase started the room");
  tick();
  assert.deepEqual(placed, [], "no supplies on the tick after the arrival");
  tick();
  assert.ok(placed.includes(C.data.objects.arder) && placed.includes(C.data.objects.pestle), "the supplies two ticks after the arrival (1703 ticks 10463, 10465)");
  const rouses = new Set(C.data.animations.eyeRouse);
  let first = null;
  while (first == null && prep.tick < 20) {
    tick();
    if (eyeAnimations().some((id) => rouses.has(id)))
      first = prep.tick;
  }
  assert.equal(first, 4, "the first extremity rouses four ticks after the arrival, as in all sixteen captured entries");
});

test("a feeding in the quest faces the Duke for a tick and he roars the tick after, with no delay (1703 ticks 10931-10934)", (t) => {
  const { h, ghorrock, prep, C } = arena(t);
  const boss = h.core.NPC.create(12195, prep.tile(C.data.site.boss));
  h.add(C.data.items.poison);
  h.p.setPositionToFace(boss.getLocation());
  assert.equal(ghorrock.feedDuke(prep, boss), true);
  assert.ok(h.p.getInteractingMobile() === boss, "faces him as an entity");
  assert.equal(h.p.getPositionToFace(), null, "not the tile of his south-west corner");
  const roars = () => h.packets.filter(([name, id]) => name === "sendSoundEffect" && id === C.data.sounds.roar);
  assert.deepEqual(roars(), [], "no roar on the feeding's tick");
  h.step();
  assert.equal(roars().length, 1);
  assert.equal(roars()[0][3], 0, "the roar carries no delay");
  h.step();
  assert.equal(h.p.getInteractingMobile(), null, "let go a tick after the click");
});

test("the quest's extremities wake, idle every tick until the lethal hit, close on his death animation and die (1703)", (t) => {
  const { ghorrock, prep, placed, tick, eyeAnimations, C } = arena(t);
  const { animations, extremities } = C.data;
  for (let i = 0; i < 3; i++)
    tick();
  const sent = () => eyeAnimations();
  const before = sent().length;
  ghorrock.wakeArena(prep);
  assert.deepEqual(sent().slice(before), new Array(6).fill(animations.eyeWake), "the wake animation on the tick he wakes (10935)");
  placed.length = 0;
  let mark = sent().length;
  tick();
  assert.deepEqual(placed, extremities.map((eye) => eye.id + C.data.objects.eyeAwakeOffset), "the awake locs a tick later (10936)");
  assert.deepEqual(sent().slice(mark), new Array(6).fill(animations.eyeAwake), "with the idle loop");
  for (let i = 0; i < 3; i++) {
    mark = sent().length;
    tick();
    assert.deepEqual(sent().slice(mark), new Array(6).fill(animations.eyeAwake), "the idle loop every tick");
  }
  // The death task plays his death animation at the start of the tick after the lethal hit, before the room's tick.
  prep.gaze = { next: Infinity };
  mark = sent().length;
  placed.length = 0;
  ghorrock.arenaDeathAnimation(prep);
  tick();
  assert.equal(prep.gaze, null, "no gaze after his death");
  assert.deepEqual(sent().slice(mark), new Array(6).fill(animations.eyeDeath), "the closing animation on his death animation's tick, and no idle (11231)");
  mark = sent().length;
  tick();
  assert.deepEqual(sent().slice(mark), new Array(6).fill(animations.eyeDeath), "and on the next (11232)");
  assert.deepEqual(placed, []);
  mark = sent().length;
  tick();
  assert.deepEqual(placed, extremities.map((eye) => eye.id + C.data.objects.eyeDeadOffset), "the dead locs two ticks after it (11233)");
  assert.deepEqual(sent().slice(mark), []);
});

test("coming back to a quest fight already started puts the extremities straight to their awake locs", (t) => {
  const { ghorrock, prep, placed, eyeAnimations, C } = arena(t);
  ghorrock.wakeArena(prep, false);
  assert.deepEqual(eyeAnimations(), [], "no wake animation");
  assert.deepEqual(placed.slice(0, 6), C.data.extremities.map((eye) => eye.id + C.data.objects.eyeAwakeOffset));
});

test("the player's hits on the quest's Duke play his hit sound once a tick, never on a splash (1703)", (t) => {
  const { h, ghorrock, prep, tick, C } = arena(t);
  const { CombatType } = h.core;
  const melee = { getCombatType: () => CombatType.MELEE, isAccurate: () => false };
  const splash = { getCombatType: () => CombatType.MAGIC, isAccurate: () => false };
  const sounds = () => h.packets.filter(([name, id]) => name === "sendAreaSound" && id === C.data.sounds.hit.id);
  ghorrock.arenaHit(prep, melee);
  assert.deepEqual(sounds(), [], "none while he sleeps");
  ghorrock.wakeArena(prep);
  tick();
  ghorrock.arenaHit(prep, melee);
  ghorrock.arenaHit(prep, melee);
  const at = prep.tile(C.data.sounds.hit.tile);
  assert.deepEqual(sounds().map(([, , x, y, z, , delay, radius]) => [x, y, z, delay, radius]), [[at.getX(), at.getY(), at.getZ(), 0, 9]], "one a tick, on his centre tile (3039, 6455), range 9; a zero hit lands too");
  tick();
  ghorrock.arenaHit(prep, splash);
  assert.equal(sounds().length, 1, "a splash plays nothing");
  ghorrock.arenaDeathAnimation(prep);
  tick();
  ghorrock.arenaHit(prep, melee);
  assert.equal(sounds().length, 1, "none after his death animation");
});

test("the quest's asylum widens the NPC view distance for the visit and puts it back after", (t) => {
  const { h, prep } = arena(t);
  const world = h.core.WorldDefinition.getNpcViewDistance();
  h.p.setNpcViewDistance(null);
  prep.widenView();
  assert.equal(h.p.getNpcViewDistance(), 32, "he is in the client's list from the entrance, 20 tiles away");
  prep.widenView();
  prep.restoreView();
  assert.equal(h.p.getNpcViewDistance(), world, "back to the world's when the player leaves through the gate");
  h.p.setNpcViewDistance(20);
  prep.widenView();
  prep.end();
  assert.equal(h.p.getNpcViewDistance(), 20, "another area's range is put back as it was when the instance goes");
});

test("the quest's awake Duke plays the boss's death animation and is counted four ticks after it (1703 ticks 11231, 11235)", () => {
  const definition = Harness.core.NpcDefinition.forId(12195);
  assert.equal(definition.getDeathAnim(), 10181);
  assert.equal(definition.getDeathTicks(), 4);
});
