// Run after `yarn build`: node --test tests/hallowed-sepulchre-obelisk.test.cjs
//
// The Magical Obelisk and the ways off a floor, with every plugin loaded and real client bytes, against rsprox.net
// 1862 (T20029-T20052, T22378-T22385) and 3299 (T28397-T28453) and the Wiki's Magical Obelisk page.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("hallowed-sepulchre-obelisk");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const Run = require("../plugins/minigames/hallowedsepulchre/Run.HallowedSepulchre");
const Common = require("../plugins/minigames/hallowedsepulchre/Common.HallowedSepulchre");
const Retrieval = require("../plugins/minigames/hallowedsepulchre/Retrieval.HallowedSepulchre");

const OBELISK = 38451, OBELISK_TILE = [2277, 5982, 1], FLOOR_1_STAIRS = 39622, FLOOR_1_STAIRS_TILE = [2274, 5983, 1];
const SARADOMIN_CAPE = 2412, INFERNAL_CAPE = 21295;
const LOYAL = "<col=229628>The obelisk senses your loyalty to Saradomin and fully restores your energy.";
const FAITHLESS = "The obelisk doesn't respond to your lack of faith.";
const MINIMAP = 6719, FADE_SLOT = (161 << 16) | 1;
let core, engine;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
afterEach(async () => {
  for (const player of [...World.getPlayers()]) {
    if (!player) continue;
    player.getSession().getChannel().close();
    for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  }
});

const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const u8 = (v) => (v & 255).toString(16).padStart(2, "0");
const be = (v) => u8(v >> 8) + u8(v), le = (v) => u8(v) + u8(v >> 8);
const beAdd = (v) => u8(v + 128) + u8(v >> 8), leAdd = (v) => u8(v >> 8) + u8(v + 128);
const OBJECT = [null,
  (id, x, y) => `60${beAdd(x)}${le(y)}00${leAdd(id)}`,
  (id, x, y) => `1c${leAdd(x)}${leAdd(y)}80${be(id)}`,
  (id, x, y) => `2a${le(y)}${le(id)}${leAdd(x)}80`];
const YES = `3e${leAdd(1)}${((219 << 16) | 1).toString(16).padStart(8, "0")}`;

function connect(name) {
  const listeners = [];
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  });
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  return connection;
}

/** On floor 1, its last obstacle behind them, beside the obelisk with 40% energy. */
async function atObelisk(...worn) {
  const connection = connect(`obelisk${next++}`), { player } = connection;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(2400, 5982, true);
  player.moveTo(Common.toLocation(Common.data.lobby.exitTile));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  const skills = player.getSkillManager();
  skills.setMaxLevels(core.Skill.HITPOINTS, 80, false).setCurrentLevel(core.Skill.HITPOINTS, 80, false);
  // At 99 a finished floor's experience brings no level-up jingle.
  skills.setExperience(core.Skill.AGILITY, core.SkillManager.getExperienceForLevel(99)).setMaxLevels(core.Skill.AGILITY, 99, false).setCurrentLevel(core.Skill.AGILITY, 99, false);
  player.getEquipment().resetItems();
  await ticks(2);
  const run = Run.start(player, 0);
  for (let i = 0; i < 12 && !run.running; i++) await ticks(1);
  assert.ok(run.running, "on floor 1");
  run.pause();
  const at = run.area.at(OBELISK_TILE);
  const beside = [[1, 0], [0, 1], [0, -1], [-1, 0]].map(([dx, dy]) => new core.Location(at.getX() + dx, at.getY() + dy, at.getZ()))
    .find((tile) => !core.RegionManager.blocked(tile, run.area));
  player.moveTo(beside);
  worn.forEach((id) => player.getEquipment().setItem(core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new core.Item(id, 1)));
  await ticks(1);
  player.setRunEnergy(40);
  const heard = { sounds: [], songs: [], jingles: [], messages: [] }, sender = player.getPacketSender();
  for (const [method, list] of [["sendSound", heard.sounds], ["sendSong", heard.songs], ["sendJingle", heard.jingles]]) {
    const send = sender[method];
    sender[method] = function (...args) { list.push(args[0]); return send.apply(this, args); };
  }
  const say = player.sendMessage;
  player.sendMessage = function (text, ...rest) { heard.messages.push(text); return say.call(this, text, ...rest); };
  const send = (hex) => connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
  const click = (op, id = OBELISK, tile = OBELISK_TILE) => { const l = run.area.at(tile); return send(OBJECT[op](id, l.getX(), l.getY())); };
  return { player, run, heard, send, click, sender };
}

const energy = (player) => Math.floor(player.getRunEnergy());

test("Activate: an item of Saradomin's restores the energy, a rival's drains it, anything else gets only the refusal", async () => {
  // Every case starts at 40% energy, and a tick or two of standing still adds a little.
  for (const [name, worn, left, hurt, line] of [
    ["a Saradomin cape", [SARADOMIN_CAPE], 100, 0, LOYAL],
    ["a Hallowed ring", [24731], 100, 0, LOYAL],
    ["nothing", [], 40, 0, FAITHLESS],
    ["an infernal cape (recorded, 3299 T28397)", [INFERNAL_CAPE], 40, 0, FAITHLESS],
    ["Ancient mitre: Zaros' items have no effect", [12203], 40, 0, FAITHLESS],
    ["a Saradomin cape and an Ancient mitre", [SARADOMIN_CAPE, 12203], 100, 0, LOYAL],
    ["a Saradomin cape and an Unholy book", [SARADOMIN_CAPE, 3842], 0, 3, FAITHLESS],
    ["an Armadyl crossbow", [11785], 15, 1, FAITHLESS],
    ["a Saradomin cape and a Bandos chestplate", [SARADOMIN_CAPE, 11832], 15, 1, FAITHLESS],
    ["a Saradomin cape and a Book of Balance", [SARADOMIN_CAPE, 3844], 15, 1, FAITHLESS],
    ["a damaged Guthix book", [3843], 15, 1, FAITHLESS],
    ["a Void knight top", [8839], 15, 1, FAITHLESS],
    ["a Staff of Light, which is Saradomin's too", [22296], 100, 0, LOYAL],
  ]) {
    const { player, heard, click } = await atObelisk(...worn);
    await click(1);
    await ticks(5);
    assert.deepEqual(heard.messages, [line], name);
    assert.ok(energy(player) >= left && energy(player) <= left + 3, `${name}: ${energy(player)}% of ${left}%`);
    assert.equal(player.getHitpoints(), 80 - hurt, name);
  }
});

test("the items the cache names without their god count for him: every id of the Wiki's lists", async () => {
  // Painted in a player-owned house or with a kit, and the unblessed symbol (Wiki: Saradomin, Zamorak and Guthix, Affiliated items).
  const painted = {
    saradomin: [1716, 8674, 8488, 8706, 22183, 8738, 8770, 22151, 23332],
    zamorak: [8680, 8494, 8712, 22189, 8744, 8776, 22157, 23334],
    guthix: [8660, 8474, 8692, 22169, 8724, 8756, 22137, 23330],
  };
  const { player, heard, click } = await atObelisk();
  for (const [god, line, left, hurt] of [["saradomin", LOYAL, 100, 0], ["zamorak", FAITHLESS, 0, 3], ["guthix", FAITHLESS, 15, 1]]) {
    for (const id of painted[god]) {
      const name = `${god} ${id} ${core.ItemDefinition.forId(id).getName()}`;
      player.getEquipment().resetItems();
      player.getEquipment().setItem(core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new core.Item(id, 1));
      player.setHitpoints(80);
      player.setRunEnergy(40);
      heard.messages.length = 0;
      await click(1);
      await ticks(5);
      assert.deepEqual(heard.messages, [line], name);
      assert.ok(energy(player) >= left && energy(player) <= left + 3, `${name}: ${energy(player)}% of ${left}%`);
      assert.equal(player.getHitpoints(), 80 - hurt, name);
    }
  }
  // No god's: the same helm in another crest and the plain scimitar; and what the Wiki's Saradomin page says the obelisk does not take:
  // Initiate and Proselyte hauberks, the Castle Wars hood, cloak and banner, and the prayer book.
  for (const id of [8464, 1333, 5575, 9674, 4513, 4514, 4037, 10890]) {
    player.getEquipment().resetItems();
    player.getEquipment().setItem(core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new core.Item(id, 1));
    player.setRunEnergy(40);
    await click(1);
    await ticks(5);
    assert.ok(energy(player) < 50, String(id));
  }
});

test("Activate pressed again during the prayer answers once", async () => {
  const { player, heard, click } = await atObelisk(3842);
  await click(1);
  await ticks(2);
  await click(1);
  await ticks(6);
  assert.deepEqual(heard.messages, [FAITHLESS]);
  assert.equal(player.getHitpoints(), 77);
  await click(1);
  await ticks(5);
  assert.equal(player.getHitpoints(), 74, "and a later one counts again");
});

test("the obelisk's hit can kill, and the Stranger then holds what the death loses", async () => {
  const { player, run, click } = await atObelisk(3842);
  player.getInventory().resetItems();
  for (const id of [4151, 11802, 11840, 1127]) player.getInventory().add(new core.Item(id, 1));
  player.setHitpoints(3);
  await click(1);
  await ticks(16);
  assert.ok(run.ended);
  assert.ok(player.getHitpoints() > 0, "back alive");
  assert.match(JSON.stringify(player.getAttribute(Retrieval.ATTR)), /"id":1127\b/);
});

test("a crystal shard clicked again during its teleport costs no second one, and the next teleport does", async () => {
  const SHARD = 24709, { player, send } = await atObelisk();
  const op = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((n) => ItemActionPacketListener.resolveInventoryWidgetAction(SHARD, n)?.option === "Activate");
  const activate = () => send(u8([23, 25, 31, 63, 69, 11, 14, 19, 20, 84][op - 1]) + "00950000" + be(0) + be(SHARD));
  player.getInventory().resetItems();
  player.getInventory().add(new core.Item(SHARD, 5));
  await activate();
  await activate();
  await ticks(1);
  await activate();
  await ticks(4);
  assert.equal(Run.runOf(player), null);
  assert.equal(player.getInventory().getAmount(SHARD), 4);
  assert.ok(player.getLocation().equals(Common.toLocation(Common.data.lobby.shardTile)));
  await ticks(3);
  const again = Run.start(player, 0);
  for (let i = 0; i < 12 && !again.running; i++) await ticks(1);
  await activate();
  await ticks(5);
  assert.equal(player.getInventory().getAmount(SHARD), 3, "and the next one counts again");
});

test("a rival's penalty does not follow the player out of the Sepulchre", async () => {
  const { player, click } = await atObelisk(3842);
  await click(1);
  await ticks(1);
  player.moveTo(new core.Location(3222, 3218, 0));
  await ticks(5);
  assert.equal(player.getHitpoints(), 80);
  assert.ok(energy(player) >= 40);
});

test("Exit: the lobby stays black until the fade in a tick later, and the energy is restored", async () => {
  const { player, run, heard, send, click, sender } = await atObelisk(SARADOMIN_CAPE);
  await click(2);
  await ticks(2);
  await send(YES);
  const seen = [];
  const mount = sender.mountSubInterface;
  let fades = [];
  sender.mountSubInterface = function (slot, group, type, options) {
    if (group === 174) fades.push(options.postScripts[0].args.join());
    return mount.apply(this, arguments);
  };
  for (let i = 0; i < 6; i++) {
    await ticks(1);
    seen.push({ run: Run.runOf(player) === run, minimap: sender.getVarbit(MINIMAP), fades, fade: sender.getSubInterfaceAt(FADE_SLOT)?.groupId === 174, });
    fades = [];
  }
  const row = (on, minimap, shown, fade) => ({ run: on, minimap, fades: shown, fade });
  assert.deepEqual(seen, [
    row(true, 0, ["0,255,0,0,50"], true),
    row(true, 2, [], true),
    row(false, 2, [], true),
    row(false, 0, ["0,0,0,255,50"], true),
    row(false, 0, [], true),
    row(false, 0, [], false),
  ]);
  assert.match(heard.messages[0], /You have completed Floor 1/);
  assert.equal(heard.messages.at(-1), "The obelisk teleports you back to the lobby of the Hallowed Sepulchre.");
  assert.ok(player.getLocation().equals(Common.toLocation(Common.data.lobby.exitTile)));
  assert.equal(energy(player), 100, "Wiki: the restore also happens on leaving");
  assert.deepEqual(heard.jingles, []);
  assert.ok(!heard.songs.includes(147));
});

test("Quick-exit restores only with an item of Saradomin's alone, and takes nothing for a rival's", async () => {
  for (const [worn, left] of [[[SARADOMIN_CAPE], 100], [[], 40], [[SARADOMIN_CAPE, 3842], 40]]) {
    const { player, click } = await atObelisk(...worn);
    await click(3);
    await ticks(6);
    assert.equal(Run.runOf(player), null);
    assert.ok(energy(player) >= left && energy(player) <= left + 3, `${worn}: ${energy(player)}%`);
    assert.equal(player.getHitpoints(), 80);
  }
});

test("a fade another scene puts up as the player arrives stays", async () => {
  const { player, sender, click } = await atObelisk();
  await click(3);
  for (let i = 0; i < 8 && Run.runOf(player); i++) await ticks(1);
  const other = sender.mountSubInterface(FADE_SLOT, 174, 1);
  await ticks(5);
  assert.equal(sender.getSubInterfaceAt(FADE_SLOT), other);
  assert.equal(sender.getVarbit(MINIMAP), 0);
});

test("moved away as they arrive in the lobby: the fade and the minimap still come back", async () => {
  const { player, sender, click } = await atObelisk();
  await click(3);
  for (let i = 0; i < 8 && Run.runOf(player); i++) await ticks(1);
  player.moveTo(new core.Location(3222, 3218, 0));
  await ticks(4);
  assert.equal(sender.getSubInterfaceAt(FADE_SLOT), undefined);
  assert.equal(sender.getVarbit(MINIMAP), 0);
});

test("the floor stairs play no jingle and no silence: in both recordings those are the league's and the grid's pop-up", async () => {
  const { player, run, heard, click } = await atObelisk();
  player.moveTo(run.area.at([2276, 5984, 1]));
  await ticks(1);
  await click(1, FLOOR_1_STAIRS, FLOOR_1_STAIRS_TILE);
  for (let i = 0; i < 14 && run.floorNumber !== 2; i++) await ticks(1);
  await ticks(3);
  assert.equal(run.floorNumber, 2);
  assert.match(heard.messages[0], /You have completed Floor 1/);
  assert.deepEqual(heard.jingles, []);
  assert.ok(!heard.songs.includes(147));
  assert.ok(heard.songs.includes(Common.data.songs.inside));
});
