// Run after `yarn build`: node --test tests/achievement-diaries.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Diaries = require("../plugins/achievements/AchievementDiaries.plugin");
const Data = require("../plugins/achievements/diaries/Data.AchievementDiaries");
const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
const Journal = require("../plugins/achievements/diaries/Journal.AchievementDiaries");
const Rewards = require("../plugins/achievements/diaries/Rewards.AchievementDiaries");
const Lamps = require("../plugins/achievements/diaries/Lamps.AchievementDiaries");
const KourendDiary = require("../plugins/achievements/diaries/KourendKebosDiary.AchievementDiaries");
const CAPTURED = require("./fixtures/achievement-diary-journals.json").journals;

const tasks = [];
const xpRewards = [];
const saveEvents = [];
const tierCompleteEvents = [];
const acceptedTasks = [];
const customHandlers = new Map();
const SKILLS = ["Attack", "Smithing"].map((name) => ({ getName: () => name }));
Diaries.register(new Proxy({
  core: {
    Skill: { values: () => SKILLS },
    Task: require("../dist/game/task/Task").Task,
    DialogueChainBuilder: require("../dist/game/model/dialogues/builders/DialogueChainBuilder").DialogueChainBuilder,
    StatementDialogue: require("../dist/game/model/dialogues/entries/impl/StatementDialogue").StatementDialogue,
    EndDialogue: require("../dist/game/model/dialogues/entries/impl/EndDialogue").EndDialogue,
    PlayerRights: require("../dist/game/model/rights/PlayerRights").PlayerRights,
    Bank: require("../dist/game/model/container/impl/Bank").Bank,
  },
  getTaskManager: () => ({ submit: (task) => { task.setRunning(true); tasks.push(task); } }),
  emitCustomEvent: (name, request) => {
    if (name === "xpreward:open") xpRewards.push(request);
    if (name === "persistence:save") saveEvents.push(request);
    if (name === "diary:tier-complete") tierCompleteEvents.push(request);
    for (const handler of customHandlers.get(name) ?? []) handler(request);
  },
  onCustomEvent: (name, handler) => {
    const handlers = customHandlers.get(name) ?? [];
    handlers.push(handler);
    customHandlers.set(name, handlers);
  },
  persistAttribute: (...args) => PlayerSave.persistAttribute(...args),
}, { get: (target, key) => target[key] ?? (() => {}) }));
customHandlers.set("diary:task-completed", [event => acceptedTasks.push(event)]);

const dialogues = [];
let deferDialogue = false;
let activeDialogue = false;
QuestRuntime.startDialogue = (_api, _player, _context, steps) => {
  dialogues.push(steps);
  if (!deferDialogue) for (const step of steps) if (step.stopOnFalse) step.exec?.();
};

function createPlayer({ freeSlots = 28, levels = {} } = {}) {
  const log = [];
  const attributes = new Map();
  const inventory = [];
  let availableSlots = freeSlots;
  let interfaceId = -1;
  let busyModal = false;
  const sender = {
    // As PacketSender.setBusyModal: varbit 12393 on a change, and every close ends it.
    setBusyModal: (open) => { if (busyModal !== open) log.push(`varbit 12393=${open ? 1 : 0}`); busyModal = open; return sender; },
    sendVarbit: (id, value) => { log.push(`varbit ${id}=${value}`); return sender; },
    sendConfig: (id, value) => { log.push(`varp ${id}=${value}`); return sender; },
    sendSoundEffect: () => sender,
    sendInterfaceScript: (id, args = []) => { log.push(`script ${id} [${args}]`); return sender; },
    sendString: (text, uid) => { log.push(`text ${uid >> 16}:${uid & 0xffff} ${text}`); return sender; },
    sendSubInterface: (_target, group) => { log.push(`open ${group}`); return sender; },
    sendInterfaceRemoval: () => { sender.setBusyModal(false); log.push(`close ${interfaceId}`); return sender; },
  };
  return {
    log,
    inventory,
    setFreeSlots: (slots) => { availableSlots = slots; },
    getPacketSender: () => sender,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (message) => log.push(message),
    isRegistered: () => true,
    setInterfaceId: (id) => { interfaceId = id; },
    getDialogueManager: () => ({
      isActive: () => activeDialogue,
      startDialogues: (chain) => log.push(`mesbox ${JSON.stringify(chain)}`.slice(0, 40)),
    }),
    getInventory: () => ({
      getFreeSlots: () => availableSlots,
      adds: (id) => inventory.push(id),
      contains: (id) => inventory.includes(id),
      getAmount: (id) => inventory.filter((held) => held === id).length,
      get: (slot) => inventory[slot],
      getItems: () => inventory,
      deleteAtSlot: (slot) => inventory.splice(slot, 1),
    }),
    getEquipment: () => ({ contains: () => false, getAmount: () => 0 }),
    getBanks: () => [],
    getSkillManager: () => {
      const xp = new Map();
      return {
        getCurrentLevel: (skill) => levels[skill.getName()] ?? 99,
        getMaxLevel: (skill) => levels[skill.getName()] ?? 99,
        getExperience: (skill) => xp.get(skill) ?? 0,
        addExperience: (skill, amount) => { xp.set(skill, (xp.get(skill) ?? 0) + amount); log.push(`xp ${skill.getName()} ${amount}`); },
      };
    },
  };
}

const ARDOUGNE = Data.BY_KEY.get("ardougne");
const runTasks = () => { for (const task of tasks.filter((t) => t.isRunning())) task.tick(); };

test("complete-all: every diary task silently (no chat line, no pop-up each), with one save", () => {
  const player = createPlayer();
  tasks.length = 0;
  saveEvents.length = 0;
  Progress.completeAll(player, [ARDOUGNE]);
  const tasksOf = ARDOUGNE.tiers.easy.tasks.length + ARDOUGNE.tiers.medium.tasks.length + ARDOUGNE.tiers.hard.tasks.length + ARDOUGNE.tiers.elite.tasks.length;
  assert.equal(player.log.filter((line) => /Well done/.test(line)).length, 0, "no chat line per task");
  assert.equal(player.log.filter((line) => /^mesbox/.test(line)).length, 0, "no tier pop-up");
  assert.equal(tasks.length, 0, "no tier pop-up is queued");
  assert.equal(saveEvents.filter((event) => event.reason === "diary-complete-all").length, 1, "one save");
  assert.ok(player.log.some((line) => line.startsWith("varbit")), "the counts still reach the client");
  assert.equal(tasksOf > 0, true);
});

test("the data: every diary and tier, its varbits in the cache, its tasks, rewards and NPC", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  assert.equal(Data.DIARIES.length, 12);
  const width = (id) => { const v = CacheDefinitions.getVarbit(id); assert.ok(v, `varbit ${id}`); return v.endBit - v.startBit + 1; };
  const npcs = new Set();
  for (let id = 0; id < CacheDefinitions.getCounts().npcs; id++) {
    const npc = CacheDefinitions.getNpc(id);
    if (npc?.actions?.includes("Talk-to")) npcs.add(npc.name);
  }
  for (const diary of Data.DIARIES) {
    assert.equal(width(diary.startedVarbit) >= 1, true);
    assert.ok(npcs.has(diary.npc), `${diary.npc} can be talked to`);
    Data.TIERS.forEach((tier, index) => {
      const data = diary.tiers[tier];
      assert.ok(data.tasks.length > 0, `${diary.name} ${tier}`);
      assert.ok(2 ** width(data.countVarbit) > data.tasks.length, `${diary.name} ${tier} count fits`);
      assert.equal(width(data.completeVarbit), data.completeValue === 2 ? 2 : 1);
      assert.equal(width(data.rewardVarbit), 1);
      const [item, lamp] = data.rewardItems;
      assert.equal(CacheDefinitions.getItem(item).name, `${diary.itemNoun} ${index + 1}`);
      assert.equal(CacheDefinitions.getItem(lamp).name, "Antique lamp");
      assert.ok(Data.LAMPS.has(lamp));
      assert.ok(data.claim.some((step) => step.reward), `${diary.name} ${tier} claim gives the reward`);
    });
  }
});

test("as captured (Ardougne easy): message and count on the tick, started on the first, tier done 3 ticks after the last", () => {
  const player = createPlayer();
  tasks.length = 0;
  const easy = ARDOUGNE.tiers.easy.tasks;
  const request = { player, diary: "ardougne", task: easy[0].key };
  Diaries._test.onTask(request);
  assert.equal(request.completed, true);
  assert.deepEqual(player.log, [
    "<col=dc143c>Well done! You have completed an easy task in the Ardougne area. Your Achievement Diary has been updated.</col>",
    "varbit 6291=1",
    "varbit 4448=1",
  ]);
  player.log.length = 0;
  Diaries._test.onTask(request);
  assert.equal(request.completed, false, "only once");
  assert.deepEqual(player.log, []);
  for (const task of easy.slice(1)) Progress.completeTask(player, ARDOUGNE, task.key);
  assert.equal(player.log.at(-1), "varbit 6291=10");
  player.log.length = 0;
  runTasks(); runTasks();
  assert.deepEqual(player.log, [], "not yet");
  runTasks();
  assert.equal(player.log[0], "varbit 4458=1");
  assert.match(player.log[1], /^mesbox/);
  const query = { player, diary: "ardougne", tier: "easy" };
  Diaries._test.onIsComplete(query);
  assert.equal(query.complete, true);
  const all = { player };
  Diaries._test.onAllComplete(all);
  assert.equal(all.complete, false, "the other diaries are not done");
});

test("a task completed with announce: false counts without its line (rsprox 227/00196 tick 93)", () => {
  const player = createPlayer();
  tasks.length = 0;
  Diaries._test.onTask({ player, diary: "ardougne", task: ARDOUGNE.tiers.easy.tasks[0].key, announce: false });
  assert.deepEqual(player.log, ["varbit 6291=1", "varbit 4448=1"]);
});

test("tier notices keep their delay and varbit without replacing dialogue or surviving reset/claim", () => {
  const player = createPlayer();
  tasks.length = 0;
  for (const task of ARDOUGNE.tiers.easy.tasks) Progress.completeTask(player, ARDOUGNE, task.key);
  activeDialogue = true;
  runTasks(); runTasks(); runTasks();
  assert.deepEqual(player.log.filter((line) => line.startsWith("varbit 4458=")), ["varbit 4458=1"]);
  assert.equal(player.log.some((line) => line.startsWith("mesbox")), false);

  const reset = createPlayer();
  tasks.length = 0;
  for (const task of ARDOUGNE.tiers.easy.tasks) Progress.completeTask(reset, ARDOUGNE, task.key);
  Progress.resetTiers(reset, ARDOUGNE, ["easy"]);
  runTasks(); runTasks(); runTasks();
  assert.equal(reset.log.some((line) => line.startsWith("varbit 4458=") && line.endsWith("=1")), false);

  const claimed = createPlayer();
  tasks.length = 0;
  for (const task of ARDOUGNE.tiers.easy.tasks) Progress.completeTask(claimed, ARDOUGNE, task.key);
  Progress.claimTier(claimed, ARDOUGNE, "easy");
  runTasks(); runTasks(); runTasks();
  assert.equal(claimed.log.some((line) => line === "varbit 4458=1"), true, "the delayed completion varbit still arrives");
  assert.equal(claimed.log.some((line) => line.startsWith("mesbox")), false, "a claimed tier has no stale notice");
  activeDialogue = false;
});

test("accepted stage progress prints the OSRS stage line only when a stage is given", () => {
  const player = createPlayer();
  const task = ARDOUGNE.tiers.easy.tasks[0].key;
  assert.equal(Progress.notifyTaskProgress(player, ARDOUGNE, task, 2), true);
  assert.deepEqual(player.log, ["<col=0040ff>Achievement Diary Stage Task - Current stage: 2.</col>"]);
  player.log.length = 0;
  assert.equal(Progress.notifyTaskProgress(player, ARDOUGNE, task), true, "a stage-less progress update stays chat-silent");
  assert.deepEqual(player.log, []);
  assert.equal(Progress.notifyTaskProgress(player, ARDOUGNE, "not-a-diary-task", 1), false);
  assert.equal(Progress.notifyTaskProgress(player, ARDOUGNE, task, 0), true, "a non-positive stage is not printed");
  assert.deepEqual(player.log, []);
  assert.equal(Progress.completeTask(player, ARDOUGNE, task), true);
  player.log.length = 0;
  assert.equal(Progress.notifyTaskProgress(player, ARDOUGNE, task, 3), false, "completed tasks print nothing");
  assert.deepEqual(player.log, []);
});

test("accepted task events report new progress once and preserve player and diary identity", async () => {
  const ardougne = createPlayer();
  const start = acceptedTasks.length;
  const task = ARDOUGNE.tiers.elite.tasks[0].key;
  const results = await Promise.all(Array.from({ length: 12 }, () => Promise.resolve().then(
    () => Progress.completeTask(ardougne, ARDOUGNE, task),
  )));
  assert.equal(results.filter(Boolean).length, 1, "only one request wins the task");
  assert.equal(Progress.completeTask(ardougne, ARDOUGNE, "not-a-diary-task"), false, "unknown tasks are denied");
  assert.equal(Progress.completeTask(ardougne, ARDOUGNE, task), false, "a duplicate request is denied");
  assert.deepEqual(acceptedTasks.slice(start).map(({ player, diary, task: acceptedTask, tier }) => [
    player, diary, acceptedTask, tier,
  ]), [[ardougne, "ardougne", task, "elite"]]);

  const falador = createPlayer();
  const faladorDiary = Data.BY_KEY.get("falador");
  const faladorTask = faladorDiary.tiers.easy.tasks[0].key;
  Progress.completeTask(falador, faladorDiary, faladorTask);
  assert.equal(Progress.doneTasks(ardougne, faladorDiary).has(faladorTask), false, "players do not share progress");
  assert.equal(Progress.doneTasks(falador, ARDOUGNE).has(task), false, "diaries do not share progress");
  assert.equal(acceptedTasks.at(-1).player, falador);
  assert.equal(acceptedTasks.at(-1).diary, "falador");

  const serialized = JSON.parse(JSON.stringify(ardougne.getAttribute(Progress.TASKS_ATTRIBUTE)));
  const reloaded = createPlayer();
  reloaded.setAttribute(Progress.TASKS_ATTRIBUTE, serialized);
  assert.equal(Progress.doneTasks(reloaded, ARDOUGNE).has(task), true, "accepted progress survives attribute serialization");
  assert.equal(acceptedTasks.length, start + 2, "denied and duplicate requests do not create progress events");
});

test("a synchronous accepted-progress listener cannot double-count tier completion", () => {
  const player = createPlayer();
  const easy = ARDOUGNE.tiers.easy.tasks;
  for (const task of easy.slice(0, -2)) Progress.completeTask(player, ARDOUGNE, task.key);
  player.log.length = 0;
  tasks.length = 0;
  saveEvents.length = 0;
  tierCompleteEvents.length = 0;
  const before = acceptedTasks.length;
  const lastTask = easy.at(-1).key;
  const triggerTask = easy.at(-2).key;
  const nestedCompletion = ({ player: current, task }) => {
    if (current === player && task === triggerTask) Progress.completeTask(player, ARDOUGNE, lastTask);
  };
  const handlers = customHandlers.get("diary:task-completed");
  handlers.push(nestedCompletion);

  try {
    Progress.completeTask(player, ARDOUGNE, triggerTask);
  } finally {
    handlers.splice(handlers.indexOf(nestedCompletion), 1);
  }

  const countVarbit = ARDOUGNE.tiers.easy.countVarbit;
  assert.deepEqual(player.log.filter((line) => line.startsWith(`varbit ${countVarbit}=`)), [
    `varbit ${countVarbit}=9`, `varbit ${countVarbit}=10`,
  ]);
  assert.equal(player.log.filter((line) => line.includes("You have completed an easy task")).length, 2);
  assert.equal(saveEvents.filter(({ reason }) => reason === "diary-tier-completion").length, 1);
  assert.equal(tasks.length, 1, "only one congratulations task is scheduled");
  assert.deepEqual(acceptedTasks.slice(before).map(({ task }) => task), [triggerTask, lastTask]);

  for (let tick = 0; tick < 3; tick++) tasks[0].tick();
  assert.equal(player.log.filter((line) => line.startsWith("mesbox")).length, 1);
  assert.equal(player.log.filter((line) => line === `varbit ${ARDOUGNE.tiers.easy.completeVarbit}=1`).length, 1);
  assert.equal(tierCompleteEvents.length, 1);
});

test("accepted diary progress survives a PlayerSave logout and reload", () => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const core = PluginManager.getCoreApi();
  const makePlayer = (username) => {
    const player = new Player(null, new core.Location(3200, 3200, 0));
    player.setUsername(username);
    player.setRegistered(true);
    player.getSession = () => ({ sendClientPacket: () => true, write() {} });
    player.sendMessage = () => {};
    return player;
  };
  const player = makePlayer("diary-save-roundtrip");
  const task = ARDOUGNE.tiers.elite.tasks[0].key;
  assert.equal(Progress.completeTask(player, ARDOUGNE, task), true);
  const save = PlayerSave.fromPlayer(player);
  PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
  const reloaded = makePlayer("diary-save-roundtrip");
  save.applyToPlayer(reloaded);
  Progress.restore({ player: reloaded });
  PluginManager.emitPlayerLogin({ player: reloaded, username: reloaded.getUsername(), isNewAccount: false });
  assert.equal(Progress.doneTasks(reloaded, ARDOUGNE).has(task), true);
});

test("is-started and has-task answer for a diary task query", () => {
  const player = createPlayer();
  const started = { player, diary: "ardougne", started: null };
  Diaries._test.onIsStarted(started);
  assert.equal(started.started, false);
  const before = { player, diary: "ardougne", task: ARDOUGNE.tiers.easy.tasks[0].key, done: null };
  Diaries._test.onHasTask(before);
  assert.equal(before.done, false);
  Progress.completeTask(player, ARDOUGNE, ARDOUGNE.tiers.easy.tasks[0].key);
  Diaries._test.onIsStarted(started);
  assert.equal(started.started, true);
  Diaries._test.onHasTask(before);
  assert.equal(before.done, true);
});

test("migration merges valid legacy progress and survives a save round trip", () => {
  const player = createPlayer();
  const easy = ARDOUGNE.tiers.easy.tasks.map((task) => task.key);
  player.setAttribute(Progress.TASKS_ATTRIBUTE, { ardougne: [easy[0], "future-task"] });
  player.setAttribute(Progress.REWARDS_ATTRIBUTE, { ardougne: ["medium", "future-tier"] });
  player.setAttribute("diary.ardougne.tasks", [easy[1], "not-a-task", easy[0]]);
  player.setAttribute("diary.ardougne.rewards", ["easy", "not-a-tier"]);

  const falador = Data.BY_KEY.get("falador");
  const faladorTask = falador.tiers.easy.tasks[0].key;
  player.setAttribute(Progress.TASKS_ATTRIBUTE, {
    ...player.getAttribute(Progress.TASKS_ATTRIBUTE),
    falador: [faladorTask, "future-falador-task"],
  });
  player.setAttribute(Progress.REWARDS_ATTRIBUTE, {
    ...player.getAttribute(Progress.REWARDS_ATTRIBUTE),
    falador: ["easy", "future-falador-tier"],
  });
  player.setAttribute("diary.falador.tasks", []);
  player.setAttribute("diary.falador.rewards", []);

  const varrock = Data.BY_KEY.get("varrock");
  const varrockTask = varrock.tiers.medium.tasks[0].key;
  player.setAttribute("diary.varrock.tasks", [varrockTask]);
  player.setAttribute("diary.varrock.rewards", ["hard"]);

  Progress.restore({ player });
  assert.deepEqual([...Progress.doneTasks(player, ARDOUGNE)], [easy[0], "future-task", easy[1]]);
  assert.deepEqual([...Progress.claimedTiers(player, ARDOUGNE)], ["medium", "future-tier", "easy"]);
  assert.deepEqual([...Progress.doneTasks(player, falador)], [faladorTask, "future-falador-task"], "empty legacy arrays do not erase canonical progress");
  assert.deepEqual([...Progress.claimedTiers(player, falador)], ["easy", "future-falador-tier"]);
  assert.deepEqual([...Progress.doneTasks(player, varrock)], [varrockTask], "legacy-only progress is imported");
  assert.deepEqual([...Progress.claimedTiers(player, varrock)], ["hard"]);
  assert.ok(Progress.claimedTiers(player, ARDOUGNE).has("easy"));
  assert.equal(player.getAttribute("diary.ardougne.tasks"), null, "the old key is cleared");

  const saved = {};
  for (const attribute of [Progress.TASKS_ATTRIBUTE, Progress.REWARDS_ATTRIBUTE]) {
    saved[attribute] = JSON.parse(JSON.stringify(player.getAttribute(attribute)));
  }
  const loaded = createPlayer();
  for (const [attribute, value] of Object.entries(saved)) loaded.setAttribute(attribute, value);
  Progress.restore({ player: loaded });
  assert.deepEqual(loaded.getAttribute(Progress.TASKS_ATTRIBUTE), saved[Progress.TASKS_ATTRIBUTE]);
  assert.deepEqual(loaded.getAttribute(Progress.REWARDS_ATTRIBUTE), saved[Progress.REWARDS_ATTRIBUTE]);
  Progress.restore({ player: loaded });
  assert.deepEqual(loaded.getAttribute(Progress.TASKS_ATTRIBUTE), saved[Progress.TASKS_ATTRIBUTE], "a second login migration changes nothing");
  assert.deepEqual(loaded.getAttribute(Progress.REWARDS_ATTRIBUTE), saved[Progress.REWARDS_ATTRIBUTE]);

  loaded.setAttribute("diary.ardougne.tasks", ["future-legacy-task", easy[2]]);
  loaded.setAttribute("diary.ardougne.rewards", ["future-legacy-tier", "hard"]);
  Progress.restore({ player: loaded });
  assert.deepEqual([...Progress.doneTasks(loaded, ARDOUGNE)], [easy[0], "future-task", easy[1], easy[2]]);
  assert.deepEqual([...Progress.claimedTiers(loaded, ARDOUGNE)], ["medium", "future-tier", "easy", "hard"]);
});

test("every captured task list is rebuilt line for line from the progress it shows", () => {
  for (const diary of Data.DIARIES) {
    const captured = CAPTURED[diary.name];
    const player = createPlayer();
    // Which tasks the capture shows struck through, tier by tier (two tiers can share a first line).
    const headers = captured.map((line, index) => (/^<col=(ffff00|00ff00)>(Easy|Medium|Hard|Elite)$/.test(line) ? index : -1)).filter((index) => index >= 0);
    const done = Data.TIERS.flatMap((tier, t) => {
      const section = captured.slice(headers[t], headers[t + 1] ?? captured.length).join("\n");
      return diary.tiers[tier].tasks.filter((task) => section.includes(task.lines.map((line) => `<str>${line}`).join("\n"))).map((task) => task.key);
    });
    player.setAttribute(Progress.TASKS_ATTRIBUTE, { [diary.key]: done });
    const claimed = Data.TIERS.filter((tier, index) => captured.filter((line) => line.includes("If I ever lose my")).length > index);
    player.setAttribute(Progress.REWARDS_ATTRIBUTE, { [diary.key]: claimed });
    assert.deepEqual(Journal.journalLines(player, diary), captured, diary.name);
  }
});

test("as captured: clicking a diary opens its list in the journal scroll; closing clears busy", () => {
  const player = createPlayer();
  Journal.click({ player, buttonId: (259 << 16) | 2, opId: 1, slot: 1 });
  const lines = Journal.journalLines(player, ARDOUGNE);
  assert.deepEqual(player.log.slice(0, 4), [`varp 334=${lines.length}`, "varbit 12393=1", "script 6844 []", "text 741:2 <col=800000>Achievement Diary - Ardougne"]);
  assert.equal(player.log[4], "text 741:4 <col=ffff00>Ardougne Area Tasks");
  assert.deepEqual(player.log.slice(-3), ["script 2524 [-1,-1]", "open 741", `script 6845 [1,${lines.length}]`]);
  player.log.length = 0;
  Journal.click({ player, buttonId: (741 << 16) | 205, opId: 1 });
  assert.deepEqual(player.log, ["varbit 12393=0", "close 741"]);
});

test("as captured (Two-pints): the claim conversation, the cloak and lamp after \"Yes please!\", then the reward varbit", () => {
  const player = createPlayer();
  const talk = () => Rewards.talkTo({ player, definition: { getName: () => "Two-pints", getId: () => 5519 } });
  assert.equal(talk(), false, "nothing to claim: the transcript plays");
  for (const task of ARDOUGNE.tiers.easy.tasks) Progress.completeTask(player, ARDOUGNE, task.key);
  player.log.length = 0;
  dialogues.length = 0;
  assert.equal(talk(), true);
  const steps = dialogues[0];
  assert.deepEqual(steps.slice(0, 3).map((step) => step.player?.[0] ?? step.npc?.[0]), [
    "I've completed all of the easy tasks in my Ardougne achievement diary!",
    "I can see that, well done! You'll be wanting your reward then!",
    "Yes please!",
  ]);
  assert.ok(steps[3].exec, "the reward comes next");
  assert.equal(steps.at(-1).npc[0], "If you ever lose your cloak, come back to me to reclaim it.");
  assert.deepEqual(player.inventory, [13121, 13145]);
  assert.deepEqual(player.log, ["varbit 4499=1"]);
  assert.equal(talk(), false, "claimed");
});

// rsprox 787 (rev 234, Grid Master world 679) tick 1957: "...from spawns in the Wilderness in banknote form...";
// the Wiki transcript writes "spanws" and "banknote for".
test("as captured (Lesser Fanatic): the hard claim says Wine of Zamorak is telegrabbed from spawns in banknote form", () => {
  const wilderness = Data.BY_KEY.get("wilderness");
  const player = createPlayer();
  for (const tier of ["easy", "medium", "hard"]) for (const task of wilderness.tiers[tier].tasks) Progress.completeTask(player, wilderness, task.key);
  Progress.claimTier(player, wilderness, "easy");
  Progress.claimTier(player, wilderness, "medium");
  dialogues.length = 0;
  assert.equal(Rewards.talkTo({ player, definition: { getName: () => "Lesser Fanatic", getId: () => 5514 } }), true);
  const said = dialogues[0].flatMap((step) => step.npc ?? []);
  assert.ok(said.includes("You can also telegrab Wine of Zamorak from spawns in the Wilderness in banknote form, and control which Obelisk you want to travel to."), JSON.stringify(said));
  assert.ok(!said.some((line) => line.includes("spanws") || line.includes("banknote for,")), "the Wiki's typos are gone");
});

test("claiming rechecks space at the reward step and reclaims another highest-tier cloak", () => {
  const delayed = createPlayer();
  for (const task of ARDOUGNE.tiers.easy.tasks) Progress.completeTask(delayed, ARDOUGNE, task.key);
  deferDialogue = true;
  dialogues.length = 0;
  Rewards.talkTo({ player: delayed, definition: { getName: () => "Two-pints", getId: () => 5519 } });
  delayed.setFreeSlots(1);
  dialogues[0].find((step) => step.exec)?.exec();
  assert.deepEqual(delayed.inventory, []);
  assert.equal(Progress.claimedTiers(delayed, ARDOUGNE).has("easy"), false);
  delayed.setFreeSlots(2);
  dialogues[0].find((step) => step.exec)?.exec();
  assert.deepEqual(delayed.inventory, [13121, 13145]);
  assert.equal(Progress.claimedTiers(delayed, ARDOUGNE).has("easy"), true);
  dialogues[0].find((step) => step.exec)?.exec();
  assert.deepEqual(delayed.inventory, [13121, 13145], "replayed callback does not duplicate reward items");
  deferDialogue = false;

  const cramped = createPlayer({ freeSlots: 1 });
  for (const task of ARDOUGNE.tiers.easy.tasks) Progress.completeTask(cramped, ARDOUGNE, task.key);
  cramped.log.length = 0;
  Rewards.talkTo({ player: cramped, definition: { getName: () => "Two-pints", getId: () => 5519 } });
  assert.deepEqual(cramped.log, ["You need 2 free inventory spaces to claim your reward."]);

  const smith = createPlayer({ levels: { Smithing: 90 } });
  for (const tier of Data.TIERS) for (const task of ARDOUGNE.tiers[tier].tasks) Progress.completeTask(smith, ARDOUGNE, task.key);
  for (const tier of ["easy", "medium", "hard"]) Progress.claimTier(smith, ARDOUGNE, tier);
  dialogues.length = 0;
  Rewards.talkTo({ player: smith, definition: { getName: () => "Two-pints", getId: () => 5519 } });
  assert.match(dialogues[0][1].npc[0], /Smithing level of 91/);
  assert.equal(typeof dialogues[0].at(-1).exec, "function", "refusal resumes the generated standard dialogue");
  assert.ok(!Progress.claimedTiers(smith, ARDOUGNE).has("elite"));

  const player = createPlayer();
  Progress.claimTier(player, ARDOUGNE, "easy");
  Progress.claimTier(player, ARDOUGNE, "medium");
  const action = { kind: "message", player, definition: { getName: () => "Two-pints" }, text: "Two pints gives you another cloak." };
  Rewards.reclaim(action);
  assert.equal(action.handled, true);
  assert.deepEqual(player.inventory, [13122], "the highest claimed tier's cloak");
  player.log.length = 0;
  Rewards.reclaim({ ...action });
  assert.deepEqual(player.inventory, [13122], "not while one is owned");
  assert.deepEqual(player.log, ["You don't need another Ardougne cloak right now."]);

  const lowerOwned = createPlayer();
  Progress.claimTier(lowerOwned, ARDOUGNE, "easy");
  Progress.claimTier(lowerOwned, ARDOUGNE, "medium");
  lowerOwned.inventory.push(13121);
  Rewards.reclaim({ ...action, player: lowerOwned });
  assert.deepEqual(lowerOwned.inventory, [13121, 13122], "owning a lower tier's copy does not block the highest tier's");

  const tiered = createPlayer();
  Progress.claimTier(tiered, ARDOUGNE, "easy");
  Progress.claimTier(tiered, ARDOUGNE, "medium");
  tiered.getEquipment = () => ({ contains: (id) => id === 13122, getAmount: (id) => (id === 13122 ? 1 : 0) });
  tiered.getBanks = () => [{ contains: (id) => id === 13122, getAmount: (id) => (id === 13122 ? 1 : 0) }];
  Rewards.reclaim({ ...action, player: tiered });
  assert.deepEqual(tiered.inventory, [], "worn and banked copies block reclaim");
});

test("lamps: the xpreward interface, offering skills at the lamp's level, and the Wiki's experience", () => {
  const player = createPlayer({ levels: { Attack: 29, Smithing: 30 } });
  const lamp = { getId: () => 13145 };
  player.inventory.push(lamp);
  xpRewards.length = 0;
  Lamps.rub({ player, item: lamp, itemId: 13145, slot: 0 });
  const request = xpRewards.at(-1);
  assert.equal(request.minLevel, 30, "varp 261: the cache greys out lower skills");
  const [attack, smithing] = SKILLS;
  assert.equal(request.onConfirm(attack, "Attack"), null, "and the server refuses them too");
  assert.deepEqual(player.inventory, [lamp], "kept");
  Lamps.rub({ player, item: lamp, itemId: 13145, slot: 0 });
  assert.equal(xpRewards.at(-1).onConfirm(smithing, "Smithing"), "<col=0000ff>Your wish has been granted!</col><br>You have been awarded 2,500 Smithing experience!");
  assert.equal(player.log.at(-1), "xp Smithing 2500");
  assert.deepEqual(player.inventory, []);
});

test("::diary shows, completes and resets, matching names like ::quest", () => {
  const player = createPlayer();
  const run = (command) => Diaries._test.diaryCommand({ player, parts: command.split(" ") });
  run("diary lumbridge");
  assert.equal(player.log.at(-1), "Lumbridge & Draynor: easy 0/12, medium 0/12, hard 0/11, elite 0/6.");
  run("diary kourend easy complete");
  assert.equal(player.log.at(-1), "Kourend & Kebos: easy 12/12, medium 0/13, hard 0/10, elite 0/8.");
  run("diary kourend all reset");
  assert.equal(player.log.at(-1), "Kourend & Kebos: easy 0/12, medium 0/13, hard 0/10, elite 0/8.");
  run("diary a");
  assert.match(player.log.at(-1), /^"a" matches /);
  run("diary varrock complete");
  assert.match(player.log.at(-1), /^Usage/);
});

test("the Elite Karamja Diary doubles Tokkul, and only that diary's elite tier does", () => {
  const player = createPlayer();
  const run = (command) => Diaries._test.diaryCommand({ player, parts: command.split(" ") });
  const tokkul = (amount) => {
    const request = { player, amount };
    Diaries._test.onTokkul(request);
    return request.amount;
  };
  assert.equal(tokkul(8032), 8032);
  run("diary karamja hard complete");
  assert.equal(tokkul(8032), 8032, "the hard tier is not enough");
  run("diary ardougne elite complete");
  assert.equal(tokkul(8032), 8032, "another diary's elite tier is not enough");
  run("diary karamja elite complete");
  assert.equal(tokkul(8032), 16064);
  assert.equal(tokkul(0), 0);
});

test('diary tasks follow successful native gameplay actions', async t => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { CachePipeline } = require('../dist/game/cache/CachePipeline');
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { NPCDeathTask } = require('../dist/game/task/impl/NPCDeathTask');
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  const core = PluginManager.getCoreApi(), pending = [], observed = [], npcs = [], credits = [];
  core.ObjectDefinition.init();
  const scheduler = { submit(task) { task.setRunning(true); pending.push(task); } };
  const api = { ...PluginManager.createApi('DiaryGameplayTest'),
    core: { ...core, TaskManager: scheduler, ObjectManager: { register() {}, deregister() {} } },
    getTaskManager: () => scheduler,
  };
  api.onCustomEvent('thieving:done', event => observed.push(event));
  api.onCustomEvent('diary:task', event => credits.push(event));
  Diaries.register(api);
  require('../plugins/skills/Thieving.plugin').register(api);
  require('../plugins/skills/Runecrafting.plugin').register(api);
  KourendDiary.register(api);
  t.mock.method(Math, 'random', () => 0);
  let index = 1000;
  t.after(() => { for (const npc of npcs) core.World.getNpcs().remove(npc); core.World.getRemoveNPCQueue().splice(0); });
  function actor(x, y, z = 0) {
    const player = new Player(null, new core.Location(x, y, z));
    player.setIndex(index++); player.setUsername('diary-test'); player.setRegistered(true); player.setNeedsPlacement(false);
    player.getSession = () => ({ sendClientPacket: () => true, write() {} });
    player.getSkillManager().setCurrentLevels(core.Skill.THIEVING, 99);
    return player;
  }
  function spawn(id, x, y, z = 0) {
    const npc = PluginManager.spawnNpc({ id, x, y, z, wanderRadius: 0 }, 'DiaryGameplayTest');
    assert.ok(npc); npcs.push(npc); return npc;
  }
  function advance(count = 1) {
    for (let tick = 0; tick < count; tick++) for (const task of [...pending]) if (task.isRunning()) task.tick();
  }
  const completed = (player, diary, task) => Progress.doneTasks(player, Data.BY_KEY.get(diary)).has(task);

  await t.test('claiming a higher diary tier upgrades owned gear and removes banked lower-tier copies', () => {
    const diary = Data.BY_KEY.get('varrock');
    const easyId = diary.tiers.easy.rewardItems[0];
    const mediumId = diary.tiers.medium.rewardItems[0];
    const hardId = diary.tiers.hard.rewardItems[0];
    const player = actor(3200, 3200);
    const inventory = player.getInventory();
    const equipment = player.getEquipment();
    const bank0 = player.getBank(0), bank1 = player.getBank(1), bank2 = player.getBank(2);
    const slot = core.Equipment.BODY_SLOT;

    for (const task of diary.tiers.easy.tasks) Progress.completeTask(player, diary, task.key);
    Progress.claimTier(player, diary, 'easy');
    for (const task of diary.tiers.medium.tasks) Progress.completeTask(player, diary, task.key);
    inventory.setItem(0, new core.Item(easyId, 1, { 'diary-test': 'preserved' }));
    inventory.setItem(1, new core.Item(mediumId, 1));
    equipment.setItem(slot, new core.Item(easyId, 1));
    bank0.setItem(0, new core.Item(easyId, 1));
    bank0.setItem(1, new core.Item(mediumId, 0));

    core.BonusManager.update(player);
    const easyDefence = player.getBonusManager().getDefenceBonus().slice();
    const expectedMedium = actor(3201, 3200);
    expectedMedium.getEquipment().setItem(slot, new core.Item(mediumId, 1));
    core.BonusManager.update(expectedMedium);
    const mediumDefence = expectedMedium.getBonusManager().getDefenceBonus().slice();

    player.getUpdateFlag().reset();
    assert.equal(Rewards.talkTo({ player, definition: { getName: () => diary.npc, getId: () => 0 } }), true);
    assert.equal(inventory.getAmount(easyId), 0);
    assert.equal(inventory.getAmount(mediumId), 2, 'the upgraded easy copy and the existing medium copy remain, with no extra copy added');
    assert.deepEqual(inventory.getItems().find((item) => item.getId() === mediumId && item.getMeta()?.['diary-test'])?.getMeta(), { 'diary-test': 'preserved' });
    assert.equal(equipment.getItems()[slot].getId(), mediumId);
    assert.notDeepEqual(easyDefence, mediumDefence);
    assert.deepEqual(player.getBonusManager().getDefenceBonus(), mediumDefence);
    assert.equal(player.getUpdateFlag().flagged(core.Flag.APPEARANCE), true);
    assert.equal(bank0.getAmount(easyId), 0);
    assert.equal(bank0.getAmount(mediumId), 0, 'the banked copy is removed, not upgraded in the bank; the placeholder stays empty');

    for (const task of diary.tiers.hard.tasks) Progress.completeTask(player, diary, task.key);
    bank0.resetItems();
    bank1.resetItems();
    bank2.resetItems();
    bank0.setItem(0, new core.Item(easyId, 1));
    bank1.setItem(0, new core.Item(mediumId, 2));
    bank2.setItem(0, new core.Item(hardId, 1));
    const expectedHard = actor(3202, 3200);
    expectedHard.getEquipment().setItem(slot, new core.Item(hardId, 1));
    core.BonusManager.update(expectedHard);
    player.getUpdateFlag().reset();

    assert.equal(Rewards.talkTo({ player, definition: { getName: () => diary.npc, getId: () => 0 } }), true);
    assert.equal(inventory.getAmount(easyId), 0);
    assert.equal(inventory.getAmount(mediumId), 0);
    assert.equal(inventory.getAmount(hardId), 2, 'every owned prior copy is upgraded and no extra copy is added');
    assert.equal(equipment.getItems()[slot].getId(), hardId);
    assert.deepEqual(player.getBonusManager().getDefenceBonus(), expectedHard.getBonusManager().getDefenceBonus());
    assert.equal(player.getUpdateFlag().flagged(core.Flag.APPEARANCE), true);
    assert.equal(bank0.getAmount(easyId) + bank1.getAmount(mediumId), 0);
    assert.equal(bank2.getAmount(hardId), 1, 'the banked hard-tier item is left alone');
    assert.equal(core.Bank.usedSlots(player), 1);
  });

  await t.test('claiming a higher diary tier hands out one reward item, upgrading an owned copy instead of adding another (#7938)', () => {
    const diary = Data.BY_KEY.get('wilderness');
    const easyId = diary.tiers.easy.rewardItems[0];
    const mediumId = diary.tiers.medium.rewardItems[0];
    const claim = (player) => assert.equal(Rewards.talkTo({ player, definition: { getName: () => diary.npc, getId: () => 0 } }), true);
    const readyForMedium = (player) => {
      for (const task of diary.tiers.easy.tasks) Progress.completeTask(player, diary, task.key);
      Progress.claimTier(player, diary, 'easy');
      for (const task of diary.tiers.medium.tasks) Progress.completeTask(player, diary, task.key);
    };

    const carrying = actor(3210, 3200);
    readyForMedium(carrying);
    carrying.getInventory().setItem(0, new core.Item(easyId, 1));
    claim(carrying);
    assert.equal(carrying.getInventory().getAmount(mediumId), 1, 'the carried sword is upgraded, with no second copy');
    assert.equal(carrying.getInventory().getAmount(easyId), 0);

    const lost = actor(3211, 3200);
    readyForMedium(lost);
    claim(lost);
    assert.equal(lost.getInventory().getAmount(mediumId), 1, 'a lost sword is replaced by the claim');

    const placeholder = actor(3212, 3200);
    readyForMedium(placeholder);
    placeholder.getBank(0).setItem(0, new core.Item(easyId, 0));
    claim(placeholder);
    assert.equal(placeholder.getInventory().getAmount(mediumId), 1, 'an empty bank placeholder is not an owned sword');

    const banked = actor(3213, 3200);
    readyForMedium(banked);
    banked.getBank(0).setItem(0, new core.Item(easyId, 1));
    claim(banked);
    assert.equal(banked.getInventory().getAmount(mediumId), 1, 'a banked sword is removed from the bank and the new one goes in the inventory (rsprox 102, 1843, 1850, 1857)');
    assert.equal(banked.getBank(0).getAmount(easyId), 0);
    assert.equal(banked.getBank(0).getAmount(mediumId), 0);

    const both = actor(3214, 3200);
    readyForMedium(both);
    both.getInventory().setItem(0, new core.Item(easyId, 1));
    both.getBank(0).setItem(0, new core.Item(easyId, 1));
    claim(both);
    assert.equal(both.getInventory().getAmount(mediumId), 1, 'a carried and a banked copy end as one new sword');
    assert.equal(both.getBank(0).getAmount(easyId), 0);
  });

  const TEA = 'steal-from-the-tea-stall-in-varrock';
  const PICKPOCKET = 'pickpocket-a-man-or-woman-in-lumbridge';
  const ZOMBIE = 'kill-a-zombie-in-draynor-sewers';
  const SEDRIDOR = 'have-sedridor-teleport-you-to-the-essence-mine';
  const CROMPERTY = 'have-wizard-cromperty-teleport-you-to-the-rune-e';

  await t.test('Varrock tea theft credits the diary only when delayed loot arrives', () => {
    const player = actor(3268, 3410);
    const object = new core.GameObject(core.ObjectIdentifiers.TEA_STALL, new core.Location(3269, 3410, 0), 10, 1, null);
    assert.equal(object.getDefinition().getName(), 'Tea stall');
    assert.equal(PluginManager.emitObjectInteraction({ player, object, objectId: object.getId(), location: { x: 3269, y: 3410, z: 0 }, clickType: 2, handled: false }), true);
    assert.equal(completed(player, 'varrock', TEA), false);
    advance();
    assert.equal(player.getInventory().contains(core.ItemIdentifiers.CUP_OF_TEA_2), true, 'real stall producer awarded tea');
    assert.equal(observed.at(-1).kind, 'stall');
    assert.equal(completed(player, 'varrock', TEA), true);
    assert.equal(player.getPacketSender().getVarbit(6319), 1);
  });

  await t.test('a Hosidius Fruit Stall theft credits the Kourend easy task, the castle stall does not', () => {
    for (const [x, y, counts] of [[1767, 3597, true], [1633, 3662, false]]) {
      const player = actor(x - 1, y);
      const object = new core.GameObject(28823, new core.Location(x, y, 0), 10, 1, null);
      assert.equal(object.getDefinition().getName(), 'Fruit Stall');
      assert.equal(PluginManager.emitObjectInteraction({ player, object, objectId: object.getId(), location: { x, y, z: 0 }, clickType: 2, handled: false }), true);
      assert.equal(completed(player, 'kourend', 'steal-from-a-hosidius-food-stall'), false);
      advance();
      assert.equal(completed(player, 'kourend', 'steal-from-a-hosidius-food-stall'), counts);
      assert.equal(player.getPacketSender().getVarbit(7933), counts ? 1 : 0);
    }
  });

  await t.test('both Man and Woman count on every Lumbridge castle floor', () => {
    for (const z of [0, 1, 2]) for (const id of [core.NpcIdentifiers.MAN_5, core.NpcIdentifiers.WOMAN_9]) {
      const player = actor(3209, 3219, z), npc = spawn(id, 3210, 3219, z);
      const name = npc.getCurrentDefinition(player).getName();
      assert.ok(['Man', 'Woman'].includes(name));
      assert.equal(PluginManager.emitNpcInteraction({ player, npc, npcId: id, clickType: 3, handled: false }), true);
      advance();
      assert.equal(observed.at(-1).succeeded, true, 'real pickpocket outcome succeeded');
      assert.equal(completed(player, 'lumbridge', PICKPOCKET), true, `${name} on floor ${z}`);
      assert.equal(player.getPacketSender().getVarbit(6311), 1);
    }
  });

  // Wiki (Draynor Sewers): "A total of seven zombies"; the east four are in map square [48,150].
  await t.test('all seven Draynor sewer Zombie spawns count through NPCDeathTask', () => {
    for (const [id, x, y] of [[core.NpcIdentifiers.ZOMBIE_14, 3086, 9674], [core.NpcIdentifiers.ZOMBIE_31, 3088, 9672], [core.NpcIdentifiers.ZOMBIE_33, 3096, 9672],
      [core.NpcIdentifiers.ZOMBIE_13, 3119, 9647], [core.NpcIdentifiers.ZOMBIE_32, 3122, 9658], [core.NpcIdentifiers.ZOMBIE_15, 3124, 9651], [core.NpcIdentifiers.ZOMBIE_30, 3124, 9662]]) {
      assert.equal(CacheDefinitions.getNpc(id).name, 'Zombie');
      const player = actor(x - 1, y), npc = spawn(id, x, y);
      npc.__skipDefaultRespawn = true;
      npc.getCombat().addDamage(player, npc.getMaxHitpoints()); npc.setHitpoints(0);
      const death = new NPCDeathTask(npc); death.execute();
      assert.equal(completed(player, 'lumbridge', ZOMBIE), false, 'starting the death animation is not yet a kill');
      death.execute();
      assert.equal(completed(player, 'lumbridge', ZOMBIE), true, `Zombie ${id}`);
      assert.equal(player.getPacketSender().getVarbit(6311), 1);
    }
  });

  await t.test('Sedridor parent morph credits the essence teleport once, as he casts it (rsprox 227/95)', () => {
    const player = actor(3104, 9571);
    player.setAttribute('quest.rune_mysteries.stage', 6); player.getPacketSender().sendConfig(63, 6);
    const npc = spawn(5034, 3103, 9571); // Cache's nameless Sedridor parent, resolved through varp 63.
    assert.equal(npc.getCurrentDefinition(player).getName(), 'Archmage Sedridor');
    assert.equal(PluginManager.emitNpcInteraction({ player, npc, npcId: npc.getContentId(player), clickType: 3, handled: false }), true);
    PluginManager.emitNpcInteraction({ player, npc, npcId: npc.getContentId(player), clickType: 3, handled: false });
    assert.equal(completed(player, 'lumbridge', SEDRIDOR), true, 'four ticks before the landing');
    advance(3);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3104, 9571]);
    advance();
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2913, 4832]);
    assert.equal(completed(player, 'lumbridge', SEDRIDOR), true);
    assert.equal(player.getPacketSender().getVarbit(6311), 1);
    advance(5);
    assert.equal(player.getPacketSender().getVarbit(6311), 1);
    assert.equal(credits.filter(event => event.player === player && event.task === SEDRIDOR).length, 1, 'repeated clicks during travel do not duplicate credit');
  });

  await t.test('Aubury credits Varrock Easy as he casts the teleport (rsprox 227/70)', () => {
    const player = actor(3253, 3402);
    player.setAttribute('quest.rune_mysteries.stage', 6);
    const npc = spawn(core.NpcIdentifiers.AUBURY_3, 3253, 3401);
    assert.equal(npc.getCurrentDefinition(player).getName(), 'Aubury');
    PluginManager.emitNpcInteraction({ player, npc, npcId: npc.getId(), clickType: 4, handled: false });
    assert.equal(completed(player, 'varrock', 'have-aubury-teleport-you-to-the-essence-mine'), true);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3253, 3402]);
    advance(4);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2913, 4832]);
  });

  await t.test('Cromperty right-click credits Ardougne Easy once, as he casts it (rsprox 911540)', () => {
    const player = actor(2682, 3326);
    player.setAttribute('quest.rune_mysteries.stage', 6);
    const npc = spawn(5314, 2683, 3326);
    assert.equal(npc.getCurrentDefinition(player).getName(), 'Wizard Cromperty');
    assert.equal(PluginManager.emitNpcInteraction({ player, npc, npcId: npc.getId(), clickType: 3, handled: false }), true);
    PluginManager.emitNpcInteraction({ player, npc, npcId: npc.getId(), clickType: 3, handled: false });
    assert.equal(completed(player, 'ardougne', CROMPERTY), true, 'four ticks before the landing');
    advance(3);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2682, 3326]);
    advance();
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2913, 4832]);
    assert.equal(completed(player, 'ardougne', CROMPERTY), true);
    assert.equal(credits.filter(event => event.player === player && event.diary === 'ardougne' && event.task === CROMPERTY).length, 1);
  });

  await t.test('Brimstail reports his teleport as he casts it (rsprox 923339)', () => {
    const player = actor(2408, 9818);
    player.setAttribute('quest.rune_mysteries.stage', 6);
    const reported = [];
    PluginManager.createApi('BrimstailCastTest').onCustomEvent('runecrafting:brimstail-essence', (event) => reported.push(event.player));
    const npc = spawn(core.NpcIdentifiers.BRIMSTAIL_3, 2409, 9818);
    assert.equal(npc.getCurrentDefinition(player).getName(), 'Brimstail');
    assert.equal(npc.getCurrentDefinition(player).getActions()[2], 'Teleport');
    assert.equal(PluginManager.emitNpcInteraction({ player, npc, npcId: npc.getId(), clickType: 3, handled: false }), true);
    assert.deepEqual(reported, [player]);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2408, 9818]);
    advance(4);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2913, 4832]);
    assert.equal(reported.length, 1);
  });

  await t.test('Cromperty dialogue action EkCGKW credits and teleports', () => {
    const player = actor(2682, 3326);
    player.setAttribute('quest.rune_mysteries.stage', 6);
    const npc = spawn(5314, 2683, 3326);
    const action = { player, npc, npcId: npc.getId(), stepId: 'EkCGKW', action: 'teleport', handled: false };
    PluginManager.emitCustomEvent('npc-dialogue:action', action);
    assert.equal(action.handled, true);
    advance(4);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2913, 4832]);
    assert.equal(completed(player, 'ardougne', CROMPERTY), true);
    assert.equal(credits.filter(event => event.player === player && event.diary === 'ardougne' && event.task === CROMPERTY).length, 1);
  });

  await t.test('tea from Kourend and attempts whose final inventory slot fills do not count', () => {
    for (const [x, y, fillDuringAttempt] of [[1648, 3683, false], [3269, 3410, true]]) {
      const player = actor(x - 1, y);
      const object = new core.GameObject(core.ObjectIdentifiers.TEA_STALL, new core.Location(x, y, 0), 10, 1, null);
      PluginManager.emitObjectInteraction({ player, object, objectId: object.getId(), location: { x, y, z: 0 }, clickType: 2, handled: false });
      if (fillDuringAttempt) for (let slot = 0; slot < 28; slot++) player.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.CABBAGE));
      advance();
      assert.equal(player.getInventory().contains(core.ItemIdentifiers.CUP_OF_TEA_2), !fillDuringAttempt);
      assert.equal(completed(player, 'varrock', TEA), false);
    }
  });

  await t.test('a successful Varrock pickpocket and a failed Lumbridge pickpocket do not count', sub => {
    for (const [x, y, fails] of [[3234, 3398, false], [3210, 3219, true]]) {
      const player = actor(x - 1, y), npc = spawn(core.NpcIdentifiers.MAN_5, x, y);
      if (fails) sub.mock.method(Math, 'random', () => 0.999);
      PluginManager.emitNpcInteraction({ player, npc, npcId: npc.getId(), clickType: 3, handled: false });
      advance();
      assert.equal(observed.at(-1).succeeded, !fails);
      assert.equal(completed(player, 'lumbridge', PICKPOCKET), false);
    }
  });

  // (3122,9658) is the Draynor Sewers' south stretch to the jail entrance, so the Varrock case uses Varrock's sewers.
  await t.test('a Varrock sewer Zombie does not count as a Draynor sewer kill', () => {
    const player = actor(3239, 9866), npc = spawn(core.NpcIdentifiers.ZOMBIE_32, 3240, 9866);
    assert.equal(npc.getCurrentDefinition(player).getName(), 'Zombie');
    npc.__skipDefaultRespawn = true;
    npc.getCombat().addDamage(player, npc.getMaxHitpoints()); npc.setHitpoints(0);
    const death = new NPCDeathTask(npc); death.execute(); death.execute();
    assert.equal(completed(player, 'lumbridge', ZOMBIE), false);
  });

  for (const reason of ['quest incomplete', 'blocked', 'cancelled', 'death', 'logout', 'other wizard']) {
    await t.test(`Sedridor task: ${['cancelled', 'death', 'logout'].includes(reason) ? 'kept through a' : 'not awarded for'} ${reason}`, sub => {
      const player = actor(3104, 9571);
      if (reason !== 'quest incomplete') {
        player.setAttribute('quest.rune_mysteries.stage', 6); player.getPacketSender().sendConfig(63, 6);
      }
      const npc = spawn(reason === 'other wizard' ? core.NpcIdentifiers.AUBURY_3 : 5034, 3103, 9571);
      if (reason === 'blocked') sub.mock.method(core.TeleportHandler, 'checkReqs', () => false);
      PluginManager.emitNpcInteraction({ player, npc, npcId: npc.getContentId(player), clickType: reason === 'other wizard' ? 4 : 3, handled: false });
      if (reason === 'cancelled') for (const task of pending) if (task.key === player) task.stop();
      if (reason === 'death') PluginManager.emitPlayerDeath({ player });
      if (reason === 'logout') player.setRegistered(false);
      advance(4);
      // The credit is the cast's, so a teleport cut short after it keeps the task.
      const cast = ['cancelled', 'death', 'logout'].includes(reason);
      assert.equal(completed(player, 'lumbridge', SEDRIDOR), cast);
      assert.equal(credits.some(event => event.player === player && event.task === SEDRIDOR), cast);
      assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], reason === 'other wizard' ? [2913, 4832] : [3104, 9571]);
    });
  }

  for (const reason of ['quest incomplete', 'blocked', 'cancelled', 'death', 'logout', 'other wizard']) {
    await t.test(`Cromperty task: ${['cancelled', 'death', 'logout'].includes(reason) ? 'kept through a' : 'not awarded for'} ${reason}`, sub => {
      const player = actor(2682, 3326);
      if (reason !== 'quest incomplete') player.setAttribute('quest.rune_mysteries.stage', 6);
      const npc = spawn(reason === 'other wizard' ? core.NpcIdentifiers.AUBURY_3 : 5314, 2683, 3326);
      if (reason === 'blocked') sub.mock.method(core.TeleportHandler, 'checkReqs', () => false);
      if (reason === 'other wizard') {
        const action = { player, npc, npcId: npc.getId(), stepId: 'EkCGKW', action: 'teleport', handled: false };
        PluginManager.emitCustomEvent('npc-dialogue:action', action);
        assert.equal(action.handled, false);
      } else {
        PluginManager.emitNpcInteraction({ player, npc, npcId: npc.getId(), clickType: 3, handled: false });
      }
      if (reason === 'cancelled') for (const task of pending) if (task.key === player) task.stop();
      if (reason === 'death') PluginManager.emitPlayerDeath({ player });
      if (reason === 'logout') player.setRegistered(false);
      advance(4);
      const cast = ['cancelled', 'death', 'logout'].includes(reason);
      assert.equal(completed(player, 'ardougne', CROMPERTY), cast);
      assert.equal(credits.some(event => event.player === player && event.diary === 'ardougne' && event.task === CROMPERTY), cast);
      assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2682, 3326]);
    });
  }
});

test("wilderness_diary_any_complete (4470) carries a bit per completed Wilderness tier, as live logins send it", () => {
  const wilderness = Data.BY_KEY.get("wilderness");
  const player = createPlayer();
  Progress.restore({ player });
  assert.ok(!player.log.some((line) => line.startsWith("varbit 4470=")), "nothing done: nothing sent");
  const done = (tier) => wilderness.tiers[tier].tasks.map((task) => task.key);
  player.setAttribute(Progress.TASKS_ATTRIBUTE, { wilderness: [...done("easy"), ...done("medium")] });
  Progress.restore({ player });
  assert.ok(player.log.includes("varbit 4470=3"), "easy and medium");
  player.log.length = 0;
  Progress.sendDiary(player, wilderness);
  assert.ok(player.log.includes("varbit 4470=3"));
});

test("diary task modules share one plugin switch and keep their content dependencies", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const pluginDir = path.resolve(__dirname, "../plugins/achievements");
  const diaryEntrypoints = PluginManager.discoverPluginFiles(pluginDir, 2)
    .map((file) => path.relative(pluginDir, file))
    .filter((file) => file === "AchievementDiaries.plugin.js" || file.startsWith(`diaries${path.sep}`));
  assert.deepEqual(diaryEntrypoints, ["AchievementDiaries.plugin.js"]);

  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  for (const thievingEnabled of [false, true]) {
    const handlers = [];
    Diaries.register(new Proxy({
      core: PluginManager.getCoreApi(),
      onCustomEvent: (name, handler) => handlers.push([name, handler]),
    }, { get: (target, key) => target[key] ?? (() => {}) }));
    const [, pluginsLoaded] = handlers.find(([name]) => name === "plugins:loaded");
    pluginsLoaded({ names: new Set(thievingEnabled ? ["AchievementDiaries", "Thieving"] : ["AchievementDiaries"]) });
    assert.equal(handlers.filter(([name, handler]) => name === "thieving:done" && handler.name === "pickpocketed").length, thievingEnabled ? 2 : 0);
  }
});
