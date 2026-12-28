// Run after `yarn build`: node --test tests/demonic-skin-contract.test.cjs
// Demonic skin: Read the contract, Talk-to the Makeover Mage while carrying it, and confirm
// the hand-in. Sources: Wiki Transcript:Demonic_skin_contract and Transcript:Makeover Mage.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require(path.resolve(__dirname, "../dist/plugins/PluginManager"));
const { CacheDefinitions } = require(path.resolve(__dirname, "../dist/game/cache/CacheDefinitions"));

const MAGE = 1306;
const CONTRACT = 33302;
const NOTED = 33303;
const UNLOCK = "appearance:league-6-red-skin";
const UNLOCK_LINE = "You've unlocked Demonic Skin! You can now choose red skin whenever you visit the makeover mage.";
const READ_LINES = [
  "Hmmm... Let me see what this contract says.",
  "Demonic skin, sounds good!",
  "Terms of the contract blah blah blah... Pain and suffering... Yeah yeah, the usual.",
  "How do I actually use this?",
  "Oh, it says that I need to take it to the Makeover Mage!",
];
const READ_END = "To unlock demonic skin, give this contract to the <col=000080>Makeover Mage</col> southwest of Falador.";
const HAND_IN_QUESTION = "This contract will unlock the ability to choose Demonic Skin (red) during a makeover. Would you like to hand it in?";

async function world(t, setup) {
  const s = await scenario(t, setup);
  s.sdk.client.read.getDialog();
  s.messages = [];
  const send = s.player.sendMessage;
  s.player.sendMessage = function (message, ...rest) { s.messages.push(String(message)); return send.call(this, message, ...rest); };
  return s;
}

async function talk(s, choices = []) {
  const request = { player: s.player, npcId: MAGE, handled: false };
  PluginManager.emitCustomEvent("npc-dialogue:start", request);
  assert.ok(request.handled, "a conversation starts with the Makeover Mage");
  return read(s, choices);
}

async function read(s, choices = []) {
  const seen = [];
  const from = s.read ?? 0;
  const queue = [...choices];
  let idle = 0;
  for (let i = 0; i < 80 && idle < 4; i++) {
    await s.ticks(1);
    const dialog = s.sdk.client.read.getDialog();
    if (!dialog) { idle++; continue; }
    idle = 0;
    seen.push(dialog);
    if (dialog.kind === "options") {
      const next = queue.shift();
      if (typeof next !== "string") break;
      await s.sdk.client.actions.clickDialogByText(next);
    } else {
      s.sdk.client.write.continueDialog();
    }
  }
  for (const message of s.messages.slice(from)) seen.push({ kind: "message", text: message });
  s.read = s.messages.length;
  return seen;
}

const texts = (seen) => seen.map((dialog) => String(dialog.text ?? "").replace(/<br>/g, " "));
const optionsOf = (seen) => seen.filter((dialog) => dialog.kind === "options").map((dialog) => dialog.options.map((o) => o.text ?? o));

function clickRead(player, itemId) {
  const definition = CacheDefinitions.getItem(itemId);
  const clickType = definition.inventoryActions.indexOf("Read") + 1;
  assert.ok(clickType > 0, `item ${itemId} has Read`);
  let slot = -1;
  for (let index = 0; index < 28; index++) if (player.getInventory().get(index)?.getId() === itemId) slot = index;
  assert.ok(slot >= 0, `item ${itemId} is carried`);
  return PluginManager.emitItemAction({ player, item: player.getInventory().get(slot), slot, itemId, clickType, handled: false });
}

test("Read plays the contract transcript and leaves the item", async (t) => {
  const s = await world(t, { at: [2914, 3322, 0] });
  s.player.getInventory().adds(CONTRACT, 1);
  assert.equal(clickRead(s.player, CONTRACT), true);
  const seen = await read(s);
  for (const line of READ_LINES) assert.ok(texts(seen).includes(line), line);
  const box = seen.find((dialog) => dialog.kind === "item" && dialog.text === READ_END);
  assert.ok(box, `the last Read line is the contract's item box: ${JSON.stringify(seen.filter((d) => d.kind === "item" || d.kind === "statement"))}`);
  assert.equal(box.item, "Demonic skin contract");
  assert.equal(s.player.getInventory().getAmount(CONTRACT), 1);
  assert.equal(s.player.getAttribute(UNLOCK) === true, false);
});

test("Talk-to without the contract stays the ordinary makeover menu", async (t) => {
  const s = await world(t, { at: [2914, 3322, 0] });
  const seen = await talk(s);
  assert.ok(!optionsOf(seen).some((menu) => menu.includes("Ask about Demonic Skin.")));
});

test("a noted contract does not offer the demonic skin talk", async (t) => {
  const s = await world(t, { at: [2914, 3322, 0] });
  s.player.getInventory().adds(NOTED, 1);
  const seen = await talk(s);
  assert.ok(!optionsOf(seen).some((menu) => menu.includes("Ask about Demonic Skin.")));
});

test("handing in the contract unlocks red, consumes it, and saves the unlock", async (t) => {
  const s = await world(t, { at: [2914, 3322, 0] });
  s.player.getInventory().adds(CONTRACT, 1);
  const seen = await talk(s, ["Ask about Demonic Skin.", "Unlock Demonic Skin"]);
  assert.ok(optionsOf(seen).some((menu) => menu.includes("Ask about Demonic Skin.") && menu.includes("Talk about makeovers.")));
  assert.ok(texts(seen).includes("I need to show you this piece of skin!"));
  const box = seen.find((dialog) => dialog.kind === "item" && dialog.text === HAND_IN_QUESTION);
  assert.ok(box, "the hand-in question is the contract's item box");
  assert.equal(box.item, "Demonic skin contract");
  assert.ok(texts(seen).includes(UNLOCK_LINE) || s.messages.includes(UNLOCK_LINE));
  assert.ok(!s.messages.some((line) => line.endsWith("mage..")), "the unlock line has one full stop");
  assert.equal(s.player.getInventory().getAmount(CONTRACT), 0);
  assert.equal(s.player.getAttribute(UNLOCK), true);
  assert.equal(s.player.getPacketSender().getVarbit(13334), 1);
  assert.equal(s.player.getAppearance().isSkinColourUnlocked(13), true);
});

test("Talk about makeovers opens the ordinary makeover talk", async (t) => {
  const s = await world(t, { at: [2914, 3322, 0] });
  s.player.getInventory().adds(CONTRACT, 1);
  const seen = await talk(s, ["Talk about makeovers."]);
  assert.ok(optionsOf(seen).some((menu) => menu.includes("Talk about makeovers.")));
  assert.ok(!texts(seen).includes("I need to show you this piece of skin!"), "the Demonic Skin talk does not play");
  assert.ok(texts(seen).some((line) => line.includes("Hello there! I am known as the Makeover Mage!")));
  assert.ok(optionsOf(seen).some((menu) => menu.includes("Sure, I'll have a makeover.")));
  await read(s, ["Sure, I'll have a makeover."]);
  assert.equal(s.player.getInterfaceId(), 679, "the ordinary makeover opens the designer");
  assert.equal(s.player.getInventory().getAmount(CONTRACT), 1);
});

test("Cancel keeps the contract and leaves red locked", async (t) => {
  const s = await world(t, { at: [2914, 3322, 0] });
  s.player.getInventory().adds(CONTRACT, 1);
  await talk(s, ["Ask about Demonic Skin.", "Cancel."]);
  assert.equal(s.player.getInventory().getAmount(CONTRACT), 1);
  assert.equal(s.player.getAttribute(UNLOCK) === true, false);
  assert.equal(s.player.getAppearance().isSkinColourUnlocked(13), false);
});

test("Land of the Goblins keeps the mage's Talk-to at the recipe stages", async (t) => {
  const s = await world(t, { at: [2914, 3322, 0], quests: { "Land of the Goblins": 12 } });
  s.player.getInventory().adds(CONTRACT, 1);
  const seen = await talk(s);
  assert.ok(!optionsOf(seen).some((menu) => menu.includes("Ask about Demonic Skin.")),
    `quest talk should win: ${JSON.stringify(optionsOf(seen))}`);
});
