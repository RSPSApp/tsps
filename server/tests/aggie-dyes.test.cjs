// Run after `yarn build`: node --test tests/aggie-dyes.test.cjs
// Aggie (Draynor) makes dyes (AggieDyes.plugin.js, docs/aggie-dyes.md): her Dyes option and Talk-to's
// "Okay, make me some ... dye please." open skillmulti mode 4 "How many bottles would you like?"
// (rsprox.net recording 3198, rev 232), a pick shows the captured objectbox_double, and the line
// "What sort of dye would you like?" sets gobdip_met_aggie (recording 1000216, rev 227, tick 466).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const path = require("node:path");

process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const AGGIE = 4284;
const COINS = 995;
const AT = [3086, 3258];

let native;
let ids;
let plugin;
let nextIndex = 2310;

before(async () => {
  await CachePipeline.initialize();
  native = PluginManager.getCoreApi();
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  native.RegionManager.init();
  native.RegionManager.loadMapFiles(AT[0], AT[1]);
  PluginManager.emitServerStartup({});
  plugin = require("../plugins/npcs/AggieDyes.plugin.js");
  const obj = (name) => CacheDefinitions.getObjId(name);
  ids = {
    redberries: obj("redberries"), onion: obj("onion"), woad: obj("woadleaf"),
    red: obj("reddye"), yellow: obj("yellowdye"), blue: obj("bluedye"),
    met: CacheDefinitions.getVarbitId("gobdip_met_aggie"),
  };
});
after(() => PluginManager.emitServerShutdown({}));

function setUp(t, { redberries = 0, onions = 0, woad = 0, coins = 0, met = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername("aggie" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new native.Location(AT[0], AT[1], 0));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  const npc = native.NPC.create(AGGIE, new native.Location(AT[0] + 1, AT[1], 0));
  assert.equal(native.World.getNpcs().add(npc), true);
  t.after(() => {
    player.closeInterruptibleInterfaces();
    PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    native.TaskManager.cancelTasks(player.getIndex());
    native.TaskManager.cancelTasks(player);
    native.World.getNpcs().remove(npc);
  });
  if (met) {
    player.setAttribute(plugin._test.MET_AGGIE_ATTRIBUTE, true);
    PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  }
  const inv = player.getInventory();
  for (let n = 0; n < redberries; n++) inv.add(new native.Item(ids.redberries, 1), false);
  for (let n = 0; n < onions; n++) inv.add(new native.Item(ids.onion, 1), false);
  for (let n = 0; n < woad; n++) inv.add(new native.Item(ids.woad, 1), false);
  if (coins) inv.add(new native.Item(COINS, coins), false);
  const scripts = [];
  const sender = player.getPacketSender();
  const sendInterfaceScript = sender.sendInterfaceScript.bind(sender);
  t.mock.method(sender, "sendInterfaceScript", (id, args) => { scripts.push({ id, args }); return sendInterfaceScript(id, args); });
  const turn = () => {
    player.resetUpdating();
    native.World.processCycle = (native.World.processCycle + 1) & 0x7fffffff;
    native.TaskManager.process();
    connection.processTurnPackets();
    const queue = player.getMovementQueue();
    queue.beginCycle();
    queue.processEntityPursuit();
    if (queue.hasPendingWork()) queue.process();
    native.TaskManager.processWalkTo(player.getIndex());
  };
  const actions = () => npc.getCurrentDefinition(player).getActions();
  const click = async (option) => {
    const op = actions().indexOf(option) + 1;
    assert.ok(op > 0, `${option} in ${JSON.stringify(actions())}`);
    await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: op }]);
    turn();
    for (let n = 0; n < 6 && !player.getDialogueManager().getCurrent() && !player.getCreationMenu?.(); n++) turn();
  };
  const menu = () => player.getCreationMenu?.() ?? null;
  const pick = (itemId, amount = 1) => {
    const current = menu();
    assert.ok(current, "the dye menu is open");
    current.execute(itemId, amount);
    return player.getDialogueManager().getCurrent();
  };
  const group = () => player.getPacketSender().getChatboxGroupId();
  const send = async (packet) => { await connection.dispatch([packet]); for (let n = 0; n < 3; n++) turn(); };
  /** Continues lines until a dialogue menu shows; returns its options (null once the chatbox closed). */
  const options = async () => {
    for (let n = 0; n < 20; n++) {
      const current = player.getDialogueManager().getCurrent();
      if (typeof current?.getOptions === "function") return current.getOptions();
      const pending = MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!player.getDialogueManager().isActive()) return null;
      await send({ type: "dialogue_continue", widgetId: (group() << 16) | (group() === 229 ? 4 : 5), childIndex: -1 });
    }
    return null;
  };
  const choose = async (option) => {
    const shown = await options();
    assert.ok(shown, "a dialogue menu opened");
    const at = shown.findIndex((text) => text === option);
    assert.ok(at >= 0, `${option} in ${JSON.stringify(shown)}`);
    await send({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: at + 1 });
  };
  /** Continues until the chatbox closes or `stop()` holds; returns the entries shown on the way. */
  const continueAll = async (stop = () => false) => {
    const shown = [];
    for (let n = 0; n < 20 && player.getDialogueManager().isActive() && !stop(); n++) {
      shown.push(player.getDialogueManager().getCurrent());
      await send({ type: "dialogue_continue", widgetId: (group() << 16) | (group() === 229 ? 4 : 5), childIndex: -1 });
    }
    return shown;
  };
  return { player, npc, inv, scripts, click, turn, menu, pick, options, choose, continueAll, actions };
}

function menuScript(scripts) {
  return scripts.filter((call) => call.id === 2046).at(-1);
}

const text = (entry) => entry?.getText?.() ?? entry?.text;

test("Dyes opens the captured menu: mode 4, Blue, Red and Yellow dye, on the most that can be made", async (t) => {
  const { click, scripts, menu } = setUp(t, { redberries: 6, onions: 2, woad: 2, coins: 100 });
  await click("Dyes");
  assert.ok(menu(), "skillmulti opened");
  const script = menuScript(scripts);
  assert.equal(script.args[0], 4);
  assert.equal(script.args[1], "How many bottles would you like?|Blue dye|Red dye|Yellow dye");
  assert.equal(script.args[2], 2);
  assert.deepEqual(script.args.slice(3, 6), [ids.blue, ids.red, ids.yellow]);
  assert.equal(script.args.at(-1), 2);
});

test("a red dye takes 3 redberries and 5 coins and shows the captured box", async (t) => {
  const { click, pick, inv, player } = setUp(t, { redberries: 6, coins: 100 });
  const lines = [];
  const sender = player.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, message, ...rest) => { lines.push(message); return typed(type, message, ...rest); });
  await click("Dyes");
  const box = pick(ids.red, 1);
  // Recording 3198 tick 4214: the box breaks after "Aggie."; the chat line has a space.
  assert.equal(text(box), "You hand the redberries and payment to Aggie.<br>Aggie produces a red bottle and hands it to you.");
  assert.ok(lines.includes("You hand the redberries and payment to Aggie. Aggie produces a red bottle and hands it to you."),
    JSON.stringify(lines));
  assert.equal(inv.getAmount(ids.red), 1);
  assert.equal(inv.getAmount(ids.redberries), 3);
  assert.equal(inv.getAmount(COINS), 95);
});

test("Make-All makes every bottle the ingredients and coins pay for", async (t) => {
  const { click, pick, inv } = setUp(t, { onions: 7, woad: 2, coins: 12 });
  await click("Dyes");
  // Local recording 1001362 ticks 1368/1462: "Aggie produces 18 blue bottles and hands them to you."
  assert.equal(text(pick(ids.yellow, 28)), "You hand the onions and payment to Aggie.<br>Aggie produces 2 yellow bottles and hands them to you.");
  assert.equal(inv.getAmount(ids.yellow), 2, "12 coins pay for two");
  assert.equal(inv.getAmount(ids.onion), 3);
  assert.equal(inv.getAmount(COINS), 2);
  assert.equal(inv.getAmount(ids.woad), 2);
});

test("blue dye takes 2 woad leaves", async (t) => {
  const { click, pick, inv } = setUp(t, { woad: 2, coins: 5 });
  await click("Dyes");
  assert.match(text(pick(ids.blue, 1)), /^You hand the woad leaves and payment to Aggie\.<br>Aggie produces a blue bottle and hands it to you\.$/);
  assert.equal(inv.getAmount(ids.blue), 1);
  assert.equal(inv.getAmount(ids.woad) + inv.getAmount(COINS), 0);
});

test("the menu lists all three dyes while any can be made; an unaffordable pick is Aggie's captured want box", async (t) => {
  const { click, scripts, pick, inv } = setUp(t, { onions: 2, woad: 2, coins: 100 });
  await click("Dyes");
  assert.equal(menuScript(scripts).args[1], "How many bottles would you like?|Blue dye|Red dye|Yellow dye");
  const box = pick(ids.red, 1);
  assert.equal(text(box), "Aggie wants three redberries and five coins to make red dye.");
  assert.equal(inv.getAmount(ids.red), 0);
  assert.equal(inv.getAmount(ids.onion), 2);
  assert.equal(inv.getAmount(ids.woad), 2);
  assert.equal(inv.getAmount(COINS), 100);
});

test("Dyes without the ingredients (or the coins) is Aggie's captured refusal, chatquiz3", async (t) => {
  for (const carried of [{}, { redberries: 3, coins: 4 }]) {
    await t.test(JSON.stringify(carried), async (st) => {
      const { click, player, menu, inv } = setUp(st, carried);
      await click("Dyes");
      assert.equal(menu(), null);
      const line = player.getDialogueManager().getCurrent();
      assert.equal(text(line), plugin._test.NO_INGREDIENTS);
      assert.equal(line?.expression, CacheDefinitions.getSeqId("chatquiz3"));
      assert.equal(inv.getAmount(ids.red), 0);
    });
  }
});

test("Aggie has no Dyes option until she has asked what sort of dye; that line sets gobdip_met_aggie", async (t) => {
  const { click, choose, actions, player, continueAll } = setUp(t, { met: false });
  assert.deepEqual(actions().filter(Boolean), ["Talk-to"]);
  await click("Talk-to");
  await choose("Can you make dyes for me please?");
  await continueAll(() => typeof player.getDialogueManager().getCurrent()?.getOptions === "function"
    || MultiChatboxPrompt.getPending(player));
  assert.equal(player.getPacketSender().getVarbit(ids.met), 1);
  assert.equal(player.getAttribute(plugin._test.MET_AGGIE_ATTRIBUTE), true);
  assert.ok(actions().includes("Dyes"), JSON.stringify(actions()));
});

test("a saved meeting resends gobdip_met_aggie at login", async (t) => {
  const { player } = setUp(t, { met: false });
  assert.notEqual(player.getPacketSender().getVarbit(ids.met), 1);
  player.setAttribute(plugin._test.MET_AGGIE_ATTRIBUTE, true);
  PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  assert.equal(player.getPacketSender().getVarbit(ids.met), 1);
});

test("Talk-to's \"Okay, make me some red dye please.\" opens the menu with red dye only, once the chatbox closes", async (t) => {
  const { click, choose, continueAll, menu, scripts, player, pick, inv } = setUp(t, { redberries: 6, coins: 10 });
  await click("Talk-to");
  await choose("Can you make dyes for me please?");
  await choose("What do you need to make red dye?");
  await choose("Okay, make me some red dye please.");
  await continueAll(() => !!menu());
  assert.ok(menu(), "the menu opened");
  assert.equal(player.getDialogueManager().isActive(), false);
  const script = menuScript(scripts);
  assert.equal(script.args[1], "How many bottles would you like?|Red dye");
  assert.equal(script.args.at(-1), 2);
  pick(ids.red, 2);
  assert.equal(inv.getAmount(ids.red), 2);
  assert.equal(inv.getAmount(COINS), 0);
});

test("Talk-to without enough woad leaves plays the transcript's blue refusal and takes nothing", async (t) => {
  const { click, choose, continueAll, menu, player, inv, turn } = setUp(t, { woad: 1, coins: 50 });
  await click("Talk-to");
  await choose("Can you make dyes for me please?");
  await choose("What do you need to make blue dye?");
  await choose("Okay, make me some blue dye please.");
  const shown = await continueAll();
  turn(); turn();
  assert.ok(shown.some((entry) => text(entry) === "You don't have enough woad leaves to make the blue dye."),
    JSON.stringify(shown.map(text)));
  assert.equal(menu(), null);
  assert.equal(inv.getAmount(ids.woad), 1);
  assert.equal(inv.getAmount(COINS), 50);
  assert.equal(player.getDialogueManager().isActive(), false);
});

test("Talk-to without enough berries plays the red refusal box", async (t) => {
  const { click, choose, continueAll, menu } = setUp(t, { redberries: 2, coins: 50 });
  await click("Talk-to");
  await choose("Can you make dyes for me please?");
  await choose("What do you need to make red dye?");
  await choose("Okay, make me some red dye please.");
  const shown = await continueAll();
  assert.ok(shown.some((entry) => text(entry) === "You don't have enough berries to make the red dye."),
    JSON.stringify(shown.map(text)));
  assert.equal(menu(), null);
});

test("Prince Ali Rescue's copy of the dye talk (same step ids) is answered the same way", async (t) => {
  for (const page of ["Prince Ali Rescue", "Prince Ali Rescue/Historical"]) {
    await t.test(page, async (st) => {
      const { player, npc, turn, menu, scripts } = setUp(st, { onions: 1, redberries: 3, coins: 5 });
      const playing = { page, variant: "preparations-for-rescue-talking-to-aggie" };
      const ask = (stepId) => PluginManager.emitNpcDialogueCondition({ player, npc, npcId: AGGIE, playing, text: "", stepId });
      assert.equal(ask("83sE3M"), true, "one onion is not enough");
      assert.equal(ask("Ga-EA_"), false, "three redberries and 5 coins are");
      const event = { player, npc, npcId: AGGIE, playing, step: { type: "action", action: "receive", id: "bMfkaS" }, stepId: "bMfkaS", handled: false };
      PluginManager.emitCustomEvent("npc-dialogue:action", event);
      assert.equal(event.handled, true);
      assert.equal(event.end, true);
      turn(); turn();
      assert.ok(menu(), "the red dye menu opened");
      assert.equal(menuScript(scripts).args[1], "How many bottles would you like?|Red dye");
    });
  }
});

const quest = (key) => require("../plugins/quests/QuestRuntime").getRegisteredQuests().findLast((entry) => entry.key === key);

test("asking for dyes during Prince Ali Rescue (its typed line) sets gobdip_met_aggie", async (t) => {
  const { click, choose, actions, player, continueAll } = setUp(t, { met: false });
  quest("prince_ali_rescue").setStage(player, 20);
  await click("Talk-to");
  await choose("Can you make dyes for me please?");
  const shown = await continueAll(() => typeof player.getDialogueManager().getCurrent()?.getOptions === "function"
    || MultiChatboxPrompt.getPending(player));
  assert.ok(shown.some((entry) => text(entry) === plugin._test.WHICH_DYE_LINE), JSON.stringify(shown.map(text)));
  assert.equal(player.getPacketSender().getVarbit(ids.met), 1);
  assert.equal(player.getAttribute(plugin._test.MET_AGGIE_ATTRIBUTE), true);
  assert.ok(actions().includes("Dyes"), JSON.stringify(actions()));
});

test("Land of the Goblins, the priests' keys: her talk still makes red dye, says what it needs and sets gobdip_met_aggie", async (t) => {
  const { click, choose, player, inv, turn, menu, pick, scripts, continueAll } = setUp(t, { redberries: 3, coins: 5, met: false });
  quest("land_of_the_goblins").setStage(player, 34);
  await click("Talk-to");
  await choose("Can you make dyes for me please?");
  await choose("What do you need to make red dye?");
  await choose("Okay, make me some red dye please.");
  await continueAll();
  for (let n = 0; n < 4 && !menu(); n++) turn();
  assert.ok(menu(), "the red dye menu opened");
  assert.equal(menuScript(scripts).args[1], "How many bottles would you like?|Red dye");
  assert.equal(player.getAttribute(plugin._test.MET_AGGIE_ATTRIBUTE), true);
  assert.equal(player.getPacketSender().getVarbit(ids.met), 1);
  pick(ids.red, 1);
  assert.equal(inv.getAmount(ids.red), 1);
  assert.equal(inv.getAmount(ids.redberries) + inv.getAmount(COINS), 0);
});

test("One Small Favour's \"Can you make dyes for me, please?\" goes straight to Aggie's dye question", async (t) => {
  for (const stage of [20, 100, 260]) {
    await t.test(`stage ${stage}`, async (st) => {
      const { click, choose, player, options, continueAll } = setUp(st, { met: true });
      quest("one_small_favour").setStage(player, stage);
      await click("Talk-to");
      await choose("Can you make dyes for me, please?");
      const lines = await continueAll(() => typeof player.getDialogueManager().getCurrent()?.getOptions === "function"
        || MultiChatboxPrompt.getPending(player));
      assert.ok(lines.some((entry) => text(entry) === plugin._test.WHICH_DYE_LINE), JSON.stringify(lines.map(text)));
      const shown = await options();
      assert.ok(shown?.includes("What do you need to make red dye?"), JSON.stringify(shown));
    });
  }
});

test("Make-All stops at the bottles that fit: stacked woad leaves and coins free no slot per bottle", async (t) => {
  const { click, pick, inv, player } = setUp(t, { woad: 20, coins: 100 });
  const logs = CacheDefinitions.getObjId("logs");
  for (let n = 0; n < 25; n++) inv.add(new native.Item(logs, 1), false);
  assert.equal(inv.getFreeSlots(), 1);
  await click("Dyes");
  pick(ids.blue, 28);
  assert.equal(inv.getAmount(ids.blue), 1, "one free slot holds one bottle");
  assert.equal(inv.getAmount(ids.woad), 18);
  assert.equal(inv.getAmount(COINS), 95);
  assert.equal(inv.getAmount(ids.blue) + inv.getAmount(ids.woad) / 2, 10, "nothing lost");
  assert.ok(player);
});

test("with no room for even one bottle nothing is taken", async (t) => {
  const { click, pick, inv, player } = setUp(t, { woad: 20, coins: 100 });
  const logs = CacheDefinitions.getObjId("logs");
  for (let n = 0; n < 26; n++) inv.add(new native.Item(logs, 1), false);
  assert.equal(inv.getFreeSlots(), 0);
  const messages = [];
  t.mock.method(player, "sendMessage", (text) => { messages.push(text); });
  await click("Dyes");
  pick(ids.blue, 5);
  assert.equal(inv.getAmount(ids.blue), 0);
  assert.equal(inv.getAmount(ids.woad), 20);
  assert.equal(inv.getAmount(COINS), 100);
  assert.ok(messages.includes("You don't have enough inventory space."), JSON.stringify(messages));
});

test("a full pack can still make the bottle whose emptied stack frees its slot", async (t) => {
  const { click, pick, inv } = setUp(t, { woad: 2, coins: 100 });
  const logs = CacheDefinitions.getObjId("logs");
  for (let n = 0; n < 26; n++) inv.add(new native.Item(logs, 1), false);
  assert.equal(inv.getFreeSlots(), 0);
  await click("Dyes");
  pick(ids.blue, 1);
  assert.equal(inv.getAmount(ids.blue), 1);
  assert.equal(inv.getAmount(ids.woad), 0);
});

test("a huge requested amount with huge stacks is bounded by the inventory, not the stacks", async (t) => {
  const { click, inv, player } = setUp(t, {});
  inv.add(new native.Item(ids.woad, 20_000_000), false);
  inv.add(new native.Item(COINS, 1_000_000_000), false);
  const logs = CacheDefinitions.getObjId("logs");
  for (let n = 0; n < 20; n++) inv.add(new native.Item(logs, 1), false);
  await click("Dyes");
  const menu = player.getCreationMenu();
  const started = process.hrtime.bigint();
  menu.execute(ids.blue, 2147483647);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(ms < 50, `took ${ms} ms`);
  assert.equal(inv.getAmount(ids.blue), 6);
  assert.equal(inv.getAmount(ids.woad), 20_000_000 - 12);
});

test("red Make-All with only berries in the pack makes all it pays for (each bottle frees three slots)", async (t) => {
  const { click, pick, inv } = setUp(t, { redberries: 27, coins: 1000 });
  assert.equal(inv.getFreeSlots(), 0);
  await click("Dyes");
  pick(ids.red, 28);
  assert.equal(inv.getAmount(ids.red), 9);
  assert.equal(inv.getAmount(ids.redberries), 0);
});

test("each batch: Aggie faces the cauldron tile, plays aggie_dye_making, and the dye's spotanim plays there (delay 5)", async (t) => {
  const { click, pick, npc, player, turn } = setUp(t, { redberries: 3, coins: 5 });
  const anims = [];
  t.mock.method(npc, "performAnimation", (animation) => { anims.push(animation.getId?.() ?? animation.id); });
  const graphics = [];
  const sender = player.getPacketSender();
  const sendGraphic = sender.sendGraphic.bind(sender);
  t.mock.method(sender, "sendGraphic", (graphic, location) => {
    graphics.push({ id: graphic.id, delay: graphic.delay, x: location.getX(), y: location.getY(), z: location.getZ() });
    return sendGraphic(graphic, location);
  });
  const network = native.World.forEachNetworkPlayer;
  t.mock.method(native.World, "forEachNetworkPlayer", (consumer) => { consumer(player); });
  await click("Dyes");
  pick(ids.red, 1);
  assert.deepEqual(anims, [], "not on the pick's own tick");
  turn(); turn(); turn();
  assert.deepEqual(anims, [CacheDefinitions.getSeqId("aggie_dye_making")]);
  assert.deepEqual(graphics, [{ id: CacheDefinitions.getSpotanimId("redberry_spotanim"), delay: 5, x: 3085, y: 3258, z: 0 }]);
  const face = npc.getPositionToFace();
  assert.deepEqual([face.getX(), face.getY(), face.getZ()], [3085, 3258, 0]);
  assert.ok(network);
});

test("Talk-to's menu doesn't open once the player has moved away from Aggie", async (t) => {
  const { player, npc, turn, menu } = setUp(t, { redberries: 3, coins: 5 });
  const event = { player, npc, npcId: AGGIE, playing: { page: "Aggie", variant: "standard-dialogue" },
    step: { type: "action", action: "receive", id: "bMfkaS" }, stepId: "bMfkaS", handled: false };
  PluginManager.emitCustomEvent("npc-dialogue:action", event);
  assert.equal(event.end, true);
  player.setLocation(new native.Location(3222, 3218, 0));
  turn(); turn();
  assert.equal(menu(), null);
});
