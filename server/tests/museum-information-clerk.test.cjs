// The Varrock Museum's Information clerk: her skill rewards for Kudos, and how far along she says each exhibit is; and the
// archaeologists' answer to a full or missing cleaning kit. Real player, packets, map and transcript.
// From server/: node --test tests/museum-information-clerk.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CLERK = 1909, ARCHAEOLOGISTS = [1903, 1904, 1905, 1906, 1907, 1908];
const SPOT = [3254, 3451, 0];
const TEACH = "Yes, teach me something in those skills.", DIG = "Find out about the Dig Site exhibit.";
const TIMELINE = "Find out about the Timeline exhibit.", NATURAL = "Find out about the Natural History exhibit.";
const QUIZ = require("../plugins/world/data/natural-history-quiz.json").cases.map(({ varbit }) => varbit);

const PAGES = require("../data/definitions/npc-dialogues.json");

before(() => h.setup([[3254, 3451]], { definitions: true }));
after(() => h.teardown());

function visit(t, attributes = {}, { npc = CLERK, done = [] } = {}) {
  const [x, y, z] = SPOT;
  const f = h.actor(t, { at: [x - 1, y, z], attributes, done });
  f.npc = h.spawn(f, npc, SPOT);
  f.ask = async (...picks) => {
    f.player.getDialogueManager().reset();
    f.player.getPacketSender().sendInterfaceRemoval();
    const lines = (await h.converse(f, () => h.talk(f, f.npc), picks)).join("\n");
    for (let i = 0; i < 3; i++) h.tick(f);
    return lines;
  };
  f.xp = (name) => f.player.getSkillManager().getExperience(h.core.Skill[name]);
  return f;
}

test("the clerk teaches each reward once, and all that are due together", async (t) => {
  const SKILLS = ["MINING", "CRAFTING", "HUNTER", "PRAYER", "SLAYER", "SMITHING"];
  for (const [kudos, claimed, gained, words] of [
    [50, 0, null, /Welcome to Varrock Museum/],
    [51, 0, [1000, 0, 0, 0, 0, 0], /in the Mining skill/],
    [101, 0, [3500, 2500, 0, 0, 0, 0], /skills Mining and Crafting/],
    [101, 1, [2500, 2500, 0, 0, 0, 0], /skills Mining and Crafting/],
    [151, 2, [0, 4000, 4000, 4000, 4000, 4000], /skills Crafting, Smithing, Slayer, Prayer and Hunter/],
    [151, 0, [3500, 6500, 4000, 4000, 4000, 4000], /skills Mining, Crafting, Smithing/],
  ]) {
    const f = visit(t, { "museum:kudos": kudos, "museum:clerk-rewards": { claimed } });
    const before = SKILLS.map(f.xp), said = await f.ask(...(gained ? [TEACH, "Take a map of the Museum"] : []));
    assert.match(said, words);
    const rate = h.core.GameConstants?.EXP_MULTIPLIER ?? 1;
    const got = SKILLS.map((name, i) => f.xp(name) - before[i]);
    const unit = gained ? got[gained.findIndex(Boolean)] / gained.find(Boolean) : rate;
    assert.ok(unit > 0);
    assert.deepEqual(got, (gained ?? [0, 0, 0, 0, 0, 0]).map((xp) => xp * unit), `${kudos} Kudos, ${claimed} claimed`);
    assert.match(await f.ask(), /Welcome to Varrock Museum/);
    assert.deepEqual(SKILLS.map((name, i) => f.xp(name) - before[i]), got);
  }
});

test("the clerk pays with the message box, and No leaves the reward for later", async (t) => {
  // rsprox 235/00960: her two answers at tick 1583, and the box and the XP together at tick 1586.
  const f = visit(t, { "museum:kudos": 51 }), xp = f.xp("MINING"), manager = f.player.getDialogueManager();
  const lines = await h.converse(f, () => h.talk(f, f.npc), []);
  assert.deepEqual(h.core.MultiChatboxPrompt.getPending(f.player)?.options, [TEACH, "No"], JSON.stringify(lines));
  assert.match(await f.ask("No"), /I'll come back later/);
  assert.equal(f.xp("MINING"), xp);
  const say = f.player.getSkillManager(), add = say.addExperience.bind(say);
  let shown = null;
  say.addExperience = (...args) => { shown ??= manager.isActive(); return add(...args); };
  const taught = await f.ask(TEACH, "Take a map of the Museum");
  assert.match(taught, /anything else I can help you with/);
  assert.doesNotMatch(taught, /Welcome to Varrock Museum/, "straight to her menu (tick 1594)");
  assert.equal(shown, true, "paid during the talk");
  assert.ok(f.xp("MINING") > xp);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.MUSEUM_MAP), 1);
});

test("the clerk knows how far along each exhibit is", async (t) => {
  const finds = (count) => ({ "museum:state": { dig: { displayed: [1, 2, 3, 4, 5].slice(0, count) } } });
  const reports = (count) => ({ "museum:state": { minas: Array.from({ length: count }, (_, i) => `q${i}`) } });
  const cases = (count) => ({ "museum:natural-history": { cases: Object.fromEntries(QUIZ.slice(0, count).map((key) => [key, 3])) } });
  const DUG = { done: ["the_dig_site"] };
  for (const [option, attributes, words, options] of [
    [DIG, finds(0), /haven't passed your Earth Science exams/], [DIG, finds(0), /As you've passed your Earth Science exams/, DUG],
    [DIG, finds(2), /already helped out in the Dig Site exhibit/, DUG], [DIG, finds(5), /You have really helped out a lot/, DUG],
    [TIMELINE, reports(0), /You could help out in the Timeline exhibit/], [TIMELINE, reports(3), /you've helped out a bit in the Timeline/],
    [TIMELINE, reports(15), /you have filled up the display cases/],
    [NATURAL, cases(0), /Downstairs, in the Natural History exhibit/], [NATURAL, cases(2), /already demonstrated some of your knowledge/],
    [NATURAL, cases(QUIZ.length), /You really know your stuff/],
  ]) {
    assert.match(await visit(t, attributes, options).ask(option, "Bye"), words);
  }
});

test("each archaeologist sees whether the whole kit is held and worn", async (t) => {
  const HELP = "Yes, how can I help out?";
  const { Item, Equipment, ItemIdentifiers: I } = h.core;
  for (const npc of ARCHAEOLOGISTS) {
    // Their page had the player's options among the random greetings; they stand in a menu of their own.
    const [greetings, menu] = PAGES[h.core.NpcDefinition.forId(npc).getName()].variants["standard-dialogue"];
    assert.deepEqual([greetings.type, greetings.options.length, menu.type, menu.options.length], ["random", 3, "choice", 3]);
    const f = visit(t, {}, { npc, done: ["the_dig_site"] });
    f.player.getInventory().resetItems();
    for (const id of [I.TROWEL, I.ROCK_PICK, I.SPECIMEN_BRUSH]) f.player.getInventory().adds(id, 1);
    f.player.getEquipment().setItem(Equipment.HANDS_SLOT, new Item(I.LEATHER_GLOVES, 1));
    const missing = await f.ask(HELP);
    assert.match(missing, /get your equipment first/);
    assert.doesNotMatch(missing, /I see you have your equipment/);
    f.player.getEquipment().setItem(Equipment.FEET_SLOT, new Item(I.LEATHER_BOOTS, 1));
    const ready = await f.ask(HELP);
    assert.match(ready, /I see you have your equipment/);
    assert.doesNotMatch(ready, /get your equipment first/);
  }
});
