// Araxxor's eggs and the araxytes from them on a Slayer task: on task whenever she is, and no kill off the count. The
// experience is the recordings' (rsprox 1094 and 1095: 58 an araxyte, the Spiders count left alone; 1179: 65 an egg, on an
// Araxytes task). A real player goes through the tunnel and kills them, with every plugin loaded.
const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
const world = require("./helpers/boss-world.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const Data = require("../plugins/skills/slayer/Data.Slayer");
const State = require("../plugins/skills/slayer/State.Slayer");
const Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
const Shared = require("../plugins/bosses/araxxor/Shared.Araxxor");

const TUNNEL = [54161, 3655, 9814];
const OUTSIDE = [3658, 9816, 0];
const KRYSTILIA = 7;
const KONAR = 8;
const EGGS = Object.values(Shared.EGG_ID);
const HATCHED = Object.values(Shared.MINION_ID);

let core;
let api;
const kills = [];
before(async () => {
  ({ core, api } = await world.start([[3658, 9816]]));
  new NpcDefinitionLoader().load(); // each monster's own Slayer experience, as the server loads it
  api.onCustomEvent("slayer:always-on-task", (request) => { if (request.player?.relic) request.onTask = true; });
  api.onCustomEvent("slayer:task-kill", (event) => kills.push(event));
});
after(world.stop);

const taskNamed = (name) => [...Data.get().taskById.values()].find((task) => task.name?.toLowerCase() === name).id;
const bossNamed = (name) => [...Data.get().bosses].find(([, task]) => task.name?.toLowerCase() === name)[0];

function assign(player, { task, master = 5, boss = 0, count = 20 }) {
  State.update(player, { slayer_master: master, slayer_target_bossid: boss },
    { slayer_count: count, slayer_count_original: count, slayer_target: task, slayer_area: 0 });
}
/** Each task's setting, and whether Araxxor counts for it. */
const TASKS = {
  "Spiders": [{ task: "spiders" }, true],
  "Araxytes": [{ task: "araxytes" }, true],
  "Araxxor, from Konar": [{ boss: "araxxor", master: KONAR }, true],
  "Bats": [{ task: "bats" }, false],
  "Spiders from Krystilia, in the Wilderness only": [{ task: "spiders", master: KRYSTILIA }, false],
};
function assignNamed(player, { task, boss, master }) {
  assign(player, { task: boss ? Data.BOSS_TASK_ID : taskNamed(task), boss: boss ? bossNamed(boss) : 0, master });
}
const left = (player) => State.varp(player, "slayer_count");
const slayerXp = (player) => player.getSkillManager().getExperience(core.Skill.SLAYER);
const onTask = (player, npc) => {
  const request = { player, npc, onTask: false };
  api.emitCustomEvent("slayer:on-task", request);
  return request.onTask;
};

/** Through the tunnel on Spiders, then on `task`; answers with Araxxor once she and her eggs are there. */
function enterLair(t, task = "Spiders") {
  const player = world.player(t, OUTSIDE);
  assignNamed(player, TASKS.Spiders[0]);
  world.wear(player, "NOXIOUS_HALBERD");
  world.tick(2);
  new ObjectActionPacketListener().executeAction(player, ...TUNNEL, 1);
  assert.ok(world.until(() => player.getPrivateArea() && player.getLocation().getX() < 3650, 20), "through the tunnel");
  world.tick(6);
  player.getPacketSender().sendInterfaceRemoval();
  const inside = (id) => world.npcs((npc) => npc.getId() === id && npc.getPrivateArea() === player.getPrivateArea());
  assert.ok(world.until(() => inside(Shared.BOSS_ID).length === 1, 20), "Araxxor is there");
  const [boss] = inside(Shared.BOSS_ID);
  world.tick(2);
  assert.equal(EGGS.flatMap(inside).length, 9);
  assignNamed(player, TASKS[task][0]);
  return { player, boss, inside };
}

/** The player attacks `npc` until it is dead, with one hit of all it has. */
async function kill(player, npc) {
  world.fixDice(player, npc, [npc.getHitpoints()]);
  for (let i = 0; i < 40 && npc.isRegistered() && npc.getHitpoints() > 0; i++) {
    player.setHitpoints(99);
    if (i % 4 === 0) await world.send(player, { type: "npc_option", index: npc.getIndex(), clickType: 2 });
    world.tick();
  }
  assert.ok(npc.getHitpoints() <= 0, `${npc.getId()} is dead`);
  world.tick(5, () => { player.setHitpoints(99); });
}

const answers = (player, ids) => ids.map((id) => {
  const request = { player, npcId: id, location: player.getLocation(), onTask: false };
  api.emitCustomEvent("slayer:on-task", request);
  return request.onTask;
});

for (const [name, [task, counts]] of Object.entries(TASKS)) {
  test(`on ${name}: the eggs and araxytes are ${counts ? "" : "not "}on task, as she is`, (t) => {
    const player = world.player(t, [3633, 9815, 0]);
    assignNamed(player, task);
    assert.deepEqual(answers(player, [Shared.BOSS_ID, ...EGGS, ...HATCHED]), Array(7).fill(counts));
    // A league relic counts every Slayer monster as on task.
    player.relic = true;
    assert.deepEqual(answers(player, [Shared.BOSS_ID, ...EGGS, ...HATCHED]), Array(7).fill(true));
  });
}

for (const name of Object.keys(TASKS).filter((each) => TASKS[each][1])) {
  test(`on ${name}: an egg and an araxyte give their experience and leave the count, Araxxor takes one off`, async (t) => {
    const { player, boss, inside } = enterLair(t, name);
    const [egg] = EGGS.flatMap(inside);
    assert.equal(onTask(player, egg), true);
    let before = slayerXp(player);
    await kill(player, egg);
    assert.deepEqual([slayerXp(player) - before, left(player)], [65, 20], "an egg");

    // Her third attack brings the first araxyte. A Ruptura may burst before the hit, so wait for another.
    await world.send(player, { type: "npc_option", index: boss.getIndex(), clickType: 2 });
    world.fixDice(player, boss, [0]);
    const fightable = () => HATCHED.filter((id) => id !== Shared.MINION_ID.ruptura).flatMap(inside);
    world.tick(200, () => { player.setHitpoints(99); return fightable().length === 0; });
    const [araxyte] = fightable();
    assert.ok(araxyte, "one hatched");
    assert.equal(onTask(player, araxyte), true);
    before = slayerXp(player);
    await kill(player, araxyte);
    assert.deepEqual([slayerXp(player) - before, left(player)], [58, 20], "an araxyte");

    before = slayerXp(player);
    await kill(player, boss);
    world.tick(10);
    assert.deepEqual([slayerXp(player) - before, left(player)], [1708, 19], "Araxxor");
  });
}

// Raging Echoes' Slayer Master counts each Slayer monster's kills for its bonus and rolls its keys on "slayer:task-kill".
for (const name of ["Bats", "Spiders", "Araxxor, from Konar"]) {
  test(`with a relic that counts every Slayer monster, on ${name}: an egg pays once and the relic hears of it`, async (t) => {
    const { player, inside } = enterLair(t, name);
    player.relic = true;
    const [egg] = EGGS.flatMap(inside);
    const id = egg.getId();
    assert.deepEqual(Tasks.killFor(player, egg, id), { npcId: id, offTask: true });
    kills.length = 0;
    const before = slayerXp(player);
    await kill(player, egg);
    assert.deepEqual([slayerXp(player) - before, left(player)], [65, 20]);
    assert.deepEqual(kills.map((each) => [each.player === player, each.npcId, each.offTask]), [[true, id, true]]);
  });
}
