// Run after `yarn build`: node --test tests/task-only-slayer-rooms.test.cjs
//
// The rooms kept for Slayer tasks (docs/task-only-slayer-rooms.md): their ways in and out, which had no code, and the
// guards who stop a player without the task, which none of them had. Real Player, PlayerSession and ClientConnection,
// every plugin, the cache map and the world's own NPC spawns; the locs are clicked with object_option packets and the
// monsters attacked with npc_option ones. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const Slayer = {
  data: require("../plugins/skills/slayer/Data.Slayer"),
  state: require("../plugins/skills/slayer/State.Slayer"),
};
const { ROOMS, GUARDS } = require("../plugins/areas/TaskOnlySlayerRooms.plugin")._test;
const SPAWNS = require("../data/definitions/npc-spawns.json");

/** Each door: the loc, its tile, where it is used from and where it leads; then the way back. */
const DOORS = {
  "the kurask steps": [[29993, [2703, 9990], [2703, 9991, 0], [2703, 9989, 0]], [29993, [2703, 9990], [2703, 9989, 0], [2703, 9991, 0]]],
  "the wyvern steps": [[8729, [3060, 9556], [3060, 9555, 0], [3060, 9557, 0]], [8729, [3060, 9556], [3060, 9557, 0], [3060, 9555, 0]]],
  "the metal dragons' crevice": [[30198, [2696, 9436], [2697, 9436, 0], [2684, 9436, 0]], [30198, [2685, 9436], [2684, 9436, 0], [2697, 9436, 0]]],
};
/** Room, guard, one of its monsters and how many it holds, the task that covers it, one outside it, and Konar's area for it (slayer-areas.json). */
const KEPT = [
  ["Kurask task room", "jelly", "Kurask", 9, "Kurask", [2701, 9996], 26],
  ["Skeletal Wyvern task cave", "steve", "Skeletal Wyvern", 14, "Skeletal Wyverns", [3063, 9554], 33],
  ["Metal dragon task room", "hieve", "Steel dragon", 9, "Steel Dragons", [2702, 9447], 5],
];
const inside = (room, n) => n.level === 0 && room.tiles.some(([x1, x2, y1, y2]) => n.x >= x1 && n.x <= x2 && n.y >= y1 && n.y <= y2);
const keptOrNear = (n) => n.level === 0 && ROOMS.some((room) => room.monsters.includes(n.name) && room.tiles.some(([x1, , y1]) => Math.abs(n.x - x1) < 130 && Math.abs(n.y - y1) < 130));
let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [...Object.values(DOORS).flat().flatMap(([, , from, to]) => [from, to]), ...ROOMS.flatMap((r) => r.tiles).flatMap(([x1, x2, y1, y2]) => [[x1, y1], [x2, y2], [x1, y2], [x2, y1]]), [3056, 9562], ...SPAWNS.filter(keptOrNear).map((n) => [n.x, n.y])]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("taskroom" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, messages };
}

function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getCombat().preMovementProcess();
  f.player.getMovementQueue().process();
  f.player.getCombat().postMovementProcess();
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const xyz = (player) => { const p = player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
async function click(f, id, [x, y]) {
  ticks(f, 2);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  ticks(f, 10);
}
const task = (name) => [...Slayer.data.get().taskById.values()].find((entry) => [entry.name, entry.displayName].some((n) => n?.toLowerCase() === name.toLowerCase()));
/** What ::slayertask sets. */
function assign(player, name, area = 0) {
  assert.ok(task(name), `a task named ${name}`);
  Slayer.state.update(player, { slayer_master: 6, slayer_target_bossid: 0 },
    { slayer_count: 50, slayer_count_original: 50, slayer_target: task(name).id, slayer_area: area });
}

for (const [what, ways] of Object.entries(DOORS)) {
  test(`${what} lead both ways`, async (t) => {
    const f = actor(t, ways[0][2]);
    for (const [id, tile, from, to] of ways) {
      assert.deepEqual(xyz(f.player), from);
      await click(f, id, tile);
      assert.deepEqual(xyz(f.player), to);
    }
  });
}

for (const [what, ways] of Object.entries(DOORS)) {
  test(`${what}: another click or a walk on the way across changes nothing`, async (t) => {
    for (const [id, [x, y], from, to] of ways) {
      const again = { type: "object_option", id, x, y, clickType: 1 };
      const walk = { type: "move", worldX: from[0], worldY: from[1] + Math.sign(from[1] - to[1]), modifierFlags: 0 };
      for (const [sameTick, midway] of [[[again], []], [[], [again]], [[again], [again]], [[], [walk]]]) {
        const f = actor(t, from);
        ticks(f, 2);
        await f.connection.dispatch([again, ...sameTick]);
        ticks(f, 1);
        assert.deepEqual([xyz(f.player), f.player.getMovementQueue().isMovementBlocked()], [from, true], "on the way");
        await f.connection.dispatch(midway);
        ticks(f, 10);
        assert.deepEqual([xyz(f.player), f.player.getMovementQueue().isMovementBlocked()], [to, false]);
      }
    }
  });
}

test("each room's rectangles hold its whole floor and none of the caves around it", () => {
  const { canMove } = core.RegionManager;
  const reach = ([x, y]) => {
    const seen = new Set([`${x},${y}`]);
    for (const at of seen) {
      const [a, b] = at.split(",").map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (canMove.call(core.RegionManager, a, b, a + dx, b + dy, 0, 1, 1, null)) seen.add(`${a + dx},${b + dy}`);
    }
    return [...seen].map((at) => at.split(",").map(Number));
  };
  // From a tile in each room; and from the tiles outside its ways in, and north of the icy cavern (loc-teleports.json, 10595).
  const floors = [[[2703, 9989], [[2703, 9991]]], [[3060, 9557], [[3060, 9555], [3056, 9562]]], [[2684, 9436], [[2697, 9436]]]];
  ROOMS.forEach((room, i) => {
    const [floor, others] = floors[i];
    const outside = ([x, y]) => !inside(room, { x, y, level: 0 });
    assert.deepEqual(reach(floor).filter(outside), [], `${room.name}: every tile of the floor`);
    for (const other of others) assert.deepEqual(reach(other).filter((at) => !outside(at)), [], `${room.name}: nothing reached from ${other}`);
  });
});

/** Each room's monster, spawned a few tiles from the player and attacked with the client's packet. */
async function attack(t, f, spawn) {
  const id = SPAWNS.find((n) => n.name === spawn.name && n.x === spawn.x && n.y === spawn.y).id;
  const npc = core.NPC.create(id, new core.Location(spawn.x, spawn.y, 0));
  npc.setScriptedMovement(true);
  assert.equal(core.World.getNpcs().add(npc), true);
  npc.needsPlacement = false;
  t.after(() => core.World.getNpcs().removes?.(npc) ?? core.World.getNpcs().remove(npc));
  AreaManager.process(npc);
  AreaManager.process(f.player);
  ticks(f, 1);
  const definition = npc.getCurrentDefinition(f.player);
  const op = definition.getActions().findIndex((action) => action === "Attack") + 1;
  assert.ok(op > 0, `${spawn.name} can be attacked`);
  f.messages.length = 0;
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: op }]);
  ticks(f, 3);
  return npc;
}

for (const [roomName, guardKey, name, count, taskName, open, konarArea] of KEPT) {
  const room = ROOMS.find((entry) => entry.name === roomName);
  const guard = GUARDS[guardKey];
  const refusal = `${guard.name} wants you to stick to your Slayer assignments.`;
  const spawns = SPAWNS.filter((n) => n.name === name && inside(room, n));
  /** A free tile beside the monster, so nothing depends on walking there. */
  const beside = (n) => {
    for (const [dx, dy] of [[-1, 0], [0, -1], [-1, 1], [1, -1], [-2, 0], [0, -2], [5, 0], [0, 5]]) {
      const tile = [n.x + dx, n.y + dy, 0];
      if (!core.RegionManager.blocked(new core.Location(...tile), null)) return tile;
    }
    throw new Error(`no free tile beside ${n.x},${n.y}`);
  };
  function fighter(t, spawn) {
    const f = actor(t, beside(spawn));
    f.lines = [];
    const manager = f.player.getDialogueManager();
    const start = manager.startDialogues.bind(manager);
    manager.startDialogues = (chain) => { f.lines.push(...[...chain.getDialogues().values()].map((d) => [d.getNpcId?.(), d.getText?.()])); return start(chain); };
    const skills = f.player.getSkillManager();
    for (const skill of core.Skill.values()) {
      skills.setExperiences(skill, core.SkillManager.getExperienceForLevel(99), false);
      skills.setMaxLevel(skill, 99);
      skills.setCurrentLevels(skill, 99);
    }
    return f;
  }

  test(`${guard.name} keeps the ${name}s for players on the task`, async (t) => {
    assert.equal(spawns.length, count, "the monsters the world spawns in the room");
    const guarded = SPAWNS.find((n) => n.id === guard.id && inside(room, n));
    assert.ok(guarded, "the guard stands in the room");

    const off = fighter(t, spawns[0]);
    const spared = await attack(t, off, spawns[0]);
    assert.deepEqual(off.messages, [refusal]);
    assert.deepEqual(off.lines, [[guard.id, guard.line]]);
    assert.equal(spared.getHitpoints(), spared.getDefinition().getHitpoints(), "unhurt");
    assert.equal(core.CombatFactory.canAttackByPolicy(off.player, spared) === core.CanAttackResponse.CAN_ATTACK, false);

    const wrong = fighter(t, spawns[0]);
    assign(wrong.player, "Cows");
    await attack(t, wrong, spawns[0]);
    assert.ok(wrong.messages.includes(refusal), "another task is no permission");

    const on = fighter(t, spawns[0]);
    assign(on.player, taskName);
    const target = await attack(t, on, spawns[0]);
    assert.equal(on.messages.includes(refusal), false);
    assert.equal(core.CombatFactory.canAttackByPolicy(on.player, target), core.CanAttackResponse.CAN_ATTACK);
  });

  test(`${guard.name} lets Konar's task at every ${name} of the room`, (t) => {
    const f = fighter(t, spawns[0]);
    assign(f.player, taskName, konarArea);
    for (const spawn of spawns) {
      const npc = core.NPC.create(spawn.id, new core.Location(spawn.x, spawn.y, 0));
      AreaManager.process(npc);
      assert.equal(npc.getArea()?.refusesOffTask(f.player, npc), false, `${spawn.x},${spawn.y}`);
    }
  });

  test(`the ${name}s outside ${guard.name}'s room need no task`, async (t) => {
    const spawn = SPAWNS.find((n) => n.name === name && n.x === open[0] && n.y === open[1]);
    const f = fighter(t, spawn);
    const target = await attack(t, f, spawn);
    assert.equal(f.messages.includes(refusal), false);
    assert.equal(core.CombatFactory.canAttackByPolicy(f.player, target), core.CanAttackResponse.CAN_ATTACK);
  });
}

test("Pieve speaks for the wyverns after Monkey Madness II", async (t) => {
  const f = actor(t, [3060, 9557, 0]);
  const wyverns = ROOMS.find((room) => room.name === "Skeletal Wyvern task cave");
  assert.equal(wyverns.guard(f.player), GUARDS.steve);
  quest("monkey_madness_ii").setStage(f.player, quest("monkey_madness_ii").completionValue);
  assert.equal(wyverns.guard(f.player), GUARDS.pieve);
});
