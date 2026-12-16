// Run after `yarn build`: node --test tests/brother-tranquility.test.cjs
// Brother Tranquility after The Great Brain Robbery: Transport and the end of his talk carry the player between
// Mos Le'Harmless and Harmony Island (rsprox 3032 ticks 91-97, rsprox 3030 ticks 5055-5144 and 5199-5297, both
// revision 231; varbit busy from rsprox 1134 ticks 10307-10312), and a player sees one of him at each place.
// Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const COMPLETE = 20;
const WORLD = { mos: [1953, [3681, 2963, 0]], harmony: [1954, [3787, 2824, 0]], basement: [1964, [3786, 9224, 0]] };
const BESIDE = { mos: [3680, 2963, 0], harmony: [3786, 2824, 0], basement: [3787, 9224, 0] };
const ZOMBIE = 550, HUMAN = 551, BRAINLESS = 552;
const TALK_TO = 1, TRANSPORT = 3;
const BUSY = 12393;
let core;

before(async () => {
  h.key = "great_brain_robbery";
  await h.setup([[3681, 2963], [3787, 2824], [3787, 9224]]);
  core = h.core;
});
after(() => h.teardown());

/** A player beside the world's Brother Tranquility of `place`, with the area sounds recorded. */
function actor(t, place, stage, at = BESIDE[place]) {
  const f = h.actor(t, { stage, at, done: [] });
  f.npc = h.spawn(f, ...WORLD[place]);
  f.areaSounds = [];
  const playAreaSoundAt = core.Sounds.playAreaSoundAt;
  t.mock.method(core.Sounds, "playAreaSoundAt", function (mobile, sound, range) {
    if (mobile === f.player) f.areaSounds.push({ tick: f.tick, id: sound.getId?.() ?? sound.id, range });
    return playAreaSoundAt.call(this, mobile, sound, range);
  });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  return f;
}
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const busy = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === BUSY);
const casts = (f) => f.animations.filter(({ id }) => id === 714);

/** Ticks until the player has moved and returns that tick. */
function landing(f) {
  const from = at(f).join();
  for (let i = 0; i < 12; i++) {
    h.tick(f);
    if (at(f).join() !== from) return f.tick;
  }
  assert.fail("the player went nowhere");
}

/** The cast and the landing five ticks on, at `to`. */
function assertTrip(f, landed, to) {
  assert.equal(casts(f).length, 1, "human_castteleport once");
  const cast = casts(f)[0].tick;
  assert.equal(landed - cast, 5);
  assert.deepEqual(at(f), to);
  assert.deepEqual(f.areaSounds.filter(({ id }) => id === 200), [{ tick: cast, id: 200, range: 10 }]);
  assert.deepEqual(busy(f).map(({ tick, args }) => [tick, args[1]]), [[cast, 1], [landed, 0]]);
}

for (const [from, to] of [["mos", [3785, 2826, 0]], ["harmony", [3678, 2963, 0]]]) {
  test(`Transport from ${from} casts without a talk and lands on ${to.join()}${from === "harmony" ? " (ours: as at Mos Le'Harmless)" : ""}`, async (t) => {
    const f = actor(t, from, COMPLETE);
    await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: TRANSPORT }]);
    const landed = landing(f);
    assertTrip(f, landed, to);
    assert.deepEqual(f.said, []);
    assert.deepEqual(f.messages.filter(({ text }) => !/music track/.test(text)), []);
  });
}

test("a walked-up Transport casts the tick after the player arrives (rsprox 3032 ticks 91-92)", async (t) => {
  const f = actor(t, "mos", COMPLETE, [3677, 2963, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: TRANSPORT }]);
  let last = at(f).join(), step = null;
  for (let i = 0; i < 12 && !casts(f).length; i++) {
    h.tick(f);
    if (at(f).join() !== last) { step = f.tick; last = at(f).join(); }
  }
  assert.equal(casts(f)[0]?.tick, step + 1);
});

const SHARED = [
  "PLAYER: How's your head feeling?",
  "Brother Tranquility: A lot better, thanks. Can I help you with anything?",
  "PLAYER: Not really. I was just popping by to see how you were all getting on and possibly help cull some of the zombies.",
  "Brother Tranquility: Your concern is most gratifying. Saradomin be with you.",
];

for (const { place, question, refusal, to } of [
  { place: "mos", question: "Would you like me to take you to Harmony?", refusal: "Not at the moment, thanks.", to: [3785, 2826, 0] },
  { place: "harmony", question: "Do you want me to take you back to Mos Le'Harmless?", refusal: "Not right now, thanks.", to: [3678, 2963, 0] },
]) {
  const asked = [...SHARED, `Brother Tranquility: ${question}`, `MENU[Select an option]: Yes, please.|${refusal}`];

  test(`the talk after the quest at ${place} offers the other island, and "Yes, please." goes there a tick after the chat closes`, async (t) => {
    const f = actor(t, place, COMPLETE);
    assert.deepEqual(await h.converse(f, () => h.talk(f, f.npc, TALK_TO)), asked);
    assert.ok(f.said.filter(({ who }) => who === "Brother Tranquility").every(({ npcId }) => npcId === HUMAN), "the healed monk's head");
    await h.choose(f, "Yes, please.");
    assert.deepEqual(casts(f), [], "not on the answer's own tick");
    const answered = f.tick;
    const landed = landing(f);
    assert.equal(casts(f)[0].tick, answered + 1);
    assertTrip(f, landed, to);
  });

  test(`refusing at ${place} moves nobody`, async (t) => {
    const f = actor(t, place, COMPLETE);
    const said = await h.converse(f, () => h.talk(f, f.npc, TALK_TO), [refusal]);
    assert.deepEqual(said, [...asked, "PLAYER: Not at the moment, thanks."]);
    h.ticks(f, 8);
    assert.deepEqual(at(f), BESIDE[place]);
    assert.deepEqual(casts(f), []);
  });
}

test("before the quest is complete Transport talks (ours)", async (t) => {
  const f = actor(t, "mos", 0);
  await h.talk(f, f.npc, TRANSPORT);
  const byTransport = h.shown(f);
  assert.ok(byTransport, "a talk opened");
  const g = actor(t, "mos", 0);
  await h.talk(g, g.npc, TALK_TO);
  assert.deepEqual(byTransport, h.shown(g));
  assert.deepEqual(casts(f), []);
});

/** The forms of Brother Tranquility `f` sees at `place`: the world's, and the player's own. */
function seen(f, place) {
  const [id, [x, y]] = WORLD[place];
  const world = core.CacheDefinitions.resolveNpc(id, f.player.getPacketSender())?.id;
  const own = [...core.World.getNpcs(), ...core.World.getAddNPCQueue()].filter((npc) => npc?.getOwner?.() === f.player
    && [ZOMBIE, HUMAN, BRAINLESS].includes(npc.getId()) && npc.getLocation().getDistance(new core.Location(x, y, 0)) <= 3);
  return [...(world === undefined ? [] : [world]), ...new Set(own)].map((npc) => npc.getId?.() ?? npc);
}

test("a player sees one Brother Tranquility at each place, and nobody in the basement from the operation on", (t) => {
  for (let stage = 0; stage <= COMPLETE; stage++) {
    const f = h.actor(t, { stage, at: BESIDE.mos, done: [] });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    const form = stage >= 17 ? HUMAN : ZOMBIE;
    assert.deepEqual(seen(f, "mos"), [form], `Mos Le'Harmless at ${stage}`);
    assert.deepEqual(seen(f, "harmony"), [form], `Harmony at ${stage}`);
    assert.deepEqual(seen(f, "basement"), stage >= 17 ? [] : [BRAINLESS], `the mill basement at ${stage}`);
  }
});

test("his brainless body in the basement only babbles and never moves the quest", async (t) => {
  const babble = /^Brother Tranquility: (Glabburbleglubble\.\.\.|Blubblelubblebubblelubble\.\.\.|Plib!|Blublublubluh\.\.\.)$/;
  for (let stage = 0; stage <= 16; stage++) {
    const f = actor(t, "basement", stage);
    const said = await h.converse(f, () => h.talk(f, f.npc, TALK_TO));
    assert.equal(said.length, 2, `stage ${stage}: ${said}`);
    assert.match(said[0], babble);
    assert.equal(f.said[0].npcId, BRAINLESS, "his body's head");
    assert.equal(said[1], "PLAYER: Wow, without a brain, these monks seem a lot less holy all of a sudden...");
    assert.equal(h.stage(f), stage);
    assert.deepEqual(at(f), BESIDE.basement);
  }
});

for (const [what, interrupt] of [
  ["dies", (f) => f.player.setHitpoints(0)],
  ["starts another teleport", (f) => core.TeleportHandler.teleport(f.player, new core.Location(3213, 3424, 0), core.TeleportType.NORMAL, false)],
]) {
  test(`a player who ${what} in the tick before the cast is not carried`, async (t) => {
    const f = actor(t, "harmony", COMPLETE);
    await h.converse(f, () => h.talk(f, f.npc, TALK_TO));
    await h.choose(f, "Yes, please.");
    interrupt(f);
    const started = casts(f).length;
    h.ticks(f, 12);
    assert.equal(casts(f).length, started, "no cast of his");
    assert.notDeepEqual(at(f), [3678, 2963, 0]);
  });
}
