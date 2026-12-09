// Run after `yarn build`: node --test tests/prison-pete-balloon-pop.test.cjs
//
// Prison Pete's Balloon Animal Pop goes through the real NPC option dispatch: the cache resolves
// the planted balloon through varbit 1549 to "Balloon Animal" with Pop as action 1, and
// NPCOptionPacketListener hands that definition to PluginManager.emitNpcInteraction. These tests
// build the same event and call that producer, then tick the real TaskManager.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const RandomEvents = require("../plugins/npcs/RandomEvents.plugin");
const Teleports = require("../plugins/npcs/random-events/Teleports.RandomEvents");

const ARRANGEMENT_VARBIT = 1549;
const BALLOON_BASE = 5496; // planted model; varbit 1549 resolves which shape each player sees
const BALLOON_SHAPE = 369; // varbit 1's resolved id, one of the four Pop shapes
const KEY = 6966;
let core;
let nextIndex = 9100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RandomEvents.register(PM.createApi("prison-pete-balloon-pop"));
  core = PM.getCoreApi();
  RegionManager.init();
  RegionManager.loadMapFiles(2090, 4465);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  session.setPlayer(p);
  p.setIndex(nextIndex++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setLocation(new core.Location(2090, 4466, 0));
  p.needsPlacement = false;
  p.getPacketSender().sendVarbit(ARRANGEMENT_VARBIT, 1); // the player's cage shows shape 369
  t.after(() => {
    core.TaskManager.cancelTasks(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
  });
  return p;
}

function enterPrison(t, p) {
  const placeholder = new core.NPC(BALLOON_BASE, new core.Location(2093, 4467, 0));
  const session = Teleports.begin({ player: p, npc: placeholder, definition: {} },
    { kind: "prison", arrive: { x: 2093, y: 4467, z: 0 }, onStart: () => {} });
  assert.ok(session, "in the prison");
  session.data.required = { npcs: [BALLOON_SHAPE] };
  return session;
}

function balloon(t, x = 2090, y = 4465) {
  const npc = new core.NPC(BALLOON_BASE, new core.Location(x, y, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().remove(npc); });
  return npc;
}

/** NPCOptionPacketListener's event: cache-resolved definition and content id for clickType 1. */
function npcOption(p, npc) {
  const definition = npc.getCurrentDefinition(p);
  return { player: p, npc, definition, npcId: npc.getContentId(p), npcIndex: npc.getIndex(),
    clickType: 1, handled: false,
    location: { x: npc.getLocation().getX(), y: npc.getLocation().getY(), z: npc.getLocation().getZ() } };
}

/** Dispatch Pop the way the packet listener does, through the registered plugin hooks. */
function clickPop(p, npc) {
  const event = npcOption(p, npc);
  assert.equal(event.definition?.getName(), "Balloon Animal");
  assert.equal(event.definition?.getActions()?.[0], "Pop");
  return PM.emitNpcInteraction(event);
}

function tick(times = 2) {
  for (let i = 0; i < times; i++) core.TaskManager.process();
}

test("Prison Pete: the cache Pop option moves the balloon on the key tick and it can pop again", t => {
  const p = actor(t, "pete-pop");
  const session = enterPrison(t, p);
  const npc = balloon(t);
  const from = npc.getLocation().clone();
  assert.equal(clickPop(p, npc), true);
  // A second click on the same tick is the same burst, not a second key.
  assert.equal(clickPop(p, npc), true);
  assert.equal(p.getInventory().containsNumber(KEY), false, "no key before the burst tick");
  tick(1);
  assert.equal(npc.getLocation().equals(from), true, "still on its tile while the burst plays");
  tick(1);
  assert.equal(npc.getLocation().equals(from), false, "moved off the tile on the key tick");
  assert.equal(p.getInventory().containsNumber(KEY), true);
  assert.equal(session.data.popping, false);
  // The same animal, now elsewhere in the cage, bursts again once the guard has cleared.
  p.getInventory().delete(KEY, 1);
  const afterFirst = npc.getLocation().clone();
  assert.equal(clickPop(p, npc), true);
  tick(2);
  assert.equal(npc.getLocation().equals(afterFirst), false);
  assert.equal(p.getInventory().containsNumber(KEY), true);
});

test("Prison Pete: the real Pop still moves the balloon when the stay ends in its two ticks", t => {
  const p = actor(t, "pete-leave");
  const session = enterPrison(t, p);
  const leaving = balloon(t);
  const from = leaving.getLocation().clone();
  assert.equal(clickPop(p, leaving), true);
  Teleports.finish(session, { message: "You leave the prison." });
  assert.equal(Teleports.sessionOf(p), undefined);
  tick(2);
  assert.equal(leaving.getLocation().equals(from), false, "the cage returns to normal after an early exit");
  assert.equal(leaving.isRegistered(), true, "the planted balloon stays in the world");

  const out = actor(t, "pete-logout");
  enterPrison(t, out);
  const loggedOut = balloon(t);
  const beforeLogout = loggedOut.getLocation().clone();
  assert.equal(clickPop(out, loggedOut), true);
  PM.emitPlayerLogout({ player: out, username: out.getUsername() });
  assert.equal(Teleports.sessionOf(out), undefined);
  tick(2);
  assert.equal(loggedOut.getLocation().equals(beforeLogout), false,
    "a logout does not leave a burst balloon in place");
});

test("Prison Pete: two players on the real Pop cannot turn one balloon into two keys", t => {
  const first = actor(t, "pete-first");
  const second = actor(t, "pete-second");
  enterPrison(t, first);
  enterPrison(t, second);
  const shared = balloon(t);
  const from = shared.getLocation().clone();
  assert.equal(clickPop(first, shared), true);
  assert.equal(clickPop(second, shared), true);
  tick(2);
  assert.equal(shared.getLocation().equals(from), false, "one burst, one telejump");
  assert.equal(first.getInventory().containsNumber(KEY), true);
  assert.equal(second.getInventory().containsNumber(KEY), false,
    "the other player clicked a balloon that had already burst");
  // Once it lands, the second player can pop it normally.
  assert.equal(clickPop(second, shared), true);
  tick(2);
  assert.equal(second.getInventory().containsNumber(KEY), true);
});

test("Prison Pete: the moved balloon stays in view for the key tick", t => {
  const p = actor(t, "pete-visible");
  enterPrison(t, p);
  const npc = balloon(t);
  const from = npc.getLocation().clone();
  core.World.updateLocalNpcs(p, [npc]);
  assert.ok(p.getLocalNpcs().includes(npc), "in view before the pop");
  assert.equal(clickPop(p, npc), true);
  tick(2);
  assert.ok(p.getInventory().containsNumber(KEY));
  assert.equal(npc.getLocation().equals(from), false, "it moved on the key tick");
  core.World.updateLocalNpcs(p, [npc]);
  assert.ok(p.getLocalNpcs().includes(npc), "the same NPC is still in view on the key tick");
});

test("Prison Pete: a wandering balloon cannot land back on the tile it burst on", t => {
  const p = actor(t, "pete-wander");
  enterPrison(t, p);
  const npc = balloon(t);
  const burst = npc.getLocation().clone();
  assert.equal(clickPop(p, npc), true);
  tick(1);
  // Other players share the cage: the balloon walks off the burst tile before the key tick.
  const wandered = new core.Location(2091, 4465, 0);
  npc.moveTo(wandered);
  const original = Math.random;
  let draw = 0;
  // Alternate draws that would sample (2090, 4465), the tile that just burst.
  Math.random = () => (++draw % 2 === 1 ? 12.5 / 16 : 4.5 / 11);
  try { tick(1); } finally { Math.random = original; }
  assert.ok(p.getInventory().containsNumber(KEY));
  assert.equal(npc.getLocation().equals(burst), false, "the burst tile is not a landing tile");
  assert.equal(npc.getLocation().equals(wandered), false, "it relocated off the wandered tile");
});

test("Prison Pete: every landing is at least 7 tiles from the balloon", t => {
  const p = actor(t, "pete-distance");
  enterPrison(t, p);
  const npc = balloon(t);
  for (let round = 0; round < 50; round++) {
    npc.moveTo(new core.Location(2085, 4466, 0));
    const from = npc.getLocation().clone();
    assert.equal(clickPop(p, npc), true);
    tick(2);
    const landing = npc.getLocation();
    const distance = Math.max(
      Math.abs(landing.getX() - from.getX()), Math.abs(landing.getY() - from.getY()));
    assert.ok(distance >= 7, `round ${round} landed ${distance} tiles away`);
    assert.ok(landing.getX() >= 2078 && landing.getX() <= 2093 &&
      landing.getY() >= 4459 && landing.getY() <= 4472, `round ${round} landed outside the room`);
    p.getInventory().delete(KEY, 1);
  }
});
