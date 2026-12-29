// Run after `yarn build`: node --test tests/league-tasks.test.cjs
// League tasks (docs/leagues.md, Tasks): the catalog the client is sent, the task list's captured
// flow and filters, the award triggers (kills, levels, quests), the completion bits, the command,
// and that a main character sees none of it.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameConstants } = require("../dist/game/GameConstants");
const { Skill } = require("../dist/game/model/Skill");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");

const catalog = require("../plugins/modes/data/league-tasks.json");
const list = require("../plugins/modes/data/league-task-list.json");

const TASKS = 657;
const SIDE_PANEL = 656;
const FLOATER = (161 << 16) | 18;
const OP1 = 1 << 1;
const uid = (group, child) => (group << 16) | child;
const TRL = catalog.leagues["4"].tasks;
const indexOf = (id) => TRL.findIndex((task) => task.id === id);
const bitVarp = (index) => completionVarps()[Math.floor(index / 32)];
function completionVarps() {
  const varps = [];
  for (const [first, last] of list.completionVarps) for (let id = first; id <= last; id++) varps.push(id);
  return varps;
}

let core;
let api;
const hooks = {};
const custom = {};
const emitted = [];
const completedQuests = new Set();
let worldLeague = 4; // the world's pluginConfig league:type (Trailblazer Reloaded)

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  GameConstants.setWorldProfile("league"); // a league world
  const lists = {};
  const on = (name) => (handler) => {
    (lists[name] ??= []).push(handler);
    hooks[name] = (event) => {
      let result;
      for (const attached of lists[name]) {
        const answer = attached(event);
        if (answer !== undefined) result = answer;
      }
      return result;
    };
  };
  api = new Proxy({
    core,
    persistAttribute() {},
    getSkillManager: () => SkillManager,
    getPluginConfig: (key, fallback) => (key === "league:type" ? worldLeague : fallback),
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    registerCommand: (name, handler) => (hooks[`command:${name}`] = handler),
    onInterfaceActionButton: (ids, handler) => {
      for (const id of [].concat(ids)) on(`button:${id}`)(handler);
    },
    onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)),
    emitCustomEvent: (name, payload) => {
      emitted.push([name, payload]);
      for (const handler of custom[name] ?? []) handler(payload);
    },
  }, { get: (target, key) => (key in target ? target[key] : on(String(key))) });
  // Stands in for QuestRuntime's answer.
  custom["quest:is-complete"] = [(request) => { request.complete = completedQuests.has(request.name); }];
  require("../plugins/modes/Base.LeagueMode").register(api);
  require("../plugins/modes/Points.LeagueMode").register(api);
  require("../plugins/modes/Tasks.LeagueMode").register(api);
});

/** A real player whose packets are recorded in order; logged in as a new character of `profile`. */
function character(name, profile = "league", { login = true } = {}) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile(profile);
  const sent = { messages: [], varbits: new Map(), varps: new Map(), order: [], subs: [], flags: [], content: [], removals: 0, closed: [] };
  const sender = new Proxy({}, {
    get: (target, key) => {
      switch (key) {
        case "sendVarbit": return (id, value) => (sent.varbits.set(id, value), sent.order.push(["varbit", id, value]), sender);
        case "sendConfig": return (id, value) => (sent.varps.set(id, value), sent.order.push(["varp", id, value]), sender);
        case "sendSubInterface": return (...args) => (sent.subs.push(args), sender);
        case "sendInterface": return (group) => (sent.subs.push(["main", group]), sender);
        case "sendInterfaceFlagsRange": return (...args) => (sent.flags.push(args), sender);
        case "sendContentData": return (source, datasets) => (sent.content.push(datasets), sender);
        case "sendInterfaceRemoval": return () => (sent.removals++, sender);
        case "closeInterface": return (group) => (sent.closed.push(group), sent.order.push(["close", group]), sender);
        case "sendInterfaceScript": return (id, args = []) => (sent.order.push(["script", id, ...args]), sender);
        default: return () => sender;
      }
    },
  });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => (sent.messages.push(text), sent.order.push(["message", text]));
  if (login) hooks.onPlayerLogin({ player, username: name, isNewAccount: true, profile });
  return Object.assign(player, { sent });
}

const dataset = (player, key) => player.sent.content.flatMap((datasets) => datasets).filter((entry) => entry.key === key).at(-1)?.rows;
const completed = (player) => Object.keys(player.getAttribute("league:tasks") ?? {});
const points = (player) => { const query = { player, points: 0, tasks: 0 }; for (const handler of custom["league:points"]) handler(query); return query.points; };
const npc = (name) => ({ getCurrentDefinition: () => ({ getName: () => name }), getMaxHitpoints: () => 10 });
const kill = (player, name) => hooks.onNpcDeath({ killer: player, npc: npc(name), npcId: 0, location: { x: 0, y: 0, z: 0 } });

test('Echo-marked forms never satisfy ordinary same-name league kill tasks', () => {
  const player=character('EchoNoNormal'),target=npc('Guard');
  target.getAttribute=key=>key==='echo-boss:encounter'?{boss:'fixture',token:'token'}:null;
  hooks.onNpcDeath({killer:player,npc:target,npcId:0,location:{x:0,y:0,z:0}});
  const completed=()=>require('../plugins/modes/leaguetasks/Common.LeagueTasks').completedIds(player);
  assert.equal(completed().includes('defeat-a-guard'),false);
  kill(player,'Guard');assert.equal(completed().includes('defeat-a-guard'),true,'ordinary kill remains eligible');
});
function setLevel(player, skill, level) {
  const skills = player.getSkillManager();
  const previous = skills.getMaxLevel(skill);
  skills.setExperiences(skill, SkillManager.getExperienceForLevel(level), false);
  skills.setMaxLevels(skill, level, false);
  skills.setCurrentLevels(skill, level, false);
  return previous;
}
const levelUp = (player, skill, level) => hooks.onPlayerLevelUp({ player, skill, oldLevel: setLevel(player, skill, level), newLevel: level });

test("Demonic Pacts counts completed boss sets only and credits Hotfoot output", () => {
  const previous = worldLeague;
  worldLeague = 6;
  const player = character("parity-completions");
  const before = custom["combat-achievements:summary"];
  let bosses = [];
  custom["combat-achievements:summary"] = [summary => Object.assign(summary, { monsters: ["Giants", "Wyrms", ...bosses], bosses })];
  try {
    for (const handler of custom["combat-achievements:completed"]) handler({ player });
    assert.ok(!completed(player).includes("complete-all-tasks-for-1-boss"));
    bosses = ["King Black Dragon"];
    for (const handler of custom["combat-achievements:completed"]) handler({ player });
    assert.ok(completed(player).includes("complete-all-tasks-for-1-boss"));
    assert.ok(!completed(player).includes("complete-all-tasks-for-3-bosses"));
    for (const handler of custom["skills:produced"]) handler({ player, itemId: core.ItemIdentifiers.RUNITE_BAR, kind: "hotfoot", amount: 1 });
    assert.ok(completed(player).includes("smelt-a-runite-bar"));
  } finally {
    custom["combat-achievements:summary"] = before;
    worldLeague = previous;
  }
});

test("the Demonic Pacts perfect Brimhaven task uses the awarded ticket streak", () => {
  const previous = worldLeague;
  worldLeague = 6;
  try {
    const player = character("brimhaven-streak");
    const id = "receive-30-agility-arena-tickets-with-no-mistakes";
    emit("brimhaven-agility-arena:streak", { player, tickets: 28 });
    assert.ok(!completed(player).includes(id));
    emit("minigame:points", { player, minigame: "brimhaven-vouchers", points: 100 });
    assert.ok(!completed(player).includes(id));
    emit("brimhaven-agility-arena:streak", { player, tickets: 30 });
    assert.ok(completed(player).includes(id));
  } finally {
    worldLeague = previous;
  }
});

test("the catalog is sound: the Wiki's counts and points, unique ids, verified triggers", () => {
  const expected = {
    1: { tiers: [88, 120, 87, 98, 102], medium: 50, total: 91080 },
    // Trailblazer League (2020), from the offline Wiki: 963 tasks, 115,770 points (docs/plans/leagues-ii.md).
    2: { tiers: [202, 254, 223, 253, 31], medium: 50, total: 115770 },
    // Shattered Relics, from the offline Wiki (/Tasks): Beginner 61 + Easy 158 are tier 1 at 5 points, then 25 / 50 / 125 / 250.
    3: { tiers: [219, 314, 330, 336, 61], medium: 25, total: 82695 },
    4: { tiers: [269, 390, 385, 390, 46], medium: 40, total: 145490 },
    5: { tiers: [224, 536, 437, 345, 47], medium: 30, total: 141080 },
    // Demonic Pacts: the cache's own list less its one row not in the league (Equip a Dragon Crossbow).
    6: { tiers: [213, 513, 449, 371, 46], medium: 30, total: 146040, pacts: 79 },
  };
  const kinds = new Set(["kill", "level", "any-level", "level-up", "total-level", "base-level", "combat-level", "quest", "equip", "equip-all", "produce", "hunt", "pickpocket", "clue", "experience", "diary", "ca-tier", "ca-count", "ca-points", "ca-bosses", "ca-boss", "agility-laps", "equip-each", "equip-count", "eat", "drink", "eat-heal", "burn", "burn-food", "bury", "cast", "steal", "pick", "pick-each", "collection-log", "check-health", "equip-any-set", "slayer-tasks", "superior-kills", "temple-trek", "pest-control", "prayer", "prayer-restore", "pet", "tempoross", "open-chest", "plant", "harvest", "foundry", "plunder-chest", "sepulchre-floor", "rumours", "random-event", "totem", "dummy", "gather-with", "enter", "teleport", "rifts", "tob", "emote", "take", "pickpocket-loot", "bird-nest", "buy", "alch", "kill-each", "bank", "npc-op", "object-op", "item-op", "shortcut", "deed", "kill-any-with", "kill-any-one", "ca-complete", "obtain", "obtain-all", "haircut", "agility-tickets", "agility-ticket-streak", "coin-pouch", "archery-target", "miscellania", "colosseum-glory", "motherlode-nuggets", "nest-seed"]);
  // The agility plugin's course keys (and Yama's stepping stones, the Leagues lair's own course).
  const courseDir = path.join(__dirname, "../plugins/skills/agility/courses");
  const courseKeys = new Set(["yama-stepping-stones", ...require("fs").readdirSync(courseDir)
    .flatMap((file) => [...require("fs").readFileSync(path.join(courseDir, file), "utf8").matchAll(/^\s*key: "([^"]+)"/gm)].map((match) => match[1]))]);
  const npcNames = new Set();
  const creditedNames = new Set();
  // The cache's own list (enum 5950's rows): a task it has by name takes its category.
  const cacheRows = new Map();
  const cacheByPosition = new Map();
  for (const [position, rowId] of CacheDefinitions.getEnumValues(5950)) {
    const row = CacheDefinitions.getDbRow(rowId);
    if (row) cacheRows.set(String(row.columns.get(0)?.[0]).toLowerCase(), row);
    if (row) cacheByPosition.set(position, row);
  }
  assert.ok(cacheRows.size > 1500, "the cache's task list");
  for (const [type, league] of Object.entries(catalog.leagues)) {
    const { tasks } = league;
    assert.deepEqual([1, 2, 3, 4, 5].map((tier) => tasks.filter((task) => task.tier === tier).length), expected[type].tiers, `Wiki: ${league.name}'s tasks per tier`);
    assert.equal(tasks.reduce((sum, task) => sum + task.points, 0), expected[type].total, `Wiki: ${league.name}'s total points`);
    assert.equal(tasks.find((task) => task.tier === 2).points, expected[type].medium);
    assert.equal(new Set(tasks.map((task) => task.id)).size, tasks.length, "ids are unique");
    assert.ok(tasks.length <= 1984, "within the client's completion bits");
    if (league.fromCache) {
      // The cache's own list, in its order: a task's position is its completion bit and its row.
      assert.equal(type, "6", "Demonic Pacts is the league this cache carries");
      for (let i = 1; i < tasks.length; i++) assert.ok(tasks[i - 1].position < tasks[i].position, "in the cache's order");
      for (const task of tasks) {
        const row = cacheByPosition.get(task.position);
        assert.equal(task.name, row.columns.get(0)?.[0], `${task.id}: the cache's name at ${task.position}`);
        // A row without a column reads the table's default, -1 (one row has no category).
        assert.deepEqual([task.tier, task.area, task.category], [32, 36, 35].map((column) => row.columns.get(column)?.[0] ?? -1), task.id);
        assert.equal(task.wikiId, task.position, `${task.id}: the Wiki's id is the cache position`);
      }
      assert.equal(tasks.filter((task) => task.pactTask).length, expected[type].pacts, "the Wiki's pact tasks");
    } else {
      for (let i = 1; i < tasks.length; i++) assert.ok(tasks[i - 1].tier <= tasks[i].tier, "sorted by tier");
    }
    for (const task of tasks) {
      assert.ok(([1, 2, 3, 4, 5, 6].includes(task.category) || (league.fromCache && task.category === -1)) && Object.values(catalog.areas).includes(task.area), task.id);
      if (league.eraCache) {
        // The league's own cache (league-tasks-era-cache.test.cjs pins what it corrected).
        assert.equal(task.categorySource, "era", task.id);
      } else if (type === "1" || type === "3") {
        // Twisted and Shattered use their own categories, not the current league cache.
        assert.equal(task.categorySource, "rule", task.id);
      } else {
        const cached = cacheRows.get(task.name.toLowerCase());
        assert.equal(task.categorySource, cached ? "cache" : "rule", task.id);
        if (cached) assert.equal(task.category, cached.columns.get(35)?.[0] ?? -1, `${task.id}: the cache's category (the table's -1 without one)`);
      }
      if (task.trigger) {
        assert.ok(kinds.has(task.trigger.kind), `${task.id}: ${task.trigger.kind}`);
        for (const course of task.trigger.courses ?? []) assert.ok(courseKeys.has(course), `${task.id}: course ${course}`);
        if (task.trigger.kind === "kill") {
          assert.ok(Array.isArray(task.trigger.npcs) && task.trigger.npcs.length > 0, task.id);
          // A credited completion is a name a plugin credits through combat-achievements:kill, not an NPC's.
          for (const npc of task.trigger.npcs) (task.trigger.credited ? creditedNames : npcNames).add(npc);
        }
        if (task.trigger.kind === "kill-each") for (const npc of Object.keys(task.trigger.npcs)) npcNames.add(npc);
        if (task.trigger.kind === "kill-any-one") for (const npc of task.trigger.npcs) npcNames.add(npc);
        if (task.trigger.kind === "level") assert.ok(Skill[task.trigger.skill] instanceof Skill, task.id);
        // A named place: the catalog's own bounds, boxes of tiles.
        if (task.trigger.place !== undefined) assert.ok(catalog.places[task.trigger.place]?.rects.every((rect) => rect.length === 4 && rect[0] <= rect[2] && rect[1] <= rect[3]), `${task.id}: place ${task.trigger.place}`);
      }
    }
  }
  const cacheNames = new Set();
  for (let id = 0; cacheNames.size < 20000 && id < 20000; id++) {
    try { cacheNames.add(CacheDefinitions.getNpc(id)?.name); } catch { break; }
  }
  for (const name of npcNames) assert.ok(cacheNames.has(name), `a cache NPC is called "${name}"`);
  const crediting = ["minigames", "bosses"].flatMap((dir) => require("fs").readdirSync(path.join(__dirname, "../plugins", dir), { recursive: true })
    .filter((file) => String(file).endsWith(".js")).map((file) => require("fs").readFileSync(path.join(__dirname, "../plugins", dir, String(file)), "utf8")))
    .filter((text) => text.includes("combat-achievements:kill")).join("\n");
  for (const name of creditedNames) assert.ok(crediting.includes(`"${name}"`), `a minigame credits "${name}"`);
});

test("login sends the league's catalog as enum and DB row overrides, the completion varps and the saved filters", () => {
  const league = character("catalog");
  assert.equal(league.sent.content.length, 1, "one payload from LeagueMode's single sender");
  assert.deepEqual(league.sent.content[0].map((entry) => entry.key), ["structOverrides", "enumOverrides", "dbRowOverrides", "leagueLockedAreas"], "the whole set, every dataset");
  const enums = dataset(league, "enumOverrides");
  const rows = dataset(league, "dbRowOverrides");
  const taskEnum = enums.find((row) => row.enumId === 5950);
  assert.equal(taskEnum.entries.length, 1480, "every Trailblazer Reloaded task, in order");
  assert.deepEqual(taskEnum.entries[35], [35, 340035], "position -> its row id");
  assert.deepEqual(enums.find((row) => row.enumId === 2671).entries, [[1, 10], [2, 40], [3, 80], [4, 200], [5, 400]], "Trailblazer Reloaded's tier points over the cache's Raging Echoes ones");
  assert.equal(rows.length, 1480);
  const goblin = rows.find((row) => row.rowId === 340000 + indexOf("defeat-a-goblin"));
  assert.equal(goblin.tableId, 118);
  assert.deepEqual(goblin.columns, { 0: ["Defeat a Goblin"], 1: ["Defeat a Goblin. After all, this still isn't the Goblin League."], 32: [1], 34: [1], 35: [2], 36: [0] });
  for (const varp of completionVarps()) assert.equal(league.sent.varps.get(varp), 0, `completion varp ${varp}`);
  assert.equal(completionVarps().length, 62);
  for (const filter of Object.values(list.filters)) assert.equal(league.sent.varbits.get(filter.varbit), 0, `filter varbit ${filter.varbit}`);
  assert.deepEqual(completed(league), [], "a new character has done nothing yet, Agility 10 included (its first-level tasks exclude the starting skills)");

  worldLeague = 5;
  const echoes = character("echoes");
  worldLeague = 4;
  assert.equal(dataset(echoes, "enumOverrides").find((row) => row.enumId === 5950).entries.length, 1589);
  assert.deepEqual(dataset(echoes, "enumOverrides").find((row) => row.enumId === 2671).entries[1], [2, 30]);
  assert.equal(dataset(echoes, "dbRowOverrides")[0].rowId, 350000, "a league's rows have their own ids");
});

test("Demonic Pacts, the cache's own league: no catalog overrides, and a task's bit is its cache position", () => {
  worldLeague = 6;
  const pacts = character("pacts");
  worldLeague = 4;
  assert.equal(dataset(pacts, "enumOverrides")?.find((row) => row.enumId === 5950), undefined, "the client's own task enum stands");
  // Only the row rev 243 added after the league (no Wiki row), sent as not in this league so the
  // list script (9428, column 34) hides it; every other column as the cache has it.
  assert.deepEqual(catalog.leagues["6"].hiddenRows, [{ position: 1593, rowId: 17314, name: "Reach Level 99 Sailing" }]);
  const rows = dataset(pacts, "dbRowOverrides") ?? [];
  assert.deepEqual(rows.map((row) => row.rowId), [17314], "and its own rows, but for the one it hides");
  const cached = CacheDefinitions.getDbRow(17314);
  const expected = Object.fromEntries([...cached.columns].map(([column, values]) => [column, [...values]]));
  expected[list.columns.inCurrentLeague] = [0];
  assert.deepEqual(rows[0], { rowId: 17314, tableId: list.table, columns: expected });
  assert.equal(cached.columns.get(list.columns.inCurrentLeague)[0], 1, "the cache itself still lists it");
  assert.ok(!catalog.leagues["6"].tasks.some((task) => task.position === 1593), "no task for it");
  const giant = catalog.leagues["6"].tasks.find((task) => task.id === "defeat-a-hill-giant");
  const last = catalog.leagues["6"].tasks.at(-1);
  assert.deepEqual([last.position, catalog.leagues["6"].tasks.length], [1592, 1592], "past the one row the cache leaves out of the league, a task keeps its cache position");
  kill(pacts, "TzTok-Jad");
  kill(pacts, "TzHaar-Ket-Rak");
  assert.deepEqual(completed(pacts), [], "a Fight Cave monster and Ket-Rak are not the city's TzHaar");
  kill(pacts, "TzHaar-Xil");
  assert.deepEqual(completed(pacts), ["defeat-a-tzhaar"]);
  assert.equal(emitted.filter(([name, payload]) => name === "league:task-completed" && payload.id === "defeat-a-tzhaar").at(-1)[1].pactTask, true);
  kill(pacts, "Hill Giant");
  assert.deepEqual(completed(pacts), ["defeat-a-tzhaar", "defeat-a-hill-giant"]);
  const gwdBosses = ["Kree'arra", "General Graardor", "Commander Zilyana", "K'ril Tsutsaroth", "Nex"];
  assert.deepEqual(catalog.leagues["6"].tasks.find((task) => task.id === "defeat-any-god-wars-dungeon-boss-100-times").trigger, { kind: "kill-any-one", npcs: gwdBosses, count: 100 }, "one of them 100 times, not the group's total");
  assert.deepEqual(catalog.leagues["6"].tasks.find((task) => task.id === "defeat-any-god-wars-dungeon-boss-250-times").trigger, { kind: "kill-any-one", npcs: gwdBosses, count: 250 });
  assert.deepEqual(catalog.leagues["6"].tasks.find((task) => task.id === "defeat-any-god-wars-dungeon-boss-500-times").trigger, { kind: "kill", npcs: gwdBosses, count: 500 });
  assert.deepEqual(catalog.leagues["6"].tasks.find((task) => task.id === "equip-all-zenyte-jewelry").trigger, { kind: "equip-each", items: [["Amulet of torture", "Amulet of torture (or)"], ["Necklace of anguish", "Necklace of anguish (or)"], ["Tormented bracelet", "Tormented bracelet (or)"], ["Ring of suffering", "Ring of suffering (i)", "Ring of suffering (r)", "Ring of suffering (ri)"]] }, "the amulet and the necklace share the neck slot, so the four are gathered over time");
  assert.deepEqual(catalog.leagues["6"].tasks.find((task) => task.id === "restore-75-prayer-points-at-an-altar").trigger, { kind: "prayer-restore", amount: 75, count: 1 });
  assert.equal(pacts.sent.varps.get(bitVarp(giant.position)), 1 << (giant.position % 32), "the bit the client's script 9470 reads");
  assert.equal(pacts.sent.messages.at(-1), "Congratulations, you've completed an easy task: <col=FE206A>Defeat a Hill Giant</col>.", "in the league's colour");
});

test("View Tasks opens the list with the captured events; the dropdowns set and keep their filter varbits", () => {
  const league = character("viewer");
  assert.equal(hooks[`button:${uid(TASKS, 37)}`]({ player: league, slot: 3 }), false, "a dropdown click before View Tasks is ignored");
  const payloads = league.sent.content.length;
  assert.equal(hooks[`button:${uid(SIDE_PANEL, 36)}`]({ player: league }), true);
  assert.equal(league.sent.content.length, payloads + 1, "the content payload again, in case the client reloaded");
  assert.equal(dataset(league, "dbRowOverrides").length, 1480);
  assert.equal(league.sent.removals, 1, "the main modal is closed first");
  assert.deepEqual(league.sent.subs.at(-1), [FLOATER, TASKS, 1], "league_tasks in the toplevel floater as an overlay");
  assert.deepEqual(league.sent.flags, [
    [uid(TASKS, 37), 1, 7, OP1], [uid(TASKS, 42), 1, 4, OP1], [uid(TASKS, 41), 1, 4, OP1], [uid(TASKS, 38), 1, 8, OP1], [uid(TASKS, 39), 1, 15, OP1], [uid(TASKS, 40), 1, 7, OP1],
    [uid(TASKS, 18), 0, 1480, OP1], [uid(TASKS, 6), 10, 18, OP1],
  ], "if_setevents as captured, in the Leagues VI order, on this cache's dropdown lists and rows (the rows up to the task count)");
  assert.equal(hooks[`button:${uid(TASKS, 37)}`]({ player: league, slot: 3 }), true);
  assert.equal(league.sent.varbits.get(10033), 2, "captured: dropdown slot 3 -> league_task_filter_tier 2");
  assert.equal(hooks[`button:${uid(TASKS, 38)}`]({ player: league, slot: 2 }), true);
  assert.equal(league.sent.varbits.get(11689), 1, "captured: slot 2 -> league_task_filter_type 1");
  assert.equal(hooks[`button:${uid(TASKS, 42)}`]({ player: league, slot: 2 }), true);
  assert.equal(league.sent.varbits.get(10034), 1, "Incomplete");
  assert.equal(hooks[`button:${uid(TASKS, 39)}`]({ player: league, slot: 14 }), true);
  assert.equal(league.sent.varbits.get(11692), 13, "Unlocked areas");
  assert.equal(hooks[`button:${uid(TASKS, 40)}`]({ player: league, slot: 9 }), false, "no such slot");
  assert.deepEqual(league.getAttribute("league:task-filters"), { tier: 2, type: 1, completed: 1, area: 13 });
  assert.equal(hooks[`button:${uid(TASKS, 18)}`]({ player: league, slot: 11 }), true, "a row click is the client's expand; nothing to send");
  assert.equal(hooks[`button:${uid(TASKS, 3)}`]({ player: league }), true);
  assert.deepEqual(league.sent.closed, [TASKS]);
  assert.equal(hooks[`button:${uid(TASKS, 37)}`]({ player: league, slot: 1 }), false, "closed again");

  league.sent.varbits.clear();
  hooks.onPlayerLogin({ player: league, username: "viewer", isNewAccount: false, profile: "league" });
  assert.equal(league.sent.varbits.get(10033), 2, "the filters come back at login, as captured");
  assert.equal(league.sent.varbits.get(11692), 13);
});

test("Raging Echoes prints the points line after the task line; other leagues do not (rsprox 100 tick 642)", () => {
  worldLeague = 5;
  const echo = character("echopoints");
  worldLeague = 4;
  kill(echo, "Goblin");
  emit("league:complete-task", { player: echo, id: "achieve-your-first-level-up" });
  const messages = echo.sent.messages;
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(messages.filter((text) => /^Congratulations, you've completed/.test(text)).length, 2);
  assert.equal(messages.filter((text) => /League Points/.test(text)).length, 1, "one line for the tick's tasks");
  assert.match(messages.at(-2), /^Congratulations, you've completed an? \w+ task: /);
  assert.match(messages.at(-1), /^You have earned <col=(\w+)>(\d+)<\/col> League Points\. You now have <col=\1>\2<\/col> League Points in total\.$/);
  const reloaded = character("reloadedpoints");
  kill(reloaded, "Goblin");
  assert.match(reloaded.sent.messages.at(-1), /^Congratulations/);
});

test("a kill awards its task once: the completion bit first, then the points, then the captured message", () => {
  const league = character("slayer");
  const index = indexOf("defeat-a-goblin");
  league.sent.order.length = 0;
  kill(league, "Goblin");
  assert.deepEqual(completed(league), ["defeat-a-goblin"]);
  assert.equal(points(league), 10);
  assert.equal(league.sent.varps.get(bitVarp(index)), 1 << (index % 32), "its bit in the completion varp");
  const kinds = league.sent.order.map(([kind, id]) => (kind === "varp" ? `varp ${id}` : kind));
  assert.ok(kinds.indexOf(`varp ${bitVarp(index)}`) < kinds.indexOf("varp 2614"), "the bit before the points varp that redraws the list");
  assert.equal(league.sent.messages.at(-1), "Congratulations, you've completed an easy task: <col=FF7700>Defeat a Goblin</col>.");
  kill(league, "Goblin");
  assert.deepEqual(completed(league), ["defeat-a-goblin"], "once");
  assert.equal(points(league), 10);

  // A kill-count task and its longer sibling for the same single NPC (Cerberus 50 and 150 times, say).
  const single = (task) => task.trigger?.kind === "kill" && task.trigger.npcs.length === 1;
  const fifty = TRL.find((task) => single(task) && task.trigger.count === 50 && TRL.some((other) => single(other) && other.trigger.npcs[0] === task.trigger.npcs[0] && other.trigger.count === 150));
  const hundredFifty = TRL.find((task) => single(task) && task.trigger.npcs[0] === fifty.trigger.npcs[0] && task.trigger.count === 150);
  const [boss] = fifty.trigger.npcs;
  for (let i = 0; i < 49; i++) kill(league, boss);
  assert.equal(league.getAttribute("league:task-kills")[fifty.id], 49, "progress kept per task");
  assert.ok(!completed(league).includes(fifty.id));
  kill(league, boss);
  assert.ok(completed(league).includes(fifty.id), "the 50th kill");
  assert.ok(!completed(league).includes(hundredFifty.id));
  assert.equal(league.getAttribute("league:task-kills")[hundredFifty.id], 50, "the longer task kept counting");
  assert.equal(league.sent.messages.at(-1), `Congratulations, you've completed a ${catalog.tiers[fifty.tier - 1].toLowerCase()} task: <col=FF7700>${fifty.name}</col>.`);
  const before = { ...league.getAttribute("league:task-kills") };
  kill(league, "Unicorn");
  assert.deepEqual(league.getAttribute("league:task-kills"), before, "a kill no task accepts counts for nothing");
});

test("Demonic Pacts' first-level tasks: one drop past 5 and 10 completes both; Agility counts, Hitpoints and Runecraft do not (#7100)", () => {
  worldLeague = 6;
  const pacts = character("firstlevels");
  const runecrafter = character("firstfive");
  const chopper = character("firstchop");
  worldLeague = 4;
  // Live rec 1098 (Leagues VI) awards Level 5 (tick 476) and Level 10 (tick 820) on Agility level-ups with no
  // other skill qualifying, and the Pacts cache text doesn't exclude Agility; the Wiki's task list does (the overlay wins).
  levelUp(pacts, Skill.HITPOINTS, 12);
  assert.ok(!completed(pacts).includes("achieve-your-first-level-10"), "Hitpoints is excluded");
  levelUp(runecrafter, Skill.RUNECRAFTING, 7);
  assert.ok(!completed(runecrafter).includes("achieve-your-first-level-5"), "Runecraft is excluded from level 5");
  levelUp(pacts, Skill.AGILITY, 12);
  for (const id of ["achieve-your-first-level-up", "achieve-your-first-level-5", "achieve-your-first-level-10"]) {
    assert.ok(completed(pacts).includes(id), `Agility 1 -> 12 completes ${id}`);
  }
  levelUp(chopper, Skill.WOODCUTTING, 22);
  for (const id of ["achieve-your-first-level-5", "achieve-your-first-level-10", "achieve-your-first-level-20"]) {
    assert.ok(completed(chopper).includes(id), `1 -> 22 in one drop completes ${id}`);
  }
});

test("Demonic Pacts' list as captured: the row events to the cache list's last key, the override wipe, the search and its close", () => {
  worldLeague = 6;
  const pacts = character("searcher");
  worldLeague = 4;
  assert.equal(hooks[`button:${uid(TASKS, 45)}`]({ player: pacts }), false, "the search bar of a closed list");
  pacts.sent.order.length = 0;
  assert.equal(hooks[`button:${uid(SIDE_PANEL, 36)}`]({ player: pacts }), true);
  assert.deepEqual(pacts.sent.flags.find(([id]) => id === uid(TASKS, 18)), [uid(TASKS, 18), 0, 1592, OP1], "rev 237: tasks_background 0-1592");
  assert.deepEqual(pacts.sent.order.filter(([kind]) => kind === "script"), [["script", 9404]], "league_task_override_task_wipe after the events");

  pacts.sent.order.length = 0;
  assert.equal(hooks[`button:${uid(TASKS, 45)}`]({ player: pacts }), true);
  assert.deepEqual(pacts.sent.order, [["varbit", 17310, 1], ["varbit", 17311, 1], ["script", 2157]], "searching, the keyboard, chatdefault_stopinput");
  pacts.sent.order.length = 0;
  assert.equal(hooks[`button:${uid(TASKS, 3)}`]({ player: pacts }), true);
  assert.deepEqual(pacts.sent.order, [["varbit", 17310, 0], ["varbit", 17311, 0], ["close", TASKS], ["script", 2158], ["script", 9431]], "the captured close of a search");

  hooks[`button:${uid(SIDE_PANEL, 36)}`]({ player: pacts });
  pacts.sent.order.length = 0;
  hooks[`button:${uid(TASKS, 3)}`]({ player: pacts });
  assert.deepEqual(pacts.sent.order, [["close", TASKS], ["script", 9431]], "a close without a search");

  hooks[`button:${uid(SIDE_PANEL, 36)}`]({ player: pacts });
  assert.equal(hooks[`button:${uid(TASKS, 41)}`]({ player: pacts, slot: 2 }), true, "the pact-task dropdown");
  assert.equal(pacts.sent.varbits.get(20357), 1, "league_task_filter_mastery_point");
});

test("a league modal sets busy, closes the task list first and clears busy as it closes (rev 237 wire order)", () => {
  worldLeague = 6;
  const panel = character("modals");
  worldLeague = 4;
  hooks[`button:${uid(SIDE_PANEL, 36)}`]({ player: panel });
  panel.sent.order.length = 0;
  assert.equal(hooks[`button:${uid(SIDE_PANEL, 7)}`]({ player: panel }), true, "the Summary");
  assert.deepEqual(panel.sent.order.slice(0, 3), [["varbit", 12393, 1], ["close", TASKS], ["script", 9431]], "busy, then the floater and its close script");
  assert.deepEqual(panel.sent.order.find(([kind, id]) => kind === "script" && id === 2524), ["script", 2524, -1, -1], "then 2524 before the modal");
  for (const handler of custom["interface:closed"]) handler({ player: panel, interfaceId: 529 });
  assert.equal(panel.sent.varbits.get(12393), 0, "closing it clears busy");
  panel.sent.varbits.delete(12393);
  for (const handler of custom["interface:closed"]) handler({ player: panel, interfaceId: 529 });
  assert.equal(panel.sent.varbits.has(12393), false, "once");
});

test("a kill with a league area counts only there: Defeat a Snake in Karamja", () => {
  worldLeague = 6;
  const hunter = character("areakiller");
  worldLeague = 4;
  const task = catalog.leagues["6"].tasks.find((entry) => entry.id === "defeat-a-snake-in-karamja");
  assert.deepEqual(task.trigger, { kind: "kill", npcs: ["Snake"], count: 1, area: 2 }, "Karamja, the areas plugin's 2");
  const areaAt = custom["league:area-at"];
  custom["league:area-at"] = [(query) => { query.area = query.x === 2850 ? 2 : 21; }];
  try {
    hooks.onNpcDeath({ killer: hunter, npc: npc("Snake"), npcId: 0, location: { x: 1700, y: 3100, z: 0 } });
    assert.ok(!completed(hunter).includes(task.id), "a snake in Varlamore is no Karamja snake");
    hooks.onNpcDeath({ killer: hunter, npc: npc("Snake"), npcId: 0, location: { x: 2850, y: 3000, z: 0 } });
    assert.ok(completed(hunter).includes(task.id));
  } finally {
    if (areaAt) custom["league:area-at"] = areaAt; else delete custom["league:area-at"];
  }
});

test("Defeat a Troll in Asgarnia credits a Mountain troll at Death Plateau", () => {
  worldLeague = 6;
  const hunter = character("trollhunter");
  worldLeague = 4;
  const taskId = "defeat-a-troll-in-asgarnia";
  const areaAt = custom["league:area-at"];
  custom["league:area-at"] = [(query) => { query.area = query.x === 2852 ? 3 : 21; }];
  try {
    const mountainTroll = npc(CacheDefinitions.getNpc(936).name);
    hooks.onNpcDeath({ killer: hunter, npc: mountainTroll, npcId: 936, location: { x: 1219, y: 3490, z: 0 } });
    assert.ok(!completed(hunter).includes(taskId));
    hooks.onNpcDeath({ killer: hunter, npc: mountainTroll, npcId: 936, location: { x: 2852, y: 3591, z: 0 } });
    assert.ok(completed(hunter).includes(taskId));
  } finally {
    if (areaAt) custom["league:area-at"] = areaAt; else delete custom["league:area-at"];
  }
});

test("experience tasks: 25 million in a skill, and in 5 non-combat skills", () => {
  worldLeague = 6;
  const grinder = character("xpgrinder");
  worldLeague = 4;
  const tasks = catalog.leagues["6"].tasks;
  const agility = tasks.find((task) => task.id === "obtain-25-million-agility-xp");
  const five = tasks.find((task) => task.id === "obtain-25-million-xp-in-5-non-combat-skills");
  assert.deepEqual(agility.trigger, { kind: "experience", skills: ["AGILITY"], amount: 25000000, count: 1 });
  const skills = grinder.getSkillManager();
  const xp = (skill, amount) => { skills.setExperiences(skill, amount, false); hooks.onExperienceGained({ player: grinder, skill, experience: 1 }); };
  xp(Skill.AGILITY, 24999999);
  assert.ok(!completed(grinder).includes(agility.id));
  xp(Skill.AGILITY, 25000000);
  assert.ok(completed(grinder).includes(agility.id));
  for (const skill of [Skill.MINING, Skill.FISHING, Skill.COOKING]) xp(skill, 25000000);
  assert.ok(!completed(grinder).includes(five.id), "four of five");
  xp(Skill.ATTACK, 25000000);
  assert.ok(!completed(grinder).includes(five.id), "Attack is a combat skill");
  xp(Skill.HERBLORE, 25000000);
  assert.ok(completed(grinder).includes(five.id));
});

test("a diary tier task completes when the diaries plugin says the tier is done", () => {
  worldLeague = 6;
  const diarist = character("diarist");
  worldLeague = 4;
  const task = catalog.leagues["6"].tasks.find((entry) => entry.id === "complete-the-easy-karamja-diary");
  assert.deepEqual(task.trigger, { kind: "diary", diary: "karamja", tier: "easy" });
  const kourend = catalog.leagues["6"].tasks.find((entry) => entry.name === "Kourend and Kebos Easy Diary Tasks");
  assert.deepEqual(kourend.trigger, { kind: "diary", diary: "kourend", tier: "easy" });
  let done = false;
  custom["diary:is-complete"] = [(query) => { query.complete = done && query.diary === "karamja" && query.tier === "easy"; }];
  try {
    for (const handler of custom["diary:task"]) handler({ player: diarist, diary: "karamja", task: "x" });
    assert.ok(!completed(diarist).includes(task.id));
    done = true;
    for (const handler of custom["diary:task"]) handler({ player: diarist, diary: "karamja", task: "y" });
    assert.ok(completed(diarist).includes(task.id));
  } finally {
    delete custom["diary:is-complete"];
  }
});

test("Combat Achievement tasks: a tier, counts, speed tasks and a monster's every task", () => {
  worldLeague = 6;
  const warrior = character("caleague");
  worldLeague = 4;
  const tasks = catalog.leagues["6"].tasks;
  const byName = (name) => tasks.find((task) => task.name === name);
  assert.deepEqual(byName("Combat Achievements Easy Tier").trigger, { kind: "ca-tier", tier: "Easy" });
  assert.deepEqual(byName("50 Combat Achievements").trigger, { kind: "ca-count", count: 50 });
  assert.deepEqual(byName("Complete 5 Speed Tasks").trigger, { kind: "ca-count", count: 5, type: "speed" });
  assert.deepEqual(byName("Mole Combat Achievements").trigger, { kind: "ca-boss", monster: "Giant Mole" }, "enum 3970's name");
  assert.equal(byName("Hueycoatl Combat Achievements").trigger.monster, "Hueycoatl, The");
  const state = { completed: 49, speed: 4, monsters: ["Giant Mole"], easy: false };
  custom["combat-achievements:summary"] = [(query) => Object.assign(query, { completed: state.completed, speed: state.speed, monsters: state.monsters, bosses: state.monsters })];
  custom["combat-achievements:tier"] = [(query) => { query.unlocked = query.tier === "Easy" && state.easy; }];
  try {
    const fire = () => { for (const handler of custom["combat-achievements:completed"]) handler({ player: warrior }); };
    fire();
    assert.ok(completed(warrior).includes(byName("Mole Combat Achievements").id), "the Giant Mole's every task");
    assert.ok(!completed(warrior).includes(byName("50 Combat Achievements").id));
    Object.assign(state, { completed: 50, speed: 5, easy: true });
    fire();
    for (const name of ["50 Combat Achievements", "Complete 5 Speed Tasks", "Combat Achievements Easy Tier", "Complete all tasks for 1 boss"]) {
      assert.ok(completed(warrior).includes(byName(name).id), name);
    }
  } finally {
    delete custom["combat-achievements:summary"];
    delete custom["combat-achievements:tier"];
  }
});

/** The first cache item / NPC of that exact name. */
function itemId(name) {
  for (let id = 0; id < CacheDefinitions.getCounts().items; id++) if (CacheDefinitions.getItem(id)?.name === name) return id;
  throw new Error(`no item "${name}"`);
}
function npcId(name) {
  for (let id = 0; id < CacheDefinitions.getCounts().npcs; id++) if (CacheDefinitions.getNpc(id)?.name === name) return id;
  throw new Error(`no NPC "${name}"`);
}
const emit = (name, payload) => { for (const handler of custom[name] ?? []) handler(payload); };

test("deeds award Demonic Pacts tasks from the skills' own events: worn, made, gathered, hunted, stolen and casket kinds", () => {
  worldLeague = 6;
  const doer = character("doer");
  worldLeague = 4;
  const tasks = catalog.leagues["6"].tasks;
  const trigger = (id) => tasks.find((task) => task.id === id).trigger;
  assert.deepEqual(trigger("equip-a-tyras-helm"), { kind: "equip", items: ["Tyras helm"] });
  doer.getEquipment = () => ({ getItems: () => [{ getId: () => itemId("Tyras helm") }] });
  emit("equipment:changed", { player: doer });
  assert.ok(completed(doer).includes("equip-a-tyras-helm"), "worn: equipment:changed");
  assert.deepEqual(trigger("equip-full-oathplate"), { kind: "equip-all", items: ["Oathplate helm", "Oathplate chest", "Oathplate legs"] }, "the Wiki's link targets, not its labels");
  const worn = (...names) => (doer.getEquipment = () => ({ getItems: () => names.map((name) => ({ getId: () => itemId(name) })) }));
  worn("Oathplate helm", "Oathplate chest");
  emit("equipment:changed", { player: doer });
  assert.ok(completed(doer).includes("equip-any-oathplate-piece") && !completed(doer).includes("equip-full-oathplate"), "a piece is not the set");
  worn("Oathplate helm", "Oathplate chest", "Oathplate legs");
  emit("equipment:changed", { player: doer });
  assert.ok(completed(doer).includes("equip-full-oathplate"), "every piece at once");

  assert.deepEqual(trigger("mine-5-tin-ore"), { kind: "produce", items: ["Tin ore"], count: 5 });
  assert.deepEqual(trigger("guardians-of-the-rift-10-rifts-closed"), { kind: "rifts", count: 10 });
  assert.deepEqual(trigger("pickpocket-an-elite-clue-from-a-hero"), { kind: "pickpocket-loot", npcs: ["Hero"], items: ["Clue scroll (elite)", "Scroll box (elite)"], count: 1 });
  assert.deepEqual(trigger("purchase-a-celestial-ring"), { kind: "buy", items: ["Celestial ring (uncharged)"], shops: ["Dusuri's Star Shop"], count: 1 }, "the ring as the shop sells it");
  assert.deepEqual(trigger("convert-an-item-into-at-least-500-coins"), { kind: "alch", coins: 500, count: 1 });
  assert.deepEqual(trigger("use-the-bank-in-nardah"), { kind: "bank", place: "nardah-bank", count: 1 });
  assert.deepEqual(trigger("use-the-bank-on-lunar-isle"), { kind: "bank", place: "lunar-isle", count: 1 });
  assert.deepEqual(trigger("use-the-bank-chest-inside-fortis-colosseum"), { kind: "bank", place: "fortis-colosseum-lobby", count: 1 });
  // A subject the cache spells otherwise: the item or NPC its linked page's infobox names, every cache
  // entry of that name one of the page's ids (a Chompy bird hat rank, every rank sharing the one name,
  // is the id whose examine names the rank).
  assert.deepEqual(trigger("catch-150-red-chinchompas-in-kandarin"), { kind: "hunt", npcs: ["Carnivorous chinchompa"], count: 150, area: 4 });
  assert.deepEqual(trigger("mine-30-chunks-of-granite"), { kind: "produce", items: ["Granite (500g)", "Granite (2kg)", "Granite (5kg)"], count: 30, area: 6 });
  assert.deepEqual(trigger("equip-the-webweaver"), { kind: "equip", items: ["Webweaver bow (u)", "Webweaver bow"] });
  assert.deepEqual(trigger("equip-an-enchanted-slayer-staff"), { kind: "equip", items: ["Slayer's staff (e)"] });
  assert.deepEqual(trigger("equip-a-marksman-chompy-hat"), { kind: "equip", items: [2983] });
  assert.equal(trigger("create-a-mithril-grapple"), undefined, "the unfinished grapple is a Mith grapple too");
  assert.deepEqual(trigger("chop-down-an-arctic-pine-tree"), { kind: "produce", items: ["Arctic pine logs"], count: 1 });
  assert.deepEqual(trigger("worship-the-ectofuntus"), { kind: "deed", event: "ectofuntus:worshipped", count: 1 });
  assert.deepEqual(trigger("load-a-blowpipe-with-dragon-darts"), { kind: "deed", event: "toxic-blowpipe:darts-loaded", count: 1, items: ["Dragon dart"] });
  assert.deepEqual(trigger("switch-to-the-lunar-spellbook"), { kind: "deed", event: "magic:spellbook-changed", count: 1, where: { spellbook: "lunar" } });
  assert.deepEqual(trigger("fill-a-giant-pouch"), { kind: "deed", event: "runecrafting:pouch-filled", count: 1, items: ["Giant pouch"] });
  assert.deepEqual(trigger("cross-a-pillar-shortcut-in-the-revenant-caves"), { kind: "shortcut", shortcuts: ["Pillar (Revenant Caves, easy)", "Pillar (Revenant Caves, medium)", "Pillar (Revenant Caves, hard)"], count: 1 });
  assert.deepEqual(trigger("take-a-shortcut-across-the-shilo-village-river"), { kind: "shortcut", shortcuts: ["Stepping stone (Shilo Village)"], count: 1 });
  // An object's or item's own option (object-op / item-op): the loc ids and/or names and the option
  // lower-cased, an item action's amount the stack one Open-all covered.
  // A chest or the Civitas oven is credited by the content's own success event (`event`), never the click,
  // so a locked chest or an empty oven is no deed.
  assert.deepEqual(trigger("open-a-bronze-chest"), { kind: "object-op", objects: ["Bronze Chest"], option: "open", event: "chest:opened", count: 1 });
  assert.deepEqual(trigger("open-a-black-chest").objects, ["Black Chest"]);
  assert.deepEqual(trigger("open-a-black-chest").event, "chest:opened");
  assert.deepEqual(trigger("open-a-gold-chest").objects, ["Gold Chest"]);
  assert.deepEqual(trigger("open-a-gold-chest").event, "chest:opened");
  assert.deepEqual(trigger("open-1-muddy-chest"), { kind: "object-op", objectIds: [170], option: "open", event: "chest:opened", count: 1 });
  assert.deepEqual(trigger("open-10-muddy-chests"), { kind: "object-op", objectIds: [170], option: "open", event: "chest:opened", count: 10 });
  assert.deepEqual(trigger("fill-a-crate-with-bananas"), { kind: "object-op", objectIds: [2072], option: "fill", count: 1 });
  assert.deepEqual(trigger("use-the-mine-cart-transportation-system"), { kind: "object-op", objects: ["Minecart", "Train cart"], count: 1 });
  assert.deepEqual(trigger("use-the-abyss").objects, ["Air rift", "Mind rift", "Water rift", "Earth rift", "Fire rift", "Body rift", "Cosmic rift", "Chaos rift", "Nature rift", "Law rift", "Death rift", "Blood rift"]);
  assert.deepEqual(trigger("use-the-pottery-oven-in-civitas"), { kind: "object-op", objectIds: [11601], place: "civitas-pottery-ovens", option: "fire", event: "pottery:fired", count: 1 });
  // The successful open's own event, with the pouches actually opened (a refused Open-all emits nothing).
  assert.deepEqual(trigger("open-28-coin-pouches-at-once"), { kind: "coin-pouch", pouches: 28, count: 1 });
  assert.deepEqual(trigger("open-the-mystery-box"), { kind: "item-op", items: ["Mystery box"], option: "open", count: 1 });
  assert.deepEqual(trigger("open-a-frozen-cache"), { kind: "item-op", items: ["Frozen cache"], option: "open", count: 1 });
  assert.deepEqual(trigger("use-the-bank-at-the-mage-arena"), { kind: "bank", place: "mage-arena-bank", count: 1 });
  assert.deepEqual(trigger("use-a-prayer-altar-to-restore-90-prayer-in-prifddinas"), { kind: "prayer-restore", amount: 90, place: "prifddinas", count: 1 });
  assert.deepEqual(trigger("fill-a-medium-stash-unit"), { kind: "deed", event: "stash:filled", count: 1, where: { tier: "medium" } });
  assert.deepEqual(trigger("fill-a-hard-stash-unit"), { kind: "deed", event: "stash:filled", count: 1, where: { tier: "hard" } });
  assert.deepEqual(trigger("fill-something-up-from-a-water-pump"), { kind: "deed", event: "water-source:filled", count: 1, where: { name: ["water pump", "waterpump"] } });
  assert.deepEqual(trigger("use-your-portal-nexus-to-teleport-to-weiss"), { kind: "deed", event: "construction:portal", count: 1, where: { destination: "weiss teleport" } });
  assert.deepEqual(trigger("talk-to-a-gladiator"), { kind: "npc-op", npcs: ["Gladiator"], option: "talk-to", count: 1 });
  assert.deepEqual(trigger("talk-to-ilfeen-in-tirannwn"), { kind: "npc-op", npcs: ["Ilfeen"], option: "talk-to", count: 1, area: 7 });
  assert.deepEqual(trigger("talk-to-the-mysterious-old-man-in-falador"), { kind: "npc-op", npcs: ["Mysterious Old Man"], option: "talk-to", count: 1, place: "falador" });
  assert.deepEqual(trigger("obtain-a-bird-nest"), { kind: "bird-nest", count: 1 });
  assert.deepEqual(trigger("pick-up-snapegrass"), { kind: "take", items: ["Snape grass"], source: "pickup", count: 1, place: "lunar-isle" });
  assert.deepEqual(trigger("use-the-fortis-salute-emote"), { kind: "emote", slots: [53], count: 1 });
  assert.deepEqual(trigger("complete-the-theatre-of-blood-25-times"), { kind: "tob", modes: ["normal", "hard"], count: 25 });
  assert.deepEqual(trigger("cast-kourend-castle-teleport"), { kind: "teleport", spells: ["kourend castle teleport"], count: 1 });
  assert.ok(trigger("teleport-using-law-runes").spells.includes("paddewwa teleport"), "every teleport whose runes have a law rune");
  assert.deepEqual(trigger("make-an-extended-antifire-potion"), { kind: "produce", items: ["Extended antifire"], count: 1 }, "a potion's name has no 'potion' in it");
  assert.deepEqual(trigger("create-100-anti-venom-potions").items, ["Anti-venom"], "at any dosage");
  assert.deepEqual(trigger("successfully-cut-a-red-topaz"), { kind: "produce", items: ["Red topaz"], count: 1 });
  assert.deepEqual(trigger("spin-a-ball-of-wool"), { kind: "produce", items: ["Ball of wool"], count: 1 });
  assert.deepEqual(trigger("chop-75-magic-logs"), { kind: "produce", items: ["Magic logs"], count: 75 }, "from Magic Trees is where the logs come from");
  assert.deepEqual(trigger("pickpocket-a-master-farmer"), { kind: "pickpocket", npcs: ["Master Farmer"], count: 1 }, "pickpocket from a Master farmer");
  for (let i = 0; i < 4; i++) emit("mining:success", { player: doer, itemId: itemId("Tin ore") });
  assert.equal(doer.getAttribute("league:task-progress")["mine-5-tin-ore"], 4, "progress kept");
  assert.ok(!completed(doer).includes("mine-5-tin-ore"));
  emit("mining:success", { player: doer, itemId: itemId("Tin ore") });
  assert.ok(completed(doer).includes("mine-5-tin-ore"), "the fifth ore");
  assert.equal(doer.getAttribute("league:task-progress")["mine-5-tin-ore"], undefined, "a done task keeps no count");

  assert.deepEqual(trigger("clean-15-grimy-tarromin"), { kind: "produce", items: ["Tarromin"], count: 15 }, "a herb counts once clean");
  emit("skills:produced", { player: doer, itemId: itemId("Tarromin"), amount: 15 });
  assert.ok(completed(doer).includes("clean-15-grimy-tarromin"), "skills:produced, with its amount");
  emit("fishing:success", { player: doer, itemId: itemId("Raw cod") });
  assert.equal(doer.getAttribute("league:task-progress")["catch-10-cod"], 1, "a fish is caught raw");
  assert.equal(trigger("chop-some-logs"), undefined, "\"any kind of logs\" is no single item");
  emit("woodcutting:success", { player: doer, logId: itemId("Willow logs") });
  assert.equal(doer.getAttribute("league:task-progress")["chop-100-willow-logs"], 1, "woodcutting:success by its log");

  assert.deepEqual(trigger("pickpocket-a-citizen").npcs, ["Man", "Woman"], "the description's alternatives");
  emit("thieving:success", { player: doer, method: "stall", target: "Woman" });
  assert.ok(!completed(doer).includes("pickpocket-a-citizen"), "a stall is no pocket");
  emit("thieving:success", { player: doer, method: "pickpocket", target: "Woman" });
  assert.ok(completed(doer).includes("pickpocket-a-citizen"));

  emit("hunter:success", { player: doer, method: "net", npcId: npcId("Baby impling") });
  assert.ok(completed(doer).includes("catch-a-baby-impling"), "hunter:success by the creature");
  emit("treasure-trails:casket-opened", { player: doer, tier: "easy" });
  assert.ok(completed(doer).includes("1-easy-clue-scroll"));
  assert.equal(doer.getAttribute("league:task-progress")["25-easy-clue-scrolls"], 1);

  // Produce, as the descriptions say it: a restated "whilst fishing" or rune altar is no condition,
  // a potion has no dose, the description names the herb, a tree chopped is its logs, a trailing
  // league region is the task's area.
  assert.deepEqual(trigger("catch-a-herring"), { kind: "produce", items: ["Raw herring"], count: 1 });
  assert.deepEqual(trigger("catch-an-anchovy").items, ["Raw anchovies"], "the description's raw fish as written");
  assert.deepEqual(trigger("craft-a-fire-rune"), { kind: "produce", items: ["Fire rune"], count: 1 });
  assert.deepEqual(trigger("make-30-prayer-potions"), { kind: "produce", items: ["Prayer potion"], count: 30 });
  assert.deepEqual(trigger("clean-a-grimy-guam"), { kind: "produce", items: ["Guam leaf"], count: 1 });
  assert.deepEqual(trigger("chop-100-maples-in-tirannwn"), { kind: "produce", items: ["Maple logs"], count: 100, area: 7 });
  assert.deepEqual(trigger("catch-a-swamp-lizard-in-morytania"), { kind: "hunt", npcs: ["Swamp lizard"], count: 1, area: 5 });
  assert.equal(trigger("chop-some-logs"), undefined, "any logs is still no single item");
  emit("woodcutting:success", { player: doer, logId: itemId("Maple logs") });
  assert.equal(doer.getAttribute("league:task-progress")["chop-100-maples-in-tirannwn"], undefined, "not chopped in Tirannwn");

  // A boss in its own lair: the place only says where it lives (a Combat Achievements monster).
  assert.deepEqual(trigger("defeat-vorkath-50-times"), { kind: "kill", npcs: ["Vorkath"], count: 50 });
  assert.deepEqual(trigger("defeat-sarachnis-50-times"), { kind: "kill", npcs: ["Sarachnis"], count: 50 });
  assert.equal(trigger("defeat-vorkath-15-times-without-leaving"), undefined, "its condition still stands");
  // A monster the Wiki has in one place only: the place only says where it lives.
  assert.deepEqual(trigger("defeat-a-drake"), { kind: "kill", npcs: ["Drake"], count: 1 }, "every Drake the Wiki lists is in the Karuulm Slayer Dungeon");
  assert.equal(trigger("defeat-a-snake-in-karamja").area, 2, "a monster of many homes keeps its place");
  assert.deepEqual(trigger("defeat-a-moss-fire-and-hill-giant-in-kourend"), { kind: "kill-each", npcs: { "Moss giant": 1, "Fire giant": 1, "Hill Giant": 1 }, area: 20 });
  assert.deepEqual(trigger("defeat-the-grotesque-guardians-50-times"), { kind: "kill", npcs: ["Dusk"], count: 50 }, "the Combat Achievements plugin's NPC for the monster");
  assert.deepEqual(trigger("defeat-150-lizardmen-shaman"), { kind: "kill", npcs: ["Lizardman shaman"], count: 150 }, "helping the house is dealing with them");
  // A named place the server knows the bounds of.
  assert.deepEqual(trigger("enter-the-crafting-guild"), { kind: "enter", place: "crafting-guild" });
  for (const type of ["2", "4"]) assert.deepEqual(require("../plugins/modes/data/league-task-triggers.json")[type]["enter-draynor-manor"], { kind: "deed", event: "draynor-manor:front-door", count: 1 }, "the front door, not the grounds");
  assert.equal(catalog.places["draynor-manor"], undefined, "no outline: the grounds are not the house");
  const overlay = require("../plugins/modes/data/league-task-triggers.json");
  // Zanaris and the Wizards' Tower's lesser demon are overlay rows; the Kalphite Lair is derived from its name (rsprox rec 1710 t6155, rec 95 t4965, rec 1710 t7984).
  for (const type of ["2", "4", "5"]) {
    assert.deepEqual(overlay[type]["enter-zanaris"], { kind: "enter", place: "zanaris", count: 1 });
    assert.deepEqual(overlay[type]["defeat-the-lesser-demon-in-the-wizards-tower"], { kind: "kill", npcs: ["Lesser demon"], place: "wizards-tower", count: 1 });
  }
  assert.deepEqual(overlay["4"]["dig-up-some-magic-roots"], { kind: "deed", event: "farming:roots", where: { crop: "MAGIC" }, count: 1 });
  assert.deepEqual(overlay["4"]["mine-5-gem-rocks-in-a-row-without-failing"].atLeast, { streak: 5 });
  assert.deepEqual(overlay["4"]["defeat-cerberus-before-she-summons-souls"], { kind: "deed", event: "cerberus:killed", atMost: { souls: 0 }, count: 1 });
  assert.deepEqual(overlay["4"]["complete-the-theatre-of-blood-with-no-deaths"].atMost, { deaths: 0 });
  assert.deepEqual(overlay["4"]["keep-the-veteran-void-knight-above-150-hitpoints"], { kind: "deed", event: "pest-control:won", where: { boat: "veteran" }, atLeast: { knightLowest: 150 }, count: 1 });
  // Awakened bosses: the Combat Achievement their awakened win awards (so it backfills at login).
  assert.deepEqual(overlay["4"]["defeat-awakened-leviathan"], { kind: "ca-complete", task: "Leviathan Sleeper" });
  assert.deepEqual(overlay["4"]["catch-a-lucky-impling-bare-handed"].where, { key: "LUCKY", barehanded: true });
  assert.deepEqual(overlay["4"]["obtain-a-pufferfish-from-drift-net-fishing"], { kind: "obtain", items: ["Pufferfish"], source: "drift-net", count: 1 });
  // Trailblazer League (2020): every clue tier's casket, on the Reward Casket event Leagues IV uses.
  assert.deepEqual(overlay["2"]["complete-a-master-clue-scroll"], { kind: "clue", tier: "master", count: 1 });
  assert.deepEqual(overlay["2"]["complete-an-easy-clue-scroll"].tier, "easy");
  // Trailblazer League (2020): the timed runs, on the Gauntlet's and the bosses' own timed events ("or less" is inclusive).
  assert.deepEqual(overlay["2"]["complete-the-gauntlet-in-8-00"], { kind: "deed", event: "gauntlet:timed", where: { corrupted: false }, atMost: { ticks: 800 }, count: 1 });
  assert.deepEqual(overlay["2"]["complete-the-corrupted-gauntlet-in-8-30"].atMost, { ticks: 850 });
  assert.deepEqual(overlay["2"]["defeat-zulrah-in-1-30"], { kind: "deed", event: "boss:timed", where: { boss: "Zulrah" }, atMost: { ticks: 150 }, count: 1 });
  assert.deepEqual(overlay["2"]["defeat-vorkath-in-1-00"].atMost, { ticks: 100 });
  for (const [id, place] of [["pray-at-the-southern-chaos-temple", "southern-chaos-temple"], ["pray-at-the-western-chaos-temple", "western-chaos-temple"]]) {
    assert.deepEqual(overlay["4"][id], { kind: "deed", event: "altars:prayed-at", place, count: 1 });
    assert.ok(catalog.places[place].rects.length, place);
  }
  assert.deepEqual(overlay["4"]["have-zahur-make-1-000-unfinished-potions"], { kind: "deed", event: "zahur:unfinished-made", sum: "amount", count: 1000 });
  assert.deepEqual(overlay["4"]["cast-full-sinister-offering"], { kind: "deed", event: "arceuus:offering-cast", where: { spell: "sinister" }, atLeast: { offered: 3 }, count: 1 });
  // Rsprox: Beginner log rec 1862 t8068; the Frozen Door and the Hard Mode raid have no award line (Wiki).
  assert.deepEqual(overlay["4"]["buy-something-from-trader-crewmembers"], { kind: "deed", event: "shop:purchase", where: { shopName: "Trader Stan's Trading Post" }, count: 1 }, "rsprox rec 75 t13942");
  assert.deepEqual(overlay["4"]["visit-death-s-domain"], { kind: "deed", event: "deaths-office:entered", count: 1 }, "rsprox rec 1718 t581");
  assert.deepEqual(overlay["4"]["the-frozen-door"], { kind: "quest", name: "The Frozen Door" });
  assert.deepEqual(overlay["4"]["defeat-the-theatre-of-blood-hardmode"], { kind: "tob", modes: ["hard"], count: 1 });
  assert.deepEqual(overlay["4"]["defeat-the-theatre-of-blood-hardmode-50-times"], { kind: "tob", modes: ["hard"], count: 50 });
  assert.deepEqual(overlay["4"]["fill-every-beginner-clue-collection-log-slot"], { kind: "collection-log", category: "Beginner Treasure Trails", count: 16 }, "the category's 16 slots in the cache");
  // Trailblazer League (2020), siblings of other leagues' tasks and the timed runs (Wiki task rows; no Leagues II recording).
  assert.deepEqual(overlay["2"]["complete-the-fight-caves-in-35-00"], { kind: "deed", event: "fight-caves:completed", atMost: { seconds: 2100 }, count: 1 });
  assert.deepEqual(overlay["2"]["complete-the-inferno-in-75-00"].atMost, { seconds: 4500 });
  assert.deepEqual(overlay["2"]["enter-the-taverly-dungeon"], { kind: "enter", place: "taverley-dungeon" });
  assert.deepEqual(overlay["2"]["turn-in-100-summer-sq-irkjuices-to-osman"].count, 100);
  assert.deepEqual(overlay["2"]["complete-the-theatre-of-blood-500-times"], { kind: "tob", modes: ["normal", "hard"], count: 500 });
  assert.deepEqual(overlay["2"]["catch-a-herbiboar-250-times"].where, { method: "herbiboar" });
  assert.deepEqual(overlay["4"]["survive-a-hit-from-tztok-jad-without-prayer"], { kind: "deed", event: "fight-caves:jad-hit-unprotected", count: 1 }, "rsprox rec 83 t8892");
  assert.deepEqual(overlay["4"]["get-your-revenge-against-a-dark-wizard"], { kind: "kill", npcs: ["Dark wizard"], place: "varrock-stone-circle", count: 1 }, "rsprox rec 69 t1239");
  assert.deepEqual(overlay["4"]["pickpocket-a-bullseye-lantern-from-a-cave-goblin"], { kind: "pickpocket-loot", npcs: ["Cave goblin"], items: ["Bullseye lantern"], count: 1 }, "rsprox rec 95 t1846");
  assert.deepEqual(overlay["4"]["obtain-fossilised-dung"], { kind: "obtain", items: ["Fossilised dung"], count: 1 }, "ToA's consolation reward");
  assert.deepEqual(overlay["4"]["check-a-grown-magic-tree-in-lumbridge"], { kind: "check-health", crops: ["MAGIC"], place: "lumbridge-tree-patch", count: 1 }, "rsprox rec 1844 t6077");
  assert.deepEqual(overlay["4"]["win-a-game-of-soul-wars"], { kind: "deed", event: "soul-wars:won", count: 1 });
  assert.deepEqual(overlay["4"]["locate-a-runecrafting-altar-with-a-talisman"], { kind: "deed", event: "runecrafting:located", count: 1 });
  assert.equal(catalog.leagues["4"].tasks.find((task) => task.id === "enter-the-kalphite-lair").trigger.place, "kalphite-lair");
  for (const place of ["zanaris", "kalphite-lair", "wizards-tower", "lumbridge-tree-patch", "varrock-stone-circle"]) assert.ok(catalog.places[place].rects.length, place);
  assert.deepEqual(trigger("defeat-a-runite-golem"), { kind: "kill", npcs: ["Runite Golem"], count: 1, place: "resource-area" });
  assert.equal(catalog.places["wizards-guild"].source, "the Wiki's outline");
  assert.deepEqual(trigger("cook-20-sharks-in-darkmeyer"), { kind: "produce", items: ["Shark"], count: 20, place: "darkmeyer-city" });
  assert.deepEqual(trigger("steal-a-chisel"), { kind: "steal", stalls: ["Crafting Stall"], count: 1, items: ["Chisel"], place: "keldagrim" });
  assert.equal(trigger("craft-some-pottery-in-sophanem"), undefined, "pottery is a skill's products, no one item");
  assert.deepEqual(trigger("equip-amy-s-saw"), { kind: "equip", items: ["Amy's saw"] }, "from Mahogany Homes is where it comes from");
  assert.deepEqual(trigger("equip-a-golden-tench"), { kind: "equip", items: ["Golden tench"] }, "caught by aerial fishing, likewise");
  // A set the cache has no item set for: its Wiki page's table of pieces.
  assert.deepEqual(trigger("equip-a-full-armadyl-armour-set"), { kind: "equip-all", items: ["Armadyl helmet", "Armadyl chestplate", "Armadyl chainskirt"] });
  assert.equal(trigger("equip-a-full-void-knight-set").sets.length, 3, "one table per helm, sharing the rest");
  assert.deepEqual(trigger("equip-a-full-crystal-armour-set"), {
    kind: "equip-all",
    items: [
      ["Crystal helm", "Crystal helm (attuned)", "Crystal helm (basic)", "Crystal helm (beta)", "Crystal helm (inactive)", "Crystal helm (perfected)"],
      ["Crystal body", "Crystal body (attuned)", "Crystal body (basic)", "Crystal body (beta)", "Crystal body (inactive)", "Crystal body (perfected)"],
      ["Crystal legs", "Crystal legs (attuned)", "Crystal legs (basic)", "Crystal legs (beta)", "Crystal legs (inactive)", "Crystal legs (perfected)"],
    ],
  }, "the armour section, not the page's weapons and tools");

  // Fires, burnt food and bones: the logs or bones named, any bones for "Remains of any kind".
  assert.deepEqual(trigger("burn-100-willow-logs"), { kind: "burn", items: ["Willow logs"], count: 100 });
  assert.equal(trigger("burn-20-pyre-logs"), undefined, "pyre logs go on a funeral pyre");
  assert.deepEqual(trigger("burn-some-food"), { kind: "burn-food", count: 1 });
  assert.deepEqual(trigger("bury-6-bones"), { kind: "bury", any: true, count: 6 });
  assert.deepEqual(trigger("bury-some-wyvern-or-dragon-bones"), { kind: "bury", items: ["Wyvern bones", "Dragon bones"], count: 1 });
  assert.equal(trigger("bury-some-wyrm-bones-near-a-wyrm-skeleton"), undefined, "a place is no plain count");

  // Spells: combat spells and the alchemies by name, "any wave spell" the four; a teleport or a place is left out.
  assert.deepEqual(trigger("cast-ice-burst"), { kind: "cast", spells: ["Ice Burst"], count: 1 });
  assert.deepEqual(trigger("cast-a-wave-spell").spells, ["Wind Wave", "Water Wave", "Earth Wave", "Fire Wave"]);
  assert.equal(trigger("cast-claws-of-guthix"), undefined, "outside of the Mage Arena");
  assert.equal(trigger("cast-home-teleport"), undefined, "a teleport");

  // Stalls: the stall a cache loc names, the item if named, the league area if one follows.
  assert.deepEqual(trigger("steal-some-bread"), { kind: "steal", stalls: ["Bakery stall"], count: 1, items: ["Bread"] });
  assert.deepEqual(trigger("steal-from-a-fur-stall"), { kind: "steal", stalls: ["Fur stall"], count: 1, area: 4 });
  assert.equal(trigger("steal-from-the-fortis-spice-stall"), undefined, "no loc of that name");
  emit("thieving:success", { player: doer, method: "stall", stall: "Bakery stall", itemId: itemId("Cake") });
  assert.ok(!completed(doer).includes("steal-some-bread"), "another item from the stall");
  emit("thieving:success", { player: doer, method: "stall", stall: "Baker's stall", itemId: itemId("Bread") });
  assert.ok(completed(doer).includes("steal-some-bread"));

  // Fields: the plant picked; several crops each that many; a minigame's sq'irk is none, a ground item picked up is a take.
  assert.deepEqual(trigger("pick-6-flax"), { kind: "pick", plants: ["Flax"], count: 6 });
  assert.deepEqual(trigger("pick-6-wheat-6-cabbages-and-6-potatoes"), { kind: "pick-each", plants: { Wheat: 6, Cabbage: 6, Potato: 6 } });
  assert.equal(trigger("pick-a-winter-sq-irk"), undefined);
  assert.equal(trigger("pick-up-snapegrass").kind, "take");

  // The clue tiers' collection log slots: "Fill 15 slots" and "Gain 10 unique items from Reward casket".
  assert.deepEqual(trigger("fill-15-hard-clue-collection-log-slots"), { kind: "collection-log", category: "Hard Treasure Trails", count: 15 });
  assert.deepEqual(trigger("100-collection-log-slots"), { kind: "collection-log", count: 100 }, "the whole log's slots");
  assert.deepEqual(trigger("gain-a-unique-item-from-a-master-clue"), { kind: "collection-log", category: "Master Treasure Trails", count: 1 });

  // Health checks: the crop type, a cactus by its crop; a place after the task, the crop itself.
  assert.deepEqual(trigger("check-a-grown-fruit-tree"), { kind: "check-health", types: ["FRUIT_TREE"], count: 1 });
  assert.deepEqual(trigger("check-a-grown-cactus"), { kind: "check-health", crops: ["CACTUS"], count: 1 });
  assert.deepEqual(trigger("check-the-health-of-5-crystal-trees"), { kind: "check-health", types: ["CRYSTAL_TREE"], count: 5 });
  // A crop the type table has no name for, or a place after the crop: the crop itself and the place.
  assert.deepEqual(trigger("check-a-grown-papaya-tree-in-lletya"), { kind: "check-health", crops: ["PAPAYA"], count: 1, place: "lletya" });
  assert.deepEqual(trigger("check-a-grown-crystal-tree"), { kind: "check-health", types: ["CRYSTAL_TREE"], count: 1, place: "prifddinas" });
  assert.deepEqual(trigger("check-a-grown-papaya-tree-in-the-gnome-stronghold"), { kind: "check-health", crops: ["PAPAYA"], count: 1, place: "tree-gnome-stronghold" });
  assert.deepEqual(trigger("check-the-health-of-mahogany-tree-in-marcellus-s-patch"), { kind: "check-health", crops: ["MAHOGANY"], count: 1, place: "marcellus" });
  assert.deepEqual(trigger("check-a-grown-dragonfruit-tree-in-catherby"), { kind: "check-health", crops: ["DRAGONFRUIT"], count: 1, place: "catherby" });
  assert.deepEqual(trigger("check-a-grown-redwood-tree"), { kind: "check-health", types: ["REDWOOD"], count: 1 }, "a redwood is only grown in the Farming Guild, so the place says nothing");

  // Sets: every piece at once, a slot taking either; names as the cache spells them.
  assert.deepEqual(trigger("equip-a-full-rune-set"), { kind: "equip-all", items: ["Rune platebody", "Rune full helm", ["Rune platelegs", "Rune plateskirt"]] });
  assert.deepEqual(trigger("equip-a-full-blue-dragonhide-set").items, ["Blue d'hide body", "Blue d'hide chaps", "Blue d'hide vambraces"]);
  assert.deepEqual(trigger("equip-a-seer-s-ring"), { kind: "equip", items: ["Seers ring"] });

  // The cache's item sets (enum 1034): every piece, any piece, or one whole Barrows set.
  assert.deepEqual(trigger("equip-full-dharoks-armour-set").items, ["Dharok's helm", "Dharok's platebody", "Dharok's platelegs", "Dharok's greataxe"]);
  assert.equal(trigger("equip-any-full-barrows-armour-set").sets.length, 6);
  assert.ok(!trigger("equip-a-piece-of-any-barrows-armour-set").items.includes("Ahrim's staff"), "a weapon is no armour");

  // Minigame completions: the monster their plugin credits, credited events only.
  assert.deepEqual(trigger("complete-the-inferno-5-times"), { kind: "kill", npcs: ["TzKal-Zuk"], count: 5, credited: true });
  assert.deepEqual(trigger("complete-tombs-of-amascut").npcs, ["Tombs of Amascut", "XM: Tombs of Amascut"]);
  assert.equal(trigger("complete-the-corrupted-gauntlet-in-4-30"), undefined, "a time is a condition");

  // "1 Time", "the Kraken Boss", Tempoross subdued, the Doom at any delve level.
  assert.deepEqual(trigger("defeat-amoxliatl-1-time"), { kind: "kill", npcs: ["Amoxliatl"], count: 1, area: 21 });
  assert.deepEqual(trigger("defeat-the-kraken-boss-50-times"), { kind: "kill", npcs: ["Kraken"], count: 50 });
  assert.deepEqual(trigger("defeat-tempoross-1-time"), { kind: "tempoross", count: 1 });
  assert.deepEqual(trigger("defeat-the-doom-of-mokhiatl"), { kind: "kill", npcs: ["Doom of Mokhaiotl"], count: 1, credited: true });

  // Key chests by the key chests plugin's names.
  assert.deepEqual(trigger("open-15-larran-s-chests"), { kind: "open-chest", chests: ["Larran's small chest", "Larran's big chest"], count: 15 });
  assert.deepEqual(trigger("open-the-enhanced-crystal-chest").chests, ["Elven Crystal Chest"]);

  // Farming, Giants' Foundry (a ruined sword is no successful one), snares, Barrows chests.
  assert.deepEqual(trigger("harvest-a-ranarr-weed"), { kind: "harvest", crops: ["RANARR"], count: 1 });
  assert.deepEqual(trigger("plant-an-anima-seed").crops, ["ATTAS", "IASOR", "KRONOS"]);
  assert.deepEqual(trigger("giants-foundry-50-quality-sword"), { kind: "foundry", quality: 50, count: 1 });
  assert.deepEqual(trigger("snare-5-crimson-swifts"), { kind: "hunt", npcs: ["Crimson swift"], count: 5 });
  assert.equal(trigger("snare-a-bird-20-times"), undefined, "any bird is no one creature");
  assert.deepEqual(trigger("loot-a-barrows-chest").npcs, ["Barrows"]);
  emit("giants-foundry:sword-handed-in", { player: doer, quality: 0, swords: 1 });
  assert.equal(doer.getAttribute("league:task-progress")["giants-foundry-10-handins"], undefined, "a ruined sword");
  emit("giants-foundry:sword-handed-in", { player: doer, quality: 60, swords: 2 });
  assert.ok(completed(doer).includes("giants-foundry-50-quality-sword"));
  assert.equal(doer.getAttribute("league:task-progress")["giants-foundry-10-handins"], 1);

  // Pyramid Plunder: a room's Grand Gold Chest.
  assert.deepEqual(trigger("room-8-of-pyramid-plunder-25-times"), { kind: "plunder-chest", room: 8, count: 25 });

  assert.deepEqual(trigger("complete-a-ribbiting-tale"), { kind: "quest", name: "The Ribbiting Tale of a Lily Pad Labour Dispute" }, "the description's full name");
  assert.deepEqual(trigger("complete-the-prison-pete-random-event"), { kind: "random-event", events: ["prison"], count: 1 });
  assert.equal(trigger("complete-the-postie-pete-random-event"), undefined, "its Wiki row describes the Evil twin");
  assert.deepEqual(trigger("fully-decorate-a-maple-totem-in-the-auburn-valley"), { kind: "totem", woods: ["maple"], count: 1 });
  emit("vale-totems:decorated", { player: doer, wood: "oak" });
  assert.ok(!completed(doer).includes("fully-decorate-a-maple-totem-in-the-auburn-valley"), "another wood's totem");
  emit("vale-totems:decorated", { player: doer, wood: "maple" });
  assert.ok(completed(doer).includes("fully-decorate-a-maple-totem-in-the-auburn-valley"));
  assert.deepEqual(trigger("mine-some-runite-ore-with-a-dragon-pickaxe"), { kind: "gather-with", skill: "mining", tools: ["Dragon pickaxe"], count: 1, items: ["Runite ore"], area: 11 });
  assert.deepEqual(trigger("complete-25-hunter-rumours"), { kind: "rumours", count: 25 });
  assert.deepEqual(trigger("floor-5-of-the-hallowed-sepulchre"), { kind: "sepulchre-floor", floor: 5, count: 1 });

  // Group encounters as their plugins credit them.
  assert.deepEqual(trigger("defeat-the-moons-of-peril-25-times"), { kind: "kill", npcs: ["Moons of Peril"], count: 25, credited: true });
  assert.equal(trigger("defeat-the-royal-titans-solo"), undefined, "without any other player joining is a condition");

  // Worn in a league area ("while inside" too).
  assert.deepEqual(trigger("equip-a-pair-of-dragon-boots-in-the-wilderness"), { kind: "equip", items: ["Dragon boots"], area: 11 });
  assert.deepEqual(trigger("equip-a-one-hand-leaf-bladed-weapon-in-tirannwn").items, ["Leaf-bladed sword", "Leaf-bladed battleaxe", "Leaf-bladed spear"]);

  // Prayers by PrayerHandler's names; one this server lacks is left out.
  assert.deepEqual(trigger("use-the-protect-from-melee-prayer"), { kind: "prayer", prayers: ["Protect from Melee"], count: 1 });
  assert.equal(trigger("activate-deadeye"), undefined, "not on this server");

  // Pets: a skilling pet's skill; a boss pet is not told apart from the others.
  assert.deepEqual(trigger("obtain-a-skilling-pet"), { kind: "pet", skilling: true, count: 1 });

  // Slayer, Temple Trekking and Pest Control completions.
  assert.deepEqual(trigger("complete-200-slayer-tasks"), { kind: "slayer-tasks", count: 200 });
  assert.deepEqual(trigger("defeat-25-superior-slayer-creatures"), { kind: "superior-kills", count: 25 });
  assert.deepEqual(trigger("complete-a-medium-temple-trek"), { kind: "temple-trek", difficulty: "medium", count: 1 });
  assert.deepEqual(trigger("complete-a-game-of-intermediate-pest-control").boats, ["intermediate", "veteran"]);

  // Laps: the agility plugin's course keys; a lap reward of several laps counts them all.
  assert.deepEqual(trigger("complete-10-laps-of-the-varlamore-agility-course"), { kind: "agility-laps", courses: ["wyrm-basic", "wyrm-advanced"], count: 10 }, "either Colossal Wyrm course");
  assert.deepEqual(trigger("complete-the-shayzien-basic-agility-course").courses, ["shayzien-basic"], "the name's course where the link's is both");
  assert.equal(trigger("complete-the-prifddinas-agility-course-in-1-10"), undefined, "a timed lap is no count");
  emit("agility:lap", { player: doer, course: "wyrm-basic", laps: 6, count: 6 });
  emit("agility:lap", { player: doer, course: "wyrm-advanced", laps: 3, count: 3 });
  assert.equal(doer.getAttribute("league:task-progress")["complete-10-laps-of-the-varlamore-agility-course"], 9);
  emit("agility:lap", { player: doer, course: "wyrm-advanced", laps: 4, count: 1 });
  assert.ok(completed(doer).includes("complete-10-laps-of-the-varlamore-agility-course"));
  // Yama's stepping stones: a stone is a lap.
  assert.deepEqual(trigger("jump-on-yama-s-stepping-stones-666-times"), { kind: "agility-laps", courses: ["yama-stepping-stones"], count: 666 });
  for (let stone = 1; stone < 666; stone++) emit("agility:lap", { player: doer, course: "yama-stepping-stones", laps: stone, count: 1 });
  assert.ok(!completed(doer).includes("jump-on-yama-s-stepping-stones-666-times"));
  emit("agility:lap", { player: doer, course: "yama-stepping-stones", laps: 666, count: 1 });
  assert.ok(completed(doer).includes("jump-on-yama-s-stepping-stones-666-times"), "the 666th stone");

  // Eating and drinking: the food's item, a potion by its name (any dose), a food's restore.
  assert.deepEqual(trigger("eat-an-onion"), { kind: "eat", items: ["Onion"], count: 1 });
  assert.deepEqual(trigger("eat-a-rabbit").items, ["Cooked rabbit"], "the description's cooked rabbit");
  assert.equal(trigger("drink-a-cup-of-tea-in-auburn-valley"), undefined, "a place is no item");
  emit("food:eaten", { player: doer, itemId: itemId("Onion"), heal: 0, restores: 1 });
  assert.ok(completed(doer).includes("eat-an-onion"), "food:eaten by the item");
  assert.ok(!completed(doer).includes("eat-a-piece-of-food-that-restores-at-least-6-hitpoints"), "an onion restores 1");
  emit("food:eaten", { player: doer, itemId: itemId("Trout"), heal: 0, restores: 7 });
  assert.ok(completed(doer).includes("eat-a-piece-of-food-that-restores-at-least-6-hitpoints"), "what it restores, at full health too");
  emit("potions:drunk", { player: doer, itemId: itemId("Strength potion(3)"), name: "Strength potion" });
  assert.ok(completed(doer).includes("drink-a-strength-potion"));

  const main = character("plain-doer", "main");
  emit("mining:success", { player: main, itemId: itemId("Tin ore") });
  assert.deepEqual(main.getAttribute("league:task-progress") ?? {}, {}, "a main character counts nothing");
});

/** A real cache NPC dying to `player` through the death hook. */
function killReal(player, npcId) {
  const npc = new core.NPC(npcId, new core.Location(3300, 3900, 0));
  hooks.onNpcDeath({ killer: player, npc, npcId, location: { x: 3300, y: 3900, z: 0 } });
}

const creditedKill = (player, monster) => {
  for (const handler of custom["combat-achievements:kill"]) handler({ player, monster });
};

test("a kill task counts every boss its description accepts: Callisto or Artio, combined", () => {
  const task = TRL.find((entry) => entry.id === "defeat-callisto-50-times");
  assert.equal(task.description, "Defeat Callisto or Artio 50 times.", "Wiki");
  assert.deepEqual(task.trigger, { kind: "kill", npcs: ["Callisto", "Artio"], count: 50 }, "both, from the description");
  assert.deepEqual(TRL.find((entry) => entry.id === "defeat-vet-ion-50-times").trigger.npcs, ["Vet'ion", "Calvar'ion"]);
  assert.deepEqual(TRL.find((entry) => entry.id === "defeat-venenatis-50-times").trigger.npcs, ["Venenatis", "Spindel"]);
  const league = character("wildyboss");
  for (let i = 0; i < 25; i++) killReal(league, core.NpcIdentifiers.ARTIO);
  for (let i = 0; i < 24; i++) killReal(league, core.NpcIdentifiers.CALLISTO);
  assert.equal(league.getAttribute("league:task-kills")[task.id], 49);
  assert.ok(!completed(league).includes(task.id));
  killReal(league, core.NpcIdentifiers.CALLISTO);
  assert.ok(completed(league).includes(task.id), "25 Artio and 25 Callisto make 50");
});

test("a kill reported both by the death and by the credited-kill event counts once", () => {
  // Artio dies as an NPC and its plugin credits the kill to its main boss, Callisto.
  const league = character("doublereport");
  for (let i = 0; i < 25; i++) {
    killReal(league, core.NpcIdentifiers.ARTIO);
    creditedKill(league, "Callisto");
  }
  assert.equal(league.getAttribute("league:task-kills")["defeat-callisto-50-times"], 25, "25 kills, not 50");
  assert.ok(!completed(league).includes("defeat-callisto-50-times"));
});

test("a kill reported as \"Hueycoatl, The\" credits the tasks named \"The Hueycoatl\"", () => {
  worldLeague = 6;
  const league = character("hueycoatl");
  worldLeague = 4;
  creditedKill(league, "Hueycoatl, The"); // Kills.Hueycoatl's report
  assert.equal(league.getAttribute("league:task-kills")["defeat-hueycoatl-50-times"], 1);
});

/** Answers `league:area-at` from the areas plugin's real map while `body` runs. */
function withRealAreaMap(body) {
  const Common = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
  Common.init(api);
  const Regions = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");
  const areaAt = custom["league:area-at"];
  custom["league:area-at"] = [(query) => { query.area = Regions.areaAt(query.league, query.x, query.y); }];
  try {
    return body(Regions);
  } finally {
    if (areaAt) custom["league:area-at"] = areaAt; else delete custom["league:area-at"];
  }
}

/** A stub plugin api for a boss unit's own module: the real core, every registration a no-op. */
const unitApi = () => new Proxy({ core }, { get: (target, key) => target[key] ?? (() => {}) });

test("a Hueycoatl kill in a private fight (an instance of the Varlamore arena) credits the Varlamore-area tasks, as in the public fight", () => {
  const ids = ["1-hueycoatl-kill", "50-hueycoatl-kills", "150-hueycoatl-kills"];
  const RE = catalog.leagues["5"].tasks;
  for (const id of ids) assert.equal(RE.find((task) => task.id === id).trigger.area, 21, id);
  const Area = require("../plugins/bosses/hueycoatl/Area.Hueycoatl");
  Area.attach(unitApi());
  withRealAreaMap(() => {
    const instance = new Area._test.InstanceArea(); // the real private fight's copy of the arena
    assert.equal(instance.countsAsSourceMap(), true);
    worldLeague = 5;
    const publicFight = character("hueypublic");
    const privateFight = character("hueyprivate");
    worldLeague = 4;
    publicFight.setLocation(new core.Location(1528, 3284, 0));
    privateFight.setArea(instance);
    privateFight.setLocation(instance.tile(32, 20, 0)); // the copy of 1528,3284
    assert.ok(privateFight.getLocation().getX() >= 8192, "an instance tile");
    for (const player of [publicFight, privateFight]) {
      creditedKill(player, "Hueycoatl, The");
      hooks.onNpcDeath({ killer: player, npc: npc("Hueycoatl, The"), npcId: 0, location: { x: player.getLocation().getX(), y: player.getLocation().getY(), z: 0 } });
    }
    for (const player of [publicFight, privateFight]) {
      assert.ok(completed(player).includes("1-hueycoatl-kill"), `${player.getUsername()} 1 kill`);
      assert.ok((player.getAttribute("league:task-kills")["50-hueycoatl-kills"] ?? 0) >= 1, `${player.getUsername()} counts toward 50`);
    }
    assert.deepEqual(privateFight.getAttribute("league:task-kills"), publicFight.getAttribute("league:task-kills"));
    // An opted-in instance copying somewhere else gets that map's area, not Varlamore.
    class OptedIn extends core.TemplatedInstanceArea {
      countsAsSourceMap() { return true; }
    }
    const elsewhere = new OptedIn(1, 1);
    elsewhere.setChunk(0, 0, 0, { sourceChunkX: 356, sourceChunkY: 400, sourcePlane: 0, rotation: 0 }); // Karamja-side square, 2848,3200
    worldLeague = 5;
    const other = character("hueyother");
    worldLeague = 4;
    other.setArea(elsewhere);
    other.setLocation(elsewhere.tile(0, 0, 0));
    creditedKill(other, "Hueycoatl, The");
    assert.ok(!completed(other).includes("1-hueycoatl-kill"), "the copied square is not Varlamore");
    // A turned chunk: the tile maps back through the rotation.
    const { sourceTile } = require("../plugins/modes/leaguetasks/Common.LeagueTasks");
    const turned = new OptedIn(1, 1);
    turned.setChunk(0, 0, 0, { sourceChunkX: 191, sourceChunkY: 410, sourcePlane: 0, rotation: 1 });
    const [rx, ry] = core.rotateChunkTile(3, 5, 1);
    assert.deepEqual(sourceTile({ getPrivateArea: () => turned }, turned.getBaseX() + rx, turned.getBaseY() + ry, 0), { x: 191 * 8 + 3, y: 410 * 8 + 5 });
    // An instance that does not opt in keeps its own tiles, whatever it copies.
    const plain = new core.TemplatedInstanceArea(1, 1);
    plain.setChunk(0, 0, 0, { sourceChunkX: 191, sourceChunkY: 410, sourcePlane: 0, rotation: 0 });
    const at = plain.tile(3, 5, 0);
    assert.deepEqual(sourceTile({ getPrivateArea: () => plain }, at.getX(), at.getY(), 0), { x: at.getX(), y: at.getY() });
  });
});

test("an Amoxliatl kill in her chamber (the private copy of map square 5446) credits the Varlamore-area kill tasks", () => {
  const RE = catalog.leagues["5"].tasks;
  const DP = catalog.leagues["6"].tasks;
  for (const id of ["1-amoxliatl-kill", "50-amoxliatl-kills", "150-amoxliatl-kills"]) assert.equal(RE.find((task) => task.id === id).trigger.area, 21, id);
  assert.equal(DP.find((task) => task.id === "defeat-amoxliatl-1-time").trigger.area, 21);
  const AmoxCommon = require("../plugins/bosses/amoxliatl/Common.Amoxliatl");
  AmoxCommon.init(unitApi());
  const Chamber = require("../plugins/bosses/amoxliatl/Chamber.Amoxliatl");
  withRealAreaMap((Regions) => {
    // The square she is fought in, in every league that offers Varlamore.
    for (const league of [5, 6]) assert.equal(Regions.areaAt(league, 1362, 4510), 21, `league ${league}`);
    const { sourceChunkX, sourceChunkY, chunks } = AmoxCommon.data.instance;
    const chamber = () => {
      // As Chamber.Amoxliatl's Session builds it.
      const area = new Chamber._test.AreaClass();
      area.copySquare(chunks, sourceChunkX, sourceChunkY, 0, 0, 0, 0, 0);
      return area;
    };
    const [spawnX, spawnY] = AmoxCommon.data.spawn.tile;
    const fights = [];
    for (const league of [5, 6]) {
      worldLeague = league;
      const player = character(`amox${league}`);
      worldLeague = 4;
      const area = chamber();
      player.setArea(area);
      player.setLocation(area.tile(spawnX - sourceChunkX * 8, spawnY - sourceChunkY * 8, 0));
      assert.ok(player.getLocation().getX() >= 8192, "an instance tile");
      creditedKill(player, "Amoxliatl");
      hooks.onNpcDeath({ killer: player, npc: npc("Amoxliatl"), npcId: 0, location: { x: player.getLocation().getX(), y: player.getLocation().getY(), z: 0 } });
      fights.push(player);
    }
    const [echoes, pacts] = fights;
    assert.ok(completed(echoes).includes("1-amoxliatl-kill"), "Raging Echoes: 1 Amoxliatl Kill");
    assert.ok((echoes.getAttribute("league:task-kills")?.["50-amoxliatl-kills"] ?? 0) >= 1, "counts toward 50");
    assert.ok(completed(pacts).includes("defeat-amoxliatl-1-time"), "Demonic Pacts: Defeat Amoxliatl 1 Time");
  });
});

test("a Nightmare Zone dream (a copy of the King Black Dragon's lair) is not the Wilderness: the Wilderness equip tasks stay open there", () => {
  const nmz = require("../plugins/minigames/data/nightmare-zone.json");
  const DP = catalog.leagues["6"].tasks;
  assert.deepEqual(DP.find((task) => task.id === "equip-a-pair-of-dragon-boots-in-the-wilderness").trigger, { kind: "equip", items: ["Dragon boots"], area: 11 });
  withRealAreaMap((Regions) => {
    const [startX, startY] = nmz.arena.start;
    assert.equal(Regions.areaAt(6, startX, startY), 11, "the template's own square is the Wilderness");
    // As Dream.NightmareZone builds it: the arena's chunks, unturned, and no countsAsSourceMap.
    const dream = new core.TemplatedInstanceArea(nmz.arena.size[0], nmz.arena.size[1]);
    for (let x = 0; x < nmz.arena.size[0]; x++) for (let y = 0; y < nmz.arena.size[1]; y++) dream.setChunk(0, x, y, { sourceChunkX: nmz.arena.chunk[0] + x, sourceChunkY: nmz.arena.chunk[1] + y, sourcePlane: 0, rotation: 0 });
    worldLeague = 6;
    const dreamer = character("nmzdreamer");
    const wildy = character("nmzwildy");
    worldLeague = 4;
    dreamer.setArea(dream);
    dreamer.setLocation(dream.tile(startX - nmz.arena.chunk[0] * 8, startY - nmz.arena.chunk[1] * 8, 0));
    wildy.setLocation(new core.Location(startX, startY, 0));
    for (const player of [dreamer, wildy]) {
      player.getEquipment = () => ({ getItems: () => [{ getId: () => itemId("Dragon boots") }] });
      emit("equipment:changed", { player });
    }
    assert.ok(completed(wildy).includes("equip-a-pair-of-dragon-boots-in-the-wilderness"), "the real Wilderness tile counts");
    assert.ok(!completed(dreamer).includes("equip-a-pair-of-dragon-boots-in-the-wilderness"), "the dream does not");
  });
});

test("Demonic Pacts: the Wiki's item variants count (black (g)/(t), avernic treads, boots) and a magic totem is a redwood one too", () => {
  worldLeague = 6;
  const doer = character("variants");
  worldLeague = 4;
  doer.getEquipment = () => ({ getItems: () => ["Black platelegs (g)", "Avernic treads (max)"].map((name) => ({ getId: () => itemId(name) })) });
  emit("equipment:changed", { player: doer });
  assert.ok(completed(doer).includes("equip-some-black-armour"));
  assert.ok(completed(doer).includes("equip-some-ranger-boots"));
  emit("vale-totems:decorated", { player: doer, wood: "magic" });
  assert.ok(completed(doer).includes("fully-decorate-a-redwood-totem-in-the-auburn-valley"));
  assert.ok(completed(doer).includes("fully-decorate-a-magic-totem-in-the-auburn-valley"));
});

test("a kill reported a few ticks after its death (Araxxor's corpse) still counts once; two deaths still count twice", (t) => {
  let cycle = 50000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const league = character("latereport");
  for (let i = 0; i < 10; i++) {
    killReal(league, core.NpcIdentifiers.ARTIO);
    cycle += 5; // the plugin's report lands later than the death
    creditedKill(league, "Callisto");
    cycle += 30;
  }
  assert.equal(league.getAttribute("league:task-kills")["defeat-callisto-50-times"], 10, "10 kills, not 20");
  const quick = character("quickkills");
  killReal(quick, core.NpcIdentifiers.ARTIO);
  cycle += 2;
  killReal(quick, core.NpcIdentifiers.ARTIO);
  assert.equal(quick.getAttribute("league:task-kills")["defeat-callisto-50-times"], 2, "two deaths close together are two kills");

  // Two close kills of a late-reporting boss: deaths at 0 and 18, reports at 5 and 23. The second
  // report is 23 ticks after the first death but 5 after its own.
  const close = character("closekills");
  killReal(close, core.NpcIdentifiers.ARTIO);
  cycle += 5;
  creditedKill(close, "Callisto");
  cycle += 13;
  killReal(close, core.NpcIdentifiers.ARTIO);
  cycle += 5;
  creditedKill(close, "Callisto");
  assert.equal(close.getAttribute("league:task-kills")["defeat-callisto-50-times"], 2, "two kills, not three");
});

test("the Nightmare's real ending, which kills no NPC, credits her kill tasks for each rewarded player", () => {
  const NightmareCommon = require("../plugins/bosses/nightmare/Common.Nightmare");
  NightmareCommon.init(api);
  const { Fight } = require("../plugins/bosses/nightmare/Fight.Nightmare");
  const league = character("dreamer");
  const friend = character("dreamfriend");
  // won() rewards every player present and calls count() for each: the production credit producer
  // (its own kill count, varp, messages and the credited-kill event), here without the arena.
  const nightmare = { phosani: false };
  const phosani = { phosani: true };
  const count = (fight, player, team) => Fight.prototype.count.call(fight, player, 300, team);
  const task = TRL.find((entry) => entry.id === "defeat-the-nightmare-50-times");
  assert.deepEqual(task.trigger.npcs, ["The Nightmare", "Phosani's Nightmare"], "Wiki: 50 times combined");
  for (let i = 0; i < 25; i++) for (const player of [league, friend]) count(nightmare, player, 2);
  for (let i = 0; i < 24; i++) count(phosani, league, 1);
  assert.equal(league.getAttribute("nightmare:kills"), 25, "the encounter's own count");
  assert.equal(league.getAttribute("league:task-kills")[task.id], 49);
  assert.ok(!completed(league).includes(task.id));
  count(phosani, league, 1);
  assert.ok(completed(league).includes(task.id), "25 Nightmare and 25 Phosani's Nightmare make 50");
  assert.equal(friend.getAttribute("league:task-kills")[task.id], 25, "each rewarded player is credited");
});

test("level triggers fire on a level-up and are caught up at login", () => {
  const league = character("leveller");
  levelUp(league, Skill.ATTACK, 5);
  assert.ok(completed(league).includes("achieve-your-first-level-up"));
  assert.ok(completed(league).includes("achieve-your-first-level-5"), "Attack 5 counts; the starting Agility 10 did not");
  assert.ok(!completed(league).includes("achieve-your-first-level-10"));
  levelUp(league, Skill.ATTACK, 99);
  assert.ok(completed(league).includes("reach-level-99-attack"));
  assert.ok(completed(league).includes("achieve-your-first-level-95"));
  assert.ok(completed(league).includes("reach-combat-level-25"), "99 Attack is combat level 35");
  assert.ok(!completed(league).includes("reach-combat-level-50"));
  assert.ok(!completed(league).includes("reach-total-level-250"));
  for (const skill of Skill.values()) if (skill !== Skill.SAILING) setLevel(league, skill, 20);
  levelUp(league, Skill.COOKING, 21);
  assert.ok(completed(league).includes("reach-base-level-20"));
  assert.ok(completed(league).includes("reach-total-level-250"), "23 skills at 20 or more");

  const veteran = character("veteran", "league", { login: false });
  setLevel(veteran, Skill.MINING, 50);
  hooks.onPlayerLogin({ player: veteran, username: "veteran", isNewAccount: true, profile: "league" });
  assert.ok(completed(veteran).includes("achieve-your-first-level-50"), "already qualified at login");
  assert.ok(!completed(veteran).includes("achieve-your-first-level-up"), "a level-up itself is only ever an event");
});

test("a total-level task leaves Sailing out: no league had it (Wiki, Demonic Pacts League: Sailing was not included)", () => {
  const league = character("sailor");
  for (const skill of Skill.values()) if (skill !== Skill.SAILING) setLevel(league, skill, 10);
  levelUp(league, Skill.ATTACK, 29);
  assert.equal(league.getSkillManager().getMaxLevel(Skill.SAILING), 1);
  assert.ok(!completed(league).includes("reach-total-level-250"), "249 in the league's skills, with Sailing's 1 beside them");
  levelUp(league, Skill.SAILING, 99);
  assert.ok(!completed(league).includes("reach-total-level-250"), "a trained Sailing adds nothing");
  levelUp(league, Skill.COOKING, 11);
  assert.ok(completed(league).includes("reach-total-level-250"), "250 in the league's skills");
});

test("a quest trigger fires on quest:completed by name and is caught up at login", () => {
  const league = character("quester");
  for (const handler of custom["quest:completed"]) handler({ player: league, key: "gertrudes-cat", quest: { name: "Gertrude's Cat" } });
  assert.deepEqual(completed(league), ["complete-gertrude-s-cat"]);
  completedQuests.add("Sheep Shearer");
  const shearer = character("shearer");
  completedQuests.clear();
  assert.deepEqual(completed(shearer), ["complete-sheep-shearer"]);
});

test("a task of an area the character has not unlocked does not complete, wherever the deed was (the Wiki's rule)", () => {
  // "Completing a task requires its respective area to be unlocked" (Demonic_Pacts_League/Tasks):
  // the reported bug was "Catch a Snowy Knight" (Fremennik) completing with Fremennik locked.
  const league = character("locked-areas");
  const complete = (id) => { const request = { player: league, id }; for (const handler of custom["league:complete-task"]) handler(request); return request.completed; };
  let unlocked = [1, 2];
  const saved = custom["league:areas"];
  custom["league:areas"] = [(query) => { query.league = 4; query.areas = [1, 2, 3, 4, 5, 6, 7, 8, 11, 20]; query.unlocked = unlocked; }];
  try {
    assert.equal(complete("catch-a-snowy-knight"), false, "Fremennik locked");
    assert.equal(complete("1-sarachnis-kill"), false, "Kourend & Kebos (enum 10, region 20) locked");
    assert.equal(complete("reach-total-level-100"), true, "a General task is open");
    assert.ok(!completed(league).includes("catch-a-snowy-knight"));
    unlocked = [1, 2, 8, 20];
    assert.equal(complete("catch-a-snowy-knight"), true, "Fremennik unlocked");
    assert.equal(complete("1-sarachnis-kill"), true, "Kourend unlocked");
  } finally {
    if (saved) custom["league:areas"] = saved; else delete custom["league:areas"];
  }
});

test("a quest task refused while its area was locked completes when the area is unlocked, without a relog", () => {
  // Trailblazer Reloaded's Death to the Dorgeshuun "Can be done without Asgarnia unlocked"; its task needs Asgarnia.
  const league = character("unlock-sweep");
  let unlocked = [1, 2];
  const saved = custom["league:areas"];
  custom["league:areas"] = [(query) => { query.league = 4; query.areas = [1, 2, 3, 4, 5, 6, 7, 8, 11, 20]; query.unlocked = unlocked; }];
  try {
    completedQuests.add("Death to the Dorgeshuun");
    for (const handler of custom["quest:completed"]) handler({ player: league, key: "death-to-the-dorgeshuun", quest: { name: "Death to the Dorgeshuun" } });
    assert.ok(!completed(league).includes("complete-death-to-the-dorgeshuun"), "Asgarnia locked");
    unlocked = [1, 2, 3];
    for (const handler of custom["league:area-unlocked"]) handler({ player: league, league: 4, area: 3, slot: 2 });
    assert.ok(completed(league).includes("complete-death-to-the-dorgeshuun"), "the unlock completes it");
  } finally {
    completedQuests.delete("Death to the Dorgeshuun");
    if (saved) custom["league:areas"] = saved; else delete custom["league:areas"];
  }
});

test("a count task reaching its count while its area is locked keeps its progress: one deed after the unlock completes it", () => {
  const league = character("locked-count");
  let unlocked = [1, 2];
  const saved = custom["league:areas"];
  custom["league:areas"] = [(query) => { query.league = 4; query.areas = [1, 2, 3, 4, 5, 6, 7, 8, 11, 20]; query.unlocked = unlocked; }];
  const make = (amount) => { for (const handler of custom["skills:produced"]) handler({ player: league, itemId: 12625, amount }); };
  const progress = () => (league.getAttribute("league:task-progress") ?? {})["make-20-stamina-potions"];
  try {
    make(19);
    assert.equal(progress(), 19);
    make(1);
    assert.ok(!completed(league).includes("make-20-stamina-potions"), "Asgarnia locked");
    assert.equal(progress(), 20, "the refused 20th keeps the count");
    make(5);
    assert.equal(progress(), 20, "capped at the count");
    unlocked = [1, 2, 3];
    for (const handler of custom["league:area-unlocked"]) handler({ player: league, league: 4, area: 3, slot: 2 });
    make(1);
    assert.ok(completed(league).includes("make-20-stamina-potions"), "one potion after the unlock");
    assert.equal(progress(), undefined, "the completed task's progress is dropped");
  } finally {
    if (saved) custom["league:areas"] = saved; else delete custom["league:areas"];
  }
});

test("league:complete-task and ::leaguetask complete a catalog task once; a main character sees nothing", () => {
  const league = character("completer");
  const complete = (id) => { const request = { player: league, id }; for (const handler of custom["league:complete-task"]) handler(request); return request; };
  assert.deepEqual([complete("reach-total-level-100").found, complete("reach-total-level-100").completed], [true, false], "found, done once, then refused");
  assert.equal(complete("no-such-task").found, false);
  assert.equal(points(league), 10);
  hooks["command:leaguetask"]({ player: league, parts: ["leaguetask", "defeat-a-guard"] });
  assert.equal(league.sent.messages.at(-1), "Completed league task defeat-a-guard for completer.");
  hooks["command:leaguetask"]({ player: league, parts: ["leaguetask", "defeat-a-guard"] });
  assert.equal(league.sent.messages.at(-1), "completer already has league task defeat-a-guard.");
  assert.equal(league.sent.varps.get(bitVarp(indexOf("defeat-a-guard"))) & (1 << (indexOf("defeat-a-guard") % 32)), 1 << (indexOf("defeat-a-guard") % 32), "a points change re-syncs the bits");
  hooks["command:leaguetask"]({ player: league, parts: ["leaguetask", "adhoc", "25"] });
  assert.equal(league.sent.messages.at(-1), "Awarded league task adhoc (25 points) to completer.", "an id outside the catalog still takes points");
  assert.equal(points(league), 45);
  hooks["command:leaguetasks"]({ player: league, parts: ["leaguetasks", "guard"] });
  assert.ok(league.sent.messages.some((text) => text.startsWith("defeat-a-guard - Defeat a Guard (Easy, 10 points, done)")));

  const main = character("mainchar", "main");
  assert.equal(main.sent.content.length, 0, "no catalog");
  assert.equal(main.sent.varps.has(2616), false, "no completion varps");
  assert.equal(hooks[`button:${uid(SIDE_PANEL, 36)}`]({ player: main }), false);
  kill(main, "Goblin");
  assert.equal(main.getAttribute("league:tasks"), undefined);
  const request = { player: main, id: "defeat-a-goblin" };
  for (const handler of custom["league:complete-task"]) handler(request);
  assert.deepEqual([request.found, request.completed], [false, false]);
});

test("opening the Grubby Chest credits its league tasks, including the pact task", () => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json");
  assert.deepEqual(overlay["6"]["open-1-grubby-chest"], { kind: "open-chest", chests: ["Grubby Chest"], count: 1 });

  worldLeague = 6;
  const opener = character("grubbyopener");
  worldLeague = 4;
  assert.ok(!completed(opener).includes("open-1-grubby-chest"));
  emit("chests:opened", { player: opener, chest: "Grubby Chest" });
  assert.ok(completed(opener).includes("open-1-grubby-chest"), "the first chest completes the pact task");
  for (let i = 0; i < 24; i++) emit("chests:opened", { player: opener, chest: "Grubby Chest" });
  assert.ok(completed(opener).includes("open-10-grubby-chests"), "ten chests");
  assert.ok(completed(opener).includes("open-25-grubby-chests"), "twenty-five chests");
});

test("the trigger overlay names only its league's own tasks, and maps the shared deeds in every league that has them (issue 6108)", () => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json");
  for (const [type, entries] of Object.entries(overlay)) {
    if (type === "$comment") continue;
    const ids = new Set(catalog.leagues[type].tasks.map((task) => task.id));
    for (const id of Object.keys(entries)) assert.ok(ids.has(id), `league ${type} has no task ${id}`);
  }
  for (const type of ["4", "5", "6"]) {
    for (const id of ["cast-home-teleport", "chop-some-logs", "light-a-torch", "turn-any-logs-into-a-plank"]) {
      assert.ok(overlay[type][id]?.kind, `league ${type}: ${id} is mapped`);
    }
  }
});

test("the trigger overlay's NPC ids and names and item names exist in the cache", () => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json");
  const npcs = new Set(), items = new Set();
  const counts = CacheDefinitions.getCounts();
  for (let id = 0; id < counts.npcs; id++) { const name = CacheDefinitions.getNpc(id)?.name; if (name) npcs.add(name.toLowerCase()); }
  for (let id = 0; id < counts.items; id++) {
    const name = CacheDefinitions.getItem(id)?.name;
    if (!name) continue;
    items.add(name.toLowerCase());
    // A potion or a piece of jewellery with charges is named without its dose or charge ("Attack potion" for "Attack potion(4)"), as the catalog's own triggers name them.
    items.add(name.toLowerCase().replace(/\s*\(\d+\)$/, ""));
  }
  for (const [type, entries] of Object.entries(overlay)) {
    if (type === "$comment") continue;
    for (const [id, trigger] of Object.entries(entries)) {
      // A credited kill names the Combat Achievements monster its plugin credits ("CM: Chambers of Xeric"), no NPC.
      if (["hunt", "pickpocket", "kill", "npc-op"].includes(trigger.kind) && !trigger.credited) for (const npc of trigger.npcs ?? []) {
        assert.ok(typeof npc === "number" ? CacheDefinitions.getNpc(npc)?.name : npcs.has(npc.toLowerCase()), `${type}/${id}: NPC ${npc}`);
      }
      if (trigger.credited) {
        const monsters = new Set([...CacheDefinitions.getEnumValues(3970)].map(([, name]) => String(name).toLowerCase()));
        for (const npc of trigger.npcs ?? []) assert.ok(monsters.has(npc.toLowerCase()), `${type}/${id}: CA monster ${npc}`);
      }
      if (["produce", "eat", "deed", "steal", "obtain", "equip"].includes(trigger.kind)) for (const each of trigger.items ?? []) if (typeof each === "string") assert.ok(items.has(each.toLowerCase()), `${type}/${id}: item ${each}`);
      for (const each of (Array.isArray(trigger.wearing) ? trigger.wearing : trigger.wearing?.items) ?? []) assert.ok(items.has(String(each).toLowerCase()), `${type}/${id}: worn ${each}`);
    }
  }
});

test("a Slayer task assigned by a master completes 'Receive a Slayer Task' and that master's own task (Trailblazer Reloaded)", () => {
  const slayer = character("slayerassign");
  const assign = (master) => { for (const handler of custom["slayer:task-assigned"] ?? []) handler({ player: slayer, master, task: "Crawling hands", taskId: 1 }); };
  assign(9); // Spria
  const done = () => completed(slayer);
  assert.ok(done().includes("receive-a-slayer-task") && done().includes("receive-a-slayer-task-from-turael-or-spria"));
  assert.ok(!done().includes("receive-a-slayer-task-from-vannaka"));
  assign(3);
  assert.ok(done().includes("receive-a-slayer-task-from-vannaka"));
  assign(8);
  assert.ok(done().includes("receive-a-konar-slayer-task") && !done().includes("receive-a-slayer-task-from-duradel"));
});

test("health checks of a grown cactus, calquat, palm, mahogany and potato cactus complete their tasks, in the place named (Trailblazer Reloaded, Raging Echoes)", () => {
  const byId = (type, id) => catalog.leagues[type].tasks.find((task) => task.id === id);
  assert.deepEqual(byId("4", "check-a-grown-cactus").trigger, { kind: "check-health", crops: ["CACTUS"], count: 1 });
  assert.deepEqual(byId("4", "check-a-grown-palm-tree").trigger.crops, ["PALM"]);
  assert.equal(byId("4", "check-a-grown-magic-tree-in-lumbridge").trigger, undefined, "no Lumbridge place bounds it");
  assert.equal(byId("5", "check-a-grown-magic-tree-in-lumbridge").trigger, undefined);

  // The league areas as the areas plugin places the cache's patches.
  require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks").init(api);
  const Regions = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");
  const areaAt = custom["league:area-at"];
  custom["league:area-at"] = [(query) => { query.area = Regions.areaAt(query.league, query.x, query.y); }];
  try {
    const farmer = character("farmcheck");
    const check = (crop, type, x, y) => {
      farmer.setLocation(new core.Location(x, y, 0));
      for (const handler of custom["farming:check-health"] ?? []) handler({ player: farmer, crop, type });
    };
    const done = (id) => completed(farmer).includes(id);
    check("OAK", "TREE", 3229, 3459);
    assert.ok(!done("check-a-grown-cactus"));
    // The named patch's crop elsewhere: Kastori, the Summer Shore, the Locus Oasis, Anglers' Retreat, the Farming Guild.
    check("CALQUAT", "CALQUAT", 1366, 3031);
    check("CALQUAT", "CALQUAT", 3127, 2404);
    check("MAHOGANY", "HARDWOOD_TREE", 1686, 2971);
    check("MAHOGANY", "HARDWOOD_TREE", 2470, 2702);
    check("POTATO_CACTUS", "CACTUS", 1264, 3747);
    for (const id of ["calquat-tree", "mahogany-tree", "potato-cactus"]) assert.ok(!done(`check-a-grown-${id}`), id);
    check("CALQUAT", "CALQUAT", 2795, 3100); // Tai Bwo Wannai
    check("MAHOGANY", "HARDWOOD_TREE", 3714, 3834); // Fossil Island
    check("POTATO_CACTUS", "CACTUS", 3315, 3202); // Al Kharid
    check("CACTUS", "CACTUS", 1264, 3747); // the Wiki lets a Cactus in any patch count
    check("PALM", "FRUIT_TREE", 2860, 3433);
    for (const id of ["calquat-tree", "mahogany-tree", "potato-cactus", "cactus", "palm-tree"]) assert.ok(done(`check-a-grown-${id}`), id);
  } finally {
    if (areaAt) custom["league:area-at"] = areaAt; else delete custom["league:area-at"];
  }
});

test("the kill-count tasks named \"N <boss> Kills\" (Raging Echoes, Trailblazer Reloaded) are mapped like their Defeat twins", () => {
  const byId = (type, id) => catalog.leagues[type].tasks.find((task) => task.id === id);
  assert.deepEqual(byId("5", "10-skotizo-kills").trigger, { kind: "kill", npcs: ["Skotizo"], count: 10 });
  assert.deepEqual(byId("5", "50-sarachnis-kills").trigger, { kind: "kill", npcs: ["Sarachnis"], count: 50 });
  assert.deepEqual(byId("5", "10-tempoross-kills").trigger, { kind: "tempoross", count: 10 });
  assert.deepEqual(byId("5", "25-wintertodt-kills").trigger, { kind: "kill", npcs: ["Wintertodt"], count: 25, credited: true });
  assert.equal(byId("4", "1500-lizardmen-shaman-kills").trigger.count, 1500);
});

test("Combat Achievement points tasks (Trailblazer Reloaded) complete at their points; '1 Combat Achievement' at one task", () => {
  const tasks = catalog.leagues["4"].tasks;
  const byName = (name) => tasks.find((task) => task.name === name);
  assert.deepEqual(byName("25 Combat Achievement Points").trigger, { kind: "ca-points", points: 25 });
  assert.deepEqual(byName("1 Combat Achievement").trigger, { kind: "ca-count", count: 1 });
  const climber = character("capoints");
  const state = { completed: 1, speed: 0, points: 24, monsters: [] };
  custom["combat-achievements:summary"] = [(query) => Object.assign(query, state)];
  try {
    const fire = () => { for (const handler of custom["combat-achievements:completed"]) handler({ player: climber }); };
    fire();
    assert.ok(completed(climber).includes(byName("1 Combat Achievement").id));
    assert.ok(!completed(climber).includes(byName("25 Combat Achievement Points").id), "24 points");
    state.points = 25;
    fire();
    assert.ok(completed(climber).includes(byName("25 Combat Achievement Points").id));
    assert.ok(!completed(climber).includes(byName("50 Combat Achievement Points").id));
  } finally {
    delete custom["combat-achievements:summary"];
  }
});

test("the overlay's Combat Achievement monsters are enum 3970's names", () => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json");
  const names = new Set([...CacheDefinitions.getEnumValues(3970)].map(([, name]) => String(name).toLowerCase()));
  for (const [type, entries] of Object.entries(overlay)) {
    if (type === "$comment") continue;
    for (const [id, trigger] of Object.entries(entries)) {
      if (trigger.kind !== "ca-boss") continue;
      for (const monster of trigger.monsters ?? [trigger.monster]) assert.ok(names.has(String(monster).toLowerCase()), `${type}/${id}: ${monster}`);
    }
  }
});

/** A Demonic Pacts character (league 6), logged in as new. */
function demonicPacts(name) {
  worldLeague = 6;
  try {
    return character(name);
  } finally {
    worldLeague = 4;
  }
}

function trailblazer(name) {
  worldLeague = 2;
  try {
    return character(name);
  } finally {
    worldLeague = 4;
  }
}

test("Trailblazer tasks hear what Infernal Gathering's tools burn, smelt and cook", () => {
  const player = trailblazer("infernal-tasks");
  emit("league:log-burnt", { player, itemId: itemId("Oak logs"), amount: 1, tasks: true });
  emit("items:made", { player, itemId: itemId("Steel bar"), amount: 1 });
  emit("items:made", { player, itemId: itemId("Shrimps"), amount: 1 });
  for (const id of ["burn-some-oak-logs", "smelt-a-steel-bar", "cook-a-shrimp"]) assert.ok(completed(player).includes(id), id);
});

test("Defeat the Royal Titans solo: a fight no one else joins credits the solo task (#6561)", () => {
  const RoyalTitans = require("../plugins/bosses/royaltitans/CombatAchievements.RoyalTitans");
  RoyalTitans.attach(api);
  const task = catalog.leagues["6"].tasks.find((entry) => entry.id === "defeat-the-royal-titans-solo");
  assert.equal(task.description, "Defeat the Royal Titans without any other player joining the encounter", "the cache's text");

  // Alone through the tunnel (Area.RoyalTitans: joined, then the encounter spawns), alone at the kill.
  const alone = demonicPacts("titans-solo");
  const session = { players: [alone] };
  RoyalTitans.joined(alone, session);
  RoyalTitans.spawned(alone, session);
  RoyalTitans.killed(alone, session, 1, () => {});
  assert.ok(completed(alone).includes("defeat-the-royal-titans"));
  assert.ok(completed(alone).includes("defeat-the-royal-titans-solo"), "alone the whole fight");

  // A duo: both credit the plain kill, neither the solo task.
  const [a, b] = [demonicPacts("titans-duo-a"), demonicPacts("titans-duo-b")];
  const duo = { players: [a, b] };
  for (const player of duo.players) RoyalTitans.spawned(player, duo);
  for (const player of duo.players) RoyalTitans.killed(player, duo, 1, () => {});
  for (const player of duo.players) {
    assert.ok(completed(player).includes("defeat-the-royal-titans"), "the plain kill still counts");
    assert.ok(!completed(player).includes("defeat-the-royal-titans-solo"), "a duo is not solo");
  }

  // A partner joins mid-fight and leaves before the kill: the host kills alone, but someone joined.
  const host = demonicPacts("titans-joined");
  const guest = demonicPacts("titans-guest");
  const shared = { players: [host] };
  RoyalTitans.spawned(host, shared);
  shared.players.push(guest);
  RoyalTitans.joined(guest, shared);
  RoyalTitans.left(guest, shared);
  shared.players = [host];
  RoyalTitans.killed(host, shared, 1, () => {});
  assert.ok(completed(host).includes("defeat-the-royal-titans"));
  assert.ok(!completed(host).includes("defeat-the-royal-titans-solo"), "someone joined the encounter");

  // The instance's next fight, alone from its spawn, is solo.
  RoyalTitans.spawned(host, shared);
  RoyalTitans.killed(host, shared, 2, () => {});
  assert.ok(completed(host).includes("defeat-the-royal-titans-solo"));
});

test("Defeat Nex Solo: a private fight without anyone's help credits the solo task; a duo only the plain kill", () => {
  const NexCommon = require("../plugins/bosses/nex/Common.Nex");
  NexCommon.init(api);
  const { Fight } = require("../plugins/bosses/nex/Fight.Nex");
  const task = catalog.leagues["6"].tasks.find((entry) => entry.id === "defeat-nex-solo");
  assert.equal(task.description, "Defeat Nex in a private instance without help from any other player", "the cache's text");
  const fightIn = (arena, startPlayers, contribution) =>
    Object.assign(Object.create(Fight.prototype), { arena, startPlayers, contribution: new Map(contribution) });

  const alone = demonicPacts("nex-solo");
  fightIn({ private: true }, 1, [[alone, 3400]]).count(alone, 500, 1);
  assert.ok(completed(alone).includes("defeat-nex"));
  assert.ok(completed(alone).includes("defeat-nex-solo"), "private, alone, nobody else's damage");

  const [a, b] = [demonicPacts("nex-duo-a"), demonicPacts("nex-duo-b")];
  const duo = fightIn({ private: true }, 2, [[a, 1700], [b, 1700]]);
  for (const player of [a, b]) duo.count(player, 500, 2);
  for (const player of [a, b]) {
    assert.ok(completed(player).includes("defeat-nex"), "the plain kill still counts");
    assert.ok(!completed(player).includes("defeat-nex-solo"), "a duo is not solo");
  }

  // A helper who hit her and was gone by the kill; a kill in the public chamber.
  const helped = demonicPacts("nex-helped");
  fightIn({ private: true }, 1, [[helped, 3000], [demonicPacts("nex-helper"), 400]]).count(helped, 500, 1);
  assert.ok(!completed(helped).includes("defeat-nex-solo"), "another player's damage is help");
  const open = demonicPacts("nex-public");
  fightIn({}, 1, [[open, 3400]]).count(open, 500, 1);
  assert.ok(completed(open).includes("defeat-nex"));
  assert.ok(!completed(open).includes("defeat-nex-solo"), "the public chamber is not a private instance");

  // Her death alone (no credited report) never completes the solo task.
  const death = demonicPacts("nex-death");
  killReal(death, core.NpcIdentifiers.NEX);
  assert.ok(completed(death).includes("defeat-nex"));
  assert.ok(!completed(death).includes("defeat-nex-solo"));
});

test("a death another player damaged credits no Ironman's task", (t) => {
  const [killer, other] = [demonicPacts("shared-kill-a"), demonicPacts("shared-kill-b")];
  const die = (damagers) => hooks.onNpcDeath({ killer, damagers, npc: npc("Giant Mole"), npcId: 5779, location: { x: 0, y: 0, z: 0 } });
  // The Ironman plugin's answer, off again after.
  const answers = custom["ironman:mode"];
  let mode = "ironman";
  custom["ironman:mode"] = [(query) => { query.mode = mode; }];
  t.after(() => { custom["ironman:mode"] = answers; });
  die([killer, other]);
  assert.ok(!completed(killer).includes("defeat-the-giant-mole"), "the top damager had help");
  assert.ok(!completed(other).includes("defeat-the-giant-mole"));
  die([killer]);
  assert.ok(completed(killer).includes("defeat-the-giant-mole"), "alone it counts");
  mode = "none";
  const main = demonicPacts("shared-kill-not-iron");
  hooks.onNpcDeath({ killer: main, damagers: [main, other], npc: npc("Giant Mole"), npcId: 5779, location: { x: 0, y: 0, z: 0 } });
  assert.ok(completed(main).includes("defeat-the-giant-mole"), "not an Ironman: a shared kill still counts");
});

test("a shared group-boss kill still credits an Ironman (Wiki, Ironman Mode)", (t) => {
  const answers = custom["ironman:mode"];
  custom["ironman:mode"] = [(query) => { query.mode = "ironman"; }];
  t.after(() => { custom["ironman:mode"] = answers; });
  const other = demonicPacts("group-boss-helper");
  for (const [boss, id] of [["Nex", "defeat-nex"], ["Yama", "defeat-yama-1-time"], ["Zalcano", "defeat-zalcano"],
    ["The Nightmare", "defeat-the-nightmare"], ["Callisto", "defeat-callisto-150-times"]]) {
    const killer = demonicPacts(`group-boss-${id}`);
    assert.ok(catalog.leagues["6"].tasks.some((entry) => entry.id === id), id);
    hooks.onNpcDeath({ killer, damagers: [killer, other], npc: npc(boss), npcId: -1, location: { x: 0, y: 0, z: 0 } });
    const progress = killer.getAttribute("league:task-kills") ?? {};
    assert.ok(completed(killer).includes(id) || progress[id] === 1, `${boss}: ${JSON.stringify(progress)}`);
  }
});

test("Create an Amulet of Blood Fury: the shard-on-fury creation completes it in every league (#6854)", () => {
  for (const [league, make] of [["2", trailblazer], ["4", (name) => character(name)], ["6", demonicPacts]]) {
    assert.ok(catalog.leagues[league].tasks.some((entry) => entry.id === "create-an-amulet-of-blood-fury"), `league ${league} has the task`);
    const maker = make(`blood-fury-${league}`);
    // Making an Amulet of fury (Crafting) is not the blood fury.
    emit("skills:produced", { player: maker, itemId: core.ItemIdentifiers.AMULET_OF_FURY, amount: 1 });
    assert.ok(!completed(maker).includes("create-an-amulet-of-blood-fury"));
    emit("blood-fury:created", { player: maker, itemId: core.ItemIdentifiers.AMULET_OF_BLOOD_FURY });
    assert.ok(completed(maker).includes("create-an-amulet-of-blood-fury"), `league ${league}`);
  }
  // A main character's amulet completes nothing.
  const main = character("blood-fury-main", "main");
  emit("blood-fury:created", { player: main, itemId: core.ItemIdentifiers.AMULET_OF_BLOOD_FURY });
  assert.deepEqual(completed(main), []);
});

test("a credited solo trigger counts the encounter's report, not the death-blow condition", () => {
  const { conditionalKill } = require("../plugins/modes/leaguetasks/Triggers.LeagueTasks")._test;
  assert.equal(conditionalKill({ kind: "kill", npcs: ["Royal Titans"], count: 1, credited: true, solo: true }), false);
  assert.equal(conditionalKill({ kind: "kill", npcs: ["Callisto"], count: 1, solo: true }), true, "a death's solo stays a blow condition");
});

test("Dorgesh-Kaan chest loot and a six-cow window are overlay rows", () => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json");
  assert.deepEqual(overlay["4"]["steal-a-diamond-in-dorgesh-kaan"], { kind: "deed", event: "thieving:dorgesh-chest-looted", items: ["Uncut diamond"], count: 1 });
  assert.deepEqual(overlay["4"]["kill-6-cows-in-10-seconds"], { kind: "kill", npcs: ["Cow"], window: { count: 6, ticks: 16 } }, "10 seconds, as 5 is 8 ticks and 6 is 10");
});

test("Raging Echoes' Lumbridge kills read the killing blow: fists, spear goblins, one hit, a fire or earth spell (the conditions the Demonic Pacts deeds tests prove)", () => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json")["5"];
  assert.deepEqual(overlay["kill-a-chicken-with-your-fists"], { kind: "kill", npcs: ["Chicken"], weapons: [-1], style: "melee", count: 1 });
  assert.equal(overlay["kill-a-cow-in-one-hit"].oneHit, true);
  assert.ok(overlay["kill-a-duck-with-a-fire-spell"].spells.every((spell) => spell.startsWith("fire ")));
  assert.ok(overlay["kill-an-imp-with-an-earth-spell"].spells.every((spell) => spell.startsWith("earth ")));
  assert.deepEqual(overlay["kill-a-goblin-holding-a-spear"].npcs, [2484,2485,2486,2487,2488,2489,3045,3048,3073,3074,3075,3076]);
  assert.equal(overlay["kill-a-goblin-holding-a-spear"].worn, undefined);
  assert.equal(overlay["kill-a-spider-by-kicking-it"].fightType, "UNARMED_KICK");
  assert.equal(require("../plugins/modes/leaguetasks/Triggers.LeagueTasks")._test.conditionalKill({fightType: "UNARMED_KICK"}), true);
  assert.deepEqual(overlay["kill-a-spider-by-kicking-it"].npcs, ["Spider", "Giant spider"]);
  assert.equal(overlay["kill-a-spider-by-kicking-it"].area, 1);
  assert.equal(overlay["kill-a-barbarian-in-the-barbarian-village"].area, 1);
  assert.equal(overlay["kill-5-spinners"].count, 5);
  // The spell names are the server's own combat spells'.
  for (const spell of overlay["kill-an-imp-with-an-earth-spell"].spells.concat(overlay["kill-a-duck-with-a-fire-spell"].spells)) {
    assert.ok(core.CombatSpells[spell.toUpperCase().replace(/ /g, "_")], spell);
  }
});

test("Raging Echoes: Talk to Hans, a Fortis Colosseum ring teleport and stroking a cat complete their tasks", () => {
  worldLeague = 5;
  const player = character("echoes-small");
  worldLeague = 4;
  assert.ok(catalog.leagues["5"].tasks.some((entry) => entry.id === "talk-to-hans"));
  emit("npc:operated", { player, npc: {}, npcId: 3105, option: "talk-to" });
  assert.ok(!completed(player).includes("talk-to-hans"), "the greeting is not the age");
  emit("hans:age-told", { player });
  emit("jewellery:teleport-arrival", { player, key: "dueling", label: "Fortis Colosseum" });
  emit("cat:stroked", { player, npcId: 1619 });
  for (const id of ["talk-to-hans", "teleport-to-the-fortis-colosseum", "stroke-your-cat"]) assert.ok(completed(player).includes(id), id);
  const another = character("echoes-small-2");
  emit("jewellery:teleport-arrival", { player: another, key: "dueling", label: "Duel Arena" });
  assert.ok(!completed(another).includes("teleport-to-the-fortis-colosseum"));
});

test("Trailblazer League 2020: Slayer points, Bigger and Badder, a Dorgesh-Kaan diamond and Zahur's 1,000 potions", () => {
  const Slayer = require("../plugins/skills/slayer/Data.Slayer");
  Slayer.init({ core });
  const names = [...Slayer.get().unlockByBit.values()].map((entry) => entry.name);
  assert.ok(names.includes("Bigger and Badder"), `the shop entry's cache name: ${names.filter((name) => /bigg/i.test(name))}`);
  worldLeague = 2;
  const player = character("league2-small");
  worldLeague = 4;
  for (const id of ["earn-some-slayer-points", "unlock-bigger-and-badder", "steal-a-diamond-in-dorgesh-kaan-misthalin", "steal-a-diamond-in-dorgesh-kaan-asgarnia", "have-zahur-make-1-000-unfinished-potions-at-once"]) {
    assert.ok(catalog.leagues["2"].tasks.some((entry) => entry.id === id), id);
  }
  emit("slayer:unlocked", { player, bit: 1, name: "Stop the Wyvern" });
  assert.ok(!completed(player).includes("unlock-bigger-and-badder"));
  emit("slayer:unlocked", { player, bit: 2, name: "Bigger and Badder" });
  emit("slayer:points-earned", { player, points: 10 });
  emit("thieving:dorgesh-chest-looted", { player, itemId: core.ItemIdentifiers.UNCUT_DIAMOND });
  emit("zahur:unfinished-made", { player, amount: 600 });
  emit("zahur:unfinished-made", { player, amount: 400 });
  assert.ok(!completed(player).includes("have-zahur-make-1-000-unfinished-potions-at-once"), "two visits do not add up: 'in one go'");
  emit("zahur:unfinished-made", { player, amount: 1000 });
  for (const id of ["earn-some-slayer-points", "unlock-bigger-and-badder", "steal-a-diamond-in-dorgesh-kaan-misthalin", "steal-a-diamond-in-dorgesh-kaan-asgarnia", "have-zahur-make-1-000-unfinished-potions-at-once"]) {
    assert.ok(completed(player).includes(id), id);
  }
});

test("Trailblazer League 2020: the Theatre of Blood timed tasks need the challenge time and three players or fewer", () => {
  worldLeague = 2;
  const player = character("league2-tob");
  worldLeague = 4;
  emit("tob:completed", { player, mode: "normal", deaths: 0, ticks: 2001, size: 3 });
  emit("tob:completed", { player, mode: "normal", deaths: 0, ticks: 1900, size: 4 });
  assert.ok(!completed(player).includes("complete-the-theatre-of-blood-in-20-00"), "too slow, then too many players");
  emit("tob:completed", { player, mode: "normal", deaths: 0, ticks: 2000, size: 3 });
  assert.ok(completed(player).includes("complete-the-theatre-of-blood-in-20-00"));
  assert.ok(!completed(player).includes("complete-the-theatre-of-blood-in-16-00"));
  emit("tob:completed", { player, mode: "normal", deaths: 1, ticks: 1599, size: 1 });
  assert.ok(completed(player).includes("complete-the-theatre-of-blood-in-16-00"));
});

test("Trailblazer League 2020: Defeat the Nightmare in 3:00 needs the kill time and five players or fewer, not Phosani's", () => {
  worldLeague = 2;
  const player = character("league2-nightmare");
  worldLeague = 4;
  emit("nightmare:killed", { player, phosani: false, ticks: 301, team: 2 });
  emit("nightmare:killed", { player, phosani: false, ticks: 250, team: 6 });
  emit("nightmare:killed", { player, phosani: true, ticks: 200, team: 1 });
  assert.ok(!completed(player).includes("defeat-the-nightmare-in-3-00"));
  emit("nightmare:killed", { player, phosani: false, ticks: 300, team: 5 });
  assert.ok(completed(player).includes("defeat-the-nightmare-in-3-00"));
});

test("Trailblazer League 2020: level 5 in every Barbarian Assault role waits for the lowest role", () => {
  worldLeague = 2;
  const player = character("league2-ba");
  worldLeague = 4;
  emit("barbarian-assault:role-levelled", { player, role: "ATTACKER", level: 5, lowest: 4 });
  assert.ok(!completed(player).includes("reach-level-5-in-every-barbarian-assault-role"));
  emit("barbarian-assault:role-levelled", { player, role: "HEALER", level: 5, lowest: 5 });
  assert.ok(completed(player).includes("reach-level-5-in-every-barbarian-assault-role"));
});

test("Trailblazer League 2020: 50 red chinchompas count in Kandarin only", (t) => {
  const answers = custom["league:area-at"];
  let area = 5;
  custom["league:area-at"] = [(query) => { query.area = area; }];
  t.after(() => { custom["league:area-at"] = answers; });
  worldLeague = 2;
  const player = character("league2-chins");
  worldLeague = 4;
  const catchOne = () => emit("hunter:success", { player, method: "box", npcId: npcId("Carnivorous chinchompa") });
  for (let i = 0; i < 50; i++) catchOne();
  assert.ok(!completed(player).includes("catch-50-red-chinchompas-in-kandarin"), "none counted outside Kandarin");
  area = 4;
  for (let i = 0; i < 49; i++) catchOne();
  assert.ok(!completed(player).includes("catch-50-red-chinchompas-in-kandarin"));
  catchOne();
  assert.ok(completed(player).includes("catch-50-red-chinchompas-in-kandarin"));
});

test("a doubled box-trap catch counts as 2 toward a chinchompa task (rsprox 120: the task's count rises by 2 a catch)", (t) => {
  const answers = custom["league:area-at"];
  custom["league:area-at"] = [(query) => { query.area = 0; }];
  t.after(() => { custom["league:area-at"] = answers; });
  worldLeague = 5;
  const player = character("doublechins");
  worldLeague = 4;
  const doubled = () => emit("hunter:success", { player, method: "box", npcId: npcId("Chinchompa"), catches: 2 });
  for (let i = 0; i < 24; i++) doubled();
  assert.ok(!completed(player).includes("catch-50-grey-chinchompas"), "48 so far");
  doubled();
  assert.ok(completed(player).includes("catch-50-grey-chinchompas"), "25 doubled catches are 50");
});

test("Mine 250 Blessed Bone Shards counts every shard a swing gives (rsprox 1105: the task count rose by 1 to 3 a swing, 250 at tick 15584)", (t) => {
  const answers = custom["league:area-at"];
  custom["league:area-at"] = [(query) => { query.area = 21; }];
  t.after(() => { custom["league:area-at"] = answers; });
  worldLeague = 6;
  const player = character("shardminer");
  worldLeague = 4;
  const shards = core.ItemIdentifiers.BLESSED_BONE_SHARDS;
  for (let i = 0; i < 83; i++) emit("mining:success", { player, itemId: shards, amount: 3 });
  assert.ok(!completed(player).includes("mine-250-blessed-bone-shards"), "249 shards");
  emit("mining:success", { player, itemId: shards, amount: 1 });
  assert.ok(completed(player).includes("mine-250-blessed-bone-shards"), "250 shards");
});

test("the Zanaris advanced jutting wall completes 'Take the Advanced Shortcut to the Cosmic Altar'; the medium one does not (Trailblazer Reloaded)", () => {
  const walker = character("cosmicshortcut");
  const cross = (shortcut) => { for (const handler of custom["agility:obstacle"] ?? []) handler({ player: walker, objectId: 17002, shortcut, location: { x: 2400, y: 4404, z: 0 } }); };
  cross("Jutting wall (Zanaris, medium)");
  assert.ok(!completed(walker).includes("take-the-advanced-shortcut-to-the-cosmic-altar"));
  cross("Jutting wall (Zanaris, advanced)");
  assert.ok(completed(walker).includes("take-the-advanced-shortcut-to-the-cosmic-altar"));
});

test("building a Gold sink completes 'Build a Gold Sink'; another sink does not (Trailblazer Reloaded)", () => {
  const player = character("goldsink");
  emit("construction:furniture-built", { player, key: "SINK" });
  assert.ok(!completed(player).includes("build-a-gold-sink"));
  emit("construction:furniture-built", { player, key: "GOLD_SINK" });
  assert.ok(completed(player).includes("build-a-gold-sink"));
});

test("spending a blood essence's last charge completes 'Fully deplete a Blood Essence' (Trailblazer Reloaded)", () => {
  const player = character("bloodessence");
  assert.ok(!completed(player).includes("fully-deplete-a-blood-essence"));
  emit("runecrafting:blood-essence-depleted", { player });
  assert.ok(completed(player).includes("fully-deplete-a-blood-essence"));
});

test("the real prayer-book Read completes the lectern task in leagues 4 and 5 only when near a lectern", () => {
  core.ObjectDefinition.init();
  const readApi = PluginManager.createApi('LeagueLecternRegression');
  require('../plugins/quests/quests/GreatBrainRobbery.Quest')({ ...readApi, emitCustomEvent: emit });
  const lectern = new core.GameObject(core.ObjectIdentifiers.LECTERN, new core.Location(3203, 3202, 0), 10, 0, null);
  core.MapObjects.add(lectern);
  try {
    for (const league of [4, 5]) {
      worldLeague = league;
      const player = character(`lecternread${league}`);
      const item = new core.Item(core.ItemIdentifiers.PRAYER_BOOK_2, 1);
      player.getInventory().setItem(0, item);
      const read = () => PluginManager.emitItemAction({ player, item, itemId: item.getId(), slot: 0, interfaceId: core.Inventory.INTERFACE_ID, option: 'Read', clickType: 1, handled: false });
      player.setLocation(new core.Location(3210, 3200, 0));
      read();
      assert.ok(!completed(player).includes('read-a-prayer-book-near-a-lectern'));
      player.setLocation(new core.Location(3200, 3200, 0));
      read();
      assert.ok(completed(player).includes('read-a-prayer-book-near-a-lectern'), `league ${league}`);
    }
  } finally {
    core.MapObjects.remove(lectern);
    worldLeague = 4;
  }
});

test("an old boot fished in the Stranglewood completes 'Fish an old boot in stranglewood'; the park pond's or another catch does not (Trailblazer Reloaded)", () => {
  const player = character("stranglewoodboot");
  const catchOf = (itemId, place) => emit("fishing:junk", { player, itemId, amount: 1, place });
  catchOf(core.ItemIdentifiers.OLD_BOOT, "fortis-park");
  assert.ok(!completed(player).includes("fish-an-old-boot-in-stranglewood"), "not the park pond's");
  catchOf(core.ItemIdentifiers.CASKET, "stranglewood");
  assert.ok(!completed(player).includes("fish-an-old-boot-in-stranglewood"), "a casket is not a boot");
  catchOf(core.ItemIdentifiers.OLD_BOOT, "stranglewood");
  assert.ok(completed(player).includes("fish-an-old-boot-in-stranglewood"));
});

test("lucky jar loot awards the crossbow task only after receipt in Morytania, including a deferred full-inventory retry", t => {
  const { H } = require('../plugins/skills/hunter/Context.Hunter');
  const previous = { ...H };
  t.after(() => Object.assign(H, previous));
  H.core = core;
  H.data = require('../plugins/skills/hunter/Data.Hunter').build(core);
  H.api = { emitCustomEvent: (name, event) => {
    if (name === 'hunter:lucky-loot') event.rewards = [[core.ItemIdentifiers.RUNE_CROSSBOW, 1], [core.ItemIdentifiers.DRAGON_DAGGER, 1]];
    if (name === 'hunter:jar-kept') event.kept = true;
    emitted.push([name, event]);
    emit(name, event);
  } };
  const { loot } = require('../plugins/skills/hunter/Catching.Hunter');
  require('../plugins/modes/leagueareas/Common.LeagueAreaUnlocks').init(api);
  const Regions = require('../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks');
  const areaAt = custom['league:area-at'];
  custom['league:area-at'] = [q => { q.area = Regions.areaAt(q.league, q.x, q.y); }];
  t.after(() => { custom['league:area-at'] = areaAt; worldLeague = 4; });
  worldLeague = 2;
  const I = core.ItemIdentifiers, task = 'obtain-a-rune-crossbow-from-a-lucky-impling';
  for (const [name, x, y, credit] of [['outside', 3222, 3218, false], ['mory', 3500, 3480, true]]) {
    const player = character(`lucky-${name}`), inv = player.getInventory();
    player.setLocation(new core.Location(x, y, 0));
    inv.adds(I.LUCKY_IMPLING_JAR, 1);
    inv.adds(I.LOGS, 27);
    const open = () => loot({ player, itemId: I.LUCKY_IMPLING_JAR });
    const rewardEvents = () => emitted.filter(([name, e]) => name === 'hunter:impling-reward' && e.player === player);
    open();
    assert.equal(inv.getAmount(I.RUNE_CROSSBOW), 0);
    assert.equal(inv.getAmount(I.LUCKY_IMPLING_JAR), 1);
    assert.equal(rewardEvents().length, 0, 'no receipt event on failed exchange');
    assert.ok(!completed(player).includes(task));
    inv.deleteNumber(I.LOGS, 2);
    open();
    assert.equal(inv.getAmount(I.RUNE_CROSSBOW), 1);
    assert.equal(inv.getAmount(I.LUCKY_IMPLING_JAR), 0);
    assert.equal(completed(player).includes(task), credit, name);
    assert.equal(rewardEvents().filter(([,e]) => e.itemId === I.RUNE_CROSSBOW).length, 1);
    open();
    assert.equal(rewardEvents().filter(([,e]) => e.itemId === I.RUNE_CROSSBOW).length, 1, 'no jar, no repeated event');
  }
  const player = character('wrong-impling');
  player.setLocation(new core.Location(3500, 3480, 0));
  emit('hunter:impling-reward', { player, impling: 'DRAGON', itemId: I.RUNE_CROSSBOW });
  emit('hunter:impling-reward', { player, impling: 'LUCKY', itemId: I.COINS });
  assert.ok(!completed(player).includes(task));
});

test("Raging Echoes maps the deeds it shares with the other leagues (Puro-Puro crop circle, Thurgo's pie, three chickens in 6 seconds)", () => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json");
  for (const id of ["enter-puro-puro-from-gielinor", "give-thurgo-a-redberry-pie", "kill-three-chickens-in-6-seconds"]) {
    assert.ok(overlay["5"][id]?.kind, `league 5: ${id} is mapped`);
    assert.deepEqual(overlay["5"][id], overlay["4"][id], `the same trigger as Trailblazer Reloaded's`);
  }
});

test("Obtain a Cake from a Nest is a Raging Echoes deed on a swapped cake from the Aldarin nest", () => {
  const row = require("../plugins/modes/data/league-task-triggers.json")["5"]["obtain-a-cake-from-a-nest"];
  assert.deepEqual(row, { kind: "deed", event: "aldarin-nest:retrieved", where: { itemId: 1891, swapped: true }, count: 1 });
});

// Update:Christmas 2020: opening the Task List grants Trailblazer's 250-point boon.
test("opening the Task List completes the Trailblazer Boon", () => {
  const previous = worldLeague;
  worldLeague = 2;
  try {
    const player = character("trailblazer-boon");
    assert.equal(completed(player).includes("trailblazer-boon"), false);
    const [group, child] = require("../plugins/modes/leaguetasks/Common.LeagueTasks").data.interface.openButton;
    hooks[`button:${uid(group, child)}`]({ player });
    assert.equal(completed(player).includes("trailblazer-boon"), true);
  } finally {
    worldLeague = previous;
  }
});

test("Trailblazer Reloaded's full prospector outfit takes golden and ordinary pieces mixed (6 December 2023 changes)", () => {
  const miner = character("goldprospector");
  const saved = custom["league:areas"];
  custom["league:areas"] = [(query) => { query.league = 4; query.areas = [1, 2, 3]; query.unlocked = [1, 2, 3]; }];
  try {
    const wear = (...names) => {
      miner.getEquipment = () => ({ getItems: () => names.map((name) => ({ getId: () => itemId(name) })) });
      emit("equipment:changed", { player: miner });
      return completed(miner).includes("equip-a-full-prospector-outfit");
    };
    assert.equal(wear("Golden prospector helmet", "Prospector jacket", "Golden prospector legs"), false, "a piece short");
    assert.equal(wear("Golden prospector helmet", "Prospector jacket", "Golden prospector legs", "Prospector boots"), true);
  } finally {
    if (saved) custom["league:areas"] = saved; else delete custom["league:areas"];
  }
});

test("Twisted Konar offers historic assignments and counts the right monsters", () => {
  const player = character("TwKonar");
  player.setAttribute("league:type", 1);
  const data = require("../plugins/skills/slayer/Data.Slayer");
  const slayer = require("../plugins/skills/slayer/Tasks.Slayer");
  data.init(api);
  slayer.init(api);
  const master = data.get().masters.get(8);
  assert.ok(!slayer.taskPool(player, master).some(row => row.task.name === "sulphur lizards"));
  setLevel(player, Skill.SLAYER, 99);
  const pool = slayer.taskPool(player, master);
  const located = master.tasks.filter(row => row.areaRows.length && pool.some(entry => entry.task.id === row.task.id));
  assert.ok(located.length > 0);
  for (const row of located) {
    assert.deepEqual(pool.find(entry => entry.task.id === row.task.id).areaRows, row.areaRows, row.task.name);
  }
  for (const name of ["sulphur lizard", "brutal black dragon", "undead druid", "temple spider"]) {
    const task = pool.find(row => row.task.name === name + "s")?.task;
    assert.ok(task, name);
    const current = { masterId: master.id, taskId: task.id, task };
    const target = { getId: () => 0, getLocation: () => player.getLocation() };
    assert.equal(slayer.countsFor(current, target, player, { id: 0, name: "Guard" }), false);
    assert.equal(slayer.countsFor(current, target, player, { id: 0, name }), true);
  }
  for (const row of pool) api.emitCustomEvent("slayer:task-completed", { player, task: row.task.name });
  const required = require("../plugins/modes/leaguetasks/Common.LeagueTasks").catalog(1).tasks.filter(t => t.trigger?.event === "twisted:assignment");
  assert.ok(required.length > 20);
  assert.deepEqual(required.filter(t => !completed(player).includes(t.id)).map(t => t.id), []);
  player.setAttribute("league:type", 2);
  assert.equal(slayer.taskPool(player, master), master.tasks);
});

test("Twisted relic handlers use the selected slots only", t => {
  const player = character("TwRelics");
  player.setAttribute("league:type", 1);
  const modifiers = {};
  const relicApi = { ...api,
    registerPrayerDrainRateModifier: fn => modifiers.drain = fn,
    registerIncomingDamageModifier: fn => modifiers.incoming = fn,
    registerMeleeAttackAccuracyModifier() {}, registerRangedAttackAccuracyModifier() {},
    registerMagicAttackAccuracyModifier() {}, onCombatHitDamage: fn => modifiers.damage = fn,
  };
  require("../plugins/modes/leaguerelics/Common.LeagueRelics").init(relicApi);
  require("../plugins/modes/leaguerelics/Twisted.LeagueRelics")(relicApi);
  const emit = (name, fields = {}) => {
    const e = { player, ...fields };
    api.emitCustomEvent(name, e);
    return e;
  };
  player.setAttribute("league:relics", { 0: 3, 1: 1, 3: 1, 4: 2 });
  assert.equal(modifiers.drain(player, 8), 4);
  assert.equal(emit("farming:pick", { herb: true, amount: 1 }).amount, 3);
  assert.equal(emit("farming:player-growth-rate", { rate: 1 }).rate, 5);
  assert.equal(emit("blast-mine:collect", { amount: 3 }).amount, 9);
  assert.equal(emit("wintertodt:cold").protected, true);
  assert.equal(emit("minigame:points", { minigame: "wintertodt", points: 2 }).points, 6);
  const npc = { isNpc: () => true };
  const hit = new core.HitDamage(20, core.HitMask.RED);
  modifiers.incoming(player, hit, { attacker: npc });
  assert.equal(hit.getDamage(), 10);
  player.setAttribute("league:relics", { 1: 2, 3: 2 });
  assert.equal(emit("wintertodt:cold", { protected: false }).protected, false);
  assert.equal(emit("blast-mine:bank-ores").bank, true);
  assert.equal(emit("wintertodt:bank-rewards").bank, true);
  const itemId = core.ItemIdentifiers.LOGS;
  assert.equal(emit("storage:room", { skill: Skill.FARMING, itemId, room: false }).room, true);
  const bank = player.getBank(core.Bank.getTabForItem(player, itemId));
  const before = bank.getAmount(itemId);
  assert.equal(emit("storage:gather", { skill: Skill.WOODCUTTING, itemId, amount: 1, stored: 0 }).stored, 1);
  assert.equal(bank.getAmount(itemId), before + 1);
  // Exercise the operator and cart delivery paths. Both supply notes, but the bank stores plain items.
  let collect;
  require("../plugins/areas/BlastMine.plugin").register({
    ...api, onNpcInteraction: (_, actions) => { collect = actions.Collect; },
    onObjectInteraction() {}, onPlayerLogout() {}, onPlayerLogin() {},
  });
  const coal = core.ItemIdentifiers.COAL;
  const coalNote = core.ItemDefinition.forId(coal).getNoteId();
  const amount = item => player.getBank(core.Bank.getTabForItem(player, item)).getAmount(item);
  player.setAttribute("blast-mine:sack", { [coalNote]: 10 });
  collect({ player });
  assert.equal(amount(coal), 10);
  assert.equal(amount(coalNote), 0);
  assert.deepEqual(player.getAttribute("blast-mine:sack"), {});

  const shared = require("../plugins/minigames/wintertodt/Shared.Wintertodt");
  const round = require("../plugins/minigames/wintertodt/Round.Wintertodt");
  const rewards = require("../plugins/minigames/wintertodt/Rewards.Wintertodt");
  const cart = require("../plugins/minigames/wintertodt/Cart.Wintertodt");
  const logs = core.ItemIdentifiers.MAGIC_LOGS;
  const logNote = core.ItemDefinition.forId(logs).getNoteId();
  t.mock.method(shared, "api", () => api);
  t.mock.method(shared, "core", () => core);
  t.mock.method(shared, "startAction", (_, action, tick) => tick(3));
  for (const key of ["sound", "spam", "animate", "statement"]) t.mock.method(shared, key, () => {});
  t.mock.method(rewards, "roll", () => ({ id: logNote, amount: 10 }));
  round.setRewardsOwed(player, 1);
  cart.search({ player });
  assert.equal(round.rewardsOwed(player), 0);
  assert.equal(amount(logs), 10);
  assert.equal(amount(logNote), 0);
  modifiers.damage({ attacker: player, target: npc, damage: hit, accurate: true });
  assert.equal(hit.getDamage(), 11);
  player.setAttribute("league:relics", { 1: 3, 3: 3 });
  assert.equal(emit("slayer:task-offer").amount, "master");
  assert.equal(emit("farming:contract-offer").choose, true);
  assert.equal(emit("treasure-trails:trail-length", { length: 6, minimum: 3 }).length, 3);
  assert.equal(emit("treasure-trails:scroll-boxes").unlocked, true);
  player.setAttribute("league:type", 2);
  assert.equal(emit("farming:contract-offer", { choose: false }).choose, false);
});

test("Twisted shows the retired tasks without gifting points and tracks gameplay", () => {
  const old = worldLeague;
  try {
    worldLeague = 1;
    const player = character("TwistedTest");
    const tasks = require("../plugins/modes/leaguetasks/Common.LeagueTasks").catalog(1).tasks;
    assert.equal(tasks.length, 495);
    assert.equal(new Set(tasks.map(task => task.id)).size, 495);
    const retired = tasks.filter(task => !task.trigger).map(task => task.id);
    assert.equal(retired.length, 6);
    assert.deepEqual(completed(player).filter(id => retired.includes(id)), []);
    const total = points(player);
    assert.equal(total, 0);
    api.emitCustomEvent("league:login", { player, league: 1 });
    assert.equal(points(player), total);
    assert.ok(retired.every(id => !completed(player).includes(id)));
    api.emitCustomEvent("blast-mine:ore-collected", { player, itemId: 448, amount: 1 });
    assert.equal(points(player), total);
    api.emitCustomEvent("blast-mine:ore-collected", { player, itemId: 450, amount: 1 });
    assert.ok(completed(player).includes("obtain-adamantite-ore-at-the-blast-mine"));
    api.emitCustomEvent("slayer:task-completed", { player, task: "Jellies" });
    assert.ok(completed(player).includes("complete-a-jelly-task"));
    api.emitCustomEvent("farming:contract-completed", { player, completed: 24 });
    assert.ok(!completed(player).includes("complete-25-farming-contracts"));
    api.emitCustomEvent("farming:contract-completed", { player, completed: 25 });
    assert.ok(completed(player).includes("complete-25-farming-contracts"));
    for (const itemId of [1, 1, 2]) api.emitCustomEvent("cox:unique-received", { player, itemId, table: [1, 2] });
    assert.ok(completed(player).includes("receive-all-chambers-of-xeric-uniques"));
  } finally {
    worldLeague = old;
  }
});
