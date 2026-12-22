// Run after `yarn build`: node --test tests/treasure-trails-hand-overs-native.test.cjs
// What a clue NPC asks for first, by native Talk-to, Read and amount packets: a question answered to the NPC, an elite
// question answered on its scroll (rsprox 571 ticks 2062-2069), or nothing. Puzzle boxes have treasure-trails-puzzle-box-native.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let Tiers, Runtime, Dialogue;
before(async () => {
  h.key = "tai_bwo_wannai_trio"; // the harness's actor sets a quest stage
  await h.setup([[3209, 3392], [2613, 3269], [3462, 3557], [3243, 3208]]);
  Tiers = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName;
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  Dialogue = require("../plugins/treasuretrails/trails/Dialogue.TreasureTrails");
});
after(() => h.teardown());

const nameOf = item => h.core.CacheDefinitions.getItem(item.getId())?.name;
const items = f => f.player.getInventory().getItems();
const held = f => items(f).filter(item => item && item.getId() > 0).map(nameOf);

/** A player beside the NPC of step `key`, holding its clue with `completed` of five steps done. */
function holding(t, tierName, key, [x, y, z], { completed = 1, token = "native-hand-over", done = [] } = {}) {
  const tier = Tiers.get(tierName);
  const step = Runtime.data(tier).steps.find(entry => entry.key === key);
  const f = h.actor(t, { at: [x, y + 1, z], done });
  f.player.needsPlacement = false;
  f.player.getInventory().resetItems();
  f.clue = () => new h.core.Item(step.itemId).setMetaValue(Runtime.metaKey(tier),
    { version: 1, token, revision: 0, completed, length: 5, row: step.row });
  f.player.getInventory().setItem(0, f.clue());
  f.npc = h.spawn(f, step.npcIds[0], [x, y, z]);
  f.scrollName = `Challenge scroll (${tierName})`;
  f.prompts = [];
  const sender = f.player.getPacketSender(), ask = sender.sendEnterAmountPrompt.bind(sender);
  sender.sendEnterAmountPrompt = title => { f.prompts.push(title); return ask(title); };
  return f;
}

/** Reads the open chat to its end. */
async function rest(f) {
  const seen = [];
  for (let line = h.shown(f); line; line = h.shown(f)) {
    seen.push(line.text);
    assert.ok(seen.length < 20, `stuck on: ${line.text}`);
    await h.continueLine(f);
  }
  return seen;
}
async function talk(f) { await h.talk(f, f.npc); return rest(f); }
async function enter(f, amount) {
  await h.dispatch(f, { type: "dialogue_amount", amount });
  return rest(f);
}
/** The scroll's Read option. */
async function read(f) {
  const slot = items(f).findIndex(item => item && nameOf(item) === f.scrollName);
  await h.dispatch(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, slot, itemId: items(f)[slot].getId(), buttonNum: 2 });
}

const CHARLIE = ["medium", "cluehelper_anagram_medium_charlie_the_tramp", [3209, 3392, 0]];
const ZOO = ["medium", "cluehelper_anagram_medium_zoo_keeper", [2613, 3269, 0]];
const CRONE = ["elite", "cluehelper_anagram_elite_old_crone", [3462, 3557, 0]];
const WRONG_MEDIUM = "No, try again.";

test("Charlie the Tramp takes 0 for an answer, and a wrong one keeps the scroll", async t => {
  const f = holding(t, ...CHARLIE);
  assert.deepEqual(await talk(f), ["I have a question for you.", "Charlie the Tramp has given you a challenge scroll!"]);
  assert.deepEqual(await talk(f), ["Please enter the answer to the question."]);
  assert.deepEqual(f.prompts, ["Enter amount:"]);
  assert.deepEqual(await enter(f, 5), [WRONG_MEDIUM]);
  assert.deepEqual(held(f), ["Clue scroll (medium)", f.scrollName]);
  await talk(f);
  assert.deepEqual(await enter(f, 0), ["Correct!", "Charlie the Tramp has given you another clue scroll!"]);
  assert.deepEqual(held(f), ["Clue scroll (medium)"]);
});

test("the Zoo keeper counts 50 animals, and 51 after Eagles' Peak", async t => {
  for (const [done, wrong, right] of [[[], 51, 50], [["eagles_peak"], 50, 51]]) {
    const f = holding(t, ...ZOO, { done });
    await talk(f);
    await talk(f);
    assert.deepEqual(await enter(f, wrong), ["Sorry, but that doesn't sound right!"]);
    await talk(f);
    assert.equal((await enter(f, right))[0], "Thanks!");
    assert.deepEqual(held(f), ["Clue scroll (medium)"]);
  }
});

test("the Old crone's scroll comes with her line, is answered by reading it, and then handed back", async t => {
  for (const [completed, words, given] of [[1, "You've been given a new clue!", "Clue scroll (elite)"], [4, "You've obtained a casket!", "Reward casket (elite)"]]) {
    const f = holding(t, ...CRONE, { completed });
    await h.talk(f, f.npc);
    assert.deepEqual(held(f), ["Clue scroll (elite)", f.scrollName]);
    assert.deepEqual(await rest(f), ["Answer this, please."]);
    assert.deepEqual(await talk(f), ["Answer this, please."], "unanswered: the same words, no prompt");
    assert.deepEqual(f.prompts, []);
    await read(f);
    assert.deepEqual(f.prompts, ["Please answer the question:"]);
    assert.deepEqual(await enter(f, 623), []);
    assert.equal(f.prompts.length, 2, "asked again");
    assert.deepEqual(await enter(f, 619), ["Well done, hand this back!"]);
    assert.equal(f.player.getInterfaceId(), -1);
    await read(f);
    assert.deepEqual(await rest(f), ["You've already solved this challenge! Go hand it back."]);
    assert.equal(f.prompts.length, 2);
    assert.deepEqual(await talk(f), ["Well done.", words]);
    assert.deepEqual(held(f), [given]);
  }
});

test("an elite scroll needs room, its own clue and its own step", async t => {
  const full = holding(t, ...CRONE);
  full.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.SPADE, 27), false);
  assert.deepEqual(await talk(full), []);
  assert.ok(!held(full).includes(full.scrollName));
  assert.ok(full.messages.some(({ text }) => /free inventory space/.test(text)));

  const lost = holding(t, ...CRONE);
  await talk(lost);
  await read(lost);
  const inventory = lost.player.getInventory(), scroll = items(lost)[1];
  inventory.setItem(0, new h.core.Item(-1, 0));
  assert.deepEqual(await enter(lost, 619), [], "the clue left while the prompt was open");
  await read(lost);
  assert.equal(lost.prompts.length, 1, "no question without the clue");
  inventory.setItem(0, lost.clue());
  inventory.setItem(1, new h.core.Item(-1, 0));
  assert.deepEqual(await talk(lost), ["Answer this, please."], "a dropped or banked scroll is given again");
  assert.deepEqual(held(lost), ["Clue scroll (elite)", lost.scrollName]);

  const stale = holding(t, ...CRONE);
  const meta = Runtime.metaKey(Tiers.get("elite"));
  scroll.setMetaValue(meta, { ...scroll.getMetaValue(meta), revision: 7, solved: true });
  stale.player.getInventory().setItem(1, scroll);
  assert.deepEqual(await talk(stale), ["Answer this, please."]);
  assert.deepEqual(held(stale), ["Clue scroll (elite)", stale.scrollName, stale.scrollName], "an earlier step's scroll answers nothing");
});

test("Father Aereck's elite clue needs nothing, and he has his own words", async t => {
  const f = holding(t, "elite", "cluehelper_cryptic_elite_father_aereck", [3243, 3208, 0]);
  assert.deepEqual(await talk(f), ["Here, have this.", "You've been given a new clue!"]);
  assert.deepEqual(held(f), ["Clue scroll (elite)"]);
});

test("the Strange Old Man's words are found though his transcript names no tier", async t => {
  const step = Runtime.data(Tiers.get("hard")).steps.find(entry => entry.challenge &&
    h.core.CacheDefinitions.getNpc(entry.npcIds[0])?.name === "Strange Old Man");
  const f = holding(t, "hard", step.key, [3209, 3392, 0]);
  assert.deepEqual(await talk(f), ["Ah! Here you go!", "What?", "I need you to answer this for me.", "The strange man has given you a challenge scroll!"]);
  await talk(f);
  assert.deepEqual(await enter(f, step.challenge.answer + 1), ["How can that be? Try again!"]);
  await talk(f);
  assert.deepEqual(await enter(f, step.challenge.answer), ["Spot on!", "The strange man has given you another clue scroll!"]);
});

test("each hard puzzle box always has its own picture", t => {
  const { player } = h.actor(t, { at: [3209, 3392, 0], done: [] });
  assert.ok(player);
  const images = new Map(Runtime.data(Tiers.get("hard")).steps.filter(step => step.puzzle).map(step => [step.puzzle.itemId, step.puzzle.image]));
  assert.equal(images.size, 23);
  const recorded = { 1: [2795, 2798, 2800, 12579, 12588, 19891, 19911, 23171, 24494], 2: [3565, 3567, 3578, 12582, 19887, 23173, 28917],
    3: [3569, 3571, 3576, 12585, 19895, 19897, 19903] };
  for (const [image, boxes] of Object.entries(recorded)) for (const box of boxes) assert.equal(images.get(box), Number(image), `box ${box}`);
});
