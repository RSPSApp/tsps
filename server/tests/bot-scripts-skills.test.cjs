// The skilling scripts ported from the Living World package (agility, thieving, hunter, farming, Mahogany Homes):
// their choices, and the agility script's lap order, against a fake SDK (each played live over the agent MCP).
// Run: node --test tests/bot-scripts-skills.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Agility = require("../plugins/bot-scripts/scripts/AgilityScript.plugin.js");
const Thieving = require("../plugins/bot-scripts/scripts/ThievingScript.plugin.js");
const Hunter = require("../plugins/bot-scripts/scripts/HunterScript.plugin.js");
const Farming = require("../plugins/bot-scripts/scripts/FarmingScript.plugin.js");
const Mahogany = require("../plugins/bot-scripts/scripts/MahoganyHomesScript.plugin.js");

const COURSES = [
  { key: "gnome", name: "Gnome", level: 1, obstacles: [{ index: 1, objects: [10] }, { index: 2, objects: [20] }, { index: 3, objects: [30, 31] }] },
  { key: "draynor", name: "Draynor", level: 10, obstacles: [] },
  { key: "wilderness", name: "Wilderness", level: 52, obstacles: [] },
];

test("agility: the best course its level allows, never the Wilderness one", () => {
  const S = { agilityCourses: () => COURSES };
  assert.equal(Agility.chooseCourse(S, "best", 9).key, "gnome");
  assert.equal(Agility.chooseCourse(S, "best", 60).key, "draynor");
  assert.equal(Agility.chooseCourse(S, "gnome", 60).key, "gnome");
});

test("agility: it clicks the obstacle after the last crossed, and counts a lap at the last", async () => {
  let lap = null;
  const clicked = [];
  const locs = [{ id: 10, x: 1, y: 1, z: 0, options: ["Walk-across"] }, { id: 20, x: 2, y: 2, z: 0, options: ["Climb-over"] }, { id: 31, x: 3, y: 3, z: 0, options: ["Squeeze-through"] }];
  const sdk = {
    server: { self: () => "me", agilityCourses: () => COURSES, maxLevel: () => 5, agilityLap: () => lap, nearestIndexedObject: () => null },
    getPlayer: () => ({ x: 0, y: 0, z: 0, hitpoints: 10, maxHitpoints: 10 }),
    getNearbyLocs: () => locs,
    findGroundItem: () => null,
    async waitForCondition(predicate) { if (!predicate()) throw new Error("timeout"); },
  };
  const actions = {
    async interactLoc(loc) {
      clicked.push(loc.id);
      const index = { 10: 1, 20: 2, 31: 3 }[loc.id];
      lap = index === 3 ? null : { course: "gnome", index };
    },
  };
  const state = {};
  await Agility.script.run({ sdk, actions, params: { course: "gnome", laps: 2 }, log() {}, state });
  assert.deepEqual(clicked, [10, 20, 31, 10, 20, 31]);
  assert.equal(state.laps, 2);
});

test("thieving: the best person its level allows", () => {
  assert.equal(Thieving.chooseTarget(1, "best"), "Man");
  assert.equal(Thieving.chooseTarget(45, "best"), "Guard");
  assert.equal(Thieving.chooseTarget(99, "Farmer"), "Farmer");
});

test("hunter: the best creature its level allows, and the trap limit", () => {
  assert.equal(Hunter.chooseCreature(1, "best").name, "Crimson swift");
  assert.equal(Hunter.chooseCreature(70, "best").name, "Carnivorous chinchompa");
  assert.equal(Hunter.chooseCreature(70, "tropical wagtail").trap, "Bird snare");
  assert.deepEqual([1, 39, 40, 80, 99].map(Hunter.trapLimit), [2, 2, 3, 5, 5]);
});

test("farming: a patch's next step from what it offers", () => {
  const allotment = Farming.patchFor("Potato seed");
  assert.equal(allotment.seeds, 3);
  assert.equal(Farming.patchFor("Ranarr seed").seeds, 1);
  assert.equal(Farming.nextStep({ name: "Allotment", options: ["Rake", "Inspect", "Guide"] }, allotment.name), "Rake");
  assert.equal(Farming.nextStep({ name: "Allotment", options: ["Inspect", "Guide"] }, allotment.name), "plant");
  assert.equal(Farming.nextStep({ name: "Potato seed", options: ["Inspect", "Guide"] }, allotment.name), null);
  assert.equal(Farming.nextStep({ name: "Potatoes", options: ["Harvest", "Inspect", "Guide"] }, allotment.name), "Harvest");
  assert.equal(Farming.nextStep({ name: "Dead potatoes", options: ["Clear", "Inspect", "Guide"] }, allotment.name), "Clear");
});

test("mahogany homes: the tier its level allows, and the materials a contract takes as far as the bag holds", () => {
  assert.equal(Mahogany.chooseTier(1, "best"), 0);
  assert.equal(Mahogany.chooseTier(55, "best"), 2);
  assert.equal(Mahogany.chooseTier(99, "Novice"), 1);
  const todo = [
    { work: "remove", material: null, amount: 0 },
    { work: "build", material: "Plank", amount: 4 },
    { work: "repair", material: "Steel bar", amount: 1 },
    { work: "build", material: "Plank", amount: 30 },
  ];
  assert.deepEqual(Mahogany.materialsFor(todo, 25), { Plank: 4, "Steel bar": 1 });
});

test("sailing: the helm heading to a wreck, and the nearest wreck its level allows", () => {
  const Sailing = require("../plugins/bot-scripts/scripts/SailingScript.plugin.js");
  const at = { x: 100, y: 100, z: 0 };
  // Angle 0 is south, 512 west, 1024 north, 1536 east: headings 0, 4, 8, 12.
  assert.equal(Sailing.headingTo(at, { x: 100, y: 90 }), 0);
  assert.equal(Sailing.headingTo(at, { x: 90, y: 100 }), 4);
  assert.equal(Sailing.headingTo(at, { x: 100, y: 110 }), 8);
  assert.equal(Sailing.headingTo(at, { x: 110, y: 100 }), 12);
  const wrecks = [
    { x: 105, y: 100, z: 0, level: 53 },
    { x: 130, y: 100, z: 0, level: 15 },
    { x: 400, y: 100, z: 0, level: 15 },
  ];
  assert.equal(Sailing.nearestWreck(wrecks, at, 15, 150).x, 130);
  assert.equal(Sailing.nearestWreck(wrecks, at, 60, 150).x, 105);
  assert.equal(Sailing.nearestWreck(wrecks, at, 15, 20), null);
});

test("nex teammate: the phase's protection prayer, and the called mage before Nex", () => {
  const Nex = require("../plugins/bot-scripts/scripts/NexTeammateScript.plugin.js");
  assert.equal(Nex.protectionFor("shadow"), "Protect from Missiles");
  assert.equal(Nex.protectionFor("smoke"), "Protect from Magic");
  assert.equal(Nex.protectionFor(null), "Protect from Magic");
  assert.equal(Nex.targetFor({ phase: "blood", mage: "Cruor" }), "Cruor");
  assert.equal(Nex.targetFor({ phase: "blood", mage: null }), "Nex");
});
