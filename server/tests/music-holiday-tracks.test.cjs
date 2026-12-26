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


let listeners = {};
let active = new Set();
let completed = new Set();
let unlocked = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const api = {
    core,

    onCustomEvent: (name, handler) => { listeners[name] = handler; },
    emitCustomEvent: (name, payload) => {
      if (name === "events:status") payload.active = active.has(payload.key);
      if (name === "events:completed") payload.completed = completed.has(payload.completion);
      if (name === "music:unlock-track") unlocked.push(payload);
    },
  };
  Holiday.attachHolidayUnlocks(api);
});

const player = { name: "p" };
const nameOf = (trackId) => core.Music.trackNames()[trackId];

test("the cache's holiday tracks split into Easter, Halloween and Christmas", () => {
  const easter = Holiday.tracksFor(1), halloween = Holiday.tracksFor(2), christmas = Holiday.tracksFor(3);
  assert.equal(easter.length, 4);
  assert.equal(halloween.length, 6);
  assert.equal(christmas.length, 10);
  assert.equal(easter.length + halloween.length + christmas.length, 20);
});

test("the unlocked ids are the music track ids the Music plugin knows", () => {
  assert.deepEqual(Holiday.tracksFor(1).map(nameOf).sort(), [
    "Bunny's Sugar Rush", "Easter Jig", "Funny Bunnies", "Sunny Side Up",
  ]);
  assert.deepEqual(Holiday.tracksFor(2).map(nameOf).sort(), [
    "Dies Irae", "Eve's Epinette", "Grimly Fiendish", "High Spirits", "Nox Irae", "Sea Minor Shanty",
  ]);
  assert.deepEqual(Holiday.tracksFor(3).map(nameOf).sort(), [
    "A Festive Party", "All the Trimmings", "Diango's Little Helpers", "Dot's Yuletide", "Jungle Bells",
    "Jungle Island Xmas", "Land of Snow", "Scrubfoot's Descent", "Sea Shanty Xmas", "Winter Funfair",
  ]);
  for (const type of [1, 2, 3]) for (const trackId of Holiday.tracksFor(type)) {
    assert.equal(typeof nameOf(trackId), "string", `${trackId} is a music track id, not a DB row id`);
  }
});

test("logging in inside an active window alone unlocks nothing", () => {
  unlocked = [];
  active = new Set(["christmas-2025"]);
  completed = new Set();
  Holiday.onLogin({ player });
  assert.equal(unlocked.length, 0);
});

test("completing Christmas unlocks the previous years' tracks, not the current track", () => {
  unlocked = [];
  active = new Set(["christmas-2025"]);
  completed = new Set(["christmas-2025"]);
  Holiday.onLogin({ player });
  assert.equal(unlocked.length, Holiday.tracksFor(3).length - 1);
  assert.ok(!unlocked.some((event) => nameOf(event.trackId) === "All the Trimmings"),
    "the current track is left to the Blue Moon Inn's music area");
  assert.ok(unlocked.every((event) => event.player === player && event.silent === true));
});

test("a recorded completion unlocks that holiday's previous tracks for its player", () => {
  unlocked = [];
  listeners["events:completion-recorded"]({ player, completion: "easter-2026" });
  assert.equal(unlocked.length, Holiday.tracksFor(1).length);
  assert.ok(unlocked.every((event) => event.player === player && event.silent === false));
  unlocked = [];
  listeners["events:completion-recorded"]({ player, completion: "halloween-2024" });
  assert.equal(unlocked.length, Holiday.tracksFor(2).length);
});

test("an unknown completion or an event window opening unlocks nothing", () => {
  unlocked = [];
  listeners["events:completion-recorded"]({ player, completion: "christmas-2024" });
  assert.equal(unlocked.length, 0);
  assert.equal(listeners["events:active"], undefined, "the module no longer listens for window openings");
});
