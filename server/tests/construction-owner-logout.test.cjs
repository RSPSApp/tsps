// Run after `yarn build`: node --test tests/construction-owner-logout.test.cjs
//
// When the house owner logs out, each guest gets the message box "The house owner has logged out."
// and is taken out of the house (rsprox.com 5b9207d6c0634e9f9c5525b89a48e311 tick 1255, rev 242,
// world 330 normal; Wiki House party). Real engine: every plugin loaded, a real house instance,
// a guest visit, and Player.onLogout / the disconnect hook World uses.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const LOGOUT_LINE = "The house owner has logged out.";
const EXPELLED_LINE = "The house owner has expelled you.";

let core, House, Instance, Estate;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Estate = require("../plugins/skills/construction/Estate.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 7100;
function newPlayer(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`${name}${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const seen = { boxes: [], messages: [] };
  const sender = player.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => (text === "Click here to continue" || seen.boxes.push(text), sendString(text, uid));
  player.sendMessage = (message) => seen.messages.push(message);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  return { player, seen };
}

function tile(player) {
  const at = player.getLocation();
  return [at.getX(), at.getY(), at.getZ()];
}

function ownerAndGuest(t) {
  const owner = newPlayer(t, "pohowner");
  const save = Instance.createDefaultHouseSave();
  Object.assign(save, { owned: true, location: 1, style: 0, locked: false });
  owner.player.setAttribute("construction:house", save);
  owner.player.moveTo(new core.Location(2954, 3224, 0));
  owner.player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(owner.player, false), true);
  const house = House.houseFor(owner.player);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  const guest = newPlayer(t, "pohguest");
  guest.player.moveTo(new core.Location(2954, 3224, 0));
  guest.player.setNeedsPlacement(false);
  assert.equal(House.canVisitHouse(guest.player, house), true);
  House.visitHouse(guest.player, owner.player.getUsername(), 1);
  assert.equal(House.houseFor(guest.player), house);
  return { owner, guest, house, exit: tileFrom(Estate.houseExit(save)) };
}

function tileFrom(location) {
  return [location.getX(), location.getY(), location.getZ()];
}

function assertGuestKicked(guest, exit, house) {
  assert.equal(House.houseFor(guest.player), null, "the guest is out of the house");
  assert.equal(house.isDestroyed(), true, "the empty house is gone");
  assert.deepEqual(tile(guest.player), exit, "the guest lands at the house portal");
  assert.ok(guest.seen.boxes.includes(LOGOUT_LINE), `guest saw ${JSON.stringify(guest.seen.boxes)}`);
  assert.equal(guest.seen.boxes.filter((text) => text === LOGOUT_LINE).length, 1, "the logout box is shown once");
  assert.equal(guest.seen.messages.includes(EXPELLED_LINE), false, "logout is not the kick line");
}

test("owner logout takes guests out and shows the house-owner-logged-out box", (t) => {
  const { owner, guest, house, exit } = ownerAndGuest(t);
  owner.player.onLogout();
  assertGuestKicked(guest, exit, house);
});

test("owner disconnect then logout takes guests out and shows the box once", (t) => {
  const { owner, guest, house, exit } = ownerAndGuest(t);
  PM.emitPlayerDisconnect({ player: owner.player, username: owner.player.getUsername(), source: "disconnect" });
  owner.player.onLogout();
  assertGuestKicked(guest, exit, house);
});

test("owner walking out of the house leaves guests inside with no logout box", (t) => {
  const { owner, guest, house } = ownerAndGuest(t);
  const portal = house.furnitureObjects.find((drawn) => drawn.getId() === 4525);
  assert.ok(portal, "the garden draws the exit portal");
  const at = portal.getLocation();
  const event = { player: owner.player, object: portal, objectId: portal.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  assert.equal(PM.emitObjectInteraction(event), true);
  assert.equal(House.houseFor(owner.player), null);
  assert.equal(House.houseFor(guest.player), house, "Wiki: guests remain if the host leaves");
  assert.equal(guest.seen.boxes.includes(LOGOUT_LINE), false);
});

test("kicking a guest still uses the expelled line, not the logout box", (t) => {
  const { owner, guest, house } = ownerAndGuest(t);
  const event = { player: owner.player, target: guest.player, option: 7, handled: false };
  PM.emitCustomEvent("player:option-route", event);
  assert.equal(event.handled, true);
  assert.equal(House.houseFor(guest.player), null);
  assert.equal(House.houseFor(owner.player), house);
  assert.ok(guest.seen.messages.includes(EXPELLED_LINE));
  assert.equal(guest.seen.boxes.includes(LOGOUT_LINE), false);
});

