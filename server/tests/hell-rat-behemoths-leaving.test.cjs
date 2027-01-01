// Run after `yarn build`: node --test tests/hell-rat-behemoths-leaving.test.cjs
//
// Every way out of a visit to a hell-rat behemoth, on every tick of it: whatever happens, there is one cat afterwards (none once
// it has died), a spice for a win and for nothing else, no black screen, and nobody left in the copy of the basement.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { visitor, SOUTH_WEST, NORTH, KITTEN, CAT, WIN, LOSE, MISS } = require("./helpers/hell-rat-behemoths.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { TemplatedInstanceArea } = require("../dist/game/model/areas/impl/TemplatedInstanceArea");

const SPICE = "YELLOW_SPICE_4_", LUMBRIDGE = [3222, 3218, 0];
const PASSED_AWAY = "Your cat has passed away.", RUNS_OFF = "Your pet runs off.";
/** Ticks from the box's close to the splat that ends it: the first blow 3 on, a round of 4 ticks, 15 hits to win, 6 to lose. */
const WON = 3 + 1 + 14 * 4, LOST = 3 + 3 + 5 * 4;

/** Every copy of the cat there is: at their heels, in the pack, on the ground, or put by for the next login. */
function cats(v) {
  const follower = v.follower() ? 1 : 0;
  const waiting = v.gone && v.player.getAttribute("pets:active-item") === CAT.item ? 1 : 0;
  return follower + waiting + v.has(CAT.item) + v.floor(CAT.item).length;
}
const strays = (v) => [...v.core.World.getNpcs()].filter((npc) => npc && npc.isRegistered() && npc.getOwner?.() === v.player && npc !== v.follower()).length;
const spices = (v) => v.has(SPICE) + v.floor(SPICE).length;
/** The behemoth's last hitpoint went: the one thing a spice is for. */
const beaten = (v) => v.kinds("rat splat").some(([, , text]) => text.endsWith(" 0/15"));
const lastFade = (v) => (v.kinds("fade").at(-1)?.[2] ?? "none").split(" ")[0];

const WAYS = {
  logout: (v) => { v.gone = true; v.player.requestLogout(); },
  teleport: (v) => v.core.TeleportHandler.teleport(v.player, new v.core.Location(...LUMBRIDGE), v.core.TeleportType.NORMAL, false),
  moved: (v) => { v.player.moveTo(new v.core.Location(...LUMBRIDGE)); },
  death: (v) => { v.player.getSkillManager().setCurrentLevels(v.core.Skill.HITPOINTS, 0, false); v.player.appendDeath(); },
  walk: (v) => v.walk([2, 0]),
  call: (v) => {
    const widgetId = v.core.CacheDefinitions.getComponentId("wornitems:call_follower");
    return v.send({ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 });
  },
};

/** Ticks until each has run its course: a teleport's wind-up and a death with its respawn take the longest. */
const COURSE = { logout: 6, teleport: 14, moved: 10, death: 20, walk: 10, call: 10 };

/** Insert at tick 0, with the box closed on tick 5; then `way` after `at` ticks, and its course. */
async function leaves(t, way, at, { roll, packed }) {
  const v = await visitor(t, { roll, packed });
  await v.enter();
  await v.step(2);
  if (packed) { await v.proceed(); await v.step(1); }
  await v.choose(1);
  v.mark();
  for (let tick = 0; tick < at; tick++) {
    if (tick === 5) await v.proceed();
    await v.step();
  }
  assert.equal(cats(v), v.messages.includes(PASSED_AWAY) ? 0 : 1, `one cat before ${way} at ${at}`);
  await WAYS[way](v);
  await v.step(COURSE[way]);
  return v;
}

for (const [name, roll, ends] of [["won", WIN, 6 + WON], ["lost", LOSE, 6 + LOST]]) {
  for (const way of Object.keys(WAYS)) {
    test(`${way}: on every tick of the way in, of the box, and around the end of a fight that is ${name}`, async (t) => {
      const ticks = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12];
      for (let tick = ends - 5; tick <= ends + 8; tick++) ticks.push(tick);
      for (const at of ticks) {
        const v = await leaves(t, way, at, { roll, packed: at % 2 === 1 });
        const label = `${way} at ${at}`;
        // A step or a call that comes too early (the screen is black, the cat is beside its owner still) changes nothing: the visit goes on.
        if ((way === "walk" || way === "call") && v.inside()) {
          assert.ok(at <= 3, `${label}: outside`);
          await v.walk([2, 0]);
          await v.step(8);
        }
        const died = v.messages.includes(PASSED_AWAY);
        // A death takes any cat away, as it does everywhere (one in the pack goes to the grave).
        if (way === "death") assert.ok(cats(v) <= (died || v.messages.includes(RUNS_OFF) ? 0 : 1), `${label}: the cat`);
        else assert.equal(cats(v), died ? 0 : 1, `${label}: the cat`);
        if (way !== "death") assert.equal(spices(v), beaten(v) ? 1 : 0, `${label}: a spice for a win alone`);
        else assert.ok(spices(v) <= (beaten(v) ? 1 : 0), `${label}: a spice for a win alone`);
        assert.deepEqual([v.inside(), v.rats().length, strays(v)], [false, 0, 0], `${label}: nobody left inside`);
        if (way !== "logout") assert.notEqual(lastFade(v), "out", `${label}: not in the dark`);
        const [x, y] = v.at();
        if (way === "logout") assert.deepEqual([x, y], SOUTH_WEST.stand.slice(0, 2), `${label}: saved at the curtain`);
        if (way === "teleport" || way === "moved") {
          assert.deepEqual([x, y], LUMBRIDGE.slice(0, 2), `${label}: away`);
          const cat = v.follower();
          if (cat) assert.ok(cat.getLocation().getDistance(v.player.getLocation()) <= 2, `${label}: and the cat with them`);
        }
        await v.logOut();
      }
    });
  }
}

test("a server stop on any tick of a visit keeps the player outside, the cat once and a won spice", async (t) => {
  for (const [roll, last] of [[WIN, 6 + WON + 8], [LOSE, 6 + LOST + 8]]) {
    for (const packed of [false, true]) {
      const v = await visitor(t, { roll, packed });
      await v.enter();
      await v.step(2);
      if (packed) { await v.proceed(); await v.step(1); }
      await v.choose(1);
      v.mark();
      for (let at = 0; at < last; at++) {
        const saved = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(v.player)));
        const { x, y, z } = saved.position ?? saved.location;
        assert.deepEqual([x, y, z ?? 0], SOUTH_WEST.stand, `tick ${at}: on the curtain's tile`);
        const active = JSON.stringify(saved.attributes).includes(`"pets:active-item":${CAT.item}`) ? 1 : 0;
        const dead = v.messages.includes(PASSED_AWAY);
        assert.equal(active + v.has(CAT.item), dead ? 0 : 1, `tick ${at}: one cat in the save`);
        if (at === 5) await v.proceed();
        await v.step();
      }
      assert.deepEqual([v.inside(), spices(v)], [false, roll === WIN ? 1 : 0]);
      await v.logOut();
    }
  }
});

test("the same clicks again: two inserts in a tick, and a menu answered after the cat has gone", async (t) => {
  const twice = await visitor(t, { packed: true });
  await twice.enter();
  await twice.step(2);
  await twice.proceed();
  await twice.step(1);
  await twice.choose(1);
  await twice.choose(1);
  await twice.enter();
  await twice.step(6);
  assert.deepEqual([twice.inside(), twice.rats().length, cats(twice), strays(twice)], [true, 1, 1, 1], "one visit");

  for (const [why, meanwhile] of [
    ["banked", (v) => v.player.getInventory().deleteNumber(CAT.item, 1)],
    ["moved off", (v) => { v.player.moveTo(new v.core.Location(3076, 9882, 0)); }],
    ["another pet out", (v) => PM.emitCustomEvent("pets:summon", { player: v.player, itemId: v.id("HERON") })],
  ]) {
    for (const when of ["before the answer", "after it"]) {
      const v = await visitor(t, { packed: true });
      await v.enter();
      await v.step(2);
      await v.proceed();
      await v.step(1);
      if (when === "before the answer") { meanwhile(v); await v.choose(1); } else { await v.choose(1); await v.step(1); meanwhile(v); }
      v.log.length = 0;
      await v.step(8);
      assert.deepEqual([v.inside(), v.rats().length, v.has(CAT.item)], [false, 0, why === "banked" ? 0 : 1], `${why}, ${when}`);
      assert.notEqual(lastFade(v), "out", `${why}, ${when}: not in the dark`);
      assert.equal(v.box(), null);
      await v.logOut();
    }
  }
});

test("a cat in the pack stays there while something else that follows leaves it no room", async (t) => {
  // A quest's companion answers "pets:can-drop" so (Zanik, plugins/quests/deathtothedorgeshuun).
  let who = null;
  PM.createApi("BehemothCompanionTest").onCustomEvent("pets:can-drop", (request) => { if (request.player === who) request.message = "You already have a follower."; });
  for (const [when, says] of [["before the answer", ["You already have a follower."]], ["after it", []]]) {
    const v = await visitor(t, { packed: true });
    await v.enter();
    await v.step(2);
    await v.proceed();
    await v.step(1);
    if (when === "before the answer") who = v.player;
    await v.choose(1);
    await v.step(1);
    who = v.player;
    await v.step(7);
    assert.deepEqual([v.inside(), v.follower(), v.has(CAT.item), v.messages], [false, null, 1, says], when);
    assert.notEqual(lastFade(v), "out", `${when}: not in the dark`);
    who = null;
    await v.logOut();
  }
});

test("with no place left in the world for a copy the player stays outside, in sight, with the cat, and can try again", async (t) => {
  for (const packed of [false, true]) {
    const v = await visitor(t, { packed }), taken = [];
    try {
      for (;;) taken.push(new TemplatedInstanceArea(1, 1));
    } catch (error) {
      assert.match(error.message, /allocation/);
    }
    await v.enter();
    await v.step(2);
    if (packed) { await v.proceed(); await v.step(1); }
    await v.choose(1);
    await v.step(8);
    for (const area of taken) area.destroy();
    assert.deepEqual([v.inside(), v.at(), cats(v), strays(v), lastFade(v), v.box()], [false, SOUTH_WEST.stand, 1, 0, "in", null], `packed: ${packed}`);
    await v.goIn();
    assert.deepEqual([v.inside(), cats(v)], [true, 1]);
    await v.logOut();
  }
});

test("two players at two curtains at once: each has their own behemoth, cat and spice", async (t) => {
  const a = await visitor(t, { roll: WIN }), b = await visitor(t, { curtain: NORTH, roll: WIN });
  for (const v of [a, b]) { await v.enter(); }
  await a.step(2);
  for (const v of [a, b]) await v.choose(1);
  await a.step(4);
  for (const v of [a, b]) { assert.equal(v.inside(), true); await v.proceed(); }
  const together = a.player.getPrivateArea() === b.player.getPrivateArea();
  assert.equal(together, false);
  await a.step(WON + 12);
  for (const [v, spice, other] of [[a, SPICE, "RED_SPICE_4_"], [b, "RED_SPICE_4_", SPICE]]) {
    assert.deepEqual([v.inside(), v.has(spice), v.has(other), cats(v), v.at()], [false, 1, 0, 1, v.curtain.stand]);
  }
});

test("a kitten that grows up behind the curtain goes on as a cat, and the player keeps one", async (t) => {
  const v = await visitor(t, { cat: KITTEN, roll: MISS });
  await v.fight();
  const old = v.follower().getId();
  PM.emitCustomEvent("pets:rat-pits-advance-growth", { player: v.player, minutes: 1000 });
  const grown = v.follower().getId();
  assert.notEqual(grown, old);
  v.log.length = 0;
  await v.step(12);
  assert.deepEqual([v.inside(), v.follower().getId(), v.rats().length], [true, grown, 1]);
  assert.ok(v.kinds("cat splat").every(([, , text]) => text.endsWith("/6")), "with a cat's hitpoints");
  assert.ok(v.kinds("cat splat").length > 0);
  await v.walk([2, 0]);
  await v.step(6);
  assert.deepEqual([v.inside(), v.follower().getId(), v.has(KITTEN.item), strays(v)], [false, grown, 0, 0]);
});

test("a cat that is sent away in the middle of the fight leaves its owner outside, without one", async (t) => {
  const v = await visitor(t);
  await v.fight();
  await v.step(6);
  const { shooCat } = require("../plugins/npcs/Pets.plugin").__internals;
  shooCat(v.player, v.follower());
  await v.step(8);
  assert.deepEqual([v.inside(), v.at(), cats(v), strays(v), lastFade(v)], [false, SOUTH_WEST.stand, 0, 0, "in"]);
});
