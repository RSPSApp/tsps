// Run after `yarn build`: node --test tests/dorgesh-kaan-market.test.cjs
// Dorgesh-Kaan market trading: prices and offer bands (rsprox 1885), overselling, rewards,
// councillor permission and the item-use flows on the four Gourmets and Lurgon.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Market = require("../plugins/npcs/DorgeshKaanMarket.plugin");

const T = Market._test;
let core;
let I;
let nextIndex = 25000;
const starts = [];
const obtained = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const api = PluginManager.createApi("DorgeshKaanMarketTest");
  require("../plugins/npcs/NpcDialogues.plugin").register(api);
  Market.register(api);
  const events = PluginManager.createApi("DorgeshKaanMarketTestEvents");
  events.onCustomEvent("npc-dialogue:start", (event) => { if (typeof event.variant === "string") starts.push(event.variant); });
  events.onCustomEvent("collection-log:obtain", (event) => obtained.push(event));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
});

function player(t) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(transport));
  p.setIndex(nextIndex++);
  p.setUsername(`dk-market-${nextIndex}`);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("quest.death_to_the_dorgeshuun.stage", 14);
  p.setLocation(new core.Location(2717, 5312, 0));
  p.getInventory().resetItems();
  t.after(() => p.setRegistered(false));
  return p;
}

function useItemOnNpc(p, itemId, npcId, targetIndex = 1) {
  starts.length = 0;
  obtained.length = 0;
  return PluginManager.emitItemOnNpc({
    player: p, target: { getId: () => npcId }, npcId,
    definition: core.NpcDefinition.forId(npcId),
    targetIndex, item: new core.Item(itemId, 1), itemId, slot: 0, interfaceId: 0, handled: false,
  });
}

function current(p) {
  return p.getDialogueManager().getCurrent();
}

test("the price table matches the wiki and the capture: shark 85, herring 5, anglerfish 225, karambwan 125", () => {
  const map = T.classificationOf;
  assert.equal(map(385).price, 85);
  assert.equal(map(347).price, 5);
  assert.equal(map(329).price, 15);
  assert.equal(map(3144).price, 125);
  assert.equal(map(13441).price, 225);
  assert.equal(map(391).price, 100);
  assert.equal(map(2309).price, 36);
  assert.equal(map(4620).kind, "disgusting"); // black mushroom
  assert.equal(map(10967).kind, "dorgeshuun"); // roast frog
  assert.equal(map(2).kind, "nonFood"); // cannonball
});

test("offer bands use the reaction multiplier and the world-wide overselling discount", () => {
  // Herring (5) reacting Eww (1.5) values it at 7.5: 1 coin is 13.3%, five are wanted.
  assert.deepEqual([T.priceAnswer(1, 5, 3, 0).kind, T.priceAnswer(1, 5, 3, 0).buyCount], ["five", 5]);
  // Anglerfish (225), very positive (3x): 50 is 7.4% (pass), 200 is 29.6% (four).
  assert.equal(T.priceAnswer(50, 225, 6, 0).kind, "pass");
  assert.equal(T.priceAnswer(200, 225, 6, 0).kind, "four");
  // 5 coins on 15gp salmon reacting Eww (1.5) is 22.2%: five.
  assert.equal(T.priceAnswer(5, 15, 3, 0).kind, "five");
  // Karambwan (125), neutral (2x), 39% oversold: 152.5 value, 50 coins is 32.8% => four (capture 50059).
  assert.equal(T.priceAnswer(50, 125, 4, 39).kind, "four");
  // Same item at 32% oversold and Yuck (1x): 85 value, 50 is 58.8% => one (capture 51235).
  assert.equal(T.priceAnswer(50, 125, 2, 32).kind, "okay");
  // Boundaries and refusals.
  assert.equal(T.priceAnswer(10, 100, 2, 0).kind, "pass"); // exactly 10%
  assert.equal(T.priceAnswer(25, 100, 2, 0).kind, "five");
  assert.equal(T.priceAnswer(35, 100, 2, 0).kind, "four");
  assert.equal(T.priceAnswer(40, 100, 2, 0).kind, "three");
  assert.equal(T.priceAnswer(45, 100, 2, 0).kind, "two");
  assert.equal(T.priceAnswer(50, 100, 2, 0).kind, "fair");
  assert.equal(T.priceAnswer(60, 100, 2, 0).kind, "okay");
  assert.equal(T.priceAnswer(61, 100, 2, 0).kind, "tooMuch");
  assert.equal(T.priceAnswer(100, 100, 2, 0).buyCount, 0);
  assert.equal(T.priceAnswer(101, 100, 2, 0).kind, "absurd");
  assert.equal(T.priceAnswer(5001, 5000, 2, 0).kind, "goodness");
});

test("novelty lines and one-per-minute discounts to a 50% cap", () => {
  assert.equal(T.noveltyLineFor(0), "Ooh, I've never had that before. How exciting!");
  assert.equal(T.noveltyLineFor(10), "Oh, I think I've heard people talking about that.");
  assert.equal(T.noveltyLineFor(11), "Oh, of course. I've had that occasionally.");
  assert.equal(T.noveltyLineFor(40), "Oh, we have that all the time.");
  assert.equal(T.noveltyLineFor(41), "That again?");
  assert.equal(T.discountFor(999), 50);
  T.resetWorld();
  const base = 1000000;
  T.addSold(base, 5, 100);
  assert.equal(T.currentSold(base, 199), 5);
  assert.equal(T.currentSold(base, 200), 4);
  assert.equal(T.currentSold(base, 100 + 10 * 100), 0);
  T.addSold(base, 80, 0);
  assert.equal(T.currentSold(base, 0), 80);
  assert.equal(T.discountFor(T.currentSold(base, 0)), 50);
});

test("crazes last twenty minutes", () => {
  T.resetWorld();
  const now = 500;
  T.startCraze(385, now);
  assert.equal(T.crazeActive(385, now), true);
  assert.equal(T.crazeActive(385, now + T.CRAZE_TICKS - 1), true);
  assert.equal(T.crazeActive(385, now + T.CRAZE_TICKS), false);
});

test("rewards are a 6/20 roll among the six Dorgeshuun foods", (t) => {
  const values = [0.29, 0.99];
  t.mock.method(Math, "random", () => values.shift());
  const reward = T.rollReward();
  assert.equal(reward.item, 10971); // eel sushi, last in the table
  t.mock.method(Math, "random", () => 0.3);
  assert.equal(T.rollReward(), null);
  assert.deepEqual(T.DATA.rewards.map((r) => r.item).sort((a, b) => a - b), [10966, 10967, 10968, 10969, 10970, 10971]);
});

test("Lurgon's conditions name the councillor and answer the permission branches; choices grant the world's permission", (t) => {
  T.resetWorld();
  T.setCouncillorValue(1); // Ur-tag
  const p = player(t);
  const lurgon = core.NpcDefinition.forId(2314);
  assert.equal(T.answerCondition({ player: p, npcId: 2314, definition: lurgon, text: "Before receiving temporary permission from the council:" }), true);
  assert.equal(T.answerCondition({ player: p, npcId: 2314, definition: lurgon, text: "After receiving temporary permission from the council:" }), false);
  const line = { player: p, npcId: 2314, definition: lurgon, text: "The councillor is [councillor]." };
  T.fillCouncillor(line);
  assert.equal(line.text, "The councillor is Ur-tag.");

  T.syncVarbits(p);
  assert.equal(p.getPacketSender().getVarbit(3455), 0);
  assert.equal(p.getPacketSender().getVarbit(3456), 1);
  assert.equal(T.answerCondition({ player: p, npcId: 2315, definition: core.NpcDefinition.forId(2315), text: "If Ur-tag is the councillor currently giving permission:" }), true);
  assert.equal(T.answerCondition({ player: p, npcId: 2286, definition: core.NpcDefinition.forId(2286), text: "If Ur-zek is the councillor currently giving permission:" }), false);

  T.choiceSelected({ player: p, npcId: 2315, definition: core.NpcDefinition.forId(2315), option: "May I have permission to sell food in the market?" });
  assert.equal(T.hasPermission(p), true);
  assert.equal(p.getPacketSender().getVarbit(3455), 1);
  assert.equal(p.getPacketSender().getVarbit(3456), 0);
  assert.equal(T.answerCondition({ player: p, npcId: 2314, definition: lurgon, text: "After receiving temporary permission from the council:" }), true);
  assert.equal(T.selectVariant({ player: p, npcId: 2286, definition: core.NpcDefinition.forId(2286) }), null);
});

test("Lurgon's real transcript answers Before/After permission and fills the councillor's name", (t) => {
  T.resetWorld();
  T.setCouncillorValue(1); // Ur-tag
  const p = player(t);
  const npcId = 2314;
  const npc = core.NPC.create(npcId, new core.Location(2717, 5315, 0));
  const select = (text) => {
    const pending = core.MultiChatboxPrompt.getPending(p);
    const index = pending.options.indexOf(text);
    assert.ok(index >= 0, `${text} in ${pending.options.join(" | ")}`);
    core.MultiChatboxPrompt.handleInterfaceActionClick({
      player: p, groupId: 219, childId: 1, buttonId: (219 << 16) | 1, slot: index + 1, action: 1,
    });
  };
  const talkAndAnswerYes = () => {
    p.getDialogueManager().reset();
    assert.equal(PluginManager.emitNpcInteraction({ player: p, npc, npcId, action: "Talk-to", clickType: 1, handled: false }), true);
    assert.match(current(p).getText(), /^Welcome, surface-dweller/);
    p.getDialogueManager().advance();
    select("Yes");
    assert.equal(current(p).getText(), "Yes!");
    p.getDialogueManager().advance();
    return current(p).getText();
  };
  assert.match(talkAndAnswerYes(), /The councillor in charge of giving permission at the moment is Ur-tag\./);

  T.grantPermission(p);
  p.getDialogueManager().reset();
  assert.equal(PluginManager.emitNpcInteraction({ player: p, npc, npcId, action: "Talk-to", clickType: 1, handled: false }), true);
  p.getDialogueManager().advance();
  select("Yes");
  p.getDialogueManager().advance();
  assert.equal(current(p).getText(), "Excellent. I see you already have permission from the council.");
});

test("menu permission options are added to a notice without mutating the transcript, and only for the right councillor", (t) => {
  T.resetWorld();
  T.setCouncillorValue(2); // Ur-meg
  const p = player(t);
  const definition = core.NpcDefinition.forId(2289);
  const original = [{ text: "Why are you scared of the gods?", steps: [] }];
  const notice = { player: p, npcId: 2289, definition, options: original, history: [] };
  T.menuPermissionOption(notice);
  assert.equal(original.length, 1);
  assert.deepEqual(original.map((o) => o.text), ["Why are you scared of the gods?"]);
  assert.ok(notice.options.some((o) => o.text === "May I have permission to sell food in the market?"));
  T.choiceSelected({ player: p, npcId: 2289, definition, option: "May I have permission to sell food in the market?" });
  assert.equal(T.hasPermission(p), true);

  const other = player(t);
  T.setCouncillorValue(4); // Ur-lun, not Ur-meg
  const wrong = { player: other, npcId: 2289, definition, options: [{ text: "Why are you scared of the gods?", steps: [] }], history: [] };
  T.menuPermissionOption(wrong);
  assert.equal(wrong.options.length, 1, "another councillor's menu is untouched while Ur-meg is current");
});

test("talking to the current councillor who has no transcript menu (Ur-vass) offers permission and grants it", (t) => {
  T.resetWorld();
  T.setCouncillorValue(3); // Ur-vass
  const p = player(t);
  const npcId = 2287;
  const npc = core.NPC.create(npcId, new core.Location(2722, 5333, 0));
  assert.equal(PluginManager.emitNpcInteraction({ player: p, npc, npcId, action: "Talk-to", clickType: 1, handled: false }), true);
  assert.equal(current(p).getText(), `Ah. ${p.getDisplayName()}, I presume?`);
  p.getDialogueManager().advance();
  assert.equal(current(p).getText(), "That's me.");
  p.getDialogueManager().advance();
  assert.match(current(p).getText(), /grateful we are that you saved our city/);
  p.getDialogueManager().advance();
  const menu = core.MultiChatboxPrompt.getPending(p);
  assert.deepEqual(menu.options, ["May I have permission to sell food in the market?", "Goodbye."]);
  core.MultiChatboxPrompt.handleInterfaceActionClick({
    player: p, groupId: 219, childId: 1, buttonId: (219 << 16) | 1, slot: 1, action: 1,
  });
  assert.equal(T.hasPermission(p), true);
  assert.equal(current(p).getText(), "May I have permission to sell food in the market?");
});

test("Ur-zek's variant appears only when Ur-zek is the current councillor", (t) => {
  T.resetWorld();
  T.setCouncillorValue(7);
  const p = player(t);
  const urZek = core.NpcDefinition.forId(2286);
  assert.equal(T.selectVariant({ player: p, npcId: 2286, definition: urZek }), "if-ur-zek-is-currently-giving-market-permission");
  T.setCouncillorValue(3);
  assert.equal(T.selectVariant({ player: p, npcId: 2286, definition: urZek }), null);
});

test("without permission food on a Gourmet names the councillor and sells nothing", (t) => {
  T.resetWorld();
  T.setCouncillorValue(3); // Ur-vass
  const p = player(t);
  p.getInventory().adds(385, 2);
  assert.equal(useItemOnNpc(p, 385, 2304), true);
  const dialogue = current(p);
  assert.equal(dialogue.constructor.name, "NpcDialogue");
  assert.match(dialogue.getText(), /permission from the council before you can sell food in the market/);
  assert.match(dialogue.getText(), /Ur-vass/);
  assert.equal(p.getInventory().getAmount(385), 2);
});

test("a sale walks the captured flow: reaction, show, novelty, price, partial stock, sell prompt, coins", (t) => {
  T.resetWorld();
  T.setCouncillorValue(1);
  const p = player(t);
  T.grantPermission(p);
  p.getInventory().adds(385, 5);
  let randomCalls = 0;
  t.mock.method(Math, "random", () => {
    randomCalls++;
    if (randomCalls === 1) return 0.5; // no craze roll
    if (randomCalls === 2) return 0.99; // very positive reaction (3x)
    return 0.5; // no reward
  });

  assert.equal(useItemOnNpc(p, 385, 2304, 700), true);
  assert.equal(current(p).getText(), "Mmm, that smells good... What is it?");
  p.getDialogueManager().advance();
  assert.equal(current(p).getText(), "You show the food to the gourmet.");
  p.getDialogueManager().advance();
  assert.equal(current(p).getText(), "Ooh, I've never had that before. How exciting!");
  p.getDialogueManager().advance();
  assert.equal(current(p).getText(), "How much do want for each one?");
  p.getDialogueManager().advance();
  assert.ok(p.getEnteredAmountAction(), "the enter-amount prompt is armed");

  p.getEnteredAmountAction().execute(50);
  assert.equal(current(p).getText(), "50 coins.");
  p.getDialogueManager().advance();
  assert.equal(current(p).getText(), "That sounds like a great deal to me. I'll take five!");
  p.getDialogueManager().advance();
  const option = current(p);
  assert.equal(option.getTitle(), "Sell food to the gourmet?");
  assert.deepEqual(option.getOptions(), ["Sell one for 50gp", "Sell 5 for 250gp", "Don't sell"]);
  p.getDialogueManager().handleOption(2);

  assert.equal(p.getInventory().getAmount(385), 0);
  assert.equal(p.getInventory().getAmount(I.COINS), 250);
  assert.equal(current(p), undefined);
  assert.equal(T.currentSold(385), 5);
  assert.equal(p.getAttribute(T.LAST_GOURMET_ATTRIBUTE), "2304:700");
});

test("partial stock offers only what the player holds and says so, and the same Gourmet refuses twice in a row", (t) => {
  T.resetWorld();
  T.setCouncillorValue(1);
  const p = player(t);
  T.grantPermission(p);
  p.getInventory().adds(347, 2); // herring, price 5
  let calls = 0;
  t.mock.method(Math, "random", () => (++calls === 2 ? 0.3 : 0.5)); // negative reaction (1.5x), no reward
  useItemOnNpc(p, 347, 2304, 701);
  p.getDialogueManager().advance(); p.getDialogueManager().advance(); p.getDialogueManager().advance(); p.getDialogueManager().advance();
  p.getEnteredAmountAction().execute(1);
  p.getDialogueManager().advance();
  assert.equal(current(p).getText(), "That sounds like a great deal to me. I'll take five!");
  p.getDialogueManager().advance();
  assert.equal(current(p).getText(), "I only have 2.");
  p.getDialogueManager().advance();
  assert.equal(current(p).getText(), "Well, I'll take what you have then.");
  p.getDialogueManager().advance();
  assert.deepEqual(current(p).getOptions(), ["Sell one for 1gp", "Sell 2 for 2gp", "Don't sell"]);
  p.getDialogueManager().handleOption(2);
  assert.equal(p.getInventory().getAmount(347), 0);
  assert.equal(p.getInventory().getAmount(I.COINS), 2);

  p.getInventory().adds(347, 1);
  useItemOnNpc(p, 347, 2304, 701);
  assert.equal(current(p).getText(), "Didn't I just buy some food from you? I need to shop for something else!");
});

test("a successful sale can reward one of the six Dorgeshuun foods", (t) => {
  T.resetWorld();
  T.setCouncillorValue(1);
  const p = player(t);
  T.grantPermission(p);
  p.getInventory().adds(385, 1);
  // No craze, very positive reaction, reward chance succeeds, pick first reward (grubs).
  const values = [0.5, 0.99, 0.1, 0];
  t.mock.method(Math, "random", () => values.shift() ?? 0.5);
  useItemOnNpc(p, 385, 2304, 702);
  p.getDialogueManager().advance(); p.getDialogueManager().advance(); p.getDialogueManager().advance(); p.getDialogueManager().advance();
  p.getEnteredAmountAction().execute(50);
  p.getDialogueManager().advance();
  p.getDialogueManager().advance();
  p.getDialogueManager().advance();
  p.getDialogueManager().advance();
  assert.deepEqual(current(p).getOptions(), ["Sell one for 50gp", "Don't sell"]);
  p.getDialogueManager().handleOption(1);
  assert.equal(p.getInventory().getAmount(385), 0);
  assert.equal(p.getInventory().getAmount(I.COINS), 50);
  assert.equal(p.getInventory().getAmount(10966), 1);
  assert.deepEqual(obtained.map((event) => [event.itemId, event.amount]), [[10966, 1]]);
  assert.match(current(p).getText(), /grubs à la mode/);
});

test("a Gourmet reward is skipped when a full inventory has no room, with no item or collection-log credit", (t) => {
  T.resetWorld();
  T.setCouncillorValue(1);
  const p = player(t);
  T.grantPermission(p);
  const inventory = p.getInventory();
  for (let i = 0; i < 27; i++) inventory.adds(I.BRONZE_DAGGER, 1);
  inventory.adds(I.SHARK, 1);
  assert.equal(inventory.getFreeSlots(), 0);
  // No craze, very positive reaction, reward chance succeeds, first reward (grubs).
  const values = [0.5, 0.99, 0.1, 0];
  t.mock.method(Math, "random", () => values.shift() ?? 0.5);
  useItemOnNpc(p, I.SHARK, 2304, 703);
  for (let i = 0; i < 4; i++) p.getDialogueManager().advance();
  p.getEnteredAmountAction().execute(50);
  for (let i = 0; i < 4; i++) p.getDialogueManager().advance();
  p.getDialogueManager().handleOption(1);
  assert.equal(inventory.getFreeSlots(), 0);
  assert.equal(inventory.getAmount(I.SHARK), 0);
  assert.equal(inventory.getAmount(I.BRONZE_DAGGER), 27);
  assert.equal(inventory.getAmount(I.COINS), 50);
  assert.equal(inventory.getAmount(10966), 0, "no reward was added");
  assert.deepEqual(obtained, [], "no collection-log obtain for an item that was not given");
  assert.equal(current(p), undefined, "no reward line was shown");
});

test("Lurgon gives the generated fish/other estimates and the three can't-be-sold replies", (t) => {
  const p = player(t);
  const lurgonId = 2314;
  const answer = (itemId, variant) => {
    p.getDialogueManager().reset();
    useItemOnNpc(p, itemId, lurgonId);
    assert.deepEqual(starts, [variant], "plays the generated npc-dialogue variant");
    assert.equal(current(p).getText(), "Can you tell me how much you think this would sell for?");
    p.getDialogueManager().advance();
    return current(p).getText();
  };
  assert.equal(answer(385, "using-items-on-lurgon-fish"), "I'm afraid that people don't seem to be going for fish. I'd guess you could get around 85gp for that.");
  assert.equal(answer(2309, "using-items-on-lurgon-other-food"), "You could have a go at selling that. I'd guess you could get around 36gp for it.");
  assert.equal(answer(4620, "using-items-on-lurgon-disgusting-food"), "Eww, yuk! I don't think anyone will buy that at any price.");
  assert.equal(answer(10967, "using-items-on-lurgon-dorgeshuun-food"), "No, there's no point trying to sell Dorgeshuun foods in the market.");
  assert.equal(answer(2, "using-items-on-lurgon-non-food"), "I don't think you'll be able to sell that to any of the gourmets. They're only here for food.");
});

test("Gourmets refuse non-food, disgusting and Dorgeshuun foods with their generated transcript variants", (t) => {
  T.resetWorld();
  T.setCouncillorValue(1);
  const p = player(t);
  T.grantPermission(p);
  for (const [itemId, variant, expected] of [
    [2, "using-items-on-them-non-food", "That's all very well, but do you have anything edible?"],
    [4620, "using-items-on-them-disgusting-food", "Eww! That looks disgusting! There's no way I'm buying that."],
    [10967, "using-items-on-them-dorgeshuun-food", "What's the point of selling me Dorgeshuun foods? I want to experience exotic surface cuisine!"],
  ]) {
    p.getDialogueManager().reset();
    useItemOnNpc(p, itemId, 2304);
    assert.deepEqual(starts, [variant]);
    assert.equal(current(p).getText(), expected);
  }
});
