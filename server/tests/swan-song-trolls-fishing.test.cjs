// Run after `yarn build`: node --test tests/swan-song-trolls-fishing.test.cjs
//
// The sea trolls outside the colony and the netting for Arnold, against RSProx 20261226T164607-dc3eca5 (revision 243), ticks
// 2924-3266 and 3552-4043.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const [SEA_TROLL, WISE_OLD_MAN, TUNNEL_WISE_OLD_MAN] = [4308, 4306, 4300];
const OURS = [WISE_OLD_MAN, SEA_TROLL, 4309, 4310, 4311];
const [SWANSONG, FISH, FISHING_TROLLS, AMBUSH, BUSY] = [2098, 2106, 2107, 2111, 12393];
const [NET, FRESH_MONKFISH] = [303, 7942];
const LEFT = "quest.swan_song.trolls-left", CASTS = "quest.swan_song.wom-casts-left";
const CAUGHT = "quest.swan_song.catch-count", BEATEN = "quest.swan_song.fishing-trolls-beaten";
const LINE = "Wait - I think something's coming!";

before(async () => {
  h.key = "swan_song";
  await h.setup([[2344, 3667], [2311, 3683]], { definitions: true });
});
after(h.teardown);

/** A player whose camera, area sounds and projectiles are recorded with the rest of what they are sent. */
function actor(t, options) {
  const f = h.actor(t, options), sender = f.player.getPacketSender();
  for (const name of ["sendAreaSound", "sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendProjectile"]) {
    const send = sender[name];
    sender[name] = function (...args) {
      f.calls.push({ tick: f.tick, name, args });
      return send.apply(this, args);
    };
  }
  return f;
}

/** The player's own trolls and Wise Old Man, those the world has queued too. */
function own(f, id = null) {
  const { World } = h.core, queue = World.getAddNPCQueue();
  while (queue.length) World.getNpcs().add(queue.shift());
  const found = [...World.getNpcs()].filter((npc) => OURS.includes(npc?.getId()) && npc.getOwner() === f.player);
  for (const npc of found) if (!f.npcs.includes(npc)) f.npcs.push(npc);
  return found.filter((npc) => npc.getHitpoints() > 0 && (id === null || npc.getId() === id));
}
const where = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const left = (f) => f.player.getAttribute(LEFT);
const calls = (f, name, id) => f.calls.filter((c) => c.name === name && (id === undefined || c.args[0] === id));
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
const logout = (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
const setRandom = (t, value) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => value;
};

/** Ticks on until `done`, and gives how many it took. */
function until(f, done, most = 60) {
  for (let i = 1; i <= most; i++) {
    h.tick(f);
    if (done()) return i;
  }
  assert.fail(`not within ${most} ticks: ${done}`);
}

/** The server's own death for `npc`, to the tick it is counted on. */
function kill(f, npc) {
  const beaten = () => varbit(f, AMBUSH) + varbit(f, FISHING_TROLLS), before = beaten();
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.setHitpoints(0);
  until(f, () => beaten() > before, 5);
}

/** A player in the yard with `count` trolls to beat, as the battle opens: the Wise Old Man there. */
function opening(t, count = 7, more = {}) {
  const f = actor(t, { at: [2344, 3657, 0], stage: 40, done: [], attributes: { [LEFT]: count, [CASTS]: 10, ...more } });
  login(f);
  until(f, () => own(f, WISE_OLD_MAN).length === 1);
  return f;
}

/** The same, the opening over and all its trolls ashore. */
function battle(t, count = 7, more) {
  const f = opening(t, count, more);
  h.ticks(f, 17);
  assert.equal(own(f, SEA_TROLL).length, Math.min(count, 3));
  return f;
}

test("the player crawls after the Wise Old Man, and the first three trolls come on the recorded ticks", async (t) => {
  setRandom(t, 0.5);
  const f = actor(t, { at: [2344, 3651, 0], stage: 30, done: [] });
  await h.converse(f, () => h.talk(f, h.spawn(f, TUNNEL_WISE_OLD_MAN, [2345, 3651, 0])), ["I'm ready to fight."]);
  assert.deepEqual([h.stage(f), varbit(f, SWANSONG)], [40, 40]);
  assert.equal(own(f, SEA_TROLL).length, 0, "none before they are through");
  until(f, () => own(f, WISE_OLD_MAN).length === 1);
  assert.deepEqual([where(f.player), where(own(f, WISE_OLD_MAN)[0])], [[2344, 3657], [2343, 3657]]);
  assert.deepEqual([varbit(f, BUSY), varbit(f, SWANSONG)], [1, 40]);

  const [man] = own(f, WISE_OLD_MAN), spoken = [], cast = [];
  const say = man.forceChat.bind(man), animate = man.performAnimation.bind(man);
  man.forceChat = (text) => { spoken.push([f.tick, text]); return say(text); };
  man.performAnimation = (animation) => { cast.push([f.tick, animation.getId()]); return animate(animation); };
  until(f, () => h.shown(f)?.text === LINE);
  const at = f.tick;
  assert.deepEqual(spoken, [[at, LINE]]);
  assert.equal(varbit(f, SWANSONG), 50);

  const seen = [];
  for (let i = 1; i <= 13; i++) {
    h.tick(f);
    seen.push(own(f, SEA_TROLL).map(where));
    if (i === 5) assert.equal(h.shown(f)?.text, undefined, "his line closes as the first one rises");
    if (i < 11) assert.equal(varbit(f, BUSY), 1);
  }
  const [a, b, c] = [[2349, 3659], [2349, 3657], [2349, 3655]], [x, y, z] = [[2347, 3658], [2347, 3658], [2347, 3656]];
  assert.deepEqual(seen, [[], [], [], [], [a], [a], [a, b], [a, b], [a, b, c], [a, b, c], [x, b, c], [x, y, c], [x, y, z]]);
  assert.deepEqual(cast.map(([tick, id]) => [tick - at, id]), [[8, 811], [13, 811]]);
  assert.equal(varbit(f, BUSY), 0);
  assert.equal(f.player.getMovementQueue().getMobility().canMove(), true);
  const sounds = calls(f, "sendAreaSound").filter(({ args }) => [850, 853].includes(args[0]));
  assert.deepEqual(sounds.map(({ tick, args }) => [tick - at, args[0], args[1], args[2], args[6]]), [
    [5, 850, ...a, 5], [7, 850, ...b, 5], [9, 850, ...c, 5], [11, 853, ...a, 5], [12, 853, ...b, 5], [13, 853, ...c, 5],
  ]);
  assert.deepEqual(calls(f, "sendCameraMoveTo").map(({ tick, args }) => [tick - at, ...args.slice(0, 3)]), [[5, 2344, 3658, 900]]);
  assert.deepEqual(calls(f, "sendCameraLookAt").map(({ tick, args }) => [tick - at, ...args.slice(0, 3)]), [[5, 2346, 3658, 400]]);
  assert.equal(calls(f, "sendCameraReset").at(-1).tick - at, 11);
});

test("one who walks off after the talk is not taken through, and has the battle once they are", async (t) => {
  const f = actor(t, { at: [2344, 3651, 0], stage: 30, done: [] });
  await h.talk(f, h.spawn(f, TUNNEL_WISE_OLD_MAN, [2345, 3651, 0]));
  for (let i = 0; i < 30 && h.stage(f) !== 40; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, "I'm ready to fight.");
    else await h.continueLine(f);
  }
  assert.equal(h.stage(f), 40);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.moveTo(new h.core.Location(2340, 3648, 0));
  h.ticks(f, 20);
  assert.deepEqual(where(f.player), [2340, 3648]);
  assert.equal(own(f).length, 0);
  f.player.moveTo(new h.core.Location(2344, 3655, 0));
  h.ticks(f, 15);
  assert.ok(own(f, SEA_TROLL).length > 0);
});

test("seven trolls, three at a time: as one dies the next rises, and is ashore three ticks later", (t) => {
  setRandom(t, 0.5);
  const f = battle(t), spoken = [], say = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text) => { spoken.push(text); return say(text); };
  for (let dead = 1; dead <= 7; dead++) {
    const before = own(f, SEA_TROLL), sent = calls(f, "sendSoundEffect", 850).length;
    kill(f, before[0]);
    assert.equal(varbit(f, AMBUSH), dead);
    assert.equal(left(f), 7 - dead);
    const [risen] = own(f, SEA_TROLL).filter((npc) => !before.includes(npc));
    assert.equal(own(f, SEA_TROLL).length, Math.min(3, 7 - dead));
    assert.equal(Boolean(risen), dead <= 4);
    assert.equal(calls(f, "sendSoundEffect", 850).length - sent, dead <= 4 ? 1 : 0);
    assert.equal(varbit(f, SWANSONG), dead < 7 ? 50 : 55);
    assert.deepEqual(spoken, dead < 7 ? [] : ["Got them all!"], "on the tick the last one dies");
    if (!risen) continue;
    const from = where(risen);
    assert.equal(from[0], 2349);
    h.ticks(f, 2);
    assert.deepEqual(where(risen), from);
    h.tick(f);
    assert.deepEqual(where(risen), [2348, from[1]]);
  }
});

test("a later troll rises on one of the three recorded tiles, and leaps straight ashore", (t) => {
  for (const [random, y] of [[0, 3656], [0.5, 3657], [0.99, 3658]]) {
    const f = battle(t), before = own(f, SEA_TROLL);
    setRandom(t, random);
    kill(f, before[0]);
    const [risen] = own(f, SEA_TROLL).filter((npc) => !before.includes(npc));
    assert.deepEqual(where(risen), [2349, y]);
    h.ticks(f, 3);
    assert.deepEqual(where(risen), [2348, y]);
    logout(f);
  }
});

test("the Wise Old Man stays after the last one, until the player goes in", (t) => {
  const f = battle(t, 1);
  kill(f, own(f, SEA_TROLL)[0]);
  h.ticks(f, 20);
  assert.equal(own(f, WISE_OLD_MAN).length, 1);
  f.player.moveTo(new h.core.Location(2345, 3664, 0));
  h.ticks(f, 2);
  assert.equal(h.stage(f), 55);
  assert.equal(own(f, WISE_OLD_MAN).length, 0);
});

test("his casts and stones land two ticks later, with the recorded graphics, sounds and flight", (t) => {
  setRandom(t, 0.5);
  const f = battle(t, 1);
  h.ticks(f, 2); // the last of the opening's lands
  const [man] = own(f, WISE_OLD_MAN), [troll] = own(f, SEA_TROLL);
  const graphics = [], flinches = [], flinch = troll.performAnimation.bind(troll);
  troll.performAnimation = (animation) => { flinches.push([animation.getId(), animation.getDelay()]); return flinch(animation); };
  const hits = () => calls(f, "sendSoundEffect", 856).length;
  for (const npc of [man, troll]) {
    const show = npc.performGraphic.bind(npc);
    npc.performGraphic = (graphic) => { graphics.push([npc.getId(), graphic.getId(), graphic.getDelay(), graphic.getHeight()]); return show(graphic); };
  }
  /** Ticks to his next go and gives what it sent; the troll is hurt two ticks on, and not before. */
  const next = (damage) => {
    const heard = calls(f, "sendAreaSound").length, before = troll.getHitpoints(), hit = hits();
    graphics.length = 0;
    until(f, () => graphics.length > 0);
    const seen = [...graphics], sound = calls(f, "sendAreaSound").slice(heard).map(({ args }) => args[0]);
    h.tick(f);
    assert.equal(troll.getHitpoints(), before);
    h.tick(f);
    assert.equal(before - troll.getHitpoints(), damage);
    assert.equal(hits() - hit, damage > 0 ? 1 : 0, "the player hears it take the hit");
    return { seen, sound };
  };
  assert.deepEqual(next(23), { seen: [[SEA_TROLL, 76, 64, 128]], sound: [1659] });
  Math.random = () => 0;
  assert.deepEqual(next(0), { seen: [[SEA_TROLL, 85, 64, 124]], sound: [1656] });
  Math.random = () => 0.5;
  f.player.setAttribute(CASTS, 0);
  assert.deepEqual(next(1), { seen: [[WISE_OLD_MAN, 663, 14, 0]], sound: [2693] });
  const [from, to] = [man, troll].map((npc) => npc.getLocation()), { args } = calls(f, "sendProjectile", undefined).at(-1);
  assert.deepEqual(flinches, [[3986, 60 + from.getDistance(to)]]);
  assert.deepEqual([args[3], args[4], args[5] * 4, args[6] * 4, args[8], args[9], args[10]], [60 + from.getDistance(to), 32, 163, 146, 31, 5, 11]);
});

test("a player moved away while the battle opens is let go, and has it from the start on their return", (t) => {
  const f = opening(t);
  h.ticks(f, 10);
  assert.ok(own(f, SEA_TROLL).length > 0);
  f.player.moveTo(new h.core.Location(2344, 3640, 0));
  h.ticks(f, 2);
  assert.equal(own(f).length, 0);
  assert.equal(varbit(f, BUSY), 0);
  assert.equal(f.player.getMovementQueue().getMobility().canMove(), true);
  h.ticks(f, 10);
  assert.equal(own(f).length, 0, "and none comes late");
  f.player.moveTo(new h.core.Location(2344, 3657, 0));
  h.ticks(f, 20);
  assert.equal(own(f, SEA_TROLL).length, 3);
  assert.equal(own(f, WISE_OLD_MAN).length, 1);
});

for (const [name, leave] of [["move", (f) => f.player.moveTo(new h.core.Location(2344, 3640, 0))], ["death", (f) => f.player.setHitpoints(0)]]) {
  test(`a ${name} on any tick of the opening ends it there, with nobody left and nothing held`, (t) => {
    for (let ticks = 0; ticks <= 13; ticks++) {
      const f = opening(t);
      h.ticks(f, ticks);
      leave(f);
      h.ticks(f, 16);
      assert.deepEqual([own(f).length, varbit(f, BUSY), f.player.getMovementQueue().isMovementBlocked()], [0, 0, false], `after ${ticks} ticks`);
      assert.equal(left(f), 7);
      logout(f);
    }
  });
}

test("a logout as the battle opens takes everyone with it; a login has it open again, once", (t) => {
  const f = opening(t);
  h.ticks(f, 9);
  logout(f);
  assert.equal(own(f).length, 0);
  login(f);
  h.ticks(f, 20);
  assert.equal(own(f, WISE_OLD_MAN).length, 1);
  assert.equal(own(f, SEA_TROLL).length, 3);
});

test("a save from when there were eight goes on with the seven", (t) => {
  const f = battle(t, 8);
  assert.equal(left(f), 7);
  assert.equal(varbit(f, AMBUSH), 0);
});

// --- The netting -------------------------------------------------------------------------------------------------------

function fisher(t, { attributes = {}, items = [NET], level = 84 } = {}) {
  const f = actor(t, { at: [2312, 3696, 0], stage: 65, done: [], items, attributes: { "quest.swan_song.arnold-met": 1, ...attributes } });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(h.core.Skill.FISHING, level);
  skills.setCurrentLevel(h.core.Skill.FISHING, level, false);
  login(f);
  return f;
}
const caught = (f) => f.player.getInventory().getAmount(FRESH_MONKFISH);
const said = (f, text) => f.messages.filter((m) => m.text === text).map((m) => m.tick);
const cast = (f) => f.animations.filter((a) => a.id === 621).map((a) => a.tick);
const CAST = "You cast out your net...", CATCH = "You catch a fresh monkfish.";
/** Clicks the spot, and is back on the tick the net goes out. */
async function net(f) {
  const before = said(f, CAST).length;
  await h.dispatch(f, { type: "object_option", id: 13477, x: 2311, y: 3696, clickType: 1 });
  for (let i = 0; i < 5 && said(f, CAST).length === before; i++) h.tick(f);
  assert.equal(said(f, CAST).length, before + 1);
}

test("a cast every five ticks from the click on, until something comes up", async (t) => {
  setRandom(t, 0.99);
  const f = fisher(t);
  await net(f);
  const [start] = said(f, CAST);
  h.ticks(f, start + 22 - f.tick);
  assert.deepEqual(cast(f).map((tick) => tick - start), [0, 5, 10, 15, 20]);
  assert.equal(caught(f), 0);
  Math.random = () => 0;
  h.ticks(f, 3);
  assert.deepEqual([caught(f), varbit(f, FISH)], [1, 1]);
  assert.deepEqual(said(f, CATCH), [start + 25]);
  assert.deepEqual(said(f, CAST), [start], "said on the click alone");
  assert.equal(f.messages.find((m) => m.text === CATCH).type, h.core.ChatType.SPAM);
  Math.random = () => 0.99;
  h.ticks(f, 5);
  assert.equal(cast(f).at(-1), start + 30, "and the net goes out again");
});

test("another click starts the five ticks over; a step, an item or an emote ends it", async (t) => {
  setRandom(t, 0.99);
  const f = fisher(t);
  await net(f);
  h.ticks(f, 3);
  await net(f);
  const again = said(f, CAST).at(-1);
  h.ticks(f, again + 7 - f.tick);
  assert.deepEqual(cast(f).filter((tick) => tick >= again).map((tick) => tick - again), [0, 5]);
  for (const end of [
    () => f.player.interactionCleared("item"),
    () => h.PM.emitCustomEvent("player:emote", { player: f.player }),
    () => f.player.moveTo(new h.core.Location(2312, 3695, 0)),
  ]) {
    await net(f);
    end();
    const before = cast(f).length;
    h.ticks(f, 12);
    assert.equal(cast(f).length, before, String(end));
    f.player.moveTo(new h.core.Location(2312, 3696, 0));
  }
});

test("a troll after the first, third and fourth fish, which shoves the player back and has to be beaten", async (t) => {
  setRandom(t, 0);
  const f = fisher(t), order = [];
  for (let i = 0; i < 40 && caught(f) < 5; i++) {
    f.player.moveTo(new h.core.Location(2312, 3696, 0));
    const fish = caught(f), messages = f.messages.length;
    await net(f);
    until(f, () => caught(f) > fish || own(f).length > 0, 7);
    if (caught(f) > fish) {
      order.push("fish");
      continue;
    }
    const [troll] = own(f);
    order.push([troll.getId(), f.messages.slice(messages).at(-1).text]);
    assert.deepEqual([where(troll), where(f.player)], [[2311, 3696], [2313, 3696]]);
    const push = f.player.getForceMovement();
    if (push) assert.deepEqual([push.getSpeed(), push.getReverseSpeed(), push.getDirection()], [15, 25, 1024]);
    assert.equal(f.animations.at(-1).id, 846);
    const nets = cast(f).length;
    h.ticks(f, 6);
    assert.equal(cast(f).length, nets, "the net stays in");
    await net(f);
    h.ticks(f, 6);
    assert.equal(caught(f), fish, "nothing bites while it is alive");
    kill(f, troll);
  }
  assert.deepEqual(order, [
    "fish", [4309, "Your activity attracts a sea troll!"], "fish", "fish", [4310, "Your activity attracts a bigger sea troll!"],
    "fish", [4311, "Your activity attracts an even bigger sea troll!"], "fish",
  ]);
  assert.deepEqual([varbit(f, FISH), varbit(f, FISHING_TROLLS)], [5, 3]);
});

test("the troll steps out of the water and is on the player a tick later", async (t) => {
  setRandom(t, 0);
  const f = fisher(t, { attributes: { [CAUGHT]: 1, [BEATEN]: 0 } });
  await net(f);
  until(f, () => own(f).length > 0, 7);
  const [troll] = own(f);
  h.tick(f);
  troll.process();
  assert.deepEqual(where(troll), [2312, 3696]);
  assert.equal(troll.getCombat().getTarget(), f.player);
});

test("the count of fish sent stops at five, as recorded", async (t) => {
  setRandom(t, 0);
  const f = fisher(t, { attributes: { [CAUGHT]: 4, [BEATEN]: 3 } }), sent = [];
  for (let fish = 1; fish <= 3; fish++) {
    await net(f);
    until(f, () => caught(f) === fish, 7);
    sent.push(varbit(f, FISH));
    f.player.moveTo(new h.core.Location(2312, 3696, 0));
  }
  assert.deepEqual(sent, [5, 5, 5]);
  assert.equal(f.player.getAttribute(CAUGHT), 7);
});

test("a troll left behind by a logout comes again before the next fish", async (t) => {
  setRandom(t, 0);
  const f = fisher(t, { attributes: { [CAUGHT]: 3, [BEATEN]: 1 } });
  await net(f);
  until(f, () => own(f, 4310).length > 0, 7);
  logout(f);
  assert.equal(own(f).length, 0);
  login(f);
  f.player.moveTo(new h.core.Location(2312, 3696, 0));
  await net(f);
  until(f, () => own(f, 4310).length > 0, 7);
  assert.equal(caught(f), 0);
});

test("a save from before the trolls were counted has beaten those that were due", async (t) => {
  setRandom(t, 0);
  const f = fisher(t, { attributes: { [CAUGHT]: 3 } });
  assert.deepEqual([varbit(f, FISH), varbit(f, FISHING_TROLLS)], [3, 2]);
  await net(f);
  until(f, () => caught(f) === 1, 7);
  until(f, () => own(f, 4311).length > 0, 7);
});

test("no more casts without room for a fish", async (t) => {
  setRandom(t, 0);
  const f = fisher(t, { items: [NET, ...Array(26).fill(1511)] });
  await net(f);
  h.ticks(f, 12);
  assert.equal(caught(f), 1);
  assert.equal(said(f, "You don't have enough inventory space.").length, 1);
  const before = cast(f).length;
  h.ticks(f, 12);
  assert.equal(cast(f).length, before);
});
