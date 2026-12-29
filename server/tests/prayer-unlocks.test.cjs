// Run after `yarn build`: node --test tests/prayer-unlocks.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PrayerData, PrayerHandler } = require("../dist/game/content/PrayerHandler");
const { ItemIds } = require("../dist/util/IdEnums");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Skill } = require("../dist/game/model/Skill");
const { DialogueChainBuilder } = require("../dist/game/model/dialogues/builders/DialogueChainBuilder");
const { ItemStatementDialogue } = require("../dist/game/model/dialogues/entries/impl/ItemStatementDialogue");
const { ActionDialogue } = require("../dist/game/model/dialogues/entries/impl/ActionDialogue");

const { Animation } = require("../dist/game/model/Animation");
const plugin = require("../plugins/skills/PrayerUnlocks.plugin");

let loginHook = null;
let prayerDisabledHook = null;
const customEventHooks = new Map();
const itemActions = new Map();
let defaultAttributes = [];
let prompt = null;
let bypassHook = null;
/** null means the Knight Waves plugin is absent (the fallback), otherwise its answers. */
let knightWaves = null;

plugin.register({
  core: { Animation, PrayerData, PrayerHandler, ItemIdentifiers: ItemIds, DialogueChainBuilder, ItemStatementDialogue, ActionDialogue },
  persistAttribute(key, value) { defaultAttributes.push([key, value]); },
  onPlayerLogin(handler) { loginHook = handler; },
  onPrayerDisabled(handler) { prayerDisabledHook = handler; },
  onCustomEvent(name, handler) { customEventHooks.set(name, handler); },
  onItemAction(name, actions) { itemActions.set(name, actions); },
  emitCustomEvent(name, event) {
    if (name === "prayer:unlocks-bypass" && bypassHook) bypassHook(event);
    if (name === "quest:is-complete" && event.key === "kings_ransom") {
      event.complete = Number(event.player.getAttribute("quest.kings_ransom.stage")) >= 85;
    }
    if (name === "knight-waves:is-complete" && knightWaves) event.complete = knightWaves.complete;
    if (name === "knight-waves:progress" && knightWaves) event.progress = knightWaves.progress;
  },
  sendMultiChatboxPrompt(player, title, ...pairs) {
    prompt = { player, title, options: [] };
    for (let i = 0; i < pairs.length; i += 2) {
      prompt.options.push({ text: pairs[i], callback: pairs[i + 1] });
    }
    return true;
  },
});

function player({ attributes = {}, items = [] } = {}) {
  const attrs = new Map(Object.entries(attributes));
  const varbits = [];
  const messages = [];
  const inventory = items.slice();
  const dialogues = [];
  const presentation = [];
  return {
    presentation,
    performAnimation: (animation) => presentation.push(["seq", animation.getId()]),
    dialogues,
    getDialogueManager: () => ({ startDialogues: (chain) => dialogues.push([...chain.getDialogues().values()]) }),
    attrs,
    varbits,
    messages,
    inventory,
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => ({
      contains: (id) => inventory.includes(id),
      deleteNumber(id) {
        const index = inventory.indexOf(id);
        if (index !== -1) inventory.splice(index, 1);
      },
    }),
    getPacketSender: () => ({
      sendVarbit: (id, value) => varbits.push([id, value]),
      sendSoundEffect: (...args) => presentation.push(["sound", ...args]),
      sendTab: (tab) => presentation.push(["tab", tab]),
    }),
    busy: () => false,
    sendMessage: (text) => messages.push(text),
  };
}

function denied(prayer, p) {
  const event = { player: p, prayer: PrayerData[prayer] };
  prayerDisabledHook(event);
  return event;
}

/**
 * A real Player/SkillManager with the packet sender recorded, so the test proves
 * the native refresh paths no longer write the prayer-tab unlock varbits.
 */
function nativePlayer(t) {
  const player = new Player(null);
  const varbits = [];
  const sender = new Proxy({}, {
    get: (_target, name) => (...args) => {
      if (name === "sendVarbit") varbits.push([args[0], args[1]]);
      return sender;
    },
  });
  t.mock.method(player, "getPacketSender", () => sender);
  t.mock.method(player, "sendMessage", () => {});
  player.setRegistered(true);
  player.getSkillManager().setMaxLevel(Skill.PRAYER, 99, false);
  player.getSkillManager().setMaxLevel(Skill.DEFENCE, 99, false);
  player.getSkillManager().setCurrentLevel(Skill.PRAYER, 99, false);
  return { player, varbits };
}

function read(name, p, itemId) {
  const action = itemActions.get(name)?.Read;
  assert.ok(action, `${name} has a Read action`);
  assert.equal(action({ player: p, itemId }), true);
}

/** Continues the intro box a readable scroll opens, which shows the menu. */
function continueIntro(p, itemId) {
  const [intro, ask] = p.dialogues.at(-1);
  assert.equal(intro.getItemId(), itemId, "the box shows the scroll");
  assert.equal(intro.getText(), "You can make out some faded words on the ancient parchment. "
    + "It appears to be an archaic invocation of the gods! Would you like to absorb its power?");
  assert.equal(prompt, null, "the menu waits for the box");
  ask.send(p);
  assert.equal(prompt.title, "This will consume the scroll.");
}

/** The last thing shown is one box of the scroll with the text; the box itself logs the chat line. */
function assertBox(p, itemId, text) {
  const box = p.dialogues.at(-1);
  assert.ok(box?.[0] instanceof ItemStatementDialogue, "a box");
  assert.deepEqual([box.length, box[0].getItemId(), box[0].getText()], [1, itemId, text]);
  assert.deepEqual(p.messages, [], "no second chat line");
}

test("the five prayers are locked until their own unlock is earned", () => {
  const p = player();
  for (const prayer of ["CHIVALRY", "PIETY", "RIGOUR", "AUGURY", "PRESERVE"]) {
    assert.equal(denied(prayer, p).disabled, true, prayer);
  }
});

test("player bots need the unlocks like any player", () => {
  const bot = player();
  bot.isPlayerBot = () => true;
  for (const prayer of ["RIGOUR", "AUGURY"]) {
    assert.equal(denied(prayer, bot).disabled, true, prayer);
  }
});

test("a minigame that hands out the prayers can bypass the unlock", () => {
  const p = player();
  assert.equal(denied("RIGOUR", p).disabled, true);
  bypassHook = (event) => { event.bypass = true; };
  try {
    assert.notEqual(denied("RIGOUR", p).disabled, true);
    assert.notEqual(denied("CHIVALRY", p).disabled, true);
  } finally {
    bypassHook = null;
  }
});

test("Chivalry and Piety need King's Ransom, not just Prayer and Defence", () => {
  const locked = player({ attributes: { "quest.kings_ransom.stage": 80 } });
  assert.equal(denied("CHIVALRY", locked).disabled, true);
  const piety = denied("PIETY", locked);
  assert.equal(piety.disabled, true);
  assert.equal(piety.message, "<col=000080>Piety</col> requires <col=000080>level 70 Prayer</col>, "
    + "<col=000080>level 70 Defence</col> and completion of the King's Ransom <col=000080>Knight Waves</col>.");
  assert.equal(piety.messageBox, true, "the recorded refusal is a messagebox, not a chat line");

  const complete = player({ attributes: { "quest.kings_ransom.stage": 85 } });
  assert.notEqual(denied("CHIVALRY", complete).disabled, true);
  assert.notEqual(denied("PIETY", complete).disabled, true);
});

test("an unlearnt scroll prayer gets the recorded requirement messagebox", () => {
  // rsprox 227/1000311 and 237/01107 (Rigour), local 1001226 (Augury), local 1001221 (Preserve).
  const p = player();
  for (const [prayer, text] of [
    ["RIGOUR", "You need a <col=000080>Prayer</col> level of 74, a <col=000080>Defence</col> level of 70, "
      + "and to have learnt the prayer in order to use <col=000080>Rigour</col>."],
    ["AUGURY", "You need a <col=000080>Prayer</col> level of 77, a <col=000080>Defence</col> level of 70, "
      + "and to have learnt the prayer in order to use <col=000080>Augury</col>."],
    ["PRESERVE", "You need a <col=000080>Prayer</col> level of 55 "
      + "and to have learnt the prayer in order to use <col=000080>Preserve</col>."],
  ]) {
    const event = denied(prayer, p);
    assert.equal(event.disabled, true, prayer);
    assert.equal(event.message, text, prayer);
    assert.equal(event.messageBox, true, `${prayer}: a messagebox, not a chat line`);
  }
});

test("reading a dexterous scroll unlocks Rigour, consumes it and syncs the varbit", () => {
  const p = player({ items: [ItemIds.DEXTEROUS_PRAYER_SCROLL, ItemIds.SHARK] });
  prompt = null;
  read("Dexterous prayer scroll", p, ItemIds.DEXTEROUS_PRAYER_SCROLL);
  continueIntro(p, ItemIds.DEXTEROUS_PRAYER_SCROLL);
  const learn = prompt.options.find((option) => option.text === "Learn Rigour");
  assert.ok(learn);
  assert.equal(denied("RIGOUR", p).disabled, true, "not unlocked until the prompt is answered");

  learn.callback(p);
  assert.equal(p.getAttribute("prayer:rigour-unlocked"), true);
  assert.deepEqual(p.inventory, [ItemIds.SHARK], "the scroll is consumed");
  assert.deepEqual(p.varbits, [[5451, 1]]);
  assertBox(p, ItemIds.DEXTEROUS_PRAYER_SCROLL, "You study the scroll and learn a new prayer: <col=7f0000>Rigour</col>");
  assert.notEqual(denied("RIGOUR", p).disabled, true);
});

test("the arcane and torn scrolls unlock Augury and Preserve", () => {
  // The option texts are the Wiki transcripts' (Arcane prayer scroll, Torn prayer scroll).
  for (const [name, item, attribute, varbit, prayer, learn] of [
    ["Arcane prayer scroll", ItemIds.ARCANE_PRAYER_SCROLL, "prayer:augury-unlocked", 5452, "AUGURY", "Learn Augury"],
    ["Torn prayer scroll", ItemIds.TORN_PRAYER_SCROLL, "prayer:preserve-unlocked", 5453, "PRESERVE", "Learn to Preserve"],
  ]) {
    const p = player({ items: [item] });
    prompt = null;
    read(name, p, item);
    continueIntro(p, item);
    assert.deepEqual(prompt.options.map((option) => option.text), [learn, "Cancel"], name);
    prompt.options[0].callback(p);
    assert.equal(p.getAttribute(attribute), true, name);
    assert.deepEqual(p.varbits, [[varbit, 1]], name);
    // Transcript pages; rsprox 227/910486 [7959] shows Augury's.
    assertBox(p, item, `You study the scroll and learn a new prayer: <col=7f0000>${learn.split(" ").at(-1)}</col>`);
    assert.notEqual(denied(prayer, p).disabled, true, name);
    assert.deepEqual(p.presentation, prayer === "AUGURY"
      ? [["seq", 7403], ["sound", 2655, 1, 0, 1], ["tab", 5]] : [], name);
  }
});

test("the admin unlock event sets the attribute and syncs the varbit", () => {
  const p = player();
  customEventHooks.get("prayer:unlock")({ player: p, prayer: PrayerData.RIGOUR });
  assert.equal(p.getAttribute("prayer:rigour-unlocked"), true);
  assert.deepEqual(p.varbits, [[5451, 1]]);
  assert.notEqual(denied("RIGOUR", p).disabled, true);
});

/** Registers the real PvP-mode plugin and returns its prayer:unlocks-bypass handler. */
function registerPvpMode() {
  const pvpMode = require("../plugins/modes/PvpMode.plugin");
  let bypass = null;
  pvpMode.register({
    core: { PlayerRights: require("../dist/game/model/rights/PlayerRights").PlayerRights },
    getTaskManager: () => ({}),
    registerCommand() {},
    onPlayerDefeated() {},
    onCustomEvent(name, handler) { if (name === "prayer:unlocks-bypass") bypass = handler; },
    persistAttribute() {},
    registerCustomInterface() {},
    onCanBankItem() {},
    onInterfaceActionButton() {},
    // Presets asks through this API; it stands in for the Ironman plugin's barring.
    emitCustomEvent(name, event) {
      if (name === "presets:account-barred" && event.player.iron) event.barred = true;
    },
  });
  assert.ok(bypass, "PvP mode listens for prayer:unlocks-bypass");
  return bypass;
}

test("PvP mode answers the unlock bypass, so presets keep their prayers", () => {
  const bypass = registerPvpMode();
  const event = { player: player(), prayer: PrayerData.PIETY, bypass: false };
  bypass(event);
  assert.equal(event.bypass, true);
  for (const prayer of [PrayerData.EAGLE_EYE, PrayerData.MYSTIC_MIGHT]) {
    const slot = { player: player(), prayer, bypass: false };
    bypass(slot);
    assert.equal(slot.bypass, false, prayer.getPrayerName());
  }
});

test("PvP mode's bypass skips an account barred from presets, so an Ironman or league character earns them (#3703)", (t) => {
  bypassHook = registerPvpMode();
  try {
    const iron = player();
    iron.iron = true;
    for (const prayer of ["CHIVALRY", "PIETY", "RIGOUR", "AUGURY", "PRESERVE"]) {
      assert.equal(denied(prayer, iron).disabled, true, prayer);
    }
    customEventHooks.get("ironman:mode-changed")({ player: iron });
    assert.deepEqual(iron.varbits, [[3909, 0], [5453, 0], [5451, 0], [5452, 0], [16097, 0], [16098, 0]],
      "the prayer book is told they are locked when the account becomes an Ironman");

    const main = player();
    assert.notEqual(denied("RIGOUR", main).disabled, true, "a normal account keeps the preset prayers");
  } finally {
    bypassHook = null;
  }
});

test("a prayer whose unlock goes away is turned off when the unlocks re-sync", (t) => {
  bypassHook = (event) => { event.bypass = true; };
  try {
    const { player: p } = nativePlayer(t);
    PrayerHandler.activatePrayerPrayerId(p, PrayerHandler.RIGOUR);
    assert.equal(p.getPrayerActive()[PrayerHandler.RIGOUR], true, "on while the bypass applies");
    customEventHooks.get("prayer:sync-unlocks")({ player: p });
    assert.equal(p.getPrayerActive()[PrayerHandler.RIGOUR], true, "still unlocked: left on");
    bypassHook = null;
    customEventHooks.get("prayer:sync-unlocks")({ player: p });
    assert.equal(p.getPrayerActive()[PrayerHandler.RIGOUR], false, "locked again: turned off");
  } finally {
    bypassHook = null;
  }
});

test("a PvP-mode login shows the preset prayers unlocked without persisting the bypass", (t) => {
  bypassHook = registerPvpMode();
  try {
    const { player: p, varbits } = nativePlayer(t);
    loginHook({ player: p });

    assert.deepEqual(varbits, [[3909, 8], [5453, 1], [5451, 1], [5452, 1], [16097, 0], [16098, 0]],
      "the client is told the preset prayers are usable, and Eagle Eye and Mystic Might stay themselves");
    assert.equal(p.getAttribute("prayer:rigour-unlocked"), undefined, "the bypass is not persisted");
    assert.equal(p.getAttribute("prayer:preserve-unlocked"), undefined);
    assert.notEqual(denied("RIGOUR", p).disabled, true);
    assert.notEqual(denied("CHIVALRY", p).disabled, true);

    // A preset load or an ordinary Prayer refresh must not overwrite the client state.
    varbits.length = 0;
    p.getSkillManager().updateSkill(Skill.PRAYER);
    p.getSkillManager().setCurrentLevel(Skill.PRAYER, 98, true);
    assert.deepEqual(varbits, [], "ordinary refreshes leave the unlock varbits alone");
  } finally {
    bypassHook = null;
  }
});

test("a bypass shows Deadeye and Mystic Vigour, and the server applies them without saving the scrolls", (t) => {
  bypassHook = (event) => { event.bypass = true; };
  try {
    const { player: p, varbits } = nativePlayer(t);
    customEventHooks.get("prayer:sync-unlocks")({ player: p });
    assert.equal(p.getAttribute("prayer:deadeye-unlocked"), undefined, "the scroll is not saved");
    assert.equal(p.getAttribute(PrayerHandler.DEADEYE_BYPASS_ATTRIBUTE), true);
    assert.equal(p.getAttribute(PrayerHandler.MYSTIC_VIGOUR_BYPASS_ATTRIBUTE), true);
    varbits.length = 0;
    PrayerHandler.activatePrayerPrayerId(p, PrayerHandler.EAGLE_EYE);
    assert.equal(PrayerHandler.deadeyeActive(p), true);
    assert.deepEqual(varbits.filter(([id]) => id === 4126 || id === 16090), [[4126, 1], [16090, 1]]);
    bypassHook = null;
    customEventHooks.get("prayer:sync-unlocks")({ player: p });
    assert.equal(p.getAttribute(PrayerHandler.DEADEYE_BYPASS_ATTRIBUTE), false);
    assert.equal(PrayerHandler.deadeyeActive(p), false, "Eagle Eye's bonus, once the bypass ends");
    assert.equal(p.getPrayerActive()[PrayerHandler.EAGLE_EYE], true, "the slot stays on");
  } finally {
    bypassHook = null;
  }
});

test("a sync request re-sends the effective unlocks, bypass included", () => {
  const p = player();
  customEventHooks.get("prayer:sync-unlocks")({ player: p });
  assert.deepEqual(p.varbits, [[3909, 0], [5453, 0], [5451, 0], [5452, 0], [16097, 0], [16098, 0]],
    "without a bypass or progress everything stays locked");
  assert.equal(p.attrs.size, 0);

  bypassHook = registerPvpMode();
  try {
    p.varbits.length = 0;
    customEventHooks.get("prayer:sync-unlocks")({ player: p });
    assert.deepEqual(p.varbits, [[3909, 8], [5453, 1], [5451, 1], [5452, 1], [16097, 0], [16098, 0]]);
    assert.equal(p.getAttribute("prayer:rigour-unlocked"), undefined, "the bypass never writes the earned attributes");
    assert.equal(p.getAttribute("prayer:deadeye-unlocked"), undefined);
    assert.notEqual(p.getAttribute(PrayerHandler.DEADEYE_BYPASS_ATTRIBUTE), true);
  } finally {
    bypassHook = null;
  }
});

test("a scroll does not open its prompt while the player is busy", () => {
  prompt = null;
  const p = player({ items: [ItemIds.DEXTEROUS_PRAYER_SCROLL] });
  p.busy = () => true;
  assert.equal(itemActions.get("Dexterous prayer scroll").Read({ player: p, itemId: ItemIds.DEXTEROUS_PRAYER_SCROLL }), true);
  assert.equal(prompt, null, "no prompt");
  assert.equal(p.dialogues.length, 0, "no box");
  assert.deepEqual(p.messages, ["You cannot do that right now."]);
  assert.deepEqual(p.inventory, [ItemIds.DEXTEROUS_PRAYER_SCROLL], "the scroll stays");
});

test("a learned scroll is not consumed again: one box says there is nothing more to learn", () => {
  // Transcript pages of the torn, arcane and Mystic vigour scrolls; rsprox 227/910547 [4136] for the dexterous one.
  const words = "You can make out some faded words on the ancient parchment.";
  for (const [name, itemId, attribute, text] of [
    ["Torn prayer scroll", ItemIds.TORN_PRAYER_SCROLL, "prayer:preserve-unlocked",
      `${words} It's an archaic invocation of the gods. However there's nothing more for you to learn.`],
    ["Dexterous prayer scroll", ItemIds.DEXTEROUS_PRAYER_SCROLL, "prayer:rigour-unlocked",
      `${words} It's an archaic invocation of the gods. However there's nothing more for you to learn.`],
    ["Arcane prayer scroll", ItemIds.ARCANE_PRAYER_SCROLL, "prayer:augury-unlocked",
      `${words} It appears to be an archaic invocation of the gods. However there's nothing more for you to learn.`],
    ["Mystic vigour prayer scroll", ItemIds.MYSTIC_VIGOUR_PRAYER_SCROLL, "prayer:mystic-vigour-unlocked",
      `${words} It's archaic invocation of the gods. There is nothing more you can learn from this.`],
  ]) {
    prompt = null;
    const p = player({ attributes: { [attribute]: true }, items: [itemId] });
    read(name, p, itemId);
    assert.equal(prompt, null, `${name}: no prompt`);
    assert.equal(p.dialogues.length, 1, name);
    assertBox(p, itemId, text);
    assert.deepEqual(p.inventory, [itemId], `${name}: the scroll stays`);
  }
});

test("logging in sends the unlock varbits, including the Knight Waves state", () => {
  const p = player({
    attributes: {
      "prayer:rigour-unlocked": true, "prayer:augury-unlocked": false,
      "quest.kings_ransom.stage": 85,
    },
  });
  loginHook({ player: p });
  assert.deepEqual(p.varbits, [[3909, 8], [5453, 0], [5451, 1], [5452, 0], [16097, 0], [16098, 0]]);
});

test("King's Ransom completion reveals Chivalry and Piety to the client", () => {
  const p = player();
  const stageChanged = customEventHooks.get("quest:stage-changed");
  assert.ok(stageChanged, "the plugin follows King's Ransom's stage");

  // QuestRuntime saves the stage before emitting the event.
  p.setAttribute("quest.kings_ransom.stage", 84);
  stageChanged({ player: p, key: "kings_ransom", stage: 84 });
  assert.deepEqual(p.varbits, [[3909, 0]], "still in progress");

  p.setAttribute("quest.kings_ransom.stage", 85);
  stageChanged({ player: p, key: "kings_ransom", stage: 85 });
  assert.deepEqual(p.varbits, [[3909, 0], [3909, 8]], "complete");

  stageChanged({ player: p, key: "cooks_assistant", stage: 85 });
  assert.equal(p.varbits.length, 2, "another quest's stage is ignored");
});

test("a native Prayer login refresh and drain keep a player without scrolls locked", (t) => {
  const { player: p, varbits } = nativePlayer(t);
  loginHook({ player: p });
  assert.deepEqual(varbits, [[3909, 0], [5453, 0], [5451, 0], [5452, 0], [16097, 0], [16098, 0]]);

  varbits.length = 0;
  // Player.onLogin, a level-up and the prayer-point drain all call these.
  p.getSkillManager().updateSkill(Skill.PRAYER);
  p.getSkillManager().updateSkill(Skill.DEFENCE);
  p.getSkillManager().setCurrentLevel(Skill.PRAYER, 98, true);

  assert.deepEqual(varbits, [], "core no longer writes the unlock varbits");
  assert.equal(denied("RIGOUR", p).disabled, true, "the server still denies Rigour");
  assert.equal(denied("CHIVALRY", p).disabled, true, "and Chivalry");
});

test("a native Prayer refresh and drain cannot wipe an earned scroll unlock", (t) => {
  const { player: p, varbits } = nativePlayer(t);
  p.setAttribute("prayer:rigour-unlocked", true);
  loginHook({ player: p });
  assert.deepEqual(varbits, [[3909, 0], [5453, 0], [5451, 1], [5452, 0], [16097, 0], [16098, 0]]);

  varbits.length = 0;
  p.getSkillManager().updateSkill(Skill.PRAYER);
  p.getSkillManager().setCurrentLevel(Skill.PRAYER, 50, true);

  assert.deepEqual(varbits, [], "the earned unlock is not overwritten");
  assert.notEqual(denied("RIGOUR", p).disabled, true);
});

test("the plugin starts every unlock locked", () => {
  assert.deepEqual(defaultAttributes, [
    ["prayer:preserve-unlocked", false],
    ["prayer:rigour-unlocked", false],
    ["prayer:augury-unlocked", false],
    ["prayer:deadeye-unlocked", false],
    ["prayer:mystic-vigour-unlocked", false],
  ]);
});

// Isolated processes keep the real QuestRuntime registry from leaking between world configs.
async function nativeQuestPrayerScenario(config) {
  const assert = require('node:assert/strict');
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const root = process.cwd(), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tsps-quest-prayer-'));
  require(root + '/dist/Server').Server.installProductionPathResolver();
  await require(root + '/dist/game/cache/CachePipeline').CachePipeline.initialize(root);
  const { PluginManager } = require(root + '/dist/plugins/PluginManager');
  const { Player } = require(root + '/dist/game/entity/impl/player/Player');
  const { PlayerSession } = require(root + '/dist/net/PlayerSession');
  const { ClientConnection } = require(root + '/dist/net/NetworkBuilder');
  const { ClientPacketId } = require(root + '/dist/net/protocol/NativeClientPackets');
  const { decodeClientPackets } = require(root + '/dist/net/protocol/ClientProtocol');
  const core = PluginManager.getCoreApi();
  const enabled = config.plugins?.Quests !== false && !config.disabledPlugins?.includes('Quests');
  try {
    fs.mkdirSync(temp + '/data/definitions', { recursive: true });
    fs.mkdirSync(temp + '/plugins');
    fs.writeFileSync(temp + '/data/definitions/world.json', JSON.stringify({
      spawn: { x: 3222, y: 3218, z: 0 }, zones: [], experienceMultiplier: 1, ...config,
    }));
    // Exercise actual plugin switches without loading unrelated content or listeners.
    fs.writeFileSync(temp + '/plugins/PrayerUnlocks.plugin.js',
      'module.exports = require(' + JSON.stringify(root + '/plugins/skills/PrayerUnlocks.plugin.js') + ');');
    fs.writeFileSync(temp + '/plugins/Quests.plugin.js',
      'module.exports = {name:"Quests",register:require(' + JSON.stringify(root + '/plugins/quests/quests/KingsRansom.Quest.js') + ')};');
    process.chdir(temp); PluginManager.loadFromDirectory(temp + '/plugins'); process.chdir(root);
    const channel = { kind: 'test', binaryTransport: true, isOpen: () => true,
      send: () => true, close() {}, onData() {}, onClose() {}, onError() {} };
    const session = new PlayerSession(channel), player = new Player(session); session.setPlayer(player);
    player.setRegistered(true); player.setNeedsPlacement(false); player.setUsername('quest-prayer-fixture');
    player.getSkillManager().setMaxLevel(core.Skill.PRAYER, 99, false);
    player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false);
    player.getSkillManager().setMaxLevel(core.Skill.DEFENCE, 99, false);
    const connection = new ClientConnection(channel); connection.player = player;
    const query = { player, key: 'kings_ransom', complete: null };
    PluginManager.emitCustomEvent('quest:is-complete', query);
    assert.equal(query.complete, enabled ? false : null, 'real quest registration follows the world toggle');
    PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
    for (const id of [5451, 5452, 5453]) assert.equal(player.getPacketSender().getVarbit(id), 0, 'scrolls stay locked');
    const click = async (child, group = 541, slot = -1) => {
      const raw = Buffer.alloc(9); raw[0] = ClientPacketId.IF_BUTTON1;
      raw.writeInt32BE((group << 16) | child, 1); raw.writeUInt16BE(slot & 65535, 5); raw.writeUInt16BE(65535, 7);
      await connection.dispatch(decodeClientPackets(raw)); connection.processTurnPackets();
    };
    const initial = [];
    for (const [child, name] of [[34, 'CHIVALRY'], [35, 'PIETY']]) {
      await click(child); initial.push(!!player.getPrayerActive()[core.PrayerHandler[name]]);
      if (initial.at(-1)) await click(child);
    }
    await click(4, 77, 26);
    const quickSelected = player.getQuickPrayers().prayers[core.PrayerHandler.PIETY] != null;
    if (quickSelected) await click(4, 77, 26);
    assert.deepEqual({ knightWaves: player.getPacketSender().getVarbit(3909), initial, quickSelected },
      { knightWaves: enabled ? 0 : 8, initial: [!enabled, !enabled], quickSelected: !enabled },
      'the native tab, activation and quick-prayer setup agree');
    if (enabled) {
      const quest = require(root + '/plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'kings_ransom');
      quest.setStage(player, 84); assert.equal(player.getPacketSender().getVarbit(3909), 0);
      quest.setStage(player, 85); assert.equal(player.getPacketSender().getVarbit(3909), 8, 'completion uses the real stage-changed query');
    }
    for (const [child, name, prayerLevel, defenceLevel] of [[34, 'CHIVALRY', 60, 65], [35, 'PIETY', 70, 70]]) {
      await click(child); assert.equal(!!player.getPrayerActive()[core.PrayerHandler[name]], true, name + ' activates');
      await click(child);
      player.getSkillManager().setMaxLevel(core.Skill.PRAYER, prayerLevel - 1, false);
      player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false);
      await click(child); assert.equal(!!player.getPrayerActive()[core.PrayerHandler[name]], false, 'boosts cannot bypass base Prayer');
      player.getSkillManager().setMaxLevel(core.Skill.PRAYER, prayerLevel, false);
      player.getSkillManager().setMaxLevel(core.Skill.DEFENCE, defenceLevel - 1, false);
      await click(child); assert.equal(!!player.getPrayerActive()[core.PrayerHandler[name]], false, 'Defence still required');
      player.getSkillManager().setMaxLevel(core.Skill.DEFENCE, defenceLevel, false);
      await click(child); assert.equal(!!player.getPrayerActive()[core.PrayerHandler[name]], true, 'exact base levels work');
      await click(child);
      player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 0, false);
      await click(child); assert.equal(!!player.getPrayerActive()[core.PrayerHandler[name]], false, 'zero Prayer cannot activate');
      player.getSkillManager().setMaxLevel(core.Skill.PRAYER, 99, false);
      player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false);
      player.getSkillManager().setMaxLevel(core.Skill.DEFENCE, 99, false);
    }
    await click(4, 77, 26); await click(4);
    assert.equal(player.getPrayerActive()[core.PrayerHandler.PIETY], true, 'quick-prayer orb also activates Piety');
    await click(4);
    for (const name of ['RIGOUR', 'AUGURY', 'PRESERVE']) {
      assert.equal(core.PrayerHandler.canUse(player, core.PrayerData[name], false), false, 'scroll required for ' + name);
    }
    if (!enabled) assert.equal(player.getAttribute('quest.kings_ransom.stage'), undefined, 'no synthetic quest completion');
    for (const key of ['rigour', 'augury', 'preserve']) {
      assert.notEqual(player.getAttribute('prayer:' + key + '-unlocked'), true, 'no synthetic scroll unlock');
    }
    core.TaskManager.cancelTasks(player); player.setRegistered(false); session.flushPackets();
  } finally {
    process.chdir(root); fs.rmSync(temp, { recursive: true, force: true });
  }
}

for (const [label, config] of [
  ['disabled', { plugins: { Quests: false } }],
  ['legacy-disabled', { disabledPlugins: ['Quests'] }],
  ['enabled', { plugins: { Quests: true } }],
  ['default-enabled', {}],
]) test('native prayer gates with quests ' + label, () => {
  const result = require('node:child_process').spawnSync(process.execPath,
    ['-e', '(' + nativeQuestPrayerScenario.toString() + ')(' + JSON.stringify(config) + ').catch(error => {console.error(error);process.exitCode=1;})'],
    { cwd: require('node:path').resolve(__dirname, '..'), encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("the Knight Waves plugin gates Chivalry and Piety and drives the varbit", () => {
  knightWaves = { complete: false, progress: 3 };
  try {
    const p = player({ attributes: { "quest.kings_ransom.stage": 85 } });
    const chivalry = denied("CHIVALRY", p);
    assert.equal(chivalry.disabled, true);
    assert.equal(chivalry.message, "<col=000080>Chivalry</col> requires <col=000080>level 60 Prayer</col>, "
      + "<col=000080>level 65 Defence</col> and completion of the King's Ransom <col=000080>Knight Waves</col>.");
    assert.equal(chivalry.messageBox, true);
    loginHook({ player: p });
    assert.deepEqual(p.varbits.filter(([id]) => id === 3909).at(-1), [3909, 3]);

    knightWaves = { complete: true, progress: 8 };
    assert.notEqual(denied("CHIVALRY", p).disabled, true);
    loginHook({ player: p });
    assert.deepEqual(p.varbits.filter(([id]) => id === 3909).at(-1), [3909, 8]);
  } finally {
    knightWaves = null;
  }
});

test("a bypass shows the finished Knight Waves state over an unfinished activity", () => {
  knightWaves = { complete: false, progress: 0 };
  bypassHook = registerPvpMode();
  try {
    const p = player();
    loginHook({ player: p });
    assert.deepEqual(p.varbits.filter(([id]) => id === 3909), [[3909, 8]],
      "the book must reveal what the bypass allows, not the earned 0");
    p.varbits.length = 0;
    customEventHooks.get("prayer:sync-unlocks")({ player: p });
    assert.deepEqual(p.varbits.filter(([id]) => id === 3909), [[3909, 8]]);
  } finally {
    bypassHook = null;
    knightWaves = null;
  }
});
