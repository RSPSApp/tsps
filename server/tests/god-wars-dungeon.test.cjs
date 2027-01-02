// node --test tests/god-wars-dungeon.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const Rules = require("../plugins/bosses/godwars/Rules.GodWars");
const Common = require("../plugins/bosses/godwars/Common.GodWars");

const at = (x, y, z) => ({ getX: () => x, getY: () => y, getZ: () => z });

function fakePlayer() {
  const attributes = new Map();
  const varbits = new Map();
  return {
    varbits,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => ({ sendVarbit: (id, value) => varbits.set(id, value) }),
  };
}

test("a boss door spends 40 essence first, the ecumenical key only when the essence is short", () => {
  assert.equal(Rules.canOpenBossDoor({ killCount: 39, hasKey: false }).ok, false);
  assert.equal(Rules.canOpenBossDoor({ killCount: 39, hasKey: false }).required, 40);
  assert.deepEqual(Rules.canOpenBossDoor({ killCount: 40, hasKey: true }), { ok: true, spendsEssence: 40 });
  assert.deepEqual(Rules.canOpenBossDoor({ killCount: 0, hasKey: true }), { ok: true, consumesKey: true });
});

test("followers, generals and bodyguards count for their own god", () => {
  assert.equal(Common.factionForNpc(2215).key, "bandos");
  assert.equal(Common.factionForNpc(2241).key, "bandos");
  assert.equal(Common.factionForNpc(3175).key, "armadyl");
  assert.equal(Common.factionForNpc(2213).key, "saradomin");
  assert.equal(Common.factionForNpc(3160).key, "zamorak");
  assert.equal(Common.factionForNpc(11293), null);
});

test("chambers and the dungeon are told apart by tile", () => {
  assert.equal(Common.factionForRoom(at(2864, 5354, 2)).key, "bandos");
  assert.equal(Common.factionForRoom(at(2862, 5354, 2)), null);
  assert.equal(Common.factionForRoom(at(2897, 5269, 0)).key, "saradomin");
  assert.equal(Common.inDungeon(at(2882, 5311, 2)), true);
  assert.equal(Common.inDungeon(at(2916, 3745, 0)), false);
});

test("essence sits on the god's varbit and stops at 4,000", () => {
  const player = fakePlayer();
  const bandos = Common.factionByKey("bandos");
  Common.setEssence(player, bandos, 4100);
  assert.equal(Common.getEssence(player, bandos), 4000);
  assert.equal(player.varbits.get(3975), 4000);
  Common.resetEssence(player);
  assert.equal(Common.getEssence(player, bandos), 0);
  assert.equal(player.varbits.get(3976), 0);
});

test("the Wiki's protection items count for their god, not for a god named inside them", () => {
  const [armadyl, bandos, saradomin, zamorak] = ["armadyl", "bandos", "saradomin", "zamorak"].map(Common.factionByKey);
  assert.equal(Common.isGodItem(armadyl, 12610, "Book of Law"), true);
  assert.equal(Common.isGodItem(saradomin, 1718, "Holy symbol"), true);
  assert.equal(Common.isGodItem(bandos, 20232, "War blessing"), true);
  assert.equal(Common.isGodItem(armadyl, 22550, "Craw's bow (u)"), true);
  // The other version of a listed item, under a name of its own (Wiki: the same page).
  assert.equal(Common.isGodItem(saradomin, 12809, "Saradomin's blessed sword"), true);
  assert.equal(Common.isGodItem(saradomin, 12808, "Sara's blessed sword (full)"), true);
  assert.equal(Common.isGodItem(zamorak, 12904, "Toxic Staff of the Dead"), true);
  assert.equal(Common.isGodItem(zamorak, 12902, "Toxic staff (uncharged)"), true);
  assert.equal(Common.isGodItem(zamorak, 3842, "Unholy book"), true);
  assert.equal(Common.isGodItem(saradomin, 3842, "Unholy book"), false);
  assert.equal(Common.isGodItem(armadyl, 28537, "Corrupted armadyl godsword"), false);
  assert.equal(Common.isGodItem(saradomin, 23332, "Rune scimitar"), true);
  assert.equal(Common.isGodItem(saradomin, 1333, "Rune scimitar"), false);
  // The 28 October 2026 update put the Rondache in the Wiki's Saradomin shield row.
  assert.equal(Common.isGodItem(saradomin, 34719, "Rondache"), true);
  assert.equal(Common.isGodItem(bandos, 34719, "Rondache"), false);
});

// Wiki: each damaged book's page says it counts for its god, Zaros's list names the four quartz sceptres, and the Echo
// virtus pages say each piece protects in the Ancient Prison. The six damaged books share one name, so they go by id.
test("a damaged book counts for its own god, and the quartz sceptres and Echo virtus for Zaros", () => {
  const books = { saradomin: 3839, zamorak: 3841, bandos: 12607, armadyl: 12609, ancient: 12611 };
  const guthix = 3843;
  for (const god of Object.keys(books)) {
    const faction = Common.factionByKey(god);
    for (const id of [...Object.values(books), guthix]) {
      assert.equal(Common.isGodItem(faction, id, "Damaged book"), id === books[god], `${id} for ${god}`);
    }
  }
  const zaros = Common.factionByKey("ancient");
  for (const [id, name] of [
    [28260, "Blood ancient sceptre"], [28262, "Ice ancient sceptre"], [28264, "Smoke ancient sceptre"],
    [28266, "Shadow ancient sceptre"], [28473, "Blood ancient sceptre (l)"],
    [30437, "Echo virtus mask"], [30439, "Echo virtus robe top"], [30441, "Echo virtus robe bottom"],
  ]) {
    assert.equal(Common.isGodItem(zaros, id, name), true, name);
    assert.equal(Common.isGodItem(Common.factionByKey("zamorak"), id, name), false, `${name} for Zamorak`);
  }
});

test("the count is of worn protection items, and Staff of Light counts for Saradomin and Zamorak", () => {
  const names = { 1718: "Holy symbol", 22296: "Staff of Light", 3842: "Unholy book", 20220: "Holy blessing" };
  Common.init({ core: { ItemDefinition: { forId: (id) => ({ getName: () => names[id] }) } } });
  const worn = [1718, 22296, 3842, 20220, -1].map((id) => ({ getId: () => id }));
  const player = { getEquipment: () => ({ getItems: () => [...worn, null] }) };
  assert.equal(Common.godItemCount(player, Common.factionByKey("saradomin")), 3);
  assert.equal(Common.godItemCount(player, Common.factionByKey("zamorak")), 2);
  assert.equal(Common.godItemCount(player, Common.factionByKey("armadyl")), 0);
});

test("every general's and bodyguard's projectile hit splats on the tick it lands (#1862)", () => {
  const { Projectile } = require("../dist/game/model/Projectile");
  const { Location } = require("../dist/game/model/Location");
  const gods = { saradomin: "Saradomin", zamorak: "Zamorak", armadyl: "Armadyl", bandos: "Bandos" };
  const sent = [];
  const previous = Common.core;
  const chain = { withAngle: () => chain, withProgress: () => chain, sendProjectile: () => {} };
  Common.init({
    // Graardor's attack-started hook emits through the api once the chamber has a player in it.
    emitCustomEvent: () => {},
    core: {
      ...previous,
      CombatMethod: class {},
      CombatType: { MELEE: "MELEE", RANGED: "RANGED", MAGIC: "MAGIC" },
      CombatFactory: { applyStyleDamage: () => {} },
      PendingHit: class { constructor(attacker, target, method, delay) { this.delay = delay; } },
      Animation: class {},
      Graphic: class {},
      Sound: class {},
      Sounds: { sendSound: () => {} },
      Misc: { randomInclusive: () => 0 },
      // Kree'arra's knockback roll succeeds on 0 here; canMoveIsBlocked answers TRUE when a
      // step can be taken, so answer false everywhere: every tile away is blocked.
      RegionManager: { canMoveIsBlocked: () => false },
      Projectile: {
        centreOf: Projectile.centreOf,
        ticksToLand: Projectile.ticksToLand,
        createProjectile: (src, target, id, delay, end) => { sent.push({ id, delay, end }); return chain; },
      },
    },
  });
  const providers = new Map();
  const api = { registerNpcCombatMethodProvider: (id, Method) => providers.set(id, Method) };
  try {
    for (const [key, name] of Object.entries(gods)) {
      require(`../plugins/bosses/godwars/${name}.GodWars`)[`attach${name}`](api);
      assert.ok(Common.factionByKey(key));
    }
    let checked = 0;
    const flights = new Map();
    for (const [npcId, Method] of providers) {
      for (const tiles of [1, 4, 8]) {
        sent.length = 0;
        const npc = {
          getLocation: () => new Location(2900, 5200, 0), getSize: () => 1,
          performAnimation: () => {}, performGraphic: () => {}, forceChat: () => {},
          getDefinition: () => ({ getMaxHit: () => 10 }),
          __godwarsChamber: { area: { getPlayers: () => [target] } },
        };
        const target = {
          getLocation: () => new Location(2900 + tiles, 5200, 0), getSize: () => 1, getHitpoints: () => 99,
          performGraphic: () => {}, performAnimation: () => {}, isPlayer: () => true,
          // Targeting the general: an untargeted Kree'arra claws instead of throwing wind.
          getCombat: () => ({ getTarget: () => npc }),
        };
        const method = new Method();
        method.start(npc, target);
        const hits = method.hits(npc, target);
        if (sent.length === 0) continue;
        const { id, delay, end } = sent[0];
        assert.ok(end > delay + 1, `${npcId} at ${tiles} tiles: end ${end} after launch ${delay}`);
        assert.equal(hits[0].delay, Projectile.ticksToLand(end), `${npcId} at ${tiles} tiles`);
        flights.set(`${id}@${tiles}`, end);
        checked++;
      }
    }
    assert.ok(checked >= 30, `checked ${checked} flights`);
    // Growler: captured 26 + 10 a tile, launched at 35 - next to her it would land before launch.
    assert.equal(flights.get("1183@1"), 50);
    assert.equal(flights.get("1183@4"), 66);
    // K'ril's flames: the captured flat 56 lands on tick 2.
    assert.equal(flights.get("1225@8"), 56);
  } finally {
    Common.init({ core: previous });
  }
});

test("K'ril's prayer smash always lands 35-49 (Wiki: \"always dealing 35-49 damage\")", () => {
  const previous = Common.core;
  const applied = [];
  const built = [];
  const chain = { withAngle: () => chain, withProgress: () => chain, sendProjectile: () => {} };
  Common.init({
    core: {
      ...previous,
      CombatMethod: class {},
      CombatType: { MELEE: "MELEE", RANGED: "RANGED", MAGIC: "MAGIC" },
      CombatFactory: {
        applyStyleDamage: (hit, maxHit, options) => applied.push({ hit, maxHit, options }),
        inCombat: () => false,
      },
      PendingHit: class {
        constructor(attacker, target, method, delayOrConfig) {
          this.delay = typeof delayOrConfig === "number" ? delayOrConfig : delayOrConfig?.delay;
          this.config = delayOrConfig;
          built.push(this);
        }
      },
      Animation: class {},
      Graphic: class {},
      Sound: class {},
      Sounds: { sendSound: () => {} },
      Misc: { randomInclusive: () => 0 },
      PrayerHandler: { isActivated: () => true, PROTECT_FROM_MELEE: "melee" },
      Projectile: { centreOf: () => ({ getDistance: () => 1 }), ticksToLand: () => 1, createProjectile: () => chain },
    },
  });
  const providers = new Map();
  const api = { registerNpcCombatMethodProvider: (id, Method) => providers.set(id, Method) };
  try {
    require("../plugins/bosses/godwars/Zamorak.GodWars").attachZamorak(api);
    const general = Common.factionByKey("zamorak").general;
    const Method = providers.get(general);
    // The first roll picks melee over magic (non-zero), the second lands the one-in-nine smash.
    let rolls = 0;
    Common.init({ core: { ...Common.core, Misc: { randomInclusive: () => (rolls++ === 0 ? 1 : 0) } } });
    const npc = {
      getLocation: () => ({ getX: () => 2900, getY: () => 5300, getZ: () => 2 }),
      getPlayersWithinDistance: () => [],
      performAnimation: () => {}, performGraphic: () => {}, forceChat: () => {},
      getDefinition: () => ({ getMaxHit: () => 30 }),
    };
    const target = { isPlayer: () => true, getLocation: () => ({ getX: () => 2901, getY: () => 5300, getZ: () => 2 }) };
    const method = new Method();
    method.start(npc, target);
    assert.equal(method.attack.maxHit, 49);
    assert.equal(method.attack.minHit, 35);
    method.hits(npc, target);
    assert.equal(built.length, 1);
    assert.equal(built[0].config.rollAccuracy, false, "the smash skips the accuracy roll");
    assert.equal(applied[0].maxHit, 49);
    assert.equal(applied[0].options.minHit, 35);
    assert.equal(applied[0].options.bypassProtectionPrayer, true, "it hits through Protect from Melee");
  } finally {
    Common.init({ core: previous });
  }
});

test("an untargeted Kree'arra flies in and claws; targeted, she throws wind (Wiki)", () => {
  const { Projectile } = require("../dist/game/model/Projectile");
  const { Location } = require("../dist/game/model/Location");
  const previous = Common.core;
  const chain = { withAngle: () => chain, withProgress: () => chain, sendProjectile: () => {} };
  const anims = [];
  Common.init({
    core: {
      ...previous,
      CombatMethod: class {},
      CombatType: { MELEE: "MELEE", RANGED: "RANGED", MAGIC: "MAGIC" },
      CombatFactory: { applyStyleDamage: () => {}, inCombat: () => false },
      PendingHit: class { constructor(attacker, target, method, delay) { this.delay = delay; } },
      Animation: class { constructor(id) { this.id = id; } },
      Graphic: class {},
      Sound: class {},
      Sounds: { sendSound: () => {} },
      Misc: { randomInclusive: () => 0 },
      // The wind knockback roll succeeds on 0; canMoveIsBlocked answers TRUE when a step can
      // be taken, so answer false everywhere: every tile away is blocked.
      RegionManager: { canMoveIsBlocked: () => false },
      Projectile: {
        centreOf: Projectile.centreOf, ticksToLand: Projectile.ticksToLand,
        createProjectile: () => chain,
      },
    },
  });
  const providers = new Map();
  const api = { registerNpcCombatMethodProvider: (id, Method) => providers.set(id, Method) };
  try {
    require("../plugins/bosses/godwars/Armadyl.GodWars").attachArmadyl(api);
    const Method = providers.get(Common.factionByKey("armadyl").general);
    const rig = (targeting) => {
      const npc = {
        getLocation: () => new Location(2832, 5302, 2), getSize: () => 5,
        performAnimation: (anim) => anims.push(anim.id), performGraphic: () => {}, forceChat: () => {},
        getDefinition: () => ({ getMaxHit: () => 69 }),
        __godwarsChamber: { area: { getPlayers: () => [target] } },
      };
      const target = {
        getLocation: () => new Location(2839, 5296, 2), getSize: () => 1, getHitpoints: () => 99,
        performGraphic: () => {}, performAnimation: () => {}, moveTo: () => {}, isPlayer: () => true,
        getCombat: () => ({ getTarget: () => (targeting ? npc : null) }),
      };
      return { npc, target };
    };
    // Nobody targeting her: the claw swipe (cache seq 6981), reached at melee range only.
    let { npc, target } = rig(false);
    let method = new Method();
    npc.getCombat = () => ({ getTarget: () => target });
    assert.equal(method.attackDistance(npc), 1, "she flies up to her target");
    assert.equal(method.aggressionReach(npc), 8);
    method.start(npc, target);
    assert.equal(anims.at(-1), 6981);
    assert.equal(method.attack.style, "MELEE");
    assert.equal(method.attack.maxHit, 25);
    // Targeted: the wind attacks from 8 tiles, as before.
    ({ npc, target } = rig(true));
    npc.getCombat = () => ({ getTarget: () => target });
    method = new Method();
    assert.equal(method.attackDistance(npc), 8);
    method.start(npc, target);
    assert.equal(anims.at(-1), 6980);
    assert.equal(method.attack.room, true);
    // The pick is re-evaluated while it is pending: she does not claw a player who started
    // targeting her after the pick (a walk click on the pick tick clears-then-restores that).
    let targeting = false;
    const live = rig(false);
    live.target.getCombat = () => ({ getTarget: () => (targeting ? live.npc : null) });
    live.npc.getCombat = () => ({ getTarget: () => live.target });
    method = new Method();
    assert.equal(method.attackDistance(live.npc), 1, "claw picked while untargeted");
    targeting = true;
    assert.equal(method.attackDistance(live.npc), 8, "re-picked as wind once targeted");
    method.start(live.npc, live.target);
    assert.equal(anims.at(-1), 6980, "wind, not the locked-in claw");
    // And the reverse at start itself: wind picked while targeted, untargeted by the swing.
    targeting = true;
    method = new Method();
    assert.equal(method.attackDistance(live.npc), 8);
    targeting = false;
    method.start(live.npc, live.target);
    assert.equal(anims.at(-1), 6981, "claw, not the locked-in wind");
  } finally {
    Common.init({ core: previous });
  }
});

test("K'ril's magic only reaches players in melee range (Wiki strategies): both attacks reach 1", () => {
  const { Projectile } = require("../dist/game/model/Projectile");
  const { Location } = require("../dist/game/model/Location");
  const previous = Common.core;
  const chain = { withAngle: () => chain, withProgress: () => chain, sendProjectile: () => {} };
  const anims = [];
  let rolls = [];
  Common.init({
    core: {
      ...previous,
      CombatMethod: class {},
      CombatType: { MELEE: "MELEE", RANGED: "RANGED", MAGIC: "MAGIC" },
      CombatFactory: { applyStyleDamage: () => {}, inCombat: () => false },
      PendingHit: class { constructor(attacker, target, method, delay) { this.delay = delay; } },
      Animation: class { constructor(id) { this.id = id; } },
      Graphic: class {},
      Sound: class {},
      Sounds: { sendSound: () => {} },
      Misc: { randomInclusive: () => rolls.shift() ?? 0 },
      PrayerHandler: { isActivated: () => false, PROTECT_FROM_MELEE: "melee" },
      Projectile: {
        centreOf: Projectile.centreOf, ticksToLand: Projectile.ticksToLand,
        createProjectile: () => chain,
      },
    },
  });
  const providers = new Map();
  const api = { registerNpcCombatMethodProvider: (id, Method) => providers.set(id, Method) };
  try {
    require("../plugins/bosses/godwars/Zamorak.GodWars").attachZamorak(api);
    const Method = providers.get(Common.factionByKey("zamorak").general);
    const rig = (dx) => {
      const npc = {
        getLocation: () => new Location(2925, 5324, 2), getSize: () => 5,
        performAnimation: (anim) => anims.push(anim.id), performGraphic: () => {}, forceChat: () => {},
        getDefinition: () => ({ getMaxHit: () => 46 }),
        getPlayersWithinDistance: () => [],
      };
      const target = {
        getLocation: () => new Location(2925 + dx, 5324, 2), getSize: () => 1, getHitpoints: () => 99,
        performGraphic: () => {}, isPlayer: () => true,
        getCombat: () => ({ getTarget: () => npc }),
      };
      npc.getCombat = () => ({ getTarget: () => target });
      return { npc, target };
    };
    // From any distance his reach is 1, flames included: he walks into melee range first.
    let { npc, target } = rig(-6);
    let method = new Method();
    assert.equal(method.attackDistance(npc), 1);
    // Beside him the rolls are the usual 2/3 melee (6948), 1/3 flames (6950).
    ({ npc, target } = rig(-1));
    rolls = [1];
    method = new Method();
    method.start(npc, target);
    assert.equal(anims.at(-1), 6948);
    assert.equal(method.attack.style, "MELEE");
    rolls = [0];
    method = new Method();
    method.start(npc, target);
    assert.equal(anims.at(-1), 6950);
    assert.equal(method.attack.style, "MAGIC");
  } finally {
    Common.init({ core: previous });
  }
});

test("Kree'arra's wind knockback rolls 2 in 5 on the attack tick, north/south first, visuals even in a corner (four captures)", () => {
  const { Location } = require("../dist/game/model/Location");
  const previous = Common.core;
  const chain = { withAngle: () => chain, withProgress: () => chain, sendProjectile: () => {} };
  let rolls = [];
  let allBlocked = false;
  let blockedDirs = new Set([6]);
  const areaSounds = [];
  Common.init({
    core: {
      ...previous,
      Location,
      CombatMethod: class {},
      CombatType: { MELEE: "MELEE", RANGED: "RANGED", MAGIC: "MAGIC" },
      CombatFactory: { applyStyleDamage: () => {}, inCombat: () => false },
      PendingHit: class { constructor(attacker, target, method, delay) { this.delay = delay; } },
      Task: class {},
      TaskManager: { submit: () => {} },
      Animation: class { constructor(id) { this.id = id; } },
      Graphic: class { constructor(id) { this.id = id; } },
      Sound: class {},
      Sounds: { sendSound: () => {}, playAreaSound: (o) => areaSounds.push(o) },
      Misc: { randomInclusive: () => rolls.shift() ?? 0 },
      // canMoveIsBlocked answers TRUE when the step can be taken (its name lies), as the
      // real RegionManager does. South (6) is the door wall unless blockedDirs says else.
      RegionManager: { canMoveIsBlocked: (tile, direction) => !allBlocked && !blockedDirs.has(direction) },
      Projectile: { centreOf: () => ({ getDistance: () => 1 }), ticksToLand: () => 1, createProjectile: () => chain },
    },
  });
  // Capture the slide instead of playing it; the real slide through World.process is
  // covered in god-wars-combat-achievements.test.cjs.
  const Runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  const realRun = Runner.run;
  const runs = [];
  Runner.run = (context, steps, options) => { runs.push(steps); options?.onFinish?.(true); };
  const providers = new Map();
  const api = { registerNpcCombatMethodProvider: (id, Method) => providers.set(id, Method) };
  try {
    require("../plugins/bosses/godwars/Armadyl.GodWars").attachArmadyl(api);
    const Method = providers.get(Common.factionByKey("armadyl").general);
    // Rolls: the wind pick (0 = tornado), then the knockback roll (0-1 of 0-4 knock: 2 in 5,
    // the ~38% spotanim-80 share across 1054/2741 wind attacks in four captures).
    const rig = (knockRoll, { tile = [2839, 5296], targeted = true } = {}) => {
      const graphics = [], anims = [];
      const npc = {
        isNpc: () => true,
        getLocation: () => new Location(2832, 5302, 2), getSize: () => 5,
        performAnimation: () => {}, performGraphic: () => {}, forceChat: () => {},
        getDefinition: () => ({ getMaxHit: () => 69 }),
        isRegistered: () => true, getHitpoints: () => 255,
        __godwarsChamber: { area: { getPlayers: () => [target] } },
      };
      runs.length = 0;
      areaSounds.length = 0;
      const target = {
        isPlayer: () => true, isRegistered: () => true,
        getLocation: () => new Location(tile[0], tile[1], 2), getSize: () => 1, getHitpoints: () => 99,
        performGraphic: (g) => graphics.push(g), performAnimation: (a) => anims.push(a),
        getPacketSender: () => ({ sendVarbit: () => { throw new Error("busy varbit is not sent"); } }),
        getAttribute: () => null,
        getPrivateArea: () => null,
        getCombat: () => ({ getTarget: () => (targeted ? npc : null), attack: () => {} }),
      };
      npc.getCombat = () => ({ getTarget: () => (targeted ? target : null) });
      rolls = [0, knockRoll];
      const method = new Method();
      method.start(npc, target);
      return { method, npc, target, graphics, anims };
    };
    // Captured geometry: south is the door wall, so the knock falls back east on the attack
    // tick, with spotanim 80, area sound 2727 and the stunned animation in the slide.
    let r = rig(0);
    assert.equal(runs.length, 1);
    assert.deepEqual(runs[0], [{ anim: 848 }, { walk: [[2840, 5296]], arrive: true }]);
    assert.deepEqual(r.graphics.map((g) => g.id), [80]);
    assert.deepEqual(areaSounds.map((s) => [s.soundId, s.x, s.y, s.radius]), [[2727, 2839, 5296, 10]]);
    // North/south is tried before east/west even when the player is further west than north
    // of Kree'arra's centre (2834,5304): from (2830,5306) the knock goes north, not west.
    blockedDirs = new Set();
    r = rig(1, { tile: [2830, 5306] });
    assert.equal(runs.length, 1);
    assert.deepEqual(runs[0], [{ anim: 848 }, { walk: [[2830, 5307]], arrive: true }]);
    // Rolls 2-4 do not knock, whatever damage the attack goes on to deal.
    r = rig(4);
    assert.equal(runs.length, 0);
    assert.equal(r.graphics.length, 0);
    // A corner (both tiles away blocked): no move, but the stun visuals and sound still play.
    blockedDirs = new Set([6]);
    allBlocked = true;
    r = rig(0);
    assert.equal(runs.length, 0);
    assert.deepEqual(r.graphics.map((g) => g.id), [80]);
    assert.deepEqual(r.anims.map((a) => a.id), [848]);
    assert.deepEqual(areaSounds.map((s) => s.soundId), [2727]);
    // Untargeted, he claws instead: magical melee (rolls against Magic defence), sound 3892
    // as at local 1000337 t4544 and local 1000492 t1263.
    allBlocked = false;
    r = rig(0, { targeted: false });
    assert.equal(r.method.attack.style, "MELEE");
    assert.equal(r.method.attack.anim, 6981);
    assert.equal(r.method.attack.sound, 3892);
    assert.equal(r.method.accuracyDefenceType("MELEE"), "MAGIC");
  } finally {
    Runner.run = realRun;
    Common.init({ core: previous });
  }
});

test("an empty chamber resets the general's health and every drained stat, not just Defence", () => {
  const previous = Common.core;
  const skill = { ATTACK: "attack", STRENGTH: "strength", DEFENCE: "defence", RANGED: "ranged", MAGIC: "magic" };
  const drained = new Map([
    ["attack", 200], ["strength", 280], ["defence", 180], ["ranged", 300], ["magic", 60],
  ]);
  const npc = {
    getId: () => 2215,
    getPrivateArea: () => null,
    getHitpoints: () => 90,
    getMaxHitpoints: () => 255,
    getLocation: () => at(2870, 5360, 2),
    getCombat: () => ({ reset: () => {} }),
    setHitpoints: (value) => { npc.hitpoints = value; },
    getMaxLevel: (each) => ({ attack: 280, strength: 350, defence: 250, ranged: 350, magic: 80 })[each],
    setCurrentLevels: (each, value) => drained.set(each, value),
  };
  Common.init({
    core: {
      ...previous,
      Skill: skill,
      World: { getNpcs: () => [npc] },
    },
  });
  try {
    const { resetChamber } = require("../plugins/bosses/godwars/Dungeon.GodWars");
    resetChamber(Common.factionByKey("bandos"));
    assert.equal(npc.hitpoints, 255, "healed to full");
    assert.deepEqual(Object.fromEntries(drained), {
      attack: 280, strength: 350, defence: 250, ranged: 350, magic: 80,
    });
  } finally {
    Common.init({ core: previous });
  }
});

// Wiki (Boulder (God Wars Dungeon)): 60 Strength. Cache: the 4x3 boulder at 2898-2901, 3716-3718 blocks the pass.
test("the Trollheim boulder needs 60 Strength, not Agility, and moves the player past it either way", () => {
  assert.equal(Rules.canMoveBoulder(Rules.TROLL_STRONGHOLD_DAD_STAGE, 60).ok, true);
  const short = Rules.canMoveBoulder(Rules.TROLL_STRONGHOLD_DAD_STAGE, 59);
  assert.deepEqual(short, { ok: false, reason: "You need a Strength level of 60 to move this boulder." }, "60 Agility is the crack's");

  const previous = Common.core;
  require("../dist/Server").Server.installProductionPathResolver();
  const { Location } = require("../dist/game/model/Location");
  Common.init({ core: { ...previous, Skill: { STRENGTH: "strength" }, Location } });
  try {
    const { moveBoulder } = require("../plugins/bosses/godwars/Dungeon.GodWars")._test;
    const player = (x, y) => {
      const p = {
        location: at(x, y, 0), messages: [],
        getLocation: () => p.location,
        getAttribute: () => Rules.TROLL_STRONGHOLD_DAD_STAGE,
        getSkillManager: () => ({ getCurrentLevel: () => 60 }),
        sendMessage: (text) => p.messages.push(text),
        moveTo: (to) => { p.location = to; },
        smartMove: () => assert.fail("no nearest-tile search: it could land on the side the player came from"),
      };
      return p;
    };
    const south = player(2898, 3715);
    moveBoulder({ player: south });
    assert.deepEqual([south.location.getX(), south.location.getY()], [2898, 3719], "from the south, the first open tile north of it");
    const north = player(2899, 3720);
    moveBoulder({ player: north });
    assert.deepEqual([north.location.getX(), north.location.getY()], [2898, 3715], "and back");
    assert.deepEqual(north.messages, ["You roll the boulder aside and slip past."]);
  } finally {
    Common.init({ core: previous });
  }
});

test("climbing down the roped hole says \"You climb down the rope.\" on the spam channel (rsprox 230/02960.txt:14115)", () => {
  require("../dist/Server").Server.installProductionPathResolver();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const core = PluginManager.getCoreApi();
  const clicks = new Map();
  const api = new Proxy({
    core: { ...core, TaskManager: { submit: () => {} } },
    onObjectFirstClick: (id, handler) => clicks.set(id, handler),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Common.init(api);
  require("../plugins/bosses/godwars/Dungeon.GodWars").attachDungeon(api);
  const typed = [];
  const plain = [];
  // Roped already, and Troll Stronghold past the stage the hole needs.
  const attributes = new Map([[Common.ENTRANCE_ROPE_ATTRIBUTE, true], ["quest.troll_stronghold.stage", 99]]);
  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({ contains: () => false }),
    getPacketSender: () => ({ sendVarbit() {}, sendTypedMessage: (type, text) => typed.push([type, text]) }),
    sendMessage: (text) => plain.push(text),
    performAnimation() {},
    getMovementQueue: () => ({ reset() {} }),
  };
  clicks.get(Common.data.entrance.hole)({ player });
  assert.deepEqual(plain, [], "no game message");
  assert.deepEqual(typed, [[core.ChatType.SPAM, "You climb down the rope."]]);
});

function crackHarness({ agility = 60, stage = 99, location = at(2899, 3713, 0) } = {}) {
  require("../dist/Server").Server.installProductionPathResolver();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const core = PluginManager.getCoreApi();
  const clicks = new Map();
  const tasks = [];
  const events = [];
  class Task {
    constructor(delay) {
      this.delay = delay;
    }
    stop() {}
  }
  const api = new Proxy({
    core: { ...core, Task, TaskManager: { submit: (task) => tasks.push(task) } },
    onObjectFirstClick: (id, handler) => clicks.set(id, handler),
    emitCustomEvent: (name, payload) => events.push([name, payload]),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Common.init(api);
  require("../plugins/bosses/godwars/Dungeon.GodWars").attachDungeon(api);
  const log = [];
  const harness = { location, hitpoints: 99 };
  const attributes = new Map([["quest.troll_stronghold.stage", stage]]);
  const movement = { reset() { return movement; }, setBlockMovement: (blocked) => { log.push(["block", blocked]); return movement; } };
  const sender = {
    sendString: (text, uid) => { log.push(["text", uid, text]); return sender; },
    sendSubInterface: (uid, id, type, options) => { log.push(["open", id, options]); return sender; },
    closeSubInterface: (uid) => { log.push(["close", uid]); return sender; },
  };
  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => harness.location,
    getHitpoints: () => harness.hitpoints,
    getSkillManager: () => ({ getCurrentLevel: (skill) => (skill === core.Skill.AGILITY ? agility : 1) }),
    getPacketSender: () => sender,
    getMovementQueue: () => movement,
    sendMessage: (text) => log.push(["message", text]),
    performAnimation: (anim) => log.push(["anim", anim.getId?.() ?? anim.id]),
    moveTo: (to) => log.push(["move", to.getX(), to.getY(), to.getZ()]),
    isRegistered: () => true,
  };
  const click = (x, y) => clicks.get(Common.data.entrance.crack)({ player, location: { x, y, z: 0 }, objectId: 26382 });
  /** Runs the queued tasks in tick order; returns what each tick sent. */
  const run = () => {
    const byTick = {};
    for (const task of [...tasks].sort((a, b) => a.delay - b.delay)) {
      const before = log.length;
      task.execute();
      (byTick[task.delay] ??= []).push(...log.slice(before));
    }
    return byTick;
  };
  return Object.assign(harness, { click, run, log, events, core, player });
}

test("the Little crack fades, crawls and teleports on the captured ticks (rsprox.net 224/01461 t167-174)", () => {
  const { click, run, log, events } = crackHarness();
  assert.equal(click(2900, 3713), true);
  assert.deepEqual(log, [["block", true]], "no message, nothing else on the op tick");
  const ticks = run();
  assert.deepEqual(Object.keys(ticks).map(Number), [1, 3, 6, 7]);
  assert.deepEqual(ticks[1][0], ["text", (174 << 16) | 4, ""], "the caption is cleared before the fade opens");
  assert.equal(ticks[1][1][0], "open");
  assert.equal(ticks[1][1][1], 174);
  assert.deepEqual(ticks[1][1][2].postScripts, [{ scriptId: 948, args: [0, 255, 0, 0, 50] }]);
  assert.deepEqual(events.map(([name]) => name), ["boss-hud:hide"]);
  assert.deepEqual(ticks[3], [["anim", 7041]]);
  assert.deepEqual(ticks[6], [["block", false], ["move", 2904, 3720, 0]]);
  assert.equal(ticks[7][0][0], "close");
  assert.ok(!log.some(([kind]) => kind === "message"));
});

test("run energy does not recover during the Little crack's crawl (Wiki: Energy; rsprox 224/01461 t167-174)", () => {
  const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  const { click, player, core } = crackHarness();
  const start = core.World.getProcessCycle();
  const crossing = (offset) => ObstacleRunner.isCrossingAgilityObstacle(player, start + offset);
  assert.equal(crossing(0), false);
  click(2900, 3713);
  for (let tick = 0; tick < 7; tick++) assert.equal(crossing(tick), true, `tick ${tick} of the crawl`);
  assert.equal(crossing(7), false, "recovers again once the fade closes");
});

test("the Little crack's north side leads back to the south side", () => {
  const { click, run } = crackHarness({ location: at(2904, 3720, 0) });
  click(2904, 3719);
  assert.deepEqual(run()[6], [["block", false], ["move", 2899, 3713, 0]]);
});

test("a player killed during the crawl is not pulled from the respawn point", () => {
  const harness = crackHarness();
  harness.click(2900, 3713);
  harness.hitpoints = 0;
  harness.location = at(2899, 3713, 0);
  const ticks = harness.run();
  assert.deepEqual(ticks[3], [], "no crawl over the death animation");
  assert.deepEqual(ticks[6], [], "the death task keeps movement blocked until the respawn");
  const respawned = crackHarness();
  respawned.click(2900, 3713);
  respawned.location = at(2657, 3439, 0);
  assert.deepEqual(respawned.run()[6], [["block", false]]);
});

test("the Little crack needs 60 Agility (Wiki)", () => {
  const { click, run, log } = crackHarness({ agility: 59 });
  assert.equal(click(2900, 3713), true);
  assert.deepEqual(log, [["message", "You need an Agility level of 60 to do that."]]);
  assert.deepEqual(run(), {});
});

test("a league character's boss door keeps the kill count (Wiki, Leagues II Fixes)", () => {
  require("../dist/Server").Server.installProductionPathResolver();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const handlers = new Map();
  const account = new Proxy({ onCustomEvent: (name, handler) => handlers.set(name, handler) },
    { get: (target, key) => target[key] ?? (() => {}) });
  require("../plugins/modes/league/Account.LeagueMode")(account);
  Common.init(new Proxy({
    core: PluginManager.getCoreApi(),
    emitCustomEvent: (name, event) => handlers.get(name)?.(event),
  }, { get: (target, key) => target[key] ?? (() => {}) }));
  const { payEntry } = require("../plugins/bosses/godwars/Chambers.GodWars");
  const faction = Common.factionByKey("bandos");
  for (const [profile, left] of [["league", 40], ["main", 0]]) {
    const player = fakePlayer();
    player.getProfile = () => profile;
    player.getInventory = () => ({ contains: () => false });
    player.sendMessage = () => {};
    Common.setEssence(player, faction, 40);
    assert.equal(payEntry(player, faction), true);
    assert.equal(Common.getEssence(player, faction), left, profile);
    assert.equal(Common.keepsEssence(player), profile === "league", "the rope asks the same");
  }
});
