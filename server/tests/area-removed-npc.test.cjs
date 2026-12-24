// Run after `yarn build`: node --test tests/area-removed-npc.test.cjs
//
// An area lists the NPCs that entered it. One removed from the world (not by dying, which leaves the area
// first) stayed listed until another NPC with its index came in. Real NPCs, the real world list.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { Area } = require("../dist/game/model/areas/Area");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { Boundary } = require("../dist/game/model/Boundary");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");

const MAN = 3106;
const left = [];
class TestArea extends Area {
  postLeave(who) { left.push(who); }
}
/** A shared area around Lumbridge that notes who left it. */
const area = new TestArea([new Boundary(3200, 3240, 3200, 3240, 0)]);
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  AreaManager.areas.push(area);
});

function manIn(t) {
  const npc = NPC.create(MAN, new Location(3222, 3218, 0));
  assert.equal(World.getNpcs().add(npc), true);
  t.after(() => World.getNpcs().remove(npc));
  AreaManager.process(npc);
  assert.ok(area.hasMember(npc), "it entered the area");
  return npc;
}

test("an NPC removed from the world is off its area's list, without a leave", (t) => {
  const [removed, stays] = [manIn(t), manIn(t)];
  PluginManager.removeNpc(removed);
  assert.deepEqual(area.getNpcs(), [stays]);
  assert.deepEqual(left, [], "removal is no leave: that can end a fight");
});

test("a plugin's own onRemove doesn't keep its NPC on the list", (t) => {
  const npc = manIn(t);
  npc.onRemove = () => {};
  PluginManager.removeNpc(npc);
  assert.deepEqual(area.getNpcs(), []);
});

test("an NPC that took a removed one's index stays listed", (t) => {
  World.getNpcs().releaseHeldSlots(); // those of the tests before
  const first = manIn(t);
  PluginManager.removeNpc(first);
  World.getNpcs().releaseHeldSlots();
  const second = manIn(t);
  assert.equal(second.getIndex(), first.getIndex(), "the same index");
  AreaManager.forgetNpc(first);
  assert.deepEqual(area.getNpcs(), [second]);
});
