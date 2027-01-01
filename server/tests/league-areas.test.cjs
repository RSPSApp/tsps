// Run after `yarn build`: node --test tests/league-areas.test.cjs
// League areas (docs/leagues.md, Areas): the defaults a league character starts with, the map
// squares each area owns, a refused walk, teleport and respawn into a locked area, an unlock at
// the threshold (and not before, nor past the third pick), the area interface's captured flow,
// its teleport, and a reload.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { GameConstants } = require("../dist/game/GameConstants");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Direction } = require("../dist/game/model/Direction");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const AREAS = 512;
const SIDE_PANEL = 656;
const SELECTION = [10662, 10663, 10664, 10665, 10666, 10667];
const LAST_VIEWED = 11693;
const AVAILABLE = 11695;
const THRESHOLD_STRUCTS = [5971, 5972, 5973, 5974, 5975];
const MISTHALIN = 1, KARAMJA = 2, ASGARNIA = 3, KANDARIN = 4, MORYTANIA = 5, DESERT = 6, TIRANNWN = 7, FREMENNIK = 8, WILDERNESS = 11, KOUREND = 20, VARLAMORE = 21;
const uid = (group, child) => (group << 16) | child;

let core;
const hooks = {};
const custom = {};
const emitted = [];
const objectOptions = new Map();
let inCombat = false;
/** world.json pluginConfig "league:type": a Trailblazer Reloaded world, 5 while a Raging Echoes character is made. */
let worldLeague = 4;
/** The characters whose first grave's tutorial with Death is running. */
const inDeathTutorial = new Set();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  GameConstants.setWorldProfile("league"); // a league world
  core.TeleportHandler.checkReqs = () => true;
  core.CombatFactory.inCombat = () => inCombat;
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
  const api = new Proxy({
    core,
    persistAttribute: (key, value) => PlayerSave.persistAttribute(key, value),
    getPluginConfig: (key, fallback) => (key === "league:type" ? worldLeague : fallback),
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    registerCommand: (name, handler) => (hooks[`command:${name}`] = handler),
    onInterfaceActionButton: (ids, handler) => {
      for (const id of [].concat(ids)) on(`button:${id}`)(handler);
    },
    onObjectInteraction: (name, options) => objectOptions.set(name, options),
    onObjectFirstClick: (id, handler) => (hooks[`object:${id}`] = handler),
    onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)),
    emitCustomEvent: (name, payload) => {
      emitted.push([name, payload]);
      for (const handler of custom[name] ?? []) handler(payload);
    },
  }, { get: (target, key) => (key in target ? target[key] : on(String(key))) });
  require("../plugins/modes/Base.LeagueMode").register(api);
  require("../plugins/modes/Points.LeagueMode").register(api);
  require("../plugins/modes/Relics.LeagueMode").register(api);
  require("../plugins/modes/AreaUnlocks.LeagueMode").register(api);
  require("../plugins/areas/DeathsOffice.plugin").register(api);
  // The Gravestones plugin's answer, as far as Death's Office asks it here.
  api.onCustomEvent("gravestones:state", (state) => (state.inTutorial = inDeathTutorial.has(state.player)));
});

/** A real player whose packets are recorded; logged in as a new character of `profile`. */
function character(name, profile = "league", { login = true, restore = null, session = null } = {}) {
  const player = new Player(session);
  player.setUsername(name);
  player.setProfile(profile);
  if (restore) restore.applyToPlayer(player);
  const sent = { messages: [], varbits: new Map(), scripts: [], subs: [], flags: [], sounds: [], content: [], destinations: [], removals: 0, mapOpen: false, mapToggles: 0 };
  const sender = new Proxy({}, {
    get: (target, key) => {
      switch (key) {
        case "sendDestination": return (x, y) => (sent.destinations.push([x, y]), sender);
        case "sendVarbit": return (id, value) => (sent.varbits.set(id, value), sender);
        case "sendInterfaceScript": return (id, args) => (sent.scripts.push([id, args]), sender);
        case "sendSubInterface": return (target, group) => (sent.subs.push([target, group]), sender);
        case "sendInterface": return (group) => (sent.subs.push(["main", group]), sender);
        case "sendInterfaceFlagsRange": return (...args) => (sent.flags.push(args), sender);
        case "sendSound": return (...args) => (sent.sounds.push(args), sender);
        case "sendContentData": return (source, datasets) => (sent.content.push(datasets), sender);
        case "isWorldMapOpen": return () => sent.mapOpen;
        case "toggleWorldMap": return () => ((sent.mapOpen = !sent.mapOpen), sent.mapToggles++, sender);
        case "sendInterfaceRemoval": return () => (sent.removals++, sender);
        // Nothing is left open: each close counted is one the content asked for itself.
        case "hasModalInterface": case "hasInputPrompt": return () => false;
        default: return () => sender;
      }
    },
  });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => sent.messages.push(text);
  if (login) hooks.onPlayerLogin({ player, username: name, isNewAccount: !restore, profile });
  return Object.assign(player, { sent });
}

function completeTasks(player, count) {
  for (let i = 0; i < count; i++) {
    hooks["command:leaguetask"]({ player, parts: ["leaguetask", `task-${i}-${Math.random()}`, "10"] });
  }
}

const query = (name, payload) => {
  for (const handler of custom[name]) handler(payload);
  return payload;
};

const areaAt = (x, y, extra = {}) => query("league:area-at", { x, y, ...extra }).area;
const at = (x, y, z = 0) => new core.Location(x, y, z);
const popups = (title) => emitted.filter(([name, payload]) => name === "notification:show" && payload.title === title).map(([, payload]) => payload);
const thresholds = (player) => {
  const structs = new Map(player.sent.content.at(-1).find((entry) => entry.key === "structOverrides").rows.map((row) => [row.structId, row.params]));
  return THRESHOLD_STRUCTS.map((id) => structs.get(id)[1010]);
};

function openAreas(player) {
  return hooks[`button:${uid(SIDE_PANEL, 40)}`]({ player });
}

test("Twisted explains its fixed region without opening the area picker", () => {
  const player = character("twistedarea", "league", { login: false });
  player.setAttribute("league:type", 1);
  assert.equal(openAreas(player), true);
  assert.match(player.sent.messages.at(-1), /Great Kourend and the Kebos Lowlands/);
  assert.deepEqual(player.sent.subs, []);
  assert.equal(player.getAttribute("league:areas"), undefined);
});

function viewArea(player, area) {
  const button = areaButton(area);
  return hooks[`button:${button}`]({ player, buttonId: button });
}

/** The shield component of an area, from the plugin's own data (the cache's region_data table). */
function areaButton(area) {
  return require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks").area(area).shield;
}

test("a new league character starts with Misthalin and Karamja; a main character has no areas", () => {
  const league = character("starter");
  assert.deepEqual(league.getAttribute("league:areas"), [MISTHALIN, KARAMJA]);
  assert.deepEqual(SELECTION.map((varbit) => league.sent.varbits.get(varbit)), [1, 2, 0, 0, 0, 0], "league_area_selection_0..5");
  assert.equal(league.sent.varbits.get(LAST_VIEWED), 0);
  assert.equal(league.sent.varbits.get(AVAILABLE), 0, "no pick affordable yet");
  assert.deepEqual(thresholds(league), [0, 0, 60, 140, 300], "Wiki: Trailblazer Reloaded's unlocks at 60, 140 and 300 tasks");
  const structs = league.sent.content.at(-1).find((entry) => entry.key === "structOverrides").rows.map((row) => row.structId);
  assert.ok(structs.includes(4699) && structs.includes(5971), "one packet carries the relic catalog and the area thresholds");
  assert.equal(areaAt(league.getLocation().getX(), league.getLocation().getY()), MISTHALIN, "a new character starts in Misthalin (this world's spawn is on the Wilderness ditch)");
  const areas = query("league:areas", { player: league });
  assert.deepEqual([areas.league, areas.unlocked, areas.next, areas.available], [4, [1, 2], { slot: 2, tasks: 60 }, false]);
  assert.deepEqual(areas.areas, [1, 2, 3, 4, 5, 6, 7, 8, 11, 20], "every area of the league, for the task list's locked-area rule");

  const main = character("mainstarter", "main");
  assert.equal(main.getAttribute("league:areas"), undefined);
  assert.equal(main.sent.varbits.has(SELECTION[0]), false);
  assert.deepEqual(query("league:areas", { player: main }).unlocked, []);

  worldLeague = 5;
  const echoes = character("echoesstarter");
  worldLeague = 4;
  assert.deepEqual(thresholds(echoes), [0, 0, 90, 200, 400], "Wiki: Raging Echoes' unlocks at 90, 200 and 400 tasks");
});

test("Trailblazer Reloaded completes each area's quests with it: Misthalin's and Karamja's at the start (Wiki, Areas)", () => {
  const league = character("areaquests");
  const given = emitted.filter(([name, payload]) => name === "league:complete-quests" && payload.player === league).map(([, payload]) => payload.quests);
  assert.ok(given.some((quests) => quests.includes("Druidic Ritual") && quests.includes("Fairytale II - Cure a Queen")), "Misthalin's");
  assert.ok(given.some((quests) => quests.includes("Shilo Village") && quests.includes("Jungle Potion")), "Karamja's");
  assert.equal(given.length, 2, "no area not yet unlocked");
});

test("Trailblazer League (2020) completes each area's diary tasks with it (Wiki, Areas)", () => {
  worldLeague = 2;
  const league = character("trailblazerdiaries");
  worldLeague = 4;
  const done = emitted.filter(([name, payload]) => name === "diary:task" && payload.player === league).map(([, payload]) => `${payload.diary}:${payload.task}`);
  assert.ok(done.includes("lumbridge:grapple-across-the-river-lum"), "Misthalin's");
  assert.ok(done.includes("karamja:eat-an-oomlie-wrap"), "Karamja's");
  assert.equal(done.some((key) => key.startsWith("falador:")), false, "no area not yet unlocked");
  const { BY_KEY, TIERS } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
  for (const [diary, tier, task] of Object.values(require("../plugins/modes/data/league-areas.json").leagues["2"].diaryTasks).flat()) {
    assert.ok(TIERS.includes(tier) && BY_KEY.get(diary).tiers[tier].tasks.some((row) => row.key === task), `${diary} ${tier} ${task}`);
  }
});

test("Trailblazer Reloaded completes each area's diary tasks with it (Wiki, Areas)", () => {
  const league = character("areadiaries");
  const done = emitted.filter(([name, payload]) => name === "diary:task" && payload.player === league).map(([, payload]) => `${payload.diary}:${payload.task}`);
  assert.ok(done.includes("lumbridge:grapple-across-the-river-lum"), "Misthalin's");
  assert.ok(done.includes("karamja:eat-an-oomlie-wrap"), "Karamja's");
  assert.equal(done.some((key) => key.startsWith("falador:")), false, "no area not yet unlocked");
  const { BY_KEY, TIERS } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
  for (const [diary, tier, task] of Object.values(require("../plugins/modes/data/league-areas.json").leagues["4"].diaryTasks).flat()) {
    assert.ok(TIERS.includes(tier) && BY_KEY.get(diary).tiers[tier].tasks.some((row) => row.key === task), `${diary} ${tier} ${task}`);
  }
});

test("a Trailblazer Reloaded character whose area content predates the diary tasks gets them at its next login, once", (t) => {
  const old = character("olddiaries", "league", { login: false });
  old.setAttribute("league:area-content", [MISTHALIN, KARAMJA]);
  old.setAttribute("league:areas", [MISTHALIN, KARAMJA]);
  const tasks = () => emitted.filter(([name, payload]) => name === "diary:task" && payload.player === old).map(([, payload]) => `${payload.diary}:${payload.task}`);
  // The diaries plugin's part: a task already sent is done.
  const before = custom["diary:has-task"];
  t.after(() => { custom["diary:has-task"] = before; });
  custom["diary:has-task"] = (before ?? []).concat((query) => { query.done = tasks().includes(`${query.diary}:${query.task}`); });
  hooks.onPlayerLogin({ player: old, username: "olddiaries", isNewAccount: false, profile: "league" });
  const first = tasks();
  assert.ok(first.includes("lumbridge:grapple-across-the-river-lum"), "Misthalin's");
  assert.ok(first.includes("karamja:eat-an-oomlie-wrap"), "Karamja's");
  assert.equal(emitted.some(([name, payload]) => name === "league:complete-quests" && payload.player === old), false, "the quests were already given");
  hooks.onPlayerLogin({ player: old, username: "olddiaries", isNewAccount: false, profile: "league" });
  assert.equal(tasks().length, first.length, "not again");
});

test("a Demonic Pacts character whose diary tasks were already done is not re-sent them, so the Fremennik kings and tiara survive", (t) => {
  const fremennik = require("../plugins/achievements/diaries/FremennikDiary.AchievementDiaries");
  const rows = require("../plugins/modes/data/league-areas.json").leagues["6"].diaryTasks["8"];
  // The diaries plugin answers `diary:has-task`; here every task of the area is already done.
  const before = [custom["diary:has-task"], custom["diary:task"]];
  t.after(() => { [custom["diary:has-task"], custom["diary:task"]] = before; });
  custom["diary:has-task"] = (custom["diary:has-task"] ?? []).concat((query) => { query.done = rows.some(([diary, , task]) => diary === query.diary && task === query.task); });
  custom["diary:task"] = (custom["diary:task"] ?? []).concat(fremennik._test.onDiaryTask);
  worldLeague = 6;
  const old = character("pactsdiaries", "league", { login: false });
  worldLeague = 4;
  old.setAttribute("league:area-content", [8]);
  old.setAttribute("league:areas", [8]);
  old.setAttribute("fremennik-diary:dagannoth-kings", ["Dagannoth Rex", "Dagannoth Prime"]);
  old.setAttribute("fremennik-diary:tiara-stage", 2);
  worldLeague = 6;
  hooks.onPlayerLogin({ player: old, username: "pactsdiaries", isNewAccount: false, profile: "league" });
  worldLeague = 4;
  const sent = emitted.filter(([name, payload]) => name === "diary:task" && payload.player === old);
  assert.equal(sent.length, 0, "tasks already done are not emitted again");
  assert.deepEqual(old.getAttribute("fremennik-diary:dagannoth-kings"), ["Dagannoth Rex", "Dagannoth Prime"]);
  assert.equal(old.getAttribute("fremennik-diary:tiara-stage"), 2);
});

test("Demonic Pacts completes Thurgo's pie, the frogeel, the rum and the aether runes with their areas, at login too (Wiki)", () => {
  worldLeague = 6;
  const old = character("pactstasks", "league", { login: false });
  old.setAttribute("league:areas", [3, 4, 5, 20]);
  old.setAttribute("league:area-content", [3, 4, 5, 20]);
  hooks.onPlayerLogin({ player: old, username: "pactstasks", isNewAccount: false, profile: "league" });
  worldLeague = 4;
  const done = emitted.filter(([name, payload]) => name === "league:complete-task" && payload.player === old).map(([, payload]) => payload.id);
  assert.deepEqual(done.sort(), ["craft-100-aether-runes", "defeat-a-frogeel", "give-thurgo-a-redberry-pie", "smuggle-some-rum"]);
  const tasks = require("../plugins/modes/data/league-tasks.json").leagues["6"].tasks.map((task) => task.id);
  for (const id of done) assert.ok(tasks.includes(id), id);
  assert.ok(require("../plugins/modes/data/league-areas.json").leagues["6"].diaryTasks["5"].some(([, , task]) => task === "use-an-ectophial-to-return-to-port-phasmatys"));
});

test("Raging Echoes completes Conrad King with Kourend and The Garden of Death with the Desert (Wiki, 10 December 2024)", () => {
  worldLeague = 5;
  const old = character("echoestasks", "league", { login: false });
  old.setAttribute("league:areas", [6, 20]);
  old.setAttribute("league:area-content", [6, 20]);
  hooks.onPlayerLogin({ player: old, username: "echoestasks", isNewAccount: false, profile: "league" });
  worldLeague = 4;
  const done = emitted.filter(([name, payload]) => name === "league:complete-task" && payload.player === old).map(([, payload]) => payload.id);
  assert.deepEqual(done.sort(), ["brutally-murder-conrad-king", "complete-the-garden-of-death"]);
  const tasks = require("../plugins/modes/data/league-tasks.json").leagues["5"].tasks.map((task) => task.id);
  for (const id of done) assert.ok(tasks.includes(id), id);
});

test("Raging Echoes completes its starting area's quests with the area (Wiki, Areas)", () => {
  worldLeague = 5;
  const league = character("echoesquests");
  worldLeague = 4;
  const given = emitted.filter(([name, payload]) => name === "league:complete-quests" && payload.player === league).map(([, payload]) => payload.quests);
  assert.ok(given.some((quests) => quests.includes("Death to the Dorgeshuun") && quests.includes("Druidic Ritual")), "Misthalin's");
  assert.equal(given.some((quests) => quests.includes("Shilo Village")), false, "Karamja is not a start area");
  const emits = emitted.filter(([name, payload]) => name === "league:complete-quests" && payload.player === league);
  assert.ok(emits.every(([, payload]) => payload.items === false && payload.announce === false), "no item rewards and no per-quest lines (227/00075 tick 14461)");
  assert.deepEqual(require("../plugins/modes/data/league-areas.json").leagues["5"].quests["11"], ["Enter the Abyss", "Rune Mysteries"], "the Wilderness");
});

test("Raging Echoes completes each area's diary tasks with it, without their lines (Wiki, Areas; rsprox 227/00196 tick 93)", (t) => {
  worldLeague = 5;
  const league = character("echoesdiaries");
  worldLeague = 4;
  const ours = () => emitted.filter(([name, payload]) => name === "diary:task" && payload.player === league).map(([, payload]) => payload);
  const done = () => ours().map(({ diary, task }) => `${diary}:${task}`);
  assert.ok(done().includes("varrock:bake-a-summer-pie-in-the-cooking-guild"), "Misthalin's");
  assert.equal(done().some((key) => key.startsWith("karamja:")), false, "Karamja comes with its unlock");
  worldLeague = 5;
  t.after(() => { worldLeague = 4; });
  league.setAttribute("league:areas", [MISTHALIN, KARAMJA]);
  hooks.onPlayerLogin({ player: league, username: "echoesdiaries", isNewAccount: false, profile: "league" });
  assert.deepEqual(done().filter((key) => key.startsWith("karamja:")), [
    "travel-to-port-sarim-via-the-dock-east-of-musa-p", "travel-to-ardougne-via-the-port-near-brimhaven",
    "charter-the-lady-of-the-waves-from-cairn-isle-to", "use-the-gnome-glider-to-travel-to-karamja", "charter-a-ship-from-the-shipyard-in-the-far-east",
    "eat-an-oomlie-wrap", "kill-a-deathwing-in-the-dungeon-under-the-kharaz", "collect-5-palm-leaves",
    "create-an-antivenom-potion-whilst-standing-in-th",
  ].map((task) => `karamja:${task}`));
  assert.ok(ours().every(({ announce }) => announce === false));
  const { BY_KEY } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
  const rows = Object.values(require("../plugins/modes/data/league-areas.json").leagues["5"].diaryTasks).flat();
  for (const [diary, tier, task] of rows) assert.ok(BY_KEY.get(diary).tiers[tier].tasks.some((row) => row.key === task), `${diary} ${tier} ${task}`);
});

test("Trailblazer League (2020) completes its starting area's quests with the area (Wiki, Areas)", () => {
  worldLeague = 2;
  const league = character("trailquests");
  worldLeague = 4;
  const given = emitted.filter(([name, payload]) => name === "league:complete-quests" && payload.player === league).map(([, payload]) => payload.quests);
  assert.ok(given.some((quests) => quests.includes("Fairytale II - Cure a Queen") && quests.includes("Druidic Ritual")), "Misthalin's");
  assert.equal(given.some((quests) => quests.includes("Shilo Village")), true, "Karamja is a start area");
  const areas = require("../plugins/modes/data/league-areas.json").leagues["2"].quests;
  const start = emitted.find(([name, payload]) => name === "league:complete-quests" && payload.player === league);
  assert.equal(start[1].items, false, "the start quests hand no items, as Demonic Pacts' do");
  assert.deepEqual(start[1].quests, [...areas["1"], ...areas["2"]], "the starting areas' lists and no other");
  assert.ok(areas["6"].includes("Icthlarin's Little Helper") && areas["6"].includes("Gertrude's Cat"), "the Desert names them (Areas page)");
});

test("login leaves leagues without area rules untouched, including saved area state after reload", () => {
  // Leagues II (type 2) has area rules since its map was added (docs/plans/leagues-ii.md, step 7).
  for (const type of [1, 3]) {
    for (const savedAreas of [null, [MISTHALIN, KARAMJA, ASGARNIA]]) {
      const name = `no-areas-${type}-${savedAreas ? "saved" : "new"}`;
      const player = character(name, "league", { login: false });
      player.setAttribute("league:type", type);
      if (savedAreas) player.setAttribute("league:areas", [...savedAreas]);
      const start = at(2662, 3305); // A supported area league would correct this locked location.
      player.setLocation(start.clone());
      const login = (target) => hooks.onPlayerLogin({ player: target, username: name, isNewAccount: false, profile: "league" });
      assert.doesNotThrow(() => login(player), `league ${type} has no configured area defaults`);
      for (const target of [player, character(name, "league", { login: false, restore: PlayerSave.fromPlayer(player) })]) {
        // PlayerSave restores the registered [] default even when the original attribute was absent.
        const expectedAreas = savedAreas ?? (target === player ? undefined : []);
        assert.deepEqual(target.getAttribute("league:areas"), expectedAreas);
        assert.doesNotThrow(() => login(target), `league ${type} remains safe after save/reload`);
        assert.deepEqual(target.getAttribute("league:areas"), expectedAreas, "area state is neither created nor erased");
        assert.ok(target.getLocation().equals(start), "login does not relocate a mode without area restrictions");
        for (const varbit of [...SELECTION, LAST_VIEWED, AVAILABLE]) {
          assert.equal(target.sent.varbits.has(varbit), false, `no area varbit ${varbit}`);
        }
        const areaState = query("league:areas", { player: target });
        assert.deepEqual([areaState.league, areaState.unlocked, areaState.next, areaState.available], [null, [], null, false]);
        const teleport = { player: target, destination: at(3290, 3180), allow: null };
        hooks.onCanTeleport(teleport);
        assert.equal(teleport.allow, null, "area enforcement stays inactive");
      }
    }
  }
});

test("both supported area leagues initialize defaults and restore saved unlocks through the real save API", () => {
  const previousLeague = worldLeague;
  try {
    for (const type of [4, 5]) {
      worldLeague = type;
      const player = character(`area-mode-${type}`);
      // Raging Echoes' Karamja comes from the tutorial's pick, not the defaults.
      assert.deepEqual(player.getAttribute("league:areas"), type === 5 ? [MISTHALIN] : [MISTHALIN, KARAMJA]);
      player.setAttribute("league:areas", [MISTHALIN, KARAMJA, MORYTANIA]);
      player.setLocation(at(3495, 3491));
      const restored = character(`area-mode-${type}`, "league", { restore: PlayerSave.fromPlayer(player) });
      assert.deepEqual(restored.getAttribute("league:areas"), [MISTHALIN, KARAMJA, MORYTANIA]);
      assert.ok(restored.getLocation().equals(at(3495, 3491)), "an unlocked region stays open after reload");
      assert.deepEqual(SELECTION.map((id) => restored.sent.varbits.get(id)), [1, 2, MORYTANIA, 0, 0, 0]);
      const teleport = { player: restored, destination: at(3290, 3180), allow: null };
      hooks.onCanTeleport(teleport);
      assert.equal(teleport.allow, false, "locked areas remain enforced");
    }
  } finally {
    worldLeague = previousLeague;
  }
});

test("a league character born in Varlamore starts with varlamore_visited; other leagues and main characters do not", () => {
  const visited = core.CacheDefinitions.getVarbitId("varlamore_visited");
  assert.ok(visited != null, "the cache has the varlamore_visited varbit");
  const previousLeague = worldLeague;
  try {
    worldLeague = 6;
    const born = character("varlamore-born");
    assert.equal(born.getAttribute("league:varlamore-visited"), 1);
    assert.equal(born.sent.varbits.get(visited), 1);

    const restored = character("varlamore-born", "league", { restore: PlayerSave.fromPlayer(born) });
    assert.equal(restored.getAttribute("league:varlamore-visited"), 1);
    assert.equal(restored.sent.varbits.get(visited), 1, "the varbit is sent again at login");

    // A character made before this rule: no saved flag, backfilled at its next login.
    const previous = character("varlamore-previous", "league", { login: false });
    previous.setAttribute("league:type", 6);
    hooks.onPlayerLogin({ player: previous, username: "varlamore-previous", isNewAccount: false, profile: "league" });
    assert.equal(previous.getAttribute("league:varlamore-visited"), 1, "backfilled at the next login");
    assert.equal(previous.sent.varbits.get(visited), 1);

    worldLeague = 4;
    const reloaded = character("reloaded-born");
    assert.equal(reloaded.getAttribute("league:varlamore-visited"), undefined);
    assert.ok(!reloaded.sent.varbits.has(visited), "Trailblazer Reloaded has no Varlamore (Wiki)");

    worldLeague = 5;
    const echoes = character("echoes-born");
    assert.equal(echoes.getAttribute("league:varlamore-visited"), undefined);
    assert.ok(!echoes.sent.varbits.has(visited));

    worldLeague = 6;
    const main = character("main-in-varlamore-world", "main");
    assert.ok(!main.sent.varbits.has(visited), "a main character is never asked");
  } finally {
    worldLeague = previousLeague;
  }
});

test("the map squares follow the Wiki's areas; instances and the places open to everyone belong to none", () => {
  const landmarks = [
    ["Lumbridge Castle", 3222, 3218, MISTHALIN], ["Varrock", 3212, 3428, MISTHALIN], ["Edgeville", 3093, 3493, MISTHALIN],
    ["Fossil Island", 3740, 3800, MISTHALIN], ["Zanaris", 2412, 4434, MISTHALIN], ["Paterdomus", 3410, 3485, MISTHALIN],
    ["Brimhaven", 2777, 3173, KARAMJA], ["Crandor", 2840, 3260, KARAMJA], ["Mor Ul Rek", 2480, 5100, KARAMJA],
    ["Falador", 2965, 3380, ASGARNIA], ["Entrana", 2830, 3350, ASGARNIA], ["Port Sarim", 3025, 3215, ASGARNIA],
    ["Taverley Dungeon", 2900, 9800, ASGARNIA], ["Burthorpe", 2900, 3540, ASGARNIA], ["the Monastery", 3052, 3490, ASGARNIA],
    ["Ardougne", 2662, 3305, KANDARIN], ["Catherby", 2810, 3440, KANDARIN], ["Harry's Fishing Shop in Catherby (#5386)", 2834, 3445, KANDARIN], ["White wolf slope (2864,3453)", 2864, 3453, KANDARIN], ["White Wolf Mountain (#5386)", 2845, 3483, ASGARNIA],
    ["Catherby's wheat field", 2818, 3467, KANDARIN], ["its far corner", 2822, 3473, KANDARIN], ["the slope above it", 2826, 3470, ASGARNIA], ["Taverley (#5386)", 2900, 3430, ASGARNIA], ["Ape Atoll", 2760, 2760, KANDARIN],
    ["Castle Wars", 2440, 3090, KANDARIN], ["Piscatoris", 2340, 3690, KANDARIN], ["Yanille", 2600, 3090, KANDARIN],
    ["Canifis", 3495, 3491, MORYTANIA], ["Mos Le'Harmless", 3680, 2970, MORYTANIA], ["Burgh de Rott", 3500, 3180, MORYTANIA],
    ["Al Kharid", 3290, 3180, DESERT], ["Nardah", 3430, 2900, DESERT], ["the Duel Arena", 3360, 3230, DESERT],
    ["Lletya", 2340, 3160, TIRANNWN], ["Prifddinas", 3260, 6080, TIRANNWN], ["the Underground Pass", 2420, 9700, TIRANNWN],
    ["Rellekka", 2661, 3657, FREMENNIK], ["Lunar Isle", 2110, 3915, FREMENNIK], ["Keldagrim", 2880, 10200, FREMENNIK], ["Weiss", 2870, 3940, FREMENNIK],
    ["Ferox Enclave", 3140, 3630, WILDERNESS], ["north of the ditch", 3090, 3525, WILDERNESS], ["the Frozen Waste Plateau", 2970, 3930, WILDERNESS],
    ["Mudskipper Point", 2990, 3110, ASGARNIA], ["Musa Point's dock", 2956, 3146, KARAMJA], ["Ghorrock", 2920, 3900, FREMENNIK],
    ["the Varrock sewers", 3240, 9870, MISTHALIN], ["the Stronghold of Security's second floor", 2020, 5220, MISTHALIN],
    ["Kourend Castle", 1620, 3660, KOUREND], ["Mount Karuulm", 1310, 3830, KOUREND],
    ["Civitas illa Fortis", 1700, 3140, VARLAMORE], ["Aldarin", 1400, 2950, VARLAMORE],
    ["Death's Office", 3176, 5726, null], ["the rune essence mine", 2910, 4830, null], ["Tutorial Island", 3094, 3107, null],
  ];
  for (const [name, x, y, expected] of landmarks) {
    assert.equal(areaAt(x, y), expected, `${name} (${x}, ${y})`);
  }
  assert.equal(query("league:area-at", { x: 3222, y: 3218 }).name, "Misthalin");
  assert.equal(areaAt(1200, 3350), KOUREND, "the Stranglewood counts as Kourend in Trailblazer Reloaded");
  assert.equal(areaAt(1200, 3350, { league: 5 }), VARLAMORE, "and as Varlamore in Raging Echoes");
  // Dungeons on no surface square of their own go with their entrance's area (Wiki: "underground areas
  // with an entrance in the area are also included"), in every league.
  for (const league of [4, 5, 6]) {
    for (const [name, x, y, expected] of [
      ["the Dagannoth Kings' lair", 2926, 4375, FREMENNIK], ["Waterbirth Island Dungeon's lower levels", 1830, 4380, FREMENNIK],
      ["the Ancient Cavern", 1760, 5340, KANDARIN], ["the Ancient Cavern's west end", 1620, 5320, KANDARIN],
      ["Fossil Island's Wyvern Cave", 3610, 10270, MISTHALIN],
      // Taverley Dungeon's north-west and its upper level's west end lie under Kandarin's surface squares 44,53 and 43,53, but they are Asgarnia's.
      ["the way into Cerberus's Lair in Taverley Dungeon", 2873, 9847, ASGARNIA], ["Taverley Dungeon's hellhounds", 2860, 9840, ASGARNIA],
      ["Taverley Dungeon's black dragons", 2829, 9826, ASGARNIA], ["Taverley Dungeon's black demons", 2840, 9795, ASGARNIA],
      ["Taverley Dungeon's upper-level black dragons", 2785, 9823, ASGARNIA],
    ]) assert.equal(areaAt(x, y, { league }), expected, `league ${league}: ${name} (${x}, ${y})`);
  }
  assert.equal(areaAt(1565, 5075), MISTHALIN, "the Lithkren Vault, Fossil Island's (Trailblazer Reloaded)");
  assert.equal(areaAt(1565, 5075, { league: 6 }), MISTHALIN, "and Demonic Pacts");
  assert.equal(areaAt(1565, 5075, { league: 5 }), FREMENNIK, "Raging Echoes: its metal dragons need the Fremennik Province");
  assert.equal(areaAt(3000, 3000, { league: 99 }), null, "no league, no areas");
});

test("clue step places off the surface map belong to their Wiki area, in every league", () => {
  // Each is a Treasure Trails step tile on a map square of its own (no surface square above it), Wiki leagueRegion.
  for (const league of [4, 5, 6]) {
    for (const [name, x, y, expected] of [
      ["the Burthorpe Games Room (easy emote)", 2207, 4952, ASGARNIA], ["Cerberus's Lair (the Key Master)", 1310, 1251, ASGARNIA],
      ["the Death Altar", 2205, 4838, TIRANNWN], ["Pyramid Plunder's 7th room", 1944, 4427, DESERT],
      ["the Agility Pyramid's top", 3043, 4697, DESERT], ["the Shadow Dungeon", 2629, 5071, KANDARIN],
      ["Damis's corner of the Shadow Dungeon", 2744, 5116, KANDARIN], ["the Watchtower's top floor", 2930, 4717, KANDARIN],
      ["Eagles' Peak", 2297, 3529, KANDARIN], ["the Piscatoris Hunter area", 2359, 3564, KANDARIN],
      ["King Percival in the Fisher Realm", 2634, 4682, KARAMJA], ["the Viyeldi caves", 2410, 4714, KARAMJA],
      ["the Varrock Museum's terrorbird", 1756, 4940, MISTHALIN], ["the Fairy Queen's hideout", 2347, 4435, MISTHALIN],
      ["Yu'biusk", 3572, 4372, MISTHALIN],
    ]) assert.equal(areaAt(x, y, { league }), expected, `league ${league}: ${name} (${x}, ${y})`);
  }
});

test("Bank Heist's destinations all belong to an area but Zanaris, those off the surface map too (#7198)", () => {
  const { destinations } = require("../plugins/modes/data/league-bank-heist.json");
  const expected = {
    "Blast Furnace": FREMENNIK, "Gauntlet": TIRANNWN, "Giants' Foundry": DESERT, "Guardians of the Rift": DESERT,
    "Hallowed Sepulchre": MORYTANIA, "Motherload Mine": ASGARNIA, "Ourania": KANDARIN, "Rogues den": ASGARNIA,
    "Sophanem": DESERT, "Tarn's Lair": MORYTANIA,
  };
  const areaOf = ({ name, x, y }) => [name, areaAt(x, y, { league: 6 })];
  assert.deepEqual(Object.fromEntries(destinations.filter(({ name }) => name in expected).map(areaOf)), expected);
  // Zanaris is General (Wiki): open to everyone.
  assert.deepEqual(destinations.map(areaOf).filter(([, area]) => area === null).map(([name]) => name), ["Zanaris"]);
  for (const name of ["Rogues den", "Gauntlet"]) assert.equal(destinations.find((bank) => bank.name === name).z, 1, name);
  assert.equal(areaAt(3615, 9470, { league: 6 }), DESERT, "the Wizards' Tower portal's landing in the Temple of the Eye");
});

test("the Citharede Abbey's square (53,49) is the desert; the Abandoned Mine in the square below stays Morytania", () => {
  // Wiki (Citharede Abbey, leagueRegion = Desert): the abbey and the Giants' Plateau east of Al
  // Kharid, map square 53,49, tiles 3392-3455 by 3136-3199. That square's cabbage field is the
  // abbey task's own "in the Citharede Abbey", so the whole square must be the desert.
  for (const [x, y] of [[3413, 3178], [3400, 3140], [3392, 3136], [3455, 3199]]) {
    assert.equal(areaAt(x, y), DESERT, `the Giants' Plateau square (${x}, ${y})`);
  }
  // The Abandoned Mine is in the surface square below (53,50; its entrance 3451, 3233, the Wiki's
  // shooting-star pin) and stays Morytania, as do its underground levels: map y + 6400 takes the
  // surface square (3422, 9625 is Haunted Mine's upper level, square 53,150 -> surface 53,50).
  assert.equal(areaAt(3451, 3233), MORYTANIA, "the Abandoned Mine's entrance square");
  assert.equal(areaAt(3422, 9625), MORYTANIA, "the Haunted Mine's levels under that square");
  assert.equal(areaAt(3413, 3240), MORYTANIA, "the square just south of the plateau");
  // Every league moves it: it was Morytania before this square was reassigned.
  for (const league of [4, 5, 6]) {
    assert.equal(areaAt(3413, 3178, { league }), DESERT, `league ${league}: the abbey`);
    assert.equal(areaAt(3451, 3233, { league }), MORYTANIA, `league ${league}: the mine`);
    assert.equal(areaAt(3422, 9625, { league }), MORYTANIA, `league ${league}: the mine's levels`);
  }
});

/**
 * A world whose spawn is the Wilderness edge, for the test's duration: locked for a league character,
 * so the league home stands in. The shipped spawn, Lumbridge, is open to every league but Demonic Pacts.
 */
function lockedWorldSpawn(t) {
  const spawn = core.WorldDefinition.WORLD_SPAWN;
  const shipped = [spawn.getX(), spawn.getY()];
  spawn.setX(3089).setY(3524);
  t.after(() => spawn.setX(shipped[0]).setY(shipped[1]));
}

test("a locked area refuses a walk, a teleport and a respawn; open ground and a main character are untouched", (t) => {
  lockedWorldSpawn(t);
  const league = character("walker");
  const lumbridgeSide = at(3263, 3220);
  const alKharidSide = at(3270, 3220);
  league.moveTo(alKharidSide);
  hooks.onPlayerMapSquareChange({ player: league, previous: lumbridgeSide, location: alKharidSide });
  assert.ok(league.getLocation().equals(lumbridgeSide), "the step into Al Kharid's square is undone");
  assert.equal(league.sent.messages.at(-1), "You haven't unlocked that area yet.");

  const teleport = { player: league, destination: at(3290, 3180), allow: null };
  hooks.onCanTeleport(teleport);
  assert.equal(teleport.allow, false, "a teleport to Al Kharid is refused");
  const open = { player: league, destination: at(3222, 3218), allow: null };
  hooks.onCanTeleport(open);
  assert.equal(open.allow, null, "a teleport to Lumbridge is nobody's business");

  const office = at(3176, 5726);
  league.moveTo(office);
  hooks.onPlayerMapSquareChange({ player: league, previous: lumbridgeSide, location: office });
  assert.ok(league.getLocation().equals(office), "Death's Office is open from everywhere");

  // A ladder, boat or dialogue into a locked area goes back to where it started.
  const ardougne = at(2662, 3305);
  league.moveTo(ardougne);
  hooks.onPlayerMapSquareChange({ player: league, previous: office, location: ardougne });
  assert.ok(league.getLocation().equals(office), "a jump into Kandarin returns to its start");

  // A respawn another plugin sent into a locked area goes to the league home instead.
  league.moveTo(ardougne);
  query("player:respawn", { player: league, killer: null, handled: true });
  const home = league.getLocation();
  assert.equal(areaAt(home.getX(), home.getY()), MISTHALIN, "the respawn lands in Misthalin");
  assert.notEqual(areaAt(core.WorldDefinition.WORLD_SPAWN.getX(), core.WorldDefinition.WORLD_SPAWN.getY()), MISTHALIN, "(this world's spawn is in another area, so the hub stands in)");

  // The default respawn into a locked spawn is handled the same way.
  const dead = { player: league, killer: null, handled: false };
  query("player:respawn", dead);
  assert.equal(dead.handled, true);
  assert.equal(areaAt(league.getLocation().getX(), league.getLocation().getY()), MISTHALIN);

  // A death flags the player: a respawn handler after ours that lands them in a locked area still goes home.
  hooks.onPlayerDeath({ player: league, killer: null, handled: false });
  league.moveTo(ardougne);
  hooks.onPlayerMapSquareChange({ player: league, previous: office, location: ardougne });
  assert.equal(areaAt(league.getLocation().getX(), league.getLocation().getY()), MISTHALIN, "home, not back to the death spot");
  // A death a minigame handled itself (no respawn event) leaves no flag behind after its tick.
  hooks.onPlayerDeath({ player: league, killer: null, handled: true });
  core.TaskManager.process();
  league.moveTo(ardougne);
  hooks.onPlayerMapSquareChange({ player: league, previous: office, location: ardougne });
  assert.ok(league.getLocation().equals(office), "back to the start, not home: the flag is gone");

  // A crossing that starts from a locked square (the data changed under a saved character) goes home, once.
  const stepper = character("stepper");
  let moves = 0;
  stepper.moveTo = function (destination) {
    const previous = this.getLocation().clone();
    Player.prototype.moveTo.call(this, destination);
    assert.ok(++moves < 10, "the correction must not chain");
    hooks.onPlayerMapSquareChange({ player: this, previous, location: this.getLocation() }); // as World.onPlayerMoved does
  };
  Player.prototype.moveTo.call(stepper, at(3290, 3180)); // Al Kharid, locked
  stepper.moveTo(at(3330, 3230)); // the Duel Arena's square, locked too
  assert.equal(areaAt(stepper.getLocation().getX(), stepper.getLocation().getY()), MISTHALIN, "home, since neither square is open");
  assert.equal(moves, 2, "the step and one correction");
  assert.equal(stepper.sent.messages.filter((text) => text === "You haven't unlocked that area yet.").length, 1);

  const main = character("mainwalker", "main");
  main.moveTo(alKharidSide);
  hooks.onPlayerMapSquareChange({ player: main, previous: lumbridgeSide, location: alKharidSide });
  assert.ok(main.getLocation().equals(alKharidSide), "a main character walks anywhere");
  const mainTeleport = { player: main, destination: at(3290, 3180), allow: null };
  hooks.onCanTeleport(mainTeleport);
  assert.equal(mainTeleport.allow, null);
});

test("View Areas opens the interface as captured; an area's details show its state", () => {
  const league = character("viewer");
  const sentAtLogin = league.sent.content.length;
  assert.equal(openAreas(league), true);
  assert.deepEqual(league.sent.subs.at(-1), ["main", AREAS], "opened as the main modal");
  assert.deepEqual(league.sent.flags.at(-1), [uid(AREAS, 7), 10, 18, 2], "if_setevents on league_menu_frame as captured");
  assert.equal(league.sent.content.length, sentAtLogin + 1, "the league's content is sent again before the interface opens");

  assert.equal(viewArea(league, MISTHALIN), true);
  assert.equal(league.sent.varbits.get(LAST_VIEWED), MISTHALIN);
  let [script, args] = league.sent.scripts.at(-1);
  assert.equal(script, 3668);
  assert.equal(args.length, 24);
  assert.equal(args[0], MISTHALIN);
  assert.deepEqual(args.slice(1, 4), [uid(AREAS, 14), uid(AREAS, 39), uid(AREAS, 38)]);
  assert.equal(args[11], 1, "unlocked: the details offer Teleport");
  assert.deepEqual(args.slice(12, 15), [uid(AREAS, 68), uid(AREAS, 67), uid(AREAS, 12)], "rev 237: league_tab_info_scrollbar, _content, confirm");
  assert.equal(args[23], "");

  viewArea(league, ASGARNIA);
  assert.equal(league.sent.scripts.at(-1)[1][11], 0, "locked: more tasks needed");
  viewArea(league, VARLAMORE);
  [, args] = league.sent.scripts.at(-1);
  assert.deepEqual([args[11], args[23]], [3, "That area is not part of this league."], "not this league's: a message");

  assert.equal(hooks[`button:${uid(AREAS, 44)}`]({ player: league }), true, "the name header shows the last viewed area again");
  assert.equal(league.sent.scripts.at(-1)[1][0], VARLAMORE);

  const main = character("mainviewer", "main");
  assert.equal(openAreas(main), false);
  assert.equal(main.sent.subs.length, 0);

  const forger = character("forger");
  completeTasks(forger, 60);
  assert.equal(viewArea(forger, ASGARNIA), false, "a shield click without View Areas is ignored");
  assert.equal(hooks[`button:${uid(AREAS, 62)}`]({ player: forger }), false, "so is a confirm");
  assert.deepEqual(forger.getAttribute("league:areas"), [1, 2]);
  openAreas(forger);
  assert.equal(hooks[`button:${uid(AREAS, 62)}`]({ player: forger }), true);
  assert.equal(forger.sent.messages.at(-1), "Select an area first.");
});

test("closing the areas panel forgets the viewed area: its buttons wait for View Areas again (Leagues VI, 237/01103)", () => {
  const league = character("closer");
  completeTasks(league, 60);
  const press = (child) => hooks[`button:${uid(AREAS, child)}`]({ player: league });
  const close = (interfaceId) => custom["interface:closed"].forEach((handler) => handler({ player: league, interfaceId }));
  openAreas(league);
  viewArea(league, ASGARNIA);
  close(AREAS + 1);
  assert.equal(press(44), true, "another interface closing leaves the view alone");

  close(AREAS);
  const scripts = league.sent.scripts.length;
  assert.equal(press(44), false, "the name header");
  assert.equal(press(84), false, "Teleport");
  assert.equal(press(82), false, "the Echo boss Locate");
  assert.equal(press(62), false, "confirm");
  assert.equal(viewArea(league, KARAMJA), false, "a shield");
  assert.equal(league.sent.scripts.length, scripts, "nothing sent");
  assert.deepEqual(league.getAttribute("league:areas"), [1, 2], "Asgarnia not picked");

  openAreas(league);
  assert.equal(press(62), true);
  assert.equal(league.sent.messages.at(-1), "Select an area first.", "reopened with no area viewed");
});

test("a pick needs the next slot's tasks, then plays the captured unlock; at most three picks, none outside the league", () => {
  const league = character("picker");
  openAreas(league);
  viewArea(league, ASGARNIA);
  const confirm = () => hooks[`button:${uid(AREAS, 62)}`]({ player: league });

  emitted.length = 0;
  completeTasks(league, 59);
  assert.equal(popups("New Area Available!").length, 0);
  assert.equal(league.sent.varbits.get(AVAILABLE), 0);
  confirm();
  assert.equal(league.sent.messages.at(-1), "You need to complete more tasks to unlock this area.");
  assert.deepEqual(league.getAttribute("league:areas"), [1, 2], "nothing written");

  completeTasks(league, 1);
  const available = popups("New Area Available!");
  assert.equal(available.length, 1, "the 60th task shows the popup");
  assert.deepEqual([available[0].text, available[0].colour, available[0].jingle], ["You've completed enough tasks to unlock a new area!", 16742144, { id: 283, length: 4500 }]);
  assert.equal(league.sent.varbits.get(AVAILABLE), 1, "league_area_available");
  completeTasks(league, 1);
  assert.equal(popups("New Area Available!").length, 1, "not again");
  viewArea(league, ASGARNIA);
  assert.equal(league.sent.scripts.at(-1)[1][11], 2, "available: the details offer Unlock");

  emitted.length = 0;
  league.sent.sounds.length = 0;
  league.sent.messages.length = 0;
  confirm();
  assert.deepEqual(league.getAttribute("league:areas"), [1, 2, ASGARNIA], "saved at once");
  assert.equal(league.getAnimation()?.getId(), 8792, "trailblazer_league_area_unlock_emote");
  assert.equal(league.getGraphic()?.getId(), 2624, "league_4_area_unlock_emote_spotanim_asgarnia");
  assert.equal(league.sent.removals, 1, "the modal closes");
  assert.deepEqual(league.sent.sounds, [[2353, 1, 24], [2344, 1, 116], [2330, 1, 241], [2331, 1, 273]]);
  assert.equal(league.sent.varbits.get(SELECTION[2]), 0, "the slot's varbit waits for the emote");
  assert.equal(league.sent.messages.length, 0);
  const event = emitted.find(([name]) => name === "league:area-unlocked")[1];
  assert.deepEqual([event.league, event.area, event.slot], [4, ASGARNIA, 2], "the event is immediate");

  for (let tick = 0; tick < 14; tick++) core.TaskManager.process();
  assert.equal(league.sent.varbits.get(SELECTION[2]), ASGARNIA, "league_area_selection_2 after fourteen ticks");
  const asgarnia = emitted.filter(([name, payload]) => name === "league:complete-quests" && payload.player === league).map(([, payload]) => payload.quests);
  assert.deepEqual(asgarnia.at(-1)?.slice(0, 2), ["Merlin's Crystal", "My Arm's Big Adventure"], "Wiki Areas/Asgarnia: its quests complete with the unlock");
  assert.equal(league.sent.messages.at(-1), "Congratulations, you've unlocked a new area: <col=FF7700>Asgarnia</col>.");
  assert.deepEqual(league.sent.subs.at(-1), ["main", AREAS], "the interface opens again");
  const unlocked = popups("Area Unlocked!");
  assert.deepEqual([unlocked[0].text, unlocked[0].jingle], ["You have unlocked the <col=ffffff>Asgarnia</col> area.", { id: 281, length: 4500 }]);
  assert.equal(league.sent.varbits.get(AVAILABLE), 0, "the next slot needs 140 tasks");

  const falador = at(2965, 3380);
  league.moveTo(falador);
  hooks.onPlayerMapSquareChange({ player: league, previous: at(3060, 3380), location: falador });
  assert.ok(league.getLocation().equals(falador), "Asgarnia is open now");
  const teleport = { player: league, destination: at(2965, 3380), allow: null };
  hooks.onCanTeleport(teleport);
  assert.equal(teleport.allow, null);

  viewArea(league, ASGARNIA);
  confirm();
  assert.equal(league.sent.messages.at(-1), "You have already unlocked this area.");
  viewArea(league, KANDARIN);
  confirm();
  assert.equal(league.sent.messages.at(-1), "You need to complete more tasks to unlock this area.", "the second pick needs 140 tasks");
  completeTasks(league, 80);
  viewArea(league, VARLAMORE);
  confirm();
  assert.equal(league.sent.messages.at(-1), "That area is not part of this league.");
  hooks["command:areas"]({ player: league, parts: ["areas", "Kandarin"] });
  assert.deepEqual(league.getAttribute("league:areas"), [1, 2, ASGARNIA, KANDARIN], "::area by name");
  for (let tick = 0; tick < 14; tick++) core.TaskManager.process();
  completeTasks(league, 160);
  hooks["command:areas"]({ player: league, parts: ["areas", String(MORYTANIA)] });
  assert.deepEqual(league.getAttribute("league:areas"), [1, 2, ASGARNIA, KANDARIN, MORYTANIA], "::area by id");
  for (let tick = 0; tick < 14; tick++) core.TaskManager.process();
  assert.deepEqual(SELECTION.map((varbit) => league.sent.varbits.get(varbit)), [1, 2, 3, 4, 5, 0]);
  viewArea(league, DESERT);
  assert.equal(league.sent.scripts.at(-1)[1][11], 4, "no slot left");
  confirm();
  assert.equal(league.sent.messages.at(-1), "You cannot unlock any more areas.");
  assert.equal(query("league:areas", { player: league }).next, null);
  hooks["command:areas"]({ player: league, parts: ["areas"] });
  assert.match(league.sent.messages.at(-1), /^Trailblazer Reloaded: Misthalin, Karamja, Asgarnia, Kandarin, Morytania\. No unlocks left \(301 tasks done\)\. You are in Asgarnia\.$/);

  const main = character("mainpicker", "main");
  hooks["command:areas"]({ player: main, parts: ["areas", "Asgarnia"] });
  assert.equal(main.sent.messages.at(-1), "Only a league character can unlock areas.");
  assert.equal(main.getAttribute("league:areas"), undefined);
});

test("the details' Teleport casts to an unlocked area's hub (the cache's coord), never to a locked one", t => {
  const owned = new Set();
  const submitted = [];
  const previousCombat = inCombat, previousLeague = worldLeague;
  t.after(() => { inCombat = previousCombat; worldLeague = previousLeague; });
  const submit = core.TaskManager.submit;
  t.mock.method(core.TaskManager, "submit", function (...args) {
    if (owned.has(args[0].key)) submitted.push(args[0]);
    return Reflect.apply(submit, this, args);
  });
  const cleanup = player => {
    owned.add(player);
    t.after(() => {
      const errors = [];
      const failures = [];
      const describe = error => ({
        name: error?.name ?? typeof error, message: error?.message ?? String(error),
        stack: error?.stack ?? null, detail: String(error),
      });
      const failed = (operation, error, task = null) => {
        errors.push(error);
        failures.push({
          operation, task: task === null ? null : { submittedIndex: submitted.indexOf(task), ownedKey: task.key === player },
          error: { ...describe(error), details: Array.isArray(error?.errors) ? error.errors.map(describe) : null },
        });
      };
      try { player.setRegistered(false); } catch (error) { failed("setRegistered(false)", error); }
      try { core.TaskManager.cancelTasks(player); } catch (error) { failed("cancelTasks(actor)", error); }
      for (const task of submitted.filter(task => task.key === player)) {
        let operation = "task.isRunning";
        try {
          if (task.isRunning()) { operation = "task.stop"; task.stop(); }
          operation = "task-stopped-check";
          assert.equal(task.isRunning(), false, "LEAGUE5386_TELEPORT_PREREQUISITE: owned task stopped");
        } catch (error) { failed(operation, error, task); }
      }
      try {
        assert.equal(player.isRegistered(), false, "LEAGUE5386_TELEPORT_PREREQUISITE: isolated actor flag cleared");
      } catch (error) { failed("actor-flag-cleared-check", error); }
      if (errors.length) {
        console.log("LEAGUE5386_TELEPORT_CLEANUP_FAILURE", JSON.stringify({
          actor: { username: player.getUsername(), profile: player.getProfile() }, failures,
        }));
        throw new AggregateError(errors, "LEAGUE5386_TELEPORT_PREREQUISITE: fixture cleanup failed");
      }
    });
  };
  const league = character("traveller");
  cleanup(league);
  league.setRegistered(true);
  openAreas(league);
  viewArea(league, ASGARNIA);
  assert.equal(hooks[`button:${uid(AREAS, 84)}`]({ player: league }), false, "locked: nothing happens");
  viewArea(league, KARAMJA);
  const start = league.getLocation().clone();
  assert.equal(hooks[`button:${uid(AREAS, 84)}`]({ player: league }), true);
  assert.equal(league.sent.removals, 1, "the modal closes");
  for (let tick = 0; tick < 26; tick++) core.TaskManager.process();
  const landed = league.getLocation();
  assert.ok(!landed.equals(start), "the cast landed");
  assert.ok(Math.abs(landed.getX() - 2777) <= 2 && Math.abs(landed.getY() - 3173) <= 2, `Brimhaven, within two tiles of the table's hub: ${landed.getX()}, ${landed.getY()}`);

  inCombat = true;
  openAreas(league);
  viewArea(league, MISTHALIN);
  assert.equal(hooks[`button:${uid(AREAS, 84)}`]({ player: league }), false);
  assert.equal(league.sent.messages.at(-1), "You can't teleport while in combat.");
  assert.equal(league.sent.removals, 1, "a refusal in combat keeps the interface open");
  inCombat = false;
  league.setRegistered(false);

  // Raging Echoes plays its captured cast: the first echoes animation a tick in, landing at +21.
  worldLeague = 5;
  const echoes = character("echoestraveller");
  cleanup(echoes);
  worldLeague = 4;
  echoes.setRegistered(true);
  const xyz = location => location === null ? null : [location.getX(), location.getY(), location.getZ()];
  const areaCommon = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
  const hub = areaCommon.area(MISTHALIN).teleport;
  // Preserve upstream: the landing is randomized within two tiles; start outside its footprint.
  echoes.setLocation(at(hub.x + 10, hub.y, hub.z));
  const spread = areaCommon.data.interface.teleportSpread;
  const suppliedStart = echoes.getLocation().clone();
  const castSerial = echoes.getTeleportSerial();
  const targets = [], arrivals = [];
  const state = () => ({
    location: xyz(echoes.getLocation()), serial: echoes.getTeleportSerial(),
    tasks: submitted.filter(task => task.key === echoes).map(task => ({
      running: task.isRunning(), delay: task.getDelay(), remainingTicks: task.getRemainingTicks(),
    })),
  });
  console.log("LEAGUE5386_ECHOES_SETUP", JSON.stringify({
    start: xyz(suppliedStart), profile: echoes.getProfile(), league: echoes.getAttribute("league:type"),
    unlocked: echoes.getAttribute("league:areas"), hub: [hub.x, hub.y, hub.z], spread, serial: castSerial,
  }));
  assert.equal(echoes.getProfile(), "league", "LEAGUE5386_TELEPORT_PREREQUISITE: league profile");
  assert.equal(echoes.getAttribute("league:type"), 5, "LEAGUE5386_TELEPORT_PREREQUISITE: type5");
  assert.ok(echoes.getAttribute("league:areas").includes(MISTHALIN), "LEAGUE5386_TELEPORT_PREREQUISITE: Misthalin unlocked");
  assert.deepEqual(xyz(suppliedStart), [hub.x + 10, hub.y, hub.z], "LEAGUE5386_TELEPORT_PREREQUISITE: exact supplied hub-offset start");
  assert.equal(areaAt(suppliedStart.getX(), suppliedStart.getY(), { league: 5 }), MISTHALIN,
    "LEAGUE5386_TELEPORT_PREREQUISITE: sourced type5 start ownership");
  assert.ok(Number.isInteger(spread) && spread >= 0, "LEAGUE5386_TELEPORT_PREREQUISITE: real landing spread");
  assert.equal(suppliedStart.getZ(), hub.z, "LEAGUE5386_TELEPORT_PREREQUISITE: hub plane");
  assert.ok(Math.abs(suppliedStart.getX() - hub.x) > spread || Math.abs(suppliedStart.getY() - hub.y) > spread,
    "LEAGUE5386_TELEPORT_PREREQUISITE: start outside entire hub landing spread");
  const confirm = core.TeleportHandler.confirm;
  t.mock.method(core.TeleportHandler, "confirm", function (...args) {
    if (args[0] === echoes) {
      targets.push(xyz(args[1]));
      console.log("LEAGUE5386_ECHOES_TARGET", JSON.stringify({ target: xyz(args[1]), ...state() }));
    }
    return Reflect.apply(confirm, this, args);
  });
  const emit = core.PluginManager.emitCustomEvent;
  t.mock.method(core.PluginManager, "emitCustomEvent", function (...args) {
    if (args[0] === "teleport:landed" && args[1]?.player === echoes) {
      const arrival = { from: xyz(args[1].from), to: xyz(args[1].to), ...state() };
      arrivals.push(arrival);
      console.log("LEAGUE5386_ECHOES_LANDED_EVENT", JSON.stringify(arrival));
    }
    return Reflect.apply(emit, this, args);
  });
  openAreas(echoes);
  viewArea(echoes, MISTHALIN);
  assert.equal(hooks[`button:${uid(AREAS, 84)}`]({ player: echoes }), true);
  const from = echoes.getLocation().clone();
  assert.ok(from.equals(suppliedStart), "LEAGUE5386_TELEPORT_PREREQUISITE: cast begins at supplied start");
  assert.equal(targets.length, 1, "LEAGUE5386_TELEPORT_PREREQUISITE: one actual target");
  assert.equal(targets[0][2], hub.z, "LEAGUE5386_TELEPORT_PREREQUISITE: actual target plane");
  assert.ok(Math.abs(targets[0][0] - hub.x) <= spread && Math.abs(targets[0][1] - hub.y) <= spread,
    "LEAGUE5386_TELEPORT_PREREQUISITE: actual random target within real spread");
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(echoes.getAnimation()?.getId(), 11875, "home_teleport_human_echoes_1");
  assert.equal(echoes.getGraphic()?.getId(), 3180, "vfx_league_5_home_teleport_01");
  for (let tick = 2; tick < 21; tick++) core.TaskManager.process();
  console.log("LEAGUE5386_ECHOES_AT_20", JSON.stringify({ ...state(), targets, arrivals }));
  assert.ok(echoes.getLocation().equals(from), "still casting at +20");
  assert.equal(echoes.getTeleportSerial(), castSerial, "no teleport before +21");
  assert.equal(arrivals.length, 0, "no landed event before +21");
  core.TaskManager.process();
  console.log("LEAGUE5386_ECHOES_AT_21", JSON.stringify({ ...state(), targets, arrivals }));
  assert.ok(!echoes.getLocation().equals(from), "landed at +21");
  assert.ok(Math.abs(echoes.getLocation().getX() - hub.x) <= 2 &&
    Math.abs(echoes.getLocation().getY() - hub.y) <= 2, "landed within the hub's spread");
  assert.equal(echoes.getTeleportSerial(), castSerial + 1, "one actual teleport at +21");
  assert.equal(arrivals.length, 1, "one actual landed event at +21");
  assert.deepEqual(arrivals[0].from, xyz(from), "actual arrival origin");
  assert.deepEqual(arrivals[0].to, targets[0], "actual arrival target");
  assert.deepEqual(xyz(echoes.getLocation()), targets[0], "authoritative actual target at +21");
  echoes.setRegistered(false);
});

test("Raging Echoes: Misthalin to start, Karamja the free tutorial pick that ends the areas page's wait (Wiki, 227/00196)", () => {
  worldLeague = 5;
  const echoes = character("echoesfirstpick");
  worldLeague = 4;
  assert.deepEqual(echoes.getAttribute("league:areas"), [MISTHALIN], "Wiki: 'All players will begin the league restricted to Misthalin'");
  assert.equal(echoes.sent.varbits.get(SELECTION[1]) ?? 0, 0, "league_area_selection_1 is still 0, so the tutorial's areas page waits");
  const areas = query("league:areas", { player: echoes });
  assert.deepEqual([areas.next, areas.available], [{ slot: 1, tasks: 0 }, true], "the first pick needs no tasks");
  openAreas(echoes);
  viewArea(echoes, ASGARNIA);
  assert.deepEqual(echoes.sent.scripts.at(-1)[1].slice(11, 12), [3], "only Karamja may be the first pick");
  assert.equal(hooks[`button:${uid(AREAS, 62)}`]({ player: echoes }), true);
  assert.deepEqual(echoes.getAttribute("league:areas"), [MISTHALIN]);
  viewArea(echoes, KARAMJA);
  assert.equal(echoes.sent.scripts.at(-1)[1][11], 2, "Karamja can be unlocked");
  assert.equal(hooks[`button:${uid(AREAS, 62)}`]({ player: echoes }), true);
  const event = emitted.find(([name, payload]) => name === "league:area-unlocked" && payload.player === echoes)?.[1];
  assert.deepEqual([event?.area, event?.slot], [KARAMJA, 1], "league:area-unlocked moves the tutorial on");
  for (let tick = 0; tick < 14; tick++) core.TaskManager.process();
  assert.equal(echoes.sent.varbits.get(SELECTION[1]), KARAMJA, "league_area_selection_1 0 -> 2, as recorded");
  assert.deepEqual(query("league:areas", { player: echoes }).next, { slot: 2, tasks: 90 }, "then 90 tasks, as before");
});

test("Demonic Pacts: Varlamore to start, Misthalin shut but Zanaris and the Abyss open, Karamja first at 80 tasks, its own cast", () => {
  worldLeague = 6;
  const pacts = character("pactsareas");
  worldLeague = 4;
  assert.deepEqual(pacts.getAttribute("league:areas"), [VARLAMORE], "Varlamore, the only default");
  assert.ok(pacts.getLocation().equals(at(1503, 5602)), "a new character begins in Yama's Lair, as recorded");
  assert.deepEqual(SELECTION.map((varbit) => pacts.sent.varbits.get(varbit)), [VARLAMORE, 0, 0, 0, 0, 0]);
  const open = (x, y) => query("league:area-at", { x, y, player: pacts });
  assert.equal(open(3222, 3218).area, MISTHALIN, "Lumbridge is Misthalin's");
  assert.equal(query("league:areas", { player: pacts }).next?.tasks, 80, "the cache's own thresholds");
  assert.equal(areaAt(2412, 4434, { league: 6 }), null, "Zanaris is open from everywhere");
  assert.equal(areaAt(2591, 4319, { league: 6 }), null, "Puro-Puro is open from everywhere");
  assert.equal(areaAt(2591, 4319, { league: 5 }), MISTHALIN, "Puro-Puro remains in Misthalin for earlier leagues");
  assert.equal(areaAt(3040, 4839, { league: 6 }), null, "and the Abyss");
  assert.equal(areaAt(2412, 4434, { league: 5 }), MISTHALIN, "Raging Echoes keeps them Misthalin's");
  assert.equal(areaAt(1150, 3420, { league: 6 }), VARLAMORE, "the Stranglewood counts as Varlamore");

  openAreas(pacts);
  completeTasks(pacts, 80);
  viewArea(pacts, ASGARNIA);
  let [, args] = pacts.sent.scripts.at(-1);
  assert.deepEqual([args[11], args[23]], [3, "Your first new area must be Karamja."], "the first pick is Karamja's");
  viewArea(pacts, MISTHALIN);
  assert.equal(pacts.sent.scripts.at(-1)[1][11], 3, "Misthalin is no area of this league");
  viewArea(pacts, KARAMJA);
  assert.equal(pacts.sent.scripts.at(-1)[1][11], 2, "Karamja can be unlocked");
  assert.equal(hooks[`button:${uid(AREAS, 62)}`]({ player: pacts }), true);
  assert.equal(pacts.getAnimation()?.getId(), 8792, "trailblazer_league_area_unlock_emote");
  assert.equal(pacts.getGraphic()?.getId(), core.CacheDefinitions.getSpotanimId("league_5_area_unlock_emote_spotanim_karamja"), "Raging Echoes' spotanim, as recorded");
  for (let tick = 0; tick < 14; tick++) core.TaskManager.process();
  assert.deepEqual(pacts.getAttribute("league:areas"), [VARLAMORE, KARAMJA]);
  assert.equal(pacts.sent.varbits.get(SELECTION[1]), KARAMJA);
  const startQuests = require("../plugins/modes/data/leagues.json").leagues["6"].startQuests;
  const all = (name) => emitted.filter(([event, payload]) => event === name && payload.player === pacts).map(([, payload]) => payload);
  // The league's automatic quests (Account's, every login) apart from the areas' own.
  const isStart = (payload) => String(payload.quests) === String(startQuests);
  const ours = (name) => all(name).filter((payload) => !isStart(payload));
  assert.ok(all("league:complete-quests").some((payload) => isStart(payload) && payload.quests.includes("Druidic Ritual")), "the Wiki's automatic quests");
  assert.ok(ours("combat-achievements:complete").some((payload) => payload.task === "Back to Our Roots"), "Varlamore's Combat Achievements at the start");
  assert.ok(ours("diary:task").some((payload) => payload.diary === "karamja" && payload.task === "travel-to-port-sarim-via-the-dock-east-of-musa-p"), "Karamja's diary tasks on its unlock");
  assert.deepEqual(ours("league:complete-quests").map((payload) => payload.quests[0]), ["Perilous Moons", "Shilo Village"], "Varlamore's quests at the start, then Karamja's");
  hooks.onPlayerLogin({ player: pacts, username: "pactsareas", isNewAccount: false, profile: "league" });
  assert.equal(ours("league:complete-quests").length, 2, "each area's content once, not again at the next login");
  pacts.setAttribute("league:area-content", []);
  hooks.onPlayerLogin({ player: pacts, username: "pactsareas", isNewAccount: false, profile: "league" });
  assert.deepEqual(ours("league:complete-quests").slice(2).map((payload) => payload.quests[0]), ["Perilous Moons", "Shilo Village"], "a character saved before it existed gets its areas' content at login");

  pacts.setRegistered(true);
  openAreas(pacts);
  viewArea(pacts, KARAMJA);
  assert.equal(hooks[`button:${uid(AREAS, 84)}`]({ player: pacts }), true, "select_button teleports");
  const from = pacts.getLocation().clone();
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(pacts.getAnimation()?.getId(), 13764, "leagues_6_home_teleport_player_01 at +1");
  for (let tick = 2; tick < 23; tick++) core.TaskManager.process();
  assert.ok(pacts.getLocation().equals(from), "still casting at +22");
  core.TaskManager.process();
  assert.ok(!pacts.getLocation().equals(from), "landed at +23");
  pacts.setRegistered(false);
});

test("League Yama selects the exported introduction and rank greetings only at his League actor", () => {
  const player = character("yamadialogue", "league", { login: false });
  player.setAttribute("league:type", 6);
  const npcId = core.NpcIdentifiers.YAMA_4;
  const event = { player, npcId };
  const variants = require("../data/definitions/npc-dialogues.json").Yama.variants;
  let rank = 0;
  custom["league:rank"] ??= [];
  const setRank = query => { if (query.player === player) query.rank = rank; };
  custom["league:rank"].push(setRank);
  try {
    const intro = hooks.onNpcDialogueVariant(event);
    assert.equal(intro.page, "Yama");
    assert.match(intro.variant, /initial-dialogue$/);
    assert.ok(variants[intro.variant]);
    assert.equal(hooks.onNpcDialogueVariant({ ...event, npcId: core.NpcIdentifiers.YAMA }), null);
    assert.equal(hooks.onNpcDialogueVariant({ ...event, npcId: core.NpcIdentifiers.YAMA_2 }), null);
    assert.equal(hooks.onNpcDialogueCondition({ ...event, playing: intro, text: "Unknown condition - seen when unranked" }), true);
    for (const option of ["Why am I here?", "Goodbye."]) {
      for (const handler of custom["npc-dialogue:choice"]) handler({ ...event, playing: intro, option });
      if (option !== "Goodbye.") assert.deepEqual(hooks.onNpcDialogueVariant(event), intro);
    }
    const lower = hooks.onNpcDialogueVariant(event);
    assert.match(lower.variant, /iron-or-lower-rank$/);
    rank = 2;
    assert.deepEqual(hooks.onNpcDialogueVariant(event), lower);
    rank = 3;
    const higher = hooks.onNpcDialogueVariant(event);
    assert.match(higher.variant, /steel-or-higher-rank$/);
    assert.ok(variants[lower.variant] && variants[higher.variant]);
    player.setAttribute("league:type", 5);
    assert.equal(hooks.onNpcDialogueVariant(event), null);
    player.setProfile("main");
    player.setAttribute("league:type", 6);
    assert.equal(hooks.onNpcDialogueVariant(event), null);
  } finally {
    custom["league:rank"].pop();
  }
});

test("Yama's Lair's Glowing portal leads to Civitas through the recorded fade", () => {
  worldLeague = 6;
  const leaver = character("pactsleaver");
  worldLeague = 4;
  leaver.setRegistered(true);
  const YamaExit = require("../plugins/modes/leagueareas/YamaExit.LeagueAreaUnlocks");
  const portal = { getId: () => core.CacheDefinitions.getLocId("league_6_yama_exit") };
  assert.equal(YamaExit.leave({ player: leaver, object: { getId: () => portal.getId() + 1 } }), false, "another loc of the name is not ours");
  assert.equal(YamaExit.leave({ player: leaver, object: portal }), true);
  assert.equal(leaver.getAnimation()?.getId(), core.CacheDefinitions.getSeqId("mahjarrat_human_disappear_01_noheld_quick"));
  assert.equal(leaver.sent.varbits.get(12393), 1, "busy");
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  const there = leaver.getLocation();
  assert.ok(Math.abs(there.getX() - 1666) <= 1 && Math.abs(there.getY() - 3136) <= 1, `Civitas at +3: ${there.getX()}, ${there.getY()}`);
  for (let tick = 3; tick < 6; tick++) core.TaskManager.process();
  assert.equal(leaver.sent.varbits.get(12393), 0, "busy cleared at +6");
  const echoes = character("echoesleaver");
  assert.equal(YamaExit.leave({ player: echoes, object: portal }), false, "only a Demonic Pacts character's");
  leaver.setRegistered(false);
});

test("Yama's stepping stones: a jump a tick, the stone left on fire, a burn on a burning one, the count", () => {
  const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  ObstacleRunner.init({ core, getTaskManager: () => core.TaskManager });
  const YamaStones = require("../plugins/modes/leagueareas/YamaStones.LeagueAreaUnlocks");
  // The map, as the server indexes it at start: the stones are the loc's placements in it.
  if (core.RegionManager.regions.size === 0) core.RegionManager.init();
  worldLeague = 6;
  const jumper = character("stonejumper");
  worldLeague = 4;
  jumper.setRegistered(true);
  const loc = core.CacheDefinitions.getLocId("league_6_yama_steppingstone");
  const stone = (x, y) => ({ player: jumper, objectId: loc, object: { getId: () => loc, getLocation: () => at(x, y) } });
  const ticks = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
  const agility = () => jumper.getSkillManager().getExperience(core.Skill.AGILITY);
  const laps = () => emitted.filter(([name, payload]) => name === "agility:lap" && payload.player === jumper).map(([, payload]) => payload);

  // From the shore, four tiles on (recorded from 1490, 5598).
  jumper.moveTo(at(1490, 5598));
  const route = { ...stone(1486, 5598), destination: { x: 1495, y: 5598, z: 0 } };
  YamaStones.route(route);
  assert.deepEqual(route.destination, { x: 1490, y: 5598, z: 0 }, "jumped to from where it stands");
  assert.equal(YamaStones.jump(stone(1486, 5598)), true);
  ticks(3);
  assert.ok(jumper.getLocation().equals(at(1486, 5598)), "on the first stone");
  const first = agility();
  assert.ok(first > 0, "experience for a jump");
  assert.equal(jumper.getAttribute("league:yama-stones"), 1);

  // Too far between stones (four tiles): the engine's refusal.
  assert.equal(YamaStones.jump(stone(1481, 5597)), true);
  assert.equal(jumper.sent.messages.at(-1), "I can't reach that!");
  assert.ok(jumper.getLocation().equals(at(1486, 5598)));

  // On, then straight back to the stone just left: it burns, no experience, still counted.
  YamaStones.jump(stone(1484, 5596));
  ticks(3);
  assert.ok(jumper.getLocation().equals(at(1484, 5596)));
  const before = agility();
  const queue = jumper.getCombat().getHitQueue();
  const burns = [];
  const addPending = queue.addPendingDamage.bind(queue);
  queue.addPendingDamage = (hits) => (burns.push(...hits.map((each) => each.getDamage())), addPending(hits));
  YamaStones.jump(stone(1486, 5598));
  ticks(3);
  assert.equal(jumper.sent.messages.at(-1), "The stone burns your feet as it was recently submurged in lava.");
  assert.equal(agility(), before, "no experience off a burning stone");
  assert.deepEqual(burns, [1], "the burn hits for 1, as recorded");
  assert.equal(jumper.getAttribute("league:yama-stones"), 3, "a burning stone still counts");

  // The fires go out after six ticks: back again is a clean jump.
  ticks(7);
  YamaStones.jump(stone(1484, 5596));
  ticks(3);
  assert.ok(agility() > before, "the fire has gone out");

  // A stone a tick, as live: a jump lands at the start of the next tick, before that tick's
  // click, so each click is from the stone just reached.
  ticks(7);
  jumper.sent.messages.length = 0;
  YamaStones.jump(stone(1486, 5598));
  const path = [[1484, 5596], [1481, 5597], [1479, 5599]];
  const landings = [];
  for (const [x, y] of path) {
    ticks(1);
    YamaStones.jump(stone(x, y));
    landings.push(`${jumper.getLocation().getX()},${jumper.getLocation().getY()}`);
  }
  ticks(4);
  assert.ok(!jumper.sent.messages.includes("I can't reach that!"), "each in reach of the stone just reached");
  assert.ok(jumper.getLocation().equals(at(1479, 5599)), `the run of stones, landing on each: ${landings}`);

  // Every tenth stone is announced; each is the course's lap for the tasks.
  jumper.setAttribute("league:yama-stones", 9);
  ticks(7);
  YamaStones.jump(stone(1478, 5602));
  ticks(3);
  assert.equal(jumper.sent.messages.at(-1), "Your Yama's stepping stone count is: <col=ff0000>10</col>.");
  assert.deepEqual({ course: laps().at(-1).course, laps: laps().at(-1).laps }, { course: "yama-stepping-stones", laps: 10 });

  // Every stone the cache places is one, not just those the recording jumped on: the south row.
  ticks(7);
  jumper.moveTo(at(1508, 5580));
  jumper.sent.messages.length = 0;
  assert.equal(YamaStones.jump(stone(1511, 5579)), true);
  ticks(3);
  assert.ok(!jumper.sent.messages.includes("I can't reach that!"), "a stone jumps on to the next");
  assert.ok(jumper.getLocation().equals(at(1511, 5579)), "on the south row's stone");

  // Clicked from further off, the walk is to the shore beside the stone clicked, not a fixed entry.
  const walkable = (x, y) => !core.RegionManager.blocked(at(x, y), null);
  for (const [from, [sx, sy]] of [[[1503, 5577], [1511, 5579]], [[1503, 5590], [1529, 5599]], [[1500, 5600], [1480, 5592]]]) {
    jumper.moveTo(at(...from));
    const far = { ...stone(sx, sy), destination: { x: sx, y: sy, z: 0 } };
    YamaStones.route(far);
    const { x, y } = far.destination;
    assert.ok(Math.max(Math.abs(x - sx), Math.abs(y - sy)) <= 4, `to ${x}, ${y}: in the shore's reach of ${sx}, ${sy}`);
    assert.ok(walkable(x, y), `to ${x}, ${y}: a tile to stand on`);
  }

  const echoes = character("echoesjumper");
  assert.equal(YamaStones.jump({ ...stone(1486, 5598), player: echoes }), false, "only a Demonic Pacts character's");
  jumper.setRegistered(false);
});

test("Demonic Pacts' League Home Teleport: Civitas with the league's cast and its map graphics, Yama's Lair through the portal", () => {
  worldLeague = 6;
  const homer = character("pactshome");
  worldLeague = 4;
  homer.setRegistered(true);
  const graphics = [];
  const sendLocal = core.World.sendLocalGraphics;
  core.World.sendLocalGraphics = (id, at) => graphics.push([id, at.getX(), at.getY()]);
  try {
    const cast = (opId) => hooks.onSpellCast({ player: homer, spellName: "League Home Teleport", spellWidget: uid(218, 5), spellItemId: -1, opId, handled: false });
    homer.moveTo(at(3222, 3218));
    cast(3);
    core.TaskManager.process();
    core.TaskManager.process();
    assert.equal(homer.getAnimation()?.getId(), 13764, "leagues_6_home_teleport_player_01 at +1");
    assert.deepEqual(graphics[0], [3755, 3222, 3218], "leagues_6_home_teleport_spotanim_01 on the tile");
    for (let tick = 2; tick < 24; tick++) core.TaskManager.process();
    const landed = homer.getLocation();
    assert.ok(Math.abs(landed.getX() - 1666) <= 1 && Math.abs(landed.getY() - 3136) <= 1, `Civitas: ${landed.getX()}, ${landed.getY()}`);

    graphics.length = 0;
    const announced = [];
    const announce = core.TeleportHandler.announceDestination;
    core.TeleportHandler.announceDestination = (_player, tile) => announced.push(tile);
    try { cast(2); } finally { core.TeleportHandler.announceDestination = announce; }
    assert.deepEqual(graphics[0].slice(0, 1), [3274], "the portal opens under the caster");
    assert.equal(homer.sent.varbits.get(12393), 1, "busy");
    for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
    const lair = homer.getLocation();
    assert.ok(Math.abs(lair.getX() - 1502) <= 1 && Math.abs(lair.getY() - 5592) <= 1, `Yama's Lair: ${lair.getX()}, ${lair.getY()}`);
    assert.ok(announced.length === 1 && announced[0].equals(lair), "the client is told once where it lands, as the portal opens");
    assert.equal(homer.getAnimation()?.getId(), 12152, "human_yama_portal_fall_on_face");
    assert.equal(homer.sent.varbits.get(12393), 0);
  } finally {
    core.World.sendLocalGraphics = sendLocal;
    homer.setRegistered(false);
  }
  const echoes = character("echoeshome");
  const event = { player: echoes, spellName: "League Home Teleport", opId: 3, handled: false };
  hooks.onSpellCast(event);
  assert.equal(event.handled, false, "another league's character is not handled here");
});

/** A character in its copy of Death's Office, whose moves report their map square as World.onPlayerMoved does. */
function inDeathsOffice(name, profile, league = 4) {
  worldLeague = league;
  const player = character(name, profile);
  worldLeague = 4;
  player.moveTo = function (destination) {
    const previous = this.getLocation().clone();
    Player.prototype.moveTo.call(this, destination);
    const location = this.getLocation();
    if ((previous.getX() >> 6) !== (location.getX() >> 6) || (previous.getY() >> 6) !== (location.getY() >> 6)) {
      hooks.onPlayerMapSquareChange({ player: this, previous, location });
    }
    return this;
  };
  require("../plugins/areas/deathsoffice/Instance.DeathsOffice").enter(player, [3173, 5726, 0]);
  return player;
}

/** The exit portal's click, and the two ticks to the move. */
function leaveDeathsOffice(player) {
  const Instance = require("../plugins/areas/deathsoffice/Instance.DeathsOffice");
  assert.equal(Instance.inOffice(player), true, "in the office before the click");
  player.sent.messages.length = 0;
  assert.equal(hooks[`object:${core.CacheDefinitions.getLocId("death_office_exitportal")}`]({ player }), true);
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(Instance.inOffice(player), false, "the copy is gone");
  assert.deepEqual(player.sent.messages, [], "the portal has nothing to refuse");
  return player.getLocation();
}

test("Death's Office's exit portal: a locked destination leads to the league home, an open one is unchanged", (t) => {
  lockedWorldSpawn(t);
  const heardEverything = 31;
  const Enforcement = require("../plugins/modes/leagueareas/Enforcement.LeagueAreaUnlocks");
  const homeOf = (player, league) => Enforcement.home(league, player);
  const spawn = core.WorldDefinition.WORLD_SPAWN;
  assert.equal(areaAt(spawn.getX(), spawn.getY()), WILDERNESS, "(the tutorial's exit, the world's spawn, is locked for a new character)");

  // The first death's tutorial leads to the respawn point: the respawn rule's league home here.
  const tutorial = inDeathsOffice("tutorialexit");
  inDeathTutorial.add(tutorial);
  tutorial.setAttribute("deaths-office:tutorial-heard", heardEverything);
  const afterTutorial = leaveDeathsOffice(tutorial);
  inDeathTutorial.delete(tutorial);
  assert.ok(afterTutorial.equals(homeOf(tutorial, 4)), `Trailblazer's home, not the office: ${afterTutorial}`);
  assert.equal(areaAt(afterTutorial.getX(), afterTutorial.getY()), MISTHALIN);

  // No entrance on record falls back to Lumbridge, which Demonic Pacts never opens.
  const pacts = inDeathsOffice("pactsexit", "league", 6);
  const fromLumbridge = leaveDeathsOffice(pacts);
  assert.ok(fromLumbridge.equals(homeOf(pacts, 6)), `Demonic Pacts' home, not the office: ${fromLumbridge}`);
  assert.equal(areaAt(fromLumbridge.getX(), fromLumbridge.getY(), { league: 6 }), VARLAMORE);

  // Logged out inside: the new copy's portal behaves the same.
  const relogged = inDeathsOffice("pactsrelog", "league", 6);
  const Instance = require("../plugins/areas/deathsoffice/Instance.DeathsOffice");
  Instance.leave(relogged, at(1653, 3135));
  relogged.setAttribute("deaths-office:inside", true);
  hooks.onPlayerLogin({ player: relogged, username: "pactsrelog", isNewAccount: false, profile: "league" });
  assert.ok(leaveDeathsOffice(relogged).equals(homeOf(relogged, 6)), "home from the login's copy too");

  // An entrance whose outside is locked (a saved character's old visit), until its area is unlocked.
  const falador = [2976, 9737, 0];
  const stale = inDeathsOffice("staleexit");
  stale.setAttribute("deaths-office:entrance", "death_office_access_whitecoffin");
  assert.ok(leaveDeathsOffice(stale).equals(homeOf(stale, 4)), "Falador's entrance is locked: home");

  // Controls: an open destination is exactly what it was.
  const unlocked = inDeathsOffice("openfalador");
  unlocked.setAttribute("league:areas", [MISTHALIN, KARAMJA, ASGARNIA]);
  unlocked.setAttribute("deaths-office:entrance", "death_office_access_whitecoffin");
  assert.ok(leaveDeathsOffice(unlocked).equals(at(...falador)), "outside Falador's entrance once Asgarnia is unlocked");
  assert.equal(unlocked.getAttribute("deaths-office:entrance"), null);

  const lumbridge = inDeathsOffice("openlumbridge");
  assert.ok(leaveDeathsOffice(lumbridge).equals(at(3238, 3194)), "no entrance on record: Lumbridge, open to Trailblazer");

  const civitas = inDeathsOffice("opencivitas", "league", 6);
  civitas.setAttribute("deaths-office:entrance", "civitas_death_entrance");
  assert.ok(leaveDeathsOffice(civitas).equals(at(1653, 3135)), "Civitas's own entrance, as captured");

  const main = inDeathsOffice("mainexit", "main");
  inDeathTutorial.add(main);
  main.setAttribute("deaths-office:tutorial-heard", heardEverything);
  const mainExit = leaveDeathsOffice(main);
  inDeathTutorial.delete(main);
  assert.ok(mainExit.equals(spawn), "a main character's tutorial still leads to the world's spawn");
});

test("a reload restores the unlocks and their varbits", () => {
  const league = character("reloader");
  completeTasks(league, 60);
  hooks["command:areas"]({ player: league, parts: ["areas", "Morytania"] });
  for (let tick = 0; tick < 14; tick++) core.TaskManager.process();
  const again = character("reloader", "league", { login: false });
  again.setAttribute("league:type", league.getAttribute("league:type"));
  again.setAttribute("league:tasks", { ...league.getAttribute("league:tasks") });
  again.setAttribute("league:areas", [...league.getAttribute("league:areas")]);
  hooks.onPlayerLogin({ player: again, username: "reloader", isNewAccount: false, profile: "league" });
  assert.deepEqual(SELECTION.map((varbit) => again.sent.varbits.get(varbit)), [1, 2, MORYTANIA, 0, 0, 0]);
  assert.equal(again.sent.varbits.get(AVAILABLE), 0);
  assert.deepEqual(query("league:areas", { player: again }).unlocked, [1, 2, MORYTANIA]);
  const canifis = at(3495, 3491);
  again.moveTo(canifis);
  hooks.onPlayerMapSquareChange({ player: again, previous: at(3400, 3480), location: canifis });
  assert.ok(again.getLocation().equals(canifis), "Morytania stays open");

  // A saved character standing in a square it no longer may (the data changed) logs in at the league home.
  const stranded = character("stranded", "league", { login: false });
  stranded.setAttribute("league:type", league.getAttribute("league:type"));
  stranded.setAttribute("league:areas", [1, 2]);
  stranded.moveTo(at(2662, 3305)); // Ardougne
  hooks.onPlayerLogin({ player: stranded, username: "stranded", isNewAccount: false, profile: "league" });
  assert.equal(areaAt(stranded.getLocation().getX(), stranded.getLocation().getY()), MISTHALIN);
});


test("the Poison Waste Dungeon belongs to Kandarin, the Poison Waste above it to Tirannwn", () => {
  for (const league of [4, 5, 6]) {
    // Both floors, the quest's last chamber, and the entrance's other copy.
    for (const [x, y] of [[1476, 4237], [1510, 4230], [1531, 4342], [1507, 4324], [1348, 4236]]) {
      assert.equal(areaAt(x, y, { league }), KANDARIN, `league ${league}: dungeon tile ${x},${y}`);
    }
    assert.equal(areaAt(2321, 3101, { league }), TIRANNWN, `league ${league}: the sewer entrance`);
  }
});

test("the Old School Museum under Falador belongs to Asgarnia, not to the Wilderness above its map squares (Wiki, leagueRegion)", () => {
  for (const league of [4, 5, 6]) {
    // Both ways in, the staircase in the middle, and the lower level.
    for (const [x, y] of [[3014, 9951], [3065, 9951], [3039, 9950], [2975, 9950], [2950, 9940]]) {
      assert.equal(areaAt(x, y, { league }), ASGARNIA, `league ${league}: museum tile ${x},${y}`);
    }
    assert.equal(areaAt(3014, 3551, { league }), WILDERNESS, `league ${league}: the ground above`);
    assert.equal(areaAt(3080, 9951, { league }), WILDERNESS, `league ${league}: Edgeville Dungeon's Wilderness, east of it`);
  }
});

test("the Stronghold Slayer Cave belongs to Kandarin in the squares it shares with the Underground Pass (#8258)", () => {
  for (const league of [4, 5, 6]) {
    for (const [x, y] of [[2429, 9824], [2388, 9768], [2405, 9792], [2429, 9807], [2495, 9838], [2380, 9832], [2486, 9838]]) {
      assert.equal(areaAt(x, y, { league }), KANDARIN, `league ${league}: cave tile ${x},${y}`);
    }
    for (const [x, y] of [[2420, 9700], [2380, 9735], [2450, 9735]]) {
      assert.equal(areaAt(x, y, { league }), TIRANNWN, `league ${league}: Underground Pass tile ${x},${y}`);
    }
  }
});

// #7849: the Wilderness Slayer Cave runs east of the Wilderness, under surface squares that are Morytania's.
test("the whole Wilderness Slayer Cave is the Wilderness's, the ground above it unchanged", () => {
  for (const league of [4, 5, 6]) {
    for (const [x, y] of [[3334, 10123], [3434, 10095], [3435, 10115]]) assert.equal(areaAt(x, y, { league }), areaAt(3334, 10123, { league }), `${league}: ${x},${y}`);
    assert.notEqual(areaAt(3434, 10095, { league }), areaAt(3434, 3695, { league }), `${league}: the surface square above`);
    assert.equal(areaAt(3434, 10095, { league }), 11, `${league}: Wilderness`);
  }
});

// #7849: the Broken Raft crossing of the River Lum (the Map of Alacrity's "Al kharid: River grapple").
test("the River Lum's east bank and raft are the Desert's, its west bank Misthalin's", () => {
  for (const league of [4, 5, 6]) {
    for (const [x, y] of [[3252, 3179], [3253, 3180], [3259, 3179], [3263, 3179], [3259, 3190]]) {
      assert.equal(areaAt(x, y, { league }), DESERT, `${league}: the Al Kharid side ${x},${y}`);
    }
    for (const [x, y] of [[3246, 3179], [3240, 3160], [3222, 3218], [3254, 3195]]) {
      assert.equal(areaAt(x, y, { league }), MISTHALIN, `${league}: the Lumbridge side ${x},${y}`);
    }
  }
});

// #5386: Wiki Map:Misthalin / Lumbridge cow field; Chasm of Tears and its minigame.
// These are independent named-place/outline facts, not assertions against copied classifier code.
test("Misthalin's northeast Lumbridge path and Chasm do not inherit the Desert square", () => {
  for (const league of [4, 5, 6]) {
    for (const [x, y] of [[3263, 3260], [3264, 3260], [3265, 3260], [3265, 3290], [3265, 3295], [3265, 3296],
      [3267, 3227], [3267, 3228],
      [3266, 3322], [3236, 9512], [3257, 9517], [3309, 9613]]) {
      assert.equal(areaAt(x, y, { league }), MISTHALIN, `${league}: Misthalin ${x},${y}`);
    }
    for (const [x, y] of [[3270, 3220], [3300, 3290], [3290, 3180], [3270, 3260],
      [3268, 3227], [3268, 3228], [3266, 3260], [3266, 3290], [3267, 3322], [3265, 3297]]) {
      assert.equal(areaAt(x, y, { league }), DESERT, `${league}: actual Desert ${x},${y}`);
    }
  }
  const main = character("border-main", "main");
  const pacts = character("border-pacts", "league", { login: false });
  pacts.setAttribute("league:type", 6);
  pacts.setAttribute("league:areas", [VARLAMORE]);
  assert.equal(query("league:areas", { player: main }).league, null);
  const denied = { player: pacts, destination: at(3264, 3260), allow: null };
  hooks.onCanTeleport(denied);
  assert.equal(denied.allow, false, "Demonic Pacts still excludes Misthalin");
});

// Wiki Dorgesh-Kaan South Dungeon and Molanisk: leagueRegion Misthalin. The dungeon's ten molanisks hang all over its square.
test("the Dorgesh-Kaan South Dungeon is Misthalin's, as the city above it", () => {
  const { walls } = require("../plugins/skills/data/molanisks.json");
  for (const league of [2, 4, 5, 6]) {
    for (const [x, y] of [[2700, 5284], ...walls]) assert.equal(areaAt(x, y, { league }), MISTHALIN, `${league}: ${x},${y}`);
  }
  const pacts = character("molanisk-pacts", "league", { login: false });
  pacts.setAttribute("league:type", 6);
  pacts.setAttribute("league:areas", [VARLAMORE]);
  const teleport = { player: pacts, destination: at(2735, 5221), allow: null };
  hooks.onCanTeleport(teleport);
  assert.equal(teleport.allow, false, "a Demonic Pacts character can't go there");
});

/** Native producer setup: a real registered Player, real collision and movement/World/hooks.
 * Inventory/profile/location are supplied fixture state, not gameplay acquisition proof.
 */
let nativeEnforcementAttached = false;
let nativeRegistrationUnsafe = false;
function movingCharacter(t, name, x, y, profile = "main") {
  assert.equal(nativeRegistrationUnsafe, false,
    "LEAGUE5386_PREREQUISITE: prior registered lifecycle is unsafe");
  // Synchronous construction/registration must finish before another helper can run.
  // An exception leaves this poisoned; valid outstanding actors do not.
  nativeRegistrationUnsafe = true;
  // Attach only when the real-producer section begins: earlier legacy unit fixtures deliberately
  // call captured hooks on unlisted players and must not unexpectedly gain a second dispatcher.
  if (!nativeEnforcementAttached) {
    require("../plugins/modes/leagueareas/Enforcement.LeagueAreaUnlocks")(PluginManager.createApi("LeagueAreaUnlocks"));
    nativeEnforcementAttached = true;
  }
  if (core.RegionManager.regions.size === 0) core.RegionManager.init();
  core.RegionManager.loadMapFiles(x, y);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const { NullPlayerPersistence } = require("../dist/game/entity/impl/player/persistence/NullPlayerPersistence");
  assert.ok(GameConstants.PLAYER_PERSISTENCE instanceof NullPlayerPersistence,
    "LEAGUE5386_PREREQUISITE: native harness must not write account saves");
  // Unlike the isolated character() fixtures, registration executes real onLogin:
  // keep PacketSender's numeric varp/config state and the actual session encoder.
  const p = new Player(new PlayerSession(channel));
  p.setUsername(name);
  p.setProfile(profile);
  p.getSession().setPlayer(p);
  let registrationCompleted = false;
  t.after(() => {
    const alreadyUnsafe = nativeRegistrationUnsafe;
    nativeRegistrationUnsafe = true;
    const errors = [];
    // Each cleanup operation is attempted even if another throws. Keep the original
    // setup exception untouched; this hook reports any additional cleanup failure.
    for (const key of [p, ...(p.isRegistered() ? [p.getIndex()] : [])]) {
      try { core.TaskManager.cancelTasks(key); } catch (error) { errors.push(error); }
    }
    try {
      if (p.isRegistered()) core.World.getPlayers().remove(p);
    } catch (error) { errors.push(error); }
    try {
      assert.equal(registrationCompleted, true,
        "LEAGUE5386_PREREQUISITE: registration completed before cleanup");
      assert.equal(p.isRegistered(), false,
        "LEAGUE5386_PREREQUISITE: actor deregistered after cleanup");
      assert.notEqual(core.World.getPlayers().get(p.getIndex()), p,
        "LEAGUE5386_PREREQUISITE: actor slot released after cleanup");
    } catch (error) { errors.push(error); }
    if (errors.length) {
      throw new AggregateError(errors, "LEAGUE5386_PREREQUISITE: registered lifecycle cleanup failed");
    }
    // Never clear poison left by a different actor's failed lifecycle.
    nativeRegistrationUnsafe = alreadyUnsafe;
  });
  const sent = { messages: [], destinations: [] };
  const sender = p.getPacketSender();
  const sendMessage = sender.sendMessage;
  const sendDestination = sender.sendDestination;
  t.mock.method(sender, "sendMessage", function (...args) {
    const result = Reflect.apply(sendMessage, this, args);
    sent.messages.push(args[0]);
    return result;
  });
  t.mock.method(sender, "sendDestination", function (...args) {
    const result = Reflect.apply(sendDestination, this, args);
    sent.destinations.push([args[0], args[1]]);
    return result;
  });
  p.sent = sent;
  hooks.onPlayerLogin({ player: p, username: name, isNewAccount: true, profile });
  p.setLocation(at(x, y));
  const audio = Object.entries(p.getAudioSettings()).map(([id, value]) => {
    const previous = sender.getVarp(Number(id));
    assert.equal(Number.isInteger(previous), true, "LEAGUE5386_PREREQUISITE: real numeric varp state");
    return [Number(id), Number(id) === core.Music.SETTINGS_VARP
      ? (previous & ~core.Music.SETTINGS_MASK) | value : value];
  });
  assert.equal(core.World.getPlayers().add(p), true);
  assert.equal(p.getPacketSender(), sender, "registered actor retains the real PacketSender");
  for (const [id, expected] of audio) {
    assert.equal(sender.getVarp(id), expected, "LEAGUE5386_PREREQUISITE: real login config state");
  }
  p.setLastKnownRegion(at(x, y));
  p.setNeedsPlacement(false);
  p.setResetMovementQueue(false);
  p.setRunning(false);
  registrationCompleted = true;
  nativeRegistrationUnsafe = false;
  return p;
}

function temporaryMovementHooks(t) {
  const locationCount = PluginManager.locationChangeHooks?.length;
  const squareCount = PluginManager.mapSquareChangeHooks.length;
  t.after(() => {
    if (locationCount !== undefined) PluginManager.locationChangeHooks.length = locationCount;
    PluginManager.mapSquareChangeHooks.length = squareCount;
  });
  return PluginManager.createApi("LeagueMovementTest");
}

function assertPlacement(p, x, y) {
  assert.ok(p.getLocation().equals(at(x, y)), "authoritative destination");
  assert.equal(p.isNeedsPlacement(), true);
  assert.equal(p.isResetMovementQueue(), true);
  assert.equal(p.getWalkingDirection(), Direction.NONE);
  assert.equal(p.getRunningDirection(), Direction.NONE);
  assert.equal(p.getMovementQueue().size(), 0);
  assert.deepEqual(p.sent.destinations.at(-1), [0, 0], "client destination cleared");
  const view = p.getSession().createPlayerView(p);
  assert.deepEqual([view.x, view.y, view.level], [x, y, 0], "actual synchronization destination");
  assert.equal(view.resetPath, true, "placement update resets client path");
  assert.equal(view.movementType, undefined, "no stale walk/run in actual sync view");
  assert.equal(core.World.isPlayerOccupyingTile(at(x, y), null, 1, p.getPrivateArea()), true);
}

function step(p, x, y) {
  p.getMovementQueue().requestWalk(at(x, y));
  p.getMovementQueue().process();
}

test("ordinary registered-player walk crosses the northeast Lumbridge map square", (t) => {
  const p = movingCharacter(t, "cow-border-walk", 3262, 3260, "league");
  const messages = p.sent.messages.length;
  assert.equal(p.getAttribute("league:type"), 4);
  assert.deepEqual(p.getAttribute("league:areas"), [MISTHALIN, KARAMJA]);
  const movement = p.getMovementQueue();
  assert.equal(movement.canWalk(1, 0), true, "LEAGUE5386_PREREQUISITE: control mobility/static clipping");
  assert.equal(movement.canWalkTo(at(3263, 3260)), true, "LEAGUE5386_PREREQUISITE: control dynamic occupancy");
  step(p, 3263, 3260);
  assert.ok(p.getLocation().equals(at(3263, 3260)), "LEAGUE5386_POSITIVE: preceding ordinary walk must arrive");
  assert.equal(movement.canWalk(1, 0), true, "LEAGUE5386_PREREQUISITE: target mobility/static clipping");
  assert.equal(movement.canWalkTo(at(3264, 3260)), true, "LEAGUE5386_PREREQUISITE: target dynamic occupancy");
  assert.equal(p.isNeedsPlacement(), false, "LEAGUE5386_PREREQUISITE: no pending placement");
  const api = temporaryMovementHooks(t);
  const observed = [];
  api.onPlayerLocationChange?.(event => {
    if (event.player === p) observed.push([event.location.getX(), event.location.getY()]);
  });
  console.log("LEAGUE5386_MOVEMENT_PREREQUISITES", JSON.stringify({
    source: "real Player/MovementQueue/World", control: [3262, 3260, 3263, 3260],
    controlArrived: true, target: [3264, 3260], canWalk: true, canWalkTo: true,
    league: p.getAttribute("league:type"), unlocked: p.getAttribute("league:areas"),
  }));
  step(p, 3264, 3260);
  console.log("LEAGUE5386_TARGET_OBSERVATION", JSON.stringify({
    x: p.getLocation().getX(), y: p.getLocation().getY(),
    messages: p.sent.messages.slice(messages), queue: movement.size(),
    needsPlacement: p.isNeedsPlacement(),
  }));
  assert.ok(p.getLocation().equals(at(3264, 3260)), "LEAGUE5386_MISTHALIN_WALK: real registered-player walk must remain in unlocked Misthalin");
  assert.deepEqual(observed, [[3264, 3260]]);
  assert.equal(p.sent.messages.length, messages);
  assert.equal(core.World.isPlayerOccupyingTile(at(3263, 3260), null, 1, p.getPrivateArea()), false);
  assert.equal(core.World.isPlayerOccupyingTile(at(3264, 3260), null, 1, p.getPrivateArea()), true);
});

test("a same-square league boundary corrects before the queue returns; unlock and main are live", (t) => {
  const p = movingCharacter(t, "same-square-border", 3264, 3260, "league");
  p.setLocation(at(3267, 3260)); // same square; placement supplied to exercise the synchronous hook
  assert.ok(p.getLocation().equals(at(3264, 3260)));
  assert.equal(p.sent.messages.at(-1), "You haven't unlocked that area yet.");
  assert.equal(core.World.isPlayerOccupyingTile(at(3267, 3260), null, 1, p.getPrivateArea()), false);
  p.setAttribute("league:areas", [MISTHALIN, KARAMJA, DESERT]);
  p.setLocation(at(3267, 3260));
  assert.ok(p.getLocation().equals(at(3267, 3260)), "unlock read live");
  p.setProfile("main");
  p.setAttribute("league:areas", []);
  p.setLocation(at(3268, 3260));
  assert.ok(p.getLocation().equals(at(3268, 3260)), "main profile bypass");
});

for (const useTeleport of [false, true]) {
  for (const denySecond of [false, true]) {
    test(`real movement ${useTeleport ? "moveTo" : "setLocation"} redirect on ${denySecond ? "second running" : "first"} step stops stale encoding`, t => {
      const p = movingCharacter(t, `redirect-${useTeleport}-${denySecond}`, 3240, 3218);
      p.setRunning(denySecond);
      const energy = p.getRunEnergyUnits();
      const api = temporaryMovementHooks(t);
      let redirects = 0;
      const deniedX = denySecond ? 3242 : 3241;
      api.onPlayerLocationChange(({ player, previous, location }) => {
        if (player !== p || location.getX() !== deniedX) return;
        redirects++;
        if (useTeleport) p.moveTo(previous);
        else p.setLocation(previous.clone());
      });
      step(p, 3243, 3218);
      assert.equal(redirects, 1);
      assertPlacement(p, denySecond ? 3241 : 3240, 3218);
      assert.equal(core.World.isPlayerOccupyingTile(at(deniedX, 3218), null, 1, p.getPrivateArea()), false);
      assert.equal(p.getRunEnergyUnits(), energy, "denied second step is not charged as a two-step run");
      const actual = p.getLocation().clone();
      p.setNeedsPlacement(false);
      p.getMovementQueue().process();
      assert.ok(p.getLocation().equals(actual), "no rejected checkpoint resumes next cycle");
      assert.equal(p.getMovementQueue().isMovings(), false);
    });
  }
}

test("same-coordinate teleport serial stops the queued run; legal running still has two steps", t => {
  const p = movingCharacter(t, "coincident-teleport", 3240, 3218);
  p.setRunning(true);
  const api = temporaryMovementHooks(t);
  let teleports = 0;
  api.onPlayerLocationChange(({ player, location }) => {
    if (player === p && location.getX() === 3241 && teleports++ === 0) p.moveTo(location);
  });
  const serial = p.getTeleportSerial();
  step(p, 3243, 3218);
  assert.equal(p.getTeleportSerial(), serial + 1);
  assertPlacement(p, 3241, 3218);
  const legal = movingCharacter(t, "legal-run-control", 3240, 3218);
  legal.setRunning(true);
  const energy = legal.getRunEnergyUnits();
  const movement = legal.getMovementQueue();
  const xyz = location => location === null ? null : [location.getX(), location.getY(), location.getZ()];
  const start = legal.getLocation().clone();
  const edges = [[start, at(3241, 3218)], [at(3241, 3218), at(3242, 3218)]].map(([source, target]) => ({
    source: xyz(source), target: xyz(target),
    staticPass: core.RegionManager.canMovestart(source, target, legal.getSize(), legal.getSize(), legal.getPrivateArea()),
    dynamicBlocked: core.World.isPlayerBlockingNpcOnTile(target, legal.getSize(), legal.getPrivateArea()),
    staticAndDynamicPass: movement.canWalkTo(target, source),
  }));
  const prerequisites = {
    start: xyz(start), health: legal.getHitpoints(), needsPlacement: legal.isNeedsPlacement(),
    running: legal.isRunningReturn(), runToggled: movement.isRunToggled(), energyUnits: energy,
    mobilityCanMove: movement.getMobility().canMove(), combinedCanWalkEast: movement.canWalk(1, 0), edges,
  };
  console.log("LEAGUE5386_LEGAL_RUN_PREREQUISITES", JSON.stringify(prerequisites));
  assert.deepEqual(prerequisites.start, [3240, 3218, 0], "LEAGUE5386_LEGAL_RUN_PREREQUISITE: supplied start");
  assert.ok(prerequisites.health > 0, "LEAGUE5386_LEGAL_RUN_PREREQUISITE: living actor");
  assert.equal(prerequisites.needsPlacement, false, "LEAGUE5386_LEGAL_RUN_PREREQUISITE: no pending placement");
  assert.equal(prerequisites.mobilityCanMove, true, "LEAGUE5386_LEGAL_RUN_PREREQUISITE: mobility");
  assert.equal(prerequisites.combinedCanWalkEast, true, "LEAGUE5386_LEGAL_RUN_PREREQUISITE: combined first step");
  for (const edge of edges) {
    assert.equal(edge.staticPass, true, "LEAGUE5386_LEGAL_RUN_PREREQUISITE: static edge");
    assert.equal(edge.dynamicBlocked, false, "LEAGUE5386_LEGAL_RUN_PREREQUISITE: dynamic edge");
    assert.equal(edge.staticAndDynamicPass, true, "LEAGUE5386_LEGAL_RUN_PREREQUISITE: static/dynamic edge");
  }
  movement.requestWalk(at(3243, 3218));
  console.log("LEAGUE5386_LEGAL_RUN_ROUTE", JSON.stringify({
    evaluated: movement.wasRouteEvaluated(), found: movement.hasRoute(), alternative: movement.usedAlternativeRoute(),
    destination: xyz(movement.getDestination()), queue: movement.size(),
  }));
  movement.process();
  console.log("LEAGUE5386_LEGAL_RUN_RESULT", JSON.stringify({
    location: xyz(legal.getLocation()), needsPlacement: legal.isNeedsPlacement(), running: legal.isRunningReturn(),
    runToggled: movement.isRunToggled(), walkingDirection: legal.getWalkingDirection().getId(),
    runningDirection: legal.getRunningDirection().getId(), energyBefore: energy, energyAfter: legal.getRunEnergyUnits(),
    evaluated: movement.wasRouteEvaluated(), found: movement.hasRoute(), alternative: movement.usedAlternativeRoute(),
    destination: xyz(movement.getDestination()), queue: movement.size(),
  }));
  assert.ok(legal.getLocation().equals(at(3242, 3218)));
  assert.notEqual(legal.getWalkingDirection(), Direction.NONE);
  assert.notEqual(legal.getRunningDirection(), Direction.NONE);
  assert.equal(legal.isNeedsPlacement(), false);
  assert.ok(legal.getRunEnergyUnits() < energy);
});

test("map-square redirection suppresses the stale outer location event and synchronizes actual region", t => {
  const p = movingCharacter(t, "cross-region-redirect", 3263, 3260);
  const api = temporaryMovementHooks(t);
  const locations = [];
  api.onPlayerMapSquareChange(({ player, location }) => {
    if (player === p && location.equals(at(3264, 3260))) p.setLocation(at(3000, 3300));
  });
  api.onPlayerLocationChange(({ player, location }) => {
    if (player === p) locations.push([location.getX(), location.getY()]);
  });
  step(p, 3264, 3260);
  assertPlacement(p, 3000, 3300);
  assert.deepEqual(locations, [[3000, 3300]], "no stale attempted destination after nested redirect");
  assert.equal(core.World.isPlayerOccupyingTile(at(3264, 3260), null, 1, p.getPrivateArea()), false);
  assert.ok(p.getLastKnownRegion().equals(at(3000, 3300)), "plain setLocation redirect synchronizes destination region");
});

test("location listeners receive independent snapshots and unchanged moves do not emit", t => {
  const p = movingCharacter(t, "snapshot-immutability", 3240, 3218);
  const api = temporaryMovementHooks(t);
  let received;
  api.onPlayerLocationChange(({ player, previous, location }) => {
    if (player !== p) return;
    previous.setX(1); location.setX(1);
  });
  api.onPlayerLocationChange(({ player, previous, location }) => {
    if (player === p) received = [previous.getX(), location.getX()];
  });
  step(p, 3241, 3218);
  assert.deepEqual(received, [3240, 3241]);
  received = null;
  p.setLocation(p.getLocation().clone());
  assert.equal(received, null);
});


test("ordinary NPC movement still steps without player location notifications", t => {
  const api = temporaryMovementHooks(t);
  let events = 0;
  api.onPlayerLocationChange(() => events++);
  if (core.RegionManager.regions.size === 0) core.RegionManager.init();
  core.RegionManager.loadMapFiles(3240, 3222);
  const npc = new NPC(1, at(3240, 3222));
  npc.getMovementQueue().addCheckpoint(at(3241, 3222));
  npc.getMovementQueue().process();
  assert.ok(npc.getLocation().equals(at(3241, 3222)));
  assert.equal(events, 0);
  assert.notEqual(npc.getWalkingDirection(), Direction.NONE);
});

test("away/back teleport cannot masquerade as an ordinary queued run", t => {
  const p = movingCharacter(t, "away-back-serial", 3240, 3218);
  p.setRunning(true);
  const api = temporaryMovementHooks(t);
  let redirected = false;
  api.onPlayerLocationChange(({ player, location }) => {
    if (player !== p || redirected) return;
    redirected = true;
    p.moveTo(at(3245, 3218));
    p.moveTo(location);
  });
  const serial = p.getTeleportSerial();
  step(p, 3243, 3218);
  assert.equal(p.getTeleportSerial(), serial + 2);
  assertPlacement(p, 3241, 3218);
  assert.equal(core.World.isPlayerOccupyingTile(at(3245, 3218), null, 1, p.getPrivateArea()), false);
});

test("rollback guard is released when moveTo throws, and later correction still works", t => {
  const p = movingCharacter(t, "rollback-finally", 3264, 3260, "league");
  const errors = [];
  const log = t.mock.method(console, "error", (...args) => errors.push(args));
  const move = t.mock.method(p, "moveTo", () => { throw new Error("fixture correction failure"); });
  p.setLocation(at(3267, 3260));
  assert.ok(errors.some(args => String(args).includes("fixture correction failure")));
  move.mock.restore();
  log.mock.restore();
  p.setLocation(at(3264, 3260));
  p.setNeedsPlacement(false);
  p.setLocation(at(3267, 3260));
  assert.ok(p.getLocation().equals(at(3264, 3260)), "finally removed correcting marker");
});

test("league correction retains an already owned private Area and does not register a competing Area", t => {
  const p = movingCharacter(t, "private-area-border", 3264, 3290, "league");
  const count = AreaManager.areas.length;
  const privateArea = new core.PrivateArea([new core.Boundary(3240, 3268, 3265, 3301, 0)]);
  privateArea.enter(p);
  p.setArea(privateArea);
  p.setLocation(at(3268, 3290));
  assert.ok(p.getLocation().equals(at(3264, 3290)));
  AreaManager.process(p);
  assert.equal(p.getArea(), privateArea);
  assert.equal(AreaManager.areas.length, count);
  privateArea.leave(p, false);
  p.setArea(null);
});


test("real league two-step run stops at the sourced intra-square Misthalin edge", t => {
  const p = movingCharacter(t, "league-edge-run", 3265, 3295, "league");
  const movement = p.getMovementQueue();
  const xyz = location => [location.getX(), location.getY(), location.getZ()];
  const start = p.getLocation().clone();
  // The source outline's northern diagonal excludes the final tile centre. Retained
  // STATICCATALOG002 supplies both positive north-edge masks and all three origin buckets.
  // That older MAIN snapshot is suitability only; these guards observe the current LEAGUE scene.
  const first = at(3265, 3296), denied = at(3265, 3297);
  assert.equal(areaAt(start.getX(), start.getY()), MISTHALIN, "LEAGUE5386_RUN_PREREQUISITE: start ownership");
  assert.deepEqual([start, first, denied].map(location => [location.getX() >> 6, location.getY() >> 6, location.getZ()]),
    [[51, 51, 0], [51, 51, 0], [51, 51, 0]], "LEAGUE5386_RUN_PREREQUISITE: same square and plane");
  const startClip = core.RegionManager.getClipping(start.getX(), start.getY(), start.getZ(), p.getPrivateArea());
  assert.equal(Number.isInteger(startClip), true, "LEAGUE5386_RUN_PREREQUISITE: numeric standing clip");
  assert.equal(startClip & 0x12c0100, 0, "LEAGUE5386_RUN_PREREQUISITE: conservative standing mask clear");
  const edges = [[start, at(3265, 3296)], [at(3265, 3296), at(3265, 3297)]].map(([source, target]) => ({
    source: xyz(source), target: xyz(target),
    staticPass: core.RegionManager.canMovestart(source, target, p.getSize(), p.getSize(), p.getPrivateArea()),
    dynamicBlocked: core.World.isPlayerBlockingNpcOnTile(target, p.getSize(), p.getPrivateArea()),
    staticAndDynamicPass: movement.canWalkTo(target, source),
  }));
  console.log("LEAGUE5386_EDGE_RUN_PREREQUISITES", JSON.stringify({
    start: xyz(start), health: p.getHitpoints(), needsPlacement: p.isNeedsPlacement(),
    running: p.isRunningReturn(), runToggled: movement.isRunToggled(), energyUnits: p.getRunEnergyUnits(),
    mobilityCanMove: movement.getMobility().canMove(), combinedCanWalkNorth: movement.canWalk(0, 1), edges,
    league: p.getAttribute("league:type"), unlocked: p.getAttribute("league:areas"),
  }));
  assert.equal(p.getAttribute("league:type"), 4, "LEAGUE5386_RUN_PREREQUISITE: type4");
  assert.deepEqual(p.getAttribute("league:areas"), [MISTHALIN, KARAMJA]);
  assert.equal(movement.canWalk(0, 1), true, "LEAGUE5386_RUN_PREREQUISITE: mobility/first static step");
  assert.equal(movement.canWalkTo(at(3265, 3296)), true, "LEAGUE5386_RUN_PREREQUISITE: first static/dynamic step");
  assert.equal(movement.canWalkTo(at(3265, 3297), at(3265, 3296)), true,
    "LEAGUE5386_RUN_PREREQUISITE: second static/dynamic edge prerequisite");
  assert.equal(areaAt(3265, 3296), MISTHALIN, "first tile centre stays inside the sourced outline");
  assert.equal(areaAt(3265, 3297), DESERT, "crossing rule excludes the tile centre on the northern diagonal");
  const messages = p.sent.messages.length;
  const energy = p.getRunEnergyUnits();
  p.setRunning(true);
  assert.equal(p.isRunningReturn(), true, "LEAGUE5386_RUN_PREREQUISITE: running after toggle");
  assert.equal(movement.isRunToggled(), true, "LEAGUE5386_RUN_PREREQUISITE: effective running after toggle");
  const routeEvents = [];
  const emitWalkRoute = PluginManager.emitWalkRoute;
  const routeObserver = t.mock.method(PluginManager, "emitWalkRoute", function (...args) {
    const event = args[0];
    const before = { player: event.player, destination: { ...event.destination }, handled: event.handled };
    const result = Reflect.apply(emitWalkRoute, this, args);
    routeEvents.push({ before, after: { player: event.player, destination: { ...event.destination }, handled: event.handled }, result });
    return result;
  });
  try {
    movement.requestWalk(denied);
  } finally {
    routeObserver.mock.restore();
  }
  assert.equal(routeEvents.length, 1, "LEAGUE5386_RUN_PREREQUISITE: one ordinary walk request");
  for (const event of [routeEvents[0].before, routeEvents[0].after]) {
    assert.equal(event.player, p);
    assert.deepEqual(event.destination, { x: 3265, y: 3297, z: 0 });
    assert.equal(event.handled, false, "LEAGUE5386_RUN_PREREQUISITE: walk hook did not handle/substitute request");
  }
  assert.equal(routeEvents[0].result, false);
  assert.equal(movement.wasRouteEvaluated(), true);
  assert.equal(movement.hasRoute(), true);
  assert.equal(movement.usedAlternativeRoute(), false);
  assert.deepEqual(xyz(movement.getDestination()), xyz(denied), "LEAGUE5386_RUN_PREREQUISITE: requested endpoint retained");
  const checkpoints = movement.pointsReturn().map(point => xyz(point.position));
  assert.ok(checkpoints.length > 0 && checkpoints.length <= 2);
  let previousY = start.getY();
  for (const [x, y, z] of checkpoints) {
    assert.equal(x, 3265);
    assert.equal(z, 0);
    assert.ok(y > previousY && y <= 3297, "LEAGUE5386_RUN_PREREQUISITE: direct north route through first tile");
    previousY = y;
  }
  console.log("LEAGUE5386_EDGE_RUN_ROUTE", JSON.stringify({
    requested: xyz(denied), evaluated: movement.wasRouteEvaluated(), success: movement.hasRoute(),
    alternative: movement.usedAlternativeRoute(), destination: xyz(movement.getDestination()), checkpoints,
    running: p.isRunningReturn(), runToggled: movement.isRunToggled(), hookHandled: routeEvents[0].after.handled,
  }));
  // Route/edge observations precede process; they do not seal the scene against later mutation.
  movement.process();
  assertPlacement(p, 3265, 3296);
  assert.deepEqual(p.sent.messages.slice(messages), ["You haven't unlocked that area yet."], "one actual policy correction");
  assert.equal(core.World.isPlayerOccupyingTile(at(3265, 3297), null, 1, p.getPrivateArea()), false);
  assert.equal(p.getRunEnergyUnits(), energy, "one legal step and one denied step do not consume run energy");
  const actual = p.getLocation().clone();
  p.setNeedsPlacement(false);
  movement.process();
  assert.ok(p.getLocation().equals(actual));
  assert.equal(movement.isMovings(), false);
  assert.equal(movement.size(), 0);
});

test("Demonic Pacts still excludes Slayer monsters in locked areas", () => {
  const previous = worldLeague;
  worldLeague = 6;
  const player = character("slayerareas");
  worldLeague = previous;
  assert.deepEqual(player.getAttribute("league:areas"), [VARLAMORE]);
  const available = (id, npcId) => query("slayer:task-available", {
    player, task: { id }, available: true, counts: (id) => id === npcId,
  }).available;
  assert.equal(available(-624201, core.NpcIdentifiers.ABYSSAL_DEMON_3), false, "locked-area monsters stay unavailable");
  assert.equal(available(-624202, core.NpcIdentifiers.IMP_2), true, "starting-area monsters stay available");
});

test("the Echo boss tab's Locate (512:82) opens the world map on the viewed area's boss (#6422)", () => {
  const ECHO_BUTTON = uid(AREAS, 82);
  const LOCATE_SCRIPT = 3331, MAP_NOCLICK = (595 << 16) | 3;
  const player = character("echolocate", "league");
  openAreas(player);
  const located = () => player.sent.scripts.filter(([id]) => id === LOCATE_SCRIPT);

  // Cerberus (struct 3568, region 3), then Hespori (region 20); an area without an Echo boss does nothing.
  viewArea(player, ASGARNIA);
  assert.equal(player.sent.varbits.get(LAST_VIEWED), ASGARNIA);
  assert.equal(hooks[`button:${ECHO_BUTTON}`]({ player }), true);
  assert.equal(player.sent.mapToggles, 1, "the closed map opens");
  assert.equal(located().length, 1);
  assert.equal(located()[0][1][0], MAP_NOCLICK);
  const cerberus = located()[0][1][1];
  assert.equal(cerberus, core.CacheDefinitions.getStructParams(3568).get(1317), "struct_3568's coord");
  assert.equal(located()[0][1][2], -1);

  // An open map is not toggled shut; the next area's boss is centred.
  viewArea(player, KOUREND);
  assert.equal(hooks[`button:${ECHO_BUTTON}`]({ player }), true);
  assert.equal(player.sent.mapToggles, 1, "an open map stays open");
  assert.equal(located().length, 2);
  assert.notEqual(located()[1][1][1], cerberus, "Hespori, not Cerberus");

  viewArea(player, MISTHALIN);
  assert.equal(hooks[`button:${ECHO_BUTTON}`]({ player }), false, "no Echo boss in Misthalin");
  assert.equal(located().length, 2);

  // Without View Areas having opened the interface: nothing.
  const stranger = character("echostranger", "league");
  assert.equal(hooks[`button:${ECHO_BUTTON}`]({ player: stranger }), false);
  assert.equal(stranger.sent.mapToggles, 0);
});

test("a new character's world map does not shade its starting area", (t) => {
  const before = worldLeague;
  worldLeague = 6;
  t.after(() => { worldLeague = before; });
  const p = character("new-pacts-map");
  const rects = p.sent.content.at(-1).find((entry) => entry.key === "leagueLockedAreas").rows;
  const Regions = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");
  assert.deepEqual(rects, Regions.lockedRects(6, p), "the last payload is the one with the defaults granted");
});

test("Trailblazer Reloaded's Desert and Fremennik expand Secrets of the North's prerequisites, Fremennik has no Isles or Olaf's, Kandarin spells Black Knights' Fortress (Wiki, Areas)", () => {
  const quests = require("../plugins/modes/data/league-areas.json").leagues["4"].quests;
  assert.ok(quests["6"].includes("Hazeel Cult") && quests["6"].includes("Swan Song"), "Desert");
  assert.ok(quests["8"].includes("Hazeel Cult") && !quests["8"].includes("Olaf's Quest") && !quests["8"].includes("The Fremennik Isles"), "Fremennik");
  assert.ok(!quests["6"].includes("Desert Treasure I") || quests["6"].indexOf("Desert Treasure I") < quests["6"].indexOf("Secrets of the North"), "Desert Treasure I only as the area's own list has it");
  assert.ok(quests["4"].includes("Black Knights' Fortress"), "Kandarin");
});

test("Waystones spawn only in Demonic Pacts and their second Channel option views that area", (t) => {
  const startup = hooks.onServerStartup;
  const placed = [];
  t.mock.method(core.RegionManager, "loadMapFiles", () => {});
  t.mock.method(core.ObjectManager, "register", (object) => placed.push(object));
  const oldLeague = worldLeague;
  t.after(() => { worldLeague = oldLeague; });
  worldLeague = 5;
  startup({});
  const id = core.CacheDefinitions.getLocId("league_6_yama_waystone_varlamore");
  assert.ok(!placed.some(object => object.getId() === id));
  placed.length = 0;
  worldLeague = 6;
  startup({});
  const roots = core.CacheDefinitions.getLocId("league_6_yama_roots_corner");
  assert.equal(placed.filter(object => object.getId() === roots).length, 40);
  // Five as recorded (RSProx rev 237), five at the Wiki's pins (Waystone (Demonic Pacts League)).
  const tiles = { varlamore: [1664, 3138], karamja: [2777, 3175], tirannwn: [3265, 6067], kandarin: [2682, 3307], morytania: [3494, 3493],
    asgarnia: [2968, 3385], fremennik: [2661, 3659], desert: [3290, 3183], wilderness: [3148, 3630], kourend: [1643, 3673] };
  const stone = (area) => placed.find((loc) => loc.getId() === core.CacheDefinitions.getLocId(`league_6_yama_waystone_${area}`));
  for (const [area, tile] of Object.entries(tiles)) assert.deepEqual([stone(area)?.getLocation().getX(), stone(area)?.getLocation().getY()], tile, area);
  const object = placed.find(object => object.getId() === id);
  assert.equal(object.getType(), 10);
  assert.equal(object.getFace(), 1);
  assert.deepEqual([object.getLocation().getX(), object.getLocation().getY(), object.getLocation().getZ()], [1664, 3138, 0]);
  const player = character("waystone");
  const options = objectOptions.get("Waystone");
  const firstOpen = player.sent.scripts.length;
  assert.equal(options.Channel({ player, object }), true);
  assert.ok(player.sent.subs.some(([kind, group]) => kind === "main" && group === AREAS));
  assert.ok(!player.sent.scripts.slice(firstOpen).some(([id]) => id === 3668), "the first option opens the general view");
  assert.equal(options["Channel (Varlamore)"]({ player, object }), true);
  assert.equal(player.sent.varbits.get(LAST_VIEWED), VARLAMORE);
  assert.equal(player.sent.scripts.at(-1)[1][0], VARLAMORE);
  const karamja = placed.find((loc) => loc.getId() === core.CacheDefinitions.getLocId("league_6_yama_waystone_karamja"));
  assert.equal(options["Channel (Karamja)"]({ player, object: karamja }), true);
  assert.equal(player.sent.varbits.get(LAST_VIEWED), KARAMJA);
  assert.equal(player.sent.scripts.at(-1)[1][0], KARAMJA);
  for (const [area, name, viewed] of [["asgarnia", "Asgarnia", 3], ["fremennik", "Fremennik", 8], ["desert", "Kharidian Desert", 6], ["wilderness", "Wilderness", 11], ["kourend", "Great Kourend", 20]]) {
    assert.equal(options[`Channel (${name})`]({ player, object: stone(area) }), true, name);
    assert.equal(player.sent.varbits.get(LAST_VIEWED), viewed, name);
  }
});

test("the area teleport never lands on a blocked tile: not in a Waystone, not on the map's own walls", (t) => {
  if (core.RegionManager.regions.size === 0) core.RegionManager.init();
  const Areas = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
  const Teleport = require("../plugins/modes/leagueareas/Teleport.LeagueAreaUnlocks");
  const oldLeague = worldLeague;
  t.after(() => { worldLeague = oldLeague; });
  worldLeague = 6;
  hooks.onServerStartup({});
  const spread = Areas.data.interface.teleportSpread;
  for (const id of [KARAMJA, ASGARNIA, KANDARIN, MORYTANIA, DESERT, TIRANNWN, FREMENNIK, WILDERNESS, KOUREND, VARLAMORE]) {
    const area = Areas.area(id);
    const { x, y, z } = area.teleport;
    const landed = new Set();
    // 500 casts over 25 tiles: a tile that can be picked is missed with a chance of about 1 in 10^9.
    for (let cast = 0; cast < 500; cast++) {
      const to = Teleport.destination(area);
      assert.ok(Math.abs(to.getX() - x) <= spread && Math.abs(to.getY() - y) <= spread && to.getZ() === z, area.name);
      assert.ok(!core.RegionManager.blocked(to, null), `${area.name}: ${to.getX()},${to.getY()} is blocked`);
      landed.add(`${to.getX()},${to.getY()}`);
    }
    assert.ok(landed.size > 1, `${area.name} keeps its spread`);
  }
});

test("a Demonic Pacts Paddewwa cast in the desert completes the task without moving (Wiki, League changes)", () => {
  const previous = worldLeague;
  try {
    worldLeague = 6;
    const player = character("paddewwa");
    player.setAttribute("league:areas", [KARAMJA, 6]);
    const cast = (x, y, name = "paddewwa teleport") => {
      player.setLocation(at(x, y));
      const from = emitted.length;
      const attempt = query("spell:teleport-cast", { player, name, destination: at(3097, 9880), handled: false });
      return [attempt.handled, emitted.slice(from).filter(([event]) => event === "league:complete-task").map(([, payload]) => payload.id)];
    };
    assert.deepEqual(cast(3355, 2965), [true, ["cast-paddewwa-teleport"]]);
    assert.deepEqual(cast(2662, 3305), [false, []], "outside the desert");
    assert.deepEqual(cast(3355, 2965, "lumbridge teleport"), [false, []]);
  } finally {
    worldLeague = previous;
  }
});

test("a teleport cast without runes is refused in one line", () => {
  const player = character("norunes", "main");
  const from = player.sent.messages.length;
  assert.equal(core.SpellTeleports.handleSelf(player, "Varrock Teleport"), true);
  assert.equal(player.sent.messages.length, from + 1, player.sent.messages.slice(from).join(" | "));
});
