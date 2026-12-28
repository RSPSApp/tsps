// Run after `yarn build`: node --test tests/diary-area-gates.test.cjs
// The Mining Guild's amethyst cave (Belona's access, Elite Falador Diary) and the red chinchompa hunting ground
// (hard Western Provinces Diary), walked with decoded move, object and dialogue packets on the active map.
// The refusal's ticks are rsprox 3239 (1641-1646) and 792 (16714-16716).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { SqlitePlayerPersistence } = require("../plugins/persistence/SqlitePlayerPersistence.plugin");

/** The save store's own JSON writing and reading, without its database. */
const SAVES = SqlitePlayerPersistence.prototype;

const CAVE_ACCESS = "mining-guild:amethyst-cave";
const BELONA = 7719;
const REFUSAL = "Hey, you! You're not allowed in there! Come speak to me first.";
const GRANT = "And you truly are a friend of Falador. Well done on completing the Elite Falador Achievement Diary. Go on in, you may access the cave.";
const NOT_YET = "You don't seem like you're quite there yet. Come speak to me again once you have completed the Elite Falador Achievement Diary.";
const EXPERT_REFUSAL = "Sorry, but only those who've completed the hard set of the Western Provinces tasks may enter my private hunting ground.";

let core;
let next = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [[3015, 9724], [2527, 2893], [2532, 9293]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function visitor(t, x, y, { diaries = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const name = `diarygate${next++}`;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); });
  if (diaries) PM.emitCustomEvent("diary:complete-all", { player });
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.getSession().setPlayer(player);
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets());
  const texts = [];
  const sender = player.getPacketSender();
  const sendString = sender.sendString;
  sender.sendString = function (...args) { texts.push(...args.filter((arg) => typeof arg === "string")); return sendString.apply(this, args); };
  player.moveTo(new core.Location(x, y, 0));
  player.setNeedsPlacement(false);
  return { player, connection, texts };
}

const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY()];
const said = ({ texts }, line) => texts.some((text) => text.replaceAll("<br>", " ").includes(line));

async function send(visit, packet, ticks) {
  await visit.connection.dispatch([packet]);
  const trail = [];
  for (let i = 0; i < ticks; i++) { core.World.process(); trail.push(at(visit)); }
  return trail;
}
const walk = (visit, x, y, ticks, run = true) => send(visit, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run }, ticks);
const click = (visit, id, x, y, ticks) => send(visit, { type: "object_option", id, x, y, clickType: 1 }, ticks);

test("Belona turns a runner back: into the mouth, back to 3015 on the next tick, her line on the one after", async (t) => {
  const visit = visitor(t, 3015, 9724);
  await visit.connection.dispatch([{ type: "move", worldX: 3008, worldY: 9722, modifierFlags: 0, run: true }]);
  const trail = [];
  for (let i = 0; i < 4; i++) { core.World.process(); trail.push([...at(visit), said(visit, REFUSAL)]); }
  assert.deepEqual(trail, [[3013, 9724, false], [3015, 9724, false], [3015, 9724, true], [3015, 9724, true]]);
  await walk(visit, 3017, 9722, 4);
  assert.deepEqual(at(visit), [3017, 9722], "free to walk on afterwards");
});

test("a walker is turned back from the first tile, on either row of the mouth", async (t) => {
  for (const y of [9724, 9725]) {
    const visit = visitor(t, 3015, y);
    assert.deepEqual(await walk(visit, 3014, y, 3, false), [[3014, y], [3015, y], [3015, y]]);
    assert.ok(said(visit, REFUSAL));
  }
});

test("clicks made while being turned back don't get past Belona", async (t) => {
  const visit = visitor(t, 3015, 9724);
  await walk(visit, 3008, 9722, 1);
  await walk(visit, 3008, 9722, 1);
  await walk(visit, 3008, 9722, 6);
  assert.deepEqual(at(visit), [3015, 9724]);
});

test("a player who comes back online on the mouth's own tiles is turned back from them too", async (t) => {
  const visit = visitor(t, 3013, 9724);
  await walk(visit, 3008, 9722, 5);
  assert.deepEqual(at(visit), [3015, 9724]);
  assert.ok(said(visit, REFUSAL));
});

test("the diary alone doesn't open the cave; access from Belona does, both ways", async (t) => {
  const visit = visitor(t, 3016, 9724, { diaries: true });
  await walk(visit, 3008, 9722, 4);
  assert.deepEqual(at(visit), [3015, 9724]);
  visit.player.setAttribute(CAVE_ACCESS, true);
  await walk(visit, 3008, 9722, 6);
  assert.deepEqual(at(visit), [3008, 9722]);
  await walk(visit, 3017, 9724, 7);
  assert.deepEqual(at(visit), [3017, 9724]);
});

test("a player inside without access can stay and walk out", async (t) => {
  const visit = visitor(t, 3010, 9724);
  await walk(visit, 3008, 9722, 3);
  assert.deepEqual(at(visit), [3008, 9722]);
  await walk(visit, 3017, 9724, 7);
  assert.deepEqual(at(visit), [3017, 9724]);
  assert.equal(said(visit, REFUSAL), false);
});

/** Ticks spent west of 3015, and how often Belona's line opened, over `ticks`. */
async function tries(visit, packet, ticks) {
  const trail = await send(visit, packet, ticks);
  const steps = trail.filter(([x], i) => x < 3015 && (i === 0 || trail[i - 1][0] >= 3015)).length;
  const lines = visit.texts.filter((text) => text.replaceAll("<br>", " ").includes(REFUSAL)).length;
  return { steps, lines, end: trail.at(-1) };
}

test("following someone inside: one walk back and one line", async (t) => {
  const inside = visitor(t, 3010, 9724);
  const visit = visitor(t, 3016, 9724);
  core.World.process();
  const packet = { type: "player_option", index: inside.player.getIndex(), option: 3 };
  assert.deepEqual(await tries(visit, packet, 20), { steps: 1, lines: 1, end: [3015, 9724] });
  assert.ok(visit.player.getFollowing() === null);
});

test("clicking a crystal inside: one walk back and one line", async (t) => {
  const visit = visitor(t, 3016, 9724);
  const [id, x, y] = [11389, 3010, 9727];
  const object = core.World.findCacheObject(visit.player, id, new core.Location(x, y, 0));
  assert.ok(object, "the crystal is on the map");
  assert.deepEqual(await tries(visit, { type: "object_option", id, x, y, clickType: 1 }, 20), { steps: 1, lines: 1, end: [3015, 9724] });
});

test("access is kept by a save and load, and a player who has not asked loads without it", async (t) => {
  for (const [granted, end] of [[true, 3008], [false, 3015]]) {
    const saved = visitor(t, 3016, 9724, { diaries: true });
    if (granted) await askForCave(saved, GRANT);
    const record = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(saved.player), SAVES.replacer.bind(SAVES)), SAVES.reviver.bind(SAVES));
    const loaded = visitor(t, 3016, 9724);
    SAVES.hydratePlayerSave(record).applyToPlayer(loaded.player);
    loaded.player.moveTo(new core.Location(3016, 9724, 0));
    loaded.player.setNeedsPlacement(false);
    assert.equal(loaded.player.getAttribute(CAVE_ACCESS), granted);
    await walk(loaded, 3008, 9722, 6);
    assert.equal(at(loaded)[0], end);
  }
});

const CONTINUE = { 193: 0, 229: 4 };
/** Talks to Belona until `line` shows, choosing the options that lead to the cave. */
async function askForCave(visit, line) {
  PM.emitCustomEvent("npc-dialogue:start", { player: visit.player, npcId: BELONA, handled: false });
  for (let i = 0; i < 40 && !said(visit, line); i++) {
    const options = core.MultiChatboxPrompt.getPending(visit.player)?.options.map((option) => String(option.text ?? option));
    const choice = options ? options.findIndex((text) => /What can you offer me|access to the cave/.test(text)) : -1;
    if (options) {
      assert.ok(choice >= 0, options.join(" / "));
      await visit.connection.dispatch([{ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: choice + 1 }]);
    } else {
      for (const id of [231, 217]) await visit.connection.dispatch([{ type: "dialogue_continue", widgetId: (id << 16) | (CONTINUE[id] ?? 5), childIndex: -1 }]);
    }
    core.World.process();
  }
  assert.ok(said(visit, line), line);
}

test("Belona gives access in her dialogue once the Elite Falador Diary is complete", async (t) => {
  const without = visitor(t, 3016, 9724);
  await askForCave(without, NOT_YET);
  assert.equal(without.player.getAttribute(CAVE_ACCESS) === true, false);

  const holder = visitor(t, 3016, 9724, { diaries: true });
  await askForCave(holder, GRANT);
  assert.equal(holder.player.getAttribute(CAVE_ACCESS), true);
  await walk(holder, 3008, 9722, 6);
  assert.deepEqual(at(holder), [3008, 9722]);
});

test("the hunting ground's cave needs the hard Western Provinces Diary to go in, and nothing to go out", async (t) => {
  const without = visitor(t, 2529, 2890);
  await click(without, 19039, 2525, 2893, 6);
  assert.deepEqual(at(without), [2527, 2893]);
  assert.ok(said(without, EXPERT_REFUSAL));

  const holder = visitor(t, 2529, 2890, { diaries: true });
  await click(holder, 19039, 2525, 2893, 6);
  assert.deepEqual(at(holder), [2532, 9293]);
  assert.equal(said(holder, EXPERT_REFUSAL), false);

  const inside = visitor(t, 2529, 9293);
  await click(inside, 19037, 2533, 9293, 6);
  assert.deepEqual(at(inside), [2527, 2893]);
});
