// From server after yarn build. Real queued replies, plugin hooks, and a cancelled shutdown.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("misthalin-windows");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = `\\\\.\\pipe\\misthalin-${process.pid}`;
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
const { TaskManager } = require("../dist/game/task/TaskManager");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { InterfaceLayoutDefinitionLoader } = require("../dist/game/definition/loader/impl/InterfaceLayoutDefinitionLoader");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

let core, engine, quest, next = 0;
const MAIN = (161 << 16) | 16, CHAT = (162 << 16) | 568;
const PIANO = 554, PANEL = 555, MESSAGE = 229, NOTES = 70, BANK = 12;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  new ShopDefinitionLoader().load();
  new InterfaceLayoutDefinitionLoader().load();
  core.ShopManager.initialize();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {};
  quest = QuestRuntime.getRegisteredQuests().find(q => q.key === "misthalin_mystery");
});
afterEach(async () => {
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  await GameConstants.PLAYER_PERSISTENCE.flush();
});

async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  assert.equal(player.isRegistered(), false);
}

function connect(name, save) {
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
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  return { name, connection, player: connection.player };
}

/** A new player at `stage`, or with a null stage the one `name` already has saved. */
async function actor(stage = 75, name = "mmtest" + next++) {
  const { player, connection } = connect(name, GameConstants.PLAYER_PERSISTENCE.load(name) ?? null);
  PM.emitCustomEvent("account:skip-onboarding", { player });
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  player.getInventory().resetItems();
  if (stage !== null) quest.setStage(player, stage);
  await engine.run();
  await engine.run();
  PM.emitCustomEvent("account:skip-onboarding", { player });
  sender.sendInterfaceRemoval();
  const mount = (target = MAIN) => sender.getSubInterfaceAt(target);
  const click = async (...packets) => {
    await connection.dispatch(packets);
    connection.processTurnPackets();
  };
  function object(objectId) {
    const object = new core.GameObject(objectId, player.getLocation().clone(), 10, 0);
    const definition = core.ObjectDefinition.forPlayer(objectId, player);
    assert.equal(PM.emitObjectInteraction({ player, object, objectId, definition,
      location: object.getLocation(), clickType: 1, handled: false }), true);
  }
  function piano() {
    object(core.ObjectIdentifiers.PIANO_9);
    assert.equal(mount()?.groupId, PIANO);
  }
  function fireplace() {
    object(core.ObjectIdentifiers.FIREPLACE_24);
    assert.equal(mount(CHAT)?.groupId, MESSAGE);
  }
  return { name, player, connection, sender, mount, click, object, piano, fireplace };
}

const button = (groupId, childId) => ({ type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1 });
const key = child => button(PIANO, child);
const answer = () => button(MESSAGE, 4);
const resume = () => ({ type: "dialogue_continue", widgetId: (MESSAGE << 16) | 4, childIndex: -1 });
const dead = () => [21, 22, 25, 21].map(key);

/** What the server decodes from the frame a client sends: opcode, component, then the packet's own fields. */
const decode = (hex) => decodeClientPackets(Buffer.from(hex, "hex"));
const component = (groupId, childId) => groupId.toString(16).padStart(4, "0") + childId.toString(16).padStart(4, "0");
const BUTTON_FRAMES = {
  "IF_BUTTON": (...at) => decode("0d" + component(...at)),
  "IF_BUTTON1": (...at) => decode("17" + component(...at) + "ffffffff"),
  "IF_BUTTONX op 1": (...at) => decode("5b" + component(...at) + "ffffffff01"),
};
// RESUME_PAUSEBUTTON on 229:4. The first two are the native packet, the last the browser's own.
const RESUME_FRAMES = [["3eff7f00e50004", 65535], ["3e008400e50004", 4], ["fc00e50004ffff", 65535]];

/** The welcome screen is up, so that a click on Play sends the game window again. */
async function atWelcomeScreen(f) {
  f.player.setAttribute("account:onboarded", false);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  await new Promise(resolve => setImmediate(resolve));
}

test("a queued D belongs to the old keyboard, even after reopening on the same tile", async () => {
  const f = await actor();
  f.piano();
  await f.connection.dispatch([key(21)]);
  f.piano();
  const fresh = f.mount();
  await f.click(...dead().slice(0, 3));
  assert.equal(f.mount(), fresh);
  assert.equal(quest.getStage(f.player), 75);
  await f.click(key(28));
  assert.equal(quest.getStage(f.player), 80);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.EMERALD_KEY_2), 0);
});

test("an old note close cannot dismiss the bank", async () => {
  const f = await actor(70);
  const itemId = core.ItemIdentifiers.NOTES_6;
  f.player.getInventory().adds(itemId, 1);
  await f.click({ type: "inventory_action", widgetId: 149 << 16, itemId, slot: 0, option: "Read" });
  assert.equal(f.mount()?.groupId, NOTES);
  await f.connection.dispatch([button(NOTES, 104)]);
  f.sender.sendInterface(BANK);
  const bank = f.mount();
  f.connection.processTurnPackets();
  assert.equal(f.mount(), bank);
  assert.equal(f.player.getInventory().getAmount(itemId), 1);
  assert.equal(quest.getStage(f.player), 75);
});

for (const [label, group, open] of [
  ["equipment stats", 84, f => f.click(...decode("5b01830001ffffffff01"))],
  ["XP drops setup", 137, f => f.click(...decode("1900a00006ffffffff"))],
  ["a bank", BANK, f => f.player.getBank(0).open()],
]) test(`Read on a note replaces ${label} and the quest goes on`, async () => {
  const f = await actor(70);
  const itemId = core.ItemIdentifiers.NOTES_6;
  f.player.getInventory().adds(itemId, 1);
  await open(f);
  assert.equal(f.mount()?.groupId, group);
  // IF_BUTTONX op 2 on backpack slot 0, which is the note's Read.
  await f.click(...decode("5b" + component(149, 0) + "0000" + itemId.toString(16).padStart(4, "0") + "02"));
  assert.equal(f.mount()?.groupId, NOTES);
  assert.equal(f.player.getInterfaceId(), NOTES);
  assert.equal(quest.getStage(f.player), 75);
  await f.click(...BUTTON_FRAMES.IF_BUTTON1(NOTES, 104));
  assert.equal(f.mount(), undefined);
  assert.equal(f.player.getInterfaceId(), -1);
  assert.equal(f.sender.isBusyModal(), false);
  if (group !== BANK) assert.equal(f.sender.getVarbit(12393), 0);
  f.piano();
  await f.click(...dead());
  assert.equal(quest.getStage(f.player), 80);
});

for (const [label, change] of [
  ["cancelled teleport", p => { p.setTeleporting(true); p.setTeleporting(false); }],
  ["zero HP", p => p.setHitpoints(0)],
  ["unregistered", p => p.setRegistered(false)],
]) test("the final D cannot solve after " + label, async () => {
  const f = await actor();
  f.piano();
  await f.click(...dead().slice(0, 3));
  await f.connection.dispatch([key(21)]);
  change(f.player);
  try {
    f.connection.processTurnPackets();
    assert.equal(quest.getStage(f.player), 75);
  } finally {
    f.player.setRegistered(true);
    f.player.setHitpoints(10);
  }
});

// Windows with a status or a side panel of their own. The trade and the duel need the second player.
const SIDE = (161 << 16) | 74;
const both = (f, other, ask) => { ask(f.player, other.player); ask(other.player, f.player); };
const SIDED = {
  "a bank": f => f.player.getBank(0).open(),
  "a deposit box": f => PM.emitCustomEvent("bank:open-deposit-box", { player: f.player }),
  "a shop": f => core.ShopManager.open(f.player, 0),
  "a trade": (f, other) => both(f, other, (from, to) => from.getTrading().requestTrade(to)),
  "a duel": async (f, other) => {
    for (const [i, { player }] of [f, other].entries()) player.moveTo(new core.Location(3366 + i, 3270, 0));
    await engine.run();
    both(f, other, require("../plugins/minigames/DuelArena.plugin")._test.legacyChallenge);
  },
  "the price checker": f => f.click(...decode("5b01830003ffffffff01")),
  "equipment stats": f => f.click(...decode("5b01830001ffffffff01")),
  "the Grand Exchange": f => require("../plugins/interface/GrandExchange.plugin")._test.openGrandExchange({ player: f.player }),
};
const USES = {
  // A click on the backpack offers the item there, so no note can be read over the Grand Exchange.
  "a note read": [70, 75, ["the Grand Exchange"], async (f, open) => {
    await open();
    await f.click(...decode("5b" + component(149, 0) + "0000" + core.ItemIdentifiers.NOTES_6.toString(16).padStart(4, "0") + "02"));
    assert.equal(f.mount()?.groupId, NOTES);
    await f.click(button(NOTES, 104));
  }],
  "the piano played": [75, 80, [], async (f, open) => { await open(); f.piano(); await f.click(...dead()); }],
  // The equipment tab's two open beside the message; the rest need a click in the world, which closes it, and a bank ends it.
  "the switches flipped": [100, 105, ["a bank", "a deposit box", "a shop", "a trade", "a duel", "the Grand Exchange"], async (f, open) => {
    f.fireplace();
    await open();
    await f.click(...decode("3eff7f00e50004"));
    for (const child of [19, 3, 11, 23, 7, 15]) await f.click(button(PANEL, child));
  }],
};
for (const [use, [stage, next, without, play]] of Object.entries(USES)) for (const [label, open] of Object.entries(SIDED)) {
  if (!without.includes(label)) test(`${use} over ${label} leaves nothing of it behind`, async () => {
    const f = await actor(stage), other = await actor();
    f.player.getInventory().adds(core.ItemIdentifiers.NOTES_6, 1);
    await play(f, async () => {
      await open(f, other);
      assert.ok(f.mount()?.groupId > 0, `${label} is open`);
    });
    assert.deepEqual({ stage: quest.getStage(f.player), status: f.player.getStatus(), busy: f.player.busy(), main: f.mount()?.groupId,
      side: f.mount(SIDE)?.groupId, window: f.player.getInterfaceId(), notes: f.player.getInventory().getAmount(core.ItemIdentifiers.NOTES_6) },
    { stage: next, status: 0, busy: false, main: undefined, side: undefined, window: -1, notes: 1 });
  });
}

/** A bot in the world, with the input queue the player SDK gives it. `watched`: its session has a frame tap. */
async function botActor(watched) {
  const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const bot = new Player(new BotPlayerSession(), new core.Location(3222, 3218, 0));
  bot.setUsername("mmbot" + next++);
  bot.setPlayerBot(true);
  bot.setAttribute("bot-skip-persistence", true);
  assert.equal(World.getPlayers().add(bot), true);
  for (let i = 0; i < 4 && bot.isNeedsPlacement(); i++) await engine.run();
  bot.needsPlacement = false;
  bot.setRegistered(true);
  if (watched) bot.getSession().addFrameTap(() => {});
  assert.equal(bot.isUnwatchedBot(), !watched);
  assert.equal(core.attachBotInput(bot), true);
  const click = async (...packets) => {
    assert.equal(core.dispatchClientMessages(bot, packets), true);
    await new Promise(resolve => setImmediate(resolve));
    await engine.run();
  };
  const object = objectId => {
    const at = new core.GameObject(objectId, bot.getLocation().clone(), 10, 0);
    PM.emitObjectInteraction({ player: bot, object: at, objectId, definition: core.ObjectDefinition.forPlayer(objectId, bot),
      location: at.getLocation(), clickType: 1, handled: false });
  };
  const remove = () => { TaskManager.cancelTasks(bot); World.getPlayers().remove(bot); };
  return { player: bot, click, object, remove };
}

test("a bot nobody watches reads a note, plays the piano and flips the switches", async () => {
  const { player: bot, click, object, remove } = await botActor(false);
  try {
    const itemId = core.ItemIdentifiers.NOTES_6;
    quest.setStage(bot, 70);
    bot.getInventory().adds(itemId, 1);
    await click({ type: "inventory_action", widgetId: 149 << 16, itemId, slot: bot.getInventory().getSlotForItemId(itemId), option: "Read" });
    assert.deepEqual([quest.getStage(bot), bot.getInterfaceId()], [75, NOTES]);
    await click(button(NOTES, 104));
    assert.equal(bot.getInterfaceId(), -1);
    object(core.ObjectIdentifiers.PIANO_9);
    await click(key(21), key(22));
    await click(key(34));
    await click(key(25), key(21));
    assert.deepEqual([quest.getStage(bot), bot.getInterfaceId()], [75, -1], "a closed keyboard takes no keys");
    object(core.ObjectIdentifiers.PIANO_9);
    await click(...dead());
    assert.deepEqual([quest.getStage(bot), bot.getInterfaceId()], [80, -1]);
    quest.setStage(bot, 100);
    bot.getPacketSender().sendInterfaceRemoval();
    object(core.ObjectIdentifiers.FIREPLACE_24);
    await click(resume());
    assert.equal(bot.getInterfaceId(), PANEL);
    for (const child of [19, 3, 11, 23, 7, 15]) await click(button(PANEL, child));
    assert.deepEqual([quest.getStage(bot), bot.getInterfaceId()], [105, -1]);
  } finally {
    remove();
  }
});

/** Every turn of one visit to the puzzles, pressed with the client's own bytes: what each leaves of the stage and the window. */
async function puzzleVisit({ player, click, object }) {
  const seen = [], itemId = core.ItemIdentifiers.NOTES_6;
  const turn = async (label, ...packets) => {
    await click(...packets);
    seen.push([label, quest.getStage(player), player.getInterfaceId()]);
  };
  const keys = (...children) => children.flatMap(child => BUTTON_FRAMES.IF_BUTTON1(PIANO, child));
  const gems = (...children) => children.flatMap(child => BUTTON_FRAMES.IF_BUTTON1(PANEL, child));
  const open = objectId => { player.getPacketSender().sendInterfaceRemoval(); object(objectId); };
  const { PIANO_9, FIREPLACE_24 } = core.ObjectIdentifiers;
  const walk = () => {
    const hex = value => value.toString(16).padStart(2, "0"), at = player.getLocation(), x = at.getX() + 1, y = at.getY();
    return decode("10" + hex(y >> 8) + hex((y + 128) & 255) + "00" + hex(x >> 8) + hex((x + 128) & 255) + "8000");
  };
  quest.setStage(player, 70);
  player.getInventory().resetItems();
  player.getInventory().adds(itemId, 1);
  await turn("note read", ...decode("5b" + component(149, 0) + "0000" + itemId.toString(16).padStart(4, "0") + "02"));
  await turn("note closed twice", ...BUTTON_FRAMES.IF_BUTTON1(NOTES, 104), ...BUTTON_FRAMES.IF_BUTTON1(NOTES, 104));
  open(PIANO_9);
  await turn("wrong tune", ...keys(20, 22, 25, 21));
  open(PIANO_9);
  await turn("three keys", ...keys(21, 22, 25));
  await turn("Escape", ...decode("37"));
  await turn("the last key after Escape", ...keys(21));
  open(PIANO_9);
  await turn("three keys again", ...keys(21, 22, 25));
  const from = player.getLocation().clone();
  await turn("walk", ...walk());
  assert.equal(player.getLocation().equals(from), false, "the walk click moves the player");
  await turn("the last key after the walk", ...keys(21));
  open(PIANO_9);
  await turn("the tune with its last key twice", ...keys(21, 22, 25, 21, 21));
  quest.setStage(player, 100);
  open(FIREPLACE_24);
  await turn("Continue twice", ...decode("3eff7f00e50004"), ...decode("3eff7f00e50004"));
  await turn("wrong switches", ...gems(3, 19, 11, 23, 7, 15));
  open(FIREPLACE_24);
  await turn("Continue", ...decode("3eff7f00e50004"));
  await turn("the switches, the last one twice", ...gems(19, 3, 11, 23, 7, 15, 15));
  return seen;
}
const VISIT = [
  ["note read", 75, NOTES], ["note closed twice", 75, -1],
  ["wrong tune", 75, -1], ["three keys", 75, PIANO], ["Escape", 75, -1], ["the last key after Escape", 75, -1],
  ["three keys again", 75, PIANO], ["walk", 75, -1], ["the last key after the walk", 75, -1],
  ["the tune with its last key twice", 80, -1],
  ["Continue twice", 100, PANEL], ["wrong switches", 100, -1], ["Continue", 100, PANEL],
  ["the switches, the last one twice", 105, -1],
];
for (const [label, make] of [
  ["a player", async () => {
    const f = await actor(70);
    const click = async (...packets) => { await f.connection.dispatch(packets); await engine.run(); };
    return { player: f.player, click, object: f.object, remove() {} };
  }],
  ["a watched bot", () => botActor(true)],
  ["a bot nobody watches", () => botActor(false)],
]) test(`the puzzles play the same for ${label}`, async () => {
  const visitor = await make();
  try {
    assert.deepEqual(await puzzleVisit(visitor), VISIT);
  } finally {
    visitor.remove();
  }
});

test("a note read again and closed in the same tick closes", async () => {
  const f = await actor(70), itemId = core.ItemIdentifiers.NOTES_6;
  const read = { type: "inventory_action", widgetId: 149 << 16, itemId, slot: 0, option: "Read" };
  f.player.getInventory().adds(itemId, 1);
  await f.click(read);
  assert.equal(f.mount()?.groupId, NOTES);
  await f.click(read, button(NOTES, 104));
  assert.equal(f.mount(), undefined);
  assert.equal(f.player.getInterfaceId(), -1);
});

/** Play goes on under each of these, all but the prompt pressed with the client's own bytes. */
const ZADIMUS = 610, DOSSIER = 9589, BULLROARER = 716;
const use = (itemId, op) => f => {
  const inventory = f.player.getInventory();
  if (!inventory.getAmount(itemId)) inventory.adds(itemId, 1);
  const slot = inventory.getSlotForItemId(itemId).toString(16).padStart(4, "0");
  return f.click(...decode("5b" + component(149, 0) + slot + itemId.toString(16).padStart(4, "0") + "0" + op));
};
const HOLDS = { "a corpse buried": use(ZADIMUS, 1), "a dossier read": use(DOSSIER, 2), "a bullroarer swung": use(BULLROARER, 2) };
const BESIDE = { ...HOLDS,
  "an amount prompt": f => f.sender.sendEnterAmountPrompt("Amount"),
  "a busy write": f => f.sender.sendVarbit(12393, 0),
};
for (const [label, open] of Object.entries(BESIDE)) test(`the keyboard and the switches answer after ${label}`, async () => {
  const f = await actor();
  f.piano();
  await f.click(...BUTTON_FRAMES.IF_BUTTON1(PIANO, 21));
  await open(f);
  for (const child of [22, 25, 21]) await f.click(...BUTTON_FRAMES.IF_BUTTON1(PIANO, child));
  assert.equal(quest.getStage(f.player), 80);
  const g = await actor(100);
  g.fireplace();
  await g.click(...decode("3eff7f00e50004"));
  await open(g);
  for (const child of [19, 3, 11, 23, 7, 15]) await g.click(...BUTTON_FRAMES.IF_BUTTON1(PANEL, child));
  assert.equal(quest.getStage(g.player), 105);
});

for (const [label, open] of Object.entries(HOLDS)) test(`a note, the piano and the fireplace open after ${label}`, async () => {
  const f = await actor(70), itemId = core.ItemIdentifiers.NOTES_6;
  await open(f);
  await use(itemId, 2)(f);
  assert.equal(f.mount()?.groupId, NOTES);
  assert.equal(quest.getStage(f.player), 75);
  await open(f);
  f.piano();
  quest.setStage(f.player, 100);
  await open(f);
  f.fireplace();
});

for (const [label, open] of Object.entries({
  "equipment stats": f => f.click(...decode("5b01830001ffffffff01")),
  "the XP drops setup": f => f.click(...decode("1900a00006ffffffff")),
  "an amount prompt": BESIDE["an amount prompt"],
})) test(`Continue on the fireplace message opens the switches with ${label} opened over it`, async () => {
  const f = await actor(100);
  f.fireplace();
  await open(f);
  assert.equal(f.mount(CHAT)?.groupId, MESSAGE);
  await f.click(...decode("3eff7f00e50004"));
  assert.equal(f.mount()?.groupId, PANEL);
  assert.equal(f.sender.getVarbit(12393), 0);
  for (const child of [19, 3, 11, 23, 7, 15]) await f.click(...BUTTON_FRAMES.IF_BUTTON1(PANEL, child));
  assert.equal(quest.getStage(f.player), 105);
});

test("only an intact Continue opens the switches, then only six fresh presses solve", async () => {
  const f = await actor(100);
  f.fireplace();
  const message = f.mount(CHAT);
  for (const invalid of [{ ...answer(), groupId: 239 }, { ...answer(), widgetId: (239 << 16) | 15 },
      { ...answer(), childId: 5 }, { ...answer(), slot: 0 }, { ...answer(), slot: -2 }]) {
    await f.click(invalid);
    assert.equal(f.mount(CHAT), message);
    assert.notEqual(f.mount()?.groupId, PANEL);
  }
  await f.click(answer());
  assert.equal(f.mount()?.groupId, PANEL);
  const switches = [19, 3, 11, 23, 7, 15].map(child => button(PANEL, child));
  await f.click({ ...switches[0], slot: 0 }, ...switches.slice(0, 5));
  assert.equal(f.mount()?.groupId, PANEL);
  await f.click(switches[5]);
  assert.equal(quest.getStage(f.player), 105);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.SAPPHIRE_KEY_2), 0);
});

test("Play redraws the fireplace line, a queued answer cannot open its panel", async () => {
  const f = await actor(100);
  await atWelcomeScreen(f);
  f.fireplace();
  const old = f.mount(CHAT);
  await f.connection.dispatch([button(378, 72), resume()]);
  f.connection.processTurnPackets();
  assert.notEqual(f.mount(CHAT), old);
  assert.equal(f.mount(CHAT)?.groupId, MESSAGE);
  await f.click(resume());
  assert.equal(f.mount()?.groupId, PANEL);
});

test("a bank over the message survives its old Continue", async () => {
  const f = await actor(100);
  f.fireplace();
  await f.connection.dispatch([resume()]);
  f.sender.sendInterface(BANK);
  const bank = f.mount();
  f.connection.processTurnPackets();
  assert.equal(f.mount(), bank);
  assert.equal(quest.getStage(f.player), 100);
});

test("closing a puzzle does not remove an unrelated overlay or handle a side tab", async () => {
  const f = await actor();
  f.piano();
  const target = (161 << 16) | 77;
  f.sender.sendSubInterface(target, 77, 1);
  const overlay = f.mount(target);
  for (const packet of [button(239, 15), button(161, 62)]) {
    const event = { player: f.player, packet, handled: false };
    PM.emitCustomEvent("player:input", event);
    assert.equal(event.handled, false);
  }
  await f.click(key(34));
  assert.equal(f.mount(), undefined);
  assert.equal(f.mount(target), overlay);
});

test("a reply queued on a replaced fireplace message cannot advance another message", async () => {
  const f = await actor(100);
  f.fireplace();
  await f.connection.dispatch([resume()]);
  const other = {};
  f.sender.withChatboxOwner(other, () => core.StatementDialogue.send(f.player, "Another message"));
  const replacement = f.mount(CHAT);
  f.connection.processTurnPackets();
  assert.equal(f.mount(CHAT), replacement);
  assert.equal(f.sender.getChatboxOwner(), other);
  assert.notEqual(f.mount()?.groupId, PANEL);
});

test("the logout hook retires an outstanding piano attempt", async () => {
  const f = await actor();
  f.piano();
  await f.click(...dead().slice(0, 3));
  await f.connection.dispatch([key(21)]);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.connection.processTurnPackets();
  assert.equal(quest.getStage(f.player), 75);
  assert.notEqual(f.mount()?.groupId, PIANO);
});

test("a cancelled shutdown leaves an open attempt as it is", async t => {
  const f = await actor(), inv = f.player.getInventory(), I = core.ItemIdentifiers;
  for (const id of [I.KNIFE, I.TINDERBOX, I.NOTES_6, I.MANOR_KEY_2, I.RUBY_KEY_2,
      I.UNCUT_RUBY, I.UNCUT_EMERALD, I.UNCUT_SAPPHIRE]) inv.adds(id, 1);
  inv.adds(I.BUCKET, inv.getFreeSlots());
  assert.equal(inv.getFreeSlots(), 0);
  const items = () => inv.getValidItems().map(item => [item.getId(), item.getAmount()]);
  const before = items();
  f.piano();
  await f.click(...dead().slice(0, 3));
  await f.connection.dispatch([key(21)]);
  const overlay = (161 << 16) | 77;
  f.sender.sendSubInterface(overlay, 77, 1);
  const original = f.mount(overlay);
  const reasons = [];
  const exit = t.mock.method(process, "exit", () => {});
  const report = console.error;
  t.mock.method(console, "error", (message, ...args) => {
    if (message === "[shutdown] afterPersist hook failed; shutdown cancelled." && args[0]?.message === "cancel test") return;
    report(message, ...args);
  });
  await Server.gracefulShutdown("test", "exit", {
    afterPersist() { throw new Error("cancel test"); }, onCancelled(reason) { reasons.push(reason); },
  });
  assert.deepEqual(reasons, ["cancel test"]);
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(f.mount()?.groupId, PIANO);
  f.connection.processTurnPackets();
  assert.equal(quest.getStage(f.player), 80, "the fourth key still counts");
  assert.deepEqual(items(), before);
  assert.equal(f.mount(overlay), original);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

for (const [hex, childIndex] of RESUME_FRAMES) test(`the Continue ${hex} opens the switches and closes its message`, async () => {
  const f = await actor(100);
  f.fireplace();
  const packets = decode(hex);
  assert.deepEqual(packets, [{ type: "dialogue_continue", widgetId: (MESSAGE << 16) | 4, childIndex }]);
  await f.click(...packets);
  assert.equal(f.mount()?.groupId, PANEL);
  assert.equal(f.mount(CHAT), undefined);
  assert.equal(f.player.getDialogueManager().isActive(), false);
});

test("a Continue on another child is refused and leaves the message up", async () => {
  const f = await actor(100);
  f.fireplace();
  const message = f.mount(CHAT), packets = decode("3e008700e50004");
  assert.equal(packets[0].childIndex, 7);
  await f.click(...packets);
  assert.equal(f.mount(CHAT), message);
  assert.equal(f.mount(), undefined);
  await f.click(resume());
  assert.equal(f.mount()?.groupId, PANEL);
});

for (const [name, frame] of Object.entries(BUTTON_FRAMES)) test(`every puzzle button works as a decoded ${name}`, async () => {
  const f = await actor(70);
  const itemId = core.ItemIdentifiers.NOTES_6;
  f.player.getInventory().adds(itemId, 1);
  await f.click({ type: "inventory_action", widgetId: 149 << 16, itemId, slot: 0, option: "Read" });
  assert.equal(f.mount()?.groupId, NOTES);
  await f.click(...frame(NOTES, 104));
  assert.equal(f.mount(), undefined);

  f.piano();
  await f.click(...frame(PIANO, 34));
  assert.equal(f.mount(), undefined);
  for (const [first, last] of [[20, 23], [24, 27], [28, 31], [32, 33]]) {
    f.piano();
    for (let child = first; child <= last; child++) {
      const messages = [], send = f.player.sendMessage;
      f.player.sendMessage = text => { messages.push(text); return send.call(f.player, text); };
      await f.click(...frame(PIANO, child));
      f.player.sendMessage = send;
      const note = "CDEFGAB"[(child - 20) % 7];
      assert.equal(messages[0], `You play ${"AEF".includes(note) ? "an" : "a"} ${note}.`);
    }
    f.sender.sendInterfaceRemoval();
  }
  f.piano();
  for (const child of [21, 22, 25, 28]) await f.click(...frame(PIANO, child));
  assert.equal(quest.getStage(f.player), 80);

  quest.setStage(f.player, 100);
  f.fireplace();
  await f.click(...frame(MESSAGE, 4));
  assert.equal(f.mount()?.groupId, PANEL);
  for (const child of [19, 3, 11, 23, 7, 15]) await f.click(...frame(PANEL, child));
  assert.equal(quest.getStage(f.player), 105);
  assert.equal(f.mount(), undefined);
});

for (const [label, reply] of [
  ["resume", () => decode("3eff7f00e50004")],
  ["widget", () => BUTTON_FRAMES.IF_BUTTON1(MESSAGE, 4)],
]) for (const [source, open] of [
  ["bank window", f => f.sender.sendInterface(BANK)],
  ["real bank", f => f.player.getBank(0).open()],
]) test(`a ${source} opened behind Play stays open for a stale and a fresh ${label} Continue`, async () => {
  const f = await actor(100);
  await atWelcomeScreen(f);
  f.fireplace();
  await f.connection.dispatch([button(378, 72), ...reply()]);
  open(f);
  const bank = f.mount();
  assert.equal(bank?.groupId, BANK);
  f.connection.processTurnPackets();
  assert.equal(f.mount(), bank);
  assert.equal(f.player.getInterfaceId(), BANK);
  assert.equal(f.mount(CHAT), undefined, "the message is retired");
  for (let i = 0; i < 2; i++) {
    await f.click(...reply());
    assert.equal(f.mount(), bank);
    await engine.run();
  }
  f.sender.sendInterfaceRemoval();
  f.fireplace();
  await f.click(...reply());
  assert.equal(f.mount()?.groupId, PANEL);
});

for (const [label, reply] of [
  ["resume", () => decode("3eff7f00e50004")],
  ["widget", () => BUTTON_FRAMES.IF_BUTTON1(MESSAGE, 4)],
]) test(`the line Play redraws takes one fresh decoded ${label} Continue`, async () => {
  const f = await actor(100);
  await atWelcomeScreen(f);
  f.fireplace();
  await f.click(button(378, 72));
  assert.equal(f.mount(CHAT)?.groupId, MESSAGE);
  await f.click(...reply());
  assert.equal(f.mount()?.groupId, PANEL);
});

test("a key queued before a logout does not count, and the lock opens after a reconnect", async () => {
  const f = await actor();
  f.piano();
  await f.click(...dead().slice(0, 3));
  await f.connection.dispatch(BUTTON_FRAMES.IF_BUTTON1(PIANO, 21));
  f.player.requestLogout();
  assert.equal(f.player.isRegistered(), true);
  assert.equal(f.player.isLeavingWorld(), true);
  f.connection.processTurnPackets();
  assert.equal(quest.getStage(f.player), 75);
  await leave(f.player);
  await GameConstants.PLAYER_PERSISTENCE.flush();

  const back = await actor(null, f.name);
  assert.notEqual(back.player, f.player);
  assert.equal(quest.getStage(back.player), 75);
  back.piano();
  await back.click(...dead().slice(0, 3));
  assert.equal(quest.getStage(back.player), 75, "the three keys from before do not count");
  await back.click(key(21));
  assert.equal(quest.getStage(back.player), 80);
});

for (const queued of [true, false]) test(`a displaced keyboard gives up its interface id ${queued ? "with a key queued" : "at once"}`, async () => {
  const f = await actor();
  f.piano();
  if (queued) await f.connection.dispatch([key(21)]);
  f.sender.sendSubInterface(MAIN, 77, 1);
  const overlay = f.mount();
  assert.equal(overlay.groupId, 77);
  if (queued) f.connection.processTurnPackets();
  assert.equal(f.player.getInterfaceId(), -1);
  assert.equal(f.mount(), overlay);
  assert.equal(quest.getStage(f.player), 75);
});

for (const group of [BANK, PIANO]) test(`a stale key leaves the newer window ${group} and its interface id alone`, async () => {
  const f = await actor();
  f.piano();
  await f.connection.dispatch([key(21)]);
  f.sender.sendInterface(group);
  const newer = f.mount();
  f.connection.processTurnPackets();
  assert.equal(f.mount(), newer);
  assert.equal(f.player.getInterfaceId(), group);
});

test("two registrations of the puzzle windows share no state", () => {
  const { createPuzzleWindows, openPuzzle } = require("../plugins/quests/quests/PuzzleWindows.MisthalinMystery");
  const options = { core, progress: [], press() {} };
  const one = createPuzzleWindows(options), two = createPuzzleWindows(options);
  const { player } = connect("mmtest" + next++, null);
  player.getPacketSender().sendInterfaceRemoval();
  const puzzle = openPuzzle(one, player, PIANO);
  assert.ok(puzzle);
  assert.equal(one.open.get(player), puzzle);
  assert.equal(two.open.has(player), false);
  assert.equal(two.mounts.has(puzzle.mount), false);
});
