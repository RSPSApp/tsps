// Run after the server build: node --test tests/league-kill-spawns.test.cjs
// Every kill task with a league area or a place (Leagues II, IV, V and VI) against the NPCs the world really spawns:
// a name the trigger accepts must stand inside the area, and killing that NPC where it stands completes the task on
// the count, not before, and only inside the area. league-trigger-harness.test.cjs makes an NPC by the trigger's own
// name on any tile of the area, so it cannot see a name, or a map square, that no spawn matches.
// Leagues III is left out: its characters have no areas of their own.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameConstants } = require("../dist/game/GameConstants");

const SPAWNS = require("../data/definitions/npc-spawns.json");
const CATALOG = require("../plugins/modes/data/league-tasks.json");
const OVERLAY = require("../plugins/modes/data/league-task-triggers.json");
const LEAGUES = [2, 4, 5, 6];
const KILL_KINDS = new Set(["kill", "kill-each", "kill-any-one"]);
const KILLS = "league:task-kills";
/** Death's Office: open ground, in no area and no place. */
const OPEN_GROUND = [3176, 5727, 0];

/** NPCs their own plugin puts into the world, not npc-spawns.json: a tile each fights on. */
const PLUGIN_SPAWNED = {
  "vorkath": [2272, 4065, 0], // plugins/bosses/vorkath: the crater
  "animated rune armour": [2851, 3537, 0], // plugins/areas/warriors-guild: beside the magical animators
  "spinner": [2656, 2592, 0], // plugins/minigames/PestControl.plugin.js: the Void Knight's island
  "amoxliatl": [1365, 4512, 0], // plugins/bosses/data/amoxliatl.json: her arena
  "the hueycoatl": [1502, 3281, 0], // plugins/bosses/data/hueycoatl.json: the tail
};

let core;
let next = 1900;
let spawnsByName;

const nameOf = (id) => String(core.NpcDefinition.forId(id)?.getName?.() ?? "").toLowerCase();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  spawnsByName = new Map();
  for (const spawn of SPAWNS) {
    const name = nameOf(spawn.id);
    if (!spawnsByName.has(name)) spawnsByName.set(name, []);
    spawnsByName.get(name).push(spawn);
  }
});
after(() => PM.emitServerShutdown({}));

/** A league character that has unlocked every area. */
function character(t, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`kills${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(...OPEN_GROUND));
  player.needsPlacement = false;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.setAttribute("league:areas", Array.from({ length: 30 }, (_, index) => index));
  player.setAttribute("league:type", type);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return player;
}

function killAt(player, id, [x, y, z]) {
  player.moveTo(new core.Location(x, y, z));
  player.needsPlacement = false;
  const npc = new NPC(id, new core.Location(x, y, z));
  npc.getCombat().addDamage(player, 1);
  const death = new NPCDeathTask(npc);
  death.execute();
  death.execute();
}

const isDone = (player, taskId) => {
  const query = { player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  return query.ids.includes(taskId);
};

/** The league's tasks with the trigger in force, those of a kill in an area or a place. */
const areaKills = (type) => CATALOG.leagues[type].tasks
  .map((task) => ({ id: task.id, trigger: OVERLAY[type]?.[task.id] ?? task.trigger }))
  .filter(({ trigger }) => KILL_KINDS.has(trigger?.kind) && (trigger.area !== undefined || trigger.place !== undefined));
const accepted = ({ npcs, npc }) => (Array.isArray(npcs) ? npcs : npcs ? Object.keys(npcs) : [npc]);

function isInside(type, trigger, x, y) {
  if (trigger.place !== undefined && !CATALOG.places[trigger.place].rects.some(([minX, minY, maxX, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY)) return false;
  if (trigger.area === undefined) return true;
  const query = { x, y, league: type, area: null };
  PM.emitCustomEvent("league:area-at", query);
  return query.area === trigger.area;
}

/** Where the accepted name (or id) stands: its spawn rows, else the tile its plugin fights it on. */
function sitesOf(npc) {
  const rows = typeof npc === "number" ? SPAWNS.filter((spawn) => spawn.id === npc) : spawnsByName.get(npc.toLowerCase()) ?? [];
  if (rows.length) return rows.map(({ id, x, y, level }) => ({ id, at: [x, y, level ?? 0] }));
  const at = PLUGIN_SPAWNED[String(npc).toLowerCase()];
  if (!at) return [];
  return [{ id: [...Array(20000).keys()].find((id) => nameOf(id) === npc.toLowerCase()), at }];
}

for (const type of LEAGUES) {
  test(`league ${type}: every kill task of an area or place completes on NPCs where the world spawns them`, (t) => {
    const player = character(t, type);
    const failures = [];
    let driven = 0;
    for (const { id: taskId, trigger } of areaKills(type)) {
      let found = 0;
      for (const npc of accepted(trigger)) {
        const sites = sitesOf(npc);
        // A name that spawns nowhere is another form of one that does; one that spawns only elsewhere is a gap.
        if (!sites.length) continue;
        const site = sites.find(({ at }) => isInside(type, trigger, at[0], at[1]));
        if (!site) { failures.push(`${taskId}: ${npc} spawns only outside, at ${sites[0].at}`); continue; }
        found++;
        // Counts per NPC, a killing blow's condition and a report-only kill have their own tests.
        if (trigger.kind !== "kill" || Object.keys(trigger).some((key) => !["kind", "npcs", "npc", "count", "area", "place"].includes(key))) continue;
        const count = Number(trigger.count) || 1;
        const reset = (kills) => { player.setAttribute("league:tasks", {}); player.setAttribute(KILLS, kills > 0 ? { [taskId]: kills } : {}); };
        reset(count - 1);
        killAt(player, site.id, OPEN_GROUND);
        if (isDone(player, taskId)) failures.push(`${taskId}: ${npc} counts outside`);
        if (count > 1) {
          reset(count - 2);
          killAt(player, site.id, site.at);
          if (isDone(player, taskId)) failures.push(`${taskId}: ${npc} completes one short`);
        }
        reset(count - 1);
        killAt(player, site.id, site.at);
        if (!isDone(player, taskId)) failures.push(`${taskId}: ${npc} (${site.id}) at ${site.at} does not complete it`);
        driven++;
      }
      if (!found) failures.push(`${taskId}: none of ${JSON.stringify(accepted(trigger))} stands in its area or place`);
    }
    assert.deepEqual(failures, []);
    assert.ok(driven > 30, `${driven} kills driven`);
  });
}

test("trolls, bloodvelds and nechryaels of the area count as the recorded kills did, a tortoise only with its riders", (t) => {
  const kills = [
    // [task, NPC, its tile, counts]. The first five as recorded in Leagues V and VI: 227/00090, 227/910763, 227/910326, 237/01149 and 227/910763.
    ["defeat-a-troll-in-the-fremennik-province", 939, [2784, 10136, 0], true],
    ["defeat-a-troll-in-the-fremennik-province", 5830, [2366, 3830, 0], true],
    ["defeat-a-troll-in-asgarnia", 940, [2849, 3671, 0], true],
    ["defeat-a-bloodveld-in-tirannwn", 7276, [3247, 12421, 0], true],
    ["defeat-a-nechryael-in-tirannwn", 7278, [3221, 12423, 0], true],
    // A troll task takes only its own area's trolls.
    ["defeat-a-troll-in-asgarnia", 939, [2784, 10136, 0], false],
    ["defeat-a-troll-in-the-fremennik-province", 940, [2849, 3671, 0], false],
    ["defeat-a-tortoise-with-riders-in-kandarin", 6076, [2410, 3528, 0], true],
    ["defeat-a-tortoise-with-riders-in-kandarin", 6075, [2416, 3527, 0], false],
  ];
  for (const type of LEAGUES) {
    const player = character(t, type);
    for (const [taskId, npc, at, counts] of kills) {
      player.setAttribute("league:tasks", {});
      player.setAttribute(KILLS, {});
      killAt(player, npc, at);
      assert.equal(isDone(player, taskId), counts, `league ${type}: ${taskId}, NPC ${npc} at ${at}`);
    }
  }
});
