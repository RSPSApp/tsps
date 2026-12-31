// Run after `yarn build`: node --test tests/talks-that-hand-out.test.cjs
//
// Talks that said something was done when it was not: Mortimer's "Your task has been cancelled." and combat checks, the
// Slayer masters' first task, Spria's cancelled one, and Bert's sand on a day he has already brought it. Every plugin, the
// real dialogue data, Player and packets.
require("./helpers/isolated-plugin-runtime.cjs")("talks-that-hand-out");
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HERE = [3165, 3487, 0];
const YANILLE = [2551, 3099, 0];
const [TIPS, OKAY, ASSIGNMENT, TEACH] = ["Got any tips for me?", "Okay, great!", "I need another assignment.", "Wow, can you teach me?"];
const GOOD_LUCK = "Good luck! Don't forget to come back when you need a new assignment.";

/** Players whose masters answer as content has them: `tzhaar` (TzHaar the only task), `several` (Hot Stuff's boss may be slain more than once), `offer` (a league's choice of two tasks; "master": with the master's own count), `free` (a relic's free cancelling), `elite` (Bert's diary). */
const content = new Map();
let core, State, Tasks, Data, Choice;
before(async () => {
  await h.setup([HERE, YANILLE]);
  core = h.core;
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  core.ShopManager.initialize();
  const api = h.PM.createApi("TalksThatHandOut");
  const answers = {
    "slayer:task-available": (request, { tzhaar }) => { if (tzhaar && request.task?.id !== Tasks.TZHAAR_TASK_ID) request.available = false; },
    "combat-achievements:tier": (request, { several }) => { if (several) Object.assign(request, { claimed: true, currentThresholdMet: true }); },
    "slayer:reward-cost": (request, { free }) => { if (free && request.kind === "cancel") request.cost = 0; },
    "slayer:task-offer": (request, { offer }) => { if (offer) Object.assign(request, { choices: 2, amount: offer === "master" ? offer : { min: 5, max: 200 } }); },
    "diary:is-complete": (request, { elite }) => { if (elite && request.diary === "ardougne") request.complete = true; },
  };
  for (const [name, answer] of Object.entries(answers)) api.onCustomEvent(name, (request) => { if (content.has(request.player)) answer(request, content.get(request.player)); });
  [State, Tasks, Data, Choice] = ["State", "Tasks", "Data", "Choice"].map((name) => require(`../plugins/skills/slayer/${name}.Slayer`));
});
after(() => h.teardown());

function beside(t, name, at = HERE, options = {}) {
  const f = h.actor(t, { at, done: [], ...options });
  for (const skill of core.Skill.values()) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  const npc = h.spawn(f, typeof name === "number" ? name : core.CacheDefinitions.getNpcId(name), [at[0] + 1, at[1], 0]);
  h.tick(f);
  return { f, npc, player: f.player, menu: () => core.MultiChatboxPrompt.getPending(f.player)?.options ?? null };
}
const points = (player) => State.varbit(player, "slayer_points");
const amount = (container, id) => container.getAmount(id);
const gems = (player) => amount(player.getInventory(), core.ItemIdentifiers.ENCHANTED_GEM);
const optionOf = ({ npc, player }, name) => npc.getCurrentDefinition(player).getActions().indexOf(name) + 1;
/** A task of `from`'s, by name or by `pick(entry)`. */
function giveTask(player, from, pick, count = 40) {
  const master = Data.masterForNpcName(from);
  const entry = master.tasks.find((row) => (typeof pick === "string" ? row.task.displayName === pick : pick(row)));
  Tasks.assignPicked(player, master, entry, 0, count);
  return Tasks.current(player);
}

// --- Mortimer (Transcript:Mortimer; the menu after the pick: docs/slayer.md, "Captured messages")

const pickFirst = (f) => h.dispatch(f, { type: "dialogue_continue", widgetId: core.CacheDefinitions.getComponentId("slayer_task_choice:content"), childIndex: 0 });
async function openMortimer(scene) {
  State.setVarbit(scene.player, "mortimer_introduction", 1);
  await h.talk(scene.f, scene.npc, optionOf(scene, "Assignment"));
  h.ticks(scene.f, 2);
}

/** Picks the first task of his choice, whose modifier is `modifier`; the talk that follows shows its first line. */
async function pickFromMortimer(t, { has, modifier = null, free = false }) {
  const scene = beside(t, "slayer_master_mortimer_vis");
  const { f, player } = scene;
  content.set(player, { free });
  State.setVarbit(player, "slayer_points", has);
  if (modifier) {
    const mortimer = Data.get().masters.get(Data.MORTIMER);
    assert.ok(Choice.roll(player, mortimer));
    State.update(player, { slayer_choose_task_1_modifier_id: modifier, slayer_choose_task_1_modifier_value: 10, slayer_choose_task_1_modifier_negative: 0 });
  }
  await openMortimer(scene);
  await pickFirst(f);
  assert.ok(Tasks.current(player), "a task is picked");
  return scene;
}

test("Mortimer cancels the task he has just given for 100 points", async (t) => {
  const { f, player, menu } = await pickFromMortimer(t, { has: 150 });
  await h.continueLine(f);
  assert.deepEqual(menu(), [TIPS, "Can I cancel that task? (100 Points)", OKAY]);
  const said = await h.converse(f, () => h.choose(f, "Can I cancel that task? (100 Points)"));
  assert.deepEqual(said, ["Mortimer: Your task has been cancelled.", `PLAYER: ${OKAY}`, `Mortimer: ${GOOD_LUCK}`]);
  assert.equal(Tasks.current(player), null);
  assert.equal(points(player), 50);
});

test("Mortimer offers no cancelling to a player with 99 points", async (t) => {
  const { f, menu } = await pickFromMortimer(t, { has: 99 });
  await h.continueLine(f);
  assert.deepEqual(menu(), [TIPS, OKAY]);
});

test("points spent while his menu is open: the task is kept, and he doesn't say it is cancelled", async (t) => {
  const { f, player } = await pickFromMortimer(t, { has: 100 });
  await h.continueLine(f);
  State.setVarbit(player, "slayer_points", 99);
  assert.deepEqual(await h.converse(f, () => h.choose(f, "Can I cancel that task? (100 Points)")), []);
  assert.ok(Tasks.current(player));
  assert.equal(points(player), 99);
});

test("the line for each of Mortimer's modifiers is the transcript's, and the menu follows it", async (t) => {
  const ends = {
    POINTS: "Completing this task will award 10 bonus Slayer Points.",
    QUANTITY: null,
    CLUES: "Creatures on this task will have an increased chance to award clue scrolls.",
    SUPERIOR_UNIQUES: "Superior creatures on this task will have a higher chance of awarding their unique loot.",
    XP: "Creatures on this task will award bonus Slayer XP.",
  };
  for (const [name, end] of Object.entries(ends)) {
    const { f, player, menu } = await pickFromMortimer(t, { has: 0, modifier: Data.MODIFIER[name] });
    const { count, task } = Tasks.current(player);
    assert.equal(h.shown(f).text, `Your new task is to kill ${count} ${task.displayName}.${end ? ` ${end}` : ""}`, name);
    await h.continueLine(f);
    assert.deepEqual(menu(), [TIPS, OKAY], name);
  }
});

test("where cancelling is free the masters say so, to a player without points too", async (t) => {
  const { f, player, menu } = await pickFromMortimer(t, { has: 0, free: true });
  await h.continueLine(f);
  assert.deepEqual(menu(), [TIPS, "Can I cancel that task? (0 Points)", OKAY]);
  assert.equal((await h.converse(f, () => h.choose(f, "Can I cancel that task? (0 Points)")))[0], "Mortimer: Your task has been cancelled.");
  assert.deepEqual([Tasks.current(player), points(player)], [null, 0]);
});

const DIFFICULTY = "Let's talk about the difficulty of my assignments.";
for (const [name, id] of [["Mortimer", "slayer_master_mortimer_vis"], ["Vannaka", 403], ["Turael", "slayer_master_1_tureal"]]) {
  test(`${name}'s combat check is off and on again as his answers say`, async (t) => {
    const { f, npc, player } = beside(t, id);
    State.update(player, { mortimer_introduction: 1, slayer_master: 3 });
    const off = () => State.varbit(player, "combat_level_reqs_disabled");
    const ask = (option) => h.converse(f, () => h.talk(f, npc), [DIFFICULTY, option]);
    assert.equal((await ask("Stop checking my combat level - I can take anything!")).at(-1),
      `${name}: Okay, from now on, all the Slayer Masters will assign you anything from their lists, regardless of your combat level.`);
    assert.equal(off(), 1);
    const back = await ask("In future, please don't give anything too tough.");
    assert.equal(back.at(-1), `${name}: Okay, from now on, all the Slayer Masters will take your combat level into account when choosing tasks for you, so you shouldn't get anything too hard.`);
    assert.equal(off(), 0);
    await ask("That's fine - I don't want anything too tough.");
    assert.equal(off(), 0);
  });
}

// --- The first talk (Transcript:Turael; rsprox.com, all by Assignment: Turael, rev 241, c05ffc94f3a34b7ca9eaeff042f5feac t50-109 and
// 9ad3209a55ce480bbf3fdcc8a19ac918 t184-309; Vannaka, rev 241, 74b588f8152b434897713ca3aa70e6e3 t14744-14804; Nieve, rev 242,
// 728aadba6aac4523a418204b50b283c2 t5849-5895. Normal worlds)

const [ASK, NEVER] = ["What's a slayer?", "Never heard of you..."];
const MASTERS = [["Turael", "slayer_master_1_tureal"], ["Vannaka", 403], ["Nieve", 6797]];
/** The lines after each opening. */
const OPENINGS = {
  [ASK]: (name) => [
    `PLAYER: ${ASK}`, `${name}: Oh dear, what do they teach you in school?`, "PLAYER: Well... er...",
    `${name}: I suppose I'll have to educate you then. A slayer is someone who is trained to fight specific creatures. They know these creatures' every weakness and strength. As you can guess it makes killing them a lot easier.`,
  ],
  [NEVER]: (name) => [`PLAYER: ${NEVER}`, `${name}: That's because my foe never lives to tell of me. We slayers are a dangerous bunch.`],
};
const FIRST = /^We'll start you off hunting (.+), you'll need to kill (\d+) of them\.$/;
const GEM_LINE = /^You'll also need this enchanted gem, /;
const spoken = (f) => f.said.filter(({ who }) => who !== "menu").map(({ who, text }) => `${who}: ${text}`);

/** Up to the line that names the task (its text), by the opening `opening` and the option `click`. */
async function firstTask(scene, opening, click = "Talk-to") {
  const { f, npc, player } = scene;
  await h.talk(f, npc, optionOf(scene, click));
  const picks = [opening, TEACH];
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    assert.ok(line, `the talk goes on after ${JSON.stringify(f.said.at(-1))}`);
    if (FIRST.test(line.text) || /still hunting/.test(line.text)) return line.text;
    assert.equal(Tasks.current(player), null, `no task before it is named (${line.text})`);
    if (line.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  return assert.fail("no task was named");
}

for (const [name, id] of MASTERS) {
  for (const [opening, click] of [[ASK, "Assignment"], [NEVER, "Talk-to"]]) {
    test(`${name} gives the first task and the gem with the line that names it: ${click}, "${opening}"`, async (t) => {
      const scene = beside(t, id);
      const { f, npc, player, menu } = scene;
      const [, monsters, number] = FIRST.exec(await firstTask(scene, opening, click));
      assert.deepEqual(spoken(f).slice(0, -1), [
        "PLAYER: Who are you?", `${name}: I'm one of the elite Slayer Masters.`, ...OPENINGS[opening](name),
        `PLAYER: ${TEACH}`, `${name}: Hmmm well I'm not so sure...`, "PLAYER: Pleeeaasssse!",
        `${name}: Oh okay then, you twisted my arm. You'll have to train against specific groups of creatures.`, "PLAYER: Okay, what's first?",
      ]);
      const task = Tasks.current(player);
      assert.deepEqual([monsters, Number(number)], [Tasks.taskName(task.task), task.count]);
      assert.ok(task.count > 0);
      assert.equal(State.varbit(player, "slayer_master"), Data.masterForNpcName(name).id);
      assert.equal(gems(player), 1);
      await h.continueLine(f);
      assert.match(h.shown(f).text, GEM_LINE);
      await h.continueLine(f);
      assert.deepEqual(menu(), [TIPS, OKAY]);
      assert.deepEqual(await h.converse(f, () => h.choose(f, OKAY)), [`PLAYER: ${OKAY}`, `${name}: ${GOOD_LUCK}`]);

      const again = await h.converse(f, () => h.talk(f, npc), [ASSIGNMENT]);
      assert.equal(again[0], `${name}: 'Ello, and what are you after then?`);
      assert.match(again.at(-1), new RegExp(`^${name}: You're still hunting ${monsters}[,;] you have ${number} to go\\.`));
      assert.equal(gems(player), 1);
    });
  }
}

// Transcript:Chaeldar, "Leagues"; rsprox.net 237/01104 (Leagues VI) t18910-18937, by Assignment at Duradel, combat 73.
const OVERLOOKED = "Normally I wouldn't consider you experienced enough to be taught by me, however during these strange times I will overlook your lack of experience in combat.";
const DURADEL = 13622;
const leaguePlayer = (t, id, type, level) => inLeague(beside(t, id), type, level);
function inLeague(scene, type, level) {
  const skills = scene.player.getSkillManager();
  scene.player.setProfile("league");
  scene.player.setAttribute("league:type", type);
  scene.player.setAttribute("league:areas", type === 6 ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2]); // tasks for every level
  for (const skill of core.Skill.values()) skills.setMaxLevels(skill, level, false).setCurrentLevels(skill, level, false);
  return scene;
}

for (const [name, id, type, weak] of [["Chaeldar", 404, 4, 40], ["Chaeldar", 404, 6, 40], ["Duradel", DURADEL, 4, 60], ["Duradel", DURADEL, 6, 40], ["Nieve", 6797, 6, 40]]) {
  test(`${name}'s first talk in league ${type}: the combat level is overlooked, said only to a player below it`, async (t) => {
    for (const [level, opening, click] of [[weak, ASK, "Assignment"], [99, NEVER, "Talk-to"]]) {
      const scene = leaguePlayer(t, id, type, level);
      const [, monsters, number] = FIRST.exec(await firstTask(scene, opening, click));
      const { task, count } = Tasks.current(scene.player);
      assert.deepEqual([monsters, Number(number), gems(scene.player)], [Tasks.taskName(task), count, 1]);
      const said = spoken(scene.f), at = said.indexOf(`PLAYER: ${TEACH}`);
      assert.deepEqual(said.slice(at + 1, at + 3), level === 99
        ? [`${name}: Hmmm well I'm not so sure...`, "PLAYER: Pleeeaasssse!"] : [`${name}: ${OVERLOOKED}`, `${name}: Hmmm well I'm not so sure...`]);
      assert.equal(said.includes(OPENINGS[ASK](name).at(-1)), opening === ASK);
    }
  });
}

// Before a later task too: 237/01104 t23137-23145, by Assignment (combat 83), and 237/04056 t2347-2356, by NPC Contact (combat 96).
test("in a league Duradel says before a later task too that he overlooks a combat level below his, and gives it with its own line", async (t) => {
  for (const [level, click, praise] of [[70, "Assignment", ""], [70, "Talk-to", "Excellent, you're doing great. "], [99, "Assignment", ""]]) {
    const scene = leaguePlayer(t, DURADEL, 6, level), { f, npc, player } = scene;
    State.setVarbit(player, "slayer_master", 1);
    await h.talk(f, npc, optionOf(scene, click));
    if (click === "Talk-to") {
      while (h.shown(f).who !== "menu") await h.continueLine(f);
      await h.choose(f, ASSIGNMENT);
      assert.equal(h.shown(f).text, ASSIGNMENT);
      await h.continueLine(f);
    }
    if (level < 99) {
      assert.deepEqual([h.shown(f).text, Tasks.current(player)], [OVERLOOKED, null]);
      await h.continueLine(f);
    }
    const { task, count } = Tasks.current(player);
    assert.equal(h.shown(f).text, `${praise}Your new task is to kill ${count} ${task.displayName}.`);
    assert.equal(gems(player), 0);
  }
  // Not where he gives no task himself: another master's choice waits, or the league offers one.
  const waiting = leaguePlayer(t, DURADEL, 6, 70), offered = leaguePlayer(t, DURADEL, 6, 70);
  State.setVarbit(waiting.player, "slayer_master", 1);
  State.setVarbit(waiting.player, "slayer_choose_rolled_master", Data.masterForNpcName("Mortimer").id);
  assert.deepEqual(await h.converse(waiting.f, () => h.talk(waiting.f, waiting.npc, optionOf(waiting, "Assignment"))),
    ["Duradel: Hmm... It appears as though Mortimer has provided you with a task choice, you must go to them in order to pick."]);
  State.setVarbit(offered.player, "slayer_master", 1);
  content.set(offered.player, { offer: true });
  await h.talk(offered.f, offered.npc);
  await h.continueLine(offered.f);
  await h.choose(offered.f, ASSIGNMENT);
  await h.continueLine(offered.f);
  assert.equal(offered.menu().length, 2, "the two tasks the league offers");
  assert.equal(spoken(offered.f).includes(`Duradel: ${OVERLOOKED}`), false);
  content.delete(offered.player);
  const main = beside(t, DURADEL);
  State.setVarbit(main.player, "slayer_master", 1);
  await h.talk(main.f, main.npc, optionOf(main, "Assignment"));
  assert.match(h.shown(main.f).text, /^Your new task is to kill /);
});

test("no first talk from Chaeldar and Duradel on a normal world, nor from a master the player is too weak for", async (t) => {
  for (const id of [404, DURADEL]) {
    const { f, npc } = beside(t, id);
    await h.talk(f, npc);
    assert.equal(h.shown(f).text, "'Ello, and what are you after then?");
  }
  const nieve = beside(t, 6797);
  for (const skill of core.Skill.values()) nieve.player.getSkillManager().setMaxLevels(skill, 40, false).setCurrentLevels(skill, 40, false);
  const said = await h.converse(nieve.f, () => h.talk(nieve.f, nieve.npc), [ASSIGNMENT]);
  assert.equal(said[0], "Nieve: 'Ello, and what are you after then?");
  assert.match(said.at(-1), /^Nieve: You're not yet experienced enough for my tasks\./);
  assert.equal(Tasks.current(nieve.player), null);
});

test("Nieve's talk in Monkey Madness II comes before a first talk", async (t) => {
  const { f, npc, player } = beside(t, 6797);
  h.quest("monkey_madness_ii").setStage(player, 120);
  await h.talk(f, npc);
  assert.ok(h.shown(f));
  assert.notEqual(h.shown(f).text, "Who are you?");
  assert.notEqual(h.shown(f).text, "'Ello, and what are you after then?");
});

test("a full pack: the first task's gem is dropped", async (t) => {
  const scene = beside(t, "slayer_master_1_tureal");
  const { player } = scene;
  while (player.getInventory().getFreeSlots() > 0) player.getInventory().add(new core.Item(core.ItemIdentifiers.BUCKET, 1), false);
  await firstTask(scene, NEVER);
  assert.equal(gems(player), 0);
  const dropped = core.World.getItems().filter((item) => item.getItem().getId() === core.ItemIdentifiers.ENCHANTED_GEM && !item.isPendingRemoval());
  assert.deepEqual(dropped.map((item) => item.getItem().getAmount()), [1]);
  assert.ok(Tasks.current(player));
});

// Hot Stuff can be unlocked before a first task where a league gives its points; its offer takes the first line's place.
test("a TzHaar task first with Hot Stuff: the gem comes with it, whether it is kept, swapped or left at the offer", async (t) => {
  for (const pick of [null, "Keep current Tzhaar task.", "Switch task to TzTok-Jad."]) {
    for (const tier of pick?.startsWith("Switch") ? [true, false] : [true]) {
      const scene = beside(t, 6797);
      const { f, npc, player, menu } = scene;
      hotStuff(player, tier);
      await h.talk(f, npc);
      for (const picks = [NEVER, TEACH]; !Tasks.current(player);) await (menu() ? h.choose(f, picks.shift()) : h.continueLine(f));
      const { count, task } = Tasks.current(player);
      assert.deepEqual([task.id, gems(player)], [Tasks.TZHAAR_TASK_ID, 1]);
      assert.match(h.shown(f).text, /^Ah\.\.\. Tzhaar\.\.\. /);
      await h.continueLine(f);
      if (!pick) {
        player.getPacketSender().sendInterfaceRemoval();
        h.ticks(f, 3);
        assert.deepEqual([Tasks.current(player).count, gems(player)], [count, 1]);
        const again = await h.converse(f, () => h.talk(f, npc), [ASSIGNMENT]);
        assert.equal(again[0], "Nieve: 'Ello, and what are you after then?");
      } else {
        await h.choose(f, pick);
        if (pick.startsWith("Keep")) assert.equal(h.shown(f).text, `We'll start you off hunting ${Tasks.taskName(task)}, you'll need to kill ${count} of them.`);
        else {
          if (tier) await typeAmount(f, 2);
          assert.equal(h.shown(f).text, "Good luck!");
          await h.continueLine(f);
          assert.equal(h.shown(f).text, `Your new task is to kill ${tier ? 2 : 1} TzTok-Jad.`);
        }
        await h.continueLine(f);
        assert.match(h.shown(f).text, GEM_LINE);
        await h.continueLine(f);
        assert.deepEqual(menu(), [TIPS, OKAY]);
      }
      assert.equal(gems(player), 1);
      content.delete(player);
    }
  }
});

test("where a league offers a choice of tasks the first one comes with the gem, once, when it is picked", async (t) => {
  const scene = beside(t, "slayer_master_1_tureal");
  const { f, player, menu } = scene;
  const teach = async (at = scene) => {
    await h.talk(at.f, at.npc);
    for (const picks = [NEVER, TEACH]; !(at.menu() && picks.length === 0);) await (at.menu() ? h.choose(at.f, picks.shift()) : h.continueLine(at.f));
    assert.equal(at.menu().length, 2);
  };
  content.set(player, { offer: true });
  await teach();
  player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.deepEqual([Tasks.current(player), gems(player)], [null, 0]);
  await teach();
  await h.choose(f, menu()[0]);
  await typeAmount(f, 500);
  assert.deepEqual([Tasks.current(player), gems(player)], [null, 0]);
  await teach();
  await h.choose(f, menu()[0]);
  await typeAmount(f, 50);
  const { task } = Tasks.current(player);
  assert.equal(gems(player), 1);
  assert.equal(h.shown(f).text, `Your new task is to kill 50 ${task.displayName}.`);
  await h.continueLine(f);
  assert.match(h.shown(f).text, GEM_LINE);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  Tasks.clear(player);
  await toOffer(scene);
  await h.choose(f, menu()[0]);
  await typeAmount(f, 50);
  assert.ok(Tasks.current(player));
  assert.equal(gems(player), 1);

  const counted = beside(t, "slayer_master_1_tureal");
  content.set(counted.player, { offer: "master" });
  await teach(counted);
  await h.choose(counted.f, counted.menu()[0]);
  assert.ok(Tasks.current(counted.player));
  assert.equal(gems(counted.player), 1);
  assert.match(h.shown(counted.f).text, /^Your new task is to kill /);
  for (const { player: who } of [scene, counted]) content.delete(who);
});

/** Vannaka's first talk up to the lines before the task: the player has asked to be taught. */
async function askedToTeach(t) {
  const scene = beside(t, 403);
  const { f, npc } = scene;
  await h.talk(f, npc);
  for (let i = 0; i < 2; i++) await h.continueLine(f);
  await h.choose(f, NEVER);
  for (let i = 0; i < 2; i++) await h.continueLine(f);
  await h.choose(f, TEACH);
  return scene;
}

test("a first talk left before the task is named gives nothing and starts over", async (t) => {
  const { f, npc, player } = await askedToTeach(t);
  player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.deepEqual([Tasks.current(player), gems(player)], [null, 0]);
  await h.talk(f, npc);
  assert.equal(h.shown(f).text, "Who are you?");
});

test("a player who has had a task from another master is asked what he is after", async (t) => {
  const { f, npc, player } = beside(t, "slayer_master_1_tureal");
  Tasks.assign(player, Data.masterForNpcName("Vannaka"));
  Tasks.clear(player);
  const said = await h.converse(f, () => h.talk(f, npc), [ASSIGNMENT]);
  const { count, task } = Tasks.current(player);
  assert.equal(said[0], "Turael: 'Ello, and what are you after then?");
  assert.equal(said.at(-2), `Turael: Excellent, you're doing great. Your new task is to kill ${count} ${task.displayName}.`);
});

test("a Slayer partner's task given during the first talk is the one the master names", async (t) => {
  const { f, player } = await askedToTeach(t);
  Tasks.assign(player, Data.masterForNpcName("Turael"));
  const { count, task } = Tasks.current(player);
  for (let i = 0; i < 5; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, `You're still hunting ${Tasks.taskName(task)}, you have ${count} to go.`);
  assert.equal(Tasks.current(player).count, count);
  assert.equal(gems(player), 0);
});

// --- A choice made too late: the chatbox stays open through the tick a player dies in, a move that is no teleport, and the master's leaving

const DISTURB = {
  "has died": ({ player }) => player.setHitpoints(0),
  "is moved away": ({ player }) => player.moveTo(new core.Location(HERE[0] + 20, HERE[1], 0)),
  "is left by the master": ({ npc }) => core.World.getNpcs().remove(npc),
};
/** Clicks an option of the last menu shown, open or not. */
function clickOption(f, option) {
  const at = f.said.findLast(({ who }) => who === "menu").text.split("|").indexOf(option);
  assert.ok(at >= 0, option);
  return h.dispatch(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: at + 1 });
}
const typeAmount = (f, count) => h.dispatch(f, { type: "dialogue_amount", amount: count });
const hadTask = ({ player }) => State.varbit(player, "slayer_master") || State.setVarbit(player, "slayer_master", 3);

/** Hot Stuff, with TzHaar the only task there is; `several`: the player may slay more than one of the boss. */
function hotStuff(player, several = true) {
  content.set(player, { tzhaar: true, several });
  const { bit } = [...Data.get().unlocks.values()].find((unlock) => unlock.name === "Hot Stuff");
  State.setVarp(player, "slayer_rewards_unlocks", 1 << bit);
}
/** Assignment up to Hot Stuff's menu. */
async function toSwapMenu(scene) {
  const { f, npc, player, menu } = scene;
  hadTask(scene);
  hotStuff(player);
  await h.talk(f, npc, optionOf(scene, "Assignment"));
  await h.continueLine(f);
  assert.ok(menu().includes("Switch task to TzTok-Jad."));
}
async function toOffer(scene) {
  hadTask(scene);
  content.set(scene.player, { offer: true });
  await h.talk(scene.f, scene.npc, optionOf(scene, "Assignment"));
  assert.equal(scene.menu().length, 2);
}

/** Each: whom to talk to, `to` the last screen before something is given or taken, and `then` the click that does it. */
const LATE = {
  "an assignment": {
    id: 403,
    async to(scene) {
      hadTask(scene);
      await h.talk(scene.f, scene.npc);
      await h.continueLine(scene.f);
      await h.choose(scene.f, ASSIGNMENT);
    },
    then: ({ f }) => h.continueLine(f),
  },
  "a replacement": {
    id: "slayer_master_1_tureal",
    async to(scene) {
      const { f, npc, player, menu } = scene;
      const own = new Set(Data.masterForNpcName("Turael").tasks.map((row) => row.task.id));
      giveTask(player, "Duradel", (row) => !own.has(row.task.id));
      State.setVarbit(player, "slayer_tasks_completed", 9);
      await h.talk(f, npc, optionOf(scene, "Assignment"));
      for (let i = 0; i < 6 && !menu(); i++) await h.continueLine(f);
      assert.deepEqual(menu(), ["Yes, please.", "No, thanks."]);
    },
    then: ({ f }) => clickOption(f, "Yes, please."),
  },
  "a cancelled task": {
    id: 403,
    async to(scene) {
      hadTask(scene);
      State.setVarbit(scene.player, "slayer_points", 150);
      await h.talk(scene.f, scene.npc, optionOf(scene, "Assignment"));
      await h.continueLine(scene.f);
    },
    then: ({ f }) => clickOption(f, "Can I cancel that task? (30 Points)"),
  },
  "a task after Duradel's line about the combat level": {
    id: DURADEL,
    async to(scene) {
      hadTask(inLeague(scene, 6, 70));
      await h.talk(scene.f, scene.npc, optionOf(scene, "Assignment"));
      assert.equal(h.shown(scene.f).text, OVERLOOKED);
    },
    then: ({ f }) => h.continueLine(f),
  },
  "a swap": { id: 404, to: toSwapMenu, then: async ({ f }) => { await clickOption(f, "Switch task to TzTok-Jad."); await typeAmount(f, 2); } },
  "a swap's amount": {
    id: 404,
    async to(scene) { await toSwapMenu(scene); await h.choose(scene.f, "Switch task to TzTok-Jad."); },
    then: ({ f }) => typeAmount(f, 2),
  },
  "a league's choice": { id: 403, to: toOffer, then: async ({ f }) => { await clickOption(f, f.said.at(-1).text.split("|")[0]); await typeAmount(f, 50); } },
  "the amount for a league's choice": {
    id: 403,
    async to(scene) { await toOffer(scene); await h.choose(scene.f, scene.menu()[0]); },
    then: ({ f }) => typeAmount(f, 50),
  },
  "Mortimer's roll": {
    id: "slayer_master_mortimer_vis",
    async to(scene) {
      const { f, npc, player, menu } = scene;
      State.update(player, { mortimer_introduction: 1, slayer_master: 3 });
      await h.talk(f, npc);
      while (!menu()) await h.continueLine(f);
      await h.choose(f, ASSIGNMENT);
      assert.equal(h.shown(f).text, ASSIGNMENT);
    },
    then: ({ f }) => h.continueLine(f),
  },
  "Mortimer's choice": { id: "slayer_master_mortimer_vis", to: openMortimer, then: ({ f }) => pickFirst(f) },
  "Mortimer's cancelled task": {
    id: "slayer_master_mortimer_vis",
    async to(scene) {
      State.setVarbit(scene.player, "slayer_points", 150);
      await openMortimer(scene);
      await pickFirst(scene.f);
      await h.continueLine(scene.f);
    },
    then: ({ f }) => clickOption(f, "Can I cancel that task? (100 Points)"),
  },
};
const held = ({ player }) => {
  const task = Tasks.current(player);
  return { task: task?.taskId ?? null, count: task?.count ?? 0, points: points(player), rolled: State.varbit(player, "slayer_choose_rolled_master"), streak: State.varbit(player, "slayer_tasks_completed") };
};

for (const [what, { id, to, then }] of Object.entries(LATE)) {
  test(`${what}: nothing changes for a player who dies, is moved away or is left by the master first`, async (t) => {
    for (const [why, disturb] of [["is undisturbed", null], ...Object.entries(DISTURB)]) {
      const scene = beside(t, id);
      await to(scene);
      const before = held(scene);
      disturb?.(scene);
      await then(scene);
      for (let i = 0; i < 8 && h.shown(scene.f) && h.shown(scene.f).who !== "menu"; i++) await h.continueLine(scene.f);
      if (disturb) assert.deepEqual(held(scene), before, why);
      else assert.notDeepEqual(held(scene), before, why);
      content.delete(scene.player);
    }
  });
}

const [REWARDS, SHOP] = [426, 300];
for (const [option, window] of [["Look at rewards.", REWARDS], ["Look at shop.", SHOP]]) test(`"${option}" opens its window, but not for a player who dies, is moved away or is left by the master first`, async (t) => {
  for (const [why, disturb] of [["is undisturbed", null], ...Object.entries(DISTURB)]) {
    const scene = beside(t, 403);
    const { f, npc, player, menu } = scene;
    hadTask(scene);
    await h.talk(f, npc);
    while (!menu()) await h.continueLine(f);
    await h.choose(f, "Have you any rewards for me, or anything to trade?");
    while (!menu()) await h.continueLine(f);
    disturb?.(scene);
    await clickOption(f, option);
    assert.equal(player.getInterfaceId() === window, !disturb, why);
  }
});

for (const [why, disturb] of Object.entries(DISTURB)) {
  test(`a player who ${why} during the first talk gets no task and no gem, on any line before it`, async (t) => {
    for (let screen = 0; ; screen++) {
      const scene = beside(t, "slayer_master_1_tureal");
      const { f, npc, player } = scene;
      const picks = [NEVER, TEACH];
      const go = () => (h.shown(f).who === "menu" ? h.choose(f, picks.shift()) : h.continueLine(f));
      await h.talk(f, npc);
      for (let i = 0; i < screen; i++) await go();
      if (FIRST.test(h.shown(f).text)) {
        assert.ok(Tasks.current(player));
        assert.equal(screen, 11, "every line and menu before the task");
        return;
      }
      const line = JSON.stringify(h.shown(f).text);
      disturb(scene);
      while (h.shown(f) && !(h.shown(f).who === "menu" && picks.length === 0)) await go();
      assert.deepEqual([Tasks.current(player), gems(player)], [null, 0], `after ${line}`);
    }
  });
}

// --- Spria (Wiki, Spria: she cancels a task in Morytania "for free" without Priest in Peril; before her quest to anybody else, rsprox.com,
// rev 241, normal world, 554f05c8cb2a47e583ba6ae4fca47675 t471)

const CANCELLED = "Spria: Oh, you have returned. I have cancelled your current assignment; I do not feel Morytania to be a suitable place for you to slay.";

test("Spria before her quest has no time for the player, and doesn't say she has cancelled a task", async (t) => {
  for (const task of [null, "Goblins"]) {
    const { f, npc, player } = beside(t, core.NpcIdentifiers.SPRIA_3);
    if (task) giveTask(player, "Turael", task);
    assert.deepEqual(await h.converse(f, () => h.talk(f, npc)), ["Spria: I've only recently moved in and I'm still getting unpacked. Could you come back later?"]);
    assert.equal(Tasks.current(player)?.count ?? null, task && 40);
  }
});

for (const [when, id, done] of [["before", "SPRIA_3", []], ["after", "SPRIA", ["a_porcine_of_interest"]]]) {
  test(`Spria ${when} her quest cancels a task in Morytania for free without Priest in Peril, and only then`, async (t) => {
    const lacking = beside(t, core.NpcIdentifiers[id], HERE, { done });
    State.setVarbit(lacking.player, "slayer_points", 12);
    giveTask(lacking.player, "Vannaka", "Werewolves");
    assert.deepEqual(await h.converse(lacking.f, () => h.talk(lacking.f, lacking.npc)), [CANCELLED]);
    assert.deepEqual([Tasks.current(lacking.player), points(lacking.player)], [null, 12]);

    const allowed = beside(t, core.NpcIdentifiers[id], HERE, { done: [...done, "priest_in_peril"] });
    giveTask(allowed.player, "Vannaka", "Werewolves");
    const said = await h.converse(allowed.f, () => h.talk(allowed.f, allowed.npc));
    assert.notEqual(said[0], CANCELLED);
    assert.equal(Tasks.current(allowed.player).count, 40);
  });
}

// --- Bert's sand (Transcript:Bert; rsprox.com, rev 243, normal world, 713118fcbffd42ab8aba06c472001d65 t1191-1255, a player without the elite diary)

const DELIVER = "Can you deliver my sand to my bank, please?";
const ALREADY = "Did you already give me some sand today?";
const sandIn = (player) => Array.from({ length: 9 }, (_, tab) => amount(player.getBank(tab), core.ItemIdentifiers.BUCKET_OF_SAND)).reduce((a, b) => a + b);
const bert = (t) => beside(t, core.NpcIdentifiers.BERT_2, YANILLE, { done: ["hand_in_the_sand"], attributes: { "ardougne-bert-sand:intro-seen": true } });

test("once Bert has brought the day's sand he says so, and offers it again the next day", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T12:00:00Z") });
  const { f, npc, player } = bert(t);
  await h.converse(f, () => h.talk(f, npc), [DELIVER]);
  assert.equal(sandIn(player), 84);
  for (let i = 0; i < 3; i++) {
    const said = await h.converse(f, () => h.talk(f, npc), [ALREADY]);
    assert.equal(said[1].includes(DELIVER), false, said[1]);
    assert.deepEqual(said.slice(2), [`PLAYER: ${ALREADY}`, "Bert: Yep, I dropped it off a while ago. Mebbe come back tomorrow fer some more."]);
    assert.equal(sandIn(player), 84);
  }
  t.mock.timers.setTime(Date.parse("2026-12-31T00:00:00Z"));
  const said = await h.converse(f, () => h.talk(f, npc), [DELIVER]);
  assert.equal(said[1].includes(ALREADY), false, said[1]);
  assert.equal(sandIn(player), 168);
});

test("Bert's menu left open past midnight is drawn again with the new day's sand", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T23:59:59Z") });
  const { f, npc, player, menu } = bert(t);
  await h.converse(f, () => h.talk(f, npc), [DELIVER]);
  await h.talk(f, npc);
  await h.continueLine(f);
  assert.ok(menu().includes(ALREADY));
  t.mock.timers.setTime(Date.parse("2026-12-31T00:00:01Z"));
  await h.choose(f, ALREADY);
  assert.ok(menu()?.includes(DELIVER), JSON.stringify(f.said.slice(-3)));
  await h.converse(f, () => h.choose(f, DELIVER));
  assert.equal(sandIn(player), 168);
});

const [STOP, AGAIN, LEAVE] = ["I no longer want daily sand deliveries.", "I'd like daily sand deliveries again", "I'll see you another time."];
const menuOf = async ({ f, npc, menu }) => { await h.talk(f, npc); await h.continueLine(f); return menu(); };

test("Bert's menu without the elite diary is the recorded one; with it he can be told to stop", async (t) => {
  const scene = bert(t);
  assert.deepEqual(await menuOf(scene), [DELIVER, LEAVE]);
  assert.deepEqual(await h.converse(scene.f, () => h.choose(scene.f, LEAVE)), [`PLAYER: ${LEAVE}`]);
  content.set(scene.player, { elite: true });
  assert.deepEqual(await menuOf(scene), [DELIVER, "Please don't notify me when you deliver sand", STOP]);
  content.delete(scene.player);
});

test("with deliveries turned off Bert says he brought sand only on a day he did", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T12:00:00Z") });
  const scene = bert(t);
  const { f, npc, player } = scene;
  await h.converse(f, () => h.talk(f, npc), [DELIVER]);
  player.setAttribute("ardougne-bert-sand:enabled", false);
  assert.deepEqual(await menuOf(scene), [ALREADY, AGAIN, LEAVE]);
  t.mock.timers.setTime(Date.parse("2027-01-04T12:00:00Z"));
  assert.deepEqual(await menuOf(scene), [AGAIN, LEAVE]);
  await h.converse(f, () => h.choose(f, AGAIN));
  assert.deepEqual(await menuOf(scene), [DELIVER, LEAVE]);
  assert.equal(sandIn(player), 84);
});

test("Bert's introduction and his answer to a delivery, in the recorded words and boxes", async (t) => {
  const { f, npc, player } = beside(t, core.NpcIdentifiers.BERT_2, YANILLE, { done: ["hand_in_the_sand"] });
  const intro = await h.converse(f, () => h.talk(f, npc));
  assert.deepEqual(intro.slice(-2), [
    "PLAYER: Wow! That would be great, buckets of sand direct to my bank, everday you say? That's great!",
    "StatementDialogue: Once per day you may ask Bert to help you by carrying 84 buckets of sand to your bank. Just talk to him!",
  ]);
  t.mock.method(Math, "random", () => 0.99); // the last of his four answers
  const said = await h.converse(f, () => h.talk(f, npc), [DELIVER]);
  assert.deepEqual(said.slice(-2), [
    "Bert: I'll ge' on wit' movin' it. Thankee fer makin' sure Sandy go' it in t'neck fer 'is double dealin's!",
    "ItemStatementDialogue: Bert delivers the sand to your bank.",
  ]);
  assert.equal(sandIn(player), 84);
});
