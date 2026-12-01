// Run after a build: node --test --test-concurrency=1 tests/sins-slepe.test.cjs
//
// Sins of the Father, stages 0 to 36: Carl's barrel cutscene, the instanced follow with its
// look-backs and failure, the eavesdrop, the Kroy fight, tables and gate, the Haunted Woods
// meeting and departure, and the Bloody Bracer. Real Player, plugins, cache and map
// (quest-capture-harness); tiles and tick offsets are those of RSProx captures 102, 1637, local
// 100913, 101499 and 1140 (source tiles; the scenes run in copies of them).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PREREQUISITES = ["priest_in_peril", "in_search_of_the_myreque", "in_aid_of_the_myreque",
  "darkness_of_hallowvale", "vampyre_slayer", "taste_of_hope"];
const BARREL = [3749, 3291, 0];
const BY_BARREL = [3750, 3291, 0];

let core;

before(async () => {
  h.key = "sins_of_the_father";
  await h.setup([[3750, 3291], [3750, 3320], [3710, 3320], [3728, 9752], [3728, 9760], [3547, 3516], [3526, 3496], [3728, 3302]]);
  core = h.core;
});
after(() => h.teardown());

function actor(t, options) {
  const f = h.actor(t, { done: PREREQUISITES, at: BY_BARREL, ...options });
  const sender = f.player.getPacketSender();
  for (const name of ["sendSong", "sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      f.calls.push({ tick: f.tick, name, args });
      return original(...args);
    };
  }
  return f;
}

/** The player's scene actors (A Taste of Hope keeps its own Vertida and Kael). */
const owned = (f, id) => [...core.World.getNpcs()].filter((npc) => npc && npc.getOwner?.() === f.player
  && (id === undefined ? ![8220, 8230].includes(npc.getId()) : npc.getId() === id));
const one = (f, id) => owned(f, id)[0];
const area = (f) => (typeof f.player.getArea()?.toSource === "function" ? f.player.getArea() : null);
const xyz = (location) => [location.getX(), location.getY(), location.getZ()];
/** Where a mobile stands, as the capture's source tile. */
const where = (f, mobile = f.player) => xyz(area(f)?.contains(mobile.getLocation())
  ? area(f).toSource(mobile.getLocation()) : mobile.getLocation());
const at = (f, [x, y, z]) => (area(f) ? area(f).sourceTile(x, y, z) : new core.Location(x, y, z));
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const cinematic = (f) => varbit(f, 542) === 1;
const songs = (f) => f.calls.filter((call) => call.name === "sendSong").map((call) => call.args[0]);
const said = (f) => f.messages.map((message) => message.text);
const line = (f) => h.shown(f)?.text ?? "";
const camera = (f, x, y) => {
  const call = f.calls.findLast((entry) => {
    if (entry.name !== "sendCameraMoveTo") return false;
    const source = area(f) ? area(f).toSource(new core.Location(entry.args[0], entry.args[1], 0)) : null;
    return source ? source.getX() === x && source.getY() === y : entry.args[0] === x && entry.args[1] === y;
  });
  return call?.tick;
};

/** The player's actors move and fight, and their update flags clear, as World.process has them. */
function moveActors(f) {
  for (const npc of owned(f)) {
    npc.process();
    npc.setNeedsPlacement(false);
    npc.getUpdateFlag().reset();
  }
}

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    moveActors(f);
  }
}

function until(f, done, limit = 60, what = "condition") {
  for (let i = 0; i < limit; i++) {
    if (done()) return i;
    tick(f);
  }
  assert.fail(`${what} never happened; at ${where(f)}, chat ${JSON.stringify(h.shown(f))}, said ${JSON.stringify(f.said.slice(-4))}`);
}

async function next(f) {
  await h.continueLine(f);
  moveActors(f);
}

/** Continues (and waits through scenes) until a line matches; it is left on screen. */
async function readTo(f, pattern, picks = [], limit = 300) {
  for (let i = 0; i < limit; i++) {
    const shown = h.shown(f);
    if (shown && pattern.test(shown.text)) return;
    if (!shown) tick(f);
    else if (shown.who === "menu") await h.choose(f, picks.shift());
    else await next(f);
  }
  assert.fail(`never said ${pattern}; ${JSON.stringify(f.said.slice(-6))}`);
}

async function click(f, id, [x, y, z], clickType = 1) {
  const tile = at(f, [x, y, z]);
  await h.dispatch(f, { type: "object_option", id, x: tile.getX(), y: tile.getY(), clickType });
}

/** Inspect the barrel at stage 8 and read on to the follow. */
async function intoFollow(t) {
  const f = actor(t, { stage: 8 });
  h.ticks(f, 2);
  await click(f, 37980, BARREL);
  until(f, () => h.shown(f), 10, "the barrel");
  await readTo(f, /Alright then Carl/);
  await next(f);
  until(f, () => area(f) && !cinematic(f) && one(f, 9558), 12, "the follow");
  return f;
}

/** Where the player of capture 1637 hid at each of Carl's look-backs, by where he stood. */
const HIDING_PLACES = {
  "3748,3318": [3751, 3315], "3734,3328": [3740, 3324], "3714,3328": [3718, 3325], "3702,3319": [3700, 3323],
  "3722,3317": [3719, 3312],
};

/** Follows three tiles off, and takes the captured hiding place while he looks back. */
function hideFrom(f, carl) {
  const [x, y] = where(f, carl);
  const [px, py] = HIDING_PLACES[`${x},${y}`] ?? [x + 3, y];
  f.player.moveTo(at(f, [px, py, 0]));
}

test("the barrel waits for Carl: nothing to inspect before stage 8", async (t) => {
  const f = actor(t, { stage: 6 });
  h.ticks(f, 2);
  await click(f, 39515, BARREL);
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 6);
});

test("the barrel cutscene plays in a copy of the street with Carl and the patrons, then the follow", async (t) => {
  const f = actor(t, { stage: 8 });
  h.ticks(f, 2);
  await click(f, 37980, BARREL);
  until(f, () => h.shown(f), 10, "the barrel");
  assert.match(line(f), /barrel is almost empty/);
  await next(f);
  assert.equal(h.stage(f), 10, "set on the mesbox");
  assert.match(line(f), /Looks like Carl is pretty much out/);
  await next(f);
  const start = f.tick - 1;
  tick(f, 3);
  assert.equal(cinematic(f), true, "cutscene state at +2");
  assert.ok(songs(f).includes(561), "Conspiracy");
  until(f, () => one(f, 9557), 3, "Carl");
  assert.deepEqual(where(f), [3759, 3307, 0]);
  assert.deepEqual(where(f, one(f, 9557)), [3750, 3296, 0]);
  assert.deepEqual([9764, 9765, 9766].map((id) => owned(f, id).length), [1, 1, 1]);
  until(f, () => h.shown(f), 20, "Carl's line");
  assert.equal(line(f), "Huh. Looks like we're all out of Bloody Bracer again.");
  assert.equal(h.shown(f).npcId, 9557);
  assert.ok(Math.abs(f.tick - start - 15) <= 1, `line at +${f.tick - start}`);
  assert.deepEqual(where(f, one(f, 9557)), [3750, 3291, 0], "he walked out to the barrel");
  // The held player is 16 tiles from the barrel: the client only has Carl if the cutscene sees further.
  const away = Math.max(Math.abs(3759 - 3750), Math.abs(3307 - 3291));
  assert.ok(f.player.getNpcViewDistance() >= away, `sees ${f.player.getNpcViewDistance()}, Carl is ${away} off`);

  await next(f);
  const set = f.tick - 1;
  until(f, () => h.shown(f), 30, "the player's line");
  assert.match(line(f), /Alright then Carl/);
  assert.equal(h.stage(f), 12, "set as the line opens");
  assert.ok(Math.abs(f.tick - set - 26) <= 1, `line at +${f.tick - set}`);
  assert.deepEqual(where(f), [3755, 3307, 0], "the player walked west");

  await next(f);
  until(f, () => one(f, 9558), 6, "the follow copy");
  assert.deepEqual(where(f), [3754, 3307, 0]);
  tick(f, 3);
  assert.equal(cinematic(f), false, "play is given back");
  assert.equal(f.player.getNpcViewDistance(), 15, "the usual view again");
  assert.equal(varbit(f, 6719), 0, "minimap on");
  assert.equal(h.shown(f), null);
  for (const id of [9508, 8287, 9771, 9490, 9769, 9770, 8288, 9772, 9777, 9784]) assert.ok(one(f, id), `street NPC ${id}`);
  assert.equal(owned(f, 3483).length, 6);
});

test("a talk shut during the barrel cutscene gives the player back beside the barrel", async (t) => {
  const f = actor(t, { stage: 8 });
  h.ticks(f, 2);
  await click(f, 37980, BARREL);
  until(f, () => h.shown(f), 10, "the barrel");
  await next(f);
  await next(f);
  until(f, () => one(f, 9557), 8, "Carl");
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  tick(f, 12);
  assert.deepEqual(where(f), BY_BARREL);
  assert.equal(cinematic(f), false);
  assert.equal(owned(f).length, 0);
  await click(f, 37980, BARREL);
  until(f, () => h.shown(f), 10, "the barrel again");
});

test("falling behind goes back to the barrel at stage 12, and inspecting it starts the follow again", async (t) => {
  const f = await intoFollow(t);
  f.player.moveTo(at(f, [3750, 3285, 0]));
  tick(f, 3);
  const failed = f.messages.find((message) => message.text === "You failed to stay close enough to Carl.");
  assert.ok(failed, JSON.stringify(said(f)));
  until(f, () => !area(f), 5, "the way back");
  assert.deepEqual(where(f), BY_BARREL);
  assert.ok(f.tick - failed.tick <= 4, "back at +3");
  assert.equal(h.stage(f), 12, "no stage change");
  tick(f, 3);
  assert.ok(songs(f).includes(557));
  assert.equal(f.messages.filter((message) => message.text === failed.text).length, 2, "the box comes back after the fade");
  assert.equal(varbit(f, 6719), 0);
  assert.equal(owned(f).length, 0);

  await next(f);
  const before = f.said.length;
  await click(f, 37980, BARREL);
  until(f, () => one(f, 9558), 8, "the new follow");
  assert.deepEqual(where(f), [3754, 3307, 0]);
  tick(f, 3);
  assert.equal(cinematic(f), false);
  assert.equal(f.said.length, before, "no talk and no cutscene");
});

test("Carl's look-backs warn at +3, turn at +7 and move on at +15; he sees only once turned", async (t) => {
  const f = await intoFollow(t);
  const carl = one(f, 9558);
  const warned = [];
  const animate = carl.performAnimation.bind(carl);
  carl.performAnimation = (animation) => {
    if (animation.getId() === 857) warned.push(f.tick);
    return animate(animation);
  };
  until(f, () => {
    hideFrom(f, carl);
    return where(f, carl).join() === "3748,3318,0";
  }, 40, "the first look-back");
  const arrived = f.tick;
  // In his view the moment before he turns: not caught yet.
  f.player.moveTo(at(f, [3748, 3314, 0]));
  tick(f, 6);
  assert.ok(one(f, 9558), "he has not turned");
  assert.deepEqual(warned, [arrived + 3]);
  f.player.moveTo(at(f, [3748, 3322, 0]));
  until(f, () => where(f, carl).join() !== "3748,3318,0", 12, "his next step");
  assert.equal(f.tick, arrived + 15);
});

test("seen at a look-back: Carl shouts and the player is put back beside the barrel", async (t) => {
  const f = await intoFollow(t);
  const carl = one(f, 9558);
  until(f, () => {
    hideFrom(f, carl);
    return where(f, carl).join() === "3748,3318,0";
  }, 40, "the first look-back");
  const arrived = f.tick;
  f.player.moveTo(at(f, [3748, 3314, 0])); // straight down the street he came up
  until(f, () => said(f).includes("You failed to stay hidden from Carl."), 12, "being seen");
  assert.ok(f.tick - arrived >= 7, `only after he turns (+${f.tick - arrived})`);
  // MSG(116) is "name|line" (captures 100913 and 101499).
  assert.ok(said(f).includes("Carl|Hey! I see you there!"), JSON.stringify(said(f).slice(-4)));
  until(f, () => !area(f), 5, "the way back");
  assert.deepEqual(where(f), BY_BARREL);
  assert.equal(h.stage(f), 12);
});

test("followed to the church: the eavesdrop, Kroy, his tables and the gate", async (t) => {
  const f = await intoFollow(t);
  const carl = one(f, 9558);
  until(f, () => {
    if (!carl.isRegistered() || h.shown(f)) return true;
    hideFrom(f, carl);
    return where(f, carl).join() === "3728,3302,0";
  }, 400, "the church");
  until(f, () => cinematic(f), 4, "the entry shot");
  const entry = f.tick;
  assert.deepEqual(where(f), [3728, 3307, 0]);
  assert.equal(camera(f, 3728, 3300), entry);
  until(f, () => h.shown(f), 12, "the first line");
  assert.match(line(f), /^The dungeon Carl\?/);
  assert.ok(Math.abs(f.tick - entry - 8) <= 1, `line at +${f.tick - entry}`);
  assert.deepEqual(where(f), [3728, 3303, 0]);
  assert.equal(owned(f, 9558).length, 0, "Carl has gone down");
  assert.equal(h.stage(f), 12);

  await next(f);
  assert.equal(h.stage(f), 14);
  until(f, () => one(f, 9559), 6, "the dungeon copy");
  assert.deepEqual(where(f), [3731, 9747, 1]);
  assert.deepEqual(where(f, one(f, 9559)), [3729, 9759, 1]);
  assert.deepEqual(where(f, one(f, 9557)), [3728, 9745, 1]);
  until(f, () => h.shown(f), 20, "Kroy");
  assert.equal(line(f), "Carl? What do you want?");
  assert.equal(h.shown(f).npcId, 9559);
  assert.deepEqual(where(f, one(f, 9557)), [3728, 9756, 1], "Carl walked up to him");

  await readTo(f, /^Fine\.$/);
  await next(f);
  const fine = f.tick - 1;
  until(f, () => one(f, 9566), 14, "Vanstrom");
  assert.deepEqual(where(f, one(f, 9561)), [3728, 9769, 1]);
  until(f, () => h.shown(f), 20, "Vanstrom's line");
  assert.match(line(f), /^Alright then, Damien\./);
  assert.ok(Math.abs(f.tick - fine - 24) <= 1);
  assert.deepEqual(where(f, one(f, 9561)), [3729, 9762, 1]);
  assert.deepEqual(where(f, one(f, 9566)), [3727, 9762, 1]);
  assert.equal(owned(f, 9557).length, 0);

  await readTo(f, /require my attention\.$/);
  await next(f);
  until(f, () => h.shown(f), 30, "Kroy again");
  assert.match(line(f), /^How much did you hear/);
  assert.deepEqual(where(f), [3728, 9756, 1], "the player walked into the lab");
  assert.equal(owned(f, 9566).length + owned(f, 9561).length, 0);

  await readTo(f, /^Yes\.\.\. We shall\.\.\./);
  await next(f);
  const attack = f.tick - 1;
  assert.ok(songs(f).includes(563), "Bait");
  tick(f, 1);
  assert.ok(one(f, 9560), "he transforms");
  const kroy = one(f, 9560);
  const attacks = [];
  const animate = kroy.performAnimation.bind(kroy);
  kroy.performAnimation = (animation) => {
    attacks.push({ tick: f.tick, id: animation.getId() });
    return animate(animation);
  };
  until(f, () => h.stage(f) === 16, 4, "the fight");
  assert.ok(f.tick - attack <= 4);
  assert.equal(cinematic(f), false);
  assert.equal(h.shown(f), null);
  until(f, () => attacks.length > 0, 4, "his first attack");
  assert.equal(attacks[0].id, 711, "he opens with magic from two tiles");

  // The ninth attack is the vial: standing still, it weakens; it wears off 22 ticks later.
  const alive = () => {
    f.player.setHitpoints(99);
    return said(f).some((text) => text.includes("strange potion weakens you"));
  };
  until(f, alive, 60, "the vial");
  assert.equal(attacks.filter((entry) => [711, 1264, 385].includes(entry.id))[8].id, 385);
  const weakened = f.tick;
  until(f, () => {
    f.player.setHitpoints(99);
    return said(f).some((text) => text.includes("effects of the potion wear off"));
  }, 26, "wearing off");
  assert.ok(Math.abs(f.tick - weakened - 22) <= 1);

  kroy.getCombat().addDamage(f.player, 10);
  kroy.setHitpoints(0);
  kroy.appendDeath();
  until(f, () => h.stage(f) === 18, 6, "his death");
  assert.ok(songs(f).includes(664));
  assert.deepEqual([varbit(f, 10353), varbit(f, 10354)], [1, 1]);
  await readTo(f, /destroy his lab/);
  await next(f);

  const messages = f.messages.length;
  await click(f, 39516, [3729, 9760, 1]);
  until(f, () => varbit(f, 10353) === 2, 12, "the first table");
  assert.equal(f.animations.findLast((entry) => entry.id === 422)?.tick, f.tick - 1, "anim, then the table a tick later");
  assert.equal(h.stage(f), 18);
  await click(f, 39517, [3725, 9759, 1]);
  until(f, () => h.stage(f) === 20, 12, "both tables");
  assert.equal(varbit(f, 10354), 2);
  assert.match(line(f), /stop anyone from continuing Kroy's work/);
  assert.ok(!f.messages.slice(messages).some((message) => /smash|destroy the two/i.test(message.text)));
  await next(f);

  await click(f, 37993, [3728, 9752, 1]);
  until(f, () => !area(f), 20, "the way out");
  assert.deepEqual(where(f), [3728, 3302, 0]);
  tick(f, 3);
  assert.ok(songs(f).includes(557));
  assert.equal(varbit(f, 6719), 0);
  assert.equal(owned(f).length, 0);
});

test("the church stairs bring a player back to the fight, or to the tables once he is dead", async (t) => {
  for (const [stage, fighting] of [[16, true], [18, false]]) {
    const f = actor(t, { stage, at: [3728, 3302, 0] });
    h.ticks(f, 2);
    const request = { player: f.player, objectId: 32637, clickType: 1, object: { getId: () => 32637, getLocation: () => new core.Location(3727, 3300, 0) }, handled: false };
    h.PM.emitCustomEvent("ladders:climb", request);
    assert.equal(request.handled, true);
    tick(f, 4);
    assert.deepEqual(where(f), [3728, 9756, 1], `stage ${stage}`);
    assert.equal(owned(f, 9560).length, fighting ? 1 : 0);
    assert.equal(owned(f, 9559).length, 0, "no eavesdrop again");
    assert.equal(h.shown(f), null);
    assert.equal(cinematic(f), false);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual(where(f), [3728, 3302, 0], "a logout is saved above the dungeon");
  }
});

test("before Carl has been followed to the church the stairs say and start nothing", (t) => {
  const f = actor(t, { stage: 12, at: [3728, 3302, 0] });
  const request = { player: f.player, objectId: 32637, clickType: 1, object: { getId: () => 32637, getLocation: () => new core.Location(3727, 3300, 0) }, handled: false };
  h.PM.emitCustomEvent("ladders:climb", request);
  tick(f, 3);
  assert.equal(h.shown(f), null);
  assert.ok(!said(f).some((text) => /follow Carl/i.test(text)));
  assert.equal(area(f), null, "no eavesdrop copy");
});

test("Kroy uses the style the player is not praying against", (t) => {
  const f = actor(t, { stage: 16, at: [3728, 9756, 1] });
  const kroy = h.spawn(f, 9560, [3728, 9757, 1]);
  const method = core.CombatFactory.getMethod(kroy);
  const prayers = f.player.getPrayerActive();
  const used = [];
  const animate = kroy.performAnimation.bind(kroy);
  kroy.performAnimation = (animation) => {
    used.push(animation.getId());
    return animate(animation);
  };
  prayers[core.PrayerHandler.PROTECT_FROM_MAGIC] = true;
  method.start(kroy, f.player);
  assert.equal(method.type(), core.CombatType.MELEE);
  method.finished(kroy, f.player);
  prayers[core.PrayerHandler.PROTECT_FROM_MAGIC] = false;
  prayers[core.PrayerHandler.PROTECT_FROM_MELEE] = true;
  method.start(kroy, f.player);
  assert.equal(method.type(), core.CombatType.MAGIC);
  assert.deepEqual(used, [1264, 711]);
  const [hit] = method.hits(kroy, f.player);
  assert.ok(hit.getTotalDamage() <= 15);
});

test("the Haunted Woods meeting plays in a copy with its cast, and the two depart over a fade", async (t) => {
  const f = actor(t, { stage: 28, at: [3547, 3516, 0] });
  const ivan = h.spawn(f, 1035, [3548, 3516, 0]);
  h.ticks(f, 2);
  await h.talk(f, ivan);
  await readTo(f, /^Yes\. We've been investigating something together/);
  assert.equal(h.stage(f), 30);
  assert.equal(area(f), null, "the opening lines are on the real map");
  assert.equal(f.calls.filter((call) => call.name === "sendCameraMoveTo").length, 0, "no camera from the click");
  await next(f);
  const arrived = f.tick - 1;
  until(f, () => h.shown(f), 14, "Veliaf!");
  assert.equal(line(f), "Veliaf!");
  assert.ok(Math.abs(f.tick - arrived - 10) <= 1);
  assert.deepEqual(where(f), [3549, 3517, 0]);
  assert.equal(h.shown(f).npcId, 9533);
  assert.deepEqual(where(f, one(f, 9524)), [3548, 3518, 0], "Veliaf walked up");
  assert.deepEqual(where(f, one(f, 9533)), [3548, 3516, 0]);
  assert.deepEqual(where(f, one(f, 9561)), [3536, 3496, 0]);
  assert.ok(one(f, 9586) && one(f, 9587));
  assert.equal(cinematic(f), true);
  assert.ok(songs(f).includes(676));
  assert.ok(camera(f, 3541, 3514) !== undefined);

  await readTo(f, /^Wait! Look!/);
  await next(f);
  until(f, () => h.shown(f), 16, "Damien");
  assert.equal(line(f), "You're late.");
  assert.deepEqual([9583, 9584, 9585].map((id) => where(f, one(f, id))), [[3533, 3496, 0], [3533, 3497, 0], [3533, 3495, 0]]);
  assert.deepEqual([9580, 9581, 9582].map((id) => where(f, one(f, id))), [[3532, 3496, 0], [3532, 3498, 0], [3532, 3494, 0]]);
  await next(f);
  assert.equal(h.shown(f).npcId, 9580, "the first werewolf's head");
  await next(f);
  assert.equal(h.shown(f).npcId, 9581);

  await readTo(f, /^So it's as we suspected/);
  assert.deepEqual(where(f, one(f, 9580)), [3524, 3496, 0], "the werewolves left");

  await readTo(f, /^Hang on\.\.\. Do you two hear something\?/);
  await next(f);
  const appears = f.tick - 1;
  until(f, () => h.shown(f), 26, "Vanescula");
  assert.match(line(f), /^Go on then!/);
  assert.ok(Math.abs(f.tick - appears - 20) <= 1);
  assert.ok(songs(f).includes(562));
  assert.deepEqual(where(f, one(f, 9576)), [3547, 3520, 0]);
  assert.deepEqual(where(f, one(f, 9524)), [3547, 3516, 0], "thrown back");

  await readTo(f, /^No\.\.\. I'm here to talk/);
  await next(f);
  until(f, () => h.shown(f), 10, "her human form");
  assert.equal(line(f), "So... Let's talk.");
  assert.equal(h.shown(f).npcId, 9575);

  await readTo(f, /^Excellent, glad we understand one another/);
  assert.equal(h.stage(f), 32);
  await next(f);
  until(f, () => h.shown(f), 12, "back on the real map");
  assert.equal(line(f), "This isn't good.");
  assert.equal(area(f), null);
  assert.deepEqual(where(f), [3548, 3517, 0]);
  assert.equal(cinematic(f), false);
  assert.equal(owned(f).length, 0);
  assert.ok(songs(f).includes(288));

  const departure = () => f.messages.filter((message) => message.text === "Ivan and Veliaf depart, leaving you alone in the woods.");
  await readTo(f, /^I will see you both at the boathouse/);
  await next(f);
  const departed = departure();
  assert.equal(departed.length, 1);
  assert.equal(h.stage(f), 32);
  until(f, () => h.stage(f) === 34, 5, "their leaving");
  assert.ok(Math.abs(f.tick - departed[0].tick - 3) <= 1);
  tick(f, 2);
  assert.equal(varbit(f, 6719), 0);
  assert.equal(departure().length, 2, "the box comes back");
  assert.match(line(f), /depart, leaving you alone/);
});

test("a meeting shut half way gives the player back, and Ivan starts it again", async (t) => {
  const f = actor(t, { stage: 28, at: [3547, 3516, 0] });
  const ivan = h.spawn(f, 1035, [3548, 3516, 0]);
  h.ticks(f, 2);
  await h.talk(f, ivan);
  await readTo(f, /^Wait! Look!/);
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  tick(f, 12);
  assert.deepEqual(where(f), [3548, 3517, 0]);
  assert.equal(area(f), null);
  assert.equal(cinematic(f), false);
  assert.equal(owned(f).length, 0);
  assert.equal(h.stage(f), 30);
  await h.talk(f, ivan);
  assert.ok(h.shown(f));
});

test("a Bloody Bracer costs 99 coins, if the player has them", async (t) => {
  const buy = async (coins) => {
    const f = actor(t, { stage: 6, at: [3750, 3295, 0] });
    if (coins) f.player.getInventory().add(new core.Item(995, coins), false);
    const carl = h.spawn(f, 9823, [3750, 3296, 0]);
    h.ticks(f, 2);
    const lines = await h.converse(f, () => h.talk(f, carl), ["Alright, one Bloody Bracer, if that's all you have."]);
    return [f.player.getInventory().getAmount(995), f.player.getInventory().getAmount(22430), lines.join("\n")];
  };
  const [coins, bracers, lines] = await buy(100);
  assert.deepEqual([coins, bracers], [1, 1], lines);
  assert.match(lines, /Thanks, Carl\./);
  const [poor, none, refusal] = await buy(98);
  assert.deepEqual([poor, none], [98, 0], refusal);
  assert.match(refusal, /99 coins/);
});
