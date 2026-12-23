// Run after `yarn build`: node --test tests/garden-of-death-tablet.test.cjs
// The Garden of Death's stone tablets as the client gets them, against public rsprox.com and rsprox.net recordings.
// Real packets, plugins, cache and map (tests/quest-capture-harness.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { worldTick } = require("./capture-diff.cjs");

const RUIN = [1309, 9871, 0];
const TRANSLATIONS = 804, TRANSLATE_BUTTON = 5, FULLY_TRANSLATED_VARBIT = 14675;
const TABLET = 748, BACKGROUND = (TABLET << 16) | 1, STONE = 46830;
const THREE = "island|water|time|vessel|north|west|poison|body|food|earth";
const THIRD = `${THREE}|make|yes|no|move|east|south`;
const plain = (text) => text.replace(/<[^>]*>/g, "");
let I;

before(async () => {
  h.key = "the_garden_of_death";
  await h.setup([RUIN]);
  h.tick = (f) => worldTick(h, f);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

/** Reads `tablet` knowing `words`: the model sent, the lines by child, and the order of the packets. */
async function read(t, stage, tablet, words) {
  const f = h.actor(t, { stage, at: RUIN, done: [], items: [tablet, I.WORD_TRANSLATIONS, I.WARNING_NOTE], attributes: { "garden-of-death:translations": words } });
  h.ticks(f, 6);
  const sent = { models: [], lines: {}, order: [] }, sender = f.player.getPacketSender();
  for (const name of ["sendInterfaceRawModel", "sendString", "sendInterface"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      sent.order.push(name);
      if (name === "sendInterfaceRawModel") sent.models.push(args);
      if (name === "sendString" && args[1] >>> 16 === TABLET && args[0]) sent.lines[args[1] & 0xffff] = args[0];
      return original(...args);
    };
  }
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === tablet);
  await f.connection.dispatch([{ type: "inventory_action", slot, itemId: tablet, widgetId: 3214, option: "Read" }]);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), TABLET);
  return sent;
}

// 4dfe341f t1627, t1915, t2113, t2386: the same model at every tablet, before the interface opens.
test("every tablet opens on live's stone", async (t) => {
  for (const [stage, tablet] of [[8, I.STONE_TABLET_6], [26, I.STONE_TABLET_7], [36, I.STONE_TABLET_8], [46, I.STONE_TABLET_9]]) {
    const { models, order } = await read(t, stage, tablet, "");
    assert.deepEqual(models, [[BACKGROUND, STONE]]);
    assert.ok(order.indexOf("sendInterfaceRawModel") < order.indexOf("sendInterface"));
  }
});

// The last tablet's lines for each recorded set of known words, as the player reads them.
const TOP = { 6: "Miki achi ami. Tlane chua rani miki. Lini antil. Antil tepat. Ami tal. Tal toka", 7: "ami. Zema-Tal tepat." };
const READS = {
  "cb452112 t2704": { stage: 46, words: THIRD,
    9: "Time poison no. Garden make rani time. Move antil. Antil tepat. No tal.", 10: "Tal vessel no. Zema-Tal tepat." },
  "4dfe341f t2479": { stage: 50, words: `${THIRD}|arrive|few|big|moon|life|death|mind|home|fire`,
    9: "Death poison no. Garden make moon death. Move home. Home fire. No", 10: "life. Life vessel no. Zema-Tal fire." },
  "25ba13c3 t4531": { stage: 50, words: `${THIRD}|arrive|few|big|sun|moon|life|death|home|air|fire`,
    9: "Death poison no. Garden make moon death. Move home. Home fire. No", 10: "life. Life vessel no. Zema-Tal fire." },
  "e17a0b04 t5034": { stage: 50, words: `${THIRD}|arrive|few|big|moon|life|mind|home|air|fire`,
    9: "Time poison no. Garden make moon time. Move home. Home fire. No life.", 10: "Life vessel no. Zema-Tal fire." },
  "615b1743 t13313": { stage: 50, words: `${THIRD}|arrive|few|sun|moon|life|death|home|air|fire`,
    9: "Death poison no. Garden make moon death. Move home. Home fire. No", 10: "life. Life vessel no. Zema-Tal fire." },
};
for (const [name, { stage, words, ...lines }] of Object.entries(READS)) {
  test(`the last tablet's lines with the words known at ${name}`, async (t) => {
    const sent = await read(t, stage, I.STONE_TABLET_9, words);
    assert.deepEqual(Object.fromEntries(Object.entries(sent.lines).map(([child, text]) => [child, plain(text)])), { ...TOP, ...lines });
  });
}

// rsprox.net 1692 t802 (revision 226): the first tablet read again after the quest, "water" known and "lake" not.
const green = (word) => `<col=33cc59>${word}</col>`, blue = (word) => `<col=32b5ff>${word}</col>`;
const FINISHED = `${THIRD}|arrive|few|big|sun|moon|life|death|mind|home|air|fire`;
test("the first tablet shows water in blue: lake is the word there", async (t) => {
  const { lines } = await read(t, 56, I.STONE_TABLET_6, FINISHED);
  assert.deepEqual(lines, {
    6: "Amok miki. Tal toka kemo. Lini toka makt. Tal tlane osto ates ikam.",
    8: `${blue("Few")} ${green("time")}. ${blue("Life")} ${green("vessel")} ${blue("yes")}. ${blue("Move")} ${green("vessel")} ${green("north")}. ${green("Life")} ${green("garden")} ${green("below")} ${blue("water")}`,
    9: `${green("island")}.`,
  });
});

// 1692 t202 has "water" accepted; t372 shows it in green on the second tablet.
test("water and lake are both accepted, and fully translating the tablets takes both", async (t) => {
  const f = h.actor(t, { stage: 56, at: RUIN, done: [], items: [I.WORD_TRANSLATIONS, I.STONE_TABLET_6, I.STONE_TABLET_7], attributes: { "garden-of-death:translations": "little|time|soul|vessel|success|send|north|life|island|many|body|feed|knowledge|transfer|west|poison|land|arrive|death|create|deliver|south|east|forest|failure|plant|dark|home|destroy|no" } });
  h.ticks(f, 6);
  const send = async (packet) => { await f.connection.dispatch([packet]); h.tick(f); };
  const use = (id) => send({ type: "inventory_action", slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === id), itemId: id, widgetId: 3214, option: "Read" });
  const fully = () => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === FULLY_TRANSLATED_VARBIT && args[1] === 1).length;
  await use(I.WORD_TRANSLATIONS);
  await send({ type: "widget_action", widgetId: (TRANSLATIONS << 16) | TRANSLATE_BUTTON, groupId: TRANSLATIONS, childId: TRANSLATE_BUTTON, buttonNum: 1 });
  await send({ type: "dialogue_input", value: "water" });
  assert.equal(h.shown(f).text, "You've discovered a new translation: Water = Ates");
  await h.continueLine(f);
  assert.equal(h.shown(f).title, "Attempt another translation?");
  assert.equal(fully(), 0);
  await h.choose(f, "Yes.");
  await send({ type: "dialogue_input", value: "lake" });
  assert.equal(h.shown(f).text, "You've discovered a new translation: Lake = Ates");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "You feel that you've translated enough words to fully understand all of the stone tablets!");
  assert.equal(fully(), 1);
  const text = async (id) => { const from = f.calls.length; await use(id); return f.calls.slice(from).filter(({ name, args }) => name === "sendString" && args[1] >>> 16 === TABLET).map(({ args }) => args[0]).join(" "); };
  assert.ok((await text(I.STONE_TABLET_6)).includes(green("lake")));
  assert.ok((await text(I.STONE_TABLET_7)).includes(green("water")));
});
