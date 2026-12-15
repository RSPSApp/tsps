// Run after `yarn build`: node --test tests/sea-charting-port-sarim.test.cjs
// The two Port Sarim charting tasks through the real object listener: it hands hooks the option in
// lower case, so a title-case comparison never matched and neither task charted (bug report).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

let core;
let common;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  common = require("../plugins/skills/sailing/charting/Common.Charting");
});

let nextIndex = 1600;
function player(t) {
  const p = new Player(null);
  p.setIndex(nextIndex++);
  p.setUsername(`SarimChart${p.getIndex()}`);
  p.setAttribute("bot-skip-persistence", true);
  p.setRegistered(true);
  p.getSession = () => ({ sendClientPacket() { return true; }, write() { return true; }, getChannel() { return null; } });
  p.setHitpoints(99);
  p.getSkillManager().setMaxLevel(core.Skill.SAILING, 99);
  p.getSkillManager().setCurrentLevel(core.Skill.SAILING, 99);
  p.messages = [];
  t.mock.method(p, "sendMessage", (message) => p.messages.push(message));
  t.after(() => {
    p.setRegistered(false);
  });
  return p;
}

/** The map's own loc, at the spawn origin the production reach check compares with the task tile. */
function loc(id, x, y) {
  const object = core.MapObjects.get(id, new core.Location(x, y, 0), null);
  assert.ok(object, `loc ${id} is not spawned at ${x},${y}`);
  return object;
}

/** A real client click: the listener resolves the option and runs any walk the click needs. */
function click(p, object, option, at) {
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.setNeedsPlacement(false);
  new ObjectActionPacketListener().executeAction(p, object.getId(), object.getLocation().getX(), object.getLocation().getY(), 0, option);
  for (let i = 0; i < 12; i++) {
    core.TaskManager.processWalkTo(p.getIndex());
    p.getMovementQueue().process();
    core.TaskManager.process();
  }
}

function charted(p, key) {
  return common.isCharted(p, common.spotByKey(key));
}

test("Inspecting the Port Sarim notice board completes its task and still opens the board", (t) => {
  const p = player(t);
  const board = loc(60287, 3030, 3197);
  click(p, board, "Inspect", [3031, 3198]);
  assert.equal(charted(p, "generic_board_port_sarim"), true, p.messages.join("\n"));
  assert.ok(p.messages.includes("Charting complete: <col=0090bc>Look at the port task board in Port Sarim.</col>"), p.messages.join("\n"));
  assert.equal(p.getInterfaceId(), 941, "the notice board itself still opens");
});

test("Sort-salvage at the Port Sarim salvaging station completes its task and still sorts", (t) => {
  const p = player(t);
  const station = loc(60462, 3029, 3205);
  p.getInventory().add(new core.Item(32847, 1)); // small salvage
  click(p, station, "Sort-salvage", [3029, 3204]);
  assert.equal(charted(p, "generic_salvage_station_port_sarim"), true, p.messages.join("\n"));
  assert.ok(p.messages.includes("Charting complete: <col=0090bc>Interact with the salvaging station in Port Sarim.</col>"), p.messages.join("\n"));
  assert.ok(p.messages.includes("You begin sorting through your salvage..."), p.messages.join("\n"));
  assert.equal(p.getInventory().getAmount(32847), 0, "the station still sorts the salvage");
});
