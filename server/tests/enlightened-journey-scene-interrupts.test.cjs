// Run after `yarn build`: node --test tests/enlightened-journey-scene-interrupts.test.cjs
//
// The two experiments and the basket scene, broken off on each tick: a real death, a teleport, a move by something else, a
// logout, and the clicks that must do nothing.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, LUMBRIDGE, FADE, INTERRUPTIONS, at, musicHeld, each, left, logout, clean, equip, clicksDoNothing } = require("./helpers/enlightened-journey-interrupts.cjs");

const AUGUSTE = 4715, AUGUSTE_AT = [2810, 3356, 0], BESIDE = [2809, 3355, 0];
const FLAGS = "quest.enlightened_journey.flags";
let I;

before(async () => {
  h.key = "enlightened_journey";
  await h.setup([[2808, 3355], LUMBRIDGE], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const TRANSCRIPT = "making-the-basket-frame";
const SCENES = {
  "first experiment": { stage: 20, next: 40, items: () => [I.ORIGAMI_BALLOON], picks: [], opens: "Wonderful! I'll take that, and we'll conduct our first experiment.", ends: "We're doomed." },
  "second experiment": { stage: 40, next: 60, items: () => [I.PAPYRUS, I.PAPYRUS, I.POTATOES_10_], picks: ["Yes, I have them here."], opens: "Commendable. If I may have those, I will construct this experiment.", ends: "Well, that went down like a lead balloon." },
  basket: { stage: 80, next: 90, items: () => Array(12).fill(I.WILLOW_BRANCH) },
};

function sceneActor(t, { stage, items }) {
  const f = h.actor(t, { at: BESIDE, done: [], stage, items: items(), attributes: { [FLAGS]: 63, "account:onboarded": true } });
  h.ticks(f, 3);
  return f;
}

/** Continues lines and answers menus until `until` shows. */
async function playTo(f, until, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 150; i++) {
    const line = h.shown(f);
    if (line?.text === until) return;
    if (!line) h.tick(f);
    else if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
  }
  assert.fail(`never shown: ${until}; said ${JSON.stringify(f.said.slice(-3))}`);
}

/** The scene's first tick: the line that starts it has been continued. */
async function begin(f, { opens, picks }) {
  if (!opens) {
    h.QuestRuntime.startTranscript(h.PM.createApi("EnlightenedJourneyInterrupts"), f.player, AUGUSTE, "Enlightened Journey", TRANSCRIPT);
    return h.continueLine(f);
  }
  await h.talk(f, h.spawn(f, AUGUSTE, AUGUSTE_AT));
  await playTo(f, opens, picks);
  await h.continueLine(f);
}
const inCopy = (f) => f.player.getPrivateArea() !== null;

for (const [scene, setup] of Object.entries(SCENES)) {
  for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) {
    test(`${scene}, ${name} on each of its ticks: the player is let go, and the stage moves on only by the scene's own step`, async (t) => {
      const length = setup.opens ? 26 : 23;
      for (let ticks = 0; ticks < length; ticks++) await each(async (t) => {
        const f = sceneActor(t, setup);
        await begin(f, setup);
        h.ticks(f, ticks);
        const stage = h.stage(f);
        const what = `${name} at tick ${ticks}`;
        left(f, interrupt, what);
        assert.equal(h.stage(f), stage, what);
        assert.equal(inCopy(f), false, what);
      });
    });

    if (!setup.ends) continue;
    test(`${scene}, ${name} on each tick after its last line: no fade, music or hold follows`, async (t) => {
      for (let ticks = 0; ticks <= 14; ticks++) await each(async (t) => {
        const f = sceneActor(t, setup);
        await begin(f, setup);
        await playTo(f, setup.ends, setup.picks);
        await h.continueLine(f);
        h.ticks(f, ticks);
        const stage = h.stage(f);
        left(f, interrupt, `${name} ${ticks} ticks after the last line`);
        assert.equal(h.stage(f), stage);
      });
    });
  }

  for (const [name, interrupt] of Object.entries({ "a logout": () => {}, "a logout while dying": INTERRUPTIONS.death, "a logout while teleporting": INTERRUPTIONS.teleport })) test(`${scene}: ${name} on each tick lets go of the player on Entrana`, async (t) => {
    for (let ticks = 0; ticks < 24; ticks++) await each(async (t) => {
      const f = sceneActor(t, setup);
      await begin(f, setup);
      h.ticks(f, ticks);
      const before = h.stage(f);
      interrupt(f);
      logout(f);
      assert.ok(Math.abs(at(f)[0] - 2808) < 5 && Math.abs(at(f)[1] - 3355) < 5, `${ticks}: ${at(f)}`);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, String(ticks));
      assert.equal(musicHeld(f), false, String(ticks));
      assert.equal(h.stage(f), before, `${ticks}: the stage`);
      h.ticks(f, 20);
      assert.equal(h.stage(f), before, "nothing runs on");
    });
  });

  test(`${scene}: no click on any of its ticks changes a thing: a walk, Escape, the run orb, prayers, gear, an emote, a teleport`, async (t) => {
    const f = sceneActor(t, setup);
    equip(f);
    await begin(f, setup);
    for (let i = 0; i < 120; i++) {
      if (h.stage(f) === setup.next && !inCopy(f) && !f.player.getMovementQueue().isMovementBlocked()) break;
      const [x, y] = at(f), blocked = f.player.getMovementQueue().isMovementBlocked();
      assert.equal(blocked, true, `held at ${i}`);
      const line = h.shown(f)?.text;
      await clicksDoNothing(f, `at ${i}`);
      assert.equal(h.core.TeleportHandler.checkReqs(f.player, new h.core.Location(...LUMBRIDGE, 0)), false);
      assert.deepEqual(at(f), [x, y]);
      assert.equal(h.shown(f)?.text, line, "the line stays");
      if (line) await h.continueLine(f);
      else h.tick(f);
    }
    assert.equal(h.stage(f), setup.next);
    h.ticks(f, 15);
    clean(f, "over");
  });
}

test("a server stop on any tick of a scene: the next login is on Entrana's real map", async () => {
  const EXIT = "quest.enlightened_journey.scene-exit";
  for (const setup of Object.values(SCENES)) for (let ticks = 0; ticks < 24; ticks++) await each(async (t) => {
    const f = sceneActor(t, setup);
    await begin(f, setup);
    h.ticks(f, ticks);
    const saved = f.player.getAttribute(EXIT) ?? null, [x, y] = inCopy(f) ? saved ?? [] : at(f);
    assert.ok(Math.abs(x - 2808) < 5 && Math.abs(y - 3355) < 5, `${ticks}: ${x}, ${y}`);
  });
});

test("the second experiment begun at once after the first: the first's fade in and music stay out of it", async (t) => {
  const f = sceneActor(t, SCENES["first experiment"]);
  await begin(f, SCENES["first experiment"]);
  await playTo(f, SCENES["first experiment"].ends);
  await h.continueLine(f);
  while (h.stage(f) !== 40) h.tick(f);
  for (const id of SCENES["second experiment"].items()) f.player.getInventory().add(new h.core.Item(id, 1), false);
  assert.equal(musicHeld(f), true, "the first's silence");
  const fades = [];
  const sender = f.player.getPacketSender(), mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    if (group === FADE) fades.push([f.tick, options.postScripts[0].args[3] === 255 ? "in" : "out"]);
    return mount(uid, group, type, options);
  };
  // Straight into the scene: the talk's own ticks would let the first one clear.
  const text = SCENES["second experiment"].opens;
  const request = { player: f.player, startedOn: f.player.getLocation().clone(), npcId: AUGUSTE, step: { npc: text }, text, playing: { page: "Enlightened Journey" }, skip: false };
  h.PM.emitCustomEvent("npc-dialogue:line", request);
  assert.equal(typeof request.after, "function", "the line starts the scene");
  request.after();
  const began = f.tick;
  assert.equal(musicHeld(f), false);
  while (!inCopy(f)) { h.tick(f); assert.ok(f.tick < began + 5); }
  h.ticks(f, 3);
  assert.deepEqual(fades, [[began, "out"], [began + 5, "in"]], "its own two only");
});
