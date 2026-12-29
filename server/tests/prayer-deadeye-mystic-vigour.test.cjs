// Run after `yarn build`: node --test tests/prayer-deadeye-mystic-vigour.test.cjs
// Deadeye and Mystic Vigour (Wiki): scroll upgrades of Eagle Eye and Mystic Might.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PrayerData, PrayerHandler } = require("../dist/game/content/PrayerHandler");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
const { DamageFormulas } = require("../dist/game/content/combat/formula/DamageFormulas");
const { ItemIds } = require("../dist/util/IdEnums");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Skill } = require("../dist/game/model/Skill");
const { Animation } = require("../dist/game/model/Animation");
const { Graphic } = require("../dist/game/model/Graphic");
const { ChatType } = require("../dist/net/protocol/ClientProtocol");
const { DialogueChainBuilder } = require("../dist/game/model/dialogues/builders/DialogueChainBuilder");
const { ItemStatementDialogue } = require("../dist/game/model/dialogues/entries/impl/ItemStatementDialogue");
const { ActionDialogue } = require("../dist/game/model/dialogues/entries/impl/ActionDialogue");
const { DialogueManager } = require("../dist/game/model/dialogues/DialogueManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { Dialogue } = require("../dist/game/model/dialogues/entries/Dialogue");

const plugin = require("../plugins/skills/PrayerUnlocks.plugin");

const PRAYER_MYSTICMIGHT = 4127;
const PRAYER_EAGLEEYE = 4126;
const PRAYER_DEADEYE = 16090;
const PRAYER_MYSTICVIGOUR = 16091;
const DEADEYE_UNLOCKED = 16097;
const MYSTIC_VIGOUR_UNLOCKED = 16098;

const itemActions = new Map();
let prayerDisabledHook = null;
let prompt = null;
/** True shows the server's own menu in place of recording it in `prompt`. */
let nativePrompt = false;
plugin.register({
  core: {
    PrayerData, PrayerHandler, ItemIdentifiers: ItemIds, Skill,
    Animation, Graphic, ChatType, DialogueChainBuilder, ItemStatementDialogue, ActionDialogue,
  },
  persistAttribute() {},
  onPlayerLogin() {},
  onPrayerDisabled(handler) { prayerDisabledHook = handler; },
  onCustomEvent() {},
  onItemAction(name, actions) { itemActions.set(name, actions); },
  emitCustomEvent() {},
  sendMultiChatboxPrompt(player, title, ...pairs) {
    if (nativePrompt) return MultiChatboxPrompt.showPrompt("PrayerUnlocks", player, title, pairs);
    prompt = { title, options: [] };
    for (let i = 0; i < pairs.length; i += 2) prompt.options.push({ text: pairs[i], callback: pairs[i + 1] });
    return true;
  },
});

/** A real Player with its packets, messages and sounds recorded. */
function nativePlayer(t, { prayer = 99, attributes = {}, items = [] } = {}) {
  const player = new Player(null);
  const varbits = [];
  const messages = [];
  const sent = [];
  const sender = new Proxy({}, {
    get: (_target, name) => (...args) => {
      if (name === "sendVarbit") varbits.push([args[0], args[1]]);
      else sent.push([name, ...args]);
      return sender;
    },
  });
  t.mock.method(player, "getPacketSender", () => sender);
  t.mock.method(player, "sendMessage", (text) => messages.push(text));
  t.mock.method(player, "performAnimation", (animation) => sent.push(["seq", animation.getId()]));
  t.mock.method(player, "performGraphic", (graphic) => sent.push(["spotanim", graphic.getId()]));
  const dialogues = [];
  // The box shows, logging its own chat line as the real one does.
  t.mock.method(player, "getDialogueManager", () => ({ startDialogues: (chain) => { dialogues.push(chain); Dialogue.sendBoxChatLine(player, chain.getDialogues().get(0).getText()); } }));
  player.setRegistered(true);
  player.getSkillManager().setMaxLevel(Skill.PRAYER, prayer, false);
  player.getSkillManager().setCurrentLevel(Skill.PRAYER, prayer, false);
  player.getSkillManager().setMaxLevel(Skill.DEFENCE, 99, false);
  player.getSkillManager().setCurrentLevel(Skill.DEFENCE, 99, false);
  for (const [key, value] of Object.entries(attributes)) player.setAttribute(key, value);
  // The scroll's slot only; the real container needs the cache's item definitions.
  const inventory = items.slice();
  t.mock.method(player, "getInventory", () => ({
    contains: (id) => inventory.includes(id),
    deleteNumber(id) {
      const index = inventory.indexOf(id);
      if (index !== -1) inventory.splice(index, 1);
    },
  }));
  return { player, varbits, messages, sent, dialogues };
}

/** Continues the scroll's intro box, which opens the menu, and forgets it. */
function continueIntro({ player, dialogues, sent }) {
  dialogues.at(-1).getDialogues().get(1).send(player);
  dialogues.length = 0;
  sent.length = 0;
}

const vigour = { "prayer:mystic-vigour-unlocked": true };
const deadeye = { "prayer:deadeye-unlocked": true };

test("the scrolls teach Deadeye and Mystic Vigour without locking Eagle Eye or Mystic Might", (t) => {
  for (const [name, item, attribute, varbit, learn, line, seq, spotanim] of [
    ["Deadeye prayer scroll", ItemIds.DEADEYE_PRAYER_SCROLL, "prayer:deadeye-unlocked", DEADEYE_UNLOCKED, "Learn Deadeye",
      "<col=7f0000>Deadeye</col>", 12019, 3228],
    ["Mystic vigour prayer scroll", ItemIds.MYSTIC_VIGOUR_PRAYER_SCROLL, "prayer:mystic-vigour-unlocked", MYSTIC_VIGOUR_UNLOCKED,
      "Learn Mystic vigour", "<col=7f0000>Mystic <col=7f0000>Vigour</col>", 12020, 3229],
  ]) {
    const fixture = nativePlayer(t, { items: [item] });
    const { player, varbits, sent, dialogues } = fixture;
    for (const prayer of ["EAGLE_EYE", "MYSTIC_MIGHT"]) {
      const event = { player, prayer: PrayerData[prayer] };
      prayerDisabledHook(event);
      assert.notEqual(event.disabled, true, `${prayer} needs no scroll`);
    }
    prompt = null;
    sent.length = 0;
    assert.equal(itemActions.get(name).Read({ player, itemId: item }), true);
    assert.equal(prompt, null, "the menu waits for the intro box");
    continueIntro(fixture);
    assert.equal(prompt.title, "This will consume the scroll.");
    prompt.options.find((option) => option.text === learn).callback();
    assert.equal(player.getAttribute(attribute), true, name);
    assert.equal(player.getInventory().contains(item), false, "the scroll is consumed");
    assert.deepEqual(varbits, [[varbit, 1]], name);
    // rsprox 235/03398.txt [479] (Mystic vigour) and [736] (Deadeye), on one tick; the chat line
    // goes out with the objectbox.
    const text = `You study the scroll and learn a new prayer: ${line}`;
    assert.deepEqual(sent, [
      ["seq", seq],
      ["spotanim", spotanim],
      ["sendSoundEffect", 2655, 1, 0, 1],
      ["sendTab", 5],
      ["sendTypedMessage", ChatType.MESBOX, text],
    ], name);
    assert.equal(dialogues.length, 1, "an objectbox of the scroll follows");
  }
});

test("the Deadeye / Mystic vigour scroll's Learn box shows the scroll with the learned line", (t) => {
  const fixture = nativePlayer(t, { items: [ItemIds.MYSTIC_VIGOUR_PRAYER_SCROLL] });
  const { player, dialogues } = fixture;
  itemActions.get("Mystic vigour prayer scroll").Read({ player, itemId: ItemIds.MYSTIC_VIGOUR_PRAYER_SCROLL });
  continueIntro(fixture);
  prompt.options.find((option) => option.text === "Learn Mystic vigour").callback();
  const entry = dialogues[0].getDialogues().get(0);
  assert.ok(entry instanceof ItemStatementDialogue);
  assert.equal(entry.getItemId(), ItemIds.MYSTIC_VIGOUR_PRAYER_SCROLL);
  assert.equal(entry.getText(), "You study the scroll and learn a new prayer: <col=7f0000>Mystic <col=7f0000>Vigour</col>");
});

test("the intro box, then the menu: only Learn uses the scroll, and only one of two", (t) => {
  // rsprox 235/03398.txt [474]-[479]; Wiki, Transcript:Mystic vigour prayer scroll.
  const SCROLL = ItemIds.MYSTIC_VIGOUR_PRAYER_SCROLL;
  const BOX = 193 << 16;
  const MENU = MultiChatboxPrompt.OPTIONS_WIDGET_ID;
  const player = new Player(null);
  let chatbox = -1;
  const scripts = [];
  const lines = [];
  const sender = new Proxy({}, { get: (_target, name) => (...args) => {
    if (name === "isChatboxInterface") return chatbox === args[0];
    if (name === "getChatboxGroupId") return chatbox;
    if (name === "sendChatboxInterface") chatbox = args[0];
    if (name === "sendInterfaceRemoval") chatbox = -1;
    if (name === "sendClientScript") scripts.push(args);
    if (name === "sendTypedMessage") lines.push(args);
    return sender;
  } });
  const manager = new DialogueManager(player);
  t.mock.method(player, "getPacketSender", () => sender);
  t.mock.method(player, "getDialogueManager", () => manager);
  t.mock.method(player, "performAnimation", () => {});
  t.mock.method(player, "performGraphic", () => {});
  t.mock.method(player, "busy", () => false);
  const inventory = [SCROLL, SCROLL];
  t.mock.method(player, "getInventory", () => ({
    contains: (id) => inventory.includes(id),
    deleteNumber: (id) => inventory.splice(inventory.indexOf(id), 1),
  }));
  player.setRegistered(true);
  player.getSkillManager().setMaxLevel(Skill.PRAYER, 99, false);
  const read = () => itemActions.get("Mystic vigour prayer scroll").Read({ player, itemId: SCROLL });
  const answer = (slot) => MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MENU, slot });
  const learnt = () => player.getAttribute("prayer:mystic-vigour-unlocked") === true;

  nativePrompt = true;
  t.after(() => { nativePrompt = false; });
  read();
  assert.equal(chatbox, 193);
  assert.deepEqual(lines, [[ChatType.MESBOX, "You can make out some faded words on the ancient parchment. "
    + "It appears to be an archaic invocation of the gods! Would you like to absorb its power?"]]);
  assert.equal(answer(1), false, "nothing to answer before the box is continued");
  assert.equal(manager.handleResume(BOX, 0), true);
  assert.equal(chatbox, 219);
  assert.deepEqual(scripts.at(-1), [58, "This will consume the scroll.", "Learn Mystic vigour|Cancel"]);
  assert.equal(answer(2), true);
  assert.deepEqual([inventory.length, learnt()], [2, false], "Cancel keeps the scroll");

  read();
  manager.handleResume(BOX, 0);
  assert.equal(answer(1), true);
  assert.deepEqual([inventory.length, learnt()], [1, true], "Learn uses one scroll");
  assert.equal(answer(1), false, "a second click on the menu does nothing");
  assert.equal(inventory.length, 1);
});

test("below 62 / 63 Prayer the scroll can't be read, so Eagle Eye and Mystic Might stay (Wiki)", (t) => {
  for (const [name, item, slot, level, text] of [
    ["Deadeye prayer scroll", ItemIds.DEADEYE_PRAYER_SCROLL, "EAGLE_EYE", 61,
      "You need a Prayer level of at least 62 to learn Deadeye."],
    ["Mystic vigour prayer scroll", ItemIds.MYSTIC_VIGOUR_PRAYER_SCROLL, "MYSTIC_MIGHT", 62,
      "You need a Prayer level of at least 63 to learn Mystic Vigour."],
  ]) {
    const { player, varbits, messages } = nativePlayer(t, { prayer: level, items: [item] });
    prompt = null;
    assert.equal(itemActions.get(name).Read({ player, itemId: item }), true);
    assert.equal(prompt, null, `${name}: no prompt`);
    assert.deepEqual(messages, [text]);
    assert.equal(player.getInventory().contains(item), true, "the scroll stays");
    assert.deepEqual(varbits, []);
    assert.equal(PrayerHandler.canUse(player, PrayerData[slot], true), true, `${slot} still usable`);
  }
});

test("Mystic Might's slot sends prayer_mysticvigour after prayer_mysticmight once learnt (rsprox recs 3273, 3276)", (t) => {
  const { player, varbits } = nativePlayer(t, { attributes: vigour });
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.MYSTIC_MIGHT);
  const on = varbits.filter(([id]) => id === PRAYER_MYSTICMIGHT || id === PRAYER_MYSTICVIGOUR);
  assert.deepEqual(on, [[PRAYER_MYSTICMIGHT, 1], [PRAYER_MYSTICVIGOUR, 1]]);
  assert.equal(PrayerHandler.mysticVigourActive(player), true);

  varbits.length = 0;
  PrayerHandler.deactivatePrayer(player, PrayerHandler.MYSTIC_MIGHT);
  const off = varbits.filter(([id]) => id === PRAYER_MYSTICMIGHT || id === PRAYER_MYSTICVIGOUR);
  assert.deepEqual(off, [[PRAYER_MYSTICMIGHT, 0], [PRAYER_MYSTICVIGOUR, 0]]);
  assert.equal(PrayerHandler.mysticVigourActive(player), false);
});

test("without the scroll Eagle Eye sends no Deadeye varbit and stays Eagle Eye", (t) => {
  const { player, varbits } = nativePlayer(t);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.EAGLE_EYE);
  assert.equal(PrayerHandler.isActivated(player, PrayerHandler.EAGLE_EYE), true);
  assert.equal(varbits.some(([id]) => id === PRAYER_DEADEYE), false);
  assert.equal(PrayerHandler.deadeyeActive(player), false);
  assert.equal(AccuracyFormulasDpsCalc.rangedAttackPrayerPercent(player), 115);
  assert.equal(DamageFormulas.rangedStrengthPrayerPercent(player), 115);
  assert.equal(AccuracyFormulasDpsCalc.defencePrayerPercent(player), 100);
});

test("Deadeye: +18% Ranged accuracy and strength, +5% Defence (Wiki); prayer_deadeye after prayer_eagleeye (rec 3279)", (t) => {
  const { player, varbits } = nativePlayer(t, { attributes: deadeye });
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.EAGLE_EYE);
  assert.deepEqual(varbits.filter(([id]) => id === PRAYER_EAGLEEYE || id === PRAYER_DEADEYE),
    [[PRAYER_EAGLEEYE, 1], [PRAYER_DEADEYE, 1]]);
  assert.equal(AccuracyFormulasDpsCalc.rangedAttackPrayerPercent(player), 118);
  assert.equal(DamageFormulas.rangedStrengthPrayerPercent(player), 118);
  assert.equal(AccuracyFormulasDpsCalc.defencePrayerPercent(player), 105);
});

test("Mystic Vigour: +18% Magic accuracy and defence, +3% Magic damage, +5% Defence (Wiki)", (t) => {
  const { player } = nativePlayer(t, { attributes: vigour });
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.MYSTIC_MIGHT);
  assert.equal(AccuracyFormulasDpsCalc.magicAttackPrayerPercent(player), 118);
  assert.equal(DamageFormulas.magicDamagePrayerPermille(player), 30);
  assert.equal(AccuracyFormulasDpsCalc.defencePrayerPercent(player), 105);

  const might = nativePlayer(t).player;
  PrayerHandler.activatePrayerPrayerId(might, PrayerHandler.MYSTIC_MIGHT);
  assert.equal(AccuracyFormulasDpsCalc.magicAttackPrayerPercent(might), 115);
  assert.equal(DamageFormulas.magicDamagePrayerPermille(might), 20);
});

test("their Defence boost stacks with Steel Skin, additively (Wiki)", (t) => {
  const { player } = nativePlayer(t, { attributes: { ...deadeye, ...vigour } });
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.STEEL_SKIN);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.EAGLE_EYE);
  assert.equal(PrayerHandler.isActivated(player, PrayerHandler.STEEL_SKIN), true, "Deadeye leaves Steel Skin on");
  assert.equal(AccuracyFormulasDpsCalc.defencePrayerPercent(player), 120);
});

test("Deadeye needs 62 Prayer and Mystic Vigour 63 where their slot shows them (Wiki)", (t) => {
  const low = nativePlayer(t, { prayer: 62, attributes: vigour });
  assert.equal(PrayerHandler.canUse(low.player, PrayerData.MYSTIC_MIGHT, true), false);
  // The recorded under-level refusal (rsprox 228/02246), a messagebox naming the upgrade.
  assert.deepEqual(low.dialogues.map((chain) => chain.getDialogues().get(0).getText()),
    ["You need a <col=000080>Prayer</col> level of 63 to use <col=000080>Mystic Vigour</col>."]);
  assert.deepEqual(low.messages, []);
  const ok = nativePlayer(t, { prayer: 62, attributes: deadeye });
  assert.equal(PrayerHandler.canUse(ok.player, PrayerData.EAGLE_EYE, true), true);
  const plain = nativePlayer(t, { prayer: 45 });
  assert.equal(PrayerHandler.canUse(plain.player, PrayerData.MYSTIC_MIGHT, true), true, "Mystic Might keeps its 45");
  // Below Eagle Eye's 44 the slot still names Deadeye, which is what the book is showing.
  const under = nativePlayer(t, { prayer: 43, attributes: deadeye });
  assert.equal(PrayerHandler.canUse(under.player, PrayerData.EAGLE_EYE, true), false);
  assert.deepEqual(under.dialogues.map((chain) => chain.getDialogues().get(0).getText()),
    ["You need a <col=000080>Prayer</col> level of 62 to use <col=000080>Deadeye</col>."]);
});

test("learning Deadeye with Eagle Eye already on lights the Deadeye varbit", (t) => {
  const fixture = nativePlayer(t, { items: [ItemIds.DEADEYE_PRAYER_SCROLL] });
  const { player, varbits } = fixture;
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.EAGLE_EYE);
  varbits.length = 0;
  itemActions.get("Deadeye prayer scroll").Read({ player, itemId: ItemIds.DEADEYE_PRAYER_SCROLL });
  continueIntro(fixture);
  prompt.options.find((option) => option.text === "Learn Deadeye").callback();
  assert.deepEqual(varbits, [[DEADEYE_UNLOCKED, 1], [PRAYER_DEADEYE, 1]]);
});


test("Augury inventory Read presents learning only after confirmation", async (t) => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
  const { Inventory } = require("../dist/game/model/container/impl/Inventory");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "prayer-scroll-fixture-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  fs.writeFileSync(path.join(temp, "PrayerUnlocks.plugin.js"),
    "module.exports = require(" + JSON.stringify(path.resolve(__dirname, "../plugins/skills/PrayerUnlocks.plugin.js")) + ");");
  PluginManager.loadFromDirectory(temp);
  const core = PluginManager.getCoreApi();
  const SCROLL = ItemIds.ARCANE_PRAYER_SCROLL;
  const BOX = 193 << 16, MENU = MultiChatboxPrompt.OPTIONS_WIDGET_ID;
  function actor(slot = 8) {
    const player = new Player(null);
    player.setRegistered(true);
    player.setNeedsPlacement(false);
    let chatbox = -1;
    const sent = [];
    // Only the network boundary is replaced; inventory, movement, animation and dialogue are real.
    const sender = new Proxy({}, { get: (_target, name) => (...args) => {
      if (name === "isChatboxInterface") return chatbox === args[0];
      if (name === "getChatboxGroupId") return chatbox;
      if (name === "sendChatboxInterface") chatbox = args[0];
      if (name === "sendInterfaceRemoval") chatbox = -1;
      sent.push([name, ...args]);
      return sender;
    } });
    t.mock.method(player, "getPacketSender", () => sender);
    player.getSkillManager().setMaxLevel(Skill.PRAYER, 99, false);
    player.getSkillManager().setMaxLevel(Skill.DEFENCE, 99, false);
    player.getInventory().setItem(slot, new core.Item(SCROLL, 1));
    const read = () => ItemActionPacketListener.handleAction(player, Inventory.INTERFACE_ID, SCROLL, slot, 1, "Read");
    const answer = (choice) => MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MENU, slot: choice });
    const presentation = () => sent.filter(([name]) => name === "sendSoundEffect" || name === "sendTab");
    const noPresentation = () => {
      assert.deepEqual(presentation(), []);
      assert.notEqual(player.getAnimation()?.getId(), 7403);
    };
    t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
    return { player, read, answer, sent, presentation, noPresentation };
  }
  for (const slot of [8, 27]) {
    const f = actor(slot), { player } = f;
    player.getInventory().setItem(0, new core.Item(SCROLL, 1));
    assert.ok(player.getInventory() instanceof Inventory);
    assert.ok(player.getMovementQueue() instanceof require("../dist/game/model/movement/MovementQueue").MovementQueue);
    assert.equal(f.read(), true);
    f.noPresentation();
    assert.equal(f.answer(1), false, "intro must be continued first");
    assert.equal(player.getDialogueManager().handleResume(BOX, 0), true);
    assert.equal(f.answer(2), true, "Cancel");
    f.noPresentation();
    assert.equal(player.getInventory().getAmount(SCROLL), 2);
    f.read();
    player.getDialogueManager().handleResume(BOX, 0);
    assert.equal(f.answer(1), true);
    assert.equal(player.getAnimation()?.getId(), 7403, "Learn starts the recorded read sequence");
    assert.deepEqual(f.presentation(), [["sendSoundEffect", 2655, 1, 0, 1], ["sendTab", 5]]);
    assert.ok(player.getGraphic() == null, "the recorded learning has no graphic");
    assert.equal(player.getAttribute("prayer:augury-unlocked"), true);
    assert.equal(player.getInventory().getAmount(SCROLL), 1);
    assert.equal(f.answer(1), false, "double confirmation has no pending menu");
    assert.equal(player.getInventory().getAmount(SCROLL), 1);
    const before = f.presentation().length;
    const remainingSlot = player.getInventory().getItems().findIndex(item => item.getId() === SCROLL);
    ItemActionPacketListener.handleAction(player, Inventory.INTERFACE_ID, SCROLL, remainingSlot, 1, "Read");
    assert.equal(f.presentation().length, before, "already learned adds no presentation");
  }
  const missing = actor();
  missing.read();
  missing.player.getDialogueManager().handleResume(BOX, 0);
  missing.player.getInventory().deleteNumber(SCROLL, 1);
  assert.equal(missing.answer(1), true);
  missing.noPresentation();
  assert.notEqual(missing.player.getAttribute("prayer:augury-unlocked"), true);
  assert.equal(missing.read(), false, "stale inventory slot");
  missing.noPresentation();
  missing.player.getInventory().setItem(8, new core.Item(ItemIds.BRONZE_DAGGER, 1));
  assert.equal(missing.read(), false, "a replacement item cannot satisfy the old slot click");
  missing.noPresentation();
  const busy = actor();
  busy.player.setNeedsPlacement(true);
  busy.read();
  busy.noPresentation();
  assert.notEqual(busy.player.getAttribute("prayer:augury-unlocked"), true);
  assert.equal(busy.player.getInventory().getAmount(SCROLL), 1);
});
