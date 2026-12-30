// Run after `yarn build`: node --test tests/manhole-covers.test.cjs
// Varrock's manhole (3237, 3458): Open pulls the cover back with sound 54
// and swaps in the open manhole (881 -> 882); Close puts the cover back with
// its spam line and swaps the closed cover back in (rsprox-1625-rev226:
// Close click tick 43, "You place the cover back over the manhole." tick 44;
// Open spam and synth 54 as the open handler already plays). Real engine:
// every plugin loaded, a real player clicking the placed manhole.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3237, 3458);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const TILE = () => new core.Location(3237, 3458, 0);
const idsAtTile = () => core.MapObjects.getObjectsAt(TILE(), null).map((object) => object.getId());
const manholeAt = (id) => core.MapObjects.getObjectsAt(TILE(), null).find((object) => object.getId() === id);

function player(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.getSession().setPlayer?.(p);
  p.setUsername(name);
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => { core.TaskManager.cancelTasks(p); core.World.getPlayers().remove(p); });
  p.moveTo(new core.Location(3236, 3458, 0));
  p.setNeedsPlacement(false);
  const typed = [];
  const sounds = [];
  t.mock.method(p.getPacketSender(), "sendTypedMessage", (type, text) => { typed.push([type, text]); });
  t.mock.method(p.getPacketSender(), "sendSound", (id) => { sounds.push(id); });
  return { p, typed, sounds };
}

function click(who, object, clickType) {
  const at = object.getLocation();
  const event = { player: who.p, object, objectId: object.getId(), clickType, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event);
  return event;
}

const spam = (who) => who.typed.filter(([type]) => type === core.ChatType.SPAM).map(([, text]) => text);

test("closing Varrock's manhole puts the cover back with its spam line (rsprox-1625)", (t) => {
  const who = player(t, "manholeuser");
  const closed = manholeAt(881);
  assert.ok(closed, "the closed manhole is placed at (3237, 3458)");

  const openEvent = click(who, closed, 1);
  assert.equal(openEvent.handled, true, "Open is handled");
  assert.ok(spam(who).includes("You pull back the cover from over the manhole."), "the open spam line");
  assert.ok(who.sounds.includes(54), "sound 54 plays on Open");
  assert.ok(idsAtTile().includes(882), "the open manhole replaces the cover");
  assert.equal(idsAtTile().includes(881), false, "the closed cover is gone");

  who.typed.length = 0;
  const closeEvent = click(who, manholeAt(882), 2);
  assert.equal(closeEvent.handled, true, "Close is handled");
  assert.deepEqual(spam(who), ["You place the cover back over the manhole."], "the close spam line, as captured");
  assert.ok(idsAtTile().includes(881), "the closed cover is back");
  assert.equal(idsAtTile().includes(882), false, "the open manhole is gone");
});
