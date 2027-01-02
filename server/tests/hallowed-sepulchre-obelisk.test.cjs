// Run after `yarn build`: node --test tests/hallowed-sepulchre-obelisk.test.cjs
//
// The Magical Obelisk and the ways off a floor, with every plugin loaded and real client bytes, against rsprox.net
// 1862 (T20029-T20052, T22378-T22385) and 3299 (T28397-T28453) and the Wiki's Magical Obelisk page. A rival's item is from a
// maintainer's recording that isn't public (local 1000598, Leagues V, Guthix's items): T20705-T20708, T21895-T21897 and T23223-T23225.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("hallowed-sepulchre-obelisk");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, afterEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const Run = require("../plugins/minigames/hallowedsepulchre/Run.HallowedSepulchre");
const Common = require("../plugins/minigames/hallowedsepulchre/Common.HallowedSepulchre");
const Retrieval = require("../plugins/minigames/hallowedsepulchre/Retrieval.HallowedSepulchre");

const OBELISK = 38451, OBELISK_TILE = [2277, 5982, 1], FLOOR_1_STAIRS = 39622, FLOOR_1_STAIRS_TILE = [2274, 5983, 1];
const SARADOMIN_CAPE = 2412, INFERNAL_CAPE = 21295, UNHOLY_BOOK = 3842, GUTHIX_BOOK = 3844;
const LOYAL = "<col=229628>The obelisk senses your loyalty to Saradomin and fully restores your energy.";
const FAITHLESS = "The obelisk doesn't respond to your lack of faith.";
const RIVAL = "<col=e00a19>The obelisk senses your loyalty to another god and steals some of your energy from you.";
const RIVAL_SOUND = 1659, RIVAL_GRAPHIC = "76 at 128", LOYAL_SOUND = 2655, ARRIVAL_SOUND = 200;
const EXITED = "The obelisk teleports you back to the lobby of the Hallowed Sepulchre.";
const MINIMAP = 6719, FADE_SLOT = (161 << 16) | 1;
let core, engine, exit;
/** What each player's client is sent of itself: the tile, and the angle it turns to, if any. */
const views = new Map();
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  PM.createApi("ObeliskViews").onCustomEvent("network:sync-views", ({ player, players }) => {
    const own = players.find((view) => view.index === player.getIndex());
    if (own) views.get(player)?.push({ x: own.x, y: own.y, angle: own.faceDirection });
  });
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
beforeEach((t) => {
  // The process lives on after a server stop, so it may not end and the world keeps its objects and NPCs.
  exit = t.mock.method(process, "exit", () => {});
  t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
  t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
});
afterEach(async () => {
  Server.shuttingDown = false;
  GameConstants.PLAYER_PERSISTENCE.resumeSaves();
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
/** Op `op` of a widget, as the client sends it. */
const widget = (op, group, child, slot, item) => u8([23, 25, 31, 63, 69, 11, 14, 19, 20, 84][op - 1]) + be(group) + be(child) + be(slot) + be(item);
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
  const heard = { sounds: [], effects: [], songs: [], jingles: [], messages: [], graphics: [] }, sender = player.getPacketSender();
  for (const [method, list] of [["sendSound", heard.sounds], ["sendSong", heard.songs], ["sendJingle", heard.jingles]]) {
    const send = sender[method];
    sender[method] = function (...args) { list.push(args[0]); return send.apply(this, args); };
  }
  // Every sound the client gets, whoever sends it: its id and delay.
  const effect = sender.sendSoundEffect;
  sender.sendSoundEffect = function (id, loops, delay, ...rest) { heard.effects.push([id, delay]); return effect.call(this, id, loops, delay, ...rest); };
  const draw = player.performGraphic;
  player.performGraphic = function (graphic) { if (graphic) heard.graphics.push(`${graphic.getId()} at ${graphic.getHeight()}`); return draw.call(this, graphic); };
  const say = player.sendMessage;
  player.sendMessage = function (text, ...rest) { heard.messages.push(text); return say.call(this, text, ...rest); };
  const send = (hex) => connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
  const click = (op, id = OBELISK, tile = OBELISK_TILE) => { const l = run.area.at(tile); return send(OBJECT[op](id, l.getX(), l.getY())); };
  /** Wields an item of the pack, and takes the shield off, by their own clicks. */
  const wield = (id) => {
    const op = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((n) => /^(Wield|Wear)$/.test(ItemActionPacketListener.resolveInventoryWidgetAction(id, n)?.option));
    return send(widget(op, 149, 0, player.getInventory().getSlotForItemId(id), id));
  };
  const unshield = () => send(widget(1, 387, 20, 65535, 65535));
  return { player, run, heard, send, click, sender, wield, unshield };
}

const isHurt = ([id]) => (id >= 518 && id <= 521) || id === 509 || id === 510;
const energy = (player) => Math.floor(player.getRunEnergy());

test("Activate: an item of Saradomin's restores the energy, a rival's drains it with its own answer, anything else gets only the refusal", async () => {
  // Every case starts at 40% energy, and a tick or two of standing still adds a little.
  for (const [name, worn, left, hurt, line] of [
    ["a Saradomin cape", [SARADOMIN_CAPE], 100, 0, LOYAL],
    ["a Hallowed ring", [24731], 100, 0, LOYAL],
    ["nothing", [], 40, 0, FAITHLESS],
    ["an infernal cape (recorded, 3299 T28397)", [INFERNAL_CAPE], 40, 0, FAITHLESS],
    ["Ancient mitre: Zaros' items have no effect", [12203], 40, 0, FAITHLESS],
    ["a Saradomin cape and an Ancient mitre", [SARADOMIN_CAPE, 12203], 100, 0, LOYAL],
    ["a Saradomin cape and an Unholy book", [SARADOMIN_CAPE, 3842], 0, 3, RIVAL],
    ["an Armadyl crossbow", [11785], 15, 1, RIVAL],
    ["a Saradomin cape and a Bandos chestplate", [SARADOMIN_CAPE, 11832], 15, 1, RIVAL],
    ["a Saradomin cape and a Book of Balance", [SARADOMIN_CAPE, 3844], 15, 1, RIVAL],
    ["a damaged Guthix book", [3843], 15, 1, RIVAL],
    ["a Void knight top", [8839], 15, 1, RIVAL],
    ["a Staff of Light, which is Saradomin's too", [22296], 100, 0, LOYAL],
  ]) {
    const { player, heard, click } = await atObelisk(...worn);
    await click(1);
    await ticks(5);
    assert.deepEqual(heard.messages, [line], name);
    assert.deepEqual(heard.sounds.filter((id) => id === RIVAL_SOUND || id === LOYAL_SOUND), { [LOYAL]: [LOYAL_SOUND], [RIVAL]: [RIVAL_SOUND], [FAITHLESS]: [] }[line], name);
    assert.deepEqual(heard.graphics, { [LOYAL]: ["1237 at 92"], [RIVAL]: [RIVAL_GRAPHIC], [FAITHLESS]: [] }[line], name);
    assert.ok(energy(player) >= left && energy(player) <= left + 3, `${name}: ${energy(player)}% of ${left}%`);
    assert.equal(player.getHitpoints(), 80 - hurt, name);
  }
});

test("Activate with a rival's item on, tick by tick: the prayer, and two ticks later the line, the graphic, the sound, the hit and the energy together", async () => {
  const { player, heard, click } = await atObelisk(GUTHIX_BOOK);
  const prayers = [];
  const perform = player.performAnimation;
  player.performAnimation = function (animation) { prayers.push(animation.getId()); return perform.call(this, animation); };
  await click(1);
  const rows = [];
  for (let i = 0; i < 6; i++) {
    for (const list of [heard.messages, heard.sounds, heard.graphics, prayers]) list.length = 0;
    const had = player.getRunEnergy();
    await ticks(1);
    rows.push({ prayed: prayers.includes(Common.seq("pray")), lines: [...heard.messages], sounds: [...heard.sounds], graphics: [...heard.graphics], hp: player.getHitpoints(), took: had - player.getRunEnergy() > 20 });
  }
  const prayer = rows.findIndex((row) => row.prayed);
  assert.ok(prayer >= 0, "prayed");
  const quiet = { prayed: false, lines: [], sounds: [], graphics: [], took: false };
  assert.deepEqual(rows[prayer + 1], { ...quiet, hp: 80 });
  assert.deepEqual(rows[prayer + 2], { ...quiet, hp: 79, lines: [RIVAL], sounds: [RIVAL_SOUND], graphics: [RIVAL_GRAPHIC], took: true });
  for (const row of rows.slice(prayer + 3)) assert.deepEqual(row, { ...quiet, hp: 79 });
});

/**
 * Takes an Unholy book off, or puts it on over a Saradomin cape, `at` ticks from now, and waits for the obelisk's answer.
 * Returns whether the book was on as the tick of the answer began: a click of that same tick is handled after it.
 */
async function swapBook(ctx, off, at, answered) {
  const { player, unshield, wield } = ctx;
  let held = null;
  for (let i = 0; i < 9; i++) {
    if (i === at) await (off ? unshield() : wield(UNHOLY_BOOK));
    const on = player.getEquipment().getItems()[5]?.getId() === UNHOLY_BOOK;
    await ticks(1);
    if (held === null && answered()) held = on;
  }
  assert.notEqual(held, null, "answered");
  assert.equal(player.getEquipment().getItems()[5]?.getId() === UNHOLY_BOOK, !off, "the book went on or off");
  return held;
}
async function withBook(off) {
  const ctx = await atObelisk(...(off ? [UNHOLY_BOOK] : [SARADOMIN_CAPE]));
  ctx.player.getInventory().resetItems();
  if (!off) ctx.player.getInventory().add(new core.Item(UNHOLY_BOOK, 1));
  return ctx;
}

test("Activate: what is worn at the answer decides, whenever the item went on or off", async () => {
  for (const off of [true, false]) {
    const seen = new Set();
    // From the tick after the click: wielding at once takes the place of the click on the obelisk.
    for (let at = 1; at <= 5; at++) {
      const ctx = await withBook(off), { player, heard, click } = ctx;
      await click(1);
      const answers = () => heard.messages.filter((line) => [LOYAL, RIVAL, FAITHLESS].includes(line));
      const held = await swapBook(ctx, off, at, () => answers().length > 0);
      seen.add(held);
      const name = `${off ? "off" : "on"} after ${at}`;
      assert.deepEqual(answers(), [held ? RIVAL : off ? FAITHLESS : LOYAL], name);
      assert.equal(player.getHitpoints(), held ? 77 : 80, name);
      assert.ok(held ? energy(player) <= 6 : energy(player) >= (off ? 40 : 100), `${name}: ${energy(player)}%`);
    }
    assert.equal(seen.size, 2, "both before and after the answer");
  }
});

test("the rival's hit is heard once, in the player's own voice at delay 20, and only when it takes something", async () => {
  for (const [name, worn, male, hp, voices] of [
    ["Guthix's (recorded)", [GUTHIX_BOOK], true, 80, [518, 519, 520, 521]],
    ["Zamorak's", [UNHOLY_BOOK], true, 80, [518, 519, 520, 521]],
    ["a hit that kills", [UNHOLY_BOOK], true, 3, [518, 519, 520, 521]],
    ["body type B", [GUTHIX_BOOK], false, 80, [509, 510]],
    ["Saradomin's", [SARADOMIN_CAPE], true, 80, null],
    ["no god's item", [], true, 80, null],
  ]) {
    const { player, heard, click } = await atObelisk(...worn);
    player.getAppearance().isMale = () => male;
    player.setHitpoints(hp);
    await click(1);
    let at = null;
    for (let i = 0; i < 6; i++) {
      heard.effects.length = 0;
      heard.messages.length = 0;
      await ticks(1);
      const hurt = heard.effects.filter(isHurt), answered = heard.messages.includes(RIVAL);
      if (answered) at = i;
      assert.equal(hurt.length, answered ? 1 : 0, `${name}, tick ${i}: ${JSON.stringify(heard.effects)}`);
      if (answered) {
        assert.ok(voices.includes(hurt[0][0]), `${name}: ${hurt[0][0]}`);
        assert.equal(hurt[0][1], 20, name);
      }
    }
    assert.equal(at !== null, voices !== null, name);
  }
});

test("dying during the prayer: one death, and the respawn's full energy stays", async () => {
  for (let at = 0; at <= 4; at++) {
    const { player, click } = await atObelisk(UNHOLY_BOOK);
    await click(1);
    await ticks(at);
    player.setHitpoints(0);
    for (let i = 0; i < 20; i++) { await ticks(1); assert.ok(player.getRunEnergy() >= 0); }
    assert.equal(player.getHitpoints(), 80, `after ${at}`);
    assert.equal(energy(player), 100, `after ${at}`);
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
  for (const [god, line, left, hurt] of [["saradomin", LOYAL, 100, 0], ["zamorak", RIVAL, 0, 3], ["guthix", RIVAL, 15, 1]]) {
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
  for (let i = 0; i < 2; i++) {
    await ticks(1);
    await click(1);
  }
  assert.deepEqual(heard.messages, [], "every click so far was during the prayer");
  await ticks(3);
  assert.deepEqual(heard.messages, [RIVAL]);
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
  const { player, heard, click } = await atObelisk(3842);
  await click(1);
  await ticks(1);
  player.moveTo(new core.Location(3222, 3218, 0));
  await ticks(5);
  assert.deepEqual(heard.messages.filter((line) => /obelisk/.test(line)), [], "and no line says it took something");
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

test("Exit and Quick-exit turn the player north as they arrive in the lobby", async () => {
  const NORTH = 1024, [x, y] = Common.data.lobby.exitTile;
  for (const quick of [false, true]) {
    for (const worn of [[SARADOMIN_CAPE], [], [GUTHIX_BOOK]]) {
      const ctx = await atObelisk(...worn), { player, run } = ctx, name = `${quick ? "Quick-exit" : "Exit"} with ${worn}`;
      await wayOut(ctx, quick);
      const sent = [];
      views.set(player, sent);
      for (let i = 0; i < 8 && !run.ended; i++) { sent.length = 0; await ticks(1); }
      assert.ok(run.ended, name);
      assert.deepEqual(sent, [{ x, y, angle: NORTH }], name);
      // The turn is sent once: walking on is the player's own.
      sent.length = 0;
      await ticks(3);
      assert.ok(sent.every(({ angle }) => angle === undefined), name);
      views.delete(player);
    }
  }
});

/** The way out by Exit or Quick-exit: the clicks, up to where the run is leaving. */
async function wayOut({ click, send }, quick) {
  await click(quick ? 3 : 2);
  if (quick) return;
  await ticks(2);
  await send(YES);
}

test("Exit and Quick-exit: on the arrival tick an item of Saradomin's restores the energy and a rival's takes it, each with its two sounds, and no hit, line or graphic", async () => {
  for (const quick of [false, true]) {
    for (const [worn, start, left, sound] of [
      [[SARADOMIN_CAPE], 40, 100, LOYAL_SOUND], [[], 40, 40, LOYAL_SOUND], [[12203], 40, 40, LOYAL_SOUND], [[22296], 40, 100, LOYAL_SOUND],
      [[GUTHIX_BOOK], 40, 15, RIVAL_SOUND], [[11785], 40, 15, RIVAL_SOUND], [[SARADOMIN_CAPE, 11832], 40, 15, RIVAL_SOUND],
      [[SARADOMIN_CAPE, UNHOLY_BOOK], 40, 0, RIVAL_SOUND], [[UNHOLY_BOOK], 100, 0, RIVAL_SOUND], [[GUTHIX_BOOK], 10, 0, RIVAL_SOUND],
    ]) {
      const name = `${quick ? "Quick-exit" : "Exit"} with ${worn} at ${start}%`;
      const at = await atObelisk(...worn), { player, run, heard } = at;
      await wayOut(at, quick);
      player.setRunEnergy(start);
      let arrival = null;
      for (let i = 0; i < 8; i++) {
        heard.effects.length = 0;
        const had = player.getRunEnergy();
        await ticks(1);
        const arrived = arrival === null && Run.runOf(player) !== run;
        if (arrived) {
          arrival = i;
          // A tick of standing still adds a little.
          assert.ok(player.getRunEnergy() >= left && player.getRunEnergy() <= left + 1.5, `${name}: ${player.getRunEnergy()}%`);
        } else assert.ok(player.getRunEnergy() >= had, `${name}: only the arrival takes`);
        assert.deepEqual(heard.effects, arrived ? [[sound, 0], [ARRIVAL_SOUND, 0]] : [], `${name}, tick ${i}`);
      }
      assert.equal(arrival, quick ? 3 : 2, name);
      assert.equal(player.getHitpoints(), 80, name);
      assert.deepEqual(heard.graphics, [], name);
      assert.deepEqual(heard.messages.filter((line) => /obelisk/.test(line)), [EXITED], name);
    }
  }
});

test("Exit and Quick-exit: what is worn on arrival decides, whenever the item went on or off", async () => {
  for (const quick of [false, true]) {
    for (const off of [true, false]) {
      const seen = new Set();
      for (let at = quick ? 1 : 0; at <= 4; at++) {
        const ctx = await withBook(off), { player, run } = ctx;
        await wayOut(ctx, quick);
        const held = await swapBook(ctx, off, at, () => run.ended);
        seen.add(held);
        assert.ok(held ? energy(player) <= 7 : off ? energy(player) >= 40 && energy(player) < 60 : energy(player) === 100,
          `${quick ? "Quick-exit" : "Exit"}, ${off ? "off" : "on"} after ${at}: ${energy(player)}%`);
        assert.equal(player.getHitpoints(), 80);
      }
      assert.equal(seen.size, 2, "both before and after the arrival");
    }
  }
});

test("Exit or Quick-exit clicked again on the way out takes nothing twice", async () => {
  for (const quick of [false, true]) {
    for (const op of [2, 3]) {
      // Exit clicked in the very tick of Quick-exit takes its place, and asks first.
      for (let at = quick ? 1 : 0; at <= 3; at++) {
        const ctx = await atObelisk(GUTHIX_BOOK), { player, run, heard, click } = ctx;
        await wayOut(ctx, quick);
        player.setRunEnergy(90);
        await ticks(at);
        if (run.ended) continue;
        await click(op);
        await ticks(8 - at);
        const name = `${quick ? "Quick-exit" : "Exit"}, then op ${op} after ${at}`;
        assert.ok(run.ended, name);
        assert.ok(energy(player) >= 65 && energy(player) <= 70, `${name}: ${energy(player)}%`);
        assert.equal(heard.sounds.filter((id) => id === RIVAL_SOUND).length, 1, name);
      }
    }
  }
});

test("Activate and leaving around each other: each answers at most once, and a prayer the arrival overtakes takes nothing more", async () => {
  const seen = new Set();
  for (const first of ["Activate", "Quick-exit"]) {
    for (let at = 1; at <= 4; at++) {
      const { player, run, heard, click } = await atObelisk(GUTHIX_BOOK);
      player.setRunEnergy(90);
      await click(first === "Activate" ? 1 : 3);
      await ticks(at);
      if (run.ended) continue;
      await click(first === "Activate" ? 3 : 1);
      await ticks(10);
      const name = `${first}, the other after ${at}`;
      const answers = heard.messages.filter((line) => line === RIVAL).length;
      seen.add(answers);
      assert.ok(run.ended, name);
      assert.ok(answers <= 1, name);
      assert.equal(player.getHitpoints(), 80 - answers, name);
      assert.equal(heard.sounds.filter((id) => id === RIVAL_SOUND).length, answers + 1, name);
      const left = 90 - 25 * (answers + 1);
      assert.ok(energy(player) >= left && energy(player) <= left + 6, `${name}: ${energy(player)}% of ${left}%`);
    }
  }
  assert.deepEqual([...seen].sort(), [0, 1]);
});

// Exit and Quick-exit ignore a click on the way out; Activate does not, and its late answer then plays 2655 again in the lobby. On live Exit
// has the player busy from the tick after its question opens until the tick after the arrival (varbit 12393: 1862 T20046-T20050, T20949-T20953,
// T22379-T22383). Quick-exit in 3299 sends no such varbit, and no recording shows an Activate there.
test("Activate clicked on the way out does not play the obelisk's sound a second time in the lobby", async () => {
  for (const quick of [false, true]) {
    for (let at = quick ? 1 : 0; at <= 2; at++) {
      const ctx = await atObelisk(SARADOMIN_CAPE), { run, heard, click } = ctx;
      await wayOut(ctx, quick);
      await ticks(at);
      assert.ok(!run.ended, "still on the way out");
      await click(1);
      await ticks(10);
      assert.ok(run.ended);
      const name = `${quick ? "Quick-exit" : "Exit"}, Activate ${at} ticks later`;
      assert.deepEqual(heard.effects, [[LOYAL_SOUND, 0], [ARRIVAL_SOUND, 0]], name);
    }
  }
});

test("Activate clicked on the way out, or on the arrival tick, adds nothing to the arrival: no second sound, hit, line or graphic", async () => {
  for (const quick of [false, true]) {
    const arrived = quick ? 4 : 3;
    for (const [worn, sound] of [[[SARADOMIN_CAPE], LOYAL_SOUND], [[GUTHIX_BOOK], RIVAL_SOUND], [[UNHOLY_BOOK], RIVAL_SOUND], [[], LOYAL_SOUND]]) {
      for (let at = quick ? 1 : 0; at <= arrived; at++) {
        const ctx = await atObelisk(...worn), { player, run, heard, send } = ctx;
        // Asked for now: once they have arrived the floor is gone.
        const obelisk = run.area.at(OBELISK_TILE);
        await wayOut(ctx, quick);
        await ticks(at);
        assert.equal(run.ended, at === arrived);
        await send(OBJECT[1](OBELISK, obelisk.getX(), obelisk.getY()));
        await ticks(8);
        const name = `${quick ? "Quick-exit" : "Exit"} with ${worn}, Activate after ${at}`;
        assert.deepEqual(heard.effects, [[sound, 0], [ARRIVAL_SOUND, 0]], name);
        assert.deepEqual(heard.messages.filter((line) => /obelisk/.test(line)), [EXITED], name);
        assert.deepEqual(heard.graphics, [], name);
        assert.equal(player.getHitpoints(), 80, name);
      }
    }
  }
});

test("Activate clicked as the player takes the stairs down still answers", async () => {
  const { player, run, heard, click } = await atObelisk(SARADOMIN_CAPE);
  player.moveTo(run.area.at([2276, 5984, 1]));
  await ticks(1);
  await click(1, FLOOR_1_STAIRS, FLOOR_1_STAIRS_TILE);
  for (let i = 0; i < 6 && !run.transitioning; i++) await ticks(1);
  assert.ok(run.transitioning);
  await click(1);
  await ticks(8);
  assert.ok(heard.messages.includes(LOYAL));
  assert.equal(energy(player), 100);
});

test("logging out: the energy is taken if they arrived first, and only then", async () => {
  for (const quick of [false, true]) {
    const seen = new Set();
    for (let at = 0; at <= 4; at++) {
      const ctx = await atObelisk(GUTHIX_BOOK), { player, run, heard } = ctx;
      await wayOut(ctx, quick);
      await ticks(at);
      player.getSession().getChannel().close();
      for (let i = 0; i < 20 && player.isRegistered(); i++) await ticks(1);
      const arrived = heard.messages.includes(EXITED);
      seen.add(arrived);
      await ticks(4);
      const saved = GameConstants.PLAYER_PERSISTENCE.load(player.getUsername()).getRunEnergy();
      const name = `${quick ? "Quick-exit" : "Exit"}, out after ${at}: ${saved}%`;
      assert.ok(run.ended, name);
      assert.ok(arrived ? saved >= 15 && saved < 20 : saved >= 40, name);
      assert.equal(heard.sounds.filter((id) => id === RIVAL_SOUND).length, arrived ? 1 : 0, name);
    }
    assert.equal(seen.size, 2, "both before and after the arrival");
  }
});

test("dying on the way out: the energy is never below none, and the respawn's full energy stays", async () => {
  for (const quick of [false, true]) {
    for (let at = 0; at <= 3; at++) {
      const ctx = await atObelisk(UNHOLY_BOOK), { player, run } = ctx;
      await wayOut(ctx, quick);
      await ticks(at);
      player.setHitpoints(0);
      let lowest = 100;
      for (let i = 0; i < 16; i++) { await ticks(1); lowest = Math.min(lowest, player.getRunEnergy()); }
      assert.ok(run.ended);
      assert.ok(player.getHitpoints() > 0, "back alive");
      assert.ok(lowest >= 0);
      assert.equal(energy(player), 100);
    }
  }
});

/** The server stops; `cancel` calls the stop off before anything is saved for good. */
async function stop(cancel) {
  const reasons = [], error = console.error;
  exit.mock.resetCalls();
  if (cancel) console.error = () => {};
  try {
    await Server.gracefulShutdown("test", "exit", { onCancelled: (reason) => reasons.push(reason), afterPersist: () => { if (cancel) throw new Error("called off"); } });
  } finally { console.error = error; }
  assert.equal(reasons.length, cancel ? 1 : 0);
  assert.equal(exit.mock.callCount() > 0, !cancel);
}

test("a server stop on the way out: called off, the arrival takes the energy once; completed, the save has it untouched until the arrival", async () => {
  for (const quick of [false, true]) {
    for (let at = 0; at <= 3; at++) {
      const ctx = await atObelisk(GUTHIX_BOOK), { player, run, heard } = ctx;
      await wayOut(ctx, quick);
      await ticks(at);
      await stop(true);
      await ticks(8 - at);
      const name = `${quick ? "Quick-exit" : "Exit"}, stop after ${at}`;
      assert.ok(run.ended, name);
      assert.ok(energy(player) >= 15 && energy(player) <= 20, `${name}: ${energy(player)}%`);
      assert.equal(heard.sounds.filter((id) => id === RIVAL_SOUND).length, 1, name);
    }
    for (let at = 0; at <= 4; at++) {
      const ctx = await atObelisk(GUTHIX_BOOK), { player, run } = ctx;
      await wayOut(ctx, quick);
      await ticks(at);
      const arrived = run.ended;
      await stop(false);
      const saved = GameConstants.PLAYER_PERSISTENCE.load(player.getUsername()).getRunEnergy();
      assert.ok(arrived ? saved < 20 : saved >= 40, `${quick ? "Quick-exit" : "Exit"}, stopped after ${at}: ${saved}%`);
      Server.shuttingDown = false;
      GameConstants.PLAYER_PERSISTENCE.resumeSaves();
    }
  }
});

test("a logout or a server stop during the prayer: the penalty is whole or not there, and a stop called off changes nothing", async () => {
  for (const end of ["logout", "stop", "called off"]) {
    const seen = new Set();
    for (let at = 0; at <= 4; at++) {
      const { player, heard, click } = await atObelisk(GUTHIX_BOOK);
      await click(1);
      await ticks(at);
      if (end === "logout") {
        player.getSession().getChannel().close();
        for (let i = 0; i < 20 && player.isRegistered(); i++) await ticks(1);
      } else await stop(end === "called off");
      if (end !== "stop") await ticks(6);
      const answered = heard.messages.includes(RIVAL);
      seen.add(answered);
      const saved = end === "called off" ? player : GameConstants.PLAYER_PERSISTENCE.load(player.getUsername());
      const name = `${end} after ${at}: ${saved.getRunEnergy()}%`;
      assert.ok(answered ? saved.getRunEnergy() >= 15 && saved.getRunEnergy() < 20 : saved.getRunEnergy() >= 40, name);
      assert.equal(player.getHitpoints(), answered ? 79 : 80, name);
      Server.shuttingDown = false;
      GameConstants.PLAYER_PERSISTENCE.resumeSaves();
    }
    assert.deepEqual([...seen].sort(), end === "called off" ? [true] : [false, true], end);
  }
});

test("the arrival's sounds are for a player who arrives: a logout, a death and a server stop around that tick", async () => {
  const ours = ([id]) => [RIVAL_SOUND, LOYAL_SOUND, ARRIVAL_SOUND].includes(id);
  for (const quick of [false, true]) {
    // A rival's 1659 around the same acts is in the tests above.
    const worn = quick ? INFERNAL_CAPE : SARADOMIN_CAPE, arrival = quick ? 3 : 2;
    for (const end of ["logout", "death", "stop", "called off"]) {
      const seen = new Set();
      for (let at = arrival - 1; at <= arrival + 1; at++) {
        const ctx = await atObelisk(worn), { player, run, heard } = ctx;
        const name = `${quick ? "Quick-exit" : "Exit"}, ${end} after ${at}`;
        await wayOut(ctx, quick);
        await ticks(at);
        seen.add(run.ended);
        if (end === "logout") player.getSession().getChannel().close();
        else if (end === "death") player.setHitpoints(0);
        else await stop(end === "called off");
        for (let i = 0; i < 5 && end !== "stop"; i++) {
          const there = player.isRegistered(), had = heard.effects.filter(ours).length;
          await ticks(1);
          if (!there) assert.equal(heard.effects.filter(ours).length, had, `${name}: gone`);
        }
        // Dying, they still arrive, as before: the death itself takes longer.
        const arrived = heard.messages.includes(EXITED);
        assert.deepEqual(heard.effects.filter(ours), arrived ? [[LOYAL_SOUND, 0], [ARRIVAL_SOUND, 0]] : [], name);
        if (end === "called off" || end === "death") assert.ok(arrived && run.ended, name);
        Server.shuttingDown = false;
        GameConstants.PLAYER_PERSISTENCE.resumeSaves();
      }
      assert.equal(seen.size, 2, `${end}: both before and after the arrival`);
    }
  }
});

test("the stairs back up at a floor's start answer nothing that is worn", async () => {
  for (const worn of [UNHOLY_BOOK, SARADOMIN_CAPE, INFERNAL_CAPE]) {
    for (const quick of [false, true]) {
      const { player, run, heard, send } = await atObelisk(worn);
      const ids = [Common.data.returnStairs].flat();
      let stairs = null;
      const [sx, sy] = run.variant.start;
      for (let dx = -6; dx <= 6 && !stairs; dx++) for (let dy = -6; dy <= 6 && !stairs; dy++) for (const z of [run.variant.start[2] ?? 0]) {
        stairs = run.area.getTemplateObjects(run.area.at([sx + dx, sy + dy, z])).find((object) => ids.includes(object.getId())) ?? null;
      }
      assert.ok(stairs, "the stairs by the start tile");
      player.moveTo(run.area.at(run.variant.start));
      await ticks(1);
      player.setRunEnergy(40);
      const at = stairs.getLocation();
      await send(OBJECT[quick ? 2 : 1](stairs.getId(), at.getX(), at.getY()));
      if (!quick) {
        for (let i = 0; i < 8; i++) await ticks(1);
        await send(YES);
      }
      heard.effects.length = 0;
      for (let i = 0; i < 12 && !run.ended; i++) await ticks(1);
      assert.ok(run.ended, `left by the stairs, ${quick}`);
      assert.ok(energy(player) >= 40 && energy(player) < 60, `${energy(player)}%`);
      await ticks(3);
      assert.deepEqual(heard.effects, [], "the stairs are silent");
    }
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
