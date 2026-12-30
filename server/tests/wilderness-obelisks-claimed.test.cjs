// Registered diary claim and Wilderness obelisk interaction; run after yarn build.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

test("registered obelisk destination requires the claimed Wilderness hard reward", async (t) => {
  const core = PM.getCoreApi();
  const { World, RegionManager, MapObjects, ObjectDefinition, Location, NPC, TaskManager } = core;
  const oldBots = process.env.DISABLE_PLAYER_BOTS, oldSubmit = TaskManager.submit, oldError = console.error;
  const tasks = new Set(), players = [], npcs = [], errors = [];
  let started = false, verifyRestoration = null;
  process.env.DISABLE_PLAYER_BOTS = "1";
  TaskManager.submit = function (task, ...args) { tasks.add(task); return oldSubmit.call(this, task, ...args); };
  console.error = (...args) => { errors.push(args.map(String).join(" ")); oldError(...args); };
  t.after(() => {
    const failures = [], safely = (fn) => { try { fn(); } catch (error) { failures.push(String(error)); } };
    try {
      for (const p of players) safely(() => { if (p.isRegistered()) World.getPlayers().removes(p); });
      for (const n of npcs) safely(() => { if (n.isRegistered()) World.getNpcs().removes(n); });
      if (started) safely(() => PM.emitServerShutdown({}));
      if (verifyRestoration) safely(verifyRestoration);
      for (const task of tasks) safely(() => { if (task.isRunning()) task.stop(); });
      safely(() => World.process());
      for (const task of tasks) safely(() => { if (task.isRunning()) task.stop(); });
    } finally {
      TaskManager.submit = oldSubmit; console.error = oldError;
      if (oldBots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = oldBots;
    }
    assert.deepEqual(failures, []); assert.deepEqual(errors, []);
  });
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  RegionManager.init(); RegionManager.loadMapFiles(3154, 3618);
  PM.emitServerStartup({}); started = true;
  const obeliskId = 14829, loc = new Location(3154, 3618, 0);
  const stone = MapObjects.get(obeliskId, loc, null), definition = ObjectDefinition.forId(obeliskId);
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  const corners = [[3154, 3618], [3158, 3618], [3154, 3622], [3158, 3622]];
  const assertStones = () => { for (const [x, y] of corners) { const at = new Location(x, y, 0);
    assert.ok(MapObjects.get(obeliskId, at, null), `original stone ${x},${y}`);
    assert.equal(MapObjects.get(14825, at, null), null, `no glowing stone ${x},${y}`); } };
  verifyRestoration = () => { assert.equal(require("../plugins/areas/WildernessObelisks.plugin")._test.active.size, 0); assertStones(); };
  assertStones();
  assert.ok(stone, "active map has the recorded level 13 obelisk stone");
  assert.equal(definition.getName(), "Obelisk");
  const actions = definition.getInteractions();
  for (const action of ["Set Destination", "Teleport to Destination", "Activate"]) assert.ok(actions.includes(action), action);
  assert.ok(Number.isInteger(core.CacheDefinitions.getVarbitId("wilderness_portal_choice")));
  const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  const actor = (name) => {
    const p = new Player(new PlayerSession(channel())); players.push(p);
    p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name));
    p.setAttribute("bot-skip-persistence", true); p.setLocation(new Location(3153, 3618, 0));
    assert.equal(World.getPlayers().add(p), true); p.needsPlacement = false;
    assert.equal(RegionManager.blocked(p.getLocation(), null), false, "fixture standing tile is unblocked");
    return p;
  };
  const click = (p, action) => {
    const current = MapObjects.getPrivateArea(p, obeliskId, loc);
    assert.ok(current, "the current map stone is present");
    const def = ObjectDefinition.forPlayer(obeliskId, p);
    assert.equal(def.getName(), "Obelisk");
    const type = def.getInteractions().indexOf(action) + 1;
    assert.ok(type > 0, `active cache exposes ${action}`);
    let queued; const movement = p.getMovementQueue(), original = movement.walkToObject;
    movement.walkToObject = (_object, callback) => { queued = callback; return true; };
    try { new ObjectActionPacketListener().executeAction(p, obeliskId, loc.getX(), loc.getY(), type); }
    finally { movement.walkToObject = original; }
    assert.equal(typeof queued?.execute, "function", `${action} queues the real object action`);
    queued.execute(); // Scoped walk callback adapter; no natural walking claim.
  };
  const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
  const diary = require("../plugins/achievements/diaries/Data.AchievementDiaries").BY_KEY.get("wilderness");
  const uncompleted = actor("obelincomp");
  click(uncompleted, "Set Destination"); assert.notEqual(uncompleted.getInterfaceId(), 187);
  const obelisks = require("../plugins/areas/WildernessObelisks.plugin");
  click(uncompleted, "Activate"); assert.equal(obelisks._test.active.size, 1, "ordinary random activation remains available");
  assert.equal(obelisks._test.active.get(0).chosen, false);
  obelisks._test.resetActive(); assertStones();
  const p = actor("obelclaim");
  // Seed the prerequisite task completions and lower-tier claims through the actual progress unit.
  for (const tier of ["easy", "medium", "hard"]) for (const task of diary.tiers[tier].tasks) assert.equal(Progress.completeTask(p, diary, task.key), true);
  for (const tier of ["easy", "medium"]) Progress.claimTier(p, diary, tier);
  assert.equal(Progress.isTierComplete(p, diary, "hard"), true);
  assert.equal(Progress.claimedTiers(p, diary).has("hard"), false);
  const before = { inventory: p.getInventory().getItems().map((item) => [item.getId(), item.getAmount(), structuredClone(item.getMeta())]),
    done: [...Progress.doneTasks(p, diary)], claimed: [...Progress.claimedTiers(p, diary)], xp: core.Skill.values().map((skill) => p.getSkillManager().getExperience(skill)) };
  click(p, "Set Destination"); assert.notEqual(p.getInterfaceId(), 187, "completed but unclaimed must not open the menu");
  assert.deepEqual(core.Skill.values().map((skill) => p.getSkillManager().getExperience(skill)), before.xp);
  assert.deepEqual([...Progress.doneTasks(p, diary)], before.done);
  assert.deepEqual([...Progress.claimedTiers(p, diary)], before.claimed);
  assert.deepEqual(p.getInventory().getItems().map((item) => [item.getId(), item.getAmount(), structuredClone(item.getMeta())]), before.inventory);
  p.setAttribute("wilderness-obelisks:destination", 1);
  click(p, "Teleport to Destination");
  assert.equal(obelisks._test.active.size, 0, "unclaimed cannot start a chosen teleport");
  const npc = NPC.create(core.NpcIdentifiers.LESSER_FANATIC, new Location(3153, 3618, 0)); npcs.push(npc);
  npc.setScriptedMovement(true); assert.equal(World.getNpcs().add(npc), true); npc.needsPlacement = false;
  const nd = npc.getCurrentDefinition(p), talk = nd.getActions().findIndex((v) => v?.toLowerCase() === "talk-to") + 1;
  assert.equal(nd.getName(), "Lesser Fanatic"); assert.ok(talk > 0);
  assert.equal(PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), npcIndex: npc.getIndex(), definition: nd,
    location: { x: 3153, y: 3618, z: 0 }, clickType: talk, handled: false }), true);
  const manager = p.getDialogueManager(), sender = p.getPacketSender();
  const expected = diary.tiers.hard.claim.filter((step) => !step.reward);
  let count = 0;
  for (; manager.isActive() && count < expected.length; count++) {
    const current = manager.getCurrent();
    const group = current instanceof core.NpcDialogue ? 231 : current instanceof core.PlayerDialogue ? 217 : null;
    assert.ok(group, "claim uses the expected NPC or player dialogue");
    const step = expected[count];
    assert.equal(group, step.npc !== undefined ? 231 : 217);
    assert.equal(String(current.getText()).replace(/\s+/g, " ").trim(), String(step.npc ?? step.player).replace(/\s+/g, " ").trim());
    assert.equal(sender.isChatboxInterface(group), true);
    assert.equal(manager.handleResume(group << 16, 0), true);
  }
  assert.equal(manager.isActive(), false); assert.equal(count, expected.length);
  assert.equal(Progress.claimedTiers(p, diary).has("hard"), true, "actual NPC dialogue grants the hard reward");
  assert.deepEqual([...Progress.doneTasks(p, diary)], before.done);
  assert.deepEqual([...Progress.claimedTiers(p, diary)], [...before.claimed, "hard"]);
  assert.deepEqual(core.Skill.values().map((skill) => p.getSkillManager().getExperience(skill)), before.xp);
  const afterItems = p.getInventory().getItems().filter((item) => item.getId() > 0).map((item) => [item.getId(), item.getAmount()]);
  const beforeItems = before.inventory.filter(([id]) => id > 0).map(([id, amount]) => [id, amount]);
  assert.deepEqual(afterItems, [...beforeItems, ...diary.tiers.hard.rewardItems.map((id) => [id, 1])]);
  for (const id of diary.tiers.hard.rewardItems) assert.equal(p.getInventory().getAmount(id), 1);
  click(p, "Set Destination"); assert.equal(p.getInterfaceId(), 187);
  const choice = { player: p, buttonId: (187 << 16) | 3, groupId: 187, childId: 3, action: 1, handled: false };
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const connection = new ClientConnection(channel());
  connection.player = p;
  async function send(packet) {
    await connection.dispatch([packet]);
    connection.processTurnPackets();
  }
  const modal = (161 << 16) | 16;
  // Dispatch captures the window at click time. Reopen the same group before the turn runs.
  async function reopen(group, child, open) {
    const packet = { type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: 1 };
    const old = sender.getSubInterfaceAt(modal);
    assert.equal(old.groupId, group);
    await connection.dispatch([packet]);
    sender.sendInterfaceRemoval();
    open();
    const fresh = sender.getSubInterfaceAt(modal);
    assert.equal(fresh.groupId, group);
    assert.notEqual(fresh, old);
    connection.processTurnPackets();
    assert.equal(sender.getSubInterfaceAt(modal), fresh, "queued reply must leave the new window open");
    return packet;
  }
  await reopen(187, 3, () => click(p, "Set Destination"));
  assert.equal(p.getAttribute("wilderness-obelisks:destination"), 1);
  const stale = () => {
    PM.emitInterfaceActionClick({ ...choice, handled: false });
    assert.equal(p.getAttribute("wilderness-obelisks:destination"), 1);
  };
  sender.sendSubInterface(modal, 187, 0);
  const replacement = sender.getSubInterfaceAt(modal);
  stale();
  TaskManager.process();
  assert.ok(replacement);
  assert.equal(sender.getSubInterfaceAt(modal), replacement);
  sender.closeSubInterface(modal);
  p.setInterfaceId(-1);
  for (const immediate of [true, false]) {
    for (const amount of [true, false]) {
      click(p, "Set Destination");
      assert.equal(p.getInterfaceId(), 187);
      const answers = [];
      const action = { execute: (value) => answers.push(value) };
      if (amount) {
        p.setEnteredAmountAction(action);
        sender.sendEnterAmountPrompt("How many?");
      } else {
        p.setEnteredSyntaxAction(action);
        sender.sendEnterInputPrompt("What name?");
      }
      if (!immediate) TaskManager.process();
      await send(amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "test" });
      assert.deepEqual(answers, [amount ? 7 : "test"]);
      stale();
      assert.notEqual(p.getInterfaceId(), 187);
    }
  }
  click(p, "Set Destination");
  assert.equal(sender.getVarbit(12393), 0);
  assert.ok(p.getInventory().getItems()[0].getId() > 0);
  await send({ type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1, slot: 0 });
  TaskManager.process();
  assert.equal(p.getInterfaceId(), 187);
  assert.equal(sender.getVarbit(12393), 1, "the list sets busy on its next tick");
  await send({ type: "dialogue_continue", widgetId: choice.buttonId, childIndex: 1 });
  assert.equal(sender.getVarbit(12393), 0, "the choice ends busy");
  assert.equal(p.getAttribute("wilderness-obelisks:destination"), 2);
  assert.notEqual(p.getInterfaceId(), 187);
  function cancelForce(player) {
    const queue = player.getMovementQueue(), hold = queue.getBlockMovementGeneration();
    const generation = player.getForceMovementGeneration();
    const task = new core.ForceMovementTask(player, 3,
      new core.ForceMovement(player.getLocation().clone(), new Location(1, 0, 0), 0, 150, 1, 819));
    TaskManager.submit(task);
    task.stop();
    assert.equal(player.getForceMovement(), null);
    assert.equal(queue.getBlockMovementGeneration(), hold);
    assert.equal(player.getForceMovementGeneration(), generation + 1);
  }
  for (const type of ["dialogue_continue", "widget_action"]) {
    const reply = (groupId, childId) => {
      const widgetId = (groupId << 16) | childId;
      return type === "dialogue_continue" ? { type, widgetId, childIndex: 1 }
        : { type, widgetId, groupId, childId, buttonNum: 1, slot: 1 };
    };
    await t.test(type + " discards a claimed list choice after a cancelled force", async () => {
      p.setAttribute("wilderness-obelisks:destination", 1);
      click(p, "Set Destination");
      assert.equal(p.getInterfaceId(), 187);
      await connection.dispatch([reply(187, 3)]);
      cancelForce(p);
      connection.processTurnPackets();
      assert.equal(p.getAttribute("wilderness-obelisks:destination"), 1);
      click(p, "Set Destination");
      await send(reply(187, 3));
      assert.equal(p.getAttribute("wilderness-obelisks:destination"), 2);
    });
    for (const timing of ["before", "after"]) {
      await t.test(type + " cancels house travel on a stopped force " + timing + " Enter", async () => {
        const guest = actor("obelguest" + players.length), client = new ClientConnection(channel());
        client.player = guest;
        const start = guest.getLocation().clone(), queue = guest.getMovementQueue();
        const warn = () => obelisks._test.activateOption({ player: guest, objectId: 31554 });
        warn();
        assert.equal(guest.getInterfaceId(), 475);
        await client.dispatch([reply(475, 1)]);
        if (timing === "before") cancelForce(guest);
        client.processTurnPackets();
        assert.equal(queue.isMovementBlocked(), timing === "after");
        if (timing === "after") cancelForce(guest);
        World.process(); World.process();
        assert.ok(guest.getLocation().equals(start), "interrupted trip must not land");
        assert.equal(queue.isMovementBlocked(), false);
        warn();
        await client.dispatch([reply(475, 1)]);
        client.processTurnPackets();
        assert.equal(queue.isMovementBlocked(), true);
        World.process(); World.process();
        assert.ok(!guest.getLocation().equals(start), "fresh trip lands");
        assert.equal(queue.isMovementBlocked(), false);
      });
    }
  }
  const openWarning = () => obelisks._test.activateOption({ player: p, objectId: 31554 });
  openWarning();
  const enter = await reopen(475, 1, openWarning);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  await send({ ...enter });
  assert.equal(p.getMovementQueue().isMovementBlocked(), true, "fresh Enter starts the trip");
  obelisks._test.resetActive();
  click(p, "Teleport to Destination"); assert.equal(obelisks._test.active.size, 1);
  assert.deepEqual(obelisks._test.active.get(0), { to: 1, chosen: true });
  // World runs due tasks before removing players. Only the departing rider stays behind.
  const rider = actor("obelrider");
  const pad = new Location(3156, 3620, 0);
  rider.setLocation(pad.clone());
  p.setLocation(pad.clone());
  for (let i = 0; i < 12; i++) TaskManager.process();
  assert.equal(rider.getPacketSender().getVarbit(12393), 1);
  rider.requestLogout();
  assert.equal(rider.isLeavingWorld(), true);
  assert.equal(rider.isLoggingOut(), false);
  World.process();
  assert.equal(rider.isRegistered(), false);
  assert.ok(rider.getLocation().equals(pad), "the last tick must not move a departing rider");
  assert.equal(rider.getPacketSender().getVarbit(12393), 0);
  assert.ok(p.getLocation().getY() >= 3666 && p.getLocation().getY() <= 3668);
  // A failed flush cancels the real shutdown after the plugin hooks have run.
  const { Server } = require("../dist/Server");
  const { GameConstants } = require("../dist/game/GameConstants");
  const exit = t.mock.method(process, "exit", () => {});
  const flush = t.mock.method(GameConstants.PLAYER_PERSISTENCE, "refusedAtShutdown", async () => {
    throw new Error("obelisk test flush failure");
  });
  p.setLocation(pad.clone());
  assert.equal(obelisks._test.activate(p, 0, 1, true), true);
  for (let i = 0; i < 11; i++) TaskManager.process();
  assert.equal(sender.getVarbit(12393), 1);
  await Server.gracefulShutdown("test");
  flush.mock.restore();
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
  assert.match(errors.pop(), /^\[shutdown\] Persistence failed.*obelisk test flush failure/);
  assert.equal(sender.getVarbit(12393), 0);
  assertStones();
  assert.equal(obelisks._test.activate(p, 0, 1, true), true);
  for (let i = 0; i < 13; i++) {
    assert.ok(p.getLocation().equals(pad), "the previous activation must not land early");
    TaskManager.process();
  }
  assert.ok(p.getLocation().getY() >= 3666 && p.getLocation().getY() <= 3668);
  PM.emitServerShutdown({}); started = false;
  assert.equal(obelisks._test.active.size, 0); assertStones();
});
