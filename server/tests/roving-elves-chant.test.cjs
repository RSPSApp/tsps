// node --test tests/roving-elves-chant.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const ILFEEN = 8676;
const SHIELD_STEP = "ZOi9-g";
const FIRST_SHIELD = "As this is the first one I've made for you it will be 750,000 coins. The cost should get cheaper as I get to know your resonance.";
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
});

function player() {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(8800);
  p.setUsername("ilfeen-chant");
  p.setRegistered(true);
  return p;
}

function chant(p) {
  PluginManager.emitCustomEvent("npc-dialogue:action", { player: p, npcId: ILFEEN, stepId: SHIELD_STEP });
}

test("Ilfeen's shield price drops by 150,000 after each chant and the first quote is not repeated", () => {
  const p = player();
  const I = core.ItemIdentifiers;
  const coins = () => p.getInventory().getAmount(I.COINS);
  p.getInventory().add(new core.Item(I.COINS, 2_000_000), false);
  p.getInventory().add(new core.Item(I.CRYSTAL_WEAPON_SEED, 2), false);
  const first = { player: p, npcId: ILFEEN, text: FIRST_SHIELD };
  PluginManager.emitCustomEvent("npc-dialogue:line", first);
  assert.notEqual(first.skip, true);
  chant(p);
  assert.equal(coins(), 1_250_000);
  assert.equal(p.getInventory().getAmount(I.CRYSTAL_SHIELD_3), 1);
  const later = { player: p, npcId: ILFEEN, text: FIRST_SHIELD };
  PluginManager.emitCustomEvent("npc-dialogue:line", later);
  assert.equal(later.text, "That will be 600,000 coins.");
  chant(p);
  assert.equal(coins(), 650_000, "the second shield is 600,000");
  assert.equal(p.getInventory().getAmount(I.CRYSTAL_WEAPON_SEED), 0);
});

test("the quest's reward is today's crystal bow or shield with 500 charges (Wiki, Roving Elves)", () => {
  const I = core.ItemIdentifiers;
  const Quests = require("../plugins/quests/QuestRuntime");
  for (const [choice, id, key] of [[1, I.CRYSTAL_BOW, "crystal-bow"], [2, I.CRYSTAL_SHIELD, "crystal-shield"]]) {
    const p = player();
    p.setAttribute("quest.roving_elves.reward-choice", choice);
    Quests.getRegisteredQuests().find((quest) => quest.key === "roving_elves").onReward(p, {});
    const reward = p.getInventory().getItems().find((item) => item?.getId() === id);
    assert.deepEqual(reward?.getMetaValue(key), { charges: 500 });
  }
});
