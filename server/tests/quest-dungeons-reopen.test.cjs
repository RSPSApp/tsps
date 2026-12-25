// Run after `yarn build`: node --test tests/quest-dungeons-reopen.test.cjs
//
// Two dungeons that stay open once their quest is done (Wiki: Jormungand's Prison, revision 15271568; Crabclaw Caves,
// revision 15356301). The Fremennik Exiles answered every click on the prison's cave and did nothing after the
// Jormungand's death, the prison's steps had no code, and The Depths of Despair refused the caves after the quest. The
// Sand Snake's chamber below the caves stays shut. Real Player, PlayerSession and ClientConnection, every plugin, the
// cache map; the locs are clicked with object_option packets. No client ran.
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
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const ISLAND = [2465, 4010, 0];
const PRISON = [2461, 10417, 0];
const PRISON_CAVE = [37433, [2464, 4011]];
const PRISON_EXIT = [37411, [2460, 10418]];
const PRISON_STEPS = [37417, [2469, 10402]];
const JORMUNGAND_DEAD = 115;
const CELEBRATION = 120;

const WOODLAND = [1643, 3450, 0];
const CAVES = [1646, 9848, 0];
const CRABCLAW_CAVE = [31690, [1644, 3449]];
const SAND_PILE = [31691, [1646, 9849]];
const TUNNEL = [31692, [1671, 9799]];
const TUNNEL_SHUT = "I don't really want to go down there again.";
let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [ISLAND, PRISON, PRISON_STEPS[1], WOODLAND, CAVES, TUNNEL[1], [1711, 9821], [1680, 9750]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("questdungeon" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, messages };
}

function tick(f) {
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
const xyz = (player) => { const p = player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
async function click(f, id, [x, y]) {
  ticks(f, 2);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  ticks(f, 10);
}
const complete = (player, key) => quest(key).setStage(player, quest(key).completionValue);

test("a second click on the prison's cave or inner steps a tick later changes nothing", async (t) => {
  const EAST = [2471, 10403, 0], WEST = [2468, 10403, 0];
  for (const [[id, [x, y]], from, to] of [[PRISON_CAVE, ISLAND, PRISON], [PRISON_STEPS, WEST, EAST], [PRISON_STEPS, EAST, WEST]]) {
    const f = actor(t, from);
    complete(f.player, "the_fremennik_exiles");
    ticks(f, 2);
    const again = [{ type: "object_option", id, x, y, clickType: 1 }];
    await f.connection.dispatch([...again, ...again]);
    ticks(f, 1);
    await f.connection.dispatch(again);
    ticks(f, 10);
    assert.deepEqual(xyz(f.player), to, `${id} from ${from}`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  }
});

for (const [when, stage] of [["after The Fremennik Exiles", null], ["with the Jormungand dead and Brundt waiting inside", JORMUNGAND_DEAD]]) {
  test(`${when}, Jormungand's Prison can be entered and left`, async (t) => {
    const f = actor(t, ISLAND);
    if (stage === null) complete(f.player, "the_fremennik_exiles");
    else quest("the_fremennik_exiles").setStage(f.player, stage);
    await click(f, ...PRISON_CAVE);
    assert.deepEqual(xyz(f.player), PRISON);
    await click(f, ...PRISON_EXIT);
    assert.deepEqual(xyz(f.player), ISLAND);
    await click(f, ...PRISON_CAVE);
    assert.deepEqual(xyz(f.player), PRISON, "and entered again");
  });
}

test("the Jormungand's death takes the quest past Brundt's talk, closed early or not", (t) => {
  const f = actor(t, [2453, 10378, 0]);
  const exiles = quest("the_fremennik_exiles");
  exiles.setStage(f.player, 110);
  f.player.setAttribute("quest.the_fremennik_exiles.typhor-dead", true);
  const jormungand = core.NPC.create(core.NpcIdentifiers.THE_JORMUNGAND_3, new core.Location(2452, 10373, 0));
  PM.emitNpcDeath({ npc: jormungand, npcId: jormungand.getId(), killer: f.player });
  assert.equal(f.player.getDialogueManager().isActive(), true, "Brundt speaks as it dies");
  f.player.getDialogueManager().reset();
  assert.equal(exiles.getStage(f.player), CELEBRATION);
  assert.ok(xyz(f.player)[1] < 4000, `in Rellekka, at ${xyz(f.player)}`);
});

test("an old save left at Brundt's talk can go in, talk to him and go on", async (t) => {
  const f = actor(t, ISLAND);
  const exiles = quest("the_fremennik_exiles");
  exiles.setStage(f.player, JORMUNGAND_DEAD);
  f.player.setAttribute("the-fremennik-exiles:schema", 1); // already moved to the current stages
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await click(f, ...PRISON_CAVE);
  assert.deepEqual(xyz(f.player), PRISON);
  assert.equal(exiles.getStage(f.player), JORMUNGAND_DEAD);
  f.player.moveTo(new core.Location(2453, 10381, 0));
  ticks(f, 2);
  const brundts = core.NPC.ownedBy(f.player).filter((npc) => npc.getCurrentDefinition(f.player).getName() === "Brundt the Chieftain");
  assert.equal(brundts.length, 1, "one Brundt waits");
  const op = brundts[0].getCurrentDefinition(f.player).getActions().indexOf("Talk-to") + 1;
  assert.ok(op > 0, "and can be talked to");
  await f.connection.dispatch([{ type: "npc_option", index: brundts[0].getIndex(), clickType: op }]);
  ticks(f, 3);
  assert.equal(f.player.getDialogueManager().isActive(), true, "his talk opens");
  assert.equal(exiles.getStage(f.player), CELEBRATION, "and the quest goes on");
  assert.ok(xyz(f.player)[1] < 4000, `in Rellekka, at ${xyz(f.player)}`);
});

test("the island's cave stays shut to a player the quest has not brought there", async (t) => {
  const f = actor(t, ISLAND);
  await click(f, ...PRISON_CAVE);
  assert.deepEqual(xyz(f.player), ISLAND);
});

test("the prison's inner steps are climbed from either side, without a question", async (t) => {
  const f = actor(t, [2468, 10403, 0]);
  await click(f, ...PRISON_STEPS);
  assert.deepEqual(xyz(f.player), [2471, 10403, 0]);
  assert.equal(MultiChatboxPrompt.getPending(f.player) ?? null, null);
  await click(f, ...PRISON_STEPS);
  assert.deepEqual(xyz(f.player), [2468, 10403, 0]);
});

test("after The Depths of Despair the Crabclaw Caves can be entered and left", async (t) => {
  const f = actor(t, WOODLAND);
  complete(f.player, "the_depths_of_despair");
  await click(f, ...CRABCLAW_CAVE);
  assert.deepEqual(xyz(f.player), CAVES);
  await click(f, ...SAND_PILE);
  assert.ok(xyz(f.player)[1] < 3460, `back in the woodland, at ${xyz(f.player)}`);
});

test("the caves stay shut before the quest reaches them", async (t) => {
  const f = actor(t, WOODLAND);
  await click(f, ...CRABCLAW_CAVE);
  assert.ok(xyz(f.player)[1] < 3460);
  assert.ok(f.messages.includes("You have no reason to go in there."));
});

test("the way to the Sand Snake opens during the quest and stays shut after it", async (t) => {
  const beside = [1673, 9800, 0];
  const during = actor(t, beside);
  quest("the_depths_of_despair").setStage(during.player, 4);
  await click(during, ...TUNNEL);
  assert.ok(xyz(during.player)[1] < 9765, `in the chamber, at ${xyz(during.player)}`);

  const after = actor(t, beside);
  complete(after.player, "the_depths_of_despair");
  const heard = [];
  const sender = after.player.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, ...rest) => { heard.push(String(text)); return sendString(text, ...rest); });
  await click(after, ...TUNNEL);
  assert.ok(xyz(after.player)[1] > 9765, "still in the caves");
  assert.ok(heard.some((text) => text.replace(/<br>/g, " ").includes(TUNNEL_SHUT)), JSON.stringify(heard.slice(-5)));
});

for (const [what, id, at, from, to] of [
  ["crevice", 31695, [1711, 9823], [1711, 9824, 0], (y) => y < 9822],
  ["crevice back", 31696, [1711, 9821], [1711, 9820, 0], (y) => y > 9822],
]) {
  test(`after the quest the caves' ${what} still crosses`, async (t) => {
    const f = actor(t, from);
    f.player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 18, false); // an 18 Agility shortcut (Wiki)
    complete(f.player, "the_depths_of_despair");
    await click(f, id, at);
    assert.ok(to(xyz(f.player)[1]), `at ${xyz(f.player)}`);
  });
}
