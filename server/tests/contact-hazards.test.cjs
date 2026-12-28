// Run after `yarn build`: node --test tests/contact-hazards.test.cjs
//
// The Sophanem Dungeon's wall crushers, sand pits and scarab traps did nothing (#7978). Recorded (rsprox rec 3015 and
// 3016, rev 231; local 1002026, rev 242): see Hazards.Contact.js and QuestWallCrushers.js. Real map, real Player.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Hazards = require("../plugins/quests/contact/Hazards.Contact")._test;


let core;
let next = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[2120, 4360], [2150, 4380], [2404, 4256], [2380, 4230]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => {
  Hazards.setRandom(null);
  PM.emitServerShutdown({});
});

function actor(t, at, { hitpoints = 99, agility = 1, thieving = 1 } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("contacthazardqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...at));
  p.needsPlacement = false;
  core.World.getPlayers().add(p);
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const said = [];
  const sounds = [];
  const anims = [];
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (text) => { messages.push([String(text), core.World.getProcessCycle()]); return sendMessage(text); });
  const forceChat = p.forceChat.bind(p);
  t.mock.method(p, "forceChat", (text) => { said.push([String(text), core.World.getProcessCycle()]); return forceChat(text); });
  const sender = p.getPacketSender();
  const sendSound = sender.sendSound.bind(sender);
  t.mock.method(sender, "sendSound", (id, ...rest) => { sounds.push(id); return sendSound(id, ...rest); });
  const sendCoreSound = core.Sounds.sendSound.bind(core.Sounds);
  t.mock.method(core.Sounds, "sendSound", (listener, sound, ...rest) => {
    if (listener === p) sounds.push(sound.getId?.() ?? sound.id);
    return sendCoreSound(listener, sound, ...rest);
  });
  const sendAnim = sender.sendObjectAnimation.bind(sender);
  t.mock.method(sender, "sendObjectAnimation", (object, animation) => {
    const l = object.getLocation();
    anims.push([l.getX(), l.getY(), animation.getId()]);
    return sendAnim(object, animation);
  });
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99).setCurrentLevel(core.Skill.HITPOINTS, hitpoints);
  p.getSkillManager().setMaxLevel(core.Skill.AGILITY, agility).setCurrentLevel(core.Skill.AGILITY, agility);
  p.getSkillManager().setMaxLevel(core.Skill.THIEVING, thieving).setCurrentLevel(core.Skill.THIEVING, thieving);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.World.getPlayers().remove(p);
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, messages, said, sounds, anims };
}

function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.c.processTurnPackets();
  f.p.getCombat().getHitQueue().process(core.World.getProcessCycle());
  f.p.getMovementQueue().process();
  core.TaskManager.processWalkTo(f.p.getIndex());
  PM.emitPlayerProcess({ player: f.p });
  f.p.getSession().flushClient(core.World.getProcessCycle());
  f.p.resetUpdating();
}

async function click(f, gameval, x, y) {
  const id = core.CacheDefinitions.getLocId(gameval);
  await f.c.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  f.c.processTurnPackets();
}

const at = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()];
const hp = (f) => f.p.getHitpoints();
const blocked = (x, y) => core.RegionManager.blocked(new core.Location(x, y, 2), null);
const texts = (f) => f.messages.map(([text]) => text);


const CRUSHED = "You run into a wall crusher!";
const DISTURBED = "You've disturbed a swarm of scarabs!";
const TRIGGERED = "You accidentally trigger a trap...";
const count = (f, text) => texts(f).filter((line) => line === text).length;
const walk = (f, x, y, run = false) => f.p.getMovementQueue().requestWalk(new core.Location(x, y, f.p.getLocation().getZ()), run);
const swarmsOf = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getId() === 4192 && npc.getOwner() === f.p);

function ticks(f, n) { for (let i = 0; i < n; i++) tick(f); }
/** Ticks until the player stands on x,y. */
function arrive(f, x, y) {
  for (let i = 0; i < 12; i++) {
    tick(f);
    if (at(f)[0] === x && at(f)[1] === y) return;
  }
  assert.fail(`never reached ${x},${y}: ${at(f)}`);
}

test("walking onto a crusher (rec 3015 3359-3361): the line, thrown back facing it, 9439 and synth 1181, 8 damage a tick later", (t) => {
  const f = actor(t, [2156, 4396, 2], { hitpoints: 94 });
  const moves = [];
  const seqs = [];
  const set = f.p.setForceMovement.bind(f.p);
  t.mock.method(f.p, "setForceMovement", (move) => { if (move) moves.push(move); return set(move); });
  const anim = f.p.performAnimation.bind(f.p);
  t.mock.method(f.p, "performAnimation", (a) => { seqs.push([a.getId(), a.getDelay()]); return anim(a); });
  walk(f, 2157, 4395);
  arrive(f, 2157, 4395);
  assert.equal(count(f, CRUSHED), 0, "not on the step's own tick");
  tick(f);
  assert.equal(count(f, CRUSHED), 1);
  assert.deepEqual(at(f), [2157, 4396, 2]);
  assert.equal(moves.length, 1);
  assert.deepEqual([moves[0].getStart().getX(), moves[0].getStart().getY(), moves[0].getEnd().getX(), moves[0].getEnd().getY(),
    moves[0].getSpeed(), moves[0].getReverseSpeed(), moves[0].getDirection()], [2157, 4395, 0, 1, 10, 30, 2]);
  assert.ok(seqs.some(([id, delay]) => id === 9439 && delay === 10), JSON.stringify(seqs));
  assert.ok(f.sounds.includes(1181));
  assert.equal(hp(f), 94, "no hit yet");
  f.p.needsPlacement = false; // the world update's, which this harness has none of
  tick(f);
  assert.equal(94 - hp(f), 8);
  assert.ok(f.sounds.some((id) => id >= 518 && id <= 521), "hurt sound");
  tick(f);
  walk(f, 2156, 4396);
  tick(f);
  assert.deepEqual(at(f), [2156, 4396, 2], "walks again");
  ticks(f, 4);
  assert.equal(count(f, CRUSHED), 1);
});

test("the four facings push away from the wall, looking back at it", (t) => {
  for (const [crusher, landing, direction] of [
    [[2157, 4395], [2157, 4396], 2], [[2138, 4379], [2138, 4378], 0], // rec 3015 3360 and 6013 (angles 0 and 1024)
    [[2145, 4364], [2144, 4364], 1], [[2144, 4365], [2145, 4365], 3],
  ]) {
    const f = actor(t, [...landing, 2]);
    walk(f, ...crusher);
    arrive(f, ...crusher);
    tick(f);
    assert.deepEqual(at(f), [...landing, 2]);
    assert.equal(f.p.getForceMovement().getDirection(), direction, `${crusher}`);
  }
});

test("running: a crusher a tick ends on hits mid-route (rec 3015 6008), one only passed over does not (rec 1788 6904)", (t) => {
  const f = actor(t, [2142, 4378, 2]);
  walk(f, 2135, 4378, true);
  tick(f);
  assert.deepEqual(at(f), [2140, 4378, 2]);
  tick(f);
  assert.deepEqual(at(f), [2140, 4379, 2]);
  assert.equal(count(f, CRUSHED), 1);
  f.p.needsPlacement = false;
  ticks(f, 6);
  assert.deepEqual(at(f), [2140, 4379, 2], "the rest of the run is dropped");

  const g = actor(t, [2139, 4379, 2]);
  walk(g, 2136, 4378, true);
  tick(g);
  assert.deepEqual(at(g), [2137, 4379, 2], "over 2138,4379");
  assert.equal(count(g, CRUSHED), 0);
  tick(g);
  assert.equal(count(g, CRUSHED), 1);
  assert.deepEqual(at(g), [2137, 4378, 2]);
});

test("a crushed player who died or teleported in between is left alone", (t) => {
  const f = actor(t, [2156, 4396, 2]);
  walk(f, 2157, 4395);
  arrive(f, 2157, 4395);
  f.p.moveTo(new core.Location(2166, 4409, 2));
  ticks(f, 3);
  assert.deepEqual(at(f), [2166, 4409, 2]);
  assert.equal(count(f, CRUSHED), 0);
  assert.equal(hp(f), 99);
});

test("a sand pit (rec 3016 16-67): a swarm a tick later two or three steps off, quiet until 50 ticks after it", (t) => {
  const f = actor(t, [2119, 4359, 2]);
  const cracks = [];
  const sendGraphic = f.p.getPacketSender().sendGlobalGraphic.bind(f.p.getPacketSender());
  t.mock.method(f.p.getPacketSender(), "sendGlobalGraphic", (graphic, tile) => { cracks.push([graphic.id, tile.getX(), tile.getY()]); return sendGraphic(graphic, tile); });
  walk(f, 2119, 4358);
  arrive(f, 2119, 4358);
  assert.equal(count(f, DISTURBED), 0);
  tick(f);
  assert.equal(count(f, DISTURBED), 1);
  const up = core.World.getProcessCycle();
  const [swarm] = swarmsOf(f);
  assert.ok(swarm);
  const l = swarm.getLocation();
  const steps = Math.max(Math.abs(l.getX() - 2119), Math.abs(l.getY() - 4358));
  assert.ok(steps <= 3 && !blocked(l.getX(), l.getY()), `${l}`);
  assert.ok(f.sounds.includes(1478));
  assert.deepEqual(cracks, [[356, l.getX(), l.getY()]], "the ground cracks under it (rec 3016 tick 17)");
  core.World.getNpcs().remove(swarm); // killed
  const step = (arrival) => {
    walk(f, 2119, 4359);
    while (core.World.getProcessCycle() < arrival - 1) tick(f);
    walk(f, 2119, 4358);
    tick(f);
    assert.deepEqual(at(f), [2119, 4358, 2]);
    tick(f);
  };
  step(up + 22);
  step(up + 47);
  assert.equal(count(f, DISTURBED), 1, "quiet");
  step(up + 50);
  assert.equal(count(f, DISTURBED), 2);
});

test("the swarm waits four ticks, goes for its player only, and is gone once they are away", (t) => {
  const f = actor(t, [2119, 4359, 2]);
  const other = actor(t, [2120, 4359, 2]);
  walk(f, 2119, 4358);
  arrive(f, 2119, 4358);
  tick(f);
  const [swarm] = swarmsOf(f);
  ticks(f, 3);
  assert.equal(swarm.getMovementQueue().isMovementBlocked(), true);
  assert.notEqual(swarm.getCombat().getTarget(), f.p);
  tick(f);
  assert.equal(swarm.getMovementQueue().isMovementBlocked(), false);
  assert.equal(swarm.getCombat().getTarget(), f.p);
  assert.ok(swarm.isOwnerOnly() && swarm.canBeObservedBy(other.p), "others see it; it never hunts them");
  f.p.moveTo(new core.Location(2166, 4409, 2));
  ticks(f, 2);
  assert.equal(swarm.isRegistered(), false);
});

test("a swarm goes with a player who logs out", (t) => {
  const f = actor(t, [2119, 4359, 2]);
  walk(f, 2119, 4358);
  arrive(f, 2119, 4358);
  tick(f);
  const [swarm] = swarmsOf(f);
  f.p.setRegistered(false);
  tick(f);
  assert.equal(swarm.isRegistered(), false);
});

function fallLog(t, f) {
  const log = [];
  const sender = f.p.getPacketSender();
  for (const name of ["sendVarbit", "mountSubInterface", "closeSubInterfaceMount", "sendObject", "sendObjectRemoval", "sendGraphic", "sendSound"]) {
    const original = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { log.push([core.World.getProcessCycle(), name, ...args]); return original(...args); });
  }
  return log;
}

test("a scarab trap (rec 3015 5871-5883): line, pitfall, fade, the cavern below at +10, light out and 5 damage at +12", (t) => {
  const f = actor(t, [2148, 4385, 2], { hitpoints: 73 });
  const I = core.ItemIdentifiers;
  f.p.getInventory().adds(I.LIT_TORCH, 1);
  f.p.getInventory().adds(I.BRUMA_TORCH, 1);
  const log = fallLog(t, f);
  walk(f, 2148, 4384);
  arrive(f, 2148, 4384);
  const start = core.World.getProcessCycle();
  assert.equal(count(f, TRIGGERED), 0);
  tick(f);
  assert.equal(count(f, TRIGGERED), 1);
  walk(f, 2148, 4386);
  ticks(f, 8);
  assert.deepEqual(at(f), [2148, 4384, 2], "held");
  tick(f);
  assert.deepEqual(at(f), [2404, 4256, 0]);
  assert.equal(f.p.getInventory().getAmount(I.LIT_TORCH), 1, "still lit as they land");
  ticks(f, 2);
  assert.equal(f.p.getInventory().getAmount(I.LIT_TORCH), 0);
  assert.equal(f.p.getInventory().getAmount(I.UNLIT_TORCH), 1);
  assert.equal(f.p.getInventory().getAmount(I.BRUMA_TORCH), 1, "a trap can't put a bruma torch out (Wiki)");
  assert.equal(73 - hp(f), 5);
  const when = (name, test = () => true) => log.filter((e) => e[1] === name && test(e)).map((e) => e[0] - start);
  assert.deepEqual(when("sendObject", (e) => e[2].getId() === 6521), [2]);
  assert.deepEqual(when("sendObjectRemoval"), [9]);
  assert.deepEqual(when("sendGraphic"), [6]);
  assert.deepEqual(when("mountSubInterface", (e) => e[3] === 174), [7, 12]);
  assert.deepEqual(when("sendVarbit", (e) => e[2] === 6719 && e[3] === 2), [8]);
  assert.deepEqual(when("sendVarbit", (e) => e[2] === 6719 && e[3] === 0), [12]);
  assert.deepEqual([2478, 2476, 2412].map((id) => when("sendSound", (e) => e[2] === id)), [[2], [6], [12]]);
  f.p.needsPlacement = false;
  ticks(f, 2);
  assert.deepEqual(when("closeSubInterfaceMount"), [14]);
  walk(f, 2404, 4254);
  tick(f);
  assert.notDeepEqual(at(f), [2404, 4256, 0], "walks again");
});

test("a falling player neither hits back nor attacks on a click", (t) => {
  for (const [retaliate, click] of [[true, false], [false, true]]) {
    const f = actor(t, [2148, 4385, 2]);
    // A light, so the maze's darkness is not what stops the attack ("You can't see to attack anything!"): a bruma
    // torch, which the mage's extinguishing spell (Mages.Contact) can't put out, so no line comes of it either.
    f.p.getInventory().adds(core.ItemIdentifiers.BRUMA_TORCH, 1);
    f.p.setAutoRetaliate(retaliate);
    const foe = core.NPC.create(794, new core.Location(2149, 4384, 2));
    core.World.getNpcs().add(foe);
    t.after(() => core.World.getNpcs().remove(foe));
    f.p.moveTo(new core.Location(2148, 4384, 2));
    f.p.needsPlacement = false;
    f.p.getCombat().attack(foe);
    const swings = { player: 0, foe: 0 };
    for (const [who, combat] of [["player", f.p.getCombat()], ["foe", foe.getCombat()]]) {
      const swing = combat.executeAttack.bind(combat);
      t.mock.method(combat, "executeAttack", (...args) => { swings[who]++; return swing(...args); });
    }
    const played = [];
    const perform = f.p.performAnimation.bind(f.p);
    let now = 0;
    t.mock.method(f.p, "performAnimation", (animation, ...rest) => { played.push([now, animation.getId()]); return perform(animation, ...rest); });
    for (let n = 1; n <= 11; n++) {
      now = n;
      foe.getCombat().attack(f.p);
      if (click) f.p.getCombat().attack(foe);
      core.World.process();
      f.p.process(); // the world's loop leaves out a hand-built player; players come last in its tick
      f.p.needsPlacement = false;
    }
    assert.deepEqual(at(f), [2404, 4256, 0]);
    assert.ok(swings.foe > 0, "attacked on the way");
    assert.equal(swings.player, 0, `retaliate ${retaliate}, click ${click}`);
    assert.deepEqual(texts(f), [TRIGGERED], "refused without a line");
    assert.ok(played.some(([n, id]) => n === 2 && id === 2311));
    assert.deepEqual(played.filter(([n, id]) => id === 65535 && n > 1 && n < 10), [], "the fall plays to the landing");
  }
});

test("every scarab symbol drops to the walkable tile below", (t) => {
  for (const [x, y] of [[2119, 4387], [2119, 4388], [2124, 4361], [2125, 4361], [2131, 4396], [2147, 4361], [2148, 4361], [2148, 4384]]) {
    const f = actor(t, [x, y, 2]);
    f.p.moveTo(new core.Location(2166, 4409, 2));
    f.p.moveTo(new core.Location(x, y, 2));
    ticks(f, 10);
    assert.deepEqual(at(f), [x + 256, y - 128, 0]);
    assert.equal(core.RegionManager.blocked(new core.Location(x + 256, y - 128, 0), null), false);
  }
});

test("leaving mid-fall (a teleport, a death) gives the screen, the minimap, the floor and the controls back", (t) => {
  for (const leave of [(f) => f.p.moveTo(new core.Location(2166, 4409, 2)), (f) => f.p.setHitpoints(0)]) {
    const f = actor(t, [2148, 4385, 2]);
    f.p.getInventory().adds(core.ItemIdentifiers.LIT_TORCH, 1);
    const log = fallLog(t, f);
    walk(f, 2148, 4384);
    arrive(f, 2148, 4384);
    ticks(f, 8);
    leave(f);
    ticks(f, 9);
    assert.notDeepEqual(at(f), [2404, 4256, 0], "never dropped to the cavern");
    assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.LIT_TORCH), 1);
    assert.equal(log.filter((e) => e[1] === "sendVarbit" && e[2] === 6719).at(-1)[3], 0);
    assert.equal(log.filter((e) => e[1] === "closeSubInterfaceMount").length, 1);
    assert.equal(log.filter((e) => e[1] === "sendObjectRemoval").length, 1);
    assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  }
});

test("leaving early in the fall doesn't leave the player's clicks held", (t) => {
  for (const [how, leave] of [["teleport", (f) => f.p.moveTo(new core.Location(2166, 4409, 2))], ["death", (f) => f.p.setHitpoints(0)]]) {
    const f = actor(t, [2148, 4385, 2]);
    f.p.moveTo(new core.Location(2148, 4384, 2));
    const turn = () => { f.p.needsPlacement = false; core.World.process(); f.p.process(); };
    for (let n = 1; n <= 3; n++) turn();
    assert.equal(f.p.getCombat().isAnimationStalled(), true, `${how}: held while falling`);
    leave(f);
    turn();
    if (how === "death") for (let n = 0; n < 12 && f.p.getHitpoints() <= 0; n++) turn();
    assert.ok(f.p.getHitpoints() > 0);
    assert.equal(f.p.getCombat().isAnimationStalled(), false, `${how}: free again`);
  }
});
