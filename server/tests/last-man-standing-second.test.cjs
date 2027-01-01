// Run after `yarn build`: node --test tests/last-man-standing-second.test.cjs
//
// A second reader's findings on the Last Man Standing lobby, each as the test that fails until it is fixed.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const Lms = require("../plugins/minigames/lms/Common.LastManStanding");
const Lobby = require("../plugins/minigames/lms/Lobby.LastManStanding");
const Match = require("../plugins/minigames/lms/Match.LastManStanding");
const { PluginManager } = require("../dist/plugins/PluginManager");

const OVERLAY = 333;
/** The Motherlode Mine's HUD: any overlay of another feature would do. */
const OTHER = 382;
const LUMBRIDGE = [3222, 3218, 0];
const FEE = 500000;

async function visitor(t, at) {
  const core = await boot();
  const s = await scenario(t, { at: LUMBRIDGE, skills: { attack: 99, strength: 99, defence: 99, hitpoints: 99, ranged: 99, magic: 99, prayer: 99, cooking: 99, woodcutting: 99, fishing: 99, mining: 99, smithing: 99, crafting: 99, fletching: 99, firemaking: 99, herblore: 99 } });
  s.player.setAttribute(Lms.ATTRIBUTES.tutorial, true);
  for (const dx of [-64, 0]) core.RegionManager.loadMapFiles(at[0] + dx, at[1]);
  s.sdk.client.read.getDialog(); // what the client is sent is followed from its first read
  s.player.moveTo(new core.Location(...at));
  await s.ticks(3);
  const slot = Lms.component("toplevel_osrs_stretch:overlay_hud");
  return Object.assign(s, {
    slot, hud: () => s.player.getPacketSender().getSubInterfaceAt(slot)?.groupId ?? null,
    async walk(x, y) { s.sdk.client.write.walk(x, y, false); await s.ticks(10); assert.deepEqual([s.player.getLocation().getX(), s.player.getLocation().getY()], [x, y], "walked there"); },
  });
}

test("the overlay stays down on the outdoor tile beside the building's south wall (3145,3632)", async (t) => {
  // Only 3145,3631, outside, leads to it, and the rats of the yard walk onto it (rsprox.net 428). No step leads from it into the building.
  const f = await visitor(t, [3145, 3629, 0]);
  const { RegionManager } = f.core;
  for (const [x, y] of [[3144, 3632], [3145, 3633], [3146, 3632]]) assert.equal(RegionManager.canMove(3145, 3632, x, y, 0, 1, 1, null), false, `shut towards ${x},${y}`);
  await f.walk(3145, 3632);
  assert.notEqual(f.hud(), OVERLAY);
});

test("leaving the building closes the lobby's own overlay only, not what another feature has opened in its place", async (t) => {
  const f = await visitor(t, [3141, 3635, 0]);
  assert.equal(f.hud(), OVERLAY);
  f.player.getPacketSender().sendSubInterface(f.slot, OTHER, 1);
  await f.ticks(2);
  assert.equal(f.hud(), OTHER);
  await f.walk(3141, 3629);
  assert.equal(f.hud(), OTHER);
});

test("High Stakes: a game that cannot start for want of a payer takes nobody's fee and nobody's free game", async (t) => {
  await boot();
  const config = { "LastManStanding:highStakes": true, "LastManStanding:minPlayers": 24 };
  const read = PluginManager.getPluginConfig.bind(PluginManager);
  t.mock.method(PluginManager, "getPluginConfig", (key, fallback) => (key in config ? config[key] : read(key, fallback)));
  const people = [];
  for (const x of [3141, 3142]) {
    const f = await visitor(t, [x, 3638, 2]);
    f.player.setAttribute(Lms.ATTRIBUTES.coffer, 4 * FEE);
    const barrier = f.sdk.client.read.getNearbyLocs().find((loc) => loc.id === Lms.locId("br_highstake_entrance"));
    f.sdk.client.write.interactLoc(barrier.x, barrier.y, barrier.id, 1);
    await f.ticks(4);
    assert.equal(Lobby.waitingMode(f.player)?.key, "highstakes", "waits");
    people.push(f);
  }
  const [payer, broke] = people;
  // No click was found that empties the coffer of a player who waits; the test does it.
  broke.player.setAttribute(Lms.ATTRIBUTES.coffer, 0);
  config["LastManStanding:minPlayers"] = 2;
  await payer.ticks(3);
  assert.equal(Lobby.waitingMode(payer.player)?.key, "highstakes", "no game started");
  assert.equal(payer.player.getAttribute(Lms.ATTRIBUTES.coffer), 4 * FEE);
  payer.player.setAttribute(Lms.ATTRIBUTES.freeHighStakes, true);
  await payer.ticks(1);
  assert.equal(payer.player.getAttribute(Lms.ATTRIBUTES.freeHighStakes), true);
});

test("a game's start closes the lobby's own overlay only, not what another feature has opened in its place", async (t) => {
  await boot();
  const config = { "LastManStanding:minPlayers": 24 };
  const read = PluginManager.getPluginConfig.bind(PluginManager);
  t.mock.method(PluginManager, "getPluginConfig", (key, fallback) => (key in config ? config[key] : read(key, fallback)));
  const people = [];
  for (const x of [3141, 3142]) {
    const f = await visitor(t, [x, 3638, 0]);
    const barrier = f.sdk.client.read.getNearbyLocs().find((loc) => loc.id === Lms.locId("br_competitive_entrance"));
    f.sdk.client.write.interactLoc(barrier.x, barrier.y, barrier.id, 1);
    await f.ticks(4);
    assert.equal(Lobby.waitingMode(f.player)?.key, "competitive", "waits");
    assert.equal(f.hud(), OVERLAY);
    people.push(f);
  }
  const [other, plain] = people;
  other.player.getPacketSender().sendSubInterface(other.slot, OTHER, 1);
  config["LastManStanding:minPlayers"] = 2;
  await other.ticks(2);
  assert.ok(Match.gameOf(other.player) && Match.gameOf(plain.player), "the game has started");
  assert.equal(plain.hud(), null, "the lobby's own is closed");
  assert.equal(other.hud(), OTHER);
});
