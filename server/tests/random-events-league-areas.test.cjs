// Run after `yarn build`: node --test tests/random-events-league-areas.test.cjs
// Random events that teleport a league character. league-areas.json's rules: "A square named by no
// area is open to everyone: instances, ..., random events". Misthalin's Stronghold of Security rect
// reached one map row too far south (28,80-29,80) and took the Evil Twin room, so a Demonic Pacts
// character (Misthalin is not on offer) was sent straight back out by the area lock, and the event
// went on holding them with every side tab closed until they logged out. Real engine, every plugin.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const DEMONIC_PACTS = 6;
const CIVITAS = [1640, 3100];
/** Demonic Pacts' starting area (league-areas.json, leagues.6.defaults). */
const VARLAMORE = 21;
const TOPLEVEL = 161;

let core, Common, Regions, Teleports, leagues;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  Common = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
  Regions = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");
  Teleports = require("../plugins/npcs/random-events/Teleports.RandomEvents");
  leagues = Object.keys(require("../plugins/modes/data/league-areas.json").leagues).map(Number);
});
after(() => PM.emitServerShutdown({}));

let next = 9970;
/** A fresh Demonic Pacts character (Varlamore only) standing in Civitas, recording the side tabs closed on it. */
function leaguePlayer(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("twinleague" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => { Teleports.sessionOf(p) && Teleports.finish(Teleports.sessionOf(p), { back: false }); p.setRegistered(false); });
  const sender = p.getPacketSender();
  const messages = [];
  const closedTabs = [];
  t.mock.method(sender, "sendMessage", (m) => { messages.push(m); return sender; });
  const close = sender.closeSubInterface.bind(sender);
  t.mock.method(sender, "closeSubInterface", (uid) => { if (uid >>> 16 === TOPLEVEL) closedTabs.push(uid & 0xffff); return close(uid); });
  t.mock.method(Common, "leagueOf", (who) => (who === p ? DEMONIC_PACTS : null));
  p.setAttribute(Common.AREAS_ATTRIBUTE, [VARLAMORE]);
  p.setLocation(new core.Location(CIVITAS[0], CIVITAS[1], 0));
  return { p, messages, closedTabs };
}

/** The invitation the session takes over: its messenger is only smoked away and removed. */
function invitation(p) {
  const tile = p.getLocation().clone();
  return { player: p, definition: {}, npc: { getLocation: () => tile } };
}

const inside = (bounds, location) => location.getZ() === (bounds.z ?? 0)
  && location.getX() >= bounds.minX && location.getX() <= bounds.maxX
  && location.getY() >= bounds.minY && location.getY() <= bounds.maxY;

test("every random event room's centre is open in every league, and the whole Evil Twin room is", () => {
  for (const type of leagues) {
    for (const bounds of Teleports.DESTINATIONS) {
      if (bounds.kind === "pillory") continue; // the cages stand in their towns
      const x = (bounds.minX + bounds.maxX) >> 1, y = (bounds.minY + bounds.maxY) >> 1;
      assert.equal(Regions.areaAt(type, x, y), null, `league ${type}: ${bounds.kind} at ${x},${y}`);
    }
    const twin = Teleports.DESTINATIONS.find((b) => b.kind === "eviltwin");
    for (let x = twin.minX; x <= twin.maxX; x++) {
      for (let y = twin.minY; y <= twin.maxY; y++) assert.equal(Regions.areaAt(type, x, y), null, `league ${type}: Evil Twin room ${x},${y}`);
    }
  }
});

test("the Stronghold of Security's first floor stays Misthalin's", () => {
  assert.equal(Common.area(Regions.areaAt(DEMONIC_PACTS, 1860, 5244))?.key, "misthalin", "the ladder down from Barbarian Village lands at 1860,5244");
});

test("Demonic Pacts: Molly's invitation lands in the Evil Twin room and the stay begins", (t) => {
  const { p, messages, closedTabs } = leaguePlayer(t);
  let started = false;
  const session = Teleports.begin(invitation(p), { kind: "eviltwin", arrive: { x: 1862, y: 5137, z: 0 }, hideTabs: true, onStart: () => { started = true; } });
  assert.ok(inside(Teleports.DESTINATIONS.find((b) => b.kind === "eviltwin"), p.getLocation()), "in the room");
  assert.equal(Teleports.sessionOf(p), session);
  assert.equal(started, true);
  assert.equal(closedTabs.length, 9, "the side tabs close for the stay");
  assert.deepEqual(messages, []);
});

test("an arrival something refuses ends the event at once: no session, tabs left open, nothing spawned", (t) => {
  const { p, closedTabs } = leaguePlayer(t);
  // Seers' Village's pillory cage is Kandarin's, locked for a fresh Demonic Pacts character.
  const cage = Teleports.DESTINATIONS.find((b) => b.kind === "pillory" && b.minX === 2682);
  assert.equal(Regions.isOpen(DEMONIC_PACTS, p, cage.minX, cage.minY), false);
  let started = false;
  Teleports.begin(invitation(p), { kind: "pillory", arrive: { x: cage.minX + 1, y: cage.minY }, hideTabs: true, onStart: () => { started = true; } });
  assert.equal(inside(cage, p.getLocation()), false, "the league's lock sent them back");
  assert.equal(Teleports.hasSession(p), false, "no stay holds them");
  assert.equal(p.getAttribute("random-events:return-location"), null);
  assert.equal(started, false, "nothing is spawned for a stay that never began");
  assert.deepEqual(closedTabs, [], "the side tabs stay open");
});
