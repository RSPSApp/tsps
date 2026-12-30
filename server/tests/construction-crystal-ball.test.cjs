// Run after `yarn build`: node --test tests/construction-crystal-ball.test.cjs
//
// The study crystal ball: choosing an element for an ordinary staff makes it feel a way
// with synth 2230, whether it changes or already is that element (rsprox 2794, rev 229:
// air staff choosing Air feels light and stays air at t974; choosing Water feels damp and
// becomes water at t2753; water->earth heavy at t2842; earth->fire hot at t2861).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Core = require("../plugins/skills/construction/Core.Construction");

let core, C, handler, prompt, House, realHouseFor;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  C = core.CacheDefinitions;
  Core.init({
    core,
    sendMultiChatboxPrompt: (_player, title, ...options) => { prompt = { title, options }; },
    emitCustomEvent: () => {},
  });
  // Loaded only now: the construction files read CacheDefinitions from Core at load time.
  House = require("../plugins/skills/construction/House.Construction");
  const Study = require("../plugins/skills/construction/Study.Construction");
  realHouseFor = House.houseFor;
  Study.attachStudy({
    onObjectInteraction: () => {},
    onItemOnObject: (fn) => { handler = fn; },
  });
  House.houseFor = () => ({ getFurnitureAt: () => ({ buildableKey: "CRYSTAL_BALL" }) });
});
after(() => { if (House) House.houseFor = realHouseFor; });

function fakePlayer(staffId) {
  const messages = [], sounds = [], boxes = [];
  const staff = { id: staffId, getId() { return this.id; }, setId(id) { this.id = id; }, getAmount: () => 1 };
  const items = [staff];
  const player = {
    messages, sounds, boxes, staff,
    getInventory: () => ({
      contains: (id) => items.some((item) => item.getId() === id),
      getAmount: (id) => items.filter((item) => item.getId() === id).length,
      getItems: () => items,
      deleteNumber: (id, n) => { const i = items.findIndex((item) => item.getId() === id); if (i >= 0) items.splice(i, Math.min(n, 1)); },
      adds: (id) => items.push({ id, getId: () => id, getAmount: () => 1 }),
      refreshItems: () => {},
    }),
    sendMessage: (message) => messages.push(message),
    getPacketSender: () => ({ sendSound: (id, loops, delay) => sounds.push([id, loops, delay]) }),
    getDialogueManager: () => ({
      startDialogues: (chain) => boxes.push(...[...chain.getDialogues().values()].map((d) => d.text)),
    }),
  };
  return player;
}

function useStaff(player, itemId) {
  prompt = null;
  handler({
    player, itemId, item: player.staff, objectId: 13659,
    location: { x: 2021, y: 5738, z: 2 }, object: { getType: () => 10 },
  });
  assert.ok(prompt, "the element prompt opens");
  assert.equal(prompt.title, "Select an element");
}

function choose(element) {
  const options = prompt.options;
  const at = options.indexOf(element);
  assert.ok(at >= 0, `prompt offers ${element}: ${options}`);
  options[at + 1]();
}

test("changing an air staff to water feels damp with synth 2230 (rsprox 2794 t2753)", () => {
  const air = C.getObjId("staff_of_air"), water = C.getObjId("staff_of_water");
  const player = fakePlayer(air);
  useStaff(player, air);
  choose("Water");
  assert.deepEqual(player.messages, ["The staff feels very damp for a moment."]);
  assert.deepEqual(player.sounds, [[2230, 1, 0]]);
  assert.equal(player.staff.getId(), water, "the staff became water");
});

test("choosing the staff's own element feels light and changes nothing (rsprox 2794 t974)", () => {
  const air = C.getObjId("staff_of_air");
  const player = fakePlayer(air);
  useStaff(player, air);
  choose("Air");
  assert.deepEqual(player.messages, ["The staff feels very light for a moment."]);
  assert.deepEqual(player.sounds, [[2230, 1, 0]]);
  assert.equal(player.staff.getId(), air, "the staff stayed air");
});

test("a battlestaff on the crystal ball still gets the tier refusal box", () => {
  const battlestaff = C.getObjId("air_battlestaff");
  const player = fakePlayer(battlestaff);
  prompt = null;
  handler({
    player, itemId: battlestaff, item: player.staff, objectId: 13659,
    location: { x: 2021, y: 5738, z: 2 }, object: { getType: () => 10 },
  });
  assert.equal(prompt, null, "no element prompt opens");
  assert.deepEqual(player.messages, []);
  assert.deepEqual(player.boxes, ["That crystal ball can only change ordinary staffs."]);
  assert.deepEqual(player.sounds, []);
});
