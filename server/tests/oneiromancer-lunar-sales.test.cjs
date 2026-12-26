// Run after `yarn build`: node --test tests/oneiromancer-lunar-sales.test.cjs
// Lunar Diplomacy done: the Oneiromancer sells a lost Lunar staff for 30,000 coins, and the other lost pieces at the Wiki's prices.
// Every plugin is loaded; the talk is opened and answered with the player's own clicks.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const ONEIROMANCER = 3835;
const COINS = 995, STAFF = 9084, SEAL = 9083;
/** Helm, torso, trousers, gloves, boots, cape, amulet, ring: the order she asks in. */
const PIECES = [9096, 9097, 9098, 9099, 9100, 9101, 9102, 9104];
const PAY = "Yeah, I'll pay that!", NO = "No thanks.";
const POOR = "Sorry dear, you don't have enough coins for that.";
const DONE = { "Lunar Diplomacy": "complete" };
const DREAMT = { ...DONE, "Dream Mentor": "complete" };

async function visit(t, { quests = DONE, coins = 0, bank = [], fill = 0 } = {}) {
  const v = await bossVisit(t, { at: [2151, 3866], quests });
  const { player, core } = v;
  const pack = player.getInventory();
  pack.resetItems();
  // Without the seal she sends them off the island (MoonClanSeal).
  player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(SEAL, 1));
  if (coins) pack.adds(COINS, coins);
  for (let i = 0; i < fill; i++) pack.adds(1511, 1);
  for (const id of bank) player.getBank(0).add(new core.Item(id, 1), false);
  v.has = (id) => pack.getAmount(id);
  const npc = v.PM.spawnNpc({ id: ONEIROMANCER, x: 2151, y: 3867, z: 0 });
  t.after(() => core.World.getRemoveNPCQueue().push(npc));
  v.tick();
  const menu = () => MultiChatboxPrompt.getPending(player)?.options ?? null;
  /** Talks to her, picking `answers` in turn; every line said and every menu shown. */
  v.talk = (...answers) => {
    const said = [];
    v.input(() => v.clickNpc(npc, "Talk-to"));
    v.ticks(2);
    for (let i = 0; i < 80; i++) {
      const options = menu();
      if (options) {
        said.push([...options]);
        const slot = options.indexOf(answers.shift()) + 1;
        if (!slot) break;
        MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot });
        continue;
      }
      const line = player.getDialogueManager().getCurrent()?.getText?.();
      if (line === undefined || line === null) break;
      said.push(line);
      player.getDialogueManager().advance();
    }
    return said;
  };
  return v;
}

test("a lost Lunar staff costs 30,000 coins, paid to the last coin, and is not sold twice", async (t) => {
  const v = await visit(t, { coins: 30_000, bank: PIECES });
  const said = v.talk(PAY);
  assert.equal(said[0], "Hi, how are things going?");
  assert.ok(said.includes("I've misplaced my staff."), JSON.stringify(said));
  assert.ok(said.includes("But it's going to cost you! It will be 30000 coins!"));
  assert.deepEqual(said.find(Array.isArray), [PAY, NO]);
  assert.deepEqual([v.has(STAFF), v.has(COINS)], [1, 0]);
  const again = v.talk();
  assert.ok(again.includes("Hi, how are things going?"));
  assert.ok(!again.some((line) => /misplaced|I've lost/.test(line)), JSON.stringify(again));
});

test("29,999 coins buy nothing, and neither does turning her down", async (t) => {
  const v = await visit(t, { coins: 29_999, bank: PIECES });
  assert.ok(v.talk(PAY).includes(POOR));
  assert.deepEqual([v.has(STAFF), v.has(COINS)], [0, 29_999]);
  v.player.getInventory().adds(COINS, 1);
  const said = v.talk(NO);
  assert.equal(said.at(-1), NO);
  assert.deepEqual([v.has(STAFF), v.has(COINS)], [0, 30_000]);
});

test("with no free space she takes nothing", async (t) => {
  const v = await visit(t, { coins: 30_000, bank: PIECES, fill: 27 });
  assert.equal(v.talk(PAY).at(-1), "Actually, I'll have to come back when I have a space to carry one.");
  assert.deepEqual([v.has(STAFF), v.has(COINS)], [0, 30_000]);
});

test("a staff in the bank is not lost", async (t) => {
  const v = await visit(t, { coins: 50_000, bank: [STAFF, ...PIECES] });
  assert.equal(v.talk(PAY).at(-1), "your knowledge!");
  assert.deepEqual([v.has(STAFF), v.has(COINS)], [0, 50_000]);
});

test("she goes through the other lost pieces in turn, each at its own price", async (t) => {
  const v = await visit(t, { coins: 300_000, bank: [STAFF] });
  const said = v.talk(PAY, NO, PAY, PAY, PAY, PAY, PAY, PAY);
  const names = ["Helm", "Torso", "Trousers", "Gloves", "Boots", "Cape", "Amulet", "Ring"];
  assert.deepEqual(said.filter((line) => String(line).startsWith("I've lost my")), names.map((name) => `I've lost my Lunar ${name}.`));
  assert.deepEqual(said.filter((line) => String(line).startsWith("But it's")).map((line) => Number(/\d+/.exec(line)[0])),
    [15_000, 120_000, 80_000, 10_000, 10_000, 12_000, 4_000, 2_000]);
  assert.deepEqual(PIECES.map(v.has), [1, 0, 1, 1, 1, 1, 1, 1]);
  assert.equal(v.has(COINS), 300_000 - 133_000);
});

test("a piece kept in the house's costume room is not lost", async (t) => {
  const v = await visit(t, { coins: 300_000, bank: [STAFF, ...PIECES.slice(1)] });
  v.player.setAttribute("construction:house", { rooms: [[[{ furnitureByLocation: { a: { hotspotKey: "MAGIC_WARDROBE", storage: { 9096: 1 } } } }]]] });
  assert.equal(v.talk(PAY).at(-1), "your knowledge!");
  assert.equal(v.has(COINS), 300_000);
});

test("after Dream Mentor her menu asks about Cyrisus too, and the sale is under the island", async (t) => {
  const v = await visit(t, { quests: DREAMT, coins: 30_000, bank: PIECES });
  const said = v.talk("The state of the island.", PAY);
  assert.equal(said[0], "Hello there. What do you want to talk about?");
  assert.deepEqual(said[1], ["The state of the island.", "Cyrisus.", "Nothing."]);
  assert.deepEqual([v.has(STAFF), v.has(COINS)], [1, 0]);
});

test("during Dream Mentor the same talk sells the staff", async (t) => {
  const v = await visit(t, { coins: 30_000, bank: PIECES });
  const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");
  getRegisteredQuests().find((quest) => quest.key === "dream_mentor").setStage(v.player, 24);
  const said = v.talk("The state of the island.", PAY);
  assert.ok(said.includes("I've misplaced my staff."), JSON.stringify(said));
  assert.deepEqual([v.has(STAFF), v.has(COINS)], [1, 0]);
});
