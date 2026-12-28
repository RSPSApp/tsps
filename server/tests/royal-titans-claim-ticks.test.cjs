// Run after `yarn build`: node --test tests/royal-titans-claim-ticks.test.cjs
// A claim's loot comes two ticks after the claim animation (picking_low, 2282): the drop line, the collection log
// line, the loot sound (10102 Branda, 10108 Eldric) and "The Royal Titans will reinvigorate themselves in 18 seconds."
// all on that tick, in all 46 recorded claims (Loot, Sacrifice and Take pages; rsprox_transcripts/228/02283.txt
// t1828-t1830, 235/03398.txt t326-t328 and 44 more). Real engine: every plugin loaded, a real encounter
// (Area.spawnEncounter), deaths through PluginManager.emitNpcDeath, the claim through the client's own npc_option packet.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const CLAIM_ANIMATION = 2282;
const REINVIGORATE = "reinvigorate themselves";
let core, Area, api;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Area = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
  api = PM.createApi("TitanClaimTicks");
});
after(() => PM.emitServerShutdown({}));

let next = 9850;
function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("titanticks" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("ironman:initial-setup-pending", false);
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const seen = { anim: [], message: [], roll: [] };
  const at = () => core.World.getProcessCycle();
  const animate = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation, ...rest) => { if (animation?.getId?.() === CLAIM_ANIMATION) seen.anim.push(at()); return animate(animation, ...rest); });
  const sender = p.getPacketSender();
  const message = sender.sendMessage.bind(sender);
  t.mock.method(sender, "sendMessage", (text, ...rest) => { if (String(text).includes(REINVIGORATE)) seen.message.push(at()); return message(text, ...rest); });
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); });
  return { p, c, seen };
}

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.c.processTurnPackets();
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
  }
}

function encounter(t, players) {
  const session = {
    area: { isDestroyed: () => false, add() {}, remove() {}, getPlayers: () => players },
    owner: players[0], players, branda: null, eldric: null, spawnedAt: 0, over: false, respawnAt: 0,
    claimedBy: null, corpses: [], rows: new Set(), minions: new Set(), staticLocs: [], tileLocs: new Map(), pendingRows: [],
  };
  Area.spawnEncounter(session);
  for (const npc of [session.branda, session.eldric]) {
    const queue = core.World.getAddNPCQueue();
    if (queue.includes(npc)) queue.splice(queue.indexOf(npc), 1);
    core.World.getNpcs().add(npc);
    t.after(() => core.World.getNpcs().remove(npc));
  }
  return session;
}

function die(session, npc, killer) {
  const at = npc.getLocation();
  PM.emitNpcDeath({ killer, damagers: session.players, npc, npcId: npc.getId(), location: { x: at.getX(), y: at.getY(), z: at.getZ() }, remains: null });
}

for (const option of ["Loot", "Sacrifice"]) {
  test(`${option} on a corpse: the loot and the reinvigorate message two ticks after the claim animation`, async (t) => {
    const f = actor(t);
    const session = encounter(t, [f.p]);
    core.RegionManager.loadMapFiles(session.branda.getLocation().getX(), session.branda.getLocation().getY());
    t.mock.method(Math, "random", () => 0.99);
    die(session, session.branda, f.p);
    die(session, session.eldric, f.p);
    assert.equal(session.over, true, "both down: the claims are open");
    const corpse = session.branda;
    // Beside the corpse's south-west corner, so the click reaches it with no walk.
    const at = corpse.getLocation();
    f.p.setLocation(new core.Location(at.getX() - 1, at.getY(), at.getZ()));
    const roll = ({ player, claim }) => { if (player === f.p && claim === true) f.seen.roll.push(core.World.getProcessCycle()); };
    api.onCustomEvent("npc-drops:roll", roll);
    const actions = (corpse.getCurrentDefinition?.(f.p) ?? corpse.getDefinition()).getActions();
    const clickType = actions.indexOf(option) + 1;
    assert.ok(clickType > 0, `the corpse has ${option}: ${JSON.stringify(actions)}`);
    await f.c.dispatch([{ type: "npc_option", index: corpse.getIndex(), clickType }]);
    for (let i = 0; i < 12 && f.seen.roll.length === 0; i++) tick(f);
    tick(f, 2);
    assert.equal(f.seen.anim.length, 1, "one claim animation");
    assert.equal(f.seen.roll.length, 1, "one claim roll");
    assert.equal(f.seen.roll[0] - f.seen.anim[0], 2, "the loot two ticks after the animation");
    assert.deepEqual(f.seen.message, [f.seen.roll[0]], "the reinvigorate message on the loot's tick");
  });
}
