// Run after `yarn build`: node --test tests/slayer-master-dialogue.test.cjs
// Slayer masters' talk, played by the real dialogue engine: Assignment and Talk-to's
// "I need another assignment.", the menu after a new task, cancelling, Steve's master talk and
// the equipment shop's title.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { Location } = require("../dist/game/model/Location");

let core;
let Tasks;
let State;
let nextIndex = 1900;

before(() => {
  CachePipeline.initialize();
  RegionManager.init();
  new NpcDefinitionLoader().load();
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  new ShopDefinitionLoader().load();
  require("../dist/game/model/container/shop/ShopManager").ShopManager.initialize();
  core = PluginManager.getCoreApi();
  require("../plugins/skills/Slayer.plugin").register(PluginManager.createApi("Slayer"));
  require("../plugins/npcs/NpcDialogues.plugin").register(PluginManager.createApi("NpcDialogues"));
  require("../plugins/items/SkillCapes.plugin").register(PluginManager.createApi("SkillCapes"));
  Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
  State = require("../plugins/skills/slayer/State.Slayer");
});

const ASSIGNMENT = "I need another assignment.";
const MENU = ["Got any tips for me?", "Can I cancel that task? (30 Points)", "Okay, great!"];
const GOOD_LUCK = "Good luck! Don't forget to come back when you need a new assignment.";

/** A logged-in player beside a spawned master, driven through the client's packets. */
function harness(npcId, { points = 0, at = new Location(3089, 3524, 0) } = {}) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, at);
  session.setPlayer(player);
  player.setIndex(nextIndex++);
  player.setUsername(`slayertalk${nextIndex}`);
  player.setRegistered(true);
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false);
  State.setVarbit(player, "slayer_points", points);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const npc = PluginManager.spawnNpc({ id: npcId, x: at.getX() + 1, y: at.getY(), z: at.getZ(), wanderRadius: 0 });
  const send = async (packet) => { await connection.dispatch([packet]); connection.processTurnPackets(); };
  const lines = [];
  const record = () => {
    const current = player.getDialogueManager().getCurrent();
    const text = current?.getText?.();
    if (text) lines.push(text);
  };
  return {
    player, npc, lines,
    async option(name) {
      const actions = npc.getCurrentDefinition(player).getActions();
      assert.ok(actions.includes(name), `${name} in ${actions}`);
      await send({ type: "npc_option", index: npc.getIndex(), clickType: actions.indexOf(name) + 1 });
      for (let i = 0; i < 5 && !player.getDialogueManager().isActive() && !core.MultiChatboxPrompt.getPending(player); i++) TaskManager.process();
      record();
    },
    /** Continues until a menu shows or the talk ends; returns the menu's options (or null). */
    async toMenu() {
      for (let i = 0; i < 20; i++) {
        const pending = core.MultiChatboxPrompt.getPending(player);
        if (pending) return pending.options;
        if (!player.getDialogueManager().isActive()) return null;
        const group = player.getPacketSender().getChatboxGroupId();
        await send({ type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
        record();
      }
      return null;
    },
    async choose(text) {
      const pending = core.MultiChatboxPrompt.getPending(player);
      assert.ok(pending, text);
      const index = pending.options.indexOf(text);
      assert.ok(index >= 0, `${text} in ${pending.options}`);
      await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
      record();
    },
    async talkToAssignment() {
      await this.option("Talk-to");
      for (let i = 0; i < 4; i++) {
        const options = await this.toMenu();
        if (options?.includes(ASSIGNMENT)) return this.choose(ASSIGNMENT);
        assert.ok(options, "a menu with the assignment option");
        await this.choose(options[0]);
      }
      assert.fail("no assignment option");
    },
    close() {
      player.setRegistered(false);
      PluginManager.removeNpc(npc);
      core.TaskManager.cancelTasks(player.getIndex());
    },
  };
}

const id = (name) => core.CacheDefinitions.getNpcId(name);
/** Duradel, as the slayer_master_5 multinpc shows him. */
const DURADEL = 13622;

test("Assignment: the task line, then tips, cancel (with 30 points) and okay", async () => {
  const h = harness(DURADEL, { points: 37 });
  try {
    await h.option("Assignment");
    const task = Tasks.current(h.player);
    assert.ok(task, "a task is set");
    assert.equal(h.lines.at(-1), `Your new task is to kill ${task.count} ${task.task.displayName}.`);
    assert.deepEqual(await h.toMenu(), MENU);
    await h.choose(MENU[1]);
    assert.equal(h.lines.at(-1), "Your task has been cancelled.");
    assert.equal(Tasks.current(h.player), null, "the task is gone");
    assert.equal(State.varbit(h.player, "slayer_points"), 7);
    await h.toMenu();
    assert.deepEqual(h.lines.slice(-3), ["Your task has been cancelled.", "Okay, great!", GOOD_LUCK]);
    assert.equal(h.player.getDialogueManager().isActive(), false);
  } finally { h.close(); }
});

test("below 30 points the menu has no cancel; Okay, great! ends with the master's good luck", async () => {
  const h = harness(DURADEL, { points: 7 });
  try {
    await h.option("Assignment");
    assert.deepEqual(await h.toMenu(), [MENU[0], MENU[2]]);
    await h.choose(MENU[2]);
    await h.toMenu();
    assert.deepEqual(h.lines.slice(-2), ["Okay, great!", GOOD_LUCK]);
    assert.ok(Tasks.current(h.player), "the task is kept");
  } finally { h.close(); }
});

test("Got any tips for me? gives the task's tip", async () => {
  const h = harness(DURADEL);
  try {
    await h.option("Assignment");
    await h.toMenu();
    await h.choose(MENU[0]);
    await h.toMenu();
    assert.equal(h.lines.at(-1), "Great, thanks!");
    assert.equal(h.lines.at(-3), "Got any tips for me?");
  } finally { h.close(); }
});

for (const [name, npcId, praise] of [
  ["Duradel", 13622, true],
  ["Kuradal", 13623, true],
  ["Achtryn", 13621, true],
  ["Aya", 13619, true],
  ["Konar", 8623, false],
]) {
  test(`${name}: Talk-to > "${ASSIGNMENT}" assigns a task and shows the menu`, async () => {
    const h = harness(npcId, { points: 40 });
    try {
      await h.talkToAssignment();
      const options = await h.toMenu();
      const task = Tasks.current(h.player);
      assert.ok(task, "a task is set");
      const line = h.lines.at(-1);
      assert.ok(!/\[|\b0 \./.test(line), line);
      assert.match(line, new RegExp(`\\b${task.count}\\b`));
      assert.equal(line.startsWith("Excellent, you're doing great. "), praise, line);
      assert.equal(h.lines.at(-2), ASSIGNMENT);
      assert.deepEqual(options, praise ? MENU : [MENU[0], MENU[1], "Where is that area?", MENU[2]]);
    } finally { h.close(); }
  });
}

test("Konar: her area on asking, and her own closing line", async () => {
  const h = harness(8623);
  try {
    await h.option("Assignment");
    const task = Tasks.current(h.player);
    assert.ok(task?.area, "a task with an area");
    await h.toMenu();
    await h.choose("Where is that area?");
    await h.toMenu();
    assert.deepEqual(h.lines.slice(-4), ["Where is that area?", task.area.hint, "Okay, great!", "Once the balance has been served, return to me."]);
  } finally { h.close(); }
});

test("speaking to Konar and Krystilia's first task set the varbits that unlock their NPC Contact entries", async () => {
  const h = harness(8623);
  try {
    assert.equal(State.varbit(h.player, "konar_spoken"), 0);
    await h.option("Assignment");
    assert.equal(State.varbit(h.player, "konar_spoken"), 1);
    const masters = [...require("../plugins/skills/slayer/Data.Slayer").get().masters.values()];
    const krystilia = masters.find((master) => master.names.includes("Krystilia"));
    assert.equal(State.varbit(h.player, "wilderness_master_warning"), 0);
    Tasks.assignPicked(h.player, krystilia, krystilia.tasks[0], 0, 10);
    assert.equal(State.varbit(h.player, "wilderness_master_warning"), 1);
  } finally { h.close(); }
});

test("Krystilia warns before the first Wilderness task only, not after a skip resets the streak (#8215)", async () => {
  const WARNING = /^Before I assign you anything, I want to make something clear\./;
  const h = harness(7663);
  try {
    await h.option("Assignment");
    await h.toMenu();
    assert.ok(h.lines.some((line) => WARNING.test(line)), "the first task brings the warning");
    await h.choose("Yes, I understand I must kill it in the Wilderness.");
    await h.toMenu();
    assert.ok(Tasks.current(h.player), "and a task");
    h.player.getPacketSender().sendInterfaceRemoval();
    // Turael's skip: the task goes and the Wilderness streak is 0 again (Masters.replaceTask).
    Tasks.clear(h.player);
    State.setVarbit(h.player, "slayer_wilderness_tasks_completed", 0);
    h.lines.length = 0;
    await h.option("Assignment");
    await h.toMenu();
    assert.ok(Tasks.current(h.player), "a new task");
    assert.ok(!h.lines.some((line) => WARNING.test(line)), h.lines.join(" | "));
  } finally { h.close(); }
});

test("Aya's replacement of another master's task is followed by the same menu", async () => {
  const h = harness(13619);
  try {
    const masters = [...require("../plugins/skills/slayer/Data.Slayer").get().masters.values()];
    const named = (name) => masters.find((master) => master.names.includes(name));
    const entry = named("Duradel").tasks.find((row) => !named("Aya").tasks.some((own) => own.task.id === row.task.id));
    Tasks.assignPicked(h.player, named("Duradel"), entry, 0, 10);
    await h.option("Assignment");
    assert.ok((await h.toMenu()).includes("Yes, please."));
    await h.choose("Yes, please.");
    const options = await h.toMenu();
    const task = Tasks.current(h.player);
    assert.notEqual(task.taskId, entry.task.id, "a new task");
    assert.equal(h.lines.at(-1), `Your new task is to kill ${task.count} ${task.task.displayName}.`);
    assert.deepEqual(options, [MENU[0], MENU[2]]);
  } finally { h.close(); }
});

test("Talk-to with a task held still gives the transcript's still-hunting line", async () => {
  const h = harness(DURADEL);
  try {
    await h.option("Assignment");
    h.player.getPacketSender().sendInterfaceRemoval();
    h.player.getDialogueManager().reset();
    await h.talkToAssignment();
    await h.toMenu();
    assert.match(h.lines.at(-1), /^You're still hunting /);
  } finally { h.close(); }
});

test("Steve as a Slayer master greets as the masters do; the wyvern-cave Steve keeps his own talk", async () => {
  const master = harness(id("slayer_master_steve"));
  try {
    await master.option("Talk-to");
    assert.equal(master.lines[0], "'Ello, and what are you after then?");
    await master.talkToAssignment();
    await master.toMenu();
    assert.ok(Tasks.current(master.player), "Steve assigns a task");
    assert.match(master.lines.at(-1), /^Excellent, you're doing great\. Your new task is to kill \d+ /);
  } finally { master.close(); }
  const cave = harness(6799);
  try {
    await cave.option("Talk-to");
    assert.equal(cave.lines[0], "Welcome to my private little wyvern area.");
  } finally { cave.close(); }
});

test("the equipment shop's title has no ' (shop)'", async () => {
  const h = harness(DURADEL);
  try {
    const scripts = [];
    const sender = h.player.getPacketSender();
    const original = sender.sendInterfaceScript.bind(sender);
    sender.sendInterfaceScript = (scriptId, args) => { scripts.push([scriptId, args]); return original(scriptId, args); };
    await h.option("Trade");
    const init = scripts.find(([scriptId]) => scriptId === 1074);
    assert.ok(init, "the shop opened");
    assert.equal(init[1][1], "Slayer Equipment");
  } finally { h.close(); }
});

// --- Hot Stuff (#7974): TzTok-Jad, or TzKal-Zuk after a kill, in place of a TzHaar task (rsprox 75, Mazchna;
// 198, Duradel). The test makes TzHaar the only task its master can give, and answers the Zuk kill count and the
// Combat Achievement tiers the way the Combat Achievements plugin would.

const TZHAAR = 96;
const OFFER_JAD = "Ah... Tzhaar... as you are undertaking this task alone, for an extra reward you could choose to slay TzTok-Jad instead of the TzHaar.";
const OFFER_BOTH = "Ah... Tzhaar... as you are undertaking this task alone, for an extra reward you could choose to slay TzTok-Jad or TzKal-Zuk instead of the TzHaar.";
const SWITCH_ZUK = "Switch task to TzKal-Zuk.";
const SWITCH_JAD = "Switch task to TzTok-Jad.";
const KEEP = "Keep current Tzhaar task.";
const CA_TIER_NAMES = ["easy", "medium", "hard", "elite", "master", "grandmaster"];
/** Chaeldar, Nieve, Steve, Duradel and Kuradal: the masters with a TzHaar row, as their Assignment NPCs. */
const HOT_STUFF_MASTERS = [404, 6797, 6798, 13622, 13623];
const hotStuffPlayers = new Map();
let hotStuffHooks = false;

/** Hot Stuff bought, TzHaar the only task, `zukKills` TzKal-Zuk kills and the first `tiers` Combat Achievement tiers claimed. */
function hotStuff(h, { zukKills = 0, tiers = 0 } = {}) {
  if (!hotStuffHooks) {
    hotStuffHooks = true;
    const api = PluginManager.createApi("HotStuffTest");
    api.onCustomEvent("slayer:task-available", (request) => {
      if (hotStuffPlayers.has(request.player) && request.task?.id !== TZHAAR) request.available = false;
    });
    api.onCustomEvent("combat-achievements:count", (request) => {
      const answer = hotStuffPlayers.get(request.player);
      if (answer && request.monster === "TzKal-Zuk") request.total = answer.zukKills;
    });
    api.onCustomEvent("combat-achievements:tier", (request) => {
      const answer = hotStuffPlayers.get(request.player);
      if (!answer) return;
      const index = CA_TIER_NAMES.indexOf(String(request.tier).toLowerCase());
      request.claimed = index >= 0 && index < answer.tiers;
      request.currentThresholdMet = true;
    });
  }
  hotStuffPlayers.set(h.player, { zukKills, tiers });
  State.setVarbit(h.player, "slayer_master", 3); // not the first task: Nieve's first talk
  const unlock = [...require("../plugins/skills/slayer/Data.Slayer").get().unlocks.values()].find((entry) => entry.name === "Hot Stuff");
  State.setVarp(h.player, "slayer_rewards_unlocks", 1 << unlock.bit);
}

/** What the player is sent: game messages and amount prompts. */
function sentTo(player) {
  const sent = { messages: [], prompts: [] };
  const sender = player.getPacketSender();
  const message = sender.sendMessage.bind(sender);
  sender.sendMessage = (text, ...rest) => { sent.messages.push(String(text)); return message(text, ...rest); };
  const prompt = sender.sendEnterAmountPrompt.bind(sender);
  sender.sendEnterAmountPrompt = (title, ...rest) => { sent.prompts.push(String(title)); return prompt(title, ...rest); };
  return sent;
}

const shown = (h) => h.player.getDialogueManager().getCurrent()?.getText?.();
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

test("Hot Stuff: a TzHaar task is offered as TzTok-Jad; keeping it says the task line and the menu", async () => {
  const h = harness(DURADEL, { points: 37 });
  try {
    hotStuff(h);
    await h.option("Assignment");
    const task = Tasks.current(h.player);
    assert.equal(task?.taskId, TZHAAR, "the TzHaar task is set before the offer");
    assert.equal(h.lines.at(-1), OFFER_JAD, "in place of the task line (rsprox 75)");
    assert.deepEqual(await h.toMenu(), [SWITCH_JAD, KEEP], "no TzKal-Zuk before a kill of him");
    await h.choose(KEEP);
    assert.equal(h.lines.at(-1), `Your new task is to kill ${task.count} Tzhaar.`);
    assert.deepEqual(await h.toMenu(), MENU);
    assert.equal(Tasks.current(h.player).taskId, TZHAAR);
  } finally { h.close(); }
});

test("Switch task to TzTok-Jad.: Good luck!, 1 TzTok-Jad from the same master, the menu and his tip", async () => {
  const h = harness(DURADEL, { points: 37 });
  try {
    hotStuff(h);
    State.setVarbit(h.player, "slayer_tasks_completed", 9);
    await h.option("Assignment");
    await h.toMenu();
    await h.choose(SWITCH_JAD);
    assert.equal(h.lines.at(-1), "Good luck!", "no line of the player's first (rsprox 75, 198)");
    assert.deepEqual(await h.toMenu(), MENU);
    assert.equal(h.lines.at(-1), "Your new task is to kill 1 TzTok-Jad.");
    const task = Tasks.current(h.player);
    assert.deepEqual([task.taskId, task.count, task.original, task.masterId], [97, 1, 1, 5]);
    assert.equal(State.varbit(h.player, "slayer_tasks_completed"), 9, "the streak is untouched");
    await h.choose(MENU[0]);
    await h.toMenu();
    assert.equal(h.lines.at(-2), "You must complete the entire Fight Cave, including TzTok-Jad. Beware, only those skilled in combat should attempt this and death will cancel your task.");
  } finally { h.close(); }
});

test("after a TzKal-Zuk kill all five masters with a TzHaar row offer him first; his tip is the recorded one", async () => {
  for (const npcId of HOT_STUFF_MASTERS) {
    const h = harness(npcId, { points: 37 });
    try {
      hotStuff(h, { zukKills: 1 });
      await h.option("Assignment");
      assert.equal(h.lines.at(-1), OFFER_BOTH, `npc ${npcId}`);
      assert.deepEqual(await h.toMenu(), [SWITCH_ZUK, SWITCH_JAD, KEEP], "rsprox 198's order");
      await h.choose(SWITCH_ZUK);
      assert.equal(h.lines.at(-1), "Good luck!");
      assert.deepEqual(await h.toMenu(), MENU);
      assert.equal(h.lines.at(-1), "Your new task is to kill 1 TzKal-Zuk.");
      assert.equal(Tasks.current(h.player).taskId, 105);
      if (npcId !== DURADEL) continue;
      await h.choose(MENU[0]);
      await h.toMenu();
      assert.equal(h.lines.at(-2), "You must complete the entire Inferno, including TzKal-Zuk. Beware, only those skilled in combat should attempt this and death will cancel your task.");
    } finally { h.close(); }
  }
});

test("with the Master rewards a swap asks how many, up to 2; with the Grandmaster ones up to 3; out of range keeps TzHaar", async () => {
  for (const [tiers, max] of [[5, 2], [6, 3]]) {
    const refused = harness(DURADEL, { points: 37 });
    try {
      hotStuff(refused, { tiers });
      const sent = sentTo(refused.player);
      await refused.option("Assignment");
      await refused.toMenu();
      await refused.choose(SWITCH_JAD);
      await nextTurn();
      assert.equal(refused.player.getDialogueManager().isActive(), false, "the talk ends for the prompt");
      assert.deepEqual(sent.prompts, [`How many would you like to slay? (1-${max})`]);
      refused.player.getEnteredAmountAction().execute(max + 1);
      assert.equal(sent.messages.at(-1), `You must choose an amount between 1 and ${max}.`);
      refused.player.getEnteredAmountAction().execute(0);
      assert.equal(sent.messages.at(-1), `You must choose an amount between 1 and ${max}.`);
      assert.equal(Tasks.current(refused.player).taskId, TZHAAR, "the TzHaar task is kept");
    } finally { refused.close(); }

    const taken = harness(DURADEL, { points: 37 });
    try {
      hotStuff(taken, { tiers });
      await taken.option("Assignment");
      await taken.toMenu();
      await taken.choose(SWITCH_JAD);
      await nextTurn();
      const count = taken.player.getEnteredAmountAction();
      taken.player.getHitpoints = () => 0;
      count.execute(max);
      assert.equal(Tasks.current(taken.player).taskId, TZHAAR, "a count typed as the player dies swaps nothing");
      delete taken.player.getHitpoints;
      count.execute(max);
      assert.equal(shown(taken), "Good luck!", "the talk goes on after the count");
      assert.deepEqual(await taken.toMenu(), MENU);
      assert.equal(taken.lines.at(-1), `Your new task is to kill ${max} TzTok-Jad.`);
      const task = Tasks.current(taken.player);
      assert.deepEqual([task.taskId, task.count, task.original], [97, max, max]);
    } finally { taken.close(); }
  }
});

test("Talk-to's assignment offers it too, without the praise", async () => {
  const h = harness(DURADEL, { points: 40 });
  try {
    hotStuff(h);
    await h.talkToAssignment();
    assert.deepEqual(await h.toMenu(), [SWITCH_JAD, KEEP]);
    assert.equal(h.lines.at(-1), OFFER_JAD);
    assert.equal(h.lines.at(-2), ASSIGNMENT);
  } finally { h.close(); }
});

test("Aya replaces a Krystilia task even on a monster she assigns, with the captured lines (#8216)", async () => {
  const h = harness(13619);
  try {
    const masters = [...require("../plugins/skills/slayer/Data.Slayer").get().masters.values()];
    const named = (name) => masters.find((master) => master.names.includes(name));
    const skeletons = named("Krystilia").tasks.find((row) => row.task.displayName === "Skeletons");
    assert.ok(named("Aya").tasks.some((own) => own.task.id === skeletons.task.id), "skeletons are on Aya's own list");
    Tasks.assignPicked(h.player, named("Krystilia"), skeletons, 0, 85);
    State.setVarbit(h.player, "slayer_tasks_completed", 192);
    await h.option("Assignment");
    assert.deepEqual(await h.toMenu(), ["Yes, please.", "No, thanks."]);
    // User capture (rev 243), Aya on Krystilia's 85 skeletons:
    assert.deepEqual(h.lines, [
      "You're still hunting skeletons in the Wilderness on assignment from Krystilia, with 85 to go.",
      "Slaying in the Wilderness is hard - I could give you a new assignment, if you'd like.",
      "If I replace your assignment, you will reset your current Wilderness task streak of 0. Is that okay? It won't affect your standard task streak of 192.",
    ]);
    await h.choose("Yes, please.");
    await h.toMenu();
    const task = Tasks.current(h.player);
    assert.equal(task.masterId, named("Aya").id, "Aya's own task now");
    assert.equal(h.lines.at(-1), `Your new task is to kill ${task.count} ${task.task.displayName}.`);
    assert.equal(State.varbit(h.player, "slayer_tasks_completed"), 192, "the standard streak stays");
  } finally { h.close(); }
});

const CAPE_LINE = "Your cape attests that you are experienced enough to be taught by me. I will overlook your lack of experience in combat.";
const TRADE_OPTION = "Have you any rewards for me, or anything to trade?";
const DIFFICULTY_OPTION = "Let's talk about the difficulty of my assignments.";

function wearCape(h) {
  const skills = h.player.getSkillManager();
  for (const skill of core.Skill.values()) {
    const level = skill === core.Skill.SLAYER ? 99 : 1;
    skills.setMaxLevels(skill, level, false);
    skills.setCurrentLevels(skill, level, false);
  }
  const capeId = core.CacheDefinitions.getObjId("skillcape_slayer");
  assert.ok(capeId != null, "the Slayer cape resolves");
  h.player.getEquipment().set(core.Equipment.CAPE_SLOT, new core.Item(capeId, 1));
}

for (const [name, npcId, tail, capeLine] of [
  ["Duradel", DURADEL, ["Can you sell me a Slayer Skillcape?", "Er... Nothing..."]],
  ["Chaeldar", 404, ["Er... Nothing..."]],
  ["Konar quo Maten", 8623, ["I'd rather not."], "Your cape attests that you are experienced enough to serve the balance. I will disregard your lack of experience in combat."],
  ["Vannaka", 403, ["Er... Nothing..."]],
]) {
  test(`a worn Slayer cape plays the bypass line, then the standard menu (Transcript:${name})`, async () => {
    const h = harness(npcId);
    try {
      wearCape(h);
      await h.option("Talk-to");
      assert.equal(h.lines[0], capeLine ?? CAPE_LINE, `${name} cape line first`);
      assert.deepEqual(await h.toMenu(), [ASSIGNMENT, TRADE_OPTION, DIFFICULTY_OPTION, ...tail], `${name} standard menu`);
      await h.choose(ASSIGNMENT);
      await h.toMenu();
      assert.ok(Tasks.current(h.player), "the cape bypasses the combat requirement and a task is set");
    } finally { h.close(); }
  });
}
