// Run after `yarn build`: node --test tests/lumbridge-swamp-shack-door.test.cjs
//
// The Lumbridge Swamp shed door (zanarisdoor 2406 at 3202,3169; Wiki: Door (Lumbridge Swamp)).
// rsprox 3174 (rev 232) ticks 55, 65-67 and 460-463: no staff, Open puts inviswall 38848 on the
// doorway and zanarisdoor_open (10363) west, sound 62, steps the player onto the doorway tile and
// shuts two ticks later. rsprox 3173 (rev 232) ticks 6684-6689 and 6703-6707: with the Dramen staff,
// "The world starts to shimmer..." plays, the player is stepped onto the shed tile, then the vanish
// (3265 delay 30, gfx 569, sound 1098) starts a tick later and lands three ticks after that (3266).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");
const { RegionManager } = require("../dist/game/collision/RegionManager");

const DOOR = 2406;
const OPEN_LEAF = 10363;
const INVISWALL = 38848;
const SHED = [3202, 3169, 0];
const INSIDE = [3203, 3169, 0];
const ZANARIS = [2452, 4473, 0];
const DRAMEN_STAFF = 772;
const LUNAR_STAFF = 9084;
const CLUE_SCROLL = 10180; // Clue scroll (easy): Dance in the shack in Lumbridge Swamp

let core;
let quest;
let next = 6400;
const players = [];
const hookErrors = [];
const originalError = console.error;

before(async () => {
  console.error = (...args) => { hookErrors.push(args.map(String)); originalError(...args); };
  const worldConfig = require("../dist/game/definition/WorldDefinition");
  const readConfig = worldConfig.readWorldConfig;
  const config = mock.method(worldConfig, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  try {
    await CachePipeline.initialize(path.resolve(__dirname, ".."));
    PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
    core = PluginManager.getCoreApi();
    core.ObjectDefinition.init();
    core.RegionManager.init();
    core.RegionManager.loadMapFiles(3202, 3169);
    PluginManager.emitServerStartup({});
    quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().filter((q) => q.key === "lost_city").at(-1);
    assert.ok(quest, "real Lost City registration");
  } finally { config.mock.restore(); }
});

after(() => {
  try {
    for (const p of players) {
      try { if (p.isRegistered()) PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() }); } catch {}
      try { core.TaskManager.cancelTasks(p); } catch {}
      try { core.TaskManager.cancelTasks(p.getIndex()); } catch {}
      try { if (core.World.getPlayers().get(p.getIndex()) === p) core.World.getPlayers().remove(p); } catch {}
    }
    PluginManager.emitServerShutdown({});
  } finally {
    console.error = originalError;
    assert.deepEqual(hookErrors, [], "no runtime hook errors");
  }
});

const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const locsAt = (x, y) => (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 0)) ?? [])
  .filter((o) => o.getLocation().getX() === x && o.getLocation().getY() === y).map((o) => o.getId());
const doorOpen = () => locsAt(SHED[0], SHED[1]).includes(INVISWALL)
  && locsAt(SHED[0] - 1, SHED[1]).includes(OPEN_LEAF) && !locsAt(SHED[0], SHED[1]).includes(DOOR);
const doorShut = () => locsAt(SHED[0], SHED[1]).includes(DOOR)
  && !locsAt(SHED[0], SHED[1]).includes(INVISWALL) && !locsAt(SHED[0] - 1, SHED[1]).includes(OPEN_LEAF);
const settle = () => { for (let i = 0; i < 12; i++) core.World.process(); };

function nativeActor(t, from, { staff = false, stage = 0, clue = false, eliteDiary = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...from));
  const name = "swampshed" + next++;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  players.push(player);
  for (let turns = 0; turns < 3; turns++) core.World.process();
  assert.equal(player.isNeedsPlacement(), false);
  assert.equal(player.busy(), false);
  player.setRunEnergyUnits(9000);
  if (staff) player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(staff === true ? DRAMEN_STAFF : staff, 1));
  if (clue) {
    const Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
    const { byName } = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");
    const tier = byName.get("easy");
    const item = new core.Item(CLUE_SCROLL, 1).setMetaValue(Runtime.metaKey(tier),
      { version: 1, token: "shack-clue-" + next, revision: 0, completed: 0, length: 2, row: 2104 });
    player.getInventory().add(item, false);
  }
  if (stage) quest.setStage(player, stage);
  if (eliteDiary) {
    const { BY_KEY } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
    const lumbridge = BY_KEY.get("lumbridge");
    player.setAttribute("achievement-diaries:tasks", { lumbridge: lumbridge.tiers.elite.tasks.map((task) => task.key) });
  }
  const messages = [], animations = [], graphics = [], sounds = [];
  const sendMessage = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (text) => { messages.push([core.World.getProcessCycle(), String(text)]); return sendMessage(text); });
  const performAnimation = player.performAnimation.bind(player);
  t.mock.method(player, "performAnimation", (animation) => {
    animations.push([core.World.getProcessCycle(), animation?.getId?.(), animation?.getDelay?.()]);
    return performAnimation(animation);
  });
  const performGraphic = player.performGraphic.bind(player);
  t.mock.method(player, "performGraphic", (graphic) => {
    graphics.push([core.World.getProcessCycle(), graphic?.getId?.()]);
    return performGraphic(graphic);
  });
  const sender = player.getPacketSender();
  const sendSound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (...args) => {
    sounds.push([core.World.getProcessCycle(), ...args]);
    return sendSound(...args);
  });
  t.after(() => {
    try { PluginManager.emitPlayerLogout({ player, username: player.getUsername() }); } catch {}
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  const frames = [];
  const run = (count, onCycle) => {
    for (let i = 0; i < count; i++) {
      core.World.process();
      const frame = { cycle: core.World.getProcessCycle(), at: at(player) };
      frames.push(frame);
      if (onCycle) onCycle(frame);
    }
  };
  return { player, connection, messages, animations, graphics, sounds, frames, run };
}

const clickDoor = (actor) => actor.connection.dispatch([{ type: "object_option", id: DOOR, x: SHED[0], y: SHED[1], clickType: 1 }]);
const hasMessage = (actor, text) => actor.messages.find(([, message]) => message === text);

test("shed door without staff: Open swaps the doorway to inviswall + open leaf, steps inside and shuts two ticks later", async (t) => {
  settle();
  assert.ok(doorShut());
  const f = nativeActor(t, [SHED[0] - 1, SHED[1]]);
  const input = core.World.getProcessCycle();
  await clickDoor(f);
  assert.ok(doorShut(), "input is queued until the owner's World turn");
  let openCycle, closeCycle, stepCycle;
  f.run(8, ({ cycle }) => {
    if (doorOpen() && openCycle == null) openCycle = cycle;
    if (at(f.player)[0] === SHED[0] && at(f.player)[1] === SHED[1] && stepCycle == null) stepCycle = cycle;
    if (openCycle != null && doorShut() && closeCycle == null) closeCycle = cycle;
  });
  assert.equal(openCycle, input + 1, "Open operates on the click turn");
  assert.equal(stepCycle, openCycle, "the player crosses onto the doorway tile on the opening tick");
  assert.equal(closeCycle, openCycle + 2, "the closed door returns two ticks later");
  assert.deepEqual(at(f.player), SHED, "the player stepped onto the doorway tile inside");
  assert.deepEqual(f.sounds.filter(([, id]) => id === 62).map(([cycle]) => cycle), [openCycle], "one door_open (62)");
  assert.ok(doorShut());
  settle();

  const leaving = nativeActor(t, INSIDE);
  const leaveInput = core.World.getProcessCycle();
  await clickDoor(leaving);
  let leaveOpen, leaveClose, leaveStepCycle;
  leaving.run(12, ({ cycle }) => {
    if (doorOpen() && leaveOpen == null) leaveOpen = cycle;
    if (at(leaving.player)[0] === SHED[0] - 1 && at(leaving.player)[1] === SHED[1] && leaveStepCycle == null) {
      leaveStepCycle = cycle;
    }
    if (leaveOpen != null && doorShut() && leaveClose == null) leaveClose = cycle;
  });
  assert.ok(Number.isInteger(leaveOpen), "the same door lets the player back out");
  assert.equal(leaveStepCycle, leaveOpen, "the player steps outside on the opening tick");
  assert.equal(leaveClose, leaveOpen + 2, "still two ticks");
  assert.ok(leaveOpen >= leaveInput + 1);
  assert.deepEqual(at(leaving.player), [SHED[0] - 1, SHED[1], 0], "the player ends outside");
  assert.ok(leaving.sounds.some(([, id]) => id === 62));
});

test("shed door with Dramen staff: shimmer line, forced step inside, then vanish on the next tick and arrival three ticks later", async (t) => {
  settle();
  assert.ok(doorShut());
  const f = nativeActor(t, [SHED[0] - 1, SHED[1]], { staff: true, stage: 5 });
  const input = core.World.getProcessCycle();
  await f.connection.dispatch([
    { type: "object_option", id: DOOR, x: SHED[0], y: SHED[1], clickType: 1 },
    { type: "object_option", id: DOOR, x: SHED[0], y: SHED[1], clickType: 1 },
  ]);
  f.run(10);
  const message = hasMessage(f, "The world starts to shimmer...");
  assert.equal(f.messages.filter(([, text]) => text === "The world starts to shimmer...").length, 1,
    "a second click on the same tick cannot restart or repeat the sequence");
  assert.ok(message, "the recorded game line is sent");
  const vanish = f.animations.find(([, id]) => id === 3265);
  assert.ok(vanish, "human_fairy_vanish (3265) plays");
  const stepFrame = f.frames.find((frame) => frame.at[0] === SHED[0] && frame.at[1] === SHED[1]);
  assert.ok(stepFrame, "the player is forced onto the shed tile first");
  assert.equal(message[0], stepFrame.cycle, "an in-reach click shows the line and takes the forced step on the same tick");
  assert.ok(stepFrame.cycle < vanish[0], `the player steps inside before the vanish: step ${stepFrame.cycle}, vanish ${vanish[0]}`);
  assert.equal(vanish[0], stepFrame.cycle + 1, "the vanish starts on the tick after the step");
  assert.equal(vanish[2], 30, "client animation delay 30, not 30 ticks");
  assert.deepEqual(f.graphics.filter(([, id]) => id === 569).map(([cycle]) => cycle), [vanish[0]], "fairy_flower_ring (569) on the vanish tick");
  assert.deepEqual(f.sounds.filter(([, id]) => id === 1098).map(([cycle]) => cycle), [vanish[0]], "fairy sound 1098 on the vanish tick");
  const arrive = f.animations.find(([, id]) => id === 3266);
  assert.ok(arrive, "human_fairy_appear (3266) plays on arrival");
  assert.equal(arrive[0], vanish[0] + 3, "arrival is three ticks after the vanish");
  assert.deepEqual(at(f.player), ZANARIS);
  assert.equal(quest.isComplete(f.player), true);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.hasFlag("movement:ignore-clipping"), false);
  assert.ok(f.frames.every((frame) => !locsAt(SHED[0], SHED[1]).includes(INVISWALL) || frame.cycle === 0),
    "the staff route never swaps the door loc");
  assert.ok(doorShut(), "the door stays closed");
  assert.ok(!f.sounds.some(([, id]) => id === 62), "no door_open sound");
  assert.ok(input <= message[0]);
  settle();
});

test("shed door with Dramen staff: a walked approach shows the line, steps in and vanishes in recorded order", async (t) => {
  settle();
  const f = nativeActor(t, [SHED[0] - 3, SHED[1]], { staff: true, stage: 5 });
  await clickDoor(f);
  f.run(18);
  const message = hasMessage(f, "The world starts to shimmer...");
  const vanish = f.animations.find(([, id]) => id === 3265);
  const stepFrame = f.frames.find((frame) => frame.at[0] === SHED[0] && frame.at[1] === SHED[1]);
  assert.ok(message && vanish && stepFrame);
  assert.equal(message[0], stepFrame.cycle - 1, "a walked approach shows the line one tick before the forced step");
  assert.ok(stepFrame.cycle < vanish[0]);
  assert.equal(vanish[0], stepFrame.cycle + 1, "vanish is one tick after the step");
  assert.equal(f.animations.find(([, id]) => id === 3266)[0], vanish[0] + 3);
  assert.deepEqual(at(f.player), ZANARIS);
  assert.equal(quest.isComplete(f.player), true);
});

test("shed door with a Lunar staff, an enhanced Dramen staff (Wiki: Lunar staff): a walked approach shows the line, steps in and vanishes in recorded order", async (t) => {
  settle();
  const f = nativeActor(t, [SHED[0] - 3, SHED[1]], { staff: LUNAR_STAFF, stage: 5 });
  await clickDoor(f);
  f.run(18);
  const message = hasMessage(f, "The world starts to shimmer...");
  const vanish = f.animations.find(([, id]) => id === 3265);
  const stepFrame = f.frames.find((frame) => frame.at[0] === SHED[0] && frame.at[1] === SHED[1]);
  assert.ok(message && vanish && stepFrame);
  assert.equal(message[0], stepFrame.cycle - 1, "a walked approach shows the line one tick before the forced step");
  assert.ok(stepFrame.cycle < vanish[0]);
  assert.equal(vanish[0], stepFrame.cycle + 1, "vanish is one tick after the step");
  assert.equal(f.animations.find(([, id]) => id === 3266)[0], vanish[0] + 3);
  assert.deepEqual(at(f.player), ZANARIS);
  assert.equal(quest.isComplete(f.player), true);
});

test("shed door with an unready Dramen staff keeps the refusal and does not open", async (t) => {
  settle();
  const f = nativeActor(t, [SHED[0] - 1, SHED[1]], { staff: true, stage: 4 });
  await clickDoor(f);
  f.run(5);
  assert.ok(hasMessage(f, "The staff does not yet respond to this doorway."));
  assert.deepEqual(at(f.player), [SHED[0] - 1, SHED[1], 0]);
  assert.equal(f.animations.length, 0);
  assert.ok(doorShut());
  assert.equal(quest.getStage(f.player), 4);
});

test("shed door with the elite Lumbridge & Draynor Diary transports without a staff", async (t) => {
  settle();
  const f = nativeActor(t, [SHED[0] - 1, SHED[1]], { eliteDiary: true });
  await clickDoor(f);
  f.run(12);
  assert.ok(hasMessage(f, "The world starts to shimmer..."));
  assert.ok(f.animations.some(([, id]) => id === 3265));
  assert.ok(f.animations.some(([, id]) => id === 3266));
  assert.deepEqual(at(f.player), ZANARIS);
  assert.ok(doorShut(), "the door never opens");
});

test("shed door on the Dance in the shack clue with diary access prompts Zanaris or the shed, and Just enter the shed goes inside", async (t) => {
  settle();
  const f = nativeActor(t, [SHED[0] - 1, SHED[1]], { clue: true, eliteDiary: true });
  await clickDoor(f);
  f.run(1);
  const current = f.player.getDialogueManager().getCurrent();
  assert.ok(current instanceof OptionDialogue, "the door shows the clue option menu");
  assert.equal(current.getTitle(), "A magical force calls you to Zanaris.");
  assert.deepEqual(current.getOptions(), ["Let it transport you to Zanaris.", "Just enter the shed."]);
  assert.deepEqual(at(f.player), [SHED[0] - 1, SHED[1], 0]);
  assert.ok(doorShut());
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 2 }]);
  f.run(1);
  assert.deepEqual(at(f.player), INSIDE, "Just enter the shed moves the player inside");
  assert.ok(doorShut(), "no door swap is needed");
  assert.equal(f.player.getDialogueManager().isActive(), false);
});

test("shed door on the Dance in the shack clue with a staff can still choose Zanaris", async (t) => {
  settle();
  const f = nativeActor(t, [SHED[0] - 1, SHED[1]], { clue: true, staff: true, stage: 5 });
  await clickDoor(f);
  f.run(1);
  const current = f.player.getDialogueManager().getCurrent();
  assert.ok(current instanceof OptionDialogue);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 1 }]);
  f.run(10);
  const message = hasMessage(f, "The world starts to shimmer...");
  const vanish = f.animations.find(([, id]) => id === 3265);
  const step = f.frames.find((frame) => frame.at[0] === SHED[0] && frame.at[1] === SHED[1]);
  assert.ok(message && vanish && step);
  assert.ok(step.cycle < vanish[0]);
  assert.deepEqual(at(f.player), ZANARIS);
  assert.equal(quest.isComplete(f.player), true);
});

test("the Dance in the shack clue without Zanaris access leaves the shed door ordinary, with no prompt", async (t) => {
  settle();
  const f = nativeActor(t, [SHED[0] - 1, SHED[1]], { clue: true });
  await clickDoor(f);
  f.run(8);
  assert.equal(f.player.getDialogueManager().isActive(), false, "no clue prompt without staff access or the diary");
  assert.deepEqual(at(f.player), SHED, "the ordinary pass-through door let the clue holder inside");
  assert.ok(doorShut());
});

test("the Dance in the shack clue with an unready Dramen staff keeps the staff refusal, with no prompt", async (t) => {
  settle();
  const f = nativeActor(t, [SHED[0] - 1, SHED[1]], { clue: true, staff: true, stage: 4 });
  await clickDoor(f);
  f.run(2);
  assert.equal(f.player.getDialogueManager().isActive(), false, "no clue prompt while the staff has no access");
  assert.ok(hasMessage(f, "The staff does not yet respond to this doorway."));
  assert.deepEqual(at(f.player), [SHED[0] - 1, SHED[1], 0]);
});

test("Open from inside the shed always walks the player out, even with the clue, a made staff or the diary", async (t) => {
  for (const [label, options, stage] of [
    ["clue only", { clue: true }, 0],
    ["clue and made staff", { clue: true, staff: true, stage: 5 }, 5],
    ["made staff", { staff: true, stage: 5 }, 5],
    ["elite diary", { eliteDiary: true }, 0],
  ]) {
    await t.test(label, async (sub) => {
      settle();
      const f = nativeActor(sub, INSIDE, options);
      await clickDoor(f);
      f.run(12);
      assert.deepEqual(at(f.player), [SHED[0] - 1, SHED[1], 0], `${label}: Open from inside ends outside`);
      assert.equal(f.player.getDialogueManager().isActive(), false, `${label}: no clue prompt from inside`);
      assert.equal(hasMessage(f, "The world starts to shimmer..."), undefined, `${label}: no Zanaris line from inside`);
      assert.ok(doorShut(), `${label}: the pass-through door shut again`);
      assert.equal(quest.getStage(f.player), stage, `${label}: quest stage unchanged`);
    });
  }
});

test("a real clicked shed entry canceled before its forced step releases the hold, clipping flag and held step", async (t) => {
  settle();
  const f = nativeActor(t, [SHED[0] - 3, SHED[1]], { staff: true, stage: 5 });
  await clickDoor(f);
  for (let i = 0; i < 20 && !hasMessage(f, "The world starts to shimmer..."); i++) f.run(1);
  assert.ok(hasMessage(f, "The world starts to shimmer..."));
  assert.deepEqual(at(f.player), [SHED[0] - 1, SHED[1], 0], "the walked approach has reached the doorway but not taken the forced step yet");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  assert.equal(f.player.hasFlag("movement:ignore-clipping"), true);
  PluginManager.emitPlayerDeath({ player: f.player });
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "death releases the hold");
  assert.equal(f.player.hasFlag("movement:ignore-clipping"), false, "death restores clipping");
  const target = new core.Location(3222, 3218, 0);
  f.player.moveTo(target.clone());
  core.World.process();
  assert.deepEqual(at(f.player), [3222, 3218, 0], "the canceled held step is not taken after the teleport");
  assert.equal(quest.getStage(f.player), 5);
  assert.equal(f.player.isTeleportingReturn(), false);
  assert.equal(quest.isComplete(f.player), false);
});

test("a real clicked shed entry canceled after its forced step, during the vanish, never lands or completes", async (t) => {
  settle();
  const f = nativeActor(t, [SHED[0] - 1, SHED[1]], { staff: true, stage: 5 });
  await clickDoor(f);
  for (let i = 0; i < 10 && !f.animations.some(([, id]) => id === 3265); i++) f.run(1);
  assert.ok(f.animations.some(([, id]) => id === 3265), "the vanish started after the forced step");
  assert.deepEqual(at(f.player), SHED, "the forced step landed on the shed tile");
  core.TaskManager.cancelTasks(f.player);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "canceling the vanish releases the movement hold");
  assert.equal(f.player.hasFlag("movement:ignore-clipping"), false);
  f.run(6);
  assert.deepEqual(at(f.player), SHED, "the canceled teleport does not land in Zanaris");
  assert.equal(quest.getStage(f.player), 5);
  assert.equal(quest.isComplete(f.player), false);
  assert.equal(f.player.isTeleportingReturn(), false);
});
