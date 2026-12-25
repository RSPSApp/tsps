// Run after `yarn build`: node --test tests/eadgars-ruse-storeroom.test.cjs
//
// Eadgar's Ruse: the goutweed storeroom's guards, tick by tick, and every way out of a guard's rock. The ticks are rsprox.com
// ecddac52ebfe4430917c02d771fcb34f's (revision 243): a patrolling guard t3548-3552, the sleeping one t3444-3453.
// Real packets, every plugin, the real map; the guards are ticked as the server ticks them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, setup, leaveWorld, player, watch, goOn, count } = require("./helpers/eadgars-ruse.cjs");
const { INTERRUPTIONS, LUMBRIDGE, at, near, each, mounted, send, clicks, widget } = require("./helpers/enlightened-journey-interrupts.cjs");

const DOOR = [2865, 10088], CRATE = [2857, 10074], BY_CRATE = [2858, 10074, 0], FADE = 174, ITEM_BOX = 193;
const SLEEPER = 4156, SLEEPS_AT = [2857, 10075, 0];
/** Guard 4150 at a corner of its loop, setting off east for 2859,10086. */
const PATROL = 4150, PATROL_AT = [2855, 10086, 0];
const HURT = [518, 519, 520, 521];
let AreaManager, Projectile, thrown;

before(async () => {
  await setup();
  ({ AreaManager } = require("../dist/game/model/areas/AreaManager"));
  ({ Projectile } = h.core);
  thrown = [];
  const throwIt = Projectile.prototype.sendProjectile;
  Projectile.prototype.sendProjectile = function (...args) { thrown.push(this); return throwIt.apply(this, args); };
});
after(h.teardown);

/** One tick of the player and the guards, as the server runs an area. */
function tick(f) {
  for (const guard of f.npcs) AreaManager.process(guard);
  h.tick(f);
  f.player.getCombat().getHitQueue().process(h.core.World.processCycle);
}

/** A guard with what it says and does written down. */
function guard(f, id, tile) {
  const npc = h.spawn(f, id, tile), did = [];
  const say = npc.forceChat.bind(npc), animate = npc.performAnimation.bind(npc), graphic = npc.performGraphic.bind(npc);
  npc.forceChat = (words) => { did.push([f.tick, words]); return say(words); };
  npc.performAnimation = (animation) => { did.push([f.tick, animation.getId()]); return animate(animation); };
  npc.performGraphic = (spot) => { did.push([f.tick, "graphic", spot.id ?? spot.getId()]); return graphic(spot); };
  f.t.after(() => npc.getArea?.()?.leave?.(npc, false));
  return { npc, did };
}

const sounds = (seen, tickNumber) => seen.of("sendSoundEffect").filter((call) => call.tick === tickNumber).map(({ args }) => args[0]);

/** A player a patrolling guard sees on the next tick. `ahead`: tiles in front of it. */
function spotted(t, { ahead = 0, hp = 60, items = [] } = {}) {
  const f = player(t, { stage: 100, at: [PATROL_AT[0] + ahead, PATROL_AT[1], 0], items });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 60, false);
  f.player.setHitpoints(hp);
  Object.assign(f, guard(f, PATROL, PATROL_AT));
  f.seen = watch(f);
  return f;
}

/** A player with the goutweed's item box open beside the sleeping guard. */
async function took(t, { hp = 60 } = {}) {
  const f = player(t, { stage: 100, at: BY_CRATE });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 60, false);
  f.player.setHitpoints(hp);
  Object.assign(f, guard(f, SLEEPER, SLEEPS_AT));
  f.seen = watch(f);
  await h.clickObject(f, 3822, CRATE);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), ITEM_BOX);
  return f;
}

test("a patrolling guard: \"!\" with 1259, the knockout a tick on, the wake-up two on, the fade gone one on", async (context) => {
  context.mock.method(Math, "random", () => 0.99);
  for (const ahead of [0, 1, 2]) await each(async (t) => {
    const f = spotted(t, { ahead });
    thrown.length = 0;
    tick(f);
    const T = f.tick;
    assert.deepEqual(f.did, [[T, "!"], [T, 1259]], `${ahead} ahead`);
    assert.deepEqual(sounds(f.seen, T), [1499]);
    assert.equal(thrown.length, 1);
    assert.equal(thrown[0].getDuration?.() ?? thrown[0].speed ?? thrown[0].endTime, 46 + 5 * ahead, `${ahead} ahead: lands`);
    assert.equal(f.player.getHitpoints(), 60);
    tick(f);
    assert.ok(f.animations.some(({ tick: when, id }) => when === T + 1 && id === 1258), "knocked out");
    const heard = sounds(f.seen, T + 1);
    assert.ok(heard.includes(851), JSON.stringify(heard));
    assert.equal(heard.filter((id) => HURT.includes(id)).length, 1, `one hurt sound: ${JSON.stringify(heard)}`);
    assert.ok(mounted(f, FADE), "the fade");
    tick(f);
    assert.notDeepEqual(at(f), DOOR);
    tick(f);
    assert.deepEqual([at(f), f.tick], [DOOR, T + 3]);
    assert.deepEqual(sounds(f.seen, T + 3), [187]);
    assert.equal(f.player.getHitpoints(), 54, "6 of 0-6");
    assert.ok(mounted(f, FADE));
    tick(f);
    assert.equal(mounted(f, FADE), false, "a tick after waking");
  });
});

test("three tiles ahead, beside or behind it nobody is seen", async () => {
  for (const tile of [[2858, 10086], [2855, 10087], [2854, 10086]]) await each(async (t) => {
    const f = spotted(t);
    f.player.moveTo(new h.core.Location(...tile, 0));
    f.player.needsPlacement = false;
    tick(f);
    assert.deepEqual(f.did, [], String(tile));
  });
});

test("a 0 sounds like the player's block, not a hurt", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = spotted(t);
  tick(f);
  tick(f);
  const heard = sounds(f.seen, f.tick);
  assert.ok(heard.includes(511) && !heard.some((id) => HURT.includes(id)), JSON.stringify(heard));
  assert.equal(f.player.getHitpoints(), 60);
});

test("the sleeping guard wakes on the tick the item box closes, by a continue, a walk or Escape, and knocks out two on", async (context) => {
  context.mock.method(Math, "random", () => 0.99);
  const CLOSE = { "a continue": (f) => goOn(f), "a walk": async (f) => { await send(f, { type: "move", worldX: 2858, worldY: 10075, modifierFlags: 0 }); h.tick(f); }, Escape: async (f) => { await send(f, clicks(f).Escape); h.tick(f); } };
  for (const [how, close] of Object.entries(CLOSE)) await each(async (t) => {
    const f = await took(t);
    assert.equal(count(f, "GOUTWEED"), 1);
    h.ticks(f, 4);
    assert.deepEqual(f.did, [], `${how}: asleep while the box is up`);
    thrown.length = 0;
    const before = f.tick;
    await close(f);
    const T = f.did[0]?.[0];
    assert.deepEqual(f.did, [[T, "Hm?"], [T, 284]], how);
    assert.ok(T - before <= 1, `${how}: ${T - before} ticks`);
    // From here on as recorded: T+2, T+4, T+5.
    while (f.tick < T + 1) h.tick(f);
    assert.equal(mounted(f, FADE), false, how);
    while (f.tick < T + 2) h.tick(f);
    assert.ok(mounted(f, FADE), how);
    while (f.tick < T + 4) h.tick(f);
    assert.deepEqual(at(f), DOOR, how);
    h.tick(f);
    assert.equal(mounted(f, FADE), false, how);
    assert.equal(count(f, "GOUTWEED"), 1, `${how}: the goutweed is kept`);
  });
});

test("while his rock is on its way the crate gives nothing", async (t) => {
  const f = await took(t);
  await goOn(f);
  await h.clickObject(f, 3822, CRATE);
  assert.equal(count(f, "GOUTWEED"), 1, "t3449");
});

const KINDS = {
  "a patrolling guard": { ticks: 5, begin: async (t, options) => { const f = spotted(t, options); tick(f); return f; } },
  "the sleeping guard": { ticks: 6, begin: async (t, options) => { const f = await took(t, options); await goOn(f); return f; } },
};
for (const [kind, { ticks, begin }] of Object.entries(KINDS)) {
  test(`${kind}: a death, a teleport or a move away on any tick ends it, with no fade left up and nobody pulled back`, async () => {
    for (const [name, leave] of Object.entries(INTERRUPTIONS)) for (let on = 0; on < ticks; on++) await each(async (t) => {
      const f = await begin(t, {});
      h.ticks(f, on);
      leave(f);
      const hp = f.player.getHitpoints();
      let away = null;
      for (let i = 0; i < 20; i++) {
        h.tick(f);
        if (near(f, LUMBRIDGE)) away ??= f.tick;
        if (away === null) continue;
        assert.ok(near(f, LUMBRIDGE), `${name}, ${on} ticks on: pulled back to ${at(f)}`);
        if (f.tick > away) assert.equal(mounted(f, FADE), false, `${name}, ${on} ticks on: the fade is up`);
      }
      assert.ok(away, `${name}, ${on} ticks on: still at ${at(f)}`);
      if (name !== "death") assert.equal(f.player.getHitpoints(), hp, `${name}, ${on} ticks on: hurt after leaving`);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    });
  });

  test(`${kind}: a knockout that kills is a death, not a wake-up by the door`, async (context) => {
    context.mock.method(Math, "random", () => 0.99);
    await each(async (t) => {
      const f = await begin(t, { hp: 1 });
      let killed = false;
      for (let i = 0; i < 20; i++) {
        tick(f);
        killed ||= f.player.getHitpoints() === 0;
        assert.notDeepEqual(at(f), DOOR);
      }
      assert.ok(killed, "the knockout kills at 1 Hitpoint");
      assert.equal(mounted(f, FADE), false);
    });
  });

  test(`${kind}: a logout on any tick leaves the player where they were`, async () => {
    for (let on = 0; on < ticks; on++) await each(async (t) => {
      const f = await begin(t, {});
      h.ticks(f, on);
      const was = at(f), hp = f.player.getHitpoints();
      leaveWorld(f);
      for (let i = 0; i < 8; i++) h.core.TaskManager.process();
      assert.deepEqual([at(f), f.player.getHitpoints()], [was, hp], `${on} ticks on`);
    });
  });

  test(`${kind}: nothing holds the player, and no click gets them out of it`, async () => {
    const CLICKS = { ...Object.fromEntries(["a walk", "Escape", "the run orb", "an emote", "a prayer"].map((name) => [name, (f) => clicks(f)[name]])), "a side tab": () => widget(161, 62) };
    for (const [name, packet] of Object.entries(CLICKS)) for (let on = 0; on < 2; on++) await each(async (t) => {
      const f = await begin(t, {});
      h.ticks(f, on);
      await send(f, packet(f));
      h.ticks(f, 6);
      assert.deepEqual(at(f), DOOR, `${name}, ${on} ticks on`);
      assert.equal(mounted(f, FADE), false, name);
    });
  });
}

test("two players are caught each by themselves", async (t) => {
  const one = spotted(t), other = player(t, { stage: 100, at: [2857, 10086, 0] });
  watch(other);
  tick(one);
  h.tick(other);
  for (let i = 0; i < 4; i++) { h.tick(one); }
  assert.deepEqual(at(one), DOOR);
  assert.equal(mounted(one, FADE), false);
  h.ticks(other, 3);
  assert.deepEqual(at(other), DOOR);
});

test("the sleeping guard snores every 8 to 16 ticks, facing north (t3366-3375, t3410-3434)", async (t) => {
  const f = player(t, { stage: 100, at: [2862, 10092, 0] });
  Object.assign(f, guard(f, SLEEPER, SLEEPS_AT));
  const heard = [];
  t.mock.method(h.core.Sounds, "playAreaSound", (sound) => { if (sound.soundId === 869) heard.push([f.tick, sound.soundId, sound.radius]); });
  for (let i = 0; i < 200; i++) tick(f);
  const snores = f.did.filter(([, kind, id]) => kind === "graphic" && id === 277).map(([when]) => when);
  assert.ok(snores.length >= 12, `${snores.length} in 200 ticks`);
  for (const [i, when] of snores.slice(1).entries()) assert.ok(when - snores[i] >= 8 && when - snores[i] <= 16, `${when - snores[i]}`);
  assert.deepEqual(heard, snores.map((when) => [when, 869, 5]));
});
