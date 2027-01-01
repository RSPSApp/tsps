// Run after `yarn build`: node --test tests/konar-areas.test.cjs
//
// Konar's tasks count where she sends the player. Where the monsters of each area stand is the Wiki's (each monster's page,
// "Locations"; which area allows which monster and boss: Konar quo Maten, revision 15438962). Real engine: every plugin loaded,
// a real player, the monster of the server's own spawn list on its own tile, and its death with that player's damage on it.
// The Grotesque Guardians' roof is in grotesque-guardians-combat-achievements.test.cjs, which plays the fight.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, after, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const Data = require("../plugins/skills/slayer/Data.Slayer");
const State = require("../plugins/skills/slayer/State.Slayer");
const Tasks = require("../plugins/skills/slayer/Tasks.Slayer");

const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const AMOXLIATL = require("../plugins/bosses/data/amoxliatl.json");
const Scoreboard = require("../plugins/bosses/amoxliatl/Scoreboard.Amoxliatl");

const KONAR = 8;
const COUNT = 20;
/**
 * [task, slayer_area id, monsters' name, [minX, minY, maxX, maxY] of their tiles, how many of the server's spawns stand there].
 * The Wiki draws some dungeons (Jormungand's Prison, the Lizardman Caves, Taverley's upper level) on maps of its own; the tiles are the game's.
 */
const PLACES = [
  ["Abyssal Demons", 38, "Abyssal demon", [3016, 4874, 3061, 4917], 13],
  ["Dagannoth", 43, "Dagannoth", [2368, 10368, 2496, 10495], 62],
  ["Dagannoth", 15, "Dagannoth Rex", [2880, 4352, 2943, 4479], 2],
  ["Dagannoth", 15, "Dagannoth Prime", [2880, 4352, 2943, 4479], 2],
  ["Dagannoth", 15, "Dagannoth Supreme", [2880, 4352, 2943, 4479], 2],
  ["Lizardmen", 40, "Lizardman", [1331, 3683, 1390, 3722], 24],
  ["Lizardmen", 40, "Lizardman brute", [1346, 3697, 1393, 3723], 14],
  ["Lizardmen", 18, "Lizardman", [1307, 3538, 1321, 3555], 4],
  ["Lizardmen", 18, "Lizardman brute", [1306, 3541, 1342, 3562], 5],
  ["Lizardmen", 18, "Lizardman shaman", [1286, 9945, 1330, 9970], 8],
  ["Lizardmen", 39, "Lizardman", [1280, 3599, 1314, 3633], 7],
  ["Lizardmen", 39, "Lizardman brute", [1280, 3583, 1325, 3632], 8],
  ["Lizardmen", 17, "Lizardman", [1285, 3664, 1325, 3682], 6],
  ["Lizardmen", 17, "Lizardman brute", [1282, 3661, 1333, 3688], 7],
  ["Lizardmen", 17, "Lizardman shaman", [1290, 10094, 1331, 10098], 6],
  ["Vampyres", 44, "Vyrewatch", [3614, 3340, 3657, 3393], 8],
  ["Vampyres", 44, "Vyrewatch Sentinel", [3592, 3324, 3648, 3389], 19],
  ["Vampyres", 55, "Venator", [2499, 7728, 2599, 7775], 19],
  ["Blue Dragons", 51, "Blue dragon", [1575, 9605, 1610, 9617], 7],
  ["Black Dragons", 6, "Black dragon", [2774, 9803, 2835, 9841], 14],
  ["Trolls", 24, "Mountain troll", [1219, 3488, 1246, 3521], 14],
  ["Trolls", 23, "Mountain troll", [2769, 10131, 2788, 10149], 7],
  ["Trolls", 25, "Ice troll runt", [2378, 10215, 2420, 10259], 7],
  ["Trolls", 25, "Ice troll female", [2401, 10217, 2419, 10282], 5],
  ["Trolls", 25, "Frenzied ice troll female", [2381, 10272, 2420, 10285], 7],
  ["Bloodveld", 2, "Bloodveld", [2380, 9760, 2500, 9840], 12],
  ["Bloodveld", 9, "Bloodveld", [3400, 9920, 3450, 9980], 12],
  ["Kalphites", 12, "Kalphite Guardian", [3264, 9470, 3340, 9560], 5],
];
/** Outside the area of the task: [task, slayer_area id, monsters' name, their tiles, the place]. */
const ELSEWHERE = [
  ["Lizardmen", 40, "Lizardman", [1369, 3496, 1399, 3582], "Shayziens' Wall isn't the Battlefront"],
  ["Lizardmen", 18, "Lizardman", [1280, 3599, 1314, 3633], "Kebos Swamp isn't the Lizardman Settlement"],
  ["Lizardmen", 39, "Lizardman", [1307, 3538, 1321, 3555], "the Lizardman Settlement isn't Kebos Swamp"],
  ["Trolls", 23, "Ice Troll", [2770, 10198, 2801, 10233], "the Trollweiss Dungeon isn't Keldagrim"],
  ["Vampyres", 44, "Vyrewatch", [3589, 3169, 3645, 3315], "Meiyerditch isn't Darkmeyer"],
];

let core;
let api;
let own;
before(async () => {
  ({ core, api } = await world.start());
  // Amoxliatl's kills go on a scoreboard: not on the one of the developer's own world.
  own = fs.mkdtempSync(path.join(os.tmpdir(), "konar-areas-"));
  Scoreboard._useFile(path.join(own, "scoreboard.json"));
});
after(async () => {
  await world.stop();
  fs.rmSync(own, { recursive: true, force: true });
});

const nameOf = (id) => core.CacheDefinitions.getNpc(id)?.name;
const area = (id) => [...Data.get().areas.values()].find((entry) => entry.id === id);
const taskOf = (name) => {
  const entry = Data.get().masters.get(KONAR).tasks.find((each) => each.task.displayName === name);
  assert.ok(entry, `Konar gives ${name}`);
  return entry;
};
/** The server's spawns of the task's monsters with this name inside the tiles. */
const spawnsIn = (task, name, [minX, minY, maxX, maxY]) => require("../data/definitions/npc-spawns.json")
  .filter((spawn) => spawn.x >= minX && spawn.x <= maxX && spawn.y >= minY && spawn.y <= maxY
    && nameOf(spawn.id) === name && Data.npcCountsFor(task.id, spawn.id, name));

/** Clicks the loc nearby by its option, as the player's client does. */
function clickNear(player, id, option) {
  const at = player.getLocation();
  for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) {
    const tile = at.transform(dx, dy);
    if (!core.MapObjects.get(id, tile, null)) continue;
    const op = core.ObjectDefinition.forPlayer(id, player).getInteractions().indexOf(option) + 1;
    assert.ok(op > 0, `${id} has ${option}`);
    return new ObjectActionPacketListener().executeAction(player, id, tile.getX(), tile.getY(), op);
  }
  assert.fail(`no ${id} nearby`);
}

/** Konar sends the player to `areaId` for `taskName`. */
function assign(player, taskName, areaId) {
  const { task, areaRows } = taskOf(taskName);
  assert.ok(areaRows.some((row) => Data.get().areas.get(row).id === areaId), `Konar sends ${taskName} to ${area(areaId).name}`);
  State.update(player, { slayer_master: KONAR }, { slayer_count_original: COUNT, slayer_count: COUNT, slayer_target: task.id, slayer_area: areaId });
  assert.equal(Tasks.current(player).area.id, areaId);
}

/** The monster dies with all its hitpoints dealt by the player; whether their task counted it. */
function diesTo(player, npc) {
  npc.getCombat().addDamage(player, npc.getHitpoints());
  npc.setHitpoints(0);
  assert.ok(world.until(() => !npc.isRegistered(), 60), `${nameOf(npc.getId())} died`);
  return State.varp(player, "slayer_count") === COUNT - 1;
}

/** Puts the monster on its tile beside a player whom Konar sent to `areaId`, and lets it die to them; whether the task counted it. */
function killCounts(t, taskName, areaId, id, at) {
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  const player = world.player(t, at);
  assign(player, taskName, areaId);
  const npc = api.spawnNpc({ id, x: at[0], y: at[1], z: at[2] ?? 0, wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  world.tick(2);
  return diesTo(player, npc);
}

for (const [taskName, areaId, name, tiles, amount] of PLACES) {
  test(`${taskName}, area ${areaId}: every ${name} at ${tiles.join(",")} counts`, (t) => {
    const { task } = taskOf(taskName);
    const spawns = spawnsIn(task, name, tiles);
    assert.equal(spawns.length, amount, "the server's spawns there");
    const outside = spawns.filter((spawn) => !Data.inArea(area(areaId), new core.Location(spawn.x, spawn.y, spawn.level ?? 0)));
    assert.deepEqual(outside.map((spawn) => [spawn.x, spawn.y]), [], `outside ${area(areaId).name}`);
    // The one furthest from the first: the far edge of the place.
    const far = spawns.reduce((a, b) => (Math.hypot(b.x - spawns[0].x, b.y - spawns[0].y) > Math.hypot(a.x - spawns[0].x, a.y - spawns[0].y) ? b : a));
    assert.equal(killCounts(t, taskName, areaId, far.id, [far.x, far.y, far.level ?? 0]), true, `a kill at ${far.x},${far.y}`);
  });
}

for (const [taskName, areaId, name, tiles, what] of ELSEWHERE) {
  test(what, (t) => {
    const spawns = spawnsIn(taskOf(taskName).task, name, tiles);
    assert.ok(spawns.length > 0);
    const inside = spawns.filter((spawn) => Data.inArea(area(areaId), new core.Location(spawn.x, spawn.y, spawn.level ?? 0)));
    assert.deepEqual(inside.map((spawn) => [spawn.x, spawn.y]), []);
    assert.equal(killCounts(t, taskName, areaId, spawns[0].id, [spawns[0].x, spawns[0].y, spawns[0].level ?? 0]), false);
  });
}

test("no monster stands in both Molch and the Battlefront", () => {
  const { task } = taskOf("Lizardmen");
  const both = spawnsIn(task, "Lizardman", [1280, 3640, 1410, 3750]).concat(spawnsIn(task, "Lizardman brute", [1280, 3640, 1410, 3750]))
    .filter((spawn) => [17, 40].every((id) => Data.inArea(area(id), new core.Location(spawn.x, spawn.y, 0))));
  assert.deepEqual(both, []);
});

/** A player on Konar's task who has gone through the door, and the Amoxliatl who rises for them. */
function meetAmoxliatl(t) {
  const { door } = AMOXLIATL;
  core.RegionManager.loadMapFiles(door.outside[0], door.outside[1], true);
  const player = world.player(t, door.outside);
  assign(player, "Lesser Nagua", 51);
  player.getPacketSender().sendVarbit(11117, 76); // The Heart of Darkness is done: the door isn't frozen
  clickNear(player, door.id, "Pass-through");
  let boss = null;
  assert.ok(world.until(() => { player.getLocalNpcs().forEach((npc) => { if (npc?.getId() === AMOXLIATL.npcs.boss) boss = npc; }); return boss; }, 60), "she rises");
  return { player, boss };
}

test("Amoxliatl, met through the door of her chamber, counts for lesser nagua in Tapoyauik, and Neypotzli's don't", (t) => {
  const { player, boss } = meetAmoxliatl(t);
  assert.equal(Data.inArea(area(51), boss.getLocation()), false, "her chamber is a copy that stands elsewhere");
  // Another player's Amoxliatl isn't this player's.
  const other = world.player(t, AMOXLIATL.door.outside);
  assign(other, "Lesser Nagua", 51);
  assert.equal(Tasks.countsFor(Tasks.current(other), boss, other), false);
  assert.equal(diesTo(player, boss), true);
  assert.equal(State.varp(other, "slayer_count"), COUNT);

  const sulphur = require("../data/definitions/npc-spawns.json").find((each) => nameOf(each.id) === "Sulphur Nagua");
  assert.equal(killCounts(t, "Lesser Nagua", 51, sulphur.id, [sulphur.x, sulphur.y, sulphur.level ?? 0]), false);
});

for (const ticks of [0, 1]) {
  test(`Amoxliatl still counts for a player who teleports out ${ticks} ticks after the last hit`, (t) => {
    const { player, boss } = meetAmoxliatl(t);
    const xp = () => player.getSkillManager().getExperience(core.Skill.SLAYER);
    const before = xp();
    boss.getCombat().addDamage(player, boss.getHitpoints());
    boss.setHitpoints(0);
    world.tick(ticks);
    assert.equal(State.varp(player, "slayer_count"), COUNT, "the kill isn't credited yet");
    player.moveTo(new core.Location(3222, 3218, 0));
    assert.ok(world.until(() => State.varp(player, "slayer_count") === COUNT - 1, 12), "the task counts her");
    assert.ok(xp() > before, "with its Slayer experience");
  });
}
