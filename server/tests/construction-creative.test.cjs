// Run after `yarn build`: node --test tests/construction-creative.test.cjs
// ::creativehouse: house builds skip levels, tools and materials (and give no experience) while
// it's on; flatpacks at a workbench still cost their materials.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, House, Data;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  House = require("../plugins/skills/construction/House.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 9400;
function newbie(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const index = nextIndex++;
  p.setIndex(index); p.setUsername(`creative${index}`); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  t.mock.method(p, "sendMessage", () => {});
  return p; // Construction 1, empty inventory
}

const emptyHouse = { getFurnitureAtTarget: () => undefined };
const hotspot = { hotspotKey: "TEST", position: { x: 0, y: 0, plane: 1 } };
// A high-level piece with item materials and nails-free (the gilded altar: level 75, gold leaf and marble).
const piece = () => [...Data.BUILDABLE_BY_KEY.values()]
  .filter(b => b.level >= 70 && !b.secondaryLevels?.length && b.materials.some(m => m.itemId != null) && b.tool !== "watering-can")[0];

test("off: a level-1 player with nothing can't build a high-level piece", (t) => {
  const p = newbie(t);
  assert.equal(House.isCreative(p), false);
  assert.equal(typeof House.getBuildMaterials(p, emptyHouse, hotspot, piece()), "string");
});

test("on: the same build needs nothing, and the toggle turns it back off", (t) => {
  const p = newbie(t);
  p.setAttribute("construction:creative", true);
  assert.equal(House.isCreative(p), true);
  assert.equal(House.constructionLevel(p), 1);
  const materials = House.getBuildMaterials(p, emptyHouse, hotspot, piece());
  assert.ok(materials instanceof Map);
  assert.equal(materials.size, 0);
  p.setAttribute("construction:creative", false);
  assert.equal(typeof House.getBuildMaterials(p, emptyHouse, hotspot, piece()), "string");
});

test("on: flatpacks (no hotspot) still cost their materials", (t) => {
  const p = newbie(t);
  p.setAttribute("construction:creative", true);
  assert.match(House.getBuildMaterials(p, emptyHouse, null, piece()), /^You need Construction level/);
});

test("on: a hotspot build places the piece without taking items or giving experience", (t) => {
  const p = newbie(t);
  p.setAttribute("construction:creative", true);
  const placed = [];
  const events = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => { events.push(name); return emit(name, event); });
  const house = { getFurnitureAtTarget: () => undefined, setFurniture: (target, b) => placed.push(b.key) };
  const before = p.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
  House.completeFurniture(p, house, hotspot, piece(), new Map());
  assert.deepEqual(placed, [piece().key]);
  assert.equal(events.includes("construction:furniture-built"), false);
  assert.equal(p.getSkillManager().getExperience(core.Skill.CONSTRUCTION), before);
});

test("creative does not let a level-1 player make level-99 workbench flatpacks", (t) => {
  const p = newbie(t);
  p.setAttribute("construction:creative", true);
  const buildable = Data.BUILDABLE_BY_KEY.get("MAGICAL_CAPE_RACK");
  const messages = [];
  t.mock.method(p, "sendMessage", (message) => messages.push(message));
  const house = {};
  t.mock.method(House, "houseFor", () => house);
  const before = p.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
  require("../plugins/skills/construction/Workbench.Construction")._test.makeFlatpack(p, { house, limit: 99 }, buildable);
  assert.deepEqual(messages, ["You need Construction level 99 to build that."]);
  assert.equal(p.getSkillManager().getExperience(core.Skill.CONSTRUCTION), before);
});
