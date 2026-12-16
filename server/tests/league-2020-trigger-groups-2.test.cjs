// The rest of the Trailblazer 2020 task kinds the harness and league-2020-trigger-groups.test.cjs do not drive: each task, on one
// shared login per kind, has its deed reported the way the content does (the events Actions.LeagueTasks.js documents), one short of
// the count and then the last one; it must complete exactly then, or this fails it by task id. A table entry per kind: `emit`.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 3700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const TYPE = 2;
const tasks = () => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json")[String(TYPE)];
  return require("../plugins/modes/data/league-tasks.json").leagues[String(TYPE)].tasks.map((task) => (overlay[task.id] ? { ...task, trigger: overlay[task.id] } : task));
};
const plain = (trigger, extra) => Object.keys(trigger).every((key) => ["kind", "count", ...extra].includes(key));

function character(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`groups2_${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(1666, 3136, 0));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.setAttribute("league:type", TYPE);
  player.setAttribute("league:areas", Array.from({ length: 30 }, (_, index) => index));
  player.moveTo(new core.Location(1666, 3136, 0));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  const manager = player.getSkillManager();
  for (const skill of Object.values(core.Skill).filter((each) => each instanceof core.Skill)) { manager.setMaxLevel(skill, 99); manager.setCurrentLevel(skill, 99); }
  // Worn sets ask their quests (rock-shell: The Fremennik Trials).
  for (const quest of require("../plugins/quests/QuestRuntime").getRegisteredQuests()) quest.setStage(player, quest.completionValue);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection };
}

const completed = (f) => {
  const query = { player: f.player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  return query.ids;
};

let itemIds = null;
function itemId(name) {
  if (typeof name === "number") return name;
  if (!itemIds) {
    itemIds = new Map();
    for (let id = 0; id < core.CacheDefinitions.getCounts().items; id++) {
      const definition = core.CacheDefinitions.getItem(id);
      const key = definition?.name?.toLowerCase();
      if (key && key !== "null" && !itemIds.has(key) && !(definition.notedTemplate >= 0 || definition.certtemplate >= 0)) itemIds.set(key, id);
    }
  }
  const id = itemIds.get(name.toLowerCase());
  assert.ok(id !== undefined, `no item ${name}`);
  return id;
}
/** The concrete item ids one trigger unit asks worn: a name or id, the first of a list, every part of an `{ all }`. */
const leaves = (unit) => (Array.isArray(unit) ? leaves(unit[0]) : unit && typeof unit === "object" ? unit.all.flatMap(leaves) : [itemId(unit)]);

async function ticks(f, count) {
  for (let i = 0; i < count; i++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    core.TaskManager.process();
  }
}
async function wear(f, id) {
  f.player.getInventory().add(new core.Item(id, 1), true);
  await f.connection.dispatch([{ type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(id), itemId: id, widgetId: 149 << 16, option: "Wear", optionIndex: 2 }]);
  f.connection.processTurnPackets();
  await ticks(f, 3);
}


async function wear(f, id) {
  f.player.getInventory().add(new core.Item(id, 1), true);
  await f.connection.dispatch([{ type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(id), itemId: id, widgetId: 149 << 16, option: "Wear", optionIndex: 2 }]);
  f.connection.processTurnPackets();
  for (let i = 0; i < 3; i++) { core.TaskManager.processWalkTo(f.player.getIndex()); f.player.getMovementQueue().process(); core.TaskManager.process(); }
}
const progressKey = "league:task-progress";
const KILLS = "league:task-kills";
const manager = () => require("../plugins/quests/QuestRuntime");
const npcId = (name) => core.CacheDefinitions.getNpcId(name) ?? [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name?.toLowerCase() === name.toLowerCase());
let objectIds = null;
const objectId = (name) => {
  if (!objectIds) {
    objectIds = new Map();
    for (let id = 0; id < core.CacheDefinitions.getCounts().objects; id++) {
      const key = core.CacheDefinitions.getObject(id)?.name?.toLowerCase();
      if (key && key !== "null" && !objectIds.has(key)) objectIds.set(key, id);
    }
  }
  const id = objectIds.get(name.toLowerCase());
  assert.ok(id !== undefined, `no object ${name}`);
  return id;
};
function killNpc(f, name) {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
  const id = npcId(name);
  assert.ok(id !== undefined && id !== null, `no NPC ${name}`);
  const at = f.player.getLocation();
  const npc = new NPC(id, new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  npc.getCombat().addDamage(f.player, 1);
  const task = new NPCDeathTask(npc);
  task.execute();
  task.execute();
}
const emit = (name, payload) => PM.emitCustomEvent(name, payload);
const tool = (names) => itemId(names[0]);

/** One deed of each kind, reported as the content does. `trigger` is the task's; `f` the shared character. */
const KINDS = {
  bury: (f, tr) => emit("prayer:buried", { player: f.player, itemId: itemId(tr.items?.[0] ?? "Bones") }),
  "burn-food": (f) => emit("cooking:burnt", { player: f.player }),
  "chop-logs": (f) => emit("woodcutting:success", { player: f.player, logId: itemId("Logs"), logAmount: 1 }),
  "gather-with": (f, tr) => (tr.skill === "woodcutting"
    ? emit("woodcutting:success", { player: f.player, logId: itemId(tr.items?.[0] ?? "Logs"), axeId: tool(tr.tools) })
    : emit("mining:success", { player: f.player, itemId: itemId(tr.items?.[0] ?? "Copper ore"), pickaxeId: tool(tr.tools) })),
  "item-op": (f, tr) => emit("item:operated", { player: f.player, itemId: itemId(tr.items[0]), option: tr.option ?? "check", amount: tr.amount ?? 1 }),
  clue: (f, tr) => emit("treasure-trails:casket-opened", { player: f.player, tier: tr.tier }),
  "bird-nest": (f) => emit("woodcutting:nest-drop", { player: f.player }),
  obtain: (f, tr) => {
    const id = itemId(tr.items[0]);
    if (tr.source === "mining") emit("mining:gem", { player: f.player, itemId: id });
    else if (tr.source === "geode") emit("mining:geode", { player: f.player, itemId: id });
    else if (tr.source === "drop") emit("npc-drops:roll", { player: f.player, drops: [{ itemId: id, amount: 1 }], npcId: npcId((tr.from ?? ["Goblin"])[0]) });
    else emit("collection-log:obtain", { player: f.player, itemId: id, amount: 1, silent: true });
  },
  "obtain-all": (f, tr) => { for (const name of tr.items) emit("collection-log:obtain", { player: f.player, itemId: itemId(name), amount: 1, silent: true }); },
  "coin-pouch": (f, tr) => emit("coin-pouch:opened", { player: f.player, coins: tr.coins ?? 0, pouches: tr.pouches ?? 1 }),
  pickpocket: (f, tr) => emit("thieving:success", { player: f.player, method: "pickpocket", target: tr.npcs[0] }),
  "pickpocket-loot": (f, tr) => emit("thieving:looted", { player: f.player, target: tr.npcs[0], loot: [{ id: itemId(tr.items[0]), amount: 1 }] }),
  plant: (f, tr) => emit("farming:planted", { player: f.player, crop: tr.crops?.[0], patch: { type: tr.patches?.[0] } }),
  "prayer-restore": (f, tr) => emit("altars:prayed", { player: f.player, restored: tr.amount }),
  steal: (f, tr) => emit("thieving:success", { player: f.player, method: "stall", stall: tr.stalls[0], itemId: tr.items ? itemId(tr.items[0]) : undefined, objectId: tr.objectIds?.[0] }),
  cook: (f) => emit("skills:produced", { player: f.player, itemId: itemId("Shrimps"), amount: 1, kind: "cook", skill: core.Skill.COOKING }),
  "object-op": (f, tr) => emit("object:operated", { player: f.player, objectId: tr.objectIds?.[0] ?? objectId(tr.objects[0]), option: tr.option ?? "use" }),
  "agility-tickets": (f) => emit("minigame:points", { player: f.player, minigame: "brimhaven-agility-arena", points: 1 }),
  "pest-control": (f, tr) => emit("pest-control:won", { player: f.player, boat: tr.boats[0] }),
  "temple-trek": (f, tr) => emit("temple-trekking:completed", { player: f.player, difficulty: tr.difficulty }),
  "npc-op": (f, tr) => emit("npc:operated", { player: f.player, npcId: npcId(tr.npcs[0]), option: tr.option }),
  "plunder-chest": (f, tr) => emit("pyramid-plunder:chest-searched", { player: f.player, room: tr.room }),
  bank: (f) => emit("bank:opened", { player: f.player }),
  "check-health": (f, tr) => emit("farming:check-health", { player: f.player, type: tr.types?.[0], crop: tr.crops?.[0] }),
  "rc-essence": (f, tr) => emit("runecrafting:success", { player: f.player, runeId: itemId("Air rune"), rolls: Number(tr.count) }),
  "superior-kills": (f) => emit("slayer:superior-killed", { player: f.player }),
  teleport: (f, tr) => emit("spell:teleport-arrival", { player: f.player, name: tr.spells[0] }),
  "motherlode-nuggets": (f, tr) => emit("motherlode:nuggets", { player: f.player, amount: Number(tr.count) }),
  "open-chest": (f, tr) => emit("chests:opened", { player: f.player, chest: tr.chests[0] }),
  "sepulchre-floor": (f, tr) => emit("hallowed-sepulchre:floor-completed", { player: f.player, floor: tr.floor }),
  "slayer-tasks": (f) => emit("slayer:task-completed", { player: f.player }),
  shortcut: (f, tr) => emit("agility:obstacle", { player: f.player, shortcut: tr.shortcuts[0] }),
  miscellania: (f, tr) => emit("miscellania:collected", { player: f.player, approval: tr.approval }),
  pet: (f, tr) => emit("pets:obtained", { player: f.player, skill: tr.skilling ? "FISHING" : undefined }),
  emote: (f, tr) => emit("player:emote", { player: f.player, slot: tr.slots[0] }),
  buy: (f, tr) => emit("shop:purchase", { player: f.player, shopName: tr.shops[0], itemId: itemId(tr.items[0]) }),
  tob: (f, tr) => emit("tob:completed", { player: f.player, mode: tr.modes[0] }),
  "ca-complete": (f, tr) => emit("combat-achievements:completed", { player: f.player, task: { name: tr.task } }),
  "level-up": (f) => PM.emitPlayerLevelUp({ player: f.player, skill: core.Skill.ATTACK, oldLevel: 1, newLevel: 2 }),
  "kill-any-one": (f, tr) => killNpc(f, tr.npcs[0]),
  "kill-each": () => {}, // driven in the loop: the last NPC's kill, the others preset
};
// What a kind needs before its last deed: the count short by one, kept where the content keeps it.
const COUNTED_BY_EVENT = new Set(["rc-essence", "motherlode-nuggets"]); // one event carries the whole amount

function setup(f, task, need) {
  const tr = task.trigger;
  if (tr.kind === "kill-each") {
    const [first, ...others] = Object.keys(tr.npcs);
    f.player.setAttribute(KILLS, { ...(f.player.getAttribute(KILLS) ?? {}), [task.id]: Object.fromEntries([[first, tr.npcs[first] - 1], ...others.map((name) => [name, tr.npcs[name]])]) });
  } else if (tr.kind === "kill-any-one") {
    f.player.setAttribute(KILLS, { ...(f.player.getAttribute(KILLS) ?? {}), [task.id]: { [tr.npcs[0]]: need - 1 } });
  } else if (need > 1 && !COUNTED_BY_EVENT.has(tr.kind)) {
    f.player.setAttribute(progressKey, { ...(f.player.getAttribute(progressKey) ?? {}), [task.id]: need - 1 });
  }
}

let areaTiles = null;
function tileInArea(area) {
  if (!areaTiles) {
    areaTiles = new Map();
    for (let x = 1000; x < 4000; x += 16) for (let y = 2500; y < 4200; y += 16) {
      const query = { x, y, league: TYPE, area: null };
      PM.emitCustomEvent("league:area-at", query);
      if (query.area !== null && !areaTiles.has(query.area)) areaTiles.set(query.area, [x, y]);
    }
  }
  return areaTiles.get(area);
}
const catalog = require("../plugins/modes/data/league-tasks.json");
function standFor(f, trigger) {
  let at = null;
  if (trigger.place !== undefined) {
    const rects = catalog.places[trigger.place].rects;
    const [a, b, c, d] = rects.reduce((best, each) => ((each[2] - each[0]) * (each[3] - each[1]) > (best[2] - best[0]) * (best[3] - best[1]) ? each : best));
    at = [Math.floor((a + c) / 2), Math.floor((b + d) / 2), catalog.places[trigger.place].z ?? 0];
  } else if (trigger.area !== undefined) {
    const tile = tileInArea(trigger.area);
    assert.ok(tile, `no tile in area ${trigger.area}`);
    at = [...tile, 0];
  }
  if (!at) return;
  f.player.moveTo(new core.Location(...at));
  f.player.needsPlacement = false;
}

// Extra keys a trigger may carry that the deed needs no more than standing for (conditions the Worker-2 kinds cover).
const IGNORED = ["kind", "count", "area", "place", "resetOn", "source", "from", "credited"];
for (const [kind, drive] of Object.entries(KINDS)) {
  test(`Trailblazer 2020: every ${kind} task completes on its own deed`, (t) => {
    const f = character(t);
    const failures = [];
    let driven = 0;
    for (const task of tasks().filter((each) => each.trigger?.kind === kind)) {
      const tr = task.trigger;
      if (["wearing", "wearingAll", "near", "outside", "solo", "window"].some((key) => key in tr)) continue;
      const need = Number(tr.count) || 1;
      try {
        setup(f, task, need);
        standFor(f, tr);
        const before = completed(f).includes(task.id);
        if (kind === "kill-each") {
          killNpc(f, Object.keys(tr.npcs)[0]);
        } else {
          const times = kind === "obtain-all" || kind === "kill-any-one" || COUNTED_BY_EVENT.has(kind) || need === 1 ? 1 : 1;
          for (let n = 0; n < times; n++) drive(f, tr);
        }
        driven++;
        if (!completed(f).includes(task.id)) failures.push(`${task.id}${before ? " (done before)" : ""}: ${JSON.stringify(tr).slice(0, 140)}`);
      } catch (error) {
        failures.push(`${task.id}: ${error.message}`);
      }
    }
    t.diagnostic(`${kind}: ${driven} driven`);
    assert.ok(driven > 0, "none driven");
    assert.deepEqual(failures, []);
  });
}

// `credited` kills (a minigame's completion) count only the credited event, not an NPC's death.
test("Trailblazer 2020: every credited kill task completes on the credited event, and not on a death", (t) => {
  const f = character(t);
  const failures = [];
  let driven = 0;
  for (const task of tasks().filter((each) => each.trigger?.kind === "kill" && each.trigger.credited === true)) {
    const tr = task.trigger;
    const need = Number(tr.count) || 1;
    try {
      f.player.setAttribute(KILLS, { ...(f.player.getAttribute(KILLS) ?? {}), [task.id]: need - 1 });
      standFor(f, tr);
      if (npcId(tr.npcs[0]) !== undefined) {
        killNpc(f, tr.npcs[0]);
        if (completed(f).includes(task.id)) failures.push(`${task.id}: a death counted`);
      }
      emit("combat-achievements:kill", { player: f.player, monster: tr.npcs[0], amount: 1 });
      driven++;
      if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(tr)}`);
    } catch (error) {
      failures.push(`${task.id}: ${error.message}`);
    }
  }
  t.diagnostic(`credited kill: ${driven} driven`);
  assert.ok(driven > 0);
  assert.deepEqual(failures, []);
});

// `prayer-bonus`: the prayer bonus the equipment screen sums, reached by wearing real prayer gear through the Wear click.
const PRAYER_GEAR = { 15: ["Proselyte sallet", "Proselyte hauberk", "Proselyte cuisse", "Holy symbol"], 30: ["Proselyte sallet", "Proselyte hauberk", "Proselyte cuisse", "Holy symbol", "Blessed spirit shield", "Ancient mace", "Rune boots"] };
test("Trailblazer 2020: every prayer-bonus task completes once enough prayer gear is worn", async (t) => {
  const failures = [];
  let driven = 0;
  for (const task of tasks().filter((each) => each.trigger?.kind === "prayer-bonus")) {
    const f = character(t);
    try {
      const gear = PRAYER_GEAR[task.trigger.min];
      assert.ok(gear, `no gear for ${task.trigger.min}`);
      for (const name of gear) await wear(f, itemId(name));
      core.BonusManager.update(f.player);
      t.diagnostic(`${task.id}: bonus ${f.player.getBonusManager().getOtherBonus()[core.BonusManager.PRAYER]}`);
      driven++;
      if (!completed(f).includes(task.id)) failures.push(task.id);
    } catch (error) {
      failures.push(`${task.id}: ${error.message}`);
    }
  }
  assert.ok(driven > 0);
  assert.deepEqual(failures, []);
});
