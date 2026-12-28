// Run after `yarn build`: node --test tests/perilous-moons-ritual-resume.test.cjs
//
// Perilous Moons: Eyatlalli's ritual talk left part-way resumes where it stopped. Live places the
// scales, tail and paste, starts the ritual and reaches the glyph line in one talk (rsprox 1693
// ticks 2237-2256); the transcript's after-placing variants end in a jump to the options menu, which
// left a player who stopped at 24-27 unable to go on. Real Player, PlayerSession and
// ClientConnection, the real plugins and map; Talk-to and the player's own continues. No client ran.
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
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const HUD_INTERFACE = 869; // pmoon_hud
const GLYPH_NPC_ID = 13407; // pmoon_boss_overlay_new
const EYATLALLI_NEY_ID = 12867;
const MENU_GROUP = 219;
const ITEMS = { MOSS_LIZARD_TAIL: 28969, PASTE: 29079 };
const LOST_PASTE = "The Moons of Peril rage against their bindings.";
let core;
let next = 8500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[1445, 9636], [1438, 9630]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("pmresume" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { t, player, connection, tick: 0 };
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return f;
}

function tick(f) {
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "perilous_moons");
const stage = (f) => quest().getStage(f.player);
const xyz = (l) => [l.getX(), l.getY(), l.getZ()];
const ownNpcs = (f, id) => [...core.World.getNpcs()].filter((n) => n && n.getId() === id && n.getOwner?.() === f.player);

/** A player who stopped the ritual talk at `at`, back by Eyatlalli in the antechamber (a login re-syncs her). */
function returning(t, at, items = []) {
  const f = actor(t, [1445, 9636, 1]);
  ticks(f, 2);
  quest().setStage(f.player, at);
  for (const id of items) f.player.getInventory().adds(id, 1);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  ticks(f, 3);
  return f;
}

/** Talk-to on her, then the player's own continues until `done`; returns every line shown. */
async function talk(f, done) {
  const eyatlalli = ownNpcs(f, EYATLALLI_NEY_ID)[0];
  assert.ok(eyatlalli, "the antechamber Eyatlalli is there");
  PM.emitNpcInteraction({ player: f.player, npc: eyatlalli, npcId: eyatlalli.getContentId(f.player), action: "Talk-to", clickType: 1, handled: false });
  const manager = f.player.getDialogueManager();
  assert.equal(manager.isActive(), true, "her conversation is open");
  const lines = [];
  const note = () => {
    const current = manager.isActive() ? manager.getCurrent() : null;
    const text = current?.getText?.();
    if (text && lines.at(-1) !== text) lines.push(text);
    return current;
  };
  for (let i = 0; i < 200 && !done(); i++) {
    const current = note();
    if (current && current.constructor?.name !== "ActionDialogue") {
      const group = f.player.getPacketSender().getChatboxGroupId();
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
    }
    note();
    tick(f);
  }
  note();
  assert.ok(done(), `the talk got there (stage ${stage(f)}, lines ${JSON.stringify(lines)})`);
  return lines;
}

const atGlyphLine = (f) => () => stage(f) === 28 && ownNpcs(f, GLYPH_NPC_ID).length > 0;

function assertGlyphLine(f, lines) {
  assert.ok(lines.some((text) => text.startsWith("Whilst you fight them, look for my glyphs.")), "the glyph line (tick 2256)");
  assert.deepEqual(xyz(ownNpcs(f, GLYPH_NPC_ID)[0].getLocation()), [1445, 9636, 1], "her glyph on the player's tile");
  assert.equal(f.player.getPacketSender().isSubInterfaceOpen(HUD_INTERFACE), true, "the Moons' HUD");
  assert.notEqual(f.player.getPacketSender().getChatboxGroupId(), MENU_GROUP, "not dropped on the options menu first");
}

test("stopped after the tail (25), the paste is placed, the ritual starts and the glyph line plays (rec 1693 ticks 2240-2256)", async (t) => {
  const f = returning(t, 25, [ITEMS.PASTE]);
  const lines = await talk(f, atGlyphLine(f));
  assert.equal(lines[0], "Now carve the earth in two with the paste, as the stream carves the earth.", "picks up at the paste");
  assert.ok(lines.some((text) => text.startsWith("You pull the tail apart and draw a line through it")), "the paste's box (tick 2241)");
  assert.ok(lines.some((text) => text.startsWith("The ritual is in motion")), "the ritual line (tick 2246)");
  assert.equal(f.player.getInventory().getAmount(ITEMS.PASTE), 0, "the paste is used");
  assertGlyphLine(f, lines);
});

test("stopped with the paste placed (26), the ritual starts and the glyph line plays (rec 1693 ticks 2242-2256)", async (t) => {
  const f = returning(t, 26);
  const lines = await talk(f, atGlyphLine(f));
  assert.ok(lines[0].startsWith("The ritual is in motion"), "picks up at the ritual line");
  assertGlyphLine(f, lines);
});

test("stopped with the ritual started (27), the glyph line plays (rec 1693 ticks 2246-2256)", async (t) => {
  const f = returning(t, 27);
  const lines = await talk(f, atGlyphLine(f));
  assert.ok(lines[0].startsWith("The ritual is in motion"), "picks up at the ritual line");
  assertGlyphLine(f, lines);
});

test("stopped after the tail without the paste: her lost-paste line, and nothing moves on", async (t) => {
  const f = returning(t, 25);
  const lines = await talk(f, () => !f.player.getDialogueManager().isActive());
  assert.ok(lines.some((text) => text.startsWith(LOST_PASTE)), `the transcript's lost-paste line: ${JSON.stringify(lines)}`);
  assert.equal(stage(f), 25);
  assert.equal(ownNpcs(f, GLYPH_NPC_ID).length, 0);
});
