// Run after `yarn build`: node --test tests/garden-of-death-words.test.cjs
// The Garden of Death's word translations page, against public rsprox.com recordings.
// Real packets, plugins, cache and map (tests/quest-capture-harness.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { worldTick } = require("./capture-diff.cjs");

const RUIN = [1309, 9871, 0];
const PAGE = 804, PAGE_SCRIPT = 6945, TRANSLATE_BUTTON = 5;
const FIRST = ["Osto", "Tlane", "Tasol", "Kamat", "Moki", "Amok", "Miki", "Tal", "Toka", "Kemo", "Lini", "Makt", "Ates", "Ikam"];
const SECOND = [...FIRST, "Siua", "Olkat", "Kualt", "Yoka", "Silam", "Achi", "Xali"];
const THIRD = [...SECOND, "Xita", "Chua", "Uitt", "Takam"];
const FOURTH = [...THIRD, "Ami", "Rani", "Antil", "Tepat"];
const ONE = "island|water|time|vessel|north", TWO = `${ONE}|west|poison|body|food|earth`, THREE = `${TWO}|make|yes|no|move|arrive|east|south`;
let I;

before(async () => {
  h.key = "the_garden_of_death";
  await h.setup([RUIN]);
  h.tick = (f) => worldTick(h, f);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

async function send(f, packet) { await f.connection.dispatch([packet]); h.tick(f); }
const read = (f, id, option = "Read") => send(f, {
  type: "inventory_action", slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === id), itemId: id, widgetId: 3214, option,
});
function actor(t, stage, words, items = []) {
  const f = h.actor(t, { stage, at: RUIN, done: [], items: [I.WORD_TRANSLATIONS, ...items], attributes: { "garden-of-death:translations": words } });
  h.ticks(f, 6);
  const sender = f.player.getPacketSender(), script = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (id, ...args) => { if (id === PAGE_SCRIPT) f.page = args[0]; return script(id, ...args); };
  return f;
}
const listed = (f) => f.page.split("<br>").filter(Boolean).map((line) => line.split(" - ")[0]);

// The same four pages in all seven complete recordings; also cb452112 t2005, t2259, t2455, t2708 and 68af9cfd t6929, t7365, t7573, t7961.
for (const [at, stage, words, expected] of [
  ["4dfe341f t1650", 14, "", FIRST],
  ["68af9cfd t7008", 16, ONE, FIRST],
  ["4dfe341f t1920", 28, ONE, SECOND],
  ["4dfe341f t2117", 38, TWO, THIRD],
  ["4dfe341f t2390", 48, THREE, FOURTH],
]) {
  test(`the page lists the words of the tablets read (${at})`, async (t) => {
    const f = actor(t, stage, words);
    await read(f, I.WORD_TRANSLATIONS);
    assert.equal(f.player.getInterfaceId(), PAGE);
    assert.deepEqual(listed(f), expected);
  });
}

test("an inspected carving adds its words", async (t) => {
  const f = actor(t, 38, TWO, [I.WOOD_CARVING_5]);
  await read(f, I.WOOD_CARVING_5, "Inspect");
  await read(f, I.WORD_TRANSLATIONS);
  assert.deepEqual(listed(f), [...THIRD, "Tepat", "Ehke", "Ayak"]);
});

// 68af9cfd t7603: "No = Ami" is found with the third tablet, whose page doesn't list Ami.
test("a word not listed yet is still accepted, and listed from then on", async (t) => {
  const f = actor(t, 38, TWO);
  await read(f, I.WORD_TRANSLATIONS);
  assert.ok(!listed(f).includes("Ami"));
  await send(f, { type: "widget_action", widgetId: (PAGE << 16) | TRANSLATE_BUTTON, groupId: PAGE, childId: TRANSLATE_BUTTON, buttonNum: 1 });
  await send(f, { type: "dialogue_input", value: "no" });
  assert.equal(h.shown(f).text, "You've discovered a new translation: No = Ami");
  await read(f, I.WORD_TRANSLATIONS);
  assert.deepEqual(listed(f), [...THIRD, "Ami"]);
  assert.match(f.page, /Ami - No<br>/);
});
