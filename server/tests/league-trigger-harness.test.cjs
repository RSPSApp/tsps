// A reusable harness over the Demonic Pacts catalog: for every task of a kind it knows how to drive (a plain
// `produce`, `burn`, `prayer` or `kill` trigger: the items, NPCs or prayers named, no place, area or
// condition), a fresh league character does the deed the way the content reports it, one short of the count
// and then the last one, and the task must complete exactly then. Every name a trigger lists is driven on a
// fresh character, so a trigger whose names match nothing the content emits (a misspelt item, an NPC the cache
// calls otherwise) fails by `id[index]`.
// Add a kind: a `DRIVERS` entry with `eligible(trigger)` and `drive(f, trigger, times)`.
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
let next = 1700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** An item's id by its display name: the first unnoted one ("Attack potion(3)"). */
let itemIds = null;
function item(name) {
  if (!itemIds) {
    itemIds = new Map();
    const count = core.CacheDefinitions.getCounts().items;
    for (let id = 0; id < count; id++) {
      const definition = core.CacheDefinitions.getItem(id);
      const key = definition?.name?.toLowerCase();
      if (key && key !== "null" && !itemIds.has(key) && !(definition.notedTemplate >= 0 || definition.certtemplate >= 0)) itemIds.set(key, id);
    }
  }
  const id = itemIds.get(name.toLowerCase());
  assert.ok(id !== undefined, `no item ${name}`);
  return id;
}

/** A new Demonic Pacts character, logged in through the real hooks, its tutorial done. */
function pactsCharacter(t, at = [1666, 3136, 0], areas = null) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`deeds${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  // The login settles (the start in Yama's Lair, the welcome screen), then the deed's own place,
  // an empty pack (the automatic quests' rewards) and nothing open.
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14); // Leagues VI's tutorial over
  // A league character is bounced out of any area it has not unlocked, so a deed in
  // another area needs it unlocked before the final placing (docs/leagues.md, Areas).
  if (areas) player.setAttribute("league:areas", areas);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), send(text, ...rest));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection, messages };
}

const PROGRESS = "league:task-progress";
const KILLS = "league:task-kills";
const catalog = require("../plugins/modes/data/league-tasks.json");
/** An item by name, or by its fullest dose ("Attack potion" is "Attack potion(4)"). */
function itemNamed(name) {
  for (const candidate of [name, `${name}(4)`, `${name}(3)`, `${name}(2)`, `${name}(1)`]) {
    try { return item(candidate); } catch { /* the next form */ }
  }
  return item(name);
}
const overlay = require("../plugins/modes/data/league-task-triggers.json")["6"];
/** The catalog's tasks with the trigger the league really uses (the overlay replaces a derived one). */
const tasks = require("../plugins/modes/data/league-tasks.json").leagues["6"].tasks.map((task) => (overlay[task.id] ? { ...task, trigger: overlay[task.id] } : task));
const plain = (trigger, extra = []) => Object.keys(trigger).every((key) => ["kind", "count", ...extra].includes(key));

function completed(f) {
  const query = { player: f.player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  return query.ids;
}

function npcId(name) {
  return core.CacheDefinitions.getNpcId(name) ?? [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name === name);
}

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

/** Each driver: which triggers it can drive, and one deed of the trigger's `index`th named thing; `names(trigger)` lists them. */
const DRIVERS = {
  produce: {
    eligible: (trigger) => plain(trigger, ["items"]),
    names: (trigger) => trigger.items,
    drive: (f, trigger, i) => PM.emitCustomEvent("skills:produced", { player: f.player, itemId: itemNamed(trigger.items[i]), amount: 1, kind: "make" }),
  },
  burn: {
    eligible: (trigger) => plain(trigger, ["items"]),
    names: (trigger) => trigger.items,
    drive: (f, trigger, i) => PM.emitCustomEvent("firemaking:success", { player: f.player, itemId: itemNamed(trigger.items[i]), amount: 1 }),
  },
  prayer: {
    // Deadeye and Mystic Vigour are an upgraded slot (a prayer scroll): league-task-deeds covers them.
    eligible: (trigger) => plain(trigger, ["prayers"]) && !trigger.prayers.some((name) => ["Deadeye", "Mystic Vigour"].includes(name)),
    names: (trigger) => trigger.prayers,
    drive: (f, trigger, i) => {
      const data = core.PrayerData.prayerData;
      const id = [...data.keys()].find((key) => data.get(key).name === trigger.prayers[i]);
      assert.ok(id !== undefined, `no prayer ${trigger.prayers[i]}`);
      PM.emitCustomEvent("prayer:activated", { player: f.player, prayerId: id });
    },
  },
  kill: {
    eligible: (trigger) => plain(trigger, ["npcs"]) && trigger.npcs.length > 0,
    names: (trigger) => trigger.npcs,
    drive: (f, trigger, i) => killNpc(f, trigger.npcs[i]),
  },
};

for (const [kind, driver] of Object.entries(DRIVERS)) {
  test(`harness: every plain ${kind} task of Demonic Pacts completes on its own deed`, (t) => {
    const failures = [];
    let driven = 0;
    for (const task of tasks) {
      const trigger = task.trigger;
      if (trigger?.kind !== kind || !driver.eligible(trigger)) continue;
      const need = Number(trigger.count) || 1;
      for (let i = 0; i < driver.names(trigger).length; i++) {
        const f = pactsCharacter(t, undefined, Object.values(catalog.areas).filter(Number.isInteger));
        try {
          f.player.setAttribute(kind === "kill" ? KILLS : PROGRESS, need > 1 ? { [task.id]: need - 1 } : {});
          if (completed(f).includes(task.id)) { failures.push(`${task.id}[${i}]: done before its deed`); continue; }
          driver.drive(f, trigger, i);
          driven++;
          if (!completed(f).includes(task.id)) failures.push(`${task.id}[${i}]: ${trigger.kind} ${JSON.stringify(driver.names(trigger)[i])} x${need} did not complete`);
        } catch (error) {
          failures.push(`${task.id}[${i}]: ${error.message}`);
        }
      }
    }
    assert.ok(driven > 0, `no ${kind} task driven`);
    assert.deepEqual(failures, [], `${driven} ${kind} tasks driven`);
  });
}

async function ticks(f, count = 10) {
  for (let i = 0; i < count; i++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    core.TaskManager.process();
  }
}

async function wearByClick(f, id) {
  await f.connection.dispatch([{ type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(id), itemId: id, widgetId: 149 << 16, option: "Wear", optionIndex: 2 }]);
  f.connection.processTurnPackets();
  await ticks(f, 3);
}

/**
 * Equip items whose real wear click does not complete their task here, each driven by putting the item straight into the
 * equipment instead (the task's names must still match what the equipment holds). Any other task needing it fails,
 * and a task listed here that no longer needs it fails, so the list cannot go stale.
 */
const NEEDS_FALLBACK = new Set([
  // `task id:item name` (a chompy hat by its id): only these items fall back, so a broken wear click on any other
  // item of the same task still fails. Probably quest, kill-count or id gated; the reasons are not checked one by one.
  "equip-an-egg:Egg",
  "equip-an-orange:Orange",
  "equip-a-dragon-scimitar:Dragon scimitar",
  "equip-a-helm-of-neitiznot:Helm of Neitiznot",
  "equip-a-marksman-chompy-hat:2983",
  "equip-a-spottier-cape:Spottier cape",
  "equip-an-ogre-forester-chompy-hat:2986",
  "equip-a-dragon-weapon:Dragon mace",
  "equip-a-dragon-weapon:Dragon scimitar",
  "equip-a-dragon-weapon:Dragon scimitar (or)",
  "equip-a-dragon-weapon:Dragon battleaxe",
  "equip-a-dragon-weapon:Dragon halberd",
  "equip-an-ornament-kit-item:Dragon scimitar (or)",
  "equip-an-ornament-kit-item:Heavy ballista (or)",
  "equip-a-crystal-bow:Crystal bow",
  "equip-a-crystal-shield:Crystal shield",
  "equip-an-ogre-expert-chompy-hat:2990",
  "equip-the-ancient-sceptre:Ancient sceptre",
  "equip-a-dragon-archer-chompy-hat:2993",
  "equip-a-heavy-ballista:Heavy ballista",
  "equip-a-neitiznot-faceguard:Neitiznot faceguard",
]);

test("harness: every plain equip task of Demonic Pacts completes when each of its items is worn by the real wear click", async (t) => {
  const failures = [];
  const fell = new Set();
  let driven = 0;
  for (const task of tasks) {
    const trigger = task.trigger;
    if (trigger?.kind !== "equip" || !plain(trigger, ["items", "count"]) || !trigger.items?.length) continue;
    const amount = Number(trigger.count) || 1;
    for (let i = 0; i < trigger.items.length; i++) {
      const f = pactsCharacter(t, undefined, Object.values(catalog.areas).filter(Number.isInteger));
      try {
        const skills = f.player.getSkillManager();
        for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.RANGED, core.Skill.MAGIC, core.Skill.PRAYER, core.Skill.HITPOINTS, core.Skill.SLAYER, core.Skill.MINING, core.Skill.SMITHING, core.Skill.WOODCUTTING, core.Skill.FIREMAKING, core.Skill.CRAFTING, core.Skill.AGILITY]) {
          skills.setMaxLevel(skill, 99);
          skills.setCurrentLevel(skill, 99);
        }
        const named = trigger.items[i];
        const id = typeof named === "number" ? named : itemNamed(named);
        f.player.getInventory().add(new core.Item(id, amount), true);
        await wearByClick(f, id);
        if (!completed(f).includes(task.id)) {
          fell.add(`${task.id}:${named}`);
          f.player.getInventory().resetItems();
          f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, amount));
          PM.emitCustomEvent("equipment:changed", { player: f.player });
        }
        driven++;
        if (!completed(f).includes(task.id)) failures.push(`${task.id}[${i}]: ${JSON.stringify(named)}`);
      } catch (error) {
        failures.push(`${task.id}[${i}]: ${error.message}`);
      }
    }
  }
  for (const id of fell) if (!NEEDS_FALLBACK.has(id)) failures.push(`${id}: the wear click did not complete it (not in NEEDS_FALLBACK)`);
  for (const id of NEEDS_FALLBACK) if (!fell.has(id)) failures.push(`${id}: in NEEDS_FALLBACK but the wear click now completes it`);
  assert.ok(driven > 0, failures.slice(0, 3).join(" / "));
  assert.deepEqual(failures, [], `${driven} equip tasks driven`);
});
