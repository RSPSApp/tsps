// Run after `yarn build`: node --test tests/ascent-of-arceuus-stages.test.cjs
//
// The lines that move The Ascent of Arceuus on, as six public rsprox.com recordings on normal worlds have them
// (docs/quests/the-ascent-of-arceuus/README.md). Real packets, every plugin, the real transcripts; what is read is
// the varbit sent by the tick each line shows.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STAGE_VARBIT = 7856, LOCATION_VARBIT = 7865;
const TRAIL_VARBITS = [7859, 7860, 7861, 7862, 7863, 7864];
const TRAIL = "quest.the_ascent_of_arceuus.trail";
const HUNTER_LEVEL = 12;
const MORI = [1699, 3742, 0], ANDREWS = [1621, 3673, 1], ASTEROS = [1579, 3818, 1], TASAKAAL = [1311, 10210, 0];
const START = ["What can I do to help?", "We should let someone know about this.", "Yes."];
const DEATH = "There's been a death in Arceuus.";
let N;

/** [talk, NPC, tile, first stage, picks, [each line that moves it on, the stage it brings]]. Ticks are c8df92f4cf4b4463ae64a527ce666da5's. */
const TALKS = [
  ["Mori starts the quest", "MORI", MORI, 0, START, [["Thank you... Could you head to Kourend Castle", 1]]], // 435-438
  ["Councillor Andrews", "COUNCILLOR_ANDREWS_2", ANDREWS, 1, [DEATH], [["If I could do something, I would.", 2]]], // 496-514
  ["back to Mori", "MORI", MORI, 2, ["What should we do now?"], [["He'll be in the Tower of Magic", 3]]], // 611-639
  ["Asteros", "ASTEROS_ARCEUUS", ASTEROS, 5, [], [["Alas, whatever happened seemed to cause them", 6], ["I'd better not waste any time then.", 7]]], // 873-982
  ["the Tasakaal", "KAAL_XIL_DAR", TASAKAAL, 7, [], [["Free this soul.", 8]]], // 1126-1268
  ["the Tasakaal again", "KAAL_XIL_DAR", TASAKAAL, 11, [], [["So I just have to go to the Dark Altar", 12]]], // 1580-1630
];

before(async () => {
  h.key = "the_ascent_of_arceuus";
  await h.setup([MORI, ANDREWS, ASTEROS, TASAKAAL], { definitions: true });
  N = h.core.NpcIdentifiers;
});
after(h.teardown);

function meet(t, name, [x, y, z], stage, { level = HUNTER_LEVEL, done = ["client_of_kourend"], attributes = {} } = {}) {
  const f = h.actor(t, { stage, at: [x, y - 1, z], done, attributes });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HUNTER, level);
  return { f, npc: h.spawn(f, N[name], [x, y, z]) };
}
const wire = (f, id = STAGE_VARBIT) => f.player.getPacketSender().getVarbit(id) ?? 0;
const started = (f) => f.messages.filter(({ text }) => /^You've started a new quest: .*The Ascent of Arceuus/.test(text)).map(({ tick }) => tick);

/** Plays the talk until a line starts with `until` (or to its end); [words, varbit sent, tick] of each line. */
async function play(f, npc, picks = [], until = null) {
  const seen = [];
  const queue = [...picks];
  await h.talk(f, npc);
  for (let i = 0; i < 90; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.who !== "menu") seen.push([line.text, wire(f), f.tick]);
    if (until !== null && line.text.startsWith(until)) break;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  return seen;
}

for (const [name, npcName, tile, from, picks, moves] of TALKS) {
  test(`${name}: the stage changes as its recorded line shows, not before`, async (t) => {
    const { f, npc } = meet(t, npcName, tile, from);
    const seen = await play(f, npc, picks);
    let stage = from, left = [...moves];
    assert.ok(seen.length > 2);
    for (const [text, sent] of seen) {
      if (left.length && text.startsWith(left[0][0])) stage = left.shift()[1];
      assert.equal(sent, stage, text);
    }
    assert.deepEqual(left, []);
    assert.equal(h.stage(f), stage);
  });

  test(`${name}: leaving on the line before changes nothing, and the talk can be had again`, async (t) => {
    for (const [how, leave] of [
      ["walking off", (f) => h.dispatch(f, { type: "move", worldX: tile[0], worldY: tile[1] - 3, modifierFlags: 0 })],
      ["a teleport", (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); h.ticks(f, 6); }],
      ["a death", (f) => { f.player.appendDeath(); h.ticks(f, 8); }],
    ]) {
      const whole = meet(t, npcName, tile, from);
      const lines = await play(whole.f, whole.npc, picks);
      const previous = lines[lines.findIndex(([text]) => text.startsWith(moves[0][0])) - 1][0];
      const { f, npc } = meet(t, npcName, tile, from);
      await play(f, npc, picks, previous);
      await leave(f);
      await h.continueLine(f);
      h.ticks(f, 3);
      assert.deepEqual([h.stage(f), wire(f), started(f)], [from, from, []], how);
      if (how !== "walking off") continue;
      await play(f, npc, picks);
      assert.equal(h.stage(f), moves.at(-1)[1], how);
    }
  });
}

// c8df92f4 tick 438, ec0ac4a8 tick 3139, 58d96786 tick 628, f9557f42 tick 14416, 3191da84 tick 4005.
test("the start's message comes with Mori's thanks, once", async (t) => {
  const { f, npc } = meet(t, "MORI", MORI, 0);
  const seen = await play(f, npc, START);
  assert.deepEqual(started(f), [seen.find(([text]) => text.startsWith("Thank you... Could you"))[2]]);
  await play(f, npc);
  assert.equal(started(f).length, 1);
});

test("two continues in one tick start it once", async (t) => {
  const { f, npc } = meet(t, "MORI", MORI, 0);
  await play(f, npc, START, "Of course I'll help.");
  const packet = { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([packet, packet]);
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), started(f).length], [1, 1]);
});

test("the other way into the question starts it too; no, 11 Hunter or no Client of Kourend does not", async (t) => {
  const other = meet(t, "MORI", MORI, 0);
  await play(other.f, other.npc, ["What can I do to help?", "The Ascent of Arceuus?", "Yes."]);
  assert.equal(h.stage(other.f), 1);
  const no = meet(t, "MORI", MORI, 0);
  await play(no.f, no.npc, [...START.slice(0, 2), "No."]);
  assert.equal(h.stage(no.f), 0);
  for (const options of [{ level: HUNTER_LEVEL - 1 }, { done: [] }]) {
    const { f, npc } = meet(t, "MORI", MORI, 0, options);
    const seen = await play(f, npc, START);
    assert.match(seen.at(-1)[0], /^I\.\.\. Thank you for the offer\./);
    assert.deepEqual([h.stage(f), started(f)], [0, []]);
  }
});

// c8df92f4 tick 1630 and the other four.
test("stage 12 clears the trail and says where the device is, on its line", async (t) => {
  const { f, npc } = meet(t, "KAAL_XIL_DAR", TASAKAAL, 11, { attributes: { [TRAIL]: 6 } });
  for (const id of TRAIL_VARBITS) f.player.getPacketSender().sendVarbit(id, 1);
  await play(f, npc, [], "And Arceuus will be saved.");
  assert.deepEqual(TRAIL_VARBITS.map((id) => wire(f, id)), [1, 1, 1, 1, 1, 1]);
  const at = f.calls.length;
  await h.continueLine(f);
  assert.ok(h.shown(f).text.startsWith("So I just have to go to the Dark Altar"));
  assert.deepEqual(TRAIL_VARBITS.map((id) => wire(f, id)), [0, 0, 0, 0, 0, 0]);
  assert.ok(f.calls.slice(at).some(({ name, args }) => name === "sendVarbit" && args[0] === LOCATION_VARBIT));
});

// Ours: no public recording leaves Asteros half-way.
test("a player who leaves Asteros at stage 6 hears it all from him, and the Tasakaal help them either way", async (t) => {
  const { f, npc } = meet(t, "ASTEROS_ARCEUUS", ASTEROS, 5);
  await play(f, npc, [], "Tell me, who has fallen?");
  await h.dispatch(f, { type: "move", worldX: ASTEROS[0], worldY: ASTEROS[1] - 3, modifierFlags: 0 });
  h.ticks(f, 3);
  assert.equal(h.stage(f), 6);
  const seen = await play(f, npc);
  assert.ok(seen[0][0].startsWith("Thank you for helping us out with those souls."));
  assert.equal(h.stage(f), 7);
  assert.ok((await play(f, npc))[0][0].startsWith("Please hurry to Mount Karuulm."));
  const early = meet(t, "KAAL_XIL_DAR", TASAKAAL, 6);
  await play(early.f, early.npc);
  assert.equal(h.stage(early.f), 8);
});

test("the journal sends a player at 6 to Asteros and at 7 to the Tasakaal", async (t) => {
  const { f } = meet(t, "MORI", MORI, 6);
  const journal = () => h.quest().buildJournal(f.player, h.quest()).join(" ");
  assert.match(journal(), /speak to <col=800000>Asteros Arceuus<\/col> upstairs/);
  h.quest().setStage(f.player, 7);
  assert.match(journal(), /find the <col=800000>Tasakaal<\/col>/);
  h.quest().setStage(f.player, 8);
  assert.match(journal(), /trapped soul/);
});
