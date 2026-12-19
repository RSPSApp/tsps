// Elnock Inquisitor's Talk-to, driven through the real dialogue engine and packets with a real
// Player: the scroll offer is skipped (Varlamore: Part One, 20 March 2024), and claiming the free
// kit does not also play his "already given" answer in the same conversation.
//
// From server/ after `yarn build`: node --test tests/impetuous-impulses-elnock-talk.test.cjs
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

let core;
const ELNOCK = 5734;
const AT = [2586, 4314];
const TAUGHT = "impetuous-impulses:taught";
const CLAIMED = "impetuous-impulses:gift-claimed";
const REMIND = "Can you remind me how to catch implings again?";
const SPARE = "Do you have some spare equipment I can use?";
const ALREADY = "I have already given you some equipment.";
const THERE_YOU_GO = "There you go. You have everything you need now.";

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});

after(() => PM.emitServerShutdown({}));

let index = 9930;
function fixture(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setUsername("elnock-talk-" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(AT[0] + 1, AT[1]));
  core.RegionManager.loadMapFiles(AT[0], AT[1]);
  const npc = core.NPC.create(ELNOCK, new core.Location(AT[0], AT[1]));
  core.World.getNpcs().add(npc);
  npc.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    player.closeInterruptibleInterfaces();
    npc.setRegistered(false);
    core.World.getNpcs().remove(npc);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, npc, connection, manager: player.getDialogueManager(), lines: [] };
}

/** Records the line on screen, then continues it. */
async function nextLine(f) {
  const text = f.manager.getCurrent()?.getText?.();
  if (text) f.lines.push(text);
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets();
}

/** Plays lines until a menu waits (returned) or the conversation ends (null). */
async function play(f) {
  for (let i = 0; i < 80; i++) {
    const pending = MultiChatboxPrompt.getPending(f.player);
    if (pending) return pending;
    if (!f.manager.getCurrent()) {
      // A self-advancing step may wait a tick before the next line shows.
      core.TaskManager.process();
      if (!f.manager.getCurrent() && !MultiChatboxPrompt.getPending(f.player)) return null;
      continue;
    }
    await nextLine(f);
  }
  assert.fail("the conversation neither reached a menu nor ended");
}

async function choose(f, option) {
  const pending = MultiChatboxPrompt.getPending(f.player);
  assert.ok(pending, "a menu is open");
  const slot = pending.options.indexOf(option);
  assert.ok(slot >= 0, `menu offers ${option}: ${JSON.stringify(pending.options)}`);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: slot + 1 }]);
  f.connection.processTurnPackets();
}

function talk(f) {
  f.lines.length = 0;
  f.player.closeInterruptibleInterfaces();
  PM.emitNpcInteraction({ player: f.player, npc: f.npc, npcId: ELNOCK, action: "Talk-to", clickType: 1, handled: false });
}

async function askForKit(f) {
  talk(f);
  await play(f);
  await choose(f, REMIND);
  await play(f);
  await choose(f, SPARE);
  await play(f);
}

const held = (f, id) => f.player.getInventory().getAmount(id);

test("without a scroll his later Talk-to goes straight to his menu, and No-thanks can no longer lock it", async (t) => {
  const f = fixture(t);
  f.player.setAttribute(TAUGHT, true);
  for (let round = 0; round < 2; round++) {
    talk(f);
    const menu = await play(f);
    assert.ok(menu, `talk ${round + 1} reaches a menu`);
    assert.ok(menu.options.includes(REMIND), `talk ${round + 1} shows his menu: ${JSON.stringify(menu.options)}`);
    assert.ok(!menu.options.includes("No, thanks."), "no scroll offer");
  }
  assert.equal(held(f, core.ItemIdentifiers.IMPLING_SCROLL), 0);
});

test("claiming the kit plays only the hand-over; a later conversation says it was already given", async (t) => {
  const f = fixture(t);
  const I = core.ItemIdentifiers;
  f.player.setAttribute(TAUGHT, true);

  await askForKit(f);
  assert.ok(f.lines.includes(THERE_YOU_GO), `the hand-over plays: ${JSON.stringify(f.lines)}`);
  assert.ok(!f.lines.includes(ALREADY), `no "already given" right after the hand-over: ${JSON.stringify(f.lines)}`);
  assert.deepEqual([held(f, I.INSECT_NET), held(f, I.IMPLING_JAR), held(f, I.IMPLING_SCROLL)], [1, 7, 1],
    "the kit is the net, seven jars and the scroll");
  assert.equal(f.player.getAttribute(CLAIMED), true);

  await askForKit(f);
  assert.ok(f.lines.includes(ALREADY), `a later conversation says it was already given: ${JSON.stringify(f.lines)}`);
  assert.ok(!f.lines.includes(THERE_YOU_GO));
  assert.deepEqual([held(f, I.INSECT_NET), held(f, I.IMPLING_JAR), held(f, I.IMPLING_SCROLL)], [1, 7, 1], "nothing more given");
});

test("with eight free slots the kit does not fit: nothing given or claimed, and the no-room message", async (t) => {
  const f = fixture(t);
  const I = core.ItemIdentifiers;
  f.player.setAttribute(TAUGHT, true);
  for (let slot = 0; slot < 20; slot++) f.player.getInventory().adds(I.BABY_IMPLING_JAR, 1);
  assert.equal(f.player.getInventory().getFreeSlots(), 8);
  await askForKit(f);
  assert.ok(!f.lines.includes(ALREADY), JSON.stringify(f.lines));
  assert.deepEqual([held(f, I.INSECT_NET), held(f, I.IMPLING_JAR), held(f, I.IMPLING_SCROLL)], [0, 0, 0]);
  assert.equal(f.player.getAttribute(CLAIMED), undefined);
});
