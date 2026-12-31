// Run after `yarn build`: node --test tests/quest-npcs-answer-again.test.cjs
// Company secretaries and directors of Keldagrim (The Giant Dwarf) and Boulder of Weiss (Making Friends with My Arm)
// outside their quest's own steps, Adala before Death on the Isle, and Gertrude's cat with a catspeak amulet. Lines: the Wiki's transcripts of the quest and of each NPC's own page,
// and rsprox 232/03222 ticks 12487-12498 for the cat in the bank.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PALACE = [2869, 10197, 1], WEISS = [2852, 3934, 0], LUMBER_YARD = [3307, 3512, 0];
const SECRETARIES = [5990, 5991, 5992, 5993, 5994, 5995, 5996], DIRECTORS = [5998, 5999, 6000, 6021, 6022, 6023, 6024];
const BLUE_OPAL_SECRETARY = 5992, YELLOW_FORTUNE_SECRETARY = 5991, BLUE_OPAL_DIRECTOR = 5999, YELLOW_FORTUNE_DIRECTOR = 6000;
const HELP = "Is there anything I can help you with?";
const BRUSH_OFF = /How did you get in here\?|Talk to my secretary|My secretary (will deal|is sitting)|I'm busy, please leave|too important to talk|I can't help you|You're blocking my view|Today is not a good day|looking for the market/;
const WELCOME_BACK = /Hello again, .+, come in!|Come in, come in my friend!|The .+ is pleased to see you again!|Welcome back .+, it's great to see you again!/;
const STARTED = 5, CONSORTIUM = 30, VELDABAN = 40, COMPLETE = 50;

before(async () => {
  h.key = "giant_dwarf";
  await h.setup([PALACE, WEISS, LUMBER_YARD], { definitions: true });
});
after(() => h.teardown());

/** A player at `stage`; `company`: the company id whose member they are. */
function visitor(t, stage, company = 0, done = []) {
  return h.actor(t, { stage, done, at: PALACE, attributes: company ? { "quest.giant_dwarf.company": company, "quest.giant_dwarf.joined": true } : {} });
}
const talk = (f, id, picks, [x, y, z] = PALACE) => h.converse(f, () => h.talk(f, h.spawn(f, id, [x + 1, y, z])), picks);
/** Every first line of a talk with ten random ones: the draw is walked through instead of rolled. */
async function everyLine(play) {
  const seen = new Set(), roll = Math.random;
  try {
    for (let i = 0; i < 10; i++) {
      Math.random = () => (i + 0.5) / 10;
      seen.add((await play())[0]);
    }
  } finally {
    Math.random = roll;
  }
  return seen;
}
/** The company id the quest gives this secretary's company. */
function companyOf(t, secretary) {
  const f = visitor(t, CONSORTIUM);
  return talk(f, secretary, [HELP, "I'll take it."]).then(() => f.player.getAttribute("quest.giant_dwarf.company"));
}

test("the secretaries talk before, during and after the quest", async (t) => {
  for (const stage of [0, STARTED, VELDABAN, COMPLETE]) {
    for (const id of SECRETARIES) {
      const lines = await talk(visitor(t, stage), id, ["Who are you?", "I have to go!"]);
      const menus = lines.filter((line) => line.startsWith("MENU"));
      assert.equal(menus.length, 2, `${id} at ${stage}: ${lines}`);
      for (const menu of menus) assert.match(menu, /: Who are you\?\|Where am I\?\|I have to go!$/);
      assert.ok(lines.some((line) => / Secretary: I am the head secretary of /.test(line)), `${lines}`);
      assert.match(lines.at(-1), /Goodbye, human\.|See you later\.|Okay\./);
    }
  }
});

test("while the company part is on, the secretaries still offer their work", async (t) => {
  const f = visitor(t, CONSORTIUM);
  const lines = await talk(f, BLUE_OPAL_SECRETARY, [HELP, "I'll take it."]);
  assert.ok(lines.some((line) => /We need \d pieces of/.test(line)), `${lines}`);
});

test("the directors send away a player who has not done enough for them", async (t) => {
  for (const stage of [0, STARTED, CONSORTIUM, VELDABAN]) {
    for (const id of DIRECTORS) {
      const lines = await talk(visitor(t, stage), id);
      assert.equal(lines.length, 1, `${id} at ${stage}: ${lines}`);
      assert.match(lines[0], BRUSH_OFF);
      assert.equal(/\[/.test(lines[0]), false, lines[0]);
    }
  }
});

test("after the quest, a director of another company has the longer talk of their own page", async (t) => {
  const company = await companyOf(t, BLUE_OPAL_SECRETARY);
  for (const id of DIRECTORS.filter((director) => director !== BLUE_OPAL_DIRECTOR)) {
    const lines = await talk(visitor(t, COMPLETE, company), id);
    assert.equal(lines.length, 3, `${id}: ${lines}`);
    assert.match(lines[0], BRUSH_OFF);
    assert.equal(lines[1], "PLAYER: But...");
    assert.match(lines[2], /I said go!|I told you to leave, human!/);
  }
});

test("a member's own director greets them, and other companies stay other companies", async (t) => {
  const company = await companyOf(t, BLUE_OPAL_SECRETARY);
  for (const stage of [VELDABAN, COMPLETE]) {
    const f = visitor(t, stage, company);
    const lines = await talk(f, BLUE_OPAL_DIRECTOR);
    assert.equal(lines.length, 1, `${lines}`);
    assert.match(lines[0], WELCOME_BACK);
    assert.equal(/\[/.test(lines[0]), false, lines[0]);
  }
  const f = visitor(t, CONSORTIUM, company);
  assert.match((await talk(f, YELLOW_FORTUNE_DIRECTOR))[0], BRUSH_OFF);
  const lines = await talk(f, YELLOW_FORTUNE_SECRETARY, ["I have to go!"]);
  assert.match(lines[1], /: Who are you\?\|Where am I\?\|I have to go!$/);
  assert.equal(f.player.getAttribute("quest.giant_dwarf.company"), company);
});

test("the Red Axe's two have their one line at every stage", async (t) => {
  for (const stage of [0, CONSORTIUM, VELDABAN, COMPLETE]) {
    assert.deepEqual(await talk(visitor(t, stage), 5997), ["Red Axe Secretary: Don't bother me!"]);
    assert.deepEqual(await talk(visitor(t, stage), 6025), ["Red Axe Director: I am conducting a meeting here, begone!"]);
  }
});

test("Forgettable Tale... still gets the member's director for its boarded up tunnel", async (t) => {
  const company = await companyOf(t, BLUE_OPAL_SECRETARY);
  const f = visitor(t, COMPLETE, company);
  h.quest("forgettable_tale").setStage(f.player, 11);
  const lines = await talk(f, BLUE_OPAL_DIRECTOR);
  // Live greets with his usual words first (rsprox.com 327b24a21c014aa1ae5d4efdccc117b8 tick 429).
  assert.ok(lines.some((line) => line.includes("Can you help me with a boarded up tunnel?")), `${lines}`);
});

test("Boulder greets a friend of Snowflake only once Making Friends with My Arm is done", async (t) => {
  const quest = h.quest("making_friends_with_my_arm");
  const at = async (stage, pick = "I'll be back!") => {
    const f = h.actor(t, { stage: 0, done: [], at: WEISS });
    if (stage) quest.setStage(f.player, stage);
    return talk(f, 8442, [pick], WEISS);
  };
  assert.match((await at(quest.completionValue, "I'll be off."))[0], /^Boulder: Hey, friend of Snowflake!/);
  assert.deepEqual(await at(0), []);
  assert.deepEqual(await at(45), []);
  assert.match((await at(35))[0], /^Boulder: What you want, human\?/);
});

test("Adala points at Patzi before Death on the Isle, and asks after the uniforms once it is on", async (t) => {
  const at = (stage) => {
    const f = h.actor(t, { stage: 0, done: [], at: PALACE });
    if (stage) h.quest("death_on_the_isle").setStage(f.player, stage);
    return talk(f, 13822);
  };
  assert.deepEqual(await at(0), ["Adala: Don't mind me, but if you're looking for something to do, this man here needs a hand."]);
  assert.equal((await at(2))[0], "Adala: Any luck finding that villa with the spare uniforms in yet?");
});

test("Gertrude's cat answers a catspeak amulet by where the player's own cat is", async (t) => {
  const KITTEN = 1555, at = async (put) => {
    const f = h.actor(t, { stage: 0, done: ["gertrudes_cat"], at: LUMBER_YARD });
    f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(h.core.ItemIdentifiers.CATSPEAK_AMULET, 1));
    put(f.player);
    const [x, y, z] = LUMBER_YARD;
    return h.converse(f, () => h.talk(f, h.spawn(f, 3497, [x + 1, y, z]), 4));
  };
  const none = await at(() => {});
  assert.equal(none[4], "PLAYER: They're cute little creatures, aren't they?");
  assert.match(none.at(-1), /^Gertrude's cat: You too, .+\.$/);
  const banked = await at((p) => p.getBank(0).add(new h.core.Item(KITTEN, 1), false));
  assert.deepEqual(banked.slice(4), [
    "PLAYER: They're cute little creatures, aren't they? I've got one in my bank.",
    "Gertrude's cat: You've put one of my children in your bank?",
    "PLAYER: Oops, did I say 'in my bank'? I meant...",
    "Gertrude's cat: Mmm?",
    "PLAYER: ... um ...",
    "PLAYER: I meant to say: 'They're cute little creatures, aren't they? I've got one, gott sei danke!'",
    "Gertrude's cat: Nice try. That didn't even rhyme.",
  ]);
});

test("the player's carried cat comes out to follow and speaks with its own head", async (t) => {
  const KITTENS = [1555, 1556, 1557], HEADS = [5591, 5592, 5593];
  for (const [i, kitten] of KITTENS.entries()) {
    const f = h.actor(t, { stage: 0, done: ["gertrudes_cat"], at: LUMBER_YARD });
    f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(h.core.ItemIdentifiers.CATSPEAK_AMULET, 1));
    f.player.getInventory().add(new h.core.Item(kitten, 1), false);
    const [x, y, z] = LUMBER_YARD, from = f.said.length;
    const lines = await h.converse(f, () => h.talk(f, h.spawn(f, 3497, [x + 1, y, z]), 4));
    assert.equal(lines[4], "Cat: Hi Mommy!");
    assert.deepEqual(f.said.slice(from).filter((line) => line.who === "Cat").map((line) => line.npcId), [HEADS[i], HEADS[i]]);
    assert.equal(f.player.getInventory().getAmount(kitten), 0);
    const current = { player: f.player, pet: null };
    h.PM.emitCustomEvent("pets:current", current);
    assert.equal(current.pet?.getId() ?? null, HEADS[i]);
  }
});

test("a carried cat stays carried while Zanik follows the player", async (t) => {
  const { STAGE } = require("../plugins/quests/deathtothedorgeshuun/Script.DeathToTheDorgeshuun.js");
  const KITTEN = 1555, zanik = (f) => {
    const place = { player: f.player, itemId: KITTEN, reward: false, message: null };
    h.PM.emitCustomEvent("pets:can-drop", place);
    return place.message !== null;
  };
  const f = h.actor(t, { stage: 0, done: ["gertrudes_cat"], at: LUMBER_YARD });
  h.quest("death_to_the_dorgeshuun").setStage(f.player, STAGE.TOURING);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.ticks(f, 3);
  assert.equal(zanik(f), true, "Zanik follows");
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(h.core.ItemIdentifiers.CATSPEAK_AMULET, 1));
  f.player.getInventory().add(new h.core.Item(KITTEN, 1), false);
  const [x, y, z] = LUMBER_YARD;
  const lines = await h.converse(f, () => h.talk(f, h.spawn(f, 3497, [x + 1, y, z]), 4));
  assert.match(lines.at(-1), /^Gertrude's cat: Good, good\./);
  assert.equal(f.player.getInventory().getAmount(KITTEN), 1);
  const current = { player: f.player, pet: null };
  h.PM.emitCustomEvent("pets:current", current);
  assert.equal(current.pet === null, true);
  assert.equal(zanik(f), true, "Zanik still follows");
});

test("each secretary answers for their own company, in the quest's menu too", async (t) => {
  const NAMES = ["Purple Pewter", "Yellow Fortune", "Blue Opal", "Green Gemstone", "White Chisel", "Silver Cog", "Brown Engine"];
  for (const [i, id] of SECRETARIES.entries()) {
    const others = NAMES.filter((name) => name !== NAMES[i]);
    for (const stage of [STARTED, CONSORTIUM]) {
      for (let round = 0; round < 6; round++) { // the greeting and the "Where am I?" line are drawn at random
        const lines = await talk(visitor(t, stage), id, ["Who are you?", "Where am I?", "I have to go!"]);
        assert.ok(lines.includes(`${NAMES[i]} Secretary: I am the head secretary of the ${NAMES[i]}.`), `${lines}`);
        assert.ok(lines.some((line) => new RegExp(`(offices|official residence|headquarters) of the ${NAMES[i]}\\.$`).test(line)), `${lines}`);
        assert.match(lines.at(-1), /Goodbye, human\.|See you later\.|Okay\./);
        assert.equal(lines.some((line) => line.includes("Dialogue 1") || others.some((name) => line.includes(name))), false, `${lines}`);
      }
    }
  }
});

test("a director names their own company, not the player's", async (t) => {
  for (const company of [0, await companyOf(t, BLUE_OPAL_SECRETARY)]) {
    const seen = await everyLine(() => talk(visitor(t, STARTED, company), YELLOW_FORTUNE_DIRECTOR));
    assert.ok(seen.has("Yellow Fortune Director: My secretary will deal with any inquiries you have about the Yellow Fortune."), `${[...seen]}`);
  }
});

test("a director welcomes a player who has promised to speak up for them", async (t) => {
  const company = await companyOf(t, BLUE_OPAL_SECRETARY);
  const at = (id) => talk(h.actor(t, { stage: VELDABAN, done: [], at: PALACE, attributes: { "quest.giant_dwarf.company": company } }), id);
  assert.equal([...await everyLine(() => at(BLUE_OPAL_DIRECTOR))].some((line) => BRUSH_OFF.test(line)), false);
  assert.match((await at(YELLOW_FORTUNE_DIRECTOR))[0], BRUSH_OFF);
});
