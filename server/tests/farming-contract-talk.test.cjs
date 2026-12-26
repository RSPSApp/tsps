// Run after `yarn build`: node --test tests/farming-contract-talk.test.cjs
// Guildmaster Jane's farming contract talk in her recorded words (rsprox 238/4222, 243/975961, 243/975965, 243/976033).
// Her request, reminder and reward used to be chat messages of our own. Real plugins and Player, native clicks.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const JANE = 8628, TILE = [1249, 3725, 0], BESIDE = [1249, 3724, 0];
let Guild, Data, Patches;
before(async () => {
  await h.setup([TILE]);
  Guild = require("../plugins/skills/farming/Guild.Farming");
  Data = require("../plugins/skills/farming/Data.Farming");
  Patches = require("../plugins/skills/farming/Patches.Farming");
});
after(() => h.teardown());

function visitor(t, farming = 99) {
  const f = h.actor(t, { at: BESIDE, farming });
  f.jane = h.spawn(f, JANE, TILE);
  f.farm = Patches.farmFor(f.player);
  return f;
}

/** The dialogue on show: "PLAYER: ..", "JANE: .." or the menu's "[title] option|option". */
function shown(f) {
  const line = f.player.getDialogueManager().getCurrent();
  if (!line) return undefined;
  if (line instanceof h.core.OptionDialogue) return `[${line.getTitle() ?? ""}] ${line.options.join("|")}`;
  return `${line instanceof h.core.PlayerDialogue ? "PLAYER" : "JANE"}: ${line.getText()}`;
}

/** Talks to Jane, continuing her lines and answering each menu with the next pick; returns everything shown. */
async function talk(f, ...picks) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "npc_option", index: f.jane.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 10 && !shown(f); i++) h.tick(f);
  const seen = [];
  for (let line; (line = shown(f)) && seen.length < 40;) {
    seen.push(line);
    if (!line.startsWith("[")) { await h.continueLine(f); continue; }
    if (!picks.length) break;
    const option = f.player.getDialogueManager().getCurrent().options.indexOf(picks[0]);
    assert.ok(option >= 0, `${picks[0]} in ${line}`);
    picks.shift();
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: option + 1 }]);
    h.tick(f);
  }
  return seen;
}

/** Makes Jane's next pick of a `difficulty` contract this crop. */
function nextCrop(t, difficulty, crop, farming = 99, previous) {
  const crops = Guild.CONTRACTS[difficulty].filter(([level]) => level <= farming)
    .flatMap(([, , keys]) => keys.split(" ")).filter((key) => key !== previous);
  t.mock.method(Math, "random", () => (crops.indexOf(crop) + 0.5) / crops.length);
}

const LEVELS = "[] Easy Contract (Requires 45 Farming)|Medium Contract (Requires 65 Farming)|Hard Contract (Requires 85 Farming)";

test("an easy contract: the recorded request and reminder, with nothing easier to offer", async (t) => {
  const f = visitor(t);
  nextCrop(t, 0, "ROSEMARY");
  assert.deepEqual(await talk(f, "Easy Contract (Requires 45 Farming)"), [LEVELS,
    "PLAYER: Could I have an easy contract please?",
    "JANE: Please could you grow some rosemary for us? I'll reward you once it has been fully harvested."]);
  assert.equal(f.farm.contract.crop, "ROSEMARY");
  assert.deepEqual(await talk(f), ["PLAYER: What's my current farming contract?",
    "JANE: We need you to grow some rosemary. I'll reward you once it has been fully harvested."]);
  assert.deepEqual(f.messages.filter(({ text }) => /asks you to grow|contract is to grow/.test(text)), [], "no message of our own");
});

test("a hard contract swapped for an easier one, as in 238/4222", async (t) => {
  const f = visitor(t);
  nextCrop(t, 2, "DWARF_WEED");
  const before = await talk(f, "Hard Contract (Requires 85 Farming)");
  assert.deepEqual(before.slice(1), ["PLAYER: Could I have a hard contract please?",
    "JANE: Please could you grow some dwarf weed for us? I'll reward you once they have been fully harvested.",
    "[] Do you have anything easier?|Thank you."]);
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.equal((await talk(f, "Do you have anything easier?", "No thanks.")).at(-1), "[] Yes please.|No thanks.");
  assert.equal(f.farm.contract.crop, "DWARF_WEED", "No thanks keeps it");
  nextCrop(t, 1, "CADANTINE", 99, "DWARF_WEED");
  assert.deepEqual((await talk(f, "Do you have anything easier?", "Yes please.")).slice(3), [
    "PLAYER: Do you have anything easier?", "JANE: I suppose I could give you a different contract, if you're sure.",
    "[] Yes please.|No thanks.", "JANE: Very well then.",
    "JANE: Please could you grow some cadantine for us? I'll reward you once they have been fully harvested.",
    "[] Do you have anything easier?|Thank you."]);
  assert.deepEqual([f.farm.contract.crop, f.farm.contract.difficulty], ["CADANTINE", 1]);
});

test("a finished contract: the recorded message, seed pack and offer of another", async (t) => {
  const f = visitor(t), pack = Data.itemId("Seed pack");
  f.farm.contract = { crop: "ROSEMARY", tier: 1, difficulty: 0, complete: false };
  Guild.completeContract({ player: f.player, crop: "ROSEMARY", patch: { x: 1243, y: 3740, z: 0 } });
  assert.equal(f.messages.at(-1).text, "You've completed a Farming Guild Contract. You should return to Guildmaster Jane.");

  const inventory = f.player.getInventory();
  while (!inventory.isFull()) inventory.add(new h.core.Item(Data.itemId("Spade"), 1), false);
  assert.deepEqual(await talk(f), ["PLAYER: I've completed my farming contract.",
    "JANE: You'll be wanting a reward then. Come back when you have some room to take it."]);
  assert.equal(f.farm.contract.complete, true, "kept for when there is room");

  inventory.deleteNumber(Data.itemId("Spade"), 1);
  assert.deepEqual(await talk(f, "No."), ["PLAYER: I've completed my farming contract.",
    "JANE: You'll be wanting a reward then. Here's a seed pack.",
    "[Take another contract?] Yes.|No.|Take another easy contract.", "JANE: Come back when you want another one."]);
  assert.equal(inventory.getAmount(pack), 1);
  assert.equal(f.farm.contract, undefined);
  assert.equal(f.farm.contractsCompleted, 1);
});

test("taking another contract of the same difficulty, and one above the player's level", async (t) => {
  const f = visitor(t, 50);
  f.farm.contract = { crop: "ROSEMARY", tier: 1, difficulty: 0, complete: true };
  nextCrop(t, 0, "REDBERRIES", 50, "ROSEMARY");
  assert.equal((await talk(f, "Take another easy contract.")).at(-1),
    "JANE: Please could you grow some redberries for us? I'll reward you once you have checked their health.");
  delete f.farm.contract;
  const struck = "<str>Medium Contract (Requires 65 Farming)";
  assert.equal((await talk(f, struck))[0], `[] Easy Contract (Requires 45 Farming)|${struck}|<str>Hard Contract (Requires 85 Farming)`);
  assert.equal(f.farm.contract, undefined);
});

test("every contract crop is named as one plant or as some, with its health or its harvest", () => {
  const words = Object.fromEntries([...new Set(Guild.CONTRACTS.flat().flatMap(([, , keys]) => keys.split(" ")))]
    .map((key) => [key, Object.values(Guild.contractWords(key)).join(" / ")]));
  assert.ok(Object.values(words).every((line) => /^(an? [a-z ]+ \/ you have checked its health|some [a-z ]+ \/ (you have checked their health|it has been fully harvested|they have been fully harvested))$/.test(line)),
    JSON.stringify(words));
  for (const [key, line] of Object.entries({
    CURRY: "a curry tree / you have checked its health", APPLE: "an apple tree / you have checked its health",
    OAK: "an oak tree / you have checked its health", PINEAPPLE: "a pineapple plant / you have checked its health",
    CACTUS: "a cactus / you have checked its health", POTATO_CACTUS: "some potato cacti / you have checked their health",
    ROSEMARY: "some rosemary / it has been fully harvested", DWARF_WEED: "some dwarf weed / they have been fully harvested",
    SNAPE_GRASS: "some snape grass / they have been fully harvested", POTATO: "some potatoes / they have been fully harvested",
  })) assert.equal(words[key], line);
});