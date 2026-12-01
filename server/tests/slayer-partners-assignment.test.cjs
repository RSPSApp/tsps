// Run after `yarn build`: node --test tests/slayer-partners-assignment.test.cjs
//
// Slayer Partners, shared assignment (#6960 phase 2; docs/slayer.md § Slayer Partners): every plugin
// loaded and real Players, so a task goes through the real Tasks/Choice/Storage paths and the real
// varps. Wiki, Slayer § Receiving a task: both partners get exactly the same assignment, from the tasks
// both can do; only the asking player's block list counts; at least 15 such tasks or none is given;
// both must be without a task; an absent partner ends the partnership after a warning; a stored task
// stops being a partner task; Mortimer's tasks are shared only with a partner who has unlocked him.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, after, beforeEach, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { World } = require("../dist/game/World");
const { PlayerSession } = require("../dist/net/PlayerSession");

const FILE = path.join(os.tmpdir(), "tsps-slayer-partners-assignment.json");

let core, Data, State, Tasks, Choice, Storage, Partner, Store, Masters;
/** Content's `slayer:task-available` answer for one player only (a league's locked areas), set per test. */
let refuseFor = null;

before(async () => {
  process.env.TSPS_SLAYER_PARTNERS_FILE = FILE;
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  core = PM.getCoreApi();
  Data = require("../plugins/skills/slayer/Data.Slayer");
  State = require("../plugins/skills/slayer/State.Slayer");
  Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
  Choice = require("../plugins/skills/slayer/Choice.Slayer");
  Storage = require("../plugins/skills/slayer/Storage.Slayer");
  Partner = require("../plugins/skills/slayer/Partner.Slayer");
  Store = require("../plugins/skills/slayer/PartnerStore.Slayer");
  Masters = require("../plugins/skills/slayer/Masters.Slayer");
  PM.createApi("SlayerPartnerAvailability").onCustomEvent("slayer:task-available", (request) => {
    if (refuseFor && request.player === refuseFor.player && refuseFor.refuse(request)) request.available = false;
  });
});
after(() => PM.emitServerShutdown({}));

const online = [];
beforeEach(() => {
  refuseFor = null;
  try { fs.unlinkSync(FILE); } catch {}
  Store.reset();
  while (online.length) World.getPlayers().remove(online.pop());
});

let next = 9900;
/** A real player in the world, every skill at `level` (Slayer at `slayer`), messages recorded. */
function player(name, { level = 99, slayer = level } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername(name);
  p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setDisplayName(name);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0));
  for (const skill of core.Skill.values()) {
    const value = skill === core.Skill.SLAYER ? slayer : (skill === core.Skill.HITPOINTS ? Math.max(10, level) : level);
    p.getSkillManager().setMaxLevel(skill, value);
    p.getSkillManager().setCurrentLevels(skill, value);
  }
  assert.equal(World.getPlayers().add(p), true);
  online.push(p);
  p.needsPlacement = false;
  p.setRegistered(true);
  p.messages = [];
  const sender = p.getPacketSender();
  const send = sender.sendMessage.bind(sender);
  sender.sendMessage = (text, ...rest) => { p.messages.push(String(text)); return send(text, ...rest); };
  return p;
}

/** Takes a player off the world, as a logout or a world hop does for `playerByKey`. */
function leave(p) {
  World.getPlayers().remove(p);
  online.splice(online.indexOf(p), 1);
}

function pair(a, b) {
  Store.pair({ key: Partner.identity(a), name: a.getUsername() }, { key: Partner.identity(b), name: b.getUsername() });
  assert.ok(Partner.partnerOf(a) && Partner.partnerOf(b));
}

const master = (name) => Data.masterForNpcName(name);
const TASK_VARPS = ["slayer_count", "slayer_count_original", "slayer_target", "slayer_area"];
const TASK_VARBITS = ["slayer_master", "slayer_target_bossid", "slayer_modifier_id", "slayer_modifier_value", "slayer_modifier_negative"];
const taskState = (p) => ({
  ...Object.fromEntries(TASK_VARPS.map((name) => [name, State.varp(p, name)])),
  ...Object.fromEntries(TASK_VARBITS.map((name) => [name, State.varbit(p, name)])),
});

/** A seeded stand-in for Math.random, so a test sees many different rolls but the same ones each run. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test("both partners get exactly the same task, marked as shared with each other", () => {
  const a = player("pasame1");
  const b = player("pasame2");
  pair(a, b);
  for (const name of ["Duradel", "Nieve", "Konar quo Maten", "Vannaka"]) {
    Tasks.clear(a);
    Tasks.clear(b);
    const result = Tasks.assign(a, master(name), seeded(name.length));
    assert.ok(result.line, `${name} gives a task: ${result.refused}`);
    assert.ok(State.varp(a, "slayer_count") > 0);
    assert.deepEqual(taskState(b), taskState(a), `${name}: the partner's task varps are the asker's`);
    assert.equal(Tasks.partnerTask(a), Partner.identity(b));
    assert.equal(Tasks.partnerTask(b), Partner.identity(a));
  }
  // Konar's area went to both (the loop's Konar task), and the partner is told what the task is.
  assert.ok(b.messages.some((m) => m.startsWith("Your Slayer partner pasame1 got you both a new task: ")), b.messages.join(" | "));
});

test("only tasks the partner can do too: their own Slayer level counts; fewer than 15 and none is given", () => {
  // Neither has done a quest, so the quest-gated rows are out for both: Vannaka has 23 rows for the asker.
  const a = player("palvl1");
  const low = player("palvl2", { level: 99, slayer: 40 });
  pair(a, low);
  const vannaka = master("Vannaka");
  const alone = Tasks.assignable(a, vannaka, null);
  const shared = Tasks.assignable(a, vannaka, low);
  assert.ok(shared.length >= Tasks.MIN_PARTNER_TASKS, `Slayer 40 still leaves ${shared.length}`);
  assert.ok(shared.length < alone.length, "the partner's Slayer level takes some rows out");
  for (const entry of shared) assert.ok(Data.taskLevel(entry.task.id) <= 40, entry.task.name);
  for (let seed = 1; seed <= 25; seed++) {
    Tasks.clear(a);
    Tasks.clear(low);
    assert.ok(Tasks.assign(a, vannaka, seeded(seed)).line);
    const taskId = State.varp(low, "slayer_target");
    assert.ok(shared.some((entry) => entry.task.id === taskId), `task ${taskId} is one both can do`);
  }

  // At Duradel the same kind of partner (Slayer 60) leaves 10: under 15, neither gets a task.
  Tasks.clear(a);
  Tasks.clear(low);
  const duradel = master("Duradel");
  const mid = player("palvl3", { level: 99, slayer: 60 });
  Store.unpair(Partner.identity(a));
  pair(a, mid);
  const count = Tasks.assignable(a, duradel, mid).length;
  assert.ok(count > 0 && count < Tasks.MIN_PARTNER_TASKS, `${count} shared`);
  assert.deepEqual(Tasks.assign(a, duradel, seeded(3)), { refused: Tasks.TOO_FEW_SHARED });
  assert.equal(Tasks.current(a), null);
  assert.equal(Tasks.current(mid), null);
  // Alone the asker has 15 there and would be given one: the refusal is the partner rule's.
  assert.ok(Tasks.assignable(a, duradel, null).length >= Tasks.MIN_PARTNER_TASKS);
});

test("a boss task needs Like a Boss on both sides; the asker's other unlocks are enough alone", () => {
  const a = player("paboss1");
  const b = player("paboss2");
  pair(a, b);
  const duradel = master("Duradel");
  const boss = [...Data.get().unlocks.values()].find((unlock) => unlock.name === "Like a Boss");
  const unlock = (p) => State.setVarp(p, "slayer_rewards_unlocks", State.varp(p, "slayer_rewards_unlocks") | (1 << boss.bit));
  const hasBossRow = (partner) => Tasks.assignable(a, duradel, partner).some((entry) => entry.task.id === Data.BOSS_TASK_ID);
  unlock(a);
  assert.equal(hasBossRow(null), true, "alone, the asker's unlock gives the row");
  assert.equal(hasBossRow(b), false, "a partner without it takes it out (changelog, 14 August 2024)");
  unlock(b);
  assert.equal(hasBossRow(b), true);
});

test("review 1: Turael's replacement under 15 shared tasks keeps the held task and the streak", () => {
  const a = player("parepl1");
  // A task of A's own (no partner yet), and a streak worth keeping.
  assert.ok(Tasks.assign(a, master("Duradel"), seeded(11)).line);
  State.setVarbit(a, "slayer_tasks_completed", 7);
  const held = taskState(a);
  const novice = player("parepl2", { level: 3, slayer: 1 });
  pair(a, novice);
  const turael = master("Turael");
  assert.ok(Tasks.assignable(a, turael, novice).length < Tasks.MIN_PARTNER_TASKS);
  // As the reviewer's probe calls it (the gate asked first), and with the gate asked inside.
  assert.equal(Masters.replaceTask(a, turael, Tasks.partnerFor(a, turael)), Tasks.TOO_FEW_SHARED);
  assert.equal(Masters.replaceTask(a, turael), Tasks.TOO_FEW_SHARED);
  assert.deepEqual(taskState(a), held, "the held task is untouched");
  assert.equal(State.varbit(a, "slayer_tasks_completed"), 7, "and so is the streak");
  assert.equal(Tasks.current(novice), null);
});

test("review 2: content's slayer:task-available is asked for the partner too (tasks, bosses, Konar's areas)", () => {
  const a = player("paavail1");
  const b = player("paavail2");
  pair(a, b);
  // Every task is closed to B: nothing both can do, so no task for either (the reviewer's probe).
  refuseFor = { player: b, refuse: () => true };
  const vannaka = master("Vannaka");
  assert.equal(Tasks.assignable(a, vannaka, b).length, 0);
  assert.ok(Tasks.assign(a, vannaka, seeded(1)).refused);
  assert.equal(Tasks.current(a), null);
  assert.equal(Tasks.current(b), null);

  // One task closed to B: never assigned to the pair, though A alone could get it.
  const closed = Tasks.assignable(a, vannaka, null)[0].task.id;
  refuseFor = { player: b, refuse: (request) => request.task?.id === closed };
  assert.ok(!Tasks.assignable(a, vannaka, b).some((entry) => entry.task.id === closed));
  assert.ok(Tasks.assignable(a, vannaka, null).some((entry) => entry.task.id === closed));

  // Bosses closed to B: with Like a Boss on both, the boss row still goes (no boss both can have).
  const duradel = master("Duradel");
  const boss = [...Data.get().unlocks.values()].find((unlock) => unlock.name === "Like a Boss");
  for (const p of [a, b]) State.setVarp(p, "slayer_rewards_unlocks", State.varp(p, "slayer_rewards_unlocks") | (1 << boss.bit));
  refuseFor = { player: b, refuse: (request) => request.bossId != null && request.bossId > 0 };
  const hasBossRow = () => Tasks.assignable(a, duradel, b).some((entry) => entry.task.id === Data.BOSS_TASK_ID);
  assert.equal(hasBossRow(), false);
  refuseFor = null;
  assert.equal(hasBossRow(), true);

  // Konar: B may have only one of each row's areas; every shared task is in an area open to B.
  const konar = master("Konar quo Maten");
  const allowedArea = new Map(konar.tasks.map((entry) => [entry.task.id, entry.areaRows[0]]));
  refuseFor = { player: b, refuse: (request) => request.area != null && Data.get().areas.get(allowedArea.get(request.task?.id)) !== request.area };
  let given = 0;
  for (let seed = 1; seed <= 15; seed++) {
    Tasks.clear(a);
    Tasks.clear(b);
    const result = Tasks.assign(a, konar, seeded(seed));
    if (!result.line) continue;
    given++;
    const taskId = State.varp(b, "slayer_target");
    const area = Data.get().areas.get(allowedArea.get(taskId));
    assert.equal(State.varp(b, "slayer_area"), area.id, `task ${taskId}: the area open to B`);
    assert.equal(State.varp(a, "slayer_area"), area.id);
  }
  assert.ok(given > 0, "Konar gave the pair tasks to check");
});

test("only the asking player's block list counts", () => {
  const a = player("pablk1");
  const b = player("pablk2");
  pair(a, b);
  const duradel = master("Duradel");
  const before = Tasks.assignable(a, duradel, b).map((entry) => entry.task.id);
  const blockedId = before.find((id) => id !== Data.BOSS_TASK_ID);
  const slot = core.CacheDefinitions.getVarbitId(`slayer_blocked_${duradel.blocks}_1`);
  // The partner's block doesn't take it out of the asker's list...
  b.getPacketSender().sendVarbit(slot, blockedId);
  assert.ok(Tasks.assignable(a, duradel, b).some((entry) => entry.task.id === blockedId));
  // ...the asker's own does.
  a.getPacketSender().sendVarbit(slot, blockedId);
  assert.ok(!Tasks.assignable(a, duradel, b).some((entry) => entry.task.id === blockedId));
});

test("a partner who still has a task: no task for either until both are without one", () => {
  const a = player("pahold1");
  const b = player("pahold2");
  pair(a, b);
  const duradel = master("Duradel");
  assert.ok(Tasks.assign(a, duradel, seeded(1)).line);
  // A cancels (only their own); B keeps theirs, so A can't take another.
  Tasks.clear(a);
  const kept = taskState(b);
  assert.deepEqual(Tasks.assign(a, duradel, seeded(2)), { refused: Partner.MESSAGE.PARTNER_HAS_TASK });
  assert.equal(Tasks.current(a), null);
  assert.deepEqual(taskState(b), kept, "the partner's task is untouched");
  // A partner waiting on Mortimer's roll counts the same.
  Tasks.clear(b);
  b.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("slayer_choose_rolled_master"), Data.MORTIMER);
  assert.deepEqual(Tasks.assign(a, duradel, seeded(3)), { refused: Partner.MESSAGE.PARTNER_HAS_TASK });
});

test("an absent partner: the first ask warns, the next ends the partnership and gives a task alone", () => {
  const a = player("paaway1");
  const b = player("paaway2");
  pair(a, b);
  leave(b);
  const duradel = master("Duradel");
  assert.deepEqual(Tasks.assign(a, duradel, seeded(1)), { refused: Partner.MESSAGE.AWAY_WARNING });
  assert.equal(Tasks.current(a), null);
  assert.ok(Partner.partnerOf(a), "a warning alone keeps the partnership");
  const result = Tasks.assign(a, duradel, seeded(2));
  assert.ok(result.line);
  assert.equal(Partner.partnerOf(a), null);
  assert.equal(Store.entryOf(Partner.identity(b)), null, "the offline partner's entry goes too");
  assert.ok(a.messages.includes(Partner.MESSAGE.ENDED_AWAY));
  assert.equal(Tasks.partnerTask(a), null, "the task is the player's alone");
  assert.equal(State.varp(b, "slayer_count"), 0);
});

test("the warning is per absence: a partner who comes back resets it", () => {
  const a = player("pawarn1");
  const b = player("pawarn2");
  pair(a, b);
  leave(b);
  const duradel = master("Duradel");
  assert.deepEqual(Tasks.assign(a, duradel, seeded(1)), { refused: Partner.MESSAGE.AWAY_WARNING });
  // B comes back and they share a task, then B leaves again: A is warned again rather than unpaired.
  World.getPlayers().add(b);
  online.push(b);
  assert.ok(Tasks.assign(a, duradel, seeded(2)).line);
  Tasks.clear(a);
  Tasks.clear(b);
  leave(b);
  assert.deepEqual(Tasks.assign(a, duradel, seeded(3)), { refused: Partner.MESSAGE.AWAY_WARNING });
  assert.ok(Partner.partnerOf(a));
});

test("a task alone, a cancel, a store or a swap drops the partner-task mark; the partner's stays", () => {
  const a = player("pamark1");
  const b = player("pamark2");
  pair(a, b);
  const duradel = master("Duradel");
  assert.ok(Tasks.assign(a, duradel, seeded(1)).line);
  State.setVarbit(a, "slayer_unlock_storage", 1);
  assert.equal(Storage.store(a), true);
  assert.equal(Tasks.partnerTask(a), null, "storing ends it");
  assert.equal(Tasks.partnerTask(b), Partner.identity(a), "the partner's own task is still shared");
  assert.equal(Storage.unstore(a), true);
  assert.equal(Tasks.partnerTask(a), null, "and an unstored task is no partner task (Wiki)");
  // A swap: the shared task goes into storage, the stored one comes out unmarked.
  Tasks.clear(a);
  Tasks.clear(b);
  assert.ok(Tasks.assign(a, duradel, seeded(2)).line);
  assert.equal(Storage.store(a), true);
  assert.equal(Tasks.partnerTask(a), null);
  // Cancelling (Tasks.clear, as Rewards' cancel does) ends it for the canceller only.
  Tasks.clear(b);
  assert.equal(Tasks.partnerTask(b), null);
  assert.equal(Store.entryOf(Partner.identity(a))?.partner, Partner.identity(b), "the partnership itself stays");
});

test("the mark is saved with the player (a persisted attribute)", () => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  assert.equal(PlayerSave.persistentAttributeKeys.has(Tasks.PARTNER_TASK_ATTRIBUTE), true);
});

test("Mortimer: the pick is shared with a partner who has unlocked him, modifier and all", () => {
  const a = player("pamort1");
  const b = player("pamort2");
  pair(a, b);
  const mortimer = master("Mortimer");
  assert.ok(Choice.roll(a, mortimer, seeded(4)) > 0);
  Choice.pick({ player: a, slot: 0 });
  assert.ok(Tasks.current(a), "the pick is set");
  assert.deepEqual(taskState(b), taskState(a), "the partner's task, modifier included, is the pick");
  assert.equal(Tasks.partnerTask(b), Partner.identity(a));
});

test("Mortimer: not shared with a partner who hasn't unlocked him, and a new roll waits on a partner's task", () => {
  const a = player("pamort3");
  const b = player("pamort4", { level: 60, slayer: 60 });
  pair(a, b);
  const mortimer = master("Mortimer");
  assert.equal(Tasks.meetsMaster(b, mortimer), false, "below his combat and Slayer levels");
  assert.ok(Choice.roll(a, mortimer, seeded(5)) > 0);
  Choice.pick({ player: a, slot: 0 });
  assert.ok(Tasks.current(a));
  assert.equal(Tasks.current(b), null, "not shared");
  assert.equal(Tasks.partnerTask(a), null);
  assert.ok(Partner.partnerOf(a), "the partnership stays");

  // A partner who has unlocked him and holds a task: the gate refuses a new roll.
  const c = player("pamort5");
  const d = player("pamort6");
  pair(c, d);
  assert.ok(Tasks.assign(d, master("Duradel"), seeded(6)).line);
  Tasks.clear(c);
  assert.equal(Tasks.partnerFor(c, mortimer).refused, Partner.MESSAGE.PARTNER_HAS_TASK);
});

test("an absent partner doesn't warn at Mortimer: the roll's own rule ends the partnership", () => {
  const a = player("pamort7");
  const b = player("pamort8");
  pair(a, b);
  leave(b);
  const mortimer = master("Mortimer");
  assert.deepEqual(Tasks.partnerFor(a, mortimer), { partner: null, refused: null });
  assert.ok(Choice.roll(a, mortimer, seeded(7)) > 0);
  assert.equal(Partner.partnerOf(a), null, "slayer:tasks-rolled ended it (#6971)");
});

test("without a partner nothing changes: the gate answers nothing and the task is unmarked", () => {
  const a = player("pasolo1");
  assert.deepEqual(Tasks.partnerFor(a, master("Duradel")), { partner: null, refused: null });
  assert.equal(Tasks.partnered(a), false);
  assert.ok(Tasks.assign(a, master("Duradel"), seeded(8)).line);
  assert.equal(Tasks.partnerTask(a), null);
});
