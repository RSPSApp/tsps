// Run after `yarn build`: node --test tests/agent-mcp-hidden-objects.test.cjs
//
// A map loc hidden from one player (ObjectManager.hideMapObjectFor or suppressShared, as quests do) is gone from their
// client, but the agent MCP's scene listed it to them as if it still stood there.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { scene } = require("../plugins/agent/mcp/WorldLists.AgentMcp");
const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");
const registerWorldTools = require("../plugins/agent/mcp/World.AgentMcp");

let core;
let next = 2450;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

function playerAtLumbridge() {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("hidden" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  return player;
}

const same = (a) => (b) => a.id === b.id && a.x === b.x && a.y === b.y && a.z === b.z && a.type === b.type;
const listed = (player, object) => scene(core, player, 15).objects.some(same(object));

/** A map loc with a menu in the player's scene, and where it stands. */
function mapObject(player) {
  const object = scene(core, player, 15).objects.find((candidate) => candidate.options.length);
  assert.ok(object, "no map loc to hide");
  return { ...object, at: new core.Location(object.x, object.y, object.z) };
}

test("a map loc hidden from a player is left out of their scene alone, until shown again", () => {
  const player = playerAtLumbridge();
  const other = playerAtLumbridge();
  const object = mapObject(player);

  assert.ok(core.ObjectManager.hideMapObjectFor(player, object.id, object.at));
  assert.equal(listed(player, object), false);
  assert.equal(listed(other, object), true);

  core.ObjectManager.showMapObjectFor(player, object.id, object.at);
  assert.equal(listed(player, object), true);
});

test("a click on a map loc hidden from the player finds nothing, until shown again", () => {
  const player = playerAtLumbridge();
  const other = playerAtLumbridge();
  const object = mapObject(player);
  const found = (who) => core.MapObjects.getPrivateArea(who, object.id, object.at.clone()) !== null;

  assert.equal(found(player), true);
  assert.ok(core.ObjectManager.hideMapObjectFor(player, object.id, object.at));
  assert.equal(found(player), false);
  assert.equal(found(other), true);

  core.ObjectManager.showMapObjectFor(player, object.id, object.at);
  assert.equal(found(player), true);
});

test("a suppressed shared loc is left out of the player's scene while it is suppressed", () => {
  const player = playerAtLumbridge();
  const object = mapObject(player);
  const standing = core.MapObjects.get(object.id, object.at.clone(), null);

  core.ObjectManager.suppressShared(player, standing, true);
  assert.equal(listed(player, object), false);

  core.ObjectManager.suppressShared(player, standing, false);
  assert.equal(listed(player, object), true);
});

test("an owner's object on the same tile stays when the map loc is hidden", () => {
  const player = playerAtLumbridge();
  const object = mapObject(player);
  const owned = new core.GameObject(object.id, object.at.clone(), object.type, 0, null).setOwner(player);
  core.MapObjects.add(owned);
  try {
    assert.ok(core.ObjectManager.hideMapObjectFor(player, object.id, object.at));
    assert.equal(listed(player, object), true);
  } finally {
    core.MapObjects.remove(owned);
  }
});

function gateRoute() {
  const player = playerAtLumbridge();
  player.setLocation(new core.Location(3009, 3849, 0)); // inside the pen round the King Black Dragon's ladder
  const ctx = createContext(core, { registerTool() {} });
  let route;
  ctx.find = () => player;
  ctx.tool = (name, _description, _schema, handler) => { if (name === "plan_route") route = handler; };
  registerWorldTools(ctx);
  const plan = () => route({ player: player.getUsername(), x: 3004, y: 3849, exact: true });
  core.RegionManager.getClipping(3008, 3849, 0, null);
  const leaves = [3849, 3850].map((y) =>
    core.MapObjects.mapObjects.get(core.MapObjects.getHash(3008, y, 0)).find((object) => object.getType() === 0));
  return { player, plan, leaves };
}

test("plan_route has no door where one is hidden from the player", () => {
  const { player, plan, leaves } = gateRoute();
  const doors = (planned) => planned.waypoints.filter((point) => point.door).length;

  const shut = plan();
  assert.equal(shut.result, "planned");
  assert.ok(doors(shut) > 0, "the way out is the gate");
  for (const leaf of leaves) {
    assert.ok(core.ObjectManager.hideMapObjectFor(player, leaf.getId(), leaf.getLocation()));
  }
  const open = plan();
  assert.equal(open.result, "planned");
  assert.equal(doors(open), 0, "no gate for them");
});

for (const mode of ["hide", "suppress", "replace"]) {
  test(`plan_route offers only the gate leaves in the owner's scene (${mode})`, (t) => {
    const { player, plan, leaves } = gateRoute();
    for (const leaf of leaves) {
      const at = leaf.getLocation();
      if (mode === "hide") assert.ok(core.ObjectManager.hideMapObjectFor(player, leaf.getId(), at));
      if (mode === "suppress") core.ObjectManager.suppressShared(player, leaf, true);
      // Exchange the two gate IDs without hiding either shared leaf.
      const id = mode === "replace" ? leaves.find((other) => other !== leaf).getId() : leaf.getId();
      if (mode === "replace") assert.notEqual(id, leaf.getId());
      const owned = new core.GameObject(id, at.clone(), leaf.getType(), leaf.getFace(), null).setOwner(player);
      core.MapObjects.add(owned);
      t.after(() => core.MapObjects.remove(owned));
    }
    const visible = scene(core, player, 15).objects.filter((o) => o.x === 3008 && [3849, 3850].includes(o.y) && o.type === 0);
    assert.equal(visible.length, 2);
    const route = plan();
    assert.equal(route.result, "planned");
    const candidates = route.waypoints.flatMap((point) => point.doors ?? []);
    assert.ok(candidates.length > 0);
    for (const door of candidates) {
      assert.equal(door.id, visible.find((o) => o.x === door.x && o.y === door.y)?.id);
    }
  });
}

test("a personal gate replacement invalidates a queued click only on the replaced leaf", (t) => {
  const { player, leaves: [leaf, other] } = gateRoute();
  const at = leaf.getLocation();
  const lookup = (who, id) => core.MapObjects.getPrivateArea(who, id, at.clone());
  const standing = () => core.MapObjects.stillStands(player, leaf.getId(), at.clone(), leaf, true);
  const add = (id, type) => {
    const object = new core.GameObject(id, at.clone(), type, leaf.getFace(), null).setOwner(player);
    core.MapObjects.add(object);
    t.after(() => core.MapObjects.remove(object));
    return object;
  };

  assert.ok(standing());
  const decoration = add(other.getId(), 22);
  assert.ok(standing(), "a different shape leaves the gate alone");
  core.MapObjects.remove(decoration);
  const copy = add(leaf.getId(), leaf.getType());
  assert.ok(lookup(player, leaf.getId()) === copy);
  assert.ok(standing(), "an identical copy still answers the click");
  core.MapObjects.remove(copy);

  const replacement = add(other.getId(), leaf.getType());
  assert.ok(lookup(player, other.getId()) === replacement);
  assert.equal(standing(), false, "the old click cannot fire on arrival");
  assert.ok(lookup(player, leaf.getId()) === null);
  assert.ok(lookup(playerAtLumbridge(), leaf.getId()) === leaf);
  core.MapObjects.remove(replacement);
  assert.ok(standing(), "removing the replacement exposes the shared leaf again");
});
