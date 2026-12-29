// Run after `yarn build`: node --test tests/treasure-trails-hand-overs-native.test.cjs
// What a clue NPC asks for first, by native Talk-to, Read and amount packets: a question answered to the NPC, an elite
// question answered on its scroll (rsprox 571 ticks 2062-2069), or nothing. Puzzle boxes have treasure-trails-puzzle-box-native.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let Tiers, Runtime, Dialogue;
before(async () => {
  h.key = "tai_bwo_wannai_trio"; // the harness's actor sets a quest stage
  await h.setup([[3209, 3392], [2613, 3269], [3462, 3557], [3243, 3208], [2802, 2765], [2544, 3170], [3416, 3565]]);
  Tiers = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName;
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  Dialogue = require("../plugins/treasuretrails/trails/Dialogue.TreasureTrails");
});
after(() => h.teardown());

const nameOf = item => h.core.CacheDefinitions.getItem(item.getId())?.name;
const items = f => f.player.getInventory().getItems();
const held = f => items(f).filter(item => item && item.getId() > 0).map(nameOf);

/** A player beside the NPC of step `key`, holding its clue with `completed` of five steps done. */
function holding(t, tierName, key, [x, y, z], { completed = 1, token = "native-hand-over", done = [], npcId = null } = {}) {
  const tier = Tiers.get(tierName);
  const step = Runtime.data(tier).steps.find(entry => entry.key === key);
  const f = h.actor(t, { at: [x, y + 1, z], done });
  f.player.needsPlacement = false;
  f.player.getInventory().resetItems();
  f.clue = () => new h.core.Item(step.itemId).setMetaValue(Runtime.metaKey(tier),
    { version: 1, token, revision: 0, completed, length: 5, row: step.row });
  f.player.getInventory().setItem(0, f.clue());
  f.npc = h.spawn(f, npcId ?? step.npcIds[0], [x, y, z]);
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
const BY_CHURCH = [3243, 3208, 0];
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

/** A player holding the clue of a loc step, beside the world's own object. */
function atLoc(t, { key, loc, at, beside, done }, { completed = 1 } = {}) {
  const tier = Tiers.get("hard");
  const step = Runtime.data(tier).steps.find(entry => entry.key === key);
  const f = h.actor(t, { at: [...beside, 0], done });
  f.player.getInventory().resetItems();
  f.player.getInventory().setItem(0, new h.core.Item(step.itemId).setMetaValue(Runtime.metaKey(tier),
    { version: 1, token: "loc-question", revision: 0, completed, length: 5, row: step.row }));
  f.scrollName = "Challenge scroll (hard)";
  f.state = () => items(f)[0].getMetaValue(Runtime.metaKey(tier));
  f.click = clickType => h.clickObject(f, loc, at, clickType);
  return f;
}

// Wiki "Treasure Trails/Guide/Challenge scrolls" and both transcripts: these two are locs, and ask like the NPCs do.
const LOC_QUESTIONS = [
  { key: "cluehelper_anagram_hard_king_awowogei", loc: 4771, at: [2802, 2765], beside: [2802, 2764], talk: 1, head: 5264, answer: 24, done: ["monkey_madness_i"],
    first: ["Ah! Here you go!", "What?", "I need you to answer this for me.", "King Awowogei has given you a challenge scroll!"],
    right: "Spot on!", clue: "King Awowogei has given you another clue scroll!", casket: "King Awowogei has given you a casket!" },
  { key: "cluehelper_cryptic_hard_ent", loc: 1293, at: [2543, 3168], beside: [2545, 3167], talk: 2, head: 4982, answer: 13112221, done: ["tree_gnome_village"],
    first: ["Ah! A challenge for you.", "What?", "I need to test your mental strength before you can proceed.", "The spirit tree magically gives you a challenge scroll!"],
    right: "I am most impressed!", clue: "The spirit tree magically gives you another clue scroll!", casket: "You've obtained a casket!" },
];
for (const step of LOC_QUESTIONS) {
  const { key, answer, first, right } = step;
  test(`${key} asks its question before the next clue`, async t => {
    for (const [completed, reward] of [[1, step.clue], [4, step.casket]]) {
      const f = atLoc(t, step, { completed });
      const talkTo = async () => { await f.click(step.talk); return rest(f); };
      await f.click(step.talk);
      assert.equal(h.shown(f)?.npcId, step.head, "its own chathead");
      assert.deepEqual(await rest(f), first);
      assert.deepEqual(held(f), ["Clue scroll (hard)", f.scrollName]);
      assert.equal(f.state().completed, completed, "the step isn't done yet");
      assert.deepEqual(await talkTo(), ["Please enter the answer to the question."]);
      assert.deepEqual(await enter(f, answer + 1), ["How can that be? Go check again!"]);
      assert.deepEqual(held(f), ["Clue scroll (hard)", f.scrollName]);
      assert.deepEqual(await talkTo(), ["Please enter the answer to the question."]);
      assert.deepEqual(await enter(f, answer), [right, reward]);
      assert.deepEqual(held(f), [completed === 4 ? "Reward casket (hard)" : "Clue scroll (hard)"]);
      if (completed < 4) assert.equal(f.state().completed, completed + 1);
    }
  });
}

test("the spirit tree's Travel still travels with its clue in hand", async t => {
  const f = atLoc(t, LOC_QUESTIONS[1]);
  await f.click(1);
  assert.deepEqual(held(f), ["Clue scroll (hard)"]);
  assert.equal(f.state().completed, 1);
  assert.ok(f.calls.some(({ name, args }) => name === "sendSubInterface" || /187/.test(String(args[0]))), "the location menu opens");
});

// Both quests move their NPC, who is another NPC in the new place.
test("Eluned in Prifddinas asks her question", async t => {
  const f = holding(t, "hard", "cluehelper_cipher_hard_1", BY_CHURCH, { npcId: 9145, done: ["song_of_the_elves"] });
  assert.equal((await talk(f)).at(-1), "Eluned has given you a challenge scroll!");
  assert.deepEqual(held(f), ["Clue scroll (hard)", f.scrollName]);
  await talk(f);
  assert.equal((await enter(f, 53000)).at(-1), "Eluned has given you another clue scroll!");
  assert.deepEqual(held(f), ["Clue scroll (hard)"]);
});

test("Jardric after Dragon Slayer II hands over his question", async t => {
  const f = holding(t, "elite", "cluehelper_anagram_elite_jardric", BY_CHURCH, { npcId: 7498, done: ["dragon_slayer_ii"] });
  await talk(f);
  assert.deepEqual(held(f), ["Clue scroll (elite)", f.scrollName]);
  await read(f);
  assert.deepEqual(await enter(f, 1), [Dialogue.SOLVED]);
  await talk(f);
  assert.deepEqual(held(f), ["Clue scroll (elite)"]);
});

// Wiki "Laidee Gnonock": "Laidee Gnonock replaces Ghommal for the purpose of the master clue".
test("Laidee Gnonock hands over Ghommal's torn part in the Warriors' Guild after While Guthix Sleeps", async t => {
  const master = Tiers.get("master"), { steps } = Runtime.data(master);
  const row = key => steps.find(entry => entry.key === key).row;
  const parts = ["ghommal", "key_master", "biblia"].map(name => row(`cluehelper_cryptic_master_${name}`));
  for (const [npcId, done, name] of [[13646, [], "Ghommal"], [13647, ["while_guthix_sleeps"], "Laidee Gnonock"]]) {
    const f = h.actor(t, { at: [BY_CHURCH[0], BY_CHURCH[1] + 1, 0], done });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); // the quest's own varbit swaps them
    f.player.getInventory().resetItems();
    f.player.getInventory().setItem(0, new h.core.Item(h.core.ItemIdentifiers.CLUE_SCROLL_MASTER_).setMetaValue(Runtime.metaKey(master),
      { version: 1, token: "laidee", revision: 0, completed: 1, length: 7, row: row("cluehelper_skillchallenge_master_25"), parts, found: [false, false, false] }));
    // Over the 100 strength bonus both ask for.
    f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(h.core.ItemIdentifiers.ARMADYL_GODSWORD));
    f.npc = h.spawn(f, npcId, BY_CHURCH);
    await h.talk(f, f.npc);
    assert.deepEqual([h.shown(f).who, h.shown(f).text], [name, "Here you go."]);
    await h.continueLine(f);
    assert.ok(held(f).includes("Torn clue scroll (part 1)"), name);
    assert.deepEqual(items(f)[0].getMetaValue(Runtime.metaKey(master)).found, [true, false, false]);
  }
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

// Wiki Sherlock/Master: equip the whip in the Slayer Tower; the plain tentacle also works.
// This is an equip task, not a kill task. The Shattered Relics ornament kit does not qualify.
async function wieldForSherlock(f, itemId) {
  const { player } = f;
  player.getInventory().setItem(5, new h.core.Item(itemId));
  await h.dispatch(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0,
    slot: 5, itemId, buttonNum: 3 });
  assert.equal(player.getEquipment().getItems()[h.core.Equipment.WEAPON_SLOT].getId(), itemId, "native Wield equips the weapon");
}
function whipTask(t, { assigned = true, key = "cluehelper_skillchallenge_master_0", at = [3416, 3565, 2] } = {}) {
  const tier = Tiers.get("master"), step = Runtime.data(tier).steps.find(entry => entry.key === key);
  const f = h.actor(t, { at, done: ["priest_in_peril"] });
  for (const skill of [h.core.Skill.ATTACK, h.core.Skill.STRENGTH, h.core.Skill.DEFENCE])
    f.player.getSkillManager().setMaxLevel(skill, 99).setCurrentLevel(skill, 99, false);
  f.player.getInventory().resetItems();
  f.player.getInventory().setItem(0, new h.core.Item(step.itemId).setMetaValue(Runtime.metaKey(tier),
    { version: 1, token: "sherlock-whip", revision: 0, completed: 1, length: 7, row: step.row, assigned }));
  f.state = () => items(f)[0]?.getMetaValue(Runtime.metaKey(tier));
  return f;
}

test("Sherlock's master whip task accepts a native tentacle Wield", async t => {
  const f = whipTask(t, { assigned: false });
  f.npc = h.spawn(f, h.core.CacheDefinitions.getNpcId("sherlock"), [3416, 3566, 2]);
  assert.match((await talk(f))[0], /I have a challenge for you/);
  assert.equal(f.state().assigned, true);
  assert.deepEqual(await talk(f), ["Come back to me when you've completed your challenge."]);
  assert.equal(f.player.getInventory().constructor.name, "Inventory");
  assert.equal(f.player.getMovementQueue().constructor.name, "MovementQueue");
  await wieldForSherlock(f, h.core.ItemIdentifiers.ABYSSAL_TENTACLE);
  assert.equal(f.state().taskDone, true, "the plain tentacle completes the assigned whip task");
  assert.equal(f.messages.filter(({ text }) => /completed your master level challenge/.test(text)).length, 1);
  await wieldForSherlock(f, h.core.ItemIdentifiers.ABYSSAL_WHIP);
  assert.equal(f.messages.filter(({ text }) => /completed your master level challenge/.test(text)).length, 1, "completion is sent once");
  assert.equal((await talk(f))[0], "Fantastic! Here, have this.");
  assert.equal(f.state().completed, 2, "native Sherlock talk advances the completed task");
});

test("Sherlock's master whip task keeps the whip variants and rejects other weapons and ornament kits", async t => {
  const I = h.core.ItemIdentifiers;
  for (const [name, accepted] of [["ABYSSAL_WHIP", true], ["VOLCANIC_ABYSSAL_WHIP", true], ["FROZEN_ABYSSAL_WHIP", true],
    ["RUNE_SCIMITAR", false], ["ABYSSAL_WHIP_OR_", false], ["ABYSSAL_TENTACLE_OR_", false]]) {
    const f = whipTask(t);
    await wieldForSherlock(f, I[name]);
    assert.equal(f.state().taskDone === true, accepted, name);
  }
});

test("Sherlock's tentacle Wield needs the assigned clue and the tower's correct floor and area", async t => {
  const I = h.core.ItemIdentifiers;
  for (const at of [[3404, 3565, 2], [3431, 3565, 2], [3416, 3554, 2], [3416, 3581, 2], [3416, 3565, 1]]) {
    const f = whipTask(t, { at });
    await wieldForSherlock(f, I.ABYSSAL_TENTACLE);
    assert.notEqual(f.state().taskDone, true, at.join(","));
  }
  for (const at of [[3405, 3555, 2], [3430, 3580, 2]]) {
    const f = whipTask(t, { at });
    await wieldForSherlock(f, I.ABYSSAL_TENTACLE);
    assert.equal(f.state().taskDone, true, "included edge " + at.join(","));
  }
  const unassigned = whipTask(t, { assigned: false });
  await wieldForSherlock(unassigned, I.ABYSSAL_TENTACLE);
  assert.notEqual(unassigned.state().taskDone, true, "Sherlock has not assigned it");
  const missing = whipTask(t);
  missing.player.getInventory().setItem(0, new h.core.Item(-1, 0));
  await wieldForSherlock(missing, I.ABYSSAL_TENTACLE);
  assert.ok(!missing.messages.some(({ text }) => /completed your master level challenge/.test(text)), "no clue held");
  const other = whipTask(t, { key: "cluehelper_skillchallenge_master_1" });
  await wieldForSherlock(other, I.ABYSSAL_TENTACLE);
  assert.notEqual(other.state().taskDone, true, "smithing task stays undone");
});


test("Sherlock's tentacle task does not complete when native Wield refuses its Attack requirement", async t => {
  const f = whipTask(t), I = h.core.ItemIdentifiers;
  f.player.getSkillManager().setMaxLevel(h.core.Skill.ATTACK, 74).setCurrentLevel(h.core.Skill.ATTACK, 74, false);
  f.player.getInventory().setItem(5, new h.core.Item(I.ABYSSAL_TENTACLE));
  await h.dispatch(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0,
    slot: 5, itemId: I.ABYSSAL_TENTACLE, buttonNum: 3 });
  assert.equal(f.player.getEquipment().getItems()[h.core.Equipment.WEAPON_SLOT].getId(), -1);
  assert.equal(f.player.getInventory().getItems()[5].getId(), I.ABYSSAL_TENTACLE);
  assert.notEqual(f.state().taskDone, true);
  assert.ok(f.messages.some(({ text }) => /75.*Attack|Attack.*75/.test(text)), "normal wield requirement is reported");
});


test("Sherlock requires equipping the qualifying weapon inside the task area", async t => {
  const f = whipTask(t, { at: [3404, 3565, 2] }), I = h.core.ItemIdentifiers;
  await wieldForSherlock(f, I.ABYSSAL_TENTACLE);
  assert.notEqual(f.state().taskDone, true);
  f.player.moveTo(new h.core.Location(3416, 3565, 2));
  f.player.getInventory().setItem(5, new h.core.Item(I.IRON_FULL_HELM));
  await h.dispatch(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0,
    slot: 5, itemId: I.IRON_FULL_HELM, buttonNum: 3 });
  assert.equal(f.player.getEquipment().getItems()[h.core.Equipment.HEAD_SLOT].getId(), I.IRON_FULL_HELM);
  assert.equal(f.player.getEquipment().getWeapon().getId(), I.ABYSSAL_TENTACLE);
  assert.notEqual(f.state().taskDone, true, "equipping another slot cannot complete the task");
  await wieldForSherlock(f, I.ABYSSAL_WHIP);
  assert.equal(f.state().taskDone, true);
});
