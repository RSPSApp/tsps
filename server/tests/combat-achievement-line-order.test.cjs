// Run after `yarn build`: node --test tests/combat-achievement-line-order.test.cjs
// A kill's lines in live's order: the boss's own (kill count, fight duration), then the Combat Achievements it finished,
// then its loot, and the tier unlock a tick later; the bosses with another recorded order are named below. On the real core with every plugin loaded: real players, NPCs and
// boss fights, the death sent through the real dispatch. From rsprox 227/910596 tick 2649 (Vorkath), 227/910663 tick 799
// (Phantom Muspah), 241/911391 tick 1219 (Brutus), 227/910654 tick 8168 (Duke Sucellus), 3285 tick 18400 (Vardorvis), 227/910541
// tick 2184 and 910376 tick 13266 (Nex), 231/911269 tick 7267 (Royal Titans), 234/03274 tick 7044 (the Hueycoatl), 227/910264 ticks 5210-5211.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { MeleeCombatMethod } = require("../dist/game/content/combat/method/impl/MeleeCombatMethod");
const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
const Kills = require("../plugins/achievements/combatachievements/Kills.CombatAchievements");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");

let core, api, N;
let next = 9900;
let cycle = 90000;
/** player -> what they were told, "loot" when a kill's drops were rolled for them. */
const told = new Map();
/** Extra work inside the next death's dispatch, before every boss plugin has heard it. */
let during = null;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  N = core.NpcIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3262, 3294);
  PM.emitServerStartup({});
  api = PM.createApi("CombatAchievementLineOrderTest");
  api.onCustomEvent("npc-drops:roll", ({ player }) => told.get(player)?.push("loot"));
  api.onCustomEvent("combat-achievements:completed", ({ player, task }) => told.get(player)?.push(`event ${task.name}`));
  api.onNpcDeath((event) => { const work = during; during = null; work?.(event); });
});
after(() => PM.emitServerShutdown({}));

const tick = (n = 1) => { for (let i = 0; i < n; i++) { cycle += 1; core.TaskManager.process(); } };

function character(t, [x, y] = [3222, 3222]) {
  t.mock.method(World, "getProcessCycle", () => cycle);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`lineorder${player.getIndex()}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(x, y, 0));
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  told.set(player, []);
  const send = player.sendMessage.bind(player);
  player.sendMessage = (message, ...rest) => { told.get(player).push(String(message)); return send(message, ...rest); };
  t.after(() => {
    told.delete(player);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return player;
}

/** What the player was told, each line by its kind; a task by its name. */
function lines(player) {
  return told.get(player).map((line) => {
    const task = /combat task: <col=\w+>(.*?)<\/col>/.exec(line);
    if (task) return task[1];
    if (/kill count is/.test(line)) return "count";
    if (/Fight duration/.test(line)) return "duration";
    if (/Combat Achievement tasks to unlock (\w+) Tier/.test(line)) return "tier";
    if (/^You are eligible to take loot from/.test(line)) return "eligible";
    if (/The Hueycoatl dropped: /.test(line)) return "dropped";
    if (/^You were the MVP/.test(line)) return "mvp";
    return line === "loot" ? line : null;
  }).filter(Boolean);
}

function boss(id, player) {
  const npc = core.NPC.create(id, player.getLocation().clone());
  npc.setHitpoints(0);
  return npc;
}

function die(npc, killer, damagers = [killer]) {
  const at = npc.getLocation();
  PM.emitNpcDeath({ killer, npc, npcId: npc.getId(), damagers, lastDamager: killer, lastDamagerWeaponId: -1,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, remains: null });
}

/** The player's hit of `damage` on `npc`, landing next tick. */
function strike(player, npc, damage) {
  CombatFactory.addPendingHit(new PendingHit(player, npc, new MeleeCombatMethod(), { delay: 0, damage, rollAccuracy: false, experience: false, bypassProtectionPrayer: true }));
  cycle += 1;
  npc.getCombat().getHitQueue().process(cycle);
}

/** The quest finished, as a save has it. */
const finishQuest = (player, key, stage) => player.setAttribute(`quest.${key}.stage`, stage);
const setKills = (player, monster, kills) => Kills.setCount(player, Data.monsterNamed(monster), kills);
const done = (player, name) => Progress.isComplete(player, Data.taskNamed(name).id);

test("a boss with no plugin of its own: the kill count, the task, then the loot", (t) => {
  const player = character(t);
  setKills(player, "King Black Dragon", 9);
  die(boss(N.KING_BLACK_DRAGON, player), player);
  assert.deepEqual(lines(player), ["count", "King Black Dragon Novice", "loot"]);
  assert.match(told.get(player).join("\n"), /King Black Dragon kill count is: <col=ff0000>10</);
});

test("Vorkath: the count and the duration before every task, the ones her fight decides too", (t) => {
  const player = character(t);
  setKills(player, "Vorkath", 49);
  require("../plugins/bosses/vorkath/CombatAchievements.Vorkath").woke(player);
  cycle += 60;
  die(boss(8061, player), player);
  const told = lines(player);
  assert.deepEqual(told.slice(0, 2), ["count", "duration"]);
  assert.deepEqual([...told.slice(2, -1)].sort(), ["Faithless Encounter", "Vorkath Speed-Chaser", "Vorkath Speed-Runner", "Vorkath Veteran"]);
  assert.equal(told.at(-1), "loot");
});

test("the Maggot King and Zulrah: their first and 25th kill's tasks after both lines", (t) => {
  const player = character(t);
  const king = boss(N.MAGGOT_KING, player);
  king.__maggotKingSession = { player, spawnCycle: cycle - 100, ended: false, fightTicks: () => 200 };
  die(king, player);
  assert.deepEqual(lines(player).filter((line) => line !== "loot"), ["count", "duration", "Maggot Squasher"]);
  const other = character(t);
  other.setAttribute("zulrah:kills", 24);
  const zulrah = boss(N.ZULRAH, other);
  zulrah.__zulrahFight = { player: other, stage: "fight", zulrah, avoidableDamage: false, duration: () => 500, onZulrahDeath() {} };
  die(zulrah, other);
  assert.deepEqual(lines(other), ["count", "duration", "Zulrah Adept", "Perfect Zulrah", "loot"]);
});

test("the Phantom Muspah: its tasks between the count and the duration, as live sends them", (t) => {
  const player = character(t);
  const muspah = boss(N.PHANTOM_MUSPAH, player);
  muspah.__muspahFight = { player, startCycle: cycle - 200, finished() {} };
  die(muspah, player);
  assert.deepEqual(lines(player), ["count", "Phantom Muspah Adept", "duration", "loot"]);
});

const DT2_COMPLETE = 12;

/** A Desert Treasure II boss's own fight, started through its real site, at its killing blow. */
function siteFight(player, folder, name, Site) {
  Site.enter(player);
  const Common = require(`../plugins/bosses/${folder}/Common.${name}`);
  const sessionOf = Common.sessionOf ?? Site.sessionOf;
  for (let i = 0; i < 12 && !sessionOf(player)?.fight; i++) tick();
  const { fight } = sessionOf(player);
  assert.ok(fight, `${name}'s fight is there`);
  player.setNeedsPlacement(false);
  return fight;
}

for (const [folder, name] of [["dukesucellus", "DukeSucellus"], ["vardorvis", "Vardorvis"]]) {
  test(`${name}: the kill-count task after the duration, not between the two lines`, (t) => {
    const player = character(t);
    finishQuest(player, "desert_treasure_ii", DT2_COMPLETE);
    const fight = siteFight(player, folder, name, require(`../plugins/bosses/${folder}/Site.${name}`));
    fight.wake?.();
    tick(3);
    fight.fell();
    die(fight.boss, player);
    const order = lines(player);
    assert.deepEqual(order.slice(0, 2), ["count", "duration"]);
    assert.ok(order.indexOf(name === "Vardorvis" ? "Vardorvis Adept" : "Duke Sucellus Adept") > 1, order.join(", "));
    assert.equal(order.at(-1), "loot");
  });
}

test("Brutus: the count, the duration, the tasks, then the loot, though his plugin hears the death last", (t) => {
  const player = character(t, [3262, 3296]);
  finishQuest(player, "the_ides_of_milk", 22);
  player.setAttribute("ides-of-milk:dont-ask-again", 1);
  const at = new core.Location(3263, 3294, 0);
  const object = World.findCacheObject(player, core.ObjectIdentifiers.GATE_319, at);
  PM.emitCustomEvent("door:toggle", { player, object, objectId: object.getId(), definition: object.getDefinition(), location: at, clickType: 1, handled: false });
  let bull = null;
  for (let i = 0; i < 30 && !bull; i++) { tick(); bull = player.getArea()?.bull ?? null; }
  assert.ok(bull, "Brutus came");
  player.setNeedsPlacement(false);
  bull.setNeedsPlacement(false);
  strike(player, bull, bull.getHitpoints());
  die(bull, player);
  const order = lines(player);
  assert.deepEqual(order.slice(0, 2), ["count", "duration"]);
  assert.deepEqual(order.slice(2, -1).sort(), ["Beef vs Beef", "Brutus Novice", "Brutus Speed-Trialist", "Smarter than a Cow"]);
  assert.equal(order.at(-1), "loot");
});

test("a group kill: each fighter's count, then their task, then their own loot", (t) => {
  const one = character(t), two = character(t);
  die(boss(N.SCURRIUS_2, one), one, [one, two]);
  for (const player of [one, two]) {
    const order = lines(player);
    assert.deepEqual(order.slice(0, 2), ["count", "Scurrius Novice"]);
    assert.equal(order.filter((line) => line === "Scurrius Novice").length, 1);
  }
});

test("the tier a task reaches is told a tick later, once, and not to a player who has logged out", (t) => {
  const reach = (player) => {
    for (const task of Data.tiers()[0].tasks) if (task.name !== "Scurrius Novice") Progress.complete(player, task, { silent: true });
    die(boss(N.SCURRIUS_2, player), player);
  };
  const player = character(t), gone = character(t);
  reach(player);
  assert.ok(!lines(player).includes("tier"), "not on the kill's tick");
  reach(gone);
  gone.setRegistered(false);
  tick();
  assert.equal(lines(player).filter((line) => line === "tier").length, 1);
  tick(2);
  assert.equal(lines(player).filter((line) => line === "tier").length, 1);
  assert.ok(!lines(gone).includes("tier"));
  assert.equal(Progress.pendingAnnouncements(), 0);
});

test("the credit is not held: a task is done, once, as soon as its rule is met, and its event follows its line", (t) => {
  const player = character(t);
  const answers = [];
  during = () => {
    for (let i = 0; i < 2; i++) {
      const request = { player, task: "Barrows Novice" };
      PM.emitCustomEvent("combat-achievements:complete", request);
      answers.push(request.completed, done(player, "Barrows Novice"), lines(player).includes("Barrows Novice"));
    }
  };
  die(boss(N.COW, player), player);
  assert.deepEqual(answers, [true, true, false, false, true, false]);
  assert.deepEqual(lines(player).filter((line) => line !== "loot"), ["Barrows Novice"]);
  const all = told.get(player);
  assert.equal(all.filter((line) => line === "event Barrows Novice").length, 1);
  assert.ok(all.indexOf("event Barrows Novice") > all.findIndex((line) => line.includes("combat task")));
});

test("one death inside another, and a plugin that throws: nothing is lost and nothing waits past the outer death", (t) => {
  const player = character(t);
  setKills(player, "King Black Dragon", 9);
  during = () => {
    PM.emitCustomEvent("combat-achievements:complete", { player, task: "Barrows Novice" });
    die(boss(N.COW, player), null, []);
    assert.deepEqual(lines(player), [], "the inner death's end tells nothing of the outer kill");
    throw new Error("a plugin's own bug");
  };
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  die(boss(N.KING_BLACK_DRAGON, player), player);
  assert.deepEqual(lines(player).filter((line) => line !== "loot").sort(), ["Barrows Novice", "King Black Dragon Novice", "count"]);
  assert.equal(lines(player)[0], "count");
  PM.emitCustomEvent("combat-achievements:complete", { player, task: "Barrows Champion" });
  assert.equal(lines(player).at(-1), "Barrows Champion", "outside a death a task is told at once");
});

/** A fight that ends by its own clock rather than in the death's dispatch, reduced to what its real won() reads. */
const endedFight = (Fight, fields) => Object.assign(Object.create(Fight.prototype), { boss: null, owed: null, ...fields });

test("Nex: the count, the duration, the loot and the MVP line, then every task, for each player", (t) => {
  const player = character(t), other = character(t);
  const { Fight } = require("../plugins/bosses/nex/Fight.Nex");
  endedFight(Fight, {
    endTick: 400, contribution: new Map([[player, 2400], [other, 1000]]), musicPlayers: new Set(), deaths: 1, startPlayers: 4,
    arena: { area: null, private: false, inChamber: () => true }, players: () => [player, other], finish() {},
    record: { siphonHealed: false, hitBy: new Map([[player, new Set(["containment", "dash", "smash"])]]), coughing: new Set() },
  }).won(player.getLocation().clone());
  assert.deepEqual(lines(player), ["count", "duration", "loot", "mvp", "A siphon will solve this", "Nex Veteran"]);
  assert.deepEqual(lines(other), ["count", "duration", "loot", "A siphon will solve this", "Nex Veteran"]);
  // Nothing is held past the kill.
  PM.emitCustomEvent("combat-achievements:complete", { player, task: "Barrows Champion" });
  assert.equal(lines(player).at(-1), "Barrows Champion");
});

test("the Royal Titans: the tasks before \"You are eligible to take loot from ...\", for both players", (t) => {
  const Area = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
  const pair = [character(t), character(t)];
  const session = {
    area: { isDestroyed: () => false, add() {}, remove() {}, getPlayers: () => pair },
    owner: pair[0], players: pair, branda: null, eldric: null, spawnedAt: 0, over: false, respawnAt: 0,
    claimedBy: null, corpses: [], rows: new Set(), minions: new Set(), staticLocs: [], tileLocs: new Map(), pendingRows: [],
  };
  Area.spawnEncounter(session);
  const titans = [session.branda, session.eldric];
  for (const npc of titans) {
    const queue = World.getAddNPCQueue();
    if (queue.includes(npc)) queue.splice(queue.indexOf(npc), 1);
    World.getNpcs().add(npc);
    t.after(() => World.getNpcs().remove(npc));
  }
  for (const player of pair) {
    player.setLocation(session.branda.getLocation().clone());
    setKills(player, "Royal Titans", 9);
    player.setAttribute("royal-titans:kills", 9);
  }
  for (const npc of titans) die(npc, pair[0], pair);
  for (const player of pair) {
    const order = lines(player).filter((line) => line !== "loot");
    assert.deepEqual(order.slice(0, 2), ["count", "duration"]);
    assert.ok(order.length > 3, order.join(", "));
    assert.equal(order.indexOf("eligible"), order.length - 1, order.join(", "));
  }
});

test("the Hueycoatl: the count, the duration and the drop line before the tasks, and without a share the tasks still come", (t) => {
  const { killed } = require("../plugins/bosses/hueycoatl/Kills.Hueycoatl");
  const share = character(t), none = character(t);
  const head = boss(require("../plugins/bosses/hueycoatl/Shared.Hueycoatl").NPC.HEAD, share);
  const part = (amount) => ({ body: amount, head: amount, tail: amount });
  const fight = { head, spawnedAt: cycle - 200, joinedAt: new Map(), damage: new Map([[share, part(1300)], [none, part(1)]]) };
  killed({ fight, area: null, arenaPlayers: () => [share, none], tile: () => share.getLocation().clone(), graphic() {} });
  const order = lines(share);
  assert.deepEqual(order.filter((line, i) => order.indexOf(line) === i).slice(0, 4), ["count", "duration", "loot", "dropped"]);
  assert.ok(order.lastIndexOf("dropped") < order.indexOf("Hueycoatl Champion"), order.join(", "));
  assert.ok(order.includes("Hueycoatl Speed-Trialist"));
  assert.deepEqual(lines(none).slice(0, 3), ["count", "duration", "Hueycoatl Champion"]);
});
test("the Nightmare: the count, the duration, the tasks, then the loot", (t) => {
  const player = character(t);
  const { Fight } = require("../plugins/bosses/nightmare/Fight.Nightmare");
  endedFight(Fight, {
    boss: boss(N.THE_NIGHTMARE, player), phosani: false, tick: 900, startTick: 100, teamSize: 2,
    contribution: new Map([[player, { shield: 100, totems: 100 }]]), players: () => [player],
    dream: { present: () => [player], area: null, exitTile: () => player.getLocation() }, placeBarriers() {}, hideHud() {},
  }).won();
  const order = lines(player);
  assert.deepEqual(order.slice(0, 2), ["count", "duration"]);
  assert.ok(order.length > 3, order.join(", "));
  assert.equal(order.indexOf("loot"), order.length - 1);
});
