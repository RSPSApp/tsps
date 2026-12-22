// Run after `yarn build`: node --test tests/ferox-castle-wars-portal-interrupted.test.cjs
//
// Busy when a teleport tablet or a rubbed ring interrupts the Ferox Enclave's Castle Wars portal.
// The expected values are what the portal did before it got live's text and landing square, so this
// file also passes on that older portal: it pins that busy did not change. It is not a claim about
// live. Real packets, with every plugin loaded. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { BUSY_VARBIT } = require("../plugins/areas/ferox/Common.FeroxEnclave");

const PORTAL = 30386;
const INVENTORY_WIDGET = 149 << 16;
const STATEMENT_CONTINUE = (229 << 16) | 2;
const RING_MENU = "Where would you like to teleport to?";

let core;
let next = 7600;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3146, 3638);
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

/** A player who has clicked the portal and, for "question", continued past its warning. */
async function atPortal(t, stage) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("portal" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(3146, 3637, 0));
  p.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = p;
  t.after(() => {
    PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  const { RING_OF_DUELING_8_, VARROCK_TELEPORT } = core.ItemIdentifiers;
  p.getInventory().add(new core.Item(RING_OF_DUELING_8_, 1), false);
  p.getInventory().add(new core.Item(VARROCK_TELEPORT, 1), false);

  let ticks = 0;
  let busy = [];
  const sender = p.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => {
    if (id === BUSY_VARBIT) busy.push([ticks, value]);
    return sendVarbit(id, value);
  });
  /** One server tick: this player's packets are read, then tasks, packets and movement run. */
  const tick = async (packet) => {
    if (packet) await connection.dispatch([packet]);
    core.TaskManager.process();
    connection.processTurnPackets();
    p.getMovementQueue().process();
    core.TaskManager.processWalkTo(p.getIndex());
    ticks++;
  };
  const item = (slot, itemId, option) => ({ type: "inventory_action", slot, itemId, widgetId: INVENTORY_WIDGET, option });
  const f = {
    p, tick,
    rub: item(0, RING_OF_DUELING_8_, "Rub"),
    breakTablet: item(1, VARROCK_TELEPORT, "Break"),
    menu: () => core.MultiChatboxPrompt.getPending(p)?.title,
    /** Sends `packet`, runs eight ticks and gives busy as [ticks after the packet, value]. */
    trace: async (packet) => {
      ticks = 0;
      busy = [];
      await tick(packet);
      for (let i = 0; i < 7; i++) await tick();
      return busy;
    },
  };

  await tick({ type: "object_option", id: PORTAL, x: 3146, y: 3638, clickType: 1 });
  for (let i = 0; i < 5 && !p.getDialogueManager().getCurrent(); i++) await tick();
  assert.ok(p.getDialogueManager().getCurrent(), "the warning is up");
  await tick();
  if (stage === "question") {
    await tick({ type: "dialogue_continue", widgetId: STATEMENT_CONTINUE, childIndex: -1 });
    assert.match(f.menu(), /Castle Wars/);
    await tick();
  }
  assert.deepEqual(busy.map(([, value]) => value), stage === "question" ? [1] : [], "busy starts with the question");
  return f;
}

// At the question the tablet's own busy ends early, on tick 1; a rubbed ring's menu keeps the question's busy.
for (const [stage, expected] of [["warning", [[0, 1], [4, 0]]], ["question", [[0, 1], [1, 0], [4, 0]]]]) {
  test(`a teleport tablet broken at the portal's ${stage}: busy is as before`, async (t) => {
    const f = await atPortal(t, stage);
    assert.deepEqual(await f.trace(f.breakTablet), expected);
    assert.ok(f.p.getLocation().getY() < 3500, "in Varrock");
  });

  test(`a ring of dueling rubbed at the portal's ${stage}: busy is as before`, async (t) => {
    const f = await atPortal(t, stage);
    assert.deepEqual(await f.trace(f.rub), []);
    assert.equal(f.menu(), RING_MENU);
  });
}
