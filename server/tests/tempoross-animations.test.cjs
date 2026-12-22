// Run directly: node --test tests/tempoross-animations.test.cjs
const assert = require("node:assert/strict");
const { test, after } = require("node:test");

const Shared = require("../plugins/minigames/tempoross/Shared.Tempoross");
const { Fight } = require("../plugins/minigames/tempoross/Fight.Tempoross");

const realAnimate = Shared.animate;
const realLater = Shared.later;
let animations = [];
let scheduled = [];

after(() => {
  Shared.animate = realAnimate;
  Shared.later = realLater;
});

function fakeFight({ first = false, submerges = 1, enraged = false } = {}) {
  const fight = Object.create(Fight.prototype);
  fight.boss = {
    setNpcTransformationId(id) {
      fight.bossId = id;
    },
  };
  fight.bossId = null;
  fight.cove = { message() {}, forEachPlayer() {}, players: new Set() };
  fight.spots = { onSurface() {} };
  fight.attacks = { onSurface() {} };
  fight.hosts = [];
  fight.phase = "submerged";
  fight.ticks = 10;
  fight.submerges = submerges;
  fight.enraged = enraged;
  fight.stopped = false;
  fight.maxEnergy = 2683;
  fight.storm = 50;
  fight.firstSurfaceTick = -1;
  animations = [];
  scheduled = [];
  Shared.animate = (_entity, id) => animations.push(id);
  Shared.later = (_key, _ticks, action) => {
    scheduled.push(action);
    return { stop() {} };
  };
  return fight;
}

test("the first rise plays fsb_spawn (8897)", () => {
  const fight = fakeFight();
  fight.surface(true);
  assert.equal(fight.bossId, 10572);
  assert.deepEqual(animations, [Shared.ANIM.BOSS_SPAWN]);
});

test("rising after a submerge plays fsb_whirl_to_ready (8901)", () => {
  const fight = fakeFight({ submerges: 1 });
  fight.surface(false);
  assert.equal(fight.bossId, 10572);
  assert.deepEqual(animations, [8901]);
});

test("the first enrage plays 8906, then 10575 with 8908 five ticks later", () => {
  const fight = fakeFight({ submerges: 3 });
  fight.surface(false);
  assert.equal(fight.bossId, 10572);
  assert.deepEqual(animations, [8906]);
  assert.equal(scheduled.length, 1);

  scheduled[0]();
  assert.equal(fight.bossId, 10575);
  assert.deepEqual(animations, [8906, 8908]);
});

test("later enraged surfacings are 10575 with 8908 directly", () => {
  const fight = fakeFight({ submerges: 4 });
  fight.surface(false);
  assert.equal(fight.bossId, 10575);
  assert.deepEqual(animations, [8908]);
  assert.equal(scheduled.length, 0);
});

const { scaled } = require("../plugins/minigames/tempoross/Fight.Tempoross");
const DATA = require("../plugins/minigames/data/tempoross.json");

// Issue #2455: the Wiki/Mod Squid approximation is a per-player contribution falling
// linearly from the solo value to the 40-player value; the total is that times the crew.
test("energy and essence scale per player from the solo capture to 40 players", () => {
  assert.equal(scaled(DATA.fight.energyPerPlayer, 1), 2683);
  assert.equal(scaled(DATA.fight.essencePerPlayer, 1), 2492);
  assert.equal(scaled(DATA.fight.energyPerPlayer, 40), 40 * 1800);
  assert.equal(scaled(DATA.fight.essencePerPlayer, 40), 40 * 1700);
});

test("the per-player contribution falls linearly between those ends", () => {
  const each = (spec, n) => spec.solo + ((spec.full - spec.solo) * (n - 1)) / (DATA.lobby.maxPlayers - 1);
  for (const n of [2, 10, 20, 39]) {
    assert.equal(scaled(DATA.fight.energyPerPlayer, n), Math.round(each(DATA.fight.energyPerPlayer, n) * n));
    assert.equal(scaled(DATA.fight.essencePerPlayer, n), Math.round(each(DATA.fight.essencePerPlayer, n) * n));
  }
});

const { Attacks } = require("../plugins/minigames/tempoross/Attacks.Tempoross");

function fireAttacksAt(tiles) {
  const players = tiles.map(([x, y]) => {
    const messages = [];
    return {
      messages,
      getLocation: () => ({ getX: () => x, getY: () => y }),
      sendMessage: (text) => messages.push(text),
      getInventory: () => ({
        contains: (id) => id === Shared.ITEM.RAW,
        getAmount: () => 3,
        delete() {},
        refreshItems() {},
      }),
    };
  });
  const fight = {
    ticks: 0,
    stopped: false,
    players: new Set(players),
    forEachPlayer(action) { players.forEach(action); },
  };
  const attacks = new Attacks(fight);
  attacks.cove = { templateTile: (location) => [location.getX(), location.getY(), 0] };
  attacks.fires.set("10,10", { npc: {}, loc: {}, x: 10, y: 10, spreadAt: 999 });
  return { attacks, players };
}

// Wiki (Fire (Tempoross Cove)): "Each fire can spread twice before stabilising". Issue #2730's bug
// was a child inheriting its parent's count; here each fire counts its own two.
test("each fire spreads twice on its timer, then stabilises; a new fire has its own two", () => {
  const fight = { ticks: 0, stopped: false, players: new Set(), forEachPlayer() {} };
  const attacks = new Attacks(fight);
  attacks.cove = { tile: () => ({}), projectile() {}, areaSound() {} };
  // The spread lands 2 ticks later through the fight's task queue; run it inline.
  attacks.at = (_ticks, action) => action();
  const lit = [];
  attacks.ignite = (tile) => lit.push(tile);
  attacks.burnable = () => true;
  attacks.fires.set("10,10", { npc: {}, loc: {}, x: 10, y: 10, spreads: 0, spreadAt: 0 });

  for (let tick = 0; tick <= DATA.fight.fireSpreadTicks * 5; tick++) {
    fight.ticks = tick;
    attacks.tickFires();
  }
  assert.equal(lit.length, 2, "two spreads, then it stabilises");

  // A fire lit by a spread starts its own count.
  attacks.fires.set("20,20", { npc: {}, loc: {}, x: 20, y: 20, spreads: 0, spreadAt: fight.ticks + 1 });
  for (let tick = fight.ticks + 1; tick <= DATA.fight.fireSpreadTicks * 10; tick++) {
    fight.ticks = tick;
    attacks.tickFires();
  }
  assert.equal(lit.length, 4, "the new fire spreads twice of its own");
});

// Issue #2455: damage was tied to the fight's tick parity, so a fire lit on an odd tick
// could wait 3 ticks for its first hit. Every player in the fire must take the pulse.
test("fire damage pulses every 2 ticks and hits everyone standing in it", () => {
  const { attacks, players } = fireAttacksAt([[10, 10], [11, 11]]);
  // A fire lit between the fight's even ticks: old code waited for tick 2 and hit once in
  // ticks 1-3; the fire-relative pulse hits on 1 and 3.
  for (let tick = 1; tick <= 3; tick++) {
    attacks.fight.ticks = tick;
    attacks.tickFires();
  }
  assert.equal(players[0].messages.length, 2, "ticks 1 and 3");
  assert.equal(players[1].messages.length, 2, "the second player in the same 2x2 fire");
  assert.match(players[0].messages[0], /You lose .* to the fire\./);
});

const { Cove } = require("../plugins/minigames/tempoross/Cove.Tempoross");
const { attachAttacks } = require("../plugins/minigames/tempoross/Attacks.Tempoross");
const { attachCannons } = require("../plugins/minigames/tempoross/Cannons.Tempoross");

function actionPlayer() {
  const tasks = [];
  Shared.bind({ core: {
    Animation: class {},
    ChatType: { SPAM: 105 },
    Task: class { stop() {} },
    TaskManager: { submit: (task) => tasks.push(task) },
  } });
  const cove = Object.create(Cove.prototype);
  cove.players = new Set();
  cove.crew = 0;
  cove.area = { enter() {} };
  cove.tile = (tile) => tile;
  const sender = { sendVarbit() {}, sendSound() { return sender; }, sendTypedMessage() { return sender; } };
  const location = { equals: () => true };
  let used = 0;
  let route = null;
  const inventory = {
    contains: () => true,
    getItems: () => [{ getId: () => Shared.ITEM.RAW }],
    delete() { used++; }, adds() {}, refreshItems() {},
  };
  const player = {
    moveTo() {}, setAttribute() {}, getPacketSender: () => sender,
    getLocation: () => location, isRegistered: () => true,
    performAnimation() {}, setPositionToFace() {}, sendMessage() {}, getInventory: () => inventory,
    getMovementQueue: () => ({ walkToEntity(npc, action, ...options) { route = { npc, action, options }; } }),
  };
  cove.arrive(player, 0);
  cove.fight = { tethers: { untether() {} } };
  return { player, cove, tasks, used: () => used, route: () => route };
}

test("Douse combat option waits for reaching the fire and rechecks it on arrival", () => {
  const fixture = actionPlayer();
  const { player, cove } = fixture;
  let fire = {};
  let points = 0;
  cove.fight.attacks = { fireOf: () => fire, extinguish() { fire = null; } };
  cove.fight.addPoints = () => points++;
  const npc = {
    __temporossCove: cove, getId: () => Shared.NPC.FIRE,
    getCurrentDefinition: () => ({ getActions: () => ["Douse"] }),
    getLocation: () => ({}),
  };
  let handler;
  attachAttacks({ onNpcInteraction() {}, onItemOnNpc() {}, onNpcAttackOption(hook) { handler = hook; } });
  const event = { player, npc, clickType: 1, handled: false };
  handler(event);
  assert.equal(event.handled, true);
  assert.equal(fixture.used(), 0, "distant click must not consume water");
  assert.equal(points, 0);
  assert.equal(fixture.route().npc, npc);
  assert.deepEqual(fixture.route().options, [1, false, true]);
  fixture.route().action();
  assert.equal(fixture.used(), 1);
  assert.equal(points, 1);
  fixture.route().action();
  assert.equal(fixture.used(), 1, "a fire removed while approaching cannot be doused again");
});

test("restarting Fill retains the new cannon marker for torrent targeting", () => {
  const { player, cove } = actionPlayer();
  const crate = {};
  cove.fight.cannons = { crateOf: () => crate, disabled: () => false };
  const npc = { __temporossCove: cove, getLocation: () => ({}) };
  let fill;
  attachCannons({ onNpcInteraction(_name, hooks) { fill = hooks.Fill; } });
  fill({ player, npc });
  assert.equal(player.__temporossLoading, crate);
  fill({ player, npc });
  assert.equal(Shared.actionOf(player), "load");
  assert.equal(player.__temporossLoading, crate);
  Shared.stopAction(player);
  assert.equal(player.__temporossLoading, null);
});

const { attachSupplies } = require("../plugins/minigames/tempoross/Supplies.Tempoross");
const { Cannons } = require("../plugins/minigames/tempoross/Cannons.Tempoross");

// Issue #2692: the pump turned every bucket into water on one tick. Captures 552 and 1858
// fill one a tick, each with its own animation, sound and message.
test("the water pump fills one bucket a tick until none are empty", () => {
  const { player, tasks } = actionPlayer();
  const counts = { [Shared.ITEM.BUCKET]: 3, [Shared.ITEM.BUCKET_OF_WATER]: 0 };
  const messages = [];
  let sounds = 0;
  const sender = {
    sendSound() { sounds++; return sender; }, sendVarbit() {},
    sendTypedMessage(type, text) { messages.push([type, text]); return sender; },
  };
  player.getPacketSender = () => sender;
  player.getInventory = () => ({
    getAmount: (id) => counts[id] ?? 0,
    delete: (id, n) => { counts[id] -= n; },
    adds: (id, n) => { counts[id] += n; },
    refreshItems() {},
  });
  let pump;
  attachSupplies({ onObjectInteraction(name, hooks) { if (name === "Water pump") pump = hooks["Fill-bucket"]; } });
  pump({ player, object: { getLocation: () => ({ getX: () => 0, getY: () => 0 }) } });
  assert.equal(counts[Shared.ITEM.BUCKET], 3, "nothing fills on the click itself");

  const task = tasks[tasks.length - 1];
  for (let tick = 1; tick <= 3; tick++) {
    task.execute();
    assert.equal(counts[Shared.ITEM.BUCKET_OF_WATER], tick);
    assert.equal(messages.length, tick);
    assert.equal(sounds, tick);
  }
  assert.deepEqual(messages, Array(3).fill([Shared.core().ChatType.SPAM, "You fill the bucket with water."]));
  task.execute();
  assert.equal(Shared.actionOf(player), null, "the action ends once no bucket is left");
});

// Issue #2692: Tempoross submerging before the wave landed skipped the hit and left the
// overlay up until the next wave.
test("a wave cut short by a submerge still closes its overlay", () => {
  const scripts = [];
  const player = { getPacketSender: () => ({ sendClientScript: (id, ...args) => scripts.push([id, ...args]) }) };
  const fight = { phase: "submerged", players: new Set([player]), forEachPlayer(action) { action(player); } };
  const attacks = new Attacks(fight);
  attacks.waveHits();
  assert.deepEqual(scripts, [[Shared.SCRIPT.WAVE_HIDE, DATA.fight.waveOverlayHide]]);
  assert.equal(attacks.waves, 0, "no wave landed");
});

// Rev 241-243 normal-world captures (31/31 decoded impacts): cast warns nearby players, fires
// projectile 1842 + sounds 4957/213 from (3047, 2855) north / (3047, 2843) south (range 30),
// and electrocutes the targeted cannoneer on +4 (sound 577) and +5 (sound 581, range 5).
test("a torrent cast warns nearby players, fires 1842/4957/213 from the boss edge, and shocks the cannoneer on +4/+5", () => {
  const realAnimateNow = Shared.animate;
  const realGraphicNow = Shared.graphic;
  const realLaterNow = Shared.later;
  const bossAnims = [];
  const cannoneerAnims = [];
  const cannoneerGfxs = [];
  const delayed = [];
  Shared.animate = (entity, id) => {
    if (entity.kind === "boss") bossAnims.push(id);
    else cannoneerAnims.push(id);
  };
  Shared.graphic = (_entity, id) => cannoneerGfxs.push(id);
  Shared.later = (_key, ticks, action) => {
    const entry = { ticks, action, stop() {} };
    delayed.push(entry);
    return entry;
  };
  try {
    for (const crateData of DATA.cove.crates) {
      const [cannonX, cannonY] = crateData.cannonTile;
      const expectedEdgeY = cannonY >= DATA.cove.bossCentre[1] ? 2855 : 2843;
      const expectedTarget = [crateData.side === "west" ? 3041 : 3053, cannonY, 0];
      delayed.length = 0;
      cannoneerAnims.length = 0;
      cannoneerGfxs.length = 0;
      const nearMsgs = [];
      const farMsgs = [];
      const near = { getLocation: () => ({ getX: () => cannonX + 7, getY: () => cannonY }), sendMessage: (m) => nearMsgs.push(m) };
      const far = { getLocation: () => ({ getX: () => cannonX, getY: () => cannonY - 9 }), sendMessage: (m) => farMsgs.push(m) };
      const sounds = [];
      const projectiles = [];
      const graphics = [];
      const cannoneerLoc = { getX: () => crateData.cannoneer[1], getY: () => crateData.cannoneer[2] };
      const crate = {
        data: crateData,
        cannonLoc: { getLocation: () => ({ getX: () => cannonX, getY: () => cannonY }) },
        cannoneer: { kind: "cannoneer", getLocation: () => cannoneerLoc },
      };
      const fight = {
        boss: { kind: "boss" },
        ticks: 10,
        stopped: false,
        players: new Set([near, far]),
        cannons: { crates: [crate], disabled: () => false, disable() {} },
        forEachPlayer: (fn) => { fn(near); fn(far); },
      };
      const attacks = new Attacks(fight);
      attacks.cove = {
        ended: false,
        tile: (t) => t,
        mapGraphic: (id, at) => graphics.push([id, at]),
        areaSound: (id, at, radius) => sounds.push([id, at, radius]),
        projectile: (id, from, to, opts) => projectiles.push([id, from, to, opts]),
      };
      attacks.torrent();
      assert.deepEqual(nearMsgs, [`<col=${Shared.RED}>A charged torrent of water surges towards a nearby cannon...</col>`]);
      assert.deepEqual(farMsgs, [], "players beyond torrentWarnRange (distance 9) do not get the warning");
      assert.deepEqual(sounds, [
        [Shared.SOUND.TORRENT_APPEAR, [3047, expectedEdgeY, 0], 30],
        [Shared.SOUND.TORRENT_CAST, [3047, expectedEdgeY, 0], 30],
      ]);
      assert.deepEqual(graphics, [[Shared.GFX.TORRENT_CAST, [3047, 2849, 0]]]);
      assert.equal(projectiles[0][0], Shared.GFX.TORRENT);
      assert.deepEqual(projectiles[0][1], [3047, expectedEdgeY, 0], "projectile 1842 originates at the north/south boss edge");
      assert.deepEqual(projectiles[0][2], expectedTarget, "projectile 1842 aims at the inboard side of the targeted ship");

      const shock4 = delayed.find((entry) => entry.ticks === DATA.fight.torrentTicks - 2);
      const shock5 = delayed.find((entry) => entry.ticks === DATA.fight.torrentTicks - 1);
      assert.ok(shock4 && shock5, "cannoneer electrocution scheduled at cast +4 and +5");
      shock4.action();
      shock5.action();
      assert.deepEqual(cannoneerAnims, [Shared.ANIM.ELECTRIC_SHOCK, Shared.ANIM.ELECTRIC_SHOCK]);
      assert.deepEqual(cannoneerGfxs, [Shared.GFX.ELECTRIC_SHOCK, Shared.GFX.ELECTRIC_SHOCK]);
      assert.deepEqual(sounds.slice(-2), [
        [Shared.SOUND.TORRENT_SHOCK_1, cannoneerLoc, 5],
        [Shared.SOUND.TORRENT_SHOCK_2, cannoneerLoc, 5],
      ]);
    }
    assert.deepEqual(bossAnims, DATA.cove.crates.map(() => Shared.ANIM.BOSS_TORRENT));
  } finally {
    Shared.animate = realAnimateNow;
    Shared.graphic = realGraphicNow;
    Shared.later = realLaterNow;
  }
});

// Rev 241-243 normal-world captures (31/31 decoded hits across 19 recordings): torrent impact plays 4386
// (range 6), pulses 245 (height 124) on the cannoneer on +1..+25, shocks every player within
// Chebyshev distance 1 of crate.tile (loading or not, 144/144 vs 0/25 tracked at distance 2) with 3170/560
// for 4 ticks, and cleans up through Fight.onLeave / Fight.stop.
test("a torrent impact shocks players at Chebyshev <= 1 of the crate (not dist 2), pulses 245 on the cannoneer, and cleans up via Fight.onLeave and Fight.stop", () => {
  const realLaterNow = Shared.later;
  const realRepeatNow = Shared.repeat;
  const prevAnimate = Shared.animate;
  Shared.animate = realAnimate;
  const timers = [];
  const repeats = [];
  Shared.later = (_key, ticks, action) => {
    const timer = { ticks, action, stopped: false, stop() { this.stopped = true; } };
    timers.push(timer);
    return timer;
  };
  Shared.repeat = (_key, ticks, action) => {
    const task = { ticks, action, stopped: false, stop() { this.stopped = true; } };
    repeats.push(task);
    return task;
  };
  try {
    const { player: loader } = actionPlayer();
    const core = Shared.core();
    Shared.bind({ core: {
      ...core,
      Animation: class { constructor(id) { this.id = id; } },
      Graphic: class { constructor(id, delay = 0, height = 0) { this.id = id; this.height = height; } },
    } });
    const makeActor = (x, y) => {
      const anims = [];
      const gfxs = [];
      const msgs = [];
      let blocked = false;
      let generation = 0;
      const queue = {
        reset() {},
        isMovementBlocked: () => blocked,
        getBlockMovementGeneration: () => generation,
        setBlockMovement(value) { blocked = value; generation++; },
      };
      return {
        anims, gfxs, msgs,
        blocked: () => blocked,
        queue,
        getLocation: () => ({ getX: () => x, getY: () => y, equals: () => true }),
        isRegistered: () => true,
        sendMessage: (m) => msgs.push(m),
        performAnimation: (a) => anims.push(a.id),
        performGraphic: (g) => gfxs.push([g.id, g.height]),
        getMovementQueue: () => queue,
      };
    };

    const loaderAnims = [];
    const loaderGfxs = [];
    const loaderMsgs = [];
    let loaderBlocked = false;
    let loaderGen = 0;
    loader.getLocation = () => ({ getX: () => 3057, getY: () => 2850, equals: () => true });
    loader.sendMessage = (m) => loaderMsgs.push(m);
    loader.performAnimation = (a) => loaderAnims.push(a.id);
    loader.performGraphic = (g) => loaderGfxs.push([g.id, g.height]);
    loader.getMovementQueue = () => ({
      reset() {},
      isMovementBlocked: () => loaderBlocked,
      getBlockMovementGeneration: () => loaderGen,
      setBlockMovement(value) { loaderBlocked = value; loaderGen++; },
    });

    // Idle diagonal bystander at Chebyshev 1 from crate (3056, 2850) -> shocked (rev 243 3212c143@2506).
    const diagonalIdle = makeActor(3057, 2849);
    // Bystander at Chebyshev 2 from crate (3056, 2850) -> unaffected (0/25 tracked in captures).
    const farBystander = makeActor(3058, 2850);

    const cannoneerGraphics = [];
    const cannoneerAnims = [];
    const areaSounds = [];
    const cannonAt = { getX: () => 3054, getY: () => 2851 };
    const crateAt = { getX: () => 3056, getY: () => 2850 };
    const crate = {
      data: { cannon: 41240, tile: [3056, 2850] },
      npc: { getLocation: () => crateAt },
      cannonLoc: { getLocation: () => cannonAt },
      cannoneer: { performGraphic: (graphic) => cannoneerGraphics.push(graphic), performAnimation: (animation) => cannoneerAnims.push(animation.id) },
      stunTask: null,
    };
    const fight = Object.create(Fight.prototype);
    const cannons = Object.create(Cannons.prototype);
    cannons.crates = [crate];
    cannons.cove = {
      ended: false,
      players: new Set([loader, diagonalIdle, farBystander]),
      replaceLoc: () => ({ getLocation: () => cannonAt }),
      areaSound: (id, at, radius) => areaSounds.push([id, at, radius]),
    };
    cannons.fight = fight;
    Object.assign(fight, {
      cove: cannons.cove,
      ticks: 0,
      stopped: false,
      task: { stop() {} },
      attacks: { stop() {} },
      spots: { stop() {} },
      tethers: { onLeave() {} },
      cannons,
      closeHud() {},
    });

    Shared.startAction(loader, "load", () => true);
    loader.__temporossLoading = crate;
    cannons.disable(crate);

    assert.equal(loaderBlocked, true);
    assert.equal(diagonalIdle.blocked(), true, "non-loading diagonal player at Chebyshev 1 is shocked");
    assert.equal(farBystander.blocked(), false, "player at Chebyshev 2 is unaffected");
    assert.deepEqual(farBystander.msgs, []);
    assert.deepEqual(diagonalIdle.msgs, ["The surge of lightning arcs from the cannon into you..."]);
    assert.deepEqual(areaSounds, [[Shared.SOUND.TORRENT_IMPACT, cannonAt, 6]]);
    assert.deepEqual(cannoneerAnims, [Shared.ANIM.KNOCKDOWN], "the cannoneer is knocked down on the impact tick (7211)");
    assert.deepEqual(loaderAnims, [-1, Shared.ANIM.ELECTRIC_SHOCK], "loading stops (-1), then electric shock 3170 on tick +0");
    assert.deepEqual(loaderGfxs, [[Shared.GFX.ELECTRIC_SHOCK, 0]]);
    assert.deepEqual(diagonalIdle.anims, [Shared.ANIM.ELECTRIC_SHOCK]);
    assert.deepEqual(diagonalIdle.gfxs, [[Shared.GFX.ELECTRIC_SHOCK, 0]]);

    for (const timer of timers.filter((t) => t.ticks === 1)) timer.action();
    assert.deepEqual(loaderAnims, [-1, 3170, 3170]);
    assert.deepEqual(loaderGfxs, [[560, 0], [560, 0]]);
    assert.deepEqual(diagonalIdle.anims, [3170, 3170]);
    assert.deepEqual(diagonalIdle.gfxs, [[560, 0], [560, 0]]);

    assert.equal(DATA.fight.torrentStunTicks, 4, "4-tick stun across all 31 rev 241-243 hits");
    for (const timer of timers.filter((t) => t.ticks === 4)) timer.action();
    assert.equal(loaderBlocked, false);
    assert.equal(diagonalIdle.blocked(), false);

    // Cannoneer receives stunned_thieving (245, height 124) on odd ticks +1..+25 (13 pulses).
    const stunLoop = repeats.at(-1);
    const pulseTicks = [];
    for (let tick = 1; tick <= 30; tick++) {
      const before = cannoneerGraphics.length;
      const keep = stunLoop.action();
      if (cannoneerGraphics.length > before) pulseTicks.push(tick);
      if (keep === false) break;
    }
    assert.deepEqual(pulseTicks, [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25]);
    assert.ok(cannoneerGraphics.every((g) => g.id === 245 && g.height === 124));

    // Fight.prototype.onLeave releases a mid-stun player through cannons.onLeave.
    cannons.disable(crate);
    assert.equal(loaderBlocked, true);
    assert.equal(diagonalIdle.blocked(), true);
    fight.onLeave(loader);
    assert.equal(loaderBlocked, false, "Fight.onLeave releases movement lock via cannons.onLeave");
    assert.equal(loader.__temporossStun, null);
    assert.equal(loader.__temporossShock, null);

    // Fight.prototype.stop stops crate.stunTask and clears remaining stunned players via cannons.stop.
    const activeCrateTask = crate.stunTask;
    assert.ok(activeCrateTask && activeCrateTask.stopped === false);
    fight.stop();
    assert.equal(activeCrateTask.stopped, true, "Fight.stop cancels crate.stunTask via cannons.stop");
    assert.equal(crate.stunTask, null);
    assert.equal(diagonalIdle.blocked(), false, "Fight.stop clears remaining stunned players");
    assert.equal(diagonalIdle.__temporossStun, null);
  } finally {
    Shared.later = realLaterNow;
    Shared.repeat = realRepeatNow;
    Shared.animate = prevAnimate;
  }
});

// human_knockdown_loop loops, so live stands the struck cannoneer up with human_getup (534) 27 ticks after the impact
// (87 of the 159 impacts whose cannoneer update is visible in the rev 227-243 recordings; none other).
test("the knocked-down cannoneer stands up 27 ticks after the impact; a second torrent restarts that, and nothing plays once the fight or the cove has ended or he is gone", () => {
  const realLater = Shared.later;
  const realRepeat = Shared.repeat;
  const realAnimateNow = Shared.animate;
  const realGraphicNow = Shared.graphic;
  const timers = [];
  const played = [];
  Shared.later = (_key, ticks, action) => {
    const timer = { ticks, action, stopped: false, stop() { this.stopped = true; } };
    timers.push(timer);
    return timer;
  };
  Shared.repeat = () => ({ stop() {} });
  Shared.animate = (entity, id) => played.push([entity.name, id]);
  Shared.graphic = () => {};
  try {
    assert.equal(DATA.fight.torrentGetupTicks, 27);
    const make = () => {
      const cannonAt = { getX: () => 3054, getY: () => 2851 };
      const crate = {
        data: { cannon: 41240, tile: [3056, 2850] },
        npc: { getLocation: () => ({ getX: () => 3056, getY: () => 2850 }) },
        cannonLoc: { getLocation: () => cannonAt },
        cannoneer: { name: "cannoneer" },
        stunTask: null,
        getupTask: null,
      };
      const cannons = Object.create(Cannons.prototype);
      cannons.crates = [crate];
      cannons.fight = { ticks: 0, stopped: false, players: new Set() };
      cannons.cove = { ended: false, replaceLoc: () => ({ getLocation: () => cannonAt }), areaSound() {} };
      return { cannons, crate };
    };
    const getups = () => played.filter(([, id]) => id === Shared.ANIM.GETUP).length;
    const live = () => timers.filter((timer) => !timer.stopped && timer.ticks === 27);

    // The impact knocks him down and queues one stand-up at +27, which plays once.
    let { cannons, crate } = make();
    cannons.disable(crate);
    assert.deepEqual(played, [["cannoneer", Shared.ANIM.KNOCKDOWN]]);
    assert.equal(live().length, 1);
    live()[0].action();
    assert.equal(getups(), 1);
    assert.equal(crate.getupTask, null);

    // A second torrent before then restarts the timer: the first is stopped and only the new one stands him up.
    played.length = 0; timers.length = 0;
    ({ cannons, crate } = make());
    cannons.disable(crate);
    const first = timers.at(-1);
    cannons.disable(crate);
    assert.equal(first.stopped, true);
    assert.equal(live().length, 1);
    live()[0].action();
    assert.equal(getups(), 1);

    // The fight stopped in between: Cannons.stop cancels it, and a late run plays nothing.
    played.length = 0; timers.length = 0;
    ({ cannons, crate } = make());
    cannons.disable(crate);
    const pending = timers.at(-1);
    cannons.stop();
    assert.equal(pending.stopped, true);
    assert.equal(crate.getupTask, null);
    cannons.fight.stopped = true;
    pending.action();
    assert.equal(getups(), 0, "fight stopped");

    // The fight was won (he is cheering), the cove ended, or the cannoneer is gone: nothing plays.
    for (const end of [(c) => { c.cannons.fight.result = "won"; }, (c) => { c.cannons.cove.ended = true; }, (c) => { c.crate.cannoneer.isRegistered = () => false; }, (c) => { c.crate.cannoneer = null; }]) {
      played.length = 0; timers.length = 0;
      const set = make();
      set.cannons.disable(set.crate);
      const timer = timers.at(-1);
      end(set);
      timer.action();
      assert.equal(getups(), 0);
    }
  } finally {
    Shared.later = realLater;
    Shared.repeat = realRepeat;
    Shared.animate = realAnimateNow;
    Shared.graphic = realGraphicNow;
  }
});
