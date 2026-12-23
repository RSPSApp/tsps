// Run after `npx tsc --build`: node --test tests/saved-instance-tiles.test.cjs
//
// A player saved on a tile of a copied map that is gone (the copy closed with the logout, or the server stopped) is on a tile with no
// map. Login puts such a player at the home tile once every plugin's own login has had its say. That goes for
// a tile in somebody else's copy too. A player a plugin put into a copy, the real map, a boat deck and the tiles around the
// copies' range are left alone. Real TemplatedInstanceArea.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

// Accounts and DisplayNames write to these paths; keep them off the real data, before dist is required.
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "saved-instance-"));
process.env.TSPS_ACCOUNTS_FILE = path.join(fixture, "accounts.json");
process.env.TSPS_DISPLAY_NAMES_FILE = path.join(fixture, "display-names.json");
const { test, before, after } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { GameConstants } = require("../dist/game/GameConstants");
const { Accounts } = require("../dist/game/entity/impl/player/Accounts");
const { DisplayNames } = require("../dist/game/entity/impl/player/DisplayNames");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const net = require("../dist/net/NetworkBuilder");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { TemplatedInstanceArea, inInstanceRange, sendHomeIfStranded } = require("../dist/game/model/areas/impl/TemplatedInstanceArea");

before(() => {
  CachePipeline.initialize();
  RegionManager.init();
});

test("the copies' range is the places copies are made in, held or not", () => {
  const area = new TemplatedInstanceArea(2, 2);
  try {
    const at = area.tile(0, 3, 3);
    assert.ok(at.getX() >= 8192, "in the copies' range");
    assert.equal(inInstanceRange(at.getX(), at.getY()), true);
  } finally { area.destroy(); }
  assert.equal(inInstanceRange(8192, 1600), true, "the first tile of the range");
});

test("the real map, boat decks, houses and the edges of the range are outside it", () => {
  for (const [x, y] of [[3222, 3218], [3089, 3524], [2130, 5645], [4000, 5000], [8191, 1700], [8192, 1599], [9536 + 8, 1700], [9600, 9600], [9700, 9700], [20000, 20000], [0, 0], [-5, -5]]) {
    assert.equal(inInstanceRange(x, y), false, `${x},${y}`);
  }
});
// The real login path (NetworkBuilder), with a save whose tile is chosen by the test.
const REVISION = 435;
const saves = new Map();
let nextId = 0;
const joined = new Map();
const persistence = {
  load: (name) => saves.get(Accounts.key(name)) ?? null,
  exists: (name) => saves.has(Accounts.key(name)),
  save: () => {}, saveOffline: () => {}, flush: async () => {},
  updateOffline: async () => false,
  checkPassword: async (password, save) => save.getPasswordHashWithSalt() === `hash:${password}`,
  encryptPassword: async (password) => `hash:${password}`,
};
function stubChannel() {
  return { sent: [], kind: "test", remoteAddress: "203.0.113.9", isOpen: () => true, send(p) { this.sent.push(Buffer.from(p)); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
}
/** A player logs in saved at `tile`; returns where they stand once the login has run. */
async function loginSavedAt(tile) {
  const name = `Saved${nextId++}`;
  saves.set(Accounts.key(name), {
    attributes: {}, getPasswordHashWithSalt: () => "hash:pw", getDisplayName: () => name,
    applyToPlayer(player) { player.setLocation(new Location(tile[0], tile[1], tile[2])); },
  });
  const channel = stubChannel();
  const connection = new net.ClientConnection(channel);
  connection.inject([{ type: "login", username: name, password: "pw", revision: REVISION, flags: 0 }]);
  await connection.idle();
  connection.inject([{ type: "handshake", clientType: 0, capabilities: 0 }]);
  await connection.idle();
  net.ClientConnection.pendingNames.clear();
  const player = joined.get(name.toLowerCase());
  assert.ok(player, "logged in");
  const at = player.getLocation();
  return { player, at: [at.getX(), at.getY(), at.getZ()] };
}
before(() => {
  CachePipeline.getActive = () => ({ revision: REVISION });
  GameConstants.PLAYER_PERSISTENCE = persistence;
  Accounts.reset(); DisplayNames.reset();
  PM.createApi("zz-saved-instance-capture").onPlayerLogin(({ player }) => joined.set(player.getUsername().toLowerCase(), player));
});
after(() => { fs.rmSync(fixture, { recursive: true, force: true }); });

test("login: a saved tile of a gone copy starts at the home tile", async () => {
  const home = GameConstants.DEFAULT_LOCATION;
  const { at } = await loginSavedAt([8274, 1613, 0]);
  assert.deepEqual(at, [home.getX(), home.getY(), home.getZ()]);
});

test("login: a plugin's own login that puts the player back goes first and is left alone", async () => {
  const api = PM.createApi("zz-saved-instance");
  api.onPlayerLogin(({ player }) => { if (player.getLocation().getX() === 8290) player.moveTo(new Location(2130, 5645, 0)); });
  const { at } = await loginSavedAt([8290, 1613, 0]);
  assert.deepEqual(at, [2130, 5645, 0]);
});

test("login: the real map stays where it was saved", async () => {
  assert.deepEqual((await loginSavedAt([3200, 3200, 0])).at, [3200, 3200, 0]);
});

test("login: a saved tile in somebody else's copy starts at the home tile", async () => {
  // After a restart new copies take the first free place, so another player's copy is soon on the saved place.
  const home = GameConstants.DEFAULT_LOCATION;
  const area = new TemplatedInstanceArea(1, 1);
  try {
    const held = area.tile(0, 1, 1);
    const { player, at } = await loginSavedAt([held.getX(), held.getY(), 0]);
    assert.deepEqual(at, [home.getX(), home.getY(), home.getZ()]);
    assert.ok(player.getPrivateArea() == null);
  } finally { area.destroy(); }
});

test("login: a player a plugin's login put into a copy stays there", async () => {
  const area = new TemplatedInstanceArea(1, 1);
  const held = area.tile(0, 1, 1);
  const api = PM.createApi("zz-saved-instance-into-copy");
  let live = true;
  api.onPlayerLogin(({ player }) => {
    if (live && player.getLocation().getX() === held.getX() && player.getLocation().getY() === held.getY()) area.add(player);
  });
  try {
    const { player, at } = await loginSavedAt([held.getX(), held.getY(), 0]);
    assert.ok(player.getPrivateArea() === area);
    assert.deepEqual(at, [held.getX(), held.getY(), 0]);
  } finally { live = false; area.destroy(); }
});

test("the bot host's login path: the same check after emitPlayerLogin", async () => {
  const home = GameConstants.DEFAULT_LOCATION;
  const { player } = await loginSavedAt([3200, 3200, 0]);
  const area = new TemplatedInstanceArea(1, 1);
  try {
    const held = area.tile(0, 1, 1);
    player.setLocation(new Location(held.getX(), held.getY(), 0));
    PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [home.getX(), home.getY()], "in no area on a copy's tile");
    player.setLocation(new Location(held.getX(), held.getY(), 0));
    area.add(player);
    PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [held.getX(), held.getY()], "in an area");
    sendHomeIfStranded(player);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [held.getX(), held.getY()], "the function leaves them too");
  } finally { area.destroy(); }
});
