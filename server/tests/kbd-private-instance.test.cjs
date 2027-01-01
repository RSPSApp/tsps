// Run after `yarn build`: node --test tests/kbd-private-instance.test.cjs
// Paid private King Black Dragon lair and lair exit lever (docs/king-black-dragon.md,
// rsprox.com recording 4e067f435fb347878b852d8f71da2924, rev 243, ticks 1358, 1433-1441,
// 1449, 1455-1460): real plugins, real ObjectActionPacketListener.executeAction routing,
// real MultiChatboxPrompt, real Levers/ObstacleRunner pull sequence, real PrivateArea.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { DropItemPacketListener } = require("../dist/net/packet/impl/DropItemPacketListener");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

const Instance = require("../plugins/bosses/kingblackdragon/Instance.KingBlackDragon");
const CommonBankPin = require("../plugins/interface/bankpin/Common.BankPin");

const ENTRANCE_LEVER_ID = 1816; // dragonkinginlever
const EXIT_LEVER_ID = 1817; // dragonkingoutlever
const LEVER_DOWN_ID = 88; // ikov_leverdown
const ENTRANCE_TILE = [3067, 10253, 0];
const SPIDER_LANDING = [3067, 10254, 0];
const LAIR_LANDING = [2271, 4680, 0];
const LUMBRIDGE_TILE = [3222, 3218, 0];
const KBD_SPAWN = [2269, 4697, 0];

const objectAction = new ObjectActionPacketListener();
let core;
let secretDir;
let nextIndex = 1900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3067, 10253, true);
  core.RegionManager.loadMapFiles(2271, 4680, true);
  secretDir = fs.mkdtempSync(path.join(os.tmpdir(), "kbd-private-pin-"));
  CommonBankPin.setHostSecretFile(path.join(secretDir, "bank-pin-host.key"));
  PluginManager.emitServerStartup({});
});

after(() => {
  PluginManager.emitServerShutdown({});
  if (secretDir) fs.rmSync(secretDir, { recursive: true, force: true });
});

function makeActor(t, tile = ENTRANCE_TILE) {
  const player = new Player(null);
  const messages = [];
  const varbits = new Map();
  const sounds = [];
  const statements = [];
  let chatboxGroup = -1;
  const sender = new Proxy({
    sendMessage(text) { messages.push({ type: "game", text }); return sender; },
    sendTypedMessage(type, text) { messages.push({ type, text }); return sender; },
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    getVarbit(id) { return varbits.get(id) ?? 0; },
    getVarp() { return 0; },
    sendSoundEffect(id, loops, delay) { sounds.push({ id, loops, delay }); return sender; },
    sendSound(id, loops, delay) { sounds.push({ id, loops, delay }); return sender; },
    sendInterface(id) { player.setInterfaceId(id); return sender; },
    sendInterfaceRemoval() { player.setInterfaceId(-1); chatboxGroup = -1; return sender; },
    sendChatboxInterface(id) { chatboxGroup = id; return sender; },
    getChatboxGroupId() { return chatboxGroup; },
    getSubInterfaceAt() { return null; },
    hasInputPrompt() { return !!(player.getEnteredAmountAction() || player.getEnteredSyntaxAction()); },
    sendString(id, text) { statements.push({ id, text }); return sender; },
  }, { get: (target, key) => target[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket() { return true; }, write() { return true; }, getChannel() { return null; } });
  player.setIndex(nextIndex++);
  player.setUsername(`kbdpriv${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.setLocation(new core.Location(...tile));
  player.setHitpoints(99);
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false);
  player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.needsPlacement = false;

  const origStart = player.getDialogueManager().startDialogues.bind(player.getDialogueManager());
  const dialogues = [];
  player.getDialogueManager().startDialogues = (chain) => {
    dialogues.push(chain);
    return origStart(chain);
  };

  const actor = { player, messages, varbits, sounds, statements, dialogues };
  liveActors.add(actor);

  t.after(() => {
    liveActors.delete(actor);
    Instance.leave(player);
    Instance._test.pendingPulls.delete(player);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    player.setRegistered(false);
    core.World.process();
  });

  return actor;
}

const liveActors = new Set();

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    core.TaskManager.process();
    // Flush add/remove NPC queues so spawned/removed bosses become registered/unregistered.
    const addQ = core.World.getAddNPCQueue();
    while (addQ.length > 0) {
      const npc = addQ.shift();
      if (npc && !npc.isRegistered()) {
        core.World.getNpcs().add(npc);
        npc.setRegistered(true);
      }
    }
    const remQ = core.World.getRemoveNPCQueue();
    while (remQ.length > 0) {
      const npc = remQ.shift();
      if (npc) {
        core.World.getNpcs().remove(npc);
        npc.setRegistered(false);
      }
    }
    for (const actor of liveActors) actor.player.resetUpdating();
  }
}

function clickLever(player, id, tile, option) {
  objectAction.executeAction(player, id, tile[0], tile[1], option);
  core.TaskManager.processWalkTo(player.getIndex());
}

function spyCustomEvent(t, eventName, fn) {
  const orig = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, payload) => {
    if (name === eventName) fn(payload);
    return orig(name, payload);
  });
}

function chooseOption(player, slot) {
  return core.MultiChatboxPrompt.handleInterfaceActionClick({
    player,
    buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID,
    groupId: 219,
    slot,
    action: 1,
  });
}

function tileOf(player) {
  const l = player.getLocation();
  return [l.getX(), l.getY(), l.getZ()];
}

test("Private lever prompt, split inventory+bank payment, silent 5-tick pull, diary credit, warning, boss spawn, and exit lever", (t) => {
  const { player, messages, sounds, dialogues } = makeActor(t, ENTRANCE_TILE);
  const COINS = core.ItemIdentifiers.COINS;
  player.getInventory().adds(COINS, 1);
  player.getBank(0).add(new core.Item(COINS, 60000));

  const diaryTasks = [];
  const landingEvents = [];
  spyCustomEvent(t, "diary:task", (e) => {
    if (e.player === player) {
      diaryTasks.push(`${e.diary}:${e.task}`);
      landingEvents.push("diary:task");
    }
  });
  const origSendMsg = player.sendMessage.bind(player);
  player.sendMessage = (text) => {
    if (text === Instance.WARNING_CHAT) landingEvents.push("warn:chat");
    return origSendMsg(text);
  };
  const origStmtSend = core.StatementDialogue.send.bind(core.StatementDialogue);
  t.mock.method(core.StatementDialogue, "send", (target, text, canContinue) => {
    if (target === player && text === Instance.WARNING_MESBOX) landingEvents.push("warn:mesbox");
    return origStmtSend(target, text, canContinue);
  });

  // Option 5 on dragonkinginlever (1816) is "Private".
  clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
  const prompt = core.MultiChatboxPrompt.getPending(player);
  assert.ok(prompt, "Private opens chatbox prompt");
  assert.equal(prompt.title, "Enter a private King Black Dragon lair?");
  assert.deepEqual(prompt.options, ["Pay 50,000 coins.", "Cancel."]);

  // Choosing option 1 debits 1 coin from inventory and 49,999 from bank (4e067f43 t1435).
  assert.equal(chooseOption(player, 1), true);
  assert.equal(player.getInventory().getAmount(COINS), 0);
  assert.equal(player.getBank(0).getAmount(COINS), 10001);
  const spamTexts = () => messages.filter((m) => m.type === core.ChatType.SPAM).map((m) => m.text);
  assert.deepEqual(spamTexts(), [
    "Payment has been taken from your inventory: 1 x Coins",
    "Payment has been taken from your bank: 49,999 x Coins",
  ]);
  assert.equal(player.getPrivateArea(), null, "not in private area yet before pull lands");
  assert.deepEqual(diaryTasks, [], "diary not credited before landing");

  // 6 ticks to land: t+1 anim 2140 (no pull line), t+2 lever down + 2400, t+3 cast + 200, t+6 arrive.
  tick(5);
  assert.deepEqual(tileOf(player), ENTRANCE_TILE, "still by lever before tick 6");
  tick(1);
  assert.deepEqual(tileOf(player), LAIR_LANDING, "landed at (2271, 4680, 0) on tick 6");
  // Private entry emits neither "You pull the lever..." nor "... and teleport into the Dragon's lair."
  assert.deepEqual(spamTexts(), [
    "Payment has been taken from your inventory: 1 x Coins",
    "Payment has been taken from your bank: 49,999 x Coins",
  ]);
  assert.ok(sounds.some((s) => s.id === 2400), "lever click sound played");
  assert.ok(sounds.some((s) => s.id === 200), "teleport cast sound played");

  // Inside isolated private multi-combat area with KBD spawned at (2269, 4697, 0).
  const room = player.getPrivateArea();
  assert.ok(room && room.isKbdInstance === true, "player entered KbdPrivateLair");
  assert.equal(room.isMulti(), true);
  assert.equal(room.groundItemDespawnDelay(), 3000);
  assert.ok(room.boss && room.boss.isRegistered(), "KBD spawned in private lair");
  assert.equal(room.boss.getId(), core.NpcIdentifiers.KING_BLACK_DRAGON);
  assert.deepEqual(
    [room.boss.getLocation().getX(), room.boss.getLocation().getY(), room.boss.getLocation().getZ()],
    KBD_SPAWN,
  );
  assert.equal(room.boss.getPrivateArea(), room);

  // Easy Wilderness Diary credited on landing + red mesbox before red chat before diary (4e067f43 t1441) + delayed clickable mesbox.
  assert.deepEqual(diaryTasks, ["wilderness:enter-the-king-black-dragon-s-lair"]);
  assert.deepEqual(landingEvents, ["warn:mesbox", "warn:chat", "diary:task"], "landing order matches 4e067f43 t1441");
  assert.ok(messages.some((m) => m.text === "<col=ef1020>Any items you leave in here will be lost.</col>"));
  const dialoguesBefore = dialogues.length;
  tick(2);
  assert.equal(dialogues.length, dialoguesBefore + 1, "clickable lost-items mesbox opens at +2t");

  // Pull exit lever (dragonkingoutlever 1817, option 1) inside private lair (4e067f43 t1455..t1460).
  const publicExitLeverBefore = core.MapObjects.get(EXIT_LEVER_ID, new core.Location(...LAIR_LANDING), null);
  assert.ok(publicExitLeverBefore, "public exit lever exists");
  clickLever(player, EXIT_LEVER_ID, LAIR_LANDING, 1);
  tick(2);
  assert.ok(core.MapObjects.exists(publicExitLeverBefore), "main world exit lever stays untouched");
  tick(4);
  assert.deepEqual(tileOf(player), SPIDER_LANDING, "exit lever lands beside spider room lever");
  assert.equal(player.getPrivateArea(), null, "private lair left on exit");
  assert.equal(room.isDestroyed(), true, "private lair destroyed on exit");
  assert.deepEqual(spamTexts().slice(-2), [
    "You pull the lever...",
    "... and teleport out of the Dragon's lair.",
  ]);
});

test("the private lair has its own copy of the public lair's 21 floor items, the player's, gone with the room", (t) => {
  const { GroundItemSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader");
  const earlier = new Set(core.World.getItems());
  new GroundItemSpawnDefinitionLoader().load();
  const spawns = core.World.getItems().filter((item) => !earlier.has(item));
  t.after(() => { for (const item of spawns) core.ItemOnGroundManager.deregister(item); });
  const inLair = (item) => core.World.getItems().includes(item) && !item.isPendingRemoval()
    && item.getPosition().getX() >= 2240 && item.getPosition().getX() <= 2303
    && item.getPosition().getY() >= 4672 && item.getPosition().getY() <= 4735;
  const row = (item) => [item.getItem().getId(), item.getPosition().getX(), item.getPosition().getY(), item.getItem().getAmount()].join();
  const floor = (room) => core.World.getItems().filter((item) => inLair(item) && item.getPrivateArea() === room);
  const recorded = Instance.LAIR_FLOOR_ITEMS.map((item) => item.join()).sort();
  assert.equal(recorded.length, 21);
  assert.deepEqual(floor(null).map(row).sort(), recorded, "the public lair's spawns");
  assert.ok(floor(null).every((item) => item.respawns()), "the public ones come back");

  const { player } = makeActor(t, ENTRANCE_TILE);
  player.getInventory().adds(core.ItemIdentifiers.COINS, Instance.PRIVATE_FEE);
  clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
  assert.equal(chooseOption(player, 1), true);
  tick(6);
  const room = player.getPrivateArea();
  assert.equal(room?.isKbdInstance, true);
  const own = floor(room);
  assert.deepEqual(own.map(row).sort(), recorded, "the private lair's copy");
  // 4e067f43 t1441: ownership=self, reveal=99, despawn=16959.
  for (const item of own) {
    assert.equal(item.getOwner(), player.getUsername());
    assert.equal(item.getDespawnDelay(), 16959);
    assert.equal(item.respawns(), false, "a taken one stays gone");
  }

  Instance.leave(player);
  assert.deepEqual(core.World.getItems().filter((item) => own.includes(item) && !item.isPendingRemoval()), [], "gone with the room");
  assert.equal(floor(null).length, 21, "the public lair keeps its own");
});
test("Cancel, insufficient coins, teleblock, walked away, and lever-down guards debit 0 coins", (t) => {
  const COINS = core.ItemIdentifiers.COINS;

  // Cancel spends nothing.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 2), true);
    assert.equal(player.getInventory().getAmount(COINS), 50000);
    assert.equal(player.getPrivateArea(), null);
  }

  // Insufficient funds (49,999 total) spends nothing.
  {
    const { player, messages } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 20000);
    player.getBank(0).add(new core.Item(COINS, 29999));
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    assert.equal(player.getInventory().getAmount(COINS), 20000);
    assert.equal(player.getBank(0).getAmount(COINS), 29999);
    assert.equal(messages.filter((m) => m.type === core.ChatType.SPAM).length, 0);
  }

  // Teleblocked before confirming spends nothing.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    const origCheck = core.TeleportHandler.checkReqs;
    core.TeleportHandler.checkReqs = () => false;
    try {
      clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
      assert.equal(chooseOption(player, 1), true);
      assert.equal(player.getInventory().getAmount(COINS), 50000);
    } finally {
      core.TeleportHandler.checkReqs = origCheck;
    }
  }

  // Player walked away before confirming spends nothing.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    player.setLocation(new core.Location(...SPIDER_LANDING));
    assert.equal(chooseOption(player, 1), true);
    assert.equal(player.getInventory().getAmount(COINS), 50000);
  }

  // Another player pulled the lever down before confirming spends nothing.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    const tile = new core.Location(...ENTRANCE_TILE);
    const lever = core.MapObjects.get(ENTRANCE_LEVER_ID, tile, null);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    const down = new core.GameObject(LEVER_DOWN_ID, tile.clone(), lever.getType(), lever.getFace(), null);
    core.ObjectManager.replaceInPlace(lever, down);
    try {
      assert.equal(chooseOption(player, 1), true);
      assert.equal(player.getInventory().getAmount(COINS), 50000);
    } finally {
      core.ObjectManager.replaceInPlace(down, lever);
    }
  }
});

test("real BankPin blocks bank debit until unlocked via keypad, and is skipped when inventory holds full 50k", (t) => {
  const COINS = core.ItemIdentifiers.COINS;

  // Inventory has full 50k -> PIN guard is NOT asked, only inventory payment line emitted.
  {
    const { player, messages } = makeActor(t, ENTRANCE_TILE);
    CommonBankPin.set(player, "hash", CommonBankPin.hash(player, "1234"));
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    assert.equal(player.getInterfaceId(), -1, "keypad did not open when inventory paid full 50k");
    assert.equal(player.getEnteredAmountAction() ?? null, null);
    assert.equal(player.getInventory().getAmount(COINS), 0);
    assert.deepEqual(
      messages.filter((m) => m.type === core.ChatType.SPAM).map((m) => m.text),
      ["Payment has been taken from your inventory: 50,000 x Coins"],
    );
    tick(6);
    assert.ok(player.getPrivateArea()?.isKbdInstance);
  }

  // Bank-only 50k with real active Bank PIN -> opens keypad, leaves bank untouched, resumes prompt after PIN entry.
  {
    const { player, messages } = makeActor(t, ENTRANCE_TILE);
    CommonBankPin.set(player, "hash", CommonBankPin.hash(player, "1234"));
    player.getBank(0).add(new core.Item(COINS, 50000));
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    assert.equal(player.getBank(0).getAmount(COINS), 50000, "locked bank untouched before PIN entry");

    // BankPin schedules keypad open on next tick.
    tick(1);
    const keypad = player.getEnteredAmountAction();
    assert.ok(keypad, "real BankPin opened keypad waiting for PIN entry");
    player.setEnteredAmountAction(null);
    keypad.execute(1234);
    assert.equal(CommonBankPin.isUnlocked(player), true, "PIN unlocked via real keypad");

    // BankPin resumes the guarded action on the tick of the right PIN.
    assert.ok(core.MultiChatboxPrompt.getPending(player), "real BankPin resume re-opened private prompt");
    assert.equal(chooseOption(player, 1), true);
    assert.equal(player.getBank(0).getAmount(COINS), 0);
    assert.deepEqual(
      messages.filter((m) => m.type === core.ChatType.SPAM).map((m) => m.text),
      ["Payment has been taken from your bank: 50,000 x Coins"],
    );
    tick(6);
    assert.ok(player.getPrivateArea()?.isKbdInstance);
  }
});

test("private KBD respawns after 16 ticks on death, honors npc:respawn-ticks, and cancels on exit", (t) => {
  const { player } = makeActor(t, ENTRANCE_TILE);
  player.getInventory().adds(core.ItemIdentifiers.COINS, 50000);
  clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
  chooseOption(player, 1);
  tick(6);
  const room = player.getPrivateArea();
  const firstBoss = room.boss;
  assert.ok(firstBoss);

  // Kill boss -> respawns at +16 ticks.
  PluginManager.emitNpcDeath({ npc: firstBoss, killer: player });
  room.leave(firstBoss, false);
  core.World.getRemoveNPCQueue().push(firstBoss);
  tick(1);
  assert.equal(room.boss, null, "boss cleared on death");
  tick(14);
  assert.equal(room.boss, null, "not respawned before tick 16");
  tick(1);
  assert.ok(room.boss && room.boss !== firstBoss && room.boss.isRegistered(), "fresh KBD spawned on tick 16");

  // Leaving before respawn cancels pending respawn cleanly.
  const secondBoss = room.boss;
  let customRespawnTicks = null;
  spyCustomEvent(t, "npc:respawn-ticks", (e) => {
    if (e.npc === secondBoss) {
      customRespawnTicks = e.ticks;
      e.ticks = 4;
    }
  });
  PluginManager.emitNpcDeath({ npc: secondBoss, killer: player });
  room.leave(secondBoss, false);
  core.World.getRemoveNPCQueue().push(secondBoss);
  tick(1);
  assert.equal(customRespawnTicks, 16, "npc:respawn-ticks receives default 16 ticks");
  tick(2);
  assert.equal(room.boss, null, "not respawned before shortened tick 4");
  tick(1);
  assert.ok(room.boss && room.boss !== secondBoss && room.boss.isRegistered(), "honors shortened npc:respawn-ticks");

  const thirdBoss = room.boss;
  PluginManager.emitNpcDeath({ npc: thirdBoss, killer: player });
  room.leave(thirdBoss, false);
  core.World.getRemoveNPCQueue().push(thirdBoss);
  tick(1);
  Instance.leave(player);
  assert.equal(room.isDestroyed(), true);
  tick(20);
  assert.equal(room.boss, null, "no boss spawned into destroyed instance");
});

test("gravestone outside lever, teleport:landed cleanup, drop suppression, and logout/login recovery", (t) => {
  const COINS = core.ItemIdentifiers.COINS;

  // Gravestone tile + teleport:landed + drop suppression.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    chooseOption(player, 1);
    tick(6);
    const room = player.getPrivateArea();
    const boss = room.boss;

    const grave = { player, location: player.getLocation(), tile: null };
    PluginManager.emitCustomEvent("gravestones:grave-location", grave);
    assert.deepEqual(grave.tile, { x: 3067, y: 10254, z: 0 }, "grave placed beside spider room lever");

    PluginManager.emitCustomEvent("teleport:landed", { player });
    assert.equal(room.isDestroyed(), true, "teleport:landed destroys private lair");
    assert.equal(player.getPrivateArea(), null);

    // Drop claim on a destroyed instance's boss is suppressed.
    const dropEvent = { npc: { getPrivateArea: () => room }, handled: false };
    PluginManager.emitCustomEvent("npc-drops:claim", dropEvent);
    assert.equal(dropEvent.handled, true);
    assert.ok(boss);
  }

  // Real Player.onLogout + PlayerSave round-trip inside private lair -> saved outside, recovered cleanly on login.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    chooseOption(player, 1);
    tick(6);
    const room = player.getPrivateArea();
    player.onLogout();
    assert.equal(room.isDestroyed(), true);
    assert.equal(player.getAttribute(Instance.PRIVATE_INSIDE_ATTRIBUTE), true);
    assert.deepEqual(tileOf(player), SPIDER_LANDING);

    const saved = PlayerSave.fromPlayer(player);
    assert.equal(saved.attributes[Instance.PRIVATE_INSIDE_ATTRIBUTE], true, "recovery flag persisted in PlayerSave");
    // Simulate a crash where saved position was still inside the lair coordinates.
    saved.setPosition(new core.Location(...LAIR_LANDING));
    saved.attributePlaces = { [Instance.PRIVATE_INSIDE_ATTRIBUTE]: [...LAIR_LANDING] };

    const reloaded = makeActor(t, LAIR_LANDING).player;
    saved.applyToPlayer(reloaded);
    PlayerSave.applyAttributeDefaults(reloaded);
    PluginManager.emitPlayerLogin({ player: reloaded, username: reloaded.getUsername() });
    assert.equal(reloaded.getAttribute(Instance.PRIVATE_INSIDE_ATTRIBUTE), false);
    assert.deepEqual(tileOf(reloaded), SPIDER_LANDING);
    assert.equal(Instance.PRIVATE_INSIDE_ATTRIBUTE in PlayerSave.fromPlayer(reloaded).attributes, false, "default false omitted from save");
  }

  // Real Player.onLogout mid-pull (with Agility + Levers loaded) -> refunds 50k before save, PlayerSave position stays at SPIDER_LANDING, and login recovers beside lever.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 100000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    chooseOption(player, 1);
    assert.equal(player.getInventory().getAmount(COINS), 50000, "50k debited on confirm");
    tick(2);
    player.onLogout();
    const saved = PlayerSave.fromPlayer(player);
    assert.equal(player.getInventory().getAmount(COINS), 100000, "mid-pull logout refunds 50k before save");
    assert.equal(
      saved.getInventory().reduce((sum, it) => sum + (it?.getId?.() === COINS ? it.getAmount() : 0), 0),
      100000,
      "refunded 50k persisted in PlayerSave on mid-pull logout",
    );
    assert.equal(saved.attributes[Instance.PRIVATE_INSIDE_ATTRIBUTE], true, "mid-pull logout persists recovery flag");
    assert.deepEqual(
      [saved.getPosition().getX(), saved.getPosition().getY(), saved.getPosition().getZ()],
      SPIDER_LANDING,
      "mid-pull logout saves position beside spider room lever, not overwritten by Agility fastForward",
    );

    const reloaded = makeActor(t, LAIR_LANDING).player;
    saved.applyToPlayer(reloaded);
    PlayerSave.applyAttributeDefaults(reloaded);
    PluginManager.emitPlayerLogin({ player: reloaded, username: reloaded.getUsername() });
    assert.equal(reloaded.getAttribute(Instance.PRIVATE_INSIDE_ATTRIBUTE), false);
    assert.deepEqual(tileOf(reloaded), SPIDER_LANDING);
    // Let the lowered lever return to dragonkinginlever before the next test.
    tick(4);
  }

  // Mid-pull server shutdown (with player genuinely registered in World.getPlayers() so Agility.finishObstaclesOnShutdown runs too) refunds 50k and keeps player at SPIDER_LANDING.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 100000);
    player.setRegistered(false);
    assert.equal(core.World.getPlayers().add(player), true, "player added to World.getPlayers()");
    assert.equal(core.World.getPlayers().contains(player), true);
    player.setLocation(new core.Location(...ENTRANCE_TILE));
    player.setNeedsPlacement(false);
    player.getPacketSender().sendInterfaceRemoval();
    try {
      clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
      chooseOption(player, 1);
      assert.equal(player.getInventory().getAmount(COINS), 50000);
      tick(2);
      PluginManager.emitServerShutdown({});
      assert.equal(player.getInventory().getAmount(COINS), 100000, "mid-pull shutdown refunds 50k");
      assert.equal(player.getAttribute(Instance.PRIVATE_INSIDE_ATTRIBUTE), true, "mid-pull shutdown persists recovery flag");
      assert.deepEqual(tileOf(player), SPIDER_LANDING, "mid-pull shutdown leaves player at spider room lever, not overwritten by Agility");
    } finally {
      core.World.getPlayers().remove(player);
      tick(4);
    }
  }
});

test("Ultimate Ironman death drops appear beside spider room lever, and player drops last 300 ticks vs 3,000 for boss drops", (t) => {
  const COINS = core.ItemIdentifiers.COINS;
  const SHARK = core.ItemIdentifiers.SHARK;
  const ABYSSAL_WHIP = core.ItemIdentifiers.ABYSSAL_WHIP;

  // Player-dropped item in KbdPrivateLair gets 300-tick (3-min) timer, while boss drop keeps 3,000-tick (30-min) timer.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    player.getInventory().adds(SHARK, 1);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(6);
    const room = player.getPrivateArea();
    assert.ok(room && room.isKbdInstance === true);

    const sharkSlot = player.getInventory().getSlotForItemId(SHARK);
    DropItemPacketListener.drop(player, SHARK, core.Inventory.INTERFACE_ID, sharkSlot, true);
    const droppedShark = core.World.getItems().find(
      (g) => g.getItem().getId() === SHARK && g.getPrivateArea() === room,
    );
    assert.ok(droppedShark, "dropped shark registered on private lair floor");
    assert.equal(droppedShark.despawnDelay, 300, "player-dropped item lasts 300 ticks (3 min)");

    // Boss drop (registered without explicit despawnDelay in room) gets 3,000-tick (30-min) timer.
    const bossDrop = core.ItemOnGroundManager.registerLocation(
      player,
      new core.Item(core.ItemIdentifiers.DRAGON_BONES, 1),
      new core.Location(...KBD_SPAWN),
      room,
    );
    assert.equal(bossDrop.despawnDelay, 3000, "boss drop lasts 3,000 ticks (30 min)");
    Instance.leave(player);
  }

  // Ultimate Ironman death inside KbdPrivateLair drops items on open-world floor at SPIDER_LANDING (surviving room destruction).
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.setAttribute("ironman:mode", "ultimate");
    player.getInventory().adds(COINS, 50000);
    player.getInventory().adds(ABYSSAL_WHIP, 1);
    player.getInventory().adds(SHARK, 1);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(6);
    const room = player.getPrivateArea();
    assert.ok(room && room.isKbdInstance === true);

    const beforeWhip = core.World.getItems().filter((g) => g.getItem().getId() === ABYSSAL_WHIP);
    player.appendDeath();
    tick(8);

    assert.equal(room.isDestroyed(), true, "UIM death destroys private lair");
    assert.deepEqual(tileOf(player), LUMBRIDGE_TILE, "UIM respawns in Lumbridge");
    const pile = core.World.getItems().filter(
      (g) => g.getPrivateArea() == null
        && g.getPosition().getX() === SPIDER_LANDING[0]
        && g.getPosition().getY() === SPIDER_LANDING[1]
        && g.getPosition().getZ() === SPIDER_LANDING[2]
        && (g.getItem().getId() === ABYSSAL_WHIP || g.getItem().getId() === SHARK)
        && !beforeWhip.includes(g),
    );
    assert.ok(pile.some((g) => g.getItem().getId() === ABYSSAL_WHIP), "UIM whip dropped on open-world floor beside spider room lever");
    assert.ok(pile.some((g) => g.getItem().getId() === SHARK), "UIM shark dropped on open-world floor beside spider room lever");
    for (const g of pile) core.ItemOnGroundManager.deregister(g);
  }
});

test("mid-pull death, logout, and shutdown refund the 50,000-coin fee", (t) => {
  const COINS = core.ItemIdentifiers.COINS;

  // Mid-pull death (at tick 1, after paying from bank) refunds 50k to bank before respawn save.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getBank(0).add(new core.Item(COINS, 100000));
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    assert.equal(player.getBank(0).getAmount(COINS), 50000);
    tick(1);
    player.appendDeath();
    tick(8);
    assert.equal(player.getPrivateArea(), null, "never entered private lair");
    assert.equal(player.getBank(0).getAmount(COINS), 100000, "mid-pull death refunds 50k back to bank");
    assert.deepEqual(tileOf(player), LUMBRIDGE_TILE);
    tick(4);
  }

  // Unskulled inventory-paid mid-pull death (1 whip + 50k coins, <= 3 items kept) across ticks 0..5 refunds 50k before dropItems and keeps both.
  for (const deathTick of [0, 1, 2, 3, 4, 5]) {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(core.ItemIdentifiers.ABYSSAL_WHIP, 1);
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    assert.equal(player.getInventory().getAmount(COINS), 0);
    if (deathTick > 0) tick(deathTick);
    player.appendDeath();
    tick(8);
    assert.notEqual(player.getPrivateArea()?.isKbdInstance, true, `tick ${deathTick}: never entered private lair`);
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.ABYSSAL_WHIP), 1, `tick ${deathTick}: whip kept`);
    assert.equal(player.getInventory().getAmount(COINS), 50000, `tick ${deathTick}: refunded 50k kept under normal death rules`);
    const respawnSave = PlayerSave.fromPlayer(player);
    assert.equal(
      respawnSave.getInventory().reduce((sum, it) => sum + (it?.getId?.() === COINS ? it.getAmount() : 0), 0),
      50000,
      `tick ${deathTick}: refunded 50k persisted in respawn save`,
    );
    if (player.getPrivateArea() && !player.getPrivateArea().isKbdInstance) {
      player.getPrivateArea().leave?.(player, false);
    }
    tick(6);
  }

  // Unskulled mid-pull death carrying 4 whips + 50k coins -> refunded BEFORE dropItems so 3 whips are kept and 50k is not sheltered past dropItems.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    for (let w = 0; w < 4; w++) player.getInventory().adds(core.ItemIdentifiers.ABYSSAL_WHIP, 1);
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(1);
    player.appendDeath();
    tick(8);
    assert.notEqual(player.getPrivateArea()?.isKbdInstance, true, "never entered private lair");
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.ABYSSAL_WHIP), 3, "3 most valuable whips kept");
    assert.equal(player.getInventory().getAmount(COINS), 0, "50k coins not sheltered past dropItems");
    if (player.getPrivateArea() && !player.getPrivateArea().isKbdInstance) {
      player.getPrivateArea().leave?.(player, false);
    }
    tick(6);
  }

  // Skulled PvP death carrying 100k coins (paid 50k inv) -> refunded BEFORE dropItems so killer gets all 100k and victim keeps 0.
  {
    const { player: victim } = makeActor(t, ENTRANCE_TILE);
    const { player: killer } = makeActor(t, SPIDER_LANDING);
    victim.setSkullType(core.SkullType.WHITE_SKULL);
    victim.setSkullTimer(100);
    victim.getInventory().adds(COINS, 100000);
    clickLever(victim, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(victim, 1), true);
    assert.equal(victim.getInventory().getAmount(COINS), 50000);
    tick(1);
    const coinsBefore = core.World.getItems().filter((g) => g.getItem().getId() === COINS);
    victim.getCombat().addDamage(killer, 99);
    victim.appendDeath();
    tick(8);
    assert.equal(victim.getInventory().getAmount(COINS), 0, "skulled PvP victim keeps 0 coins");
    const droppedCoins = core.World.getItems().filter((g) => g.getItem().getId() === COINS && !coinsBefore.includes(g));
    const droppedTotal = droppedCoins.reduce((sum, g) => sum + g.getItem().getAmount(), 0);
    assert.equal(droppedTotal, 100000, "PvP killer receives full 100k coins (50k fee not sheltered)");
    for (const g of droppedCoins) core.ItemOnGroundManager.deregister(g);
    tick(6);
  }

  // Skulled PvP death carrying 20k inv + 50k bank (paid 20k inv + 30k bank) -> killer gets 20k, bank keeps 50k, victim keeps 0 in inv.
  {
    const { player: victim } = makeActor(t, ENTRANCE_TILE);
    const { player: killer } = makeActor(t, SPIDER_LANDING);
    victim.setSkullType(core.SkullType.WHITE_SKULL);
    victim.setSkullTimer(100);
    victim.getInventory().adds(COINS, 20000);
    victim.getBank(0).add(new core.Item(COINS, 50000));
    clickLever(victim, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(victim, 1), true);
    assert.equal(victim.getInventory().getAmount(COINS), 0);
    assert.equal(victim.getBank(0).getAmount(COINS), 20000);
    tick(1);
    const coinsBefore = core.World.getItems().filter((g) => g.getItem().getId() === COINS);
    victim.getCombat().addDamage(killer, 99);
    victim.appendDeath();
    tick(8);
    assert.equal(victim.getInventory().getAmount(COINS), 0, "skulled PvP victim keeps 0 carried coins");
    assert.equal(victim.getBank(0).getAmount(COINS), 50000, "bank's 30k share returned to bank");
    const droppedCoins = core.World.getItems().filter((g) => g.getItem().getId() === COINS && !coinsBefore.includes(g));
    const droppedTotal = droppedCoins.reduce((sum, g) => sum + g.getItem().getAmount(), 0);
    assert.equal(droppedTotal, 20000, "PvP killer receives victim's carried 20k coins");
    for (const g of droppedCoins) core.ItemOnGroundManager.deregister(g);
    tick(6);
  }

  // UIM mid-pull death (carries ONLY 50k coins) -> refunded BEFORE dropItems so UIM keeps 0 and 50k drops on floor as without a pull.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.setAttribute("ironman:mode", "ultimate");
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(2);
    const coinsBefore = core.World.getItems().filter((g) => g.getItem().getId() === COINS);
    player.appendDeath();
    tick(8);
    assert.equal(player.getInventory().getAmount(COINS), 0, "UIM keeps nothing on mid-pull death");
    const droppedCoins = core.World.getItems().filter((g) => g.getItem().getId() === COINS && !coinsBefore.includes(g));
    const droppedTotal = droppedCoins.reduce((sum, g) => sum + g.getItem().getAmount(), 0);
    assert.equal(droppedTotal, 50000, "UIM refunded 50k drops onto Wilderness floor as without a pull");
    for (const g of droppedCoins) core.ItemOnGroundManager.deregister(g);
    tick(6);
  }

  // Full-inventory mid-pull death (50k coins + 27 logs + worn bronze med helm -> pay 50k -> unequip helm -> full inventory):
  // Skulled PvP death drops all 50k to the killer via extraDrops (never sheltered in bank).
  {
    const LOGS = core.ItemIdentifiers.LOGS;
    const HELM = core.ItemIdentifiers.BRONZE_MED_HELM;
    const { player: victim } = makeActor(t, ENTRANCE_TILE);
    const { player: killer } = makeActor(t, SPIDER_LANDING);
    victim.setSkullType(core.SkullType.WHITE_SKULL);
    victim.setSkullTimer(100);
    victim.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(HELM, 1));
    victim.getInventory().adds(COINS, 50000);
    for (let i = 0; i < 27; i++) victim.getInventory().add(new core.Item(LOGS, 1));
    clickLever(victim, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(victim, 1), true);
    tick(1);
    // Unequip helm into the freed 28th slot so inventory is full with 0 coins.
    victim.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
    victim.getInventory().add(new core.Item(HELM, 1));
    assert.equal(victim.getInventory().getFreeSlots(), 0);

    const coinsBefore = core.World.getItems().filter((g) => g.getItem().getId() === COINS);
    victim.getCombat().addDamage(killer, 99);
    victim.appendDeath();
    tick(8);
    assert.equal(victim.getInventory().getAmount(COINS), 0, "skulled full-inv victim keeps 0 coins");
    assert.equal(victim.getBank(0).getAmount(COINS), 0, "full-inv fee is not sheltered in bank");
    const droppedCoins = core.World.getItems().filter((g) => g.getItem().getId() === COINS && !coinsBefore.includes(g));
    const droppedTotal = droppedCoins.reduce((sum, g) => sum + g.getItem().getAmount(), 0);
    assert.equal(droppedTotal, 50000, "PvP killer receives full 50k fee via extraDrops");
    for (const g of droppedCoins) core.ItemOnGroundManager.deregister(g);
    tick(6);
  }

  // Full-inventory mid-pull death for UIM -> drops 50k onto Wilderness floor via extraDrops (never into bank).
  {
    const LOGS = core.ItemIdentifiers.LOGS;
    const HELM = core.ItemIdentifiers.BRONZE_MED_HELM;
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.setAttribute("ironman:mode", "ultimate");
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(HELM, 1));
    player.getInventory().adds(COINS, 50000);
    for (let i = 0; i < 27; i++) player.getInventory().add(new core.Item(LOGS, 1));
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(1);
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
    player.getInventory().add(new core.Item(HELM, 1));
    assert.equal(player.getInventory().getFreeSlots(), 0);

    const coinsBefore = core.World.getItems().filter((g) => g.getItem().getId() === COINS);
    player.appendDeath();
    tick(8);
    assert.equal(player.getInventory().getAmount(COINS), 0, "UIM keeps 0 coins");
    assert.equal(player.getBank(0).getAmount(COINS), 0, "UIM never receives coins in bank");
    const droppedCoins = core.World.getItems().filter((g) => g.getItem().getId() === COINS && !coinsBefore.includes(g));
    const droppedTotal = droppedCoins.reduce((sum, g) => sum + g.getItem().getAmount(), 0);
    assert.equal(droppedTotal, 50000, "UIM full-inv 50k fee drops on Wilderness floor via extraDrops");
    for (const g of droppedCoins) core.ItemOnGroundManager.deregister(g);
    tick(6);
  }

  // Full-inventory mid-pull unskulled PvM death -> 50k goes to gravestone via extraDrops (not bank).
  {
    const LOGS = core.ItemIdentifiers.LOGS;
    const HELM = core.ItemIdentifiers.BRONZE_MED_HELM;
    const { player } = makeActor(t, ENTRANCE_TILE);
    PluginManager.emitCustomEvent("gravestones:met-death", { player });
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(HELM, 1));
    player.getInventory().adds(COINS, 50000);
    for (let i = 0; i < 27; i++) player.getInventory().add(new core.Item(LOGS, 1));
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(1);
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
    player.getInventory().add(new core.Item(HELM, 1));
    assert.equal(player.getInventory().getFreeSlots(), 0);

    player.appendDeath();
    tick(8);
    assert.equal(player.getBank(0).getAmount(COINS), 0, "full-inv PvM fee is not routed to bank");
    const grave = player.getAttribute("gravestones:grave");
    assert.ok(grave, "gravestone created for full-inv mid-pull PvM death");
    const graveCoins = grave.items.filter((it) => it.id === COINS).reduce((sum, it) => sum + it.amount, 0);
    assert.equal(graveCoins, 50000, "full-inv 50k fee goes into gravestone via extraDrops");
    tick(6);
  }

  // Full-inventory mid-pull non-death logout for UIM -> 50k saved as owed (never into bank, never on the floor to despawn offline).
  {
    const LOGS = core.ItemIdentifiers.LOGS;
    const HELM = core.ItemIdentifiers.BRONZE_MED_HELM;
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.setAttribute("ironman:mode", "ultimate");
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(HELM, 1));
    player.getInventory().adds(COINS, 50000);
    for (let i = 0; i < 27; i++) player.getInventory().add(new core.Item(LOGS, 1));
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(1);
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
    player.getInventory().add(new core.Item(HELM, 1));
    assert.equal(player.getInventory().getFreeSlots(), 0);

    const coinsBefore = core.World.getItems().filter((g) => g.getItem().getId() === COINS);
    player.onLogout();
    assert.equal(player.getBank(0).getAmount(COINS), 0, "UIM never receives coins in bank on logout");
    const droppedCoins = core.World.getItems().filter((g) => g.getItem().getId() === COINS && !coinsBefore.includes(g));
    assert.equal(droppedCoins.length, 0, "UIM full-inv logout leaves no coins on the floor");
    assert.equal(PlayerSave.fromPlayer(player).attributes[Instance.PRIVATE_FEE_OWED_ATTRIBUTE], 50000, "50k owed in the logout save");
    tick(6);
  }

  // Full-inventory mid-pull reversed fastForward() (a logout or shutdown landing) for UIM -> 50k owed, never on a floor (public KBD lair or lever).
  {
    const LOGS = core.ItemIdentifiers.LOGS;
    const HELM = core.ItemIdentifiers.BRONZE_MED_HELM;
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.setAttribute("ironman:mode", "ultimate");
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(HELM, 1));
    player.getInventory().adds(COINS, 50000);
    for (let i = 0; i < 27; i++) player.getInventory().add(new core.Item(LOGS, 1));
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(1);
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
    player.getInventory().add(new core.Item(HELM, 1));
    assert.equal(player.getInventory().getFreeSlots(), 0);

    const coinsBefore = core.World.getItems().filter((g) => g.getItem().getId() === COINS);
    const pullTask = player.getAttribute("agility.obstacle");
    pullTask.fastForward();
    assert.deepEqual(tileOf(player), SPIDER_LANDING, "UIM fastForward ends beside spider room lever");
    assert.equal(player.getBank(0).getAmount(COINS), 0, "UIM never receives coins in bank on fastForward");
    const newCoins = core.World.getItems().filter((g) => g.getItem().getId() === COINS && !coinsBefore.includes(g));
    assert.equal(newCoins.length, 0, "reversed fastForward leaves no coins on any floor");
    assert.equal(player.getAttribute(Instance.PRIVATE_FEE_OWED_ATTRIBUTE), 50000, "UIM overflow coins owed for the next login");
    tick(6);
  }

  // Full-inventory mid-pull non-death logout when bank tab 0 is at MAX_SLOTS (1,410) with no coins -> 50k owed instead of lost.
  {
    const LOGS = core.ItemIdentifiers.LOGS;
    const HELM = core.ItemIdentifiers.BRONZE_MED_HELM;
    const { player } = makeActor(t, ENTRANCE_TILE);
    const bank0 = player.getBank(0);
    const maxSlots = core.Bank.MAX_SLOTS;
    const items = [];
    for (let id = 1; items.length < maxSlots; id++) {
      if (id === COINS) continue;
      const def = core.ItemDefinition.forId(id);
      if (def && def.getName() && !def.isNoted() && def.getPlaceholderId() !== id) {
        items.push(new core.Item(id, 1));
      }
    }
    bank0.setItems(items);
    assert.equal(core.Bank.withoutLimit(player, () => bank0.getFreeSlots()), 0, "bank tab 0 at MAX_SLOTS capacity");
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(HELM, 1));
    player.getInventory().adds(COINS, 50000);
    for (let i = 0; i < 27; i++) player.getInventory().add(new core.Item(LOGS, 1));
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(1);
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
    player.getInventory().add(new core.Item(HELM, 1));
    assert.equal(player.getInventory().getFreeSlots(), 0);

    const coinsBefore = core.World.getItems().filter((g) => g.getItem().getId() === COINS);
    player.onLogout();
    assert.equal(bank0.getAmount(COINS), 0, "1,410-slot full bank tab cannot accept new coins stack");
    const droppedCoins = core.World.getItems().filter((g) => g.getItem().getId() === COINS && !coinsBefore.includes(g));
    assert.equal(droppedCoins.length, 0, "full-inv + full bank logout leaves no coins on the floor");
    assert.equal(PlayerSave.fromPlayer(player).attributes[Instance.PRIVATE_FEE_OWED_ATTRIBUTE], 50000, "50k owed in the logout save instead of destroyed");
    tick(6);
  }

  // Reversed hook order: Agility fastForward() runs while player is dying during shutdown -> no free public-lair teleport + 50k refunded once.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(2);
    player.setHitpoints(0);
    const pullTask = player.getAttribute("agility.obstacle");
    pullTask.fastForward();
    assert.deepEqual(tileOf(player), SPIDER_LANDING, "reversed fastForward while dying still returns to spider room lever, not public lair");
    assert.equal(player.getAttribute(Instance.PRIVATE_INSIDE_ATTRIBUTE), true);
    Instance._test.onServerShutdown();
    assert.equal(player.getInventory().getAmount(COINS), 50000, "50k refunded once on shutdown after reversed fastForward while dying");
    tick(4);
  }
});

test("resetAttributes + real PlayerDeathTask inside private lair cleans up instance and keeps respawned player in Lumbridge on relog", (t) => {
  const COINS = core.ItemIdentifiers.COINS;
  const { player } = makeActor(t, ENTRANCE_TILE);
  // Regression for Finding 1: resetAttributes() sets player.isDying = false (boolean field).
  player.resetAttributes();
  player.setHitpoints(99);
  player.getInventory().adds(COINS, 50000);

  clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
  assert.ok(core.MultiChatboxPrompt.getPending(player), "Private prompt opens after resetAttributes()");
  assert.equal(chooseOption(player, 1), true);
  tick(6);

  const room = player.getPrivateArea();
  assert.ok(room && room.isKbdInstance === true);
  assert.ok(room.boss && room.boss.isRegistered());
  const graveTiles = [];
  spyCustomEvent(t, "gravestones:grave-location", (e) => {
    if (e.player === player && e.tile) graveTiles.push({ ...e.tile });
  });

  // Trigger real PlayerDeathTask (also exercises 2-tick warn() task while isDying === true).
  player.appendDeath();
  tick(8);

  assert.equal(room.isDestroyed(), true, "real PlayerDeathTask destroys private KBD lair");
  assert.equal(room.boss, null, "boss reference cleared on player death");
  assert.equal(player.getPrivateArea(), null, "player detached from destroyed private area");
  assert.deepEqual(tileOf(player), LUMBRIDGE_TILE, "player respawned in Lumbridge");
  assert.equal(player.getAttribute(Instance.PRIVATE_INSIDE_ATTRIBUTE), false, "private-inside cleared before respawn save");

  const respawnSave = PlayerSave.fromPlayer(player);
  assert.equal(Instance.PRIVATE_INSIDE_ATTRIBUTE in respawnSave.attributes, false, "respawn save does not carry private-inside=true");

  const reloaded = makeActor(t, LUMBRIDGE_TILE).player;
  respawnSave.applyToPlayer(reloaded);
  PlayerSave.applyAttributeDefaults(reloaded);
  PluginManager.emitPlayerLogin({ player: reloaded, username: reloaded.getUsername() });
  assert.deepEqual(tileOf(reloaded), LUMBRIDGE_TILE, "relogging after death stays in Lumbridge (not warped to Wilderness)");
  assert.equal(graveTiles.length <= 1, true);

  // PKer-damaged death inside private KBD lair: protected charged Webweaver bow keeps its charges/ether,
  // and PvP drops are not teleported out to Level 42 Wilderness (SPIDER_LANDING).
  {
    const WEBWEAVER_BOW = core.ItemIdentifiers.WEBWEAVER_BOW;
    const SHARK = core.ItemIdentifiers.SHARK;
    const { player: victim } = makeActor(t, ENTRANCE_TILE);
    const { player: killer } = makeActor(t, SPIDER_LANDING);
    victim.getInventory().adds(COINS, 50000);
    const bow = new core.Item(WEBWEAVER_BOW, 1);
    bow.setMeta({ charges: 500 });
    victim.getInventory().add(bow);
    victim.getInventory().adds(SHARK, 1);
    clickLever(victim, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(victim, 1), true);
    tick(6);
    assert.ok(victim.getPrivateArea()?.isKbdInstance === true);
    const beforeItems = core.World.getItems().slice();

    victim.getCombat().addDamage(killer, 50);
    victim.appendDeath();
    tick(8);

    const keptBow = victim.getInventory().getValidItems().find((it) => it.getId() === WEBWEAVER_BOW);
    assert.ok(keptBow, "protected Webweaver bow kept charged in non-Wilderness private lair");
    assert.equal(keptBow.getMeta()?.charges, 500, "Webweaver bow kept its 500 charges");
    const added = core.World.getItems().filter((g) => !beforeItems.includes(g));
    const atLever = added.filter(
      (g) => g.getPrivateArea() == null
        && g.getPosition().getX() === SPIDER_LANDING[0]
        && g.getPosition().getY() === SPIDER_LANDING[1]
        && g.getPosition().getZ() === SPIDER_LANDING[2],
    );
    assert.equal(atLever.length, 0, "PvP-attributed death inside private lair does not teleport loot to Level 42 Wilderness");
    for (const g of added) core.ItemOnGroundManager.deregister(g);
  }

  // Graves-off (Gravestones:enabled = false) death inside private lair drops lost items beside spider room lever via shared dropOutside.
  {
    const WHIP = core.ItemIdentifiers.ABYSSAL_WHIP;
    const SHARK = core.ItemIdentifiers.SHARK;
    const { player: p } = makeActor(t, ENTRANCE_TILE);
    p.getInventory().adds(COINS, 50000);
    for (let w = 0; w < 4; w++) p.getInventory().adds(WHIP, 1);
    p.getInventory().adds(SHARK, 1);
    clickLever(p, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(p, 1), true);
    tick(6);
    const beforeItems = core.World.getItems().slice();
    const origConfig = PluginManager.getPluginConfig.bind(PluginManager);
    const mockConfig = t.mock.method(PluginManager, "getPluginConfig", (key, fallback) => {
      if (key === "Gravestones:enabled") return false;
      return origConfig(key, fallback);
    });
    try {
      p.appendDeath();
      tick(8);
    } finally {
      mockConfig.mock.restore();
    }
    const added = core.World.getItems().filter((g) => !beforeItems.includes(g));
    const outside = added.filter(
      (g) => g.getPrivateArea() == null
        && g.getPosition().getX() === SPIDER_LANDING[0]
        && g.getPosition().getY() === SPIDER_LANDING[1]
        && g.getPosition().getZ() === SPIDER_LANDING[2],
    );
    assert.ok(outside.some((g) => g.getItem().getId() === WHIP), "graves-off 4th whip dropped beside spider room lever");
    assert.ok(outside.some((g) => g.getItem().getId() === SHARK), "graves-off shark dropped beside spider room lever");
    for (const g of added) core.ItemOnGroundManager.deregister(g);
  }
});

test("a save made during the pull has the fee owed until the lair opens", (t) => {
  const COINS = core.ItemIdentifiers.COINS;
  const { player } = makeActor(t, ENTRANCE_TILE);
  player.getInventory().adds(COINS, 20000);
  player.getBank(0).add(new core.Item(COINS, 40000));
  clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
  assert.equal(chooseOption(player, 1), true);
  tick(1);
  const owed = (save) => save.attributes[Instance.PRIVATE_FEE_OWED_ATTRIBUTE] ?? 0;
  const save = PlayerSave.fromPlayer(player);
  assert.equal(owed(save), 50000);
  const { player: again } = makeActor(t, ENTRANCE_TILE);
  save.applyToPlayer(again);
  Instance._test.onPlayerLogin({ player: again });
  assert.equal(again.getInventory().getAmount(COINS) + again.getBank(0).getAmount(COINS), 60000);
  assert.equal(owed(PlayerSave.fromPlayer(again)), 0);
  tick(6);
  assert.equal(player.getPrivateArea()?.isKbdInstance, true);
  assert.equal(owed(PlayerSave.fromPlayer(player)), 0);
});

test("fee coins a logout or shutdown cannot return are saved and paid once at the next login", (t) => {
  const COINS = core.ItemIdentifiers.COINS;
  const LOGS = core.ItemIdentifiers.LOGS;
  const HELM = core.ItemIdentifiers.BRONZE_MED_HELM;
  const OWED = Instance.PRIVATE_FEE_OWED_ATTRIBUTE;
  const coinsOnFloor = () => core.World.getItems().filter((g) => g.getItem().getId() === COINS);

  // Pays 50k from the inventory, then fills the freed slot during the pull: nothing can go back in.
  function fullInventoryPull(player) {
    player.getInventory().resetItems();
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(HELM, 1));
    player.getInventory().adds(COINS, 50000);
    for (let i = 0; i < 27; i++) player.getInventory().add(new core.Item(LOGS, 1));
    player.setLocation(new core.Location(...ENTRANCE_TILE));
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    assert.equal(player.getInventory().getAmount(COINS), 0, "fee paid from inventory");
    tick(1);
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
    player.getInventory().add(new core.Item(HELM, 1));
    assert.equal(player.getInventory().getFreeSlots(), 0);
  }

  function relog(save, tile = LAIR_LANDING) {
    const reloaded = makeActor(t, tile).player;
    save.applyToPlayer(reloaded);
    PlayerSave.applyAttributeDefaults(reloaded);
    return reloaded;
  }

  function login(player) {
    PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  }

  // Ultimate Ironman: logout mid-pull saves the 50k; a login on another copy with a free slot pays it into the inventory, once.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.setAttribute("ironman:mode", "ultimate");
    fullInventoryPull(player);
    const floorBefore = coinsOnFloor();
    player.onLogout();
    assert.equal(coinsOnFloor().filter((g) => !floorBefore.includes(g)).length, 0, "no coins left on the floor to age offline");
    const save = PlayerSave.fromPlayer(player);
    assert.equal(save.attributes[OWED], 50000, "logout save holds the 50k");

    const copy = relog(save);
    assert.equal(copy.getInventory().getAmount(COINS), 0);
    copy.getInventory().delete(LOGS, 1);
    login(copy);
    assert.equal(copy.getInventory().getAmount(COINS), 50000, "login pays the 50k into the inventory");
    assert.equal(copy.getBank(0).getAmount(COINS), 0, "Ultimate Ironman never gets coins in a bank");
    assert.equal(copy.getAttribute(OWED), 0);
    assert.deepEqual(tileOf(copy), SPIDER_LANDING, "still returned beside the lever");

    const again = relog(PlayerSave.fromPlayer(copy));
    login(again);
    assert.equal(again.getInventory().getAmount(COINS), 50000, "second login pays nothing more");
    tick(4);
  }

  // Ultimate Ironman whose inventory is still full at login: the 50k goes on the floor under them then, not while offline.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.setAttribute("ironman:mode", "ultimate");
    fullInventoryPull(player);
    player.onLogout();
    const copy = relog(PlayerSave.fromPlayer(player));
    const floorBefore = coinsOnFloor();
    login(copy);
    const dropped = coinsOnFloor().filter((g) => !floorBefore.includes(g));
    assert.equal(dropped.length, 1, "one stack dropped at login");
    assert.equal(dropped[0].getItem().getAmount(), 50000);
    assert.deepEqual(
      [dropped[0].getPosition().getX(), dropped[0].getPosition().getY(), dropped[0].getPosition().getZ()],
      tileOf(copy),
      "dropped under the player at login",
    );
    assert.equal(copy.getAttribute(OWED), 0);
    for (const g of dropped) core.ItemOnGroundManager.deregister(g);
    tick(4);
  }

  // Normal account with a full bank coin stack: logout saves the 50k; at login the inventory is full, the stack has room again, so it is banked.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    const nearMax = 0x7fffffff - 10000;
    player.getBank(0).add(new core.Item(COINS, nearMax));
    fullInventoryPull(player);
    player.onLogout();
    assert.equal(player.getBank(0).getAmount(COINS), nearMax, "full coin stack takes nothing at logout");
    const save = PlayerSave.fromPlayer(player);
    assert.equal(save.attributes[OWED], 50000);
    const copy = relog(save);
    copy.getBank(0).deleted(COINS, 100000, false);
    login(copy);
    assert.equal(copy.getBank(0).getAmount(COINS), nearMax - 100000 + 50000, "login banks the 50k when the inventory is full");
    assert.equal(copy.getAttribute(OWED), 0);
    tick(4);
  }

  // Shutdown mid-pull saves the 50k once; the shutdown is cancelled, a second pull is cut short by a logout, and the next login pays 100k once.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.setAttribute("ironman:mode", "ultimate");
    player.setRegistered(false);
    assert.equal(core.World.getPlayers().add(player), true);
    player.setNeedsPlacement(false);
    try {
      fullInventoryPull(player);
      const floorBefore = coinsOnFloor();
      PluginManager.emitServerShutdown({});
      assert.equal(player.getAttribute(OWED), 50000, "shutdown save holds the 50k");
      assert.equal(PlayerSave.fromPlayer(player).attributes[OWED], 50000);
      assert.equal(coinsOnFloor().filter((g) => !floorBefore.includes(g)).length, 0, "nothing dropped at shutdown");
      Instance._test.onServerShutdown();
      assert.equal(player.getAttribute(OWED), 50000, "a second shutdown pass adds nothing");
      tick(4);

      fullInventoryPull(player);
      player.onLogout();
      assert.equal(player.getAttribute(OWED), 100000, "second pull's 50k adds to the first");
      assert.equal(coinsOnFloor().filter((g) => !floorBefore.includes(g)).length, 0);
    } finally {
      core.World.getPlayers().remove(player);
    }
    const copy = relog(PlayerSave.fromPlayer(player));
    copy.getInventory().delete(LOGS, 1);
    login(copy);
    assert.equal(copy.getInventory().getAmount(COINS), 100000, "login pays both fees once");
    login(copy);
    assert.equal(copy.getInventory().getAmount(COINS), 100000, "a repeated login hook pays nothing more");
    tick(4);
  }
});

test("multi-tab bank debit, single-tab rollback, and over-capacity bank refund never destroy coins", (t) => {
  const COINS = core.ItemIdentifiers.COINS;
  const LOGS = core.ItemIdentifiers.LOGS;
  const OAK_LOGS = core.ItemIdentifiers.OAK_LOGS;

  // 3a: Multi-tab debit across 2+ custom tabs that empty and pack contiguously ahead of Tab 3 (Tab 1 = 20k, Tab 2 = 30k, Tab 3 = oak logs).
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getBank(0).add(new core.Item(LOGS, 1));
    player.getBank(1).add(new core.Item(COINS, 20000));
    player.getBank(2).add(new core.Item(COINS, 30000));
    player.getBank(3).add(new core.Item(OAK_LOGS, 1));
    player.setCurrentBankTab(3);

    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    let remaining = 0;
    for (let tab = 0; tab < core.Bank.TOTAL_BANK_TABS; tab++) {
      if (tab !== core.Bank.BANK_SEARCH_TAB_INDEX) remaining += player.getBank(tab).getAmount(COINS);
    }
    assert.equal(remaining, 0, "exact 50k debited across compacting tabs 1 and 2");
    assert.equal(core.Bank.getTabCount(player), 1, "tab 3 packed contiguously into tab 1 with no empty tab gap");
    assert.equal(player.getBank(1).getAmount(OAK_LOGS), 1, "tab 3 oak logs shifted cleanly to tab 1");
    assert.equal(player.getCurrentBankTab(), 1, "currentBankTab clamped to packed tab count 1");
    assert.equal(core.Bank.isOpen(player), false, "multi-tab packing did not open closed Bank UI");
    tick(6);
    assert.ok(player.getPrivateArea()?.isKbdInstance, "entered private lair after multi-tab debit");
    Instance.leave(player);
  }

  // 3b: Single-tab rollback when lever:teleport throws (Tab 1 = 50k coins, Tab 2 = oak logs).
  {
    const { player, messages } = makeActor(t, ENTRANCE_TILE);
    player.getBank(0).add(new core.Item(LOGS, 1));
    player.getBank(1).add(new core.Item(COINS, 50000));
    player.getBank(2).add(new core.Item(OAK_LOGS, 1));

    const orig = PluginManager.emitCustomEvent.bind(PluginManager);
    const mockEmit = t.mock.method(PluginManager, "emitCustomEvent", (name, payload) => {
      if (name === "lever:teleport") throw new Error("simulated lever failure");
      return orig(name, payload);
    });
    try {
      clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
      assert.equal(chooseOption(player, 1), true);
      assert.equal(player.getBank(1).getAmount(COINS), 50000, "all 50k coins restored on rollback");
      assert.equal(player.getBank(2).getAmount(OAK_LOGS), 1, "tab 2 oak logs preserved on rollback");
      assert.equal(messages.filter((m) => m.type === core.ChatType.SPAM).length, 0, "no payment spam on rollback");
      assert.ok(messages.some((m) => m.text === "The private lair could not be opened."));
    } finally {
      mockEmit.mock.restore();
    }
  }

  // 3c: Over-capacity bank refund on arrival spawn failure still returns full 50k coins and never opens the closed Bank UI.
  {
    const { player, messages } = makeActor(t, ENTRANCE_TILE);
    player.getBank(0).add(new core.Item(LOGS, 1));
    player.getBank(0).add(new core.Item(OAK_LOGS, 1));
    player.getBank(0).add(new core.Item(COINS, 50000));
    player.setAttribute("bank:capacity", 2);
    player.setCurrentBankTab(2); // stale tab > totalTabs while bank is closed

    const KbdClass = Instance._test.instanceClass();
    const mockSpawn = t.mock.method(KbdClass.prototype, "spawnBoss", () => null);
    try {
      clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
      assert.equal(chooseOption(player, 1), true);
      assert.equal(player.getBank(0).getAmount(COINS), 0);
      assert.equal(core.Bank.isOpen(player), false, "closed bank stays closed after debit");
      assert.equal(player.getInterfaceId(), -1, "no Bank UI opened on debit");
      tick(6);
      assert.equal(player.getBank(0).getAmount(COINS), 50000, "50k refunded even into an over-capacity bank");
      assert.equal(messages.some((m) => m.text.includes("couldn't hold")), false, "no capacity refusal on refund");
      assert.equal(core.Bank.isOpen(player), false, "closed bank stays closed after refund");
      assert.equal(player.getInterfaceId(), -1, "no Bank UI opened on refund");
    } finally {
      mockSpawn.mock.restore();
    }
  }

  // 3d: Emptying active custom bank tab while closed must NOT open the Bank UI in Level 42 Wilderness.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getBank(0).add(new core.Item(core.ItemIdentifiers.SHARK, 10));
    player.getBank(1).add(new core.Item(COINS, 50000));
    player.setCurrentBankTab(1);
    assert.equal(core.Bank.isOpen(player), false);

    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    assert.equal(core.Bank.isOpen(player), false, "emptying tab 1 must not open closed bank UI");
    assert.equal(player.getInterfaceId(), -1, "no Bank interface opened in Wilderness");
    assert.equal(player.getCurrentBankTab(), 0, "currentBankTab clamped cleanly without opening bank");
    tick(6);
    assert.ok(player.getPrivateArea()?.isKbdInstance);
    Instance.leave(player);
  }
});

test("aborted lever pull never warps player to Wilderness on logout (Lumbridge or public lair), and no-op lever:teleport rolls back coins", (t) => {
  const COINS = core.ItemIdentifiers.COINS;

  // 4a: Player teleported away mid-pull (aborted obstacle) -> logout stays in Lumbridge.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(1);
    player.moveTo(new core.Location(...LUMBRIDGE_TILE));
    tick(1);
    assert.equal(Instance._test.pendingPulls.has(player), false, "aborted pull cleared pendingPulls immediately");
    player.onLogout();
    assert.deepEqual(tileOf(player), LUMBRIDGE_TILE, "aborted pull logout keeps player in Lumbridge");
    assert.notEqual(player.getAttribute(Instance.PRIVATE_INSIDE_ATTRIBUTE), true, "aborted pull does not set Wilderness recovery flag");
    tick(4);
  }

  // 4a-public: Aborted Private pull followed later by public KBD lair logout on (2271, 4680, 0) stays in public lair.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(1);
    player.moveTo(new core.Location(...LUMBRIDGE_TILE));
    tick(5);
    // Later enters public KBD lair and logs out on the lair landing tile.
    player.setLocation(new core.Location(...LAIR_LANDING));
    player.onLogout();
    assert.deepEqual(tileOf(player), LAIR_LANDING, "public lair logout after earlier aborted private pull stays in public lair");
    assert.notEqual(player.getAttribute(Instance.PRIVATE_INSIDE_ATTRIBUTE), true);
  }

  // 4a-same-tick: Externally moved mid-pull (admin moveTo without teleport:landed) and logged out OR shut down on the SAME tick (#7939) stays in Lumbridge.
  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    tick(1);
    player.moveTo(new core.Location(...LUMBRIDGE_TILE));
    // Immediate logout on the same tick before ObstacleTask ticks again.
    player.onLogout();
    assert.deepEqual(tileOf(player), LUMBRIDGE_TILE, "same-tick moveTo+logout stays in Lumbridge (#7939)");
    assert.notEqual(player.getAttribute(Instance.PRIVATE_INSIDE_ATTRIBUTE), true, "same-tick moveTo+logout does not set Wilderness recovery flag");
    tick(5);
  }

  {
    const { player } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    player.setRegistered(false);
    assert.equal(core.World.getPlayers().add(player), true, "player added to World.getPlayers()");
    assert.equal(core.World.getPlayers().contains(player), true);
    player.setLocation(new core.Location(...ENTRANCE_TILE));
    player.setNeedsPlacement(false);
    player.getPacketSender().sendInterfaceRemoval();
    try {
      clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
      assert.equal(chooseOption(player, 1), true);
      tick(1);
      player.moveTo(new core.Location(...LUMBRIDGE_TILE));
      // Immediate server shutdown on the same tick before ObstacleTask ticks again.
      PluginManager.emitServerShutdown({});
      assert.deepEqual(tileOf(player), LUMBRIDGE_TILE, "same-tick moveTo+shutdown stays in Lumbridge (#7939)");
      assert.notEqual(player.getAttribute(Instance.PRIVATE_INSIDE_ATTRIBUTE), true, "same-tick moveTo+shutdown does not set Wilderness recovery flag");
      assert.equal(player.getInventory().getAmount(COINS), 50000, "same-tick moveTo+shutdown refunds 50k");
    } finally {
      core.World.getPlayers().remove(player);
      tick(5);
    }
  }

  // 4b: Suppressed / unhandled lever:teleport rolls back coins and emits no payment lines.
  {
    const { player, messages } = makeActor(t, ENTRANCE_TILE);
    player.getInventory().adds(COINS, 50000);
    const orig = PluginManager.emitCustomEvent.bind(PluginManager);
    t.mock.method(PluginManager, "emitCustomEvent", (name, payload) => {
      if (name === "lever:teleport") return;
      return orig(name, payload);
    });

    clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
    assert.equal(chooseOption(player, 1), true);
    assert.equal(player.getInventory().getAmount(COINS), 50000, "coins rolled back when lever:teleport did not start");
    assert.equal(Instance._test.pendingPulls.has(player), false, "no stale pendingPulls entry left behind");
    assert.equal(messages.filter((m) => m.type === core.ChatType.SPAM).length, 0, "no payment spam emitted on no-op");
    assert.ok(messages.some((m) => m.text === "The private lair could not be opened."));
  }
});

test("spawn failure on arrival refunds split inventory+bank coins and returns player beside lever", (t) => {
  const COINS = core.ItemIdentifiers.COINS;
  const { player, messages } = makeActor(t, ENTRANCE_TILE);
  player.getInventory().adds(COINS, 1234);
  // Keep tabs 0 and 1 non-empty so Bank does not compact tab 2 down.
  player.getBank(0).add(new core.Item(core.ItemIdentifiers.LOGS, 1));
  player.getBank(1).add(new core.Item(core.ItemIdentifiers.OAK_LOGS, 1));
  player.getBank(2).add(new core.Item(COINS, 48766));

  const KbdClass = Instance._test.instanceClass();
  t.mock.method(KbdClass.prototype, "spawnBoss", () => null);

  clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
  assert.equal(chooseOption(player, 1), true);
  assert.equal(player.getInventory().getAmount(COINS), 0);
  assert.equal(player.getBank(2).getAmount(COINS), 0);

  tick(6);
  assert.equal(player.getPrivateArea(), null, "no broken private area left attached");
  assert.deepEqual(tileOf(player), SPIDER_LANDING, "player returned beside spider room lever");
  assert.equal(player.getInventory().getAmount(COINS), 1234, "inventory portion refunded");
  assert.equal(player.getBank(2).getAmount(COINS), 48766, "bank portion refunded to original tab");
  assert.ok(messages.some((m) => m.text === "The private lair could not be opened."));
});

test("two simultaneous private lairs are isolated from each other", (t) => {
  const COINS = core.ItemIdentifiers.COINS;
  const a = makeActor(t, ENTRANCE_TILE);
  const b = makeActor(t, ENTRANCE_TILE);
  a.player.getInventory().adds(COINS, 50000);
  b.player.getInventory().adds(COINS, 50000);

  clickLever(a.player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
  chooseOption(a.player, 1);
  tick(6);
  const roomA = a.player.getPrivateArea();
  assert.ok(roomA?.isKbdInstance);

  // Lever is back up after 6 ticks; player B rents their own instance.
  clickLever(b.player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
  chooseOption(b.player, 1);
  tick(6);
  const roomB = b.player.getPrivateArea();
  assert.ok(roomB?.isKbdInstance);
  assert.notEqual(roomA, roomB);
  assert.notEqual(roomA.boss, roomB.boss);

  Instance.leave(a.player);
  assert.equal(roomA.isDestroyed(), true);
  assert.equal(roomB.isDestroyed(), false);
  assert.equal(roomB.boss.isRegistered(), true);
});

// Last: the listener stays registered.
test("a held teleport (Deadman's timer) takes the private fee only when the pull goes ahead", (t) => {
  let held = null;
  PluginManager.createApi("KbdConfirmTest").onCustomEvent("teleport:confirm", (request) => {
    const proceed = request.proceed;
    request.proceed = () => { held = proceed; };
  });
  const { player } = makeActor(t, ENTRANCE_TILE);
  const COINS = core.ItemIdentifiers.COINS;
  player.getInventory().adds(COINS, 60000);
  clickLever(player, ENTRANCE_LEVER_ID, ENTRANCE_TILE, 5);
  assert.equal(chooseOption(player, 1), true);
  assert.equal(player.getInventory().getAmount(COINS), 60000);
  held();
  assert.equal(player.getInventory().getAmount(COINS), 10000);
});
