// Run after `yarn build`: node --test tests/fremennik-trials-step-interrupts.test.cjs
//
// Every timed step of The Fremennik Trials (a climb, a portal, a search, a cut, a carving, a spin, a pour, the pipe, the kegs, the doors,
// the tuning, the scroll), broken off on each of its ticks by a real death, both teleports and a move: from then on it gives, takes,
// says, animates and moves nothing, wherever the player went. Then the steps' own conditions, checked again as they finish.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const lab = require("./helpers/fremennik-trials-interrupts.cjs");
const { h, KEY, REGIONS, LUMBRIDGE, INTERRUPTIONS, TRIAL, bits, at, near, each, logout, send, clicks, clickObject, useOnObject, useOnItem, actor, amount, carried, onGround, saved } = lab;

let I, N;
before(async () => {
  await h.setup(REGIONS, { definitions: true });
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(h.teardown);

const SEER = { SEER: 1, MERCHANT: 2 }, IN_HOUSE = { trials: SEER, flags: 1 << 9 }, MAZE = { trials: { NAVIGATOR: 1 } }, BARD = { trials: { BARD: 1 } };
const click = (object, option) => (f) => clickObject(f, object, option);
const said = (text) => (f) => f.messages.some((message) => message.text.includes(text));
const stands = (tile) => (f) => at(f).join() === tile.join();
const holds = (item) => (f) => amount(f, I[item]) > 0;
const play = (item) => (f) => send(f, { type: "inventory_action", widgetId: 149 << 16, itemId: I[item], slot: f.player.getInventory().getSlotForItemId(I[item]), option: "Play", optionIndex: 0 });

const privateLoc = (id, x, y) => (f) => f.sent.includes(`${id}@${x},${y}`);

/** Step -> its player, its click, how long it takes, and what it has done by then. `still`: a walk off the tile ends it too. */
const STEPS = {
  "the house's west ladder": () => [{ ...IN_HOUSE, at: [2631, 3664, 0] }, click([4163, 2631, 3663]), 4, stands([2631, 3664, 2])],
  "the house's east ladder": () => [{ ...IN_HOUSE, at: [2636, 3664, 0] }, click([4164, 2636, 3663]), 4, stands([2636, 3664, 2])],
  "the cupboard": () => [{ ...IN_HOUSE, at: [2630, 3660, 2] }, click([4177, 2629, 3660]), 3, privateLoc(4178, 2629, 3660)],
  "the chest": () => [{ ...IN_HOUSE, at: [2635, 3661, 2] }, click([4167, 2635, 3660]), 3, privateLoc(4168, 2635, 3660)],
  "the bookcase": () => [{ ...IN_HOUSE, at: [2635, 3664, 2] }, click([4171, 2635, 3665]), 7, holds("RED_HERRING")],
  "the boxes": () => [{ ...IN_HOUSE, at: [2636, 3661, 2] }, click([4183, 2636, 3660]), 7, holds("MAGNET_2")],
  "the drain": () => [{ ...IN_HOUSE, at: [2630, 3662, 2], items: [I.FULL_JUG] }, (f) => useOnObject(f, I.FULL_JUG, [4175, 2629, 3662]), 4, holds("EMPTY_JUG")],
  "Peer's front door": () => [{ ...IN_HOUSE, at: [2631, 3667, 0] }, click([4165, 2631, 3667]), 5, stands([2631, 3666, 0])],
  "the maze's entrance": () => [{ ...MAZE, at: [2644, 3658, 0] }, click([4158, 2644, 3657]), 4, stands([2631, 10004, 0])],
  "the maze's first ladder": () => [{ ...MAZE, at: [2631, 10004, 0] }, click([4159, 2631, 10005]), 5, (f) => h.shown(f) !== null],
  "the maze's portal": () => [{ ...MAZE, at: [2631, 10003, 0] }, click([4150, 2631, 10002]), 5, stands([2642, 10017, 0])],
  "the maze's rope": () => [{ ...MAZE, at: [2654, 10026, 0] }, click([4161, 2655, 10027]), 5, (f) => h.shown(f) !== null],
  "the maze's exit": () => [{ ...MAZE, at: [2665, 10038, 0] }, click([4160, 2665, 10037]), 5, (f) => h.shown(f) !== null],
  "the swaying tree": () => [{ ...BARD, at: [2737, 3638, 0], items: [I.BRONZE_AXE], still: true }, click([4142, 2738, 3638]), 6, holds("BRANCH")],
  "carving the lyre": () => [{ ...BARD, items: [I.KNIFE, I.BRANCH] }, (f) => useOnItem(f, I.KNIFE, I.BRANCH), 3, holds("UNSTRUNG_LYRE")],
  "the wheel's Spin": () => [{ ...BARD, at: [2711, 3471, 1], items: [I.GOLDEN_FLEECE], still: true }, spin, 6, holds("GOLDEN_WOOL")],
  "the fleece on the wheel": () => [{ ...BARD, at: [2711, 3471, 1], items: [I.GOLDEN_FLEECE], still: true }, (f) => useOnObject(f, I.GOLDEN_FLEECE, [25824, 2710, 3471]), 8, holds("GOLDEN_WOOL")],
  "tuning the lyre": () => [{ ...BARD, items: [I.ENCHANTED_LYRE], still: true }, play("ENCHANTED_LYRE"), 17, said("perfectly tuned")],
  "the backstage door": () => [{ ...BARD, at: [2667, 3683, 0], items: [I.ENCHANTED_LYRE] }, click([4148, 2667, 3683]), 4, stands([2666, 3683, 0])],
  "the pipe": () => [{ trials: { REVELLER: 1 }, at: [2663, 3674, 0], items: [I.LIT_STRANGE_OBJECT], still: true }, click([4162, 2663, 3674]), 5, said("in the pipe")],
  "switching the kegs": () => [{ trials: { REVELLER: 1 }, flags: 1, items: [I.KEG_OF_BEER, I.LOW_ALCOHOL_KEG] }, (f) => useOnItem(f, I.LOW_ALCOHOL_KEG, I.KEG_OF_BEER), 3, said("refill it with low alcohol")],
  "the arena ladder": () => [{ trials: { WARRIOR: 1 }, at: [2671, 10098, 2] }, click([4188, 2672, 10099]), 5, stands([2666, 3694, 0])],
  "the balcony ladder": () => [{ trials: { WARRIOR: 2 }, at: [2667, 3692, 1] }, click([4189, 2667, 3694]), 6, stands([2666, 3694, 0])],
};
const spin = (f) => clickObject(f, [25824, 2710, 3471], 2);
function begin(t, setup) {
  const f = actor(t, setup), sender = f.player.getPacketSender(), sendObject = sender.sendObject.bind(sender), chat = f.player.forceChat.bind(f.player);
  f.sent = [];
  f.shouts = [];
  sender.sendObject = (object, ...rest) => { f.sent.push(`${object.getId()}@${object.getLocation().getX()},${object.getLocation().getY()}`); return sendObject(object, ...rest); };
  f.player.forceChat = (text) => { f.shouts.push(text); return chat(text); };
  f.messages.length = 0;
  return f;
}
/** "I can't reach that!" is the click's own walk, cut off before the step began. */
const NOISE = /^Oh dear|music track|gravestone|items|^I can't reach that/i;
/** All that a step could still do. The death's and the teleport's own animations and messages are not the step's. */
const trace = (f) => ({ saved: saved(f), line: h.shown(f)?.text ?? null, shouts: f.shouts.length, messages: f.messages.map(({ text }) => text).filter((text) => !NOISE.test(text)) });

for (const [name, make] of Object.entries(STEPS)) {
  test(`${name}: broken off on any tick, it does nothing more`, async () => {
    const [setup, start, length, done] = make();
    await each(async (t) => {
      const f = begin(t, setup);
      await start(f);
      for (let i = 0; i < length + 2 && !done(f); i++) h.tick(f);
      assert.ok(done(f), `left alone it is done; at ${at(f)}, ${JSON.stringify(f.messages.slice(-3))}, ${carried(f)}`);
    });
    for (let tick = 0; tick <= length; tick++) for (const [exit, interrupt] of Object.entries(INTERRUPTIONS)) await each(async (t) => {
      const f = begin(t, setup);
      await start(f);
      h.ticks(f, tick);
      const line = h.shown(f), what = `${exit} on tick ${tick}`;
      interrupt(f);
      const was = trace(f), pack = carried(f), ground = onGround(f);
      let away = false;
      for (let i = 0; i < 14; i++) {
        h.tick(f);
        away ||= near(f, LUMBRIDGE);
        if (away) assert.ok(near(f, LUMBRIDGE), `${what}: pulled back to ${at(f)}`);
        const now = trace(f);
        // A line already up may stay on screen until it is continued or the landing closes it.
        if (line && now.line === null) now.line = was.line;
        assert.deepEqual(now, was, what);
      }
      assert.ok(away, `${what}: still at ${at(f)}`);
      if (exit !== "death") {
        assert.ok(carried(f).every((item) => pack.includes(item)), `${what}: ${carried(f)}`);
        assert.deepEqual(onGround(f), ground, what);
      }
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
      assert.equal(f.player.hasFlag(h.core.MovementQueue?.IGNORE_CLIPPING_FLAG ?? "movement:ignore-clipping"), false, `${what}: walks through walls`);
    });
    for (let tick = 0; tick <= length; tick++) await each(async (t) => {
      const f = begin(t, setup);
      await start(f);
      h.ticks(f, tick);
      const was = trace(f), pack = carried(f), stood = at(f);
      logout(f);
      h.ticks(f, 14);
      assert.deepEqual(trace(f), was, `a logout on tick ${tick}`);
      assert.deepEqual(carried(f), pack, `a logout on tick ${tick}`);
      assert.deepEqual(at(f), stood, `a logout on tick ${tick}`);
    });
    if (setup.still) await each(async (t) => {
      const f = begin(t, setup);
      await start(f);
      h.tick(f);
      if (done(f)) return;
      const was = saved(f), pack = carried(f), [x, y, z] = at(f);
      f.player.moveTo(new h.core.Location(x + 1, y, z));
      h.ticks(f, length + 3);
      assert.deepEqual(saved(f), was, "one tile off");
      assert.deepEqual(carried(f), pack, "one tile off");
    });
  });
}

test("a walk clicked while cutting or spinning ends it, by the client's own packet", async () => {
  for (const name of ["the swaying tree", "the wheel's Spin"]) await each(async (t) => {
    const [setup, start] = STEPS[name]();
    const f = begin(t, setup);
    await start(f);
    h.tick(f);
    const pack = carried(f), [x, y] = at(f);
    await send(f, { type: "move", worldX: x, worldY: y - 2, modifierFlags: 0 });
    h.ticks(f, 8);
    assert.notDeepEqual(at(f).slice(0, 2), [x, y], `${name}: walked`);
    assert.deepEqual(carried(f), pack, name);
  });
});

test("the axe, the knife, the levels and the room are checked again as the branch falls and the lyre is carved", async () => {
  const { Skill } = h.core;
  const drop = (item) => (f) => f.player.getInventory().deleteNumber(I[item], 1);
  const lower = (skill) => (f) => f.player.getSkillManager().setCurrentLevel(Skill[skill], 39, false);
  const fill = (f) => { while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new h.core.Item(I.LOBSTER, 1), false); };
  const cases = [["the swaying tree", "BRANCH", [drop("BRONZE_AXE"), lower("WOODCUTTING"), fill]], ["carving the lyre", "UNSTRUNG_LYRE", [drop("KNIFE"), lower("CRAFTING"), drop("BRANCH")]]];
  for (const [name, made, changes] of cases) for (const [index, change] of changes.entries()) await each(async (t) => {
    const [setup, start, length] = STEPS[name]();
    const f = begin(t, setup), was = saved(f).xp;
    await start(f);
    change(f);
    h.ticks(f, length + 2);
    assert.equal(amount(f, I[made]), 0, `${name}, change ${index}`);
    assert.equal(saved(f).xp, was, `${name}, change ${index}`);
  });
});

test("the pipe takes one lit object, however often it is clicked", async () => {
  for (const clicksMade of [2, 3]) await each(async (t) => {
    const f = begin(t, { trials: { REVELLER: 1 }, at: [2663, 3674, 0], items: [I.LIT_STRANGE_OBJECT, I.LIT_STRANGE_OBJECT] });
    for (let i = 0; i < clicksMade; i++) await clickObject(f, [4162, 2663, 3674]);
    h.tick(f);
    await clickObject(f, [4162, 2663, 3674]);
    h.ticks(f, 6);
    assert.equal(amount(f, I.LIT_STRANGE_OBJECT), 1, `${clicksMade} clicks`);
    assert.equal(f.messages.filter(({ text }) => text.includes("in the pipe")).length, 1);
  });
});

test("the lit object's fuse waits for a player who is dying, and burns nobody it is not carried by", async () => {
  const random = Math.random;
  for (const before of [1, 2, 3]) await each(async (t) => {
    const f = begin(t, { trials: { REVELLER: 1 }, items: [I.TINDERBOX, I.STRANGE_OBJECT] });
    Math.random = () => 0;
    try { await useOnItem(f, I.TINDERBOX, I.STRANGE_OBJECT); } finally { Math.random = random; }
    h.ticks(f, 117 - before);
    f.shouts.length = 0;
    INTERRUPTIONS.death(f);
    for (let i = 0; i < 5 && f.player.isDyingReturn(); i++) {
      h.tick(f);
      if (f.player.isDyingReturn()) assert.ok(!f.shouts.includes("Ow!"), `${before} ticks before`);
    }
  });
});

test("the entrance message of the battleground is not said to one who has left it", async () => {
  for (const [exit, interrupt] of Object.entries(INTERRUPTIONS)) for (let tick = 0; tick < 3; tick++) await each(async (t) => {
    const f = begin(t, { trials: { WARRIOR: 1 }, at: [2666, 3694, 0] });
    await clickObject(f, [4187, 2667, 3694], 2);
    for (let i = 0; i < 5 && at(f)[2] !== 2; i++) h.tick(f);
    assert.equal(at(f)[2], 2, "in the arena");
    h.ticks(f, tick);
    interrupt(f);
    let left = exit === "a forced move"; // from its start
    for (let i = 0; i < 12; i++) {
      const heard = f.messages.length;
      left ||= at(f)[2] !== 2;
      h.tick(f);
      if (left) assert.ok(!f.messages.slice(heard).some(({ text }) => /battleground/.test(text)), `${exit}, ${tick}`);
    }
  });
});

test("the scroll left by a teleport, a death or a move: named and paid, but no Brundt in Lumbridge", async () => {
  for (const [exit, interrupt] of Object.entries(INTERRUPTIONS)) for (const wait of [0, 1, 4]) await each(async (t) => {
    const f = begin(t, { stage: 7 });
    f.player.setAttribute(`${KEY}trials`, bits(Object.fromEntries(Object.keys(TRIAL).map((name) => [name, 2]))));
    await h.talk(f, h.spawn(f, N.BRUNDT_THE_CHIEFTAIN, [2660, 3669, 0]));
    for (let i = 0; i < 12 && h.stage(f) !== 8; i++) await h.continueLine(f);
    assert.equal(h.stage(f), 8);
    h.ticks(f, wait);
    const heard = f.said.length;
    interrupt(f);
    h.ticks(f, 20);
    assert.ok(Number(f.player.getAttribute(`${KEY}name`)) > 0, `${exit}: named`);
    assert.deepEqual(f.said.slice(heard).filter(({ text }) => text.startsWith("From this day onward")), [], `${exit}, ${wait}`);
    await send(f, { type: "interface_close" }); // a bare move leaves the scroll up
    h.tick(f);
    const request = { player: f.player, hold: false };
    h.PM.emitCustomEvent("skill-level-up:hold", request);
    assert.equal(request.hold, false, `${exit}: the level-ups come`);
  });
});
