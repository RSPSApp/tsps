// Run after `yarn build`: node --test tests/god-wars-combat-achievements.test.cjs
// The God Wars generals' Combat Achievements that the fight decides
// (plugins/bosses/godwars/CombatAchievements.GodWars.js). Every plugin is loaded and World.process runs
// the fights: a player rents a private chamber at its door (or walks into the shared one), the attacks,
// hits, freezes, recoil, thralls and deaths are the game's own, and a task counts as earned when its
// "completed a ... combat task" line reaches the player. Only the dice are held: what a hit rolls, which of
// its attacks a general picks, and how many hitpoints a monster has left.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, afterEach, before, beforeEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { CombatSpells } = require("../dist/game/content/combat/magic/CombatSpells");
const { ArceuusThralls } = require("../dist/game/content/combat/magic/ArceuusThralls");
const { MagicSpellbook } = require("../dist/game/model/MagicSpellbook");
const Common = require("../plugins/bosses/godwars/Common.GodWars");
const Chambers = require("../plugins/bosses/godwars/Chambers.GodWars");
const Tasks = require("../plugins/bosses/godwars/CombatAchievements.GodWars");
const Cannon = require("../plugins/items/dwarfcannon/Common.DwarfCannon");
const Setup = require("../plugins/items/dwarfcannon/Setup.DwarfCannon");
const Ammo = require("../plugins/items/dwarfcannon/Ammo.DwarfCannon");
const Decay = require("../plugins/items/dwarfcannon/Decay.DwarfCannon");

const COINS = 995;
const COMPLETED = /completed an? \w+ combat task: (.+) \(\d+ points?\)/;

let core;
let dice;
let deaths = [];
let attacks = [];
let errors = [];
let serial = 0;
let respawnTicks;
const originalError = console.error;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.ObjectDefinition.init();
  new NpcDefinitionLoader().load();
  new NpcSpawnDefinitionLoader().load();
  PluginManager.emitServerStartup({});
  respawnTicks = Common.data.respawnTicks;
  const api = PluginManager.createApi("GodWarsCombatAchievementsTest");
  api.onCombatHitRoll((roll) => { roll.forceAccurate = true; });
  api.onCustomEvent("combat:hit-rolled", (roll) => {
    roll.damage = roll.attacker.isPlayer() ? dice.player : dice.npcs.get(roll.attacker.getId()) ?? 0;
  });
  // The Arceuus demonbane spells need A Kingdom Divided.
  api.onCustomEvent("quest:is-complete", (request) => { request.complete = true; });
  api.onNpcDeath(({ npc }) => deaths.push(npc));
  api.onCustomEvent("combat:damage-applied", ({ target, hit }) => { if (target === watching?.npc) watching.origins.push(hit.getOrigin()); });
  api.onCustomEvent("combat:attack-started", ({ attacker, target }) => attacks.push([attacker, target]));
  // Which attack: chooseGraardor, chooseKril, chooseZilyana and chooseKreeArra take the first of theirs on a 0.
  const roll = core.Misc.randomInclusive;
  core.Misc.randomInclusive = (low, high) => (low === 0 && high in dice.attack ? dice.attack[high] : roll.call(core.Misc, low, high));
});
after(() => PluginManager.emitServerShutdown({}));

beforeEach(() => {
  // 4: Kree'arra's wind knockback roll (0-4) never lands here (4 is not < 2): a knock
  // interrupts the pinned loops below (a range-1 salamander user slid out of reach
  // mid-kill). The real slide keeping the player's attack is pinned by its own case
  // below, which sets this die to 0. No other roll in these fights uses (0, 4).
  dice = { player: 5, npcs: new Map(), attack: { 1: 1, 2: 1, 4: 4, 8: 1 } };
  deaths = [];
  attacks = [];
  errors = [];
  console.error = (...args) => errors.push(args.map(String).join(" "));
});
afterEach(() => {
  console.error = originalError;
  Common.data.respawnTicks = respawnTicks;
  assert.deepEqual(errors, [], "nothing was caught and logged");
});

const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };
function until(what, done, limit = 120) {
  for (let i = 0; i < limit && !done(); i++) core.World.process();
  assert.ok(done(), what);
}

/** A logged-in player with every skill at 99, outside a general's door. */
function adventurer(t, key) {
  const faction = Common.factionByKey(key);
  const channel = { kind: "websocket", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const name = `gwdca${++serial}`;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  const messages = [];
  const sender = player.getPacketSender();
  const send = sender.sendMessage;
  t.mock.method(sender, "sendMessage", function (text, ...rest) { messages.push(String(text).replace(/<[^>]+>/g, "")); return send.call(this, text, ...rest); });
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    if (Chambers.instanceOf(player)) player.moveTo(Common.toLocation(faction.door.outside));
    ticks(2);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    player.getArea()?.leave(player, true);
    if (player.isRegistered()) core.World.getPlayers().remove(player);
  });
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  player.setAutoRetaliate(false);
  sender.sendVarbit(12454, 1); // ca_failure_notifications_enabled, on by default for a login
  core.RegionManager.loadMapFiles(faction.door.outside[0], faction.door.outside[1]);
  player.moveTo(Common.toLocation(faction.door.outside));
  AreaManager.process(player);
  player.setNeedsPlacement(false);
  const tasks = () => messages.map((text) => COMPLETED.exec(text)?.[1]).filter(Boolean);
  const connection = new ClientConnection(channel);
  connection.player = player;
  return { player, faction, messages, tasks, connection };
}

/** A click through the real packet route: queued packets are taken at once, as a turn would. */
async function sendClick(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

/**
 * Steps the world one tick at a time until a knock moves the player, returning the
 * 1-based tick it moved on, the tick of the general's attack that tick and the
 * general's attack ticks from then until `after` more of them land.
 */
function knockWatch(f, after = 0) {
  const { player, general } = f;
  let prev = player.getLocation();
  const generalAttacks = [];
  let knockTick = null;
  for (let tick = 1; tick <= 400; tick++) {
    const from = attacks.length;
    core.World.process();
    if (attacks.slice(from).some(([attacker]) => attacker === general)) generalAttacks.push(tick);
    const at = player.getLocation();
    if (knockTick === null && (at.getX() !== prev.getX() || at.getY() !== prev.getY())) {
      knockTick = tick;
      var fromTile = [prev.getX(), prev.getY()];
    }
    prev = at;
    if (knockTick !== null && generalAttacks.filter((t) => t >= knockTick).length > after) {
      return { knockTick, generalAttacks, fromTile };
    }
  }
  assert.fail("no knockback moved the player");
}

/** In a private chamber, rented at the door, with its general and three bodyguards. */
function rent(t, key) {
  const f = adventurer(t, key);
  openPrivate(f);
  return f;
}

function clickDoor({ player, faction }, clickType) {
  Common.setEssence(player, faction, Common.data.essence.required);
  const [x, y, z] = faction.door.tile;
  const object = core.World.findCacheObject(player, faction.door.id, new core.Location(x, y, z));
  assert.ok(object, "the chamber's door is on the map");
  assert.equal(PluginManager.emitObjectInteraction({ player, object, objectId: object.getId(), location: object.getLocation(), clickType, handled: false }), true);
}

function openPrivate(f) {
  const { player } = f;
  player.getInventory().adds(COINS, Common.data.instanceCost);
  clickDoor(f, 2);
  until("the private chamber opens", () => Chambers.instanceOf(player)?.hasMember(player));
  const area = Chambers.instanceOf(player);
  f.npcs = () => area.entities.filter((entity) => entity.isNpc() && entity.getHitpoints() > 0);
  meetChamber(f);
}

/** Through the door into the shared chamber, with whoever is there. */
function walkIn(f) {
  const { player, faction } = f;
  player.setNeedsPlacement(false);
  clickDoor(f, 1);
  until("the player is inside", () => Common.factionForRoom(player.getLocation()) === faction);
  f.npcs = () => [...core.World.getNpcs()].filter((npc) => npc && npc.getHitpoints() > 0 && !npc.getPrivateArea()
    && [faction.general, ...faction.bodyguards].includes(npc.getId()));
  until("the general and his bodyguards are there", () => f.npcs().length === 4, respawnTicks + 20);
  meetChamber(f);
}

function walkOut({ player, faction }) {
  clickDoor({ player, faction }, 1);
  until("the player is outside", () => Common.factionForRoom(player.getLocation()) === null);
}

function meetChamber(f) {
  f.general = f.npcs().find((npc) => npc.getId() === f.faction.general);
  f.guards = f.npcs().filter((npc) => f.faction.bodyguards.includes(npc.getId()));
  assert.ok(f.general);
  assert.equal(f.guards.length, 3);
}

/** Puts items on through the equip packet; a stackable one as 5,000. */
function wear(player, ...ids) {
  for (const id of ids) {
    const slot = player.getInventory().getEmptySlot();
    player.getInventory().setItem(slot, new core.Item(id, new core.Item(id, 1).getDefinition().isStackable() ? 5000 : 1));
    EquipPacketListener.equip(player, id, slot, core.Inventory.INTERFACE_ID);
    assert.ok(player.getEquipment().getItems().some((item) => item.getId() === id), `wearing ${id}`);
    player.getInventory().setItem(slot, new core.Item(-1));
  }
}

/** Attacks until the monster is dead, its last `hitpoints` the player's to take, and its death has been settled. */
function kill(f, npc, hitpoints = 1) {
  npc.setHitpoints(hitpoints);
  f.player.getCombat().attack(npc);
  until(`${npc.getId()} dies`, () => deaths.includes(npc));
  f.player.getCombat().reset();
}

const I = () => core.ItemIdentifiers;
const BOW = () => [I().MAGIC_SHORTBOW, I().RUNE_ARROW];
const earned = (f, task) => f.tasks().includes(task);

/** One spell cast at the target, with the runes for it. */
function cast(f, spell, target) {
  const { player } = f;
  for (const rune of [554, 555, 556, 557, 558, 560, 561, 562, 563, 564, 565, 566]) {
    if (player.getInventory().getAmount(rune) < 100) player.getInventory().adds(rune, 5000);
  }
  player.setSpellbook(spell.getSpellbook());
  player.getCombat().setCastSpell(spell);
  player.getCombat().attack(target);
}

/** The general's or a bodyguard's next hits land for `damage` until the player has felt one. */
function hurt(f, npc, damage = 3) {
  dice.npcs.set(npc.getId(), damage);
  f.player.setHitpoints(99);
  until(`${npc.getId()} hurts the player`, () => f.player.getHitpoints() < 99);
  dice.npcs.delete(npc.getId());
  ticks(6); // Whatever else it had in the air has landed.
  f.player.setHitpoints(99);
}

/** The monster attacks the player once more, for whatever its dice say. */
function attacked(f, npc) {
  const from = attacks.length;
  until(`${npc.getId()} attacks`, () => attacks.slice(from).some(([attacker, target]) => attacker === npc && target === f.player));
  ticks(4);
}

/** Where each splat the monster takes comes from: null for an attack, else "recoil", "vengeance" or "thrall". */
let watching = null;
function landed(npc) {
  watching = { npc, origins: [] };
  return watching.origins;
}

/** Burning claws' burn, without the hits of the special that starts it. */
function burn(f, npc) {
  const event = { attacker: f.player, target: npc, severity: "normal", damage: 10, applied: false };
  PluginManager.emitCustomEvent("combat:burn", event);
  assert.equal(event.applied, true);
}

/** The next general of the same chamber. */
function next(f) {
  const last = f.general;
  const back = () => f.npcs().find((npc) => npc !== last && npc.getId() === f.faction.general);
  until("the general is back", () => back() !== undefined, respawnTicks + 20);
  f.general = back();
}

test("the tasks are the cache's, each under its general", () => {
  const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
  const names = { bandos: "General Graardor", armadyl: "Kree'arra", saradomin: "Commander Zilyana", zamorak: "K'ril Tsutsaroth" };
  let count = 0;
  for (const tables of Object.values(Tasks._test)) {
    for (const [key, tasks] of Object.entries(tables)) {
      const cache = Data.monsterNamed(names[key]).tasks.map((task) => task.name);
      for (const task of Object.keys(tasks)) {
        assert.ok(cache.includes(task), `${names[key]}: ${task}`);
        count++;
      }
    }
  }
  assert.equal(count, 23);
});

// ------------------------------------------------------------------ all four generals: the bodyguards

const SHOWDOWNS = { bandos: "General Showdown", armadyl: "Airborne Showdown", saradomin: "Commander Showdown", zamorak: "Demonic Showdown" };

for (const [key, task] of Object.entries(SHOWDOWNS)) {
  test(`${task}: finished off with all three bodyguards dead`, (t) => {
    const f = rent(t, key);
    wear(f.player, ...BOW());
    for (const guard of f.guards) kill(f, guard);
    f.general.setHitpoints(1);
    f.player.getCombat().attack(f.general);
    until("the killing hit lands", () => f.general.getHitpoints() <= 0);
    assert.ok(earned(f, task), "on the killing hit's tick");
    assert.equal(deaths.includes(f.general), false, "the death comes later");
  });

  test(`${task}: not with one bodyguard left`, (t) => {
    const f = rent(t, key);
    wear(f.player, ...BOW());
    for (const guard of f.guards.slice(0, 2)) kill(f, guard);
    kill(f, f.general);
    assert.equal(earned(f, task), false);
  });
}

// ------------------------------------------------------------------ General Graardor

const FREEZER_LINE = /failed Ourg Freezer II/;

test("General Graardor killed on his feet, his sergeants alive, after an attack that hurt nobody: only Keep Away", (t) => {
  const f = rent(t, "bandos");
  wear(f.player, I().ABYSSAL_WHIP);
  attacked(f, f.general);
  kill(f, f.general);
  assert.deepEqual(f.tasks(), ["Keep Away"]);
});

test("Ourg Freezer: killed while an Ice spell holds him, not once it has worn off", (t) => {
  const f = rent(t, "bandos");
  wear(f.player, I().ABYSSAL_WHIP);
  attacked(f, f.general);
  cast(f, CombatSpells.ICE_BARRAGE, f.general);
  until("he is frozen", () => f.general.getTimers().has(core.TimerKey.FREEZE));
  until("the freeze wears off", () => !f.general.getTimers().has(core.TimerKey.FREEZE));
  kill(f, f.general);
  assert.equal(earned(f, "Ourg Freezer"), false);

  next(f);
  cast(f, CombatSpells.ICE_BARRAGE, f.general);
  until("he is frozen", () => f.general.getTimers().has(core.TimerKey.FREEZE));
  kill(f, f.general);
  assert.ok(earned(f, "Ourg Freezer"));
  const line = f.messages.findIndex((text) => COMPLETED.exec(text)?.[1] === "Ourg Freezer");
  const count = f.messages.findLastIndex((text) => /General Graardor kill count/.test(text));
  assert.ok(line > count, "after the kill count, as the recordings have it");
});

test("Ourg Freezer: the spell that kills him also counts (Wiki)", (t) => {
  const f = rent(t, "bandos");
  f.general.setHitpoints(1);
  cast(f, CombatSpells.ICE_BARRAGE, f.general);
  until("he dies", () => deaths.includes(f.general));
  assert.ok(earned(f, "Ourg Freezer"));
});

test("Ourg Freezer II: killed out of his reach, held there, before he attacks anyone", (t) => {
  const f = rent(t, "bandos");
  cast(f, CombatSpells.ICE_BARRAGE, f.general);
  until("he is frozen", () => f.general.getTimers().has(core.TimerKey.FREEZE));
  wear(f.player, ...BOW());
  kill(f, f.general);
  assert.ok(earned(f, "Ourg Freezer II"));
  assert.equal(f.messages.some((text) => FREEZER_LINE.test(text)), false);
});

test("Ourg Freezer II: one attack fails it, with the recorded line said once a life", (t) => {
  const f = rent(t, "bandos");
  wear(f.player, I().ABYSSAL_WHIP);
  attacked(f, f.general);
  attacked(f, f.general);
  const lines = f.messages.filter((text) => FREEZER_LINE.test(text));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^You have failed Ourg Freezer II: General Graardor attacked someone\.$/);
  kill(f, f.general);
  assert.equal(earned(f, "Ourg Freezer II"), false);
});

test("Keep Away: damage from him or from a sergeant fails it", (t) => {
  for (const source of ["general", "bodyguard"]) {
    const f = rent(t, "bandos");
    wear(f.player, I().ABYSSAL_WHIP);
    hurt(f, source === "general" ? f.general : f.guards[2]);
    kill(f, f.general);
    assert.equal(earned(f, "Keep Away"), false, source);
  }
});

test("Defence Matters: two kills in a row without damage from the sergeants; his own doesn't matter", (t) => {
  const f = rent(t, "bandos");
  wear(f.player, I().ABYSSAL_WHIP);
  Common.data.respawnTicks = 10;
  hurt(f, f.general);
  kill(f, f.general);
  assert.equal(earned(f, "Defence Matters"), false, "one kill");
  next(f);
  hurt(f, f.general);
  kill(f, f.general);
  assert.ok(earned(f, "Defence Matters"));
});

test("Defence Matters: a sergeant's damage in a kill or between two starts the pair over", (t) => {
  const f = rent(t, "bandos");
  wear(f.player, I().ABYSSAL_WHIP);
  Common.data.respawnTicks = 30;
  kill(f, f.general);
  next(f);
  hurt(f, f.guards[2]);
  kill(f, f.general);
  assert.equal(earned(f, "Defence Matters"), false, "hurt in the second");
  next(f);
  kill(f, f.general);
  assert.equal(earned(f, "Defence Matters"), false, "the first of a new pair");
  hurt(f, f.guards[2]);
  assert.equal(f.npcs().some((npc) => npc.getId() === f.faction.general), false, "he was still dead");
  next(f);
  f.general.setHitpoints(1);
  f.player.getCombat().attack(f.general);
  until("the killing hit lands", () => f.general.getHitpoints() <= 0);
  assert.equal(earned(f, "Defence Matters"), false, "hurt between the two");
  dice.npcs.set(f.guards[2].getId(), 3);
  until("a sergeant hurts the player as he falls", () => f.player.getHitpoints() < 99);
  assert.equal(deaths.includes(f.general), false);
  dice.npcs.clear();
  ticks(8);
  next(f);
  kill(f, f.general);
  assert.equal(earned(f, "Defence Matters"), false, "hurt while the last one fell");
  next(f);
  kill(f, f.general);
  assert.ok(earned(f, "Defence Matters"));
});

// ------------------------------------------------------------------ kills in one stay

for (const [key, task, kills] of [["bandos", "Ourg Killer", 15], ["armadyl", "Feather Hunter", 30], ["zamorak", "Ash Collector", 20], ["saradomin", "Peach Conjurer", 50]]) {
  test(`${task}: ${kills} kills in one private stay`, (t) => {
    Common.data.respawnTicks = 3;
    const f = rent(t, key);
    wear(f.player, ...BOW());
    const killed = (count) => {
      for (let i = 0; i < count; i++) {
        if (deaths.includes(f.general)) next(f);
        kill(f, f.general);
      }
    };
    killed(1);
    // Out through the door: a new stay counts from 0.
    f.player.moveTo(Common.toLocation(f.faction.door.outside));
    until("the chamber closes", () => !Chambers.instanceOf(f.player));
    f.player.setNeedsPlacement(false);
    openPrivate(f);
    killed(kills - 1);
    assert.equal(earned(f, task), false, `${kills} kills, but not in one stay`);
    killed(1);
    assert.ok(earned(f, task));
  });
}

// ------------------------------------------------------------------ Kree'arra

/** Whether a barrage aimed at the bodyguard reaches the general: its tile within one of his body. */
function beside(general, guard) {
  const [at, from] = [guard.getLocation(), general.getLocation()];
  const gap = (value, low) => Math.max(0, low - value, value - (low + general.getSize() - 1));
  return Math.max(gap(at.getX(), from.getX()), gap(at.getY(), from.getY())) <= 1;
}

/** Kills the general with barrages aimed at a bodyguard beside him, walking round him until one comes there. */
function killBySplash(f) {
  const { player, general } = f;
  let [idle, side] = [0, 0];
  until("the splash kills the general", () => {
    if (general.getHitpoints() <= 0) return deaths.includes(general);
    general.setHitpoints(1);
    const guard = f.guards.find((npc) => npc.getHitpoints() > 0 && beside(general, npc));
    if (guard) {
      if (!player.getCombat().getTarget()) cast(f, CombatSpells.BLOOD_BARRAGE, guard);
    } else if (++idle % 12 === 0) {
      const [at, size] = [general.getLocation(), general.getSize()];
      const [x, y] = [[-1, 1], [1, -1], [size, 1], [1, size]][side++ % 4];
      core.PathFinder.calculateWalkRoute(player, at.getX() + x, at.getY() + y);
    }
    return false;
  }, 600);
}

test("a wind knockback slides the player and keeps their attack on Kree'arra (the real slide, auto-retaliate off)", (t) => {
  const f = rent(t, "armadyl");
  wear(f.player, ...BOW());
  f.player.setAutoRetaliate(false);
  dice.attack[4] = 0;
  const { player, general } = f;
  player.getCombat().attack(general);
  const start = player.getLocation();
  // The real ObstacleRunner slide runs through World.process: the player is walked
  // a tile on the attack tick with no placement, so their combat is never cancelled
  // and no restore is needed to keep Kree'arra as their target.
  until("the knockback slides the player", () => {
    const at = player.getLocation();
    return at.getX() !== start.getX() || at.getY() !== start.getY();
  }, 120);
  until("the player is attacking Kree'arra again", () => player.getCombat().getTarget() === general, 20);
  const attacksFrom = attacks.length;
  until("the player shoots at him again", () =>
    attacks.slice(attacksFrom).some(([attacker, target]) => attacker === player && target === general), 40);
});

test("a knock leaves a player who is held in place, as by a teleport, where they are and still held", (t) => {
  const f = rent(t, "armadyl");
  const { player, general } = f;
  wear(player, ...BOW());
  player.setAutoRetaliate(false);
  dice.attack[4] = 0; // every wind attack knocks
  attacks.length = 0;
  player.getCombat().attack(general);
  player.getMovementQueue().setBlockMovement(true);
  const start = [player.getLocation().getX(), player.getLocation().getY()];
  until("two of his attacks", () => attacks.filter(([attacker]) => attacker === general).length >= 2, 40);
  core.World.process();
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], start, "not knocked off their tile");
  assert.ok(player.getMovementQueue().isMovementBlocked(), "the hold they already had is still on");
});

test("a knock that moves the player keeps Kree'arra on his 3-tick interval (bodyguards dead)", (t) => {
  const f = rent(t, "armadyl");
  wear(f.player, ...BOW());
  f.player.setAutoRetaliate(false);
  for (const guard of [...f.guards]) kill(f, guard);
  f.player.setHitpoints(99);
  dice.attack[4] = 0; // every wind attack knocks
  attacks.length = 0;
  f.player.getCombat().attack(f.general);
  const { knockTick, generalAttacks } = knockWatch(f, 2);
  const after = generalAttacks.filter((tick) => tick >= knockTick);
  assert.ok(after.length >= 3, `expected the knock attack plus two more, got ${after}`);
  assert.deepEqual(after.slice(1).map((tick, i) => tick - after[i]), [3, 3],
    "his interval after a knock that moved the player stays 3 ticks, as recorded");
});

test("a click sent on the tick after a knock takes effect instead of being overridden back onto Kree'arra", async (t) => {
  for (const kind of ["move", "npc"]) {
    const f = rent(t, "armadyl");
    wear(f.player, ...BOW());
    f.player.setAutoRetaliate(false);
    dice.attack[4] = 0; // every wind attack knocks
    f.player.getCombat().attack(f.general);
    const { knockTick, fromTile } = knockWatch(f);
    assert.ok(knockTick >= 1);
    if (kind === "move") {
      const dest = fromTile; // the tile the knock just moved them off: known walkable, one tile back
      await sendClick(f, { type: "move", worldX: dest[0], worldY: dest[1], modifierFlags: 0, run: false });
      until("the clicked move is carried out", () => {
        const now = f.player.getLocation();
        return now.getX() === dest[0] && now.getY() === dest[1];
      }, 12);
    } else {
      const here = f.player.getLocation();
      const guard = f.guards.reduce((best, g) => {
        const d = (g.getLocation().getX() - here.getX()) ** 2 + (g.getLocation().getY() - here.getY()) ** 2;
        return best === null || d < best.d ? { g, d } : best;
      }, null).g;
      const clickType = guard.getDefinition().getActions().findIndex((option) => option === "Attack") + 1;
      assert.ok(clickType > 0, "the bodyguard has an Attack option");
      await sendClick(f, { type: "npc_option", index: guard.getIndex(), clickType });
      for (let tick = 0; tick < 3; tick++) core.World.process();
      // assert.ok, never assert.equal, on game objects: a failed equal makes Node diff the
      // whole object graph, which takes many gigabytes.
      assert.ok(f.player.getCombat().getTarget() === guard, "the npc_option click retargets the player and stays");
    }
  }
});

test("Collateral Damage: Kree'arra dies of a barrage aimed at his bodyguard, recoil and Vengeance helping", (t) => {
  const f = rent(t, "armadyl");
  wear(f.player, I().RING_OF_RECOIL);
  f.player.setHasVengeance(true);
  f.general.setHitpoints(200);
  hurt(f, f.general, 20);
  assert.ok(f.general.getHitpoints() < 200, "the ring and Vengeance hurt him");
  killBySplash(f);
  assert.ok(earned(f, "Collateral Damage"));
});

test("Collateral Damage: an attack on him, or only targeting him, fails it (Wiki)", (t) => {
  for (const way of ["attack", "target"]) {
    const f = rent(t, "armadyl");
    wear(f.player, ...BOW());
    if (way === "attack") {
      f.player.getCombat().attack(f.general);
      until("the shot lands", () => f.general.getHitpoints() < f.general.getMaxHitpoints());
    } else {
      // Attacked on an earlier swing's cooldown, and called off before the next one.
      f.player.getCombat().extendAttackDelay(6);
      f.player.getCombat().attack(f.general);
      ticks(2);
      assert.equal(attacks.some(([attacker]) => attacker === f.player), false, "no attack was made");
    }
    f.player.getCombat().reset();
    killBySplash(f);
    assert.equal(earned(f, "Collateral Damage"), false, way);
  }
});

test("Swoop No More: ranged and magic damage are fine, Flight Kilisa's melee is not", (t) => {
  for (const [guard, expected] of [[0, true], [1, true], [2, false]]) {
    const f = rent(t, "armadyl");
    wear(f.player, ...BOW());
    // Targeting him throughout: untargeted he flies in and claws (Wiki), and that melee
    // damage would fail Swoop No More whatever the guards do.
    f.player.getCombat().attack(f.general);
    hurt(f, f.general);
    hurt(f, f.guards.find((npc) => npc.getId() === f.faction.bodyguards[guard]));
    kill(f, f.general);
    assert.equal(earned(f, "Swoop No More"), expected, `bodyguard ${guard}`);
  }
});

const SALAMANDER_STYLES = ["Scorch", "Flare", "Blaze"];

test("The Worst Ranged Weapon: only a salamander's damage, in any of its styles", (t) => {
  for (const [index, style] of SALAMANDER_STYLES.entries()) {
    const f = rent(t, "armadyl");
    wear(f.player, I().BLACK_SALAMANDER, I().HARRALANDER_TAR);
    f.player.setFightType(f.player.getWeapon().getFightType()[index]);
    kill(f, f.general, 12);
    assert.ok(earned(f, "The Worst Ranged Weapon"), style);
  }
});

test("The Worst Ranged Weapon: a shot of another weapon, a spell cast with it in hand, recoil or a thrall fails it", (t) => {
  const salamander = (f) => wear(f.player, I().BLACK_SALAMANDER, I().HARRALANDER_TAR);
  const ways = {
    bow: (f) => { wear(f.player, ...BOW()); f.player.getCombat().attack(f.general); },
    spell: (f) => { salamander(f); cast(f, CombatSpells.WIND_BLAST, f.general); },
    recoil: (f) => { wear(f.player, I().RING_OF_RECOIL); dice.npcs.set(f.general.getId(), 3); },
    thrall: (f) => { salamander(f); ArceuusThralls.summon(f.player, 10886, 6, 3, 1, { rise: 13685, impact: 1905 }); f.player.getCombat().attack(f.general); },
  };
  for (const [way, act] of Object.entries(ways)) {
    const f = rent(t, "armadyl");
    const origins = landed(f.general);
    act(f);
    until(`${way} damage`, () => origins.length > 0 && (way !== "thrall" || origins.includes("thrall")), 200);
    dice.npcs.clear();
    f.player.getCombat().reset();
    ticks(8); // The last of his gusts, and the ring's answer to it.
    salamander(f);
    kill(f, f.general);
    assert.equal(earned(f, "The Worst Ranged Weapon"), false, way);
  }
});

// ------------------------------------------------------------------ Commander Zilyana

const GREATER_ZOMBIE = 10886;
const GREATER_GHOST = 10880;

/** Raises a thrall and fights on until one of its hits lands on the general. */
function thrall(f, id) {
  const origins = landed(f.general);
  f.general.setHitpoints(200);
  ArceuusThralls.summon(f.player, id, 6, 3, id === GREATER_ZOMBIE ? 1 : 6,
    { rise: 13685, impact: 1905, style: core.CombatType[id === GREATER_ZOMBIE ? "MELEE" : "MAGIC"] });
  f.player.getCombat().attack(f.general);
  until("the thrall's hit lands", () => origins.includes("thrall"), 200);
}

test("Reminisce: melee only, a zombified thrall's help included (Wiki)", (t) => {
  const f = rent(t, "saradomin");
  wear(f.player, I().ABYSSAL_WHIP);
  thrall(f, GREATER_ZOMBIE);
  kill(f, f.general, 12);
  assert.ok(earned(f, "Reminisce"));
});

test("Reminisce: a skeletal thrall's shot fails it though a zombified one has attacked before it lands", (t) => {
  const f = rent(t, "saradomin"), { player, general } = f;
  wear(player, I().ABYSSAL_WHIP);
  general.setHitpoints(200);
  const swings = [];
  PluginManager.createApi("GodWarsRecastTest").onCustomEvent("magic:thrall-attack", ({ player: owner, thrall: by }) => {
    if (owner === player) swings.push(by.getId());
  });
  const shots = [];
  PluginManager.createApi("GodWarsRecastTest").onCustomEvent("combat:damage-applied", ({ target, hit }) => {
    if (target === general && hit.getOrigin() === "thrall") shots.push([hit.getAttackStyle(), swings.at(-1)]);
  });
  const { CombatType } = core;
  // The first thrall's shot is in the air when the second swings: the order a recast from range can give.
  const hit = new core.HitDamage(1, core.HitMask.RED).setSource(player).setOrigin("thrall").setAttackStyle(CombatType.RANGED);
  thrall(f, GREATER_ZOMBIE);
  general.getCombat().getHitQueue().addPendingDamage([hit]);
  until("the shot lands", () => shots.some(([style]) => style === CombatType.RANGED));
  assert.deepEqual(shots.find(([style]) => style === CombatType.RANGED), [CombatType.RANGED, GREATER_ZOMBIE]);
  kill(f, general, 12);
  assert.equal(earned(f, "Reminisce"), false);
});

test("Reminisce: a shot, a spell, the Voidwaker's special, recoil, Vengeance or a ghostly thrall fails it (Wiki), and so does a burn", (t) => {
  const ways = {
    bow: (f) => { wear(f.player, ...BOW()); f.player.getCombat().attack(f.general); },
    spell: (f) => cast(f, CombatSpells.WIND_BLAST, f.general),
    voidwaker: (f) => {
      wear(f.player, I().VOIDWAKER);
      core.CombatSpecial.activate(f.player);
      assert.equal(f.player.isSpecialActivated(), true);
      f.player.getCombat().attack(f.general);
    },
    recoil: (f) => { wear(f.player, I().RING_OF_RECOIL); hurt(f, f.general); },
    vengeance: (f) => { f.player.setHasVengeance(true); hurt(f, f.general); },
    burn: (f) => burn(f, f.general),
    thrall: (f) => { wear(f.player, I().ABYSSAL_WHIP); thrall(f, GREATER_GHOST); },
  };
  for (const [way, act] of Object.entries(ways)) {
    const f = rent(t, "saradomin");
    const origins = landed(f.general);
    act(f);
    // Recoil and Vengeance are told by the hit that lands, not by her hitpoints: she can regain the one point in the same tick.
    const reflected = way === "recoil" || way === "vengeance";
    until(`${way} damage`, () => f.general.getHitpoints() < f.general.getMaxHitpoints() || (reflected && origins.length > 0), 200);
    if (way === "recoil" || way === "vengeance") assert.deepEqual(origins, [way]);
    f.player.getCombat().reset();
    wear(f.player, I().ABYSSAL_WHIP);
    kill(f, f.general);
    assert.equal(earned(f, "Reminisce"), false, way);
  }
});

test("Moving Collateral: Zilyana dies of a barrage aimed at a bodyguard; one attack on her fails it", (t) => {
  for (const attack of [false, true]) {
    const f = rent(t, "saradomin");
    if (attack) {
      wear(f.player, I().ABYSSAL_WHIP);
      f.player.getCombat().attack(f.general);
      until("the player attacks her", () => attacks.some(([attacker]) => attacker === f.player));
      f.player.getCombat().reset();
    }
    killBySplash(f);
    assert.equal(earned(f, "Moving Collateral"), !attack);
  }
});

test("Animal Whisperer: damage from her or from a bodyguard fails it, hits of 0 don't", (t) => {
  for (const source of ["nobody", "general", "bodyguard"]) {
    const f = rent(t, "saradomin");
    wear(f.player, I().ABYSSAL_WHIP);
    attacked(f, f.general);
    attacked(f, f.guards[2]);
    if (source !== "nobody") hurt(f, source === "general" ? f.general : f.guards[2]);
    kill(f, f.general);
    assert.equal(earned(f, "Animal Whisperer"), source === "nobody", source);
  }
});

// ------------------------------------------------------------------ K'ril Tsutsaroth

test("Demonbane Weaponry II: the killing hit has to be the demonbane weapon's or spell's", (t) => {
  const arclight = (f) => { wear(f.player, I().ARCLIGHT); f.player.getCombat().attack(f.general); };
  const whip = (f) => { wear(f.player, I().ABYSSAL_WHIP); f.player.getCombat().attack(f.general); };
  const spell = (f) => cast(f, CombatSpells.DARK_DEMONBANE, f.general);
  const barrageWithArclight = (f) => { wear(f.player, I().ARCLIGHT); cast(f, CombatSpells.ICE_BARRAGE, f.general); };
  for (const [first, last, expected] of [[whip, arclight, true], [whip, spell, true], [arclight, whip, false], [spell, whip, false], [whip, barrageWithArclight, false]]) {
    const f = rent(t, "zamorak");
    f.general.setHitpoints(200);
    first(f);
    until("the first hit lands", () => f.general.getHitpoints() < 200);
    f.player.getCombat().reset();
    ticks(6);
    f.general.setHitpoints(1);
    last(f);
    until("the killing hit lands", () => f.general.getHitpoints() <= 0);
    assert.equal(earned(f, "Demonbane Weaponry II"), expected, `${first.name} then ${last.name}`);
  }
});

/** Prays Protect from Melee, without which K'ril never uses his special. */
function protectMelee(f) {
  core.PrayerHandler.activatePrayerPrayerId(f.player, core.PrayerHandler.PROTECT_FROM_MELEE);
  assert.equal(core.PrayerHandler.isActivated(f.player, core.PrayerHandler.PROTECT_FROM_MELEE), true);
}

test("Yarr No More: his special, whatever it hits for, fails it; his other attacks don't", (t) => {
  for (const special of [false, true]) {
    const f = rent(t, "zamorak");
    wear(f.player, I().ABYSSAL_WHIP);
    protectMelee(f);
    attacked(f, f.general);
    if (special) {
      dice.attack[8] = 0;
      attacked(f, f.general);
      dice.attack[8] = 1;
    }
    kill(f, f.general);
    assert.equal(earned(f, "Yarr No More"), !special);
  }
});

test("Demonic Defence: his melee hits and his special fail it; a blocked one, his magic or a bodyguard's melee don't", (t) => {
  const ways = {
    blocked: [true, (f) => { protectMelee(f); attacked(f, f.general); }],
    magic: [true, (f) => { dice.attack[2] = 0; hurt(f, f.general); dice.attack[2] = 1; }],
    bodyguard: [true, (f) => hurt(f, f.guards.find((npc) => npc.getId() === f.faction.bodyguards[0]))],
    melee: [false, (f) => hurt(f, f.general)],
    special: [false, (f) => { protectMelee(f); dice.attack[8] = 0; hurt(f, f.general, 40); dice.attack[8] = 1; }],
  };
  for (const [way, [expected, act]] of Object.entries(ways)) {
    const f = rent(t, "zamorak");
    wear(f.player, I().ABYSSAL_WHIP);
    act(f);
    kill(f, f.general);
    assert.equal(earned(f, "Demonic Defence"), expected, way);
  }
});

test("The Bane of Demons: only demonbane spells; a thrall, a grasp or a demonbane weapon fails it", (t) => {
  const ways = {
    "demonbane only": [true, () => {}],
    thrall: [false, (f) => thrallBesideSpell(f)],
    grasp: [false, (f) => cast(f, CombatSpells.UNDEAD_GRASP, f.general)],
    weapon: [false, (f) => { wear(f.player, I().ARCLIGHT); f.player.getCombat().attack(f.general); }],
  };
  function thrallBesideSpell(f) {
    ArceuusThralls.summon(f.player, GREATER_GHOST, 6, 3, 6, { rise: 13685, impact: 1905 });
    const origins = landed(f.general);
    until("the thrall's hit lands", () => {
      if (!f.player.getCombat().getTarget()) cast(f, CombatSpells.DARK_DEMONBANE, f.general);
      return origins.includes("thrall");
    }, 200);
  }
  for (const [way, [expected, act]] of Object.entries(ways)) {
    const f = rent(t, "zamorak");
    act(f);
    if (!expected) until(`${way} damage`, () => f.general.getHitpoints() < f.general.getMaxHitpoints(), 200);
    f.player.getCombat().reset();
    ticks(6);
    f.general.setHitpoints(1);
    cast(f, CombatSpells.DARK_DEMONBANE, f.general);
    until("K'ril dies", () => deaths.includes(f.general));
    assert.equal(earned(f, "The Bane of Demons"), expected, way);
  }
});

test("Demon Whisperer: damage from any of his bodyguards fails it, his own doesn't", (t) => {
  for (const source of ["general", 0, 1, 2]) {
    const f = rent(t, "zamorak");
    wear(f.player, I().ABYSSAL_WHIP);
    hurt(f, source === "general" ? f.general : f.guards.find((npc) => npc.getId() === f.faction.bodyguards[source]));
    kill(f, f.general);
    assert.equal(earned(f, "Demon Whisperer"), source === "general", String(source));
  }
});

// ------------------------------------------------------------------ the shared chambers

test("the shared chamber: the tasks that ask for a private one stay open", (t) => {
  const f = adventurer(t, "bandos");
  walkIn(f);
  wear(f.player, I().ABYSSAL_WHIP);
  cast(f, CombatSpells.ICE_BARRAGE, f.general);
  until("he is frozen", () => f.general.getTimers().has(core.TimerKey.FREEZE));
  attacked(f, f.guards[2]);
  kill(f, f.general);
  // Nothing hurt the player, so in a private chamber this was Keep Away too.
  assert.ok(earned(f, "Ourg Freezer"));
  assert.equal(earned(f, "Keep Away"), false);
});

test("the shared chamber: \"Finish off\" is the finisher's, \"Kill\" the player's with the kill; an attack on either fails both", (t) => {
  const f = adventurer(t, "bandos");
  walkIn(f);
  const other = adventurer(t, "bandos");
  walkIn(other);
  for (const each of [f, other]) wear(each.player, ...BOW());
  for (const guard of f.guards) kill(f, guard);
  until("he attacks one of them", () => attacks.some(([attacker]) => attacker === f.general));
  for (const each of [f, other]) assert.equal(each.messages.filter((text) => FREEZER_LINE.test(text)).length, 1, "both are told");

  f.general.setHitpoints(200);
  f.player.getCombat().attack(f.general);
  until("one player deals most of it", () => f.general.getHitpoints() <= 185);
  f.player.getCombat().reset();
  ticks(6);
  cast(other, CombatSpells.ICE_BARRAGE, f.general);
  until("he is frozen", () => f.general.getTimers().has(core.TimerKey.FREEZE));
  kill(other, f.general);
  assert.deepEqual([f.tasks(), other.tasks()], [["Ourg Freezer"], ["General Showdown"]]);
});

test("the shared chamber: once it empties the general heals, and the next fight is a new one", (t) => {
  for (const leave of [false, true]) {
    const f = adventurer(t, "zamorak");
    walkIn(f);
    wear(f.player, I().ABYSSAL_WHIP);
    protectMelee(f);
    dice.attack[8] = 0;
    attacked(f, f.general);
    dice.attack[8] = 1;
    if (leave) {
      const { general } = f;
      general.setHitpoints(100);
      walkOut(f);
      until("he has healed", () => general.getHitpoints() === general.getMaxHitpoints());
      walkIn(f);
      assert.equal(f.general, general, "the same K'ril");
    }
    kill(f, f.general);
    assert.equal(earned(f, "Yarr No More"), leave);
    walkOut(f);
  }
});

test("the shared chamber: a burn that finishes him is the burner's \"Finish off\"", (t) => {
  const f = adventurer(t, "zamorak");
  walkIn(f);
  wear(f.player, I().ABYSSAL_WHIP);
  for (const guard of f.guards) kill(f, guard);
  f.general.setHitpoints(1);
  burn(f, f.general);
  until("the burn finishes him", () => f.general.getHitpoints() <= 0);
  assert.deepEqual(f.tasks(), ["Demonic Showdown"], "and no demonbane weapon did");
});

test("the shared chamber: a dwarf cannon's kill is not the kill of the weapon in hand", (t) => {
  const { CANNON_BASE, CANNON_STAND, CANNON_BARRELS, CANNON_FURNACE, STEEL_CANNONBALL, ARCLIGHT, BLACK_SALAMANDER, HARRALANDER_TAR } = I();
  // Nothing is left to chance: a cannon rolls its own accuracy, spends balls on the bodyguards too, and never
  // fires at a general standing right against it, so every ball lands, it stays loaded and he is held in its range.
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  for (const [key, gear, task] of [["zamorak", [ARCLIGHT], "Demonbane Weaponry II"], ["armadyl", [BLACK_SALAMANDER, HARRALANDER_TAR], "The Worst Ranged Weapon"]]) {
    const f = adventurer(t, key);
    walkIn(f);
    wear(f.player, ...gear);
    for (const part of [CANNON_BASE, CANNON_STAND, CANNON_BARRELS, CANNON_FURNACE]) f.player.getInventory().adds(part, 1);
    f.player.getInventory().adds(STEEL_CANNONBALL, 30);
    const { minX, maxX, minY, maxY, z } = f.faction.room;
    f.player.moveTo(new core.Location((minX + maxX) >> 1, (minY + maxY) >> 1, z));
    f.player.setNeedsPlacement(false);
    let standing = false;
    PluginManager.createApi("GodWarsCombatAchievementsCannon").onCustomEvent("dwarf-cannon:set-up", ({ player }) => { standing ||= player === f.player; });
    Setup.setUp({ player: f.player, itemId: CANNON_BASE });
    until("the cannon stands", () => standing, 20);
    ticks(2);
    const cannon = Cannon.cannonOf(f.player);
    Ammo.fire({ player: f.player, object: cannon.object });
    f.general.moveTo(new core.Location(cannon.centre.getX() + 4, cannon.centre.getY(), z));
    f.general.getMovementQueue().setBlockMovement(true);
    until("he dies", () => {
      f.player.setHitpoints(99);
      cannon.steel = 30;
      if (f.general.getHitpoints() > 1) f.general.setHitpoints(1);
      return deaths.includes(f.general);
    }, 600);
    assert.ok(f.messages.some((text) => /kill count/.test(text)), "the player's kill");
    assert.equal(earned(f, task), false, task);
    Decay.lose(cannon);
    walkOut(f);
  }
});

test("a general spawned outside his chamber finishes none of them", (t) => {
  const f = adventurer(t, "bandos");
  const { outside } = f.faction.door;
  const npc = PluginManager.createApi("GodWarsCombatAchievementsStray").spawnNpc({ id: f.faction.general, x: outside[0], y: outside[1] - 2, z: outside[2], wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  wear(f.player, I().ABYSSAL_WHIP);
  kill(f, npc);
  assert.deepEqual(f.tasks(), []);
});

test("a league's echo of a general finishes none of them", (t) => {
  const f = rent(t, "bandos");
  f.general.setAttribute("echo-boss:encounter", true);
  wear(f.player, I().ABYSSAL_WHIP);
  attacked(f, f.general);
  kill(f, f.general);
  assert.deepEqual(f.tasks(), []);
  assert.equal(f.messages.some((text) => FREEZER_LINE.test(text)), false);
});
