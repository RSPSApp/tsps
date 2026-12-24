// Run after `yarn build`: node --test tests/garden-of-death-translate.test.cjs
// The Garden of Death's translation prompt against public rsprox.com recordings. Real packets, plugins, cache and map
// (tests/quest-capture-harness.cjs); the chat is checked in the packets the client gets.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { worldTick } = require("./capture-diff.cjs");
const { ChatType } = require("../dist/net/protocol/ClientProtocol");

const RUIN = [1309, 9871, 0], CAMP = [1312, 3471, 0], VARROCK = [3213, 3424]; // the ruins refuse teleports, the camp above does not
const TRANSLATIONS = 804, TRANSLATE_BUTTON = 5;
const INPUT_PROMPT_SCRIPT = 110;
const QUESTION = "Enter a possible translation for a word you've found:";
const CLICK_SOUND = 2266, DISCOVERY_SOUND = 2671;
let I;

before(async () => {
  h.key = "the_garden_of_death";
  await h.setup([RUIN, CAMP, VARROCK]);
  h.tick = (f) => worldTick(h, f);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, attributes = {}, at = RUIN) {
  const f = h.actor(t, { stage: 14, at, done: [], items: [I.WORD_TRANSLATIONS, I.STONE_TABLET_6, I.VARROCK_TELEPORT], attributes });
  f.prompts = [];
  const sender = f.player.getPacketSender(), script = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (id, ...args) => {
    if (id === INPUT_PROMPT_SCRIPT) f.prompts.push({ tick: f.tick, title: args[0] });
    return script(id, ...args);
  };
  h.ticks(f, 6);
  return f;
}
async function send(f, packet) { await f.connection.dispatch([packet]); h.tick(f); }
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const use = (f, id, option) => send(f, { type: "inventory_action", slot: slotOf(f, id), itemId: id, widgetId: 3214, option });
const read = (f, id) => use(f, id, "Read");
const pressTranslate = (f) => send(f, { type: "widget_action", widgetId: (TRANSLATIONS << 16) | TRANSLATE_BUTTON, groupId: TRANSLATIONS, childId: TRANSLATE_BUTTON, buttonNum: 1 });
const type = (f, value) => send(f, { type: "dialogue_input", value });
const lines = (f, text) => f.messages.filter((message) => message.text === text);
const sounds = (f, id) => f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === id).length;

async function openPrompt(f) {
  await read(f, I.WORD_TRANSLATIONS);
  assert.equal(f.player.getInterfaceId(), TRANSLATIONS);
  await pressTranslate(f);
}

// rsprox.com 55232d01 t542-548, 4dfe341f t1653-1660.
test("the Translate button clicks and asks; a new word is one chat line, then the menu", async (t) => {
  const f = actor(t);
  await openPrompt(f);
  assert.equal(sounds(f, CLICK_SOUND), 1);
  assert.deepEqual(f.prompts.map(({ title }) => title), [QUESTION]);
  await type(f, "vessel");
  assert.equal(h.shown(f).text, "You've discovered a new translation: Vessel = Toka");
  assert.deepEqual(lines(f, "You've discovered a new translation: Vessel = Toka").map(({ type }) => type), [ChatType.MESBOX]);
  assert.equal(sounds(f, DISCOVERY_SOUND), 1);
  await h.continueLine(f);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Attempt another translation?" });
});

// rsprox.com 4dfe341f t1668-1672 and t1687-1695, 68af9cfd t7614-7616.
test("a word already found is named, and Continue asks for another at once", async (t) => {
  const f = actor(t, { "garden-of-death:translations": "vessel" });
  await openPrompt(f);
  await type(f, "vessel");
  assert.equal(h.shown(f).text, "You've already discovered this translation: Vessel = Toka");
  assert.deepEqual(lines(f, "You've already discovered this translation: Vessel = Toka").map(({ type }) => type), [ChatType.MESBOX]);
  assert.equal(sounds(f, DISCOVERY_SOUND), 0);
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "no menu and no box");
  assert.equal(f.prompts.length, 2);
  assert.equal(f.prompts[1].tick, f.tick, "on the tick of the Continue");
  await type(f, "island");
  assert.equal(h.shown(f).text, "You've discovered a new translation: Island = Ikam");
});

// rsprox.com 68af9cfd t7609-7614.
test("a word that fits nothing: the refusal once, then Continue asks again at once", async (t) => {
  const f = actor(t);
  await openPrompt(f);
  await type(f, "nii");
  const refusal = "You can't think of any suitable translations for that word.";
  assert.equal(h.shown(f).text, refusal);
  assert.deepEqual(lines(f, refusal).map(({ type }) => type), [ChatType.MESBOX]);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(f.prompts.length, 2);
});

// No public recording: from the Wiki (The Garden of Death, Changes, 7 December 2022), "Players are now prompted whether they
// want to attempt another translation after inputting a correct one."
test("a word whose tablet has not been read: the hint once, then Continue asks again at once", async (t) => {
  const f = actor(t);
  await openPrompt(f);
  await type(f, "poison"); // the second ruin's
  const hint = "You feel like that word has potential, but you can't think of any suitable translations for it at the moment.";
  assert.equal(h.shown(f).text, hint);
  assert.deepEqual(lines(f, hint).map(({ type }) => type), [ChatType.MESBOX]);
  assert.equal(sounds(f, DISCOVERY_SOUND), 0);
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "no menu and no box");
  assert.equal(f.prompts.length, 2);
  assert.equal(f.prompts[1].tick, f.tick, "on the tick of the Continue");
  await type(f, "island");
  assert.equal(h.shown(f).text, "You've discovered a new translation: Island = Ikam");
});

test("what ends the repeat: a lost item, reading the tablet, walking off, a teleport, a death, a logout", async (t) => {
  const again = async (at) => {
    const f = actor(t, { "garden-of-death:translations": "vessel" }, at);
    await openPrompt(f);
    await type(f, "vessel");
    return f;
  };
  // Continue twice in one tick asks once more only.
  let f = await again();
  const box = { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 };
  await f.connection.dispatch([box, box]);
  h.tick(f);
  assert.equal(f.prompts.length, 2);
  // The note is dropped while the box is up: no prompt without it.
  f = await again();
  f.player.getInventory().deleteNumber(I.WORD_TRANSLATIONS, 1);
  await h.continueLine(f);
  assert.equal(f.prompts.length, 1);
  assert.equal(f.player.getEnteredSyntaxAction(), null);
  // Reading the tablet over the prompt drops it: the word typed afterwards does nothing.
  for (const leave of [
    (g) => read(g, I.STONE_TABLET_6),
    (g) => send(g, { type: "move", worldX: RUIN[0], worldY: RUIN[1] + 2, modifierFlags: 0 }),
  ]) {
    f = await again();
    await h.continueLine(f);
    assert.ok(f.player.getEnteredSyntaxAction());
    await leave(f);
    h.ticks(f, 2);
    assert.equal(f.player.getEnteredSyntaxAction(), null);
    await type(f, "island");
    assert.equal(lines(f, "You've discovered a new translation: Island = Ikam").length, 0);
  }
  // Left with the box still up: its Continue, sent at once and again after the leaving is over, asks nothing.
  const { World } = h.core;
  for (const [how, { at, leave, gone }] of Object.entries({
    teleport: {
      at: CAMP,
      leave: (g) => use(g, I.VARROCK_TELEPORT, "Break"),
      gone: (g) => Math.abs(g.player.getLocation().getX() - VARROCK[0]) <= 3 && Math.abs(g.player.getLocation().getY() - VARROCK[1]) <= 3,
    },
    death: {
      leave: (g) => { g.player.setHitpoints(0); g.player.appendDeath(); h.tick(g); },
      gone: (g) => g.player.getHitpoints() > 0 && g.player.getLocation().getY() < 4000, // respawned
    },
    // World's own tick answers the logout button.
    logout: {
      leave: async (g) => { await g.connection.dispatch([{ type: "logout" }]); World.process(); },
      gone: (g) => g.player.hasLeftWorld(),
    },
  })) {
    f = await again(at);
    assert.ok(h.shown(f), how);
    await leave(f);
    await send(f, box);
    assert.equal(f.prompts.length, 1, `${how}: at once`);
    for (let n = 0; n < 15 && !gone(f); n++) h.tick(f);
    assert.ok(gone(f), how);
    await send(f, box);
    h.ticks(f, 2);
    assert.equal(f.prompts.length, 1, how);
    assert.equal(f.player.getEnteredSyntaxAction(), null, how);
  }
});
