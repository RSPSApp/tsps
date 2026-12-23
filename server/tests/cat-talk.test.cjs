// Run after `yarn build`: node --test tests/cat-talk.test.cjs
//
// Talk-to and Interact on the player's own cat (rsprox 243/930074, 243/930083, 243/930068, 232/3216, 232/3219; the Wiki's
// cat transcripts for the rest). Real clicks with a real player, pets and transcripts. No client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PLAZA = [3164, 3465, 0], SEWERS = [3237, 9862, 0];
const TALK = 3, INTERACT = 5;
const TOPICS = ["How are you doing?", "How old are you now?", "Where do you want to go?", "What do you want to do now?"];
const MENU = `MENU[Select an option]: ${TOPICS.join("|")}`;
const CHORES = "Ask about the chores Bob set you to do.";
h.key = "a_tail_of_two_cats";
let I;
before(async () => { await h.setup([PLAZA, SEWERS]); I = h.core.ItemIdentifiers; });
after(() => h.teardown());

const kinds = () => ({
  Kitten: I.PET_KITTEN, "Hell-kitten": 7583, Cat: I.PET_CAT, Hellcat: 7582, "Overgrown cat": 1567, "Overgrown hellcat": 7581,
  "Wily cat": I.WILY_CAT, "Wily hellcat": I.WILY_HELLCAT, "Lazy cat": I.LAZY_CAT, "Lazy hellcat": I.LAZY_HELL_CAT,
});

function own(t, kind, { catspeak = true, state = {}, stage = 0, at = PLAZA, items = [] } = {}) {
  const f = h.actor(t, { stage, at, items, done: ["gertrudes_cat", "ictlharins_little_helper"] });
  if (catspeak) f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(I.CATSPEAK_AMULET, 1));
  const request = { player: f.player, itemId: kinds()[kind], following: false };
  h.core.PluginManager.emitCustomEvent("pets:summon", request);
  assert.equal(request.following, true, `${kind} follows`);
  f.cat = request.pet;
  Object.assign(f.player.getAttribute("pets:cat"), state);
  return f;
}
const click = (f, option, picks) => h.converse(f, () => h.talk(f, f.cat, option), picks);
async function hears(t, kind, options, picks) {
  let lines;
  await t.test(`${kind} ${JSON.stringify(options)}`, async (s) => { lines = await click(own(s, kind, options), TALK, picks); });
  return lines;
}

test("with catspeak, Talk-to asks the four topics and comes back to them, as recorded", async (t) => {
  assert.deepEqual(await hears(t, "Cat", {}, TOPICS), [
    MENU, "PLAYER: How are you doing?", "Cat: Good, but could we go hunting again soon? One of my friends got a medal from Gertrude for catching lots of mice.",
    MENU, "PLAYER: How old are you now?", "Cat: I'm not too old, and not too young. In fact, I think I'm just right.",
    MENU, "PLAYER: Where do you want to go?", "Cat: Can we go to Varrock sewers and chase some rats?",
    MENU, "PLAYER: What do you want to do now?", "Cat: I want to go chase things, kill them, and then eat them, purrr.", MENU,
  ]);
  const hellcat = await hears(t, "Hellcat", {}, TOPICS);
  for (const line of ["Hellcat: Big, mean, and ready to rumble. Just the way I like it.", "PLAYER: Easy there tiger.", "PLAYER: Is that some kind of joke?",
    "Hellcat: Prey on the weak and injured. Let's try the wilderness!"]) assert.ok(hellcat.includes(line), line);
  assert.deepEqual((await hears(t, "Kitten", {}, [TOPICS[1]])).slice(1), ["PLAYER: How old are you now?", "Kitten: I'm less than a month old.",
    "StatementDialogue: Age of your kitten: 0 minutes. Approximate time until fully adult: 3 hours 00 minutes, assuming you look after it.", MENU]);
});

test("without catspeak every kind only greets back", async (t) => {
  for (const kind of Object.keys(kinds())) {
    assert.deepEqual(await hears(t, kind, { catspeak: false, stage: 10 }), /itten/.test(kind)
      ? ["PLAYER: Hey kitty. What's new?", `${kind}: Meow!`] : ["PLAYER: Hey puss! Any news?", `${kind}: Purr!`]);
  }
});

test("the answers follow the cat's age, needs and mood, and where it is", async (t) => {
  const answer = async (kind, options, topic, words) => {
    const lines = await hears(t, kind, options, [TOPICS[topic]]);
    assert.ok(lines.includes(`${kind}: ${words}`), `${words} in ${JSON.stringify(lines)}`);
    assert.equal(lines.filter((line) => line === `PLAYER: ${TOPICS[topic]}`).length, 1, "asked once");
    return lines;
  };
  await answer("Kitten", { state: { growth: 30 } }, 1, "I'm 3 months old.");
  await answer("Hell-kitten", { state: { growth: 12 } }, 1, "I'm just a month old.");
  await answer("Hell-kitten", { state: { growth: 115 } }, 1, "I'm almost fully grown!");
  await answer("Kitten", { state: { hungerStage: 2 } }, 0, "I'm really hungry, do you have any fish, meeaow?");
  await answer("Cat", { state: { growth: 230 } }, 1, "I'm not as young as I used be, I think I'm beginning to get a bit fat too. Perhaps I should chase more mice to stay fit.");
  await answer("Cat", { items: [1575] }, 0, "I'm good. But could we go adventuring soon, I'm tired of talking, meeoow?");
  await answer("Cat", { at: SEWERS }, 2, "Here's as good a spot as any for some hunting.");
  await answer("Wily cat", {}, 2, "Let's go to the sewers of Varrock.");
  await answer("Wily cat", { at: SEWERS, state: { growth: 18 } }, 3, "Let's go hunting in Lumbridge.");
  await answer("Wily cat", { state: { growth: 25 } }, 0, "Hiss! What does it want?");
  await answer("Lazy cat", {}, 1, "I think your amulet might be on the blink. Meoow, Miiiaaoow!");
});

test("A Tail of Two Cats: every kind has the chore advice, and its own talk behind \"something else\"", async (t) => {
  for (const kind of Object.keys(kinds())) {
    const advice = await hears(t, kind, { stage: 10 }, [CHORES, "What do I have to do for 'Tidy House'?"]);
    assert.equal(advice.at(-1), `${kind}: Look round the house for anything messy that needs to be put right.`);
    const done = await hears(t, kind, { stage: 20 }, [CHORES]);
    assert.equal(done.at(-1), `${kind}: You've done all the chores so you should see if Unferth needs anything else done.`);
    assert.equal((await hears(t, kind, { stage: 10 }, ["Ask about something else."])).at(-1), MENU);
  }
});

test("Interact keeps its own menu; the stroke and the shooing have the kind's words with catspeak", async (t) => {
  const YES = "Yes I am.";
  await t.test("a hellcat's stroke", async (s) => {
    const f = own(s, "Hellcat");
    assert.deepEqual(await click(f, INTERACT, ["Stroke"]), ["MENU[Interact with cat]: Stroke|Chase Vermin|Shoo away",
      "PLAYER: Who's an evil little kitty then?", "Hellcat: Hiss Hiss! Me! Do it again!"]);
  });
  await t.test("a kitten's", async (s) => assert.deepEqual((await click(own(s, "Kitten"), INTERACT, ["Stroke"])).slice(1),
    ["PLAYER: Who's Gielinor's most ferocious kitten?", "Kitten: Me! Me! ~ Roar!", "PLAYER: Aww! So squeaky!"]
      .map((line) => line.replace("~", "<col=0000ff>~"))));
  await t.test("a wily cat only purrs", async (s) => assert.equal((await click(own(s, "Wily cat"), INTERACT, ["Stroke"])).length, 1));
  await t.test("without catspeak", async (s) => assert.deepEqual((await click(own(s, "Cat", { catspeak: false }), INTERACT, ["Stroke"])).slice(1),
    ["PLAYER: That cat sure loves to be stroked."]));
  await t.test("shooed away after its words", async (s) => {
    const f = own(s, "Kitten");
    const lines = await click(f, INTERACT, ["Shoo away", YES]);
    assert.equal(lines.at(-1), "PLAYER: No! I've really had it with you, now scat!");
    h.tick(f); h.tick(f);
    assert.equal(f.player.getAttribute("pets:current") ?? null, null);
    assert.ok(f.messages.some((m) => m.text === "The cat has run away."));
  });
  await t.test("words broken off keep the cat", async (s) => {
    const f = own(s, "Kitten");
    await h.talk(f, f.cat, INTERACT);
    for (let i = 0; i < 6 && h.shown(f)?.who !== "menu"; i++) h.tick(f);
    await h.choose(f, "Shoo away");
    await h.choose(f, YES);
    assert.equal(h.shown(f)?.who, "PLAYER");
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.getDialogueManager().reset();
    for (let i = 0; i < 4; i++) h.tick(f);
    assert.equal(f.player.getAttribute("pets:current") === f.cat, true, "still there");
  });
});

test("someone else's cat doesn't talk to the player", async (t) => {
  const f = own(t, "Cat");
  const other = own(t, "Hellcat", { stage: 10 });
  assert.deepEqual(await h.converse(f, () => h.talk(f, other.cat, TALK)), []);
});
