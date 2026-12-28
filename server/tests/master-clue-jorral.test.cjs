// Run after `yarn build`: node --test tests/master-clue-jorral.test.cjs
// Jorral's talks and the master strange device as normal-world recordings show them (rsprox 1034, 1042, 3929,
// 3931). Real packets, every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TILE = [2437, 3347, 0];
const DEVICE_BOX = "ItemStatementDialogue: Jorral hands you the strange device.";
const SAME = "Jorral: Well this should function much the same, the deeper magic of the key itself is stored within this strange device.";
const FEEL_IT = "Jorral: You should feel it, and it will guide you to where you need to go.";
const NO_ROOM = "Jorral: You should make some room for it before I can give you it.";
const CAREFUL = "Jorral: Be careful with it, the raw magic can damage you unexpectedly when you feel it.";
const HURTS = "The power of the strange device hurts you in the process.";
const INACTIVE = "The strange device is inactive.";
let core, I, C, Runtime, master, key, jorral, device;

before(async () => {
  await h.setup([[TILE[0], TILE[1]]]);
  core = h.core;
  I = core.ItemIdentifiers;
  C = core.CacheDefinitions;
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  master = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName.get("master");
  key = Runtime.metaKey(master);
  jorral = Runtime.data(master).steps.find((step) => step.key === "cluehelper_cryptic_master_jorral");
  device = C.getObjId("master_device");
});
after(() => h.teardown());

function actor(t, { row = jorral.row, clue = true, items = [] } = {}) {
  const f = h.actor(t, { at: [TILE[0] - 1, TILE[1], TILE[2]], done: ["making_history"] });
  const inventory = f.player.getInventory();
  if (clue) inventory.setItem(0, new core.Item(I.CLUE_SCROLL_MASTER_, 1).setMetaValue(key, { version: 1, token: "jorral", revision: 0, completed: 1, length: 6, row }));
  items.forEach((id, index) => inventory.setItem(index + 1, new core.Item(id, 1)));
  f.jorral = h.spawn(f, jorral.npcIds[0], TILE);
  f.jorral.setScriptedMovement(true);
  f.heads = [];
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (...args) => { f.heads.push(args[1]); return animate(...args); };
  h.ticks(f, 5);
  return f;
}
/** Continues to the menu; a talk without one fails here. */
async function toMenu(f) {
  for (let i = 0; i < 10 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.who, "menu", "he asks about the key");
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const state = (f) => f.player.getInventory().getItems()[0].getMetaValue(key);
const opening = (f) => ["PLAYER: Hi Jorral, I have come to ask you to help with something.", `Jorral: What can I do for you ${f.player.getDisplayName()}?`,
  "ItemStatementDialogue: You show Jorral your clue scroll.", "Jorral: Ah! Remember that enchanted key you had to use previously?",
  "MENU[Select an option]: Yes, I do.|No, I don't."];
const spokenOf = (lines) => lines.map((line) => line.replace(/^.*?: /, ""));
/** Feels the device in its slot; returns the messages and boxes that follow. */
async function feel(f) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === device);
  const messages = f.messages.length;
  await h.dispatch(f, { type: "inventory_action", slot, itemId: device, widgetId: 3214, option: "Feel" });
  const box = h.shown(f)?.text;
  return { messages: f.messages.slice(messages).map(({ text }) => text), box };
}

test("Jorral is shown the clue, asks about the key and hands over the device: Yes (1034 ticks 2473-2484)", async (t) => {
  const f = actor(t);
  assert.deepEqual(await h.converse(f, () => h.talk(f, f.jorral), ["Yes, I do."]),
    [...opening(f), "PLAYER: Yes, I do.", SAME, FEEL_IT, DEVICE_BOX, CAREFUL]);
  assert.deepEqual(f.heads, [555, 588, 568, 567, 590, 589, 589]);
  assert.equal(count(f, device), 1);
  assert.equal(Runtime.data(master).byRow.get(state(f).hotcold).family, "hotcold");
});

test("Jorral explains the key to a player who does not remember it: No (1034 ticks 2338-2352)", async (t) => {
  const f = actor(t);
  assert.deepEqual(await h.converse(f, () => h.talk(f, f.jorral), ["No, I don't."]),
    [...opening(f), "PLAYER: No, I don't.", "Jorral: Ah, well the enchanted key can lead you to treasure. The magical nature of the key heats it up or cools it down, depending on your proximity to the treasure.",
      SAME, FEEL_IT, DEVICE_BOX, CAREFUL]);
  assert.deepEqual(f.heads, [555, 588, 568, 610, 590, 590, 589, 589]);
});

test("the device comes with its box, so leaving the last line keeps it; leaving before that gives nothing", async (t) => {
  const f = actor(t);
  await h.talk(f, f.jorral);
  await toMenu(f);
  await h.choose(f, "Yes, I do.");
  await h.continueLine(f);
  await h.continueLine(f);
  assert.equal(count(f, device), 0, "not before the box");
  const walkOff = async (g) => {
    await h.dispatch(g, { type: "move", worldX: TILE[0] - 3, worldY: TILE[1], modifierFlags: 0, run: false });
    h.ticks(g, 4);
    assert.equal(h.shown(g), null);
  };
  await walkOff(f);
  assert.equal(count(f, device), 0);
  assert.equal(state(f).hotcold, undefined);
  const lines = await h.converse(f, async () => {
    await h.talk(f, f.jorral);
  }, ["Yes, I do."]);
  assert.equal(lines.at(-1), CAREFUL);
  assert.equal(count(f, device), 1);
  // A clue put away while the menu is open: he has nothing to hand the device over for.
  const away = actor(t);
  await h.talk(away, away.jorral);
  await toMenu(away);
  away.player.getInventory().setItem(0, new core.Item(-1, 0));
  await h.converse(away, () => h.choose(away, "Yes, I do."));
  assert.equal(count(away, device), 0);
});

test("with a full pack the talk is the same and ends with him asking for room (1034 ticks 2640-2655)", async (t) => {
  const f = actor(t, { items: Array(27).fill(I.BRONZE_DAGGER) });
  assert.deepEqual(await h.converse(f, () => h.talk(f, f.jorral), ["Yes, I do."]),
    [...opening(f), "PLAYER: Yes, I do.", SAME, FEEL_IT, NO_ROOM]);
  assert.equal(f.heads.at(-1), 589);
  assert.equal(count(f, device), 0);
});

test("with the device carried he only gives advice (1034 ticks 2770-2772)", async (t) => {
  const f = actor(t, { items: [device] });
  assert.deepEqual(spokenOf(await h.converse(f, () => h.talk(f, f.jorral))),
    ["Hey Jorral, I have one of those clue scrolls again, do you have any advice?",
      "That strange device will guide you in the same way the key did. Feel it, but be careful as it is very powerful. Good luck."]);
  assert.deepEqual(f.heads, [568, 590]);
  assert.equal(count(f, device), 1);
});

test("a device the player already has works on Jorral's clue without a talk (3929 ticks 595-783, 3931 ticks 3695-3736 and 3952-3958)", async (t) => {
  const f = actor(t, { items: [device] });
  const first = await feel(f);
  assert.match(first.messages[0], /^The device is [a-z ]+\.$/, "a first reading, with nothing to compare");
  assert.equal(first.messages[1], HURTS);
  const target = state(f).hotcold;
  assert.equal(Runtime.data(master).byRow.get(target).family, "hotcold");
  const second = await feel(f);
  assert.match(second.messages[0], /and the same temperature as last time\.$/);
  assert.equal(state(f).hotcold, target, "it keeps pointing at the same place");
});

test("without a hot/cold clue the device is inactive and does not hurt: no master clue (1042 ticks 31, 131), or another step", async (t) => {
  const emote = Runtime.data(master).steps.find((step) => step.family === "emote");
  for (const options of [{ clue: false }, { row: emote.row }]) {
    const f = actor(t, { items: [device], ...options });
    assert.deepEqual(await feel(f), { messages: [INACTIVE], box: INACTIVE }, "the box, which the chatbox logs too; no reading and no damage line");
  }
});

const CLOSED = { active: false, group: -1 };
const chat = (f) => ({ active: f.player.getDialogueManager().isActive(), group: f.player.getPacketSender().getChatboxGroupId() });
/** Continues until `text` is up. */
async function toLine(f, text) {
  for (let i = 0; i < 10 && h.shown(f)?.text !== text; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, text);
}
const ADVICE = "That strange device will guide you in the same way the key did. Feel it, but be careful as it is very powerful. Good luck.";

test("every talk closes on one Continue past its last line (1034 ticks 2352, 2655 and 2772)", async (t) => {
  const carried = actor(t, { items: [device] });
  await h.talk(carried, carried.jorral);
  await toLine(carried, ADVICE);
  await h.continueLine(carried);
  assert.deepEqual(chat(carried), CLOSED);
  assert.equal(Runtime.data(master).byRow.get(state(carried).hotcold).family, "hotcold", "his advice aims the clue");
  for (const [items, last] of [[[], CAREFUL], [Array(27).fill(I.BRONZE_DAGGER), NO_ROOM]]) {
    const f = actor(t, { items });
    await h.talk(f, f.jorral);
    await toMenu(f);
    await h.choose(f, "Yes, I do.");
    await toLine(f, last.replace("Jorral: ", ""));
    await h.continueLine(f);
    assert.deepEqual(chat(f), CLOSED);
    assert.equal(state(f).hotcold != null, items.length === 0, "a full pack leaves the clue without a target");
  }
});

test("the clue dropped, or a device picked up, before he hands his over: the chat closes and gives nothing", async (t) => {
  for (const [name, change, devices] of [["clue dropped", (inventory) => inventory.setItem(0, new core.Item(-1, 0)), 0],
    ["device picked up", (inventory) => inventory.setItem(5, new core.Item(device, 1)), 1]]) {
    const f = actor(t);
    await h.talk(f, f.jorral);
    await toMenu(f);
    await h.choose(f, "Yes, I do.");
    await toLine(f, FEEL_IT.replace("Jorral: ", ""));
    change(f.player.getInventory());
    await h.continueLine(f);
    assert.deepEqual(chat(f), CLOSED, name);
    assert.equal(count(f, device), devices, name);
  }
});

test("a teleport or a killing blow before he hands the device over gives nothing", async (t) => {
  const ways = {
    teleport: (f) => { core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false); h.ticks(f, 8); },
    "killing blow": (f) => { f.player.setHitpoints(0); h.tick(f); },
  };
  for (const [name, leave] of Object.entries(ways)) {
    const f = actor(t);
    await h.talk(f, f.jorral);
    await toMenu(f);
    await h.choose(f, "Yes, I do.");
    await toLine(f, FEEL_IT.replace("Jorral: ", ""));
    leave(f);
    await h.continueLine(f);
    assert.deepEqual(chat(f), CLOSED, name);
    assert.equal(count(f, device), 0, name);
  }
});

test("a double click on him shows one talk from its start", async (t) => {
  const f = actor(t);
  const click = { type: "npc_option", index: f.jorral.getIndex(), clickType: 1 };
  await f.connection.dispatch([click, click]);
  h.ticks(f, 6);
  assert.deepEqual([...new Set(f.said.map(({ text }) => text))], ["Hi Jorral, I have come to ask you to help with something."]);
  await toMenu(f);
  await h.converse(f, () => h.choose(f, "Yes, I do."));
  assert.equal(count(f, device), 1);
});
