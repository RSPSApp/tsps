// Run after `yarn build`: node --test tests/queen-of-thieves-stages.test.cjs
//
// Where The Queen of Thieves starts and where a poor looking citizen moves it on, as public rsprox.com recordings on
// normal worlds show it (217b60fcdf4c450c8b336b8448cf4714 ticks 338-397). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STAGE_VARBIT = 6037;
const NAME_UID = (231 << 16) | 4;
const THIEVING_LEVEL = 20;
const TOMAS_SPAWN = 7926; // the map's Tomas, a varbit parent
const TOMAS = [1798, 3781, 0], CITIZEN = [1804, 3742, 0];
const TO_START = ["I'm looking for a quest.", "What are you investigating?", "Yes."];
const EXCELLENT = "Excellent. The Saviours of Kourend must have";
const NAMES_ROBERT = "However, word on the streets is that Robert O'Reilly";
let N;

before(async () => {
  h.key = "the_queen_of_thieves";
  await h.setup([[1798, 3780], [1804, 3742]], { definitions: true });
  N = h.core.NpcIdentifiers;
});
after(h.teardown);

function meet(t, npcId, [x, y, z], stage, level = THIEVING_LEVEL) {
  const f = h.actor(t, { stage, at: [x, y - 1, z], done: ["client_of_kourend"] });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.THIEVING, level);
  return { f, npc: h.spawn(f, npcId, [x, y, z]) };
}
const wire = (f) => f.player.getPacketSender().getVarbit(STAGE_VARBIT);
const started = (f) => f.messages.filter(({ text }) => /^You've started a new quest/.test(text));

/** Plays the talk until a line starts with `text` (or to its end); [words, stage, varbit sent, name shown, tick] of each line. */
async function play(f, npc, picks = [], text = null) {
  const seen = [];
  const queue = [...picks];
  await h.talk(f, npc);
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (!line) break;
    const name = f.calls.findLast((call) => call.name === "sendString" && call.args[1] === NAME_UID)?.args[0];
    seen.push([line.text, h.stage(f), wire(f), name, f.tick]);
    if (text !== null && line.text.startsWith(text)) break;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  return seen;
}
const at = (seen, start) => {
  const line = seen.find(([text]) => text.startsWith(start));
  assert.ok(line, `${start} in ${JSON.stringify(seen)}`);
  return line;
};
const step = (f, x, y) => h.dispatch(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0 });

test("the quest starts as Tomas says Excellent, with its message on that tick", async (t) => {
  const { f, npc } = meet(t, TOMAS_SPAWN, TOMAS, 0);
  const seen = await play(f, npc, TO_START);
  assert.deepEqual(at(seen, "Absolutely.").slice(1, 3), [0, 0]);
  const excellent = at(seen, EXCELLENT);
  assert.deepEqual(excellent.slice(1, 3), [1, 1]);
  assert.deepEqual(started(f).map(({ tick }) => tick), [excellent[4]]);
  assert.equal(h.stage(f), 1);
});

test("the other way into the question starts it on the same line", async (t) => {
  const { f, npc } = meet(t, TOMAS_SPAWN, TOMAS, 0);
  const seen = await play(f, npc, ["What are you doing here?", "Anything I can help with?", "Yes."]);
  assert.deepEqual([at(seen, "Absolutely.")[1], at(seen, EXCELLENT)[1]], [0, 1]);
});

test("leaving at Absolutely starts nothing, and Tomas can be asked again", async (t) => {
  for (const [name, leave] of [
    ["walking off", (f) => step(f, 1798, 3777)],
    ["a teleport", (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); h.ticks(f, 6); }],
    ["a death", (f) => { f.player.appendDeath(); h.ticks(f, 8); }],
  ]) {
    const { f, npc } = meet(t, TOMAS_SPAWN, TOMAS, 0);
    await play(f, npc, TO_START, "Absolutely.");
    await leave(f);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.deepEqual([h.stage(f), started(f).length], [0, 0], name);
    if (name !== "walking off") continue;
    await play(f, npc, TO_START);
    assert.equal(h.stage(f), 1, name);
  }
});

test("saying no, or 19 Thieving, starts nothing", async (t) => {
  const no = meet(t, TOMAS_SPAWN, TOMAS, 0);
  const seen = await play(no.f, no.npc, [...TO_START.slice(0, 2), "No."]);
  assert.ok(at(seen, "Fair enough. I'll be here"));
  assert.equal(h.stage(no.f), 0);
  const low = meet(t, TOMAS_SPAWN, TOMAS, 0, THIEVING_LEVEL - 1);
  await play(low.f, low.npc, TO_START);
  assert.equal(h.stage(low.f), 0);
});

test("two continues at once start it once", async (t) => {
  const { f, npc } = meet(t, TOMAS_SPAWN, TOMAS, 0);
  await play(f, npc, TO_START, "Absolutely.");
  const packet = { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([packet, packet]);
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), started(f).length], [1, 1]);
});

test("a poor looking citizen moves the quest on as they name Robert, under their own name", async (t) => {
  for (const [key, name] of [["POOR_LOOKING_WOMAN_3", "Poor looking woman"], ["POOR_LOOKING_WOMAN", "Poor looking woman"],
    ["POOR_LOOKING_WOMAN_2", "Poor looking woman"], ["POOR_LOOKING_MAN", "Poor looking man"], ["POOR_LOOKING_MAN_2", "Poor looking man"]]) {
    const { f, npc } = meet(t, N[key], CITIZEN, 1);
    const seen = await play(f, npc);
    assert.deepEqual(seen.map(([, stage]) => stage), [1, 1, 1, 1, 2, 2], key);
    assert.deepEqual(at(seen, NAMES_ROBERT).slice(1, 4), [2, 2, name]);
    assert.equal(at(seen, "Keep your voice down!")[3], name);
    const again = await play(f, npc);
    assert.equal(at(again, "He'll probably be at his home.")[3], name);
    assert.equal(h.stage(f), 2);
  }
});

test("walking off before Robert is named leaves the whole talk to be had again", async (t) => {
  const { f, npc } = meet(t, N.POOR_LOOKING_WOMAN_3, CITIZEN, 1);
  await play(f, npc, [], "No I don't!");
  await step(f, 1804, 3738);
  h.ticks(f, 4);
  assert.deepEqual([h.shown(f), h.stage(f)], [null, 1]);
  assert.equal((await play(f, npc)).length, 6);
  assert.equal(h.stage(f), 2);
});

test("a citizen never moves a later stage back", async (t) => {
  const { f, npc } = meet(t, N.POOR_LOOKING_WOMAN_3, CITIZEN, 4);
  await play(f, npc);
  assert.equal(h.stage(f), 4);
});

test("before the quest and after it a citizen talks about their own life", async (t) => {
  const complete = h.quest().completionValue;
  for (const key of ["POOR_LOOKING_WOMAN_3", "POOR_LOOKING_WOMAN", "POOR_LOOKING_WOMAN_2", "POOR_LOOKING_MAN", "POOR_LOOKING_MAN_2"]) {
    for (const stage of [0, complete]) {
      const { f, npc } = meet(t, N[key], CITIZEN, stage);
      const seen = await play(f, npc);
      assert.deepEqual(seen.slice(0, 3).map(([text]) => text), [
        "Hey there, is this where you live?",
        "Yes it is! Don't look down your nose at me. I have to put up with an awful lot to earn my living, life is a daily struggle.",
        "Sorry, I am just curious. Why is life so difficult here?",
      ], `${key} at ${stage}`);
      assert.ok(seen.length >= 4, "one of the five answers follows");
      assert.equal(h.stage(f), stage);
    }
  }
});
