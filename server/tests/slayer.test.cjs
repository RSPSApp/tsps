// Run after `yarn build`: node --test tests/slayer.test.cjs
// Slayer against the real cache: tasks, kills, points, rewards (docs/slayer.md).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
CachePipeline.initialize();
new NpcDefinitionLoader().load();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PacketSender } = require("../dist/net/packet/PacketSender");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Skill } = require("../dist/game/model/Skill");

const Slayer = require("../plugins/skills/Slayer.plugin");
const Data = require("../plugins/skills/slayer/Data.Slayer");
const Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
const Masters = require("../plugins/skills/slayer/Masters.Slayer");
const Combat = require("../plugins/skills/slayer/Combat.Slayer");
const Rewards = require("../plugins/skills/slayer/Rewards.Slayer");
const Checks = require("../plugins/skills/slayer/Checks.Slayer");
const Equipment = require("../plugins/skills/slayer/Equipment.Slayer");
const CaveHorror = require("../plugins/skills/slayer/CaveHorror.Slayer");
const Finishers = require("../plugins/skills/slayer/Finishers.Slayer");
const Superiors = require("../plugins/skills/slayer/Superiors.Slayer");
const Keys = require("../plugins/skills/slayer/Keys.Slayer");
const Choice = require("../plugins/skills/slayer/Choice.Slayer");
const Helper = require("../plugins/skills/slayer/Helper.Slayer");

const core = PluginManager.getCoreApi();
const handlers = { events: new Map(), death: [], canAttack: [] };
const emitted = [];
const combatMethodProviders = [];
const spawned = [];
const commands = {};
const persistedAttributes = new Map();
Slayer.register({
  core,
  persistAttribute: (key, initial) => persistedAttributes.set(key, initial),
  onPlayerLogin() {},
  onPlayerLogout() {},
  onPlayerDisconnect() {},
  onPlayerMapSquareChange() {},
  onServerStartup() {},
  onNpcDeath: (fn) => handlers.death.push(fn),
  onCanAttack: (fn) => handlers.canAttack.push(fn),
  onNpcInteraction() {},
  onNpcsInteraction() {},
  onAnyNpcInteraction() {},
  onNpcDialogueCondition() {},
  onItemAction: (...args) => PluginManager.createApi("SlayerTest").onItemAction(...args),
  onInterfaceActionButton() {},
  onCombatHitRoll() {},
  onCombatHitResolved() {},
  onNpcHitModify() {},
  onPlayerDealtDamage() {},
  registerIncomingDamageModifier() {},
  onNpcBeforeDeath() {},
  registerNpcCombatMethodProvider: (ids, ctor, options) => combatMethodProviders.push({ ids, ctor, options }),
  onNpcAggressionTolerance() {},
  registerRangedCombatModifier() {},
  onItemOnNpc() {},
  onItemOnItem() {},
  registerCommand: (name, fn) => { commands[name] = fn; },
  registerDefinitionSource() {},
  onCanShop() {},
  spawnNpc: (definition) => { spawned.push(definition); return { getOwner: () => definition.owner, isRegistered: () => false, isDyingFunction: () => false }; },
  onCustomEvent: (name, fn) => handlers.events.set(name, [...(handlers.events.get(name) ?? []), fn]),
  emitCustomEvent: (name, payload) => {
    emitted.push([name, payload]);
    for (const fn of handlers.events.get(name) ?? []) fn(payload);
  },
  sendMultiChatboxPrompt: (player, title, ...pairs) => { player.prompt = { title, pairs }; },
});

const varbit = (player, name) => player.getPacketSender().getVarbit(CacheDefinitions.getVarbitId(name));
const varp = (player, name) => player.getPacketSender().getVarp(CacheDefinitions.getVarpId(name));
const setVarbit = (player, name, value) => player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(name), value);

function createPlayer({ combat = 126, slayer = 99, levels = {}, points = 0 } = {}) {
  const attributes = new Map();
  const messages = [];
  const xp = [];
  const inventory = [];
  const player = {
    messages,
    xp,
    inventory,
    isPlayer: () => true,
    isPlayerBot: () => false,
    isRegistered: () => true,
    getHitpoints: () => 99,
    getSession: () => ({ sendClientPacket() {}, write() {} }),
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (message) => messages.push(message),
    setInterfaceId() {},
    getInterfaceId: () => -1,
    getFrameUpdater: () => ({ clear() {}, clearGroup() {} }),
    getSkillManager: () => ({
      getMaxLevel: (skill) => (skill === Skill.SLAYER ? slayer : levels[skill.getIndex?.()] ?? 99),
      getCurrentLevel: (skill) => (skill === Skill.SLAYER ? slayer : 99),
      getCombatLevel: () => combat,
      addExperiences: (skill, amount) => xp.push([skill, amount]),
    }),
    getEquipment: () => ({ getItems: () => [] }),
    getInventory: () => ({
      getFreeSlots: () => 28 - inventory.length,
      contains: (id) => inventory.some(([item]) => item === id),
      adds: (id, amount) => inventory.push([id, amount]),
      deleteNumber: (id, amount) => {
        const index = inventory.findIndex(([item]) => item === id);
        if (index < 0) return;
        inventory[index][1] -= amount;
        if (inventory[index][1] <= 0) inventory.splice(index, 1);
      },
    }),
  };
  const sender = new PacketSender(player);
  player.getPacketSender = () => sender;
  if (points) setVarbit(player, "slayer_points", points);
  return player;
}

function npcNamed(name, location = { getX: () => 3200, getY: () => 3200, getZ: () => 0 }) {
  const count = CacheDefinitions.getCounts().npcs;
  for (let id = 0; id < count; id++) {
    const type = CacheDefinitions.getNpc(id);
    if (type?.name === name && (type.actions ?? []).includes("Attack")) return npc(id, location);
  }
  throw new Error(`no attackable NPC named ${name}`);
}

function npc(id, location) {
  const definition = core.NpcDefinition.forId(id);
  return {
    getId: () => id,
    isNpc: () => true,
    getLocation: () => location,
    getDefinition: () => definition,
    getCurrentDefinition: () => definition,
  };
}

const kill = (player, target) => handlers.death.forEach((fn) => fn({ killer: player, npc: target }));
/** A task's end is told a tick after its count reaches 0 (Tasks.Slayer.js, recorded). */
const nextTick = () => core.TaskManager.process();
const master = (id) => Data.get().masters.get(id);
const taskId = (name) => [...Data.get().taskById.values()].find((task) => task.displayName === name).id;

/** Gives the player this task from this master, as an assignment would. */
function giveTask(player, masterId, name, amount) {
  player.getPacketSender().sendConfig(CacheDefinitions.getVarpId("slayer_target"), taskId(name));
  player.getPacketSender().sendConfig(CacheDefinitions.getVarpId("slayer_count"), amount);
  player.getPacketSender().sendConfig(CacheDefinitions.getVarpId("slayer_count_original"), amount);
  setVarbit(player, "slayer_master", masterId);
}

test("Slieve protects upper Taverley adults and babies using real Slayer assignments (#6293)", () => {
  const { createBlackDragonArea } = require("../plugins/areas/TaverleyDungeon.plugin")._test;
  const area = createBlackDragonArea({ core, emitCustomEvent: (name, event) => {
    for (const fn of handlers.events.get(name) ?? []) fn(event);
  } });
  const spawns = require("../data/definitions/npc-spawns.json");
  const all = spawns.spawns ?? spawns;
  const covered = all.filter(s => ["Black dragon", "Baby black dragon"].includes(s.name)
    && area.getBoundaries().some(b => b.inside(new core.Location(s.x, s.y, s.level))));
  assert.equal(covered.filter(s => s.name === "Baby black dragon").length, 5);
  assert.equal(covered.filter(s => s.name === "Black dragon").length, 12);
  assert.ok(!area.getBoundaries()[0].inside(new core.Location(2829, 9826, 0)), "public ground floor is excluded");
  assert.ok(!area.getBoundaries()[0].inside(new core.Location(1888, 9003, 1)), "Myths' Guild baby is excluded");
  const player = createPlayer();
  let target = null;
  const chains = [];
  player.getCombat = () => ({ getTarget: () => target });
  player.getDialogueManager = () => ({ startDialogues: chain => chains.push(chain) });
  for (const spawn of covered) {
    const dragon = npc(spawn.id, new core.Location(spawn.x, spawn.y, spawn.level));
    target = dragon;
    giveTask(player, 5, "Blue Dragons", 10);
    assert.equal(area.canAttack(player, dragon), false, "wrong task is denied");
    const line = chains.at(-1).getDialogues().get(0);
    assert.equal(line.getNpcId(), core.NpcIdentifiers.SLIEVE);
    assert.match(line.getText(), /go and train somewhere else/);
    giveTask(player, 5, "Black Dragons", 10);
    assert.equal(area.canAttack(player, dragon), null, "matching task is allowed");
    player.getPacketSender().sendConfig(CacheDefinitions.getVarpId("slayer_count"), 0);
    assert.equal(area.canAttack(player, dragon), false, "completed task is denied");
    const count = chains.length;
    target = null;
    assert.equal(area.canAttack(player, dragon), false, "permission probe is denied silently");
    assert.equal(chains.length, count);
  }
  assert.equal(area.canAttack(player, npcNamed("Giant bat")), null);
  assert.equal(area.canAttack(player, npcNamed("Black dragon", new core.Location(2829, 9826, 0))), null,
    "an attacker inside cannot restrict a dragon outside the task-only lair");
});

test("the masters' task lists come from the cache's slayer_master_task table", () => {
  const counts = Object.fromEntries([...Data.get().masters.values()].map((entry) => [entry.names[0], entry.tasks.length]));
  assert.deepEqual(counts, {
    Turael: 24, Mazchna: 30, Vannaka: 46, Chaeldar: 40, Duradel: 43, Nieve: 46,
    Krystilia: 37, "Konar quo Maten": 39, Spria: 25, Mortimer: 29,
  });
  assert.equal(Data.masterForNpcName("Steve").id, 6, "Steve is Nieve's master id");
  assert.equal(Data.masterForNpcName("Kuradal").id, 5);
});

test("task levels come from the NPC definitions; sub-tasks count by name", () => {
  assert.equal(Data.taskLevel(taskId("Bloodveld")), 50);
  assert.equal(Data.taskLevel(taskId("Abyssal Demons")), 85);
  assert.equal(Data.taskLevel(taskId("Cave Kraken")), 87);
  assert.equal(Data.taskLevel(taskId("Goblins")), 1);
  const fever = npcNamed("Fever spider");
  assert.ok(Data.npcCountsFor(taskId("Fever Spiders"), fever.getId(), "Fever spider"));
  assert.ok(Data.npcCountsFor(taskId("Bloodveld"), npcNamed("Mutated Bloodveld").getId(), "Mutated Bloodveld"));
});

test("Zombies count the wiki's undead variants by name, but not the Zombies Champion", () => {
  const zombies = taskId("Zombies");
  const birds = taskId("Birds");
  const chicken = npcNamed("Undead chicken");
  assert.ok(Data.npcCountsFor(zombies, chicken.getId(), "Undead chicken"), "undead chicken counts for Zombies");
  assert.ok(Data.npcCountsFor(birds, chicken.getId(), "Undead chicken"), "undead chicken still counts for Birds");
  assert.ok(Data.npcCountsFor(zombies, npcNamed("Zombie rat").getId(), "Zombie rat"));
  assert.ok(Data.npcCountsFor(zombies, npcNamed("Vorkath").getId(), "Vorkath"));
  assert.ok(Data.npcCountsFor(zombies, npcNamed("Zombie").getId(), "Zombie"));
  assert.ok(!Data.npcCountsFor(zombies, npcNamed("Zombies Champion").getId(), "Zombies Champion"));
  assert.equal(Data.taskLevel(zombies), 1);
});

// Chaos Temple zombie pirates (cache names/ids), also listed under Pirates on the OSRS Wiki.
const WILDERNESS_ZOMBIE_PIRATES = [
  core.NpcIdentifiers.ZOMBIE_PIRATE_44,
  core.NpcIdentifiers.ZOMBIE_PIRATE_45,
  core.NpcIdentifiers.ZOMBIE_PIRATE_46,
  core.NpcIdentifiers.ZOMBIE_PIRATE_47,
  core.NpcIdentifiers.ZOMBIE_PIRATE_48,
];

test("zombie pirates count for Pirates as well as Zombies", () => {
  const pirates = taskId("Pirates");
  const zombies = taskId("Zombies");
  for (const id of WILDERNESS_ZOMBIE_PIRATES) {
    const name = CacheDefinitions.getNpc(id).name;
    assert.equal(name, "Zombie pirate");
    assert.ok(Data.npcCountsFor(pirates, id, name), "variant " + id + " counts for Pirates");
    assert.ok(Data.npcCountsFor(zombies, id, name), "variant " + id + " still counts for Zombies");
  }
  const ordinaryZombie = npcNamed("Zombie");
  assert.ok(!Data.npcCountsFor(pirates, ordinaryZombie.getId(), "Zombie"), "ordinary zombies are not pirates");
});

test("Krystilia credits zombie pirate kills on both tasks only in the Wilderness", () => {
  const wilderness = { getX: () => 3236, getY: () => 3638, getZ: () => 0 };
  const outside = { getX: () => 3200, getY: () => 3200, getZ: () => 0 };
  for (const name of ["Pirates", "Zombies"]) {
    const player = createPlayer();
    giveTask(player, 7, name, 10);
    for (const id of WILDERNESS_ZOMBIE_PIRATES) kill(player, npc(id, wilderness));
    assert.equal(varp(player, "slayer_count"), 5, name + " credits every Wilderness variant");
    assert.equal(player.xp.length, 5);
    assert.ok(player.xp.every(([skill, amount]) => skill === Skill.SLAYER && amount > 0));
    kill(player, npc(WILDERNESS_ZOMBIE_PIRATES[0], outside));
    assert.equal(varp(player, "slayer_count"), 5, name + " does not credit kills outside the Wilderness");
    assert.equal(player.xp.length, 5, "off-task kill awards no Slayer XP");
  }
});

// Crash Site Cavern demonic gorillas. The Wiki lists them under both Black Demons and Monkeys
// ("Demonic gorillas count as monkeys and black demons for the progression of Slayer tasks").
const DEMONIC_GORILLAS = [
  core.NpcIdentifiers.DEMONIC_GORILLA,
  core.NpcIdentifiers.DEMONIC_GORILLA_2,
  core.NpcIdentifiers.DEMONIC_GORILLA_3,
  core.NpcIdentifiers.DEMONIC_GORILLA_4,
  core.NpcIdentifiers.DEMONIC_GORILLA_5,
  core.NpcIdentifiers.DEMONIC_GORILLA_6,
  core.NpcIdentifiers.DEMONIC_GORILLA_7,
];

test("demonic gorillas count for Black Demons as well as Monkeys", () => {
  const blackDemons = taskId("Black Demons");
  const monkeys = taskId("Monkeys");
  for (const id of DEMONIC_GORILLAS) {
    const name = CacheDefinitions.getNpc(id).name;
    assert.equal(name, "Demonic gorilla");
    assert.ok(Data.npcCountsFor(blackDemons, id, name), "variant " + id + " counts for Black Demons");
    assert.ok(Data.npcCountsFor(monkeys, id, name), "variant " + id + " still counts for Monkeys");
  }
});

// Sand crabs carry the cache's separate "Sand Crabs" task id (118), but the Wiki lists them under the Crabs
// task (Slayer_task/Crabs: Sand Crab, 60 Slayer XP; Sand_Crab: "cat = Crabs"), which Vannaka assigns.
test("sand crabs count for a Crabs task and give Slayer XP", () => {
  const crabs = taskId("Crabs");
  const beach = { getX: () => 1750, getY: () => 3470, getZ: () => 0 };
  for (const id of [core.NpcIdentifiers.SAND_CRAB, core.NpcIdentifiers.SAND_CRAB_2]) {
    const name = CacheDefinitions.getNpc(id).name;
    assert.equal(name, "Sand Crab");
    assert.ok(Data.npcCountsFor(crabs, id, name), "variant " + id + " counts for Crabs");
  }
  const player = createPlayer();
  giveTask(player, Data.get().masterByName.get("Vannaka").id, "Crabs", 10);
  kill(player, npc(core.NpcIdentifiers.SAND_CRAB, beach));
  assert.equal(varp(player, "slayer_count"), 9, "the kill counts down the task");
  assert.equal(player.xp.length, 1);
  assert.deepEqual(player.xp[0], [Skill.SLAYER, 60], "a sand crab's 60 Slayer XP");
});

test("the Royal Titans count for Fire and Ice Giants as they died, though their death turns them into corpses", () => {
  const arena = { getX: () => 2951, getY: () => 9574, getZ: () => 0 };
  const titans = [
    ["Fire Giants", core.NpcIdentifiers.BRANDA_THE_FIRE_QUEEN, core.NpcIdentifiers.BRANDA_THE_FIRE_QUEEN_2],
    ["Ice Giants", core.NpcIdentifiers.ELDRIC_THE_ICE_KING, core.NpcIdentifiers.ELDRIC_THE_ICE_KING_2],
  ];
  // The Royal Titans' own Slayer XP hook (Corpse.RoyalTitans.js), as the plugin registers it.
  const titanXp = require("../plugins/bosses/royaltitans/Corpse.RoyalTitans").slayerXp;
  const taskKill = handlers.events.get("slayer:task-kill") ?? [];
  handlers.events.set("slayer:task-kill", [...taskKill, titanXp]);
  try {
    for (const [task, titanId, corpseId] of titans) {
      const player = createPlayer();
      giveTask(player, 5, task, 10);
      // Royal Titans' death handler runs first (plugins/bosses sorts before plugins/skills) and
      // transforms the titan into its corpse; the death event keeps the id it died as.
      const titan = npc(corpseId, arena);
      handlers.death.forEach((fn) => fn({ killer: player, npc: titan, npcId: titanId }));
      assert.equal(varp(player, "slayer_count"), 9, task + ": the titan counts down the task");
      // Wiki infobox: 735 Slayer XP per titan (its hitpoints are 600, its corpse's 500).
      assert.deepEqual(player.xp, [[Skill.SLAYER, 735]], task + ": the titan's own Slayer XP");
    }
  } finally {
    handlers.events.set("slayer:task-kill", taskKill);
  }
  const wrong = createPlayer();
  giveTask(wrong, 5, "Ice Giants", 10);
  handlers.death.forEach((fn) => fn({ killer: wrong, npc: npc(core.NpcIdentifiers.BRANDA_THE_FIRE_QUEEN_2, arena), npcId: core.NpcIdentifiers.BRANDA_THE_FIRE_QUEEN }));
  assert.equal(varp(wrong, "slayer_count"), 10, "Branda is not an ice giant");
});

test("a Black Demons assignment credits demonic gorilla kills with Slayer XP", () => {
  const player = createPlayer();
  giveTask(player, 5, "Black Demons", 10);
  kill(player, npc(core.NpcIdentifiers.DEMONIC_GORILLA, { getX: () => 3200, getY: () => 3200, getZ: () => 0 }));
  assert.equal(varp(player, "slayer_count"), 9, "the gorilla kill counts down the task");
  assert.equal(player.xp.length, 1, "the gorilla kill awards Slayer XP");
  assert.equal(player.xp[0][0], Skill.SLAYER);
  assert.ok(player.xp[0][1] > 0);
});

test("an assignment sets the task varps and respects the Slayer level", () => {
  const player = createPlayer({ slayer: 1, combat: 126 });
  const result = Tasks.assign(player, master(3), () => 0.5);
  assert.match(result.line, /^Your new task is to kill \d+ .+\.$/);
  const task = Tasks.current(player);
  assert.equal(varp(player, "slayer_count"), task.count);
  assert.equal(varp(player, "slayer_count_original"), task.count);
  assert.equal(varbit(player, "slayer_master"), 3);
  assert.equal(Data.taskLevel(task.taskId), 1, "a level-1 Slayer only gets tasks without a level");
  const assigned = emitted.filter(([name]) => name === "slayer:task-assigned").at(-1)[1];
  assert.equal(assigned.master, 3);
});

test("blocked tasks are never assigned", () => {
  const player = createPlayer();
  const vannaka = master(3);
  const all = vannaka.tasks.map((entry) => entry.task.id);
  // Block all but one task through the six block slots and a diary slot: not enough, so
  // check the filter directly instead: the eligible rows leave out a blocked id.
  setVarbit(player, "slayer_blocked_vannaka_1", taskId("Bloodveld"));
  for (let i = 0; i < 200; i++) {
    Tasks.clear(player);
    Tasks.assign(player, vannaka, Math.random);
    assert.notEqual(Tasks.current(player).taskId, taskId("Bloodveld"));
  }
  assert.ok(all.includes(taskId("Bloodveld")));
});

test("Konar gives an area; her kills only count inside it", () => {
  const player = createPlayer();
  const result = Tasks.assign(player, master(8), () => 0.3);
  assert.match(result.line, /^You are to bring balance to \d+ .+ in .+\.$/);
  assert.ok(Tasks.current(player).area, "slayer_area is set");

  giveTask(player, 8, "Bloodveld", 5);
  const catacombs = [...Data.get().areas.values()].find((area) => area.id === 1);
  player.getPacketSender().sendConfig(CacheDefinitions.getVarpId("slayer_area"), catacombs.id);
  const at = (x, y) => ({ getX: () => x, getY: () => y, getZ: () => 0 });
  const onTask = [];
  handlers.events.set("slayer:on-task-kill", [...(handlers.events.get("slayer:on-task-kill") ?? []), (event) => { if (event.player === player) onTask.push(event.npcName); }]);
  kill(player, npcNamed("Bloodveld", at(3420, 3560))); // the Slayer Tower
  assert.equal(varp(player, "slayer_count"), 5);
  kill(player, npcNamed("Bloodveld", at(1690, 10070))); // the Catacombs
  assert.equal(varp(player, "slayer_count"), 4);
  // slayer:on-task-kill: only the kill that counted for the task, by name (a league's on-task kill tasks).
  assert.deepEqual(onTask, ["Bloodveld"]);
});

test("Konar's Taverley Dungeon hellhounds count Cerberus in her lair, the task's listed alternative (Wiki: Konar quo Maten)", () => {
  const CERBERUS = 5862; // cerberus_attacking, task param 31 (hellhounds)
  const player = createPlayer();
  giveTask(player, 8, "Hellhounds", 5);
  const taverley = [...Data.get().areas.values()].find((area) => area.id === 6);
  assert.match(taverley.text ?? taverley.name ?? "", /Taverley/);
  player.getPacketSender().sendConfig(CacheDefinitions.getVarpId("slayer_area"), taverley.id);
  const at = (x, y) => ({ getX: () => x, getY: () => y, getZ: () => 0 });
  kill(player, npc(CERBERUS, at(1238, 1250))); // the west arena's spawn (bosses/data/cerberus.json)
  assert.equal(varp(player, "slayer_count"), 4);
  kill(player, npc(CERBERUS, at(1366, 1250))); // the east arena
  assert.equal(varp(player, "slayer_count"), 3);
  const karuulm = [...Data.get().areas.values()].find((area) => area.id === 3);
  player.getPacketSender().sendConfig(CacheDefinitions.getVarpId("slayer_area"), karuulm.id);
  kill(player, npc(CERBERUS, at(1238, 1250)));
  assert.equal(varp(player, "slayer_count"), 3, "not on a Karuulm hellhound task");
});

test("every Konar task has spawns inside each of its areas", () => {
  // A dormant spawn (a zygomite's Fungi, a crab's rocks) is fought as its awake form.
  const awakeIds = Object.assign({}, ...require("../data/definitions/dormant-npcs.json").families.map((family) => family.awake));
  const spawns = require("../data/definitions/npc-spawns.json").map((spawn) => ({ ...spawn, id: Number(awakeIds[spawn.id] ?? spawn.id) }));
  const missing = [];
  for (const entry of master(8).tasks) {
    const own = spawns.filter((spawn) => Data.npcCountsFor(entry.task.id, spawn.id, CacheDefinitions.getNpc(spawn.id)?.name));
    for (const row of entry.areaRows) {
      const area = Data.get().areas.get(row);
      if (!area.boxes.length) continue;
      const at = (spawn) => ({ getX: () => spawn.x, getY: () => spawn.y });
      if (!own.some((spawn) => Data.inArea(area, at(spawn)))) missing.push(`${entry.task.displayName} ${area.text}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("every task a master can give has a monster in the world", () => {
  // Molanisks are locs on the dungeon's walls until a Slayer bell brings one down (Molanisk.Slayer.js).
  const { MOLANISK } = core.NpcIdentifiers;
  const ids = new Set(require("../data/definitions/npc-spawns.json").map((spawn) => spawn.id));
  if (require("../plugins/skills/data/molanisks.json").walls.length > 0) ids.add(MOLANISK);
  const missing = new Set();
  for (const id of Object.keys(Data.config.masters)) {
    for (const { task, weight } of master(Number(id)).tasks) {
      if (weight <= 0 || task.id === Data.BOSS_TASK_ID) continue;
      const found = [...ids].some((npcId) => Data.npcCountsFor(task.id, npcId, CacheDefinitions.getNpc(npcId)?.name));
      if (!found) missing.add(task.displayName);
    }
  }
  assert.deepEqual([...missing], []);
});

test("Krystilia's kills only count in the Wilderness", () => {
  const player = createPlayer();
  giveTask(player, 7, "Bears", 5);
  kill(player, npcNamed("Grizzly bear"));
  assert.equal(varp(player, "slayer_count"), 5, "outside the Wilderness");
  const wilderness = { getX: () => 3100, getY: () => 3700, getZ: () => 0 };
  kill(player, npcNamed("Grizzly bear", wilderness));
  assert.equal(varp(player, "slayer_count"), 4);
});

test("Krystilia's kills count in the Wilderness Slayer Cave (#1351)", () => {
  const CAVE_HELLHOUND = 7877; // the Hellhound npc-spawns.json places in the cave
  const player = createPlayer();
  giveTask(player, 7, "Hellhounds", 5);
  kill(player, npc(CAVE_HELLHOUND, { getX: () => 3439, getY: () => 10082, getZ: () => 0 }));
  assert.equal(varp(player, "slayer_count"), 4);
  assert.deepEqual(player.xp.map(([skill]) => skill), [Skill.SLAYER]);
});

test("Krystilia's kills count in the Wilderness dungeons (#1381)", () => {
  const player = createPlayer();
  giveTask(player, 7, "Fire Giants", 5);
  kill(player, npc(2078, { getX: () => 3049, getY: () => 10338, getZ: () => 0 })); // Deep Wilderness Dungeon
  assert.equal(varp(player, "slayer_count"), 4);
  giveTask(player, 7, "Black Dragons", 5);
  kill(player, npc(255, { getX: () => 3048, getY: () => 10266, getZ: () => 0 })); // Lava Maze Dungeon
  assert.equal(varp(player, "slayer_count"), 4);
  giveTask(player, 7, "Black Demons", 5);
  kill(player, npcNamed("Black demon", { getX: () => 3090, getY: () => 9950, getZ: () => 0 })); // Edgeville Dungeon
  assert.equal(varp(player, "slayer_count"), 4);
  giveTask(player, 7, "Bloodveld", 5);
  kill(player, npcNamed("Bloodveld", { getX: () => 3040, getY: () => 10150, getZ: () => 0 })); // Wilderness God Wars Dungeon
  assert.equal(varp(player, "slayer_count"), 4);
});

test("kills give Slayer XP equal to the monster's hitpoints and count down", () => {
  const player = createPlayer();
  giveTask(player, 3, "Bloodveld", 3);
  const bloodveld = npcNamed("Bloodveld");
  kill(player, bloodveld);
  kill(player, npcNamed("Mutated Bloodveld"));
  assert.equal(varp(player, "slayer_count"), 1);
  assert.deepEqual(player.xp.map(([skill]) => skill), [Skill.SLAYER, Skill.SLAYER]);
  assert.equal(player.xp[0][1], bloodveld.getDefinition().getHitpoints());
  kill(player, npcNamed("Goblin"));
  assert.equal(varp(player, "slayer_count"), 1, "not on task");
});

test("content can exclude an exact NPC from both on-task queries and task kill credit", t => {
  const player = createPlayer();
  giveTask(player, 3, "Bloodveld", 3);
  const excluded = npcNamed("Bloodveld");
  const regular = npcNamed("Bloodveld");
  const prior = handlers.events.get("slayer:target-eligible");
  let queries = 0;
  handlers.events.set("slayer:target-eligible", [(request) => {
    assert.equal(request.eligible, true, "eligible by default");
    if (request.npc === excluded) {
      assert.equal(request.player, player);
      request.eligible = false;
      queries++;
    }
  }]);
  t.after(() => prior ? handlers.events.set("slayer:target-eligible", prior) : handlers.events.delete("slayer:target-eligible"));
  const onTask = npc => {
    const request = { player, npc, onTask: false };
    for (const fn of handlers.events.get("slayer:on-task")) fn(request);
    return request.onTask;
  };
  assert.equal(onTask(excluded), false);
  kill(player, excluded);
  assert.equal(varp(player, "slayer_count"), 3);
  assert.equal(player.xp.length, 0);
  assert.equal(onTask(regular), true, "same cache ID in another instance stays eligible");
  kill(player, regular);
  assert.equal(varp(player, "slayer_count"), 2);
  assert.equal(player.xp.length, 1);
  assert.ok(queries >= 2, "query and authoritative death handling both consult content");
});

test("an encounter can count a monster its task does not list as on task, for the bonuses that ask slayer:on-task", t => {
  const player = createPlayer();
  giveTask(player, 3, "TzKal-Zuk", 1);
  const at = { getX: () => 2270, getY: () => 5340, getZ: () => 0 }; // the arena
  const creature = npc(7698, at); // Jal-Xil, a wave monster of the Inferno: no part of the TzKal-Zuk task
  const asked = [];
  const prior = handlers.events.get("slayer:on-task-match");
  // The Inferno answers for the creatures of its own run (Run.Inferno.onTaskMatch), so the stand-in
  // here is that answer: it reads the run memo the real handler checks, and nothing else.
  const runOf = { player };
  handlers.events.set("slayer:on-task-match", [(request) => {
    asked.push(request);
    if (request.npc?.__infernoRun === runOf) request.onTask = true;
  }]);
  t.after(() => (prior ? handlers.events.set("slayer:on-task-match", prior) : handlers.events.delete("slayer:on-task-match")));
  const onTask = (query = {}) => {
    const request = { player, npc: creature, onTask: false, ...query };
    for (const fn of handlers.events.get("slayer:on-task")) fn(request);
    return request.onTask;
  };
  assert.equal(onTask(), false, "outside the encounter's own fight it is not on task");
  assert.equal(asked.length, 1, "the query reached the encounter, not only the task's own list");
  creature.__infernoRun = runOf;
  assert.equal(onTask(), true, "the encounter's answer is the on-task bonus");
  const request = asked.at(-1);
  assert.equal(request.task.taskId, 105, "asked with the assignment the content checks");
  assert.equal(request.task.taskId, taskId("TzKal-Zuk"));
  assert.equal(request.name, "Jal-Xil");
  assert.equal(request.location, at, "and where the monster is");
  assert.equal(request.player, player);
  const targetById = { npcId: creature.getId(), location: at };
  assert.equal(onTask(targetById), true, "a query by NPC id can also receive the encounter bonus");
  const askedBefore = asked.length;
  assert.equal(onTask({ assignedOnly: true }), false, "a live wave monster does not match the assignment");
  assert.equal(onTask({ ...targetById, assignedOnly: true }), false, "the id query also excludes the bonus-only match");
  assert.equal(onTask({ npc: npc(core.NpcIdentifiers.TZKAL_ZUK, at), assignedOnly: true }), true, "Zuk matches the assignment");
  assert.equal(asked.length, askedBefore, "assignment-only queries don't run the encounter hook");
  delete creature.__infernoRun;
});

test("a target eligibility veto removes black-mask and imbued helmet accuracy and damage bonuses", t => {
  const player = createPlayer();
  giveTask(player, 3, "Bloodveld", 3);
  const target = npcNamed("Bloodveld");
  target.getAsNpc = () => target;
  player.getAsPlayer = () => player;
  player.getCombat = () => ({ getTarget: () => target });
  let head = core.ItemIdentifiers.SLAYER_HELMET_I_;
  player.getEquipment = () => ({ getItems: () => [new core.Item(head)] });
  const modifiers = {};
  const api = new Proxy({
    core,
    emitCustomEvent(name, payload) { for (const fn of handlers.events.get(name) ?? []) fn(payload); },
    registerMeleeAttackAccuracyModifier: fn => { modifiers.meleeAccuracy = fn; },
    registerMeleeHitModifier: fn => { modifiers.meleeDamage = fn; },
    registerRangedAttackAccuracyModifier: fn => { modifiers.rangedAccuracy = fn; },
    registerRangedHitModifier: fn => { modifiers.rangedDamage = fn; },
    registerMagicAttackAccuracyModifier: fn => { modifiers.magicAccuracy = fn; },
    registerMagicHitModifier: fn => { modifiers.magicDamage = fn; },
  }, { get: (api, key) => api[key] ?? (() => {}) });
  require("../plugins/items/SlayerHelmet.plugin").register(api);
  let eligible = true;
  const prior = handlers.events.get("slayer:target-eligible");
  handlers.events.set("slayer:target-eligible", [request => { if (request.npc === target) request.eligible = eligible; }]);
  t.after(() => prior ? handlers.events.set("slayer:target-eligible", prior) : handlers.events.delete("slayer:target-eligible"));
  for (const [kind, boosted] of [["meleeAccuracy", 140], ["meleeDamage", 140], ["rangedAccuracy", 138],
    ["rangedDamage", 138], ["magicAccuracy", 138], ["magicDamage", 138]]) {
    eligible = true;
    assert.equal(modifiers[kind](player, 120), boosted, kind);
    eligible = false;
    assert.equal(modifiers[kind](player, 120), 120, `${kind} veto`);
  }
  head = core.ItemIdentifiers.BLACK_MASK;
  eligible = false;
  assert.equal(modifiers.meleeAccuracy(player, 120), 120);
  assert.equal(modifiers.meleeDamage(player, 120), 120);
});

test("no points for the first four tasks, then the master's points and the streak multipliers", () => {
  const player = createPlayer();
  const finish = (masterId) => {
    giveTask(player, masterId, "Bloodveld", 1);
    kill(player, npcNamed("Bloodveld"));
    nextTick();
    return player.messages.at(-1);
  };
  giveTask(player, 3, "Bloodveld", 1);
  kill(player, npcNamed("Bloodveld"));
  assert.equal(varbit(player, "slayer_tasks_completed"), 1, "the streak at once");
  assert.equal(player.messages.length, 0, "the lines a tick later (recorded: the Abyssal Sire, TzTok-Jad)");
  nextTick();
  assert.equal(player.messages.length, 2);
  assert.match(player.messages.at(-1), /You've completed <\/col>1 task<col=ef1020> and will need <\/col>4 more/);
  finish(3); finish(3); finish(3);
  assert.equal(varbit(player, "slayer_points"), 0);
  assert.match(finish(3), /received <\/col>8 points<col=ef1020>, giving you a total of <\/col>8/);
  for (let streak = 6; streak < 10; streak++) finish(3);
  assert.match(finish(3), /You've completed <\/col>10 tasks <col=ef1020>and received <\/col>40 points/, "10th task: x5");
  assert.equal(varbit(player, "slayer_tasks_completed"), 10);
  assert.match(player.messages.find((line) => line.startsWith("<col=ef1020>You have completed your task!")), /You killed<\/col> 1 Bloodveld<col=ef1020>\. You gained<\/col> \d+ xp/);
});

test("Turael's tasks give no points and say so", () => {
  const player = createPlayer();
  giveTask(player, 1, "Goblins", 1);
  kill(player, npcNamed("Goblin"));
  nextTick();
  assert.match(player.messages.at(-1), /eligible to earn reward points if you complete tasks from a more advanced Slayer Master/);
});

// Completion checkpoints: these exercise the points contract directly, without
// claiming that the seeded prior streaks were earned or simulating NPC deaths.
for (const { standard, wilderness, masterId, expectedPoints, expectedStreak } of [
  { standard: 4, wilderness: 0, masterId: 7, expectedPoints: 0, expectedStreak: 1 },
  { standard: 0, wilderness: 4, masterId: 3, expectedPoints: 0, expectedStreak: 1 },
  { standard: 20, wilderness: 3, masterId: 7, expectedPoints: 0, expectedStreak: 4 },
  { standard: 0, wilderness: 4, masterId: 7, expectedPoints: 25, expectedStreak: 5 },
  { standard: 0, wilderness: 9, masterId: 7, expectedPoints: 125, expectedStreak: 10 },
]) {
  test(`completion points use master ${masterId}'s own streak (${standard} standard, ${wilderness} Wilderness)`, () => {
    const player = createPlayer();
    setVarbit(player, "slayer_tasks_completed", standard);
    setVarbit(player, "slayer_wilderness_tasks_completed", wilderness);
    const assigned = Tasks.assign(player, master(masterId));
    assert.ok(assigned.line, "the master offers an eligible task");
    const task = Tasks.current(player);
    assert.ok(task);
    assert.equal(task.masterId, masterId);
    assert.ok(task.count > 0);
    assert.equal(varbit(player, "slayer_points"), 0);
    emitted.length = 0;
    Tasks.complete(player, task);
    nextTick();
    assert.deepEqual(emitted.filter(([name]) => name === "slayer:points-earned").map(([, payload]) => [payload.player, payload.points]),
      expectedPoints > 0 ? [[player, expectedPoints]] : [], "the points event only when points were granted (a league's Earn some Slayer points)");
    assert.equal(Tasks.current(player), null, "completion clears the held task");
    const own = masterId === 7 ? "slayer_wilderness_tasks_completed" : "slayer_tasks_completed";
    const other = masterId === 7 ? "slayer_tasks_completed" : "slayer_wilderness_tasks_completed";
    assert.equal(varbit(player, own), expectedStreak);
    assert.equal(varbit(player, other), masterId === 7 ? standard : wilderness);
    assert.equal(varbit(player, "slayer_points"), expectedPoints);
    if (expectedPoints === 0) {
      assert.match(player.messages.at(-1), new RegExp(`will need </col>${5 - expectedStreak} more`));
    }
  });
}

test("Turael replaces another master's task and resets the streak", () => {
  const player = createPlayer();
  setVarbit(player, "slayer_tasks_completed", 12);
  giveTask(player, 6, "Abyssal Demons", 100);
  const line = Masters.replaceTask(player, master(1));
  assert.match(line, /^Your new task is to kill/);
  assert.equal(varbit(player, "slayer_tasks_completed"), 0);
  assert.equal(varbit(player, "slayer_master"), 1);
});

test("Turael replacing a Krystilia task resets only the Wilderness streak (Wiki, Slayer reward point; line from a rev 243 capture, #8216)", () => {
  const player = createPlayer();
  setVarbit(player, "slayer_tasks_completed", 12);
  setVarbit(player, "slayer_wilderness_tasks_completed", 7);
  giveTask(player, 7, "Black Demons", 100);
  const offer = "If you do get a new one, you will reset your standard task streak of [task streak amount]. Is that okay? It won't affect your Wilderness task streak of [task streak amount].";
  const line = { player, definition: { getName: () => "Turael" }, text: offer };
  Masters.fillLine(line);
  assert.equal(line.text, "If I replace your assignment, you will reset your current Wilderness task streak of 7. Is that okay? It won't affect your standard task streak of 12.");
  assert.match(Masters.replaceTask(player, master(1)), /^Your new task is to kill/);
  assert.equal(varbit(player, "slayer_wilderness_tasks_completed"), 0);
  assert.equal(varbit(player, "slayer_tasks_completed"), 12);
});

test("Nieve and Konar give more points with their elite diaries (Wiki, Slayer reward point)", (t) => {
  const prior = handlers.events.get("diary:is-complete");
  let elite = null;
  handlers.events.set("diary:is-complete", [(request) => {
    if (request.diary === elite && request.tier === "elite") request.complete = true;
  }]);
  t.after(() => prior ? handlers.events.set("diary:is-complete", prior) : handlers.events.delete("diary:is-complete"));
  for (const [masterId, diary, plain, boosted] of [[6, "western", 12, 15], [8, "kourend", 18, 20]]) {
    for (const [done, points] of [[null, plain], [diary, boosted]]) {
      elite = done;
      const player = createPlayer();
      setVarbit(player, "slayer_tasks_completed", 4);
      assert.ok(Tasks.assign(player, master(masterId)).line);
      Tasks.complete(player, Tasks.current(player));
      assert.equal(varbit(player, "slayer_points"), points, `master ${masterId}, ${done ?? "no"} elite diary`);
    }
  }
});

test("Double Trouble: Dusk's death counts two kills towards the task (Wiki, Slayer Rewards)", () => {
  let duskId = -1;
  for (let id = 0; id < CacheDefinitions.getCounts().npcs && duskId < 0; id++) {
    if (CacheDefinitions.getNpc(id)?.name === "Dusk" && Data.npcCountsFor(taskId("Gargoyles"), id, "Dusk")) duskId = id;
  }
  assert.ok(duskId >= 0, "a Dusk counts for Gargoyles");
  const dusk = npc(duskId, { getX: () => 1700, getY: () => 4570, getZ: () => 0 });
  const player = createPlayer();
  giveTask(player, 5, "Gargoyles", 10);
  kill(player, dusk);
  assert.equal(varp(player, "slayer_count"), 9, "one kill without the unlock");
  const doubleTrouble = [...Data.get().unlocks.values()].find((entry) => entry.name === "Double Trouble");
  Rewards.setUnlockBit(player, doubleTrouble.bit, true);
  kill(player, dusk);
  assert.equal(varp(player, "slayer_count"), 7, "two kills with Double Trouble");
  kill(player, npcNamed("Gargoyle"));
  assert.equal(varp(player, "slayer_count"), 6, "a gargoyle still counts one");
});

test("monsters with a Slayer level can't be attacked below it", () => {
  const player = createPlayer({ slayer: 84 });
  const event = { attacker: player, target: npcNamed("Abyssal demon"), allow: null };
  Combat.canAttack(event);
  assert.equal(event.allow, false);
  assert.equal(event.message, "You need a higher Slayer level to know how to wound this monster.");
  assert.deepEqual(player.messages, [], "the core says it on the player's own attack, not the check (cannons, scanners)");
  const able = { attacker: createPlayer({ slayer: 85 }), target: npcNamed("Abyssal demon"), allow: null };
  Combat.canAttack(able);
  assert.equal(able.allow, null);
});

test("a zygomite turned back into its Fungi forgets its last-legs line (issue 6867)", () => {
  const attributes = new Map([[Finishers.LAST_LEGS_ATTRIBUTE, true]]);
  const zygomite = { getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value) };
  assert.ok((handlers.events.get("dormant-npcs:slept") ?? []).length > 0, "Finishers listens for it");
  handlers.events.get("dormant-npcs:slept").forEach((fn) => fn({ npc: zygomite }));
  assert.equal(attributes.get(Finishers.LAST_LEGS_ATTRIBUTE), false);
});

test("a zygomite's refusal names its Slayer level (rsprox captures, issue 6867)", () => {
  for (const id of [537, 1024]) {
    const event = { attacker: createPlayer({ slayer: 56 }), target: npc(id), allow: null };
    Combat.canAttack(event);
    assert.equal(event.allow, false, `${id}`);
    assert.equal(event.message, "You need a Slayer level of 57 to know how to wound this monster.");
  }
  const able = { attacker: createPlayer({ slayer: 57 }), target: npc(1024), allow: null };
  Combat.canAttack(able);
  assert.equal(able.allow, null);
});

test("the gem's Check gives the task and the streak", () => {
  const player = createPlayer({ points: 20 });
  giveTask(player, 3, "Bloodveld", 44);
  Checks.check(player);
  assert.equal(player.messages[0],
    "<col=ef1020>You're assigned to kill </col>bloodveld<col=ef1020>; only </col>44<col=ef1020> more to go.");
  assert.match(player.messages[1], /currently have a total of <\/col>20 points/);
});

/** The helper's packets, as sent: [kind, ...args]. */
function recordHelper(player) {
  const sent = [];
  const sender = player.getPacketSender();
  const helperVarbit = CacheDefinitions.getVarbitId("current_helper");
  for (const name of ["sendSubInterface", "closeSubInterface", "sendClientScript"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return original(...args); };
  }
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => {
    if (id === helperVarbit) sent.push(["current_helper", value]);
    return sendVarbit(id, value);
  };
  return sent;
}

/** Runs the world's tasks for `ticks` ticks. */
function runTicks(ticks) {
  for (let tick = 0; tick < ticks; tick++) core.TaskManager.process();
}

const HELPER_CONTENT = (161 << 16) | 12; // toplevel_osrs_stretch:helper_content
const HELPER_OPEN = [
  ["current_helper", 3],
  ["sendSubInterface", HELPER_CONTENT, 711, 1],
  ["sendClientScript", 4689, HELPER_CONTENT, 3, 148, 308],
  ["sendClientScript", 5317],
];
const HELPER_CLOSE = [["current_helper", 0], ["closeSubInterface", HELPER_CONTENT]];

function clickGem(player, itemId, option) {
  return PluginManager.emitItemAction({
    player, interfaceId: 149 << 16, item: { getId: () => itemId, getAmount: () => 1 }, itemId, slot: 0,
    clickType: option === "Activate" ? 1 : 2, option, handled: false,
  });
}

test("rsprox 1002084 t127: the gem's Check gives the task lines, then opens the Slayer helper; Activate doesn't", () => {
  for (const [itemId, name] of [[4155, "Enchanted gem"], [21270, "Eternal gem"]]) {
    const player = createPlayer({ points: 172 });
    giveTask(player, 3, "Bloodveld", 41);
    const sent = recordHelper(player);
    clickGem(player, itemId, "Activate");
    assert.equal(player.messages.length, 2, `${name} Activate answers`);
    assert.deepEqual(sent, [], `${name} Activate leaves the helper shut`);
    clickGem(player, itemId, "Check");
    assert.equal(player.messages.length, 4, `${name} Check answers`);
    assert.match(player.messages[2], /You're assigned to kill <\/col>bloodveld/);
    assert.deepEqual(sent, HELPER_OPEN, `${name} Check opens the helper`);
    clickGem(player, itemId, "Check");
    assert.deepEqual(sent, HELPER_OPEN, "a second Check while it shows sends nothing more");
    Helper.close(player);
  }
});

test("rsprox 1002067: the helper opens on assignment and task kills, and closes 501 ticks after it opened", () => {
  const player = createPlayer();
  const sent = recordHelper(player);
  Tasks.assign(player, master(3), () => 0.5);
  assert.deepEqual(sent, HELPER_OPEN, "t185: the assignment opens it");
  const target = npcNamed("Hill Giant");
  const taskKill = (extra = {}) => handlers.events.get("slayer:task-kill").forEach((fn) => fn({ player, npc: target, xp: 35, ...extra }));
  runTicks(200);
  taskKill();
  runTicks(300);
  assert.deepEqual(sent, HELPER_OPEN, "kills while it shows neither reopen nor extend it");
  runTicks(1);
  assert.deepEqual(sent, [...HELPER_OPEN, ...HELPER_CLOSE], "t686: closed 501 ticks after opening");
  sent.length = 0;
  taskKill();
  assert.deepEqual(sent, HELPER_OPEN, "t789: the next task kill opens it again");
  Helper.close(player);
  sent.length = 0;
  taskKill({ offTask: true });
  assert.deepEqual(sent, [], "an off-task kill (no task) doesn't open it");
});

test("the helper's close survives content cancelling the player's own tasks", () => {
  const player = createPlayer();
  const sent = recordHelper(player);
  Tasks.assign(player, master(3), () => 0.5);
  core.TaskManager.cancelTasks(player);
  runTicks(501);
  assert.deepEqual(sent, [...HELPER_OPEN, ...HELPER_CLOSE]);
  assert.equal(varbit(player, "current_helper"), 0);
});

test("the Settings' Slayer helper toggle keeps the helper shut", () => {
  const player = createPlayer();
  setVarbit(player, "slayer_helper_disabled", 1);
  const sent = recordHelper(player);
  assert.equal(Helper.open(player), false);
  Tasks.assign(player, master(3), () => 0.5);
  assert.deepEqual(sent, []);
  assert.equal(varbit(player, "current_helper"), 0);
});

test("rewards: unlocks spend points and set their bit; cancel and block", () => {
  const player = createPlayer({ points: 500 });
  Rewards.unlock(player, 5); // Malevolent Masquerade, 400
  assert.equal(varbit(player, "slayer_points"), 100);
  assert.equal(varbit(player, "slayer_helm_unlocked"), 1, "the unlock's own varbit sits on its bit");
  Rewards.unlock(player, 0); // Gargoyle Smasher, 120: not enough
  assert.equal(Tasks.hasUnlockBit(player, 0), false);
  assert.match(player.messages.at(-1), /You need 120 points/);

  giveTask(player, 3, "Bloodveld", 10);
  Rewards.cancel(player);
  assert.equal(Tasks.current(player), null);
  assert.equal(varbit(player, "slayer_points"), 70);

  player.getPacketSender().sendConfig(101, 50); // 50 quest points: the first block slot
  setVarbit(player, "slayer_master_in_focus", 3);
  giveTask(player, 3, "Bloodveld", 10);
  Rewards.block(player);
  assert.equal(varbit(player, "slayer_points"), 10, "Vannaka's block costs 60");
  assert.equal(varbit(player, "slayer_blocked_vannaka_1"), taskId("Bloodveld"));
  assert.equal(Tasks.current(player), null);
  Rewards.unblock(player, "1");
  assert.equal(varbit(player, "slayer_blocked_vannaka_1"), 0);
});

test("rewards: a task already blocked with the master isn't blocked (and paid for) again", () => {
  const player = createPlayer({ points: 500 });
  player.getPacketSender().sendConfig(101, 100); // two block slots
  setVarbit(player, "slayer_master_in_focus", 3);
  setVarbit(player, "slayer_blocked_vannaka_1", taskId("Bloodveld"));
  giveTask(player, 3, "Bloodveld", 10); // another master's assignment of a task blocked here
  Rewards.block(player);
  assert.equal(varbit(player, "slayer_points"), 500, "nothing spent");
  assert.equal(varbit(player, "slayer_blocked_vannaka_2"), 0, "no second slot taken");
  assert.equal(Tasks.current(player)?.taskId, taskId("Bloodveld"), "the task is kept");
  assert.match(player.messages.at(-1), /already blocked/);
  setVarbit(player, "slayer_blocked_vannaka_1", 0);
});

test("rewards: a block confirmed after the task changed blocks nothing", () => {
  const player = createPlayer({ points: 500 });
  player.setEnteredAmountAction = (action) => { player.amountAction = action; };
  player.getPacketSender().sendConfig(101, 50);
  setVarbit(player, "slayer_master_in_focus", 3);
  giveTask(player, 5, "Drakes", 10); // Vannaka doesn't give Drakes: the Yes/No popup
  Rewards.block(player);
  assert.ok(player.amountAction, "the confirm is waiting");
  Tasks.clear(player);
  giveTask(player, 3, "Bloodveld", 10);
  player.amountAction.execute(0); // Yes
  assert.equal(varbit(player, "slayer_points"), 500, "nothing spent");
  assert.equal(varbit(player, "slayer_blocked_vannaka_1"), 0, "the old task isn't blocked");
  assert.equal(Tasks.current(player)?.taskId, taskId("Bloodveld"), "the new task stays");
});

test("rewards: the block popup's Yes (count 0) blocks a task the master doesn't give; No (count 1) doesn't", () => {
  const player = createPlayer({ points: 500 });
  player.setEnteredAmountAction = (action) => { player.amountAction = action; };
  player.getPacketSender().sendConfig(101, 50);
  setVarbit(player, "slayer_master_in_focus", 3);
  giveTask(player, 5, "Drakes", 10); // Vannaka doesn't give Drakes: the Yes/No popup
  Rewards.block(player);
  player.amountAction.execute(1); // No
  assert.equal(varbit(player, "slayer_blocked_vannaka_1"), 0, "No blocks nothing");
  assert.equal(Tasks.current(player)?.taskId, taskId("Drakes"));
  Rewards.block(player);
  player.amountAction.execute(0); // Yes
  assert.equal(varbit(player, "slayer_blocked_vannaka_1"), taskId("Drakes"), "Yes blocks it");
  assert.equal(varbit(player, "slayer_points"), 440, "Vannaka's block costs 60");
  assert.equal(Tasks.current(player), null);
});

test("rewards: the Buy tab sells enum 840's items for enum 842's prices", () => {
  const player = createPlayer({ points: 100 });
  const items = CacheDefinitions.getEnumValues(840);
  const slot = [...items].find(([, item]) => item === 4160)[0]; // broad arrows
  Rewards.buy({ player, slot, opId: 2 });
  assert.deepEqual(player.inventory, [[4160, 250]]);
  assert.equal(varbit(player, "slayer_points"), 65);
});

test("rewards: the buttons answer only while the rewards are open at a master", () => {
  const buttons = new Map();
  Rewards.attach({ onCustomEvent() {}, onInterfaceActionButton: (id, fn) => buttons.set(id, fn) });
  const player = createPlayer({ points: 100 });
  const slot = [...CacheDefinitions.getEnumValues(840)].find(([, item]) => item === 4160)[0];
  const buy = buttons.get((426 << 16) | 25);
  player.getInterfaceId = () => -1;
  buy({ player, slot, opId: 2 });
  assert.deepEqual(player.inventory, [], "closed: nothing bought");
  assert.equal(varbit(player, "slayer_points"), 100);
  player.getInterfaceId = () => 426;
  buy({ player, slot, opId: 2 });
  assert.deepEqual(player.inventory, [[4160, 250]], "open: bought");
});

const STORE = Rewards.SLOT.STORE;
const UNSTORE = Rewards.SLOT.UNSTORE;
const storedTask = (player) => ({
  count: varp(player, "if4"), task: varp(player, "if5"), boss: varp(player, "if6"), master: varbit(player, "slayer_master_stored"),
});

test("task storage: store, swap and unstore keep each task whole, free", () => {
  const player = createPlayer({ points: 100 });
  giveTask(player, 3, "Bloodveld", 44);
  Rewards.confirmClick({ player, slot: STORE });
  assert.equal(Tasks.current(player)?.taskId, taskId("Bloodveld"), "nothing stored without the unlock");

  setVarbit(player, "slayer_unlock_storage", 1);
  player.setAttribute("slayer:task-xp", 120);
  Rewards.confirmClick({ player, slot: STORE });
  assert.equal(Tasks.current(player), null, "stored: no current task");
  assert.deepEqual(storedTask(player), { count: 44, task: taskId("Bloodveld"), boss: 0, master: 3 });
  assert.equal(varbit(player, "slayer_points"), 100, "storing is free");

  giveTask(player, 5, "Drakes", 20);
  Rewards.confirmClick({ player, slot: STORE }); // Swap
  assert.equal(Tasks.current(player)?.taskId, taskId("Bloodveld"));
  assert.equal(Tasks.current(player)?.count, 44);
  assert.equal(Tasks.current(player)?.masterId, 3);
  assert.equal(player.getAttribute("slayer:task-xp"), 120, "the stored task's XP comes back with it");
  assert.deepEqual(storedTask(player), { count: 20, task: taskId("Drakes"), boss: 0, master: 5 });

  Rewards.confirmClick({ player, slot: UNSTORE });
  assert.equal(Tasks.current(player)?.taskId, taskId("Bloodveld"), "unstore needs no current task");
  Tasks.clear(player);
  Rewards.confirmClick({ player, slot: UNSTORE });
  assert.equal(Tasks.current(player)?.taskId, taskId("Drakes"));
  assert.equal(Tasks.current(player)?.count, 20);
  assert.deepEqual(storedTask(player), { count: 0, task: 0, boss: 0, master: 0 });
  assert.equal(player.getAttribute("slayer:stored-task"), null);
  assert.equal(varbit(player, "slayer_points"), 100);
});

test("task storage: a stored boss task keeps its boss and modifier", () => {
  const player = createPlayer();
  setVarbit(player, "slayer_unlock_storage", 1);
  const [bossId] = [...Data.get().bosses.keys()];
  giveTask(player, 10, "Bloodveld", 7);
  player.getPacketSender().sendConfig(CacheDefinitions.getVarpId("slayer_target"), Data.BOSS_TASK_ID);
  setVarbit(player, "slayer_target_bossid", bossId);
  setVarbit(player, "slayer_modifier_id", 5);
  setVarbit(player, "slayer_modifier_value", 30);
  Rewards.confirmClick({ player, slot: STORE });
  assert.equal(storedTask(player).boss, bossId);
  assert.equal(varbit(player, "slayer_target_bossid"), 0);
  assert.equal(varbit(player, "slayer_modifier_id"), 0);
  Rewards.confirmClick({ player, slot: UNSTORE });
  assert.equal(Tasks.current(player)?.bossId, bossId);
  assert.deepEqual(Tasks.current(player)?.modifier, { id: 5, value: 30, negative: false });
});

test("the task list: rows are the master's tasks; Block takes a slot, refusals say why", () => {
  const player = createPlayer({ points: 500 });
  player.getPacketSender().sendConfig(101, 100); // two block slots
  setVarbit(player, "slayer_master_in_focus", 7); // Krystilia, blocks cost 100
  const tasks = master(7).tasks;
  const slotOf = (name) => tasks.findIndex((entry) => entry.task.displayName === name);

  Rewards.listClick({ player, slot: slotOf("Black Demons") });
  assert.equal(player.prompt.title, "Select an option");
  assert.deepEqual(player.prompt.pairs.filter((value) => typeof value === "string"), ["Block Black Demons (100 points)", "Don't Block"]);
  player.prompt.pairs[3](); // Don't Block
  assert.equal(varbit(player, "slayer_blocked_krystilia_1"), 0);
  assert.equal(varbit(player, "slayer_points"), 500);

  Rewards.listClick({ player, slot: slotOf("Black Demons") });
  player.prompt.pairs[1](); // Block
  assert.equal(varbit(player, "slayer_blocked_krystilia_1"), taskId("Black Demons"));
  assert.equal(varbit(player, "slayer_points"), 400);
  assert.equal(player.messages.at(-1), "<col=ef1020>Black Demons</col> has been blocked.");

  player.prompt = null;
  Rewards.listClick({ player, slot: slotOf("Black Demons") });
  assert.equal(player.prompt, null);
  assert.equal(player.messages.at(-1), "This task is currently blocked.");

  setVarbit(player, "slayer_blocked_krystilia_2", taskId("Ice Giants"));
  Rewards.listClick({ player, slot: slotOf("Hill Giants") });
  player.prompt.pairs[1]();
  assert.equal(player.messages.at(-1), "You do not have any available slots in which to block this task.");
  assert.equal(varbit(player, "slayer_points"), 400);

  const low = createPlayer({ points: 500, slayer: 1 });
  setVarbit(low, "slayer_master_in_focus", 7);
  low.prompt = null;
  Rewards.listClick({ player: low, slot: slotOf("Bloodveld") }); // needs 50 Slayer
  assert.equal(low.prompt, null);
  assert.equal(low.messages.at(-1), "This master cannot currently assign you this task.");
});

test("slayer:grant-points and slayer:current-task", () => {
  const player = createPlayer();
  handlers.events.get("slayer:grant-points")[0]({ player, points: 30 });
  assert.equal(varbit(player, "slayer_points"), 30);
  const noTask = { player, task: null };
  handlers.events.get("slayer:current-task")[0](noTask);
  assert.equal(noTask.task, null);
  assert.equal(noTask.points, 30, "points are available even without a current task");
  giveTask(player, 8, Data.get().taskById.get(Data.npcTaskId(npcNamed("Kalphite Worker").getId())).displayName, 5);
  const request = { player, task: null };
  handlers.events.get("slayer:current-task")[0](request);
  assert.equal(request.task.master, 8);
  assert.equal(request.task.name, "kalphites");
  assert.equal(request.points, 30);
});

test("every Slayer data name is a cache NPC", () => {
  const names = new Set();
  const count = CacheDefinitions.getCounts().npcs;
  for (let id = 0; id < count; id++) {
    const name = CacheDefinitions.getNpc(id)?.name;
    if (name) names.add(name.toLowerCase());
  }
  const gear = require("../plugins/skills/data/slayer-gear.json");
  const finishers = require("../plugins/skills/data/slayer-finishers.json");
  const superiors = require("../plugins/skills/data/slayer-superiors.json");
  const all = [
    ...gear.monsters.flatMap((monster) => monster.names), ...gear.immune.names,
    ...finishers.finishers.flatMap((finisher) => finisher.names),
    ...Object.entries(superiors.superiors).flat(),
  ];
  assert.deepEqual(all.filter((name) => !names.has(name.toLowerCase())), []);
});

function equip(player, slots) {
  const items = [];
  for (const [slot, id] of Object.entries(slots)) items[slot] = { getId: () => id };
  player.getEquipment = () => ({ getItems: () => items });
  player.getCombat = () => ({ getSelectedSpell: () => null });
  return player;
}

test("protective gear: a dust devil hits a bare face for 16 and drains", () => {
  const player = equip(createPlayer(), {});
  const devil = npcNamed("Dust devil");
  devil.isPlayer = () => false;
  player.isNpc = () => false;
  const roll = { attacker: devil, target: player, forceAccurate: false };
  Equipment.hitRoll(roll);
  assert.equal(roll.forceAccurate, true);
  let damage = 3;
  Equipment.incomingDamage(player, { setDamage: (value) => { damage = value; } }, { attacker: devil });
  assert.equal(damage, 16);
  // It never lowers a bigger hit (the Leagues VI Echo Thermonuclear smoke devil's 48-62 shots).
  let big = 52;
  Equipment.incomingDamage(player, { getDamage: () => big, setDamage: (value) => { big = value; } }, { attacker: devil });
  assert.equal(big, 52, "a hit above the unprotected max stands");

  const masked = equip(createPlayer(), { 0: 4164 }); // facemask
  const safe = { attacker: devil, target: masked, forceAccurate: false };
  Equipment.hitRoll(safe);
  assert.equal(safe.forceAccurate, false);
  const helmet = equip(createPlayer(), { 0: core.ItemIdentifiers.SLAYER_HELMET });
  assert.equal(Equipment.protectedFrom(helmet, Equipment.GEAR.monsters[0]), true, "a Slayer helmet covers earmuffs");
});

test("a Slayer helmet shields from sourhogs once A Porcine of Interest is complete", () => {
  const sourhog = Equipment.GEAR.monsters.find((monster) => monster.names.includes("Sourhog"));
  assert.ok(sourhog, "the Sourhog protection rule is loaded");
  let complete = false;
  handlers.events.set("quest:is-complete", [(request) => {
    if (request.key === "a_porcine_of_interest") request.complete = complete;
  }]);
  try {
    const helmeted = equip(createPlayer(), { 0: core.ItemIdentifiers.SLAYER_HELMET });
    assert.equal(Equipment.protectedFrom(helmeted, sourhog), false, "before the quest a helmet has no goggles");
    complete = true;
    assert.equal(Equipment.protectedFrom(helmeted, sourhog), true, "after the quest every helmet carries them");
    // The goggles themselves protect whether or not a helmet is worn, and before the quest.
    const goggled = equip(createPlayer(), { 0: core.ItemIdentifiers.REINFORCED_GOGGLES });
    assert.equal(Equipment.protectedFrom(goggled, sourhog), true);
  } finally {
    handlers.events.delete("quest:is-complete");
  }
});

test("every recolour of the Slayer helmet protects like the plain one", () => {
  const ids = core.ItemIdentifiers;
  const banshee = Equipment.GEAR.monsters[0];
  for (const id of [ids.RED_SLAYER_HELMET, ids.RED_SLAYER_HELMET_I_, ids.HYDRA_SLAYER_HELMET]) {
    assert.equal(Equipment.protectedFrom(equip(createPlayer(), { 0: id }), banshee), true, `item ${id}`);
  }
  assert.equal(Equipment.protectedFrom(equip(createPlayer(), { 0: 4164 }), banshee), false, "a facemask is no earmuffs");
});

function gearVictim(slots, hitpoints = 99) {
  const current = new Map([["ATTACK", 99], ["DEFENCE", 99], ["STRENGTH", 99]]);
  const player = equip(createPlayer(), slots);
  player.isNpc = () => false;
  player.getHitpoints = () => hitpoints;
  const said = [];
  player.forceChat = (text) => said.push(text);
  player.said = said;
  player.current = current;
  player.getSkillManager = () => ({
    getMaxLevel: (skill) => (skill === Skill.HITPOINTS ? hitpoints : 99),
    getCurrentLevel: (skill) => current.get(skill.getName?.().toUpperCase?.()) ?? 99,
    setCurrentLevel: (skill, level) => current.set(skill.getName?.().toUpperCase?.(), level),
  });
  return player;
}

function landedHit(monsterName, player) {
  const monster = npcNamed(monsterName);
  monster.isPlayer = () => false;
  const roll = { attacker: monster, target: player, forceAccurate: false };
  Equipment.hitRoll(roll);
  const damage = { value: 2, setDamage(v) { this.value = v; } };
  Equipment.incomingDamage(player, damage, { attacker: monster });
  Equipment.hitResolved({ attacker: monster, target: player });
  return { roll, damage: damage.value };
}

test("a sourhog without reinforced goggles hits 20-30, drains Attack and Defence by 90% and the player shouts", () => {
  const player = gearVictim({});
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const { roll, damage } = landedHit("Sourhog", gearVictim({}));
    assert.equal(roll.forceAccurate, true);
    seen.add(damage);
  }
  assert.ok([...seen].every((damage) => damage >= 20 && damage <= 30) && seen.size > 1, [...seen].join());
  landedHit("Sourhog", player);
  assert.equal(player.current.get("ATTACK"), 10);
  assert.equal(player.current.get("DEFENCE"), 10);
  assert.equal(player.current.get("STRENGTH"), 99, "only Attack and Defence drain");
  assert.equal(player.said[0], "Argh! My eyes!");
  // A helmet carries the goggles' protection once A Porcine of Interest is complete (Wiki,
  // A Porcine of Interest: "Existing slayer helmets will have reinforced goggles added to them").
  handlers.events.set("quest:is-complete", [(request) => {
    if (request?.key === "a_porcine_of_interest") request.complete = true;
  }]);
  try {
    for (const slots of [{ 0: core.ItemIdentifiers.REINFORCED_GOGGLES }, { 0: core.ItemIdentifiers.RED_SLAYER_HELMET_I_ }]) {
      const safe = gearVictim(slots);
      const { roll, damage } = landedHit("Sourhog", safe);
      assert.equal(roll.forceAccurate, false);
      assert.equal(damage, 2);
      assert.equal(safe.current.get("ATTACK"), 99);
      assert.deepEqual(safe.said, []);
    }
  } finally {
    handlers.events.delete("quest:is-complete");
  }
});

test("a sourhog drains 90% of the current level, boosted or already drained", () => {
  const boosted = gearVictim({});
  boosted.current.set("ATTACK", 118);
  landedHit("Sourhog", boosted);
  assert.equal(boosted.current.get("ATTACK"), 12, "118 - floor(118 * 0.9)");
  const drained = gearVictim({});
  drained.current.set("DEFENCE", 10);
  landedHit("Sourhog", drained);
  assert.equal(drained.current.get("DEFENCE"), 1, "10 - 9");
});

test("a fever spider without Slayer gloves hits for 12.5% of the Hitpoints level", () => {
  const bare = gearVictim({}, 99);
  assert.equal(landedHit("Fever spider", bare).damage, 12);
  assert.equal(landedHit("Fever spider", gearVictim({}, 10)).damage, 1);
  const gloved = gearVictim({ 9: core.ItemIdentifiers.SLAYER_GLOVES_2 });
  const { roll, damage } = landedHit("Fever spider", gloved);
  assert.equal(roll.forceAccurate, false);
  assert.equal(damage, 2);
});

test("kurask only take damage from leaf-bladed weapons", () => {
  const kurask = npcNamed("Kurask");
  const hitWith = (weapon) => {
    const player = equip(createPlayer(), { 3: weapon });
    let damage = 20;
    const hit = {
      getAttacker: () => player,
      getCombatType: () => core.CombatType.MELEE,
      setTotalDamage: (value) => { damage = value; },
    };
    player.getAsPlayer = () => player;
    Equipment.npcHit({ npc: kurask, hit });
    return damage;
  };
  assert.equal(hitWith(4587), 0, "a dragon scimitar does nothing");
  assert.equal(hitWith(core.ItemIdentifiers.LEAF_BLADED_SWORD), 20);
});

// Wiki (Harpie Bug Swarm): a lit bug lantern "is required to damage these monsters (the lantern must be lit and
// equipped)".
test("a harpie bug swarm only takes damage while a lit bug lantern is worn", () => {
  const swarm = npcNamed("Harpie Bug Swarm");
  const hitWearing = (slots) => {
    const player = equip(createPlayer(), slots);
    let damage = 20;
    const hit = { getAttacker: () => player, getCombatType: () => core.CombatType.MELEE, setTotalDamage: (value) => { damage = value; } };
    player.getAsPlayer = () => player;
    Equipment.npcHit({ npc: swarm, hit });
    return damage;
  };
  assert.equal(hitWearing({ 3: 4587 }), 0, "no lantern: no damage");
  assert.equal(hitWearing({ 3: 4587, 5: core.ItemIdentifiers.UNLIT_BUG_LANTERN }), 0, "an unlit lantern does nothing");
  assert.equal(hitWearing({ 3: 4587, 5: core.ItemIdentifiers.LIT_BUG_LANTERN }), 20, "a lit lantern worn: the hit lands");
});

test("a gargoyle waits at 0 hitpoints for the rock hammer", () => {
  const player = createPlayer();
  player.inventory.push([4162, 1]);
  const gargoyle = npcNamed("Gargoyle");
  const attributes = new Map();
  let hitpoints = 0;
  Object.assign(gargoyle, {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getHitpoints: () => hitpoints,
    setHitpoints: (value) => { hitpoints = value; },
    getCombat: () => ({ getKiller: () => player }),
  });
  player.performAnimation = () => {};
  const event = { npc: gargoyle, preventDeath: false };
  Finishers.beforeDeath(event);
  assert.equal(event.preventDeath, true, "no Gargoyle Smasher: it stays up");

  hitpoints = 12;
  const early = { player, target: gargoyle, itemId: 4162, handled: false };
  Finishers.itemOnNpc(early);
  assert.equal(player.messages.at(-1), "The gargoyle isn't weak enough to be affected by the rock hammer.");
  hitpoints = 6;
  Finishers.itemOnNpc({ player, target: gargoyle, itemId: 4162, handled: false });
  assert.equal(player.messages.at(-1), "The gargoyle cracks apart.");
  const after = { npc: gargoyle, preventDeath: false };
  Finishers.beforeDeath(after);
  assert.equal(after.preventDeath, false);

  Rewards.setUnlockBit(player, 0, true);
  const fresh = npcNamed("Gargoyle");
  Object.assign(fresh, { getAttribute: () => undefined, setAttribute() {}, getCombat: () => ({ getKiller: () => player }) });
  const auto = { npc: fresh, preventDeath: false };
  Finishers.beforeDeath(auto);
  assert.equal(auto.preventDeath, false, "Gargoyle Smasher with a hammer finishes it");

  // Wiki (Gargoyle, Granite hammer): the granite hammer smashes it by itself while wielded, with
  // no Gargoyle Smasher unlock and no hammer in the pack.
  const wieldedPlayer = equip(createPlayer(), { 3: 21742 });
  wieldedPlayer.performAnimation = () => {};
  const smashed = npcNamed("Gargoyle");
  Object.assign(smashed, {
    getAttribute: () => undefined, setAttribute() {},
    getHitpoints: () => 0, setHitpoints() {},
    getCombat: () => ({ getKiller: () => wieldedPlayer }),
  });
  const wielded = { npc: smashed, preventDeath: false };
  Finishers.beforeDeath(wielded);
  assert.equal(wielded.preventDeath, false, "a wielded granite hammer smashes a gargoyle without the unlock");
  assert.equal(wieldedPlayer.messages.at(-1), "The gargoyle cracks apart.");
  assert.equal(wieldedPlayer.inventory.length, 0, "the wielded hammer is not an inventory item");

  // The granite maul is not a finishing item (Wiki: Gargoyle lists rock/granite hammer and
  // thrownhammer only), so a maul-wielding player without the unlock still leaves it waiting.
  const mauledPlayer = equip(createPlayer(), { 3: 4153 });
  const mauled = npcNamed("Gargoyle");
  Object.assign(mauled, {
    getAttribute: () => undefined, setAttribute() {},
    getCombat: () => ({ getKiller: () => mauledPlayer }),
  });
  const maul = { npc: mauled, preventDeath: false };
  Finishers.beforeDeath(maul);
  assert.equal(maul.preventDeath, true, "a granite maul alone does not finish it");
});

test("a bag of salt or ice cooler is consumed when used too early, and salt works from 4 hitpoints", () => {
  const player = createPlayer();
  player.performAnimation = () => {};
  const cases = [["Rockslug", 4161, 4, 5], ["Desert Lizard", 6696, 4, 5]];
  for (const [name, item, threshold, early] of cases) {
    player.inventory.push([item, 2]);
    const npc = npcNamed(name);
    let hitpoints = early;
    Object.assign(npc, {
      getAttribute: () => undefined, setAttribute() {},
      getHitpoints: () => hitpoints, setHitpoints: (value) => { hitpoints = value; },
      getCombat: () => ({ getKiller: () => player }),
    });
    Finishers.itemOnNpc({ player, target: npc, itemId: item, handled: false });
    assert.match(player.messages.at(-1), /isn't weak enough/, name);
    assert.equal(player.inventory.filter(([id]) => id === item).reduce((n, [, a]) => n + a, 0), 1, `${name}: the early use is consumed`);
    hitpoints = threshold;
    Finishers.itemOnNpc({ player, target: npc, itemId: item, handled: false });
    assert.equal(player.messages.at(-1), require("../plugins/skills/data/slayer-finishers.json").finishers.find((f) => f.names.includes(name)).finished, name);
    assert.equal(player.inventory.filter(([id]) => id === item).length, 0, `${name}: the finishing use is consumed`);
  }
});

test("a rock hammer cracks a gargoyle at 8 hitpoints or lower, not 9 (Wiki: Gargoyle; 9 is the Gargoyle Smasher perk's)", () => {
  const player = createPlayer();
  player.inventory.push([4162, 1]);
  player.performAnimation = () => {};
  const gargoyle = npcNamed("Gargoyle");
  let hitpoints = 9;
  Object.assign(gargoyle, {
    getAttribute: () => undefined, setAttribute() {},
    getHitpoints: () => hitpoints, setHitpoints: (value) => { hitpoints = value; },
    getCombat: () => ({ getKiller: () => player }),
  });
  Finishers.itemOnNpc({ player, target: gargoyle, itemId: 4162, handled: false });
  assert.equal(player.messages.at(-1), "The gargoyle isn't weak enough to be affected by the rock hammer.");
  hitpoints = 8;
  Finishers.itemOnNpc({ player, target: gargoyle, itemId: 4162, handled: false });
  assert.equal(player.messages.at(-1), "The gargoyle cracks apart.");
});

test("the rock hammer also finishes the Grotesque Guardians, each with its own line ('Dusk cracks apart.')", () => {
  const player = createPlayer();
  player.inventory.push([4162, 1]);
  player.performAnimation = () => {};
  const finishers = require("../plugins/skills/data/slayer-finishers.json").finishers;
  for (const name of ["Dusk", "Dawn"]) {
    const guardian = npcNamed(name);
    let hitpoints = 6;
    Object.assign(guardian, {
      getAttribute: () => undefined, setAttribute() {},
      getHitpoints: () => hitpoints, setHitpoints: (value) => { hitpoints = value; },
      getCombat: () => ({ getKiller: () => player }),
    });
    const event = { player, target: guardian, itemId: 4162, handled: false };
    Finishers.itemOnNpc(event);
    assert.equal(event.handled, true, name);
    assert.equal(player.messages.at(-1), finishers.find((f) => f.names.includes(name)).finished, name);
    assert.equal(player.messages.at(-1), `${name} cracks apart.`, name);
  }
});

test("superiors: Bigger and Badder spawns one 1 time in 200, worth ten times its hitpoints", () => {
  const player = createPlayer();
  const bloodveld = npcNamed("Bloodveld");
  assert.equal(Superiors.taskKill({ player, npc: bloodveld }, () => 0), null, "locked");
  Rewards.setUnlockBit(player, 35, true);
  assert.equal(Superiors.taskKill({ player, npc: bloodveld }, () => 0.5), null);
  assert.ok(Superiors.taskKill({ player, npc: bloodveld }, () => 0));
  assert.equal(CacheDefinitions.getNpc(spawned.at(-1).id).name, "Insatiable Bloodveld");
  assert.equal(player.messages.at(-1), "<col=ff0000>A superior foe has appeared...</col>");
  const superior = npcNamed("Insatiable Bloodveld");
  Superiors.npcKilled({ killer: player, npc: superior });
  assert.equal(player.xp.at(-1)[1], superior.getDefinition().getHitpoints() * 10);
});

// Wiki (Superior slayer monster, oldid 15413774): the Cockathrice and Nechryarch rows each span two monsters, and the
// Moonlight Cockatrice and Greater Nechryael pages say they share the normal monster's superior.
test("superiors: a Moonlight Cockatrice brings a Cockathrice and a Greater Nechryael a Nechryarch", () => {
  const player = createPlayer();
  Rewards.setUnlockBit(player, 35, true);
  for (const [monster, superior, normal] of [
    ["Moonlight Cockatrice", "Cockathrice", "Cockatrice"],
    ["Greater Nechryael", "Nechryarch", "Nechryael"],
  ]) {
    assert.ok(Superiors.taskKill({ player, npc: npcNamed(monster) }, () => 0), monster);
    assert.equal(CacheDefinitions.getNpc(spawned.at(-1).id).name, superior, monster);
    // The superior's normal monster stays the one listed first (unique chance, ::superior).
    assert.equal(CacheDefinitions.getNpc(Superiors.normalIdOf(npcNamed(superior))).name, normal, superior);
  }
});

// Wiki (Superior slayer monster): a guaranteed Larran's key only "on-task in the Wilderness Slayer Cave".
test("a Krystilia superior is a guaranteed Larran's key only in the Wilderness Slayer Cave", () => {
  const larran = { denominator: Keys.larranDenominator, caveBoost: true };
  const cave = { getX: () => 3400, getY: () => 10100, getZ: () => 0 };
  const outside = { getX: () => 3100, getY: () => 3700, getZ: () => 0 };
  assert.equal(Keys.chance(larran, npcNamed("Insatiable Bloodveld", cave)), 1, "in the cave");
  assert.ok(Keys.chance(larran, npcNamed("Insatiable Bloodveld", outside)) < 1, "elsewhere it rolls");
  assert.equal(Keys.chance({ denominator: Keys.brimstoneDenominator }, npcNamed("Insatiable Bloodveld", outside)), 1,
    "a Konar superior's brimstone key stays guaranteed");
});

test("keys: brimstone on Konar's tasks, Larran's on Krystilia's, by combat level", () => {
  assert.deepEqual([1, 50, 99, 100, 200, 349, 350, 1000].map(Keys.brimstoneDenominator), [2060, 600, 100, 100, 80, 51, 50, 50]);
  assert.deepEqual([1, 40, 80, 81, 200, 350, 351].map(Keys.larranDenominator), [1972, 580, 100, 100, 77, 50, 50]);
  const placed = () => emitted.filter(([name]) => name === "npc-drops:place").map(([, event]) => event.drops[0].itemId);
  const before = placed().length;
  const player = createPlayer();
  const bloodveld = npcNamed("Bloodveld");
  giveTask(player, 3, "Bloodveld", 5);
  Keys.taskKill({ player, npc: bloodveld }, () => 0);
  assert.equal(placed().length, before, "Vannaka's tasks drop no keys");
  giveTask(player, 8, "Bloodveld", 5);
  const level = bloodveld.getDefinition().getCombatLevel();
  const expected = (1 / Keys.brimstoneDenominator(level)) * 1.2;
  assert.ok(Math.abs(Keys.chance({ denominator: Keys.brimstoneDenominator }, bloodveld) - expected) < 1e-12, "Slayer level: 20% more");
  Keys.taskKill({ player, npc: bloodveld }, () => expected + 0.001);
  assert.equal(placed().length, before);
  Keys.taskKill({ player, npc: bloodveld }, () => 0);
  assert.equal(placed().at(-1), CacheDefinitions.getObjId("konar_key"));
  Keys.taskKill({ player, npc: npcNamed("Insatiable Bloodveld") }, () => 0.999);
  assert.equal(placed().length, before + 2, "a superior always drops one");
  giveTask(player, 7, "Bears", 5);
  Keys.taskKill({ player, npc: npcNamed("Grizzly bear", { getX: () => 3100, getY: () => 3700, getZ: () => 0 }) }, () => 0);
  assert.deepEqual(placed().slice(-2), ["slayer_wilderness_key", "slayer_enchantment"].map((name) => CacheDefinitions.getObjId(name)));
  const larran = { denominator: Keys.larranDenominator, caveBoost: true };
  const bear = (x, y) => npcNamed("Grizzly bear", { getX: () => x, getY: () => y, getZ: () => 0 });
  assert.ok(Math.abs(Keys.chance(larran, bear(3385, 10100)) / Keys.chance(larran, bear(3100, 3700)) - 1.15) < 1e-12, "Wilderness Slayer Cave: 15% more");
});

// Wiki (Slayer's enchantment, from Mod Ash): 1/(320 - floor(0.8 x hitpoints)) with hitpoints counted to 300, 1/30 from
// a boss. The pages' own figures: a level 130 bandit 1/196, an ent 1/236, a Wilderness Slayer Cave ankou 1/240.
test("the Slayer's enchantment: by hitpoints on Krystilia's tasks, 1 in 30 from a boss, on a roll of its own", () => {
  assert.deepEqual([6605, 6594, 7864].map((id) => Keys.enchantmentDenominator(npc(id))), [196, 236, 240]);
  for (const id of [2054, 6505, 6609, 6610, 6611, 6612, 6615, 6618, 6619, 11992, 11993, 11994, 11998]) {
    assert.equal(Keys.enchantmentDenominator(npc(id)), 30, `${id} ${CacheDefinitions.getNpc(id).name}`);
  }
  const withHitpoints = (hitpoints) => ({ getId: () => 6605, getDefinition: () => ({ getHitpoints: () => hitpoints }) });
  assert.deepEqual([1, 111, 300, 650].map((hitpoints) => Keys.enchantmentDenominator(withHitpoints(hitpoints))), [320, 232, 80, 80]);

  const placed = () => emitted.filter(([name]) => name === "npc-drops:place").map(([, event]) => event.drops[0].itemId);
  const enchantment = CacheDefinitions.getObjId("slayer_enchantment");
  const player = createPlayer();
  const bandit = npc(6605, { getX: () => 3035, getY: () => 3703, getZ: () => 0 });
  // The key's roll fails, the enchantment's is on either side of its chance.
  const rolls = (...values) => () => values.shift();
  giveTask(player, 7, "Bandits", 5);
  let before = placed().length;
  Keys.taskKill({ player, npc: bandit }, rolls(0.999, 1 / 196 - 1e-9));
  assert.deepEqual(placed().slice(before), [enchantment], "without the key");
  before = placed().length;
  Keys.taskKill({ player, npc: bandit }, rolls(0.999, 1 / 196 + 1e-9));
  Keys.taskKill({ player, npc: bandit, offTask: true }, () => 0);
  Keys.taskKill({ player, npc: bandit, loot: false }, () => 0);
  giveTask(player, 3, "Bandits", 5);
  Keys.taskKill({ player, npc: bandit }, () => 0);
  assert.equal(placed().length, before, "over its chance, off task, another player's loot, Vannaka's task");
});

test("drop tables no longer hand out slayer keys or enchantments on every kill", () => {
  const NpcDrops = require("../plugins/npcs/NpcDrops.plugin");
  NpcDrops._test.loadDrops();
  const keys = new Set(["konar_key", "slayer_wilderness_key", "slayer_enchantment"].map((name) => CacheDefinitions.getObjId(name)));
  for (const tables of NpcDrops._test.tablesByNpc.values()) {
    for (const table of tables) {
      for (const entry of [...(table.entries ?? []), ...(table.tertiary ?? [])]) assert.ok(!keys.has(entry.item_id), table.label);
    }
  }
});

test("::completetask finishes the task with its points and streak", () => {
  const player = createPlayer();
  setVarbit(player, "slayer_tasks_completed", 9);
  giveTask(player, 3, "Bloodveld", 40);
  commands.completetask({ player });
  assert.equal(Tasks.current(player), null);
  assert.equal(varbit(player, "slayer_tasks_completed"), 10);
  assert.equal(varbit(player, "slayer_points"), 40, "the 10th task: Vannaka's 8 x 5");
  commands.completetask({ player });
  assert.equal(player.messages.at(-1), "You don't have a Slayer task.");
});

test("::slayerpoints sets the points; ::clearunlocks locks everything again", () => {
  const player = createPlayer();
  commands.slayerpoints({ player, parts: ["slayerpoints", "500"] });
  assert.equal(varbit(player, "slayer_points"), 500);
  commands.slayerpoints({ player, parts: ["slayerpoints", "abc"] });
  assert.match(player.messages.at(-1), /^Usage/);
  assert.equal(varbit(player, "slayer_points"), 500);

  Rewards.setUnlockBit(player, 5, true);
  Rewards.setUnlockBit(player, 40, true);
  Rewards.setUnlockBit(player, 66, true);
  setVarbit(player, "slayer_toggleoff_superiormobs", 1);
  commands.clearunlocks({ player });
  assert.equal(varp(player, "slayer_rewards_unlocks"), 0);
  assert.equal(varp(player, "slayer_rewards_unlocks1"), 0);
  assert.equal(varp(player, "slayer_rewards_unlocks2"), 0);
  assert.equal(varbit(player, "slayer_toggleoff_superiormobs"), 0);
  assert.equal(varbit(player, "slayer_points"), 500, "points stay");
});

test("Stop the Wyvern and the longer revenant tasks stop applying once toggled off on the Rewards screen", () => {
  const player = createPlayer();
  const entryOf = (name) => [...Data.get().masters.values()].flatMap((m) => m.tasks.map((entry) => [m, entry])).find(([, entry]) => entry.task.displayName === name);
  const [wyvernMaster, wyverns] = entryOf("Fossil Island Wyverns");
  const [, revenants] = entryOf("Revenants");
  const unbought = Tasks.eligible(player, wyvernMaster, wyverns, new Set());
  assert.equal(unbought, true, "the fixture can be given fossil wyverns");
  const baseRevenants = Tasks.rollAmount(player, revenants, 0, () => 0);
  Rewards.setUnlockBit(player, 43, true);
  Rewards.setUnlockBit(player, 53, true);
  assert.equal(Tasks.eligible(player, wyvernMaster, wyverns, new Set()), false, "Stop the Wyvern blocks them");
  assert.equal(Tasks.rollAmount(player, revenants, 0, () => 0), revenants.task.extension.min, "the longer revenant range");
  setVarbit(player, "slayer_toggleoff_fossilwyvernblock", 1);
  setVarbit(player, "slayer_toggleoff_longerrevenants", 1);
  assert.equal(Tasks.eligible(player, wyvernMaster, wyverns, new Set()), unbought, "toggled off: as if never bought");
  assert.equal(Tasks.rollAmount(player, revenants, 0, () => 0), baseRevenants, "toggled off: the normal revenant range");
  Rewards.setUnlockBit(player, 43, false);
  Rewards.setUnlockBit(player, 53, false);
  setVarbit(player, "slayer_toggleoff_fossilwyvernblock", 0);
  setVarbit(player, "slayer_toggleoff_longerrevenants", 0);
});

test("::superior spawns the current task's superior", () => {
  const player = createPlayer();
  player.getLocation = () => ({ getX: () => 3200, getY: () => 3200, getZ: () => 0 });
  commands.superior({ player });
  assert.equal(player.messages.at(-1), "You don't have a Slayer task.");
  giveTask(player, 3, "Bloodveld", 10);
  commands.superior({ player });
  assert.equal(CacheDefinitions.getNpc(spawned.at(-1).id).name, "Insatiable Bloodveld");
  assert.deepEqual([spawned.at(-1).x, spawned.at(-1).y], [3201, 3200]);
  giveTask(player, 1, "Goblins", 10);
  commands.superior({ player });
  assert.equal(player.messages.at(-1), "Your task has no superior monster.");
});

/** Answers quest:is-complete / quest:is-started from a player's `quests` map ({ key: "complete" | "started" }). */
function withQuests(run) {
  const answer = (field, done) => (request) => {
    const state = request.player.quests?.[request.key];
    if (state !== undefined) request[field] = done(state);
  };
  handlers.events.set("quest:is-complete", [answer("complete", (state) => state === "complete")]);
  handlers.events.set("quest:is-started", [answer("started", (state) => state === "complete" || state === "started")]);
  try {
    run();
  } finally {
    handlers.events.delete("quest:is-complete");
    handlers.events.delete("quest:is-started");
  }
}

test("tasks behind a quest aren't assigned without it (#504)", () => {
  withQuests(() => {
    const player = createPlayer();
    player.quests = { priest_in_peril: "not started", fairytale_ii_cure_a_queen: "not started" };
    for (let i = 0; i < 300; i++) {
      Tasks.clear(player);
      Tasks.assign(player, master(3), Math.random);
      const name = Tasks.current(player).task.displayName;
      assert.ok(!["Ghouls", "Werewolves", "Vampyres", "Abyssal Demons"].includes(name), `${name} needs Priest in Peril`);
    }
    assert.equal(Tasks.meetsQuests(player, taskId("Ghouls")), false);
    player.quests.priest_in_peril = "complete";
    assert.equal(Tasks.meetsQuests(player, taskId("Ghouls")), true);
    assert.equal(Tasks.meetsQuests(player, taskId("Werewolves")), true);
  });
});

test("Abyssal demons need either quest; partly-done quests only need starting", () => {
  withQuests(() => {
    const player = createPlayer();
    player.quests = { priest_in_peril: "not started", fairytale_ii_cure_a_queen: "complete", dragon_slayer_i: "started" };
    assert.equal(Tasks.meetsQuests(player, taskId("Abyssal Demons")), true);
    assert.equal(Tasks.meetsQuests(player, taskId("Blue Dragons")), true, "Dragon Slayer I started is enough");
    player.quests.dragon_slayer_i = "not started";
    assert.equal(Tasks.meetsQuests(player, taskId("Blue Dragons")), false);
    assert.equal(Tasks.meetsQuests(player, taskId("Goblins")), true, "no quest");
    // Wiki (Slayer task/Brine rats): "completion of Olaf's Quest"; only the cavern needs it partly done.
    player.quests.olafs_quest = "started";
    assert.equal(Tasks.meetsQuests(player, taskId("Brine Rats")), false, "Olaf's Quest started is not enough");
    player.quests.olafs_quest = "complete";
    assert.equal(Tasks.meetsQuests(player, taskId("Brine Rats")), true);
  });
  // No quest plugin answering (a quest tsps doesn't have): the task isn't blocked.
  assert.equal(Tasks.meetsQuests(createPlayer(), taskId("Ghouls")), true);
});

test("every task quest names a task and a registered quest", () => {
  const fs = require("fs");
  const path = require("path");
  const dir = path.join(__dirname, "../plugins/quests/quests");
  const keys = new Set();
  for (const file of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith(".Quest.js")) continue;
    for (const match of fs.readFileSync(path.join(dir, file.name), "utf8").matchAll(/\bkey:\s*"([a-z0-9_]+)"/g)) keys.add(match[1]);
  }
  const taskQuests = require("../plugins/skills/data/slayer-masters.json").taskQuests;
  for (const [id, needs] of Object.entries(taskQuests)) {
    assert.equal(Data.get().taskById.get(Number(id))?.displayName, needs.task, `task ${id}`);
    for (const key of needs.any) assert.ok(keys.has(key), `${needs.task}: ${key} is a quest`);
  }
});

// --- Mortimer (rsprox captures: mortimer-and-task-completion)

const MORTIMER = Data.MORTIMER;
const sequence = (...values) => { let i = 0; return () => values[Math.min(i++, values.length - 1)]; };
const setVarp = (player, name, value) => player.getPacketSender().sendConfig(CacheDefinitions.getVarpId(name), value);
const entryFor = (name) => master(MORTIMER).tasks.find((entry) => entry.task.displayName === name);

test("Mortimer's modifiers come from the cache: ranges per task, unlocks per modifier", () => {
  const unlocks = Object.fromEntries([...Data.get().modifiers.values()].map((modifier) => [modifier.id, modifier.requirement]));
  assert.deepEqual(unlocks, { 1: 0, 2: 0, 3: 15, 4: 25, 5: 40 });
  assert.deepEqual(entryFor("Cave Crawlers").modifiers.find((range) => range.id === Data.MODIFIER.QUANTITY),
    { id: 2, min: 15, max: 30, negative: true });
  assert.deepEqual(entryFor("Aberrant Spectres").modifiers.find((range) => range.id === Data.MODIFIER.QUANTITY),
    { id: 2, min: 30, max: 80, negative: false });
});

test("Mortimer's modifier values are multiples of 5, from the modifiers the player has unlocked", () => {
  const range = { min: 30, max: 80 };
  assert.equal(Choice.steppedValue(range, () => 0), 30);
  assert.equal(Choice.steppedValue(range, () => 0.9999), 80);
  for (let i = 0; i < 50; i++) assert.equal(Choice.steppedValue(range, Math.random) % 5, 0);
  const player = createPlayer();
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(Choice.rollModifier(player, entryFor("Aberrant Spectres")).id);
  assert.deepEqual([...seen].sort(), [1, 2], "points and quantity only at first");
  setVarp(player, "slayer_mortimer_tasks_completed", 40);
  for (let i = 0; i < 400; i++) seen.add(Choice.rollModifier(player, entryFor("Aberrant Spectres")).id);
  assert.deepEqual([...seen].sort(), [1, 2, 3, 4, 5]);
});

test("Mortimer offers two different tasks, three after 50 of his tasks, and keeps the roll", () => {
  const player = createPlayer();
  assert.ok(Choice.open(player, master(MORTIMER)));
  const first = [1, 2, 3].map((n) => varbit(player, `slayer_choose_task_${n}`));
  assert.ok(first[0] && first[1] && first[0] !== first[1]);
  assert.equal(first[2], 0);
  assert.equal(varbit(player, "slayer_choose_rolled_master"), MORTIMER);
  assert.ok(varbit(player, "slayer_choose_task_1_modifier_id") > 0, "every choice has a modifier");
  assert.ok(Choice.open(player, master(MORTIMER)));
  assert.deepEqual([1, 2, 3].map((n) => varbit(player, `slayer_choose_task_${n}`)), first, "reopening doesn't roll again");
  assert.equal(Masters.assignmentLine(player, master(5)),
    "Hmm... It appears as though Mortimer has provided you with a task choice, you must go to them in order to pick.");

  commands.mortimertasks({ player, parts: ["mortimertasks", "60"] });
  assert.equal(varbit(player, "slayer_choose_rolled_master"), 0, "::mortimertasks drops the waiting roll");
  Choice.open(player, master(MORTIMER));
  assert.ok(varbit(player, "slayer_choose_task_3"), "rolled again, with a third choice");

  const veteran = createPlayer();
  setVarp(veteran, "slayer_mortimer_tasks_completed", 50);
  Choice.roll(veteran, master(MORTIMER));
  const three = [1, 2, 3].map((n) => varbit(veteran, `slayer_choose_task_${n}`));
  assert.equal(new Set(three).size, 3);
  assert.ok(!three.includes(0));
});

test("picking a task sets it with its modifier, as live does", () => {
  const player = createPlayer();
  Choice.roll(player, master(MORTIMER));
  setVarbit(player, "slayer_choose_task_2", taskId("Aberrant Spectres"));
  setVarbit(player, "slayer_choose_task_2_modifier_id", Data.MODIFIER.QUANTITY);
  setVarbit(player, "slayer_choose_task_2_modifier_value", 75);
  setVarbit(player, "slayer_choose_task_2_modifier_negative", 0);
  const before = emitted.length;
  Choice.pick({ player, action: 10 });
  const task = Tasks.current(player);
  assert.equal(task.taskId, taskId("Aberrant Spectres"));
  assert.equal(task.masterId, MORTIMER);
  assert.deepEqual(task.modifier, { id: 2, value: 75, negative: false });
  assert.equal(task.count, task.original + 75, "the base roll, then the modifier");
  assert.ok(task.original >= 80 && task.original <= 120);
  for (const name of ["slayer_choose_task_1", "slayer_choose_task_2", "slayer_choose_task_2_modifier_value", "slayer_choose_rolled_master"]) {
    assert.equal(varbit(player, name), 0, name);
  }
  assert.ok(emitted.slice(before).some(([name]) => name === "slayer:task-chosen"));

  const shorter = createPlayer();
  Choice.roll(shorter, master(MORTIMER));
  setVarbit(shorter, "slayer_choose_task_1", taskId("Cave Crawlers"));
  setVarbit(shorter, "slayer_choose_task_1_modifier_id", Data.MODIFIER.QUANTITY);
  setVarbit(shorter, "slayer_choose_task_1_modifier_value", 20);
  setVarbit(shorter, "slayer_choose_task_1_modifier_negative", 1);
  Choice.pick({ player: shorter, action: 0 });
  assert.equal(Tasks.current(shorter).count, Tasks.current(shorter).original - 20);
});

test("a Mortimer choice is picked only while his choice interface is open", () => {
  const buttons = new Map();
  Choice.attach({ onInterfaceActionButton: (id, fn) => buttons.set(id, fn) });
  const [content, button] = [...buttons][0]; // the choice content, registered first
  const player = createPlayer();
  Choice.roll(player, master(MORTIMER));
  player.getInterfaceId = () => -1;
  button({ player, action: 0 });
  assert.equal(Tasks.current(player), null, "closed: no task claimed");
  assert.ok(varbit(player, "slayer_choose_rolled_master"), "the roll waits");
  player.getInterfaceId = () => content >>> 16;
  button({ player, action: 0 });
  assert.equal(Tasks.current(player)?.masterId, MORTIMER, "open: picked");
});

test("completing a Mortimer task: his own streak and the points modifier (captured lines)", () => {
  const player = createPlayer({ points: 190 });
  giveTask(player, MORTIMER, "Cave Crawlers", 1);
  setVarp(player, "slayer_mortimer_tasks_completed", 1);
  setVarbit(player, "slayer_modifier_id", Data.MODIFIER.POINTS);
  setVarbit(player, "slayer_modifier_value", 5);
  kill(player, npcNamed("Cave crawler"));
  nextTick();
  assert.equal(varp(player, "slayer_mortimer_tasks_completed"), 2);
  assert.equal(varbit(player, "slayer_points"), 195);
  assert.equal(varbit(player, "slayer_tasks_completed"), 0, "not the standard streak");
  assert.equal(varbit(player, "slayer_modifier_id"), 0, "cleared with the task");
  assert.equal(player.messages.at(-1),
    "<col=ef1020>You've completed </col>2 Mortimer tasks<col=ef1020> and received </col>5 points<col=ef1020>, giving you a total of </col>195<col=ef1020>; return to a Slayer master.</col>");

  const plain = createPlayer({ points: 10 });
  giveTask(plain, MORTIMER, "Cave Crawlers", 1);
  setVarbit(plain, "slayer_modifier_id", Data.MODIFIER.CLUES);
  setVarbit(plain, "slayer_modifier_value", 50);
  kill(plain, npcNamed("Cave crawler"));
  nextTick();
  assert.equal(varbit(plain, "slayer_points"), 10);
  assert.equal(plain.messages.at(-1), "<col=ef1020>You've completed </col>1 Mortimer tasks<col=ef1020>; return to a Slayer master.</col>");
});

test("Mortimer's Slayer XP and clue modifiers", () => {
  const player = createPlayer();
  giveTask(player, MORTIMER, "Bloodveld", 10);
  setVarbit(player, "slayer_modifier_id", Data.MODIFIER.XP);
  setVarbit(player, "slayer_modifier_value", 25);
  const bloodveld = npcNamed("Bloodveld");
  kill(player, bloodveld);
  assert.equal(player.xp.at(-1)[1], bloodveld.getDefinition().getHitpoints() * 1.25);

  setVarbit(player, "slayer_modifier_id", Data.MODIFIER.CLUES);
  setVarbit(player, "slayer_modifier_value", 100);
  const chance = (name, npc) => {
    const request = { player, npc, rules: [] };
    for (const fn of handlers.events.get("npc-drops:tertiary-chance")) fn(request);
    return request.rules.filter((rule) => rule.pattern.test(name)).reduce((total, rule) => total * rule.multiplier, 1);
  };
  assert.equal(chance("Clue scroll (hard)", npcNamed("Bloodveld")), 2);
  assert.equal(chance("Long bone", npcNamed("Bloodveld")), 1, "only clue scrolls");
  assert.equal(chance("Clue scroll (hard)", npcNamed("Abyssal demon")), 1, "only on task");
});

test("superiors roll the unique tables, more often with Mortimer's modifier", () => {
  const hand = npcNamed("Crushing hand");
  assert.equal(Superiors.uniqueChance(hand), 200 - 60 ** 2 / 125, "Wiki: 1/171.2 for a Slayer level 5 superior");
  const { ItemIdentifiers } = core;
  assert.deepEqual(Superiors.rollUniques(hand, 1, () => 0), [ItemIdentifiers.IMBUED_HEART, ItemIdentifiers.ETERNAL_GEM]);
  assert.deepEqual(Superiors.rollUniques(hand, 1, sequence(0, 0.99, 0, 0.99)), [ItemIdentifiers.MIST_BATTLESTAFF]);
  assert.deepEqual(Superiors.rollUniques(hand, 1, () => 0.01), [], "1/171.2 misses 0.01");
  assert.equal(Superiors.rollUniques(hand, 2, sequence(0.01, 0, 0.99)).length, 1, "doubled, 0.01 hits");

  const player = createPlayer();
  giveTask(player, MORTIMER, "Crawling Hands", 10);
  setVarbit(player, "slayer_modifier_id", Data.MODIFIER.SUPERIOR_UNIQUES);
  setVarbit(player, "slayer_modifier_value", 50);
  assert.equal(Tasks.killBoost(player, hand, Data.MODIFIER.SUPERIOR_UNIQUES), 1.5);
});


function braceletPlayer(braceletId = core.ItemIdentifiers.BRACELET_OF_SLAUGHTER) {
  const player = createPlayer();
  const items = Array.from({ length: 14 }, () => new core.Item(-1));
  const bag = [new core.Item(braceletId)];
  items[core.Equipment.HANDS_SLOT] = new core.Item(braceletId);
  const equipment = {
    get: slot => items[slot], getItems: () => items,
    set: (slot, item) => { items[slot] = item; return equipment; },
    refreshItems() { player.equipmentRefreshes++; return equipment; },
  };
  const inventory = {
    get: slot => bag[slot], getItems: () => bag,
    deleteAtSlot(slot) { bag[slot] = new core.Item(-1); return inventory; },
    refreshItems() { return inventory; },
  };
  player.equipmentRefreshes = 0;
  player.getEquipment = () => equipment;
  player.getInventory = () => inventory;
  // Keep the real PacketSender, but capture typed messages too.
  player.getSession = () => ({ sendClientPacket() { return true; }, write() {} });
  const sender = player.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  player.typedMessages = [];
  sender.sendTypedMessage = (type, message) => { player.typedMessages.push([type, message]); return typed(type, message); };
  return player;
}

function braceletAction(player, worn, clickType) {
  const slot = worn ? core.Equipment.HANDS_SLOT : 0;
  const item = (worn ? player.getEquipment() : player.getInventory()).get(slot);
  return PluginManager.emitItemAction({ player, item, itemId: item.getId(), slot, clickType,
    interfaceId: worn ? core.Equipment.INVENTORY_INTERFACE_ID : 149, handled: false });
}

test("slaughter activation preserves the last task kill and XP, using the captured spam message", t => {
  const player = braceletPlayer();
  giveTask(player, 3, "Bloodveld", 1);
  t.mock.method(Math, "random", () => 0);
  const target = npcNamed("Bloodveld");
  kill(player, target);
  assert.equal(varp(player, "slayer_count"), 1);
  assert.equal(player.xp[0][1], target.getDefinition().getHitpoints());
  assert.deepEqual(player.typedMessages, [[core.ChatType.SPAM,
    "Your bracelet of slaughter prevents your slayer count from decreasing. It has 29 charges left."]]);
  assert.equal(varbit(player, "slayer_tasks_completed"), 0);
});

test("slaughter rolls only on qualifying kills while worn and has a 25% boundary", t => {
  const player = braceletPlayer();
  giveTask(player, 3, "Bloodveld", 4);
  const random = t.mock.method(Math, "random", () => 0.25);
  kill(player, npcNamed("Bloodveld"));
  assert.equal(varp(player, "slayer_count"), 3);
  assert.equal(player.typedMessages.length, 0);
  random.mock.mockImplementation(() => 0.249999);
  kill(player, npcNamed("Bloodveld"));
  assert.equal(varp(player, "slayer_count"), 3);
  const rolls = random.mock.callCount();
  kill(player, npcNamed("Goblin"));
  player.getEquipment().set(core.Equipment.HANDS_SLOT, new core.Item(-1));
  kill(player, npcNamed("Bloodveld"));
  assert.equal(random.mock.callCount(), rolls, "off-task and inventory bracelets never roll");
  assert.equal(varp(player, "slayer_count"), 2);
});

test("slaughter charges are shared by replacement bracelets and Check works worn and in inventory", t => {
  const player = braceletPlayer();
  giveTask(player, 3, "Bloodveld", 2);
  t.mock.method(Math, "random", () => 0);
  kill(player, npcNamed("Bloodveld"));
  assert.equal(braceletAction(player, false, 3), true);
  assert.match(player.messages.at(-1), /29 charges/);
  // A distinct item has the same remaining charges; no per-item metadata.
  player.getEquipment().set(core.Equipment.HANDS_SLOT, new core.Item(core.ItemIdentifiers.BRACELET_OF_SLAUGHTER));
  assert.equal(braceletAction(player, true, 2), true);
  assert.match(player.messages.at(-1), /29 charges/);
});

test("the thirtieth activation removes only the worn bracelet and resets shared charges", t => {
  const player = braceletPlayer();
  giveTask(player, 3, "Bloodveld", 1);
  t.mock.method(Math, "random", () => 0);
  for (let n = 0; n < 30; n++) kill(player, npcNamed("Bloodveld"));
  assert.equal(player.getEquipment().get(core.Equipment.HANDS_SLOT).getId(), -1);
  assert.equal(player.equipmentRefreshes, 1);
  assert.equal(varp(player, "slayer_count"), 1);
  assert.equal(braceletAction(player, false, 3), true);
  assert.match(player.messages.at(-1), /30 charges/);
  kill(player, npcNamed("Bloodveld"));
  assert.equal(varp(player, "slayer_count"), 0, "a subsequent kill completes normally");
  assert.equal(varbit(player, "slayer_tasks_completed"), 1);
});

test("Break sacrifices the selected inventory bracelet and resets the worn bracelet's shared pool", t => {
  const player = braceletPlayer();
  giveTask(player, 3, "Bloodveld", 1);
  t.mock.method(Math, "random", () => 0);
  kill(player, npcNamed("Bloodveld"));
  assert.equal(braceletAction(player, false, 4), true);
  assert.equal(player.getInventory().get(0).getId(), -1);
  assert.equal(player.getEquipment().get(core.Equipment.HANDS_SLOT).getId(), core.ItemIdentifiers.BRACELET_OF_SLAUGHTER);
  assert.equal(braceletAction(player, true, 2), true);
  assert.match(player.messages.at(-1), /30 charges/);
});


test("slaughter charges survive an attribute save/load and do not leak between players", t => {
  const Bracelet = require("../plugins/skills/slayer/SlaughterBracelet.Slayer");
  assert.equal(persistedAttributes.get(Bracelet.CHARGES_ATTRIBUTE), 30);
  const player = braceletPlayer();
  giveTask(player, 3, "Bloodveld", 2);
  t.mock.method(Math, "random", () => 0);
  kill(player, npcNamed("Bloodveld"));
  const saved = JSON.parse(JSON.stringify(Object.fromEntries(
    [...persistedAttributes.keys()].map(key => [key, player.getAttribute(key)]))));
  const restored = braceletPlayer();
  for (const [key, value] of Object.entries(saved)) restored.setAttribute(key, value);
  assert.equal(braceletAction(restored, true, 2), true);
  assert.match(restored.messages.at(-1), /29 charges/);
  const other = braceletPlayer();
  braceletAction(other, true, 2);
  assert.match(other.messages.at(-1), /30 charges/);
});

test("Jad and Zuk never consume slaughter charges or roll the effect", () => {
  const Bracelet = require("../plugins/skills/slayer/SlaughterBracelet.Slayer");
  const player = braceletPlayer();
  for (const name of ["TzTok-Jad", "TzKal-Zuk"]) {
    assert.equal(Bracelet.preventsDecrement(player, npcNamed(name), () => { throw Error("excluded boss rolled"); }), false);
  }
  assert.equal(Bracelet.charges(player), 30);
});

test("claimed elite Combat Achievements regenerate on a roll below 10%, otherwise the bracelet disappears", t => {
  const Bracelet = require("../plugins/skills/slayer/SlaughterBracelet.Slayer");
  const previous = handlers.events.get("combat-achievements:tier");
  let claimed = true;
  handlers.events.set("combat-achievements:tier", [request => {
    assert.equal(request.tier, "Elite");
    request.unlocked = true;
    request.claimed = claimed;
  }]);
  t.after(() => previous ? handlers.events.set("combat-achievements:tier", previous) : handlers.events.delete("combat-achievements:tier"));
  for (const [roll, isClaimed] of [[0.099999, true], [0.1, true], [0, false]]) {
    claimed = isClaimed;
    const player = braceletPlayer();
    giveTask(player, 3, "Bloodveld", 1);
    player.setAttribute(Bracelet.CHARGES_ATTRIBUTE, 1);
    let n = 0;
    const mock = t.mock.method(Math, "random", () => n++ === 0 ? 0 : roll);
    kill(player, npcNamed("Bloodveld"));
    mock.mock.restore();
    assert.equal(varp(player, "slayer_count"), 1);
    assert.equal(player.xp.length, 1);
    assert.equal(Bracelet.charges(player), 30);
    const regenerates = isClaimed && roll < 0.1;
    assert.equal(player.getEquipment().get(core.Equipment.HANDS_SLOT).getId(), regenerates ? core.ItemIdentifiers.BRACELET_OF_SLAUGHTER : -1);
    assert.match(player.typedMessages.at(-1)[1], regenerates ? /regenerates/ : /crumbles/);
  }
});

test("notes and placeholders cannot Check or Break the shared slaughter charges", () => {
  for (const itemId of [core.ItemIdentifiers.BRACELET_OF_SLAUGHTER_2, core.ItemIdentifiers.BRACELET_OF_SLAUGHTER_3]) {
    const player = braceletPlayer();
    const item = new core.Item(itemId);
    for (const clickType of [3, 4]) {
      assert.equal(PluginManager.emitItemAction({ player, item, itemId, slot: 0, clickType, interfaceId: 149, handled: false }), false);
    }
    assert.equal(player.messages.length, 0);
  }
});

test("leaving the Fight Cave clears a Jad task, with the Wiki's message and the streak kept", () => {
  const player = createPlayer();
  const jad = npcNamed("TzTok-Jad");
  const leave = (who, npcId) => handlers.events.get("slayer:leave-task-area").forEach((fn) => fn({ player: who, npcId, message: "the fight cave" }));
  giveTask(player, MORTIMER, "TzTok-Jad", 2);
  setVarbit(player, "slayer_tasks_completed", 7);
  leave(player, npcNamed("Bloodveld").getId());
  assert.equal(varp(player, "slayer_count"), 2, "another monster's area leaves it be");
  leave(player, jad.getId());
  assert.equal(varp(player, "slayer_count"), 0);
  assert.equal(player.messages.at(-1), "You no longer have a slayer task as you left the fight cave.");
  assert.equal(varbit(player, "slayer_tasks_completed"), 7, "the streak is not reset");
});

test("native superior deaths keep three normal rolls and 550 XP; CoX scavengers keep two rolls", (t) => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
  const Drops = require("../plugins/npcs/NpcDrops.plugin");
  const Scavengers = require("../plugins/minigames/cox/Scavengers.ChambersOfXeric");
  const depth = PluginManager.npcDeathHooks.length;
  t.after(() => { PluginManager.npcDeathHooks.length = depth; });
  Slayer.register(PluginManager.createApi("SuperiorDeathTest"));
  const placed = [];
  const api = {
    ...PluginManager.createApi("SuperiorDropTest"),
    getItemOnGroundManager: () => ({
      registerLocation: (_player, item) => placed.push([item.getId(), item.getAmount()]),
    }),
    log() {},
  };
  Drops.register(api);
  Scavengers(api);
  t.mock.method(Math, "random", () => 0.1); // Normal loot hits; the rare unique tables miss.
  let nextIndex = 1900;
  function nativeKill(id, onTask = false, room = null) {
    const player = new Player(null);
    player.setIndex(nextIndex++);
    player.setRegistered(true);
    player.getSession = () => ({ sendClientPacket: () => true, write() {} });
    player.getSkillManager().setMaxLevel(Skill.SLAYER, 99);
    const xp = [];
    t.mock.method(player.getSkillManager(), "addExperiences", (skill, amount) => xp.push([skill, amount]));
    if (onTask) giveTask(player, 1, "Crawling Hands", 10);
    const monster = PluginManager.spawnNpc({ id, x: 3420, y: 3560, z: 0, owner: player }, "SuperiorDeathTest");
    if (room) monster.__coxRoom = room;
    t.after(() => { core.World.getNpcs().remove(monster); player.setRegistered(false); });
    monster.getCombat().addDamage(player, monster.getCurrentDefinition().getHitpoints());
    monster.setHitpoints(0);
    placed.length = 0;
    const death = new NPCDeathTask(monster);
    death.execute();
    death.execute();
    return { drops: placed.slice(), xp, player };
  }
  const hand = core.NpcIdentifiers.CRUSHING_HAND;
  assert.equal(CacheDefinitions.getNpc(hand).name, "Crushing hand");
  for (const onTask of [false, true]) {
    const result = nativeKill(hand, onTask);
    assert.deepEqual(result.drops, [
      [core.ItemIdentifiers.BONES, 1],
      ...Array.from({ length: 3 }, () => [core.ItemIdentifiers.LEATHER_GLOVES, 1]),
    ], "one guaranteed bones drop and three independent normal loot rolls");
    assert.deepEqual(result.xp, [[Skill.SLAYER, 550]], "superior XP is given once, on or off task");
    if (onTask) assert.equal(varp(result.player, "slayer_count"), 9);
  }
  const scavenger = nativeKill(core.NpcIdentifiers.SCAVENGER_BEAST, false,
    Object.create(Scavengers.ScavengerRoom.prototype));
  assert.equal(scavenger.drops.filter(([id]) => id === core.ItemIdentifiers.BONES).length, 1);
  assert.equal(scavenger.drops.filter(([id]) => id !== core.ItemIdentifiers.BONES).length, 2,
    "the canonical two-roll table replaces CoX's extra-roll workaround");
});

/**
 * An earlier test registers Slayer again on the real plugin api, which points the units' events at
 * the real bus; the diary and Guardians handlers these tests need are in this file's table, so
 * point the units back at it.
 */
function useTestEvents() {
  const events = { core, emitCustomEvent: (name, payload) => { for (const fn of handlers.events.get(name) ?? []) fn(payload); } };
  Tasks.init(events);
  require("../plugins/skills/slayer/MorytaniaDiary.Slayer").init(events);
}

test("the Morytania Diary adds 2.5/5/7.5/10% Slayer XP for an on-task kill in the Slayer Tower, whatever legs are worn (Wiki: Morytania Diary)", () => {
  const I = core.ItemIdentifiers;
  const Diaries = require("../plugins/achievements/diaries/Data.AchievementDiaries");
  const { onIsComplete } = require("../plugins/achievements/AchievementDiaries.plugin")._test;
  handlers.events.set("diary:is-complete", [onIsComplete]);
  useTestEvents();
  const morytania = Diaries.BY_KEY.get("morytania");
  const at = (x, y, z = 0) => ({ getX: () => x, getY: () => y, getZ: () => z });
  assert.equal([...Data.get().areas.values()].find((area) => area.id === 9).name, "Slayer Tower");
  /** The Slayer XP of one bloodveld kill on a Bloodveld task, with the diary done up to `tier` (or not at all) and `legs` worn (or none). */
  function killAt(where, tier = null, legs = null) {
    const player = createPlayer();
    const items = Array.from({ length: 14 }, () => new core.Item(-1));
    if (legs !== null) items[core.Equipment.LEG_SLOT] = new core.Item(legs);
    player.getEquipment = () => ({ get: (slot) => items[slot], getItems: () => items });
    const done = tier === null ? [] : Diaries.TIERS.slice(0, Diaries.TIERS.indexOf(tier) + 1).flatMap((each) => morytania.tiers[each].tasks.map((task) => task.key));
    player.setAttribute("achievement-diaries:tasks", { morytania: done });
    giveTask(player, 5, "Bloodveld", 10);
    const bloodveld = npcNamed("Bloodveld", where);
    kill(player, bloodveld);
    assert.equal(varp(player, "slayer_count"), 9, "the kill counted");
    return { xp: player.xp.map(([, amount]) => amount), hitpoints: bloodveld.getDefinition().getHitpoints() };
  }
  const tiers = [["easy", 1.025], ["medium", 1.05], ["hard", 1.075], ["elite", 1.1]];
  const inside = [
    ["the ground floor", at(3420, 3560)], ["an upper floor", at(3420, 3560, 2)], ["the basement", at(3412, 9950, 3)],
    ["the basement's southern spawn", at(3405, 9929, 3)], ["the basement's far spawn", at(3440, 9928, 3)],
    ["the basement's west edge", at(3392, 9950, 3)], ["the basement's south edge", at(3412, 9920, 3)],
  ];
  for (const [tier, multiplier] of tiers) {
    for (const legs of [null, I.RUNE_PLATELEGS]) {
      for (const [place, where] of inside) {
        const result = killAt(where, tier, legs);
        assert.deepEqual(result.xp, [result.hitpoints * multiplier], `${tier} diary, ${legs ?? "no"} legs, ${place}`);
      }
      const outside = killAt(at(3200, 3200), tier, legs);
      assert.deepEqual(outside.xp, [outside.hitpoints], `${tier} diary outside the tower`);
      const beyond = killAt(at(3405, 9919, 3), tier, legs);
      assert.deepEqual(beyond.xp, [beyond.hitpoints], `${tier} diary south of the basement`);
    }
  }
  // The perk is the diary's, not the legs': legs without the diary give nothing.
  for (const legs of [null, I.MORYTANIA_LEGS_4]) {
    const result = killAt(at(3420, 3560), null, legs);
    assert.deepEqual(result.xp, [result.hitpoints], `no diary, ${legs ?? "no"} legs`);
  }
  const partial = killAt(at(3420, 3560), "easy", I.MORYTANIA_LEGS_4);
  assert.deepEqual(partial.xp, [partial.hitpoints * 1.025], "the tier done, not the legs, sets the bonus");
});

test("the Morytania Diary's Slayer XP also lifts Dusk's 1,350 on the Slayer Tower roof (Wiki: Grotesque Guardians)", () => {
  const Common = require("../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians");
  const Kills = require("../plugins/bosses/grotesqueguardians/Kills.GrotesqueGuardians");
  const Diaries = require("../plugins/achievements/diaries/Data.AchievementDiaries");
  const { onIsComplete } = require("../plugins/achievements/AchievementDiaries.plugin")._test;
  Common.init({ core });
  handlers.events.set("diary:is-complete", [onIsComplete]);
  handlers.events.set("slayer:task-kill", [...(handlers.events.get("slayer:task-kill") ?? []), Kills.slayerXp]);
  useTestEvents();
  // Dusk and Dawn are a Boss task's sub-task (slayer-masters.json "bosses").
  const bossId = [...Data.get().bossNames].find(([, names]) => names.has("Dusk"))?.[0];
  assert.ok(bossId, "the Boss task has Dusk");
  const morytania = Diaries.BY_KEY.get("morytania");
  for (const [tier, multiplier] of [["easy", 1.025], ["elite", 1.1]]) {
    const player = createPlayer();
    player.setAttribute("achievement-diaries:tasks", { morytania: Diaries.TIERS.slice(0, Diaries.TIERS.indexOf(tier) + 1).flatMap((each) => morytania.tiers[each].tasks.map((entry) => entry.key)) });
    giveTask(player, 5, Data.get().taskById.get(Data.BOSS_TASK_ID).displayName, 5);
    setVarbit(player, "slayer_target_bossid", bossId);
    kill(player, npc(Common.ids.npcs.duskPhase4, { getX: () => 1697, getY: () => 4570, getZ: () => 0 }));
    assert.equal(varp(player, "slayer_count"), 4, "Dusk counted");
    assert.deepEqual(player.xp.map(([, amount]) => amount), [1350 * multiplier], `${tier} diary on the roof`);
  }
});


const EXPEDITIOUS = () => core.ItemIdentifiers.EXPEDITIOUS_BRACELET;

test("an expeditious bracelet credits two kills on a 25% roll, with no extra Slayer XP", t => {
  const player = braceletPlayer(EXPEDITIOUS());
  giveTask(player, 3, "Bloodveld", 10);
  const mock = t.mock.method(Math, "random", () => 0.2499);
  const target = npcNamed("Bloodveld");
  kill(player, target);
  assert.equal(varp(player, "slayer_count"), 8);
  assert.equal(player.xp.length, 1);
  assert.equal(player.xp[0][1], target.getDefinition().getHitpoints());
  assert.match(player.typedMessages.at(-1)[1], /^Your expeditious bracelet helps you progress your slayer task faster\. It has 29 charges left\.$/);
  mock.mock.mockImplementation(() => 0.25);
  kill(player, target);
  assert.equal(varp(player, "slayer_count"), 7, "a miss counts one kill and spends no charge");
  assert.equal(require("../plugins/skills/slayer/ExpeditiousBracelet.Slayer").charges(player), 29);
});

test("without the bracelet worn, or with a noted one, the count falls by one", t => {
  t.mock.method(Math, "random", () => 0);
  const bare = braceletPlayer(EXPEDITIOUS());
  bare.getEquipment().set(core.Equipment.HANDS_SLOT, new core.Item(-1));
  giveTask(bare, 3, "Bloodveld", 10);
  kill(bare, npcNamed("Bloodveld"));
  assert.equal(varp(bare, "slayer_count"), 9);
  const noted = braceletPlayer(core.ItemIdentifiers.EXPEDITIOUS_BRACELET_2);
  giveTask(noted, 3, "Bloodveld", 10);
  kill(noted, npcNamed("Bloodveld"));
  assert.equal(varp(noted, "slayer_count"), 9, "a note is not the worn bracelet");
});

test("a doubled kill on the last kill but one completes the task", t => {
  const player = braceletPlayer(EXPEDITIOUS());
  giveTask(player, 3, "Bloodveld", 2);
  t.mock.method(Math, "random", () => 0);
  kill(player, npcNamed("Bloodveld"));
  assert.equal(varp(player, "slayer_count"), 0);
  assert.equal(varp(player, "slayer_target"), 0, "task cleared");
  nextTick();
  assert.ok(player.messages.some(message => /completed your task/i.test(message)));
});

test("a doubled final kill does not take the count below zero", t => {
  const player = braceletPlayer(EXPEDITIOUS());
  giveTask(player, 3, "Bloodveld", 1);
  t.mock.method(Math, "random", () => 0);
  kill(player, npcNamed("Bloodveld"));
  assert.equal(varp(player, "slayer_count"), 0);
  assert.equal(varp(player, "slayer_target"), 0);
});

test("expeditious charges are shared, saved, checked and reset by Break", t => {
  const Bracelet = require("../plugins/skills/slayer/ExpeditiousBracelet.Slayer");
  assert.equal(persistedAttributes.get(Bracelet.CHARGES_ATTRIBUTE), 30);
  const player = braceletPlayer(EXPEDITIOUS());
  giveTask(player, 3, "Bloodveld", 10);
  t.mock.method(Math, "random", () => 0);
  kill(player, npcNamed("Bloodveld"));
  assert.equal(braceletAction(player, true, 2), true);
  assert.match(player.messages.at(-1), /Your expeditious bracelet has 29 charges left\./);
  assert.equal(braceletAction(player, false, 4), true);
  assert.equal(player.getInventory().get(0).getId(), -1);
  assert.equal(Bracelet.charges(player), 30);
  assert.match(player.messages.at(-1), /^You break the expeditious bracelet\./);
});

test("the last expeditious charge crumbles the bracelet, or regenerates it on a claimed Elite 10% roll", t => {
  const Bracelet = require("../plugins/skills/slayer/ExpeditiousBracelet.Slayer");
  Bracelet.init({ core, emitCustomEvent: (name, payload) => { for (const fn of handlers.events.get(name) ?? []) fn(payload); } });
  const previous = handlers.events.get("combat-achievements:tier");
  let claimed = true;
  handlers.events.set("combat-achievements:tier", [request => { request.claimed = claimed; }]);
  t.after(() => previous ? handlers.events.set("combat-achievements:tier", previous) : handlers.events.delete("combat-achievements:tier"));
  for (const [roll, isClaimed] of [[0.099999, true], [0.1, true], [0, false]]) {
    claimed = isClaimed;
    const player = braceletPlayer(EXPEDITIOUS());
    giveTask(player, 3, "Bloodveld", 10);
    player.setAttribute(Bracelet.CHARGES_ATTRIBUTE, 1);
    let n = 0;
    const mock = t.mock.method(Math, "random", () => n++ === 0 ? 0 : roll);
    kill(player, npcNamed("Bloodveld"));
    mock.mock.restore();
    assert.equal(varp(player, "slayer_count"), 8);
    assert.equal(Bracelet.charges(player), 30);
    const regenerates = isClaimed && roll < 0.1;
    assert.equal(player.getEquipment().get(core.Equipment.HANDS_SLOT).getId(), regenerates ? core.ItemIdentifiers.EXPEDITIOUS_BRACELET : -1);
    assert.match(player.typedMessages.at(-1)[1], regenerates ? /regenerates/ : /crumbles/);
  }
});

// Wiki (Cave horror, Witchwood icon, Magical melee) and recordings 4053/4066/1846 (the howl, the steam-head animation).
function caveHorrorFight({ baseHitpoints = 99, icon = false, id = core.NpcIdentifiers.CAVE_HORROR } = {}) {
  const ctor = combatMethodProviders.find((entry) => entry.ids.includes(core.NpcIdentifiers.CAVE_HORROR))?.ctor;
  const played = [];
  const sent = [];
  const player = createPlayer({ levels: { [Skill.HITPOINTS.getIndex()]: baseHitpoints } });
  player.getAsPlayer = () => player;
  player.performAnimation = (animation) => played.push(["player", animation.getId()]);
  player.getEquipment = () => ({ get: () => (icon ? { getId: () => core.ItemIdentifiers.WITCHWOOD_ICON } : null) });
  const npc = {
    getId: () => id,
    isPlayer: () => false,
    performAnimation: (animation) => played.push(["npc", animation.getId()]),
    getAttackAnim: () => 4235,
    getAttackSound: () => new core.Sound(1, 1, 0, 0),
    isSpecialActivated: () => false,
    getCombat: () => ({ getTarget: () => player }),
    getSize: () => 2,
    getPlayersWithinDistance: () => [player],
  };
  return { ctor, played, sent, player, npc };
}

test("cave horrors fight with their own per-attack combat method", () => {
  const entry = combatMethodProviders.find((candidate) => candidate.ids.includes(core.NpcIdentifiers.CAVE_HORROR));
  assert.deepEqual(entry.ids, [1047, 1048, 1049, 1050, 1051, 7401]);
  assert.equal(entry.options.singleton, false);
  const { ctor } = caveHorrorFight();
  assert.equal(new ctor().accuracyDefenceType(core.CombatType.MELEE), core.CombatType.MAGIC, "magical melee rolls against Magic defence");
  assert.equal(new ctor().type(), core.CombatType.MELEE, "and is blocked by Protect from Melee");
});

test("a cave horror screams every 4 ticks without a witchwood icon, for a tenth of the base Hitpoints level", () => {
  for (const [base, expected] of [[99, 9], [94, 9], [89, 8], [9, 0]]) {
    const { ctor, played, player, npc } = caveHorrorFight({ baseHitpoints: base });
    const method = new ctor();
    assert.equal(method.attackSpeed(npc), 4);
    method.start(npc, player);
    assert.deepEqual(played, [["npc", 4237], ["player", 2835]], "the howl and the steam-head animation");
    assert.equal(CaveHorror.screamDamage(player), expected, `base ${base}`);
  }
});

test("a witchwood icon turns the scream into a regular attack and a coin toss against the kick", () => {
  const random = Math.random;
  try {
    Math.random = () => 0.25;
    const scream = caveHorrorFight({ icon: true });
    const screaming = new scream.ctor();
    assert.equal(screaming.attackSpeed(scream.npc), 5, "a scream is followed by a 5-tick wait");
    screaming.start(scream.npc, scream.player);
    assert.deepEqual(scream.played, [["npc", 4237], ["player", 2835]]);
    assert.equal(screaming.icon, true, "the scream rolls as a regular attack");
    assert.equal(screaming.playsBlockAnimation(), false, "the scream keeps its own player animation");

    Math.random = () => 0.75;
    const kick = caveHorrorFight({ icon: true });
    const kicking = new kick.ctor();
    assert.equal(kicking.attackSpeed(kick.npc), 4, "a kick is followed by a 4-tick wait");
    kicking.start(kick.npc, kick.player);
    assert.deepEqual(kick.played, [["npc", 4235]], "the kick is the horror's attack animation, with no steam head");
  } finally {
    Math.random = random;
  }
});

test("a cave abomination waits 4 ticks after a scream too", () => {
  const random = Math.random;
  try {
    Math.random = () => 0.25; // scream
    const { ctor, npc } = caveHorrorFight({ icon: true, id: core.NpcIdentifiers.CAVE_ABOMINATION });
    assert.equal(new ctor().attackSpeed(npc), 4);
  } finally {
    Math.random = random;
  }
});

test("the attack the speed was asked for is the attack that starts", () => {
  const random = Math.random;
  try {
    const { ctor, played, player, npc } = caveHorrorFight({ icon: true });
    Math.random = () => 0.75; // kick
    const asked = new ctor();
    asked.attackSpeed(npc);
    Math.random = () => 0.25; // would be a scream if it were rolled again
    new ctor().attackSpeed(npc);
    const started = new ctor();
    started.start(npc, player);
    assert.deepEqual(played, [["npc", 4235]]);
  } finally {
    Math.random = random;
  }
});

test("registered Wilderness assignment and NPC death keep the first-four points gate independent", async (t) => {
  // Earlier test bodies install partial native hooks. Isolate their accumulated
  // registrations; the module's contract API setup still runs in the child.
  if (process.env.SLAYER_POINTS_NATIVE_CHILD !== "1") {
    const env = { ...process.env, SLAYER_POINTS_NATIVE_CHILD: "1" };
    delete env.NODE_TEST_CONTEXT;
    const child = require("node:child_process").spawnSync(process.execPath,
      ["--test", "--test-reporter=tap", "--test-name-pattern=^registered Wilderness assignment and NPC death", __filename],
      { env, encoding: "utf8", timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
    process.stdout.write(child.stdout ?? ""); process.stderr.write(child.stderr ?? "");
    assert.equal(child.error, undefined, "the isolated registered-world process finishes");
    assert.equal(child.signal, null);
    assert.equal(child.status, 0, "the isolated registered-world assertions pass");
    assert.match(child.stdout, /^ok \d+ - registered Wilderness assignment and NPC death/m,
      "the isolated child executes the registered-world case");
    return;
  }
  const path = require("node:path");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const { World, RegionManager, Location, NPC, TaskManager, PendingHit, CombatFactory, CombatType, SkillManager } = core;
  const oldBots = process.env.DISABLE_PLAYER_BOTS;
  const oldSubmit = TaskManager.submit;
  const oldError = console.error;
  const ownedTasks = new Set(), actors = [], targets = [], errors = [];
  let started = false;
  process.env.DISABLE_PLAYER_BOTS = "1";
  TaskManager.submit = function (task, ...args) { ownedTasks.add(task); return oldSubmit.call(this, task, ...args); };
  console.error = (...args) => { errors.push(args.map(String).join(" ")); oldError(...args); };
  t.after(() => {
    const cleanupErrors = [];
    const clean = (fn) => { try { fn(); } catch (error) { cleanupErrors.push(String(error)); } };
    try {
      for (const player of actors) {
        clean(() => player.closeInterruptibleInterfaces());
        clean(() => player.getCombat().getHitQueue().clear());
        clean(() => { if (player.isRegistered()) World.getPlayers().removes(player); });
      }
      for (const target of targets) {
        clean(() => target.getCombat().getHitQueue().clear());
        clean(() => { if (target.isRegistered()) World.getNpcs().removes(target); });
      }
      if (started) clean(() => PluginManager.emitServerShutdown({}));
      for (const task of ownedTasks) clean(() => { if (task.isRunning()) task.stop(); });
      clean(() => World.process());
      for (const task of ownedTasks) clean(() => { if (task.isRunning()) task.stop(); });
    } finally {
      TaskManager.submit = oldSubmit;
      console.error = oldError;
      if (oldBots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = oldBots;
    }
    assert.deepEqual(cleanupErrors, []);
    assert.deepEqual(errors, [], "registered hooks and tasks must not hide failures");
  });
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  assert.equal(require("../dist/game/definition/WorldDefinition").isMembersWorld(), true);
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  assert.deepEqual(PluginManager.npcDeathHooks.filter((hook) => hook.pluginName === "Slayer").map((hook) => hook.handlerName),
    ["npcKilled", "npcKilled", "npcKilled", "npcDied"], "one full Slayer registration attaches its task, superior and Slayer-log death handlers and the brimstone key's");
  RegionManager.init();
  RegionManager.loadMapFiles(3222, 3218);
  PluginManager.emitServerStartup({}); started = true;
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel)); actors.push(player);
  player.setUsername("slayerpoints"); player.setLongUsername(core.Misc.stringToLongBigInt("slayerpoints"));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new Location(3222, 3218, 0));
  assert.equal(World.getPlayers().add(player), true); player.needsPlacement = false;
  player.setAutoRetaliate(false);
  const skills = player.getSkillManager();
  for (const skill of Skill.values()) {
    const level = skill === Skill.SLAYER ? 19 : 99;
    skills.setExperiences(skill, SkillManager.getExperienceForLevel(level), false);
    skills.setMaxLevel(skill, level); skills.setCurrentLevels(skill, level);
  }
  // Seed an existing career and final-kill checkpoint, not an earned task journey.
  setVarbit(player, "slayer_tasks_completed", 20);
  setVarbit(player, "slayer_wilderness_tasks_completed", 3);
  assert.equal(varbit(player, "slayer_points"), 0);
  const connection = new ClientConnection(channel); connection.player = player;
  const masterId = Array.from({ length: CacheDefinitions.getCounts().npcs }, (_, id) => id)
    .find((id) => { const def = core.NpcDefinition.forId(id); return def?.getName() === "Krystilia" && def.getActions()?.[2] === "Assignment"; });
  assert.ok(Number.isInteger(masterId), "the active cache exposes Krystilia's Assignment option");
  // The scene is placed beside the player; the input still uses native NPC dispatch.
  const masterNpc = NPC.create(masterId, new Location(3223, 3218, 0)); targets.push(masterNpc);
  masterNpc.setScriptedMovement(true);
  assert.equal(World.getNpcs().add(masterNpc), true); masterNpc.needsPlacement = false;
  await connection.dispatch([{ type: "npc_option", index: masterNpc.getIndex(), clickType: 3 }]);
  connection.processTurnPackets();
  for (let tick = 0; tick < 8 && !Tasks.current(player); tick++) {
    TaskManager.processWalkTo(player.getIndex()); player.getMovementQueue().process(); TaskManager.process();
  }
  const assigned = Tasks.current(player);
  assert.ok(assigned, "the registered master assigns a task without a direct assignment call");
  assert.equal(assigned.masterId, 7);
  assert.ok(assigned.count > 0);
  assert.equal(assigned.original, assigned.count);
  player.closeInterruptibleInterfaces();
  // Any naturally selected eligible row is supported; do not hold or replace RNG.
  const matches = [];
  for (let id = 0; id < CacheDefinitions.getCounts().npcs; id++) {
    const def = core.NpcDefinition.forId(id);
    if (def?.getHitpoints() > 0 && def.getActions()?.includes("Attack") && Data.npcCountsFor(assigned.taskId, id, def.getName())) {
      matches.push({ id, hp: def.getHitpoints() });
    }
  }
  matches.sort((a, b) => a.hp - b.hp || a.id - b.id);
  assert.ok(matches.length, "the assigned task has an attackable cache-backed target");
  player.getPacketSender().sendConfig(CacheDefinitions.getVarpId("slayer_count"), 1);
  function targetAt(x, y) {
    RegionManager.loadMapFiles(x, y);
    const target = NPC.create(matches[0].id, new Location(x, y, 0)); targets.push(target);
    target.setScriptedMovement(true);
    assert.equal(World.getNpcs().add(target), true); target.needsPlacement = false;
    target.setHitpoints(1); // final-hit checkpoint; damage and death remain real engine work
    return target;
  }
  let hitCycle = 1000;
  function killTarget(target) {
    assert.equal(CombatFactory.canAttackByPolicy(player, target), core.CanAttackResponse.CAN_ATTACK);
    const hit = new PendingHit(player, target, { type: () => CombatType.MELEE, accuracyDefenceType: () => undefined },
      { damage: 1, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
    CombatFactory.executeHit(hit);
    target.getCombat().getHitQueue().process(hitCycle++);
    assert.equal(target.getHitpoints(), 0, "the applied hit is lethal");
    assert.equal(target.getCombat().getLastDamager(), player, "the actual player owns the lethal damage");
    for (let tick = 0; tick < 50 && target.isDyingFunction(); tick++) TaskManager.process();
    assert.equal(target.isDyingFunction(), false, "the engine death task finishes");
  }
  const outside = targetAt(3223, 3218);
  assert.equal(Tasks.countsFor(Tasks.current(player), outside, player), false);
  const beforeXp = skills.getExperience(Skill.SLAYER);
  killTarget(outside);
  assert.equal(Tasks.current(player).count, 1, "a matching monster outside Wilderness gives no task credit");
  assert.equal(skills.getExperience(Skill.SLAYER), beforeXp);
  assert.equal(varbit(player, "slayer_points"), 0);
  player.setLocation(new Location(3100, 3700, 0));
  const inside = targetAt(3101, 3700);
  assert.equal(core.Wilderness.isInLocation(inside.getLocation()), true);
  assert.equal(Tasks.countsFor(Tasks.current(player), inside, player), true);
  killTarget(inside);
  assert.equal(Tasks.current(player), null, "the eligible engine death completes the task");
  assert.equal(varbit(player, "slayer_wilderness_tasks_completed"), 4);
  assert.equal(varbit(player, "slayer_tasks_completed"), 20);
  assert.ok(skills.getExperience(Skill.SLAYER) > beforeXp);
  assert.equal(varbit(player, "slayer_points"), 0, "the fourth Wilderness completion gives no points despite twenty standard completions");
});

test("elite diaries raise Nieve's/Steve's points to 15 and Konar's to 20, milestones included (Wiki: Slayer reward point)", (t) => {
  const Diaries = require("../plugins/achievements/diaries/Data.AchievementDiaries");
  const { onIsComplete } = require("../plugins/achievements/AchievementDiaries.plugin")._test;
  const prior = handlers.events.get("diary:is-complete");
  t.after(() => prior ? handlers.events.set("diary:is-complete", prior) : handlers.events.delete("diary:is-complete"));
  handlers.events.set("diary:is-complete", [onIsComplete]);
  useTestEvents();
  /** Tasks done up to `tier` of each diary in `done` ({ western: "elite" }). */
  const tasksFor = (done) => Object.fromEntries(Object.entries(done).map(([key, tier]) => {
    const diary = Diaries.BY_KEY.get(key);
    return [key, Diaries.TIERS.slice(0, Diaries.TIERS.indexOf(tier) + 1).flatMap((each) => diary.tiers[each].tasks.map((task) => task.key))];
  }));
  /** The points for one task from `masterId` that ends a streak of `streak`, with the diaries `done`. */
  function points(masterId, streak, done = {}) {
    const player = createPlayer();
    player.setAttribute("achievement-diaries:tasks", tasksFor(done));
    setVarbit(player, "slayer_tasks_completed", streak - 1);
    giveTask(player, masterId, "Bloodveld", 1);
    Tasks.complete(player, Tasks.current(player));
    assert.equal(varbit(player, "slayer_tasks_completed"), streak);
    return varbit(player, "slayer_points");
  }
  const NIEVE = 6, KONAR = 8, DURADEL = 5;
  const milestones = [[5, 1], [10, 5], [50, 15], [100, 25], [250, 35], [1000, 50]];
  for (const [streak, times] of milestones) {
    assert.equal(points(NIEVE, streak), 12 * times, `Nieve, no diary, task ${streak}`);
    assert.equal(points(NIEVE, streak, { western: "elite" }), 15 * times, `Nieve, elite Western, task ${streak}`);
    assert.equal(points(KONAR, streak), 18 * times, `Konar, no diary, task ${streak}`);
    assert.equal(points(KONAR, streak, { kourend: "elite" }), 20 * times, `Konar, elite Kourend, task ${streak}`);
  }
  // Only the elite tier of the master's own diary counts.
  assert.equal(points(NIEVE, 5, { western: "hard" }), 12, "hard Western is not enough");
  assert.equal(points(NIEVE, 5, { kourend: "elite" }), 12, "Kourend does not raise Nieve's");
  assert.equal(points(KONAR, 5, { kourend: "hard" }), 18, "hard Kourend is not enough");
  assert.equal(points(KONAR, 5, { western: "elite" }), 18, "Western does not raise Konar's");
  assert.equal(points(DURADEL, 5, { western: "elite", kourend: "elite" }), 15, "Duradel has no diary bonus");
  // Steve is Nieve's master id (6), so he pays the same.
  assert.deepEqual(master(NIEVE).names, ["Nieve", "Steve"]);
});

/** Answers "combat-achievements:tier" for `player`: the first `claimed` tiers claimed, `met` for their points. */
function withCombatAchievementTiers(player, claimed, met = true) {
  const names = ["easy", "medium", "hard", "elite", "master", "grandmaster"];
  const answer = (request) => {
    if (request.player !== player) return;
    const index = names.indexOf(String(request.tier).toLowerCase());
    request.claimed = index >= 0 && index < claimed;
    request.currentThresholdMet = met;
  };
  handlers.events.set("combat-achievements:tier", [...(handlers.events.get("combat-achievements:tier") ?? []), answer]);
  return () => handlers.events.set("combat-achievements:tier", handlers.events.get("combat-achievements:tier").filter((fn) => fn !== answer));
}

test("Combat Achievement tiers raise the boss task cap by 5 a tier (Barrows 36 + 6), Wiki: Boss task", () => {
  useTestEvents();
  const player = createPlayer();
  const [someBoss] = [...Data.get().bosses.keys()].filter((id) => id !== 17);
  assert.deepEqual(Tasks.bossAmountRange(player, someBoss), { min: 3, max: 35 }, "no tiers: 3-35");
  assert.deepEqual(Tasks.bossAmountRange(player, 17), { min: 3, max: 36 }, "Barrows: 3-36");
  assert.deepEqual([...Data.get().bossNames].find(([id]) => id === 17)?.[1].has("Dharok the Wretched"), true, "17 is the Barrows brothers");
  for (const [tiers, max, barrows] of [[1, 40, 42], [3, 50, 54], [6, 65, 72]]) {
    const undo = withCombatAchievementTiers(player, tiers);
    assert.deepEqual(Tasks.bossAmountRange(player, someBoss), { min: 3, max }, `${tiers} tiers`);
    assert.deepEqual(Tasks.bossAmountRange(player, 17), { min: 3, max: barrows }, `${tiers} tiers, Barrows`);
    assert.equal(Tasks.rollAmount(player, null, someBoss, () => 0.9999), max, "the roll reaches the raised cap");
    undo();
  }
  const lapsed = withCombatAchievementTiers(player, 6, false);
  assert.deepEqual(Tasks.bossAmountRange(player, someBoss), { min: 3, max: 35 }, "claimed but under the current threshold: no perk");
  lapsed();
});

test("the Elite Combat Achievement tier makes superior Slayer monsters 1 in 150 (from 1 in 200)", () => {
  useTestEvents();
  Superiors.init({ core, emitCustomEvent: (name, payload) => { for (const fn of handlers.events.get(name) ?? []) fn(payload); } });
  const player = createPlayer();
  const bloodveld = npcNamed("Bloodveld");
  // Read the rule the Slayer plugin builds, then stop the spawn itself.
  const chances = [];
  const watch = (rule) => {
    if (rule.player !== player) return;
    chances.push(rule.chance);
    rule.unlocked = false;
  };
  handlers.events.set("slayer:superior-spawn", [...(handlers.events.get("slayer:superior-spawn") ?? []), watch]);
  const roll = () => Superiors.taskKill({ player, npc: bloodveld }, () => 0);
  roll();
  for (const tiers of [3, 4, 6]) {
    const undo = withCombatAchievementTiers(player, tiers);
    roll();
    undo();
  }
  const lapsed = withCombatAchievementTiers(player, 4, false);
  roll();
  lapsed();
  handlers.events.set("slayer:superior-spawn", handlers.events.get("slayer:superior-spawn").filter((fn) => fn !== watch));
  assert.deepEqual(chances, [200, 200, 150, 150, 200], "none, Hard, Elite, Grandmaster, Elite under its threshold");
});

test("the Dark Warriors' Fortress first floor is Wilderness, so Krystilia's task counts there (#5748)", () => {
  const task = { taskId: taskId("Dark Warriors"), masterId: 7, area: null, bossId: 0 };
  const upper = {
    getId: () => core.NpcIdentifiers.DARK_WARRIOR,
    getCurrentDefinition: () => ({ getName: () => "Dark warrior" }),
    getLocation: () => new core.Location(3022, 3624, 1),
  };
  assert.equal(core.Wilderness.isInLocation(upper.getLocation()), true,
    "the fortress's first floor is in the Wilderness");
  assert.equal(Tasks.countsFor(task, upper, null), true,
    "a fortress first-floor dark warrior counts for Krystilia's task");
});

// --- Hot Stuff (#7974): the TzHaar task's offer, its count, the swap, and the XP of the bosses' runs.

/** Duradel's master id (slayer-masters.json "5"), one of the three with a TzHaar row. */
const HOT_STUFF_MASTER = 5;

function withHotStuff(player) {
  const unlock = [...Data.get().unlocks.values()].find((entry) => entry.name === "Hot Stuff");
  setVarp(player, "slayer_rewards_unlocks", 1 << unlock.bit);
}

/** Answers "combat-achievements:count" for `player`'s TzKal-Zuk kills, as the Inferno feeds it. */
function withZukKills(t, player, total) {
  const answer = (request) => { if (request.player === player && request.monster === "TzKal-Zuk") request.total = total; };
  handlers.events.set("combat-achievements:count", [...(handlers.events.get("combat-achievements:count") ?? []), answer]);
  t.after(() => handlers.events.set("combat-achievements:count", handlers.events.get("combat-achievements:count").filter((fn) => fn !== answer)));
}

test("Hot Stuff offers TzTok-Jad for a TzHaar task, TzKal-Zuk too after a kill of him; none without it, for another task or a partner's", (t) => {
  const player = createPlayer();
  giveTask(player, HOT_STUFF_MASTER, "Tzhaar", 150);
  assert.deepEqual(Tasks.tzhaarOffer(player), [], "no offer without Hot Stuff");
  withHotStuff(player);
  assert.deepEqual(Tasks.tzhaarOffer(player), [Tasks.TZTOK_JAD_TASK_ID]);
  withZukKills(t, player, 1);
  assert.deepEqual(Tasks.tzhaarOffer(player), [Tasks.TZKAL_ZUK_TASK_ID, Tasks.TZTOK_JAD_TASK_ID], "TzKal-Zuk first, as live lists them");
  player.setAttribute(Tasks.PARTNER_TASK_ATTRIBUTE, "partner|key");
  assert.deepEqual(Tasks.tzhaarOffer(player), [], "a partner's task: the offer is for a task undertaken alone");
  player.setAttribute(Tasks.PARTNER_TASK_ATTRIBUTE, null);
  giveTask(player, HOT_STUFF_MASTER, "Bloodveld", 150);
  assert.deepEqual(Tasks.tzhaarOffer(player), [], "another task");
  assert.deepEqual([taskId("Tzhaar"), taskId("TzTok-Jad"), taskId("TzKal-Zuk")], [Tasks.TZHAAR_TASK_ID, Tasks.TZTOK_JAD_TASK_ID, Tasks.TZKAL_ZUK_TASK_ID]);
});

test("a TzTok-Jad or TzKal-Zuk task is 1 kill, 2 with the Master rewards and 3 with the Grandmaster ones, while their points are held", () => {
  const player = createPlayer();
  for (const [claimed, met, max] of [[0, true, 1], [4, true, 1], [5, true, 2], [6, true, 3], [6, false, 1]]) {
    const undo = withCombatAchievementTiers(player, claimed, met);
    try {
      assert.equal(Tasks.tzhaarBossMax(player), max, `${claimed} tiers, points ${met ? "held" : "not held"}`);
    } finally { undo(); }
  }
});

test("taking the offer swaps the task from the same master; a count out of range, or a boss not offered, keeps TzHaar", (t) => {
  const player = createPlayer();
  withHotStuff(player);
  giveTask(player, HOT_STUFF_MASTER, "Tzhaar", 150);
  setVarbit(player, "slayer_tasks_completed", 11);
  const undo = withCombatAchievementTiers(player, 5);
  t.after(undo);
  assert.equal(Tasks.takeTzhaarOffer(player, Tasks.TZTOK_JAD_TASK_ID, 3), null, "3 is past the Master rewards' 2");
  assert.equal(Tasks.takeTzhaarOffer(player, Tasks.TZTOK_JAD_TASK_ID, 0), null);
  assert.equal(Tasks.takeTzhaarOffer(player, Tasks.TZKAL_ZUK_TASK_ID, 1), null, "no TzKal-Zuk without a kill of him");
  assert.equal(varp(player, "slayer_target"), Tasks.TZHAAR_TASK_ID);
  assert.equal(varp(player, "slayer_count"), 150);
  assert.equal(Tasks.takeTzhaarOffer(player, Tasks.TZTOK_JAD_TASK_ID, 2), "Your new task is to kill 2 TzTok-Jad.");
  assert.deepEqual([varp(player, "slayer_target"), varp(player, "slayer_count"), varp(player, "slayer_count_original")], [Tasks.TZTOK_JAD_TASK_ID, 2, 2]);
  assert.equal(varbit(player, "slayer_master"), HOT_STUFF_MASTER, "the same master's, for the points");
  assert.equal(varbit(player, "slayer_tasks_completed"), 11, "and the streak");
  assert.equal(Tasks.takeTzhaarOffer(player, Tasks.TZTOK_JAD_TASK_ID, 1), null, "the offer went with the TzHaar task");
});

test("on a TzTok-Jad task a monster its encounter counts gives its hitpoints in Slayer XP and takes no kill off (Wiki: Slayer task/TzHaar)", (t) => {
  const player = createPlayer();
  giveTask(player, HOT_STUFF_MASTER, "TzTok-Jad", 1);
  const inRun = npcNamed("Tz-Kih");
  const prior = handlers.events.get("slayer:on-task-match");
  // The Fight Caves answer for the monsters of the player's own run (TzhaarFightCaves.onTaskMatch).
  handlers.events.set("slayer:on-task-match", [(request) => { if (request.npc === inRun) request.onTask = true; }]);
  t.after(() => (prior ? handlers.events.set("slayer:on-task-match", prior) : handlers.events.delete("slayer:on-task-match")));
  kill(player, inRun);
  const hitpoints = inRun.getDefinition().getHitpoints();
  assert.ok(hitpoints > 0);
  assert.deepEqual(player.xp, [[Skill.SLAYER, hitpoints]]);
  assert.equal(varp(player, "slayer_count"), 1, "no kill taken off the task");
  assert.equal(player.getAttribute(Tasks.TASK_XP_ATTRIBUTE), hitpoints, "counted in the task's XP");
  kill(player, npcNamed("Tz-Kih"));
  assert.equal(player.xp.length, 1, "one outside the run gives nothing");
});
