// Run after `yarn build`: node --test tests/item-examines.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { examineItem } = require("../dist/game/content/ExaminePrice");

const GOLD_BAR = 2357;
const NOTED_GOLD_BAR = 2358;
const GOLD_BAR_PLACEHOLDER = 13890;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

test("a real item keeps the cache's examine", () => {
  assert.equal(ItemDefinition.forId(GOLD_BAR).getExamine(), "It's a bar of gold.");
});

test("every bank note uses the shared note examine", () => {
  assert.equal(ItemDefinition.forId(NOTED_GOLD_BAR).getExamine(), ItemDefinition.NOTED_EXAMINE);
  assert.equal(ItemDefinition.NOTED_EXAMINE, "Swap this note at any bank for the equivalent item.");
});

test("a bank placeholder examines as the item it stands in for", () => {
  assert.equal(ItemDefinition.forId(GOLD_BAR_PLACEHOLDER).getExamine(), "It's a bar of gold.");
});

test("the defaults cover every note and placeholder the cache leaves empty", () => {
  const mismatches = [];
  const count = CacheDefinitions.getCounts().items;
  for (let id = 0; id < count; id++) {
    const cached = CacheDefinitions.getItem(id);
    const definition = ItemDefinition.forId(id);
    if ((cached.examine ?? "").trim()) continue;
    if (cached.noteTemplate !== -1) {
      if (definition.getExamine() !== ItemDefinition.NOTED_EXAMINE) mismatches.push(["note", id, definition.getExamine()]);
    } else if (cached.placeholderTemplate !== -1) {
      const expected = ItemDefinition.forId(cached.placeholder).getExamine();
      if (definition.getExamine() !== expected) mismatches.push(["placeholder", id, definition.getExamine()]);
    }
  }
  assert.deepEqual(mismatches, []);
});

test("examining a note or placeholder sends its default text", () => {
  const messages = [];
  const player = {
    sendMessage: (message) => messages.push(message),
    getPacketSender: () => ({ getVarbit: () => 0 }),
  };
  examineItem(player, NOTED_GOLD_BAR, 1);
  examineItem(player, GOLD_BAR_PLACEHOLDER, 1);
  assert.deepEqual(messages, [ItemDefinition.NOTED_EXAMINE, "It's a bar of gold."]);
});
