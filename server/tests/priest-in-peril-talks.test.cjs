// Run after `yarn build`: node --test tests/priest-in-peril-talks.test.cjs
//
// What Priest in Peril's talks say and when they move the quest on, against public rsprox.com recordings on normal worlds
// (docs/quests/priest-in-peril/README.md). Real packets in real world ticks, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KING = 5215, DREZEL_CELL = 9804, DREZEL_BELOW = 9805;
const PALACE = [3222, 3472, 0], CELL = [3417, 3489, 2], MAUSOLEUM = [3440, 9895, 0], BY_GATE = [3415, 3488, 2];
const GATE = { type: "object_option", id: 3463, x: 3415, y: 3489, clickType: 1 };
const GOLDEN_KEY = 2944, IRON_KEY = 2945, MURKY_WATER = 2953;
const VARP = 302, NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const JOB = "About that job I'm doing...", PLAN = "What do we do?", WARRIORS = "Seven Priestly Warriors?";
const AGREED = "priest-in-peril:door-answered";
const RIGHT = "Right. So I need to unlock your cell and do something about the vampyre. Got it.";
let core;

before(async () => {
  h.key = "priest_in_peril";
  await h.setup([[3408, 3488], [3440, 9894], [3222, 3472]], { definitions: true });
  core = h.core;
  h.tick = (f) => {
    f.tick++;
    core.World.process();
  };
});
after(() => h.teardown());

const beside = ([x, y, z]) => [x, y - 1, z];
function actor(t, stage, at, items = [], attributes = {}) {
  const f = h.actor(t, { stage, at, items, done: [] });
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  h.ticks(f, 8); // a fresh login is busy for its first ticks
  f.calls.length = 0;
  return f;
}
const npc = (id, tile) => (f) => h.talk(f, f.npc ??= h.spawn(f, id, tile));
const gate = async (f) => {
  await f.connection.dispatch([GATE]);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
};
const varps = (f) => f.calls.filter(({ name, args }) => name === "sendConfig" && args[0] === VARP).map(({ tick, args }) => [tick, args[1]]);

/** Plays a talk to its end, or up to (not past) the line `stop`: every line with its head, stage and tick. */
async function play(f, start, picks = [], stop = null) {
  const lines = [], left = [...picks];
  await start(f);
  for (let i = 0; i < 80; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    lines.push({ who: line.who, text: line.text, tick: f.tick, stage: h.stage(f), head: f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD] });
    if (stop?.test(line.text)) break;
    await h.continueLine(f);
  }
  return lines;
}
const said = (lines) => lines.map(({ text }) => text);

/** [talk, stage before, varp and stage after, the line that moves the quest on, the player's tile, how it starts, picks] */
const MOVES = [
  // b63de824bdba4e69aa92d65753388aa8 tick 658, ff298b272aa3422bacb43862f3a02bec 18037, cd06b7e1b28f4a0b89f455018a1cbbd6 701,
  // fe1eb0e6708f4afc83d109e92ec258de 695, e17eda3ce5a24aaea111ee7aba5d8353 8088
  ["the King hears of the dog", 20, 4, 30, /^Now you get back there and get this mess sorted out/, beside(PALACE), npc(KING, PALACE), [JOB]],
  // b63de824 977, ff298b27 18601, cd06b7e1 984, fe1eb0e6 1010
  ["meeting Drezel through the gate", 30, 5, 40, /^Right\. So/, BY_GATE, gate, [PLAN], [GOLDEN_KEY]],
  ["meeting Drezel by talking to him", 30, 5, 40, /^Right\. So/, BY_GATE, npc(DREZEL_CELL, CELL), [WARRIORS]],
  // b63de824 1293, ff298b27 18769, cd06b7e1 1274, fe1eb0e6 1300
  ["the sealed coffin", 46, 8, 50, /^Excellent work, adventurer! Now, meet me down in the mausoleum/, [3416, 3489, 2], npc(DREZEL_CELL, CELL), []],
  // b63de824 1413, ff298b27 19003, cd06b7e1 1433, fe1eb0e6 1467
  ["the essence asked for", 50, 10, 55, /^Exactly\. If you could bring me fifty essence/, beside(MAUSOLEUM), npc(DREZEL_BELOW, MAUSOLEUM), []],
];
for (const [what, from, varp, to, moves, at, start, picks, items] of MOVES) {
  test(`${what}: varp 302 is ${varp} as the line is shown, and not for a talk broken off before it`, async (t) => {
    const f = actor(t, from, at, items);
    const lines = await play(f, start, picks);
    const line = lines.find(({ text }) => moves.test(text));
    assert.ok(line, JSON.stringify(said(lines)));
    assert.deepEqual(varps(f), [[line.tick, varp]]);
    assert.equal(line.stage, to);
    assert.ok(lines.slice(0, lines.indexOf(line)).every(({ stage }) => stage === from));

    const g = actor(t, from, at, items);
    const first = said(await play(g, start, picks, new RegExp(`^${lines[lines.indexOf(line) - 1].text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)));
    await g.connection.dispatch([{ type: "interface_close" }]);
    h.ticks(g, 2);
    assert.equal(h.stage(g), from);
    assert.deepEqual(varps(g), []);
    assert.deepEqual(said(await play(g, start, picks)).slice(0, first.length), first, "the same talk again");
    assert.equal(h.stage(g), to);
  });
}

// cd06b7e1 tick 679, fe1eb0e6 671, ff298b27 18014, e17eda3c 8058, b63de824 651: none of them had spoken to him in between.
test("the King was not warned, unless he was", async (t) => {
  const SUSPICIOUS = "Well, it was a bit suspicious, but you told me to help Drezel!";
  const f = actor(t, 20, beside(PALACE));
  const line = (await play(f, npc(KING, PALACE), [JOB])).find(({ text }) => /suspicious/.test(text));
  assert.deepEqual([line.text, line.head], [SUSPICIOUS, 576]);

  // The transcript page's words, for a player who told him before killing the dog (inferred).
  const g = actor(t, 10, beside(PALACE), [], { [AGREED]: true });
  const king = npc(KING, PALACE);
  assert.ok(said(await play(g, king, [JOB])).includes("But-"));
  h.quest().setStage(g.player, 20);
  assert.ok(said(await play(g, king, [JOB])).includes("I tried to tell you it was a bit suspicious, but you told me to help Drezel!"));
});

// ff298b27 ticks 18526-18607 (iron key), cd06b7e1 ticks 911-988 (golden key), fe1eb0e6 ticks 933-1014.
const WITH_KEY = [
  ["What do we do?", 554],
  ["First, we need to get me out of this cell. The leader of those Zamorakians probably has the key.", 589],
  ["Yes, I think I might have it here.", 567],
  ["Excellent work! However, that isn't our only problem.", 588],
  ["What do you mean?", 554],
  ["When the Salve was first blessed, a small number of vampyres were left trapped on this side of it. They were heavily weakened, but still posed a dangerous threat.", 591],
];
test("with a key in hand Drezel's plan starts from it, in both answers", async (t) => {
  for (const key of [GOLDEN_KEY, IRON_KEY]) {
    const f = actor(t, 30, BY_GATE, [key]);
    const lines = await play(f, gate, [PLAN]);
    const from = lines.findIndex(({ text }) => text === PLAN);
    assert.deepEqual(lines.slice(from, from + 6).map(({ text, head }) => [text, head]), WITH_KEY);
    assert.deepEqual(lines.slice(-2).map(({ text }) => text), [RIGHT, "Good luck."]);
    assert.equal(lines.at(-2).head, 589);
  }
  // b63de824 ticks 952-978.
  const g = actor(t, 30, BY_GATE, [GOLDEN_KEY]);
  const words = said(await play(g, gate, [WARRIORS]));
  assert.ok(words.includes("Yes, I think I might have it here."));
  assert.ok(words.includes("So what do we do?"));
  assert.equal(words.at(-2), RIGHT);
});

test("without a key the page's words stay, after the player's own \"What do we do?\"", async (t) => {
  const f = actor(t, 30, BY_GATE);
  const words = said(await play(f, gate, [PLAN]));
  const from = words.indexOf(PLAN);
  assert.match(words[from + 1], /I believe he's the one in the hood\.$/);
  assert.equal(words[from + 2], "So I need to go and find this key. Anything else I should be aware of?");
  assert.match(words.at(-2), /^Right\. So, I need to find the key to your cell/);
});

// ff298b27 ticks 18935-18959, cd06b7e1 ticks 1389-1397, fe1eb0e6 ticks 1418-1429.
test("the mausoleum: Drezel has found the guardian dead", async (t) => {
  const f = actor(t, 50, beside(MAUSOLEUM));
  const lines = await play(f, npc(DREZEL_BELOW, MAUSOLEUM));
  assert.match(lines[0].text, /^Ah, fairy\d+\. Glad you made it\. .* It seems those Zamorakians were able to kill the guardian of this place\. There was nothing to stop their desecration\.$/);
  assert.equal(lines[1].text, "Ah... that's... not good. How bad is the damage?");
  assert.match(lines[2].text, /^From what I can tell, they used some kind of potion/);
  assert.deepEqual(lines.slice(0, 3).map(({ head }) => head), [613, 554, 612]);
});

// b63de824 ticks 1265-1271 and 1273-1275.
test("a talk broken off at the unlocked cell starts again with \"The key fit the lock!\"", async (t) => {
  const f = actor(t, 40, BY_GATE, [IRON_KEY, MURKY_WATER]);
  await play(f, gate, [], /^The key fit the lock!$/);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 2);
  const words = said(await play(f, npc(DREZEL_CELL, CELL)));
  assert.deepEqual(words.slice(0, 2), ["The key fit the lock!", "Excellent work! Now we just need the vampyre dealing with."]);
  assert.ok(!f.messages.some(({ text }, i) => i > 0 && /You use the key/.test(text) && f.messages.findIndex((m) => m.text === text) !== i), "unlocked once");
});
