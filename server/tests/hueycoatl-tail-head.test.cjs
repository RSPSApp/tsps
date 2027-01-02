// node --test tests/hueycoatl-tail-head.test.cjs   (no build: the fight is driven with a fake session and clock)
// rsprox.net 4052 (rev 237): the tail is added at the east cave at tick 80 with face_angle 512 (instant) and body
// customisation model -1; at 81 it telejumps west with npc_huey_tail_appear_01, face_angle 1536 and a customisation
// reset; it sinks at 117 and shows east at 119 (face_angle 512, reset); broken, it sinks at 159 and 189 and is
// hidden (three -1 models) at 161 and 191. Each Rain Fire is huey_attack_melee in the shared NPC update and, to the
// player, npc_anim_specific huey_attack_<style> (huey_shield_attack_<style> shielded) and npc_spotanim_specific
// vfx_huey_attack_<style>_spotanim_01 in slot 0 (ticks 51, 73, 88; also 4054 and 3399).
const assert = require("node:assert/strict");
const { test } = require("node:test");

const Fight = require("../plugins/bosses/hueycoatl/Fight.Hueycoatl");
const Attacks = require("../plugins/bosses/hueycoatl/Attacks.Hueycoatl");
const Shared = require("../plugins/bosses/hueycoatl/Shared.Hueycoatl");
const Seer = require("../plugins/bosses/hueycoatl/Seer.Hueycoatl");
const Pillars = require("../plugins/bosses/hueycoatl/Pillars.Hueycoatl");
const Hud = require("../plugins/bosses/hueycoatl/Hud.Hueycoatl");
const Kills = require("../plugins/bosses/hueycoatl/Kills.Hueycoatl");

const clock = { now: 1000 };
const core = {
  World: { getProcessCycle: () => clock.now },
  Animation: class { constructor(id) { this.id = id; } getId() { return this.id; } },
  Graphic: class { constructor(id) { this.id = id; } getId() { return this.id; } },
  PrayerHandler: {},
};
Fight.attach({ core, onNpcBeforeDeath() {}, onServerStartup() {} });
Attacks.attach({ core });

for (const name of ["spawn", "runToPillars", "runToBody", "bodyLine", "remove", "defeated", "say", "tailLine"]) Seer[name] = () => null;
for (const name of ["reset", "start", "stop"]) Pillars[name] = () => {};
Hud.killed = () => {};
Hud.retarget = () => {};
Kills.killed = () => {};
Attacks.slam = () => {};

/** An NPC that records what a viewer would see of it: its form, held angle, customisation and sequences. */
function fakeNpc(id) {
  const npc = {
    id, transform: -1, registered: true, at: null, angle: null, custom: undefined, seqs: [], ops: undefined,
    isRegistered() { return this.registered; },
    getId() { return this.transform !== -1 ? this.transform : this.id; },
    setNpcTransformationId(next) { this.transform = next; return this; },
    moveTo(tile) { this.at = tile; return this; },
    telejump(tile) { this.at = tile; this.telejumped = true; return this; },
    setFaceAngle(angle) { this.angle = angle; return this; },
    setTypeCustomisation(custom) { this.custom = custom ? custom : {}; return this; },
    setEnabledOps(mask) { this.ops = mask; return this; },
    performAnimation(animation) { this.seqs.push({ tick: clock.now, id: animation.id }); return this; },
    performGraphic() { return this; },
    getCombat() { return { reset() {} }; },
    getHitpoints() { return 1; },
    getIndex() { return 7; },
  };
  // Anything else the fight calls on a part (flags, combat setup) answers and chains.
  const proxy = new Proxy(npc, { get: (target, key) => (key in target || key === "then" ? target[key] : () => proxy) });
  return proxy;
}

function setup() {
  const queue = [];
  const session = {
    arena: new Set(),
    arenaPlayers() { return [...session.arena]; },
    schedule(ticks, action) { queue.push({ due: clock.now + ticks, action, generation: session.fight.generation }); },
    run(n) {
      for (let i = 0; i < n; i += 1) {
        clock.now += 1;
        const due = queue.filter((entry) => entry.due <= clock.now);
        for (const entry of due) queue.splice(queue.indexOf(entry), 1);
        for (const entry of due) if (entry.generation === session.fight.generation) entry.action();
      }
    },
    setLoc() {}, animateLoc() {}, sound() {}, removeNpc() {},
    spawnNpc: (id) => fakeNpc(id),
    inBounds: () => false,
    tile: (tile) => tile,
  };
  Fight.newFight(session);
  session.fight.head = fakeNpc(Shared.NPC.HEAD);
  return session;
}

const HIDDEN = { models: [-1] };
const SHOWN = {};
/** The options live sends (rsprox 237/04052 ticks 80-189, 237/04054): Attack only, or none. */
const ATTACK = 0b00010, NONE = 0;

test("the tail spawns hidden facing west in the east cave, then shows west facing east a tick later", () => {
  const session = setup();
  Fight.shield(session);
  const { tail } = session.fight;
  assert.deepEqual(tail.custom, HIDDEN, "added with its model replaced by -1, as live's add");
  assert.equal(tail.angle, Shared.TAIL_FACE.east);
  assert.equal(Shared.TAIL_FACE.east, 512);
  session.run(1);
  assert.deepEqual(tail.at, Shared.TAIL_WEST);
  assert.equal(tail.angle, 1536, "out of the west cave it faces east");
  assert.deepEqual(tail.custom, SHOWN, "the customisation is reset as it shows");
  assert.deepEqual(tail.seqs.at(-1), { tick: clock.now, id: Shared.SEQ.TAIL_APPEAR });
  assert.equal(tail.ops, ATTACK);
});

test("the whole tail swaps sides in 2 ticks without being hidden, and faces the arena from each side", () => {
  const session = setup();
  Fight.shield(session);
  const { tail } = session.fight;
  session.run(1 + 36);
  assert.deepEqual(tail.seqs.at(-1).id, Shared.SEQ.TAIL_DISAPPEAR);
  assert.equal(tail.ops, NONE, "nothing to click from the tick it sinks");
  session.run(2);
  assert.equal(tail.ops, ATTACK);
  assert.deepEqual(tail.at, Shared.TAIL_EAST);
  assert.equal(tail.angle, 512);
  assert.deepEqual(tail.custom, SHOWN, "it shows on the tick it would be hidden");
  session.run(38);
  assert.deepEqual(tail.at, Shared.TAIL_WEST);
  assert.equal(tail.angle, 1536);
  assert.deepEqual(tail.custom, SHOWN);
});

test("the broken tail is hidden with its three models 2 ticks after each sink, until it shows again", () => {
  const session = setup();
  Fight.shield(session);
  const { tail } = session.fight;
  session.run(5);
  Fight.breakTail(session);
  assert.equal(tail.getId(), Shared.NPC.TAIL_BROKEN);
  assert.equal(tail.ops, NONE, "the break takes the options");
  session.run(4);
  assert.equal(tail.seqs.at(-1).id, Shared.SEQ.TAIL_DISAPPEAR, "the broken tail sinks 4 ticks after breaking");
  session.run(1);
  assert.deepEqual(tail.custom, SHOWN, "still drawn while the sinking plays");
  session.run(1);
  assert.deepEqual(tail.custom, { models: [-1, -1, -1] }, "hidden 2 ticks after the sink");
  session.run(12);
  assert.deepEqual(tail.custom, SHOWN, "shown again 18 ticks after breaking");
  assert.equal(tail.ops, ATTACK);
  assert.deepEqual(tail.at, Shared.TAIL_EAST, "on the other side");
  assert.equal(tail.angle, 512);
  session.run(6 + 2);
  assert.equal(tail.ops, NONE);
  assert.deepEqual(tail.custom, { models: [-1, -1, -1] });
});

function fakePlayer() {
  const sent = [];
  const sender = {
    sendNpcAnimationSpecific(npc, animation) { sent.push({ kind: "anim", npc, id: animation.getId() }); return sender; },
    sendNpcSpotAnimationSpecific(npc, graphic, slot) { sent.push({ kind: "spot", npc, id: graphic.getId(), slot }); return sender; },
  };
  return { sent, isRegistered: () => true, getPacketSender: () => sender };
}

test("at the reset the seer is knocked down the mountain with an Oof, not replaced (rsprox 4052 t242-243)", () => {
  Seer.attach({ core });
  const session = setup();
  const seer = fakeNpc(Shared.NPC.ARENA_SEER);
  const chats = [];
  seer.forceChat = (text) => chats.push(text);
  session.fight.seer = seer;
  session.fight.phase = "final";
  Fight.reset(session);
  assert.equal(session.fight.seer, seer, "the same seer stays through the reset");
  assert.deepEqual(seer.at, Shared.SEER_TILE, "telejumped to her post (1530, 3284)");
  assert.equal(seer.telejumped, true, "a telejump, not a plain moveTo: she stays in players' local NPC lists on the reset tick (World.staysInViewWhenPlaced)");
  assert.deepEqual(chats, ["Oof!"]);
  assert.equal(seer.seqs.at(-1).id, Shared.SEQ.KNOCKDOWN);
  session.run(1);
  assert.equal(seer.seqs.at(-1).id, Shared.SEQ.GETUP, "up again a tick later");
});

/** A player the reset can knock down: movement queue, a landing tile to record, no messages. */
function resetPlayer() {
  return {
    at: null,
    getMovementQueue: () => ({ reset() {} }),
    moveTo(tile) { this.at = tile; },
    performAnimation() {},
    isRegistered: () => true,
    sendMessage() {},
  };
}

test("after a reset the seer sets off about 4 ticks later, not on the tick she gets up (rsprox 3399, 3274, 3400, 4052)", (t) => {
  const later = Shared.later, runToBody = Seer.runToBody;
  t.after(() => { Shared.later = later; Seer.runToBody = runToBody; });
  Shared.later = () => {};
  const started = [];
  Seer.runToBody = () => started.push(clock.now);
  const session = setup();
  session.inBounds = () => true;
  session.arena.add(resetPlayer());
  const seer = fakeNpc(Shared.NPC.ARENA_SEER);
  seer.forceChat = () => {};
  session.fight.seer = seer;
  const resetAt = clock.now;
  Fight.reset(session);
  session.run(3);
  assert.deepEqual(started, [], "she is still getting up at +1..+3, as recorded");
  session.run(1);
  assert.deepEqual(started, [resetAt + 4], "she sets off at +4");
});

test("after a reset the first symbols come at +21 and the first Rain Fire at +22 (rsprox 3274, 3399, 3400, 4052)", (t) => {
  const later = Shared.later, runToBody = Seer.runToBody, rainFire = Attacks.rainFire, symbols = Attacks.symbols;
  t.after(() => { Shared.later = later; Seer.runToBody = runToBody; Attacks.rainFire = rainFire; Attacks.symbols = symbols; });
  Shared.later = () => {};
  Seer.runToBody = () => {};
  const firsts = {};
  let resetAt = 0;
  Attacks.rainFire = () => { firsts.rain ??= clock.now - resetAt; };
  Attacks.symbols = () => { firsts.symbols ??= clock.now - resetAt; };
  const session = setup();
  session.inBounds = () => true;
  session.arena.add(resetPlayer());
  const seer = fakeNpc(Shared.NPC.ARENA_SEER);
  seer.forceChat = () => {};
  session.fight.seer = seer;
  resetAt = clock.now;
  Fight.reset(session);
  for (let i = 0; i < 30; i += 1) {
    session.run(1);
    Fight.tick(session);
  }
  assert.deepEqual(firsts, { symbols: 21, rain: 22 });
});

test("a fresh fight still begins at once: only the post-reset run waits", (t) => {
  const runToBody = Seer.runToBody;
  t.after(() => { Seer.runToBody = runToBody; });
  const started = [];
  Seer.runToBody = () => started.push(clock.now);
  const session = setup();
  session.arena.add(resetPlayer());
  const spawnedAt = clock.now;
  clock.now += 1;
  Fight.tick(session);
  assert.deepEqual(started, [spawnedAt + 1], "the first tick after a fresh spawn begins the fight");
});

test("knocked-down players spread over the recorded landing tiles, not all on the seer's first tile (3399, 3400)", (t) => {
  const later = Shared.later;
  t.after(() => { Shared.later = later; });
  Shared.later = () => {};
  const session = setup();
  session.inBounds = () => true;
  const players = [resetPlayer(), resetPlayer(), resetPlayer(), resetPlayer()];
  for (const player of players) session.arena.add(player);
  session.fight.seer = fakeNpc(Shared.NPC.ARENA_SEER);
  Fight.reset(session);
  assert.deepEqual(players.map((player) => player.at), [[1530, 3283], [1527, 3281], [1531, 3282], [1529, 3282]],
    "each player lands on a different recorded tile");
});

test("every Rain Fire is huey_attack_melee for everyone, the style's own rear and charge for each target", (t) => {
  const pick = Shared.pick;
  t.after(() => { Shared.pick = pick; });
  for (const shielded of [false, true]) {
    const session = setup();
    const { head } = session.fight;
    const players = [fakePlayer(), fakePlayer()];
    Shared.pick = (list) => list[2];
    Attacks.rainFire(session, players, shielded);
    assert.deepEqual(head.seqs.map((seq) => seq.id), [11669], "the shared update is huey_attack_melee, shielded or not");
    const own = shielded ? 11675 : 11671;
    for (const player of players) {
      assert.deepEqual(player.sent, [
        { kind: "anim", npc: head, id: own },
        { kind: "spot", npc: head, id: Shared.GFX.CHARGE.magic, slot: 0 },
      ]);
    }
  }
});
