// Run after `yarn build`: node --test tests/druidic-ritual-capture.test.cjs
//
// Druidic Ritual against six whole-quest rsprox captures (105680, 105683, 105968, 105974, 106093,
// 106163; revisions 241-242), which agree on every step checked here. Real Player, PlayerSession and
// ClientConnection, the real plugins, cache and map: talks and clicks are packets. Tick numbers in
// comments are capture 105974's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KEY = "druidic_ritual";
const KAQEMEEX_TILE = [2925, 3486, 0];
const BY_KAQEMEEX = [2925, 3485, 0];
const SANFEW_TILE = [2899, 3429, 1];
const BY_SANFEW = [2899, 3428, 1];
const CAULDRON = [2893, 9831];
const BY_CAULDRON = [2893, 9832, 0];

let I;
let N;
before(async () => {
  await h.setup([[2925, 3486], [2899, 3429], [2893, 9831]]);
  h.key = KEY;
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(() => h.teardown());

const quest = () => h.quest(KEY);
const stage = (f) => quest().getStage(f.player);
const held = (f, id) => f.player.getInventory().getAmount(id);
const messages = (f) => f.messages.filter((m) => m.type !== h.core.ChatType.DIALOGUE).map((m) => String(m.text));
const RAW = () => [I.RAW_BEEF, I.RAW_RAT_MEAT, I.RAW_CHICKEN, I.RAW_BEAR_MEAT];
const ENCHANTED = () => [I.ENCHANTED_BEEF, I.ENCHANTED_RAT, I.ENCHANTED_CHICKEN, I.ENCHANTED_BEAR];

function actor(t, { stage: value = 0, items = [], at }) {
  const f = h.actor(t, { at, done: [] });
  quest().setStage(f.player, value);
  for (const id of items) f.player.getInventory().add(new h.core.Item(id, 1), false);
  return f;
}

function slotOf(f, itemId) {
  const items = f.player.getInventory().getItems();
  return items.findIndex((item) => item && item.getId() === itemId);
}

async function dip(f, itemId, slot = slotOf(f, itemId)) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  const before = f.messages.length;
  await f.connection.dispatch([{ type: "item_on_object", itemId, slot, widgetId: 149 << 16, objectId: 2142, x: CAULDRON[0], y: CAULDRON[1] }]);
  for (let i = 0; i < 12 && f.messages.length === before; i++) h.tick(f);
  h.tick(f);
}

/** Continues until `text` shows (a line or a menu option). */
async function until(f, text, limit = 80) {
  for (let i = 0; i < limit; i++) {
    const line = h.shown(f);
    if (line?.text?.startsWith(text) || (line?.who === "menu" && line.text.includes(text))) return;
    if (line && line.who !== "menu") await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`"${text}" never showed; said: ${JSON.stringify(f.said.slice(-6))}`);
}

test("Kaqemeex starts the quest on Yes (varp 80 = 1, tick 1616)", async (t) => {
  const f = actor(t, { at: BY_KAQEMEEX });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, N.KAQEMEEX, KAQEMEEX_TILE)), ["I'm in search of a quest.", "Yes."]);
  assert.equal(stage(f), 1);
  assert.ok(said.some((line) => line.includes("Excellent. Go to the village south")), JSON.stringify(said));
  assert.ok(messages(f).some((m) => m.includes("started a new quest")), JSON.stringify(messages(f)));
});

test("The quest is still unstarted while Kaqemeex says \"Okay, I will try and help.\"", async (t) => {
  const f = actor(t, { at: BY_KAQEMEEX });
  await h.talk(f, h.spawn(f, N.KAQEMEEX, KAQEMEEX_TILE));
  await until(f, "I'm in search of a quest.");
  await h.choose(f, "I'm in search of a quest.");
  await until(f, "Yes.");
  await h.choose(f, "Yes.");
  await until(f, "Okay, I will try and help.");
  assert.equal(stage(f), 0);
  await until(f, "Excellent. Go to the village south");
  assert.equal(stage(f), 1);
});

test("The Who are you? route also starts the quest, once, on Kaqemeex's reply", async (t) => {
  const f = actor(t, { at: BY_KAQEMEEX });
  await h.converse(f, () => h.talk(f, h.spawn(f, N.KAQEMEEX, KAQEMEEX_TILE)), ["Who are you?", "What about the stone circle full of dark wizards?", "Yes."]);
  assert.equal(stage(f), 1);
  assert.equal(messages(f).filter((m) => m.startsWith("You've started a new quest: ")).length, 1);
});

test("No. leaves the quest unstarted", async (t) => {
  const f = actor(t, { at: BY_KAQEMEEX });
  await h.converse(f, () => h.talk(f, h.spawn(f, N.KAQEMEEX, KAQEMEEX_TILE)), ["I'm in search of a quest.", "No."]);
  assert.equal(stage(f), 0);
  assert.ok(!messages(f).some((m) => m.startsWith("You've started a new quest")));
});

test("Sanfew sets stage 2 before the cauldron menu (tick 1718)", async (t) => {
  const f = actor(t, { stage: 1, at: BY_SANFEW });
  await h.talk(f, h.spawn(f, N.SANFEW, SANFEW_TILE));
  await until(f, "I've been sent to help purify");
  await h.choose(f, "I've been sent to help purify the Varrock stone circle.");
  await until(f, "Where can I find this cauldron?");
  // Live: VarpSmall(80, 2) arrives with the menu, so either answer keeps it.
  assert.equal(stage(f), 2);
  const menu = h.MultiChatboxPrompt.getPending(f.player);
  assert.deepEqual(menu.options, ["Where can I find this cauldron?", "Ok, I'll do that then."]);
  await h.choose(f, "Where can I find this cauldron?");
  assert.equal(stage(f), 2);
});

test("Each raw meat dips instantly with live's message; nothing else is consumed", async (t) => {
  const f = actor(t, { stage: 2, at: BY_CAULDRON, items: RAW() });
  const names = { [I.RAW_BEEF]: "raw beef", [I.RAW_RAT_MEAT]: "raw rat meat", [I.RAW_CHICKEN]: "raw chicken", [I.RAW_BEAR_MEAT]: "raw bear meat" };
  for (const [index, id] of RAW().entries()) {
    await dip(f, id);
    assert.equal(held(f, id), 0);
    assert.equal(held(f, ENCHANTED()[index]), 1);
    assert.ok(messages(f).includes(`You dip the ${names[id]} in the cauldron.`), JSON.stringify(messages(f)));
  }
  assert.ok(!f.animations?.length, `no dip animation on live: ${JSON.stringify(f.animations)}`);
});

test("Cauldron uses each selected meat and fills the first gap (8ccd46aa t754–772, with extra spares)", async (t) => {
  const items = [...RAW(), ...Array(17).fill(I.LOGS), I.RAW_RAT_MEAT, I.RAW_CHICKEN, I.RAW_BEAR_MEAT, I.LOGS, I.RAW_BEEF];
  const f = actor(t, { stage: 2, at: BY_CAULDRON, items });
  const inv = f.player.getInventory();
  inv.deleteAtSlot(4, 1);
  inv.swap(2, 4);
  for (const [slot, output, enchanted] of [
    [21, 2, I.ENCHANTED_RAT],
    [23, 21, I.ENCHANTED_BEAR],
    [25, 23, I.ENCHANTED_BEEF],
    [22, 22, I.ENCHANTED_CHICKEN],
  ]) {
    await dip(f, items[slot], slot);
    assert.equal(inv.get(output).getId(), enchanted);
    if (slot !== output) assert.equal(inv.get(slot).getId(), -1);
    assert.equal(held(f, items[slot]), 1);
  }
  assert.deepEqual([0, 1, 4, 3].map(slot => inv.get(slot).getId()), RAW());
});

test("The cauldron refuses meat outside the gathering stage", async (t) => {
  const f = actor(t, { stage: 4, at: BY_CAULDRON, items: [I.RAW_BEEF] });
  await dip(f, I.RAW_BEEF);
  assert.equal(held(f, I.RAW_BEEF), 1);
  assert.equal(held(f, I.ENCHANTED_BEEF), 0);
  assert.ok(messages(f).includes("Nothing interesting happens."), JSON.stringify(messages(f)));
});

test("Sanfew takes the meats on his last line, with varp 80 = 3 (tick 1907)", async (t) => {
  const f = actor(t, { stage: 2, at: BY_SANFEW, items: ENCHANTED() });
  await h.talk(f, h.spawn(f, N.SANFEW, SANFEW_TILE));
  await until(f, "Thank you so much adventurer!");
  // Live still holds the meats while "Thank you so much" shows (tick 1900).
  assert.equal(stage(f), 2);
  for (const id of ENCHANTED()) assert.equal(held(f, id), 1);
  await until(f, "Now go and talk to Kaqemeex");
  assert.equal(stage(f), 3);
  for (const id of ENCHANTED()) assert.equal(held(f, id), 0);
});

test("Without all four meats Sanfew keeps the stage", async (t) => {
  const f = actor(t, { stage: 2, at: BY_SANFEW, items: ENCHANTED().slice(1) });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, N.SANFEW, SANFEW_TILE)), ["I'll get on with it."]);
  assert.equal(stage(f), 2);
  assert.ok(said.some((line) => line.includes("No, not yet...")), JSON.stringify(said));
});

test("Kaqemeex completes the quest: 4 QP, 250 Herblore XP, live's scroll (tick 2036)", async (t) => {
  const f = actor(t, { stage: 3, at: BY_KAQEMEEX });
  const xp = f.player.getSkillManager().getExperience(h.core.Skill.HERBLORE);
  await h.converse(f, () => h.talk(f, h.spawn(f, N.KAQEMEEX, KAQEMEEX_TILE)));
  assert.equal(stage(f), 4);
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.HERBLORE) - xp, 250);
  assert.ok(messages(f).some((m) => m.includes("completed a quest")), JSON.stringify(messages(f)));
  // Live's scroll (interface 153): a marrentill, then these lines in this order.
  const texts = f.calls.filter((c) => c.name === "sendString").map((c) => String(c.args[0]));
  for (const line of ["You have completed Druidic Ritual!", "4 Quest Points", "Access to the Herblore Skill", "250 Herblore XP"]) {
    assert.ok(texts.includes(line), `${line} in ${JSON.stringify(texts.slice(-12))}`);
  }
  assert.ok(texts.indexOf("Access to the Herblore Skill") < texts.indexOf("250 Herblore XP"));
  assert.ok(f.calls.some((c) => c.name === "sendItemOnInterfaces" && c.args[1] === 251), "marrentill on the scroll");
});
