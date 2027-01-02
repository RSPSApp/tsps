// NPCs who look at whose god's gear the player wears, and hand-outs their talk promises: Malignius's bone seeds, the
// ratcatchers' book, the Chemist's sieve; Eodan's customers and Morgiana's tea. Real player, packets and transcripts.
// From server/: node --test tests/aligned-gear-and-lost-items.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const MALIGNIUS = 1783, MARWOLAETH = 9180, CHEMIST = 1146, EODAN = 8711, MORGIANA = 12103, TEA_SELLER = 12102;
const RATCATCHERS = [[4589, "Can you tell me more about the Rat Pits?"], [4592, "Can you tell me more about the pits?"], [4588, "Can you tell me more about the pits?"]];
const SPOT = [3254, 3451, 0];
let I;

before(async () => {
  await h.setup([[3254, 3451]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

function visit(t, options = {}) {
  const [x, y, z] = SPOT;
  const f = h.actor(t, { at: [x - 1, y, z], ...options });
  f.inv = f.player.getInventory();
  f.inv.resetItems();
  f.held = (...ids) => ids.map((id) => f.inv.getAmount(id));
  f.ask = async (npcId, ...picks) => {
    f.player.getDialogueManager().reset();
    f.player.getPacketSender().sendInterfaceRemoval();
    const npc = h.spawn(f, npcId, SPOT);
    return (await h.converse(f, () => h.talk(f, npc), picks)).join("\n");
  };
  return f;
}

test("Malignius swaps bone seeds for a lidded pot after Swan Song, and the option reads as words", async (t) => {
  const ASK = "Can I have some more bone seeds?";
  for (const [items, left, words] of [
    [[], [0, 0, 0, 0], /You fetch me a pot with a lid first/], [["POT"], [1, 0, 0, 0], /You fetch me a pot with a lid first/],
    [["POT", "POT_LID"], [0, 0, 0, 1], /have fun with them/], [["AIRTIGHT_POT", "POT", "POT_LID"], [1, 1, 0, 1], /have fun with them/],
  ]) {
    const f = visit(t, { done: ["swan_song"] });
    for (const key of items) f.inv.adds(I[key], 1);
    const said = await f.ask(MALIGNIUS, ASK);
    assert.match(said, words);
    assert.deepEqual(f.held(I.POT, I.POT_LID, I.AIRTIGHT_POT, I.BONE_SEEDS), left, items.join());
  }
  const early = await visit(t).ask(MALIGNIUS);
  assert.doesNotMatch(early, /bone seeds|If the player/);
});

test("Malignius and Marwolaeth see whose god's gear is worn", async (t) => {
  const { Equipment, Item } = h.core;
  for (const [cape, malignius, marwolaeth] of [
    [null, /Perhaps one day you shall learn ways/, /I see peace and prosperity/],
    [I.GUTHIX_CAPE, /Deluded lover of Guthix/, /I see peace and prosperity/],
    [I.SARADOMIN_CAPE, /Saradominist fool/, /I see a blinding light/],
    [I.ZAMORAK_CAPE, /your respect for our Lord Zamorak/, /I see a darkness so thick/],
  ]) {
    const f = visit(t);
    if (cape) f.player.getEquipment().setItem(Equipment.CAPE_SLOT, new Item(cape, 1));
    const both = [await f.ask(MALIGNIUS, "... MORE ...", "Who are you and what are you doing here?", "Is this like Summoning?"),
      await f.ask(MARWOLAETH, "What do you do here?", "Yes, tell me of my future...")];
    const all = [/Perhaps one day you shall learn ways/, /Deluded lover/, /Saradominist fool/, /your respect for our Lord Zamorak/,
      /I see peace/, /I see a blinding light/, /I see a darkness/];
    assert.match(both[0], malignius);
    assert.match(both[1], marwolaeth);
    assert.equal(all.filter((words) => words.test(both.join("\n"))).length, 2, both.join("\n"));
  }
});

test("each ratcatcher hands their book to whoever carries none", async (t) => {
  for (const [npcId, option] of RATCATCHERS) {
    const f = visit(t, { done: ["ratcatchers"] });
    assert.match(await f.ask(npcId, option), /Here take this/);
    assert.deepEqual(f.held(I.BOOK_3), [1]);
    assert.doesNotMatch(await f.ask(npcId, option), /Here take this/);
    assert.deepEqual(f.held(I.BOOK_3), [1]);
  }
});

test("the Chemist hands over his sieve once, and hears of the repellent and jar", async (t) => {
  const JARS = "No, I'm more interested in impling jars.", SIEVE = "Do you have a sieve I can use?";
  const f = visit(t);
  assert.match(await f.ask(CHEMIST, JARS, SIEVE), /Here, have this one/);
  assert.deepEqual(f.held(I.SIEVE), [1]);
  assert.match(await f.ask(CHEMIST, JARS, SIEVE), /Two sieves is a bit excessive/);
  f.inv.resetItems();
  f.player.getBank(0).adds(I.SIEVE, 1);
  assert.match(await f.ask(CHEMIST, JARS, SIEVE), /Are you sure you don't already have one/);
  assert.deepEqual(f.held(I.SIEVE), [0]);
  f.inv.adds(I.IMP_REPELLENT, 1);
  f.inv.adds(I.BUTTERFLY_JAR, 1);
  assert.match(await f.ask(CHEMIST, JARS), /As it happens, I do/);
});

test("Eodan's visitor owns up to Tan Leather only when able to cast it", async (t) => {
  const { Skill, MagicSpellbook } = h.core, ASK = "Now that you're free, why don't you leave?";
  for (const [book, level, words] of [["LUNAR", 78, /Those magic users/], ["LUNAR", 77, /that wouldn't help business/], ["NORMAL", 99, /that wouldn't help business/]]) {
    const f = visit(t);
    f.player.getSkillManager().setMaxLevel(Skill.MAGIC, level).setCurrentLevel(Skill.MAGIC, level, false);
    f.player.setSpellbook(MagicSpellbook[book]);
    assert.match(await f.ask(EODAN, ASK), words, `${book} ${level}`);
  }
});

test("Morgiana knows a returning visitor, and talks tea once Ali has been met", async (t) => {
  const TEA = "How's the tea here?";
  const f = visit(t);
  const first = await f.ask(MORGIANA, "I'd best be off.");
  assert.match(first, /let yourself in/);
  assert.doesNotMatch(first, /How's the tea here/);
  await f.ask(TEA_SELLER);
  assert.match(await f.ask(MORGIANA, TEA), /Ah, hello again[\s\S]*Saradomin's Wisdom/);
});
