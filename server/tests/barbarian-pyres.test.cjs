"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const plugin = require("../plugins/skills/firemaking/BarbarianPyres.plugin");
const T = plugin._test;

function location(x, y, z = 0) {
  return { x, y, z, getX: () => x, getY: () => y, getZ: () => z, clone() { return location(x, y, z); } };
}

function objectAt(id, x, y) {
  return {
    getId: () => id,
    getLocation: () => location(x, y),
    getType: () => 22,
    getFace: () => 0,
    getPrivateArea: () => null,
    isWithinInteractionDistance: () => true,
  };
}

function player({ inventory = {}, levels = {} } = {}) {
  const messages = [];
  const items = new Map(Object.entries(inventory).map(([id, amount]) => [Number(id), amount]));
  return {
    messages,
    isRegistered: () => true,
    getHitpoints: () => 99,
    animations: [],
    performAnimation(animation) { this.animations.push([animation.id, animation.delay]); },
    getAnimationGeneration() { return this.animations.length; },
    getLocation: () => location(2503, 3498),
    sendMessage: (text) => messages.push(text),
    attributes: new Map(),
    getAttribute(key) { return this.attributes.get(key); },
    setAttribute(key, value) { this.attributes.set(key, value); },
    getInventory: () => ({
      contains: (id) => (items.get(id) ?? 0) > 0,
      getAmount: (id) => items.get(id) ?? 0,
      getItems: () => [...items.entries()].map(([id, amount]) => ({ getId: () => id, getAmount: () => amount })),
      deleteNumber: (id, amount) => items.set(id, Math.max(0, (items.get(id) ?? 0) - amount)),
    }),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => levels[skill] ?? 99,
      addExperiences: () => {},
    }),
  };
}

// The cache's boat station beside the 2503,3498 pyre sites (the plugin searches within 3 tiles).
const STATION_TILE = "2503,3498";

function fixture({ trained = false } = {}) {
  const events = [];
  const objects = [];
  const groundItems = [];
  const tasks = [];
  const spawned = [];
  let disconnect;
  const core = {
    ItemDefinition: {
      forId: (id) => ({ getName: () => ({
        1511: "Logs", 1513: "Magic logs", 1517: "Maple logs", 1515: "Yew logs",
        11337: "Mangled bones", 11338: "Chewed bones", 590: "Tinderbox", 1351: "Bronze axe",
        100: "Ranarr potion (unf)",
        861: "Magic shortbow", 855: "Yew longbow", 837: "Crossbow",
      }[id] ?? "") }),
    },
    Skill: { CRAFTING: "CRAFTING", FIREMAKING: "FIREMAKING" },
    Location: class { constructor(x, y, z) { return location(x, y, z); } },
    MapObjects: {
      getObjectsAt: (loc) => (`${loc.getX()},${loc.getY()}` === STATION_TILE
        ? [{ ...objectAt(T.BOAT_STATION, 2503, 3498), getType: () => 10 }] : []),
    },
    CacheDefinitions: {
      getObjNames: () => new Map([[1351, "bronze_axe"]]),
      getSeqId: name => ({ brut_human_canoeing_carve_bronze_axe: 6744, human_createfire: 733 }[name] ?? 1),
    },
    Animation: class { constructor(id) { this.id = id; } },
    NpcIdentifiers: { FEROCIOUS_BARBARIAN_SPIRIT: 5566, PEACEFUL_BARBARIAN_SPIRIT: 5605 },
    Item: class { constructor(id, amount) { this.id = id; this.amount = amount; } },
    ItemOnGroundManager: { registerNonGlobals: (player, item, loc) => groundItems.push({ player, item, loc }) },
    ObjectManager: { register(object) { objects.push(object); } },
    GameObject: class { constructor(id, loc, type, face, privateArea) { Object.assign(this, { id, loc, type, face, privateArea }); } getLocation() { return this.loc; } getId() { return this.id; } getType() { return this.type; } getFace() { return this.face; } getPrivateArea() { return this.privateArea; } isWithinInteractionDistance() { return true; } },
    TaskManager: { submit(task) { tasks.push(task); } },
    Task: class { constructor(ticks) { this.ticks = ticks; } stop() {} },
  };
  const registry = {
    core,
    emitCustomEvent: (name, event) => {
      events.push({ name, event });
      if (trained && name === "barbarian-training:firemaking-complete") event.complete = true;
    },
    onObjectInteraction() {},
    onItemOnObject() {},
    spawnNpc(definition) {
      const npc = { definition, registered: true, isRegistered() { return this.registered; }, performAnimation() {} };
      spawned.push(npc);
      return npc;
    },
    removeNpc(npc) { npc.registered = false; },
    onPlayerDisconnect(handler) { disconnect = handler; },
    persistAttribute() {},
    onCustomEvent() {},
  };
  plugin.register(registry);
  T.pyres.clear();
  return { events, objects, groundItems, tasks, spawned, disconnect: (player) => disconnect({ player }) };
}

/** Runs the newest pyre's timeline for `ticks` ticks (27 empties the station again). */
function run(f, ticks = 27) {
  const task = f.tasks.at(-1);
  for (let n = 0; n < ticks; n++) task.execute();
}

const CARRY = { 1351: 1, 590: 1 }; // an axe and a tinderbox

test("magic-log pyre + chewed bones builds and credits only the chewed-bones ship", () => {
  const f = fixture();
  const p = player({ inventory: { ...CARRY, 1513: 2, 11338: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  assert.equal(p.getInventory().getAmount(1513), 1);
  assert.equal(p.messages.at(-1), "You place the logs on the pyre.");
  assert.equal(f.objects.at(-1).getId(), T.CARVED_LOG);

  run(f, 11);
  assert.equal(p.getInventory().getAmount(11338), 1);
  run(f, 1);
  assert.equal(p.getInventory().getAmount(11338), 0);
  assert.equal(f.objects.at(-1).getId(), T.PYRE_BOAT_BONES);
  assert.deepEqual(f.events.map((e) => e.name), ["barbarian-pyre:built"]);
  assert.deepEqual(f.events[0].event, { player: p, logsId: 1513, bonesId: 11338 });
});

test("every bones ship is announced with its logs and bones; the diary credits only chewed bones on magic logs", () => {
  const f = fixture();
  const p = player({ inventory: { ...CARRY, 1513: 1, 11337: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  run(f);
  assert.deepEqual(f.events.filter((e) => e.name === "barbarian-pyre:built").map((e) => e.event), [{ player: p, logsId: 1513, bonesId: 11337 }]);
  // Oak logs and chewed bones: announced too (Barbarian Training counts any chewed-bones ship).
  const oak = player({ inventory: { ...CARRY, 1521: 1, 11338: 1 } });
  T.construct({ player: oak, object: objectAt(T.PYRE_SITE, 2503, 3499) });
  run(f, 12);
  assert.deepEqual(f.events.at(-1).event, { player: oak, logsId: 1521, bonesId: 11338 });
  // The diary's own guard keeps its task to chewed bones on magic logs.
  const source = require("node:fs").readFileSync(require.resolve("../plugins/achievements/diaries/KandarinDiaryFinish.AchievementDiaries.js"), "utf8");
  assert.match(source, /logsId !== MAGIC_LOGS \|\| bonesId !== CHEWED_BONES/);
});

test("construct refuses without an axe, logs, bones or a lighter and does not consume anything", () => {
  const f = fixture();
  const noAxe = player({ inventory: { 1513: 1, 11338: 1, 590: 1 } });
  T.construct({ player: noAxe, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  assert.equal(noAxe.getInventory().getAmount(1513), 1);
  assert.equal(f.events.length, 0);

  const noLogs = player({ inventory: { ...CARRY, 11338: 1 } });
  T.construct({ player: noLogs, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  assert.equal(noLogs.messages.at(-1), "You need some logs to build the pyre.");

  const noBones = player({ inventory: { ...CARRY, 1513: 1 } });
  T.construct({ player: noBones, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  assert.equal(noBones.messages.at(-1), "You need some chewed or mangled bones to put on the pyre.");
  assert.equal(noBones.getInventory().getAmount(1513), 1);

  const noLighter = player({ inventory: { 1351: 1, 1513: 1, 11338: 1 } });
  T.construct({ player: noLighter, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  assert.equal(noLighter.messages.at(-1), "You need a tinderbox or a bow to light the pyre.");
  assert.equal(f.events.length, 0);
  assert.equal(f.objects.length, 0);
  assert.equal(T.pyres.size, 0);
});

test("a bow lights the pyre and grants the logs' Firemaking experience", () => {
  const f = fixture();
  const p = player({ inventory: { 1351: 1, 861: 1, 1513: 1, 11338: 1 } });
  const xp = [];
  const skills = p.getSkillManager();
  p.getSkillManager = () => ({ ...skills, addExperiences: (skill, amount) => xp.push([skill, amount]) });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  run(f, 16);
  assert.ok(p.messages.includes("You light the pyre."));
  assert.equal(f.objects.at(-1).getId(), T.PYRE_LIT);
  assert.deepEqual(xp, [["CRAFTING", 75.9], ["FIREMAKING", 303.8]]);
});

test("chewed bones release the peaceful spirit as the boat is lit and drop its reward at the site", () => {
  const f = fixture();
  const p = player({ inventory: { ...CARRY, 1511: 1, 11338: 1 } });
  const originalRandom = Math.random;
  const rolls = [0.5, 0, 0]; // miss the helm pre-roll, then take the first base-table row
  Math.random = () => rolls.shift() ?? 0;
  try {
    T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3499) });
    run(f, 15);
    assert.equal(f.spawned.length, 0);
    run(f, 1);
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(f.spawned.length, 1);
  assert.equal(f.spawned[0].definition.id, 5605);
  assert.deepEqual([f.spawned[0].definition.x, f.spawned[0].definition.y], [2503, 3499]);
  assert.equal(f.groundItems.length, 1);
  assert.equal(f.groundItems[0].player, p);
  assert.equal(f.groundItems[0].item.id, 100);
  assert.equal(f.groundItems[0].item.amount, 2);
  assert.deepEqual(
    { x: f.groundItems[0].loc.getX(), y: f.groundItems[0].loc.getY(), z: f.groundItems[0].loc.getZ() },
    { x: 2503, y: 3499, z: 0 },
  );
  assert.ok(p.messages.includes("A peaceful spirit leaves you Ranarr potion (unf)."));
  run(f, 5);
  assert.equal(f.spawned[0].registered, true);
  run(f, 1);
  assert.equal(f.objects.at(-1).getId(), T.PYRE_LAUNCHED);
  assert.equal(f.spawned[0].registered, false, "the spirit is gone when the boat launches");
});

test("the peaceful spirit's tile follows the station's face, whichever site was used", () => {
  fixture();
  const station = (x, y, face) => ({ getLocation: () => location(x, y), getFace: () => face });
  const tile = (x, y, face) => { const t = T.spiritTileFor(station(x, y, face), objectAt(T.PYRE_SITE, 0, 0)); return [t.getX(), t.getY()]; };
  assert.deepEqual(tile(2503, 3498, 0), [2503, 3499]);
  assert.deepEqual(tile(2506, 3516, 1), [2507, 3518]);
  assert.deepEqual(tile(2518, 3517, 1), [2519, 3519]);
});

test("mangled bones raise the ferocious spirit as the boat is lit, with no peaceful reward", () => {
  const f = fixture();
  const p = player({ inventory: { ...CARRY, 1511: 1, 11337: 1 } });
  p.isRegistered = () => true;
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  run(f, 16);
  assert.equal(f.groundItems.length, 0);
  assert.deepEqual(f.spawned.map((n) => n.definition.id), [5566]);
});

test("peaceful spirit rewards use the 128-weight table and the 1-in-256 dragon helm roll", () => {
  assert.equal(T.PEACEFUL_SPIRIT_REWARD_WEIGHT, 128);
  assert.deepEqual(T.rollPeacefulReward(() => 0), { id: 11335, amount: 1 });

  const rolls = [0.5, 127 / 128, 0]; // miss the helm, select the table's last entry
  assert.deepEqual(T.rollPeacefulReward(() => rolls.shift() ?? 0), { id: 867, amount: 20 });
});

test("using magic logs on the site builds a magic pyre even with maple logs carried", () => {
  const f = fixture();
  const p = player({ inventory: { ...CARRY, 1513: 1, 1517: 1, 11338: 1 } });
  T.itemOnSite({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498), objectId: T.PYRE_SITE, itemId: 1513, handled: false });
  assert.equal(p.getInventory().getAmount(1513), 0);
  assert.equal(p.getInventory().getAmount(1517), 1);
  assert.equal(p.messages.at(-1), "You place the logs on the pyre.");
});

test("redwood logs build a pyre ship and redwood pyre logs do not (Wiki: Barbarian Training, Pyre ships)", () => {
  fixture();
  const p = player({ inventory: { ...CARRY, 19669: 1, 19672: 1, 11338: 1 } });
  T.itemOnSite({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498), objectId: T.PYRE_SITE, itemId: 19672, handled: false });
  assert.equal(p.getInventory().getAmount(19672), 1);
  T.itemOnSite({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498), objectId: T.PYRE_SITE, itemId: 19669, handled: false });
  assert.equal(p.getInventory().getAmount(19669), 0);
  assert.equal(p.getInventory().getAmount(19672), 1);
  assert.equal(p.messages.at(-1), "You place the logs on the pyre.");
});

// Exercise the visible world state, rather than only the diary event.
test("the station runs the recorded sequence and empties for the next player; the site is never replaced", () => {
  const f = fixture();
  const p = player({ inventory: { ...CARRY, 1513: 1, 11338: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  const shown = [[0, f.objects.at(-1).getId()]];
  for (let tick = 1; tick <= 27; tick++) {
    const before = f.objects.length;
    run(f, 1);
    if (f.objects.length > before) shown.push([tick, f.objects.at(-1).getId()]);
  }
  assert.deepEqual(shown, [[0, T.CARVED_LOG], ...T.PYRE_TIMELINE]);
  assert.ok(f.objects.every((o) => o.getId() !== T.PYRE_SITE && `${o.getLocation().getX()},${o.getLocation().getY()}` === STATION_TILE));
  assert.equal(T.pyres.size, 0);
  const next = player({ inventory: { ...CARRY, 1513: 1, 11338: 1 } });
  T.construct({ player: next, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  assert.equal(next.getInventory().getAmount(1513), 0);
});

test("a station in use refuses a second ship; logout releases it and old timelines cannot touch a new pyre", () => {
  const f = fixture();
  const p = player({ inventory: { ...CARRY, 1513: 1, 11338: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  const busy = player({ inventory: { ...CARRY, 1513: 1, 11338: 1 } });
  T.construct({ player: busy, object: objectAt(T.PYRE_SITE, 2503, 3499) });
  assert.equal(busy.messages.at(-1), "There is already a pyre here.");
  assert.equal(busy.getInventory().getAmount(1513), 1);
  run(f, 14);
  f.disconnect(p);
  assert.equal(T.pyres.size, 0);
  assert.equal(f.objects.at(-1).getId(), T.BOAT_STATION);
  const old = f.tasks.at(-1);
  const next = player({ inventory: { ...CARRY, 1513: 1, 11338: 1 } });
  T.construct({ player: next, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  old.execute();
  assert.equal(f.objects.at(-1).getId(), T.CARVED_LOG);
  assert.equal([...T.pyres.values()][0].player, next);
  f.disconnect(next);
  assert.equal(f.objects.at(-1).getId(), T.BOAT_STATION);
});

// Wiki (Template:Table/Pyre ships): achey tree (11, 10/40), camphor (76, 61.2/245), ironwood (90, 80/320) and rosewood
// (97, 105/420) logs build pyre ships too; the table stopped at redwood.
test("achey, camphor, ironwood and rosewood logs build pyre ships at the Wiki's levels and Crafting XP", () => {
  for (const [logs, level, craftXp] of [[2862, 11, 10], [32904, 76, 61.2], [32907, 90, 80], [32910, 97, 105]]) {
    fixture();
    const p = player({ inventory: { ...CARRY, 11338: 1, [logs]: 1 }, levels: { CRAFTING: level, FIREMAKING: level } });
    const xp = [];
    const skills = p.getSkillManager();
    p.getSkillManager = () => ({ ...skills, addExperiences: (skill, amount) => xp.push([skill, amount]) });
    T.itemOnSite({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498), objectId: T.PYRE_SITE, itemId: logs });
    assert.equal(p.messages.at(-1), "You place the logs on the pyre.", String(logs));
    assert.equal(p.getInventory().getAmount(logs), 0);
    assert.deepEqual(xp, [["CRAFTING", craftXp]]);

    fixture();
    const low = player({ inventory: { ...CARRY, 11338: 1, [logs]: 1 }, levels: { CRAFTING: level - 1 } });
    T.itemOnSite({ player: low, object: objectAt(T.PYRE_SITE, 2503, 3498), objectId: T.PYRE_SITE, itemId: logs });
    assert.equal(low.messages.at(-1), `You need a Crafting level of at least ${level} to build that pyre.`);
  }
});

test("chewed bones store 3x burial charges after firemaking training, mangled bones do not", () => {
  const f = fixture({ trained: true });
  const p = player({ inventory: { ...CARRY, 1513: 1, 11338: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  run(f);
  assert.equal(p.getAttribute(T.BURIAL_CHARGES), 5);

  const mangled = player({ inventory: { ...CARRY, 1511: 1, 11337: 1 } });
  mangled.isRegistered = () => true;
  T.construct({ player: mangled, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  run(f);
  assert.equal(mangled.getAttribute(T.BURIAL_CHARGES), undefined);

  p.setAttribute(T.BURIAL_CHARGES, T.MAX_BURIAL_CHARGES);
  const bonus = { player: p, scale: 1 };
  T.burialBonus(bonus);
  assert.equal(bonus.scale, 3);
  assert.equal(p.getAttribute(T.BURIAL_CHARGES), T.MAX_BURIAL_CHARGES - 1);
  assert.equal(p.messages.at(-1), "You gain extra prayer experience as the ancestral barbarian spirits watch over you.");
});

test("later pyre stages do not animate a departed builder or replace a newer animation", () => {
  for (const interrupt of ["walk", "action", "disconnect", "death"]) {
    const f = fixture();
    const p = player({ inventory: { ...CARRY, 1511: 1, 11338: 1 } });
    const site = objectAt(T.PYRE_SITE, 2503, 3498);
    T.construct({ player: p, object: site });
    assert.deepEqual(p.animations, [[6744, 0]]);
    if (interrupt === "walk") site.isWithinInteractionDistance = () => false;
    if (interrupt === "action") p.performAnimation({ id: 830, delay: 0 });
    if (interrupt === "disconnect") f.disconnect(p);
    if (interrupt === "death") p.getHitpoints = () => 0;
    const before = p.animations.slice();
    run(f);
    assert.deepEqual(p.animations, before, interrupt);
    assert.equal(T.pyres.size, 0);
  }
});

test("a boost on the dragon full helm widens its pre-roll (drops:chance \"Chewed bones\")", () => {
  const draws = (first) => { let n = 0; return () => (n++ === 0 ? first : 0); };
  assert.notEqual(T.rollPeacefulReward(draws(2 / 256)).id, 11335);
  assert.equal(T.rollPeacefulReward(draws(2 / 256), 5).id, 11335);
});
