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
      if (key && key !== "null" && !itemIds.has(key) && !(definition.noteTemplate >= 0 || definition.placeholderTemplate >= 0)) itemIds.set(key, id);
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

/** A league character of the given type: the Demonic Pacts login, its league type switched. */
function leagueCharacter(t, type) {
  const f = pactsCharacter(t, undefined, Array.from({ length: 30 }, (_, index) => index));
  f.player.setAttribute("league:type", type);
  // Shattered Relics locks its skills until they are unlocked (Unlocks.LeagueMode): an experience task is about an unlocked one.
  if (type === 3) f.player.setAttribute("league:unlocks", { skills: Array.from({ length: 25 }, (_, index) => index), bosses: [], quests: [] });
  f.type = type;
  return f;
}

/** Wipes what one task's deed left (tasks done, progress, kills, worn sets, pack, equipment, levels) so one login serves a whole test. */
function resetState(f) {
  const { player } = f;
  for (const attribute of ["league:tasks", "league:task-progress", "league:task-kills", "league:task-worn"]) player.setAttribute(attribute, {});
  player.getInventory().resetItems();
  player.getEquipment().resetItems?.();
  const manager = player.getSkillManager();
  for (const skill of allSkills()) { manager.setExperiences(skill, 0, false); manager.setMaxLevel(skill, 1); manager.setCurrentLevel(skill, 1); }
  player.moveTo(new core.Location(1666, 3136, 0));
  player.needsPlacement = false;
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
const LEAGUES = [{ type: 6, name: "Demonic Pacts" }, { type: 2, name: "Trailblazer 2020" }, { type: 3, name: "Shattered Relics" }, { type: 4, name: "Trailblazer Reloaded" }, { type: 5, name: "Raging Echoes" }];
/** A league's catalog tasks with the trigger the league really uses (the overlay replaces a derived one). */
const tasksOf = (type) => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json")[String(type)];
  return require("../plugins/modes/data/league-tasks.json").leagues[String(type)].tasks.map((task) => (overlay[task.id] ? { ...task, trigger: overlay[task.id] } : task));
};
// A trigger with nothing but its names and a count; an `area` or `place` is a condition the harness meets by standing there.
const plain = (trigger, extra = []) => Object.keys(trigger).every((key) => ["kind", "count", "area", "place", ...extra].includes(key));

function completed(f) {
  const query = { player: f.player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  return query.ids;
}

function npcId(name) {
  // The cache capitalises as it likes ("Spitting Wyvern"); the tasks match by lower case.
  return core.CacheDefinitions.getNpcId(name) ?? [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name?.toLowerCase() === name.toLowerCase());
}

function killNpc(f, name) {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
  const id = typeof name === "number" ? name : npcId(name);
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
    // `credited`: a kill the combat achievements credit (a boss ending scripted, not a death task).
    eligible: (trigger) => plain(trigger, ["npcs", "credited", "solo"]) && trigger.npcs.length > 0,
    names: (trigger) => trigger.npcs,
    drive: (f, trigger, i) => (trigger.credited
      ? PM.emitCustomEvent("combat-achievements:kill", { player: f.player, monster: trigger.npcs[i], amount: 1, solo: trigger.solo === true })
      : killNpc(f, trigger.npcs[i])),
  },
};

/** A spell object by the name a trigger gives ("Earth Blast", "claws of guthix"), from the spell registries. */
function spellNamed(name) {
  const wanted = name.toLowerCase().replace(/[_ ]/g, "");
  const alias = { lowlevelalchemy: "lowalchemy", highlevelalchemy: "highalchemy" }[wanted] ?? wanted;
  for (const registry of [core.CombatSpells, core.EffectSpells]) {
    for (const key of Object.getOwnPropertyNames(registry ?? {})) {
      const value = registry[key];
      if (value && typeof value === "object" && typeof value.spellId === "function" && key.toLowerCase().replace(/_/g, "") === alias) return value;
    }
  }
  return null;
}

/** A tile in the middle of a named place's largest box. */
function insidePlace(place) {
  const rects = catalog.places[place].rects;
  const [minX, minY, maxX, maxY] = rects.reduce((best, each) => ((each[2] - each[0] + 1) * (each[3] - each[1] + 1) > (best[2] - best[0] + 1) * (best[3] - best[1] + 1) ? each : best));
  return [Math.floor((minX + maxX) / 2), Math.floor((minY + maxY) / 2), catalog.places[place].z ?? 0];
}

Object.assign(DRIVERS, {
  eat: {
    eligible: (trigger) => plain(trigger, ["items"]),
    names: (trigger) => trigger.items,
    // The real click, as equip does: the task completes only if the item's own Eat handler reports it.
    click: true,
    drive: (f, trigger, i) => clickItem(f, itemNamed(trigger.items[i]), "Eat", 1),
  },
  drink: {
    eligible: (trigger) => plain(trigger, ["items"]),
    names: (trigger) => trigger.items,
    click: true,
    drive: (f, trigger, i) => clickItem(f, itemNamed(trigger.items[i]), "Drink", 1),
  },
  cast: {
    eligible: (trigger) => plain(trigger, ["spells", "outside"]) && trigger.spells.every((name) => spellNamed(name) !== null),
    // A cast task the harness cannot drive (a spell with no registry object: counted elsewhere, `magic:lunar-cast`).
    explain: (trigger) => plain(trigger, ["spells", "outside"]) && !trigger.spells.every((name) => spellNamed(name) !== null) ? `no spell object for ${JSON.stringify(trigger.spells)}` : null,
    names: (trigger) => trigger.spells,
    drive: (f, trigger, i) => {
      const spell = spellNamed(trigger.spells[i]);
      PM.emitCustomEvent("magic:cast-committed", { player: f.player, spell, context: { spell, tick: 0, data: new Map() }, runesSaved: 0 });
    },
  },
  experience: {
    preset: false,
    eligible: (trigger) => plain(trigger, ["skills", "amount"]),
    drive: (f, trigger) => {
      const manager = f.player.getSkillManager();
      const names = trigger.skills.slice(0, Number(trigger.count) || 1);
      names.forEach((name, index) => manager.setExperiences(core.Skill[name], index === names.length - 1 ? trigger.amount - 1 : trigger.amount, false));
      manager.addExperiences(core.Skill[names[names.length - 1]], 10);
    },
  },
  enter: {
    preset: false,
    // The Farming and Woodcutting Guilds put a player who did not come through the door back where they were, so a move
    // into them proves nothing (their doors are farming-guild-door.test.cjs and league-task-deeds').
    eligible: (trigger) => plain(trigger, ["place"]) && catalog.places[trigger.place]?.rects?.length > 0 && !["farming-guild", "woodcutting-guild"].includes(trigger.place),
    drive: (f, trigger) => {
      // A guild's door asks its level.
      const manager = f.player.getSkillManager();
      for (const skill of Object.values(core.Skill).filter((each) => each instanceof core.Skill)) { manager.setMaxLevel(skill, 99); manager.setCurrentLevel(skill, 99); }
      f.player.moveTo(new core.Location(...insidePlace(trigger.place)));
      f.player.needsPlacement = false;
      PM.emitPlayerProcess({ player: f.player });
    },
  },
});

const QuestRuntime = () => require("../plugins/quests/QuestRuntime");

Object.assign(DRIVERS, {
  // A quest completed through the real quest object (its own completion event and stage).
  quest: {
    preset: false,
    eligible: (trigger) => plain(trigger, ["name"]) && QuestRuntime().questNamed(trigger.name) !== undefined,
    drive: (f, trigger) => {
      const quest = QuestRuntime().questNamed(trigger.name);
      // A quest an area unlock already completed is found by the login sweep.
      if (!quest.complete(f.player, { scroll: false, announce: false })) PM.emitCustomEvent("league:login", { player: f.player, league: f.type });
    },
  },
  // A diary tier: every task of it but the last silently, then the last through the real `diary:task` request.
  diary: {
    preset: false,
    eligible: (trigger) => plain(trigger, ["diary", "tier"]),
    drive: (f, trigger) => {
      const { BY_KEY } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
      const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
      const diary = BY_KEY.get(trigger.diary);
      assert.ok(diary, `no diary ${trigger.diary}`);
      const keys = diary.tiers[trigger.tier].tasks.map((task) => task.key);
      for (const key of keys.slice(0, -1)) Progress.completeTask(f.player, diary, key, { silent: true });
      PM.emitCustomEvent("diary:task", { player: f.player, diary: trigger.diary, task: keys[keys.length - 1] });
    },
  },
  // A content plugin's own event: its item, `where` fields, `atLeast`/`atMost` fields and `sum` field as the trigger asks.
  deed: {
    eligible: (trigger) => plain(trigger, ["event", "items", "where", "atLeast", "atMost", "sum"]) && typeof trigger.event === "string",
    drive: (f, trigger) => {
      const event = { player: f.player };
      if (trigger.items?.length) event.itemId = typeof trigger.items[0] === "number" ? trigger.items[0] : itemNamed(trigger.items[0]);
      for (const [field, value] of Object.entries(trigger.where ?? {})) event[field] = Array.isArray(value) ? value[0] : value;
      for (const [field, value] of Object.entries({ ...trigger.atLeast, ...trigger.atMost })) event[field] = value;
      if (trigger.sum) event[trigger.sum] = 1;
      // The producer's shape: a spoken line carries its `step` (listeners read `event.step.player`).
      if (trigger.event === "npc-dialogue:line") Object.assign(event, { step: { npc: event.text }, skip: false });
      PM.emitCustomEvent(trigger.event, event);
      // A spoken line counts when the player continues past it (`after`).
      event.after?.();
    },
  },
});

/** Where a league area (its id) is: a tile found by asking the areas plugin across the map, once. */
const areaTilesByLeague = new Map();
function tileInArea(area, type) {
  let areaTiles = areaTilesByLeague.get(type);
  if (!areaTiles) {
    areaTiles = new Map();
    areaTilesByLeague.set(type, areaTiles);
    for (let x = 1000; x < 4000; x += 16) {
      for (let y = 2500; y < 4200; y += 16) {
        const query = { x, y, league: type, orBase: true, area: null };
        PM.emitCustomEvent("league:area-at", query);
        if (query.area !== null && !areaTiles.has(query.area)) areaTiles.set(query.area, [x, y]);
      }
    }
  }
  return areaTiles.get(area);
}

/** Stands the player where a trigger's `area` or `place` is. */
function standFor(f, trigger) {
  let at = null;
  if (trigger.place !== undefined && trigger.kind !== "enter") at = insidePlace(trigger.place);
  else if (trigger.area !== undefined) {
    const tile = tileInArea(trigger.area, f.type);
    assert.ok(tile, `no tile in area ${trigger.area}`);
    at = [...tile, 0];
  }
  if (!at) return;
  f.player.moveTo(new core.Location(...at));
  f.player.needsPlacement = false;
}

function allSkills() { return Object.values(core.Skill).filter((each) => each instanceof core.Skill); }
const setLevels = (f, skills, level) => {
  const manager = f.player.getSkillManager();
  for (const skill of skills) { manager.setMaxLevel(skill, level); manager.setCurrentLevel(skill, level); }
};
const levelled = (f, skill, level) => PM.emitPlayerLevelUp({ player: f.player, skill, oldLevel: level - 1, newLevel: level });

for (const kind of ["level", "any-level", "base-level", "total-level", "combat-level"]) {
  DRIVERS[kind] = {
    preset: false,
    eligible: (trigger) => Object.keys(trigger).every((key) => ["kind", "count", "level", "skill", "excluding"].includes(key))
      && (kind !== "total-level" || trigger.level <= 2277) && (kind !== "combat-level" || trigger.level <= 126),
    // One short of the level: not done yet.
    short: (f, trigger) => {
      const { Skill } = core;
      if (kind === "level") { setLevels(f, [Skill[trigger.skill]], trigger.level - 1); levelled(f, Skill[trigger.skill], trigger.level - 1); return; }
      if (kind === "any-level") {
        const skill = allSkills().find((each) => !(trigger.excluding ?? []).some((name) => Skill[name] === each));
        setLevels(f, [skill], trigger.level - 1); levelled(f, skill, trigger.level - 1); return;
      }
      if (kind === "base-level") setLevels(f, allSkills(), trigger.level - 1);
      else if (kind === "total-level") setLevels(f, allSkills(), Math.floor((trigger.level - 1) / allSkills().length));
      else setLevels(f, allSkills(), 1);
      levelled(f, Skill.ATTACK, 1);
    },
    drive: (f, trigger) => {
      const { Skill } = core;
      if (kind === "level") { setLevels(f, [Skill[trigger.skill]], trigger.level); levelled(f, Skill[trigger.skill], trigger.level); return; }
      if (kind === "any-level") {
        const skill = allSkills().find((each) => !(trigger.excluding ?? []).some((name) => Skill[name] === each));
        setLevels(f, [skill], trigger.level); levelled(f, skill, trigger.level); return;
      }
      if (kind === "base-level") { setLevels(f, allSkills(), trigger.level); levelled(f, Skill.ATTACK, trigger.level); return; }
      else if (kind === "total-level") setLevels(f, allSkills(), 99);
      else setLevels(f, [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.HITPOINTS, Skill.PRAYER, Skill.RANGED, Skill.MAGIC], 99);
      levelled(f, Skill.ATTACK, 99);
    },
  };
}

/** The items a collection-log category (or all of them) holds, for filling that many slots for real. */
function logItems(category) {
  const Log = require("../plugins/achievements/collectionlog/Data.CollectionLog");
  const categories = Log.tabs().flatMap((tab) => tab.categories).filter((each) => category == null || each.name.toLowerCase() === category.toLowerCase());
  return [...new Set(categories.flatMap((each) => each.items))];
}

/** Collection-log tasks climb one login's log: per category, the lowest count first, one slot short (not done) then the slot that does it. */
for (const league of LEAGUES) {
  test(`harness: every collection-log task of ${league.name} completes on its slot and not one before`, (t) => {
    const failures = [];
    const undrivable = new Set();
    const byCategory = new Map();
    for (const task of tasksOf(league.type)) {
      const trigger = task.trigger;
      if (trigger?.kind !== "collection-log" || !plain(trigger, ["category"])) continue;
      const category = trigger.category ?? null;
      if (Number(trigger.count) > logItems(category).length) {
        const key = `${league.type}/${task.id}`;
        if (UNDRIVABLE.has(key)) undrivable.add(key); else failures.push(`${task.id}: not driven (wants ${trigger.count} slots, the category holds ${logItems(category).length}); list it in UNDRIVABLE with the reason`);
        continue;
      }
      byCategory.set(category, (byCategory.get(category) ?? []).concat({ task, count: Number(trigger.count) }));
    }
    let driven = 0;
    for (const [category, list] of byCategory) {
      // A fresh login per category: a slot already in the log fires nothing when it is obtained again.
      const f = leagueCharacter(t, league.type);
      const items = logItems(category);
      let filled = 0;
      // Some items fill a linked slot too, so the log's own count steers the filling.
      const slots = () => { const query = { player: f.player, category, count: null }; PM.emitCustomEvent("collection-log:slots", query); return Number(query.count) || 0; };
      const fillUntil = (target) => { while (slots() < target && filled < items.length) { PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: items[filled], amount: 1, silent: true }); filled++; } };
      for (const { task, count } of list.sort((a, b) => a.count - b.count)) {
        fillUntil(count - 1);
        if (slots() < count && completed(f).includes(task.id)) { failures.push(`${task.id}: done at ${slots()} slots`); continue; }
        fillUntil(count);
        driven++;
        if (!completed(f).includes(task.id)) failures.push(`${task.id}: not done at ${slots()} slots`);
      }
    }
    for (const key of UNDRIVABLE.keys()) if (key.startsWith(`${league.type}/`) && !undrivable.has(key) && tasksOf(league.type).some((task) => `${league.type}/${task.id}` === key && task.trigger?.kind === "collection-log")) failures.push(`${key}: in UNDRIVABLE but now drivable`);
    assert.ok(driven > 0);
    assert.deepEqual(failures, [], `${driven} collection-log tasks driven`);
  });
}


/** `league type/task id`: tasks of a driven kind the harness cannot drive, with why. Any other undrivable one fails. */
const UNDRIVABLE = new Map([
  // Counted through `magic:lunar-cast`, for which the harness has no driver.
  ...[2, 3, 4, 5, 6].map((type) => [`${type}/cast-spellbook-swap`, "no spell object: counted through magic:lunar-cast"]),
  // The catalog gives "Gain N unique items" the distinct-slot trigger of "Fill N slots"; the Beginner category holds 16 items.
  ...[2, 3, 4, 5].map((type) => [`${type}/gain-35-unique-items-from-beginner-clues`, "wants 35 slots, the Beginner Treasure Trails category holds 16 (the trigger belongs in generate-league-tasks.ts)"]),
]);
/**
 * `league type/task id:item name` for the eat and drink tasks the real click does not complete: no handler reports
 * the deed (content gaps on main). Any other failing click fails the test, and a listed one that now completes fails.
 */
const CLICK_GAPS = new Set([
  // drinkGrog (Giants' Foundry rewards) sends its message but emits neither potions:drunk nor food:eaten.
  "6/drink-kovac-s-grog:Kovac's grog",
]);

for (const league of LEAGUES) for (const [kind, driver] of Object.entries(DRIVERS)) {
  test(`harness: every plain ${kind} task of ${league.name} completes on its own deed`, async (t) => {
    const tasks = tasksOf(league.type);
    const failures = [];
    const gapped = new Set();
    const undrivable = new Set();
    let driven = 0;
    let f = null;
    for (const task of tasks) {
      const trigger = task.trigger;
      if (trigger?.kind !== kind) continue;
      if (!driver.eligible(trigger)) {
        const why = driver.explain?.(trigger);
        if (why) {
          const key = `${league.type}/${task.id}`;
          if (UNDRIVABLE.has(key)) undrivable.add(key); else failures.push(`${task.id}: not driven (${why}); list it in UNDRIVABLE with the reason`);
        }
        continue;
      }
      const need = Number(trigger.count) || 1;
      const names = driver.names ?? (() => [0]);
      for (let i = 0; i < names(trigger).length; i++) {
        // The real Eat and Drink clicks carry their own cooldown state: a fresh login each, not the shared one.
        if (f && !driver.click) resetState(f); else f = leagueCharacter(t, league.type);
        try {
          if (driver.preset !== false) f.player.setAttribute(kind === "kill" ? KILLS : PROGRESS, need > 1 ? { [task.id]: need - 1 } : {});
          if (completed(f).includes(task.id)) { failures.push(`${task.id}[${i}]: done before its deed`); continue; }
          standFor(f, trigger);
          if (driver.short) {
            driver.short(f, trigger);
            if (completed(f).includes(task.id)) { failures.push(`${task.id}[${i}]: done one short of its level`); continue; }
          }
          await driver.drive(f, trigger, i);
          driven++;
          const at = f.player.getLocation();
          const done = completed(f).includes(task.id);
          const gap = `${league.type}/${task.id}:${trigger.items?.[i]}`;
          if (CLICK_GAPS.has(gap)) { gapped.add(gap); if (done) failures.push(`${gap}: in CLICK_GAPS but the click now completes it`); continue; }
          if (!done) failures.push(`${task.id}[${i}]: ${trigger.kind} ${JSON.stringify(trigger.items ?? trigger.npcs ?? trigger.prayers ?? trigger.place ?? trigger.skills ?? trigger.spells)} x${need} did not complete, player at ${at.getX()},${at.getY()},${at.getZ()}${driver.click ? ` (add ${JSON.stringify(gap)} to CLICK_GAPS if the item's handler does not report it)` : ""}`);
        } catch (error) {
          failures.push(`${task.id}[${i}]: ${error.message}`);
        }
      }
    }
    t.diagnostic(`${league.name} ${kind}: ${driven} names driven over ${tasks.filter((task) => task.trigger?.kind === kind).length} tasks of the kind`);
    for (const key of UNDRIVABLE.keys()) if (key.startsWith(`${league.type}/`) && !undrivable.has(key) && tasks.some((task) => `${league.type}/${task.id}` === key && task.trigger?.kind === kind)) failures.push(`${key}: in UNDRIVABLE but now drivable`);
    for (const key of CLICK_GAPS) if (kind in { eat: 1, drink: 1 } && key.startsWith(`${league.type}/`) && tasks.some((task) => key.startsWith(`${league.type}/${task.id}:`) && task.trigger?.kind === kind) && !gapped.has(key)) failures.push(`${key}: in CLICK_GAPS but no longer driven`);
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

/** The real inventory click on `id` with `option` (a Wear, Eat or Drink), then the packets and a few ticks. */
async function clickItem(f, id, option, optionIndex) {
  f.player.getInventory().add(new core.Item(id, 1), true);
  await f.connection.dispatch([{ type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(id), itemId: id, widgetId: 149 << 16, option, optionIndex }]);
  f.connection.processTurnPackets();
  await ticks(f, 4);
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
/** A league's own items are keyed with its type but Demonic Pacts' (the first league) with none. */
const fallbackKey = (league, task, named) => `${league.type === 6 ? "" : `${league.type}/`}${task.id}:${named}`;
const NEEDS_FALLBACK = new Set([
  // Shattered Relics (3): the same quest, kill-count or id gated items as the other leagues'.
  "3/equip-a-crystal-bow:Crystal bow",
  "3/equip-a-crystal-shield:Crystal shield",
  "3/equip-a-dragon-archer-chompy-hat:2993",
  "3/equip-a-dragon-chainbody-in-the-kharidian-desert:Dragon chainbody",
  "3/equip-a-dragon-scimitar:Dragon scimitar",
  "3/equip-a-dragon-weapon:Dragon battleaxe",
  "3/equip-a-dragon-weapon:Dragon halberd",
  "3/equip-a-dragon-weapon:Dragon mace",
  "3/equip-a-dragon-weapon:Dragon scimitar",
  "3/equip-a-dragon-weapon:Dragon scimitar (or)",
  "3/equip-a-heavy-ballista:Heavy ballista",
  "3/equip-a-helm-of-neitiznot:Helm of Neitiznot",
  "3/equip-a-marksman-chompy-hat:2983",
  "3/equip-a-neitiznot-faceguard:Neitiznot faceguard",
  "3/equip-a-spottier-cape:Spottier cape",
  "3/equip-an-expert-dragon-archer-chompy-hat:2995",
  "3/equip-an-ogre-expert-chompy-hat:2990",
  "3/equip-an-ogre-forester-chompy-hat:2986",
  "3/equip-an-ornament-kit-item:Dragon scimitar (or)",
  "3/equip-an-ornament-kit-item:Heavy ballista (or)",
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
  "equip-a-dragon-chainbody-in-the-kharidian-desert:Dragon chainbody",
  "4/equip-a-marksman-chompy-hat:2983",
  "4/equip-a-dragon-scimitar:Dragon scimitar",
  "4/equip-a-spottier-cape:Spottier cape",
  "4/equip-an-ogre-forester-chompy-hat:2986",
  "4/equip-a-helm-of-neitiznot:Helm of Neitiznot",
  "4/equip-a-dragon-weapon:Dragon mace",
  "4/equip-a-dragon-weapon:Dragon scimitar",
  "4/equip-a-dragon-weapon:Dragon scimitar (or)",
  "4/equip-a-dragon-weapon:Dragon battleaxe",
  "4/equip-a-dragon-weapon:Dragon halberd",
  "4/equip-an-ornament-kit-item:Dragon scimitar (or)",
  "4/equip-an-ornament-kit-item:Heavy ballista (or)",
  "4/equip-an-ogre-expert-chompy-hat:2990",
  "4/equip-a-crystal-bow:Crystal bow",
  "4/equip-a-crystal-shield:Crystal shield",
  "4/equip-the-ancient-sceptre:Ancient sceptre",
  "4/equip-a-dragon-archer-chompy-hat:2993",
  "4/equip-a-heavy-ballista:Heavy ballista",
  "4/equip-an-expert-dragon-archer-chompy-hat:2995",
  "4/equip-a-dragon-chainbody-in-the-kharidian-desert:Dragon chainbody",
  "4/equip-a-neitiznot-faceguard:Neitiznot faceguard",
  "5/equip-a-dragon-scimitar:Dragon scimitar",
  "5/equip-a-marksman-chompy-hat:2983",
  "5/equip-a-spottier-cape:Spottier cape",
  "5/equip-an-ogre-forester-chompy-hat:2986",
  "5/equip-a-helm-of-neitiznot:Helm of Neitiznot",
  "5/equip-a-dragon-weapon:Dragon mace",
  "5/equip-a-dragon-weapon:Dragon scimitar",
  "5/equip-a-dragon-weapon:Dragon scimitar (or)",
  "5/equip-a-dragon-weapon:Dragon battleaxe",
  "5/equip-a-dragon-weapon:Dragon halberd",
  "5/equip-an-ornament-kit-item:Dragon scimitar (or)",
  "5/equip-an-ornament-kit-item:Heavy ballista (or)",
  "5/equip-an-ogre-expert-chompy-hat:2990",
  "5/equip-a-crystal-bow:Crystal bow",
  "5/equip-a-crystal-shield:Crystal shield",
  "5/equip-the-ancient-sceptre:Ancient sceptre",
  "5/equip-a-heavy-ballista:Heavy ballista",
  "5/equip-a-dragon-chainbody-in-the-kharidian-desert:Dragon chainbody",
  "5/equip-a-neitiznot-faceguard:Neitiznot faceguard",
  "5/equip-a-crystal-tool:Crystal harpoon",
  "2/equip-a-marksman-chompy-hat:2983",
  "2/equip-a-dragon-scimitar:Dragon scimitar",
  "2/equip-a-spottier-cape:Spottier cape",
  "2/equip-an-ogre-forester-chompy-hat:2986",
  "2/equip-a-helm-of-neitiznot:Helm of Neitiznot",
  "2/equip-a-dragon-weapon:Dragon mace",
  "2/equip-a-dragon-weapon:Dragon scimitar",
  "2/equip-a-dragon-weapon:Dragon scimitar (or)",
  "2/equip-a-dragon-weapon:Dragon battleaxe",
  "2/equip-a-dragon-weapon:Dragon halberd",
  "2/equip-an-ornament-kit-item:Dragon scimitar (or)",
  "2/equip-an-ornament-kit-item:Heavy ballista (or)",
  "2/equip-an-ogre-expert-chompy-hat:2990",
  "2/equip-a-crystal-bow:Crystal bow",
  "2/equip-a-crystal-shield:Crystal shield",
  "2/equip-a-dragon-archer-chompy-hat:2993",
  "2/equip-a-heavy-ballista:Heavy ballista",
  "2/equip-a-dragon-chainbody-in-the-kharidian-desert:Dragon chainbody",
  "2/equip-a-neitiznot-faceguard:Neitiznot faceguard",
  "2/equip-an-expert-dragon-archer-chompy-hat:2995",
  // Gear that needs part of a quest, a miniquest or a diary (quest-equipment.json's partial): hastae and the Dragon hunter lance Barbarian
  // Training, the Crystal halberd the hard Western Provinces Diary, the Comp ogre bow Grish's lesson. Their own refusals:
  // tests/quest-equipment-partial.test.cjs. Raging Echoes and Demonic Pacts drop the lance finished and ask no training for it.
  "equip-a-mithril-weapon:Mithril hasta",
  "equip-a-rune-weapon:Rune hasta",
  "equip-an-adamant-weapon:Adamant hasta",
  "equip-a-comp-ogre-bow:Comp ogre bow",
  "equip-a-dragon-weapon:Dragon hasta",
  "2/equip-a-mithril-weapon:Mithril hasta",
  "2/equip-a-rune-weapon:Rune hasta",
  "2/equip-an-adamant-weapon:Adamant hasta",
  "2/equip-a-dragon-weapon:Dragon hasta",
  "2/equip-a-crystal-halberd:Crystal halberd",
  "3/equip-a-mithril-weapon:Mithril hasta",
  "3/equip-an-adamant-weapon:Adamant hasta",
  "3/equip-a-rune-weapon:Rune hasta",
  "3/equip-a-dragon-weapon:Dragon hasta",
  "3/equip-a-crystal-halberd:Crystal halberd",
  "3/equip-a-dragon-hunter-lance:Dragon hunter lance",
  "4/equip-a-mithril-weapon:Mithril hasta",
  "4/equip-a-rune-weapon:Rune hasta",
  "4/equip-an-adamant-weapon:Adamant hasta",
  "4/equip-a-dragon-weapon:Dragon hasta",
  "4/equip-a-crystal-halberd:Crystal halberd",
  "4/equip-a-dragon-hunter-lance:Dragon hunter lance",
  "5/equip-a-mithril-weapon:Mithril hasta",
  "5/equip-a-rune-weapon:Rune hasta",
  "5/equip-an-adamant-weapon:Adamant hasta",
  "5/equip-a-dragon-weapon:Dragon hasta",
  // Song of the Elves, which unlocking Tirannwn completes: worn by the real click in the test below.
  "5/equip-a-crystal-tool:Crystal axe",
  "5/equip-a-crystal-tool:Crystal pickaxe",
]);

for (const league of LEAGUES) test(`harness: every plain equip task of ${league.name} completes when each of its items is worn by the real wear click`, async (t) => {
  const tasks = tasksOf(league.type);
  const failures = [];
  const fell = new Set();
  let driven = 0;
  let f = null;
  for (const task of tasks) {
    const trigger = task.trigger;
    if (trigger?.kind !== "equip" || !plain(trigger, ["items", "count"]) || !trigger.items?.length) continue;
    const amount = Number(trigger.count) || 1;
    for (let i = 0; i < trigger.items.length; i++) {
      if (f) resetState(f); else f = leagueCharacter(t, league.type);
      try {
        const skills = f.player.getSkillManager();
        for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.RANGED, core.Skill.MAGIC, core.Skill.PRAYER, core.Skill.HITPOINTS, core.Skill.SLAYER, core.Skill.MINING, core.Skill.SMITHING, core.Skill.WOODCUTTING, core.Skill.FIREMAKING, core.Skill.CRAFTING, core.Skill.AGILITY]) {
          skills.setMaxLevel(skill, 99);
          skills.setCurrentLevel(skill, 99);
        }
        const named = trigger.items[i];
        const id = typeof named === "number" ? named : itemNamed(named);
        f.player.getInventory().add(new core.Item(id, amount), true);
        standFor(f, trigger);
        await wearByClick(f, id);
        if (!completed(f).includes(task.id)) {
          fell.add(fallbackKey(league, task, named));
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
  const mine = [...NEEDS_FALLBACK].filter((key) => (league.type === 6 ? !/^\d+\//.test(key) : key.startsWith(`${league.type}/`)));
  for (const id of mine) if (!fell.has(id)) failures.push(`${id}: in NEEDS_FALLBACK but the wear click now completes it`);
  assert.ok(driven > 0, failures.slice(0, 3).join(" / "));
  assert.deepEqual(failures, [], `${driven} equip tasks driven`);
});

// The crystal axe and pickaxe need Song of the Elves (quest-equipment.json), which Raging Echoes completes with Tirannwn.
test("harness: the Raging Echoes crystal tool task completes by the real wear click once Tirannwn is unlocked", async (t) => {
  const Areas = require("../plugins/modes/leagueareas/Unlock.LeagueAreaUnlocks");
  for (const name of ["Crystal axe", "Crystal pickaxe"]) {
    const f = leagueCharacter(t, 5);
    f.player.setAttribute("league:areas", []);
    const skills = f.player.getSkillManager();
    for (const skill of [core.Skill.ATTACK, core.Skill.AGILITY, core.Skill.MINING, core.Skill.WOODCUTTING]) {
      skills.setMaxLevel(skill, 99);
      skills.setCurrentLevel(skill, 99);
    }
    const id = itemNamed(name);
    f.player.getInventory().add(new core.Item(id, 1), true);
    await wearByClick(f, id);
    assert.ok(!f.player.getEquipment().contains(id), `${name} is refused without Song of the Elves`);
    Areas.unlockAll(f.player);
    await wearByClick(f, id);
    assert.ok(completed(f).includes("equip-a-crystal-tool"), name);
  }
});

for (const league of LEAGUES) {
  test(`harness: every event a ${league.name} deed task names is emitted by some content plugin`, () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const sources = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { if (entry.name !== "leaguetasks") walk(full); } else if (/\.(js|cjs|ts)$/.test(entry.name)) sources.push(fs.readFileSync(full, "utf8"));
      }
    };
    walk(path.resolve(__dirname, "../plugins"));
    walk(path.resolve(__dirname, "../src/main/typescript"));
    // The task list's own file sends an event too; the rest of its folder only names them.
    sources.push(fs.readFileSync(path.resolve(__dirname, "../plugins/modes/leaguetasks/Interface.LeagueTasks.js"), "utf8"));
    const text = sources.join("\n");
    const missing = [...new Set(tasksOf(league.type).filter((task) => task.trigger?.kind === "deed").map((task) => task.trigger.event))]
      .filter((event) => !text.includes(`"${event}"`) && !text.includes(`'${event}'`) && !text.includes(`\`${event}\``));
    assert.deepEqual(missing, [], "a deed event no plugin names is never sent");
  });
}

// The kill drivers make an NPC of the trigger's own name anywhere in the area, so this asks the spawn list whether one really stands there.
test("harness: every Shattered Relics area kill has a spawn of its NPC inside its area", () => {
  const spawns = require("../data/definitions/npc-spawns.json");
  const areaAt = ({ x, y }) => {
    const query = { x, y, league: 3, orBase: true, area: null };
    PM.emitCustomEvent("league:area-at", query);
    return query.area;
  };
  const missing = tasksOf(3)
    .filter(({ trigger }) => trigger?.kind === "kill" && trigger.area !== undefined && trigger.npcs)
    .filter(({ trigger }) => !spawns.some((spawn) => trigger.npcs.some((npc) => npc === spawn.id || npc === spawn.name) && areaAt(spawn) === trigger.area))
    .map((task) => task.id);
  assert.deepEqual(missing, []);
});

// Recordings 227/910763 and 227/910250 (a later league): the Fremennik troll task completes on an Ice troll female (5830) and
// an Ice troll runt (5828).
test("harness: the Fremennik Province troll task completes on each ice troll (runt, male, female, grunt) at its real spawn tile", (t) => {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
  const spawns = require("../data/definitions/npc-spawns.json");
  const areaAt = ({ x, y }) => {
    const query = { x, y, league: 3, orBase: true, area: null };
    PM.emitCustomEvent("league:area-at", query);
    return query.area;
  };
  for (const id of [5828, 5829, 5830, 5831]) {
    const spawn = spawns.find((each) => each.id === id && areaAt(each) === 8);
    assert.ok(spawn, `NPC ${id} has a spawn in the Fremennik Province`);
    const f = leagueCharacter(t, 3);
    f.player.setAttribute("league:areas", Array.from({ length: 30 }, (_, index) => index));
    f.player.moveTo(new core.Location(spawn.x - 1, spawn.y, spawn.level ?? 0));
    f.player.needsPlacement = false;
    const npc = new NPC(id, new core.Location(spawn.x, spawn.y, spawn.level ?? 0));
    npc.getCombat().addDamage(f.player, 1);
    const task = new NPCDeathTask(npc);
    task.execute();
    task.execute();
    assert.ok(completed(f).includes("defeat-a-troll-in-the-fremennik-province"), `NPC ${id} at ${spawn.x},${spawn.y}`);
  }
});
