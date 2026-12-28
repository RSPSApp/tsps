// Run after `yarn build`: node --test tests/brother-tranquility.test.cjs
// Brother Tranquility after The Great Brain Robbery: Transport and the end of his talk carry the player between
// Mos Le'Harmless and Harmony Island (rsprox 3032 ticks 91-97, rsprox 3030 ticks 5055-5144 and 5199-5297, both
// revision 231; varbit busy from rsprox 1134 ticks 10307-10312), and a player sees one of him at each place.
// Dr Fenkenstrain in Harmony's mill basement is the world's one too.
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
const ANCHOR = 10887, BROKEN = 10888, COINS = 995, BOOK = 7144;
let core;

before(async () => {
  h.key = "great_brain_robbery";
  await h.setup([[3681, 2963], [3787, 2824], [3787, 9224]]);
  core = h.core;
});
after(() => h.teardown());

/** A player beside the world's Brother Tranquility of `place`, with the area sounds recorded. */
function actor(t, place, stage, at = BESIDE[place], items = [ANCHOR]) {
  const f = h.actor(t, { stage, at, items, done: [] });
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

test("before the quest is started Transport talks (ours)", async (t) => {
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

// The quest's trips land where the later ones do (RSProx 20261225T122747-4522a0d ticks 1097 and 1380).
const TO_MOS = [3678, 2963, 0], TO_HARMONY = [3785, 2826, 0];
/** What accepting his trip does during the quest: the stage, the stage after it, and where it goes from each place. */
const QUEST_TRIPS = [
  { stage: 1, after: 1, mos: TO_HARMONY, harmony: TO_MOS },
  { stage: 5, after: 5, mos: TO_HARMONY, harmony: BESIDE.harmony },
  { stage: 6, after: 7, mos: TO_HARMONY, harmony: TO_MOS },
  ...[7, 8, 9, 10, 11, 12, 13].map((stage) => ({ stage, after: stage, mos: TO_HARMONY, harmony: TO_MOS })),
  { stage: 14, after: 15, mos: TO_HARMONY, harmony: BESIDE.harmony }, // ours: he is where the doctor went already
  { stage: 15, after: 15, mos: TO_HARMONY, harmony: TO_MOS },
  { stage: 16, after: 16, mos: TO_HARMONY, harmony: TO_MOS },
  { stage: 17, after: 18, mos: TO_HARMONY, harmony: TO_MOS }, // the good news itself sets 18
  { stage: 18, after: 18, mos: TO_HARMONY, harmony: TO_MOS },
];
/** From the doctor's arrival on Transport needs no talk (tick 3450). */
const NO_TALK_FROM = 15;

/** What his talk at Mos Le'Harmless asks for before the gas: the book, read, and a worn holy symbol. */
function readyForTheGas(f) {
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.PRAYER_BOOK_2, 1), false);
  f.player.setAttribute("quest.great_brain_robbery.book-read", true);
  f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.HOLY_SYMBOL, 1));
}

for (const { stage, after: wanted, ...trips } of QUEST_TRIPS) {
  test(`his trip at stage ${stage} never moves the quest back, from both places, by Talk-to and Transport`, async (t) => {
    for (const [place, to] of Object.entries(trips)) {
      for (const option of [TALK_TO, TRANSPORT]) {
        const f = actor(t, place, stage);
        if (stage === 5) readyForTheGas(f);
        if (option === TRANSPORT && stage >= NO_TALK_FROM) {
          await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: option }]);
          assertTrip(f, landing(f), to);
          assert.deepEqual([h.stage(f), f.said], [stage, []]);
          continue;
        }
        const said = await h.converse(f, () => h.talk(f, f.npc, option));
        if (stage === 5) {
          assert.equal(h.shown(f), null, `no menu at ${place}`);
          if (place === "mos") {
            assert.equal(said[0], "Brother Tranquility: Do you have the book?");
            assert.equal(said.at(-1), "Brother Tranquility: Excellent! Back to Harmony!");
            h.ticks(f, 5);
          }
          assert.match(`${f.said.at(-1).who}: ${f.said.at(-1).text}`, /: Quickly, the pirates have released the gas!/, "as he lands");
          assert.equal(h.stage(f), wanted);
          assert.deepEqual(at(f), to, `${place}, option ${option}`);
          continue;
        }
        if (stage === 1 && place === "mos") { // ticks 1113-1114: he asks nothing again
          assert.deepEqual(said, ["Brother Tranquility: Hello there, all ready to go to the island?", "Brother Tranquility: I'll just transport us there now."]);
          h.ticks(f, 5);
          assert.deepEqual([h.stage(f), at(f)], [wanted, to]);
          continue;
        }
        const what = `stage ${stage} at ${place}, option ${option}: ${said.at(-2)}`;
        const yes = h.shown(f).text.split("|")[0];
        assert.match(yes, stage === 1 ? /^Could you take me back to port\?$/ : /^Yes,? please\.$/, what);
        if (stage >= 15 && place === "mos") assert.match(said.at(-2), /take you (to Harmony|back to the island)\?$/, what);
        await h.converse(f, () => h.choose(f, yes));
        h.ticks(f, 6);
        assert.equal(h.stage(f), wanted, what);
        assert.deepEqual(at(f), to, what);
      }
    }
  });
}

test("at stage 5 at port without the book he sends the player for it", async (t) => {
  const f = actor(t, "mos", 5);
  const said = await h.converse(f, () => h.talk(f, f.npc, TALK_TO));
  assert.equal(said.at(-1), "Brother Tranquility: Oh, well hurry to the Edgeville Monastery and get it. We haven't got a moment to lose!");
  assert.equal(h.stage(f), 5);
  assert.deepEqual(at(f), BESIDE.mos);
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

const DOCTOR = { id: 1955, form: 1269, at: [3784, 9225, 0], beside: [3784, 9224, 0] };
const IMPLEMENTS = [10893, 10894, 10895, 10895, 10895, 2347]; // the clamp, the tongs, three bell jars and the hammer
const SKULL_STAPLE = 10904;

test("a player sees one Dr Fenkenstrain on Harmony, from his shipment on", (t) => {
  for (let stage = 0; stage <= COMPLETE; stage++) {
    const f = h.actor(t, { stage, at: DOCTOR.beside, done: [] });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    const world = core.CacheDefinitions.resolveNpc(DOCTOR.id, f.player.getPacketSender())?.id;
    const own = [...core.World.getNpcs(), ...core.World.getAddNPCQueue()].filter((npc) => npc?.getOwner?.() === f.player && npc.getId() === DOCTOR.form);
    assert.deepEqual([world, own.length], [stage >= 14 ? DOCTOR.form : undefined, 0], `stage ${stage}`);
  }
});

/** Talks to the world's Dr Fenkenstrain at `stage` to the end; his head is on every line of his. */
async function doctorTalk(f) {
  const said = await h.converse(f, () => h.talk(f, f.npc, TALK_TO));
  assert.ok(f.said.filter(({ who }) => who === "Dr Fenkenstrain").every(({ npcId }) => npcId === DOCTOR.form), "his head");
  return said;
}
function besideDoctor(t, stage) {
  const f = h.actor(t, { stage, at: DOCTOR.beside, done: ["creature_of_fenkenstrain"] });
  f.npc = h.spawn(f, DOCTOR.id, DOCTOR.at);
  return f;
}

test("the world's Dr Fenkenstrain lists his equipment, takes it and operates", async (t) => {
  const f = besideDoctor(t, 15);
  const list = await doctorTalk(f);
  assert.equal(list[0], "Dr Fenkenstrain: You teleported me! Twice!");
  assert.ok(list.includes("Dr Fenkenstrain: I will need a cranial clamp, a pair of brain tongs, three bell jars and at least thirty skull staples."));
  assert.deepEqual(await doctorTalk(f), ["Dr Fenkenstrain: When you have all the equipment I asked for, come and see me so we can begin the procedure."]);

  h.quest().setStage(f.player, 16);
  const inventory = f.player.getInventory();
  for (const id of IMPLEMENTS) inventory.add(new core.Item(id, 1), false);
  inventory.add(new core.Item(SKULL_STAPLE, 30), false);
  await doctorTalk(f);
  h.ticks(f, 6);
  assert.equal(h.stage(f), 17);
  assert.equal(inventory.getAmount(SKULL_STAPLE), 0);
  assert.ok((await doctorTalk(f)).some((line) => line.startsWith("Dr Fenkenstrain: ")), "and talks once it is done");
});

test("the world's Dr Fenkenstrain has his talk after the quest", async (t) => {
  const said = await doctorTalk(besideDoctor(t, COMPLETE));
  assert.deepEqual(said.slice(0, 2), ["PLAYER: How are things going, doctor?",
    "Dr Fenkenstrain: After talking with these monks and seeing your efforts to save them...I'm starting to regret my past actions."]);
});

// The Barrelchest anchor (Wiki 15419327): he hands over a broken one (Transcript:Brother Tranquility 15255919,
// rsprox 3030 tick 4859) and Smith repairs it. The recording has "earlier, I thought" where the Wiki transcript (the
// generated dialogue) has "earlier. I thought"; the test follows the generated data until it is regenerated.
const HANDOVER = "Brother Tranquility: This washed up on the beach earlier. I thought you could get it fixed by Smithing Smith in Mos Le'Harmless. It could be valuable.";
const count = (f, id) => f.player.getInventory().getAmount(id);

test("with no anchor he hands over a broken one as his line shows, then offers the trip, and only once", async (t) => {
  const f = actor(t, "mos", COMPLETE, BESIDE.mos, []);
  await h.talk(f, f.npc, TALK_TO);
  await h.continueLine(f);
  assert.equal(count(f, BROKEN), 0, "not before he offers it");
  await h.continueLine(f);
  assert.equal(count(f, BROKEN), 1);
  assert.equal(`${f.said.at(-1).who}: ${f.said.at(-1).text}`, HANDOVER);
  const rest = await h.converse(f, async () => {}, ["Not at the moment, thanks."]);
  assert.deepEqual(rest.filter((line) => !line.startsWith("MENU")),
    ["PLAYER: Thanks.", "Brother Tranquility: Would you like me to take you to Harmony?", "PLAYER: Not at the moment, thanks."]);
  assert.ok(!(await h.converse(f, () => h.talk(f, f.npc, TALK_TO))).includes(HANDOVER));
  assert.equal(count(f, BROKEN), 1);
});

for (const [where, hold] of [["banked", (f) => f.player.getBank(0).add(new core.Item(ANCHOR, 1), false)],
  ["worn", (f) => f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(ANCHOR, 1))]]) {
  test(`a ${where} anchor counts as having one`, async (t) => {
    const f = actor(t, "mos", COMPLETE, BESIDE.mos, []);
    hold(f);
    assert.ok(!(await h.converse(f, () => h.talk(f, f.npc, TALK_TO))).includes(HANDOVER));
    assert.equal(count(f, BROKEN), 0);
  });
}

test("the Barrelchest drops the broken anchor", (t) => {
  const f = actor(t, "harmony", 18, BESIDE.harmony, []);
  const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const dropped = [];
  t.mock.method(ItemOnGroundManager, "registerLocation", (_player, item) => dropped.push(item.getId()));
  h.PM.emitNpcDeath({ killer: f.player, npc: h.spawn(f, core.NpcIdentifiers.BARRELCHEST, [3787, 2826, 0]), npcId: core.NpcIdentifiers.BARRELCHEST, location: new core.Location(3814, 2843, 0) });
  assert.deepEqual(dropped, [BROKEN]);
});

async function smith(t, items, coins) {
  const f = h.actor(t, { stage: COMPLETE, at: [3689, 2954, 0], items, done: [] });
  if (coins) f.player.getInventory().add(new core.Item(COINS, coins), false);
  const npc = h.spawn(f, 4018, [3689, 2955, 0]);
  const said = await h.converse(f, () => h.talk(f, npc, TALK_TO), ["I have this anchor, can you fix it?", "Yes please."]);
  return { f, said };
}

test("Smith repairs the broken anchor for 230,000 coins", async (t) => {
  const { f, said } = await smith(t, [BOOK, BROKEN], 230000);
  assert.ok(said.includes("Smith: There ye go, good as new!"), said.join("\n"));
  assert.deepEqual([count(f, ANCHOR), count(f, BROKEN), count(f, COINS)], [1, 0, 0]);
});

test("Smith takes nothing from a player who is a coin short", async (t) => {
  const { f, said } = await smith(t, [BOOK, BROKEN], 229999);
  assert.ok(said.includes("PLAYER: That's too much for me at the moment."), said.join("\n"));
  assert.deepEqual([count(f, ANCHOR), count(f, BROKEN), count(f, COINS)], [0, 1, 229999]);
});

// The repaired anchor takes the broken one's slot, not the first free one.
async function smithAt(t, layout) {
  const f = h.actor(t, { stage: COMPLETE, at: [3689, 2954, 0], items: [], done: [] });
  const inventory = f.player.getInventory();
  inventory.resetItems();
  for (const [slot, id, amount] of layout) inventory.setItem(slot, new core.Item(id, amount ?? 1));
  const npc = h.spawn(f, 4018, [3689, 2955, 0]);
  await h.converse(f, () => h.talk(f, npc, TALK_TO), ["I have this anchor, can you fix it?", "Yes please."]);
  return inventory;
}

test("the repaired anchor is in the broken one's slot with slot 0 empty", async (t) => {
  const inventory = await smithAt(t, [[1, BOOK], [3, COINS, 230000], [5, BROKEN]]);
  assert.equal(inventory.getItems()[5].getId(), ANCHOR);
  assert.equal(inventory.getItems()[0].getId(), -1, "slot 0 stays empty");
  assert.equal(inventory.getAmount(COINS), 0);
});

test("with exactly 230,000 coins in slot 0 the anchor still takes the broken one's slot", async (t) => {
  const inventory = await smithAt(t, [[0, COINS, 230000], [1, BOOK], [5, BROKEN]]);
  assert.equal(inventory.getItems()[5].getId(), ANCHOR);
  assert.equal(inventory.getItems()[0].getId(), -1);
});

test("with a full inventory the repair still works", async (t) => {
  const layout = [[0, BOOK], [1, BROKEN], [2, COINS, 230001]];
  for (let slot = 3; slot < 28; slot++) layout.push([slot, core.ItemIdentifiers.BONES ?? 526]);
  const inventory = await smithAt(t, layout);
  assert.equal(inventory.getItems()[1].getId(), ANCHOR);
  assert.equal(inventory.getAmount(COINS), 1);
});
