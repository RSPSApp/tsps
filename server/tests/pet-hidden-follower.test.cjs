// Wiki (Pet, "Hidden follower"; updates of 16 and 23 September 2026): real pets, areas and follow processing.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Hidden = require("../plugins/npcs/pets/Hidden.Pets");

const HOME = [3245, 3210, 0];
let core, next = 1700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(HOME[0], HOME[1]);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("hidpet" + next); p.setRegistered(true);
  p.setLocation(new core.Location(...HOME)); p.needsPlacement = false;
  const said = [], send = p.sendMessage.bind(p);
  p.sendMessage = (text) => { said.push(text); return send(text); };
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    for (const n of [...core.World.getNpcs()]) if (n?.getOwner?.() === p) core.World.getNpcs().remove(n);
  });
  return { p, c, said };
}
const itemOf = (name) => core.ItemIdentifiers[name];
async function dropPet(f, id) {
  f.p.getInventory().add(new core.Item(id), true);
  await f.c.dispatch([{ type: "inventory_action", itemId: id, slot: f.p.getInventory().getSlotForItemId(id), widgetId: 149 << 16, option: "Drop", optionIndex: 5 }]);
  f.c.processTurnPackets();
  for (let i = 0; i < 3; i++) { core.TaskManager.processWalkTo(f.p.getIndex()); core.TaskManager.process(); }
  return f.p.getAttribute("pets:current");
}
async function follower(f, id = itemOf("OLMLET")) {
  const n = await dropPet(f, id);
  assert.ok(n?.isRegistered());
  n.setNeedsPlacement(false);
  return n;
}
function go(f, n, at, ticks = 3) {
  f.p.moveTo(new core.Location(...at));
  for (let i = 0; i < ticks; i++) { AreaManager.process(f.p); f.p.setNeedsPlacement(false); n?.process(); n?.setNeedsPlacement(false); }
}
const near = (f, n) => Math.max(Math.abs(f.p.getLocation().getX() - n.getLocation().getX()), Math.abs(f.p.getLocation().getY() - n.getLocation().getY())) <= 2;
const hiddenLines = (f) => f.said.filter((line) => line === Hidden.HIDDEN_LINE).length;

const PLACES = {
  "Brimhaven Agility Arena": [2805, 9590, 3],
  "Castle Wars waiting room": [2381, 9489, 0],
  "Coral Nurseries": [3290, 8860, 1],
  "Fossil Island underwater": [3732, 10281, 1],
  "Fishing Trawler deck": [2665, 3170, 1],
  "Pest Control lander": [2661, 2640, 0],
  "Sorceress's Garden": [2911, 5470, 0],
  "a seasonal garden": [2890, 5470, 0],
  "Soul Wars waiting area": [2195, 2842, 0],
  "Trouble Brewing waiting room": [3820, 3016, 0],
};

for (const [name, at] of Object.entries(PLACES)) {
  test(`${name}: the pet is hidden once, keeps its owner and is beside them again after`, async (t) => {
    const f = actor(t), n = await follower(f);
    go(f, n, at);
    assert.equal(n.isVisible(), false);
    assert.equal(hiddenLines(f), 1);
    assert.equal(f.p.getAttribute("pets:current") === n, true);
    go(f, n, HOME, 5);
    assert.equal(n.isVisible(), true);
    assert.ok(near(f, n), `left at ${n.getLocation()}`);
  });
}

// These put anyone who has not joined out again, so their areas are asked instead.
test("the Castle Wars arena, the Rogues' Den maze and the Trouble Brewing arena hide followers", () => {
  for (const at of [[2400, 3104, 0], [3050, 4997, 1], [3800, 2970, 0]]) {
    assert.equal(AreaManager.get(new core.Location(...at))?.hidesFollowers(), true, String(at));
  }
});

test("Nomad's camp beside the waiting area shows the pet", async (t) => {
  const f = actor(t), n = await follower(f);
  go(f, n, [2206, 2858, 0]);
  assert.equal(n.isVisible(), true);
  assert.equal(hiddenLines(f), 0);
});

test("the ground beside Trouble Brewing's waiting rooms shows the pet", async (t) => {
  const f = actor(t), n = await follower(f);
  for (const at of [[3802, 3013, 0], [3824, 3013, 0]]) {
    go(f, n, at);
    assert.equal(n.isVisible(), true, String(at));
  }
  assert.equal(hiddenLines(f), 0);
});

test("a sea pet stays in sight under water, and Chaos Elemental Jr. alone on the trawler", async (t) => {
  const f = actor(t), n = await follower(f, itemOf("PET_CHAOS_ELEMENTAL"));
  go(f, n, PLACES["Coral Nurseries"]);
  assert.equal(n.isVisible(), true);
  go(f, n, PLACES["Fishing Trawler deck"]);
  assert.equal(n.isVisible(), true);
  go(f, n, PLACES["Castle Wars waiting room"]);
  assert.equal(n.isVisible(), false);
});

test("dropping a pet there keeps it in the pack and says why", async (t) => {
  for (const [name, line] of [
    ["Brimhaven Agility Arena", "You can't have a follower here."],
    ["Coral Nurseries", "You can't have that follower here."],
    ["Sorceress's Garden", "Your pet stays in your pack, frightened by something."],
  ]) {
    const f = actor(t);
    go(f, null, PLACES[name]);
    assert.equal(await dropPet(f, itemOf("OLMLET")) == null, true, name);
    assert.ok(f.said.includes(line), `${name}: ${f.said}`);
    assert.equal(f.p.getInventory().getAmount(itemOf("OLMLET")), 1);
  }
});

test("an entrance that takes no followers turns a cat away and lets a one-off pet by", async (t) => {
  const api = { emitCustomEvent: (name, event) => PM.emitCustomEvent(name, event) };
  const f = actor(t), g = actor(t);
  assert.equal(Hidden.refuses(api, f.p), false);
  await follower(f);
  assert.equal(Hidden.refuses(api, f.p), false);
  await follower(g, itemOf("PET_CAT"));
  assert.equal(Hidden.refuses(api, g.p), true);
});
