// Run after `yarn build`: node --test tests/fremennik-trials-completion.test.cjs
//
// The Fremennik Trials: the start, Brundt's acceptance, the scroll, the Fremennik name and
// Rellekka's distrustful stall keepers, as the rsprox captures show them (local 1002236 rev 242
// t3091-3184 and t10284-10338; local 1001646 rev 241 t1538-1551, t3494-3539). Real Player,
// session and connection, the real plugins, cache and dialogue data; ticks run as World.process does.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const LONGHALL = [2659, 3669, 0];
const BRUNDT = 9263; // viking_brundt (3926) as the longhall resolves it: viking_brundt_child
const START_HOOK = "quest:the-fremennik-trials:start";
const TRIALS = "quest.fremennik_trials.trials";
const NAME = "quest.fremennik_trials.name";
const ALL_PASSED = [0, 1, 2, 3, 4, 5, 6].reduce((bits, index) => bits | (2 << (index * 3)), 0);
const SCROLL = 153;
const PREFIXES = ["Bal", "Bar", "Dal", "Dar", "Den", "Dok", "Jar", "Jik", "Lar", "Rak", "Ral", "Ril", "Sig", "Tal", "Thor", "Ton"];
const SUFFIXES = ["dar", "dor", "dur", "kal", "kar", "kir", "kur", "lah", "lak", "lim", "lor", "rak", "tin", "ton", "tor", "vald"];
const FISH_STALL = { id: 4277, text: "The fishmonger is staring at you suspiciously. You cannot steal from<br>his stall while he distrusts you." };

let core;
let next = 7700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(LONGHALL[0], LONGHALL[1]);
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "fremennik_trials");

function actor(t, { stage = 0, trials = 0 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("brundt" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...LONGHALL));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  connection.sendPlayerBootstrap();
  const f = { player, connection, tick: 0, calls: [], messages: [] };
  record(f);
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  if (stage) quest().setStage(player, stage);
  player.setAttribute(TRIALS, trials);
  tick(f);
  f.messages.length = 0;
  f.calls.length = 0;
  return f;
}

const RECORDED = /^(sendInterface|sendString|sendJingle|sendItemOnInterfaces)$/;
function record(f) {
  const sender = f.player.getPacketSender();
  const proto = Object.getPrototypeOf(sender);
  let depth = 0;
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (!RECORDED.test(name) || typeof proto[name] !== "function") continue;
    const original = proto[name];
    sender[name] = function (...args) {
      if (depth === 0) f.calls.push({ tick: f.tick, name, args });
      depth++;
      try { return original.apply(this, args); } finally { depth--; }
    };
  }
  const send = f.player.sendMessage.bind(f.player);
  f.player.sendMessage = (text, ...rest) => {
    f.messages.push(text);
    return send(text, ...rest);
  };
}

function tick(f) {
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };

function shown(f) {
  const menu = MultiChatboxPrompt.getPending(f.player);
  if (menu) return { who: "menu", title: menu.title, options: menu.options };
  const current = f.player.getDialogueManager().getCurrent?.();
  if (!current || typeof current.getText !== "function") return null;
  return { who: current.constructor.name, text: current.getText() };
}

async function continueLine(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
  tick(f);
}

/** Every line Brundt's talk shows, continued to its end. */
async function talkToBrundt(f) {
  PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npcId: BRUNDT });
  tick(f);
  const lines = [];
  for (let i = 0; i < 30; i++) {
    const now = shown(f);
    if (!now || now.who === "menu") break;
    lines.push(now.text);
    await continueLine(f);
  }
  return lines;
}

// QuestRuntime.questLink: the start link follows the chatbox background, 0ab0ff on a transparent one
// (chatbox_transparency 4608 = 1; rsprox_transcripts/227/01718.txt:148452), not a literal 081190.
test("the start message's quest link is 0ab0ff on a transparent chatbox", (t) => {
  const f = actor(t);
  f.player.getPacketSender().sendVarbit(4608, 1);
  PM.emitCustomEvent("npc-dialogue:hook", { player: f.player, npcId: BRUNDT, hook: START_HOOK, step: { hook: START_HOOK }, playing: { page: "The Fremennik Trials" }, startedOn: f.player.getLocation().clone() });
  assert.deepEqual(f.messages, ["You've started a new quest: <col=0ab0ff>The Fremennik Trials</col>"]);
});

test("Yes. to Brundt starts the quest with live's game message (1002236 t3169)", (t) => {
  const f = actor(t);
  PM.emitCustomEvent("npc-dialogue:hook", { player: f.player, npcId: BRUNDT, hook: START_HOOK, step: { hook: START_HOOK }, playing: { page: "The Fremennik Trials" }, startedOn: f.player.getLocation().clone() });
  assert.equal(quest().getStage(f.player), 1);
  assert.deepEqual(f.messages, ["You've started a new quest: <col=081190>The Fremennik Trials</col>"]);
  PM.emitCustomEvent("npc-dialogue:hook", { player: f.player, npcId: BRUNDT, hook: START_HOOK, step: { hook: START_HOOK }, playing: { page: "The Fremennik Trials" }, startedOn: f.player.getLocation().clone() });
  assert.equal(f.messages.length, 1, "once");
});

test("Brundt's first talk opens with 'Greetings outerlander!' before his menu (1002236 t3093)", (t) => {
  const f = actor(t);
  PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npcId: BRUNDT });
  tick(f);
  assert.equal(shown(f)?.text, "Greetings outerlander!");
});

test("With fewer than seven votes Brundt counts them and reminds the player; nothing completes", async (t) => {
  const f = actor(t, { stage: 4, trials: (2 << 0) | (2 << 3) | (2 << 6) });
  const lines = await talkToBrundt(f);
  assert.equal(lines[0], "Greetings again outerlander! How goes your attempts to gain votes with the council of elders?");
  assert.ok(lines.includes("I only have 3 votes so far."), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.startsWith("Remember: You need to get at least seven council votes")));
  assert.equal(quest().isComplete(f.player), false);
});

test("Seven votes: Brundt accepts the player, the scroll shows live's helm and lines, no blade (1002236 t10284-10305)", async (t) => {
  const f = actor(t, { stage: 7, trials: ALL_PASSED });
  const lines = await talkToBrundt(f);
  assert.deepEqual(lines.slice(0, 4), [
    "Greetings again outerlander! How goes your attempts to gain votes with the council of elders?",
    "I have seven members of the council prepared to vote in my favour now!",
    "I know outerlander, for I have been closely monitoring your progress so far!",
    "Then let us put the formality aside, and let me personally welcome you into the Fremennik! May you bring us honour!",
  ]);
  assert.ok(!lines.some((line) => line.startsWith("Remember:")), "the reminder belongs to the unfinished count");
  assert.equal(quest().isComplete(f.player), true);
  assert.ok(f.messages.includes("Congratulations, you've completed a quest: <col=081190>The Fremennik Trials</col>"));
  ticks(f, 3);
  assert.ok(f.calls.some((call) => call.name === "sendJingle" && call.args[0] === 153), "quest complete 2");
  assert.ok(f.calls.some((call) => call.name === "sendInterface" && call.args[0] === SCROLL));
  const model = f.calls.find((call) => call.name === "sendItemOnInterfaces" && call.args[0] >>> 16 === SCROLL);
  assert.equal(model?.args[1], core.ItemIdentifiers.FREMENNIK_HELM);
  const text = (child) => f.calls.filter((call) => call.name === "sendString" && call.args[1] === ((SCROLL << 16) | child)).at(-1)?.args[0];
  assert.deepEqual([9, 10, 11, 12, 13, 14].map(text), [
    "3 Quest Points", "2,800 XP each in Strength,", "Defence, Attack, Hitpoints,",
    "Fishing, Thieving, Agility,", "Crafting, Fletching &", "Woodcutting",
  ]);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.FREMENNIK_BLADE), 0, "live gives no item");
});

test("Brundt names the player once the scroll is closed; the name is saved and in the journal (1002236 t10313-10314)", async (t) => {
  const f = actor(t, { stage: 7, trials: ALL_PASSED });
  await talkToBrundt(f);
  ticks(f, 3);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  ticks(f, 5);
  assert.equal(shown(f), null, "Brundt waits for the scroll");
  await f.connection.dispatch([{ type: "interface_close" }]);
  ticks(f, 2);
  const index = Number(f.player.getAttribute(NAME));
  assert.ok(index >= 1 && index <= 256);
  const name = PREFIXES[Math.floor((index - 1) / 16)] + SUFFIXES[(index - 1) % 16];
  assert.equal(shown(f)?.text,
    `From this day onward, you are outerlander no more! In honour of your acceptance into the Fremennik You gain a new name to be known as. You will now be called ${name}.`);
  const request = { player: f.player, name: null };
  PM.emitCustomEvent("fremennik-trials:name", request);
  assert.equal(request.name, name);
  const journal = quest().buildJournal(f.player, quest());
  assert.deepEqual(journal.slice(-2), ["<col=000080>They also gave me a new name:</col>", `<col=800000>${name}</col>`]);
  assert.equal(journal[journal.indexOf("<col=ff0000>QUEST COMPLETE!</col>") - 8], "<str>I made my way to the far north of Kandarin and found the</str>");
});

test("a completion without the scroll (a quest pack) rolls the name but opens no Brundt dialogue", (t) => {
  const f = actor(t);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  tick(f);
  assert.equal(quest().complete(f.player, { scroll: false, announce: false }), true);
  ticks(f, 6);
  assert.equal(shown(f), null, "no naming dialogue in Lumbridge");
  const index = Number(f.player.getAttribute(NAME));
  assert.ok(index >= 1 && index <= 256, "the name is still rolled");
});

test("[Fremennik name] lines speak the saved name; before the quest nobody has one", (t) => {
  const outerlander = actor(t, { stage: 3 });
  const request = { player: outerlander.player, name: null };
  PM.emitCustomEvent("fremennik-trials:name", request);
  assert.equal(request.name, null);
  const done = actor(t, { stage: 8, trials: ALL_PASSED });
  done.player.setAttribute(NAME, 16 * 14 + 16); // Thor + vald
  const text = "Hey! It's [Fremennik name]! Let me buy you a drink!";
  const line = { player: done.player, npcId: core.NpcIdentifiers.MANNI_THE_REVELLER, text, step: { npc: text }, playing: { page: "Manni the Reveller" }, startedOn: done.player.getLocation().clone() };
  PM.emitCustomEvent("npc-dialogue:line", line);
  assert.equal(line.text, "Hey! It's Thorvald! Let me buy you a drink!");
  const old = actor(t, { stage: 8, trials: ALL_PASSED });
  const rolled = { player: old.player, name: null };
  PM.emitCustomEvent("fremennik-trials:name", rolled);
  assert.match(rolled.name, new RegExp(`^(${PREFIXES.join("|")})(${SUFFIXES.join("|")})$`), "a save from before names gets one");
  assert.ok(Number(old.player.getAttribute(NAME)) >= 1);
});

test("Rellekka's fishmonger refuses outerlanders with live's message box, then trusts a Fremennik (1001646 t1538)", (t) => {
  const f = actor(t, { stage: 3 });
  const object = { getId: () => FISH_STALL.id };
  const access = { player: f.player, object, name: "Fish stall", refused: false };
  PM.emitCustomEvent("thieving:stall-access", access);
  assert.equal(access.refused, true);
  assert.equal(shown(f)?.text, FISH_STALL.text);
  const done = actor(t, { stage: 8, trials: ALL_PASSED });
  const trusted = { player: done.player, object, name: "Fish stall", refused: false };
  PM.emitCustomEvent("thieving:stall-access", trusted);
  assert.equal(trusted.refused, false);
  const elsewhere = { player: f.player, object: { getId: () => core.ObjectIdentifiers.FISH_STALL + 1000 }, name: "Fish stall", refused: false };
  PM.emitCustomEvent("thieving:stall-access", elsewhere);
  assert.equal(elsewhere.refused, false, "other fish stalls are not Rellekka's");
});

test("Royal Trouble's [dear/[Fremennik name]] is left to Royal Trouble, which speaks the saved name", (t) => {
  const done = actor(t, { stage: 8, trials: ALL_PASSED });
  done.player.setAttribute(NAME, 16 * 14 + 16); // Thorvald
  // Prince Brand's line in Royal Trouble's record.
  const text = "I hear you made peace between our kingdom and Etceteria once more. Well done, [dear/[Fremennik name]].";
  const line = { player: done.player, npcId: core.NpcIdentifiers.PRINCE_BRAND, text, step: { npc: text }, playing: { page: "Royal Trouble" }, startedOn: done.player.getLocation().clone() };
  PM.emitCustomEvent("npc-dialogue:line", line);
  assert.equal(line.text, "I hear you made peace between our kingdom and Etceteria once more. Well done, Thorvald.");
});

test("On Sigmund's chain, Brundt's 'Ask about becoming a Fremennik' is his vote count", (t) => {
  const f = actor(t, { stage: 2, trials: (1 << (2 * 3)) | (2 << 0) });
  f.player.setAttribute("quest.fremennik_trials.merchant_chain", 1);
  PM.emitCustomEvent("npc-dialogue:choice", { player: f.player, npcId: BRUNDT, option: "Ask about becoming a Fremennik", playing: { page: "The Fremennik Trials" }, startedOn: f.player.getLocation().clone() });
  ticks(f, 2);
  assert.equal(shown(f)?.text, "Greetings again outerlander! How goes your attempts to gain votes with the council of elders?");
});

test("after the quest every Rellekka townsperson plays their own page's after-quest talk (rsprox 1002313 t7650-t8337)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  const variant = (npcId) => PM.emitNpcDialogueVariant({ player: f.player, npcId });
  const cases = [
    [3917, "Eldgrim", "after-the-fremennik-trials"],
    [3932, "Thora the Barkeep", "after-the-fremennik-trials"],
    [8402, "Askeladden", "after-completing-the-fremennik-trials-rellekka"],
    [3924, "Sigli the Huntsman", "after-the-fremennik-trials"],
    [3946, "Inga", "after-the-fremennik-trials"],
    [3935, "Skulgrimen", "after-the-fremennik-trials"],
    [3896, "Thorvald the Warrior", "after-the-fremennik-trials"],
    [3894, "Sigmund The Merchant", "after-the-fremennik-trials"],
    [9270, "Haskell", "after-the-fremennik-trials-but-before-the-fremennik-exiles"],
    [3937, "Agnar", "after-the-fremennik-trials"],
    [3933, "Yrsa", "after-the-fremennik-trials"],
    [3895, "Peer the Seer", "standard-dialogue-after-the-fremennik-trials-without-a-skeletal-piece"],
    [3925, "Swensen the Navigator", "after-the-fremennik-trials"],
    [3920, "Manni the Reveller", "after-the-fremennik-trials"],
    [813, "Longhall Bouncer", "after-completing-the-bard-s-trial"],
    [5937, "Jarvald", "standard-dialogue-after-the-fremennik-trials-rellekka"],
  ];
  for (const [npcId, page, name] of cases) assert.deepEqual(variant(npcId), { page, variant: name }, page);
  // Before completion the trial talks still answer: Thorvald's vote line, not his after-quest page.
  const during = actor(t, { stage: 7, trials: ALL_PASSED });
  assert.notDeepEqual(PM.emitNpcDialogueVariant({ player: during.player, npcId: 3896 }),
    { page: "Thorvald the Warrior", variant: "after-the-fremennik-trials" });
});

test("the running journal is live's, line for line (rsprox 1002313 t93, t1977, t7192)", async (t) => {
  const T = { REVELLER: 0, BARD: 1, MERCHANT: 2, NAVIGATOR: 3, SEER: 4, WARRIOR: 5, HUNTER: 6 };
  const bits = (states) => Object.entries(states).reduce((sum, [trial, state]) => sum | (state << (T[trial] * 3)), 0);
  const plain = (lines) => lines.map((line) => line.replace(/<col=[0-9a-f]+>/g, ""));
  const START = [
    "<str>I spoke to Brundt the Fremennik chieftain, and he told me <str>that",
    "<str>I could join their tribe if I could pass some trials <str>and get",
    "<str>seven of the twelve council members votes.",
  ];
  // t93: no votes; the Hunter, the Reveller and the Bard started, nothing made yet.
  const early = actor(t, { stage: 1, trials: bits({ HUNTER: 1, REVELLER: 1, BARD: 1 }) });
  assert.deepEqual(plain(quest().buildJournal(early.player, quest())), [...START,
    "I don't have any votes yet", "I should try and find some of the council members",
    "", "", "", "",
    "The Hunter will vote for me if I can pass his trial.", "I need to track and defeat a creature called the Draugen",
    "", "",
    "The Reveller will vote for me if I can pass his trial", "I have to defeat him in a drinking contest somehow!",
    "The Bard will vote for me if I can pass his trial", "I must make myself a lyre and play it in the longhall",
    "First I need to get some wood from a special musical tree", "Next I need to get some Golden Wool from a local troll",
    "Finally I need to get the Lake Spirit to enchant my lyre", ""]);
  // t1977: three votes.
  const three = actor(t, { stage: 4, trials: bits({ HUNTER: 2, REVELLER: 2, BARD: 2 }) });
  assert.deepEqual(plain(quest().buildJournal(three.player, quest())), [...START,
    "I have three votes so far", "", "", "", "",
    "<str>I now have the Hunter's vote at the council.", "", "",
    "<str>I now have the Reveller's vote at the council", "<str>I now have the Bard's vote at the council."]);
  // t7192: six votes, the Seer's trial running.
  const six = actor(t, { stage: 7, trials: bits({ NAVIGATOR: 2, MERCHANT: 2, HUNTER: 2, SEER: 1, WARRIOR: 2, REVELLER: 2, BARD: 2 }) });
  assert.deepEqual(plain(quest().buildJournal(six.player, quest())), [...START,
    "I have six votes so far", "<str>I now have the Navigator's vote at the council.", "", "",
    "<str>I now have the Merchant's vote at the council.", "<str>I now have the Hunter's vote at the council.",
    "The Seer will vote for me if I can pass his trial", "I have to get from one side of his house to the other",
    "<str>I now have the Warrior's vote at the council", "<str>I now have the Reveller's vote at the council",
    "<str>I now have the Bard's vote at the council."]);
});

test("the reward's level-ups wait until Brundt's naming line is continued (rsprox 1002313 t7538 -> t7546)", async (t) => {
  const f = actor(t, { stage: 7, trials: ALL_PASSED });
  const skills = f.player.getSkillManager();
  // One XP short of level 58 Fishing (live: 57 -> 58 from the reward).
  skills.setExperience(core.Skill.FISHING, 224466 - 1);
  skills.setCurrentLevel(core.Skill.FISHING, 57, true);
  skills.setMaxLevel(core.Skill.FISHING, 57, true);
  const advanced = () => f.messages.filter((message) => message.startsWith("Congratulations, you've just advanced your Fishing level"));
  await talkToBrundt(f);
  ticks(f, 4);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  assert.deepEqual(advanced(), [], "nothing while the scroll is open");
  await f.connection.dispatch([{ type: "interface_close" }]);
  ticks(f, 3);
  assert.match(shown(f)?.text ?? "", /^From this day onward/);
  assert.deepEqual(advanced(), [], "nothing while Brundt names the player");
  await continueLine(f);
  ticks(f, 2);
  assert.equal(advanced().length, 1, "announced once the naming line is continued");
});

test("Jarvald's 'Fremennik name is also Jarvald' branch follows the saved name", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  const ask = () => PM.emitNpcDialogueCondition({ player: f.player, npcId: 5937, text: "If the player's Fremennik name is also Jarvald:", step: { type: "condition" }, playing: { page: "Jarvald" }, startedOn: f.player.getLocation().clone() });
  f.player.setAttribute(NAME, PREFIXES.indexOf("Bar") * 16 + SUFFIXES.indexOf("kar") + 1);
  assert.equal(ask(), false);
  f.player.setAttribute(NAME, PREFIXES.indexOf("Jar") * 16 + SUFFIXES.indexOf("vald") + 1);
  assert.equal(ask(), true);
});

/** Plays a talk to its end, picking `picks` in order at each menu; returns the lines shown. */
async function playTalk(f, npcId, picks = []) {
  PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npcId });
  tick(f);
  const lines = [];
  for (let i = 0; i < 40; i++) {
    const now = shown(f);
    if (!now) break;
    if (now.who === "menu") {
      const pick = picks.shift();
      const index = now.options.indexOf(pick);
      assert.ok(index >= 0, `"${pick}" in ${JSON.stringify(now.options)}`);
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }]);
      tick(f);
      continue;
    }
    lines.push(now.text);
    await continueLine(f);
  }
  return lines;
}

test("after the quest Lalli sells a fleece for 1,000 coins and Askeladden gives a new pet rock (their pages)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  f.player.getInventory().adds(core.ItemIdentifiers.COINS, 1500);
  const lalli = await playTalk(f, 803, ["Pay"]);
  assert.ok(lalli.includes("Is that all? Here you go!"), JSON.stringify(lalli));
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 500);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.GOLDEN_FLEECE), 1);
  const poor = await playTalk(f, 803, ["Pay"]);
  assert.ok(poor.includes("I don't have that much cash on me..."), JSON.stringify(poor));
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.GOLDEN_FLEECE), 1);
  await playTalk(f, 8402, ["Ask for a new pet rock"]);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.PET_ROCK), 1);
});

test("while the quest runs Bjorn and Agnar give their 'not a council member' talk (rsprox 1002313 t701, t2390)", async (t) => {
  const f = actor(t, { stage: 1, trials: 0 });
  const variant = (npcId) => PM.emitNpcDialogueVariant({ player: f.player, npcId });
  assert.deepEqual(variant(3916), { page: "The Fremennik Trials", variant: "the-non-council-members-bjorn" });
  assert.deepEqual(variant(3937), { page: "The Fremennik Trials", variant: "the-non-council-members-agnar" });
  const agnar = await playTalk(f, 3937);
  assert.deepEqual(agnar.slice(0, 4), ["Hello. Are you a council member?", "Could be. Who wants to know?", "Er... I do.",
    "Well, yes I am. Why do you want to find a council member?"]);
  // Before the quest: his own page.
  const before = actor(t, { stage: 0 });
  assert.equal(PM.emitNpcDialogueVariant({ player: before.player, npcId: 3937 }), null);
});

test("Brundt with no votes yet: no 'Remember:' line (rsprox 1002313 t692)", async (t) => {
  const f = actor(t, { stage: 1, trials: 0 });
  const lines = await talkToBrundt(f);
  assert.ok(lines.includes("I don't have any votes yet."), JSON.stringify(lines));
  assert.ok(lines.includes("Go and speak to the twelve members of the council of elders who live in this village. I am sure at least a few will be prepared to vote for you."));
  assert.ok(!lines.some((line) => line.startsWith("Remember:")), JSON.stringify(lines));
});

test("after the quest Yrsa's 'change my shoes' opens the makeover on shoes (rsprox 1002313 t8292)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  await playTalk(f, 3933, ["I'd like to change my shoes"]);
  assert.equal(f.player.getInterfaceId(), 516);
  assert.equal(f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId("makeover_interface_type")), 6);
});

test("after the quest, before the Exiles: Brundt's two options, and no quest yet (rsprox 1002313 t7551-t7563)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  f.player.setAttribute(NAME, PREFIXES.indexOf("Bar") * 16 + SUFFIXES.indexOf("kar") + 1);
  PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npcId: BRUNDT });
  tick(f);
  assert.deepEqual(shown(f).options, ["Ask for a quest.", "Ask about anything else."]);
  const lines = await playTalk(f, BRUNDT, ["Ask for a quest."]);
  assert.deepEqual(lines, ["Do you have any quests?",
    "Not at the moment Barkar. Rest assured, should your services to the Fremennik be required, I will call upon you.",
    "You do not meet all of the requirements to start The Fremennik Exiles quest."]);
});

test("Lalli's fleece with a full inventory goes to the floor, the coins paid (item loss)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  const inv = f.player.getInventory();
  inv.adds(core.ItemIdentifiers.COINS, 1500);
  while (inv.getFreeSlots() > 0) inv.adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  await playTalk(f, 803, ["Pay"]);
  assert.equal(inv.getAmount(core.ItemIdentifiers.COINS), 500);
  assert.equal(inv.getAmount(core.ItemIdentifiers.GOLDEN_FLEECE), 0);
  const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  assert.ok(ItemOnGroundManager.getGroundItem(f.player.getUsername(), core.ItemIdentifiers.GOLDEN_FLEECE, f.player.getLocation(), null),
    "the fleece is on the floor");
});

test("Brundt's hello menu has no Charos rename option (rsprox 1002313 t7563); Mord's refusal is a message box (t8001)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npcId: BRUNDT });
  tick(f);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 2 }]);
  tick(f);
  for (let i = 0; i < 4 && shown(f)?.who !== "menu"; i++) await continueLine(f);
  assert.deepEqual(shown(f).options, ["I just came to say hello.", "Do you have any quests?", "Nice hat!", "Can I hear the history of your people?"]);
  const g = actor(t, { stage: 8, trials: ALL_PASSED });
  PM.emitCustomEvent("npc-dialogue:start", { player: g.player, npcId: core.CacheDefinitions.getNpcId("fris_r_ferryman_rellekka"),
    variant: { page: "Mord Gunnars", variant: "travelling-to-jatizso-before-the-fremennik-isles" }, exact: true });
  tick(g);
  assert.deepEqual(shown(g), { who: "StatementDialogue", text: "You'll have to get to know Mord a little better before you can travel with him." });
});

test("Askeladden on Waterbirth buys kegs for 700 each and trades parts for lobsters (Transcript:Askeladden)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  f.player.setLocation(new core.Location(2525, 3740, 0));
  const inv = f.player.getInventory();
  inv.adds(core.ItemIdentifiers.KEG_OF_BEER, 1).adds(core.ItemIdentifiers.KEG_OF_BEER, 1);
  const lines = await playTalk(f, 8402, ["Ask what Askeladden is doing here", "YES", "Sell all Kegs"]);
  assert.ok(lines.some((line) => line.startsWith("Wanna sell me kegs of beer for 700 gold coins each")), JSON.stringify(lines));
  assert.equal(inv.getAmount(core.ItemIdentifiers.KEG_OF_BEER), 0);
  assert.equal(inv.getAmount(core.ItemIdentifiers.COINS), 1400);
  inv.adds(core.ItemIdentifiers.DAGANNOTH_HIDE, 1).adds(core.ItemIdentifiers.SKULL_PIECE, 1);
  await playTalk(f, 8402, ["Ask what Askeladden is doing here", "YES", "Trade all parts"]);
  assert.equal(inv.getAmount(core.ItemIdentifiers.DAGANNOTH_HIDE) + inv.getAmount(core.ItemIdentifiers.SKULL_PIECE), 0);
  assert.equal(inv.getAmount(core.ItemIdentifiers.LOBSTER), 2);
});

test("after Dragon Slayer II Torfinn plays his after-DS2 talk (review of #6942)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "dragon_slayer_ii")?.complete?.(f.player, { scroll: false, experience: false });
  assert.deepEqual(PM.emitNpcDialogueVariant({ player: f.player, npcId: 8131 }), { page: "Torfinn", variant: "after-dragon-slayer-ii-rellekka" });
});

test("Askeladden refuses noted parts, and keeps kegs the coin stack can't pay for (review of #6942)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  f.player.setLocation(new core.Location(2525, 3740, 0));
  const inv = f.player.getInventory();
  const NOTED_HIDE = core.ItemIdentifiers.DAGANNOTH_HIDE + 1;
  inv.adds(NOTED_HIDE, 50);
  const lines = await playTalk(f, 8402, ["Ask what Askeladden is doing here"]);
  assert.equal(inv.getAmount(NOTED_HIDE), 50, JSON.stringify(lines));
  assert.equal(inv.getAmount(core.ItemIdentifiers.LOBSTER), 0);
  const g = actor(t, { stage: 8, trials: ALL_PASSED });
  g.player.setLocation(new core.Location(2525, 3740, 0));
  const ginv = g.player.getInventory();
  ginv.adds(core.ItemIdentifiers.COINS, 2147483000).adds(core.ItemIdentifiers.KEG_OF_BEER, 1).adds(core.ItemIdentifiers.KEG_OF_BEER, 1);
  await playTalk(g, 8402, ["Ask what Askeladden is doing here", "YES", "Sell all Kegs"]);
  assert.equal(ginv.getAmount(core.ItemIdentifiers.KEG_OF_BEER), 2, "no keg sold for coins that would not arrive");
  assert.equal(ginv.getAmount(core.ItemIdentifiers.COINS), 2147483000);
});

test("Torfinn after Dragon Slayer II answers by what he holds (review of #6942)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  const ask = (text) => PM.emitNpcDialogueCondition({ player: f.player, npcId: 8131, text, step: { type: "condition" }, playing: { page: "Torfinn" }, startedOn: f.player.getLocation().clone() });
  assert.equal(ask("If the player has items in Torfinn's collection:"), false);
  assert.equal(ask("If the player does not have items in Torfinn's collection:"), true);
});

test("after Dragon Slayer II Torfinn's 'Yes please.' sails to Ungael (review of #6942)", async (t) => {
  const f = actor(t, { stage: 8, trials: ALL_PASSED });
  f.player.setLocation(new core.Location(2640, 3696, 0));
  QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "dragon_slayer_ii")?.complete?.(f.player, { scroll: false, experience: false });
  await playTalk(f, 8131, ["Yes please."]);
  for (let i = 0; i < 14; i++) tick(f);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [2277, 4034, 0]);
});

test("mid-quest, Jarvald's 'What Jarvald is doing.' goes on into his own page's talk (review of #6942)", async (t) => {
  const f = actor(t, { stage: 1, trials: 0 });
  f.player.setLocation(new core.Location(2620, 3686, 0));
  const lines = await playTalk(f, 5937, ["What Jarvald is doing.", "Ok, 'bye."]);
  assert.ok(lines.includes("So what are you doing here?"), JSON.stringify(lines));
});
