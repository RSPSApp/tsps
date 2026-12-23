// Run after `yarn build`: node --test tests/league-slayer-masters.test.cjs
// Trailblazer Reloaded Slayer masters (Wiki Guide/Slayer). Real engine, real Players.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 9820;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("rules" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  if (type) { p.setProfile("league"); p.setAttribute("league:type", type); }
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}
const asked = (name, payload) => { PM.emitCustomEvent(name, payload); return payload; };

test("every master awards 15 points and weighs a task the same", (t) => {
  const points = (type, base) => asked("slayer:base-points", { player: character(t, type), master: 1, points: base }).points;
  assert.deepEqual([points(4, 0), points(4, 18), points(2, 18), points(null, 18)], [15, 15, 18, 18]);
  const row = { task: { displayName: "Abyssal Demons" }, weight: 12 };
  const weighed = asked("slayer:task-weights", { player: character(t, 4), master: 1, choices: [row] }).choices[0];
  assert.deepEqual([weighed.weight, row.weight], [5, 12]);
});

test("a task target killed in the Wilderness may drop Larran's key", (t) => {
  const masters = (type, y, offTask = false) => asked("slayer:keys-anywhere", {
    player: character(t, type), npc: { getLocation: () => new core.Location(3100, y, 0) }, offTask, masters: [],
  }).masters;
  assert.deepEqual([masters(4, 3600), masters(4, 3200), masters(4, 3600, true), masters(null, 3600)], [[7], [], [], []]);
});

test("level 5 combat is all a master asks", (t) => {
  const player = character(t, 4);
  const allowed = () => asked("slayer:master-access", { player, master: { combat: 100, slayer: 1 }, allowed: false }).allowed;
  assert.equal(allowed(), false, "a new character is combat 3");
  player.getSkillManager().setMaxLevel(core.Skill.ATTACK, 20);
  player.getSkillManager().setMaxLevel(core.Skill.STRENGTH, 20);
  assert.equal(allowed(), true);
});

test("every weight names a task some master gives, unlisted ones drop out, and the refusal names level 5", (t) => {
  const Data = require("../plugins/skills/slayer/Data.Slayer");
  const league = require("../plugins/modes/data/leagues.json");
  const rules = (league.leagues ?? league)["4"].passives.slayerMasters;
  const names = new Set([...Data.get().masters.values()].flatMap((master) => master.tasks.map((entry) => entry.task.displayName)));
  assert.deepEqual(Object.keys(rules.weights).filter((name) => !names.has(name)), []);

  const player = character(t, 4);
  const weigh = (...list) => asked("slayer:task-weights", { player, master: 1, choices: list.map((displayName) => ({ task: { displayName }, weight: 9 })) })
    .choices.map((entry) => [entry.task.displayName, entry.weight]);
  assert.deepEqual(weigh("Cave Bugs", "Cows"), [["Cows", 1]]);
  assert.deepEqual(weigh("Cave Bugs"), [["Cave Bugs", 9]]);
  const Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
  assert.equal(Tasks.combatNeeded(player, { combat: 85, slayer: 1 }), 5);
});

test("cows, goblins, minotaurs and zombies stop at combat level 50, unless the master has nothing else", (t) => {
  const Data = require("../plugins/skills/slayer/Data.Slayer"), Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
  const outgrown = ["Cows", "Goblins", "Minotaurs", "Zombies"], turael = Data.get().masters.get(1);
  /** Turael's choices for a real player of combat level `combat`, of the tasks in `only` when given. */
  const choices = (type, combat, only) => {
    const player = character(t, type), skills = player.getSkillManager();
    if (type) player.setAttribute("league:areas", [1, 2]); // Misthalin and Karamja, as a new character has
    const melee = [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS];
    for (let level = 1; skills.getCombatLevel() < combat; level++) skills.setMaxLevel(melee[level % 4], 10 + (level >> 2));
    assert.equal(skills.getCombatLevel(), combat);
    const rows = Tasks.assignable(player, turael).filter((entry) => !only || only.includes(entry.task.displayName));
    return asked("slayer:task-weights", { player, master: 1, choices: rows }).choices.map((entry) => entry.task.displayName);
  };
  const given = (...args) => choices(...args).filter((name) => outgrown.includes(name)).sort();
  assert.deepEqual([given(4, 49), given(4, 50), given(null, 50)], [outgrown, [], outgrown]);
  assert.ok(choices(4, 50).length > 0);
  assert.deepEqual(choices(4, 50, ["Cows", "Rats"]), ["Rats"]);
  assert.deepEqual(choices(4, 50, ["Cows"]), ["Cows"], "never left without a task");
});
