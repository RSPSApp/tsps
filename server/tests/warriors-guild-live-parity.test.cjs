// Run after `yarn build`: node --test tests/warriors-guild-live-parity.test.cjs
// The Warriors' Guild against live and the Wiki.
// - The animator's summoning follows rsprox recording 3276 (rev 234, four summons). The message box comes in two steps
//   without "Click here to continue". The sounds play on ticks 0-2, the player steps back 1-3 tiles at random on tick
//   1, and the animator animates on tick 2. The armour rises on the animator on tick 3, steps off with "I'm ALIVE!" on
//   tick 4 (the box closing) and attacks on tick 5, the player held until then. The step back's distance and the
//   animator's animation follow the 247 rev 242/243 summons counted in the review of RSPSApp/tsps#8120.
// - Animated armour never retreats: live stopped it on 24 August 2017, and the recording's four fights went to the end.
// - A failed shot put lands on the thrower's toe or hits the lane's Ref, who calls out overhead (Warriors' Guild rev
//   15435047, Transcript:Ref rev 15242058); either way it costs the energy and gives no XP.
// Real engine: every plugin loaded, real Players and NPCs, the plugins' own handlers and the real TaskManager.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");

let core;
let Guild;
let Animator;
let ShotPut;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  Guild = require("../plugins/areas/warriors-guild/Common.WarriorsGuild");
  Animator = require("../plugins/areas/warriors-guild/Animator.WarriorsGuild");
  ShotPut = require("../plugins/areas/warriors-guild/ShotPut.WarriorsGuild")._test;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 9840;
let tick = 0;
/** One game tick: the world's cycle moves on and the tasks run. */
function advance(ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    core.World.processCycle++;
    tick++;
    core.TaskManager.process();
  }
}

/** A real player whose packets of interest are recorded with the tick they went out on. */
function actor(t, x, y, z) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("wgparity" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, z));
  p.needsPlacement = false;
  const sent = { messages: [], chat: [], strings: [], sounds: [], hints: [], removals: [], projectiles: [], animations: [] };
  const sender = p.getPacketSender();
  const through = (name, record) => {
    const original = sender[name];
    t.mock.method(sender, name, function (...args) {
      record(...args);
      return original.apply(this, args);
    });
  };
  through("sendMessage", (text) => sent.messages.push(text));
  through("sendTypedMessage", (type, text) => sent.chat.push({ tick, text }));
  through("sendString", (text, uid) => sent.strings.push({ tick, text, uid }));
  through("sendSound", (id, volume, delay) => sent.sounds.push({ tick, id, delay }));
  through("sendEntityHint", (mobile) => sent.hints.push({ tick, mobile }));
  through("sendInterfaceRemoval", () => sent.removals.push(tick));
  through("sendProjectile", (start, end) => sent.projectiles.push({ tick, from: start.clone(), to: end.clone() }));
  const perform = p.performAnimation;
  t.mock.method(p, "performAnimation", function (animation) {
    sent.animations.push({ tick, id: animation.getId() });
    return perform.call(this, animation);
  });
  t.after(() => {
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
  });
  return { p, sent };
}

// --- The animator.

const ANIMATOR = { x: 2851, y: 3536, z: 0 };
const MESSAGE_BOX_TEXT = (229 << 16) | 3;
const MESSAGE_BOX_CONTINUE = (229 << 16) | 4;
const PLACED = "You place your armour on the platform where it disappears...";
const HUMS = "The animator hums; something appears to be working...";

/** The animator loc itself, with the animations it plays recorded by tick. */
function animatorObject(t) {
  core.RegionManager.loadMapFiles(ANIMATOR.x, ANIMATOR.y);
  const object = core.MapObjects.get(core.ObjectIdentifiers.MAGICAL_ANIMATOR, new core.Location(ANIMATOR.x, ANIMATOR.y, ANIMATOR.z), null);
  assert.ok(object, "the animator is on the map");
  const played = [];
  t.mock.method(object, "performAnimation", (animation) => played.push([tick, animation.getId()]));
  return { object, played };
}

/** Rolls the step back's distance: Guild.random(1, 3) with Math.random() at `roll`. */
function rollStepBack(t, roll) {
  return t.mock.method(Math, "random", () => roll);
}

function ownedNpcs(p) {
  return [...core.World.getAddNPCQueue(), ...core.World.getNpcs()].filter((npc) => npc && npc.getOwner?.() === p);
}

/** Registers the owner's armour as the world's add queue would, and takes it away after the test. */
function registerArmour(t, p) {
  const [armour] = ownedNpcs(p);
  const queue = core.World.getAddNPCQueue();
  if (queue.includes(armour)) queue.splice(queue.indexOf(armour), 1);
  if (!armour.isRegistered()) assert.equal(core.World.getNpcs().add(armour), true);
  t.after(() => {
    Animator._test.animated.delete(p);
    if (armour.isRegistered()) core.World.getNpcs().remove(armour);
  });
  return armour;
}

test("animating mithril armour plays out as live's: box, sounds, the step back, the animator, the rising, the first words, the attack", (t) => {
  const { p, sent } = actor(t, ANIMATOR.x, ANIMATOR.y + 1, ANIMATOR.z);
  const { object, played } = animatorObject(t);
  const I = core.ItemIdentifiers;
  [I.MITHRIL_FULL_HELM, I.MITHRIL_PLATEBODY, I.MITHRIL_PLATELEGS].forEach((id, slot) => p.getInventory().setItem(slot, new core.Item(id, 1)));
  tick = 0;
  Animator._test.useAnimator({ player: p, location: ANIMATOR, object });

  // Tick 0: the armour goes onto the platform.
  assert.deepEqual(sent.animations.map((a) => [a.tick, a.id]), [[0, 827]], "human_pickupfloor");
  assert.equal(p.getInventory().contains(I.MITHRIL_PLATEBODY), false, "the set is taken");
  assert.deepEqual(sent.sounds.map((s) => [s.tick, s.id, s.delay]), [[0, 2234, 10]], "equip_body, 10 cycles in");
  const box = (at) => sent.strings.filter((s) => s.tick === at && s.uid === MESSAGE_BOX_TEXT).map((s) => s.text);
  const continueText = (at) => sent.strings.filter((s) => s.tick === at && s.uid === MESSAGE_BOX_CONTINUE).map((s) => s.text);
  assert.deepEqual(box(0), [`${PLACED}<br> `]);
  assert.deepEqual(continueText(0), [""], "no Click here to continue");
  assert.deepEqual(sent.chat.map((c) => c.text), [`${PLACED}  `], "live's chat line ends in two spaces");
  assert.equal(p.getCombat().isAnimationStalled(), true, "the player is held");

  // Tick 1: the second line and a hum; the player steps back (two tiles on this roll), walking backwards facing the animator.
  const roll = rollStepBack(t, 0.5);
  advance();
  roll.mock.restore();
  assert.deepEqual(box(1), [`${PLACED}<br>${HUMS}`]);
  assert.deepEqual(continueText(1), [""]);
  assert.deepEqual(sent.chat.at(-1), { tick: 1, text: `${PLACED} ${HUMS}` });
  assert.deepEqual(sent.sounds.at(-1), { tick: 1, id: 1909, delay: 0 });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [ANIMATOR.x, ANIMATOR.y + 3], "two tiles back");
  const slide = p.getForceMovement();
  assert.ok(slide, "drawn sliding back");
  assert.deepEqual([slide.getStart().getX(), slide.getStart().getY()], [ANIMATOR.x, ANIMATOR.y + 1], "from where they stood");
  assert.deepEqual([slide.getEnd().getX(), slide.getEnd().getY()], [0, 2]);
  assert.deepEqual([slide.getSpeed(), slide.getReverseSpeed(), slide.getDirection(), slide.getAnimation()], [0, 60, 2, 820],
    "60 cycles, facing south, human_walk_b");
  assert.equal(ownedNpcs(p).length, 0, "nothing has risen yet");

  assert.deepEqual(played, [], "the animator is still");

  // Tick 2: another sound, and the animator animates.
  advance();
  assert.deepEqual(sent.sounds.at(-1), { tick: 2, id: 1904, delay: 0 });
  assert.deepEqual(played, [[2, 4161]], "warguild_arm_anim");
  assert.equal(ownedNpcs(p).length, 0);

  // Tick 3: the armour rises on the animator, hinted.
  advance();
  assert.equal(p.getForceMovement(), null, "the slide is over");
  const [armour] = ownedNpcs(p);
  assert.ok(armour, "risen");
  assert.equal(armour.getId(), core.NpcIdentifiers.ANIMATED_MITHRIL_ARMOUR);
  assert.deepEqual([armour.getLocation().getX(), armour.getLocation().getY()], [ANIMATOR.x, ANIMATOR.y], "on the animator");
  assert.equal(armour.getAnimation()?.getId(), 4166, "warguild_animate");
  assert.ok(!armour.getForcedChat(), "not a word yet");
  assert.deepEqual(sent.hints.map((h) => [h.tick, h.mobile]), [[3, armour]]);
  assert.deepEqual(sent.removals, [], "the box stays");
  registerArmour(t, p);

  // Tick 4: it steps off the animator, alive, and the box closes.
  advance();
  assert.deepEqual([armour.getLocation().getX(), armour.getLocation().getY()], [ANIMATOR.x, ANIMATOR.y + 1]);
  assert.equal(armour.getForcedChat(), "I'm ALIVE!");
  assert.deepEqual(sent.removals, [], "no blanket interface removal");
  assert.equal(p.getPacketSender().getChatboxGroupId(), -1);
  assert.equal(armour.getCombat().getTarget(), null, "not attacking yet");
  assert.equal(p.getCombat().isAnimationStalled(), true, "still held");

  // Tick 5: it attacks, and the player is free.
  advance();
  assert.equal(armour.getCombat().getTarget(), p);
  assert.equal(p.getCombat().isAnimationStalled(), false);
  assert.equal(p.isDelayed(), false);
  assert.deepEqual(played, [[2, 4161]], "the animator animates once");
});

test("the step back is 1, 2 or 3 tiles at random, and the slide ends where the player lands", (t) => {
  const I = core.ItemIdentifiers;
  for (const [roll, tiles] of [[0, 1], [0.5, 2], [0.99, 3]]) {
    const { p } = actor(t, ANIMATOR.x, ANIMATOR.y + 1, ANIMATOR.z);
    t.after(() => Animator._test.animated.delete(p));
    [I.BRONZE_FULL_HELM, I.BRONZE_PLATEBODY, I.BRONZE_PLATELEGS].forEach((id, slot) => p.getInventory().setItem(slot, new core.Item(id, 1)));
    Animator._test.useAnimator({ player: p, location: ANIMATOR });
    const mocked = rollStepBack(t, roll);
    advance();
    mocked.mock.restore();
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [ANIMATOR.x, ANIMATOR.y + 1 + tiles], `${tiles} back on a roll of ${roll}`);
    const slide = p.getForceMovement();
    assert.deepEqual([slide.getEnd().getX(), slide.getEnd().getY()], [0, tiles], "the slide is as long as the step");
    assert.equal(slide.getReverseSpeed(), 60, "over 60 cycles whatever the distance");
    core.TaskManager.cancelTasks(p);
  }
});

test("animated armour never retreats, even at 1 Hitpoint", (t) => {
  const ids = Animator.ANIMATED_ARMOUR_IDS();
  assert.equal(ids.length, 7, "bronze to rune");
  for (const id of ids) {
    const npc = new core.NPC(id, new core.Location(ANIMATOR.x, ANIMATOR.y, ANIMATOR.z));
    assert.equal(npc.getCurrentDefinition().doesRetreat(), false, `${npc.getCurrentDefinition().getName()} has no retreat`);
  }
  const { p } = actor(t, ANIMATOR.x, ANIMATOR.y + 1, ANIMATOR.z);
  const I = core.ItemIdentifiers;
  [I.RUNE_FULL_HELM, I.RUNE_PLATEBODY, I.RUNE_PLATELEGS].forEach((id, slot) => p.getInventory().setItem(slot, new core.Item(id, 1)));
  Animator._test.useAnimator({ player: p, location: ANIMATOR });
  advance(3);
  const armour = registerArmour(t, p);
  advance(2);
  assert.equal(armour.getCombat().getTarget(), p, "fighting");
  armour.setHitpoints(1);
  for (const [dx, dy] of [[0, 1], [0, 2], [1, 3]]) {
    p.setLocation(new core.Location(armour.getLocation().getX() + dx, armour.getLocation().getY() + dy, ANIMATOR.z));
    assert.equal(armour.getCombat().shouldRetreat(CombatFactory.getMethod(armour)), false, `no retreat with the owner ${dx},${dy} off`);
  }
  assert.equal(armour.getCombat().getTarget(), p, "still fighting");
});

// --- The shot put.

const LANE_18LB = 0;
const LANE_22LB = 1;
const REF_TILES = { 6073: [2867, 3556, 1], 6074: [2867, 3544, 1] };

function thrower(t, laneIndex, strength, energy) {
  const lane = ShotPut.lanes()[laneIndex];
  const f = actor(t, ...lane.at);
  const skills = f.p.getSkillManager();
  const { Skill, SkillManager } = core;
  skills.setMaxLevels(Skill.STRENGTH, strength, false).setExperience(Skill.STRENGTH, SkillManager.getExperienceForLevel(strength)).setCurrentLevels(Skill.STRENGTH, strength, false);
  f.p.setRunEnergy(energy);
  const damage = [];
  t.mock.method(Guild, "damage", (player, amount) => damage.push(amount));
  const grounded = [];
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item) => grounded.push(item.getId()));
  return { ...f, lane, damage, grounded };
}

/** The lane's Ref at his post, whatever the world has spawned; his overhead lines are recorded. */
function refOf(t, f) {
  let ref = Guild.npcNear(f.p, f.lane.ref);
  if (!ref) {
    ref = new core.NPC(f.lane.ref, new core.Location(...REF_TILES[f.lane.ref]));
    assert.equal(core.World.getNpcs().add(ref), true);
    t.after(() => { if (ref.isRegistered()) core.World.getNpcs().remove(ref); });
  }
  const said = [];
  const forceChat = ref.forceChat;
  t.mock.method(ref, "forceChat", function (text) {
    said.push({ tick, text });
    return forceChat.call(this, text);
  });
  return { ref, said };
}

const strengthXp = (p) => p.getSkillManager().getExperience(core.Skill.STRENGTH);
const tokens = (p) => Number(p.getAttribute("warriors-guild:tokens") ?? 0);

test("a failed throw can hit the lane's Ref, who calls out: no damage, no XP, no tokens, the energy spent", (t) => {
  const f = thrower(t, LANE_18LB, 99, 100);
  const { ref, said } = refOf(t, f);
  const xp = strengthXp(f.p);
  const style = ShotPut.STYLES[0]; // standing throw: X = 99 + 100 + 30 - 18 = 211, so 84% land
  t.mock.method(Math, "random", () => 0.9); // a fail, and the stray half
  tick = 0;
  ShotPut.throwShot(f.p, f.lane, style);
  advance(2);
  assert.ok(Math.abs(f.p.getRunEnergy() - (100 - 211 * 0.1)) < 1e-9, "X * 0.1 energy, as a landed throw costs");
  assert.equal(f.sent.projectiles.length, 1, "the shot flies");
  const shot = f.sent.projectiles[0];
  assert.deepEqual([shot.to.getX(), shot.to.getY()], [ref.getLocation().getX(), ref.getLocation().getY()], "at the Ref");
  assert.deepEqual(said, [], "still in the air");
  const flight = style.delay + f.p.getLocation().getDistance(ref.getLocation()) * 10;
  advance(Math.ceil(flight / 30));
  assert.deepEqual(said, [{ tick: tick, text: `Oi! Watch where you're throwing that ${f.p.getDisplayName()}!` }]);
  assert.deepEqual(f.damage, [], "the thrower's toes are spared");
  assert.ok(!f.sent.messages.includes("You fumble and drop the shot onto your toe. Ow!"));
  assert.equal(strengthXp(f.p), xp, "no XP");
  assert.equal(tokens(f.p), 0, "no tokens");
  assert.deepEqual(f.grounded, [], "no shot left on the floor");
});

test("a failed throw can drop on the thrower's toe instead: 1 damage, and the Ref says nothing", (t) => {
  const f = thrower(t, LANE_22LB, 50, 5);
  const { said } = refOf(t, f);
  const xp = strengthXp(f.p);
  // spin and throw: X = 50 + 5 + 10 - 22 = 43, so 17% land; 0.3 fails, and takes the toe half.
  t.mock.method(Math, "random", () => 0.3);
  tick = 0;
  ShotPut.throwShot(f.p, f.lane, ShotPut.STYLES[2]);
  advance(12);
  assert.deepEqual(f.damage, [1]);
  assert.ok(f.sent.messages.includes("You fumble and drop the shot onto your toe. Ow!"));
  assert.deepEqual(f.sent.projectiles, [], "nothing flies");
  assert.deepEqual(said, []);
  assert.equal(strengthXp(f.p), xp);
  assert.equal(tokens(f.p), 0);
  assert.ok(Math.abs(f.p.getRunEnergy() - (5 - 43 * 0.1)) < 1e-9, "the energy is spent all the same");
});

test("failures split evenly between the toe and the Ref, and with no Ref about every one is a toe", (t) => {
  const f = thrower(t, LANE_18LB, 99, 100);
  const style = ShotPut.STYLES[0];
  let roll = 0;
  t.mock.method(Math, "random", () => roll);
  roll = 0.49;
  assert.equal(ShotPut.fumble(f.p, f.lane, style), "toe", "no Ref yet: the toe");
  roll = 0.5;
  assert.equal(ShotPut.fumble(f.p, f.lane, style), "toe", "no Ref yet: the toe");
  refOf(t, f);
  roll = 0.49;
  assert.equal(ShotPut.fumble(f.p, f.lane, style), "toe");
  roll = 0.5;
  assert.equal(ShotPut.fumble(f.p, f.lane, style), "ref");
});

// --- The heavy doors.

const DOOR = { x: 2852, y: 3551, z: 1 };
const CREAKS = "The door creaks slowly open - you rush through before it closes behind you.";

/** A player west of a heavy door (15660 unless told otherwise) who pushes it. */
function pusher(t, objectId = core.ObjectIdentifiers.HEAVY_DOOR_3, at = DOOR) {
  core.RegionManager.loadMapFiles(at.x, at.y);
  const object = core.MapObjects.get(objectId, new core.Location(at.x, at.y, at.z), null);
  assert.ok(object, `door ${objectId} is on the map`);
  const { p, sent } = actor(t, at.x, at.y, at.z);
  p.getSkillManager().setMaxLevels(core.Skill.STRENGTH, 70);
  p.getSkillManager().setCurrentLevel(core.Skill.STRENGTH, 70, false);
  t.mock.method(Math, "random", () => 0);
  const xp = [];
  t.mock.method(p.getSkillManager(), "addExperiences", (skill, amount) => xp.push([tick, skill === core.Skill.STRENGTH, amount]));
  const push = () => ShotPut.pushHeavyDoor({ player: p, object, objectId, location: at });
  /** Ticks with the player's movement, so the step through the open door is taken. */
  const walk = (ticks) => {
    for (let i = 0; i < ticks; i++) { advance(1); p.getMovementQueue().process(); p.setNeedsPlacement(false); }
  };
  t.after(() => advance(4));
  return { p, sent, xp, push, walk };
}

test("the heavy door: the push and its sound, then a tick later the message, the door's sound, the XP and the step", (t) => {
  // rsprox_transcripts/226/1698.txt ticks 3659-3660, door 15660.
  const { p, sent, xp, push, walk } = pusher(t);
  const start = tick;
  push();
  assert.deepEqual(sent.messages, [], "no message on the push's own tick");
  assert.deepEqual(xp, [], "and no XP");
  assert.deepEqual(sent.animations, [{ tick: start, id: 2572 }]);
  assert.deepEqual(sent.sounds.map(({ id }) => id), [1927]);
  walk(1);
  assert.deepEqual(sent.messages, [CREAKS]);
  assert.deepEqual(sent.sounds.map(({ id }) => id), [1927, 1926]);
  assert.deepEqual(xp, [[start + 1, true, 1]]);
  walk(3);
  assert.equal(p.getLocation().getX(), DOOR.x + 1, "through the door");
});

test("the heavy door: a second click before the player is through is ignored, and the door works again after", (t) => {
  const { p, sent, xp, push, walk } = pusher(t);
  push();
  push();
  walk(4);
  assert.deepEqual(sent.messages, [CREAKS]);
  assert.equal(xp.length, 1);
  assert.equal(p.getLocation().getX(), DOOR.x + 1);
  push();
  walk(4);
  assert.equal(p.getLocation().getX(), DOOR.x, "and back out");
  assert.equal(xp.length, 2);
});

/** The wall locs on a tile of the shot put room's doorway: [id, rotation]. */
function walls(x, y) {
  return core.MapObjects.getObjectsAt(new core.Location(x, y, 1), null).filter((o) => o.getType() === 0).map((o) => [o.getId(), o.getFace()]);
}

test("the heavy doors: the leaf stands turned open while the player goes through, and shuts two ticks later, both ways", (t) => {
  // rsprox 226/1698 ticks 3660-3662, door 15660 (15658 mirrors it): inviswall on the doorway, the leaf inside.
  for (const [door, leaf, y, face] of [[15660, 15661, 3551, 3], [15658, 15659, 3552, 1]]) {
    const { p, push, walk } = pusher(t, door, { x: 2852, y, z: 1 });
    for (const to of [2853, 2852]) {
      push();
      assert.deepEqual(walls(2852, y), [[door, 2]], "shut during the push");
      walk(1);
      assert.deepEqual([walls(2852, y), walls(2853, y)], [[[38848, 2]], [[leaf, face]]], "open");
      assert.equal(p.getLocation().getX(), to, "and through on the same tick");
      walk(1);
      assert.deepEqual(walls(2853, y), [[leaf, face]], "still open a tick later");
      walk(1);
      assert.deepEqual([walls(2852, y), walls(2853, y)], [[[door, 2]], []], "shut again");
    }
  }
});

test("the heavy door: a player who can't move when it gives gets no XP and leaves it shut", (t) => {
  const { p, sent, xp, push, walk } = pusher(t);
  push();
  p.getMovementQueue().setBlockMovement(true);
  walk(2);
  assert.deepEqual([sent.messages, xp, walls(2852, 3551)], [[], [], [[15660, 2]]]);
  assert.equal(p.getLocation().getX(), DOOR.x);
});

test("the heavy door 15658 keeps push sequence 4188", (t) => {
  const { p, sent, push, walk } = pusher(t, core.ObjectIdentifiers.HEAVY_DOOR, { x: 2852, y: 3552, z: 1 });
  push();
  assert.deepEqual(sent.animations.map(({ id }) => id), [4188]);
  walk(4);
  assert.deepEqual(sent.messages, [CREAKS]);
  assert.equal(p.getLocation().getX(), 2853);
});

test("the heavy door: a push another system cancels does not keep the door shut", (t) => {
  const { p, sent, push, walk } = pusher(t);
  push();
  core.TaskManager.cancelTasks(p);
  walk(2);
  assert.equal(p.getLocation().getX(), DOOR.x);
  push();
  walk(4);
  assert.deepEqual(sent.messages, [CREAKS]);
  assert.equal(p.getLocation().getX(), DOOR.x + 1);
});

test("the heavy door: the step no longer happens once the player has left", (t) => {
  const { p, sent, xp, push, walk } = pusher(t);
  push();
  p.moveTo(new core.Location(3222, 3218, 0));
  walk(4);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3222, 3218]);
  assert.deepEqual(sent.messages, []);
  assert.deepEqual(xp, []);
});

// Normal world 513 e9407be0 t1893-1897, t1932. Interruptions below are local ownership checks.
const { OVERLAY_ATMOSPHERE_UID } = require("../plugins/world/AtmosphereOverlay");
const BUSY = 12393;
const METAL = 2251;
const LOST = "warriors-guild:lost-armour";

function startBlack(t) {
  const { p, sent } = actor(t, ANIMATOR.x, ANIMATOR.y + 1, 0);
  const out = p.getPacketSender();
  const I = core.ItemIdentifiers;
  const set = [I.BLACK_FULL_HELM, I.BLACK_PLATEBODY, I.BLACK_PLATELEGS];
  const start = () => {
    set.forEach((id, slot) => p.getInventory().setItem(slot, new core.Item(id, 1)));
    Animator._test.useAnimator({ player: p, location: ANIMATOR });
  };
  t.after(() => {
    Animator._test.animated.delete(p);
    for (const queue of [core.World.getAddNPCQueue(), core.World.getRemoveNPCQueue()]) {
      for (const npc of [...queue]) if (npc.getOwner?.() === p) queue.splice(queue.indexOf(npc), 1);
    }
    for (const npc of ownedNpcs(p)) if (npc.isRegistered()) core.World.getNpcs().remove(npc);
    assert.equal(ownedNpcs(p).length, 0);
  });
  start();
  return { p, out, set, start, sent };
}

test("black armour sets busy at placement, metal at rise and releases them independently", (t) => {
  const { p, out } = startBlack(t);
  const bits = () => [out.getVarbit(BUSY), out.getVarbit(METAL)];
  assert.deepEqual(bits(), [1, 0]);
  out.sendVarbit(2248, 6);
  advance(2);
  assert.deepEqual(bits(), [1, 0]);
  advance();
  assert.deepEqual(bits(), [1, 4]);
  const [npc] = ownedNpcs(p);
  assert.equal(npc.getId(), core.NpcIdentifiers.ANIMATED_BLACK_ARMOUR);
  advance();
  assert.deepEqual(bits(), [0, 4]);
  advance();
  PM.emitNpcDeath({ npc, player: p, npcId: npc.getId(), killer: p });
  assert.deepEqual(bits(), [0, 0]);
  assert.equal(out.getVarbit(2248), 6, "defender tier shares the backing varp");
  assert.equal(p.getAttribute(LOST), undefined);
});

for (const at of [0, 1, 2, 3, 4]) {
  test("a replacement statement survives the animator at +" + at + ", and the summon goes on", (t) => {
    const { p, out } = startBlack(t);
    advance(at);
    core.StatementDialogue.send(p, "Another action");
    const target = core.CacheDefinitions.getComponentId("chatbox:chatmodal");
    const replacement = out.getSubInterfaceAt(target);
    advance(6);
    assert.equal(out.getSubInterfaceAt(target), replacement);
    assert.equal(out.getVarbit(BUSY), 0);
    assert.equal(out.getVarbit(METAL), 4);
    assert.equal(p.getAttribute(LOST), undefined);
    assert.equal(ownedNpcs(p).length, 1);
  });
}

test("only queued replies from the held statement are consumed, including after retirement", (t) => {
  const { p, out } = startBlack(t);
  const target = core.CacheDefinitions.getComponentId("chatbox:chatmodal");
  const old = out.getSubInterfaceAt(target);
  core.StatementDialogue.send(p, "New statement");
  advance();
  for (const type of ["widget_action", "dialogue_continue"]) {
    for (const [groupId, clickedMount, expected] of [[229, old, true], [229, out.getSubInterfaceAt(target), false],
      [219, old, false], [161, old, false], [239, old, false]]) {
      const packet = { type, groupId, widgetId: type === "widget_action" ? 4 : (groupId << 16) | 4 };
      const input = { player: p, clickedMount, packet, handled: false };
      PM.emitCustomEvent("player:input", input);
      assert.equal(input.handled, expected, type + " " + groupId);
    }
  }
});

for (const [reason, interrupt] of [
  ["same-tile teleport", p => p.moveTo(p.getLocation().clone())],
  ["movement", p => p.setLocation(new core.Location(2853, 3537, 0))],
  ["forced movement replaced and cleared", p => { p.setForceMovement(p.getForceMovement()); p.setForceMovement(null); }],
  ["death", (p, t) => t.mock.method(p, "isDyingReturn", () => true)],
  ["world exit", (p, t) => t.mock.method(p, "isLeavingWorld", () => true)],
  ["logout", p => PM.emitPlayerLogout({ player: p, username: p.getUsername() })],
]) {
  test(reason + " during the backwards step leaves one set with Shanomi", (t) => {
    const { p, set, out } = startBlack(t);
    advance();
    interrupt(p, t);
    advance(6);
    assert.equal(Animator._test.animated.has(p), false);
    assert.deepEqual(p.getAttribute(LOST), [set]);
    assert.equal(ownedNpcs(p).length, 0);
    assert.equal(out.getVarbit(BUSY), 0);
  });
}

for (const [reason, meanwhile] of [
  ["new overlay", p => p.getPacketSender().mountSubInterface(OVERLAY_ATMOSPHERE_UID, 115, 1)],
  ["new animation", p => p.performAnimation(new core.Animation(827), true)],
  ["block and unblock", p => { p.getMovementQueue().setBlockMovement(true); p.getMovementQueue().setBlockMovement(false); }],
  ["Play redraw", p => {
    p.getPacketSender().forgetClosedSubInterfaces();
    p.getDialogueManager().refreshCurrent();
    PM.emitCustomEvent("gameframe:ready", { player: p });
  }],
]) {
  test(reason + " during the backwards step leaves the summon going", (t) => {
    const { p, out } = startBlack(t);
    advance();
    meanwhile(p);
    advance(6);
    assert.equal(Animator._test.animated.has(p), true);
    assert.equal(p.getAttribute(LOST), undefined);
    assert.equal(ownedNpcs(p).length, 1);
    assert.equal(out.getVarbit(BUSY), 0);
  });
}

test("a new busy write, hint and overlay survive the end of the summon and a logout", (t) => {
  const { p, out } = startBlack(t);
  advance(3);
  out.sendVarbit(BUSY, 1);
  out.sendPlayerHint(p);
  const hint = out.getHintArrowGeneration();
  const overlay = out.mountSubInterface(OVERLAY_ATMOSPHERE_UID, 115, 1);
  advance(5);
  assert.equal(out.getVarbit(BUSY), 1);
  assert.equal(out.getHintArrowGeneration(), hint);
  assert.equal(out.getSubInterfaceAt(overlay.targetUid), overlay);
  assert.equal(ownedNpcs(p).length, 1);
  // Other plugins clear hints on world exit. Check this handler's own writes in isolation.
  Animator._test.logoutArmour({ player: p });
  assert.equal(out.getVarbit(BUSY), 1);
  assert.equal(out.getHintArrowGeneration(), hint);
});

test("busy ownership changes even when its value stays one", (t) => {
  const { p, out } = startBlack(t);
  out.sendVarbit(BUSY, 1);
  advance(6);
  assert.equal(p.getAttribute(LOST), undefined);
  assert.equal(out.getVarbit(BUSY), 1);
  assert.equal(ownedNpcs(p).length, 1);
});

test("a new hint before rise is neither displaced nor cleared on logout", (t) => {
  const { p, out } = startBlack(t);
  out.sendPlayerHint(p);
  const hint = out.getHintArrowGeneration();
  advance(3);
  assert.equal(ownedNpcs(p).length, 1);
  assert.equal(out.getHintArrowGeneration(), hint, "rise leaves the new arrow alone");
  // Other plugins clear hints on world exit. Check this handler's own writes in isolation.
  Animator._test.logoutArmour({ player: p });
  advance(3);
  assert.equal(out.getHintArrowGeneration(), hint);
  assert.equal(out.getVarbit(METAL), 0);
});

for (const immediate of [false, true]) {
  test("an amount prompt keeps its reply over the animator, immediate=" + immediate, (t) => {
    const { p, out } = startBlack(t);
    const action = { execute() {} };
    p.setEnteredAmountAction(action);
    out.sendEnterAmountPrompt("Amount?");
    if (!immediate) advance();
    const input = { player: p, packet: { type: "dialogue_amount", amount: 1 }, clickedAmount: action, handled: false };
    PM.emitCustomEvent("player:input", input);
    assert.equal(input.handled, false);
    assert.equal(p.getEnteredAmountAction(), action);
    p.setEnteredAmountAction(null);
    advance(6);
    assert.equal(p.getAttribute(LOST), undefined);
    assert.equal(ownedNpcs(p).length, 1);
  });
}

test("the 500th tick including rise returns the set once and preserves a newer hint", (t) => {
  const { p, out, set } = startBlack(t);
  advance(3);
  out.sendPlayerHint(p);
  const hint = out.getHintArrowGeneration();
  advance(498);
  assert.equal(ownedNpcs(p).length, 1);
  assert.equal(out.getVarbit(METAL), 4);
  advance();
  assert.equal(ownedNpcs(p).length, 0);
  assert.equal(out.getVarbit(METAL), 0);
  assert.equal(out.getHintArrowGeneration(), hint);
  PM.emitPlayerLogout({ player: p, username: p.getUsername() });
  assert.deepEqual(p.getAttribute(LOST), [set]);
});

test("armour whose owner's tasks another system cancels still goes to Shanomi after its five minutes", (t) => {
  const { p, set } = startBlack(t);
  advance(6);
  core.TaskManager.cancelTasks(p);
  advance(500);
  assert.equal(ownedNpcs(p).length, 0);
  assert.deepEqual(p.getAttribute(LOST), [set]);
});
