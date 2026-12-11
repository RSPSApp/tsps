// Run after `yarn build`: node --test tests/pest-control-dodgy-squire.test.cjs
// The Dodgy Squire buying Void kit back for Commendation points (Wiki: Dodgy Squire and its
// transcript; rsprox.net recording 4013, local 1001545; docs/pest-control.md "Dodgy Squire").
"use strict";
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Item } = require("../dist/game/model/Item");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");
const Rewards = require("../plugins/minigames/pestcontrol/Rewards.PestControl");
const Presets = require("../plugins/modes/pvp/Presets.PvpMode");
const DodgySquire = require("../plugins/minigames/pestcontrol/DodgySquire.PestControl");

const core = PluginManager.getCoreApi();
const SQUIRE = NpcIdentifiers.DODGY_SQUIRE;
const npcActions = {};
const itemOnNpc = [];
const api = {
  core,
  onNpcInteraction(name, actions) { npcActions[name] = actions; },
  onItemOnNpc(handler) { itemOnNpc.push(handler); },
};
const { LINES } = DodgySquire._test;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Rewards.initRewards({ core, onButtonClick() {}, onCustomEvent() {}, onInterfaceButton() {} });
  DodgySquire(api, Rewards);
  Presets.register({ persistAttribute() {}, onCanBankItem() {}, registerCustomInterface() {}, onInterfaceActionButton() {} });
});

function realPlayer(points = 0) {
  const player = new Player(null);
  const configs = [];
  // Closing the chat drops the chain, as the real sender's interface reset does.
  const handlers = {
    sendConfig: (id, value) => { configs.push([id, value]); return sender; },
    sendInterfaceRemoval: () => { player.getDialogueManager().reset(); return sender; },
  };
  const sender = new Proxy({}, { get: (object, key) => handlers[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.setAttribute(Rewards.POINTS_ATTRIBUTE, points);
  return { player, configs };
}

const current = (player) => player.getDialogueManager().getCurrent();
const kind = (dialogue) => dialogue?.constructor?.name;
const cont = (player) => player.getDialogueManager().advance();
const choose = (player, option) => player.getDialogueManager().handleOption(option);
const seqId = (name) => core.CacheDefinitions.getSeqId(name);

function talk(player) {
  npcActions["Dodgy Squire"]["Talk-to"]({ player, npc: { getId: () => SQUIRE } });
}

function use(player, slot) {
  const item = player.getInventory().getItems()[slot];
  const event = { player, npcId: SQUIRE, itemId: item.getId(), item, slot, handled: false };
  for (const handler of itemOnNpc) handler(event);
  return event;
}

test("refund table is the Wiki's 80%, (l) pieces included, seals and broken pieces refused", () => {
  const { refundFor } = DodgySquire._test;
  assert.equal(refundFor(I.VOID_KNIGHT_MACE), 200);
  assert.equal(refundFor(I.VOID_KNIGHT_TOP), 200);
  assert.equal(refundFor(I.VOID_KNIGHT_ROBE), 200);
  assert.equal(refundFor(I.VOID_KNIGHT_GLOVES), 120);
  assert.equal(refundFor(I.VOID_MAGE_HELM), 160);
  assert.equal(refundFor(I.VOID_RANGER_HELM), 160);
  assert.equal(refundFor(I.VOID_MELEE_HELM), 160);
  assert.equal(refundFor(I.ELITE_VOID_TOP), 360);
  assert.equal(refundFor(I.ELITE_VOID_ROBE_L_), 360);
  assert.equal(refundFor(I.VOID_KNIGHT_GLOVES_L_), 120);
  assert.equal(refundFor(I.VOID_SEAL_8_), 0);
  assert.equal(refundFor(I.VOID_KNIGHT_TOP_BROKEN_), 0);
});

test("used gloves: offer box, Exchange menu, Accept takes them and adds 120 points without the varp (rec 4013 t856-901)", () => {
  const { player, configs } = realPlayer(58);
  player.getInventory().setItem(14, new Item(I.VOID_KNIGHT_GLOVES, 1));
  const event = use(player, 14);
  assert.equal(event.handled, true);
  let dialogue = current(player);
  assert.equal(kind(dialogue), "ItemStatementDialogue");
  assert.equal(dialogue.getItemId(), I.VOID_KNIGHT_GLOVES);
  assert.equal(dialogue.getText(), "Void knight gloves:<br>The squire offers you 120 Commendation points.");
  cont(player);
  dialogue = current(player);
  assert.equal(kind(dialogue), "OptionDialogue");
  assert.equal(dialogue.getTitle(), "Void knight gloves: Exchange for 120 points?");
  assert.deepEqual(dialogue.getOptions(), ["Accept", "Decline"]);
  choose(player, 1);
  dialogue = current(player);
  assert.equal(kind(dialogue), "NpcDialogue");
  assert.equal(dialogue.getText(), LINES.deal);
  assert.equal(dialogue.expression, seqId("chathap1"));
  assert.equal(player.getInventory().getItems()[14].getId(), -1);
  assert.equal(Rewards.getPoints(player), 178);
  assert.deepEqual(configs, [], "the points varp waits for the reward shop");
});

test("Decline keeps the piece and the points", () => {
  const { player } = realPlayer(10);
  player.getInventory().setItem(3, new Item(I.ELITE_VOID_TOP, 1));
  use(player, 3);
  cont(player);
  choose(player, 2);
  assert.equal(player.getInventory().getItems()[3].getId(), I.ELITE_VOID_TOP);
  assert.equal(Rewards.getPoints(player), 10);
});

test("a seal or anything else: 'That's not really the sort of stuff I want.' (rec 4013 t43, local 1001545)", () => {
  for (const itemId of [I.VOID_SEAL_7_, I.VOID_SEAL_8_, I.VOID_KNIGHT_TOP_BROKEN_, I.COINS]) {
    const { player } = realPlayer(0);
    player.getInventory().setItem(0, new Item(itemId, 1));
    const event = use(player, 0);
    assert.equal(event.handled, true);
    const dialogue = current(player);
    assert.equal(dialogue.getText(), LINES.refuse);
    assert.equal(dialogue.expression, seqId("chatcon1"));
    assert.equal(player.getInventory().getItems()[0].getId(), itemId);
  }
});

test("other NPCs are left to their own handlers", () => {
  const { player } = realPlayer(0);
  player.getInventory().setItem(0, new Item(I.VOID_KNIGHT_GLOVES, 1));
  const event = { player, npcId: NpcIdentifiers.DODGY_SQUIRE + 1, itemId: I.VOID_KNIGHT_GLOVES, slot: 0, handled: false };
  for (const handler of itemOnNpc) handler(event);
  assert.equal(event.handled, false);
});

test("Talk-to with no Void kit ends after his answer (rec 4013 t135-145)", () => {
  const { player } = realPlayer(0);
  talk(player);
  let dialogue = current(player);
  assert.equal(dialogue.getText(), LINES.opener);
  assert.equal(dialogue.expression, seqId("chatshifty2"));
  cont(player);
  dialogue = current(player);
  assert.deepEqual(dialogue.getOptions(), ["What if I do?", "No, I don't."]);
  choose(player, 1);
  dialogue = current(player);
  assert.equal(kind(dialogue), "PlayerDialogue");
  assert.equal(dialogue.getText(), LINES.yes);
  cont(player);
  dialogue = current(player);
  assert.equal(dialogue.getText(), LINES.answer);
  assert.equal(dialogue.expression, seqId("chatshifty3"));
  cont(player);
  assert.equal(player.getDialogueManager().isActive(), false);
});

test("Talk-to shows the eligible piece nearest the bottom-right (Wiki transcript; rec 4013 t152-167)", () => {
  const { player } = realPlayer(0);
  const inventory = player.getInventory();
  inventory.setItem(2, new Item(I.VOID_MAGE_HELM, 1));
  inventory.setItem(14, new Item(I.VOID_KNIGHT_GLOVES, 1));
  inventory.setItem(20, new Item(I.VOID_SEAL_8_, 1));
  talk(player);
  cont(player);
  choose(player, 1);
  cont(player);
  cont(player);
  let dialogue = current(player);
  assert.equal(kind(dialogue), "ItemStatementDialogue");
  assert.equal(dialogue.getText(), LINES.show);
  assert.equal(dialogue.getItemId(), I.VOID_KNIGHT_GLOVES);
  cont(player);
  dialogue = current(player);
  assert.equal(dialogue.getText(), "Void knight gloves:<br>The squire offers you 120 Commendation points.");
  cont(player);
  assert.equal(current(player).getTitle(), "Void knight gloves: Exchange for 120 points?");
  choose(player, 1);
  assert.equal(inventory.getItems()[14].getId(), -1);
  assert.equal(inventory.getItems()[2].getId(), I.VOID_MAGE_HELM);
  assert.equal(Rewards.getPoints(player), 120);
});

test("near the 4,000 limit he warns first and offers only what fits (Wiki transcript)", () => {
  const { player } = realPlayer(3950);
  player.getInventory().setItem(0, new Item(I.VOID_KNIGHT_MACE, 1));
  use(player, 0);
  let dialogue = current(player);
  assert.equal(kind(dialogue), "NpcDialogue");
  assert.equal(dialogue.getText(), LINES.capped);
  cont(player);
  dialogue = current(player);
  assert.equal(dialogue.getText(), "Void knight mace:<br>The squire offers you 50 Commendation points.");
  cont(player);
  assert.equal(current(player).getTitle(), "Void knight mace: Exchange for 50 points?");
  choose(player, 1);
  assert.equal(Rewards.getPoints(player), 4000);
});

test("Accept after the piece left its slot takes nothing and pays nothing", () => {
  const { player } = realPlayer(0);
  player.getInventory().setItem(5, new Item(I.VOID_RANGER_HELM, 1));
  use(player, 5);
  cont(player);
  player.getInventory().setItem(5, new Item(I.COINS, 1));
  choose(player, 1);
  assert.equal(player.getInventory().getItems()[5].getId(), I.COINS);
  assert.equal(Rewards.getPoints(player), 0);
});


function loadedVoidPiece(player, id = I.VOID_KNIGHT_GLOVES) {
  const preset = Presets.getGlobalPresetByName("Void Ranger");
  assert.ok(preset, "the real built-in Void Ranger kit exists");
  assert.equal(Presets.applyPreset(player, preset), true, "normal preset producer succeeds");
  const equipment = player.getEquipment().getItems();
  const slot = equipment.findIndex(item => item?.getId() === id);
  assert.ok(slot >= 0, "the built-in kit equipped this Void piece");
  const copy = equipment[slot];
  assert.equal(copy.isPresetItem(), true, "actual producer metadata marks the free copy");
  // Transfer the actual equipped object unchanged; native verification uses ordinary Remove.
  player.getEquipment().setItem(slot, new Item(-1, 0));
  player.getInventory().setItem(27, copy);
  return copy;
}

function talkOffer(player) {
  talk(player);
  cont(player);
  choose(player, 1);
  cont(player);
  cont(player);
}

test("real Void preset producer cannot turn free gloves into persistent points through Talk-to", () => {
  const { player } = realPlayer(58);
  const copy = loadedVoidPiece(player);
  talkOffer(player);
  // Drive only legitimate remaining offer/Accept steps if the old code offered the copy.
  if (kind(current(player)) === "ItemStatementDialogue") {
    cont(player);
    cont(player);
    if (kind(current(player)) === "OptionDialogue") choose(player, 1);
  }
  assert.equal(Rewards.getPoints(player), 58, "free preset copy must not pay permanent points");
  assert.equal(player.getInventory().getItems()[27], copy, "copy and its metadata remain untouched");
});

test("item use rejects every refundable piece carried by the real Void Ranger preset", () => {
  for (const [id, points] of [[I.VOID_KNIGHT_GLOVES,120],[I.VOID_RANGER_HELM,160],[I.ELITE_VOID_TOP,360],[I.ELITE_VOID_ROBE,360]]) {
    const { player } = realPlayer(10);
    const copy = loadedVoidPiece(player,id);
    assert.equal(use(player,27).handled,true);
    assert.equal(current(player).getText(),LINES.refuse);
    assert.equal(Rewards.getPoints(player),10);
    assert.equal(player.getInventory().getItems()[27],copy);
    assert.equal(DodgySquire._test.refundFor(id),points);
  }
});

test("Talk-to skips free bottom-right copies but refunds ordinary earned untradeable Void", () => {
  const { player } = realPlayer(58);
  const copy = loadedVoidPiece(player);
  const earned = new Item(I.VOID_KNIGHT_GLOVES,1);
  assert.equal(earned.getDefinition().isTradeable(),false,"earned Void is untradeable by definition");
  earned.setMetaValue(Item.UNTRADEABLE_META,true);
  player.getInventory().setItem(2,earned);
  talkOffer(player);
  assert.equal(current(player).getItemId(),I.VOID_KNIGHT_GLOVES);
  cont(player);cont(player);choose(player,1);
  assert.equal(Rewards.getPoints(player),178);
  assert.equal(player.getInventory().getItems()[2].getId(),-1);
  assert.equal(player.getInventory().getItems()[27],copy);
});

test("Accept rechecks a same-ID preset replacement after an earned offer", () => {
  const { player } = realPlayer(58);
  const copy = loadedVoidPiece(player);
  player.getInventory().setItem(2,new Item(I.VOID_KNIGHT_GLOVES,1));
  use(player,2);cont(player);
  assert.equal(kind(current(player)),"OptionDialogue");
  player.getInventory().setItem(27,new Item(-1,0));
  player.getInventory().setItem(2,copy);
  choose(player,1);
  assert.equal(Rewards.getPoints(player),58);
  assert.equal(player.getInventory().getItems()[2],copy);
  assert.equal(player.getDialogueManager().isActive(),false);
});

test("Talk-to rechecks metadata before creating an offer after Show kit", () => {
  const { player } = realPlayer(10);
  const copy = loadedVoidPiece(player);
  player.getInventory().setItem(27,new Item(I.VOID_KNIGHT_GLOVES,1));
  talkOffer(player);
  assert.equal(current(player).getText(),LINES.show);
  player.getInventory().setItem(27,copy);
  cont(player);
  assert.equal(player.getDialogueManager().isActive(),false);
  assert.equal(Rewards.getPoints(player),10);
  assert.equal(player.getInventory().getItems()[27],copy);
});
