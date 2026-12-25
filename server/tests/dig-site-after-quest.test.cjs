// Run after `yarn build`: node --test tests/dig-site-after-quest.test.cjs
// The people of The Dig Site by the state of the quest: who has words of their own before it or after it says those (Wiki
// transcripts; Doug's also in rsprox.net 3229, rev 232, tick 932). Real client clicks, every plugin loaded; supplied are the
// account, its quests, what it wears and carries, and where it stands.
const assert = require("node:assert/strict");
require("./helpers/dig-site-suite.cjs");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const DOUG = [3629, [3351, 9756]];
const TERRY = [3639, [3353, 3335]];
const RESEARCHER = [3638, [3362, 3337]];
const EXAMINERS = [3635, 3636, 3637].map((id) => [id, [3362, 3337]]);
const PANNING_GUIDE = [3640, [3376, 3377]];
const AFTER = { "The Dig Site": "complete" };
const NEARLY = { "The Dig Site": 8 }; // the bricks are blown, the tablet not handed in yet
const STARTED = { "The Dig Site": 1 };
const DESERT_TREASURE = "Ask about the Desert Treasure I quest.";
const DIG_SITE = "Ask about the Digsite quest.";

/** The player next to `npc` (its id and tile), both in view of the client. */
async function meet(t, [id, [x, y]], setup) {
  const s = await scenario(t, { at: [x + 1, y], ...setup });
  const { read, write } = s.sdk.client;
  read.getNearbyNpcs(); // the client watches what comes into view from its first look on
  const npc = PluginManager.spawnNpc({ id, x, y, z: 0, wanderRadius: 0 });
  t.after(() => PluginManager.removeNpc(npc));
  await s.ticks(2);
  /** Clicks through what is said and gives every line, a menu as its options; `picks` are the options taken, by their text. */
  async function listen(...picks) {
    const shown = [];
    for (let quiet = 0, tick = 0; quiet < 4 && tick < 120; tick++) {
      await s.ticks(1);
      const dialog = read.getDialog();
      quiet = dialog ? 0 : quiet + 1;
      if (!dialog) continue;
      shown.push(dialog.kind === "options" ? dialog.options : dialog.text);
      if (dialog.kind !== "options") write.continueDialog();
      else if (picks.length) write.clickDialog(dialog.options.indexOf(picks.shift()));
      else break;
    }
    return shown;
  }
  return {
    ...s, npc,
    async talk(...picks) { write.interactNpc(npc.getIndex(), "Talk-to"); return listen(...picks); },
    async use(slot) { write.useItemOnNpc(slot, npc.getIndex()); return listen(); },
    held: (name) => read.countInventoryItems(new RegExp(`^${name}$`)),
  };
}
const talk = async (t, npc, setup, ...picks) => (await meet(t, npc, setup)).talk(...picks);

test("Doug congratulates a player who finished The Dig Site, and asks anyone else what they want", async (t) => {
  assert.deepEqual(await talk(t, DOUG, { quests: AFTER }), ["Well, hello again. Congratulations on your finds."]);
  assert.deepEqual((await talk(t, DOUG, { quests: NEARLY })).slice(0, 2),
    ["Hello.", "Well, well... I have a visitor. What are you doing here?"]);
});

const ALTAR = [
  "Hello again. I am now studying this mysterious altar and its inhabitants. The markings are strange...",
  "It refers to a god I have never heard of before, named Zaros. It must be some pagan superstition.",
  "That was a great find; who knows what other secrets lie buried beneath the surface of our land...",
];
test("Terry tells of the altar after The Dig Site, with nothing to ask him first, and hopes the shafts go well until then", async (t) => {
  assert.deepEqual(await talk(t, TERRY, { quests: AFTER }), ALTAR);
  assert.equal((await talk(t, TERRY, { quests: NEARLY }))[0], "Oh, hello. I hope you're getting on well in the dig shafts.");
});

test("Terry offers Desert Treasure I as well once that is done, and its own talk comes first while it runs", async (t) => {
  const both = { quests: { ...AFTER, "Desert Treasure I": "complete" } };
  assert.deepEqual(await talk(t, TERRY, both), [[DESERT_TREASURE, DIG_SITE]]);
  assert.equal((await talk(t, TERRY, both, DESERT_TREASURE))[1], "Hello again. Was that translation any use to Asgarnia?");
  assert.deepEqual((await talk(t, TERRY, both, DIG_SITE)).slice(1), ALTAR);
  const running = await talk(t, TERRY, { quests: { ...AFTER, "Desert Treasure I": 1 }, inventory: ["Etchings"] });
  assert.ok(running.some((line) => /who asked me to deliver this to you/.test(line)), JSON.stringify(running));
});

test("the Researcher has heard of the find after The Dig Site, not only of the shafts", async (t) => {
  assert.equal((await talk(t, RESEARCHER, { quests: AFTER }))[0], "Hello there! I heard all about your big find; well done!");
  assert.equal((await talk(t, RESEARCHER, { quests: NEARLY }))[0], "I hear you've been given access to the private mining shafts. You're very lucky.");
});

test("Terry marvels at an ancient staff in the player's hand, then goes on about the altar", async (t) => {
  const quests = { ...AFTER, "Desert Treasure I": "complete" };
  const words = await talk(t, TERRY, { quests, equipment: ["Ancient staff"] });
  assert.match(words[0], /^That staff is incredible! It's the same symbol/);
  assert.deepEqual(words.slice(3), ["Anyway....", ...ALTAR]);
  assert.deepEqual(await talk(t, TERRY, { quests, inventory: ["Ancient staff"] }), [[DESERT_TREASURE, DIG_SITE]], "in the pack it goes unseen");
});

test("Terry speaks of a letter only to a player he gave one", async (t) => {
  const LETTER = "I lost the letter you gave me.";
  const stranger = await talk(t, TERRY, { quests: {} });
  assert.equal(stranger[0], "Hello. Who are you?");
  assert.ok(stranger.at(-1).includes("No thanks.") && !stranger.at(-1).includes(LETTER), JSON.stringify(stranger));
  const finder = await meet(t, TERRY, { quests: { "The Dig Site": 5 }, inventory: ["Ancient talisman"] });
  await finder.talk();
  assert.equal(finder.held("Invitation letter"), 1, "he has read the talisman");
  assert.ok((await finder.talk()).at(-1).includes(LETTER));
});

test("Terry writes another letter for who lost it until the quest ends, and only for them", async (t) => {
  const LETTER = "I lost the letter you gave me.";
  const ANOTHER = /^I can't believe it! .* Here, I'll write another\.\.\. Don't lose it again!$/;
  for (const stage of [6, 7, 8]) { // a workman has had the letter, the compound is on the bricks, they are blown
    const m = await meet(t, TERRY, { quests: { "The Dig Site": stage } });
    const words = (await m.talk(LETTER)).slice(-2);
    assert.equal(words[0], LETTER);
    assert.match(words[1] ?? "", ANOTHER, `stage ${stage}`);
    assert.equal(m.held("Invitation letter"), 1, `stage ${stage}`);
    assert.deepEqual((await m.talk(LETTER)).slice(-2), [LETTER, "No you haven't! You have one in your pack!"], `stage ${stage}`);
    assert.equal(m.held("Invitation letter"), 1, `stage ${stage}: not a second one`);
  }
  const banked = await meet(t, TERRY, { quests: NEARLY, bank: ["Invitation letter"] });
  assert.equal((await banked.talk(LETTER)).at(-1), "No you haven't! You have one in your bank!");
  assert.equal(banked.held("Invitation letter"), 0);
});

test("the Researcher asks what a player who hasn't started The Dig Site is doing here, and one who has about the exams", async (t) => {
  assert.deepEqual(await talk(t, RESEARCHER, { quests: {} }), [
    "Hello there. What are you doing here?", "Just looking around at the moment.",
    "Well, feel free to talk to me should you come across anything you can't figure out."]);
  assert.match((await talk(t, RESEARCHER, { quests: STARTED }))[1], /^I'm going to pass the Earth Sciences exams/);
});

const LOST = "I have lost my trowel.";
test("each Examiner has heard of the altar after The Dig Site, and has another trowel for who has lost theirs", async (t) => {
  for (const examiner of EXAMINERS) {
    const m = await meet(t, examiner, { quests: AFTER });
    assert.deepEqual((await m.talk(LOST)).slice(0, 5), [
      "Hello there! My colleague tells me you helped to uncover a hidden altar to the god Zaros.",
      "A great scholar and archaeologist indeed! Good health and prosperity to you.",
      ["Thanks.", LOST], LOST, "Deary me... That was a good one as well. It's a good job I have another. Here you go..."], `examiner ${examiner[0]}`);
    assert.equal(m.held("Trowel"), 1, "and gives it");
    assert.deepEqual((await m.talk(LOST)).slice(3), [LOST, "Really? Look in your backpack and make sure first."]);
    assert.equal(m.held("Trowel"), 1, "not a second one");
  }
  assert.deepEqual((await talk(t, EXAMINERS[0], { quests: NEARLY })).slice(0, 1), ["Hello."], "until then the exams' words");
});

test("no other trowel for a full pack, nor for who has one in the bank, after the quest as during it", async (t) => {
  const full = await meet(t, EXAMINERS[0], { quests: AFTER, inventory: Array(28).fill("Logs") });
  assert.equal((await full.talk(LOST)).at(-1), LOST);
  assert.equal(full.held("Trowel"), 0);
  assert.deepEqual(full.sdk.client.read.getGroundItems().map(({ name }) => name), []);
  const banked = await meet(t, EXAMINERS[0], { quests: AFTER, bank: ["Trowel"] });
  assert.equal((await banked.talk(LOST)).at(-1), "Really? Look in your backpack and make sure first.");
  assert.equal(banked.held("Trowel"), 0);
});

test("the Panning guide explains panning to who has brought him tea, and asks anyone else for a cup, after The Dig Site too", async (t) => {
  for (const quests of [STARTED, AFTER]) {
    assert.match((await talk(t, PANNING_GUIDE, { quests }))[1], /^Hello, I am the panning guide\. I teach students/);
    const m = await meet(t, PANNING_GUIDE, { quests, inventory: ["Cup of tea"] });
    assert.match((await m.use(0)).at(-1), /You're free to pan all you want\.$/);
    assert.equal((await m.talk())[1], "Hello, I am the panning guide. I'm here to teach you how to pan for gold.", "he has had his tea");
  }
});
