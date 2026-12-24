// Run after `yarn build`: node --test tests/slayer-partners-kills.test.cjs
//
// Slayer Partners, shared kills and the points split (#6960 phase 3; docs/slayer.md § Slayer Partners):
// every plugin loaded, real Players, kills through the real Tasks.npcKilled. Wiki, Slayer § Getting
// kills and § Reward points, and the update post:
// - a kill counts for both partners within 30 tiles on the same world; too far, the killer is told
//   (not in a solo private instance); a partner who has finished can't contribute;
// - points are the master's points in proportion to the player's own kills, a half rounded up;
//   a streak milestone's bonus is paid whole on top; under 20% of the task killed themself, no points
//   and no streak. The Wiki's worked example (Duradel, 150 elves) is played through as written.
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

const FILE = path.join(os.tmpdir(), "tsps-slayer-partners-kills.json");

let core, Data, State, Tasks, Storage, Partner, Store;

before(async () => {
  process.env.TSPS_SLAYER_PARTNERS_FILE = FILE;
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  core = PM.getCoreApi();
  Data = require("../plugins/skills/slayer/Data.Slayer");
  State = require("../plugins/skills/slayer/State.Slayer");
  Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
  Storage = require("../plugins/skills/slayer/Storage.Slayer");
  Partner = require("../plugins/skills/slayer/Partner.Slayer");
  Store = require("../plugins/skills/slayer/PartnerStore.Slayer");
});
after(() => PM.emitServerShutdown({}));

const online = [];
beforeEach(() => {
  try { fs.unlinkSync(FILE); } catch {}
  Store.reset();
  while (online.length) World.getPlayers().remove(online.pop());
});

let next = 9950;
/** A real, maxed player in the world at (x, y, z), messages and Slayer XP recorded. */
function player(name, x = 3200, y = 3200, z = 0) {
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
  p.setLocation(new core.Location(x, y, z));
  for (const skill of core.Skill.values()) {
    p.getSkillManager().setMaxLevel(skill, 99);
    p.getSkillManager().setCurrentLevels(skill, 99);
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

function leave(p) {
  World.getPlayers().remove(p);
  online.splice(online.indexOf(p), 1);
}

function pair(a, b) {
  Store.pair({ key: Partner.identity(a), name: a.getUsername() }, { key: Partner.identity(b), name: b.getUsername() });
}

/** The task "elves" from Duradel, `amount` of them, given to both as a partner task (what phase 2 sets). */
function sharedTask(a, b, amount, { master = 5, streak = 20 } = {}) {
  const task = [...Data.get().taskById.values()].find((t) => t.name === "elves");
  assert.ok(task, "the cache has the elves task");
  for (const p of [a, b]) {
    Tasks.clear(p);
    State.update(p,
      { slayer_master: master, slayer_target_bossid: 0, slayer_tasks_completed: streak },
      { slayer_count: amount, slayer_count_original: amount, slayer_target: task.id, slayer_area: 0 });
  }
  Tasks.setPartnerTask(a, Partner.identity(b));
  Tasks.setPartnerTask(b, Partner.identity(a));
  return task;
}

let elfId = null;
/** An attackable elf beside `near`, as the death event hands it over. */
function elf(near) {
  if (elfId == null) {
    const count = core.CacheDefinitions.getCounts().npcs;
    for (let id = 0; id < count && elfId == null; id++) {
      const type = core.CacheDefinitions.getNpc(id);
      if (!type?.name || !(type.actions ?? []).includes("Attack")) continue;
      if (Data.npcCountsFor([...Data.get().taskById.values()].find((t) => t.name === "elves").id, id, type.name)) elfId = id;
    }
  }
  const definition = core.NpcDefinition.forId(elfId);
  const at = near.getLocation();
  const location = new core.Location(at.getX() + 1, at.getY(), at.getZ());
  return {
    getId: () => elfId, isNpc: () => true, isPlayer: () => false, getIndex: () => 1,
    getLocation: () => location, getDefinition: () => definition, getCurrentDefinition: () => definition,
  };
}

/** `who` kills `times` elves. */
function kill(who, times = 1) {
  for (let n = 0; n < times; n++) Tasks.npcKilled({ killer: who, npc: elf(who), npcId: elfId });
}

const count = (p) => State.varp(p, "slayer_count");
const points = (p) => State.varbit(p, "slayer_points");
const streak = (p) => State.varbit(p, "slayer_tasks_completed");
const slayerXp = (p) => p.getSkillManager().getExperience(core.Skill.SLAYER);

test("a kill counts for both partners; only the killer gets the XP and the own-kill credit", () => {
  const a = player("pkboth1");
  const b = player("pkboth2", 3210, 3200);
  pair(a, b);
  sharedTask(a, b, 20);
  const xpA = slayerXp(a);
  const xpB = slayerXp(b);
  kill(a, 3);
  assert.equal(count(a), 17);
  assert.equal(count(b), 17, "B's task counts down with A's kills");
  assert.equal(Tasks.ownKills(a), 3);
  assert.equal(Tasks.ownKills(b), 0);
  assert.ok(slayerXp(a) > xpA);
  assert.equal(slayerXp(b), xpB, "Slayer XP is the killer's alone (Wiki)");
});

test("a saved phase-2 task preserves each player's personal progress on the first shared kill", () => {
  const a = player("pkolder1");
  const b = player("pkolder2");
  pair(a, b);
  sharedTask(a, b, 10);
  for (const p of [a, b]) {
    p.setAttribute(Tasks.OWN_KILLS_ATTRIBUTE, null);
    State.update(p, { slayer_modifier_id: Data.MODIFIER.QUANTITY, slayer_modifier_value: 2 },
      { slayer_count: 7 });
  }
  kill(a);
  assert.equal(Tasks.ownKills(a), 6);
  assert.equal(Tasks.ownKills(b), 5);
  kill(a, 6);
  assert.equal(points(a), 15);
  assert.equal(points(b), 6);
});

test("early credit and extra decrements count once for the killer and once per NPC for the partner", () => {
  const a = player("pkearly1");
  const b = player("pkearly2");
  pair(a, b);
  sharedTask(a, b, 10);
  const npc = elf(a);
  PM.createApi("pkearly").onCustomEvent("slayer:kill-credit", (event) => {
    if (event.npc === npc) event.extra = 2;
  });
  PM.emitCustomEvent("slayer:credit-kill", { player: a, npc });
  Tasks.npcKilled({ killer: a, npc });
  assert.equal(count(a), 7);
  assert.equal(Tasks.ownKills(a), 3);
  assert.equal(count(b), 9);
  assert.equal(Tasks.ownKills(b), 0);
});

test("30 tiles shares, 31 doesn't and tells the killer; another plane is too far too", () => {
  const a = player("pkfar1");
  const b = player("pkfar2", 3230, 3170);
  pair(a, b);
  sharedTask(a, b, 20);
  kill(a);
  assert.equal(count(b), 19, "exactly 30 tiles away (Chebyshev) still shares");
  b.setLocation(new core.Location(3231, 3200, 0));
  kill(a);
  assert.equal(count(a), 18);
  assert.equal(count(b), 19, "31 tiles: not shared");
  assert.ok(a.messages.includes(Partner.MESSAGE.TOO_FAR));
  b.setLocation(new core.Location(3200, 3200, 1));
  kill(a);
  assert.equal(count(b), 19, "same tile, another plane: not shared");
});

test("no share and no message: partner offline, partner's task done, stored, or the partnership dismissed", () => {
  const a = player("pknone1");
  const b = player("pknone2");
  pair(a, b);
  sharedTask(a, b, 20);
  leave(b);
  kill(a);
  assert.equal(count(b), 20, "offline");
  assert.ok(!a.messages.includes(Partner.MESSAGE.TOO_FAR), "nothing said for an absent partner (ours)");
  World.getPlayers().add(b);
  online.push(b);

  // B stores theirs: no longer a partner task (Wiki), so A's kills don't touch B's stored count.
  State.setVarbit(b, "slayer_unlock_storage", 1);
  assert.equal(Storage.store(b), true);
  kill(a);
  assert.equal(count(a), 18);
  assert.equal(Storage.stored(b).count, 20);

  // Dismissed: A's task is still marked, but the partnership is gone.
  sharedTask(a, b, 20);
  Store.unpair(Partner.identity(a));
  kill(a);
  assert.equal(count(b), 20);
});

test("a partner who has finished can't contribute, and their kills of the old task don't count", () => {
  const a = player("pkdone1");
  const b = player("pkdone2");
  pair(a, b);
  sharedTask(a, b, 5);
  kill(a, 2);
  assert.equal(count(b), 3);
  // B logs out; A finishes theirs alone.
  leave(b);
  kill(a, 3);
  assert.equal(count(a), 0);
  World.getPlayers().add(b);
  online.push(b);
  // A, finished, kills more: B's count stays.
  kill(a);
  assert.equal(count(b), 3);
  // B's own kills count for B only.
  kill(b);
  assert.equal(count(b), 2);
});

test("the Wiki's worked example: Duradel, 150 elves, 70/50 shared, then 30 each alone", () => {
  const you = player("pkwiki1");
  const partner = player("pkwiki2");
  pair(you, partner);
  // Your streak is not on a milestone; your partner's task is their 10th in a row.
  sharedTask(you, partner, 150);
  State.setVarbit(you, "slayer_tasks_completed", 20);
  State.setVarbit(partner, "slayer_tasks_completed", 9);
  kill(you, 70);
  kill(partner, 50);
  assert.equal(count(you), 30);
  assert.equal(count(partner), 30, "both have 120/150");
  // Your partner logs out; you kill 30 alone and finish: 100 of 150 is 2/3 of 15 = 10 points.
  leave(partner);
  kill(you, 30);
  assert.equal(points(you), 10);
  assert.equal(streak(you), 21);
  // They come back and kill their last 30: 80 of 150 is 8 points, plus the 10th task's 60 bonus = 68.
  World.getPlayers().add(partner);
  online.push(partner);
  kill(partner, 30);
  assert.equal(points(partner), 68);
  assert.equal(streak(partner), 10);
});

test("exactly half each is 8 of 15 (a half rounds up), for both", () => {
  const a = player("pkhalf1");
  const b = player("pkhalf2");
  pair(a, b);
  sharedTask(a, b, 10);
  for (let n = 0; n < 5; n++) {
    kill(a);
    kill(b);
  }
  assert.equal(count(a), 0);
  assert.equal(count(b), 0);
  assert.equal(points(a), 8);
  assert.equal(points(b), 8);
});

test("under a fifth killed themself: no points, no streak, no completed task; the other is paid", () => {
  const a = player("pkfifth1");
  const b = player("pkfifth2");
  pair(a, b);
  sharedTask(a, b, 10);
  const completed = [];
  const onCompleted = (event) => completed.push(event.player);
  PM.createApi("pkfifth").onCustomEvent("slayer:task-completed", onCompleted);
  kill(a, 9);
  kill(b, 1);
  // B: 1 of 10 is 10%: nothing.
  assert.equal(points(b), 0);
  assert.equal(streak(b), 20, "the streak stays");
  assert.ok(!b.messages.includes(Tasks.NOT_ENOUGH_SHARE));
  core.TaskManager.process();
  assert.equal(b.messages.at(-1), Tasks.NOT_ENOUGH_SHARE);
  assert.ok(!completed.includes(b));
  // A: 9 of 10 of 15 is 13.5, rounded up to 14.
  assert.equal(points(a), 14);
  assert.equal(streak(a), 21);
  assert.ok(completed.includes(a));
  // Exactly a fifth is enough.
  assert.equal(Tasks.contributed(2, 10), true);
  assert.equal(Tasks.contributed(1, 10), false);
});

test("the share's arithmetic: the Wiki's numbers, never more than the whole", () => {
  assert.equal(Tasks.partnerShare(15, 60, 100), 9);
  assert.equal(Tasks.partnerShare(15, 40, 100), 6);
  assert.equal(Tasks.partnerShare(15, 50, 100), 8);
  assert.equal(Tasks.partnerShare(15, 100, 150), 10);
  assert.equal(Tasks.partnerShare(15, 80, 150), 8);
  assert.equal(Tasks.partnerShare(15, 200, 150), 15);
});

test("a task of one's own is paid as before", () => {
  const a = player("pksolo1");
  sharedTask(a, a, 3);
  Tasks.setPartnerTask(a, null);
  kill(a, 3);
  assert.equal(points(a), 15);
});

test("in a private instance: a boss task is the killer's alone, and a solo instance says nothing", () => {
  const a = player("pkinst1");
  const b = player("pkinst2");
  pair(a, b);
  sharedTask(a, b, 20);
  const Instance = class extends core.PrivateArea {};
  const area = new Instance([]);
  area.add(a);
  // B outside A's solo instance: not shared, and no too-far line.
  kill(a);
  assert.equal(count(b), 20);
  assert.ok(!a.messages.includes(Partner.MESSAGE.TOO_FAR));
  // Both in it: an ordinary task is shared...
  area.add(b);
  kill(a);
  assert.equal(count(b), 19);
  // ...a boss task is not (review of PR #7113, finding 1: a real boss, so only the guard stops the share).
  const { bossId, npcId } = bossTarget();
  for (const p of [a, b]) {
    State.update(p, { slayer_target_bossid: bossId }, { slayer_count: 20, slayer_count_original: 20, slayer_target: Data.BOSS_TASK_ID });
  }
  Tasks.npcKilled({ killer: a, npc: npcBeside(a, npcId), npcId });
  assert.equal(count(a), 19, "the killer's own boss kill counts");
  assert.equal(count(b), 20, "the instanced boss kill is the killer's alone");
  assert.ok(!a.messages.includes(Partner.MESSAGE.TOO_FAR), "and nothing is said");
  // The same kill on the open map is shared: the guard is what kept B at 20 above.
  area.remove(a);
  area.remove(b);
  Tasks.npcKilled({ killer: a, npc: npcBeside(a, npcId), npcId });
  assert.equal(count(a), 18);
  assert.equal(count(b), 19);
});

// Wiki, Boss Slayer: "an additional 5,000 Slayer experience regardless of task length"; Slayer § Changes: a partner gets it
// only with a boss kill of their own.
test("a finished boss task gives 5,000 Slayer XP more, to a partner only if they killed the boss themself", () => {
  const xp = (p) => p.getSkillManager().getExperience(core.Skill.SLAYER);
  const { bossId, npcId } = bossTarget();
  const bossTask = (p, count) =>
    State.update(p, { slayer_target_bossid: bossId }, { slayer_count: count, slayer_count_original: count, slayer_target: Data.BOSS_TASK_ID });
  const killXp = (p) => {
    const before = xp(p);
    Tasks.npcKilled({ killer: p, npc: npcBeside(p, npcId), npcId });
    return xp(p) - before;
  };
  const alone = player("bosssolo");
  bossTask(alone, 2);
  const ordinary = killXp(alone);
  assert.ok(ordinary > 0);
  assert.equal(count(alone), 1);
  assert.equal(killXp(alone), ordinary + 5000);
  assert.equal(count(alone), 0);

  const [a, b] = [player("bosspair"), player("bossmate")];
  pair(a, b);
  sharedTask(a, b, 2);
  bossTask(a, 2);
  bossTask(b, 2);
  const start = xp(b);
  assert.equal(killXp(a), ordinary);
  assert.equal(killXp(a), ordinary + 5000);
  assert.deepEqual([count(a), count(b)], [0, 0], "both are done");
  assert.equal(xp(b), start, "no kill of their own, no bonus");

  sharedTask(a, b, 2);
  bossTask(a, 2);
  bossTask(b, 2);
  assert.equal(killXp(b), ordinary);
  const ownKill = xp(b);
  assert.equal(killXp(a), ordinary + 5000);
  assert.equal(xp(b), ownKill + 5000, "one kill of their own is enough");
});

/** A boss task and an attackable NPC that counts for it (Data.isBossNpc), as the death event hands it over. */
function bossTarget() {
  const total = core.CacheDefinitions.getCounts().npcs;
  for (const bossId of Data.get().bosses.keys()) {
    for (let id = 0; id < total; id++) {
      const type = core.CacheDefinitions.getNpc(id);
      if (type?.name && (type.actions ?? []).includes("Attack") && Data.isBossNpc(bossId, type.name)) return { bossId, npcId: id };
    }
  }
  throw new Error("no boss NPC counts for any boss task");
}

function npcBeside(near, id) {
  const definition = core.NpcDefinition.forId(id);
  const at = near.getLocation();
  const location = new core.Location(at.getX() + 1, at.getY(), at.getZ());
  return {
    getId: () => id, isNpc: () => true, isPlayer: () => false, getIndex: () => 2,
    getLocation: () => location, getDefinition: () => definition, getCurrentDefinition: () => definition,
  };
}

test("Mortimer's points modifier is split the same way (derived)", () => {
  const a = player("pkmort1");
  const b = player("pkmort2");
  pair(a, b);
  sharedTask(a, b, 10, { master: Data.MORTIMER });
  for (const p of [a, b]) State.update(p, { slayer_modifier_id: Data.MODIFIER.POINTS, slayer_modifier_value: 20 });
  kill(a, 6);
  kill(b, 4);
  assert.equal(points(a), 12, "60% of 20");
  assert.equal(points(b), 8, "40% of 20");
});
