// Run after `yarn build`: node --test tests/monks-friend-hand-overs.test.cjs
//
// Where Monk's Friend moves on during its conversations, as six public rsprox.com recordings on normal worlds show it
// (docs/quests/monks-friend/README.md). Real packets, every plugin, the real cache, map and transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DRINK_SOUND = 2401;
const OMAD_TILE = [2606, 3211, 0];
const CEDRIC_TILE = [2614, 3260, 0];
let I, N;

before(async () => {
  h.key = "monks_friend";
  await h.setup([[2606, 3210], [2614, 3260]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N } = h.core);
});
after(h.teardown);

const held = (f, id) => f.player.getInventory().getAmount(id);

function meet(t, who, stage, items = []) {
  const [x, y] = who === "omad" ? OMAD_TILE : CEDRIC_TILE;
  const f = h.actor(t, { stage, items, at: [x, y + 1, 0], done: [] });
  const npc = h.spawn(f, who === "omad" ? N.BROTHER_OMAD : N.BROTHER_CEDRIC, [x, y, 0]);
  const shout = npc.forceChat.bind(npc);
  f.shouts = [];
  npc.forceChat = (text) => { f.shouts.push({ tick: f.tick, text }); return shout(text); };
  return { f, npc };
}

/** Plays the talk; `[text shown, stage while it shows]` for each line, then the stage once the chat has closed. */
async function stages(f, npc, picks = [], watch = null) {
  const seen = [];
  await h.talk(f, npc);
  for (let i = 0; i < 80; i++) {
    const line = h.shown(f);
    if (!line) break;
    seen.push([line.text, h.stage(f), watch === null ? undefined : held(f, watch), f.tick]);
    if (line.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  return seen;
}
const stageAt = (seen, start) => {
  const line = seen.find(([text]) => text.startsWith(start));
  assert.ok(line, `${start} in ${JSON.stringify(seen.map(([text]) => text))}`);
  return line[1];
};

test("the quest starts as Omad tells of the cave, not on Yes", async (t) => {
  const { f, npc } = meet(t, "omad", 0);
  const seen = await stages(f, npc, ["Why can't you sleep, what's wrong?", "Yes."]);
  assert.deepEqual(["Can I help at all?", "Please do.", "Where are they?", "They hide in a secret cave"].map((text) => stageAt(seen, text)),
    [0, 0, 0, 10]);
  assert.equal(h.stage(f), 10);
});

test("walking off after Yes, before the cave is told of, starts nothing", async (t) => {
  const { f, npc } = meet(t, "omad", 0);
  await h.talk(f, npc);
  while (!h.shown(f).text.startsWith("Please do.")) {
    const line = h.shown(f);
    if (line.who === "menu") await h.choose(f, line.title.startsWith("Start") ? "Yes." : "Why can't you sleep, what's wrong?");
    else await h.continueLine(f);
  }
  await h.dispatch(f, { type: "move", worldX: 2606, worldY: 3215, modifierFlags: 0 });
  h.ticks(f, 5);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 0);
});

test("the blanket goes and the stage changes as Omad's last line is continued", async (t) => {
  const { f, npc } = meet(t, "omad", 10, [I.CHILDS_BLANKET]);
  const seen = await stages(f, npc, [], I.CHILDS_BLANKET);
  for (const [, stage, blanket] of seen) assert.deepEqual([stage, blanket], [10, 1]);
  assert.ok(seen.at(-1)[0].endsWith("Farewell brave traveller!"));
  assert.deepEqual([h.stage(f), held(f, I.CHILDS_BLANKET)], [20, 0]);
});

test("walking off after the blanket's box keeps the blanket and the stage, and Omad takes it next time", async (t) => {
  const { f, npc } = meet(t, "omad", 10, [I.CHILDS_BLANKET]);
  await h.talk(f, npc);
  while (!h.shown(f).text.startsWith("Really, that's excellent")) await h.continueLine(f);
  await h.dispatch(f, { type: "move", worldX: 2606, worldY: 3214, modifierFlags: 0 });
  h.ticks(f, 4);
  assert.deepEqual([h.stage(f), held(f, I.CHILDS_BLANKET)], [10, 1]);
  await stages(f, npc);
  assert.deepEqual([h.stage(f), held(f, I.CHILDS_BLANKET)], [20, 0]);
});

test("the search for Cedric starts as the player's promise is continued; turning it down does not", async (t) => {
  const { f, npc } = meet(t, "omad", 20);
  await stages(f, npc, ["Who's Brother Cedric?", "I've no time for that, sorry."]);
  assert.equal(h.stage(f), 20);
  const seen = await stages(f, npc, ["Who's Brother Cedric?", "Where should I look?"]);
  for (const [text, stage] of seen) assert.equal(stage, 20, text);
  assert.equal(seen.at(-1)[0], "Ok, I'll go and find him.");
  assert.equal(h.stage(f), 30);
});

test("Cedric needs water from the line that asks for it", async (t) => {
  const { f, npc } = meet(t, "cedric", 30);
  const seen = await stages(f, npc);
  assert.deepEqual(seen.map(([, stage]) => stage), [30, 30, 30, 30, 40]);
});

test("the water goes as its box is continued, with the gulp, its sound and Cedric's next line on one tick", async (t) => {
  const { f, npc } = meet(t, "cedric", 40, [I.JUG_OF_WATER]);
  const seen = await stages(f, npc, ["Yes, I'd be happy to!"], I.JUG_OF_WATER);
  assert.deepEqual(seen.find(([text]) => text === "You hand the monk a jug of water.").slice(1, 3), [40, 1]);
  const better = seen.find(([text]) => text === "Aah! That's better!");
  assert.deepEqual(better.slice(1, 3), [50, 0]);
  const box = seen[seen.indexOf(better) - 1];
  assert.equal(better[3] - box[3], 1);
  assert.deepEqual(f.shouts, [{ tick: better[3], text: "Gulp... gulp!" }]);
  assert.deepEqual(f.calls.filter((call) => call.name === "sendSoundEffect" && call.args[0] === DRINK_SOUND).map((call) => call.tick), [better[3]]);
  assert.deepEqual([stageAt(seen, "Yes, I'd be happy to!"), stageAt(seen, "Excellent, I just need some wood")], [50, 60]);
});

test("the cart's help can be turned down and taken up later", async (t) => {
  const { f, npc } = meet(t, "cedric", 50);
  await stages(f, npc, ["No, I've helped enough monks today!"]);
  assert.equal(h.stage(f), 50);
  const seen = await stages(f, npc, ["Yes, I'd be happy to!"]);
  assert.deepEqual([stageAt(seen, "Yes, I'd be happy to!"), stageAt(seen, "Excellent, I just need some wood")], [50, 60]);
});

test("the wood goes as Cedric says well done: logs before a plank, and one only", async (t) => {
  for (const [items, taken, box] of [
    [[I.LOGS, I.LOGS, I.PLANK], I.LOGS, "You show Cedric some logs."],
    [[I.PLANK], I.PLANK, "You show Cedric a wooden plank."],
  ]) {
    const { f, npc } = meet(t, "cedric", 60, items);
    const count = items.filter((id) => id === taken).length;
    const seen = await stages(f, npc, [], taken);
    assert.deepEqual(seen.map(([text, stage, amount]) => [text.slice(0, 24), stage, amount]), [
      ["Did you manage to get some wood?", 60, count], [box, 60, count], ["Here you go!", 60, count],
      ["Well done! Now I'll fix this cart.", 70, count - 1], ["Ok! I'll see you later!", 70, count - 1],
    ].map(([text, ...rest]) => [text.slice(0, 24), ...rest]));
    assert.equal(held(f, I.LOGS) + held(f, I.PLANK), items.length - 1);
  }
});

test("dropping the item at its box hands nothing over", async (t) => {
  for (const [who, stage, item, box] of [
    ["omad", 10, "CHILDS_BLANKET", "You hand the monk the childs blanket."],
    ["cedric", 40, "JUG_OF_WATER", "You hand the monk a jug of water."],
    ["cedric", 60, "LOGS", "You show Cedric some logs."],
  ]) {
    const { f, npc } = meet(t, who, stage, [I[item]]);
    await h.talk(f, npc);
    while (h.shown(f).text !== box) await h.continueLine(f);
    f.player.getInventory().deleteNumber(I[item], 1);
    for (let i = 0; i < 10 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
    assert.equal(h.stage(f), stage, item);
    assert.deepEqual(f.shouts, []);
  }
});
