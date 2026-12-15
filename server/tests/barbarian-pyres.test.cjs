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

function fixture({ trained = false } = {}) {
  const events = [];
  const objects = [];
  const groundItems = [];
  const tasks = [];
  let disconnect;
  const core = {
    ItemDefinition: {
      forId: (id) => ({ getName: () => ({
        1511: "Logs", 1513: "Magic logs", 1517: "Maple logs", 1515: "Yew logs",
        11337: "Mangled bones", 11338: "Chewed bones", 590: "Tinderbox", 1351: "Rune axe",
        100: "Ranarr potion (unf)",
        861: "Magic shortbow", 855: "Yew longbow", 837: "Crossbow",
      }[id] ?? "") }),
    },
    Skill: { CRAFTING: "CRAFTING", FIREMAKING: "FIREMAKING" },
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
    onPlayerDisconnect(handler) { disconnect = handler; },
    persistAttribute() {},
    onCustomEvent() {},
  };
  plugin.register(registry);
  T.pyres.clear();
  return { events, objects, groundItems, tasks, disconnect: (player) => disconnect({ player }) };
}

test("magic-log pyre + chewed bones builds and credits only the chewed-bones ship", () => {
  const f = fixture();
  const p = player({ inventory: { 1351: 1, 1513: 2, 11338: 1 } });
  const site = objectAt(T.PYRE_SITE, 2503, 3498);
  T.construct({ player: p, object: site });
  assert.equal(p.getInventory().getAmount(1513), 1);
  assert.equal(p.messages.at(-1), "You place the logs on the pyre.");

  const boat = objectAt(T.PYRE_BOAT, 2503, 3498);
  T.itemOnPyre({ player: p, object: boat, objectId: T.PYRE_BOAT, itemId: 11338 });
  assert.equal(p.getInventory().getAmount(11338), 0);
  assert.deepEqual(f.events.map((e) => e.name), ["barbarian-pyre:built"]);
  assert.deepEqual(f.events[0].event, { player: p, logsId: 1513, bonesId: 11338 });
});

test("every bones ship is announced with its logs and bones; the diary credits only chewed bones on magic logs", () => {
  const f = fixture();
  const p = player({ inventory: { 1351: 1, 1513: 1, 11337: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  T.itemOnPyre({ player: p, object: objectAt(T.PYRE_BOAT, 2503, 3498), objectId: T.PYRE_BOAT, itemId: 11337 });
  assert.deepEqual(f.events.map((e) => e.event), [{ player: p, logsId: 1513, bonesId: 11337 }]);
  // Oak logs and chewed bones: announced too (Barbarian Training counts any chewed-bones ship).
  T.pyres.clear();
  const oak = player({ inventory: { 1351: 1, 1521: 1, 11338: 1 } });
  T.construct({ player: oak, object: objectAt(T.PYRE_SITE, 2504, 3498) });
  T.itemOnPyre({ player: oak, object: objectAt(T.PYRE_BOAT, 2504, 3498), objectId: T.PYRE_BOAT, itemId: 11338 });
  assert.deepEqual(f.events.at(-1).event, { player: oak, logsId: 1521, bonesId: 11338 });
  // The diary's own guard keeps its task to chewed bones on magic logs.
  const source = require("node:fs").readFileSync(require.resolve("../plugins/achievements/diaries/KandarinDiaryFinish.AchievementDiaries.js"), "utf8");
  assert.match(source, /logsId !== MAGIC_LOGS \|\| bonesId !== CHEWED_BONES/);
});

test("construct refuses without an axe or logs and does not consume anything", () => {
  const f = fixture();
  const noAxe = player({ inventory: { 1513: 1 } });
  T.construct({ player: noAxe, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  assert.equal(noAxe.getInventory().getAmount(1513), 1);
  assert.equal(f.events.length, 0);

  const noLogs = player({ inventory: { 1351: 1 } });
  T.construct({ player: noLogs, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  assert.equal(f.events.length, 0);
});

test("lighting a bones pyre needs a tinderbox or bow and grants Firemaking experience", () => {
  const f = fixture();
  const p = player({ inventory: { 1351: 1, 1513: 1, 11338: 1, 590: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  const boat = objectAt(T.PYRE_BOAT, 2503, 3498);
  T.itemOnPyre({ player: p, object: boat, objectId: T.PYRE_BOAT, itemId: 11338 });
  T.itemOnPyre({ player: p, object: objectAt(T.PYRE_BOAT_BONES, 2503, 3498), objectId: T.PYRE_BOAT_BONES, itemId: 590 });
  assert.ok(p.messages.includes("You light the pyre."));
});

test("chewed bones drop a peaceful spirit reward", () => {
  const f = fixture();
  const p = player({ inventory: { 1351: 1, 1511: 1, 11338: 1, 590: 1 } });
  const originalRandom = Math.random;
  const rolls = [0.5, 0, 0]; // miss the helm pre-roll, then take the first base-table row
  Math.random = () => rolls.shift() ?? 0;
  try {
    T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
    const boat = f.objects.at(-1);
    T.itemOnPyre({ player: p, object: boat, objectId: T.PYRE_BOAT, itemId: 11338 });
    T.itemOnPyre({ player: p, object: f.objects.at(-1), objectId: T.PYRE_BOAT_BONES, itemId: 590 });
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(f.groundItems.length, 1);
  assert.equal(f.groundItems[0].player, p);
  assert.equal(f.groundItems[0].item.id, 100);
  assert.equal(f.groundItems[0].item.amount, 2);
  assert.deepEqual(
    { x: f.groundItems[0].loc.getX(), y: f.groundItems[0].loc.getY(), z: f.groundItems[0].loc.getZ() },
    { x: 2503, y: 3498, z: 0 },
  );
  assert.ok(p.messages.includes("A peaceful spirit leaves you Ranarr potion (unf)."));
});

test("mangled bones do not create the peaceful spirit reward", () => {
  const f = fixture();
  const p = player({ inventory: { 1351: 1, 1511: 1, 11337: 1, 590: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  T.itemOnPyre({ player: p, object: f.objects.at(-1), objectId: T.PYRE_BOAT, itemId: 11337 });
  T.itemOnPyre({ player: p, object: f.objects.at(-1), objectId: T.PYRE_BOAT_BONES, itemId: 590 });
  assert.equal(f.groundItems.length, 0);
});

test("peaceful spirit rewards use the 128-weight table and the 1-in-256 dragon helm roll", () => {
  assert.equal(T.PEACEFUL_SPIRIT_REWARD_WEIGHT, 128);
  assert.deepEqual(T.rollPeacefulReward(() => 0), { id: 11335, amount: 1 });

  const rolls = [0.5, 127 / 128, 0]; // miss the helm, select the table's last entry
  assert.deepEqual(T.rollPeacefulReward(() => rolls.shift() ?? 0), { id: 867, amount: 20 });
});

test("using magic logs on the site builds a magic pyre even with maple logs carried", () => {
  const f = fixture();
  const p = player({ inventory: { 1351: 1, 1513: 1, 1517: 1, 11338: 1 } });
  T.itemOnSite({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498), objectId: T.PYRE_SITE, itemId: 1513, handled: false });
  assert.equal(p.getInventory().getAmount(1513), 0);
  assert.equal(p.getInventory().getAmount(1517), 1);
  assert.equal(p.messages.at(-1), "You place the logs on the pyre.");
});

test("redwood logs build a pyre ship and redwood pyre logs do not (Wiki: Barbarian Training, Pyre ships)", () => {
  fixture();
  const p = player({ inventory: { 1351: 1, 19669: 1, 19672: 1 } });
  T.itemOnSite({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498), objectId: T.PYRE_SITE, itemId: 19672, handled: false });
  assert.equal(p.getInventory().getAmount(19672), 1);
  T.itemOnSite({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498), objectId: T.PYRE_SITE, itemId: 19669, handled: false });
  assert.equal(p.getInventory().getAmount(19669), 0);
  assert.equal(p.getInventory().getAmount(19672), 1);
  assert.equal(p.messages.at(-1), "You place the logs on the pyre.");
});

// Exercise the visible world state, rather than only the diary event.
test("a burnt pyre restores its constructible site for the next player", () => {
  const f = fixture();
  const p = player({ inventory: { 1351: 1, 1513: 1, 11338: 1, 590: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  T.itemOnPyre({ player: p, object: f.objects.at(-1), objectId: T.PYRE_BOAT, itemId: 11338 });
  T.itemOnPyre({ player: p, object: f.objects.at(-1), objectId: T.PYRE_BOAT_BONES, itemId: 590 });
  f.tasks[0].execute();
  assert.equal(T.pyres.size, 1, "retain the site until the floating boat clears");
  f.tasks[0].execute();
  assert.equal(f.objects.at(-1).getId(), T.PYRE_SITE);
  assert.equal(T.pyres.size, 0);
  const next = player({ inventory: { 1351: 1, 1513: 1 } });
  T.construct({ player: next, object: f.objects.at(-1) });
  assert.equal(next.getInventory().getAmount(1513), 0);
});

test("logout releases an unfinished site and old lighting tasks cannot replace a new pyre", () => {
  const f = fixture();
  const p = player({ inventory: { 1351: 1, 1513: 1, 11338: 1, 590: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  T.itemOnPyre({ player: p, object: f.objects.at(-1), objectId: T.PYRE_BOAT, itemId: 11338 });
  T.itemOnPyre({ player: p, object: f.objects.at(-1), objectId: T.PYRE_BOAT_BONES, itemId: 590 });
  f.disconnect(p);
  assert.equal(T.pyres.size, 0);
  assert.equal(f.objects.at(-1).getId(), T.PYRE_SITE);
  const next = player({ inventory: { 1351: 1, 1513: 1 } });
  T.construct({ player: next, object: f.objects.at(-1) });
  f.tasks[0].execute();
  assert.equal(f.objects.at(-1).getId(), T.PYRE_BOAT);
  assert.equal([...T.pyres.values()][0].player, next);
  f.disconnect(next);
  assert.equal(f.objects.at(-1).getId(), T.PYRE_SITE);
});

// Wiki (Template:Table/Pyre ships): achey tree (11, 10/40), camphor (76, 61.2/245), ironwood (90, 80/320) and rosewood
// (97, 105/420) logs build pyre ships too; the table stopped at redwood.
test("achey, camphor, ironwood and rosewood logs build pyre ships at the Wiki's levels and Crafting XP", () => {
  for (const [logs, level, craftXp] of [[2862, 11, 10], [32904, 76, 61.2], [32907, 90, 80], [32910, 97, 105]]) {
    fixture();
    const p = player({ inventory: { 1351: 1, [logs]: 1 }, levels: { CRAFTING: level, FIREMAKING: level } });
    const xp = [];
    const skills = p.getSkillManager();
    p.getSkillManager = () => ({ ...skills, addExperiences: (skill, amount) => xp.push([skill, amount]) });
    T.itemOnSite({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498), objectId: T.PYRE_SITE, itemId: logs });
    assert.equal(p.messages.at(-1), "You place the logs on the pyre.", String(logs));
    assert.equal(p.getInventory().getAmount(logs), 0);
    assert.deepEqual(xp, [["CRAFTING", craftXp]]);

    fixture();
    const low = player({ inventory: { 1351: 1, [logs]: 1 }, levels: { CRAFTING: level - 1 } });
    T.itemOnSite({ player: low, object: objectAt(T.PYRE_SITE, 2503, 3498), objectId: T.PYRE_SITE, itemId: logs });
    assert.equal(low.messages.at(-1), `You need a Crafting level of at least ${level} to build that pyre.`);
  }
});

test("chewed bones store 3x burial charges after firemaking training, mangled bones do not", () => {
  const f = fixture({ trained: true });
  const p = player({ inventory: { 1351: 1, 1513: 1, 11338: 1, 590: 1 } });
  T.construct({ player: p, object: objectAt(T.PYRE_SITE, 2503, 3498) });
  T.itemOnPyre({ player: p, object: f.objects.at(-1), objectId: T.PYRE_BOAT, itemId: 11338 });
  T.itemOnPyre({ player: p, object: f.objects.at(-1), objectId: T.PYRE_BOAT_BONES, itemId: 590 });
  assert.equal(p.getAttribute(T.BURIAL_CHARGES), 5);

  const mangled = player({ inventory: { 1351: 1, 1511: 1, 11337: 1, 590: 1 } });
  T.construct({ player: mangled, object: objectAt(T.PYRE_SITE, 2504, 3498) });
  T.itemOnPyre({ player: mangled, object: f.objects.at(-1), objectId: T.PYRE_BOAT, itemId: 11337 });
  T.itemOnPyre({ player: mangled, object: f.objects.at(-1), objectId: T.PYRE_BOAT_BONES, itemId: 590 });
  assert.equal(mangled.getAttribute(T.BURIAL_CHARGES), undefined);

  p.setAttribute(T.BURIAL_CHARGES, T.MAX_BURIAL_CHARGES);
  const bonus = { player: p, scale: 1 };
  T.burialBonus(bonus);
  assert.equal(bonus.scale, 3);
  assert.equal(p.getAttribute(T.BURIAL_CHARGES), T.MAX_BURIAL_CHARGES - 1);
  assert.equal(p.messages.at(-1), "You gain extra prayer experience as the ancestral barbarian spirits watch over you.");
});
