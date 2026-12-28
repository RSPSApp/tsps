// Run with: node --test server/tests/vorkath-combat.test.cjs
// Pure Vorkath combat math: no server boot needed.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Shared = require("../plugins/bosses/vorkath/Shared.Vorkath");
const Area = require("../plugins/bosses/vorkath/Area.Vorkath");

test("crater bounds cover the arena but not the wall line", () => {
  const at = (x, y, z = 0) => ({ getX: () => x, getY: () => y, getZ: () => z });
  assert.equal(Area.insideCrater(at(2272, 4054)), true);
  assert.equal(Area.insideCrater(at(2269, 4062)), true);
  assert.equal(Area.insideCrater(at(2282, 4075)), true);
  assert.equal(Area.insideCrater(at(2272, 4053)), false);
  assert.equal(Area.insideCrater(at(2272, 4052)), false);
  assert.equal(Area.insideCrater(at(2272, 4054, 1)), false);
  assert.equal(Area.insideCrater(null), false);
});

test("leaving the crater removes owned spawn and acid state", () => {
  require("../dist/Server").Server.installProductionPathResolver();
  const Specials = require("../plugins/bosses/vorkath/Specials.Vorkath");
  const removeQueue = [];
  const addQueue = [];
  let deregistered = 0;
  class PrivateArea {
    constructor() { this.entities = []; this.destroyed = false; }
    destroy() { this.destroyed = true; }
    isDestroyed() { return this.destroyed; }
    postLeave() { this.postLeft = true; }
  }
  const core = {
    PrivateArea,
    Boundary: class {},
    Task: class {},
    CombatMethod: class {},
    TaskManager: { submit() {} },
    TimerKey: { FREEZE: 1, FREEZE_IMMUNITY: 2 },
    World: { getAddNPCQueue: () => addQueue, getRemoveNPCQueue: () => removeQueue },
    ObjectManager: { deregister: () => { deregistered++; } },
  };
  const hooks = { onItemDropPolicy() {}, onPlayerProcess() {}, onPlayerLogout() {}, onPlayerDisconnect() {}, onNpcBeforeDeath() {}, registerNpcCombatMethodProvider() {}, onCustomEvent() {}, onServerStartup() {}, onPlayerLogin() {} };
  const pluginApi = { core, getCombatFactory: () => ({}), ...hooks };
  Specials.fights.clear();
  Specials.attach(pluginApi);
  Area.attach(pluginApi);
  const area = new (Area._test.getAreaClass())("DS2 test");
  let areaAttribute = area;
  const cancelled = [];
  const player = {
    isRegistered: () => true,
    getHitpoints: () => 99,
    getAttribute: (key) => key === "vorkath:instance-area" ? areaAttribute : undefined,
    setAttribute: (key, value) => { if (key === "vorkath:instance-area") areaAttribute = value; },
    getTimers: () => ({ cancel: (key) => cancelled.push(key) }),
  };
  const npc = (id, hp) => ({ isRegistered: () => true, getId: () => id, getHitpoints: () => hp });
  const boss = npc(Shared.QUEST_AWAKE_ID, 460);
  const spawn = npc(Shared.SPAWN_ID, 38);
  const entities = [boss, spawn].map((value) => ({ isNpc: () => true, getAsNpc: () => value }));
  area.entities.push(...entities);
  const pool = {};
  Specials.fights.set(boss, { pools: new Map([["2270,4060", pool]]), spawn, fighter: player });

  area.postLeave({ isPlayer: () => true, getAsPlayer: () => player }, false);

  assert.equal(area.isDestroyed(), true);
  assert.equal(area.postLeft, true);
  assert.equal(areaAttribute, null);
  assert.equal(deregistered, 1);
  assert.deepEqual(removeQueue, [spawn, boss]);
  assert.deepEqual(cancelled, [core.TimerKey.FREEZE, core.TimerKey.FREEZE_IMMUNITY]);
  assert.equal(Specials.fights.has(boss), false);
});

test("only an active Dragon Slayer II fight uses the quest form; everyone else gets 750", () => {
  const player = (stage, trip = false) => ({ getAttribute: (key) => key === "quest.dragon_slayer_ii.stage" ? stage
    : key === "dragon-slayer-ii:ungael-trip" ? trip : undefined });
  // The quest form exists for the one stage where she blocks the laboratory, and drops nothing.
  assert.equal(Shared.awakeIdForPlayer(player(Shared.QUEST_FIGHT_STAGE, true)), 8060);
  assert.equal(Shared.awakeIdForPlayer(player(Shared.QUEST_FIGHT_STAGE)), 8061, "stage alone does not prove the player entered via the quest route");
  assert.equal(Shared.maxHitpointsForId(8060), 460);
  // Not started (0), the earlier stages and every stage past the fight: the post-quest boss.
  for (const stage of [0, 1, 7, 9, 13, 14]) {
    assert.equal(Shared.awakeIdForPlayer(player(stage)), 8061, `stage ${stage}`);
  }
  assert.equal(Shared.maxHitpointsForId(8061), 750);
  assert.equal(Shared.isAwakeNpc({ getId: () => 8060 }), true);
  assert.equal(Shared.isAwakeNpc({ getId: () => 8061 }), true);
});

test("Vorkath's crater refuses players before Dragon Slayer II and allows its quest or postquest state", () => {
  const completed = new Set();
  Area.attach({
    core: { PrivateArea: class {}, Boundary: class {} },
    emitCustomEvent(name, request) { if (name === "quest:is-complete") request.complete = completed.has(request.key); },
    onItemDropPolicy() {}, onPlayerProcess() {}, onPlayerLogout() {}, onPlayerDisconnect() {}, onServerStartup() {}, onPlayerLogin() {},
  });
  const player = (stage, trip = false) => ({ getAttribute: (key) => key === "quest.dragon_slayer_ii.stage" ? stage
    : key === "dragon-slayer-ii:ungael-trip" ? trip : undefined });
  assert.equal(Area.canEnter(player(0)), false);
  assert.equal(Area.canEnter(player(Shared.QUEST_FIGHT_STAGE)), false);
  assert.equal(Area.canEnter(player(Shared.QUEST_FIGHT_STAGE, true)), true);
  completed.add("dragon_slayer_ii");
  assert.equal(Area.canEnter(player(Shared.QUEST_FIGHT_STAGE + 1)), true);
});

test("the quest form's ranged attack caps at 28, the post-quest form's at 32 (Wiki infobox)", () => {
  assert.equal(Shared.rangedMaxForId(8060), 28);
  assert.equal(Shared.rangedMaxForId(8061), 32);
  assert.equal(Shared.rangedMaxForNpc({ getAttribute: () => 8060 }), 28);
  assert.equal(Shared.rangedMaxForNpc({ getAttribute: () => 8061 }), 32);
});

test("the post-quest form carries her loot table and the quest form drops nothing", () => {
  const drops = require("../data/definitions/npc-drops.json");
  assert.deepEqual(drops.npcs[Shared.AWAKE_ID].tables, ["vorkath"]);
  assert.deepEqual(drops.npcs[Shared.QUEST_AWAKE_ID].tables, []);
});

test("standard attacks follow the captured mix", () => {
  // From range (rsprox captures): ranged 30, magic 24, dragonfire 15, venom 11, fireball 11, prayer 8.
  const away = (roll) => Shared.chooseStandard({ adjacent: false, roll: () => roll });
  assert.equal(away(0), "ranged");
  assert.equal(away(29), "ranged");
  assert.equal(away(30), "magic");
  assert.equal(away(53), "magic");
  assert.equal(away(54), "dragonfire");
  assert.equal(away(69), "venom");
  assert.equal(away(80), "fireball");
  assert.equal(away(91), "prayer");
  assert.equal(away(98), "prayer");
  // In melee distance, melee comes first with 19 of 118 (about 16%, as captured).
  const adjacent = (roll) => Shared.chooseStandard({ adjacent: true, roll: () => roll });
  assert.equal(adjacent(0), "melee");
  assert.equal(adjacent(18), "melee");
  assert.equal(adjacent(19), "ranged");
  assert.equal(adjacent(117), "prayer");
});

test("her shots leave her head and land 70 + 5 cycles a tile later", () => {
  const { Location } = require("../dist/game/model/Location");
  const { Projectile } = require("../dist/game/model/Projectile");
  const core = { Projectile, Location };
  const npc = { getLocation: () => new Location(2269, 4062, 0), getSize: () => 7 };
  const south = { getLocation: () => new Location(2272, 4058, 0) };
  const head = Shared.headTile(core, npc, south);
  assert.deepEqual([head.getX() - 2269, head.getY() - 4062], [3, 1], "captured: (3, 1) for a target to the south");
  assert.equal(Shared.SHOT.base + Shared.SHOT.perTile * head.getDistance(south.getLocation()), 95, "5 tiles: 95, as captured");
  // Live: the head is two tiles from her middle toward the target, rounded to the nearest tile.
  const at = (dx, dy) => {
    const tile = Shared.headTile(core, npc, new Location(2272 + dx, 4065 + dy, 0));
    return [tile.getX() - 2272, tile.getY() - 4065];
  };
  assert.deepEqual(at(-2, -4), [-1, -2], "live: (-1, -2) for a target 2 west and 4 south of her middle");
  assert.deepEqual(at(1, -4), [0, -2], "live: (0, -2) for one 1 east and 4 south");
  assert.deepEqual(at(-8, -8), [-1, -1], "diagonal");
  assert.deepEqual(at(0, 0), [0, 0], "her middle itself");
});

test("her shots hit floor(flight / 30) ticks after the attack (live: 2 ticks for 80 and 85 cycles)", () => {
  assert.equal(Shared.shotHitDelay(80), 2);
  assert.equal(Shared.shotHitDelay(85), 2);
  assert.equal(Shared.shotHitDelay(115), 3);
  assert.equal(Shared.shotHitDelay(20), 1, "never on the attack's own tick");
});

test("dragonfire caps follow the shield/prayer/potion pipeline", () => {
  const caps = (shield, prayer, potion, variant) =>
    Shared.dragonfireCaps({ shield, prayer, potion, variant });
  assert.deepEqual(caps(false, false, "none", "normal"), { cap: 80, resistedCap: 50, reduction: 0, variantPenalty: 0 });
  assert.deepEqual(caps(false, true, "none", "normal").cap, 30);
  assert.deepEqual(caps(true, false, "none", "normal"), { cap: 20, resistedCap: 20, reduction: 0, variantPenalty: 0 });
  assert.deepEqual(caps(false, false, "super", "normal").reduction, 20);
  assert.deepEqual(caps(false, false, "antifire", "normal").reduction, 10);
  assert.deepEqual(caps(true, true, "super", "venom").variantPenalty, 5);
  // Shield + super antifire fully absorbs every variant.
  for (const variant of ["normal", "venom", "prayer"]) {
    const c = caps(true, true, "super", variant);
    assert.ok(c.cap - c.reduction - c.variantPenalty <= 0, variant);
  }
});

test("the bomb deals 80-120 on its tile, 40-60 one tile away, nothing further (Wiki; live 48 one tile away)", () => {
  assert.equal(Shared.fireballRoll(() => 0), 80);
  assert.equal(Shared.fireballRoll((n) => n), 120);
  assert.equal(Shared.fireballDamage(120, 0), 120);
  assert.equal(Shared.fireballDamage(80, 1), 40);
  assert.equal(Shared.fireballDamage(120, 1), 60);
  assert.equal(Shared.fireballDamage(120, 2), 0);
});

test("spawn explosion scales with remaining hitpoints", () => {
  assert.equal(Shared.spawnExplosionDamage(38), 60);
  assert.equal(Shared.spawnExplosionDamage(19), 30);
  assert.equal(Shared.spawnExplosionDamage(1), 1);
  assert.equal(Shared.spawnExplosionDamage(0), 0);
  assert.equal(Shared.spawnExplosionDamage(999), 60);
  assert.equal(Shared.spawnExplosionDamage(-5), 0);
});

test("only the canonical Crumble Undead spell one-shots Vorkath's spawn", () => {
  require("../dist/Server").Server.installProductionPathResolver();
  const { attach } = require("../plugins/bosses/vorkath/Combat.Vorkath");
  let onHit;
  let onRoll;
  attach({
    core: {
      CombatSpells: { CRUMBLE_UNDEAD: { spellId: () => 1171 } },
      BonusManager: { ATTACK_MAGIC: 3, against: (player) => player.getBonusManager() },
      NpcIdentifiers: { VORKATH_5: 8061 },
      CombatMethod: class {},
      CombatType: { MELEE: 0, RANGED: 1, MAGIC: 2 },
    },
    getPrayerHandler: () => ({}),
    getCombatFactory: () => ({}),
    onNpcImmune() {},
    onNpcHitModify: (callback) => { onHit = callback; },
    onCombatHitRoll: (callback) => { onRoll = callback; },
    registerNpcCombatMethodProvider() {},
  });

  const damageBySpell = (spellId, { onHit: carried = false } = {}) => {
    let damage = 8;
    const part = { setDamage: (value) => { damage = value; } };
    const spell = { spellId: () => spellId };
    const hit = {
      // A hand cast: the caster's cast spell is cleared once cast, so the hit's own spell is what is left.
      getAttacker: () => ({ isPlayer: () => true, getCombat: () => ({ getCastSpell: () => (carried ? null : spell) }) }),
      getSpell: () => (carried ? spell : null),
      getHits: () => [part],
      updateTotalDamage() {},
    };
    onHit({ npc: { getId: () => Shared.SPAWN_ID, getHitpoints: () => 38 }, hit });
    return damage;
  };

  assert.equal(damageBySpell(1171), 38, "Crumble Undead kills the spawn in one hit");
  assert.equal(damageBySpell(1171, { onHit: true }), 38, "a hand cast, its spell carried by the hit (live: 38 on each of five)");
  assert.equal(damageBySpell(1169), 8, "Fire Bolt keeps its ordinary damage");
  assert.equal(damageBySpell(1169, { onHit: true }), 8, "Fire Bolt carried by the hit too");

  // Wiki: Crumble Undead "will always hit" the spawn; its accuracy roll is forced as it is cast.
  const forced = (spellId, targetId = Shared.SPAWN_ID, magicBonus = 0) => {
    const roll = {
      attacker: {
        isPlayer: () => true,
        getCombat: () => ({ getCastSpell: () => ({ spellId: () => spellId }) }),
        getBonusManager: () => ({ getAttackBonus: () => [0, 0, 0, magicBonus, 0] }),
      },
      target: { getId: () => targetId },
      forceAccurate: false,
    };
    onRoll(roll);
    return roll.forceAccurate;
  };
  assert.equal(forced(1171), true, "Crumble Undead never splashes on the spawn");
  assert.equal(forced(1169), false, "Fire Bolt rolls as usual");
  assert.equal(forced(1171, Shared.AWAKE_ID), false, "on Vorkath herself it rolls as usual");
  assert.equal(forced(1171, Shared.SPAWN_ID, -63), true, "above -64 magic attack");
  assert.equal(forced(1171, Shared.SPAWN_ID, -64), false, "at -64 or below it rolls as usual (Wiki)");
});

test("acid pools cover the grid, the player tile, and never the boss", () => {
  const walkable = () => true;
  const pools = Shared.acidPoolTiles(2269, 4062, 2272, 4058, walkable, () => 0);
  // 48 cells, 8 edge tiles and the player's tile, which may coincide with a cell pick:
  // 56 or 57, as captured.
  assert.ok(pools.length === 56 || pools.length === 57, `count ${pools.length}`);
  const keys = new Set(pools.map(([x, y]) => `${x},${y}`));
  assert.equal(keys.size, pools.length);
  assert.ok(keys.has("2272,4058"));
  for (const [x, y] of pools) {
    assert.ok(!Shared.underBoss(2269, 4062, x, y), `pool under boss at ${x},${y}`);
  }
});

test("the edge pools sit one tile outside the grid, two a side (captured)", () => {
  const pools = Shared.acidPoolTiles(2269, 4062, 2272, 4058, () => true, () => 0);
  const keys = new Set(pools.map(([x, y]) => `${x},${y}`));
  // Grid origin (2262, 4055), 21 tiles a side; pick 0 takes offsets 4 and 14.
  for (const tile of ["2266,4054", "2276,4054", "2266,4076", "2276,4076", "2261,4059", "2261,4069", "2283,4059", "2283,4069"]) {
    assert.ok(keys.has(tile), tile);
  }
});

test("spawn landing needs a clear straight path around her body", () => {
  const walkable = () => true;
  // South of her, same corridor as the observed live landing: clear.
  assert.equal(Shared.hasClearPath(2262, 4062, 2272, 4061, 2269, 4062, walkable), true);
  // Through her body: blocked.
  assert.equal(Shared.hasClearPath(2272, 4071, 2272, 4061, 2269, 4062, walkable), false);
  // Blocked tile on the way: rejected.
  assert.equal(Shared.hasClearPath(2262, 4062, 2272, 4061, 2269, 4062, (x) => x < 2268), false);
});

test("acid pools skip unwalkable tiles", () => {
  const walkable = (x, y) => (x + y) % 2 === 0;
  const pools = Shared.acidPoolTiles(2269, 4062, 2272, 4058, walkable, () => 0);
  for (const [x, y] of pools) {
    assert.ok((x + y) % 2 === 0, `pool on blocked tile ${x},${y}`);
    assert.ok(!Shared.underBoss(2269, 4062, x, y));
  }
});

test("breath messages name the protection and the breath, as captured", () => {
  require("../dist/Server").Server.installProductionPathResolver();
  const { breathMessages } = require("../plugins/bosses/vorkath/Combat.Vorkath")._test;
  assert.deepEqual(breathMessages({ prayer: true, shield: false, potion: "super" }, "dragonfire"), [
    "Your prayers resist some of the dragon's fiery breath!",
    "Your super antifire potion helps to protect you from the dragon's fiery breath!",
  ]);
  assert.deepEqual(breathMessages({ prayer: false, shield: true, potion: "antifire" }, "venom"), [
    "Your shield absorbs most of the dragon's venomous breath!",
    "Your antifire potion helps to protect you from the dragon's breath!",
  ]);
  assert.deepEqual(breathMessages({ prayer: false, shield: false, potion: "super" }, "prayer"), [
    "You're horribly burnt by the dragon's corrupting breath!",
    "Your super antifire potion helps to protect you from the dragon's corrupting breath!",
  ]);
});

test("the protection lines go to the spam channel; only \"horribly burnt\" is a game message (rsprox)", () => {
  require("../dist/Server").Server.installProductionPathResolver();
  const core = require("../dist/plugins/PluginManager").PluginManager.getCoreApi();
  const Vorkath = require("../plugins/bosses/vorkath/Combat.Vorkath");
  Vorkath.attach({
    core, getPrayerHandler: () => ({}), getCombatFactory: () => ({}),
    onNpcImmune() {}, onNpcHitModify() {}, onCombatHitRoll() {}, registerNpcCombatMethodProvider() {},
  });
  const { breathMessages, sendBreathLine } = Vorkath._test;
  const sent = [];
  const player = {
    sendMessage: (text) => sent.push(["game", text]),
    getPacketSender: () => ({ sendTypedMessage: (type, text) => sent.push([type === core.ChatType.SPAM ? "spam" : type, text]) }),
  };
  for (const line of [
    ...breathMessages({ prayer: true, shield: true, potion: "super" }, "dragonfire"),
    ...breathMessages({ prayer: false, shield: false, potion: "antifire" }, "venom"),
  ]) sendBreathLine(player, line);
  assert.deepEqual(sent, [
    ["spam", "Your prayers resist some of the dragon's fiery breath!"],
    ["spam", "Your shield absorbs most of the dragon's fiery breath!"],
    ["spam", "Your super antifire potion helps to protect you from the dragon's fiery breath!"],
    ["game", "You're horribly burnt by the dragon's venomous breath!"],
    ["spam", "Your antifire potion helps to protect you from the dragon's breath!"],
  ]);
});

test("each shot plays its launch sounds and an impact sound timed to its landing (captured)", () => {
  const played = [];
  const player = { getPacketSender: () => ({ sendSoundEffect: (id, loops, delay) => played.push([id, delay]) }) };
  Shared.playShotSounds(player, "ranged", 115);
  assert.deepEqual(played, [[408, 10], [1965, 20], [3403, 115]]);
  played.length = 0;
  Shared.playShotSounds(player, "prayer", 80);
  assert.deepEqual(played, [[284, 0], [3750, 15], [135, 80]]);
});

test("the boss bar shows her at 750 and follows her hitpoints (captured)", () => {
  const Hud = require("../plugins/bosses/vorkath/Hud.Vorkath");
  const events = [];
  let hp = 750;
  const npc = { getHitpoints: () => hp };
  const player = { isRegistered: () => true };
  Hud.attach({ core: { Task: class {}, TaskManager: { submit() {} } }, emitCustomEvent: (name, payload) => events.push([name, payload]) });
  Hud.show(npc, player);
  assert.deepEqual(events[0], ["boss-hud:show", { player, npcId: 8061, current: 750, maximum: 750 }]);
  Hud.tick();
  assert.equal(events.length, 1, "nothing sent while her hitpoints stay");
  hp = 713;
  Hud.tick();
  assert.deepEqual(events[1], ["boss-hud:update", { player, current: 713 }]);
  Hud.dropFor(player);
  assert.deepEqual(events[2], ["boss-hud:hide", { player, fade: false, afterTicks: 0 }]);
  const questNpc = {
    getId: () => 8060,
    getAttribute: (key) => key === Shared.ATTR_AWAKE_ID ? 8060 : undefined,
    getHitpoints: () => 460,
  };
  Hud.show(questNpc, player);
  assert.deepEqual(events[3], ["boss-hud:show", { player, npcId: 8060, current: 460, maximum: 460 }]);
});

test("her loot lands on the nearest walkable tile one step out from her body (captured)", () => {
  require("../dist/Server").Server.installProductionPathResolver();
  const { lootTile } = require("../plugins/bosses/vorkath/Wake.Vorkath");
  const base = { x: 2269, y: 4062 };
  const at = (x, y) => ({ getLocation: () => ({ getX: () => x, getY: () => y }) });
  const all = () => true;
  assert.deepEqual(lootTile(base, at(2272, 4058), all), [2272, 4061], "south of her: the middle of her south side");
  assert.deepEqual(lootTile(base, at(2263, 4060), all), [2268, 4061], "south-west: her south-west corner");
  // The south middle blocked: the next nearest, never under her.
  assert.deepEqual(lootTile(base, at(2272, 4058), (x, y) => !(x === 2272 && y === 4061), () => 0), [2268, 4061]);
  assert.equal(lootTile(base, at(2272, 4058), () => false), null);
});


test("dragon protection recognizes both dragonfire shield states", async () => {
  require("../dist/Server").Server.installProductionPathResolver();
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  const { CombatEquipment } = require("../dist/game/content/combat/CombatEquipment");
  const { Item } = require("../dist/game/model/Item");
  const equipped = (id) => ({ getEquipment: () => ({ get: () => new Item(id) }) });
  assert.equal(CombatEquipment.hasDragonProtectionGear(equipped(11283)), true, "charged dragonfire shield protects");
  assert.equal(CombatEquipment.hasDragonProtectionGear(equipped(11284)), true, "uncharged dragonfire shield protects");
  assert.equal(CombatEquipment.hasDragonProtectionGear(equipped(11285)), false, "the bank note is not wearable protection");
  assert.equal(CombatEquipment.hasDragonProtectionGear(equipped(11282)), false, "unrelated equipment does not count");
});
