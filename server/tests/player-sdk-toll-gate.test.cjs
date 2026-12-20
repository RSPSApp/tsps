// Run: node --test tests/player-sdk-toll-gate.test.cjs
//
// A bot walking through the Al Kharid toll gate pays the toll: every door path of the player SDK (actions.walkTo's
// waypoint doors, planTravel's map doors, a transport row's click) takes the gate's option from Doors.passName, which
// puts "Pay-toll(10gp)" before "Open". The gate lists Open first, and its Open starts the Border Guard dialogue,
// which a walking bot answered by asking again, forever.
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Doors = require("../plugins/player-sdk/Doors.PlayerSdk");

const ROOT = path.resolve(__dirname, "..");
let core;
before(async () => {
  await CachePipeline.initialize(ROOT);
  core = PluginManager.getCoreApi();
});

test("the toll gate's options, as the cache lists them, pay rather than open", () => {
  // 44052/44053: the gate as a player before Prince Ali Rescue sees it (AlKharidGate.plugin.js).
  for (const id of [44052, 44053]) {
    const options = core.CacheDefinitions.getObject(id).actions.filter(Boolean);
    assert.deepEqual(options.slice(0, 2), ["Open", "Pay-toll(10gp)"], `gate ${id} lists Open first`);
    assert.equal(Doors.passName(options), "Pay-toll(10gp)");
  }
  // After the quest (44050/44051) the gate only opens.
  assert.equal(Doors.passName(core.CacheDefinitions.getObject(44050).actions), "Open");
});

test("passName: a toll first, then Open or Release, else nothing", () => {
  assert.equal(Doors.passName(["Open", "Pay-toll(10gp)"]), "Pay-toll(10gp)");
  assert.equal(Doors.passName(["Pay-toll(10gp)", "Open"]), "Pay-toll(10gp)");
  assert.equal(Doors.passName([null, "Close", "Release"]), "Release");
  assert.equal(Doors.passName(["Open", "Knock-at"]), "Open");
  assert.equal(Doors.passName(["Close"]), undefined);
  assert.equal(Doors.passName(undefined), undefined);
});

test("every door path of the SDK takes its option from passName", () => {
  // The waypoint doors (Sdk #doorsAt) and planTravel's map doors (Travel doorAt) chose the first of open|release|pay-toll,
  // which on the toll gate is Open; neither may choose on its own again.
  for (const file of ["Sdk.PlayerSdk.js", "Travel.PlayerSdk.js"]) {
    const source = fs.readFileSync(path.join(ROOT, "plugins/player-sdk", file), "utf8");
    assert.doesNotMatch(source, /pay-toll\\\(\\d\+gp\\\)\)\$/i, `${file} picks a door option itself`);
    assert.match(source, /Doors(\.PlayerSdk"\))?\.passName\(/, `${file} uses passName`);
  }
});
