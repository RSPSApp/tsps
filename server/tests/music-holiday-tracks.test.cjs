// Run after `yarn build`: node --test tests/music-holiday-tracks.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const Holiday = require("../plugins/world/HolidayUnlocks.Music");

let login = null;
let listeners = {};
let active = new Set();
let unlocked = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const api = {
    core,
    onPlayerLogin: (handler) => { login = handler; },
    onCustomEvent: (name, handler) => { listeners[name] = handler; },
    emitCustomEvent: (name, payload) => {
      if (name === "events:status") payload.active = active.has(payload.key);
      if (name === "music:unlock-track") unlocked.push(payload);
    },
  };
  Holiday.attachHolidayUnlocks(api);
});

const player = { name: "p" };

test("the cache's holiday tracks split into Easter, Halloween and Christmas", () => {
  const easter = Holiday.tracksFor(1), halloween = Holiday.tracksFor(2), christmas = Holiday.tracksFor(3);
  assert.equal(easter.length, 4);
  assert.equal(halloween.length, 6);
  assert.equal(christmas.length, 10);
  assert.equal(easter.length + halloween.length + christmas.length, 20);
});

test("logging in during an active Christmas window unlocks its tracks", () => {
  unlocked = [];
  active = new Set(["christmas-2025"]);
  login({ player });
  assert.equal(unlocked.length, Holiday.tracksFor(3).length);
  assert.ok(unlocked.every((event) => event.player === player && Holiday.tracksFor(3).includes(event.trackId)));
});

test("an event opening unlocks its tracks for online players", () => {
  unlocked = [];
  const original = core.World.getPlayers;
  core.World.getPlayers = () => [player];
  try {
    listeners["events:active"]({ key: "easter-2026", active: true });
  } finally {
    core.World.getPlayers = original;
  }
  assert.equal(unlocked.length, Holiday.tracksFor(1).length);
});
