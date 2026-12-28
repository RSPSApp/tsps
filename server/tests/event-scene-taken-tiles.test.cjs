// Run after `yarn build`: node --test tests/event-scene-taken-tiles.test.cjs
// What a player has put down on a tile of an event's scene: a fire burns out for it; a cannon and a trap stay, and the
// scene goes down around them and fills their tile in once they are gone. The real skills, with every plugin loaded.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { setWindow } = require("./helpers/event-window.cjs");
const Firemaking = require("../plugins/skills/firemaking/Logs.Firemaking");
const Cannon = require("../plugins/items/dwarfcannon/Common.DwarfCannon");
const CannonSetup = require("../plugins/items/dwarfcannon/Setup.DwarfCannon");
const CannonDecay = require("../plugins/items/dwarfcannon/Decay.DwarfCannon");
const { H } = require("../plugins/skills/hunter/Context.Hunter");
const Traps = require("../plugins/skills/hunter/Traps.Hunter");
const KEYS = require("../plugins/world/data/events.json").map(({ key }) => key);

let core, I, index = 9300;
/** Event key -> the tiles where its scene places scenery, and how many objects it places. */
const scenes = new Map();
const set = (event, on) => setWindow(PM, event, on);
const isOpen = (event) => core.CacheDefinitions.getDefinitionArchiveBundles().some(({ id }) => id === event);
const ticks = (count) => { for (let tick = 0; tick < count; tick++) core.TaskManager.process(); };
const shared = () => core.World.getObjects().filter((object) => !object.getPrivateArea() && !object.getOwner());

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
  for (const event of KEYS) set(event, false);
  ticks(12); // the world's own first objects
  for (const event of KEYS) {
    const before = new Set(shared());
    set(event, true);
    const placed = shared().filter((object) => !before.has(object));
    // By tile and shape: another event's archive moves the ids along.
    scenes.set(event, { keys: new Set(placed.map((object) => slotOf(object))), tiles: placed.filter((object) => object.getType() === 10).map((object) => object.getLocation().clone()) });
    set(event, false);
  }
});
after(() => PM.emitServerShutdown({}));

const slotAndId = (object) => `${object.getId()} ${slotOf(object)} ${object.getFace()}`;
function slotOf(object) { return `${object.getLocation()} ${object.getType()}`; }
/** The tiles and shapes of the event's scene where nothing stands yet, besides `without`. */
function missing(event, without = null) {
  const standing = new Set(shared().filter((object) => object !== without).map(slotOf));
  return [...scenes.get(event).keys].filter((slot) => !standing.has(slot));
}
function actor(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername("scene" + p.getIndex());
  p.setAttribute("bot-skip-persistence", true);
  p.setRegistered(true);
  p.setLocation(at.clone());
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.HUNTER, 99, false).setCurrentLevels(core.Skill.HUNTER, 99, false);
  p.setAttribute("quest.eagles_peak.stage", 40);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}
const ashesAt = (at) => core.World.getItems().filter((item) => item.getItem().getId() === I.ASHES && item.getPosition().equals(at) && !item.isPendingRemoval()).length;

for (const event of KEYS) {
  test(`${event}: a fire on a tile of the scene burns out for it, however often it is lit again`, (t) => {
    t.after(() => { set(event, false); ticks(12); });
    const at = scenes.get(event).tiles.find((tile) => Firemaking.canLightFireAt(actor(t, tile), tile, null));
    assert.ok(at, "control: a fire can be lit on one of its tiles");
    const player = actor(t, at);
    const light = () => { if (Firemaking.canLightFireAt(player, at, null)) return Firemaking.spawnFire(player, at, { itemId: I.LOGS }); return null; };
    const fire = light();
    ticks(1);
    set(event, true);
    assert.ok(isOpen(event), "it opens at once");
    for (let tick = 0; tick < 25; tick++) { light(); ticks(1); }
    assert.ok(!shared().includes(fire));
    assert.deepEqual(missing(event), [], "every object of the scene stands");
    assert.equal(ashesAt(at), 1, "and the fire left its ashes");
  });
}

/** The first event with a tile where `use(tile)` gives something. */
function onAnyTile(use) {
  for (const event of KEYS) for (const tile of scenes.get(event).tiles) {
    const used = use(tile);
    if (used) return { event, tile, used };
  }
  return assert.fail("no tile of a scene takes it");
}

test("a cannon on a tile of the scene keeps it, whole, and the scene fills the tile in once it is picked up", (t) => {
  const [kind, { parts }] = Object.entries(Cannon.KINDS)[0];
  const { event, tile, used: player } = onAnyTile((at) => {
    const p = actor(t, at.transform(1, 1));
    for (const part of parts) p.getInventory().addItem(new core.Item(part, 1));
    return CannonSetup.refusal(p, kind) ? null : p;
  });
  t.after(() => { set(event, false); ticks(12); });
  CannonSetup.setUp({ player, itemId: parts[0] });
  ticks(6); // the base and what follows it so far: the setup goes on under the event
  const cannon = Cannon.cannonOf(player);
  assert.ok(cannon?.object?.getLocation().equals(tile), "control: it stands on the scene's tile");
  set(event, true);
  assert.ok(isOpen(event));
  ticks(25);
  assert.equal(cannon.stage, 4, "the setup went on");
  assert.ok(shared().includes(cannon.object));
  assert.deepEqual(missing(event, cannon.object), [`${tile} 10`], "the rest of the scene stands");
  CannonDecay.pickUp({ player, object: cannon.object });
  for (const part of parts) assert.equal(player.getInventory().getAmount(part), 1, "every part is back");
  ticks(11);
  assert.deepEqual(missing(event), []);
});

test("a trap on a tile of the scene keeps it, and the scene fills the tile in once it is dismantled", (t) => {
  const { event, tile, used: { player, trap } } = onAnyTile((at) => {
    const p = actor(t, at);
    p.getInventory().addItem(new core.Item(I.BOX_TRAP, 1));
    Traps.lay(p, "box", p.getLocation());
    ticks(8);
    const laid = [...H.traps].find((entry) => entry.player === p);
    return laid ? { player: p, trap: laid } : null;
  });
  t.after(() => { set(event, false); ticks(12); });
  assert.ok(trap.objects[0].getLocation().equals(tile), "control: it stands on the scene's tile");
  set(event, true);
  assert.ok(isOpen(event));
  const search = t.mock.method(core.RegionManager, "canMove");
  ticks(11);
  assert.equal(search.mock.callCount(), 0, "nobody's surroundings are searched while the tile is held");
  search.mock.restore();
  assert.ok(H.traps.has(trap) && shared().includes(trap.objects[0]), "the trap still stands");
  assert.deepEqual(missing(event, trap.objects[0]), [`${tile} 10`], "the rest of the scene stands");
  Traps.dismantle({ player, object: trap.objects[0] });
  ticks(8);
  assert.ok(!H.traps.has(trap));
  assert.equal(player.getInventory().getAmount(I.BOX_TRAP), 1, "the trap is back");
  ticks(11);
  assert.deepEqual(missing(event), []);
});

test("a map object whose tile is held when its event closes isn't put into the next event's map", (t) => {
  const [first, next] = ["christmas-2025", "christmas-2026"];
  t.after(() => { set(first, false); set(next, false); ticks(12); });
  const at = new core.Location(3220, 3401, 1); // a rug that Christmas 2025 clears, in a square that Christmas 2026 changes
  const there = () => (core.MapObjects.mapObjects.get(core.MapObjects.getHash(3220, 3401, 1)) ?? []).map(slotAndId).sort();
  core.RegionManager.loadMapFiles(3220, 3401, false);
  const native = there();
  set(next, true);
  const snowy = there();
  set(next, false);
  set(first, true);
  assert.notDeepEqual(there(), native, "control: Christmas 2025 clears it");
  const held = new core.GameObject(core.ObjectIdentifiers.CRATE, at.clone(), 22, 0, null);
  core.ObjectManager.register(held, true);
  set(first, false);
  assert.ok(shared().includes(held));
  set(next, true);
  core.ObjectManager.deregister(held, true);
  ticks(11);
  assert.deepEqual(there(), snowy);
  set(next, false);
  assert.deepEqual(there(), native);
});
