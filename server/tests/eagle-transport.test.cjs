// From server/: node --test tests/eagle-transport.test.cjs (after yarn build).
//
// The eagle transport system against the OSRS Wiki (Eagle_transport_system, the three far eagles,
// Growing_vine): the hub network, the quest and rope gates, the caves, the Feldip vine and the
// Uzer boulder.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, beforeEach, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const core = PluginManager.getCoreApi();
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerDeathTask } = require('../dist/game/task/impl/PlayerDeath');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { HeadlessBinaryChannel } = require('../dist/net/BinaryChannel');
const { ClientConnection } = require('../dist/net/NetworkBuilder');

let Common, Flight, Eyries, QuestRuntime, tasks, cycle, questDone, spawned, removed, clipped, unclipped, online, now;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  Common = require('../plugins/world/eagletransport/Common.EagleTransport');
  Flight = require('../plugins/world/eagletransport/Flight.EagleTransport');
  Eyries = require('../plugins/world/eagletransport/Eyries.EagleTransport');
  QuestRuntime = require('../plugins/quests/QuestRuntime');
  const api = new Proxy({
    ...PluginManager.createApi('EagleTransportTest'),
    core: {
      ...core,
      TaskManager: { submit: (task) => { task.setRunning(true); task.at = now; tasks.push(task); } },
      World: { ...core.World, getProcessCycle: () => cycle, isPlayerSessionConnected: core.World.isPlayerSessionConnected, getPlayers: () => online },
      RegionManager: {
        ...core.RegionManager, BLOCKED_TILE: core.RegionManager.BLOCKED_TILE,
        addClipping: (x, y, z, flag) => clipped.push([x, y, z, flag]),
        removeClipping: (x, y, z, flag) => unclipped.push([x, y, z, flag]),
      },
    },
    persistAttribute: () => {},
    spawnNpc: (def) => { const n = { ...def, getId: () => def.id, getLocation: () => loc(def.x, def.y, def.z) }; spawned.push(n); return n; },
    removeNpc: (n) => removed.push(n),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  require('../plugins/world/EagleTransport.plugin').register(api);
  // The quest's completion, as QuestRuntime answers it.
  const original = QuestRuntime.getRegisteredQuests;
  QuestRuntime.getRegisteredQuests = () => [{ name: "Eagles' Peak", isComplete: () => questDone }, ...original()];
});

beforeEach(() => {
  tasks = [];
  cycle = 1000;
  questDone = true;
  spawned = [];
  removed = [];
  clipped = [];
  unclipped = [];
  online = [];
  now = 0;
  Eyries.resetBoulder?.();
  if (Eyries.boulder) Object.assign(Eyries.boulder, { npc: null, watching: false });
  clipped = [];
  unclipped = [];
});

/** Runs the queued tasks tick by tick, each on the tick its delay comes due. */
function advance(ticks) {
  for (let i = 0; i < ticks; i++) {
    now++;
    const due = tasks.filter((task) => now - task.at >= Math.max(1, task.delay));
    tasks = tasks.filter((task) => !due.includes(task));
    for (const task of due) {
      task.execute();
      if (task.isRunning()) tasks.push(task);
    }
  }
}

function flush() {
  for (let i = 0; i < 5 && tasks.length; i++) {
    const due = tasks;
    tasks = [];
    for (const task of due) {
      task.execute();
      if (task.isRunning()) tasks.push(task);
    }
  }
}

const loc = (x, y, z = 0) => new core.Location(x, y, z);

function fakePlayer(x = 2022, y = 4960, z = 3, { rope = true, strength = 99 } = {}) {
  let tile = loc(x, y, z);
  const items = new Map(rope ? [[954, 1]] : []);
  const ropes = rope ? [new core.Item(954, 1)] : [];
  const session = { getChannel: () => ({ readyState: 1 }) };
  let mount;
  const player = {
    messages: [], spam: [], boxes: [], attributes: {}, varbits: {}, anims: [], animDelays: [], blocked: false, overlays: 0, forced: null, fades: [], closes: [], sounds: [],
    getLocation: () => tile,
    moveTo: (to) => { tile = to; },
    isRegistered: () => true,
    getSession: () => session,
    sendMessage: (m) => player.messages.push(m),
    getAttribute: (k) => player.attributes[k],
    setAttribute: (k, v) => { player.attributes[k] = v; },
    performAnimation: (a) => { player.anims.push(a.getId?.() ?? a); player.animDelays.push(a.getDelay?.() ?? 0); },
    setForceMovement: (m) => { player.forced = m; },
    getForceMovement: () => player.forced,
    setPositionToFace: () => {},
    getSkillManager: () => ({ getCurrentLevel: () => strength }),
    getHitpoints: () => (player.dead ? 0 : 99),
    getMovementQueue: () => ({ setBlockMovement: (b) => { player.blocked = b; }, reset: () => {} }),
    getDialogueManager: () => ({ startDialogues: (chain) => player.boxes.push(chain) }),
    getPacketSender: () => ({
      sendVarbit: (id, v) => { player.varbits[id] = v; },
      getSubInterfaceAt: () => mount,
      mountSubInterface: (uid, groupId, type, opts) => {
        player.getPacketSender().sendSubInterface(uid, groupId, type, opts);
        return mount = { uid, groupId };
      },
      closeSubInterfaceMount: (own) => {
        assert.equal(own, mount);
        mount = undefined;
        player.getPacketSender().closeSubInterface();
      },
      sendSubInterface: (uid, id, type, opts) => { player.overlays++; player.fades.push([now, opts?.postScripts?.[0]?.args]); },
      sendSoundEffect: (id, loops, delay) => player.sounds.push([id, loops, delay]),
      sendTypedMessage: (type, text) => player.spam.push([type, text]),
      closeSubInterface: () => { player.closes.push(now); },
    }),
    getInventory: () => ({
      getItems: () => ropes,
      getSlotForItemId: (id) => ropes.findIndex(item => item?.getId() === id),
      isSlotOccupied: slot => ropes[slot]?.getAmount() > 0,
      contains: (id) => (items.get(id) ?? 0) > 0,
      delete: (id, n) => items.set(id, (items.get(id) ?? 0) - n),
    }),
    items,
  };
  return player;
}

const at = (player) => { const l = player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const npc = (id, x, y, z = 0) => ({ getId: () => id, getLocation: () => loc(x, y, z) });

test('every id resolves from the cache', () => {
  const { npcs, locs, objs, varbits, seqs } = Common.ids;
  assert.deepEqual([npcs.peakDesert, npcs.peakJungle, npcs.peakPolar], [1487, 1488, 1489]);
  assert.deepEqual([npcs.desert, npcs.jungle, npcs.polar, npcs.boulder], [1491, 1492, 1493, 1496]);
  assert.deepEqual([locs.feldipEnter, locs.feldipExit, locs.rellekkaEnter, locs.rellekkaExit, locs.uzerEnter, locs.uzerExit, locs.vine],
    [19753, 19759, 19762, 19764, 19798, 19791, 19993]);
  assert.deepEqual([locs.feldipDrop, locs.rellekkaDrop, locs.uzerDrop], [19760, 19763, 19792], "the eyries' big (4x2) openings");
  assert.equal(objs.rope, 954);
  assert.equal(varbits.quest, 2780);
  assert.equal(seqs.lasso, 5210, 'swing_lasso, as every recorded flight');
  assert.deepEqual([seqs.push, seqs.dropChat], [5311, 576]);
  // The far eagles appear at the quest's completion stage, 40.
  for (const id of [1491, 1492, 1493]) {
    const def = core.CacheDefinitions.getNpc(id);
    assert.equal(def.transformVarbit, 2780);
    assert.equal(def.transforms.findIndex((t) => t !== -1), 40);
  }
});

test("the far eyries' eagles are their own spawns (1491-1493), shown at eaglepeak_quest 40; they fly to the Peak", () => {
  for (const [far, peak] of [[1491, 1487], [1492, 1488], [1493, 1489]]) {
    const def = core.CacheDefinitions.getNpc(far);
    assert.equal(def.transformVarbit, 2780);
    assert.equal(def.transforms[40], peak, `${far} shows as ${peak} once the quest is done`);
  }
  const npc = { getId: () => 1491, getLocation: () => new core.Location(3422, 9568, 0) };
  assert.deepEqual(Flight.destination(npc), Common.data.peak.arrive, 'back to the Peak, not out again');
});

test('a second click mid-flight does nothing; dying on the way is left to the death', () => {
  const player = fakePlayer();
  Flight.fly(player, npc(1488, 2023, 4961, 3));
  Flight.fly(player, npc(1488, 2023, 4961, 3));
  assert.equal(player.anims.length, 1, 'no second lasso');
  assert.equal(player.messages.length, 0, 'no line: live sends none');
  player.dead = true;
  flush();
  assert.deepEqual(at(player), [2022, 4960, 3], 'not moved');
  assert.equal(player.blocked, true, 'the death keeps movement blocked');
});


test('a completed real death cancels the old flight before its arrival', () => {
  const player = new Player(null);
  const closed = [];
  const sender = new Proxy({ closeSubInterface: (id) => closed.push(id) }, { get: (target, key) => target[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.setUsername('eagle-death');
  player.setRegistered(true);
  player.moveTo(loc(2022, 4960, 3));
  Common.travel(player, Common.data.eyries.jungle.arrive, Common.data.flight.moveTicks);
  player.isDying = true;
  player.setHitpoints(0);
  const death = new PlayerDeathTask(player);
  for (let tick = 0; tick < 5; tick++) death.execute();
  const respawn = at(player);
  assert.equal(player.isDyingReturn(), false);
  assert.ok(player.getHitpoints() > 0);
  flush();
  assert.deepEqual(at(player), respawn, 'the old flight cannot overwrite the completed respawn');
  assert.equal(Boolean(player.__eagleTravelling), false);
  assert.ok(closed.includes((161 << 16) | 1), 'the flight overlay is removed');
});

test('death start cancels flight without unblocking death movement', () => {
  const player = fakePlayer();
  Common.travel(player, Common.data.eyries.jungle.arrive, Common.data.flight.moveTicks);
  player.dead = true;
  PluginManager.emitPlayerBeforeDeath({ player, preventDeath: false });
  assert.equal(Boolean(player.__eagleTravelling), false);
  assert.equal(player.blocked, true);
  flush();
  assert.deepEqual(at(player), [2022, 4960, 3]);
  assert.equal(player.blocked, true);
});

test('logout and disconnect invalidate old callbacks even after a new flight starts', () => {
  for (const emit of ['emitPlayerLogout', 'emitPlayerDisconnect']) {
    const player = fakePlayer();
    let closed = 0;
    player.getPacketSender = ((original) => () => ({ ...original(), closeSubInterface: () => { closed += 1; } }))(player.getPacketSender);
    Common.travel(player, Common.data.eyries.jungle.arrive, Common.data.flight.moveTicks);
    const oldArrival = tasks.shift();
    PluginManager[emit]({ player, username: 'eagle-logout' });
    assert.equal(Boolean(player.__eagleTravelling), false);
    assert.equal(player.blocked, false, 'disconnect releases the living traveller');
    assert.equal(closed, 1);
    Common.travel(player, Common.data.eyries.desert.arrive, Common.data.flight.moveTicks);
    oldArrival.execute();
    assert.deepEqual(at(player), [2022, 4960, 3], 'a stale arrival cannot move or cancel the new trip');
    assert.equal(player.blocked, true);
    flush();
    assert.deepEqual(at(player), Common.data.eyries.desert.arrive);
  }
});

test("the vine cannot consume an item or save growth before Eagles' Peak is complete", () => {
  questDone = false;
  const player = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.getInventory().adds(Common.ids.objs.teasingStick, 1);
  const event = { player, objectId: Common.ids.locs.vine, itemId: Common.ids.objs.teasingStick, handled: false };
  Eyries.guideVine(event);
  assert.equal(event.handled, true);
  assert.equal(player.getInventory().getAmount(Common.ids.objs.teasingStick), 1);
  assert.equal(player.getAttribute(Eyries.VINE_ATTRIBUTE), undefined);
});

test('the Peak eyrie\'s eagles fly out to their eyrie; the far ones only fly back to the Peak', () => {
  const cases = [
    // The capture's landings: t2924, t2969, t2832, then the Peak's t2959 and t2909.
    [npc(1487, 2019, 4957, 3), [3426, 9568, 0]],
    [npc(1488, 2023, 4961, 3), [2520, 9322, 0]],
    [npc(1489, 2026, 4963, 3), [2731, 10205, 0]],
    [npc(1491, 3422, 9568), [2026, 4959, 3]],
    [npc(1492, 2516, 9322), [2026, 4959, 3]],
    [npc(1493, 2727, 10217), [2026, 4959, 3]],
  ];
  for (const [eagle, to] of cases) {
    const player = fakePlayer();
    assert.equal(Flight.fly(player, eagle), true);
    assert.deepEqual(player.anims, [Common.ids.seqs.lasso]);
    assert.equal(player.blocked, true, 'no walking off mid-flight');
    advance(8);
    assert.deepEqual(at(player), to);
    assert.equal(player.blocked, false);
    assert.equal(player.items.get(954), 1, 'the rope is kept');
  }
  assert.equal(Flight.destination(npc(1487, 3200, 3200)), null, 'a Desert eagle elsewhere is not the Peak\'s');
});

test('a flight as live plays it, tick by tick: Peak to polar (t2828-2835; jungle t2965-2972 the same)', () => {
  const player = fakePlayer();
  Flight.fly(player, npc(1489, 2026, 4963, 3));
  // The lasso, 5 cycles in, and its sound; no line.
  assert.deepEqual([player.anims, player.animDelays, player.sounds, player.messages], [[5210], [5], [[2629, 1, 0]], []]);
  assert.deepEqual(player.fades, [], 'no fade yet');
  advance(3);
  assert.deepEqual(player.fades, [[3, [0, 255, 0, 0, 15]]], 'the fade out three ticks on, over 15 cycles');
  assert.deepEqual(at(player), [2022, 4960, 3]);
  advance(1);
  assert.deepEqual(at(player), [2731, 10205, 0], 'the move a tick later');
  assert.equal(player.anims.at(-1), -1, 'the lasso stops with it');
  assert.equal(player.blocked, true);
  advance(1);
  assert.equal(player.fades.length, 1);
  advance(1);
  assert.deepEqual(player.fades.at(-1), [6, [0, 0, 0, 255, 25]], 'back two ticks after the move, over 25 cycles');
  assert.equal(player.blocked, true);
  assert.deepEqual(player.closes, []);
  advance(1);
  assert.deepEqual(player.closes, [7], 'the overlay closes a tick on');
  assert.equal(player.blocked, false, 'and the player is let go');
});

test('the fade back and release depend on where the flight lands: the Peak a tick later, the desert a tick sooner', () => {
  // [eagle, move tick, fade back tick, release tick], counted from the lasso as the capture's flights are.
  for (const [eagle, label, back, release] of [
    [npc(1493, 2730, 10202), 'polar to Peak (t2905-2913)', 7, 8],
    [npc(1491, 3422, 9570), 'desert to Peak (t2955-2963)', 7, 8],
    [npc(1487, 2019, 4957, 3), 'Peak to desert (t2920-2926)', 5, 6],
    [npc(1488, 2024, 4960, 3), 'Peak to jungle (t2965-2972)', 6, 7],
  ]) {
    now = 0;
    const player = fakePlayer();
    Flight.fly(player, eagle);
    advance(4);
    assert.equal(player.fades.length, 1, label + ': only the fade out by the move');
    advance(back - 4);
    assert.deepEqual(player.fades.at(-1), [back, [0, 0, 0, 255, 25]], label + ': fade back');
    assert.equal(player.blocked, true, label);
    advance(release - back - 1);
    assert.deepEqual(player.closes, [], label + ': not let go yet');
    advance(1);
    assert.deepEqual(player.closes, [release], label + ': overlay closed');
    assert.equal(player.blocked, false, label + ': let go');
    tasks = [];
  }
});

test('the quest must be complete, and a rope carried', () => {
  const player = fakePlayer();
  questDone = false;
  Flight.fly(player, npc(1488, 2023, 4961, 3));
  assert.equal(player.boxes.length, 1, 'the transcript\'s message box');
  assert.equal(Common.message('questIncomplete'), "You must have completed the <col=000080>Eagles' Peak</col> quest before you can try to lasso a giant eagle.");
  questDone = true;
  const noRope = fakePlayer(2022, 4960, 3, { rope: false });
  Flight.fly(noRope, npc(1488, 2023, 4961, 3));
  assert.equal(noRope.messages.at(-1), "You'd need a rope to hang onto the bird.");
  // The rope is asked for before the quest.
  questDone = false;
  Flight.fly(noRope, npc(1488, 2023, 4961, 3));
  assert.deepEqual([noRope.messages.length, noRope.boxes.length], [2, 0]);
  questDone = true;
  assert.equal(tasks.length, 0);

  const used = { player: fakePlayer(), itemId: 954, target: npc(1489, 2026, 4963, 3), handled: false };
  used.slot = 0;
  used.item = used.player.getInventory().getItems()[0];
  Flight.ropeOnEagle(used);
  advance(8);
  assert.deepEqual(at(used.player), [2728, 10204, 0]);
  assert.equal(used.handled, true, 'a rope used on the eagle works too');
  const elsewhere = { player: fakePlayer(), itemId: 954, target: npc(1, 0, 0), handled: false };
  Flight.ropeOnEagle(elsewhere);
  assert.equal(elsewhere.handled, false);
});

test('each eyrie\'s cave: in from outside, out to outside, a tick after reaching it with its line and no fade', () => {
  const { locs } = Common.ids;
  const spam = core.ChatType.SPAM;
  // The capture's tiles: t3184 and t3198 (Uzer), t2983 (Feldip out), t2890 and t2866 (Rellekka).
  for (const [enter, exit, inside, outside] of [
    [locs.uzerEnter, locs.uzerExit, [3420, 9562, 0], [3405, 3159, 0]],
    [locs.feldipEnter, locs.feldipExit, [2525, 9324, 0], [2514, 2927, 0]],
    [locs.rellekkaEnter, locs.rellekkaExit, [2707, 10205, 0], [2744, 3830, 1]],
  ]) {
    const player = fakePlayer();
    const start = at(player);
    assert.equal(Eyries.enterCave({ player, objectId: enter }), true);
    assert.deepEqual(at(player), start, 'not yet');
    assert.deepEqual(player.spam, []);
    advance(1);
    assert.deepEqual(at(player), inside);
    assert.deepEqual(player.spam, [[spam, 'You enter the cave.']], 'with the move');
    advance(2);
    assert.equal(Eyries.exitCave({ player, objectId: exit }), true);
    advance(1);
    assert.deepEqual(at(player), outside);
    assert.deepEqual(player.spam.at(-1), [spam, 'You exit the cave.']);
    assert.equal(player.overlays, 0, 'no fade');
  }
  assert.equal(Eyries.enterCave({ player: fakePlayer(), objectId: 1 }), false, 'other caves are not these');
});

test("an eyrie's big opening is the eagles' way: the player's line, and they stay (t2855, t2934, t2977)", () => {
  const { locs } = Common.ids;
  for (const drop of [locs.uzerDrop, locs.feldipDrop, locs.rellekkaDrop]) {
    const player = fakePlayer(2709, 10210, 0);
    assert.equal(Eyries.exitCave({ player, objectId: drop }), true);
    advance(3);
    assert.deepEqual(at(player), [2709, 10210, 0]);
    assert.equal(player.boxes.length, 1);
    const [line] = player.boxes[0].getDialogues().values();
    assert.equal(line.constructor.name, 'PlayerDialogue');
    assert.equal(line.getText(), "That way just leads to a big drop, straight down the cliff. I think it's more suited to eagles.");
    assert.equal(line.expression, 576, 'chatcon2, as chat_right played it');
  }
});

test('the Feldip vine: a cane guides it, it grows in game ticks, and climbs only once tall', () => {
  const player = fakePlayer(2513, 2926, 0);
  const vine = Common.ids.locs.vine;
  assert.equal(Eyries.climbVine({ player, objectId: vine }), true);
  assert.equal(player.messages.at(-1), "The vine isn't strong enough to climb yet.");
  player.items.set(Common.ids.objs.gardenCane, 1);
  const use = { player, objectId: vine, itemId: Common.ids.objs.gardenCane, handled: false };
  Eyries.guideVine(use);
  assert.equal(use.handled, true);
  assert.equal(player.items.get(Common.ids.objs.gardenCane), 0, 'stuck in the ground');
  assert.equal(player.varbits[3109], 1);
  Eyries.guideVine({ player, objectId: vine, itemId: Common.ids.objs.teasingStick, handled: false });
  assert.equal(player.messages.at(-1), Common.message('vineAlready'));
  cycle += Common.data.vine.growingTicks;
  Eyries.tendVine({ player });
  assert.equal(player.varbits[3109], 2, 'growing');
  // Banked as it goes: a save mid-session (a restart, with no logout) keeps nearly all of it.
  cycle += 60;
  Eyries.tendVine({ player });
  assert.ok(player.attributes[Eyries.VINE_ATTRIBUTE].grown >= Common.data.vine.growingTicks + 50);
  // Half the time online, then a logout: the growth so far is kept, and counts on after login.
  cycle += 1000;
  Eyries.vineLogout({ player });
  cycle += 100000;
  Eyries.vineLogin({ player });
  assert.equal(Eyries.vineStage(player), 2, 'it does not grow while logged out');
  cycle += Common.data.vine.tallTicks;
  Eyries.tendVine({ player });
  assert.equal(player.varbits[3109], 3);
  assert.equal(player.messages.at(-1), 'Those vines should be worth checking on now.');
  const said = player.messages.length;
  Eyries.tendVine({ player });
  assert.equal(player.messages.length, said, 'said once');
  Eyries.climbVine({ player, objectId: vine });
  flush();
  assert.deepEqual(at(player), [2525, 9324, 0], 'up into the jungle eyrie');
});

test('the Uzer boulder blocks its tiles (NPCs block nothing here), so a push is the way past', () => {
  Eyries.clipBoulder();
  assert.deepEqual(clipped.map(([x, y]) => [x, y]), Common.data.boulder.tiles);
  assert.ok(clipped.every(([, , z, flag]) => z === 0 && flag === core.RegionManager.BLOCKED_TILE));
});

function boulderNpc() {
  const npc = { id: 1496, tile: loc(3419, 9564), steps: [], getId: () => 1496, getLocation: () => npc.tile };
  npc.teleportInView = (to) => { npc.tile = to; npc.steps.push([to.getX(), to.getY()]); };
  npc.moveTo = (to) => { npc.tile = to; };
  return npc;
}

test('the Uzer boulder: pushed from the cave side as live plays it (t3186-3193)', () => {
  const npc = boulderNpc();
  const weak = fakePlayer(3420, 9563, 0, { strength: 44 });
  Eyries.pushBoulder({ player: weak, npc });
  assert.equal(weak.messages.at(-1), Common.message('boulderWeak'));
  advance(8);
  assert.deepEqual(at(weak), [3420, 9563, 0]);
  assert.deepEqual(npc.steps, []);

  const player = fakePlayer(3420, 9563, 0, { strength: 45 });
  online = [player];
  assert.equal(Eyries.pushBoulder({ player, npc }), true);
  // The click's tick: on the landing tile, the slide drawn from where they stood, and the push 20 cycles in.
  assert.deepEqual(at(player), [3420, 9568, 0]);
  const slide = player.forced;
  assert.deepEqual([slide.getStart().getX(), slide.getStart().getY()], [3420, 9563]);
  assert.deepEqual([slide.getEnd().getX(), slide.getEnd().getY()], [0, 5]);
  assert.deepEqual([slide.getSpeed(), slide.getReverseSpeed(), slide.getDirection()], [25, 185, 0], 'cycles 25-185, facing north');
  assert.deepEqual([player.anims.at(-1), player.animDelays.at(-1)], [5311, 20]);
  assert.equal(player.blocked, true);
  assert.equal(player.messages.length, 0, 'no line');
  assert.equal(player.varbits[3088], undefined);
  // Its tiles move out of the passage with it.
  assert.deepEqual(unclipped.map(([x, y]) => [x, y]), Common.data.boulder.tiles);
  assert.deepEqual(clipped.map(([x, y]) => [x, y]), Common.data.boulder.tiles.map(([x, y]) => [x, y + 5]));
  // A tile north a tick from the next tick.
  advance(5);
  assert.deepEqual(npc.steps, [[3419, 9565], [3419, 9566], [3419, 9567], [3419, 9568], [3419, 9569]]);
  assert.equal(player.varbits[3088], undefined);
  advance(1);
  assert.equal(player.varbits[3088], 1, 'set as the push ends');
  assert.equal(player.attributes[Eyries.DESERT_ATTRIBUTE], true);
  assert.equal(player.forced, null);
  assert.equal(player.blocked, false);
  assert.equal(player.anims.at(-1), -1, 'the push stops');
  // Pushed already: it doesn't move again.
  const other = fakePlayer(3420, 9563, 0);
  Eyries.pushBoulder({ player: other, npc });
  assert.equal(other.messages.at(-1), Common.message('boulderWrongSide'));
  assert.equal(npc.steps.length, 5);
});

test('the Uzer boulder from the eagles\' side: the line, and nothing moves (t2939-2942)', () => {
  const npc = boulderNpc();
  const player = fakePlayer(3420, 9567, 0);
  assert.equal(Eyries.pushBoulder({ player, npc }), true);
  assert.equal(player.messages.at(-1), 'Pushing the boulder from this side will just make it harder to get out.');
  advance(8);
  assert.deepEqual(at(player), [3420, 9567, 0]);
  assert.deepEqual([npc.steps, clipped, player.varbits[3088], player.forced], [[], [], undefined, null]);
  assert.equal(Eyries.pushBoulder({ player, npc: { getId: () => 1 } }), false);
});

test('the pushed boulder goes back across the passage once nobody is left in the eyrie', () => {
  const npc = boulderNpc();
  const player = fakePlayer(3420, 9563, 0);
  online = [player];
  Eyries.pushBoulder({ player, npc });
  advance(30);
  assert.equal(Eyries.boulder.pushed, true, 'still pushed while they are inside');
  player.moveTo(loc(3405, 3159));
  clipped = [];
  unclipped = [];
  advance(Common.data.boulder.resetCheckTicks);
  assert.equal(Eyries.boulder.pushed, false);
  assert.deepEqual([npc.tile.getX(), npc.tile.getY()], [3419, 9564]);
  assert.deepEqual(clipped.map(([x, y]) => [x, y]), Common.data.boulder.tiles, 'its tiles block the passage again');
  assert.equal(unclipped.length, 4);
  // A logout mid-push lets go of them and sends no varbit, but they are saved as past the boulder: once it has gone
  // back, their relog on the eagles' side finds it pushed again rather than shutting them in.
  const quitter = fakePlayer(3420, 9563, 0);
  const second = boulderNpc();
  Eyries.resetBoulder();
  Eyries.pushBoulder({ player: quitter, npc: second });
  assert.equal(quitter.blocked, true);
  assert.equal(quitter.attributes[Eyries.DESERT_ATTRIBUTE], true, 'saved with the move');
  Common.cancelTravel({ player: quitter });
  assert.equal(quitter.blocked, false);
  online = [];
  advance(Common.data.boulder.endTicks + Common.data.boulder.resetCheckTicks + 1);
  assert.equal(quitter.varbits[3088], undefined);
  assert.equal(quitter.forced, null);
  assert.equal(Eyries.boulder.pushed, false, 'gone back');
  Eyries.boulderLogin({ player: quitter });
  assert.equal(Eyries.boulder.pushed, true);
});

test('logging in past the boulder after a push finds it out of the way again, not shut in (relog)', () => {
  const npc = boulderNpc();
  const player = fakePlayer(3420, 9563, 0);
  online = [player];
  Eyries.pushBoulder({ player, npc });
  advance(6);
  // Logged out on the eagles' side; the eyrie empties and the boulder goes back.
  online = [];
  advance(Common.data.boulder.resetCheckTicks + 1);
  assert.equal(Eyries.boulder.pushed, false);
  online = [player];
  clipped = [];
  Eyries.boulderLogin({ player });
  assert.equal(Eyries.boulder.pushed, true);
  assert.deepEqual([npc.tile.getX(), npc.tile.getY()], [3419, 9569]);
  assert.deepEqual(clipped.map(([x, y]) => [x, y]), Common.data.boulder.tiles.map(([x, y]) => [x, y + 5]));
  // One who only walked through someone else's push, with no attribute of their own, is not shut in either.
  Eyries.resetBoulder();
  const walker = fakePlayer(3420, 9567, 0);
  assert.equal(walker.attributes[Eyries.DESERT_ATTRIBUTE], undefined);
  Eyries.boulderLogin({ player: walker });
  assert.equal(Eyries.boulder.pushed, true, 'pushed again for whoever is north of it');
  Eyries.pushBoulder({ player: walker, npc });
  assert.equal(walker.messages.at(-1), Common.message('boulderWrongSide'));
  // On the cave side, or outside the eyrie, it stays where it is.
  Eyries.resetBoulder();
  Eyries.boulderLogin({ player: Object.assign(fakePlayer(3420, 9562, 0), { attributes: { [Eyries.DESERT_ATTRIBUTE]: true } }) });
  Eyries.boulderLogin({ player: Object.assign(fakePlayer(3405, 3159, 0), { attributes: { [Eyries.DESERT_ATTRIBUTE]: true } }) });
  assert.equal(Eyries.boulder.pushed, false);
});

test("Eagles' Peak's saved stage is eaglepeak_quest itself, 40 once complete: the value the far eagles show at", () => {
  const state = require('../plugins/quests/eaglespeak/State.EaglesPeak')({ core, persistAttribute() {} });
  assert.equal(state.VARBIT.QUEST, 2780);
  assert.equal(state.STAGE.COMPLETE, 40);
  const source = require('node:fs').readFileSync(path.join(__dirname, '..', 'plugins', 'quests', 'quests', 'EaglesPeak.Quest.js'), 'utf8');
  assert.match(source, /varbitId: state\.VARBIT\.QUEST/);
  assert.match(source, /completionValue: state\.STAGE\.COMPLETE/);
  assert.doesNotMatch(source, /varbitValue/, 'the saved stage is sent as it is');
});

test('a closed connection cannot arrive while real combat keeps the player registered', () => {
  const channel = new HeadlessBinaryChannel();
  const connection = new ClientConnection(channel);
  const player = new Player(new PlayerSession(channel));
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.setUsername('eagle-close');
  player.setRegistered(true);
  player.moveTo(loc(2022, 4960, 3));
  connection.player = player;
  player.getCombat().setUnderAttack(new Player(null));
  Common.travel(player, Common.data.eyries.jungle.arrive, Common.data.flight.moveTicks);
  try {
    channel.close();
    assert.equal(core.World.isPlayerSessionConnected(player), false);
    assert.ok(core.World.getRemovePlayerQueue().includes(player), 'the actual close callback queues removal');
    assert.equal(player.readyToLeaveWorld(), false, 'combat delays the disconnect hooks');
    assert.equal(player.isRegistered(), true);
    flush();
    assert.deepEqual(at(player), [2022, 4960, 3]);
    assert.equal(Boolean(player.__eagleTravelling), false);
  } finally {
    const queue = core.World.getRemovePlayerQueue();
    const index = queue.indexOf(player);
    if (index >= 0) queue.splice(index, 1);
  }
});


test('eagle arrival preserves the shared event and credits Desert only after arriving there', (t) => {
  const events = [];
  t.mock.method(Common.api, 'emitCustomEvent', (name, payload) => events.push({ name, payload }));
  for (const [eagle, to, desert] of [
    [npc(1487, 2019, 4957, 3), Common.data.eyries.desert.arrive, true],
    [npc(1488, 2023, 4961, 3), Common.data.eyries.jungle.arrive, false],
  ]) {
    events.length = 0;
    const player = fakePlayer();
    Flight.fly(player, eagle);
    assert.deepEqual(events, [], 'starting a flight awards nothing');
    advance(8);
    assert.deepEqual(events.map((event) => event.name), desert ? ['eagle-transport:arrived', 'diary:task'] : ['eagle-transport:arrived']);
    assert.equal(events[0].payload.player, player);
    assert.deepEqual(events[0].payload.to, to);
    if (desert) assert.equal(events[1].payload.task, 'travel-to-the-desert-via-eagle');
  }
});

const eagle = npc(1487, 2019, 4957, 3);
const atmosphere = (161 << 16) | 1;

function rider(t) {
  const channel = new HeadlessBinaryChannel();
  const client = new ClientConnection(channel);
  const player = new Player(new PlayerSession(channel));
  client.player = player;
  player.setUsername("eagle-test");
  player.setRegistered(true);
  player.moveTo(loc(2022, 4960, 3));
  player.getInventory().setItem(0, new core.Item(954, 1));
  const sender = player.getPacketSender();
  t.after(() => {
    Common.cancelTravel({ player });
    player.getDialogueManager().reset();
    player.setRegistered(false);
    client.player = null;
    channel.close();
    advance(10);
    assert.equal(tasks.length, 0);
  });
  return { player, sender, client, movement: player.getMovementQueue() };
}

test('item use rejects a stale slot even with another rope in the pack', (t) => {
  const { player } = rider(t);
  const item = player.getInventory().getItems()[0];
  for (const [slot, clicked] of [[1, item], [0, new core.Item(954, 1)], [0, null], ['0', item]]) {
    Flight.ropeOnEagle({ player, item: clicked, itemId: 954, slot, target: eagle });
    assert.ok(!player.__eagleTravelling);
  }
  Flight.ropeOnEagle({ player, item, itemId: 954, slot: 0, target: eagle });
  advance(8);
  assert.deepEqual(at(player), Common.data.eyries.desert.arrive);
  assert.equal(player.getInventory().getItems()[0], item);
});

test('a swapped or depleted rope and lost completion abort before diary credit', (t) => {
  const { player, sender, movement } = rider(t);
  const inventory = player.getInventory();
  const said = t.mock.method(player, 'sendMessage', () => {});
  t.mock.method(Common.api, 'emitCustomEvent', () => assert.fail('no arrival'));
  for (const interrupt of [
    () => inventory.setItem(0, new core.Item(954, 1)),
    () => inventory.getItems()[0].setAmount(0),
    () => { questDone = false; },
  ]) {
    inventory.setItem(0, new core.Item(954, 1));
    Flight.fly(player, eagle);
    advance(3);
    assert.equal(sender.getSubInterfaceAt(atmosphere)?.groupId, 174);
    interrupt();
    advance(5);
    assert.deepEqual(at(player), [2022, 4960, 3]);
    assert.ok(!movement.isMovementBlocked());
    assert.equal(sender.getVarbit(12393), 0);
    assert.ok(!sender.getSubInterfaceAt(atmosphere));
    assert.equal(said.mock.callCount(), questDone ? 1 : 0, 'a lost rope is told once');
    if (questDone) assert.equal(said.mock.calls[0].arguments[0], Common.message('ropeLost'));
    said.mock.resetCalls();
  }
});

test('Play cannot erase a move, transient force or leaving interruption', (t) => {
  for (const interrupt of [
    ({ player }) => player.moveTo(player.getLocation().clone()),
    ({ player }) => {
      player.setForceMovement(new core.ForceMovement(player.getLocation(), loc(1, 0), 1, 10, 0, -1));
      player.setForceMovement(null);
    },
    ({ player }) => {
      const replacement = new PlayerSession(player.getSession().getChannel());
      t.mock.method(player, 'getSession', () => replacement);
    },
    ({ player }) => t.mock.method(player, 'isLeavingWorld', () => true),
    ({ player }) => player.moveTo(loc(3200, 3200)),
  ]) {
    const f = rider(t);
    Flight.fly(f.player, eagle);
    advance(3);
    assert.ok(f.sender.getSubInterfaceAt(atmosphere));
    interrupt(f);
    const here = at(f.player);
    f.sender.forgetClosedSubInterfaces();
    f.player.getDialogueManager().refreshCurrent();
    PluginManager.emitCustomEvent('gameframe:ready', { player: f.player });
    advance(8);
    assert.deepEqual(at(f.player), here);
    assert.ok(!f.movement.isMovementBlocked());
    assert.ok(!f.sender.getSubInterfaceAt(atmosphere));
  }
});

test('replacement fades survive lift and release on both sides of landing', (t) => {
  for (const tick of [0, 3, 4, 5]) {
    const { player, sender } = rider(t);
    Flight.fly(player, eagle);
    advance(tick);
    const replacement = sender.mountSubInterface(atmosphere, 174, 1);
    advance(8);
    assert.equal(sender.getSubInterfaceAt(atmosphere), replacement);
    assert.deepEqual(at(player), Common.data.eyries.desert.arrive);
  }
});

test('a newer hold, busy write, animation and modal belong to their writer', (t) => {
  const { player, sender, movement } = rider(t);
  Flight.fly(player, eagle);
  advance(3);
  movement.setBlockMovement(true);
  sender.sendVarbit(12393, 1);
  const animation = new core.Animation(5311);
  player.performAnimation(animation, true);
  sender.sendInterface(12);
  advance(8);
  assert.equal(player.getInterfaceId(), 12);
  assert.ok(movement.isMovementBlocked());
  assert.equal(sender.getVarbit(12393), 1);
  assert.ok(player.isLastAppliedAnimation(animation));
  assert.deepEqual(at(player), Common.data.eyries.desert.arrive);
});

test('stopping the flight task immediately retires its fade and hold', (t) => {
  const { player, sender, movement } = rider(t);
  Flight.fly(player, eagle);
  advance(3);
  tasks[0].stop();
  assert.ok(!player.__eagleTravelling);
  assert.ok(!movement.isMovementBlocked());
  assert.ok(!sender.getSubInterfaceAt(atmosphere));
  advance(8);
  assert.deepEqual(at(player), [2022, 4960, 3]);
});

function refusedRider(t) {
  const riderState = rider(t);
  const { player, sender } = riderState;
  const chat = () => sender.getSubInterfaceAt((162 << 16) | 568);
  questDone = false;
  Flight.fly(player, eagle);
  assert.equal(chat()?.groupId, 229);
  function play() {
    const before = chat();
    sender.forgetClosedSubInterfaces();
    player.getDialogueManager().refreshCurrent();
    PluginManager.emitCustomEvent('gameframe:ready', { player });
    assert.notEqual(chat(), before);
    assert.equal(chat()?.groupId, 229);
  }
  return { ...riderState, chat, play };
}

function refusalClick(childId = 4, slot = -1) {
  return { type: 'widget_action', groupId: 229, childId, widgetId: (229 << 16) | childId, buttonNum: 1, slot };
}

for (const packet of [
  { type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 },
  refusalClick(),
  { type: 'widget_action', groupId: 229, childId: 4, buttonNum: 1, slot: -1 },
]) {
  const label = packet.type + (packet.widgetId == null ? ' without widgetId' : '');
  for (const redraw of [false, true]) {
    test(label + ' leaves a newer bank usable' + (redraw ? ' after Play' : ''), async (t) => {
      const { player, client, play } = refusedRider(t);
      if (redraw) play();
      await client.dispatch([packet]);
      const bank = player.getBank(0);
      bank.open();
      assert.equal(player.getInterfaceId(), 12);
      advance(1);
      client.processTurnPackets();
      assert.equal(player.getInterfaceId(), 12);
      bank.constructor.deposit(player, 954, 0, 1, false);
      assert.equal(bank.getAmount(954), 1);
    });
  }

  test(label + ' leaves an input prompt intact', async (t) => {
    const { player, sender, client, chat } = refusedRider(t);
    await client.dispatch([packet]);
    const action = { execute() {} };
    player.setEnteredAmountAction(action);
    sender.sendEnterAmountPrompt('Amount');
    client.processTurnPackets();
    assert.equal(player.getEnteredAmountAction(), action);
    assert.ok(!chat());
  });

  test(label + ' continues an unobstructed refusal', async (t) => {
    const { client, chat } = refusedRider(t);
    await client.dispatch([packet]);
    client.processTurnPackets();
    assert.ok(!chat());
  });
}

for (const [group, line] of [
  [217, () => new core.PlayerDialogue(0, 'Other')],
  [231, () => new core.NpcDialogue(0, 1488, 'Other')],
  [193, () => new core.ItemStatementDialogue(0, 954, 'Other')],
]) {
  for (const reverse of [true, false]) {
    for (const redraw of [false, true]) {
      const groupId = reverse ? group : 229;
      const packed = reverse ? 229 : group;
      test('declared ' + groupId + ' packed ' + packed + ' preserves ' + group + (redraw ? ' after Play' : ''), async (t) => {
        const { player, sender, client, chat, play } = refusedRider(t);
        if (redraw) play();
        // The connection captures null when the declared replacement group isn't mounted yet.
        if (reverse) assert.ok(!sender.getOpenSubInterfaces().some(m => m.groupId === groupId));
        await client.dispatch([{ ...refusalClick(), groupId, widgetId: (packed << 16) | 4 }]);
        player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(line()));
        const other = chat();
        assert.equal(other?.groupId, group);
        if (redraw) advance(1);
        client.processTurnPackets();
        assert.equal(chat(), other);
      });
    }
  }
}

for (const [child, slot] of [[3, -1], [99, -1], [4, 0], [4, 7], [4, null]]) {
  test('refusal component ' + child + ' slot ' + slot, async (t) => {
    const { client, chat } = refusedRider(t);
    const box = chat();
    await client.dispatch([refusalClick(child, slot)]);
    client.processTurnPackets();
    if (slot === null) assert.ok(!chat());
    else assert.equal(chat(), box);
  });
}

test('a Continue after Play closes the refusal and not the window beside it', async (t) => {
  const { client, sender, player, chat, play } = refusedRider(t);
  sender.sendInterface(12);
  play();
  await client.dispatch([refusalClick()]);
  client.processTurnPackets();
  assert.equal(player.getInterfaceId(), 12);
  assert.ok(!chat());
});

test('music and inventory tabs leave the refusal alone', async (t) => {
  const { client, chat } = refusedRider(t);
  const box = chat();
  for (const [groupId, childId] of [[239, 15], [161, 62]]) {
    await client.dispatch([{ ...refusalClick(childId, 0), groupId, widgetId: (groupId << 16) | childId }]);
    client.processTurnPackets();
    assert.equal(chat(), box);
  }
});


for (const type of ['dialogue_continue', 'widget_action']) {
  test(type + ' cannot continue a replacement after the quest refusal redraw', async (t) => {
    const { player, sender, client } = rider(t);
    questDone = false;
    const widgetId = (229 << 16) | 4;
    const packet = { type, widgetId, groupId: 229, childId: 4, childIndex: -1, buttonNum: 1, slot: -1 };
    const chat = () => sender.getSubInterfaceAt((162 << 16) | 568);
    Flight.fly(player, eagle);
    const first = chat();
    assert.equal(first?.groupId, 229);
    await client.dispatch([packet]);
    sender.forgetClosedSubInterfaces();
    player.getDialogueManager().refreshCurrent();
    PluginManager.emitCustomEvent('gameframe:ready', { player });
    const redrawn = chat();
    assert.notEqual(redrawn, first);
    client.processTurnPackets();
    assert.equal(chat(), redrawn);
    await client.dispatch([packet]);
    Common.box(player, 'Another message');
    const other = chat();
    client.processTurnPackets();
    assert.equal(chat(), other);
    for (const groupId of [219, 239, 161]) {
      const event = { player, packet: { ...packet, groupId, widgetId: groupId << 16 }, clickedMount: first };
      PluginManager.emitCustomEvent('player:input', event);
      assert.ok(!event.handled);
    }
    if (type === 'widget_action') {
      for (const bad of [{ childId: 5 }, { widgetId: 217 << 16 }]) {
        const event = { player, packet: { ...packet, ...bad }, clickedMount: redrawn };
        PluginManager.emitCustomEvent('player:input', event);
        assert.ok(event.handled);
      }
    }
    await client.dispatch([{ type: 'dialogue_continue', widgetId, childIndex: -1 }]);
    client.processTurnPackets();
    assert.notEqual(chat(), other);
  });
}

for (const cancelled of [true, false]) {
  test((cancelled ? 'cancelled' : 'completed') + ' shutdown saves both sides of the flight move' + (cancelled ? ', and the flights go on' : ''), async (t) => {
    const { World } = require('../dist/game/World');
    const { Accounts } = require('../dist/game/entity/impl/player/Accounts');
    const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
    const { PlayerPunishment } = require('../dist/util/PlayerPunishment');
    const { GameConstants } = require('../dist/game/GameConstants');
    const first = rider(t), second = rider(t);
    const snapshot = f => PlayerSave.fromPlayer(f.player).getPosition();
    Flight.fly(first.player, eagle);
    advance(1);
    Flight.fly(second.player, eagle);
    advance(3);
    const tiles = [first, second].map(snapshot);
    assert.ok(tiles[0].equals(Common.toLocation(Common.data.eyries.desert.arrive)));
    assert.ok(tiles[1].equals(loc(2022, 4960, 3)));
    assert.ok(first.player.__eagleTravelling && second.player.__eagleTravelling);
    let saved, persisted = false;
    t.mock.method(World, 'savePlayers', () => {
      saved = [first, second].map(snapshot);
      return { failed: 0 };
    });
    t.mock.method(Accounts, 'flush', () => {});
    t.mock.method(PlayerPunishment, 'flush', async () => {});
    t.mock.method(console, 'error', () => {});
    const exit = t.mock.method(process, 'exit', () => {});
    const previous = GameConstants.PLAYER_PERSISTENCE;
    GameConstants.PLAYER_PERSISTENCE = { holdSaves() {}, resumeSaves() {}, flush: async () => {} };
    try {
      await Server.gracefulShutdown('flight', 'exit', { afterPersist() {
        persisted = true;
        if (cancelled) throw new Error('cancel after saving');
      } });
      assert.ok(persisted);
      assert.equal(exit.mock.callCount(), cancelled ? 0 : 1);
      assert.deepEqual(saved, tiles);
      if (!cancelled) return;
      advance(8);
      for (const f of [first, second]) {
        assert.ok(!f.player.__eagleTravelling);
        assert.ok(!f.movement.isMovementBlocked());
        assert.ok(!f.sender.getSubInterfaceAt(atmosphere));
        assert.equal(f.sender.getVarbit(12393), 0);
        assert.deepEqual(at(f.player), Common.data.eyries.desert.arrive);
      }
    } finally {
      Server.shuttingDown = false;
      GameConstants.PLAYER_PERSISTENCE = previous;
    }
  });
}

test('death, logout and disconnect retire the flight before any stale landing', (t) => {
  for (const event of ['emitPlayerBeforeDeath', 'emitPlayerLogout', 'emitPlayerDisconnect']) {
    const { player, movement, sender } = rider(t);
    Flight.fly(player, eagle);
    advance(3);
    const death = event === 'emitPlayerBeforeDeath';
    if (death) player.isDying = true;
    PluginManager[event]({ player, username: player.getUsername(), preventDeath: false });
    assert.ok(!player.__eagleTravelling, event);
    assert.equal(movement.isMovementBlocked(), death);
    assert.ok(!sender.getSubInterfaceAt(atmosphere));
    advance(8);
    assert.deepEqual(at(player), [2022, 4960, 3]);
  }
});

test('Play redraws only the current flight fade without restarting the trip', (t) => {
  const { player, sender, movement } = rider(t);
  Flight.fly(player, eagle);
  advance(3);
  const first = sender.getSubInterfaceAt(atmosphere);
  sender.forgetClosedSubInterfaces();
  player.getDialogueManager().refreshCurrent();
  PluginManager.emitCustomEvent('gameframe:ready', { player });
  const next = sender.getSubInterfaceAt(atmosphere);
  assert.equal(next?.groupId, 174);
  assert.notEqual(next, first);
  advance(1);
  assert.deepEqual(at(player), Common.data.eyries.desert.arrive);
  const other = sender.mountSubInterface(atmosphere, 174, 1);
  PluginManager.emitCustomEvent('gameframe:ready', { player });
  advance(2);
  assert.equal(sender.getSubInterfaceAt(atmosphere), other);
  assert.ok(!movement.isMovementBlocked());
});

test('rope flights match the jungle and polar busy edges, walkable landings and final fades', (t) => {
  // Normal worlds 344 t841-859 and 471 t1287-1305. The intermediate flyover is still skipped.
  for (const [target, tile] of [
    [npc(1488, 2023, 4960, 3), [2521, 9321, 0]],
    [npc(1489, 2026, 4962, 3), [2728, 10204, 0]],
  ]) {
    const { player, sender, movement } = rider(t);
    core.RegionManager.loadMapFiles(tile[0], tile[1]);
    assert.equal(core.RegionManager.blocked(loc(...tile), null), false);
    const item = player.getInventory().getItems()[0];
    const mounts = t.mock.method(sender, 'mountSubInterface');
    Flight.ropeOnEagle({ player, target, item, itemId: 954, slot: 0 });
    assert.equal(sender.getVarbit(12393), 0);
    advance(1);
    assert.equal(sender.getVarbit(12393), 1);
    advance(2);
    assert.deepEqual(mounts.mock.calls.at(-1).arguments[3].postScripts[0].args, [0, 255, 0, 0, 15]);
    advance(1);
    assert.deepEqual(at(player), tile);
    advance(1);
    assert.deepEqual(mounts.mock.calls.at(-1).arguments[3].postScripts[0].args, [0, 0, 0, 255, 25]);
    assert.equal(sender.getVarbit(12393), 1);
    advance(1);
    assert.equal(sender.getVarbit(12393), 0);
    assert.ok(!sender.getSubInterfaceAt(atmosphere));
    assert.ok(!movement.isMovementBlocked());
    assert.equal(player.getInventory().getItems()[0], item);
  }
});

test('busy acquired after boarding stays with its writer, including a repeated write of one', (t) => {
  for (const tick of [0, 1, 3, 4]) {
    const { player, sender, movement } = rider(t);
    Flight.fly(player, eagle);
    advance(tick);
    sender.sendVarbit(12393, 1);
    const writes = sender.getBusyWrites();
    advance(8);
    assert.equal(sender.getBusyWrites(), writes);
    assert.equal(sender.getVarbit(12393), 1);
    assert.ok(!movement.isMovementBlocked());
    assert.ok(!player.__eagleTravelling);
    assert.deepEqual(at(player), Common.data.eyries.desert.arrive);
  }
});

test('an interrupted flight clears its own busy flag before a new departure', (t) => {
  const { player, sender } = rider(t);
  Flight.fly(player, eagle);
  advance(1);
  assert.equal(sender.getVarbit(12393), 1);
  player.moveTo(player.getLocation().clone());
  advance(1);
  assert.equal(sender.getVarbit(12393), 0);
  Flight.fly(player, eagle);
  advance(6);
  assert.deepEqual(at(player), Common.data.eyries.desert.arrive);
  assert.equal(sender.getVarbit(12393), 0);
});
