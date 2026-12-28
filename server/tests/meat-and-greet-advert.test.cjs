// Run after `yarn build`: node --test tests/meat-and-greet-advert.test.cjs
// Meat and Greet's Colosseum advert (#8252): the player arrives at 1824,3098 and walks a tile a tick to 1824,3105
// (rsprox 1695, ticks 8588-8595), and nothing they press leaves them held in the arena without a line. Real engine:
// every plugin loaded, a real Player in the World, native packets through ClientConnection, one World.process per tick.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

const ADVERT_STEP = "8544ms";
const ESCAPE = { type: "interface_close" };
const RUN_ORB = { type: "varp_transmit", varpId: 173, value: 1 };
const PRAYER = { type: "widget_action", widgetId: (541 << 16) | 9, groupId: 541, childId: 9, buttonNum: 1, slot: -1, itemId: -1 };
const WALK_CLICK = [{ type: "interaction_stop" }, { type: "move", worldX: 1830, worldY: 3098, modifierFlags: 0 }];

let core, quest;
let next = 1;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  quest = getRegisteredQuests().find((entry) => entry.key === "meat_and_greet");
});
after(() => PM.emitServerShutdown({}));

/** A player who has just told Lelia they are ready, on the tick they arrive in the arena. */
function advert(t) {
  const channel = { kind: "test", binaryTransport: true, remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  session.setPlayer(p);
  p.setUsername("magadvert" + next++); p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("meat-and-greet:stage-version", 1);
  p.setLocation(new core.Location(1820, 9485, 0)); p.setNeedsPlacement(false); p.setRunning(true);
  // Native registration, mechanics and sync; account-file I/O is outside the fixture.
  t.mock.method(p, "onAdd", () => {}); t.mock.method(p, "onRemove", () => {});
  const c = new ClientConnection(channel); c.player = p;
  session.setTurnPacketProcessor(() => c.processTurnPackets());
  assert.equal(core.World.getPlayers().add(p), true);
  core.World.refreshActiveRegions();
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p);
    core.World.getPlayers().remove(p); core.World.refreshActiveRegions();
  });
  let text = "";
  const sendString = p.getPacketSender().sendString;
  t.mock.method(p.getPacketSender(), "sendString", function (value, uid) {
    if (uid === ((231 << 16) | 6) || uid === ((217 << 16) | 6)) text = String(value).replace(/<br>/g, " ");
    return sendString.apply(this, arguments);
  });
  quest.setStage(p, 18);
  p.getInventory().add(new core.Item(core.ItemIdentifiers.TEST_KEBAB_2, 1), false);
  PM.emitCustomEvent("npc-dialogue:action", { player: p, npcId: core.NpcIdentifiers.LELIA, stepId: ADVERT_STEP, pages: [{ page: "Meat and Greet" }] });
  const s = {
    p, y: () => p.getLocation().getY(), active: () => p.getDialogueManager().isActive(), text: () => text,
    async tick(...packets) { if (packets.length) await c.dispatch(packets); core.World.process(); session.flushPackets(); },
    async ticks(count) { while (count-- > 0) await s.tick(); },
    async until(done, limit = 40) { while (!done()) { assert.ok(limit-- > 0, `stuck on "${text}"`); await s.tick(); } },
    async next(start) { const was = text; p.getDialogueManager().advance(); await s.until(() => text !== was); if (start) assert.ok(text.startsWith(start), text); },
  };
  return s;
}

async function arrive(s) { await s.until(() => s.y() === 3098); }

test("the player walks from 3098 to 3105, a tile a tick with run on, whatever they click", async (t) => {
  for (const clicks of [[], WALK_CLICK]) {
    const s = advert(t); await arrive(s);
    const ys = [];
    for (let tick = 0; tick < 9; tick++) { await s.tick(...clicks); ys.push(s.y()); }
    assert.deepEqual(ys, [3099, 3100, 3101, 3102, 3103, 3104, 3105, 3105, 3105]);
    assert.equal(s.active(), true); assert.match(s.text(), /^Welcome, one and all/);
  }
});

test("a line lost to Escape, the run orb or a prayer opens again, and the advert plays on into the fight", async (t) => {
  for (const [name, packet] of Object.entries({ Escape: ESCAPE, "the run orb": RUN_ORB, "a prayer": PRAYER })) {
    const s = advert(t); await arrive(s); await s.ticks(8);
    await s.next("Introducing the kebab!");
    const line = s.text();
    await s.tick(packet); await s.ticks(3);
    assert.equal(s.active(), true, `${name}: a line is up`); assert.equal(s.text(), line, `${name}: the same line`);
    await s.next("Indeed, observe"); await s.next("Huh?");
    await s.tick(packet); await s.ticks(3);
    assert.equal(s.active(), true, name); assert.match(s.text(), /^Huh\?/, `${name}: the bite is not played twice`);
    while (!s.text().startsWith("Oh boy")) await s.next();
    s.p.getDialogueManager().advance();
    await s.ticks(6);
    assert.equal(quest.getStage(s.p), 20, name);
    assert.equal(s.p.getMovementQueue().getMobility().canMove(), true, `${name}: free to fight`);
  }
});

test("a death during the advert ends it: the lobby, no line left up, and the side tabs back", async (t) => {
  const s = advert(t); await arrive(s); await s.ticks(8);
  assert.equal(s.active(), true);
  const tabs = t.mock.method(s.p.getPacketSender(), "sendTabInterface");
  s.p.setHitpoints(0);
  await s.until(() => s.y() > 9000); await s.ticks(3);
  assert.equal(s.active(), false, "the line does not follow them out, where it would lead into the fight");
  assert.ok(tabs.mock.callCount() >= 9, "the side tabs are back");
  assert.equal(quest.getStage(s.p), 18);
  assert.equal(s.p.getMovementQueue().getMobility().canMove(), true);
});
