// Run after `yarn build`: node --test tests/nightmare-zone-dream-refusal.test.cjs
//
// Dominic Onion's Dream option (op 3) for a player with too few quests, as the client is sent it: rsprox.com
// 6fc84458df884a7280e476c905a52600 t1214-1217 (revision 241, normal world 662, a player with 2 quest points). Every plugin
// loaded, a real Player, the client's own bytes. Wiki (Nightmare Zone, oldid 15436986): "at least five of the following quests".
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Protocol = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");
const Common = require("../plugins/minigames/nightmarezone/Common.NightmareZone");
const Quests = require("../plugins/quests/QuestRuntime");

const REFUSAL = "I'm afraid your brain is far too inexperienced for these dreams. Come back when you've experienced some more adventures.";
const PLAIN_REFUSAL = "You need to have completed at least 5 of the quests that unlock Nightmare Zone bosses.";
const HOST = 1120, BY_DOMINIC = [2608, 3115, 0];
const CHAT = 231, MENU = 219;
const HEAD = (CHAT << 16) | 2, NAME = (CHAT << 16) | 4, CONTINUE = (CHAT << 16) | 5, TEXT = (CHAT << 16) | 6;
/** Recipe for Disaster has seven of the bosses, Desert Treasure I four, Dream Mentor three. */
const FOUR_QUESTS = ["recipe_for_disaster", "desert_treasure_i", "dream_mentor", "vampyre_slayer"];
let core, dominic, next = 9400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(BY_DOMINIC[0], BY_DOMINIC[1]);
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
  dominic = core.NPC.create(HOST, new core.Location(2608, 3116, 0));
  assert.equal(core.World.getNpcs().add(dominic), true);
});
after(() => {
  core.World.getNpcs().removes(dominic);
  PM.emitServerShutdown({});
});

function dreamer(t, quests = []) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const client = new ClientConnection(channel);
  const player = client.player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`dreamer${next}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.setLocation(new core.Location(...BY_DOMINIC));
  player.setNeedsPlacement(false);
  for (const key of quests) {
    const quest = Quests.getRegisteredQuests().find((one) => one.key === key);
    quest.setStage(player, quest.completionValue ?? 2);
    assert.equal(Common.questComplete(player, key), true, key);
  }
  const sent = [], messages = [];
  t.mock.method(player.getSession(), "sendClientPacket", (packet) => { sent.push(packet); return true; });
  const plain = player.sendMessage;
  t.mock.method(player, "sendMessage", function (text) { messages.push(text); return plain.apply(this, arguments); });
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  function tick() {
    client.processTurnPackets();
    core.TaskManager.processWalkTo(player.getIndex());
    player.getMovementQueue().process();
    core.TaskManager.process();
  }
  async function bytes(frame, ticks = 2) {
    sent.length = 0;
    for (const one of [frame].flat()) await client.handle(Buffer.from(one, "hex"));
    for (let n = 0; n < ticks; n++) tick();
  }
  const hex = (...bytes) => Buffer.from(bytes.map((byte) => byte & 0xff)).toString("hex");
  const index = dominic.getIndex();
  const resume = (child, uid) => hex(ClientPacketId.RESUME_PAUSEBUTTON, child >> 8, child + 128, uid >> 24, uid >> 16, uid >> 8, uid);
  return {
    player, messages, sent,
    talkTo: () => bytes(hex(ClientPacketId.OPNPC1_ALT, 0, index >> 8, index + 128)),
    /** `times` clicks that reach the server in one tick. */
    dream: (times = 1) => bytes(Array(times).fill(hex(ClientPacketId.OPNPC3, index + 128, index >> 8, 0))),
    proceed: (uid = CONTINUE) => bytes(resume(0xffff, uid)),
    chatbox: () => player.getPacketSender().getChatboxGroupId(),
    current: () => player.getDialogueManager().getCurrent(),
    was: (packet) => sent.some((one) => Buffer.isBuffer(one) && one.equals(packet)),
  };
}

function assertRefused(f) {
  assert.equal(f.chatbox(), CHAT);
  assert.ok(f.was(Protocol.encodeWidgetSetNpcHead(HEAD, HOST)), "Dominic's head");
  assert.ok(f.was(Protocol.encodeWidgetSetAnimation(HEAD, -1)), "animation -1");
  assert.equal(f.current().getText(), REFUSAL);
  assert.ok(f.sent.some((one) => one.includes?.(Buffer.from("far too inexperienced"))), "the line is on the wire");
  assert.ok(!f.messages.includes(PLAIN_REFUSAL), "no chat message beside it");
  assert.equal(Common.preparedDream(f.player), null);
}

test("Dream cuts his greeting short with his own refusal, and Continue ends it", async (t) => {
  const f = dreamer(t);
  await f.talkTo();
  assert.match(f.current().getText(), /^Welcome to the Nightmare Zone!/);
  await f.dream();
  assertRefused(f);
  await f.proceed();
  assert.equal(f.chatbox(), -1);
  assert.equal(f.player.getDialogueManager().isActive(), false);
});

test("Dream with no talk open, again over his refusal, and twice in one tick, gives the one line", async (t) => {
  const f = dreamer(t);
  await f.dream();
  assertRefused(f);
  await f.dream();
  assertRefused(f);
  await f.dream(2);
  assertRefused(f);
  await f.proceed();
  assert.equal(f.chatbox(), -1);
});

test("four quests with fifteen of the bosses are too few; the fifth quest opens the menu", async (t) => {
  const few = dreamer(t, FOUR_QUESTS);
  assert.equal(Common.unlockedBosses(few.player).length, 15);
  await few.dream();
  assertRefused(few);

  const enough = dreamer(t, [...FOUR_QUESTS, "fight_arena"]);
  await enough.dream();
  assert.equal(enough.chatbox(), MENU);
  assert.deepEqual(enough.current().getOptions(), ["Practice", "Endurance", "Rumble"]);
  assert.deepEqual(enough.messages, []);
});
