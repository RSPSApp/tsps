// Run after yarn build: node --test tests/hunter-pitfalls.test.cjs
// Pitfalls against rsprox captures 1108, 1757, 1858, 4046, 4051 (issues #4433, #4441, #4442, #4443): the pit is the map's
// 2x2 multiloc on its own varbit, with a coord timer; the creature steps in and falls 8 ticks after the jump and the pit
// shows full at 11; a miss is a leap across, and only that pit refuses the creature next.
const assert = require('node:assert/strict');
const { before, afterEach, test } = require('node:test');
const path = require('node:path');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { NPC } = require('../dist/game/entity/impl/npc/NPC');
const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
const C = require('../plugins/skills/hunter/Context.Hunter');
const SkillingTimer = require('../plugins/skills/SkillingTimer');
const { H } = C;
const Traps = require('../plugins/skills/hunter/Traps.Hunter');
const Pitfalls = require('../plugins/skills/hunter/Pitfalls.Hunter');

// Feldip Hills larupia pit hunting_pitfall_8 (19260, varbit hunt_pitfall_state8 2965), rotation 2, crossed north-south.
const PIT = { id: 19260, x: 2543, y: 2908, varbit: 2965 };
const NORTH = [2543, 2910], SOUTH = [2543, 2907];
let core, index = 9300, pit;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(PIT.x, PIT.y);
  H.core = core;
  H.data = require('../plugins/skills/hunter/Data.Hunter').build(core);
  H.api = { emitCustomEvent() {} };
  pit = core.MapObjects.get(PIT.id, new core.Location(PIT.x, PIT.y, 0), null);
  assert.ok(pit, 'the map places pit 19260 at 2543,2908');
});

afterEach(() => {
  for (const trap of [...H.traps]) Traps.remove(trap);
  for (const player of [...H.players]) Pitfalls.clear({ player });
  H.actions.clear(); H.players.clear(); H.reserved.clear(); H.hidden.clear();
});

function hunter(t, [x, y]) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++); p.setUsername('pitfall' + p.getIndex()); p.setRegistered(true);
  p.setLocation(new core.Location(x, y, 0)); p.needsPlacement = false;
  p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, 99).setMaxLevel(core.Skill.HUNTER, 99);
  p.getInventory().adds(core.ItemIdentifiers.KNIFE, 1).adds(core.ItemIdentifiers.TEASING_STICK, 1).adds(core.ItemIdentifiers.LOGS, 5);
  const sent = { messages: [], scripts: [], projectiles: 0, sounds: [] };
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendMessage', text => { sent.messages.push(text); return sender; });
  const script = sender.sendClientScript.bind(sender);
  t.mock.method(sender, 'sendClientScript', (...args) => { sent.scripts.push(args); return script(...args); });
  t.mock.method(sender, 'sendProjectile', () => { sent.projectiles++; return sender; });
  const sound = sender.sendSound.bind(sender);
  t.mock.method(sender, 'sendSound', (...args) => { sent.sounds.push(args[0]); return sound(...args); });
  H.players.add(p);
  return { p, sent };
}

function larupia(t, [x, y]) {
  const npc = new NPC(core.NpcIdentifiers.SPINED_LARUPIA, new core.Location(x, y, 0));
  npc.setRegistered(true);
  const seen = { animations: [], graphics: [] };
  const animate = npc.performAnimation.bind(npc), graphic = npc.performGraphic.bind(npc);
  t.mock.method(npc, 'performAnimation', a => { seen.animations.push([H.tick, a.getId()]); return animate(a); });
  t.mock.method(npc, 'performGraphic', g => { seen.graphics.push([H.tick, g.getId()]); return graphic(g); });
  return { npc, seen };
}

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    // The world's update clears a moved player's placement flag each tick.
    for (const player of H.players) player.setNeedsPlacement(false);
    H.tick++; SkillingTimer.step('hunter'); C.processActions(); Traps.process(); C.processHidden(); Pitfalls.process();
  }
}

function layPit(p) {
  Traps.lay(p, 'pit', pit.getLocation(), pit);
  tick(1);
  return [...H.traps].find(trap => trap.player === p);
}

function tease(p, npc) {
  Pitfalls.tease({ player: p, npc, npcId: npc.getId() });
  tick(1);
}

/** Jumps the pit with the catch roll forced; returns the tick the jump started. */
function jump(p, success) {
  const api = H.api;
  H.api = { emitCustomEvent(name, request) { if (name === 'hunter:catch-chance') request.chance = success ? 1 : 0; } };
  const at = H.tick;
  try {
    Pitfalls.jump({ player: p, object: pit });
    tick(2);
  } finally { H.api = api; }
  return at;
}

const varbit = p => p.getPacketSender().getVarbit(PIT.varbit);
const coord = (x, y) => (x << 14) | y;

test('a set pit is the map multiloc on its varbit, with the coord timer and no spawned loc (#4441)', t => {
  const { p, sent } = hunter(t, NORTH);
  const trap = layPit(p);
  assert.ok(trap, 'the pit is set');
  assert.equal(varbit(p), 1, 'hunt_pitfall_state8 shows the spiked pit');
  assert.deepEqual(trap.objects, [pit], 'the 2x2 map loc stays the trap');
  assert.ok(core.MapObjects.exists(pit), 'the base loc is still on the map');
  assert.equal(core.ObjectDefinition.forPlayer(PIT.id, p).getName(), 'Spiked pit');
  assert.deepEqual(sent.scripts.slice(-2), [[6678, coord(PIT.x, PIT.y)], [5478, coord(PIT.x, PIT.y), 4, 301, 16765184, 1]]);
  assert.equal(trap.expires - H.tick, 300);
});

test('Jump on the set pit is reached from whichever side the player stands (#4441)', t => {
  for (const [from, arrive] of [[[2543, 2912], NORTH], [[2543, 2905], SOUTH]]) {
    const { p } = hunter(t, from);
    const object = (() => { p.setLocation(new core.Location(...arrive, 0)); const trap = layPit(p); p.setLocation(new core.Location(...from, 0)); return trap.objects[0]; })();
    let arrived = null;
    const api = PluginManager.createApi('PitfallRouteTest');
    const saved = PluginManager.objectHooksByName;
    PluginManager.objectHooksByName = new Map();
    t.after(() => { PluginManager.objectHooksByName = saved; });
    api.onObjectInteraction('Spiked pit', { Jump: ({ player }) => { arrived = player.getLocation().clone(); return true; } });
    const steps = [];
    new ObjectActionPacketListener().executeAction(p, object.getId(), object.getLocation().getX(), object.getLocation().getY(), 1);
    for (let i = 0; i < 10 && !arrived; i++) {
      core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process();
      p.getMovementQueue().beginCycle();
      p.getMovementQueue().process();
      core.TaskManager.processWalkTo(p.getIndex());
      steps.push(`${p.getLocation().getX()},${p.getLocation().getY()}`);
    }
    assert.ok(arrived, `Jump fires from ${from}`);
    assert.deepEqual([arrived.getX(), arrived.getY()], arrive, `from ${from} the player stops on its own side (${steps.join(' > ')})`);
    for (const trap of [...H.traps]) Traps.remove(trap);
  }
});

test('teasing makes the creature follow with the teasing sound and no message (#4443)', t => {
  const { p, sent } = hunter(t, NORTH);
  const { npc } = larupia(t, [2543, 2911]);
  tease(p, npc);
  assert.equal(npc.getFollowing(), p, 'the engine follow chases the player');
  assert.ok(sent.sounds.includes(2524));
  assert.deepEqual(sent.messages, []);
});

test('a catch falls in 8 ticks after the jump and shows full at 11; the same pit catches the next creature (#4442, #4433)', t => {
  const { p, sent } = hunter(t, NORTH);
  const trap = layPit(p);
  for (let round = 0; round < 2; round++) {
    const { npc, seen } = larupia(t, [2543, 2911]);
    tease(p, npc);
    const at = jump(p, true);
    // A bare moveTo drops an NPC from clients for a tick; an exact move keeps it in view.
    const moves = { exact: 0, bare: 0 };
    let inExact = false;
    const exact = npc.exactMove.bind(npc), move = npc.moveTo.bind(npc);
    t.mock.method(npc, 'exactMove', (...args) => { moves.exact++; inExact = true; try { return exact(...args); } finally { inExact = false; } });
    t.mock.method(npc, 'moveTo', l => { if (!inExact) moves.bare++; return move(l); });
    assert.equal(npc.isVisible(), true, 'the creature is still there after the jump');
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], SOUTH, 'the player lands three tiles from the start');
    tick(at + 7 - H.tick);
    assert.equal(varbit(p), 1, 'not collapsed before +8');
    assert.deepEqual(moves, { exact: 3, bare: 0 }, 'three steps, each an exact move');
    tick(1);
    assert.equal(varbit(p), 2, '+8: collapsing');
    assert.deepEqual(seen.animations.at(-1), [at + 8, 5234]);
    // The player jumped south across a rotation-2 pit: the other way from the loc's, so state 4 and collapse_2.
    assert.deepEqual(seen.graphics.at(-1), [at + 8, 935]);
    assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [PIT.x, PIT.y], 'it falls on the loc coord, along the loc column');
    tick(3);
    assert.equal(varbit(p), 4, '+11: the full pit');
    assert.equal(trap.state, 'caught');
    assert.deepEqual(sent.scripts.at(-1), [5478, coord(PIT.x, PIT.y), 4, 141, 2031427, 1]);
    assert.equal(npc.isVisible(), false);
    tick(1);
    assert.equal(npc.isVisible(), true, 'back at its spawn a tick later');
    sent.messages.length = 0;
    Traps.dismantle({ player: p, object: pit });
    tick(1);
    assert.equal(varbit(p), 0, 'dismantled');
    assert.ok(!sent.messages.includes('Lure this creature across a different pit.'));
    p.setLocation(new core.Location(...NORTH, 0));
    layPit(p);
  }
});

test('a miss leaps over the pit in view with its two leap projectiles, follows on, and only refuses that pit next (#4442, #4433)', t => {
  const { p, sent } = hunter(t, NORTH);
  const trap = layPit(p);
  const { npc, seen } = larupia(t, [2543, 2911]);
  tease(p, npc);
  const projectiles = [];
  t.mock.method(p.getPacketSender(), 'sendProjectile', (start, end, offset, speed, id, sh, eh, lock, delay) => {
    projectiles.push([id, start.getX(), start.getY(), end.getX(), end.getY(), delay, speed]); return p.getPacketSender(); });
  const at = jump(p, false);
  tick(at + 5 - H.tick);
  assert.deepEqual(seen.animations.at(-1), [at + 5, 5231], '+5: the big-cat leap');
  assert.equal(npc.getAnimation?.()?.getDelay?.() ?? 20, 20, 'started 20 cycles late');
  assert.equal(npc.isVisible(), true, 'the creature never vanishes');
  const size = npc.getSize(), from = npc.getLocation();
  // Both halves of the creature fly four tiles across, 53 to 90 cycles, from opposite corners turned with the
  // leap: heading south proj1 starts on its south-west tile, proj2 on its north-east (1108 21492, larupia 427).
  const far = size - 1;
  assert.deepEqual(projectiles, [
    [939, from.getX(), from.getY(), from.getX(), from.getY() - 4, 53, 90],
    [940, from.getX() + far, from.getY() + far, from.getX() + far, from.getY() + far - 4, 53, 90]]);
  tick(2);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [PIT.x, PIT.y - size], '+7: landed beyond the pit');
  assert.ok(npc.isTelejumping(), 'the landing is a telejump: in view, no glide');
  if (size > 1) assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [SOUTH[0], SOUTH[1] - 2], 'the landing knocks the player back two tiles');
  assert.equal(varbit(p), 1, 'the pit is still set');
  assert.equal(trap.state, 'idle');
  tick(1);
  assert.equal(npc.getFollowing(), null, '+8: it stands while the leap animation ends');
  tick(1);
  assert.equal(npc.getFollowing(), p, '+9: the chase goes on without another tease');
  // Larupia capture ticks 438 and 471: the player still jumps back; three ticks later the creature refuses.
  const refused = () => {
    sent.messages.length = 0;
    const jumpAt = H.tick, start = p.getLocation().clone();
    Pitfalls.jump({ player: p, object: pit });
    tick(2);
    assert.notDeepEqual([p.getLocation().getX(), p.getLocation().getY()], [start.getX(), start.getY()], 'the player jumps');
    assert.deepEqual(sent.messages, []);
    tick(jumpAt + 3 - H.tick);
    assert.deepEqual(sent.messages, ["The larupia won't jump the same pit twice in a row."]);
    assert.equal(varbit(p), 1, 'the pit is still set');
  };
  tick(2);
  assert.equal(p.getForceMovement(), null, 'the knock-back ends');
  p.setLocation(new core.Location(...SOUTH, 0));
  refused();
  // A fresh tease doesn't make it forget the pit (ticks 464, 474).
  Pitfalls.clear({ player: p });
  npc.setLocation(new core.Location(2543, 2911, 0));
  p.setLocation(new core.Location(...NORTH, 0));
  tease(p, npc);
  refused();
});

test('a creature 4 tiles out steps at +3, +5, +7, +8 onto the loc coord, falls at +10 and fills the pit at +13 (larupia tick 506)', t => {
  const { p } = hunter(t, [2544, 2910]);
  layPit(p);
  const { npc, seen } = larupia(t, [2545, 2912]);
  tease(p, npc);
  const at = jump(p, true);
  const where = {};
  for (const n of [3, 5, 7, 8, 9]) { tick(at + n - H.tick); where[n] = [npc.getLocation().getX(), npc.getLocation().getY()]; }
  assert.deepEqual(where, { 3: [2544, 2911], 5: [2543, 2910], 7: [2543, 2909], 8: [2543, 2908], 9: [2543, 2908] });
  assert.equal(varbit(p), 1);
  tick(1);
  assert.equal(varbit(p), 2, '+10: collapsing');
  assert.deepEqual(seen.animations.at(-1), [at + 10, 5234]);
  tick(2);
  assert.equal(varbit(p), 2);
  tick(1);
  assert.equal(varbit(p), 4, '+13: full');
});

test('several creatures can be teased at once; the bite plays its animation and sound (larupia capture)', t => {
  const { p, sent } = hunter(t, NORTH);
  const first = larupia(t, [2543, 2911]), second = larupia(t, [2544, 2911]);
  for (const { npc } of [first, second]) {
    const coordinator = npc.getMovementCoordinator();
    coordinator.setRadius(4);
    t.after(() => coordinator.setRadius(4));
  }
  const teaseAt = H.tick;
  tease(p, first.npc);
  tease(p, second.npc);
  assert.equal(first.npc.getFollowing(), p);
  assert.equal(second.npc.getFollowing(), p, 'a second tease adds a second chaser');
  assert.ok(first.npc.getMovementCoordinator().getRadius() >= 16, 'the walk home is lifted while teased');
  tick(teaseAt + 3 - H.tick);
  assert.deepEqual(first.seen.animations.at(-1), [teaseAt + 3, 5228], 'hunter_big_cat_bite three ticks after the tease');
  assert.ok(sent.sounds.includes(666), 'panther_attack');
  Pitfalls.clear({ player: p });
  assert.equal(first.npc.getMovementCoordinator().getRadius(), 4, 'its radius comes back when the chase ends');
  assert.equal(second.npc.getFollowing(), null);
});

test('a creature caught after a miss forgets the leapt pit once it is back (user report)', t => {
  const { p, sent } = hunter(t, NORTH);
  layPit(p);
  const { npc } = larupia(t, [2543, 2911]);
  tease(p, npc);
  const missAt = jump(p, false);
  tick(missAt + 9 - H.tick);
  // Catch it at the other Feldip pit, 19261 at 2552,2904 (rotation 1, crossed east-west).
  const other = core.MapObjects.get(19261, new core.Location(2552, 2904, 0), null);
  p.setLocation(new core.Location(2551, 2904, 0));
  npc.setLocation(new core.Location(2549, 2904, 0));
  p.getInventory().adds(core.ItemIdentifiers.LOGS, 1);
  Traps.lay(p, 'pit', other.getLocation(), other); tick(1);
  const api = H.api;
  H.api = { emitCustomEvent(name, request) { if (name === 'hunter:catch-chance') request.chance = 1; } };
  const at = H.tick;
  try { Pitfalls.jump({ player: p, object: other }); tick(2); } finally { H.api = api; }
  tick(at + 15 - H.tick);
  assert.equal(npc.isVisible(), true, 'caught and back at its spawn');
  // Tease it again and take it over the first pit.
  sent.messages.length = 0;
  npc.setLocation(new core.Location(2543, 2911, 0));
  p.setLocation(new core.Location(...NORTH, 0));
  tease(p, npc);
  const again = jump(p, true);
  tick(again + 4 - H.tick);
  assert.ok(!sent.messages.some(m => m.includes("won't jump the same pit")), sent.messages.join(' | '));
});

test('with two teased, a creature that leapt this pit gives way to one that has not', t => {
  const { p, sent } = hunter(t, NORTH);
  layPit(p);
  const first = larupia(t, [2543, 2911]);
  tease(p, first.npc);
  const missAt = jump(p, false);
  tick(missAt + 9 - H.tick);
  const second = larupia(t, [2544, 2912]);
  p.setLocation(new core.Location(...NORTH, 0));
  first.npc.setLocation(new core.Location(2543, 2911, 0));
  tease(p, second.npc);
  sent.messages.length = 0;
  const at = jump(p, true);
  // It starts 4 tiles from the loc coord: it falls at +10 and the pit is full at +13.
  tick(at + 13 - H.tick);
  assert.ok(!sent.messages.some(m => m.includes("won't jump the same pit")), sent.messages.join(' | '));
  assert.equal(varbit(p), 4, 'the second larupia is caught');
  assert.equal(second.npc.isVisible(), false);
});

test('the trap trick: a second creature jumped over the pit while the first still crosses falls in too, and each is dismantled (Wiki: Pitfall)', t => {
  const { p, sent } = hunter(t, NORTH);
  const trap = layPit(p);
  const first = larupia(t, [2543, 2911]);
  tease(p, first.npc);
  const at = jump(p, true);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], SOUTH);
  const second = larupia(t, [2543, 2906]);
  tick(1);
  tease(p, second.npc);
  assert.equal(trap.state, 'closing', 'the first larupia is still walking over the pit');
  const again = jump(p, true);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], NORTH, 'the player jumps the pit again');
  tick(at + 11 - H.tick);
  assert.equal(trap.state, 'caught');
  assert.equal(varbit(p), 4, 'the first catch fills the pit');
  tick(again + 11 - H.tick);
  assert.deepEqual(second.seen.animations.at(-1), [again + 8, 5234], 'the second larupia falls in too');
  assert.deepEqual([second.npc.getLocation().getX(), second.npc.getLocation().getY()], [PIT.x, PIT.y]);
  assert.equal(varbit(p), 4, 'the pit still shows full');
  assert.equal(trap.extra?.npc, core.NpcIdentifiers.SPINED_LARUPIA, 'the pit holds the second catch');
  tick(200);
  assert.ok(H.traps.has(trap), 'a trap-trick pit does not decay (Wiki: Pitfall, Trivia)');
  const raw = () => p.getInventory().getAmount(core.ItemIdentifiers.RAW_LARUPIA);
  p.setLocation(new core.Location(...NORTH, 0));
  Traps.dismantle({ player: p, object: pit });
  tick(2);
  assert.equal(raw(), 1, 'the first catch');
  assert.ok(H.traps.has(trap), 'the pit stays for the second catch');
  assert.equal(varbit(p), 4);
  Traps.dismantle({ player: p, object: pit });
  tick(2);
  assert.equal(raw(), 2, 'the second catch');
  assert.ok(!H.traps.has(trap));
  assert.equal(varbit(p), 0, 'dismantled');
  assert.equal(sent.messages.filter(m => m.includes('Wait until')).length, 0);
});

test('the trap trick closes once the first creature has fallen: a later jump is refused', t => {
  const { p } = hunter(t, NORTH);
  const trap = layPit(p);
  const first = larupia(t, [2543, 2911]);
  tease(p, first.npc);
  const at = jump(p, true);
  tick(at + 8 - H.tick);
  assert.equal(varbit(p), 2, 'the first larupia has fallen');
  const second = larupia(t, [2543, 2906]);
  tease(p, second.npc);
  jump(p, true);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], SOUTH, 'no jump over a collapsing pit');
  tick(10);
  assert.equal(trap.extra, undefined);
  assert.equal(second.npc.isVisible(), true);
});

test('the trap trick: the pit cannot be dismantled while the second creature is still crossing', t => {
  const { p, sent } = hunter(t, NORTH);
  const trap = layPit(p);
  const first = larupia(t, [2543, 2911]);
  tease(p, first.npc);
  const at = jump(p, true);
  const second = larupia(t, [2543, 2906]);
  tick(1);
  tease(p, second.npc);
  const again = jump(p, true);
  tick(at + 11 - H.tick);
  assert.equal(trap.state, 'caught');
  assert.ok(again + 11 > H.tick, 'the second larupia has not filled the pit yet');
  Traps.dismantle({ player: p, object: pit });
  tick(1);
  assert.ok(sent.messages.includes('Wait until the creature has finished investigating your trap.'));
  assert.ok(H.traps.has(trap));
});

test('the trap trick: a second creature that has fallen keeps its catch when its NPC goes (an NPC reload)', t => {
  const { p, sent } = hunter(t, NORTH);
  const trap = layPit(p);
  const first = larupia(t, [2543, 2911]);
  tease(p, first.npc);
  jump(p, true);
  const second = larupia(t, [2543, 2906]);
  tick(1);
  tease(p, second.npc);
  const again = jump(p, true);
  tick(again + 9 - H.tick);
  assert.equal(trap.state, 'caught', 'the first catch fills the pit');
  assert.deepEqual(second.seen.animations.at(-1), [again + 8, 5234], 'the second larupia has fallen');
  second.npc.setRegistered(false);
  tick(150);
  assert.ok(H.traps.has(trap), 'the pit does not collapse with both catches');
  assert.ok(!trap.trick);
  assert.equal(trap.extra?.npc, core.NpcIdentifiers.SPINED_LARUPIA, 'the pit holds the second catch');
  const raw = () => p.getInventory().getAmount(core.ItemIdentifiers.RAW_LARUPIA);
  p.setLocation(new core.Location(...NORTH, 0));
  Traps.dismantle({ player: p, object: pit });
  tick(2);
  Traps.dismantle({ player: p, object: pit });
  tick(2);
  assert.equal(raw(), 2, 'both catches');
  assert.ok(!H.traps.has(trap));
  assert.equal(sent.messages.filter(m => m.includes('Wait until')).length, 0);
});

test('the trap trick: a second creature that fills the pit before the first (on a detour) keeps the pit from decaying', t => {
  const { p } = hunter(t, NORTH);
  const trap = layPit(p);
  const first = larupia(t, [2543, 2911]);
  tease(p, first.npc);
  // A wall on its diagonal: the first larupia takes the long way round (route's axis-only detour).
  first.npc.setLocation(new core.Location(2547, 2913, 0));
  const canMove = core.RegionManager.canMove;
  core.RegionManager.canMove = (x, y, nx, ny, ...rest) => (x !== nx && y !== ny ? false : canMove.call(core.RegionManager, x, y, nx, ny, ...rest));
  let at;
  try { at = jump(p, true); } finally { core.RegionManager.canMove = canMove; }
  const second = larupia(t, [2543, 2906]);
  tick(1);
  tease(p, second.npc);
  const again = jump(p, true);
  tick(again + 11 - H.tick);
  assert.equal(trap.state, 'closing', 'the first larupia is still on its detour');
  assert.equal(trap.extra?.npc, core.NpcIdentifiers.SPINED_LARUPIA, 'the second catch is held');
  const third = larupia(t, [2543, 2911]);
  tick(1);
  tease(p, third.npc);
  assert.ok(H.reserved.has(third.npc), 'a third larupia teased');
  jump(p, true);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], NORTH, 'no third creature over the pit');
  tick(at + 30 - H.tick);
  assert.equal(trap.state, 'caught', 'the first catch fills the pit');
  tick(200);
  assert.ok(H.traps.has(trap), 'a trap-trick pit does not decay (Wiki: Pitfall, Trivia)');
  const raw = () => p.getInventory().getAmount(core.ItemIdentifiers.RAW_LARUPIA);
  p.setLocation(new core.Location(...NORTH, 0));
  Traps.dismantle({ player: p, object: pit });
  tick(2);
  Traps.dismantle({ player: p, object: pit });
  tick(2);
  assert.equal(raw(), 2, 'both catches');
  assert.ok(!H.traps.has(trap));
});

test('the trap trick: the held second catch fills the pit when the first creature goes before it falls', t => {
  const { p } = hunter(t, NORTH);
  const trap = layPit(p);
  const first = larupia(t, [2543, 2911]);
  tease(p, first.npc);
  first.npc.setLocation(new core.Location(2547, 2913, 0));
  const canMove = core.RegionManager.canMove;
  core.RegionManager.canMove = (x, y, nx, ny, ...rest) => (x !== nx && y !== ny ? false : canMove.call(core.RegionManager, x, y, nx, ny, ...rest));
  try { jump(p, true); } finally { core.RegionManager.canMove = canMove; }
  const second = larupia(t, [2543, 2906]);
  tick(1);
  tease(p, second.npc);
  const again = jump(p, true);
  tick(again + 11 - H.tick);
  assert.equal(trap.state, 'closing', 'the first larupia is still on its detour');
  assert.equal(trap.extra?.npc, core.NpcIdentifiers.SPINED_LARUPIA, 'the second catch is held');
  first.npc.setRegistered(false);
  tick(1);
  assert.equal(trap.state, 'caught', 'the pit shows full for the held catch');
  assert.equal(trap.creature?.npc, core.NpcIdentifiers.SPINED_LARUPIA);
  assert.equal(trap.extra, null, 'no hidden second catch left');
  assert.ok(varbit(p) === 3 || varbit(p) === 4, 'the full pit varbit');
  assert.ok(Number.isFinite(trap.expires), 'a full pit with one catch keeps its timer');
  const raw = () => p.getInventory().getAmount(core.ItemIdentifiers.RAW_LARUPIA);
  p.setLocation(new core.Location(...NORTH, 0));
  Traps.dismantle({ player: p, object: pit });
  tick(2);
  assert.equal(raw(), 1, 'the held catch');
  assert.ok(!H.traps.has(trap), 'one Dismantle empties the pit');
});

test('the trap trick: a second creature unregistered right after its fill is not held twice', t => {
  const { p } = hunter(t, NORTH);
  const trap = layPit(p);
  const first = larupia(t, [2543, 2911]);
  tease(p, first.npc);
  jump(p, true);
  const second = larupia(t, [2543, 2906]);
  tick(1);
  tease(p, second.npc);
  const again = jump(p, true);
  tick(again + 11 - H.tick);
  assert.equal(trap.state, 'caught');
  assert.equal(trap.extra?.npc, core.NpcIdentifiers.SPINED_LARUPIA, 'the second catch is held');
  const raw = () => p.getInventory().getAmount(core.ItemIdentifiers.RAW_LARUPIA);
  p.setLocation(new core.Location(...NORTH, 0));
  // The 1-tick Dismantle completes before the creatures move on the next tick, as its NPC goes.
  Traps.dismantle({ player: p, object: pit });
  second.npc.setRegistered(false);
  tick(1);
  assert.equal(raw(), 1);
  assert.equal(trap.extra, null, 'the held catch was moved to the pit, not held again');
  for (let i = 0; i < 3; i++) { Traps.dismantle({ player: p, object: pit }); tick(2); }
  assert.equal(raw(), 2, 'two creatures, two catches');
  assert.ok(!H.traps.has(trap));
});

test('the catch schedule follows the captured distances', () => {
  assert.deepEqual(Pitfalls.catchSchedule(2), [5, 6]);
  assert.deepEqual(Pitfalls.catchSchedule(3), [3, 5, 6]);
  assert.deepEqual(Pitfalls.catchSchedule(4), [3, 5, 7, 8]);
});

test('the full pit value follows the jump direction and the loc rotation (captures 1108, 1757, 1858)', () => {
  const at = (face) => ({ getFace: () => face });
  // Rotation 2 (graahk pit 15, kyatt pits 2 and 3): north 3, south 4.
  assert.equal(Pitfalls.fullValue(at(2), 0), 3); assert.equal(Pitfalls.fullValue(at(2), 2), 4);
  // Rotation 1 (graahk pit 16): west 3, east 4. Rotation 3 (antelope pits 17, 18): east 3, west 4.
  assert.equal(Pitfalls.fullValue(at(1), 3), 3); assert.equal(Pitfalls.fullValue(at(1), 1), 4);
  assert.equal(Pitfalls.fullValue(at(3), 1), 3); assert.equal(Pitfalls.fullValue(at(3), 3), 4);
});

// Regression: a wall on the direct walk. Blocking the first diagonal step forces the wall-avoiding route: one tile a
// step, axis by axis, round the blocked tile, then onto the loc coord; the catch still completes.
// Old behaviour (sign-step walk with no wall check) steps to 2544,2911 at +3, so the +3 assertion fails there.
test('a wall on the direct walk: the creature detours round it, one tile a step, and the pit still catches', t => {
  const { p } = hunter(t, [2544, 2910]);
  layPit(p);
  const { npc, seen } = larupia(t, [2545, 2912]);
  tease(p, npc);
  const canMove = core.RegionManager.canMove;
  t.mock.method(core.RegionManager, 'canMove', (x, y, nx, ny, ...rest) =>
    !(x === 2545 && y === 2912 && nx === 2544 && ny === 2911) && canMove(x, y, nx, ny, ...rest));
  const at = jump(p, true);
  const where = {};
  for (const n of [3, 5, 7, 9, 11]) { tick(at + n - H.tick); where[n] = [npc.getLocation().getX(), npc.getLocation().getY()]; }
  assert.deepEqual(where, { 3: [2544, 2912], 5: [2543, 2912], 7: [2543, 2911], 9: [2543, 2910], 11: [2543, 2909] });
  tick(at + 17 - H.tick);
  assert.equal(varbit(p), 4, 'the pit shows full after the detour');
  assert.ok(!seen.animations.some(([, id]) => id === 5231), 'a caught creature does not leap');
});

// Regression: no route at all (every move blocked): the creature does not cross. jumpWith returns early: no walk, no
// leap, no fall; the pit stays set and the player still jumps. Old behaviour caught it straight across.
test('a creature with no route to the pit does not cross it: no walk, no leap, the pit stays set', t => {
  const { p, sent } = hunter(t, NORTH);
  layPit(p);
  const { npc, seen } = larupia(t, [2543, 2911]);
  tease(p, npc);
  const start = npc.getLocation().clone();
  t.mock.method(core.RegionManager, 'canMove', () => false);
  const at = jump(p, true);
  tick(at + 20 - H.tick);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [start.getX(), start.getY()], 'it never moved');
  assert.ok(!seen.animations.some(([, id]) => id === 5231 || id === 5234), 'no leap or collapse');
  assert.equal(varbit(p), 1, 'the pit is still set');
  assert.equal(trapState(p), 'idle', 'the pit is not closing or caught');
  assert.ok(!sent.messages.some(m => m.includes('won\'t jump')), sent.messages.join(' | '));
});

// Regression: a miss whose landing is blocked. The creature does not leap across (the leap needs a clear landing).
// The landing tile is also the player's own destination, so the block arms only once the player has jumped; the
// player still lands there (the stub is only consulted after the jump).
test('a miss whose landing is blocked: the creature does not leap across the pit', t => {
  const { p } = hunter(t, NORTH);
  layPit(p);
  const { npc, seen } = larupia(t, [2543, 2911]);
  tease(p, npc);
  // The larupia is 2x2: its landing is the tile two south of the pit edge (2543,2906); the player lands on 2543,2907.
  const landing = new core.Location(2543, 2906, 0);
  const blocked = core.RegionManager.blocked;
  const at = H.tick;
  t.mock.method(core.RegionManager, 'blocked', (loc, area) =>
    (H.tick > at && loc.getX() === landing.getX() && loc.getY() === landing.getY()) || blocked(loc, area));
  const start = npc.getLocation().clone();
  jump(p, false);
  tick(at + 12 - H.tick);
  assert.ok(!seen.animations.some(([, id]) => id === 5231), 'no leap animation');
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [start.getX(), start.getY()], 'it stays put');
  assert.equal(varbit(p), 1, 'the pit is still set');
});

function trapState(p) {
  return [...H.traps].find(trap => trap.player === p)?.state ?? 'none';
}

// Regression: a missed jump's EDGE_TICK step moves towards the pit's edge (main's behaviour), never onto the pit
// footprint. Creature on the edge tile (2543,2910): it stays there at +3. One column off (2545,2910): one tile west.
test('a missed jump: a creature already on the edge tile stays there at +3 (it does not step into the pit)', t => {
  const { p } = hunter(t, NORTH);
  layPit(p);
  const { npc } = larupia(t, [2543, 2910]);
  tease(p, npc);
  const at = jump(p, false);
  tick(at + 3 - H.tick);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [2543, 2910], 'at +3 it is still on the edge tile');
});

test('a missed jump: a creature one column off the edge steps one tile towards the edge at +3', t => {
  const { p } = hunter(t, NORTH);
  layPit(p);
  const { npc } = larupia(t, [2545, 2910]);
  tease(p, npc);
  const at = jump(p, false);
  tick(at + 3 - H.tick);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [2544, 2910], 'at +3 it is one tile west, on the edge row');
});
