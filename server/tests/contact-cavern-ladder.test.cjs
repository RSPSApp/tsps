// Run after `yarn build`: node --test tests/contact-cavern-ladder.test.cjs
//
// Contact!'s Giant Scarab fight runs in a copy of the cavern (Scenes.Contact.js). The copy keeps the cave's
// Climb-up ladder (contact_boss_ug_ladder 20286) at copy coordinates, where LocTeleports and ClimbLinks (keyed
// by real tiles) do not find it, so the quest climbs the player out itself. Real Player, PlayerSession and
// ClientConnection, the real plugins and map; the ladders are clicked with object_option packets. No client ran.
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

const CHASM_LADDER = { id: 20287, at: [2116, 4365, 2] };
const CAVERN_LADDER = { id: 20286, at: [2297, 4297, 0] };
const CAVERN_LANDING = [2297, 4298, 0];
const CHASM_LANDING = [2116, 4364, 2];
const BOSS = 797;
let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(CHASM_LADDER.at[0], CHASM_LADDER.at[1]);
  core.RegionManager.loadMapFiles(CAVERN_LADDER.at[0], CAVERN_LADDER.at[1]);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("contactladder" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection };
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
const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);
/** A click from where the player stands (two ticks first, so the player is placed and the walk-to runs). */
const click = async (f, { id }, [x, y]) => { ticks(f, 2); await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]); };
const bossesNear = (player) => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === BOSS && npc.getLocation().getDistance?.(player.getLocation()) < 40);

test("Contact!: the cavern's Climb-up ladder takes the player out of the fight copy to the chasm", async (t) => {
  const f = actor(t, [2116, 4366, 2]);
  const contact = quest("contact");
  contact.setStage(f.player, 100);

  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  ticks(f, 8);
  const [x, y, z] = xyz(f.player);
  assert.notDeepEqual([x, y, z], CAVERN_LANDING, "stage 100 lands in the fight copy, not on the real cavern");
  assert.ok(x > 6400, `the player is in a copy (${x},${y},${z})`);
  assert.equal(bossesNear(f.player).length, 1, "the Giant Scarab is in the copy");

  // The copy's ladder stands one tile south of the copy's landing, as the real ladder does.
  const ladder = [x + CAVERN_LADDER.at[0] - CAVERN_LANDING[0], y + CAVERN_LADDER.at[1] - CAVERN_LANDING[1]];
  await click(f, CAVERN_LADDER, ladder);
  ticks(f, 8);
  assert.deepEqual(xyz(f.player), CHASM_LANDING, "Climb-up lands at the captured chasm landing");
  assert.equal(bossesNear(f.player).length, 0, "the copy (and its scarab) went with the climb");
  assert.equal(contact.getStage(f.player), 100, "climbing out mid-fight leaves the stage at the fight");

  // Back down: the fight copy again, without the cut scene.
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  ticks(f, 8);
  assert.ok(xyz(f.player)[0] > 6400, "the next descent at 100 re-enters the fight copy");
});

test("Contact!: on the real map the cavern ladder stays LocTeleports'", async (t) => {
  const f = actor(t, CAVERN_LANDING);
  quest("contact").setStage(f.player, 130);
  await click(f, CAVERN_LADDER, CAVERN_LADDER.at);
  ticks(f, 8);
  assert.deepEqual(xyz(f.player), CHASM_LANDING);
});

const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const FADE_UID = (161 << 16) | 1;
const FADE_GROUP = 174;

/** Whether the fade overlay (174 on 161:1) is mounted, from the sender's own mount and close calls. */
function watchFade(t, player) {
  const sender = player.getPacketSender();
  const state = { open: false, mounts: [] };
  const mount = sender.mountSubInterface.bind(sender);
  t.mock.method(sender, "mountSubInterface", (uid, group, ...rest) => {
    const handle = mount(uid, group, ...rest);
    if (uid === FADE_UID && group === FADE_GROUP) {
      state.open = true;
      state.mounts.push(handle);
    }
    return handle;
  });
  const closeMount = sender.closeSubInterfaceMount.bind(sender);
  t.mock.method(sender, "closeSubInterfaceMount", (handle) => {
    if (state.mounts.includes(handle) && handle === state.mounts.at(-1)) state.open = false;
    return closeMount(handle);
  });
  const close = sender.closeSubInterface.bind(sender);
  t.mock.method(sender, "closeSubInterface", (uid, ...rest) => {
    if (uid === FADE_UID) state.open = false;
    return close(uid, ...rest);
  });
  return state;
}

/** A client's Continue (or a menu's first option) on whatever chatbox is open, then a tick. */
async function continueChat(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  if (MultiChatboxPrompt.getPending(f.player)) {
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }]);
  } else if (f.player.getDialogueManager().isActive() && group >= 0) {
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }]);
  }
  tick(f);
}

test("Contact!: climbing out while \"Osman leaves the cavern.\" dims the screen does not leave it dimmed", async (t) => {
  const f = actor(t, [2116, 4366, 2]);
  const contact = quest("contact");
  contact.setStage(f.player, 100);
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  ticks(f, 8);
  const [x, y] = xyz(f.player);
  const [boss] = bossesNear(f.player);
  assert.ok(boss, "the Giant Scarab is in the copy");

  boss.setHitpoints(0);
  tick(f);
  PM.emitNpcDeath({ npc: boss, npcId: BOSS, killer: f.player });
  ticks(f, 7);
  assert.equal(contact.getStage(f.player), 110, "the kill moves contact to 110");

  const fade = watchFade(t, f.player);
  for (let i = 0; i < 60 && !fade.open; i++) await continueChat(f);
  assert.ok(fade.open, "\"Osman leaves the cavern.\" dims the screen");

  const ladder = [x + CAVERN_LADDER.at[0] - CAVERN_LANDING[0], y + CAVERN_LADDER.at[1] - CAVERN_LANDING[1]];
  await f.connection.dispatch([{ type: "object_option", id: CAVERN_LADDER.id, x: ladder[0], y: ladder[1], clickType: 1 }]);
  ticks(f, 10);
  assert.deepEqual(xyz(f.player), CHASM_LANDING, "the climb lands at the chasm");
  assert.equal(fade.open, false, "the dimmed overlay is closed on the real map");
});

test("Contact!: the fight's song reaches the client, and the cavern's again once the scarab is dead", async (t) => {
  const f = actor(t, [2116, 4366, 2]), contact = quest("contact");
  const songs = require("./helpers/song-packets.cjs")(f.player.getSession(), () => core.World.processCycle);
  const heard = () => songs.map((words) => words.replace(/^\d+ /, ""));
  contact.setStage(f.player, 90);
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  songs.length = 0;
  for (let i = 0; i < 200 && contact.getStage(f.player) < 100; i++) await continueChat(f);
  assert.equal(contact.getStage(f.player), 100, "the cut scene ran into the fight");
  // rsprox 242/912011 ticks 2405, 2421 and 2538; 227/00101 ticks 8374, 8416 and 8510. Here 606 is the session's first song, so without fades.
  assert.deepEqual(heard(), ["song 606 0/0/0/0", "song 615 0/60/60/0"]);

  ticks(f, 2);
  const [boss] = bossesNear(f.player);
  boss.setHitpoints(0);
  tick(f);
  PM.emitNpcDeath({ npc: boss, npcId: BOSS, killer: f.player });
  const died = core.World.processCycle;
  ticks(f, 3);
  assert.deepEqual(heard().slice(2), ["song 606 0/60/60/0"]);
  assert.equal(songs[2].split(" ")[0], String(died + 1), "a tick after its death");
});

test("Contact!: back down to the scarab its fight has its song again, and the cavern's once it is dead", async (t) => {
  const f = actor(t, [2116, 4366, 2]), contact = quest("contact");
  const songs = require("./helpers/song-packets.cjs")(f.player.getSession(), () => core.World.processCycle);
  const heard = () => songs.map((words) => words.split(" ")[2]);
  contact.setStage(f.player, 100);
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  songs.length = 0;
  ticks(f, 8);
  assert.deepEqual(heard(), ["615"]);
  const [boss] = bossesNear(f.player);
  boss.setHitpoints(0);
  tick(f);
  PM.emitNpcDeath({ npc: boss, npcId: BOSS, killer: f.player });
  ticks(f, 3);
  assert.deepEqual(heard(), ["615", "606"]);
});

async function encounter(t, stage = 100) {
  const f = actor(t, [2116, 4366, 2]);
  quest("contact").setStage(f.player, stage);
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  ticks(f, 8);
  return f;
}

test("an uncredited scarab death retires just its fight and permits a retry", async (t) => {
  const f = await encounter(t), other = await encounter(t);
  ticks(f, 60);
  const [boss] = bossesNear(f.player);
  const helpers = [...core.World.getNpcs()].filter(n => n?.getOwner() === f.player && [799, 801].includes(n.getId()));
  assert.deepEqual(helpers.map(n => n.getId()).sort(), [799, 801]);
  boss.setHitpoints(0);
  ticks(f, 10);
  assert.deepEqual(xyz(f.player), CHASM_LANDING);
  assert.equal(quest("contact").getStage(f.player), 100);
  assert.equal(bossesNear(other.player).length, 1);
  for (const n of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(n);
  assert.ok(helpers.every(n => !n.isRegistered()));
  await click(f, CHASM_LADDER, CHASM_LADDER.at);
  ticks(f, 8);
  assert.equal(bossesNear(f.player).length, 1);
  assert.notEqual(bossesNear(f.player)[0], boss);
});
